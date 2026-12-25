/* ------------------------------------------------------------------
   Arved — service worker
   App shell is precached on install, so the calculator opens and works
   with no network at all. VERSION is a content hash of the precached
   files, maintained by scripts/bump-sw.js (`npm run build`); do not
   edit it by hand. Old caches are deleted on activate.
   ------------------------------------------------------------------ */

const VERSION = 'arved-7ad607e8e0c8';
const SHELL_CACHE = `${VERSION}-shell`;
const RUNTIME_CACHE = `${VERSION}-runtime`;

/* Everything the app needs to start offline. All paths are relative to
   sw.js, so the app works from a domain root or from a subfolder. */
const PRECACHE_URLS = [
  './',
  './index.html',
  './calc.js',
  './manifest.json',
  './css/app.css',
  './fonts/inter-latin.woff2',
  './fonts/inter-latin-ext.woff2',
  './fonts/inter-cyrillic.woff2',
  './fonts/inter-cyrillic-ext.woff2',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-192.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon-180.png',
];

const NAV_TIMEOUT_MS = 4000;

/* ---------- install ---------- */

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      /* Added one by one: addAll() throws away the whole batch if a single
         file is missing, which would leave the app without an offline shell. */
      await Promise.all(
        PRECACHE_URLS.map(async (url) => {
          try {
            await cache.add(new Request(url, { cache: 'reload' }));
          } catch (error) {
            console.warn('[sw] precache skipped:', url, error);
          }
        })
      );
      await self.skipWaiting();
    })()
  );
});

/* ---------- activate ---------- */

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

/* ---------- helpers ---------- */

function isFresh(response) {
  return Boolean(response) && response.status === 200 && response.type === 'basic';
}

function fetchWithTimeout(request, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    fetch(request).then(
      (response) => {
        clearTimeout(timer);
        resolve(response);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });
}

async function fromCache(request) {
  const direct = await caches.match(request, { ignoreSearch: true });
  if (direct) return direct;
  return caches.match('./index.html');
}

/* Navigation: fresh HTML when the network is quick, cached shell when not.
   The page itself never needs the network, so a timeout is not an error. */
async function handleNavigation(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  try {
    const response = await fetchWithTimeout(request, NAV_TIMEOUT_MS);
    if (isFresh(response)) cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await fromCache(request);
    if (cached) return cached;
    return new Response(
      '<!doctype html><meta charset="utf-8"><title>Offline</title><body style="font-family:sans-serif;padding:2rem">' +
        'Приложение ещё не сохранено для офлайна. Откройте его один раз с интернетом.</body>',
      { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

/* Static assets: answer from cache instantly, refresh in the background. */
async function handleStatic(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await caches.match(request, { ignoreSearch: true });

  const network = fetch(request)
    .then((response) => {
      if (isFresh(response)) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);

  if (cached) return cached;

  const response = await network;
  if (response) return response;

  if (request.destination === 'image') {
    return new Response(
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"></svg>',
      { headers: { 'Content-Type': 'image/svg+xml' } }
    );
  }
  return Response.error();
}

/* ---------- fetch ---------- */

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (/\.(?:css|js|mjs|json|webmanifest|woff2?|png|svg|ico|webp|jpg|jpeg)$/i.test(url.pathname)) {
    event.respondWith(handleStatic(request));
  }
});

/* ---------- messages ---------- */

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
