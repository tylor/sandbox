"""Materials for the bike and rider, all with an optional coat of rain and trail dirt."""
from pathlib import Path

import bpy

DECALS = Path(__file__).parent / "decals"
CACHE = {}


class Nodes:
    def __init__(self, name):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.t = self.mat.node_tree
        self.p = self.t.nodes["Principled BSDF"]

    def add(self, kind, inputs=None, **props):
        n = self.t.nodes.new("ShaderNode" + kind)
        for k, v in props.items():
            setattr(n, k, v)
        for k, v in (inputs or {}).items():
            self.put(n.inputs[k], v)
        return n

    def put(self, socket, v):
        if isinstance(v, bpy.types.NodeSocket):
            self.t.links.new(v, socket)
        elif isinstance(v, bpy.types.Node):
            self.t.links.new(v.outputs[0], socket)
        else:
            socket.default_value = v

    def set(self, **kw):
        for k, v in kw.items():
            self.put(self.p.inputs[k.replace("_", " ")], v)

    def math(self, op, a, b=0., c=0., clamp=False):
        n = self.add("Math", operation=op, use_clamp=clamp)
        for s, v in zip(n.inputs, (a, b, c)):
            self.put(s, v)
        return n.outputs[0]

    def mix(self, f, a, b, mode="MIX"):
        n = self.add("Mix", data_type="RGBA", blend_type=mode)
        self.put(n.inputs[0], f)
        self.put(n.inputs[6], a)
        self.put(n.inputs[7], b)
        return n.outputs[2]

    def step(self, x, a, b, lo=0., hi=1.):
        n = self.add("MapRange", {0: x, 1: a, 2: b, 3: lo, 4: hi}, interpolation_type="SMOOTHSTEP")
        return n.outputs[0]

    def obj(self):
        return self.add("TexCoord").outputs["Object"]

    def noise(self, scale, detail=4, coords=None, rough=.55):
        n = self.add("TexNoise", {"Vector": coords or self.obj(), "Scale": scale, "Detail": detail, "Roughness": rough})
        return n.outputs[0]

    def bump(self, height, distance, strength=1., normal=None):
        n = self.add("Bump", {"Height": height, "Distance": distance, "Strength": strength})
        if normal:
            self.put(n.inputs["Normal"], normal)
        return n.outputs[0]


def rgb(h):
    c = [int(h[i:i+2], 16)/255 for i in (1, 3, 5)]
    return tuple(v/12.92 if v <= .04045 else ((v+.055)/1.055)**2.4 for v in c) + (1,)


def drops(n, amount=1.):
    """Beads of water: two sizes, random radius. Returns their height, 0 to 1."""
    co = n.obj()
    total = None
    for scale, chance in ((170, .22), (520, .42)):
        v = n.add("TexVoronoi", {"Vector": co, "Scale": scale, "Randomness": 1.}, voronoi_dimensions="3D")
        size = n.add("SeparateColor", {0: v.outputs["Color"]}).outputs[0]
        r = n.math("MULTIPLY", n.step(size, 1 - chance*amount, 1), .5)
        q = n.math("DIVIDE", v.outputs["Distance"], n.math("MAXIMUM", r, .001))
        h = n.math("SQRT", n.math("SUBTRACT", 1, n.math("MULTIPLY", q, q), clamp=True))
        h = n.math("MULTIPLY", h, r)
        h = n.math("MULTIPLY", h, 520/scale)
        total = h if total is None else n.math("MAXIMUM", total, h)
    return total


GRIT = 1.                            # overall amount of trail dirt on everything
SOIL = ("#3a2818", "#7a6248")        # wet mud, and paler dried specks


def grit(n, amount=1., low=.30, high=.75, co=None):
    """What a wet trail flings up: specks and smears of mud, thicker lower down. Returns how much dirt covers each
    spot, how tall it stands, and its colour. low, high: heights in the object's own space between which it thins out."""
    co = co or n.obj()
    z = n.add("SeparateXYZ", {0: co}).outputs[2]
    near = n.step(z, high, low, .30, 1.)
    patch = n.step(n.noise(11, 5, co), .34, .66, .25, 1.)
    where = n.math("MULTIPLY", n.math("MULTIPLY", near, patch), amount*GRIT)
    total = None
    for scale, chance in ((95, .16), (230, .30), (560, .42)):
        warp = n.add("VectorMath", {0: co, 1: n.add("VectorMath", {0: n.add("TexNoise", {"Vector": co, "Scale": scale*1.6}).outputs[1], "Scale": .7/scale}, operation="SCALE")}, operation="ADD")
        v = n.add("TexVoronoi", {"Vector": warp, "Scale": scale})
        size = n.add("SeparateColor", {0: v.outputs["Color"]}).outputs[0]
        r = n.math("MULTIPLY", n.step(size, n.math("SUBTRACT", 1, n.math("MULTIPLY", where, chance)), 1.02), .46)
        h = n.math("DIVIDE", n.math("SUBTRACT", r, v.outputs["Distance"], clamp=True), .16, clamp=True)
        total = h if total is None else n.math("MAXIMUM", total, h)
    smear = n.math("MULTIPLY", n.math("MULTIPLY", n.step(n.noise(24, 8, co), .50, .74), n.step(n.noise(260, 4, co), .28, .60)), n.math("MULTIPLY", where, .75))
    cover = n.math("MAXIMUM", n.step(total, .05, .45), smear)
    return cover, total, n.mix(n.noise(300, 3, co), rgb(SOIL[0]), rgb(SOIL[1]))


def simple(name, colour, metallic=0., rough=.4, coat=0., grain=None, wet=1., dirt=.0, spec=.5, sss=0., specks=.7):
    if name in CACHE:
        return CACHE[name]
    n = Nodes(name)
    col = rgb(colour) if isinstance(colour, str) else colour
    ro, nor = rough, None
    if grain:
        scale, dist = grain
        nor = n.bump(n.noise(scale, 5), dist)
    if dirt:
        f = n.math("MULTIPLY", n.math("MULTIPLY", n.step(n.noise(14, 9), .42, .68), n.step(n.noise(160, 5), .3, .62)), dirt)
        col = n.mix(f, col, rgb("#3b2a1c"))
        ro = n.math("ADD", rough, n.math("MULTIPLY", f, .3))
    metal = n.math("MULTIPLY", metallic, n.math("SUBTRACT", 1, f)) if dirt else metallic
    clean = 1.
    if specks:
        cover, tall, soil = grit(n, specks)
        clean = n.math("SUBTRACT", 1, cover)
        col, ro, metal = n.mix(cover, col, soil), n.math("MAXIMUM", ro, n.math("MULTIPLY", cover, .72)), n.math("MULTIPLY", metal, clean)
        nor = n.bump(tall, .0006, .8, nor)
    n.set(Base_Color=col, Roughness=ro, Metallic=metal, Specular_IOR_Level=spec)
    if sss:
        n.set(Subsurface_Weight=sss, Subsurface_Radius=(.01, .004, .002), Subsurface_Scale=.6)
    if nor:
        n.set(Normal=nor)
    if wet:
        h = drops(n, wet)
        n.set(Coat_Weight=n.math("MULTIPLY", 1. if coat or wet >= .5 else .6, n.math("MULTIPLY_ADD", clean, .65, .35)), Coat_Roughness=.03 if coat else n.step(h, 0, .05, .28, .02),
              Coat_Normal=n.bump(h, .00045, 1.))
        n.p.inputs["Coat IOR"].default_value = 1.4 if not coat else 1.5
    elif coat:
        n.set(Coat_Weight=coat, Coat_Roughness=.03)
    CACHE[name] = n.mat
    return n.mat


def frame_paint(name="Frame paint", fade=True):
    """Metallic teal, darkening to a charcoal bronze towards the bottom bracket, under gloss lacquer."""
    n = Nodes(name)
    co = n.obj()
    z = n.add("SeparateXYZ", {0: co}).outputs[2]
    teal = n.mix(n.add("LayerWeight", {"Blend": .35}).outputs["Facing"], rgb("#07706f"), rgb("#033646"))
    dark = rgb("#2f2b2a")
    k = n.step(z, .425, .56) if fade else 1.
    col = n.mix(k, dark, teal)
    flake = n.add("TexVoronoi", {"Vector": co, "Scale": 2600.})
    tilt = n.add("NormalMap", {"Color": flake.outputs["Color"], "Strength": .13}, space="OBJECT")
    # Flakes only nudge the surface normal a little.
    mixn = n.add("VectorMath", operation="NORMALIZE")
    a = n.add("VectorMath", operation="ADD")
    s = n.add("VectorMath", operation="SCALE")
    sub = n.add("VectorMath", operation="SUBTRACT")
    n.put(sub.inputs[0], flake.outputs["Color"])
    sub.inputs[1].default_value = (.5, .5, .5)
    n.put(s.inputs[0], sub)
    s.inputs["Scale"].default_value = .16
    n.put(a.inputs[0], n.add("NewGeometry").outputs["Normal"])
    n.put(a.inputs[1], s)
    n.put(mixn.inputs[0], a)
    n.t.nodes.remove(tilt)
    mud = n.math("MULTIPLY", n.step(z, .62, .36), n.math("MULTIPLY", n.step(n.noise(20, 9), .5, .72), n.step(n.noise(220, 5), .35, .6)))
    col = n.mix(mud, col, rgb("#4a3626"))
    h = drops(n, 1.)
    cover, tall, soil = grit(n, 1.)
    clean = n.math("SUBTRACT", 1, cover)
    col = n.mix(cover, col, soil)
    n.set(Base_Color=col, Metallic=n.math("MULTIPLY", n.math("MULTIPLY", n.math("SUBTRACT", 1, mud), .85), clean), Roughness=n.math("MULTIPLY_ADD", cover, .4, .34), Normal=n.bump(tall, .0006, .8, mixn.outputs[0]),
          Coat_Weight=n.math("MULTIPLY_ADD", clean, .7, .3), Coat_Roughness=n.math("MULTIPLY_ADD", mud, .4, .025), Coat_Normal=n.bump(h, .00045))
    return n.mat


def picture(n, name):
    im = bpy.data.images.load(str(DECALS / f"{name}.png"), check_existing=True)
    im.colorspace_settings.name = "Non-Color"
    return n.add("TexImage", {"Vector": n.add("TexCoord").outputs["UV"]}, image=im, extension="CLIP")


def holo(n):
    """Holographic foil: fine ruled patches that split light by the angle you see them from."""
    co = n.obj()
    g = n.add("NewGeometry")
    cells = n.add("TexVoronoi", {"Vector": co, "Scale": 34.}).outputs["Color"]
    cell = n.add("SeparateColor", {0: cells})
    bands = n.noise(9, 2, co)
    # angle between view and the ruling, which turns a little from patch to patch
    rule = n.add("CombineXYZ", {0: n.math("MULTIPLY_ADD", cell.outputs[0], .5, .55), 1: 0., 2: n.math("MULTIPLY_ADD", cell.outputs[1], .8, .3)})
    d = n.add("VectorMath", {0: g.outputs["Incoming"], 1: rule}, operation="DOT_PRODUCT").outputs["Value"]
    phase = n.math("FRACT", n.math("ADD", n.math("MULTIPLY", d, 6.), n.math("MULTIPLY", bands, 3.)))
    hue = n.add("CombineColor", {0: phase, 1: .62, 2: 1.}, mode="HSV").outputs[0]
    glint = n.step(n.math("ABSOLUTE", n.math("SUBTRACT", phase, .5)), .46, .1)
    silver = (.78, .8, .82, 1)
    return n.mix(n.math("MULTIPLY_ADD", glint, .75, .15), silver, hue), glint


def sticker(name, colour="#e8e8e8", foil=False, rough=.35, fade=1., metallic=0., worn=0.):
    """worn: how much has rubbed off."""
    key = f"sticker {name} {colour} {foil} {worn}"
    if key in CACHE:
        return CACHE[key]
    n = Nodes(key)
    tex = picture(n, name)
    sep = n.add("SeparateColor", {0: tex.outputs[0]})
    alpha = n.math("MULTIPLY", sep.outputs[0], fade)
    if worn:
        alpha = n.math("MULTIPLY", alpha, n.math("SUBTRACT", 1, n.math("MULTIPLY", n.step(n.noise(70, 8), .50, .56), worn)))
    cover, tall, soil = grit(n, .8)
    if foil:
        col, glint = holo(n)
        if name == "nsmba":
            # teal and lilac foil with dark letters and a white edge, like the photo
            col = n.mix(.42, col, rgb("#2fb6b8"), "MULTIPLY")
            col = n.mix(sep.outputs[1], col, rgb("#10253a"))
        n.set(Base_Color=n.mix(cover, col, soil), Metallic=n.math("MULTIPLY_ADD", cover, -.75, .75), Roughness=n.math("MULTIPLY_ADD", cover, .5, .2), Emission_Color=n.mix(cover, col, (0, 0, 0, 1)), Emission_Strength=n.math("MULTIPLY", glint, .1))
    else:
        n.set(Base_Color=n.mix(cover, rgb(colour), soil), Roughness=n.math("MULTIPLY_ADD", cover, .4, rough), Metallic=metallic)
    h = drops(n, 1.)
    n.set(Alpha=alpha, Coat_Weight=1., Coat_Roughness=.05, Coat_Normal=n.bump(h, .00045))
    CACHE[key] = n.mat
    return n.mat
