"""Makes the live rig's pictures from the free (CC0) sky and ground in assets/, the decals, and a flat redrawing of the helmet's colours.

python3 rig/pictures.py ground plants decals helmet      (needs Pillow)
$PY rig/pictures.py sky                            ($PY is Blender's own Python, see README)"""
from pathlib import Path
import sys

import numpy as np

try:
    from PIL import Image, ImageFilter
except ImportError:                       # Blender's Python has no PIL, and only the sky is made there
    Image = None

HERE = Path(__file__).resolve().parent
ROOT, OUT = HERE.parent, HERE/"textures"
OUT.mkdir(exist_ok=True)


def sky():
    import OpenImageIO as oiio
    sys.path.insert(0, str(ROOT))
    import develop as dev
    im = oiio.ImageInput.open(str(ROOT/"assets/hdri/misty_pines.hdr"))
    a = im.read_image("float").reshape(im.spec().height, im.spec().width, -1)[..., :3]
    h, w = a.shape[:2]
    # light: small, kept above white in a square-root scale of 0 to 16
    s = a.reshape(64, h//64, 128, w//128, 3).mean((1, 3))
    dev.save(OUT/"light.png", np.sqrt(np.clip(s, 0, 16)/16))
    # what you see: colder, darker and foggier than the photo, in the mood of the still picture
    lum = a.mean(-1, keepdims=True)
    a = (a*.55 + lum*.45)*np.array([.80, 1.0, .95], np.float32)
    up = np.linspace(1, -1, h)[:, None, None]
    air = np.array([.44, .56, .54], np.float32)*np.clip(.62+.5*up, .2, 1.1)
    k = np.clip(.34+.30*np.exp(-(up/.22)**2), 0, 1)
    out = dev.grade(np.ascontiguousarray((a*(1-k)+air*k)*.42).astype(np.float32))
    dev.save(OUT/"sky.jpg", out, 82)


def plants():
    d = ROOT/"assets/models"
    im = Image.open(d/"fern_02/textures/fern_02_diff_2k.jpg").convert("RGB").resize((1024, 1024), Image.LANCZOS)
    im.putalpha(Image.open(d/"fern_02/textures/fern_02_alpha_2k.png").convert("L").resize((1024, 1024), Image.LANCZOS))
    im.save(OUT/"fern.webp", quality=78, exact=True)
    Image.open(d/"rock_moss_set_01/textures/rock_moss_set_01_diff_2k.jpg").convert("RGB").resize((1024, 1024), Image.LANCZOS).save(OUT/"stone.jpg", quality=80)


def ground():
    for name, short in (("forrest_ground_01", "floor"), ("mud_forest", "trail")):
        for kind in ("diff", "nor"):
            f = ROOT/f"assets/textures/{name}_{kind}.jpg"
            Image.open(f).convert("RGB").resize((1024, 1024), Image.LANCZOS).save(OUT/f"{short}-{kind}.jpg", quality=80 if kind == "diff" else 84, optimize=True)
    Image.open(ROOT/"assets/textures/japanese_cedar_bark_diff.jpg").convert("RGB").resize((512, 512), Image.LANCZOS).save(OUT/"bark.jpg", quality=78, optimize=True)


def decals():
    for f in sorted((ROOT/"bike/decals").glob("*.png")):
        if f.stem == "cyclery":
            continue
        im = Image.open(f)
        im = im.convert("RGB") if im.mode != "L" else im
        im.thumbnail((1024, 1024), Image.LANCZOS)
        im.save(OUT/f"{f.stem}.png", optimize=True)


def helmet():
    """Flat shapes in the helmet's own colours, rather than the photo itself."""
    inks = np.array([(20, 21, 23), (44, 48, 55), (68, 73, 84), (122, 116, 116), (212, 236, 62)], float)
    for part in ("shell", "visor"):
        im = Image.open(ROOT/f"rider/helmet-{part}.jpg").convert("RGB").resize((1024, 1024), Image.LANCZOS)
        a = np.asarray(im.filter(ImageFilter.MedianFilter(9)).filter(ImageFilter.GaussianBlur(3)), float)
        lime = (a[..., 1] - a[..., 2] > 60)
        lum = a.mean(-1)
        k = np.digitize(lum, (34, 62, 92))
        k[lime] = 4
        flat = Image.fromarray(k.astype(np.uint8)).filter(ImageFilter.ModeFilter(9))
        big = inks[np.asarray(flat)]
        Image.fromarray(big.astype(np.uint8)).filter(ImageFilter.GaussianBlur(.7)).save(OUT/f"helmet-{part}.jpg", quality=84, optimize=True)


for job in sys.argv[1:]:
    globals()[job]()
