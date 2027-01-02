import {
  DEFAULT_DARK_THEME_ID,
  DEFAULT_LIGHT_THEME_ID,
  getThemePresetById,
  type ThemePreset,
} from './themePalettes';

export type ThemeMode = 'light' | 'dark';

export const THEME_CHANGE_EVENT = 'vaultmed-theme-change';

const THEME_STORAGE_KEY = 'vaultmed_theme_v1';
const THEME_BG_KEY = 'vaultmed_theme_bg_v1';
const THEME_SURFACE_KEY = 'vaultmed_theme_surface_v1';
const THEME_PRESET_KEY = 'vaultmed_theme_preset_v1';
const THEME_V5_MIGRATED_KEY = 'vaultmed_theme_v5_migrated';
const LAST_LIGHT_KEY = 'vaultmed_last_light_theme_v1';
const LAST_DARK_KEY = 'vaultmed_last_dark_theme_v1';

function emitThemeChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
  }
}

export function getSavedTheme(): ThemeMode {
  try {
    const presetId = localStorage.getItem(THEME_PRESET_KEY);
    const preset = getThemePresetById(presetId);
    if (preset) return preset.mode;
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
      return 'dark';
    }
  } catch {
    // ignore storage errors
  }
  return 'light';
}

export function getSavedThemePresetId(): string {
  try {
    const savedId = localStorage.getItem(THEME_PRESET_KEY);
    if (getThemePresetById(savedId)) return savedId!;
  } catch {
    // ignore storage errors
  }
  return getSavedTheme() === 'dark' ? DEFAULT_DARK_THEME_ID : DEFAULT_LIGHT_THEME_ID;
}

export function getSavedThemePreset(): ThemePreset {
  const id = getSavedThemePresetId();
  return (
    getThemePresetById(id) ??
    getThemePresetById(DEFAULT_LIGHT_THEME_ID)!
  );
}

export function applyThemePreset(preset: ThemePreset): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const isDark = preset.mode === 'dark';

  root.classList.toggle('dark', isDark);
  root.dataset.theme = preset.id;
  root.style.colorScheme = preset.mode;
  root.style.backgroundColor = preset.background;

  const s = root.style;
  s.setProperty('--vm-canvas', preset.background);
  s.setProperty('--vm-surface', preset.surface);
  s.setProperty(
    '--vm-surface-elevated',
    isDark ? `color-mix(in srgb, ${preset.surface} 88%, #ffffff)` : preset.surface,
  );
  s.setProperty(
    '--vm-subtle',
    isDark
      ? `color-mix(in srgb, ${preset.surface} 70%, ${preset.border})`
      : `color-mix(in srgb, ${preset.background} 55%, ${preset.border})`,
  );
  s.setProperty(
    '--vm-subtle-hover',
    isDark
      ? `color-mix(in srgb, ${preset.surface} 45%, ${preset.border})`
      : `color-mix(in srgb, ${preset.background} 35%, ${preset.border})`,
  );
  s.setProperty('--vm-border', preset.border);
  s.setProperty(
    '--vm-border-strong',
    isDark
      ? `color-mix(in srgb, ${preset.border} 78%, ${preset.text})`
      : `color-mix(in srgb, ${preset.border} 82%, ${preset.text})`,
  );
  s.setProperty('--vm-text', preset.text);
  s.setProperty(
    '--vm-text-secondary',
    `color-mix(in srgb, ${preset.text} 84%, ${preset.muted})`,
  );
  s.setProperty('--vm-text-muted', preset.muted);

  s.setProperty('--vm-accent', preset.accent);
  s.setProperty(
    '--vm-accent-hover',
    isDark
      ? `color-mix(in srgb, ${preset.accent} 86%, #ffffff)`
      : `color-mix(in srgb, ${preset.accent} 86%, #000000)`,
  );
  s.setProperty('--vm-on-accent', preset.onAccent);
  s.setProperty(
    '--vm-accent-soft',
    isDark
      ? `color-mix(in srgb, ${preset.accent} 16%, transparent)`
      : `color-mix(in srgb, ${preset.accent} 11%, ${preset.surface})`,
  );
  s.setProperty(
    '--vm-accent-soft-hover',
    isDark
      ? `color-mix(in srgb, ${preset.accent} 24%, transparent)`
      : `color-mix(in srgb, ${preset.accent} 18%, ${preset.surface})`,
  );
  s.setProperty(
    '--vm-accent-border',
    isDark
      ? `color-mix(in srgb, ${preset.accent} 38%, transparent)`
      : `color-mix(in srgb, ${preset.accent} 32%, ${preset.border})`,
  );
  s.setProperty(
    '--vm-accent-fg',
    isDark
      ? `color-mix(in srgb, ${preset.accent} 78%, #ffffff)`
      : `color-mix(in srgb, ${preset.accent} 82%, #000000)`,
  );
  s.setProperty('--vm-accent-text', preset.accent);

  // Sync status bar & mobile nav bar seamlessly with the exact header/footer surface color
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    meta.removeAttribute('media');
    meta.setAttribute('content', preset.surface);
  });
}

export function setThemePreset(id: string): ThemePreset {
  const preset =
    getThemePresetById(id) ?? getThemePresetById(DEFAULT_LIGHT_THEME_ID)!;
  try {
    localStorage.setItem(THEME_PRESET_KEY, preset.id);
    localStorage.setItem(THEME_STORAGE_KEY, preset.mode);
    localStorage.setItem(THEME_BG_KEY, preset.background);
    localStorage.setItem(THEME_SURFACE_KEY, preset.surface);
    localStorage.setItem(THEME_V5_MIGRATED_KEY, '1');
    localStorage.setItem(
      preset.mode === 'dark' ? LAST_DARK_KEY : LAST_LIGHT_KEY,
      preset.id,
    );
  } catch {
    // ignore storage errors
  }
  applyThemePreset(preset);
  emitThemeChange();
  return preset;
}

export function applyTheme(mode: ThemeMode): void {
  const targetId = mode === 'dark' ? DEFAULT_DARK_THEME_ID : DEFAULT_LIGHT_THEME_ID;
  const preset = getThemePresetById(targetId)!;
  applyThemePreset(preset);
}

export function setTheme(mode: ThemeMode): void {
  let targetId = mode === 'dark' ? DEFAULT_DARK_THEME_ID : DEFAULT_LIGHT_THEME_ID;
  try {
    const remembered = localStorage.getItem(mode === 'dark' ? LAST_DARK_KEY : LAST_LIGHT_KEY);
    const preset = getThemePresetById(remembered);
    if (preset && preset.mode === mode) {
      targetId = preset.id;
    }
  } catch {
    // ignore storage errors
  }
  setThemePreset(targetId);
}

export function initTheme(): ThemeMode {
  try {
    if (!localStorage.getItem(THEME_V5_MIGRATED_KEY)) {
      const current = localStorage.getItem(THEME_PRESET_KEY);
      if (current === 'midnight' || current === 'paper') {
        const nextId = current === 'midnight' ? DEFAULT_DARK_THEME_ID : DEFAULT_LIGHT_THEME_ID;
        localStorage.setItem(THEME_PRESET_KEY, nextId);
      }
      localStorage.setItem(THEME_V5_MIGRATED_KEY, '1');
    }
  } catch {
    // ignore storage errors
  }
  const preset = getSavedThemePreset();
  try {
    localStorage.setItem(THEME_BG_KEY, preset.background);
    localStorage.setItem(THEME_SURFACE_KEY, preset.surface);
  } catch {
    // ignore storage errors
  }
  applyThemePreset(preset);
  return preset.mode;
}

/* ---------- Per-device Text Size Preference (Accessibility) ---------- */

export type TextSizeMode = 'standard' | 'large';

const TEXT_SIZE_STORAGE_KEY = 'vaultmed_text_size_v1';

export function getSavedTextSize(): TextSizeMode {
  try {
    const saved = localStorage.getItem(TEXT_SIZE_STORAGE_KEY);
    if (saved === 'large' || saved === 'standard') return saved;
  } catch {
    // ignore storage errors
  }
  return 'standard';
}

export function applyTextSize(mode: TextSizeMode): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (mode === 'large') {
    root.classList.add('text-large');
  } else {
    root.classList.remove('text-large');
  }
}

export function setTextSize(mode: TextSizeMode): void {
  try {
    localStorage.setItem(TEXT_SIZE_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
  applyTextSize(mode);
}

export function initTextSize(): TextSizeMode {
  const mode = getSavedTextSize();
  applyTextSize(mode);
  return mode;
}
