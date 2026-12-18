import { untrack } from 'svelte';
import { getFileExtension, getFileName, toSafeFileBaseName } from '$lib/common/file-path';
import { t } from '$lib/i18n/index.svelte';
import {
  confirmActionDialog,
  DocumentIpcError,
  fetchBinaryDocument,
  fetchFileMtime,
  fetchFileProbe,
  fetchTextDocument,
  openDocumentDialog,
  openDocumentWindow,
  saveBinaryDocument,
  saveDocumentDialog,
  saveTextDocument,
} from '$lib/services/ipc';
import type { CursorPosition, DocumentTab, OutlineHeading, ReadOnlyReason } from '$lib/types/document';
import type { ViewerHandle, ViewerId } from '$lib/types/viewer';
import { getDefaultViewerId, getViewerPlugin } from '$lib/viewers/registry';
import { persistSessionSnapshot, restoreSessionSnapshot } from './session';
import { showToast } from './toast.svelte';

const BINARY_EXTENSIONS = new Set([
  'pdf',
  'xlsx',
  'xls',
  'xlsm',
  'xlsb',
  'ods',
  'docx',
  'doc',
  'rtf',
]);

let tabSequence = 0;
const initialBlankTab = createBlankTab();
let tabs = $state<DocumentTab[]>([initialBlankTab]);
let activeTabId = $state<string>(initialBlankTab.id);
const viewerHandlesByTabId = new Map<string, ViewerHandle>();
let outlineHeadingsByTabId = $state<Record<string, OutlineHeading[]>>({});
let documentOpenedListener: ((filePath: string) => Promise<void> | void) | null = null;
let isCheckingExternalChange = false;

function genTabId(): string {
  tabSequence += 1;
  return `tab-${Date.now()}-${tabSequence}`;
}

function createBlankTab(overrides?: Partial<DocumentTab>): DocumentTab {
  const id = genTabId();
  return {
    id,
    title: t('untitled_doc'),
    filePath: null,
    content: '',
    originalContent: '',
    binaryBytes: null,
    extension: '',
    fileSizeBytes: 0,
    isLargeText: false,
    isBinaryDocument: false,
    isFileReadOnly: false,
    isUserLocked: false,
    isDirty: false,
    isPinned: false,
    modifiedMs: 0,
    hasExternalModification: false,
    reloadVersion: 0,
    viewerId: 'text',
    lineEnding: 'CRLF',
    encoding: 'UTF-8',
    cursorPos: { line: 1, col: 1, selectionLen: 0 },
    ...overrides,
  };
}

function isBlankReusableTab(candidate: DocumentTab | undefined): candidate is DocumentTab {
  return Boolean(
    candidate &&
      !candidate.filePath &&
      !candidate.isDirty &&
      candidate.content === '' &&
      !candidate.binaryBytes,
  );
}

function removeTabAuxiliaryState(tabId: string): void {
  viewerHandlesByTabId.delete(tabId);
  if (tabId in outlineHeadingsByTabId) {
    const nextOutlines = { ...outlineHeadingsByTabId };
    delete nextOutlines[tabId];
    outlineHeadingsByTabId = nextOutlines;
  }
}

export function registerDocumentOpenedListener(
  listener: ((filePath: string) => Promise<void> | void) | null,
): void {
  documentOpenedListener = listener;
}

export function getTabReadOnlyReason(tab: DocumentTab | undefined): ReadOnlyReason | null {
  if (!tab) return null;
  if (tab.viewerId === 'pdf') return 'pdf';
  if (tab.isLargeText) return 'large-file';
  if (tab.viewerId === 'word' && (tab.extension === 'doc' || tab.extension === 'rtf')) {
    return 'legacy-binary';
  }
  if (tab.isFileReadOnly) return 'permission-denied';
  if (tab.isUserLocked) return 'user-locked';
  return null;
}

export function isTabReadOnly(tab: DocumentTab | undefined): boolean {
  return getTabReadOnlyReason(tab) !== null;
}

export function getTabs(): DocumentTab[] {
  return tabs;
}

export function getActiveTabId(): string {
  return activeTabId;
}

export function getActiveTab(): DocumentTab | undefined {
  return tabs.find((tab) => tab.id === activeTabId) ?? tabs[0];
}

export function registerTabViewerHandle(tabId: string, handle: ViewerHandle | null): void {
  if (handle) {
    viewerHandlesByTabId.set(tabId, handle);
  } else {
    viewerHandlesByTabId.delete(tabId);
  }
}

export function getActiveViewerHandle(): ViewerHandle | null {
  return viewerHandlesByTabId.get(activeTabId) ?? null;
}

export function getActiveOutlineHeadings(): OutlineHeading[] {
  return outlineHeadingsByTabId[activeTabId] ?? [];
}

export function setTabOutlineHeadings(tabId: string, headings: OutlineHeading[]): void {
  untrack(() => {
    outlineHeadingsByTabId = { ...outlineHeadingsByTabId, [tabId]: headings };
  });
}

export function selectTab(tabId: string): void {
  activeTabId = tabId;
}

export function createEmptyTab(): void {
  const blank = createBlankTab();
  tabs.push(blank);
  activeTabId = blank.id;
}

export function cycleActiveTab(direction: 'next' | 'prev'): void {
  if (tabs.length <= 1) return;
  const currentIdx = tabs.findIndex((tab) => tab.id === activeTabId);
  const delta = direction === 'prev' ? -1 : 1;
  const nextIdx = (currentIdx + delta + tabs.length) % tabs.length;
  activeTabId = tabs[nextIdx].id;
}

export async function closeTab(tabId: string): Promise<void> {
  const target = tabs.find((tab) => tab.id === tabId);
  if (!target) return;

  if (target.isDirty) {
    const confirmed = await confirmActionDialog(
      `"${target.title}" ${t('close_dirty_prompt')}`,
      t('unsaved'),
    );
    if (!confirmed) return;
  }

  const index = tabs.findIndex((tab) => tab.id === tabId);
  tabs = tabs.filter((tab) => tab.id !== tabId);
  removeTabAuxiliaryState(tabId);

  if (tabs.length === 0) {
    createEmptyTab();
    return;
  }
  if (activeTabId === tabId) {
    activeTabId = tabs[Math.min(index, tabs.length - 1)].id;
  }
}

export async function closeOtherTabs(keepTabId: string): Promise<void> {
  const hasDirtyOthers = tabs.some((tab) => tab.id !== keepTabId && !tab.isPinned && tab.isDirty);
  if (hasDirtyOthers) {
    const confirmed = await confirmActionDialog(t('close_dirty_prompt'), t('unsaved'));
    if (!confirmed) return;
  }
  const removedTabs = tabs.filter((tab) => tab.id !== keepTabId && !tab.isPinned);
  tabs = tabs.filter((tab) => tab.id === keepTabId || tab.isPinned);
  for (const removed of removedTabs) {
    removeTabAuxiliaryState(removed.id);
  }
  activeTabId = keepTabId;
}

export async function closeAllTabs(): Promise<void> {
  const hasDirty = tabs.some((tab) => tab.isDirty);
  if (hasDirty) {
    const confirmed = await confirmActionDialog(t('close_dirty_prompt'), t('unsaved'));
    if (!confirmed) return;
  }
  for (const tab of tabs) {
    removeTabAuxiliaryState(tab.id);
  }
  tabs = [];
  createEmptyTab();
}

export function reorderTabs(fromIndex: number, toIndex: number): void {
  if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
  const reordered = [...tabs];
  const [moved] = reordered.splice(fromIndex, 1);
  if (!moved) return;
  reordered.splice(toIndex, 0, moved);
  tabs = reordered;
}

export function togglePinTab(tabId: string): void {
  const target = tabs.find((tab) => tab.id === tabId);
  if (target) {
    target.isPinned = !target.isPinned;
  }
}

export function setTabViewer(viewerId: ViewerId): void {
  const current = getActiveTab();
  if (!current) return;
  current.viewerId = viewerId;
}

export function toggleTabUserLock(): void {
  const current = getActiveTab();
  if (!current) return;
  const reason = getTabReadOnlyReason(current);
  const isObjectiveReadOnly =
    reason === 'pdf' ||
    reason === 'large-file' ||
    reason === 'legacy-binary' ||
    reason === 'permission-denied';
  if (isObjectiveReadOnly) {
    const labelKeyMap: Record<Exclude<ReadOnlyReason, 'user-locked'>, Parameters<typeof t>[0]> = {
      pdf: 'readonly_pdf',
      'large-file': 'readonly_large',
      'legacy-binary': 'readonly_legacy',
      'permission-denied': 'readonly_permission',
    };
    showToast(t(labelKeyMap[reason]), 'error');
    return;
  }
  current.isUserLocked = !current.isUserLocked;
}

export function updateTabTextContentById(tabId: string, newContent: string): void {
  const target = tabs.find((tab) => tab.id === tabId);
  if (!target || isTabReadOnly(target)) return;
  target.content = newContent;
  target.isDirty = target.content !== target.originalContent;
}

export function updateTabDirtyStateById(tabId: string, isDirty: boolean): void {
  const target = tabs.find((tab) => tab.id === tabId);
  if (target) {
    target.isDirty = isDirty;
  }
}

export function updateTabBinaryBytesById(tabId: string, bytes: Uint8Array): void {
  const target = tabs.find((tab) => tab.id === tabId);
  if (target) {
    target.binaryBytes = bytes;
  }
}

export function updateTabCursorPosById(tabId: string, position: CursorPosition): void {
  const target = tabs.find((tab) => tab.id === tabId);
  if (target) {
    target.cursorPos = position;
  }
}

export function updateTabFilePathById(tabId: string, newPath: string): void {
  const target = tabs.find((tab) => tab.id === tabId);
  if (!target) return;
  target.filePath = newPath;
  target.title = getFileName(newPath) || target.title;
  target.extension = getFileExtension(newPath);
  target.isFileReadOnly = false;
}

export function updateOpenTabPathAfterRename(oldPath: string, nextPath: string): void {
  const normalizedOldPrefixSlash = `${oldPath}/`;
  const normalizedOldPrefixBackslash = `${oldPath}\\`;

  for (const tab of tabs) {
    if (!tab.filePath) continue;
    if (tab.filePath === oldPath) {
      tab.filePath = nextPath;
      tab.title = getFileName(nextPath) || tab.title;
      tab.extension = getFileExtension(nextPath);
      continue;
    }
    if (
      tab.filePath.startsWith(normalizedOldPrefixSlash) ||
      tab.filePath.startsWith(normalizedOldPrefixBackslash)
    ) {
      tab.filePath = `${nextPath}${tab.filePath.slice(oldPath.length)}`;
    }
  }
}

export function toggleTabLineEnding(): void {
  const current = getActiveTab();
  if (!current || current.isBinaryDocument || isTabReadOnly(current)) return;
  if (current.lineEnding === 'CRLF') {
    current.content = current.content.replace(/\r\n/g, '\n');
    current.lineEnding = 'LF';
  } else {
    current.content = current.content.replace(/(?<!\r)\n/g, '\r\n');
    current.lineEnding = 'CRLF';
  }
  current.isDirty = current.content !== current.originalContent;
}

export async function openDocumentByPath(filePath: string): Promise<void> {
  const existingTab = tabs.find((tab) => tab.filePath === filePath);
  if (existingTab) {
    activeTabId = existingTab.id;
    await documentOpenedListener?.(filePath);
    return;
  }

  try {
    const extension = getFileExtension(filePath);
    const probe = await fetchFileProbe(filePath);
    const isBinary = BINARY_EXTENSIONS.has(extension) || probe.isBinary;

    let content = '';
    let binaryBytes: Uint8Array | null = null;

    if (isBinary) {
      binaryBytes =
        extension === 'xlsx' || extension === 'xls' ? null : await fetchBinaryDocument(filePath);
    } else if (!probe.isLargeText) {
      content = await fetchTextDocument(filePath);
    }

    const loadedState: Partial<DocumentTab> = {
      title: getFileName(filePath),
      filePath,
      content,
      originalContent: content,
      binaryBytes,
      extension,
      fileSizeBytes: probe.fileSizeBytes,
      isLargeText: probe.isLargeText,
      isBinaryDocument: isBinary,
      isFileReadOnly: Boolean(probe.isReadOnly),
      isUserLocked: false,
      isDirty: false,
      modifiedMs: probe.modifiedMs,
      hasExternalModification: false,
      reloadVersion: 0,
      viewerId: getDefaultViewerId(extension),
      lineEnding: probe.lineEnding,
    };

    const current = getActiveTab();
    if (isBlankReusableTab(current)) {
      Object.assign(current, loadedState);
    } else {
      const created = createBlankTab(loadedState);
      tabs.push(created);
      activeTabId = created.id;
    }

    await documentOpenedListener?.(filePath);
  } catch (reason) {
    const message = reason instanceof DocumentIpcError ? reason.message : String(reason);
    showToast(`${t('error_open')}: ${message}`, 'error');
  }
}

export async function openDocumentViaDialog(): Promise<void> {
  try {
    const selectedPath = await openDocumentDialog(t('open'));
    if (selectedPath) {
      await openDocumentByPath(selectedPath);
    }
  } catch (reason) {
    showToast(`${t('error_open')}: ${String(reason)}`, 'error');
  }
}

export async function openDroppedFiles(files: FileList | string[]): Promise<void> {
  for (let idx = 0; idx < files.length; idx++) {
    const entry = files[idx];
    if (typeof entry === 'string') {
      await openDocumentByPath(entry);
      continue;
    }
    const nativePath = (entry as File & { path?: string }).path;
    if (nativePath) {
      await openDocumentByPath(nativePath);
      continue;
    }

    const extension = getFileExtension(entry.name);
    const isBinary = BINARY_EXTENSIONS.has(extension);
    const binaryBytes = isBinary ? new Uint8Array(await entry.arrayBuffer()) : null;
    const content = isBinary ? '' : await entry.text();

    const created = createBlankTab({
      title: entry.name,
      content,
      originalContent: content,
      binaryBytes,
      extension,
      fileSizeBytes: entry.size,
      isBinaryDocument: isBinary,
      isFileReadOnly: false,
      isUserLocked: false,
      viewerId: getDefaultViewerId(extension),
      lineEnding: content.includes('\r\n') ? 'CRLF' : 'LF',
    });
    tabs.push(created);
    activeTabId = created.id;
  }
}

export async function saveActiveTab(options?: { saveAsCopy?: boolean }): Promise<void> {
  const current = getActiveTab();
  if (!current) return;
  const saveAsCopy = options?.saveAsCopy ?? false;

  const plugin = getViewerPlugin(current.viewerId);
  if (!saveAsCopy && isTabReadOnly(current) && plugin.supportsEdit) {
    showToast(t('read_only'), 'error');
    return;
  }

  const activeHandle = getActiveViewerHandle();
  if (activeHandle?.save) {
    const handled = await activeHandle.save({ saveAsCopy });
    if (handled) return;
  }

  let targetPath = saveAsCopy ? null : current.filePath;
  if (!targetPath) {
    const defaultName =
      current.filePath || `${toSafeFileBaseName(current.title)}.${current.extension || 'txt'}`;
    targetPath = await saveDocumentDialog({
      title: saveAsCopy ? t('save_copy') : t('save'),
      defaultPath: defaultName,
    });
    if (!targetPath) return;
  }

  try {
    if (current.binaryBytes) {
      await saveBinaryDocument(targetPath, current.binaryBytes);
    } else {
      await saveTextDocument(targetPath, current.content);
      current.originalContent = current.content;
    }
    updateTabFilePathById(current.id, targetPath);
    current.isDirty = false;
    await syncTabModifiedTime(targetPath);
    showToast(t('saved'), 'success');
  } catch (reason) {
    if (reason instanceof DocumentIpcError && reason.code === 'FILE_LOCKED') {
      showToast(t('error_locked'), 'error');
      return;
    }
    showToast(`${t('error_save')}: ${String(reason)}`, 'error');
  }
}

export async function detachTabToNewWindow(tab: DocumentTab): Promise<void> {
  await openDocumentWindow({ initialPath: tab.filePath });
  if (tab.filePath && tabs.length > 1) {
    tabs = tabs.filter((entry) => entry.id !== tab.id);
    removeTabAuxiliaryState(tab.id);
    if (activeTabId === tab.id) {
      activeTabId = tabs[0].id;
    }
  }
}

export function persistSessionTabs(): void {
  persistSessionSnapshot(tabs, activeTabId);
}

export async function restoreSessionTabs(): Promise<void> {
  const snapshot = await restoreSessionSnapshot(createBlankTab);
  if (snapshot) {
    tabs = snapshot.tabs;
    activeTabId = snapshot.activeTabId;
  }
}

export async function syncTabModifiedTime(filePath?: string): Promise<void> {
  const current = getActiveTab();
  if (!current) return;
  const resolvedPath = filePath || current.filePath;
  if (!resolvedPath) return;

  try {
    current.modifiedMs = await fetchFileMtime(resolvedPath);
    current.hasExternalModification = false;
  } catch {
    // Keep existing timestamp if mtime query is unavailable.
  }
}

async function applyDiskReloadToTab(targetTab: DocumentTab): Promise<void> {
  if (!targetTab.filePath) return;
  const filePath = targetTab.filePath;
  const extension = getFileExtension(filePath);
  const probe = await fetchFileProbe(filePath);
  const isBinary = BINARY_EXTENSIONS.has(extension) || probe.isBinary;

  let content = '';
  let binaryBytes: Uint8Array | null = null;
  if (isBinary) {
    binaryBytes =
      extension === 'xlsx' || extension === 'xls' ? null : await fetchBinaryDocument(filePath);
  } else if (!probe.isLargeText) {
    content = await fetchTextDocument(filePath);
  }

  targetTab.content = content;
  targetTab.originalContent = content;
  targetTab.binaryBytes = binaryBytes;
  targetTab.fileSizeBytes = probe.fileSizeBytes;
  targetTab.isLargeText = probe.isLargeText;
  targetTab.isBinaryDocument = isBinary;
  targetTab.isFileReadOnly = Boolean(probe.isReadOnly);
  targetTab.lineEnding = probe.lineEnding;
  targetTab.modifiedMs = probe.modifiedMs;
  targetTab.isDirty = false;
  targetTab.hasExternalModification = false;
  targetTab.reloadVersion += 1;
}

export async function checkActiveTabExternalModification(): Promise<void> {
  if (isCheckingExternalChange) return;
  const current = getActiveTab();
  if (!current?.filePath || current.modifiedMs <= 0) return;

  isCheckingExternalChange = true;
  try {
    const diskMtime = await fetchFileMtime(current.filePath);
    if (diskMtime <= 0 || diskMtime === current.modifiedMs) return;

    if (current.isDirty) {
      current.hasExternalModification = true;
      return;
    }

    await applyDiskReloadToTab(current);
    showToast(t('external_change_synced'), 'success');
  } catch {
    // Ignore transient disk polling failures when switching windows.
  } finally {
    isCheckingExternalChange = false;
  }
}

export async function reloadActiveTabFromDisk(): Promise<void> {
  const current = getActiveTab();
  if (!current?.filePath) return;

  try {
    await applyDiskReloadToTab(current);
    showToast(t('external_change_synced'), 'success');
  } catch (reason) {
    const message = reason instanceof DocumentIpcError ? reason.message : String(reason);
    showToast(`${t('error_open')}: ${message}`, 'error');
  }
}

export function hasAnyUnsavedTab(): boolean {
  return tabs.some((tab) => tab.isDirty);
}
