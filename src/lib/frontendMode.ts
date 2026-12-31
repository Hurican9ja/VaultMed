export type FrontendMode = 'default' | 'chat' | 'binder';

const STORAGE_KEY = 'vaultmed_frontend_mode_v1';

export const FRONTEND_MODE_CHANGE_EVENT = 'vaultmed-frontend-mode-changed';

export function sanitizeFrontendMode(raw: unknown): FrontendMode {
  if (raw === 'chat' || raw === 'binder' || raw === 'default') return raw;
  return 'default';
}

export function getSavedFrontendMode(): FrontendMode {
  if (typeof window === 'undefined') return 'default';
  try {
    return sanitizeFrontendMode(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return 'default';
  }
}

export function setFrontendMode(mode: FrontendMode): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // ignore storage quota / privacy mode failures
  }
  window.dispatchEvent(new CustomEvent(FRONTEND_MODE_CHANGE_EVENT, { detail: mode }));
}
