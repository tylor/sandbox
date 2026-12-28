"""Packs the bike and rider for the live rig: every moving part on its own, and the clothes tied to a skeleton.

blender -b --factory-startup --python rig/export.py -- bike      writes rig/bike.bin
blender -b --factory-startup --python rig/export.py -- rider     writes rig/rider.bin
blender -b --factory-startup --python rig/export.py -- plants    writes rig/plants.bin (they can all run at once)

Each file is gzipped: a JSON header (length in the first 4 bytes), then the numbers it points to.
Bike parts are in the bike's own space at rest. The rider is in the pose of scene.py, which is what the bones are tied to.
"""
import gzip
import json
import math
from pathlib import Path
import struct
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.kdtree import KDTree

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE.parent)]
bpy.ops.wm.read_factory_settings(use_empty=True)
import scene
import bike
import kit
import rider

WHICH = sys.argv[-1]
OUT, HEAD = [], dict(parts=[])
size = 0


def put(a):
    """Add an array; returns [byte offset, count, kind]."""
    global size
    a = np.ascontiguousarray(a)
    pad = -size % 4
    OUT.append(b"\0"*pad + a.tobytes())
    at = size + pad
    size = at + a.nbytes
    return [at, int(a.size), {"int16": "i16", "uint16": "u16", "uint32": "u32", "int8": "i8", "uint8": "u8", "float32": "f32"}[a.dtype.name]]


def corners(ob, ratio=1., levels=None, keep=()):
    """Evaluated triangles as (positions in the world, normals, uvs, rest), one row per corner."""
    for m in list(ob.modifiers):
        if m.type in ("SUBSURF", "SOLIDIFY") and levels is not None and m.type not in keep:
            ob.modifiers.remove(m)
    if ratio < 1:
        m = ob.modifiers.new("fewer", "DECIMATE")
        m.ratio = ratio
    bpy.context.view_layer.update()
    e = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = e.to_mesh()
    me.calc_loop_triangles()
    n = len(me.loop_triangles)
    if not n:
        return None
    loops, vi = np.empty(n*3, np.int32), np.empty(n*3, np.int32)
    me.loop_triangles.foreach_get("loops", loops)
    me.loop_triangles.foreach_get("vertices", vi)
    co = np.empty(len(me.vertices)*3)
    me.vertices.foreach_get("co", co)
    nor = np.empty(len(me.loops)*3)
    me.corner_normals.foreach_get("vector", nor)
    w = np.array(ob.matrix_world)
    p = co.reshape(-1, 3)[vi] @ w[:3, :3].T + w[:3, 3]
    q = nor.reshape(-1, 3)[loops] @ np.linalg.inv(w[:3, :3])
    q /= np.maximum(np.linalg.norm(q, axis=1, keepdims=True), 1e-9)
    uv = np.zeros((n*3, 2))
    if me.uv_layers:
        u = np.empty(len(me.loops)*2)
        me.uv_layers[0].uv.foreach_get("vector", u)
        uv = u.reshape(-1, 2)[loops]
    out = [p, q, uv]
    for name in ("rest", "traced"):
        if name in me.attributes:
            a = np.empty(len(me.vertices)*3)
            me.attributes[name].data.foreach_get("vector", a)
            a = a.reshape(-1, 3)[vi]
            if name == "traced":
                out[2] = a[:, :2]
            else:
                out.append(a)
    return out


def shade(meshes):
    """Copies of some meshes, ready for baking how much open sky each spot sees."""
    names = []
    for k, (p, n) in enumerate(meshes):
        me = bpy.data.meshes.new("ao")
        me.from_pydata([tuple(q) for q in p], [], [(i, i+1, i+2) for i in range(0, len(p), 3)])
        me.normals_split_custom_set([tuple(q) for q in n])
        me.color_attributes.new("ao", "BYTE_COLOR", "CORNER")
        ob = bpy.data.objects.new(f"ao{k}", me)
        bpy.context.scene.collection.objects.link(ob)
        m = bpy.data.materials.get("ao") or bpy.data.materials.new("ao")
        me.materials.append(m)
        names.append(ob)
    return names


def bake_ao(groups):
    """groups: lists of (p, n) that shade each other. Returns one array of 0-1 per mesh."""
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    pr = bpy.context.preferences.addons["cycles"].preferences
    pr.compute_device_type = "METAL"
    pr.get_devices()
    for d in pr.devices:
        d.use = True
    s.cycles.device, s.cycles.samples = "GPU", 64
    s.world = s.world or bpy.data.worlds.new("w")
    s.world.light_settings.distance = .35
    s.render.bake.target = "VERTEX_COLORS"
    hidden = [o for o in s.objects if o.type == "MESH" and not o.hide_render]
    for o in hidden:
        o.hide_render = True
    out = []
    for g in groups:
        obs = shade(g)
        bpy.ops.object.select_all(action="DESELECT")
        for o in obs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = obs[0]
        bpy.ops.object.bake(type="AO")
        for o in obs:
            a = np.empty(len(o.data.loops)*4)
            o.data.color_attributes["ao"].data.foreach_get("color", a)
            out.append(a.reshape(-1, 4)[:, 0])
        for o in obs:
            bpy.data.objects.remove(o)
    for o in hidden:
        o.hide_render = False
    return out


def pack(name, group, mat, p, n, uv, ao, skin=None, rest=None):
    lo, hi = p.min(0), p.max(0)
    span = np.maximum(hi-lo, 1e-6)
    qp = np.round((p-lo)/span*65535).astype(np.uint16)
    qn = np.round(np.clip(n, -1, 1)*127).astype(np.int8)
    textured = float(np.ptp(uv)) > 0
    ulo, uhi = uv.min(0), uv.max(0)
    us = np.maximum(uhi-ulo, 1e-6)
    qu = np.round((uv-ulo)/us*65535).astype(np.uint16)
    cols = [qp, (qn.astype(np.int16)//4), qu if textured else qu*0]           # corners that differ by less than this are one
    if skin is not None:
        cols.append(skin[0]*1.)
    key = np.column_stack([c.astype(np.int32) for c in cols])
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    inv = inv.ravel()
    # number the vertices in the order the triangles use them, which packs far better
    order = np.full(len(first), -1, np.int64)
    seen, at = np.unique(inv, return_index=True)
    order[seen[np.argsort(at)]] = np.arange(len(seen))
    idx = order[inv]
    pick = np.empty(len(first), np.int64)
    pick[order] = first
    t = idx.reshape(-1, 3)
    t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]
    q = np.zeros(len(first))
    c = np.zeros(len(first))
    np.add.at(q, idx, ao)
    np.add.at(c, idx, 1)
    d = dict(name=name, group=group, mat=mat, lo=lo.round(6).tolist(), span=span.round(6).tolist(),
             p=put(qp[pick].T), n=put(qn[pick].T), ao=put(np.round(q/c*255).astype(np.uint8)))
    f = np.diff(t.ravel(), prepend=0)
    d["i"] = put(((f << 1) ^ (f >> 63)).astype(np.uint32 if abs(f).max() > 32000 else np.uint16))
    if textured:
        d.update(uv=put(qu[pick].T), ulo=ulo.round(6).tolist(), us=us.round(6).tolist())
    if skin is not None:
        d.update(si=put(skin[0][pick].astype(np.uint8)), sw=put(skin[1][pick].astype(np.uint8)))
    if rest is not None:
        rl, rs = rest.min(0), np.maximum(np.ptp(rest, axis=0), 1e-6)
        d.update(rest=put(np.round((rest[pick]-rl)/rs*65535).astype(np.uint16).T), rlo=rl.round(6).tolist(), rs=rs.round(6).tolist())
    HEAD["parts"].append(d)
    return len(first), len(t)


def the_bike():
    LESS = {"weld": .45, "shock FOX": .12, "reservoir FOX": .3, "fork FOX": .12, "fork 38": .12, "fork block": .12, "KNOLLY": .25, "nsmba": .4, "grip": .6, "saddle": .5, "needles": .5,
            "mud crumbs": .5, "cassette": .75, "down tube": .55, "top tube": .55, "seat tube": .55, "chainstay": .55, "seatstay": .55, "tyre": .8, "crank arm": .6, "PM180": .5, "saddle print": .4}
    c = bpy.data.collections.new("Knolly")
    bpy.context.scene.collection.children.link(c)
    rig = bike.build(c)
    bpy.context.view_layer.update()
    found = {}
    CABLES = ("rear hose", "dropper cable", "shift cable", "front hose", "rear hose, link")     # these bend, so the browser draws them
    for ob in list(c.objects):
        base = ob.name.split(".")[0]
        if ob.type != "MESH" or base in CABLES or base == "chain":
            continue
        g = ob.parent.name.split(".")[0].replace("bike ", "")
        k = next((v for q, v in LESS.items() if base.startswith(q) or (q == "tyre" and "tyre" in base)), 1.)
        mat = ob.data.materials[0].name
        got = corners(ob, k)
        if got is None:
            continue
        tag = "decal" if mat.startswith("sticker") else "tyre" if base.endswith(("tyre", "knobs")) else ""
        found.setdefault((g, mat, tag), []).append(got[:3])
    parts = [(k, *(np.concatenate([q[i] for q in v]) for i in range(3))) for k, v in found.items()]
    wheels = [q for q in parts if q[0][0] in ("fwheel", "rwheel")]
    others = [q for q in parts if q[0][0] not in ("fwheel", "rwheel")]
    solid = lambda q: q[0][2] != "decal"
    groups = [[q for q in others if solid(q)]] + [[q for q in wheels if q[0][0] == w and solid(q)] for w in ("fwheel", "rwheel")]
    ao = bake_ao([[(q[1], q[2]) for q in g] for g in groups])
    shades = {q[0]: a for q, a in zip([q for g in groups for q in g], ao)}
    total = 0
    for k, p, n, uv in parts:
        v, t = pack(" ".join(k), k[0], k[1], p, n, uv if k[2] == "decal" else uv*0, shades.get(k, np.ones(len(p))))
        HEAD["parts"][-1]["kind"] = k[2]
        total += t
        print("PART", k, v, t)
    print("BIKE TRIANGLES", total)

    # one outer and one inner chain link; the browser strings them along the loop
    rig.pose()
    me = rig.chain[0].data
    e = [(.00635 + .0041*math.cos(a), .0041*math.sin(a)) for a in np.radians(np.linspace(-120, 120, 9))]
    link = e + [(0, .0024)] + [(-x, -z) for x, z in e] + [(0, -.0024)]
    kit.COLLECTION = c
    for name, ys in (("outer", (-.0028, .0028)), ("inner", (-.0016, .0016))):
        q = [kit.plate("l", [link], .0010, rig.M["chain"], None, w, 0) for w in ys]
        if name == "outer":
            q += [kit.rod("r", bike.V(x, -.0034, 0), bike.V(x, .0034, 0), .0019, rig.M["chain"], None, 7, 0) for x in (-.00635, .00635)]
        ob = kit.join("link", q)
        p, n, uv = corners(ob)[:3]
        pack("link "+name, "link", "Chain", p, n, uv*0, np.full(len(p), .8))
        HEAD["parts"][-1]["kind"] = "link"

    P = {k: list(getattr(bike, k)) for k in "REAR FRONT BB MAIN HORST STAY LINK ROCK SHOCK ARM FOOT STEER_TOP STEER_LOW DOWN AHEAD POST_LOW POST_TOP UP PL PR BAR GRIP_L GRIP_R".split()}
    px, V, bar_at, D = bike.px, bike.V, bike.bar_at, bike.DOWN
    loop = px(1614, 325) + D*(.068-bike.STACK)
    port, REAR, FRONT, STAY, LINK = px(1436, 452), bike.REAR, bike.FRONT, bike.STAY, bike.LINK
    a, b = bar_at(.232) + V(.032, -.062, -.012), bar_at(-.232) + V(.032, .062, -.012)
    arch = px(1652, 615)
    # cables: points, each with the two groups it hangs between and how far it leans to the second
    HEAD["cables"] = [dict(name=n, r=r, a=ga, b=gb, points=[list(q) for q in pts], w=w) for n, r, ga, gb, pts, w in (
        ("rear hose", .0026, "steer", "frame", [b, b + V(.05, .02, .0), loop + V(-.01, .0, .0), loop + V(-.02, .035, -.06), px(1530, 410) + V(0, .042, 0), port + V(.012, .031, .002), port + V(-.01, .024, -.006)], [0, 0, .1, .35, .75, 1, 1]),
        ("dropper cable", .0022, "steer", "frame", [bar_at(.21) + V(.02, -.02, -.026), bar_at(.15) + V(.09, -.03, -.03), loop + V(-.035, .01, -.012), px(1560, 392) + V(0, .034, 0), px(1490, 432) + V(0, .030, 0), port + V(-.006, .025, 0)], [0, 0, .2, .55, .9, 1]),
        ("shift cable", .0022, "steer", "frame", [bar_at(-.21) + V(.02, .02, -.026), bar_at(-.15) + V(.09, .03, -.03), loop + V(-.03, -.01, -.02), px(1560, 392) + V(0, -.034, 0), px(1490, 432) + V(0, -.030, 0), port + V(-.006, -.025, 0)], [0, 0, .2, .55, .9, 1]),
        ("front hose", .0026, "steer", "lower", [a, a + V(.05, -.03, .0), loop + V(.0, .01, -.005), px(1650, 400) + V(0, .03, 0), px(1657, 470) + V(0, .045, 0), px(1650, 560) + V(0, .055, 0), arch + V(0, .060, -.02), px(1672, 700) + V(0, .072, 0), px(1702, 800) + V(-.03, .070, 0), px(1705, 900) + V(-.02, .062, 0), FRONT + V(-.100, .040, .068)], [0, 0, .08, .25, .5, .8, 1, 1, 1, 1, 1]),
        ("rear hose, link", .0026, "seatstay", "frame", [STAY + V(.02, .043, .029), STAY + V(.06, .040, .030), STAY + V(.10, .034, .006), LINK + V(.012, .025, .012)], [0, .45, .9, 1]))]
    HEAD["points"] = P
    HEAD["levers"] = [[list(bike.blade_at(y, q)) for q in (.06, .118)] for y in (1, -1)]


def the_rider():
    """In the pose the clothes were sewn for."""
    got = scene.bike_and_rider(True)
    body, v, info = got["info"]
    HEAD["bones"] = []
    R, Pj = info["R"], info["P"]
    KEEP = ["root", "spine05", "spine04", "spine03", "spine02", "spine01", "neck01", "neck02", "neck03", "head"]
    for s in (".L", ".R"):
        KEEP += [q+s for q in ("clavicle", "upperarm01", "upperarm02", "lowerarm01", "lowerarm02", "wrist", "upperleg01", "upperleg02", "lowerleg01", "lowerleg02", "foot")]
        KEEP += [f"finger{f}-{j}{s}" for f in range(1, 6) for j in (1, 2, 3)]
    bone = {b: i for i, b in enumerate(KEEP)}


    def kept(b):
        while b not in bone:
            b = body.bones[b]["parent"]
        return b


    M4 = lambda b: [np.asarray(R[b]).round(6).ravel().tolist(), np.asarray(Pj[b]).round(6).tolist()]
    for b in KEEP:
        par = body.bones[b]["parent"]
        HEAD["bones"].append(dict(name=b, parent=bone[kept(par)] if par else -1, head=body.head(b).round(6).tolist(), tail=body.tail(b).round(6).tolist(), R=M4(b)[0], P=M4(b)[1]))
    HEAD["joints"] = {k: body.head(k).round(6).tolist() for k in ("upperleg01.L", "upperleg01.R", "wrist.L", "wrist.R", "finger3-1.L", "finger3-1.R", "finger5-1.L", "finger5-1.R", "finger2-1.L", "finger2-1.R", "foot.L", "foot.R", "shoulder01.L", "shoulder01.R")}
    HEAD["turn"] = [list(r) for r in got["turn"]]
    W = np.zeros((len(body.v), len(KEEP)))
    for b, (i, x) in body.W.items():
        np.add.at(W[:, bone[kept(b)]], i, x)
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    used = body.used
    tree = KDTree(len(used))
    for i in used:
        tree.insert(body.v[i], int(i))
    tree.balance()


    def weights(rest, near=1, only=None, soft=0):
        """Bones for points given in the body's resting shape, smoothed over the nearest bits of skin."""
        u, inv = np.unique(rest.round(4), axis=0, return_inverse=True)
        w = np.zeros((len(u), len(KEEP)))
        for k, q in enumerate(u):
            for _, i, d in tree.find_n(q, near):
                w[k] += W[i]/(d+.012)**2
        if only is not None:
            w = w*only
        w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
        if soft:
            # above the hips the jacket and trousers both follow the back, not the thighs, so they can't part at the waist
            hip = body.head("upperleg01.L")[2]
            t = np.clip((u[:, 2] - (hip - .03))/.13, 0, 1)
            t = (t*t*(3-2*t))[:, None]
            legs = np.array([q.startswith(("upperleg", "lowerleg", "foot")) for q in KEEP])
            moved = (w[:, legs]*t).sum(1)
            w[:, legs] *= 1-t
            w[:, bone["root"]] += moved
            # spread each bone's pull along the cloth, so it stretches over the joints instead of tearing
            tri = inv.reshape(-1, 3)
            e = np.unique(np.sort(np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]]), axis=1), axis=0)
            e = e[e[:, 0] != e[:, 1]]
            c = np.zeros((len(u), 1))
            np.add.at(c, e[:, 0], 1)
            np.add.at(c, e[:, 1], 1)
            for _ in range(soft):
                a = np.zeros_like(w)
                np.add.at(a, e[:, 0], w[e[:, 1]])
                np.add.at(a, e[:, 1], w[e[:, 0]])
                w = w*.4 + a/np.maximum(c, 1)*.6
        top = np.argsort(-w, axis=1)[:, :5]
        x = np.take_along_axis(w, top, 1)
        x, top = x[:, :4] - x[:, 4:], top[:, :4]              # less the fifth, so a bone fades out before it is dropped
        x /= np.maximum(x.sum(1, keepdims=True), 1e-9)
        x = np.round(x*255)
        x[:, 0] += 255 - x.sum(1)
        return top[inv.ravel()], x[inv.ravel()]


    def fixed(n, b):
        a = np.zeros((n, 4), int)
        a[:, 0] = bone[b]
        w = np.zeros((n, 4))
        w[:, 0] = 255
        return a, w


    FEWER = {"helmet shell": .055, "helmet liner": .012, "helmet pad": .012, "helmet strap": .05, "helmet foam": .06, "helmet goggle": .16, "helmet cheek": .12, "helmet lens": .15, "helmet visor": .6, "hood": .5,
             "shoe upper": .4, "shoe sole": .35, "shoe collar": .4, "head": .5}
    found = {}
    for ob in list(got["rider"].objects):
        base = ob.name.split(".")[0]
        mat = ob.data.materials[0].name
        fingers = np.array([1. if q.startswith(("wrist", "finger", "lowerarm")) else 0. for q in KEEP])
        if base == "gloves" and "rest" not in ob.data.attributes:
            ob.data.attributes.new("rest", "FLOAT_VECTOR", "POINT").data.foreach_set("vector", body.v.astype(np.float32).ravel())
        if base in ("jacket", "pants"):
            q = corners(ob, 1., 0)                       # the sewn cloth itself; the browser draws both of its sides
        elif base in ("gloves", "head"):
            for m in ob.modifiers:
                m.levels = m.render_levels = 1
            q = corners(ob, FEWER.get(base, 1.))
        else:
            for m in ob.modifiers:
                if m.type == "SUBSURF":
                    m.levels = 1
            q = corners(ob, FEWER.get(base, 1.))
        if q is None:
            continue
        p, n, uv = q[:3]
        rest = q[3] if len(q) > 3 else None
        if base == "jacket":                              # ease out the tight pleats, which turn to spikes once the arms move
            _, first, inv = np.unique(rest.round(4), axis=0, return_index=True, return_inverse=True)
            inv = inv.ravel()
            q, tri = p[first], inv.reshape(-1, 3)
            e = np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]])
            c = np.maximum(np.bincount(e.ravel(), minlength=len(q)), 1)[:, None]
            for k in range(14):
                a = np.zeros_like(q)
                np.add.at(a, e[:, 0], q[e[:, 1]])
                np.add.at(a, e[:, 1], q[e[:, 0]])
                q = q + (a/c - q)*(.5 if k % 2 == 0 else -.46)
            f = np.cross(q[tri[:, 1]]-q[tri[:, 0]], q[tri[:, 2]]-q[tri[:, 0]])
            m = np.zeros_like(q)
            for k in range(3):
                np.add.at(m, tri[:, k], f)
            m /= np.maximum(np.linalg.norm(m, axis=1, keepdims=True), 1e-12)
            p, n = q[inv], m[inv]
        if base in ("jacket", "pants"):
            arms = np.array([0. if q.startswith("finger") else 1. for q in KEEP])
            skin = weights(rest, 14, arms, 45)
        elif base == "gloves":
            skin = weights(rest, 3, fingers)
        elif base == "head":
            skin = weights(rest, 3)
        elif base.startswith("helmet"):
            skin = fixed(len(p), "head")
        elif base == "hood":
            i, w = fixed(len(p), "spine01")
            i[:, 1] = bone["neck01"]
            w[:, 0], w[:, 1] = 166, 89
            skin = i, w
        else:                                             # shoes and glove badges belong to whichever side they are on
            s = ".L" if p[:, 1].mean() > 0 else ".R"
            skin = fixed(len(p), ("wrist" if "glove" in base else "foot")+s)
        found.setdefault((mat, "cloth" if base in ("jacket", "pants") else "helmet" if "Helmet s" in mat or "Helmet v" in mat else ""), []).append((p, n, uv, *skin, rest if rest is not None else p*0))
        print("RIDER", base, mat, len(p)//3)
    parts = [(k, *(np.concatenate([q[i] for q in v]) for i in range(6))) for k, v in found.items()]
    ao = bake_ao([[(q[1], q[2]) for q in parts]])
    total = 0
    for (k, p, n, uv, si, sw, rest), a in zip(parts, ao):
        v, t = pack("rider "+k[0], "rider", k[0], p, n, uv if k[1] == "helmet" else uv*0, a, (si, sw), rest if k[1] == "cloth" else None)
        HEAD["parts"][-1]["kind"] = k[1]
        total += t
    print("RIDER TRIANGLES", total)
    HEAD["rest"] = dict(hip=float(body.head("upperleg01.L")[2]), knee=float(body.head("lowerleg01.L")[2]), neck=float(body.head("neck01")[2]))


def the_plants():
    """Ferns and mossy stones for the sides of the trail."""
    for model, name, ratio, size in (("fern_02", "fern_02_a", 1, 1), ("fern_02", "fern_02_b", .6, 1), ("rock_moss_set_01", "rock_moss_set_01_rock03", .09, .36), ("rock_moss_set_01", "rock_moss_set_01_rock01", .05, .30)):
        with bpy.data.libraries.load(str(HERE.parent/"assets/models"/model/(model+".blend"))) as (_, b):
            b.objects = [name]
        ob = b.objects[0]
        bpy.context.scene.collection.objects.link(ob)
        ob.location = 0, 0, 0
        p, n, uv = corners(ob, ratio)[:3]
        p, r = p*size, np.hypot(p[:, 0], p[:, 1])
        ao = .35 + .65*np.clip(r/.28, 0, 1) if "fern" in name else .45 + .55*np.clip((p[:, 2]-p[:, 2].min())/.25, 0, 1)
        print("PLANT", name, pack(name, "", model, p, n, uv, ao))


dict(bike=the_bike, rider=the_rider, plants=the_plants)[WHICH]()
head = json.dumps(HEAD, separators=(",", ":")).encode()
head += b" "*(-len(head) % 4)
raw = struct.pack("<I", len(head)) + head + b"".join(OUT)
(HERE/f"{WHICH}.bin").write_bytes(gzip.compress(raw, 9, mtime=0))
print("SAVED", len(raw)//1000, "KB,", (HERE/f"{WHICH}.bin").stat().st_size//1000, "KB packed")
