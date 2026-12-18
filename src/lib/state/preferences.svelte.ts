import { getFileName } from '$lib/common/file-path';
import { getLocale, setLocale } from '$lib/i18n/index.svelte';
import type { LocaleCode, RecentDocument, ThemePreference } from '$lib/types/document';

const PREFERENCES_STORAGE_KEY = 'blinkdoc-preferences-v1';
const PREFERENCES_SCHEMA_VERSION = 1;
const MAX_RECENT_DOCUMENTS = 15;
export const DEFAULT_SIDEBAR_WIDTH_PX = 240;
export const MIN_SIDEBAR_WIDTH_PX = 180;
export const MAX_SIDEBAR_WIDTH_PX = 420;

interface PersistedPreferences {
  version: number;
  theme: ThemePreference;
  locale: LocaleCode;
  isWordWrapEnabled: boolean;
  isInvisiblesVisible: boolean;
  sidebarWidthPx: number;
  recentDocuments: RecentDocument[];
}

function clampSidebarWidthPx(rawWidth: unknown): number {
  if (typeof rawWidth !== 'number' || Number.isNaN(rawWidth)) {
    return DEFAULT_SIDEBAR_WIDTH_PX;
  }
  return Math.max(MIN_SIDEBAR_WIDTH_PX, Math.min(MAX_SIDEBAR_WIDTH_PX, Math.round(rawWidth)));
}

function detectSystemThemePreference(): ThemePreference {
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches) {
    return 'light';
  }
  return 'dark';
}

function createDefaultPreferences(): PersistedPreferences {
  return {
    version: PREFERENCES_SCHEMA_VERSION,
    theme: detectSystemThemePreference(),
    locale: getLocale(),
    isWordWrapEnabled: false,
    isInvisiblesVisible: false,
    sidebarWidthPx: DEFAULT_SIDEBAR_WIDTH_PX,
    recentDocuments: [],
  };
}

function loadPreferencesFromStorage(): PersistedPreferences {
  const defaults = createDefaultPreferences();
  if (typeof localStorage === 'undefined') {
    return defaults;
  }

  const rawStored = localStorage.getItem(PREFERENCES_STORAGE_KEY);
  if (!rawStored) {
    return migrateLegacyPreferences(defaults);
  }

  try {
    const parsed = JSON.parse(rawStored) as Partial<PersistedPreferences>;
    return {
      version: PREFERENCES_SCHEMA_VERSION,
      theme: parsed.theme === 'light' || parsed.theme === 'dark' ? parsed.theme : defaults.theme,
      locale: parsed.locale === 'zh-CN' || parsed.locale === 'en' ? parsed.locale : defaults.locale,
      isWordWrapEnabled: typeof parsed.isWordWrapEnabled === 'boolean' ? parsed.isWordWrapEnabled : defaults.isWordWrapEnabled,
      isInvisiblesVisible: typeof parsed.isInvisiblesVisible === 'boolean' ? parsed.isInvisiblesVisible : defaults.isInvisiblesVisible,
      sidebarWidthPx: clampSidebarWidthPx(parsed.sidebarWidthPx),
      recentDocuments: Array.isArray(parsed.recentDocuments)
        ? parsed.recentDocuments.filter(isValidRecentDocument).slice(0, MAX_RECENT_DOCUMENTS)
        : defaults.recentDocuments,
    };
  } catch {
    return defaults;
  }
}

function migrateLegacyPreferences(defaults: PersistedPreferences): PersistedPreferences {
  const legacyTheme = localStorage.getItem('blinkdoc-theme');
  const legacyLocale = localStorage.getItem('blinkdoc-locale');
  const legacyWrap = localStorage.getItem('blinkdoc-wordwrap');
  const legacyInvisibles = localStorage.getItem('blinkdoc-invisibles');
  const legacyRecents = localStorage.getItem('blinkdoc-recents');

  let recentDocuments: RecentDocument[] = [];
  if (legacyRecents) {
    try {
      const parsed = JSON.parse(legacyRecents) as Array<{ path?: string; name?: string; timestamp?: number }>;
      if (Array.isArray(parsed)) {
        recentDocuments = parsed
          .filter((entry) => typeof entry.path === 'string' && entry.path.length > 0)
          .map((entry) => ({
            filePath: entry.path as string,
            fileName: entry.name || getFileName(entry.path as string),
            openedAtMs: typeof entry.timestamp === 'number' ? entry.timestamp : Date.now(),
          }))
          .slice(0, MAX_RECENT_DOCUMENTS);
      }
    } catch {
      recentDocuments = [];
    }
  }

  return {
    version: PREFERENCES_SCHEMA_VERSION,
    theme: legacyTheme === 'light' || legacyTheme === 'dark' ? legacyTheme : defaults.theme,
    locale: legacyLocale === 'zh-CN' || legacyLocale === 'zh' ? 'zh-CN' : legacyLocale === 'en' ? 'en' : defaults.locale,
    isWordWrapEnabled: legacyWrap === 'true',
    isInvisiblesVisible: legacyInvisibles === 'true',
    sidebarWidthPx: DEFAULT_SIDEBAR_WIDTH_PX,
    recentDocuments,
  };
}

function isValidRecentDocument(candidate: unknown): candidate is RecentDocument {
  if (typeof candidate !== 'object' || candidate === null) return false;
  const record = candidate as Record<string, unknown>;
  return (
    typeof record.filePath === 'string' &&
    typeof record.fileName === 'string' &&
    typeof record.openedAtMs === 'number'
  );
}

const initialPrefs = loadPreferencesFromStorage();
setLocale(initialPrefs.locale);

let themePreference = $state<ThemePreference>(initialPrefs.theme);
let isWordWrapEnabled = $state<boolean>(initialPrefs.isWordWrapEnabled);
let isInvisiblesVisible = $state<boolean>(initialPrefs.isInvisiblesVisible);
let sidebarWidthPx = $state<number>(initialPrefs.sidebarWidthPx);
let recentDocuments = $state<RecentDocument[]>(initialPrefs.recentDocuments);

function persistPreferences(): void {
  if (typeof localStorage === 'undefined') return;
  const payload: PersistedPreferences = {
    version: PREFERENCES_SCHEMA_VERSION,
    theme: themePreference,
    locale: getLocale(),
    isWordWrapEnabled,
    isInvisiblesVisible,
    sidebarWidthPx,
    recentDocuments,
  };
  try {
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors for non-critical UI preferences.
  }
}

export function getThemePreference(): ThemePreference {
  return themePreference;
}

export function isDarkTheme(): boolean {
  return themePreference === 'dark';
}

export function toggleThemePreference(): void {
  themePreference = themePreference === 'dark' ? 'light' : 'dark';
  persistPreferences();
}

export function updateLocalePreference(locale: LocaleCode): void {
  setLocale(locale);
  persistPreferences();
}

export function getWordWrapEnabled(): boolean {
  return isWordWrapEnabled;
}

export function toggleWordWrapPreference(): boolean {
  isWordWrapEnabled = !isWordWrapEnabled;
  persistPreferences();
  return isWordWrapEnabled;
}

export function getInvisiblesVisible(): boolean {
  return isInvisiblesVisible;
}

export function toggleInvisiblesPreference(): boolean {
  isInvisiblesVisible = !isInvisiblesVisible;
  persistPreferences();
  return isInvisiblesVisible;
}

export function getSidebarWidthPx(): number {
  return sidebarWidthPx;
}

export function updateSidebarWidthPx(nextWidthPx: number): number {
  sidebarWidthPx = clampSidebarWidthPx(nextWidthPx);
  persistPreferences();
  return sidebarWidthPx;
}

export function getRecentDocuments(): RecentDocument[] {
  return recentDocuments;
}

export function recordRecentDocument(filePath: string): void {
  if (!filePath) return;
  const fileName = getFileName(filePath);
  const remaining = recentDocuments.filter((entry) => entry.filePath !== filePath);
  recentDocuments = [{ filePath, fileName, openedAtMs: Date.now() }, ...remaining].slice(
    0,
    MAX_RECENT_DOCUMENTS,
  );
  persistPreferences();
}
