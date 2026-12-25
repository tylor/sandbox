// Real-time walkthrough of a room whose light was baked in Blender Cycles.
// Baked sheets hold all diffuse light; reflections come from one cube captured
// here at load; Blender's own colour transform is applied last as a 3D table.
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {DRACOLoader} from 'three/addons/loaders/DRACOLoader.js'
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js'

const $=id=>document.getElementById(id)
const query=new URLSearchParams(location.search)
const base='scene/'
// Metres, Y up. Blender's (x, y, z) is (x, z, -y) here.
const ROOM=new T.Box3(new T.Vector3(5.56,0,0),new T.Vector3(10.25,2.7,3.25))
const PROBE=new T.Vector3(7.9,1.2,1.75)
const GLASS=10.245,bulbs=[]
const canvas=$('view')
const renderer=new T.WebGLRenderer({canvas,antialias:false,powerPreference:'high-performance'})
renderer.toneMapping=T.NoToneMapping
renderer.info.autoReset=false
const scene=new T.Scene(),camera=new T.PerspectiveCamera(60,1,.03,400)

let done=0,total=0
const progress=promise=>{total++;return promise.then(v=>{done++;$('bar').style.transform=`scaleX(${done/total})`;return v})}
const get=url=>progress(fetch(url).then(r=>{if(!r.ok)throw Error(url+' '+r.status);return r}))
async function picture(name,{srgb=true,alpha=false,repeat=false}={}){
  const blob=await (await get(base+name)).blob()
  // Straight alpha and top-down rows, matching glTF texture coordinates.
  const image=await createImageBitmap(blob,{premultiplyAlpha:'none',colorSpaceConversion:'none'})
  const map=new T.Texture(image)
  map.flipY=false
  map.colorSpace=srgb?T.SRGBColorSpace:T.NoColorSpace
  map.anisotropy=8
  map.wrapS=map.wrapT=repeat?T.RepeatWrapping:T.ClampToEdgeWrapping
  map.needsUpdate=true
  return map
}

// Bend reflections so they line up with the walls instead of infinity.
function roomReflections(material){
  material.onBeforeCompile=shader=>{
    shader.uniforms.roomLow={value:ROOM.min};shader.uniforms.roomHigh={value:ROOM.max};shader.uniforms.probe={value:PROBE}
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vRoom;')
      .replace('#include <project_vertex>','#include <project_vertex>\nvRoom=(modelMatrix*vec4(transformed,1.)).xyz;')
    const mark='reflectVec = transformDirectionByInverseViewMatrix( reflectVec, viewMatrix );'
    const chunk=T.ShaderChunk.envmap_physical_pars_fragment
    if(!chunk.includes(mark))throw Error('Three.js changed its reflection shader')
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
  const info=await (await get(base+'scene.json')).json()
  const draco=new DRACOLoader().setDecoderPath('draco/')
  const names=Object.keys(info.sheets)
  const [gltf,table,back,front,...sheets]=await Promise.all([
    get(base+'room.glb').then(r=>r.arrayBuffer()).then(b=>new GLTFLoader().setDRACOLoader(draco).parseAsync(b,'')),
    picture('lut.png',{srgb:false}),picture('street-back.webp'),picture('street-front.webp',{alpha:true}),
    ...names.flatMap(n=>[picture(n+'.webp'),picture(n+'-rough.webp',{srgb:false})])
  ])
  const baked={}
  names.forEach((name,i)=>{
    baked[name]=roomReflections(new T.MeshStandardMaterial({name,color:0,emissive:0xffffff,emissiveMap:sheets[i*2],
      emissiveIntensity:info.sheets[name].peak,roughness:1,roughnessMap:sheets[i*2+1]}))
  })
  const additive=o=>roomReflections(new T.MeshStandardMaterial({color:0,roughness:.03,transparent:true,depthWrite:false,
    blending:T.AdditiveBlending,envMapIntensity:.5,...o}))
  gltf.scene.updateMatrixWorld(true)
  const meshes=[]
  gltf.scene.traverse(o=>{if(o.isMesh)meshes.push(o)})
  for(const o of meshes){
    const group=o.name in baked?o.name:o.parent.name in baked?o.parent.name:null
    const kind=o.material.name
    if(group)o.material=baked[group]
    else if(kind.startsWith('strokes'))o.material=new T.MeshBasicMaterial({color:o.material.color})
    else if(kind.startsWith('metal')){
      const {color,roughness}=o.material
      o.material=roomReflections(new T.MeshStandardMaterial({color,roughness,metalness:1,envMapIntensity:.5}))
    }else if(kind.startsWith('bulb')){
      o.material=new T.MeshBasicMaterial({color:new T.Color(18,15.8,10.3)})
      bulbs.push(o)
      // Their reflection in the window is a dim copy the same distance beyond the glass.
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
      o.material=additive({});o.renderOrder=2
    }
    o.matrixAutoUpdate=false
  }
  scene.add(gltf.scene)
  backing(meshes.filter(o=>o.material===baked.shell),baked.shell)
  street(info.street,back,front)
  capture()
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

// Bulbs hang beside the probe and would flood every reflection, so leave them out.
function capture(){
  for(const b of bulbs)b.visible=false
  const target=new T.WebGLCubeRenderTarget(512,{type:T.HalfFloatType,generateMipmaps:true,minFilter:T.LinearMipmapLinearFilter})
  const probe=new T.CubeCamera(.05,400,target)
  probe.position.copy(PROBE)
  scene.add(probe)
  const filter=new T.PMREMGenerator(renderer)
  // Twice, so metal shows up in the reflections too.
  for(let i=0;i<2;i++){
    scene.environment=scene.environment&&i?scene.environment:null
    if(i)scene.environment=filter.fromCubemap(target.texture).texture
    probe.update(renderer,scene)
  }
  scene.environment=filter.fromCubemap(target.texture).texture
  // Per-material strength only counts when the map is set on the material.
  scene.traverse(o=>{if(o.isMesh&&o.material.isMeshStandardMaterial)o.material.envMap=scene.environment})
  scene.remove(probe)
  for(const b of bulbs)b.visible=true
  target.dispose()
}

// Finish: soft glow around bright areas, then Blender's view transform.
let hdr,bloom,finish
const flat=new T.OrthographicCamera(-1,1,1,-1,0,1)
function finishing({info,table}){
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
    uniforms:{map:{value:null},lut:{value:lut},gain:{value:2**info.exposure}},
    vertexShader:'varying vec2 at;void main(){at=uv;gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`varying vec2 at;uniform sampler2D map;uniform mediump sampler3D lut;uniform float gain;
      float noise(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}
      void main(){vec3 c=max(texture2D(map,at).rgb*gain,exp2(-11.));
        vec3 k=clamp((log2(c)+11.)/18.,0.,1.);
        gl_FragColor=vec4(texture(lut,k*47./48.+.5/48.).rgb+(noise(gl_FragCoord.xy)-.5)/255.,1.);}`,
    depthTest:false,depthWrite:false}))
  finish.frustumCulled=false
}

// Where a person can stand: inside the walls, clear of furniture. Metres: x, z.
const TABLE=[6.75,1.1,9.55,2.42],ROUND=[[9.72,.62,.42],[9.95,2.95,.3]]
const clear=(x,z)=>x>5.95&&x<10&&z>.3&&z<3.02&&!(x>TABLE[0]&&x<TABLE[2]&&z>TABLE[1]&&z<TABLE[3])&&
  ROUND.every(([a,b,r])=>Math.hypot(x-a,z-b)>r)
const START={x:6.1505,z:3.02,y:1.5,dir:2.0,dip:.06}
const STILL={x:6.150530,z:3.08839,y:1.15,dir:Math.atan2(.8446919562,-.4703742282),dip:4*Math.PI/180}
const me={...START}
let comparing=false,dirty=true,last=0,width=0,height=0
const held=new Set(),KEYS={KeyW:'f',ArrowUp:'f',KeyS:'b',ArrowDown:'b',KeyA:'l',KeyD:'r',ArrowLeft:'tl',ArrowRight:'tr',KeyQ:'up',KeyE:'down',ShiftLeft:'duck',ShiftRight:'duck'}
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
  const p=comparing?STILL:me,aspect=width/height
  const y=comparing?p.y:p.y*(1-.4*crouch*(2-crouch))
  camera.position.set(p.x,y,p.z)
  camera.lookAt(p.x+Math.sin(p.dir)*Math.cos(p.dip),y-Math.sin(p.dip),p.z+Math.cos(p.dir)*Math.cos(p.dip))
  camera.aspect=aspect
  camera.fov=comparing?.9320130783580582*180/Math.PI:Math.max(48,Math.min(80,2*Math.atan(1/aspect)*180/Math.PI))
  camera.updateProjectionMatrix()
  renderer.info.reset()
  renderer.setRenderTarget(hdr)
  renderer.clear()
  renderer.render(scene,camera)
  bloom.renderToScreen=false
  bloom.render(renderer,null,hdr,0,false)
  finish.material.uniforms.map.value=hdr.texture
  renderer.setRenderTarget(null)
  renderer.render(finish,flat)
}
// A tap walks to that spot on the floor, or a few steps towards a wall.
let goal=null,crouch=0
function walkTo(clientX,clientY){
  const r=canvas.getBoundingClientRect()
  const ray=new T.Vector3((clientX-r.left)/r.width*2-1,1-(clientY-r.top)/r.height*2,.5).unproject(camera).sub(camera.position).normalize()
  const flat=Math.hypot(ray.x,ray.z)
  if(flat<.05)return
  let far=ray.y<0?camera.position.y*flat/-ray.y:Infinity
  if(far>6)far=1.5
  goal={x:me.x+ray.x/flat*far,z:me.z+ray.z/flat*far}
  $('hint').classList.add('gone')
  dirty=true
}
function approach(dt){
  const dx=goal.x-me.x,dz=goal.z-me.z,left=Math.hypot(dx,dz)
  const distance=Math.min(left,dt*Math.min(1.9,.35+left*3))
  if(left>.005){
    const x=me.x+dx/left*distance,z=me.z+dz/left*distance
    if(clear(x,me.z))me.x=x
    if(clear(me.x,z))me.z=z
  }
  if(dt>0&&left-Math.hypot(goal.x-me.x,goal.z-me.z)<distance*.1||left<=.005)goal=null
}
function frame(now){
  requestAnimationFrame(frame)
  const dt=Math.min(.05,(now-last)/1000);last=now
  if(!canvas.clientWidth)return
  const ducked=Number(held.has('duck'))
  if(crouch!==ducked){crouch=ducked?Math.min(1,crouch+dt/.16):Math.max(0,crouch-dt/.16);dirty=true}
  if(goal&&!comparing){approach(dt);dirty=true}
  if(held.size&&!comparing){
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
  draw()
  times.push(now)
  if(times.length>40)times.shift()
  if(times.length>20&&times.length%10===0)$('rate').textContent=Math.round(1000*(times.length-1)/(now-times[0]))+' fps'
}
addEventListener('keydown',e=>{const k=KEYS[e.code];if(k&&!e.metaKey&&!e.ctrlKey&&e.target.type!=='range'){held.add(k);$('hint').classList.add('gone');e.preventDefault()}})
addEventListener('keyup',e=>held.delete(KEYS[e.code]))
addEventListener('blur',()=>held.clear())
let drag,tap=null
canvas.onpointerdown=e=>{if(!comparing&&e.isPrimary&&e.button===0){drag=[e.clientX,e.clientY,e.pointerId];tap=e.pointerType==='mouse'?null:[e.clientX,e.clientY,e.timeStamp];canvas.setPointerCapture(e.pointerId)}}
canvas.onpointermove=e=>{
  if(drag?.[2]!==e.pointerId)return
  const k=2.6/width*Math.max(1,width/1100)
  me.dir+=(e.clientX-drag[0])*k;me.dip=Math.max(-1.3,Math.min(1.35,me.dip-(e.clientY-drag[1])*k))
  drag=[e.clientX,e.clientY,e.pointerId];dirty=true
  if(tap&&Math.hypot(e.clientX-tap[0],e.clientY-tap[1])>9)tap=null
}
canvas.onpointerup=e=>{if(tap&&drag?.[2]===e.pointerId&&e.timeStamp-tap[2]<400)walkTo(e.clientX,e.clientY)}
addEventListener('contextmenu',e=>{if(matchMedia('(pointer:coarse)').matches)e.preventDefault()})
canvas.onlostpointercapture=()=>{drag=null}
for(const b of document.querySelectorAll('[data-go]')){
  b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);held.add(b.dataset.go)}
  b.onlostpointercapture=()=>held.delete(b.dataset.go)
}
$('compare').onclick=()=>{
  comparing=!comparing
  if(comparing&&!$('still').src)$('still').src=base+'still.webp'
  document.body.classList.toggle('comparing',comparing)
  $('compare').textContent=comparing?'Back to walking':'Compare with the Blender render'
  held.clear();goal=null;dirty=true
}
$('wipe').oninput=e=>document.body.style.setProperty('--wipe',e.target.value+'%')
new ResizeObserver(()=>{dirty=true}).observe(canvas)

try{
  const loaded=await load()
  finishing(loaded)
  draw()
  document.body.classList.add('ready')
  requestAnimationFrame(frame)
  window.walkthrough={me,draw,renderer,scene,camera,START,STILL,bloom,clear,T,set:(o)=>{Object.assign(me,o);dirty=true},compare:v=>{if(comparing!==v)$('compare').click()}}
}catch(error){
  console.error(error)
  $('status').textContent='The room did not load. '+(location.protocol==='file:'?'Open it through a web server, not as a file.':'Reload to try again.')
}
