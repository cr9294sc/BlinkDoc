export interface CsvDraftState {
  pendingPatches: Map<string, string>;
  baselineValues: Map<string, string>;
  pageIndex: number;
  searchQuery: string;
}

const draftsByTabId = new Map<string, CsvDraftState>();

function ensureCsvDraft(tabId: string): CsvDraftState {
  const existing = draftsByTabId.get(tabId);
  if (existing) {
    return existing;
  }
  const created: CsvDraftState = {
    pendingPatches: new Map<string, string>(),
    baselineValues: new Map<string, string>(),
    pageIndex: 1,
    searchQuery: '',
  };
  draftsByTabId.set(tabId, created);
  return created;
}

export function getCsvDraft(tabId: string): CsvDraftState {
  return ensureCsvDraft(tabId);
}

export function recordCsvCellPatch(
  tabId: string,
  edit: { rowIndex: number; colIndex: number; baselineValue: string; nextValue: string },
): boolean {
  const draft = ensureCsvDraft(tabId);
  const cellKey = `${edit.rowIndex}:${edit.colIndex}`;

  if (!draft.baselineValues.has(cellKey)) {
    draft.baselineValues.set(cellKey, edit.baselineValue);
  }

  const originalValue = draft.baselineValues.get(cellKey) ?? edit.baselineValue;
  if (edit.nextValue === originalValue) {
    draft.pendingPatches.delete(cellKey);
    draft.baselineValues.delete(cellKey);
  } else {
    draft.pendingPatches.set(cellKey, edit.nextValue);
  }

  return draft.pendingPatches.size > 0;
}

export function updateCsvDraftView(
  tabId: string,
  view: { pageIndex?: number; searchQuery?: string },
): void {
  const draft = ensureCsvDraft(tabId);
  if (view.pageIndex !== undefined) {
    draft.pageIndex = view.pageIndex;
  }
  if (view.searchQuery !== undefined) {
    draft.searchQuery = view.searchQuery;
  }
}

export function clearCsvDraftPatches(tabId: string): void {
  const draft = draftsByTabId.get(tabId);
  if (!draft) return;
  draft.pendingPatches.clear();
  draft.baselineValues.clear();
}

export function deleteCsvDraft(tabId: string): void {
  draftsByTabId.delete(tabId);
}

export function hasCsvPendingPatches(tabId: string): boolean {
  const draft = draftsByTabId.get(tabId);
  return Boolean(draft && draft.pendingPatches.size > 0);
}
