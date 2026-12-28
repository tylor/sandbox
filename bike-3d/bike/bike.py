"""Tylor's Knolly Chilcotin 170, modelled from photos.

blender -b --factory-startup --python bike/bike.py              saves bike/knolly.blend and bike/knolly.glb
From another script:  rig = bike.build(collection);  rig.pose(fork=.05, rear=.06, steer=5, crank=10, post=.0)
"""
import math
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import kit
from kit import V, px
from paint import CACHE, frame_paint, simple, sticker

R_TYRE = .368
REAR, FRONT = V(.0, 0, .375), V(1.276, 0, .375)
BB = px(977, 1023)
BB = V(.446, 0, .350)
# Pivots of the four-bar and the rocker that drives the shock (x, z in the bike's own rest pose)
MAIN, HORST = V(.428, 0, .395), V(.083, 0, .345)
STAY, LINK = px(857, 777, -45), px(970, 793, -45)
ROCK, SHOCK = px(1015, 760, -45), px(1052, 709, -45)
ARM, FOOT = px(932, 725, -45), px(1130, 902, -20)
for p in (STAY, LINK, ROCK, SHOCK, ARM, FOOT):
    p.y = 0
STEER_TOP, STEER_LOW = px(1457, 373), px(1508, 478)
DOWN = (STEER_LOW - STEER_TOP).normalized()
AHEAD = V(-DOWN.z, 0, DOWN.x)
POST_LOW, POST_TOP = px(945, 632), px(865, 415)
UP = (POST_TOP - POST_LOW).normalized()


def meet(a, ra, b, rb, near):
    """Where two circles in the xz plane cross, picking the crossing nearest to `near`."""
    d = b - a
    l = d.length
    k = (ra*ra - rb*rb + l*l) / (2*l)
    h = math.sqrt(max(ra*ra - k*k, 0))
    e = d / l
    o = V(-e.z, 0, e.x)
    return min((a + e*k + o*h, a + e*k - o*h), key=lambda q: (q - near).length)


def turn(a0, b0, a1, b1):
    """Move that takes the rest segment a0-b0 onto a1-b1."""
    u, v = b0 - a0, b1 - a1
    ang = math.atan2(u.z, u.x) - math.atan2(v.z, v.x)
    return Matrix.Translation(a1) @ Matrix.Rotation(ang, 4, "Y") @ Matrix.Translation(-a0)


class Rig:
    def __init__(self, collection):
        self.c = collection
        self.g = {}
        self.chain = []

    def group(self, name, at=(0, 0, 0), parent=None):
        e = bpy.data.objects.new(f"bike {name}", None)
        e.empty_display_size = .03
        self.c.objects.link(e)
        e["rest"] = [list(r) for r in Matrix.Translation(at)]
        self.g[name] = e
        if parent:
            e.parent = self.g[parent]
        return e

    def move(self, name, m):
        """Put a group at its rest place, then apply the move m (given in the bike's own space)."""
        e = self.g[name]
        world = m @ Matrix(e["rest"])
        base = self.now.get(e.parent.name, Matrix()) if e.parent else Matrix()   # a parent outside the bike places it
        self.now[e.name] = world
        e.matrix_parent_inverse = Matrix()
        e.matrix_basis = base.inverted() @ world

    def pose(self, fork=0., rear=0., steer=0., crank=0., post=0., wheels=(0., 0.), pedals=(0., 0.)):
        """fork, rear: metres of travel used. post: metres the saddle is dropped. Angles in degrees.
        crank 0 puts the left foot forward and level."""
        I = Matrix()
        self.now = {}
        rot = lambda at, deg, axis=(0, 1, 0): Matrix.Translation(at) @ Matrix.Rotation(math.radians(deg), 4, Vector(axis)) @ Matrix.Translation(-at)
        self.move("frame", I)
        self.move("post", Matrix.Translation(-UP*post))
        s = rot(STEER_LOW, steer, -DOWN)
        self.move("steer", s)
        low = s @ Matrix.Translation(-DOWN*fork)
        self.move("lower", low)
        self.move("fwheel", low @ rot(FRONT, wheels[0]))
        # Swing the chainstay until the axle has risen by `rear`.
        lo, hi = 0., 40.
        for _ in range(40):
            mid = (lo + hi) / 2
            horst = rot(MAIN, mid) @ HORST
            stay = meet(horst, (STAY-HORST).length, LINK, (STAY-LINK).length, STAY)
            m = turn(HORST, STAY, horst, stay)
            if (m @ REAR).z - REAR.z < rear:
                lo = mid
            else:
                hi = mid
        if not rear:
            horst, stay, m = HORST.copy(), STAY.copy(), I
            mid = 0
        self.move("chainstay", rot(MAIN, mid))
        self.move("seatstay", m)
        self.move("rwheel", m @ rot(REAR, wheels[1]))
        self.move("link", turn(LINK, STAY, LINK, stay))
        # Past 100 mm of travel the coupler swings over the rocker, so follow it round with the seatstay's end, not from where it rests.
        arm = meet(stay, (ARM-STAY).length, ROCK, (ARM-ROCK).length, stay + V(.05, 0, .06))
        self.move("coupler", turn(STAY, ARM, stay, arm))
        r = turn(ROCK, ARM, ROCK, arm)
        self.move("rocker", r)
        eye = r @ SHOCK
        self.move("shock", turn(SHOCK, FOOT, eye, FOOT))
        self.move("can", turn(FOOT, SHOCK, FOOT, eye))
        k = rot(BB, crank)
        self.move("crank", k)
        for side, (name, e) in enumerate((("pedalL", PL), ("pedalR", PR))):
            c = k @ e
            self.move(name, Matrix.Translation(c - e) @ rot(e, pedals[side]))
        self.contact = {"left": k @ PL, "right": k @ PR, "grips": [s @ GRIP_L, s @ GRIP_R],
                        "levers": [[s @ blade_at(y, q) for q in (.06, .118)] for y in (1, -1)],
                        "rear": m @ REAR, "front": low @ FRONT, "shock": (SHOCK-FOOT).length - (eye-FOOT).length}
        chain(self, m)
        return self


CRANK = .170
PL, PR = BB + V(CRANK, .098, 0), BB + V(-CRANK, -.098, 0)
STACK = .041                         # head tube to the middle of the stem: one 10 mm spacer. +.010 for each spacer added
BAR = STEER_TOP - DOWN*STACK + AHEAD*.040 + V(0, 0, .006)


def bar_at(y):
    a = abs(y)
    rise = .022 * (1 - math.cos(math.pi*min(max((a-.055)/.12, 0), 1))) / 2
    out = max(a - .12, 0)
    return BAR + V(-out*math.sin(math.radians(8)), 0, rise + out*math.sin(math.radians(5))) + V(0, y, 0)


GRIP_L, GRIP_R = bar_at(.345), bar_at(-.345)


def materials():
    M = {}
    M["paint"] = frame_paint()
    M["teal"] = frame_paint("Frame paint, no fade", False)
    M["black"] = simple("Black anodised", "#0b0c0d", .7, .32, dirt=.35)
    M["gloss"] = simple("Gloss black", "#08090a", 0, .25, coat=1.)
    M["matte"] = simple("Black plastic", "#101112", 0, .5, grain=(900, .0002), dirt=.3)
    M["rubber"] = simple("Tyre rubber", "#141312", 0, .62, grain=(700, .0003), wet=.45, dirt=.85, spec=.4)
    M["knob"] = simple("Tyre knobs", "#171514", 0, .55, grain=(400, .0004), wet=.5, dirt=.95, spec=.45)
    M["grip"] = simple("Grip rubber", "#0d0d0e", 0, .7, grain=(500, .0002), wet=.4)
    M["steel"] = simple("Brake steel", "#a9a6a2", 1., .26, wet=.5, dirt=.25)
    M["silver"] = simple("Silver crank", "#8d9094", .85, .38, dirt=.55)
    M["chain"] = simple("Chain", "#6f6860", 1., .35, wet=.4, dirt=.7)
    M["kashima"] = simple("Kashima gold", "#a5732d", 1., .2, coat=1.)
    M["green"] = simple("Maven green", "#19b89a", .72, .3, dirt=.12)
    M["blue"] = simple("Anodised blue", "#0b62b8", 1., .28)
    M["red"] = simple("Anodised red", "#b3140c", 1., .3)
    M["gold"] = simple("Brass", "#b9a13a", 1., .3)
    M["spoke"] = simple("Spokes", "#0a0a0b", .6, .3, wet=0)
    M["cable"] = simple("Cable", "#090909", 0, .35, wet=.3)
    M["bottle"] = simple("Bottle", "#07080c", 0, .16, coat=1.)
    M["strap"] = simple("Grey strap", "#5b6168", 0, .8, grain=(1200, .0004), wet=.3, dirt=.3)
    M["saddle"] = simple("Saddle", "#0c0c0d", 0, .42, grain=(900, .0001))
    M["pedal"] = simple("Pedal", "#77797b", .9, .36, dirt=.6)
    return M


# ---------------------------------------------------------------- wheels

def casing(y):
    """Radius of the tyre's outside at a sideways distance y (m)."""
    k = min(abs(y)/.0305, 1)
    return .3365 + .0265*math.sqrt(max(1 - k**2.3, 0))


def side_y(r):
    """How far out the sidewall or rim is at radius r."""
    if r < .3175:
        return .0182 - max(.3 - r, 0)*.6
    k = min(max((r - .3365)/.0265, -1), 1)
    if k < 0:
        return .0305 - .0125*(-k*1.35)**1.8 if k > -.75 else .0185
    return .0305*(1 - k*k)**(1/2.3)


def wheel(M, group, centre, front):
    out = []
    prof = [(r, side_y(r)) for r in np.linspace(.3155, .3365, 9)]
    prof += [(casing(y), y) for y in .0305*np.cos(np.linspace(.12, math.pi/2, 12))]
    prof = prof + [(r, -y) for r, y in reversed(prof[:-1])]
    tag = "front" if front else "rear"
    kit.lathe(f"{tag} tyre", prof, centre, (0, 1, 0), M["rubber"], group, 200, sharp=0)
    knobs(M, group, centre, front)
    half = [(.2985, 0), (.2982, .006), (.2995, .0125), (.304, .0165), (.311, .0181), (.3168, .0182), (.3178, .0165), (.3165, .014)]
    kit.lathe(f"{tag} rim", half + [(r, -y) for r, y in reversed(half[1:])], centre, (0, 1, 0), M["gloss"], group, 180, sharp=50)
    # hub
    w = .048 if front else .062
    hub = [(.004, -w), (.011, -w), (.011, -w+.012), (.0145, -.036), (.0295, -.0345), (.0295, -.031), (.0155, -.024),
           (.0135, 0), (.0155, .024), (.0295, .031), (.0295, .0345), (.0145, .036), (.011, w-.012), (.011, w), (.004, w)]
    kit.lathe(f"{tag} hub", hub, centre, (0, 1, 0), M["black"], group, 40)
    vs = []
    spokes, nipples = [], []
    n = 32
    for i in range(n):
        s = 1 if i % 2 else -1
        a = 2*math.pi*i/n + .03
        lead = (1 if (i//2) % 2 else -1) * math.radians(66)
        h = a + lead
        p = centre + V(math.sin(h)*.0265, s*(.0345 if (i//2) % 2 else .031), math.cos(h)*.0265)
        q = centre + V(math.sin(a)*.302, s*.003, math.cos(a)*.302)
        spokes.append(kit.rod("s", p, q, .00098, M["spoke"], None, 8, .0002))
        d = (p - q).normalized()
        nipples.append(kit.rod("n", q - d*.002, q + d*.011, .0019, M["black"], None, 8, .0004))
    kit.attach(kit.join(f"{tag} spokes", spokes), group)
    kit.attach(kit.join(f"{tag} nipples", nipples), group)
    kit.rod(f"{tag} valve", centre + V(.05*0, 0, .299), centre + V(0, 0, .262), .0028, M["black"], group, 12)
    rotor(M, group, centre, tag)
    # print on tyre and rim, both sides
    tyre_txt = sticker("maxxis", "#dcdad2", fade=.92, rough=.6)
    model = sticker("assegai" if front else "minion", "#8f9092", fade=.9, rough=.6)
    prof_y = lambda r: side_y(r)
    for s in (1, -1):
        for a in (200, 20):
            kit.ring_decal(f"{tag} MAXXIS", centre, .3245, .3425, a-15.5, a+15.5, 0, s, tyre_txt, group, prof_y)
        kit.ring_decal(f"{tag} model", centre, .326, .341, 90, 119, 0, s, model, group, prof_y)


def knobs(M, group, centre, front):
    """Tread blocks: paired centre knobs, in-between knobs and big side knobs, like an Assegai or a DHR II."""
    vs, fs = [], []

    def block(ang, y, long, wide, tall, yaw, top=.8, siped=False):
        r = casing(y) - .0012
        slope = math.atan2(casing(abs(y)-.001) - casing(abs(y)+.001), .002) * (1 if y > 0 else -1)
        slope = max(min(slope, 1.05), -1.05)
        rad = V(math.sin(ang), 0, math.cos(ang))
        fwd = V(math.cos(ang), 0, -math.sin(ang))
        side = V(0, 1, 0)
        nor = (rad*math.cos(slope) + side*math.sin(slope)).normalized()
        lat = fwd.cross(nor)*-1
        c, s = math.cos(yaw), math.sin(yaw)
        f2, l2 = fwd*c + lat*s, lat*c - fwd*s
        o = centre + rad*r + side*y
        parts = [(-.27, .42), (.27, .42)] if siped else [(0, 1)]
        for off, k in parts:
            d = len(vs)
            e = .0007
            for z, q in ((0, 1.12), (tall-e, top), (tall, top - e*2/min(long, wide)*.8)):
                for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    vs.append(o + nor*z + f2*(long*(off + a*k*q/2)) + l2*(wide*b*q/2))
            fs.append((d+8, d+9, d+10, d+11))
            fs.extend((d+4*i+j, d+4*i+(j+1) % 4, d+4*i+4+(j+1) % 4, d+4*i+4+j) for i in (0, 1) for j in range(4))

    n = 62
    for i in range(n):
        a = 2*math.pi*i/n
        h = math.pi/n
        odd = i % 2
        for s in (1, -1):
            if front:
                block(a, s*(.0062 if odd else .0072), .0125 if odd else .0155, .0100, .0050, s*(.12 if odd else -.1), siped=not odd)
                block(a+h, s*(.0170 if odd else .0152), .0125, .0078, .0050, s*.5)
                block(a+h*.2, s*.0258, .0165 if odd else .0135, .0110, .0068, 0, siped=bool(odd))
            else:
                block(a, s*(.0078 if odd else .0060), .0105, .0135 if odd else .0112, .0052, 0, siped=not odd)
                if odd:
                    block(a+h, s*.0165, .0100, .0060, .0046, s*.25)
                block(a+h*.6, s*.0255, .0160, .0112, .0066, 0, siped=bool(odd))
    kit.mesh(f"{'front' if front else 'rear'} knobs", vs, fs, M["knob"], 25, group)


def rotor(M, group, centre, tag):
    y = .0405 if tag == "front" else .0475
    slots = []
    for i in range(24):
        a = 2*math.pi*i/24
        c, s = math.cos(a), math.sin(a)
        k = i % 2
        pts = []
        for u, w in kit.rounded([(-.0068, -.0021), (.0068, -.0021), (.0068, .0021), (-.0068, .0021)], .002, 4):
            t = .95
            u, w = u*math.cos(t) - w*math.sin(t), u*math.sin(t) + w*math.cos(t)
            r = (.0945 if k else .0875) + u
            pts.append((r*c - w*s, r*s + w*c))
        slots.append(pts)
    o = (centre.x, centre.z)
    kit.plate(f"{tag} rotor", [kit.circle(.1, 160), kit.circle(.0815, 120)] + slots, .0019, M["steel"], group, y, .0002, o)
    arms = []
    for i in range(6):
        a = 2*math.pi*i/6
        line = []
        for r, da, w in [(.021, 0, .0065), (.045, -.10, .0045), (.066, -.26, .0045), (.0835, -.50, .008)]:
            line.append((r, a+da, w))
        left = [(r*math.cos(b + w/r), r*math.sin(b + w/r)) for r, b, w in line]
        right = [(r*math.cos(b - w/r), r*math.sin(b - w/r)) for r, b, w in reversed(line)]
        arms.append(kit.plate("arm", [kit.rounded(left + right, .003)], .0021, M["steel"], None, y, .0002, o))
    arms.append(kit.plate("carrier", [kit.circle(.0265, 40), kit.circle(.013, 30)], .0036, M["black"], None, y, .0004, o))
    kit.attach(kit.join(f"{tag} rotor arms", arms), group)
    kit.lathe(f"{tag} lockring", [(.012, 0), (.02, 0), (.0205, .003), (.018, .0045), (.012, .0045)], centre + V(0, y+.0018, 0), (0, 1, 0), M["black"], group, 30)


def cog(n, r, holes=0, tall=.0036):
    pts = []
    for i in range(n):
        a = 2*math.pi*i/n
        w = math.pi/n
        for q, d in ((-.95, -tall), (-.62, -tall*.8), (-.24, tall*.75), (.24, tall*.75), (.62, -tall*.8)):
            b = a + q*w
            pts.append(((r+d)*math.sin(b), (r+d)*math.cos(b)))
    return pts


def cassette(M, group):
    teeth = [10, 12, 14, 16, 18, 21, 24, 28, 32, 38, 44, 52]
    parts = []
    for i, t in enumerate(teeth):
        r = .0127/(2*math.sin(math.pi/t))
        y = -.066 + i*.0036
        inner = max(r - .0125, .012) if t < 30 else r - .011
        lines = [cog(t, r), kit.circle(inner, 40)]
        parts.append(kit.plate("cog", lines, .0017, M["black"] if t > 12 else M["chain"], None, y, .0002, (REAR.x, REAR.z)))
        if t > 20:
            back = .012 if t < 30 else .0127/(2*math.sin(math.pi/teeth[i-1])) - .011
            for k in range(6):
                a = 2*math.pi*k/6 + i*.25
                q0, q1 = back*.95, inner + .002
                a1 = a + .22
                w0, w1 = .003, .005
                p = [(q0*math.sin(a)-w0*math.cos(a), q0*math.cos(a)+w0*math.sin(a)), (q1*math.sin(a1)-w1*math.cos(a1), q1*math.cos(a1)+w1*math.sin(a1)),
                     (q1*math.sin(a1)+w1*math.cos(a1), q1*math.cos(a1)-w1*math.sin(a1)), (q0*math.sin(a)+w0*math.cos(a), q0*math.cos(a)-w0*math.sin(a))]
                parts.append(kit.plate("spider", [p], .0022, M["black"], None, y, .0002, (REAR.x, REAR.z)))
    kit.attach(kit.join("cassette", parts), group)
    kit.lathe("freehub", [(.0, -.066), (.014, -.066), (.0155, -.064), (.0155, -.03)], REAR, (0, 1, 0), M["black"], group, 30)


# ---------------------------------------------------------------- frame

# Tube shapes, read off the photos. Up in these is the underside of the down and top tubes.
DOWN_TUBE = kit.facets([(.50, 1), (1, .50), (1, -.74), (.70, -1)], .16)          # flat sides for the logo, a wide angled face underneath
TOP_TUBE = kit.facets([(.62, 1), (1, .10), (.80, -.86), (.62, -1)], .14)          # a crease along the middle of each side
SLAB = kit.facets([(.62, 1), (1, .66), (1, -.66), (.62, -1)], .16)


def frame(M, g):
    P = M["paint"]
    f = g["frame"]
    mm = .001
    st = lambda pts: [(px(x, y), h*mm, w*mm) for x, y, h, w in pts]
    down = kit.loft("down tube", st([(1478, 432, 66, 40), (1452, 444, 72, 44), (1420, 466, 73, 47), (1387, 505, 68, 50), (1360, 556, 62, 52), (1328, 624, 59, 53),
                                     (1289, 716, 58, 54), (1249, 812, 57, 55), (1219, 882, 57, 57), (1178, 934, 58, 60), (1122, 964, 56, 64),
                                     (1060, 987, 53, 68), (1000, 1008, 50, 70), (972, 1019, 46, 70)]), P, f, 3.6, 10, section=DOWN_TUBE)
    kit.loft("top tube", st([(1470, 398, 60, 38), (1448, 408, 52, 38), (1402, 438, 40, 38), (1350, 469, 33, 39), (1290, 503, 30, 40), (1150, 583, 30, 40),
                             (1052, 641, 31, 38), (1000, 672, 34, 36), (966, 690, 40, 34)]), P, f, 3.4, 10, section=TOP_TUBE)
    kit.loft("gusset", st([(1452, 425, 40, 30), (1400, 462, 36, 26), (1368, 482, 26, 22)]), P, f, 3, 8, 32)
    kit.loft("seat tube", [(px(x, y), h*mm, w*mm) for x, y, h, w in [(944, 628, 36.5, 36.5), (956, 660, 37, 37), (972, 704, 39, 38)]], P, f, 2, 8, 40)
    kit.loft("seat tube lower", st([(966, 690, 37, 36), (982, 730, 42, 38), (1001, 778, 56, 42), (1021, 830, 47, 44), (1040, 880, 42, 46),
                                    (1062, 938, 42, 50), (1076, 972, 42, 50)]), P, f, 3.2, 10, section=SLAB)
    kit.loft("seat stay bridge", st([(975, 705, 34, 30), (1000, 690, 28, 28), (1030, 668, 20, 24)]), P, f, 2.6, 8, 32)
    head = [(.0170, 0), (.0235, 0), (.0242, .001), (.0242, .010), (.0232, .016), (.0228, .05), (.0238, .088), (.0265, .099), (.0268, .118), (.026, .1195), (.017, .1195)]
    kit.lathe("head tube", head, STEER_TOP, DOWN, P, f, 64)
    kit.lathe("bb shell", [(.017, -.0365), (.0225, -.0365), (.0245, -.034), (.0245, .034), (.0225, .0365), (.017, .0365)], BB, (0, 1, 0), P, f, 48)
    kit.loft("bb yoke", [(px(1090, 942), .034, .05), (px(1035, 962), .036, .056), (px(985, 990), .04, .06), (V(*MAIN), .036, .05)], P, f, 3.2, 8, 40)
    kit.lathe("main pivot tube", [(.004, -.034), (.0165, -.034), (.0165, .034), (.004, .034)], MAIN, (0, 1, 0), P, f, 32)
    # shock mount: two plates off the down tube
    x, z = FOOT.x, FOOT.z
    a = [px(1096, 940), px(1104, 912), px(1122, 893), px(1140, 894), px(1152, 906), px(1190, 908), px(1196, 925), px(1140, 950)]
    for s in (-1, 1):
        kit.plate("shock mount", [kit.rounded([(q.x, q.z) for q in a], .008)], .006, P, f, s*.019)
        kit.lathe("bolt", [(0, 0), (.003, 0), (.0035, .001), (.0075, .001), (.008, .003), (.007, .004), (.0065, .004)][::-1], V(x, s*.0225, z), (0, s, 0), M["black"], f, 20)
    # bosses that carry the rocker and the lower link
    for p, r, w in ((ROCK, .017, .058), (LINK, .0145, .058)):
        kit.lathe("pivot boss", [(0, -w/2), (r-.001, -w/2), (r, -w/2+.001), (r, w/2-.001), (r-.001, w/2), (0, w/2)], p, (0, 1, 0), P, f, 36)
    # welds
    W = P
    kit.weld(px(1488, 420), px(1440, 440) - px(1488, 420), .098, .040, W, f, power=3)
    kit.weld(px(977, 684), px(1052, 641) - px(966, 690), .037, .037, W, f)
    kit.weld(px(1412, 452), V(.35, 0, 1), .085, .0385, W, f, power=4)
    kit.weld(px(1074, 946), px(1040, 880) - px(1070, 960), .046, .052, W, f, power=3.2)
    kit.weld(px(990, 1006), px(1060, 987) - px(1000, 1008), .052, .0705, W, f, power=3.2)
    # cable port, head badge, bottle bosses
    for s in (1, -1):
        q = [(px(1398, 478)), (px(1441, 449))]
        o = kit.hull([(q[0].x, q[0].z, .0065), (q[1].x, q[1].z, .010)])
        kit.plate("cable port", [o], .004, M["matte"], f, s*.0238, .0012)
        for e in q:
            kit.rod("port bolt", V(e.x, s*.0255, e.z), V(e.x, s*.0270, e.z), .0032, M["black"], f, 12)
    kit.lathe("head badge", [(.0, .0032), (.013, .0032), (.0155, .002), (.0165, 0)], (STEER_TOP+STEER_LOW)/2 + AHEAD*.0222 - DOWN*.004, AHEAD, M["steel"], f, 40)
    kit.lathe("head badge ring", [(.0075, .0034), (.0085, .0042), (.0108, .0042), (.0115, .0034)], (STEER_TOP+STEER_LOW)/2 + AHEAD*.0222 - DOWN*.004, AHEAD, M["gloss"], f, 40)
    kit.lathe("seat clamp", [(.0178, 0), (.0215, 0), (.022, .001), (.022, .013), (.0215, .014), (.0178, .014)], POST_LOW + UP*.002, UP, M["black"], f, 40)
    kit.box("clamp lug", POST_LOW + UP*.009 + V(-.026, 0, -.008), (.014, .02, .012), M["black"], f, Matrix.Rotation(-.36, 3, "Y"))
    # logo along the down tube, tops of the letters facing the cockpit triangle
    mid = (px(1222, 838) + px(1350, 545))/2
    run = (px(1350, 545) - px(1222, 838))
    foil = sticker("knolly", foil=True)
    for s in (1, -1):
        n = V(0, s, 0)
        u = run.normalized() * (-s)
        kit.decal(f"KNOLLY {'left' if s > 0 else 'right'}", mid + V(.006, 0, -.002), u, .315, .050, [down], foil, f, n, 120, 24)
    return down


def rear(M, g):
    """Chainstays, seatstays, links, rocker and shock."""
    P, T = M["paint"], M["teal"]
    cs, ss = g["chainstay"], g["seatstay"]
    mm = .001
    for s in (1, -1):
        S = "L" if s > 0 else "R"
        # chainstay: forged yoke in front, straight tube, clevis at the Horst pivot
        q = [(MAIN + V(.002, s*.030, 0), .036, .014), (MAIN + V(-.03, s*.036, -.006), .034, .016), (V(.352, s*.045, .374), .034, .018),
             (V(.30, s*.052, .363), .033, .019), (V(.20, s*.061, .355), .030, .019), (V(.125, s*.067, .348), .027, .017), (V(.083, s*.069, .345), .024, .012)]
        stay = kit.loft(f"chainstay {S}", q, P, cs, 3.4, 10, section=SLAB)
        kit.weld(V(.318, s*.050, .3665), V(1, 0, .1), .034, .020, P, cs, power=3.4, r=.0016)
        kit.weld(V(.150, s*.065, .350), V(1, 0, .05), .029, .019, P, cs, power=3.4, r=.0016)
        for p, r in ((MAIN, .0125), (HORST, .0085)):
            y = s*(.0375 if p is MAIN else .0755)
            pivot(M, p + V(0, y, 0), s, r, cs)
        if s > 0:
            kit.decal("nsmba sticker", V(.218, 0, .3565), V(-1, 0, -.055), .063, .0275, [stay], sticker("nsmba", foil=True), cs, (0, 1, 0), 40, 14)
        # seatstay and dropout
        q = [(STAY + V(-.010, s*.036, -.006), .028, .020), (STAY + V(-.05, s*.043, -.030), .029, .019), (V(.20, s*.056, .505), .028, .018), (V(.10, s*.066, .441), .027, .017), (V(.062, s*.069, .417), .028, .013)]
        stay = kit.loft(f"seatstay {S}", q, T, ss, 3.2, 10, section=SLAB)
        kit.weld(V(.076, s*.068, .426), V(1, 0, .63), .029, .016, T, ss, power=3.2, r=.0015)
        kit.weld(STAY + V(-.03, s*.040, -.018), V(1, 0, .6), .030, .021, T, ss, power=3.2, r=.0015)
        drop = [(.088, .437), (.050, .412), (.012, .394), (-.014, .384), (-.017, .368), (-.006, .359), (.03, .356), (.065, .335), (.083, .332), (.094, .345), (.084, .358), (.066, .372), (.062, .392), (.078, .412)]
        kit.plate(f"dropout {S}", [kit.rounded(drop, .010), kit.circle(.006, 24, 0, .375)], .010, T, ss, s*.0735, .0015)
    kit.rod("axle", REAR + V(0, .0835, 0), REAR - V(0, .083, 0), .0062, M["black"], ss)
    kit.lathe("axle head", [(.003, .0005), (.0035, .002), (.0075, .002), (.009, .001), (.0092, 0)], REAR + V(0, .0838, 0), (0, 1, 0), M["red"], ss, 24)
    kit.loft("seatstay bridge", [(V(.285, .040, .566), .020, .016), (V(.292, 0, .574), .018, .014), (V(.285, -.040, .566), .020, .016)], T, ss, 2.6, 8, 24, (1, 0, 0))
    dl = [o for o in kit.COLLECTION.objects if o.name.startswith("dropout L")]
    kit.decal("PM180", V(.034, 0, .390), V(-.92, 0, -.42), .036, .0095, dl, sticker("pm180", "#d8dcdc"), ss, (0, 1, 0), 10, 4)

    # lower link, coupler, rocker: black machined plates outside the seat tube
    for s in (1, -1):
        def forged(name, circles, thick, y, grp, holes=()):
            return kit.plate(name, [kit.hull(circles)] + [list(h) for h in holes], thick, M["gloss"], grp, s*y, .002)
        a, b = STAY, LINK
        forged("lower link", [(a.x, a.z, .0125), (b.x, b.z, .0145)], .009, .0405, g["link"])
        m = STAY.lerp(ARM, .5)
        d = (ARM - STAY)
        n = V(-d.z, 0, d.x).normalized()
        hole = [STAY.lerp(ARM, .27) + n*.004, STAY.lerp(ARM, .75) + n*.004, STAY.lerp(ARM, .75) - n*.004, STAY.lerp(ARM, .27) - n*.004]
        forged("coupler", [(a.x, a.z, .0135), (ARM.x, ARM.z, .0095)], .009, .0505, g["coupler"], [kit.rounded([(q.x, q.z) for q in hole], .003)])
        arc = [(ARM + V(0, 0, .010)), px(958, 706, -45), px(1005, 701, -45), SHOCK + V(-.012, 0, .013), SHOCK + V(.009, 0, .011), SHOCK + V(.0125, 0, -.008),
               ROCK + V(.022, 0, .010), ROCK + V(.015, 0, -.013), ROCK + V(-.004, 0, -.017), ROCK + V(-.017, 0, -.004), px(990, 727, -45), px(960, 730, -45), ARM + V(.002, 0, -.0095), ARM + V(-.0095, 0, 0)]
        kit.plate("rocker", [kit.rounded([(q.x, q.z) for q in arc], .012, 7)], .010, M["gloss"], g["rocker"], s*.0405, .0025)
        for p, y, r, grp in ((STAY, .055, .0105, "coupler"), (ARM, .055, .0068, "coupler"), (LINK, .045, .0112, "link"), (ROCK, .0455, .0125, "rocker"), (SHOCK, .0455, .0112, "rocker")):
            pivot(M, p + V(0, s*y, 0), s, r, g[grp])
    kit.rod("shock bolt", SHOCK + V(0, .038, 0), SHOCK - V(0, .038, 0), .005, M["black"], g["rocker"])

    # Fox Float X2: head, reservoir and gold body move with the rocker; the air can stays with the frame
    up, can = g["shock"], g["can"]
    ax = (FOOT - SHOCK).normalized()
    ac = V(-ax.z, 0, ax.x)
    if ac.x < 0:
        ac = -ac
    L = (FOOT - SHOCK).length
    kit.lathe("shock eye", [(.004, -.016), (.0125, -.016), (.0135, -.015), (.0135, .015), (.0125, .016), (.004, .016)], SHOCK, (0, 1, 0), M["black"], up, 30)
    kit.lathe("shock head", [(0, .004), (.017, .004), (.019, .006), (.0195, .022), (.0175, .025), (.0165, .025)], SHOCK, ax, M["black"], up, 40)
    kit.loft("shock bridge", [(SHOCK + ax*.012, .024, .030), (SHOCK + ac*.024 - ax*.004, .025, .032), (SHOCK + ac*.045 - ax*.012, .022, .030)], M["black"], up, 3, 8, 32)
    kit.rod("shock body", SHOCK + ax*.02, SHOCK + ax*(L*.62), .0152, M["kashima"], up, 48)
    ro = SHOCK + ac*.052 + ax*.002
    kit.lathe("reservoir", [(0, -.010), (.012, -.010), (.0145, -.008), (.0145, .004), (.0172, .006), (.0172, .056), (.0155, .060), (0, .060)], ro, ax, M["black"], up, 44)
    kit.lathe("dial", [(0, -.022), (.007, -.022), (.0105, -.020), (.011, -.011), (0, -.011)], ro, ax, M["blue"], up, 24)
    kit.lathe("dial small", [(0, .0), (.005, .0), (.006, .001), (.006, .007), (0, .007)], SHOCK + ac*.037 + V(0, .014, 0), (0, 1, 0), M["red"], up, 20)
    kit.lathe("dial blue", [(0, .009), (.007, .009), (.0088, .007), (.009, 0), (0, 0)], SHOCK + ac*.044 - ax*.012 + V(0, .014, 0), (0, 1, 0), M["blue"], up, 24)
    kit.lathe("air can", [(.0155, L*.40), (.022, L*.40), (.0245, L*.42), (.0268, L*.44), (.0272, L*.70), (.0255, L*.725), (.0245, L*.73), (.0245, L*.835), (.022, L*.86), (.012, L*.885), (0, L*.885)], SHOCK, ax, M["matte"], can, 56)
    kit.lathe("can seal", [(.0155, L*.392), (.0195, L*.392), (.0198, L*.402), (.0155, L*.402)], SHOCK, ax, M["black"], can, 40)
    kit.lathe("shock foot", [(.004, -.0125), (.0115, -.0125), (.0125, -.0115), (.0125, .0115), (.0115, .0125), (.004, .0125)], FOOT, (0, 1, 0), M["black"], can, 30)
    kit.rod("shock shaft", SHOCK + ax*L*.87, FOOT - ax*.006, .011, M["black"], can)
    kit.rod("shock valve", SHOCK + ax*L*.44 + ac*.02 + V(0, .01, 0), SHOCK + ax*L*.35 + ac*.024 + V(0, .012, 0), .004, M["black"], can, 14)
    cans = [o for o in kit.COLLECTION.objects if o.name in ("air can", "reservoir")]
    for s in (1, -1):
        n = V(0, s, 0)
        by = {o.name: o for o in cans}
        kit.wrap_decal("shock FOX", SHOCK + ax*L*.565 + ac*.001, -ax*s, .054, .0357, SHOCK, .0272, by["air can"], sticker("fox", "#a3a7ab", worn=.75), can, n)
        kit.wrap_decal("reservoir FOX", ro + ax*.032 - ac*.0065, -ax*s, .036, .0238, ro, .0172, by["reservoir"], sticker("fox", "#dcdfe1", worn=.2), up, n, 40, 24)
        kit.wrap_decal("reservoir X2", ro + ax*.026 + ac*.0085, -ax*s, .017, .0085, ro, .0172, by["reservoir"], sticker("x2", "#b99a45"), up, n, 16, 10)

    # rear brake: the green Maven caliper sits above the rotor on the left
    caliper(M, ss, REAR + V(.030, .0475, .098), .30, 1.)


def pivot(M, at, s, r, group):
    kit.lathe("pivot", [(0, -.002), (r, -.002), (r, .0012), (r-.0012, .0024), (r*.62, .0024), (r*.56, .0010), (r*.34, .0010), (r*.32, .0024), (r*.2, .0024), (r*.18, -.001), (0, -.001)], at, (0, s, 0), M["black"], group, 30)


def caliper(M, group, at, angle, flip):
    """Four piston caliper. Its long side runs along the rotor's rim."""
    R = Matrix.Rotation(angle, 4, "Y")
    before = set(kit.COLLECTION.objects)
    out = [(-.034, -.012), (-.030, .010), (-.016, .017), (.016, .017), (.031, .010), (.035, -.011), (.022, -.018), (-.022, -.018)]
    win = kit.rounded([(-.0055, .002), (.0055, .002), (.0055, .013), (-.0055, .013)], .002)
    G = M["green"]
    for s in (1, -1):
        kit.plate("caliper half", [kit.rounded(out, .007)], .0165, G, None, s*.0125, .0025)
        for x in (-.0165, .0165):
            kit.lathe("piston cap", [(0, .0025), (.0085, .0025), (.0105, .0015), (.0112, 0)], V(x, s*.0205, -.003), (0, s, 0), G, None, 30)
            kit.lathe("piston ring", [(.0060, .0027), (.0066, .0036), (.0078, .0036), (.0084, .0026)], V(x, s*.0205, -.003), (0, s, 0), M["black"], None, 26)
        kit.box("rib", V(0, s*.0205, .0045), (.016, .004, .010), G, None, bevel=.0012)
    for x in (-.0265, .0265):
        kit.lathe("caliper bolt", [(0, .003), (.0022, .003), (.0024, .0055), (.0046, .0055), (.005, .005), (.005, 0)], V(x, .0205, .003), (0, 1, 0), M["black"], None, 16)
        kit.rod("mount bolt", V(x*1.22, 0, -.022), V(x*1.22, 0, .010), .0052, M["black"], None, 16)
        kit.box("mount", V(x*1.12, 0, -.020), (.017, .015, .018), M["black"], None)
    kit.rod("bleed", V(.0, .0, .012), V(.0, .0, .0235), .004, M["black"], None, 14)
    kit.rod("banjo", V(.030, -.004, .008), V(.046, -.004, .014), .0043, M["black"], None, 14)
    body = [o for o in kit.COLLECTION.objects if o not in before and o.name.startswith("caliper half")][:1]
    kit.box("name plate", V(0, .0212, -.0118), (.034, .0016, .0085), G, None, bevel=.0006)
    np_ = [o for o in kit.COLLECTION.objects if o not in before and o.name.startswith("name plate")]
    kit.decal("MAVEN", V(0, 0, -.0118), V(-1, 0, 0), .025, .0050, np_, sticker("maven", "#0a1514"), None, (0, 1, 0), 6, 3)
    for o in [o for o in kit.COLLECTION.objects if o not in before]:
        o.data.transform(Matrix.Translation(at) @ R)
        kit.attach(o, group)


# ---------------------------------------------------------------- fork and cockpit

def fork(M, g):
    st, lo = g["steer"], g["lower"]
    crown = STEER_LOW + DOWN*.017
    leg = .067
    kit.lathe("crown race", [(.018, 0), (.0275, 0), (.0275, .006), (.02, .008)], STEER_LOW + DOWN*.0005, DOWN, M["black"], st, 40)
    kit.loft("crown", [(crown + V(0, y, 0) + DOWN*d + AHEAD*.004, h, w) for y, d, h, w in ((-.088, .024, .050, .030), (-.067, .020, .056, .050), (-.03, .010, .046, .05), (0, .006, .040, .052), (.03, .010, .046, .05), (.067, .020, .056, .050), (.088, .024, .050, .030))], M["gloss"], st, 3, 8, 40, tuple(AHEAD))
    axle_d = (FRONT - STEER_LOW).dot(DOWN)
    for s in (1, -1):
        o = STEER_LOW + V(0, s*leg, 0) + AHEAD*.006
        kit.lathe("crown clamp", [(0, .004), (.017, .004), (.0225, .007), (.0245, .010), (.0245, .066), (.0235, .068), (.0195, .068)], o, DOWN, M["gloss"], st, 48)
        kit.lathe("fork cap", [(0, -.007), (.008, -.007), (.013, -.005), (.0165, 0), (.0175, .005), (0, .005)], o, DOWN, M["blue"], st, 36)
        kit.rod("stanchion", o + DOWN*.05, o + DOWN*(axle_d - .15), .019, M["kashima"], st, 56)
        top = axle_d - .328
        body = [(.0195, top), (.0232, top), (.0240, top+.002), (.0240, top+.024), (.0232, top+.027), (.0226, top+.05), (.0222, axle_d-.09), (.0225, axle_d-.01), (.0215, axle_d+.024), (.018, axle_d+.030), (0, axle_d+.030)]
        lower = kit.lathe(f"lower leg {'L' if s > 0 else 'R'}", body, o, DOWN, M["gloss"], lo, 64)
        kit.lathe("wiper", [(.0191, top-.006), (.0205, top-.006), (.0225, top-.002), (.0228, top), (.0195, top)], o, DOWN, M["matte"], lo, 48)
        kit.loft("fork dropout", [(o + DOWN*(axle_d-.004), .046, .030), (o + DOWN*(axle_d+.0) + AHEAD*.018, .040, .024), (FRONT + V(0, s*.064, 0), .033, .019)], M["gloss"], lo, 2.6, 8, 32)
        kit.lathe("axle end", [(0, .006), (.004, .006), (.0045, .003), (.0085, .003), (.0115, .001), (.012, -.01)], FRONT + V(0, s*.0735, 0), (0, s, 0), M["black"], lo, 28)
        side = V(0, s, 0)
        # FOX reads upwards, letter tops facing forwards; its tail runs round the back of the leg
        leg_r = .0224
        kit.wrap_decal("fork FOX", o + DOWN*(axle_d-.100) - AHEAD*.0125, -DOWN*s, .112, .074, o, leg_r, lower, sticker("fox", "#ff4a08", rough=.3), lo, side)
        kit.wrap_decal("fork 38", o + DOWN*(axle_d-.176) - AHEAD*.004, -DOWN*s, .017, .030, o, leg_r, lower, sticker("38", "#c9ccd0"), lo, side, across=s)
        kit.wrap_decal("fork block", o + DOWN*(axle_d-.232) + AHEAD*.004, -DOWN*s, .056, .030, o, leg_r, lower, sticker("block", "#8f959b"), lo, side, across=s)
    kit.rod("front axle", FRONT + V(0, .07, 0), FRONT - V(0, .07, 0), .0075, M["black"], lo)
    # arch in front of the legs
    base = STEER_LOW + DOWN*(axle_d - .318) + AHEAD*.024
    arch = [(-.067, .012), (-.066, -.030), (-.056, -.082), (-.030, -.112), (0, -.120), (.030, -.112), (.056, -.082), (.066, -.030), (.067, .012)]
    kit.loft("arch", [(base + V(0, y, 0) + DOWN*d, .017, .024) for y, d in arch], M["gloss"], lo, 3, 8, 24, tuple(AHEAD))
    kit.loft("arch rib", [(base + V(0, y*.86, 0) + DOWN*(d*.80+.004) - AHEAD*.004, .010, .014) for y, d in arch], M["gloss"], lo, 3, 8, 20, tuple(AHEAD))
    # mudguard: a thin curved sheet over the tyre
    vs, fs = [], []
    ang = np.radians(np.linspace(-58, -17, 40))
    for a in ang:
        t = (a - ang[0])/(ang[-1] - ang[0])
        half = .040 + .010*math.sin(math.pi*min(t*1.4, 1)) - .012*max(t-.75, 0)*4
        r = .386 + .010*(1-t)**3
        for k in np.linspace(-1, 1, 17):
            q = FRONT + V(math.sin(a), 0, math.cos(a))*(r - .020*abs(k)**2.5) + V(0, k*half, 0)
            vs.append(q)
    n = 17
    fs = [(i*n+j, i*n+j+1, (i+1)*n+j+1, (i+1)*n+j) for i in range(39) for j in range(16)]
    guard = kit.mesh("mudguard", vs, fs, M["matte"], 40, lo)
    m = guard.modifiers.new("thick", "SOLIDIFY")
    m.thickness = .0022
    # front caliper, behind the left leg
    caliper(M, lo, FRONT + V(-.098, .0405, .026), -1.32, 1.)

    # headset, stem, bar
    kit.lathe("headset top", [(.0145, 0), (.0225, 0), (.0225, -.004), (.018, -.009), (.0145, -.009)], STEER_TOP, DOWN, M["black"], st, 40)
    kit.lathe("spacers", [(.0145, -.009), (.0175, -.009), (.0175, -STACK+.022), (.0168, -STACK+.0215), (.0168, -STACK+.019), (.0145, -STACK+.019)], STEER_TOP, DOWN, M["black"], st, 40)
    sc = STEER_TOP - DOWN*STACK
    kit.lathe("stem clamp", [(0, -.021), (.0175, -.021), (.0205, -.019), (.0205, .019), (.0195, .0205), (0, .0205)], sc, DOWN, M["black"], st, 40)
    kit.loft("stem", [(sc, .036, .034), (sc.lerp(BAR, .6), .036, .040), (BAR - AHEAD*.004, .042, .050)], M["black"], st, 3.4, 8, 36)
    kit.lathe("stem face", [(.0175, -.026), (.0245, -.026), (.0255, -.0245), (.0255, .0245), (.0245, .026), (.0175, .026)], BAR, (0, 1, 0), M["black"], st, 40)
    for y in (-.018, .018):
        for z in (-.0155, .0155):
            kit.rod("stem bolt", BAR + V(.010, y, z), BAR + V(.0265, y, z), .0035, M["steel"], st, 14)
    ys = np.concatenate([np.linspace(-.4, -.05, 40), [0], np.linspace(.05, .4, 40)])
    kit.tube("handlebar", [bar_at(y) for y in ys], [.0111]*18 + [.0135]*2 + [.0175]*4 + [.0135]*2 + [.0111]*18, M["black"], st, smooth=False, sides=28)
    for s in (1, -1):
        a, b = bar_at(s*.405), bar_at(s*.272)
        d = (b-a).normalized()
        n = 26
        prof = [(0, 0), (.0150, 0), (.0168, .0015), (.0168, .008)]
        for i in range(n):
            z = .009 + i*.0043
            prof += [(.0158, z), (.0164, z+.0008), (.0164, z+.0026), (.0158, z+.0034)]
        prof += [(.0165, .1225), (.0165, .130), (.0155, .132), (.011, .132)]
        kit.lathe("grip", prof, a, d, M["grip"], st, 40)
        lever(M, st, s)


LEVER = V(.80, 0, -.60)              # levers point forwards and down


def blade_at(s, y):
    """Middle of the brake lever's blade, y metres out from its clamp."""
    return bar_at(s*.232) + LEVER*(.028 + (.026 if y < .1 else .022)) + V(0, s*y, 0)


def lever(M, st, s):
    at = bar_at(s*.232)
    f = LEVER
    dn = V(-.6, 0, -.8)
    kit.lathe("lever clamp", [(.0112, -.006), (.0160, -.006), (.0165, -.005), (.0165, .005), (.0160, .006), (.0112, .006)], at, (0, 1, 0), M["black"], st, 30)
    o = at + f*.028
    kit.loft("lever body", [(o + V(0, s*.040, 0), .017, .020), (o + V(0, s*.012, 0), .023, .024), (o + V(0, -s*.030, 0) + f*.004, .021, .021), (o + V(0, -s*.062, 0) + f*.010, .015, .015)], M["black"], st, 2.8, 8, 30, tuple(f))
    kit.rod("lever pivot", o + V(0, s*.034, 0) + dn*.013, o + V(0, s*.034, 0) - dn*.013, .005, M["steel"], st, 16)
    kit.loft("lever blade", [(o + V(0, s*.034, 0) + f*.012, .008, .014), (o + V(0, s*.06, 0) + f*.026, .007, .012), (o + V(0, s*.09, 0) + f*.026, .007, .011), (o + V(0, s*.118, 0) + f*.022, .008, .012), (o + V(0, s*.128, 0) + f*.030, .008, .010)], M["black"], st, 2.6, 8, 24, tuple(f))
    # dropper lever (left) and shifter (right) under the bar
    kit.box("remote", at + V(.004, -s*.018, -.026), (.034, .026, .020), M["matte"], st, bevel=.005)
    kit.loft("paddle", [(at + V(-.004, 0, -.030), .008, .012), (at + V(-.028, s*.022, -.036), .006, .018), (at + V(-.040, s*.034, -.034), .004, .020)], M["matte"], st, 2.8, 8, 20)


def cables(M, g):
    st, f = g["steer"], g["frame"]
    c = M["cable"]
    a = bar_at(.232) + V(.032, -.062, -.012)
    b = bar_at(-.232) + V(.032, .062, -.012)
    loop = px(1614, 325) + DOWN*(.068-STACK)
    # rear brake and dropper into the head tube ports, shifter into the other side, front brake to the caliper
    port = px(1436, 452)
    kit.tube("rear hose", [b, b + V(.05, .02, .0), loop + V(-.01, .0, .0), loop + V(-.02, .035, -.06), px(1530, 410) + V(0, .042, 0), port + V(.012, .031, .002), port + V(-.01, .024, -.006)], .0026, c, st)
    kit.tube("dropper cable", [bar_at(.21) + V(.02, -.02, -.026), bar_at(.15) + V(.09, -.03, -.03), loop + V(-.035, .01, -.012), px(1560, 392) + V(0, .034, 0), px(1490, 432) + V(0, .030, 0), port + V(-.006, .025, 0)], .0022, c, st)
    kit.tube("shift cable", [bar_at(-.21) + V(.02, .02, -.026), bar_at(-.15) + V(.09, .03, -.03), loop + V(-.03, -.01, -.02), px(1560, 392) + V(0, -.034, 0), px(1490, 432) + V(0, -.030, 0), port + V(-.006, -.025, 0)], .0022, c, st)
    arch = px(1652, 615)
    kit.tube("front hose", [a, a + V(.05, -.03, .0), loop + V(.0, .01, -.005), px(1650, 400) + V(0, .03, 0), px(1657, 470) + V(0, .045, 0), px(1650, 560) + V(0, .055, 0), arch + V(0, .060, -.02), px(1672, 700) + V(0, .072, 0), px(1702, 800) + V(-.03, .070, 0), px(1705, 900) + V(-.02, .062, 0), FRONT + V(-.100, .040, .068)], .0026, c, st)
    ss = g["seatstay"]
    kit.tube("rear hose, stay", [REAR + V(.076, .0435, .101), REAR + V(.115, .050, .118), V(.19, .062, .521), V(.27, .054, .574), STAY + V(-.02, .049, .014), STAY + V(.03, .044, .030)], .0026, c, ss)
    kit.tube("rear hose, link", [STAY + V(.02, .043, .029), STAY + V(.06, .040, .030), STAY + V(.10, .034, .006), LINK + V(.012, .025, .012)], .0026, c, f)


# ---------------------------------------------------------------- everything else

def seat(M, g):
    p = g["post"]
    f = g["frame"]
    kit.lathe("post collar", [(.0135, 0), (.019, 0), (.0195, .002), (.0195, .030), (.018, .034), (.0165, .038), (.0135, .038)], POST_LOW + UP*.016, UP, M["black"], f, 40)
    kit.rod("post", POST_LOW - UP*.10, POST_TOP, .0127, M["black"], p, 40)
    kit.rod("post head", POST_TOP - UP*.004, POST_TOP + UP*.022, .016, M["black"], p, 30)
    top = POST_TOP + UP*.032
    kit.box("rail clamp", top, (.044, .046, .016), M["black"], p, bevel=.005)
    for s in (1, -1):
        rail = [top + V(.125, s*.006, .032), top + V(.075, s*.018, .006), top + V(.03, s*.022, .004), top + V(-.045, s*.022, .004), top + V(-.09, s*.030, .012), top + V(-.112, s*.040, .034)]
        kit.tube("rail", rail, .0035, M["steel"], p)
    # shell: width and height along its 270 mm
    prof = [(-.125, .036, .046, .030), (-.118, .062, .048, .040), (-.095, .073, .046, .046), (-.06, .070, .042, .040), (-.02, .050, .038, .032), (.03, .030, .038, .028), (.08, .023, .038, .026), (.12, .0205, .036, .024), (.142, .016, .032, .022), (.148, .007, .027, .014)]
    d = kit.bezier(prof, 8)
    ks = np.linspace(-1, 1, 33)
    vs = []
    for x, w, z, drop in d:
        for k in ks:
            e = abs(k)
            y = w*math.sin(k*math.pi/2*.98)
            sink = drop*max(0, (e-.45)/.55)**2.1
            channel = .0045*math.exp(-(k/.16)**2)*(1 if -.1 < x < .09 else .2)
            vs.append(top + V(x+.005, y, z - sink - channel + .006))
    m = len(ks)
    fs = [(i*m+j, (i+1)*m+j, (i+1)*m+j+1, i*m+j+1) for i in range(len(d)-1) for j in range(m-1)]
    shell = kit.mesh("saddle", vs, fs, M["saddle"], 0, p)
    md = shell.modifiers.new("thick", "SOLIDIFY")
    md.thickness, md.offset = .006, -1
    for s in (1, -1):
        kit.decal("saddle print", top + V(.085, 0, .030), V(-s, 0, 0), .060, .0075, [shell], sticker("saddle", "#c9c9c9"), p, (0, s, 0), 20, 3)


def bottle(M, g):
    f = g["frame"]
    # The cage sits on the down tube's inside face, near the logo, with the pump on the left.
    a, b = px(1250, 812), px(1345, 590)
    d = (b - a).normalized()
    n = V(-d.z, 0, d.x)
    if n.x > 0:
        n = -n
    o = a + d*.050 + n*.066
    prof = [(0, 0), (.028, 0), (.0345, .004), (.0365, .012), (.0365, .060), (.0365, .085), (.0345, .100), (.0300, .114), (.0300, .124), (.0345, .136), (.0355, .150), (.0335, .158),
            (.0335, .160), (.0350, .161), (.0350, .184), (.0330, .187), (.017, .191), (.013, .194), (.013, .204), (0, .204)]
    kit.lathe("bottle", prof[:12], o, d, M["bottle"], f, 64)
    kit.lathe("bottle cap", prof[12:], o, d, M["matte"], f, 56)
    kit.lathe("bottle spout", [(0, .200), (.0095, .200), (.0095, .212), (.0130, .213), (.0140, .219), (.0130, .226), (0, .228)], o, d, M["matte"], f, 32)
    body = [q for q in kit.COLLECTION.objects if q.name == "bottle"]
    for s in (1, -1):
        kit.decal("bottle print", o + d*.052 - n*.0*s, V(-s*.93, 0, .36*0) * 1. if False else (-n*s if n.x*s > 0 else n*s), .046, .040, body, sticker("bottle", "#a9ad98", rough=.4), f, (0, s, 0), 24, 14)
    # cage: side wings and a band
    for s in (1, -1):
        w = [o + d*.004 - n*.040 + V(0, s*.014, 0), o + d*.030 - n*.026 + V(0, s*.034, 0), o + d*.070 + n*.004 + V(0, s*.0395, 0), o + d*.092 + n*.026 + V(0, s*.029, 0), o + d*.098 + n*.0385 + V(0, s*.004, 0)]
        kit.loft("cage wing", [(q, .014, .0032) for q in w], M["matte"], f, 3, 10, 20, (0, 0, 1) if False else tuple(V(*w[2]) - o - d*.07))
        w = [o + d*.004 - n*.036 + V(0, s*.012, 0), o + d*.000 - n*.020 + V(0, s*.030, 0), o - d*.002 + n*.010 + V(0, s*.026, 0), o - d*.003 + n*.022]
        kit.tube("cage foot", w, .0036, M["matte"], f)
    kit.box("cage spine", o + d*.055 - n*.0425, (.016, .028, .130), M["matte"], f, Matrix.Rotation(math.atan2(d.x, d.z), 3, "Y"), .004)
    # OneUp pump
    q = o - d*.022 - n*.026 + V(0, .046, 0)
    kit.lathe("pump", [(0, 0), (.0125, 0), (.0135, .002), (.0135, .072), (.0122, .075), (.0122, .078), (.0148, .080), (.0148, .150), (.0156, .152), (.0156, .166), (.0145, .169), (0, .169)], q, d, M["black"], f, 40)
    kit.loft("pump head", [(q - d*.004 - n*.004, .024, .024), (q - d*.010 + n*.010, .020, .022), (q - d*.011 + n*.030, .017, .018)], M["black"], f, 3, 8, 28)
    kit.lathe("pump ring", [(.0085, 0), (.0100, 0), (.0100, .004), (.0085, .004)], q - d*.011 + n*.030, n, M["gold"], f, 28)
    for k in (.040, .098):
        kit.lathe("pump strap", [(.0138 if k < .08 else .0150, 0), (.0168, 0), (.0168, .011), (.0138 if k < .08 else .0150, .011)], q + d*k, d, M["matte"], f, 36)
        kit.box("pump mount", q + d*(k+.0055) + V(0, -.024, 0) + n*.006, (.016, .034, .010), M["matte"], f, Matrix.Rotation(math.atan2(d.x, d.z), 3, "Y"), .003)
    pump = [x for x in kit.COLLECTION.objects if x.name == "pump"]
    kit.decal("ONEUP", q + d*.118, -d, .044, .0085, pump, sticker("oneup", "#c4c6c8"), f, (0, 1, 0), 16, 5)


def strapped_tube(M, g):
    """Spare tube rolled up behind the shock, held to the seat tube by a grey strap."""
    f = g["frame"]
    a, b = px(1058, 862), px(1036, 928)
    c = px(1008, 905) + V(-.004, 0, 0)
    ax = (px(1021, 830) - px(1062, 938)).normalized()
    n = V(-ax.z, 0, ax.x)
    n = -n if n.x > 0 else n
    coil = []
    for i in range(5*26):
        t = i/26
        r = .3 + .7*((t % 1) if False else t/5)
        an = 2*math.pi*t
        coil.append(c + ax*(math.cos(an)*.037*r*1.05) + n*(math.sin(an)*.018*r))
    roll = kit.loft("rolled tube", [(q, .0052, .050) for q in coil], M["strap"], f, 3, 1, 16)
    kit.loft("strap", [(px(1040, 885) + ax*0 + n*k + V(0, y, 0), .022, .002) for k, y in ((-.026, .0), (-.022, .027), (.0, .031), (.030, .030), (.052, .026), (.060, 0), (.052, -.026), (.030, -.030), (0, -.031), (-.022, -.027), (-.026, 0))], M["matte"], f, 4, 8, 16, tuple(n), caps=False)


def drivetrain(M, g):
    c = g["crank"]
    kit.rod("spindle", BB + V(0, .062, 0), BB - V(0, .062, 0), .0145, M["black"], c, 30)
    for s in (1, -1):
        kit.lathe("bb cup", [(.015, 0), (.0215, 0), (.022, .001), (.022, .008), (.0205, .009), (.015, .009)], BB + V(0, s*.0365, 0), (0, s, 0), M["black"], g["frame"], 40)
        # arm: tapers to the pedal and leans outwards
        e = V(s*CRANK, 0, 0)
        y0, y1 = s*.064, s*.079
        arm = kit.loft(f"crank arm {'L' if s > 0 else 'R'}", [(BB + e*-.105 + V(0, y0, 0), .026, .010), (BB + e*-.06 + V(0, y0, 0), .040, .016), (BB + e*.03 + V(0, y0, 0), .043, .018), (BB + e*.20 + V(0, y0+s*.001, 0), .036, .018),
                                              (BB + e*.55 + V(0, (y0+y1)/2, 0), .031, .0165), (BB + e*.90 + V(0, y1, 0), .031, .0150), (BB + e*1.02 + V(0, y1, 0), .030, .0145), (BB + e*1.085 + V(0, y1, 0), .017, .010)],
                       M["silver"], c, 3.4, 10, 44)
        kit.lathe("crank bolt", [(0, -.004), (.0045, -.004), (.005, .001), (.0125, .001), (.014, .0025), (.016, .0025), (.0165, 0)][::1], BB + V(0, s*.0735, 0), (0, s, 0), M["black"], c, 36)
        kit.decal("GX panel", BB + e*.46, V(-s, 0, 0)*s*s, .052, .0165, [arm], simple("GX panel", "#0b0c0d", 0, .3, coat=1.), c, (0, s, 0), 14, 4, .0002)
        kit.decal("GX", BB + e*.46, V(-s, 0, 0), .019, .0095, [arm], sticker("gx", "#e4e6e8"), c, (0, s, 0), 10, 4, .0005)
        pedal(M, g["pedalL" if s > 0 else "pedalR"], PL if s > 0 else PR, s)
    r = .0127*32/(2*math.pi)
    win = []
    for i in range(5):
        a = 2*math.pi*i/5
        w = [(.030, a-.40), (.030, a+.40), (.052, a+.47), (.052, a-.47)]
        win.append(kit.rounded([(p*math.cos(q), p*math.sin(q)) for p, q in w], .006))
    ring = [(-x, z) for x, z in cog(32, r)]
    kit.plate("chainring", [ring] + win + [kit.circle(.014, 30)], .0035, M["black"], c, -.052, .0004, (BB.x, BB.z))


def pedal(M, group, at, s):
    """Flat pedal, platform in the xy plane."""
    c = at + V(0, s*.058, 0)
    kit.rod("pedal axle", at - V(0, s*.012, 0), at + V(0, s*.10, 0), .0062, M["steel"], group, 20)
    L, W = .052, .050
    outer = kit.rounded([(-L*.72, -W), (L*.72, -W), (L, -W*.55), (L, W*.55), (L*.72, W), (-L*.72, W), (-L, W*.55), (-L, -W*.55)], .010)
    holes = [kit.rounded([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], .005) for x0, x1 in ((-L*.80, -.013), (.013, L*.80)) for y0, y1 in ((-W*.80, -.005), (.005, W*.80))]
    ob = kit.plate("pedal body", [outer] + holes, .0135, M["pedal"], None, 0, .002)
    ob.data.transform(Matrix.Translation(c) @ Matrix.Rotation(math.pi/2, 4, "X"))
    kit.attach(ob, group)
    kit.rod("pedal bearing", c - V(0, .046, 0), c + V(0, .046, 0), .0095, M["pedal"], group, 24)
    pins = []
    for x, y in [(-.047, -.022), (-.047, 0), (-.047, .022), (.047, -.022), (.047, 0), (.047, .022), (-.034, -.046), (.034, -.046), (-.034, .046), (.034, .046)]:
        pins.append(kit.rod("pin", c + V(x, y, -.0115), c + V(x, y, .0115), .0019, M["steel"], None, 8, .0004))
    kit.attach(kit.join("pedal pins", pins), group)


def derailleur(M, g):
    ss = g["seatstay"]
    y = -.080
    a = REAR + V(.0, y, -.012)
    kit.loft("mech hanger", [(REAR + V(.004, y-.004, .004), .022, .012), (REAR + V(-.012, y-.008, -.028), .026, .016), (REAR + V(.002, y-.012, -.052), .030, .022)], M["black"], ss, 3, 8, 28)
    kit.loft("mech body", [(REAR + V(.002, y-.012, -.050), .030, .020), (REAR + V(.030, y-.018, -.068), .026, .026), (REAR + V(.052, y-.010, -.092), .038, .024)], M["matte"], ss, 3, 8, 32)
    k = REAR + V(.053, -.062, -.095)
    kit.lathe("mech clutch", [(0, -.028), (.017, -.028), (.0205, -.025), (.0205, .010), (0, .010)], k, (0, 1, 0), M["black"], ss, 40)
    low = REAR + V(-.022, -.052, -.195)
    for q in (-.0065, .0065):
        kit.plate("cage", [kit.hull([(k.x, k.z, .013), ((k.x+low.x)/2+.008, (k.z+low.z)/2, .010), (low.x, low.z, .017)]), kit.hull([((k.x*.64+low.x*.36), (k.z*.64+low.z*.36), .0045), ((k.x*.38+low.x*.62), (k.z*.38+low.z*.62), .0065)])], .002, M["black"], ss, -.055+q, .0004)
    for p, t in ((k + V(-.012, 0, -.018), 12), (low, 14)):
        rr = .0127*t/(2*math.pi)
        kit.plate("jockey", [cog(t, rr), kit.circle(.004, 16)] + [kit.circle(.0045, 14, .013*math.cos(i*math.pi/3), .013*math.sin(i*math.pi/3)) for i in range(6)] if t == 14 else [cog(t, rr), kit.circle(.004, 16)], .003, M["matte"], ss, -.055, .0004, (p.x, p.z))


def chain(rig, stay):
    """Links along the loop over the cassette, ring and the two jockey wheels. Rebuilt for every pose."""
    for o in rig.chain:
        bpy.data.objects.remove(o)
    rig.chain = []
    kit.COLLECTION = rig.c
    m = rig.M
    r21 = .0127/(2*math.sin(math.pi/21))
    # (centre, radius, direction): +1 turns clockwise seen from the right
    q = [(stay @ REAR, r21, 1), (BB, .0127*32/(2*math.pi), 1),
         (stay @ (REAR + V(-.022, 0, -.195)), .0127*14/(2*math.pi), 1), (stay @ (REAR + V(.041, 0, -.113)), .0127*12/(2*math.pi), -1)]
    pts = []
    n = len(q)
    joins = []
    for i in range(n):
        (a, ra, da), (b, rb, db) = q[i], q[(i+1) % n]
        dx, dz = b.x-a.x, b.z-a.z
        L = math.hypot(dx, dz)
        th = math.atan2(dz, dx)
        s = da*ra - db*rb
        off = math.asin(max(-1, min(1, s/L)))
        # tangent direction and the normal pointing to the outer side
        nx, nz = math.cos(th + math.pi/2 - off), math.sin(th + math.pi/2 - off)
        joins.append(((a.x + nx*ra*da, a.z + nz*ra*da), (b.x + nx*rb*db, b.z + nz*rb*db)))
    for i in range(n):
        c, r, d = q[i]
        p, e = joins[i-1][1], joins[i][0]
        a0, a1 = math.atan2(p[1]-c.z, p[0]-c.x), math.atan2(e[1]-c.z, e[0]-c.x)
        sweep = (a0 - a1) % (2*math.pi) if d > 0 else -((a1 - a0) % (2*math.pi))
        k = max(2, int(abs(sweep)*r/.002))
        pts += [(c.x + r*math.cos(a0 - sweep*j/k), c.z + r*math.sin(a0 - sweep*j/k)) for j in range(k+1)]
    pts.append(pts[0])
    pts = np.array(pts)
    s = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(pts, axis=0).T))])
    count = int(round(s[-1]/.0127/2))*2
    t = np.linspace(0, s[-1], count, endpoint=False)
    x, z = np.interp(t, s, pts[:, 0]), np.interp(t, s, pts[:, 1])
    y = np.full(count, -.052)
    e = [(.00635 + .0041*math.cos(a), .0041*math.sin(a)) for a in np.radians(np.linspace(-128, 128, 15))]
    link = e + [(0, .0024)] + [(-x, -z) for x, z in e] + [(0, -.0024)]
    protos = [kit.join("p", [kit.plate("o", [link], .0010, m["chain"], None, w, .0002) for w in (-.0028, .0028)] + [kit.rod("r", V(e, -.0034, 0), V(e, .0034, 0), .0019, m["chain"], None, 8, .0002) for e in (-.00635, .00635)]),
              kit.join("p", [kit.plate("i", [link], .0010, m["chain"], None, w, .0002) for w in (-.0016, .0016)])]
    data = [[np.array([v.co[:] for v in o.data.vertices]), [tuple(p.vertices) for p in o.data.polygons]] for o in protos]
    for o in protos:
        bpy.data.objects.remove(o)
    vs, fs = [], []
    base = 0
    for i in range(count):
        j = (i+1) % count
        a = math.atan2(z[j]-z[i], x[j]-x[i])
        v, f = data[i % 2]
        c, d = math.cos(a), math.sin(a)
        w = np.stack([v[:, 0]*c - v[:, 2]*d + (x[i]+x[j])/2, v[:, 1] + y[i], v[:, 0]*d + v[:, 2]*c + (z[i]+z[j])/2], 1)
        vs.append(w)
        fs += [tuple(k + base for k in p) for p in f]
        base += len(v)
    o = kit.mesh("chain", np.concatenate(vs), fs, m["chain"], 35, None)
    o.parent = rig.g["frame"]
    rig.chain = [o]


def debris(rig, needles=300, clods=650, seed=4):
    """Pine needles and crumbs of mud stuck to the wet bike, most of them low down where the wheels throw them."""
    rng = np.random.default_rng(seed)
    skip = ("spokes", "nipples", "knobs", "chain", "KNOLLY", "sticker", "cable", "rotor", "cassette", "weld", "saddle")
    obs = [o for o in rig.c.objects if o.type == "MESH" and o.parent and len(o.data.polygons) > 20 and not any(q in o.name for q in skip)]
    v, f, owner = [], [], []
    for k, o in enumerate(obs):
        base = len(v)
        v += [q.co[:] for q in o.data.vertices]
        for q in o.data.polygons:
            f.append([base+i for i in q.vertices])
            owner.append(k)
    tree = BVHTree.FromPolygons(v, f)
    out = {}
    def land():
        """A random spot on the bike, as seen from the left, from above or from the right."""
        while True:
            way, x, z = rng.random(), rng.uniform(-.38, 1.62), rng.uniform(.0, .95)
            if rng.random() > .12 + .88*math.exp(-(max(z-.30, 0)/.16)**1.3):
                continue
            if way < .62:
                o, d = V(x, .4, z), V(0, -1, 0)
            elif way < .85:
                o, d = V(x, rng.uniform(-.09, .09), z+.12), V(rng.uniform(-.3, .3), 0, -1).normalized()
            else:
                o, d = V(x, -.4, z), V(0, 1, 0)
            loc, nor, i, _ = tree.ray_cast(o, d)
            if loc:
                return loc, (nor if nor.dot(d) < 0 else -nor), obs[owner[i]]
    for n in range(needles + clods):
        p, nor, ob = land()
        vs, fs = out.setdefault((ob.parent.name, n % 7 == 0 if n < needles else None), ([], []))
        t = nor.orthogonal().normalized()
        t = (t*math.cos(a := rng.uniform(0, 6.283)) + nor.cross(t)*math.sin(a)).normalized()
        b = nor.cross(t)
        d = len(vs)
        if n < needles:
            L, r, bow = rng.uniform(.010, .026), rng.uniform(.00035, .0006), rng.uniform(-.25, .25)
            m = 7
            for i in range(m):
                q = i/(m-1) - .5
                c = p + t*L*q + b*L*bow*(q*q-.12)
                hit = tree.ray_cast(c + nor*.012, -nor, .022)[0]
                c = (hit or c) + nor*r*.9
                k = r*(1.0 - .75*abs(q*2)**4)
                vs.extend((c + b*k, c + nor*k, c - b*k, c - nor*k))
            fs.extend((d+4*i+j, d+4*i+(j+1) % 4, d+4*i+4+(j+1) % 4, d+4*i+4+j) for i in range(m-1) for j in range(4))
        else:
            r = .0006 + .0026*rng.random()**4
            for lat, w in ((0., 1.), (.55, .85), (1., .4)):
                for j in range(7):
                    a = 2*math.pi*j/7 + lat
                    k = r*w*rng.uniform(.75, 1.25)
                    vs.append(p + (t*math.cos(a) + b*math.sin(a))*k + nor*r*lat*.6)
            fs.extend((d+7*i+j, d+7*i+(j+1) % 7, d+7*i+7+(j+1) % 7, d+7*i+7+j) for i in (0, 1) for j in range(7))
            fs.append(tuple(d+14+j for j in range(7)))
    M = {False: simple("Pine needles", "#7a4319", 0, .5, specks=0), True: simple("Green needles", "#5f6a20", 0, .5, specks=0), None: simple("Mud crumbs", "#33241a", 0, .75, wet=.4, specks=0)}
    for (name, kind), (vs, fs) in out.items():
        kit.mesh("needles" if kind is not None else "mud crumbs", vs, fs, M[kind], 0 if kind is not None else 50, bpy.data.objects[name])


SQUASH = .013                        # how far each tyre is pressed in where it carries the rider


def flatten(rig, tag, centre, group, towards):
    """Presses a tyre flat where it meets the ground, with a little bulge in the sidewalls.
    towards: direction from the axle to the ground, in the wheel's own rest pose."""
    d = Vector(towards).normalized()
    d = np.array(V(d.x, 0, d.z).normalized())
    ahead, c = np.array([d[2], 0, -d[0]]), np.array(centre)
    for ob in rig.c.objects:
        if not (ob.name.startswith(f"{tag} ") and any(q in ob.name for q in ("tyre", "knobs", "MAXXIS", "model"))):
            continue
        me = ob.data
        v = np.empty(len(me.vertices)*3)
        me.vertices.foreach_get("co", v)
        v = v.reshape(-1, 3)
        p = v - c
        down, along = p @ d, p @ ahead
        r = np.hypot(down, along)
        depth = np.sqrt(np.maximum(R_TYRE**2 - along**2, 0)) - (R_TYRE - SQUASH)
        depth = .0012*np.logaddexp(0, depth/.0012)*(down > 0)               # the edge of the flat is rounded, not a crease
        t = np.clip((r-.318)/(.352-.318), 0, 1)
        side = np.clip((r-.316)/.012, 0, 1)*np.clip((.361-r)/.012, 0, 1)
        v += (-(depth*t*t*(3-2*t))[:, None])*d
        v[:, 1] += np.sign(p[:, 1])*depth*side*.45
        me.vertices.foreach_set("co", v.ravel())
        me.update()


def build(collection=None):
    if collection is None:
        collection = bpy.data.collections.new("Knolly Chilcotin")
        bpy.context.scene.collection.children.link(collection)
    kit.COLLECTION = collection
    CACHE.clear()
    rig = Rig(collection)
    M = rig.M = materials()
    root = rig.group("frame")
    for name, at, parent in (("post", POST_LOW, "frame"), ("steer", STEER_LOW, "frame"), ("lower", STEER_LOW, "steer"), ("fwheel", FRONT, "lower"),
                             ("chainstay", MAIN, "frame"), ("seatstay", REAR, "frame"), ("rwheel", REAR, "seatstay"), ("link", LINK, "frame"), ("coupler", STAY, "frame"),
                             ("rocker", ROCK, "frame"), ("shock", SHOCK, "frame"), ("can", FOOT, "frame"), ("crank", BB, "frame"), ("pedalL", PL, "frame"), ("pedalR", PR, "frame")):
        rig.group(name, at, parent)
    g = rig.g
    frame(M, g)
    rear(M, g)
    fork(M, g)
    cables(M, g)
    seat(M, g)
    bottle(M, g)
    strapped_tube(M, g)
    drivetrain(M, g)
    derailleur(M, g)
    wheel(M, g["fwheel"], FRONT, True)
    wheel(M, g["rwheel"], REAR, False)
    cassette(M, g["rwheel"])
    debris(rig)
    rig.root = root
    rig.pose()
    return rig


def save_glb():
    """A copy other 3D programs can open. Paint, foil and rain live only in the .blend."""
    bpy.ops.export_scene.gltf(filepath=str(HERE / "knolly.glb"), export_apply=True)


if __name__ == "__main__":
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build()
    bpy.ops.wm.save_as_mainfile(filepath=str(HERE / "knolly.blend"), compress=True)
    save_glb()
    print("SAVED", len(bpy.data.objects), "objects", sum(len(o.data.polygons) for o in bpy.data.objects if o.type == "MESH"), "faces")
