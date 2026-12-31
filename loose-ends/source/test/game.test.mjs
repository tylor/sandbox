// Engine rules, one by one, on tiny hand-made levels.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../game/engine.js';
import { mulberry32 } from '../js/patterns.js';
import { synth } from './synth.mjs';

const bob = (id, c, n, more = {}) => ({ k: 'b', id, c, n, f: 0, w: false, t: -1, ...more });
/** rows of the picture as strings of colour digits, board as rows of cells */
function level(pic, board, slots = 7) {
  return {
    w: pic[0].length, h: pic.length, grid: pic.join('').split('').map(Number),
    cols: board[0].length, rows: board.length, cells: board.flat(), slots,
  };
}
const kinds = (events) => events.map((e) => e.t);

test('a bobbin winds only loose stitches of its colour, bottom up, which loosens more', () => {
  const s = E.createState(level(['11', '00', '10'], [[bob(0, 0, 3), bob(1, 1, 3)]]));
  const ev = E.take(s, 0);
  assert.deepEqual(ev.filter((e) => e.t === 'wind').map((e) => [e.r, e.c]), [[2, 1], [1, 1]]);
  assert.deepEqual(s.rem, [3, 1]);
  assert.equal(s.rack[0].left, 1);
});

test('a full bobbin leaves and frees its slot; win empties the rack', () => {
  const s = E.createState(level(['1', '0'], [[bob(0, 0, 1), bob(1, 1, 1)]]));
  const ev = E.take(s, 0);
  assert.ok(kinds(ev).includes('full'));
  assert.ok(s.rack.every((b) => !b));
  assert.ok(kinds(E.take(s, 1)).includes('won'));
  assert.equal(E.status(s), 'won');
  assert.equal(E.take(s, 0), null);
});

test('same-colour bobbins fill oldest first', () => {
  const s = E.createState(level(['00', '11'], [[bob(0, 0, 2), bob(1, 0, 2), bob(2, 1, 2)]]));
  E.take(s, 1);
  E.take(s, 0);
  E.take(s, 2);
  assert.equal(s.rack.filter(Boolean).length, 1);
  assert.equal(s.rack.find(Boolean).id, 0);
});

test('reachable: top row, or touching any empty cell, joined to the top or not', () => {
  const B = (i) => bob(i, 0, 1);
  const lv = level(['0'], [[B(0), B(1), B(2)], [B(3), B(4), B(5)], [B(6), B(7), null], [B(8), B(9), B(10)], [B(11), B(12), B(13)]]);
  const open = E.reachable(E.createState(lv));
  // the top row, and the three beside the walled-in hole at cell 8
  assert.deepEqual([...open], [1, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 0, 0].map((v, i) => (i === 11 ? 1 : v)));
  const s = E.createState(lv);
  assert.ok(E.take(s, 11));
  assert.equal(E.take(s, 12), null, 'nowhere near a space');
});

test('jam: every slot held after settling', () => {
  const s = E.createState(level(['1', '0'], [[bob(0, 1, 1), bob(1, 1, 1), bob(2, 0, 1)]], 2));
  assert.ok(!kinds(E.take(s, 0)).includes('jammed'));
  assert.ok(kinds(E.take(s, 1)).includes('jammed'));
  assert.equal(E.status(s), 'jammed');
  assert.equal(E.take(s, 2), null);
});

test('frozen thaws after that many takes, and no helper can force it', () => {
  const s = E.createState(level(['000'], [[bob(0, 0, 1), bob(1, 0, 1, { f: 2 }), bob(2, 0, 1)]]));
  assert.equal(E.take(s, 1), null);
  assert.equal(E.take(s, 1, { any: true }), null);
  E.take(s, 0);
  assert.ok(E.take(s, 2).some((e) => e.t === 'thaw' && e.cell === 1));
  assert.ok(E.take(s, 1));
});

test('wrapped shows its colour once it can be taken', () => {
  const s = E.createState(level(['00'], [[bob(0, 0, 1)], [bob(1, 0, 1, { w: true })]]));
  assert.equal(s.cells[1].w, true);
  assert.ok(E.take(s, 0).some((e) => e.t === 'reveal' && e.cell === 1));
  assert.equal(s.cells[1].w, false);
});

test('tied pair goes together, needs both reachable and two free slots', () => {
  const lv = level(['0000'], [[bob(0, 1, 1), bob(1, 0, 1)], [bob(2, 0, 1, { t: 3 }), bob(3, 0, 1, { t: 2 })]]);
  const s = E.createState(lv);
  assert.equal(E.take(s, 2), null, 'neither reachable');
  E.take(s, 1);
  assert.equal(E.take(s, 2), null, 'one reachable');
  const t = E.createState({ ...lv, slots: 2 });
  E.take(t, 1);
  E.take(t, 0);
  assert.equal(E.take(t, 2), null, 'one slot free');
  const u = E.createState(lv);
  E.take(u, 0);
  E.take(u, 1);
  const ev = E.take(u, 3);
  assert.equal(ev.filter((e) => e.t === 'take').length, 2);
  assert.ok(!u.cells[2] && !u.cells[3]);
});

test('a box pushes whenever its cell is empty, is solid until empty, then is an empty cell', () => {
  const box = { k: 'x', d: 3, q: [bob(1, 0, 1), bob(2, 0, 1)] };
  const s = E.createState(level(['000'], [[bob(0, 0, 1), box], [null, null]]));
  assert.equal(s.cells[1].q.length, 2, 'facing cell is occupied');
  assert.equal(E.take(s, 1), null);
  let ev = E.take(s, 0);
  assert.ok(ev.some((e) => e.t === 'push' && e.id === 1 && e.left === 1));
  ev = E.take(s, 0);
  assert.ok(ev.some((e) => e.t === 'boxgone'));
  assert.equal(s.cells[1], null);
  assert.equal(s.cells[0].id, 2);
});

test('take any ignores reachability once, and only spends itself when needed', () => {
  const s = E.createState(level(['000'], [[bob(0, 0, 1)], [bob(1, 0, 1)], [bob(2, 0, 1)]]));
  assert.ok(E.take(s, 0, { any: true }));
  assert.equal(s.helpers.any, 1);
  const t = E.createState(level(['000'], [[bob(0, 0, 1)], [bob(1, 0, 1)], [bob(3, 0, 1)], [bob(2, 0, 1)]]));
  assert.ok(E.take(t, 3, { any: true }));
  assert.equal(t.helpers.any, 0);
  assert.equal(E.take(t, 1), null, 'still out of reach');
});

test('one more slot, and which helpers a jam offers', () => {
  const s = E.createState(level(['1', '0'], [[bob(0, 1, 1), bob(1, 0, 1)]], 1));
  E.take(s, 0);
  assert.equal(E.status(s), 'jammed');
  assert.deepEqual(E.offers(s), ['undo', 'slot'], 'take any cannot help with no free slot');
  assert.ok(E.addSlot(s));
  assert.equal(E.status(s), 'playing');
  assert.equal(E.addSlot(s), false);
});

test('undo restores exactly, three times, keeping an added slot', () => {
  const g = synth(20, 16, 4, 3);
  const count = [0, 0, 0, 0];
  for (const c of g.cells) count[c]++;
  const lv = level(Array.from({ length: 16 }, (_, r) => g.cells.slice(r * 20, r * 20 + 20).join('')),
    [count.map((n, c) => bob(c, c, n)), [bob(4, 0, 5), bob(5, 1, 5), bob(6, 2, 5), bob(7, 3, 5)]]);
  const s = E.createState(lv);
  const seen = [];
  for (const i of [0, 1, 2, 3]) {
    seen.push(JSON.stringify(E.snapshot(s)));
    assert.ok(E.take(s, i));
    if (E.isWon(s)) break;
  }
  let left = 3;
  while (left > 0 && s.history.length) {
    assert.ok(E.undo(s));
    left--;
    assert.equal(JSON.stringify(E.snapshot(s)), seen.pop());
  }
  assert.equal(s.helpers.undo, left);
  assert.equal(E.undo(s), false);
  const t = E.createState(lv);
  E.take(t, 0);
  E.addSlot(t);
  E.undo(t);
  assert.equal(t.rack.length, 8);
});

test('serialise and restore resume exactly', () => {
  const lv = level(['11', '00'], [[bob(0, 0, 1), bob(1, 0, 1), bob(2, 1, 2)]]);
  const s = E.createState(lv);
  E.take(s, 0);
  const back = E.restore(lv, JSON.parse(JSON.stringify(E.serialise(s))));
  assert.deepEqual(E.serialise(back), E.serialise(s));
});

// Winding in any order gives the same picture as long as no bobbin fills part-way through.
// When one does, which stitches it got depends on the order, so the engine fixes one.
function windAnyOrder(grid, w, rem, rack, rnd) {
  for (;;) {
    const loose = [];
    for (let c = 0; c < w; c++) if (rem[c] && rack.some((b) => b && b.c === grid[(rem[c] - 1) * w + c])) loose.push(c);
    if (!loose.length) return;
    const c = loose[Math.floor(rnd() * loose.length)];
    const colour = grid[(rem[c] - 1) * w + c];
    const i = rack.findIndex((b) => b && b.c === colour);
    rem[c]--;
    if (!--rack[i].left) rack[i] = null;
  }
}

test('confluence: any winding order reaches the same settled state while bobbins have room', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const g = synth(30, 24, 5, seed), rnd = mulberry32(seed);
    const colours = [0, 1, 2, 3, 4].filter(() => rnd() < 0.6);
    const rack = colours.map((c, i) => ({ id: i, c, left: 1e6, age: i }));
    const rem = new Array(30).fill(24);
    E.wind(g.cells, 30, rem, rack.map((b) => ({ ...b })));
    for (let k = 0; k < 5; k++) {
      const other = new Array(30).fill(24);
      windAnyOrder(g.cells, 30, other, rack.map((b) => ({ ...b })), rnd);
      assert.deepEqual(other, rem);
    }
  }
});

test('the fixed order does not depend on where bobbins sit in the rack, and settling is complete', () => {
  for (let seed = 1; seed <= 40; seed++) {
    const g = synth(30, 24, 4, seed), rnd = mulberry32(seed + 100);
    const rack = [0, 1, 2, 3, 0].map((c, i) => ({ id: i, c, left: 5 + Math.floor(rnd() * 80), age: i }));
    const run = (list) => {
      const rem = new Array(30).fill(24), r = list.map((b) => ({ ...b }));
      const events = [];
      E.wind(g.cells, 30, rem, r, events);
      assert.equal(E.wind(g.cells, 30, rem, r), 0);
      return { rem, events: events.map((e) => [e.t, e.id, e.r, e.c]) };
    };
    assert.deepEqual(run(rack.slice().reverse()), run(rack));
  }
});

test('every level palette is easy to tell apart, and specks are absorbed', async () => {
  const P = await import('../game/picture.js');
  for (let seed = 1; seed <= 60; seed++) {
    for (const n of [7, 8, 9, 10, 11]) {
      const paints = P.pickPalette(n, seed);
      assert.equal(paints.length, n);
      for (const a of paints) for (const b of paints) if (a !== b) assert.ok(P.deltaE(a.hex, b.hex) >= 20);
    }
  }
  const cells = [0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0, 2, 2, 2, 2];
  P.absorbSpecks(cells, 4, 4);
  assert.deepEqual(cells.slice(0, 12), new Array(12).fill(0));
  assert.deepEqual(cells.slice(12), [2, 2, 2, 2]);
});
