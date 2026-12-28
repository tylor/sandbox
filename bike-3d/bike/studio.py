"""Studio pictures of the bike, to check it against the photos.

blender -b --factory-startup --python bike/studio.py -- out.png [left|right|rear34|front34|drive|cockpit] [size] [samples] [pose]. Views: left,mid,drive..."""
import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
import bike

# Several views can be given with commas; `out` then gets the view name added.
out, views, size, samples = (sys.argv[sys.argv.index("--")+1:])[:4]
bpy.ops.wm.read_factory_settings(use_empty=True)
rig = bike.build()
if "pose" in sys.argv:
    rig.pose(fork=.06, rear=.07, steer=6, crank=5, post=.16)
print("REST", {k: (tuple(round(x, 3) for x in v) if isinstance(v, Vector) else v) for k, v in rig.contact.items()})
s = bpy.context.scene
VIEWS = {"left": ((.635, 2.8, .583), (.635, 0, .583), 1.72), "right": ((.635, -2.8, .583), (.635, 0, .583), 1.72),
         "drive": ((.33, 1.5, .55), (.33, 0, .52), .62), "front": ((1.2, 1.5, .62), (1.2, 0, .6), .75), "mid": ((.62, 1.5, .66), (.62, 0, .62), .55),
         "rear34": ((-1.1, 1.8, 1.1), (.55, 0, .5), 1.6), "front34": ((2.7, 1.7, 1.1), (.75, 0, .52), 1.5)}
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
s.collection.objects.link(cam)
s.camera = cam
w = s.world = bpy.data.worlds.new("w")
w.use_nodes = True
env = w.node_tree.nodes.new("ShaderNodeTexEnvironment")
env.image = bpy.data.images.load(str(Path(__file__).resolve().parent.parent / "assets/hdri/misty_pines.hdr"))
bg = w.node_tree.nodes["Background"]
mix = w.node_tree.nodes.new("ShaderNodeMix")   # plain grey for the camera, forest light for everything else
mix.data_type = "RGBA"
path = w.node_tree.nodes.new("ShaderNodeLightPath")
w.node_tree.links.new(path.outputs["Is Camera Ray"], mix.inputs[0])
w.node_tree.links.new(env.outputs[0], mix.inputs[6])
mix.inputs[7].default_value = (.35, .36, .37, 1)
w.node_tree.links.new(mix.outputs[2], bg.inputs[0])
bg.inputs[1].default_value = .9
s.render.film_transparent = False
s.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == "METAL"
s.cycles.device = "GPU"
s.cycles.samples = int(samples)
s.cycles.use_denoising = True
s.render.resolution_x = int(size)
s.render.resolution_y = int(int(size)*.72)
s.view_settings.view_transform = "AgX"
s.view_settings.look = "AgX - Medium High Contrast"
s.render.image_settings.file_format = "PNG"
for view in views.split(","):
    at, to, wide = VIEWS[view]
    at, to = Vector(at), Vector(to)
    cam.location = at
    cam.rotation_euler = (to-at).to_track_quat("-Z", "Y").to_euler()
    cam.data.angle = 2*math.atan(wide/2/(to-at).length)
    s.render.filepath = f"{out}-{view}.png"
    bpy.ops.render.render(write_still=True)
