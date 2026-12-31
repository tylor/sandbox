// A racked bobbin being wound: a round core between two flat discs, and yarn laid on it turn by turn.
// Everything that does not move is painted once and put by; a frame only copies pictures.
import { MARKS, edge, shade, inkOn, light, toward } from './paint.js';
import { NIGHT_RIM, NIGHT_DARK } from './theme.js';

// All lengths are shares of the slot's size u.
const R = 0.45; // the discs
export const SQUASH = 0.28; // how flat a circle looks from here: height over width
const RIM = 0.05; // a disc's thickness
const TOP = -0.37, BASE = 0.36; // the faces of the two discs the eye rests on
const CORE = 0.12;
const STRAND = 0.13; // the yarn's thickness
// three layers: up the core, back down between those turns, and up again
const LAYERS = [{ r: 0.2, turns: 5, up: true }, { r: 0.28, turns: 4, up: false }, { r: 0.355, turns: 5, up: true }];
const TURNS = LAYERS.reduce((a, l) => a + l.turns, 0);

// where the middle of a turn's front sits, from the highest just showing under the top rim to the
// lowest resting on the bottom disc
const HIGH = TOP + R * SQUASH + RIM + STRAND * 0.3;
const LOW = BASE + 0.2 * SQUASH - STRAND * 0.45;
const PITCH = (LOW - HIGH) / 4;

/** Turn `k` of them all: its layer, radius and the height of its front. */
export function turnAt(k) {
  let layer = 0;
  while (k >= LAYERS[layer].turns) k -= LAYERS[layer++].turns;
  const { r, turns, up } = LAYERS[layer];
  const from = turns === 5 ? 0 : 0.5; // the short layer lies in the grooves of the one below
  const front = up ? LOW - (k + from) * PITCH : HIGH + (k + from) * PITCH;
  return { layer, r, front };
}

/** How far the wind has got: whole turns laid, and the share of the one being laid. */
export function laid(done, n) {
  const t = Math.max(0, Math.min(1, done / n)) * TURNS;
  const whole = Math.min(TURNS, Math.floor(t + 1e-9));
  return { whole, part: whole === TURNS ? 0 : t - whole };
}

/**
 * Where the thread meets the yarn: on the turn being laid, `side` of the way round (-1 the left edge,
 * 0 straight in front, 1 the right edge). Its height glides from turn to turn.
 */
export function meet(x, y, u, done, n, side) {
  const t = Math.max(0, Math.min(1, done / n)) * TURNS;
  const k = Math.min(TURNS - 1, Math.floor(t)), a = turnAt(k), b = turnAt(Math.min(TURNS - 1, k + 1));
  const f = Math.max(0, Math.min(1, t - k));
  const r = a.r + (b.r - a.r) * f, front = a.front + (b.front - a.front) * f;
  const s = Math.max(-1, Math.min(1, side));
  // never up under the rim of the top disc, which is lower in front than at the sides
  const out = (r * u) * s, down = front - r * SQUASH * (1 - Math.sqrt(1 - s * s));
  const rim = TOP + SQUASH * Math.sqrt(Math.max(0, R * R - (r * s) ** 2)) + RIM;
  return [x + out, y + Math.max(down, rim + 0.025) * u];
}

/* ---------- pictures painted once ---------- */

const kept = new Map();
/** A picture `w` by `h` (shares of u) about the middle point, painted once for these `key`s. */
function sprite(key, u, scale, w, h, draw) {
  const id = `${key}|${u}|${scale}`;
  let c = kept.get(id);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = Math.ceil(w * u * scale);
  c.height = Math.ceil(h * u * scale);
  c.w = c.width / scale;
  c.h = c.height / scale;
  const g = c.getContext('2d');
  g.scale(scale, scale);
  g.translate(c.w / 2, c.h / 2);
  draw(g);
  if (kept.size > 400) kept.clear();
  kept.set(id, c);
  return c;
}
const put = (g, c, x, y) => g.drawImage(c, x - c.w / 2, y - c.h / 2, c.w, c.h);

const pale = (hex) => light(hex) < 45;
const rimOf = (hex, night) => (night && light(hex) < NIGHT_DARK ? NIGHT_RIM : edge(hex));
// between turns the pale night rim is softened, or a dark spool would look like a wire cage
const groove = (hex, night) => (night && light(hex) < NIGHT_DARK ? toward(NIGHT_RIM, hex, 0.5) : edge(hex));
const lit = (hex) => toward(hex, '#ffffff', pale(hex) ? 0.3 : 0.45);
const dusk = (hex) => (pale(hex) ? toward(hex, '#000000', 0.35) : toward(hex, '#000000', light(hex) > 190 ? 0.17 : 0.27));

/** The front half of a turn of yarn, shaded as a cylinder lit from the upper left, its ends rounded. */
function strand(hex, r, u, scale, night) {
  return sprite(`s${hex}${r}${night}`, u, scale, 2 * r + STRAND + 0.04, 2 * r * SQUASH + STRAND + 0.04, (g) => {
    const rx = r * u, ry = rx * SQUASH, t = STRAND * u;
    const half = (width, style, dy = 0, a = 0, b = Math.PI) => {
      g.lineWidth = width;
      g.strokeStyle = style;
      g.beginPath();
      g.ellipse(0, dy - ry / 2, rx, ry, 0, a, b);
      g.stroke();
    };
    const across = (stops) => {
      const fill = g.createLinearGradient(-rx - t / 2, 0, rx + t / 2, 0);
      for (const [at, colour] of stops) fill.addColorStop(at, colour);
      return fill;
    };
    g.lineCap = 'round';
    // the shadow between this turn and the next
    half(t + 0.9, groove(hex, night), 0.35);
    half(t - 0.5, across([[0, toward(hex, dusk(hex), 0.55)], [0.22, hex], [0.62, hex], [1, dusk(hex)]]));
    g.globalAlpha = 0.85;
    half(t * 0.34, across([[0, lit(hex)], [0.45, lit(hex)], [0.75, hex], [1, dusk(hex)]]), -t * 0.17, Math.PI * 0.07, Math.PI * 0.93);
    g.globalAlpha = 1;
  });
}

/** The top or bottom disc, with the slim edge under its face. */
function disc(hex, u, scale, night, mark, top) {
  return sprite(`d${hex}${night}${mark}${top}`, u, scale, 2 * R + 0.08, 2 * R * SQUASH + 0.42, (g) => {
    const rx = R * u, ry = rx * SQUASH, t = RIM * u, line = rimOf(hex, night);
    const oval = (cy, a, b, fill) => {
      g.fillStyle = fill;
      g.beginPath();
      g.ellipse(0, cy, a, b, 0, 0, 7);
      g.fill();
    };
    g.lineWidth = 1.1;
    g.strokeStyle = line;
    oval(t, rx, ry, pale(hex) ? toward(hex, '#ffffff', 0.1) : shade(hex));
    g.stroke();
    oval(0, rx, ry, hex);
    g.stroke();
    if (!top) return;
    oval(0, u * 0.11, u * 0.11 * SQUASH * 1.15, dusk(hex));
    g.strokeStyle = night ? 'rgba(255,255,255,.4)' : 'rgba(255,255,255,.75)';
    g.lineWidth = Math.max(1.2, u * 0.045);
    g.lineCap = 'round';
    g.beginPath();
    g.ellipse(0, 0, rx * 0.74, ry * 0.68, 0, Math.PI * 1.08, Math.PI * 1.45);
    g.stroke();
    if (mark == null) return;
    const k = u * 0.028;
    g.translate(-u * 0.24 - 5 * k, -u * 0.05 - 5 * k);
    g.scale(k, k);
    g.lineWidth = 1.6;
    g.strokeStyle = inkOn(hex);
    g.stroke(new Path2D(MARKS[mark]));
  });
}

/** The bare core, a round post. */
function post(u, scale) {
  return sprite('core', u, scale, 2 * CORE + 0.04, BASE - TOP + 0.1, (g) => {
    const rx = CORE * u, h = (BASE - TOP) * u;
    const fill = g.createLinearGradient(-rx, 0, rx, 0);
    for (const [at, colour] of [[0, '#D9D3C6'], [0.3, '#FAF7F0'], [1, '#B3AB9A']]) fill.addColorStop(at, colour);
    g.fillStyle = fill;
    g.beginPath();
    g.moveTo(-rx, -h / 2);
    g.lineTo(-rx, h / 2);
    g.ellipse(0, h / 2, rx, rx * SQUASH, 0, Math.PI, 0, true);
    g.lineTo(rx, -h / 2);
    g.fill();
  });
}

/** A soft crescent of shade: under the top disc, or about the foot of the yarn. */
function shadow(r, u, scale, under) {
  return sprite(`h${r}${under}`, u, scale, 2 * r + STRAND + 0.1, 2 * r * SQUASH + 0.24, (g) => {
    const rx = r * u, ry = rx * SQUASH;
    g.lineCap = 'round';
    g.strokeStyle = 'rgb(40,28,8)';
    for (const [width, alpha, dy] of [[0.11, 0.09, 0], [0.06, 0.12, under ? -0.015 : 0]]) {
      g.globalAlpha = alpha;
      g.lineWidth = width * u;
      g.beginPath();
      g.ellipse(0, dy * u, rx, ry, 0, 0.05, Math.PI - 0.05);
      g.stroke();
    }
  });
}

/* ---------- a bobbin, in two goes: the thread is laid between them ---------- */

/** The share of the turn being laid that shows: from where the thread meets it, round both ways. */
function partTurn(g, c, x, y, u, t, part, side) {
  const at = Math.acos(Math.max(-1, Math.min(1, side))), reach = part * Math.PI;
  // where `at` is near an end, all of the reach goes the other way
  let a = at - reach / 2, b = at + reach / 2;
  if (a < 0) { b -= a; a = 0; }
  if (b > Math.PI) { a = Math.max(0, a - (b - Math.PI)); b = Math.PI; }
  const cy = y + (t.front - (t.r * SQUASH) / 2) * u;
  const rx = t.r * u, ry = rx * SQUASH, end = (STRAND / 2) * u + 0.6;
  // the ends of the piece laid so far, on the strand's own middle line
  const tip = (th) => [x + rx * Math.cos(th), y + t.front * u - ry + ry * Math.sin(th)];
  const [x0, y0] = tip(b), [x1, y1] = tip(a);
  g.save();
  g.beginPath();
  const left = b < Math.PI - 0.01 ? x0 : x0 - end, right = a > 0.01 ? x1 : x1 + end;
  g.rect(left, cy - c.h / 2, right - left, c.h);
  // round, where it stops short of the edge
  for (const [px, py] of [[x0, y0], [x1, y1]]) {
    g.moveTo(px + end, py);
    g.arc(px, py, end, 0, 7);
  }
  g.clip();
  put(g, c, x, cy);
  g.restore();
}

/** Bottom disc, core and yarn. */
export function paintBody(g, { x, y, u, hex, done, n, side = -1, night = false, scale = 2 }) {
  const { whole, part } = laid(done, n);
  const turns = [];
  for (let k = 0; k < whole + (part > 0 ? 1 : 0); k++) turns.push({ ...turnAt(k), k });
  put(g, disc(hex, u, scale, night, null, false), x, y + BASE * u);
  const foot = turns.reduce((a, t) => Math.max(a, t.r), CORE);
  put(g, shadow(foot, u, scale, false), x, y + BASE * u);
  put(g, post(u, scale), x, y + ((TOP + BASE) / 2) * u);
  // layer by layer, and in each from the bottom up, so every turn overlaps the one below alike
  turns.sort((a, b) => a.layer - b.layer || b.front - a.front);
  for (const t of turns) {
    const c = strand(hex, t.r, u, scale, night);
    if (t.k < whole) put(g, c, x, y + (t.front - (t.r * SQUASH) / 2) * u);
    else partTurn(g, c, x, y, u, t, part, side);
  }
  // the top disc's shade lies on whatever reaches highest
  const high = turns.reduce((a, t) => (t.front < HIGH + PITCH ? Math.max(a, t.r) : a), CORE);
  put(g, shadow(high, u, scale, true), x, y + (TOP + RIM + 0.015) * u);
}

/** The top disc, over the yarn and any thread. The notch by the hole goes round as it winds. */
export function paintTop(g, { x, y, u, hex, done, mark = null, night = false, still = false, scale = 2 }) {
  put(g, disc(hex, u, scale, night, mark, true), x, y + TOP * u);
  const a = still ? 0.6 : done * 0.55;
  g.fillStyle = rimOf(hex, night);
  g.beginPath();
  g.ellipse(x + Math.cos(a) * u * 0.175, y + TOP * u + Math.sin(a) * u * 0.175 * SQUASH * 1.2, u * 0.034, u * 0.022, 0, 0, 7);
  g.fill();
}
