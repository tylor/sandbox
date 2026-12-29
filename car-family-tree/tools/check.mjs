// Opens the page in headless Chrome. node tools/check.mjs outdir width height [step ...]
// A step is "name" (take a picture), "name=javascript" (run it, let things settle, take a picture) or "?query" (load the page again with that query),
// "drag:spot:dx:dy", or "offline".
// SITE=https://… to try the published one, SCALE=2 for Retina, TOUCH=1 for a phone, FPS=1 to time a bounce.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
const [out, w, h, ...steps] = process.argv.slice(2), root = join(import.meta.dirname, "..");
mkdirSync(out, { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".webmanifest": "application/manifest+json", ".woff2": "font/woff2" };
const server = createServer((q, r) => {
  try { let f = join(root, normalize(new URL(q.url, "http://x").pathname)); if (f.endsWith("/")) f += "index.html"; const b = readFileSync(f); r.writeHead(200, { "content-type": types[extname(f)] ?? "application/octet-stream", "content-length": b.length }).end(b); } catch { r.writeHead(404).end(); }
}).listen(0);
const base = process.env.SITE ?? `http://localhost:${server.address().port}/`, dir = mkdtempSync(join(tmpdir(), "rig-")), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--remote-debugging-port=0", "--use-angle=metal", "--enable-gpu", "--no-first-run", `--user-data-dir=${dir}`, "about:blank"]);
let bad = 0; const told = new Set(), tell = (k, t) => { bad++; const n = t.replace(/\d+/g, ""); if (!told.has(n)) { told.add(n); console.log(k, t.slice(0, 1200)); } };
try {
  const port = await new Promise((ok) => chrome.stderr.on("data", (d) => { const m = /ws:\/\/[^:]+:(\d+)/.exec(d); if (m) ok(m[1]); }));
  const t = await (await fetch(`http://localhost:${port}/json/new?about:blank`, { method: "PUT" })).json(), ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const calls = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data); if (m.id) calls.get(m.id)?.(m.result);
    if (m.method === "Runtime.exceptionThrown") tell("ERROR", m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && /error|warn/.test(m.params.type)) tell(m.params.type.toUpperCase(), m.params.args.map((a) => a.value ?? a.description).join(" "));
    if (m.method === "Log.entryAdded" && m.params.entry.level === "error") tell("LOG", `${m.params.entry.text} ${m.params.entry.url}`);
  };
  const call = (method, params = {}) => new Promise((r) => { calls.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const run = async (expression) => { const r = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (r?.exceptionDetails) { bad++; console.log("ERROR", r.exceptionDetails.exception?.description); } return r?.result?.value; };
  globalThis.press = (type, x, y, more = {}) => call("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...more });
  await call("Runtime.enable"); await call("Log.enable"); await call("Page.enable");
  await call("Emulation.setDeviceMetricsOverride", { width: +w, height: +h, deviceScaleFactor: +(process.env.SCALE ?? 1), mobile: !!process.env.TOUCH });
  if (process.env.TOUCH) await call("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const load = async (q) => { const s = Date.now(); await call("Page.navigate", { url: base + (process.env.PAGE ?? "") + q }); let ok = false; for (let i = 0; i < 100 && !ok; i++) { await wait(200); ok = await run("window.ready === true"); } if (!ok) bad++; console.log("loaded", q || "/", ok, `${Date.now() - s} ms`); await wait(800); };
  if (!steps[0]?.startsWith("?")) await load("");
  for (const step of steps) {
    if (step.startsWith("?")) { await load(step); continue; }
    if (step === "offline") { // switch the website off and open the page again from the saved copy
      for (let i = 0; i < 60 && !(await run("!document.querySelector('#saved').hidden")); i++) await wait(250); server.close(); server.closeAllConnections(); if (process.env.SITE) await call("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 }); await load(""); continue;
    }
    if (step.startsWith("drag:")) { // drag:hips:40:-30 pulls that spot across the screen and prints how far it went
      const [, spot, dx, dy] = step.split(":"), at = () => run(`(()=>{const r=document.querySelector('[data-spot=${spot}]').getBoundingClientRect();return [r.x+22,r.y+22]})()`), [x, y] = await at();
      await press("mousePressed", x, y); for (let i = 1; i <= 10; i++) { await press("mouseMoved", x + (dx * i) / 10, y + (dy * i) / 10); await wait(30); } await press("mouseReleased", x + +dx, y + +dy); await wait(1300);
      const [p, q] = await at(); console.log(step, "moved", (p - x).toFixed(0), (q - y).toFixed(0), await run("JSON.stringify(Object.fromEntries(Object.entries(rig.goal).filter(([k,v])=>typeof v==='number'&&k!=='air').map(([k,v])=>[k,+v.toFixed(2)])))")); continue;
    }
    const cut = step.indexOf("="), name = cut < 0 ? step : step.slice(0, cut), js = cut < 0 ? "" : step.slice(cut + 1);
    if (js) { const v = await run(js); if (typeof v === "string") console.log(name, v); await wait(1500); }
    const shot = await call("Page.captureScreenshot", { format: "jpeg", quality: 88 }); writeFileSync(join(out, name + ".jpg"), Buffer.from(shot.data, "base64"));
  }
  if (process.env.FPS) console.log("frames per second while bouncing:", await run("new Promise(r=>{let n=0,s=performance.now();const b=setInterval(()=>rig.bounce(),600);rig.bounce();(function f(){n++;const d=performance.now()-s;if(d>3000){clearInterval(b);r((n/d*1000).toFixed(0)+' at '+renderer.domElement.width+'x'+renderer.domElement.height)}else requestAnimationFrame(f)})()})"));
} finally { chrome.kill(); server.close(); await wait(400); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
process.exit(bad ? 1 : 0);
