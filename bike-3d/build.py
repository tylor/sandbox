"""Builds the whole scene and saves it to work/scene.blend.

blender -b --factory-startup --python build.py"""
import math
from pathlib import Path
import sys
import time

import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE)]
bpy.ops.wm.read_factory_settings(use_empty=True)
import scene
import forest

t = time.time()
got = scene.bike_and_rider(True)
print("bike and rider", round(time.time()-t))
f = got["front"]
forest.build((f.x, f.z), None, scene.GROUND, scene.bike.SQUASH)
print("forest", round(time.time()-t))

s = bpy.context.scene
w = s.world = bpy.data.worlds.new("Fog and sky")
w.use_nodes = True
n = w.node_tree
env = n.nodes.new("ShaderNodeTexEnvironment")
env.image = bpy.data.images.load(str(HERE/"assets/hdri/misty_pines.hdr"))
m = n.nodes.new("ShaderNodeMapping")
m.inputs["Rotation"].default_value = (0, 0, math.radians(100))
c = n.nodes.new("ShaderNodeTexCoord")
n.links.new(c.outputs["Generated"], m.inputs[0])
n.links.new(m.outputs[0], env.inputs[0])
n.links.new(env.outputs[0], n.nodes["Background"].inputs[0])
n.nodes["Background"].inputs[1].default_value = .8


def area(name, at, to, size, power, colour):
    l = bpy.data.lights.new(name, "AREA")
    l.shape, l.size, l.size_y, l.energy, l.color = "RECTANGLE", size[0], size[1], power, colour
    o = bpy.data.objects.new(name, l)
    s.collection.objects.link(o)
    o.location = at
    o.rotation_euler = (Vector(to)-Vector(at)).to_track_quat("-Z", "Y").to_euler()
    o.visible_camera = False


# a gap in the canopy behind the rider gives the wet edges their shine; a wide soft sky fills in
area("canopy gap", (-1.8, -5.5, 6.5), (.5, 0, 0), (4.5, 2.5), 1000, (.93, .98, 1.))
area("sky", (1., 2.5, 9), (.5, -1, 0), (9, 9), 480, (.95, .99, 1.))

# the forest is graded dark, so the bike and rider get their own soft light, as if from a clearing behind the camera
hero = bpy.data.collections.new("Hero light")
for c in (got["bike"], got["rider"]):
    hero.children.link(c)
for name, at, size, power, colour in (("hero fill", (3.2, 4.5, 2.6), (3.5, 2.5), 230, (.95, .99, 1.)), ("hero edge", (-1.6, -3.2, 3.6), (2.5, 1.2), 170, (.90, .97, 1.))):
    area(name, at, (.6, 0, .1), size, power, colour)
    bpy.data.objects[name].light_linking.receiver_collection = hero

cam = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
s.collection.objects.link(cam)
s.camera = cam
s.render.engine = "CYCLES"
y = s.cycles
y.device = "GPU"
y.use_adaptive_sampling, y.adaptive_threshold = True, .02
y.max_bounces, y.diffuse_bounces, y.glossy_bounces, y.transmission_bounces, y.transparent_max_bounces = 6, 3, 3, 3, 12
y.sample_clamp_indirect = 4
y.use_denoising = True
y.denoiser = "OPENIMAGEDENOISE"
s.render.use_persistent_data = True
s.view_settings.view_transform = "AgX"
s.view_layers[0].use_pass_z = True
(HERE/"work").mkdir(exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=str(HERE/"work/scene.blend"), compress=False)
print("SAVED", round(time.time()-t))
