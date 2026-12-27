import { recordAiCall, recordAiRateLimitHit } from './aiUsage';
import { DEFAULT_GEMINI_MODEL } from './constants';
import { supabase } from './supabase';
import type { AiSettings } from './types';

export interface GeminiInlinePart {
  inline_data: {
    mime_type: string;
    data: string;
  };
}

function parseGeminiErrorMessage(bodyText: string, fallbackStatus: string): string {
  let msg = '';
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: unknown; status?: unknown } };
    if (typeof parsed?.error?.message === 'string') {
      msg = parsed.error.message.trim();
    } else if (typeof parsed?.error?.status === 'string') {
      msg = parsed.error.status.trim();
    }
  } catch {
    msg = bodyText.trim();
  }
  return (msg || fallbackStatus || 'Request failed').slice(0, 160);
}

/**
 * Calls Google Gemini securely through VaultMed's server-side /api/ai-extract
 * proxy by default (keeping GEMINI_API_KEY hidden from browsers). If a user
 * manually saved a personal override key in Settings, uses that directly.
 */
export async function callGeminiContent(params: {
  prompt: string;
  inlineParts?: GeminiInlinePart[];
  settings: AiSettings;
}): Promise<string> {
  const { prompt, inlineParts = [], settings } = params;
  const modelName = (settings.geminiModel || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  const localKey = settings.geminiApiKey.trim();

  // Direct call ONLY when a user deliberately enters a personal override key
  if (localKey.length > 10) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelName,
    )}:generateContent?key=${encodeURIComponent(localKey)}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }, ...inlineParts] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) {
      if (res.status === 429) recordAiRateLimitHit();
      const bodyText = await res.text().catch(() => '');
      const detail = parseGeminiErrorMessage(bodyText, res.statusText);
      throw new Error(`Gemini API error (${res.status}): ${detail}`);
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      throw new Error('Gemini returned an empty response.');
    }
    recordAiCall();
    return text;
  }

  // Default: secure server-side proxy (verifies Supabase session + family allowlist)
  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new Error('You were signed out for safety. Please sign in again.');
  }

  const res = await fetch('/api/ai-extract', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      prompt,
      inlineParts,
      model: modelName,
    }),
  });

  const body = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
  if (!res.ok) {
    if (res.status === 429) recordAiRateLimitHit();
    throw new Error(body.error || `Gemini API error (${res.status}): ${res.statusText}`);
  }
  if (!body.text) {
    throw new Error('Gemini returned an empty response.');
  }
  recordAiCall();
  return body.text;
}
