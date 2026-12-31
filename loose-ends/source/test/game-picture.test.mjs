// The pictures stay busy: numbers from real captured grids, so it cannot slip back unnoticed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { measure, DENSITY } from '../game/picture.js';
import { config } from '../game/levels.js';

const load = (n) => {
  const f = JSON.parse(fs.readFileSync(new URL(`./fixtures/picture-${n}.json`, import.meta.url)));
  return { ...f, cells: [...f.cells].map((ch) => parseInt(ch, 36)) };
};

test('the three densities are the ones asked for', () => {
  assert.deepEqual(['bold', 'mixed', 'fine'].map((d) => DENSITY[d].edges), [0.24, 0.29, 0.35]);
  assert.deepEqual(['bold', 'mixed', 'fine'].map((d) => DENSITY[d].plain), [0.05, 0.025, 0.01]);
});

test('measure() counts changes across and down, flat 7 by 7 windows, and the bottom row', () => {
  const flat = measure(new Array(100).fill(1), 10, 10);
  assert.deepEqual([flat.edges, flat.plain, flat.bottomColours, flat.bottomMost], [0, 1, 1, 1]);
  const stripes = measure(Array.from({ length: 100 }, (_, i) => Math.floor(i / 10) % 2), 10, 10);
  assert.deepEqual([stripes.across, stripes.down, stripes.plain], [0, 1, 0]);
  // one flat 8 by 7 patch holds two windows of one colour
  const patch = Array.from({ length: 100 }, (_, i) => (i % 10 < 8 && i < 70 ? 9 : (i + Math.floor(i / 10)) % 2));
  assert.equal(measure(patch, 10, 10).plain, 2 / 16);
});

for (let n = 1; n <= 24; n++) {
  test(`picture ${n}: as busy as its density asks, no border, a mixed bottom row`, () => {
    const p = load(n), tier = DENSITY[config(n).density], m = measure(p.cells, p.w, p.h);
    assert.deepEqual([p.w, p.h], [config(n).w, config(n).h]);
    assert.ok(Math.abs(m.edges - tier.edges) <= 0.03, `edges ${m.edges.toFixed(3)}, want ${tier.edges}`);
    assert.ok(m.plain <= tier.plain, `plain ${m.plain.toFixed(3)}`);
    assert.ok(m.down >= m.across - 0.015, 'changes going up matter most: no run of vertical stripes');
    assert.ok(m.bottomColours >= 3 && m.bottomMost <= 0.6, `bottom row ${m.bottomColours} colours, ${m.bottomMost.toFixed(2)}`);
    // no band of one colour round the edge
    for (const side of [p.cells.slice(0, p.w), p.cells.slice(-p.w), p.cells.filter((_, i) => i % p.w === 0), p.cells.filter((_, i) => i % p.w === p.w - 1)]) {
      assert.ok(new Set(side).size >= 3);
    }
  });
}
