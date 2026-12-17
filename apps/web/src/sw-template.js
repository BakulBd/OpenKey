/* OpenKey service worker. BUILD_ID and PRECACHE are filled in by Vite. */
const BUILD_ID = '__BUILD_ID__';
const PRECACHE = __PRECACHE__;
const SCOPE = new URL(self.registration.scope);
const PREFIX = `openkey-${encodeURIComponent(SCOPE.pathname)}-`;
const CACHE = PREFIX + BUILD_ID;

self.addEventListener('install', (event) => {
  const requests = PRECACHE.map(
    (file) => new self.Request(new URL(file, SCOPE), { cache: 'reload' }),
  );
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(requests)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                key !== CACHE &&
                (key.startsWith(PREFIX) ||
                  (SCOPE.pathname === '/' && /^openkey-[a-f0-9]{12}$/.test(key))),
            )
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') event.waitUntil(self.skipWaiting());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== SCOPE.origin || !url.pathname.startsWith(SCOPE.pathname)) return;
  const shell =
    req.mode === 'navigate' &&
    (url.pathname === SCOPE.pathname || url.pathname === SCOPE.pathname + 'index.html');
  // Serve the shell and its lazy chunks from the same release until the user accepts an update.
  // Unrelated requests go to the network and never grow the app cache.
  event.respondWith(
    caches
      .open(CACHE)
      .then(
        async (cache) =>
          (await cache.match(shell ? new URL('index.html', SCOPE) : req)) ?? fetch(req),
      ),
  );
});
