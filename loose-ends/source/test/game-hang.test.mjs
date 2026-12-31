import test from 'node:test';
import assert from 'node:assert/strict';
import { homeRow, lifted, runsOf } from '../game/view.js';
import { fresh, load } from '../game/store.js';
import { rotate } from '../game/engine.js';
import { mulberry32 } from '../js/patterns.js';

test('columns fall unless hanging was chosen, and only true counts', () => {
  const kept = (hang) => load({ getItem: (k) => (k === 'looseends.v2' ? JSON.stringify({ ...fresh(), hang }) : null), setItem() {}, removeItem() {} }).hang;
  assert.equal(fresh().hang, false);
  assert.equal(load({ getItem: () => null, setItem() {}, removeItem() {} }).hang, false);
  assert.equal(kept(true), true);
  for (const odd of ['true', 1, {}, null, false]) assert.equal(kept(odd), false);
});

test('a fallen column rests on the bottom, a hanging one is held by its top', () => {
  assert.equal(homeRow(10, 4, false), 6);
  assert.equal(homeRow(10, 4, true), 0);
  assert.equal(homeRow(10, 10, true), 0);
  // too long for the tray (the scarf): both ways its lower end stays in view
  assert.equal(homeRow(10, 17, false), -7);
  assert.equal(homeRow(10, 17, true), -7);
});

test('after a turn every stitch ends where rotate() put it, against the bottom or the top', () => {
  const rnd = mulberry32(5);
  for (let round = 0; round < 40; round++) {
    const w = 4 + Math.floor(rnd() * 9), h = 4 + Math.floor(rnd() * 9);
    const grid = Array.from({ length: w * h }, () => Math.floor(rnd() * 5));
    const rem = Array.from({ length: w }, () => Math.floor(rnd() * (h + 1)));
    for (const dir of ['L', 'R']) {
      const t = rotate(grid, w, h, rem, dir);
      lifted(w, h, rem, dir).forEach((rows, x) => {
        assert.equal(rows.length, t.rem[x]);
        for (const hang of [false, true]) {
          let next = 0;
          for (const [first, n, from, to] of runsOf(rows, t.h, hang)) {
            assert.equal(first, next);
            next += n;
            assert.equal(to, homeRow(t.h, t.rem[x], hang) + first);
            for (let k = 0; k < n; k++) assert.equal(rows[first + k], from + k);
            // closing up is always upward
            if (hang) assert.ok(from >= to);
          }
          assert.equal(next, rows.length);
        }
      });
    }
  }
});
