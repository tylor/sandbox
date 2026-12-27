// Loads the exported IFC model of 320 East Hastings, plus doors, collision grids, stairs.
import * as THREE from 'three'; import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { wood, slats, paver, noise, label } from './tex.js';
export const LV = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
const grids = {}; let G; const doors = [];
const img = src => new Promise((r, j) => { const i = new Image(); i.onload = () => r(i); i.onerror = j; i.src = src; });

export async function loadBuilding(scene, onProgress, lite = false) {
  const [hdr, buf] = await Promise.all([fetch('assets/building.json').then(r => r.json()), fetch('assets/building.bin?v=3').then(async r => {
    const tot = 12.7e6, rd = r.body.getReader(), parts = []; let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; onProgress?.(Math.min(1, n / tot)); }
    const o = new Uint8Array(n); let p = 0; for (const a of parts) { o.set(a, p); p += a.length; } return o.buffer; })]);
  G = hdr.grid; Object.entries(hdr.levels).forEach(([k, v]) => LV[k] = v);
  await Promise.all([1, 2, 3, 4].map(async L => { const im = await img(`assets/grid${L}.png`); const c = document.createElement('canvas'); c.width = G.w; c.height = G.h; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, G.w, G.h).data; const a = grids[L] = new Uint8Array(G.w * G.h); for (let i = 0; i < a.length; i++) a[i] = d[i * 4] > 127 ? 1 : 0; }));

  const std = o => new THREE.MeshStandardMaterial({ roughness: .85, ...o });
  const M = {
    solid: std({ vertexColors: true }), door: std({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -8 }) /* doors sit in the same plane as the walls around them; the door wins */, glass: new THREE.MeshStandardMaterial({ color: 0x9fc4cc, transparent: true, opacity: .2, roughness: .05, metalness: .4, side: THREE.DoubleSide, depthWrite: false }),
    glassT: new THREE.MeshStandardMaterial({ color: 0x5d7f92, roughness: .08, metalness: .75, side: THREE.DoubleSide }),
    wood: std({ map: wood(), roughness: .6 }), slat: std({ map: slats() }), paver: std({ map: paver() }), white: std({ color: 0xf1eee8 }), conc: std({ map: noise(176, 172, 166, 6) }), roof: std({ color: 0x9a958d }) };
  const make = (s, uv) => {
    const q = new Uint16Array(buf, s.p, s.n * 9), pos = new Float32Array(q.length); for (let i = 0; i < q.length; i++) pos[i] = q[i] * hdr.scale + hdr.off[i % 3];
    // The model has a dropped ceiling running straight through the open stair on L1 and L2 (chest height at the landings). Collapse those panels.
    if (s.mat === 'solid' && (s.level === 1 || s.level === 2)) { const y0 = [0, 2.94, 7.04][s.level], y1 = y0 + .1; tri: for (let i = 0; i < pos.length; i += 9) { for (let k = i; k < i + 9; k += 3) if (pos[k] < 15.4 || pos[k] > 21.5 || pos[k + 1] < y0 || pos[k + 1] > y1 || pos[k + 2] < -36.6 || pos[k + 2] > -31.5) continue tri; pos.fill(0, i, i + 9); } }
    // Walls and fixtures on one storey end at exactly the height of the next floor up, so their tops flicker through it and their edges show as hairlines. Tuck anything ending there just underneath.
    if (s.mat === 'solid' || s.mat === undefined) for (let i = 1; i < pos.length; i += 3) { const y = pos[i]; for (const k of [1, 2, 3, 4]) if (y > LV[k] - .0125 && y < LV[k] + .004) { pos[i] = LV[k] - .02; break; } }
    if (s.level != null && s.mat !== 'glass') voxelize(pos);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.computeVertexNormals();
    const c = new Uint8Array(buf, s.c, s.n * 3), col = new Uint8Array(s.n * 9); const t = new THREE.Color();
    for (let i = 0; i < s.n; i++) { t.setRGB(c[i * 3] / 255, c[i * 3 + 1] / 255, c[i * 3 + 2] / 255, THREE.SRGBColorSpace); for (let k = 0; k < 3; k++) { col[i * 9 + k * 3] = t.r * 255; col[i * 9 + k * 3 + 1] = t.g * 255; col[i * 9 + k * 3 + 2] = t.b * 255; } }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3, true));
    if (uv) { const u = new Float32Array(s.n * 6); for (let i = 0; i < s.n * 3; i++) { u[i * 2] = pos[i * 3] / uv; u[i * 2 + 1] = pos[i * 3 + 2] / uv; } g.setAttribute('uv', new THREE.BufferAttribute(u, 2)); }
    return g;
  };
  const root = new THREE.Group(); scene.add(root); const split = (g, pred) => { // split a triangle soup by centroid
    const p = g.attributes.position.array, A = [], B = []; for (let i = 0; i < p.length; i += 9) { const x = (p[i] + p[i + 3] + p[i + 6]) / 3, z = (p[i + 2] + p[i + 5] + p[i + 8]) / 3; (pred(x, z) ? A : B).push(i / 3, i / 3 + 1, i / 3 + 2); }
    return [A, B].map(ix => { const h = g.clone(); h.setIndex(ix); return h; }); };
  const put = (g, m, sh = true) => { const o = new THREE.Mesh(g, m); o.castShadow = sh; o.receiveShadow = true; o.matrixAutoUpdate = false; root.add(o); if (lite) { g.computeBoundingSphere(); for (const a of Object.values(g.attributes)) a.onUpload(function () { this.array = null; }); } return o; };
  for (const m of hdr.meshes) {
    const L = m.level;
    if (m.mat === 'glass') { put(make(m), L === 5 ? M.glassT : M.glass, false).userData.tower = L === 5; continue; }
    if (m.mat === 'slabup') { const g = make(m, 2.4); const [out, inn] = split(g, (x, z) => (L === 2 && x > 21.3 && z > -18.8) || (L === 4 && x > 22.8 && z > -18.8) || (L === 3 && x > 22.9 && z > -18.8 && z < -8.6)); put(out, M.paver); put(inn, L === 5 ? M.roof : L === 0 ? M.conc : M.wood).userData.tower = L === 5; continue; }
    if (m.mat === 'slabdn') { put(make(m, 2), L === 2 || L === 3 ? M.slat : M.white); continue; }
    put(make(m), M.solid);
  }
  // The model glues each door to its frame. Pieces that reach the edge of the opening are frame and stay put; the leaf inside them is what swings.
  const frames = [], stuck = [], jambs = []; const unframe = (g, d) => { const p = g.attributes.position.array, n = p.length / 9, par = [...Array(n).keys()], find = i => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; }, seen = new Map(), ax = d.hi[0] - d.lo[0] > d.hi[2] - d.lo[2] ? 0 : 2; for (let i = 0; i < n * 3; i++) { const q = g.attributes.color.array, k = `${p[i * 3].toFixed(3)},${p[i * 3 + 1].toFixed(3)},${p[i * 3 + 2].toFixed(3)},${q[i * 3]},${q[i * 3 + 1]},${q[i * 3 + 2]}`, t = i / 3 | 0; if (seen.has(k)) par[find(t)] = find(seen.get(k)); else seen.set(k, t); }
    const C = new Map(); for (let i = 0; i < n * 3; i++) { const r = find(i / 3 | 0); let b = C.get(r); if (!b) C.set(r, b = [9e9, -9e9, 9e9, -9e9]); const a = p[i * 3 + ax], y = p[i * 3 + 1]; b[0] = Math.min(b[0], a); b[1] = Math.max(b[1], a); b[2] = Math.min(b[2], y); b[3] = Math.max(b[3], y); } const edge = b => b[0] < d.lo[ax] + .02 || b[1] > d.hi[ax] - .02 || b[3] > d.hi[1] - .02, J = d.J ??= { ax, lo: 9e9, hi: -9e9, L: 0, R: 0, F: null }; for (const b of C.values()) if (edge(b)) { if (b[3] - b[2] > 1.4) { if (b[0] < d.lo[ax] + .02) J.L = 1; if (b[1] > d.hi[ax] - .02) J.R = 1; } } else if (b[3] - b[2] > 1.4) { J.lo = Math.min(J.lo, b[0]); J.hi = Math.max(J.hi, b[1]); } if (![...C.values()].some(b => !edge(b) && b[1] - b[0] > .5 && b[3] - b[2] > 1.4)) { stuck.push([d.level, +d.c[0].toFixed(1), +d.c[2].toFixed(1), n]); return g; }
    const A = [], B = []; for (let t = 0; t < n; t++) (edge(C.get(find(t))) ? A : B).push(t * 3, t * 3 + 1, t * 3 + 2); if (A.length) { const f = g.clone(); f.setIndex(A); const nf = f.toNonIndexed(); J.F ??= nf; frames.push(nf); } const l = g.clone(); l.setIndex(B); return l.toNonIndexed(); };
  for (const d of hdr.doors) {
    const e = { ...d, parts: [], a: 0 };
    for (const p of d.parts) { const piv = new THREE.Group(); piv.position.set(p.piv[0], 0, p.piv[1]);
      for (const [k, mat] of [['solid', M.door], ['glass', M.glass]]) if (p[k].n) { let g = make(p[k]); if (k === 'solid') g = unframe(g, d); g.translate(-p.piv[0], 0, -p.piv[1]); const o = new THREE.Mesh(g, mat); o.castShadow = k === 'solid' && !lite; o.receiveShadow = true; piv.add(o); }
      root.add(piv); { const ux = d.c[0] - p.piv[0], uz = d.c[2] - p.piv[1], l = Math.hypot(ux, uz) || 1; e.parts.push({ piv, sgn: p.sgn, ux: ux / l, uz: uz / l, len: d.parts.length > 1 ? d.w / 2 : d.w }); } }
    // The dining hall door is three glass panels, and the export cut the middle one in half. Two whole leaves instead.
    if (d.level === 1 && Math.abs(d.c[0] - 7.85) < .1) e.parts.forEach(({ piv }, i) => { piv.clear(); const s = Math.sign(d.c[0] - d.parts[i].piv[0]), w = d.w / 2 - .02, fr = std({ color: 0xe9e4da, roughness: .5 }), B = (a, h, t, x, y, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(a, h, t), m); o.position.set(s * x, y, 0); o.castShadow = m === fr && !lite; o.receiveShadow = m === fr; piv.add(o); }; B(w - .1, 2, .012, w / 2, 1.06, M.glass); for (const y of [.04, 2.1]) B(w, .07, .045, w / 2, y, fr); for (const x of [.03, w - .03]) B(.06, 2.13, .045, x, 1.065, fr); B(.03, .4, .11, w - .13, 1.05, std({ color: 0x2a2a2e })); });
    // Level 3's folding wall comes through as two enormous swinging doors. Fold it open against either side instead, for good.
    if (d.level === 3 && d.w > 5) { e.parts.forEach(q => root.remove(q.piv)); e.parts = []; e.prop = true; e.a = 1; const fold = std({ color: 0xc27350, roughness: .7 }), h = d.hi[1] - d.lo[1] - .1; for (const s of [-1, 1]) for (let i = 0; i < 3; i++) { const o = new THREE.Mesh(new THREE.BoxGeometry(.055, h, .86), fold); o.position.set((s < 0 ? d.lo[0] : d.hi[0]) - s * (.13 + i * .1), d.lo[1] + h / 2 + .02, d.c[2]); o.rotation.y = s * (i % 2 ? .05 : -.05); o.castShadow = !lite; o.receiveShadow = true; root.add(o); } for (const s of [-1, 1]) { const x = s < 0 ? d.lo[0] : d.hi[0] - .4; setBox(3, x, d.c[2] - .43, x + .4, d.c[2] + .43); } }
    // Some doors came through with a frame across the top but nothing down the sides, so you could see past the leaf. Fill in the missing jambs.
    { const J = d.J; if (J?.F && J.hi > J.lo) { const F = J.F, P = F.attributes.position.array, o = 2 - J.ax; let a = 9e9, b = -9e9; for (let i = o; i < P.length; i += 3) { a = Math.min(a, P[i]); b = Math.max(b, P[i]); } const C = F.attributes.color.array; for (const [have, from, to] of [[J.L, d.lo[J.ax], J.lo], [J.R, J.hi, d.hi[J.ax]]]) { if (have || to - from < .015 || to - from > .3) continue; const w = to - from - .002, h = d.hi[1] - d.lo[1], t = Math.min(b - a, .3), g = new THREE.BoxGeometry(J.ax ? t : w, h, J.ax ? w : t).toNonIndexed(), m = (from + to) / 2, n = (a + b) / 2; g.deleteAttribute('uv'); g.translate(J.ax ? n : m, d.lo[1] + h / 2, J.ax ? m : n); const k = new Uint8Array(g.attributes.position.count * 3); for (let i = 0; i < k.length; i++) k[i] = C[i % 3]; g.setAttribute('color', new THREE.BufferAttribute(k, 3, true)); frames.push(g); jambs.push([d.level, +d.c[0].toFixed(1), +d.c[2].toFixed(1), +(to - from).toFixed(3), +t.toFixed(2)]); } } }
    const p0 = d.parts[0].piv, p1 = d.parts[1]?.piv || [d.c[0], d.c[2]], sx = d.hi[0] - d.lo[0], sz = d.hi[2] - d.lo[2]; let ux = p1[0] - p0[0], uz = p1[1] - p0[1]; if (sz < sx * .4) { ux = 1; uz = 0; } else if (sx < sz * .4) { ux = 0; uz = 1; } const ul = Math.hypot(ux, uz) || 1; e.ux = ux / ul; e.uz = uz / ul;
    doors.push(e);
  }
  if (frames.length) put(mergeGeometries(frames), M.door); if (location.search.includes('manual')) Object.assign(window, { STUCK: stuck, JAMBS: jambs });
  // The fixed glass beside the inner entrance door. export_level.py leaves it out, so it's rebuilt here from the model's own measurements.
  { const B = (w, h, t, x, y, z, m, rz = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, t), m); o.position.set(x, y, z); o.rotation.set(0, .15, rz); o.castShadow = m !== M.glass; o.receiveShadow = m !== M.glass; root.add(o); }, f = std({ color: 0xe9e4da }); B(.7, 1.31, .02, 3.2, .715, -31.215, M.glass); B(.66, 1.59, .02, 3.23, 2.225, -31.22, M.glass); B(.6, 2.96, .02, 3.91, 1.54, -31.32, M.glass); B(1.44, .06, .13, 3.53, .03, -31.265, f); B(.72, .06, .13, 3.21, 1.4, -31.22, f); for (const [x, z] of [[3.59, -31.285], [4.23, -31.36]]) B(.07, 2.4, .13, x, 1.24, z, f); B(.07, .74, .13, 2.905, 2.09, -31.2, f, -.26); for (let x = 2.8; x < 4.28; x += .1) setBox(1, x, -31.2 - (x - 2.9) * .15, x, -31.2 - (x - 2.9) * .15); }
  await brickBox(root); await housePosts(root); featureWalls(root); return { root, M, hdr };
}
const loader = new THREE.TextureLoader(); const tex = async (u) => { const t = await loader.loadAsync(u); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t; };
async function brickBox(root) { // Debra Sparrow's weave: 78.5 bricks x 80 courses, 52'2.5" x 17'5 5/8"
  const [w, l, r] = await Promise.all(['weave_long', 'weave_endL', 'weave_endR'].map(n => tex(`assets/${n}.png`)));
  const x0 = 22.55, W = 15.91, y0 = LV[3] - .56, H = 5.33, mat = m => new THREE.MeshStandardMaterial({ map: m, alphaTest: .5, roughness: .8, side: THREE.DoubleSide });
  const add = (w_, h_, m, x, y, z, ry, flip) => { const g = new THREE.PlaneGeometry(w_, h_); if (flip) { const u = g.attributes.uv; for (let i = 0; i < 4; i++) u.setX(i, 1 - u.getX(i)); } const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.rotation.y = ry; o.castShadow = o.receiveShadow = true; root.add(o); return o; };
  const mw = mat(w); add(W, H, mw, x0 + W / 2, y0 + H / 2, -.72, 0); add(W, H, mw, x0 + W / 2, y0 + H / 2, -8.62, Math.PI);
  const inner = new THREE.MeshStandardMaterial({ map: w, alphaTest: .5, color: 0xffffff }); // plain white interior liner w/ same window holes
  inner.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = vec3(.9,.88,.85);'); };
  inner.customProgramCacheKey = () => 'liner';
  const a = add(W, H, inner, x0 + W / 2, y0 + H / 2, -.95, Math.PI, true), b = add(W, H, inner, x0 + W / 2, y0 + H / 2, -8.35, 0, true); a.material.side = THREE.DoubleSide; void b;
  const X = x0 + W + .02; add(1.12, H, mat(l), X, y0 + H / 2, -.72 - .56, Math.PI / 2); add(1.12, H, mat(r), X, y0 + H / 2, -8.62 + .56, Math.PI / 2);
  const red = new THREE.MeshStandardMaterial({ color: 0xa5523c, roughness: .8, side: THREE.DoubleSide }); add(5.66, H, red, X, y0 + H / 2, -4.67, Math.PI / 2);
}
async function housePosts(root) { // photographs of the real posts, gently curved. Artists: Brent Sparrow, Floyd Joseph, Jonas Jones
  const base = new THREE.Mesh(new THREE.BoxGeometry(5.4, .5, 1.3), new THREE.MeshStandardMaterial({ color: 0xb9b5ad, roughness: .9 })); base.position.set(9.05, .25, -37.2); base.rotation.y = .1; base.castShadow = base.receiveShadow = true; root.add(base);
  const cedar = new THREE.MeshStandardMaterial({ color: 0x8a5a34, roughness: .8 });
  await Promise.all([0, 1, 2].map(async i => { const t = await tex(`assets/post${i}.png`), w = 1.02, h = w * t.image.height / t.image.width * [1, .88, 1][i], ww = w * [1, .86, .98][i];
    const g = new THREE.CylinderGeometry(ww * .62, ww * .62, h, 20, 1, true, -.94, 1.88); { const u = g.attributes.uv; const p = g.attributes.position; for (let k = 0; k < p.count; k++) u.setX(k, .5 + p.getX(k) / ww); }
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: t, alphaTest: .5, roughness: .75 })); const x = 10.75 - i * 1.7, z = -37.15 + (i - 1) * .17; m.rotation.y = Math.PI + .1; m.position.set(x, .6 + h / 2, z + .3); m.castShadow = true; root.add(m);
    const back = new THREE.Mesh(new THREE.CylinderGeometry(ww * .3, ww * .32, h * .93, 12), cedar); back.position.set(x, .6 + h * .47, z + .2); back.castShadow = true; root.add(back); }));
}
export function sign(root, text, x, y, z, ry, h = .3, o = {}) { const { tex: t, aspect } = label(text, o); const m = new THREE.Mesh(new THREE.PlaneGeometry(h * aspect, h), new THREE.MeshStandardMaterial({ map: t, transparent: !o.bg, depthWrite: !!o.bg, roughness: .7, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: o.glow ?? .25 })); m.position.set(x, y, z); m.rotation.y = ry; root.add(m); return m; }
// Wayfinding: one look for all of it. Dark board, white text, amber arrow. rows: [[arrow, text], ...]; faces ry, blank on the back.
const CEIL = [0, 2.95, 2.74, 2.74, 2.44]; // clear height under each ceiling, measured in the model
export function board(root, x, y, z, ry, rows, { h = .2, both = false, min = 0 } = {}) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), RH = 100, f = '700 62px Davis, Arial'; g.font = f; const w = Math.max(min, ...rows.map(([a, t]) => g.measureText(t).width + (a ? 100 : 0))) + 90; c.width = w; c.height = rows.length * RH + 36; g.fillStyle = '#2D2A26'; g.fillRect(0, 0, w, c.height); g.fillStyle = '#F4B233'; g.fillRect(0, 0, w, 10); g.textBaseline = 'middle';
  rows.forEach(([a, t], i) => { const Y = 26 + RH * (i + .5), right = a === '→'; g.font = f; g.fillStyle = '#fff'; g.textAlign = right ? 'right' : 'left'; g.fillText(t, right ? w - 140 : a ? 140 : 45, Y + 6); if (!a) return; g.save(); g.translate(right ? w - 78 : 78, Y); g.rotate({ '→': 0, '←': Math.PI, '↑': -Math.PI / 2, '↕': -Math.PI / 2 }[a]); g.strokeStyle = '#F4B233'; g.lineWidth = 11; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(-28, 0); g.lineTo(28, 0); g.moveTo(8, -20); g.lineTo(28, 0); g.lineTo(8, 20); if (a === '↕') { g.moveTo(-8, -20); g.lineTo(-28, 0); g.lineTo(-8, 20); } g.stroke(); g.restore(); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const H = h * c.height / RH, lv = y > LV[4] ? 4 : y > LV[3] ? 3 : y > LV[2] ? 2 : 1, W = H * w / c.height, o = new THREE.Group(), dk = new THREE.MeshStandardMaterial({ color: 0x2d2a26, roughness: .7 }), fm = new THREE.MeshStandardMaterial({ map: t, roughness: .7, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: .35 }); const b = new THREE.Mesh(new THREE.BoxGeometry(W + .03, H + .03, .035), dk); b.castShadow = true; o.add(b); for (const s of both ? [1, -1] : [1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(W, H), fm); p.position.z = s * .0195; if (s < 0) p.rotation.y = Math.PI; o.add(p); } o.position.set(x, Math.min(y, LV[lv] + CEIL[lv] - .05 - H / 2), z); o.rotation.y = ry; root.add(o); return o;
}
function featureWalls(root) { // paint colours matched to the July 2026 photos
  const P = (w, h, c, x, y, z, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ color: c, roughness: .8 })); m.position.set(x, y, z); m.rotation.y = ry; m.receiveShadow = true; root.add(m); };
  const Y = 0xf0a818, LIME = 0xa9b81c, PUR = 0x4d2c5e, GRN = 0x1f4632;
  P(5.6, 2.9, Y, 35.13, LV[2] + 1.45, -33.3, -Math.PI / 2);               // foot care drop-in, L2
  P(9.6, 3.4, GRN, 31.38, 1.7, -31.6, -Math.PI / 2);                     // cafe, L1
  P(5.6, 2.9, LIME, 18, LV[2] + 1.45, -9.3, Math.PI);                    // women's drop-in / showers, L2
  P(2.7, 3, LIME, 20.85, LV[2] + 1.5, -5.65, -Math.PI / 2);
  P(4.5, 2.9, PUR, 17.2, LV[3] + 1.45, -12.36, 0); P(4.6, 2.9, PUR, 15.02, LV[3] + 1.45, -8.5, Math.PI / 2); // legal, L3
  const col = (x, z, L, c, h = 3) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(.66, .66, h, 32), new THREE.MeshStandardMaterial({ color: c, roughness: .6 })); m.position.set(x, LV[L] + h / 2, z); m.receiveShadow = m.castShadow = true; root.add(m); };
  col(28.4, -30, 2, Y, 3.1);
}
// ---------- collision
const cell = (L, x, z) => { const i = (x - G.ox) / G.res | 0, k = (z - G.oz) / G.res | 0; return i >= 0 && k >= 0 && i < G.w && k < G.h ? grids[L][k * G.w + i] : 0; };
export const gridOf = L => ({ g: grids[L], ...G });
export function blockCircle(L, x, z, r) { const R = Math.ceil(r / G.res), ci = (x - G.ox) / G.res | 0, ck = (z - G.oz) / G.res | 0; for (let k = -R; k <= R; k++) for (let i = -R; i <= R; i++) if (i * i + k * k <= R * R && ci + i >= 0 && ck + k >= 0 && ci + i < G.w && ck + k < G.h) grids[L][(ck + k) * G.w + ci + i] = 1; }
export function setBox(L, x0, z0, x1, z1, v = 1) { for (let z = z0; z <= z1; z += G.res) for (let x = x0; x <= x1; x += G.res) { const i = (x - G.ox) / G.res | 0, k = (z - G.oz) / G.res | 0; if (i >= 0 && k >= 0 && i < G.w && k < G.h) grids[L][k * G.w + i] = v; } }
export const addGrid = (L, free, block) => { grids[L] = new Uint8Array(G.w * G.h).fill(2); /* 2 = off the edge */ for (const b of free) setBox(L, ...b, 0); for (const b of block) setBox(L, ...b); };
// red: 0 free, 100 solid, 200 outside; green: walls tall enough to stop the camera
export const addGridImage = async (L, src) => { const im = await img(src), c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, c.width, c.height).data; grids[L] = new Uint8Array(c.width * c.height); walls[L] = new Uint8Array(grids[L].length); for (let i = 0; i < grids[L].length; i++) { grids[L][i] = Math.round(d[i * 4] / 100); walls[L][i] = d[i * 4 + 1] > 127 ? 1 : 0; } };
const walls = {}; export const snapshotWalls = () => { for (const L of [1, 2, 3, 4, 5]) walls[L] = grids[L].slice(); }; // camera ignores furniture
export const wallAt = (L, x, z) => { for (const [a, b] of [[0, 0], [.12, 0], [-.12, 0], [0, .12], [0, -.12]]) { const i = (x + a - G.ox) / G.res | 0, k = (z + b - G.oz) / G.res | 0; if (i >= 0 && k >= 0 && i < G.w && k < G.h && walls[L][k * G.w + i]) return true; } return false; };
const OFF = [...Array(10)].map((_, i) => [Math.cos(i * .628), Math.sin(i * .628)]);
export function solid(L, x, z, r = .22) { if (cell(L, x, z)) return true; for (const [a, b] of OFF) if (cell(L, x + a * r, z + b * r)) return true; return false; }
// main open stair (stacked L1-L4), U-shaped: west run up, landing, east run up
export const inStair = (x, z) => x > 15.4 && x < 21.5 && z < -31.55 && z > -36.3;
export const stairWalk = (x, z) => x > 15.72 && x < 21.15 && z > -35.95 && (x < 17.12 || z < -34.55 || x > 19.72);
export function stairH(x, z) { const c = v => Math.max(0, Math.min(1, v)); if (z < -34.4) return .42 + .13 * c((x - 17.9) / 1.0); return x < 18.4 ? .42 * c((-31.58 - z) / 2.8) : .55 + .45 * c((z + 34.39) / 2.8); }
export const inside = (x, z) => z > -36.7 + (x < 15 ? Math.max(0, 1.9 - (x - 2) * .14) * .4 : 0) && z < 0 && x < 38.4 && x > 2 + Math.max(0, z + 36) * .115;
export function cullDoors(p, r) { for (const d of doors) { const v = Math.abs(p.y - LV[d.level]) < 4.6 && Math.hypot(p.x - d.c[0], p.z - d.c[2]) < r; d.parts.forEach(q => q.piv.visible = v); } }
// where a walk or sight line crosses a doorway: 0..1 along the line, or -1
const crosses = (d, x0, z0, x1, z1) => { const cx = d.c[0], cz = d.c[2], a = (x0 - cx) * -d.uz + (z0 - cz) * d.ux, b = (x1 - cx) * -d.uz + (z1 - cz) * d.ux; if (a * b > 0 || a === b) return -1; const t = a / (a - b), x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t; return Math.abs((x - cx) * d.ux + (z - cz) * d.uz) < d.w / 2 + .08 ? t : -1; };
// A door opens if the GPS route runs through it, or you walk straight at it. Passing by leaves it shut. It stays open until you and the camera are through.
export function updateDoors(dt, p, route, cam) {
  const segs = [], foot = p.mode === 'foot' && !p.inS; if (foot && route?.length > 1) { let k = 0, bd = 1e9; route.forEach((r, i) => { const q = Math.hypot(r[0] - p.x, r[1] - p.z); if (q < bd) { bd = q; k = i; } }); let x = p.x, z = p.z, len = 0; if (bd < 1.5) for (let i = k + 1; i < route.length && len < 2.6; i++) { const [a, b] = route[i]; segs.push([x, z, a, b]); len += Math.hypot(a - x, b - z); x = a; z = b; } }
  const push = foot && p.v > .5 ? [p.x, p.z, p.x + p.dx * 1.6, p.z + p.dz * 1.6] : null;
  for (const d of doors) { const near = Math.abs(p.y - LV[d.level]) < 1.2 ? Math.hypot(p.x - d.c[0], p.z - d.c[2]) : 99; let t = d.prop ? 1 : 0;
    if (near < 4.5) { if (segs.some(s => crosses(d, ...s) >= 0)) t = 1; else if (push && crosses(d, ...push) >= 0) { const q = crosses(d, ...push) * 1.6 + .45; if (!solid(d.level, p.x + p.dx * q, p.z + p.dz * q, .15)) t = 1; } else if (d.a > 0 && (near < 1.25 || crosses(d, p.x, p.z, cam.x, cam.z) >= 0)) t = 1; }
    if (d.a !== t) { if (!d.a) swingFrom(d, p.x, p.z); d.a += Math.sign(t - d.a) * Math.min(Math.abs(t - d.a), dt * 3.8); pose(d); }
    if (d.a > 0 && near < 7) for (const q of d.parts) { const [ex, ez] = tip(q), px = q.piv.position.x, pz = q.piv.position.z, you = segD(p.x, p.z, px, pz, ex, ez) < .34 || p.carry && segD(p.x + Math.sin(p.yaw) * .45, p.z + Math.cos(p.yaw) * .45, px, pz, ex, ez) < .42, lens = cut2(p.x, p.z, cam.x, cam.z, px, pz, ex, ez) || segD(cam.x, cam.z, px, pz, ex, ez) < .45; if (you || lens) { q.hid = .25; q.to = lens ? 0 : .3; } else q.hid = (q.hid || 0) - dt; veil(q, q.hid > 0 ? q.to : 1, dt); } else for (const q of d.parts) if (q.veiled) { q.hid = 0; veil(q, 1, 1); } /* shut or far away: always solid again */ } }
// fade a leaf towards an opacity: partly if it's brushing you, fully if it's right at the lens (a see-through door there fogs the whole screen)
const veil = (q, to, dt) => { const v = q.v ?? 1; if (v === to) return; q.v = v < to ? Math.min(to, v + dt * 7) : Math.max(to, v - dt * 9); const on = q.v < 1; q.veiled = on; q.piv.children.forEach(o => { const u = o.userData; u.mat ??= o.material; u.sh ??= o.castShadow; if (on) { if (!u.fade) { u.fade = u.mat.clone(); u.fade.transparent = true; } u.fade.opacity = q.v * (u.mat.transparent ? u.mat.opacity : 1); u.fade.depthWrite = false; } o.material = on ? u.fade : u.mat; o.visible = q.v > .02; o.castShadow = !on && u.sh; }); };
// Doors swing away from whoever opens them. A leaf that would end up in you, your box or the camera turns see-through until you're clear.
const pose = d => { const e = d.a * d.a * (3 - 2 * d.a); d.parts.forEach(p => p.piv.rotation.y = (p.dir || p.sgn) * e * 1.45); };
const swingFrom = (d, x, z) => d.parts.forEach(q => { const s = q.uz * (x - d.c[0]) - q.ux * (z - d.c[2]); q.dir = s > 0 ? -1 : 1; });
const tip = q => { const a = q.piv.rotation.y, c = Math.cos(a), s = Math.sin(a); return [q.piv.position.x + (q.ux * c + q.uz * s) * q.len, q.piv.position.z + (-q.ux * s + q.uz * c) * q.len]; };
const segD = (x, z, a, b, c, d) => { const u = c - a, v = d - b, t = Math.max(0, Math.min(1, ((x - a) * u + (z - b) * v) / (u * u + v * v || 1))); return Math.hypot(a + u * t - x, b + v * t - z); };
const cut2 = (ax, az, bx, bz, cx, cz, dx, dz) => { const o = (a, b, c, d, e, f) => (c - a) * (f - b) - (d - b) * (e - a); return o(ax, az, bx, bz, cx, cz) * o(ax, az, bx, bz, dx, dz) < 0 && o(cx, cz, dx, dz, ax, az) * o(cx, cz, dx, dz, bx, bz) < 0; };
// propped open for good, swung away from (fx, fz)
export function propDoor(L, x, z, fx, fz) { const d = doors.find(d => d.level === L && Math.hypot(d.c[0] - x, d.c[2] - z) < .3); if (!d) return; d.prop = true; d.a = 1; swingFrom(d, fx, fz); pose(d); }
export const doorHit = (y, x0, z0, x1, z1) => { let m = 1; for (const d of doors) if (d.a < .5 && Math.abs(y - LV[d.level]) < 1.2 && Math.hypot(x0 - d.c[0], z0 - d.c[2]) < 6) { const t = crosses(d, x0, z0, x1, z1); if (t >= 0 && t < m) m = t; } return m; };
export const inDoorway = (L, x, z) => doors.some(d => d.level === L && Math.abs((x - d.c[0]) * d.ux + (z - d.c[2]) * d.uz) < d.w / 2 + .3 && Math.abs((x - d.c[0]) * -d.uz + (z - d.c[2]) * d.ux) < .16);
export const doorState = () => doors.map(d => [d.level, d.c[0], d.c[2], d.a, d.parts.filter(q => q.veiled || q.piv.children.some(o => !o.visible)).length, d.ux, d.uz]);
// ---------- coarse 3D map of floors, ceilings, stairs and walls, so the camera can stay inside rooms
const V = { r: .12, y0: -.6, nx: 334, ny: 150, nz: 384 }; const vox = new Uint8Array(V.nx * V.ny * V.nz >> 3);
function voxelize(p) { for (let i = 0; i < p.length; i += 9) { if (Math.min(p[i + 1], p[i + 4], p[i + 7]) > 17.2) continue; const ax = p[i], ay = p[i + 1], az = p[i + 2], bx = p[i + 3] - ax, by = p[i + 4] - ay, bz = p[i + 5] - az, cx = p[i + 6] - ax, cy = p[i + 7] - ay, cz = p[i + 8] - az;
  const lb = Math.hypot(bx, by, bz), lc = Math.hypot(cx, cy, cz), lm = Math.max(lb, lc, Math.hypot(cx - bx, cy - by, cz - bz)), A = Math.hypot(by * cz - bz * cy, bz * cx - bx * cz, bx * cy - by * cx); if (A < lm * .13) continue; // skip rails, mullions, pipes
  const n = Math.ceil(lm / .1); for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) { const s = u / n, t = v / n, x = (ax + bx * s + cx * t - G.ox) / V.r | 0, y = (ay + by * s + cy * t - V.y0) / V.r | 0, z = (az + bz * s + cz * t - G.oz) / V.r | 0; if (x < 0 || y < 0 || z < 0 || x >= V.nx || y >= V.ny || z >= V.nz) continue; const k = (y * V.nz + z) * V.nx + x; vox[k >> 3] |= 1 << (k & 7); } } }
export const voxAt = (x, y, z) => { x = Math.floor((x - G.ox) / V.r); y = Math.floor((y - V.y0) / V.r); z = Math.floor((z - G.oz) / V.r); if (x < 0 || y < 0 || z < 0 || x >= V.nx || y >= V.ny || z >= V.nz) return false; const k = (y * V.nz + z) * V.nx + x; return !!(vox[k >> 3] & 1 << (k & 7)); };

export const openAll = on => doors.forEach(d => { d.was ??= !!d.prop; d.prop = on || d.was; });
