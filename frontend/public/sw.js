/* SplitKharcha service worker: offline app shell + last-seen balances.
 *
 * Only read-only customer JSON on an explicit allowlist is cached, and only after a
 * successful network response. Auth flows, admin endpoints, receipts and every
 * non-GET request always go to the network. The data cache is wiped on logout
 * (CLEAR_DATA message from the page) so the next person on the device sees nothing.
 */
const SHELL_CACHE = 'sk-shell-v5';
const DATA_CACHE = 'sk-data-v1';
const SHELL_URLS = ['/', '/manifest.webmanifest', '/favicon.svg', '/icons/icon-192.png', '/icons/icon-512.png', '/theme-init.js'];

const API_PREFIX = '/api/v1';
const CACHEABLE_API = [
  /^\/auth\/me$/,
  /^\/dashboard$/,
  /^\/groups$/,
  /^\/groups\/[^/]+$/,
  /^\/groups\/[^/]+\/balances$/,
  /^\/groups\/[^/]+\/expenses$/,
  /^\/groups\/[^/]+\/expenses\/[^/]+$/,
  /^\/groups\/[^/]+\/settlements$/,
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL_CACHE && k !== DATA_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'CLEAR_DATA') event.waitUntil(caches.delete(DATA_CACHE));
});

/** Cache key without the `r` cache-busting parameter the UI adds after mutations. */
function dataKey(url) {
  const key = new URL(url.href);
  key.searchParams.delete('r');
  key.searchParams.sort();
  return key.href;
}

async function networkFirstData(request, url) {
  try {
    const response = await fetch(request);
    if (response.ok && (response.headers.get('content-type') || '').includes('application/json')) {
      let store = true;
      if (url.pathname === `${API_PREFIX}/auth/me`) {
        const body = await response.clone().json().catch(() => null);
        store = Boolean(body && body.user && body.user.role === 'CUSTOMER');
      }
      if (store) {
        const cache = await caches.open(DATA_CACHE);
        await cache.put(dataKey(url), response.clone());
      }
    } else if (response.status === 401) {
      // Session ended server-side: nothing cached may outlive it.
      await caches.delete(DATA_CACHE);
    }
    return response;
  } catch (err) {
    const cached = await caches.match(dataKey(url), { cacheName: DATA_CACHE });
    if (cached) return cached;
    throw err;
  }
}

async function networkFirstPage(request) {
  try {
    const response = await fetch(request);
    if (response.ok) {
      const cache = await caches.open(SHELL_CACHE);
      await cache.put('/', response.clone());
    }
    return response;
  } catch (err) {
    const cached = await caches.match('/', { cacheName: SHELL_CACHE });
    if (cached) return cached;
    throw err;
  }
}

async function cacheFirstAsset(request) {
  const cached = await caches.match(request, { cacheName: SHELL_CACHE });
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    const cache = await caches.open(SHELL_CACHE);
    await cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith(`${API_PREFIX}/`)) {
    const path = url.pathname.slice(API_PREFIX.length);
    if (CACHEABLE_API.some((re) => re.test(path))) event.respondWith(networkFirstData(request, url));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstPage(request));
    return;
  }

  // Vite emits content-hashed file names, so cached copies never go stale.
  if (url.pathname.startsWith('/assets/')) event.respondWith(cacheFirstAsset(request));
});
