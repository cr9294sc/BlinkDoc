import { getFileExtension, getFileName, getParentDirectory, joinChildPath } from '$lib/common/file-path';
import type {
  CellPatch,
  DirectoryEntry,
  DocxParagraphEdit,
  ExcelSheetSummary,
  FileProbe,
  TabularPage,
  TextWindow,
  WorkspaceFileEntry,
  XlsxCellEdit,
} from '$lib/types/document';

interface MockFileRecord {
  content: string;
  binaryBytes?: Uint8Array;
  isReadOnly: boolean;
  isLargeText: boolean;
  modifiedMs: number;
}

interface MockExcelWorkbookData {
  sheetNames: string[];
  sheets: Map<string, { headers: string[]; rows: string[][] }>;
}

interface BlinkDocDevTestBridge {
  openMockFile: (filePath: string) => Promise<void>;
  openMockWorkspace: (folderPath?: string) => Promise<void>;
  openStressTabs: (count?: number) => Promise<void>;
  getMockFileContent: (filePath: string) => string | undefined;
  simulateExternalModify: (filePath: string, nextContent: string) => void;
}

declare global {
  interface Window {
    __BLINKDOC_TEST__?: BlinkDocDevTestBridge;
  }
}

const DEFAULT_STRESS_TAB_COUNT = 16;
const MOCK_WORKSPACE_ROOT = '/workspace/BlinkDoc';
const VIRTUAL_STRESS_FILE_COUNT = 1500;
const NOISE_DIR_NAMES = new Set([
  'node_modules',
  'target',
  'dist',
  'build',
  '.svelte-kit',
  '.next',
  '__pycache__',
]);

async function createMockDocxBytes(paragraphs: Array<{ style?: string; text: string }>): Promise<Uint8Array> {
  const JSZipModule = await import('jszip');
  const zip = new JSZipModule.default();

  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '</Types>',
  );

  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>',
  );

  zip.file(
    'word/_rels/document.xml.rels',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>',
  );

  zip.file(
    'word/styles.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:rPr><w:b/><w:sz w:val="36"/></w:rPr></w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>' +
      '</w:styles>',
  );

  const escapeXml = (input: string) =>
    input
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

  const bodyXml = paragraphs
    .map((entry) => {
      const pPr = entry.style ? `<w:pPr><w:pStyle w:val="${entry.style}"/></w:pPr>` : '';
      return `<w:p>${pPr}<w:r><w:t>${escapeXml(entry.text)}</w:t></w:r></w:p>`;
    })
    .join('');

  zip.file(
    'word/document.xml',
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      `<w:body>${bodyXml}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr></w:body>` +
      '</w:document>',
  );

  return zip.generateAsync({ type: 'uint8array' });
}

function createMockPdfBytes(): Uint8Array {
  const contentStream = 'BT\n/F1 18 Tf\n72 720 Td\n(BlinkDoc Phase 3 PDF Verification) Tj\nET\n';
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  const encoder = new TextEncoder();
  let pdfText = '%PDF-1.4\n';
  const offsets: number[] = [0];

  for (const obj of objects) {
    offsets.push(encoder.encode(pdfText).length);
    pdfText += obj;
  }

  const xrefOffset = encoder.encode(pdfText).length;
  pdfText += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let idx = 1; idx < offsets.length; idx++) {
    pdfText += `${String(offsets[idx]).padStart(10, '0')} 00000 n \n`;
  }
  pdfText += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return encoder.encode(pdfText);
}

async function createSeedMockWorkspace(): Promise<{
  files: Map<string, MockFileRecord>;
  directories: Set<string>;
  excelWorkbooks: Map<string, MockExcelWorkbookData>;
}> {
  const initialMtime = Date.now() - 10_000;
  const docxBytes = await createMockDocxBytes([
    { style: 'Heading1', text: 'BlinkDoc Architecture Overview' },
    { text: 'Word documents open with high-fidelity preview and safe XML paragraph micro-edits.' },
    { style: 'Heading2', text: 'Lossless Storage Contract' },
    { text: 'Headers, footers, styles, and embedded media stay intact during atomic writes.' },
  ]);
  const pdfBytes = createMockPdfBytes();

  const files = new Map<string, MockFileRecord>([
    [
      `${MOCK_WORKSPACE_ROOT}/README.md`,
      {
        content: [
          '# BlinkDoc Workbench',
          '',
          '## Contextual Toolbars',
          '',
          '- Markdown 32px formatting toolbar & Source / Split / Preview switcher',
          '- High-fidelity Word & lossless Rust Excel editing',
          '',
          '## Verification Checklist',
          '',
          'All file formats preserve desktop responsiveness.',
        ].join('\n'),
        isReadOnly: false,
        isLargeText: false,
        modifiedMs: initialMtime,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/package.json`,
      {
        content: '{\n  "name": "blinkdoc",\n  "version": "0.1.0"\n}\n',
        isReadOnly: false,
        isLargeText: false,
        modifiedMs: initialMtime,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/src/routes/+page.svelte`,
      {
        content: '<main class="app-shell"><!-- BlinkDoc Page --></main>\n',
        isReadOnly: false,
        isLargeText: false,
        modifiedMs: initialMtime,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/src/shell/Sidebar.svelte`,
      {
        content: '<aside class="workbench-sidebar"><!-- Virtualized Explorer --></aside>\n',
        isReadOnly: false,
        isLargeText: false,
        modifiedMs: initialMtime,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/src-tauri/src/lib.rs`,
      {
        content: [
          'pub fn run() {',
          '    println!("BlinkDoc Phase 4 — Frameless Workbench");',
          '}',
          '',
        ].join('\n'),
        isReadOnly: false,
        isLargeText: false,
        modifiedMs: initialMtime,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/src-tauri/src/main.rs`,
      {
        content: 'fn main() {\n    blinkdoc_lib::run();\n}\n',
        isReadOnly: false,
        isLargeText: false,
        modifiedMs: initialMtime,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/src-tauri/src/commands.rs`,
      {
        content: '// Command registry notes\npub const VERSION: &str = "0.1.0";\n',
        isReadOnly: false,
        isLargeText: false,
        modifiedMs: initialMtime,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/src-tauri/src/notes.md`,
      {
        content: '# Native Window Notes\n\n- Frameless 36px merged titlebar\n- Sibling folder auto-open\n',
        isReadOnly: false,
        isLargeText: false,
        modifiedMs: initialMtime,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/docs/spec.docx`,
      {
        content: '',
        binaryBytes: docxBytes,
        isReadOnly: false,
        isLargeText: false,
        modifiedMs: initialMtime,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/docs/budget.xlsx`,
      {
        content: '',
        binaryBytes: new Uint8Array([0x50, 0x4b, 0x03, 0x04]),
        isReadOnly: false,
        isLargeText: false,
        modifiedMs: initialMtime,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/docs/report.pdf`,
      {
        content: '',
        binaryBytes: pdfBytes,
        isReadOnly: true,
        isLargeText: false,
        modifiedMs: initialMtime,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/docs/metrics.csv`,
      {
        content: 'Module,TargetMs,ActualMs,Status\nStartup,120,78,Pass\nTreeExpand,20,3,Pass\nPatchSave,40,12,Pass',
        isReadOnly: false,
        isLargeText: false,
        modifiedMs: initialMtime,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/docs/readonly.log`,
      {
        content: '[INFO] Mounted read-only system audit log\n[WARN] Write access denied by OS permissions',
        isReadOnly: true,
        isLargeText: false,
        modifiedMs: initialMtime,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/docs/huge.log`,
      {
        content: Array.from(
          { length: 60 },
          (_, idx) => `[2026-12-18 09:00:${String(idx).padStart(2, '0')}] INFO Streaming window line #${idx + 1}`,
        ).join('\n'),
        isReadOnly: false,
        isLargeText: true,
        modifiedMs: initialMtime,
      },
    ],
    // Standalone Phase 1 stress paths
    [
      '/workspace/src/main.rs',
      {
        content: 'fn main() {\n    println!("BlinkDoc Phase 1 — Direct Edit Mode");\n}\n',
        isReadOnly: false,
        isLargeText: false,
        modifiedMs: initialMtime,
      },
    ],
    [
      '/workspace/README.md',
      {
        content: '# BlinkDoc\n\nDirect editing enabled.\n',
        isReadOnly: false,
        isLargeText: false,
        modifiedMs: initialMtime,
      },
    ],
    [
      '/workspace/metrics.csv',
      {
        content: 'Module,TargetMs,ActualMs,Status\nStartup,120,78,Pass',
        isReadOnly: false,
        isLargeText: false,
        modifiedMs: initialMtime,
      },
    ],
    [
      '/workspace/readonly.log',
      {
        content: '[INFO] Read-only audit log',
        isReadOnly: true,
        isLargeText: false,
        modifiedMs: initialMtime,
      },
    ],
    [
      '/workspace/huge.log',
      {
        content: '[INFO] Huge streaming log line 1',
        isReadOnly: false,
        isLargeText: true,
        modifiedMs: initialMtime,
      },
    ],
  ]);

  const excelWorkbooks = new Map<string, MockExcelWorkbookData>([
    [
      `${MOCK_WORKSPACE_ROOT}/docs/budget.xlsx`,
      {
        sheetNames: ['Summary', 'Quarterly'],
        sheets: new Map([
          [
            'Summary',
            {
              headers: ['Item', 'Q1', 'Q2', 'Owner'],
              rows: [
                ['Compute', '1200', '1350', 'Infra'],
                ['Storage', '420', '480', 'Platform'],
                ['Bandwidth', '180', '210', 'Edge'],
              ],
            },
          ],
          [
            'Quarterly',
            {
              headers: ['Quarter', 'Target', 'Actual'],
              rows: [
                ['2026-Q1', '1800', '1750'],
                ['2026-Q2', '2050', '2040'],
              ],
            },
          ],
        ]),
      },
    ],
  ]);

  const directories = new Set<string>([
    '/workspace',
    '/workspace/src',
    MOCK_WORKSPACE_ROOT,
    `${MOCK_WORKSPACE_ROOT}/src`,
    `${MOCK_WORKSPACE_ROOT}/src/routes`,
    `${MOCK_WORKSPACE_ROOT}/src/shell`,
    `${MOCK_WORKSPACE_ROOT}/src-tauri`,
    `${MOCK_WORKSPACE_ROOT}/src-tauri/src`,
    `${MOCK_WORKSPACE_ROOT}/docs`,
    `${MOCK_WORKSPACE_ROOT}/node_modules`,
    `${MOCK_WORKSPACE_ROOT}/target`,
    `${MOCK_WORKSPACE_ROOT}/generated_many`,
  ]);

  for (let idx = 1; idx <= VIRTUAL_STRESS_FILE_COUNT; idx++) {
    files.set(`${MOCK_WORKSPACE_ROOT}/generated_many/item_${idx}.ts`, {
      content: `export const entryId = ${idx};\n`,
      isReadOnly: false,
      isLargeText: false,
      modifiedMs: initialMtime,
    });
  }

  return { files, directories, excelWorkbooks };
}

function buildDirectoryEntries(
  targetDir: string,
  files: Map<string, MockFileRecord>,
  directories: Set<string>,
): DirectoryEntry[] {
  const seenNames = new Set<string>();
  const entries: DirectoryEntry[] = [];

  for (const dirPath of directories) {
    if (getParentDirectory(dirPath) !== targetDir) continue;
    const name = getFileName(dirPath);
    if (seenNames.has(name)) continue;
    seenNames.add(name);
    entries.push({
      name,
      path: dirPath,
      isDir: true,
      ext: '',
      isHidden: name.startsWith('.'),
      isNoise: NOISE_DIR_NAMES.has(name),
    });
  }

  for (const filePath of files.keys()) {
    if (getParentDirectory(filePath) !== targetDir) continue;
    const name = getFileName(filePath);
    if (seenNames.has(name)) continue;
    seenNames.add(name);
    entries.push({
      name,
      path: filePath,
      isDir: false,
      ext: getFileExtension(name),
      isHidden: name.startsWith('.'),
      isNoise: false,
    });
  }

  entries.sort((left, right) => {
    if (left.isDir !== right.isDir) return left.isDir ? -1 : 1;
    return left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: 'base' });
  });

  return entries;
}

function buildTabularPageFromRows(
  headers: string[],
  allRows: string[][],
  searchQuery: string,
): TabularPage {
  const query = searchQuery.trim().toLowerCase();
  const rows = allRows
    .map((cells, idx) => ({ rowIndex: idx + 1, cells: [...cells] }))
    .filter((row) => !query || row.cells.some((cell) => cell.toLowerCase().includes(query)));

  return {
    headers: [...headers],
    rows,
    pageIndex: 1,
    pageSize: 200,
    totalRows: allRows.length,
    totalMatchedRows: rows.length,
    totalColumns: headers.length,
    sheetStartRow: 1,
    sheetStartCol: 1,
  };
}

function buildCsvTabularPage(csvContent: string, searchQuery: string): TabularPage {
  const lines = csvContent.split(/\r?\n/).filter((line) => line.length > 0);
  const headers = lines[0]?.split(',') ?? [];
  const allRows = lines.slice(1).map((line) => line.split(','));
  return buildTabularPageFromRows(headers, allRows, searchQuery);
}

export async function installDevBrowserMockIfNeeded(options: {
  onOpenDocument: (filePath: string) => Promise<void>;
  onOpenWorkspace?: (folderPath: string) => Promise<void>;
}): Promise<void> {
  if (!import.meta.env.DEV || typeof window === 'undefined' || '__TAURI_INTERNALS__' in window) {
    return;
  }

  const { mockIPC, mockWindows } = await import('@tauri-apps/api/mocks');
  const { files: mockFiles, directories: mockDirectories, excelWorkbooks } =
    await createSeedMockWorkspace();

  mockWindows('main');
  mockIPC((command, args) => {
    const payload = (args ?? {}) as Record<string, unknown>;

    if (command === 'startup_args') {
      return [];
    }

    if (command === 'read_dir_entries') {
      const dirPath = String(payload.path ?? '');
      if (!mockDirectories.has(dirPath)) {
        throw JSON.stringify({ code: 'NOT_FOUND', message: `Directory not found: ${dirPath}` });
      }
      return buildDirectoryEntries(dirPath, mockFiles, mockDirectories);
    }

    if (command === 'scan_workspace_files') {
      const rootDir = String(payload.rootPath ?? '');
      if (!mockDirectories.has(rootDir)) {
        throw JSON.stringify({ code: 'NOT_FOUND', message: `Directory not found: ${rootDir}` });
      }
      const prefix = `${rootDir.replace(/\/+$/, '')}/`;
      const results: WorkspaceFileEntry[] = [];
      for (const filePath of mockFiles.keys()) {
        if (!filePath.startsWith(prefix)) continue;
        const relativePath = filePath.slice(prefix.length);
        const segments = relativePath.split('/');
        if (segments.some((seg) => NOISE_DIR_NAMES.has(seg) || seg === '.git')) continue;
        results.push({
          name: getFileName(filePath),
          relativePath,
          fullPath: filePath,
          ext: getFileExtension(filePath),
        });
      }
      results.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
      return results;
    }

    if (command === 'is_directory') {
      const candidatePath = String(payload.path ?? '');
      return mockDirectories.has(candidatePath);
    }

    if (command === 'create_file') {
      const parentDir = String(payload.parentDir ?? '');
      const fileName = String(payload.fileName ?? '').trim();
      const targetPath = joinChildPath(parentDir, fileName);
      if (mockFiles.has(targetPath) || mockDirectories.has(targetPath)) {
        throw JSON.stringify({ code: 'ALREADY_EXISTS', message: 'File already exists.' });
      }
      mockFiles.set(targetPath, {
        content: '',
        isReadOnly: false,
        isLargeText: false,
        modifiedMs: Date.now(),
      });
      return {
        name: fileName,
        path: targetPath,
        isDir: false,
        ext: getFileExtension(fileName),
        isHidden: fileName.startsWith('.'),
        isNoise: false,
      } satisfies DirectoryEntry;
    }

    if (command === 'create_dir') {
      const parentDir = String(payload.parentDir ?? '');
      const dirName = String(payload.dirName ?? '').trim();
      const targetPath = joinChildPath(parentDir, dirName);
      if (mockFiles.has(targetPath) || mockDirectories.has(targetPath)) {
        throw JSON.stringify({ code: 'ALREADY_EXISTS', message: 'Folder already exists.' });
      }
      mockDirectories.add(targetPath);
      return {
        name: dirName,
        path: targetPath,
        isDir: true,
        ext: '',
        isHidden: dirName.startsWith('.'),
        isNoise: NOISE_DIR_NAMES.has(dirName),
      } satisfies DirectoryEntry;
    }

    if (command === 'rename_entry') {
      const oldPath = String(payload.oldPath ?? '');
      const newName = String(payload.newName ?? '').trim();
      const parentDir = getParentDirectory(oldPath);
      const nextPath = joinChildPath(parentDir, newName);
      if (mockFiles.has(nextPath) || mockDirectories.has(nextPath)) {
        throw JSON.stringify({ code: 'ALREADY_EXISTS', message: 'Target already exists.' });
      }
      if (mockFiles.has(oldPath)) {
        const record = mockFiles.get(oldPath) as MockFileRecord;
        mockFiles.delete(oldPath);
        mockFiles.set(nextPath, record);
        return {
          name: newName,
          path: nextPath,
          isDir: false,
          ext: getFileExtension(newName),
          isHidden: newName.startsWith('.'),
          isNoise: false,
        } satisfies DirectoryEntry;
      }
      if (mockDirectories.has(oldPath)) {
        const slashPrefix = `${oldPath}/`;
        for (const dirEntry of Array.from(mockDirectories)) {
          if (dirEntry === oldPath || dirEntry.startsWith(slashPrefix)) {
            mockDirectories.delete(dirEntry);
            mockDirectories.add(`${nextPath}${dirEntry.slice(oldPath.length)}`);
          }
        }
        for (const [fileEntry, record] of Array.from(mockFiles.entries())) {
          if (fileEntry.startsWith(slashPrefix)) {
            mockFiles.delete(fileEntry);
            mockFiles.set(`${nextPath}${fileEntry.slice(oldPath.length)}`, record);
          }
        }
        return {
          name: newName,
          path: nextPath,
          isDir: true,
          ext: '',
          isHidden: newName.startsWith('.'),
          isNoise: NOISE_DIR_NAMES.has(newName),
        } satisfies DirectoryEntry;
      }
      throw JSON.stringify({ code: 'NOT_FOUND', message: 'Entry not found.' });
    }

    if (command === 'reveal_in_explorer' || command === 'open_parent_folder' || command === 'open_with_default_app') {
      return null;
    }

    if (command === 'probe_file') {
      const targetPath = String(payload.path ?? '');
      const record = mockFiles.get(targetPath);
      if (!record) {
        throw JSON.stringify({ code: 'NOT_FOUND', message: `Mock file not found: ${targetPath}` });
      }
      const probe: FileProbe = {
        filePath: targetPath,
        fileSizeBytes: record.binaryBytes
          ? record.binaryBytes.byteLength
          : record.isLargeText
            ? 8_400_000
            : record.content.length,
        isBinary: Boolean(record.binaryBytes),
        isLargeText: record.isLargeText,
        isReadOnly: record.isReadOnly,
        modifiedMs: record.modifiedMs,
        lineEnding: record.content.includes('\r\n') ? 'CRLF' : 'LF',
        estimatedLines: record.binaryBytes ? 0 : record.content.split(/\r?\n/).length,
      };
      return probe;
    }

    if (command === 'get_file_mtime') {
      const targetPath = String(payload.path ?? '');
      return mockFiles.get(targetPath)?.modifiedMs ?? 0;
    }

    if (command === 'read_text_file') {
      const targetPath = String(payload.path ?? '');
      return mockFiles.get(targetPath)?.content ?? '';
    }

    if (command === 'read_binary_file') {
      const targetPath = String(payload.path ?? '');
      const bytes = mockFiles.get(targetPath)?.binaryBytes;
      if (!bytes) {
        throw JSON.stringify({ code: 'NOT_FOUND', message: `Binary file not found: ${targetPath}` });
      }
      return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    }

    if (command === 'read_text_file_window') {
      const targetPath = String(payload.path ?? '');
      const startLine = Number(payload.startLine ?? 0);
      const lineCount = Number(payload.lineCount ?? 200);
      const allLines = (mockFiles.get(targetPath)?.content ?? '').split(/\r?\n/);
      const slice = allLines.slice(startLine, startLine + lineCount);
      const result: TextWindow = {
        startLine,
        totalLines: allLines.length,
        lines: slice,
        hasMore: startLine + slice.length < allLines.length,
      };
      return result;
    }

    if (command === 'save_text_file') {
      const targetPath = String(payload.path ?? '');
      const nextContent = String(payload.content ?? '');
      const existing = mockFiles.get(targetPath);
      mockFiles.set(targetPath, {
        content: nextContent,
        isReadOnly: existing?.isReadOnly ?? false,
        isLargeText: existing?.isLargeText ?? false,
        modifiedMs: Date.now(),
      });
      return null;
    }

    if (command === 'query_csv_page') {
      const targetPath = String(payload.path ?? '');
      const searchQuery = String(payload.searchQuery ?? '');
      return buildCsvTabularPage(mockFiles.get(targetPath)?.content ?? '', searchQuery);
    }

    if (command === 'apply_csv_patches') {
      const sourcePath = String(payload.sourcePath ?? '');
      const targetPath = String(payload.targetPath ?? sourcePath);
      const patches = (payload.patches as CellPatch[] | undefined) ?? [];
      const rawCsv = mockFiles.get(sourcePath)?.content ?? '';
      const lines = rawCsv.split(/\r?\n/).filter((line) => line.length > 0);
      const table = lines.map((line) => line.split(','));
      for (const patch of patches) {
        if (table[patch.rowIndex]) {
          table[patch.rowIndex][patch.colIndex] = patch.value;
        }
      }
      const existing = mockFiles.get(sourcePath);
      mockFiles.set(targetPath, {
        content: table.map((row) => row.join(',')).join('\n'),
        isReadOnly: existing?.isReadOnly ?? false,
        isLargeText: false,
        modifiedMs: Date.now(),
      });
      return null;
    }

    if (command === 'list_excel_sheets') {
      const targetPath = String(payload.path ?? '');
      const workbook = excelWorkbooks.get(targetPath);
      if (!workbook) {
        return { sheetNames: ['Sheet1'], activeSheet: 'Sheet1' } satisfies ExcelSheetSummary;
      }
      return {
        sheetNames: workbook.sheetNames,
        activeSheet: workbook.sheetNames[0] ?? '',
      } satisfies ExcelSheetSummary;
    }

    if (command === 'query_excel_page') {
      const targetPath = String(payload.path ?? '');
      const sheetName = String(payload.sheetName ?? '');
      const searchQuery = String(payload.searchQuery ?? '');
      const workbook = excelWorkbooks.get(targetPath);
      const activeSheetName = sheetName || workbook?.sheetNames[0] || '';
      const sheet = workbook?.sheets.get(activeSheetName);
      if (!sheet) {
        return buildTabularPageFromRows([], [], searchQuery);
      }
      return buildTabularPageFromRows(sheet.headers, sheet.rows, searchQuery);
    }

    if (command === 'patch_xlsx_cells') {
      const sourcePath = String(payload.sourcePath ?? '');
      const targetPath = String(payload.targetPath ?? '') || sourcePath;
      const edits = (payload.edits as XlsxCellEdit[] | undefined) ?? [];
      const workbook = excelWorkbooks.get(sourcePath);
      if (workbook) {
        for (const edit of edits) {
          const sheet = workbook.sheets.get(edit.sheetName);
          const zeroDataRow = edit.row - 2;
          const zeroCol = edit.col - 1;
          if (sheet && zeroDataRow >= 0 && sheet.rows[zeroDataRow]) {
            sheet.rows[zeroDataRow][zeroCol] = edit.value;
          }
        }
        const record = mockFiles.get(sourcePath);
        if (record) {
          mockFiles.set(targetPath, { ...record, modifiedMs: Date.now() });
        }
      }
      return null;
    }

    if (command === 'patch_docx_paragraphs') {
      const sourcePath = String(payload.sourcePath ?? '');
      const targetPath = String(payload.targetPath ?? '') || sourcePath;
      const edits = (payload.edits as DocxParagraphEdit[] | undefined) ?? [];
      const sourceRecord = mockFiles.get(sourcePath);
      if (sourceRecord) {
        mockFiles.set(targetPath, {
          ...sourceRecord,
          modifiedMs: Date.now(),
        });
      }
      void edits;
      return null;
    }

    if (command === 'plugin:dialog|confirm' || command === 'plugin:dialog|ask') {
      return true;
    }

    if (command === 'plugin:event|listen') {
      return 1;
    }

    return null;
  });

  window.__BLINKDOC_TEST__ = {
    openMockFile: async (filePath: string) => {
      await options.onOpenDocument(filePath);
    },
    openMockWorkspace: async (folderPath = MOCK_WORKSPACE_ROOT) => {
      await options.onOpenWorkspace?.(folderPath);
    },
    openStressTabs: async (count = DEFAULT_STRESS_TAB_COUNT) => {
      const baseNames = [
        'main.rs',
        'README.md',
        'metrics.csv',
        'readonly.log',
        'huge.log',
        'theme.css',
        'WorkbenchTitleBar.svelte',
        'StatusBar.svelte',
        'CommandPalette.svelte',
        'ViewerHost.svelte',
        'ipc.ts',
        'shortcuts.ts',
        'tabs.svelte.ts',
        'Cargo.toml',
        'tauri.conf.json',
        'package.json',
      ];
      for (let idx = 0; idx < count; idx++) {
        const fileName = baseNames[idx % baseNames.length];
        const seedPaths = [
          '/workspace/src/main.rs',
          '/workspace/README.md',
          '/workspace/metrics.csv',
          '/workspace/readonly.log',
          '/workspace/huge.log',
        ];
        const filePath = idx < seedPaths.length ? seedPaths[idx] : `/workspace/stress/${idx + 1}-${fileName}`;
        if (!mockFiles.has(filePath)) {
          mockFiles.set(filePath, {
            content: `// Stress tab ${idx + 1}: ${fileName}\nexport const tabIndex = ${idx + 1};\n`,
            isReadOnly: false,
            isLargeText: false,
            modifiedMs: Date.now(),
          });
        }
        await options.onOpenDocument(filePath);
      }
    },
    getMockFileContent: (filePath: string) => mockFiles.get(filePath)?.content,
    simulateExternalModify: (filePath: string, nextContent: string) => {
      const existing = mockFiles.get(filePath);
      if (!existing) return;
      mockFiles.set(filePath, {
        ...existing,
        content: nextContent,
        modifiedMs: Date.now() + 1000,
      });
    },
  };

  const searchParams = new URLSearchParams(window.location.search);
  const stressParam = searchParams.get('mockStress');
  const requestedStressCount = stressParam ? Number.parseInt(stressParam, 10) : 0;

  if (searchParams.get('mockPhase4') === '1') {
    await options.onOpenDocument(`${MOCK_WORKSPACE_ROOT}/src-tauri/src/lib.rs`);
  } else if (searchParams.get('mockPhase3') === '1') {
    await options.onOpenWorkspace?.(MOCK_WORKSPACE_ROOT);
    await options.onOpenDocument(`${MOCK_WORKSPACE_ROOT}/src-tauri/src/lib.rs`);
    await options.onOpenDocument(`${MOCK_WORKSPACE_ROOT}/README.md`);
    await options.onOpenDocument(`${MOCK_WORKSPACE_ROOT}/docs/spec.docx`);
    await options.onOpenDocument(`${MOCK_WORKSPACE_ROOT}/docs/budget.xlsx`);
    await options.onOpenDocument(`${MOCK_WORKSPACE_ROOT}/docs/metrics.csv`);
    await options.onOpenDocument(`${MOCK_WORKSPACE_ROOT}/docs/report.pdf`);
    await options.onOpenDocument(`${MOCK_WORKSPACE_ROOT}/README.md`);
  } else if (searchParams.get('mockWorkspace') === '1') {
    await options.onOpenWorkspace?.(MOCK_WORKSPACE_ROOT);
    await options.onOpenDocument(`${MOCK_WORKSPACE_ROOT}/README.md`);
  } else if (requestedStressCount > 0) {
    await window.__BLINKDOC_TEST__.openStressTabs(requestedStressCount);
  } else {
    await options.onOpenDocument('/workspace/src/main.rs');
  }
}
