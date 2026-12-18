import { getFileExtension, getFileName, getParentDirectory, joinChildPath } from '$lib/common/file-path';
import type { DirectoryEntry, FileProbe, TabularPage, TextWindow } from '$lib/types/document';

interface MockFileRecord {
  content: string;
  isReadOnly: boolean;
  isLargeText: boolean;
}

interface BlinkDocDevTestBridge {
  openMockFile: (filePath: string) => Promise<void>;
  openMockWorkspace: (folderPath?: string) => Promise<void>;
  openStressTabs: (count?: number) => Promise<void>;
  getMockFileContent: (filePath: string) => string | undefined;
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

function createSeedMockWorkspace(): {
  files: Map<string, MockFileRecord>;
  directories: Set<string>;
} {
  const files = new Map<string, MockFileRecord>([
    [
      `${MOCK_WORKSPACE_ROOT}/README.md`,
      {
        content: [
          '# BlinkDoc Workbench',
          '',
          'Phase 2 — Lazy Rust Directory IPC & Virtualized Explorer Sidebar.',
          '',
          '- Single-layer directory reads with noise badges',
          '- 1D flattened virtual scrolling over 1,500+ entries',
          '- Smooth 180px–420px splitter resize',
        ].join('\n'),
        isReadOnly: false,
        isLargeText: false,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/package.json`,
      {
        content: '{\n  "name": "blinkdoc",\n  "version": "0.1.0"\n}\n',
        isReadOnly: false,
        isLargeText: false,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/src/routes/+page.svelte`,
      {
        content: '<main class="app-shell"><!-- BlinkDoc Page --></main>\n',
        isReadOnly: false,
        isLargeText: false,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/src/shell/Sidebar.svelte`,
      {
        content: '<aside class="workbench-sidebar"><!-- Virtualized Explorer --></aside>\n',
        isReadOnly: false,
        isLargeText: false,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/src-tauri/src/lib.rs`,
      {
        content: [
          'pub fn run() {',
          '    println!("BlinkDoc Phase 2 — Workspace Ready");',
          '}',
          '',
        ].join('\n'),
        isReadOnly: false,
        isLargeText: false,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/docs/metrics.csv`,
      {
        content: 'Module,TargetMs,ActualMs,Status\nStartup,120,78,Pass\nTreeExpand,20,3,Pass',
        isReadOnly: false,
        isLargeText: false,
      },
    ],
    [
      `${MOCK_WORKSPACE_ROOT}/docs/readonly.log`,
      {
        content: '[INFO] Mounted read-only system audit log\n[WARN] Write access denied by OS permissions',
        isReadOnly: true,
        isLargeText: false,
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
      },
    ],
    // Standalone Phase 1 stress paths
    [
      '/workspace/src/main.rs',
      {
        content: 'fn main() {\n    println!("BlinkDoc Phase 1 — Direct Edit Mode");\n}\n',
        isReadOnly: false,
        isLargeText: false,
      },
    ],
    [
      '/workspace/README.md',
      {
        content: '# BlinkDoc\n\nDirect editing enabled.\n',
        isReadOnly: false,
        isLargeText: false,
      },
    ],
    [
      '/workspace/metrics.csv',
      {
        content: 'Module,TargetMs,ActualMs,Status\nStartup,120,78,Pass',
        isReadOnly: false,
        isLargeText: false,
      },
    ],
    [
      '/workspace/readonly.log',
      {
        content: '[INFO] Read-only audit log',
        isReadOnly: true,
        isLargeText: false,
      },
    ],
    [
      '/workspace/huge.log',
      {
        content: '[INFO] Huge streaming log line 1',
        isReadOnly: false,
        isLargeText: true,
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
    });
  }

  return { files, directories };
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

function buildCsvTabularPage(csvContent: string, searchQuery: string): TabularPage {
  const lines = csvContent.split(/\r?\n/).filter((line) => line.length > 0);
  const headers = lines[0]?.split(',') ?? [];
  const query = searchQuery.trim().toLowerCase();
  const rows = lines
    .slice(1)
    .map((line, idx) => ({ rowIndex: idx + 1, cells: line.split(',') }))
    .filter((row) => !query || row.cells.some((cell) => cell.toLowerCase().includes(query)));

  return {
    headers,
    rows,
    pageIndex: 1,
    pageSize: 200,
    totalRows: Math.max(0, lines.length - 1),
    totalMatchedRows: rows.length,
    totalColumns: headers.length,
  };
}

export async function installDevBrowserMockIfNeeded(options: {
  onOpenDocument: (filePath: string) => Promise<void>;
  onOpenWorkspace?: (folderPath: string) => Promise<void>;
}): Promise<void> {
  if (!import.meta.env.DEV || typeof window === 'undefined' || '__TAURI_INTERNALS__' in window) {
    return;
  }

  const { mockIPC, mockWindows } = await import('@tauri-apps/api/mocks');
  const { files: mockFiles, directories: mockDirectories } = createSeedMockWorkspace();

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
      mockFiles.set(targetPath, { content: '', isReadOnly: false, isLargeText: false });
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
        fileSizeBytes: record.isLargeText ? 8_400_000 : record.content.length,
        isBinary: false,
        isLargeText: record.isLargeText,
        isReadOnly: record.isReadOnly,
        lineEnding: record.content.includes('\r\n') ? 'CRLF' : 'LF',
        estimatedLines: record.content.split(/\r?\n/).length,
      };
      return probe;
    }

    if (command === 'read_text_file') {
      const targetPath = String(payload.path ?? '');
      return mockFiles.get(targetPath)?.content ?? '';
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
      });
      return null;
    }

    if (command === 'query_csv_page') {
      const targetPath = String(payload.path ?? '');
      const searchQuery = String(payload.searchQuery ?? '');
      return buildCsvTabularPage(mockFiles.get(targetPath)?.content ?? '', searchQuery);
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
        'TabBar.svelte',
        'StatusBar.svelte',
        'TitleBar.svelte',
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
          });
        }
        await options.onOpenDocument(filePath);
      }
    },
    getMockFileContent: (filePath: string) => mockFiles.get(filePath)?.content,
  };

  const searchParams = new URLSearchParams(window.location.search);
  const stressParam = searchParams.get('mockStress');
  const requestedStressCount = stressParam ? Number.parseInt(stressParam, 10) : 0;

  if (searchParams.get('mockWorkspace') === '1') {
    await options.onOpenWorkspace?.(MOCK_WORKSPACE_ROOT);
    await options.onOpenDocument(`${MOCK_WORKSPACE_ROOT}/README.md`);
  } else if (requestedStressCount > 0) {
    await window.__BLINKDOC_TEST__.openStressTabs(requestedStressCount);
  } else {
    await options.onOpenDocument('/workspace/src/main.rs');
  }
}
