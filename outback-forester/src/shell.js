// A car's body from a page of numbers. Every car gets the same grid of points, so any one can turn into any other.
// Metres. x: ahead of the front axle, y: out from the middle (one half; the other is its mirror), z: up from the road.
export const NU = 260, NL = 64, NG = 40, NC = 14;               // points round the car, up the body, up the windows, in from the edge to the middle
const mix = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// A smooth line through [position, value] pairs that never overshoots them.
export function line(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0]), n = p.length, d = [], m = [];
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i]));
  return (x) => {
    if (x <= p[0][0]) return p[0][1]; if (x >= p[n - 1][0]) return p[n - 1][1];
    let i = 0; while (x > p[i + 1][0]) i++;
    const h = p[i + 1][0] - p[i][0], t = (x - p[i][0]) / h, a = t * t, b = a * t;
    return (2 * b - 3 * a + 1) * p[i][1] + (b - 2 * a + t) * h * m[i] + (-2 * b + 3 * a) * p[i + 1][1] + (b - a) * h * m[i + 1];
  };
}
/* Round the car at one height, from the middle of the nose (u = 0) to the middle of the tail (u = 1).
   Each end is a rounded box: deep is how far back the corner reaches, square how boxy it is, bow how much the flat part curves. */
const FRONT = .30, REAR = .72;
function round(u, front, back, wide, f, r, waist) {
  if (u <= FRONT || u >= REAR) {
    const [t, end, s, c] = u <= FRONT ? [u / FRONT, front, -1, f] : [(1 - u) / (1 - REAR), back, 1, r], a = t * Math.PI / 2, e = 2 / c.square, x = 1 - Math.pow(Math.max(Math.cos(a), 0), e), y = Math.pow(Math.sin(a), e);
    const w = wide(end + s * c.deep); return [end + s * (x * (c.deep - c.bow) + c.bow * y * y), y * w];
  }
  const x = mix(front - f.deep, back + r.deep, (u - FRONT) / (REAR - FRONT)); return [x, wide(x)];
}
export function shell(c) {
  const P = new Float32Array(NU * (NL + NG + NC * 2) * 3), top = line(c.top), low = line(c.low), nose = line(c.nose), tail = line(c.tail), side = line(c.side), pinch = line(c.pinch ?? [[-9, 1], [9, 1]]), roof = line(c.roof), belt = line(c.belt), ws = line(c.screen), rg = line(c.gate), gs = line(c.house), gp = line(c.housePinch ?? [[-9, 1], [9, 1]]);
  let o = 0; const put = (x, y, z) => { P[o++] = x; P[o++] = y; P[o++] = z; }, at = (r, i) => { const k = (r * NU + i) * 3; return [P[k], P[k + 1], P[k + 2]]; };
  // up the sides: sill to shoulder
  for (let j = 0; j < NL; j++) for (let i = 0; i < NU; i++) {
    const u = i / (NU - 1), v = j / (NL - 1); let z = mix(.3, 1, v), x = 0, y = 0;
    for (let k = 0; k < 4; k++) { [x, y] = round(u, c.ahead - nose(z), -c.wb - c.behind + tail(z), (q) => side(z) * pinch(q), c.front, c.rear); z = mix(low(x), top(x), v); }
    const d = Math.min(Math.hypot(x, z - .36), Math.hypot(x + c.wb, z - .36)), f = clamp((.66 - d) / .22, 0, 1); put(x, y + .016 * f * f * (3 - 2 * f) * clamp((y - .75) / .1, 0, 1), z); // the body swells round the wheels
  }
  // the bonnet and the shelf the windows stand on
  for (let j = 0; j < NC; j++) for (let i = 0; i < NU; i++) {
    const [x, y, z] = at(NL - 1, i), t = j / (NC - 1), k = Math.sin(t * Math.PI / 2), xm = clamp(x, -c.wb - c.behind + .1, c.ahead - .02), far = clamp((x - c.crownFrom) / .25, 0, 1);
    put(x + (xm - x) * k, y * (1 - k), z + c.crown * far * clamp(y / .7, 0, 1) * (1 - (1 - k) ** 2.2));
  }
  // the windows, belt to roof edge
  for (let j = 0; j < NG; j++) for (let i = 0; i < NU; i++) {
    const u = i / (NU - 1), v = j / (NG - 1); let z = mix(1.1, 1.6, v), x = 0, y = 0;
    for (let k = 0; k < 4; k++) { [x, y] = round(u, ws(v), rg(v), (q) => gs(v) * gp(q), c.screenEnd, c.gateEnd); z = mix(belt(x) - .015, roof(x) - c.eave * clamp(y / .5, 0, 1) ** 2, v); }
    put(x, y, z);
  }
  for (let j = 0; j < NC; j++) for (let i = 0; i < NU; i++) {
    const [x, y, z] = at(NL + NC + NG - 1, i), t = j / (NC - 1), k = Math.sin(t * Math.PI / 2), h = roof(x);
    put(x, y * (1 - k), mix(z, h, 1 - (1 - k) ** 4));
  }
  return P;
}
export const ROWS = NL + NC + NG + NC;
// Triangles, the same for every car. Each block of rows is its own sheet.
export function sheets() {
  const idx = []; let r0 = 0;
  for (const n of [NL, NC, NG, NC]) { for (let j = r0; j < r0 + n - 1; j++) for (let i = 0; i < NU - 1; i++) { const a = j * NU + i, b = a + 1, c = a + NU, d = c + 1; idx.push(a, b, d, a, d, c); } r0 += n; }
  return new Uint32Array(idx);
}
