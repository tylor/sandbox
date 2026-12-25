"""The flash and the turn of the camera during a long exposure. Both planners' render scripts call dress()."""
import math

import bpy
from mathutils import Euler, Vector


def dress(scene, shot):
    """Call once the camera is in place, before metering and rendering."""
    camera = scene.camera
    if shot.get("flash"):
        data = bpy.data.lights.new("Flash", "POINT")
        # Small, so the shadows are crisp. The page uses the same spot beside the lens.
        data.energy, data.color, data.shadow_soft_size = 420, (1, .97, .93), .012
        flash = bpy.data.objects.new("Flash", data)
        scene.collection.objects.link(flash)
        flash.location = camera.matrix_world @ Vector((.11, .13, 0))
    twist = {1: 1.6, 2: 4}.get(shot.get("motion"), 0)
    if twist:
        # Turn about the line of sight: the middle holds still and the edges streak.
        base = camera.matrix_world.to_quaternion()
        camera.rotation_mode = "QUATERNION"
        for frame, side in ((0, -1), (2, 1)):
            camera.rotation_quaternion = base @ Euler((0, 0, math.radians(twist)*side)).to_quaternion()
            camera.keyframe_insert("rotation_quaternion", frame=frame)
        for curve in camera.animation_data.action.fcurves:
            for key in curve.keyframe_points:
                key.interpolation = "LINEAR"
        scene.frame_set(1)
        scene.render.use_motion_blur, scene.render.motion_blur_shutter = True, 1
