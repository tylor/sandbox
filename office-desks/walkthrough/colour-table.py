"""Copy Blender's view transform (AgX, Medium High Contrast) into a 3D lookup table.

    blender -b scene.blend --python colour-table.py -- lut.png

48 tiles of 48 x 48. Input is log2(scene-linear x exposure), from -11 to +7 stops.
"""
import sys

import bpy
import numpy as np

path = sys.argv[sys.argv.index("--")+1]
N, LOW, HIGH = 48, -11, 7
axis = 2.0**np.linspace(LOW, HIGH, N, dtype=np.float32)
axis[0] = 0
b, g, r = np.meshgrid(axis, axis, axis, indexing="ij")          # one tile per blue step
flat = np.stack([r, g, b, np.ones_like(r)], -1).transpose(1, 0, 2, 3).reshape(N, N*N, 4)
image = bpy.data.images.new("ramp", N*N, N, float_buffer=True, alpha=False)
image.colorspace_settings.name = "Linear Rec.709"
image.pixels.foreach_set(flat.ravel())
scene = bpy.context.scene
scene.view_settings.exposure = 0
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"
scene.render.image_settings.color_depth = "8"
scene.render.dither_intensity = 0
image.save_render(path, scene=scene)
print("TABLE", scene.view_settings.view_transform, scene.view_settings.look)
