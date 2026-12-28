// The rider's skeleton. Hands and feet are given; everything between follows, the same way as pose() in rider/rider.py.
import { Matrix4, Quaternion, Vector3 } from "three";

const RAD = Math.PI / 180, V = (x, y, z) => new Vector3(x, y, z), X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);
const spin = (axis, deg) => new Matrix4().makeRotationAxis(axis, deg * RAD);
const mul = (...m) => m.reduce((a, b) => a.multiply(b), new Matrix4());
const on = (m, v) => v.clone().applyMatrix4(m);
const inv = (m) => m.clone().transpose();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t;
const PALM = [.103, .038], REACH = .985;
// Axes from a direction and a rough normal.
function frame(d, n) { const a = d.clone().normalize(), b = n.clone().addScaledVector(a, -n.dot(a)).normalize(); return new Matrix4().makeBasis(a, b, a.clone().cross(b)); }
function twoBone(h, t, l1, l2, pole) {
  const e = t.clone().sub(h), L = Math.min(e.length(), (l1 + l2) * .997); e.normalize();
  const a = (l1 * l1 - l2 * l2 + L * L) / (2 * L), p = pole.clone().addScaledVector(e, -pole.dot(e)).normalize();
  return [h.clone().addScaledVector(e, a).addScaledVector(p, Math.sqrt(Math.max(l1 * l1 - a * a, 0))), h.clone().addScaledVector(e, L)];
}

export class Body {
  constructor(file) {
    this.bones = file.bones.map((b) => ({ ...b, head: V(...b.head), tail: V(...b.tail), R0: new Matrix4().set(b.R[0], b.R[1], b.R[2], 0, b.R[3], b.R[4], b.R[5], 0, b.R[6], b.R[7], b.R[8], 0, 0, 0, 0, 1), P0: V(...b.P) }));
    this.at = Object.fromEntries(this.bones.map((b, i) => [b.name, i]));
    this.J = Object.fromEntries(Object.entries(file.joints).map(([k, v]) => [k, V(...v)]));
    this.R = this.bones.map(() => new Matrix4()); this.P = this.bones.map(() => V(0, 0, 0));
    this.hipmid = this.J["upperleg01.L"].clone().add(this.J["upperleg01.R"]).multiplyScalar(.5);
    // parents first; `rest` undoes the pose the clothes were sewn in
    this.order = []; const walk = (i) => { if (i < 0 || this.order.includes(i)) return; walk(this.bones[i].parent); this.order.push(i); }; this.bones.forEach((_, i) => walk(i));
    this.undo = this.bones.map((b) => new Matrix4().makeTranslation(-b.P0.x, -b.P0.y, -b.P0.z).premultiply(inv(b.R0)));
    this.grip = this.bones.map((b) => { const m = /^finger.*(\.[LR])$/.exec(b.name); return m && mul(inv(this.bones[this.at["wrist" + m[1]]].R0), b.R0); });
    this.size = {};
    for (const s of [".L", ".R"]) {
      const h = (n) => this.bones[this.at[n + s]].head;
      this.size[s] = { arm: [h("upperarm01").distanceTo(h("lowerarm01")), h("lowerarm01").distanceTo(h("wrist"))], leg: [h("upperleg01").distanceTo(h("lowerleg01")), h("lowerleg01").distanceTo(h("foot"))] };
    }
  }
  head(n) { return this.bones[this.at[n]].head; }
  // Work out every bone's place from its turn. `set` holds the turns that are decided; the rest follow their parent.
  chain(set, root, only) {
    for (const i of this.order) {
      const b = this.bones[i]; if (only && !only.has(b.name)) continue;
      if (b.parent < 0) { this.R[i].copy(set.root); this.P[i].copy(root).add(on(set.root, b.head.clone().sub(this.hipmid))); continue; }
      this.R[i].copy(set[b.name] ?? this.R[b.parent]);
      this.P[i].copy(b.head).sub(this.bones[b.parent].head).applyMatrix4(this.R[b.parent]).add(this.P[b.parent]);
    }
  }
  spot(n) { return this.P[this.at[n]]; }

  /* world: the rider's own upright frame. hips, grips, pedals: points. bar: right grip to left grip, one for each hand.
     feet: each foot's turn. chest: how far the back leans forward, in degrees from upright. */
  pose(o) {
    const { world, hips, grips, bars, pedals, feet, up = [Z, Z], chest = 60, lean = null, curl = 1, twist = 0, tilt = 0, look = 34, turnHead = 5, elbowOut = 1.1, elbowUp = .25, kneeOut = [.3, .3], open = [0, 0], hold = null } = o;
    const F = on(world, X), L = on(world, Y), U = on(world, Z), sides = [".L", ".R"], J = this.J, root = hips.clone(), set = {}, SPINE = ["root", "spine05", "spine04", "spine03", "spine02", "spine01"];
    const ankles = pedals.map((p, k) => { const a0 = J["foot" + sides[k]], sole = V(a0.x + .088, a0.y, -.020); return p.clone().addScaledVector(up[k], .0125).add(on(feet[k], a0.clone().sub(sole))); });
    let tw = twist, ti = tilt;
    const torso = (phi) => {
      const off = lean ? [55, 63, 72, 80, 85, 85].map((a) => a - 72) : [-17, -9, 0, 8, 13, 13], top = phi + 13 * curl, share = [.0, .2, .45, .7, .9, 1];
      SPINE.forEach((b, i) => { set[b] = mul(world, spin(Z, tw * share[i]), spin(X, ti * share[i]), spin(Y, phi + off[i] * curl)); });
      [.157, .392, .647].forEach((t, i) => { set["neck0" + (i + 1)] = mul(world, spin(Z, mix(tw, turnHead, t)), spin(X, ti * (1 - t)), spin(Y, mix(top, look, t))); });
      set.head = mul(world, spin(Z, turnHead), spin(Y, look));
      sides.forEach((s, k) => { const y = k ? -1 : 1; set["clavicle" + s] = mul(world, spin(Z, -y * 10), spin(X, y * 4), spin(Y, 9), inv(world), set.spine01); });
    };
    const quick = new Set([...SPINE, "clavicle.L", "clavicle.R", "upperarm01.L", "upperarm01.R"]);
    // Where the wrist sits for a hand coming at the bar from `fwd`. It only rolls so far round the bar from how it was sewn.
    const wristFrom = (k, fwd, lim) => {
      const y = k ? -1 : 1, k1 = bars[k].clone().normalize().multiplyScalar(y), n0 = o.ahead?.[k]; let a1 = fwd.clone().addScaledVector(k1, -fwd.dot(k1)).normalize();
      if (n0) { const ang = Math.atan2(k1.dot(n0.clone().cross(a1)), n0.dot(a1)); if (Math.abs(ang) > lim) a1 = n0.clone().applyAxisAngle(k1, clamp(ang, -lim, lim)); }
      const pn = a1.clone().cross(k1).multiplyScalar(-y); return { a1, k1, wrist: grips[k].clone().addScaledVector(a1, -PALM[0]).addScaledVector(pn, -PALM[1]) };
    };
    const ROLL = .7, reach = (phi) => { torso(phi); this.chain(set, root, quick); return sides.map((s, k) => { const sh = this.spot("upperarm01" + s); return wristFrom(k, grips[k].clone().sub(sh).normalize(), ROLL).wrist.distanceTo(sh); }); };
    const arm = this.size[".L"].arm[0] + this.size[".L"].arm[1], most = arm * .975, least = .20, main = hold ? (hold === "L" ? 1 : 0) : -1;
    let phi = lean ?? chest;
    /* Hands and feet stay where they belong. If a limb would have to stretch or fold too far, move the hips, back and shoulders
       by the least that fixes it: damped least squares on how far over the limit each limb is. */
    const over = (l, near, far) => (l > far ? l - far : l < near ? l - near : 0);
    const errors = () => {
      const arms = reach(phi).map((l, k) => (main < 0 || k === main ? over(l, least, most) : over(l, .15, most)));
      return arms.concat(sides.map((s, i) => { const [a, b] = this.size[s].leg; return over(root.clone().add(on(set.root, J["upperleg01" + s].clone().sub(this.hipmid))).distanceTo(ankles[i]), Math.abs(a - b) + .17, (a + b) * REACH); }));
    };
    const free = [[(d) => { phi += d; }, 28], [(d) => { tw += d; }, 26], [(d) => { ti += d; }, 20], [(d) => { root.x += d; }, .16], [(d) => { root.y += d; }, .16], [(d) => { root.z += d; }, .16]].slice(lean === null ? 0 : 3);
    for (let round = 0; round < 18; round++) {
      const e = errors(); if (Math.max(...e.map(Math.abs)) < 4e-4) break;
      const Jt = free.map(([move, size]) => { move(size * .01); const q = errors(); move(-size * .01); return q.map((v, i) => (v - e[i]) / .01); });
      // (J Jt + damping) y = e, then each number moves by -Jt y
      const A = e.map((v, i) => [...e.map((_, j) => Jt.reduce((t, c) => t + c[i] * c[j], 0) + (i === j ? 2e-4 : 0)), v]);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if (j !== i) { const f = A[j][i] / A[i][i]; for (let k = i; k < 5; k++) A[j][k] -= f * A[i][k]; }
      free.forEach(([move, size], c) => move(size * clamp(-Jt[c].reduce((t, v, i) => t + v * (A[i][4] / A[i][i]), 0), -.5, .5)));
    }
    torso(phi); this.chain(set, root);
    const miss = [];
    sides.forEach((s, k) => {
      const y = k ? -1 : 1, hip = this.spot("upperleg01" + s), [l1, l2] = this.size[s].leg, ankle = ankles[k];
      const d1 = this.head("lowerleg01" + s).clone().sub(this.head("upperleg01" + s)), d2 = this.head("foot" + s).clone().sub(this.head("lowerleg01" + s)), back = V(-1, 0, 0);
      const [knee, end] = twoBone(hip, ankle, l1, l2, F.clone().addScaledVector(U, .35).addScaledVector(L, y * kneeOut[k])), n = knee.clone().sub(hip).cross(end.clone().sub(knee));
      set["upperleg01" + s] = set["upperleg02" + s] = frame(knee.clone().sub(hip), n).multiply(inv(frame(d1, d1.clone().cross(back))));
      set["lowerleg01" + s] = set["lowerleg02" + s] = frame(end.clone().sub(knee), n).multiply(inv(frame(d2, d2.clone().cross(back))));
      set["foot" + s] = feet[k];
      miss.push(end.distanceTo(ankle));
      const sh = this.spot("upperarm01" + s), w0 = J["wrist" + s], e0 = this.head("lowerarm01" + s), [a1l, a2l] = this.size[s].arm, a0 = J["finger3-1" + s].clone().sub(w0), k0 = J["finger5-1" + s].clone().sub(J["finger2-1" + s]);
      const from = grips[k].clone().sub(sh).normalize(), pole = L.clone().multiplyScalar(y * elbowOut).addScaledVector(U, elbowUp).addScaledVector(F, -.25); let a1, k1, elbow, stop, wrist;
      for (const lim of [ROLL, 1.1, 1.6, 2.4, 3.2]) {               // roll the wrist further only if the arm can't reach otherwise
        let fwd = from.clone();
        for (let r = 0; r < 12; r++) {
          ({ a1, k1, wrist } = wristFrom(k, fwd, lim));
          [elbow, stop] = twoBone(sh, wrist, a1l, a2l, pole);
          fwd = stop.clone().sub(elbow).normalize().multiplyScalar(.75).add(F.clone().multiplyScalar(.9).addScaledVector(U, -.45).normalize().multiplyScalar(.25)).normalize();
        }
        if (stop.distanceTo(wrist) < .004) break;
      }
      const u1 = e0.clone().sub(this.head("upperarm01" + s)), u2 = w0.clone().sub(e0), m = elbow.clone().sub(sh).cross(stop.clone().sub(elbow));
      set["upperarm01" + s] = set["upperarm02" + s] = frame(elbow.clone().sub(sh), m).multiply(inv(frame(u1, u1.clone().cross(X))));
      const fore = frame(stop.clone().sub(elbow), m).multiply(inv(frame(u2, u2.clone().cross(X)))), hand = frame(a1, k1).multiply(inv(frame(a0, k0)));
      const q = new Quaternion().setFromRotationMatrix(hand).multiply(new Quaternion().setFromRotationMatrix(fore).invert()), along = stop.clone().sub(elbow).normalize();
      let roll = 2 * Math.atan2(q.x * along.x + q.y * along.y + q.z * along.z, q.w); roll = ((roll + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
      const about = (t) => new Matrix4().makeRotationAxis(along, roll * t).multiply(fore);
      set["lowerarm01" + s] = about(.18); set["lowerarm02" + s] = about(.55); set["wrist" + s] = hand;
      const flat = new Quaternion();
      this.bones.forEach((b, i) => { if (this.grip[i] && b.name.endsWith(s)) set[b.name] = hand.clone().multiply(new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromRotationMatrix(this.grip[i]).slerp(flat, open[k]))); });
      miss.push(stop.distanceTo(wrist)); this["elbow" + s] = elbow; this["knee" + s] = knee; this["ahead" + s] = a1;
    });
    this.chain(set, root); this.phi = phi; this.root = root; this.miss = miss;
    return this;
  }
  // What each bone does to the clothes as sewn.
  skin(out) { this.bones.forEach((_, i) => out[i].copy(this.R[i]).setPosition(this.P[i]).multiply(this.undo[i])); return out; }
}
