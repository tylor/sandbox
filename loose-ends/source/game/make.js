// Making a level: the picture on the page (it needs a canvas), the counting and the search in a worker.
// If the worker will not start, errors or goes quiet, the page does the same work itself: the answer
// is identical, only less smooth.
import { config, makeLevel } from './levels.js';
import { makeSection } from './scarf.js';
import { composeGrid, knitScored } from './picture.js';
import { stitch, makePhotoLevel } from './photo-stitch.js';

const local = { level: (input) => makeLevel(input), knit: (args) => knitScored(...args), section: (a) => makeSection(a.seed, a.k, a.check), stitch: (a) => stitch(a.px, a.gw, a.gh, a), photo: (a) => makePhotoLevel(a) };
let worker = null, noWorker = false, asked = 0;
const waiting = new Map(); // request number -> its fallback, so a later request cannot take an earlier answer

function giveUpOnWorker() {
  noWorker = true;
  worker?.terminate();
  worker = null;
  const left = [...waiting.values()];
  waiting.clear();
  for (const w of left) w.here();
}

function ask(type, input, patience = 15000) {
  return new Promise((resolve, reject) => {
    const here = () => setTimeout(() => { try { resolve(local[type](input)); } catch (err) { reject(err); } }, 0);
    if (noWorker) return void here();
    try {
      if (!worker) {
        worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
        worker.onmessage = (e) => {
          const w = waiting.get(e.data.id);
          if (!w) return;
          waiting.delete(e.data.id);
          clearTimeout(w.timer);
          if (e.data.error === undefined) w.resolve(e.data.out);
          else w.here();
        };
        worker.onerror = worker.onmessageerror = (e) => { e.preventDefault?.(); giveUpOnWorker(); };
      }
      const id = ++asked;
      waiting.set(id, { resolve, here, timer: setTimeout(() => { if (waiting.has(id)) giveUpOnWorker(); }, patience) });
      worker.postMessage({ id, type, input });
    } catch {
      noWorker = true;
      here();
    }
  });
}

/** Everything needed to play a level, as plain data. `seed` is the level number, or the date for Today. */
export async function produce(level, { today = false, seed = level, heat = 0 } = {}) {
  const cfg = config(level, { today, heat });
  let problem = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const made = await composeGrid(
      { w: cfg.w, h: cfg.h, colours: cfg.colours, seed: seed + attempt * 7777, density: cfg.density },
      (px, w, h, hexes, density) => ask('knit', [px, w, h, hexes, density]),
    );
    try {
      const found = await ask('level', { grid: made.grid, palette: made.palette, level: cfg.level, seed, today, heat: cfg.warm });
      return { ...found, piece: made.piece };
    } catch (err) {
      problem = err;
    }
  }
  throw problem;
}

/** A cropped photo's pixels to stitches, and a stitch grid of it to a level. */
export const produceStitches = (input) => ask('stitch', input, 90000);
// a slow phone may take a while over a busy photo: the worker is given time before it is given up on
export const producePhotoLevel = (input) => ask('photo', input, 90000);

/** For storage and files: the grid as one character a stitch. */
export const pack = (data) => ({ ...data, grid: data.grid.map((c) => c.toString(36)).join('') });
export function unpack(raw) {
  const data = { ...raw, grid: [...raw.grid].map((c) => parseInt(c, 36)) };
  if (data.grid.length !== data.w * data.h || data.cells?.length !== data.cols * data.rows || !data.solution) throw new Error('bad level');
  return data;
}

/** One section of a scarf, laid on what the sections before it leave. */
export const produceSection = (seed, k, check) => ask('section', { seed, k, check });
