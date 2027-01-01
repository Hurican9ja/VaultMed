import { useEffect, useMemo, useState } from 'react';
import { Check, Eye, Palette, RotateCcw, Search, Type } from 'lucide-react';
import { useToast } from './ToastProvider';
import {
  DEFAULT_FONT_FAMILY,
  FONT_PREVIEW_SAMPLE,
  GOOGLE_FONTS_CATALOG,
  getSavedFont,
  loadGoogleFontPreview,
  resetFont,
  sanitizeFontFamily,
  setFont,
  type FontCategory,
} from '../lib/fonts';
import {
  getSavedTextSize,
  getSavedThemePresetId,
  setTextSize,
  setThemePreset,
  THEME_CHANGE_EVENT,
  type TextSizeMode,
} from '../lib/theme';
import {
  DEFAULT_DARK_THEME_ID,
  DEFAULT_LIGHT_THEME_ID,
  THEME_PRESETS,
  getThemePresetById,
  type ThemeCategory,
  type ThemePreset,
} from '../lib/themePalettes';

type ThemeFilter = 'All' | 'Light Mode' | 'Dark Mode' | ThemeCategory;
type FontFilter = 'All' | FontCategory;

const THEME_FILTERS: readonly ThemeFilter[] = [
  'All',
  'Light Mode',
  'Dark Mode',
  'Heritage',
  'Muted',
  'Classic',
  'Vibrant',
];

const FONT_FILTERS: readonly FontFilter[] = [
  'All',
  'Readable',
  'Sans',
  'Serif',
  'Rounded',
  'Display',
  'Mono',
];

const FONTS_PAGE_SIZE = 12;

export function AppearanceSection() {
  const toast = useToast();

  // Active sub-tab so users never have to scroll past 43 themes to reach Fonts
  const [subTab, setSubTab] = useState<'themes' | 'fonts' | 'text'>('themes');

  // Text size state
  const [textSize, setTextSizeState] = useState<TextSizeMode>(() => getSavedTextSize());

  // Themes state
  const [activeThemeId, setActiveThemeId] = useState<string>(() => getSavedThemePresetId());
  const [themeQuery, setThemeQuery] = useState('');
  const [themeFilter, setThemeFilter] = useState<ThemeFilter>('All');

  // Fonts state
  const [activeFont, setActiveFont] = useState<string>(() => getSavedFont());
  const [fontQuery, setFontQuery] = useState('');
  const [fontFilter, setFontFilter] = useState<FontFilter>('All');
  const [visibleFontCount, setVisibleFontCount] = useState(FONTS_PAGE_SIZE);

  // Sync if theme toggled from sidebar/header Sun/Moon button
  useEffect(() => {
    const sync = () => setActiveThemeId(getSavedThemePresetId());
    window.addEventListener(THEME_CHANGE_EVENT, sync);
    return () => window.removeEventListener(THEME_CHANGE_EVENT, sync);
  }, []);

  const activePreset =
    getThemePresetById(activeThemeId) ?? getThemePresetById(DEFAULT_LIGHT_THEME_ID)!;

  const filteredThemes = useMemo(() => {
    const q = themeQuery.trim().toLowerCase();
    return THEME_PRESETS.filter((preset) => {
      if (themeFilter === 'Light Mode' && preset.mode !== 'light') return false;
      if (themeFilter === 'Dark Mode' && preset.mode !== 'dark') return false;
      if (
        themeFilter !== 'All' &&
        themeFilter !== 'Light Mode' &&
        themeFilter !== 'Dark Mode' &&
        preset.category !== themeFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        preset.name.toLowerCase().includes(q) ||
        preset.category.toLowerCase().includes(q) ||
        preset.mode.toLowerCase().includes(q)
      );
    });
  }, [themeQuery, themeFilter]);

  const filteredFonts = useMemo(() => {
    const q = fontQuery.trim().toLowerCase();
    return GOOGLE_FONTS_CATALOG.filter((font) => {
      if (fontFilter !== 'All' && font.category !== fontFilter) return false;
      if (!q) return true;
      return (
        font.family.toLowerCase().includes(q) ||
        font.category.toLowerCase().includes(q) ||
        font.note.toLowerCase().includes(q)
      );
    });
  }, [fontQuery, fontFilter]);

  const visibleFonts = useMemo(
    () => filteredFonts.slice(0, visibleFontCount),
    [filteredFonts, visibleFontCount],
  );

  // Load lightweight subset previews ONLY for fonts currently visible on screen
  useEffect(() => {
    for (const f of visibleFonts) {
      loadGoogleFontPreview(f.family);
    }
  }, [visibleFonts]);

  const sanitizedCustomFont = sanitizeFontFamily(fontQuery);
  const canTryCustomFont =
    sanitizedCustomFont.length >= 2 &&
    !GOOGLE_FONTS_CATALOG.some(
      (f) => f.family.toLowerCase() === sanitizedCustomFont.toLowerCase(),
    );

  const handleTextSize = (next: TextSizeMode) => {
    setTextSize(next);
    setTextSizeState(next);
  };

  const handleSelectTheme = (preset: ThemePreset) => {
    setThemePreset(preset.id);
    setActiveThemeId(preset.id);
    toast({
      message: `Applied ${preset.name} theme.`,
      tone: 'success',
      replaceKey: 'appearance-theme',
      durationMs: 2400,
    });
  };

  const handleResetTheme = () => {
    const target =
      activePreset.mode === 'dark' ? DEFAULT_DARK_THEME_ID : DEFAULT_LIGHT_THEME_ID;
    const preset = setThemePreset(target);
    setActiveThemeId(preset.id);
    toast({
      message: `Reset to ${preset.name} theme.`,
      tone: 'info',
      replaceKey: 'appearance-theme',
      durationMs: 2400,
    });
  };

  const handleApplyFont = (family: string) => {
    const applied = setFont(family);
    setActiveFont(applied);
    toast({
      message: `Applied "${applied}" font.`,
      tone: 'success',
      replaceKey: 'appearance-font',
      durationMs: 2400,
    });
  };

  const handleResetFont = () => {
    const applied = resetFont();
    setActiveFont(applied);
    toast({
      message: `Reset font to ${DEFAULT_FONT_FAMILY}.`,
      tone: 'info',
      replaceKey: 'appearance-font',
      durationMs: 2400,
    });
  };

  const handleEasyReading = () => {
    const mode = activePreset.mode;
    const targetTheme = mode === 'dark' ? DEFAULT_DARK_THEME_ID : DEFAULT_LIGHT_THEME_ID;
    const preset = setThemePreset(targetTheme);
    setActiveThemeId(preset.id);
    const font = setFont('Atkinson Hyperlegible');
    setActiveFont(font);
    setTextSize('large');
    setTextSizeState('large');
    toast({
      message: 'Easy Reading Mode turned on (Large text + Atkinson Hyperlegible).',
      tone: 'success',
      replaceKey: 'appearance-easy',
    });
  };

  return (
    <div className="space-y-4">
      {/* 1-Tap Easy Reading Preset for Parents / Older Eyes */}
      <section className="rounded-2xl border border-teal-200 bg-teal-50 p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-white border border-teal-200 text-teal-700 flex items-center justify-center shrink-0">
            <Eye className="w-5 h-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-semibold text-teal-900">Easy Reading Mode</div>
            <div className="text-xs text-slate-600">
              1 tap sets Large Text (A+), crisp font &amp; clean contrast on this device.
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={handleEasyReading}
          className="min-h-11 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer shrink-0"
        >
          Turn On Easy Reading
        </button>
      </section>

      {/* Clean 3-tab switcher: Themes | Fonts | Text Size */}
      <div
        role="tablist"
        aria-label="Appearance sections"
        className="grid grid-cols-3 rounded-2xl border border-slate-200 bg-slate-100 p-1 gap-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'themes'}
          onClick={() => setSubTab('themes')}
          className={`min-h-10 px-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
            subTab === 'themes' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
          }`}
        >
          <Palette className="w-3.5 h-3.5" aria-hidden="true" />
          Themes (43)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'fonts'}
          onClick={() => setSubTab('fonts')}
          className={`min-h-10 px-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
            subTab === 'fonts' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
          }`}
        >
          <Type className="w-3.5 h-3.5" aria-hidden="true" />
          Fonts (54)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'text'}
          onClick={() => setSubTab('text')}
          className={`min-h-10 px-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
            subTab === 'text' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
          }`}
        >
          <span className="font-bold">A+</span>
          Text Size
        </button>
      </div>

      {/* 1. Text Size (Per Device) */}
      {subTab === 'text' && (
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
            <Type className="w-4 h-4" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Text Size (this device)</h2>
            <p className="text-xs text-slate-500">
              Turn on Large text on a parent&apos;s phone without changing yours.
            </p>
          </div>
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 min-w-[200px]">
          <button
            type="button"
            onClick={() => handleTextSize('standard')}
            className={`flex-1 min-h-10 px-3 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
              textSize === 'standard' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
            }`}
          >
            Normal
          </button>
          <button
            type="button"
            onClick={() => handleTextSize('large')}
            className={`flex-1 min-h-10 px-3 rounded-lg text-sm font-semibold cursor-pointer transition-colors ${
              textSize === 'large' ? 'bg-white text-teal-800 shadow-xs' : 'text-slate-600'
            }`}
          >
            Large (A+)
          </button>
        </div>
      </section>
      )}

      {/* 2. Themes (43 Built-In Color Palettes) */}
      {subTab === 'themes' && (
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <Palette className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Themes ({THEME_PRESETS.length})
              </h2>
              <p className="text-xs text-slate-500">
                Current: <strong className="text-slate-800">{activePreset.name}</strong> ·{' '}
                {activePreset.mode === 'light' ? 'Light' : 'Dark'} · {activePreset.category}
              </p>
            </div>
          </div>
          {activePreset.id !== DEFAULT_LIGHT_THEME_ID &&
            activePreset.id !== DEFAULT_DARK_THEME_ID && (
              <button
                type="button"
                onClick={handleResetTheme}
                className="min-h-10 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Reset
              </button>
            )}
        </div>

        {/* Theme Search + Category Filters */}
        <div className="space-y-2.5">
          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={themeQuery}
              onChange={(e) => setThemeQuery(e.target.value)}
              placeholder="Search themes (e.g. Jaipur, Catppuccin, Dracula)…"
              aria-label="Search themes"
              className="w-full min-h-11 pl-10 pr-3 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {THEME_FILTERS.map((filter) => {
              const active = themeFilter === filter;
              return (
                <button
                  key={filter}
                  type="button"
                  onClick={() => setThemeFilter(filter)}
                  className={`shrink-0 min-h-9 px-3 rounded-full border text-xs font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-teal-300'
                  }`}
                >
                  {filter}
                </button>
              );
            })}
          </div>
        </div>

        {/* Theme Swatch Grid */}
        {filteredThemes.length === 0 ? (
          <p className="text-xs text-slate-500 py-4 text-center">
            No themes match &ldquo;{themeQuery}&rdquo;.
          </p>
        ) : (
          <div className="max-h-[420px] overflow-y-auto pr-1 grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {filteredThemes.map((preset) => {
              const isSelected = preset.id === activeThemeId;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handleSelectTheme(preset)}
                  aria-pressed={isSelected}
                  className={`text-left rounded-2xl p-2 border transition-[background-color,border-color,transform] duration-[140ms] cursor-pointer ${
                    isSelected
                      ? 'border-teal-700 ring-2 ring-teal-500/25 bg-teal-50'
                      : 'border-slate-200 bg-white hover:border-teal-300'
                  }`}
                >
                  {/* Live Palette Mini Preview */}
                  <div
                    className="rounded-xl p-2 border space-y-1.5 mb-2"
                    style={{
                      backgroundColor: preset.background,
                      borderColor: preset.border,
                    }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className="h-1.5 w-10 rounded-full"
                        style={{ backgroundColor: preset.text }}
                      />
                      <span
                        className="w-3.5 h-3.5 rounded-full flex items-center justify-center"
                        style={{ backgroundColor: preset.accent, color: preset.onAccent }}
                      >
                        {isSelected && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                      </span>
                    </div>
                    <div
                      className="rounded-lg p-1.5 border space-y-1"
                      style={{
                        backgroundColor: preset.surface,
                        borderColor: preset.border,
                      }}
                    >
                      <span
                        className="block h-1.5 w-3/4 rounded-full"
                        style={{ backgroundColor: preset.muted }}
                      />
                      <div className="flex items-center gap-1">
                        <span
                          className="h-2 w-8 rounded-full"
                          style={{ backgroundColor: preset.accent }}
                        />
                        <span
                          className="h-2 w-5 rounded-full"
                          style={{ backgroundColor: preset.border }}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="px-0.5">
                    <div className="text-xs font-semibold text-slate-900 truncate">
                      {preset.name}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      {preset.mode === 'light' ? 'Light' : 'Dark'} · {preset.category}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
      )}

      {/* 3. Google Fonts Browser & Applier */}
      {subTab === 'fonts' && (
      <section className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-teal-50 text-teal-700 flex items-center justify-center shrink-0">
              <Type className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Google Fonts</h2>
              <p className="text-xs text-slate-500">
                Active font: <strong className="text-slate-800">{activeFont}</strong> (saved on
                this device)
              </p>
            </div>
          </div>
          {activeFont !== DEFAULT_FONT_FAMILY && (
            <button
              type="button"
              onClick={handleResetFont}
              className="min-h-10 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Default Font
            </button>
          )}
        </div>

        {/* Live Sample Strip */}
        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-0.5">
            Live Preview
          </div>
          <div className="text-sm text-slate-900 font-medium">{FONT_PREVIEW_SAMPLE}</div>
        </div>

        {/* Font Search + Categories */}
        <div className="space-y-2.5">
          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={fontQuery}
              onChange={(e) => {
                setFontQuery(e.target.value);
                setVisibleFontCount(FONTS_PAGE_SIZE);
              }}
              placeholder="Search fonts or type any Google Font name…"
              aria-label="Search Google Fonts"
              className="w-full min-h-11 pl-10 pr-3 rounded-xl border border-slate-200 text-sm"
            />
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {FONT_FILTERS.map((cat) => {
              const active = fontFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => {
                    setFontFilter(cat);
                    setVisibleFontCount(FONTS_PAGE_SIZE);
                  }}
                  className={`shrink-0 min-h-9 px-3 rounded-full border text-xs font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-teal-300'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Google Font Option */}
        {canTryCustomFont && (
          <div className="rounded-xl border border-teal-200 bg-teal-50 p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-teal-900">
              Load <strong>&ldquo;{sanitizedCustomFont}&rdquo;</strong> directly from Google Fonts
            </div>
            <button
              type="button"
              onClick={() => handleApplyFont(sanitizedCustomFont)}
              className="min-h-10 px-3.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
            >
              Try &amp; Apply
            </button>
          </div>
        )}

        {/* Font Cards Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {visibleFonts.map((font) => {
            const isSelected = activeFont.toLowerCase() === font.family.toLowerCase();
            return (
              <button
                key={font.family}
                type="button"
                onClick={() => handleApplyFont(font.family)}
                aria-pressed={isSelected}
                className={`text-left rounded-2xl p-3.5 border transition-[background-color,border-color,transform] duration-[140ms] cursor-pointer space-y-1 ${
                  isSelected
                    ? 'border-teal-700 ring-2 ring-teal-500/20 bg-teal-50'
                    : 'border-slate-200 bg-white hover:border-teal-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-base font-semibold text-slate-900 truncate"
                    style={{ fontFamily: `"${font.family}", sans-serif` }}
                  >
                    {font.family}
                  </span>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                      isSelected
                        ? 'bg-teal-700 border-teal-700 text-white'
                        : 'bg-slate-100 border-slate-200 text-slate-600'
                    }`}
                  >
                    {isSelected ? 'Active' : font.category}
                  </span>
                </div>
                <p
                  className="text-xs text-slate-600 truncate"
                  style={{ fontFamily: `"${font.family}", sans-serif` }}
                >
                  {FONT_PREVIEW_SAMPLE}
                </p>
                <p className="text-[11px] text-slate-500">{font.note}</p>
              </button>
            );
          })}
        </div>

        {filteredFonts.length === 0 && !canTryCustomFont && (
          <p className="text-xs text-slate-500 py-3 text-center">
            No matching fonts. Type any Google Font name above to load it directly.
          </p>
        )}

        {visibleFontCount < filteredFonts.length && (
          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => setVisibleFontCount((c) => c + FONTS_PAGE_SIZE)}
              className="min-h-10 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium cursor-pointer"
            >
              Show More Fonts ({filteredFonts.length - visibleFontCount} left)
            </button>
          </div>
        )}
      </section>
      )}
    </div>
  );
}
