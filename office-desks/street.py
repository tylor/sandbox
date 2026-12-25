"""Main Street across from the office, modelled from Tylor's reference views.

Everything is built here (no Street View pixels). Metres; the office looks along
+X (east), and +Y is north, which is to the left when you look out.
"""
from math import cos, exp, pi, radians, sin, tau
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


def curve(points, t):
    """Monotone cubic through (t, value) points: smooth, with no overshoot."""
    if t <= points[0][0]:
        return points[0][1]
    slopes = [(q-p)/(b-a) for (a, p), (b, q) in zip(points, points[1:])]
    tangents = [slopes[0]] + [0 if m*n <= 0 else 2*m*n/(m+n) for m, n in zip(slopes, slopes[1:])] + [slopes[-1]]
    for i, ((a, p), (b, q)) in enumerate(zip(points, points[1:])):
        if t <= b:
            h, k = b-a, (t-a)/(b-a)
            return ((1+2*k)*(1-k)**2*p + k*(1-k)**2*h*tangents[i] + k*k*(3-2*k)*q + k*k*(k-1)*h*tangents[i+1])
    return points[-1][1]


def car(at, paint, glass, trim, rubber, alloy, lights, suv=False, facing=1):
    """A parked car: one shell with cut wheel arches, glazing, shut lines and lamps."""
    if suv:
        length, width, belt, radius, front, rear = 4.68, 1.90, 1.00, .37, .88, 3.62
        roofline = [(0, .66), (.02, .82), (.07, .90), (.25, .965), (.70, 1.03), (1.18, 1.085), (1.36, 1.14), (1.72, 1.39),
                    (2.08, 1.575), (2.45, 1.635), (2.95, 1.635), (3.55, 1.575), (4.05, 1.475), (4.22, 1.40), (4.42, 1.16),
                    (4.56, 1.03), (4.64, .96), (4.68, .74)]
        glazing = [(1.50, 1.03), (1.80, 1.30), (2.12, 1.475), (2.55, 1.535), (3.0, 1.53), (3.55, 1.455), (3.92, 1.33), (4.12, 1.16)]
        doors, pillars = (1.40, 2.46, 3.34), (2.46, 3.36)
        rise, screens = .10, ((1.32, 2.06), (4.17, 4.45))
    else:
        length, width, belt, radius, front, rear = 4.62, 1.80, .92, .325, .88, 3.58
        roofline = [(0, .52), (.02, .66), (.07, .735), (.30, .81), (.80, .90), (1.24, .955), (1.42, 1.0), (1.80, 1.22),
                    (2.18, 1.375), (2.55, 1.415), (2.95, 1.39), (3.40, 1.285), (3.85, 1.115), (4.10, 1.045), (4.42, 1.02),
                    (4.56, .985), (4.60, .90), (4.62, .70)]
        glazing = [(1.56, .95), (1.88, 1.165), (2.22, 1.295), (2.6, 1.325), (2.95, 1.295), (3.35, 1.195), (3.72, 1.04)]
        doors, pillars = (1.46, 2.46, 3.30), (2.46,)
        rise, screens = .07, ((1.38, 2.14), (3.16, 3.92))
    sill, arch = .21, radius + .045
    stations = sorted({round(i*.0125, 4) for i in range(int(length/.0125)+1)} | {0, .008, .02, .045, length-.045, length-.02, length-.008, length}
                      | {round(d+k, 3) for d in doors for k in (-.006, .006)})
    LOW, HIGH = 60, 44

    def beltline(y):
        return belt + rise*(y/length-.35)

    def half(y):
        end = min(y, length-y)
        taper = 1 - .17*max(0, 1-end/.62)**2.4 - .20*max(0, 1-end/.10)**2.2
        return width/2*taper

    def section(y):
        top, line = curve(roofline, y), beltline(y)
        edge = min(top-.03, max(line-.02, top-.06))
        shoulder = min(line, edge)
        zs = [sill + (shoulder-sill)*i/LOW for i in range(LOW+1)]
        zs += [shoulder + (edge-shoulder)*(i+1)/HIGH for i in range(HIGH)]
        w, points = half(y), []
        calm = max(0, min(1, min(y, length-y)/.5))         # sculpting fades towards the bumpers
        for z in zs:
            body = 1 - .060*((z-.66)/.45)**2
            body -= calm*.020*exp(-((z-.52)/.085)**2)      # scooped lower doors
            body += calm*.010*exp(-((z-(line-.13))/.022)**2)   # shoulder crease
            points.append((w*body - max(0, z-line)*.44, z))
        x0, z0 = points[-1]
        points += [(x0*(1-s), z0 + (top-z0)*(1-(1-s)**3.2)) for s in (.03, .07, .13, .22, .35, .5, .7, .85, 1)]
        return points

    slots = [paint, glass, trim, lights[0], lights[1]]
    at, bm = Vector(at), bmesh.new()
    wheels = (front, rear)
    sides = []
    for s in (-1, 1):
        rows = []
        for y in stations:
            row = []
            for x, z in section(y):
                yy, zz = y, z
                for c in wheels:                         # pull nearby points onto the arch
                    d = Vector((y-c, z-radius))
                    if 0 < abs(d.length-arch) < .0075 and z < belt-.03:
                        d = d.normalized()*arch
                        yy, zz = c+d.x, radius+d.y
                row.append((s*x, yy, zz))
            rows.append(row)
        sides.append(rows)
    for s, rows in zip((-1, 1), sides):
        verts = [[bm.verts.new((x, (y-length/2)*facing, z)) for x, y, z in row] for row in rows]
        for i in range(len(rows)-1):
            for j in range(len(rows[0])-1):
                pts = [Vector(rows[i][j]), Vector(rows[i+1][j]), Vector(rows[i+1][j+1]), Vector(rows[i][j+1])]
                m = sum(pts, Vector())/4
                if any((m.y-c)**2 + (m.z-radius)**2 < (arch-.004)**2 for c in wheels) and m.z < belt:
                    continue
                line, a, b = beltline(m.y), glazing[0][0], glazing[-1][0]
                clad = suv and (m.z < sill+.15 or any((m.y-c)**2 + (m.z-radius)**2 < (arch+.055)**2 for c in wheels))
                nose, tail = m.y, length-m.y
                slot = 0
                if j < LOW+HIGH:
                    if a < m.y < b and line+.030 < m.z < curve(glazing, m.y):
                        slot = 2 if any(abs(m.y-p-(m.z-line)*.08) < .035 for p in pillars) else 1
                    elif a-.03 < m.y < b+.03 and line+.010 < m.z < curve(glazing, m.y)+.014:
                        slot = 2
                    elif any(abs(m.y-d) < .0045 for d in doors) and sill+.12 < m.z < line+.01:
                        slot = 2
                    elif clad or m.z < sill+.05:
                        slot = 2
                    elif nose < .62 and abs(m.x) > width*.24 and .735+.13*nose-(0 if suv else .12) < m.z < .815+.055*nose-(0 if suv else .12):
                        slot = 3                                   # slim wrap-round headlamp
                    elif nose < .07 and .36 < m.z < (.72 if suv else .58) and abs(m.x) < width*.36:
                        slot = 2                                   # grille
                    elif tail < .52 and abs(m.x) > width*.20 and line-.155+.08*tail < m.z < line-.055-.05*tail:
                        slot = 4
                    elif tail < .06 and m.z < .46:
                        slot = 2
                elif any(p < m.y < q for p, q in screens) and j > LOW+HIGH+1:
                    slot = 1
                f = bm.faces.new([verts[i][j], verts[i+1][j], verts[i+1][j+1], verts[i][j+1]])
                f.material_index, f.smooth = slot, True
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.0008)
    ends = [e for e in bm.edges if e.is_boundary and all(abs(abs(v.co.y)-length/2) < .002 for v in e.verts)]
    for sign in (-1, 1):
        loop = [e for e in ends if e.verts[0].co.y*sign > 0]
        if loop:
            bmesh.ops.contextual_create(bm, geom=loop)
    shell = R.mesh_object("Car body", bm, paint, None)
    for mat in slots[1:]:
        shell.data.materials.append(mat)
    shell.location = at

    def put(x, y, z):
        return at + Vector((x, (y-length/2)*facing, z))

    # Dark floor and arch liners stop light leaking under the shell.
    box("Car floor", *sorted_corners(put(-width/2+.16, .3, .2), put(width/2-.16, length-.3, .55)), trim)
    for c in wheels:
        for s in (-1, 1):
            hub = put(s*(width/2-.12), c, radius)
            out = Vector((s*.105, 0, 0))
            R.cone(trim, None, hub-out*2.2, hub-out*.3, arch+.03, arch+.03)      # wheel-arch liner
            R.cone(rubber, None, hub-out, hub+out*.9, radius, radius)
            R.cone(rubber, None, hub+out*.9, hub+out, radius, radius-.02)
            R.cone(trim, None, hub+out*.9, hub+out*1.01, radius*.70, radius*.70)
            R.cone(alloy, None, hub+out*.95, hub+out*1.06, .055, .05)
            for k in range(10):
                a = k*tau/10 + .2
                rim = Vector((0, cos(a), sin(a)))*radius*.69
                R.cone(alloy, None, hub+out*1.03, hub+out*1.03+rim, .021, .013)
            ring = [hub+out*1.03 + Vector((0, cos(k*tau/24), sin(k*tau/24)))*radius*.70 for k in range(27)]
            R.sweep("Rim", ring, .012, alloy, None)
    for s in (-1, 1):
        x = s*(width/2-.012)
        for d in doors[1:]:
            box("Door handle", *sorted_corners(put(x-s*.03, d-.27, belt-.13), put(x+s*.016, d-.09, belt-.10)), paint, .008)
        if suv:
            rail = [put(s*(width/2-.335+.01*k), 2.05+k*.38, curve(roofline, 2.05+k*.38)+(-.03 if k in (0, 5) else .018)) for k in range(6)]
            R.sweep("Roof rail", rail, .016, trim, None)
        low, high = sorted_corners(put(x-s*.02, doors[0]+.12, belt+.03), put(x+s*.17, doors[0]+.27, belt+.17))
        box("Mirror", low, high, paint, .055)


def sorted_corners(a, b):
    return Vector(map(min, a, b)), Vector(map(max, a, b))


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
