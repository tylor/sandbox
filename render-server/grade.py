"""Apply the look and warmth chosen in the camera panel. Runs in Blender right after a planner's own script.

The page previews these with the same 3 x 4 colour matrix, so the picture matches what was on screen.
"""
import json
import os

import bpy
import numpy as np

shot = json.load(open(os.environ["RENDER_SHOT"]))
matrix = np.array(shot.get("grade") or [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], dtype=np.float32)
grain = {1: .035, 2: .08}.get(shot.get("grain"), 0)
if shot.get("grade") or grain:
    matrix = matrix.reshape(3, 4)
    image = bpy.data.images.load(shot["out"])
    # Work on the finished picture's own values, as the browser does.
    image.colorspace_settings.name = "Non-Color"
    pixels = np.empty(len(image.pixels), dtype=np.float32)
    image.pixels.foreach_get(pixels)
    pixels = pixels.reshape(-1, 4)
    colour = pixels[:, :3] @ matrix[:, :3].T + matrix[:, 3]
    if grain:
        # The grain keeps its size however large the picture is, and is strongest in the greys.
        w, h = image.size
        k = max(1., max(w, h) / 1300)
        rough = np.random.default_rng(2).normal(0, 1, (int(h/k) + 3, int(w/k) + 3)).astype(np.float32)
        y, x = np.arange(h)/k, np.arange(w)/k
        j, i = y.astype(int), x.astype(int)
        b, a = (y - j)[:, None].astype(np.float32), (x - i)[None, :].astype(np.float32)
        at = lambda dj, di: rough[np.ix_(j + dj, i + di)]
        noise = (at(0, 0)*(1 - a) + at(0, 1)*a)*(1 - b) + (at(1, 0)*(1 - a) + at(1, 1)*a)*b
        light = np.clip(colour @ np.array([.2126, .7152, .0722], dtype=np.float32), 0, 1)
        colour += (noise.ravel()/noise.std()*grain*(.4 + 2.4*light*(1 - light)))[:, None]
    # A trace of noise keeps smooth walls from banding.
    colour += np.random.default_rng(1).uniform(-.5, .5, (len(colour), 1)).astype(np.float32) / 255
    pixels[:, :3] = np.clip(colour, 0, 1)
    image.pixels.foreach_set(pixels.ravel())
    image.filepath_raw, image.file_format = shot["out"], "PNG"
    image.save()
    print("Graded", shot["out"], flush=True)
