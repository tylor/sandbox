// Everything in x/ is AES-256-GCM. The key comes from the passphrase and is never sent anywhere.
const base=new URL('./',import.meta.url),text=new TextEncoder()
const bytes=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
const head=async()=>{const r=await fetch(new URL('index.json',base),{cache:'no-cache'});if(!r.ok)throw Error('index '+r.status);return r.json()}
// Capitals, spaces and dashes don't matter.
const tidy=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'')
// A file is a 12-byte nonce, then the sealed bytes. Its name is sealed in too, so files can't be swapped.
export const open=(key,name,data)=>crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(0,12),additionalData:text.encode(name)},key,data.slice(12))
async function list(key,h){return JSON.parse(new TextDecoder().decode(await open(key,'index',bytes(h.index))))}
// Takes a passphrase or a remembered key. Gives back the key if it fits, otherwise null.
export async function unlock(by){
  const h=await head()
  const key=typeof by!=='string'?by:await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:bytes(h.salt),iterations:h.rounds},
    await crypto.subtle.importKey('raw',text.encode(tidy(by)),'PBKDF2',false,['deriveKey']),{name:'AES-GCM',length:256},false,['decrypt'])
  try{await list(key,h);return key}catch{return null}
}
export const files=async key=>list(key,await head())
// The key is kept on this device, in a form scripts can use but not read out.
const store=(mode,go)=>new Promise((yes,no)=>{const r=indexedDB.open('private-preview',1);r.onupgradeneeded=()=>r.result.createObjectStore('k');r.onerror=()=>no(r.error)
  r.onsuccess=()=>{const db=r.result,t=db.transaction('k',mode),q=go(t.objectStore('k'));t.oncomplete=()=>{db.close();yes(q.result)};t.onerror=()=>{db.close();no(t.error)}}})
export const remembered=()=>store('readonly',s=>s.get('key'))
export const remember=key=>store('readwrite',s=>s.put(key,'key'))
