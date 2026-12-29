import * as THREE from "three"; import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"; 
import { CARS } from "./cars.js"; import { shell } from "./shell.js"; import { bodyGeometry, blend, details, fill, gaps, load, outline, shared } from "./model.js"; import { carUniforms, inked, painted, studio } from "./look.js";
const $ = (q) => document.querySelector(q), V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), query = new URLSearchParams(location.search);
const INK = { o26: "#0094a3", f26: "#ff4a36" }, PAINT = { o26: "#16606a", f26: "#b8341f" }, PAPER = "#eef0ec";
const canvas = $("canvas"), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.autoClear = false; renderer.localClippingEnabled = true; renderer.setClearColor(PAPER);
const scene = new THREE.Scene(); scene.environment = studio(renderer); scene.environmentIntensity = .85;
const sun = new THREE.DirectionalLight("#fff", 1.6); sun.position.set(2, 4, 8); sun.castShadow = true; Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 16 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 9; sun.shadow.blurSamples = 16; sun.shadow.bias = -.0006; sun.shadow.normalBias = .02; scene.add(sun, sun.target); sun.target.position.set(-1.4, 0, 0);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: .32 })); ground.receiveShadow = true; scene.add(ground);

// ---- the cars
const knife = new THREE.Plane(V(0, 1, 0), 0), files = Object.fromEntries(await Promise.all(["o26", "f26"].map(async (id) => [id, await load(id)])));
class Car {
  constructor(id) {
    this.id = id; this.u = carUniforms(); this.geo = bodyGeometry(); this.group = new THREE.Group(); this.clip = knife.clone(); scene.add(this.group);
    const flat = (color, o = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: .6, side: THREE.DoubleSide, clippingPlanes: [], ...o }), iu = { cut: this.u.cut, cutOn: this.u.cutOn, shift: this.u.shift };
    this.paint = { body: painted(this.u, PAINT[id]), rubber: flat("#333436", { roughness: .8 }), rim: flat("#b9bdbf", { metalness: .9, roughness: .28 }), disc: flat("#5b5e60", { metalness: .8, roughness: .45 }), plate: flat("#d9dbd6", { roughness: .5 }), dark: flat("#0a0a0b", { roughness: .9 }), well: flat("#070708", { roughness: 1 }), plastic: flat("#3a3c3e", { roughness: .5 }), gloss: flat("#0b0c0d", { roughness: .15, clearcoat: 1 }), paint: flat(PAINT[id], { metalness: .35, roughness: .42, clearcoat: 1, clearcoatRoughness: .04 }), badge: flat("#c4c9cc", { metalness: 1, roughness: .2 }) };
    this.body = new THREE.Mesh(this.geo, this.paint.body); this.body.castShadow = true; this.group.add(this.body); this.bits = details(this.paint); this.group.add(this.bits.group);
    this.ink = { body: inked(this.u, INK[id]), bits: inked(iu, INK[id], false) }; this.kind = new Map(); this.group.traverse((o) => { if (o.isMesh) this.kind.set(o, o.material); });
  }
  set(a, b = null, t = 0) { const A = files[a], B = files[b ?? a]; A.pts ??= shell(CARS[a]); B.pts ??= shell(CARS[b ?? a]); this.car = b ? blend(CARS[a], CARS[b], t) : CARS[a]; fill(this.geo, A.pts, b ? B.pts : null, t); const u = this.u; u.mapA.value = A.map; u.mapB.value = B.map; u.mixAB.value = t; u.arch.value = this.car.tyre * 1.15; u.hubZ.value = this.car.tyre + .015; u.base.value = this.car.wb; this.bits.place(this.car, this.geo); }
  dress(ink) { for (const [o, m] of this.kind) o.material = ink ? (o === this.body ? this.ink.body : this.ink.bits) : m; }
  cut(plane) { const u = this.u; u.cutOn.value = plane ? 1 : 0; if (plane) { this.clip.copy(plane); u.cut.value.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant); } for (const m of Object.values(this.paint)) if (m !== this.paint.body) m.clippingPlanes = plane ? [this.clip] : []; }
}
const O = new Car("o26"), F = new Car("f26"); O.set("o26"); F.set("f26");

// ---- where they stand and what's on
const state = { mode: query.get("mode") ?? "over", view: query.get("view") ?? "corner", align: query.get("align") ?? "wheels", split: query.get("split") ?? "middle", at: .5, blend: .5 };
const MODES = { over: ["Overlay", ""], split: ["Split", ""], gap: ["Gaps", ""], blend: ["Blend", ""], side: ["Apart", ""] }, ALIGN = { wheels: "Wheels", nose: "Nose", middle: "Middle", tail: "Tail" };
const nose = (c) => c.ahead, tail = (c) => -c.wb - c.behind, shiftFor = (k) => { const a = CARS.o26, b = CARS.f26; return k === "nose" ? nose(a) - nose(b) : k === "tail" ? tail(a) - tail(b) : k === "middle" ? (nose(a) + tail(a) - nose(b) - tail(b)) / 2 : 0; };
let dirty = 3; const wake = () => { dirty = Math.max(dirty, 3); };
let blended = false, gapFor = null;
function arrange() {
  const m = state.mode, dx = shiftFor(state.align), ink = m === "over" || m === "gap", apart = m === "side"; if (blended && m !== "blend") { O.set("o26"); O.paint.body.color.set(PAINT.o26); O.paint.paint.color.set(PAINT.o26); blended = false; }
  O.group.position.set(0, apart ? 1.25 : 0, 0); F.group.position.set(apart ? 0 : dx, apart ? -1.25 : 0, 0); O.u.shift.value = 0; F.u.shift.value = F.group.position.x; O.dress(ink); F.dress(ink); O.group.visible = true; F.group.visible = m !== "blend"; O.cut(null); F.cut(null);
  if (m === "split") { const L = [Math.max(nose(CARS.o26), nose(CARS.f26) + dx), Math.min(tail(CARS.o26), tail(CARS.f26) + dx)], x = L[1] + (L[0] - L[1]) * (1 - state.at); const n = state.split === "middle" ? V(0, 1, 0) : V(1, 0, 0), k = state.split === "middle" ? 0 : -x; O.cut(new THREE.Plane(n.clone(), k)); F.cut(new THREE.Plane(n.clone().negate(), -k)); }
  if (m === "gap") { if (gapFor !== state.align) { gaps(O.geo, F.geo, dx); gaps(F.geo, O.geo, -dx); gapFor = state.align; } for (const [c, a, b] of [[O, INK.o26, INK.f26], [F, INK.f26, INK.o26]]) for (const q of Object.values(c.ink)) { q.uniforms.mode.value = 1; q.uniforms.plus.value.set(a); q.uniforms.minus.value.set(b); } O.group.visible = false; if (state.on === "o") { O.group.visible = true; F.group.visible = false; } } else for (const c of [O, F]) for (const q of Object.values(c.ink)) q.uniforms.mode.value = 0;
  if (m === "blend") { O.set("o26", "f26", state.blend); const c = new THREE.Color(PAINT.o26).lerp(new THREE.Color(PAINT.f26), state.blend); O.paint.body.color.copy(c); O.paint.paint.color.copy(c); blended = true; }
  wake();
}
function alike() { if (blended) O.set("o26"); const dx = shiftFor(state.align), f = (axis, up, lo, hi, n) => shared(outline(O.geo, axis, up, lo, hi, n), outline(F.geo, axis, up, lo, hi, n, dx)); return [["from the side", f(0, 2, -4.2, 1.6, 300)], ["from the front", f(1, 2, -1.1, 1.1, 120)], ["from above", f(0, 1, -4.2, 1.6, 300)]]; }

// ---- camera
const persp = new THREE.PerspectiveCamera(24, 1, .1, 80), flat = new THREE.OrthographicCamera(-1, 1, 1, -1, -20, 60); for (const c of [persp, flat]) c.up.set(0, 0, 1);
let camera = persp; const orbit = new OrbitControls(persp, canvas); Object.assign(orbit, { enableDamping: !calm, dampingFactor: .1, maxPolarAngle: Math.PI * .495, minDistance: 2, maxDistance: 24, zoomToCursor: true, minZoom: .5, maxZoom: 8 }); orbit.addEventListener("change", wake); orbit.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
const VIEWS = { corner: ["Corner", [.80, .62, .30]], back: ["Back", [-.82, .62, .32]], side: ["Side", [0, 1, 0]], front: ["Front", [1, 0, 0]], rear: ["Tail", [-1, 0, 0]], top: ["Top", [0, .001, 1]] };
function aim(k) {
  const [, d] = VIEWS[k], dir = V(...d).normalize(), w = canvas.clientWidth, h = canvas.clientHeight, asp = w / h, free = k === "corner" || k === "back", apart = state.mode === "side", mid = V(-1.42, 0, .74), wide = k === "front" || k === "rear" ? (apart ? 5.2 : 3.6) : k === "side" || k === "top" ? 5.4 : apart ? 6.4 : 5.0, high = k === "top" ? (apart ? 4.9 : 2.4) : free ? (apart ? 3.6 : 2.7) : 2.5;
  camera = free ? persp : flat; orbit.object = camera; orbit.maxPolarAngle = Math.PI * (free ? .495 : 1); orbit.target.copy(mid);
  const need = Math.max(high * 1.25, wide * 1.12 / asp); if (free) { persp.position.copy(mid).addScaledVector(dir, need / 2 / Math.tan(persp.fov * Math.PI / 360) + 1.2); } else { flat.zoom = 1; flat.top = need / 2; flat.bottom = -need / 2; flat.left = -need * asp / 2; flat.right = need * asp / 2; flat.position.copy(mid).addScaledVector(dir, 12); if (k === "top") flat.position.set(mid.x, .012, 12); }
  camera.updateProjectionMatrix(); orbit.update(); wake();
}
let W = 0, H = 0; function size() { const w = canvas.parentElement.clientWidth, h = canvas.parentElement.clientHeight; if (w === W && h === H) return; W = w; H = h; renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false); persp.aspect = w / h; persp.updateProjectionMatrix(); aim(state.view); }

// ---- drawing. Ink prints one car, then the other on top, each hiding its own far side.
const one = (car, fn) => { const o = O.group.visible, f = F.group.visible; O.group.visible = car === O && o; F.group.visible = car === F && f; fn(); O.group.visible = o; F.group.visible = f; };
function draw() {
  renderer.clear(); if (state.mode !== "over") { ground.visible = state.mode !== "gap"; renderer.render(scene, camera); return; }
  ground.visible = false; renderer.shadowMap.autoUpdate = false;
  for (const c of [O, F]) { const m = [c.ink.body, c.ink.bits]; one(c, () => { renderer.clearDepth(); m.forEach((q) => { q.colorWrite = false; q.blending = THREE.NoBlending; q.depthFunc = THREE.LessEqualDepth; q.transparent = false; }); renderer.render(scene, camera); m.forEach((q) => { q.colorWrite = true; q.blending = THREE.MultiplyBlending; q.premultipliedAlpha = true; q.transparent = true; q.depthFunc = THREE.EqualDepth; q.depthWrite = false; }); renderer.render(scene, camera); m.forEach((q) => { q.blending = THREE.NoBlending; q.transparent = false; q.depthFunc = THREE.LessEqualDepth; q.depthWrite = true; }); }); }
  renderer.shadowMap.autoUpdate = true;
}
function frame() { orbit.update(); if (dirty > 0) { dirty--; draw(); } requestAnimationFrame(frame); }

// ---- controls
const group = (box, list, get, set) => { const bs = Object.entries(list).map(([k, v]) => { const b = document.createElement("button"); b.type = "button"; b.textContent = Array.isArray(v) ? v[0] : v; b.onclick = () => { set(k); show(); }; $(box).append(b); return [k, b]; }), show = () => bs.forEach(([k, b]) => b.setAttribute("aria-pressed", k === get())); show(); return show; };
const HINT = { over: () => `Each car is one ink. Dark means they overlap; pure colour is where only one of them reaches.`, split: () => state.split === "middle" ? "Outback on one side, Forester on the other." : "Outback at the nose, Forester at the tail. Slide the cut along.", gap: () => `<i style="background:${INK.f26}"></i>Forester stands out further &nbsp; <i style="background:${INK.o26}"></i>Outback does. Full colour is 10 cm.`, blend: () => "One car turning into the other.", side: () => "Same scale, side by side." };
const slider = (left, right, key, label) => { const l = document.createElement("label"); l.innerHTML = `<span class="o">${left}</span><input type="range" min="0" max="1" step=".005" aria-label="${label}"><span class="f">${right}</span>`; const i = l.querySelector("input"); i.value = state[key]; i.oninput = () => { state[key] = +i.value; arrange(); }; return l; };
function tools() {
  const t = $("#tool"); t.replaceChildren(); $("#hint").innerHTML = HINT[state.mode](); $("#line").style.visibility = state.mode === "blend" || state.mode === "side" ? "hidden" : "";
  const pick = (list, key) => { const d = document.createElement("div"); d.id = "pick"; d.setAttribute("role", "group"); t.append(d); group("#pick", list, () => state[key], (k) => { state[key] = k; arrange(); tools(); }); };
  if (state.mode === "split") { pick({ middle: "Down the middle", length: "Nose and tail" }, "split"); if (state.split === "length") t.append(slider("Less", "More", "at", "Where the cut falls")); }
  if (state.mode === "blend") t.append(slider("Outback", "Forester", "blend", "From Outback to Forester")); if (state.mode === "gap") { state.on ??= "f"; pick({ f: "On the Forester", o: "On the Outback" }, "on"); }
}
const measure = () => { const a = alike(); $("#alike").innerHTML = a.map(([w, v]) => `<div><b>${Math.round(v * 100)}%</b><span>${w}</span></div>`).join("") + `<p>How much of the two outlines overlap</p>`; };
const showModes = group("#modes", MODES, () => state.mode, (k) => { const was = state.mode; state.mode = k; arrange(); tools(); if (k === "side" || was === "side") aim(state.view); });
const showViews = group("#views", VIEWS, () => state.view, (k) => { state.view = k; aim(k); }); group("#align", ALIGN, () => state.align, (k) => { state.align = k; arrange(); measure(); });
const inch = (v) => (v / .0254).toFixed(1) + "″", rows = [["Length", "length", "longer", "shorter"], ["Width", "width", "wider", "narrower"], ["Height", "height", "taller", "lower"], ["Wheelbase", "wb", "longer", "shorter"], ["Ground clearance", "clear", "higher", "lower"]].map(([n, k, a, b]) => { const d = (CARS.o26[k] - CARS.f26[k]) / .0254; return [n, inch(CARS.o26[k]), inch(CARS.f26[k]), Math.abs(d) < .05 ? "the same" : `${Math.abs(d).toFixed(1)}″ ${d > 0 ? a : b}`]; });
rows.push(["Cargo, seats up", "34.6 ft³", "27.5 ft³", "7.1 ft³ bigger"], ["Rear legroom", "39.5″", "39.4″", "0.1″ roomier"], ["Turning circle", "36.5 ft", "35.4 ft", "1.1 ft wider"]);
$("#sizes tbody").innerHTML = rows.map(([n, ...r]) => `<tr><th scope="row">${n}</th>${r.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("");
new ResizeObserver(size).observe(canvas.parentElement); size(); measure(); arrange(); tools(); frame(); $("#loading").classList.add("done");
// Stand where a photo was taken: the camera numbers come from the fitting.
const photo = (cam, w, h, lift = 0) => { const [px, py, pz, y, p, r, lf] = cam, F = V(Math.cos(y) * Math.cos(p), Math.sin(y) * Math.cos(p), Math.sin(p)), R0 = V(F.y, -F.x, 0).normalize(), U0 = R0.clone().cross(F), U = U0.clone().multiplyScalar(Math.cos(r)).addScaledVector(R0, -Math.sin(r)); const c = new THREE.PerspectiveCamera(Math.atan(h / 2 / (Math.exp(lf) * 1280)) * 360 / Math.PI, w / h, .1, 80); c.up.copy(U); c.position.set(px, py, pz - lift); c.lookAt(c.position.clone().add(F)); camera = c; orbit.enabled = false; orbit.object = persp; draw(); };
Object.assign(window, { state, photo, arrange, aim, O, F, alike, ready: true });
