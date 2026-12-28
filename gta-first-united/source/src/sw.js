// Keeps one whole version of the game on the device, and serves only that. Same idea as ../../loose-ends/sw.js. The build (vite.config.js) fills in the two lines below and writes this to the top folder.
const VERSION = '__VERSION__';
const FILES = __FILES__; // [path, sha-256]
const PREFIX = 'grand-gift-auto:', CACHE = PREFIX + VERSION; // the origin is shared: only caches with this name are ours
const url = path => new URL(path, self.registration.scope).href, WANTED = new Map(FILES.map(f => [url(f[0]), f]));
const sum = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(v => v.toString(16).padStart(2, '0')).join('');

// One file, kept only if it is the one this version was built with. An unchanged one is carried over from the last version (the building alone is 13 MB).
async function take(cache, [path, hash], older = []) {
  const key = url(path);
  for (const c of [cache, ...older]) { const r = await c.match(key, { ignoreVary: true }); if (r?.headers.get('x-sum') === hash) { if (c !== cache) await cache.put(key, r); return; } }
  for (const [u, how] of [[key, 'no-cache'], [`${key}?v=${hash}`, 'reload']]) {
    const r = await fetch(u, { cache: how }); if (!r.ok) continue; const body = await r.arrayBuffer(); if (await sum(body) !== hash) continue;
    return cache.put(key, new Response(body, { headers: { 'content-type': r.headers.get('content-type') || 'application/octet-stream', 'x-sum': hash } }));
  }
  throw new Error(path + ": not this version's");
}

// All of it or none of it: a half-published site fails here and the old version carries on. What did arrive is kept for the next try.
self.addEventListener('install', e => e.waitUntil((async () => {
  const older = await Promise.all((await caches.keys()).filter(n => n.startsWith(PREFIX) && n !== CACHE).map(n => caches.open(n))), cache = await caches.open(CACHE);
  const bad = (await Promise.allSettled(FILES.map(f => take(cache, f, older)))).find(r => r.status === 'rejected'); if (bad) throw bad.reason;
})()));
self.addEventListener('activate', e => e.waitUntil((async () => { for (const n of await caches.keys()) if (n.startsWith(PREFIX) && n !== CACHE) await caches.delete(n); await self.clients.claim(); })()));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return; const at = new URL(e.request.url); let key = at.origin + at.pathname; if (key === self.registration.scope) key += 'index.html';
  const file = WANTED.get(key); if (!file) return;
  e.respondWith((async () => { const cache = await caches.open(CACHE), get = () => cache.match(key, { ignoreVary: true }); return await get() || take(cache, file).then(get).catch(() => fetch(e.request)); })()); // cleared by the device: fetch it again
});
self.addEventListener('message', e => { if (e.data === 'skip') self.skipWaiting(); });
