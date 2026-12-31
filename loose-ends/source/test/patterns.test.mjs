import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../js/patterns.js';

const sizes = [[3840, 2160], [1320, 2868], [3440, 1440]];
const cases = [];
for (const [w, h] of sizes) for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) for (const zones of [8, 14, 22])
  cases.push({ w, h, seed, zones, mood: seed % 4 === 0 ? 'team' : 'everything', hero: P.HEX.hotpink, gutterColor: seed % 3 ? P.HEX.white : P.HEX.navy });
const built = cases.map((c) => {
  const rect = P.compose(c);
  return { c, zones: rect };
});
const label = (c) => `${c.w}x${c.h} seed ${c.seed} zones ${c.zones}`;
// neighbours of inset zones: edges a gutter apart for a real stretch, not just at a corner
function neighbours(zones, g) {
  const gap = (x, y, q) => Math.min(...q.map((b, i) => {
    const a = q[(i + 1) % q.length], dx = a[0] - b[0], dy = a[1] - b[1];
    const t = Math.max(0, Math.min(1, ((x - b[0]) * dx + (y - b[1]) * dy) / (dx * dx + dy * dy || 1)));
    return Math.hypot(x - b[0] - t * dx, y - b[1] - t * dy);
  }));
  const stretch = (p, q) => p.reduce((sum, [x, y], k) => {
    const [u, v] = p[(k + 1) % p.length], n = Math.ceil(Math.hypot(u - x, v - y) / (g / 4));
    let close = 0;
    for (let i = 0; i < n; i++) if (gap(x + ((u - x) * (i + 0.5)) / n, y + ((v - y) * (i + 0.5)) / n, q) < g * 1.02) close++;
    return sum + (close * Math.hypot(u - x, v - y)) / (n || 1);
  }, 0);
  const adj = zones.map(() => new Set());
  zones.forEach((a, i) => zones.forEach((b, j) => { if (i < j && stretch(a.poly, b.poly) > g * 3) { adj[i].add(j); adj[j].add(i); } }));
  return adj;
}

test('the requested number of zones, each with two different colours', () => {
  for (const { c, zones } of built) {
    assert.equal(zones.length, c.zones, label(c));
    for (const z of zones) {
      assert.notEqual(z.bg, z.fg, label(c));
      assert.notEqual(z.bg, c.gutterColor, `${label(c)} ground matches the band`);
      assert.ok(z.poly.length >= 3, label(c));
      const used = new Set((P.zoneSVG(z, 'a').match(/(?:fill|stroke)="#[0-9A-F]{6}"/gi) || []).map((s) => s.slice(-8, -1)));
      assert.ok(used.size <= 2 && [...used].every((u) => u === z.bg || u === z.fg), `${label(c)} ${z.motif} ${[...used]}`);
    }
  }
});

test('no neighbours share a ground', () => {
  for (const { c, zones } of built) {
    const g = Math.min(c.w, c.h) * 0.028;
    neighbours(zones, g).forEach((set, i) => set.forEach((j) => assert.notEqual(zones[i].bg, zones[j].bg, `${label(c)} ${i}-${j}`)));
  }
});

test('rests are 30-50% of zones when there are eight or more', () => {
  for (const { c, zones } of built) {
    const share = zones.filter((z) => P.isRest(z.motif)).length / zones.length;
    assert.ok(share >= 0.3 - 1e-9 && share <= 0.5 + 1e-9, `${label(c)} ${share}`);
  }
});

test('no three mutually touching zones are all busy where it can be avoided', () => {
  let trios = 0, total = 0;
  for (const { c, zones } of built) {
    const a = neighbours(zones, zones.length && Math.min(c.w, c.h) * 0.028);
    for (let i = 0; i < zones.length; i++) for (const j of a[i]) for (const k of a[j]) {
      if (i < j && j < k && a[i].has(k)) { total++; if ([i, j, k].every((n) => !P.isRest(zones[n].motif))) trios++; }
    }
  }
  assert.ok(trios <= total * 0.02, `${trios} of ${total}`);
});

test('black and white punctuation appears at most once', () => {
  for (const { c, zones } of built) {
    if (c.mood === 'team') continue;
    const n = zones.filter((z) => [z.bg, z.fg].sort().join() === [P.HEX.black, P.HEX.white].sort().join()).length;
    assert.ok(n <= 1, label(c));
  }
});

test('team mood keeps to the hero, its tint and neutrals', () => {
  for (const { c, zones } of built) {
    if (c.mood !== 'team') continue;
    const allowed = new Set([c.hero, P.tint(c.hero, 0.66), P.tint(c.hero, 0.72), P.HEX.navy, P.HEX.grey, P.HEX.mist, P.HEX.white]);
    for (const z of zones) assert.ok(allowed.has(z.bg) && allowed.has(z.fg), label(c));
  }
});

test('same seed, same output', () => {
  for (const { c, zones } of built.slice(0, 6)) {
    const again = P.renderZones({ w: c.w, h: c.h, zones: P.compose(c), gutterColor: c.gutterColor });
    assert.equal(again, P.renderZones({ w: c.w, h: c.h, zones, gutterColor: c.gutterColor }));
  }
  assert.deepEqual(P.shuffle(9), P.shuffle(9));
});

test('element count and size stay bounded', () => {
  for (const { c, zones } of built) {
    const svg = P.renderZones({ w: c.w, h: c.h, zones, gutterColor: c.gutterColor });
    assert.ok((svg.match(/<(path|rect|circle|g)\b/g) || []).length < 200, label(c));
    assert.ok(svg.length < 900_000, `${label(c)} ${svg.length}`);
    assert.ok(!/NaN|undefined|Infinity|<filter/.test(svg), label(c));
  }
});

test('every motif draws at box and wallpaper sizes', () => {
  for (const m of P.MOTIFS) for (const [w, h, u] of [[60, 40, 8], [590, 390, 90], [3000, 2000, 340]]) {
    const out = m.draw(P.mulberry32(3), { x: 0, y: 0, w, h }, u, '#000000');
    assert.ok(!/NaN|undefined|Infinity/.test(out), m.id);
    assert.ok(m.id === 'solid' || out.length > 20, m.id);
  }
});

test('box layouts tile the face', () => {
  for (const [w, h] of [[232, 122], [112, 392], [590, 390]]) for (const l of P.LAYOUTS) for (let seed = 1; seed < 12; seed++) {
    const pieces = P.layoutPieces(w, h, l.id, seed);
    assert.equal(pieces.length, l.count, `${l.id} ${w}x${h} ${seed}`);
    const total = pieces.reduce((s, p) => s + Math.abs(P.area(p)), 0);
    assert.ok(Math.abs(total - w * h) < 1e-3, `${l.id} ${total}`);
    const svg = P.renderFace({ w, h, layout: l.id, seed, zones: P.shuffle(seed).front.zones });
    assert.ok(!/NaN|undefined/.test(svg) && svg.includes('mm"'));
  }
});

test('a wavy shared edge still counts as touching', () => {
  const wave = Array.from({ length: 80 }, (_, i) => [50 + 8 * Math.sin(i / 9), i * 1.25]);
  const [a, b] = P.splitPoly([[0, 0], [100, 0], [100, 98], [0, 98]], [[wave[0][0], -5], ...wave.slice(1, -1), [wave.at(-1)[0], 105]]);
  assert.ok(P.adjacency([a, b], 30)[0].has(1));
});
