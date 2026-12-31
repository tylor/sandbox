// Pure: the winding as the player watches it. engine.js has already decided where everything ends up
// (a target height for every column, a target count for every bobbin); this walks there at a steady
// pace, one stitch at a time. It cannot stall: any column still above its target shows a colour that
// some bobbin still wants, because every stitch the engine took was counted to a bobbin of its colour.

import { landed, BAND, W } from './scarf.js';

export const RATE = 11; // stitches a second, per bobbin
export const FINALE = 4; // once the last bobbin is taken

/**
 * The scarf, watched: columns are what each has given up (t), and rows land by what has been seen to
 * wind. rem[c] is the standing height, as for a picture, so the drawing is the same.
 */
export function createScarfSim(yarn) {
  return { w: W, yarn, t: new Array(W).fill(0), want: new Array(W).fill(0), wound: 0, L: landed(0), rem: new Array(W).fill(landed(0)), bobbins: [], clock: 0, boost: 1, last: false };
}
function raise(sim, rows) {
  for (let c = 0; c < W; c++) sim.rem[c] += rows - sim.L;
  sim.L = rows;
}

export function createSim({ w, h, grid }) {
  return { w, h, grid, rem: new Array(w).fill(h), want: new Array(w).fill(h), bobbins: [], clock: 0, boost: 1, last: false };
}

/** Jump straight to an engine state (first open, undo, restart). */
export function snap(sim, state) {
  if (sim.yarn) {
    sim.t = state.t.slice();
    sim.want = state.t.slice();
    sim.wound = state.wound;
    sim.L = landed(state.wound);
    sim.rem = state.t.map((v) => sim.L - v);
  } else {
    Object.assign(sim, { w: state.w ?? sim.w, h: state.h ?? sim.h, grid: state.grid ?? sim.grid });
    sim.rem = state.rem.slice();
    sim.want = state.rem.slice();
  }
  sim.bobbins = [];
  // oldest first, the order they take their turns in
  for (const b of state.rack.filter(Boolean).sort((a, b) => a.age - b.age)) sim.bobbins.push(fresh(sim, b.id, b.c, b.n, b.left));
  sim.clock = 0;
  sim.boost = 1;
  sim.last = false;
}

const fresh = (sim, id, c, n, left) => ({ id, c, n, left, want: left, wait: 0 });

/** A bobbin reaches the rack. `wait` is the seconds it spends flying there. */
export function arrive(sim, { id, c, n }, wait = 0) {
  const b = fresh(sim, id, c, n, n);
  b.wait = wait;
  sim.bobbins.push(b);
  return b;
}

/** The picture has been turned: take up its new shape, fallen, with nothing yet wound. `wait` covers the show. */
export function turned(sim, { w, h, grid, rem }, wait = 0) {
  Object.assign(sim, { w, h, grid, rem: rem.slice(), want: rem.slice(), clock: 0 });
  for (const b of sim.bobbins) b.wait = Math.max(b.wait, wait);
}

/** Take new targets from the engine; bobbins it has let go of are to be filled completely. */
export function aim(sim, state) {
  sim.want = (sim.yarn ? state.t : state.rem).slice();
  const held = new Map();
  for (const b of state.rack) if (b) held.set(b.id, b.left);
  for (const b of sim.bobbins) b.want = held.get(b.id) ?? 0;
  let waiting = 0;
  for (const x of state.cells) if (x) waiting += x.k === 'x' ? x.q.length : 1;
  sim.last = !sim.yarn && waiting === 0;
}

/** The tallest column whose bottom stitch is this colour and still to be taken; leftmost on a tie. */
function seek(sim, colour) {
  const { w, grid, rem, want } = sim;
  let best = -1, height = 0;
  if (sim.yarn) {
    const { t, L, yarn } = sim;
    let low = Infinity;
    for (let c = 0; c < w; c++) if (t[c] < low && t[c] < want[c] && t[c] < L && yarn.at(t[c], c) === colour) { best = c; low = t[c]; }
    return best;
  }
  for (let c = 0; c < w; c++) {
    if (rem[c] > height && rem[c] > want[c] && grid[(rem[c] - 1) * w + c] === colour) { best = c; height = rem[c]; }
  }
  return best;
}

/**
 * Move time on. Returns the stitches taken: [{ id, c, r, left }]. As in engine.wind(), it goes in
 * rounds: eleven a second, in each of which every bobbin that still needs yarn takes one stitch,
 * oldest first. One clock for all, so that what is watched is the engine's own order.
 */
export function step(sim, dt, out = []) {
  // the only change of pace is the finale
  sim.boost = sim.last ? Math.min(FINALE, sim.boost + dt * 3) : 1;
  for (const b of sim.bobbins) if (b.wait > 0) b.wait -= dt;
  if (!winding(sim)) { sim.clock = 0; return out; }
  sim.clock += RATE * sim.boost * dt;
  for (; sim.clock >= 1; sim.clock--) {
    const before = out.length;
    for (const b of sim.bobbins) {
      if (b.wait > 0 || b.left <= b.want) continue;
      const col = seek(sim, b.c);
      if (col < 0) continue;
      sim.rem[col]--;
      b.left--;
      if (sim.yarn) sim.wound++;
      out.push({ id: b.id, c: col, r: sim.yarn ? sim.t[col]++ : sim.rem[col], left: b.left });
    }
    if (sim.yarn) {
      // earned rows land after a round, as the engine has it; and if a tap made mid-wind has left the
      // show short of yarn the engine has already had, let the next band down
      if (landed(sim.wound) > sim.L) raise(sim, landed(sim.wound));
      else if (out.length === before && winding(sim) && !sim.bobbins.some((b) => b.wait > 0) && sim.want.some((v) => v > sim.L)) raise(sim, sim.L + BAND);
    }
  }
  return out;
}

/** True while something is still to be wound. */
export const winding = (sim) => sim.bobbins.some((b) => b.left > b.want);

/** Take full bobbins off the rack. */
export function release(sim, id) {
  const i = sim.bobbins.findIndex((b) => b.id === id);
  if (i >= 0) sim.bobbins.splice(i, 1);
}
