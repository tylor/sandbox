// Turns a car's numbers into things to look at: the body, wheels, rails, mirrors and handles. All of it can be a blend of two cars.
import * as THREE from "three"; import { shell, sheets, NU, NL, NC, NG, ROWS } from "./shell.js";
export const TU = 780, TV = 486, LAYERS = ["trim", "glass", "clad", "lampF", "lampR", "grille", "seams"];
const V = (x, y, z) => new THREE.Vector3(x, y, z), mix = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const HALF = NU * ROWS, tri = (() => { const s = sheets(), out = new Uint32Array(s.length * 2); for (let i = 0; i < s.length; i += 3) { out.set([s[i], s[i + 1], s[i + 2]], i); out.set([s[i] + HALF, s[i + 2] + HALF, s[i + 1] + HALF], s.length + i); } return out; })();
const UV = (() => { const a = new Float32Array(HALF * 4); for (let r = 0; r < ROWS; r++) for (let i = 0; i < NU; i++) for (const h of [0, 1]) a.set([(i / (NU - 1)) * (TU - 1) / TU + .5 / TU, (r / (ROWS - 1)) * (TV - 1) / TV + .5 / TV], (h * HALF + r * NU + i) * 2); return a; })();
export async function load(id) {
  const r = await fetch(`data/${id}.bin`); if (!r.ok) throw new Error("no " + id); let b = new Uint8Array(await r.arrayBuffer());
  if (b[0] === 0x1f) b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  const t = new THREE.DataArrayTexture(b, TU, TV, LAYERS.length); t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.anisotropy = 4; t.needsUpdate = true; return { map: t, far: b };
}
const near = (d, l, u, v) => (d[l * TU * TV + Math.round(v * (TV - 1)) * TU + Math.round(u * (TU - 1))] - 127.5) / 127.5 * .05;
const step = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// The shell with its cladding standing proud and its glass, lamps and grille set in.
export function points(c, far) {
  const P = shell(c), Q = P.slice(), at = (r, i) => (r * NU + i) * 3;
  for (let r = 0; r < ROWS; r++) for (let i = 0; i < NU; i++) {
    const u = i / (NU - 1), v = r / (ROWS - 1), out = .014 * step(-.004, .012, near(far, 2, u, v)) - .006 * step(-.003, .008, near(far, 1, u, v)) - .022 * step(-.002, .016, near(far, 5, u, v)) - .006 * step(-.002, .01, near(far, 3, u, v)); if (!out) continue;
    const k = at(r, i), a = at(r, Math.max(i - 1, 0)), b = at(r, Math.min(i + 1, NU - 1)), d = at(Math.max(r - 1, 0), i), e = at(Math.min(r + 1, ROWS - 1), i), t = [0, 1, 2].map((m) => P[b + m] - P[a + m]), w = [0, 1, 2].map((m) => P[e + m] - P[d + m]); let n = [t[1] * w[2] - t[2] * w[1], t[2] * w[0] - t[0] * w[2], t[0] * w[1] - t[1] * w[0]]; const l = Math.hypot(...n) || 1; for (let m = 0; m < 3; m++) Q[k + m] += (n[m] / l) * out * (i === 0 || i === NU - 1 ? (m === 1 ? 0 : 1) : 1);
  }
  return Q;
}
export function bodyGeometry() { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(HALF * 6), 3)); g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(HALF * 6), 3)); g.setAttribute("uv", new THREE.BufferAttribute(UV, 2)); g.setAttribute("gap", new THREE.BufferAttribute(new Float32Array(HALF * 2), 1)); g.setIndex(new THREE.BufferAttribute(tri, 1)); return g; }
export function fill(g, A, B, t) {
  const p = g.attributes.position.array, o = HALF * 3; for (let i = 0; i < o; i += 3) { p[i] = p[o + i] = B ? mix(A[i], B[i], t) : A[i]; const y = B ? mix(A[i + 1], B[i + 1], t) : A[i + 1]; p[i + 1] = y; p[o + i + 1] = -y; p[i + 2] = p[o + i + 2] = B ? mix(A[i + 2], B[i + 2], t) : A[i + 2]; }
  g.computeVertexNormals(); const n = g.attributes.normal; for (let r = 0; r < ROWS; r++) for (const i of [0, NU - 1]) for (const h of [0, HALF]) { const k = h + r * NU + i, x = n.getX(k), z = n.getZ(k), l = Math.hypot(x, z) || 1; n.setXYZ(k, x / l, 0, z / l); }
  g.attributes.position.needsUpdate = n.needsUpdate = true; g.computeBoundingSphere();
}
// A car halfway between two others.
export function blend(a, b, t) { if (typeof a === "number") return mix(a, b, t); if (Array.isArray(a)) return a.length === b.length ? a.map((v, i) => blend(v, b[i], t)) : t < .5 ? a : b; if (a && typeof a === "object") { const o = {}; for (const k in a) o[k] = k in b ? blend(a[k], b[k], t) : a[k]; return o; } return t < .5 ? a : b; }

// How far one body stands outside the other, spot by spot. Plus is outside.
export function gaps(g, other, dx) {
  const p = g.attributes.position.array, q = other.attributes.position.array, n = other.attributes.normal.array, S = .06, grid = new Map(), key = (x, y, z) => (Math.floor(x / S) + 200) * 1e6 + (Math.floor(y / S) + 200) * 1e3 + Math.floor(z / S) + 200, out = g.attributes.gap.array;
  const use = (r) => r < NL || r >= NL + NC || false;
  for (let r = 0; r < ROWS; r++) for (let i = 0; i < NU; i++) { const k = r * NU + i; if (!use(r) && q[k * 3] < -.35) continue; const c = key(q[k * 3] + dx, q[k * 3 + 1], q[k * 3 + 2]); let l = grid.get(c); if (!l) grid.set(c, l = []); l.push(k); }
  for (let k = 0; k < HALF; k++) { const x = p[k * 3], y = p[k * 3 + 1], z = p[k * 3 + 2]; let best = 1e9, flat = 0;
    for (let R = 0; R < 6; R++) { for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (let e = -R; e <= R; e++) { if (Math.max(Math.abs(a), Math.abs(b), Math.abs(e)) !== R) continue; const l = grid.get(key(x + a * S, y + b * S, z + e * S)); if (l) for (const m of l) { const X = x - q[m * 3] - dx, Y = y - q[m * 3 + 1], Z = z - q[m * 3 + 2], d = X * X + Y * Y + Z * Z; if (d < best) { best = d; flat = X * n[m * 3] + Y * n[m * 3 + 1] + Z * n[m * 3 + 2]; } } } if (best < (R * S) ** 2) break; }
    out[k] = out[HALF + k] = clamp(flat, -.4, .4); }
  g.attributes.gap.needsUpdate = true;
}
// The outline from the side, front and above, as [low, high] in slices; and how much two outlines share.
export function outline(g, axis, up, lo, hi, n, dx = 0) { const p = g.attributes.position.array, a = Array.from({ length: n }, () => [9, -9]), at = (i) => (p[i * 3 + axis] + (axis === 0 ? dx : 0) - lo) / (hi - lo) * n;
  for (let i = 0; i < tri.length; i += 3) for (let e = 0; e < 3; e++) { let A = tri[i + e], B = tri[i + (e + 1) % 3], x = at(A), y = at(B); if (x > y) [A, B, x, y] = [B, A, y, x]; const s = p[A * 3 + up], t = p[B * 3 + up]; for (let k = Math.max(0, Math.ceil(x)); k <= y && k < n; k++) { const v = y - x < 1e-9 ? s : s + (t - s) * (k - x) / (y - x); a[k][0] = Math.min(a[k][0], v); a[k][1] = Math.max(a[k][1], v); } } return a; }
export function shared(a, b) { let both = 0, all = 0; a.forEach(([l, h], i) => { const [m, k] = b[i], A = Math.max(0, h - l), B = Math.max(0, k - m), o = Math.max(0, Math.min(h, k) - Math.max(l, m)); both += o; all += A + B - o; }); return both / all; }

// ---- the bits that aren't body
const tyre = (() => { const s = [[.62, -.09], [.66, -.105], [.80, -.115], [.93, -.108], [.985, -.085], [1, -.05], [1, .05], [.985, .085], [.93, .108], [.80, .115], [.66, .105], [.62, .09]].map(([r, y]) => new THREE.Vector2(r, y)); return new THREE.LatheGeometry(s, 72); })();
const rim = (() => { const s = [[.60, -.2], [.64, .30], [.99, .36], [1, .42], [.955, .43], [.93, .36], [.90, -.1], [.88, -.3]].map(([r, y]) => new THREE.Vector2(r, y)); return new THREE.LatheGeometry(s.slice(2), 64); })();
const spoke = (() => { const s = new THREE.Shape(); s.moveTo(.10, -.085); s.lineTo(.42, -.12); s.lineTo(.93, -.30); s.lineTo(.93, -.13); s.lineTo(.58, .0); s.lineTo(.93, .13); s.lineTo(.93, .30); s.lineTo(.42, .12); s.lineTo(.10, .085); return new THREE.ExtrudeGeometry(s, { depth: .10, bevelEnabled: true, bevelSize: .012, bevelThickness: .015, bevelSegments: 1 }); })();
export function details(mat) {
  const g = new THREE.Group(), add = (geo, m, p = g) => { const o = new THREE.Mesh(geo, m); o.castShadow = true; p.add(o); return o; }, wheels = [];
  for (let i = 0; i < 4; i++) { const w = new THREE.Group(), t = add(tyre, mat.rubber, w), f = new THREE.Group(); w.add(f); add(rim, mat.rim, f); for (let k = 0; k < 5; k++) { const s = add(spoke, mat.rim, f); s.rotation.set(-Math.PI / 2, 0, 0); s.rotation.order = "YXZ"; s.rotation.y = k * Math.PI * .4 + .3; s.position.y = .28; } const back = add(new THREE.CylinderGeometry(.9, .9, .02, 48), mat.dark, f); back.position.y = -.05; const hub = add(new THREE.CylinderGeometry(.13, .15, .12, 24), mat.dark, f); hub.position.y = .36; const well = add(new THREE.CylinderGeometry(1, 1, 1, 40, 1, true), mat.well, g); const lid = add(new THREE.CircleGeometry(1, 40), mat.well, well); lid.rotation.x = Math.PI / 2; lid.position.y = i % 2 ? .5 : -.5; w.userData = { t, f, well }; wheels.push(w); g.add(w); }
  const floor = add(new THREE.BufferGeometry(), mat.dark), rails = [0, 1].map(() => add(new THREE.BufferGeometry(), mat.plastic)), feet = Array.from({ length: 6 }, () => add(new THREE.BoxGeometry(1, 1, 1), mat.plastic));
  const pod = new THREE.SphereGeometry(1, 28, 18), mirrors = [0, 1].map(() => ({ head: add(pod, mat.gloss), arm: add(new THREE.BoxGeometry(1, 1, 1), mat.plastic) })), grips = Array.from({ length: 4 }, () => add(new THREE.CapsuleGeometry(1, 8, 6, 14), mat.paint)), badge = [0, 1].map(() => add(pod, mat.badge)), fin = add(new THREE.ConeGeometry(1, 1, 24), mat.paint);
  fin.scale.set(.09, .075, .022);
  return { group: g, place(c, geo) {
    const R = c.tyre, P = geo.attributes.position.array;
    wheels.forEach((w, i) => { const front = i < 2, s = i % 2 ? -1 : 1, tr = (front ? c.trackF : c.trackR) / 2; w.position.set(front ? 0 : -c.wb, s * tr, R); w.rotation.set(s > 0 ? 0 : Math.PI, 0, 0); w.userData.t.scale.set(R, .98, R); w.userData.f.scale.set(c.rim, .23, c.rim); w.userData.well.scale.set(R * 1.19, .5, R * 1.19); w.userData.well.position.set(w.position.x, s * (tr - .16), R + .02); });
    { const pts = [], idx = []; for (let i = 0; i < NU; i += 5) { const x = P[i * 3], y = P[i * 3 + 1] * .97, z = P[i * 3 + 2] + .02; pts.push(x, y, z, x, -y, z); } for (let i = 0; i < pts.length / 3 - 2; i += 2) idx.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); floor.geometry.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)); floor.geometry.setIndex(idx); floor.geometry.computeVertexNormals(); }
    const r = c.rail, up = (t) => mix(r.foot, r.top - r.thick / 2, Math.pow(Math.sin(clamp(t, 0, 1) * Math.PI / 2), .6)), L = r.from - r.to; rails.forEach((o, i) => { const s = i ? -1 : 1, pts = []; for (let k = 0; k <= 24; k++) { const t = k / 24, e = Math.min(t, 1 - t) / .13; pts.push(V(r.from - L * t, s * (r.y - .02 * Math.sin(t * Math.PI)), up(e))); } o.geometry.dispose(); o.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, r.thick / 2, 8); });
    feet.forEach((o, i) => { const s = i % 2 ? -1 : 1, t = [.10, .52, .90][i >> 1]; o.scale.set(.13, .03, .10); o.position.set(r.from - L * t, s * r.y, r.top - .07); });
    mirrors.forEach(({ head, arm }, i) => { const s = i ? -1 : 1, [x, y, z] = c.mirror; head.scale.set(.075, .115, .078); head.position.set(x, s * (y - .115), z); head.rotation.z = s * -.18; arm.scale.set(.06, .14, .03); arm.position.set(x + .01, s * (y - .2), z - .075); arm.rotation.x = s * .25; });
    grips.forEach((o, i) => { const s = i % 2 ? -1 : 1, [x, y, z] = c.handles[i >> 1]; o.scale.set(.012, .012, .012); o.rotation.set(0, 0, Math.PI / 2); o.position.set(x, s * (y + .008), z); });
    const [bx, bz] = c.badge; badge[0].scale.set(.012, .068, .036); badge[0].position.set(bx, 0, bz); const k = Math.round((NL - 1) * .93) * NU + NU - 1; badge[1].scale.set(.012, .058, .032); badge[1].position.set(P[k * 3] - .004, 0, P[k * 3 + 2]);
    { const m = (ROWS - 1) * NU + Math.round(NU * .70); fin.rotation.set(Math.PI / 2, 0, 0); fin.position.set(P[m * 3] - .02, 0, P[m * 3 + 2] + .03); }
  } };
}
