"""Render the comparison picture without lens distortion, so it lines up with the viewer.

    blender -b scene.blend --python still.py -- still.png [width samples]
"""
import sys

import bpy

args = sys.argv[sys.argv.index("--")+1:]
scene = bpy.context.scene
for node in scene.node_tree.nodes:
    if node.type == "LENSDIST":
        for i in (1, 2):
            node.inputs[i].default_value = 0
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.get_devices()
for device in prefs.devices:
    device.use = device.type == "METAL"
settings = scene.render
ratio = settings.resolution_y/settings.resolution_x
settings.resolution_x = int(args[1]) if len(args) > 1 else 2000
settings.resolution_y = round(settings.resolution_x*ratio)
scene.cycles.device, scene.cycles.samples = "GPU", int(args[2]) if len(args) > 2 else 200
settings.image_settings.file_format, settings.filepath = "PNG", args[0]
bpy.ops.render.render(write_still=True)
