import { supabase } from './supabase';

const vapidPublicKey = ((import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) ?? '').trim();

export type PushSupportState = 'supported' | 'ios-needs-install' | 'unsupported' | 'unconfigured';

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function detectDeviceLabel(userAgent: string): string {
  const ua = userAgent || '';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/iPhone|iPod/i.test(ua)) return 'iPhone';
  if (/Android/i.test(ua)) return 'Android Phone';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'Mac';
  if (/Linux/i.test(ua)) return 'Linux PC';
  return 'This device';
}

export function isMissingPushTableError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; message?: unknown };
  const code = String(rec.code ?? '');
  const msg = String(rec.message ?? '').toLowerCase();
  return code === '42P01' || code === 'PGRST205' || msg.includes('admin_push_subscriptions');
}

export function isPushConfigured(): boolean {
  return vapidPublicKey.length >= 20;
}

export function getPushSupportState(): PushSupportState {
  if (!isPushConfigured()) return 'unconfigured';
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'unsupported';

  const ua = navigator.userAgent || '';
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isStandalone =
    (navigator as { standalone?: boolean }).standalone === true ||
    window.matchMedia?.('(display-mode: standalone)').matches === true;

  if (isIos && !isStandalone) return 'ios-needs-install';

  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) {
    return 'supported';
  }
  return 'unsupported';
}

export function getPushPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

async function getSwRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  const existing = await navigator.serviceWorker.getRegistration();
  if (!existing) return null;
  return navigator.serviceWorker.ready;
}

export async function getExistingPushSubscription(): Promise<PushSubscription | null> {
  try {
    const reg = await getSwRegistration();
    if (!reg) return null;
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function enableAdminPushNotifications(params: {
  userId: string;
  email: string;
}): Promise<{ endpoint: string }> {
  if (getPushSupportState() !== 'supported') {
    throw new Error('Notifications are not available on this device or browser.');
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    throw new Error(
      'Notifications are blocked. Allow notifications for VaultMed in your browser settings and try again.',
    );
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
  }

  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh;
  const authSecret = json.keys?.auth;
  if (!sub.endpoint || !p256dh || !authSecret) {
    throw new Error('Could not register this device for notifications. Please try again.');
  }

  const { error } = await supabase.from('admin_push_subscriptions').upsert(
    {
      user_id: params.userId,
      email: params.email.trim().toLowerCase(),
      endpoint: sub.endpoint,
      p256dh,
      auth_secret: authSecret,
      device_label: detectDeviceLabel(navigator.userAgent),
    },
    { onConflict: 'endpoint' },
  );

  if (error) {
    if (isMissingPushTableError(error)) {
      throw new Error(
        'Run supabase/migrations/0006_push_notifications.sql in Supabase SQL Editor first to save notification settings.',
      );
    }
    throw error;
  }

  return { endpoint: sub.endpoint };
}

export async function disableAdminPushNotifications(): Promise<void> {
  const sub = await getExistingPushSubscription();
  if (!sub) return;

  const { error } = await supabase
    .from('admin_push_subscriptions')
    .delete()
    .eq('endpoint', sub.endpoint);

  if (error && !isMissingPushTableError(error)) {
    throw error;
  }

  await sub.unsubscribe().catch(() => {});
}

export async function sendTestAdminPush(accessToken: string): Promise<{ pushSentCount: number }> {
  const res = await fetch('/.netlify/functions/notify-access-request', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ mode: 'test' }),
  });

  const body = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    error?: string;
    pushSentCount?: number;
  };

  if (!res.ok || body.ok === false || body.error) {
    throw new Error(body.error || 'Could not send test alert right now.');
  }

  return { pushSentCount: body.pushSentCount ?? 0 };
}
