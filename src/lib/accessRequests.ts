import { supabase } from './supabase';
import type { AccessRequestRow } from './types';

const NOTIFY_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export function isMissingAccessRequestsError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; message?: unknown };
  const code = String(rec.code ?? '');
  const msg = String(rec.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    msg.includes('access_requests')
  );
}

export function buildWhatsAppRequestUrl(email: string, name?: string | null): string {
  const who = name?.trim() ? `${name.trim()} (${email.trim()})` : email.trim();
  const text = `Hi! I tried opening VaultMed with ${who}. Please approve my access in VaultMed Settings.`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function buildWhatsAppHelpUrl(topic?: string): string {
  const text = topic?.trim()
    ? `Hi, I need help with VaultMed: ${topic.trim()}`
    : 'Hi, I need help using VaultMed.';
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export async function fetchMyAccessRequest(email: string): Promise<{
  request: AccessRequestRow | null;
  supported: boolean;
}> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail) return { request: null, supported: true };

  const { data, error } = await supabase
    .from('access_requests')
    .select('*')
    .eq('email', cleanEmail)
    .maybeSingle();

  if (error) {
    if (isMissingAccessRequestsError(error)) {
      return { request: null, supported: false };
    }
    throw error;
  }

  return { request: (data as AccessRequestRow | null) ?? null, supported: true };
}

export async function submitAccessRequest(params: {
  email: string;
  userId: string;
  requesterName: string;
  note?: string;
  accessToken?: string | null;
}): Promise<AccessRequestRow> {
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanName = params.requesterName.trim().slice(0, 80) || null;
  const cleanNote = params.note?.trim().slice(0, 240) || null;

  const existing = await fetchMyAccessRequest(cleanEmail);
  if (!existing.supported) {
    throw new Error(
      'Access requests are not turned on yet. Please message the family admin on WhatsApp to add your email.',
    );
  }

  if (existing.request?.status === 'declined') {
    throw new Error(
      'Your request was not approved. Please speak to the family admin if you think this is a mistake.',
    );
  }

  let saved: AccessRequestRow;
  if (existing.request?.status === 'pending') {
    const { data, error } = await supabase
      .from('access_requests')
      .update({
        user_id: params.userId,
        requester_name: cleanName ?? existing.request.requester_name,
        note: cleanNote ?? existing.request.note,
      })
      .eq('email', cleanEmail)
      .select('*')
      .single();
    if (error) throw error;
    saved = data as AccessRequestRow;
  } else {
    const { data, error } = await supabase
      .from('access_requests')
      .insert({
        email: cleanEmail,
        user_id: params.userId,
        requester_name: cleanName,
        note: cleanNote,
        status: 'pending',
      })
      .select('*')
      .single();
    if (error) throw error;
    saved = data as AccessRequestRow;
  }

  // Optional zero-cost email ping via Netlify Function (respects 24h cooldown)
  const lastMs = saved.last_notified_at ? Date.parse(saved.last_notified_at) : 0;
  const canNotify = !lastMs || Date.now() - lastMs > NOTIFY_COOLDOWN_MS;
  if (canNotify && params.accessToken && typeof fetch === 'function') {
    try {
      const notifyRes = await fetch('/.netlify/functions/notify-access-request', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.accessToken}`,
        },
        body: JSON.stringify({
          requesterName: cleanName ?? '',
          note: cleanNote ?? '',
          appUrl: typeof window !== 'undefined' ? window.location.origin : '',
        }),
      });
      if (notifyRes.ok) {
        const body = (await notifyRes.json().catch(() => ({}))) as {
          emailSent?: boolean;
          pushSentCount?: number;
        };
        if (body.emailSent || (body.pushSentCount ?? 0) > 0) {
          const stamp = new Date().toISOString();
          await supabase
            .from('access_requests')
            .update({ last_notified_at: stamp })
            .eq('email', cleanEmail);
          saved = { ...saved, last_notified_at: stamp };
        }
      }
    } catch {
      // Never block request creation if optional email hook is unavailable
    }
  }

  return saved;
}

export async function fetchPendingAccessRequests(): Promise<{
  requests: AccessRequestRow[];
  supported: boolean;
}> {
  const { data, error } = await supabase
    .from('access_requests')
    .select('*')
    .eq('status', 'pending')
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingAccessRequestsError(error)) {
      return { requests: [], supported: false };
    }
    throw error;
  }

  return { requests: (data ?? []) as AccessRequestRow[], supported: true };
}

export async function approveAccessRequest(req: AccessRequestRow): Promise<void> {
  const { error: allowErr } = await supabase.from('allowed_emails').upsert(
    {
      email: req.email.toLowerCase(),
      label: req.requester_name?.trim() || null,
      role: 'member',
    },
    { onConflict: 'email' },
  );
  if (allowErr) throw allowErr;

  const { error: updErr } = await supabase
    .from('access_requests')
    .update({ status: 'approved' })
    .eq('email', req.email.toLowerCase());
  if (updErr) throw updErr;
}

export async function declineAccessRequest(email: string): Promise<void> {
  const { error } = await supabase
    .from('access_requests')
    .update({ status: 'declined' })
    .eq('email', email.toLowerCase());
  if (error) throw error;
}
