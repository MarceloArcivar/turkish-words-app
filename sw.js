// Bump CACHE_VERSION on every deploy that changes a cached file. That is
// what forces stale caches out — see CLAUDE.md non-negotiable 3.
const CACHE_VERSION = 'v20';
const CACHE_NAME = `vocab-${CACHE_VERSION}`;

// The only cross-origin files ever cached: exact pinned versions on esm.sh
// (docs/vendor.md). Each entry is the package path; esm.sh serves a stub at
// that path which imports a build file beneath it, and both are needed.
const PINNED_LIBRARY_PATHS = ['/dexie@4.4.7', '/@supabase/supabase-js@2.121.0'];

function isPinnedLibrary(url) {
  return url.hostname === 'esm.sh' && PINNED_LIBRARY_PATHS.some(path => url.pathname === path || url.pathname.startsWith(`${path}/`));
}

async function pinnedLibrary(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(CACHE_NAME);
    await cache.put(request, response.clone());
  }
  return response;
}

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
  './js/config.js',
  './js/supabase.js',
  './js/sync.js',
  './js/syncmerge.js',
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
  './js/ui/account.js',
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
  const url = new URL(request.url);

  // Supabase (auth, data) always goes straight to the network and is never
  // cached: a cached auth or data response would be wrong, and could hold
  // another moment's session. Not calling respondWith leaves it untouched.
  if (url.hostname === 'supabase.co' || url.hostname.endsWith('.supabase.co')) return;

  if (request.method !== 'GET') return;

  // Navigations always resolve to the cached app shell, so a deep link
  // still opens offline even though only index.html was ever cached.
  if (request.mode === 'navigate') {
    event.respondWith(caches.match('./index.html').then(cached => cached || fetch(request)));
    return;
  }

  if (url.origin === self.location.origin) {
    // App shell: cache-first, no network wait — matches the "no spinner"
    // rule in CLAUDE.md.
    event.respondWith(caches.match(request).then(cached => cached || fetch(request)));
    return;
  }

  // Pinned libraries: Dexie is a hard dependency loaded at runtime, so it has
  // to be cached or the app breaks offline after its first load. An exact
  // version never changes, so cache-first is safe and needs no network.
  if (isPinnedLibrary(url)) {
    event.respondWith(pinnedLibrary(request));
  }

  // Any other cross-origin request: left to the browser, never cached.
});
