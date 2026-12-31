// Shared by the level tests, which are split so they run side by side.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeLevel, config, replay, winRate, startMoves, MAX_ROWS, CAP } from '../game/levels.js';
import { neighbour, createState, play, status } from '../game/engine.js';
import { synth } from './synth.mjs';

export function check(lv, grid) {
  const c = config(lv.level);
  assert.equal(replay(lv), 'won', 'stored solution');
  assert.ok(winRate(lv, 4242, 400) >= 0.12, 'never below the floor');
  assert.ok(startMoves(lv) >= (c.aim <= 0.27 ? 2 : 3), `only ${startMoves(lv)} useful first moves`);
  assert.equal(lv.cols, c.cols);
  assert.ok(lv.rows >= c.rows && lv.rows <= MAX_ROWS);
  assert.equal(lv.cells.length, lv.cols * lv.rows);
  const bobs = lv.cells.flatMap((x) => (!x ? [] : x.k === 'x' ? x.q : [x]));
  const sum = [], count = [];
  for (const b of bobs) { sum[b.c] = (sum[b.c] || 0) + b.n; assert.ok(b.n > 0 && b.n <= CAP.hi, `capacity ${b.n}`); }
  for (const c of grid.cells) count[c] = (count[c] || 0) + 1;
  assert.deepEqual(sum, count, 'capacities add up to the stitches of each colour');
  // two bobbins from fewer than 130 stitches cannot both reach 65
  for (const b of bobs) if (count[b.c] >= 2 * CAP.lo) assert.ok(b.n >= CAP.lo, `small bobbin ${b.n} of ${count[b.c]}`);
  const want = { frozen: bobs.some((b) => b.f), boxes: lv.cells.some((x) => x?.k === 'x'), wrapped: bobs.some((b) => b.w), tied: bobs.some((b) => b.t >= 0) };
  for (const k of Object.keys(want)) assert.equal(want[k], c[k] > 0, `level ${lv.level}: ${k}`);
  lv.cells.forEach((x, i) => {
    if (!x) return;
    if (x.k === 'x') {
      const to = neighbour(lv.cols, lv.rows, i, x.d);
      assert.ok(to >= 0 && lv.cells[to]?.k !== 'x' && x.q.length, 'box faces a cell');
      return;
    }
    if (x.t >= 0) {
      assert.equal(lv.cells[x.t].t, i);
      assert.ok([0, 1, 2, 3].some((d) => neighbour(lv.cols, lv.rows, i, d) === x.t), 'tied to a neighbour');
    }
    if (x.f) assert.ok(x.f < bobs.length, 'frozen can thaw');
  });
  const s = createState(lv);
  for (const m of lv.solution) assert.ok(play(s, m), 'no deadlock on the way');
  assert.equal(lv.solution.filter((m) => typeof m === 'string').length, c.turnLevel ? 1 : 0, 'turn levels, and only they, store a turn');
  assert.equal(status(s), 'won');
}

export function curve(levels, seeds) {
  for (const L of levels) {
    test(`level ${L}: ${seeds.length} synthetic pictures are won by their stored solution`, () => {
      const c = config(L);
      for (const seed of seeds) {
        const grid = synth(c.w, c.h, c.colours, seed * 13 + L);
        check(makeLevel({ grid, level: L, seed }), grid);
      }
    });
  }
}

export function fixture(name) {
  test(`real picture ${name}`, () => {
    const f = JSON.parse(fs.readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
    const grid = { w: f.w, h: f.h, cells: [...f.cells].map((ch) => parseInt(ch, 36)) };
    check(makeLevel({ grid, palette: f.palette, level: f.level, seed: f.seed }), grid);
  });
}
