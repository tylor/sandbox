// Pure: the pixels of a cropped photograph to a grid of stitches in a handful of colours, and from
// that grid to a level. Judged by likeness first. No DOM, so it runs in the worker and under Node.
import { PAINTS } from '../js/patterns.js';
import { APART, deltaE, absorbSpecks, floorShare, measure } from './picture.js';
import { makeLevel } from './levels.js';

export const SAMPLES_EACH_WAY = 4; // pixels handed in per stitch, each way
export const MOST = 9; // one mark per colour, and seven slots to play them in
const FEWEST = 6;
// shares of neighbours that differ
const BUSIEST = 0.36; // more than this is calmed
const BARE = 0.035; // less than this is a blank wall, and is striped

/* ---------- colour ---------- */

const linear = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const LINEAR = Array.from({ length: 256 }, (_, v) => linear(v));
const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
const back = (t) => (t ** 3 > 0.008856 ? t ** 3 : (t - 16 / 116) / 7.787);
function toLab(r, g, b) {
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
const labOfHex = (h) => toLab(...[1, 3, 5].map((i) => LINEAR[parseInt(h.slice(i, i + 2), 16)]));
/** Back to a paint a screen can show: out-of-range channels are clipped. */
export function hexOfLab([L, a, b]) {
  const fy = (L + 16) / 116, x = back(fy + a / 500) * 0.95047, y = back(fy), z = back(fy - b / 200) * 1.08883;
  return '#' + [3.2406 * x - 1.5372 * y - 0.4986 * z, -0.9689 * x + 1.8758 * y + 0.0415 * z, 0.0557 * x - 0.204 * y + 1.057 * z]
    .map((v) => Math.max(0, Math.min(1, v)))
    .map((v) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)).toString(16).padStart(2, '0')).join('').toUpperCase();
}
// light and dark carry a face more than hue does
const far = (p, q) => (1.25 * (p[0] - q[0])) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;

/* ---------- one colour a stitch ---------- */

/** Each value's mean over a square `r` stitches each way. */
function mean(list, gw, gh, r) {
  const W = gw + 1, sum = new Float64Array(W * (gh + 1));
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) sum[(y + 1) * W + x + 1] = list[y * gw + x] + sum[y * W + x + 1] + sum[(y + 1) * W + x] - sum[y * W + x];
  return list.map((_, i) => {
    const x = i % gw, y = (i / gw) | 0, a = Math.max(0, x - r), b = Math.min(gw, x + r + 1), c = Math.max(0, y - r), d = Math.min(gh, y + r + 1);
    return (sum[d * W + b] - sum[c * W + b] - sum[d * W + a] + sum[c * W + a]) / ((b - a) * (d - c));
  });
}

/**
 * `px` is RGBA, gw*4 by gh*4. A stitch across an edge takes the side that has more of it, except that
 * a thin bright line in dark surroundings (a road marking, a wire) is kept though it has the less.
 */
export function sample(px, gw, gh, S = SAMPLES_EACH_WAY) {
  const out = new Array(gw * gh), thin = [], lab = new Array(S * S);
  const average = (list, k) => list.reduce((a, v) => a + v[k], 0) / list.length;
  const colour = (list) => [average(list, 0), average(list, 1), average(list, 2)];
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      for (let j = 0; j < S; j++) {
        for (let i = 0; i < S; i++) {
          const at = ((y * S + j) * gw * S + x * S + i) * 4;
          lab[j * S + i] = toLab(LINEAR[px[at]], LINEAR[px[at + 1]], LINEAR[px[at + 2]]);
        }
      }
      const mid = average(lab, 0);
      let side = lab;
      const high = lab.filter((v) => v[0] > mid), low = lab.filter((v) => v[0] <= mid);
      if (high.length && low.length && average(high, 0) - average(low, 0) > 22) {
        side = high.length > low.length ? high : low;
        if (side === low && high.length >= lab.length / 8 && average(low, 0) < 32) thin.push([y * gw + x, colour(high)]);
      }
      out[y * gw + x] = colour(side);
    }
  }
  const around = thin.length && mean(out.map((v) => v[0]), gw, gh, 3);
  for (const [i, v] of thin) if (around[i] < 30) out[i] = v;
  return out;
}

/** A gentle lift: the darkest and lightest pushed apart, and colour made a little surer of itself. */
export function lift(stitches) {
  const light = stitches.map((v) => v[0]).sort((a, b) => a - b);
  const lo = light[Math.floor(light.length * 0.02)], hi = light[Math.ceil(light.length * 0.98) - 1];
  const gain = hi - lo > 4 ? Math.min(1.5, Math.max(1, 80 / (hi - lo))) : 1;
  const mid = (lo + hi) / 2, to = mid + (52 - mid) * (gain > 1 ? 0.3 : 0);
  const stretched = stitches.map(([L, a, b]) => [Math.max(4, Math.min(97, to + (L - mid) * gain)), a * 1.22, b * 1.22]);
  // a dim picture has its shadows opened, or the dark half of it would all be one black
  const median = stretched.map((v) => v[0]).sort((a, b) => a - b)[stitches.length >> 1];
  const gamma = Math.max(0.68, Math.min(1, Math.log(0.46) / Math.log(median / 100)));
  return gamma < 1 ? stretched.map(([L, a, b]) => [100 * (L / 100) ** gamma, a, b]) : stretched;
}

/**
 * Shadows opened where a whole neighbourhood is dark, with more contrast inside them, so that hills
 * against a hillside stay two things. Blacks stay black, and light places are left alone.
 */
export function openShadows(s, gw, gh) {
  const about = mean(s.map((v) => v[0]), gw, gh, 7);
  return s.map(([L, a, b], i) => {
    const dark = Math.max(0, Math.min(1, (45 - about[i]) / 30));
    const up = dark * (12 * Math.min(1, L / 8) + 0.4 * (L - about[i]));
    return [Math.max(0, Math.min(97, L + up)), a * (1 + 0.25 * dark), b * (1 + 0.25 * dark)];
  });
}

/** Each stitch averaged with the neighbours much like it: grain goes, edges stay. */
function smooth(s, gw, gh) {
  for (let pass = 0; pass < 2; pass++) {
    s = s.map((v, i) => {
      const x = i % gw, y = (i / gw) | 0;
      let L = 0, a = 0, b = 0, n = 0;
      for (let j = Math.max(0, y - 1); j <= Math.min(gh - 1, y + 1); j++) for (let k = Math.max(0, x - 1); k <= Math.min(gw - 1, x + 1); k++) {
        const o = s[j * gw + k];
        if (far(v, o) < 100) { L += o[0]; a += o[1]; b += o[2]; n++; }
      }
      return [L / n, a / n, b / n];
    });
  }
  return s;
}

/** How much each stitch matters: the middle, edges and strong colour count for more than broad ground. */
function weigh(s, gw, gh) {
  return s.map((v, i) => {
    const x = i % gw, y = (i / gw) | 0;
    const centre = Math.exp(-(((x / gw - 0.5) / 0.3) ** 2 + ((y / gh - 0.45) / 0.3) ** 2));
    let edge = 0, n = 0;
    for (const j of [x ? i - 1 : -1, x < gw - 1 ? i + 1 : -1, i - gw, i + gw]) {
      if (j < 0 || j >= s.length) continue;
      edge += Math.sqrt(far(v, s[j]));
      n++;
    }
    return 0.35 + 1.3 * centre + Math.min(1, edge / n / 22) + Math.min(0.5, Math.hypot(v[1], v[2]) / 120);
  });
}

/* ---------- choosing the colours ---------- */

/** The set of the game's own paints that, between them, comes nearest the whole crop. */
function fromPaints(s, weight) {
  const all = PAINTS.map((p) => ({ ...p, lab: labOfHex(p.hex) }));
  const apart = all.map((p) => all.map((q) => deltaE(p.hex, q.hex) >= APART));
  const cost = all.map((p) => Float32Array.from(s, (v, i) => Math.sqrt(far(v, p.lab)) * weight[i]));
  const total = (set) => {
    let sum = 0;
    for (let i = 0; i < s.length; i++) {
      let best = Infinity;
      for (const c of set) if (cost[c][i] < best) best = cost[c][i];
      sum += best;
    }
    return sum;
  };
  const allowed = (set, c, skip = -1) => !set.includes(c) && set.every((o, k) => k === skip || apart[o][c]);
  const set = [];
  let now = Infinity;
  while (set.length < MOST) {
    let pick = -1, value = Infinity;
    for (let c = 0; c < all.length; c++) {
      if (!allowed(set, c)) continue;
      const t = total([...set, c]);
      if (t < value) { value = t; pick = c; }
    }
    if (pick < 0 || (set.length >= FEWEST && now - value < now * 0.006)) break;
    set.push(pick);
    now = value;
  }
  // the first chosen were chosen without knowing the rest: try each again
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < set.length; k++) {
      for (let c = 0; c < all.length; c++) {
        if (!allowed(set, c, k)) continue;
        const tried = set.map((o, i) => (i === k ? c : o)), t = total(tried);
        if (t < now - 1e-6) { set[k] = c; now = t; }
      }
    }
  }
  return set.map((c) => ({ id: all[c].id, name: all[c].name, hex: all[c].hex }));
}

/** Colours drawn from the photo itself, then eased apart until any two make bobbins you can tell. */
function fromPhoto(s, weight) {
  const centres = [];
  const near = new Float64Array(s.length).fill(Infinity);
  let first = 0;
  for (let i = 1; i < s.length; i++) if (weight[i] > weight[first]) first = i;
  for (let next = first; centres.length < MOST + 1;) {
    centres.push(s[next].slice());
    let top = -1;
    for (let i = 0; i < s.length; i++) {
      near[i] = Math.min(near[i], far(s[i], centres[centres.length - 1]));
      // far from every centre so far, and worth something
      const v = Math.min(near[i], 2500) * weight[i];
      if (v > top) { top = v; next = i; }
    }
    if (top < 1) break;
  }
  let mass = [];
  for (let pass = 0; pass < 12; pass++) {
    const sum = centres.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < s.length; i++) {
      let best = 0, d = Infinity;
      for (let c = 0; c < centres.length; c++) { const e = far(s[i], centres[c]); if (e < d) { d = e; best = c; } }
      const t = sum[best], w = weight[i];
      t[0] += s[i][0] * w; t[1] += s[i][1] * w; t[2] += s[i][2] * w; t[3] += w;
    }
    sum.forEach((t, c) => { if (t[3]) centres[c] = [t[0] / t[3], t[1] / t[3], t[2] / t[3]]; });
    mass = sum.map((t) => t[3]);
  }
  let list = centres.map((lab, i) => ({ lab, mass: mass[i] })).filter((c) => c.mass > 0);
  const gap = (a, b) => deltaE(hexOfLab(a.lab), hexOfLab(b.lab));
  const closest = () => {
    let pair = null, d = Infinity;
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const g = gap(list[i], list[j]); if (g < d) { d = g; pair = [i, j]; } }
    return { pair, d };
  };
  const merge = ([i, j]) => {
    const a = list[i], b = list[j], m = a.mass + b.mass;
    list[i] = { lab: a.lab.map((v, k) => (v * a.mass + b.lab[k] * b.mass) / m), mass: m };
    list.splice(j, 1);
  };
  while (list.length > MOST) merge(closest().pair);
  // a muted photo's colours are pushed apart rather than lost; near twins are made one
  for (let turn = 0; turn < 60; turn++) {
    const { pair, d } = closest();
    if (!pair || d >= APART + 0.5) break;
    if (d < 9 || (turn > 40 && list.length > FEWEST - 1)) { merge(pair); continue; }
    const [a, b] = pair.map((i) => list[i]);
    let dir = a.lab.map((v, k) => v - b.lab[k]);
    // mostly by lightness, which keeps the hues true
    dir[0] *= 2;
    const len = Math.hypot(...dir) || 1;
    const step = APART + 2 - d;
    for (const [c, sign, other] of [[a, 1, b], [b, -1, a]]) {
      const share = other.mass / (a.mass + b.mass);
      c.lab = c.lab.map((v, k) => v + (sign * dir[k] * step * share) / len);
      c.lab = labOfHex(hexOfLab(c.lab));
    }
  }
  while (list.length > 1 && closest().d < APART) merge(closest().pair);
  return named(list.map((c) => hexOfLab(c.lab)));
}

/** Each colour borrows the nearest paint's name (and id, for the tin's tint), made unique. */
function named(hexes) {
  const seen = new Map();
  return hexes.map((hex) => {
    const paint = PAINTS.reduce((a, b) => (deltaE(b.hex, hex) < deltaE(a.hex, hex) ? b : a));
    const n = (seen.get(paint.id) || 0) + 1;
    seen.set(paint.id, n);
    return { id: paint.id, name: n > 1 ? `${paint.name} ${n}` : paint.name, hex };
  });
}

/* ---------- laying the stitches ---------- */

/** The nearest colour, never mixed with another: dots laid over a picture read as a fault. */
function assign(s, labs) {
  return Uint8Array.from(s, (v) => {
    let best = 0, d = Infinity;
    for (let c = 0; c < labs.length; c++) {
      const e = far(v, labs[c]);
      if (e < d) { d = e; best = c; }
    }
    return best;
  });
}

/** The commonest colour about each stitch: takes the fizz out of a noisy photo. */
function calm(cells, gw, gh) {
  const out = cells.slice(), count = new Uint8Array(16);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    count.fill(0);
    for (let j = Math.max(0, y - 1); j <= Math.min(gh - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(gw - 1, x + 1); i++) count[cells[j * gw + i]]++;
    let best = cells[y * gw + x];
    for (let c = 0; c < 16; c++) if (count[c] > count[best]) best = c;
    out[y * gw + x] = best;
  }
  return out;
}

/** Colours too scarce to fill a bobbin join the nearest one that is not. */
function gather(cells, palette) {
  for (;;) {
    const count = new Array(palette.length).fill(0);
    for (const c of cells) count[c]++;
    let least = 0;
    for (let c = 1; c < palette.length; c++) if (count[c] < count[least]) least = c;
    if (palette.length < 2 || count[least] >= cells.length * floorShare(cells.length)) return { cells, palette };
    let to = -1;
    for (let c = 0; c < palette.length; c++) if (c !== least && (to < 0 || deltaE(palette[c].hex, palette[least].hex) < deltaE(palette[to].hex, palette[least].hex))) to = c;
    cells = cells.map((c) => { const next = c === least ? to : c; return next > least ? next - 1 : next; });
    palette = palette.filter((_, i) => i !== least);
  }
}

/**
 * A plain wall would be one long pull: its broad patches are given knitted stripes. One colour alone
 * is first given two near shades of paint to stripe with; two or more stripe each other.
 */
function weave(cells, palette, gw, gh) {
  const list = palette.slice();
  if (list.length < 2) {
    for (const paint of [...PAINTS].sort((a, b) => deltaE(a.hex, list[0].hex) - deltaE(b.hex, list[0].hex))) {
      if (list.length >= 3) break;
      if (list.every((p) => p.id !== paint.id && deltaE(p.hex, paint.hex) >= APART)) list.push({ id: paint.id, name: paint.name, hex: paint.hex });
    }
  }
  const others = list.map((p, i) => list.map((_, c) => c).filter((c) => c !== i).sort((a, b) => deltaE(list[a].hex, p.hex) - deltaE(list[b].hex, p.hex)));
  const out = cells.slice(), alone = palette.length < 2;
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const c = cells[y * gw + x];
    let broad = true;
    for (let j = y - 2; !alone && j <= y + 2 && broad; j++) for (let i = x - 2; i <= x + 2; i++) {
      if (i >= 0 && i < gw && j >= 0 && j < gh && cells[j * gw + i] !== c) { broad = false; break; }
    }
    const at = (x + y) % 14;
    if (broad && at < 3) out[y * gw + x] = others[c][0];
    else if (broad && alone && at >= 7 && at < 10) out[y * gw + x] = others[c][1]; // one stripe is enough where the picture has two
  }
  return { cells: out, palette: list };
}

export const chooseColours = (s, gw, gh, look) => (look === 'photo' ? fromPhoto : fromPaints)(s, weigh(s, gw, gh));

/**
 * px (RGBA, 4 pixels a stitch each way) to { cells, palette }. With `palette` given the colours are
 * not chosen again: that is the quick path while the picture is being dragged.
 */
export function stitch(px, gw, gh, { look = 'photo', palette = null, samples = SAMPLES_EACH_WAY } = {}) {
  const s = smooth(openShadows(lift(sample(px, gw, gh, samples)), gw, gh), gw, gh);
  const colours = palette || chooseColours(s, gw, gh, look);
  const labs = colours.map((p) => labOfHex(p.hex));
  // moving: no tidying, to keep up with a finger
  if (palette) return { cells: assign(s, labs), palette };
  let cells = absorbSpecks(assign(s, labs), gw, gh);
  for (let pass = 0; pass < 3 && measure(cells, gw, gh).edges > BUSIEST; pass++) cells = absorbSpecks(calm(cells, gw, gh), gw, gh);
  let out = gather(cells, colours);
  // one colour, or hardly any change of colour anywhere: stripes, or it would not be a puzzle
  if (out.palette.length < 2) out = gather(assign(s, labs), colours);
  if (out.palette.length < 2 || measure(out.cells, gw, gh).edges < BARE) out = gather(...Object.values(weave(out.cells, out.palette, gw, gh)));
  return { cells: out.cells, palette: out.palette };
}

/* ---------- and a level of it ---------- */

export const PHOTO_AIM = 0.4;
const hash = (cells) => cells.reduce((h, c) => Math.imul(h ^ c, 16777619) >>> 0, 2166136261);

const LADDER = [[8, PHOTO_AIM], [6, 0.55], [2, 0.75]]; // [whose obstacles, share of simple players through]

// A picture of a few broad colours nearly plays itself. It is made harder by the board, never by
// adding to the picture: more ice, rope and wrapping, then a shorter rack, then smaller bobbins.
const EASIEST = 0.75; // no more simple players than this should get through
const ICED = { frozen: 30, tied: 6, wrapped: 20, boxes: 8 };
const SMALL = { lo: 45, hi: 70, typical: 56 };
const STIFFER = [{ ...ICED, slots: 5 }, { slots: 4 }, { ...ICED, slots: 5, cap: SMALL }, { ...ICED, slots: 4 }, { ...ICED, slots: 4, cap: SMALL }];

/** `made` if it is hard enough, else the first stiffer board that is, or failing that the hardest. */
function stiffen(made, input, seed) {
  let best = made;
  for (let turn = 0; turn < 2 && best.bots > EASIEST; turn++) {
    for (const tune of STIFFER) {
      try {
        const tried = makeLevel({ ...input, seed: seed + turn, aim: PHOTO_AIM, tune });
        if (tried.bots < best.bots) best = tried;
      } catch { /* no fair board this stiff */ }
      if (best.bots <= EASIEST) break;
    }
  }
  return best;
}

/**
 * A level on this grid, about as hard as a middling one, leaning with `heat`. If no board is fair it
 * asks for fewer obstacles, and if a picture is too tangled even then, it is calmed and given a
 * colour fewer until one is: every picture ends up playable.
 */
export function makePhotoLevel({ grid, palette, heat = 0 }) {
  const seed = 1 + (hash(grid.cells) % 1e9);
  let { w, h, cells } = grid, colours = palette, problem = null;
  for (let round = 0; round < 8; round++) {
    for (const [level, aim] of LADDER) {
      try {
        const input = { grid: { w, h, cells }, palette: colours, level, heat };
        return stiffen(makeLevel({ ...input, seed, aim }), input, seed);
      } catch (err) {
        problem = err;
      }
    }
    cells = absorbSpecks(calm(Uint8Array.from(cells), w, h), w, h, 4 + round);
    const count = colours.map(() => 0);
    for (const c of cells) count[c]++;
    if (colours.length > 4) {
      // the scarcest goes: a share it cannot have makes gather fold it away
      const least = count.indexOf(Math.min(...count));
      let to = -1;
      for (let c = 0; c < colours.length; c++) if (c !== least && (to < 0 || deltaE(colours[c].hex, colours[least].hex) < deltaE(colours[to].hex, colours[least].hex))) to = c;
      cells = cells.map((c) => { const next = c === least ? to : c; return next > least ? next - 1 : next; });
      colours = colours.filter((_, i) => i !== least);
    }
    ({ cells, palette: colours } = gather(cells, colours));
  }
  throw problem;
}
