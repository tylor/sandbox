// Lays each car's lamps, windows and trim on its shell and stores how far every spot is from their edges, so edges stay sharp and one car's details can flow into another's.
// node tools/bake.mjs [car]
import { writeFileSync, mkdirSync } from "node:fs"; import { gzipSync } from "node:zlib";
import { shell, NU, ROWS, NL, NC, NG } from "../src/shell.js"; import { CARS } from "../src/cars.js"; import { TRACES } from "./traces.mjs";
export const LAYERS = ["trim", "glass", "clad", "lampF", "lampR", "grille", "seams"], TU = 1560, TV = 486, REACH = .05;
mkdirSync(new URL("../data/", import.meta.url), { recursive: true }); const mix = (a, b, t) => a + (b - a) * t;
for (const [id, traces] of Object.entries(TRACES)) { if (process.argv[2] && process.argv[2] !== id) continue;
  const P = shell(CARS[id]), at = (r, i) => { const k = (r * NU + i) * 3; return [P[k], P[k + 1], P[k + 2]]; };
  const pos = (u, r) => { const past = u > NU - 1, m = past ? 2 * (NU - 1) - u : Math.abs(u), i = Math.min(Math.floor(m), NU - 2), j = Math.min(Math.floor(r), ROWS - 2), a = m - i, b = r - j, w = [(1 - a) * (1 - b), a * (1 - b), (1 - a) * b, a * b], q = [at(j, i), at(j, i + 1), at(j + 1, i), at(j + 1, i + 1)]; return [0, 1, 2].map((k) => (k === 1 && (u < 0 || past) ? -1 : 1) * q.reduce((t, p, n) => t + p[k] * w[n], 0)); };
  const halve = (lo, hi, more) => { for (let k = 0; k < 26; k++) { const m = (lo + hi) / 2; if (more(m)) lo = m; else hi = m; } return (lo + hi) / 2; };
  const row = (u, z, on) => on ? halve(NL + NC, NL + NC + NG - 1, (r) => pos(u, r)[2] < z) : halve(0, NL - 1, (r) => pos(u, r)[2] < z);
  const col = ([k, a, z], on) => { const g = (u) => pos(u, row(u, z, on)), s = a < 0 && k !== "S"; if (k === "S") return halve(0, NU - 1, (u) => g(u)[0] > a); const m = Math.abs(a); if (k === "F") { const u = halve(0, .30 * (NU - 1), (u) => g(u)[1] < m); return s ? -u : u; } const u = halve(.72 * (NU - 1), NU - 1, (u) => g(u)[1] > m); return s ? 2 * (NU - 1) - u : u; };
  const where = []; for (let v = 0; v < TV; v++) for (let u = 0; u < TU; u++) where.push(pos((u / (TU - 1)) * (NU - 1), (v / (TV - 1)) * (ROWS - 1)));
  const out = new Uint8Array(TU * TV * LAYERS.length);
  LAYERS.forEach((l, n) => { const best = new Float32Array(TU * TV).fill(-9), line = l === "seams";
    for (const { on, pts: raw } of traces[l] ?? []) {
      let q = raw; const M0 = raw.length; // ease the corners
      q = raw.flatMap((p, i) => { if (line && (i === 0 || i === M0 - 1)) return [p]; const a = raw[(i + M0 - 1) % M0], b = raw[(i + 1) % M0]; if (a[0] !== p[0] || b[0] !== p[0]) return [p]; const cut = (e) => { const d = Math.hypot(e[1] - p[1], e[2] - p[2]), t = Math.min(line ? .06 : .022, d * .4) / d; return [mix(p[1], e[1], t), mix(p[2], e[2], t)]; }, A = cut(a), B = cut(b); return [0, .25, .5, .75, 1].map((t) => [p[0], ...[0, 1].map((k) => (1 - t) ** 2 * A[k] + 2 * t * (1 - t) * p[k + 1] + t * t * B[k])]); });
      const uv = [], N = q.length; for (let i = 0; i < (line ? N - 1 : N); i++) { const a = q[i], b = q[(i + 1) % N], ua = col(a, on), ub = col(b, on), m = Math.max(1, Math.ceil(Math.max(Math.abs(ua - ub) / 1.5, Math.abs(a[2] - b[2]) / .03))); for (let k = 0; k < m; k++) { const t = k / m, z = mix(a[2], b[2], t), u = a[0] === b[0] ? col([a[0], mix(a[1], b[1], t), z], on) : mix(ua, ub, t); uv.push([u, row(u, z, on)]); } } if (line) { const u = col(q[N - 1], on); uv.push([u, row(u, q[N - 1][2], on)]); }
      const p3 = uv.map(([u, r]) => pos(u, r)), us = uv.map((e) => e[0]), box = [Math.min(...us) - 7, Math.max(...us) + 7], lo = on ? NL + NC : 0, hi = on ? NL + NC + NG - 1 : NL - 1, M = p3.length;
      for (let v = 0; v < TV; v++) { const r = (v / (TV - 1)) * (ROWS - 1); if (r < lo - .6 || r > hi + .6) continue; for (let u = 0; u < TU; u++) { const i = (u / (TU - 1)) * (NU - 1); if (i < box[0] || i > box[1]) continue; const s = where[v * TU + u]; let d = 1, inside = false;
        for (let k = 0; k < (line ? M - 1 : M); k++) { const k2 = (k + 1) % M, A = uv[k], B = uv[k2]; if (!line && (A[1] > r) !== (B[1] > r) && i < ((B[0] - A[0]) * (r - A[1])) / (B[1] - A[1]) + A[0]) inside = !inside;
          const a = p3[k]; if (Math.abs(a[0] - s[0]) > .16 || Math.abs(a[1] - s[1]) > .16 || Math.abs(a[2] - s[2]) > .16) continue; const b = p3[k2], e0 = b[0] - a[0], e1 = b[1] - a[1], e2 = b[2] - a[2], L = e0 * e0 + e1 * e1 + e2 * e2, t = L ? Math.min(1, Math.max(0, ((s[0] - a[0]) * e0 + (s[1] - a[1]) * e1 + (s[2] - a[2]) * e2) / L)) : 0; d = Math.min(d, Math.hypot(s[0] - a[0] - e0 * t, s[1] - a[1] - e1 * t, s[2] - a[2] - e2 * t)); }
        // shapes run off the bottom and the ends of their sheet, so an edge there isn't an edge
        best[v * TU + u] = Math.max(best[v * TU + u], line ? -d : inside ? d : -d); } } }
    for (let i = 0; i < best.length; i++) out[n * TU * TV + i] = Math.round(127.5 + 127.5 * Math.min(1, Math.max(-1, best[i] / REACH))); });
  const z = gzipSync(out, { level: 9 }); writeFileSync(new URL(`../data/${id}.bin`, import.meta.url), z); console.log(id, (z.length / 1024).toFixed(0) + " KB");
}
