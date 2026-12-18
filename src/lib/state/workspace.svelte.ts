import {
  getFileName,
  getParentDirectory,
  isPathInsideDirectory,
  joinChildPath,
} from '$lib/common/file-path';
import { t } from '$lib/i18n/index.svelte';
import {
  createWorkspaceDirectory,
  createWorkspaceFile,
  DocumentIpcError,
  openFolderDialog,
  queryDirectoryEntries,
  renameWorkspaceEntry,
} from '$lib/services/ipc';
import type { DirectoryEntry, FlattenedTreeNode } from '$lib/types/document';
import {
  getSidebarWidthPx,
  updateSidebarWidthPx,
} from './preferences.svelte';
import { updateOpenTabPathAfterRename } from './tabs.svelte';
import { showToast } from './toast.svelte';

let rootPath = $state<string | null>(null);
let entriesByDir = $state<Record<string, DirectoryEntry[]>>({});
let expandedDirPaths = $state<Record<string, boolean>>({});
let loadingDirPaths = $state<Record<string, boolean>>({});
let selectedEntryPath = $state<string | null>(null);
let isSidebarOpen = $state<boolean>(false);
let sidebarWidthPx = $state<number>(getSidebarWidthPx());

const directoryRequestSequence = new Map<string, number>();

function nextDirectoryToken(dirPath: string): number {
  const nextSeq = (directoryRequestSequence.get(dirPath) ?? 0) + 1;
  directoryRequestSequence.set(dirPath, nextSeq);
  return nextSeq;
}

function isLatestDirectoryToken(dirPath: string, token: number): boolean {
  return directoryRequestSequence.get(dirPath) === token;
}

async function fetchDirectoryChildren(dirPath: string): Promise<DirectoryEntry[] | null> {
  const token = nextDirectoryToken(dirPath);
  loadingDirPaths = { ...loadingDirPaths, [dirPath]: true };
  try {
    const entries = await queryDirectoryEntries(dirPath);
    if (!isLatestDirectoryToken(dirPath, token)) {
      return null;
    }
    entriesByDir = { ...entriesByDir, [dirPath]: entries };
    return entries;
  } catch (reason) {
    if (isLatestDirectoryToken(dirPath, token)) {
      const message = reason instanceof DocumentIpcError ? reason.message : String(reason);
      showToast(message, 'error');
    }
    return null;
  } finally {
    if (isLatestDirectoryToken(dirPath, token)) {
      const nextLoading = { ...loadingDirPaths };
      delete nextLoading[dirPath];
      loadingDirPaths = nextLoading;
    }
  }
}

function collectVisibleNodes(
  dirPath: string,
  depth: number,
  output: FlattenedTreeNode[],
): void {
  const children = entriesByDir[dirPath];
  if (!children) return;

  for (const entry of children) {
    const isExpanded = entry.isDir && Boolean(expandedDirPaths[entry.path]);
    const isLoading = entry.isDir && Boolean(loadingDirPaths[entry.path]);
    output.push({ entry, depth, isExpanded, isLoading });
    if (isExpanded) {
      collectVisibleNodes(entry.path, depth + 1, output);
    }
  }
}

const visibleTreeNodes = $derived.by(() => {
  if (!rootPath) return [] as FlattenedTreeNode[];
  const flattened: FlattenedTreeNode[] = [];
  collectVisibleNodes(rootPath, 0, flattened);
  return flattened;
});

function formatWorkspaceError(reason: unknown): string {
  if (reason instanceof DocumentIpcError) {
    if (reason.code === 'ALREADY_EXISTS') return t('name_exists_error');
    if (reason.code === 'INVALID_PATH') return t('invalid_name_error');
    return reason.message;
  }
  return String(reason);
}

function remapCachedPrefix(oldPrefix: string, nextPrefix: string): void {
  const slashPrefix = `${oldPrefix}/`;
  const backslashPrefix = `${oldPrefix}\\`;

  const nextEntries: Record<string, DirectoryEntry[]> = {};
  for (const [dirKey, dirChildren] of Object.entries(entriesByDir)) {
    const mappedKey =
      dirKey === oldPrefix ||
      dirKey.startsWith(slashPrefix) ||
      dirKey.startsWith(backslashPrefix)
        ? `${nextPrefix}${dirKey.slice(oldPrefix.length)}`
        : dirKey;
    nextEntries[mappedKey] = dirChildren;
  }
  entriesByDir = nextEntries;

  const nextExpanded: Record<string, boolean> = {};
  for (const [dirKey, isOpen] of Object.entries(expandedDirPaths)) {
    const mappedKey =
      dirKey === oldPrefix ||
      dirKey.startsWith(slashPrefix) ||
      dirKey.startsWith(backslashPrefix)
        ? `${nextPrefix}${dirKey.slice(oldPrefix.length)}`
        : dirKey;
    nextExpanded[mappedKey] = isOpen;
  }
  expandedDirPaths = nextExpanded;
}

export function getWorkspaceRootPath(): string | null {
  return rootPath;
}

export function getWorkspaceRootName(): string {
  if (!rootPath) return t('explorer');
  return getFileName(rootPath) || rootPath;
}

export function isWorkspaceSidebarOpen(): boolean {
  return isSidebarOpen;
}

export function getWorkspaceSidebarWidthPx(): number {
  return sidebarWidthPx;
}

export function getSelectedTreePath(): string | null {
  return selectedEntryPath;
}

export function getVisibleTreeNodes(): FlattenedTreeNode[] {
  return visibleTreeNodes;
}

export function isRootDirectoryLoading(): boolean {
  return Boolean(rootPath && loadingDirPaths[rootPath]);
}

export function openWorkspaceSidebar(): void {
  isSidebarOpen = true;
}

export function closeWorkspaceSidebar(): void {
  isSidebarOpen = false;
}

export function toggleWorkspaceSidebar(): void {
  isSidebarOpen = !isSidebarOpen;
}

export function setWorkspaceSidebarWidth(nextWidthPx: number): number {
  sidebarWidthPx = updateSidebarWidthPx(nextWidthPx);
  return sidebarWidthPx;
}

export function selectTreeEntry(entryPath: string | null): void {
  selectedEntryPath = entryPath;
}

export async function openWorkspaceFolder(folderPath: string): Promise<void> {
  if (!folderPath) return;
  rootPath = folderPath;
  entriesByDir = {};
  expandedDirPaths = {};
  loadingDirPaths = {};
  selectedEntryPath = null;
  isSidebarOpen = true;
  await fetchDirectoryChildren(folderPath);
}

export async function openWorkspaceViaDialog(): Promise<void> {
  try {
    const selectedFolder = await openFolderDialog(t('open_folder'));
    if (selectedFolder) {
      await openWorkspaceFolder(selectedFolder);
    }
  } catch (reason) {
    showToast(formatWorkspaceError(reason), 'error');
  }
}

export async function ensureWorkspaceForFile(filePath: string): Promise<void> {
  const parentDir = getParentDirectory(filePath);
  if (!parentDir) return;

  if (!rootPath || !isPathInsideDirectory(filePath, rootPath)) {
    await openWorkspaceFolder(parentDir);
    selectedEntryPath = filePath;
    return;
  }

  isSidebarOpen = true;
  if (parentDir !== rootPath) {
    const normalizedRoot = rootPath.replace(/\\/g, '/').replace(/\/+$/, '');
    const normalizedParent = parentDir.replace(/\\/g, '/').replace(/\/+$/, '');
    const relativeTail = normalizedParent.slice(normalizedRoot.length).replace(/^\/+/, '');
    let cursorDir = rootPath;
    for (const segment of relativeTail.split('/').filter(Boolean)) {
      cursorDir = joinChildPath(cursorDir, segment);
      await expandDirectory(cursorDir);
    }
  } else if (!entriesByDir[rootPath]) {
    await fetchDirectoryChildren(rootPath);
  }

  selectedEntryPath = filePath;
}

export async function toggleDirectoryExpanded(dirPath: string): Promise<void> {
  const isCurrentlyExpanded = Boolean(expandedDirPaths[dirPath]);
  if (isCurrentlyExpanded) {
    const nextExpanded = { ...expandedDirPaths };
    delete nextExpanded[dirPath];
    expandedDirPaths = nextExpanded;
    return;
  }

  expandedDirPaths = { ...expandedDirPaths, [dirPath]: true };
  if (!entriesByDir[dirPath]) {
    await fetchDirectoryChildren(dirPath);
  }
}

export async function expandDirectory(dirPath: string): Promise<void> {
  if (!expandedDirPaths[dirPath]) {
    expandedDirPaths = { ...expandedDirPaths, [dirPath]: true };
  }
  if (!entriesByDir[dirPath]) {
    await fetchDirectoryChildren(dirPath);
  }
}

export async function refreshDirectory(dirPath: string): Promise<void> {
  if (!rootPath) return;
  await fetchDirectoryChildren(dirPath);
  if (dirPath === rootPath) {
    const expandedDirs = Object.keys(expandedDirPaths).filter((path) => path !== rootPath);
    await Promise.all(expandedDirs.map((path) => fetchDirectoryChildren(path)));
  }
}

export async function createFileInWorkspace(
  parentDir: string,
  fileName: string,
): Promise<DirectoryEntry | null> {
  try {
    const created = await createWorkspaceFile(parentDir, fileName);
    if (parentDir !== rootPath) {
      expandedDirPaths = { ...expandedDirPaths, [parentDir]: true };
    }
    await fetchDirectoryChildren(parentDir);
    selectedEntryPath = created.path;
    return created;
  } catch (reason) {
    showToast(formatWorkspaceError(reason), 'error');
    return null;
  }
}

export async function createDirectoryInWorkspace(
  parentDir: string,
  dirName: string,
): Promise<DirectoryEntry | null> {
  try {
    const created = await createWorkspaceDirectory(parentDir, dirName);
    if (parentDir !== rootPath) {
      expandedDirPaths = { ...expandedDirPaths, [parentDir]: true };
    }
    await fetchDirectoryChildren(parentDir);
    selectedEntryPath = created.path;
    return created;
  } catch (reason) {
    showToast(formatWorkspaceError(reason), 'error');
    return null;
  }
}

export async function renameWorkspaceEntryAction(
  entry: DirectoryEntry,
  nextName: string,
): Promise<DirectoryEntry | null> {
  try {
    const renamed = await renameWorkspaceEntry(entry.path, nextName);
    if (entry.isDir) {
      remapCachedPrefix(entry.path, renamed.path);
    }
    updateOpenTabPathAfterRename(entry.path, renamed.path);
    const parentDir = getParentDirectory(entry.path) || rootPath;
    if (parentDir) {
      await fetchDirectoryChildren(parentDir);
    }
    selectedEntryPath = renamed.path;
    return renamed;
  } catch (reason) {
    showToast(formatWorkspaceError(reason), 'error');
    return null;
  }
}
