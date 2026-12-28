// Keeps one whole version of the rig on the device, and serves only that. rig/offline.mjs fills in the two lines below.
const VERSION = "496d5a5334";
const FILES = [["index.html","49bca44434ef8411386e11de2e6e1bb635ed18ed50feb8b2bda1c5bb95748c7e"],["manifest.webmanifest","90f8fd15a6e9db6339d1a3ddda6b8ad8a19e0b872381a641efa1062916990120"],["rig/app.js","5cbec006e25a5a756ba8288dd42fe5005af008717dacb29ffcc0434ce3e254f1"],["rig/bike.bin","08f8524a8874693e2b5c451c4bbb20aa2b2384739f89d67399ebe8a77eb2c030"],["rig/fonts/LICENSE","186d750eb496a4c17a76385f82be6aea2ac1cf2de074a811d63786cf374ea73f"],["rig/fonts/barlow-500.woff2","8f2a870811f1f343fc1f52688f01627aaf59690c054f31ffb8713d81abe5c14f"],["rig/fonts/barlow-700.woff2","86e035b00784f53b78bf6caa24bf8b495dbaee9e1e30ca93ece67544296b297f"],["rig/icons/apple-touch-icon.png","289b794672731d8826b1e306403b9254987363b0934cfefc0f46cc9a881ddcd2"],["rig/icons/icon-192.png","329c6b59af16973668c4e65688d0a91c11b0acd154f254e1c5cf61ba907a90d6"],["rig/icons/icon-512.png","309015e0191dd7212789d997efa1ff8e2fbc585ce20364c76e1cff13c3a2f4f4"],["rig/icons/icon-maskable-512.png","c873ac1f0f0638d303dc222ce3c1f0d43892d4591f6a6cd1d09fa0a0ae461222"],["rig/plants.bin","3ebfc223d1882c9005915949fa80ce6794bcd4df2d1775d57a2bd2649a2ef1f8"],["rig/rider.bin","e6d75d60d0b2a5378ec3a3d84e0cc260cc085bc639537b6f1f69d0d834e277f6"],["rig/style.css","db327d935660c65d35d63caf3c035cbb35d87abdf59dd80e01a210235be0360f"],["rig/textures/38.png","f65715e6997b99353f894c3d7a0a2e4c1ffb21022fc16fef46f5c0d018c3d521"],["rig/textures/assegai.png","8cd3efc217e0a14344a9152d3f7ee5a6ae561e318c8f12c8d8170943530b6a38"],["rig/textures/bark.jpg","c736a137a77507694762abaccb51fecef6c4684dcbea365c2431902b2ca19092"],["rig/textures/block.png","df3c5585b5d87105691f7b589b678a82e069bb5aee12f99cfdc6b5bdb48d8d64"],["rig/textures/bottle.png","7ec2fa1380ea7bca46cd324c107bae1f43a0747190996d688bb1aabbda6dd66d"],["rig/textures/fern.webp","796ecbae0445f8827bc2eb3a0fa45930b32b002fb250b30b91f0524ead24f7d0"],["rig/textures/floor-diff.jpg","f77de5ab37c43c7b953316bb19136f2f90d78850e39ac1b64d203ecb5448fce3"],["rig/textures/floor-nor.jpg","ab1c6e64c6e413ed5fca5f624db56de0f1474c6acf0364ed7efc03fbabb9292d"],["rig/textures/fox.png","123388208cb3368b74a5bbec18b2ce1e8d5c3d26a75a676b89ca4b7b53fe5d93"],["rig/textures/gx.png","cb4b6670c61f3542c18442776ba1d2fec727ebc198d69a40edbd5af1b7d98f03"],["rig/textures/helmet-shell.jpg","4afecc0a1b41459ea763229672b6ef2fe678e6059f7a1b7b52a1154c725f3388"],["rig/textures/helmet-visor.jpg","31d25276f15f7b27308b18b6bc26e5d670b7a8da5bf6fd61371d81156f006db5"],["rig/textures/knolly.png","b844d77da60abce30ba9c1a13ac4e1215944c7c9319cb1101f5be82cb3bd9b11"],["rig/textures/light.png","c5b9827d33055dfb14dce17720c394243416147eee13e141590cd09685165fd4"],["rig/textures/maven.png","7f65997c7eeb36d7f4db7e9eef1938d4212a9cea8a69ef52dd30b2c0ad7230b4"],["rig/textures/maxxis.png","9c6d6a442fc7569f663e3b59be3f7e69c04da052300737136f58ec463e38fe45"],["rig/textures/minion.png","18b33b2acdf4cfc238885dbc27ac160857a719ab9e2e405f6f0ef58e312c0b1a"],["rig/textures/nsmba.png","1cdb414939980e24684a99e53eb50938f28af00222e73e163dd4fdbf02432985"],["rig/textures/oneup.png","2ae6cb059036f6cfe97c9615d5b349bd77422c000f1cb01d782545b7c61fb382"],["rig/textures/pm180.png","0e4883cd08e06f84e78edf20d65073298eedc1eddbf23633cb5dd78f96950984"],["rig/textures/saddle.png","895d2e139c7563663cd86bd7c2642873e9f262c65f71b35f7d959336f0b480ad"],["rig/textures/sky.jpg","74fc228ad0ec5f6db524ec3f991af6d104c0d8650662aba0604c4a10cd30eea5"],["rig/textures/stone.jpg","f448fe68ad5bea2b9a2d01e470a70ddb361c9fc5d3789a0bf602000fee34ce90"],["rig/textures/trail-diff.jpg","5e408e5f68d30d467c059bb499c516e4740cbedd6b790fd42c25df8ecdace9a7"],["rig/textures/trail-nor.jpg","dc98c81417b5d57373f1bc3f93146aff7500c2f272c210649979561587b1eb7a"],["rig/textures/x2.png","83de39416904b110295bbd46e393263a11e70a6c115df714b7f32170f1b5fcb1"]]; // [path, sha-256]

const PREFIX = "bike-3d:"; // other things on this site have caches too: only the ones with this name are ours
const CACHE = PREFIX + VERSION, url = (p) => new URL(p, self.registration.scope).href, WANTED = new Map(FILES.map((f) => [url(f[0]), f]));

// Fetched past every other cache, and kept only if it is the file this version was built with.
async function take(cache, [path, sum]) {
  const r = await fetch(`${url(path)}?v=${sum.slice(0, 12)}`, { cache: "reload" });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  const body = await r.arrayBuffer(), got = [...new Uint8Array(await crypto.subtle.digest("SHA-256", body))].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (got !== sum) throw new Error(`${path}: not this version's`);
  await cache.put(url(path), new Response(body, { headers: { "content-type": r.headers.get("content-type") ?? "application/octet-stream", "x-sum": sum } }));
}
// A file that hasn't changed is copied from the version before.
async function carry(cache, file, old) {
  for (const c of old) { const had = await c.match(url(file[0])); if (had?.headers.get("x-sum") === file[1]) return cache.put(url(file[0]), had); }
  return take(cache, file);
}

self.addEventListener("install", (e) => e.waitUntil((async () => {
  const names = (await caches.keys()).filter((n) => n.startsWith(PREFIX)), fresh = !names.includes(CACHE), old = await Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.open(n))), cache = await caches.open(CACHE);
  // all or nothing: a half-published site fails here and the version before carries on
  const failed = (await Promise.allSettled(FILES.map((f) => carry(cache, f, old)))).find((r) => r.status === "rejected");
  if (failed) { if (fresh) await caches.delete(CACHE); throw failed.reason; }
})()));

self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const n of await caches.keys()) if (n.startsWith(PREFIX) && n !== CACHE) await caches.delete(n);
  await self.clients.claim();
})()));

self.addEventListener("message", (e) => { if (e.data === "skip") self.skipWaiting(); });

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const at = new URL(e.request.url); let key = at.origin + at.pathname; if (key === self.registration.scope) key += "index.html";
  const file = WANTED.get(key); if (!file) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE), kept = await cache.match(key, { ignoreVary: true }); if (kept) return kept;
    try { await take(cache, file); return await cache.match(key, { ignoreVary: true }); } catch { return fetch(e.request); }
  })());
});
