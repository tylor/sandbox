import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { geometry, open } from "./model.js";
import { about, chainLoop, FORK, Linkage, REAR } from "./linkage.js";
import { Body } from "./body.js";
import { solidBike } from "./solid.js";
import { materials, noiseBlock, useNoise } from "./look.js";
import { height, terrain, up, World } from "./world.js";
import { POSES, REST } from "./poses.js";
import { panel } from "./panel.js";
import { offline } from "./offline.js";

const RAD = Math.PI / 180, V = (x, y, z) => new THREE.Vector3(x, y, z), M = () => new THREE.Matrix4(), $ = (q) => document.querySelector(q);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t, query = new URLSearchParams(location.search);
const spin = (axis, deg) => M().makeRotationAxis(axis, deg * RAD), X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);
const canvas = $("canvas"), note = $("#loading"), phone = matchMedia("(pointer: coarse)").matches, calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const say = (t) => { note.querySelector("p").textContent = t; };
addEventListener("unhandledrejection", (e) => { say(navigator.onLine ? "Something didn't load. Reload to try again." : "You're offline and this isn't saved on the device yet."); console.error(e.reason); });

// ---- load
const PICTURES = ["sky.jpg", "light.png", "floor-diff.jpg", "floor-nor.jpg", "trail-diff.jpg", "trail-nor.jpg", "bark.jpg", "fern.webp", "stone.jpg", "helmet-shell.jpg", "helmet-visor.jpg", ...["38", "assegai", "block", "bottle", "fox", "gx", "knolly", "maven", "maxxis", "minion", "nsmba", "oneup", "pm180", "saddle", "x2"].map((n) => n + ".png")];
let bytes = 0; const step = (n) => { bytes += n; $("#bar").style.setProperty("--k", Math.min(1, bytes / 4.0e6)); };
const loader = new THREE.TextureLoader(), tex = {};
const [bikeFile, riderFile, plantFile] = await Promise.all([open("rig/bike.bin", step), open("rig/rider.bin", step), open("rig/plants.bin", step), ...PICTURES.map(async (f) => {
  const t = await loader.loadAsync("rig/textures/" + f), n = f.split(".")[0]; tex[n] = t; t.anisotropy = 4;
  if (/^(sky|floor-diff|trail-diff|bark|helmet|fern|stone)/.test(n)) t.colorSpace = THREE.SRGBColorSpace;
  if (/^(floor|trail|bark)/.test(n)) t.wrapS = t.wrapT = THREE.RepeatWrapping;
})]);

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
// AgX with a little more contrast and colour, to sit with the graded sky
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace("vec3 CustomToneMapping( vec3 color ) { return color; }", "vec3 CustomToneMapping(vec3 color){ color=AgXToneMapping(color); color=pow(color,vec3(1.28))*1.32; return clamp(mix(vec3(dot(color,vec3(.2126,.7152,.0722))),color,1.22),0.,1.); }");
renderer.toneMapping = THREE.CustomToneMapping; renderer.toneMappingExposure = 1.5; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, 1, .05, 80); camera.up.set(0, 0, 1);
useNoise(noiseBlock());
const world = new World(scene, tex, renderer, plantFile, geometry), flats = { fwheel: { value: new THREE.Vector4(0, 0, 1, -9) }, rwheel: { value: new THREE.Vector4(0, 0, 1, -9) } }, look = materials(tex, flats);

// ---- the bike: one group for each moving part
const linkage = new Linkage(bikeFile.points), p = linkage.p, bike = new THREE.Group(), groups = {}; bike.matrixAutoUpdate = false; scene.add(bike);
const group = (n) => (groups[n] ??= (() => { const g = new THREE.Group(); g.matrixAutoUpdate = false; g.name = n; bike.add(g); return g; })());
const links = {};
for (const d of bikeFile.parts) {
  const g = geometry(bikeFile, d);
  if (d.kind === "link") { const m = new THREE.InstancedMesh(g, look("Chain", "frame"), 63); m.frustumCulled = false; m.castShadow = true; links[d.name.slice(5)] = m; bike.add(m); continue; }
  const m = new THREE.Mesh(g, look(d.mat, d.group)); m.castShadow = d.kind !== "decal" && !/needles|crumbs/.test(d.mat); m.receiveShadow = true; if (d.kind === "decal") m.renderOrder = 1; group(d.group).add(m);
}
// hoses bend between the parts they are tied to
const SIDES = 7, FINE = 7, hoses = bikeFile.cables.map((c) => {
  const pts = c.points.map((q) => V(...q)), n = (pts.length - 1) * FINE + 1, g = new THREE.BufferGeometry(), idx = [];
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < SIDES; j++) { const a = i * SIDES + j, b = i * SIDES + (j + 1) % SIDES; idx.push(a, b, b + SIDES, a, b + SIDES, a + SIDES); }
  for (const k of ["position", "normal"]) g.setAttribute(k, new THREE.BufferAttribute(new Float32Array(n * SIDES * 3), 3)); g.setAttribute("ao", new THREE.BufferAttribute(new Uint8Array(n * SIDES).fill(235), 1, true)); g.setIndex(idx);
  const m = new THREE.Mesh(g, look("Black plastic", "frame")); m.castShadow = true; m.frustumCulled = false; bike.add(m); return { ...c, pts, n, g };
});
function bendHoses(m) {
  const t = V(0, 0, 0), o = V(0, 0, 0), ref = V(0, 0, 0), q = V(0, 0, 0);
  for (const h of hoses) {
    const c = h.pts.map((v, i) => v.clone().applyMatrix4(m[h.a]).lerp(v.clone().applyMatrix4(m[h.b]), h.w[i])), at = (i) => (i < 0 ? c[0].clone().multiplyScalar(2).sub(c[1]) : i >= c.length ? c.at(-1).clone().multiplyScalar(2).sub(c.at(-2)) : c[i]), line = [];
    for (let i = 0; i < c.length - 1; i++) { const [a, b, d, e] = [at(i - 1), c[i], c[i + 1], at(i + 2)]; for (let k = 0; k < FINE + (i === c.length - 2); k++) { const s = k / FINE, w = [-s + 2 * s * s - s ** 3, 2 - 5 * s * s + 3 * s ** 3, s + 4 * s * s - 3 * s ** 3, -s * s + s ** 3]; line.push(V(0, 0, 0).addScaledVector(a, w[0] / 2).addScaledVector(b, w[1] / 2).addScaledVector(d, w[2] / 2).addScaledVector(e, w[3] / 2)); } }
    const P = h.g.attributes.position, N = h.g.attributes.normal; ref.set(0, 1, .01);
    line.forEach((v, i) => { t.copy(line[Math.min(i + 1, line.length - 1)]).sub(line[Math.max(i - 1, 0)]).normalize(); ref.addScaledVector(t, -ref.dot(t)).normalize(); o.copy(t).cross(ref); for (let j = 0; j < SIDES; j++) { const a = (j / SIDES) * Math.PI * 2; q.copy(ref).multiplyScalar(Math.cos(a)).addScaledVector(o, Math.sin(a)); N.setXYZ(i * SIDES + j, q.x, q.y, q.z); q.multiplyScalar(h.r).add(v); P.setXYZ(i * SIDES + j, q.x, q.y, q.z); } });
    P.needsUpdate = N.needsUpdate = true;
  }
}

// ---- the rider: clothes on a skeleton
const body = new Body(riderFile), bones = riderFile.bones.map(() => { const b = new THREE.Bone(); b.matrixAutoUpdate = false; return b; }), skeleton = new THREE.Skeleton(bones, bones.map(() => M())), rider = new THREE.Group(), skins = bones.map(() => M());
scene.add(rider);                                             // the bones stay out of the scene: build() places them itself
for (const d of riderFile.parts) { const m = new THREE.SkinnedMesh(geometry(riderFile, d), look(d.mat, "rider")); m.bindMode = THREE.DetachedBindMode; m.bind(skeleton, M()); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; rider.add(m); }

// ---- putting it all together for one set of numbers
const goal = { ...REST, ...POSES[0] }, now = { ...goal }, speed = Object.fromEntries(Object.keys(REST).map((k) => [k, 0])), hop = { fork: 0, rear: 0, body: 0, vf: 0, vr: 0, vb: 0 }, spots = {};
const TYRE = .368, SQUASH = .012, BINDTURN = M().set(...riderFile.turn.flat());
const SEAT = p.POST_TOP.clone().addScaledVector(p.UP, .032).add(V(-.055, 0, .012));
// which way each hand lay on the bar when the clothes were sewn: it can only roll so far from there
const aheadAtRest = [".L", ".R"].map((s) => { const b = riderFile.bones[body.at["wrist" + s]], j = body.J, R = M().set(b.R[0], b.R[1], b.R[2], 0, b.R[3], b.R[4], b.R[5], 0, b.R[6], b.R[7], b.R[8], 0, 0, 0, 0, 1); return j["finger3-1" + s].clone().sub(j["wrist" + s]).applyMatrix4(R).normalize().applyMatrix4(BINDTURN.clone().setPosition(0, 0, 0).multiply(spin(p.DOWN.clone().negate(), 2)).invert()); });

function lowest(centre, axis) {                                // the bottom of a tyre, and how far it is off the ground
  const n = up(centre.x, centre.y), d = n.clone().negate().addScaledVector(axis, n.dot(axis)), l = d.length(); d.multiplyScalar(l > .02 ? 1 / l : 0);
  const at = centre.clone().addScaledVector(d, TYRE - .0305).addScaledVector(n, -.0305), m = up(at.x, at.y);
  return { at, n: m, gap: (at.z - height(at.x, at.y)) * m.z };
}
function middle(low, hubs) {                                   // the box everything fits in, for framing the picture
  const pts = [...low.map((l) => l.at), ...hubs, body.spot("head").clone().add(V(0, 0, .2)), body.root.clone()], a = V(9, 9, 9), b = V(-9, -9, -9); pts.forEach((q) => { a.min(q); b.max(q); }); a.x = Math.min(a.x, hubs[0].x - .37); b.x = Math.max(b.x, hubs[1].x + .37);
  return { centre: a.clone().add(b).multiplyScalar(.5), box: b.sub(a) };
}
function build(s, ease = 0) {
  terrain.slope = s.slope; terrain.bank = s.bank; world.reshape();
  const fork = clamp(s.fork / 1000 + hop.fork, 0, FORK), rear = clamp(s.rear / 1000 + hop.rear, 0, REAR), first = linkage.pose({ fork, rear, steer: s.steer, crank: s.crank, post: s.post / 1000 }).m;
  const hubs = [p.REAR.clone().applyMatrix4(first.seatstay), p.FRONT.clone().applyMatrix4(first.lower)], turned = Y.clone().applyMatrix4(M().extractRotation(first.steer)), lay = spin(X, -s.lean);
  // set it down: pitch until both tyres touch, then lift the nose or the whole bike as asked
  let pitch = s.slope, z = .4, y0 = 0, rot, place, low;
  const put = (extra) => { rot = lay.clone().multiply(spin(Y, pitch - extra)); place = M().makeTranslation(0, y0, z).multiply(rot).multiply(M().makeTranslation(-p.BB.x - .19, 0, -p.BB.z)); low = [lowest(hubs[0].clone().applyMatrix4(place), Y.clone().applyMatrix4(rot)), lowest(hubs[1].clone().applyMatrix4(place), turned.clone().applyMatrix4(rot))]; };
  for (let k = 0; k < 12; k++) { put(0); z -= (low[0].gap + low[1].gap) / 2 + SQUASH; pitch += ((low[1].gap - low[0].gap) / 1.28 / RAD) * .9 * Math.max(.35, Math.cos(s.lean * RAD)); y0 -= (low[0].at.y + low[1].at.y) / 2; }
  for (let k = 0; k < 6; k++) { put(s.nose); z -= Math.min(low[0].gap, low[1].gap) + SQUASH; }
  const f = clamp(s.air / .35, 0, 1); if (f) y0 = mix(y0, 0, f); z += s.air; put(s.nose);
  bike.matrix.copy(place); bike.matrixWorldNeedsUpdate = true;
  const back = M().copy(place).invert();
  [["rwheel", 0, first.rwheel], ["fwheel", 1, first.fwheel]].forEach(([w, i]) => { low[i].hold = low[i].gap < 0; });

  // feet: soles level with the ground whatever the bike does, but always square to the pedal's axle
  const side = Y.clone().applyMatrix4(rot), fw = X.clone().addScaledVector(side, -side.x).normalize(), sole = M().makeBasis(fw, side, fw.clone().cross(side)), upFoot = V(0, 0, 0).setFromMatrixColumn(sole, 2);
  const tip = clamp(s.nose * .5 - (s.air > .1 ? 0 : s.slope * 0), -60, 60), heel = [s.heelL, s.heelR], feet = heel.map((h, k) => sole.clone().multiply(spin(Y, -tip * 1)).multiply(spin(Z, k ? -9 : 9)).multiply(spin(Y, -h)));
  const flat = heel.map((h) => { const d = X.clone().applyMatrix4(spin(Y, -tip - h)).applyMatrix4(sole).applyMatrix4(M().copy(rot).transpose()); return Math.atan2(-d.z, d.x) / RAD; });
  const { m, shock } = linkage.pose({ fork, rear, steer: s.steer, crank: s.crank, post: s.post / 1000, pedals: flat, wheels: [s.crank * 1.1, s.crank * 1.1 + 40] });
  for (const k in groups) { groups[k].matrix.copy(m[k]); groups[k].matrixWorldNeedsUpdate = true; }
  [["rwheel", 0], ["fwheel", 1]].forEach(([w, i]) => { const inv = M().copy(place).multiply(m[w]).invert(), at = low[i].at.clone(); at.z = height(at.x, at.y); at.applyMatrix4(inv); const n = low[i].n.clone().applyMatrix4(M().extractRotation(inv)).normalize(); flats[w].value.set(n.x, n.y, n.z, low[i].hold ? n.dot(at) : -9); });
  bendHoses(m);
  const q = M(), count = [0, 0]; chainLoop(p, m.seatstay, 126, s.crank * RAD * .0647).forEach(([x, zz, a], i) => { q.makeRotationAxis(Y, -a).setPosition(x, 0, zz); q.elements[13] = -.052; links[i % 2 ? "inner" : "outer"].setMatrixAt(count[i % 2]++, q); });
  links.inner.instanceMatrix.needsUpdate = links.outer.instanceMatrix.needsUpdate = true;

  // the rider hangs between the pedals and the bars, staying more upright than the bike
  const to = (v, g) => v.clone().applyMatrix4(m[g]).applyMatrix4(place), bb = p.BB.clone().applyMatrix4(place), frameUp = spin(X, -s.lean * .42), grips = [to(p.GRIP_L, "steer"), to(p.GRIP_R, "steer")], bar = grips[0].clone().sub(grips[1]);
  const bars = [bar, bar], openHand = [0, 0], ahead = aheadAtRest.map((d) => d.clone().applyMatrix4(M().extractRotation(m.steer)).applyMatrix4(rot));
  if (s.hand) { const k = s.hand > 0 ? 0 : 1, y = k ? -1 : 1; grips[k] = to(SEAT.clone().add(V(0, y * .058, 0)), "post"); bars[k] = V(-1, 0, .1).applyMatrix4(rot); openHand[k] = .30; ahead[k] = null; }
  const pedals = ["PL", "PR"].map((n, k) => p[n].clone().applyMatrix4(m.crank).add(V(0, k ? -.052 : .052, 0)).applyMatrix4(place)), hips = bb.clone().add(V(s.fore, s.side, s.high + hop.body).applyMatrix4(frameUp));
  body.pose({ ease, bend: [1, -1].map((y) => .17 * clamp((y * s.lean - 12) / 36, 0, 1)), safe: V(p.BB.x - .16, 0, p.BB.z + .66).applyMatrix4(place), solid: solidBike(p, m, place), hipRoll: -s.lean * .58 * .45, world: frameUp, hips, grips, bars, pedals, feet, up: [upFoot, upFoot], chest: s.chest, curl: s.curl, twist: s.twist + Math.atan2(-bar.x, bar.y) / RAD * (s.hand ? .35 : .45), tilt: s.tilt + Math.atan2(bar.z, bar.y) / RAD * (Math.abs(s.lean) > 60 ? .12 : .28), look: s.look, turnHead: s.turn, elbowOut: s.elbows, kneeOut: [s.kneeL, s.kneeR], open: openHand, hold: s.hand ? (s.hand > 0 ? "R" : "L") : null, ahead });
  body.skin(skins); skins.forEach((k, i) => bones[i].matrixWorld.copy(k)); skeleton.update();

  Object.assign(spots, { hips: body.root.clone(), chest: body.spot("spine01").clone(), head: body.spot("head").clone().add(V(.03, 0, .08)), bar: grips[s.hand > 0 ? 1 : 0].clone(), fork: to(p.FRONT.clone().add(V(0, .09, 0)), "lower"), rear: to(p.REAR.clone().add(V(0, .10, 0)), "seatstay"), frame: to(p.BB.clone().add(V(.27, .05, .32)), "frame"), saddle: to(SEAT.clone().add(V(-.02, 0, .03)), "post") });
  Object.assign(spots, { ...middle(low, hubs.map((h) => h.clone().applyMatrix4(place))), forkWay: p.DOWN.clone().negate().applyMatrix4(m.steer).sub(V(0, 0, 0)), rot, place, fork_: fork, rear_: rear, shock });
  world.touch(low, bb); const c = spots.centre; world.key.target.position.copy(c); world.key.position.set(c.x - 1.6, c.y - 3.0, c.z + 5.4); world.fill.target.position.copy(c); world.fill.position.set(c.x + 3.2, c.y + 4.5, c.z + 2.6);
}

// ---- camera
const orbit = new OrbitControls(camera, canvas); Object.assign(orbit, { enableDamping: !calm, dampingFactor: .09, minDistance: .7, maxDistance: 9.5, enablePan: true, zoomToCursor: true, rotateSpeed: .8 }); orbit.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
const seen = { a: 0, e: 0, d: 0, t: null };
function aimCamera([a, e, d], quick) { const half = Math.tan(camera.fov * RAD / 2), c = Math.abs(Math.cos(a * RAD)), b = spots.box, wide = b.x * c + Math.max(b.y, .8) * Math.sqrt(1 - c * c);
  Object.assign(seen, { a: (90 - a) * RAD, e: e * RAD, d: d * Math.max((b.z / 2 / half) * 1.2, (wide / 2 / half / camera.aspect) * 1.1) + .35, t: calm || quick ? 1 : 0, from: camera.position.clone(), look: orbit.target.clone() }); if (quick) glide(1); }
function glide(t) {
  const k = t * t * (3 - 2 * t), c = spots.centre, off = V(Math.cos(seen.a) * Math.cos(seen.e), Math.sin(seen.a) * Math.cos(seen.e), Math.sin(seen.e)).multiplyScalar(seen.d);
  orbit.target.lerpVectors(seen.look, c, k); const sph = (v) => { const r = Math.max(v.length(), 1e-6); return [r, Math.atan2(v.y, v.x), Math.asin(clamp(v.z / r, -1, 1))]; }, A = sph(seen.from.clone().sub(seen.look)), B = sph(off); let da = B[1] - A[1]; da = Math.atan2(Math.sin(da), Math.cos(da));
  const r = mix(A[0], B[0], k), az = A[1] + da * k, el = mix(A[2], B[2], k); camera.position.set(Math.cos(az) * Math.cos(el), Math.sin(az) * Math.cos(el), Math.sin(el)).multiplyScalar(r).add(orbit.target); camera.position.z = Math.max(camera.position.z, height(camera.position.x, camera.position.y) + .12);
}

// ---- time: everything eases to where it was asked to go, and nothing is drawn while nothing moves
let again = false, dirty = 3, last = 0, bouncing = false, slow = 0, ratio = Math.min(devicePixelRatio, phone ? 2 : 2);
const wake = () => { dirty = Math.max(dirty, 2); };
function advance(dt) {
  let moving = false;
  for (const k in speed) { if (k === "hand") { now.hand = goal.hand; continue; } const w = 11, x = now[k] - goal[k], size = Math.max(Math.abs(goal[k]), 1); if (Math.abs(x) < size * 2e-4 && Math.abs(speed[k]) < size * 2e-3) { if (x) { now[k] = goal[k]; moving = true; } speed[k] = 0; continue; } moving = true; if (calm) { now[k] = goal[k]; speed[k] = 0; continue; } const j = speed[k] + w * x, e = Math.exp(-w * dt); now[k] = goal[k] + (x + j * dt) * e; speed[k] = (speed[k] - w * j * dt) * e; }
  if (bouncing) { // a push into the bike: springs with a little less damping than the real thing, so you can see it work
    const n = Math.ceil(dt / .004), h = dt / n; for (let i = 0; i < n; i++) { hop.vf += (-hop.fork * 150 - hop.vf * 9) * h; hop.vr += (-hop.rear * 130 - hop.vr * 8) * h; hop.vb += (-hop.body * 95 - hop.vb * 9) * h; hop.fork += hop.vf * h; hop.rear += hop.vr * h; hop.body += hop.vb * h; }
    if (Math.abs(hop.fork) + Math.abs(hop.rear) + Math.abs(hop.body) < 4e-4 && Math.abs(hop.vf) + Math.abs(hop.vr) + Math.abs(hop.vb) < 4e-3) { Object.assign(hop, { fork: 0, rear: 0, body: 0, vf: 0, vr: 0, vb: 0 }); bouncing = false; } moving = true;
  }
  return moving;
}
let W = 0, H = 0, first = true;
function resize() { const r = canvas.parentElement.getBoundingClientRect(), w = Math.round(r.width), h = Math.round(r.height); if (w === W && h === H) return; W = w; H = h; renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); wake(); }
let ui; const before = V(0, 0, 0);
function frame(ms) {
  requestAnimationFrame(frame); const dt = clamp((ms - last) / 1000, .001, .05); slow = last && ms - last > 30 && dirty > 1 ? slow + 1 : Math.max(0, slow - 1); last = ms; resize();
  if (slow > 40 && ratio > 1) { ratio = Math.max(1, ratio * .8); slow = 0; renderer.setPixelRatio(ratio); renderer.setSize(W, H, false); wake(); }
  if (advance(dt) || again) { before.copy(spots.centre); build(now, calm ? 0 : 1 - Math.exp(-9 * dt)); again = !body.settled; if (seen.t === null || seen.t >= 1) { const d = spots.centre.clone().sub(before); if (d.length() < .3 && !ui?.dragging) { orbit.target.add(d); camera.position.add(d); } } ui?.show(now, spots); wake(); }
  if (seen.t !== null && seen.t < 1) { seen.t = Math.min(1, seen.t + dt / .9); glide(seen.t); wake(); }
  if (orbit.update()) wake();
  const floor = height(camera.position.x, camera.position.y) + .1; if (camera.position.z < floor) { camera.position.z = floor; camera.lookAt(orbit.target); }
  if (dirty > 0) { dirty--; scene.fog.density = .058 * clamp(3.8 / camera.position.distanceTo(orbit.target), .5, 1); renderer.render(scene, camera); ui?.place(camera, W, H, spots); if (first) { first = false; note.classList.add("done"); setTimeout(() => note.remove(), 700); window.ready = true; offline(); } }
}
orbit.addEventListener("change", wake); orbit.addEventListener("start", () => { seen.t = 1; });

const api = { goal, now, spots, camera, wake, canvas,
  set(o) { Object.assign(goal, o); wake(); },
  start(i, quick) { const q = POSES[i]; for (const k in REST) goal[k] = q[k]; if (quick) { Object.assign(now, goal); build(now); } const keep = { ...now }; if (!quick) { const shown = body.shown; Object.assign(now, goal); const c = [{ ...hop }]; Object.assign(hop, { fork: 0, rear: 0, body: 0 }); build(now); const end = { centre: spots.centre, box: spots.box }; Object.assign(now, keep); Object.assign(hop, c[0]); body.shown = shown; build(now, 1e-9); Object.assign(spots, end); } aimCamera(q.view, quick); wake(); },
  // where a spot would be if one number were a little different
  probe(k, by, spot) { const t = { ...now }; if (k) t[k] += by; const keep = { ...spots }, shown = body.shown; build(t); const q = spots[spot].clone(); Object.assign(spots, keep); body.shown = shown; wake(); again = true; return q; },
  bounce() { hop.vf += 1.5; hop.vr += 1.45; hop.vb -= 1.9; bouncing = true; wake(); },
  rain(v) { world.rain.visible = v; wake(); }, person(v) { rider.visible = v; wake(); }, stroke: linkage.stroke };
if (query.has("bare")) document.body.classList.add("bare");
resize();
const from = clamp(+(query.get("pose") ?? 0), 0, POSES.length - 1);
api.start(from, true);
for (const k in REST) if (query.has(k)) goal[k] = now[k] = +query.get(k);
build(now); if (query.has("view")) aimCamera(query.get("view").split(",").map(Number), true); else aimCamera(POSES[from].view, true);
ui = panel(api, POSES, from); ui.show(now, spots);
{ const same = POSES.findIndex((q) => Object.keys(REST).every((k) => Math.abs(q[k] - goal[k]) < 1e-3)); document.querySelectorAll("#poses button").forEach((b, i) => b.setAttribute("aria-pressed", i === same)); }   // a shared link may not be any of the starting positions
Object.assign(window, { rig: api, body, renderer });
requestAnimationFrame(frame);
