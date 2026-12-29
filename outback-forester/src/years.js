// The Outback through the years: each car bends towards the next, and they fade over in the middle.
import * as THREE from "three"; import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"; import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { CARS } from "./cars.js"; import { load } from "./model.js"; import { masks, painted, studio, uniforms } from "./look.js";
const $ = (q) => document.querySelector(q), V = (x, y, z) => new THREE.Vector3(x, y, z), calm = matchMedia("(prefers-reduced-motion: reduce)").matches, query = new URLSearchParams(location.search), clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const YEARS = [
  { id: "l93", year: "1993", name: "Legacy wagon", small: "Before the Outback", about: "The Outback started as this, Subaru's ordinary family wagon.", length: 181.9, width: 66.5, height: 56.7, wb: 101.6 },
  { id: "o99", year: "1999", name: "Legacy Outback", small: "The first Outback, sold from 1995", about: "The next Legacy wagon, raised, with chunkier bumpers and two-tone paint.", length: 185.8, width: 67.5, height: 63, wb: 103.5 },
  { id: "o26", year: "2026", name: "Outback", small: "The seventh one", about: "Now its own car, and much closer to an SUV than a wagon.", length: 191.7, width: 74, height: 67.5, wb: 108.1 }];
const canvas = $("canvas"), renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); renderer.toneMapping = THREE.NeutralToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.autoClear = false; renderer.setClearColor("#eef0ec");
const scene = new THREE.Scene(); scene.environment = studio(renderer); scene.environmentIntensity = .85;
const sun = new THREE.DirectionalLight("#fff", 1.6); sun.position.set(2, 4, 8); sun.castShadow = true; Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 18 }); sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 9; sun.shadow.blurSamples = 16; sun.shadow.bias = -.0006; sun.shadow.normalBias = .02; scene.add(sun, sun.target); sun.target.position.set(-1.4, 0, 0);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: .32 })); ground.receiveShadow = true; scene.add(ground);

// ---- the older cars: a photo of the real paint on the body, a drawn picture for the rebuilt cabin
const bin = (n) => fetch(`data/${n}.bin`).then((r) => { if (!r.ok) throw new Error("no " + n); return r.arrayBuffer(); }), picture = (n) => new THREE.TextureLoader().loadAsync(`data/${n}.webp`).then((t) => { t.flipY = false; t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; return t; });
const SHADE = { l93: [2.0, 1.55, 1.15], o99: [2.0, 1.6, 1.2] };
async function old(id) {
  const [buf, look, cabin] = await Promise.all([bin(id), picture(id + "-look"), picture(id + "-cabin")]), [nv, ni, a, b] = new Uint32Array(buf, 0, 4), D = new Uint8Array(nv * 32), I = new Uint8Array(ni * 4); MeshoptDecoder.decodeGltfBuffer(D, nv, 32, new Uint8Array(buf, 16, a), "ATTRIBUTES"); MeshoptDecoder.decodeGltfBuffer(I, ni, 4, new Uint8Array(buf, 16 + a, b), "TRIANGLES");
  const s = new Int16Array(D.buffer), u = new Uint16Array(D.buffer), n = new Int8Array(D.buffer), g = new THREE.BufferGeometry(), F = (k) => new Float32Array(nv * k), pos = F(3), before = F(3), after = F(3), nor = F(3), uv = F(2), kind = F(1);
  for (let i = 0; i < nv; i++) { for (let k = 0; k < 3; k++) { pos[i * 3 + k] = s[i * 16 + k] / 8000; before[i * 3 + k] = s[i * 16 + 4 + k] / 8000; after[i * 3 + k] = s[i * 16 + 8 + k] / 8000; nor[i * 3 + k] = n[i * 32 + 24 + k] / 127; if (k < 2) uv[i * 2 + k] = u[i * 16 + 14 + k] / 65535; } kind[i] = n[i * 32 + 27]; }
  for (const [k, v, c] of [["position", pos, 3], ["before", before, 3], ["after", after, 3], ["normal", nor, 3], ["uv", uv, 2], ["kind", kind, 1]]) g.setAttribute(k, new THREE.BufferAttribute(v, c)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(I.buffer), 1)); g.computeBoundingSphere();
  const q = { bend: { value: 0 }, fade: { value: 1 }, cabin: { value: cabin }, shade: { value: V(...SHADE[id]) } }, m = new THREE.MeshPhysicalMaterial({ map: look, roughness: .5, clearcoat: .5, clearcoatRoughness: .12, side: THREE.DoubleSide });
  m.onBeforeCompile = (h) => { Object.assign(h.uniforms, q); h.vertexShader = "attribute vec3 before, after; attribute float kind; uniform float bend; varying float vK, vB; varying vec2 vT;\n" + h.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n transformed = mix(position, bend < 0. ? before : after, abs(bend)); vK = kind; vT = uv; vB = max(-normal.x, smoothstep(.4, .8, normal.z) * step(position.x, -3.42));");
    h.fragmentShader = "uniform sampler2D cabin; uniform vec3 shade; uniform float fade; varying float vK, vB; varying vec2 vT;\n" + h.fragmentShader.replace("#include <map_fragment>", `vec3 k = vK > .5 ? texture2D(cabin, vT).rgb : texture2D(map, vT).rgb; float deep = max(k.r, max(k.g, k.b)), pane = vK > .5 ? 1. - smoothstep(.012, .02, deep) : 0., sooty = vK > .5 ? pane : 1. - smoothstep(.02, .10, deep); if (vK > .5 && k.b <= k.r * 1.25 && deep < .02) { pane = 0.; sooty = 1.; } if (vK < .5) k *= mix(vec3(1.), shade, smoothstep(.45, .85, vB)); diffuseColor.rgb = k * .74; diffuseColor.a *= fade; if (!gl_FrontFacing) diffuseColor.rgb *= .12;`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = mix(mix(roughness, .75, sooty), .06, pane);").replace("#include <lights_physical_fragment>", "#include <lights_physical_fragment>\n material.clearcoat *= (1. - max(sooty, pane)) * (gl_FrontFacing ? 1. : 0.);"); };
  return { geo: g, mat: m, set: (bend, fade) => { q.bend.value = bend; q.fade.value = fade; } };
}
async function current() { // the 2026 car, plus where its points go to become the 1999 one
  const [f, buf] = await Promise.all([load("o26"), bin("o26-o99")]), [nv, a] = new Uint32Array(buf, 0, 2), D = new Uint8Array(nv * 8); MeshoptDecoder.decodeGltfBuffer(D, nv, 8, new Uint8Array(buf, 8, a), "ATTRIBUTES"); const s = new Int16Array(D.buffer), t = f.geo.attributes.bent.array; for (let i = 0; i < nv; i++) for (let k = 0; k < 3; k++) t[i * 3 + k] = s[i * 4 + k] / 8000;
  const u = uniforms("o26", CARS.o26, masks(CARS.o26), f.look), m = painted(u, "#aeb4b3", f.bumps); m.metalness = .15; return { geo: f.geo, mat: m, set: (bend, fade) => { u.bend.value = Math.abs(bend); u.fade.value = fade; } };
}
await MeshoptDecoder.ready; const cars = await Promise.all([old("l93"), old("o99"), current()]); cars.forEach((c, i) => { c.mesh = new THREE.Mesh(c.geo, c.mat); c.mesh.castShadow = true; c.mesh.frustumCulled = false; scene.add(c.mesh); Object.assign(c, YEARS[i]); });

// ---- camera
const state = { at: clamp(+(query.get("at") ?? 0), 0, 2), mode: query.get("mode") ?? "one", view: query.get("view") ?? "corner" }; let dirty = 3; const wake = () => { dirty = 3; };
const persp = new THREE.PerspectiveCamera(24, 1, .1, 80), flat = new THREE.OrthographicCamera(-1, 1, 1, -1, -20, 60); for (const c of [persp, flat]) c.up.set(0, 0, 1); let camera = persp;
const orbit = new OrbitControls(persp, canvas); Object.assign(orbit, { enableDamping: !calm, dampingFactor: .1, minDistance: 2, maxDistance: 30, zoomToCursor: true, minZoom: .5, maxZoom: 8 }); orbit.addEventListener("change", wake); orbit.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
const VIEWS = { corner: ["Corner", [.80, .62, .30]], back: ["Back", [-.82, .62, .32]], side: ["Side", [0, 1, 0]], front: ["Front", [1, 0, 0]], rear: ["Tail", [-1, 0, 0]], top: ["Top", [0, .001, 1]] };
function aim(k) {
  const d = VIEWS[k][1], dir = V(...d).normalize(), asp = canvas.clientWidth / canvas.clientHeight, free = k === "corner" || k === "back", all = state.mode === "all", mid = V(-1.42, 0, .70), wide = k === "front" || k === "rear" ? (all ? 8 : 3.6) : k === "side" || k === "top" ? 5.4 : all ? 8.6 : 5.2, high = k === "top" ? (all ? 7.6 : 2.6) : free ? (all ? 4.6 : 2.7) : 2.4;
  camera = free ? persp : flat; orbit.object = camera; orbit.maxPolarAngle = Math.PI * (free ? .495 : 1); orbit.target.copy(mid); const need = Math.max(high * 1.12, wide * 1.12 / asp);
  if (free) persp.position.copy(mid).addScaledVector(dir, need / 2 / Math.tan(persp.fov * Math.PI / 360) + 1.2); else { flat.zoom = 1; flat.top = need / 2; flat.bottom = -need / 2; flat.left = -need * asp / 2; flat.right = need * asp / 2; flat.position.copy(mid).addScaledVector(dir, 12); if (k === "top") flat.position.set(mid.x, .012, 12); }
  camera.updateProjectionMatrix(); orbit.update(); wake();
}
let W = 0, H = 0; function size() { const w = canvas.parentElement.clientWidth, h = canvas.parentElement.clientHeight; if (w === W && h === H) return; W = w; H = h; renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(w, h, false); persp.aspect = w / h; persp.updateProjectionMatrix(); aim(state.view); }

// ---- drawing
const only = (c) => cars.forEach((k) => (k.mesh.visible = k === c));
function draw() {
  renderer.clear(); ground.visible = true; renderer.shadowMap.autoUpdate = true;
  if (state.mode === "all") { cars.forEach((c, i) => { c.mesh.visible = true; c.mesh.position.y = (i - 1) * 2.45; c.set(0, 1); }); renderer.render(scene, camera); return; }
  cars.forEach((c) => (c.mesh.position.y = 0)); const i = Math.min(1, Math.floor(state.at)), t = state.at - i, A = cars[i], B = cars[i + 1], f = THREE.MathUtils.smoothstep(t, .3, .7); A.set(t, 1); B.set(-(1 - t), 1); only(f < 1 ? A : B); renderer.render(scene, camera);
  if (f > 0 && f < 1) { ground.visible = false; renderer.shadowMap.autoUpdate = false; only(B); renderer.clearDepth(); B.set(-(1 - t), f); const m = B.mat; m.colorWrite = false; m.blending = THREE.NoBlending; renderer.render(scene, camera); m.colorWrite = true; m.blending = THREE.NormalBlending; m.transparent = true; m.depthFunc = THREE.EqualDepth; m.depthWrite = false; renderer.render(scene, camera); m.transparent = false; m.depthFunc = THREE.LessEqualDepth; m.depthWrite = true; }
}
let going = null; function frame(now) { if (going) { const k = clamp((now - going.t0) / going.ms, 0, 1); state.at = going.from + (going.to - going.from) * THREE.MathUtils.smootherstep(k, 0, 1); slide.value = state.at; tell(); if (k === 1) going = null; wake(); } orbit.update(); if (dirty > 0) { dirty--; draw(); } requestAnimationFrame(frame); }

// ---- words and controls
const slide = $("#time input"), inch = (v) => v.toFixed(1) + "″";
function tell() {
  const i = Math.min(1, Math.floor(state.at)), t = state.at - i, all = state.mode === "all", c = YEARS[Math.round(state.at)], key = all + c.id; if (tell.was !== key) { tell.was = key; $("h1").innerHTML = all ? "Thirty-three years" : `${c.year} ${c.name}<small>${c.small}</small>`; $("#about").textContent = all ? "Same scale, 1993 to 2026." : c.about; }
  const mix = (k) => YEARS[i][k] + (YEARS[i + 1][k] - YEARS[i][k]) * t; $("#now").innerHTML = [["Length", "length"], ["Width", "width"], ["Height", "height"], ["Wheelbase", "wb"]].map(([n, k]) => `<dt>${n}</dt><dd>${inch(mix(k))}</dd>`).join(""); $("#stops").querySelectorAll("button").forEach((b, k) => b.setAttribute("aria-pressed", !all && Math.abs(state.at - k) < .02)); slide.setAttribute("aria-valuetext", `${c.year} ${c.name}`);
}
const group = (box, list, get, set) => { const bs = Object.entries(list).map(([k, v]) => { const b = document.createElement("button"); b.type = "button"; b.textContent = v[0]; b.onclick = () => { set(k); show(); }; $(box).append(b); return [k, b]; }), show = () => bs.forEach(([k, b]) => b.setAttribute("aria-pressed", k === get())); show(); return show; };
const showModes = group("#modes", { one: ["One car"], all: ["All three"] }, () => state.mode, (k) => { state.mode = k; aim(state.view); tell(); }); group("#views", VIEWS, () => state.view, (k) => { state.view = k; aim(k); });
const single = () => { if (state.mode !== "one") { state.mode = "one"; showModes(); aim(state.view); } };
YEARS.forEach((y, i) => { const b = document.createElement("button"); b.type = "button"; b.innerHTML = `<b>${y.year}</b>${y.name}`; b.onclick = () => { single(); if (calm) { state.at = i; slide.value = i; tell(); wake(); } else going = { from: state.at, to: i, t0: performance.now(), ms: 700 + 900 * Math.abs(i - state.at) }; }; $("#stops").append(b); });
slide.value = state.at; slide.oninput = () => { going = null; single(); state.at = +slide.value; tell(); wake(); };
new ResizeObserver(size).observe(canvas.parentElement); size(); tell(); requestAnimationFrame(frame); $("#loading").classList.add("done");
const go = (at, view) => { going = null; state.at = at; slide.value = at; if (view) { state.view = view; aim(view); } tell(); wake(); };
Object.assign(window, { state, go, aim, cars, orbit, wake, ready: true });
