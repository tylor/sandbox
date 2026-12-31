import test from 'node:test';
import assert from 'node:assert/strict';
import { meet, laid, turnAt, SQUASH } from '../game/spool.js';

const u = 40;
// the top disc, as drawn: its face, and the slim edge under it
const TOP = -0.37, R = 0.45, RIM = 0.05;
const underDisc = ([x, y]) => [TOP, TOP + RIM].some((c) => (x / (R * u)) ** 2 + ((y - c * u) / (R * SQUASH * u)) ** 2 < 1);

test('the thread meets the yarn below the top disc and glides there, stitch by stitch and side to side', () => {
  for (let n = 60; n <= 95; n++) for (let side = -1; side <= 1.001; side += 0.05) {
    let was = null;
    for (let done = 0; done <= n; done++) {
      const at = meet(0, 0, u, done, n, side);
      assert.ok(!underDisc(at), `under the disc: ${done}/${n} side ${side.toFixed(2)} at ${at}`);
      if (was) assert.ok(Math.hypot(at[0] - was[0], at[1] - was[1]) < 2.5, `jumps at ${done}/${n}: ${was} to ${at}`);
      was = at;
      const along = meet(0, 0, u, done, n, side + 0.05);
      assert.ok(Math.hypot(at[0] - along[0], at[1] - along[1]) < 5.5, `jumps across at ${done}/${n} side ${side.toFixed(2)}`);
    }
  }
});

test('every stitch moves the wind on, to a full spool', () => {
  for (let n = 60; n <= 95; n++) {
    let was = -1;
    for (let done = 0; done <= n; done++) {
      const { whole, part } = laid(done, n);
      assert.ok(whole + part > was);
      was = whole + part;
    }
    assert.deepEqual(laid(n, n), { whole: 14, part: 0 });
  }
});

test('each layer is clearly fatter than the last and all stay inside the discs', () => {
  const radii = [...new Set(Array.from({ length: 14 }, (_, k) => turnAt(k).r))];
  assert.equal(radii.length, 3);
  for (let i = 1; i < radii.length; i++) assert.ok((radii[i] - radii[i - 1]) * u >= 2.5);
  assert.ok(radii.at(-1) + 0.065 < R);
});
