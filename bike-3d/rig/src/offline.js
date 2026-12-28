// Adding it to the Home Screen, working offline, and new versions. The same idea as ../../gta-first-united.
const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
export function offline() {
  const add = document.querySelector("#add"), alone = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches, apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let ask = null; addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); ask = e; add.hidden = alone; });
  if (window.asked) { ask = window.asked; add.hidden = alone; }
  if (apple && !alone) add.hidden = false;
  add.onclick = async () => {
    if (ask) { const a = ask; ask = null; add.hidden = true; await a.prompt(); return; }
    const d = el(`<dialog id="how"><h2>Add to Home Screen</h2><ol><li>Tap <b>Share</b> in your browser. It may be tucked inside <b>•••</b>.</li><li>Choose <b>Add to Home Screen</b>.</li><li>Leave <b>Open as Web App</b> on, then tap <b>Add</b>.</li></ol><p>Open it once while you’re online and it saves itself for offline.</p><form method="dialog"><button>Got it</button></form></dialog>`);
    document.body.append(d); d.onclose = () => d.remove(); d.onclick = (e) => { if (e.target === d) d.close(); }; d.showModal();
  };
  const sw = navigator.serviceWorker; if (!sw || !/^https:$/.test(location.protocol) && location.hostname !== "localhost") return;
  const had = !!sw.controller; let reg, checked = Date.now(); const saved = () => { document.querySelector("#saved").hidden = false; };
  const fresh = () => { if (document.querySelector("#fresh")) return; const b = el('<button id="fresh" type="button">New version ready. Reload</button>'); b.onclick = () => location.reload(); document.body.append(b); };
  // everything on this page is already loaded, so a new version can move in now and shows on the next visit
  const watch = (w) => { if (!w) return; const go = (n = 0) => { if (w.state === "installed") { w.postMessage("skip"); if (n < 40) setTimeout(go, 1000, n + 1); } else if (w.state === "activated") had ? fresh() : saved(); }; w.addEventListener("statechange", () => go()); go(); };
  sw.register("sw.js", { updateViaCache: "none" }).then((r) => { reg = r; if (had) saved(); r.addEventListener("updatefound", () => watch(r.installing)); watch(r.installing || r.waiting); if (had) r.update().catch(() => {}); }).catch(() => { /* no offline copy this time */ });
  const check = () => { if (!reg || document.hidden || Date.now() - checked < 6e5) return; checked = Date.now(); reg.update().catch(() => { checked = 0; }); };
  document.addEventListener("visibilitychange", check); addEventListener("online", check);
  if (alone) navigator.storage?.persist?.().catch(() => {});
}
