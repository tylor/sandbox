"""Run once on public/assets/building.bin after an export: python3 tools/unfight.py in.bin out.bin
The architects' model has finishes, structure and slabs that share exactly the same plane, which flickers on screen.
Wherever two different surfaces coincide on levels 1 to 4 and the tower, tuck the lesser one 4 mm behind the other."""
import sys, json, os, numpy as np
from multiprocessing import Pool
h = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../public/assets/building.json'))); S = h['scale']; Q = 3; CELL = .07; TOL = .0035
def geo(P):
    p = P * S; n = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0]); a = np.linalg.norm(n, axis=1); return p, n / np.maximum(a, 1e-12)[:, None], a / 2
def rank(c, tot):  # slabs beat everything, coloured trim beats plain wall, then whichever there's more of; glass gives way
    if c < 0: return -1 if c == -1 else 1e12
    r, g, b = c >> 16, c >> 8 & 255, c & 255; return (1e9 if max(r, g, b) - min(r, g, b) > 45 else 0) + tot
def samples(p, n, a, K):
    out = []; al = np.where(a > 2e-5)[0]
    E = np.stack([np.linalg.norm(p[:, (k + 1) % 3] - p[:, k], axis=1) for k in range(3)], 1); k0 = E.argmax(1); r = np.arange(len(p)); A, B, C = p[r, k0], p[r, (k0 + 1) % 3], p[r, (k0 + 2) % 3]; L = E.max(1)
    nu = np.maximum(1, np.ceil(L / CELL * 1.2)).astype(int); nv = np.maximum(1, np.ceil(2 * a / np.maximum(L, 1e-9) / CELL * 1.2)).astype(int)
    code = nu * 10000 + nv; code[a <= 2e-5] = -1; o = np.argsort(code); cs, st = np.unique(code[o], return_index=True)
    for c, i in zip(cs, np.split(o, st[1:])):
        if c < 0: continue
        u, v = c // 10000, c % 10000; vv = np.repeat((np.arange(v) + .4) / v, u); uu = np.tile((np.arange(u) + .5) / u, v) * (1 - vv)  # rows along the long edge
        out.append((np.repeat(i, len(uu)), (A[i, None] + (B[i] - A[i])[:, None] * uu[None, :, None] + (C[i] - A[i])[:, None] * vv[None, :, None]).reshape(-1, 3)))
    T = np.concatenate([x[0] for x in out]); X = np.concatenate([x[1] for x in out]); G = K[T] == 1  # glass is seen from both sides
    return np.concatenate([T, T[G]]), np.concatenate([X, X[G]]), np.concatenate([n[T], -n[T[G]]])
def level(a_):
    L, path = a_; raw = open(path, 'rb').read(); ms = [m for m in h['meshes'] if m['level'] in L]; P, C, K, log = [], [], [], []
    for m in ms:
        c = np.frombuffer(raw, 'u1', m['n'] * 3, m['c']).reshape(-1, 3).astype(int); kind = {'glass': 1, 'slabup': 2, 'slabdn': 3}.get(m['mat'], 0)
        P.append(np.frombuffer(raw, '<u2', m['n'] * 9, m['p']).reshape(-1, 3, 3).astype(int)); C.append(np.full(m['n'], -kind) if kind else c[:, 0] * 65536 + c[:, 1] * 256 + c[:, 2]); K.append(np.full(m['n'], kind))
    cut = np.cumsum([len(x) for x in P])[:-1]; P, C, K = map(np.concatenate, (P, C, K)); p, n, a = geo(P); u, inv = np.unique(C, return_inverse=True); R = np.array([rank(c, t) for c, t in zip(u, np.bincount(inv, a))])[inv]
    for it in range(6):
        p, n, a = geo(P); T, X, N = samples(p, n, a, K); D = (X * N).sum(1); q = np.round(N * 60).astype(np.int64) + 64; U = np.floor(X / CELL).astype(np.int64) + 512; U[np.arange(len(U)), np.abs(N).argmax(1)] = 0
        key = (((((q[:, 0] << 7 | q[:, 1]) << 7 | q[:, 2]) << 13 | U[:, 0]) << 13 | U[:, 1]) << 13 | U[:, 2]); o = np.lexsort((D, key)); T, D, key, N = T[o], D[o], key[o], N[o]; lose = []; hits = 0
        for f in range(1, 9):
            s = np.where((key[f:] == key[:-f]) & (D[f:] - D[:-f] < TOL) & (C[T[f:]] != C[T[:-f]]))[0]; hits += len(s); x, y = T[s], T[s + f]; w = R[x] >= R[y]; lose.append(np.stack([np.where(w, y, x), np.where(w, s + f, s)], 1))
        lose = np.concatenate(lose); l, i = np.unique(lose[:, 0], return_index=True); log.append('%d samples, %d tucked' % (hits, len(l)))
        if not len(l) or it == 5: break
        P[l] = np.clip(P[l] - np.round(N[lose[i, 1]] * Q).astype(int)[:, None], 0, 65535)
    return L, [(m['p'], x.astype('<u2').tobytes()) for m, x in zip(ms, np.split(P, cut))], log
if __name__ == '__main__':
    raw = bytearray(open(sys.argv[1], 'rb').read())
    with Pool(4) as pool:
        for L, parts, log in pool.imap_unordered(level, [(L, sys.argv[1]) for L in ((4, 5), (1,), (2,), (3,))]):
            print('levels', L, log, flush=True)
            for at, d in parts: raw[at:at + len(d)] = d
    open(sys.argv[2], 'wb').write(raw)
