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
  saveDocumentDialog,
  saveTextDocument,
} from '$lib/services/ipc';
import type { CursorPosition, DocumentTab, OutlineHeading, ReadOnlyReason } from '$lib/types/document';
import type { ViewerHandle, ViewerId } from '$lib/types/viewer';
import { getDefaultViewerId, getViewerPlugin } from '$lib/viewers/registry';
import { deleteCsvDraft } from './csv-drafts';
import {
  normalizeLineEndingsToLf,
  persistSessionSnapshot,
  restoreSessionSnapshot,
} from './session';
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
const inFlightOpenByPath = new Map<string, Promise<void>>();
const checkingExternalTabIds = new Set<string>();
let isSessionHydrated = $state(false);

function isTextTabModified(tab: DocumentTab): boolean {
  return tab.content !== tab.originalContent || tab.lineEnding !== tab.originalLineEnding;
}

export function markSessionHydrated(): void {
  isSessionHydrated = true;
}

export function canPersistSession(): boolean {
  return isSessionHydrated;
}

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
    originalLineEnding: 'CRLF',
    encoding: 'UTF-8',
    isHeuristicEncoding: false,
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
  deleteCsvDraft(tabId);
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
  if (tab.viewerId === 'word' && (tab.extension === 'doc' || tab.extension === 'rtf')) {
    return 'legacy-binary';
  }
  if (tab.viewerId === 'word' || tab.viewerId === 'excel') return 'office-readonly';
  if (tab.isLargeText) return 'large-file';
  if (tab.isHeuristicEncoding) return 'legacy-encoding';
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
  void checkTabExternalModificationById(tabId);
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
    reason === 'office-readonly' ||
    reason === 'large-file' ||
    reason === 'legacy-binary' ||
    reason === 'legacy-encoding' ||
    reason === 'permission-denied';
  if (isObjectiveReadOnly) {
    const labelKeyMap: Record<Exclude<ReadOnlyReason, 'user-locked'>, Parameters<typeof t>[0]> = {
      pdf: 'readonly_pdf',
      'office-readonly': 'readonly_office',
      'large-file': 'readonly_large',
      'legacy-binary': 'readonly_legacy',
      'legacy-encoding': 'readonly_encoding',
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
  target.isDirty = isTextTabModified(target);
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

export function markTabSavedAsUtf8ById(tabId: string, newPath: string): void {
  const target = tabs.find((tab) => tab.id === tabId);
  if (!target) return;
  updateTabFilePathById(tabId, newPath);
  target.encoding = 'UTF-8';
  target.isHeuristicEncoding = false;
  target.isDirty = false;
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
  current.lineEnding = current.lineEnding === 'CRLF' ? 'LF' : 'CRLF';
  current.isDirty = isTextTabModified(current);
}

export async function openDocumentByPath(filePath: string): Promise<void> {
  const existingTab = tabs.find((tab) => tab.filePath === filePath);
  if (existingTab) {
    activeTabId = existingTab.id;
    await documentOpenedListener?.(filePath);
    return;
  }

  const inFlight = inFlightOpenByPath.get(filePath);
  if (inFlight) {
    await inFlight;
    return;
  }

  const reusableBlankTabId = isBlankReusableTab(getActiveTab())
    ? (getActiveTab()?.id ?? null)
    : null;

  const openPromise = (async () => {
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
        content = normalizeLineEndingsToLf(await fetchTextDocument(filePath));
      }

      const existingAfterLoad = tabs.find((tab) => tab.filePath === filePath);
      if (existingAfterLoad) {
        activeTabId = existingAfterLoad.id;
        await documentOpenedListener?.(filePath);
        return;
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
        originalLineEnding: probe.lineEnding,
        encoding: probe.encoding || 'UTF-8',
        isHeuristicEncoding: Boolean(probe.isHeuristicEncoding),
      };

      const reusableCandidate = reusableBlankTabId
        ? tabs.find((tab) => tab.id === reusableBlankTabId)
        : undefined;
      if (isBlankReusableTab(reusableCandidate)) {
        Object.assign(reusableCandidate, loadedState);
        activeTabId = reusableCandidate.id;
      } else {
        const created = createBlankTab(loadedState);
        tabs.push(created);
        activeTabId = created.id;
      }

      await documentOpenedListener?.(filePath);
    } catch (reason) {
      const message = reason instanceof DocumentIpcError ? reason.message : String(reason);
      showToast(`${t('error_open')}: ${message}`, 'error');
    } finally {
      inFlightOpenByPath.delete(filePath);
    }
  })();

  inFlightOpenByPath.set(filePath, openPromise);
  await openPromise;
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
    const rawContent = isBinary ? '' : await entry.text();
    const detectedLineEnding = rawContent.includes('\r\n') ? 'CRLF' : 'LF';
    const normalizedContent = normalizeLineEndingsToLf(rawContent);

    const created = createBlankTab({
      title: entry.name,
      content: normalizedContent,
      originalContent: normalizedContent,
      binaryBytes,
      extension,
      fileSizeBytes: entry.size,
      isBinaryDocument: isBinary,
      isFileReadOnly: false,
      isUserLocked: false,
      viewerId: getDefaultViewerId(extension),
      lineEnding: detectedLineEnding,
      originalLineEnding: detectedLineEnding,
      encoding: 'UTF-8',
      isHeuristicEncoding: false,
    });
    tabs.push(created);
    activeTabId = created.id;
  }
}

export async function saveActiveTab(options?: { saveAs?: boolean }): Promise<void> {
  const current = getActiveTab();
  if (!current) return;
  const isSaveAs = options?.saveAs ?? false;

  const plugin = getViewerPlugin(current.viewerId);
  if (!plugin.supportsEdit) {
    showToast(t('read_only'), 'error');
    return;
  }
  if (!isSaveAs && isTabReadOnly(current)) {
    showToast(t('read_only'), 'error');
    return;
  }

  const activeHandle = getActiveViewerHandle();
  if (activeHandle?.save) {
    const handled = await activeHandle.save({ saveAs: isSaveAs });
    if (handled) return;
  }

  let targetPath = isSaveAs ? null : current.filePath;
  if (!targetPath) {
    const defaultName =
      current.filePath || `${toSafeFileBaseName(current.title)}.${current.extension || 'txt'}`;
    targetPath = await saveDocumentDialog({
      title: isSaveAs ? t('save_as') : t('save'),
      defaultPath: defaultName,
    });
    if (!targetPath) return;
  }

  try {
    const targetEncoding =
      isSaveAs || current.isHeuristicEncoding ? 'UTF-8' : current.encoding || 'UTF-8';
    await saveTextDocument(targetPath, current.content, {
      encoding: targetEncoding,
      lineEnding: current.lineEnding,
    });
    current.originalContent = current.content;
    current.originalLineEnding = current.lineEnding;
    current.encoding = targetEncoding;
    current.isHeuristicEncoding = false;
    updateTabFilePathById(current.id, targetPath);
    current.isDirty = false;
    await syncTabModifiedTimeById(current.id, targetPath);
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
  if (!tab.filePath) return;

  if (tab.isDirty) {
    const confirmed = await confirmActionDialog(t('detach_dirty_prompt'), t('unsaved'));
    if (!confirmed) return;
  }

  await openDocumentWindow({ initialPath: tab.filePath });
  if (tabs.length > 1) {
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

export async function syncTabModifiedTimeById(
  tabId: string,
  filePath?: string,
): Promise<void> {
  const target = tabs.find((tab) => tab.id === tabId);
  if (!target) return;
  const resolvedPath = filePath || target.filePath;
  if (!resolvedPath) return;

  try {
    target.modifiedMs = await fetchFileMtime(resolvedPath);
    target.hasExternalModification = false;
  } catch {
    // Keep existing timestamp if mtime query is unavailable.
  }
}

async function applyDiskReloadToTab(
  targetTab: DocumentTab,
  options?: { skipIfDirty?: boolean },
): Promise<boolean> {
  if (!targetTab.filePath) return false;
  const filePath = targetTab.filePath;
  const expectedReloadVersion = targetTab.reloadVersion;
  const extension = getFileExtension(filePath);
  const probe = await fetchFileProbe(filePath);
  const isBinary = BINARY_EXTENSIONS.has(extension) || probe.isBinary;

  let content = '';
  let binaryBytes: Uint8Array | null = null;
  if (isBinary) {
    binaryBytes =
      extension === 'xlsx' || extension === 'xls' ? null : await fetchBinaryDocument(filePath);
  } else if (!probe.isLargeText) {
    content = normalizeLineEndingsToLf(await fetchTextDocument(filePath));
  }

  if (targetTab.filePath !== filePath || targetTab.reloadVersion !== expectedReloadVersion) {
    return false;
  }
  if (options?.skipIfDirty && targetTab.isDirty) {
    return false;
  }

  deleteCsvDraft(targetTab.id);
  targetTab.content = content;
  targetTab.originalContent = content;
  targetTab.binaryBytes = binaryBytes;
  targetTab.fileSizeBytes = probe.fileSizeBytes;
  targetTab.isLargeText = probe.isLargeText;
  targetTab.isBinaryDocument = isBinary;
  targetTab.isFileReadOnly = Boolean(probe.isReadOnly);
  targetTab.lineEnding = probe.lineEnding;
  targetTab.originalLineEnding = probe.lineEnding;
  targetTab.encoding = probe.encoding || 'UTF-8';
  targetTab.isHeuristicEncoding = Boolean(probe.isHeuristicEncoding);
  targetTab.modifiedMs = probe.modifiedMs;
  targetTab.isDirty = false;
  targetTab.hasExternalModification = false;
  targetTab.reloadVersion += 1;
  return true;
}

export async function checkTabExternalModificationById(tabId: string): Promise<void> {
  if (checkingExternalTabIds.has(tabId)) return;
  const target = tabs.find((tab) => tab.id === tabId);
  if (!target?.filePath || target.modifiedMs <= 0) return;

  const expectedPath = target.filePath;
  const expectedReloadVersion = target.reloadVersion;
  checkingExternalTabIds.add(tabId);
  try {
    const diskMtime = await fetchFileMtime(expectedPath);
    if (diskMtime <= 0 || diskMtime === target.modifiedMs) return;

    const liveTarget = tabs.find((tab) => tab.id === tabId);
    if (!liveTarget || liveTarget.filePath !== expectedPath) return;
    if (liveTarget.reloadVersion !== expectedReloadVersion) return;

    if (liveTarget.isDirty) {
      liveTarget.hasExternalModification = true;
      return;
    }

    const didReload = await applyDiskReloadToTab(liveTarget, { skipIfDirty: true });
    if (didReload) {
      showToast(t('external_change_synced'), 'success');
    } else {
      liveTarget.hasExternalModification = true;
    }
  } catch {
    // Ignore transient disk polling failures when switching windows.
  } finally {
    checkingExternalTabIds.delete(tabId);
  }
}

export async function checkActiveTabExternalModification(): Promise<void> {
  const current = getActiveTab();
  if (!current) return;
  await checkTabExternalModificationById(current.id);
}

export async function reloadActiveTabFromDisk(): Promise<void> {
  const current = getActiveTab();
  if (!current?.filePath) return;

  if (current.isDirty) {
    const confirmed = await confirmActionDialog(t('reload_dirty_prompt'), t('unsaved'));
    if (!confirmed) return;
  }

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
