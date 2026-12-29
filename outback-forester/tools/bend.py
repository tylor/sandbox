# Works out where every point of one car would go to become the other: nearest matching surface, smoothed so details travel whole. Wheels stay round.
import numpy as np, sys
from scipy.spatial import cKDTree
from scipy.ndimage import gaussian_filter, map_coordinates
D = sys.argv[1]; IN = .0254; WB = dict(o26=108.1*IN, f26=105.1*IN, l93=101.6*IN, o99=103.5*IN); R = dict(o26=.362, f26=.356, l93=.300, o99=.325); S = .05; LO = np.array([-4.4, -1.5, -.4]); N = np.array([116, 60, 50])
PAIRS = [q.split(":") for q in sys.argv[2:]] or [("o26", "f26"), ("f26", "o26")]  # a:b, to bend a into b
car = {c: np.fromfile(f"{D}/{c}.m.bin", np.float32).reshape(-1, 9 if c in ("l93", "o99") else 8).astype(float) for c in {c for q in PAIRS for c in q}}
def wheel(p, c): return [(np.hypot(p[:, 0] - x, p[:, 2] - R[c]) < R[c] * 1.03) & (np.abs(p[:, 1]) > .6) for x in (0, -WB[c])]
def go(a, b):
    p0, n = car[a][:, :3], car[a][:, 3:6]; q, m = car[b][:, :3], car[b][:, 3:6]; w = wheel(p0, a); body = ~(w[0] | w[1]); keep = ~np.logical_or(*wheel(q, b)); T = cKDTree(np.c_[q[keep], m[keep] * .25]); Q = q[keep]
    p = p0.copy(); p[:, 0] *= np.where(p[:, 0] < 0, WB[b] / WB[a], 1)
    for sig in (.40, .28, .20, .14, .10, .08):
        d, j = T.query(np.c_[p[body], n[body] * .25], workers=4); v = Q[j] - p[body]; ok = d < .45; g = (p[body][ok] - LO) / S; idx = tuple(np.clip(np.round(g).astype(int), 0, N - 1).T); wt = np.zeros(N); np.add.at(wt, idx, 1); occ = np.minimum(wt, 1); den = gaussian_filter(occ, sig / S) + 1e-7; f = []
        for k in range(3): s = np.zeros(N); np.add.at(s, idx, v[ok][:, k]); f.append(gaussian_filter(s / np.maximum(wt, 1), sig / S) / den)
        c = ((p - LO) / S).T; p += np.stack([map_coordinates(h, c, order=1, mode="nearest") for h in f], 1)
    for i, x in enumerate((0, 1)):
        k = w[i]; s = R[b] / R[a]; p[k] = p0[k]; p[k, 0] = (p0[k, 0] + x * WB[a]) * s - x * WB[b]; p[k, 2] = p0[k, 2] * s
    d = T.query(np.c_[p[body], n[body] * 0], workers=4)[0] if 0 else cKDTree(q).query(p[body], workers=4)[0]
    p.astype(np.float32).tofile(f"{D}/{a}.bent.bin" if len(sys.argv) < 3 else f"{D}/{a}-{b}.bent.bin"); print(a, "to", b, "left over, cm: middle", round(np.median(d) * 100, 1), "worst tenth", round(np.percentile(d, 90) * 100, 1))
for q in PAIRS: go(*q)
