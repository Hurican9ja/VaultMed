/**
 * Zero-cost ($0) Vercel Serverless Function that proxies Google Gemini requests
 * strictly for signed-in, allowlisted VaultMed family members.
 *
 * Security controls:
 *  - GEMINI_API_KEY lives ONLY on the server (never bundled into frontend JS).
 *  - Strict CORS origin allowlist (ALLOWED_ORIGINS env var + same-origin Host).
 *    Native mobile clients (no Origin header) remain supported via Bearer JWT.
 *  - Verifies the caller's Supabase Bearer JWT via /auth/v1/user.
 *  - Verifies the caller exists in public.allowed_emails via RLS using their own JWT.
 *  - Per-user & per-IP rate limiting (sliding window).
 *  - Strict validation of prompt length, MIME types, base64 size, and model allowlist.
 *  - Sanitizes errors so internal details never leak to clients.
 */
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_ALLOWED_MODELS = [DEFAULT_MODEL];
const MAX_INLINE_PARTS = 4;
const MAX_PART_BASE64_CHARS = 8 * 1024 * 1024; // ~6 MB decoded per file
const MAX_TOTAL_BASE64_CHARS = 16 * 1024 * 1024; // ~12 MB decoded total
const MAX_PROMPT_CHARS = 45000;
const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
]);
const BASE64_PATTERN = /^[A-Za-z0-9+/=]+$/;

// In-memory sliding-window buckets (best-effort per warm serverless instance).
const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const MAX_PER_MINUTE = 15;
const MAX_PER_HOUR = 120;
const rateBuckets = new Map();

function pruneAndCheckLimit(key, now, windowMs, limit) {
  let list = rateBuckets.get(key);
  if (!list) {
    list = [];
    rateBuckets.set(key, list);
  }
  const cutoff = now - windowMs;
  while (list.length > 0 && list[0] <= cutoff) list.shift();
  if (list.length >= limit) {
    const retryAfterSec = Math.max(1, Math.ceil((list[0] + windowMs - now) / 1000));
    return { allowed: false, retryAfterSec };
  }
  list.push(now);
  // Prevent unbounded growth under spoofed keys
  if (rateBuckets.size > 5000) {
    const firstKey = rateBuckets.keys().next().value;
    if (firstKey) rateBuckets.delete(firstKey);
  }
  return { allowed: true, retryAfterSec: 0 };
}

function getClientIp(req) {
  const xff = req.headers?.['x-forwarded-for'] || req.headers?.['X-Forwarded-For'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 64);
  }
  return String(req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

function applyStrictCors(req, res) {
  res.setHeader('Vary', 'Origin');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const origin = req.headers?.origin || req.headers?.Origin;
  if (!origin || typeof origin !== 'string') {
    // Non-browser / native Android client (no CORS origin header) — auth still enforced via JWT
    return true;
  }

  let originUrl;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }

  const hostHeader = String(req.headers?.['x-forwarded-host'] || req.headers?.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const allowedList = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/$/, '').toLowerCase())
    .filter(Boolean);

  const normalizedOrigin = originUrl.origin.toLowerCase();
  const isSameHost = Boolean(hostHeader && originUrl.host.toLowerCase() === hostHeader);
  const isExplicitlyAllowed = allowedList.includes(normalizedOrigin);

  if (!isSameHost && !isExplicitlyAllowed) {
    return false;
  }

  res.setHeader('Access-Control-Allow-Origin', originUrl.origin);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Max-Age', '600');
  return true;
}

function getAllowedModels(defaultModel) {
  const configured = (process.env.ALLOWED_GEMINI_MODELS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const set = new Set(configured.length > 0 ? configured : DEFAULT_ALLOWED_MODELS);
  set.add(defaultModel);
  return set;
}

function parseGeminiErrorMessage(bodyText, fallbackStatus) {
  let msg = '';
  try {
    const parsed = JSON.parse(bodyText);
    if (typeof parsed?.error?.message === 'string') {
      msg = parsed.error.message.trim();
    } else if (typeof parsed?.error?.status === 'string') {
      msg = parsed.error.status.trim();
    }
  } catch {
    msg = (bodyText || '').trim();
  }
  return (msg || fallbackStatus || 'Gemini request failed').slice(0, 140);
}

function getGeminiKeys() {
  const keys = [];
  const add = (raw) => {
    const clean = String(raw || '').trim();
    if (clean && !keys.includes(clean)) keys.push(clean);
  };
  add(process.env.GEMINI_API_KEY);
  add(process.env.GEMINI_API_KEY_FALLBACK);
  add(process.env.GEMINI_API_KEY_2);
  if (typeof process.env.GEMINI_API_KEYS === 'string') {
    process.env.GEMINI_API_KEYS.split(',').forEach(add);
  }
  return keys;
}

export default async function handler(req, res) {
  const corsAllowed = applyStrictCors(req, res);
  if (!corsAllowed) {
    return res.status(403).json({ error: 'Origin not allowed.' });
  }

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }

  const geminiKeys = getGeminiKeys();
  const defaultModel = (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  const allowedModels = getAllowedModels(defaultModel);

  if (req.method === 'GET') {
    return res.status(200).json({
      configured: geminiKeys.length > 0,
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (geminiKeys.length === 0) {
    return res.status(503).json({
      error: 'Server AI is not configured yet.',
    });
  }

  // Coarse IP rate limit before hitting upstream auth
  const now = Date.now();
  const ip = getClientIp(req);
  const ipMin = pruneAndCheckLimit(`ai:ip:m:${ip}`, now, MINUTE_MS, MAX_PER_MINUTE * 2);
  if (!ipMin.allowed) {
    res.setHeader('Retry-After', String(ipMin.retryAfterSec));
    return res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
  }

  const rawSupabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const supabaseUrl = rawSupabaseUrl.replace(/\/$/, '');
  const supabaseAnonKey =
    process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';

  const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
  if (
    typeof authHeader !== 'string' ||
    !authHeader.startsWith('Bearer ') ||
    authHeader.length > 4096 ||
    !supabaseUrl ||
    !supabaseAnonKey
  ) {
    return res.status(401).json({ error: 'Missing authentication' });
  }

  try {
    // 1. Verify caller's Supabase session JWT
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: supabaseAnonKey,
        Authorization: authHeader,
      },
    });
    if (!userRes.ok) {
      return res.status(401).json({ error: 'Invalid or expired session. Please sign in again.' });
    }

    const user = await userRes.json();
    const userId = String(user?.id || '').trim();
    const email = String(user?.email || '').trim().toLowerCase();
    if (!userId || !email) {
      return res.status(401).json({ error: 'Verified email required' });
    }

    // 2. Verify caller is allowlisted (RLS returns empty array for non-members)
    const allowRes = await fetch(
      `${supabaseUrl}/rest/v1/allowed_emails?email=eq.${encodeURIComponent(email)}&select=email&limit=1`,
      {
        headers: {
          apikey: supabaseAnonKey,
          Authorization: authHeader,
        },
      },
    );
    const allowRows = allowRes.ok ? await allowRes.json() : [];
    if (!Array.isArray(allowRows) || allowRows.length === 0) {
      return res.status(403).json({ error: 'Only approved family members can use AI auto-fill.' });
    }

    // 3. Per-user sliding-window rate limit (protects Gemini free/paid quota)
    const uMin = pruneAndCheckLimit(`ai:u:m:${userId}`, now, MINUTE_MS, MAX_PER_MINUTE);
    const uHr = pruneAndCheckLimit(`ai:u:h:${userId}`, now, HOUR_MS, MAX_PER_HOUR);
    if (!uMin.allowed || !uHr.allowed) {
      const retryAfter = Math.max(uMin.retryAfterSec, uHr.retryAfterSec, 1);
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({
        error: 'AI request limit reached. Please wait a minute before trying again.',
      });
    }

    // 4. Parse & strictly validate request payload
    let payload = {};
    if (typeof req.body === 'string') {
      if (req.body.length > MAX_TOTAL_BASE64_CHARS + MAX_PROMPT_CHARS + 65536) {
        return res.status(413).json({ error: 'Request payload is too large.' });
      }
      try {
        payload = JSON.parse(req.body || '{}');
      } catch {
        return res.status(400).json({ error: 'Invalid JSON request body.' });
      }
    } else if (req.body && typeof req.body === 'object') {
      payload = req.body;
    }

    const prompt = typeof payload.prompt === 'string' ? payload.prompt : '';
    if (!prompt.trim() || prompt.length > MAX_PROMPT_CHARS) {
      return res.status(400).json({ error: 'Invalid AI prompt.' });
    }

    const rawParts = Array.isArray(payload.inlineParts) ? payload.inlineParts : [];
    if (rawParts.length > MAX_INLINE_PARTS) {
      return res.status(400).json({ error: `At most ${MAX_INLINE_PARTS} attachments allowed per request.` });
    }

    let totalBase64Chars = 0;
    const safeInlineParts = [];
    for (const part of rawParts) {
      const mime = String(part?.inline_data?.mime_type || '').trim().toLowerCase();
      const data = String(part?.inline_data?.data || '').replace(/\s+/g, '');
      if (!data) continue;
      if (!ALLOWED_MIME_TYPES.has(mime)) {
        return res.status(400).json({ error: 'Unsupported attachment file type.' });
      }
      if (data.length > MAX_PART_BASE64_CHARS) {
        return res.status(413).json({ error: 'Attachment exceeds the 6 MB AI analysis limit.' });
      }
      totalBase64Chars += data.length;
      if (totalBase64Chars > MAX_TOTAL_BASE64_CHARS) {
        return res.status(413).json({ error: 'Combined attachments exceed the 12 MB limit.' });
      }
      if (!BASE64_PATTERN.test(data)) {
        return res.status(400).json({ error: 'Invalid attachment encoding.' });
      }
      safeInlineParts.push({
        inline_data: { mime_type: mime, data },
      });
    }

    const requestedModel =
      typeof payload.model === 'string' ? payload.model.trim() : '';
    const modelName = requestedModel && allowedModels.has(requestedModel)
      ? requestedModel
      : defaultModel;

    // 5. Call Google Gemini with automatic multi-key failover (429 / 503 / 5xx / network errors)
    const requestPayload = JSON.stringify({
      contents: [
        {
          parts: [{ text: prompt }, ...safeInlineParts],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    });

    let lastStatus = 502;
    let lastDetail = 'AI service unavailable.';
    let succeededText = null;

    for (let i = 0; i < geminiKeys.length; i++) {
      const apiKey = geminiKeys[i];
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        modelName,
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      try {
        const gemRes = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: requestPayload,
        });

        if (gemRes.ok) {
          const gemJson = await gemRes.json();
          const text = gemJson?.candidates?.[0]?.content?.parts?.[0]?.text;
          if (text) {
            succeededText = text;
            break;
          }
          lastStatus = 502;
          lastDetail = 'AI returned an empty response.';
        } else {
          const bodyText = await gemRes.text().catch(() => '');
          lastStatus = gemRes.status;
          lastDetail = parseGeminiErrorMessage(bodyText, gemRes.statusText);
          // Fail over to the next key on quota/high-demand/transient errors
          const retryable = gemRes.status === 429 || gemRes.status >= 500 || gemRes.status === 403;
          if (retryable && i < geminiKeys.length - 1) {
            console.warn(`[ai-extract] key #${i + 1} returned HTTP ${gemRes.status}; failing over to next key.`);
            continue;
          }
          break;
        }
      } catch (fetchErr) {
        lastStatus = 502;
        lastDetail = 'Network error reaching AI service.';
        if (i < geminiKeys.length - 1) {
          console.warn(`[ai-extract] key #${i + 1} failed (${fetchErr instanceof Error ? fetchErr.message : 'err'}); failing over.`);
          continue;
        }
      }
    }

    if (!succeededText) {
      const status = lastStatus === 429 ? 429 : 502;
      if (status === 429) res.setHeader('Retry-After', '60');
      return res.status(status).json({
        error: status === 429
          ? 'AI quota temporarily busy. Please try again shortly.'
          : `AI service error: ${lastDetail}`,
      });
    }

    return res.status(200).json({ text: succeededText });
  } catch (err) {
    console.error('[ai-extract] unexpected error:', err instanceof Error ? err.message : 'unknown');
    return res.status(500).json({
      error: 'Server AI request failed. Please try again.',
    });
  }
}
