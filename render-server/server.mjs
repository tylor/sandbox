#!/usr/bin/env node
// A render server for the planners, for this computer only. It takes a camera and a scene from a
// planner, renders them in Blender one at a time, and saves the picture in that planner's renders folder.
//
//   node server.mjs                      serves every folder next to this one with a render.config.json
//   node server.mjs ../office-desks      or just the ones you name
//
// Node 20 or later and Blender. Set BLENDER to use a Blender in another place, PORT for another port.
import {createServer} from 'node:http'
import {spawn,execFile} from 'node:child_process'
import {promises as fs,existsSync,readdirSync,readFileSync,createWriteStream} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {tmpdir} from 'node:os'
import {basename,dirname,join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {pipeline} from 'node:stream/promises'
import {Transform} from 'node:stream'

const here=dirname(fileURLToPath(import.meta.url)),PORT=+(process.env.PORT||8450)
const BLENDER=process.env.BLENDER||['/Applications/Blender.app/Contents/MacOS/Blender','/usr/bin/blender','/usr/local/bin/blender'].find(existsSync)||'blender'
const folders=process.argv.length>2?process.argv.slice(2).map(p=>resolve(p)):readdirSync(join(here,'..')).map(n=>join(here,'..',n)).filter(p=>existsSync(join(p,'render.config.json')))
const apps=new Map()
for(const dir of folders){const c=JSON.parse(readFileSync(join(dir,'render.config.json'),'utf8'));apps.set(c.name,{...c,dir,out:join(dir,'renders')})}
if(!apps.size){console.error('No folder with a render.config.json was found.');process.exit(1)}

const QUALITY={quick:[900,48],good:[1800,160],best:[3000,384]},LIMIT=250e6,GRADE=fileURLToPath(new URL('grade.py',import.meta.url))
const num=(v,a,b,d)=>Number.isFinite(v)?Math.min(b,Math.max(a,v)):d,text=(v,n)=>typeof v==='string'?v.replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n):''
const jobs=[];let running=null

// Everything from the page is checked and rebuilt here, so nothing else reaches Blender or the disk.
function checked(o,app){
  const m=o?.camera?.m,q=QUALITY[o?.quality]||QUALITY.good,aspect=num(o?.aspect,.4,3,1.5)
  if(!Array.isArray(m)||m.length!==16||!m.every(Number.isFinite))throw Error('The camera position is missing.')
  const [long,samples]=q,width=Math.round(aspect>=1?long:long*aspect),height=Math.round(aspect>=1?long/aspect:long)
  const lamps=(Array.isArray(o.lamps)?o.lamps:[]).slice(0,60).filter(l=>Array.isArray(l?.p)&&l.p.every(Number.isFinite)).map(l=>({type:l.type==='RectAreaLight'?'RectAreaLight':'PointLight',p:l.p.slice(0,3),i:num(l.i,0,1e3,1),c:(Array.isArray(l.c)?l.c:[1,1,1]).slice(0,3).map(v=>num(v,0,1,1)),w:num(l.w,0,20,.1),h:num(l.h,0,20,.1)}))
  return{title:text(o.title,90)||'Untitled',place:text(o.place,60),layout:text(o.layout,90),quality:Object.hasOwn(QUALITY,o.quality)?o.quality:'good',width,height,samples,
    light:app.lights.includes(o.light)?o.light:app.lights[0],ev:num(o.ev,-4,4,0),fstop:num(o.fstop,0,64,0),mm:Math.round(num(o.mm,5,400,35)),focus:num(o.focus,.05,200,2),shift:num(o.shift,-2,2,0),
    look:['rich','soft','film','muted','mono','noir'].includes(o.look)?o.look:'natural',warm:num(o.warm,-1,1,0),tilt:num(o.tilt,-45,45,0),flash:o.flash===true,motion:Math.round(num(o.motion,0,2,0)),grain:Math.round(num(o.grain,0,2,0)),grade:Array.isArray(o.grade)&&o.grade.length===12&&o.grade.every(v=>Number.isFinite(v)&&Math.abs(v)<=4)?o.grade.slice():null,
    camera:{m:m.slice(),fov:num(o.camera.fov,5,140,60)},lamps,pose:JSON.parse(JSON.stringify(o.pose??null).slice(0,4000))}
}
const view=j=>({id:j.id,app:j.app.name,title:j.shot.title,quality:j.shot.quality,state:j.state,progress:j.progress,error:j.error,seconds:j.started?Math.round(((j.ended||Date.now())-j.started)/1000):0})
async function gallery(app){try{const l=JSON.parse(await fs.readFile(join(app.out,'gallery.json'),'utf8'));return Array.isArray(l)?l:[]}catch(e){if(e.code==='ENOENT')return[];throw Error('renders/gallery.json could not be read, so nothing was changed.')}}
let writing=Promise.resolve()
const update=(app,fn)=>writing=writing.catch(()=>{}).then(async()=>{const next=fn(await gallery(app)),f=join(app.out,'gallery.json');await fs.mkdir(app.out,{recursive:true});await fs.writeFile(f+'.new',JSON.stringify(next,null,1)+'\n');await fs.rename(f+'.new',f)})
const small=(from,to)=>new Promise(done=>execFile('sips',['-Z','720','-s','format','jpeg','-s','formatOptions','82',from,'--out',to],e=>done(!e)))

async function next(){
  if(running)return
  const j=jobs.find(j=>j.state==='waiting');if(!j)return
  running=j;j.state='rendering';j.started=Date.now()
  const {app,shot}=j,png=join(j.dir,'out.png')
  try{
    const {pose,...forBlender}=shot;await fs.writeFile(join(j.dir,'shot.json'),JSON.stringify({...forBlender,glb:join(j.dir,'scene.glb'),out:png}))
    await new Promise((yes,no)=>{
      let tail='';const c=j.child=spawn(BLENDER,['-b','--factory-startup','--python-exit-code','1','--python',join(app.dir,app.script),...(shot.grade||shot.grain?['--python',GRADE]:[]),'--',join(j.dir,'shot.json')],{cwd:app.dir,env:{...process.env,RENDER_SHOT:join(j.dir,'shot.json'),RENDER_TOOLS:here},stdio:['ignore','pipe','pipe']})
      const read=d=>{const t=String(d);tail=(tail+t).slice(-6000);for(const [,a,b] of t.matchAll(/Sample (\d+)\/(\d+)/g))if(+b===shot.samples)j.progress=Math.max(j.progress,Math.min(.99,a/b))}
      c.stdout.on('data',read);c.stderr.on('data',read);c.on('error',e=>no(Error(e.code==='ENOENT'?'Blender was not found. Install it, or set BLENDER to where it is.':e.message)))
      c.on('exit',code=>{if(j.state==='cancelled')no(Error('Cancelled'));else if(code===0&&existsSync(png))yes();else{console.error(tail);no(Error(tail.split('\n').filter(l=>/Error/.test(l)).pop()?.trim().slice(0,200)||'Blender stopped before the picture was done.'))}})})
    const name=j.id+'.png';await fs.mkdir(app.out,{recursive:true});await fs.copyFile(png,join(app.out,name))
    const thumb=await small(png,join(app.out,j.id+'.jpg'))?j.id+'.jpg':name
    j.ended=Date.now();const {camera,lamps,grade,...kept}=shot
    await update(app,l=>[{id:j.id,file:name,thumb,made:new Date().toISOString(),seconds:Math.round((j.ended-j.started)/1000),...kept},...l]);j.progress=1;j.state='done'
    console.log('Saved',join(basename(app.dir),'renders',name),Math.round((j.ended-j.started)/1000)+' s')
  }catch(e){j.ended=Date.now();if(j.state!=='cancelled'){j.state='failed';j.error=e.message;console.error('Failed:',shot.title,e.message)}}
  finally{j.child=null;running=null;await fs.rm(j.dir,{recursive:true,force:true});while(jobs.length>40&&/done|failed|cancelled/.test(jobs[0].state))jobs.shift();next()}
}

const server=createServer(async(req,res)=>{
  const send=(code,o)=>{if(res.headersSent)return;res.writeHead(code,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(o))}
  try{
    // Only this computer, and only pages from the planners' own addresses, may ask for anything.
    if(!['127.0.0.1:'+PORT,'localhost:'+PORT].includes(req.headers.host))return send(403,{error:'Wrong address.'})
    const origin=req.headers.origin,app=[...apps.values()].find(a=>a.origins.includes(origin))
    if(!app)return send(403,{error:'This page may not use the render server.'})
    res.setHeader('access-control-allow-origin',origin);res.setHeader('vary','Origin')
    if(req.method==='OPTIONS'){res.writeHead(204,{'access-control-allow-methods':'GET,POST','access-control-allow-headers':'content-type,x-shot-size','access-control-allow-private-network':'true','access-control-max-age':'600'});return res.end()}
    const path=new URL(req.url,'http://x').pathname
    if(req.method==='GET'&&path==='/status')return send(200,{ok:true,app:app.name,jobs:jobs.filter(j=>j.app===app).map(view),busy:!!running&&running.app!==app})
    if(req.method!=='POST')return send(404,{error:'Not found.'})
    if(path==='/render'){
      // The shot as JSON, then the scene as a GLB, in one body.
      if(jobs.filter(j=>j.state==='waiting').length>=20)return send(429,{error:'Twenty pictures are already waiting.'})
      const size=+req.headers['x-shot-size'];if(req.headers['content-type']!=='application/octet-stream'||!(size>0&&size<1e5)||+req.headers['content-length']>LIMIT)return send(400,{error:'That request could not be read.'})
      const dir=await fs.mkdtemp(join(tmpdir(),'planner-render-'));let head=Buffer.alloc(0),total=0
      try{
        await pipeline(req,new Transform({transform(d,_,cb){total+=d.length;if(total>LIMIT)return cb(Error('The scene is too large.'));if(head.length<size){const n=size-head.length;head=Buffer.concat([head,d.subarray(0,n)]);d=d.subarray(n)}cb(null,d)}}),createWriteStream(join(dir,'scene.glb')))
        const shot=checked(JSON.parse(head.toString('utf8')),app),f=await fs.open(join(dir,'scene.glb')),b=Buffer.alloc(4);await f.read(b,0,4,0);await f.close();if(b.toString()!=='glTF')throw Error('The scene did not arrive whole.')
        const id=new Date().toISOString().slice(0,19).replace(/\D/g,'')+'-'+randomBytes(3).toString('hex'),j={id,app,shot,dir,state:'waiting',progress:0};jobs.push(j);next();return send(202,view(j))
      }catch(e){await fs.rm(dir,{recursive:true,force:true});return send(400,{error:e.message})}
    }
    let body='';for await(const d of req){body+=d;if(body.length>1e4)return send(400,{error:'Too long.'})}
    const o=JSON.parse(body||'{}')
    if(path==='/cancel'){const j=jobs.find(j=>j.id===o.id&&j.app===app);if(!j||!/waiting|rendering/.test(j.state))return send(404,{error:'That picture is not in the queue.'});const live=j.state==='rendering';j.state='cancelled';if(live)j.child?.kill();else await fs.rm(j.dir,{recursive:true,force:true});return send(200,view(j))}
    if(path==='/rename'){const title=text(o.title,90);if(!title)return send(400,{error:'Type a name.'});await update(app,l=>l.map(q=>q.id===o.id?{...q,title}:q));return send(200,{ok:true})}
    // Removed pictures move to renders/removed, so a slip can be undone by hand.
    if(path==='/remove'){const q=(await gallery(app)).find(q=>q.id===o.id);if(!q)return send(404,{error:'That picture is not in the gallery.'});await update(app,l=>l.filter(k=>k.id!==o.id));await fs.mkdir(join(app.out,'removed'),{recursive:true})
      for(const f of new Set([q.file,q.thumb]))if(f===basename(f))await fs.rename(join(app.out,f),join(app.out,'removed',f)).catch(()=>{});return send(200,{ok:true})}
    send(404,{error:'Not found.'})
  }catch(e){send(400,{error:e.message})}
})
server.on('error',e=>{console.error(e.code==='EADDRINUSE'?`Port ${PORT} is in use. The render server may already be running.`:e.message);process.exit(1)})
server.listen(PORT,'127.0.0.1',()=>{console.log(`Render server ready on http://127.0.0.1:${PORT}`);for(const a of apps.values())console.log(`  ${a.name}: ${a.origins.join(', ')}`)})
for(const s of ['SIGINT','SIGTERM'])process.on(s,async()=>{running?.child?.kill();for(const j of jobs)await fs.rm(j.dir,{recursive:true,force:true}).catch(()=>{});process.exit(0)})
