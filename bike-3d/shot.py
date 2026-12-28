"""Renders views of work/scene.blend as linear EXR files with colour and depth.

blender -b work/scene.blend --python shot.py -- outdir size samples view [view ...]
Add FINAL=1 in front for the final set: each view also gets <view>.near.exr, the bike and rider alone at twice the sharpness,
and views that are already done are skipped, so a stopped run can be started again.
A view is side,up in degrees from the main camera, e.g. 0,0 or -4,1.5. Add "close:x,y,z,width" views for details."""
import json
import math
import os
from pathlib import Path
import sys

import bpy
from mathutils import Vector

PIVOT = Vector((.56, 0, -.12))       # the camera swings round this point
DISTANCE, SIDE, UP = 3.9, 4., 2.     # metres; degrees towards the bike's front; degrees up
WIDE, ASPECT = 4.4, 4/3              # metres seen across at the pivot. The viewer opens closer in, and can pull back to this
AIM = Vector((0, 0, .0))


def camera(cam, side, up, pivot=PIVOT, wide=WIDE, distance=DISTANCE):
    a, e = math.radians(SIDE + side), math.radians(UP + up)
    d = Vector((math.sin(a)*math.cos(e), math.cos(a)*math.cos(e), math.sin(e)))
    cam.location = pivot + d*distance
    cam.rotation_euler = (-d + (AIM if wide == WIDE else Vector())/distance).to_track_quat("-Z", "Y").to_euler()
    cam.data.sensor_fit = "HORIZONTAL"
    cam.data.angle = 2*math.atan(wide/2/distance)
    cam.data.clip_start, cam.data.clip_end = .05, 200


def hero_box(s, margin=.015):
    """The part of the picture that holds the bike and rider: left, right, bottom, top, from 0 to 1."""
    from bpy_extras.object_utils import world_to_camera_view as see
    bpy.context.view_layer.update()
    p = [see(s, s.camera, o.matrix_world @ Vector(c)) for o in bpy.data.collections["Hero light"].all_objects if o.type == "MESH" for c in o.bound_box]
    x, y = [q.x for q in p], [q.y for q in p]
    return max(min(x)-margin, 0), min(max(x)+margin, 1), max(min(y)-margin, 0), min(max(y)+margin, 1)


def main():
    out, size, samples, *views = sys.argv[sys.argv.index("--")+1:]
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    s = bpy.context.scene
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "METAL"
    p.get_devices()
    for d in p.devices:
        d.use = d.type == "METAL"
    s.cycles.samples = int(samples)
    s.render.resolution_x = int(size)
    f = s.render.image_settings
    f.file_format, f.color_depth, f.exr_codec = "OPEN_EXR_MULTILAYER", "32", "ZIP"
    final = "FINAL" in os.environ
    if final:
        f.color_depth = "16"
        s.view_layers[0].use_pass_mist = True                # distance averaged over each pixel, for clean fog between twigs
        m = s.world.mist_settings
        m.start, m.depth, m.falloff = 0, 45, "LINEAR"
    for v in views:
        if final and (out/f"{v.replace(',', '_')}.json").exists():
            continue
        s.render.resolution_y = int(int(size)/ASPECT)
        if v.startswith("close:"):
            x, y, z, w = map(float, v[6:].split(","))
            camera(s.camera, 0, 0, Vector((x, y, z)), w, 2.6)
            s.render.resolution_y = int(size)
        else:
            camera(s.camera, *map(float, v.split(",")))
        name = v.replace(":", "_").replace(",", "_")
        s.render.filepath = str(out/f"{name}.exr")
        bpy.ops.render.render(write_still=True)
        near = {}
        if final:
            r = s.render
            W, H = r.resolution_x*2, r.resolution_y*2
            a, b, c, d = hero_box(s)
            a, b, c, d = math.floor(a*W), math.ceil(b*W), math.floor(c*H), math.ceil(d*H)
            r.use_border = r.use_crop_to_border = True
            r.border_min_x, r.border_max_x, r.border_min_y, r.border_max_y = a/W, b/W, c/H, d/H
            r.resolution_percentage, r.filepath = 200, str(out/f"{name}.near.exr")
            bpy.ops.render.render(write_still=True)
            r.use_border, r.resolution_percentage = False, 100
            near = dict(near=[a/W, b/W, c/H, d/H])
        (out/f"{name}.json").write_text(json.dumps(dict(**near, matrix=[list(r) for r in s.camera.matrix_world], angle=s.camera.data.angle, size=[s.render.resolution_x, s.render.resolution_y])))
        print("VIEW", v, flush=True)


if __name__ == "__main__":
    main()
