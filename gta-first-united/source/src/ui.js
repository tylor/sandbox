import { gridOf, LV } from './building.js'; import { ROAD, GORE, MAIN } from './city.js'; import { PLACES } from './data.js'; import { TOUCH, setAct } from './touch.js';
const el = document.getElementById('ui');
el.innerHTML = `<div id="game" class="hide"><div id="hud" class="sh"><div id="stars"></div><div id="clock"></div><div id="wep">200 PAIRS · NEW</div></div>
<div id="lvl" class="sh"></div><div id="map"><canvas width="472" height="332"></canvas></div><div id="obj" class="sh"></div><div id="sub"></div><div id="hint"></div><div id="place" class="sh"></div><div id="toast" class="sh"></div><div id="radio" class="sh"></div><div id="callbg"></div><div id="phone"><h3>DISPATCH</h3><div id="pst">Incoming call…</div><div class="av">🧦</div><button id="answer" type="button"><span>Answer</span>${TOUCH ? '' : '<kbd>Space</kbd>'}</button></div></div>
<div id="fade"></div><div id="lift"></div>
<div id="title"><img id="badge" src="assets/firstu-logo.svg" alt="FIRST UNITED"><h1><span class="by">First United’s</span><span>Grand</span><span class="g">Gift Auto</span></h1><h2>Van City</h2><p>One van. One new building. Two hundred pairs of clean socks. Someone has to do the right thing.</p><div id="go">Loading the neighbourhood…<div class="bar"><i></i></div></div></div>
<div id="pass"></div><div id="pause"><div><h2>Paused</h2>${TOUCH ? 'Tap' : 'Click'} to get back to doing good.${TOUCH ? '' : `<table><tr><td><kbd>W A S D</kbd> or arrows</td><td>Walk and drive</td></tr><tr><td>Drag</td><td>Look around</td></tr><tr><td><kbd>Space</kbd></td><td>Press the yellow button</td></tr><tr><td><kbd>Esc</kbd></td><td>Pause</td></tr></table>`}</div></div>`;
export const $ = id => document.getElementById(id); const timers = {};
const flash = (id, html, ms) => { const e = $(id); e.innerHTML = html; e.classList.add('on'); clearTimeout(timers[id]); timers[id] = setTimeout(() => e.classList.remove('on'), ms); };
export const toast = (t, ms = 2200) => flash('toast', t, ms), radioUI = s => flash('radio', `${s.name}<small>${s.sub}</small>`, 2600);
let lastP = null; export const reshow = () => { if (lastP && performance.now() - lastP.t < 9000) { const l = lastP; lastP = null; flash('place', l.h, 7000); } };
export const placeCard = (p, n) => { const h = `<h2>${p.name}</h2><p>${p.fact}<br><small>Discovered ${n}/${PLACES.length}</small></p>`; lastP = { t: performance.now(), h }; flash('place', h, 8000); };
export const placeName = t => { if (!$('place').classList.contains('on')) flash('place', `<h2>${t}</h2>`, 2600); };
export const objective = h => $('obj').innerHTML = h; export const hint = (h, ms = 7000) => { const e = $('hint'); e.innerHTML = h; e.style.display = h ? 'block' : 'none'; clearTimeout(timers.h); if (h) timers.h = setTimeout(() => e.style.display = 'none', ms); };
let actT; export const act = t => { if (actT !== t) { actT = t; setAct(t); } };
export const sub = (who, t) => { const e = $('sub'); if (!who) { e.style.display = 'none'; $('obj').style.visibility = ''; return; } $('obj').style.visibility = 'hidden'; e.style.display = 'block'; e.innerHTML = `<span><em class="${who === 'YOU' ? 'y' : ''}">${who}:</em> ${t}</span><small class="sh">${TOUCH ? 'Tap to continue' : 'Click or <kbd>Space</kbd> to continue'}</small>`; };
export const stars = (n, neu) => $('stars').innerHTML = [1, 2, 3, 4, 5].map(i => i <= n ? `<b class="${neu && i === n ? 'new' : ''}">★</b>` : '★').join('');
// minimap, rotates with the camera like it should
const cv = document.querySelector('#map canvas'), g = cv.getContext('2d'), cache = {};
function floorCanvas(L) { const G = gridOf(L); if (cache[L]) return cache[L]; const c = document.createElement('canvas'); c.width = G.w; c.height = G.h; const q = c.getContext('2d'), im = q.createImageData(G.w, G.h); for (let i = 0; i < G.g.length; i++) if (G.g[i] === 1 || G.g[i] === 2 && [1, 2, -1, -2, G.w, 2 * G.w, -G.w, -2 * G.w].some(k => G.g[i + k] === 0)) im.data.set([238, 228, 214, 255], i * 4); q.putImageData(im, 0, 0); return cache[L] = c; }
export const resetMap = () => { for (const k in cache) delete cache[k]; };
export function drawMap({ x, z, yaw, L, inn, target, tL, path, drive, june }) {
  const G = gridOf(1), s = drive ? 2.6 : L === 6 ? 24 : inn ? 12.5 : 6.5, W = cv.width, H = cv.height; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = inn ? '#2a2433' : '#3a3540'; g.fillRect(0, 0, W, H); g.translate(W / 2, H * .62); g.rotate(yaw); g.scale(s, s); g.translate(-x, -z);
  if (!inn) { g.fillStyle = '#6f6877'; g.fillRect(-330, ROAD.zN, 530, 16); for (const c of [GORE, MAIN]) g.fillRect(c.x0, -220, c.x1 - c.x0, 340); g.fillStyle = '#5a4a72'; g.beginPath(); [[2, -35.7], [6, -36], [15, -35.5], [15.3, -36.7], [38.4, -36.7], [38.4, 0], [7, 0], [7.8, -8.5], [5, -8.5]].forEach(p => g.lineTo(...p)); g.fill(); }
  if (!drive) { g.imageSmoothingEnabled = false; g.drawImage(floorCanvas(L), G.ox, G.oz, G.w * G.res, G.h * G.res); }
  if (path?.length > 1) { g.strokeStyle = '#F4B233'; g.lineWidth = 7 / s; g.lineJoin = g.lineCap = 'round'; g.beginPath(); path.forEach(p => g.lineTo(p[0], p[1])); g.stroke(); }
  const inv = g.getTransform(); g.setTransform(1, 0, 0, 1, 0, 0); const mark = (X, Z, c, r, t) => { const p = inv.transformPoint({ x: X, y: Z }); const m = 18, px = Math.max(m, Math.min(W - m, p.x)), py = Math.max(m, Math.min(H - m, p.y)); g.fillStyle = c; g.strokeStyle = '#000'; g.lineWidth = 3; g.beginPath(); g.arc(px, py, r, 0, 7); g.fill(); g.stroke(); if (t) { g.fillStyle = '#111'; g.font = '700 18px Davis'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, px, py + 1); } };
  if (june) mark(june.x, june.z, '#7fe0d0', 13, 'J'); if (target) mark(target.x, target.z, '#F4B233', tL && tL !== L ? 15 : 11, tL && tL !== L ? (tL > L ? '▲' : '▼') : '');
  g.translate(W / 2, H * .62); g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -15); g.lineTo(10, 11); g.lineTo(0, 5); g.lineTo(-10, 11); g.closePath(); g.fill(); g.stroke();
}
