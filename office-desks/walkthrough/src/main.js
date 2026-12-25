// Real-time walkthrough of the office, whose light was baked in Blender Cycles.
// Baked sheets hold all diffuse light; reflections come from one cube per room,
// captured here at load; Blender's own colour transform is applied last as a 3D table.
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {DRACOLoader} from 'three/addons/loaders/DRACOLoader.js'
import {route,follow,length} from '../../studio.js'
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js'

const $=id=>document.getElementById(id)
const query=new URLSearchParams(location.search)
// The page asks for viewer.js?v=…, and every scene file gets the same stamp. See stamp.mjs.
const version=new URL(import.meta.url).search,at=name=>'scene/'+name+version
// Metres, Y up. Blender's (x, y, z) is (x, z, -y) here.
// Each room has a box its reflections bend to, and the spot they are captured from.
const room=(x0,z0,x1,z1,...at)=>({low:new T.Vector3(x0,0,z0),high:new T.Vector3(x1,2.7,z1),probe:new T.Vector3(...at)})
const main=room(-2,0,5.56,4.15,2.5,1.45,.75)
const ROOMS={board:room(5.56,0,10.25,3.25,7.9,1.2,1.75),main,sublet:{...room(-2,0,0,4.15,-.6,1.45,.6),high:main.high},
  hall:room(3.76,-1.15,9.38,0,6.2,1.4,-.57),kitchen:room(-.57,-4.4,1.3,0,.6,1.4,-1.9)}
ROOMS.beyond=ROOMS.board
const GLASS=10.245,bulbs=[]
const canvas=$('view')
const renderer=new T.WebGLRenderer({canvas,antialias:false,powerPreference:'high-performance'})
renderer.toneMapping=T.NoToneMapping
renderer.info.autoReset=false
const scene=new T.Scene(),camera=new T.PerspectiveCamera(60,1,.03,400)

let done=0,total=0
const progress=promise=>{total++;return promise.then(v=>{done++;$('bar').style.transform=`scaleX(${done/total})`;return v})}
// A few files at a time, each with another go or two: a weak connection drops some of a big burst.
const queue=[];let busy=0
function next(){while(busy<6&&queue.length){busy++;queue.shift()().finally(()=>{busy--;next()})}}
async function fetched(url,tries=4){
  for(let i=1;;i++){
    try{
      const r=await fetch(url)
      if(r.ok)return new Response(await r.arrayBuffer(),{headers:r.headers})
      if(r.status<500||i===tries)throw Object.assign(Error(url+' '+r.status),{final:true})
    }catch(error){if(error.final||i===tries)throw error}
    await new Promise(f=>setTimeout(f,300*2**i))
  }
}
const get=url=>progress(new Promise((yes,no)=>{queue.push(()=>fetched(url).then(yes,no));next()}))
const small=matchMedia('(pointer:coarse)').matches||query.has('small')
// Every room at full size needs over a gigabyte of graphics memory, too much for a phone. Phones get the
// copies from small.sh, unpacked one at a time.
let turn=Promise.resolve()
const alone=work=>small?turn=turn.then(work,work):work()
async function picture(name,{srgb=true,alpha=false,repeat=false}={}){
  const sheet=name.endsWith('.webp'),blob=await (await get(at((small&&sheet?'small-':'')+name))).blob()
  return alone(async()=>{
  // Straight alpha and top-down rows, matching glTF texture coordinates.
  const image=await createImageBitmap(blob,{premultiplyAlpha:'none',colorSpaceConversion:'none'})
  const map=new T.Texture(image)
  map.flipY=false
  map.colorSpace=srgb?T.SRGBColorSpace:T.NoColorSpace
  map.anisotropy=8
  map.wrapS=map.wrapT=repeat?T.RepeatWrapping:T.ClampToEdgeWrapping
  map.needsUpdate=true
  // Send it to the graphics chip now and let go of the unpacked copy.
  if(sheet){map.onUpdate=()=>image.close();renderer.initTexture(map)}
  return map
  })
}

// Bend reflections so they line up with the walls instead of infinity.
function roomReflections(material,where){
  const r=ROOMS[where]
  material.userData.room=where in ROOMS?where:'board'
  material.onBeforeCompile=shader=>{
    shader.uniforms.roomLow={value:r.low};shader.uniforms.roomHigh={value:r.high};shader.uniforms.probe={value:r.probe}
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vRoom;')
      .replace('#include <project_vertex>','#include <project_vertex>\nvRoom=(modelMatrix*vec4(transformed,1.)).xyz;')
    const mark='reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );'
    const chunk=T.ShaderChunk.envmap_physical_pars_fragment
    if(!chunk.includes(mark))throw Error('Three.js changed its reflection shader')
    // pack.py stores the square root of the light, so black cloth keeps its detail beside a lamp.
    const glow=T.ShaderChunk.emissivemap_fragment,read='totalEmissiveRadiance *= emissiveColor.rgb;'
    if(!glow.includes(read))throw Error('Three.js changed its emissive shader')
    shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',glow.replace(read,'totalEmissiveRadiance *= emissiveColor.rgb*emissiveColor.rgb;'))
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vRoom;uniform vec3 roomLow,roomHigh,probe;')
      .replace('#include <envmap_physical_pars_fragment>',chunk.replace(mark,mark+`
        if(all(greaterThan(vRoom,roomLow-.12))&&all(lessThan(vRoom,roomHigh+.12))){
          vec3 far=max((roomHigh-vRoom)/reflectVec,(roomLow-vRoom)/reflectVec);
          reflectVec=normalize(vRoom+reflectVec*max(0.,min(min(far.x,far.y),far.z))-probe);
        }`)
        // One probe cannot see that furniture blocks light low down, so fade it there.
        .replace(/(return envMapColor\.rgb \* envMapIntensity);/g,(all,line,at,text)=>text.lastIndexOf(line+';')===at?line+' * mix(.22,1.,smoothstep(.05,.95,vRoom.y));':all))
  }
  return material
}

async function load(){
  const walking=get(at('walk.json')).then(r=>r.json()).then(unpack)
  const info=await (await get(at('scene.json'))).json()
  const draco=new DRACOLoader().setDecoderPath('draco/')
  draco._loadLibrary=(url,type)=>get(url).then(r=>type==='text'?r.text():r.arrayBuffer())
  const names=Object.keys(info.sheets)
  const [gltf,table,back,front,...sheets]=await Promise.all([
    get(at('room.glb')).then(r=>r.arrayBuffer()).then(b=>new GLTFLoader().setDRACOLoader(draco).parseAsync(b,'')),
    picture('lut.png',{srgb:false}),picture('street-back.webp'),picture('street-front.webp',{alpha:true}),
    ...names.flatMap(n=>[picture(n+'.webp'),picture(n+'-rough.webp',{srgb:false})])
  ])
  const baked={}
  names.forEach((name,i)=>{
    baked[name]=roomReflections(new T.MeshStandardMaterial({name,color:0,emissive:0xffffff,emissiveMap:sheets[i*2],
      emissiveIntensity:info.sheets[name].peak,roughness:1,roughnessMap:sheets[i*2+1]}),name.split('-')[1]||'beyond')
  })
  const additive=(o,where)=>roomReflections(new T.MeshStandardMaterial({color:0,roughness:.03,transparent:true,depthWrite:false,
    blending:T.AdditiveBlending,envMapIntensity:.5,...o}),where)
  gltf.scene.updateMatrixWorld(true)
  const meshes=[]
  gltf.scene.traverse(o=>{if(o.isMesh)meshes.push(o)})
  for(const o of meshes){
    const group=o.name in baked?o.name:o.parent.name in baked?o.parent.name:null
    const kind=o.material.name
    const where=(/^[a-z]+-(\w+)/.exec(o.name)||/^[a-z]+-(\w+)/.exec(o.parent.name)||[])[1]?.replace(/_\d+$/,'')??'beyond'
    if(group)o.material=baked[group]
    else if(kind.startsWith('strokes'))o.material=new T.MeshBasicMaterial({color:o.material.color})
    else if(kind.startsWith('leaves')){
      const map=o.material.map,name=[o.name,o.parent.name].find(n=>n in info.leaves)
      map.anisotropy=8
      o.material=new T.MeshBasicMaterial({map,vertexColors:true,color:new T.Color().setScalar(info.leaves[name]),alphaTest:.4,side:T.DoubleSide})
    }
    else if(kind.startsWith('metal')){
      const {color,roughness}=o.material
      o.material=roomReflections(new T.MeshStandardMaterial({color,roughness,metalness:1,envMapIntensity:.5}),where)
    }else if(kind.startsWith('bulb')){
      o.material=new T.MeshBasicMaterial({color:new T.Color(18,15.8,10.3)})
      bulbs.push(o)
      // Their reflection in the window is a dim copy the same distance beyond the glass.
      if(where!=='board')continue
      const twin=new T.Group(),copy=new T.Mesh(o.geometry,new T.MeshBasicMaterial({color:new T.Color(1.1,.97,.63),side:T.DoubleSide}))
      copy.matrixAutoUpdate=false;copy.matrix.copy(o.matrixWorld)
      twin.scale.x=-1;twin.position.x=2*GLASS;twin.add(copy);scene.add(twin)
    }
    else if(/decal|Alarm/.test(kind)){
      const map=o.material.map
      map.anisotropy=8
      o.material=new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,side:T.DoubleSide,color:new T.Color().setScalar(kind.startsWith('Alarm')?.35:.62)})
      o.renderOrder=3
    }else{
      const tint=/^Water$/.test(kind)?.9:.96
      const dim=o.clone()                              // glass absorbs a little, then adds its reflection
      dim.material=new T.MeshBasicMaterial({color:new T.Color(tint*.98,tint,tint*.99),transparent:true,depthWrite:false,blending:T.MultiplyBlending,premultipliedAlpha:true})
      dim.renderOrder=1
      o.parent.add(dim)
      o.material=additive({},where);o.renderOrder=2
    }
    o.matrixAutoUpdate=false
  }
  scene.add(gltf.scene)
  backing(meshes.filter(o=>o.material===baked['shell-board']),baked['shell-board'])
  street(info.street,back,front)
  capture()
  meter()
  walk=await walking
  return {info,table}
}

// The shell has a hairline hole in the corner by the cube shelf. Close it from
// behind with a strip that takes its colour from the wall beside it.
function backing(shell,material){
  const beside=new T.Raycaster(new T.Vector3(9.9,.45,2.955),new T.Vector3(1,0,0)).intersectObjects(shell)[0]
  if(!beside)return
  const strip=new T.PlaneGeometry(.07,.66),uv=strip.attributes.uv
  for(let i=0;i<uv.count;i++)uv.setXY(i,beside.uv.x,beside.uv.y)
  const o=new T.Mesh(strip,material)
  o.rotation.y=-Math.PI/2
  o.position.set(beside.point.x+.004,.33,2.965)
  scene.add(o)
}

// Main Street is a pair of Cycles pictures projected back onto simple shapes.
function street(s,back,front){
  const at=([x,y,z])=>new T.Vector3(x,z,-y),eye=at(s.eye)
  const project=(map,peak,cut)=>new T.ShaderMaterial({
    uniforms:{map:{value:map},eye:{value:eye},size:{value:new T.Vector2(s.wide,s.high)},peak:{value:peak}},
    vertexShader:'varying vec3 at;void main(){vec4 p=modelMatrix*vec4(position,1.);at=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
    fragmentShader:`varying vec3 at;uniform sampler2D map;uniform vec3 eye;uniform vec2 size;uniform float peak;
      void main(){vec3 d=at-eye;vec2 uv=vec2(d.z,-d.y)/max(d.x,.05)/size*.5+.5;
        vec4 c=texture2D(map,uv);${cut?'if(c.a<.004||any(greaterThan(abs(uv-.5),vec2(.5))))discard;':''}
        gl_FragColor=vec4(c.rgb*peak,${cut?'c.a':'1.'});}`,
    transparent:cut,depthWrite:!cut,side:T.DoubleSide})
  const wall=project(back,s.backPeak,false)
  for(const {low,high} of s.shapes){
    const a=at(low),b=at(high),box=new T.Box3().setFromPoints([a,b]),size=box.getSize(new T.Vector3())
    const o=new T.Mesh(new T.BoxGeometry(size.x,size.y,size.z),wall)
    box.getCenter(o.position);scene.add(o)
  }
  // Past the modelled sky, carry its edge colours on.
  const dome=new T.Mesh(new T.BoxGeometry(1,200,500),wall)
  dome.position.set(90,60,0);scene.add(dome)
  const near=new T.Mesh(new T.PlaneGeometry(110,40),project(front,s.frontPeak,true))
  near.rotation.y=-Math.PI/2
  near.position.set(s.front,12,0)
  near.renderOrder=0
  scene.add(near)
}

let first
// Bulbs hang beside the probe and would flood every reflection, so leave them out.
function capture(){
  for(const b of bulbs)b.visible=false
  const target=new T.WebGLCubeRenderTarget(512,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter})
  const probe=new T.CubeCamera(.05,400,target)
  scene.add(probe)
  const filter=new T.PMREMGenerator(renderer),names=Object.keys(ROOMS).filter(n=>n!=='beyond'),shiny={}
  // Per-material strength only counts when the map is set on the material.
  scene.traverse(o=>{if(o.isMesh&&o.material.isMeshStandardMaterial){const r=o.material.userData.room;(shiny[r==='beyond'?'board':r]??=new Set()).add(o.material)}})
  // Twice, so metal shows up in the reflections too.
  for(let pass=0;pass<2;pass++){
    const maps=names.map(n=>{probe.position.copy(ROOMS[n].probe);probe.update(renderer,scene);return filter.fromCubemap(target.texture)})
    names.forEach((n,i)=>{for(const m of shiny[n]??[]){m.envMap=maps[i].texture;m.needsUpdate=true}})
    if(pass)for(const t of first)t.dispose();else first=maps
  }
  filter.dispose()
  scene.remove(probe)
  for(const b of bulbs)b.visible=true
  target.dispose()
}

// Set each room's brightness the way a phone camera would, by looking around it once.
function meter(){
  const w=64,h=40,target=new T.WebGLRenderTarget(w,h,{type:T.FloatType}),eye=new T.PerspectiveCamera(62,w/h,.05,400),px=new Float32Array(w*h*4)
  for(const [name,r] of Object.entries(ROOMS)){
    if(name==='beyond')continue
    const logs=[]
    eye.position.copy(r.probe)
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3
      eye.lookAt(eye.position.x+Math.sin(a),eye.position.y-.12,eye.position.z+Math.cos(a))
      renderer.setRenderTarget(target);renderer.clear();renderer.render(scene,eye)
      renderer.readRenderTargetPixels(target,0,0,w,h,px)
      for(let k=0;k<px.length;k+=4)logs.push(Math.log2(Math.max(1e-4,.2126*px[k]+.7152*px[k+1]+.0722*px[k+2])))
    }
    logs.sort((a,b)=>a-b)
    const kept=logs.slice(Math.floor(logs.length*.05),Math.floor(logs.length*.9))
    r.exposure=Math.max(-1,Math.min(3,Math.log2(.17)-kept.reduce((a,b)=>a+b,0)/kept.length))
  }
  renderer.setRenderTarget(null)
  target.dispose()
}
// Ease between rooms over about a metre.
function exposure(x,z){
  let sum=0,all=0
  for(const [name,r] of Object.entries(ROOMS)){
    if(name==='beyond')continue
    const far=Math.hypot(Math.max(r.low.x-x,0,x-r.high.x),Math.max(r.low.z-z,0,z-r.high.z)),k=Math.exp(-far/.25)
    sum+=r.exposure*k;all+=k
  }
  return sum/all
}

// Finish: soft glow around bright areas, then Blender's view transform.
let hdr,bloom,finish
const flat=new T.OrthographicCamera(-1,1,1,-1,0,1)
function finishing({table}){
  const N=48,c=new OffscreenCanvas(N*N,N).getContext('2d')
  c.drawImage(table.image,0,0)
  const from=c.getImageData(0,0,N*N,N).data,data=new Uint8Array(N*N*N*4)
  for(let b=0;b<N;b++)for(let g=0;g<N;g++)for(let r=0;r<N;r++){
    const i=4*((N-1-g)*N*N+b*N+r),o=4*((b*N+g)*N+r)    // the PNG is stored top row first
    data.set(from.subarray(i,i+4),o)
  }
  const lut=new T.Data3DTexture(data,N,N,N)
  lut.minFilter=lut.magFilter=T.LinearFilter
  lut.needsUpdate=true
  hdr=new T.WebGLRenderTarget(8,8,{type:T.HalfFloatType,samples:4})
  bloom=new UnrealBloomPass(new T.Vector2(8,8),.045,.7,2.5)
  finish=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:{map:{value:null},lut:{value:lut},gain:{value:1}},
    vertexShader:'varying vec2 at;void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`varying vec2 at;uniform sampler2D map;uniform mediump sampler3D lut;uniform float gain;
      float noise(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
      void main(){vec3 c=max(texture2D(map,at).rgb*gain,exp2(-11.));
        vec3 k=clamp((log2(c)+11.)/18.,0.,1.);
        gl_FragColor=vec4(texture(lut,k*47./48.+.5/48.).rgb+(noise(gl_FragCoord.xy)-.5)/255.,1.);}`,
    depthTest:false,depthWrite:false}))
  finish.frustumCulled=false
}

// Where a person can stand, from the planner's own rules. Rows of runs, blocked first.
let walk=null
function unpack({x,z,step,rows}){
  const wide=Math.max(...rows.map(r=>r.reduce((a,b)=>a+b,0))),free=new Uint8Array(wide*rows.length)
  rows.forEach((row,j)=>{let i=0;row.forEach((n,k)=>{if(k%2)free.fill(1,j*wide+i,j*wide+i+n);i+=n})})
  return (a,b)=>{const i=Math.round((a-x)/step),j=Math.round((b-z)/step);return i>=0&&i<wide&&j>=0&&j<rows.length&&free[j*wide+i]===1}
}
const clear=(x,z)=>!walk||walk(x,z)
// Places to jump to.
const PLACES={
  'Main Room':{x:.488,z:.504,y:1.5,dir:Math.atan2(.8261300825,.4003085499),dip:.1},
  Boardroom:{x:6.15,z:2.9,y:1.5,dir:2.0,dip:.06}}
const START=PLACES['Main Room']
const me={...START}
let zoom=1
// Start again where the last visit ended.
const SAVED='office.walkthrough.v1'
try{const o=JSON.parse(localStorage.getItem(SAVED));if(o&&['x','z','y','dir','dip','zoom'].every(k=>Number.isFinite(o[k]))){Object.assign(me,{x:o.x,z:o.z,y:Math.max(.25,Math.min(2.5,o.y)),dir:o.dir,dip:Math.max(-1.3,Math.min(1.35,o.dip))});zoom=Math.max(.6,Math.min(4,o.zoom))}}catch{}
let later=0
function keep(){clearTimeout(later);later=0;try{localStorage.setItem(SAVED,JSON.stringify({x:me.x,z:me.z,y:me.y,dir:me.dir,dip:me.dip,zoom}))}catch{}}
const soon=()=>{if(!later)later=setTimeout(keep,400)}
addEventListener('pagehide',()=>{if(later)keep()})
let dirty=true,last=0,width=0,height=0
const held=new Set(),KEYS={KeyW:'f',ArrowUp:'f',KeyS:'b',ArrowDown:'b',KeyA:'l',KeyD:'r',ArrowLeft:'tl',ArrowRight:'tr',KeyQ:'up',KeyE:'down'}
const times=[]
let sharp=Math.min(2,devicePixelRatio||1)
if(query.has('ratio'))sharp=+query.get('ratio')

function size(){
  const w=canvas.clientWidth,h=canvas.clientHeight
  if(w===width&&h===height&&renderer.getPixelRatio()===sharp)return
  width=w;height=h
  renderer.setPixelRatio(sharp)
  renderer.setSize(w,h,false)
  hdr.setSize(canvas.width,canvas.height)
  bloom.setSize(canvas.width/2,canvas.height/2)
}
function draw(){
  size()
  const p=me,aspect=width/height
  const y=p.y
  camera.position.set(p.x,y,p.z)
  camera.lookAt(p.x+Math.sin(p.dir)*Math.cos(p.dip),y-Math.sin(p.dip),p.z+Math.cos(p.dir)*Math.cos(p.dip))
  camera.aspect=aspect
  camera.fov=2*Math.atan(Math.tan(Math.max(48,Math.min(80,2*Math.atan(1/aspect)*180/Math.PI))*Math.PI/360)/zoom)*180/Math.PI
  camera.updateProjectionMatrix()
  renderer.info.reset()
  renderer.setRenderTarget(hdr)
  renderer.clear()
  renderer.render(scene,camera)
  bloom.renderToScreen=false
  bloom.render(renderer,null,hdr,0,false)
  finish.material.uniforms.map.value=hdr.texture
  finish.material.uniforms.gain.value=2**exposure(p.x,p.z)
  renderer.setRenderTarget(null)
  renderer.render(finish,flat)
}
// Walk to the spot under the pointer, or as near to it as someone can stand, going around things.
let goal=null
const caster=new T.Raycaster()
function walkTo(clientX,clientY){
  const r=canvas.getBoundingClientRect(),at=new T.Vector2((clientX-r.left)/r.width*2-1,1-(clientY-r.top)/r.height*2)
  caster.setFromCamera(at,camera)
  const ray=caster.ray.direction,flat=Math.hypot(ray.x,ray.z)
  if(flat<.02)return
  const hit=caster.intersectObjects(scene.children,true).find(h=>h.object.visible&&!(h.object.material.transparent&&h.object.material.opacity<.4))
  let far=hit?Math.hypot(hit.point.x-me.x,hit.point.z-me.z):ray.y<0?camera.position.y*flat/-ray.y:Infinity
  if(far>15||!hit&&far>6)far=1.5
  if(hit&&hit.point.y>.06)far=Math.max(0,far-.18)
  goal=route(me,me.x+ray.x/flat*far,me.z+ray.z/flat*far,clear,.06)
  dirty=true
}
const approach=dt=>{goal=follow(me,goal,dt*Math.min(1.9,.35+length(me,goal)*3),clear,.06)}
// The slider runs on a log scale, so the normal view sits between wide and close.
function setZoom(v){
  zoom=Math.max(.6,Math.min(4,v));$('lens').value=Math.log2(zoom)
  const t=zoom===1?'Normal':zoom.toFixed(1)+'×';$('normal').textContent=t;$('normal').disabled=zoom===1;$('lens').setAttribute('aria-valuetext',t)
  soon();dirty=true
}
$('lens').oninput=e=>{const v=2**+e.target.value;setZoom(Math.abs(v-1)<.06?1:v)}
$('lens').onpointerup=()=>canvas.focus()
$('normal').onclick=()=>{setZoom(1);canvas.focus()}
let stick=false,rest=0
canvas.onwheel=e=>{
  e.preventDefault()
  clearTimeout(rest);rest=setTimeout(()=>{stick=false},260);if(stick)return
  // Scrolling back stops at the normal view. Pause, then scroll again to go past it.
  const n=zoom*Math.exp(-e.deltaY*(e.deltaMode?16:1)*(e.ctrlKey?6:1)*.0012)
  if(zoom!==1&&((zoom-1)*(n-1)<0||Math.abs(n-1)<.004)){stick=true;setZoom(1)}else setZoom(n)
}
function frame(now){
  requestAnimationFrame(frame)
  const dt=Math.min(.05,(now-last)/1000);last=now
  if(!canvas.clientWidth)return
  if(goal){approach(dt);dirty=true}
  if(held.size){
    me.y=Math.max(.25,Math.min(2.5,me.y+(held.has('up')-held.has('down'))*dt*.7))
    const turn=held.has('tl')-held.has('tr');me.dir+=turn*dt*1.7
    const f=held.has('f')-held.has('b'),r=held.has('r')-held.has('l')
    if(f||r){
      goal=null
      const k=dt*1.35/Math.hypot(f,r),s=Math.sin(me.dir),c=Math.cos(me.dir)
      const dx=(f*s-r*c)*k,dz=(f*c+r*s)*k
      if(clear(me.x+dx,me.z))me.x+=dx
      if(clear(me.x,me.z+dz))me.z+=dz
    }
    dirty=true
  }
  if(!dirty){times.length=0;return}
  dirty=false
  soon()
  draw()
  times.push(now)
  if(times.length>40)times.shift()
  if(times.length>20&&times.length%10===0)$('rate').textContent=Math.round(1000*(times.length-1)/(now-times[0]))+' fps'
}
addEventListener('pointerdown',e=>{if(!e.target.closest('#hint'))$('hint').open=false})
addEventListener('keydown',e=>{if(e.key==='?'||e.key==='Escape'&&$('hint').open){$('hint').open=!$('hint').open;return}if(!e.metaKey&&!e.ctrlKey&&!e.altKey&&(e.code==='KeyF'||e.code==='Escape'&&document.documentElement.classList.contains('bare'))&&parent!==window){parent.officeFull?.();e.preventDefault();return}const k=KEYS[e.code];if(k&&!e.metaKey&&!e.ctrlKey&&e.target.type!=='range'){held.add(k);e.preventDefault()}})
addEventListener('keyup',e=>held.delete(KEYS[e.code]))
addEventListener('blur',()=>held.clear())
let drag,tap=null
canvas.onpointerdown=e=>{if(e.isPrimary&&e.button===0){drag=[e.clientX,e.clientY,e.pointerId];tap=e.pointerType==='mouse'?null:[e.clientX,e.clientY,e.timeStamp];canvas.setPointerCapture(e.pointerId)}}
canvas.onpointermove=e=>{
  if(drag?.[2]!==e.pointerId)return
  const k=2.6/width*Math.max(1,width/1100)/zoom
  me.dir+=(e.clientX-drag[0])*k;me.dip=Math.max(-1.3,Math.min(1.35,me.dip-(e.clientY-drag[1])*k))
  drag=[e.clientX,e.clientY,e.pointerId];dirty=true
  if(tap&&Math.hypot(e.clientX-tap[0],e.clientY-tap[1])>9)tap=null
}
canvas.onpointerup=e=>{if(tap&&drag?.[2]===e.pointerId&&e.timeStamp-tap[2]<400)walkTo(e.clientX,e.clientY)}
canvas.ondblclick=e=>{walkTo(e.clientX,e.clientY)}
addEventListener('contextmenu',e=>{if(matchMedia('(pointer:coarse)').matches)e.preventDefault()})
canvas.onlostpointercapture=()=>{drag=null}
for(const b of document.querySelectorAll('[data-go]')){
  b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);held.add(b.dataset.go)}
  b.onlostpointercapture=()=>held.delete(b.dataset.go)
}
for(const name of Object.keys(PLACES)){
  const b=document.createElement('button');b.textContent=name
  b.onclick=()=>{Object.assign(me,PLACES[name]);setZoom(1);settle();goal=null;dirty=true;canvas.focus()}
  $('places').append(b)
}
// Step to the nearest free spot if a place turns out to be blocked.
function settle(){
  if(clear(me.x,me.z))return
  for(let r=.05;r<2;r+=.05)for(let a=0;a<24;a++){const x=me.x+Math.cos(a*.2618)*r,z=me.z+Math.sin(a*.2618)*r;if(clear(x,z)){me.x=x;me.z=z;return}}
}
new ResizeObserver(()=>{dirty=true}).observe(canvas)

try{
  const loaded=await load()
  settle()
  setZoom(zoom)
  finishing(loaded)
  draw()
  document.body.classList.add('ready')
  requestAnimationFrame(frame)
  window.walkthrough={walkTo,goal:()=>goal,setZoom,zoom:()=>zoom,exposure,PLACES,ROOMS,me,draw,renderer,scene,camera,START,bloom,clear,T,set:(o)=>{Object.assign(me,o);dirty=true}}
}catch(error){
  console.error(error)
  $('status').textContent='The room did not load. '+(location.protocol==='file:'?'Open it through a web server, not as a file.':'Reload to try again.')
}
