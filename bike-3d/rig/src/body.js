// The rider's skeleton. Hands and feet are given; everything between follows, the same way as pose() in rider/rider.py.
import { Matrix4, Quaternion, Vector3 } from "three";

const RAD = Math.PI / 180, V = (x, y, z) => new Vector3(x, y, z), X = V(1, 0, 0), Y = V(0, 1, 0), Z = V(0, 0, 1);
const spin = (axis, deg) => new Matrix4().makeRotationAxis(axis, deg * RAD);
const mul = (...m) => m.reduce((a, b) => a.multiply(b), new Matrix4());
const on = (m, v) => v.clone().applyMatrix4(m);
const inv = (m) => m.clone().transpose();
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t;
// The torso as sewn, clothes and all: slices from hips to shoulders. [bone, forward and up from it, half its depth, half its width]
const TRUNK = [["root", .115, .0, .11, .155], ["spine04", .09, .03, .115, .15], ["spine03", .075, .10, .125, .155], ["spine02", .09, .15, .14, .15], ["spine01", .06, .10, .125, .14]];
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
  // A limb's twist builds up along it, or the cloth wrings at the shoulder or hip. `full` is the turn at the far end; f1 and f2 are the shares for the two halves.
  wring(set, limb, s, trunk, full, f1, f2) {
    const a = this.bones[this.at[limb + "01" + s]], t = this.bones[this.at[trunk]], d0 = this.bones[this.at[limb.replace("upper", "lower") + "01" + s]].head.clone().sub(a.head).normalize();
    const carried = mul(set[trunk], inv(t.R0), a.R0), way = on(full, d0), swing = new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(on(carried, d0).normalize(), way.clone().normalize())).multiply(carried);
    const q = new Quaternion().setFromRotationMatrix(mul(full, inv(swing))); let turn = 2 * Math.atan2(q.x * way.x + q.y * way.y + q.z * way.z, q.w); turn = Math.atan2(Math.sin(turn), Math.cos(turn)); way.normalize();
    set[limb + "01" + s] = new Matrix4().makeRotationAxis(way, turn * (f1 - 1)).multiply(full); set[limb + "02" + s] = new Matrix4().makeRotationAxis(way, turn * (f2 - 1)).multiply(full);
  }
  spot(n) { return this.P[this.at[n]]; }

  /* world: the rider's own upright frame. hips, grips, pedals: points. bar: right grip to left grip, one for each hand.
     feet: each foot's turn. chest: how far the back leans forward, in degrees from upright. */
  pose(o) {
    const { world, hips, grips, bars, pedals, feet, up = [Z, Z], chest = 60, lean = null, curl = 1, twist = 0, tilt = 0, look = 34, turnHead = 5, elbowOut = 1.1, elbowUp = .25, kneeOut = [.3, .3], open = [0, 0], hold = null } = o;
    const F = on(world, X), L = on(world, Y), U = on(world, Z), sides = [".L", ".R"], J = this.J, root = hips.clone(), set = {}, SPINE = ["root", "spine05", "spine04", "spine03", "spine02", "spine01"];
    const ankles = pedals.map((p, k) => { const a0 = J["foot" + sides[k]], sole = V(a0.x + .088, a0.y, -.020); return p.clone().addScaledVector(up[k], .0125).add(on(feet[k], a0.clone().sub(sole))); });
    let tw = twist, ti = tilt, pr = o.hipRoll ?? 0; const bend = o.bend ?? [0, 0], knees = kneeOut.map((v, i) => v + bend[i] * 2.2);   // bend: the leg on the side the bike leans to folds, and its knee opens
    const torso = (phi) => {
      const off = lean ? [55, 63, 72, 80, 85, 85].map((a) => a - 72) : [-17, -9, 0, 8, 13, 13], top = phi + 13 * curl, share = [.0, .2, .45, .7, .9, 1];
      SPINE.forEach((b, i) => { set[b] = mul(world, spin(Z, tw * share[i]), spin(X, ti * share[i] + pr * (1 - share[i])), spin(Y, phi + off[i] * curl)); });
      [.157, .392, .647].forEach((t, i) => { set["neck0" + (i + 1)] = mul(world, spin(Z, mix(tw, turnHead, t)), spin(X, ti * (1 - t)), spin(Y, mix(top, look, t))); });
      set.head = mul(world, spin(Z, turnHead), spin(Y, look));
      sides.forEach((s, k) => { const y = k ? -1 : 1; set["clavicle" + s] = mul(world, spin(Z, -y * 10), spin(X, y * 4), spin(Y, 9), inv(world), set.spine01); });
    };
    const quick = new Set([...SPINE, "clavicle.L", "clavicle.R", "upperarm01.L", "upperarm01.R", "neck01", "neck02", "neck03", "head"]);
    // Where the wrist sits for a hand coming at the bar from `fwd`. It only rolls so far round the bar from how it was sewn.
    const wristFrom = (k, fwd, lim) => {
      const y = k ? -1 : 1, k1 = bars[k].clone().normalize().multiplyScalar(y), n0 = o.ahead?.[k]; let a1 = fwd.clone().addScaledVector(k1, -fwd.dot(k1)).normalize();
      if (n0) { const ang = Math.atan2(k1.dot(n0.clone().cross(a1)), n0.dot(a1)); if (Math.abs(ang) > lim) a1 = n0.clone().applyAxisAngle(k1, clamp(ang, -lim, lim)); }
      const pn = a1.clone().cross(k1).multiplyScalar(-y); return { a1, k1, wrist: grips[k].clone().addScaledVector(a1, -PALM[0]).addScaledVector(pn, -PALM[1]) };
    };
    const ROLL = .7, reach = (phi) => { torso(phi); this.chain(set, root, quick); return sides.map((s, k) => { const sh = this.spot("upperarm01" + s); return wristFrom(k, grips[k].clone().sub(sh).normalize(), ROLL).wrist.distanceTo(sh); }); };
    const arm = this.size[".L"].arm[0] + this.size[".L"].arm[1], most = arm * .975, least = .20, main = hold ? (hold === "L" ? 1 : 0) : -1;
    let phi = lean ?? chest;
    const legs = () => { // the hips' own forward, up and left decide which way the knees point
      const W = mul(world, spin(X, pr)), f = on(W, X), u = on(W, Z), l = on(W, Y);
      return sides.map((s, k) => { const hip = root.clone().add(on(set.root, J["upperleg01" + s].clone().sub(this.hipmid))), [knee, end] = twoBone(hip, ankles[k], ...this.size[s].leg, f.clone().addScaledVector(u, .35).addScaledVector(l, (k ? -1 : 1) * knees[k])); return { hip, knee, end }; });
    };
    /* Hands and feet stay where they belong, and nothing goes through the bike. Where a limb would have to stretch or fold too far, or is inside
       the frame, move the hips, back, shoulders and knees by the least that fixes it: damped least squares on how far over each limit is. */
    const over = (l, near, far) => (l > far ? l - far : l < near ? l - near : 0), solid = o.solid;
    const swing = [0, 0];                                       // how far each elbow has swung round the line from shoulder to wrist
    const armAt = (k, lim, rounds) => {
      const y = k ? -1 : 1, sh = this.spot("upperarm01" + sides[k]), [l1, l2] = this.size[sides[k]].arm, pole = L.clone().multiplyScalar(y * elbowOut).addScaledVector(U, elbowUp).addScaledVector(F, -.25).applyAxisAngle(grips[k].clone().sub(sh).normalize(), swing[k] * y);
      let fwd = grips[k].clone().sub(sh).normalize(), got, elbow, stop;
      for (let r = 0; r < rounds; r++) {
        got = wristFrom(k, fwd, lim); [elbow, stop] = twoBone(sh, got.wrist, l1, l2, pole);
        fwd = stop.clone().sub(elbow).normalize().multiplyScalar(.75).add(F.clone().multiplyScalar(.9).addScaledVector(U, -.45).normalize().multiplyScalar(.25)).normalize();
      }
      return { ...got, sh, elbow, stop };
    };
    // How deep the arms are in the rider's own chest, helmet and legs.
    const own = (pair) => {
      const cut = TRUNK.map(([b, x, z, deep, wide]) => ({ at: on(set[b], V(x, 0, z)).add(this.spot(b)), back: inv(set[b]), deep, wide })), face = on(set.head, V(.04, 0, .04)).add(this.spot("head")), q = V(0, 0, 0), d = V(0, 0, 0), out = [];
      const along = (a, b) => { d.copy(b).sub(a); return clamp(((q.x - a.x) * d.x + (q.y - a.y) * d.y + (q.z - a.z) * d.z) / d.lengthSq(), 0, 1); };
      // An arm gets clear of the trunk round the front or out to its own side, never behind the back. (y is 0 for a hand on the saddle, which may.)
      const trunk = (r, y) => {
        let worst = 0;
        for (let i = 1; i < cut.length; i++) {
          const a = cut[i - 1], b = cut[i], t = along(a.at, b.at); d.multiplyScalar(-t).add(q).sub(a.at); const far = d.length(); d.applyMatrix4((t < .5 ? a : b).back);
          const deep = mix(a.deep, b.deep, t), wide = mix(a.wide, b.wide, t), flat = Math.hypot(d.x, d.y) || 1e-6;
          worst = Math.max(worst, d.x < 0 && y ? Math.min(wide + r - d.y * y, deep + r - d.x, t > 0 && t < 1 ? 9 : .1 + r - Math.abs(d.z)) : flat / Math.hypot(d.x / deep, d.y / wide) + r - far);
        }
        return worst;
      };
      for (const k of [0, 1]) {
        const { sh, elbow, stop } = armAt(k, ROLL, 3), side = open[k] ? 0 : k ? -1 : 1;
        for (const [a, b, t, r] of [[sh, elbow, .75, .045], [sh, elbow, 1, .045], [elbow, stop, .3, .045], [elbow, stop, .65, .04], [elbow, stop, 1, .035], [stop, grips[k], 1, .05]]) {
          q.copy(a).lerp(b, t); let legs = 0; for (const { hip, knee, end } of pair) { const u = along(hip, knee); legs = Math.max(legs, mix(.082, .06, u) + r - d.multiplyScalar(-u).add(q).sub(hip).length()); const w = along(knee, end); legs = Math.max(legs, .055 + r - d.multiplyScalar(-w).add(q).sub(knee).length()); }
          out.push(trunk(r, side), Math.max(0, .135 + r - q.distanceTo(face)), legs);
        }
      }
      return out;
    };
    const errors = () => {
      const e = reach(phi).map((l, k) => 1.6 * (main < 0 || k === main ? over(l, least, most) : over(l, .15, most))), pair = legs();
      pair.forEach(({ hip }, i) => { const [a, b] = this.size[sides[i]].leg; e.push(1.6 * over(hip.distanceTo(ankles[i]), Math.abs(a - b) + .17, (a + b) * (REACH - bend[i]))); });
      if (!solid) return e;
      for (const [v, lo, hi] of [[phi, -8, 100], [tw, -48, 48], [ti, -30, 30], [pr, -48, 48], [tw - turnHead, -75, 75], [knees[0], -.5, 1.3], [knees[1], -.5, 1.3]]) e.push(over(v, lo, hi) * (hi > 2 ? .012 : .3));   // as far as a back or knee goes
      pair.forEach(({ hip, knee, end }, i) => { for (const [from, to, t, r] of [[hip, knee, .3, .082], [hip, knee, .55, .074], [hip, knee, .8, .064], [hip, knee, 1, .058], [knee, end, .3, .056], [knee, end, .6, .05]]) e.push(solid.leg(from.clone().lerp(to, t), i ? -1 : 1, r)); });
      pair.forEach(({ knee }) => e.push(.6 * over(knee.distanceTo(this.spot("spine02")), .30, 9)));                 // room between knees and chest
      e.push(solid.body(root, .10, true), solid.body(this.spot("spine03"), .12), solid.body(this.spot("spine01").clone().lerp(this.spot("neck01"), .5), .10), solid.body(this.spot("head").clone().add(on(set.head, V(.04, 0, .06))), .15));
      e.push(...own(pair)); for (const v of swing) e.push(.3 * over(v, -1.3, 1.3));
      return e;
    };
    const free = [[(d) => { phi += d; }, 28], [(d) => { tw += d; }, 22], [(d) => { ti += d; }, 18], [(d) => { pr += d; }, 26], [(d) => { root.x += d; }, .16], [(d) => { root.y += d; }, .16], [(d) => { root.z += d; }, .16], [(d) => { knees[0] += d; }, .5], [(d) => { knees[1] += d; }, .5], [(d) => { swing[0] += d; }, .6], [(d) => { swing[1] += d; }, .6]].slice(lean === null ? 0 : 4), n = free.length;
    const state = () => [phi, tw, ti, pr, root.x, root.y, root.z, ...knees, ...swing], put = (v) => { [phi, tw, ti, pr] = v; root.set(v[4], v[5], v[6]); knees[0] = v[7]; knees[1] = v[8]; swing[0] = v[9]; swing[1] = v[10]; }, asked = state(), size2 = (v) => v.reduce((t, x) => t + x * x, 0);
    const settle = () => {
      let e = errors(), cost = size2(e), damp = 2e-3, dull = 0;
      for (let round = 0; round < 14 && Math.max(...e.map(Math.abs)) > 1.5e-3; round++) {
        const Jt = free.map(([move, size]) => { move(size * .02); const q = errors(); move(-size * .02); return q.map((v, i) => (v - e[i]) / .02); });
        const A = Jt.map((a, i) => [...Jt.map((b, j) => a.reduce((t, v, k) => t + v * b[k], 0) + (i === j ? damp : 0)), -a.reduce((t, v, k) => t + v * e[k], 0)]);
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (j !== i) { const f = A[j][i] / A[i][i]; for (let k = i; k <= n; k++) A[j][k] -= f * A[i][k]; }
        const was = state(); free.forEach(([move, size], i) => move(size * clamp(A[i][n] / A[i][i], -.6, .6)));
        const next = errors(), c = size2(next);
        if (c < cost) { const slow = c > cost * .985; e = next; cost = c; damp = Math.max(damp * .4, 4e-4); if (slow && ++dull > 1) break; } else { put(was); damp *= 6; if (damp > 2) break; }
      }
      const off = state().map((v, i) => (v - asked[i]) / [28, 22, 18, 26, .16, .16, .16, .5, .5, .6, .6][i]); return { cost: cost + 2.5e-5 * size2(off), v: state(), stuck: cost > 5e-5 || size2(off) > 9 };
    };
    let best = settle();
    if (best.stuck && o.safe) for (const [t, bend] of [[.6, 45], [1, 45], [1, 25]]) { // a bad place to start from: try with the hips over the seat, where they'd really be
      const v = [...asked]; v[0] = mix(asked[0], bend, t); o.safe.toArray().forEach((x, i) => { v[4 + i] = mix(asked[4 + i], x, t); }); put(v); const other = settle(); if (other.cost < best.cost) best = other;
    }
    put(best.v);
    this.left = errors();
    // Two nearly equal ways out can swap from one frame to the next, so what was changed eases over instead of jumping. The hands and feet still hold.
    const want = this.want = state().map((v, i) => v - asked[i]), had = o.ease && this.shown; this.shown = had ? had.map((v, i) => v + (want[i] - v) * o.ease) : want;
    this.settled = !had || want.every((v, i) => Math.abs(v - this.shown[i]) < (i > 3 ? .0004 : .06));
    if (had) put(asked.map((a, i) => a + this.shown[i]));
    this.pr = pr;
    torso(phi); this.chain(set, root);
    const miss = [], pair = legs();
    sides.forEach((s, k) => {
      const y = k ? -1 : 1, { hip, knee, end } = pair[k], ankle = ankles[k];
      const d1 = this.head("lowerleg01" + s).clone().sub(this.head("upperleg01" + s)), d2 = this.head("foot" + s).clone().sub(this.head("lowerleg01" + s)), back = V(-1, 0, 0);
      const n = knee.clone().sub(hip).cross(end.clone().sub(knee));
      this.wring(set, "upperleg", s, "root", frame(knee.clone().sub(hip), n).multiply(inv(frame(d1, d1.clone().cross(back)))), .5, .9);
      set["lowerleg01" + s] = set["lowerleg02" + s] = frame(end.clone().sub(knee), n).multiply(inv(frame(d2, d2.clone().cross(back))));
      set["foot" + s] = feet[k];
      miss.push(end.distanceTo(ankle));
      const sh = this.spot("upperarm01" + s), w0 = J["wrist" + s], e0 = this.head("lowerarm01" + s), [a1l, a2l] = this.size[s].arm, a0 = J["finger3-1" + s].clone().sub(w0), k0 = J["finger5-1" + s].clone().sub(J["finger2-1" + s]);
      let a1, k1, elbow, stop, wrist;
      for (const lim of [ROLL, 1.1, 1.6, 2.4, 3.2]) { ({ a1, k1, wrist, elbow, stop } = armAt(k, lim, 12)); if (stop.distanceTo(wrist) < .004) break; }   // roll the wrist further only if the arm can't reach otherwise
      const u1 = e0.clone().sub(this.head("upperarm01" + s)), u2 = w0.clone().sub(e0), m = elbow.clone().sub(sh).cross(stop.clone().sub(elbow));
      this.wring(set, "upperarm", s, "spine01", frame(elbow.clone().sub(sh), m).multiply(inv(frame(u1, u1.clone().cross(X)))), .3, .75);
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
