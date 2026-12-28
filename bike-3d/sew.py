"""Simulates one garment for the current pose. Run it for both at once: sew.py -- jacket & sew.py -- pants"""
from pathlib import Path
import sys
import bpy
sys.path.insert(0, str(Path(__file__).resolve().parent))
bpy.ops.wm.read_factory_settings(use_empty=True)
import scene
scene.bike_and_rider(True, sys.argv[-1])
