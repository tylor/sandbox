import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, files } from '../game/build-site.mjs';

const out = files();
const text = (p) => String(out.get(p));
const list = JSON.parse(/^const FILES = (.*); \/\/ \[path/m.exec(text('sw.js'))[1]);
const listed = new Set(list.map((f) => f[0]));
const code = [...out.keys()].filter((p) => /\.(js|css|html|webmanifest)$/.test(p));

test('the same source gives the same bytes, and writing it twice changes nothing', () => {
  const again = files();
  assert.deepEqual([...again.keys()], [...out.keys()]);
  for (const [p, data] of out) assert.ok(data.equals(again.get(p)), p);
  const dir = mkdtempSync(join(tmpdir(), 'loose-'));
  try {
    build(join(dir, 'site'));
    build(join(dir, 'site'));
    for (const [p, data] of out) assert.ok(readFileSync(join(dir, 'site', p)).equals(data), p);
    // a folder it did not make is left alone
    // a file from an older build goes; the source beside it, and anything else, stays
    mkdirSync(join(dir, 'site', 'source'));
    writeFileSync(join(dir, 'site', 'source', 'game.js'), 'mine');
    writeFileSync(join(dir, 'site', 'notes.txt'), 'mine');
    writeFileSync(join(dir, 'site', 'old.js'), 'old');
    const sw = join(dir, 'site', 'sw.js');
    writeFileSync(sw, readFileSync(sw, 'utf8').replace('const FILES = [', 'const FILES = [["old.js","",""],'));
    build(join(dir, 'site'));
    assert.equal(readFileSync(join(dir, 'site', 'source', 'game.js'), 'utf8'), 'mine');
    assert.equal(readFileSync(join(dir, 'site', 'notes.txt'), 'utf8'), 'mine');
    assert.ok(!readdirSync(join(dir, 'site')).includes('old.js'));
    writeFileSync(join(dir, 'mine.txt'), 'x');
    assert.throws(() => build(dir), /not an earlier build/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('every file is precached under its own hash, and nothing else is listed', () => {
  assert.deepEqual([...listed].sort(), [...out.keys()].filter((p) => p !== 'sw.js').sort());
  for (const [path, hash, type] of list) {
    assert.equal(createHash('sha256').update(out.get(path)).digest('hex'), hash, path);
    assert.ok(type, path);
  }
});

test('every import, asset and address referred to is there', () => {
  const need = (from, to) => {
    const path = posix.normalize(posix.join(posix.dirname(from), to));
    assert.ok(listed.has(path), `${from} asks for ${to}`);
  };
  for (const p of code) {
    for (const [, to] of text(p).matchAll(/^(?:import|export)\b[^'\n]*'(\.[^']+)';/gm)) need(p, to);
    for (const [, to] of text(p).matchAll(/new URL\('([^']+)', import\.meta\.url\)/g)) need(p, to);
    if (p.endsWith('.css')) for (const [, to] of text(p).matchAll(/url\(([\w./-]+)\)/g)) need(p, to);
  }
  for (const [, to] of text('index.html').matchAll(/<(?:link|script|img)\b[^>]*?(?:href|src)="(?!data:)([^"]+)"/g)) need('index.html', to);
  for (const m of ['manifest.webmanifest', 'manifest-dark.webmanifest']) {
    const manifest = JSON.parse(text(m));
    for (const icon of manifest.icons) need(m, icon.src);
    assert.deepEqual([manifest.name, manifest.short_name, manifest.start_url, manifest.scope, manifest.id, manifest.display], ['Loose Ends', 'Loose Ends', './', './', './', 'standalone']);
    assert.equal(manifest.orientation, undefined);
  }
  need('pwa.js', 'manifest-dark.webmanifest');
  need('pwa.js', 'manifest.webmanifest');
});

test('nothing is loaded from anywhere else, and nothing private goes out', () => {
  for (const p of code.concat('sw.js')) {
    const others = text(p).match(/https?:\/\/[^\s'"`)]+/g)?.filter((u) => !u.startsWith('http://www.w3.org/')) ?? [];
    assert.deepEqual(others, [], p);
    assert.ok(!/(?:href|src)="\//.test(text(p)), `${p} has an address from the root`);
  }
  assert.ok(![...out.keys()].some((p) => /SPEC|test|\.md$|\.mjs$/i.test(p)));
  assert.ok(!text('index.html').includes('claude:search'));
  assert.ok(!/wallpaper\/|\.\.\/index\.html/.test(text('index.html')));
  assert.ok(text('index.html').includes('id="links" hidden'));
});

test('icons are square, opaque and the sizes they say', () => {
  for (const [name, size] of [['apple-touch-icon', 180], ['icon-192', 192], ['icon-512', 512], ['icon-maskable-512', 512]]) {
    const png = out.get(`icons/${name}.png`);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20), png[25]], [size, size, 2], name);
  }
});

test('the hosted copy elsewhere is given no service worker', () => {
  const game = new URL('../game/', import.meta.url);
  for (const name of readdirSync(game)) {
    if (!/\.(js|html)$/.test(name) || !statSync(new URL(name, game)).isFile()) continue;
    assert.ok(!/serviceWorker|pwa\.js/.test(readFileSync(new URL(name, game), 'utf8')), name);
  }
});

// asked for by name (CHECK_SITE=1), just before publishing:
// in between, the source is allowed to run ahead
test('the published folder is this build', (t) => {
  if (!process.env.CHECK_SITE) return t.skip('only when publishing');
  const site = fileURLToPath(new URL('../../', import.meta.url));
  const there = readdirSync(site, { recursive: true }).map(String).filter((p) => p.split(sep)[0] !== 'source' && !p.endsWith('.DS_Store') && statSync(join(site, p)).isFile()).sort();
  assert.deepEqual(there, [...out.keys()].sort());
  for (const [p, data] of out) assert.ok(readFileSync(join(site, p)).equals(data), `${p} is stale: build it again`);
});
