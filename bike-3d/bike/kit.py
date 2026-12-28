"""Small modelling helpers. Everything is in metres; x is forward, y is the rider's left, z is up."""
import math
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt

DECALS = Path(__file__).parent / "decals"
COLLECTION = None


def V(*a):
    return Vector(a)


def px(x, y, side=0.):
    """A point traced from the listing photo. `side` is its y in mm; near parts look larger there."""
    k = 1 - side / 2800
    x, y = 1170 + (x - 1170) / k, 790 + (y - 790) / k
    return V((x - 535) / 1000, side / 1000, (1373 - y) / 1000)


def mesh(name, verts, faces, mat, sharp=35, group=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.validate()
    me.update()
    return finish(name, me, mat, sharp, group)


def finish(name, me, mat, sharp=35, group=None):
    if mat:
        me.materials.clear()
        me.materials.append(mat)
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    if sharp:
        me.set_sharp_from_angle(angle=math.radians(sharp))
    ob = bpy.data.objects.new(name, me)
    COLLECTION.objects.link(ob)
    if group:
        attach(ob, group)
    return ob


def attach(ob, group):
    ob.parent = group
    ob.matrix_parent_inverse = rest(group).inverted()


def rest(group):
    m = Matrix(group["rest"]) if "rest" in group else Matrix()
    return m


def bezier(points, n=8):
    """Catmull-Rom through points of any dimension."""
    p = np.array([list(q) for q in points], float)
    p = np.vstack([2*p[0] - p[1], p, 2*p[-1] - p[-2]])
    out = []
    for i in range(1, len(p) - 2):
        a, b, c, d = p[i-1:i+3]
        for t in np.arange(n) / n:
            out.append(.5*(2*b + (c-a)*t + (2*a - 5*b + 4*c - d)*t*t + (3*b - a - 3*c + d)*t**3))
    return np.array(out + [p[-2]])


def tangents(p):
    t = np.gradient(p, axis=0)
    return t / np.linalg.norm(t, axis=1, keepdims=True)


def facets(corners, r=.12, n=4):
    """Section for a tube with flat faces: corners of half of it, (sideways, up) from -1 to 1, top to bottom, on the
    positive side. Each face keeps extra points near its ends, so it shades flat right up to the small corner radius."""
    pts = [Vector(c) for c in corners] + [Vector((-x, y)) for x, y in reversed(corners)]
    out = []
    m = len(pts)
    ends = []
    for i in range(m):
        a, b, c = pts[i-1], pts[i], pts[(i+1) % m]
        d0, d1 = a-b, c-b
        k = min(r, d0.length*.4, d1.length*.4)
        p0, p1 = b + d0.normalized()*k, b + d1.normalized()*k
        ends.append([p0*(1-t)**2 + b*2*t*(1-t) + p1*t*t for t in (j/n for j in range(n+1))])
    for i in range(m):
        out += ends[i]
        p, q = ends[i][-1], ends[(i+1) % m][0]
        out += [p.lerp(q, t) for t in (.06, .5, .94)]
    return np.array([q[:] for q in out])


def loft(name, stations, mat, group=None, power=2.6, n=8, sides=40, side_axis=(0, 1, 0), caps=True, section=None):
    """A tube whose section changes along the way. stations: (point, height, width) in metres. section: see facets()."""
    data = bezier([(*p, h, w) for p, h, w in stations], n) if len(stations) > 2 else np.array(
        [(*p, h, w) for p, h, w in stations], float)
    c, h, w = data[:, :3], data[:, 3]/2, data[:, 4]/2
    t = tangents(c)
    s = np.array(side_axis, float)
    b = s - (t @ s)[:, None]*t
    b /= np.linalg.norm(b, axis=1, keepdims=True)
    up = np.cross(t, b)
    a = np.linspace(0, 2*np.pi, sides, endpoint=False)
    ca, sa = np.cos(a), np.sin(a)
    e = 2/power
    ux, uy = np.sign(ca)*np.abs(ca)**e, np.sign(sa)*np.abs(sa)**e
    if section is not None:
        ux, uy = section.T
        if np.sum(ux*np.roll(uy, -1) - np.roll(ux, -1)*uy) < 0:
            ux, uy = ux[::-1], uy[::-1]
        sides = len(ux)
    v = (c[:, None] + (h[:, None]*uy)[..., None]*up[:, None] + (w[:, None]*ux)[..., None]*b[:, None]).reshape(-1, 3)
    m = len(c)
    f = [(i*sides + j, i*sides + (j+1) % sides, (i+1)*sides + (j+1) % sides, (i+1)*sides + j)
         for i in range(m-1) for j in range(sides)]
    if caps:
        f += [tuple(range(sides))[::-1], tuple((m-1)*sides + j for j in range(sides))]
    return mesh(name, v, f, mat, 50, group)


def tube(name, points, r, mat, group=None, n=10, sides=16, smooth=True):
    pts = bezier(points, n) if smooth and len(points) > 2 else np.array([list(p) for p in points], float)
    t = tangents(pts)
    ref = np.array([0, 1, 0.]) if abs(t[0][1]) < .9 else np.array([1, 0, 0.])
    rings = []
    rr = np.broadcast_to(np.asarray(r, float), len(pts)) if np.ndim(r) == 0 else np.interp(
        np.linspace(0, 1, len(pts)), np.linspace(0, 1, len(r)), r)
    for p, q, k in zip(pts, t, rr):
        ref = ref - (ref @ q)*q
        ref /= np.linalg.norm(ref)
        o = np.cross(q, ref)
        a = np.linspace(0, 2*np.pi, sides, endpoint=False)[:, None]
        rings.append(p + k*(np.cos(a)*ref + np.sin(a)*o))
    m = len(pts)
    f = [(i*sides + j, i*sides + (j+1) % sides, (i+1)*sides + (j+1) % sides, (i+1)*sides + j)
         for i in range(m-1) for j in range(sides)]
    f += [tuple(range(sides))[::-1], tuple((m-1)*sides + j for j in range(sides))]
    return mesh(name, np.concatenate(rings), f, mat, 40, group)


def lathe(name, profile, origin, axis, mat, group=None, steps=48, closed=False, sharp=35):
    """profile: (radius, along the axis) pairs."""
    axis = Vector(axis).normalized()
    u = axis.orthogonal().normalized()
    if abs(axis.y) > .99:
        u = V(1, 0, 0)
    w = axis.cross(u)
    o = Vector(origin)
    n = len(profile)
    v = [o + axis*a + (u*math.cos(q) + w*math.sin(q))*r
         for q in (2*math.pi*i/steps for i in range(steps)) for r, a in profile]
    f = []
    for i in range(steps):
        k = (i+1) % steps
        for j in range(n if closed else n-1):
            l = (j+1) % n
            f.append((i*n + j, i*n + l, k*n + l, k*n + j))
    # Face outwards whichever way the profile was drawn.
    if sum((profile[j][0]+profile[(j+1) % n][0])*(profile[(j+1) % n][1]-profile[j][1]) for j in range(n if closed else n-1)) > 0:
        f = [q[::-1] for q in f]
    ob = mesh(name, v, f, mat, sharp, group)
    return ob


def rod(name, a, b, r, mat, group=None, steps=24, bevel=.0008):
    a, b = Vector(a), Vector(b)
    l = (b-a).length
    e = min(bevel, r*.4, l*.4)
    return lathe(name, [(0, 0), (r-e, 0), (r, e), (r, l-e), (r-e, l), (0, l)], a, b-a, mat, group, steps)


def inside(points, loops):
    """Even-odd test of many points against many closed outlines."""
    odd = np.zeros(len(points), bool)
    x, y = points[:, 0:1], points[:, 1:2]
    for l in loops:
        a, b = l, np.roll(l, -1, 0)
        up = (a[:, 1] > y) != (b[:, 1] > y)
        with np.errstate(divide="ignore", invalid="ignore"):
            cut = (b[:, 0]-a[:, 0])*(y - a[:, 1])/(b[:, 1]-a[:, 1]) + a[:, 0]
        odd ^= ((up & (x < cut)).sum(1) % 2).astype(bool)
    return odd


def plate(name, outlines, thick, mat, group=None, y=0., bevel=.0006, at=None):
    """Flat part in the xz plane, centred on y. Inner outlines cut holes. Points are (x, z)."""
    for k in (1, .6, .35, .15, 0):                       # tight corners only take a smaller bevel
        ob = _plate(name, outlines, thick, mat, group, y, bevel*k, at)
        if ob:
            return ob
    raise ValueError(f"{name}: outlines cross")


def _plate(name, outlines, thick, mat, group, y, bevel, at):
    loops = []
    for n, line in enumerate(outlines):
        l = np.array([q[:2] for q in line], float)
        l = l[np.linalg.norm(l - np.roll(l, 1, 0), axis=1) > 1e-6]
        area = np.sum(l[:, 0]*np.roll(l[:, 1], -1) - np.roll(l[:, 0], -1)*l[:, 1])
        loops.append(l if (area > 0) == (n == 0) else l[::-1])
    faces, rings = [], []
    start = 0
    for l in loops:
        e = np.roll(l, -1, 0) - l
        e /= np.linalg.norm(e, axis=1, keepdims=True)
        n1 = np.stack([-e[:, 1], e[:, 0]], 1)           # points into the solid
        n0 = np.roll(n1, 1, 0)
        k = n0 + n1
        k /= np.maximum((k*n1).sum(1, keepdims=True), .5)
        rings.append(l + k*bevel)
    flat = np.concatenate(rings)
    N = len(flat)
    edges = []
    for l in loops:
        m = len(l)
        edges += [(start + i, start + (i+1) % m) for i in range(m)]
        start += m
    vo, _, tri, orig, _, _ = delaunay_2d_cdt([Vector(q) for q in flat], edges, [], 0, 1e-9)
    vo = np.array([q[:] for q in vo])
    back = [o[0] if o else -1 for o in orig]
    if -1 in back:                                       # outlines that cross: keep the extra corner
        return None
    tri = np.array(tri)
    tri = tri[inside(vo[tri].mean(1), rings)]
    tri = np.array(back)[tri]
    a, b, c = flat[tri[:, 0]], flat[tri[:, 1]], flat[tri[:, 2]]
    ccw = (b-a)[:, 0]*(c-a)[:, 1] - (b-a)[:, 1]*(c-a)[:, 0] > 0
    tri[~ccw] = tri[~ccw][:, ::-1]
    full = np.concatenate(loops)
    h, g = thick/2, thick/2 - min(bevel, thick*.45)
    v = np.concatenate([np.column_stack([flat, np.full(N, h)]), np.column_stack([full, np.full(N, g)]),
                        np.column_stack([full, np.full(N, -g)]), np.column_stack([flat, np.full(N, -h)])])
    faces = [tuple(t) for t in tri] + [tuple(t[::-1] + 3*N) for t in tri]
    for i, k in edges:
        for r in range(3):
            faces.append((i + r*N, i + (r+1)*N, k + (r+1)*N, k + r*N))
    ox, oz = at or (0, 0)
    # local z becomes -y, so the part keeps its handedness
    v = np.column_stack([v[:, 0] + ox, y - v[:, 2], v[:, 1] + oz])
    return mesh(name, v, faces, mat, 35, group)


def box(name, centre, size, mat, group=None, rot=None, bevel=.0015):
    import bmesh
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(bevel, min(size)*.45), segments=2, affect="EDGES", profile=.5)
    m = Matrix.Translation(centre) @ (rot.to_4x4() if rot else Matrix())
    bm.transform(m)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return finish(name, me, mat, 35, group)


def circle(r, n=48, cx=0, cz=0, start=0):
    return [(cx + r*math.cos(start + 2*math.pi*i/n), cz + r*math.sin(start + 2*math.pi*i/n)) for i in range(n)]


def rounded(points, r=.004, n=5):
    """Round the corners of a polygon. A point may carry its own radius as a third value."""
    out = []
    m = len(points)
    for i in range(m):
        q = points[i]
        a, b, c = (Vector(points[(i+k) % m][:2]) for k in (-1, 0, 1))
        rr = q[2] if len(q) > 2 else r
        d0, d1 = (a-b), (c-b)
        k = min(rr, d0.length*.45, d1.length*.45)
        p0, p1 = b + d0.normalized()*k, b + d1.normalized()*k
        for t in (j/n for j in range(n+1)):
            out.append(tuple(p0*(1-t)**2 + b*2*t*(1-t) + p1*t*t))
    return out


def hull(circles, n=20):
    """Outline round several circles (x, z, r), like a forged link."""
    pts = [p for x, z, r in circles for p in circle(r, 48, x, z)]
    pts = sorted(set((round(a, 6), round(b, 6)) for a, b in pts))
    def half(it):
        h = []
        for p in it:
            while len(h) > 1 and (h[-1][0]-h[-2][0])*(p[1]-h[-2][1]) - (h[-1][1]-h[-2][1])*(p[0]-h[-2][0]) <= 0:
                h.pop()
            h.append(p)
        return h[:-1]
    return half(pts) + half(reversed(pts))


def join(name, objects, group=None):
    objects = [o for o in objects if o]
    with bpy.context.temp_override(active_object=objects[0], selected_editable_objects=objects):
        bpy.ops.object.join()
    objects[0].name = name
    return objects[0]


def weld(centre, tangent, h, w, mat, group, side=(0, 1, 0), power=2.6, beads=70, r=.0021, arc=(0, 1)):
    """A ring of overlapping weld beads round a tube."""
    t, s = Vector(tangent).normalized(), Vector(side)
    b = (s - t*s.dot(t)).normalized()
    up = t.cross(b)
    e = 2/power
    pts = []
    for i in range(beads):
        a = 2*math.pi*(arc[0] + (arc[1]-arc[0])*i/beads)
        c, q = math.cos(a), math.sin(a)
        pts.append(Vector(centre) + b*(w/2*math.copysign(abs(c)**e, c)) + up*(h/2*math.copysign(abs(q)**e, q)))
    # even spacing
    L = [0]
    for i in range(1, len(pts)):
        L.append(L[-1] + (pts[i]-pts[i-1]).length)
    k = max(6, int(L[-1] / (r*1.15)))
    arr = np.array([list(p) for p in pts])
    even = np.stack([np.interp(np.linspace(0, L[-1], k), L, arr[:, d]) for d in range(3)], 1)
    vs, fs = [], []
    for p in even:
        d = len(vs)
        for lat in (-.9, -.45, .0, .45, .9):
            for j in range(8):
                o = 2*math.pi*j/8
                q = Vector((math.cos(lat)*math.cos(o), math.cos(lat)*math.sin(o), math.sin(lat)))
                vs.append(Vector(p) + t*(q.x*r*1.7) + (b*q.y + up*q.z)*r)
        fs += [(d+l*8+j, d+l*8+(j+1) % 8, d+(l+1)*8+(j+1) % 8, d+(l+1)*8+j) for l in range(4) for j in range(8)]
    return mesh("weld", vs, fs, mat, 0, group)


def decal(name, centre, u, w, h, targets, mat, group=None, normal=(0, 1, 0), nu=60, nv=16, lift=.0003):
    """Wrap a picture on whatever is under it. u: reading direction; pictures read right way up seen from `normal`."""
    normal, u = Vector(normal).normalized(), Vector(u).normalized()
    v = normal.cross(u)
    trees = []
    for ob in targets:
        me = ob.data
        trees.append(BVHTree.FromPolygons([q.co[:] for q in me.vertices], [p.vertices[:] for p in me.polygons]))
    vs, uv, hit = [], [], []
    for j in range(nv+1):
        for i in range(nu+1):
            a, b = i/nu, j/nv
            p = Vector(centre) + u*((a-.5)*w) + v*((b-.5)*h)
            best = None
            for tree in trees:
                loc, nor, _, d = tree.ray_cast(p + normal*.2, -normal)
                if loc and (best is None or d < best[2]):
                    best = (loc, nor, d)
            hit.append(best is not None)
            out = best and (best[1] if best[1].dot(normal) > 0 else -best[1])
            vs.append(best[0] + normal*lift*.5 + out*lift if best else p)
            uv.append((a, b))
    k = nu+1
    f = [(j*k+i, j*k+i+1, (j+1)*k+i+1, (j+1)*k+i) for j in range(nv) for i in range(nu)]
    f = [q for q in f if all(hit[i] for i in q)]
    ob = mesh(name, vs, f, mat, 0, group)
    layer = ob.data.uv_layers.new(name="UVMap")
    for loop in ob.data.loops:
        layer.data[loop.index].uv = uv[loop.vertex_index]
    return ob


def wrap_decal(name, centre, u, w, h, axis_at, r, target, mat, group=None, normal=(0, 1, 0), nu=70, nv=40, lift=.0003, across=0):
    """Like decal, but wrapped round a round leg or can whose axis runs along u through axis_at; r is its radius.
    across: 1 on the left side or -1 on the right, for a picture that reads across the leg instead of along it."""
    normal, u = Vector(normal).normalized(), Vector(u).normalized()
    normal = (normal - u*normal.dot(u)).normalized()
    v = normal.cross(u)
    me = target.data
    tree = BVHTree.FromPolygons([q.co[:] for q in me.vertices], [p.vertices[:] for p in me.polygons])
    mid = Vector(axis_at) + u*(Vector(centre)-Vector(axis_at)).dot(u)
    lean = (Vector(centre)-mid).dot(v)/r
    vs, uv = [], []
    for j in range(nv+1):
        for i in range(nu+1):
            a, b = i/nu, j/nv
            t = lean + (b-.5)*h/r
            out = normal*math.cos(t) + v*math.sin(t)
            p = mid + u*((a-.5)*w)
            loc = tree.ray_cast(p + out*.1, -out)[0] or p + out*r
            vs.append(loc + out*lift)
            uv.append((1-b, a) if across > 0 else (b, 1-a) if across < 0 else (a, b))
    k = nu+1
    ob = mesh(name, vs, [(j*k+i, j*k+i+1, (j+1)*k+i+1, (j+1)*k+i) for j in range(nv) for i in range(nu)], mat, 0, group)
    layer = ob.data.uv_layers.new(name="UVMap")
    for loop in ob.data.loops:
        layer.data[loop.index].uv = uv[loop.vertex_index]
    return ob


def ring_decal(name, centre, r0, r1, a0, a1, y, side, mat, group, profile, n=60, m=6):
    """Text round a wheel. profile(r) gives the outward y of the surface at that radius. Angles from the top,
    in the reading direction seen from that side; the letters' feet point at the hub."""
    vs, uv = [], []
    for j in range(m+1):
        for i in range(n+1):
            r = r0 + (r1-r0)*j/m
            a = math.radians(a0 + (a1-a0)*i/n)
            x = -math.sin(a) if side > 0 else math.sin(a)
            vs.append(Vector(centre) + V(x*r, side*(profile(r) + .0004), math.cos(a)*r))
            uv.append((i/n, j/m))
    k = n+1
    f = [(j*k+i, j*k+i+1, (j+1)*k+i+1, (j+1)*k+i) for j in range(m) for i in range(n)]
    ob = mesh(name, vs, f, mat, 0, group)
    layer = ob.data.uv_layers.new(name="UVMap")
    for loop in ob.data.loops:
        layer.data[loop.index].uv = uv[loop.vertex_index]
    return ob
