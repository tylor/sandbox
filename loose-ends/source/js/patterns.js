// Pure: composition rules (see STYLE-RULES.md) and SVG strings. No DOM.
// Everything is plain filled or uniformly stroked SVG: no filters, no gradients.

const PAINT_LIST = [
  ['white', 'White', '#F7F5EE'], ['black', 'Black', '#151515'], ['navy', 'Navy', '#1B2150'],
  ['grey', 'Grey', '#868E96'], ['mist', 'Mist', '#D5D9D6'], ['red', 'Red', '#DF2935'],
  ['coral', 'Coral', '#FF5A5F'], ['hotpink', 'Hot pink', '#FF2E88'], ['blush', 'Blush', '#F9C0CD'],
  ['orange', 'Orange', '#FF6B1A'], ['butter', 'Butter', '#FFE29A'], ['yellow', 'Yellow', '#FFC414'],
  ['grass', 'Grass', '#1F8A4C'], ['mint', 'Mint', '#4FC4A0'], ['seafoam', 'Seafoam', '#CBE5DA'],
  ['teal', 'Teal', '#0E8C92'], ['blue', 'Blue', '#2366D6'], ['sky', 'Sky', '#A5D4F6'],
  ['lilac', 'Lilac', '#B9A6EA'], ['purple', 'Purple', '#582A87'],
];
export const PAINTS = PAINT_LIST.map(([id, name, hex]) => ({ id, name, hex }));
export const HEX = Object.fromEntries(PAINTS.map((p) => [p.id, p.hex]));
export const GUTTERS = [{ name: 'White', hex: HEX.white }, { name: 'Black', hex: HEX.black }, { name: 'Navy', hex: HEX.navy }];

/* ---------- colour pairs ---------- */

const pairs = (kind, list) => list.split(' ').map((s) => { const [a, b] = s.split('/'); return { bg: HEX[a], fg: HEX[b], kind }; });
export const PAIRS = [
  ...pairs('clash', 'seafoam/coral coral/seafoam navy/yellow yellow/navy navy/hotpink mint/hotpink blue/butter butter/blue orange/navy grass/blush blush/grass teal/butter purple/yellow yellow/purple sky/red red/sky lilac/orange navy/mint coral/navy mint/navy blue/blush orange/sky sky/orange teal/blush navy/coral lilac/red yellow/hotpink hotpink/navy'),
  ...pairs('tonal', 'blush/hotpink hotpink/blush sky/blue blue/sky butter/orange orange/butter seafoam/teal teal/seafoam mint/grass grass/mint lilac/purple purple/lilac navy/sky sky/navy red/blush blush/red seafoam/grass butter/red'),
  ...pairs('punct', 'white/black black/white'),
  ...pairs('light', 'white/hotpink white/blue white/red white/navy white/grass navy/white'),
];

const THEMES = [
  'coral seafoam navy yellow blush hotpink sky blue',
  'navy yellow orange butter teal seafoam coral sky',
  'blue sky red blush butter orange navy mint',
  'hotpink blush mint grass yellow purple lilac navy',
  'teal seafoam orange butter coral navy blush grass',
  'purple lilac yellow orange sky blue hotpink navy',
  'red sky navy butter hotpink blush mint yellow',
  'blue butter coral seafoam grass blush orange navy',
].map((t) => t.split(' ').map((n) => HEX[n]));

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lum = (h) => {
  const [r, g, b] = rgb(h).map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
export function tint(hex, k = 0.6) {
  const a = rgb(hex), w = rgb(HEX.white);
  return '#' + a.map((v, i) => Math.round(v + (w[i] - v) * k).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** The pairs and grounds available to one piece. */
function paletteFor(mood, hero, rnd) {
  if (mood === 'team') {
    const h = hero || HEX.orange;
    const light = lum(h) > 0.45;
    const set = [...new Set([h, tint(h, light ? 0.72 : 0.66), HEX.navy, HEX.grey, HEX.mist, HEX.white])];
    const list = [];
    for (const bg of set) for (const fg of set) {
      const heroic = bg === h || fg === h || bg === set[1] || fg === set[1];
      if (bg !== fg && contrast(bg, fg) >= (heroic ? 1.5 : 2.2)) list.push({ bg, fg, kind: heroic ? (bg === h || fg === h ? 'clash' : 'tonal') : 'light', heroic });
    }
    return { list, hero: h };
  }
  const theme = new Set(THEMES[Math.floor(rnd() * THEMES.length)]);
  return { list: PAIRS.filter((p) => (p.kind === 'punct') || (theme.has(p.bg) && theme.has(p.fg)) || (p.kind === 'light' && theme.has(p.fg))) };
}

/* ---------- small maths ---------- */

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mix32 = (n) => Math.imul((n >>> 0) ^ 0x9e3779b9, 2654435761) >>> 0;
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
const n1 = (v) => Math.round(v * 10) / 10;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const pick = (rnd, list) => list[Math.floor(rnd() * list.length)];
const poly = (pts) => 'M' + pts.map(([x, y]) => `${n1(x)} ${n1(y)}`).join('L') + 'Z';
const open = (pts) => 'M' + pts.map(([x, y]) => `${n1(x)} ${n1(y)}`).join('L');
const fill = (d, c) => `<path d="${d}" fill="${c}"/>`;
const line = (d, c, width, cap = 'butt', join = 'miter') => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${n1(width)}" stroke-linecap="${cap}" stroke-linejoin="${join}"/>`;
const circle = (x, y, r) => `M${n1(x - r)} ${n1(y)}a${n1(r)} ${n1(r)} 0 1 0 ${n1(2 * r)} 0a${n1(r)} ${n1(r)} 0 1 0 ${n1(-2 * r)} 0Z`;
const turn = (x, y, a, pts) => { const c = Math.cos(a), s = Math.sin(a); return pts.map(([px, py]) => [x + px * c - py * s, y + px * s + py * c]); };

function smooth(pts) {
  const n = pts.length;
  let d = `M${n1(pts[0][0])} ${n1(pts[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i + n - 1) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    d += `C${n1(p1[0] + (p2[0] - p0[0]) / 6)} ${n1(p1[1] + (p2[1] - p0[1]) / 6)} ${n1(p2[0] - (p3[0] - p1[0]) / 6)} ${n1(p2[1] - (p3[1] - p1[1]) / 6)} ${n1(p2[0])} ${n1(p2[1])}`;
  }
  return d + 'Z';
}

/** Jittered brick grid over the box, running past every edge. */
function grid({ x, y, w, h }, step, rnd, jitter, visit, rowStep = step) {
  let row = 0;
  for (let gy = y - rowStep * (0.2 + rnd() * 0.5); gy < y + h + rowStep; gy += rowStep, row++) {
    let col = 0;
    for (let gx = x - step * (row % 2 ? 0.75 : 0.25); gx < x + w + step; gx += step, col++) {
      visit(gx + (rnd() - 0.5) * jitter * step, gy + (rnd() - 0.5) * jitter * step, row, col);
    }
  }
}
/** Run a generator in a turned frame that covers the box. */
function turned({ x, y, w, h }, angle, gen) {
  const cx = x + w / 2, cy = y + h / 2;
  const c = Math.abs(Math.cos(angle)), s = Math.abs(Math.sin(angle));
  const tw = w * c + h * s, th = w * s + h * c;
  const inner = gen({ x: -tw / 2, y: -th / 2, w: tw, h: th });
  return `<g transform="translate(${n1(cx)} ${n1(cy)}) rotate(${n1((angle * 180) / Math.PI)})">${inner}</g>`;
}
const QUARTERS = [0, Math.PI / 4, Math.PI / 2, (3 * Math.PI) / 4];

/* ---------- motifs: draw(rng, box, unit, colour) ---------- */

const motif = (id, name, kind, draw) => ({ id, name, kind, draw });

export const MOTIFS = [
  motif('macaroni', 'Macaroni', 'busy', (rnd, box, u, c) => {
    let d = '';
    const spin = Math.floor(rnd() * 8);
    grid(box, u * 0.92, rnd, 0.2, (x, y, row, col) => {
      const a = ((spin + row * 3 + col * 5 + Math.floor(rnd() * 2) * 2) % 8) * (Math.PI / 4);
      const r = u * 0.3, sweep = Math.PI * (0.6 + rnd() * 0.3);
      const p0 = [x + r * Math.cos(a), y + r * Math.sin(a)];
      const p1 = [x + r * Math.cos(a + sweep), y + r * Math.sin(a + sweep)];
      const off = r * 0.55, ox = -Math.cos(a + sweep / 2) * off, oy = -Math.sin(a + sweep / 2) * off;
      d += `M${n1(p0[0] + ox)} ${n1(p0[1] + oy)}A${n1(r)} ${n1(r)} 0 0 1 ${n1(p1[0] + ox)} ${n1(p1[1] + oy)}`;
    }, u * 0.82);
    return line(d, c, u * 0.25, 'round');
  }),

  motif('tallies', 'Tallies', 'busy', (rnd, box, u, c) => {
    let d = '';
    grid(box, u, rnd, 0.14, (x, y) => {
      const a = pick(rnd, QUARTERS);
      for (let k = -1; k <= 1; k++) d += open(turn(x, y, a, [[-u * 0.27, k * u * 0.24], [u * 0.27, k * u * 0.24]]));
    }, u * 0.9);
    return line(d, c, u * 0.11, 'round');
  }),

  motif('crosses', 'Crosses', 'busy', (rnd, box, u, c) => {
    let d = '';
    grid(box, u * 0.86, rnd, 0.16, (x, y) => {
      const a = rnd() < 0.5 ? 0 : Math.PI / 4, r = u * 0.25;
      d += open(turn(x, y, a, [[-r, 0], [r, 0]])) + open(turn(x, y, a, [[0, -r], [0, r]]));
    }, u * 0.76);
    return line(d, c, u * 0.17);
  }),

  motif('elbows', 'Elbows', 'busy', (rnd, box, u, c) => {
    let d = '';
    grid(box, u * 0.88, rnd, 0.14, (x, y) => {
      const a = Math.floor(rnd() * 8) * (Math.PI / 4), r = u * 0.34;
      d += open(turn(x, y, a, [[r * 0.55, -r * 0.45], [-r * 0.45, -r * 0.45], [-r * 0.45, r * 0.55]]));
    }, u * 0.78);
    return line(d, c, u * 0.23);
  }),

  motif('dots', 'Dots', 'busy', (rnd, box, u, c) => {
    let d = '';
    grid(box, u * 0.62, rnd, 0, (x, y) => { d += circle(x, y, u * 0.19); }, u * 0.54);
    return fill(d, c);
  }),

  motif('pebbles', 'Pebbles', 'busy', (rnd, box, u, c) => {
    const step = u * 0.78;
    const rows = [];
    grid(box, step, rnd, 0.7, (x, y, row) => { (rows[row] ||= []).push([x, y]); }, step * 0.87);
    let d = '';
    rows.forEach((seeds, row) => seeds.forEach(([x, y]) => {
      // Voronoi cell by clipping a square against the neighbours, then shrunk for an even gap
      let cell = [[x - step, y - step], [x + step, y - step], [x + step, y + step], [x - step, y + step]];
      for (let r = row - 2; r <= row + 2; r++) for (const [qx, qy] of rows[r] || []) {
        const dx = qx - x, dy = qy - y, len = Math.hypot(dx, dy);
        if (len < 1e-6 || len > step * 2.4) continue;
        const limit = len / 2 - u * 0.075;
        const side = ([px, py]) => ((px - x) * dx + (py - y) * dy) / len - limit;
        const out = [];
        for (let i = 0; i < cell.length; i++) {
          const a = cell[i], b = cell[(i + 1) % cell.length], sa = side(a), sb = side(b);
          if (sa <= 0) out.push(a);
          if (sa * sb < 0) { const t = sa / (sa - sb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
        }
        cell = out;
        if (cell.length < 3) return;
      }
      const mid = cell.map((a, i) => { const b = cell[(i + 1) % cell.length]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; });
      d += `M${n1(mid[cell.length - 1][0])} ${n1(mid[cell.length - 1][1])}`;
      cell.forEach((v, i) => { d += `Q${n1(v[0])} ${n1(v[1])} ${n1(mid[i][0])} ${n1(mid[i][1])}`; });
      d += 'Z';
    }));
    return fill(d, c);
  }),

  motif('fingerprint', 'Fingerprint', 'busy', (rnd, box, u, c) => {
    const { x, y, w, h } = box;
    const cx = x + w * (rnd() < 0.5 ? 0.1 + rnd() * 0.2 : 0.7 + rnd() * 0.2), cy = y + h * (0.2 + rnd() * 0.6);
    const far = Math.max(...[[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([a, b]) => Math.hypot(a - cx, b - cy)));
    const gap = Math.max(u * 0.36, far / 46), p = rnd() * 7, q = rnd() * 7, squash = 0.7 + rnd() * 0.2;
    let d = '';
    for (let r = gap * 0.5; r < far / squash + gap; r += gap) {
      let a = rnd() * 7;
      const end = a + Math.PI * 2;
      while (a < end) {
        const span = Math.min(end - a, (u * (2.2 + rnd() * 4)) / r);
        const steps = Math.max(3, Math.ceil((span * r) / Math.min(u * 0.2, gap * 0.45)), Math.ceil(span / 0.12));
        const pts = [];
        for (let i = 0; i <= steps; i++) {
          const t = a + (span * i) / steps;
          const rr = r + gap * 0.9 * Math.sin(3 * t + p) * Math.min(1, r / (gap * 6)) + gap * 0.5 * Math.sin(5 * t + q + r / u) * Math.min(1, r / (gap * 8));
          pts.push([cx + rr * Math.cos(t) * squash, cy + rr * Math.sin(t)]);
        }
        if (pts.some(([px, py]) => px > x - u && px < x + w + u && py > y - u && py < y + h + u)) d += open(pts);
        a += span + (gap * 1.15) / r;
      }
    }
    return line(d, c, gap * 0.45, 'round', 'round');
  }),

  motif('maze', 'Maze', 'busy', (rnd, box, u, c) => {
    const s = u * 0.52, x0 = box.x - s * (0.3 + rnd() * 0.5), y0 = box.y - s * (0.3 + rnd() * 0.5);
    const cols = Math.ceil((box.x + box.w - x0) / s) + 1, rows = Math.ceil((box.y + box.h - y0) / s) + 1;
    // a spanning-tree maze; the walls left standing are the drawing
    const seen = new Uint8Array(cols * rows), right = new Uint8Array(cols * rows), down = new Uint8Array(cols * rows);
    const stack = [0];
    seen[0] = 1;
    while (stack.length) {
      const at = stack[stack.length - 1], i = at % cols, j = (at / cols) | 0;
      const next = [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]].filter(([a, b]) => a >= 0 && b >= 0 && a < cols && b < rows && !seen[b * cols + a]);
      if (!next.length) { stack.pop(); continue; }
      const [a, b] = pick(rnd, next), to = b * cols + a;
      if (a > i) right[at] = 1; else if (a < i) right[to] = 1; else if (b > j) down[at] = 1; else down[to] = 1;
      seen[to] = 1;
      stack.push(to);
    }
    let d = '';
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const X = x0 + (i + 1) * s, Y = y0 + (j + 1) * s;
      if (!right[j * cols + i]) d += `M${n1(X)} ${n1(Y - s)}V${n1(Y)}`;
      if (!down[j * cols + i]) d += `M${n1(X - s)} ${n1(Y)}H${n1(X)}`;
    }
    return line(d, c, s * 0.38, 'square');
  }),

  motif('steps', 'Steps', 'busy', (rnd, box, u, c) => turned(box, rnd() < 0.5 ? 0 : Math.PI / 2, (b) => {
    const s = u * 0.42;
    let d = '';
    for (let o = -b.h - b.w; o < b.w + u; o += u * 0.9) {
      let x = b.x + o, y = b.y - s;
      d += `M${n1(x)} ${n1(y)}`;
      while (y < b.y + b.h + s && x < b.x + b.w + s * 2) { x += s; d += `H${n1(x)}`; y += s; d += `V${n1(y)}`; }
    }
    return line(d, c, u * 0.24);
  })),

  motif('zigzag', 'Zigzag', 'busy', (rnd, box, u, c) => turned(box, pick(rnd, QUARTERS), (b) => {
    const half = u * 0.42, amp = u * 0.34, gap = u * 0.66, shift = rnd() * half;
    let d = '';
    for (let y = b.y - gap * rnd(); y < b.y + b.h + gap; y += gap) {
      const pts = [];
      let up = 0;
      for (let x = b.x - half * 2 - shift; x < b.x + b.w + half * 2; x += half, up ^= 1) pts.push([x, y + (up ? -amp / 2 : amp / 2)]);
      d += open(pts);
    }
    return line(d, c, u * 0.23);
  })),

  motif('beans', 'Beans', 'busy', (rnd, box, u, c) => turned(box, (rnd() < 0.5 ? 1 : -1) * (Math.PI / 4), (b) => {
    const w = u * 0.56, gap = u * 0.2, row = w + gap;
    let d = '';
    for (let y = b.y - row * rnd(); y < b.y + b.h + row; y += row) {
      let x = b.x - u * (1 + rnd() * 2);
      while (x < b.x + b.w + u) {
        const len = rnd() < 0.2 ? 0.01 : u * (0.5 + rnd() * 1.3);
        d += `M${n1(x + w / 2)} ${n1(y)}q${n1(len / 2)} ${n1((rnd() < 0.5 ? -1 : 1) * Math.min(u * 0.06, len * 0.1))} ${n1(len)} 0`;
        x += len + w + gap;
      }
    }
    return line(d, c, w, 'round');
  })),

  motif('sticks', 'Sticks', 'busy', (rnd, box, u, c) => {
    let d = '';
    grid(box, u * 0.95, rnd, 0.16, (x, y, row, col) => {
      const a = (((row + col) % 2 ? 0 : 2) + Math.floor(rnd() * 2)) * (Math.PI / 4), r = u * 0.4;
      d += open(turn(x, y, a, [[-r, 0], [r, 0]]));
      if (rnd() < 0.55) { const s = rnd() < 0.5 ? 1 : -1, at = (rnd() - 0.5) * r * 0.8; d += open(turn(x, y, a, [[at, 0], [at, s * r * 0.72]])); }
    }, u * 0.84);
    return line(d, c, u * 0.17);
  }),

  motif('net', 'Net', 'busy', (rnd, box, u, c) => turned(box, (rnd() - 0.5) * 0.9, (b) => {
    const gap = u * 0.7, lean = 0.35 + rnd() * 0.25;
    let d = '';
    for (let y = b.y - gap * rnd(); y < b.y + b.h + gap; y += gap) d += `M${n1(b.x)} ${n1(y)}H${n1(b.x + b.w)}`;
    for (let x = b.x - b.h * lean - gap * rnd(); x < b.x + b.w + gap; x += gap) d += `M${n1(x)} ${n1(b.y)}L${n1(x + b.h * lean)} ${n1(b.y + b.h)}`;
    return line(d, c, gap * 0.25);
  })),

  motif('triangles', 'Triangles', 'busy', (rnd, box, u, c) => {
    let d = '';
    grid(box, u, rnd, 0.16, (x, y) => {
      const a = Math.floor(rnd() * 8) * (Math.PI / 4), r = u * 0.34;
      d += poly(turn(x, y, a, [0, 1, 2].map((k) => [r * Math.cos((k * 2 * Math.PI) / 3), r * Math.sin((k * 2 * Math.PI) / 3)])));
    }, u * 0.88);
    return line(d, c, u * 0.16, 'round', 'round');
  }),

  motif('arrows', 'Arrows', 'busy', (rnd, box, u, c) => {
    let d = '';
    const way = Math.floor(rnd() * 4);
    grid(box, u * 0.95, rnd, 0.1, (x, y, row) => {
      const a = ((way + (row % 2) * 2) % 4) * (Math.PI / 2) + (rnd() < 0.18 ? Math.PI / 2 : 0), r = u * 0.34;
      d += open(turn(x, y, a, [[-r, 0], [r, 0]])) + open(turn(x, y, a, [[r * 0.2, -r * 0.62], [r, 0], [r * 0.2, r * 0.62]]));
    }, u * 0.82);
    return line(d, c, u * 0.17, 'round', 'round');
  }),

  motif('zebra', 'Zebra', 'busy', (rnd, box, u, c) => {
    const { x, y, w, h } = box;
    const ang = (rnd() < 0.5 ? 1 : -1) * (1.05 + rnd() * 0.4);
    const ax = [Math.cos(ang), Math.sin(ang)], nx = [-ax[1], ax[0]];
    const half = Math.hypot(w, h) / 2 + u;
    const pitch = Math.max(u * 0.95, (half * 2) / 48);
    const k1 = (Math.PI * 2) / (pitch * (5 + rnd() * 2)), k2 = (Math.PI * 2) / (pitch * (2.2 + rnd()));
    const p1 = rnd() * 7, p2 = rnd() * 7;
    const warp = (s, t) => pitch * 0.7 * Math.sin(t * k1 + (s * 0.17) / pitch + p1) + pitch * 0.18 * Math.sin(t * k2 - (s * 0.25) / pitch + p2);
    let out = '';
    for (let s = -half; s <= half; s += pitch) {
      let t = -half - rnd() * pitch * 3;
      while (t < half) {
        const len = pitch * (3 + rnd() * 7), n = Math.max(6, Math.ceil(len / (pitch * 0.34)));
        const th = pitch * (0.5 + rnd() * 0.22);
        const a = [], b = [];
        for (let i = 0; i <= n; i++) {
          const k = i / n, tt = t + len * k;
          const thick = th * Math.pow(Math.sin(Math.PI * clamp(k * 0.94 + 0.03, 0, 1)), 0.55);
          const off = s + warp(s, tt);
          const px = x + w / 2 + ax[0] * tt + nx[0] * off, py = y + h / 2 + ax[1] * tt + nx[1] * off;
          a.push([px + (nx[0] * thick) / 2, py + (nx[1] * thick) / 2]);
          b.push([px - (nx[0] * thick) / 2, py - (nx[1] * thick) / 2]);
        }
        const ring = [...a, ...b.reverse()];
        if (ring.some(([px, py]) => px > x - u && px < x + w + u && py > y - u && py < y + h + u)) out += smooth(ring);
        t += len + pitch * (0.2 + rnd() * 0.3);
      }
    }
    return fill(out, c);
  }),

  motif('speckle', 'Speckle', 'texture', (rnd, box, u, c) => {
    const { x, y, w, h } = box;
    const base = Math.max(u, Math.sqrt((w * h) / 260));
    let d = '';
    const fleck = (px, py, r) => {
      const n = 5 + Math.floor(rnd() * 5), stretch = 1 + rnd() * 0.8, a = rnd() * 7;
      const pts = turn(px, py, a, Array.from({ length: n }, (_, i) => {
        const t = (i / n) * Math.PI * 2, rr = r * (0.5 + rnd() * 0.85);
        return [Math.cos(t) * rr * stretch, (Math.sin(t) * rr) / Math.sqrt(stretch)];
      }));
      d += rnd() < 0.5 ? smooth(pts) : poly(pts);
    };
    // jittered grids, coarse to fine, keep the density flat
    for (const [step, lo, hi, keep] of [[1.3, 0.14, 0.3, 0.45], [0.62, 0.07, 0.15, 0.7], [0.3, 0.025, 0.075, 0.75]]) {
      grid(box, base * step, rnd, 0.95, (px, py) => { if (rnd() < keep) fleck(px, py, base * (lo + rnd() * (hi - lo))); });
    }
    return fill(d, c);
  }),

  motif('solid', 'Solid', 'rest', () => ''),

  motif('bands', 'Bands', 'rest', (rnd, box, u, c) => {
    const flat = rnd() < 0.75;
    const angle = flat ? (box.w > box.h ? Math.PI / 2 : 0) : Math.PI / 4;
    return turned(box, angle, (b) => {
      const n = 2 + Math.floor(rnd() * 3), step = b.h / (n + 0.5 * rnd() + 0.2);
      let d = '';
      for (let y = b.y + step * (0.15 + rnd() * 0.5); y < b.y + b.h; y += step) d += poly([[b.x, y], [b.x + b.w, y], [b.x + b.w, y + step * 0.5], [b.x, y + step * 0.5]]);
      return fill(d, c);
    });
  }),

  motif('half', 'Half', 'rest', (rnd, { x, y, w, h }, u, c) => {
    const side = Math.floor(rnd() * 4), along = side < 2 ? w : h, across = side < 2 ? h : w;
    const r = Math.min(along * 0.48, across * 0.82), m = along * (0.35 + rnd() * 0.3);
    const [cx, cy, a] = [[x + m, y + h, Math.PI], [x + m, y, 0], [x, y + m, -Math.PI / 2], [x + w, y + m, Math.PI / 2]][side];
    return fill(poly(Array.from({ length: 41 }, (_, i) => [cx + r * Math.cos(a + (Math.PI * i) / 40), cy + r * Math.sin(a + (Math.PI * i) / 40)])), c);
  }),

  motif('wave', 'Wave', 'rest', (rnd, box, u, c) => turned(box, (Math.floor(rnd() * 4) * Math.PI) / 2, (b) => {
    const amp = b.h * (0.15 + rnd() * 0.1), mid = b.y + b.h * (0.45 + rnd() * 0.15), phase = (rnd() < 0.5 ? -1 : 1) * Math.PI / 2, waves = rnd() < 0.6 ? 0.5 : 0.9 + rnd() * 0.3;
    const pts = Array.from({ length: 49 }, (_, i) => [b.x + (b.w * i) / 48, mid + amp * Math.sin(phase + (i / 48) * Math.PI * 2 * waves)]);
    return fill(poly([...pts, [b.x + b.w, b.y + b.h], [b.x, b.y + b.h]]), c);
  })),

  motif('bigdot', 'Big dot', 'rest', (rnd, { x, y, w, h }, u, c) => {
    const r = Math.min(w, h) * (0.34 + rnd() * 0.16);
    const cx = x + (rnd() < 0.5 ? r * (0.5 + rnd() * 0.7) : w - r * (0.5 + rnd() * 0.7));
    const cy = y + (rnd() < 0.5 ? r * (0.5 + rnd() * 0.7) : h - r * (0.5 + rnd() * 0.7));
    return fill(circle(cx, cy, r), c);
  }),

  motif('arch', 'Arch', 'rest', (rnd, { x, y, w, h }, u, c) => {
    const r = Math.min(w * 0.32, h * 0.42), cx = x + w * (0.35 + rnd() * 0.3), top = y + h * (0.14 + rnd() * 0.14) + r;
    const arc = (rr) => `M${n1(cx - rr)} ${n1(y + h + u)}V${n1(top)}A${n1(rr)} ${n1(rr)} 0 0 1 ${n1(cx + rr)} ${n1(top)}V${n1(y + h + u)}`;
    return rnd() < 0.5 ? fill(arc(r) + 'Z', c) : line(arc(r) + arc(r * 0.45), c, r * 0.26);
  }),
];
const BY_ID = Object.fromEntries(MOTIFS.map((m) => [m.id, m]));
export const isRest = (id) => BY_ID[id]?.kind === 'rest';

/* ---------- geometry of the cuts ---------- */

export function area(p) {
  let a = 0;
  for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; a += x1 * y2 - x2 * y1; }
  return a / 2;
}
const perimeter = (p) => p.reduce((s, v, i) => s + Math.hypot(p[(i + 1) % p.length][0] - v[0], p[(i + 1) % p.length][1] - v[1]), 0);
/** Width of the narrow way across, roughly. */
const thickness = (p) => (2 * Math.abs(area(p))) / perimeter(p);
export function boxOf(p) {
  const xs = p.map((v) => v[0]), ys = p.map((v) => v[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}
export function inside(p, x, y) {
  let hit = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
const dedupe = (p) => p.filter((v, i) => { const q = p[(i + 1) % p.length]; return Math.hypot(v[0] - q[0], v[1] - q[1]) > 1e-6; });

function cross(a, b, c, d) {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1];
  const den = rx * sy - ry * sx;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den;
  const s = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den;
  return t >= 0 && t < 1 && s >= 0 && s < 1 ? { t, s, p: [a[0] + rx * t, a[1] + ry * t] } : null;
}

/** Split a simple polygon with a polyline that crosses its boundary exactly twice. */
export function splitPoly(p, cut) {
  const hits = [];
  for (let j = 0; j + 1 < cut.length; j++) for (let i = 0; i < p.length; i++) {
    const h = cross(p[i], p[(i + 1) % p.length], cut[j], cut[j + 1]);
    if (h) hits.push({ i, j, t: h.t, at: j + h.s, p: h.p });
  }
  if (hits.length !== 2) return null;
  const [a, b] = hits.sort((m, n) => m.at - n.at);
  const inner = cut.slice(a.j + 1, b.j + 1);
  if (inner.some(([x, y]) => !inside(p, x, y))) return null;
  const n = p.length;
  const walk = (from, to) => {
    let count = (to.i - from.i + n) % n;
    if (count === 0 && to.t < from.t) count = n;
    return Array.from({ length: count }, (_, k) => p[(from.i + 1 + k) % n]);
  };
  return [
    dedupe([a.p, ...walk(a, b), b.p, ...[...inner].reverse()]),
    dedupe([b.p, ...walk(b, a), a.p, ...inner]),
  ];
}

/** The polyline for a cut across `p`: centred at (cx, cy), running at `angle`. */
function cutLine(p, cx, cy, angle, kind, rnd) {
  const dx = Math.cos(angle), dy = Math.sin(angle), nx = -dy, ny = dx;
  const bb = boxOf(p), far = Math.hypot(bb.w, bb.h) * 2;
  // where does the straight line leave the shape?
  const ts = [];
  for (let i = 0; i < p.length; i++) {
    const h = cross(p[i], p[(i + 1) % p.length], [cx - dx * far, cy - dy * far], [cx + dx * far, cy + dy * far]);
    if (h) ts.push((h.p[0] - cx) * dx + (h.p[1] - cy) * dy);
  }
  if (ts.length !== 2) return null;
  const t0 = Math.min(...ts), len = Math.max(...ts) - t0;
  const at = (t, off = 0) => [cx + dx * t + nx * off, cy + dy * t + ny * off];
  const start = at(t0 - len * 0.2), end = at(t0 + len * 1.2);
  if (kind === 'straight') return [start, end];
  const amp = Math.min(len * 0.12, thickness(p) * 0.22) * (rnd() < 0.5 ? 1 : -1);
  if (kind === 'chevron') return [start, at(t0 + len * (0.35 + rnd() * 0.3), amp * 1.7), end];
  if (kind === 'zigzag') {
    const teeth = 3 + Math.floor(rnd() * 3);
    return [start, ...Array.from({ length: teeth }, (_, i) => at(t0 + (len * (i + 0.5)) / teeth, i % 2 ? amp : -amp)), end];
  }
  const waves = 1 + rnd() * 0.6, phase = rnd() * 7;
  return [start, ...Array.from({ length: 72 }, (_, i) => at(t0 + (len * (i + 0.5)) / 72.5, amp * Math.sin(phase + (i / 71) * Math.PI * 2 * waves))), end];
}

/** Cut a rectangle into `count` pieces that tile it exactly. */
export function cutRect(rect, count, rnd, { surprises = 1, slant = 0.16 } = {}) {
  const [x0, y0, w, h] = rect;
  let pieces = [[[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]]];
  const each = (w * h) / count;
  const minThick = Math.sqrt(each) * 0.34;
  let wild = 0, failures = 0;
  while (pieces.length < count && failures < 80) {
    // split one of the biggest pieces
    const order = pieces.map((p, i) => [Math.abs(area(p)) * (0.6 + rnd() * 0.8), i]).sort((a, b) => b[0] - a[0]);
    const index = order[Math.min(order.length - 1, Math.floor(failures / 10))][1];
    const p = pieces[index], bb = boxOf(p);
    const upright = bb.w > bb.h * (0.75 + rnd() * 0.5);
    const surprise = wild < surprises && pieces.length >= Math.min(1, count - 2) && Math.abs(area(p)) > each * 1.4 && rnd() < 0.7;
    const kind = surprise ? pick(rnd, ['zigzag', 'chevron', 'wave']) : 'straight';
    let angle = upright ? Math.PI / 2 : 0;
    if (!surprise && rnd() < slant) angle += (rnd() < 0.5 ? -1 : 1) * (0.16 + rnd() * 0.22);
    const f = 0.3 + rnd() * 0.4;
    const cut = cutLine(p, bb.x + bb.w * (upright ? f : 0.5), bb.y + bb.h * (upright ? 0.5 : f), angle, kind, rnd);
    const two = cut && splitPoly(p, cut);
    if (!two || two.some((q) => q.length < 3 || thickness(q) < minThick || Math.abs(area(q)) < each * 0.28)) { failures++; continue; }
    pieces.splice(index, 1, ...two);
    if (surprise) wild++;
    failures = 0;
  }
  return pieces;
}

/** Move every edge of a polygon inwards by d. */
export function inset(p, d) {
  if (d <= 0) return p;
  const ccw = area(p) > 0 ? p : [...p].reverse();
  let edges = ccw.map((a, i) => {
    const b = ccw[(i + 1) % ccw.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return { a, ux: (b[0] - a[0]) / l, uy: (b[1] - a[1]) / l };
  });
  for (let guard = 0; guard < 400 && edges.length >= 3; guard++) {
    const n = edges.length;
    const verts = edges.map((e, i) => {
      const f = edges[(i + n - 1) % n];
      const dot = -f.uy * -e.uy + f.ux * e.ux;
      // shared vertex pushed along the two inward normals
      const den = f.ux * e.uy - f.uy * e.ux;
      if (Math.abs(den) < 1e-6 || dot < -0.99) return [e.a[0] - e.uy * d, e.a[1] + e.ux * d];
      const p1 = [f.a[0] - f.uy * d, f.a[1] + f.ux * d], p2 = [e.a[0] - e.uy * d, e.a[1] + e.ux * d];
      const t = ((p2[0] - p1[0]) * e.uy - (p2[1] - p1[1]) * e.ux) / den;
      return [p1[0] + f.ux * t, p1[1] + f.uy * t];
    });
    // drop any edge that has turned inside out, then try again
    let worst = -1, by = 1e-6;
    for (let i = 0; i < n; i++) {
      const a = verts[i], b = verts[(i + 1) % n];
      const len = (b[0] - a[0]) * edges[i].ux + (b[1] - a[1]) * edges[i].uy;
      if (-len > by) { by = -len; worst = i; }
    }
    if (worst < 0) return dedupe(verts);
    edges.splice(worst, 1);
  }
  return [];
}

/** Which pieces share a stretch of edge longer than `min`. */
export function adjacency(pieces, min = 1) {
  const adj = pieces.map(() => new Set());
  const edges = pieces.map((p) => p.map((a, i) => [a, p[(i + 1) % p.length]]));
  // a wavy boundary is many short segments, so add up the shared stretches
  const shares = (A, B) => {
    let total = 0;
    for (const [a, b] of A) {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
      for (const [c, d] of B) {
        if (Math.abs((c[0] - a[0]) * uy - (c[1] - a[1]) * ux) > 1e-4 || Math.abs((d[0] - a[0]) * uy - (d[1] - a[1]) * ux) > 1e-4) continue;
        const t1 = (c[0] - a[0]) * ux + (c[1] - a[1]) * uy, t2 = (d[0] - a[0]) * ux + (d[1] - a[1]) * uy;
        total += Math.max(0, Math.min(l, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2)));
      }
    }
    return total > min;
  };
  for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) {
    if (shares(edges[i], edges[j])) { adj[i].add(j); adj[j].add(i); }
  }
  return adj;
}

/* ---------- the rules ---------- */

const LEVELS = [0.72, 1.45, 3];
const BUSY_AT = [
  ['dots', 'maze', 'crosses', 'tallies', 'speckle', 'net', 'macaroni', 'sticks', 'elbows', 'triangles'],
  ['macaroni', 'tallies', 'crosses', 'elbows', 'pebbles', 'fingerprint', 'maze', 'steps', 'zigzag', 'sticks', 'arrows', 'zebra', 'dots', 'net', 'triangles', 'speckle'],
  ['beans', 'zebra', 'elbows', 'zigzag', 'macaroni', 'pebbles', 'arrows', 'steps', 'dots', 'crosses', 'fingerprint'],
];
const RESTS = ['solid', 'bands', 'half', 'wave', 'bigdot', 'arch', 'half', 'wave', 'bands'];

/** Choose motif, size and colours for zones joined as `adj`. */
export function assign(adj, areas, rnd, { mood = 'everything', hero, gutterColor } = {}) {
  const n = adj.length;
  const zones = Array.from({ length: n }, () => ({ rest: false }));

  // rule 3: enough quiet, placed where it breaks up busy trios
  const triangles = [];
  for (let a = 0; a < n; a++) for (const b of adj[a]) for (const c of adj[b]) if (a < b && b < c && adj[a].has(c)) triangles.push([a, b, c]);
  const max = Math.floor(n * 0.5);
  let target = n === 1 ? (rnd() < 0.2 ? 1 : 0) : Math.max(1, Math.round(n * 0.4));
  if (n >= 8) target = clamp(target, Math.ceil(n * 0.3), max);
  const open3 = () => triangles.filter((t) => t.every((i) => !zones[i].rest));
  let rests = 0;
  while (rests < target || (rests < max && open3().length)) {
    const left = open3();
    let best = -1, score = -Infinity;
    for (let i = 0; i < n; i++) {
      if (zones[i].rest) continue;
      const s = left.filter((t) => t.includes(i)).length * 10 - [...adj[i]].filter((j) => zones[j].rest).length * 4 + rnd() * 5;
      if (s > score) { score = s; best = i; }
    }
    zones[best].rest = true;
    rests++;
  }

  // rule 4: neighbours jump in size; the big ones like the big motifs
  const bySize = areas.map((_, i) => i).sort((a, b) => areas[b] - areas[a]);
  const used = {};
  for (const [rank, i] of bySize.entries()) {
    const near = [...adj[i]].map((j) => zones[j]);
    const z = zones[i];
    if (z.rest) {
      const taken = near.map((q) => q.motif);
      const options = RESTS.filter((m) => !taken.includes(m));
      z.motif = pick(rnd, options.length ? options : RESTS);
      z.scale = 1.3;
    } else {
      const want = rank < n * 0.3 ? [2, 1, 0] : rank < n * 0.65 ? [1, 0, 2] : [0, 1, 2];
      if (rnd() < 0.45) want.reverse();
      const clashes = (lv) => near.filter((q) => !q.rest && q.level === lv).length;
      z.level = [...want].sort((a, b) => clashes(a) - clashes(b))[0];
      z.scale = LEVELS[z.level];
      const taken = near.map((q) => q.motif);
      const options = BUSY_AT[z.level].filter((m) => !taken.includes(m));
      const least = Math.min(...options.map((m) => used[m] || 0));
      z.motif = pick(rnd, options.filter((m) => (used[m] || 0) === least));
    }
    used[z.motif] = (used[z.motif] || 0) + 1;
  }

  // rules 1, 9, 10: two colours each, neighbours never share a ground
  const { list, hero: team } = paletteFor(mood, hero, rnd);
  const usable = list.filter((p) => p.bg !== gutterColor);
  const order = areas.map((_, i) => i).sort((a, b) => adj[b].size - adj[a].size);
  let best = null;
  for (let attempt = 0; attempt < 40 && (!best || best.bad); attempt++) {
    const chosen = [], grounds = {}, shapes = {};
    let bad = 0;
    const punctAt = team ? -1 : pick(rnd, areas.map((_, i) => i).filter((i) => zones[i].motif !== 'solid').concat(0));
    for (const i of order) {
      const taken = new Set([...adj[i]].map((j) => chosen[j]?.bg).filter(Boolean));
      let kind = null;
      if (i === punctAt) kind = 'punct';
      else {
        const count = (k) => chosen.filter((p) => p?.kind === k).length;
        kind = count('clash') + rnd() - 0.5 <= count('tonal') ? 'clash' : 'tonal';
      }
      let pool = usable.filter((p) => !taken.has(p.bg) && p.kind === kind);
      if (!pool.length) pool = usable.filter((p) => !taken.has(p.bg) && p.kind !== 'punct');
      if (!pool.length) { pool = usable; bad++; }
      const cost = (p) => (grounds[p.bg] || 0) * 3 + (shapes[p.fg] || 0) + (team && !p.heroic ? 2 : 0) + rnd() * 3.5;
      const p = pool.map((q) => [cost(q), q]).sort((a, b) => a[0] - b[0])[0][1];
      chosen[i] = p;
      grounds[p.bg] = (grounds[p.bg] || 0) + 1;
      shapes[p.fg] = (shapes[p.fg] || 0) + 1;
    }
    if (!best || bad < best.bad) best = { chosen, bad };
  }
  return zones.map((z, i) => ({ motif: z.motif, scale: z.scale, bg: best.chosen[i].bg, fg: best.chosen[i].fg }));
}

/**
 * A whole piece. Returns zones [{poly, motif, bg, fg, scale, unit, seed}].
 * `gutter` is the band width, `edge` the band round the outside (default: the same).
 */
export function compose({ w, h, seed = 1, mood = 'everything', hero, gutter, gutterColor = HEX.white, zones = 12, chaos = 0.5, edge }) {
  const rnd = mulberry32(mix32(seed));
  const short = Math.min(w, h);
  const g = gutter ?? short * 0.028;
  const rim = edge ?? g;
  // cut with each piece still carrying its half of the gutter
  const rect = [rim - g / 2, rim - g / 2, w - 2 * rim + g, h - 2 * rim + g];
  const count = Math.max(1, Math.round(zones));
  const surprises = count < 3 ? 0 : 1 + (rnd() < chaos ? 1 : 0);
  const pieces = cutRect(rect, count, rnd, { surprises, slant: 0.06 + chaos * 0.22 });
  const made = assign(adjacency(pieces, g), pieces.map((p) => Math.abs(area(p))), rnd, { mood, hero, gutterColor });
  const unit = Math.sqrt((w * h) / count) * 0.2;
  return made.map((z, i) => ({ poly: inset(pieces[i], g / 2), ...z, unit, seed: mix32(seed * 101 + i) }));
}

/** SVG elements for one zone, clipped to it. */
export function zoneSVG(z, id) {
  const bb = boxOf(z.poly);
  const m = BY_ID[z.motif] || BY_ID.solid;
  const scale = clamp(Number(z.scale) || 1, 0.4, 3.2);
  // never so big the zone shows one element, never so small the count runs away
  const unit = Math.max(Math.min(z.unit * scale, thickness(z.poly) * 0.95), Math.sqrt((bb.w * bb.h) / 420));
  const shapes = m.draw(mulberry32(z.seed ^ hash(z.motif)), bb, unit, z.fg);
  const d = poly(z.poly);
  if (!shapes) return fill(d, z.bg);
  return `${fill(d, z.bg)}<clipPath id="${id}"><path d="${d}"/></clipPath><g clip-path="url(#${id})">${shapes}</g>`;
}

/** A complete <svg>. gutterColor null leaves the bands unpainted. opts.units adds a unit suffix to width/height. */
export function renderZones({ w, h, zones, gutterColor = null }, opts = {}) {
  const uid = (opts.id || 'z') + hash(JSON.stringify([w, h, zones.map((z) => [z.motif, z.bg, z.fg, z.scale, z.seed, z.poly[0]])])).toString(36);
  const under = gutterColor ? `<rect width="${n1(w)}" height="${n1(h)}" fill="${gutterColor}"/>` : '';
  const u = opts.units || '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n1(w)}${u}" height="${n1(h)}${u}" viewBox="0 0 ${n1(w)} ${n1(h)}" overflow="hidden">${under}${zones.filter((z) => z.poly.length > 2).map((z, i) => zoneSVG(z, `${uid}-${i}`)).join('')}</svg>`;
}

/* ---------- box faces ---------- */

export const LAYOUTS = [
  { id: 'one', name: 'One', count: 1 }, { id: 'two', name: 'Two', count: 2 }, { id: 'slant', name: 'Slant', count: 2 },
  { id: 'zigzag', name: 'Zigzag', count: 2 }, { id: 'thirds', name: 'Thirds', count: 3 }, { id: 'patchwork', name: 'Patchwork', count: 4 },
];
export const FACE_IDS = ['front', 'back', 'left', 'right', 'lid'];

/** The uncut areas of a layout, tiling a w × h face. */
export function layoutPieces(w, h, layout, seed) {
  const rnd = mulberry32(mix32(seed));
  const whole = [[0, 0], [w, 0], [w, h], [0, h]];
  const wide = w >= h;
  // cut across the long way at fraction f
  const across = (p, f, kind = 'straight', lean = 0, upright = wide) => {
    const bb = boxOf(p);
    const cut = cutLine(p, bb.x + bb.w * (upright ? f : 0.5), bb.y + bb.h * (upright ? 0.5 : f), (upright ? Math.PI / 2 : 0) + lean, kind, rnd);
    return (cut && splitPoly(p, cut)) || [p];
  };
  const order = (list) => list.sort((a, b) => (wide ? boxOf(a).x - boxOf(b).x || boxOf(a).y - boxOf(b).y : boxOf(a).y - boxOf(b).y || boxOf(a).x - boxOf(b).x));
  const f = 0.36 + rnd() * 0.28, sign = rnd() < 0.5 ? -1 : 1;
  if (layout === 'two') return order(across(whole, f));
  if (layout === 'slant') return order(across(whole, f, 'straight', sign * (0.26 + rnd() * 0.2)));
  if (layout === 'zigzag') return order(across(whole, f, rnd() < 0.7 ? 'zigzag' : 'wave'));
  if (layout === 'thirds') {
    const [a, b] = order(across(whole, 0.3 + rnd() * 0.08));
    return [a, ...order(across(b, 0.45 + rnd() * 0.15, 'straight', sign * 0.14 * (rnd() < 0.5 ? 1 : 0)))];
  }
  if (layout === 'patchwork') {
    const [a, b] = order(across(whole, 0.4 + rnd() * 0.2));
    return [...order(across(a, 0.3 + rnd() * 0.2, 'straight', 0, !wide)), ...order(across(b, 0.55 + rnd() * 0.15, 'straight', 0, !wide))];
  }
  return [whole];
}

export const boxGutter = (w, h) => clamp(Math.min(w, h) * 0.032, 4, 9);

/** A face's zones with their painted outlines. */
export function faceZones({ w, h, layout, seed, zones }) {
  const g = boxGutter(w, h);
  const unit = clamp(Math.min(w, h) * 0.16, 14, 34);
  return layoutPieces(w, h, layout, seed).map((p, i) => {
    // no band on the outside: the panel's own margin is the band there
    const onEdge = ([x, y]) => [x < 1e-4 ? -g / 2 : x > w - 1e-4 ? w + g / 2 : x, y < 1e-4 ? -g / 2 : y > h - 1e-4 ? h + g / 2 : y];
    return { poly: inset(p.map(onEdge), g / 2), ...zones[i % zones.length], unit, seed: mix32(seed * 31 + i) };
  });
}

/** One painted face as an <svg> string, in millimetres. Bands are left bare. */
export function renderFace(face, opts = {}) {
  return renderZones({ w: face.w, h: face.h, zones: faceZones(face) }, { id: opts.id || 'f', units: opts.units === false ? '' : 'mm' });
}

const WRAP = ['front', 'right', 'back', 'left'];
/** A whole box composed at once, with faces that meet at an edge counted as neighbours. */
export function shuffle(seed, { mood = 'everything', hero, base = HEX.white, sizes } = {}) {
  const rnd = mulberry32(mix32(seed));
  const size = sizes || { front: [232, 122], back: [232, 122], left: [150, 118], right: [150, 118], lid: [270, 190] };
  const quiet = new Set([pick(rnd, WRAP)]);
  const faces = {}, all = [], areas = [];
  for (const id of FACE_IDS) {
    const [w, h] = size[id] || size.front;
    const layout = quiet.has(id) ? pick(rnd, ['one', 'two']) : pick(rnd, ['two', 'slant', 'zigzag', 'thirds', 'thirds', 'patchwork']);
    const faceSeed = 1 + Math.floor(rnd() * 1e8);
    const pieces = layoutPieces(w, h, layout, faceSeed);
    faces[id] = { layout, seed: faceSeed, zones: [], from: all.length, n: pieces.length };
    for (const p of pieces) {
      const bb = boxOf(p);
      const touches = { l: bb.x < 1e-3, r: bb.x + bb.w > w - 1e-3, t: bb.y < 1e-3, b: bb.y + bb.h > h - 1e-3 };
      all.push({ id, p, touches });
      areas.push(Math.abs(area(p)));
    }
  }
  const adj = all.map(() => new Set());
  for (const id of FACE_IDS) {
    const { from, n } = faces[id];
    adjacency(all.slice(from, from + n).map((z) => z.p)).forEach((set, i) => set.forEach((j) => adj[from + i].add(from + j)));
  }
  const join = (a, sideA, b, sideB) => all.forEach((x, i) => {
    if (x.id !== a || !x.touches[sideA]) return;
    all.forEach((y, j) => { if (y.id === b && y.touches[sideB]) { adj[i].add(j); adj[j].add(i); } });
  });
  WRAP.forEach((id, i) => join(id, 'r', WRAP[(i + 1) % 4], 'l'));
  [['front', 'b'], ['right', 'r'], ['back', 't'], ['left', 'l']].forEach(([id, side]) => join('lid', side, id, 't'));
  const made = assign(adj, areas, rnd, { mood, hero, gutterColor: base });
  for (const id of FACE_IDS) {
    const { from, n, layout, seed: s } = faces[id];
    faces[id] = { layout, seed: s, zones: made.slice(from, from + n) };
  }
  return faces;
}
