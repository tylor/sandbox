"""Render one picture framed in the office planner. The render server runs this.

blender -b --factory-startup --python render-shot.py -- shot.json
"""
import json
from pathlib import Path
import runpy
import sys

path = sys.argv[sys.argv.index("--") + 1]
shot = json.load(open(path))
sys.argv = ["blender", "--", shot["glb"], "--shot", path, "--output", shot["out"], "--overwrite", "--time", shot["light"],
            "--width", str(shot["width"]), "--samples", str(shot["samples"]), f"--ev={shot['ev']}"]
if shot["fstop"]:
    sys.argv += ["--focus", str(shot["focus"]), "--fstop", str(shot["fstop"])]
runpy.run_path(str(Path(__file__).with_name("render-office.py")), run_name="__main__")
