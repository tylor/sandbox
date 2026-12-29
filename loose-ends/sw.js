// Keeps one whole version of the game, and serves only that. build-site.mjs fills in the two lines below.
const VERSION = 'a2fd921862';
const FILES = [["engine.js","fc35f75cf1e64901fa071a5af90ecf01e6c0f62e34b5284a8a2681600ea3857e","text/javascript; charset=utf-8"],["fonts/OFL-anybody.txt","7f0313b042b462fcae1934436cc747f9fd4433e3b08fd6459a4a5104b0bbd5db","text/plain; charset=utf-8"],["fonts/OFL-schibsted-grotesk.txt","3b4f3063b6ac7c1e403e2c4a5e8ef3a58190ff83ed7b15af66511858699139ce","text/plain; charset=utf-8"],["fonts/anybody-latin.woff2","7ea72765fc69761e30506d51eb3fcd1afa66c04ba5cb684f382c7b5b957b3489","font/woff2"],["fonts/fonts.css","04ab7731846989dfcebb87102d3c68d177aa0abdb391025c5fae6bab9a191e7c","text/css; charset=utf-8"],["fonts/schibsted-grotesk-latin.woff2","e3b56e90510a84ac0ed465b822e112983eaf58e37436bf769681c31f77b1f3a7","font/woff2"],["game.css","5cb726ec8843c010a56a7850c24b048cad8222a6d3d234a435bfc1119e4df589","text/css; charset=utf-8"],["heat.js","dac76d23a15a07bb9207e650a9b47f185e2bacb04a69b12b8bedb0bc31d892ea","text/javascript; charset=utf-8"],["icons/apple-touch-icon.png","6546a6931d3c7de1d775cd010418eb273b5bf876aa3feceee48ade2bec91592b","image/png"],["icons/icon-192.png","875c2c6c4abe5d36d9a734c7f7fa5583c00ba283cbc0a309166a8c3e04a50542","image/png"],["icons/icon-512.png","e6d5b8287e1817f869cf53e747dc832e6e93ce2ca7e76138d552b72304b33f02","image/png"],["icons/icon-maskable-512.png","9087f50c87eae79b88c14ea3b051e98315244d6dba410ef2b1c04088e9ca8bd8","image/png"],["index.html","3c65450cf13d8d86a6f9895208927bde1ddf7bcb66918d346078cde93ea60976","text/html; charset=utf-8"],["js/patterns.js","ab381481b66dbf0482b976d5e7ea88526e459a23970d8fbc06c54c8526852482","text/javascript; charset=utf-8"],["js/save.js","5461c294d07f1279e899a5800a990aa7e48d9eb50a9fae40899cf9d2406a86c2","text/javascript; charset=utf-8"],["launch/1125x2436-dark.png","4f17dca203a17d23ffe15482f935b8e03fb062b1a6d99bf984ba796dab7b78fe","image/png"],["launch/1125x2436-light.png","2aba2471eb8d997a214ff98dc510e83aad699257ad1f44f2746fd6b8ff8e3562","image/png"],["launch/1170x2532-dark.png","fdad2ec6f4bb0ddcb90be811d0c948b73b4478a8bebd6d82955bdbbb8aa14e73","image/png"],["launch/1170x2532-light.png","ef7c25e911ba7cc7d66d432f36e8c1ffd1ff752d5d6696cfe671c42dc3130ac1","image/png"],["launch/1179x2556-dark.png","c83752eb6e26e9994a5c12a37e426fd8679a24ff3641bc22dfcfdf86c9616ef3","image/png"],["launch/1179x2556-light.png","6fc81e629e99bc8b8f94088b6070b097544c7ae049af8ab16a9a0331cda1fd6d","image/png"],["launch/1206x2622-dark.png","12de69e39f7c1ecde12a3f51064c7df43fd74d8c6067e5d6841ffb5957b38369","image/png"],["launch/1206x2622-light.png","37d4b273576520cdd18451682dc6053dc4fbb3bc9e459fb6913779a7088ba33a","image/png"],["launch/1242x2208-dark.png","b5cf6c0262af7ece10bb627de899350385e20ef43f83b2eff24b1c33dfb6ba35","image/png"],["launch/1242x2208-light.png","cbd7e219a241653345f793d47ab0486259e7796ffbb191dd91bcbb40dd6c03b8","image/png"],["launch/1242x2688-dark.png","f1215432fc676295e5eb0ddb3e281b21f1f24c0a55e01b8f3bbae630083ea9b7","image/png"],["launch/1242x2688-light.png","082e2aa80948d432bf2a152beb5f1195908a64fd403f792917456a41e09d29cf","image/png"],["launch/1260x2736-dark.png","fa2d6f33aa0059b1bd41f5f9043f5eb004da4b9d6c64d7787ecc9fc00326ff24","image/png"],["launch/1260x2736-light.png","2703eb13c3d973e4bedff939f0f424e9632b2b3f0161774400e1925dd07ebce8","image/png"],["launch/1284x2778-dark.png","e83c9fdc6fd2710a116b6df09c38df37dd64d15cf61f1084a6140bc7cf5986c0","image/png"],["launch/1284x2778-light.png","68fc7895da7c26a7a3536fa4e41c1657925862bdf88ed23aea51ed4da1fcdebf","image/png"],["launch/1290x2796-dark.png","1170153b163d8936d8d215012cbeada1b85293b994cc1ac4a28422a6a02662e1","image/png"],["launch/1290x2796-light.png","55e7527dfd1b77972eef41fecb9fa5ee9bb49ff3b60f5f5fa36babd838293ab8","image/png"],["launch/1320x2868-dark.png","443d94bb7078ce3246a5b202755572a168871740626c5f45c228c77e4ebb1fb0","image/png"],["launch/1320x2868-light.png","96c34d36bf4e84437926c459aedc94b84cc2b8bbf56afbff54dd56278826ef1e","image/png"],["launch/1488x2266-dark.png","0df90e8c8ee82ea3bc233dac303d2aebf6d527e0c445e504a6eaeb889cabad3b","image/png"],["launch/1488x2266-light.png","9fa044ca4552d620cb8f1e21fc5111496a08c4227b766ce17fd024e3aa7b8542","image/png"],["launch/1536x2048-dark.png","355aa235cc929c57930965e78ee7037433ac2c6350de7c88f641e1b1b79f16d8","image/png"],["launch/1536x2048-light.png","14758cc1f505a1d57aaa65b5c21a30d43e0aee7cd0171dc10cb84404eb780c95","image/png"],["launch/1620x2160-dark.png","cc2ed90a10c174680b12d2d24085d082a2d1a3f5f9ac4b61b8b1be7bef1bf9d4","image/png"],["launch/1620x2160-light.png","0ac2c693ef94855cc9d0fa4e5ee9cdac56da3b13018ef0621779e3bd7ab21c84","image/png"],["launch/1640x2360-dark.png","977f17f7936ff8393d23d477cbdf612e0e96413331ef4d4daaed093c6b11e974","image/png"],["launch/1640x2360-light.png","d142e9f5836980b9612bcc0335cb720a4c7631f36882b14bae631d0416051ecd","image/png"],["launch/1668x2388-dark.png","5bc0a19a265fe218b7caca54a15b3ed91ae50c908927ef8ef96594368202ad5e","image/png"],["launch/1668x2388-light.png","0929f50947f9509fcd1dcc89aabd70279c2442ec7ebd15483754e0e07b544a36","image/png"],["launch/1668x2420-dark.png","c1837042378162a7d042d24956705919462db5a29564e5533048da304c7d1951","image/png"],["launch/1668x2420-light.png","a6d0b811464064b3d05b4043b12980145103a4aa43f6d5fd8a44b6262a64acfa","image/png"],["launch/2048x1536-dark.png","66c6aff7768ea921ebdbfe274c6354d95686c4ba5ff4a75145c59744009d5391","image/png"],["launch/2048x1536-light.png","11e12f7e2c4294ea64de6c945469c6a9016017239e023e9d74829f185bc8429e","image/png"],["launch/2048x2732-dark.png","e399aee4de82b632710405c8c9578aef66001a8a2a35300f2a7a471ec279669d","image/png"],["launch/2048x2732-light.png","e321dfb8baa4ea1be7d7554ffaa1492a9ce4b338be623afbcbc9be57c089841a","image/png"],["launch/2064x2752-dark.png","f86e236b83c548b62d84c4fbfaba2d6bc67ac544e4e0e2ac83d7dcc3227d0b63","image/png"],["launch/2064x2752-light.png","133f67042a7afd5e1bc6c4cdf092c691d84e3d2170fa01ae9141e94fd9db9877","image/png"],["launch/2160x1620-dark.png","6b44bba1ca0b78f9bcaa9fa8fed8e3e855eae74ac974ae150e96e2ae5e11c15c","image/png"],["launch/2160x1620-light.png","6b633ef58773bfcb54957fb80cb8f46947bbf9e8007d93d3dd7a9c6e7b1000f3","image/png"],["launch/2266x1488-dark.png","60cb7a765972293d642ab817fb61b05d3f9b8322a0b935bacf55bee638ab55c4","image/png"],["launch/2266x1488-light.png","f8bae30ca3193794066b877cdec2989a1a30d28411b244f32b5f8ba7a3a72ac9","image/png"],["launch/2360x1640-dark.png","eba5bf214d5be709d72a33210bea1b7c79aba5354bc05f8fc66a045953522200","image/png"],["launch/2360x1640-light.png","1891775b4e55156f654cc52a1917f0ce9c48f2a22e4f603120227b5002b8b6d5","image/png"],["launch/2388x1668-dark.png","a26f4542c698c8e423f845193a12aae08edb4466237d0c484e4f4eaf8cd9994a","image/png"],["launch/2388x1668-light.png","3f51724c075108b20075690354473f6c96a52cb7ac8a2f748f2a72c7b05a8a20","image/png"],["launch/2420x1668-dark.png","f9898f2c98dd544d6b52aa9e33d17697cecff43ee3441dac21b31f48b7a2ff72","image/png"],["launch/2420x1668-light.png","bec27bf6770c63e20d2110d822436667d30a8c70c96b23f0431891ba07110b47","image/png"],["launch/2732x2048-dark.png","37446addfb290f04d4473cb385ccaacf6a25406ae339fe3ac3afbe63e9897561","image/png"],["launch/2732x2048-light.png","ac44849ae2e73d4715b99566adf87885f1ba033e5b6fc158407c0dab549b32ce","image/png"],["launch/2752x2064-dark.png","eebc02a0ae08df5b8497e9005e35b61a06a4269abad284030ae410690277c4e2","image/png"],["launch/2752x2064-light.png","ef9e2b90844a9887252d1d56690c7a972d9b6b57087d21d09c548d7cfd6885f0","image/png"],["launch/640x1136-dark.png","70cd651e094ed13ed741df94cbeae9fe28a2ba77319d317a380f676b2063b4f6","image/png"],["launch/640x1136-light.png","5039c6e56e1b4442a73652d24e38418ad9c26844a7593e09c084f74baf86b58e","image/png"],["launch/750x1334-dark.png","bf6edad0707a18f163332e401f653fcb6e04bf9fb8efb44d79d2fc696f135440","image/png"],["launch/750x1334-light.png","b71e9e2e8c579ebceb99866f4413ae5bc98fcfffe53f57f917c479e2730715da","image/png"],["launch/828x1792-dark.png","06ce2abb99187a2b3615c7b4db2344a978c7db11316db3f58eb8d243f68283ef","image/png"],["launch/828x1792-light.png","773f5195333b09314fbb55adced74b835b76c7cd5c67a49879a3c8430e96a0f4","image/png"],["level-1.json","8a74ca55af1c149a1df50363c29cb2fa19b051b3de7c788638d38c1dc7f42d37","application/json"],["levels.js","9ca446529db8b2c44347ada3b393cb9c8d71913b8fd58152b646a44223f974f0","text/javascript; charset=utf-8"],["main.js","eeff2a119d4f3e19df154c8ea7ce7ee43b54b78b9bc34b10ef14758f76d8ed1a","text/javascript; charset=utf-8"],["make.js","15da4662c227917017ca8a038c2e33de105fc3552aafd00eea91ccf3a3565dd7","text/javascript; charset=utf-8"],["manifest-dark.webmanifest","c200ff08355f53adf59d1f44a7f1354332d02c7d4f97d7c25b4b566242ddd1df","application/manifest+json"],["manifest.webmanifest","9d76e4f23a27e6d11c1c0398ecfdbe9ebc27a0cc2afe789e0b7138f5d3ee34c8","application/manifest+json"],["paint.js","4c3797d8c36cc49b22f596d71de9f2c04fa703e1de855a0ee052cc3ec6aabe9e","text/javascript; charset=utf-8"],["photo-stitch.js","81bba94aaa44f9f96754a667b935ee85c1e9c432d1f43cf5048881b20820981f","text/javascript; charset=utf-8"],["photo.js","71f2a0e83ed28f5457581e39acc7f65b55b9423029f9ec59cd0d9d2b77d4d2af","text/javascript; charset=utf-8"],["picture.js","2858c927123599d41c8849f8dfcb367c7afb33a2b5a8b919e77c08feccbf7759","text/javascript; charset=utf-8"],["pwa.css","5e43602378bfdb28301d2221f9b2a43ac48aa2126c43336430ed0c4c0758e832","text/css; charset=utf-8"],["pwa.js","bef305271f2e3d4f2f8bfd02e5ac7974b2ab20bbf4d62d3622d0941e14a8c9cd","text/javascript; charset=utf-8"],["scarf.js","a16bfd870d81bc10abbc888e8b5a03bb8fb579d8a9b9856935bf8a8896eb3c5b","text/javascript; charset=utf-8"],["sim.js","df95f2b7388af256d79981c458f1b784592a9e172cfa39c3f464ba203e24c263","text/javascript; charset=utf-8"],["spool.js","ca22a3732b8e5477fe88d9b4c3879ab0a1ed3ab6962d3e36ec23c8c8881f40d4","text/javascript; charset=utf-8"],["store.js","8568674101307e30921e756d73140916a70799a2523b5bc8c0a075ffd589e3a2","text/javascript; charset=utf-8"],["theme.js","7a618aa1edacafa1e8e89bc42bfd3eb9d19d12fbd50e9ce817f13cc8ddb7214d","text/javascript; charset=utf-8"],["view.js","bc835b4c90741e21656dc46679332b32344b5864d48d1031ce4cdf18606342fd","text/javascript; charset=utf-8"],["worker.js","bb4ea0301ed663558a4daed2a30e7bf264214a25c1d839c5ee22bfc4dd8e1834","text/javascript; charset=utf-8"]]; // [path, sha-256, type]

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
