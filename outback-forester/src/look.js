// How the cars are drawn: painted, or printed in one ink. What each spot is made of comes from outlines seen square on from the side, the front and the back.
import * as THREE from "three"; import PANES from "./panes.json";
const VIEW = { side: [1.1, 5.2], front: [-1.2, 2.4], rear: [-1.2, 2.4] }, Z = [-.05, 1.85];
// Each view becomes two pictures: glass, gloss, plastic; and as-modelled, shut lines, plate or badge.
const TONE = { paint: ["#000", "#000"], glass: ["#f00", "#000"], gloss: ["#0f0", "#000"], clad: ["#00f", "#000"], keep: ["#000", "#f00"], plate: ["#000", "#00f"], badge: ["#0f0", "#00f"] };
export function masks(car) {
  const out = {}; for (const [k, [a, w]] of Object.entries(VIEW)) { const px = k === "side" ? 4096 / w : 2048 / w, W = Math.round(w * px), H = Math.round((Z[1] - Z[0]) * px);
    [0, 1].forEach((n) => { const c = document.createElement("canvas"); c.width = W; c.height = H; const g = c.getContext("2d"); g.fillStyle = "#000"; g.fillRect(0, 0, W, H); g.lineJoin = "round"; g.lineCap = "round"; g.globalCompositeOperation = "source-over";
      for (const [m, p] of car[k]) for (const s of k === "side" ? [-1] : [1, -1]) { const q = p.map(([x, z]) => [(k === "side" ? a - x : s * x - a) * px, (Z[1] - z) * px]); g.beginPath();
        if (m === "seam") { if (!n) continue; q.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.strokeStyle = "#0f0"; g.globalCompositeOperation = "lighten"; g.lineWidth = .0045 * px; g.stroke(); g.globalCompositeOperation = "source-over"; continue; }
        const r = m === "badge" ? 0 : .012 * px; q.forEach((P, i) => { const A = q[(i + q.length - 1) % q.length], B = q[(i + 1) % q.length], cut = (E) => { const d = Math.hypot(E[0] - P[0], E[1] - P[1]) || 1, t = Math.min(r, d * .45) / d; return [P[0] + (E[0] - P[0]) * t, P[1] + (E[1] - P[1]) * t]; }, u = cut(A), v = cut(B); if (i) g.lineTo(...u); else g.moveTo(...u); g.quadraticCurveTo(...P, ...v); }); g.closePath(); g.fillStyle = TONE[m][n]; g.fill(); }
      const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.flipY = false; out[k + n] = t; }); }
  const r = new Float32Array(256), [x0, x1] = [1, -4]; for (let i = 0; i < 256; i++) { const x = x0 + (x1 - x0) * i / 255, p = car.rail; let j = 0; while (j < p.length - 2 && x < p[j + 1][0]) j++; const [A, B] = [p[j], p[j + 1]]; r[i] = A[1] + (B[1] - A[1]) * Math.min(1, Math.max(0, (x - A[0]) / (B[0] - A[0]))); }
  out.rail = new THREE.DataTexture(r, 256, 1, THREE.RedFormat, THREE.FloatType); out.rail.needsUpdate = true; return out;
}
export const uniforms = (id, car, m, base) => ({ pane: { value: ["side", "front", "rear"].flatMap((k) => { const [, x, z, xx, xz, zz] = PANES[id][k]; return [new THREE.Vector3(x, 2 * xx, xz), new THREE.Vector3(z, xz, 2 * zz)]; }) }, wiper: { value: car.wiper }, side0: { value: m.side0 }, side1: { value: m.side1 }, front0: { value: m.front0 }, front1: { value: m.front1 }, rear0: { value: m.rear0 }, rear1: { value: m.rear1 }, rail: { value: m.rail }, look: { value: base }, wb: { value: car.wb }, tyre: { value: car.tyre }, rim: { value: car.rim }, railY: { value: car.railY }, mirror: { value: new THREE.Vector3(...car.mirror) }, cut: { value: new THREE.Vector4(0, 1, 0, 0) }, cutOn: { value: 0 }, shift: { value: 0 }, bend: { value: 0 }, fade: { value: 1 }, other: { value: null }, off: { value: 0 } });
const V = "attribute vec3 bent, seen, faced; uniform float bend; varying vec3 vP, vR, vW, vM; varying vec2 vT;\n", vBody = "vR = seen; vP = position; vM = faced; vT = uv;";
const F = `uniform sampler2D side0, side1, front0, front1, rear0, rear1, rail, look; uniform float wb, tyre, rim, railY, cutOn, fade; uniform vec3 mirror, pane[6]; uniform float wiper; uniform vec4 cut; varying vec3 vP, vR, vW, vM; varying vec2 vT;
struct Spot { vec3 a; vec3 b; vec3 n; float tyre; float rim; float dark; };
Spot spot(){ vec3 p = vR, n = normalize(vM); Spot s; s.a = s.b = vec3(0.); s.tyre = s.rim = s.dark = 0.; float ay = abs(p.y);
  vec2 qs = vec2((1.1 - p.x) / 5.2, (1.85 - p.z) / 1.9), qf = vec2((p.y + 1.2) / 2.4, qs.y); vec3 s0 = texture2D(side0, qs).rgb, s1 = texture2D(side1, qs).rgb, f0 = texture2D(front0, qf).rgb, f1 = texture2D(front1, qf).rgb, r0 = texture2D(rear0, qf).rgb, r1 = texture2D(rear1, qf).rgb;
  float glasshouse = step(1.12, p.z), ws = smoothstep(.38, .46, abs(n.y)) * step(.45, ay), wf = smoothstep(mix(.22, .08, glasshouse), mix(.30, .14, glasshouse), n.x) * step(mix(.25, -1.35, glasshouse), p.x), wr = smoothstep(.22, .30, -n.x) * step(p.x, mix(-3.25, -2.95, glasshouse));
  float side = 1. - smoothstep(.55, .72, abs(n.y)); wf = max(wf, step(.55, p.x) * step(p.z, .97) * side); wr = max(wr, step(p.x, -wb - .62) * step(p.z, 1.14) * side); wr = max(wr, step(p.x, -wb - .50) * step(1.20, p.z) * step(p.z, 1.46) * side);
  if (glasshouse > .5 && p.z > 1.17) { wf *= step(abs(n.y), .80); }
  s.a = max(s0 * ws, max(f0 * wf, r0 * wr)); s.b = max(s1 * ws, max(f1 * wf, r1 * wr)); s.a *= 1. - s.b.r;
  vec3 h = vec3(1., abs(vP.y), vP.z); s.n = s0.r + s0.g * glasshouse > .5 && ws > .5 ? vec3(-dot(pane[0], vec3(1., vP.x, vP.z)), 1., -dot(pane[1], vec3(1., vP.x, vP.z))) : p.x > -1.6 ? vec3(1., -dot(pane[2], h), -dot(pane[3], h)) : vec3(-1., dot(pane[4], h), dot(pane[5], h)); s.n = normalize(s.n); if (p.y < 0.) s.n.y = -s.n.y;
  float w = min(length(p.xz - vec2(0., tyre)), length(p.xz - vec2(-wb, tyre))); if (ay > .60 && w < tyre * 1.012) { s.a = s.b = vec3(0.); s.rim = 1. - smoothstep(rim - .002, rim + .002, w); s.tyre = 1. - s.rim; }
  else if ((w < .57 && ay < (p.z < .56 ? .80 : .86) && p.z < .95) || (n.z < -.35 && p.z < .40 && ay < .80) || (p.z < .5 && ay < .62 && p.x < .7 && p.x > -wb - .7)) { s.a = s.b = vec3(0.); s.dark = 1.; }
  if (w < .47 && p.z < .9 && s.tyre + s.rim + s.dark < .5) { s.b = vec3(0.); s.a = vec3(0., 0., 1.); }
  if (p.x < wiper && p.z > 1.195 && p.z < 1.32 && ay < .6) { s.b = vec3(0.); s.a = vec3(0., 0., 1.); }
  if (p.z > 1.04 && p.z < 1.30 && p.x < mirror.x && p.x > mirror.y && ay > mirror.z + .45 * max(0., 1.2 - p.z)) { s.b = vec3(0.); s.a = vec3(0., 1., 0.); s.n = vec3(0.); }
  if (ay > railY && ay < .62 && p.x < -.94 && p.z > texture2D(rail, vec2((1. - p.x) / 5., .5)).r + (ay < railY + .02 ? .012 : 0.)) { s.b = vec3(0.); s.a = vec3(0., 0., 1.); }
  return s; }
vec3 asIs(){ vec3 c = texture2D(look, vT).rgb; float l = dot(c, vec3(.3, .59, .11)); float hot = smoothstep(.10, .25, c.r - max(c.g, c.b)); return mix(vec3(l), c, hot); }
void trimAway(){ if (cutOn > .5 && dot(cut.xyz, vW) + cut.w < 0.) discard; }
`;
const place = "transformed = mix(position, bent, bend); vW = (modelMatrix * vec4(transformed, 1.)).xyz;";
export function painted(u, colour, normalMap) {
  const m = new THREE.MeshPhysicalMaterial({ color: colour, roughness: .42, metalness: .35, clearcoat: 1, clearcoatRoughness: .04, normalMap, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => { Object.assign(s.uniforms, u); s.vertexShader = V + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n" + vBody + place);
    s.fragmentShader = F + s.fragmentShader.replace("void main() {", "void main() {\n trimAway(); Spot q = spot(); vec3 look3 = asIs();")
      .replace("#include <color_fragment>", `vec3 k = diffuseColor.rgb * (1. - .9 * q.b.g); float some = q.a.r + q.a.g + q.a.b; k = mix(k, (vec3(.009, .011, .013) * q.a.r + vec3(.011) * q.a.g + vec3(.040, .041, .043) * q.a.b) / max(some, .001), min(1., some)); k = mix(k, look3 * 1.25, q.b.r); k = mix(k, vec3(.62, .64, .63), q.b.b * (1. - q.a.g)); k = mix(k, vec3(.30, .32, .34), q.b.b * q.a.g);
        k = mix(k, vec3(.020), q.tyre); k = mix(k, look3 * 1.5, q.rim); k = mix(k, vec3(.008), q.dark); if (!gl_FrontFacing) k = vec3(.006); diffuseColor.rgb = k; diffuseColor.a *= fade; float any = clamp(q.a.r + q.a.g + q.a.b + q.b.r + q.b.b + q.tyre + q.rim + q.dark, 0., 1.), dull = clamp(q.a.b + q.tyre + q.dark + (q.b.b * (1. - q.a.g)), 0., 1.);`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(mix(roughness, .10, any), .68, dull); roughnessFactor = mix(roughnessFactor, .30, max(q.b.r, q.rim));")
      .replace("#include <metalnessmap_fragment>", "float metalnessFactor = metalness * (1. - any) + .75 * q.rim + .8 * q.b.b * q.a.g;")
      .replace("#include <clearcoat_normal_fragment_begin>", "").replace("#include <clearcoat_normal_fragment_maps>", "").replace("#include <normal_fragment_maps>", "vec3 clearN; vec3 plainN = normal;\n#include <normal_fragment_maps>\n normal = normalize(mix(normal, plainN, clamp(max(q.b.b, smoothstep(1.57, 1.62, vR.z) * step(.9, normalize(vM).z)), 0., 1.))); float pn = clamp(q.a.r + q.a.g * step(1.12, vR.z) * step(.55, abs(vR.y)) * step(.6, abs(q.n.y)), 0., 1.) * step(.5, length(q.n)); normal = normalize(mix(normal, normalize((viewMatrix * vec4(q.n + 1e-5, 0.)).xyz) * (gl_FrontFacing ? 1. : -1.), pn)); clearN = normal; vec3 clearcoatNormal = normalize(mix(plainN, normal, max(pn, .0) + (1. - pn)));")
      .replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n material.clearcoat *= (1. - max(dull, max(q.rim, q.a.r))) * (gl_FrontFacing ? 1. : 0.);"); };
  m.customProgramCacheKey = () => "painted"; return m;
}
// Ink: darker where the surface turns away, solid along edges. In mode 1 the colour says how far this car stands outside the other.
export function inked(u, colour) {
  return new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...u, ink: { value: new THREE.Color(colour) }, plus: { value: new THREE.Color() }, minus: { value: new THREE.Color() }, mode: { value: 0 } },
    vertexShader: `attribute float gap; varying float vG; varying vec3 vN, vE; ${V} void main(){ vec3 transformed; ${vBody} ${place} vG = gap; vec4 e = viewMatrix * vec4(vW, 1.); vE = e.xyz; vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * e; }`,
    fragmentShader: F + `uniform vec3 ink, plus, minus; uniform float mode; varying float vG; varying vec3 vN, vE;
      void main(){ trimAway(); Spot q = spot(); vec3 n = normalize(vN); if (!gl_FrontFacing) n = -n; vec3 e = isOrthographic ? vec3(0., 0., 1.) : normalize(-vE); float f = clamp(dot(n, e), 0., 1.), lit = clamp(dot(n, normalize(vec3(-.3, .8, .55))), 0., 1.);
      vec3 d = fwidth(q.a) + vec3(fwidth(q.b.r), 0., 0.); float edge = clamp(max(d.x, max(d.y, d.z)) * 1.6, 0., 1.), line = max(q.b.g, edge * .8), look1 = 1. - clamp(dot(asIs(), vec3(.33)) * 2., 0., 1.);
      float k = .28 + .26 * (1. - lit) + .5 * pow(1. - f, 3.) + .24 * q.a.r + .20 * q.a.g + .14 * q.a.b + .16 * q.tyre + .3 * q.dark + (q.b.r + q.rim) * .34 * look1; k = max(k, line * .92); vec3 c = mix(vec3(1.), ink, clamp(k, 0., 1.));
      if (mode > .5) { float g = clamp(vG / .10, -1., 1.); c = mix(vec3(.95), g > 0. ? plus : minus, pow(abs(g), .8)) * (.60 + .40 * lit + .06 * f); c *= 1. - .22 * max(q.a.r, q.a.g) - .25 * (q.b.r + q.rim) * look1; if (q.tyre + q.rim + q.dark > .5) c = vec3(.34, .35, .37) * (.5 + .6 * lit) * (1. - .4 * look1 * q.rim); c = mix(c, vec3(.16, .17, .19), line * .5); }
      gl_FragColor = vec4(c, 1.); }` });
}
// Bright overhead, pale walls, a darker floor, and one long soft light either side.
export function studio(renderer) {
  const pm = new THREE.PMREMGenerator(renderer), s = new THREE.Scene(); s.add(new THREE.Mesh(new THREE.SphereGeometry(20, 64, 48), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: "varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }",
    fragmentShader: `varying vec3 d; void main(){ vec3 n = normalize(d); float z = n.z; vec3 c = mix(vec3(.30,.31,.31), vec3(.62,.65,.67), smoothstep(-.03,.05,z)); c = mix(c, vec3(1.05,1.08,1.10), smoothstep(.10,.95,z)); c *= mix(.45, 1., smoothstep(-.7,-.02,z)); float a = abs(n.y); c += 2.4*smoothstep(.36,.46,z)*smoothstep(.72,.60,z)*smoothstep(.45,.75,a); c += 1.6*smoothstep(.93,.98,z); gl_FragColor = vec4(c,1.); }` }))); return pm.fromScene(s, 0, .1, 50).texture;
}
