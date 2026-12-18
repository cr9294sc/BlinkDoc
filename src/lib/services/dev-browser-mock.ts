import type { FileProbe, TabularPage, TextWindow } from '$lib/types/document';

interface MockFileRecord {
  content: string;
  isReadOnly: boolean;
  isLargeText: boolean;
}

interface BlinkDocDevTestBridge {
  openMockFile: (filePath: string) => Promise<void>;
  openStressTabs: (count?: number) => Promise<void>;
  getMockFileContent: (filePath: string) => string | undefined;
}

declare global {
  interface Window {
    __BLINKDOC_TEST__?: BlinkDocDevTestBridge;
  }
}

const DEFAULT_STRESS_TAB_COUNT = 16;
const MOCK_LARGE_FILE_BYTES = 8_400_000;
const DEFAULT_MOCK_PAGE_SIZE = 200;
const DEFAULT_MOCK_WINDOW_LINES = 200;

function createSeedMockFiles(): Map<string, MockFileRecord> {
  return new Map<string, MockFileRecord>([
    [
      '/workspace/src/main.rs',
      {
        content: [
          'fn main() {',
          '    println!("BlinkDoc Phase 1 — Direct Edit Mode");',
          '}',
          '',
        ].join('\n'),
        isReadOnly: false,
        isLargeText: false,
      },
    ],
    [
      '/workspace/README.md',
      {
        content: [
          '# BlinkDoc Workbench',
          '',
          'Open any text, code, Markdown, CSV, Excel, or Word file to edit directly.',
          '',
          '- Zero outer scrollbars',
          '- Tab horizontal wheel scroll with edge fade',
          '- Atomic save on Ctrl+S',
        ].join('\n'),
        isReadOnly: false,
        isLargeText: false,
      },
    ],
    [
      '/workspace/metrics.csv',
      {
        content: 'Module,TargetMs,ActualMs,Status\nStartup,120,78,Pass\nTabSwitch,16,4,Pass\nSave,40,11,Pass',
        isReadOnly: false,
        isLargeText: false,
      },
    ],
    [
      '/workspace/readonly.log',
      {
        content: '[INFO] Mounted read-only system audit log\n[WARN] Write access denied by OS permissions',
        isReadOnly: true,
        isLargeText: false,
      },
    ],
    [
      '/workspace/huge.log',
      {
        content: Array.from(
          { length: 60 },
          (_, idx) => `[2026-12-18 09:00:${String(idx).padStart(2, '0')}] INFO Streaming window line #${idx + 1}`,
        ).join('\n'),
        isReadOnly: false,
        isLargeText: true,
      },
    ],
  ]);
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
    pageSize: DEFAULT_MOCK_PAGE_SIZE,
    totalRows: Math.max(0, lines.length - 1),
    totalMatchedRows: rows.length,
    totalColumns: headers.length,
  };
}

export async function installDevBrowserMockIfNeeded(options: {
  onOpenDocument: (filePath: string) => Promise<void>;
}): Promise<void> {
  if (!import.meta.env.DEV || typeof window === 'undefined' || '__TAURI_INTERNALS__' in window) {
    return;
  }

  const { mockIPC, mockWindows } = await import('@tauri-apps/api/mocks');
  const mockFiles = createSeedMockFiles();
  const seedPaths = Array.from(mockFiles.keys());

  mockWindows('main');
  mockIPC(
    (command, args) => {
      const payload = (args ?? {}) as Record<string, unknown>;

      if (command === 'startup_args') {
        return [];
      }

      if (command === 'probe_file') {
        const targetPath = String(payload.path ?? '');
        const record = mockFiles.get(targetPath);
        if (!record) {
          throw JSON.stringify({ code: 'NOT_FOUND', message: `Mock file not found: ${targetPath}` });
        }
        const probe: FileProbe = {
          filePath: targetPath,
          fileSizeBytes: record.isLargeText ? MOCK_LARGE_FILE_BYTES : record.content.length,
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
        const lineCount = Number(payload.lineCount ?? DEFAULT_MOCK_WINDOW_LINES);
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

      return null;
    },
    { shouldMockEvents: true },
  );

  window.__BLINKDOC_TEST__ = {
    openMockFile: async (filePath: string) => {
      await options.onOpenDocument(filePath);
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
        const filePath =
          idx < seedPaths.length
            ? seedPaths[idx]
            : `/workspace/stress/${idx + 1}-${fileName}`;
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

  const stressParam = new URLSearchParams(window.location.search).get('mockStress');
  const requestedStressCount = stressParam ? Number.parseInt(stressParam, 10) : 0;
  if (requestedStressCount > 0) {
    await window.__BLINKDOC_TEST__.openStressTabs(requestedStressCount);
  } else {
    await options.onOpenDocument('/workspace/src/main.rs');
  }
}
