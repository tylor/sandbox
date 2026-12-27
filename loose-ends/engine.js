// Pure rules. No DOM, no randomness, no time. Settling is instant; the view only replays the events.
//
// level: { w, h, grid: [colour index, row 0 at the top], cols, rows, cells, slots, level }
// state: the same w, h and grid, which a turn replaces; rem[c] stitches still stand in column c
// cell:  null | {k:'b', id, c, n, f, w, t}  bobbin: colour, capacity, frozen count, wrapped, tied partner (-1 none)
//             | {k:'x', d, q}             box: direction 0 up 1 right 2 down 3 left, queue of bobbins
// a bobbin with `o` was beside a space a pick made, before a box filled it again: free for good

export const DIRS = [[-1, 0], [0, 1], [1, 0], [0, -1]];
export const HELPERS = { undo: 3, slot: 1, any: 1 };
/** From this level on, the picture may be turned once. */
export const TURN_FROM = 6;
export const turnsFor = (level) => level.turns ?? (level.level >= TURN_FROM ? 1 : 0);

const copyBob = (b) => ({ ...b });
export const copyCell = (x) => (x == null ? null : x.k === 'x' ? { k: 'x', d: x.d, q: x.q.map(copyBob) } : { ...x });

export function neighbour(cols, rows, i, d) {
  const r = Math.floor(i / cols) + DIRS[d][0], c = (i % cols) + DIRS[d][1];
  return r >= 0 && r < rows && c >= 0 && c < cols ? r * cols + c : -1;
}

// every cell's neighbours, worked out once per board shape (the level search asks millions of times)
const tables = new Map();
function around(cols, rows) {
  const key = cols * 1000 + rows;
  let t = tables.get(key);
  if (!t) {
    t = Array.from({ length: cols * rows }, (_, i) => [0, 1, 2, 3].map((d) => neighbour(cols, rows, i, d)).filter((j) => j >= 0));
    tables.set(key, t);
  }
  return t;
}

/**
 * THE rule of which bobbins are free: in the top row, or touching an empty cell (up, down, left or
 * right), or free once before (`o`). Nothing has to join up with anything.
 */
export function reachable({ cols, rows, cells }) {
  const near = around(cols, rows);
  const out = new Uint8Array(cells.length);
  for (let i = 0; i < cells.length; i++) {
    if (i < cols || cells[i]?.o) out[i] = 1;
    if (!cells[i]) for (const j of near[i]) out[j] = 1;
  }
  return out;
}

/** The bobbins at `list` leave the board: take(), the bots and the level layout all go through here. */
export function lift(s, list, events) {
  for (const j of list) {
    s.cells[j] = null;
    s.taken++;
  }
  return tidy(s, events, true);
}

/**
 * Boxes push, boxes empty, frozen thaw, wrapped show. Returns reachable() if it had to work it out.
 * `picked` says a pick made the space: what touches it stays free for good when a box fills it again.
 * Setting up a board, or a new row of one, frees nothing that way.
 */
export function tidy(s, events, picked = false) {
  for (let moved = true; moved;) {
    moved = false;
    for (let i = 0; i < s.cells.length; i++) {
      const x = s.cells[i];
      if (!x || x.k !== 'x') continue;
      const to = neighbour(s.cols, s.rows, i, x.d);
      if (to >= 0 && !s.cells[to] && x.q.length) {
        if (picked) for (const j of around(s.cols, s.rows)[to]) if (s.cells[j]?.k === 'b') s.cells[j].o = true;
        const b = x.q.shift();
        s.cells[to] = b;
        events?.push({ t: 'push', from: i, to, id: b.id, left: x.q.length });
        moved = true;
      }
      if (!x.q.length) {
        s.cells[i] = null;
        events?.push({ t: 'boxgone', cell: i });
        moved = true;
      }
    }
  }
  let open = null;
  for (let i = 0; i < s.cells.length; i++) {
    const x = s.cells[i];
    if (!x || x.k !== 'b') continue;
    if (x.f && s.taken >= x.f) { x.f = 0; events?.push({ t: 'thaw', cell: i }); }
    if (x.w && !x.f && (open ||= reachable(s))[i]) { x.w = false; events?.push({ t: 'reveal', cell: i }); }
  }
  return open;
}

// how many stitches of one colour start at each place, going up
const runsOf = new WeakMap();
export function runs(grid, w) {
  let out = runsOf.get(grid);
  if (!out) {
    out = new Uint8Array(grid.length);
    for (let i = 0; i < grid.length; i++) out[i] = i >= w && grid[i - w] === grid[i] ? Math.min(255, out[i - w] + 1) : 1;
    runsOf.set(grid, out);
  }
  return out;
}

// scratch for wind(): for each colour and height, a bit for every column of that height showing that colour
const HEIGHTS = 256, WORDS = 4; // grids up to 255 tall and 128 wide
const buckets = new Int32Array(32 * HEIGHTS * WORDS);
const top = new Int32Array(32); // the tallest height that may hold a column, per colour
const held = new Int32Array(32); // how many columns are waiting, per colour
const order = []; // racked slots, oldest first

/**
 * Wind every loose stitch that some racked bobbin wants, until nothing moves. THE rule:
 * it goes in rounds; in each, every unfilled bobbin, oldest first, takes one stitch from the tallest
 * column whose bottom stitch is its colour, the leftmost of them on a tie. Because full bobbins
 * stop, the order matters, so it is exact. Mutates rem and rack, and returns the stitches wound.
 * With `events` each stitch is reported; the result is the same either way.
 */
export function wind(grid, w, rem, rack, events) {
  let wanted = 0; // a bit per racked colour
  order.length = 0;
  for (let i = 0; i < rack.length; i++) {
    const b = rack[i];
    if (!b) continue;
    wanted |= 1 << b.c;
    let k = order.length;
    while (k && rack[order[k - 1]].age > b.age) { order[k] = order[k - 1]; k--; }
    order[k] = i;
  }
  if (!wanted) return 0;
  top.fill(0);
  held.fill(0);
  // a column whose colour has no bobbin is out for good: the rack only empties
  for (let col = 0; col < w; col++) {
    const height = rem[col];
    if (!height) continue;
    const colour = grid[(height - 1) * w + col];
    if (!(wanted & (1 << colour))) continue;
    buckets[(colour * HEIGHTS + height) * WORDS + (col >>> 5)] |= 1 << (col & 31);
    held[colour]++;
    if (height > top[colour]) top[colour] = height;
  }
  const words = (w + 31) >>> 5;
  let wound = 0;
  for (let moved = true; moved;) {
    moved = false;
    for (let k = 0; k < order.length; k++) {
      const slot = order[k], b = rack[slot];
      if (!b || !held[b.c]) continue;
      let height = top[b.c], col = -1;
      for (; height > 0; height--) {
        const at = (b.c * HEIGHTS + height) * WORDS;
        for (let j = 0; j < words; j++) {
          const bits = buckets[at + j];
          if (!bits) continue;
          const low = bits & -bits;
          buckets[at + j] = bits ^ low;
          col = j * 32 + 31 - Math.clz32(low);
          break;
        }
        if (col >= 0) break;
      }
      top[b.c] = height;
      held[b.c]--;
      const r = height - 1;
      rem[col] = r;
      b.left--;
      wound++;
      moved = true;
      events?.push({ t: 'wind', r, c: col, id: b.id, slot, left: b.left });
      if (r) {
        const next = grid[(r - 1) * w + col];
        if (wanted & (1 << next)) {
          buckets[(next * HEIGHTS + r) * WORDS + (col >>> 5)] |= 1 << (col & 31);
          held[next]++;
          if (r > top[next]) top[next] = r;
        }
      }
      if (!b.left) {
        rack[slot] = null;
        events?.push({ t: 'full', id: b.id, slot });
      }
    }
  }
  // leave the scratch clean: any bit still set belongs to a column at its present height
  for (let col = 0; col < w; col++) if (rem[col]) buckets[(grid[(rem[col] - 1) * w + col] * HEIGHTS + rem[col]) * WORDS + (col >>> 5)] &= ~(1 << (col & 31));
  return wound;
}

/**
 * A quarter turn of everything still standing, 'R' clockwise or 'L', and then every column drops to
 * the new bottom. Turned right, the old right edge becomes the bottom and the old bottom row the left
 * column. No stitch is made or lost. Returns a new { grid, w, h, rem }.
 */
export function rotate(grid, w, h, rem, dir) {
  const right = dir === 'R';
  const out = new Array(w * h).fill(0), stand = new Array(h).fill(0);
  // an old row, counted as it shows (the picture rests on the bottom), becomes a new column
  for (let y = 0; y < h; y++) {
    const x = right ? h - 1 - y : y;
    let n = 0;
    for (let k = 0; k < w; k++) {
      const c = right ? k : w - 1 - k;
      const row = y - (h - rem[c]);
      if (row >= 0) out[n++ * h + x] = grid[row * w + c];
    }
    stand[x] = n;
  }
  return { grid: out, w: h, h: w, rem: stand };
}

export function createState(level) {
  const s = {
    w: level.w, h: level.h, grid: level.grid, base: level.grid, turns: turnsFor(level), cols: level.cols, rows: level.rows,
    cells: level.cells.map(copyCell),
    rem: new Array(level.w).fill(level.h),
    rack: new Array(level.slots || 7).fill(null),
    taken: 0, age: 0,
    total: level.cells.reduce((n, x) => n + (!x ? 0 : x.k === 'x' ? x.q.length : 1), 0),
    helpers: { ...HELPERS },
    history: [],
  };
  tidy(s);
  return s;
}

const freeSlots = (s) => s.rack.reduce((n, b) => n + (b ? 0 : 1), 0);

/** The cells a tap on `i` would take, or null. `any` ignores reachability (never frozen). */
export function group(s, i, { any = false } = {}, open = null) {
  const x = s.cells[i];
  if (!x || x.k !== 'b' || x.f) return null;
  let list = [i];
  if (x.t >= s.cells.length) return null; // its partner has not come up into view
  if (x.t >= 0) {
    const y = s.cells[x.t];
    if (y && y.k === 'b' && y.t === i) {
      if (y.f) return null;
      list = i < x.t ? [i, x.t] : [x.t, i];
    }
  }
  if (freeSlots(s) < list.length) return null;
  if (!any) {
    open ||= reachable(s);
    if (list.some((j) => !open[j])) return null;
  }
  return list;
}
export const canTake = (s, i, opts) => !isWon(s) && group(s, i, opts) !== null;

// `ext` is how the scarf plugs in: its own winding, its own snapshot, and no end
export const isWon = (s) => !s.ext && s.rem.every((n) => n === 0);

export function legalTakes(s, opts) {
  const open = reachable(s), out = [];
  for (let i = 0; i < s.cells.length; i++) {
    const g = group(s, i, opts, open);
    if (g && g[0] === i) out.push(i);
  }
  return out;
}

/** 'won', 'jammed' (nothing can be taken: every slot held, or no legal tap) or 'playing'. */
export function status(s) {
  if (isWon(s)) return 'won';
  return legalTakes(s).length ? 'playing' : 'jammed';
}

export const canTurn = (s) => s.turns > 0 && !isWon(s);
/** Is there anything to lose by starting `level` again? A bobbin taken, or the picture turned. */
export const started = (s, level) => s.taken > 0 || (!s.ext && s.turns < turnsFor(level));

/**
 * Turn the picture. It needs no slot; whatever is racked winds from the new bottom at once.
 * The events are the turn itself (with the fallen picture, before any winding), then the winding.
 */
export function turn(s, dir, { record = true, quiet = false } = {}) {
  if (!canTurn(s) || (dir !== 'L' && dir !== 'R')) return null;
  if (record) remember(s);
  Object.assign(s, rotate(s.grid, s.w, s.h, s.rem, dir));
  s.turns--;
  const events = [{ t: 'turn', dir, w: s.w, h: s.h, grid: s.grid, rem: s.rem.slice() }];
  settle(s, quiet ? undefined : events);
  const end = status(s);
  if (end !== 'playing') events.push({ t: end });
  return events;
}

/** Would turning get a stuck game moving: a tap opened, or anything wound? */
export function turnHelps(s, dir) {
  if (!canTurn(s)) return false;
  const after = { ...s, ...rotate(s.grid, s.w, s.h, s.rem, dir), rack: s.rack.map((b) => b && { ...b }) };
  return wind(after.grid, after.w, after.rem, after.rack) > 0 || legalTakes(after).length > 0;
}

/** One step of a solution: a cell to tap, or 'L' or 'R'. */
export const play = (s, move, opts) => (typeof move === 'string' ? turn(s, move, opts) : take(s, move, opts));

function remember(s) {
  s.history.push(snapshot(s));
  if (s.history.length > HELPERS.undo) s.history.shift();
}

export function snapshot(s) {
  return s.ext ? s.ext.snapshot(s) : {
    grid: s.grid, w: s.w, h: s.h, turns: s.turns, cells: s.cells.map(copyCell), rem: s.rem.slice(), rack: s.rack.map((b) => b && { ...b }),
    taken: s.taken, age: s.age, any: s.helpers.any,
  };
}

/** Everything that follows from the rack's contents: wind, then report the end. */
export function settle(s, events) {
  if (s.ext) s.ext.settle(s, events);
  else wind(s.grid, s.w, s.rem, s.rack, events);
  return events;
}

/**
 * Take the bobbin at cell i (and its tied partner). Returns the events in order, or null if illegal.
 * opts.any spends the "take any bobbin" helper, only when it is actually needed.
 * opts.record false skips the undo snapshot, opts.quiet the stitch-by-stitch events (the level search).
 */
export function take(s, i, { any = false, record = true, quiet = false } = {}) {
  if (isWon(s)) return null;
  let list = group(s, i);
  let spent = false;
  if (!list && any && s.helpers.any > 0) { list = group(s, i, { any: true }); spent = !!list; }
  if (!list) return null;
  if (record) remember(s);
  if (spent) s.helpers.any--;
  const events = [];
  for (const j of list) {
    const x = s.cells[j];
    const slot = s.rack.indexOf(null);
    s.rack[slot] = { id: x.id, c: x.c, n: x.n, left: x.n, age: s.age++ };
    events.push({ t: 'take', cell: j, slot, id: x.id, c: x.c, n: x.n });
  }
  lift(s, list, events);
  settle(s, quiet ? undefined : events);
  const end = status(s);
  if (end !== 'playing') events.push({ t: end });
  return events;
}

export const canUndo = (s) => s.helpers.undo > 0 && s.history.length > 0;

export function undo(s) {
  if (!canUndo(s)) return false;
  const { any, rack, ...was } = s.history.pop();
  const extra = s.rack.length;
  s.helpers.undo--;
  s.helpers.any = any;
  Object.assign(s, was);
  s.rack = rack;
  while (s.rack.length < extra) s.rack.push(null); // an added slot stays added
  return true;
}

export function addSlot(s) {
  if (s.helpers.slot <= 0 || isWon(s)) return false;
  s.helpers.slot--;
  s.rack.push(null);
  return true;
}

/** Which helpers could get a jammed game moving again. */
export function offers(s) {
  const out = [];
  if (canUndo(s)) out.push('undo');
  if (s.helpers.slot > 0 && legalTakes({ ...s, rack: [...s.rack, null] }).length) out.push('slot');
  if (s.helpers.any > 0 && legalTakes(s, { any: true }).length) out.push('any');
  if (turnHelps(s, 'L') || turnHelps(s, 'R')) out.push('turn');
  return out;
}

const text = (grid) => grid.map((c) => c.toString(36)).join('');
const cellsOf = (str) => Array.from(str, (c) => parseInt(c, 36));

/** Plain data for storage; restore() needs the same level. A turned picture goes in as one string. */
export function serialise(s) {
  const pack = ({ grid, ...rest }) => (grid === s.base ? rest : { ...rest, grid: text(grid) });
  return { ...pack(snapshot(s)), helpers: { ...s.helpers }, history: s.history.map(pack) };
}
export function restore(level, data) {
  const s = createState(level);
  if (!data || data.rem?.length !== (data.w ?? level.w) || data.cells?.length !== level.cells.length) return s;
  // saves from before there were turns have none of grid, w, h or turns
  const unpack = (d) => ({ ...d, w: d.w ?? level.w, h: d.h ?? level.h, turns: d.turns ?? s.turns, grid: d.grid ? cellsOf(d.grid) : level.grid });
  const now = unpack(data);
  for (const k of ['grid', 'w', 'h', 'turns', 'cells', 'rem', 'rack', 'taken', 'age']) s[k] = now[k];
  s.helpers = { ...data.helpers };
  s.history = (data.history || []).map(unpack);
  return s;
}
