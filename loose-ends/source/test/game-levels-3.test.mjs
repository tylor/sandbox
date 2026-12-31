import test from 'node:test';
import assert from 'node:assert/strict';
import { curve, fixture } from './game-levels.mjs';
import { config, makeLevel, botPlays, botTurn } from '../game/levels.js';
import * as E from '../game/engine.js';
import { mulberry32 } from '../js/patterns.js';
import { synth } from './synth.mjs';
curve([19, 20, 23, 31, 50, 120], [1, 2, 3]);
fixture('level-20');

test('every obstacle arrives in the first four levels, and boards and grids grow', () => {
  const has = (L) => ['frozen', 'boxes', 'wrapped', 'tied'].filter((k) => config(L)[k] > 0).length;
  assert.deepEqual([1, 2, 3, 4].map(has), [1, 2, 3, 4]);
  assert.deepEqual([config(1).cols, config(1).rows, config(8).cols, config(8).rows], [8, 7, 10, 8]);
  assert.deepEqual([config(1).w, config(1).h], [72, 68]);
  assert.deepEqual([config(12).w, config(12).h], [92, 88]);
  assert.ok(config(8).frozen >= 18 && config(8).boxes >= 5 && config(8).wrapped >= 9 && config(8).tied >= 2);
  assert.equal(new Set([13, 14, 15].map((L) => config(L).density)).size, 3, 'bold, mixed and fine');
  assert.equal(config(30, { today: true }).aim, config(8).aim, 'today plays like level 8');
});

test('the same seed makes the same level', () => {
  const make = () => makeLevel({ grid: synth(52, 48, 7, 9), level: 9, seed: 5 });
  assert.deepEqual(make(), make());
});

test('the curve asks for steadily harder ordinary levels, with a floor, and breathers', () => {
  assert.deepEqual([1, 2, 3].map((L) => config(L).aim), [0.65, 0.5, 0.4]);
  let last = 1;
  for (let L = 1; L <= 80; L++) {
    const c = config(L);
    assert.ok(c.floor >= 0.12);
    if (c.breather) { assert.equal(c.aim, 0.5); continue; }
    assert.ok(c.aim <= last);
    if (L >= 10) assert.equal(c.aim, 0.22);
    last = c.aim;
  }
});

/** The same player as botPlays, written against take() and turn(), to show the quick one follows the rules. */
function slowBot(level, rnd) {
  const s = E.createState(level), { cols } = level;
  let turned = false;
  while (!E.isWon(s)) {
    const moves = E.legalTakes(s);
    if (!moves.length) {
      const dir = s.turns && botTurn(s);
      if (!dir) return 0;
      E.turn(s, dir);
      turned = true;
      continue;
    }
    const { w, grid } = s;
    const loose = new Array(32).fill(0), waiting = new Array(32).fill(0);
    for (let c = 0; c < w; c++) {
      let r = s.rem[c] - 1;
      if (r < 0) continue;
      const colour = grid[r * w + c];
      do { loose[colour]++; r--; } while (r >= 0 && grid[r * w + c] === colour);
    }
    for (const b of s.rack) if (b) waiting[b.c] += b.left;
    let best, top = -Infinity;
    for (const i of moves) {
      const x = s.cells[i], avail = x.w ? 0 : Math.max(0, loose[x.c] - waiting[x.c]);
      const score = Math.min(1, avail / x.n) * 3 + (avail ? 1 : 0) + rnd() * 2.2 + (i >= cols ? 0.2 : 0);
      if (score > top) { top = score; best = i; }
    }
    assert.ok(E.take(s, best));
  }
  return turned ? 2 : 1;
}

test('the quick bot plays exactly as the engine would', () => {
  const results = [];
  for (const L of [6, 14, 21]) {
    const c = config(L);
    const lv = makeLevel({ grid: synth(c.w, c.h, c.colours, L), level: L, seed: L });
    for (let k = 0; k < 15; k++) {
      const a = botPlays(lv, mulberry32(k)), b = slowBot(lv, mulberry32(k));
      assert.equal(a, b);
      results.push(a);
    }
  }
  assert.ok(results.includes(0) && results.includes(1) && results.includes(2), 'lost, won, and saved by the turn');
});
