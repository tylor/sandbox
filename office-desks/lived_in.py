"""Signs of people: a throw, hanging coats, papers, cables and board sketches.

Sizes are centimetres in each planner anchor's own frame unless noted.
"""
from math import cos, exp, pi, radians, sin, tau
import random

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

import realism as R


def cast(anchor, start, direction, reach=200):
    """Ray in an anchor's centimetres against the finished scene."""
    m = anchor.matrix_world
    scene = bpy.context.scene
    a = m @ Vector(start)
    d = (m.to_3x3() @ Vector(direction)).normalized()
    hit = scene.ray_cast(bpy.context.evaluated_depsgraph_get(), a, d, distance=reach/100)
    return m.inverted() @ hit[1] if hit[0] else None


def sheet(name, grid, mats, parent, pick=None, thick=.35):
    bm = bmesh.new()
    rows = [[bm.verts.new(p) for p in row] for row in grid]
    for i, (a, b) in enumerate(zip(rows, rows[1:])):
        for j in range(len(a)-1):
            f = bm.faces.new((a[j], a[j+1], b[j+1], b[j]))
            f.material_index = pick(i, j) if pick else 0
    obj = R.mesh_object(name, bm, mats[0], parent)
    for mat in mats[1:]:
        obj.data.materials.append(mat)
    mod = obj.modifiers.new("Thickness", "SOLIDIFY")
    mod.thickness, mod.offset = thick, 0
    return obj


def throw(anchor):
    """A patchwork wool throw hung over a desk chair's back."""
    low, high = R.local_box(anchor)
    greys = []
    for i, c in enumerate(((.055, .06, .068), (.16, .165, .17), (.30, .295, .28), (.10, .12, .14))):
        mat = R.new_material(f"Wool throw {i}", c, .95)
        R.cloth(mat, c, 330, .35)
        greys.append(mat)
    width, front, back, step = 58, 34, 60, .5
    columns, gap, stride = int(width/step), 1.1, 2
    middle = high.y - 3

    # Slice the chair back under the cloth, then stretch each strip over the outline.
    slices = {}
    for j in range(0, columns+1, stride):
        u, points = -width/2 + j*step, []
        for k in range(-18, 19):
            hit = cast(anchor, (u, middle+k*.5, 130), (0, 0, -1))
            if hit and hit.z > high.z-25:
                points.append((hit.y, hit.z))
        if points:
            crest = max(points, key=lambda p: p[1])[0]
            for n in range(60):
                z = high.z - .4 - n*1.1
                a, b = cast(anchor, (u, high.y+30, z), (0, -1, 0), 60), cast(anchor, (u, crest-24, z), (0, 1, 0), 60)
                points += [(h.y, z) for h in (a, b) if h and abs(h.y-crest) < 14]
            slices[j] = points
    found = sorted(slices)

    def outline(j):
        """The taut path over one strip: up the front, across the rim, down the back."""
        near = min(found, key=lambda k: abs(k-j))
        sag = max(0, abs(j-near)*step-1)*1.15              # cloth past the shoulders droops
        # Borrow the neighbours' outlines so the weave bridges narrow dips.
        points = [p for k in found if abs(k-near) <= 4 for p in slices[k]]
        points = [(y+cos(a*tau/12)*gap, z+sin(a*tau/12)*gap) for y, z in points for a in range(12)]
        top = []
        for p in sorted(set(points)):                      # upper half of the convex hull
            while len(top) > 1 and (top[-1][0]-top[-2][0])*(p[1]-top[-2][1]) >= (top[-1][1]-top[-2][1])*(p[0]-top[-2][0]):
                top.pop()
            top.append(p)
        path = [(top[0][0], top[0][1]-120)] + top + [(top[-1][0], top[-1][1]-120)]
        lengths = [0]
        for (a, b), (c, d) in zip(path, path[1:]):
            lengths.append(lengths[-1] + ((c-a)**2 + (d-b)**2)**.5)
        crown = lengths[max(range(len(path)), key=lambda i: path[i][1])]

        def at(s):
            s += crown
            for a, b, p, q in zip(lengths, lengths[1:], path, path[1:]):
                if s <= b:
                    t = (s-a)/max(1e-6, b-a)
                    return p[0]+(q[0]-p[0])*t, p[1]+(q[1]-p[1])*t - sag
            return path[-1]
        return at

    paths = {j: outline(j) for j in range(0, columns+1, stride)}
    grid = []
    for i in range(int((front+back)/step)+1):
        s, row = -front + i*step, []
        for j in range(columns+1):
            a = j//stride*stride
            b, t = min(columns, a+stride), (j-a)/stride
            (ya, za), (yb, zb) = paths[a](s), paths[b](s)
            u, y, z = -width/2 + j*step, ya+(yb-ya)*t, za+(zb-za)*t
            hang = min(1, max(0, abs(s)-5)/24)
            fold = sin(u*.42 + s*.018 + 1.1)*1.5 + noise.noise(Vector((u*.09, s*.05, 3)))*2.6
            fold = max(0, fold+1.6)*hang                   # folds only ever stand away from the chair
            y += fold if s >= 0 else -fold*.6
            gather = 1 - .07*hang*(1 + .5*sin(s*.06))
            row.append(Vector((u*gather + noise.noise(Vector((s*.05, u*.03, 9)))*1.2*hang, y, z + noise.noise(Vector((u*.12, 5, 1)))*1.3*hang)))
        grid.append(row)

    def patch(i, j):
        cell = 38
        a, b = divmod(i, cell), divmod(j, cell)
        flip = (a[0]+b[0]) % 2
        half = a[1] > b[1] if flip else a[1]+b[1] > cell
        return R.hash_id(f"{a[0]},{b[0]},{half}") % 4

    sheet("Wool throw", grid, greys, anchor, patch, .5)
    rng = random.Random(8)
    for row, way in ((grid[0], -1), (grid[-1], 1)):
        for j in range(1, len(row)-1, 2):
            p = row[j]
            q = p + Vector((rng.uniform(-.5, .5), way*rng.uniform(0, .5), -rng.uniform(4.5, 6.2)))
            R.sweep("Fringe", [p, p.lerp(q, .4) + Vector((rng.uniform(-.3, .3), 0, 0)), p.lerp(q, .7), q], .17,
                    greys[2], anchor, [1, .9, .8, .5])


def coat(anchor, seed):
    """A jacket hanging from its loop, with sleeves, hood and a zip."""
    colour = (.03, .035, .045)
    for child in anchor.children_recursive:
        if child.type == "MESH" and child.data.materials:
            colour = tuple(R.principled(child.data.materials[0]).inputs["Base Color"].default_value[:3])
            break
    R.clear(anchor)
    rng = random.Random(seed)
    fabric = R.new_material(f"Coat {seed}", colour, .7)
    R.cloth(fabric, colour, 420, .18)
    dark = R.new_material(f"Coat trim {seed}", tuple(c*.35 for c in colour), .5)
    long = rng.uniform(76, 90)

    def loft(name, centre, wide, deep, rows, folds, start=0):
        bm, rings, n = bmesh.new(), [], 72
        for i in range(rows+1):
            t = i/rows
            c, w, d = centre(t), wide(t), deep(t)
            ring = []
            for k in range(n):
                a = k*tau/n
                crease = sin(a*folds + start + t*2.2)*.5 + noise.noise(Vector((cos(a)*1.6, sin(a)*1.6, t*4+seed)))
                swell = 1 + crease*.17*min(1, .25+t*1.4)
                bump = noise.noise(Vector((cos(a)*5, sin(a)*5, t*17+seed)))*.5
                ring.append(bm.verts.new((c.x + cos(a)*(w*swell+bump), c.y + sin(a)*(d*swell+bump*.6), c.z)))
            rings.append(ring)
        for a, b in zip(rings, rings[1:]):
            for k in range(n):
                bm.faces.new((a[k], a[(k+1) % n], b[(k+1) % n], b[k]))
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1])
        return R.mesh_object(name, bm, fabric, anchor)

    def ease(a, b, t):
        t = max(0, min(1, t))
        return a + (b-a)*t*t*(3-2*t)

    # Planner frame: x along the rail, -y out from the door, z up; it hangs below the hook.
    out = -6
    loft("Coat body", lambda t: Vector((sin(t*3)*1.2, out, -5 - long*t)), lambda t: ease(3.2, 13.5, t*3.2) + 1.5*t,
         lambda t: ease(2.6, 5.6, t*3) + .8*t, 90, 7, seed)
    for side in (-1, 1):
        loft("Coat sleeve", lambda t: Vector((side*(ease(7, 13.5, t*2)), out - 1.5 - 3*sin(t*pi*.8), -14 - 56*t)),
             lambda t: ease(5.2, 3.9, t), lambda t: ease(4.8, 3.6, t), 60, 4, seed+side)
    loft("Coat hood", lambda t: Vector((0, out-3.2-2*sin(t*pi), -4 - 20*t)), lambda t: 2.5 + 7*sin(pi*min(1, t*.8+.08)),
         lambda t: 1.6 + 3.2*sin(pi*min(1, t*.85+.06)), 36, 5, seed+4)
    R.sweep("Coat loop", [(-1, out+1, -6), (-.6, -2, -.5), (.6, -2, -.5), (1, out+1, -6)], .22, dark, anchor)
    R.sweep("Zip", [(.4, out-7.2, -24), (1.2, out-8, -40), (-.4, out-7.9, -60), (.6, out-7.6, -long)], .28, dark, anchor)


def note(name, size, at, turn, mat, parent, curl=.25, seed=0):
    w, d = size
    spin = Matrix.Rotation(radians(turn), 3, "Z")
    grid = []
    for i in range(13):
        row = []
        for j in range(13):
            u, v = j/12-.5, i/12-.5
            lift = curl*(max(0, v+.1)**2*2.4 + max(0, abs(u)-.3)*.8) + .05*noise.noise(Vector((u*3, v*3, seed)))
            row.append(Vector(at) + spin @ Vector((u*w, v*d, .08 + abs(lift)*max(w, d)*.1)))
        grid.append(row)
    return sheet(name, grid, [mat], parent, thick=.03)


def writing(parent, at, turn, size, ink, rng, lines=7):
    """Handwritten lines and a little box diagram on a page."""
    spin, w, d = Matrix.Rotation(radians(turn), 3, "Z"), *size
    for i in range(lines):
        y = d*(.36 - .085*i)
        end = rng.uniform(.05, .38)
        points, x = [], -w*.38
        while x < w*end:
            points.append(Vector(at) + spin @ Vector((x, y + rng.uniform(-.28, .28), .22)))
            x += rng.uniform(.28, .5)
        if len(points) > 4:
            R.sweep("Ink", points, .035, ink, parent)
    corners = [(-.34, -.42), (0, -.42), (0, -.28), (-.34, -.28), (-.34, -.42)]
    R.sweep("Ink", [Vector(at) + spin @ Vector((x*w, y*d, .22)) for x, y in corners for _ in range(3)], .04, ink, parent)


class Surface:
    """Finds clear spots on a desk or table by casting rays onto it."""

    def __init__(self, anchor, height, x, y):
        self.anchor, self.height, self.x, self.y, self.used = anchor, height, x, y, []

    def clear(self, x, y, r):
        if any((x-a)**2 + (y-b)**2 < (r+c)**2 for a, b, c in self.used):
            return False
        for dx, dy in [(0, 0)] + [(cos(k*tau/8)*r, sin(k*tau/8)*r) for k in range(8)] + [(cos(k*tau/6)*r*.5, sin(k*tau/6)*r*.5) for k in range(6)]:
            hit = cast(self.anchor, (x+dx, y+dy, self.height+38), (0, 0, -1), 45)
            if not hit or abs(hit.z-self.height) > .3:
                return False
        return True

    def spot(self, r, rng, near=None):
        if near and self.clear(*near, r*.8):
            self.used.append((*near, r))
            return near
        for _ in range(60):
            x, y = rng.uniform(self.x[0]+r*.8, self.x[1]-r*.8), rng.uniform(self.y[0]+r*.8, self.y[1]-r*.8)
            if self.clear(x, y, r):
                self.used.append((x, y, r))
                return x, y
        return None


def clutter(surface, seed, items):
    anchor, z = surface.anchor, surface.height
    rng = random.Random(seed)
    white = R.new_material("Loose paper", (.82, .81, .77), .8)
    ink = R.new_material("Pen ink", (.02, .03, .10), .5)
    black = R.new_material("Black plastic", (.015, .015, .016), .4)
    for item in items:
        place = None
        if "@" in item:                                 # "papers@-70,4" asks for one spot
            item, place = item.split("@")
            place = tuple(float(v) for v in place.split(","))
        if item == "papers":
            at = surface.spot(13, rng, place)
            if at:
                turn = rng.uniform(-28, 28)
                for i in range(4):
                    note("Paper", (21, 29.7), (at[0]+rng.uniform(-1.5, 1.5), at[1]+rng.uniform(-1.5, 1.5), z+.12*i), turn+rng.uniform(-9, 9), white, anchor, .12, seed+i)
                note("Paper", (21, 29.7), (*at, z+.55), turn, white, anchor, .04, seed)
                writing(anchor, (*at, z+.55), turn, (21, 29.7), ink, rng)
        elif item == "stickies":
            at = surface.spot(7, rng, place)
            if at:
                for i, c in enumerate(((.85, .62, .07), (.80, .20, .28), (.30, .60, .62))):
                    mat = R.new_material(f"Sticky note {i}", c, .8)
                    p = (at[0]+rng.uniform(-4, 4), at[1]+rng.uniform(-4, 4), z+.1*i)
                    note("Sticky note", (7.6, 7.6), p, rng.uniform(-25, 25), mat, anchor, .9, seed+i)
        elif item == "glass":
            at = surface.spot(4.5, rng, place)
            if at:
                clear_glass, water = (R.new_material(n, (.95, .97, .97), .02) for n in ("Water glass", "Water"))
                R.glass(clear_glass)
                R.glass(water, (.90, .95, .95))
                bm = bmesh.new()
                profile = [(0, 0), (3, 0), (3.35, .4), (3.7, 11), (3.45, 11), (3.05, 1), (0, 1)]
                rings = [[bm.verts.new((cos(k*tau/48)*max(r, .01), sin(k*tau/48)*max(r, .01), h)) for k in range(48)] for r, h in profile]
                for a, b in zip(rings, rings[1:]):
                    for k in range(48):
                        bm.faces.new((a[k], a[(k+1) % 48], b[(k+1) % 48], b[k]))
                R.mesh_object("Tumbler", bm, clear_glass, anchor).location = (*at, z)
                R.cone(water, anchor, (*at, z+1.05), (*at, z+6.8), 3.02, 3.25)
        elif item == "phone":
            at = surface.spot(8, rng, place)
            if at:
                turn = radians(rng.uniform(-40, 40))
                bm = bmesh.new()
                bmesh.ops.create_cube(bm, size=1)
                bm.transform(Matrix.Diagonal((7.2, 14.8, .8, 1)))
                obj = R.mesh_object("Phone", bm, black, anchor, smooth=False)
                obj.location, obj.rotation_euler.z = (*at, z+.45), turn
                edge = obj.modifiers.new("Edge", "BEVEL")
                edge.width, edge.segments = .3, 3
        elif item == "pens":
            at = surface.spot(8, rng, place)
            if at:
                for i, c in enumerate(((.02, .04, .22), (.35, .02, .02), (.02, .02, .02))):
                    a = rng.uniform(0, tau)
                    d = Vector((cos(a), sin(a), 0))*6.8
                    p = Vector((at[0]+rng.uniform(-2, 2), at[1]+rng.uniform(-2, 2), z+.45+.8*(i == 1)))
                    R.cone(R.new_material(f"Pen {i}", c, .3), anchor, p-d, p+d, .42, .36)
                    R.cone(black, anchor, p+d, p+d*1.16, .36, .05)


def cables(anchor, seed):
    """Monitor and laptop leads sagging behind a desk into a power bar."""
    rng = random.Random(seed)
    black = R.new_material("Cable", (.012, .012, .013), .5)
    grey = R.new_material("Pale cable", (.55, .55, .53), .5)
    bar = (rng.uniform(-14, 6), 27, 2)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bm.transform(Matrix.Diagonal((34, 5.5, 4, 1)))
    obj = R.mesh_object("Power bar", bm, grey, anchor, smooth=False)
    obj.location = bar
    obj.modifiers.new("Edge", "BEVEL").width = .5
    for i in range(5):
        x = rng.uniform(-40, 40)
        end = (bar[0]-13+6.5*i, 26, 4)
        R.sweep("Cable", [(x, 33, 71), (x+rng.uniform(-3, 3), 32, 52), (x*.7+rng.uniform(-6, 6), 30+rng.uniform(-3, 2), 26),
                          (x*.4+end[0]*.6, 20+rng.uniform(-6, 4), 5), (end[0], 24, 9), end], rng.choice((.28, .34)),
                grey if i == 2 else black, anchor)


def board(scene):
    """Marker sketches on the boardroom's whiteboard (world metres)."""
    anchors = R.pick(scene, r"Boardroom whiteboard[\w.]*")
    if not anchors:
        return
    points = [c.matrix_world @ Vector(p) for c in anchors[0].children_recursive
              if c.type == "MESH" and c.data.materials[0].name.startswith("Boardroom whiteboard") for p in c.bound_box]
    low, high = (Vector(f(p[i] for p in points) for i in range(3)) for f in (min, max))
    if low.y == high.y:
        return
    y = low.y
    rng = random.Random(21)
    inks = [R.new_material(n, c, .5) for n, c in (("Blue marker", (.01, .05, .32)), ("Black marker", (.015, .015, .02)),
                                                  ("Green marker", (.01, .20, .08)), ("Red marker", (.42, .02, .02)))]
    w, h = high.x-low.x, high.z-low.z

    def stroke(points, ink, radius=.0024):
        # Seen from the south side, so x runs left to right as on the board.
        ink = R.sweep("Marker", [Vector((low.x + u*w + rng.uniform(-.002, .002), y, low.z + v*h + rng.uniform(-.002, .002))) for u, v in points], radius, inks[ink], None)
        ink.scale.y, ink.location.y = .1, y*.9           # flat on the board, no thicker than ink

    def line(a, b, ink):
        stroke([(a[0]+(b[0]-a[0])*k/5, a[1]+(b[1]-a[1])*k/5) for k in range(6)], ink)

    def rect(u, v, a, b, ink):
        for p, q in (((u, v), (u+a, v)), ((u+a, v), (u+a, v+b)), ((u+a, v+b), (u, v+b)), ((u, v+b), (u, v))):
            line(p, q, ink)

    def words(u, v, length, ink, size=.012):
        x, points = u, []
        while x < u+length:
            if rng.random() < .16 and len(points) > 4:
                stroke(points, ink, .0018)
                points, x = [], x + .014
            points.append((x, v + rng.uniform(-size, size)))
            x += rng.uniform(.004, .009)
        if len(points) > 4:
            stroke(points, ink, .0018)

    words(.08, .87, .30, 1, .02)
    line((.08, .835), (.40, .84), 3)
    for i in range(3):
        rect(.08+.17*i, .52, .12, .24, 0)
        line((.095+.17*i, .71), (.185+.17*i, .71), 0)
        words(.095+.17*i, .67, .08, 0, .007)
        rect(.10+.17*i, .56, .08, .07, 2)
        if i < 2:
            line((.205+.17*i, .64), (.245+.17*i, .64), 3)
            line((.245+.17*i, .64), (.235+.17*i, .655), 3)
            line((.245+.17*i, .64), (.235+.17*i, .625), 3)
    for i in range(5):
        v = .76 - .075*i
        rect(.66, v-.012, .016, .026, 1)
        words(.70, v, rng.uniform(.12, .22), 1, .011)
        if i < 2:
            line((.662, v), (.669, v-.01), 2)
            line((.669, v-.01), (.684, v+.022), 2)
    words(.10, .40, .26, 0)
    words(.10, .34, .20, 0)


def build(scene):
    bpy.context.view_layer.update()
    chairs = {o.name: o for o in R.pick(scene, r"DeskChair-\w+") if o.children}
    if "DeskChair-d1" in chairs:
        throw(chairs["DeskChair-d1"])
    for i, anchor in enumerate(sorted(R.pick(scene, r"Coat-\d+"), key=lambda o: o.name)):
        if anchor.children:
            coat(anchor, i+1)
    sets = {"d1": ["papers", "stickies", "phone", "glass"], "d2": ["papers", "pens", "stickies"],
            "d3": ["papers", "stickies", "glass", "pens"], "d4": ["phone", "papers", "stickies"]}
    for name, items in sets.items():
        for anchor in R.pick(scene, name):
            if anchor.children:
                clutter(Surface(anchor, 74, (-57, 57), (-33, 33)), R.hash_id(name) % 97, items)
                cables(anchor, R.hash_id(name) % 89)
    for anchor in R.pick(scene, r"Meeting table"):
        # The commonest height is the tabletop; laptops and pads sit above it.
        hits = [cast(anchor, (x, y, 130), (0, 0, -1), 80) for x in range(-100, 101, 25) for y in (-36, -12, 12, 36)]
        levels = [round(h.z, 1) for h in hits if h]
        if levels:
            clutter(Surface(anchor, max(set(levels), key=levels.count), (-114, 114), (-42, 42)), 5, ["papers@-78,-8", "pens@-52,8", "stickies@-60,-26", "glass@-88,26", "papers", "glass"])
    board(scene)
