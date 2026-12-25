"""Bake Cycles light and colour into the prepared meshes.

    blender -b prepared.blend --python bake.py -- out_dir [--samples 256] [--light 2048] [--only shell,floor]

Light is baked at --light pixels, divided by the surface colour, denoised, and
multiplied back over the full-size colour, so grain and print stay sharp.
Writes <group>.npy (scene-linear) and <group>-rough.png per sheet.
"""
import argparse
from pathlib import Path
import sys
import time

import bpy
import numpy as np

parser = argparse.ArgumentParser()
parser.add_argument("out", type=Path)
parser.add_argument("--samples", type=int, default=256)
parser.add_argument("--light", type=int, default=2048)
parser.add_argument("--only", default="")
args = parser.parse_args(sys.argv[sys.argv.index("--")+1:])
args.out.mkdir(parents=True, exist_ok=True)
scene = bpy.context.scene

prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.get_devices()
for device in prefs.devices:
    device.use = device.type == "METAL"
scene.render.engine, scene.cycles.device = "CYCLES", "GPU"
scene.cycles.use_adaptive_sampling = False
scene.cycles.max_bounces, scene.cycles.diffuse_bounces = 12, 8
scene.cycles.sample_clamp_indirect = 8
scene.render.use_persistent_data = True
scene.use_nodes = False


def target(obj, image):
    for slot in obj.material_slots:
        tree = slot.material.node_tree
        node = tree.nodes.get("Bake target") or tree.nodes.new("ShaderNodeTexImage")
        node.name, node.image = "Bake target", image
        for n in tree.nodes:
            n.select = False
        node.select = True
        tree.nodes.active = node


def bake(obj, size, kind, passes, samples):
    image = bpy.data.images.new(f"{obj.name} {kind}", size, size, alpha=False, float_buffer=True)
    image.colorspace_settings.name = "Non-Color" if kind == "ROUGHNESS" else "Linear Rec.709"
    target(obj, image)
    scene.cycles.samples = samples
    start = time.time()
    extra = {"pass_filter": passes} if passes else {}
    bpy.ops.object.bake(type=kind, margin=max(4, size//256), margin_type="EXTEND", use_clear=True, **extra)
    pixels = np.empty(size*size*4, np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    print(f"BAKED {obj.name} {kind} {size} px in {time.time()-start:.0f} s", flush=True)
    return pixels.reshape(size, size, 4)[..., :3]


def new_image(name, pixels):
    h, w = pixels.shape[:2]
    image = bpy.data.images.new(name, w, h, alpha=False, float_buffer=True)
    image.colorspace_settings.name = "Linear Rec.709"
    image.pixels.foreach_set(np.dstack([pixels, np.ones((h, w), np.float32)]).astype(np.float32).ravel())
    image.update()
    return image


def save(image, path, kind="OPEN_EXR"):
    image.filepath_raw, image.file_format = str(path), kind
    image.save()


def denoise(pixels, path):
    """Open Image Denoise through a compositor-only render."""
    work = bpy.data.scenes.new("Denoise")
    size = pixels.shape[0]
    work.render.resolution_x = work.render.resolution_y = size
    work.render.resolution_percentage = 100
    work.use_nodes = True
    tree = work.node_tree
    tree.nodes.clear()
    source = tree.nodes.new("CompositorNodeImage")
    source.image = new_image("noisy", pixels)
    clean = tree.nodes.new("CompositorNodeDenoise")
    clean.use_hdr = True
    out = tree.nodes.new("CompositorNodeComposite")
    tree.links.new(source.outputs[0], clean.inputs[0])
    tree.links.new(clean.outputs[0], out.inputs[0])
    work.render.image_settings.file_format = "OPEN_EXR"
    work.render.image_settings.color_depth = "32"
    work.render.filepath = str(path)
    bpy.ops.render.render(write_still=True, scene=work.name)
    image = bpy.data.images.load(str(path))
    result = np.empty(size*size*4, np.float32)
    image.pixels.foreach_get(result)
    bpy.data.images.remove(image)
    bpy.data.images.remove(source.image)
    bpy.data.scenes.remove(work)
    path.unlink()
    return result.reshape(size, size, 4)[..., :3]


def spread(pixels, known):
    """Fill the gaps between charts from their neighbours, coarse to fine."""
    if pixels.shape[0] <= 2 or known.all():
        return pixels
    s = pixels.shape[0]//2
    weight = known.astype(np.float32).reshape(s, 2, s, 2).sum((1, 3))
    small = (pixels*known[..., None]).reshape(s, 2, s, 2, 3).sum((1, 3))/np.maximum(weight, 1)[..., None]
    small = spread(small, weight > 0)
    return np.where(known[..., None], pixels, small.repeat(2, 0).repeat(2, 1))


def shrink(pixels, factor):
    s = pixels.shape[0]//factor
    return pixels.reshape(s, factor, s, factor, 3).mean((1, 3))


def enlarge(pixels, factor):
    """Bilinear, matching how the texels line up."""
    n = pixels.shape[0]
    at = (np.arange(n*factor)+.5)/factor-.5
    low = np.clip(np.floor(at).astype(int), 0, n-1)
    high = np.clip(low+1, 0, n-1)
    t = np.clip(at-low, 0, 1).astype(np.float32)
    rows = pixels[low]*(1-t)[:, None, None]+pixels[high]*t[:, None, None]
    return rows[:, low]*(1-t)[None, :, None]+rows[:, high]*t[None, :, None]


wanted = [w for w in args.only.split(",") if w]
for obj in [o for o in scene.objects if o.get("bake")]:
    if wanted and obj.name not in wanted:
        continue
    size = obj["bake"]
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    obj.data.uv_layers.active = obj.data.uv_layers["Bake"]
    colour = bake(obj, size, "DIFFUSE", {"COLOR"}, 8)
    colour = spread(colour, colour.max(-1) > 0)
    light = min(args.light, size)
    lit = bake(obj, light, "COMBINED", {"DIRECT", "INDIRECT", "DIFFUSE", "TRANSMISSION", "EMIT"}, args.samples)
    # Light alone is smooth, so it denoises cleanly and enlarges well.
    base = np.maximum(shrink(colour, size//light) if size > light else colour, .02)
    known = lit.max(-1) > 0
    clean = denoise(spread(lit/base, known), args.out/f"{obj.name}-tmp.exr")
    clean = np.maximum(clean, 0)
    full = (enlarge(clean, size//light) if size > light else clean)*np.maximum(colour, .02)
    # Raw numbers: Image.save() would bend an EXR made here with the sRGB curve.
    np.save(args.out/f"{obj.name}.npy", full.astype(np.float16))
    rough = bake(obj, 1024, "ROUGHNESS", None, 4)
    image = bpy.data.images.new("rough", 1024, 1024, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(np.dstack([rough, np.ones((1024, 1024), np.float32)]).astype(np.float32).ravel())
    save(image, args.out/f"{obj.name}-rough.png", "PNG")
    lum = full @ np.array([.2126, .7152, .0722], np.float32)
    print("RANGE", obj.name, [round(float(v), 3) for v in np.percentile(lum[lum > 0], (1, 25, 50, 75, 99, 99.9))], flush=True)

# Thin lines have too few pixels for a texture, so they take one colour per corner.
obj = scene.objects.get("strokes")
if obj and (not wanted or "strokes" in wanted):
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    layer = obj.data.color_attributes.new("Baked", "FLOAT_COLOR", "CORNER")
    obj.data.color_attributes.active_color = layer
    scene.cycles.samples = args.samples
    bpy.ops.object.bake(type="COMBINED", target="VERTEX_COLORS",
                        pass_filter={"DIRECT", "INDIRECT", "DIFFUSE", "TRANSMISSION", "EMIT"})
    colours = np.empty(len(layer.data)*4, np.float32)
    layer.data.foreach_get("color", colours)
    np.save(args.out/"strokes.npy", colours.reshape(-1, 4)[:, :3])
    print("BAKED strokes", colours.reshape(-1, 4)[:, :3].max(), flush=True)
