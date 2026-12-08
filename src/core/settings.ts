export type AutoHideDelayMs = 4000 | 8000 | 15000;

export interface AppSettings {
  autoHideUi: boolean;
  autoHideDelayMs: AutoHideDelayMs;
  idleDemoEnabled: boolean;
  idlePhrase: string;
  showHints: boolean;
  soundEnabled: boolean;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  autoHideUi: true,
  autoHideDelayMs: 4000,
  idleDemoEnabled: true,
  idlePhrase: 'Red Poppy',
  showHints: true,
  soundEnabled: false,
};

export const SETTINGS_STORAGE_KEY = 'letterbloom.settings.v3';
const LEGACY_SETTINGS_KEYS = [
  'letterbloom.settings.v2',
  'letterbloom.settings.v1',
];

export function normalizeIdlePhrase(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_APP_SETTINGS.idlePhrase;
  const cleaned = raw.replace(/[\r\n]+/g, ' ').slice(0, 28);
  return cleaned;
}

export function normalizeAppSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_APP_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const autoHideDelayMs: AutoHideDelayMs =
    obj.autoHideDelayMs === 8000 || obj.autoHideDelayMs === 15000
      ? obj.autoHideDelayMs
      : 4000;

  return {
    autoHideUi:
      typeof obj.autoHideUi === 'boolean'
        ? obj.autoHideUi
        : DEFAULT_APP_SETTINGS.autoHideUi,
    autoHideDelayMs,
    idleDemoEnabled:
      typeof obj.idleDemoEnabled === 'boolean'
        ? obj.idleDemoEnabled
        : DEFAULT_APP_SETTINGS.idleDemoEnabled,
    idlePhrase: normalizeIdlePhrase(obj.idlePhrase),
    showHints:
      typeof obj.showHints === 'boolean'
        ? obj.showHints
        : DEFAULT_APP_SETTINGS.showHints,
    soundEnabled:
      typeof obj.soundEnabled === 'boolean'
        ? obj.soundEnabled
        : DEFAULT_APP_SETTINGS.soundEnabled,
  };
}

export function loadAppSettings(storage?: Pick<Storage, 'getItem'> | null): AppSettings {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return { ...DEFAULT_APP_SETTINGS };

  try {
    const raw = target.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      return normalizeAppSettings(JSON.parse(raw));
    }
    for (const legacyKey of LEGACY_SETTINGS_KEYS) {
      const legacyRaw = target.getItem(legacyKey);
      if (!legacyRaw) continue;
      const parsedLegacy = normalizeAppSettings(JSON.parse(legacyRaw));
      if (
        parsedLegacy.idlePhrase === 'red poppy' ||
        parsedLegacy.idlePhrase === 'Red poppy'
      ) {
        parsedLegacy.idlePhrase = DEFAULT_APP_SETTINGS.idlePhrase;
      }
      return parsedLegacy;
    }
    return { ...DEFAULT_APP_SETTINGS };
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

export function saveAppSettings(
  settings: AppSettings,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const target =
    storage !== undefined
      ? storage
      : typeof window !== 'undefined'
        ? window.localStorage
        : null;
  if (!target) return;

  try {
    target.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private-mode access errors
  }
}

export interface AutoHideUiCheck {
  mode: 'type' | 'poster';
  autoHideUi: boolean;
  autoHideDelayMs: number;
  settingsOpen: boolean;
  isExportingGif: boolean;
  pointerInsideChrome: boolean;
  nowMs: number;
  lastUiActivityAt: number;
}

export function shouldAutoHideUi(check: AutoHideUiCheck): boolean {
  if (check.mode !== 'type') return false;
  if (!check.autoHideUi) return false;
  if (check.settingsOpen) return false;
  if (check.isExportingGif) return false;
  if (check.pointerInsideChrome) return false;

  return check.nowMs - check.lastUiActivityAt >= check.autoHideDelayMs;
}
