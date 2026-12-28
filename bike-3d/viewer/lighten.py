"""Makes the lighter set of pictures the website uses (viewer/web) from the full one (viewer/scene, which stays on this computer).
Every other camera to the sides, WebP, and depth rounded to 12 bits. python3 viewer/lighten.py"""
from concurrent.futures import ProcessPoolExecutor
import json
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
SRC, DST = HERE/"scene", HERE/"web"


def one(job):
    old, new = job
    Image.open(SRC/f"{old}.jpg").save(DST/f"{new}.webp", quality=74, method=5)
    a = np.asarray(Image.open(SRC/f"{old}.png").convert("RGB")).astype(np.uint32)
    q = np.minimum(((a[..., 0]*256 + a[..., 1] + 8) >> 4) << 4, 65535)
    Image.fromarray(np.stack([q >> 8, q & 255, q*0], -1).astype(np.uint8)).save(DST/f"{new}.depth.webp", lossless=True, quality=80, method=4)


if __name__ == "__main__":
    DST.mkdir(exist_ok=True)
    scene = json.loads((SRC/"scene.json").read_text())
    keep = [i for i, v in enumerate(scene["views"]) if v["side"] % 4 == 0]
    jobs = [(f"{i}{part}", f"{n}{part}") for n, i in enumerate(keep) for part in ("", ".near")]
    with ProcessPoolExecutor(6) as pool:
        list(pool.map(one, jobs))
    scene["views"] = [scene["views"][i] for i in keep]
    (DST/"scene.json").write_text(json.dumps(dict(scene, kind=["webp", "depth.webp"])))
    print(len(keep), "views", round(sum(f.stat().st_size for f in DST.iterdir())/1e6, 1), "MB")
