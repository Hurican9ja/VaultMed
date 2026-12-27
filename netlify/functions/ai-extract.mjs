/**
 * Netlify Function equivalent of api/ai-extract.js so both Vercel and Netlify
 * expose /api/ai-extract with identical security checks.
 */
const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const MAX_INLINE_PARTS = 4;
const MAX_PROMPT_CHARS = 45000;

function jsonResponse(statusCode, payload) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  };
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
  return (msg || fallbackStatus || 'Gemini request failed').slice(0, 160);
}

export async function handler(event) {
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  const defaultModel = (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;

  if (event.httpMethod === 'GET') {
    return jsonResponse(200, {
      configured: Boolean(geminiKey),
      defaultModel,
    });
  }

  if (event.httpMethod !== 'POST') {
    return jsonResponse(405, { error: 'Method not allowed' });
  }

  if (!geminiKey) {
    return jsonResponse(503, {
      error: 'Server GEMINI_API_KEY is not configured yet. Add it in your hosting Environment Variables.',
    });
  }

  const rawSupabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const supabaseUrl = rawSupabaseUrl.replace(/\/$/, '');
  const supabaseAnonKey =
    process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';

  const authHeader = event.headers?.authorization || event.headers?.Authorization || '';
  if (
    typeof authHeader !== 'string' ||
    !authHeader.startsWith('Bearer ') ||
    !supabaseUrl ||
    !supabaseAnonKey
  ) {
    return jsonResponse(401, { error: 'Missing authentication' });
  }

  try {
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: supabaseAnonKey,
        Authorization: authHeader,
      },
    });
    if (!userRes.ok) {
      return jsonResponse(401, { error: 'Invalid or expired session. Please sign in again.' });
    }

    const user = await userRes.json();
    const email = String(user?.email || '').trim().toLowerCase();
    if (!email) {
      return jsonResponse(401, { error: 'Verified email required' });
    }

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
      return jsonResponse(403, { error: 'Only approved family members can use AI auto-fill.' });
    }

    let payload = {};
    try {
      payload = JSON.parse(event.body || '{}');
    } catch {
      return jsonResponse(400, { error: 'Invalid JSON request body.' });
    }

    const prompt = typeof payload.prompt === 'string' ? payload.prompt : '';
    if (!prompt.trim() || prompt.length > MAX_PROMPT_CHARS) {
      return jsonResponse(400, { error: 'Invalid AI prompt.' });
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
      return jsonResponse(gemRes.status, {
        error: `Gemini API error (${gemRes.status}): ${detail}`,
      });
    }

    const gemJson = await gemRes.json();
    const text = gemJson?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      return jsonResponse(502, { error: 'Gemini returned an empty response.' });
    }

    return jsonResponse(200, { text });
  } catch (err) {
    return jsonResponse(500, {
      error: err instanceof Error ? err.message : 'Server AI request failed.',
    });
  }
}
