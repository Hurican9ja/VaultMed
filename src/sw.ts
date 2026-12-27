/// <reference lib="webworker" />
import { set } from 'idb-keyval';
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { createHandlerBoundToURL } from 'workbox-precaching';
import { CacheFirst, StaleWhileRevalidate } from 'workbox-strategies';

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};

const SHARE_INBOX_KEY = 'medvault-share-inbox';

self.addEventListener('install', () => {
  void self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// Handle Web Push alerts (admin access requests only)
self.addEventListener('push', (event) => {
  let title = 'VaultMed: Access Request';
  let body = 'A family member asked to join VaultMed. Tap to review.';
  let url = '/settings';
  let tag = 'vaultmed-access-request';

  if (event.data) {
    try {
      const parsed = event.data.json() as {
        title?: unknown;
        body?: unknown;
        url?: unknown;
        tag?: unknown;
      };
      if (typeof parsed.title === 'string' && parsed.title.trim()) {
        title = parsed.title.trim();
      }
      if (typeof parsed.body === 'string' && parsed.body.trim()) {
        body = parsed.body.trim();
      }
      if (typeof parsed.url === 'string' && parsed.url.startsWith('/')) {
        url = parsed.url;
      }
      if (typeof parsed.tag === 'string' && parsed.tag.trim()) {
        tag = parsed.tag.trim();
      }
    } catch {
      const text = event.data.text();
      if (text.trim()) body = text.trim();
    }
  }

  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      tag,
      data: { url },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = (event.notification.data as { url?: unknown } | undefined)?.url;
  const targetPath = typeof rawUrl === 'string' && rawUrl.startsWith('/') ? rawUrl : '/settings';
  const targetUrl = new URL(targetPath, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      const matching = windowClients.find((client) =>
        client.url.startsWith(self.location.origin),
      );
      if (matching) {
        await matching.focus();
        if ('navigate' in matching) {
          await matching.navigate(targetUrl).catch(() => {});
        }
        return;
      }
      await self.clients.openWindow(targetUrl);
    })(),
  );
});

// Handle Android Web Share Target POST before navigation/precache routes
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === 'POST' && url.pathname === '/share-target') {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const title = String(formData.get('title') ?? '');
          const text = String(formData.get('text') ?? '');
          const rawFiles = formData.getAll('files');
          const files: Array<{ name: string; type: string; lastModified: number; data: ArrayBuffer }> = [];

          for (const entry of rawFiles) {
            if (entry instanceof File && entry.size > 0) {
              const data = await entry.arrayBuffer();
              files.push({
                name: entry.name || 'shared-file',
                type: entry.type || 'application/octet-stream',
                lastModified: entry.lastModified || Date.now(),
                data,
              });
            }
          }

          await set(SHARE_INBOX_KEY, {
            title,
            text,
            files,
            receivedAt: Date.now(),
          });
        } catch {
          // Even if staging fails, redirect user into /upload cleanly
        }
        return Response.redirect('/upload?from=share', 303);
      })(),
    );
  }
});

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// Cache Google Fonts stylesheets & font files so chosen fonts work offline in hospitals
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new StaleWhileRevalidate({
    cacheName: 'vaultmed-gfonts-css',
  }),
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'vaultmed-gfonts-webfonts',
  }),
);

// SPA fallback for GET navigation requests (skip Supabase / API / share-target / Netlify Functions)
const navigationHandler = createHandlerBoundToURL('/index.html');
registerRoute(
  new NavigationRoute(navigationHandler, {
    denylist: [/^\/share-target/, /^\/api\//, /^\/\.netlify\//],
  }),
);
