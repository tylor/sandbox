// Canvas picture and yarn, DOM bobbins. engine.js decides where everything ends up; sim.js walks the
// picture and the rack there in real time, and this draws it.
import { reachable } from './engine.js';
import { createSim, createScarfSim, snap, arrive, aim, step, winding, release, turned } from './sim.js';
import { ROWS, W, TRAY } from './scarf.js';
import { NIGHT_RIM, NIGHT_DARK } from './theme.js';
import { MARKS, edge, shade, inkOn, light, toward } from './paint.js';
import { paintBody, paintTop, meet } from './spool.js';

/* ---------- marks and colour (paint.js) ---------- */

export { MARKS, edge, shade, inkOn };
const dim = (h) => (light(h) < 50 ? toward(h, '#ffffff', 0.12) : toward(h, '#000000', 0.2));

/* ---------- stitches ---------- */

/** One knit "V": two leaning lozenges over a slightly darker valley. */
export function stitchSprite(hex, sx, mark, sy = sx, plain = false) {
  const c = document.createElement('canvas');
  c.width = sx;
  c.height = sy;
  const g = c.getContext('2d');
  g.fillStyle = plain ? hex : shade(hex);
  g.fillRect(0, 0, sx, sy);
  g.fillStyle = hex;
  for (const side of plain ? [] : [-1, 1]) {
    g.beginPath();
    g.ellipse(sx * (0.5 + side * 0.25), sy * 0.48, sx * 0.245, sy * 0.62, side * 0.42, 0, 7);
    g.fill();
  }
  if (mark != null && sx >= 6) {
    g.translate(sx * 0.08, sy * 0.08);
    g.scale(sx * 0.084, sy * 0.084);
    g.strokeStyle = inkOn(hex);
    g.lineWidth = 1.5;
    g.stroke(new Path2D(MARKS[mark]));
  }
  return c;
}

/** The whole grid onto a canvas: the win picture. */
export function drawGrid(ctx, grid, sprites, s, x0, y0, rows = grid.h) {
  for (let y = 0; y < rows; y++) for (let x = 0; x < grid.w; x++) ctx.drawImage(sprites[grid.cells[y * grid.w + x]], x0 + x * s, y0 + y * s);
}

/**
 * Everything unravelled, as one long knitted strip with a fringe at each end. Upright, the first row
 * is at the bottom; `flat` lays it on its side, first row at the left.
 */
export function scarfPicture(yarn, palette, rows, { s, flat = false, marks = false, plain = false }) {
  const tail = Math.max(6, s * 4), w = W * s, h = rows * s;
  const up = document.createElement('canvas');
  up.width = w;
  up.height = h + tail * 2;
  const g = up.getContext('2d');
  g.fillStyle = '#f4efe2'; // behind the fringe, and any gap between stitches
  g.fillRect(0, 0, up.width, up.height);
  const sprites = palette.map((p, i) => stitchSprite(p.hex, s, marks ? i : null, s, plain));
  for (let r = 0; r < rows; r++) {
    const section = yarn.section(Math.floor(r / ROWS)), at = (r % ROWS) * W;
    for (let c = 0; c < W; c++) g.drawImage(sprites[section[at + c]], c * s, tail + h - (r + 1) * s);
  }
  // the fringe takes the colour of the row it hangs from
  for (const [row, y, dir] of [[rows - 1, tail, -1], [0, tail + h, 1]]) {
    const section = yarn.section(Math.floor(row / ROWS)), at = (row % ROWS) * W;
    g.lineWidth = Math.max(1, s * 0.7);
    g.lineCap = 'round';
    for (let c = 1; c < W; c += 3) {
      g.strokeStyle = palette[section[at + c]].hex;
      g.beginPath();
      g.moveTo(c * s + s / 2, y);
      g.quadraticCurveTo(c * s + s / 2 + ((c % 2) - 0.5) * s * 2, y + dir * tail * 0.5, c * s + s / 2 + ((c % 5) - 2) * s * 0.4, y + dir * (tail - s));
      g.stroke();
    }
  }
  if (!flat) return up;
  const side = document.createElement('canvas');
  side.width = up.height;
  side.height = up.width;
  const t = side.getContext('2d');
  t.translate(side.width, 0);
  t.rotate(Math.PI / 2);
  t.drawImage(up, 0, 0);
  return side;
}

const TURNS = 16; // ticks of sound to a bobbin

/* ---------- the board ---------- */

const ell = (cx, cy, rx, ry, fill, more = '') => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}"${more}/>`;
const markSVG = (mark, hex, x, y, k) => (mark == null ? '' : `<path d="${MARKS[mark]}" transform="translate(${x - 5 * k} ${y - 5 * k}) scale(${k})" fill="none" stroke="${inkOn(hex)}" stroke-width="1.5"/>`);
// dark paints carry a class that pales their rim at night (game.css), so nothing is redrawn to switch
const rim = (hex) => ` stroke="${edge(hex)}" stroke-width="1.3"${light(hex) < NIGHT_DARK ? ' class="rim-n"' : ''}`;
const shine = (x, y, w) => `<path d="M${x - w} ${y}q${w * 0.3} ${-w * 0.42} ${w * 1.1} ${-w * 0.46}" fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" opacity=".75" class="hl"/>`;
const SHADOW = 'rgb(var(--shade,30 40 55) / .3)';

// ready: a painted spool standing up out of its well, on a small shadow
function standing(hex, mark) {
  const d = dim(hex);
  return `<ellipse cx="20" cy="32.5" rx="14.5" ry="3.6" style="fill:${SHADOW}"/>`
    + ell(20, 27, 13.5, 5.6, hex, rim(hex))
    + `<path d="M11.5 11V26.5Q20 31 28.5 26.5V11z" fill="${hex}"${rim(hex)}/><path d="M24.5 11V28.1L27.9 26.5V11z" fill="${d}"/>`
    + `<path d="M12.3 15Q20 19.4 27.7 14M12.3 18.6Q20 23 27.7 17.6M12.3 22.2Q20 26.6 27.7 21.2" fill="none" stroke="${d}" stroke-width="1"/>`
    + '<path d="M14.1 15V26" stroke="#fff" stroke-width="1.8" stroke-linecap="round" opacity=".45" class="hl"/>'
    + ell(20, 10.5, 14.5, 6.8, hex, rim(hex)) + shine(17, 8.6, 9) + ell(20, 10.5, 4.4, 2, d) + markSVG(mark, hex, 20, 10.5, 1.25);
}
// blocked: sat down in its well, only the top showing
function low(hex, mark) {
  const d = dim(hex);
  return ell(20, 21.5, 12.5, 8.6, d, rim(hex)) + ell(20, 22.6, 11, 7.4, hex) + ell(20, 22.4, 4.2, 2.7, d) + markSVG(mark, hex, 20, 22.4, 1.35);
}
const big = (text, y, size, more = '') => `<text x="20" y="${y}" text-anchor="middle" font-family="Anybody, sans-serif" font-weight="700" font-size="${size}" fill="#1d2733"${more}>${text}</text>`;

// a little paper parcel, tied with string
const PAPER = '#CDA371', FOLD = '#A87F4F';
const wrapping = (ready) => `<ellipse cx="20" cy="31.5" rx="14" ry="3.4" style="fill:${SHADOW}"/>`
  + `<rect x="7" y="${ready ? 7 : 11}" width="26" height="${ready ? 25 : 20}" rx="7" fill="${PAPER}" stroke="${FOLD}" stroke-width="1.2"/>`
  + `<path d="M8 ${ready ? 13 : 16}q8 4 12 4t12 -4" fill="none" stroke="${FOLD}" stroke-width="1" opacity=".8"/>`
  + `<path d="M10 ${ready ? 9 : 13}q10 -2.5 20 0" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round" opacity=".55" class="hl"/>`;

// a tiny folded metal box painted the colour of the bobbin it will push out next, its rounded mouth on
// the side it feeds. A wrapped one keeps its secret: paper, and a question.
function tin(cell, palette, marks) {
  const next = cell.q[0], hex = next.w ? PAPER : palette[next.c].hex;
  const d = dim(hex);
  const mouth = ['M13 4.5h14a7 7 0 0 1-14 0z', 'M35.5 12v14a7 7 0 0 1 0-14z', 'M13 33.5h14a7 7 0 0 0-14 0z', 'M4.5 12v14a7 7 0 0 0 0-14z'][cell.d];
  const sign = next.w ? `<text x="31" y="14.5" text-anchor="middle" font-family="Anybody, sans-serif" font-weight="700" font-size="11" fill="#1d2733">?</text>`
    : markSVG(marks ? next.c : null, hex, 30.5, 10.5, 1);
  return `<ellipse cx="20" cy="33" rx="16" ry="3" style="fill:${SHADOW}"/>`
    + `<rect x="4.5" y="4.5" width="31" height="29" rx="7" fill="${d}"${rim(hex)}/><rect x="4.5" y="4.5" width="31" height="25.5" rx="7" fill="${hex}"${rim(hex)}/>`
    + '<path d="M9 9.5q2-2 5-2h12q3 0 5 2" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round" opacity=".6" class="hl"/>'
    + `<path d="${mouth}" fill="#1d2733" fill-opacity=".78" stroke="#fff" stroke-opacity=".6" stroke-width=".8"/>`
    + `<text x="20" y="${cell.d === 2 ? 23 : 25}" text-anchor="middle" font-family="Anybody, sans-serif" font-weight="700" font-size="16" fill="${inkOn(hex)}">${cell.q.length}</text>` + sign;
}

export function cellArt(cell, ready, palette, marks, left = 0) {
  const svg = (body) => `<svg viewBox="0 0 40 36" aria-hidden="true" focusable="false">${body}</svg>`;
  if (!cell) return '';
  if (cell.k === 'x') return svg(tin(cell, palette, marks));
  const hex = palette[cell.c].hex, mark = marks ? cell.c : null;
  if (cell.f) {
    // the bobbin shows through a rounded, cloudy cube; wrapped as well, the paper does, with its question
    const under = cell.w ? wrapping(false) + big('?', 16, 11)
      : ell(20, 21, 15, 12, dim(hex), rim(hex)) + ell(20, 18, 15, 12, hex) + ell(20, 9.5, 4.4, 2.2, dim(hex)) + markSVG(mark, hex, 30, 29, 0.9);
    return svg(under
      + '<rect x="5" y="3" width="30" height="30" rx="10" fill="#E4F2FA" fill-opacity=".12" stroke="#6D8CA0" stroke-width="1"/>'
      + '<rect x="6.6" y="4.6" width="26.8" height="26.8" rx="8.5" fill="none" stroke="#fff" stroke-width="1.5" opacity=".8" class="hl"/>'
      + '<path d="M10.5 13q.5-5 6-5.5" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" class="hl"/>'
      + `<g class="ice-n">${big(left, cell.w ? 29 : 24.5, 17, ' stroke="#fff" stroke-width="3.6" paint-order="stroke"')}</g>`);
  }
  if (cell.w) return svg(wrapping(ready) + big('?', ready ? 25.5 : 27, ready ? 18 : 16));
  return svg(ready ? standing(hex, mark) : low(hex, mark));
}

export function cellLabel(cell, ready, palette, taken) {
  if (!cell) return 'Empty space';
  if (cell.k === 'x') return `Box, ${cell.q.length} left, next is ${cell.q[0].w ? 'hidden' : palette[cell.q[0].c].name.toLowerCase()}, pushes ${['up', 'right', 'down', 'left'][cell.d]}`;
  const name = cell.w ? 'Wrapped bobbin' : `${palette[cell.c].name}, ${cell.n} stitches`;
  if (cell.f) return `${name}, frozen, thaws after ${cell.f - taken} more${cell.t >= 0 ? ', tied' : ''}`;
  return `${name}${cell.t >= 0 ? ', tied' : ''}, ${ready ? 'ready' : 'blocked'}`;
}

export function createBoard(host, onTap) {
  let buttons = [], ties, size = '';
  const signatures = [];
  host.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) onTap(+b.dataset.i);
  });
  return {
    render(state, palette, marks, { moved = [], still = false, calm = false } = {}) {
      if (size !== `${state.cols}x${state.rows}` || !host.firstChild) {
        size = `${state.cols}x${state.rows}`;
        signatures.length = 0;
        host.style.setProperty('--cols', state.cols);
        host.style.setProperty('--rows', state.rows);
        buttons = state.cells.map((_, i) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'cell';
          b.dataset.i = i;
          return b;
        });
        ties = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        ties.setAttribute('class', 'ties');
        ties.setAttribute('viewBox', `0 0 ${state.cols * 40} ${state.rows * 36}`);
        ties.setAttribute('preserveAspectRatio', 'none');
        ties.setAttribute('aria-hidden', 'true');
        host.replaceChildren(...buttons, ties);
      }
      const open = reachable(state);
      let ropes = '', knots = '';
      state.cells.forEach((cell, i) => {
        const b = buttons[i];
        const partner = cell?.t >= 0 ? state.cells[cell.t] : null;
        const ready = !!cell && cell.k === 'b' && !cell.f && !!open[i] && (!partner || (!!open[cell.t] && !partner.f));
        const label = cellLabel(cell, ready, palette, state.taken);
        const left = cell?.f ? cell.f - state.taken : 0;
        const signature = `${label}|${marks}|${cell?.id ?? cell?.q?.length}|${left}`;
        if (signatures[i] !== signature) {
          const ticked = left > 0 && +(signatures[i]?.split('|').pop() ?? 0) > left;
          const rose = ready && !still && !calm && b.dataset.state === 'low';
          signatures[i] = signature;
          b.innerHTML = cellArt(cell, ready, palette, marks, left);
          b.setAttribute('aria-label', label);
          b.dataset.state = !cell ? 'empty' : cell.k === 'x' ? 'box' : cell.f ? 'frozen' : ready ? 'ready' : 'low';
          // not `disabled`: a keyboard user keeps their place when the bobbin under it goes
          b.setAttribute('aria-disabled', !cell);
          // freed: it springs up out of its well
          if (rose) b.firstChild?.animate([{ transform: 'translateY(6px) scale(.82)' }, { transform: 'none' }], { duration: 300, easing: 'cubic-bezier(.34,1.5,.64,1)' });
          // every frozen number ticks down where it can be seen
          if (ticked && !still) b.querySelector('.ice-n')?.animate([{ transform: 'translateY(-5px)', opacity: 0.3 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'ease-out' });
        }
        if (partner && i < cell.t) {
          const x = (i % state.cols) * 40, y = Math.floor(i / state.cols) * 36, across = cell.t === i + 1;
          ropes += `<rect x="${x + 2}" y="${y + 2}" width="${across ? 76 : 36}" height="${across ? 32 : 68}" rx="16"/>`;
          knots += `<g transform="translate(${x + (across ? 40 : 20)} ${y + (across ? 34 : 36)})${across ? '' : ' rotate(90)'}"><path d="M0 0l-5 6M0 0l4 6.5"/><circle r="3.6"/></g>`;
        }
      });
      ties.innerHTML = `<g class="rope">${ropes}</g><g class="cord">${ropes}</g><g class="twist">${ropes}</g><g class="knot">${knots}</g>`;
      // a box's next bobbin slides out of it
      for (const e of moved) {
        const from = buttons[e.from], to = buttons[e.to];
        if (still || !from || !to?.firstChild) continue;
        to.firstChild.animate([{ transform: `translate(${from.offsetLeft - to.offsetLeft}px, ${from.offsetTop - to.offsetTop}px) scale(.5)` }, { transform: 'none' }], { duration: 260, easing: 'ease-out' });
      }
    },
    button: (i) => buttons[i],
    /** Rows have gone from the top: everything comes up into its new place. */
    slide(rows) {
      for (const b of buttons) b.animate([{ transform: `translateY(${rows * b.offsetHeight}px)` }, { transform: 'none' }], { duration: 280, easing: 'cubic-bezier(.3,1.2,.5,1)' });
    },
    shake(i) {
      buttons[i]?.animate([{ transform: 'none' }, { transform: 'translateX(-4px)' }, { transform: 'translateX(3px)' }, { transform: 'none' }], { duration: 180 });
    },
  };
}

/* ---------- picture, rack and yarn ---------- */

const FLIGHT = 0.16; // seconds from board to rack
const LEAVE = 250; // ms for a full bobbin to squash, pop and go
const FALL = 90; // ms for a column to drop a stitch
// the turn: the whole piece swings round, then everything drops, a column after the next
const SWING = 460, SWEEP = 170, DROP = 380, SOFT = 110; // ms
const LANDING = 320; // ms for a new band of the scarf to drop into place
const SLIDE = 320; // ms for the columns to change edges when the setting is switched
const LETGO = 220; // ms for hanging columns to drop before the picture is turned

/**
 * The row a column's top stitch sits at, in a tray `h` rows high with `rem` stitches left in it.
 * Fallen, the column rests on the bottom. Hanging, it is held by its top, unless it is taller than the
 * tray (the scarf), when its lower end stays in view. Winding takes the lower end either way.
 */
export const homeRow = (h, rem, hang) => (hang ? Math.min(0, h - rem) : h - rem);

/** Where each new column's stitches are just after the swing, before they settle: rows of the new shape. */
export function lifted(w, h, rem, dir) {
  const out = Array.from({ length: h }, () => []);
  for (let y = 0; y < h; y++) {
    const x = dir === 'R' ? h - 1 - y : y;
    for (let k = 0; k < w; k++) if (y - (h - rem[dir === 'R' ? k : w - 1 - k]) >= 0) out[x].push(k);
  }
  return out;
}
/**
 * Runs of stitches that move together: [first stitch, how many, row it starts at, row it ends at]. The
 * columns end on the bottom of the new shape, or with `hang` close up under its top.
 */
export function runsOf(rows, height, hang = false) {
  const out = [], top = hang ? 0 : height - rows.length;
  rows.forEach((from, i) => {
    const run = out[out.length - 1];
    if (run && from - run[2] === run[1]) run[1]++;
    else out.push([i, 1, from, top + i]);
  });
  return out;
}

export function createStage({ pic, picWrap, tray, fx, rack }, hooks = {}) {
  const g = pic.getContext('2d'), f = fx.getContext('2d');
  let grid = null, palette = null, sim = null;
  let art = null, sx = 8, sy = 8; // the whole picture, knitted once; columns are cut from it
  let fall = [], places = [], slotEls = [], shards = [];
  let drawn = [], hang = false; // where each column's top is drawn, in canvas pixels; which edge holds them
  let night = false, plain = false, marks = false, reduced = false, raf = 0, last = 0, wasBusy = false, warned = false, done = 0;
  let spin = null; // the turn being shown
  const arts = new Map(); // the scarf: one knitted strip per section in the tray
  let landing = null, drawnL = 0, shownWound = -1;
  const extra = new Map(); // bobbin id -> what only the eye needs

  /** A section of the scarf, its first row at the bottom. */
  function artOf(k) {
    let a = arts.get(k);
    if (a) return a;
    const sprites = palette.map((p, i) => stitchSprite(p.hex, sx, marks ? i : null, sy, plain)), cells = sim.yarn.section(k);
    a = document.createElement('canvas');
    a.width = W * sx;
    a.height = ROWS * sy;
    const g2 = a.getContext('2d');
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < W; c++) g2.drawImage(sprites[cells[r * W + c]], c * sx, (ROWS - 1 - r) * sy);
    arts.set(k, a);
    // only what can be in the tray is kept
    if (arts.size > 4) arts.delete(Math.min(...arts.keys()));
    return a;
  }

  /** Stream rows [a, b) of column c, where row t sits on the lip, moved by `off` pixels. */
  function drawStitches(c, t, a, b, off) {
    for (let j = a; j < b;) {
      const k = Math.floor(j / ROWS), end = Math.min(b, (k + 1) * ROWS), local = end - k * ROWS;
      g.drawImage(artOf(k), c * sx, (ROWS - local) * sy, sx, (end - j) * sy, c * sx, Math.round((grid.h - (end - t)) * sy + off), sx, (end - j) * sy);
      j = end;
    }
  }

  function knitArt() {
    if (grid.scarf) { arts.clear(); art = true; return; }
    const sprites = palette.map((p, i) => stitchSprite(p.hex, sx, marks ? i : null, sy, plain));
    art = document.createElement('canvas');
    art.width = grid.w * sx;
    art.height = grid.h * sy;
    const a = art.getContext('2d');
    for (let y = 0; y < grid.h; y++) for (let x = 0; x < grid.w; x++) a.drawImage(sprites[grid.cells[y * grid.w + x]], x * sx, y * sy);
  }

  /** Column c shows its `rem` stitches with the first of them at `y`: at rest, home(c). */
  function drawColumn(c, y) {
    g.clearRect(c * sx, 0, sx, pic.height);
    drawn[c] = y;
    if (grid.scarf) {
      // drawStitches counts from the lip, so the offset is from where a fallen column would be
      const t = sim.t[c], top = Math.min(sim.L, t + grid.h + 1), off = y - (grid.h - sim.rem[c]) * sy;
      // a band just landed drops in from above what was already standing
      const split = landing ? Math.min(top, Math.max(t, landing.from)) : top;
      drawStitches(c, t, t, split, off);
      if (split < top) drawStitches(c, t, split, top, off - landing.lift);
      return;
    }
    const n = sim.rem[c] * sy;
    if (n > 0) g.drawImage(art, c * sx, 0, sx, n, c * sx, Math.round(y), sx, n);
  }
  const home = (c) => homeRow(grid.h, sim.rem[c], hang) * sy;
  function redraw() {
    if (!grid || !art) return;
    for (let c = 0; c < grid.w; c++) { fall[c] = null; drawColumn(c, home(c)); }
  }

  /**
   * The picture takes all the width there is, stitches square. Where height runs out they may squat a
   * little to stay wide, and after that the picture narrows. Plain stitches sit on whole device pixels
   * where that costs next to nothing.
   */
  function resize() {
    if (!grid) return;
    if (spin) endTurn();
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const box = picWrap.getBoundingClientRect();
    if (box.width < 10 || box.height < 10) return;
    // the tray's rim is 3px a side
    const room = box.width - 8, roomy = box.height - 8;
    let wide = room, tall = (wide * grid.h) / grid.w;
    if (tall > roomy) {
      tall = roomy;
      wide = Math.min(room, (tall * grid.w) / grid.h / 0.9);
    }
    if (plain) {
      const whole = (length, n) => {
        const exact = (Math.floor((length * dpr) / n + 1e-6) * n) / dpr;
        return exact >= length * 0.96 ? exact : length;
      };
      wide = whole(wide, grid.w);
      tall = whole(tall, grid.h);
    }
    // where the numbers do not divide, the nearest pixel is taken: crisp, never smeared
    pic.style.imageRendering = plain ? 'pixelated' : '';
    f.imageSmoothingEnabled = !plain;
    const nx = Math.max(2, Math.ceil((wide * dpr) / grid.w - 1e-6)), ny = Math.max(2, Math.ceil((tall * dpr) / grid.h - 1e-6));
    if (nx !== sx || ny !== sy || !art) { sx = nx; sy = ny; pic.width = grid.w * sx; pic.height = grid.h * sy; knitArt(); }
    pic.style.width = `${wide}px`;
    pic.style.height = `${tall}px`;
    tray.style.width = `${wide + 6}px`;
    tray.style.height = `${tall + 6}px`;
    const fdpr = Math.min(dpr, 2);
    fx.width = Math.round(innerWidth * fdpr);
    fx.height = Math.round(innerHeight * fdpr);
    f.setTransform(fdpr, 0, 0, fdpr, 0, 0);
    f.imageSmoothingEnabled = !plain; // setting the size put it back
    redraw();
    wake();
  }

  function endTurn() {
    if (!spin) return;
    spin = null;
    pic.style.visibility = '';
    tray.classList.remove('moving');
    f.clearRect(0, 0, innerWidth, innerHeight);
  }
  const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
  function drawTurn(now) {
    const { from, to, old } = spin;
    let t = now - spin.start;
    if (t < spin.letGo) {
      // hanging columns let go and drop, to lie as the turn takes them
      const k = Math.max(0, t / spin.letGo) ** 2, cw = from.width / old.w, ch = from.height / old.h;
      old.rem.forEach((n, x) => {
        if (n) f.drawImage(old.art, x * old.sx, 0, old.sx, n * old.sy, from.x + x * cw, from.y + (old.h - n) * k * ch, cw + 0.4, n * ch + 0.3);
      });
      return true;
    }
    spin.grow?.();
    t -= spin.letGo;
    if (t < SWING) {
      const k = ease(Math.max(0, t / SWING)), lift = Math.sin(k * Math.PI);
      const W = from.width + (to.height - from.width) * k, H = from.height + (to.width - from.height) * k;
      const x = from.x + from.width / 2 + (to.x + to.width / 2 - from.x - from.width / 2) * k;
      const y = from.y + from.height / 2 + (to.y + to.height / 2 - from.y - from.height / 2) * k - lift * 12;
      f.save();
      f.translate(x, y);
      f.rotate(((spin.dir === 'R' ? 1 : -1) * k * Math.PI) / 2);
      // it lifts a little out of the tray as it goes, so the corners have room
      f.scale(1 - lift * 0.13, 1 - lift * 0.13);
      f.drawImage(spin.snap, -W / 2, -H / 2, W, H);
      f.restore();
      return true;
    }
    const cw = to.width / grid.w, ch = to.height / grid.h;
    let alive = false;
    for (let x = 0; x < grid.w; x++) {
      const delay = ((spin.dir === 'R' ? x : grid.w - 1 - x) / grid.w) * SWEEP;
      for (const [i, n, a, b] of spin.cols[x]) {
        const gone = Math.abs(b - a);
        const ms = 120 + (DROP - 120) * Math.sqrt(gone / spin.far || 0);
        const k = (t - SWING - delay) / ms, p = Math.min(1, Math.max(0, k));
        // falling gathers speed; closing up to the top is drawn in quickly and slows
        let row = a + (b - a) * (hang ? 1 - (1 - p) ** 2 : p ** 2);
        if (k < 1) alive = true;
        else if (gone) {
          // the smallest bounce on arriving, back the way it came
          const after = (k - 1) * ms / SOFT;
          if (after < 1) { row -= Math.sign(b - a) * Math.sin(after * Math.PI) * Math.min(1.1, gone * 0.06); alive = true; }
          if (!spin.landed) { spin.landed = true; spin.onLand?.(); }
        }
        f.drawImage(art, x * sx, i * sy, sx, n * sy, to.x + x * cw, to.y + row * ch, cw + 0.4, n * ch + 0.3);
      }
    }
    return alive;
  }

  /** Rack slots as DOM, so their counts can be read; bobbins are painted over them. */
  function frames(n) {
    const rail = rack.firstElementChild;
    if (rail.children.length !== n) {
      rail.replaceChildren(...Array.from({ length: n }, () => {
        const d = document.createElement('div');
        d.className = 'slot';
        d.innerHTML = '<i><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 15c5 0 6-9 11-9a3.5 3.5 0 0 1 0 7c-4 0-5-7-9-7M14 13c3 0 4 3 7 3"/></svg></i><b></b>';
        return d;
      }));
    }
    slotEls = [...rail.children];
    while (places.length < n) places.push(null);
    places.length = n;
  }

  const freeSlots = () => places.filter((p) => p === null).length;
  function slotsChanged() {
    const free = freeSlots();
    const warn = free === 1 && (sim?.bobbins.length || 0) > 0;
    slotEls.forEach((el, i) => el.classList.toggle('warn', warn && places[i] === null));
    if (warn && !warned) hooks.lastSlot?.();
    warned = warn;
  }
  function counts() {
    slotEls.forEach((el, i) => {
      const b = places[i] === null ? null : sim.bobbins.find((x) => x.id === places[i]);
      const text = b?.left ? String(b.left) : '';
      if (el.lastChild.textContent !== text) el.lastChild.textContent = text;
    });
  }

  function seat(id, from) {
    const i = places.indexOf(null);
    if (i >= 0) places[i] = id;
    extra.set(id, { from, born: performance.now(), tip: null, tipY: null, side: null, turns: 0, full: 0, active: 0, col: -1 });
  }

  function frame(now) {
    raf = 0;
    // a tab that was away simply carries on: no catching up
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (!sim) return;
    // nothing winds until the picture has landed; then all start on the same beat
    const taken = spin ? [] : step(sim, dt);
    const moved = new Set();
    for (const s of taken) {
      moved.add(s.c);
      const e = extra.get(s.id);
      if (e) { e.col = s.c; e.active = now; }
    }
    // a band coming in at the top of a hanging scarf pushes what hangs below it down: every column
    // starts with its old stitches exactly where they were
    const grew = grid.scarf ? sim.L - drawnL : 0;
    if (hang && grew > 0 && !reduced) {
      for (let c = 0; c < W; c++) {
        const from = (drawn[c] ?? 0) - grew * sy;
        fall[c] = { from, y: from, start: now, ms: LANDING };
      }
    }
    for (const c of moved) {
      if (hang) {
        // the stitch leaves from below and the rest stays where it is; only a column too long for the
        // tray has anywhere to go
        if (fall[c] && !reduced) continue;
        const was = drawn[c] ?? home(c);
        fall[c] = reduced || was === home(c) ? null : { from: was, y: was, start: now };
        if (!fall[c]) drawColumn(c, home(c));
        continue;
      }
      // a new drop starts from wherever the column is drawn now
      const was = fall[c] ? fall[c].y : (grid.h - sim.rem[c] - 1) * sy;
      fall[c] = reduced ? null : { from: was, y: was, start: now };
      if (reduced) drawColumn(c, home(c));
    }
    let alive = false;
    if (grid.scarf) {
      if (!hang && sim.L > drawnL && !reduced) landing = { from: landing ? landing.from : drawnL, start: now, lift: 0 };
      const redrawAll = sim.L !== drawnL || !!landing;
      drawnL = sim.L;
      if (landing) {
        const k = Math.min(1, (now - landing.start) / LANDING);
        landing.lift = (1 - k * k) * 9 * sy;
        if (k >= 1) landing = null;
        alive = true;
      }
      if (redrawAll) for (let c = 0; c < W; c++) drawColumn(c, fall[c] ? fall[c].y : home(c));
      if (sim.wound !== shownWound) { shownWound = sim.wound; hooks.yarn?.(shownWound); }
    }
    for (let c = 0; c < fall.length; c++) {
      const t = fall[c];
      if (!t) continue;
      const k = (now - t.start - (t.delay || 0)) / (t.ms || FALL);
      if (k >= 1.35) { fall[c] = null; drawColumn(c, home(c)); continue; }
      alive = true;
      // fall, then the smallest settle
      const eased = k < 0 ? 0 : k < 1 ? k * k : 1 - Math.sin(((k - 1) / 0.35) * Math.PI) * (t.ms ? 0.008 : 0.14);
      t.y = t.from + (home(c) - t.from) * eased;
      drawColumn(c, t.y);
    }
    let changed = false;
    for (const b of [...sim.bobbins]) {
      const e = extra.get(b.id);
      if (!e) continue;
      const turns = Math.floor(((b.n - b.left) / b.n) * TURNS * 2);
      if (turns > e.turns) { e.turns = turns; hooks.wrap?.(b.c); }
      if (!b.left && !e.full) { e.full = now; hooks.full?.(); }
      if (e.full && now - e.full > LEAVE) {
        release(sim, b.id);
        extra.delete(b.id);
        const i = places.indexOf(b.id);
        if (i >= 0) places[i] = null;
        done++;
        changed = true;
      }
    }
    counts();
    if (changed) { slotsChanged(); hooks.finished?.(done); }
    if (drawFx(now, dt)) alive = true;
    const busy = !!spin || winding(sim) || extra.size > 0 && [...extra.values()].some((e) => e.full);
    if (busy || alive || [...extra.values()].some((e) => e.from)) wake();
    else if (wasBusy) { wasBusy = false; drawFx(now, dt); hooks.idle?.(); }
    if (busy) wasBusy = true;
  }

  function drawFx(now, dt) {
    f.clearRect(0, 0, innerWidth, innerHeight);
    if (!sim) return false;
    let alive = false;
    if (spin) {
      if (drawTurn(now)) alive = true;
      else { endTurn(); redraw(); alive = true; }
    }
    const view = pic.getBoundingClientRect();
    const lip = view.bottom - 1, step_ = view.width / grid.w;
    const seats = slotEls.map((el) => el.firstChild.getBoundingClientRect());
    const threads = [], spools = [];
    places.forEach((id, i) => {
      const b = id === null ? null : sim.bobbins.find((x) => x.id === id);
      const e = b && extra.get(id);
      if (!e || !seats[i]) return;
      let x = seats[i].left + seats[i].width / 2, y = seats[i].top + seats[i].height / 2;
      const u = Math.min(seats[i].width, seats[i].height);
      if (e.from) {
        const k = Math.min(1, (now - e.born) / (FLIGHT * 1000));
        x = e.from[0] + (x - e.from[0]) * k;
        y = e.from[1] + (y - e.from[1]) * k - Math.sin(k * Math.PI) * 18;
        if (k >= 1) e.from = null;
        else alive = true;
      }
      const out = e.full ? Math.min(1, (now - e.full) / LEAVE) : 0;
      spools.push({ b, e, x, y, u, out });
    });
    // in layers: every thread, then every body (so a thread on its way elsewhere passes behind),
    // then each thread's last reach onto its own spool, then the top discs: a thread goes behind a
    // disc, never across its face
    const scale = f.getTransform().a, bodies = [], tops = [];
    for (const { b, e, x, y, u, out } of spools) {
      const hex = palette[b.c].hex, done_ = b.n - b.left;
      // the side the yarn comes from, turned to gradually
      const threaded = e.col >= 0 && b.left > b.want && now - e.active < 400 && !(hang && spin);
      if (threaded) {
        const tx = view.left + (e.col + 0.5) * step_;
        e.tip = e.tip === null || reduced ? tx : e.tip + (tx - e.tip) * (1 - Math.exp(-dt * 16));
        // from the lower end of the column: the lip itself, unless it hangs
        let low = lip;
        if (hang) {
          const end = Math.max(0, Math.min(pic.height, (drawn[e.col] ?? 0) + (sim.rem[e.col] ?? 0) * sy));
          low = view.top + (end * view.height) / pic.height - 1;
        }
        e.tipY = e.tipY === null || reduced || !hang ? low : e.tipY + (low - e.tipY) * (1 - Math.exp(-dt * 16));
        const to = Math.max(-1, Math.min(1, (e.tip - x) / (u * 1.5)));
        e.side = e.side === null || reduced ? to : e.side + (to - e.side) * (1 - Math.exp(-dt * 7));
      }
      const art = { x, y, u, hex, done: done_, n: b.n, mark: marks ? b.c : null, night, still: reduced, side: e.side ?? (x < view.left + view.width / 2 ? 1 : -1), scale };
      let pose = null;
      if (out && !reduced) {
        // settles, then a brief squash, then a pop
        const settle = Math.sin(Math.min(1, out / 0.2) * Math.PI), squash = Math.sin(Math.min(1, out / 0.45) * Math.PI), pop = Math.max(0, (out - 0.45) / 0.55);
        pose = { sx: 1 + squash * 0.2 + pop * 0.25, sy: 1 - squash * 0.22 + pop * 0.25, drop: settle * 1.5 - pop * 10, alpha: 1 - pop };
        alive = true;
      }
      const posed = (draw) => {
        if (!pose) return draw();
        f.save();
        f.translate(x, y + pose.drop);
        f.scale(pose.sx, pose.sy);
        f.translate(-x, -y);
        f.globalAlpha = pose.alpha;
        draw();
        f.restore();
      };
      bodies.push(() => posed(() => paintBody(f, art)));
      tops.push(() => posed(() => paintTop(f, art)));
      // the thread: from the very stitch to the very turn, its far end gliding along the picture's lower edge
      if (threaded) threads.push({ hex, from: [e.tip, e.tipY], to: meet(x, y, u, done_, b.n, art.side), side: art.side, u, x, y });
    }
    const lay = (t) => {
      const [x0, y0] = t.from, [x1, y1] = t.to;
      // it comes in from its own side, dipping and trembling a little as it runs
      const dip = reduced ? 0 : 7 + Math.sin(now / 45 + x1) * 1.2;
      // at night a dark thread gets a pale edge
      for (const [width, colour] of [[3.2, night && light(t.hex) < NIGHT_DARK ? NIGHT_RIM : shade(t.hex)], [1.8, t.hex]]) {
        f.strokeStyle = colour;
        f.lineWidth = width;
        f.lineCap = 'round';
        f.beginPath();
        f.moveTo(x0, y0);
        f.bezierCurveTo(x0 + (x1 - x0) * 0.2, y0 + (y1 - y0) * 0.4 + dip, x1 + t.side * t.u * 0.45, y1 - t.u * 0.3 + dip, x1, y1);
        f.stroke();
      }
    };
    threads.forEach(lay);
    for (const body of bodies) body();
    for (const t of threads) {
      f.save();
      f.beginPath();
      f.rect(t.x - t.u / 2, t.y - t.u / 2, t.u, t.u);
      f.clip();
      lay(t);
      f.restore();
    }
    for (const top of tops) top();
    // shattered ice
    shards = shards.filter((s) => now - s.start < 340);
    for (const s of shards) {
      const k = (now - s.start) / 340;
      f.globalAlpha = 1 - k;
      f.fillStyle = '#EAF6FC';
      f.strokeStyle = '#6D8794';
      f.lineWidth = 0.8;
      for (let n = 0; n < 9; n++) {
        const a = n * 0.7 + 0.3, d = 6 + k * 26 * (0.6 + (n % 3) * 0.3), r = 6 - (n % 3);
        const x = s.x + Math.cos(a) * d, y = s.y + Math.sin(a) * d + k * k * 22;
        f.beginPath();
        f.moveTo(x, y - r);
        f.lineTo(x + r, y + r * 0.5);
        f.lineTo(x - r * 0.7, y + r * 0.8);
        f.closePath();
        f.fill();
        f.stroke();
      }
      f.globalAlpha = 1;
      alive = true;
    }
    return alive;
  }

  function wake() {
    if (!raf && grid) raf = requestAnimationFrame((t) => frame(t));
  }
  const start = () => { if (!raf) last = performance.now(); wake(); };

  new ResizeObserver(() => resize()).observe(picWrap);
  addEventListener('resize', resize);
  document.addEventListener('visibilitychange', () => { last = performance.now(); });

  return {
    set reduced(v) { reduced = v; },
    /** Day or night: only the rims of the dark paints differ, so only the rail is drawn again. */
    setNight(on) { night = on; if (grid) start(); },
    setMarks(on) { marks = on; if (grid) { knitArt(); redraw(); start(); } },
    /** Knitted or flat squares; anything mid-wind carries straight on. */
    setPlain(on) {
      if (on === plain) return;
      plain = on;
      if (grid) { art = null; resize(); start(); }
    },
    /** Columns resting on the bottom, or held by the top. Mid-game they slide across from where they are. */
    setHang(on) {
      if (on === hang) return;
      endTurn();
      hang = on;
      for (const e of extra.values()) e.tipY = null;
      if (!grid || !art || !sim) return;
      const now = performance.now();
      for (let c = 0; c < grid.w; c++) {
        const from = drawn[c] ?? home(c);
        fall[c] = reduced || from === home(c) ? null : { from, y: from, start: now, ms: SLIDE };
        if (!fall[c]) drawColumn(c, home(c));
      }
      start();
    },
    /** Put up a new picture; with `animate` the columns drop into the tray. */
    show(nextGrid, nextPalette, animate = false) {
      endTurn();
      grid = nextGrid;
      palette = nextPalette;
      sim = grid.scarf ? createScarfSim(grid.scarf) : createSim({ w: grid.w, h: grid.h, grid: grid.cells });
      art = null;
      arts.clear();
      landing = null;
      fall = new Array(grid.w).fill(null);
      drawn = [];
      places = places.map(() => null);
      extra.clear();
      shards = [];
      done = 0;
      resize();
      if (animate && !reduced && !grid.scarf) {
        const now = performance.now();
        for (let c = 0; c < grid.w; c++) { drawn[c] = -grid.h * sy; fall[c] = { from: drawn[c], y: drawn[c], start: now, delay: Math.abs(c - grid.w / 2) * 4, ms: 420 }; }
        g.clearRect(0, 0, pic.width, pic.height);
      }
      start();
    },
    /** Jump straight to the settled state (restore, undo, restart). */
    sync(state) {
      if (!sim) return;
      endTurn();
      snap(sim, state);
      if (grid.scarf) {
        landing = null;
        drawnL = sim.L;
        shownWound = sim.wound;
        hooks.yarn?.(shownWound);
      } else if (state.grid !== grid.cells) {
        grid = { w: state.w, h: state.h, cells: state.grid };
        art = null;
        fall = new Array(grid.w).fill(null);
        resize();
      }
      extra.clear();
      shards = [];
      places = [];
      frames(state.rack.length);
      for (const b of sim.bobbins) seat(b.id, null);
      done = state.taken - sim.bobbins.length;
      wasBusy = false;
      redraw();
      slotsChanged();
      counts();
      hooks.finished?.(done);
      start();
    },
    /** The picture has been turned: `e` is engine.turn()'s first event, the state already wound. */
    turn(e, state, onLand) {
      if (!sim) return;
      endTurn();
      redraw();
      const before = { w: grid.w, h: grid.h, rem: sim.rem.slice() };
      const from = pic.getBoundingClientRect();
      // the picture as the turn takes it, fallen, however it is shown
      const old = { art, sx, sy, w: grid.w, h: grid.h, rem: before.rem };
      const still = document.createElement('canvas');
      still.width = pic.width;
      still.height = pic.height;
      const sg = still.getContext('2d');
      before.rem.forEach((n, c) => { if (n) sg.drawImage(art, c * sx, 0, sx, n * sy, c * sx, (grid.h - n) * sy, sx, n * sy); });
      const letGo = hang && before.rem.some((n) => n > 0 && n < before.h) ? LETGO : 0;
      const was = [tray.style.width, tray.style.height];
      turned(sim, e);
      aim(sim, state);
      grid = { w: e.w, h: e.h, cells: e.grid };
      art = null;
      fall = new Array(grid.w).fill(null);
      resize();
      wasBusy = true;
      if (reduced) { onLand?.(); counts(); return start(); }
      // measure where it will lie, then let the tin change shape to meet it
      const to = pic.getBoundingClientRect();
      const now = [tray.style.width, tray.style.height];
      [tray.style.width, tray.style.height] = was;
      tray.getBoundingClientRect();
      // the tin keeps its shape while the columns drop, then changes with the swing
      let grown = false;
      const grow = () => {
        if (grown) return;
        grown = true;
        tray.classList.add('moving');
        [tray.style.width, tray.style.height] = now;
      };
      if (!letGo) grow();
      pic.style.visibility = 'hidden';
      const cols = lifted(before.w, before.h, before.rem, e.dir).map((rows) => runsOf(rows, grid.h, hang));
      const far = Math.max(1, ...cols.flat().map((r) => Math.abs(r[3] - r[2])));
      spin = { start: performance.now(), dir: e.dir, snap: still, old, letGo, grow, from, to, cols, far, onLand, landed: false };
      counts();
      start();
    },
    addSlot(n) {
      frames(n);
      slotsChanged();
      start();
    },
    /** One take: seat its bobbins and set the new targets. `rects` maps a cell to where it was on screen. */
    apply(events, state, rects) {
      for (const e of events) {
        if (e.t === 'take') {
          arrive(sim, e, FLIGHT);
          const r = rects.get(e.cell);
          seat(e.id, r && !reduced ? [r.left + r.width / 2, r.top + r.height / 2] : null);
        } else if (e.t === 'thaw' && !reduced) {
          const r = rects.get(`ice${e.cell}`);
          if (r) shards.push({ x: r.left + r.width / 2, y: r.top + r.height / 2, start: performance.now() });
        }
      }
      aim(sim, state);
      wasBusy = true;
      slotsChanged();
      counts();
      start();
    },
    freeSlots,
    get busy() { return !!sim && (!!spin || winding(sim) || [...extra.values()].some((e) => e.full)); },
    get turning() { return !!spin; },
    get done() { return done; },
    get sim() { return sim; },
    get strips() { return arts.size; },
    /** where each column's top is drawn, in stitches, for tests */
    get tops() { return grid ? Array.from({ length: grid.w }, (_, c) => (drawn[c] ?? 0) / sy) : []; },
    /** how long the yarn still has to run, in seconds, for tests */
    get longest() { return sim ? Math.max(0, ...sim.bobbins.map((b) => (b.left - b.want) / 11)) : 0; },
  };
}
