// The scarf's fairness, proved on the joined thing. Slow (every seed knits 14 sections), so the
// seeds are shared between several test files, which node runs side by side.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../game/engine.js';
import * as S from '../game/scarf.js';

export const DAY = 20261226;
export const tap = (s, i, more = {}) => E.take(s, i, { quiet: true, ...more });

/** Play the stored taps of section after section, as one game. */
export function follow(s, from, to, each = () => {}) {
  const { chain } = s.ext;
  for (let k = from; k < to; k++) {
    while (chain.next < k + 3) chain.extend();
    const plan = chain.plans.find((p) => p.k === k);
    for (const move of plan.solution) {
      assert.ok(tap(s, S.where(s, plan, move), { record: false }), `seed ${chain.seed}: blocked in section ${k}`);
    }
    chain.prune(s.done);
    each(k);
  }
}

export function prove(from, count) {
  test(`the joined scarf plays through 12 sections: seeds ${DAY + from} to ${DAY + from + count - 1}`, () => {
    for (let seed = DAY + from; seed < DAY + from + count; seed++) {
      const s = S.createScarf(seed);
      let waiting = 0, rows = 0;
      follow(s, 0, 12, () => {
        waiting = Math.max(waiting, s.rack.filter(Boolean).length);
        rows = Math.max(rows, S.standing(s.t, s.wound));
      });
      assert.ok(s.done >= 12, `seed ${seed}: only ${s.done} sections finished`);
      assert.ok(S.metres(s.wound) > 5, `seed ${seed}: ${S.metres(s.wound)} m`);
      assert.ok(waiting <= 4, `seed ${seed}: ${waiting} left waiting between sections`);
      assert.ok(rows <= 100, `seed ${seed}: a column left ${rows} rows behind`);
    }
  });
}
