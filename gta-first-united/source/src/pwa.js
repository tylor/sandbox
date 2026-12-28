// Installing it, playing offline, and new versions. Only on the published site. main.js calls this once everything is loaded, so a new version can take over the saved files without touching the game that's open.
const el = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
export function pwa(debug) {
  const slot = document.getElementById('slot'), keep = document.getElementById('keep'), ui = document.getElementById('ui'), quiet = n => { n.addEventListener('click', e => e.stopPropagation()); return n; }; // the whole title screen is a start button
  if (keep && !debug) { // on an iPhone or iPad, in the browser (index.html decides)
    quiet(keep).style.visibility = '';
    keep.addEventListener('click', () => {
      const s = quiet(el('<div id="install" role="dialog" aria-modal="true" aria-labelledby="installT"><div><h3 id="installT">Add to Home Screen</h3><ol><li>Tap <b>Share</b> in your browser. It may be tucked inside <b>•••</b>.</li><li>Choose <b>Add to Home Screen</b>.</li><li>Leave <b>Open as Web App</b> on, then tap <b>Add</b>.</li></ol><p>Open it once while you’re online and it saves itself for offline.</p><button type="button">Got it</button></div></div>'));
      ui.append(s); const b = s.querySelector('button'), off = () => s.remove(); b.onclick = off; s.addEventListener('click', e => { if (e.target === s) off(); }); s.addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Escape') off(); }); b.focus();
    });
  }
  const sw = navigator.serviceWorker; if (!sw) return;
  const had = !!sw.controller; let reg, checked = 0;
  const saved = () => { if (slot?.isConnected && !document.getElementById('saved')) slot.append(el('<div id="saved">Saved on this device. Works offline.</div>')); };
  const fresh = () => { if (document.getElementById('fresh') || !(debug || document.getElementById('title'))) return; const b = quiet(el('<button id="fresh" type="button">New version ready. Reload</button>')); b.onclick = () => location.reload(); ui.append(b); if (!debug) new MutationObserver((_, o) => { if (!document.getElementById('title')) { b.remove(); o.disconnect(); } }).observe(ui, { childList: true }); };
  // everything this page needs is already loaded, so the new version can move in now: this visit plays on, the next one is new
  const watch = w => { if (!w) return; const go = (n = 0) => { if (w.state === 'installed') { w.postMessage('skip'); if (n < 40) setTimeout(go, 1000, n + 1); } else if (w.state === 'activated') had ? fresh() : saved(); }; w.addEventListener('statechange', () => go()); go(); };
  const check = () => { if (!reg || Date.now() - checked < 6e5) return; checked = Date.now(); reg.update().catch(() => { checked = 0; }); };
  sw.register('sw.js', { updateViaCache: 'none' }).then(r => { reg = r; if (had) saved(); r.addEventListener('updatefound', () => watch(r.installing)); watch(r.installing || r.waiting); checked = Date.now(); if (had) r.update().catch(() => { checked = 0; }); }).catch(() => { /* no offline copy this time */ });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); }); addEventListener('online', check);
  if (standalone) navigator.storage?.persist?.().catch(() => {});
}
