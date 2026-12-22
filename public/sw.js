const CACHE_NAME = 'warungin-shell-v1.0.3';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './js/config.js',
  './js/app.js',
  './js/api.js',
  './js/format.js',
  './js/icons.js',
  './js/motion.js',
  './js/chart.js',
  './js/pwa.js',
  './js/views/auth.js',
  './js/views/onboarding.js',
  './js/views/dashboard.js',
  './js/views/dataBarang.js',
  './js/views/barangMasuk.js',
  './js/views/barangKeluar.js',
  './js/views/pantauStok.js',
  './js/views/keuangan.js',
  './js/views/riwayat.js',
  './js/views/laporan.js',
  './js/views/notifikasi.js',
  './js/views/pengaturan.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

// PENTING: Hanya cache aset app shell statis di dalam scope aplikasi.
// Seluruh request /api/* SELALU langsung ke server online (tidak ada transaksi offline).
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/api/')) return;
  if (!url.href.startsWith(self.registration.scope)) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});

// Web Push Notification handler
self.addEventListener('push', (event) => {
  let payload = {
    title: 'Warungin',
    body: 'Ada pemberitahuan baru dari warung Anda.',
    tag: 'warungin-notif',
    url: './#pantau-stok',
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    }
  } catch {
    if (event.data) {
      payload.body = event.data.text();
    }
  }

  const iconUrl = new URL('./icons/icon-192.png', self.registration.scope).href;
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: iconUrl,
      badge: iconUrl,
      tag: payload.tag || 'warungin-notif',
      renotify: false,
      data: { url: payload.url || './#pantau-stok' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = (event.notification.data && event.notification.data.url) || './#pantau-stok';
  const resolved = rawUrl.startsWith('#')
    ? new URL(`./${rawUrl}`, self.registration.scope).href
    : rawUrl.startsWith('/')
    ? new URL(`.${rawUrl}`, self.registration.scope).href
    : new URL(rawUrl, self.registration.scope).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
          client.navigate(resolved).catch(() => {});
          return client.focus();
        }
      }
      return self.clients.openWindow(resolved);
    })
  );
});
