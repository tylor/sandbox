"""Shapes the helmet, a Troy Lee Designs Stage, and saves it for Blender.

Outlines are traced from the maker's side, top and rear photos of the helmet. They are in the side photo's pixels:
p goes back from the visor's tip, q goes down, and a is the distance from the middle, all .4 mm a pixel.

blender -b --factory-startup --python rider/helmet.py     x forward, y left, z up, metres, origin at the head's centre.
"""
from pathlib import Path
import numpy as np
import pyopenvdb as vdb

PX, P0, Q0 = .0004, 610., 498.
STEP = .0014
A = np.array
ax = [np.arange(a, b, STEP, dtype=np.float32) for a, b in ((-.145, .236), (-.131, .1315), (-.178, .152))]
X, Y, Z = np.meshgrid(*ax, indexing="ij")
AY = np.abs(Y)
p, q, a = P0 - X/PX, Q0 - Z/PX, AY/PX
p2, q2 = p[:, 0, :], q[:, 0, :]


def su(a, b, k):
    h = np.clip(.5+.5*(b-a)/k, 0, 1)
    return b*(1-h)+a*h-k*h*(1-h)


ss = lambda a, b, k=.003: -su(-a, b, k)                      # a without b
si = lambda a, b, k=.003: -su(-a, -b, k)                     # both
ramp = lambda x, a, b: np.clip((x-a)/(b-a), 0, 1)
at = lambda x, pts: np.interp(x, [r[0] for r in pts], [r[1] for r in pts])


def poly(points, u, v):
    """Signed distance in metres to a closed outline given in pixels; negative inside."""
    P = A(points, float)
    best, inside = np.full(u.shape, 1e9), np.zeros(u.shape, bool)
    for (x0, y0), (x1, y1) in zip(P, np.roll(P, -1, 0)):
        dx, dy = x1-x0, y1-y0
        t = np.clip(((u-x0)*dx+(v-y0)*dy)/(dx*dx+dy*dy), 0, 1)
        best = np.minimum(best, (u-x0-dx*t)**2+(v-y0-dy*t)**2)
        hit = ((y0 > v) != (y1 > v))
        inside ^= hit & (u < (v-y0)*dx/(dy if dy else 1e-9)+x0)
    return (np.sqrt(best)*np.where(inside, -1, 1)*PX).astype(np.float32)


side = lambda pts: poly(pts, p2, q2)[:, None, :]
plan = lambda pts: poly(pts, p[:, :, 0], a[:, :, 0])[:, :, None]


def soft(pts, n=2):
    """Round an outline's corners."""
    P = A(pts, float)
    for _ in range(n):
        R = np.roll(P, -1, 0)
        P = np.stack([P*.8+R*.2, P*.2+R*.8], 1).reshape(-1, 2)
    return P


# ---- shell: the side outline blown up to the width seen from above
back = [(930, 640), (942, 480), (941, 420), (928, 360), (902, 300), (880, 252)]
dome = side(back + [(820, 222), (740, 196), (660, 176), (580, 166), (500, 167), (420, 182), (350, 212), (300, 250), (258, 300), (228, 345), (222, 420), (222, 1300), (930, 1300)])
wide = .1180 - .0135*ramp(q, 560, 860)
R = .108
outer = ((np.maximum(1+dome/R, 0)**2.6 + (AY/wide)**2.6)**(1/2.6) - 1)*R
base = outer.copy()
# the raised spine, square-ended at the back, and the two lobes beside the top vents that run to a tail
spine = side([(300, 262), (330, 200), (400, 164), (500, 148), (580, 146), (660, 151), (728, 160), (752, 190), (780, 300), (300, 330)])
outer = su(outer, si(spine, (a-80)*PX, .004), .0030)
fin = side([(560, 236), (640, 206), (750, 187), (800, 196), (872, 211), (890, 222), (896, 262), (886, 330), (560, 330)])
outer = su(outer, si(fin, (a - (205 - 125*ramp(p, 690, 900)))*PX*.8, .016), .014)
lobe = np.exp(-(((a-178)/26)**4))*ramp(p, 290, 380)*(1-ramp(p, 830, 900))*ramp(330-q, 0, 60)
outer = outer - .0042*lobe
# the split between the upper shell and the darker lower half, which sits a little deeper
split = np.interp(p, [60, 200, 330, 440, 550, 650, 750, 850, 942], [760, 742, 716, 676, 630, 585, 538, 482, 425])
under = ramp(q-split, -2, 3)*ramp(p, 420, 460)
outer = outer + .0028*under
# brow crease from the visor pivot towards the back
outer = outer + .0014*np.exp(-np.abs(q-(470-.27*(p-400)))/7)*ramp(p, 390, 420)*(1-ramp(p, 520, 640))

edge = side(soft([(200, 100), (222, 352), (242, 376), (292, 412), (372, 480), (398, 545), (412, 588), (412, 618), (392, 655), (360, 690), (360, 860), (440, 843), (600, 793), (760, 735),
                  (828, 706), (852, 700), (880, 660), (960, 600), (990, 100)], 2))
inner = outer + .0235
shell = si(ss(outer, outer+.0045, .001), edge, .003)
liner = si(np.maximum(outer+.0050, -inner), edge+.0025, .004)
# a rolled lip round the face opening
lip = np.maximum(np.abs(edge+.004)-.0040, np.maximum(outer-.0008, -(outer+.018)))
shell = su(shell, np.maximum(lip, (p-470)*PX), .002)

S1 = soft([(553, 284), (568, 279), (700, 279), (742, 292), (836, 326), (770, 350), (704, 368), (668, 362), (622, 334)], 1)
S2 = soft([(633, 520), (646, 534), (692, 520), (802, 450), (852, 385), (862, 363), (840, 371), (760, 410), (690, 450)], 1)
S3 = soft([(528, 684), (542, 640), (572, 620), (676, 588), (655, 650), (622, 702), (560, 713)], 1)
S4 = soft([(813, 634), (846, 560), (900, 480), (942, 440), (960, 520), (905, 575), (850, 612)], 1)
T1 = soft([(280, 84), (300, 108), (370, 130), (455, 146), (395, 100), (335, 84)], 1)
T2 = soft([(572, 86), (625, 154), (655, 156), (790, 140), (762, 112), (738, 86), (640, 84)], 1)
T3 = soft([(345, 196), (390, 226), (470, 250), (440, 214), (390, 196)], 1)
low, high = np.maximum(80-a, 0)*PX, np.maximum(q-300, 0)*PX
cuts = None
for c in (side(S1)+low, side(S2)+low, side(S3)+low, side(S4)+low*.5, plan(T1)+high, plan(T2)+high, plan(T3)+np.maximum(q-330, 0)*PX):
    cuts = c if cuts is None else np.minimum(cuts, c)
# diamond at the back
cuts = np.minimum(cuts, np.maximum((np.abs(q-346)/54 + a/52 - 1)*.016, (820-p)*PX))
shell = ss(shell, np.maximum(cuts, -(outer+.016)), .0025)
# the foam under each vent slopes inwards, and the middle is open
liner = ss(liner, np.maximum(cuts + .0030 + .35*np.maximum(-(outer+.005), 0), -(outer+.05)), .003)

# ---- chin bar: a beak bent round the jaw. It leans back towards the bottom, so the plan is squeezed by height
base_p = 440.
nose = np.interp(q[0, 0, ::-1], [600, 676, 700, 772, 880, 912, 960], [60, 57, 58, 130, 141, 178, 200])[::-1][None, None, :]
u = base_p - (base_p-p)*(base_p-57)/(base_p-nose)            # where it would be at the widest level
line = [(470, 263), (440, 256), (380, 238), (300, 205), (220, 160), (150, 108), (95, 52), (62, 10), (57, 0)]
gu, ga = np.meshgrid(np.arange(-80, 620, 2.), np.arange(0, 340, 2.), indexing="ij")
D = np.full(gu.shape, 1e9)
L = A(line, float)
for _ in range(2):
    L = np.vstack([L[:1], np.stack([L[:-1]*.75+L[1:]*.25, L[:-1]*.25+L[1:]*.75], 1).reshape(-1, 2), L[-1:]])
for m0, m1 in zip(L[:-1], L[1:]):
    d = m1-m0
    t = np.clip(((gu-m0[0])*d[0]+(ga-m0[1])*d[1])/(d@d), 0, 1)
    r = np.hypot(gu-m0[0]-d[0]*t, ga-m0[1]-d[1]*t)
    s = np.sign(d[0]*(ga-m0[1]) - d[1]*(gu-m0[0]))
    pick = r < np.abs(D)-1e-6
    D = np.where(pick, r*np.where(s == 0, 1, -s), D)
fi, fj = np.clip((u+80)/2, 0, gu.shape[0]-1.01), np.clip(a/2, 0, gu.shape[1]-1.01)
i0, j0 = fi.astype(int), fj.astype(int)
fi, fj = fi-i0, fj-j0
plan_d = ((D[i0, j0]*(1-fi)+D[i0+1, j0]*fi)*(1-fj) + (D[i0, j0+1]*(1-fi)+D[i0+1, j0+1]*fi)*fj)*PX
if np.median(plan_d[(a < 20) & (u > 200) & (u < 400) & (q > 700)]) > 0:
    plan_d = -plan_d                                         # inside the bar is negative
topq = np.interp(u, [57, 100, 150, 205, 260, 330, 440, 480], [668, 680, 700, 717, 712, 690, 645, 620])
botq = np.interp(u, [57, 90, 160, 200, 440, 500], [912, 912, 910, 904, 843, 826])
rows = np.maximum((topq-q)*PX, (q-botq)*PX)
belly = .0035*np.cos(np.clip((q-(topq+botq)/2)/(botq-topq), -.5, .5)*np.pi)
bar = si(np.abs(plan_d - belly + .0055)-.0055, rows, .0035)
bar = np.maximum(bar, (p-462)*PX)
win = soft([(214, 868), (240, 812), (290, 770), (335, 744), (375, 757), (394, 775), (380, 800), (300, 828)], 1)
bar = ss(bar, side(win), .003)
slot = np.maximum(np.maximum(16-a, a-(20+38*ramp(q, 872, 768)))*PX, np.maximum(766-q, q-870)*PX)
bar = ss(bar, np.maximum(slot, (p-215)*PX), .002)
# the top rail stands out from the panel below
rail = np.interp(u, [57, 200, 330, 440], [722, 756, 730, 690])
bar = np.maximum(bar, -np.maximum(np.maximum(rail-q, (q-botq+16))*PX, np.maximum(-(plan_d-belly+.0022), (190-u)*PX)))
shell = su(shell, bar, .003)
barpad = si(np.abs(plan_d+.0165)-.0050, np.maximum((topq+7-q)*PX, (q-botq+34)*PX), .004)
barpad = ss(np.maximum(barpad, (p-440)*PX), side(win)+.003, .003)
liner = np.minimum(liner, barpad)

# ---- padding and cheek pads
head = ((np.abs(X-.004)/.108)**2.3 + (AY/.083)**2.3 + (np.abs(Z-.006)/.112)**2.3)**(1/2.3) - 1
pad = np.maximum(np.maximum(inner-.001, -(inner+.012)), edge+.004)
pad = ss(pad, head*.08, .003)
cheek = si(np.maximum(inner-.001, (.060-AY)), side(soft([(404, 560), (420, 640), (450, 760), (560, 740), (560, 560)], 2)), .010)
# ---- goggles: an angular frame that fills the opening and stands a little proud of the brow
rim = poly([(0, 46), (50, 47), (77, 40), (89, 20), (90, -16), (81, -39), (54, -50), (31, -46), (19, -27), (9, -17), (0, -16), (-9, -17), (-19, -27), (-31, -46), (-54, -50), (-81, -39), (-90, -16), (-89, 20), (-77, 40), (-50, 47)],
           Y[0]*1000, Z[0]*1000)[None]*(.001/PX)
front = X - (.1470 - 3.0*Y**2 + .10*np.minimum(Z, 0))
ring = np.maximum(rim, -(rim+.0085))
frame = si(ring, np.maximum(front, -(front+.020)), .0035)
frame = np.minimum(frame, si(np.maximum(rim+.004, -(rim+.0125)), np.maximum(front+.006, -(front+.022)), .003))
# outriggers hold the strap away from the frame
arm = np.maximum(np.maximum(np.abs(AY-.0895)-.0035, np.abs(Z+.001)-.0225), np.maximum(front+.004, -(front+.030)))
frame = su(frame, arm, .004)
lens = np.maximum(rim+.0070, np.maximum(front+.0012, -(front+.0040)))
foam = si(np.maximum(rim+.004, -(rim+.016)), np.maximum(front+.018, -(front+.046)), .004)
strapq = 497 - .17*(p-400)
tall = np.abs(q-strapq)*PX - (.0175 + .0025*ramp(p, 400, 520))
strap = np.maximum(np.maximum(np.abs(outer-.0014)-.0010, tall), (392-p)*PX)
bridge = plan([(318, 222), (392, 292), (440, 300), (440, 294), (394, 286), (321, 217)])
strap = np.minimum(strap, np.maximum(bridge, tall))
out = {}
for name, field in dict(shell=shell, liner=liner, pad=pad, cheek=cheek, goggle=frame, lens=lens, foam=foam, strap=strap).items():
    grid = vdb.FloatGrid(1.)
    grid.copyFromArray(np.ascontiguousarray(np.clip(field, -.02, .02), dtype=np.float32))
    v, f = grid.convertToQuads(0.)
    v = v*STEP + A([k[0] for k in ax], np.float32)
    out[name+"_v"], out[name+"_f"] = v.astype(np.float32), f.astype(np.int32)
    print("PART", name, len(v), v.min(0).round(3) if len(v) else "", v.max(0).round(3) if len(v) else "")
np.savez_compressed(Path(__file__).with_name("helmet.npz"), **out)
