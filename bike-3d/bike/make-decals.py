"""Cut the real logos out of the reference photos into black and white masks for the bike's decals."""
from pathlib import Path
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).parent
OUT = HERE / "decals"
listing = Image.open(next((HERE.parent / "references").glob("CleanShot*"))).convert("RGB")
K = listing.width / 2380  # traced coordinates are in a 2380 px wide copy
A = np.asarray(listing).astype(np.float32) / 255


def sample(x, y):
    x, y = x * K, y * K
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    a, b = (x - i)[..., None], (y - j)[..., None]
    g = lambda dj, di: A[np.clip(j + dj, 0, A.shape[0] - 1), np.clip(i + di, 0, A.shape[1] - 1)]
    return (g(0, 0)*(1-a) + g(0, 1)*a)*(1-b) + (g(1, 0)*(1-a) + g(1, 1)*a)*b


def strip(origin, angle, u0, u1, v0, v1, scale=8):
    """A straightened crop: u runs along `angle` (degrees, up is positive), v to its right."""
    c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    u, v = np.meshgrid(np.linspace(u0, u1, int((u1-u0)*scale)), np.linspace(v0, v1, int((v1-v0)*scale)))
    return sample(origin[0] + u*c + v*s, origin[1] - u*s + v*c)


def ring(cx, cy, r0, r1, a0, a1, inward, scale=6):
    """Text printed round a tyre, unrolled. Angles in degrees, clockwise from the top."""
    rm = (r0 + r1) / 2
    w = int(abs(math.radians(a1 - a0)) * rm * scale)
    a, r = np.meshgrid(np.radians(np.linspace(a0, a1, w)), np.linspace(r0, r1, int(abs(r1-r0)*scale)))
    return sample(cx + r*np.sin(a), cy - r*np.cos(a))


def mask(rgb, test, name, blur=5):
    m = Image.fromarray((np.clip(test(rgb), 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(blur))
    m = np.asarray(m).astype(np.float32) / 255
    m = np.clip((m - .5) * 7 + .5, 0, 1)
    Image.fromarray((m * 255).astype(np.uint8)).save(OUT / f"{name}.png")
    Image.fromarray((rgb * 255).astype(np.uint8)).save(OUT / f"_{name}.png")


lum = lambda p: p @ np.array([.3, .59, .11])
sat = lambda p: p.max(-1) - p.min(-1)
OUT.mkdir(exist_ok=True)
mask(ring(535, 998, 352, 318, 155, 196, 1), lambda p: (lum(p) - .42) * 5, "maxxis", 2.5)
mask(ring(535, 998, 356, 326, -39, -4, 0), lambda p: (lum(p) - .33) * 5, "minion", 1.5)


def shapes(name, size, polygons, holes=()):
    big = Image.new("L", (size[0]*2, size[1]*2))
    draw = ImageDraw.Draw(big)
    for group, fill in ((polygons, 255), (holes, 0)):
        for poly in group:
            draw.polygon([(x*2, y*2) for x, y in poly], fill=fill)
    big.resize(size, 3).save(OUT / f"{name}.png")


# Traced from the straightened crop of the down tube.
shapes("knolly", (1340, 200), [
    [(65, 32), (118, 32), (82, 160), (28, 160)], [(205, 20), (268, 14), (150, 114), (92, 122)],
    [(95, 122), (150, 108), (250, 188), (192, 188)],
    [(285, 58), (324, 58), (298, 153), (250, 153)], [(305, 12), (368, 12), (445, 147), (390, 147)],
    [(434, 12), (484, 12), (447, 147), (396, 147)],
    [(512, 12), (660, 10), (697, 48), (678, 115), (645, 140), (512, 142), (480, 105), (500, 30)],
    [(728, 10), (782, 10), (752, 98), (845, 98), (872, 139), (735, 139), (703, 98)],
    [(898, 10), (952, 10), (922, 98), (1018, 98), (1048, 139), (905, 139), (873, 98)],
    [(1030, 10), (1095, 10), (1140, 84), (1080, 84)], [(1245, 10), (1315, 10), (1122, 139), (1060, 139)]],
    [[(545, 50), (652, 48), (636, 100), (528, 104)]])

FONTS = Path("/System/Library/Fonts/Supplemental")


def words(name, lines, font="Arial Black.ttf", size=160, pad=20, lean=0., gap=1.05, tight=0):
    f = ImageFont.truetype(str(FONTS / font), size)
    widths = [sum(f.getlength(c) - tight for c in t) for t in lines]
    im = Image.new("L", (int(max(widths) + pad*2 + size*abs(lean)), int(size*gap*len(lines) + pad*2)))
    d = ImageDraw.Draw(im)
    for n, t in enumerate(lines):
        x = pad
        for c in t:
            d.text((x, pad + n*size*gap - size*.12), c, fill=255, font=f)
            x += f.getlength(c) - tight
    if lean:
        im = im.transform(im.size, Image.AFFINE, (1, lean, -lean*im.height*.0 - lean*im.height*.55*0, 0, 1, 0), 3)
    im.save(OUT / f"{name}.png")


words("assegai", ["ASSEGAI"], "Arial Black.ttf", tight=14)
words("38", ["38"], "Arial Black.ttf", tight=10)
words("gx", ["GX"], "Arial Black.ttf", tight=8)
words("maven", ["MAVEN"], "Arial Black.ttf")
words("oneup", ["ONEUP"], "DIN Alternate Bold.ttf")
words("pm180", ["PM180"], "Arial Bold Italic.ttf")
words("saddle", ["ERGO LIFT"], "Arial Black.ttf")
words("bottle", ["DIALED", "BIKE SERVICE", "NORTH SHORE"], "Impact.ttf", 120)
words("cyclery", ["NS CROWS CYCLERY"], "Arial Bold.ttf")

# FOX: the real mark, letters and tail, from the picture Tylor sent.
im = Image.open(HERE.parent / "references/fox-logo.png").getchannel("A")
im.resize((1900, round(1900*im.height/im.width)), Image.LANCZOS).save(OUT / "fox.png")

# The grey block above the 38 on the fork legs, and the reservoir's X2.
shapes("block", (300, 560), [[(0, 60), (60, 0), (220, 0), (300, 80), (300, 200), (240, 270), (300, 340), (300, 470), (220, 560), (70, 560), (0, 490)]],
       [[(0, 130), (75, 130), (75, 190), (0, 190)], [(0, 370), (75, 370), (75, 430), (0, 430)]])
words("x2", ["X2"], "Arial Black.ttf", tight=10)

# The nsmba sticker: a ridge line over the letters. Red = shiny face, green = dark letters.
w, h = 1040, 460
face, ink = Image.new("L", (w, h)), Image.new("L", (w, h))
d = ImageDraw.Draw(face)
ridge = [(20, 250), (150, 150), (230, 200), (400, 40), (500, 130), (570, 70), (760, 220), (860, 160), (1015, 250)]
d.polygon(ridge + [(1015, 440), (20, 440)], fill=255)
e = ImageDraw.Draw(ink)
e.line(ridge, fill=255, width=16, joint="curve")
f = ImageFont.truetype(str(FONTS / "Arial Rounded Bold.ttf"), 290)
tw = f.getlength("nsmba")
e.text(((w - tw) / 2, 125), "nsmba", fill=255, font=f)
Image.merge("RGB", (face, ink, Image.new("L", (w, h)))).save(OUT / "nsmba.png")

# Trim to the ink, so decals can be placed by their real size.
for path in OUT.glob("*.png"):
    im = Image.open(path)
    box = im.convert("RGB").convert("L").point(lambda v: 255 * (v > 40)).getbbox()
    im.crop((max(box[0]-6, 0), max(box[1]-6, 0), box[2]+6, box[3]+6)).save(path)
