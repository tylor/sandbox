"""The place: a wet granite roll-down in a North Shore forest. World origin is the rear axle, the bike heads for +x,
the camera looks from +y. The rock is shaped so it just touches both tyres."""
import math
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector

import kit
from paint import Nodes, rgb

HERE = Path(__file__).resolve().parent
MODELS, TEX = HERE/"assets/models", HERE/"assets/textures"
A = np.array
R = .366


# ---------------------------------------------------------------- noise

def hash2(i, j, seed):
    h = (i.astype(np.int64)*374761393 + j.astype(np.int64)*668265263 + seed*1442695041) & 0xFFFFFFFF
    h = ((h ^ (h >> 13))*1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFFFF)/0xFFFFFF


def noise(x, y, seed=0):
    i, j = np.floor(x), np.floor(y)
    u, v = x-i, y-j
    s, t = u*u*u*(u*(u*6-15)+10), v*v*v*(v*(v*6-15)+10)
    out = 0
    for a, wa in ((0, 1-s), (1, s)):
        for b, wb in ((0, 1-t), (1, t)):
            q = hash2(i+a, j+b, seed)*2*np.pi
            out = out + wa*wb*(np.cos(q)*(u-a) + np.sin(q)*(v-b))
    return out*1.5


def fbm(x, y, octaves=5, seed=0, gain=.5):
    out, amp = 0, 1
    for o in range(octaves):
        out = out + amp*noise(x*2**o + 13.7*o, y*2**o - 7.1*o, seed+o)
        amp *= gain
    return out


def cells(x, y, size, seed, stretch=1.):
    """Voronoi: distances to the nearest two sites and three random numbers for the nearest cell."""
    x, y = x/size/stretch, y/size
    i, j = np.floor(x), np.floor(y)
    f1, f2 = np.full(x.shape, 9.), np.full(x.shape, 9.)
    sx, sy, a, b = (np.zeros(x.shape) for _ in range(4))
    for di in (-1, 0, 1):
        for dj in (-1, 0, 1):
            p, q = i+di, j+dj
            cx, cy = p + .5 + .8*(hash2(p, q, seed)-.5), q + .5 + .8*(hash2(p, q, seed+1)-.5)
            d = np.hypot(x-cx, y-cy)
            near = d < f1
            f2 = np.where(near, f1, np.minimum(f2, d))
            f1 = np.where(near, d, f1)
            for arr, val in ((sx, cx), (sy, cy), (a, hash2(p, q, seed+2)), (b, hash2(p, q, seed+3))):
                arr[near] = val[near]
    return f1, f2, (x-sx)*size*stretch, (y-sy)*size, a, b


def blur(z, k):
    """Box blur, twice, with edge padding."""
    for _ in range(2):
        for ax in (0, 1):
            p = np.concatenate([np.repeat(z.take([0], ax), k+1, ax), z, np.repeat(z.take([-1], ax), k, ax)], ax)
            c = np.cumsum(p, ax)
            n = z.shape[ax]
            z = (c.take(range(2*k+1, 2*k+1+n), ax) - c.take(range(0, n), ax))/(2*k+1)
    return z


smooth = lambda x, a, b: (lambda t: t*t*(3-2*t))(np.clip((x-a)/(b-a), 0, 1))
soft = lambda x, k: k*np.logaddexp(0, x/k)


# ---------------------------------------------------------------- ground

def trail(front, slopes, squash):
    """Height of the riding line, touching both wheels. Under each tyre it runs straight for the length of the flat spot."""
    px = A([-9, -4, -2.2, -1.2, -.6, -.114, .25, .60, .982, 1.4, 2., 3.2, 5, 12])
    pz = A([1.5, .62, .24, -.01, -.19, -.35, -.53, -.745, -.917, -1.08, -1.34, -1.88, -2.55, -4.6])
    x = np.linspace(-9, 12, 8401)
    z = np.interp(x, px, pz)
    k = np.exp(-.5*(np.linspace(-3, 3, 97))**2)
    z = np.convolve(np.pad(z, 48, mode="edge"), k/k.sum(), "valid")
    for (cx, cz), slope in zip(((0, 0), front), slopes):
        a = math.radians(slope)
        flat = cz - ((R-squash) + (x-cx)*math.sin(a))/math.cos(a)
        for _ in range(4):
            m = np.abs(x-cx) < R*.98
            gap = np.maximum(cz - np.sqrt(R*R - (x[m]-cx)**2), flat[m]) - z[m]
            at = x[m][gap.argmin()]
            z = z + gap.min()*np.exp(-((x-at)/.28)**2)
        w = np.exp(-((x - cx + R*math.sin(a))/.115)**4)
        z = z*(1-w) + flat*w
    return lambda q: np.interp(q, x, z)


class Ground:
    def __init__(self, front, slopes, squash):
        self.line = trail(front, slopes, squash)

    def base(self, x, y):
        """Broad shape, shared by the near rock and the far forest floor."""
        near = self.line(x)
        far = -.35 - .40*np.clip(x, -7, 6) + .10*np.clip(-y-1, 0, 6) + .04*np.clip(-y-7, 0, 60)
        t = smooth(-y, .55, 2.6)
        z = near*(1-t) + far*t
        z = z - .80*soft(y-.42 + .10*np.sin(x*2.1), .09)                      # falls away towards the camera
        z = z + .20*smooth(-y, .55, 1.25)*smooth(-x, -2.4, .6)               # lip of the bank behind the trail
        return z

    def height(self, x, y, fine=True):
        z = self.base(x, y)
        bank = smooth(-y, .50 + .22*noise(x*1.3, y*1.3, 5), .95)
        path = np.exp(-(y/.24)**4)
        wx, wy = x + .11*fbm(x*1.5, y*1.5, 3, 40), y + .11*fbm(x*1.5, y*1.5, 3, 50)
        rock = (1-bank)
        crack = np.zeros_like(z)
        rel = np.zeros_like(z)
        for size, tilt, step, deep, wide, seed, st in ((1.25, .22, .10, .085, .050, 3, 1.5), (.47, .20, .035, .030, .045, 11, 1.35)):
            f1, f2, dx, dy, a, b = cells(wx*math.cos(.5) + wy*math.sin(.5), wy*math.cos(.5) - wx*math.sin(.5), size, seed, st)
            on = np.ones_like(z) if size > 1 else smooth(hash2(np.floor(a*97), np.floor(b*89), 77), .40, .5)
            rel += on*(step*(a-.5)*2 + tilt*((a*7 % 1)-.5)*2*dx + tilt*((b*5 % 1)-.5)*2*dy)
            c = on*np.exp(-((f2-f1)*size/wide)**2)
            crack = np.maximum(crack, c)
            rel -= deep*c
        rel += .045*fbm(x*1.7, y*1.7, 5, 60) + .010*fbm(x*9, y*9, 4, 70)
        ridge = 1-np.abs(fbm(x*2.3 + 5, y*3.1, 4, 80))
        rel += -.030*smooth(ridge, .93, 1.0)
        if fine:
            rel += .0028*fbm(x*42, y*42, 3, 90)
        z = z + rel*rock*(1-.90*path) + bank*(.10*fbm(x*.9, y*.9, 4, 100) + .03*fbm(x*4, y*4, 3, 110))
        return z, bank, crack*rock*(1-.85*path)

    def at(self, x, y):
        x, y = np.atleast_1d(A(x, float)), np.atleast_1d(A(y, float))
        z = self.height(x, y, False)[0]
        e = .03
        n = np.stack([-(self.height(x+e, y, False)[0]-z)/e, -(self.height(x, y+e, False)[0]-z)/e, np.ones_like(z)], -1)
        return z, n/np.linalg.norm(n, axis=-1, keepdims=True)


def grid(name, x, y, z, mat, col, attrs):
    n, m = len(x), len(y)
    X, Y = np.meshgrid(x, y, indexing="ij")
    v = np.stack([X, Y, z], -1).reshape(-1, 3).astype(np.float32)
    i = np.arange(n*m).reshape(n, m)
    f = np.stack([i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]], -1).reshape(-1, 4)
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(v))
    me.vertices.foreach_set("co", v.ravel())
    me.loops.add(f.size)
    me.loops.foreach_set("vertex_index", f.ravel().astype(np.int32))
    me.polygons.add(len(f))
    me.polygons.foreach_set("loop_start", np.arange(0, f.size, 4, dtype=np.int32))
    me.polygons.foreach_set("use_smooth", np.ones(len(f), bool))
    for k, a in attrs.items():
        me.attributes.new(k, "FLOAT", "POINT").data.foreach_set("value", a.astype(np.float32).ravel())
    me.update()
    me.validate()
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    return ob


# ---------------------------------------------------------------- materials

def tex(n, name, co, scale, data=False, box=True):
    im = bpy.data.images.load(str(TEX/f"{name}.jpg"), check_existing=True)
    if data:
        im.colorspace_settings.name = "Non-Color"
    m = n.add("Mapping", {"Vector": co, "Scale": (scale,)*3})
    t = n.add("TexImage", {"Vector": m.outputs[0]}, image=im)
    if box:
        t.projection, t.projection_blend = "BOX", .3
    return t.outputs[0]


def attr(n, name):
    return n.add("Attribute", attribute_name=name).outputs["Fac"]


def ground_material():
    """Speckled granite, mud in the cracks and forest floor on the bank. All of it is wet."""
    n = Nodes("Granite and forest floor")
    g = n.add("NewGeometry")
    co = g.outputs["Position"]
    crack, bank, cav = attr(n, "crack"), attr(n, "bank"), attr(n, "cavity")
    # granite: pale feldspar, grey quartz and black flecks
    speck = n.add("TexVoronoi", {"Vector": co, "Scale": 300.})
    s = n.add("SeparateColor", {0: speck.outputs["Color"]})
    base = n.mix(n.step(s.outputs[0], .30, .75), rgb("#625e55"), rgb("#a39b89"))
    base = n.mix(n.step(s.outputs[1], .80, .86), base, rgb("#1f1e1d"))
    base = n.mix(.32, base, tex(n, "rock_boulder_dry_diff", co, .55), "OVERLAY")
    base = n.mix(.3, base, tex(n, "rock_2_diff", co, .7), "SOFT_LIGHT")
    base = n.mix(.75, base, rgb("#8b8b82"), "COLOR")
    stain = n.step(n.noise(2.3, 7, co), .44, .66)
    base = n.mix(n.math("MULTIPLY", stain, .55), base, rgb("#6a5d4d"))
    lichen = n.math("MULTIPLY", n.step(n.noise(11, 8, co), .57, .66), n.step(n.noise(1.7, 3, co), .45, .62))
    base = n.mix(n.math("MULTIPLY", lichen, .55), base, rgb("#6f7a4e"))
    # water darkens the stone in runs and pools
    run = n.add("Mapping", {"Vector": co, "Scale": (3.2, 1.1, .8)})
    wet = n.step(n.noise(1.6, 6, run.outputs[0]), .30, .50)
    wet = n.math("MAXIMUM", wet, n.step(cav, .004, .018))
    base = n.mix(n.math("MULTIPLY", wet, .85), base, rgb("#4b4c46"), "MULTIPLY")
    # mud and needles
    mud = n.mix(n.noise(30, 6, co), rgb("#1d130d"), rgb("#4a3020"))
    mud = n.mix(.6, mud, tex(n, "mud_forest_diff", co, .9))
    edge = n.math("MULTIPLY_ADD", n.noise(16, 6, co), .5, -.25)
    m = n.step(n.math("ADD", n.math("MAXIMUM", n.math("MULTIPLY", crack, .9), n.math("MULTIPLY", cav, 24.)), edge), .34, .62)
    base = n.mix(m, base, mud)
    floor = n.mix(n.step(n.noise(2.6, 5, co), .4, .6), tex(n, "mud_forest_diff", co, .8), tex(n, "forrest_ground_01_diff", co, .9))
    k = n.step(n.math("ADD", bank, edge), .35, .6)
    base = n.mix(k, base, floor)
    grain = n.math("ADD", n.math("MULTIPLY", s.outputs[2], .30), n.noise(170, 4, co))
    nor = n.bump(tex(n, "rock_boulder_dry_disp", co, .55, True), .022, .7)
    nor = n.bump(grain, .0022, 1., nor)
    nor2 = n.bump(n.noise(60, 6, co), .006, 1.)
    dirty = n.math("MAXIMUM", m, k)
    # rain rings on the thin film of water
    rough = n.math("MULTIPLY_ADD", wet, -.38, .62)
    rough = n.mix(dirty, n.add("CombineColor", {0: rough, 1: rough, 2: rough}), (.62, .62, .62, 1))
    mixn = n.add("Mix", data_type="VECTOR")
    n.put(mixn.inputs[0], dirty)
    n.put(mixn.inputs[4], nor)
    n.put(mixn.inputs[5], nor2)
    film = n.bump(n.noise(24, 3, co), .004, .5)
    n.set(Base_Color=base, Roughness=rough, Normal=mixn.outputs[1], Coat_Weight=n.math("MULTIPLY_ADD", wet, .8, .2), Coat_Roughness=.12, Coat_Normal=film)
    n.p.inputs["Coat IOR"].default_value = 1.33
    return n.mat


def bark(name, tint, moss=.5, scale=(3, .8)):
    n = Nodes(f"Bark {name} {tint}")
    uv = n.add("TexCoord").outputs["UV"]
    m = n.add("Mapping", {"Vector": uv, "Scale": (scale[0], scale[1], 1)})
    def t(kind, data):
        im = bpy.data.images.load(str(TEX/f"{name}_{kind}.jpg"), check_existing=True)
        if data:
            im.colorspace_settings.name = "Non-Color"
        return n.add("TexImage", {"Vector": m.outputs[0]}, image=im).outputs[0]
    g = n.add("NewGeometry")
    col = n.mix(.55, t("diff", False), rgb(tint), "MULTIPLY")
    col = n.mix(.45, col, rgb(tint))
    f = n.math("MULTIPLY", n.step(n.noise(3.5, 8, g.outputs["Position"]), .52, .66), moss)
    col = n.mix(f, col, n.mix(n.noise(90, 3, g.outputs["Position"]), rgb("#39451a"), rgb("#8a9a3a")))
    n.set(Base_Color=col, Roughness=.55, Specular_IOR_Level=.5, Normal=n.bump(t("disp", True), .035, 1.), Coat_Weight=.7, Coat_Roughness=.22)
    n.p.inputs["Coat IOR"].default_value = 1.33
    return n.mat


def leaf(name, a, b, through=.45):
    """Thin wet leaf: some light comes through from behind."""
    n = Nodes(name)
    r = n.add("ObjectInfo").outputs["Random"]
    g = n.add("NewGeometry")
    v = n.math("MULTIPLY_ADD", n.noise(5, 3, g.outputs["Position"]), .8, n.math("MULTIPLY_ADD", r, .5, -.2), clamp=True)
    col = n.mix(v, rgb(a), rgb(b))
    n.set(Base_Color=col, Roughness=.38, Coat_Weight=.6, Coat_Roughness=.1)
    tr = n.add("BsdfTranslucent", {0: n.mix(.4, col, rgb("#c8e85a"))})
    mx = n.add("MixShader", {0: through, 1: n.p.outputs[0], 2: tr})
    out = next(q for q in n.t.nodes if q.type == "OUTPUT_MATERIAL")
    n.t.links.new(mx.outputs[0], out.inputs[0])
    return n.mat


def retint(mat, hue=.5, sat=1., val=1., mult=None, rough=None):
    """Nudge the colour of a downloaded material."""
    t = mat.node_tree
    for p in [q for q in t.nodes if q.type == "BSDF_PRINCIPLED"]:
        s = p.inputs["Base Color"]
        h = t.nodes.new("ShaderNodeHueSaturation")
        h.inputs[0].default_value, h.inputs[1].default_value, h.inputs[2].default_value = hue, sat, val
        last = h.outputs[0]
        if s.links:
            t.links.new(s.links[0].from_socket, h.inputs[4])
        if mult:
            m = t.nodes.new("ShaderNodeMix")
            m.data_type, m.blend_type = "RGBA", "MULTIPLY"
            m.inputs[0].default_value = 1
            t.links.new(last, m.inputs[6])
            m.inputs[7].default_value = mult
            last = m.outputs[2]
        t.links.new(last, s)
        if rough is not None:
            for l in list(p.inputs["Roughness"].links):
                t.links.remove(l)
            p.inputs["Roughness"].default_value = rough
        p.inputs["Coat Weight"].default_value = .4
        p.inputs["Coat Roughness"].default_value = .18
    return mat


# ---------------------------------------------------------------- parts

def load(name, *want):
    with bpy.data.libraries.load(str(MODELS/name/f"{name}.blend")) as (src, dst):
        dst.objects = [o for o in want if o in src.objects]
    out = []
    for o in dst.objects:
        o.modifiers.clear()
        o.location, o.rotation_euler = (0, 0, 0), (0, 0, 0)
        o.parent = None
        out.append(o)
    missing = set(want) - {o.name for o in out}
    if missing:
        raise ValueError(f"{name}: no {missing}")
    return out


def scatter(name, child, pos, nor, yaw, scale, col):
    """Many copies of one object, one per little square, which sets its place, tilt and size."""
    if len(pos) == 0:
        return
    pos, nor = np.asarray(pos, float), np.asarray(nor, float)
    ref = np.stack([np.cos(yaw), np.sin(yaw), np.zeros(len(pos))], 1)
    u = ref - nor*(ref*nor).sum(1, keepdims=True)
    u /= np.linalg.norm(u, axis=1, keepdims=True)
    w = np.cross(nor, u)
    s = np.broadcast_to(scale, len(pos))[:, None]/2
    v = np.stack([pos-u*s-w*s, pos+u*s-w*s, pos+u*s+w*s, pos-u*s+w*s], 1).reshape(-1, 3)
    f = np.arange(len(v)).reshape(-1, 4)
    me = bpy.data.meshes.new(name)
    me.from_pydata(v.tolist(), [], f.tolist())
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    ob.instance_type = "FACES"
    ob.use_instance_faces_scale = True
    ob.show_instancer_for_render = ob.show_instancer_for_viewport = False
    c = child.copy()
    col.objects.link(c)
    c.parent = ob
    c.matrix_parent_inverse = Matrix()
    c.location = (0, 0, 0)
    return ob


def soup(name, parts, mat, uv=None):
    """One mesh from (vertices, faces) pieces."""
    vs, fs, k = [], [], 0
    for v, f in parts:
        vs.append(v)
        fs += [tuple(i+k for i in q) for q in f]
        k += len(v)
    me = bpy.data.meshes.new(name)
    me.from_pydata(np.concatenate(vs).tolist(), [], fs)
    me.polygons.foreach_set("use_smooth", [True]*len(me.polygons))
    me.materials.append(mat)
    return bpy.data.objects.new(name, me)


def stick(p, r, sides=6):
    """Tapered tube through points p with radii r, as (vertices, faces)."""
    p = np.asarray(p, float)
    t = np.gradient(p, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    ref = A([.3, .2, .93]) if abs(t[0][2]) < .8 else A([1., 0, 0])
    u = np.cross(t, ref)
    u /= np.linalg.norm(u, axis=1, keepdims=True)
    w = np.cross(t, u)
    a = np.linspace(0, 2*np.pi, sides, endpoint=False)
    v = p[:, None] + np.asarray(r)[:, None, None]*(np.cos(a)[None, :, None]*u[:, None] + np.sin(a)[None, :, None]*w[:, None])
    f = [(i*sides+j, i*sides+(j+1) % sides, (i+1)*sides+(j+1) % sides, (i+1)*sides+j) for i in range(len(p)-1) for j in range(sides)]
    return v.reshape(-1, 3), f


def huckleberry(rng, k, stem_mat, leaf_mat):
    """Red huckleberry: airy, zigzag green twigs with small bright oval leaves held flat."""
    sticks, leaves = [], []

    def twig(p, d, length, r, depth):
        n = 7
        pts = [p]
        for i in range(n):
            d = d + rng.normal(0, .16, 3) + A([0, 0, -.05 if depth else .06])
            d /= np.linalg.norm(d)
            pts.append(pts[-1] + d*length/n)
        pts = A(pts)
        sticks.append(stick(pts, np.linspace(r, r*.45, n+1), 5))
        if depth < 3:
            for i in range(1, n+1):
                for _ in range(1 if depth == 0 else 1 + (rng.random() < .4)):
                    if rng.random() < (.95 if depth else .85):
                        a = rng.uniform(0, 2*np.pi)
                        side = A([math.cos(a), math.sin(a), rng.uniform(-.1, .45)])
                        q = d*.55 + side*.85
                        twig(pts[i], q/np.linalg.norm(q), length*rng.uniform(.34, .55), r*.5, depth+1)
        if depth >= 2:
            for i in range(1, n+1):
                for s in (-1, 1):
                    if rng.random() < .8:
                        side = np.cross(d, [0, 0, 1])
                        side = side/np.linalg.norm(side)*s
                        o = d*.5 + side + A([0, 0, rng.uniform(-.35, .25)])
                        o /= np.linalg.norm(o)
                        l = rng.uniform(.013, .024)
                        w = np.cross(o, [0, 0, 1]) + rng.normal(0, .25, 3)
                        w = w/np.linalg.norm(w)*l*.27
                        up = np.cross(w, o)
                        up = up/np.linalg.norm(up)*l*.10
                        b = pts[i]
                        leaves.append((A([b, b+o*l*.33+w+up, b+o*l*.72+w*.8+up, b+o*l, b+o*l*.72-w*.8+up, b+o*l*.33-w+up, b+o*l*.5]), [(0, 6, 2, 1), (6, 3, 2), (0, 5, 4, 6), (6, 4, 3)]))
    for _ in range(3):
        a = rng.uniform(0, 2*np.pi)
        twig(A([math.cos(a)*.03, math.sin(a)*.03, 0]), A([math.cos(a)*.45, math.sin(a)*.45, 1.]), rng.uniform(.65, 1.0), .0055, 0)
    ob = soup(f"huckleberry {k}", sticks + leaves, stem_mat)
    ob.data.materials.append(leaf_mat)
    split = sum(len(f) for _, f in sticks)
    idx = np.zeros(len(ob.data.polygons), np.int32)
    idx[split:] = 1
    ob.data.polygons.foreach_set("material_index", idx)
    return ob


def trunk(x, y, z, r, height, lean, rng, mat, col, sides=40, step=.25, log=None):
    """A tree trunk, or a fallen log when `log` gives its path."""
    if log is None:
        h = np.concatenate([np.linspace(-.4, 1.2, 14), np.arange(1.45, height, step)])
        c = np.stack([x + lean[0]*h + .05*np.sin(h*.35 + x), y + lean[1]*h + .05*np.cos(h*.3 + y), z + h], 1)
        rad = r*(1 - .6*np.clip(h/height, 0, 1)) * (1 + .55*np.exp(-np.clip(h+.1, 0, 9)/.32))
    else:
        c = kit.bezier(log, 40)
        h = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))])
        rad = r*(1 - .35*h/h[-1])
    t = kit.tangents(c)
    ref = A([1., 0, 0]) if log is None else A([0, 0, 1.])
    u = ref - t*(t @ ref)[:, None]
    u /= np.linalg.norm(u, axis=1, keepdims=True)
    w = np.cross(t, u)
    a = np.linspace(0, 2*np.pi, sides+1)
    H, B = np.meshgrid(h, a, indexing="ij")
    root = np.exp(-np.clip(H+.1, 0, 9)/.3)*(log is None)
    k = 1 + .07*noise(np.cos(B)*1.6 + x*7, np.sin(B)*1.6 + H*.9, 7) + .035*noise(np.cos(B)*5 + x, np.sin(B)*5 + H*3, 9) + root*.35*noise(np.cos(B)*2.2 + y, np.sin(B)*2.2, 4)
    if log is not None:
        k = k + .16*noise(H*1.1 + r*90, np.cos(B)*.8, 23) + .09*noise(H*3.1, np.sin(B)*1.5 + r*70, 29)
    k[:, -1] = k[:, 0]
    v = c[:, None] + (rad[:, None]*k)[..., None]*(np.cos(a)[None, :, None]*u[:, None] + np.sin(a)[None, :, None]*w[:, None])
    n, m = len(h), sides+1
    i = np.arange(n*m).reshape(n, m)
    f = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4)
    f = f.tolist() + [i[0, ::-1].tolist(), i[-1].tolist()]
    me = bpy.data.meshes.new("trunk")
    me.from_pydata(v.reshape(-1, 3).tolist(), [], f)
    me.polygons.foreach_set("use_smooth", [True]*len(me.polygons))
    l = me.uv_layers.new(name="UVMap")
    vi = np.zeros(len(me.loops), np.int32)
    me.loops.foreach_get("vertex_index", vi)
    turns = max(1, round(r/.12))
    uv = np.stack([B.ravel()[vi]/(2*np.pi)*turns/3*1., H.ravel()[vi]/(2*np.pi*.12)/1.*1/ .8 * .55], 1)
    l.data.foreach_set("uv", uv.astype(np.float32).ravel())
    me.materials.append(mat)
    ob = bpy.data.objects.new("trunk", me)
    col.objects.link(ob)
    return c, rad, u, w


def moss_material():
    """Soaked moss: yellow-green tips over darker olive, lit through from behind. Tips are the high end of each strand."""
    m = leaf("Moss", "#56631a", "#9c9f3a", .38)
    t = m.node_tree
    n = Nodes.__new__(Nodes)
    n.mat, n.t, n.p = m, t, next(q for q in t.nodes if q.type == "BSDF_PRINCIPLED")
    tip = n.add("Attribute", attribute_name="tip").outputs["Fac"]
    old = n.p.inputs["Base Color"].links[0].from_socket
    col = n.mix(n.step(tip, .0, .8), rgb("#2a2f0f"), old)
    n.set(Base_Color=col, Coat_Weight=.3)
    return m


def moss_clumps(rng):
    """Cushions of real scanned moss strands."""
    names = [f"moss_strand_{c}_LOD1" for c in "acdefg"] + ["moss_strand_tall_a_LOD1", "moss_strand_tall_b_LOD1"]
    src = load("moss_01", *names)
    mat = moss_material()
    data = []
    for o in src:
        me = o.data
        v = np.zeros(len(me.vertices)*3, np.float32)
        me.vertices.foreach_get("co", v)
        uv = {}
        for p in me.polygons:
            for q in p.loop_indices:
                uv[q] = me.uv_layers.active.data[q].uv[:]
        data.append((v.reshape(-1, 3), [tuple(p.vertices) for p in me.polygons], [uv[q] for p in me.polygons for q in p.loop_indices]))
    out = []
    for k in range(4):
        vs, fs, uvs, tips, base = [], [], [], [], 0
        for _ in range(520):
            v, f, uv = data[rng.integers(len(data))]
            rr = .055*math.sqrt(rng.random())
            a, yaw = rng.uniform(0, 2*np.pi, 2)
            rot = A(Matrix.Rotation(yaw, 3, "Z")) @ A(Matrix.Rotation(rng.normal(0, .35), 3, "X"))
            s = rng.uniform(.65, 1.15)
            top = .012*(1-(rr/.055)**2) - .004
            vs.append(v @ rot.T*s + [rr*math.cos(a), rr*math.sin(a), top])
            fs += [tuple(i+base for i in q) for q in f]
            uvs += uv
            tips.append((v[:, 2]-v[:, 2].min())/max(np.ptp(v[:, 2]), 1e-6))
            base += len(v)
        me = bpy.data.meshes.new(f"moss {k}")
        me.from_pydata(np.concatenate(vs).tolist(), [], fs)
        l = me.uv_layers.new(name="UVMap")
        l.data.foreach_set("uv", A(uvs, np.float32).ravel())
        me.attributes.new("tip", "FLOAT", "POINT").data.foreach_set("value", np.concatenate(tips).astype(np.float32))
        me.materials.append(mat)
        out.append(bpy.data.objects.new(f"moss {k}", me))
    return out


def litter(rng):
    """Patches of fallen needles and twigs."""
    mat = Nodes("Needle litter")
    r = mat.add("NewGeometry")
    mat.set(Base_Color=mat.mix(mat.noise(40, 2, r.outputs["Position"]), rgb("#2c1a10"), rgb("#74492a")), Roughness=.5, Coat_Weight=.4)
    out = []
    for k in range(3):
        parts = []
        for _ in range(170):
            a, yaw = rng.uniform(0, 2*np.pi, 2)
            rr = .11*math.sqrt(rng.random())
            big = rng.random() < .05
            l = rng.uniform(.05, .13) if big else rng.uniform(.010, .022)
            c = A([rr*math.cos(a), rr*math.sin(a), rng.uniform(.0005, .004)])
            d = A([math.cos(yaw), math.sin(yaw), rng.normal(0, .12)])*l/2
            s = A([-d[1], d[0], 0])*rng.normal(0, .25)
            rad = rng.uniform(.0010, .0020) if big else .00042
            parts.append(stick([c-d, c+s*.6, c+d], [rad, rad, rad*.6], 5 if big else 3))
        out.append(soup(f"litter {k}", parts, mat.mat))
    return out


def build(front, eye, slopes=(25, 23), squash=.010):
    rng = np.random.default_rng(8)
    col = bpy.data.collections.new("Forest")
    bpy.context.scene.collection.children.link(col)
    G = Ground(front, slopes, squash)
    gm = ground_material()

    # near ground, fine enough to hold cracks; then the forest floor around it
    x, y = np.arange(-2.6, 3.5, .0065), np.arange(-2.2, 3.1, .0065)
    X, Y = np.meshgrid(x, y, indexing="ij")
    z, bank, crack = G.height(X, Y)
    cav = np.clip(blur(z, 7)-z, 0, .05)
    grid("rock", x, y, z, gm, col, dict(bank=bank, crack=crack, cavity=cav))
    near = (z, bank, crack, cav)
    fx, fy = np.arange(-26, 26, .16), np.concatenate([np.arange(-60, -12, .4), np.arange(-12, 6, .12)])
    X2, Y2 = np.meshgrid(fx, fy, indexing="ij")
    z2, b2, c2 = G.height(X2, Y2, False)
    hole = (X2 > x[0]+.1) & (X2 < x[-1]-.1) & (Y2 > y[0]+.1) & (Y2 < y[-1]-.1)
    grid("floor", fx, fy, z2 - .35*hole - .012, gm, col, dict(bank=b2, crack=c2*0, cavity=c2*0))

    def spots(count, x0, x1, y0, y1, keep=None):
        px_, py_ = rng.uniform(x0, x1, count), rng.uniform(y0, y1, count)
        if keep is not None:
            k = keep(px_, py_)
            px_, py_ = px_[k], py_[k]
        h, n = G.at(px_, py_)
        return np.stack([px_, py_, h], 1), n

    # scanned boulders half sunk into the slope, regraded to granite
    greys = []
    for name, want in (("namaqualand_boulder_02", "namaqualand_boulder_02_LOD0"), ("namaqualand_boulder_03", "namaqualand_boulder_03_LOD0"), ("namaqualand_boulder_04", "namaqualand_boulder_04_LOD0")):
        o = load(name, want)[0]
        retint(o.data.materials[0], .5, .26, 1.0, (.92, .90, .86, 1), .42)
        greys.append(o)
    mossy = load("rock_moss_set_01", *(f"rock_moss_set_01_rock0{i}" for i in (2, 3, 5))) + load("rock_moss_set_02", *(f"rock_moss_set_02_rock{i}" for i in ("07", "10", "12")))
    for m in {o.data.materials[0] for o in mossy}:
        retint(m, .49, .75, .8, None, .45)

    def rock(o, at, size, yaw, sink=.35, tilt=(0, 0)):
        c = o.copy()
        col.objects.link(c)
        dim = max(o.dimensions)
        s = size/dim
        c.scale = (s, s, s)
        c.rotation_euler = (tilt[0], tilt[1], yaw)
        lo = min(q[2] for q in o.bound_box)*s
        hh = o.dimensions[2]*s
        c.location = (at[0], at[1], float(G.at(at[0], at[1])[0][0]) - lo - hh*sink)
    rock(greys[1], (-1.65, 1.35), 1.5, 2.2, .55)
    rock(greys[2], (2.15, 1.55), 1.35, .6, .50)
    rock(greys[0], (.75, 2.35), 1.3, .3, .45)
    rock(greys[2], (-.55, 2.2), .95, 3.6, .45)
    rock(greys[1], (2.05, -.55), .42, 1.1, .35)
    rock(greys[2], (1.72, -.72), .27, 2.7, .3)
    rock(greys[0], (2.75, .55), .55, 4.1, .4)
    rock(mossy[1], (-1.75, -1.0), 1.1, .4, .35)
    rock(mossy[0], (-2.7, -1.5), 1.5, 2.0, .4)
    rock(mossy[3], (3.0, -1.3), .7, 2.0, .4)
    rock(mossy[2], (3.9, -4.2), 1.6, 1.0, .4)
    for k in range(26):
        q = rng.uniform(-2.2, 3), rng.uniform(-.9, 2.3)
        if abs(q[1]) > .25 or not -.6 < q[0] < 1.6:
            rock(mossy[3 + k % 3] if k % 3 else greys[k % 2], q, rng.uniform(.04, .14), rng.uniform(0, 6), .3)

    # trunks: a few placed to frame the rider, the rest at random
    looks = [bark("japanese_cedar_bark", "#2b201a", .5), bark("pine_bark", "#3a2e27", .45), bark("bark_brown_02", "#46413a", .7)]
    placed = [(-1.75, -3.3, .175, 1), (1.95, -3.1, .150, 1), (2.75, -4.3, .115, 2), (-.55, -5.2, .12, 0), (.45, -6.8, .15, 0), (3.7, -3.6, .16, 0), (-3.1, -4.4, .13, 2), (1.25, -7.6, .13, 2), (-2.3, -6.6, .15, 0)]
    tries = 0
    while len(placed) < 125 and tries < 9000:
        tries += 1
        yy = -5 - 40*rng.random()**1.25
        xx = rng.uniform(-1, 1)*(3.4 + abs(yy)*.62) + .5
        if all(math.hypot(xx-p[0], yy-p[1]) > .75 + .012*abs(yy) for p in placed):
            placed.append((xx, yy, rng.uniform(.07, .20)*(1 if rng.random() < .85 else 1.6), int(rng.integers(3))))
    dead = Nodes("Dead twigs")
    pos = dead.add("NewGeometry").outputs["Position"]
    dead.set(Base_Color=dead.mix(dead.step(dead.noise(6, 4, pos), .45, .6), rgb("#3c3128"), rgb("#737a3a")), Roughness=.6, Coat_Weight=.3)
    twigs = []
    moss_at = []
    for x0, y0, r0, kind in placed:
        z0 = float(G.at(x0, y0)[0][0])
        lean = rng.normal(0, .018, 2)
        close = y0 > -9
        c, rad, u, w = trunk(x0, y0, z0, r0, 24, lean, rng, looks[kind], col, 56 if close else 20, .22 if close else 1.2)
        for _ in range(26 if close else 9 if y0 > -20 else 3):
            h = rng.uniform(.9, 9) if close else rng.uniform(1, 13)
            i = int(np.argmin(np.abs(c[:, 2]-z0-h)))
            a = rng.uniform(0, 2*np.pi)
            d = A([math.cos(a), math.sin(a), rng.uniform(-.25, .25)])
            l = rng.uniform(.25, 1.7)*(1 if close else 1.5)
            t = np.linspace(0, 1, 9)
            bend = rng.normal(0, .22, 3) + A([0, 0, rng.uniform(-.35, .15)])
            p = c[i] + d*rad[i]*.8 + t[:, None]*d*l + (t**2)[:, None]*bend*l + rng.normal(0, .012, (9, 3))*l*t[:, None]
            rr = rng.uniform(.004, .011)
            twigs.append(stick(p, rr*(1-.82*t), 6))
            for _ in range(rng.integers(0, 5) if close else 1):
                j = rng.integers(3, 8)
                dd = d + rng.normal(0, .55, 3)
                q = p[j] + np.linspace(0, 1, 5)[:, None]*dd/np.linalg.norm(dd)*l*rng.uniform(.15, .4)
                twigs.append(stick(q, rr*.4*(1-.7*np.linspace(0, 1, 5)), 4))
        if y0 > -7.5:                                    # moss creeping up from the roots
            for _ in range(420):
                i = rng.integers(0, 24)
                a = rng.uniform(0, 2*np.pi)
                if c[i][2]-z0 < 1.5 and noise(A([math.cos(a)*1.4+x0]), A([(c[i][2]-z0)*1.6+math.sin(a)*1.4]), 12)[0] > -.05 + .35*(c[i][2]-z0):
                    nrm = u[i]*math.cos(a) + w[i]*math.sin(a)
                    moss_at.append((c[i] + nrm*rad[i]*.98, nrm, rng.uniform(.6, 1.1)))
    ob = soup("dead twigs", twigs, dead.mat)
    col.objects.link(ob)

    # fallen logs, running downhill like the ones behind your buddy
    H = lambda a, b: float(G.at(a, b)[0][0])
    logs = [([(-3.6, -1.9, H(-3.6, -1.9)+.42), (-1.2, -1.75, H(-1.2, -1.75)+.34), (1.6, -1.85, H(1.6, -1.85)+.30), (4.6, -2.2, H(4.6, -2.2)+.30)], .150),
            ([(-4.5, -3.0, H(-4.5, -3)+.35), (-1., -2.75, H(-1, -2.75)+.42), (2.2, -2.5, H(2.2, -2.5)+.30), (5.4, -2.9, H(5.4, -2.9)+.10)], .125),
            ([(.4, -4.9, H(.4, -4.9)+.55), (2.6, -3.7, H(2.6, -3.7)+.45), (4.8, -2.7, H(4.8, -2.7)+.35)], .10),
            ([(-3.8, -5.6, H(-3.8, -5.6)+.3), (-.5, -6.0, H(-.5, -6.)+.5), (4.4, -6.6, H(4.4, -6.6)+.4)], .17),
            ([(-2.9, -.95, H(-2.9, -.95)+.24), (-1.9, -1.25, H(-1.9, -1.25)+.22), (-.9, -2.0, H(-.9, -2.)+.2)], .085)]
    for p, r0 in logs:
        c, rad, u, w = trunk(0, 0, 0, r0, 0, None, rng, looks[2], col, 56, .1, A(p))
        length = np.linalg.norm(np.diff(c, axis=0), axis=1).sum()
        for _ in range(int(length*r0*3400)):
            i = rng.integers(0, len(c))
            a = rng.normal(0, .95)
            if abs(a) < 2.1 and fbm(A([c[i][0]*1.3 + a]), A([c[i][1]*2 + i*.05]), 3, 21)[0] > -.06 - .22*math.cos(a):
                nrm = u[i]*math.cos(a) + w[i]*math.sin(a)
                nn = nrm + A([0, 0, .25])
                moss_at.append((c[i] + nrm*rad[i]*.97 + rng.normal(0, .02)*A(kit.tangents(c)[i]), nn/np.linalg.norm(nn), rng.uniform(.45, 1.35)))

    # moss carpets on the bank, in cushions, thinning out over the rock
    clumps = moss_clumps(rng)
    def mossy_place(a, b):
        f = fbm(a*1.1, b*1.1, 4, 31)
        return (rng.random(len(a)) < smooth(-b + .5*f, .72, 1.25)*smooth(f, -.42, -.05))
    P1, N1 = spots(15000, -3.2, 4.6, -4.6, -.6, mossy_place)
    P2, N2 = spots(9000, -7, 8, -11, -4.4, lambda a, b: fbm(a*.9, b*.9, 4, 31) > -.12)
    sel = [(crack.ravel() > .35) & (Y.ravel() > .2) & (fbm(X.ravel()*.9, Y.ravel()*.9, 3, 55) > .05)]
    for cx, a in zip((0, front[0]), slopes):                                  # tyres scrape the rock clean where they touch it
        sel[0] &= ~((np.abs(X.ravel() - cx + R*math.sin(math.radians(a))) < .30) & (Y.ravel() < .75))
    idx = rng.choice(np.flatnonzero(sel[0]), 1100, replace=False)
    P3 = np.stack([X.ravel()[idx], Y.ravel()[idx], z.ravel()[idx]], 1)
    N3 = G.at(P3[:, 0], P3[:, 1])[1]
    ps = [np.concatenate([P1, A([m[0] for m in moss_at]), P3]), P2]
    ns = [np.concatenate([N1, A([m[1] for m in moss_at]), N3]), N2]
    sc = [np.concatenate([rng.uniform(.7, 1.5, len(P1)), A([m[2] for m in moss_at]), rng.uniform(.25, .7, len(P3))]), rng.uniform(1.8, 3.2, len(P2))]
    for p, nn, s in zip(ps, ns, sc):
        k = rng.integers(4, size=len(p))
        for i in range(4):
            m = k == i
            scatter(f"moss patch {i}", clumps[i], p[m], nn[m], rng.uniform(0, 6.28, m.sum()), s[m], col)

    # needles and twigs, mostly where water leaves them
    lit = litter(rng)
    w = (np.clip(crack*1.2 + cav*30, 0, 1) + .012 + .16*(np.abs(Y) < .5)*(fbm(X*2, Y*2, 3, 66) > .15) + .3*bank*(Y > -1.3)).ravel()
    w *= (Y.ravel() > -1.6)
    idx = rng.choice(len(w), 1700, p=w/w.sum())
    pp = np.stack([X.ravel()[idx], Y.ravel()[idx], z.ravel()[idx] + .002], 1)
    nn = G.at(pp[:, 0], pp[:, 1])[1]
    for i in range(3):
        scatter(f"litter {i}", lit[i], pp[i::3], nn[i::3], rng.uniform(0, 6.28, len(pp[i::3])), rng.uniform(.5, 1.1, len(pp[i::3])), col)

    up = lambda k: np.tile([0, 0, 1.], (k, 1))
    # sword ferns
    ferns = load("fern_02", "fern_02_a", "fern_02_b", "fern_02_c", "fern_02_d")
    retint(ferns[0].data.materials[0], .485, 1.0, 1.35, None, .4)
    spot = A([(-1.45, -.98), (-2.3, -1.15), (-.95, -1.35), (2.55, -1.2), (1.5, -1.5), (3.3, -1.9), (-1.2, -2.3), (.5, -1.55), (-2.0, -2.1)])
    fp = np.concatenate([np.column_stack([spot, G.at(spot[:, 0], spot[:, 1])[0]]), spots(75, -7, 8, -11, -2.4)[0]])
    fk = rng.integers(4, size=len(fp))
    for i in range(4):
        m = fk == i
        scatter(f"fern {i}", ferns[i], fp[m] + [0, 0, .02], up(m.sum()), rng.uniform(0, 6.28, m.sum()), rng.uniform(.65, 1.2, m.sum()), col)

    # huckleberry and salal-like shrubs
    stem = Nodes("Green stem")
    stem.set(Base_Color=rgb("#4f5a26"), Roughness=.5)
    lf = leaf("Huckleberry leaf", "#37701a", "#93bf3a")
    bushes = [huckleberry(rng, k, stem.mat, lf) for k in range(5)]
    spot = A([(2.05, -1.35), (2.9, -1.5), (.75, -2.25), (-.35, -2.15), (3.5, -2.6), (1.75, -2.25), (-1.55, -2.35), (-2.3, -2.5), (2.9, -2.9), (3.9, -1.6)])
    bp = np.concatenate([np.column_stack([spot, G.at(spot[:, 0], spot[:, 1])[0]]), spots(150, -8, 9, -13, -3.0, lambda a, b: fbm(a*.5, b*.5, 3, 17) > -.12)[0]])
    bk = rng.integers(5, size=len(bp))
    bs = np.where(np.arange(len(bp)) < len(spot), rng.uniform(.42, .72, len(bp)), rng.uniform(.6, 1.15, len(bp)))
    for i in range(5):
        m = bk == i
        scatter(f"bush {i}", bushes[i], bp[m], up(m.sum()), rng.uniform(0, 6.28, m.sum()), bs[m], col)
    shrubs = load("shrub_04", *(f"shrub_04_{c}_LOD0" for c in "abcd"))
    retint(shrubs[0].data.materials[0], .485, 1.0, 1.25, None, .35)
    sp, _ = spots(340, -6, 7, -9, -1.05)
    for i, o in enumerate(shrubs):
        q = sp[i::4]
        scatter(f"shrub {i}", o, q, up(len(q)), rng.uniform(0, 6.28, len(q)), rng.uniform(.8, 1.7, len(q)), col)

    # conifers: saplings under the big trees, whole firs further back
    sap = load("fir_sapling", "fir_sapling_a", "fir_sapling_b", "fir_sapling_c")
    med = load("fir_sapling_medium", *(f"fir_sapling_medium_{c}_LOD0" for c in "abc"))
    big = load("fir_tree_01", *(f"fir_tree_01_{c}_LOD1" for c in "abc"))
    for m in {m for o in sap+med+big for m in o.data.materials if "twig" in m.name}:
        retint(m, .47, .95, 1.75, None, .45)
    for group, count, box, size in ((sap, 22, (-6, 7, -9, -2.9), (.7, 1.3)), (med, 34, (-13, 14, -24, -7.5), (.6, 1.1)), (big, 54, (-26, 27, -46, -13), (.95, 1.35))):
        q, _ = spots(count, *box)
        for i, o in enumerate(group):
            p = q[i::3]
            scatter(f"{o.name} trees", o, p, up(len(p)), rng.uniform(0, 6.28, len(p)), rng.uniform(*size, len(p)), col)
    sticks = load("dry_branches_medium_01", *(f"dry_branches_medium_01_{c}" for c in "abc"))
    q = A([(1.55, -.75), (-.7, .75), (.35, 1.25), (2.3, .1), (-1.6, .3), (1.2, -1.05), (.2, -1.15)])
    h, nn = G.at(q[:, 0], q[:, 1])
    for i, o in enumerate(sticks):
        k = slice(i, None, 3)
        scatter(f"branch {i}", o, np.column_stack([q, h+.015])[k], nn[k], rng.uniform(0, 6.28, len(q[k])), rng.uniform(.4, .8, len(q[k])), col)
    return G
