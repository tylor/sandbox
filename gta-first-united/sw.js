// Keeps one whole version of the game on the device, and serves only that. Same idea as ../../loose-ends/sw.js. The build (vite.config.js) fills in the two lines below and writes this to the top folder.
const VERSION = '988f67d7c4';
const FILES = [["index.html","d011796771269e3e648dfbfc7d78a916c768207f5548754a771f883054486f64"],["assets/DavisSans-Bold.otf","0be577bc4704cf171c7055a08ca6091e8c2e49d3bf72e6fb514e26dce7a8fe40"],["assets/DavisSans-Medium.otf","e4e6a0674917a40e80af602c6006497258c1c346a73d10937bdf159953af100e"],["assets/Yellowtail-Regular.ttf","3e06841b13000975f3cc38aa84e326e601a4378a4c52d50b5e9fee3598c5d236"],["assets/building.bin","80c9f97fce20254939b4782420be6b8089b5e3cba275dc27386c09172df7a6fd"],["assets/building.json","504c25624cfd712fb4c26c5e53a448377ceafb3e2e9bdf5eea281b057bf7b81e"],["assets/firstu-logo.svg","03858ab65ef94bed218fc1951de64e5026b3cbe1b93a2c92ef002795e1348b18"],["assets/grid1.png","3a1916b85ae118e6edea5023fd9af67b1ed58d4904167174c4e7289098cfe147"],["assets/grid2.png","985bbb5ed799aa55bd882ee36588ee7e12c348b5b90316d654d9688e578609b9"],["assets/grid3.png","63ec417f6108048dbd2da44ee6c1c1f77b6780cdff6d8b05059abb510cd546c3"],["assets/grid4.png","5cc2e901e4ef7a6869b6556a8455f4b30435ccb71a0e55b8b895bd360b22d54a"],["assets/grid6.png","bd10247109c3f996645e2acb728cc72ecf2e3fec092d4ad7ed6103e85fe9e535"],["assets/home.bin","25185be721cd13a2b0ab5dd912452a48b1b7f5cafb2c06a830ce900a973c5220"],["assets/home.json","4109b37e419a9b29749bf4887f427e6ab49db19874325707f30f0948636b61e6"],["assets/icons/apple-touch-icon.png","0d131ef0c61a7af788b9952fcfd751f51f121cdb96ddf48f8f6c234a3888bf44"],["assets/icons/icon-192.png","7a8aef50aa89480e15afb52522e08c4a2ff12ad412fa16248b3fb7a88b8c5727"],["assets/icons/icon-512.png","6227fffe9cca9d1306d38523871d25c3b9d807ff22419ca5732cbe62452d5bb2"],["assets/icons/icon-maskable-512.png","f765d0351fe3520ef83cdd27b5a30d3d3e60deba80f3e26cc7444b209c4d83da"],["assets/index-m2VSMXUo.css","bb5cb98ad825a635231732d7d4d94c82c3df82902135a03803bd114668183357"],["assets/index-uMjeBozH.js","aed4007a9614103dcbb012d1b12753aa894e240799dad60052386d741a10b1b5"],["assets/manifest.webmanifest","595df2c480f5864e9e373bc21085a98e77d01a77e558159e3b944dfb963a8767"],["assets/post0.png","a7fd1475a38dad9ef82730a5d34265d6d6228221ab3cc8ca1353a81b9fd312be"],["assets/post1.png","6d1e39f9680aa2a1a8af327f70fedde8fcbc8999d520265c8a78f1bca06b4718"],["assets/post2.png","74f06b72171ff74935b2c8085e50320dcfc4f10c66edccb085443e079d05a22f"],["assets/weave_endL.png","b6d5ac4ba26fed3050cd7aaec98ec41e5be06305dcff9d4a990b75706f2271fc"],["assets/weave_endR.png","675b42b154c9af2b521ceaac1a858bb71517fb3216af65f66b1423d915794fb7"],["assets/weave_long.png","aadc4108fc0c093a09ddeb1e78108626d329d17074037ea0e07020bb8d8a719a"]]; // [path, sha-256]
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
