"""Main Street across from the office, modelled from Tylor's reference views.

Everything is built here (no Street View pixels). Metres; the office looks along
+X (east), and +Y is north, which is to the left when you look out.
"""
from math import cos, pi, radians, sin, tau
import random

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

import realism as R

KERB, ROAD_END, FAR = 4.3, 19.5, 23.0     # metres from the shopfront: near kerb, far kerb, far facades


def material(name, colour, roughness=.7, metal=0):
    mat = R.new_material(name, colour, roughness, Metallic=metal)
    return mat


def box(name, low, high, mat, bevel=0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    low, high = Vector(low), Vector(high)
    for v in bm.verts:
        v.co = Vector(a + (b-a)*(c+.5) for a, b, c in zip(low, high, v.co))
    obj = R.mesh_object(name, bm, mat, None, smooth=False)
    if bevel:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width, mod.segments = bevel, 2
    return obj


def siding(name, colour, pitch=.16):
    """Horizontal boards with a shadow line and some weathering."""
    mat = material(name, colour)
    g, shader = R.Graph(mat), R.principled(mat)
    z = g.add("SeparateXYZ", {0: g.add("NewGeometry").outputs["Position"]}).outputs[2]
    lap = g.add("Math", {0: g.add("Math", {0: z, 1: pitch}, operation="DIVIDE").outputs[0]}, operation="FRACT").outputs[0]
    dirt = g.remap(g.noise(g.world(1), 1.2, 6, .7), .3, .75, 1.05, .74)
    shade = g.add("Math", {0: dirt, 1: g.remap(lap, .86, .97, 1, .45)}, operation="MULTIPLY").outputs[0]
    grey = g.add("CombineColor", {0: shade, 1: shade, 2: shade}).outputs[0]
    g.link(g.mix(1, (*colour, 1), grey, "MULTIPLY"), shader.inputs["Base Color"])
    return mat


def sign(text, at, height, mat, width=None):
    """Lettering on a facade that faces the office (-X)."""
    curve = bpy.data.curves.new(text, "FONT")
    curve.body, curve.size, curve.extrude = text, height, .01
    curve.align_x, curve.align_y = "CENTER", "CENTER"
    curve.materials.append(mat)
    obj = bpy.data.objects.new(text, curve)
    bpy.context.scene.collection.objects.link(obj)
    obj.matrix_world = Matrix.Translation(at) @ Matrix(((0, 0, -1), (-1, 0, 0), (0, 1, 0))).to_4x4()
    bpy.context.view_layer.update()
    if width and obj.dimensions.x > width:
        obj.scale.x = width/obj.dimensions.x
    return obj


def windows(x, y0, y1, z0, z1, count, glass, frame, gap=.12):
    each = (y1-y0)/count
    for i in range(count):
        a, b = y0 + i*each + gap/2, y0 + (i+1)*each - gap/2
        box("Window", (x-.03, a, z0), (x+.06, b, z1), glass)
        for low, high in (((a-.05, z0-.05), (b+.05, z0)), ((a-.05, z1), (b+.05, z1+.05)),
                          ((a-.05, z0), (a, z1)), ((b, z0), (b+.05, z1))):
            box("Window frame", (x-.07, low[0], low[1]), (x+.02, high[0], high[1]), frame)


def tree(at, height, seed, leaves, bark):
    """A young street maple: branching limbs and a loose cloud of leaves."""
    rng = random.Random(seed)
    base = Vector(at)
    R.sweep("Trunk", [base, base + Vector((.04, .03, height*.2)), base + Vector((-.05, .06, height*.45)),
                      base + Vector((.02, 0, height*.92))], .085, bark, None, [1.2, 1, .7, .12])
    tips = []
    for i in range(24):
        a, t = i*2.39996, rng.uniform(.28, .85)
        start = base + Vector((0, 0, height*t))
        reach = height*.27*(1.15-t)*rng.uniform(.8, 1.25) + .25
        end = start + Vector((cos(a)*reach, sin(a)*reach, reach*rng.uniform(.8, 1.5)))
        middle = start.lerp(end, .5) + Vector((cos(a), sin(a), -.3))*.1
        R.sweep("Limb", [start, middle, middle.lerp(end, .5), end], .03, bark, None, [1, .7, .5, .15])
        tips += [start.lerp(end, k) for k in (.45, .65, .85, 1)]
    for mat in leaves:
        bm = bmesh.new()
        for _ in range(2600):
            p = rng.choice(tips) + Vector((rng.gauss(0, .24), rng.gauss(0, .24), rng.gauss(0, .24)))
            size = rng.uniform(.045, .085)
            turn = Matrix.Rotation(rng.uniform(0, tau), 3, "Z") @ Matrix.Rotation(rng.uniform(-1.1, 1.1), 3, "X")
            shape = [(0, -1), (.75, -.25), (.45, .5), (0, 1.1), (-.45, .5), (-.75, -.25)]
            bm.faces.new([bm.verts.new(p + turn @ Vector((x*size, y*size, 0))) for x, y in shape])
        mesh = bpy.data.meshes.new("Leaves")
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(mat)
        obj = bpy.data.objects.new("Leaves", mesh)
        bpy.context.scene.collection.objects.link(obj)


def car(at, paint, glass, trim, rubber, alloy, lights, suv=False, facing=1):
    """A parked car lofted from cross-sections along its length (Y)."""
    length, width, roof = (4.65, 1.86, 1.68) if suv else (4.55, 1.78, 1.43)
    belt = .98 if suv else .90
    # Position along the car (0-1), bonnet or roof height, and half-width factor.
    body = [(0, .60, .86), (.008, .70, .93), (.035, .77, .97), (.12, belt-.08, 1), (.27, belt-.01, 1),
            (.5, belt, 1), (.75, belt+.02, 1), (.93, belt+.03, .98), (.985, belt-.02, .95), (1, belt-.2, .90)]
    cabin = [(.24, belt-.03, .93), (.38, roof-.07, .82), (.50, roof, .80), (.68, roof-.01, .80),
             ((.90 if suv else .78), roof-(.06 if suv else .12), .78), ((.985 if suv else .93), belt-.02, .90)]

    def loft(name, sections, bottom, mat, smooth=2):
        bm = bmesh.new()
        rings = []
        for t, top, wide in sections:
            y, w = (t-.5)*length*facing, width/2*wide
            low = bottom if not isinstance(bottom, str) else belt-.06
            waist = low + (top-low)*.55
            points = [(-w*.93, low), (-w, waist), (-w*.93, top-.05), (-w*.72, top), (w*.72, top), (w*.93, top-.05),
                      (w, waist), (w*.93, low)]
            rings.append([bm.verts.new((x, y, z)) for x, z in points])
        for a, b in zip(rings, rings[1:]):
            for i in range(8):
                bm.faces.new((a[i], a[(i+1) % 8], b[(i+1) % 8], b[i]))
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1])
        obj = R.mesh_object(name, bm, mat, None)
        mod = obj.modifiers.new("Round", "SUBSURF")
        mod.levels = mod.render_levels = smooth
        obj.location = at
        return obj

    loft("Car body", body, .24, paint)
    loft("Car glass", cabin, "belt", glass)
    # Painted roof skin and pillars over the glass.
    top = [(t, z+.012, w*.93) for t, z, w in cabin[1:-1]]
    bm = bmesh.new()
    rows = [[bm.verts.new((s*width/2*w, (t-.5)*length*facing, z - .025*abs(s)**3)) for s in (-1, -.6, 0, .6, 1)] for t, z, w in top]
    for a, b in zip(rows, rows[1:]):
        for i in range(4):
            bm.faces.new((a[i], a[i+1], b[i+1], b[i]))
    skin = R.mesh_object("Car roof", bm, paint, None)
    skin.location = at
    skin.modifiers.new("Thick", "SOLIDIFY").thickness = .03
    at = Vector(at)
    for t in (.185, .80):
        for s in (-1, 1):
            c = at + Vector((s*(width/2-.09), (t-.5)*length*facing, .33))
            out = Vector((s*.115, 0, 0))
            R.cone(trim, None, c - out*1.2, c + out*.86, .385, .385)      # dark arch
            R.cone(rubber, None, c - out, c + out, .33, .33)
            R.cone(alloy, None, c, c + out*1.04, .225, .215)
            for k in range(5):
                a = k*tau/5
                R.cone(trim, None, c + out*1.05 + Vector((0, cos(a)*.13, sin(a)*.13)),
                       c + out*1.07 + Vector((0, cos(a)*.13, sin(a)*.13)), .045, .045)
    for s in (-1, 1):
        for t, mat in ((.012, lights[0]), (.985, lights[1])):
            y = (t-.5)*length*facing
            box("Lamp", at + Vector((s*.66-.14, y-.05, .66)), at + Vector((s*.66+.14, y+.05, .78)), mat, .02)


def sky(x, colour, strength):
    """Bright morning cloud behind the rooftops, in place of the HDRI's park."""
    mat = bpy.data.materials.new("Street sky")
    mat.use_nodes = True
    mat.node_tree.nodes.clear()
    g = R.Graph(mat)
    p = g.add("VectorMath", {0: g.add("NewGeometry").outputs["Position"], 1: (.03, .022, .06)}, operation="MULTIPLY").outputs[0]
    cloud = g.remap(g.noise(p, 1.6, 7, .6, .5), .38, .66, 0, 1)
    tone = g.mix(cloud, tuple(c*k for c, k in zip(colour, (.42, .58, .85))) + (1,), (*colour, 1))
    g.link(g.add("Emission", {0: tone, 1: strength}).outputs[0], g.add("OutputMaterial").inputs[0])
    obj = box("Street sky", (x, -110, -2), (x+.1, 110, 75), mat)
    obj.visible_shadow = obj.visible_diffuse = False


def build(scene, facade, light):
    """facade: x of the shopfront glass; light: sky colour and strength."""
    before = set(scene.objects)
    sky(facade + FAR + 45, *light)
    far, near = facade + FAR, facade + KERB
    glass = R.new_material("Shop window", (.03, .037, .042), .06, Coat_Weight=.5)
    dark = material("Dark trim", (.03, .03, .033), .5)
    white = material("White trim", (.72, .72, .70), .55)
    letters = material("Black lettering", (.02, .02, .022), .5)
    # Ground: near and far pavements around the road, with its markings.
    asphalt = R.new_material("Main Street asphalt", (.1, .1, .1), .9)
    R.ground_scan(asphalt, "asphalt_02", 3.2, (.95, .95, .97))
    paving = R.new_material("Far pavement", (.4, .4, .4), .9)
    R.ground_scan(paving, "concrete_pavement", 2.5)
    box("Main Street", (near, -60, -.32), (facade+ROAD_END, 60, -.19), asphalt)
    box("Far pavement", (facade+ROAD_END, -60, -.3), (far+1, 60, -.05), paving)
    paint = material("Road paint", (.62, .62, .58), .8)
    yellow = material("Yellow line", (.62, .36, .05), .8)
    middle = facade + (KERB+ROAD_END)/2
    for x in (middle-.09, middle+.09):
        box("Centre line", (x-.05, -60, -.19), (x+.05, 60, -.186), yellow)
    for side in (-3.4, 3.4):
        for i in range(-9, 10):
            box("Lane dash", (middle+side-.05, i*6-1.5, -.19), (middle+side+.05, i*6+1.5, -.186), paint)
    # Straight across: the small green ink shop, then its pale neighbour to the south.
    green, pale = siding("Green shopfront", (.02, .115, .055), 9), siding("Pale shopfront", (.52, .53, .51), 9)
    box("Ink shop", (far, -1.6, -.1), (far+9, 4.4, 4.3), green)
    box("Ink sign board", (far-.08, -1.5, 2.95), (far, 4.3, 4.2), white)
    sign("INK&", (far-.1, 3.0, 3.6), .95, letters, 2.1)
    sign("Toner\nCartridge", (far-.1, .75, 3.6), .46, letters, 1.9)
    windows(far, 1.3, 3.6, .9, 2.5, 1, glass, white)
    box("Ink shop door", (far-.03, -.9, -.05), (far+.05, .1, 2.3), glass)
    box("Pale shop", (far, -6.2, -.1), (far+9, -1.6, 4.1), pale)
    windows(far, -5.4, -2.9, .9, 2.5, 1, glass, dark)
    lime = material("Lime lettering", (.2, .5, .06), .6)
    sign("LUXE", (far-.09, -4.1, 1.95), .5, lime, 1.8)
    # North: a four-storey brick and concrete building with shops below.
    brick = R.new_material("Grey-brown brick", (.2, .17, .15), .85)
    R.ground_scan(brick, "mixed_brick_wall", 2.4, (.50, .47, .46))
    stucco = siding("Yellow stucco", (.60, .47, .28), 99)
    box("Brick block", (far, 4.4, -.1), (far+14, 32, 12.4), brick)
    box("Stucco side", (far+.3, 4.34, 3), (far+14, 4.42, 12.6), stucco)
    box("Cornice", (far-.7, 4.4, 12.2), (far+14, 32, 12.6), dark)
    box("Shop band", (far-.12, 4.5, 3.1), (far, 32, 4.0), dark)
    for floor in (4.7, 7.3, 9.9):
        windows(far, 5.3, 8.2, floor, floor+1.6, 2, glass, dark)
        box("Bay", (far-.7, 9.4, floor-.6), (far, 12.6, floor+2), dark)
        windows(far-.7, 9.6, 12.4, floor, floor+1.7, 3, glass, dark)
        windows(far, 14, 30, floor, floor+1.6, 6, glass, dark, .9)
    windows(far, 5.1, 31, .4, 2.9, 9, glass, dark, .5)
    red = material("Red sign", (.45, .02, .02), .5)
    box("Red sign", (far-.2, 9.5, 3.2), (far-.12, 14, 3.9), red)
    # South: the two-storey shops with cream boards and a red window band.
    cream, rust = siding("Cream boards", (.56, .53, .45)), siding("Rust boards", (.25, .075, .045))
    box("Vacuum store", (far, -24, -.1), (far+12, -6.2, 7.6), cream)
    box("Rust band", (far-.05, -24, 4.7), (far, -6.2, 6.1), rust)
    windows(far-.05, -23.4, -7.4, 4.8, 6.0, 8, glass, dark, .25)
    box("Store sign", (far-.12, -14.2, 3.4), (far, -7.4, 4.3), white)
    sign("The All Vacuum Store", (far-.14, -10.8, 3.85), .5, red, 6)
    windows(far, -23.4, -7, .4, 2.9, 6, glass, dark, .4)
    # Street trees, lamp post and overhead trolley wires.
    bark = material("Tree bark", (.10, .085, .07), .9)
    leaves = [R.new_material(f"Maple {i}", c, .55) for i, c in enumerate(((.075, .12, .03), (.12, .13, .035), (.15, .075, .03)))]
    for mat, c in zip(leaves, ((.075, .12, .03), (.12, .13, .035), (.15, .075, .03))):
        R.leaf(mat, c)
    edge = facade + ROAD_END + .7
    for i, (y, h) in enumerate(((-3.0, 7.2), (6.6, 6.0), (13.5, 5.6), (-14.5, 4.6))):
        tree((edge, y, -.1), h, i+3, leaves, bark)
    post = [(edge-.1, 1.4, -.1), (edge-.1, 1.4, 4), (edge-.1, 1.4, 7.6), (edge-.25, 1.4, 8.7), (edge-1.1, 1.4, 9.1)]
    R.sweep("Lamp post", post, .085, dark, None, [1.2, 1, .8, .6, .5])
    for x, z in ((middle-2.5, 5.7), (middle-1.9, 5.7), (middle+1.9, 5.7), (middle+2.5, 5.7), (edge-.1, 8)):
        box("Trolley wire", (x-.008, -60, z), (x+.008, 60, z+.016), dark)
    # Cars parked along the far kerb.
    rubber = material("Tyre", (.012, .012, .012), .85)
    alloy = material("Alloy wheel", (.16, .165, .175), .4, 1)
    car_glass = R.new_material("Car windows", (.012, .014, .016), .05, Coat_Weight=1)
    lights = (material("Headlamp", (.7, .7, .7), .15), material("Tail lamp", (.3, .01, .01), .2))
    lane = facade + ROAD_END - 1.15
    for i, (y, colour, suv) in enumerate(((2.6, (.012, .05, .30), False), (9.0, (.012, .013, .016), True),
                                         (15.2, (.02, .035, .09), False), (-9.5, (.55, .56, .57), True))):
        shell = R.new_material(f"Car paint {i}", colour, .3, Metallic=.25, Coat_Weight=1, Coat_Roughness=.04)
        car((lane, y, -.19), shell, car_glass, dark, rubber, alloy, lights, suv, -1)
    # The low sun would sit behind these roofs. Let it through, so only trees dapple the office.
    for obj in set(scene.objects) - before:
        if not obj.name.startswith(("Leaves", "Trunk", "Limb")):
            obj.visible_shadow = False
