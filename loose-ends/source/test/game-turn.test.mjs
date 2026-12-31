// Turn: the rule on tiny hand-worked pictures, then undo, saving, and what the watcher sees.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../game/engine.js';
import * as S from '../game/sim.js';
import { mulberry32 } from '../js/patterns.js';

const bob = (id, c, n, more = {}) => ({ k: 'b', id, c, n, f: 0, w: false, t: -1, ...more });
const rows = (g) => Array.from({ length: g.h }, (_, y) => g.grid.slice(y * g.w, (y + 1) * g.w).join(''));
/** what is on screen: the standing stitches resting on the bottom, gaps as dots */
const shown = (g) => Array.from({ length: g.h }, (_, y) => Array.from({ length: g.w }, (_, c) => {
  const row = y - (g.h - g.rem[c]);
  return row >= 0 ? g.grid[row * g.w + c] : '.';
}).join(''));
const counts = (g) => {
  const out = {};
  for (const ch of shown(g).join('')) if (ch !== '.') out[ch] = (out[ch] || 0) + 1;
  return out;
};
const pic = (lines, rem) => ({ w: lines[0].length, h: lines.length, grid: lines.join('').split('').map(Number), rem: rem || new Array(lines[0].length).fill(lines.length) });
const turnIt = (g, dir) => E.rotate(g.grid, g.w, g.h, g.rem, dir);

test('a full picture turned right: old right edge at the bottom, old bottom row up the left', () => {
  const g = pic(['123', '456']);
  assert.deepEqual(shown(turnIt(g, 'R')), ['41', '52', '63']);
  assert.deepEqual(shown(turnIt(g, 'L')), ['36', '25', '14']);
});

test('with gaps, the block turns and then every column drops', () => {
  // on screen:  1..    column heights 3, 1, 2
  //             4.3
  //             756
  const g = { w: 3, h: 3, grid: [1, 5, 3, 4, 0, 6, 7, 0, 0], rem: [3, 1, 2] };
  assert.deepEqual(shown(g), ['1..', '4.3', '756']);
  // clockwise the block reads 741 / 5.. / 63. , and falls
  assert.deepEqual(shown(turnIt(g, 'R')), ['7..', '54.', '631']);
  // anticlockwise it reads .36 / ..5 / 147 , and falls
  assert.deepEqual(shown(turnIt(g, 'L')), ['..6', '.35', '147']);
});

test('the shape swaps, and an emptied column is kept', () => {
  const g = pic(['1111', '2222', '3333'], [1, 1, 1, 1]);
  const r = turnIt(g, 'R');
  assert.deepEqual([r.w, r.h, r.rem], [3, 4, [4, 0, 0]]);
  assert.deepEqual(rows({ ...r, grid: r.grid }).map((l) => l[0]).join(''), '1111');
});

test('no stitch of any colour is made or lost, however ragged', () => {
  const rnd = mulberry32(5);
  for (let n = 0; n < 300; n++) {
    const w = 1 + Math.floor(rnd() * 9), h = 1 + Math.floor(rnd() * 9);
    const g = { w, h, grid: Array.from({ length: w * h }, () => Math.floor(rnd() * 4)), rem: Array.from({ length: w }, () => Math.floor(rnd() * (h + 1))) };
    for (const dir of ['L', 'R']) {
      const t = turnIt(g, dir);
      assert.deepEqual(counts(t), counts(g), dir);
      assert.equal(t.rem.reduce((a, b) => a + b), g.rem.reduce((a, b) => a + b));
    }
  }
});

test('left then right on a full rectangle returns it', () => {
  const rnd = mulberry32(9);
  const g = { w: 7, h: 5, grid: Array.from({ length: 35 }, () => Math.floor(rnd() * 6)), rem: new Array(7).fill(5) };
  for (const [a, b] of [['L', 'R'], ['R', 'L']]) {
    const back = turnIt(turnIt(g, a), b);
    assert.deepEqual(back, { grid: g.grid, w: 7, h: 5, rem: g.rem });
  }
  let four = g;
  for (let i = 0; i < 4; i++) four = turnIt(four, 'R');
  assert.deepEqual(four.grid, g.grid);
});

// bottom row is colour 1; after a right turn the old right column (colour 0) is the bottom
const lv = (level = 6) => ({
  level, w: 3, h: 2, grid: [2, 2, 0, 1, 1, 0], cols: 3, rows: 1, slots: 1,
  cells: [bob(0, 0, 2), bob(1, 1, 2), bob(2, 2, 2)],
});

test('once a level, from level 6; it winds the rack and rescues a jam', () => {
  assert.equal(E.createState(lv(5)).turns, 0);
  assert.equal(E.turn(E.createState(lv(5)), 'R'), null);
  const s = E.createState(lv());
  E.take(s, 2); // colour 2 is nowhere loose: the one slot is stuck
  assert.equal(E.status(s), 'jammed');
  assert.ok(E.offers(s).includes('turn'));
  const ev = E.turn(s, 'L');
  assert.ok(ev);
  assert.equal(ev[0].t, 'turn');
  assert.equal(ev[0].rem.reduce((a, b) => a + b), 6, 'the event shows the picture before any winding');
  assert.ok(ev.some((e) => e.t === 'wind'), 'the racked bobbin starts from the new edge');
  assert.equal(s.turns, 0);
  assert.equal(E.turn(s, 'L'), null, 'only once');
});

test('turn as the first move, and as the last one that wins', () => {
  const first = E.createState(lv());
  assert.ok(E.turn(first, 'R'));
  assert.deepEqual([first.w, first.h], [2, 3]);
  // the last move of all: everything is racked, the one stitch wanted is buried, and the turn wins
  const s = E.createState({ level: 9, w: 2, h: 2, grid: [0, 0, 1, 0], cols: 2, rows: 1, slots: 2, cells: [bob(0, 0, 3), bob(1, 1, 1)] });
  s.rem = [2, 2];
  s.grid = [0, 0, 0, 1];
  E.take(s, 1);
  E.take(s, 0);
  assert.ok(E.isWon(s), 'sanity');
  const t = E.createState({ level: 9, w: 2, h: 2, grid: [1, 0, 0, 0], cols: 1, rows: 1, slots: 1, cells: [bob(0, 1, 1)] });
  t.rem = [2, 0]; // on screen only the left column: 1 above 0
  E.take(t, 0);
  assert.equal(E.status(t), 'jammed');
  assert.deepEqual(E.offers(t).filter((o) => o === 'turn'), ['turn']);
  const ev = E.turn(t, 'L'); // the upper stitch is now on the bottom
  assert.equal(t.rack[0], null);
  assert.ok(ev.some((e) => e.t === 'full'));
});

test('undo puts the picture, its shape and the turn back exactly', () => {
  const s = E.createState(lv());
  E.take(s, 2);
  const before = JSON.stringify(E.snapshot(s));
  E.turn(s, 'L');
  assert.notEqual(JSON.stringify(E.snapshot(s)), before);
  assert.ok(E.undo(s));
  assert.equal(JSON.stringify(E.snapshot(s)), before);
  assert.equal(s.turns, 1);
  assert.equal(s.grid, s.base);
});

test('a turned board survives saving and loading, undo history and all', () => {
  const level = lv();
  const s = E.createState(level);
  E.take(s, 2);
  E.turn(s, 'R');
  const back = E.restore(level, JSON.parse(JSON.stringify(E.serialise(s))));
  assert.deepEqual(E.serialise(back), E.serialise(s));
  assert.equal(E.turn(back, 'L'), null);
  assert.ok(E.undo(back));
  assert.deepEqual([back.w, back.h, back.turns], [3, 2, 1]);
  assert.deepEqual(back.grid, level.grid);
});

test('a save from before there were turns still loads, with its turn to use', () => {
  const level = lv();
  const s = E.createState(level);
  E.take(s, 0);
  const old = JSON.parse(JSON.stringify(E.serialise(s)));
  for (const d of [old, ...old.history]) for (const k of ['grid', 'w', 'h', 'turns']) delete d[k];
  const back = E.restore(level, old);
  assert.deepEqual([back.w, back.h, back.turns, back.taken], [3, 2, 1, 1]);
  assert.ok(E.undo(back));
  assert.deepEqual([back.w, back.turns, back.taken], [3, 1, 0]);
});

test('watched or not: the sim reaches the engine\'s picture after a turn, gaps and all', () => {
  const rnd = mulberry32(31);
  for (let n = 0; n < 200; n++) {
    const w = 3 + Math.floor(rnd() * 8), h = 3 + Math.floor(rnd() * 8), grid = Array.from({ length: w * h }, () => Math.floor(rnd() * 3));
    const cells = Array.from({ length: 5 }, (_, i) => bob(i, Math.floor(rnd() * 3), 1 + Math.floor(rnd() * w * h / 4)));
    const level = { level: 8, w, h, grid, cols: 5, rows: 1, cells, slots: 5 };
    const s = E.createState(level);
    const sim = S.createSim({ w, h, grid });
    S.snap(sim, s);
    const run = () => { for (let i = 0; i < 4000 && S.winding(sim); i++) S.step(sim, 0.05); };
    const moves = [0, 1, 'L', 2, 3, 4];
    if (rnd() < 0.5) moves[2] = 'R';
    for (const m of moves) {
      const ev = E.play(s, m);
      if (!ev) continue;
      if (typeof m === 'string') S.turned(sim, ev[0]);
      else for (const e of ev) if (e.t === 'take') S.arrive(sim, e);
      S.aim(sim, s);
      run();
      assert.deepEqual(sim.rem, s.rem, `case ${n}`);
      for (const b of [...sim.bobbins]) if (!b.left) S.release(sim, b.id);
    }
  }
});

test('the fast settling still matches the plain rule on turned, gappy pictures', () => {
  const plain = (grid, w, rem, rack) => {
    const order = rack.map((b, i) => i).filter((i) => rack[i]).sort((a, b) => rack[a].age - rack[b].age);
    for (let moved = true; moved;) {
      moved = false;
      for (const slot of order) {
        const b = rack[slot];
        if (!b) continue;
        let col = -1;
        for (let c = 0; c < w; c++) if (rem[c] && grid[(rem[c] - 1) * w + c] === b.c && (col < 0 || rem[c] > rem[col])) col = c;
        if (col < 0) continue;
        rem[col]--;
        moved = true;
        if (!--b.left) rack[slot] = null;
      }
    }
  };
  const rnd = mulberry32(77);
  for (let n = 0; n < 2000; n++) {
    const w = 2 + Math.floor(rnd() * 90), h = 2 + Math.floor(rnd() * 90), colours = 2 + Math.floor(rnd() * 5);
    const flat = Array.from({ length: w * h }, () => Math.floor(rnd() * colours));
    const t = E.rotate(flat, w, h, Array.from({ length: w }, () => Math.floor(rnd() * (h + 1))), rnd() < 0.5 ? 'L' : 'R');
    const rack = Array.from({ length: 7 }, (_, i) => (rnd() < 0.3 ? null : { id: i, c: Math.floor(rnd() * colours), left: 1 + Math.floor(rnd() * 90), age: Math.floor(rnd() * 100) * 10 + i }));
    const a = { rem: t.rem.slice(), rack: rack.map((b) => b && { ...b }) }, b = { rem: t.rem.slice(), rack: rack.map((x) => x && { ...x }) };
    E.wind(t.grid, t.w, a.rem, a.rack);
    plain(t.grid, t.w, b.rem, b.rack);
    assert.deepEqual(a, b, `case ${n}`);
  }
});
