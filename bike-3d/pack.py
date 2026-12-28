"""Packs rendered views for the web viewer: picture, depth and camera for each, plus places where rain lands.

$PY pack.py work/draft viewer/scene"""
import json
import time
from pathlib import Path
import sys

import numpy as np
import develop as dev

src, dst = map(Path, sys.argv[1:3])
dst.mkdir(parents=True, exist_ok=True)
for old in list(dst.glob("*.jpg")) + list(dst.glob("*.png")):
    old.unlink()


def picture(name, linear, z):
    pic = dev.grade(linear)
    pic = np.clip(pic + (pic-dev.blur(pic, 1))*.35, 0, 1)
    g = pic.mean(-1, keepdims=True)
    dev.save(dst/f"{name}.jpg", g + (pic-g)*1.12, 90)
    # depth as 1/z, 16 bits over two channels
    q = np.round(np.clip(1/np.maximum(z, 1), 0, 1)*65535).astype(np.uint32)
    dev.save(dst/f"{name}.png", np.stack([q >> 8, q & 255, q*0], -1).astype(np.float32)/255)


files = [(*map(float, p.stem.split("_")), p) for p in src.glob("*.exr") if not p.stem.startswith("close") and not p.stem.endswith(".near")]
views, land = [], []
ups = sorted({f[1] for f in files})
for i, (side, up, p) in enumerate(sorted(files, key=lambda f: (f[1], f[0]))):
    meta = json.loads(p.with_suffix(".json").read_text())
    rgb, z, far = dev.read(p, True)
    base = dev.fogged(dev.ferny(rgb*dev.EXPOSURE), z, far)
    light = dev.halo(base)
    picture(i, dev.glow(base, light), z)
    if "near" in meta:                                   # the bike and rider again, twice as sharp
        l, r, lo, hi = meta["near"]
        rgb, zn, far = dev.read(p.with_suffix(".near.exr"), True)
        near = dev.fogged(dev.ferny(rgb*dev.EXPOSURE), zn, far, hi, lo)
        picture(f"{i}.near", dev.glow(near, dev.enlarge(light, *zn.shape, l, r, lo, hi)), zn)
    M = np.array(meta["matrix"])
    views.append(dict(side=side, up=up, matrix=M.round(6).tolist(), angle=meta["angle"], size=meta["size"], **({"near": meta["near"]} if "near" in meta else {})))
    if side in (-6, 0, 6) and up == ups[len(ups)//2]:
        h, w = z.shape
        f = w/2/np.tan(meta["angle"]/2)
        X, Y = np.meshgrid(np.arange(w)+.5-w/2, h/2-np.arange(h)-.5)
        cam = np.stack([X/f*z, Y/f*z, -z], -1)
        P = cam @ M[:3, :3].T + M[:3, 3]
        n = np.cross(P[1:-1, 2:]-P[1:-1, :-2], P[:-2, 1:-1]-P[2:, 1:-1])
        n /= np.linalg.norm(n, axis=-1, keepdims=True)+1e-9
        zi = z[1:-1, 1:-1]
        flat = np.abs(z[1:-1, 2:]-z[1:-1, :-2]) + np.abs(z[2:, 1:-1]-z[:-2, 1:-1]) < .05*zi
        ok = np.flatnonzero((n[..., 2] > .45) & flat & (zi < 6))
        pick = np.random.default_rng(i).choice(ok, min(2200, len(ok)), replace=False)
        land.append(np.concatenate([P[1:-1, 1:-1].reshape(-1, 3)[pick], n.reshape(-1, 3)[pick]], 1))
(dst/"scene.json").write_text(json.dumps(dict(stamp=int(time.time()), views=views, pivot=[.56, 0, -.12], land=np.concatenate(land).round(3).tolist())))
print(len(views), "views", round(sum(f.stat().st_size for f in dst.iterdir())/1e6, 1), "MB")
