// The bike's real pivots, solved for any amount of travel. The same sums as Rig.pose in bike/bike.py.
import { Matrix4, Vector3 } from "three";

export const FORK = .170, REAR = .170;                       // metres of wheel travel
const Y = new Vector3(0, 1, 0), RAD = Math.PI / 180;
const T = (v) => new Matrix4().makeTranslation(v.x, v.y, v.z);
export const about = (at, deg, axis = Y) => T(at).multiply(new Matrix4().makeRotationAxis(axis, deg * RAD)).multiply(T(at.clone().negate()));

// Where two circles in the bike's side view cross, on the side nearest to `near`.
function meet(a, ra, b, rb, near) {
  const d = b.clone().sub(a), l = d.length(), k = (ra * ra - rb * rb + l * l) / (2 * l), h = Math.sqrt(Math.max(ra * ra - k * k, 0)), e = d.divideScalar(l);
  const o = new Vector3(-e.z, 0, e.x), m = a.clone().addScaledVector(e, k), p = m.clone().addScaledVector(o, h), q = m.addScaledVector(o, -h);
  return p.distanceTo(near) < q.distanceTo(near) ? p : q;
}
// The move that takes the resting bar a0-b0 on to a1-b1.
function carry(a0, b0, a1, b1) {
  const an = Math.atan2(b0.z - a0.z, b0.x - a0.x) - Math.atan2(b1.z - a1.z, b1.x - a1.x);
  return T(a1).multiply(new Matrix4().makeRotationAxis(Y, an)).multiply(T(a0.clone().negate()));
}

export class Linkage {
  constructor(points) {
    this.p = Object.fromEntries(Object.entries(points).map(([k, v]) => [k, new Vector3(...v)]));
    const p = this.p, d = (a, b) => p[a].distanceTo(p[b]);
    this.len = { stay: d("STAY", "HORST"), link: d("STAY", "LINK"), arm: d("ARM", "STAY"), rock: d("ARM", "ROCK"), shock: d("SHOCK", "FOOT") };
    // travel against chainstay angle, once, so each frame only looks it up
    this.curve = [];
    for (let deg = 0; deg <= 36; deg += .25) { const b = this.back(deg); this.curve.push([p.REAR.clone().applyMatrix4(b.seatstay).z - p.REAR.z, deg]); if (this.curve.at(-1)[0] > REAR + .01) break; }
    this.stroke = this.pose({ rear: REAR }).shock;
  }
  back(deg) {
    const p = this.p, swing = about(p.MAIN, deg), horst = p.HORST.clone().applyMatrix4(swing), stay = meet(horst, this.len.stay, p.LINK, this.len.link, p.STAY);
    return { chainstay: swing, seatstay: carry(p.HORST, p.STAY, horst, stay), stay };
  }
  pose({ fork = 0, rear = 0, steer = 0, crank = 0, post = 0, pedals = [0, 0], wheels = [0, 0] }) {
    const p = this.p, m = { frame: new Matrix4() }, c = this.curve;
    m.post = T(p.UP.clone().multiplyScalar(-post));
    m.steer = about(p.STEER_LOW, steer, p.DOWN.clone().negate());
    m.lower = m.steer.clone().multiply(T(p.DOWN.clone().multiplyScalar(-fork)));
    m.fwheel = m.lower.clone().multiply(about(p.FRONT, wheels[0]));
    let i = 1; while (i < c.length - 1 && c[i][0] < rear) i++;
    const t = (rear - c[i - 1][0]) / (c[i][0] - c[i - 1][0]), b = this.back(c[i - 1][1] + (c[i][1] - c[i - 1][1]) * t);
    m.chainstay = b.chainstay; m.seatstay = b.seatstay;
    m.rwheel = b.seatstay.clone().multiply(about(p.REAR, wheels[1]));
    m.link = carry(p.LINK, p.STAY, p.LINK, b.stay);
    const arm = meet(b.stay, this.len.arm, p.ROCK, this.len.rock, b.stay.clone().add(new Vector3(.05, 0, .06)));
    m.coupler = carry(p.STAY, p.ARM, b.stay, arm);
    m.rocker = carry(p.ROCK, p.ARM, p.ROCK, arm);
    const eye = p.SHOCK.clone().applyMatrix4(m.rocker);
    m.shock = carry(p.SHOCK, p.FOOT, eye, p.FOOT);
    m.can = carry(p.FOOT, p.SHOCK, p.FOOT, eye);
    m.crank = about(p.BB, crank);
    ["PL", "PR"].forEach((e, k) => { const at = p[e].clone().applyMatrix4(m.crank); m[k ? "pedalR" : "pedalL"] = T(at.sub(p[e])).multiply(about(p[e], pedals[k])); });
    m.shock.travel = this.len.shock - eye.distanceTo(p.FOOT);
    return { m, shock: m.shock.travel };
  }
}

// The chain's loop over the cassette, chainring and the two jockey wheels: evenly spaced links as [x, z, angle].
export function chainLoop(p, stay, count = 126, slide = 0) {
  const P = .0127, r = (t) => (P * t) / (2 * Math.PI), at = (x, z) => new Vector3(p.REAR.x + x, 0, p.REAR.z + z).applyMatrix4(stay);
  const q = [[at(0, 0), P / (2 * Math.sin(Math.PI / 21)), 1], [p.BB, r(32), 1], [at(-.022, -.195), r(14), 1], [at(.041, -.113), r(12), -1]], joins = [], pts = [];
  for (let i = 0; i < 4; i++) {
    const [a, ra, da] = q[i], [b, rb, db] = q[(i + 1) % 4], dx = b.x - a.x, dz = b.z - a.z, th = Math.atan2(dz, dx), off = Math.asin(Math.max(-1, Math.min(1, (da * ra - db * rb) / Math.hypot(dx, dz))));
    const nx = Math.cos(th + Math.PI / 2 - off), nz = Math.sin(th + Math.PI / 2 - off);
    joins.push([[a.x + nx * ra * da, a.z + nz * ra * da], [b.x + nx * rb * db, b.z + nz * rb * db]]);
  }
  const turn = (v) => ((v % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  for (let i = 0; i < 4; i++) {
    const [c, rad, d] = q[i], s = joins[(i + 3) % 4][1], e = joins[i][0], a0 = Math.atan2(s[1] - c.z, s[0] - c.x), a1 = Math.atan2(e[1] - c.z, e[0] - c.x), sweep = d > 0 ? turn(a0 - a1) : -turn(a1 - a0), k = Math.max(2, Math.floor((Math.abs(sweep) * rad) / .003));
    for (let j = 0; j <= k; j++) pts.push([c.x + rad * Math.cos(a0 - (sweep * j) / k), c.z + rad * Math.sin(a0 - (sweep * j) / k)]);
  }
  pts.push(pts[0]);
  const s = [0]; for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = s.at(-1), step = total / count, out = [];
  let j = 0; const shift = ((slide % (2 * step)) + 2 * step) % (2 * step);
  for (let i = 0; i < count; i++) {
    const want = (i * step + shift) % total; if (want < s[j]) j = 0; while (s[j + 1] < want) j++;
    const t = (want - s[j]) / Math.max(s[j + 1] - s[j], 1e-9); out.push([pts[j][0] + (pts[j + 1][0] - pts[j][0]) * t, pts[j][1] + (pts[j + 1][1] - pts[j][1]) * t]);
  }
  return out.map((a, i) => { const b = out[(i + 1) % count]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.atan2(b[1] - a[1], b[0] - a[0])]; });
}
