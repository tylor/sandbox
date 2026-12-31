// Writes the installable, offline copy of Loose Ends into the folder above source/, or the folder named.
// node game/build-site.mjs [folder]
// Same source, same bytes. Nothing but Node.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { flat } from './site/png.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2',
  '.png': 'image/png', '.txt': 'text/plain; charset=utf-8',
};
const DAY = '#D2E0E9', NIGHT = '#131C24';
// launch screens, so an installed copy never opens white: [width, height, density] in points, then iPads
const PHONES = [[320, 568, 2], [375, 667, 2], [414, 736, 3], [375, 812, 3], [390, 844, 3], [393, 852, 3], [402, 874, 3], [414, 896, 2], [414, 896, 3], [420, 912, 3], [428, 926, 3], [430, 932, 3], [440, 956, 3]];
const PADS = [[744, 1133, 2], [768, 1024, 2], [810, 1080, 2], [820, 1180, 2], [834, 1194, 2], [834, 1210, 2], [1024, 1366, 2], [1032, 1376, 2]];

function swap(text, from, to) {
  if (!text.includes(from)) throw new Error(`build: cannot find ${from.slice(0, 60)}`);
  return text.replace(from, () => to);
}

/** Every file of the site, as path -> Buffer. `game` is the game's source folder. */
export function files(game = HERE) {
  const out = new Map(), site = join(game, 'site');
  const put = (path, data) => out.set(path, Buffer.from(data));
  const read = (...p) => readFileSync(join(...p));

  // the code: whatever the page and the worker import, wherever it lives
  const queue = ['main.js', 'worker.js'];
  while (queue.length) {
    const path = queue.pop();
    if (out.has(path)) continue;
    let code = String(read(path.startsWith('js/') ? join(game, '..', path) : join(game, path)));
    code = code.replaceAll("'../js/", "'./js/");
    put(path, code);
    for (const [, to] of code.matchAll(/^(?:import|export)\b[^'\n]*'(\.[^']+)';/gm)) queue.push(posix.normalize(posix.join(posix.dirname(path), to)));
  }
  put('game.css', read(game, 'game.css'));
  put('level-1.json', read(game, 'level-1.json'));
  for (const name of ['pwa.js', 'pwa.css']) put(name, read(site, name));
  for (const folder of ['fonts', 'icons']) for (const name of readdirSync(join(site, folder)).sort()) put(`${folder}/${name}`, read(site, folder, name));

  const manifest = (ground) => `${JSON.stringify({
    id: './', name: 'Loose Ends', short_name: 'Loose Ends', description: 'Unravel a knitted patchwork before the rack jams.',
    start_url: './', scope: './', display: 'standalone', background_color: ground, theme_color: ground,
    icons: [
      { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }, null, 2)}\n`;
  put('manifest.webmanifest', manifest(DAY));
  put('manifest-dark.webmanifest', manifest(NIGHT));

  const launch = [];
  const screens = [...PHONES.map((s) => [...s, ['portrait']]), ...PADS.map((s) => [...s, ['portrait', 'landscape']])];
  for (const [w, h, d, ways] of screens) for (const way of ways) for (const [look, ground] of [['light', DAY], ['dark', NIGHT]]) {
    const [pw, ph] = way === 'portrait' ? [w * d, h * d] : [h * d, w * d];
    const path = `launch/${pw}x${ph}-${look}.png`;
    put(path, flat(pw, ph, ground));
    launch.push(`<link rel="apple-touch-startup-image" media="(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${d}) and (orientation: ${way}) and (prefers-color-scheme: ${look})" href="${path}">`);
  }

  // the page: its own fonts, what an installed copy needs, and nothing that points away
  let page = String(read(game, 'index.html'));
  page = page.replace(/<meta name="claude:search"[^\n]*\n/, '');
  page = swap(page, '<link rel="stylesheet" href="site/fonts/fonts.css">\n', '');
  page = swap(page, '<link rel="stylesheet" href="game.css">', [
    '<link rel="stylesheet" href="fonts/fonts.css">', '<link rel="stylesheet" href="game.css">', '<link rel="stylesheet" href="pwa.css">',
    '<link rel="manifest" href="manifest.webmanifest">',
    '<link rel="apple-touch-icon" href="icons/apple-touch-icon.png">',
    '<meta name="mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-status-bar-style" content="default">',
    '<meta name="apple-mobile-web-app-title" content="Loose Ends">',
    ...launch,
  ].join('\n'));
  page = swap(page, '<script type="module" src="main.js"></script>', '<script type="module" src="main.js"></script>\n<script type="module" src="pwa.js"></script>');
  put('index.html', page);

  // the service worker, told exactly what this version is
  const list = [...out.keys()].sort().map((path) => [path, createHash('sha256').update(out.get(path)).digest('hex'), TYPES[extname(path)]]);
  if (list.some((f) => !f[2])) throw new Error('build: a file of no known type');
  const worker = String(read(site, 'sw.js'));
  const version = createHash('sha256').update(JSON.stringify(list)).update(worker).digest('hex').slice(0, 10);
  put('sw.js', swap(swap(worker, "'__VERSION__'", `'${version}'`), '__FILES__', JSON.stringify(list)));
  return out;
}

export function build(to, game = HERE) {
  const out = files(game);
  // only the files an earlier build says it wrote are cleared: this very source lives in that folder
  if (existsSync(to) && readdirSync(to).some((name) => !name.startsWith('.') && name !== 'source')) {
    const made = existsSync(join(to, 'sw.js')) && /^const FILES = (\[.*\]);/m.exec(readFileSync(join(to, 'sw.js'), 'utf8'));
    if (!made) throw new Error(`build: ${to} is not an earlier build`);
    for (const [path] of JSON.parse(made[1])) {
      const file = resolve(to, path), inside = relative(to, file);
      if (inside.startsWith('..') || inside.split(sep)[0] === 'source') throw new Error(`build: will not clear ${path}`);
      rmSync(file, { force: true });
    }
  }
  for (const [path, data] of out) {
    mkdirSync(dirname(join(to, path)), { recursive: true });
    writeFileSync(join(to, path), data);
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const to = process.argv[2] ? resolve(process.argv[2]) : resolve(HERE, '../..');
  const out = build(to);
  const bytes = [...out.values()].reduce((a, b) => a + b.length, 0);
  console.log(`${out.size} files, ${(bytes / 1024).toFixed(0)} KB, version ${/VERSION = '(\w+)'/.exec(out.get('sw.js'))[1]} -> ${to}`);
}
