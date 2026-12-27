/**
 * Optional zero-dependency Netlify Function to email the VaultMed admin when a
 * family member taps "Request Access".
 *
 * Works completely free ($0):
 * - If RESEND_API_KEY is NOT set in Netlify env vars, this returns { ok: true, skipped: true }.
 * - If RESEND_API_KEY IS set (Resend Free tier: 100 emails/day, no card needed), it verifies
 *   the caller's Supabase access token and sends an email to ADMIN_NOTIFY_EMAIL.
 */
export async function handler(event) {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: JSON.stringify({ error: 'Method not allowed' }) };
  }

  const resendKey = process.env.RESEND_API_KEY;
  const adminEmail = process.env.ADMIN_NOTIFY_EMAIL;
  if (!resendKey || !adminEmail) {
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: true, skipped: true }),
    };
  }

  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseAnonKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  const fromEmail = process.env.RESEND_FROM_EMAIL || 'VaultMed <onboarding@resend.dev>';

  const authHeader = event.headers?.authorization || event.headers?.Authorization || '';
  if (!authHeader.startsWith('Bearer ') || !supabaseUrl || !supabaseAnonKey) {
    return {
      statusCode: 401,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ error: 'Missing authentication' }),
    };
  }

  try {
    // Verify the caller's token against Supabase Auth so spoofed emails cannot be sent
    const userRes = await fetch(`${supabaseUrl.replace(/\/$/, '')}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: supabaseAnonKey,
        Authorization: authHeader,
      },
    });
    if (!userRes.ok) {
      return {
        statusCode: 401,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: 'Invalid session' }),
      };
    }

    const verifiedUser = await userRes.json();
    const verifiedEmail = String(verifiedUser?.email || '').trim().toLowerCase();
    if (!verifiedEmail) {
      return {
        statusCode: 400,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ error: 'No verified email found' }),
      };
    }

    let payload = {};
    try {
      payload = JSON.parse(event.body || '{}');
    } catch {
      payload = {};
    }

    const requesterName = String(payload.requesterName || '').trim().slice(0, 80);
    const note = String(payload.note || '').trim().slice(0, 240);
    const appUrl = String(payload.appUrl || '').trim();
    const settingsLink = appUrl ? `${appUrl.replace(/\/$/, '')}/settings` : '';

    const escapeHtml = (s) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    const subject = `VaultMed: ${requesterName || verifiedEmail} asked for access`;
    const text = [
      `${requesterName ? `${requesterName} (${verifiedEmail})` : verifiedEmail} has asked to join your VaultMed family records.`,
      note ? `Note: ${note}` : null,
      settingsLink ? `Approve or decline in Settings: ${settingsLink}` : 'Open VaultMed Settings to approve or decline.',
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

    if (!mailRes.ok) {
      return {
        statusCode: 200,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ok: false, emailSent: false }),
      };
    }

    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: true, emailSent: true }),
    };
  } catch {
    return {
      statusCode: 200,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ok: false, emailSent: false }),
    };
  }
}
