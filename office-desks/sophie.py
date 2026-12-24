"""Sophie, the office Shiba Inu, with real strand fur for the Cycles renders.

Body based on "Shiba inu" by Poly by Google (poly.pizza/m/bKiASi6XMsR),
CC-BY 3.0, reshaped, recoloured and furred. She faces local -Y, in metres.
"""
from math import cos, exp, radians, sin, tau

import bmesh
import bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

import realism

SCALE = .00071      # model units to metres: about 54 cm to the top of the tail
RED, GINGER, CREAM = (.47, .20, .062), (.60, .34, .145), (.84, .76, .64)

# Where she stands per planner view: plan x and z in cm, and the way she faces
# (degrees; 0 = down the plan, 90 = towards the street). None = in her bed.
SPOTS = {
    "entry": None, "hall": (837, -66, -100), "door": (890, -56, 138), "meeting": (604, 22, 40),
    "corner": (400, 372, -78), "meetingback": None, "street": (1007, -58, 78),
}
DEFAULT = (418, 40, 20)


def ramp(value, a, b):
    t = max(0, min(1, (value-a)/(b-a)))
    return t*t*(3-2*t)


def mix(a, b, t):
    return tuple(p + (q-p)*t for p, q in zip(a, b))


def body_mesh():
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(realism.ASSETS / "models" / "shiba" / "shiba.glb"))
    new = [o for o in bpy.data.objects if o not in before]
    source = next(o for o in new if o.type == "MESH")
    bpy.context.view_layer.update()
    names = [m.name.split(".")[0] for m in source.data.materials]
    bm = bmesh.new()
    bm.from_mesh(source.data)
    bm.transform(source.matrix_world)
    for obj in new:
        bpy.data.objects.remove(obj)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.5)
    red = [f for f in bm.faces if names[f.material_index] in ("Red", "default_Mat")]
    bmesh.ops.delete(bm, geom=red, context="FACES")
    eyes = [v for v in bm.verts if v.co.y < -366 and 661 < v.co.z < 690 and 25.9 < abs(v.co.x) < 54.5
            and len({w for e in v.link_edges for w in e.verts}) == 6
            and all(names[f.material_index] == "Black" for f in v.link_faces)]
    centres = []
    for side in (-1, 1):
        group = [v.co for v in eyes if v.co.x*side > 0]
        centres.append(sum(group, Vector())/len(group))
    bmesh.ops.delete(bm, geom=eyes, context="VERTS")
    return bm, names, centres


def face(p):
    """Shorten the model's foxy muzzle and bring the eyes in."""
    p = p.copy()
    if p.y < -335 and p.z > 560:
        p.y = -335 + (p.y+335)*.72
        p.x *= 1 + .12*ramp(-p.y, 370, 400) - .12*ramp(p.z, 655, 675)*ramp(-p.y, 335, 350)
    return p


def pose(p):
    """Tip her head a little to one side, as in the photo."""
    w = ramp(-p.y, 170, 330)*ramp(p.z, 430, 580)
    pivot = Vector((0, -270, 560))
    return pivot + Matrix.Rotation(radians(11)*w, 3, "Y") @ Matrix.Rotation(radians(7)*w, 3, "X") @ (p - pivot)


def coat(p, white):
    """Colour, fur length (0-1) and density for a point in model units."""
    x, y, z = abs(p.x), p.y, p.z
    ragged = 34*noise.noise(p*.012) + 14*noise.noise(p*.045)
    back = mix(GINGER, RED, ramp(z + ragged, 330, 500))
    pale = white
    pale = max(pale, ramp(-y, 90, 190)*(1 - ramp(z + ragged, 250, 420)))            # forelegs and chest
    pale = max(pale, 1 - ramp(z + ragged, 90, 210))                                  # hind feet
    head = ramp(-y, 250, 330)*ramp(z, 500, 570)
    cheeks = head*ramp(x + ragged*.3, 26, 58)*(1 - ramp(z + ragged*.4, 640, 682))
    muzzle = head*ramp(-y, 372, 396)*(1 - ramp(z, 640, 676))
    brows = sum(exp(-((x-34)**2 + (z-706)**2)/190) for _ in (0,))*ramp(-y, 330, 360)
    pale = max(pale, cheeks, muzzle*.92, brows*.85)
    # Pale, greyish fur inside her ears and a smudge of sable on the forehead.
    if z > 722 and x > 46 and y < -205:
        return (.50, .42, .35), .10
    back = mix(back, (.20, .12, .06), .55*head*ramp(z, 690, 715)*(1 - ramp(x, 14, 40)))
    tail = ramp(y, 230, 300)*ramp(z, 500, 590)
    pale = max(pale, tail*(.45 + .5*ramp(z + ragged, 590, 720)))
    colour = mix(back, CREAM, min(1, pale))
    length = .50 + .16*noise.noise(p*.02)
    length = mix((length,), (.23,), 1 - ramp(z, 190, 330))[0]                        # legs
    length += .22*ramp(-y, 150, 230)*(1-head)*ramp(z, 330, 430)                      # ruff
    face = head*ramp(-y, 290, 350)
    length = mix((length,), (.21,), face*(1 - .5*cheeks))[0]
    length = mix((length,), (.075,), head*ramp(-y, 368, 396))[0]
    ears = ramp(z, 712, 738)*(1-ramp(y, -120, 0))
    length = mix((length,), (.13,), ears)[0]
    length = mix((length*.55,), (1,), tail)[0]
    return colour, length


def fur(body):
    mat = realism.new_material("Sophie coat", CREAM, .6)
    g = realism.Graph(mat)
    tree = mat.node_tree
    tree.nodes.clear()
    colour = g.add("Attribute", attribute_name="Coat").outputs["Color"]
    along = g.add("HairInfo").outputs
    tip = g.mix(g.remap(along["Intercept"], 0, .9, .0, 1),
                g.mix(1, colour, (.74, .70, .66, 1), "MULTIPLY"), colour)
    each = g.remap(along["Random"], 0, 1, .74, 1.14)
    tone = g.add("CombineColor", {0: each, 1: each, 2: each}).outputs[0]
    strand = g.add("BsdfHairPrincipled", {"Color": g.mix(1, tip, tone, "MULTIPLY"), "Roughness": .38,
                                          "Radial Roughness": .55, "Random Roughness": .2})
    skin = g.add("BsdfDiffuse", {0: colour})
    kind = g.add("MixShader", {0: along["Is Strand"], 1: skin.outputs[0], 2: strand.outputs[0]})
    g.link(kind.outputs[0], g.add("OutputMaterial").inputs[0])
    return mat


def groom(body, count, children):
    modifier = body.modifiers.new("Fur", "PARTICLE_SYSTEM")
    system = modifier.particle_system
    system.vertex_group_density, system.vertex_group_length = "Density", "Length"
    s = system.settings
    s.type, s.count, s.hair_length, s.hair_step = "HAIR", count, .024, 4
    s.use_advanced_hair, s.emit_from, s.distribution = True, "FACE", "RAND"
    s.use_modifier_stack = True
    # Grow outwards but lie back towards the tail and down the sides.
    s.normal_factor = .013
    s.object_align_factor = (0, .0085, -.006)
    s.factor_random = .002
    s.child_type, s.rendered_child_count, s.child_percent = "INTERPOLATED", children, 1
    s.clump_factor, s.clump_shape = .22, .1
    s.roughness_1, s.roughness_1_size = .0022, .03
    s.roughness_endpoint, s.child_length = .0035, 1
    s.child_length_threshold = .2
    s.root_radius, s.tip_radius, s.radius_scale, s.shape = 1, .12, .00014, .15
    s.render_step = s.display_step = 4
    s.material = 1


def collar(rig, tree):
    """Fit a band by casting out from the middle of the neck."""
    centre = Vector((0, -235, 535))*SCALE
    tilt = Matrix.Rotation(radians(34), 3, "X")
    ring = []
    for i in range(48):
        direction = tilt @ Vector((cos(tau*i/48), sin(tau*i/48), 0))
        hit = tree.ray_cast(centre, direction, .25)[0]
        if hit:
            ring.append(hit + direction*.001)
    if len(ring) < 40:
        return
    band = realism.new_material("Collar", (.03, .032, .05), .6)
    metal = realism.new_material("Dog tag", (.75, .74, .7), .22, Metallic=1)
    curve = realism.sweep("Collar", ring + ring[:3], .0032, band, rig)
    curve.data.bevel_resolution = 3
    front = min(ring, key=lambda p: p.y)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, segments=32, radius1=.0125, radius2=.0125, depth=.002, cap_ends=True)
    tag = realism.mesh_object("Dog tag", bm, metal, rig, smooth=False)
    tag.location = front + Vector((0, -.012, -.017))
    tag.rotation_euler = (radians(78), 0, radians(8))


def build(scene, draft=False):
    bm, names, eyes = body_mesh()
    layer = bm.verts.layers.float.new("white")
    wet = bm.verts.layers.float.new("nose")
    white = {v: sum(names[f.material_index] == "White" for f in v.link_faces)/len(v.link_faces) for v in bm.verts}
    nose = {v for v in bm.verts if any(names[f.material_index] == "Black" for f in v.link_faces)}
    for v in bm.verts:
        v[layer], v[wet] = white[v], float(v in nose)
        x, y, z = v.co
        if z > 700 and abs(x) > 22 and y < -150:      # bigger, rounder ears
            side = 1 if x > 0 else -1
            t = ramp(z, 700, 775)                       # wide at the base, narrow at the tip
            wide = 1.75 - .95*t
            v.co = Vector((side*(64 + 10*t) + (x-side*62)*wide, y - 10*t, 700 + (z-700)*1.3))
        elif y < -200 and 520 < z < 700:                # fuller cheeks
            v.co.x *= 1 + .24*ramp(-y, 200, 280)*(1 - ramp(-y, 385, 420))
    for v in bm.verts:
        v.co = face(v.co)
    eyes = [face(e) for e in eyes]
    for f in bm.faces:
        f.material_index = int(names[f.material_index] == "Black")
        f.smooth = True
    mesh = bpy.data.meshes.new("Sophie")
    bm.to_mesh(mesh)
    nose_points = [v.co.copy() for v in nose if v.is_valid]
    bm.free()
    rig = bpy.data.objects.new("Sophie", None)
    body = bpy.data.objects.new("Sophie body", mesh)
    for obj in (rig, body):
        scene.collection.objects.link(obj)
    # Bake the subdivision so markings and fur length have enough detail.
    sub = body.modifiers.new("Round", "SUBSURF")
    sub.levels = sub.render_levels = 3
    bpy.context.view_layer.update()
    smooth = bpy.data.meshes.new_from_object(body.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    body.modifiers.clear()
    body.data = smooth
    body.parent = rig
    length, density = body.vertex_groups.new(name="Length"), body.vertex_groups.new(name="Density")
    colours = smooth.color_attributes.new("Coat", "BYTE_COLOR", "CORNER")
    whites, noses = ([d.value for d in smooth.attributes[n].data] for n in ("white", "nose"))
    painted = []
    for v in smooth.vertices:
        p = v.co.copy()
        colour, hair = coat(p, whites[v.index])
        bald = ramp(noses[v.index], .35, .7) if p.z > 500 else 0
        for eye in eyes:
            bald = max(bald, 1 - ramp((p-eye).length, 9, 13))
            # Dark rims around her eyes.
            colour = mix(colour, (.02, .012, .01), 1 - ramp((p-eye).length, 10, 15))
        painted.append((*colour, 1))
        length.add([v.index], max(.02, min(1, hair)), "REPLACE")
        density.add([v.index], 1-bald, "REPLACE")
        v.co = pose(p)*SCALE
    # Strands only inherit per-corner colours from the active layer.
    for loop in smooth.loops:
        colours.data[loop.index].color = painted[loop.vertex_index]
    smooth.color_attributes.active_color = colours
    smooth.color_attributes.render_color_index = 0
    smooth.materials.clear()
    smooth.materials.append(fur(body))
    leather = realism.new_material("Wet nose", (.008, .007, .007), .24, Coat_Weight=.6)
    g = realism.Graph(leather)
    shader = realism.principled(leather)
    pebbles = g.add("TexVoronoi", {"Vector": g.world(1), "Scale": 900}).outputs["Distance"]
    g.link(g.bump(pebbles, .0005, .5), shader.inputs["Normal"])
    smooth.materials.append(leather)
    smooth.update()
    groom(body, 9000 if draft else 16000, 36 if draft else 70)
    iris = realism.new_material("Dark brown eye", (.022, .009, .004), .06, Coat_Weight=1, Coat_Roughness=.01)
    for eye in eyes:
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=20, radius=10.5*SCALE)
        ball = realism.mesh_object("Eye", bm, iris, rig)
        ball.location = pose(eye + Vector((0, 5, 0)))*SCALE
        ball.scale = (1, 1, .74)
    # A separate nose pad sits proud of the muzzle so fur cannot cover it.
    pad = [v for v in nose_points if v.z > 500 and v.y < -380]
    if pad:
        low, high = (Vector(f(p[i] for p in pad) for i in range(3)) for f in (min, max))
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=40, v_segments=24, radius=1)
        for v in bm.verts:
            v.co.x *= 1 + .22*v.co.z                    # broader along the top
        snout = realism.mesh_object("Nose", bm, leather, rig)
        snout.location = pose((low+high)/2 + Vector((0, -5, 0)))*SCALE
        snout.scale = Vector((19, 13, 14))*SCALE
        print("Sophie nose", [round(c) for c in low], [round(c) for c in high])
    collar(rig, BVHTree.FromPolygons([v.co[:] for v in smooth.vertices], [p.vertices[:] for p in smooth.polygons]))
    curves = scene.cycles_curves
    curves.shape = "RIBBONS"
    curves.subdivisions = 2
    return rig


def stand(scene, rig, view):
    spot = SPOTS.get(view, DEFAULT)
    if spot is None:
        beds = [o for o in scene.objects if o.name.startswith("Plush bed")]
        if beds:
            corners = [beds[0].matrix_world @ Vector(c) for c in beds[0].bound_box]
            middle = sum(corners, Vector())/8
            spot = middle.x*100, -middle.y*100, 78
        else:
            spot = DEFAULT
    x, z, facing = spot
    # Drop her onto whatever is underfoot: floor, tile, porch or plush.
    rig.location = (0, 0, -50)
    bpy.context.view_layer.update()
    ground = scene.ray_cast(bpy.context.evaluated_depsgraph_get(), Vector((x/100, -z/100, .4)), Vector((0, 0, -1)))
    height = ground[1].z if ground[0] else 0
    print(f"Sophie in {view}: {x:.0f}, {z:.0f}, on {ground[4].name if ground[0] else 'nothing'} at {height*100:.1f} cm")
    rig.location = (x/100, -z/100, height + 11*SCALE)
    rig.rotation_euler.z = radians(facing)
