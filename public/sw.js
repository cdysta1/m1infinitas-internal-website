// M1 hub PWA Service Worker
// Strategy:
// - Navigation / index.html: Network-first with cached shell fallback (ensures fresh deploys immediately)
// - Hashed /assets/*, /icons/*, /demo/avatars/*: Cache-first (trimmed to avoid unbounded growth)
// - Same-origin /media/* images (non-Range): Cache-first in dedicated bounded media cache
// - Cross-origin APIs (Appwrite) & Range video requests: Untouched (direct network)

const SHELL_CACHE = 'm1-hub-shell-v4';
const MEDIA_CACHE = 'm1-hub-media-v1';
const MAX_SHELL_ENTRIES = 80;
const MAX_MEDIA_ENTRIES = 120;

const scopeUrl = new URL(self.registration.scope);
const basePath = scopeUrl.pathname.endsWith('/') ? scopeUrl.pathname : `${scopeUrl.pathname}/`;

function scopedPath(rel) {
  return new URL(rel, scopeUrl).toString();
}

async function trimCache(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return;
    const excess = keys.slice(0, keys.length - maxEntries);
    await Promise.all(excess.map((key) => cache.delete(key)));
  } catch {
    // Ignore quota or transient cache errors.
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        cache.addAll([
          scopedPath('./'),
          scopedPath('./manifest.webmanifest?v=2'),
          scopedPath('./icons/icon-192.png?v=2'),
          scopedPath('./icons/apple-touch-icon.png?v=2'),
        ]),
      )
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  const validCaches = new Set([SHELL_CACHE, MEDIA_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => !validCaches.has(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.headers.has('range')) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  const pathname = url.pathname;
  if (pathname === `${basePath}sw.js` || pathname.startsWith('/v1/')) return;

  // 1. Navigation / HTML shell: Network-first so new deployments appear immediately
  if (request.mode === 'navigate' || pathname === basePath || pathname === `${basePath}index.html`) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const shellKey = scopedPath('./');
        try {
          const fresh = await fetch(request);
          if (fresh && fresh.ok && fresh.type === 'basic') {
            cache.put(shellKey, fresh.clone()).catch(() => undefined);
          }
          return fresh;
        } catch {
          const cached = (await cache.match(request)) || (await cache.match(shellKey));
          if (cached) return cached;
          return new Response('Offline — M1 hub 暂时无法连接网络', {
            status: 503,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          });
        }
      })(),
    );
    return;
  }

  // 2. Same-origin /media/* images: Cache-first (immutable Appwrite file IDs)
  if (pathname.startsWith('/media/')) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(MEDIA_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;
        const fresh = await fetch(request);
        const contentType = fresh.headers.get('content-type') || '';
        if (fresh.status === 200 && contentType.startsWith('image/')) {
          cache
            .put(request, fresh.clone())
            .then(() => trimCache(MEDIA_CACHE, MAX_MEDIA_ENTRIES))
            .catch(() => undefined);
        }
        return fresh;
      })(),
    );
    return;
  }

  // 3. Immutable Vite hashed assets & static icons/avatars: Cache-first
  if (
    pathname.startsWith(`${basePath}assets/`) ||
    pathname.startsWith(`${basePath}icons/`) ||
    pathname.startsWith(`${basePath}demo/avatars/`)
  ) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await cache.match(request);
        if (cached) return cached;
        const fresh = await fetch(request);
        const contentType = fresh.headers.get('content-type') || '';
        const isValidAssetType =
          (!pathname.endsWith('.js') || contentType.includes('javascript')) &&
          (!pathname.endsWith('.css') || contentType.includes('css'));
        if (fresh && fresh.ok && (fresh.type === 'basic' || fresh.type === 'cors') && isValidAssetType) {
          cache
            .put(request, fresh.clone())
            .then(() => trimCache(SHELL_CACHE, MAX_SHELL_ENTRIES))
            .catch(() => undefined);
        }
        return fresh;
      })(),
    );
    return;
  }

  // 4. Manifest & other same-origin static files: Stale-while-revalidate
  if (pathname === `${basePath}manifest.webmanifest`) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL_CACHE);
        const cached = await cache.match(request);
        const fetchPromise = fetch(request)
          .then((fresh) => {
            if (fresh && fresh.ok) {
              cache.put(request, fresh.clone()).catch(() => undefined);
            }
            return fresh;
          })
          .catch(() => cached || new Response('', { status: 503 }));
        return cached || fetchPromise;
      })(),
    );
  }
});

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let data = {
        title: 'M1 hub · 新消息提醒',
        body: '收件箱有新的项目投递，点击查看',
        url: './#/me?tab=inbox',
        tag: 'm1-inbox-notification',
        badge: 1,
      };
      if (event.data) {
        try {
          const parsed = event.data.json();
          if (parsed && typeof parsed === 'object') {
            data = {
              title: typeof parsed.title === 'string' && parsed.title ? parsed.title : data.title,
              body: typeof parsed.body === 'string' && parsed.body ? parsed.body : data.body,
              url: typeof parsed.url === 'string' && parsed.url ? parsed.url : data.url,
              tag: typeof parsed.tag === 'string' && parsed.tag ? parsed.tag : data.tag,
              badge: typeof parsed.badge === 'number' ? parsed.badge : data.badge,
            };
          }
        } catch {
          const text = event.data.text();
          if (text) data.body = text;
        }
      }

      if (typeof self.navigator !== 'undefined' && 'setAppBadge' in self.navigator && data.badge > 0) {
        try {
          await self.navigator.setAppBadge(data.badge);
        } catch {
          // Ignore badge errors on unsupported platforms.
        }
      }

      await self.registration.showNotification(data.title, {
        body: data.body,
        icon: scopedPath('./icons/icon-192.png?v=2'),
        badge: scopedPath('./icons/icon-192.png?v=2'),
        tag: data.tag,
        renotify: true,
        data: { url: data.url },
      });
    })(),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = event.notification?.data?.url || './#/me?tab=inbox';
  const targetUrl = new URL(rawUrl, scopeUrl).toString();

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of windowClients) {
        if (client.url.startsWith(scopeUrl.origin)) {
          if ('navigate' in client) {
            try {
              await client.navigate(targetUrl);
            } catch {
              // Ignore if browser blocks navigate on existing window.
            }
          }
          if ('focus' in client) return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })(),
  );
});
