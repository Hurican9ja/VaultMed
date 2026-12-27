import { DEFAULT_GEMINI_MODEL } from './constants';
import type { AiSettings } from './types';

const AI_SETTINGS_STORAGE_KEY = 'medvault_ai_settings_v1';
const ENV_GEMINI_KEY = (import.meta.env.VITE_GEMINI_API_KEY as string | undefined)?.trim() ?? '';

export function getAiSettings(): AiSettings {
  try {
    const raw = localStorage.getItem(AI_SETTINGS_STORAGE_KEY);
    if (!raw) {
      return {
        provider: ENV_GEMINI_KEY ? 'gemini' : 'manual',
        geminiApiKey: ENV_GEMINI_KEY,
        geminiModel: DEFAULT_GEMINI_MODEL,
      };
    }
    const parsed = JSON.parse(raw) as Partial<AiSettings>;
    const localKey = typeof parsed.geminiApiKey === 'string' ? parsed.geminiApiKey.trim() : '';
    return {
      provider: parsed.provider === 'gemini' ? 'gemini' : 'manual',
      geminiApiKey: localKey || ENV_GEMINI_KEY,
      geminiModel:
        typeof parsed.geminiModel === 'string' && parsed.geminiModel.trim()
          ? parsed.geminiModel.trim()
          : DEFAULT_GEMINI_MODEL,
    };
  } catch {
    return {
      provider: ENV_GEMINI_KEY ? 'gemini' : 'manual',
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
}

export function isAiExtractorConfigured(settings: AiSettings = getAiSettings()): boolean {
  return settings.provider === 'gemini' && settings.geminiApiKey.length > 10;
}
