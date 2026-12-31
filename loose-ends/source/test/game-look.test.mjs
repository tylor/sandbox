import test from 'node:test';
import assert from 'node:assert/strict';
import { TINTS, NIGHT, NIGHT_RIM, NIGHT_DARK, contrast, surfaces, vars, isNight } from '../game/theme.js';
import { deltaE, POOL } from '../game/picture.js';
import { PAINTS } from '../js/patterns.js';
import * as Store from '../game/store.js';

const names = Object.keys(TINTS);
// the yarns the game draws from
const hexes = POOL.map((id) => PAINTS.find((p) => p.id === id).hex);
const light = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return 0.3 * r + 0.59 * g + 0.11 * b; };

test('every tint has a night', () => assert.deepEqual(Object.keys(NIGHT).sort(), [...names].sort()));

test('text reads at 4.5 to 1 and edges at 3 to 1, every theme, day and night', () => {
  for (const night of [false, true]) for (const name of names) {
    const s = surfaces(name, night), where = `${name} ${night ? 'night' : 'day'}`;
    for (const bg of [s.ground, s.face, s.faceLow, s.card]) {
      assert.ok(contrast(s.ink, bg) >= 4.5, `${where}: ink on ${bg} ${contrast(s.ink, bg).toFixed(2)}`);
      assert.ok(contrast(s.edge, bg) >= 3, `${where}: edge on ${bg} ${contrast(s.edge, bg).toFixed(2)}`);
    }
    // filled buttons, badges, the current mode: lettering on ink
    assert.ok(contrast(s.onInk, s.ink) >= 4.5, `${where}: on ink`);
    if (night) assert.ok(contrast(s.ground, '#000000') > 1.05, `${where} is not flat black`);
  }
});

test('at night dark paints have a rim that reads on every surface they sit on', () => {
  const dark = hexes.filter((h) => light(h) < NIGHT_DARK);
  assert.ok(dark.length >= 2, 'navy and black among them');
  for (const name of names) {
    const s = surfaces(name, true);
    for (const bg of [s.well, s.face, s.faceLow, s.ground, s.deep]) assert.ok(contrast(NIGHT_RIM, bg) >= 3, `${name}: rim on ${bg} ${contrast(NIGHT_RIM, bg).toFixed(2)}`);
  }
});

test('no paint is lost in the tray, knitted or plain, day or night', () => {
  // the paints themselves do not change with the hour, so neither do the distances between them
  for (const night of [false, true]) for (const name of names) {
    const { deep } = surfaces(name, night);
    for (const hex of hexes) assert.ok(deltaE(hex, deep) >= 12, `${name} ${night ? 'night' : 'day'}: ${hex} on the tray ${deltaE(hex, deep).toFixed(1)}`);
  }
});

test('appearance and stitches are remembered, and nonsense is not', () => {
  const box = new Map();
  const disk = { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: (k) => box.delete(k) };
  const s = Store.load(disk);
  assert.deepEqual([s.look, s.plain], ['auto', false]);
  Store.save(disk, { ...s, look: 'dark', plain: true });
  assert.deepEqual([Store.load(disk).look, Store.load(disk).plain], ['dark', true]);
  Store.save(disk, { ...s, look: 'purple', plain: 'yes' });
  assert.deepEqual([Store.load(disk).look, Store.load(disk).plain], ['auto', false]);
});

test('following the device, or not', () => {
  assert.deepEqual([isNight('auto', true), isNight('auto', false), isNight('light', true), isNight('dark', false)], [true, false, false, true]);
  assert.equal(vars('sky', true)['--shade'], '0 0 0');
});
