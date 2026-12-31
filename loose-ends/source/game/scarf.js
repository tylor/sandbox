// The scarf: one piece that never ends. Pure: no DOM, no time, no Math.random.
//
// Yarn: an endless stream of full-width rows, 48 to a section, each section a patchwork strip knitted
// from the seed. Column c has given up t[c] stitches, and holds rows t[c] .. landed-1; a column's
// height is landed - t[c]. New rows land in bands, and how many have landed depends only on how many
// stitches have been wound, so only on the moves.
//
// Board: the sections' bobbin boards, one under the other, seven rows in view. When the top row is
// empty it goes, and the next comes up from below.
//
// Fairness: each section's board is laid against the yarn and rack exactly as the stored way through
// the sections before leaves them, and its own stored taps are replayed from there.

import { mulberry32 } from '../js/patterns.js';
import { STITCHED, pickPalette, deltaE, measure } from './picture.js';
import * as E from './engine.js';
import { split, layOut, dress } from './levels.js';

export const W = 64, ROWS = 48, BAND = 4, START = 52, TRAY = 70, COLS = 8, SHOWN = 7;
export const ROW_CM = 1;
export const AIMS = [0.75, 0.65, 0.55, 0.47, 0.4, 0.34, 0.29, 0.25];
const PAINTS = 10;

export const landed = (wound) => START + BAND * Math.floor(wound / (BAND * W));
export const metres = (wound) => ((wound / W) * ROW_CM) / 100;
export const paintsFor = (seed) => pickPalette(PAINTS, seed);

/* ---------- the yarn ---------- */

const mix = (a, b) => (Math.imul(a ^ 0x9e3779b9, 2654435761) ^ Math.imul(b + 1, 40503)) >>> 0;
function shuffled(list, rnd) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}
const light = (hex) => [0.3, 0.59, 0.11].reduce((a, k, i) => a + k * parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16), 0);

/*
 * The motifs, as on the levels, but laid stitch by stitch with whole numbers only, so that every device
 * knits the same scarf. Each says whether stitch (x, y) takes the second paint. None is a plain run,
 * and only the two `bars` are horizontal stripes.
 */
const mod = (a, m) => ((a % m) + m) % m;
const zig = (x, a) => Math.abs(mod(x, 2 * a) - a);
/** A repeatable coin for one small tile of a patch. */
const coin = (x, y, salt) => (mix(mix(salt, x), y) >>> 13) & 1;
const tiled = (size, f) => (x, y, salt) => {
  const tx = Math.floor(x / size), ty = Math.floor(y / size), u = x - tx * size, v = y - ty * size;
  return f(u, v, coin(tx, ty, salt));
};
const WAVE = [0, 1, 1, 2, 1, 1, 0, -1, -1, -2, -1, -1];
const brick = (x, y, h, step) => x + step * (Math.floor(y / h) & 1);

export const MOTIFS = {
  bars3: STITCHED.rows3[0],
  bars2: STITCHED.rows2[0],
  waves: (x, y) => mod(y + WAVE[mod(x, 12)], 6) < 3,
  zigzag: STITCHED.chevron3[0],
  zigzag2: STITCHED.chevron2[0],
  peaks: (x, y) => mod(y + zig(x, 5), 8) < 4,
  blocks: (x, y) => mod(Math.floor(x / 4) + Math.floor(y / 4), 2) === 0,
  spots: (x, y) => { const u = mod(brick(x, y, 6, 4), 8), v = mod(y, 6); return u < 4 && v < 4 && !((u === 0 || u === 3) && (v === 0 || v === 3)); },
  checks: STITCHED.checks2[0],
  checks3: (x, y) => mod(Math.floor(x / 3) + Math.floor(y / 3), 2) === 0,
  dots: STITCHED.polka2[0],
  dots3: STITCHED.polka3[0],
  crosses: STITCHED.plus[0],
  kisses: (x, y) => { const u = mod(brick(x, y, 6, 3), 6), v = mod(y, 6); return u < 5 && v < 5 && (Math.abs(u - v) <= 0 || u + v === 4 || Math.abs(u - v) === 1 && u + v > 2 && u + v < 6); },
  maze: tiled(4, (u, v, c) => (c ? u < 2 : v < 2)),
  macaroni: tiled(6, (u, v, c) => {
    const a = c ? 5 - u : u;
    const near = (p, q) => { const d = (2 * p + 1) ** 2 + (2 * q + 1) ** 2; return d >= 16 && d < 64; };
    return near(a, v) || near(5 - a, 5 - v);
  }),
  corridors: tiled(6, (u, v, c) => (c ? u < 3 : v < 3)),
  hoops: tiled(8, (u, v, c) => {
    const a = c ? 7 - u : u;
    const near = (p, q) => { const d = (2 * p + 1) ** 2 + (2 * q + 1) ** 2; return d >= 36 && d < 121; };
    return near(a, v) || near(7 - a, 7 - v);
  }),
  elbows: tiled(5, (u, v, c) => (c ? u < 2 || v > 2 : u > 2 || v < 2) && !(u > 2 && v > 2)),
  triangles: (x, y) => { const u = mod(brick(x, y, 4, 4), 8), v = mod(y, 4); return Math.abs(2 * u - 7) <= 2 * v + 1; },
  steps: (x, y) => mod(y - 2 * Math.floor(x / 3), 5) < 2,
  slant: STITCHED.slant2[0],
  steep: STITCHED.steep3[0],
  zebra: (x, y) => mod(x + y + WAVE[mod(y, 12)] + 2 * WAVE[mod(Math.floor(x / 2), 12)], 7) < 3,
};
const BARS = new Set(['bars2', 'bars3']);

/** How often neighbouring stitches differ inside each motif, counted rather than guessed. */
const BUSY = Object.fromEntries(Object.entries(MOTIFS).map(([name, on]) => {
  let n = 0;
  for (let y = 0; y < 60; y++) for (let x = 0; x < 60; x++) n += (on(x, y, 5) !== on(x + 1, y, 5)) + (on(x, y, 5) !== on(x, y + 1, 5));
  return [name, n / 7200];
}));

/** Cut the strip into `count` zones: the biggest is split, again and again, by a slanting line. */
function cut(count, rnd) {
  const all = [];
  for (let y = 2; y < ROWS; y++) for (let x = 0; x < W; x++) all.push(y * W + x);
  const zones = [all];
  for (let tries = 0; zones.length < count && tries < 200; tries++) {
    // mostly the biggest; now and then another, so sizes vary
    zones.sort((a, b) => b.length - a.length);
    const at = tries % 4 === 3 ? Math.floor(rnd() * zones.length) : 0;
    const zone = zones[at];
    if (zone.length < 170) continue;
    let sx = 0, sy = 0, left = W, right = 0, low = ROWS, high = 0;
    for (const i of zone) {
      const x = i % W, y = (i / W) | 0;
      sx += x; sy += y;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < low) low = y;
      if (y > high) high = y;
    }
    // across the longer way; the first cuts are upright, so no line runs the whole width
    const upright = zones.length < 3 || right - left > (high - low) * 1.15;
    const lean = Math.floor(rnd() * 13) - 6, shift = Math.floor(rnd() * 7) - 3;
    const cx = Math.round(sx / zone.length) + shift, cy = Math.round(sy / zone.length) + shift;
    const sides = [[], []];
    for (const i of zone) {
      const x = i % W, y = (i / W) | 0;
      sides[(upright ? 12 * (x - cx) + lean * (y - cy) : 12 * (y - cy) + lean * (x - cx)) < 0 ? 0 : 1].push(i);
    }
    if (sides[0].length < 70 || sides[1].length < 70) continue;
    zones.splice(at, 1, ...sides);
  }
  return zones;
}

/** How much each section asks of its picture: mean share of neighbouring stitches that differ. */
export const busyFor = (k) => 0.27 + 0.055 * Math.min(1, k / 5);

/** One section's strip, row 0 landing first: a woven stripe, then 10 to 16 zones. */
export function design(seed, k, palette = paintsFor(seed)) {
  const rnd = mulberry32(mix(seed, k * 31 + 7));
  const paints = shuffled([...palette.keys()], rnd).slice(0, Math.min(PAINTS, 6 + Math.floor(k / 2)));
  // the pair for the gutter and stripe: something dark or pale, and whatever stands furthest from it
  const ends = paints.slice().sort((a, b) => light(palette[a].hex) - light(palette[b].hex));
  const gutter = rnd() < 0.7 ? ends[0] : ends[ends.length - 1];
  const other = paints.filter((p) => p !== gutter).sort((a, b) => Math.abs(light(palette[b].hex) - light(palette[gutter].hex)) - Math.abs(light(palette[a].hex) - light(palette[gutter].hex)))[0];
  const fills = paints.filter((p) => p !== gutter);

  const zones = cut(Math.min(16, 11 + Math.floor(rnd() * 3) + Math.floor(k / 2)), rnd);
  const zoneOf = new Int8Array(W * ROWS).fill(-1);
  zones.forEach((z, i) => z.forEach((p) => (zoneOf[p] = i)));

  // paints: the least used so far, never a neighbour's ground if it can be helped, and two that read apart
  const used = new Map(fills.map((p) => [p, 0]));
  const beside = zones.map(() => new Set());
  zoneOf.forEach((z, p) => {
    for (const q of [p % W < W - 1 ? p + 1 : p, p + W < W * ROWS ? p + W : p]) {
      if (z >= 0 && zoneOf[q] >= 0 && zoneOf[q] !== z) { beside[z].add(zoneOf[q]); beside[zoneOf[q]].add(z); }
    }
  });
  const looks = zones.map(() => ({}));
  zones.forEach((zone, i) => {
    const taken = new Set([...beside[i]].map((j) => looks[j].bg));
    const cheapest = (list) => list.map((p) => [used.get(p) + rnd() * 120, p]).sort((a, b) => a[0] - b[0])[0]?.[1];
    const bg = cheapest(fills.filter((p) => !taken.has(p))) ?? cheapest(fills);
    used.set(bg, used.get(bg) + zone.length * 0.6);
    const apart = fills.filter((p) => p !== bg && deltaE(palette[p].hex, palette[bg].hex) >= 36);
    const fg = cheapest(apart) ?? cheapest(fills.filter((p) => p !== bg));
    used.set(fg, used.get(fg) + zone.length * 0.4);
    Object.assign(looks[i], { bg, fg, dx: Math.floor(rnd() * 12), dy: Math.floor(rnd() * 12), salt: Math.floor(rnd() * 1e6) });
  });

  // motifs: near the busyness asked, not repeating, and bars in a quarter of the zones at most
  const want = busyFor(k), times = new Map();
  let bars = 0;
  const mostBars = Math.min(2, Math.floor(zones.length / 4));
  const names = Object.keys(MOTIFS);
  for (const look of looks) {
    const aim = want - 0.11 + (rnd() - 0.5) * 0.14;
    const cost = (m) => Math.abs(BUSY[m] - aim) + (times.get(m) || 0) * 0.12 + rnd() * 0.12 + (BARS.has(m) && bars >= mostBars ? 9 : 0);
    look.motif = names.map((m) => [cost(m), m]).sort((a, b) => a[0] - b[0])[0][1];
    times.set(look.motif, (times.get(look.motif) || 0) + 1);
    if (BARS.has(look.motif)) bars++;
  }

  const paint = () => {
    const out = new Uint8Array(W * ROWS);
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x, z = zoneOf[i];
        if (z < 0) out[i] = ((x >> 1) + y) & 1 ? gutter : other;
        else if ((x < W - 1 && zoneOf[i + 1] !== z) || (y < ROWS - 1 && zoneOf[i + W] !== z)) out[i] = gutter;
        else {
          const l = looks[z];
          out[i] = MOTIFS[l.motif](x + l.dx, y + l.dy, l.salt) ? l.fg : l.bg;
        }
      }
    }
    return out;
  };
  // too calm: the calmest zone takes a busier motif, until it is not
  let out = paint();
  for (let n = 0; n < zones.length && measure(out, W, ROWS).edges < want; n++) {
    const calm = looks.reduce((a, b) => (BUSY[b.motif] < BUSY[a.motif] ? b : a));
    const busier = names.filter((m) => !BARS.has(m) && BUSY[m] > BUSY[calm.motif] + 0.05);
    if (!busier.length) break;
    calm.motif = busier.map((m) => [(times.get(m) || 0) + rnd(), m]).sort((a, b) => a[0] - b[0])[0][1];
    times.set(calm.motif, (times.get(calm.motif) || 0) + 1);
    out = paint();
  }
  return { cells: out, zones: looks.map((l, i) => ({ ...l, size: zones[i].length })), gutter };
}
export const strip = (seed, k, palette) => design(seed, k, palette).cells;

/** The stream. A few strips are kept; any can be knitted again. */
export function makeYarn(seed) {
  const palette = paintsFor(seed), kept = new Map();
  let lastK = -1, last = null;
  const section = (k) => {
    if (k === lastK) return last;
    let s = kept.get(k);
    if (!s) {
      s = strip(seed, k, palette);
      kept.set(k, s);
      if (kept.size > 6) kept.delete(kept.keys().next().value);
    }
    lastK = k;
    return (last = s);
  };
  return { seed, palette, section, at: (r, c) => section((r / ROWS) | 0)[(r % ROWS) * W + c], kept };
}

/**
 * The scarf's winding, and engine.wind()'s rule: rounds; each unfilled bobbin, oldest first, takes one
 * stitch from the tallest column showing its colour, the leftmost on a tie. After a round, whatever
 * has now been earned lands. Changes t and rack; returns the new count of stitches wound.
 */
export function windScarf(yarn, t, wound, rack, events) {
  const order = [];
  for (let i = 0; i < rack.length; i++) {
    const b = rack[i];
    if (!b) continue;
    let k = order.length;
    while (k && rack[order[k - 1]].age > b.age) { order[k] = order[k - 1]; k--; }
    order[k] = i;
  }
  if (!order.length) return wound;
  let L = landed(wound);
  const shows = new Int16Array(W);
  for (let c = 0; c < W; c++) shows[c] = t[c] < L ? yarn.at(t[c], c) : -1;
  for (let moved = true; moved;) {
    moved = false;
    for (const slot of order) {
      const b = rack[slot];
      if (!b) continue;
      let col = -1, low = Infinity; // the least taken is the tallest
      for (let c = 0; c < W; c++) if (shows[c] === b.c && t[c] < low) { low = t[c]; col = c; }
      if (col < 0) continue;
      const r = t[col]++;
      wound++;
      b.left--;
      moved = true;
      shows[col] = t[col] < L ? yarn.at(t[col], col) : -1;
      events?.push({ t: 'wind', r, c: col, id: b.id, slot, left: b.left });
      if (!b.left) {
        rack[slot] = null;
        events?.push({ t: 'full', id: b.id, slot });
      }
    }
    const next = landed(wound);
    if (next > L) {
      for (let c = 0; c < W; c++) if (shows[c] < 0 && t[c] < next) shows[c] = yarn.at(t[c], c);
      L = next;
      events?.push({ t: 'land', rows: L });
    }
  }
  return wound;
}

/* ---------- the board ---------- */

/** A section's cell, made ready for the joined board: `at` is its place in view. */
function placed(plan, i, at) {
  const x = plan.cells[i];
  if (!x) return null;
  const bob = (b) => ({ ...b, id: b.id + plan.base, f: b.f ? b.f + plan.base : 0, s: plan.k });
  if (x.k === 'x') return { k: 'x', d: x.d, q: x.q.map(bob), s: plan.k };
  return { ...bob(x), t: x.t >= 0 ? at + (x.t - i) : -1 };
}

/** How many sections have had every bobbin taken. */
function sectionsDone(s, nextRowSection) {
  let low = Infinity;
  for (const x of s.cells) if (x && x.s < low) low = x.s;
  return low === Infinity ? nextRowSection : low;
}

function scarfSettle(s, events) {
  const { yarn, chain } = s.ext;
  s.wound = windScarf(yarn, s.t, s.wound, s.rack, events);
  if (!chain) return;
  while (s.cells.slice(0, COLS).every((x) => !x)) {
    const up = s.cells.slice(COLS);
    for (const x of up) if (x && x.t >= 0) x.t -= COLS;
    s.cells = up.concat(chain.row(s.row++, up.length));
    events?.push({ t: 'row' });
    E.tidy(s, events);
  }
  const done = sectionsDone(s, chain.sectionOf(s.row));
  s.done = done;
  // finishing a section gives an undo back, once
  if (done > s.rewarded) {
    s.rewarded = done;
    s.helpers.undo = Math.min(E.HELPERS.undo, s.helpers.undo + 1);
    events?.push({ t: 'section', k: done });
  }
}

const scarfSnapshot = (s) => ({
  cells: s.cells.map(E.copyCell), t: s.t.slice(), wound: s.wound, row: s.row, done: s.done,
  rack: s.rack.map((b) => b && { ...b }), taken: s.taken, age: s.age, any: s.helpers.any,
});

function bare(yarn, chain) {
  return {
    cols: COLS, rows: SHOWN, cells: new Array(COLS * SHOWN).fill(null), rack: new Array(7).fill(null),
    t: new Array(W).fill(0), wound: 0, row: 0, done: 0, rewarded: 0, taken: 0, age: 0, turns: 0, total: 0,
    helpers: { ...E.HELPERS }, history: [],
    ext: { yarn, chain, settle: scarfSettle, snapshot: scarfSnapshot },
  };
}

/* ---------- the chain of sections ---------- */

/**
 * The sections made so far, or those of them still needed. `plans` hold their boards; `check` is how
 * the stored way through them leaves things, for the next to be laid on.
 */
export function createChain(seed, saved) {
  const chain = {
    seed, yarn: makeYarn(seed),
    plans: saved?.plans || [],
    next: saved?.next || 0, rows: saved?.rows || 0,
    check: saved?.check || { t: new Array(W).fill(0), wound: 0, rack: new Array(7).fill(null), taken: 0, age: 0 },
    made: 0, // how many were made here and now, on the spot
    add(result) {
      if (result.plan.k !== chain.next) return false;
      chain.plans.push({ ...result.plan, start: chain.rows });
      chain.rows += result.plan.rows;
      chain.check = result.check;
      chain.next++;
      return true;
    },
    /** Make the next section now. The worker usually gets there first. */
    extend() {
      chain.made++;
      chain.add(makeSection(seed, chain.next, chain.check, chain.yarn));
    },
    plan(r) {
      while (r >= chain.rows) chain.extend();
      for (let i = chain.plans.length - 1; i >= 0; i--) if (chain.plans[i].start <= r) return chain.plans[i];
      throw new Error(`row ${r} has been let go`);
    },
    sectionOf: (r) => chain.plan(r).k,
    /** Row `r` of the joined board, to sit at place `at` in view. */
    row(r, at) {
      const plan = chain.plan(r), first = (r - plan.start) * COLS;
      return Array.from({ length: COLS }, (_, c) => placed(plan, first + c, at + c));
    },
    /** Let go of boards that are far behind (one is kept, for undo). */
    prune(done) { chain.plans = chain.plans.filter((p) => p.k >= done - 1); },
    save: () => ({ plans: chain.plans, next: chain.next, rows: chain.rows, check: chain.check }),
  };
  return chain;
}

export function createScarf(seed, chain = createChain(seed)) {
  const s = bare(chain.yarn, chain);
  s.cells = [];
  while (s.row < SHOWN) s.cells = s.cells.concat(chain.row(s.row++, s.cells.length));
  E.tidy(s);
  return s;
}

/** The stored tap `move` of a section, as a place on the board as it now is. */
export const where = (s, plan, move) => move + (plan.start - (s.row - SHOWN)) * COLS;

const KEPT = ['cells', 't', 'wound', 'row', 'done', 'rewarded', 'rack', 'taken', 'age', 'helpers', 'history'];
export function serialiseScarf(s) {
  const out = {};
  for (const k of KEPT) out[k] = s[k];
  return { seed: s.ext.chain.seed, state: out, chain: s.ext.chain.save() };
}
export function restoreScarf(data) {
  const chain = createChain(data.seed, data.chain);
  const s = bare(chain.yarn, chain);
  for (const k of KEPT) s[k] = data.state[k];
  return s;
}

/* ---------- playing a section on its own ---------- */

/** The state a section is laid on: the checkpoint, with just this section on the board. */
function alone(yarn, check, plan) {
  const s = bare(yarn, null);
  s.rows = plan.rows;
  s.cells = plan.cells.map((_, i) => placed(plan, i, i));
  s.t = check.t.slice();
  s.wound = check.wound;
  s.rack = check.rack.map((b) => b && { ...b });
  s.taken = check.taken;
  s.age = check.age;
  E.tidy(s);
  return s;
}

/** Replay `moves`; returns the checkpoint they leave, or null if one is blocked. */
export function runSection(yarn, check, plan, moves) {
  const s = alone(yarn, check, plan);
  for (const i of moves) if (!E.take(s, i, { record: false, quiet: true })) return null;
  return { t: s.t, wound: s.wound, rack: s.rack, taken: s.taken, age: s.age };
}

/** The bots' choice: likes colours that are loose now, with a fair bit of whim. -1 if stuck. */
export function botChoice(s, rnd) {
  const { yarn } = s.ext, L = landed(s.wound);
  const loose = new Int32Array(32), waiting = new Int32Array(32);
  for (let c = 0; c < W; c++) {
    let r = s.t[c];
    if (r >= L) continue;
    const colour = yarn.at(r, c);
    do { loose[colour]++; r++; } while (r < L && yarn.at(r, c) === colour);
  }
  let free = 0;
  for (const b of s.rack) if (b) waiting[b.c] += b.left; else free++;
  const open = E.reachable(s);
  let best = -1, top = -Infinity;
  for (let i = 0; i < s.cells.length; i++) {
    const x = s.cells[i];
    if (!x || x.k !== 'b' || x.f || !open[i]) continue;
    if (x.t >= 0 ? free < 2 || x.t >= s.cells.length || x.t < i || !open[x.t] || s.cells[x.t].f : !free) continue;
    const avail = x.w ? 0 : Math.max(0, loose[x.c] - waiting[x.c]);
    const score = Math.min(1, avail / x.n) * 3 + (avail ? 1 : 0) + rnd() * 2.2 + (i >= s.cols ? 0.2 : 0);
    if (score > top) { top = score; best = i; }
  }
  return best;
}

/** The share of simple players who get through this section from the checkpoint. */
export function sectionRate(yarn, check, plan, seed, games) {
  const rnd = mulberry32(seed);
  let wins = 0;
  for (let g = 0; g < games; g++) {
    const s = alone(yarn, check, plan);
    for (;;) {
      if (s.taken >= plan.base + plan.n) { wins++; break; }
      const i = botChoice(s, rnd);
      if (i < 0 || !E.take(s, i, { record: false, quiet: true })) break;
    }
  }
  return wins / games;
}

/* ---------- making a section ---------- */

/** Rows standing in the column left furthest behind. */
export function standing(t, wound) {
  let low = t[0];
  for (let c = 1; c < W; c++) if (t[c] < low) low = t[c];
  return landed(wound) - low;
}
const LEVEL = 54, BEHIND = 0.3;

/** As levels.findOrder(), over the scarf's yarn: which colour next, leaving few waiting at the end. */
function findOrder(yarn, check, caps, { limit, want, room }, rnd, width) {
  const total = caps.reduce((a, l) => a + l.length, 0);
  let beam = [{ t: check.t, wound: check.wound, rack: check.rack.filter(Boolean), age: check.age, used: new Array(caps.length).fill(0), seq: null }];
  for (let depth = 0; depth < total; depth++) {
    const next = [];
    const aimAt = Math.min(want, 1 + (total - depth) * 0.5);
    for (const node of beam) {
      for (let c = 0; c < caps.length; c++) {
        const n = caps[c]?.[node.used[c]];
        if (n === undefined) continue;
        const t = node.t.slice(), rack = node.rack.map((b) => ({ ...b }));
        rack.push({ id: -1, c, left: n, age: node.age });
        const wound = windScarf(yarn, t, node.wound, rack);
        const waiting = rack.filter(Boolean);
        if (waiting.length > limit) continue;
        // and no column left behind: yarn nobody calls for would pile up section on section
        const score = Math.abs(waiting.length - aimAt) + (wound > node.wound ? 0 : 0.7) + rnd() * 2 + Math.max(0, standing(t, wound) - LEVEL) * BEHIND;
        next.push({ t, wound, rack: waiting, node, c, n, score });
      }
    }
    if (!next.length) return null;
    next.sort((a, b) => a.score - b.score);
    beam = next.slice(0, width).map((x) => {
      const used = x.node.used.slice();
      used[x.c]++;
      return { t: x.t, wound: x.wound, rack: x.rack, age: x.node.age + 1, used, seq: { c: x.c, n: x.n, up: x.node.seq } };
    });
  }
  // the next section starts from here, so hand it over with room to move
  const owed = (d) => d.rack.length + Math.max(0, standing(d.t, d.wound) - 58) / 5;
  const end = beam.filter((d) => d.rack.length <= room).sort((a, b) => owed(a) - owed(b))[0];
  if (!end) return null;
  const out = [];
  for (let s = end.seq; s; s = s.up) out.push({ c: s.c, n: s.n });
  return out.reverse();
}

export function sectionConfig(k) {
  const d = Math.min(1, k / 7);
  return {
    aim: AIMS[Math.min(AIMS.length - 1, k)], cols: COLS, rows: 5,
    frozen: Math.round(14 * d), boxes: Math.round(3 * d), wrapped: Math.round(8 * d), tied: k < 2 ? 0 : Math.min(3, k >> 1),
    heat: 0.15 + 0.6 * d,
  };
}

const GAMES = 40;
const TRIES = 30;

/**
 * Section `k` of the scarf, laid on `check`. Returns { plan, check: after its stored way through }.
 * The same arguments always give the same section.
 */
export function makeSection(seed, k, check, yarn = makeYarn(seed)) {
  const cfg = sectionConfig(k);
  const grid = Array.from(yarn.section(k));
  let best = null, gap = Infinity, lo = 0, hi = 1, x = cfg.heat;
  for (let attempt = 0; attempt < 200 && (attempt < TRIES || !best); attempt++) {
    const loosen = best ? 0 : Math.min(3, Math.floor(attempt / 10));
    // how many may be left waiting for the next section: three, or more where three cannot be done
    const room = 3 + (best ? 0 : Math.min(2, Math.floor(attempt / 20)));
    const rnd = mulberry32(mix(mix(seed, k), attempt));
    // x turns it up or down: 0 a stroll, 1 as mean as it comes
    const more = (n) => Math.round(n * (0.3 + 1.4 * x)) >> loosen;
    const c = {
      ...cfg, shallow: 2.6 - 3.4 * x, want: 1.5 + 3.8 * x, boxes: loosen > 1 ? 0 : Math.round(cfg.boxes * (0.4 + 1.2 * x)),
      frozen: more(cfg.frozen), wrapped: more(cfg.wrapped), tied: loosen ? 0 : cfg.tied,
    };
    const caps = split(grid, rnd, 44);
    const order = findOrder(yarn, check, caps, { limit: Math.min(6, Math.round(4.6 + 1.4 * x) + (loosen > 0)), want: c.want, room }, rnd, 6 + 4 * loosen);
    const lay = order && layOut(order, c, rnd);
    if (!lay || lay.rows > SHOWN - 1) { x = x * 0.8; continue; }
    const wins = (level, moves) => !!runSection(yarn, check, { k, cells: level.cells, rows: level.rows, base: check.taken }, moves);
    const made = dress({}, lay, c, rnd, null, wins);
    if (!made || made === 'untied') continue;
    const plan = { k, rows: made.rows, cells: made.cells, solution: made.solution, base: check.taken, n: order.length };
    // a row with nothing on it would slide away before it was played, and shift every tap after it
    if (Array.from({ length: plan.rows }, (_, r) => plan.cells.slice(r * COLS, (r + 1) * COLS)).some((row) => row.every((v) => !v))) continue;
    const after = runSection(yarn, check, plan, plan.solution);
    // the next section is owed room to start in
    if (!after || after.rack.filter(Boolean).length > room) continue;
    const share = sectionRate(yarn, check, plan, mix(seed, k + 99), GAMES);
    // a column left standing higher than the tray counts against it too
    const off = Math.abs(share - cfg.aim) + Math.max(0, standing(after.t, after.wound) - 64) * 0.04;
    if (off < gap) { gap = off; plan.bots = share; best = { plan, check: after }; }
    if (gap <= 0.08) break;
    if (share > cfg.aim) lo = x; else hi = x;
    x = hi - lo < 0.12 ? Math.min(1, Math.max(0, x + (share > cfg.aim ? 0.16 : -0.16))) : (lo + hi) / 2;
  }
  if (!best) throw new Error(`no section ${k} for scarf ${seed}`);
  return best;
}
