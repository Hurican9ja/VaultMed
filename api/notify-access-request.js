import * as webpush from 'web-push';

/**
 * Zero-cost ($0) Vercel Serverless Function to notify VaultMed admins when a
 * family member taps "Request Access":
 *  - Web Push (VAPID): instant PWA notification to opted-in admin devices.
 *  - Optional Email (Resend Free: 100 emails/day).
 *
 * Security controls:
 *  - Strict CORS origin allowlist (ALLOWED_ORIGINS env var + same-origin Host).
 *  - Verifies caller's Bearer JWT against Supabase Auth.
 *  - Per-user & per-IP rate limiting (sliding window).
 *  - Validates appUrl against allowed origins to prevent phishing links.
 *  - Strips CR/LF from email subjects and HTML-escapes all interpolated text.
 *  - Never leaks raw backend errors or environment variable names.
 */
const WINDOW_MS = 15 * 60 * 1000;
const MAX_PER_WINDOW_USER = 5;
const MAX_PER_WINDOW_IP = 15;
const rateBuckets = new Map();

function checkRateLimit(key, now, limit) {
  let list = rateBuckets.get(key);
  if (!list) {
    list = [];
    rateBuckets.set(key, list);
  }
  const cutoff = now - WINDOW_MS;
  while (list.length > 0 && list[0] <= cutoff) list.shift();
  if (list.length >= limit) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((list[0] + WINDOW_MS - now) / 1000)) };
  }
  list.push(now);
  if (rateBuckets.size > 3000) {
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

function getAllowedOrigins(req) {
  const allowed = new Set(
    (process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim().replace(/\/$/, '').toLowerCase())
      .filter(Boolean),
  );
  const host = String(req.headers?.['x-forwarded-host'] || req.headers?.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (host) {
    allowed.add(`https://${host}`);
    if (host.startsWith('localhost') || host.startsWith('127.0.0.1')) {
      allowed.add(`http://${host}`);
    }
  }
  return allowed;
}

function applyStrictCors(req, res) {
  res.setHeader('Vary', 'Origin');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const origin = req.headers?.origin || req.headers?.Origin;
  if (!origin || typeof origin !== 'string') return true;

  let originUrl;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }

  const allowed = getAllowedOrigins(req);
  if (!allowed.has(originUrl.origin.toLowerCase())) return false;

  res.setHeader('Access-Control-Allow-Origin', originUrl.origin);
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Max-Age', '600');
  return true;
}

function sanitizeSafeAppUrl(req, rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return '';
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    const allowed = getAllowedOrigins(req);
    if (!allowed.has(parsed.origin.toLowerCase())) return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripHeaderControls(s) {
  return String(s || '').replace(/[\r\n]+/g, ' ').trim();
}

async function deleteDeadSubscription(supabaseUrl, serviceRoleKey, endpoint) {
  try {
    await fetch(
      `${supabaseUrl}/rest/v1/admin_push_subscriptions?endpoint=eq.${encodeURIComponent(endpoint)}`,
      {
        method: 'DELETE',
        headers: {
          apikey: serviceRoleKey,
          Authorization: `Bearer ${serviceRoleKey}`,
        },
      },
    );
  } catch {
    // best-effort cleanup only
  }
}

async function sendPushToSubscriptions({
  rows,
  notificationPayload,
  vapidSubject,
  vapidPublicKey,
  vapidPrivateKey,
  supabaseUrl,
  serviceRoleKey,
}) {
  if (!rows.length) return 0;
  webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

  const body = JSON.stringify(notificationPayload);
  const results = await Promise.allSettled(
    rows.map((row) =>
      webpush.sendNotification(
        {
          endpoint: row.endpoint,
          keys: { p256dh: row.p256dh, auth: row.auth_secret },
        },
        body,
      ),
    ),
  );

  let pushSentCount = 0;
  const cleanupPromises = [];
  results.forEach((result, idx) => {
    if (result.status === 'fulfilled') {
      pushSentCount += 1;
      return;
    }
    const statusCode = result.reason?.statusCode;
    const endpoint = rows[idx]?.endpoint;
    if ((statusCode === 404 || statusCode === 410) && endpoint) {
      cleanupPromises.push(deleteDeadSubscription(supabaseUrl, serviceRoleKey, endpoint));
    }
  });

  if (cleanupPromises.length > 0) {
    await Promise.allSettled(cleanupPromises);
  }

  return pushSentCount;
}

export default async function handler(req, res) {
  if (!applyStrictCors(req, res)) {
    return res.status(403).json({ error: 'Origin not allowed.' });
  }
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const now = Date.now();
  const ip = getClientIp(req);
  const ipLimit = checkRateLimit(`notify:ip:${ip}`, now, MAX_PER_WINDOW_IP);
  if (!ipLimit.allowed) {
    res.setHeader('Retry-After', String(ipLimit.retryAfterSec));
    return res.status(429).json({ error: 'Too many notification requests. Try again later.' });
  }

  const rawSupabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseUrl = rawSupabaseUrl ? rawSupabaseUrl.replace(/\/$/, '') : '';
  const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  const vapidPublicKey = process.env.VITE_VAPID_PUBLIC_KEY || process.env.VAPID_PUBLIC_KEY;
  const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY;
  const vapidSubject = process.env.VAPID_SUBJECT || 'mailto:admin@vaultmed.app';

  const resendKey = process.env.RESEND_API_KEY;
  const adminEmail = process.env.ADMIN_NOTIFY_EMAIL;
  const fromEmail = process.env.RESEND_FROM_EMAIL || 'VaultMed <onboarding@resend.dev>';

  const pushConfigured = Boolean(vapidPublicKey && vapidPrivateKey && serviceRoleKey);
  const emailConfigured = Boolean(resendKey && adminEmail);

  let payload = {};
  if (typeof req.body === 'string') {
    if (req.body.length > 16384) {
      return res.status(413).json({ error: 'Request payload too large.' });
    }
    try {
      payload = JSON.parse(req.body || '{}');
    } catch {
      return res.status(400).json({ error: 'Invalid JSON request body.' });
    }
  } else if (req.body && typeof req.body === 'object') {
    payload = req.body;
  }

  if (!pushConfigured && !emailConfigured && payload.mode !== 'test') {
    return res.status(200).json({ ok: true, skipped: true, pushSentCount: 0, emailSent: false });
  }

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
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: supabaseAnonKey,
        Authorization: authHeader,
      },
    });
    if (!userRes.ok) {
      return res.status(401).json({ error: 'Invalid session' });
    }

    const verifiedUser = await userRes.json();
    const verifiedUserId = String(verifiedUser?.id || '').trim();
    const verifiedEmail = String(verifiedUser?.email || '').trim().toLowerCase();
    if (!verifiedUserId || !verifiedEmail) {
      return res.status(400).json({ error: 'No verified email found' });
    }

    const uLimit = checkRateLimit(`notify:u:${verifiedUserId}`, now, MAX_PER_WINDOW_USER);
    if (!uLimit.allowed) {
      res.setHeader('Retry-After', String(uLimit.retryAfterSec));
      return res.status(429).json({ error: 'Please wait before sending another alert.' });
    }

    // Self-test notification path (tests ONLY the signed-in caller's own subscribed device(s))
    if (payload.mode === 'test') {
      if (!pushConfigured) {
        return res.status(200).json({
          ok: false,
          error: 'Push notifications are not configured on the server yet.',
        });
      }

      const subRes = await fetch(
        `${supabaseUrl}/rest/v1/admin_push_subscriptions?user_id=eq.${encodeURIComponent(verifiedUserId)}&select=endpoint,p256dh,auth_secret`,
        {
          headers: {
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
          },
        },
      );
      if (!subRes.ok) {
        console.error('[notify-access-request] failed to read subscriptions:', subRes.status);
        return res.status(500).json({
          ok: false,
          error: 'Could not read notification subscriptions right now.',
        });
      }

      const subRows = await subRes.json();
      const pushSentCount = await sendPushToSubscriptions({
        rows: Array.isArray(subRows) ? subRows : [],
        notificationPayload: {
          title: 'VaultMed Alerts Active',
          body: 'Test notification received! Your device alerts are working properly.',
          url: '/settings?section=family',
          tag: 'vaultmed-test',
        },
        vapidSubject,
        vapidPublicKey,
        vapidPrivateKey,
        supabaseUrl,
        serviceRoleKey,
      });

      return res.status(200).json({ ok: true, pushSentCount });
    }

    // Confirm caller genuinely has a pending access request before notifying admins (email or push!)
    let hasPendingRequest = false;
    if (serviceRoleKey) {
      const pendingRes = await fetch(
        `${supabaseUrl}/rest/v1/access_requests?email=eq.${encodeURIComponent(verifiedEmail)}&status=eq.pending&select=email&limit=1`,
        {
          headers: {
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
          },
        },
      );
      const pendingRows = pendingRes.ok ? await pendingRes.json() : [];
      hasPendingRequest = Array.isArray(pendingRows) && pendingRows.length > 0;
    }

    if (!hasPendingRequest) {
      return res.status(403).json({ error: 'No pending access request found for this account.' });
    }

    const requesterName = stripHeaderControls(String(payload.requesterName || '').slice(0, 80));
    const note = String(payload.note || '').trim().slice(0, 240);
    const safeOrigin = sanitizeSafeAppUrl(req, payload.appUrl);
    const settingsLink = safeOrigin ? `${safeOrigin}/settings` : '';

    let pushSentCount = 0;
    if (pushConfigured) {
      try {
        const allSubsRes = await fetch(
          `${supabaseUrl}/rest/v1/admin_push_subscriptions?select=endpoint,p256dh,auth_secret`,
          {
            headers: {
              apikey: serviceRoleKey,
              Authorization: `Bearer ${serviceRoleKey}`,
            },
          },
        );
        const allSubs = allSubsRes.ok ? await allSubsRes.json() : [];

        pushSentCount = await sendPushToSubscriptions({
          rows: Array.isArray(allSubs) ? allSubs : [],
          notificationPayload: {
            title: 'VaultMed: Access Request',
            body: `${requesterName || verifiedEmail} asked to join your family vault. Tap to review.`,
            url: '/settings',
            tag: `vaultmed-access-${verifiedEmail}`,
          },
          vapidSubject,
          vapidPublicKey,
          vapidPrivateKey,
          supabaseUrl,
          serviceRoleKey,
        });
      } catch (err) {
        console.error('[notify-access-request] push error:', err instanceof Error ? err.message : 'unknown');
      }
    }

    let emailSent = false;
    if (emailConfigured) {
      try {
        const subject = stripHeaderControls(`VaultMed: ${requesterName || verifiedEmail} asked for access`).slice(0, 120);
        const text = [
          `${requesterName ? `${requesterName} (${verifiedEmail})` : verifiedEmail} has asked to join your VaultMed family records.`,
          note ? `Note: ${note}` : null,
          settingsLink
            ? `Approve or decline in Settings: ${settingsLink}`
            : 'Open VaultMed Settings to approve or decline.',
        ]
          .filter(Boolean)
          .join('\n\n');

        const html = `
          <div style="font-family:system-ui,-apple-system,sans-serif;line-height:1.5;color:#111827">
            <h2 style="margin:0 0 8px">New VaultMed Access Request</h2>
            <p style="margin:0 0 12px"><strong>${escapeHtml(requesterName || 'Family member')}</strong> (${escapeHtml(verifiedEmail)}) asked to join your family health records.</p>
            ${note ? `<p style="margin:0 0 12px;padding:10px;border-radius:8px;background:#f3f4f6"><em>${escapeHtml(note)}</em></p>` : ''}
            ${
              settingsLink
                ? `<p style="margin:16px 0"><a href="${escapeHtml(settingsLink)}" style="display:inline-block;padding:10px 18px;border-radius:10px;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600">Open Settings to Approve</a></p>`
                : '<p>Open VaultMed Settings to approve or decline this request.</p>'
            }
          </div>
        `;

        const mailRes = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${resendKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            from: fromEmail,
            to: [adminEmail],
            subject,
            text,
            html,
          }),
        });

        emailSent = mailRes.ok;
      } catch {
        emailSent = false;
      }
    }

    return res.status(200).json({ ok: true, pushSentCount, emailSent });
  } catch (err) {
    console.error('[notify-access-request] unexpected error:', err instanceof Error ? err.message : 'unknown');
    return res.status(500).json({ ok: false, pushSentCount: 0, emailSent: false });
  }
}
