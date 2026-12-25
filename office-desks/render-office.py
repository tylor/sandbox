"""Render a first-person GLB from the planner with Blender Cycles.

python3 fetch-assets.py                                   (once)
blender -b --factory-startup --python render-office.py -- office-hall.glb --time golden

--time day | golden | evening picks the sun, street and lamps.
--draft renders a quick, small preview.
Pass several GLBs of one layout to render all their cameras in a single run.
Keep flintan.py, realism.py and assets/ next to this script. By default only the main desk chairs
are upgraded. Use --chairs all to include Crystal and Kenton, or
--chairs original to keep the planner models.
"""
import argparse
import json
import math
import os
from pathlib import Path
import re
import runpy
import struct
import sys

import bpy
from mathutils import Matrix, Quaternion, Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import lived_in
import realism
import sophie


def camera_settings(path):
    """Field of view, aspect and pose of the camera saved in a planner GLB."""
    if path.suffix == ".json":
        return camera_pose(json.loads(path.read_text()))
    # Use the original vertical FOV, including the planner's scroll zoom.
    with path.open("rb") as stream:
        magic, version, _, length, chunk = struct.unpack("<4sIII4s", stream.read(20))
        if (magic, version, chunk) != (b"glTF", 2, b"JSON"):
            raise ValueError("Choose a GLB exported from the office planner.")
        data = json.loads(stream.read(length))
    return dict(camera_pose(data), layout=layout_key(data))


def camera_pose(data):
    node = next(n for n in data["nodes"] if "camera" in n)
    if "matrix" in node:
        m = node["matrix"]
        pose = Matrix([m[i::4] for i in range(4)])
    else:
        x, y, z, w = node.get("rotation", (0, 0, 0, 1))
        pose = Matrix.Translation(node.get("translation", (0, 0, 0))) @ Quaternion((w, x, y, z)).to_matrix().to_4x4()
    # glTF is Y up, Blender is Z up. Their cameras both look along local -Z.
    pose = Matrix.Rotation(math.pi/2, 4, "X") @ pose
    return dict(data["cameras"][0]["perspective"], pose=pose)


def lowered(view, eye, pitch):
    """The same spot and heading from another eye height (m) and tilt (degrees)."""
    pose = view["pose"]
    spot, ahead = pose.to_translation(), -pose.col[2].xyz
    if eye is not None:
        spot.z = eye
    if pitch is not None:
        flat = Vector((ahead.x, ahead.y, 0)).normalized()
        a = math.radians(pitch)
        ahead = flat*math.cos(a) + Vector((0, 0, math.sin(a)))
    return dict(view, pose=Matrix.Translation(spot) @ ahead.to_track_quat("-Z", "Y").to_matrix().to_4x4())


def layout_key(data):
    """Furniture names and positions, to spot GLBs from different layouts."""
    return sorted((n["name"], *(round(v) for v in n.get("translation", (0, 0, 0))))
                  for n in data["nodes"] if re.fullmatch(r"d\d+|sofa|extra|rug|crystal|kenton|table", n.get("name", "")))


def legacy_chair(group):
    """Identify the unlabelled chair under a desk in earlier planner exports."""
    children = group.children
    if len(children) != 13:
        return False
    spokes = [c for c in children if c.type == "EMPTY" and len(c.children) == 2]
    centres = {tuple(round(x, 2) for x in c.location) for c in children if c.type == "MESH"}
    return len(spokes) == 5 and {(0, 0, 46), (0, 22, 68)} <= centres


def replace_chairs(scene, mode):
    if mode == "original":
        return
    anchors = []
    for desk in scene.objects:
        if desk.type != "EMPTY":
            continue
        if not re.fullmatch(r"d[0-9]+", desk.name):
            if mode != "all" or desk.name not in ("crystal", "kenton"):
                continue
        for child in desk.children:
            if child.type == "EMPTY" and (child.name == "DeskChair-" + desk.name or legacy_chair(child)):
                anchors.append(child)
                break
    if not anchors:
        print("No planner desk chairs found. Keeping the imported furniture.")
        return

    mesh = runpy.run_path(str(Path(__file__).with_name("flintan.py")))["chair_mesh"]()
    # Keep each local transform and the parent desk's centimetre-to-metre scale.
    bpy.data.batch_remove(ids=[part for anchor in anchors for part in anchor.children_recursive])
    for anchor in anchors:
        desk_id = anchor.parent.name
        anchor.name = "DeskChair-" + desk_id
        obj = bpy.data.objects.new("FLINTAN · " + desk_id, mesh)
        scene.collection.objects.link(obj)
        obj.parent = anchor
    print(f"Substituted {len(anchors)} FLINTAN chairs at {', '.join(a.parent.name for a in anchors)}", flush=True)


def use_gpu(scene):
    """Render on Metal, CUDA/OptiX or HIP when present, otherwise the CPU."""
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for backend in ("METAL", "OPTIX", "CUDA", "HIP"):
        try:
            prefs.compute_device_type = backend
        except TypeError:
            continue
        prefs.get_devices()
        devices = [d for d in prefs.devices if d.type == backend]
        if devices:
            for device in prefs.devices:
                device.use = device.type == backend
            scene.cycles.device = "GPU"
            return devices[0].name
    return "CPU"


def meter(scene, output):
    """Expose like a phone camera: probe a tiny render, then set the exposure."""
    settings, view = scene.render, scene.view_settings
    keep = settings.resolution_percentage, scene.cycles.samples, settings.filepath
    settings.resolution_percentage = max(5, round(16000/settings.resolution_x))
    scene.cycles.samples = 48
    settings.image_settings.file_format = "OPEN_EXR"
    probe = output.with_name(output.stem + ".probe.exr")
    settings.filepath = str(probe)
    bpy.ops.render.render(write_still=True)
    image = bpy.data.images.load(str(probe))
    px = list(image.pixels)
    # Weight towards the middle so a bright window doesn't black out the room.
    w, h = image.size
    logs = []
    for y in range(h):
        for x in range(w):
            i = 4*(y*w + x)
            lum = .2126*px[i] + .7152*px[i+1] + .0722*px[i+2]
            weight = 1.3 - abs(2*x/w - 1)*.5 - abs(2*y/h - 1)*.5
            logs.append((math.log2(max(lum, 1e-4)), weight))
    logs.sort()
    logs = logs[len(logs)//20: -len(logs)//10]
    mean = sum(v*w for v, w in logs)/sum(w for _, w in logs)
    bpy.data.images.remove(image)
    probe.unlink()
    settings.image_settings.file_format = "PNG"
    settings.resolution_percentage, scene.cycles.samples, settings.filepath = keep
    view.exposure = max(-5, min(6, math.log2(.17) - mean))
    print(f"Metered exposure {view.exposure:+.2f} EV", flush=True)


def shot_camera(view, shot):
    """The exact camera of a picture framed in the planner, on a full-frame sensor."""
    m, half = shot["camera"]["m"], math.tan(math.radians(shot["camera"]["fov"])/2)
    pose = Matrix.Rotation(math.pi/2, 4, "X") @ Matrix([m[i::4] for i in range(4)])
    height = 36*shot["height"]/max(shot["width"], shot["height"])
    return dict(view, pose=pose, yfov=2*math.atan(half), aspectRatio=shot["width"]/shot["height"],
                sensor=height, shift=shot["shift"]/2/half)


def lens(scene, blur, fstop=4, exact=False):
    """Bloom around windows and lanterns, a little distortion and vignette."""
    scene.use_nodes = True
    tree = scene.node_tree
    tree.nodes.clear()
    layers = tree.nodes.new("CompositorNodeRLayers")
    glare = tree.nodes.new("CompositorNodeGlare")
    glare.glare_type, glare.quality, glare.mix = "FOG_GLOW", "MEDIUM", -.86
    glare.threshold, glare.size = 2.5, 8
    distort = tree.nodes.new("CompositorNodeLensdist")
    distort.use_fit = True
    distort.inputs[1].default_value = 0 if exact else .012
    distort.inputs[2].default_value = .004
    out = tree.nodes.new("CompositorNodeComposite")
    tree.links.new(layers.outputs["Image"], glare.inputs[0])
    tree.links.new(glare.outputs[0], distort.inputs[0])
    tree.links.new(distort.outputs[0], out.inputs[0])
    if blur:
        camera = scene.camera.data
        camera.dof.use_dof = True
        camera.dof.focus_distance = blur
        camera.dof.aperture_fstop = fstop


def main():
    if not bpy.app.background:
        raise RuntimeError("Run this script in Blender background mode (-b).")
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("glb", type=Path, nargs="+")
    parser.add_argument("--width", type=int, default=1920)
    parser.add_argument("--samples", type=int, default=256, help="Upper limit; clean areas stop early")
    parser.add_argument("--tidy", action="store_true", help="skip the throw, coats, papers and cables")
    parser.add_argument("--sophie", action="store_true", help="add the office dog")
    parser.add_argument("--cameras", type=Path, nargs="+", help="render one GLB from these saved cameras (.json or .glb)")
    parser.add_argument("--eye", type=float, help="camera height in metres")
    parser.add_argument("--pitch", type=float, help="camera tilt in degrees, negative looks down")
    parser.add_argument("--time", choices=sorted(realism.MOODS), default="day")
    parser.add_argument("--draft", action="store_true", help="720 px wide, 64 samples")
    parser.add_argument("--exposure", type=float, help="Fixed EV instead of metering")
    parser.add_argument("--ev", type=float, default=0, help="Adjust the metered exposure")
    parser.add_argument("--focus", type=float, default=0, help="Focus distance in metres, for shallow depth of field")
    parser.add_argument("--fstop", type=float, default=4, help="Aperture for --focus")
    parser.add_argument("--shot", type=Path, help="A picture framed in the planner, as JSON from the render server")
    parser.add_argument("--output", type=Path, help="A folder, or a PNG when rendering one GLB")
    parser.add_argument("--overwrite", action="store_true")
    parser.add_argument("--chairs", choices=("flintan", "all", "original"), default="flintan",
                        help="Use FLINTAN for main desks (default), all desks, or keep original chairs")
    parser.add_argument("--blend", action="store_true", help="Also save a packed Blender project")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1:])
    if args.draft:
        args.width, args.samples = 720, 64
    if not (128 <= args.width <= 8192 and 1 <= args.samples <= 8192):
        parser.error("Use a width of 128–8192 and 1–8192 samples.")
    single = args.output and args.output.suffix.lower() == ".png"
    if single and len(args.glb) > 1:
        parser.error("Give --output a folder when rendering several GLBs.")
    jobs = []
    for path in args.glb:
        glb = path.resolve()
        output = args.output if single else (args.output or glb.parent)/f"{glb.stem}-{args.time}.png"
        jobs.append((glb, output.resolve(), camera_settings(glb)))
    if args.cameras:
        if len(jobs) > 1 or single:
            parser.error("--cameras takes one GLB and an --output folder.")
        glb, output, first = jobs[0]
        jobs = [(glb, output.with_name(f"{glb.stem.rsplit('-', 1)[0]}-{path.stem}-{args.time}.png"),
                 dict(camera_settings(path.resolve()), layout=first["layout"])) for path in args.cameras]
    shot = json.loads(args.shot.read_text()) if args.shot else None
    if shot:
        jobs = [(glb, output, shot_camera(view, shot)) for glb, output, view in jobs]
    if args.eye is not None or args.pitch is not None:
        jobs = [(glb, output, lowered(view, args.eye, args.pitch)) for glb, output, view in jobs]
    used = [o for _, o, _ in jobs if o.exists()] + [o for _, o, _ in jobs[:1] if args.blend and o.with_suffix(".blend").exists()]
    if used and not args.overwrite:
        parser.error(f"{used[0].name} exists. Choose another --output, or pass --overwrite.")
    if any(view["layout"] != jobs[0][2]["layout"] for _, _, view in jobs):
        parser.error("These GLBs have different layouts. Render them separately.")
    if not realism.ASSETS.is_dir():
        parser.error("Run python3 fetch-assets.py first.")
    glb, output, view = jobs[0]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(glb))
    scene = bpy.context.scene
    scene.camera = next(o for o in scene.objects if o.type == "CAMERA")
    camera = scene.camera.data
    camera.sensor_fit = "VERTICAL"
    camera.clip_end = 500                      # the planner stops at 60 m, short of the sky
    camera.sensor_height = view.get("sensor", camera.sensor_height)
    camera.angle_y = view["yfov"]
    camera.shift_y = view.get("shift", 0)
    settings = scene.render
    settings.resolution_x = args.width
    settings.resolution_y = round(args.width / view["aspectRatio"])
    settings.resolution_percentage = 100
    settings.image_settings.file_format = "PNG"
    settings.image_settings.color_mode = "RGB"
    settings.engine = "CYCLES"
    settings.use_persistent_data = True
    cycles = scene.cycles
    cycles.samples = args.samples
    cycles.use_adaptive_sampling = True
    cycles.adaptive_threshold = .05 if args.draft else .03
    cycles.use_denoising = True
    cycles.denoiser = "OPENIMAGEDENOISE"
    cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    cycles.denoising_prefilter = "ACCURATE"
    cycles.max_bounces, cycles.diffuse_bounces, cycles.glossy_bounces = 10, 6, 4
    cycles.transparent_max_bounces = 16
    cycles.sample_clamp_indirect = 8
    cycles.caustics_reflective = cycles.caustics_refractive = False
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    print("Rendering on", use_gpu(scene), flush=True)

    realism.finishes(realism.MOODS[args.time]["paper"])
    replace_chairs(scene, args.chairs)
    bpy.context.view_layer.update()
    realism.books(scene)
    realism.sofas(scene)
    realism.lounge(scene)
    realism.meeting_chairs(scene)
    realism.yucca(scene)
    realism.succulent(scene)
    realism.rock(scene)
    realism.greenery(scene)
    realism.dog_bed(scene, args.draft)
    if not args.tidy:
        lived_in.build(scene)
    dog = sophie.build(scene, args.draft) if args.sophie else None
    realism.light_room(scene, args.time)
    lens(scene, args.focus, args.fstop, bool(shot))
    for index, (glb, output, view) in enumerate(jobs):
        output.parent.mkdir(parents=True, exist_ok=True)
        scene.camera.parent = None
        scene.camera.matrix_world = view["pose"]
        camera.angle_y = view["yfov"]
        settings.resolution_y = round(args.width / view["aspectRatio"])
        settings.filepath = str(output)
        if dog:
            sophie.stand(scene, dog, glb.stem.rsplit("-", 1)[-1])
        if shot and not index and os.environ.get("RENDER_TOOLS"):
            sys.path.append(os.environ["RENDER_TOOLS"])
            import camera_fx
            camera_fx.dress(scene, shot)
        if args.exposure is None:
            meter(scene, output)
            scene.view_settings.exposure += args.ev
        else:
            scene.view_settings.exposure = args.exposure
        if args.blend and not index:
            bpy.ops.file.pack_all()
            bpy.ops.wm.save_as_mainfile(filepath=str(output.with_suffix(".blend")))
        bpy.ops.render.render(write_still=True)


if __name__ == "__main__":
    main()
