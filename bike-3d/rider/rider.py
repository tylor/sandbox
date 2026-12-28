"""The rider: a free MakeHuman body posed onto the bike, dressed by a cloth simulation.

pose(targets, **shape) solves the body from where the grips and pedals are, so a pose is a few numbers:
hips, lean, elbows, head. dress() simulates the jacket and pants and keeps the result in rider/cache/.
"""
import hashlib
import json
import math
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "bike"))
import kit
import paint
from paint import Nodes, drops, grit, rgb, simple

BODY = HERE.parent / "assets/body"
HEIGHT = 1.88
HEAD = 1.80/HEIGHT       # the head stays the size that fits the helmet
UPPER_ARM = 1.13          # the free body's upper arms are short for its height (.145 of it; people average about .165)
A = np.array
import os
STIFFER = float(os.environ.get("STIFFER", 3))
unit = lambda v: v/np.linalg.norm(v)


def spin(axis, deg):
    return A(Matrix.Rotation(math.radians(deg), 3, Vector(axis)))


def frame(d, n):
    """Axes from a direction and a rough normal."""
    d = unit(d)
    n = unit(n - d*(n @ d))
    return np.column_stack([d, n, np.cross(d, n)])


class Body:
    def __init__(self):
        v, self.groups, g = [], {}, None
        for line in open(BODY/"base.obj"):
            p = line.split()
            if not p:
                continue
            if p[0] == "v":
                v.append([float(q) for q in p[1:4]])
            elif p[0] == "g":
                g = self.groups.setdefault(p[1], [])
            elif p[0] == "f":
                g.append([int(q.split("/")[0])-1 for q in p[1:]])
        v = A(v)
        for name, k in (("caucasian-male-young", 1.), ("universal-male-young-averagemuscle-averageweight", 1.)):
            for line in open(BODY/f"{name}.target"):
                if line[0] not in "#\n":
                    i, *d = line.split()
                    v[int(i)] += k*A([float(q) for q in d])
        v = v[:, [2, 0, 1]]                               # to x forward, y left, z up
        used = np.unique([i for f in self.groups["body"] for i in f])
        v[:, 2] -= v[used, 2].min()
        self.v = v * (HEIGHT / v[used, 2].max())
        self.used = used
        sk = json.load(open(BODY/"default.mhskel"))
        self.bones = sk["bones"]
        self.joint = {k: self.v[i].mean(0) for k, i in sk["joints"].items()}
        self.w = json.load(open(BODY/"default_weights.mhw"))["weights"]
        total = np.zeros(len(v))
        self.W = {}
        for b, pairs in self.w.items():
            if pairs:
                i = A([q[0] for q in pairs], int)
                x = A([q[1] for q in pairs])
                self.W[b] = (i, x)
                np.add.at(total, i, x)
        self.total = np.maximum(total, 1e-6)
        self.proportion()
        self.order = []
        def walk(b):
            if b in self.order:
                return
            if self.bones[b]["parent"]:
                walk(self.bones[b]["parent"])
            self.order.append(b)
        for b in self.bones:
            walk(b)

    def proportion(self):
        """Lengthen the upper arms and keep the head its own size, moving the joints along with the skin."""
        arm = self.share("upperarm", "lowerarm", "wrist", "finger", "metacarpal")
        neck = self.head("neck01").copy()
        top = self.head("head")[2]
        moves = []
        for s, y in ((".L", 1), (".R", -1)):
            a, b = self.head("upperarm01"+s).copy(), self.head("lowerarm01"+s).copy()
            moves.append((a, b-a, y))
        def shift(p, w, joint=False):
            p = p.copy()
            for a, d, y in moves:
                t = np.clip((p-a) @ d/(d @ d), 0, 1)
                p += (t*w*(p[:, 1]*y > 0))[:, None]*d*(UPPER_ARM-1)
            k = 1 - (1-HEAD)*np.clip((p[:, 2]-neck[2])/(top-neck[2]), 0, 1)
            return neck + (p-neck)*np.where(p[:, 2] > neck[2], k, 1)[:, None]
        self.v = shift(self.v, arm)
        names = list(self.joint)
        limb = {q for b, e in self.bones.items() if b.startswith(("upperarm", "lowerarm", "wrist", "finger", "metacarpal")) for q in (e["head"], e["tail"])}
        moved = shift(A([self.joint[q] for q in names]), A([float(q in limb) for q in names]))
        self.joint = dict(zip(names, moved))

    def head(self, b):
        return self.joint[self.bones[b]["head"]]

    def tail(self, b):
        return self.joint[self.bones[b]["tail"]]

    def share(self, *names):
        """How much each vertex belongs to bones whose names start with one of these."""
        out = np.zeros(len(self.v))
        for b, (i, x) in self.W.items():
            if b.startswith(names):
                np.add.at(out, i, x)
        return out/self.total


def two_bone(h, t, l1, l2, pole):
    d = t-h
    L = min(np.linalg.norm(d), (l1+l2)*.997)
    e = unit(d)
    a = (l1*l1 - l2*l2 + L*L)/(2*L)
    p = unit(pole - e*(pole @ e))
    knee = h + e*a + p*math.sqrt(max(l1*l1-a*a, 0))
    return knee, h + e*L


PALM = (.103, .038)                                       # where the bar crosses the palm: ahead of the wrist, and below its middle
GRIP = .0168 + .0022                                      # the grip, plus the glove's own thickness


def grasp(J, s, wrist, hand, a1, k1, k0, pn, grip, blade):
    """Closes a hand round the grip: every finger joint bends until the finger touches rubber, the index finger
    hooks over the brake lever and the thumb wraps underneath. a1: along the hand, pn: out of the palm, k1: along the bar."""
    off = lambda p, c: (p-c) - k1*((p-c) @ k1)
    at = lambda b: wrist + hand @ (J.head(b) - J.head("wrist"+s))
    way = lambda deg: a1*math.cos(math.radians(deg)) + pn*math.sin(math.radians(deg))
    length = lambda b: float(np.linalg.norm(J.tail(b) - J.head(b)))
    out = {}

    def aim(b, d, side=None):
        out[b] = frame(d, k1 if side is None else side) @ frame(J.tail(b) - J.head(b), k0).T

    def ring(r, l):
        """How far from the bar's middle a joint sits when the bone beside it, l long, rests on the bar."""
        return math.hypot(r, l/2)

    for f in range(2, 6):
        bones = [f"finger{f}-{j}{s}" for j in (1, 2, 3)]
        p, ls, thick = at(bones[0]), [length(b) for b in bones], (0, 0, .0085, .0145, .0135, .0110)[f]
        if f == 2 and blade is not None:
            t = ((p - blade[0]) @ k1) / ((blade[1] - blade[0]) @ k1)
            c = blade[0] + (blade[1] - blade[0])*t
            away = unit(off(c, grip))                        # from the bar to the lever; the fingertip lies across its front
            tip = unit(pn - away*(pn @ away))
            last = c + away*(.0045 + thick*.85) - tip*ls[2]*.55
            mid, end = two_bone(p, last, ls[0], ls[1], a1*.6 - pn)
            for b, d in zip(bones, (mid-p, end-mid, tip - away*.25)):
                aim(b, unit(off(d, 0*d)))
            continue
        deg = -25.
        for j, (b, l) in enumerate(zip(bones, ls)):
            r = GRIP + thick*(1, .80, .60)[j]
            want = ring(GRIP + thick*(.80, .60)[j], ls[j+1]) if j < 2 else r + .002
            most = deg + (110, 105, 80)[j]
            while deg < most and np.linalg.norm(off(p + way(deg)*l, grip)) > want:
                deg += .5
            aim(b, way(deg))
            p = p + way(deg)*l
    # the thumb: behind the bar, under it, then up against the middle finger. Angles go round the bar.
    p = at(f"finger1-1{s}")
    inward = 1 if (at(f"finger2-1{s}") - at(f"finger5-1{s}")) @ k1 > 0 else -1
    along = (at(f"finger2-1{s}") - grip) @ k1
    i = np.arange(6000) + .5                                 # directions spread evenly over a ball
    up, turn_ = 1 - 2*i/6000, math.pi*(1+5**.5)*i
    ball = np.stack([np.sqrt(1-up*up)*np.cos(turn_), np.sqrt(1-up*up)*np.sin(turn_), up], 1)
    for j, (deg, y) in enumerate(THUMB):
        b = f"finger1-{j+1}{s}"
        l, r = length(b), GRIP + (.017, .0125, .0105)[j]
        after = length(f"finger1-{j+2}{s}") if j < 2 else 0
        goal = grip + k1*(along + y*inward) + way(deg)*ring(r, after)
        q = p + ball*l
        cost = np.linalg.norm(q - goal, axis=1)**2
        for t in (.4, .6, .8, 1.):
            m = p + ball*l*t - grip
            m = np.linalg.norm(m - np.outer(m @ k1, k1), axis=1)
            cost += 30*np.maximum(r - m, 0)**2
        d = ball[cost.argmin()]
        d0 = hand @ unit(J.tail(b) - J.head(b))              # turn the shortest way from where the hand holds it
        out[b] = A(Vector(d0).rotation_difference(Vector(d)).to_matrix()) @ hand
        p = p + d*l
    return out


THUMB = ((165, .004), (90, -.006), (25, -.014))              # where each joint ends: degrees round the bar, metres inwards of the index knuckle


def pose(body, grips, bar, pedals, hips, lean=(60, 66, 72, 78, 84, 88), neck=(78, 58, 38), head=14, head_turn=0, twist=0,
         elbow_out=.9, elbow_up=.55, knee_out=(.30, .30), heel=(12, 8), toe_out=9, levers=None):
    """grips, pedals: [left, right] points in the world. bar: direction from the right grip to the left one."""
    J = body
    R, P = {}, {}
    F, U, Lf = A([1., 0, 0]), A([0, 0, 1.]), A([0, 1., 0])
    children = {}
    set_r = {"root": spin(Lf, lean[0])}
    for b, a in zip(("spine05", "spine04", "spine03", "spine02", "spine01"), lean[1:]):
        set_r[b] = spin(U, twist) @ spin(Lf, a)
    for b, a in zip(("neck01", "neck02", "neck03"), neck):
        set_r[b] = spin(U, head_turn*.5) @ spin(Lf, a)
    set_r["head"] = spin(U, head_turn) @ spin(Lf, head)
    hipmid = (J.head("upperleg01.L") + J.head("upperleg01.R"))/2

    def solve():
        for b in J.order:
            par = J.bones[b]["parent"]
            if par is None:
                R[b] = set_r[b]
                P[b] = A(hips) + R[b] @ (J.head(b) - hipmid)
            else:
                R[b] = set_r.get(b, R[par])
                P[b] = P[par] + R[par] @ (J.head(b) - J.head(par))

    solve()
    info = {}
    for k, s in enumerate((".L", ".R")):
        y = 1 if k == 0 else -1
        # shoulders reach forwards and down to the bar
        body_r = R["spine01"]
        set_r["clavicle"+s] = spin(U, -y*10) @ spin(F, y*4) @ spin(Lf, 9) @ body_r
        set_r["shoulder01"+s] = set_r["clavicle"+s]
        solve()
        # legs
        fr = spin(U, y*toe_out) @ spin(Lf, -heel[k])
        ankle0 = J.head("foot"+s)
        sole = A([ankle0[0]+.088, ankle0[1], -.020])
        ankle = A(pedals[k]) + A([0, 0, .0125]) + fr @ (ankle0 - sole)
        h = P["upperleg01"+s]
        d1, d2 = J.head("lowerleg01"+s) - J.head("upperleg01"+s), ankle0 - J.head("lowerleg01"+s)
        knee, end = two_bone(h, ankle, np.linalg.norm(d1), np.linalg.norm(d2), F + U*.35 + Lf*y*knee_out[k])
        n1 = np.cross(knee-h, end-knee)
        r = frame(knee-h, n1) @ frame(d1, np.cross(d1, -F)).T
        set_r["upperleg01"+s] = set_r["upperleg02"+s] = r
        set_r["lowerleg01"+s] = set_r["lowerleg02"+s] = frame(end-knee, n1) @ frame(d2, np.cross(d2, -F)).T
        set_r["foot"+s] = fr
        info["ankle"+s], info["foot"+s], info["reach"+s] = end, fr, float(np.linalg.norm(end-ankle))
        # arms: the wrist depends on the forearm's direction, so go round a few times
        h = P["upperarm01"+s]
        e0, w0 = J.head("lowerarm01"+s), J.head("wrist"+s)
        d1, d2 = e0 - J.head("upperarm01"+s), w0-e0
        a0 = J.head("finger3-1"+s) - w0
        k0 = J.head("finger5-1"+s) - J.head("finger2-1"+s)
        k1 = unit(A(bar))*y
        fwd = unit(A(grips[k]) - h)
        for _ in range(12):
            a1 = unit(fwd - k1*(fwd @ k1))
            pn = -np.cross(a1, k1)*y                      # out of the palm
            wrist = A(grips[k]) - a1*PALM[0] - pn*PALM[1]
            elbow, end = two_bone(h, wrist, np.linalg.norm(d1), np.linalg.norm(d2), Lf*y*elbow_out + U*elbow_up - F*.25)
            fwd = unit(unit(end-elbow)*.75 + unit(F*.9 - U*.45)*.25)
        n1 = np.cross(elbow-h, end-elbow)
        set_r["upperarm01"+s] = set_r["upperarm02"+s] = frame(elbow-h, n1) @ frame(d1, np.cross(d1, F)).T
        fore = frame(end-elbow, n1) @ frame(d2, np.cross(d2, F)).T
        hand = frame(a1, k1) @ frame(a0, k0).T
        q0, q1 = Matrix(fore).to_quaternion(), Matrix(hand).to_quaternion()
        # The forearm only rolls about its own length on the way to the hand; anything else would pull the wrist off the bar.
        along = unit(end-elbow)
        q = q1 @ q0.inverted()
        roll = 2*math.atan2(float(A([q.x, q.y, q.z]) @ along), q.w)
        roll = math.degrees((roll + math.pi) % (2*math.pi) - math.pi)
        set_r["lowerarm01"+s] = spin(along, roll*.18) @ fore
        set_r["lowerarm02"+s] = spin(along, roll*.55) @ fore
        set_r["wrist"+s] = hand
        set_r.update(grasp(J, s, end, hand, a1, k1, k0, pn, A(grips[k]), levers and levers[k]))
        info["wrist"+s], info["elbow"+s], info["hand"+s], info["palm"+s] = end, elbow, hand, pn
        info["armreach"+s] = float(np.linalg.norm(end-wrist))
    solve()
    out = np.zeros_like(J.v)
    for b, (i, x) in J.W.items():
        out[i] += (x/J.total[i])[:, None]*((J.v[i] - J.head(b)) @ R[b].T + P[b])
    info["R"], info["P"] = R, P
    return out, info


def seams(n, name, body):
    """Lines of stitching, zips and panels, as a height map and a mask for zip teeth."""
    at = n.add("Attribute", attribute_name="rest").outputs["Vector"]
    q = n.add("SeparateXYZ", {0: at}).outputs
    m = lambda op, *a: n.math(op, *a)
    y = m("ABSOLUTE", q[1])
    def line(v, where, wide, *limits):
        out = n.step(m("ABSOLUTE", m("SUBTRACT", v, where)), wide, wide*.45)
        for u, lo, hi in limits:
            out = m("MULTIPLY", out, m("MULTIPLY", n.step(u, lo-.002, lo+.002), n.step(u, hi+.002, hi-.002)))
        return out
    hip, knee, neck = body.head("upperleg01.L")[2], body.head("lowerleg01.L")[2], body.head("neck01")[2]
    if name == "jacket":
        zips = [line(q[1], 0., .006, (q[0], .03, 1.)), line(m("MULTIPLY_ADD", q[2], .32, y), .33+.115-.0, .005, (q[2], hip+.04, hip+.20), (q[0], .02, 1.))]
        sewn = [line(m("MULTIPLY_ADD", y, .22, q[2]), neck-.075, .0032), line(q[2], hip-.045, .0032), line(y, .205, .0032, (q[2], neck-.32, neck+.1))]
    else:
        zips = [line(m("MULTIPLY_ADD", q[2], .10, y), .10*(hip-.10)+.155, .005, (q[2], hip-.20, hip-.03), (q[0], -.02, 1.))]
        sewn = [line(q[2], knee+.105, .0034, (q[0], .0, 1.)), line(q[2], knee-.10, .0034, (q[0], .0, 1.)), line(q[2], knee+.02, .003, (q[0], .0, 1.)), line(q[0], -.012, .0032)]
    top = lambda a: a[0] if len(a) == 1 else m("MAXIMUM", a[0], top(a[1:]))
    return top(zips), top(sewn)


def fabric(name, colour, sheen=.25, wet=1., body=None):
    """Shell fabric soaked by rain: a fine weave under a patchy film of water and beads."""
    n = Nodes(name)
    co = n.obj()
    weave = n.math("MULTIPLY", n.add("TexWave", {"Vector": co, "Scale": 420.}).outputs[0], n.add("TexWave", {"Vector": co, "Scale": 420.}, bands_direction="Z").outputs[0])
    film = n.step(n.noise(7, 6), .36, .60)
    up = n.step(n.add("SeparateXYZ", {0: n.add("NewGeometry").outputs["Normal"]}).outputs[2], -.35, .55)
    film = n.math("MULTIPLY", n.math("MULTIPLY_ADD", up, .75, .25), n.math("MULTIPLY_ADD", film, .55, .45))
    fold = n.bump(n.noise(38, 6), .0008, .6)
    if body is not None:
        rest = n.add("Attribute", attribute_name="rest").outputs["Vector"]
        z = n.add("SeparateXYZ", {0: rest}).outputs[2]
        def creases(scale, size):
            v = n.add("Mapping", {"Vector": rest, "Scale": scale}).outputs[0]
            k = n.noise(size, 3, v)
            return n.math("ABSOLUTE", n.math("MULTIPLY_ADD", k, 2., -1.))      # sharp valleys, like crumpled shell fabric
        fold = n.bump(creases((1, 1, 1.6), 13), .0040, .65, fold)
        fold = n.bump(creases((1, 1, 2.6), 27), .0016, .6, fold)
    if body is not None:
        zips, sewn = seams(n, name, body)
        fold = n.bump(sewn, .0020, 1., n.bump(zips, .0030, 1., fold))
    nor = n.bump(weave, .0002, .7, fold)
    h = drops(n, 1.25)
    # spray off the wheels: plenty on the shins, a little on the chest and arms
    cover, tall, soil = grit(n, 1. if name == "pants" else .6, -.15, .95)
    nor = n.bump(tall, .0007, .8, nor)
    n.set(Base_Color=n.mix(cover, rgb(colour), soil), Roughness=n.math("MULTIPLY_ADD", film, -.10, .75), Specular_IOR_Level=.28, Sheen_Weight=0., Sheen_Roughness=.4, Normal=nor,
          Coat_Weight=n.math("MULTIPLY_ADD", film, wet*.22, wet*.30), Coat_Roughness=n.math("MULTIPLY_ADD", film, -.10, .42), Coat_Normal=n.bump(h, .0005, .8, fold))
    n.p.inputs["Coat IOR"].default_value = 1.36
    return n.mat


def livery(part):
    """The helmet's real paint, projected from the side on to both halves (rider/make-paint.py), under rain."""
    n = Nodes("Helmet "+part)
    xy = n.add("Attribute", attribute_name="traced").outputs["Vector"]
    im = n.add("TexImage", {"Vector": xy})
    im.image = bpy.data.images.load(str(HERE/f"helmet-{part}.jpg"), check_existing=True)
    im.extension = "EXTEND"
    col = n.add("Gamma", {0: im.outputs[0], 1: 1.32}).outputs[0]
    h = drops(n, 1.1)
    cover, tall, soil = grit(n, .55, -.15, .30)
    n.set(Base_Color=n.mix(cover, col, soil), Roughness=n.math("MULTIPLY_ADD", cover, .3, .42), Normal=n.bump(tall, .0005, .8), Coat_Weight=.55, Coat_Roughness=.10, Coat_Normal=n.bump(h, .0006))
    return n.mat


def traced(ob):
    """Remember where each point sits in the traced side view, for the paint."""
    v = np.empty(len(ob.data.vertices)*3, np.float32)
    ob.data.vertices.foreach_get("co", v)
    v = v.reshape(-1, 3)
    uv = np.column_stack([(610 - v[:, 0]/.0004)/1000, 1 - (498 - v[:, 2]/.0004)/1000, np.zeros(len(v))]).astype(np.float32)
    ob.data.attributes.new("traced", "FLOAT_VECTOR", "POINT").data.foreach_set("vector", uv.ravel())


def visor(mat, bolt, tilt=5):
    """The helmet's long peak, traced like the shell (see helmet.py for the pixel units). It turns on a bolt each side."""
    PX, P0, Q0 = .0004, 610., 498.
    at = lambda x, *pts: float(np.interp(x, [q[0] for q in pts], [q[1] for q in pts]))
    spot = lambda p, q, a: ((P0-p)*PX, a*PX, (Q0-q)*PX)
    rows = sorted(set(list(np.linspace(0, 262, 53)) + [70, 76, 82]))
    rows = [-a for a in rows[:0:-1]] + rows
    m, vs = 33, []
    for w in rows:
        a = abs(w)
        front = at(a, (0, 62), (100, 88), (180, 118), (222, 148), (244, 185), (256, 225), (262, 250))
        rear = at(a, (0, 455), (70, 455), (82, 296), (95, 252), (150, 262), (195, 330), (222, 392), (262, 452))
        for j in range(m):
            p = front + (rear-front)*j/(m-1)
            q = at(p, (62, 93), (85, 90), (300, 143), (440, 156), (470, 162))
            q += (a/258)**2.3*at(p, (60, 78), (110, 92), (250, 138), (455, 148)) + 5*(1-a/60 if a < 60 else 0)*0
            q -= 9*math.exp(-((a-(56+.06*(p-60)))/6)**2)*ramp(p, 110, 230) + 7*math.exp(-((a-(150+.10*(p-100)))/6)**2)*ramp(p, 130, 260)
            vs.append(spot(p, q, w))
    n = len(rows)
    fs = [(i*m+j, i*m+j+1, (i+1)*m+j+1, (i+1)*m+j) for i in range(n-1) for j in range(m-1)]
    sheet = add("helmet visor", vs, fs, mat)
    k = sheet.modifiers.new("thick", "SOLIDIFY")
    k.thickness, k.offset = .0030, 0
    out = [sheet]
    # side arms: a flat blade from the sheet's edge down to the bolt
    arm = [(205, 236), (290, 262), (380, 285), (456, 305), (427, 355), (466, 428), (455, 436), (392, 437), (356, 420), (302, 346), (252, 300), (228, 268)]
    for y in (1, -1):
        def depth(p, q):
            return at(p, (200, 250), (300, 271), (400, 296), (470, 303)) + 5*math.exp(-((q-(300+.55*(p-300)))/16)**2)
        me, k = [], len(arm)
        cx, cy = 360., 350.
        me = [spot(p, q, y*(depth(p, q)+d)) for d in (0, 8) for p, q in arm] + [spot(cx, cy, y*(depth(cx, cy)+d)) for d in (0, 10)]
        f = [(i, (i+1) % k, (i+1) % k+k, i+k) for i in range(k)] + [(i, 2*k, (i+1) % k) for i in range(k)] + [(i+k, (i+1) % k+k, 2*k+1) for i in range(k)]
        ob = add("helmet visor arm", me, f, mat, False)
        b = ob.modifiers.new("edge", "BEVEL")
        b.width, b.segments = .0009, 2
        out.append(ob)
        c = spot(400, 397, y*304)
        ring = [(0, 26), (3.5, 26), (6.5, 23), (6.5, 17), (4, 15), (4, 0.01)]
        t = 40
        bv = [(c[0]+r*PX*math.cos(2*math.pi*i/t), c[1]+y*h*PX, c[2]+r*PX*math.sin(2*math.pi*i/t)) for h, r in ring for i in range(t)]
        bf = [(j*t+i, j*t+(i+1) % t, (j+1)*t+(i+1) % t, (j+1)*t+i) for j in range(len(ring)-1) for i in range(t)]
        out.append(add("helmet visor bolt", bv, bf, bolt))
    piv = Vector(spot(400, 397, 0))
    m = Matrix.Translation(piv) @ Matrix.Rotation(math.radians(tilt), 4, "Y") @ Matrix.Translation(-piv)
    for ob in out:
        traced(ob)
        ob.data.transform(m)
    return out


ramp = lambda x, a, b: min(1., max(0., (x-a)/(b-a)))


def add(name, v, f, mat, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(q) for q in v], [], [tuple(q) for q in f])
    me.update()
    ob = kit.finish(name, me, mat, 0)
    return ob


def helmet(col, at, r):
    d = np.load(HERE/"helmet.npz")
    black = simple("Helmet plastic", "#0b0c0d", 0, .35, coat=1., specks=.4)
    foam = simple("Helmet padding", "#0a0a0a", 0, .9, wet=0, specks=0)
    n = Nodes("Goggle lens")
    n.set(Base_Color=rgb("#4a5157"), Metallic=.85, Roughness=.04, Coat_Weight=1., Coat_Roughness=.02, Coat_Normal=n.bump(drops(n, 1.2), .0005))
    m = Matrix.Translation(Vector(at)) @ Matrix(r.tolist()).to_4x4()
    mats = dict(shell=livery("shell"), liner=black, pad=simple("Helmet lining", "#7d0d0b", 0, .9, wet=0, grain=(700, .0008), specks=0), cheek=simple("Cheek pad", "#8f0f0c", 0, .85, wet=0, specks=0), goggle=simple("Goggle frame", "#1a1c1e", 0, .5, specks=.4), lens=n.mat, foam=foam, strap=simple("Goggle strap", "#08080a", 0, .8, grain=(1500, .0003), specks=.4))
    out = visor(livery("visor"), black)
    for name, mat in mats.items():
        ob = add("helmet "+name, d[name+"_v"], d[name+"_f"], mat)
        if name == "shell":
            traced(ob)
        q = ob.modifiers.new("smooth", "SMOOTH")
        q.factor, q.iterations = .5, 5
        out.append(ob)
    for ob in out:
        ob.matrix_world = m
    return out


def badge(name, at, out, size, mat, rim):
    """A small round badge: a raised ring with a dished centre, facing `out`."""
    f = frame(out, A([.3, .1, 1.]))
    rings = [(1., -.004), (1., .0012), (.93, .002), (.72, .002), (.66, .0008), (.01, .0008)]
    t = 36
    vs = [A(at) + f @ A([h, size*k*math.cos(2*math.pi*i/t), size*k*math.sin(2*math.pi*i/t)]) for k, h in rings for i in range(t)]
    fs = [(j*t+i, j*t+(i+1) % t, (j+1)*t+(i+1) % t, (j+1)*t+i) for j in range(len(rings)-1) for i in range(t)]
    ob = add(name, vs, fs, rim)
    ob.data.materials.append(mat)
    for q in ob.data.polygons:
        q.material_index = int(q.index >= 3*t)
    return ob


def shoe(ankle0, ankle, fr, mats, side):
    """A flat-pedal shoe made in the resting foot's place, then moved with the foot."""
    y = 1 if side == 0 else -1
    z = ankle0[2]
    st = lambda rows: [((x, y*c, h0 + (h1-h0)/2 - z), h1-h0, w) for x, c, h0, h1, w in rows]
    upper = kit.loft("shoe upper", st([(-.071, 0, .008, .052, .040), (-.064, 0, .006, .066, .060), (-.040, 0, .004, .088, .073), (.0, 0, .004, .118, .080), (.040, .002, .004, .104, .086),
                                       (.085, .005, .004, .080, .096), (.125, .007, .004, .062, .103), (.160, .004, .004, .052, .098), (.186, -.002, .006, .042, .078), (.199, -.006, .010, .030, .045)]), mats["leather"], None, 2.7, 8, 48)
    sole = kit.loft("shoe sole", st([(-.083, 0, -.016, .024, .040), (-.074, 0, -.020, .027, .068), (-.040, 0, -.020, .025, .082), (.0, 0, -.020, .021, .086), (.040, .002, -.020, .018, .092),
                                     (.085, .005, -.020, .017, .104), (.125, .007, -.020, .017, .111), (.160, .004, -.020, .019, .106), (.188, -.002, -.016, .022, .085), (.206, -.006, -.010, .022, .048)]), mats["sole"], None, 5, 8, 48)
    cuff = kit.loft("shoe collar", [((-.012, 0, .020-z), .128, .074), ((-.013, 0, .062-z), .130, .077), ((-.019, 0, .098-z), .114, .077), ((-.024, 0, .128-z), .106, .078), ((-.028, 0, .152-z), .108, .080)], mats["leather"], None, 2.3, 8, 40)
    parts = [upper, sole, cuff]
    for i in range(6):
        x = .028 + i*.0165
        t = .108 - i*.0088
        parts.append(kit.tube("lace", [(x-.004, y*-.030, t-.013-z), (x, y*-.012, t-.0005-z), (x+.002, y*.012, t-.0002-z), (x-.002, y*.030, t-.012-z)], .0026, mats["lace"], None, 6, 10))
    for s in (1, -1):
        parts.append(kit.loft("shoe overlay", [((.115, y*.007+s*.050, .030-z), .034, .005), ((.060, y*.004+s*.0465, .042-z), .040, .005), ((.01, s*.0415, .052-z), .030, .005)], mats["sole"], None, 3, 8, 16))
    parts.append(badge("shoe badge", (-.018, y*.0385, .108-z), (0, y, .12), .0125, mats["leather"], mats["sole"]))
    for x, hw, top in ((.128, .0495, .061), (.052, .0425, .099)):
        parts.append(kit.tube("shoe seam", [(x+.012, y*.004-hw, .022-z), (x+.002, y*.004-hw*.86, top*.74-z), (x-.004, y*.004, top-.001-z), (x+.002, y*.004+hw*.86, top*.74-z), (x+.012, y*.004+hw, .022-z)], .0016, mats["sole"], None, 10, 8))
    m = Matrix.Translation(Vector(ankle)) @ Matrix(fr.tolist()).to_4x4()
    for o in parts:
        o.data.transform(m)
    return parts


def subdivided(v_list, faces, levels):
    """Smoothly subdivide several shapes of one mesh the same way."""
    out = []
    for v in v_list:
        me = bpy.data.meshes.new("t")
        me.from_pydata([tuple(q) for q in v], [], faces)
        ob = bpy.data.objects.new("t", me)
        bpy.context.scene.collection.objects.link(ob)
        s = ob.modifiers.new("s", "SUBSURF")
        s.levels = levels
        bpy.context.view_layer.update()
        e = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        out.append(A([q.co[:] for q in e.vertices]))
        f = [tuple(p.vertices) for p in e.polygons]
        bpy.data.objects.remove(ob)
    return out, f


def normals(v, faces):
    f = A(faces)
    n = np.cross(v[f[:, 2]]-v[f[:, 0]], v[f[:, 3]]-v[f[:, 1]])
    out = np.zeros_like(v)
    for k in range(4):
        np.add.at(out, f[:, k], n)
    return out/np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-9)


def garment(body, posed, keep, puff, levels=2):
    """Cut a piece out of the body's tights layer. Returns rest and posed shapes, looser by `puff` metres."""
    faces = [f for f in body.groups["helper-tights"] if all(keep[i] for i in f)]
    ids = np.unique([i for f in faces for i in f])
    m = {i: k for k, i in enumerate(ids)}
    faces = [tuple(m[i] for i in f) for f in faces]
    rest, now, p = body.v[ids], posed[ids], puff[ids]
    rest = rest + normals(rest, faces)*p[:, None]
    now = now + normals(now, faces)*(p*.75)[:, None]
    # ease creases where the pose folds the body
    nb = [set() for _ in ids]
    for f in faces:
        for a, b in zip(f, f[1:]+f[:1]):
            nb[a].add(b)
            nb[b].add(a)
    for _ in range(3):
        now = now*.5 + A([now[list(q)].mean(0) for q in nb])*.5
    (r, q, pp), faces = subdivided([rest, now, np.column_stack([p, p, p])], faces, levels)
    count = {}
    for f in faces:
        for a, b in zip(f, f[1:]+f[:1]):
            k = (min(a, b), max(a, b))
            count[k] = count.get(k, 0)+1
    edge = np.zeros(len(r), bool)
    edge[[i for k, c in count.items() if c == 1 for i in k]] = True
    return r, q, faces, edge


def simulate(name, rest, start, faces, pins, colliders, frames, wind=(0, 0, 0), stiff=20., bend=1.2):
    s = bpy.context.scene
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(q) for q in rest], [], faces)
    ob = bpy.data.objects.new(name, me)
    s.collection.objects.link(ob)
    ob.shape_key_add(name="rest")
    k = ob.shape_key_add(name="start")
    k.data.foreach_set("co", start.astype(np.float32).ravel())
    k.value = 1.
    g = ob.vertex_groups.new(name="pin")
    for i, w in enumerate(pins):
        if w > 0:
            g.add([i], float(w), "REPLACE")
    c = ob.modifiers.new("cloth", "CLOTH")
    t = c.settings
    t.quality = 7
    t.mass = .25
    t.tension_stiffness = t.compression_stiffness = stiff
    t.shear_stiffness = stiff*.5
    t.bending_stiffness = bend
    t.air_damping = 1.5
    t.rest_shape_key = ob.data.shape_keys.key_blocks["rest"]
    t.vertex_group_mass = "pin"
    t.pin_stiffness = 1.
    q = c.collision_settings
    q.collision_quality = 3
    q.distance_min = .004
    q.use_self_collision = True
    q.self_distance_min = .0035
    c.point_cache.frame_start, c.point_cache.frame_end = 1, frames
    for f in range(1, frames+1):
        s.frame_set(f)
    e = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    out = A([v.co[:] for v in e.vertices])
    bpy.data.objects.remove(ob)
    return out


def dress(body, posed, info, frames=34, only=None):
    """Cuts and simulates the jacket and pants. `only` makes just one of them, so both can be made at once."""
    text = Path(__file__).read_text()
    key = hashlib.md5(posed.round(4).tobytes() + (str(STIFFER) + text.split('\ndef garment')[1].split('\ndef hood')[0]).encode()).hexdigest()[:10]
    out, col = {}, None
    s = bpy.context.scene
    arm = body.share("upperarm", "lowerarm", "wrist", "finger", "metacarpal")
    fore = body.share("lowerarm", "wrist", "finger", "metacarpal")
    z = body.v[:, 2]
    hip, ankle, waist, knee = body.head("upperleg01.L")[2], body.head("foot.L")[2], body.head("spine04")[2], body.head("lowerleg01.L")[2]
    for name in ("jacket", "pants"):
        store = HERE/"cache"/f"{name}-{key}.npz"
        if only and name != only:
            continue
        if not store.exists():
            if col is None:
                col = add("collider", posed, body.groups["body"], None)
                col.modifiers.new("c", "COLLISION")
                col.collision.thickness_outer = .004
                col.collision.cloth_friction = 10
            if name == "jacket":
                keep = (z > hip-.085) | (arm > .5)
                chest = (arm < .5)*np.clip((z-hip)/.15, 0, 1)
                puff = .058 + .024*chest + .018*np.clip((waist-z)/.2, 0, 1)*(arm < .5) - .014*fore
                r, q, f, edge = garment(body, posed, keep, puff)
                pin = edge*np.where((q[:, 2] > 0) & (np.linalg.norm(q-info["P"]["neck01"], axis=1) < .17), 1., 0.)
                for w in (".L", ".R"):
                    pin = np.maximum(pin, edge*(np.linalg.norm(q-info["wrist"+w], axis=1) < .12))
                cut = r.copy()                                 # the pattern: longer body and sleeves than the wearer
                cut[:, 2] = hip + (r[:, 2]-hip)*1.10
                cut[:, 1] *= 1.10
                for w, y in ((".L", 1), (".R", -1)):
                    a, b = body.head("upperarm01"+w), body.head("wrist"+w)
                    d = b-a
                    k = np.clip((r-a) @ d/(d @ d), 0, 1)*(r[:, 1]*y > 0)
                    cut += k[:, None]*d*.12
                v = simulate(name, cut, q, f, pin, col, frames, stiff=25, bend=.3*STIFFER)
            else:
                keep = (z < waist+.09) & (arm < .3) & (z > ankle+.040)
                puff = .034 + .036*np.clip((hip-z)/.2, 0, 1) - .034*np.clip((ankle+.22-z)/.22, 0, 1)
                r, q, f, edge = garment(body, posed, keep, puff)
                pin = edge*np.where(np.linalg.norm(q-info["P"]["spine04"], axis=1) < .28, 1., .0)
                for w in (".L", ".R"):
                    pin = np.maximum(pin, edge*(np.linalg.norm(q-info["ankle"+w], axis=1) < .13))
                cut = r.copy()
                cut[:, 2] = hip + (r[:, 2]-hip)*1.13
                v = simulate(name, cut, q, f, pin, col, frames, stiff=25, bend=.3*STIFFER)
            store.parent.mkdir(exist_ok=True)
            np.savez_compressed(store, v=v.astype(np.float32), f=A(f, np.int32), rest=r.astype(np.float32))
            print("SEWN", name, len(v))
        d = np.load(store)
        out[name] = d["v"], [tuple(q) for q in d["f"]], d["rest"]
    if col is not None:
        bpy.data.objects.remove(col)
    s.frame_set(1)
    return out


def hood(body, info, mat):
    """The jacket's hood, bunched up behind the neck."""
    c = body.head("neck01")
    vs, fs = [], []
    n, m = 90, 40
    for i in range(n):
        a = math.radians(-128 + 256*i/(n-1))
        back = max(math.cos(a), 0)
        side = abs(math.sin(a))
        ctr = A([c[0] + .010 - .098*math.cos(a), c[1] + .104*math.sin(a), c[2] + .030 + .012*side - .035*back - .03*max(-math.cos(a), 0)])
        out = A([-math.cos(a), math.sin(a), 0])
        end = min(i, n-1-i)/8
        k = min(1, .25 + .75*end)
        for j in range(m):
            t = 2*math.pi*j/m
            fold = 1 + .16*math.sin(3*t + 2.2*math.sin(a*2)) + .09*math.sin(5*t - a*4) + .06*math.sin(a*11 + t*2)
            vs.append(ctr + (out*math.cos(t)*(.026 + .034*back) + A([0, 0, 1])*math.sin(t)*(.040 + .012*back))*fold*k)
    fs = [(i*m+j, i*m+(j+1) % m, (i+1)*m+(j+1) % m, (i+1)*m+j) for i in range(n-1) for j in range(m)]
    R, P = info["R"], info["P"]
    r = A((Matrix(R["spine01"]).to_quaternion().slerp(Matrix(R["neck01"]).to_quaternion(), .35)).to_matrix())
    vs = (A(vs) - c) @ r.T + P["neck01"]
    ob = add("hood", vs, fs, mat)
    ob.modifiers.new("s", "SUBSURF").render_levels = 1
    t = bpy.data.textures.new("crumple", "CLOUDS")
    t.noise_scale, t.noise_depth = .035, 4
    d = ob.modifiers.new("d", "DISPLACE")
    d.texture, d.strength, d.mid_level = t, .022, .5
    return ob


def build(collection, targets, shape, cloth=True, only=None):
    kit.COLLECTION = collection
    body = Body()
    v, info = pose(body, **targets, **shape)
    print("REACH", {k: round(x, 3) for k, x in info.items() if "reach" in k})
    if only:
        dress(body, v, info, only=only)
        return body, v, info
    n = Nodes("Skin and neck tube")
    q = n.add("SeparateXYZ", {0: n.add("Attribute", attribute_name="rest").outputs["Vector"]}).outputs
    tube = n.step(n.math("MULTIPLY_ADD", q[0], .28, q[2]), body.head("head")[2] + .026, body.head("head")[2] + .024)
    beard = n.math("MULTIPLY", n.step(q[2], body.head("head")[2] + .062, body.head("head")[2] + .035), n.math("MULTIPLY_ADD", n.noise(900, 2), .6, .1))
    tone = n.mix(n.step(n.noise(35, 4), .35, .7), rgb("#b07a63"), rgb("#c08c76"))
    n.set(Base_Color=n.mix(tube, n.mix(beard, tone, rgb("#4a342a")), rgb("#08090a")), Roughness=n.math("MULTIPLY_ADD", tube, .4, .46),
          Subsurface_Weight=n.math("MULTIPLY_ADD", tube, -.12, .12), Normal=n.bump(n.noise(260, 4), .0005, .5))
    n.p.inputs["Subsurface Radius"].default_value = (.010, .004, .002)
    skin = n.mat
    glove = fabric("Gloves", "#0a0a0b", wet=.5)
    hand = body.share("wrist", "finger", "metacarpal", "lowerarm02") > .5
    foot = body.share("foot", "toe") > .5
    headish = body.share("head", "neck", "jaw", "eye", "special", "oris", "levator", "temporalis", "risorius", "oculi", "orbicularis", "tongue") > .4
    faces = body.groups["body"]
    if cloth:
        pick = lambda m: [f for f in faces if all(m[i] for i in f)]
    else:
        pick = lambda m: faces
    n = normals(v, [f if len(f) == 4 else f+f[-1:] for f in faces])
    parts = []
    parts.append(add("head", v, pick(headish), skin))
    g = v + n*.0022
    parts.append(add("gloves", g, pick(hand), glove))
    parts[0].data.attributes.new("rest", "FLOAT_VECTOR", "POINT").data.foreach_set("vector", body.v.astype(np.float32).ravel())
    for ob in parts:
        ob.modifiers.new("s", "SUBSURF").render_levels = 2
    if not cloth:
        return body, v, info
    mats = dict(leather=simple("Shoe upper", "#0e0e0f", 0, .5, grain=(300, .0004), dirt=.5), sole=simple("Shoe sole", "#121110", 0, .65, wet=.5, dirt=.8), lace=simple("Laces", "#171717", 0, .8, wet=.3))
    for k, s in enumerate((".L", ".R")):
        shoe(body.head("foot"+s), info["ankle"+s], info["foot"+s], mats, k)
        a1 = unit(info["hand"+s] @ (body.head("finger3-1"+s) - body.head("wrist"+s)))
        spot, out = info["wrist"+s] + a1*.034, -info["palm"+s]
        near = (g - spot) - np.outer((g - spot) @ out, out)
        near = g[(np.linalg.norm(near, axis=1) < .012) & hand]                # the back of the glove just here
        badge("glove badge", spot + out*(float(((near - spot) @ out).max()) - .0012), out, .0125, glove, simple("Glove print", "#c9ccd0", 0, .55, wet=.4))
    clothes = dress(body, v, info)
    for name, (cv, cf, rest) in clothes.items():
        if name == "pants":                             # the waistband stays under the jacket
            top = body.head("upperleg01.L")[2] + .06
            cf = [f for f in cf if max(rest[i][2] for i in f) < top]
        ob = add(name, cv, cf, fabric(name, "#0b1017" if name == "jacket" else "#0b0b0e", wet=1. if name == "jacket" else .75, body=body))
        ob.data.attributes.new("rest", "FLOAT_VECTOR", "POINT").data.foreach_set("vector", rest.ravel())
        m = ob.modifiers.new("s", "SUBSURF")
        m.levels, m.render_levels = 1, 1
        m = ob.modifiers.new("t", "SOLIDIFY")
        m.thickness, m.offset = .0014, -1
    hood(body, info, fabric("jacket hood", "#0b1017", wet=.55))
    # helmet sits on the skull; its centre is a little above the ears
    hr = info["R"]["head"]
    c0 = body.v[body.used]
    crown = c0[c0[:, 2].argmax()]
    centre0 = A([body.head("head")[0]*0 + (c0[c0[:, 2] > crown[2]-.12][:, 0].max() + c0[c0[:, 2] > crown[2]-.12][:, 0].min())/2, 0, crown[2]-.112])
    at = info["P"]["head"] + hr @ (centre0 - A([.010, 0, 0]) - body.head("head"))
    helmet(collection, at, hr)
    info["helmet"] = at
    return body, v, info
