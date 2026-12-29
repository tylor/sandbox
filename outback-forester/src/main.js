import * as THREE from "three"; import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"; 
import { CARS } from "./cars.js"; import { gaps, load, outline, shared } from "./model.js"; import { inked, masks, painted, studio, uniforms } from "./look.js";
const $ = (q) => document.querySelector(q), V = (x, y, z) => new THREE.Vector3(x, y, z), clamp = (v, a, b) => Math.min(b, Math.max(a, v)), query = new URLSearchParams(location.search);
const INK = { o26: "#0094a3", f26: "#ff4a36" }, PAINT = { o26: "#0f525c", f26: "#a32313" }, PAPER = "#eef0ec";
const canvas = $("canvas"), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.autoClear = false; renderer.localClippingEnabled = true; renderer.setClearColor(PAPER);
const scene = new THREE.Scene(); scene.environment = studio(renderer); scene.environmentIntensity = .85;
const sun = new THREE.DirectionalLight("#fff", 1.6); sun.position.set(2, 4, 8); sun.castShadow = true; Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 16 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 9; sun.shadow.blurSamples = 16; sun.shadow.bias = -.0006; sun.shadow.normalBias = .02; scene.add(sun, sun.target); sun.target.position.set(-1.4, 0, 0);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: .32 })); ground.receiveShadow = true; scene.add(ground);

// ---- the cars
const files = Object.fromEntries(await Promise.all(["o26", "f26"].map(async (id) => [id, await load(id)])));
class Car {
  constructor(id) {
    const f = files[id]; this.id = id; this.geo = f.geo; this.u = uniforms(id, CARS[id], masks(CARS[id]), f.look); this.group = new THREE.Group(); scene.add(this.group);
    this.paint = painted(this.u, PAINT[id], f.bumps); this.ink = inked(this.u, INK[id]); this.body = new THREE.Mesh(f.geo, this.paint); this.body.castShadow = true; this.group.add(this.body);
  }
  dress(ink) { this.body.material = ink ? this.ink : this.paint; }
  cut(p) { this.u.cutOn.value = p ? 1 : 0; if (p) this.u.cut.value.set(p.normal.x, p.normal.y, p.normal.z, p.constant); }
}
const O = new Car("o26"), F = new Car("f26");

// ---- where they stand and what's on
const state = { mode: query.get("mode") ?? "over", view: query.get("view") ?? "corner", align: query.get("align") ?? "wheels", split: query.get("split") ?? "middle", at: .5, blend: .5 };
const MODES = { over: ["Overlay", ""], split: ["Split", ""], gap: ["Gaps", ""], blend: ["Blend", ""], side: ["Apart", ""] }, ALIGN = { wheels: "Wheels", nose: "Nose", middle: "Middle", tail: "Tail" };
const nose = (c) => c.ahead, tail = (c) => c.ahead - c.length, shiftFor = (k) => { const a = CARS.o26, b = CARS.f26; return k === "nose" ? nose(a) - nose(b) : k === "tail" ? tail(a) - tail(b) : k === "middle" ? (nose(a) + tail(a) - nose(b) - tail(b)) / 2 : 0; };
let dirty = 3; const wake = () => { dirty = Math.max(dirty, 3); };
let gapFor = null;
function arrange() {
  const m = state.mode, dx = shiftFor(state.align), ink = m === "over" || m === "gap", apart = m === "side";
  O.group.position.set(0, apart ? 1.25 : 0, 0); F.group.position.set(apart || m === "blend" ? 0 : dx, apart ? -1.25 : 0, 0); O.dress(ink); F.dress(ink); O.group.visible = true; F.group.visible = true; O.u.bend.value = m === "blend" ? state.blend : 0; F.u.bend.value = m === "blend" ? 1 - state.blend : 0; O.cut(null); F.cut(null);
  if (m === "split") { const L = [Math.max(nose(CARS.o26), nose(CARS.f26) + dx), Math.min(tail(CARS.o26), tail(CARS.f26) + dx)], x = L[1] + (L[0] - L[1]) * (1 - state.at); const n = state.split === "middle" ? V(0, 1, 0) : V(1, 0, 0), k = state.split === "middle" ? 0 : -x; O.cut(new THREE.Plane(n.clone(), k)); F.cut(new THREE.Plane(n.clone().negate(), -k)); }
  if (m === "gap") { if (gapFor !== state.align) { gaps(O.geo, F.geo, dx); gaps(F.geo, O.geo, -dx); gapFor = state.align; } for (const [c, a, b] of [[O, INK.o26, INK.f26], [F, INK.f26, INK.o26]]) { const q = c.ink.uniforms; q.mode.value = 1; q.plus.value.set(a); q.minus.value.set(b); } O.group.visible = false; if (state.on === "o") { O.group.visible = true; F.group.visible = false; } } else for (const c of [O, F]) c.ink.uniforms.mode.value = 0;
  { const c = new THREE.Color(PAINT.o26).lerp(new THREE.Color(PAINT.f26), state.blend); O.paint.color.set(m === "blend" ? c : PAINT.o26); F.paint.color.set(m === "blend" ? c : PAINT.f26); }
  wake();
}
function alike() { const dx = shiftFor(state.align), f = (axis, up, lo, hi, n) => shared(outline(O.geo, axis, up, lo, hi, n), outline(F.geo, axis, up, lo, hi, n, dx)); return [["from the side", f(0, 2, -4.2, 1.6, 300)], ["from the front", f(1, 2, -1.1, 1.1, 120)], ["from above", f(0, 1, -4.2, 1.6, 300)]]; }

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
  renderer.clear(); const twice = (q, blending) => { q.colorWrite = false; q.blending = THREE.NoBlending; renderer.render(scene, camera); q.colorWrite = true; q.blending = blending; q.premultipliedAlpha = blending === THREE.MultiplyBlending; q.transparent = true; q.depthFunc = THREE.EqualDepth; q.depthWrite = false; renderer.render(scene, camera); q.blending = THREE.NormalBlending; q.premultipliedAlpha = false; q.transparent = false; q.depthFunc = THREE.LessEqualDepth; q.depthWrite = true; };
  if (state.mode === "blend") { const t = THREE.MathUtils.smoothstep(state.blend, .3, .7); ground.visible = true; one(t < 1 ? O : F, () => renderer.render(scene, camera)); if (t > 0 && t < 1) { ground.visible = false; F.u.fade.value = t; renderer.shadowMap.autoUpdate = false; one(F, () => { renderer.clearDepth(); twice(F.paint, THREE.NormalBlending); }); F.u.fade.value = 1; renderer.shadowMap.autoUpdate = true; } return; }
  if (state.mode !== "over") { ground.visible = state.mode !== "gap"; renderer.render(scene, camera); return; }
  ground.visible = false; renderer.shadowMap.autoUpdate = false;
  for (const c of [O, F]) one(c, () => { renderer.clearDepth(); twice(c.ink, THREE.MultiplyBlending); });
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
// For checking: stand somewhere and look at the middle of a car.
const look = (x, y, z) => { state.view = "corner"; document.body.classList.add("bare"); size(); orbit.enableDamping = false; camera = orbit.object = persp; orbit.target.set(-1.42, 0, .8); persp.position.set(x, y, z); if (x + 1.42 < 5 && Math.abs(y) < 7) persp.position.sub(orbit.target).multiplyScalar(1.45).add(orbit.target); orbit.update(); wake(); };
Object.assign(window, { look, state, photo, arrange, aim, O, F, alike, ready: true });
