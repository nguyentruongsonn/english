/*
 * Service Worker cho ứng dụng Học Từ Vựng Tiếng Anh Offline (PWA)
 * Chiến lược: Network-First cho tài nguyên cục bộ để người dùng luôn nhận bản cập nhật mới nhất khi có mạng,
 * tự động fallback về CacheStorage khi offline hoàn toàn.
 */

const CACHE_NAME = 'english-pwa-cache-v43';

const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './css/tailwind.min.css',
  './css/style.css',
  './manifest.webmanifest',
  './data/topics.json',
  './data/vocabularies.json',
  './data/word-details.json',
  './js/app.js',
  './js/srs.js',
  './js/storage.js',
  './js/cache.js',
  './js/api-vocab.js',
  './js/word-enrichment.js',
  './js/audio.js',
  './js/notifications.js',
  './js/quiz-engine.js',
  './icons/favicon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(
        ASSETS_TO_CACHE.map((url) =>
          fetch(url, { cache: 'no-store' })
            .then((res) => (res && res.ok ? cache.put(url, res) : null))
            .catch(() => null)
        )
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((oldKey) => caches.delete(oldKey))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (!request.url.startsWith('http')) return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Network-First: Ưu tiên tải bản mới từ server/localhost, lỗi mạng mới lấy từ cache offline
  event.respondWith(
    fetch(request, { cache: 'no-cache' })
      .then((networkResponse) => {
        if (networkResponse && networkResponse.ok) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => {
            cache.put(request, responseClone);
          });
        }
        return networkResponse;
      })
      .catch(() => caches.match(request, { ignoreSearch: true })
        .then((cached) => cached || (request.mode === 'navigate' ? caches.match('./index.html') : undefined))
      )
  );
});
