"""Lines up the photo of Tylor's helmet with the traced shape, giving its paint for the shell and for the visor.

python3 rider/make-paint.py      reads references/helmet.webp, writes rider/helmet-shell.jpg and helmet-visor.jpg
"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent
photo = Image.open(HERE.parent/"references/helmet.webp").convert("RGB")
k = photo.width/1932
# the same spots in the photo and in the traced outline (see helmet.py)
PAIRS = [((22, 92), (84, 87)), ((835, 178), (450, 155)), ((1467, 180), (728, 160)), ((1512, 230), (750, 185)), ((1825, 310), (888, 222)), ((1690, 1222), (817, 632)),
         ((1125, 505), (555, 288)), ((1690, 570), (826, 325)), ((1395, 668), (690, 367)), ((1310, 1025), (636, 527)), ((1775, 650), (860, 365)), ((795, 757), (400, 397)),
         ((935, 830), (466, 428)), ((905, 562), (455, 305)), ((362, 620), (222, 352)), ((955, 1133), (470, 573)), ((1078, 1137), (528, 578)), ((1055, 1210), (515, 617)),
         ((920, 1258), (450, 638)), ((8, 1395), (57, 703)), ((40, 1308), (73, 668)), ((768, 1555), (393, 775)), ((310, 1840), (183, 913)), ((1235, 1583), (605, 792)),
         ((185, 1560), (130, 770)), ((200, 1765), (141, 880)), ((1060, 1385), (530, 685)), ((735, 935), (372, 480)), ((800, 1255), (390, 655)), ((1700, 1400), (835, 705))]
src, dst = (np.array([q[i] for q in PAIRS], float) for i in (0, 1))
U = lambda r2: np.where(r2 > 0, r2*np.log(np.maximum(r2, 1e-9)), 0)
n = len(dst)
D = dst/1000
K = U(((D[:, None]-D[None])**2).sum(-1)) + np.eye(n)*2e-3
P = np.c_[np.ones(n), D]
W = np.linalg.solve(np.block([[K, P], [P.T, np.zeros((3, 3))]]), np.r_[src, np.zeros((3, 2))])
SIZE = 2048
g = (np.stack(np.meshgrid(np.arange(SIZE), np.arange(SIZE)), -1).reshape(-1, 2)+.5)/SIZE
at = np.concatenate([U(((c[:, None]-D[None])**2).sum(-1)) @ W[:n] + np.c_[np.ones(len(c)), c] @ W[n:] for c in np.array_split(g, 32)])*k
im = np.asarray(photo, float)
x, y = np.clip(at[:, 0], 0, photo.width-1.01), np.clip(at[:, 1], 0, photo.height-1.01)
i, j = x.astype(int), y.astype(int)
fx, fy = (x-i)[:, None], (y-j)[:, None]
out = (im[j, i]*(1-fx)+im[j, i+1]*fx)*(1-fy) + (im[j+1, i]*(1-fx)+im[j+1, i+1]*fx)*fy
out = out.reshape(SIZE, SIZE, 3)


def fill(a, hole):
    """Replace a region with its surroundings, spread inwards."""
    img = np.where(hole[..., None], 0, a)
    w = (~hole).astype(float)
    done, tot = np.zeros_like(a), np.zeros(hole.shape)
    for r in (4, 12, 40, 120, 400):
        b = np.stack([np.asarray(Image.fromarray(np.clip(img[..., c], 0, 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(r)), float) for c in range(3)], -1)
        m = np.asarray(Image.fromarray((w*255).astype(np.uint8)).filter(ImageFilter.BoxBlur(r)), float)/255
        new = (tot == 0) & (m > .02)
        done[new] = (b/np.maximum(m, 1e-6)[..., None])[new]
        tot[new] = 1
    return np.where(hole[..., None], np.where(tot[..., None] > 0, done, 28), a)


white = out.min(-1) > 225                                  # studio background
white = np.asarray(Image.fromarray((white*255).astype(np.uint8)).filter(ImageFilter.MaxFilter(13))) > 0
visor = Image.new("L", (SIZE, SIZE))
s = SIZE/1000
ImageDraw.Draw(visor).polygon([(a*s, b*s) for a, b in ((50, 60), (455, 140), (462, 172), (330, 200), (300, 252), (470, 296), (440, 355), (482, 440), (350, 446), (290, 352), (220, 290), (90, 200))], fill=255)
visor = np.asarray(visor) > 0
# the visor's own area on the shell shows plain dark camo instead
# the red lining shows through openings in the photo; it must not end up painted on the shell
red = (out[..., 0] > 70) & (out[..., 0] > 1.7*out[..., 1]) & (out[..., 0] > 1.7*out[..., 2])
red = np.asarray(Image.fromarray((red*255).astype(np.uint8)).filter(ImageFilter.MaxFilter(15))) > 0
out[red] = (24, 25, 27)
plain = fill(out, white | visor)
blot = np.random.default_rng(4).random((14, 14))
blot = np.asarray(Image.fromarray((blot*255).astype(np.uint8)).resize((SIZE, SIZE), 3), float)/255
plain[visor & (blot > .66)] = (88, 86, 86)
plain[visor & (blot <= .66)] = (33, 35, 39)
for name, a in (("shell", plain), ("visor", fill(out, white | ~np.asarray(Image.fromarray((visor*255).astype(np.uint8)).filter(ImageFilter.MinFilter(9))).astype(bool)))):
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(HERE/f"helmet-{name}.jpg", quality=93)
