use crate::error::{AppError, ErrorCode};
use crate::io::atomic_write::write_bytes_atomically;
use crate::io::{validate_existing_file, MAX_BINARY_FILE_BYTES};
use quick_xml::events::{BytesStart, BytesText, Event};
use quick_xml::{Reader, Writer};
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::io::{Cursor, Read, Write};
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

const DOCUMENT_XML_ENTRY: &str = "word/document.xml";

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocxParagraphEdit {
    pub paragraph_index: usize,
    pub original_text: String,
    pub new_text: String,
}

pub fn patch_docx_paragraphs(
    source_path: &str,
    target_path: Option<&str>,
    edits: Vec<DocxParagraphEdit>,
) -> Result<(), AppError> {
    let valid_source = validate_existing_file(source_path)?;
    let lower_ext = valid_source
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .unwrap_or_default();
    if lower_ext != "docx" {
        return Err(AppError::new(
            ErrorCode::ParseError,
            "Only .docx files support safe paragraph patching.",
        ));
    }

    let source_bytes = std::fs::read(&valid_source).map_err(AppError::from_io)?;
    if source_bytes.len() as u64 > MAX_BINARY_FILE_BYTES {
        return Err(AppError::new(
            ErrorCode::TooLarge,
            "DOCX file exceeds maximum supported size.",
        ));
    }

    if edits.is_empty() {
        if let Some(dest) = target_path {
            if dest != source_path {
                write_bytes_atomically(dest, &source_bytes)?;
            }
        }
        return Ok(());
    }

    let output_bytes = rewrite_docx_archive(&source_bytes, &edits)?;
    let dest_path = target_path.unwrap_or(source_path);
    write_bytes_atomically(dest_path, &output_bytes)
}

fn rewrite_docx_archive(
    source_bytes: &[u8],
    edits: &[DocxParagraphEdit],
) -> Result<Vec<u8>, AppError> {
    let mut edits_by_index = HashMap::with_capacity(edits.len());
    for edit in edits {
        edits_by_index.insert(edit.paragraph_index, edit);
    }

    let mut archive = ZipArchive::new(Cursor::new(source_bytes))
        .map_err(|err| AppError::new(ErrorCode::ParseError, format!("Invalid DOCX archive: {err}")))?;

    let mut out_buffer = Cursor::new(Vec::with_capacity(source_bytes.len() + 1024));
    let mut writer = ZipWriter::new(&mut out_buffer);
    let mut found_document_xml = false;

    for idx in 0..archive.len() {
        let mut entry = archive
            .by_index(idx)
            .map_err(|err| AppError::new(ErrorCode::ParseError, err.to_string()))?;

        let entry_name = entry
            .name()
            .map_err(|err| AppError::new(ErrorCode::ParseError, err.to_string()))?;
        if entry_name == DOCUMENT_XML_ENTRY {
            found_document_xml = true;
            let mut document_xml = Vec::with_capacity(entry.size() as usize);
            entry.read_to_end(&mut document_xml).map_err(AppError::from_io)?;
            let method = entry.compression();
            drop(entry);

            let patched_xml = rewrite_document_xml(&document_xml, &edits_by_index)?;
            let file_options = SimpleFileOptions::default().compression_method(method);
            writer
                .start_file(DOCUMENT_XML_ENTRY, file_options)
                .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?;
            writer.write_all(&patched_xml).map_err(AppError::from_io)?;
        } else {
            writer
                .raw_copy_file(entry)
                .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?;
        }
    }

    if !found_document_xml {
        return Err(AppError::new(
            ErrorCode::ParseError,
            "DOCX archive is missing word/document.xml.",
        ));
    }

    writer
        .finish()
        .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?;
    Ok(out_buffer.into_inner())
}

fn rewrite_document_xml(
    xml_bytes: &[u8],
    edits_by_index: &HashMap<usize, &DocxParagraphEdit>,
) -> Result<Vec<u8>, AppError> {
    let mut reader = Reader::from_reader(xml_bytes);
    reader.config_mut().trim_text(false);

    let mut writer = Writer::new(Cursor::new(Vec::with_capacity(xml_bytes.len() + 512)));
    let mut next_paragraph_index = 0usize;
    let mut matched_indices = HashSet::with_capacity(edits_by_index.len());

    let mut active_target_index: Option<usize> = None;
    let mut active_paragraph_depth = 0usize;
    let mut buffered_events: Vec<Event<'static>> = Vec::new();

    loop {
        match reader.read_event() {
            Ok(Event::Eof) => break,
            Ok(event) => {
                if let Some(target_idx) = active_target_index {
                    match &event {
                        Event::Start(tag) => {
                            if is_word_tag(tag.name().as_ref(), b"p") {
                                next_paragraph_index += 1;
                                active_paragraph_depth += 1;
                            }
                            buffered_events.push(event.into_owned());
                        }
                        Event::Empty(tag) => {
                            if is_word_tag(tag.name().as_ref(), b"p") {
                                next_paragraph_index += 1;
                            }
                            buffered_events.push(event.into_owned());
                        }
                        Event::End(tag) => {
                            let is_p_end = is_word_tag(tag.name().as_ref(), b"p");
                            buffered_events.push(event.into_owned());
                            if is_p_end {
                                active_paragraph_depth = active_paragraph_depth.saturating_sub(1);
                                if active_paragraph_depth == 0 {
                                    let edit = edits_by_index.get(&target_idx).ok_or_else(|| {
                                        AppError::new(ErrorCode::ParseError, "Missing edit target.")
                                    })?;
                                    let patched_events =
                                        patch_paragraph_events(&buffered_events, edit)?;
                                    for out_event in patched_events {
                                        writer.write_event(out_event).map_err(|err| {
                                            AppError::new(ErrorCode::IoError, err.to_string())
                                        })?;
                                    }
                                    matched_indices.insert(target_idx);
                                    buffered_events.clear();
                                    active_target_index = None;
                                }
                            }
                        }
                        _ => {
                            buffered_events.push(event.into_owned());
                        }
                    }
                    continue;
                }

                match &event {
                    Event::Start(tag) if is_word_tag(tag.name().as_ref(), b"p") => {
                        let current_index = next_paragraph_index;
                        next_paragraph_index += 1;
                        if edits_by_index.contains_key(&current_index) {
                            active_target_index = Some(current_index);
                            active_paragraph_depth = 1;
                            buffered_events.clear();
                            buffered_events.push(event.into_owned());
                        } else {
                            writer.write_event(event).map_err(|err| {
                                AppError::new(ErrorCode::IoError, err.to_string())
                            })?;
                        }
                    }
                    Event::Empty(tag) if is_word_tag(tag.name().as_ref(), b"p") => {
                        let current_index = next_paragraph_index;
                        next_paragraph_index += 1;
                        if edits_by_index.contains_key(&current_index) {
                            return Err(AppError::new(
                                ErrorCode::ParseError,
                                "Empty structural paragraph cannot be patched safely in place.",
                            ));
                        }
                        writer
                            .write_event(event)
                            .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?;
                    }
                    _ => {
                        writer
                            .write_event(event)
                            .map_err(|err| AppError::new(ErrorCode::IoError, err.to_string()))?;
                    }
                }
            }
            Err(err) => {
                return Err(AppError::new(
                    ErrorCode::ParseError,
                    format!("XML parse error in word/document.xml: {err}"),
                ));
            }
        }
    }

    if matched_indices.len() != edits_by_index.len() {
        return Err(AppError::new(
            ErrorCode::ParseError,
            "One or more edited paragraphs could not be matched in word/document.xml.",
        ));
    }

    Ok(writer.into_inner().into_inner())
}

fn patch_paragraph_events(
    events: &[Event<'static>],
    edit: &DocxParagraphEdit,
) -> Result<Vec<Event<'static>>, AppError> {
    let mut reconstructed_text = String::new();
    let mut nested_p_count = 0usize;
    let mut inside_text_run = false;
    let mut text_node_slots = 0usize;

    for event in events {
        match event {
            Event::Start(tag) => {
                let raw_name = tag.name();
                let name = raw_name.as_ref();
                if is_word_tag(name, b"p") {
                    nested_p_count += 1;
                    if nested_p_count > 1 {
                        return Err(unsafe_paragraph_error());
                    }
                } else if is_unsafe_complex_tag(name) {
                    return Err(unsafe_paragraph_error());
                } else if is_word_tag(name, b"t") {
                    inside_text_run = true;
                    text_node_slots += 1;
                }
            }
            Event::Empty(tag) => {
                let raw_name = tag.name();
                let name = raw_name.as_ref();
                if is_word_tag(name, b"p") || is_unsafe_complex_tag(name) {
                    return Err(unsafe_paragraph_error());
                }
                if is_word_tag(name, b"tab") {
                    reconstructed_text.push('\t');
                }
            }
            Event::End(tag) => {
                if is_word_tag(tag.name().as_ref(), b"t") {
                    inside_text_run = false;
                }
            }
            Event::Text(text) if inside_text_run => {
                let decoded = text
                    .decode()
                    .map_err(|err| AppError::new(ErrorCode::ParseError, err.to_string()))?;
                reconstructed_text.push_str(&decoded);
            }
            Event::GeneralRef(entity) if inside_text_run => {
                let resolved = decode_general_ref(entity.as_ref())?;
                reconstructed_text.push_str(&resolved);
            }
            Event::CData(cdata) if inside_text_run => {
                let decoded = std::str::from_utf8(cdata.as_ref())
                    .map_err(|err| AppError::new(ErrorCode::ParseError, err.to_string()))?;
                reconstructed_text.push_str(decoded);
            }
            _ => {}
        }
    }

    if text_node_slots == 0 {
        return Err(unsafe_paragraph_error());
    }

    if normalize_for_comparison(&reconstructed_text) != normalize_for_comparison(&edit.original_text)
    {
        return Err(AppError::new(
            ErrorCode::ParseError,
            "Paragraph content changed or contains unmapped inline nodes; save as copy or use default app.",
        ));
    }

    let mut rewritten = Vec::with_capacity(events.len() + 2);
    let mut in_text_node = false;
    let mut current_text_slot = 0usize;
    let needs_xml_space_preserve =
        edit.new_text.starts_with(char::is_whitespace) || edit.new_text.ends_with(char::is_whitespace);

    for event in events {
        match event {
            Event::Start(tag) if is_word_tag(tag.name().as_ref(), b"t") => {
                in_text_node = true;
                current_text_slot += 1;
                if current_text_slot == 1 && needs_xml_space_preserve {
                    rewritten.push(Event::Start(with_xml_space_preserve(tag)));
                } else {
                    rewritten.push(event.clone());
                }
                if current_text_slot == 1 && !edit.new_text.is_empty() {
                    rewritten.push(Event::Text(BytesText::new(&edit.new_text).into_owned()));
                }
            }
            Event::End(tag) if is_word_tag(tag.name().as_ref(), b"t") => {
                in_text_node = false;
                rewritten.push(event.clone());
            }
            Event::Text(_) | Event::GeneralRef(_) | Event::CData(_) if in_text_node => {
                // Skip original text nodes; slot 1 already carries new_text.
            }
            _ => rewritten.push(event.clone()),
        }
    }

    Ok(rewritten)
}

fn with_xml_space_preserve(tag: &BytesStart<'_>) -> BytesStart<'static> {
    let raw_tag_name = tag.name();
    let tag_name = std::str::from_utf8(raw_tag_name.as_ref())
        .unwrap_or("w:t")
        .to_string();
    let mut updated = BytesStart::new(tag_name);
    let mut has_xml_space = false;
    for attr in tag.attributes().flatten() {
        if attr.key.as_ref() == b"xml:space" {
            has_xml_space = true;
            updated.push_attribute(("xml:space", "preserve"));
        } else {
            updated.push_attribute(attr);
        }
    }
    if !has_xml_space {
        updated.push_attribute(("xml:space", "preserve"));
    }
    updated
}

fn is_word_tag(full_name: &[u8], expected_local: &[u8]) -> bool {
    local_xml_name(full_name) == expected_local
}

fn is_unsafe_complex_tag(full_name: &[u8]) -> bool {
    matches!(
        local_xml_name(full_name),
        b"drawing" | b"pict" | b"fldChar" | b"instrText" | b"AlternateContent" | b"object"
    )
}

fn local_xml_name(full_name: &[u8]) -> &[u8] {
    match full_name.iter().position(|&byte| byte == b':') {
        Some(colon_idx) => &full_name[colon_idx + 1..],
        None => full_name,
    }
}

fn normalize_for_comparison(value: &str) -> String {
    value
        .replace('\u{00a0}', " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn decode_general_ref(raw_ref: &[u8]) -> Result<String, AppError> {
    let ref_str = std::str::from_utf8(raw_ref)
        .map_err(|err| AppError::new(ErrorCode::ParseError, err.to_string()))?;
    match ref_str {
        "amp" => Ok("&".to_string()),
        "lt" => Ok("<".to_string()),
        "gt" => Ok(">".to_string()),
        "apos" => Ok("'".to_string()),
        "quot" => Ok("\"".to_string()),
        _ if ref_str.starts_with("#x") || ref_str.starts_with("#X") => {
            let code = u32::from_str_radix(&ref_str[2..], 16)
                .map_err(|err| AppError::new(ErrorCode::ParseError, err.to_string()))?;
            let ch = char::from_u32(code).ok_or_else(|| {
                AppError::new(ErrorCode::ParseError, "Invalid hexadecimal XML character ref.")
            })?;
            Ok(ch.to_string())
        }
        _ if ref_str.starts_with('#') => {
            let code = ref_str[1..]
                .parse::<u32>()
                .map_err(|err| AppError::new(ErrorCode::ParseError, err.to_string()))?;
            let ch = char::from_u32(code).ok_or_else(|| {
                AppError::new(ErrorCode::ParseError, "Invalid decimal XML character ref.")
            })?;
            Ok(ch.to_string())
        }
        _ => Ok(format!("&{ref_str};")),
    }
}

fn unsafe_paragraph_error() -> AppError {
    AppError::new(
        ErrorCode::ParseError,
        "Paragraph structure cannot be patched safely in place.",
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use zip::CompressionMethod;

    fn build_sample_docx_zip(document_xml: &str, styles_xml: &str, header_xml: &str) -> Vec<u8> {
        let mut buffer = Cursor::new(Vec::new());
        let mut writer = ZipWriter::new(&mut buffer);
        let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);

        writer.start_file("[Content_Types].xml", options).expect("start content types");
        writer
            .write_all(br#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>"#)
            .expect("write content types");

        writer.start_file("word/styles.xml", options).expect("start styles");
        writer.write_all(styles_xml.as_bytes()).expect("write styles");

        writer.start_file("word/header1.xml", options).expect("start header");
        writer.write_all(header_xml.as_bytes()).expect("write header");

        writer.start_file("word/document.xml", options).expect("start document");
        writer.write_all(document_xml.as_bytes()).expect("write document");

        writer.finish().expect("finish zip");
        buffer.into_inner()
    }

    #[test]
    fn patches_paragraph_in_place_and_preserves_formatting_and_archive_parts() {
        let doc_xml = concat!(
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>"#,
            r#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>"#,
            r#"<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>Hello &amp; Welcome</w:t></w:r></w:p>"#,
            r#"<w:p><w:r><w:t>Second untouched paragraph</w:t></w:r></w:p>"#,
            r#"</w:body></w:document>"#
        );
        let styles_xml = r#"<?xml version="1.0"?><w:styles><w:style w:styleId="Heading1"/></w:styles>"#;
        let header_xml = r#"<?xml version="1.0"?><w:hdr><w:p><w:r><w:t>Confidential</w:t></w:r></w:p></w:hdr>"#;

        let dir = tempfile::tempdir().expect("tempdir");
        let docx_path = dir.path().join("sample.docx");
        std::fs::write(&docx_path, build_sample_docx_zip(doc_xml, styles_xml, header_xml))
            .expect("write docx");

        let path_str = docx_path.to_str().expect("utf8");
        patch_docx_paragraphs(
            path_str,
            None,
            vec![DocxParagraphEdit {
                paragraph_index: 0,
                original_text: "Hello & Welcome".to_string(),
                new_text: "Updated Bold Heading".to_string(),
            }],
        )
        .expect("patch docx");

        let patched_bytes = std::fs::read(&docx_path).expect("read patched docx");
        let mut archive = ZipArchive::new(Cursor::new(patched_bytes)).expect("open patched zip");

        let mut patched_doc = String::new();
        archive
            .by_name("word/document.xml")
            .expect("document.xml")
            .read_to_string(&mut patched_doc)
            .expect("read document.xml");
        assert!(patched_doc.contains("Updated Bold Heading"));
        assert!(patched_doc.contains("<w:rPr><w:b/></w:rPr>"));
        assert!(patched_doc.contains(r#"<w:jc w:val="center"/>"#));
        assert!(patched_doc.contains("Second untouched paragraph"));

        let mut intact_styles = String::new();
        archive
            .by_name("word/styles.xml")
            .expect("styles.xml")
            .read_to_string(&mut intact_styles)
            .expect("read styles.xml");
        assert_eq!(intact_styles, styles_xml);

        let mut intact_header = String::new();
        archive
            .by_name("word/header1.xml")
            .expect("header1.xml")
            .read_to_string(&mut intact_header)
            .expect("read header1.xml");
        assert_eq!(intact_header, header_xml);
    }

    #[test]
    fn rejects_mismatched_original_text_without_overwriting() {
        let doc_xml = concat!(
            r#"<?xml version="1.0" encoding="UTF-8"?>"#,
            r#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>"#,
            r#"<w:p><w:r><w:t>Original line</w:t></w:r></w:p>"#,
            r#"</w:body></w:document>"#
        );
        let dir = tempfile::tempdir().expect("tempdir");
        let docx_path = dir.path().join("mismatch.docx");
        let original_bytes = build_sample_docx_zip(doc_xml, "<s/>", "<h/>");
        std::fs::write(&docx_path, &original_bytes).expect("write docx");

        let err = patch_docx_paragraphs(
            docx_path.to_str().expect("utf8"),
            None,
            vec![DocxParagraphEdit {
                paragraph_index: 0,
                original_text: "Wrong original text".to_string(),
                new_text: "Should not overwrite".to_string(),
            }],
        )
        .expect_err("expected mismatch error");

        assert_eq!(err.code, ErrorCode::ParseError);
        assert_eq!(std::fs::read(&docx_path).expect("re-read"), original_bytes);
    }
}
