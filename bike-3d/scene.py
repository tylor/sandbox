"""Puts the bike and rider together. The scene's shape is set by the numbers here."""
import math
from pathlib import Path
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE/"bike"), str(HERE/"rider")]
import bike
import kit
import rider

PITCH = 31.          # nose down, degrees
HEEL = (-28, -10)    # left (back) and right (front) foot, degrees; minus is heel up
GROUND = (25, 23)    # slope of the rock under the back and front tyre, degrees; forest.py lays the ground to match
# The stance is measured from Tylor's own photos on steep rolls (references/ladder.jpg, roll.png): hips high, long flat back, arms reaching down.
BIKE = dict(fork=.085, rear=.080, steer=2, crank=-PITCH+186, pedals=(-PITCH-HEEL[0], -PITCH-HEEL[1]), post=.165, wheels=(14, 40))
RIDER = dict(hips=(.345, 0, .52), lean=(55, 63, 72, 80, 85, 85), neck=(77, 65, 52), head=34, head_turn=5,
             elbow_out=1.1, elbow_up=.25, knee_out=(.30, .30), heel=HEEL)


def bike_and_rider(cloth=True, only=None):
    """Returns the root empty. The world origin is the rear axle, x is where the bike is heading."""
    c = bpy.data.collections.new("Knolly Chilcotin")
    bpy.context.scene.collection.children.link(c)
    rig = bike.build(c)
    rig.pose(**BIKE)
    turn = Matrix.Rotation(math.radians(PITCH), 4, "Y") @ Matrix.Translation(-rig.contact["rear"])
    e = bpy.data.objects.new("bike place", None)
    c.objects.link(e)
    rig.g["frame"].parent = e
    e.matrix_world = turn
    bpy.context.view_layer.update()
    for tag, at, wheel, ground in (("rear", bike.REAR, "rwheel", GROUND[0]), ("front", bike.FRONT, "fwheel", GROUND[1])):
        a = math.radians(ground)
        spun = (turn @ rig.now["bike "+wheel]).to_3x3()
        bike.flatten(rig, tag, at, wheel, spun.inverted() @ Vector((-math.sin(a), 0, -math.cos(a))))
    k = rig.contact
    grips = [np.array(turn @ p) for p in k["grips"]]
    levers = [[np.array(turn @ p) for p in q] for q in k["levers"]]
    feet = [np.array(turn @ (k[s] + Vector((0, y*.052, 0)))) for s, y in (("left", 1), ("right", -1))]
    r = bpy.data.collections.new("Rider")
    bpy.context.scene.collection.children.link(r)
    info = rider.build(r, dict(grips=grips, bar=grips[0]-grips[1], pedals=feet, levers=levers), RIDER, cloth, only)
    return dict(rig=rig, turn=turn, front=turn @ k["front"], info=info, rider=r, bike=c)
