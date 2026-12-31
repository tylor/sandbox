// The scarf: the same for everyone, as dense as a level, and flat over a long run. The joined proof is
// in the game-scarf-proof files.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as E from '../game/engine.js';
import * as S from '../game/scarf.js';
import { measure } from '../game/picture.js';
import * as V from '../game/sim.js';
import { mulberry32 } from '../js/patterns.js';

import { DAY, tap, follow } from './scarf-proof.mjs';
const state = (s) => JSON.stringify(S.serialiseScarf(s).state);

test('a section is an ordinary level: its bobbins hold exactly its stitches', () => {
  const chain = S.createChain(DAY);
  for (let k = 0; k < 6; k++) {
    chain.extend();
    const plan = chain.plans[k], want = new Array(32).fill(0), have = new Array(32).fill(0);
    for (const c of chain.yarn.section(k)) want[c]++;
    for (const x of plan.cells) for (const b of x ? (x.k === 'x' ? x.q : [x]) : []) have[b.c] += b.n;
    assert.deepEqual(have, want);
    assert.ok(plan.rows <= S.SHOWN - 1);
  }
});

test('landing depends only on stitches wound, and the tallest column goes first', () => {
  assert.equal(S.landed(0), S.START);
  assert.equal(S.landed(S.BAND * S.W - 1), S.START);
  assert.equal(S.landed(S.BAND * S.W), S.START + S.BAND);
  const yarn = S.makeYarn(DAY), t = new Array(S.W).fill(1);
  t[9] = 0;
  const colour = yarn.at(0, 9), events = [];
  S.windScarf(yarn, t, 0, [{ id: 1, c: colour, left: 1, age: 0 }], events);
  assert.deepEqual([events[0].c, events[0].r], [9, 0], 'the least taken column is the tallest');
});

test('same date, same scarf: made ahead or on the spot, and across a reload', () => {
  const early = S.createChain(DAY);
  while (early.next < 10) early.extend();
  const lazy = S.createScarf(DAY);
  const a = S.createScarf(DAY, early);
  follow(a, 0, 6);
  // the other: a reload in the middle of every section, and nothing made before it is needed
  let b = lazy;
  for (let k = 0; k < 6; k++) {
    while (b.ext.chain.next < k + 1) b.ext.chain.extend();
    const plan = b.ext.chain.plans.find((p) => p.k === k);
    for (let i = 0; i < plan.solution.length; i++) {
      if (i === 17) b = S.restoreScarf(JSON.parse(JSON.stringify(S.serialiseScarf(b))));
      assert.ok(tap(b, S.where(b, plan, plan.solution[i])));
    }
  }
  assert.deepEqual([b.wound, b.t, b.rack, b.row, b.done], [a.wound, a.t, a.rack, a.row, a.done]);
  assert.deepEqual(b.cells, a.cells);
});

test('undo puts the yarn, the board and the rows back; a finished section pays only once', () => {
  const s = S.createScarf(DAY), rnd = mulberry32(1);
  s.ext.chain.extend();
  for (let n = 0; n < 30; n++) {
    const before = { t: s.t.slice(), wound: s.wound, row: s.row, cells: JSON.stringify(s.cells), rack: JSON.stringify(s.rack) };
    const i = S.botChoice(s, rnd);
    if (i < 0) break;
    tap(s, i);
    const after = state(s);
    s.helpers.undo = 1;
    assert.ok(E.undo(s));
    assert.deepEqual({ t: s.t, wound: s.wound, row: s.row, cells: JSON.stringify(s.cells), rack: JSON.stringify(s.rack) }, before);
    s.helpers.undo = 1;
    tap(s, i);
    assert.equal(JSON.parse(state(s)).wound, JSON.parse(after).wound);
  }
  const t = S.createScarf(DAY);
  t.helpers.undo = 1;
  follow(t, 0, 1);
  assert.equal(t.done, 1);
  assert.equal(t.helpers.undo, 2);
  assert.equal(t.rewarded, 1);
});

test('however fast it is tapped, what is watched ends where the engine is', () => {
  let forced = 0;
  for (let seed = DAY; seed < DAY + 6; seed++) {
    const s = S.createScarf(seed), sim = V.createScarfSim(s.ext.yarn), rnd = mulberry32(seed);
    V.snap(sim, s);
    const { chain } = s.ext;
    for (let k = 0; k < 4; k++) {
      while (chain.next < k + 3) chain.extend();
      const plan = chain.plans.find((p) => p.k === k);
      for (const move of plan.solution) {
        const events = [];
        const i = S.where(s, plan, move);
        const x = s.cells[i], taken = [x.k === 'x' ? x.q[0] : x];
        if (x.k !== 'x' && x.t >= 0) taken.push(s.cells[x.t]);
        const age = s.taken;
        assert.ok(E.take(s, i, { record: false, events }));
        for (const b of taken.slice(0, s.taken - age)) V.arrive(sim, b, rnd() * 0.3);
        V.aim(sim, s);
        // from a tap on top of a tap to a long look
        for (let f = Math.floor(rnd() * rnd() * 200); f > 0; f--) {
          V.step(sim, 1 / 60);
          for (const b of [...sim.bobbins]) if (!b.left) V.release(sim, b.id);
          if (sim.L > S.landed(sim.wound)) forced++;
        }
      }
    }
    for (let f = 0; f < 20000 && V.winding(sim); f++) V.step(sim, 1 / 60);
    assert.deepEqual([sim.wound, sim.t], [s.wound, s.t], `seed ${seed}`);
    assert.equal(sim.L, S.landed(s.wound));
  }
});

test('a long run stays flat: 30 sections, the save and the things kept do not grow', () => {
  const s = S.createScarf(DAY);
  const sizes = [];
  follow(s, 0, 30);
  sizes.push(JSON.stringify(S.serialiseScarf(s)).length);
  assert.ok(S.metres(s.wound) > 13);
  assert.ok(sizes[0] < 20000, `${sizes[0]} bytes`);
  assert.ok(s.ext.chain.plans.length <= 5);
  assert.ok(s.ext.yarn.kept.size <= 6);
  assert.ok(s.history.length <= 3);
});

test('each section is as rich as a level: 10 to 16 zones, few stripes, no flat paint', () => {
  const mean = new Array(10).fill(0);
  for (let seed = DAY; seed < DAY + 20; seed++) {
    for (let k = 0; k < 10; k++) {
      const d = S.design(seed, k), m = measure(d.cells, S.W, S.ROWS), at = `seed ${seed} section ${k}`;
      mean[k] += m.edges / 20;
      assert.ok(d.zones.length >= 10 && d.zones.length <= 16, `${at}: ${d.zones.length} zones`);
      assert.ok(d.zones.filter((z) => z.motif.startsWith('bars')).length <= d.zones.length / 4, `${at}: too many stripes`);
      assert.ok(m.edges >= 0.25, `${at}: density ${m.edges}`);
      assert.ok(m.plain <= 0.03, `${at}: plain ${m.plain}`);
      assert.ok(new Set(d.zones.map((z) => z.motif)).size >= 6, `${at}: too few motifs`);
    }
  }
  assert.ok(mean[0] >= 0.25 && mean[5] >= 0.32 && mean[5] > mean[0], mean.map((v) => v.toFixed(3)).join(' '));
});
