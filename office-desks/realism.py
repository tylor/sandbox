"""Photographic materials, furniture and light for render-office.py.

Everything here works on a planner GLB already imported into Blender. The
planner's local units are centimetres under a 0.01 "Office" node, Z up, with
furniture facing local -Y. CC0 scans come from assets/ (see fetch-assets.py).
"""
import colorsys
from math import cos, pi, radians, sin, tau
from pathlib import Path
import random
import re

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector, noise

ASSETS = Path(__file__).with_name("assets")


# ---------------------------------------------------------------- materials

def principled(mat):
    return next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None) if mat.use_nodes else None


def fresh(mat, colour, roughness, **sockets):
    """Drop everything the browser needed and start from a clean shader."""
    tree = mat.node_tree
    tree.nodes.clear()
    out = tree.nodes.new("ShaderNodeOutputMaterial")
    shader = tree.nodes.new("ShaderNodeBsdfPrincipled")
    tree.links.new(shader.outputs[0], out.inputs[0])
    shader.inputs["Base Color"].default_value = (*colour[:3], 1)
    shader.inputs["Roughness"].default_value = roughness
    for name, value in sockets.items():
        shader.inputs[name.replace("_", " ")].default_value = value
    return shader


def new_material(name, colour, roughness, **sockets):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    fresh(mat, colour, roughness, **sockets)
    return mat


class Graph:
    """A few shorthands for building node trees."""

    def __init__(self, mat):
        self.tree = mat.node_tree

    def add(self, kind, inputs=(), **props):
        node = self.tree.nodes.new("ShaderNode" + kind)
        for key, value in props.items():
            setattr(node, key, value)
        for key, value in dict(inputs).items():
            if isinstance(value, bpy.types.NodeSocket):
                self.tree.links.new(value, node.inputs[key])
            else:
                node.inputs[key].default_value = value
        return node

    def link(self, a, b):
        self.tree.links.new(a, b)

    def world(self, metres, grain=None, offset=(0, 0, 0)):
        """World-space position for noise, or a flat mapping for scans.

        grain='x' or 'y' turns board textures (which run up the image) along
        that horizontal axis. Without it, boards run up vertical surfaces.
        """
        position = self.add("NewGeometry").outputs["Position"]
        scale = self.add("VectorMath", {0: position, 1: (1/metres,)*3}, operation="MULTIPLY").outputs[0]
        vector = self.add("VectorMath", {0: scale, 1: offset}, operation="ADD").outputs[0]
        self.grain = grain
        return vector

    def flat(self, vector):
        """Choose the projection plane from the world normal, per face.

        Blender's own box projection uses object-space normals, which smear
        textures on the planner's rotated and stretched boxes.
        """
        normal = self.add("NewGeometry").outputs["True Normal"]
        size = self.add("SeparateXYZ", {0: self.add("VectorMath", {0: normal}, operation="ABSOLUTE").outputs[0]}).outputs
        x, y, z = self.add("SeparateXYZ", {0: vector}).outputs

        def pair(u, v):
            return self.add("CombineXYZ", {0: u, 1: v}).outputs[0]

        def choose(test, no, yes):
            return self.add("Mix", {0: test, 4: no, 5: yes}, data_type="VECTOR").outputs[1]

        planes = {None: (pair(x, y), pair(y, z), pair(x, z)),
                  "x": (pair(y, x), pair(y, z), pair(z, x)),
                  "y": (pair(x, y), pair(z, y), pair(x, z))}[self.grain]
        top, facing_x, facing_y = planes
        is_x = self.add("Math", {0: size[0], 1: size[1]}, operation="GREATER_THAN").outputs[0]
        is_top = self.add("Math", {0: size[2], 1: .7}, operation="GREATER_THAN").outputs[0]
        return choose(is_top, choose(is_x, facing_y, facing_x), top)

    def scan(self, name, kind, vector):
        path = ASSETS / "textures" / f"{name}_{kind}.jpg"
        image = bpy.data.images.load(str(path), check_existing=True)
        if kind != "diff":
            image.colorspace_settings.name = "Non-Color"
        return self.add("TexImage", {0: self.flat(vector)}, image=image).outputs[0]

    def noise(self, vector, scale, detail=3, roughness=.6, distortion=0):
        return self.add("TexNoise", {"Vector": vector, "Scale": scale, "Detail": detail,
                                     "Roughness": roughness, "Distortion": distortion}).outputs["Fac"]

    def remap(self, value, a, b, c, d):
        return self.add("MapRange", {0: value, 1: a, 2: b, 3: c, 4: d}).outputs[0]

    def mix(self, factor, a, b, blend="MIX"):
        node = self.add("Mix", data_type="RGBA", blend_type=blend)
        for socket, value in ((node.inputs[0], factor), (node.inputs[6], a), (node.inputs[7], b)):
            if isinstance(value, bpy.types.NodeSocket):
                self.link(value, socket)
            else:
                socket.default_value = value
        return node.outputs[2]

    def bump(self, height, distance, strength=1, normal=None):
        inputs = {"Height": height, "Distance": distance, "Strength": strength}
        if normal:
            inputs["Normal"] = normal
        return self.add("Bump", inputs).outputs[0]

    def bevel(self, radius):
        return self.add("Bevel", {"Radius": radius}, samples=4).outputs[0]


_means = {}


def mean_colour(name):
    if name not in _means:
        image = bpy.data.images.load(str(ASSETS / "textures" / f"{name}_diff.jpg")).copy()
        image.scale(16, 16)
        px = list(image.pixels)
        # Undo sRGB before averaging, since tints are applied in linear light.
        _means[name] = [sum(((v + .055)/1.055)**2.4 if v > .04 else v/12.92 for v in px[i::4])/256 for i in range(3)]
        bpy.data.images.remove(image)
    return _means[name]


def floor(mat):
    """Worn black floor paint over tan concrete, as in the office photos."""
    shader, g = fresh(mat, (.03, .025, .02), .4), Graph(mat)
    big, small = g.world(2.7), g.world(1.55, offset=(.37, .61, 0))
    paint = g.scan("concrete_floor_painted", "diff", big)
    bare = g.scan("worn_concrete_floor", "diff", small)
    # Mostly near-black brown, letting the tan show in walked-on patches.
    grey = g.add("HueSaturation", {"Saturation": .5, "Value": .62, "Color": paint}).outputs[0]
    paint = g.mix(1, grey, (.95, .88, .80, 1), "MULTIPLY")
    bare = g.add("HueSaturation", {"Saturation": .72, "Value": 1.15, "Color": bare}).outputs[0]
    position = g.world(1)
    patches = g.noise(position, 1.35, 10, .74, .25)
    wear = g.remap(patches, .53, .62, 0, .78)
    g.link(g.mix(wear, paint, bare), shader.inputs["Base Color"])
    rough = g.remap(g.scan("concrete_floor_painted", "rough", big), .2, .9, .24, .62)
    worn = g.add("MapRange", {0: wear, 1: 0, 2: .78, 3: rough, 4: .74}).outputs[0]
    g.link(worn, shader.inputs["Roughness"])
    chips = g.bump(wear, -.0009, .8)
    grain = g.add("RGBToBW", {0: paint}).outputs[0]
    g.link(g.bump(grain, .0016, .55, chips), shader.inputs["Normal"])


def plaster(mat, colour=(.80, .765, .70)):
    """Rolled matte wall paint: faint stipple, soft unevenness, no glow."""
    shader, g = fresh(mat, colour, .62, Specular_IOR_Level=.32), Graph(mat)
    p = g.world(1)
    tone = g.remap(g.noise(p, .8, 4), .3, .7, .945, 1.03)
    g.link(g.mix(1, (*colour, 1), g.add("CombineColor", {0: tone, 1: tone, 2: tone}).outputs[0], "MULTIPLY"),
           shader.inputs["Base Color"])
    waves = g.bump(g.noise(p, 2.3, 2), .004, .35)
    g.link(g.bump(g.noise(p, 340, 2, .5), .00035, .5, waves), shader.inputs["Normal"])
    g.link(g.remap(g.noise(p, 5, 4), .3, .7, .53, .7), shader.inputs["Roughness"])


def wood(mat, colour, scan="oak_veneer_01", grain="x", metres=1.05, strength=.95):
    shader, g = fresh(mat, colour, .45), Graph(mat)
    vector = g.world(metres, grain)
    board = g.scan(scan, "diff", vector)
    tint = [min(3.5, c/max(m, .01)) for c, m in zip(colour, mean_colour(scan))]
    g.link(g.mix(1, board, (*tint, 1), "MULTIPLY"), shader.inputs["Base Color"])
    g.link(g.remap(g.scan(scan, "rough", vector), .2, .8, .32, .6), shader.inputs["Roughness"])
    g.link(g.bump(g.add("RGBToBW", {0: board}).outputs[0], .0006, .35, g.bevel(.0018)), shader.inputs["Normal"])


def whitewash(mat):
    """White paint rubbed over planks, with the grain and a few knots showing."""
    shader, g = fresh(mat, (.8, .79, .76), .36), Graph(mat)
    vector = g.world(1.6, "x")
    grain = g.add("RGBToBW", {0: g.scan("white_oak_veneer", "diff", vector)}).outputs[0]
    worn = g.remap(g.noise(g.world(1), 5, 6, .7), .5, .78, 0, .35)
    paint = g.mix(g.remap(grain, .12, .42, .28, 0), (.80, .79, .765, 1), (.46, .41, .34, 1))
    g.link(g.mix(worn, paint, (.62, .58, .51, 1)), shader.inputs["Base Color"])
    g.link(g.bump(grain, .0004, .3, g.bevel(.002)), shader.inputs["Normal"])


def cathedral_oak(mat, leaf=.18):
    """Book-matched flat-cut oak: the same arched figure in every veneer leaf."""
    shader, g = fresh(mat, (.5, .3, .15), .42), Graph(mat)

    def math(op, *values):
        return g.add("Math", dict(enumerate(values)), operation=op).outputs[0]

    x, y, z = g.add("SeparateXYZ", {0: g.add("NewGeometry").outputs["Position"]}).outputs
    across = math("ADD", x, y)
    # 0 at the middle of a leaf, 1 at its edge, mirrored so the joints match.
    u = math("PINGPONG", math("DIVIDE", across, leaf/2), 1)
    figure = g.add("CombineXYZ", {0: math("MULTIPLY", u, .55), 1: math("MULTIPLY", z, 1.25)}).outputs[0]
    drift = g.noise(figure, 2.6, 2, .45)
    wobble = g.noise(g.add("CombineXYZ", {0: math("MULTIPLY", u, 5), 1: math("MULTIPLY", z, 6)}).outputs[0], 1, 3)
    rings = math("MULTIPLY", z, 5)
    rings = math("ADD", rings, math("MULTIPLY", math("POWER", u, 1.6), 9))
    rings = math("ADD", rings, math("MULTIPLY", drift, 6))
    rings = math("ADD", rings, math("MULTIPLY", wobble, .7))
    # Real sheets drift: each leaf is cut a little further into the log.
    leaf_number = math("FLOOR", math("DIVIDE", math("ADD", across, leaf/2), leaf))
    along = g.add("CombineXYZ", {0: math("MULTIPLY", across, 1.7), 1: math("MULTIPLY", z, .55)}).outputs[0]
    rings = math("ADD", rings, math("MULTIPLY", g.noise(along, 1, 3, .5), 3.4))
    rings = math("ADD", rings, math("MULTIPLY", leaf_number, .37))
    saw = math("FRACT", rings)
    line = g.add("ValToRGB", {0: saw})
    stops = line.color_ramp.elements
    stops[0].position, stops[0].color = 0, (.25, .118, .045, 1)
    stops[1].position, stops[1].color = 1, (.56, .345, .175, 1)
    middle = stops.new(.3)
    middle.color = (.60, .385, .205, 1)
    pores = g.add("CombineXYZ", {0: math("MULTIPLY", across, 900), 1: math("MULTIPLY", z, 26)}).outputs[0]
    fibre = g.noise(pores, 1, 2, .6)
    shade = g.remap(fibre, .3, .7, .84, 1.07)
    tint = g.add("CombineColor", {0: shade, 1: shade, 2: shade}).outputs[0]
    tone = g.add("TexWhiteNoise", {"W": leaf_number}, noise_dimensions="1D").outputs["Value"]
    tone = math("MULTIPLY", g.remap(tone, 0, 1, .90, 1.07), g.remap(g.noise(along, .8, 4), .3, .7, .92, 1.06))
    veneer = g.mix(1, line.outputs[0], g.add("CombineColor", {0: tone, 1: tone, 2: tone}).outputs[0], "MULTIPLY")
    g.link(g.mix(1, veneer, tint, "MULTIPLY"), shader.inputs["Base Color"])
    g.link(g.remap(saw, 0, 1, .5, .36), shader.inputs["Roughness"])
    g.link(g.bump(fibre, .0002, .35, g.bevel(.0015)), shader.inputs["Normal"])


def steel(mat, blued):
    """Heat-blued plate with brushed swirls, or a clean ground edge."""
    if not blued:
        plain(mat, (.66, .67, .68), .24, 1, .0008)
        return
    shader, g = fresh(mat, (.09, .11, .15), .3, Metallic=1), Graph(mat)
    p = g.world(1)
    swirl = g.noise(p, 11, 5, .6, 2.2)
    ramp = g.add("ValToRGB", {0: swirl})
    ends = ramp.color_ramp.elements
    ends[0].position, ends[0].color = .32, (.022, .03, .045, 1)
    ends[1].position, ends[1].color = .72, (.26, .29, .36, 1)
    warm = ends.new(.6)
    warm.color = (.12, .115, .13, 1)
    g.link(ramp.outputs[0], shader.inputs["Base Color"])
    g.link(g.remap(g.noise(p, 38, 5, .7, 1), .3, .7, .2, .48), shader.inputs["Roughness"])


def concrete(mat, colour):
    shader, g = fresh(mat, colour, .85), Graph(mat)
    p = g.world(1)
    tone = g.remap(g.noise(p, 9, 8, .7), .3, .7, .78, 1.1)
    g.link(g.mix(1, (*colour, 1), g.add("CombineColor", {0: tone, 1: tone, 2: tone}).outputs[0], "MULTIPLY"),
           shader.inputs["Base Color"])
    g.link(g.bump(g.noise(p, 190, 5, .8), .0012, .5), shader.inputs["Normal"])


def laminate(mat, colour, roughness=.42):
    shader, g = fresh(mat, colour, roughness), Graph(mat)
    p = g.world(1)
    smudges = g.remap(g.noise(p, 7, 5, .7), .35, .7, roughness - .09, roughness + .1)
    g.link(smudges, shader.inputs["Roughness"])
    g.link(g.bump(g.noise(p, 900, 1), .0001, .4, g.bevel(.0016)), shader.inputs["Normal"])


def plain(mat, colour, roughness=.5, metal=0, bevel=.0012, **sockets):
    shader, g = fresh(mat, colour, roughness, Metallic=metal, **sockets), Graph(mat)
    if metal < .5:
        g.link(g.remap(g.noise(g.world(1), 14, 4, .7), .3, .7, max(.03, roughness-.08), min(1, roughness+.09)),
               shader.inputs["Roughness"])
    if bevel:
        g.link(g.bevel(bevel), shader.inputs["Normal"])


def leather(mat, colour=(.017, .013, .011)):
    shader, g = fresh(mat, colour, .4, Coat_Weight=.06), Graph(mat)
    p = g.world(.55)
    hide = g.add("RGBToBW", {0: g.scan("fabric_leather_02", "diff", p)}).outputs[0]
    worn = g.remap(hide, .1, .5, .55, 2.1)
    g.link(g.mix(1, (*colour, 1), g.add("CombineColor", {0: worn, 1: worn, 2: worn}).outputs[0], "MULTIPLY"),
           shader.inputs["Base Color"])
    g.link(g.remap(g.scan("fabric_leather_02", "rough", p), .2, .8, .27, .52), shader.inputs["Roughness"])
    pores = g.add("TexVoronoi", {"Vector": g.world(1), "Scale": 520}).outputs["Distance"]
    g.link(g.bump(pores, .0003, .3, g.bump(hide, .002, .5)), shader.inputs["Normal"])


def cloth(mat, colour, pitch=900, sheen=.25):
    shader, g = fresh(mat, colour, .92, Sheen_Weight=sheen, Specular_IOR_Level=.2), Graph(mat)
    p = g.world(1)
    tone = g.remap(g.noise(p, 60, 4, .7), .3, .7, .72, 1.22)
    g.link(g.mix(1, (*colour, 1), g.add("CombineColor", {0: tone, 1: tone, 2: tone}).outputs[0], "MULTIPLY"),
           shader.inputs["Base Color"])
    g.link(g.bump(g.noise(p, pitch, 2), .0012, .6), shader.inputs["Normal"])


def pile(mat):
    """Keep the planner's rug artwork, with yarn relief and faded colour."""
    shader = principled(mat)
    g = Graph(mat)
    shader.inputs["Roughness"].default_value = .95
    shader.inputs["Specular IOR Level"].default_value = .12
    shader.inputs["Sheen Weight"].default_value = .22
    source = shader.inputs["Base Color"].links
    base = source[0].from_socket if source else tuple(shader.inputs["Base Color"].default_value)
    p = g.world(1)
    tone = g.remap(g.noise(p, 95, 5, .75), .28, .72, .42, 1.02)
    faded = g.mix(g.remap(g.noise(p, 2.1, 5), .4, .75, 0, .22), base, (.30, .20, .15, 1))
    g.link(g.mix(1, faded, g.add("CombineColor", {0: tone, 1: tone, 2: tone}).outputs[0], "MULTIPLY"),
           shader.inputs["Base Color"])
    g.link(g.bump(g.noise(p, 480, 3, .7), .004, .9), shader.inputs["Normal"])


def artwork(mat, roughness, relief=0, grime=0):
    """Keep a planner drawing's colours and derive its relief from them."""
    shader, g = principled(mat), Graph(mat)
    shader.inputs["Roughness"].default_value = roughness
    links = shader.inputs["Base Color"].links
    if not links:
        return
    source = links[0].from_socket
    if grime:
        dirt = g.remap(g.noise(g.world(1), 3.5, 7, .72), .35, .75, 1.02, 1 - grime)
        shade = g.add("CombineColor", {0: dirt, 1: dirt, 2: dirt}).outputs[0]
        g.link(g.mix(1, source, shade, "MULTIPLY"), shader.inputs["Base Color"])
    if relief:
        height = g.add("RGBToBW", {0: source}).outputs[0]
        rough = g.bump(g.noise(g.world(1), 160, 4, .7), .001, .35)
        g.link(g.bump(height, relief, .6, rough), shader.inputs["Normal"])


def vinyl(mat):
    """Printed film on glass: solid from the street, glowing softly inside."""
    shader, tree, g = principled(mat), mat.node_tree, Graph(mat)
    shader.inputs["Roughness"].default_value = .32
    out = next(n for n in tree.nodes if n.type == "OUTPUT_MATERIAL")
    colour, alpha = shader.inputs["Base Color"].links, shader.inputs["Alpha"].links
    if not colour:
        return
    through = g.add("BsdfTranslucent", {0: colour[0].from_socket})
    film = g.add("MixShader", {0: .3, 1: shader.outputs[0], 2: through.outputs[0]})
    if alpha:
        source = alpha[0].from_socket
        tree.links.remove(alpha[0])
        shader.inputs["Alpha"].default_value = 1
        film = g.add("MixShader", {0: source, 1: g.add("BsdfTransparent").outputs[0], 2: film.outputs[0]})
    g.link(film.outputs[0], out.inputs[0])


def sailcloth(mat):
    shader = fresh(mat, (.86, .84, .79), .8)
    g = Graph(mat)
    out = next(n for n in mat.node_tree.nodes if n.type == "OUTPUT_MATERIAL")
    g.link(g.add("MixShader", {0: .4, 1: shader.outputs[0],
                              2: g.add("BsdfTranslucent", {0: (.86, .84, .79, 1)}).outputs[0]}).outputs[0], out.inputs[0])


def leaf(mat, colour):
    shader = fresh(mat, colour, .42)
    shader.inputs["Subsurface Weight"].default_value = .18
    shader.inputs["Subsurface Radius"].default_value = (.004, .008, .002)


def paper(mat, power):
    """Washi lantern with a crumpled skin, brightest around the bulb."""
    shader = principled(mat)
    links = shader.inputs["Base Color"].links
    texture = links[0].from_node if links else None
    g = Graph(mat)
    p = g.world(1)
    skin = g.remap(g.noise(p, 26, 5, .65, .8), .3, .7, .72, 1.06)
    normal = g.add("NewGeometry").outputs["Normal"]
    down = g.remap(g.add("SeparateXYZ", {0: normal}).outputs[2], -1, 1, 1.12, .62)
    level = g.add("Math", {0: skin, 1: down}, operation="MULTIPLY").outputs[0]
    level = g.add("Math", {0: level, 1: power}, operation="MULTIPLY").outputs[0]
    warm = (1, .83, .62, 1)
    ribs = g.mix(.85, (1, 1, 1, 1), texture.outputs[0]) if texture else (1, 1, 1, 1)
    colour = g.mix(1, ribs, warm, "MULTIPLY")
    for link in list(shader.inputs["Emission Color"].links):
        mat.node_tree.links.remove(link)
    g.link(colour, shader.inputs["Emission Color"])
    for link in list(shader.inputs["Emission Strength"].links):
        mat.node_tree.links.remove(link)
    g.link(level, shader.inputs["Emission Strength"])
    g.link(g.bump(g.noise(p, 30, 5, .65, .8), .006, .7), shader.inputs["Normal"])


def glass(mat, tint=(.93, .97, .96)):
    """Thin architectural glass: reflects, but lets sun through unrefracted."""
    tree = mat.node_tree
    tree.nodes.clear()
    g = Graph(mat)
    out = g.add("OutputMaterial")
    clear = g.add("BsdfTransparent", {0: (*tint, 1)}).outputs[0]
    shine = g.add("BsdfGlossy", {"Roughness": .015}).outputs[0]
    # Schlick, using |N.V|. The Fresnel node goes black on the back of a pane.
    geometry = g.add("NewGeometry").outputs
    facing = g.add("VectorMath", {0: geometry["Normal"], 1: geometry["Incoming"]}, operation="DOT_PRODUCT").outputs["Value"]
    edge = g.add("Math", {0: 1, 1: g.add("Math", {0: facing}, operation="ABSOLUTE").outputs[0]}, operation="SUBTRACT").outputs[0]
    fresnel = g.add("Math", {0: g.add("Math", {0: edge, 1: 5}, operation="POWER").outputs[0], 1: .96, 2: .04},
                    operation="MULTIPLY_ADD").outputs[0]
    camera = g.add("LightPath").outputs["Is Shadow Ray"]
    amount = g.add("Math", {0: fresnel, 1: g.add("Math", {0: 1, 1: camera}, operation="SUBTRACT").outputs[0]},
                   operation="MULTIPLY").outputs[0]
    g.link(g.add("MixShader", {0: amount, 1: clear, 2: shine}).outputs[0], out.inputs[0])


def ground_scan(mat, name, metres, tint=(1, 1, 1)):
    shader, g = fresh(mat, (.3, .3, .3), .85), Graph(mat)
    p = g.world(metres)
    diff = g.scan(name, "diff", p)
    g.link(g.mix(1, diff, (*tint, 1), "MULTIPLY"), shader.inputs["Base Color"])
    g.link(g.scan(name, "rough", p), shader.inputs["Roughness"])
    g.link(g.bump(g.add("RGBToBW", {0: diff}).outputs[0], .006, .5), shader.inputs["Normal"])


def finishes(lanterns):
    oak, walnut = (.43, .255, .125), (.14, .078, .045)
    for mat in list(bpy.data.materials):
        shader = principled(mat)
        if shader is None or mat.name.startswith("FLINTAN"):
            continue
        name = re.sub(r"\.\d+$", "", mat.name)
        base = shader.inputs["Base Color"]
        colour = tuple(base.default_value)[:3]
        if base.links and base.links[0].from_node.type == "MIX":
            # Textured materials keep their colour in the importer's Mix node.
            tints = [i for i in base.links[0].from_node.inputs if i.type == "RGBA" and not i.links]
            colour = tuple(tints[0].default_value)[:3] if tints else colour
        rough = shader.inputs["Roughness"].default_value
        metal = shader.inputs["Metallic"].default_value
        textured = bool(base.links)
        glow = max(tuple(shader.inputs["Emission Color"].default_value)[:3]) * shader.inputs["Emission Strength"].default_value
        if shader.inputs["Emission Color"].links and name != "Rice paper":
            glow = min(glow, .3)
        if name == "Painted concrete":
            floor(mat)
        elif name == "Rice paper":
            paper(mat, lanterns)
        elif name == "Street glass":
            glass(mat)
        elif name == "Sidewalk":
            ground_scan(mat, "concrete_pavement", 1.6, (.95, 1, 1.06))
        elif name == "Street building":
            ground_scan(mat, "mixed_brick_wall", 2.4)
        elif name == "Road":
            ground_scan(mat, "asphalt_02", 3)
        elif name in ("Window decals", "Door decals"):
            vinyl(mat)
        elif name == "White brick":
            artwork(mat, .5, .006, .16)
        elif name == "Door bronze":
            plain(mat, (.035, .025, .018), .36, .5, .0015)
        elif name == "Latch grey":
            plain(mat, (.42, .43, .45), .38, .8, .001)
        elif name == "Cabinet white":
            laminate(mat, (.80, .79, .76))
        elif name == "Boardroom whiteboard":
            laminate(mat, (.80, .80, .775), .26)
        elif name == "Gate white":
            plain(mat, (.82, .81, .78), .35, bevel=.001)
        elif name == "Entry tile":
            artwork(mat, .6, .003, .4)
        elif name == "Plush blue":
            cloth(mat, (.035, .055, .085), 500, .3)
        elif name == "Orange siding":
            artwork(mat, .6, .003, .25) if textured else plain(mat, (.50, .19, .07), .6)
        elif name == "Dark brick":
            artwork(mat, .7, .005, .2) if textured else plain(mat, (.05, .045, .045), .7)
        elif name == "Porch tile":
            artwork(mat, .55, .004, .4)
        elif name == "Shopfront frame":
            plain(mat, (.024, .016, .012), .34, bevel=.002)
        elif name == "Black steel":
            plain(mat, (.018, .019, .021), .42, .6, .001)
        elif name == "Soffit":
            plain(mat, (.62, .60, .55), .45, bevel=.002)
        elif name == "Awning":
            cloth(mat, (.20, .23, .27), 600, .1)
        elif name == "Whitewashed wood":
            whitewash(mat)
        elif name == "Kite paper":
            sailcloth(mat)
        elif name in ("Red VALBY RUTA", "Lounge rug", "Persian rug"):
            pile(mat)
        elif name == "Bamboo":
            wood(mat, (.23, .135, .07), "wood_table_worn", "y", .7)
        elif name == "Vertical oak":
            cathedral_oak(mat)
        elif name in ("Blued steel", "Bright steel"):
            steel(mat, name == "Blued steel")
        elif name == "Plywood edge":
            artwork(mat, .55, .001) if textured else wood(mat, (.56, .37, .19))
        elif name == "Concrete planter":
            concrete(mat, (.50, .51, .51))
        elif name in ("Oak", "Butcher block"):
            wood(mat, oak)
        elif name == "Bench timber":
            wood(mat, (.05, .035, .027), "wood_table_worn", "x", 1.1)
        elif name == "Water cooler PET":
            plain(mat, (.50, .68, .80), .1, bevel=0, Transmission_Weight=.85, IOR=1.2)
        elif name == "Felt grass":
            shader.inputs["Roughness"].default_value = 1
            g = Graph(mat)
            g.link(g.bump(g.noise(g.world(1), 260, 3, .8), .02, 1), shader.inputs["Normal"])
        elif name.startswith("Felt"):
            cloth(mat, colour, 700, .18)
        elif name == "Monitor glass":
            plain(mat, (.006, .007, .008), .2, bevel=0)
        elif name == "Powder-coated steel":
            plain(mat, (.78, .77, .74), .36, .0, .0015)
        elif mat.blend_method != "OPAQUE" and shader.inputs["Alpha"].default_value < .7:
            glass(mat, (.95, .98, .97))
        elif name == "Desk laminate":
            laminate(mat, (.70, .675, .60))
        elif name == "Upholstery":
            leather(mat)
        elif name == "Mustard upholstery":
            cloth(mat, (.55, .28, .045))
        elif name.lower().endswith("leather"):
            leather(mat)
        elif textured and glow > .01:
            plaster(mat)            # the planner's wall paint, with baked corner shading
        elif textured:
            continue
        elif glow > .5:
            shader.inputs["Emission Strength"].default_value = 6 if colour[0] > 2*colour[1] else 18
        else:
            hue, sat, value = colorsys.rgb_to_hsv(*colour)
            if .20 < hue < .48 and sat > .3:
                leaf(mat, colour)
            elif metal > .5:
                plain(mat, colour, min(rough, .3), 1, .0006)
            elif .03 < hue < .115 and .5 < sat and .02 < value < .85 and max(colour) - min(colour) > .05:
                dark = value < .3
                # The browser palette is saturated; real timber sits closer to grey.
                soft = tuple(.68*c + .32*value*k for c, k in zip(colour, (.75, .62, .48)))
                wood(mat, walnut if dark and value < .1 else soft,
                     "oak_veneer_01" if not dark else "white_oak_veneer")
            elif value > .55 and sat < .3:
                if value > .8 and sat < .16 or name == "":
                    plain(mat, (.76, .735, .685), .4, bevel=.0014)
                else:
                    plaster(mat)
            else:
                plain(mat, colour, .4 if value < .1 else .55)


# ---------------------------------------------------------------- furniture

def mesh_object(name, bm, mat, parent, smooth=True):
    mesh = bpy.data.meshes.new(name)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(mat)
    mesh.polygons.foreach_set("use_smooth", [smooth]*len(mesh.polygons))
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    return obj


def cushion(size, mat, parent, at, tilt=(0, 0, 0), radius=5, puff=2.5, crease=.5, seed=0, pinch=0):
    """An upholstered box: rounded, slightly overstuffed, with wrinkles."""
    half = Vector(size)/2
    radius = min(radius, min(half)*.98)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges, cuts=26, use_grid_fill=True)
    for v in bm.verts:
        n = v.co.copy()
        p = Vector(c*h for c, h in zip(n, half))
        core = Vector(max(-(h-radius), min(h-radius, c)) for c, h in zip(p, half))
        out = (p - core)
        out = out.normalized() if out.length > 1e-6 else Vector(n)
        q = core + out*radius
        falloff = [1 - min(1, abs(c))**2.6 for c in n]
        for axis in range(3):
            a, b = (axis+1) % 3, (axis+2) % 3
            if abs(n[axis]) > .999:
                q[axis] += n[axis]*puff*falloff[a]*falloff[b]
        if pinch:
            thin = min(range(3), key=lambda i: half[i])
            a, b = (thin+1) % 3, (thin+2) % 3
            edge = max(abs(n[a]), abs(n[b]))
            q[thin] *= 1 - .82*edge**3.2
            q[a] *= 1 - pinch*(1 - n[b]**2)*abs(n[a])**3
            q[b] *= 1 - pinch*(1 - n[a]**2)*abs(n[b])**3
        s = Vector((q.x*.055, q.y*.09, q.z*.055)) + Vector((seed*7.3, seed*3.1, seed))
        fold = abs(noise.noise(s))*2 - .4 + .5*noise.noise(s*2.7)
        v.co = q + out*fold*crease
    obj = mesh_object("Cushion", bm, mat, parent)
    obj.location = at
    obj.rotation_euler = Euler([radians(a) for a in tilt])
    return obj


def cone(mat, parent, base, tip, r0, r1):
    a, b = Vector(base), Vector(tip)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, segments=24, radius1=r0, radius2=r1, depth=(b-a).length, cap_ends=True)
    bm.transform(Matrix.Translation((a+b)/2) @ (b-a).to_track_quat("Z", "Y").to_matrix().to_4x4())
    return mesh_object("Leg", bm, mat, parent)


def local_box(anchor):
    """Bounds of an anchor's children in the anchor's own centimetres."""
    inverse = anchor.matrix_world.inverted()
    points = [inverse @ child.matrix_world @ Vector(c)
              for child in anchor.children_recursive if child.type == "MESH" for c in child.bound_box]
    low = Vector(min(p[i] for p in points) for i in range(3))
    high = Vector(max(p[i] for p in points) for i in range(3))
    return low, high


def clear(anchor):
    bpy.data.batch_remove(ids=list(anchor.children_recursive))


def pick(scene, pattern):
    return [o for o in scene.objects if o.type == "EMPTY" and re.fullmatch(pattern, o.name)]


def sofas(scene):
    hide = new_material("Sofa hide", (.02, .015, .012), .4)
    leather(hide)
    legs = new_material("Sofa legs", (.4, .2, .08), .5)
    wood(legs, (.42, .21, .085), grain=None)
    mustard = new_material("Mustard cushion", (.5, .27, .04), .9)
    cloth(mustard, (.47, .245, .035), 520, .3)
    for anchor in pick(scene, r"(sofa|extra|Kitchen couch)[\w.-]*"):
        if not anchor.children:
            continue
        low, high = local_box(anchor)
        w, d = high.x-low.x, high.y-low.y
        clear(anchor)
        arm, seed = 13, hash_id(anchor.name)
        back = d/2
        cushion((w-6, d-9, 13), hide, anchor, (0, 1, 24.5), radius=3.5, puff=.3, crease=.12, seed=seed)
        for s in (-1, 1):
            cushion((arm, d-2, 38), hide, anchor, (s*(w-arm)/2, 0, 38), radius=4.5, puff=1.3, crease=.35, seed=seed+s)
            for y in (-1, 1):
                cone(legs, anchor, (s*(w/2-14), y*(d/2-13), 19), (s*(w/2-10), y*(d/2-9), 0), 2.6, 1.4)
        cushion((w-2*arm+2, 13, 50), hide, anchor, (0, back-8, 47), radius=4.5, puff=.6, crease=.3, seed=seed+4)
        count = 3 if w > 198 else 2
        each = (w - 2*arm)/count
        for i in range(count):
            x = -w/2 + arm + (i+.5)*each
            cushion((each-.6, d-21, 15), hide, anchor, (x, -5.5, 37.5), radius=5, puff=2.7, crease=.85, seed=seed+10+i)
            cushion((each-1.2, 16, 40), hide, anchor, (x, back-21, 61), (-13, 0, 0), 6, 3.2, 1.05, seed+20+i)
        cushion((43, 12, 43), mustard, anchor, (-w/2+37, back-36, 60), (-24, 9, 14), 5, 3, .7, seed+31, .09)
        if w > 150:
            cushion((40, 12, 40), mustard, anchor, (w/2-35, back-35, 58), (-29, -17, -21), 5, 3, .7, seed+32, .09)


def sweep(name, points, radius, mat, parent, taper=None):
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions, curve.bevel_depth, curve.bevel_resolution = "3D", radius, 4
    line = curve.splines.new("NURBS")
    line.points.add(len(points)-1)
    for i, (point, target) in enumerate(zip(points, line.points)):
        target.co = (*point, 1)
        target.radius = taper[i] if taper else 1
    line.use_endpoint_u, line.order_u, line.resolution_u = True, 4, 8
    curve.materials.append(mat)
    obj = bpy.data.objects.new(name, curve)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    return obj


def plywood_shell():
    """One bent sheet: waterfall seat, narrow waist and a flared back."""
    # Side profile (y, z) with half-width, from the front lip to the top.
    spine = [(-22.5, 43.6, 15), (-20.5, 45, 18.6), (-14, 45.6, 20.4), (-4, 44.7, 20.6), (6, 43.6, 18.6),
             (13, 43.6, 14.8), (17.6, 46, 12.4), (19.6, 51, 12.4), (20.9, 58, 14.8), (22.6, 66, 18.6),
             (24.8, 73.5, 20.4), (26.4, 78, 20), (27.2, 80, 17.4)]

    def at(t):
        # Catmull-Rom through the profile.
        f = t*(len(spine)-1)
        i = min(int(f), len(spine)-2)
        u = f - i
        a, b, c, d = (spine[max(0, min(len(spine)-1, i+k))] for k in (-1, 0, 1, 2))
        return [.5*(2*q + (r-p)*u + (2*p-5*q+4*r-s)*u*u + (3*q-p-3*r+s)*u**3) for p, q, r, s in zip(a, b, c, d)]

    bm = bmesh.new()
    rows, columns, grid = 90, 30, []
    for i in range(rows+1):
        y, z, half = at(i/rows)
        lean = max(0, min(1, (z-46)/14))        # 0 on the seat, 1 on the back
        row = []
        for j in range(columns+1):
            u = 2*j/columns - 1
            x = half*u
            # Seat edges lift slightly; the back wraps around the sitter.
            row.append(bm.verts.new((x, y - .0095*x*x*lean, z + .0042*x*x*(1-lean))))
        grid.append(row)
    for a, b in zip(grid, grid[1:]):
        for j in range(columns):
            bm.faces.new((a[j], a[j+1], b[j+1], b[j]))
    return bm


def meeting_chairs(scene):
    anchors = [a for a in pick(scene, r"MeetingChair-\d+") if a.children]
    if not anchors:
        return
    ply = new_material("Bent plywood", (.17, .062, .024), .36)
    wood(ply, (.155, .06, .026), "oak_veneer_01", None, .9)
    # Follow the sheet, not the room, so angled chairs keep their grain.
    chrome = new_material("Chair chrome", (.72, .72, .73), .12, Metallic=1)
    rubber = new_material("Chair feet", (.02, .02, .02), .7)
    shell = mesh_object("Plywood shell", plywood_shell(), ply, None)
    mesh = shell.data
    bpy.data.objects.remove(shell)
    for anchor in anchors:
        clear(anchor)
        obj = bpy.data.objects.new("Plywood shell", mesh)
        scene.collection.objects.link(obj)
        obj.parent = anchor
        solid = obj.modifiers.new("Thickness", "SOLIDIFY")
        solid.thickness, solid.offset = 1.0, 0
        edge = obj.modifiers.new("Edge", "BEVEL")
        edge.width, edge.segments, edge.limit_method = .3, 3, "ANGLE"
        for sx in (-1, 1):
            for sy in (-1, 1):
                foot = (sx*21.5, sy*20 + 1, .6)
                sweep("Leg", [(sx*2, sy*3, 42), (sx*8, sy*8, 42.2), (sx*14.5, sy*14, 42), (sx*16.4, sy*15.6, 38.5),
                              (sx*18, sy*17, 28), foot], .8, chrome, anchor)
                cone(rubber, anchor, (foot[0], foot[1], 1.8), (foot[0], foot[1], 0), 1.15, 1.2)
        cone(chrome, anchor, (0, 0, 43.4), (0, 0, 41.2), 7, 7)


def dog_bed(scene, draft=False):
    """Long plush pile over the planner's donut bed."""
    for anchor in pick(scene, r"Dog bed[\w.]*"):
        for source in [o for o in anchor.children_recursive if o.type == "MESH"]:
            # Hair needs real-world scale, so grow it on an unscaled copy.
            mesh = source.data.copy()
            mesh.transform(source.matrix_world)
            bm = bmesh.new()
            bm.from_mesh(mesh)
            bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.0005)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            for v in bm.verts:
                v.co += v.normal*.012*noise.noise(v.co*9)
            bm.to_mesh(mesh)
            bm.free()
            obj = bpy.data.objects.new("Plush bed", mesh)
            scene.collection.objects.link(obj)
            source.hide_render = True
            yarn = new_material("Plush pile", (.05, .075, .11), .7)
            shader = principled(yarn)
            shader.inputs["Sheen Weight"].default_value = .5
            g = Graph(yarn)
            info = g.add("HairInfo").outputs
            root = g.mix(info["Intercept"], (.018, .028, .045, 1), (.085, .125, .175, 1))
            g.link(root, shader.inputs["Base Color"])
            mesh.materials.clear()
            mesh.materials.append(yarn)
            system = obj.modifiers.new("Pile", "PARTICLE_SYSTEM").particle_system
            s = system.settings
            s.type, s.count, s.hair_step = "HAIR", 6000 if draft else 14000, 3
            s.use_advanced_hair = True
            s.normal_factor, s.factor_random, s.object_align_factor = .014, .006, (0, 0, -.004)
            s.child_type, s.rendered_child_count, s.child_percent = "INTERPOLATED", 14 if draft else 26, 1
            s.clump_factor, s.clump_shape, s.roughness_endpoint = .75, .2, .004
            s.root_radius, s.tip_radius, s.radius_scale = 1, .35, .0003
            s.render_step = s.display_step = 3


def yucca(scene):
    for anchor in pick(scene, r"Yucca leaves[\w.]*"):
        if not anchor.children:
            continue
        low, high = local_box(anchor)
        clear(anchor)
        rng = random.Random(4)
        bark = new_material("Yucca trunk", (.19, .12, .07), .85)
        greens = [new_material(f"Yucca {i}", c, .45) for i, c in
                  enumerate(((.075, .13, .035), (.12, .17, .05), (.16, .17, .06)))]
        for mat, c in zip(greens, ((.075, .13, .035), (.12, .17, .05), (.16, .17, .06))):
            leaf(mat, c)
        x, y = (low.x+high.x)/2, (low.y+high.y)/2
        base, top = low.z, high.z
        crown = base + (top-base)*.42
        cone(bark, anchor, (x, y, base-4), (x+2, y, crown+4), 3.2, 2.3)
        for i in range(74):
            a, rise = i*2.39996, rng.random()
            length = rng.uniform(38, 58)*min(1, (top-base)/95)
            lift = radians(82 - 105*rise)
            start = Vector((x+2, y, crown + 9*(1-rise)))
            bm = bmesh.new()
            previous = None
            for k in range(13):
                t = k/12
                pitch = lift - radians(58)*t*t*(1.1-.5*(1-rise))
                if k:
                    start = start + Vector((cos(a)*cos(pitch), sin(a)*cos(pitch), sin(pitch)))*length/12
                w = 1.25*min(1, .45+t*4)*(1-t**2.4) + .03
                side = Vector((-sin(a), cos(a), 0))*w
                fold = Vector((0, 0, w*.35))
                pair = [bm.verts.new(start - side + fold), bm.verts.new(start), bm.verts.new(start + side + fold)]
                if previous:
                    for j in range(2):
                        bm.faces.new((previous[j], previous[j+1], pair[j+1], pair[j]))
                previous = pair
            mesh_object("Yucca leaf", bm, rng.choice(greens), anchor)


def succulent(scene):
    """Donkey's tail: strands of fat blue-green leaves spilling over the pot."""
    for anchor in pick(scene, r"Trailing succulent[\w.]*"):
        if not anchor.children:
            continue
        low, high = local_box(anchor)
        clear(anchor)
        white = new_material("Ribbed pot", (.80, .79, .75), .38)
        soil = new_material("Potting soil", (.03, .02, .014), .95)
        flesh = [new_material(f"Sedum {i}", c, .5) for i, c in enumerate(((.13, .24, .20), (.18, .30, .23), (.23, .33, .20)))]
        for mat, c in zip(flesh, ((.13, .24, .20), (.18, .30, .23), (.23, .33, .20))):
            leaf(mat, c)
        for i in range(9):
            cone(white, anchor, (0, 0, i*1.6), (0, 0, i*1.6+1.62), 4.9+i*.2, 5.2+i*.2)
        cone(soil, anchor, (0, 0, 14.35), (0, 0, 14.6), 6, 6)
        beads = []
        for mat in flesh:
            bm = bmesh.new()
            bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1)
            for v in bm.verts:
                v.co = Vector((v.co.x*.42, v.co.y*.42, v.co.z*.95))
            bead = mesh_object("Sedum leaf", bm, mat, None)
            beads.append(bead.data)
            bpy.data.objects.remove(bead)
        rng = random.Random(11)
        for strand in range(26):
            # The wall is behind (+Y), so strands fall to the front and sides.
            a = -pi*rng.uniform(-.06, 1.06)
            drop = rng.choice((6, 10, 16, 24, 31, 38))*rng.uniform(.8, 1.1)
            out = Vector((cos(a), sin(a), 0))
            points = [out*2 + Vector((0, 0, 14.5)), out*5 + Vector((0, 0, 17)), out*7.6 + Vector((0, 0, 15)),
                      out*8.6 + Vector((0, 0, 15-drop*.4)), out*8.4 + Vector((rng.uniform(-2, 2), 0, 15-drop))]
            steps = max(8, int((drop+9)/.62))
            for i in range(steps):
                f = i/steps*(len(points)-1)
                k = min(int(f), len(points)-2)
                p = points[k].lerp(points[k+1], f-k)
                # Four staggered leaves around the stem, pointing down it.
                for j in range(3):
                    b = i*2.1 + j*tau/3
                    obj = bpy.data.objects.new("Sedum leaf", beads[(strand+i+j) % 3])
                    scene.collection.objects.link(obj)
                    obj.parent = anchor
                    obj.location = p + Vector((cos(b), sin(b), 0))*.62
                    obj.rotation_euler = (sin(b)*.85, -cos(b)*.85, 0)
                    obj.scale = (rng.uniform(.8, 1.1)*(1-.35*i/steps),)*3


def rock(scene):
    for anchor in pick(scene, r"Doorstop rock[\w.]*"):
        if not anchor.children:
            continue
        low, high = local_box(anchor)
        clear(anchor)
        stone = new_material("Rough stone", (.1, .1, .1), .9)
        concrete(stone, (.12, .12, .125))
        middle, half = (low+high)/2, (high-low)/2
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=6, radius=1)
        for v in bm.verts:
            n = v.co.copy()
            size = 1 + .22*noise.noise(n*1.3) + .07*noise.noise(n*4) + .03*noise.noise(n*13)
            v.co = Vector(max(-.86, c) if i == 2 else c for i, c in enumerate(n*size))
            v.co = middle + Vector(c*h for c, h in zip(v.co, half))
        mesh_object("Rock", bm, stone, anchor)


def hash_id(text):
    return sum(ord(c)*(i+3) for i, c in enumerate(text)) % 97


_library = {}


def model(name):
    """Import a CC0 model once. Returns its mesh objects, hidden from view."""
    if name in _library:
        return _library[name]
    folder, before = ASSETS / "models" / name, set(bpy.data.objects)
    if (folder / f"{name}.gltf").exists():
        bpy.ops.import_scene.gltf(filepath=str(folder / f"{name}.gltf"))
        found = [o for o in bpy.data.objects if o not in before]
    else:
        with bpy.data.libraries.load(str(folder / f"{name}.blend")) as (source, target):
            target.objects = source.objects
        found = [o for o in target.objects if o]
    parts = []
    bpy.context.view_layer.update()
    for obj in found:
        if obj.type != "MESH":
            continue
        # The glTF importer leaves the meshes under empties; keep plain data.
        parts.append((obj.name, obj.data, obj.matrix_world.copy()))
    for obj in found:
        bpy.data.objects.remove(obj)
    _library[name] = parts
    return parts


def place(name, parent, at=(0, 0, 0), turn=0, scale=1, only=None, recentre=(0, 0)):
    """Instance a metre-scale model under a centimetre-scale anchor."""
    root = bpy.data.objects.new("CC0 · " + name, None)
    bpy.context.scene.collection.objects.link(root)
    root.parent = parent
    root.location = at
    root.rotation_euler.z = radians(turn)
    root.scale = (100*scale,)*3
    for label, mesh, matrix in model(name):
        if only and not re.search(only, label):
            continue
        obj = bpy.data.objects.new(label, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.parent = root
        obj.matrix_local = Matrix.Translation((-recentre[0], -recentre[1], 0)) @ matrix
    return root


def greenery(scene):
    def is_plant(obj):
        kids = obj.children
        return obj.type == "EMPTY" and len(kids) == 16 and sum(
            c.type == "EMPTY" and len(c.children) == 2 for c in kids) == 14

    pots = 0
    for anchor in [o for o in scene.objects if is_plant(o)]:
        large = bool(anchor.parent and re.match(r"plant", anchor.parent.name))
        size = anchor.scale.x
        seed = hash_id(anchor.parent.name) + pots
        clear(anchor)
        anchor.scale = (1, 1, 1)
        pots += 1
        if large:
            place("pachira_aquatica_01", anchor, (0, 0, 26), seed*31, .92, only=r"_c$", recentre=(1.83, -.02))
            place("potted_plant_02", anchor, (0, 0, 0), 40, .86, only=r"pot|dirt")
        elif pots % 3 == 1:
            place("potted_plant_02", anchor, (0, 0, 0), seed*47, .30*size)
        elif pots % 3 == 2:
            place("potted_plant_01", anchor, (0, 0, 0), seed*23, .25*size)
        else:
            place("potted_plant_04", anchor, (0, 0, 0), seed*61, 1.02*size)
    return pots


def lounge(scene):
    """Black leather and oak armchairs, close to the sofa's own finish."""
    for anchor in pick(scene, r"seat[AB][\w.-]*"):
        if anchor.children:
            clear(anchor)
            place("modern_arm_chair_01", anchor, (0, 0, 0), 0, .92, recentre=(0, .06))


def books(scene):
    shelf = {}
    for obj in scene.objects:
        if obj.type != "EMPTY" or len(obj.children) != 2 or not obj.parent:
            continue
        sizes = sorted((c.dimensions*100 for c in obj.children), key=lambda s: -s.z)
        if all(c.type == "MESH" for c in obj.children) and 2.5 < sizes[0].x < 4.5 and 14 < sizes[0].z < 32:
            shelf.setdefault(obj.parent, []).append((obj, sizes[0].z))
    covers = [p for p in model("decorative_book_set_01") if "cover" in p[0] or "book" in p[0]] if shelf else []
    rng = random.Random(8)
    for items in shelf.values():
        for anchor, height in items:
            label, mesh, _ = rng.choice(covers)
            clear(anchor)
            box = [Vector(c) for c in mesh.vertices[0:0]] or [v.co for v in mesh.vertices]
            low = Vector(min(p[i] for p in box) for i in range(3))
            high = Vector(max(p[i] for p in box) for i in range(3))
            size = high - low
            obj = bpy.data.objects.new("Book", mesh)
            scene.collection.objects.link(obj)
            obj.parent = anchor
            tall = height*rng.uniform(.9, 1)/size.z
            deep = min(tall, 17/size.y)
            thick = 3.7/max(size.x, .001)
            obj.scale = (min(thick, 230), deep, tall)
            middle = (low + high)/2
            obj.location = (-middle.x*obj.scale.x, -middle.y*deep - 1 + rng.uniform(-1.2, .8), -low.z*tall)
            obj.rotation_euler.y = radians(rng.choice((0, 0, 0, 0, 1.5, -2)))


# ---------------------------------------------------------------- light

def outside(scene, hdri, strength, turn):
    """A real street photographed as an HDRI surrounds the building."""
    world = bpy.data.worlds.new("Street")
    scene.world = world
    world.use_nodes = True
    tree = world.node_tree
    tree.nodes.clear()
    coords = tree.nodes.new("ShaderNodeTexCoord")
    mapping = tree.nodes.new("ShaderNodeMapping")
    mapping.inputs["Rotation"].default_value[2] = radians(turn)
    image = tree.nodes.new("ShaderNodeTexEnvironment")
    image.image = bpy.data.images.load(str(ASSETS / "hdri" / f"{hdri}.hdr"))
    background = tree.nodes.new("ShaderNodeBackground")
    background.inputs[1].default_value = strength
    out = tree.nodes.new("ShaderNodeOutputWorld")
    for a, b in ((coords.outputs["Generated"], mapping.inputs[0]), (mapping.outputs[0], image.inputs[0]),
                 (image.outputs[0], background.inputs[0]), (background.outputs[0], out.inputs[0])):
        tree.links.new(a, b)
    panes = [(o.matrix_world @ Vector(c)).x for o in scene.objects if o.type == "MESH"
             and o.data.materials and o.data.materials[0].name.startswith("Street glass") for c in o.bound_box]
    facade = max(panes, default=8.9)
    # street.py builds the far side in detail.
    for root in pick(scene, r"Street across[\w.]*"):
        for obj in root.children_recursive:
            obj.hide_render = True
    # The planner's stand-ins for the street are only for the browser.
    for root in pick(scene, r"Outside[\w.]*"):
        for obj in list(root.children_recursive):
            if obj.type != "MESH" or obj.hide_render:
                continue
            # Keep the pavement, and our own building around the shopfront.
            names = {s.material.name.split(".")[0] for s in obj.material_slots if s.material}
            corners = [(obj.matrix_world @ Vector(c)).x for c in obj.bound_box]
            shell = max(corners) - min(corners) < .16 and min(corners) < facade + .15
            ours = names & {"Awning", "Soffit", "Porch tile", "White brick", "Shopfront frame", "Door decals",
                            "Window decals", "Street glass", "Black steel",
                            "Orange siding", "Dark brick", "Shop glass", "Venetian blind",
                            "Shop white", "Neighbour blue", "Door number"}
            keep = "Sidewalk" in names or shell or bool(ours)
            obj.hide_render = not keep
    return facade


def sunlight(scene, energy, azimuth, elevation, colour):
    """azimuth 0 shines straight in through the street windows (-X)."""
    data = bpy.data.lights.new("Sun through the street windows", "SUN")
    data.energy, data.color, data.angle = energy, colour, radians(.7)
    sun = bpy.data.objects.new(data.name, data)
    a, e = radians(azimuth), radians(elevation)
    sun.rotation_euler = Vector((-cos(a)*cos(e), sin(a)*cos(e), -sin(e))).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(sun)


def kelvin(warmth):
    return {2700: (1, .77, .53), 3000: (1, .82, .62), 4000: (1, .90, .78)}[warmth]


def lamps(scene, watts):
    for obj in list(scene.objects):
        if obj.type != "LIGHT" or obj.data.type != "POINT":
            continue
        light, name = obj.data, obj.name
        if name.startswith(("Front daylight", "Window light", "Street")):
            bpy.data.objects.remove(obj)       # real daylight replaces these
            continue
        light.use_shadow = True
        if name.startswith("Hall spots"):
            light.energy, light.color, light.shadow_soft_size = watts*.75, kelvin(3000), .035
        elif name.startswith("Kitchen"):
            light.energy, light.color, light.shadow_soft_size = watts*1.1, kelvin(4000), .3
        elif name.startswith("Meeting"):
            light.energy, light.color, light.shadow_soft_size = watts*.8, kelvin(2700), .05
        elif name.startswith("Reading"):
            light.energy, light.color, light.shadow_soft_size = watts*.45, kelvin(2700), .09
        else:
            light.energy, light.color, light.shadow_soft_size = watts, kelvin(2700), .17


MOODS = {
    # hdri, sky, HDRI turn, sun energy/azimuth/elevation, lamp watts, lantern glow, white balance
    "day": dict(hdri="urban_street_01", sky=2.4, turn=95, sun=(9, 28, 27), tint=(1, .88, .72), backdrop=((.92, .96, 1), 2.6),
                watts=5, paper=1.2),
    "golden": dict(hdri="urban_street_01", sky=.8, turn=95, sun=(8, 14, 13), tint=(1, .60, .30), backdrop=((1, .84, .66), 1.5),
                   watts=6, paper=1.3),
    "evening": dict(hdri="modern_evening_street", sky=.10, turn=0, sun=None, tint=None, backdrop=((.20, .28, .48), .35),
                    watts=15, paper=1.5),
}


def light_room(scene, mood):
    m = MOODS[mood]
    facade = outside(scene, m["hdri"], m["sky"], m["turn"])
    import street
    street.build(scene, facade, m["backdrop"])
    if m["sun"]:
        sunlight(scene, *m["sun"], m["tint"])
    lamps(scene, m["watts"])
    return m["paper"]
