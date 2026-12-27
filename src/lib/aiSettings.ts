import { DEFAULT_GEMINI_MODEL } from './constants';
import type { AiSettings } from './types';

const AI_SETTINGS_STORAGE_KEY = 'medvault_ai_settings_v1';
const SERVER_AI_STATUS_KEY = 'vaultmed_server_ai_v1';
const ENV_GEMINI_KEY = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim() ?? '';

export const AI_SETTINGS_CHANGE_EVENT = 'vaultmed-ai-settings-change';

function emitAiSettingsChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(AI_SETTINGS_CHANGE_EVENT));
  }
}

export function getServerAiConfigured(): boolean {
  try {
    return localStorage.getItem(SERVER_AI_STATUS_KEY) === '1';
  } catch {
    return false;
  }
}

let inFlightCheck: Promise<boolean> | null = null;

/**
 * Checks once whether the host (Vercel / Netlify) has server-side
 * GEMINI_API_KEY configured. Never exposes the key to the browser.
 */
export async function checkServerAiStatus(force = false): Promise<boolean> {
  if (typeof fetch !== 'function') return false;
  if (!force && inFlightCheck) return inFlightCheck;

  inFlightCheck = (async () => {
    try {
      const res = await fetch('/api/ai-extract', { method: 'GET' });
      if (!res.ok) return getServerAiConfigured();
      const body = (await res.json().catch(() => ({}))) as { configured?: boolean };
      const ok = Boolean(body.configured);
      try {
        localStorage.setItem(SERVER_AI_STATUS_KEY, ok ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      emitAiSettingsChange();
      return ok;
    } catch {
      return getServerAiConfigured();
    } finally {
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
}

export function getAiSettings(): AiSettings {
  try {
    const raw = localStorage.getItem(AI_SETTINGS_STORAGE_KEY);
    if (!raw) {
      // Default to Google Gemini AI on every device (uses server proxy when available)
      return {
        provider: 'gemini',
        geminiApiKey: ENV_GEMINI_KEY,
        geminiModel: DEFAULT_GEMINI_MODEL,
      };
    }
    const parsed = JSON.parse(raw) as Partial<AiSettings>;
    const localKey = typeof parsed.geminiApiKey === 'string' ? parsed.geminiApiKey.trim() : '';
    const savedModel = typeof parsed.geminiModel === 'string' ? parsed.geminiModel.trim() : '';
    // Automatically upgrade legacy deprecated 2.5 flash default stored on existing devices
    const normalizedModel =
      !savedModel || savedModel === 'gemini-2.5-flash' ? DEFAULT_GEMINI_MODEL : savedModel;
    return {
      provider: parsed.provider === 'manual' ? 'manual' : 'gemini',
      geminiApiKey: localKey || ENV_GEMINI_KEY,
      geminiModel: normalizedModel,
    };
  } catch {
    return {
      provider: 'gemini',
      geminiApiKey: ENV_GEMINI_KEY,
      geminiModel: DEFAULT_GEMINI_MODEL,
    };
  }
}

export function saveAiSettings(next: AiSettings): void {
  localStorage.setItem(
    AI_SETTINGS_STORAGE_KEY,
    JSON.stringify({
      provider: next.provider,
      geminiApiKey: next.geminiApiKey.trim(),
      geminiModel: next.geminiModel.trim() || DEFAULT_GEMINI_MODEL,
    }),
  );
  emitAiSettingsChange();
}

export function isAiExtractorConfigured(settings: AiSettings = getAiSettings()): boolean {
  if (settings.provider !== 'gemini') return false;
  return settings.geminiApiKey.trim().length > 10 || getServerAiConfigured();
}
