// Bump this whenever the app shell changes, so phones pick up the new version.
const VERSION = 'v19';
const SHELL_CACHE = 'pg-manager-shell-' + VERSION;
const SHELL = [
  './', './index.html', './manifest.json',
  './icon-192.png', './icon-512.png', './icon-maskable-192.png', './icon-maskable-512.png',
  './apple-touch-icon.png'
];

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
      keys.filter((k) => k !== SHELL_CACHE).map((k) => caches.delete(k))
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

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Leave cross-origin requests (the sync database) to the network.
  if (url.origin !== self.location.origin) return;
  // The pay page tenants open must always be the latest version, never a
  // cached copy, so leave it (and its QR library) to the network.
  if (/\/(pay\.html|qrcode\.js|tenant\.html|tenant-manifest\.json)$/.test(url.pathname)) return;
  // The UPI pay page sent to tenants is its own page, not the app.
  const key = req.mode === 'navigate' && !url.pathname.endsWith('/pay.html') ? './index.html' : req;
  event.respondWith(staleWhileRevalidate(event, key));
});
