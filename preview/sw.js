// Answers requests under app/ by opening the sealed files in x/.
// Shared code is inlined by pack.mjs, since module workers aren't supported everywhere.
// Everything in x/ is AES-256-GCM. The key comes from the passphrase and is never sent anywhere.
const base=new URL('./',self.location.href),text=new TextEncoder()
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const head=async()=>{const r=await fetch(new URL('index.json',base),{cache:'no-cache'});if(!r.ok)throw Error('index '+r.status);return r.json()}
// Capitals, spaces and dashes don't matter.
const tidy=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'')
// A file is a 12-byte nonce, then the sealed bytes. Its name is sealed in too, so files can't be swapped.
const open=(key,name,data)=>crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(0,12),additionalData:text.encode(name)},key,data.slice(12))
async function list(key,h){return JSON.parse(new TextDecoder().decode(await open(key,'index',bytes(h.index))))}
// Takes a passphrase or a remembered key. Gives back the key if it fits, otherwise null.
async function unlock(by){
  const h=await head()
  const key=typeof by!=='string'?by:await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:bytes(h.salt),iterations:h.rounds},
    await crypto.subtle.importKey('raw',text.encode(tidy(by)),'PBKDF2',false,['deriveKey']),{name:'AES-GCM',length:256},false,['decrypt'])
  try{await list(key,h);return key}catch{return null}
}
const files=async key=>list(key,await head())
// The key is kept on this device, in a form scripts can use but not read out.
const store=(mode,go)=>new Promise((yes,no)=>{const r=indexedDB.open('private-preview',1);r.onupgradeneeded=()=>r.result.createObjectStore('k');r.onerror=()=>no(r.error)
  r.onsuccess=()=>{const db=r.result,t=db.transaction('k',mode),q=go(t.objectStore('k'));t.oncomplete=()=>{db.close();yes(q.result)};t.onerror=()=>{db.close();no(t.error)}}})
const remembered=()=>store('readonly',s=>s.get('key'))
const remember=key=>store('readwrite',s=>s.put(key,'key'))

const APP=new URL('app/',base).href
let ready=null
const start=()=>ready=(async()=>{const key=await remembered();if(!key)return null;try{return {key,files:await files(key)}}catch(e){if(e.name==='OperationError')return null;throw e}})()
addEventListener('install',()=>skipWaiting())
addEventListener('activate',e=>e.waitUntil(clients.claim()))
addEventListener('fetch',e=>{
  const u=new URL(e.request.url);if(e.request.method!=='GET'||!(u.origin+u.pathname).startsWith(APP))return
  e.respondWith(answer(e.request,decodeURIComponent((u.origin+u.pathname).slice(APP.length))||'index.html'))
})
async function answer(request,path){
  const page=request.mode==='navigate'
  try{
    if(!ready||page)start()
    const at=await ready
    if(!at)return page?Response.redirect(base.href,302):new Response('',{status:403})
    const f=Object.hasOwn(at.files,path)&&at.files[path];if(!f)return new Response('',{status:404})
    const r=await fetch(new URL('x/'+f.at,base));if(!r.ok)return new Response('',{status:r.status})
    let data=await open(at.key,path,new Uint8Array(await r.arrayBuffer()))
    if(f.gz)data=await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    return new Response(data,{headers:{'content-type':f.type,'content-length':String(data.byteLength),'cache-control':'no-store'}})
  }catch{
    ready=null
    // The pages try again after a 503.
    return page?fetch(request):new Response('',{status:503})
  }
}
