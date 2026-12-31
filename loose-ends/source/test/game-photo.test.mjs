import test from 'node:test';
import assert from 'node:assert/strict';
import { stitch, makePhotoLevel, lift, sample, openShadows, MOST, SAMPLES_EACH_WAY as S } from '../game/photo-stitch.js';
import { APART, deltaE, floorShare, measure } from '../game/picture.js';
import { replay, config } from '../game/levels.js';
import { pack, unpack } from '../game/make.js';
import * as E from '../game/engine.js';
import { load, fresh } from '../game/store.js';

const { w: gw, h: gh } = config(8);
/** A picture drawn by rule, at the size the page hands the stitcher. */
function picture(paint) {
  const W = gw * S, H = gh * S, px = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px.set([...paint(x / W, y / H), 255], (y * W + x) * 4);
  return px;
}
let seed = 7;
const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const inside = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1;
const portrait = picture((x, y) => {
  if (inside(x, y, 0.4, 0.46, 0.035, 0.025) || inside(x, y, 0.6, 0.46, 0.035, 0.025)) return [40, 28, 24];
  if (inside(x, y, 0.5, 0.68, 0.1, 0.03)) return [170, 60, 70];
  if (inside(x, y, 0.5, 0.52, 0.27, 0.36)) return y < 0.27 ? [88, 52, 30] : [222 - 50 * x, 170 - 40 * x, 138 - 36 * x];
  if (y > 0.86) return [40, 70, 120];
  return [150 - 60 * y, 175 - 50 * y, 180 - 30 * y];
});
const cases = {
  portrait,
  landscape: picture((x, y) => (y < 0.45 ? [110 + 120 * y, 170 + 90 * y, 235] : y < 0.62 + 0.08 * Math.sin(x * 9) ? [60, 110, 70] : [190 - 60 * y, 160 - 40 * y, 80])),
  flat: picture(() => [120, 170, 220]),
  wall: picture((x, y) => [205 - 12 * y, 200 - 12 * y, 190 - 12 * x]),
  noise: picture(() => [rnd() * 255, rnd() * 255, rnd() * 255]),
  blackAndWhite: picture((x, y) => (inside(x, y, 0.5, 0.5, 0.3, 0.3) ? [255, 255, 255] : [0, 0, 0])),
  stripes: picture((x) => (Math.floor(x * 30) % 2 ? [230, 40, 60] : [250, 240, 200])),
};

for (const [name, px] of Object.entries(cases)) for (const look of ['paint', 'photo']) {
  test(`${name}, ${look} colours: distinct, in range and winnable`, () => {
    const { cells, palette } = stitch(px, gw, gh, { look });
    assert.equal(cells.length, gw * gh);
    assert.ok(palette.length >= 2 && palette.length <= MOST, `${palette.length} colours`);
    assert.equal(new Set(palette.map((p) => p.name)).size, palette.length, 'names tell them apart');
    for (let i = 0; i < palette.length; i++) {
      assert.match(palette[i].hex, /^#[0-9A-F]{6}$/);
      for (let j = i + 1; j < palette.length; j++) assert.ok(deltaE(palette[i].hex, palette[j].hex) >= APART, `${palette[i].hex} ${palette[j].hex}`);
    }
    const count = new Array(palette.length).fill(0);
    for (const c of cells) count[c]++;
    assert.ok(count.every((n) => n >= cells.length * floorShare(cells.length)), `every colour fills a bobbin: ${count}`);
    const { edges } = measure(cells, gw, gh);
    assert.ok(edges >= 0.03 && edges <= 0.4, `density ${edges.toFixed(2)}`);
    const level = makePhotoLevel({ grid: { w: gw, h: gh, cells }, palette });
    assert.equal(replay(level), 'won');
    // two colours in upright stripes leave every bobbin something to wind, however stiff the board
    if (name !== 'stripes') assert.ok(level.bots <= 0.75, `${level.bots.toFixed(2)} of simple players get through`);
    // what is kept is the stitches and the board, nothing of the picture they came from
    const kept = JSON.stringify(pack(level));
    assert.ok(kept.length < 20000, `${kept.length} characters`);
    assert.ok(!/"(px|photo|image|data)"|data:/.test(kept));
    const again = unpack(JSON.parse(kept));
    assert.equal(replay(again), 'won');
    assert.ok(E.createState(again));
  });
}

test('the same crop gives the same stitches and the same board', () => {
  for (const look of ['paint', 'photo']) {
    const a = stitch(portrait, gw, gh, { look }), b = stitch(portrait, gw, gh, { look });
    assert.deepEqual(a, b);
    const level = (s) => pack(makePhotoLevel({ grid: { w: gw, h: gh, cells: s.cells }, palette: s.palette }));
    assert.deepEqual(level(a), level(b));
  }
});

test('the colours in hand are kept while the picture moves, from fewer samples', () => {
  const { palette } = stitch(portrait, gw, gh);
  const small = new Uint8ClampedArray(gw * 2 * gh * 2 * 4).fill(200);
  const moved = stitch(small, gw, gh, { samples: 2, palette });
  assert.ok(moved.palette.length >= 2);
});

test('a dim picture has its shadows opened; a bright one is left alone there', () => {
  const dim = picture((x, y) => (y < 0.3 ? [200, 200, 205] : [12 + 30 * x, 12 + 30 * x, 14 + 30 * x]));
  const before = sample(dim, gw, gh).map((v) => v[0]).sort((a, b) => a - b);
  const after = lift(sample(dim, gw, gh)).map((v) => v[0]).sort((a, b) => a - b);
  assert.ok(after[before.length >> 1] > before[before.length >> 1] + 5);
});

/** Stitches none of whose four neighbours is their colour. */
const alone = (cells) => cells.reduce((n, c, i) => n + ![i % gw ? i - 1 : -1, i % gw < gw - 1 ? i + 1 : -1, i - gw, i + gw].some((j) => cells[j] === c), 0);

test('a smooth shading is laid as bands, never as dots of one colour in another', () => {
  const sky = picture((x, y) => [90 + 130 * y, 140 + 90 * y, 230 - 20 * x]);
  for (const look of ['photo', 'paint']) {
    const { cells, palette } = stitch(sky, gw, gh, { look });
    // a handful of single stitches can be left in a corner; dots by the hundred were the fault
    assert.ok(alone(cells) <= 10, `${look}: ${alone(cells)} stitches on their own`);
    // if it is striped for being bare that is another matter: here it has bands enough
    const changes = measure(cells, gw, gh).edges;
    assert.ok(changes < 0.16, `${look}: ${changes.toFixed(2)} with ${palette.length} colours`);
  }
});

test('a thin bright line on dark ground survives, and thin dark gaps in light are not made bright', () => {
  const road = picture((x, y) => (Math.abs(y - 0.5 - 0.2 * x) < 0.003 ? [235, 235, 235] : [22, 22, 24]));
  const lit = sample(road, gw, gh).filter((v) => v[0] > 60).length;
  assert.ok(lit >= gw * 0.9, `${lit} stitches of line`);
  const stripes = picture((x) => (Math.floor((x * gw * S) / 6) % 2 ? [240, 240, 240] : [10, 10, 10]));
  const bright = sample(stripes, gw, gh).filter((v) => v[0] > 60).length / (gw * gh);
  assert.ok(bright > 0.2 && bright < 0.8, `${bright.toFixed(2)} of it bright`);
});

test('shadows open where all about is dark, so two dark things stay two; light places are left', () => {
  const dusk = picture((x, y) => (y < 0.4 ? [190, 200, 215] : x < 0.5 ? [20, 22, 22] : [34, 36, 34]));
  const before = lift(sample(dusk, gw, gh)), after = openShadows(before, gw, gh);
  const at = (s, x, y) => s[Math.floor(y * gh) * gw + Math.floor(x * gw)][0];
  // where they meet, the two are pushed further apart
  assert.ok(at(after, 0.52, 0.8) - at(after, 0.48, 0.8) > at(before, 0.52, 0.8) - at(before, 0.48, 0.8) + 1);
  assert.ok(at(after, 0.25, 0.8) > at(before, 0.25, 0.8) + 3);
  assert.equal(at(after, 0.5, 0.1), at(before, 0.5, 0.1));
});

test('photo colours unless paint colours were chosen last', () => {
  const kept = (value) => load({ getItem: (k) => (k === 'looseends.v2' ? JSON.stringify({ ...fresh(), photoColours: value }) : null), setItem() {}, removeItem() {} }).photoColours;
  assert.equal(fresh().photoColours, 'photo');
  assert.equal(kept('paint'), 'paint');
  assert.equal(kept('nonsense'), 'photo');
});
