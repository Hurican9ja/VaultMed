import * as webpush from 'web-push';

/**
 * Zero-cost ($0) Vercel Serverless Function to notify VaultMed admins when a
 * family member taps "Request Access":
 *  - Web Push (VAPID): instant PWA notification to opted-in admin devices
 *    (requires VITE_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, SUPABASE_SERVICE_ROLE_KEY).
 *  - Optional Email (Resend Free: 100 emails/day): sent when RESEND_API_KEY and
 *    ADMIN_NOTIFY_EMAIL are configured.
 *
 * Also supports `{ mode: "test" }` for verified admins to test alerts on their device.
 */
function escapeHtml(s) {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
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
    try {
      payload = JSON.parse(req.body || '{}');
    } catch {
      payload = {};
    }
  } else if (req.body && typeof req.body === 'object') {
    payload = req.body;
  }

  if (!pushConfigured && !emailConfigured && payload.mode !== 'test') {
    return res.status(200).json({ ok: true, skipped: true, pushSentCount: 0, emailSent: false });
  }

  const authHeader = req.headers?.authorization || req.headers?.Authorization || '';
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ') || !supabaseUrl || !supabaseAnonKey) {
    return res.status(401).json({ error: 'Missing authentication' });
  }

  try {
    // Verify the caller's token against Supabase Auth so spoofed alerts cannot be sent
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

    // Admin self-test notification path
    if (payload.mode === 'test') {
      if (!pushConfigured) {
        return res.status(200).json({
          ok: false,
          error: 'Push keys are not configured in hosting environment variables yet.',
        });
      }

      const adminCheckRes = await fetch(
        `${supabaseUrl}/rest/v1/allowed_emails?email=eq.${encodeURIComponent(verifiedEmail)}&role=eq.admin&select=email&limit=1`,
        {
          headers: {
            apikey: serviceRoleKey,
            Authorization: `Bearer ${serviceRoleKey}`,
          },
        },
      );
      const adminRows = adminCheckRes.ok ? await adminCheckRes.json() : [];
      if (!Array.isArray(adminRows) || adminRows.length === 0) {
        return res.status(403).json({ error: 'Admin access required' });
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
      const subRows = subRes.ok ? await subRes.json() : [];
      const pushSentCount = await sendPushToSubscriptions({
        rows: Array.isArray(subRows) ? subRows : [],
        notificationPayload: {
          title: 'VaultMed Alerts Active',
          body: 'You will get a notification here whenever a family member requests access.',
          url: '/settings',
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

    // Normal access-request notification path
    const requesterName = String(payload.requesterName || '').trim().slice(0, 80);
    const note = String(payload.note || '').trim().slice(0, 240);
    const appUrl = String(payload.appUrl || '').trim();
    const settingsLink = appUrl ? `${appUrl.replace(/\/$/, '')}/settings` : '';

    let pushSentCount = 0;
    if (pushConfigured) {
      try {
        // Confirm caller genuinely has a pending access request before notifying admins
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

        if (Array.isArray(pendingRows) && pendingRows.length > 0) {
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
        }
      } catch {
        // Never fail the entire request if push sending encounters an error
      }
    }

    let emailSent = false;
    if (emailConfigured) {
      try {
        const subject = `VaultMed: ${requesterName || verifiedEmail} asked for access`;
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
  } catch {
    return res.status(200).json({ ok: false, pushSentCount: 0, emailSent: false });
  }
}
