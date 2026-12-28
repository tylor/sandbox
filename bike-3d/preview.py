"""Quick look at bike and rider alone. blender -b --factory-startup --python preview.py -- out.png [bare] [side,front34,head] [size] [samples]"""
import math, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import bpy
from mathutils import Vector
args = sys.argv[sys.argv.index("--")+1:]
out, kind, views, size, samples = args
bpy.ops.wm.read_factory_settings(use_empty=True)
import scene
got = scene.bike_and_rider(kind != "bare")
print("FRONT", tuple(got["front"]))
s = bpy.context.scene
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
s.collection.objects.link(cam)
s.camera = cam
w = s.world = bpy.data.worlds.new("w")
w.use_nodes = True
env = w.node_tree.nodes.new("ShaderNodeTexEnvironment")
env.image = bpy.data.images.load(str(scene.HERE/"assets/hdri/misty_pines.hdr"))
bg = w.node_tree.nodes["Background"]
w.node_tree.links.new(env.outputs[0], bg.inputs[0])
s.render.engine = "CYCLES"
p = bpy.context.preferences.addons["cycles"].preferences
p.compute_device_type = "METAL"
p.get_devices()
for d in p.devices:
    d.use = d.type == "METAL"
s.cycles.device = "GPU"
s.cycles.samples, s.cycles.use_denoising = int(samples), True
s.render.resolution_x, s.render.resolution_y = int(size), int(size)
s.view_settings.view_transform = "AgX"
V = {"side": ((.6, 6, .2), (.55, 0, .05), 2.1), "front34": ((3.6, 3.2, .9), (.6, 0, .1), 2.1), "head": ((1.6, 2.0, .7), (.85, 0, .42), .95), "hand": ((1.6, 1.2, .6), (1.12, .33, .25), .5),
     "back34": ((-2.6, 3.2, 1.4), (.45, 0, .1), 2.1), "foot": ((.0, 1.8, .15), (.2, .1, -.2), .6)}
for v in views.split(","):
    at, to, wide = V[v]
    at, to = Vector(at), Vector(to)
    cam.location, cam.rotation_euler = at, (to-at).to_track_quat("-Z", "Y").to_euler()
    cam.data.angle = 2*math.atan(wide/2/(to-at).length)
    s.render.filepath = f"{out}-{v}.png"
    bpy.ops.render.render(write_still=True)
