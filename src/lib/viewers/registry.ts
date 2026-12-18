import type { ViewerId, ViewerPlugin } from '$lib/types/viewer';

function withViewerDefaults(
  plugin: Omit<ViewerPlugin, 'supportsEdit' | 'savePolicy'> &
    Partial<Pick<ViewerPlugin, 'supportsEdit' | 'savePolicy'>>,
): ViewerPlugin {
  return {
    supportsEdit: false,
    savePolicy: 'none',
    ...plugin,
  };
}

export const VIEWER_REGISTRY: Readonly<Record<ViewerId, ViewerPlugin>> = Object.freeze({
  text: withViewerDefaults({
    id: 'text',
    labelKey: 'viewer_text',
    extensions: ['*'],
    isDefaultForExtensions: [],
    supportsEdit: true,
    savePolicy: 'direct',
    load: () => import('../../viewers/text/TextViewer.svelte'),
  }),
  markdown: withViewerDefaults({
    id: 'markdown',
    labelKey: 'viewer_markdown',
    extensions: ['md', 'markdown'],
    isDefaultForExtensions: ['md', 'markdown'],
    supportsEdit: true,
    savePolicy: 'direct',
    load: () => import('../../viewers/markdown/MarkdownViewer.svelte'),
  }),
  csv: withViewerDefaults({
    id: 'csv',
    labelKey: 'viewer_csv',
    extensions: ['csv', 'tsv'],
    isDefaultForExtensions: ['csv', 'tsv'],
    supportsEdit: true,
    savePolicy: 'direct',
    load: () => import('../../viewers/csv/CsvViewer.svelte'),
  }),
  excel: withViewerDefaults({
    id: 'excel',
    labelKey: 'viewer_excel',
    extensions: ['xlsx', 'xls', 'xlsm', 'xlsb', 'ods'],
    isDefaultForExtensions: ['xlsx', 'xls', 'xlsm', 'xlsb', 'ods'],
    supportsEdit: true,
    savePolicy: 'direct',
    load: () => import('../../viewers/excel/ExcelViewer.svelte'),
  }),
  word: withViewerDefaults({
    id: 'word',
    labelKey: 'viewer_word',
    extensions: ['docx', 'doc', 'rtf'],
    isDefaultForExtensions: ['docx', 'doc', 'rtf'],
    supportsEdit: true,
    savePolicy: 'direct',
    load: () => import('../../viewers/word/WordViewer.svelte'),
  }),
  pdf: withViewerDefaults({
    id: 'pdf',
    labelKey: 'viewer_pdf',
    extensions: ['pdf'],
    isDefaultForExtensions: ['pdf'],
    supportsEdit: false,
    savePolicy: 'copy-only',
    load: () => import('../../viewers/pdf/PdfViewer.svelte'),
  }),
});

export function assertViewerRegistryValid(): void {
  const missingFields: string[] = [];
  for (const [key, plugin] of Object.entries(VIEWER_REGISTRY)) {
    if (!plugin.id) missingFields.push(`${key}.id`);
    if (!plugin.labelKey) missingFields.push(`${key}.labelKey`);
    if (!Array.isArray(plugin.extensions)) missingFields.push(`${key}.extensions`);
    if (typeof plugin.load !== 'function') missingFields.push(`${key}.load`);
  }
  if (missingFields.length > 0) {
    throw new Error(`[ViewerRegistry] Missing required fields: ${missingFields.join(', ')}`);
  }
}

export function getViewerPlugin(viewerId: ViewerId): ViewerPlugin {
  return VIEWER_REGISTRY[viewerId] ?? VIEWER_REGISTRY.text;
}

export function getDefaultViewerId(extension: string): ViewerId {
  const normalized = extension.toLowerCase();
  for (const plugin of Object.values(VIEWER_REGISTRY)) {
    if (plugin.isDefaultForExtensions.includes(normalized)) {
      return plugin.id;
    }
  }
  return 'text';
}

export function getAvailableViewersForExtension(extension: string): ViewerPlugin[] {
  const normalized = extension.toLowerCase();
  const isBinaryOnly = ['pdf', 'xlsx', 'xls', 'xlsm', 'xlsb', 'ods', 'docx', 'doc', 'rtf'].includes(
    normalized,
  );
  const matching = Object.values(VIEWER_REGISTRY).filter((plugin) =>
    plugin.extensions.includes(normalized),
  );
  if (isBinaryOnly) {
    return matching;
  }
  return [...matching.filter((plugin) => plugin.id !== 'text'), VIEWER_REGISTRY.text];
}
