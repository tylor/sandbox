"""List what can be seen from inside the boardroom, with GPU object-ID panoramas.

    blender -b scene.blend --python visible.py -- seen.json
"""
from collections import Counter
import json
from math import pi
from pathlib import Path
import re
import shutil
import sys
import tempfile

import bpy
from mathutils import Euler, Matrix, Vector
import numpy as np

out = Path(sys.argv[sys.argv.index("--")+1])
scene = bpy.context.scene
eyes = [Vector((x, y, 1.55)) for x in (6.0, 6.6, 7.4, 8.2, 9.0, 9.7) for y in (-2.95, -.55, -.2)]
eyes += [Vector((x, y, 1.55)) for x in (6.1, 9.95) for y in (-1.2, -1.8, -2.4)] + [Vector((6.1, y, 1.0)) for y in (-1.2, -1.8, -2.4)]
CLEAR = re.compile(r"(Street glass|Shop glass|Water glass|Water|Window decals|Door decals|Material_9)(\.\d+)?$")
hits, objects = Counter(), [o for o in scene.objects if o.type in ("MESH", "CURVE") and not o.hide_render]
for i, o in enumerate(objects):
    o.pass_index = i+1
    if o.material_slots and all(s.material and CLEAR.match(s.material.name) for s in o.material_slots):
        o.visible_camera = False             # look through it, but keep it
        hits[o.name] += 1
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.get_devices()
for device in prefs.devices:
    device.use = device.type == "METAL"
cycles = scene.cycles
cycles.device, cycles.samples, cycles.max_bounces = "GPU", 1, 0
cycles.use_denoising = cycles.use_adaptive_sampling = False
scene.render.use_persistent_data = True
bpy.context.view_layer.use_pass_object_index = True
camera = scene.camera
camera.parent = None
camera.data.type, camera.data.panorama_type = "PANO", "EQUIRECTANGULAR"
camera.data.dof.use_dof = False
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = 2048, 1024, 100
work = Path(tempfile.mkdtemp())
scene.use_nodes = True
tree = scene.node_tree
tree.nodes.clear()
layers, files = tree.nodes.new("CompositorNodeRLayers"), tree.nodes.new("CompositorNodeOutputFile")
files.base_path, files.format.file_format, files.format.color_depth = str(work), "OPEN_EXR", "32"
tree.links.new(layers.outputs["IndexOB"], files.inputs[0])
tree.links.new(layers.outputs["Image"], tree.nodes.new("CompositorNodeComposite").inputs[0])
for k, eye in enumerate(eyes, 1):
    camera.matrix_world = Matrix.Translation(eye) @ Euler((pi/2, 0, 0)).to_matrix().to_4x4()
    scene.frame_set(k)
    bpy.ops.render.render()
    image = bpy.data.images.load(str(work/f"Image{k:04d}.exr"))
    pixels = np.empty(image.size[0]*image.size[1]*4, np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    for index, count in zip(*np.unique(np.rint(pixels[::4]).astype(int), return_counts=True)):
        if index > 0:
            hits[objects[index-1].name] += int(count)
shutil.rmtree(work)
json.dump(hits, open(out, "w"))
print("SEEN", len(hits), "of", len(objects), "objects")
