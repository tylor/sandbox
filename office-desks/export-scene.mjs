#!/usr/bin/env node
// Export first-person views of the planner as GLB (for render-office.py) with a
// matching browser PNG. Node 22+, no dependencies, drives headless Chrome.
//
//   node export-scene.mjs --layout "Reading nook" --views hall,meeting,corner --out renders/scenes
//
// --json layout.json   import an exported layout first (--layout then defaults to it)
// --plan               also save plan.png and overview.png
import {spawn} from 'node:child_process'
import {mkdtemp, mkdir, readFile, writeFile, rm} from 'node:fs/promises'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {dirname, join, resolve} from 'node:path'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {parseArgs} from 'node:util'

const {values:args}=parseArgs({options:{
  layout:{type:'string'}, walk:{type:'string'}, views:{type:'string',default:'hall'}, out:{type:'string',default:'renders/scenes'},
  json:{type:'string'}, plan:{type:'boolean'}
}})
const chromePath=process.env.CHROME||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const page=pathToFileURL(join(dirname(fileURLToPath(import.meta.url)),'index.html')).href
const out=resolve(args.out)
const wait=ms=>new Promise(done=>setTimeout(done,ms))

const freePort=()=>new Promise((done,fail)=>{
  const server=createServer().on('error',fail)
  server.listen(0,'127.0.0.1',()=>{const {port}=server.address();server.close(()=>done(port))})
})

const profile=await mkdtemp(join(tmpdir(),'office-export-'))
const port=await freePort()
const chrome=spawn(chromePath,['--headless=new','--remote-debugging-port='+port,'--user-data-dir='+profile,
  '--enable-unsafe-swiftshader','--no-first-run','--no-default-browser-check','about:blank'],{stdio:'ignore'})
const closed=new Promise(done=>chrome.on('exit',done).on('error',done))
let socket
try {
  let target
  for(let i=0;i<150&&!target;i++){
    try{
      const reply=await fetch(`http://127.0.0.1:${port}/json/new?about:blank`,{method:'PUT'})
      if(reply.ok)target=await reply.json()
    }catch{await wait(100)}
  }
  if(!target)throw Error('Chrome did not start')
  socket=new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((done,fail)=>{socket.onopen=done;socket.onerror=fail})
  let id=0
  const pending=new Map(), problems=[]
  socket.onmessage=({data})=>{
    const message=JSON.parse(data)
    if(message.id){
      const [done,fail]=pending.get(message.id);pending.delete(message.id)
      message.error?fail(Error(message.error.message)):done(message.result)
    }else if(message.method==='Runtime.exceptionThrown'){
      const d=message.params.exceptionDetails
      problems.push(d.exception?.description||d.text)
    }else if(message.method==='Runtime.consoleAPICalled'&&['error','warning'].includes(message.params.type)){
      problems.push(message.params.args.map(a=>a.value??a.description).join(' '))
    }
  }
  const send=(method,params={})=>new Promise((done,fail)=>{
    pending.set(++id,[done,fail]);socket.send(JSON.stringify({id,method,params}))
  })
  async function evaluate(expression){
    const {result,exceptionDetails}=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true})
    if(exceptionDetails)throw Error(exceptionDetails.exception?.description||exceptionDetails.text)
    return result.value
  }
  await send('Runtime.enable')
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride',{width:1500,height:1000,deviceScaleFactor:1,mobile:false})
  await send('Page.navigate',{url:page})
  for(let i=0;;i++){
    if(await evaluate('!!window.officePlannerAPI'))break
    if(i>200)throw Error('The planner did not load\n'+problems.join('\n'))
    await wait(100)
  }
  let layout=args.layout
  if(args.json){
    const imported=await evaluate(`officePlannerAPI.importJSON(${JSON.stringify(await readFile(args.json,'utf8'))})`)
    layout??=imported
  }
  layout??='Studio island'
  await mkdir(out,{recursive:true})
  const slug=layout.toLowerCase().replaceAll(' ','-')
  const save=async(name,base64)=>{
    await writeFile(join(out,name),Buffer.from(base64,'base64'))
    console.log(join(out,name))
  }
  const screenshot=async name=>{await wait(900);await save(name,(await send('Page.captureScreenshot')).data)}
  for(const view of args.views.split(',').filter(Boolean)){
    const call=`(${JSON.stringify(layout)},${JSON.stringify(view)})`
    await save(`${slug}-${view}.glb`,await evaluate('officePlannerAPI.export3D'+call))
    await save(`${slug}-${view}.png`,(await evaluate('officePlannerAPI.png'+call)).split(',')[1])
  }
  if(args.walk){
    await writeFile(args.walk,JSON.stringify(await evaluate(`officePlannerAPI.walkMap(${JSON.stringify(layout)})`)))
    console.log(args.walk)
  }
  if(args.plan){
    await evaluate(`officePlannerAPI.choose(${JSON.stringify(layout)});document.getElementById('flat').click()`)
    await screenshot(slug+'-plan.png')
    await evaluate(`document.getElementById('spatial').click();document.getElementById('iso').click()`)
    await screenshot(slug+'-overview.png')
  }
  if(problems.length){
    console.error('Browser console:\n'+problems.join('\n'))
    process.exitCode=1
  }
} finally {
  socket?.close()
  chrome.kill()
  await closed
  await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200})
}
