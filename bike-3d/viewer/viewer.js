// Shows the path-traced views as one scene you can lean around in. Every frame re-projects the three nearest
// views through their depth, then adds mist, rain and splashes, stopped
// in mid-air like everything else, that pass behind and in front of things as you move.
const canvas = document.querySelector("canvas"), note = document.querySelector("p");
const gl = canvas.getContext("webgl2", { antialias: false, powerPreference: "high-performance" });
const query = new URLSearchParams(location.search);
const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
const fail = (text) => { note.textContent = text; throw new Error(text); };
if (!gl || !gl.getExtension("EXT_color_buffer_float")) fail("This browser can't show the scene (it needs WebGL 2).");

// The full set stays on the computer that made it; the website has a lighter one (lighten.py). A phone hasn't the memory for all of that, so it gets the middle.
const web = !/^(localhost|127\.0\.0\.1)$/.test(location.hostname) || new URLSearchParams(location.search).has("web"), DIR = web ? "web" : "scene", small = web && matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 700;
const scene = await (await fetch(`${DIR}/scene.json`, { cache: "no-cache" })).json(), [PIC, DEP] = scene.kind ?? ["jpg", "png"];
scene.views.forEach((v, i) => { v.file = i; });
if (small) scene.views = scene.views.filter((v) => Math.abs(v.side) <= 4 && v.up > 0);
if (web) document.querySelector("#rig").hidden = false;
const N = scene.views.length;
const sides = [...new Set(scene.views.map((v) => v.side))], ups = [...new Set(scene.views.map((v) => v.up))];     // a grid, row by row
const LIMIT = Math.max(...sides), LOW = Math.min(...ups), HIGH = Math.max(...ups), aspect = scene.views[0].size[0] / scene.views[0].size[1];

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, "#version 300 es\nprecision highp float;precision highp int;\n" + text);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const n = gl.getActiveUniform(p, i).name;
    u[n] = gl.getUniformLocation(p, n);
  }
  return { p, u };
}

const FULL = `out vec2 uv; void main(){ vec2 q=vec2((gl_VertexID<<1)&2,gl_VertexID&2); uv=q; gl_Position=vec4(q*2.-1.,0,1);}`;

// Camera: position, axes (columns right, up, back), then the crop's half-size and offset at distance 1.
const CAM = `uniform vec3 eye; uniform mat3 axes; uniform vec2 half_, shift;`;

// One source view at a time (three in one go is far slower): its colour, and how far away and how sure it is.
const warp = program(FULL, `in vec2 uv; ${CAM}
uniform sampler2D colA, depA, colAn, depAn; uniform vec4 boxA; uniform vec3 eyeA; uniform float share; uniform mat3 axA; uniform vec2 halfS;
layout(location=0) out vec4 colour; layout(location=1) out vec4 depth;
// 1/z between the stored pixels. Across an outline it picks one side or the other, along a smooth line through the four
// nearest pixels, so edges stay clean however far you zoom in instead of turning into blocks.
float inv(sampler2D t, vec2 q){
  ivec2 m=textureSize(t,0)-1; vec2 g=q*vec2(m+1)-.5, f=fract(g), k=vec2(65280.,255.)/65535.; ivec2 i=ivec2(floor(g)), o=ivec2(0), p=clamp(i,o,m), r=clamp(i+1,o,m);
  vec4 d=vec4(dot(texelFetch(t,ivec2(p.x,r.y),0).rg,k),dot(texelFetch(t,r,0).rg,k),dot(texelFetch(t,ivec2(r.x,p.y),0).rg,k),dot(texelFetch(t,p,0).rg,k));
  vec4 w=vec4((1.-f.x)*f.y,f.x*f.y,f.x*(1.-f.y),(1.-f.x)*(1.-f.y));
  float a=min(min(d.x,d.y),min(d.z,d.w)), b=max(max(d.x,d.y),max(d.z,d.w));
  if(b<a*1.04) return dot(d,w);
  vec4 near=step(vec4((a+b)*.5),d); float n=dot(near,w);
  return n>.5 ? dot(d*near,w)/n : dot(d*(1.-near),w)/(1.-n); }
// The bike and rider have a second, sharper picture that covers part of the first: box is its corner and size.
vec2 within(vec2 q, vec4 box){ return (q-box.xy)/box.zw; }
bool inside(vec2 q, vec4 box){ if(box.z<=0.) return false; vec2 k=abs(within(q,box)-.5); return max(k.x,k.y)<.497; }
float inv(sampler2D t, sampler2D n, vec4 box, vec2 q){ return inside(q,box) ? inv(n,within(q,box)) : inv(t,q); }
// The nearest thing anywhere in a 16-pixel tile, kept in mip level 4: a ray in front of that has nothing to hit there.
float most(sampler2D t, vec2 q){ ivec2 m=textureSize(t,0); return dot(texelFetch(t,clamp(ivec2(floor(q*vec2(m)))>>4,ivec2(0),(m>>4)-1),4).rg,vec2(65280.,255.)/65535.); }
float most(sampler2D t, sampler2D n, vec4 box, vec2 q){ return inside(q,box) ? most(n,within(q,box)) : most(t,q); }
vec3 tint(sampler2D t, sampler2D n, vec4 box, vec2 q){ q=clamp(q,0.,1.); return inside(q,box) ? textureLod(n,within(q,box),0.).rgb : textureLod(t,q,0.).rgb; }
vec3 place(vec3 X, vec3 e, mat3 a){ vec3 c=(X-e)*a; return vec3(c.xy/(-c.z*halfS)*.5+.5, -c.z); }
// March along the ray in steps of 1/z until it meets the surface stored in the source view.
vec4 seek(sampler2D dep, sampler2D fine, vec4 box, vec3 e, mat3 a, vec3 dir, out float z){
  const float NEAR=.66, FAR=.002;
  float w=NEAR, prev=NEAR, seen=1., beside=0.; bool hidden=false, was=false; vec3 s=place(eye+dir/w,e,a);
  vec2 slide=(place(eye+dir/FAR,e,a).xy-s.xy)/(NEAR-FAR);                 // how far the ray moves across that picture for each unit of 1/z
  for(int i=0;i<240;i++){
    float by=w>.36?.025:w>.19?.0025:.005;                                // small steps round the bike, so spokes aren't stepped over
    bool in_=inside(s.xy,box); vec2 q=in_?within(s.xy,box):s.xy, tiles=vec2((in_?textureSize(fine,0):textureSize(dep,0))>>4), g=q*tiles;
    float m=in_?most(fine,q):most(dep,q);
    if(1./s.z>m){                                                         // nothing here: on to the far side of this tile, or to the nearest thing in it
      hidden=false; vec2 v=slide*tiles/(in_?box.zw:vec2(1.)), k=mix(fract(g),1.-fract(g),step(0.,v))/max(abs(v),1e-5);
      by=max(by,min(min(k.x,k.y)+.0004,w-m*w*s.z*1.01));
    } else {
      float d=in_?inv(fine,q):inv(dep,q);
      if(1./s.z<=d){
        // Coming out from behind something, already past what lies beyond it: take that surface.
        if(hidden){ if(d<seen*.93&&d<prev*1.05){ z=1./max(d,.012); vec2 o=step(abs(s.xy-.5),vec2(.5)); return vec4(s.xy, o.x*o.y, .12); } }
        else {
          float lo=w, hi=prev;
          for(int k=0;k<6;k++){ float m=(lo+hi)*.5; vec3 q=place(eye+dir/m,e,a); if(1./q.z<=inv(dep,fine,box,q.xy)) lo=m; else hi=m; }
          vec3 q=place(eye+dir/lo,e,a); float gap=inv(dep,fine,box,q.xy)*q.z-1.;
          if(gap<.035){ z=1./lo; vec2 o=step(abs(q.xy-.5),vec2(.5)); return vec4(q.xy, o.x*o.y, exp(-gap*30.)); }
          hidden=was=true; beside=hi+by;
        }
      } else hidden=false;
      seen=d;
    }
    if(w<=FAR) break;
    prev=w; w=max(w-by,FAR); s=place(eye+dir/w,e,a);
  }
  z=60.; vec2 o=step(abs(s.xy-.5),vec2(.5));
  // Nothing in the way all the way out: this view sees the sky here, as surely as it would see a surface.
  if(!hidden) return vec4(s.xy,o.x*o.y,was?.6:1.);
  // Still behind something in this view: borrow the backdrop from just beside it, never the thing itself.
  vec2 b=place(eye+dir/beside,e,a).xy; float d1=inv(dep,fine,box,b);
  if(d1>.2) return vec4(s.xy,o.x*o.y*.02,.0005);
  z=1./max(d1,.012); o=step(abs(b-.5),vec2(.5)); return vec4(b,o.x*o.y*.02,.01);
}
void main(){
  vec3 dir=axes*vec3((uv*2.-1.)*half_+shift,-1.);
  float z; vec4 h=seek(depA,depAn,boxA,eyeA,axA,dir,z);
  colour=vec4(tint(colA,colAn,boxA,h.xy),1.); depth=vec4(z,share*h.z*h.w+1e-5,0,1);
}`);
const merge = program(FULL, `uniform sampler2D c0, c1, c2, d0, d1, d2; uniform vec3 share; layout(location=0) out vec4 colour; layout(location=1) out vec4 depth;
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy); vec2 a=texelFetch(d0,p,0).rg, b=texelFetch(d1,p,0).rg, e=texelFetch(d2,p,0).rg;
  vec3 z=vec3(a.x,b.x,e.x), w=vec3(a.y,b.y,e.y)*step(vec3(.004),share), c[3];
  c[0]=texelFetch(c0,p,0).rgb; c[1]=texelFetch(c1,p,0).rgb; c[2]=texelFetch(c2,p,0).rgb; z=mix(vec3(60.),z,step(vec3(.004),share));
  // Where they disagree, trust the nearest surface; then lean towards the surest view so detail stays crisp.
  // If all are guessing at what lies behind something, take the farthest guess: plain backdrop, not a smear of something nearer.
  vec3 ok=step(vec3(.25),w/max(share,vec3(1e-4)))*step(vec3(.004),share), sure=mix(vec3(1e3),z,ok); float zn=min(sure.x,min(sure.y,sure.z));
  if(zn<999.) w*=mix(vec3(1.),vec3(.06),step(vec3(zn*1.06),z))*mix(vec3(.05),vec3(1.),ok);
  else { vec3 far=z*step(vec3(.004),share); zn=max(far.x,max(far.y,far.z)); w=mix(w*.001,share*(w+.05),step(vec3(zn*.94),z)); }
  w/=max(w.x,max(w.y,w.z)); w=pow(w,vec3(2.)); w/=w.x+w.y+w.z;
  colour=vec4(c[0]*w.x+c[1]*w.y+c[2]*w.z,1.);
  depth=vec4(w.x>=w.y&&w.x>=w.z?z.x:w.y>=w.z?z.y:z.z,0,0,1);
}`);

const finish = program(FULL, `in vec2 uv; ${CAM} uniform sampler2D col, dep; uniform float time; uniform vec2 px; out vec4 o;
float h(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float n3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z); }
vec3 smoothed(){
  vec2 d=1./px; vec3 L=vec3(.3,.6,.1), m=texture(col,uv).rgb;
  float c=dot(m,L), nw=dot(texture(col,uv+d*vec2(-1,1)).rgb,L), ne=dot(texture(col,uv+d).rgb,L), sw=dot(texture(col,uv-d).rgb,L), se=dot(texture(col,uv+d*vec2(1,-1)).rgb,L);
  float lo=min(c,min(min(nw,ne),min(sw,se))), hi=max(c,max(max(nw,ne),max(sw,se)));
  if(hi-lo<max(.05,hi*.14)) return m;
  vec2 g=vec2(-((nw+ne)-(sw+se)),(nw+sw)-(ne+se)); g=clamp(g/(min(abs(g.x),abs(g.y))+max((nw+ne+sw+se)*.03,.008)),-6.,6.)*d;
  vec3 a=.5*(texture(col,uv-g/6.).rgb+texture(col,uv+g/6.).rgb), b=a*.5+.25*(texture(col,uv-g*.5).rgb+texture(col,uv+g*.5).rgb);
  float l=dot(b,L); return l<lo||l>hi?a:b; }
float fog(vec3 p){ p+=vec3(time*.16,0.,time*.03); return n3(p*.55)*.6+n3(p*1.3+4.)*.3+n3(p*2.9)*.1; }
void main(){
  vec3 c=smoothed(); float z=texelFetch(dep,ivec2(gl_FragCoord.xy),0).r;
  vec3 dir=axes*vec3((uv*2.-1.)*half_+shift,-1.);
  // Drifting mist between 5 m and the trees, thin over the bike.
  float a=0.; for(int i=0;i<7;i++){ float d=3.4+pow(float(i)/6.,1.6)*13.; float in_=smoothstep(d-.7,d+.7,z);
    float m=smoothstep(.46,.78,fog(eye+dir*d)); a+=m*in_*(i==0?.035:.085)*(1.-a); }
  vec3 air=mix(vec3(.24,.31,.30),vec3(.52,.60,.59),smoothstep(.1,.95,uv.y));
  c=mix(c,air,a);
  vec2 v=uv-.5; c*=1.-dot(v,v)*.42;
  c+=(h(vec3(gl_FragCoord.xy,floor(time*18.)))-.5)*.030;
  o=vec4(c,1);
}`);

// Rain: long thin quads falling through the space round the bike.
const RAIN = 13000;
const rain = program(`${CAM} uniform float time; uniform vec2 px; uniform float zoom; out float a; out float across; out float along; flat out float zv; out vec2 suv;
float r(float n){ return fract(sin(n*127.1+n*n*.013)*43758.5453); }
void main(){
  float i=float(gl_InstanceID); vec3 lo=vec3(-5.5,-9.,-3.4), hi=vec3(6.5,3.1,4.0);
  vec3 b=vec3(r(i+.1),r(i+.37),r(i+.71)); float sp=mix(6.5,9.,r(i+.9));
  float ph=fract(b.z+time*sp/(hi.z-lo.z)); vec3 vel=vec3(.55+.25*r(i+.2),.15,-1.);
  vec3 p=vec3(mix(lo.x,hi.x,b.x),mix(lo.y,hi.y,b.y),mix(hi.z,lo.z,ph)); p.x+=vel.x*.09*ph*6.8;
  float len=mix(.10,.30,r(i+.5));
  vec3 q0=(p-eye)*axes, q1=(p+vec3(-vel.x*.09,0.,1.)*len-eye)*axes;
  int k=gl_VertexID; bool top=k==2||k==4||k==5; float s=(k==0||k==3||k==5)?-1.:1.;
  vec3 q=top?q1:q0; float z=-q.z; vec2 c=(q.xy/z-shift)/half_;
  vec2 d=normalize((q1.xy/-q1.z-q0.xy/-q0.z)/half_*px); vec2 nrm=vec2(-d.y,d.x);
  float wide=max(.0016/z/half_.y*px.y*.5,.55); 
  gl_Position=z<.5?vec4(2,2,2,1):vec4(c+nrm*s*wide*2./px,0,1);
  a=mix(.80,.34,smoothstep(1.,8.,z))*min(1.,.0016/z/half_.y*px.y*.5/.55+.35)*mix(.5,1.,r(i+.6)); a*=smoothstep(.7,1.6,z);
  across=s; along=top?0.:1.; zv=z;
}`, `in float a, across, along; flat in float zv; uniform sampler2D dep; uniform vec2 px; uniform sampler2D col; out vec4 o;
void main(){ if(texelFetch(dep,ivec2(gl_FragCoord.xy),0).r<zv) discard;
  vec3 up=texture(col,vec2(gl_FragCoord.x/px.x,min(gl_FragCoord.y/px.y+.25,.98))).rgb;      // drops show the sky, upside down
  float k=a*(1.-across*across*.8)*smoothstep(0.,.35,along)*smoothstep(1.,.8,along); o=vec4(mix(up,vec3(.80,.86,.86),.68),k); }`);

// Splashes: little crowns where drops land on stone, helmet, shoulders and bike.
const LAND = scene.land.length, SPLASH = 2200;
const splash = program(`${CAM} uniform float time; uniform vec2 px; uniform sampler2D land; out vec2 q; out float t; out float seed; flat out float zv;
float r(float n){ return fract(sin(n*91.7+n*n*.017)*43758.5453); }
void main(){
  float i=float(gl_InstanceID), life=mix(.16,.30,r(i)), gap=mix(.25,.9,r(i+.3)); float T=time/(life+gap)+r(i+.6); float turn=floor(T); t=fract(T)*(life+gap)/life;
  int j=int(r(i*1.7+turn*3.1)*${LAND}.); vec3 p=texelFetch(land,ivec2(j%64,(j/64)*2),0).xyz; seed=r(i+turn);
  vec2 k=vec2[6](vec2(-1,-1),vec2(1,-1),vec2(1,1),vec2(-1,-1),vec2(1,1),vec2(-1,1))[gl_VertexID];
  float size=mix(.006,.017,seed); vec3 c=(p-eye)*axes; c.xy+=vec2(k.x,k.y*.9+.8)*size; float z=-c.z; q=k; zv=z;
  gl_Position=t>1.?vec4(2,2,2,1):vec4((c.xy/z-shift)/half_,0,1);
}`, `in vec2 q; in float t, seed; flat in float zv; uniform sampler2D dep; out vec4 o;
float r(float n){ return fract(sin(n*91.7)*43758.5453); }
void main(){ if(texelFetch(dep,ivec2(gl_FragCoord.xy),0).r<zv-.05) discard;
  float k=0.; for(int i=0;i<7;i++){ float a=mix(-1.25,1.25,(float(i)+r(seed+float(i)))/7.); float v=mix(.8,1.5,r(seed*3.+float(i)*.7));
    vec2 p=vec2(sin(a)*v*t*.75,-.85+cos(a)*v*t*1.9-1.9*t*t); k+=smoothstep(.12,.02,length((q-p)*vec2(1.,.8))); }
  float ring=smoothstep(.10,.0,abs(length((q-vec2(0,-.85))*vec2(1.,3.2))-t*.8)); k+=ring*.55*(1.-t);
  o=vec4(.80,.86,.86,min(k,1.)*(1.-t)*.42); }`);

const texture = (filter) => {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, filter);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
  return t;
};
const landTex = texture(gl.NEAREST);
{
  const rows = Math.ceil(LAND / 64), a = new Float32Array(64 * rows * 2 * 4);
  scene.land.forEach((v, i) => { const y = Math.floor(i / 64) * 2, x = i % 64; a.set(v.slice(0, 3), (y * 64 + x) * 4); a.set(v.slice(3), ((y + 1) * 64 + x) * 4); });
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 64, rows * 2, 0, gl.RGBA, gl.FLOAT, a);
}

const tiles = program(FULL, `uniform sampler2D dep; out vec4 o;
void main(){ ivec2 m=textureSize(dep,0), n=m>>4, t=ivec2(gl_FragCoord.xy), a=t*16-1, b=ivec2(t.x==n.x-1?m.x-1:t.x*16+16,t.y==n.y-1?m.y-1:t.y*16+16); vec2 best=vec2(0.); float k=-1.;
  for(int y=a.y;y<=b.y;y++) for(int x=a.x;x<=b.x;x++){ vec2 d=texelFetch(dep,clamp(ivec2(x,y),ivec2(0),m-1),0).rg; float v=dot(d,vec2(256.,1.)); if(v>k){ k=v; best=d; } }
  o=vec4(best,0,1); }`), tileTex = texture(gl.NEAREST), tileFbo = gl.createFramebuffer();
function tile(t, w, h) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, tileFbo);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, tileTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, w >> 4, h >> 4, 0, gl.RG, gl.UNSIGNED_BYTE, null);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tileTex, 0);
  gl.disable(gl.BLEND);
  gl.viewport(0, 0, w >> 4, h >> 4);
  gl.useProgram(tiles.p);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.uniform1i(tiles.u.dep, 0);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.copyTexSubImage2D(gl.TEXTURE_2D, 4, 0, 0, 0, 0, w >> 4, h >> 4);
}

let loaded = 0;
async function picture(url, filter) {
  const r = await fetch(url);
  if (!r.ok) fail("Part of the scene didn't load. Try reloading the page.");
  const im = await createImageBitmap(await r.blob(), { imageOrientation: "flipY", colorSpaceConversion: "none", premultiplyAlpha: "none" });
  const t = texture(filter);
  if (filter === gl.NEAREST) {                                // depth only uses two channels
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST);
    gl.texStorage2D(gl.TEXTURE_2D, 5, gl.RG8, im.width, im.height);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RG, gl.UNSIGNED_BYTE, im);
    tile(t, im.width, im.height);
  }
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, im);
  im.close();
  if (loaded < 2 * N) note.textContent = `Loading ${Math.round((++loaded / (2 * N)) * 100)}%`;
  return t;
}
const views = await Promise.all(scene.views.map(async (v, i) => {
  const [col, dep] = await Promise.all([picture(`${DIR}/${v.file}.${PIC}?${scene.stamp}`, gl.LINEAR), picture(`${DIR}/${v.file}.${DEP}?${scene.stamp}`, gl.NEAREST)]);
  const m = v.matrix, t = Math.tan(v.angle / 2);
  return { i, file: v.file, col, dep, box: v.near && [v.near[0], v.near[2], v.near[1] - v.near[0], v.near[3] - v.near[2]], side: v.side, eye: [m[0][3], m[1][3], m[2][3]], half: [t, t / aspect],
    axes: [0, 1, 2].flatMap((c) => [m[0][c], m[1][c], m[2][c]]) };
}));

// The sharp pictures of the bike and rider are big, so only the ones near the current view are kept.
const KEEP = small ? 4 : 7, sharp = new Map(), blank = texture(gl.NEAREST);
gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
let coming = 0, arrived = 0;
function near(v) {
  if (!v.box) return null;
  const have = sharp.get(v.i);
  if (have) { sharp.delete(v.i); sharp.set(v.i, have); return have.dep ? have : null; }
  if (coming > 2) return null;
  const slot = {};
  coming++;
  sharp.set(v.i, slot);
  Promise.all([picture(`${DIR}/${v.file}.near.${PIC}?${scene.stamp}`, gl.LINEAR), picture(`${DIR}/${v.file}.near.${DEP}?${scene.stamp}`, gl.NEAREST)]).then(([col, dep]) => {
    Object.assign(slot, { col, dep });
    for (const [i, old] of sharp) {
      if (sharp.size <= KEEP) break;
      if (!old.dep || old === slot) continue;
      gl.deleteTexture(old.col); gl.deleteTexture(old.dep); sharp.delete(i);
    }
    arrived++;
  }).catch(() => {}).finally(() => { coming--; });          // without it the first picture still shows
  return null;
}

// ---- moving the camera: swing round the bike, and look at any spot on it from near or far
const STAGE = .1;                                             // the plane the look-at spot slides on, by the near side of the bike
const PLACES = { all: [.56, -.12, 1], rider: [.56, -.09, 1.24], helmet: [1.02, .50, 3.2], bike: [.52, -.36, 1.85], front: [.98, -.68, 2.7], back: [.10, -.10, 2.7] };
const WIDEST = 1, CLOSEST = 5;
const aim = { side: 0, up: 1, zoom: PLACES.rider[2], x: PLACES.rider[0], z: PLACES.rider[1] }, now = { ...aim };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const cell = (list, v) => { let i = 0; while (i < list.length - 2 && v > list[i + 1]) i++; return [i, clamp((v - list[i]) / (list[i + 1] - list[i]), 0, 1)]; };
function pose(side, up) {
  const [i, t] = cell(sides, side), [j, s] = cell(ups, up), at = (a, b) => views[(j + b) * sides.length + i + a];
  const c = [at(0, 0), at(1, 0), at(0, 1), at(1, 1)], flat = [(1 - t) * (1 - s), t * (1 - s), (1 - t) * s, t * s];
  // Position from all four corners of the cell, pushed back out on to the sphere they lie on.
  const P = scene.pivot, away = (v) => v.eye.map((q, k) => q - P[k]), r = Math.hypot(...away(c[0]));
  const back = norm([0, 1, 2].map((k) => c.reduce((n, v, m) => n + away(v)[k] * flat[m], 0)));
  const right = norm(cross([0, 0, 1], back)), above = cross(back, right);
  const use = t + s <= 1 ? [[c[0], 1 - t - s], [c[1], t], [c[2], s]] : [[c[3], t + s - 1], [c[2], 1 - t], [c[1], 1 - s]];
  return { use, eye: back.map((q, k) => P[k] + q * r), axes: [...right, ...above, ...back], half: c[0].half, r };
}

const held = new Map();
let pinch = null, touched = false, sliding = false;
const swing = (side, up) => { aim.side = clamp(aim.side + side, -LIMIT, LIMIT); aim.up = clamp(aim.up + up, LOW, HIGH); touched = true; };
const metres = () => (2 * frame.half[0] * 3.9) / aim.zoom / innerWidth;                       // one screen pixel, on the bike
function slide(dx, dy) { aim.x += dx * metres(); aim.z += dy * metres(); keep(); touched = true; }
function keep() {                                              // stay inside the picture that was rendered
  const D = 3.9, P = scene.pivot, w = frame.full[0] * D - (frame.half[0] * D) / aim.zoom, h = frame.full[1] * D - (frame.half[1] * D) / aim.zoom;
  aim.x = clamp(aim.x, P[0] - Math.max(w, 0), P[0] + Math.max(w, 0)); aim.z = clamp(aim.z, P[2] - Math.max(h, 0), P[2] + Math.max(h, 0));
}
function zoomBy(k, cx = innerWidth / 2, cy = innerHeight / 2) {
  const x = cx - innerWidth / 2, y = cy - innerHeight / 2, was = metres();
  aim.zoom = clamp(aim.zoom * k, WIDEST, CLOSEST);
  const d = was - metres();                                    // the spot under the pointer stays put; the bike heads left, so left is +x
  aim.x -= x * d; aim.z -= y * d;
  keep(); touched = true;
}
const go = (name) => {
  [aim.x, aim.z, aim.zoom] = PLACES[name];
  if (innerWidth < innerHeight) aim.zoom = Math.max(WIDEST, aim.zoom * innerWidth / innerHeight);      // tall screens need to stand further back
  keep(); touched = true;
};
canvas.onpointerdown = (e) => { held.set(e.pointerId, [e.clientX, e.clientY]); canvas.setPointerCapture(e.pointerId); sliding = e.button === 2 || e.button === 1 || e.shiftKey; touched = true; };
canvas.onpointerup = canvas.onpointercancel = (e) => { held.delete(e.pointerId); pinch = null; };
canvas.oncontextmenu = (e) => e.preventDefault();
canvas.onpointermove = (e) => {
  const was = held.get(e.pointerId);
  if (!was) return;
  held.set(e.pointerId, [e.clientX, e.clientY]);
  if (held.size === 2) {
    const [a, b] = [...held.values()], p = [Math.hypot(a[0] - b[0], a[1] - b[1]), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (pinch) { slide(p[1] - pinch[1], p[2] - pinch[2]); zoomBy(p[0] / pinch[0], p[1], p[2]); }
    pinch = p;
    return;
  }
  const dx = e.clientX - was[0], dy = e.clientY - was[1];
  if (sliding) slide(dx, dy);
  else swing((dx / innerWidth) * 24 , (dy / innerHeight) * 12);
};
canvas.onwheel = (e) => { e.preventDefault(); zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0016)), e.clientX, e.clientY); };
canvas.ondblclick = (e) => zoomBy(2, e.clientX, e.clientY);
addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
  if (step && e.shiftKey) slide(-step[0] * 60, step[1] * 60);
  else if (step) swing(step[0] * 1.5, step[1]);
  else if (e.key === "+" || e.key === "=") zoomBy(1.3);
  else if (e.key === "-") zoomBy(1 / 1.3);
  else if (e.key === "0") { go("rider"); aim.side = 0; aim.up = 1; }
  else return;
  e.preventDefault();
});
for (const b of document.querySelectorAll("[data-go]")) b.onclick = () => go(b.dataset.go);
for (const b of document.querySelectorAll("[data-zoom]")) b.onclick = () => zoomBy(+b.dataset.zoom);
const rainBox = document.querySelector("#rain");               // the ride is frozen, so the rain hangs still too
if (query.has("rain")) rainBox.checked = query.get("rain") !== "0";

// ---- drawing
const fbo = gl.createFramebuffer();
let W = 0, H = 0, colT, depT, budget = 1.2e6, slow = 0, moving = true;
const parts = [0, 1, 2].map(() => ({ fbo: gl.createFramebuffer() })), STILL = 6e6;      // pixels drawn once the view has settled
const frame = { full: views[0].half, half: views[0].half };
function resize() {
  const cap = Math.min(devicePixelRatio, 2);
  let w = Math.round(innerWidth * cap), h = Math.round(innerHeight * cap);
  const k = Math.min(1, Math.sqrt((moving ? budget : STILL) / (w * h)));
  w = Math.round(w * k); h = Math.round(h * k);
  if (w === W && h === H) return;
  [W, H] = [canvas.width, canvas.height] = [w, h];
  for (const t of [colT, depT]) if (t) gl.deleteTexture(t);
  colT = texture(gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  depT = texture(gl.NEAREST);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, W, H, 0, gl.RED, gl.FLOAT, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, colT, 0);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, depT, 0);
  for (const p of parts) {
    if (p.col) { gl.deleteTexture(p.col); gl.deleteTexture(p.dep); }
    p.col = texture(gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    p.dep = texture(gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, W, H, 0, gl.RG, gl.FLOAT, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, p.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, p.col, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, p.dep, 0);
  }
}
const vao = gl.createVertexArray();
gl.bindVertexArray(vao);
function use(prog, c, tex = {}) {
  gl.useProgram(prog.p);
  const u = prog.u;
  gl.uniform3fv(u.eye, c.eye); gl.uniformMatrix3fv(u.axes, false, c.axes); gl.uniform2fv(u.half_, c.view); gl.uniform2fv(u.shift, c.shift);
  if (u.px) gl.uniform2f(u.px, W, H);
  Object.entries(tex).forEach(([name, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(u[name], i); });
}

const MOMENT = 4;                                             // the instant that is frozen, in seconds
let start = 0, last = 0, drawn = "";
function draw(ms) {
  requestAnimationFrame(draw);
  start ||= ms;
  const dt = Math.min((ms - last) / 1000, .1); last = ms;
  // Slower machines get a slightly softer picture instead of a jerky one.
  slow = moving && dt > .026 ? slow + 1 : Math.max(0, slow - 2);
  if (slow > 30 && budget > 7e5 && !document.hidden) { budget *= .75; slow = 0; }
  if (!touched && !still && !query.has("side")) { aim.side = Math.sin((ms - start) / 5200) * LIMIT * .5; aim.up = 1 + Math.sin((ms - start) / 7900); }
  const ease = 1 - Math.exp(-dt * 7);
  for (const k in aim) now[k] += (aim[k] - now[k]) * ease;
  moving = Object.keys(aim).some((k) => Math.abs(aim[k] - now[k]) > .0004);
  if (!moving) Object.assign(now, aim);
  resize();
  // Nothing moves on its own, so there is only something to draw when the view changes.
  const look = [now.side, now.up, now.zoom, now.x, now.z].map((v) => v.toFixed(5)).join() + W + "x" + H + rainBox.checked + arrived;
  if (look === drawn) return;
  drawn = look;
  const c = pose(now.side, now.up), full = c.half;
  // At zoom 1 the window shows as much of the rendered picture as fits its shape.
  const win = W / H, hx = Math.min(full[0], full[1] * win), hy = hx / win;
  frame.half = [hx, hy]; frame.full = full;
  const half = [hx / now.zoom, hy / now.zoom], d = [now.x - c.eye[0], STAGE - c.eye[1], now.z - c.eye[2]];
  const zed = -dot(d, c.axes.slice(6)), room = [full[0] - half[0], full[1] - half[1]];
  c.shift = [clamp(dot(d, c.axes.slice(0, 3)) / zed, -room[0], room[0]), clamp(dot(d, c.axes.slice(3, 6)) / zed, -room[1], room[1])];
  c.view = half;

  gl.viewport(0, 0, W, H);
  gl.disable(gl.BLEND);
  const both = [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1], none = { col: blank, dep: blank };
  window.sharp = true;
  c.use.forEach(([v, share], i) => {
    const fine = near(v);
    if (v.box && !fine) window.sharp = false;
    if (share <= .004) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, parts[i].fbo);
    gl.drawBuffers(both);
    use(warp, c, { colA: v.col, depA: v.dep, colAn: (fine ?? none).col, depAn: (fine ?? none).dep });
    gl.uniform4fv(warp.u.boxA, fine ? v.box : [0, 0, 0, 0]);
    gl.uniform1f(warp.u.share, share);
    gl.uniform3fv(warp.u.eyeA, v.eye);
    gl.uniformMatrix3fv(warp.u.axA, false, v.axes);
    gl.uniform2fv(warp.u.halfS, c.half);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  });
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.drawBuffers(both);
  use(merge, c, { c0: parts[0].col, c1: parts[1].col, c2: parts[2].col, d0: parts[0].dep, d1: parts[1].dep, d2: parts[2].dep });
  gl.uniform3f(merge.u.share, ...c.use.map((q) => q[1]));
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  use(finish, c, { col: colT, dep: depT });
  gl.uniform1f(finish.u.time, MOMENT);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  if (rainBox.checked) {
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    use(rain, c, { dep: depT, col: colT });
    gl.uniform1f(rain.u.time, MOMENT);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, RAIN);
    use(splash, c, { dep: depT, land: landTex });
    gl.uniform1f(splash.u.time, MOMENT);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, SPLASH);
  }
  if (!canvas.classList.contains("on")) { canvas.classList.add("on"); note.style.opacity = 0; note.textContent = ""; }
  window.ready = true; window.view = now;
}
resize();
if (query.has("side")) { aim.side = clamp(+query.get("side"), -LIMIT, LIMIT); aim.up = clamp(+(query.get("up") ?? 1), LOW, HIGH); touched = true; }
{ const was = touched; go(query.get("go") ?? "rider"); touched = was || query.has("go"); }
for (const k of ["x", "z", "zoom"]) if (query.has(k)) aim[k] = +query.get(k);      // open on any spot, for checking details
Object.assign(now, aim);
requestAnimationFrame(draw);
