// The fast settle, the winding as watched, what is stored, and the level that ships.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as E from '../game/engine.js';
import * as S from '../game/sim.js';
import * as Store from '../game/store.js';
import { pack, unpack } from '../game/make.js';
import { replay, winRate, config, startMoves } from '../game/levels.js';
import { measure, DENSITY } from '../game/picture.js';
import { mulberry32 } from '../js/patterns.js';
import { synth } from './synth.mjs';

const int = (rnd, a, b) => a + Math.floor(rnd() * (b - a + 1));

/** Noise in blocks: every kind of run length, so runs end inside, at and past a bobbin's room. */
function rough(rnd) {
  const w = int(rnd, 3, rnd() < 0.1 ? 100 : 24), h = int(rnd, 3, 24), colours = int(rnd, 2, 6);
  const grid = new Array(w * h);
  for (let i = 0; i < grid.length; i++) {
    const copy = rnd() < 0.7 && i >= w;
    grid[i] = copy ? grid[i - w] : i % w && rnd() < 0.5 ? grid[i - 1] : int(rnd, 0, colours - 1);
  }
  return { w, h, grid, colours };
}

/** The rule written the obvious way: rounds, oldest first, one stitch from the tallest column, leftmost on a tie. */
function plain(grid, w, rem, rack) {
  for (let moved = true; moved;) {
    moved = false;
    for (const slot of rack.map((_, i) => i).filter((i) => rack[i]).sort((a, b) => rack[a].age - rack[b].age)) {
      const b = rack[slot];
      let col = -1;
      for (let c = 0; c < w; c++) if (rem[c] && grid[(rem[c] - 1) * w + c] === b.c && (col < 0 || rem[c] > rem[col])) col = c;
      if (col < 0) continue;
      rem[col]--;
      moved = true;
      if (!--b.left) rack[slot] = null;
    }
  }
}

test('the fast settle ends exactly where the stitch-by-stitch one does, on 4000 random cases', () => {
  for (let seed = 1; seed <= 4000; seed++) {
    const rnd = mulberry32(seed), { w, h, grid, colours } = rough(rnd);
    // ages in no particular slot order
    const slots = int(rnd, 1, 8), ages = Array.from({ length: slots }, (_, i) => i).sort(() => rnd() - 0.5);
    const rack = Array.from({ length: slots }, (_, i) => (rnd() < 0.15 ? null : { id: i, c: int(rnd, 0, colours - 1), left: int(rnd, 1, 60), age: ages[i] }));
    const start = Array.from({ length: w }, () => (rnd() < 0.3 ? int(rnd, 0, h) : h));
    const run = (how) => {
      const rem = start.slice(), r = rack.map((b) => b && { ...b }), events = how === 'events' ? [] : undefined;
      if (how === 'plain') plain(grid, w, rem, r);
      else E.wind(grid, w, rem, r, events);
      if (events) assert.equal(events.filter((e) => e.t === 'wind').length, start.reduce((a, b) => a + b, 0) - rem.reduce((a, b) => a + b, 0));
      return { rem, r };
    };
    const slow = run('events');
    assert.deepEqual(run('fast'), slow, `seed ${seed}`);
    assert.deepEqual(run('plain'), slow, `seed ${seed} against the plain one`);
  }
});

/** A level of top-row bobbins that exactly covers a picture, to drive the engine and the view with. */
function poured(seed) {
  const rnd = mulberry32(seed), g = synth(int(rnd, 12, 40), int(rnd, 10, 30), int(rnd, 2, 6), seed);
  const count = [];
  for (const c of g.cells) count[c] = (count[c] || 0) + 1;
  const bobs = [];
  count.forEach((n, c) => {
    while (n > 0) {
      const take = Math.min(n, int(rnd, 5, 90));
      bobs.push({ k: 'b', id: bobs.length, c, n: take, f: 0, w: false, t: -1 });
      n -= take;
    }
  });
  for (let i = bobs.length - 1; i > 0; i--) { const j = int(rnd, 0, i); [bobs[i], bobs[j]] = [bobs[j], bobs[i]]; }
  return { rnd, level: { w: g.w, h: g.h, grid: g.cells, cols: bobs.length, rows: 1, cells: bobs, slots: 7 } };
}

test('however the taps fall and frames arrive, the view ends exactly at the engine, and never stalls', () => {
  let midWind = 0, shared = 0;
  for (let seed = 1; seed <= 250; seed++) {
    const { rnd, level } = poured(seed);
    const s = E.createState(level), sim = S.createSim(level);
    S.snap(sim, s);
    const taps = level.cells.map((_, i) => i);
    let next = 0;
    const slots = () => sim.bobbins.length;
    for (let guard = 0; guard < 200000; guard++) {
      // a slot is only free when it looks free
      const canTap = next < taps.length && slots() < s.rack.length && E.group(s, taps[next]);
      if (canTap && rnd() < 0.08) {
        if (S.winding(sim)) midWind++;
        const events = E.take(s, taps[next++], { record: false });
        for (const e of events) if (e.t === 'take') S.arrive(sim, e, rnd() < 0.5 ? 0.16 : 0);
        S.aim(sim, s);
      }
      const before = sim.rem.reduce((a, b) => a + b, 0);
      const taken = S.step(sim, rnd() < 0.05 ? 0.4 : rnd() * 0.05);
      for (const t of taken) assert.ok(sim.rem[t.c] >= s.rem[t.c], 'never below the engine');
      assert.equal(before - sim.rem.reduce((a, b) => a + b, 0), taken.length);
      if (new Set(taken.map((t) => sim.bobbins.find((b) => b.id === t.id).c)).size < new Set(taken.map((t) => t.id)).size) shared++;
      for (const b of [...sim.bobbins]) if (!b.left) S.release(sim, b.id);
      if (!S.winding(sim) && !(next < taps.length && slots() < s.rack.length && E.group(s, taps[next]))) break;
      assert.ok(guard < 199999, `stalled, seed ${seed}`);
    }
    assert.deepEqual(sim.rem, s.rem, `seed ${seed}`);
    const held = s.rack.filter(Boolean).map((b) => [b.id, b.left]).sort((a, b) => a[0] - b[0]);
    assert.deepEqual(sim.bobbins.map((b) => [b.id, b.left]).sort((a, b) => a[0] - b[0]), held, `seed ${seed}`);
  }
  assert.ok(midWind > 200 && shared > 0, 'taps did arrive mid-wind, and same colours did wind side by side');
});

test('the tallest column goes first, and the leftmost of a tie, in the settle and in the view', () => {
  // column heights 2, 3, 1, 3: every stitch colour 0
  const w = 4, grid = new Array(12).fill(0);
  const start = [2, 3, 1, 3], order = [1, 3, 0, 1, 3, 0, 1, 2, 3];
  const events = [];
  E.wind(grid, w, start.slice(), [{ id: 0, c: 0, left: 99, age: 0 }], events);
  assert.deepEqual(events.map((e) => e.c), order);
  const sim = S.createSim({ w, h: 3, grid });
  sim.rem = start.slice();
  sim.want = [0, 0, 0, 0];
  S.arrive(sim, { id: 0, c: 0, n: 99 }).want = 0;
  assert.deepEqual(S.step(sim, 1).map((t) => t.c), order);
});

test('two bobbins of one colour take turns, the older first, and one that fills stops', () => {
  const events = [], rack = [{ id: 5, c: 0, left: 2, age: 7 }, { id: 6, c: 0, left: 9, age: 3 }];
  E.wind([0, 0, 0, 0, 0, 0], 3, [2, 2, 2], rack, events);
  assert.deepEqual(events.filter((e) => e.t === 'wind').map((e) => [e.id, e.c]), [[6, 0], [5, 1], [6, 2], [5, 0], [6, 1], [6, 2]]);
  assert.equal(rack[0], null);
});

test('a column uncovered in a round can be taken in that same round', () => {
  // column 0 is colour 1 over colour 0; the older bobbin uncovers it for the younger
  const events = [];
  E.wind([1, 0], 1, [2], [{ id: 0, c: 0, left: 1, age: 0 }, { id: 1, c: 1, left: 1, age: 1 }], events);
  assert.deepEqual(events.filter((e) => e.t === 'wind').map((e) => e.id), [0, 1]);
});

test('winding is 11 stitches a second each, and only the finale is faster', () => {
  const level = { w: 40, h: 20, grid: new Array(800).fill(0), cols: 2, rows: 1, slots: 7, cells: [0, 1].map((i) => ({ k: 'b', id: i, c: 0, n: 400, f: 0, w: false, t: -1 })) };
  const s = E.createState(level), sim = S.createSim(level);
  const tap = (i) => { for (const e of E.take(s, i)) if (e.t === 'take') S.arrive(sim, e); S.aim(sim, s); };
  const run = (seconds) => { for (let t = 0; t < seconds * 60; t++) S.step(sim, 1 / 60); };
  tap(0);
  run(5);
  assert.ok(Math.abs(400 - sim.bobbins[0].left - 55) <= 1);
  tap(1);
  const was = sim.bobbins[0].left;
  run(2);
  assert.ok(was - sim.bobbins[0].left > 55, 'no bobbins left on the board: it ramps up');
  assert.equal(sim.boost, S.FINALE);
});

const memory = (init = {}) => {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
};

test('a first visit starts at level 1', () => {
  const s = Store.load(memory());
  assert.deepEqual([s.level, s.highest, s.sound, s.marks], [1, 1, true, false]);
});

test('a version 1 save keeps its settings and highest level, restarts at 1 and drops half-played levels', () => {
  const disk = memory({
    'looseends.v1': JSON.stringify({ v: 1, level: 14, mode: 'main', sound: false, marks: true, games: { main: {} } }),
    'looseends.v1.main': '{}', 'looseends.v1.today': '{}',
  });
  const s = Store.load(disk);
  assert.deepEqual([s.level, s.highest, s.sound, s.marks, s.mode], [1, 14, false, true, 'main']);
  assert.deepEqual(s.games, {});
  assert.deepEqual([...disk.m.keys()], [Store.KEY]);
  assert.equal(Store.load(disk).highest, 14, 'and stays kept on the next visit');
});

test('levels stored by an older generator are dropped, settings and progress kept', () => {
  const disk = memory({
    'looseends.v2': JSON.stringify({ v: 2, level: 7, highest: 9, sound: false, marks: true, games: { main: { level: 7 } } }),
    'looseends.v2.main': '{}', 'looseends.v2.next': '{}',
  });
  const s = Store.load(disk);
  assert.deepEqual([s.gen, s.level, s.highest, s.sound, s.marks], [Store.GEN, 7, 9, false, true]);
  assert.deepEqual(s.games, {});
  assert.deepEqual([...disk.m.keys()], ['looseends.v2']);
  assert.ok(Store.levelKey('main') !== 'looseends.v2.main');
});

test('the highest level is never lost', () => {
  // an old tab writes a version 1 record after the new one exists
  const disk = memory({ 'looseends.v2': JSON.stringify({ v: 2, level: 3, highest: 5, sound: true }), 'looseends.v1': JSON.stringify({ level: 30, sound: false }) });
  const s = Store.load(disk);
  assert.deepEqual([s.highest, s.level, s.sound], [30, 3, true]);
  // storage that will not take the new record keeps the old one
  const stuck = memory({ 'looseends.v1': JSON.stringify({ level: 9 }) });
  stuck.setItem = () => { throw new Error('full'); };
  assert.equal(Store.load(stuck).highest, 9);
  assert.ok(stuck.getItem('looseends.v1'));
  Store.won(s, 40);
  assert.deepEqual([s.level, s.highest], [41, 41]);
  Store.won(s, 2);
  assert.deepEqual([s.level, s.highest], [3, 41]);
  assert.equal(Store.load(memory({ 'looseends.v2': 'nonsense' })).level, 1);
});

test('level 1 ships ready-made, packs and unpacks, and is won by its stored solution', () => {
  const raw = JSON.parse(fs.readFileSync(new URL('../game/level-1.json', import.meta.url)));
  const lv = unpack(raw);
  assert.equal(lv.level, 1);
  assert.deepEqual([lv.w, lv.h, lv.cols], [config(1).w, config(1).h, config(1).cols]);
  assert.ok(lv.piece.zones.length && lv.palette.length >= 7);
  assert.equal(replay(lv), 'won');
  assert.ok(winRate(lv, 77, 200) >= 0.45);
  assert.ok(startMoves(lv) >= 3);
  const m = measure(lv.grid, lv.w, lv.h);
  assert.ok(Math.abs(m.edges - DENSITY.mixed.edges) <= 0.03 && m.plain <= DENSITY.mixed.plain, `edges ${m.edges}, plain ${m.plain}`);
  assert.ok(m.bottomColours >= 3 && m.bottomMost <= 0.6);
  assert.deepEqual(pack(lv).grid, raw.grid);
  assert.throws(() => unpack({ ...raw, grid: raw.grid.slice(1) }));
});
