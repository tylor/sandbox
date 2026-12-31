// Difficulty that follows you: what is noted, how it moves, and what it does to a level.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as H from '../game/heat.js';
import { config, makeLevel, winRate } from '../game/levels.js';
import { load, save, fresh } from '../game/store.js';
import { synth } from './synth.mjs';

const played = (more) => ({ ...H.record(7), taps: 60, tight: 6, ...more });

test('one finished level moves the heat by how it went', () => {
  assert.equal(H.change(played()), 1, 'comfortable');
  assert.equal(H.change(played({ tight: 40 })), 0.5, 'tight but clean');
  assert.equal(H.change(played({ helpers: 1 })), 0, 'with a helper');
  assert.equal(H.change(played({ troubles: 1, helpers: 2 })), -0.5, 'after a jam or restart');
  assert.equal(H.change(played({ troubles: 3 })), -1);
  assert.equal(H.change(played({ turned: 1 })), 1, 'the turn is a move, not a helper');
  assert.equal(H.change(played(), true), 0, 'a breather never raises it');
  assert.equal(H.change(played({ troubles: 3 }), true), -1, 'but can lower it');
});

test('a jam and the restart out of it are one trouble; an untouched restart is none', () => {
  const r = H.record(3);
  H.noteJam(r);
  H.noteRestart(r, { jammed: true });
  assert.equal(r.troubles, 1);
  H.noteRestart(r);
  assert.equal(r.troubles, 2);
  H.noteRestart(r, { touched: false });
  assert.deepEqual([r.troubles, r.restarts, r.jams], [2, 2, 1]);
  H.noteTap(r, 2);
  H.noteTap(r, 5);
  assert.deepEqual([r.taps, r.tight, r.least], [2, 1, 2]);
});

test('heat stays within three, steps are whole at first and then half', () => {
  assert.equal(H.after(3, played()), 3);
  assert.equal(H.after(-3, played({ troubles: 4 })), -3);
  assert.equal(H.after(0, played(), false, 0), 1);
  assert.equal(H.after(0, played(), false, H.SETTLED_AFTER), 0.5);
  assert.deepEqual([-3, -0.75, -0.5, 0, 0.74, 0.75, 3].map(H.word), ['gentler', 'gentler', 'steady', 'steady', 'steady', 'harder', 'harder']);
});

test('heat shifts the aim by .07 a step up and .10 down, within .12 to .80, and nothing else about the picture', () => {
  assert.ok(Math.abs(config(20).aim - config(20, { heat: 0 }).aim) === 0);
  assert.ok(config(12, { heat: 2 }).aim < config(12).aim && config(12, { heat: -2 }).aim > config(12).aim);
  assert.ok(Math.abs(config(8, { heat: -1 }).aim - config(8).aim - 0.1) < 1e-9);
  assert.ok(Math.abs(config(8).aim - config(8, { heat: 1 }).aim - 0.07) < 1e-9);
  assert.equal(config(1, { heat: -3 }).aim, 0.8);
  assert.equal(config(12, { heat: 3 }).aim, 0.12);
  for (const heat of [-3, 3]) {
    const a = config(12, { heat }), b = config(12);
    assert.deepEqual([a.w, a.h, a.colours, a.density, a.cols, a.rows], [b.w, b.h, b.colours, b.density, b.cols, b.rows]);
    assert.ok(a.floor <= a.aim);
  }
  assert.equal(config(8, { today: true, heat: 3 }).aim, config(8).aim, 'today is the same for everyone');
});

test('a level is settled by its number and the heat in halves, and warmer is harder', () => {
  const make = (heat) => makeLevel({ grid: synth(72, 68, 8, 4), level: 7, seed: 7, heat });
  assert.deepEqual(make(1.1), make(0.9));
  assert.equal(make(-3).heat, -3);
  const easy = winRate(make(-3), 5, 300), hard = winRate(make(3), 5, 300);
  assert.ok(easy > hard + 0.1, `easy ${easy}, hard ${hard}`);
});

test('heat is kept with the settings, and a new player starts at nought', () => {
  const disk = new Map();
  const storage = { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, v), removeItem: (k) => disk.delete(k) };
  assert.deepEqual([fresh().heat, fresh().rated, fresh().fixed], [0, 0, false]);
  const s = load(storage);
  Object.assign(s, { heat: -1.5, rated: 4, fixed: true, highest: 12 });
  save(storage, s);
  const back = load(storage);
  assert.deepEqual([back.heat, back.rated, back.fixed, back.highest], [-1.5, 4, true, 12]);
  disk.set('looseends.v2', JSON.stringify({ v: 2, gen: 4, level: 3, highest: 9 }));
  assert.deepEqual([load(storage).heat, load(storage).highest], [0, 9], 'from before there was heat');
});
