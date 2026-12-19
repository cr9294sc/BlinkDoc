import { getFileExtension, getFileName } from '$lib/common/file-path';
import { fetchBinaryDocument, fetchFileProbe, fetchTextDocument } from '$lib/services/ipc';
import type { DocumentTab } from '$lib/types/document';
import type { ViewerId } from '$lib/types/viewer';
import { getDefaultViewerId, VIEWER_REGISTRY } from '$lib/viewers/registry';

const SESSION_STORAGE_KEY = 'blinkdoc-session-v1';
const MAX_SESSION_TEXT_CHARS = 500_000;
const BINARY_EXTENSIONS = new Set([
  'pdf', 'xlsx', 'xls', 'xlsm', 'xlsb', 'ods', 'docx', 'doc', 'rtf',
]);

interface PersistedTabSnapshot {
  id: string;
  title: string;
  filePath: string | null;
  content: string;
  extension: string;
  isDirty: boolean;
  isPinned: boolean;
  viewerId: ViewerId;
}

export function persistSessionSnapshot(tabs: DocumentTab[], activeTabId: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const payload = {
      activeTabId,
      tabs: tabs.map((tab) => ({
        id: tab.id,
        title: tab.title,
        filePath: tab.filePath,
        content: tab.filePath ? '' : tab.content.slice(0, MAX_SESSION_TEXT_CHARS),
        extension: tab.extension,
        isDirty: tab.isDirty,
        isPinned: tab.isPinned,
        viewerId: tab.viewerId,
      })),
    };
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Session persistence is best-effort.
  }
}

function normalizeRestoredViewerId(candidate: string | undefined, extension: string): ViewerId {
  if (candidate && candidate in VIEWER_REGISTRY) {
    return candidate as ViewerId;
  }
  return getDefaultViewerId(extension);
}

export function normalizeLineEndingsToLf(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

function isValidPersistedSnapshot(candidate: unknown): candidate is PersistedTabSnapshot {
  if (typeof candidate !== 'object' || candidate === null) return false;
  const record = candidate as Partial<PersistedTabSnapshot>;
  if (typeof record.id !== 'string' || !record.id) return false;
  if (record.filePath !== null && typeof record.filePath !== 'string') return false;
  if (typeof record.content !== 'string') return false;
  return true;
}

export async function restoreSessionSnapshot(
  createTabFromSnapshot: (fields: Partial<DocumentTab>) => DocumentTab,
): Promise<{ tabs: DocumentTab[]; activeTabId: string } | null> {
  if (typeof localStorage === 'undefined') return null;
  const raw = localStorage.getItem(SESSION_STORAGE_KEY);
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as { activeTabId?: unknown; tabs?: unknown };
    if (!Array.isArray(parsed.tabs) || parsed.tabs.length === 0) return null;

    const restored: DocumentTab[] = [];
    for (const candidate of parsed.tabs) {
      if (!isValidPersistedSnapshot(candidate)) continue;
      const saved = candidate;

      if (saved.filePath) {
        try {
          const probe = await fetchFileProbe(saved.filePath);
          const ext = getFileExtension(saved.filePath);
          const isBinary = BINARY_EXTENSIONS.has(ext) || probe.isBinary;
          const binaryBytes =
            isBinary && ext !== 'xlsx' && ext !== 'xls'
              ? await fetchBinaryDocument(saved.filePath)
              : null;
          const rawContent =
            !isBinary && !probe.isLargeText ? await fetchTextDocument(saved.filePath) : '';
          const normalizedContent = normalizeLineEndingsToLf(rawContent);
          restored.push(
            createTabFromSnapshot({
              id: saved.id,
              title: getFileName(saved.filePath),
              filePath: saved.filePath,
              content: normalizedContent,
              originalContent: normalizedContent,
              binaryBytes,
              extension: ext,
              fileSizeBytes: probe.fileSizeBytes,
              isLargeText: probe.isLargeText,
              isBinaryDocument: isBinary,
              isFileReadOnly: Boolean(probe.isReadOnly),
              isUserLocked: false,
              isPinned: Boolean(saved.isPinned),
              modifiedMs: probe.modifiedMs,
              viewerId: normalizeRestoredViewerId(saved.viewerId, ext),
              lineEnding: probe.lineEnding,
              originalLineEnding: probe.lineEnding,
              encoding: probe.encoding || 'UTF-8',
              isHeuristicEncoding: Boolean(probe.isHeuristicEncoding),
            }),
          );
        } catch {
          // Skip missing or unreadable historical files during session restore.
        }
      } else if (saved.content) {
        const normalizedContent = normalizeLineEndingsToLf(saved.content);
        restored.push(
          createTabFromSnapshot({
            id: saved.id,
            title: typeof saved.title === 'string' && saved.title ? saved.title : '',
            content: normalizedContent,
            originalContent: normalizedContent,
            extension: typeof saved.extension === 'string' ? saved.extension : '',
            isDirty: Boolean(saved.isDirty),
            isPinned: Boolean(saved.isPinned),
            viewerId: normalizeRestoredViewerId(saved.viewerId, saved.extension ?? ''),
            lineEnding: 'CRLF',
            originalLineEnding: 'CRLF',
            encoding: 'UTF-8',
            isHeuristicEncoding: false,
          }),
        );
      }
    }

    if (restored.length === 0) return null;
    const requestedActiveId = typeof parsed.activeTabId === 'string' ? parsed.activeTabId : '';
    const activeTabId = restored.some((tab) => tab.id === requestedActiveId)
      ? requestedActiveId
      : restored[0].id;
    return { tabs: restored, activeTabId };
  } catch {
    return null;
  }
}
