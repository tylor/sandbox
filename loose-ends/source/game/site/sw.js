// Keeps one whole version of the game, and serves only that. build-site.mjs fills in the two lines below.
const VERSION = '__VERSION__';
const FILES = __FILES__; // [path, sha-256, type]

const PREFIX = 'loose-ends:'; // the origin is shared: only caches with this name are ours
const CACHE = PREFIX + VERSION;
const url = (path) => new URL(path, self.registration.scope).href;
const WANTED = new Map(FILES.map((f) => [url(f[0]), f]));

/** One file, fetched past every cache and kept only if it is the one this version was built with. */
async function take(cache, [path, hash, type]) {
  const response = await fetch(`${url(path)}?v=${hash}`, { cache: 'reload' });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  const body = await response.arrayBuffer();
  const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', body))].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (sum !== hash) throw new Error(`${path}: not this version's`);
  await cache.put(url(path), new Response(body, { headers: { 'content-type': type } }));
}

self.addEventListener('install', (event) => event.waitUntil((async () => {
  const had = await caches.has(CACHE);
  const cache = await caches.open(CACHE);
  // all of it or none of it: a half-published site fails here and the old version carries on
  const failed = (await Promise.allSettled(FILES.map((f) => take(cache, f)))).find((r) => r.status === 'rejected');
  if (failed) {
    if (!had) await caches.delete(CACHE);
    throw failed.reason;
  }
})()));

self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith(PREFIX) && name !== CACHE) await caches.delete(name);
  await self.clients.claim();
})()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const at = new URL(request.url);
  let key = at.origin + at.pathname;
  if (key === self.registration.scope) key += 'index.html';
  const file = WANTED.get(key);
  if (!file) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const kept = await cache.match(key, { ignoreVary: true });
    if (kept) return kept;
    // the device has cleared it: fetch it again, and let the network have its way if the site has moved on
    try {
      await take(cache, file);
      return await cache.match(key, { ignoreVary: true });
    } catch {
      return fetch(request);
    }
  })());
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'skip') self.skipWaiting();
  if (event.data?.type === 'version') {
    event.waitUntil((async () => {
      const kept = await (await caches.open(CACHE)).keys();
      event.ports[0].postMessage({ version: VERSION, complete: kept.length >= FILES.length });
    })());
  }
});
