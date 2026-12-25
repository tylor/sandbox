"""Rooms of the office in Blender metres (y is minus the plan's z), shared by the bake steps."""
import json
from pathlib import Path

from mathutils import Vector

# Floor rectangles: x0, y0, x1, y1. The lounge belongs to the main room.
ZONES = {
    "board": [(5.56, -3.4, 10.42, .02)],
    "sublet": [(-2.5, -4.3, 0, .03)],
    "main": [(0, -4.3, 5.56, .02), (.97, .02, 3.73, 1.06)],
    "hall": [(3.73, .02, 10.4, 1.25)],
    "kitchen": [(-.7, .03, .97, 1.06), (-.7, 1.06, 1.4, 4.5)],
}
CUTS = [(0, v) for v in (0, .97, 1.33, 3.73, 5.0, 5.56, 9.38, 10.25)] + [(1, v) for v in (-4.15, -3.4, -3.25, .02, 1.03, 1.06)]
# Sheet sizes in pixels.
SIZES = {(z, p): 4096 for z in ("board", "main") for p in ("floor", "shell", "close", "furniture")}
SIZES |= {("sublet", "furniture"): 4096, ("kitchen", "furniture"): 4096, ("main", "seats"): 4096, ("main", "lounge"): 4096}
SIZES |= {(z, "glow"): 1024 for z in ZONES}
SIZES["main", "shell"] = 2048                       # plain paint
SHEETS = ("furniture", "seats", "lounge")


def sheet(room, p):
    """The main room holds too much furniture for one sheet, so it is shared by area."""
    if room != "main":
        return "furniture"
    return "lounge" if p[1] > -1.35 else "furniture" if p[0] < 2.6 else "seats"


def zone(p):
    if not -.2 <= p[2] <= 2.78:
        return None
    return next((n for n, rs in ZONES.items() if any(a <= p[0] <= c and b <= p[1] <= d for a, b, c, d in rs)), None)


def eyes(path=None, gap=.62):
    """Spots spread over the walkable floor, at low, standing and raised heights."""
    m = json.load(open(path or Path(__file__).parent/"scene/walk.json"))
    free = []
    for j, row in enumerate(m["rows"]):
        i, on = 0, False
        for run in row:
            if on:
                free += [(m["x"]+k*m["step"], m["z"]+j*m["step"]) for k in range(i, i+run)]
            i += run
            on = not on
    out = []
    for x, z in free:
        if all((x-a)**2+(z-b)**2 > gap*gap for a, b in out):
            out.append((x, z))
    # Walk limits sit 15 cm off the furniture, so edges count as well as middles.
    return [Vector((x, -z, (1.55, 1.0, 2.2)[k % 3])) for k, (x, z) in enumerate(out)]
