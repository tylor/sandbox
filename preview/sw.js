// Lets the locked page itself open without a connection, and nothing more. It never sees the passphrase or anything unsealed:
// the page keeps its own sealed files (see crypt.js).
const NAME='home-planner:page',PAGE=self.registration.scope,KEEP=['','app/manifest.webmanifest','app/icon-180.png','app/icon-192.png'].map(p=>new URL(p,PAGE).href)
self.addEventListener('install',e=>e.waitUntil(caches.open(NAME).then(c=>c.addAll(KEEP.map(u=>new Request(u,{cache:'reload'})))).then(()=>self.skipWaiting())))
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()))
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url),at=u.origin+u.pathname.replace(/index\.html$/,'');if(e.request.method!=='GET'||!KEEP.includes(at))return
  e.respondWith((async()=>{
    const c=await caches.open(NAME),kept=await c.match(at)
    const live=fetch(e.request).then(r=>{if(r.ok&&!r.redirected)e.waitUntil(c.put(at,r.clone()));return r.status>=500&&kept?kept:r})
    if(!kept)return live
    // A connection that is there but going nowhere shouldn't hold up the app.
    return Promise.race([live.catch(()=>kept),new Promise(r=>setTimeout(r,4000,kept))])
  })().then(r=>r.clone()))
})
