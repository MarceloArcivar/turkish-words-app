// Bump CACHE_VERSION on every deploy that changes a cached file. That is
// what forces stale caches out — see CLAUDE.md non-negotiable 3.
const CACHE_VERSION = 'v17';
const CACHE_NAME = `vocab-${CACHE_VERSION}`;

const APP_SHELL = [
  './index.html',
  './manifest.json',
  './css/tokens.css',
  './css/app.css',
  './fonts/outfit-latin.woff2',
  './fonts/outfit-latin-ext.woff2',
  './fonts/inter-latin.woff2',
  './fonts/inter-latin-ext.woff2',
  './js/app.js',
  './js/motion.js',
  './js/db.js',
  './js/scheduler.js',
  './js/matcher.js',
  './js/wordstats.js',
  './js/backup.js',
  './js/listparser.js',
  './js/ui/format.js',
  './js/ui/icons.js',
  './js/ui/nav.js',
  './js/ui/pattern.js',
  './js/ui/today.js',
  './js/ui/words.js',
  './js/ui/paste.js',
  './js/ui/review.js',
  './js/ui/stats.js',
  './js/ui/sheet.js',
  './js/ui/addsheet.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      // {cache: 'reload'} bypasses the browser's HTTP cache — plain
      // cache.addAll() can silently reuse an HTTP-cached copy of a file
      // even on a brand-new CACHE_VERSION, which is exactly the "stale
      // cache" failure CLAUDE.md warns about.
      .then(cache => Promise.all(APP_SHELL.map(url => fetch(url, { cache: 'reload' }).then(res => cache.put(url, res)))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches
      .keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith('vocab-') && key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;

  // Navigations always resolve to the cached app shell, so a deep link
  // still opens offline even though only index.html was ever cached.
  if (request.mode === 'navigate') {
    event.respondWith(caches.match('./index.html').then(cached => cached || fetch(request)));
    return;
  }

  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    // App shell: cache-first, no network wait — matches the "no spinner"
    // rule in CLAUDE.md.
    event.respondWith(caches.match(request).then(cached => cached || fetch(request)));
    return;
  }

  // Cross-origin CDN assets (Dexie from esm.sh). Phase 1's offline
  // requirement doesn't stop at same-origin files — Dexie is a hard
  // dependency loaded at runtime, so it has to be cached too or the app breaks offline after its first load. Network
  // first to pick up updates when online, falling back to cache offline.
  event.respondWith(
    fetch(request)
      .then(response => {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        return response;
      })
      .catch(() => caches.match(request))
  );
});
