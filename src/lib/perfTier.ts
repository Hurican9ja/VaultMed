export type PerfTier = 'full' | 'lite';

let cachedTier: PerfTier | null = null;

/**
 * Detects low-end phones & reduced-motion preferences once so heavy effects
 * (backdrop blur, circular theme wipe, icon blur swap, stagger, parallax)
 * automatically degrade to crisp, lag-free fades on constrained hardware.
 */
export function detectPerfTier(): PerfTier {
  if (typeof window === 'undefined') return 'full';

  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    return 'lite';
  }

  const nav = navigator as Navigator & { deviceMemory?: number };
  if (typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 3) {
    return 'lite';
  }
  if (typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4) {
    return 'lite';
  }
  return 'full';
}

export function getPerfTier(): PerfTier {
  if (cachedTier === null) {
    cachedTier = detectPerfTier();
  }
  return cachedTier;
}

export function isFullPerf(): boolean {
  return getPerfTier() === 'full';
}

export function triggerHaptic(pattern: number | number[] = 10): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // ignore unsupported vibration API
  }
}

/**
 * Unified 4-pulse haptic vocabulary (matching Android VaultHaptics).
 * Safe no-op on desktop / unsupported browsers.
 */
export const HAPTIC = {
  /** Subtle detent for segmented mode switches, filter chips, theme toggle. */
  tick: () => triggerHaptic(6),
  /** Deliberate start cue for hold-to-delete or pull-to-refresh threshold. */
  detent: () => triggerHaptic(10),
  /** Confirmation for save, copy, upload queued, mark taken. */
  success: () => triggerHaptic(14),
  /** Warning double-pulse paired with ErrorShake on invalid OTP/form. */
  reject: () => triggerHaptic([12, 40, 12]),
} as const;

/**
 * #11 Circular wipe reveal from the theme toggle button using native View Transitions.
 * Falls back cleanly to an instant theme switch on low-end devices or unsupported browsers.
 */
export function applyThemeWithCircularWipe(
  triggerEl: HTMLElement | null,
  applyTheme: () => void,
): void {
  if (
    typeof document === 'undefined' ||
    !isFullPerf() ||
    !('startViewTransition' in document) ||
    !triggerEl
  ) {
    applyTheme();
    return;
  }

  const rect = triggerEl.getBoundingClientRect();
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const maxRadius = Math.hypot(
    Math.max(x, window.innerWidth - x),
    Math.max(y, window.innerHeight - y),
  );

  const root = document.documentElement;
  root.style.setProperty('--theme-wipe-x', `${x}px`);
  root.style.setProperty('--theme-wipe-y', `${y}px`);
  root.style.setProperty('--theme-wipe-r', `${maxRadius}px`);
  root.classList.add('theme-wiping');

  const vt = (document as Document & {
    startViewTransition: (cb: () => void) => { finished: Promise<void> };
  }).startViewTransition(applyTheme);

  vt.finished.finally(() => {
    root.classList.remove('theme-wiping');
  });
}

/**
 * #1 Safe triangle helper for desktop nested menus:
 * Returns true if point P(px, py) lies inside triangle formed by cursor anchor A,
 * top-corner B, and bottom-corner C of the submenu panel.
 */
export function isPointInSafeTriangle(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): boolean {
  const area = (x1: number, y1: number, x2: number, y2: number, x3: number, y3: number) =>
    (x1 - x3) * (y2 - y3) - (x2 - x3) * (y1 - y3);
  const d1 = area(px, py, ax, ay, bx, by);
  const d2 = area(px, py, bx, by, cx, cy);
  const d3 = area(px, py, cx, cy, ax, ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}
