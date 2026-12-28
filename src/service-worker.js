
import { build, files, version } from '$service-worker';

const CACHE = `daarulhikam-${version}`;

const ASSETS = [
  ...build,
  ...files
];

// INSTALL PWA
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ASSETS))
  );

  self.skipWaiting();
});

// ACTIVATE PWA
self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key.startsWith('daarulhikam-') &&
                key !== CACHE
            )
            .map((key) => caches.delete(key))
        )
      ),
      self.clients.claim()
    ])
  );
});

// FETCH CACHE
self.addEventListener('fetch', (event) => {
  const request = event.request;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request).catch(async () => {
      const cached = await caches.match(request);
      return cached || Response.error();
    })
  );
});

// MENERIMA PUSH NOTIFICATION
self.addEventListener('push', (event) => {
  let payload = {};

  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = {
      message: event.data?.text() || 'Ada informasi baru.'
    };
  }

  const title = payload.title || 'Market Santri';

  const options = {
    body: payload.message || payload.body || 'Ada pemberitahuan baru.',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: payload.tag || 'market-santri-notification',
    renotify: true,
    vibrate: [200, 100, 200],
    data: {
      url: payload.url || payload.section || '/'
    }
  };

  event.waitUntil(
    self.registration.showNotification(title, options)
  );
});

// KETIKA NOTIFIKASI DIKLIK
self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const target = new URL(
    event.notification.data?.url || '/',
    self.location.origin
  );

  // Hanya izinkan navigasi ke domain aplikasi sendiri.
  if (target.origin !== self.location.origin) {
    target.href = self.location.origin + '/';
  }

  event.waitUntil(
    self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    }).then(async (clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          await client.navigate(target.href);
          return client.focus();
        }
      }

      return self.clients.openWindow(target.href);
    })
  );
});
