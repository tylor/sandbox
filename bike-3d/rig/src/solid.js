// What the rider can't go through: the frame, seat, wheels and bars, as rods and discs. Everything says how many metres too deep a ball is.
import { Matrix4, Vector3 } from "three";

const V = (x, y, z) => new Vector3(x, y, z), t0 = V(0, 0, 0), t1 = V(0, 0, 0);
function toRod(q, a, b) { t0.copy(b).sub(a); const l = t0.lengthSq(), t = l ? Math.min(1, Math.max(0, t1.copy(q).sub(a).dot(t0) / l)) : 0; return t1.copy(a).addScaledVector(t0, t).distanceTo(q); }

// p: the bike's points. m: where each part has moved to. place: from the bike to the world.
export function solidBike(p, m, place) {
  const at = (v, g) => v.clone().applyMatrix4(m[g]), into = new Matrix4().copy(place).invert(), top = at(p.POST_TOP, "post"), seat = at(p.POST_TOP.clone().addScaledVector(p.UP, .03), "post"), rear = at(p.REAR, "seatstay");
  const nose = seat.clone().add(V(.10, 0, .005)), tail = seat.clone().add(V(-.13, 0, .02)), low = p.POST_LOW;
  // [from, to, radius seen from the side, half its width]
  const side = [[V(.45, 0, .70), p.STEER_TOP.clone().add(V(-.02, 0, -.05)), .022, .022], [p.BB, V(.62, 0, .47), .035, .03], [V(.62, 0, .47), p.STEER_LOW, .035, .03], [p.BB, low, .022, .025], [low, top, .017, .017], [tail, nose, .022, .05], [at(p.STAY, "seatstay"), rear, .014, .045], [p.MAIN, rear, .014, .05], [rear, rear, .36, .03]].map(([a, b, r, w]) => ({ a, b, r, w }));
  const rods = [[p.BAR, p.STEER_TOP, .035], [p.BAR, p.GRIP_L, .02], [p.BAR, p.GRIP_R, .02]].map(([a, b, r]) => [at(a, "steer"), at(b, "steer"), r]);
  const wheels = [[rear, V(0, 1, 0)], [at(p.FRONT, "lower"), V(0, 1, 0).transformDirection(m.lower)]], q = V(0, 0, 0), flat = (v) => v.setY(0);
  side.forEach((s) => { s.fa = flat(s.a.clone()); s.fb = flat(s.b.clone()); });
  // The outline a leg has to go over: up the top tube, over the seat, down behind the back wheel. It can't duck through the open middle of the frame.
  const over = [V(3, 0, .97), p.STEER_TOP.clone().add(V(0, 0, -.03)), V(.45, 0, .72), nose, tail, rear.clone().add(V(-.04, 0, .37)), rear.clone().add(V(-.36, 0, .1)), V(-3, 0, -1)].map((v) => flat(v.clone()));
  const under = () => { let near = 9, line = -9; for (let i = 1; i < over.length; i++) { const a = over[i - 1], b = over[i]; near = Math.min(near, toRod(q, a, b)); if (q.x <= a.x && q.x >= b.x) line = Math.max(line, a.z + (b.z - a.z) * (a.x - q.x) / Math.max(a.x - b.x, 1e-6)); } return q.z < line ? near : -near; };
  return {
    // A leg has its own side of the bike (y is 1 for the left). It gets clear by going that way, or over the top.
    leg(v, y, r) {
      q.copy(v).applyMatrix4(into); const out = q.y * y; q.y = 0; let worst = .03 + r > out ? Math.max(0, Math.min(.03 + r - out, r + under())) : 0;
      for (const s of side) { const across = s.w + r - out; if (across <= worst) continue; const round = Math.max(s.r + r - toRod(q, s.fa, s.fb), 0); worst = Math.max(worst, Math.min(across, round)); }
      return worst;
    },
    body(v, r, hips) {
      q.copy(v).applyMatrix4(into); let worst = 0;
      for (const s of side) worst = Math.max(worst, (hips ? s.r : s.r + .01) + r - toRod(q, s.a, s.b) - (s.r > .3 ? 9 : 0));
      if (!hips) for (const [a, b, w] of rods) worst = Math.max(worst, w + r - toRod(q, a, b));
      for (const [c, n] of wheels) { const h = t0.copy(q).sub(c).dot(n), round = Math.sqrt(Math.max(t0.lengthSq() - h * h, 0)); worst = Math.max(worst, .03 + r - Math.hypot(Math.max(round - .345, 0), h)); }
      return worst;
    },
  };
}
