// Bump this whenever the app shell changes, so phones pick up the new version.
const VERSION = 'v2';
const SHELL_CACHE = 'pg-manager-shell-' + VERSION;
const LIB_CACHE = 'pg-manager-libs-v1'; // versioned Firebase SDK files (immutable URLs)
const SHELL = [
  './', './index.html', './manifest.json',
  './icon-192.png', './icon-512.png', './icon-maskable-192.png', './icon-maskable-512.png',
  './apple-touch-icon.png'
];
const FIREBASE_SDK_PREFIX = 'https://www.gstatic.com/firebasejs/';

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((k) => k !== SHELL_CACHE && k !== LIB_CACHE).map((k) => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

// Same-origin files: stale-while-revalidate. The app opens instantly from the
// cache (works with no internet), and when online the cache is refreshed in
// the background so the next launch gets the latest version.
function staleWhileRevalidate(event, cacheKey) {
  return caches.open(SHELL_CACHE).then((cache) =>
    cache.match(cacheKey, { ignoreSearch: true }).then((cached) => {
      const network = fetch(event.request).then((res) => {
        if (res && res.ok) cache.put(cacheKey, res.clone());
        return res;
      }).catch(() => cached);
      if (cached) {
        event.waitUntil(network.catch(() => {}));
        return cached;
      }
      return network.then((res) => res || caches.match('./index.html'));
    })
  );
}

// Firebase SDK files: cache-first. Their URLs include the version, so they
// never change. Caching them lets cloud sync start up even if the app is
// opened offline and the connection comes back later.
function cacheFirst(event) {
  return caches.open(LIB_CACHE).then((cache) =>
    cache.match(event.request).then((cached) => cached || fetch(event.request).then((res) => {
      if (res && res.ok) cache.put(event.request, res.clone());
      return res;
    }))
  );
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.href.startsWith(FIREBASE_SDK_PREFIX)) {
    event.respondWith(cacheFirst(event));
    return;
  }
  // Leave every other cross-origin request (Firestore API etc.) to the network.
  if (url.origin !== self.location.origin) return;
  const key = req.mode === 'navigate' ? './index.html' : req;
  event.respondWith(staleWhileRevalidate(event, key));
});
