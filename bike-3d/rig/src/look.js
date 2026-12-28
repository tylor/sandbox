// Paint, rubber, cloth and foil, with trail grit and rain beads worked out in the shader from one small block of noise.
import * as THREE from "three";

// 64x64x64: r soft noise, g specks (each with its own size and rarity), b beads of water, a fine grain.
export function noiseBlock() {
  const N = 64, C = 12, data = new Uint8Array(N ** 3 * 4); let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646, w = (i, n) => ((i % n) + n) % n;
  const lattice = [4, 8, 16].map((n) => ({ n, v: Float32Array.from({ length: n ** 3 }, rnd) })), cells = Array.from({ length: C ** 3 }, () => [rnd(), rnd(), rnd(), rnd(), rnd()]);
  const soft = ({ n, v }, x, y, z) => { const i = Math.floor(x * n), j = Math.floor(y * n), k = Math.floor(z * n), e = (t) => t * t * (3 - 2 * t), a = e(x * n - i), b = e(y * n - j), c = e(z * n - k), g = (p, q, r) => v[w(i + p, n) + n * (w(j + q, n) + n * w(k + r, n))], m = (p, q, t) => p + (q - p) * t; return m(m(m(g(0, 0, 0), g(1, 0, 0), a), m(g(0, 1, 0), g(1, 1, 0), a), b), m(m(g(0, 0, 1), g(1, 0, 1), a), m(g(0, 1, 1), g(1, 1, 1), a), b), c); };
  for (let z = 0, o = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++, o += 4) {
    const px = (x + .5) / N, py = (y + .5) / N, pz = (z + .5) / N, f = soft(lattice[0], px, py, pz) * .5 + soft(lattice[1], px, py, pz) * .3 + soft(lattice[2], px, py, pz) * .2;
    let speck = 0, bead = 0; const cx = Math.floor(px * C), cy = Math.floor(py * C), cz = Math.floor(pz * C);
    for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) {
      const c = cells[w(cx + i, C) + C * (w(cy + j, C) + C * w(cz + k, C))], d = Math.hypot(px * C - (cx + i + .5 + (c[0] - .5) * .7), py * C - (cy + j + .5 + (c[1] - .5) * .7), pz * C - (cz + k + .5 + (c[2] - .5) * .7));
      speck = Math.max(speck, c[3] * Math.min(1, Math.max(0, (.55 - d) / .22)));
      const r = c[4] > .45 ? .28 + (c[4] - .45) * .5 : 0; if (d < r) bead = Math.max(bead, Math.sqrt(r * r - d * d) / .55);
    }
    data[o] = f * 255; data[o + 1] = speck * 255; data[o + 2] = bead * 255; data[o + 3] = rnd() * 255;
  }
  const t = new THREE.Data3DTexture(data, N, N, N);
  t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

const shared = { block: { value: null } };
export const useNoise = (t) => { shared.block.value = t; };

/* grit: how much mud. low, high: heights in its own space where the mud is thick and where it thins out.
   beads: rain standing on it. extra: more shader for the base colour. squash: a plane (in the part's own space) the ground pushes up. */
function dress(mat, { grit = .7, low = .3, high = .75, beads = 1, extra = "", cloth = false, squash = null, key = "" } = {}) {
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, shared, { uGrit: { value: new THREE.Vector3(grit, low, high) }, uBeads: { value: beads } }, squash ? { uFlat: squash } : {});
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\nattribute float ao; varying float vAo; varying vec3 vAt; ${cloth ? "attribute vec3 rest;" : ""} ${squash ? "uniform vec4 uFlat;" : ""}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\nvAo=ao; vAt=${cloth ? "rest" : "position"};\n${squash ? `{ float k=min(dot(transformed,uFlat.xyz)-uFlat.w,0.); transformed-=uFlat.xyz*k; }` : ""}`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>
precision highp sampler3D; uniform sampler3D block; uniform vec3 uGrit; uniform float uBeads; varying float vAo; varying vec3 vAt; float gCover=0., gTall=0., gFilm=0.;
vec3 bumped(vec3 n, vec3 p, float h){ vec3 a=dFdx(p), b=dFdy(p), r1=cross(b,n), r2=cross(n,a); float d=dot(a,r1); vec3 g=sign(d)*(dFdx(h)*r1+dFdy(h)*r2); return normalize(abs(d)*n-g); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
{ ${extra}
  float near=mix(.30,1.,smoothstep(uGrit.z,uGrit.y,vAt.z)), patchy=mix(.25,1.,smoothstep(.40,.62,texture(block,vAt*2.7).r)), here=near*patchy*uGrit.x;
  float s=max(max(smoothstep(1.-.13*here,1.02-.10*here,texture(block,vAt*7.9).g),smoothstep(1.-.26*here,1.03-.22*here,texture(block,vAt*19.).g)),smoothstep(1.-.40*here,1.04-.34*here,texture(block,vAt*43.).g));
  float smear=smoothstep(.52,.70,texture(block,vAt*5.3+.3).r)*smoothstep(.35,.62,texture(block,vAt*31.).r)*here*.7;
  gCover=clamp(max(s,smear),0.,1.); gTall=s; gFilm=texture(block,vAt*1.9+.6).r;
  diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.042,.021,.0095),vec3(.195,.122,.064),texture(block,vAt*23.).r),gCover); }`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.78,gCover);${cloth ? " roughnessFactor=mix(roughnessFactor,.52,smoothstep(.42,.60,gFilm)*(1.-gCover));" : ""}`)
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor*=1.-gCover;")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
{ float far=smoothstep(3.6,1.2,vViewPosition.z); float h=gTall*.0005;
  ${beads ? "h+=(texture(block,vAt*14.).b*.0011+texture(block,vAt*37.).b*.0005)*uBeads*(1.-gCover)*far;" : ""}
  ${cloth ? "h+=(abs(texture(block,vAt*vec3(2.4,2.4,4.6)).r-.5)*.0045+abs(texture(block,vAt*vec3(5.1,5.1,9.)+.37).r-.5)*.0022);" : ""}
  normal=bumped(normal,-vViewPosition,h);
}`)
      .replace("#include <clearcoat_normal_fragment_begin>", "#ifdef USE_CLEARCOAT\nvec3 clearcoatNormal=normal;\n#endif")
      .replace("#include <aomap_fragment>", (cloth ? "if(!gl_FrontFacing){ reflectedLight.indirectDiffuse*=.25; reflectedLight.indirectSpecular*=.08; reflectedLight.directDiffuse*=.2; reflectedLight.directSpecular*=.05; }\n" : "") + "reflectedLight.indirectDiffuse*=vAo; reflectedLight.indirectSpecular*=mix(.25,1.,vAo); reflectedLight.directDiffuse*=mix(.45,1.,vAo); reflectedLight.directSpecular*=mix(.3,1.,vAo);\n#ifdef USE_CLEARCOAT\nclearcoatSpecularIndirect*=mix(.2,1.,vAo);\n#endif");
  };
  mat.customProgramCacheKey = () => `${key}|${beads > 0}|${cloth}|${!!squash}|${extra.length}`;
  return mat;
}

const S = (color, metalness, roughness, o = {}, more = {}) => dress(new THREE.MeshStandardMaterial({ color, metalness, roughness, ...more }), o);
const G = (color, metalness, roughness, o = {}, more = {}) => dress(new THREE.MeshPhysicalMaterial({ color, metalness, roughness, clearcoat: 1, clearcoatRoughness: .05, ...more }), o);
const PAINT = (fade) => `float facing=1.-abs(dot(normalize(vNormal),normalize(vViewPosition))); vec3 teal=mix(vec3(.0021,.162,.159),vec3(.0010,.037,.061),smoothstep(.15,.95,facing));
  diffuseColor.rgb=${fade ? "mix(vec3(.028,.024,.023),teal,smoothstep(.425,.56,vAt.z))" : "teal"};`;
const FOIL = `vec3 cellv=vec3(texture(block,floor(vAt*34.)/34.*3.1).a,texture(block,floor(vAt.zxy*34.)/34.*2.3).a,0.); vec3 rule=vec3(.55+.5*cellv.x,0.,.3+.8*cellv.y);
  float ph=fract(dot(normalize(cameraPosition-vWorld),rule)*6.+texture(block,vAt*2.2).r*3.); vec3 hue=clamp(abs(fract(ph+vec3(0.,2./3.,1./3.))*6.-3.)-1.,0.,1.); hue=mix(vec3(1.),hue,.62);
  float glint=smoothstep(.46,.1,abs(ph-.5)); vec3 foil=mix(vec3(.78,.80,.82),hue,glint*.75+.15);`;

export function materials(tex, flats) {
  const own = { grit: .7 }, M = {
    "Frame paint": G("#ffffff", .85, .34, { grit: 1, extra: PAINT(true), key: "p1" }), "Frame paint, no fade": G("#ffffff", .85, .34, { grit: 1, extra: PAINT(false), key: "p2" }),
    "Black anodised": S("#0b0c0d", .7, .32, own), "Gloss black": G("#08090a", 0, .25, own), "Black plastic": S("#101112", 0, .45, own), "Grip rubber": S("#0d0d0e", 0, .7, { grit: .5, beads: 0 }),
    "Brake steel": S("#a9a6a2", 1, .26, { grit: .5, beads: 0 }), "Silver crank": S("#8d9094", .85, .38, { grit: 1 }), Chain: S("#6f6860", 1, .35, { grit: 0, beads: 0 }), "Kashima gold": G("#a5732d", 1, .2, { grit: .3 }),
    "Maven green": S("#19b89a", .72, .3, { grit: .5 }), "Anodised blue": S("#0b62b8", 1, .28, own), "Anodised red": S("#b3140c", 1, .3, own), Brass: S("#b9a13a", 1, .3, own), Spokes: S("#0a0a0b", .6, .3, { grit: 0, beads: 0 }),
    Bottle: G("#07080c", 0, .16, own), "Grey strap": S("#5b6168", 0, .8, { beads: 0 }), Saddle: S("#0c0c0d", 0, .42, own), Pedal: S("#77797b", .9, .36, { grit: 1 }), "GX panel": S("#0b0c0d", 0, .3, own),
    "Pine needles": S("#7a4319", 0, .5, { grit: 0, beads: 0 }), "Green needles": S("#5f6a20", 0, .5, { grit: 0, beads: 0 }), "Mud crumbs": S("#33241a", 0, .75, { grit: 0, beads: 0 }),
    "Skin and neck tube": S("#0b0c0d", 0, .7, { grit: 0, beads: 0 }), Gloves: S("#0c0c0d", 0, .62, { grit: .4, low: -.5, high: 1.5 }), "Shoe upper": S("#0e0e0f", 0, .5, { grit: 1.1, low: -.6, high: .8 }), "Shoe sole": S("#121110", 0, .65, { grit: 1.3, low: -.6, high: .8 }), Laces: S("#171717", 0, .8, { beads: 0 }), "Glove print": S("#c9ccd0", 0, .55, { beads: 0 }),
    jacket: S("#0d141c", 0, .66, { grit: .55, low: .7, high: 1.5, cloth: true, beads: .8, key: "c" }, { side: THREE.DoubleSide }), pants: S("#0c0c10", 0, .68, { grit: 1.15, low: .25, high: 1.1, cloth: true, beads: .7, key: "c" }, { side: THREE.DoubleSide }), "jacket hood": S("#0d141c", 0, .62, { grit: .3, low: -.5, high: 1.5 }),
    "Helmet shell": G("#ffffff", 0, .42, { grit: .4, low: -.5, high: 1.6 }, { map: tex["helmet-shell"], clearcoat: .55 }), "Helmet visor": G("#ffffff", 0, .42, { grit: .4, low: -.5, high: 1.6 }, { map: tex["helmet-visor"], clearcoat: .55, side: THREE.DoubleSide }),
    "Helmet plastic": S("#0b0c0d", 0, .35, { grit: .2 }), "Helmet lining": S("#7d0d0b", 0, .9, { grit: 0, beads: 0 }), "Cheek pad": S("#8f0f0c", 0, .85, { grit: 0, beads: 0 }), "Goggle frame": S("#1a1c1e", 0, .5, { grit: .2 }), "Goggle lens": G("#4a5157", .85, .06, { grit: 0 }), "Helmet padding": S("#0a0a0a", 0, .9, { grit: 0, beads: 0 }), "Goggle strap": S("#08080a", 0, .8, { grit: .2, beads: 0 }),
  };
  for (const w of ["fwheel", "rwheel"]) {
    M["Tyre rubber " + w] = S("#141312", 0, .62, { grit: 1.2, low: 2, high: 3, squash: flats[w], beads: 0 });
    M["Tyre knobs " + w] = S("#171514", 0, .55, { grit: 1.4, low: 2, high: 3, squash: flats[w], beads: 0 });
  }
  const decal = (name, wheel) => {
    const [, art, colour, foil, worn] = /^sticker (\S+) (\S+) (\S+) (\S+)$/.exec(name), t = tex[art], shine = foil === "True";
    const print = `vec4 ink=texture2D(uArt,vUv2); float paper=ink.r; ${+worn ? `paper*=1.-${(+worn).toFixed(2)}*smoothstep(.50,.56,texture(block,vAt*9.).r);` : ""} diffuseColor.a=paper; if(paper<.02) discard;
      ${shine ? FOIL + (art === "nsmba" ? "foil*=mix(vec3(1.),vec3(.028,.468,.479),.42); foil=mix(foil,vec3(.005,.019,.042),ink.g);" : "") + " diffuseColor.rgb=foil;" : ""}`;
    const m = new THREE.MeshStandardMaterial({ color: shine ? "#ffffff" : colour, metalness: shine ? .6 : 0, roughness: shine ? .2 : .38, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    dress(m, { grit: .8, extra: print, squash: wheel && flats[wheel], key: "d" + art + worn, low: wheel ? 2 : .3, high: wheel ? 3 : .75 });
    const base = m.onBeforeCompile;
    m.onBeforeCompile = (s) => { base(s); s.uniforms.uArt = { value: t }; s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vUv2; varying vec3 vWorld;" + (s.vertexShader.includes("attribute vec2 uv") ? "" : "")).replace("#include <project_vertex>", "#include <project_vertex>\nvUv2=uv; vWorld=(modelMatrix*vec4(transformed,1.)).xyz;"); s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D uArt; varying vec2 vUv2; varying vec3 vWorld;"); };
    return m;
  };
  return (name, group) => {
    if (name.startsWith("Tyre")) return M[`${name} ${group}`];
    const wheel = /wheel/.test(group) && name.startsWith("sticker") ? group : "", id = name + wheel;
    return (M[id] ??= name.startsWith("sticker") ? decal(name, wheel) : S("#ff00ff", 0, .5));
  };
}
