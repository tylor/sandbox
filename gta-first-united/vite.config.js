// Source lives in source/. The build lands in this folder, so the site is served from /gta-first-united/ itself.
import { createReadStream, statSync } from 'node:fs'; import { fileURLToPath } from 'node:url';
const here = fileURLToPath(new URL('.', import.meta.url));
// Local only: the camera at ?debug=fly shares its panel with the planners (../render-server), and Blender's pictures land in renders/.
const pictures = { name: 'pictures', apply: 'serve', configureServer(s) { s.middlewares.use('/renders', (q, r, next) => { const m = /^\/([\w-]+\.(png|jpg|json))(\?|$)/.exec(q.url); try { if (!m) throw 0; const f = here + 'renders/' + m[1]; statSync(f); r.setHeader('content-type', { png: 'image/png', jpg: 'image/jpeg', json: 'application/json' }[m[2]]); r.setHeader('cache-control', 'no-store'); createReadStream(f).pipe(r); } catch { r.statusCode = 404; r.end(); } }); } };
export default { root: 'source', base: './', plugins: [pictures], server: { fs: { allow: ['.', '../render-server'].map(p => here + p) } }, build: { outDir: '..', emptyOutDir: false, chunkSizeWarningLimit: 2000 } };
