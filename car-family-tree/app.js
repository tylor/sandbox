import { FAMILIES } from "./cars.js"; import { PHOTOS } from "./photos.js";
const $ = (q) => document.querySelector(q), NOW = 2026.9, FROM = 1937, TO = 2034, WORD = { built: "Built from", next: "Took over from", idea: "Inspired by" };
const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const all = new Map(), kids = new Map(); FAMILIES.forEach(([title, , cars], f) => cars.forEach(([id, name, from, to, lane, page, links, note]) => all.set(id, { id, name, from, to, lane, page, links: links.map((l) => l.split(":")), note, f }))); for (const c of all.values()) for (const [k, p] of c.links) { if (!all.has(p)) throw new Error("no parent " + p); if (!kids.has(p)) kids.set(p, []); kids.get(p).push([k, c.id]); }
const slug = (t) => t.toLowerCase().replace(/[^a-z]+/g, "-"), maps = [];
FAMILIES.forEach(([title, words], f) => {
  const inner = make("div", { className: "in" }), map = make("div", { className: "map" }, inner), s = make("section", { id: slug(title) }, make("h2", { textContent: title })); if (words) s.append(make("p", { textContent: words })); s.append(map); $("main").append(s); $("#jump").append(make("a", { href: "#" + slug(title), textContent: title.replace(/^The /, "").replace(/^./, (c) => c.toUpperCase()) }));
  const cars = [...all.values()].filter((c) => c.f === f), buttons = new Map();
  for (const c of cars) { const p = PHOTOS[c.id], b = make("button", { type: "button", className: "car" }); b.dataset.id = c.id; b.append(p ? make("img", { src: `photos/${c.id}.webp`, alt: "", loading: "lazy", width: 330, height: 220 }) : make("i"), make("span", {}, c.name, make("small", { textContent: c.from }))); b.setAttribute("aria-pressed", "false"); b.setAttribute("aria-label", `${c.name}, ${c.from}`); b.onclick = () => pick(picked === c.id ? null : c.id); inner.append(b); buttons.set(c.id, b); }
  maps.push({ map, inner, cars, buttons });
});
let picked = null, W = 0;
function lay() {
  const w = document.documentElement.clientWidth; if (w === W) return; W = w; const pad = w > 860 ? 48 : 35, px = Math.max((w - pad) / (TO - FROM), 13), pw = Math.round(px * 7.05), ph = Math.round(pw * 2 / 3), step = ph + 68, top = 30;
  for (const { map, inner, cars, buttons } of maps) {
    const lanes = Math.max(...cars.map((c) => c.lane)) + 1, X = (y) => (y - FROM) * px, Y = (c) => top + c.lane * step + ph + 8, ns = "http://www.w3.org/2000/svg"; inner.style.width = X(TO) + "px"; inner.style.height = top + lanes * step + 4 + "px"; inner.querySelector("svg")?.remove(); inner.querySelectorAll(".year").forEach((e) => e.remove());
    let g = "", first = Math.min(...cars.map((c) => c.from)); for (let y = 1940; y <= 2030; y += 10) { g += `<path class="grid" d="M${X(y)} 0V${top + lanes * step}"/>`; const t = make("div", { className: "year", textContent: y }); t.style.left = X(y) + "px"; inner.append(t); }
    const back = [], front = [], over = [], dots = [], both = (cls, d) => (cls === "idea" ? `<path class="road idea" d="${d}"/>` : `<path class="case ${cls}" d="${d}"/><path class="road ${cls}" d="${d}"/>`);
    for (const c of cars) { const end = X(c.to ? Math.min(c.to, NOW) : NOW); front.push(`<g data-id="${c.id}">${both("life", `M${X(c.from)} ${Y(c)}H${Math.max(end, X(c.from) + 6)}`)}</g>`); dots.push(`<g data-id="${c.id}"><circle class="dot" cx="${X(c.from)}" cy="${Y(c)}" r="6"/></g>`);
      for (const [k, p] of c.links) { const a = all.get(p), x1 = X(c.from), y0 = Y(a), y1 = Y(c), off = X(Math.min(a.to || NOW, NOW)); let d; if (a.lane === c.lane) { d = `M${Math.min(off, x1 - 34)} ${y0}H${x1}`; } else { const down = Math.sign(y1 - y0), r = 14, x = Math.max(x1 - 16 - (k === "idea" ? 9 : k === "next" ? 0 : 0), X(a.from) + 2), s = Math.max(Math.min(off, x - r), X(a.from)); d = `M${s} ${y0}H${Math.max(x - r, X(a.from))}Q${x} ${y0} ${x} ${y0 + r * down}V${y1 - r * down}Q${x} ${y1} ${Math.min(x + r, x1)} ${y1}H${x1}`; } (a.lane === c.lane ? over : back).push(`<g data-link="${p} ${c.id}">${both(k, d)}</g>`); }
      const b = buttons.get(c.id); b.style.cssText = `left:${X(c.from)}px;top:${Y(c) - ph - 8}px;width:${pw}px;height:${ph}px`; }
    const svg = document.createElementNS(ns, "svg"); svg.setAttribute("width", X(TO)); svg.setAttribute("height", top + lanes * step); svg.innerHTML = g + back.join("") + front.join("") + over.join("") + dots.join(""); inner.prepend(svg); if (map.scrollWidth > map.clientWidth) map.scrollLeft = X(first) - 26;
  }
  if (picked) glow();
}
const reach = (id, next, got = new Set()) => { for (const n of next(id)) if (!got.has(n)) { got.add(n); reach(n, next, got); } return got; };
function glow() {
  const kin = picked && new Set([picked, ...reach(picked, (i) => all.get(i).links.map((l) => l[1])), ...reach(picked, (i) => (kids.get(i) ?? []).map((l) => l[1]))]), f = picked && all.get(picked).f;
  maps.forEach(({ map, buttons, inner }, i) => { map.classList.toggle("picked", !!picked && i === f); for (const [id, b] of buttons) { b.setAttribute("aria-pressed", id === picked); b.classList.toggle("kin", !!kin?.has(id)); } inner.querySelectorAll("svg g").forEach((g) => { const ids = (g.dataset.id ?? g.dataset.link).split(" "); g.classList.toggle("kin", !!kin && ids.every((x) => kin.has(x))); }); });
}
function pick(id) {
  picked = id; glow(); const card = $("#card"); card.hidden = !id; if (!id) return; const c = all.get(id), p = PHOTOS[id], close = make("button", { type: "button", textContent: "×", onclick: () => { const b = document.querySelector(`[data-id="${id}"].car`); pick(null); b.focus({ preventScroll: true }); } }); close.setAttribute("aria-label", "Close");
  const list = make("ul"); for (const [k, q] of c.links) list.append(make("li", { textContent: `${WORD[k]} the ${all.get(q).name.replace(/^The /, "")}` }));
  const box = make("div", {}, make("h3", { textContent: c.name }), make("p", { textContent: c.to ? `${c.from} to ${c.to}` : `Since ${c.from}` })); if (c.links.length) box.append(list); if (c.note) box.append(make("p", { textContent: c.note }));
  const links = make("p", { className: "links" }, make("a", { href: "https://en.wikipedia.org/wiki/" + c.page, textContent: "Wikipedia" })); if (p) links.append(make("a", { href: p[0], textContent: "Photo by " + p[1] })); box.append(links); card.replaceChildren(...(p ? [make("img", { src: `photos/${id}.webp`, alt: c.name })] : []), box, close);
}
addEventListener("keydown", (e) => { if (e.key === "Escape" && picked) pick(null); }); new ResizeObserver(lay).observe(document.documentElement); lay();
Object.assign(window, { pick, all, ready: true });
