// "Your photo" (experimental): choose a picture, crop it, see it in stitches, unravel it.
// The photo is read on this device, held only while it is being cropped, and never stored or sent.
import { config } from './levels.js';
import { stitch, SAMPLES_EACH_WAY } from './photo-stitch.js';
import { produceStitches, producePhotoLevel } from './make.js';
import { stitchSprite, drawGrid } from './view.js';

const $ = (id) => document.getElementById(id);
export const GRID = (() => { const { w, h } = config(8); return { w, h }; })();
const WORK = 1600; // the longest side of the copy that is cropped from
const ZOOM = 8;
const QUICK = 2; // samples a stitch each way while the picture is moving
const UNREADABLE = 'That file couldn\u2019t be read as a picture. Try another, or a screenshot of it.';

/** Any picture the browser can show, drawn small (and the right way up) on a plain ground. */
async function readPhoto(file) {
  const url = URL.createObjectURL(file);
  const img = new Image();
  try {
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; img.src = url; });
    const W = img.naturalWidth, H = img.naturalHeight;
    if (!W || !H) throw new Error('empty');
    const k = Math.min(1, WORK / Math.max(W, H));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(W * k));
    canvas.height = Math.max(1, Math.round(H * k));
    const g = canvas.getContext('2d');
    g.fillStyle = '#F7F5EE'; // behind anything see-through
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    img.onload = img.onerror = null;
    img.removeAttribute('src');
    URL.revokeObjectURL(url);
  }
}

/**
 * `host` is the rest of the game: inPlay() (is a photo picture part played), ask(text, yes),
 * play(data), back() (leave the photo sheets), covered(), heat(), look() for { plain, marks },
 * colours() and keepColours(which) for the look last chosen.
 */
export function photoMode(host) {
  let work = null; // the decoded copy
  let zoom = 1, cx = 0, cy = 0; // the crop: how close, and the middle of it in the copy's pixels
  let made = null; // { cells, palette } now shown
  let look = host.colours(); // 'photo' or 'paint', as last chosen
  let asked = 0, frame = 0, settle = 0, busy = false, opened = 0;
  const canvas = $('crop'), g = canvas.getContext('2d');
  const samples = document.createElement('canvas'), sg = samples.getContext('2d', { willReadFrequently: true });
  const say = (text) => { $('photo-say').textContent = text; };

  function cropBox() {
    const W = work.width, H = work.height;
    // as much of the photo as fits the picture's shape, then closer
    const cw = Math.min(W, (H * GRID.w) / GRID.h) / zoom, ch = (cw * GRID.h) / GRID.w;
    cx = Math.max(cw / 2, Math.min(W - cw / 2, cx));
    cy = Math.max(ch / 2, Math.min(H - ch / 2, cy));
    return { x: cx - cw / 2, y: cy - ch / 2, w: cw, h: ch };
  }
  function pixels(each) {
    const box = cropBox();
    samples.width = GRID.w * each;
    samples.height = GRID.h * each;
    sg.imageSmoothingQuality = 'high';
    sg.drawImage(work, box.x, box.y, box.w, box.h, 0, 0, samples.width, samples.height);
    return sg.getImageData(0, 0, samples.width, samples.height).data;
  }
  function paint() {
    if (!made) return;
    const { plain, marks } = host.look();
    const k = Math.max(3, Math.min(10, Math.round((canvas.clientWidth * devicePixelRatio) / GRID.w) || 5));
    if (canvas.width !== GRID.w * k) {
      canvas.width = GRID.w * k;
      canvas.height = GRID.h * k;
    }
    const sprites = made.palette.map((p, i) => stitchSprite(p.hex, k, marks ? i : null, k, plain));
    drawGrid(g, { ...GRID, cells: made.cells }, sprites, k, 0, 0);
  }
  /** While it moves: the same colours laid again, from fewer samples. */
  function quick() {
    if (frame || !work || !made) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!work || !made) return;
      const t = performance.now();
      made = stitch(pixels(QUICK), GRID.w, GRID.h, { samples: QUICK, palette: made.palette });
      paint();
      host.timings.drag = performance.now() - t;
    });
  }
  /** Once it rests: the colours chosen afresh for what is now in the frame. */
  async function full() {
    clearTimeout(settle);
    if (!work) return;
    const mine = ++asked, t = performance.now();
    canvas.setAttribute('aria-busy', 'true');
    try {
      const result = await produceStitches({ px: pixels(SAMPLES_EACH_WAY), gw: GRID.w, gh: GRID.h, look });
      if (mine !== asked || !work) return;
      made = result;
      paint();
      canvas.removeAttribute('aria-busy');
      host.timings.preview = performance.now() - t;
    } catch (err) {
      console.warn(err);
      say('This browser could not turn that into stitches.');
    }
  }
  const later = () => { clearTimeout(settle); settle = setTimeout(full, 180); };

  function move(dx, dy) { // screen pixels
    const k = cropBox().w / canvas.clientWidth;
    cx -= dx * k;
    cy -= dy * k;
    quick();
  }
  function closer(to, at) {
    const before = cropBox();
    zoom = Math.max(1, Math.min(ZOOM, to));
    if (at) {
      // whatever is under the fingers stays there
      const box = canvas.getBoundingClientRect();
      const u = (at[0] - box.left) / box.width - 0.5, v = (at[1] - box.top) / box.height - 0.5;
      const after = cropBox();
      cx += u * (before.w - after.w);
      cy += v * (before.h - after.h);
    }
    $('zoom').value = zoom;
    quick();
  }

  const fingers = new Map();
  const middle = () => { const all = [...fingers.values()]; return [all.reduce((a, p) => a + p[0], 0) / all.length, all.reduce((a, p) => a + p[1], 0) / all.length]; };
  const spread = () => { const [a, b] = [...fingers.values()]; return b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : 0; };
  canvas.addEventListener('pointerdown', (e) => {
    try { canvas.setPointerCapture(e.pointerId); } catch { /* a pointer already gone */ }
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    clearTimeout(settle);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!fingers.has(e.pointerId) || !work) return;
    const was = middle(), apart = spread();
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    const now = middle();
    if (apart > 10) closer((zoom * spread()) / apart, now);
    move(now[0] - was[0], now[1] - was[1]);
  });
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, (e) => {
    if (fingers.delete(e.pointerId) && !fingers.size) later();
  });
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); if (work) { closer(zoom * Math.exp(-e.deltaY / 400), [e.clientX, e.clientY]); later(); } }, { passive: false });
  canvas.addEventListener('keydown', (e) => {
    if (!work) return;
    const step = canvas.clientWidth / 16;
    const act = {
      ArrowLeft: () => move(step, 0), ArrowRight: () => move(-step, 0), ArrowUp: () => move(0, step), ArrowDown: () => move(0, -step),
      '+': () => closer(zoom * 1.15), '=': () => closer(zoom * 1.15), '-': () => closer(zoom / 1.15),
    }[e.key];
    if (!act) return;
    e.preventDefault();
    act();
    later();
  });
  $('zoom').addEventListener('input', () => { if (work) { closer(+$('zoom').value); later(); } });
  for (const b of $('preview').querySelectorAll('[data-colours]')) {
    b.addEventListener('click', () => {
      look = b.dataset.colours;
      host.keepColours(look);
      pressed();
      full();
    });
  }

  function pressed() {
    for (const o of $('preview').querySelectorAll('[data-colours]')) o.setAttribute('aria-pressed', o.dataset.colours === look);
  }

  function forget() {
    asked++;
    clearTimeout(settle);
    fingers.clear();
    work = made = null;
    canvas.width = canvas.height = 1;
    samples.width = samples.height = 1;
  }
  function close() {
    opened++;
    busy = false;
    forget();
    $('photos').hidden = $('preview').hidden = true;
  }
  function leave() {
    close();
    host.back();
  }

  /** Straight from a tap, or the browser will not open its picker. */
  function choose() {
    if (busy) return;
    $('photo-file').value = '';
    $('photo-file').click();
  }
  $('photo-file').addEventListener('change', async () => {
    const file = $('photo-file').files?.[0];
    if (!file) return;
    const mine = ++opened;
    $('photos-say').textContent = 'Opening\u2026';
    let copy;
    try {
      copy = await readPhoto(file);
    } catch {
      if (mine !== opened) return;
      $('photos-say').textContent = $('photo-say').textContent = UNREADABLE;
      if ($('preview').hidden) { host.covered(); $('photos').hidden = false; $('photo-choose').focus(); }
      return;
    }
    if (mine !== opened) return;
    forget();
    work = copy;
    zoom = 1;
    cx = work.width / 2;
    cy = work.height / 2;
    $('zoom').value = 1;
    $('photos-say').textContent = '';
    say('');
    host.covered();
    $('photos').hidden = true;
    $('preview').hidden = false;
    pressed();
    for (const b of $('preview').querySelectorAll('button')) b.disabled = false;
    canvas.focus();
    full();
  });

  async function unravel() {
    if (busy || !made || canvas.hasAttribute('aria-busy')) return;
    busy = true;
    const mine = opened;
    for (const b of $('preview').querySelectorAll('button:not(#photo-close)')) b.disabled = true;
    const slow = setTimeout(() => say('Winding your photo\u2026'), 1000);
    const t = performance.now();
    try {
      const data = await producePhotoLevel({ grid: { ...GRID, cells: made.cells }, palette: made.palette, heat: host.heat() });
      if (mine !== opened) return;
      host.timings.photoLevel = performance.now() - t;
      close();
      host.play(data);
    } catch (err) {
      console.warn(err);
      if (mine !== opened) return;
      busy = false;
      say('That one would not knit. Move it a little, or try another.');
      for (const b of $('preview').querySelectorAll('button')) b.disabled = false;
    } finally {
      clearTimeout(slow);
    }
  }

  $('photo-choose').addEventListener('click', choose);
  $('photo-again').addEventListener('click', choose);
  $('photo-go').addEventListener('click', () => {
    if (canvas.hasAttribute('aria-busy')) return;
    if (host.inPlay()) host.ask('The photo picture you were unravelling will be replaced.', unravel);
    else unravel();
  });
  $('photo-cancel').addEventListener('click', leave);
  $('photo-close').addEventListener('click', leave);
  $('photos').addEventListener('click', (e) => { if (e.target === $('photos')) leave(); });
  addEventListener('resize', paint);

  return {
    /** The menu's way in. `saved` is true when there is one to carry on. */
    offer(saved) {
      $('photos-say').textContent = '';
      $('photo-on').hidden = !saved;
      $('photos').hidden = false;
      $(saved ? 'photo-on' : 'photo-choose').focus();
    },
    choose,
    close,
    leave,
    get open() { return !$('photos').hidden || !$('preview').hidden; },
  };
}
