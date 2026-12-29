# One gentle curve for each car's side windows, windscreen and back window, so reflections run cleanly. Writes the curves for look.js.
import json, numpy as np, sys
D, out = sys.argv[1:]; G = json.load(open(f"{D}/glass.json")); R = {}
def inside(x, y, P):
    P = np.array(P); r = np.zeros(len(x), bool); a, b = P[-1]
    for c, d in P:
        k = (d > y) != (b > y); r[k] ^= x[k] < (a - c) * (y[k] - d) / (b - d) + c; a, b = c, d
    return r
for c in G:
    v = np.fromfile(f"{D}/{c}.m.bin", np.float32).reshape(-1, 8).astype(float); x, y, z = v[:, :3].T; n = v[:, 3:6]; y = np.abs(y); X, Y, Z = np.fromfile(f"{D}/{c}.seen.bin", np.float32).reshape(-1, 6)[:, :3].astype(float).T; Y = np.abs(Y); R[c] = {}
    for view, polys in G[c].items():
        h, t = (x, y) if view == "side" else (y, x); k = np.any([inside(X if view == "side" else Y, Z, P) for P in polys], 0) & (np.abs(n[:, 1]) > .5 if view == "side" else (n[:, 0] * (1 if view == "front" else -1) > .12)) & (y > .5 if view == "side" else x > -1.5 if view == "front" else x < -2.9); a, b, t = h[k], z[k], t[k]
        A = np.stack([np.ones(len(a)), a, b, a * a, a * b, b * b], 1); 
        if view != "side": A = A[:, [0, 2, 3, 5]]   # the same left and right
        w = np.ones(len(a))
        for _ in range(30): q = np.linalg.lstsq(A * w[:, None], t * w, rcond=None)[0]; e = np.abs(t - A @ q); w = 1 / (1 + (e / .006) ** 2)
        f = [0, 0, 0, 0, 0, 0]
        for i, u in zip(range(6) if view == "side" else (0, 2, 3, 5), q): f[i] = round(float(u), 4)
        R[c][view] = f; print(c, view, len(a), "points, half within", round(np.median(e) * 1000, 1), "mm", f)
json.dump(R, open(out, "w"))
