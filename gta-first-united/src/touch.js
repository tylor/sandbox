// Touch controls: left thumb floating stick, right thumb drag to look, contextual buttons.
const Q = new URLSearchParams(location.search);
export const TOUCH = Q.has('touch') || (!Q.has('notouch') && matchMedia('(pointer: coarse)').matches);
export const stick = { x: 0, y: 0, on: false }, pedal = { go: false, brake: false }, look = { dx: 0, dy: 0, t: -9 };
if (TOUCH) document.body.classList.add('touch');
export function initTouch(canvas, { press, talking }) {
  if (!TOUCH) return; const el = document.createElement('div'); el.id = 'touch';
  el.innerHTML = `<div id="stick"><i></i></div><button id="tAct"></button><div id="tVan"><button id="tOut">Hop out</button><button id="tRadio">Radio</button><button id="tHorn">Horn</button></div><button id="tBrake">Brake</button><button id="tGo">Go</button>`;
  document.getElementById('ui').append(el); const $ = i => document.getElementById(i), base = $('stick'), nub = base.firstChild, R = 52; let sid = null, lid = null, sx = 0, sy = 0, lx = 0, ly = 0;
  const reset = () => { sid = null; stick.x = stick.y = 0; stick.on = false; base.classList.remove('on'); base.style.cssText = ''; nub.style.transform = ''; };
  canvas.addEventListener('pointerdown', e => { e.preventDefault(); if (talking()) return press('KeyE'); try { canvas.setPointerCapture(e.pointerId); } catch { }
    if (e.clientX < innerWidth * .5 && sid === null) { sid = e.pointerId; sx = e.clientX; sy = e.clientY; stick.on = true; base.classList.add('on'); base.style.cssText = `left:${sx - 62}px;top:${sy - 62}px;bottom:auto`; } else if (lid === null) { lid = e.pointerId; lx = e.clientX; ly = e.clientY; } });
  canvas.addEventListener('pointermove', e => { if (e.pointerId === sid) { let x = e.clientX - sx, y = e.clientY - sy; const l = Math.hypot(x, y), k = l > R ? R / l : 1; x *= k; y *= k; nub.style.transform = `translate(${x}px,${y}px)`; const m = Math.min(1, l / R), d = m < .14 ? 0 : 1; stick.x = d * x / R; stick.y = d * -y / R; } else if (e.pointerId === lid) { look.dx += e.clientX - lx; look.dy += e.clientY - ly; lx = e.clientX; ly = e.clientY; } });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(t, e => { if (e.pointerId === sid) reset(); if (e.pointerId === lid) lid = null; });
  const tap = (id, f) => $(id).addEventListener('pointerdown', e => { e.preventDefault(); f(); }); tap('tAct', () => press($('tAct').dataset.key)); tap('tOut', () => press('KeyF')); tap('tRadio', () => press('KeyQ')); tap('tHorn', () => press('KeyH'));
  for (const [id, k] of [['tGo', 'go'], ['tBrake', 'brake']]) { const b = $(id); b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { } pedal[k] = true; b.classList.add('dn'); }); for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, () => { pedal[k] = false; b.classList.remove('dn'); }); }
  document.addEventListener('contextmenu', e => e.preventDefault()); document.addEventListener('gesturestart', e => e.preventDefault()); $('sub').addEventListener('pointerdown', () => press('KeyE'));
  releaseAll = () => { reset(); lid = null; pedal.go = pedal.brake = false; $('tGo').classList.remove('dn'); $('tBrake').classList.remove('dn'); }; addEventListener('blur', releaseAll); addEventListener('resize', releaseAll);
}
export let releaseAll = () => { };
export const setAct = html => { const b = document.getElementById('tAct'); if (!b) return; const m = /<kbd>(.)<\/kbd> (.*)/.exec(html || ''); b.style.display = m ? 'block' : ''; if (m) { b.dataset.key = 'Key' + m[1]; b.textContent = m[2]; } };
