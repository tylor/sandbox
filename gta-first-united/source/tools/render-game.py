"""Render one picture framed at ?debug=fly with Blender Cycles. The render server (sandbox/render-server) runs this.

blender -b --factory-startup --python render-game.py -- shot.json

The game (src/shoot.js) sends its scene with each material named for what it is: PLAIN, PLAINF (seen only from the front), WET (ground the rain shines
up), LEAF (tree crowns and bushes), GLASS, LINER, WATER, UNLIT and UNLITFOG (painted scenery that makes its own light), and SKY (the painted sky).
An empty called GAME carries the weather, the sun, the fog and the lamps.
"""
import json
import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector

shot = json.load(open(sys.argv[sys.argv.index("--") + 1]))
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=shot["glb"])
scene = bpy.context.scene
info = json.loads(next(o for o in scene.objects if o.name.startswith("GAME"))["info"])
rain, dusk, inside = info["rain"], info["dusk"], info["inside"]


def smooth(a, b, v):
    v = max(0, min(1, (v - a)/(b - a)))
    return v*v*(3 - 2*v)


grey = smooth(.12, .75, rain)          # how overcast, as in the game
wet = smooth(.02, .5, rain)            # how wet the ground is
falling = smooth(.42, 1, rain)         # how hard it's coming down
dark = max(dusk, grey*.75)             # how much the lamps matter
UP = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))   # game Y up to Blender Z up
TURN = UP.to_3x3()
m = shot["camera"]["m"]
pose = UP @ Matrix([[m[r + 4*i] for i in range(4)] for r in range(4)])
eye = pose.translation

# --- Cycles
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
for kind in ("METAL", "OPTIX", "CUDA", "HIP"):
    try:
        prefs.compute_device_type = kind
    except TypeError:
        continue
    prefs.get_devices()
    if any(d.type == kind for d in prefs.devices):
        for d in prefs.devices:
            d.use = d.type == kind
        scene.cycles.device = "GPU"
        break
c = scene.cycles
# Outdoors settles quickly. Rooms lit by lamps need longer, or the shadows come out smudged.
c.samples, c.use_adaptive_sampling, c.adaptive_threshold = shot["samples"], True, .03 if shot["samples"] > 300 else .04 if inside else .1
c.adaptive_min_samples = 64 if inside else 16
c.use_denoising, c.denoiser = True, "OPENIMAGEDENOISE"
c.max_bounces, c.diffuse_bounces, c.transparent_max_bounces, c.sample_clamp_indirect = 6, 3, 16, 6
c.caustics_reflective = c.caustics_refractive = False
r = scene.render
r.resolution_x, r.resolution_y, r.resolution_percentage = shot["width"], shot["height"], 100
r.image_settings.file_format, r.image_settings.color_mode = "PNG", "RGB"
scene.view_settings.view_transform = "AgX"
scene.view_settings.look = "AgX - Medium High Contrast"


# --- Materials
def new(tree, kind, **inputs):
    node = tree.nodes.new("ShaderNode" + kind)
    for key, value in inputs.items():
        node.inputs[key.replace("_", " ")].default_value = value
    return node


FOG = info["fog"]


def fogged(tree, shader):
    """Fade to the fog's colour with distance, only as seen by the camera, the way the game does."""
    if inside:
        return shader
    far, seen, both, mix = (tree.nodes.new("ShaderNode" + k) for k in ("CameraData", "LightPath", "Math", "MixShader"))
    span = new(tree, "MapRange")
    span.inputs["From Min"].default_value, span.inputs["From Max"].default_value = FOG["near"], FOG["far"]
    haze = new(tree, "Emission", Color=(*FOG["c"], 1), Strength=1)
    both.operation = "MULTIPLY"
    link = tree.links.new
    link(far.outputs["View Distance"], span.inputs["Value"])
    link(span.outputs[0], both.inputs[0])
    link(seen.outputs["Is Camera Ray"], both.inputs[1])
    link(both.outputs[0], mix.inputs[0])
    link(shader, mix.inputs[1])
    link(haze.outputs[0], mix.inputs[2])
    return mix.outputs[0]


sky_image = None
for material in list(bpy.data.materials):
    kind = material.name.split(".")[0]
    if not material.use_nodes:
        continue
    tree = material.node_tree
    link = tree.links.new
    shader = next((k for k in tree.nodes if k.type == "BSDF_PRINCIPLED"), None)
    out = next((k for k in tree.nodes if k.type == "OUTPUT_MATERIAL"), None)
    if not shader or not out:
        continue
    if kind == "SKY":
        sky_image = next(k.image for k in tree.nodes if k.type == "TEX_IMAGE")
        continue
    base, rough = shader.inputs["Base Color"], shader.inputs["Roughness"]
    colour = base.links[0].from_socket if base.links else None
    if kind == "LINER":
        for l in list(base.links):
            tree.links.remove(l)
        base.default_value = (.9, .88, .85, 1)
    elif kind in ("UNLIT", "UNLITFOG"):
        glow = new(tree, "Emission", Color=base.default_value, Strength=6 if "lamps" in material.name else 1)
        if colour:
            link(colour, glow.inputs[0])
        link(fogged(tree, glow.outputs[0]) if kind == "UNLITFOG" else glow.outputs[0], out.inputs[0])
        continue
    elif kind == "GLASS":
        # A pane: mostly clear, with a reflection that grows towards the edges.
        clear, shine, edge, mix = new(tree, "BsdfTransparent", Color=(.9, .95, .95, 1)), new(tree, "BsdfGlossy", Roughness=.02), new(tree, "Fresnel", IOR=1.5), tree.nodes.new("ShaderNodeMixShader")
        link(edge.outputs[0], mix.inputs[0])
        link(clear.outputs[0], mix.inputs[1])
        link(shine.outputs[0], mix.inputs[2])
        link(mix.outputs[0], out.inputs[0])
        continue
    elif kind == "WATER":
        base.default_value, rough.default_value = (.02, .035, .05, 1), .12
        shader.inputs["Specular IOR Level"].default_value = .8
        where, waves, bump = new(tree, "TexCoord"), new(tree, "TexNoise", Scale=.09, Detail=6), new(tree, "Bump", Strength=.35, Distance=1.5)
        link(where.outputs["Object"], waves.inputs["Vector"])
        link(waves.outputs[0], bump.inputs["Height"])
        link(bump.outputs[0], shader.inputs["Normal"])
        continue
    elif kind == "WET" and wet > .05:
        # Rain sits in the low spots: puddles come and go, with rings on them while it falls.
        where, low, ramp, grit = new(tree, "NewGeometry"), new(tree, "TexNoise", Scale=.32, Detail=5, Roughness=.55), new(tree, "MapRange"), new(tree, "TexNoise", Scale=26, Detail=4)
        ramp.interpolation_type = "SMOOTHSTEP"
        for key, value in (("From Min", .47), ("From Max", .6), ("To Min", min(.5, rough.default_value)), ("To Max", .035)):
            ramp.inputs[key].default_value = value
        link(where.outputs["Position"], low.inputs["Vector"])
        link(where.outputs["Position"], grit.inputs["Vector"])
        link(low.outputs[0], ramp.inputs["Value"])
        for l in list(rough.links):
            tree.links.remove(l)
        link(ramp.outputs[0], rough)
        bump, flat = new(tree, "Bump", Distance=.006), new(tree, "MapRange")
        for key, value in (("From Min", .47), ("From Max", .6), ("To Min", .5), ("To Max", .03 + .05*falling)):
            flat.inputs[key].default_value = value
        link(low.outputs[0], flat.inputs["Value"])
        link(flat.outputs[0], bump.inputs["Strength"])
        link(grit.outputs[0], bump.inputs["Height"])
        link(bump.outputs[0], shader.inputs["Normal"])
        shader.inputs["Coat Weight"].default_value, shader.inputs["Coat Roughness"].default_value = .35*wet, .12
    elif kind in ("PLAIN", "PLAINF"):
        image = next((k for k in tree.nodes if k.type == "TEX_IMAGE" and k.image), None)
        if image and min(image.image.size) >= 128 and rough.default_value > .7:
            bump = new(tree, "Bump", Strength=.18, Distance=.01)
            link(image.outputs[0], bump.inputs["Height"])
            link(bump.outputs[0], shader.inputs["Normal"])
        glow = shader.inputs["Emission Strength"]
        if glow.default_value > 1:
            glow.default_value *= 1.5 + 2*dark
    finished = fogged(tree, shader.outputs[0])
    if kind == "PLAINF" and inside:
        # The game never draws the back of these, and in places the underside of one floor sits just above the next.
        # So undersides vanish from above, and lamplight goes through them. The tops still keep the sun out.
        face, split, way, true_up, under, light, hidden, vanish, gone, choose = (tree.nodes.new("ShaderNode" + k) for k in ("NewGeometry", "SeparateXYZ", "Math", "Math", "Math", "LightPath", "Math", "Math", "BsdfTransparent", "MixShader"))
        way.operation, true_up.operation, under.operation, hidden.operation, vanish.operation = "MULTIPLY_ADD", "MULTIPLY", "LESS_THAN", "MAXIMUM", "MULTIPLY"
        way.inputs[1].default_value, way.inputs[2].default_value, under.inputs[1].default_value = -2, 1, -.7
        link(face.outputs["True Normal"], split.inputs[0])
        link(face.outputs["Backfacing"], way.inputs[0])       # Blender turns the normal to face the ray: turn it back
        link(split.outputs["Z"], true_up.inputs[0])
        link(way.outputs[0], true_up.inputs[1])
        link(true_up.outputs[0], under.inputs[0])
        link(face.outputs["Backfacing"], hidden.inputs[0])
        link(light.outputs["Is Shadow Ray"], hidden.inputs[1])
        link(under.outputs[0], vanish.inputs[0])
        link(hidden.outputs[0], vanish.inputs[1])
        link(vanish.outputs[0], choose.inputs[0])
        link(finished, choose.inputs[1])
        link(gone.outputs[0], choose.inputs[2])
        finished = choose.outputs[0]
    link(finished, out.inputs[0])



# --- Trees. The game's crowns are plain lumps, so here leaves grow all over them, in the same shape and colours.
def leaf_material(source, name):
    """Thin leaves that glow a little with the light behind them. Each takes the crown's colour where it grew."""
    old = next(k for k in source.node_tree.nodes if k.type == "BSDF_PRINCIPLED").inputs["Base Color"]
    made = bpy.data.materials.new("leaves")
    made.use_nodes = True
    t = made.node_tree
    link = t.links.new
    shader, out = (next(k for k in t.nodes if k.type == q) for q in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL"))
    vary, chance, spread, turn, through, mix = new(t, "HueSaturation", Saturation=1.12), new(t, "ObjectInfo"), new(t, "MapRange"), new(t, "MapRange"), new(t, "BsdfTranslucent"), new(t, "MixShader", Fac=.38)
    if name:
        tint = t.nodes.new("ShaderNodeAttribute")
        tint.attribute_type, tint.attribute_name = "INSTANCER", name
        link(tint.outputs["Color"], vary.inputs["Color"])
    else:
        vary.inputs["Color"].default_value = old.default_value
    for node, low, high, socket in ((spread, 1.15, 2.5, "Value"), (turn, .475, .515, "Hue")):
        node.inputs["To Min"].default_value, node.inputs["To Max"].default_value = low, high
        link(chance.outputs["Random"], node.inputs["Value"])
        link(node.outputs[0], vary.inputs[socket])
    link(vary.outputs[0], shader.inputs["Base Color"])
    link(vary.outputs[0], through.inputs[0])
    shader.inputs["Roughness"].default_value = .5 - .22*wet
    link(shader.outputs[0], mix.inputs[1])
    link(through.outputs[0], mix.inputs[2])
    link(fogged(t, mix.outputs[0]), out.inputs[0])
    return made


def sprig(material, seed):
    """A handful of folded leaves round a point, about 20 cm across."""
    rnd, points, faces = random.Random(seed), [], []
    for _ in range(7):
        turn = Matrix.Rotation(rnd.uniform(0, 6.28), 3, "Z") @ Matrix.Rotation(rnd.uniform(-1.1, 1.1), 3, "X") @ Matrix.Rotation(rnd.uniform(-.7, .9), 3, "Y")
        at, long, wide = Vector((rnd.uniform(-.06, .06), rnd.uniform(-.06, .06), rnd.uniform(-.05, .05))), rnd.uniform(.1, .15), rnd.uniform(.028, .042)
        n = len(points)
        points += [at + turn @ Vector(q) for q in ((0, 0, 0), (long*.45, wide, .014), (long, 0, -.012), (long*.45, -wide, .014))]
        faces += [(n, n + 1, n + 2), (n, n + 2, n + 3)]
    mesh = bpy.data.meshes.new("sprig")
    mesh.from_pydata(points, [], faces)
    mesh.materials.append(material)
    o = bpy.data.objects.new("sprig", mesh)
    scene.collection.objects.link(o)
    o.location, o.hide_render = (0, 0, -500), True
    return o


def grow(leaf, small):
    """Leaves over a surface: small and thick close to the camera, bigger and sparser far off, where nobody can tell."""
    g = bpy.data.node_groups.new("grow", "GeometryNodeTree")
    g.interface.new_socket("Geometry", in_out="INPUT", socket_type="NodeSocketGeometry")
    g.interface.new_socket("Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    add, link = g.nodes.new, g.links.new
    here, there = add("NodeGroupInput"), add("NodeGroupOutput")
    where, far, size, square, count = add("GeometryNodeInputPosition"), add("ShaderNodeVectorMath"), add("ShaderNodeMapRange"), add("ShaderNodeMath"), add("ShaderNodeMath")
    world = add("GeometryNodeSelfObject"), add("GeometryNodeObjectInfo"), add("ShaderNodeVectorMath")
    link(world[0].outputs[0], world[1].inputs[0])
    world[2].operation = "ADD"
    link(where.outputs[0], world[2].inputs[0])
    link(world[1].outputs["Location"], world[2].inputs[1])
    far.operation = "DISTANCE"
    far.inputs[1].default_value = eye
    link(world[2].outputs[0], far.inputs[0])
    for key, value in (("From Min", 6), ("From Max", 110), ("To Min", 1), ("To Max", 5.5)):
        size.inputs[key].default_value = value
    link(far.outputs["Value"], size.inputs["Value"])
    square.operation, count.operation = "POWER", "DIVIDE"
    square.inputs[1].default_value = 2
    link(size.outputs[0], square.inputs[0])
    count.inputs[0].default_value = 560 if small else 230
    link(square.outputs[0], count.inputs[1])
    scatter, spin, jump, by, shift, place, tall, join = add("GeometryNodeDistributePointsOnFaces"), add("FunctionNodeRandomValue"), add("FunctionNodeRandomValue"), add("ShaderNodeVectorMath"), add("GeometryNodeSetPosition"), add("GeometryNodeInstanceOnPoints"), add("ShaderNodeMath"), add("GeometryNodeJoinGeometry")
    link(here.outputs[0], scatter.inputs["Mesh"])
    link(count.outputs[0], scatter.inputs["Density"])
    jump.data_type, by.operation = "FLOAT", "SCALE"
    low, high = [s for s in jump.inputs if s.name in ("Min", "Max") and s.type == "VALUE"][:2]
    low.default_value, high.default_value = -.12, 1
    # How far the leaves reach out drifts from place to place, so a crown has boughs and gaps instead of a clipped edge.
    bough, reach, out = add("ShaderNodeTexNoise"), add("ShaderNodeMapRange"), add("ShaderNodeMath")
    bough.inputs["Scale"].default_value, bough.inputs["Detail"].default_value = (5, 2) if small else (1.15, 3)
    for key, value in (("From Min", .36), ("From Max", .68), ("To Min", .02 if small else .08), ("To Max", .13 if small else 1.15)):
        reach.inputs[key].default_value = value
    out.operation = "MULTIPLY"
    link(world[2].outputs[0], bough.inputs["Vector"])
    link(bough.outputs[0], reach.inputs["Value"])
    if small:
        link(reach.outputs[0], out.inputs[0])
    else:
        # Hedges are kept trim. Only the crowns overhead run wild.
        high_up, height, trim = add("ShaderNodeSeparateXYZ"), add("ShaderNodeMapRange"), add("ShaderNodeMath")
        trim.operation = "MULTIPLY"
        for key, value in (("From Min", 2.4), ("From Max", 4.5), ("To Min", .12), ("To Max", 1)):
            height.inputs[key].default_value = value
        link(world[2].outputs[0], high_up.inputs[0])
        link(high_up.outputs["Z"], height.inputs["Value"])
        link(height.outputs[0], trim.inputs[0])
        link(reach.outputs[0], trim.inputs[1])
        link(trim.outputs[0], out.inputs[0])
    link(next(s for s in jump.outputs if s.type == "VALUE"), out.inputs[1])
    link(scatter.outputs["Normal"], by.inputs[0])
    link(out.outputs[0], by.inputs["Scale"])
    link(scatter.outputs["Points"], shift.inputs[0])
    link(by.outputs[0], shift.inputs["Offset"])
    spin.data_type = "FLOAT_VECTOR"
    next(s for s in spin.inputs if s.name == "Max" and s.type == "VECTOR").default_value = (6.283, 6.283, 6.283)
    what = add("GeometryNodeObjectInfo")
    what.inputs[0].default_value = leaf
    what.inputs["As Instance"].default_value = True
    link(shift.outputs[0], place.inputs["Points"])
    link(what.outputs["Geometry"], place.inputs["Instance"])
    link(next(s for s in spin.outputs if s.type == "VECTOR"), place.inputs["Rotation"])
    tall.operation = "MULTIPLY"
    tall.inputs[1].default_value = .5 if small else 1.15
    link(size.outputs[0], tall.inputs[0])
    link(tall.outputs[0], place.inputs["Scale"])
    link(here.outputs[0], join.inputs[0])
    link(place.outputs[0], join.inputs[0])
    link(join.outputs[0], there.inputs[0])
    return g


kits = {}
for o in [q for q in scene.objects if q.type == "MESH" and q.data.materials and q.data.materials[0] and q.data.materials[0].name.startswith("LEAF")]:
    source, small = o.data.materials[0], max(o.dimensions) < 2.6
    near = min((o.matrix_world @ Vector(q) - eye).length for q in o.bound_box) - max(o.dimensions)
    if near > 160:
        continue
    # Apply where the bush stands and how big it is, so leaves come out the same size on all of them.
    if o.data.users > 1:
        o.data = o.data.copy()
    o.data.transform(o.matrix_world)
    o.matrix_world = Matrix()
    tint = o.data.color_attributes[0].name if len(o.data.color_attributes) else ""
    if (source.name, small) not in kits:
        kits[source.name, small] = grow(sprig(leaf_material(source, tint), len(kits)), small)
    o.modifiers.new("Leaves", "NODES").node_group = kits[source.name, small]
# What's left of the lumps shows only as shade between the leaves.
for material in bpy.data.materials:
    if material.name.startswith("LEAF"):
        tree = material.node_tree
        base = next(k for k in tree.nodes if k.type == "BSDF_PRINCIPLED").inputs["Base Color"]
        if base.links:
            dim = new(tree, "HueSaturation", Value=.6)
            tree.links.new(base.links[0].from_socket, dim.inputs["Color"])
            tree.links.new(dim.outputs[0], base)
        else:
            base.default_value = [v*.6 for v in base.default_value[:3]] + [1]

for o in list(scene.objects):
    if o.type == "MESH" and o.data.materials and o.data.materials[0] and o.data.materials[0].name == "SKY":
        bpy.data.objects.remove(o)

# --- The game's own sky, seen as painted. It also lights the scene, a good deal stronger than it looks, or anything in the shade goes black.
world = bpy.data.worlds.new("Sky")
scene.world = world
world.use_nodes = True
tree = world.node_tree
seen, fill, picture, path, mix = tree.nodes["Background"], tree.nodes.new("ShaderNodeBackground"), tree.nodes.new("ShaderNodeTexEnvironment"), tree.nodes.new("ShaderNodeLightPath"), tree.nodes.new("ShaderNodeMixShader")
picture.image = sky_image
hue = new(tree, "HueSaturation", Saturation=.55 if not inside else .4)
link = tree.links.new
link(picture.outputs[0], seen.inputs[0])
link(picture.outputs[0], hue.inputs["Color"])
link(hue.outputs[0], fill.inputs[0])
link(path.outputs["Is Diffuse Ray"], mix.inputs[0])
link(seen.outputs[0], mix.inputs[1])
link(fill.outputs[0], mix.inputs[2])
link(mix.outputs[0], tree.nodes["World Output"].inputs[0])
seen.inputs[1].default_value = 3          # the picture was sent at a third of its brightness
fill.inputs[1].default_value = 3*(3 - 1*dusk + .4*grey)*(1.5 if inside else 1)


def lamp(kind, energy, colour, at, aim=None, **more):
    data = bpy.data.lights.new("Lamp", kind)
    data.energy, data.color = energy, colour
    for key, value in more.items():
        setattr(data, key, value)
    o = bpy.data.objects.new("Lamp", data)
    scene.collection.objects.link(o)
    o.location = UP @ Vector(at)
    if aim:
        o.rotation_euler = (TURN @ Vector(aim)).to_track_quat("-Z", "Y").to_euler()
    o.visible_camera = False
    return o


sun = info["sun"]
if sun["i"] > .3:
    lamp("SUN", sun["i"]*1.25, sun["c"], (0, 90, 0), [-v for v in sun["d"]], angle=math.radians(1.5))
for q in info["lamps"]:
    if q["kind"] == "room":
        # Hang it from whatever ceiling is really there: some rooms have a lower one than the fittings expect.
        at = UP @ Vector(q["p"])
        hit, where, *_ = scene.ray_cast(bpy.context.evaluated_depsgraph_get(), at - Vector((0, 0, 1.7)), Vector((0, 0, 1)), distance=1.68)
        o = lamp("AREA", 26 if q["p"][1] > 30 else 48, q["c"], q["p"], (0, -1, 0), shape="DISK", size=.62)
        o.location = (at.x, at.y, (where.z if hit else at.z) - .07)
        o.visible_glossy = False
    elif dark < .15:
        continue
    elif q["kind"] == "street":
        lamp("SPOT", 620*dark*q["s"], q["c"], q["p"], (0, -1, 0), spot_size=2.6, spot_blend=.9, shadow_soft_size=.18)
    elif q["kind"] == "car":
        lamp("SPOT", 260*dark, q["c"], q["p"], q["d"], spot_size=1.1, spot_blend=.7, shadow_soft_size=.07)
    else:
        lamp("POINT", 9*dark, q["c"], q["p"], shadow_soft_size=.1)


# --- Rain, streaked by the shutter. None under the building's roofs (the same dry spots as src/weather.js).
def dry(x, y, z):
    if x < 2 or x > 38.5 or z < -36.6 or z > 0:
        return False
    roof = (11.3 if z > -8.7 else 4) if x > 22.4 and z > -18.6 else 37.3
    return y < roof


if falling > .02:
    rnd = random.Random(7)
    look, side = -pose.to_3x3().col[2], pose.to_3x3().col[0]
    points, faces = [], []
    for _ in range(int(9000*falling)):
        far = 1.6 + 26*rnd.random()**.6
        wide = far*1.3
        at = eye + look*far + side*rnd.uniform(-wide, wide) + Vector((0, 0, rnd.uniform(-wide, wide)))
        if at.z < 0 or dry(at.x, at.z, -at.y):
            continue
        fall, half = Vector((.045, 0, .34 + .3*rnd.random())), side*(.0011 + .00022*far)
        n = len(points)
        points += [at - half, at + half, at + half + fall, at - half + fall]
        faces.append((n, n + 1, n + 2, n + 3))
    mesh = bpy.data.meshes.new("Rain")
    mesh.from_pydata(points, [], faces)
    drops = bpy.data.objects.new("Rain", mesh)
    scene.collection.objects.link(drops)
    drops.visible_shadow = drops.visible_diffuse = drops.visible_glossy = False
    water = bpy.data.materials.new("Rain")
    water.use_nodes = True
    t = water.node_tree
    clear, shine, both = t.nodes.new("ShaderNodeBsdfTransparent"), new(t, "Emission", Color=(.72, .8, .86, 1), Strength=.75), new(t, "MixShader", Fac=.26)
    t.links.new(clear.outputs[0], both.inputs[1])
    t.links.new(shine.outputs[0], both.inputs[2])
    t.links.new(both.outputs[0], next(k for k in t.nodes if k.type == "OUTPUT_MATERIAL").inputs[0])
    mesh.materials.append(water)

# --- Camera: what was framed, with a full-frame sensor so the f-number means what it says.
data = bpy.data.cameras.new("Camera")
camera = bpy.data.objects.new("Camera", data)
scene.collection.objects.link(camera)
scene.camera = camera
camera.matrix_world = pose
data.sensor_fit, data.clip_start, data.clip_end = "VERTICAL", .04, 6000
long = 36
data.sensor_height = long*shot["height"]/max(shot["width"], shot["height"])
half = math.tan(math.radians(shot["camera"]["fov"])/2)
data.lens = data.sensor_height/2/half
data.shift_y = shot["shift"]/2/half*min(1, shot["height"]/shot["width"])
if shot["fstop"]:
    data.dof.use_dof = True
    data.dof.aperture_fstop, data.dof.focus_distance = shot["fstop"], shot["focus"]

# --- A soft glow round lamps
scene.use_nodes = True
tree = scene.node_tree
tree.nodes.clear()
layers, glare, out = (tree.nodes.new("CompositorNode" + k) for k in ("RLayers", "Glare", "Composite"))
glare.glare_type, glare.quality, glare.mix, glare.threshold, glare.size = "FOG_GLOW", "HIGH", -.8 + .15*grey, 3, 7
tree.links.new(layers.outputs["Image"], glare.inputs[0])
tree.links.new(glare.outputs[0], out.inputs[0])

scene.view_settings.exposure = shot["ev"] + (.45 if inside else .3 + .25*grey + .55*dusk*dusk)
# The courtyard and the deck are outdoors but under a roof, so the camera opens up for them.
x, y, z = m[12], m[13], m[14]
if not inside and 2 < x < 38.5 and -36.6 < z < 0 and scene.ray_cast(bpy.context.evaluated_depsgraph_get(), eye, Vector((0, 0, 1)), distance=40)[0]:
    scene.view_settings.exposure += 1.1
if shot.get("flash"):
    scene.view_settings.exposure -= 1.2
if os.environ.get("RENDER_TOOLS"):
    sys.path.append(os.environ["RENDER_TOOLS"])
    import camera_fx
    camera_fx.dress(scene, shot)
r.filepath = shot["out"]
bpy.ops.render.render(write_still=True)
