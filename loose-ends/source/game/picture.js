// compose() -> SVG -> small canvas -> a clean grid of stitches in exact paints.
// The colour helpers at the top are pure, so Node can test them.
import { compose, zoneSVG, mulberry32, boxOf, area, HEX, PAINTS } from '../js/patterns.js';

const lab = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
export const deltaE = (a, b) => Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));

const TEAMS = [
  'hotpink blush navy white yellow grass blue', 'blue sky navy white coral butter teal', 'orange butter navy white teal hotpink sky',
  'red blush navy white mint yellow blue', 'grass butter black white hotpink sky orange', 'purple lilac yellow white orange mint coral',
  'teal seafoam navy coral yellow blush red', 'yellow navy white hotpink blue coral mint',
];
export const POOL = 'yellow coral blue mint grass sky orange hotpink purple red teal butter blush lilac black seafoam navy white'.split(' ');
export const APART = 21; // never under 20, so bobbins can be told apart

/** `count` paints, any two at least APART, led by a team chosen from the seed. */
export function pickPalette(count, seed) {
  const rnd = mulberry32(seed * 131 + 7);
  const team = TEAMS[seed % TEAMS.length].split(' ');
  const pick = (order) => {
    const out = [];
    for (const id of order) {
      if (out.length >= count) break;
      if (!out.includes(id) && out.every((o) => deltaE(HEX[o], HEX[id]) >= APART)) out.push(id);
    }
    return out;
  };
  let out = [];
  for (let t = 0; t < 40 && out.length < count; t++) {
    const rest = POOL.map((id) => [rnd(), id]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    out = pick([...team.slice(0, Math.max(0, 5 - (t >> 2))), ...rest]);
  }
  return out.map((id) => PAINTS.find((p) => p.id === id));
}

/* ---------- the composition ---------- */

/*
 * Two kinds of motif. STITCHED ones are laid straight on the stitch grid, so two-stitch features come
 * out crisp. DRAWN ones are the Loudbox vector motifs, shrunk until a stroke is two or three stitches.
 * Nothing runs in vertical stripes: what matters in play is how often a colour changes going up.
 */
const U = 10; // drawing units in one stitch
const mod = (a, m) => ((a % m) + m) % m;
const zig = (x, a) => Math.abs(mod(x, 2 * a) - a);

// name: [is the foreground at stitch (x, y)?, roughly how often neighbours differ]
export const STITCHED = {
  rows3: [(x, y) => mod(y, 6) < 3, 0.17],
  swell: [(x, y) => mod(y + Math.round(1.5 * Math.sin((x * Math.PI) / 5)), 6) < 3, 0.22],
  rows2: [(x, y) => mod(y, 4) < 2, 0.25],
  polka3: [(x, y) => { const r = Math.floor(y / 4); return mod(y, 4) < 3 && mod(x + 3 * (r & 1), 6) < 3; }, 0.26],
  steep3: [(x, y) => mod(x + y, 6) < 3, 0.33],
  chevron3: [(x, y) => mod(y + zig(x, 4), 6) < 3, 0.34],
  polka2: [(x, y) => { const r = Math.floor(y / 3); return mod(y, 3) < 2 && mod(x + 2 * (r & 1), 4) < 2; }, 0.38],
  plus: [(x, y) => { const r = Math.floor(y / 4), u = mod(x + 2 * (r & 1), 5), v = mod(y, 4); return v < 3 && u < 3 && (u === 1 || v === 1); }, 0.38],
  chevron2: [(x, y) => mod(y + zig(x, 3), 4) < 2, 0.46],
  slant2: [(x, y) => mod(x - y, 4) < 2, 0.48],
  checks2: [(x, y) => (Math.floor(x / 2) + Math.floor(y / 2)) % 2 === 0, 0.49],
};
// the share of its unit that one stroke takes up, and how often neighbours then differ
const DRAWN = {
  zigzag: [0.23, 0.3], crosses: [0.17, 0.27], triangles: [0.17, 0.26], maze: [0.2, 0.3], steps: [0.24, 0.3],
  macaroni: [0.25, 0.28], elbows: [0.23, 0.27], zebra: [0.45, 0.24],
};
/** How busy a piece is (share of neighbouring stitches that differ), and what it is made from. */
export const DENSITY = {
  bold: { edges: 0.24, inner: 0.2, plain: 0.05, zones: [14, 16], stroke: [2.8, 3.2], quiet: 2 },
  mixed: { edges: 0.29, inner: 0.28, plain: 0.025, zones: [17, 20], stroke: [2.3, 2.9], quiet: 1 },
  fine: { edges: 0.35, inner: 0.39, plain: 0.01, zones: [22, 26], stroke: [2, 2.3], quiet: 1 },
};
const int = (rnd, a, b) => a + Math.floor(rnd() * (b - a + 1));
const n1 = (v) => Math.round(v * 10) / 10;

/** One candidate piece: the engine's cuts, repainted in the level's paints, at knitting scale. */
export function design(gw, gh, palette, seed, density = 'mixed') {
  const rnd = mulberry32(seed * 977 + 13);
  const tier = DENSITY[density];
  const w = gw * U, h = gh * U;
  const hex = palette.map((p) => p.hex);
  const lines = [HEX.navy, HEX.black, HEX.white].filter((c) => hex.includes(c));
  const gutterColor = lines.length ? lines[Math.floor(rnd() * lines.length)] : hex[hex.length - 1];
  const count = int(rnd, ...tier.zones);
  // no band round the edge: the zones run off all four sides
  const zones = compose({ w, h, seed: seed * 53 + 1, zones: count, gutter: 13, gutterColor: HEX.white, edge: 0, chaos: 0.7 });

  const boxes = zones.map((z) => boxOf(z.poly));
  const share = zones.map((z) => Math.abs(area(z.poly)) / (w * h));
  const near = (a, b) => a.x < b.x + b.w + 30 && b.x < a.x + a.w + 30 && a.y < b.y + b.h + 30 && b.y < a.y + a.h + 30;
  const used = new Map(hex.map((c) => [c, c === gutterColor ? 2 : 0]));
  const order = zones.map((_, i) => i).sort((a, b) => share[b] - share[a]);
  // one or two small quiet zones, and one big shape for the jump in scale
  const quiet = new Set(order.filter((i) => share[i] <= (density === 'fine' ? 0.03 : 0.045)).map((i) => [rnd(), i]).sort((a, b) => a[0] - b[0]).slice(0, int(rnd, 1, tier.quiet)).map((x) => x[1]));
  const big = order[int(rnd, 0, 1)];
  const times = new Map();
  const names = [...Object.keys(STITCHED), ...Object.keys(DRAWN)];
  const out = new Array(zones.length);
  for (const i of order) {
    const z = zones[i];
    const taken = new Set(order.map((j) => (out[j] && near(boxes[i], boxes[j]) ? out[j].bg : null)));
    const cheapest = (list) => list.map((c) => [used.get(c) + rnd() * 0.06, c]).sort((a, b) => a[0] - b[0])[0]?.[1];
    const inner = hex.filter((c) => c !== gutterColor);
    const bg = cheapest(inner.filter((c) => !taken.has(c))) || cheapest(inner);
    used.set(bg, used.get(bg) + share[i] * 0.6);
    const fg = cheapest(inner.filter((c) => c !== bg && deltaE(c, bg) >= 42)) || cheapest(inner.filter((c) => c !== bg && deltaE(c, bg) >= 30)) || cheapest(inner.filter((c) => c !== bg));
    used.set(fg, used.get(fg) + share[i] * (quiet.has(i) ? 0 : 0.4));
    let motif = 'solid';
    if (i === big) motif = 'disc';
    else if (!quiet.has(i)) {
      // the motif whose busyness is nearest what this density asks, without repeating itself
      const want = tier.inner + (rnd() - 0.5) * 0.18;
      const cost = (m) => Math.abs((STITCHED[m]?.[1] ?? DRAWN[m][1]) - want) + (times.get(m) || 0) * 0.09 + rnd() * 0.07;
      motif = names.map((m) => [cost(m), m]).sort((a, b) => a[0] - b[0])[0][1];
      times.set(motif, (times.get(motif) || 0) + 1);
    }
    const stroke = tier.stroke[0] + rnd() * (tier.stroke[1] - tier.stroke[0]);
    out[i] = { poly: z.poly, motif, bg, fg, scale: 1, unit: DRAWN[motif] ? (stroke * U) / DRAWN[motif][0] : 130, seed: z.seed, fine: density !== 'bold' };
  }
  return { w, h, zones: out, gutterColor };
}

/** Rectangles for every foreground stitch over a box, run by run. */
function stitches(box, on, seed) {
  const dx = seed % 12, dy = (seed >>> 4) % 12;
  let d = '';
  for (let y = Math.floor(box.y / U); y * U < box.y + box.h; y++) {
    for (let x = Math.floor(box.x / U), from = null; ; x++) {
      const inside = x * U < box.x + box.w, fg = inside && on(x + dx, y + dy);
      if (fg && from === null) from = x;
      if (!fg && from !== null) { d += `M${from * U} ${y * U}h${(x - from) * U}v${U}h${(from - x) * U}z`; from = null; }
      if (!inside) break;
    }
  }
  return d;
}

function stitchedZone(z, id) {
  const bb = boxOf(z.poly);
  const d = `M${z.poly.map((p) => `${n1(p[0])} ${n1(p[1])}`).join('L')}Z`;
  const paint = (path) => `<path d="${path}" fill="${z.fg}"/>`;
  const clip = `<clipPath id="${id}"><path d="${d}"/></clipPath>`;
  const base = `<path d="${d}" fill="${z.bg}"/>${clip}`;
  if (z.motif !== 'disc') return `${base}<g clip-path="url(#${id})">${paint(stitches(bb, STITCHED[z.motif][0], z.seed))}</g>`;
  // one huge round shape, told apart by its texture rather than by being flat paint
  const [outside, within] = z.fine ? [STITCHED.rows2, STITCHED.checks2] : [STITCHED.rows3, STITCHED.steep3];
  const r = Math.min(bb.w, bb.h) * 0.46;
  const cx = bb.x + bb.w * (0.35 + (z.seed % 31) / 100), cy = bb.y + bb.h * (0.35 + ((z.seed >>> 7) % 31) / 100);
  const disc = `M${n1(cx - r)} ${n1(cy)}a${n1(r)} ${n1(r)} 0 1 0 ${n1(2 * r)} 0a${n1(r)} ${n1(r)} 0 1 0 ${n1(-2 * r)} 0z`;
  return `${base}<clipPath id="${id}d"><path d="${disc}"/></clipPath><g clip-path="url(#${id})">${paint(stitches(bb, outside[0], z.seed))}`
    + `<g clip-path="url(#${id}d)"><path d="${disc}" fill="${z.bg}"/>${paint(stitches(bb, within[0], z.seed))}</g></g>`
    + `<path d="${disc}" fill="none" stroke="${z.fg}" stroke-width="${U * 1.6}" clip-path="url(#${id})"/>`;
}

export const svgSized = (piece, width, height) => {
  const uid = `p${piece.zones[0]?.seed ?? 0}`;
  const zones = piece.zones.filter((z) => z.poly.length > 2)
    .map((z, i) => (STITCHED[z.motif] || z.motif === 'disc' ? stitchedZone(z, `${uid}-${i}`) : zoneSVG(z, `${uid}-${i}`))).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${piece.w} ${piece.h}" overflow="hidden"><rect width="${piece.w}" height="${piece.h}" fill="${piece.gutterColor}"/>${zones}</svg>`;
};

export async function loadSVG(text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ---------- from pixels to stitches (pure: runs in the worker) ---------- */

export const SAMPLES = 6; // pixels per stitch, each way

/** Majority paint per stitch from the render. */
export function knit(px, gw, gh, hexes) {
  const S = SAMPLES;
  const rgb = hexes.map((h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)));
  const memo = new Map();
  const cells = new Uint8Array(gw * gh), votes = new Int32Array(hexes.length);
  let last = -1, lastPaint = 0;
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      votes.fill(0);
      for (let j = 0; j < S; j++) {
        for (let i = 0; i < S; i++) {
          const v = px[(y * S + j) * gw * S + x * S + i];
          if (v !== last) {
            last = v;
            let p = memo.get(v);
            if (p === undefined) {
              const r = v & 255, g = (v >> 8) & 255, b = (v >> 16) & 255;
              let d = Infinity;
              for (let k = 0; k < rgb.length; k++) {
                const e = (r - rgb[k][0]) ** 2 + (g - rgb[k][1]) ** 2 + (b - rgb[k][2]) ** 2;
                if (e < d) { d = e; p = k; }
              }
              memo.set(v, p);
            }
            lastPaint = p;
          }
          votes[lastPaint]++;
        }
      }
      let best = 0;
      for (let k = 1; k < votes.length; k++) if (votes[k] > votes[best]) best = k;
      cells[y * gw + x] = best;
    }
  }
  return cells;
}

/** Repaint any patch smaller than `min` stitches with what mostly surrounds it. */
export function absorbSpecks(cells, w, h, min = 3) {
  const seen = new Uint8Array(cells.length);
  for (let pass = 0; pass < 6; pass++) {
    seen.fill(0);
    let changed = 0;
    for (let start = 0; start < cells.length; start++) {
      if (seen[start]) continue;
      const colour = cells[start], patch = [start], around = new Map();
      seen[start] = 1;
      for (let k = 0; k < patch.length; k++) {
        const i = patch[k], x = i % w;
        for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
          if (j < 0 || j >= cells.length) continue;
          if (cells[j] !== colour) around.set(cells[j], (around.get(cells[j]) || 0) + 1);
          else if (!seen[j]) { seen[j] = 1; patch.push(j); }
        }
      }
      if (patch.length >= min || !around.size) continue;
      const to = [...around].sort((a, b) => b[1] - a[1])[0][0];
      for (const i of patch) cells[i] = to;
      changed++;
    }
    if (!changed) break;
  }
  return cells;
}

/** Every paint needs at least this share: room for one bobbin and a bit. */
export const floorShare = (cells) => Math.max(0.028, 150 / cells);

/** The numbers a picture is judged by. */
export function measure(cells, w, h) {
  let across = 0, down = 0, plain = 0, windows = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x < w - 1 && cells[y * w + x] !== cells[y * w + x + 1]) across++;
    if (y < h - 1 && cells[y * w + x] !== cells[(y + 1) * w + x]) down++;
  }
  // 7 by 7 windows of a single colour
  const wide = new Uint16Array(w);
  for (let y = 0; y < h; y++) {
    for (let x = 0, run = 0; x < w; x++) {
      const c = cells[y * w + x];
      run = x && c === cells[y * w + x - 1] ? run + 1 : 1;
      const same = run >= 7 && y && c === cells[(y - 1) * w + x];
      wide[x] = run >= 7 ? (same && wide[x] ? wide[x] + 1 : 1) : 0;
      if (x >= 6 && y >= 6) { windows++; if (wide[x] >= 7) plain++; }
    }
  }
  const bottom = new Map();
  for (let x = 0; x < w; x++) { const c = cells[(h - 1) * w + x]; bottom.set(c, (bottom.get(c) || 0) + 1); }
  return {
    across: across / ((w - 1) * h), down: down / (w * (h - 1)), edges: (across / ((w - 1) * h) + down / (w * (h - 1))) / 2,
    plain: plain / windows, bottomColours: bottom.size, bottomMost: Math.max(...bottom.values()) / w,
  };
}

/** Higher is better: as busy as its density asks, little flat paint, balanced, every paint properly present. */
export function scoreGrid(cells, w, h, colours, density = 'mixed') {
  const tier = DENSITY[density], m = measure(cells, w, h);
  const count = new Array(colours).fill(0);
  for (const c of cells) count[c]++;
  const share = count.map((n) => n / cells.length);
  const thin = share.filter((s) => s < floorShare(cells.length)).length;
  const even = -share.reduce((a, s) => a + (s ? s * Math.log(s) : 0), 0) / Math.log(colours);
  return even * 1.5 - Math.abs(m.edges - tier.edges) * 40 - Math.max(0, m.plain - tier.plain * 0.8) * 60 - thin * 3
    - Math.max(0, Math.max(...share) - 0.3) * 4 - Math.max(0, m.across - m.down) * 5;
}

/** One candidate's pixels to a scored, cleaned grid. `fair` is whether it may be used at all. */
export function knitScored(px, gw, gh, hexes, density) {
  const cells = absorbSpecks(knit(px, gw, gh, hexes), gw, gh);
  const count = new Array(hexes.length).fill(0);
  for (const c of cells) count[c]++;
  const tier = DENSITY[density], m = measure(cells, gw, gh);
  const misses = (Math.abs(m.edges - tier.edges) > 0.025) + (m.plain > tier.plain) + (m.bottomColours < 3 || m.bottomMost > 0.58)
    + count.some((n) => n < cells.length * floorShare(cells.length));
  return { cells, score: scoreGrid(cells, gw, gh, hexes.length, density) - misses * 4, fair: !misses };
}

async function pixels(piece, gw, gh) {
  const canvas = document.createElement('canvas');
  canvas.width = gw * SAMPLES;
  canvas.height = gh * SAMPLES;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(await loadSVG(svgSized(piece, canvas.width, canvas.height)), 0, 0, canvas.width, canvas.height);
  return new Uint32Array(ctx.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
}

/** A paint that barely shows is folded into its nearest neighbour rather than left as crumbs. */
export function foldThin(cells, palette) {
  const count = new Array(palette.length).fill(0);
  for (const c of cells) count[c]++;
  const keep = palette.map((_, i) => i).filter((i) => count[i] >= cells.length * floorShare(cells.length));
  const map = palette.map((p, i) => (keep.includes(i) ? keep.indexOf(i)
    : keep.indexOf([...keep].sort((a, b) => deltaE(p.hex, palette[a].hex) - deltaE(p.hex, palette[b].hex))[0])));
  return { cells: cells.map((c) => map[c]), palette: keep.map((i) => palette[i]) };
}

/**
 * The stitch grid for a level: the best of a few seeds. `count` turns pixels into stitches, and can
 * be handed to the worker so the page stays free while the next level is made.
 */
export async function composeGrid({ w, h, colours, seed, density = 'mixed', tries = 4 }, count = knitScored) {
  const palette = pickPalette(colours, seed);
  const hexes = palette.map((p) => p.hex);
  let best = null;
  for (let t = 0; t < tries || (!best.fair && t < tries * 3); t++) {
    const piece = design(w, h, palette, seed * 41 + t, density);
    const made = await count(await pixels(piece, w, h), w, h, hexes, density);
    if (!best || made.score > best.score) best = { ...made, piece };
    // let a frame through between candidates
    await new Promise((r) => setTimeout(r));
  }
  const folded = foldThin(best.cells, palette);
  return { grid: { w, h, cells: folded.cells }, palette: folded.palette, piece: best.piece };
}
