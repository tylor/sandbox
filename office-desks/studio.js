// The camera and the picture gallery both planners share. The home planner bundles this file.
// The office planner loads a copy of it (render-server/copy.sh keeps the copy current).
//
// optics() bends the planner's own camera: straight verticals, and a real lens blur when it is still.
// studio() draws the camera panel, the frame over the view, the gallery, and talks to the render server.

const LOCAL=/^(127\.0\.0\.1|localhost)$/.test(location.hostname),SERVER='http://127.0.0.1:8450'
const LONG=36                      // mm, the long side of a full-frame sensor
const SHAPES=[['3:2',1.5],['16:9',16/9],['1:1',1],['4:5',.8],['2:3',2/3],['9:16',9/16]],LENSES=[24,35,50,85],STOPS=[0,8,4,2.8,1.8,1.2]
const QUALITY=[['quick','Quick','900 px'],['good','Good','1800 px'],['best','Best','3000 px']]
const HEIGHTS=[[60,'Low'],[115,'Seated'],[155,'Standing'],[220,'High']]
// Contrast, colour and a lift of the shadows. Warmth goes on last, so it can tint black and white too.
// Name, contrast, colour, lift, then a tint: how much of red, green and blue, and what is added to each.
const LOOKS=[['natural','Natural',1,1,0],['rich','Rich',1.12,1.16,0],['soft','Soft',.86,.9,.03],['film','Colour film',1.2,1.2,.015,[1.01,1.02,.9],[.012,.02,.02]],['muted','Muted',1.04,.4,0,[1,.99,.96],[0,0,.01]],['mono','Black and white',1.1,0,0],['noir','Noir',1.55,0,-.05]]
const TWIST=[0,1.6,4]
// One-tap starting points. They leave the lens, the height and where you stand alone.
const PLAIN={tilt:0,motion:0,flash:false,grain:0,look:'natural',warm:0,fstop:0}
const STYLES=[['plain','Straight',PLAIN],['snap','Flash snapshot',{...PLAIN,aspect:.8,tilt:9,flash:true,grain:1,look:'rich'}],['film','Colour film',{...PLAIN,aspect:.8,tilt:-8,grain:1,look:'film',warm:.1}],
  ['noir','Noir',{...PLAIN,aspect:.8,tilt:14,flash:true,grain:2,look:'noir'}],['spin','Long exposure',{...PLAIN,aspect:.8,tilt:-10,motion:2,grain:1,look:'muted'}]]
function gradeOf(look,warm){
  const [,,c,s,up,gain=[1,1,1],plus=[0,0,0]]=LOOKS.find(l=>l[0]===look)||LOOKS[0],L=[.2126,.7152,.0722],W=[1+.13*warm,1+.01*warm,1-.2*warm].map((v,i)=>v*gain[i])
  return look==='natural'&&!warm?null:W.flatMap((w,i)=>[...L.map((l,j)=>w*c*(l*(1-s)+(i===j?s:0))),w*((1-c)/2+up)+plus[i]]).map(v=>+v.toFixed(5))
}
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v)),metres=v=>v<10?v.toFixed(1)+' m':v<100?Math.round(v)+' m':'far away'

// `unit` is how many scene units make a metre. `paint` draws the scene once with the camera as it stands.
// `pick(x,y)` gives the point in the scene under a spot on the page, or null.
export function optics(T,{renderer,scene,camera,canvas,unit=1,paint,pick,draw}){
  const o={on:false,level:false,fstop:0,point:null,aspect:1.5,ev:0,shift:0,tilt:0,motion:0,flash:false}
  let run=0,timer=0,targets=null,quad=null,flash=null
  const v=()=>new T.Vector3()
  o.ahead=()=>v().setFromMatrixColumn(camera.matrixWorld,2).negate()
  // The part of the view that will be in the picture, in page pixels from the canvas corner.
  o.frame=()=>{const W=canvas.clientWidth,H=canvas.clientHeight,h=Math.min(H-Math.min(130,H*.24),(W-Math.min(48,W*.06))/o.aspect),w=h*o.aspect;return{x:(W-w)/2,y:(H-h)/2,w,h}}
  const half=()=>1/camera.projectionMatrix.elements[5]*o.frame().h/canvas.clientHeight
  o.fov=()=>2*Math.atan(half())*180/Math.PI
  o.mm=()=>LONG/2/(half()*Math.max(1,o.aspect))
  o.focus=()=>{
    let p=o.point;if(!p){const b=canvas.getBoundingClientRect();p=pick(b.left+b.width/2,b.top+b.height/2)}
    return p?clamp(v().copy(p).sub(camera.position).dot(o.ahead())/unit,.1,60):8
  }
  // Nearest and furthest sharp distance, using the usual .03 mm circle for full frame.
  o.range=(s=o.focus())=>{if(!o.fstop)return[0,Infinity];const f=o.mm()/1000,H=f*f/(o.fstop*.00003)+f;return[H*s/(H+s-f),s>=H?Infinity:H*s/(H-s+f)]}
  // Call this just before the planner draws, once its camera is in place.
  o.adjust=()=>{
    o.shift=0;run++;clearTimeout(timer);if(flash)flash.visible=o.on&&o.flash;if(!o.on)return
    if(o.level&&!o.tilt)upright();else if(o.tilt){camera.rotateZ(-o.tilt*Math.PI/180);camera.updateMatrixWorld()}
    if(o.flash)strobe()
  }
  // A bare bulb just beside the lens, for hard shadows.
  function strobe(){
    if(!flash){flash=new T.PointLight('#fff7ed',7*unit*unit,14*unit,2);flash.castShadow=true;flash.shadow.mapSize.set(1024,1024);flash.shadow.camera.near=.12*unit;flash.shadow.camera.far=14*unit;flash.shadow.bias=-.004;flash.shadow.normalBias=.004*unit;scene.add(flash)}
    camera.updateMatrixWorld();flash.position.set(.11*unit,.13*unit,0).applyMatrix4(camera.matrixWorld);flash.updateMatrixWorld();renderer.shadowMap.needsUpdate=true
  }
  function upright(){
    camera.updateMatrixWorld();const a=o.ahead(),t=-a.y/Math.max(1e-6,Math.hypot(a.x,a.z));if(Math.abs(t)>.8)return
    camera.lookAt(camera.position.x+a.x,camera.position.y,camera.position.z+a.z);camera.updateMatrixWorld()
    const e=camera.projectionMatrix.elements;e[9]=-e[5]*t;camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();o.shift=-t
  }
  // And this just after. Once the view has been still for a moment, the blur is drawn.
  o.settle=()=>{if(o.on&&(o.fstop||o.motion))timer=setTimeout(soft,180)}
  o.stop=()=>{run++;clearTimeout(timer)}
  function make(w,h){
    if(targets&&targets[0].width===w&&targets[0].height===h)return
    targets?.forEach(t=>t.dispose());targets=[0,1].map(i=>new T.WebGLRenderTarget(w,h,{type:1016,depthBuffer:!i}))
    if(quad)return
    const vertexShader='varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}',uniforms=()=>({map:{value:null},gain:{value:1}}),same={vertexShader,depthTest:false,depthWrite:false}
    const add=new T.ShaderMaterial({...same,uniforms:uniforms(),blending:2,transparent:true,premultipliedAlpha:true,toneMapped:false,fragmentShader:'uniform sampler2D map;uniform float gain;varying vec2 vUv;void main(){gl_FragColor=min(texture2D(map,vUv),vec4(40.))*gain;}'})
    const show=new T.ShaderMaterial({...same,uniforms:uniforms(),blending:0,fragmentShader:'uniform sampler2D map;uniform float gain;varying vec2 vUv;void main(){vec4 c=texture2D(map,vUv)*gain;gl_FragColor=vec4(c.rgb/max(c.a,.0001),min(c.a,1.));\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\ngl_FragColor.rgb*=gl_FragColor.a;}'})
    const mesh=new T.Mesh(new T.PlaneGeometry(2,2),add),scene=new T.Scene();mesh.frustumCulled=false;scene.add(mesh)
    quad={add,show,go(m,map,gain){mesh.material=m;m.uniforms.map.value=map;m.uniforms.gain.value=gain;renderer.render(scene,camera)}}
  }
  // The scene drawn from many points across the lens opening, all agreeing at the focus distance.
  function soft(){
    if(!o.on||!o.fstop&&!o.motion||!canvas.clientWidth)return
    const id=++run,N=64,s=o.focus()*unit,R=o.fstop?o.mm()/1000/(2*o.fstop)*unit:0,spin=TWIST[o.motion]*Math.PI/180,w=canvas.width,h=canvas.height;make(w,h)
    const [one,sum]=targets,keep=renderer.autoClear;let n=0
    const step=()=>{
      if(id!==run)return
      const P=camera.projectionMatrix.clone(),I=camera.projectionMatrixInverse.clone(),at=camera.position.clone(),facing=camera.quaternion.clone(),x=v().setFromMatrixColumn(camera.matrixWorld,0),y=v().setFromMatrixColumn(camera.matrixWorld,1),e=camera.projectionMatrix.elements
      try{
        for(let end=Math.min(N,n+4);n<end;n++){
          const r=R*Math.sqrt((n+.5)/N),a=n*2.39996,dx=r*Math.cos(a),dy=r*Math.sin(a)
          if(spin){camera.quaternion.copy(facing);camera.rotateZ(((n*.6180)%1-.5)*spin);camera.updateMatrixWorld();x.setFromMatrixColumn(camera.matrixWorld,0);y.setFromMatrixColumn(camera.matrixWorld,1)}
          camera.position.copy(at).addScaledVector(x,dx).addScaledVector(y,dy)
          e[8]=P.elements[8]-P.elements[0]*dx/s+((n*.7549)%1-.5)*2/w;e[9]=P.elements[9]-P.elements[5]*dy/s+((n*.5698)%1-.5)*2/h
          renderer.setRenderTarget(one);renderer.autoClear=true;paint()
          renderer.setRenderTarget(sum);renderer.autoClear=n===0;quad.go(quad.add,one.texture,1/N)
        }
      }finally{camera.position.copy(at);camera.quaternion.copy(facing);camera.projectionMatrix.copy(P);camera.projectionMatrixInverse.copy(I);camera.updateMatrixWorld();renderer.autoClear=true;renderer.setRenderTarget(null)}
      // Wait until the picture is smooth enough to replace the sharp one.
      if(n>=16)quad.go(quad.show,sum.texture,N/n)
      renderer.autoClear=keep;if(n<N)requestAnimationFrame(step)
    }
    step()
  }
  return o
}

// Finds a point in the scene by drawing how far away everything is, for planners without a raycaster.
// Tints the selected piece by drawing its visible surfaces once more, just in front.
// A new selection shows strongly, then fades so the piece's own colours can be judged.
// Each part is {mesh}, or {mesh,start,end} for the corners that belong to it in a joined mesh.
export function highlight(T,scene,draw){
  const g=new T.Group(),m=new T.MeshBasicMaterial({color:'#27e09a',transparent:true,opacity:.34,depthWrite:false,side:2,toneMapped:false,polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-4}),made=[];let timer=0;scene.add(g)
  const hide=()=>{g.clear();for(const q of made.splice(0))q.dispose()}
  return{hide,show(parts,fresh){
    hide();if(fresh){m.opacity=.34;clearTimeout(timer);timer=setTimeout(()=>{m.opacity=.09;draw()},900)}
    for(const {mesh,start,end} of parts){
      let q=mesh.geometry
      if(end!==undefined){const ix=q.index,own=[];if(ix){for(let i=0;i<ix.count;i++){const v=ix.getX(i);if(v>=start&&v<end)own.push(v)}}else for(let i=start;i<end;i++)own.push(i)
        const cut=new T.BufferGeometry();cut.setAttribute('position',q.attributes.position);cut.setIndex(own);q=cut;made.push(cut)}
      const o=mesh.isInstancedMesh?new T.InstancedMesh(q,m,mesh.count):new T.Mesh(q,m);if(mesh.isInstancedMesh)o.instanceMatrix=mesh.instanceMatrix
      o.matrixAutoUpdate=false;o.matrix.copy(mesh.matrixWorld);o.frustumCulled=false;o.renderOrder=5;g.add(o)}
    g.updateMatrixWorld(true)}}
}

export function depthPick(T,{renderer,scene,camera,canvas,unit=1}){
  const far=80*unit,material=new T.ShaderMaterial({side:2,uniforms:{far:{value:far}},toneMapped:false,vertexShader:'varying float d;void main(){vec4 p=modelViewMatrix*vec4(position,1.);d=-p.z;gl_Position=projectionMatrix*p;}',
    fragmentShader:'uniform float far;varying float d;void main(){vec3 k=fract(clamp(d/far,0.,.99999)*vec3(1.,255.,65025.));gl_FragColor=vec4(k-vec3(k.yz/255.,0.),1.);}'})
  let target
  return(x,y)=>{
    const b=canvas.getBoundingClientRect(),w=Math.ceil(b.width/2),h=Math.ceil(b.height/2),hidden=[];if(!w||!h)return null
    if(target?.width!==w||target?.height!==h){target?.dispose();target=new T.WebGLRenderTarget(w,h)}
    scene.traverse(o=>{const m=o.material;if(o.isMesh&&o.visible&&!Array.isArray(m)&&m.transparent&&(m.opacity<.4||!m.depthWrite)){hidden.push(o);o.visible=false}})
    const px=new Uint8Array(4),was=renderer.getRenderTarget(),over=scene.overrideMaterial
    try{scene.overrideMaterial=material;renderer.setRenderTarget(target);renderer.clear();renderer.render(scene,camera);renderer.readRenderTargetPixels(target,Math.min(w-1,Math.floor((x-b.left)/2)),Math.max(0,h-1-Math.floor((y-b.top)/2)),1,1,px)}
    finally{scene.overrideMaterial=over;renderer.setRenderTarget(was);for(const o of hidden)o.visible=true}
    if(!px[3])return null
    const d=(px[0]/255+px[1]/65025+px[2]/16581375)*far,dir=new T.Vector3((x-b.left)/b.width*2-1,1-(y-b.top)/b.height*2,.5).unproject(camera).sub(camera.position),ahead=new T.Vector3().setFromMatrixColumn(camera.matrixWorld,2).negate()
    return camera.position.clone().addScaledVector(dir,d/dir.dot(ahead))
  }
}

// The way to a spot on foot: flood outward over everywhere that can be reached, then straighten the way back.
// Gives a list of points, or null. Goes as near as it can when the spot itself is taken. G is the grid, in scene units.
export function route(me,x,z,free,G=6){
  const key=(i,j)=>i*4096+j,from=new Map([[key(2048,2048),-1]]),queue=[[2048,2048]],at=(i,j)=>[me.x+(i-2048)*G,me.z+(j-2048)*G];let best=[2048,2048],near=Infinity
  for(let n=0;n<queue.length&&n<60000;n++){const [i,j]=queue[n],[a,b]=at(i,j),d=Math.hypot(a-x,b-z);if(d<near-G/600){near=d;best=[i,j]}if(d<G*.71)break
    for(const [p,q] of [[1,0],[-1,0],[0,1],[0,-1]]){const k=key(i+p,j+q);if(!from.has(k)&&free(...at(i+p,j+q))){from.set(k,key(i,j));queue.push([i+p,j+q])}}}
  const path=[];for(let k=key(...best);k!==-1;k=from.get(k)){const [a,b]=at(Math.floor(k/4096),k%4096);path.push({x:a,z:b})}path.reverse()
  if(near<G&&free(x,z))path.push({x,z})
  const clear=(a,b)=>{const n=Math.ceil(Math.hypot(b.x-a.x,b.z-a.z)/(G/3));for(let i=1;i<=n;i++)if(!free(a.x+(b.x-a.x)*i/n,a.z+(b.z-a.z)*i/n))return false;return true}
  const out=[];for(let i=0;i<path.length-1;){let j=path.length-1;while(j>i+1&&!clear(path[i],path[j]))j--;out.push(path[j]);i=j}
  return out.length?out:null
}
// Take one step of `go` along a route, easing off near the end. Gives what is left of the route, or null.
export function follow(me,goal,go,free,G=6){
  while(goal&&go>0){const q=goal[0],dx=q.x-me.x,dz=q.z-me.z,left=Math.hypot(dx,dz),step=Math.min(left,go),X=me.x+dx/(left||1)*step,Z=me.z+dz/(left||1)*step
    if(free(X,Z)){me.x=X;me.z=Z}else{if(free(X,me.z))me.x=X;if(free(me.x,Z))me.z=Z}
    go-=step;const now=Math.hypot(q.x-me.x,q.z-me.z);if(now<=G/10){goal.shift();if(!goal.length)return null}else if(step>G/600&&left-now<step*.1)return null;else break}
  return goal
}
export const length=(me,goal)=>goal.reduce((d,q,i)=>d+Math.hypot(q.x-(i?goal[i-1].x:me.x),q.z-(i?goal[i-1].z:me.z)),0)

const CSS=`
.st-frame{position:absolute;pointer-events:none;border:1px solid #fffc;box-shadow:0 0 0 9999px #15181799;overflow:visible}
.st-frame.thirds::before,.st-frame.thirds::after{content:'';position:absolute;border:0 solid #fff8}.st-frame.thirds::before{inset:0 33.333%;border-width:0 1px}.st-frame.thirds::after{inset:33.333% 0;border-width:1px 0}
.st-grain{position:absolute;inset:0}.st-foot{position:sticky;bottom:-14px;margin:0 -16px -14px;padding:10px 16px 14px;background:#fff;border-top:1px solid #0001}
.st-dot{position:absolute;width:26px;height:26px;margin:-13px 0 0 -13px;border:1.5px solid #ffd27a;border-radius:4px;box-shadow:0 0 0 1px #0005;pointer-events:none}
.st-clip{position:absolute;inset:0;overflow:hidden;pointer-events:none}
.st-panel{padding:14px 16px;font-size:14px;line-height:1.4}.st-panel h2{margin:0;font-size:15px}.st-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}
.st-panel fieldset{border:0;margin:0 0 14px;padding:0;min-width:0}.st-panel legend,.st-label{display:block;padding:0;margin:0 0 5px;font-size:13px;opacity:.75}
.st-set{display:flex;flex-wrap:wrap;gap:5px}.st button,.st-panel button{font:inherit;font-size:13px;color:inherit;border:1px solid #0002;background:#fff;border-radius:7px;padding:5px 9px;min-height:32px;cursor:pointer}
.st button:hover,.st-panel button:hover{border-color:#2f6b57}.st button:disabled,.st-panel button:disabled{opacity:.45;cursor:default}.st-panel button[aria-pressed=true],.st-panel button[aria-pressed=true]:not(:disabled):hover{background:#2f6b57;border-color:#2f6b57;color:#fff}
.st-panel button.st-go,.st-panel button.st-go:not(:disabled):hover{background:#2f6b57;border-color:#2f6b57;color:#fff;font-weight:600;min-height:40px;width:100%;font-size:14px}
.st-panel input[type=text],.st input[type=text]{font:inherit;width:100%;box-sizing:border-box;border:1px solid #0003;border-radius:6px;padding:6px 8px;min-height:34px;background:#fff;color:inherit}.st-panel input[type=range]{width:100%;margin:0;accent-color:#2f6b57}
.st-note{font-size:13px;opacity:.8;margin:6px 0 0}.st-bad{color:#b3362b;opacity:1}.st-check{display:flex;gap:8px;align-items:center;margin-bottom:14px}
.st code,.st-panel code{font:12px ui-monospace,monospace;background:#0000000d;border-radius:4px;padding:2px 5px;user-select:all;overflow-wrap:anywhere}
.st{position:absolute;inset:0;overflow:auto;padding:20px;box-sizing:border-box;font-size:14px;line-height:1.4;color:#26302c;background:#faf8f3}
.st-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,290px),1fr));gap:20px 16px;margin:0}
.st .st-card{display:block;width:100%;height:auto;padding:0;border:0;background:none;text-align:left;border-radius:8px}.st-card img{display:block;width:100%;aspect-ratio:3/2;object-fit:cover;border-radius:8px;background:#e6e0d4}.st-card:hover img{filter:brightness(1.05)}
.st-card b{display:block;margin-top:7px;font-size:14px;font-weight:600}.st-card small{font-size:13px;opacity:.72}
.st-jobs:not(:empty){margin-bottom:20px;display:grid;gap:8px}.st-job{display:flex;gap:12px;align-items:center;flex-wrap:wrap;background:#fff;border:1px solid #0002;border-radius:8px;padding:9px 12px}.st-job progress{flex:1;min-width:90px;height:6px;accent-color:#2f6b57}
.st-top{margin:0 0 16px;font-size:13px}.st dialog{border:0;padding:0;margin:0;width:100vw;height:100dvh;max-width:none;max-height:none;background:#161917;color:#f4f1ea}.st dialog[open]{display:grid;grid-template-rows:minmax(0,1fr) auto}
.st-big{width:100%;height:100%;object-fit:contain;min-height:0}.st-bar{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;padding:12px 16px}.st-bar div{margin-right:auto;min-width:160px}.st-bar b{display:block}.st-bar small{opacity:.75}
.st-bar button,.st-bar a{font:inherit;font-size:13px;color:#f4f1ea!important;background:#2a2f2c!important;border:1px solid #fff3!important;border-radius:7px;padding:6px 11px;text-decoration:none;min-height:34px;box-sizing:border-box}.st-bar input{color:#26302c}
.st :focus-visible,.st-panel :focus-visible{outline:2px solid #2f6b57;outline-offset:2px}.st dialog :focus-visible{outline-color:#ffd27a}`

const h=(tag,props={},...kids)=>{const e=document.createElement(tag);for(const [k,v] of Object.entries(props))k.startsWith('aria-')||k==='role'?e.setAttribute(k,v):e[k]=v;e.append(...kids.filter(k=>k!=null));return e}

// app: {lights:[[key,name]…], light(), setLight(key), height(), setHeight(cm), title(), place(), layout(), pose(), go(pose,shot), scene(), lamps(), setLens(v), lens(), draw(), changed(on)}
export function studio(app,{over,panel,gallery}){
  document.head.append(h('style',{textContent:CSS}));gallery.classList.add('st');panel.classList.add('st-panel');panel.hidden=true
  const NS='http://www.w3.org/2000/svg',svg=document.createElementNS(NS,'svg'),tone=document.createElementNS(NS,'feColorMatrix'),filter=document.createElementNS(NS,'filter');svg.setAttribute('width',0);svg.setAttribute('height',0);svg.style.position='absolute';filter.id='st-grade';filter.setAttribute('color-interpolation-filters','sRGB');filter.setAttribute('x',0);filter.setAttribute('y',0);filter.setAttribute('width','100%');filter.setAttribute('height','100%');filter.append(tone);svg.append(filter);document.body.append(svg)
  let look=null,open=false,showing=false,up=null,jobs=[],busy=false,pics=null,timer=0,sending=false,note='',wrong='',quality='good',mood='natural',warm=0,thirds=false,grain=0,named='',seen=new Set()
  const clip=h('div',{className:'st-clip',hidden:true}),frame=h('div',{className:'st-frame'}),speckle=h('div',{className:'st-grain',hidden:true}),dot=h('div',{className:'st-dot',hidden:true});frame.append(speckle);clip.append(frame,dot);over.append(clip)
  const set=(name,list,on,pick)=>{const box=h('fieldset',{},h('legend',{textContent:name})),row=h('div',{className:'st-set'});for(const [k,t,tip] of list)row.append(h('button',{type:'button',textContent:t,title:tip||'','aria-pressed':String(on(k)),onclick:()=>{pick(k);tell()}}));row.sync=()=>[...row.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(on(list[i][0]))));box.append(row);box.sync=row.sync;return box}
  const sets=[],mm=h('span'),where=h('p',{className:'st-note'}),middle=h('button',{type:'button',textContent:'Focus on the middle',onclick:()=>{look.point=null;app.draw();tell()}}),evOut=h('span'),size=h('p',{className:'st-note'})
  const name=h('input',{type:'text',maxLength:90,oninput:()=>{named=name.value}}),level=h('input',{type:'checkbox',onchange:()=>{look.level=level.checked;app.draw();tell()}}),ev=h('input',{type:'range',min:-2,max:2,step:.25,value:0,oninput:()=>{look.ev=+ev.value;tell()}})
  const tiltOut=h('span'),lean=h('input',{type:'range',min:-30,max:30,step:1,value:0,oninput:()=>{const v=+lean.value;look.tilt=Math.abs(v)<2?0:v;app.draw();tell()}}),flash=h('input',{type:'checkbox',onchange:()=>{look.flash=flash.checked;app.draw();tell()}})
  const now=k=>({aspect:look.aspect,tilt:look.tilt,motion:look.motion,flash:look.flash,fstop:look.fstop,grain,look:mood,warm})[k]
  function style(q){for(const [k,v] of Object.entries(q)){if(k==='grain')grain=v;else if(k==='look')mood=v;else if(k==='warm')heat.value=warm=v;else look[k]=v}app.draw()}
  const tall=h('span'),warmOut=h('span'),heat=h('input',{type:'range',min:-1,max:1,step:.1,value:0,oninput:()=>{warm=+heat.value;tell()}}),lines=h('input',{type:'checkbox',onchange:()=>{thirds=lines.checked;tell()}})
  const go=h('button',{type:'button',className:'st-go',textContent:'Take the picture',onclick:take}),state=h('p',{className:'st-note',role:'status'}),again=h('button',{type:'button',textContent:'Look for it again',onclick:()=>check()})
  function build(){
    const add=(...a)=>{const f=set(...a);sets.push(f);return f}
    const lens=add('Lens',LENSES.map(m=>[m,m+' mm']),m=>Math.abs(look.mm()-m)<.6,m=>app.setLens(app.lens()*m/look.mm()));lens.firstChild.append(' ',mm);lens.append(h('p',{className:'st-note',textContent:'Scroll in the view for anything in between.'}))
    const stop=add('Aperture',STOPS.map(f=>[f,f?'f/'+f:'All sharp']),f=>look.fstop===f,f=>{look.fstop=f;app.draw()});stop.append(where,middle);middle.style.marginTop='6px'
    panel.replaceChildren(h('div',{className:'st-head'},h('h2',{textContent:'Camera'}),h('button',{type:'button',textContent:'Close',onclick:()=>shoot(false)})),
      add('Style',STYLES.map(([k,n])=>[k,n]),k=>Object.entries(STYLES.find(q=>q[0]===k)[2]).every(([p,v])=>now(p)===v),k=>style(STYLES.find(q=>q[0]===k)[2])),
      add('Shape',SHAPES.map(([n])=>[n,n]),n=>Math.abs(SHAPES.find(q=>q[0]===n)[1]-look.aspect)<.001,n=>{look.aspect=SHAPES.find(q=>q[0]===n)[1];app.draw()}),lens,stop,
      (()=>{const q=add('Camera height',HEIGHTS.map(([v,n])=>[v,n,v+' cm']),v=>Math.abs(app.height()-v)<1.5,v=>{app.setHeight(v);app.draw();setTimeout(tell,40)});q.firstChild.append(' ',tall);return q})(),
      h('fieldset',{},h('label',{className:'st-label'},'Tilt ',tiltOut,lean)),
      h('label',{className:'st-check'},level,'Keep walls upright'),h('label',{className:'st-check'},lines,'Show thirds'),
      add('Light',app.lights,k=>app.light()===k,k=>{app.setLight(k);setTimeout(tell,60)}),
      h('label',{className:'st-check'},flash,'Flash on the camera'),
      add('Movement',[[0,'Still'],[1,'A little'],[2,'A lot']],k=>look.motion===k,k=>{look.motion=k;app.draw()}),
      h('fieldset',{},h('label',{className:'st-label'},'Brightness ',evOut,ev)),
      h('fieldset',{},h('label',{className:'st-label'},'Warmth ',warmOut,heat)),
      add('Look',LOOKS.map(([k,n])=>[k,n]),k=>mood===k,k=>{mood=k}),
      add('Film grain',[[0,'None'],[1,'Fine'],[2,'Heavy']],k=>grain===k,k=>{grain=k}),
      (()=>{const q=add('Quality',QUALITY,k=>quality===k,k=>{quality=k});q.append(size);return q})(),
      h('fieldset',{},h('label',{className:'st-label'},'Name',name)),h('div',{className:'st-foot'},go,state,again))
  }
  // Bring the panel and the frame up to date with the camera.
  function tell(){
    if(!open)return
    const f=look.frame(),s=look.focus(),[a,b]=look.range(s);Object.assign(frame.style,{left:f.x+'px',top:f.y+'px',width:f.w+'px',height:f.h+'px'});for(const q of sets)q.sync()
    const m=look.mm();mm.textContent=LENSES.some(l=>Math.abs(l-m)<.6)?'':`(now ${Math.round(m)} mm)`
    middle.hidden=!look.point;where.textContent=look.fstop?`Focused ${metres(s)} away${look.point?'':', on the middle'}. Sharp from ${metres(a)} to ${b>99?'the far end':metres(b)}. Click something to focus on it.`:'Everything is in focus. Pick an f-number to blur what is nearer and further.'
    evOut.textContent=look.ev?`(${look.ev>0?'+':'−'}${Math.abs(look.ev)})`:'';const g=gradeOf(mood,warm);if(g)tone.setAttribute('values',[...g.slice(0,3),0,g[3],...g.slice(4,7),0,g[7],...g.slice(8,11),0,g[11],0,0,0,1,0].join(' '))
    app.canvas.style.filter=[look.ev&&`brightness(${(2**(look.ev*.6)).toFixed(3)})`,g&&'url(#st-grade)'].filter(Boolean).join(' ')
    warmOut.textContent=warm?`(${Math.round(Math.abs(warm)*10)} ${warm>0?'warmer':'cooler'})`:'';tall.textContent=HEIGHTS.some(([v])=>Math.abs(app.height()-v)<1.5)?'':`(now ${Math.round(app.height())} cm)`;frame.classList.toggle('thirds',thirds)
    const last=(pics||[]).find(p=>p.quality===quality&&p.seconds);size.textContent=QUALITY.find(q=>q[0]===quality)[2]+' on the long side.'+(last?` The last one took ${long(last.seconds)}.`:'')
    if(grain&&!speckle.style.backgroundImage)speckle.style.backgroundImage=`url(${noise()})`;speckle.hidden=!grain;speckle.style.opacity=grain===2?.6:.27
    level.checked=look.level&&!look.tilt;level.disabled=!!look.tilt;level.parentElement.title=look.tilt?'Set the tilt to 0 to use this':'';lean.value=look.tilt;tiltOut.textContent=look.tilt?`(${Math.abs(look.tilt)}° ${look.tilt>0?'right':'left'})`:'';flash.checked=look.flash
    if(document.activeElement!==name&&!named)name.placeholder=app.title()
    marker();status()
  }
  // A tile of black and white specks to lay over the view.
  function noise(){
    const c=h('canvas',{width:256,height:256}),g=c.getContext('2d'),d=g.createImageData(256,256)
    for(let i=0;i<d.data.length;i+=4){const n=Math.random()+Math.random()+Math.random()-1.5;d.data[i]=d.data[i+1]=d.data[i+2]=n>0?255:0;d.data[i+3]=Math.min(255,Math.abs(n)*85)}
    g.putImageData(d,0,0);return c.toDataURL()
  }
  function marker(){
    dot.hidden=!look.fstop;if(dot.hidden)return
    const f=look.frame();if(!look.point){dot.style.left=f.x+f.w/2+'px';dot.style.top=f.y+f.h/2+'px';return}
    const c=app.camera,p=look.point.clone().project(c);dot.hidden=p.z>1||Math.abs(p.x)>1||Math.abs(p.y)>1;dot.style.left=(p.x+1)/2*app.canvas.clientWidth+'px';dot.style.top=(1-p.y)/2*app.canvas.clientHeight+'px'
  }
  const long=s=>s<90?Math.round(s)+' seconds':Math.round(s/60)+' minutes'
  const live=()=>jobs.filter(j=>/waiting|rendering/.test(j.state))
  function status(){
    again.hidden=up!==false||!LOCAL;go.disabled=sending||!up;state.classList.toggle('st-bad',!!wrong)
    if(wrong){state.textContent=wrong;return}
    if(!LOCAL)state.textContent='Pictures can only be taken on the Mac that runs the render server.'
    else if(up===false)state.replaceChildren('The render server is not running. In the sandbox folder, run ',h('code',{textContent:'node render-server/server.mjs'}))
    else if(sending)state.textContent='Sending the room to Blender…'
    else{const l=live(),r=l.find(j=>j.state==='rendering');state.textContent=l.length?(r?`“${r.title}” is ${Math.round(r.progress*100)}% done`:'Waiting for Blender')+(l.length>1?`, ${l.length-1} more waiting.`:'.')+' You can keep taking pictures.':busy?'Blender is busy with the other planner. New pictures will wait their turn.':note}
  }
  async function take(){
    if(sending||!up)return;sending=true;wrong='';status()
    try{
      const m=look.fov(),shot={title:named.trim()||app.title(),place:app.place(),layout:app.layout(),aspect:look.aspect,quality,light:app.light(),look:mood,warm,grain,tilt:look.tilt,flash:look.flash,motion:look.motion,grade:gradeOf(mood,warm),ev:look.ev,fstop:look.fstop,focus:look.focus(),shift:look.shift,mm:Math.round(look.mm()),
        camera:{m:app.matrix(),fov:m},lamps:app.lamps(),pose:{view:app.pose(),point:look.point?look.point.toArray():null,level:look.level}}
      const head=new TextEncoder().encode(JSON.stringify(shot)),glb=await app.scene()
      const r=await fetch(SERVER+'/render',{method:'POST',headers:{'content-type':'application/octet-stream','x-shot-size':String(head.length)},body:new Blob([head,glb])}),j=await r.json();if(!r.ok)throw Error(j.error)
      note='';named=name.value='';jobs.push(j);seen.add(j.id)
    }catch(e){wrong=e instanceof TypeError?'The picture could not be sent. Is the render server still running?':e.message}
    finally{sending=false;status();app.draw();check()}
  }
  const post=async(path,o)=>{const r=await fetch(SERVER+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(o)}),j=await r.json();if(!r.ok)throw Error(j.error);return j}
  async function check(){
    clearTimeout(timer);if(!LOCAL||!open&&!showing&&!live().length)return
    if(!document.hidden||live().length){
      try{const r=await(await fetch(SERVER+'/status',{cache:'no-store'})).json();if(!r.ok)throw 0
        up=true;busy=r.busy;const was=jobs;jobs=r.jobs;for(const j of live())seen.add(j.id)
        for(const j of jobs)if(seen.has(j.id)&&/done|failed/.test(j.state)){seen.delete(j.id);if(j.state==='done'){note=`“${j.title}” is in the Render tab.`;wrong='';await load()}else wrong=`“${j.title}” did not finish. ${j.error||''}`}
      }catch{up=false;jobs=[]}
      status();if(showing)queue()
    }
    clearTimeout(timer);timer=setTimeout(check,!up?15000:live().length?1500:6000)
  }
  // --- the gallery
  const top=h('p',{className:'st-top'}),list=h('div',{className:'st-jobs'}),grid=h('div',{className:'st-grid'}),dialog=h('dialog',{'aria-label':'Picture'});gallery.append(top,list,grid,dialog)
  const facts=p=>[p.layout,app.lights.find(l=>l[0]===p.light)?.[1],p.mm&&p.mm+' mm',p.fstop&&'f/'+p.fstop,p.look&&p.look!=='natural'&&LOOKS.find(l=>l[0]===p.look)?.[1],p.flash&&'Flash',p.motion&&'Movement'].filter(Boolean).join(' · ')
  let drawn=''
  async function load(){
    try{const r=await fetch('renders/gallery.json',{cache:'no-store'});if(!r.ok)throw r.status;pics=(await r.json()).filter(p=>[p.file,p.thumb].every(f=>/^\w[\w./-]*$/.test(f)&&!f.includes('..')))}catch(e){pics=pics||[]}
    if(showing)draw();if(open)tell()
  }
  function draw(){
    top.replaceChildren(pics?.length?LOCAL?'To add a picture, open First person and press Camera.':'':'No pictures yet. Open First person and press Camera to take one.');top.hidden=!top.textContent
    const now=JSON.stringify(pics||[]);if(now===drawn)return;drawn=now
    grid.replaceChildren(...(pics||[]).map((p,i)=>h('button',{type:'button',className:'st-card',onclick:()=>big(i)},h('img',{src:'renders/'+p.thumb,alt:'',loading:'lazy',onerror(){this.onerror=null;setTimeout(()=>{this.src='renders/'+p.thumb+'?again'},600)}}),h('b',{textContent:p.title}),h('small',{textContent:facts(p)}))))
  }
  function queue(){
    list.replaceChildren(...live().map(j=>h('div',{className:'st-job'},h('b',{textContent:j.title}),j.state==='rendering'?h('progress',{max:1,value:j.progress,'aria-label':'Progress'}):h('span',{textContent:busy?'Waiting for the other planner':'Waiting'}),
      h('button',{type:'button',textContent:'Cancel',onclick:async()=>{await post('/cancel',{id:j.id}).catch(()=>{});check()}}))),...(wrong?[h('div',{className:'st-job st-bad'},wrong)]:[]))
  }
  let at=0
  function big(i){
    at=(i+pics.length)%pics.length;const p=pics[at],title=h('b',{textContent:p.title}),b=(t,f)=>h('button',{type:'button',textContent:t,onclick:f}),bar=h('div',{className:'st-bar'},h('div',{},title,h('small',{textContent:facts(p)})))
    if(pics.length>1)bar.append(b('Previous',()=>big(at-1)),b('Next',()=>big(at+1)))
    if(p.pose)bar.append(b('Stand here',()=>{dialog.close();app.go(p.pose.view,p);shoot(true);const T=look;T.aspect=p.width/p.height;const s=SHAPES.find(q=>Math.abs(q[1]-T.aspect)<.01);if(s)T.aspect=s[1];T.fstop=p.fstop||0;T.ev=p.ev||0;ev.value=T.ev;T.level=!!p.pose.level;T.point=p.pose.point?app.point(p.pose.point):null;T.tilt=p.tilt||0;T.flash=!!p.flash;T.motion=p.motion||0;grain=p.grain||0;mood=p.look||'natural';warm=p.warm||0;heat.value=warm;app.setLight(p.light);app.draw();setTimeout(tell,60)}))
    bar.append(h('a',{href:'renders/'+p.file,target:'_blank',rel:'noopener',textContent:'Full size'}))
    if(up)bar.append(b('Rename',()=>{const t=h('input',{type:'text',value:p.title,maxLength:90,'aria-label':'Name'});title.replaceWith(t);t.select();let done=false;t.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter')t.blur();if(e.key==='Escape'){e.preventDefault();done=true;big(at)}};t.onblur=async()=>{if(done)return;done=true;if(t.value.trim()&&t.value!==p.title){await post('/rename',{id:p.id,title:t.value}).catch(()=>{});await load()}if(dialog.open)big(at)}}),
      b('Remove',async e=>{const x=e.currentTarget;if(x.textContent==='Remove'){x.textContent='Remove it?';return}await post('/remove',{id:p.id}).catch(()=>{});await load();if(pics.length)big(Math.min(at,pics.length-1));else dialog.close()}))
    bar.append(b('Close',()=>dialog.close()))
    dialog.replaceChildren(h('img',{className:'st-big',src:'renders/'+p.file,alt:p.title}),bar);if(!dialog.open)dialog.showModal();bar.lastChild.focus()
  }
  dialog.onkeydown=e=>{e.stopPropagation();if(e.key==='ArrowLeft')big(at-1);if(e.key==='ArrowRight')big(at+1)}
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)check()})
  function shoot(on){
    look=app.optics();if(on===open||!look)return;open=on;look.on=on;panel.hidden=clip.hidden=!on;wrong='';if(on&&!sets.length)build()
    if(!on)app.canvas.style.filter='';app.changed(on);app.draw();if(on){if(!pics)load();check();tell()}
  }
  return{shoot,tell,get open(){return open},
    // A plain click in the view while the camera is out.
    focusOn(x,y){const p=app.pick(x,y);if(!p)return;look.point=p;if(!look.fstop)look.fstop=2.8;app.draw();tell()},
    show(on){showing=on;if(on){draw();load();check();queue()}}}
}
