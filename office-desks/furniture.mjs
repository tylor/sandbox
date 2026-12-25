// Redraws furniture.webp, the pictures in the sidebar. Run after changing a model, with this folder served:
//   node furniture.mjs [http://127.0.0.1:8420/]
import {spawn} from 'node:child_process'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
const page=process.argv[2]||'http://127.0.0.1:8420/',wait=ms=>new Promise(r=>setTimeout(r,ms))
const profile=await mkdtemp(join(tmpdir(),'office-pictures-')),port=9833
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless=new','--remote-debugging-port='+port,'--user-data-dir='+profile,'--use-angle=metal','--enable-gpu','about:blank'],{stdio:'ignore'})
const closed=new Promise(done=>chrome.once('exit',done))
try{
  let list
  for(let i=0;i<50&&!list;i++){await wait(200);try{list=await(await fetch(`http://127.0.0.1:${port}/json`)).json()}catch{}}
  const socket=new WebSocket(list.find(t=>t.type==='page').webSocketDebuggerUrl),pending=new Map()
  await new Promise(done=>socket.onopen=done)
  let id=0
  socket.onmessage=({data})=>{const m=JSON.parse(data);pending.get(m.id)?.(m);pending.delete(m.id)}
  const send=(method,params={})=>new Promise(done=>{pending.set(++id,done);socket.send(JSON.stringify({id,method,params}))})
  await send('Emulation.setDeviceMetricsOverride',{width:1200,height:900,deviceScaleFactor:1,mobile:false})
  await send('Page.navigate',{url:page});await wait(2500)
  const {result}=await send('Runtime.evaluate',{awaitPromise:true,returnByValue:true,expression:`(async()=>{
    const W=300,H=240,api=officePlannerAPI,c=document.createElement('canvas');c.width=W*4;c.height=H*Math.ceil(api.tiles.length/4)
    const g=c.getContext('2d');g.imageSmoothingQuality='high'
    for(const [i,key] of api.tiles.entries()){const m=new Image;m.src=await api.picture(key,W*3,H*3);await m.decode();g.drawImage(m,i%4*W,Math.floor(i/4)*H,W,H)}
    return c.toDataURL('image/webp',.88)})()`})
  if(result.exceptionDetails)throw Error(result.exceptionDetails.exception.description)
  await writeFile(new URL('furniture.webp',import.meta.url),Buffer.from(result.result.value.split(',')[1],'base64'))
  socket.close()
}finally{chrome.kill();await closed;await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200})}
