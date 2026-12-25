"""Pack the bakes for the browser: one Draco GLB, WebP sheets and scene.json.

    blender -b prepared.blend --python pack.py -- bake_dir street_dir out_dir
"""
import json
from pathlib import Path
import re
import subprocess
import sys

import bpy
import numpy as np

bakes, street, out = (Path(p) for p in sys.argv[sys.argv.index("--")+1:][:3])
out.mkdir(parents=True, exist_ok=True)
scene = bpy.context.scene
info = {"sheets": {}, "leaves": {}}
rng = np.random.default_rng(1)


def load(path):
    image = bpy.data.images.load(str(path))
    w, h = image.size
    pixels = np.empty(w*h*4, np.float32)
    image.pixels.foreach_get(pixels)
    bpy.data.images.remove(image)
    return pixels.reshape(h, w, 4)


def webp(pixels, name, quality, alpha=None, root=False):
    """Scene-linear light to 8 bits: divide by a peak, sRGB curve, a little dither.

    With root, the square root is stored and the viewer squares it again. One sheet can hold a
    bright lamp and black cloth, and without this the cloth gets a few steps and turns to blocks."""
    lit = pixels.max(-1)
    peak = float(np.percentile(lit[lit > 0], 99.97))
    v = np.clip(pixels/peak, 0, 1)
    v = np.sqrt(v) if root else v
    v = np.where(v <= .0031308, v*12.92, 1.055*v**(1/2.4)-.055)
    v = np.clip(v+(rng.random(v.shape, np.float32)-.5)/255, 0, 1)
    h, w = v.shape[:2]
    rgba = np.dstack([v, np.ones((h, w)) if alpha is None else alpha]).astype(np.float32)
    image = bpy.data.images.new(name, w, h, alpha=alpha is not None)
    image.alpha_mode = "CHANNEL_PACKED"
    image.colorspace_settings.name = "Non-Color"
    image.pixels.foreach_set(rgba.ravel())
    png = out/f"{name}.png"
    image.filepath_raw, image.file_format = str(png), "PNG"
    image.save()
    bpy.data.images.remove(image)
    subprocess.run(["cwebp", "-quiet", "-m", "6", "-q", str(quality), "-sharp_yuv", str(png), "-o", str(out/f"{name}.webp")], check=True)
    png.unlink()
    return round(peak, 4)


for path in sorted(p for p in bakes.glob("*.npy") if not p.stem.startswith(("strokes", "cutout"))):
    info["sheets"][path.stem] = {"peak": webp(np.load(path).astype(np.float32), path.stem, 90, root=True)}
    subprocess.run(["cwebp", "-quiet", "-q", "80", str(bakes/f"{path.stem}-rough.png"), "-o", str(out/f"{path.stem}-rough.webp")], check=True)
back = load(street/"street-back.exr")
front = load(street/"street-front.exr")
alpha = np.clip(front[..., 3], 0, 1)
plain = front[..., :3]/np.maximum(alpha, .004)[..., None]
info["street"] = dict(json.load(open(street/"street.json")),
                      backPeak=webp(np.minimum(back[..., :3], 24), "street-back", 88),
                      frontPeak=webp(np.where(alpha[..., None] > .004, np.minimum(plain, 6), 0), "street-front", 88, alpha))


def simple(name, colour=(0, 0, 0), metal=0, rough=.5):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    node = mat.node_tree.nodes["Principled BSDF"]
    node.inputs["Base Color"].default_value = (*colour, 1)
    node.inputs["Metallic"].default_value, node.inputs["Roughness"].default_value = metal, rough
    return mat


def value(node, socket, fallback):
    s = node.inputs[socket]
    return fallback if s.is_linked else s.default_value


keep = [o for o in scene.objects if o.get("bake") is not None and o.name != "hidden"]
for obj in keep:
    mesh = obj.data
    if obj["bake"]:
        mesh.uv_layers.remove(mesh.uv_layers["UVMap"])
        for name in [u.name for u in mesh.uv_layers if u.name != "Bake"]:
            mesh.uv_layers.remove(mesh.uv_layers[name])
        mesh.materials.clear()
        mesh.materials.append(simple("bake"))
        mesh.polygons.foreach_set("material_index", np.zeros(len(mesh.polygons), np.int32))
    elif obj.name.split("-")[0] in ("metal", "glass", "bulb"):
        merged = {}
        for slot in obj.material_slots:
            node = next((n for n in slot.material.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
            colour = tuple(value(node, "Base Color", (.18, .2, .23, 1)))[:3] if node else (0, 0, 0)
            rough = value(node, "Roughness", .35) if node else .02
            tag = re.sub(r"\.\d+$", "", slot.material.name) if obj.name.startswith("glass") else obj.name.split("-")[0]
            key = tag, tuple(round(c, 2) for c in colour), round(rough, 2)
            if key not in merged:
                merged[key] = simple(tag, colour, obj.name.startswith("metal"), rough)
            slot.material = merged[key]
        for u in list(mesh.uv_layers):
            mesh.uv_layers.remove(u)
    elif obj.name.startswith("strokes"):
        # Samples on such thin tubes often start inside them, so light each
        # material evenly with the brighter of its samples.
        colours = np.load(bakes/f"{obj.name}.npy")
        slots = np.empty(len(mesh.polygons), np.int32)
        mesh.polygons.foreach_get("material_index", slots)
        totals = np.empty(len(mesh.polygons), np.int32)
        mesh.polygons.foreach_get("loop_total", totals)
        corner = np.repeat(slots, totals)
        for i, slot in enumerate(obj.material_slots):
            mine = corner == i
            if mine.any():
                node = next(n for n in slot.material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
                own = np.maximum(np.array(value(node, "Base Color", (.5, .5, .5, 1))[:3]), .004)
                light = np.clip(np.percentile(colours[mine]/own, 80, axis=0), .15, 1.2)
                slot.material = simple("strokes", own*light)
        for u in list(mesh.uv_layers):
            mesh.uv_layers.remove(u)
    elif obj.name.startswith("cutout"):
        # Colours in a GLB stop at 1, so the brightest value travels separately.
        light = np.load(bakes/f"{obj.name}.npy")
        peak = float(np.percentile(light, 99.5))
        info["leaves"][obj.name] = round(peak, 4)
        for layer in list(mesh.color_attributes):
            mesh.color_attributes.remove(layer)
        layer = mesh.color_attributes.new("Light", "FLOAT_COLOR", "POINT")
        layer.data.foreach_set("color", np.column_stack([np.clip(light/peak, 0, 1), np.ones(len(light))]).astype(np.float32).ravel())
        mesh.color_attributes.active_color = layer
        mesh.color_attributes.render_color_index = 0
        for slot in obj.material_slots:
            node = next(n for n in slot.material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
            picture = node.inputs["Base Color"].links[0].from_node.image
            mat = simple("leaves "+picture.name)
            tree = mat.node_tree
            tex = tree.nodes.new("ShaderNodeTexImage")
            tex.image = picture
            # The exporter only writes mesh colours that the material uses.
            lit, mix = tree.nodes.new("ShaderNodeVertexColor"), tree.nodes.new("ShaderNodeMix")
            lit.layer_name = "Light"
            mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
            mix.inputs["Factor"].default_value = 1
            tree.links.new(tex.outputs[0], mix.inputs[6])
            tree.links.new(lit.outputs[0], mix.inputs[7])
            tree.links.new(mix.outputs[2], tree.nodes["Principled BSDF"].inputs["Base Color"])
            tree.links.new(tex.outputs[1], tree.nodes["Principled BSDF"].inputs["Alpha"])
            mat.blend_method = "CLIP"
            slot.material = mat
    elif obj.name.startswith("decal"):
        for slot in obj.material_slots:
            picture = next(n.image for n in slot.material.node_tree.nodes if n.type == "TEX_IMAGE")
            mat = simple(slot.material.name)
            tree = mat.node_tree
            tex = tree.nodes.new("ShaderNodeTexImage")
            tex.image = picture
            tree.links.new(tex.outputs[0], tree.nodes["Principled BSDF"].inputs["Base Color"])
            tree.links.new(tex.outputs[1], tree.nodes["Principled BSDF"].inputs["Alpha"])
            mat.blend_method = "BLEND"
            slot.material = mat
bpy.ops.object.select_all(action="DESELECT")
for obj in keep:
    obj.hide_render = False
    obj.select_set(True)
bpy.ops.export_scene.gltf(filepath=str(out/"room.glb"), use_selection=True, export_format="GLB", export_yup=True,
                          export_apply=False, export_animations=False, export_cameras=False, export_lights=False,
                          export_image_format="WEBP", export_image_quality=85, export_texcoords=True, export_normals=True,
                          export_colors=True, export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
                          export_draco_position_quantization=15, export_draco_texcoord_quantization=14,
                          export_draco_normal_quantization=10, export_draco_color_quantization=10)
json.dump(info, open(out/"scene.json", "w"), indent=1)
for f in sorted(out.iterdir()):
    print("PACKED", f.name, f"{f.stat().st_size/1e6:.2f} MB")
