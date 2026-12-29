# Moves each model onto points measured in photos of the real car. Everything between the points follows smoothly; wheels stay as they are.
import numpy as np, sys
from scipy.interpolate import RBFInterpolator
D = sys.argv[1]; R = dict(o26=.362, f26=.356); WB = dict(o26=2.7457, f26=2.6695)
# where the model has it (x, y, z), then where the real car has it. None: leave that direction to the others (taken as no change).
P = dict(o26=[
  ("badge", (.93, 0, .936), (.93, 0, .835)), ("grille bottom", (.90, .44, .645), (.90, .40, .562)), ("grille bottom middle", (.93, 0, .645), (.93, 0, .565)), ("lamp inner", (.83, .48, .965), (.82, .44, .878)), ("lamp tip", (.29, .83, 1.06), (.353, .80, .977)), ("fog lamp", (.80, .68, .48), (.80, .69, .422)),
  ("screen corner", (-.42, .73, 1.165), (-.471, .69, 1.092)), ("screen middle", (-.30, 0, 1.17), (-.30, 0, 1.125)), ("glass half way", (-.65, 0, 1.355), (-.70, 0, 1.355)), ("glass top", (-.97, 0, 1.50), (-.97, 0, 1.50)), ("roof front", (-1.2, 0, 1.567), (-1.2, 0, 1.575)), ("rail front", (-1.2, .52, 1.575), (-1.13, .52, 1.505)), ("B top", (-1.765, .66, 1.505), (-1.654, .665, 1.495)), ("B belt", (-1.70, .81, 1.125), (-1.616, .81, 1.109)),
  ("C top", (-2.48, .65, 1.51), (-2.52, .65, 1.515)), ("C belt", (-2.53, .78, 1.215), (-2.62, .78, 1.202)), ("window end", (-3.375, .73, 1.237), (-3.395, .73, 1.213)), ("front handle", (-1.42, .90, .965), (-1.438, .90, .961)), ("rear handle", (-2.37, .89, 1.01), (-2.444, .89, 1.015)), ("tail lamp tip", (-3.23, .85, 1.155), (-3.365, .84, 1.112)), ("gate low", (-3.78, .53, .69), (-3.78, .53, .664)), ("rear badge", (-3.83, 0, 1.137), (-3.83, 0, 1.128)), ("plate", (-3.8, 0, .8175), (-3.8, 0, .833))],
 f26=[
  ("badge", (.91, 0, .921), (.91, 0, .845)), ("lamp inner", (.82, .53, .945), (.81, .48, .909)), ("lamp tip", (.36, .81, 1.035), (.355, .79, .987)), ("fog top", (.68, .83, .578), (.665, .81, .54)), ("fog bottom", (.66, .84, .38), (.62, .83, .377)),
  ("screen corner", (-.33, .725, 1.165), (-.383, .72, 1.116)), ("screen middle", (-.19, 0, 1.175), (-.23, 0, 1.15)), ("glass half way", (-.415, 0, 1.39), (-.66, 0, 1.39)), ("glass top", (-.546, 0, 1.472), (-.815, 0, 1.472)), ("roof front", (-.80, 0, 1.572), (-1.005, 0, 1.572)), ("rail front", (-.97, .50, 1.61), (-1.164, .51, 1.585)), ("B top", (-1.455, .62, 1.555), (-1.668, .624, 1.558)), ("B belt", (-1.40, .80, 1.125), (-1.588, .80, 1.123)),
  ("C top", (-2.34, .60, 1.555), (-2.434, .60, 1.565)), ("C belt", (-2.32, .79, 1.17), (-2.529, .78, 1.187)), ("window end", (-2.965, .73, 1.25), (-3.0, .72, 1.29)), ("front handle", (-1.35, .87, .995), (-1.409, .872, .996)), ("rear handle", (-2.30, .86, 1.02), (-2.378, .857, 1.05)), ("tail lamp tip", (-3.0, .82, 1.15), (-3.15, .815, 1.155)), ("rear badge", (-3.6, 0, 1.131), (-3.6, 0, 1.143))])
for c in P:
    f = f"{D}/{c}.m.bin"; v = np.fromfile(f, np.float32).reshape(-1, 8); p = v[:, :3].astype(float); np.c_[p, v[:, 3:6]].astype(np.float32).tofile(f"{D}/{c}.seen.bin"); L = p[:, 0].min(), p[:, 0].max()
    a = [np.array(q[1]) for q in P[c]]; b = [np.array(q[2]) for q in P[c]]
    # places that are right already: the sill, arches, bumpers and the roof's height
    still = [(x, y, .30) for x in (.9, 0, -.7, -1.4, -2.1, -WB[c], L[0] + .1) for y in (0, .85)] + [(x, .9, .55) for x in (-.6, -1.4, -2.1)] + [(x, .92, .80) for x in (.38, 0, -.38, .38 - WB[c], -WB[c], -.38 - WB[c])] + [(x, y, 1.62) for x in (-1.9, -2.5, -3.0) for y in (0, .5)] + [(L[0] + .05, y, z) for y in (0, .8) for z in (.5, .9)] + [(L[0] + .4, y, 1.57) for y in (0, .5)] + [(.95, y, .42) for y in (0, .6)]
    a = np.array(a + [np.array(q) for q in still]); b = np.array(b + [np.array(q) for q in still]); mirror = a[:, 1] > 0; A = np.r_[a, a[mirror] * [1, -1, 1]]; B = np.r_[b, b[mirror] * [1, -1, 1]]
    F = RBFInterpolator(A, B - A, kernel="linear", smoothing=.02, degree=0); w = np.min([np.hypot(p[:, 0] - x, p[:, 2] - R[c]) for x in (0, -WB[c])], 0); k = 1 - np.clip((R[c] * 1.16 - w) / (R[c] * .12), 0, 1) * (np.abs(p[:, 1]) > .55)
    # A straight-line kernel has a kink at each point, so average it over a small ball.
    ball = np.array([(0, 0, 0)] + [s * np.eye(3)[i] * .09 for i in range(3) for s in (1, -1)]); G = lambda q: np.mean([F(q + o) for o in ball], 0)
    d = G(p); e = .01; J = np.stack([(G(p + np.eye(3)[i] * e) - d) / e for i in range(3)], 2) * k[:, None, None] + np.eye(3); q = p + d * k[:, None]; q[:, 0] = np.clip(q[:, 0], *L); n = np.einsum("nij,nj->ni", np.linalg.inv(J).transpose(0, 2, 1), v[:, 3:6]); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
    r = G(a) + a - b; print(c, "photo points: half were off by", round(np.median(np.linalg.norm(a - b, axis=1)[:len(P[c])]) * 100, 1), "cm, now", round(np.median(np.linalg.norm(r, axis=1)[:len(P[c])]) * 100, 1), "| folded", int((np.linalg.det(J) < .15).sum()), "| height", round(q[:, 2].max(), 3), "length", round(np.ptp(q[:, 0]), 3))
    v = v.copy(); v[:, :3] = q; v[:, 3:6] = n; v.tofile(f)
