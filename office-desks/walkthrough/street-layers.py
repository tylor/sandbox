"""Render Main Street from the window as two layers, plus the plain shapes to project them on.

    blender -b scene.blend --python street-layers.py -- out_dir [--samples 200] [--width 6144]
"""
import argparse
import json
from math import atan, degrees, radians
from pathlib import Path
import re
import sys

import bpy
from mathutils import Euler, Matrix, Vector

parser = argparse.ArgumentParser()
parser.add_argument("out", type=Path)
parser.add_argument("--samples", type=int, default=200)
parser.add_argument("--width", type=int, default=6144)
args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
args.out.mkdir(parents=True, exist_ok=True)
scene = bpy.context.scene
EYE, WIDE, HIGH, NEAR = Vector((9.7, -1.55, 1.5)), 1.75, .95, 28.6   # half extents are tangents
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.get_devices()
for device in prefs.devices:
    device.use = device.type == "METAL"
scene.cycles.device, scene.cycles.samples = "GPU", args.samples
scene.use_nodes = False
settings = scene.render
settings.resolution_x, settings.resolution_y = args.width, round(args.width*HIGH/WIDE)
settings.resolution_percentage = 100
settings.image_settings.file_format, settings.image_settings.color_depth = "OPEN_EXR", "16"
settings.image_settings.color_mode = "RGBA"
camera = scene.camera
camera.parent = None
camera.data.dof.use_dof = False
camera.data.type, camera.data.sensor_fit = "PERSP", "HORIZONTAL"
camera.data.angle_x = 2*atan(WIDE)
camera.data.clip_end = 500
camera.matrix_world = Matrix.Translation(EYE) @ Euler((radians(90), 0, radians(-90))).to_matrix().to_4x4()

front, back = [], []
for o in scene.objects:
    if o.type not in ("MESH", "CURVE", "FONT") or o.hide_render:
        continue
    corners = [o.matrix_world @ Vector(c) for c in o.bound_box]
    low, high = min(c.x for c in corners), max(c.x for c in corners)
    if high < 14.4 and not o.name.startswith("Mesh_1.") or low < 10.4 and high < 14:
        o.visible_camera = False
        continue
    if "wire" in o.name or high-low > 6 or "line" in o.name or "dash" in o.name:
        back.append(o)
    elif o.type != "FONT" and 14.5 < low < 32 and high < 33.1:                 # parked cars, trees and the lamp post
        front.append(o)
    else:
        back.append(o)
print("FRONT", len(front), sorted({re.sub(r"\.\d+$", "", o.name) for o in front}))
print("BACK", len(back), sorted({re.sub(r"\.\d+$", "", o.name) for o in back}))
for o in front:
    o.visible_camera = False
settings.film_transparent = False
settings.filepath = str(args.out/"street-back.exr")
bpy.ops.render.render(write_still=True)
for o in front:
    o.visible_camera = True
for o in back:
    o.visible_camera = False
settings.film_transparent = True
settings.filepath = str(args.out/"street-front.exr")
bpy.ops.render.render(write_still=True)

# Buildings and ground become simple boxes; the picture supplies the detail.
shapes = []
for o in back:
    corners = [o.matrix_world @ Vector(c) for c in o.bound_box]
    low = [min(c[i] for c in corners) for i in range(3)]
    high = [max(c[i] for c in corners) for i in range(3)]
    if sum(h-l > 2.5 for l, h in zip(low, high)) >= 2:
        shapes.append({"name": o.name, "low": low, "high": high})
print("SHAPES", [(s["name"], [round(v, 1) for v in s["low"]+s["high"]]) for s in shapes])
json.dump({"eye": list(EYE), "wide": WIDE, "high": HIGH, "front": NEAR, "shapes": shapes}, open(args.out/"street.json", "w"), indent=1)
