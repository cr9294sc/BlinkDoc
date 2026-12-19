use crate::error::{AppError, ErrorCode};
use encoding_rs::{Encoding, UTF_16BE, UTF_16LE, UTF_8};

pub const ENCODING_UTF8: &str = "UTF-8";
pub const ENCODING_UTF8_BOM: &str = "UTF-8-BOM";
pub const ENCODING_UTF16_LE: &str = "UTF-16LE";
pub const ENCODING_UTF16_BE: &str = "UTF-16BE";

const UTF8_BOM_BYTES: &[u8] = &[0xEF, 0xBB, 0xBF];
const UTF16_LE_BOM_BYTES: &[u8] = &[0xFF, 0xFE];
const UTF16_BE_BOM_BYTES: &[u8] = &[0xFE, 0xFF];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DecodedText {
    pub text: String,
    pub encoding: String,
    pub is_heuristic: bool,
    pub line_ending: &'static str,
}

pub fn decode_text_bytes(bytes: &[u8]) -> DecodedText {
    if let Some((bom_encoding, bom_len)) = Encoding::for_bom(bytes) {
        let payload = &bytes[bom_len..];
        if bom_encoding == UTF_8 {
            let (cow, had_errors) = UTF_8.decode_without_bom_handling(payload);
            if !had_errors {
                let text = cow.into_owned();
                let line_ending = detect_line_ending_str(&text);
                return DecodedText {
                    text,
                    encoding: ENCODING_UTF8_BOM.to_string(),
                    is_heuristic: false,
                    line_ending,
                };
            }
        } else if bom_encoding == UTF_16LE {
            let (cow, _) = UTF_16LE.decode_without_bom_handling(payload);
            let text = cow.into_owned();
            let line_ending = detect_line_ending_str(&text);
            return DecodedText {
                text,
                encoding: ENCODING_UTF16_LE.to_string(),
                is_heuristic: false,
                line_ending,
            };
        } else if bom_encoding == UTF_16BE {
            let (cow, _) = UTF_16BE.decode_without_bom_handling(payload);
            let text = cow.into_owned();
            let line_ending = detect_line_ending_str(&text);
            return DecodedText {
                text,
                encoding: ENCODING_UTF16_BE.to_string(),
                is_heuristic: false,
                line_ending,
            };
        }
    }

    if let Ok(strict_utf8) = std::str::from_utf8(bytes) {
        let line_ending = detect_line_ending_str(strict_utf8);
        return DecodedText {
            text: strict_utf8.to_string(),
            encoding: ENCODING_UTF8.to_string(),
            is_heuristic: false,
            line_ending,
        };
    }

    let mut detector = chardetng::EncodingDetector::new();
    detector.feed(bytes, true);
    let detected = detector.guess(None, false);
    let (cow, _) = detected.decode_without_bom_handling(bytes);
    let text = cow.into_owned();
    let line_ending = detect_line_ending_str(&text);

    DecodedText {
        text,
        encoding: detected.name().to_ascii_uppercase(),
        is_heuristic: true,
        line_ending,
    }
}

pub fn encode_text_bytes(
    content: &str,
    encoding_label: &str,
    line_ending: Option<&str>,
) -> Result<Vec<u8>, AppError> {
    let normalized_output = apply_line_ending(content, line_ending);
    match encoding_label.to_ascii_uppercase().as_str() {
        ENCODING_UTF8 => Ok(normalized_output.into_bytes()),
        ENCODING_UTF8_BOM => {
            let mut buffer = Vec::with_capacity(UTF8_BOM_BYTES.len() + normalized_output.len());
            buffer.extend_from_slice(UTF8_BOM_BYTES);
            buffer.extend_from_slice(normalized_output.as_bytes());
            Ok(buffer)
        }
        ENCODING_UTF16_LE => {
            let mut buffer =
                Vec::with_capacity(UTF16_LE_BOM_BYTES.len() + normalized_output.len() * 2);
            buffer.extend_from_slice(UTF16_LE_BOM_BYTES);
            for unit in normalized_output.encode_utf16() {
                buffer.extend_from_slice(&unit.to_le_bytes());
            }
            Ok(buffer)
        }
        ENCODING_UTF16_BE => {
            let mut buffer =
                Vec::with_capacity(UTF16_BE_BOM_BYTES.len() + normalized_output.len() * 2);
            buffer.extend_from_slice(UTF16_BE_BOM_BYTES);
            for unit in normalized_output.encode_utf16() {
                buffer.extend_from_slice(&unit.to_be_bytes());
            }
            Ok(buffer)
        }
        _ => Err(AppError::new(
            ErrorCode::PermissionDenied,
            "Legacy heuristic encodings are read-only. Use Save As to write UTF-8.",
        )),
    }
}

pub fn detect_line_ending_str(text: &str) -> &'static str {
    if text.contains("\r\n") {
        "CRLF"
    } else if text.contains('\n') {
        "LF"
    } else {
        "CRLF"
    }
}

fn apply_line_ending(content: &str, line_ending: Option<&str>) -> String {
    match line_ending {
        Some("CRLF") => {
            let lf_only = content.replace("\r\n", "\n");
            lf_only.replace('\n', "\r\n")
        }
        Some("LF") => content.replace("\r\n", "\n"),
        _ => content.to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_and_round_trips_utf8_and_bom() {
        let plain = "hello\nworld";
        let decoded = decode_text_bytes(plain.as_bytes());
        assert_eq!(decoded.encoding, ENCODING_UTF8);
        assert!(!decoded.is_heuristic);
        assert_eq!(decoded.line_ending, "LF");

        let encoded_crlf = encode_text_bytes(plain, ENCODING_UTF8, Some("CRLF")).expect("encode");
        assert_eq!(encoded_crlf, b"hello\r\nworld");

        let bom_bytes = encode_text_bytes("中文内容\n第二行", ENCODING_UTF8_BOM, Some("LF"))
            .expect("encode utf8 bom");
        assert!(bom_bytes.starts_with(UTF8_BOM_BYTES));
        let decoded_bom = decode_text_bytes(&bom_bytes);
        assert_eq!(decoded_bom.encoding, ENCODING_UTF8_BOM);
        assert!(!decoded_bom.is_heuristic);
        assert_eq!(decoded_bom.text, "中文内容\n第二行");
    }

    #[test]
    fn decodes_and_round_trips_utf16_le_and_be() {
        let sample = "你好 BlinkDoc\r\nLine 2";

        let le_bytes = encode_text_bytes(sample, ENCODING_UTF16_LE, Some("CRLF")).expect("utf16le");
        assert!(le_bytes.starts_with(UTF16_LE_BOM_BYTES));
        let decoded_le = decode_text_bytes(&le_bytes);
        assert_eq!(decoded_le.encoding, ENCODING_UTF16_LE);
        assert!(!decoded_le.is_heuristic);
        assert_eq!(decoded_le.line_ending, "CRLF");
        assert_eq!(decoded_le.text, sample);

        let be_bytes = encode_text_bytes(sample, ENCODING_UTF16_BE, Some("CRLF")).expect("utf16be");
        assert!(be_bytes.starts_with(UTF16_BE_BOM_BYTES));
        let decoded_be = decode_text_bytes(&be_bytes);
        assert_eq!(decoded_be.encoding, ENCODING_UTF16_BE);
        assert!(!decoded_be.is_heuristic);
        assert_eq!(decoded_be.text, sample);
    }

    #[test]
    fn decodes_gbk_heuristically_and_blocks_in_place_write() {
        let (gbk_bytes, _, had_errors) = encoding_rs::GBK.encode("这是一段中文GBK测试文本内容");
        assert!(!had_errors);

        let decoded = decode_text_bytes(&gbk_bytes);
        assert!(decoded.is_heuristic);
        assert!(decoded.text.contains("中文"));
        assert!(decoded.encoding == "GBK" || decoded.encoding == "GB18030");

        let write_err = encode_text_bytes(&decoded.text, &decoded.encoding, Some("LF"))
            .expect_err("heuristic encoding must be read-only");
        assert_eq!(write_err.code, ErrorCode::PermissionDenied);
    }

    #[test]
    fn line_ending_conversion_does_not_double_cr() {
        let mixed = "a\r\nb\nc\r\n";
        assert_eq!(
            encode_text_bytes(mixed, ENCODING_UTF8, Some("CRLF")).expect("crlf"),
            b"a\r\nb\r\nc\r\n"
        );
        assert_eq!(
            encode_text_bytes(mixed, ENCODING_UTF8, Some("LF")).expect("lf"),
            b"a\nb\nc\n"
        );
    }
}
