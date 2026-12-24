"""Original FLINTAN-style task chair for the office planner's Cycles renders.

The chair faces local -Y. Dimensions are in the planner's centimetres.
IKEA 894.244.68 has a 46 × 49 cm seat and a 71 cm caster envelope.
The seat is set near 48 cm. Curvature and finishes are estimates.
"""
from math import cos, sin, tau

import bmesh
import bpy
from mathutils import Vector


def material(name, colour, roughness, metal=0, fabric=False):
    mat = bpy.data.materials.new("FLINTAN · " + name)
    mat.use_nodes = True
    tree = mat.node_tree
    shader = tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = mat.diffuse_color = (*colour, 1)
    shader.inputs["Metallic"].default_value = metal
    shader.inputs["Roughness"].default_value = roughness
    if fabric:
        shader.inputs["Sheen Weight"].default_value = .035
        shader.inputs["Specular IOR Level"].default_value = .18
        grain = tree.nodes.new("ShaderNodeTexNoise")
        grain.location = (-600, -240)
        grain.inputs["Scale"].default_value = 385
        grain.inputs["Detail"].default_value = 2
        bump = tree.nodes.new("ShaderNodeBump")
        bump.location = (-310, -240)
        bump.inputs["Distance"].default_value = .00035
        bump.inputs["Strength"].default_value = .36
        tree.links.new(grain.outputs["Fac"], bump.inputs["Height"])
        tree.links.new(bump.outputs["Normal"], shader.inputs["Normal"])
    return mat


def mesh_fabric():
    """Filter light through the backrest, with a fine knit visible up close."""
    mat = material("Tension mesh", (.012, .013, .016), .73, fabric=True)
    tree = mat.node_tree
    shader = tree.nodes.get("Principled BSDF")
    coords = tree.nodes.new("ShaderNodeTexCoord")
    coords.location = (-1100, 420)
    weave = tree.nodes.new("ShaderNodeMath")
    weave.operation = 'MAXIMUM'
    weave.location = (-550, 420)
    for i, axis in enumerate(('X', 'Z')):
        wave = tree.nodes.new("ShaderNodeTexWave")
        wave.location = (-850, 640 - i * 390)
        wave.bands_direction = axis
        wave.inputs["Scale"].default_value = 1.05 + i * .21
        tree.links.new(coords.outputs["Object"], wave.inputs["Vector"])
        tree.links.new(wave.outputs["Fac"], weave.inputs[i])
    # A partially transparent ground avoids a high-contrast moiré at room scale.
    opacity = tree.nodes.new("ShaderNodeMath")
    opacity.operation = 'MULTIPLY_ADD'
    opacity.location = (-310, 400)
    opacity.inputs[1].default_value = .81
    opacity.inputs[2].default_value = .18
    tree.links.new(weave.outputs[0], opacity.inputs[0])
    tree.links.new(opacity.outputs[0], shader.inputs["Alpha"])
    return mat


def outline(sides, exponent=2, lower=None):
    """Points around a circle or rounded rectangle, starting at the right."""
    for i in range(sides):
        x, y = cos(tau * i / sides), sin(tau * i / sides)
        n = lower if lower and y < 0 else exponent
        r = (abs(x)**n + abs(y)**n)**(-1 / n)
        yield x * r, y * r


class Parts:
    """Build all the solid and fabric pieces into one shared mesh."""

    def __init__(self):
        self.points, self.faces, self.slots, self.materials = [], [], [], []

    def loft(self, mat, rings, *, sheet=False, closed=False):
        if mat not in self.materials:
            self.materials.append(mat)
        start = len(self.faces)
        loops = []
        for ring in rings:
            index = len(self.points)
            self.points.extend(ring)
            loops.append(list(range(index, len(self.points))))
        if closed:
            loops.append(loops[0])
        elif not sheet:
            self.faces.extend((loops[0][::-1], loops[-1]))
        for a, b in zip(loops, loops[1:]):
            # The backrest fabric has two free edges, unlike a solid tube.
            self.faces.extend((a[j-1], a[j], b[j], b[j-1]) for j in range(1 if sheet else 0, len(a)))
        self.slots.extend([self.materials.index(mat)] * (len(self.faces) - start))

    def tube(self, mat, points, radius, normal, *, closed=False, sides=16):
        path = list(map(Vector, points))
        rings = []
        for i, p in enumerate(path):
            prev = path[i-1] if i or closed else p
            after = path[(i+1) % len(path)] if closed or i+1 < len(path) else p
            direction = (after - prev).normalized()
            a = direction.cross(normal).normalized() * radius
            b = direction.cross(a)
            rings.append([p + a*x + b*y for x, y in outline(sides)])
        self.loft(mat, rings, closed=closed)

    def finish(self):
        mesh = bpy.data.meshes.new("FLINTAN · black with armrests")
        mesh.from_pydata(self.points, [], self.faces)
        for mat in self.materials:
            mesh.materials.append(mat)
        mesh.polygons.foreach_set("material_index", self.slots)
        mesh.polygons.foreach_set("use_smooth", [True] * len(self.faces))
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        bm.to_mesh(mesh)
        bm.free()
        mesh.update()
        return mesh


def backrest(parts, cover, binding, steel):
    # The centre recedes at the shoulders and the outer edges wrap forward.
    def depth(x, z):
        return 21.5 + .00565*(z-62)**2 - .0076*x*x

    inner = [(19.5*x, 75.5 + 26.2*z) for x, z in outline(112, 3.6, 2.25)]
    outer = [((22.5 + min(z, 0)*1.6)*x, 70 + 34.5*z) for x, z in outline(112, 3.7, 4)]

    def rim(t, offset):
        for (x0, z0), (x1, z1) in zip(inner, outer):
            x, z = x0 + t*(x1-x0), z0 + t*(z1-z0)
            yield x, depth(x, z) + offset, z

    profile = [(0, 0), (.04, -.4), (.22, -.88), (.53, -1.12), (.82, -.9),
               (.97, -.45), (1, .05), (.98, .59), (.82, 1.03), (.45, 1.14),
               (.16, .81), (.025, .35)]
    parts.loft(cover, [rim(t, d) for t, d in profile], closed=True)
    for t, d in ((.96, .73), (.07, -.57)):
        parts.tube(binding, rim(t, d), .095, (0, 1, 0), closed=True, sides=8)

    def span(z):
        n = 3.6 if z > 75.5 else 2.25
        return 19.5 * max(0, 1 - abs((z-75.5)/26.2)**n)**(1/n) + .2

    # One layer of knit, with three reinforcing elastic bands behind it.
    def row(z):
        w = span(z)
        return [(x, depth(x, z), z) for x in (w*(i/20-1) for i in range(41))]

    parts.loft(mesh_fabric(), [row(75.5 - 26.2*cos(i*tau/160)) for i in range(81)], sheet=True)
    for z in (60.5, 64.1, 67.7):
        rings = []
        for i in range(41):
            x = (span(z+1)+.5)*(i/20-1)
            rings.append([(x, depth(x, z+v) + .19 + .1*u, z+v) for u, v in outline(12, 6)])
        parts.loft(binding, rings)
    for side in (-1, 1):
        parts.tube(steel, [(side*5, y, z) for y, z in
                           [(5, 35.5), (14, 35.5), (15, 36), (19, 39.2), (20.5, 39.4),
                            (22, 38.5), (24, 36.5)]], .84, (1, 0, 0))


def seat_and_arms(parts, cover, binding, steel, plastic):
    def seat_edge(scale, height):
        for u, v in outline(96, 4.7):
            x, y = u*23*scale, v*24.5*scale
            yield x, y-2.5, height + .0027*x*x - 1.45*max(0, -v*scale)**6

    # The front foam rolls over the edge, with a shallow dish in the centre.
    profile = [(.63, 40), (.86, 40.2), (.96, 40.9), (.995, 42), (1, 43.6),
               (.994, 45.4), (.967, 46.9), (.92, 47.7), (.79, 48.2),
               (.6, 48.2), (.4, 48.05), (.18, 48), (.04, 48)]
    parts.loft(cover, [seat_edge(s, z) for s, z in profile])
    parts.tube(binding, seat_edge(.969, 46.9), .087, (0, 0, 1), closed=True, sides=8)
    parts.loft(plastic, [[(x*r, y*r*1.44, z) for x, y in outline(36, 4)]
                         for r, z in ((6, 34.3), (8.7, 35), (9.4, 36.5), (10, 40.4))])
    parts.tube(steel, [(5, -5, 37), (16, -5, 37), (22, -7, 35)], .39, (0, 0, 1))
    parts.tube(plastic, [(18, -5.7, 36.33), (23, -7.33, 34.67)], .88, (0, 0, 1))
    for sign in (-1, 1):
        bend = [(sign*(22 + 4.5*sin(i*tau/48)), 0, 43 - 4.5*cos(i*tau/48)) for i in range(13)]
        parts.tube(steel, [(sign*5, 0, 38.5)] + bend + [(sign*26.5, 0, 66)], 1.06, (0, 1, 0))
        for mat, profile in [
            (plastic, [(1.3, 9.9, 65), (2.2, 11, 65.45), (2.86, 11.85, 66.6),
                       (2.94, 12, 67.7), (2.88, 11.9, 67.85)]),
            (binding, [(2.84, 11.9, 67.82), (2.91, 11.95, 68), (2.72, 11.7, 68.24),
                       (2, 10, 68.45), (.9, 6, 68.56)])
        ]:
            parts.loft(mat, [[(sign*26.5 + x*w, y*d-1, z) for x, y in outline(48, 3.1)]
                             for w, d, z in profile])


def pedestal(parts, steel, plastic):
    tyre = material("Caster tread", (.31, .32, .34), .58)
    # Telescoping gas lift and its collar.
    profile = [(2.7, 5.7), (3.1, 5.9), (3.1, 10.4), (2.36, 11), (2.36, 29),
               (2.2, 29.2), (1.9, 29.2), (1.9, 29.5), (2.28, 29.5), (2.28, 35)]
    parts.loft(steel, [[(x*r, y*r, z) for x, y in outline(40)] for r, z in profile])
    for spoke in range(5):
        angle = tau*(spoke/5 + .05)
        out = Vector((cos(angle), sin(angle), 0))
        across = Vector((-sin(angle), cos(angle), 0))
        up = Vector((0, 0, 1))
        pivot = out*31.3
        parts.loft(steel, [[out*l + across*(x*r) + up*(8.7+z*h) for x, z in outline(28, 4)]
                           for l, r, h in [(2.5, 1.15, 2.5), (3.5, 1.05, 2.43),
                                           (31.7, .99, 2.28), (32.1, .9, 2.16), (32.28, .6, 1.95)]])
        parts.tube(steel, [pivot+up*4, pivot+up*6.8], 1.06, across)
        # Each twin caster swivels independently around its vertical pin.
        angle += (1.1, -.5, 1.7, -.2, -1.5)[spoke]
        roll = Vector((cos(angle), sin(angle), 0))
        axis = Vector((-sin(angle), cos(angle), 0))
        axle = pivot + roll*1.22 + up*2.52

        def wheel(offset, radius):
            return [axle + axis*offset + (roll*x + up*y)*radius for x, y in outline(36)]

        for sign in (-1, 1):
            parts.loft(tyre, [wheel(sign*a, r) for a, r in
                              ((.36, 2.3), (.46, 2.52), (1.58, 2.52), (1.77, 2.37))])
            parts.loft(plastic, [wheel(sign*a, r) for a, r in
                                 ((1.7, 2.09), (1.84, 2.06), (1.94, 1.93), (2, 1.5))])
        parts.tube(plastic, [axle - axis, axle + axis], 1.65, roll)
        hood = []
        for i in range(25):
            a = .18 + 3*i/24
            radial = roll*cos(a) + up*sin(a)
            hood.append([axle + axis*(x*1.93) + radial*(2.85 + y*.19) for x, y in outline(16, 5)])
        parts.loft(plastic, hood)


def chair_mesh():
    parts = Parts()
    cover = material("Seat cloth", (.009, .009, .012), .77, fabric=True)
    binding = material("Binding", (.015, .015, .019), .62)
    steel = material("Powder coated steel", (.052, .054, .056), .38, .65)
    plastic = material("Moulded nylon", (.019, .019, .022), .37)
    backrest(parts, cover, binding, steel)
    seat_and_arms(parts, cover, binding, steel, plastic)
    pedestal(parts, steel, plastic)
    return parts.finish()
