/**
 * Zero-cost ($0) Vercel Serverless Function that proxies Google Gemini requests
 * strictly for signed-in, allowlisted VaultMed family members.
 *
 * Security:
 *  - GEMINI_API_KEY lives ONLY on the server (never bundled into frontend JS).
 *  - Verifies the caller's Supabase Bearer JWT via /auth/v1/user.
 *  - Verifies the caller exists in public.allowed_emails via RLS using their own JWT.
 *  - GET returns only { configured: boolean, defaultModel: string } (never the key).
 */
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const MAX_INLINE_PARTS = 4;
const MAX_PROMPT_CHARS = 45000;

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
  return (msg || fallbackStatus || 'Gemini request failed').slice(0, 160);
}

export default async function handler(req, res) {
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const defaultModel = (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;

  if (req.method === 'GET') {
    return res.status(200).json({
      configured: Boolean(geminiKey),
      defaultModel,
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  if (!geminiKey) {
    return res.status(503).json({
      error: 'Server GEMINI_API_KEY is not configured yet. Add it in Vercel Environment Variables.',
    });
  }

  const rawSupabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const supabaseUrl = rawSupabaseUrl.replace(/\/$/, '');
  const supabaseAnonKey =
    process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';

  const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
  if (
    typeof authHeader !== 'string' ||
    !authHeader.startsWith('Bearer ') ||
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
    const email = String(user?.email || '').trim().toLowerCase();
    if (!email) {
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

    // 3. Parse & validate request payload
    let payload = {};
    if (typeof req.body === 'string') {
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

    const rawParts = Array.isArray(payload.inlineParts) ? payload.inlineParts.slice(0, MAX_INLINE_PARTS) : [];
    const safeInlineParts = [];
    for (const part of rawParts) {
      const mime = String(part?.inline_data?.mime_type || '').trim();
      const data = String(part?.inline_data?.data || '');
      if (!data) continue;
      if (!mime.startsWith('image/') && mime !== 'application/pdf') continue;
      safeInlineParts.push({
        inline_data: { mime_type: mime, data },
      });
    }

    const requestedModel =
      typeof payload.model === 'string' && payload.model.trim()
        ? payload.model.trim().replace(/[^a-zA-Z0-9._-]/g, '')
        : defaultModel;
    const modelName = requestedModel || defaultModel;

    // 4. Call Google Gemini with server-side key
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelName,
    )}:generateContent?key=${encodeURIComponent(geminiKey)}`;

    const gemRes = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [{ text: prompt }, ...safeInlineParts],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!gemRes.ok) {
      const bodyText = await gemRes.text().catch(() => '');
      const detail = parseGeminiErrorMessage(bodyText, gemRes.statusText);
      return res.status(gemRes.status).json({
        error: `Gemini API error (${gemRes.status}): ${detail}`,
      });
    }

    const gemJson = await gemRes.json();
    const text = gemJson?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      return res.status(502).json({ error: 'Gemini returned an empty response.' });
    }

    return res.status(200).json({ text });
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Server AI request failed.',
    });
  }
}
