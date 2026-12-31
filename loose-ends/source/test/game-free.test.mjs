// Which bobbins are free: the top row, anything beside an empty space, and whatever has been so before.
// Also: the box shows the colour coming next.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as E from '../game/engine.js';
import * as S from '../game/scarf.js';
import { cellArt, cellLabel } from '../game/view.js';
import { makeLevel, botPlays, config } from '../game/levels.js';
import { mulberry32 } from '../js/patterns.js';
import { synth } from './synth.mjs';

const bob = (id, c, n, more = {}) => ({ k: 'b', id, c, n, f: 0, w: false, t: -1, ...more });
const box = (d, ...q) => ({ k: 'x', d, q });
const level = (board, slots = 7) => ({ w: 3, h: 1, grid: [0, 0, 0], cols: board[0].length, rows: board.length, cells: board.flat(), slots });
const open = (s) => E.reachable(s);

/** A column down the middle, full bobbins either side. */
function column(middle) {
  let id = 100;
  return level(middle.map((x) => (Array.isArray(x) ? x : [bob(id++, 1, 1), x, bob(id++, 1, 1)])));
}

test('his board: a sealed hole, navy under it, is an opening at once', () => {
  const ice = (id) => bob(id, 1, 1, { f: 99 });
  const s = E.createState(column([null, box(2, bob(1, 1, 1), bob(2, 1, 1)), bob(3, 1, 1), [ice(20), null, ice(21)], bob(4, 2, 1)]));
  const navy = 13;
  assert.equal(s.cells[navy].id, 4);
  assert.equal(open(s)[navy], 1);
  assert.ok(E.take(s, navy));
  assert.equal(E.take(s, 9), null, 'the frozen ones beside the hole stay frozen');
});

/*
 *   0 a   1 .   2 b
 *   3 box 4 p   5 c      the box faces p
 *   6 d   7 q   8 e      q is under p
 */
const board = (q = {}, c = {}) => level([
  [bob(0, 1, 1), null, bob(1, 1, 1)],
  [box(1, bob(2, 1, 1), bob(3, 0, 1)), bob(4, 1, 1), bob(5, 1, 1, c)],
  [bob(6, 1, 1), bob(7, 1, 1, q), bob(8, 1, 1)],
]);

test('a box refilling the space leaves what touched it free', () => {
  const s = E.createState(board());
  assert.equal(open(s)[7], 0);
  assert.ok(E.take(s, 4).some((e) => e.t === 'push' && e.to === 4));
  assert.equal(s.cells[4].id, 2);
  assert.equal(open(s)[7], 1);
  assert.equal(open(s)[6], 0, 'only what touched the space');
  assert.ok(E.take(s, 7));
});

test('three deep under a box: each one taken frees the next', () => {
  const s = E.createState(column([null, box(2, bob(1, 0, 1), bob(2, 0, 1)), [bob(50, 1, 1), bob(3, 1, 1), null], bob(4, 1, 1), bob(5, 1, 1), bob(6, 1, 1)]));
  for (const [i, deeper] of [[7, 10], [10, 13], [13, 16]]) {
    assert.equal(open(s)[deeper], 0);
    assert.ok(E.take(s, i), `take ${i}`);
    assert.equal(open(s)[deeper], 1);
  }
});

test('a box that runs out is a space like any other', () => {
  const s = E.createState(level([[bob(0, 1, 1), null, bob(1, 1, 1)], [bob(2, 1, 1), bob(3, 1, 1), bob(4, 1, 1)], [bob(5, 1, 1), box(0, bob(6, 1, 1)), bob(7, 1, 1)], [bob(8, 1, 1), bob(9, 1, 1), bob(10, 1, 1)]]));
  assert.equal(open(s)[10], 0);
  assert.ok(E.take(s, 4).some((e) => e.t === 'boxgone' && e.cell === 7));
  assert.deepEqual([6, 8, 10].map((i) => open(s)[i]), [1, 1, 1]);
});

test('setting out a board frees nothing extra: a box filling a space leaves no mark', () => {
  const s = E.createState(level([[bob(0, 1, 1), null, bob(1, 1, 1)], [box(1, bob(2, 1, 1)), null, bob(3, 1, 1)], [bob(4, 1, 1), bob(5, 1, 1), bob(6, 1, 1)]]));
  assert.equal(s.cells[4].id, 2);
  assert.ok(s.cells.every((x) => !x?.o));
  assert.equal(open(s)[7], 0);
});

test('freed and frozen waits for its thaw; freed and wrapped shows itself', () => {
  const s = E.createState(board({ f: 2 }));
  E.take(s, 4);
  assert.equal(E.take(s, 7), null);
  assert.equal(E.take(s, 7, { any: true }), null);
  E.take(s, 0);
  assert.ok(E.take(s, 7));
  const w = E.createState(board({ w: true }));
  assert.ok(E.take(w, 4).some((e) => e.t === 'reveal' && e.cell === 7));
  assert.equal(w.cells[7].w, false);
});

test('a tied pair needs both halves free', () => {
  const one = E.createState(board({ t: 8 }));
  one.cells[8].t = 7;
  E.take(one, 4);
  assert.equal(E.take(one, 7), null, 'its partner has never been free');
  const both = E.createState(board({ t: 5 }, { t: 7 }));
  both.cells[5].t = 7;
  both.cells[7].t = 5;
  E.take(both, 4);
  assert.equal(E.take(both, 5).filter((e) => e.t === 'take').length, 2);
});

test('"take any" leaves a space that frees its neighbours', () => {
  const s = E.createState(column([null, bob(1, 1, 1), bob(2, 1, 1), bob(3, 1, 1), bob(4, 1, 1)]));
  assert.equal(open(s)[10], 0);
  assert.ok(E.take(s, 10, { any: true }));
  assert.deepEqual([7, 9, 11, 13].map((i) => open(s)[i]), [1, 1, 1, 1]);
});

test('undo, save and restart keep the marks exactly', () => {
  const lv = board();
  const s = E.createState(lv);
  E.take(s, 4);
  const back = E.restore(lv, JSON.parse(JSON.stringify(E.serialise(s))));
  assert.deepEqual(back.cells, s.cells);
  assert.ok(back.cells[7].o);
  assert.ok(E.undo(back));
  assert.ok(back.cells.every((x) => !x?.o));
  assert.equal(open(back)[7], 0);
  assert.ok(E.createState(lv).cells.every((x) => !x?.o));
  assert.ok(lv.cells.every((x) => !x?.o), 'the level itself is never written on');
});

/* ---------- on generated boards ---------- */

const levels = [3, 6, 8, 12, 16].flatMap((L) => [1, 2].map((seed) => {
  const c = config(L);
  return makeLevel({ grid: synth(c.w, c.h, c.colours, L * 13 + seed), level: L, seed });
}));
const chain = S.createChain(20261226);
while (chain.next < 9) chain.extend();

/** Every empty cell of a board as set out joins the first row through empty cells. */
function sealed({ cols, rows, cells }) {
  const seen = new Set();
  const stack = [...Array(cols).keys()].filter((i) => !cells[i]);
  stack.forEach((i) => seen.add(i));
  while (stack.length) {
    const i = stack.pop();
    for (let d = 0; d < 4; d++) {
      const j = E.neighbour(cols, rows, i, d);
      if (j >= 0 && !cells[j] && !seen.has(j)) { seen.add(j); stack.push(j); }
    }
  }
  return cells.filter((x, i) => !x && !seen.has(i)).length;
}

test('no hole starts walled in, in levels or in scarf sections, and no mark is generated', () => {
  for (const lv of levels) assert.equal(sealed(lv), 0, `level ${lv.level}`);
  for (const plan of chain.plans) assert.equal(sealed({ cols: S.COLS, rows: plan.rows, cells: plan.cells }), 0, `section ${plan.k}`);
  assert.ok(!JSON.stringify([levels, chain.plans, JSON.parse(fs.readFileSync(new URL('../game/level-1.json', import.meta.url)))]).includes('"o":'));
});

/** Random play, "take any" and undo thrown in, checking after every step. `rows` follows the scarf's. */
function wander(s, seed, steps) {
  const rnd = mulberry32(seed);
  let free = new Set();
  for (let n = 0; n < steps; n++) {
    const now = E.reachable(s), next = new Set();
    s.cells.forEach((x, i) => {
      if (!x || x.k !== 'b') return;
      const beside = [0, 1, 2, 3].some((d) => { const j = E.neighbour(s.cols, s.rows, i, d); return j >= 0 && !s.cells[j]; });
      if (beside) assert.ok(now[i], `beside a space but not free: step ${n}, cell ${i}`);
      if (now[i]) next.add(x.id);
      else assert.ok(!free.has(x.id), `bobbin ${x.id} was free and is blocked again, step ${n}`);
      // free, thawed and on its own: a tap takes it, given a slot
      if (beside && !x.f && x.t < 0 && s.rack.includes(null)) assert.ok(E.group(s, i), `step ${n}, cell ${i}`);
    });
    free = next;
    const moves = E.legalTakes(s);
    const any = s.helpers.any && rnd() < 0.1 ? E.legalTakes(s, { any: true }) : [];
    if (any.length) assert.ok(E.take(s, any[Math.floor(rnd() * any.length)], { any: true }));
    else if (moves.length) assert.ok(E.take(s, moves[Math.floor(rnd() * moves.length)]));
    else if (s.helpers.undo && s.history.length) { E.undo(s); free = new Set(); }
    else return;
    s.helpers.any = Math.max(s.helpers.any, rnd() < 0.2 ? 1 : 0);
  }
}

test('random play on levels: beside a space is free, and free stays free', () => {
  for (const lv of levels) for (let g = 0; g < 12; g++) wander(E.createState(lv), g * 31 + lv.level, 90);
});

test('random play on the scarf, rows rising: the same', () => {
  for (let g = 0; g < 12; g++) wander(S.createScarf(20261226, chain), g + 5, 120);
});

test('the bots and take() agree on what is free at every step', () => {
  let steps = 0;
  for (const lv of levels) {
    for (let g = 0; g < 8; g++) {
      const mirror = E.createState(lv);
      let pending = null;
      botPlays(lv, mulberry32(g + lv.level * 7), {
        watch: (s, move) => {
          if (pending !== null) assert.ok(E.play(mirror, pending, { quiet: true, record: false }), `level ${lv.level}: take() refused ${pending}`);
          assert.deepEqual(mirror.cells, s.cells);
          assert.deepEqual([...E.reachable(mirror)], [...E.reachable(s)]);
          pending = move;
          steps++;
        },
      });
    }
  }
  assert.ok(steps > 2000, `${steps}`);
});

test('boards from the old generator are still won by their stored solutions', () => {
  const old = JSON.parse(fs.readFileSync(new URL('./fixtures/old-boards.json', import.meta.url)));
  for (const f of old.levels) {
    const s = E.createState({ ...f, grid: [...f.grid].map((c) => parseInt(c, 36)) });
    for (const m of f.solution) assert.ok(E.play(s, m, { quiet: true, record: false }), `level ${f.level}`);
    assert.equal(E.status(s), 'won', `level ${f.level}`);
  }
  // and the sections of a scarf laid out by it, joined, through the real board
  const kept = S.createChain(old.scarf.seed, old.scarf.chain);
  const s = S.createScarf(old.scarf.seed, kept);
  for (let k = 0; k < 8; k++) {
    const plan = kept.plans.find((p) => p.k === k);
    for (const move of plan.solution) assert.ok(E.take(s, S.where(s, plan, move), { quiet: true, record: false }), `section ${k}`);
  }
});

/* ---------- the box ---------- */

test('a box is painted, and named, for the bobbin it will push next', () => {
  const palette = [{ name: 'Blue', hex: '#2366D6' }, { name: 'White', hex: '#F7F5EE' }, { name: 'Black', hex: '#151515' }];
  const x = box(3, bob(1, 0, 1), bob(2, 1, 1), bob(3, 2, 1));
  const s = E.createState(level([[bob(0, 0, 1), x], [null, null]]));
  const art = () => cellArt(s.cells[1], false, palette, false);
  assert.equal(cellLabel(s.cells[1], false, palette, 0), 'Box, 3 left, next is blue, pushes left');
  assert.ok(art().includes('#2366D6'));
  s.cells[0] = null;
  E.tidy(s, [], true);
  assert.equal(cellLabel(s.cells[1], false, palette, 1), 'Box, 2 left, next is white, pushes left');
  assert.ok(art().includes('#F7F5EE') && !art().includes('#2366D6'));
  assert.ok(cellArt(s.cells[1], false, palette, true).includes('<path d="M2 3.5h6'), 'the mark of that paint');
  const hidden = box(1, bob(4, 0, 1, { w: true }));
  assert.equal(cellLabel(hidden, false, palette, 0), 'Box, 1 left, next is hidden, pushes right');
  assert.ok(!cellArt(hidden, false, palette, true).includes('#2366D6'));
  assert.ok(cellArt(hidden, false, palette, false).includes('>?</text>'));
});

test('something to lose: a bobbin taken or the picture turned', () => {
  const lv = { ...board(), turns: 1 };
  const s = E.createState(lv);
  assert.ok(!E.started(s, lv));
  E.turn(s, 'L');
  assert.ok(E.started(s, lv));
  const t = E.createState(lv);
  E.take(t, 4);
  assert.ok(E.started(t, lv));
  E.undo(t);
  assert.ok(!E.started(t, lv));
  assert.ok(!E.started(S.createScarf(20261226), { scarf: true, level: 30 }));
});
