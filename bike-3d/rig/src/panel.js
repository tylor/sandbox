// The controls: starting positions, two travel gauges, sliders, and spots to grab on the bike and rider.
import { Vector3 } from "three";
import { FORK, REAR } from "./linkage.js";

const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; }, $ = (q) => document.querySelector(q);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), deg = (v) => `${Math.round(v)}°`, cm = (v) => `${Math.round(v * 100)} cm`, pc = (v) => `${Math.round(v * 100)}%`;
const way = (a, b) => (v) => (Math.abs(v) < .5 ? "0°" : `${Math.abs(Math.round(v))}° ${v > 0 ? a : b}`);
// key: name, lowest, highest, step, how it reads
const SLIDERS = {
  Bike: { steer: ["Steering", -80, 80, 1, way("left", "right")], lean: ["Lean", -88, 88, 1, way("left", "right")], nose: ["Nose", -60, 60, 1, way("up", "down")], air: ["Off the ground", 0, 1.5, .01, cm], crank: ["Cranks", -180, 180, 1, deg], post: ["Seat drop", 0, 170, 1, (v) => `${Math.round(v)} mm`] },
  Rider: { fore: ["Hips back and forward", -.55, .30, .005, (v) => `${cm(Math.abs(v))} ${v < 0 ? "back" : "ahead"}`], high: ["Hips up and down", .32, .98, .005, cm], side: ["Hips side to side", -.35, .35, .005, (v) => (Math.abs(v) < .005 ? "centred" : `${cm(Math.abs(v))} ${v > 0 ? "left" : "right"}`)], chest: ["Chest", 0, 98, 1, (v) => `${Math.round(v)}° forward`], twist: ["Shoulders", -45, 45, 1, way("left", "right")], look: ["Head", -10, 70, 1, (v) => `${Math.round(v)}° down`], turn: ["Eyes", -60, 60, 1, way("left", "right")], elbows: ["Elbows out", .1, 2, .05, (v) => pc((v - .1) / 1.9)], kneeL: ["Left knee out", -.1, 1, .02, pc], kneeR: ["Right knee out", -.1, 1, .02, pc], heelL: ["Left heel", -35, 35, 1, way("down", "up")], heelR: ["Right heel", -35, 35, 1, way("down", "up")] },
  Ground: { slope: ["Slope", -35, 40, 1, way("down", "up")], bank: ["Bank", -45, 45, 1, way("left", "right")] },
};
const LIMIT = Object.assign({ fork: ["", 0, FORK * 1000, 1], rear: ["", 0, REAR * 1000, 1] }, ...Object.values(SLIDERS));
const GRAB = [["hips", "Hips", ["fore", "high", "side"]], ["chest", "Chest", ["chest", "twist"]], ["head", "Head", "head"], ["bar", "Bars", ["steer"]], ["frame", "Frame", ["lean", "nose"]], ["fork", "Fork", "fork"], ["rear", "Back wheel", "rear"], ["saddle", "Seat", "post"]];

export function panel(rig, poses, at) {
  const ui = { dragging: false }, out = {}, { goal } = rig;
  // ---- starting positions
  const list = $("#poses"), picks = poses.map((q, i) => { const b = el(`<button type="button">${q.name}</button>`); b.onclick = () => pick(i); list.append(b); return b; });
  const mark = (i) => picks.forEach((b, k) => b.setAttribute("aria-pressed", k === i));
  const pick = (i) => { rig.start(i); mark(i); at = i; ring.fork = ring.rear = 0; fill(); picks[i].scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" }); };
  mark(at);
  const changed = () => mark(-1);

  // ---- travel gauges: the black seal slides up the gold tube and leaves the O-ring where it got to
  const ring = { fork: 0, rear: 0 };
  for (const [k, name, full] of [["fork", "Fork", FORK * 1000], ["rear", "Back wheel", REAR * 1000]]) {
    const g = el(`<div class="gauge"><label for="g-${k}">${name}</label><output></output><div class="tube"><i class="shaft"></i><i class="oring"></i><i class="seal"></i><input id="g-${k}" type="range" min="0" max="${full}" step="1"></div></div>`), input = g.querySelector("input");
    input.oninput = () => { goal[k] = +input.value; changed(); rig.wake(); }; $("#gauges").append(g); out[k] = { input, text: g.querySelector("output"), tube: g.querySelector(".tube") };
  }

  // ---- sliders
  const tabs = $("#tabs"), sheet = $("#sheet"), pages = {};
  for (const [name, items] of Object.entries(SLIDERS)) {
    const b = el(`<button type="button" role="tab" id="t-${name}" aria-controls="p-${name}">${name}</button>`), page = el(`<div role="tabpanel" id="p-${name}" aria-labelledby="t-${name}" hidden></div>`);
    b.onclick = () => show(b.getAttribute("aria-selected") === "true" && matchMedia("(max-width: 820px)").matches ? "" : name); tabs.append(b); sheet.append(page); pages[name] = [b, page];
    for (const [k, [label, lo, hi, step, read]] of Object.entries(items)) {
      const r = el(`<div class="slide"><label for="s-${k}">${label}</label><output></output><input id="s-${k}" type="range" min="${lo}" max="${hi}" step="${step}"></div>`), input = r.querySelector("input");
      input.oninput = () => { goal[k] = +input.value; changed(); rig.wake(); }; input.ondblclick = () => { goal[k] = poses[Math.max(at, 0)][k]; fill(); rig.wake(); }; page.append(r); out[k] = { input, text: r.querySelector("output"), read };
    }
  }
  const hands = el(`<fieldset class="hands"><legend>Hands</legend>${[[0, "Both on"], [1, "Left on seat"], [-1, "Right on seat"]].map(([v, t]) => `<label><input type="radio" name="hand" value="${v}"><span>${t}</span></label>`).join("")}</fieldset>`);
  hands.onchange = (e) => { goal.hand = +e.target.value; changed(); rig.now.hand = NaN; rig.set({ hand: goal.hand, look: goal.look + 1e-3 }); }; pages.Rider[1].append(hands);
  function show(name) { for (const [k, [b, page]] of Object.entries(pages)) { b.setAttribute("aria-selected", k === name); page.hidden = k !== name; } sheet.hidden = !name; document.body.classList.toggle("open", !!name); }
  show(matchMedia("(max-width: 820px)").matches ? "" : "Bike");

  $("#bounce").onclick = () => rig.bounce();
  $("#rain").onchange = (e) => rig.rain(e.target.checked); $("#person").onchange = (e) => { rig.person(e.target.checked); document.body.classList.toggle("alone", !e.target.checked); };
  $("#copy").onclick = async (e) => { const q = new URLSearchParams(); for (const k in LIMIT) q.set(k, +goal[k].toFixed(3)); q.set("curl", goal.curl); q.set("tilt", goal.tilt); if (goal.hand) q.set("hand", goal.hand); const url = `${location.origin}${location.pathname}?${q}`, b = e.currentTarget; try { await navigator.clipboard.writeText(url); b.textContent = "Link copied"; } catch { prompt("Copy this link", url); } setTimeout(() => (b.textContent = "Copy link to pose"), 1800); };

  function fill() { for (const k in out) { out[k].input.value = goal[k]; if (out[k].read) out[k].text.textContent = out[k].read(goal[k]); out[k].input.style.setProperty("--v", (goal[k] - LIMIT[k][1]) / (LIMIT[k][2] - LIMIT[k][1])); } hands.querySelector(`[value="${goal.hand}"]`).checked = true; }
  ui.show = (now, s) => {
    for (const [k, v, full] of [["fork", s.fork_, FORK], ["rear", s.rear_, REAR]]) { const t = v / full; ring[k] = Math.max(ring[k], t); out[k].tube.style.setProperty("--k", t); out[k].tube.style.setProperty("--r", ring[k]); }
    out.fork.text.textContent = `${Math.round(s.fork_ * 1000)} mm`; out.rear.text.innerHTML = `${Math.round(s.rear_ * 1000)} mm<span>, shock ${Math.round(s.shock * 1000)} mm</span>`; fill();
  };

  // ---- grab spots
  const layer = $("#grabs"), v = new Vector3(), seen = (q) => { v.copy(q).project(rig.camera); return [(v.x * .5 + .5) * layer.clientWidth, (-v.y * .5 + .5) * layer.clientHeight, v.z]; };
  const dots = GRAB.map(([spot, name, does]) => { const d = el(`<button type="button" class="grab" tabindex="-1" aria-hidden="true" data-spot="${spot}"><span>${name}</span></button>`); layer.append(d); hold(d, spot, does); return [d, spot]; });
  ui.place = () => { for (const [d, spot] of dots) { const [x, y, z] = seen(rig.spots[spot]); d.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; d.style.visibility = z < 1 ? "" : "hidden"; } };
  function hold(d, spot, does) {
    let from = null;
    d.onpointerdown = (e) => { if (e.button) return; d.setPointerCapture(e.pointerId); from = [e.clientX, e.clientY]; ui.dragging = true; d.classList.add("on"); e.preventDefault(); };
    d.onpointerup = d.onpointercancel = () => { from = null; ui.dragging = false; d.classList.remove("on"); };
    d.onpointermove = (e) => {
      if (!from) return; const dx = e.clientX - from[0], dy = e.clientY - from[1]; if (!dx && !dy) return; from = [e.clientX, e.clientY];
      const add = (k, by) => { goal[k] = clamp(goal[k] + by, LIMIT[k][1], LIMIT[k][2]); }, here = rig.spots[spot], a = seen(here);
      // along a line: how far the pointer moved the way that part slides
      const along = (dir, k, scale) => { const b = seen(here.clone().addScaledVector(dir, .1)), ux = b[0] - a[0], uy = b[1] - a[1], l = ux * ux + uy * uy; if (l > 4) add(k, ((dx * ux + dy * uy) / l) * .1 * scale); };
      if (does === "fork") along(rig.spots.forkWay.clone().transformDirection(rig.spots.rot), "fork", 1000);
      else if (does === "rear") along(new Vector3(0, 0, 1).transformDirection(rig.spots.rot), "rear", 1000);
      else if (does === "post") along(new Vector3(0, 0, -1).transformDirection(rig.spots.rot), "post", 1000);
      else if (does === "head") { add("look", dy * .3); add("turn", dx * .35 * (rig.camera.position.y > here.y ? 1 : -1)); }
      else {
        // try a small change of each number, see where the spot goes on screen, and mix them to follow the pointer
        const J = does.map((k) => { const w = (LIMIT[k][2] - LIMIT[k][1]) * (k === "side" || k === "twist" ? .2 : .5), b = seen(rig.probe(k, w * .04, spot)); return [((b[0] - a[0]) / .04), ((b[1] - a[1]) / .04), w]; }), c = rig.probe(null, 0, spot), o = seen(c); J.forEach((j) => { j[0] -= (o[0] - a[0]) / .04; j[1] -= (o[1] - a[1]) / .04; });
        const damp = 900; let p = damp, q = 0, r = damp; for (const [x, y] of J) { p += x * x; q += x * y; r += y * y; } const det = p * r - q * q, l = (r * dx - q * dy) / det, m = (p * dy - q * dx) / det;
        J.forEach(([x, y, w], i) => add(does[i], clamp((x * l + y * m) * w, -w * .25, w * .25)));
      }
      changed(); fill(); rig.wake();
    };
  }
  picks[at].scrollIntoView({ block: "nearest", inline: "center" }); fill(); return ui;
}
