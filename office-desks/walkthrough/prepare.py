"""Turn the finished Blender scene into a few unwrapped meshes ready to bake.

    blender -b scene.blend --python prepare.py -- seen.json prepared.blend

seen.json maps object names to how many pixels they fill in the ID renders from
visible.py. Every texture pattern in this scene follows world position or UVs,
so pieces can be merged freely.
"""
from collections import defaultdict
import json
import re
import sys

import bmesh
import bpy
from mathutils import Vector

seen_path, out_path = sys.argv[sys.argv.index("--")+1:][:2]
seen = json.load(open(seen_path))
scene = bpy.context.scene
ROOM = Vector((5.0, -3.4, -.05)), Vector((10.42, .02, 2.75))
EYES = [Vector(p) for p in ((6, -2.95, 1.55), (6, -.5, 1.55), (6.1, -1.7, 1.4), (7.6, -2.95, 1.55), (7.6, -.45, 1.55),
                            (9.0, -2.95, 1.55), (9.0, -.45, 1.55), (9.9, -1.7, 1.55), (9.9, -2.9, 1.4), (9.9, -.5, 1.4))]


def shader(mat):
    return next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)


def kind(mat):
    name = mat.name
    if re.match(r"(Street glass|Water|Material_9)\b(?! cooler)", name):
        return "glass"
    if re.match(r"(Window decals|Door decals|Alarm warning)", name):
        return "decal"
    node = shader(mat)
    if not node:
        return None
    if node.inputs["Alpha"].is_linked and "leaves" in name:
        return "cutout"
    metal = node.inputs["Metallic"]
    if not metal.is_linked and metal.default_value >= .5:
        return "metal"
    if name.startswith("Filament bulb"):
        return "bulb"
    if re.match(r"(Pen ink|.* marker|White cord|Cable|Pale cable)", name):
        return "strokes"
    return "baked"


def inside(p):
    return all(ROOM[0][i] <= p[i] <= ROOM[1][i] for i in range(3))


def reduced(obj, room):
    """World-space copy of an object, thinned out when it is small on screen."""
    graph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(graph), preserve_all_data_layers=True, depsgraph=graph)
    mesh.transform(obj.matrix_world)
    names = [u.name for u in mesh.uv_layers]
    active = next((u.name for u in mesh.uv_layers if u.active_render), None)
    if active and active != "UVMap" and "UVMap" not in names:
        mesh.uv_layers[active].name = "UVMap"
    tris = sum(len(p.vertices)-2 for p in mesh.polygons)
    budget = tris
    if re.match(r"(Ink|Marker)", obj.name):
        budget = tris*.12
    elif re.match(r"(Cable|Fringe)", obj.name):
        budget = tris*.25
    elif not room:
        budget = max(300, min(tris, seen[obj.name]*.12, 9000))
    elif tris > 4000:
        budget = tris*.55
    copy = bpy.data.objects.new(obj.name+" copy", mesh)
    scene.collection.objects.link(copy)
    if budget < tris*.95:
        mod = copy.modifiers.new("Thin", "DECIMATE")
        mod.ratio = budget/tris
        bpy.context.view_layer.update()
        graph = bpy.context.evaluated_depsgraph_get()
        copy.data = bpy.data.meshes.new_from_object(copy.evaluated_get(graph), preserve_all_data_layers=True, depsgraph=graph)
        copy.modifiers.clear()
    return copy


def only(obj, name, keep):
    """A copy of obj holding just the faces keep(face) accepts."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    drop = [f for f in bm.faces if not keep(f)]
    if len(drop) == len(bm.faces):
        bm.free()
        return None
    bmesh.ops.delete(bm, geom=drop, context="FACES")
    mesh = obj.data.copy()
    bm.to_mesh(mesh)
    bm.free()
    out = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(out)
    return out


def join(name, objects):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objects:
        o.select_set(True)
        if not o.data.uv_layers:
            o.data.uv_layers.new(name="UVMap")
    bpy.context.view_layer.objects.active = objects[0]
    if len(objects) > 1:
        bpy.ops.object.join()
    out = bpy.context.view_layer.objects.active
    out.name = out.data.name = name
    return out


def weld(obj):
    """Rejoin corners the importer split, so each surface unwraps in one piece."""
    mesh = obj.data
    normals = [tuple(n.vector) for n in mesh.corner_normals]
    count = len(mesh.loops)
    mesh.attributes.new("was", "INT", "CORNER").data.foreach_set("value", range(count))
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.00002)
    bm.to_mesh(mesh)
    bm.free()
    was = [d.value for d in mesh.attributes["was"].data]
    mesh.attributes.remove(mesh.attributes["was"])
    mesh.polygons.foreach_set("use_smooth", [True]*len(mesh.polygons))
    mesh.normals_split_custom_set([normals[i] for i in was])


for o in scene.objects:
    o.select_set(False)
groups, originals = defaultdict(list), []
for name, pixels in seen.items():
    obj = scene.objects.get(name)
    if not obj or obj.hide_render:
        continue
    corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    low, high = (Vector(f(c[i] for c in corners) for i in range(3)) for f in (min, max))
    centre = (low+high)/2
    kinds = {kind(s.material) for s in obj.material_slots if s.material}
    if name == "Sidewalk" or centre.x > 10.6 and name not in ("Soffit", "Awning") or (high-low).length > 15 and name != "Floor":
        continue
    if pixels < 40 and not kinds & {"glass", "decal"} or name.startswith("Mesh_1."):
        continue
    room = inside(centre)
    copy = reduced(obj, room)
    originals.append(obj)
    for k in kinds - {None}:
        slots = {i for i, s in enumerate(copy.material_slots) if s.material and kind(s.material) == k}
        part = only(copy, name+" "+k, lambda f: f.material_index in slots) if len(kinds) > 1 else copy.copy()
        if part and len(kinds) == 1:
            scene.collection.objects.link(part)
        if not part:
            continue
        big = max(high-low) > 1.4 and len(part.data.polygons) < 400
        if k != "baked":
            groups[k].append(part)
        elif big and min(high-low) < .35 and name != "Persian rug" and "rug" not in kinds and copy.data.polygons and \
                part.material_slots[0].material.name in ("Material_72", "Painted concrete", "Persian rug", "Shopfront frame"):
            groups["structure"].append(part)
        else:
            groups["furniture" if room else "beyond"].append(part)
    bpy.data.objects.remove(copy)
for obj in originals:
    obj.hide_render = obj.hide_viewport = True      # and out of the way of the visibility rays

# Slice walls, floor and ceiling where the boardroom ends, then keep what can be seen.
structure = join("structure", groups.pop("structure"))
bm = bmesh.new()
bm.from_mesh(structure.data)
for axis, at in ((0, 5.0), (0, 5.56), (0, 10.25), (1, -3.25), (1, 0), (1, -3.4), (1, .02), (0, 3.7)):
    normal = Vector((axis == 0, axis == 1, 0))
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:]+bm.edges[:]+bm.faces[:], plane_co=normal*at, plane_no=normal, dist=.0001)
bm.to_mesh(structure.data)
bm.free()
bpy.context.view_layer.update()
graph = bpy.context.evaluated_depsgraph_get()


def clear_view(face):
    """Can any standing spot see part of this face?"""
    n = face.normal
    middle = face.calc_center_median()
    points = [middle] + [v.co.lerp(middle, t) for v in face.verts for t in (.03, .3, .6)]
    points += [a.co.lerp(b.co, .5).lerp(middle, .05) for a, b in zip(face.verts, face.verts[1:])]
    for p in points:
        for eye in EYES:
            way = eye-p
            if way.dot(n) <= 0:
                continue
            start, d, left = p+n*.004, way.normalized(), way.length
            for _ in range(24):
                hit = scene.ray_cast(graph, start, d, distance=left)
                if not hit[0]:
                    return True
                slots = hit[4].material_slots
                if not hit[4].hide_render and not (slots and slots[0].material and kind(slots[0].material) == "glass"):
                    break
                left -= (hit[1]-start).length+.002
                start = hit[1]+d*.002
                if left <= 0:
                    return True
    return False


bm = bmesh.new()
bm.from_mesh(structure.data)
bm.faces.ensure_lookup_table()
where = {}
floor_slots = {i for i, s in enumerate(structure.material_slots) if s.material.name in ("Painted concrete", "Persian rug")}
for f in bm.faces:
    c = f.calc_center_median()
    # The slab and rug always show from above; small trim is cheap to keep.
    if f.material_index in floor_slots and f.normal.z < .5:
        where[f.index] = "hidden"
    elif f.calc_area() > (.3 if inside(c) else .02) and not clear_view(f):      # narrow strips stay, or gaps show
        where[f.index] = "hidden"
    elif not inside(c):
        where[f.index] = "beyond"
    else:
        where[f.index] = "floor" if f.material_index in floor_slots else "shell"
bm.free()
for part in ("floor", "shell", "beyond", "hidden"):
    piece = only(structure, "structure "+part, lambda f: where[f.index] == part)
    if piece:
        groups[part].append(piece)
bpy.data.objects.remove(structure)

# Drop hidden backs and undersides, and give what people look at closely its own sheet.
CLOSE = re.compile(r"(Whitewashed wood|Loose paper|Sticky note|Pen |Material_(129|130|131)$|Bent plywood)")
whole = join("whole", groups.pop("furniture"))
bpy.context.view_layer.update()
graph = bpy.context.evaluated_depsgraph_get()
bm = bmesh.new()
bm.from_mesh(whole.data)
close = {i for i, s in enumerate(whole.material_slots) if CLOSE.match(s.material.name)}
where = {}
for f in bm.faces:
    if f.calc_area() > .012 and not clear_view(f):
        where[f.index] = "hidden"
    else:
        where[f.index] = "close" if f.material_index in close else "furniture"
bm.free()
for part in ("close", "furniture", "hidden"):
    piece = only(whole, "whole "+part, lambda f: where[f.index] == part)
    if piece:
        groups[part].append(piece)
bpy.data.objects.remove(whole)

SIZES = {"shell": 4096, "floor": 4096, "close": 4096, "furniture": 4096, "beyond": 4096}
for name, parts in groups.items():
    obj = join(name, parts)
    if name in SIZES:
        weld(obj)
        mesh = obj.data
        layer = mesh.uv_layers.new(name="Bake", do_init=False)
        mesh.uv_layers.active = layer
        mesh.uv_layers["UVMap"].active_render = True
        gap = .0015 if name in ("furniture", "beyond") else .0025      # hundreds of small charts need less
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=1.15, margin_method="FRACTION", island_margin=gap, area_weight=0,
                                 correct_aspect=True, scale_to_bounds=False)
        bpy.ops.uv.select_all(action="SELECT")
        bpy.ops.uv.average_islands_scale()
        bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method="FRACTION", margin=gap, shape_method="AABB")
        bpy.ops.object.mode_set(mode="OBJECT")
        area = sum(p.area for p in mesh.polygons)
        used = 0
        uv = mesh.uv_layers["Bake"].data
        for p in mesh.polygons:
            pts = [uv[i].uv for i in p.loop_indices]
            used += abs(sum(a.x*b.y-b.x*a.y for a, b in zip(pts, pts[1:]+pts[:1])))/2
        texel = (area/max(used, 1e-9))**.5/SIZES[name]*1000
        note = f"area {area:.1f} m2, {used:.0%} of the sheet used, {texel:.2f} mm per texel"
    else:
        note = ""
    obj["bake"] = SIZES.get(name, 0)
    print("GROUP", name, len(parts), "parts", sum(len(p.vertices)-2 for p in obj.data.polygons), "tris", note, flush=True)
bpy.ops.wm.save_as_mainfile(filepath=out_path)
