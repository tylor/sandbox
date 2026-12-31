// Screens, storage, sound.
import * as E from './engine.js';
import { svgSized, loadSVG } from './picture.js';
import { produce, produceSection, pack, unpack } from './make.js';
import * as Scarf from './scarf.js';
import * as Store from './store.js';
import { createBoard, createStage, stitchSprite, drawGrid, scarfPicture, homeRow } from './view.js';
import * as H from './heat.js';
import { themeFor, vars, surfaces, isNight, LOOKS } from './theme.js';
import { config } from './levels.js';
import { saveFile } from '../js/save.js';
import { photoMode } from './photo.js';

const $ = (id) => document.getElementById(id);
const NOTES = {
  first: 'Tap a bobbin. It winds in its colour from the bottom of the picture, tallest column first.',
  frozen: 'Frozen bobbins thaw once that many bobbins have been taken.',
  box: 'A box pushes out its next bobbin whenever the space it faces is empty. Its colour is the one coming next.',
  wrapped: 'Wrapped bobbins show their colour once you can take them.',
  tied: 'Tied bobbins go together: both must be free, with two empty slots.',
  any: 'Choose any bobbin that is not frozen.',
  turn: 'Turn the picture once per level: it is under Tools, at the top. Everything falls to its new bottom edge.',
  scarf: 'The scarf never ends. New yarn lands as you wind. See how long you can make it.',
};
// what the turn note says when the columns hang
const TURN_HANGING = 'Turn the picture once per level: it is under Tools, at the top. It drops, turns, and hangs from its new top edge.';
const FULL = 'The rack is full. Wait for a bobbin to finish.';
const motion = matchMedia('(prefers-reduced-motion: reduce)');

/* ---------- storage ---------- */

let disk = null;
try { disk = window.localStorage; } catch { /* storage blocked */ }
disk ||= { getItem: () => null, setItem() {}, removeItem() {} };
const store = Store.load(disk);

let game = null; // { mode, level, day, data: the level, state }
function persist() {
  if (game?.mode === 'scarf') {
    try { disk.setItem(Store.SCARF_KEY, JSON.stringify({ ...Scarf.serialiseScarf(game.state), daily: game.daily, day: game.day })); } catch { /* full: it cannot be kept */ }
  } else if (game) store.games[game.mode] = { level: game.level, day: game.day, state: E.serialise(game.state) };
  Store.save(disk, store);
}
function keepLevel(which, data, meta = {}) {
  try {
    disk.setItem(Store.levelKey(which), JSON.stringify({ ...pack(data), ...meta }));
    return true;
  } catch {
    return false; // full: a numbered level will be made again
  }
}
function readLevel(which) {
  try {
    const raw = JSON.parse(disk.getItem(Store.levelKey(which)));
    return raw ? unpack(raw) : null;
  } catch {
    return null;
  }
}

/* ---------- sound ---------- */

let audio = null, noise = null, lastTick = 0, fulls = [];
function wake() {
  if (!store.sound) return;
  audio ||= new (window.AudioContext || window.webkitAudioContext)();
  if (audio.state === 'suspended') audio.resume();
}
function tone(freq, length, gain, type = 'triangle', drop = 1) {
  if (!store.sound || !audio) return;
  const t = audio.currentTime, o = audio.createOscillator(), g = audio.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (drop !== 1) o.frequency.exponentialRampToValueAtTime(freq * drop, t + length);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  o.connect(g).connect(audio.destination);
  o.start(t);
  o.stop(t + length);
}
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
/** one soft tick a wrap, however many are winding */
function tick(colour) {
  const now = performance.now();
  if (now - lastTick < 90) return;
  lastTick = now;
  tone(392 * 2 ** (SCALE[colour % SCALE.length] / 12), 0.05, 0.022);
}
function thunk() {
  const now = performance.now();
  fulls = [...fulls.filter((t) => now - t < 2500), now];
  // a run of them climbs a little
  const up = 2 ** (Math.min(4, fulls.length - 1) / 6);
  tone(130 * up, 0.17, 0.17, 'sine', 0.55);
  tone(520 * up, 0.07, 0.04);
}
function crack() {
  if (!store.sound || !audio) return;
  if (!noise) {
    noise = audio.createBuffer(1, audio.sampleRate * 0.18, audio.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 3) * (Math.random() < 0.2 ? 1 : 0.25);
  }
  const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain();
  s.buffer = noise;
  f.type = 'highpass';
  f.frequency.value = 2200;
  g.gain.value = 0.22;
  s.connect(f).connect(g).connect(audio.destination);
  s.start();
}

/* ---------- the parts ---------- */

const stage = createStage({ pic: $('pic'), picWrap: $('picwrap'), tray: $('tray'), fx: $('fx'), rack: $('rack') }, {
  wrap: tick,
  full: thunk,
  finished: () => hud(),
  lastSlot: () => { $('live').textContent = 'One slot left.'; },
  idle: () => settled(),
  yarn: (wound) => measured(wound),
});
stage.reduced = motion.matches;
motion.addEventListener?.('change', () => { stage.reduced = motion.matches; });
const board = createBoard($('board'), tapped);

/* ---------- day and night ---------- */

const dusk = matchMedia('(prefers-color-scheme: dark)');
const root = document.documentElement;
let tinted = 'sky'; // the level's tint, worn by day or by night
// a page showing the game may have made its own choice of light or dark: that stands in for the device
const night = () => isNight(store.look, root.dataset.theme ? root.dataset.theme === 'dark' : dusk.matches);

/** Put the level's tint on the whole tin. */
function tint(data) {
  tinted = themeFor(data.palette, data.level).name;
  wear();
}
function wear() {
  const dark = night();
  root.dataset.look = dark ? 'dark' : 'light';
  for (const [k, v] of Object.entries(vars(tinted, dark))) root.style.setProperty(k, v);
  const ground = surfaces(tinted, dark).ground;
  document.querySelector('meta[name="theme-color"]').content = ground;
  document.querySelector('meta[name="color-scheme"]').content = dark ? 'dark' : 'light';
  stage.setNight(dark);
  // for the next launch, so that the right ground is there before any of this has loaded
  try { disk.setItem('looseends.ground', JSON.stringify({ light: surfaces(tinted, false).ground, dark: surfaces(tinted, true).ground })); } catch { /* it starts on the plain one */ }
}
dusk.addEventListener?.('change', () => wear());
new MutationObserver(() => wear()).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
const onPhone = /iPhone|iPod|Android.+Mobile/.test(navigator.userAgent);
const lookName = () => ({ auto: onPhone ? 'follows your phone' : 'follows your device', light: 'light', dark: 'dark' })[store.look];

let loading = false, picking = false, shown = null, noted = 0, token = 0, flash = 0;

function layout() {
  if (!game) return;
  const { cols, rows } = game.state;
  // the root's own size: on a phone, anything briefly too wide would swell innerWidth
  const W = document.documentElement.clientWidth, H = document.documentElement.clientHeight || innerHeight;
  const wide = W >= 820 && H >= 520, short = H <= 700;
  let cw, ch;
  if (wide) {
    cw = Math.floor(Math.min((W * 0.4) / cols, 58, ((H - 130) / rows) * 1.12));
    ch = Math.floor(cw * 0.92);
  } else {
    cw = Math.min(52, Math.floor((W - (short ? 14 : 20)) / cols));
    // the picture comes first, full width at its own shape; the board has what is left, up to round cells
    const picture = ((W - 8) * game.data.h) / game.data.w + 8;
    // the rail and its threads, the board's own rim and margins
    const rest = Math.max($('rack').offsetHeight, short ? 70 : 82) + (short ? 15 : 24);
    ch = Math.max(short ? 26 : 28, Math.min(Math.round(cw * 0.94), Math.floor((document.querySelector('main').clientHeight - rest - picture) / rows)));
  }
  const root = document.documentElement.style;
  root.setProperty('--cw', `${cw}px`);
  root.setProperty('--ch', `${ch}px`);
}
addEventListener('resize', layout);

function hud() {
  if (!game || loading) return;
  const s = game.state;
  const scarf = game.mode === 'scarf';
  $('name').textContent = scarf ? (game.daily ? 'Today\u2019s scarf' : 'Scarf') : game.mode === 'today' ? 'Today' : game.mode === 'photo' ? 'Your photo' : `Level ${game.data.level}`;
  $('progress').textContent = scarf ? length(stage.sim?.wound ?? s.wound) : `${stage.done} of ${s.total} bobbins`;
  $('undo').querySelector('.badge').textContent = s.helpers.undo;
  $('slot').querySelector('.badge').textContent = s.helpers.slot;
  $('any').querySelector('.badge').textContent = s.helpers.any;
  $('undo').disabled = !E.canUndo(s);
  $('slot').disabled = !s.helpers.slot || E.isWon(s);
  $('any').disabled = !s.helpers.any || E.isWon(s);
  if (!s.helpers.any) picking = false;
  $('any').setAttribute('aria-pressed', picking);
  $('board').classList.toggle('picking', picking);
  $('restart').disabled = false;
  $('turn').hidden = scarf || !E.turnsFor(game.data);
  // it waits while anything is winding
  $('turn').disabled = !E.canTurn(s) || stage.busy;
  $('turn').querySelector('.badge').textContent = s.turns;
  toolsState();
}

/* ---------- the tools, tucked away ---------- */

function toolsState() {
  const turnable = !$('turn').hidden && !$('turn').disabled;
  $('tools').classList.toggle('dot-on', turnable);
  $('tools').classList.toggle('armed', picking);
  $('tools').setAttribute('aria-label', `Tools${picking ? ', take any is on' : ''}${turnable ? ', turn available' : ''}`);
}
function openTools(on, refocus = true) {
  if (on === !$('helpers').hidden) return;
  const inside = $('helpers').contains(document.activeElement);
  $('helpers').hidden = $('toolshade').hidden = !on;
  $('tools').setAttribute('aria-expanded', on);
  if (on) $('helpers').querySelector('button:not([hidden]):not(:disabled)')?.focus();
  else if (refocus && (inside || document.activeElement === document.body)) $('tools').focus();
}
$('tools').addEventListener('click', () => openTools($('helpers').hidden));
$('toolshade').addEventListener('click', () => openTools(false));
// on the way down, so that whatever the tool opens takes the focus after this has given it back
$('helpers').addEventListener('click', (e) => { if (e.target.closest('button')) openTools(false); }, true);
$('helpers').addEventListener('focusout', (e) => {
  if (e.relatedTarget && e.relatedTarget !== $('tools') && !$('helpers').contains(e.relatedTarget)) openTools(false, false);
});

function draw(extra) {
  board.render(game.state, game.data.palette, store.marks, { calm: motion.matches, ...extra });
  hud();
}

function note(key) {
  clearTimeout(flash);
  // while any bobbin may be taken, the slip's button calls it off
  const off = $('note-close');
  off.textContent = key === 'any' ? 'Cancel' : '\u00d7';
  off.classList.toggle('word', key === 'any');
  off.setAttribute('aria-label', key === 'any' ? 'Cancel take any' : 'Dismiss');
  if (!key) { $('note').hidden = true; shown = null; return; }
  shown = key;
  $('note-text').textContent = key === 'turn' && store.hang ? TURN_HANGING : NOTES[key];
  $('note').hidden = false;
}
function rackFull(i) {
  board.shake(i);
  clearTimeout(flash);
  $('note-text').textContent = FULL;
  $('note').hidden = false;
  $('live').textContent = FULL;
  flash = setTimeout(() => { if (shown) note(shown); else $('note').hidden = true; }, 2200);
}
/** Explain a new thing the first time it is on a board. */
function explain() {
  if (!store.seen.first) return note('first');
  if (game.mode === 'scarf' && !store.seen.scarf) { noted = game.state.taken; return note('scarf'); }
  if (game.state.turns && !store.seen.turn) { noted = game.state.taken; return note('turn'); }
  const cells = game.state.cells.flatMap((x) => (x ? [x] : []));
  const has = {
    frozen: cells.some((x) => x.f), box: cells.some((x) => x.k === 'x'), wrapped: cells.some((x) => x.w), tied: cells.some((x) => x.t >= 0),
  };
  noted = game.state.taken;
  note(Object.keys(has).find((k) => has[k] && !store.seen[k]) || null);
}
function dismissNote() {
  if (!shown) return;
  store.seen[shown] = true;
  note(null);
}
$('note-close').addEventListener('click', () => {
  if (shown === 'any') return takeAny();
  if (!shown) { $('note').hidden = true; return; }
  dismissNote();
  persist();
  if (game) explain();
});

/* ---------- the scarf ---------- */

const length = (wound) => `${Scarf.metres(wound).toFixed(2)} m`;
let metre = 0; // whole metres announced
/** The yarn on screen has grown. */
function measured(wound) {
  if (game?.mode !== 'scarf' || loading) return;
  $('progress').textContent = length(wound);
  const whole = Math.floor(Scarf.metres(wound));
  if (whole > metre) {
    $('live').textContent = `${whole} metre${whole > 1 ? 's' : ''}.`;
    if (!shown) {
      clearTimeout(flash);
      $('note-text').textContent = `${whole} m`;
      $('note').hidden = false;
      flash = setTimeout(() => { if (!shown) $('note').hidden = true; }, 1600);
    }
    tone(523, 0.3, 0.05, 'sine');
  }
  metre = whole;
}

let making_ = null; // the section being laid in the worker
/** Keep two sections in hand beyond the one being played. */
function ahead() {
  if (game?.mode !== 'scarf') return;
  const { chain } = game.state.ext;
  chain.prune(game.state.done);
  const k = chain.next;
  if (k >= game.state.done + 3 || (making_?.chain === chain && making_.k === k)) return;
  making_ = { chain, k };
  const t0 = performance.now();
  produceSection(chain.seed, k, chain.check).then((result) => {
    timings.section = performance.now() - t0;
    chain.add(result); // ignored if it has since been made on the spot
    if (game?.state.ext?.chain === chain) { persist(); ahead(); }
  }).catch((err) => console.warn(err)).finally(() => { if (making_?.chain === chain && making_.k === k) making_ = null; });
}

/** The scarf's level data, as the rest of the page wants it. */
const scarfData = (seed) => ({ scarf: true, level: seed % 97, w: Scarf.W, h: Scarf.TRAY, palette: Scarf.paintsFor(seed) });

async function newScarf({ daily = false, seed }) {
  const mine = ++token;
  loading = true;
  game = null;
  store.mode = 'scarf';
  closeSheets();
  note(null);
  $('board').replaceChildren();
  $('name').textContent = daily ? 'Today\u2019s scarf' : 'Scarf';
  $('progress').textContent = 'Knitting\u2026';
  for (const id of ['undo', 'slot', 'any', 'turn', 'restart']) $(id).disabled = true;
  $('turn').hidden = true;
  const chain = Scarf.createChain(seed);
  try {
    while (chain.next < 2) {
      const result = await produceSection(seed, chain.next, chain.check);
      if (mine !== token) return;
      chain.add(result);
    }
  } catch (err) {
    console.error(err);
    if (mine === token) $('progress').textContent = 'That one would not knit. Try another from the menu.';
    return;
  }
  game = { mode: 'scarf', daily, day: daily ? seed : 0, seed, data: scarfData(seed), state: Scarf.createScarf(seed, chain) };
  open(false);
}

const savedScarf = () => { try { return JSON.parse(disk.getItem(Store.SCARF_KEY)); } catch { return null; } };
function resumeScarf(saved = savedScarf()) {
  if (!saved?.state || !saved.chain) return false;
  try {
    const state = Scarf.restoreScarf(saved);
    token++;
    game = { mode: 'scarf', daily: !!saved.daily, day: saved.day || 0, seed: saved.seed, data: scarfData(saved.seed), state };
    closeSheets();
    open(false);
    return true;
  } catch (err) {
    console.warn('the saved scarf was not read', err);
    return false;
  }
}
const randomSeed = () => 1 + Math.floor(Math.random() * 1e9);

/** The jam card for a scarf: how long, the best, and the thing itself. */
function scarfEnd() {
  const s = game.state;
  Store.scarfBest(store, s.wound, game.daily ? game.day : 0);
  persist();
  $('jam-length').textContent = length(s.wound);
  const today = game.daily && store.scarf.day === game.day ? `Today\u2019s best ${length(store.scarf.today)} \u00b7 ` : '';
  $('jam-best').textContent = `${today}best ever ${length(store.scarf.ever)}`;
  const rows = Math.max(1, Math.floor(s.wound / Scarf.W));
  const picture = scarfPicture(s.ext.yarn, game.data.palette, rows, { s: Math.max(2, Math.min(4, Math.floor(760 / rows))), flat: true, plain: store.plain });
  const canvas = $('jam-strip');
  canvas.width = picture.width;
  canvas.height = picture.height;
  canvas.getContext('2d').drawImage(picture, 0, 0);
  // never taller on screen than a scarf is wide
  canvas.style.width = `${Math.min(330, (picture.width / picture.height) * 74)}px`;
}

async function saveScarf() {
  const s = game.state;
  const rows = Math.max(1, Math.floor(s.wound / Scarf.W));
  // as sharp as a phone's canvas will take
  const k = Math.max(2, Math.min(12, Math.floor(Math.sqrt(11e6 / (Scarf.W * (rows + 8))))));
  try {
    const picture = scarfPicture(s.ext.yarn, game.data.palette, rows, { s: k, marks: store.marks, plain: store.plain });
    const blob = await new Promise((r) => picture.toBlob(r, 'image/png'));
    if (!blob) throw new Error('no image');
    const name = `loose-ends-scarf-${game.daily ? game.day : game.seed}-${length(s.wound).replace(' ', '')}.png`;
    const saved = await saveFile(name, blob, 'image/png');
    if (saved !== 'cancelled') $('jam-best').textContent = saved ? `Saved ${name}.` : 'The download did not happen. Try again.';
  } catch (err) {
    console.warn(err);
    $('jam-best').textContent = 'This browser could not make the picture.';
  }
}

/* ---------- getting levels ---------- */

const timings = {};
let making = null; // { level, heat, promise }: the level being made ahead of time

/* ---------- difficulty that follows you ---------- */

const heatNow = () => (store.fixed ? 0 : store.heat);
/** The heat a level is to be made with. */
const levelHeat = (level) => H.half(heatNow() - (store.easier?.level === level ? H.EASIER : 0));
/** What is being noted about the level in hand; the day's picture is the same for all, so nothing. */
const rec = () => (game?.mode === 'main' && store.rec?.level === game.level ? store.rec : null);
const near = (a, level, heat) => !!a && a.level === level && Math.abs((a.heat || 0) - heat) < 1;

/** The next level, made while this one is played and put by. The heat is a guess until this one is won. */
function premake() {
  if (!game || game.mode !== 'main') return;
  const level = game.level + 1;
  const r = rec();
  // as if this one were won from here; once it has been, the record is gone and the heat is settled
  const heat = store.fixed || !r ? H.half(heatNow()) : H.half(H.after(store.heat, r, config(game.level).breather, store.rated));
  if (near(making, level, heat) || near(readLevel('next'), level, heat)) return;
  const t0 = performance.now();
  const promise = produce(level, { heat }).then((data) => {
    // a newer guess may have overtaken this one
    if (making?.promise === promise) keepLevel('next', data);
    timings.ahead = performance.now() - t0;
    return data;
  }).catch((err) => { console.warn(err); return null; }).finally(() => { if (making?.promise === promise) making = null; });
  making = { level, heat, promise };
}
/** A little past half way there is time to spare, and a fair idea of how it has gone. */
function premakeWhenDue() {
  if (game?.mode === 'main' && game.state.taken >= game.state.total * 0.6) setTimeout(premake, 0);
}

async function obtain(mode, level) {
  if (mode === 'today') return produce(level, { today: true, seed: dayNumber() });
  const heat = levelHeat(level);
  const stored = readLevel('next');
  if (near(stored, level, heat)) return stored;
  if (near(making, level, heat)) {
    const data = await making.promise;
    if (data) return data;
  }
  if (level === 1 && !heat) {
    // the first level ships ready-made, so a first visit opens at once
    try {
      return unpack(await (await fetch(new URL('./level-1.json', import.meta.url))).json());
    } catch (err) { console.warn('level 1 file not read', err); }
  }
  return produce(level, { heat });
}

const dayNumber = () => { const d = new Date(); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };

async function freshGame(mode, level) {
  const mine = ++token;
  if (mode === 'main') {
    if (store.easier && store.easier.level !== level) store.easier = null;
    if (store.rec?.level !== level) store.rec = H.record(level);
  }
  loading = true;
  game = null;
  closeSheets();
  note(null);
  $('board').replaceChildren();
  $('progress').textContent = 'Knitting…';
  $('name').textContent = mode === 'today' ? 'Today' : `Level ${level}`;
  for (const id of ['undo', 'slot', 'any', 'turn', 'restart']) $(id).disabled = true;
  const day = mode === 'today' ? dayNumber() : undefined;
  const t0 = performance.now();
  let data;
  try {
    data = await obtain(mode, level);
  } catch (err) {
    console.error(err);
    if (mine === token) $('progress').textContent = 'That one would not knit. Try another from the menu.';
    return;
  }
  if (mine !== token) return;
  timings.total = performance.now() - t0;
  game = { mode, level, day, data, state: E.createState(data) };
  keepLevel(mode, data);
  open(true);
}

function resume(mode) {
  const saved = store.games[mode];
  if (!saved || (mode === 'today' && saved.day !== dayNumber())) return false;
  const data = readLevel(mode);
  if (!data || (mode === 'main' && data.level !== saved.level)) return false;
  token++;
  game = { mode, level: saved.level, day: saved.day, data, state: E.restore(data, saved.state) };
  closeSheets();
  open(false);
  return true;
}

function open(animate) {
  loading = false;
  picking = false;
  announced = '';
  store.mode = game.mode;
  if (game.mode === 'main') store.level = game.level;
  if (game.mode === 'main' && store.rec?.level !== game.level) store.rec = H.record(game.level);
  if (game.mode === 'scarf') metre = Math.floor(Scarf.metres(game.state.wound));
  tint(game.data);
  draw({ still: true });
  layout();
  stage.show(game.mode === 'scarf' ? { w: Scarf.W, h: Scarf.TRAY, scarf: game.state.ext.yarn } : { w: game.state.w, h: game.state.h, cells: game.state.grid }, game.data.palette, animate);
  stage.sync(game.state);
  explain();
  persist();
  hud();
  settled();
  premakeWhenDue();
  ahead();
}

const start = (mode, level = store.level) => {
  if (mode === 'photo') return resume('photo') || start('main');
  if (mode === 'scarf') return resumeScarf() || newScarf({ daily: true, seed: dayNumber() });
  return resume(mode) || freshGame(mode, level);
};

/* ---------- playing ---------- */

function tapped(i) {
  if (!game || loading) return;
  wake();
  const s = game.state;
  const cell = s.cells[i];
  if (!cell || cell.k !== 'b') return board.shake(i);
  const need = E.group(s, i, { any: picking && s.helpers.any > 0 });
  // a slot is only free when it looks free
  if (need && stage.freeSlots() < need.length) return rackFull(i);
  if (!need) {
    // logically full counts too: say why
    if (stage.freeSlots() === 0) return rackFull(i);
    return board.shake(i);
  }
  const rects = new Map();
  for (const j of need) rects.set(j, board.button(j)?.getBoundingClientRect());
  s.cells.forEach((x, j) => { if (x?.f) rects.set(`ice${j}`, board.button(j)?.getBoundingClientRect()); });
  const spare = s.helpers.any, row = s.row;
  const events = E.take(s, i, { any: picking, quiet: true });
  if (!events) return board.shake(i);
  const r = rec();
  if (r) {
    H.noteTap(r, s.rack.filter((b) => !b).length);
    if (s.helpers.any < spare) r.helpers++;
  }
  picking = false;
  tone(520, 0.05, 0.05);
  if (events.some((e) => e.t === 'thaw')) crack();
  if (shown === 'any') note(null);
  // the how-to goes on the first tap; a new obstacle's line stays for a few, so it can be read
  else if (shown && (shown === 'first' || s.taken - noted >= 4)) { dismissNote(); explain(); }
  else if (!shown) $('note').hidden = true;
  stage.apply(events, s, rects);
  const rose = s.row > row;
  draw({ moved: rose ? [] : events.filter((e) => e.t === 'push'), still: rose });
  if (rose && !motion.matches) board.slide(Math.min(2, s.row - row));
  if (events.some((e) => e.t === 'section')) $('live').textContent = 'A section done. One undo back.';
  persist();
  premakeWhenDue();
  ahead();
}

/* ---------- turning ---------- */

/** A small true picture of how it would lie after turning that way. */
function preview(canvas, dir) {
  const s = game.state, t = E.rotate(s.grid, s.w, s.h, s.rem, dir);
  const k = Math.max(2, Math.ceil((150 * (window.devicePixelRatio || 1)) / t.w));
  canvas.width = t.w * k;
  canvas.height = t.h * k;
  const g = canvas.getContext('2d');
  for (let x = 0; x < t.w; x++) {
    for (let y = 0; y < t.rem[x]; y++) {
      g.fillStyle = game.data.palette[t.grid[y * t.w + x]].hex;
      g.fillRect(x * k, (homeRow(t.h, t.rem[x], store.hang) + y) * k, k, k);
    }
  }
}
function openTurn() {
  if (!game || loading || stage.busy || !E.canTurn(game.state)) return;
  wake();
  // turning is a move of its own: a half-made "take any" is put down first
  if (picking) { picking = false; note(null); hud(); }
  $('jam').hidden = true;
  for (const b of $('turning').querySelectorAll('[data-dir]')) preview(b.querySelector('canvas'), b.dataset.dir);
  $('turning').hidden = false;
  $('live').textContent = 'Turn which way?';
  $('turning').querySelector('button').focus();
}
function closeTurn() {
  if ($('turning').hidden) return;
  $('turning').hidden = true;
  announced = '';
  settled();
}
function turn(dir) {
  $('turning').hidden = true;
  if (!game || loading || stage.busy) return;
  const events = E.turn(game.state, dir, { quiet: true });
  if (!events) return;
  const r = rec();
  if (r) r.turned++;
  if (shown === 'turn') dismissNote();
  note(null);
  announced = '';
  tone(196, 0.3, 0.07, 'sine', 1.6);
  stage.turn(events[0], game.state, () => tone(98, 0.2, 0.14, 'sine', 0.6));
  draw();
  persist();
  $('live').textContent = `Turned ${dir === 'L' ? 'left' : 'right'}.`;
}
$('turn').addEventListener('click', openTurn);
$('turn-cancel').addEventListener('click', closeTurn);
$('turning').addEventListener('click', (e) => {
  const dir = e.target.closest('[data-dir]')?.dataset.dir;
  if (dir) turn(dir);
  else if (e.target === $('turning')) closeTurn();
});

let announced = '';
/** Called whenever the yarn stops moving: only then do the end screens come up. */
function settled() {
  if (!game || loading || stage.busy) return;
  hud();
  if (!$('turning').hidden || !$('sure').hidden || photo.open) return;
  const end = E.status(game.state);
  const key = `${end}:${game.state.taken}:${game.state.rack.length}`;
  if (end === 'playing') { announced = ''; $('jam').hidden = true; return; }
  if (key === announced) return;
  announced = key;
  openTools(false, false);
  if (end === 'won') win();
  else jam();
}

function jam() {
  const can = E.offers(game.state);
  const r = rec();
  if (r) {
    // the same jam seen again (a reload, a cancelled choice) is not another
    const key = `${game.state.taken}:${game.state.rack.length}:${game.state.turns}:${r.restarts}:${r.helpers}`;
    if (r.jam !== key) { r.jam = key; H.noteJam(r); persist(); }
    if (r.jams >= H.EASIER_AFTER && store.easier?.level !== game.level && levelHeat(game.level) > -H.LIMIT) can.push('easier');
  }
  const scarf = game.mode === 'scarf';
  if (scarf) can.push('new', 'save');
  for (const b of $('jam').querySelectorAll('[data-help]')) b.hidden = b.dataset.help !== 'restart' && !can.includes(b.dataset.help);
  $('jam').querySelector('[data-help=restart]').textContent = scarf ? 'Try again' : 'Restart';
  $('jam-text').hidden = scarf;
  $('jam-scarf').hidden = !scarf;
  if (scarf) scarfEnd();
  $('jam').hidden = false;
  $('live').textContent = 'Jammed. Choose a helper or restart.';
  $('jam').querySelector('button:not([hidden])').focus();
}

function undo() {
  if (!game || !E.undo(game.state)) return;
  if (rec()) rec().helpers++;
  $('turning').hidden = true;
  picking = false;
  announced = '';
  $('jam').hidden = true;
  draw({ still: true });
  stage.sync(game.state);
  persist();
}
function oneMoreSlot() {
  if (!game || !E.addSlot(game.state)) return;
  if (rec()) rec().helpers++;
  announced = '';
  $('jam').hidden = true;
  stage.addSlot(game.state.rack.length);
  draw();
  persist();
  settled();
}
function takeAny() {
  if (!game || !game.state.helpers.any) return;
  picking = !picking;
  announced = picking ? `jammed:${game.state.taken}:${game.state.rack.length}` : '';
  $('jam').hidden = true;
  hud();
  if (picking) { note('any'); $('live').textContent = NOTES.any; }
  else { note(null); settled(); }
}
/** The same level number, made gentler. */
function easier() {
  if (!game || game.mode !== 'main') return;
  const level = game.level;
  store.easier = { level };
  store.games.main = null;
  game = null;
  freshGame('main', level);
}
function restart() {
  if (!game) return;
  if (game.mode === 'scarf') {
    Store.scarfBest(store, game.state.wound, game.daily ? game.day : 0);
    Store.save(disk, store);
    newScarf({ daily: game.daily, seed: game.seed });
    return;
  }
  token++;
  const r = rec();
  if (r) H.noteRestart(r, { jammed: E.status(game.state) === 'jammed', touched: game.state.history.length > 0 || game.state.taken > 0 });
  game.state = E.createState(game.data);
  announced = '';
  picking = false;
  closeSheets();
  draw({ still: true });
  stage.sync(game.state);
  persist();
}
$('undo').addEventListener('click', undo);
$('slot').addEventListener('click', oneMoreSlot);
$('any').addEventListener('click', takeAny);
/* ---------- before anything played is thrown away ---------- */

let sure = null; // { again, keep }: what the sheet's two buttons do
function ask(text, again, keep) {
  sure = { again, keep };
  $('sure-text').textContent = text;
  $('sure').hidden = false;
  $('sure-keep').focus();
}
function answer(again) {
  const was = sure;
  sure = null;
  $('sure').hidden = true;
  if (!was) return;
  if (again) was.again();
  else if (was.keep) was.keep();
  else { $('tools').focus(); settled(); }
}
$('sure-keep').addEventListener('click', () => answer(false));
$('sure-again').addEventListener('click', () => answer(true));

const atLength = (wound) => `You\u2019re at ${length(wound)}.`;
/** Restart from the bar or the menu. The jam card calls restart() itself: that has been chosen already. */
function askRestart() {
  if (!game || loading) return;
  $('menu').hidden = true;
  if (!E.started(game.state, game.data)) return restart();
  const what = game.mode === 'main' ? 'level' : 'picture';
  ask(game.mode === 'scarf' ? atLength(game.state.wound) : `This ${what} goes back to the beginning.`, restart);
}
$('sure').addEventListener('click', (e) => { if (e.target === $('sure')) answer(false); });
/** A level chosen from the list starts fresh: ask first if one has been played into. */
function chooseLevel(level) {
  $('levels').hidden = true;
  if (game?.mode === 'main') persist();
  const saved = store.games.main, data = saved && readLevel('main');
  if (!data || data.level !== saved.level || !E.started(E.restore(data, saved.state), data)) return goTo(level);
  ask(level === saved.level ? 'This level goes back to the beginning.' : `Level ${saved.level} goes back to the beginning.`, () => goTo(level));
}
$('restart').addEventListener('click', askRestart);
$('jam').addEventListener('click', (e) => {
  const help = e.target.closest('[data-help]')?.dataset.help;
  const another = () => newScarf({ seed: randomSeed() });
  if (help) ({ undo, slot: oneMoreSlot, any: takeAny, turn: openTurn, easier, restart, new: another, save: saveScarf })[help]();
});

/* ---------- winning ---------- */

function closeSheets() {
  openTools(false, false);
  photo.close();
  for (const id of ['jam', 'turning', 'win', 'menu', 'levels', 'scarves', 'sure']) $(id).hidden = true;
  cancelAnimationFrame(winFrame);
}

let winFrame = 0;
function win() {
  if (game.mode === 'main') {
    const r = rec();
    if (r) {
      r.won = true;
      if (!store.fixed) {
        store.heat = H.after(store.heat, r, config(game.level).breather, store.rated);
        store.rated++;
      }
      store.rec = null;
    }
    store.easier = null;
    Store.won(store, game.level);
  }
  persist();
  // made again if the guess it was made with was well out
  setTimeout(premake, 0);
  $('next').textContent = game.mode === 'main' ? 'Next level' : game.mode === 'photo' ? 'Another photo' : 'Back to the levels';
  $('wallpaper').textContent = game.mode === 'photo' ? 'Save picture' : 'Save as wallpaper';
  $('saved').textContent = '';
  $('win').hidden = false;
  $('live').textContent = 'All unravelled. You win.';
  const { w, h, grid, palette } = game.data;
  const dpr = window.devicePixelRatio || 1;
  const s = Math.max(2, Math.floor((Math.min(innerWidth - 32, 620, ((innerHeight - 240) * w) / h) * dpr) / w));
  const canvas = $('won');
  canvas.width = w * s;
  canvas.height = h * s;
  canvas.style.width = `${canvas.width / dpr}px`;
  const g = canvas.getContext('2d');
  const sprites = palette.map((p, i) => stitchSprite(p.hex, s, store.marks ? i : null, s, store.plain));
  const t0 = performance.now();
  const step = (now) => {
    const k = motion.matches ? 1 : Math.min(1, (now - t0) / 1100);
    drawGrid(g, { w, h, cells: grid }, sprites, s, 0, 0, Math.ceil(k * h));
    if (k < 1) winFrame = requestAnimationFrame(step);
  };
  winFrame = requestAnimationFrame(step);
  $('next').focus();
  [0, 2, 4, 7].forEach((n, i) => setTimeout(() => tone(392 * 2 ** (n / 12), 0.25, 0.08), i * 90));
}

$('next').addEventListener('click', () => {
  const mode = game.mode;
  if (mode === 'photo') return photo.choose(); // the picker opens from this very tap
  store.games[mode] = null;
  game = null;
  if (mode === 'today') start('main');
  else freshGame('main', store.level);
});

/** The whole won picture, once, flat and sharp, on a plain ground of its own band colour. */
async function wallpaper() {
  if (game.mode === 'photo') return savePicture();
  const dpr = window.devicePixelRatio || 1;
  const W = Math.round(screen.width * dpr), H = Math.round(screen.height * dpr);
  const { piece } = game.data;
  const margin = Math.round(Math.min(W, H) * 0.07);
  const phone = H > W * 1.5;
  const k = Math.min((W - margin * 2) / piece.w, (H - margin * 2) / piece.h);
  const tw = Math.round(piece.w * k), th = Math.round(piece.h * k);
  // a phone's clock sits up top, so the picture hangs a little low there
  const x = Math.round((W - tw) / 2), y = Math.min(H - margin - th, Math.round((H - th) / 2 + (phone ? H * 0.07 : 0)));
  $('saved').textContent = 'Drawing the picture…';
  try {
    const img = await loadSVG(svgSized(piece, tw, th));
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d');
    g.fillStyle = piece.gutterColor;
    g.fillRect(0, 0, W, H);
    g.drawImage(img, x, y, tw, th);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    if (!blob) throw new Error('no image');
    const name = `loose-ends-${game.mode === 'today' ? game.day : game.data.level}-${W}x${H}.png`;
    const saved = await saveFile(name, blob, 'image/png');
    $('saved').textContent = saved === 'cancelled' ? '' : saved ? `Saved ${name}.` : 'The download did not happen. Try again.';
  } catch (err) {
    console.warn(err);
    $('saved').textContent = 'This browser could not make the picture.';
  }
}
$('wallpaper').addEventListener('click', wallpaper);

/** A photo's picture, as stitched. */
async function savePicture() {
  const { w, h, grid, palette } = game.data;
  const s = 16;
  const canvas = document.createElement('canvas');
  canvas.width = w * s;
  canvas.height = h * s;
  drawGrid(canvas.getContext('2d'), { w, h, cells: grid }, palette.map((p, i) => stitchSprite(p.hex, s, store.marks ? i : null, s, store.plain)), s, 0, 0);
  try {
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
    if (!blob) throw new Error('no image');
    const name = `loose-ends-photo-${canvas.width}x${canvas.height}.png`;
    const saved = await saveFile(name, blob, 'image/png');
    $('saved').textContent = saved === 'cancelled' ? '' : saved ? `Saved ${name}.` : 'The download did not happen. Try again.';
  } catch (err) {
    console.warn(err);
    $('saved').textContent = 'This browser could not make the picture.';
  }
}

/* ---------- your photo ---------- */

const savedPhoto = () => {
  const saved = store.games.photo, data = saved && readLevel('photo');
  return data ? { data, state: E.restore(data, saved.state) } : null;
};
const photo = photoMode({
  timings,
  heat: () => H.half(heatNow()), // leans as the levels do; winning it moves nothing
  look: () => ({ plain: store.plain, marks: store.marks }),
  colours: () => store.photoColours,
  keepColours: (which) => { store.photoColours = which; Store.save(disk, store); },
  ask: (text, yes) => ask(text, yes, () => $('photo-go').focus()),
  inPlay() {
    if (game?.mode === 'photo') persist();
    const saved = savedPhoto();
    return !!saved && !E.isWon(saved.state) && E.started(saved.state, saved.data);
  },
  // a photo sheet is up: nothing else stays over or under it
  covered() {
    for (const id of ['jam', 'turning', 'win', 'menu', 'levels', 'scarves']) $(id).hidden = true;
    openTools(false, false);
  },
  back() {
    if (game && !loading && E.isWon(game.state)) { $('win').hidden = false; return $('next').focus(); }
    announced = '';
    $('menu-open').focus();
    settled();
  },
  play(data) {
    persist();
    if (game?.mode === 'scarf') Store.scarfBest(store, game.state.wound, game.daily ? game.day : 0);
    token++;
    closeSheets();
    note(null);
    game = null;
    store.games.photo = null;
    let kept = keepLevel('photo', data);
    if (!kept) {
      try { disk.removeItem(Store.levelKey('next')); } catch { /* it stays */ }
      kept = keepLevel('photo', data);
    }
    game = { mode: 'photo', level: data.level, data, state: E.createState(data) };
    open(true);
    if (!kept) {
      $('note-text').textContent = 'No room to keep this one: it will be gone when the game closes.';
      $('note').hidden = false;
    }
  },
});
$('photo-on').addEventListener('click', () => { if (game?.mode === 'photo') return photo.leave(); switchTo('photo'); });

/* ---------- menu ---------- */

function toggles() {
  $('difficulty').firstChild.textContent = store.fixed ? 'Difficulty: fixed' : 'Difficulty: follows you';
  $('difficulty').querySelector('small').textContent = store.fixed ? 'the same for everyone' : `just now: ${H.word(store.heat)}`;
  $('sound').textContent = store.sound ? 'Sound on' : 'Sound off';
  $('sound').setAttribute('aria-pressed', store.sound);
  $('marks').textContent = store.marks ? 'Marks on' : 'Marks off';
  $('marks').setAttribute('aria-pressed', store.marks);
  $('look').querySelector('small').textContent = lookName();
  $('stitch').textContent = `Stitches: ${store.plain ? 'plain' : 'knitted'}`;
  $('hang').textContent = `Columns: ${store.hang ? 'hanging' : 'falling'}`;
}
function menu(show) {
  $('menu').hidden = !show;
  if (show) {
    toggles();
    for (const b of $('menu').querySelectorAll('[data-mode]')) b.setAttribute('aria-current', b.dataset.mode === (game?.mode || store.mode));
    $('choose').hidden = store.highest < 2;
    $('menu-close').focus();
  } else $('menu-open').focus();
}
$('menu-open').addEventListener('click', () => menu(true));
$('menu-close').addEventListener('click', () => menu(false));
$('menu').addEventListener('click', (e) => { if (e.target === $('menu')) menu(false); });
addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!$('helpers').hidden) openTools(false);
  else if (!$('turning').hidden) closeTurn();
  else if (!$('sure').hidden) answer(false);
  else if (photo.open) photo.leave();
  else if (!$('scarves').hidden) $('scarves').hidden = true;
  else if (!$('levels').hidden) $('levels').hidden = true;
  else if (!$('menu').hidden) menu(false);
});
$('menu-restart').addEventListener('click', askRestart);

$('choose').addEventListener('click', () => {
  menu(false);
  $('level-list').replaceChildren(...Array.from({ length: store.highest }, (_, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = i + 1;
    b.setAttribute('aria-label', `Level ${i + 1}`);
    if (i + 1 === store.level) b.setAttribute('aria-current', 'true');
    b.addEventListener('click', () => chooseLevel(i + 1));
    return b;
  }));
  $('levels').hidden = false;
  $('levels-close').focus();
});
$('levels-close').addEventListener('click', () => { $('levels').hidden = true; });
function goTo(level) {
  persist();
  closeSheets();
  game = null;
  store.mode = 'main';
  store.level = level;
  store.games.main = null;
  return freshGame('main', level);
}

/* ---------- moving between the three ---------- */

function switchTo(mode) {
  persist();
  closeSheets();
  game = null;
  store.mode = mode;
  start(mode);
}
function scarves() {
  menu(false);
  const saved = savedScarf();
  const best = store.scarf.day === dayNumber() && store.scarf.today ? `Today\u2019s best ${length(store.scarf.today)} \u00b7 ` : '';
  $('scarves-best').textContent = store.scarf.ever ? `${best}best ever ${length(store.scarf.ever)}` : '';
  $('scarf-on').hidden = !(saved?.state && saved.state.wound > 0);
  if (saved?.state) $('scarf-on').textContent = `Carry on, ${length(saved.state.wound)}`;
  $('scarves').hidden = false;
  $(saved?.state?.wound > 0 ? 'scarf-on' : 'scarf-today').focus();
}
$('menu').querySelector('.modes').addEventListener('click', (e) => {
  const mode = e.target.closest('[data-mode]')?.dataset.mode;
  if (!mode) return;
  if (mode === 'scarf') return scarves();
  if (mode === 'photo') { menu(false); return photo.offer(!!savedPhoto()); }
  if (mode === game?.mode) return menu(false);
  switchTo(mode);
});
/** Leave what is in hand, kept, and take up a scarf. */
function takeUp(go) {
  persist();
  if (game?.mode === 'scarf') Store.scarfBest(store, game.state.wound, game.daily ? game.day : 0);
  closeSheets();
  game = null;
  store.mode = 'scarf';
  go();
}
$('scarf-on').addEventListener('click', () => takeUp(() => resumeScarf()));
/** Another scarf takes the saved one's place: ask first if there is much to lose. */
function replace(go) {
  if (game?.mode === 'scarf') persist();
  const saved = savedScarf();
  if (!(saved?.state?.taken > 0)) return takeUp(go);
  $('scarves').hidden = true;
  ask(atLength(saved.state.wound), () => takeUp(go), () => takeUp(() => resumeScarf(saved)));
}
$('scarf-today').addEventListener('click', () => {
  const saved = savedScarf();
  // today's, part played, is picked up where it was left: nothing is lost
  if (saved?.daily && saved.day === dayNumber()) takeUp(() => resumeScarf(saved) || newScarf({ daily: true, seed: dayNumber() }));
  else replace(() => newScarf({ daily: true, seed: dayNumber() }));
});
$('scarf-new').addEventListener('click', () => replace(() => newScarf({ seed: randomSeed() })));
$('scarf-cancel').addEventListener('click', () => { $('scarves').hidden = true; settled(); });
$('difficulty').addEventListener('click', () => { store.fixed = !store.fixed; toggles(); persist(); premakeWhenDue(); });
$('stitch').addEventListener('click', () => {
  store.plain = !store.plain;
  stage.setPlain(store.plain);
  toggles();
  persist();
});
$('hang').addEventListener('click', () => {
  store.hang = !store.hang;
  stage.setHang(store.hang);
  if (shown === 'turn') note('turn');
  toggles();
  persist();
});
$('look').addEventListener('click', () => {
  store.look = LOOKS[(LOOKS.indexOf(store.look) + 1) % LOOKS.length];
  wear();
  toggles();
  persist();
});
$('sound').addEventListener('click', () => { store.sound = !store.sound; wake(); toggles(); persist(); });
$('marks').addEventListener('click', () => {
  store.marks = !store.marks;
  stage.setMarks(store.marks);
  if (game && !loading) draw({ still: true });
  toggles();
  persist();
});
// a hosted copy has no useful URL, so nothing that depends on one shows there
if (window.claude) $('links').hidden = true;

addEventListener('pagehide', persist);
// asked for before the page is reloaded on purpose
addEventListener('looseends:save', persist);
window.__game = {
  get game() { return game; }, get loading() { return loading; }, get busy() { return stage.busy; }, stage, timings, store,
  get making() { return making?.level ?? null; },
  go: (level) => goTo(level),
  turn,
};

toggles();
wear();
stage.setPlain(store.plain);
stage.setMarks(store.marks);
stage.setHang(store.hang);
start(['today', 'scarf', 'photo'].includes(store.mode) ? store.mode : 'main');
