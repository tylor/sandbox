// Takes pictures of the viewer in headless Chrome. node viewer/check.mjs outdir width height name=query ...
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";
const [out, w, h, ...shots] = process.argv.slice(2), root = import.meta.dirname;
mkdirSync(out, { recursive: true });
const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".jpg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
const server = createServer((q, r) => {
  try {
    let f = join(root, normalize(new URL(q.url, "http://x").pathname));
    if (f.endsWith("/")) f += "index.html";
    const body = readFileSync(f);
    r.writeHead(200, { "content-type": types[extname(f)] ?? "text/plain" }).end(body);
  } catch { r.writeHead(404).end(); }
}).listen(0);
const base = `http://localhost:${server.address().port}/`, dir = mkdtempSync(join(tmpdir(), "view-"));
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--remote-debugging-port=0", "--use-angle=metal", "--enable-gpu", `--user-data-dir=${dir}`, "about:blank"]);
const port = await new Promise((ok) => chrome.stderr.on("data", (d) => { const m = /ws:\/\/[^:]+:(\d+)/.exec(d); if (m) ok(m[1]); }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
for (const shot of shots) {
  const [name, ...q] = shot.split("=");
  const t = await (await fetch(`http://localhost:${port}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const calls = new Map();
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id) calls.get(m.id)?.(m.result);
    if (m.method === "Runtime.exceptionThrown") { bad++; console.log("ERROR", m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text); }
    if (m.method === "Log.entryAdded" && m.params.entry.level === "error") console.log("LOG", m.params.entry.text, m.params.entry.url);
  };
  const call = (method, params = {}) => new Promise((r) => { calls.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  await call("Runtime.enable"); await call("Log.enable");
  await call("Emulation.setDeviceMetricsOverride", { width: +w, height: +h, deviceScaleFactor: +(process.env.SCALE ?? 1), mobile: !!process.env.TOUCH });
  if (process.env.TOUCH) await call("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  await call("Page.navigate", { url: `${base}?${q.join("=")}` });
  let ready = false;
  for (let i = 0; i < 60 && !ready; i++) { await wait(250); ready = (await call("Runtime.evaluate", { expression: "!!(window.ready && window.sharp)" })).result.value; }
  await wait(1800);
  const fps = (await call("Runtime.evaluate", { awaitPromise: true, expression: "new Promise(r=>{let n=0,s=performance.now();(function f(){n++;const d=performance.now()-s;d>1500?r(n/d*1000):requestAnimationFrame(f)})()})" })).result.value;
  if (process.env.PROBE) {      // try the controls the way a person would, and print where each leaves the camera
    const mouse = (type, x, y, more = {}) => call("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: 1, clickCount: 1, ...more });
    const see = async (what) => { await wait(1300); console.log(what.padEnd(12), (await call("Runtime.evaluate", { expression: "JSON.stringify(Object.fromEntries(Object.entries(view).map(([k,v])=>[k,+v.toFixed(2)])))" })).result.value); };
    const drag = async (more) => { await mouse("mousePressed", w / 2, h / 2, more); for (let i = 1; i <= 8; i++) await mouse("mouseMoved", w / 2 + i * 15, h / 2 + i * 8, more); await mouse("mouseReleased", w / 2 + 120, h / 2 + 64, more); };
    await see("start"); await drag(); await see("drag");
    await mouse("mouseWheel", w * .3, h * .3, { deltaX: 0, deltaY: -400, button: "none", buttons: 0 }); await see("wheel in");
    await drag({ button: "right", buttons: 2 }); await see("right-drag");
    for (const b of ["[data-zoom='.67']", "[data-go=helmet]", "[data-go=all]"]) { await call("Runtime.evaluate", { expression: `document.querySelector("${b}").click()` }); await see(b.slice(6, -1)); }
    await call("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowLeft" }); await see("left arrow");
    await call("Input.dispatchKeyEvent", { type: "keyDown", key: "0" }); await see("0 key");
  }
  writeFileSync(join(out, name + ".png"), Buffer.from((await call("Page.captureScreenshot")).data, "base64"));
  console.log((await call("Runtime.evaluate",{expression:"document.querySelector(\"canvas\").width+\"x\"+document.querySelector(\"canvas\").height"})).result.value, name, "ready", ready, "frames per second", fps?.toFixed(0));
  if (!ready) bad++;
  ws.close();
}
chrome.kill(); server.close();
await wait(400);
rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
process.exit(bad ? 1 : 0);
