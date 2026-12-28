"""Turns the linear renders into pictures: fog by distance, glow round the bright sky, film-like grading.

PY=/Applications/Blender.app/Contents/Resources/4.1/python/bin/python3.11
$PY develop.py work/out/0_0.exr picture.png"""
from pathlib import Path
import sys

import numpy as np
import OpenImageIO as oiio
import PyOpenColorIO as ocio

CONFIG = "/Applications/Blender.app/Contents/Resources/4.1/datafiles/colormanagement/config.ocio"
FOG, FOG_NEAR = .038, 6.2             # density per metre, and where it starts
FOG_COLOUR = np.array([.56, .70, .67], np.float32)*.42
SKY = 3.2                             # gaps in the canopy, against the fog
EXPOSURE = .62


def read(path, mist=False):
    im = oiio.ImageInput.open(str(path))
    spec = im.spec()
    names = list(spec.channelnames)
    data = im.read_image("float").reshape(spec.height, spec.width, -1)
    im.close()
    pick = lambda end: next((i for i, n in enumerate(names) if n.endswith(end)), None)
    rgb = data[..., [pick("Combined.R"), pick("Combined.G"), pick("Combined.B")]]
    m = pick("Mist.Z")
    got = np.maximum(rgb, 0), data[..., pick("Depth.Z")]
    return (*got, None if m is None else data[..., m]*45) if mist else got


def blur(a, k):
    for _ in range(3):
        for ax in (0, 1):
            p = np.concatenate([np.repeat(a.take([0], ax), k+1, ax), a, np.repeat(a.take([-1], ax), k, ax)], ax)
            c = np.cumsum(p, ax, dtype=np.float64)
            n = a.shape[ax]
            a = ((c.take(range(2*k+1, 2*k+1+n), ax) - c.take(range(0, n), ax))/(2*k+1)).astype(np.float32)
    return a


def fogged(rgb, z, far=None, top=1., bottom=0.):
    """far: distance averaged over each pixel (the final renders have it). top, bottom: where this picture sits in the whole one."""
    h, w = z.shape
    up = np.linspace(top, bottom, h, dtype=np.float32)[:, None]
    k = 1-np.exp(-FOG*np.maximum(np.minimum(z if far is None else far, 45)-FOG_NEAR, 0)*(.75+.6*up))
    air = FOG_COLOUR*(.30 + 1.15*up**1.5)[..., None]
    # Depth has one value per pixel, so twigs against the sky would get all of the fog or none of it. Share it out among the
    # distant neighbours; the bike, rider and near rock keep their own.
    beyond = (z > FOG_NEAR+1).astype(np.float32)[..., None]
    share = lambda q: q + beyond*(blur(q*beyond, 1)/np.maximum(blur(beyond, 1), 1e-3) - q)
    air = air*(1 + (SKY-1)*share((z > 200).astype(np.float32)[..., None]))
    k = share(k[..., None]) if far is None else k[..., None]
    return rgb*(1-k) + air*k


def ferny(rgb):
    """Spring greens towards the deep blue-green of a wet cedar forest."""
    r, g, b = np.moveaxis(rgb, -1, 0)
    # yellow-green only: teal paint and brakes have more blue than red
    k = np.clip((g-b)/(g+1e-6)*1.6 - .35, 0, 1)*np.clip((g-r)/(g+1e-6)*5 + .3, 0, 1)
    l = (r*.25 + g*.65 + b*.1)
    deep = np.stack([l*.62, l*.98, l*.42], -1)*.82
    return rgb + (deep-rgb)*(k*.55)[..., None]


def halo(rgb):
    w = rgb.shape[1]
    small = np.minimum(rgb, 3)
    return blur(small, max(1, w//90))*.08 + blur(small, max(1, w//22))*.06


def glow(rgb, light=None):
    return rgb*.86 + (halo(rgb) if light is None else light)


def enlarge(a, h, w, left, right, bottom, top):
    """Part of a picture, resized smoothly. The edges are 0 to 1 across and up the whole picture."""
    H, W = a.shape[:2]
    y = np.clip((1-top + (top-bottom)*(np.arange(h)+.5)/h)*H-.5, 0, H-1.001)
    x = np.clip((left + (right-left)*(np.arange(w)+.5)/w)*W-.5, 0, W-1.001)
    j, i = y.astype(int), x.astype(int)
    v, u = (y-j).astype(np.float32)[:, None, None], (x-i).astype(np.float32)[None, :, None]
    row = a[j]*(1-v) + a[j+1]*v
    return row[:, i]*(1-u) + row[:, i+1]*u


def grade(rgb, look="AgX - Medium High Contrast"):
    c = ocio.Config.CreateFromFile(CONFIG)
    t = ocio.DisplayViewTransform(src=c.getColorSpace("Linear Rec.709").getName(), display="sRGB", view="AgX")
    v = ocio.LegacyViewingPipeline()
    v.setDisplayViewTransform(t)
    if look:
        v.setLooksOverrideEnabled(True)
        v.setLooksOverride(look)
    p = v.getProcessor(c).getDefaultCPUProcessor()
    out = np.ascontiguousarray(rgb, np.float32).copy()
    p.applyRGB(out)
    return np.clip(out, 0, 1)


def finish(out):
    """A little sharpening, warmth in the greens, and fine grain."""
    out = np.clip(out + (out-blur(out, 1))*.35, 0, 1)
    g = out.mean(-1, keepdims=True)
    out = g + (out-g)*1.12
    rng = np.random.default_rng(1)
    return np.clip(out + rng.normal(0, .010, out.shape[:2]+(1,)), 0, 1)


def save(path, a, quality=92):
    a8 = (np.clip(a, 0, 1)*255+.5).astype(np.uint8)
    spec = oiio.ImageSpec(a8.shape[1], a8.shape[0], a8.shape[2], "uint8")
    spec.attribute("CompressionQuality", quality)
    o = oiio.ImageOutput.create(str(path))
    o.open(str(path), spec)
    o.write_image(np.ascontiguousarray(a8))
    o.close()


if __name__ == "__main__":
    for src, dst in zip(sys.argv[1::2], sys.argv[2::2]):
        rgb, z = read(src)
        save(dst, finish(grade(glow(fogged(ferny(rgb*EXPOSURE), z)))))
        print(dst)
