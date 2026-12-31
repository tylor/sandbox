// Pure: turns a stitch grid into a board with a stored winning tap order.
import { mulberry32 } from '../js/patterns.js';
import { wind, runs, rotate, createState, group, play, status, reachable, neighbour, tidy, lift, TURN_FROM } from './engine.js';
import { aimFor, half } from './heat.js';

export const SLOTS = 7;
export const CAP = { lo: 65, hi: 98, typical: 85 };
export const MAX_ROWS = 8;

// the first eight levels, one column each; after that the last column holds, with a little variety
const EARLY = {
  cols: [8, 8, 8, 9, 9, 10, 10, 10],
  rows: [7, 7, 7, 7, 8, 8, 8, 8],
  frozen: [8, 10, 12, 14, 15, 17, 18, 20],
  boxes: [0, 2, 3, 3, 4, 4, 5, 6],
  wrapped: [0, 0, 6, 6, 7, 8, 9, 10],
  tied: [0, 0, 0, 2, 2, 3, 3, 3],
  aim: [0.65, 0.5, 0.4, 0.37, 0.345, 0.32, 0.295, 0.27, 0.245, 0.22],
};
const DENSITIES = ['mixed', 'bold', 'fine'];
const SHRINK = { bold: 6, mixed: 2, fine: 0 };
// The busier the picture, the fewer paints it can carry: with seven slots, eleven colours tangled
// stitch by stitch jam almost any way you play.
const PAINTS_MOST = { bold: 10, mixed: 10, fine: 9 };

/** The curve. Everything about a level that does not depend on its picture. */
export function config(level, { today = false, heat = 0, aim: asked = null } = {}) {
  const L = today ? 8 : Math.max(1, Math.floor(level));
  const breather = !today && L % 5 === 0;
  const at = (list) => list[Math.min(list.length, L) - 1];
  const density = DENSITIES[(L - 1) % 3];
  const t = Math.min(1, (L - 1) / 11);
  const even = (n) => 2 * Math.round(n / 2);
  const shrink = L === 1 ? 2 : SHRINK[density];
  const vary = (list, spread) => at(list) + (L > 8 ? ((L * 7) % (spread * 2 + 1)) - spread : 0);
  const ease = (n) => (breather ? Math.round(n * 0.7) : n);
  const warm = today ? 0 : half(heat);
  const aim = aimFor(asked ?? (breather ? 0.5 : at(EARLY.aim)), warm);
  return {
    level: L, breather, density,
    turns: L >= TURN_FROM ? 1 : 0,
    // half the levels from 8 up are built round the turn (never a breather)
    turnLevel: L >= 8 && !breather && (L % 2 === 0 || L % 5 === 1),
    w: even(72 + 20 * t + (L === 1 ? 2 : 0)) - shrink, h: even(68 + 20 * t + (L === 1 ? 2 : 0)) - shrink,
    colours: Math.min(PAINTS_MOST[density] - (breather && L > 5 ? 2 : 0), 7 + Math.floor((L - 1) / 3)),
    cols: at(EARLY.cols), rows: at(EARLY.rows),
    frozen: ease(vary(EARLY.frozen, 2)),
    boxes: ease(vary(EARLY.boxes, 1)),
    wrapped: ease(at(EARLY.wrapped)),
    tied: ease(vary(EARLY.tied, 1)),
    // the share of simple players, with no helpers, who should get through
    aim, warm,
    floor: Math.min(breather ? 0.3 : 0.17, Math.max(0.08, aim - 0.05)),
    // where the search for that share starts (see heated)
    heat: breather ? 0.4 : Math.min(0.8, 0.35 + L * 0.05),
  };
}

const int = (rnd, a, b) => a + Math.floor(rnd() * (b - a + 1));
function shuffled(list, rnd) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/* ---------- 1. the bobbins, and a winning order for them ---------- */

/** Each colour's stitches split into bobbins of 65 to 98, `most` bobbins at most where that allows. */
export function split(grid, rnd, most = Infinity, size = CAP) {
  const totals = [];
  for (const c of grid) totals[c] = (totals[c] || 0) + 1;
  const list = [];
  totals.forEach((total, c) => {
    if (!total) return;
    let k = Math.max(1, Math.round(total / size.typical));
    while (total / k > size.hi) k++;
    while (k > 1 && total / k < size.lo) k--;
    list.push({ c, total, k });
  });
  // too many for the board: fatter bobbins
  let n = list.reduce((a, x) => a + x.k, 0);
  while (n > most) {
    const fit = list.filter((x) => x.k > 1 && x.total / (x.k - 1) <= size.hi).sort((a, b) => a.total / a.k - b.total / b.k)[0];
    if (!fit) break;
    fit.k--;
    n--;
  }
  return Array.from({ length: totals.length }, (_, c) => {
    const x = list.find((y) => y.c === c);
    if (!x) return [];
    const caps = Array.from({ length: x.k }, (_, i) => Math.floor(x.total / x.k) + (i < x.total % x.k ? 1 : 0));
    // shuffle some stitches between pairs so counts are not all alike
    for (let i = 0; i + 1 < caps.length; i += 2) {
      const room = Math.max(0, Math.min(size.hi - caps[i], caps[i + 1] - size.lo, 10));
      const move = int(rnd, 0, room);
      caps[i] += move;
      caps[i + 1] -= move;
    }
    return shuffled(caps, rnd);
  });
}

/**
 * Beam search over "which colour next", never leaving more than `limit` bobbins waiting, and leaning
 * towards about `want` of them waiting, so that the winning way through is a tight one. With `turnAt`
 * the picture is turned, one way or the other, once that many bobbins have been taken.
 */
export function findOrder({ w, h, grid }, caps, { limit, want }, rnd, width = 4, turnAt = -1) {
  const total = caps.reduce((a, l) => a + l.length, 0);
  let beam = [{ grid, w, h, rem: new Array(w).fill(h), rack: [], used: new Array(caps.length).fill(0), seq: null, dir: null }];
  for (let depth = 0; depth < total; depth++) {
    const next = [];
    // early on the rack is let fill up, and near the end drain
    const aimAt = Math.min(want, 1 + depth, 1 + (total - depth) * 0.6);
    if (depth === turnAt) {
      beam = beam.flatMap((node) => ['L', 'R'].map((dir) => {
        const t = rotate(node.grid, node.w, node.h, node.rem, dir);
        const rack = node.rack.map((b) => ({ ...b }));
        wind(t.grid, t.w, t.rem, rack);
        return { ...node, ...t, rack: rack.filter(Boolean), dir };
      }));
    }
    for (const node of beam) {
      for (let c = 0; c < caps.length; c++) {
        const n = caps[c][node.used[c]];
        if (n === undefined) continue;
        const rem = node.rem.slice();
        const rack = node.rack.map((b) => ({ ...b }));
        rack.push({ id: -1, c, left: n, age: depth });
        const wound = wind(node.grid, node.w, rem, rack);
        const waiting = rack.filter(Boolean);
        if (waiting.length > limit) continue;
        const score = Math.abs(waiting.length - aimAt) + (wound ? 0 : 0.7) + rnd() * 2;
        next.push({ rem, rack: waiting, node, c, n, score });
      }
    }
    if (!next.length) return null;
    next.sort((a, b) => a.score - b.score);
    beam = next.slice(0, width).map((x) => {
      const used = x.node.used.slice();
      used[x.c]++;
      const { grid, w, h, dir } = x.node;
      return { grid, w, h, dir, rem: x.rem, rack: x.rack, used, seq: { c: x.c, n: x.n, up: x.node.seq } };
    });
  }
  const end = beam.find((d) => d.rem.every((n) => n === 0));
  if (!end) return null;
  const out = [];
  for (let s = end.seq; s; s = s.up) out.push({ c: s.c, n: s.n });
  out.reverse();
  out.turn = end.dir && { at: turnAt, dir: end.dir };
  return out;
}

/* ---------- 2. laying it on the board ---------- */

export function layOut(order, cfg, rnd) {
  const N = order.length, { cols } = cfg;
  let boxes = cfg.boxes;
  const sizes = Array.from({ length: boxes }, () => int(rnd, 3, 4));
  const stored = () => sizes.reduce((a, b) => a + b, 0);
  let rows = cfg.rows;
  // more bobbins than cells: a row more, then more in the boxes
  while (N - stored() + boxes > rows * cols) {
    if (rows < MAX_ROWS) rows++;
    else if (boxes < 8) { boxes++; sizes.push(4); } else if (sizes.some((k) => k < 7)) sizes[sizes.findIndex((k) => k < 7)]++; else return null;
  }
  const size = rows * cols;
  const cells = new Array(size).fill(undefined), targets = new Set();
  for (let b = 0; b < boxes; b++) {
    let placed = false;
    for (let tries = 0; tries < 300 && !placed; tries++) {
      const at = int(rnd, cols, size - 1), d = int(rnd, 0, 3), to = neighbour(cols, rows, at, d);
      if (to < 0 || cells[at] !== undefined || targets.has(at) || cells[to] !== undefined || targets.has(to)) continue;
      if ([0, 1, 2, 3].some((k) => cells[neighbour(cols, rows, at, k)]?.k === 'x')) continue;
      cells[at] = { k: 'x', d, q: Array.from({ length: sizes[b] }, () => ({ k: 'b' })) };
      targets.add(to);
      placed = true;
    }
    if (!placed) return null;
  }
  // spare cells start empty, higher ones first, and every one joined to the top row through other
  // empties: a hole walled in deep down would be an opening handed out at the start
  let spare = size - boxes - (N - stored());
  const free = shuffled([...cells.keys()].filter((i) => cells[i] === undefined && !targets.has(i)), rnd);
  free.sort((a, b) => Math.min(2, Math.floor(a / cols)) - Math.min(2, Math.floor(b / cols)));
  const joins = (i) => i < cols || [0, 1, 2, 3].some((d) => cells[neighbour(cols, rows, i, d)] === null);
  for (; spare > 0; spare--) {
    const at = free.findIndex(joins);
    if (at < 0) return null;
    cells[free.splice(at, 1)[0]] = null;
  }
  for (let i = 0; i < size; i++) if (cells[i] === undefined) cells[i] = { k: 'b' };
  const initial = cells.map((x) => (x && x.k === 'x' ? { ...x, q: x.q.slice() } : x));

  // empty the board in a random legal order; the i-th bobbin taken becomes the i-th of the winning order
  const sim = { cols, rows, cells: cells.map((x) => (x && x.k === 'x' ? { ...x, q: x.q.slice() } : x)), taken: 0 };
  tidy(sim);
  const picks = [];
  while (picks.length < N) {
    const open = reachable(sim);
    let best = -1, score = Infinity;
    for (let i = 0; i < size; i++) {
      if (!open[i] || sim.cells[i]?.k !== 'b') continue;
      const s = Math.floor(i / cols) * cfg.shallow + rnd() * 3;
      if (s < score) { score = s; best = i; }
    }
    if (best < 0) return null;
    picks.push({ cell: best, bob: sim.cells[best], open });
    lift(sim, [best]);
  }
  for (const p of picks) delete p.bob.o; // the rehearsal's marks are not part of the level
  picks.forEach((p, i) => Object.assign(p.bob, { id: i, c: order[i].c, n: order[i].n, f: 0, w: false, t: -1 }));
  return { cols, rows, cells: initial, picks, targets };
}

/* ---------- 3. obstacles, kept only where the stored order still wins ---------- */

export function replay(level, moves = level.solution) {
  const s = createState(level);
  for (const m of moves) if (!play(s, m, { record: false, quiet: true })) return 'blocked';
  return status(s);
}

/** How little room the stored way through leaves: fewest free slots, and the share spent at two or fewer. */
export function tightness(level) {
  const s = createState(level);
  let least = level.slots, tight = 0;
  let taps = 0;
  for (const m of level.solution) {
    play(s, m, { record: false, quiet: true });
    if (typeof m === 'string') continue;
    taps++;
    const free = s.rack.filter((b) => !b).length;
    least = Math.min(least, free);
    if (free <= 2) tight++;
  }
  return { least, share: tight / taps };
}

/** `wins` proves a candidate's taps; the scarf has its own way of asking. */
export function dress(base, lay, cfg, rnd, turn, wins = (level, moves) => replay(level, moves) === 'won') {
  const { cols, rows, cells, picks, targets } = lay;
  const N = picks.length;
  const paired = new Set(); // indices into picks that are tapped by their partner
  const level = { ...base, cols, rows, cells, slots: cfg.slots || SLOTS };
  // the stored way through: the taps, with the turn among them where it was planned
  const taps = () => picks.flatMap((p, i) => {
    const tap = paired.has(i) ? [] : [p.cell];
    return turn && i === turn.at ? [turn.dir, ...tap] : tap;
  });
  const onBoard = (p) => cells[p.cell] === p.bob;

  let ties = cfg.tied;
  for (const i of shuffled([...picks.keys()].slice(0, -1), rnd)) {
    if (!ties) break;
    const a = picks[i], b = picks[i + 1];
    if (turn && i + 1 === turn.at) continue; // a pair goes on one tap: the turn cannot come between
    if (!onBoard(a) || !onBoard(b) || targets.has(a.cell) || targets.has(b.cell)) continue;
    if (a.bob.t >= 0 || b.bob.t >= 0 || !a.open[b.cell]) continue;
    if (![0, 1, 2, 3].some((d) => neighbour(cols, rows, a.cell, d) === b.cell)) continue;
    a.bob.t = b.cell;
    b.bob.t = a.cell;
    paired.add(i + 1);
    if (wins(level, taps())) ties--;
    else { a.bob.t = b.bob.t = -1; paired.delete(i + 1); }
  }

  // a level that is meant to teach or use tied pairs has at least one
  if (cfg.tied - ties < Math.min(base.level >= 8 ? 2 : 1, cfg.tied)) return 'untied';

  // thaw numbers spread from 6 to three quarters of the way through
  const F = Math.min(cfg.frozen, N - 8), far = Math.round(N * 0.75);
  let iced = 0;
  for (let k = F - 1; k >= 0; k--) {
    const at = F > 1 ? Math.round(6 + ((far - 6) * k) / (F - 1)) : 6;
    // the first bobbin taken at or after that point which can be iced
    for (let i = at; i < N; i++) {
      const p = picks[i];
      if (!onBoard(p) || p.bob.f || targets.has(p.cell)) continue;
      // a tied partner goes on its mate's tap, when one bobbin fewer has been taken
      p.bob.f = paired.has(i) ? Math.min(at, i - 1) : at;
      iced++;
      break;
    }
  }

  let hidden = cfg.wrapped;
  const start = reachable({ cols, rows, cells });
  for (const p of shuffled(picks.slice(), rnd)) {
    if (!hidden) break;
    if (!onBoard(p) || start[p.cell]) continue;
    p.bob.w = true;
    hidden--;
  }
  level.solution = taps();
  if (turn) {
    const before = level.solution.indexOf(turn.dir) / (level.solution.length - 1);
    if (before < 0.3 || before > 0.75) return null;
  }
  return iced >= F * 0.8 && wins(level, level.solution) ? level : null;
}

/** How many bobbins can be taken at the start and would wind something at once. */
export function startMoves(level) {
  const s = createState(level);
  const bottom = new Set(level.grid.slice((level.h - 1) * level.w));
  return s.cells.filter((c, i) => c?.k === 'b' && group(s, i) && bottom.has(c.c)).length;
}

/* ---------- 4. how hard is it really ---------- */

/**
 * The rack is stuck: which way to turn, if either gets things moving? Both are tried, and judged by the
 * racked bobbins each would fill (slots freed), then by how much yarn the takeable bobbins would find
 * loose. Returns 'L', 'R' or null.
 */
export function botTurn(s) {
  let best = null, top = 0;
  const open = reachable(s);
  for (const dir of ['L', 'R']) {
    const t = rotate(s.grid, s.w, s.h, s.rem, dir);
    const rack = s.rack.map((b) => b && { ...b });
    const wound = wind(t.grid, t.w, t.rem, rack);
    let free = 0;
    for (const b of rack) if (!b) free++;
    const loose = new Int32Array(32);
    for (let c = 0; c < t.w; c++) {
      if (!t.rem[c]) continue;
      let at = (t.rem[c] - 1) * t.w + c;
      const colour = t.grid[at];
      do { loose[colour]++; at -= t.w; } while (at >= 0 && t.grid[at] === colour);
    }
    let takeable = 0, moves = 0;
    for (let i = 0; i < s.cells.length; i++) {
      const x = s.cells[i];
      if (!x || x.k !== 'b' || x.f || !open[i] || free < (x.t >= 0 ? 2 : 1)) continue;
      moves++;
      takeable += Math.min(1, loose[x.c] / x.n);
    }
    const value = wound || moves ? 1 + free * 100 + takeable * 20 + wound * 0.01 : 0;
    if (value > top) { top = value; best = dir; }
  }
  return best;
}

/**
 * A player who likes colours that are loose now, with a fair bit of whim, and who keeps the turn for
 * when nothing can be taken. (Turning merely because the rack is tight did far worse in trials: the
 * board was laid for the picture as it stands.) The same rules as take(), without the events, history
 * and end checks a person needs.
 */
export function botPlays(level, rnd, { turn = true, watch = null } = {}) {
  const s = createState(level);
  const turns = s.turns;
  const { cols } = level;
  const { cells, rack } = s;
  let left = s.w * s.h;
  let run = runs(s.grid, s.w);
  if (!turn) s.turns = 0;
  const loose = new Int32Array(32), waiting = new Int32Array(32);
  let known = null;
  while (left) {
    const { grid, w, rem } = s;
    const open = known || reachable(s);
    loose.fill(0);
    waiting.fill(0);
    for (let c = 0; c < w; c++) {
      if (!rem[c]) continue;
      const at = (rem[c] - 1) * w + c;
      loose[grid[at]] += run[at];
    }
    let free = 0;
    for (const b of rack) if (b) waiting[b.c] += b.left; else free++;
    let best = -1, top = -Infinity;
    for (let i = 0; i < cells.length; i++) {
      const x = cells[i];
      if (!x || x.k !== 'b' || x.f || !open[i]) continue;
      if (x.t >= 0 ? free < 2 || x.t < i || !open[x.t] || cells[x.t].f : !free) continue;
      const avail = x.w ? 0 : Math.max(0, loose[x.c] - waiting[x.c]);
      const score = Math.min(1, avail / x.n) * 3 + (avail ? 1 : 0) + rnd() * 2.2 + (i >= cols ? 0.2 : 0);
      if (score > top) { top = score; best = i; }
    }
    if (best < 0 && s.turns) {
      const dir = botTurn(s);
      if (dir) {
        Object.assign(s, rotate(grid, w, s.h, rem, dir));
        watch?.(s, dir);
        s.turns = 0;
        run = runs(s.grid, s.w);
        left -= wind(s.grid, s.w, s.rem, rack);
        known = open;
        continue;
      }
    }
    if (best < 0) return 0;
    watch?.(s, best);
    const list = cells[best].t >= 0 ? [best, cells[best].t] : [best];
    for (const j of list) {
      const x = cells[j];
      rack[rack.indexOf(null)] = { id: x.id, c: x.c, n: x.n, left: x.n, age: s.age++ };
    }
    known = lift(s, list);
    left -= wind(grid, w, rem, rack);
  }
  // 2 says it was the turn that saved it: without one, that game was lost the moment it stuck
  return turn && s.turns < turns ? 2 : 1;
}

/** Shares of games won: `on` with the turn to use, `off` without it, from one set of games. */
export function winRates(level, seed, games = 20, opts) {
  const rnd = mulberry32(seed * 7 + 3);
  let on = 0, off = 0;
  for (let i = 0; i < games; i++) {
    const r = botPlays(level, rnd, opts);
    if (r) on++;
    if (r === 1) off++;
  }
  return { on: on / games, off: off / games };
}
export const winRate = (level, seed, games, opts) => winRates(level, seed, games, opts).on;

const GAMES = 48;
const FLOOR = 0.13;
const CLOSE = 0.07;
const TIGHT = 0.3; // of the stored way through, the share to be spent with two slots free or fewer
const MATTERS = 0.15; // on a turn level, how much more often players who turn should get through
const BUDGET = 600; // bot games, after which a fair board is good enough

/** The level's settings turned up or down: 0 is a stroll, 1 is as mean as they come. */
function heated(cfg, x, loosen, ease = 0) {
  return {
    ...cfg,
    shallow: 2.4 - 3 * x,
    want: 4.4 + x - (cfg.turnLevel ? 1 : 0), // the turn itself supplies some of the tightness
    limit: 6,
    frozen: Math.max(Math.ceil(cfg.frozen * 0.6), cfg.frozen - 3 * loosen - 2 * ease), // thinned out if it must be, never gone
    wrapped: cfg.wrapped && Math.max(1, cfg.wrapped >> loosen), tied: cfg.tied && Math.max(Math.min(cfg.level >= 8 ? 2 : 1, cfg.tied), (cfg.tied >> loosen) - ease), boxes: cfg.boxes && Math.max(1, cfg.boxes - (loosen > 1 ? 2 : 0)),
  };
}

function build(base, cfg, seed) {
  const rnd = mulberry32(seed);
  // no more bobbins than the board and its boxes can hold
  const caps = split(base.grid, rnd, MAX_ROWS * cfg.cols + Math.max(0, cfg.boxes) * 3, cfg.cap);
  const bobbins = caps.reduce((a, l) => a + l.length, 0);
  const turnAt = cfg.turnLevel ? Math.round(bobbins * (0.55 + rnd() * 0.15)) : -1;
  let order = null;
  for (let relax = 0; relax < 3 && !order; relax++) {
    order = findOrder(base, caps, { limit: Math.min((cfg.slots || SLOTS) - 1, cfg.limit + relax), want: cfg.want }, rnd, 3 + relax * 3, turnAt);
  }
  const lay = order && layOut(order, cfg, rnd);
  return lay && dress(base, lay, cfg, rnd, order.turn);
}

/**
 * grid: { w, h, cells: colour index per stitch, top row first }.
 * Returns a level whose `solution` (cells to tap, in order) is known to win, and which simple players
 * win about as often as the curve asks. Never below the floor: it turns the heat down, then drops
 * obstacles, until the level is fair. The same arguments always give the same level.
 */
export function makeLevel({ grid, palette, level = 1, seed = 1, today = false, heat = 0, aim, tune }) {
  const cfg = { ...config(level, { today, heat, aim }), ...tune };
  const base = { w: grid.w, h: grid.h, grid: Array.from(grid.cells), palette, level: cfg.level, seed, turns: cfg.turns, heat: cfg.warm };
  let lo = 0, hi = 1, x = cfg.heat;
  let best = null, gap = Infinity;
  const least = Math.min(FLOOR, cfg.floor);
  let spent = 0; // bot games so far
  let spare = null; // under the margin but over the spec's floor, for a picture that allows no better
  for (let attempt = 0; attempt < 44; attempt++) {
    const loosen = best ? 0 : Math.floor(attempt / 12);
    if (!best && attempt && attempt % 12 === 0) { lo = 0; hi = x = Math.max(0, cfg.heat - 0.3 * loosen); }
    // still harder than asked after a fair try: a little less ice and rope
    const ease = attempt >= 10 && best && best.bots < cfg.aim - CLOSE ? 1 + Math.floor((attempt - 10) / 7) : 0;
    const made = build(base, heated(cfg, x, loosen, ease), (seed * 1009 + attempt * 7919 + cfg.level * 101) >>> 0);
    if (made === 'untied') continue; // bad luck with where things fell, not too hot
    if (!made) { hi = x; x = (lo + hi) / 2; continue; }
    // a board that opens with only one useful bobbin is no opening at all
    if (startMoves(made) < (cfg.aim <= 0.27 ? 2 : 3)) continue;
    // how much the turn was worth, over every game played on this board
    let worth = 0, asked = 0;
    const ask = (from, games) => {
      const r = winRates(made, from, games);
      worth += (r.on - r.off) * games;
      asked += games;
      spent += games;
      return r.on;
    };
    // a candidate that is plainly far off does not need the full crowd
    let bots = ask(seed, GAMES / 4);
    if (Math.abs(bots - cfg.aim) <= 0.3) bots = ask(seed, GAMES);
    // a second set of players before a promising one is believed
    if (Math.abs(bots - cfg.aim) <= CLOSE * 1.5) bots = (bots + 2 * ask(seed + 7001, GAMES * 2)) / 3;
    // near the floor, ask players the search has not met: the best of many noisy measures flatters itself
    if (bots >= least && bots < cfg.floor + 0.1) bots = (bots + 2 * ask(seed + 15013, GAMES * 2)) / 3;
    // close to the curve first, tight on the way there, and on a turn level the turn has to count
    let off = Math.abs(bots - cfg.aim) + (bots >= cfg.floor ? Math.max(0, TIGHT - tightness(made).share) * 0.4 : 0);
    if (cfg.turnLevel) off += Math.max(0, MATTERS - worth / asked) * 1.2;
    if (bots >= least && (!spare || bots > spare.bots)) spare = { ...made, bots, push: x };
    if (bots >= cfg.floor && off < gap) { gap = off; best = { ...made, bots, push: x }; }
    if (gap <= CLOSE) break;
    // a phone has only so long: once there is a fair board, stop after this many games
    if (best && cfg.level >= TURN_FROM && spent >= BUDGET && (gap <= 0.2 || spent >= 800)) break;
    // level 1 ships as a file, so it can afford to look longer
    if (best && (attempt >= (cfg.level === 1 ? 43 : 18) || (cfg.level > 1 && attempt >= (cfg.breather ? 4 : 10) && gap <= CLOSE * 1.7))) break;
    if (bots > cfg.aim) lo = x; else hi = x;
    // pictures differ: never let the search close up completely
    x = hi - lo < 0.1 ? Math.min(1, Math.max(0, x + (bots > cfg.aim ? 0.14 : -0.14))) : (lo + hi) / 2;
  }
  if (!best && !spare) throw new Error(`no fair level for seed ${seed}`);
  return best || spare;
}
