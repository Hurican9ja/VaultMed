export type FontCategory = 'Readable' | 'Sans' | 'Serif' | 'Rounded' | 'Display' | 'Mono';

export interface GoogleFontOption {
  family: string;
  category: FontCategory;
  note: string;
}

export const DEFAULT_FONT_FAMILY = 'Plus Jakarta Sans';
const FONT_STORAGE_KEY = 'vaultmed_font_v1';
const ACTIVE_LINK_ID = 'vaultmed-active-font';
const FALLBACK_STACK =
  'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';

export const GOOGLE_FONTS_CATALOG: readonly GoogleFontOption[] = [
  { family: 'Plus Jakarta Sans', category: 'Readable', note: 'VaultMed default — crisp & friendly' },
  { family: 'Atkinson Hyperlegible', category: 'Readable', note: 'Made for low-vision clarity' },
  { family: 'Lexend', category: 'Readable', note: 'Designed to make reading effortless' },
  { family: 'Hind', category: 'Readable', note: 'Clean, open letters for Indian names' },
  { family: 'Mukta', category: 'Readable', note: 'Warm, clear & great on phones' },
  { family: 'Open Sans', category: 'Readable', note: 'Classic, easy everyday reading' },
  { family: 'Source Sans 3', category: 'Readable', note: 'Balanced and calm for medical info' },
  { family: 'Noto Sans', category: 'Readable', note: 'Neutral & ultra-legible everywhere' },
  { family: 'Inter', category: 'Sans', note: 'Sharp modern UI typeface' },
  { family: 'DM Sans', category: 'Sans', note: 'Geometric and airy' },
  { family: 'IBM Plex Sans', category: 'Sans', note: 'Structured, crisp numbers & dates' },
  { family: 'Manrope', category: 'Sans', note: 'Sleek semi-rounded sans' },
  { family: 'Outfit', category: 'Sans', note: 'Clean modern rounded-geometric' },
  { family: 'Work Sans', category: 'Sans', note: 'Relaxed, readable at small sizes' },
  { family: 'Poppins', category: 'Sans', note: 'Bold, friendly & popular' },
  { family: 'Lato', category: 'Sans', note: 'Soft warmth with crisp forms' },
  { family: 'Roboto', category: 'Sans', note: 'Familiar Android default' },
  { family: 'Figtree', category: 'Sans', note: 'Clean and understated' },
  { family: 'Rubik', category: 'Sans', note: 'Soft corners & friendly tone' },
  { family: 'Karla', category: 'Sans', note: 'Light, quirky & clear' },
  { family: 'Mulish', category: 'Sans', note: 'Minimal and uncluttered' },
  { family: 'Barlow', category: 'Sans', note: 'Slightly condensed & tidy' },
  { family: 'Montserrat', category: 'Sans', note: 'Strong modern headings' },
  { family: 'Raleway', category: 'Sans', note: 'Light editorial elegance' },
  { family: 'Ubuntu', category: 'Sans', note: 'Humanist Linux classic' },
  { family: 'Sora', category: 'Sans', note: 'Crisp contemporary tech look' },
  { family: 'Space Grotesk', category: 'Sans', note: 'Distinctive modern sans' },
  { family: 'Nunito', category: 'Rounded', note: 'Soft, approachable & easy on eyes' },
  { family: 'Quicksand', category: 'Rounded', note: 'Light & smooth rounded curves' },
  { family: 'Fredoka', category: 'Rounded', note: 'Playful and bouncy' },
  { family: 'Varela Round', category: 'Rounded', note: 'Simple, clean rounded sans' },
  { family: 'Comfortaa', category: 'Rounded', note: 'Airy geometric rounded look' },
  { family: 'Baloo 2', category: 'Rounded', note: 'Cheerful Indic-friendly curves' },
  { family: 'Merriweather', category: 'Serif', note: 'Designed for screen reading' },
  { family: 'Lora', category: 'Serif', note: 'Warm, contemporary book serif' },
  { family: 'Source Serif 4', category: 'Serif', note: 'Crisp editorial clarity' },
  { family: 'Newsreader', category: 'Serif', note: 'Clean newspaper elegance' },
  { family: 'Playfair Display', category: 'Serif', note: 'High-contrast magazine serif' },
  { family: 'Crimson Pro', category: 'Serif', note: 'Gentle classic book feel' },
  { family: 'Libre Baskerville', category: 'Serif', note: 'Steady, spacious reading serif' },
  { family: 'EB Garamond', category: 'Serif', note: 'Timeless old-style serif' },
  { family: 'Bitter', category: 'Serif', note: 'Sturdy slab-serif for screens' },
  { family: 'Fraunces', category: 'Serif', note: 'Soft vintage character' },
  { family: 'Spectral', category: 'Serif', note: 'Calm, sharp reading serif' },
  { family: 'PT Serif', category: 'Serif', note: 'Dependable classic serif' },
  { family: 'Bricolage Grotesque', category: 'Display', note: 'Expressive modern personality' },
  { family: 'Syne', category: 'Display', note: 'Bold artistic geometric' },
  { family: 'Calistoga', category: 'Display', note: 'Warm retro serif accent' },
  { family: 'Righteous', category: 'Display', note: 'Geometric rounded display' },
  { family: 'JetBrains Mono', category: 'Mono', note: 'Razor-sharp tabular numbers' },
  { family: 'Fira Code', category: 'Mono', note: 'Clean developer favorite' },
  { family: 'IBM Plex Mono', category: 'Mono', note: 'Calm technical clarity' },
  { family: 'Space Mono', category: 'Mono', note: 'Distinctive retro mono' },
  { family: 'Roboto Mono', category: 'Mono', note: 'Simple, balanced monospace' },
];

export const FONT_PREVIEW_SAMPLE = 'Rohan Sharma · HbA1c 6.8% · Morning & Night';

export function sanitizeFontFamily(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
}

export function buildGoogleFontCssUrl(family: string, previewText?: string): string {
  const clean = sanitizeFontFamily(family) || DEFAULT_FONT_FAMILY;
  const encoded = encodeURIComponent(clean).replace(/%20/g, '+');
  const base = `https://fonts.googleapis.com/css2?family=${encoded}:wght@400;500;600;700&display=swap`;
  if (previewText) {
    return `${base}&text=${encodeURIComponent(previewText)}`;
  }
  return base;
}

export function getSavedFont(): string {
  try {
    const saved = localStorage.getItem(FONT_STORAGE_KEY);
    const clean = saved ? sanitizeFontFamily(saved) : '';
    if (clean) return clean;
  } catch {
    // ignore storage errors
  }
  return DEFAULT_FONT_FAMILY;
}

const loadedPreviews = new Set<string>();

export function loadGoogleFontPreview(family: string): void {
  if (typeof document === 'undefined') return;
  const clean = sanitizeFontFamily(family);
  if (!clean || clean === DEFAULT_FONT_FAMILY) return;
  const key = clean.toLowerCase();
  if (loadedPreviews.has(key)) return;
  loadedPreviews.add(key);

  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.dataset.vmFontPreview = key;
  link.href = buildGoogleFontCssUrl(clean, `${clean} ${FONT_PREVIEW_SAMPLE}`);
  document.head.appendChild(link);
}

export function applyFont(family: string): string {
  const clean = sanitizeFontFamily(family) || DEFAULT_FONT_FAMILY;
  if (typeof document === 'undefined') return clean;

  const existing = document.getElementById(ACTIVE_LINK_ID) as HTMLLinkElement | null;
  if (clean === DEFAULT_FONT_FAMILY) {
    existing?.remove();
  } else {
    const href = buildGoogleFontCssUrl(clean);
    if (existing) {
      if (existing.href !== href) existing.href = href;
    } else {
      const link = document.createElement('link');
      link.id = ACTIVE_LINK_ID;
      link.rel = 'stylesheet';
      link.href = href;
      document.head.appendChild(link);
    }
  }

  const stack = `"${clean}", ${FALLBACK_STACK}`;
  document.documentElement.style.setProperty('--font-sans', stack);
  if (document.body) {
    document.body.style.fontFamily = stack;
  }
  return clean;
}

export function setFont(family: string): string {
  const clean = sanitizeFontFamily(family) || DEFAULT_FONT_FAMILY;
  try {
    localStorage.setItem(FONT_STORAGE_KEY, clean);
  } catch {
    // ignore storage errors
  }
  return applyFont(clean);
}

export function resetFont(): string {
  try {
    localStorage.removeItem(FONT_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  return applyFont(DEFAULT_FONT_FAMILY);
}

export function initFont(): string {
  return applyFont(getSavedFont());
}
