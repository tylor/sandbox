# Turns a phone scan of an older car into a whole one. python old.py dir id
# The scans have good bodies but holes where the glass and roof should be, wheels melted into the road, and one side in shade. So: keep the sunny half of the
# body and mirror it, rebuild the cabin from the pillars that survived, and put round tyres on. Numbers are in the scan's own metres.
import json, sys
import numpy as np
from PIL import Image, ImageDraw
from scipy.spatial import cKDTree
D, ID = sys.argv[1:3]; IN = .0254; Image.MAX_IMAGE_PIXELS = None
poly = lambda s: np.array([[float(v) for v in q.split(",")] for q in s.split()])
CARS = json.load(open(sys.argv[3])); C = CARS[ID]
v = np.fromfile(f"{D}/{ID}.v.bin", np.float32).reshape(-1, 8).astype(float); f = np.fromfile(f"{D}/{ID}.i.bin", np.uint32).reshape(-1, 3).astype(int)

# ---- square it up: the middle of the body runs along y = 0, and the sunny side is +y
p = v[:, :3]; low = (p[:, 2] > C["hub"] + .15) & (p[:, 2] < C["belt"][0][1] - .05); X, M = [], []
for x in np.arange(-1.9, 1.9, .1):
    k = low & (np.abs(p[:, 0] - x) < .06)
    if k.sum() > 20: X.append(x); M.append((np.percentile(p[k, 1], 99) + np.percentile(p[k, 1], 1)) / 2)
b, a = np.polyfit(X, M, 1); print(ID, "middle", round(a, 3), "turn", round(np.degrees(b), 2)); c, s = np.cos(-b), np.sin(-b); y = p[:, 1] - a
R = np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]]); v[:, :3] = np.stack([p[:, 0], y, p[:, 2]], 1) @ R.T; v[:, 3:6] = v[:, 3:6] @ R.T
if C["sunny"] < 0: v[:, [1, 4]] *= -1; f = f[:, ::-1]
line = lambda pts, x: np.interp(x, [q[0] for q in pts], [q[1] for q in pts]); belt = lambda x: line(C["belt"], x)

# ---- the cabin: four gently curved sheets, blended where they meet
def fit(P, terms, out):  # P: rows of inputs, out: value. Drops strays that sit inside or far outside.
    A = terms(*P.T); k = np.ones(len(A), bool)
    for lim in (.06, .035, .025): w = np.linalg.lstsq(A[k], out[k], rcond=None)[0]; r = out - A @ w; k = np.abs(r) < lim
    print("   fitted", k.sum(), "of", len(k), "within", round(np.abs(r[k]).mean() * 100, 1), "cm"); return w
tri = v[f][:, :, :3]; area = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1); rng = np.random.default_rng(0); k = rng.choice(len(f), 300000, p=area / area.sum()); u = rng.random((300000, 2)); u[u.sum(1) > 1] = 1 - u[u.sum(1) > 1]
q = tri[k, 0] + (tri[k, 1] - tri[k, 0]) * u[:, :1] + (tri[k, 2] - tri[k, 0]) * u[:, 1:]; rows = []
for x in np.arange(-1.9, .66, .06):
    for z in np.arange(belt(x) + .02, C["eave"] + .04, .03):
        s = np.abs(q[(np.abs(q[:, 0] - x) < .03) & (np.abs(q[:, 2] - z) < .012), 1])
        if len(s) and s.max() > C["least"]: rows.append((x, z, np.percentile(s, 98)))
rows = np.array(rows); Ts = lambda x, z: np.stack([x * 0 + 1, x, x * x, z, z * z, x * z], 1); wS = fit(rows[:, :2], Ts, rows[:, 2])
Tr = lambda x, y: np.stack([x * 0 + 1, x, x * x, x ** 3, x ** 4, y * y, y ** 4], 1); r = np.array(C["roof"]); wR = fit(r[:, :2], Tr, r[:, 2])
Te = lambda y, z: np.stack([y * 0 + 1, z, z * z, y * y, y * y * z], 1); r = np.array(C["screen"]); wF = fit(r[:, 1:], Te, r[:, 0]); r = np.array(C["tail"]); wT = fit(r[:, 1:], Te, r[:, 0])
zt = C["eave"] + .1
def parts(p):  # how far outside each sheet: side, roof, screen, tailgate
    x, y, z = p.T; y = np.abs(y); zz = np.clip(z, C["belt"][0][1] - .1, zt); xx = np.clip(x, -2.2, 1.1)
    return np.stack([(y - Ts(xx, zz) @ wS + .035 * (z < belt(x) - .012)) * .95, z - Tr(np.clip(x, -2.0, .6), y) @ wR, (x - Te(y, zz) @ wF) * .55, (Te(y, np.maximum(zz, C['sill'])) @ wT + .03 * (z < C['sill']) - x) * C["lean"]], 1)
def out(p, k=C["round"]): a = parts(p); return k * np.log(np.exp(np.clip(a / k, -60, 60)).sum(1))
mid = np.array([-.65, 0, C["belt"][1][1] + .02]); ext = np.array([1.5, .8, .5])
def cast(d):
    lo, hi = np.zeros(len(d)), np.full(len(d), 3.0)
    for _ in range(20): m = (lo + hi) / 2; g = out(mid + d * m[:, None]) < 0; lo = np.where(g, m, lo); hi = np.where(g, hi, m)
    return mid + d * lo[:, None]
def slope(p, e=.004): return np.stack([out(p + np.eye(3)[i] * e) - out(p - np.eye(3)[i] * e) for i in range(3)], 1) / (2 * e)

# ---- paint for the cabin, worked out spot by spot from where it is and which sheet it's on
inside = None
def paint(P):  # colours for places on the cabin
    a = parts(P); on = a.argmax(1); col = np.tile(np.array(C["white"], float), (len(P), 1)); x, y, z = P.T; y = np.abs(y); K = 700
    def mask(shapes, h, w):
        im = Image.new("L", (int(3.6 * K), int(1.0 * K))); d = ImageDraw.Draw(im)
        for s in shapes: d.polygon([tuple(((np.array(t) - [-2.5, 0]) * [1, 1] * K) + [0, -(C["belt"][0][1] - .2) * K]) for t in poly(s)], fill=255)
        im = im.resize((im.width // 2, im.height // 2), Image.LANCZOS); A = np.asarray(im) / 255.; return A[np.clip(((w - C["belt"][0][1] + .2) * K / 2).astype(int), 0, A.shape[0] - 1), np.clip(((h + 2.5) * K / 2).astype(int), 0, A.shape[1] - 1)]
    for kind, view, shapes in C["shapes"]:
        m = mask(shapes, x if view == "side" else y, z) * np.isin(on, dict(side=[0, 1], front=[2, 1], rear=[3, 1])[view]); col += (np.array(C[kind], float) - col) * m[:, None]
    return col

# ---- cutting: throw away whatever's on the wrong side of a line, slicing the triangles it crosses
def clip(V, F, g):
    k = g(V); n = [V]; at = len(V); new = {}; res = []
    s = k[F] >= 0; res.append(F[s.all(1)])
    def cross(i, j):
        nonlocal at; e = (min(i, j), max(i, j))
        if e not in new: t = k[e[0]] / (k[e[0]] - k[e[1]]); new[e] = at; n.append((V[e[0]] + (V[e[1]] - V[e[0]]) * t)[None]); at += 1
        return new[e]
    extra = []
    for T, S in zip(F[s.any(1) & ~s.all(1)], s[s.any(1) & ~s.all(1)]):
        o = []
        for e in range(3):
            i, j = T[e], T[(e + 1) % 3]
            if S[e]: o.append(i)
            if S[e] != S[(e + 1) % 3]: o.append(cross(i, j))
        extra += [[o[0], o[i], o[i + 1]] for i in range(1, len(o) - 1)]
    F = np.concatenate([res[0], np.array(extra, int).reshape(-1, 3)]); V = np.concatenate(n); u, inv = np.unique(F, return_inverse=True); return V[u], inv.reshape(-1, 3)
FX, BX, H, AR = *C["axles"], C["hub"], C["arch"]
V, F = v, f
V, F = clip(V, F, lambda V: V[:, 1])  # the sunny half
V, F = clip(V, F, lambda V: V[:, 2] - line(C["under"], V[:, 0]))
for x in (FX, BX): V, F = clip(V, F, lambda V: np.hypot(V[:, 0] - x, V[:, 2] - H - .01) - AR)
hood = lambda V: V[:, 0] - (C["cowl"][0] - C["cowl"][1] * V[:, 1] ** 2)  # ahead of the windscreen
V, F = clip(V, F, lambda V: np.maximum(belt(V[:, 0]) - V[:, 2], np.where(V[:, 2] < C["belt"][-1][1] + .13, hood(V), -1)))
# loose crumbs go; the shell inside the doors goes too
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components
key = np.unique(np.round(V[:, :3], 5), axis=0, return_inverse=True)[1].ravel(); g = key[F]; n, lab = connected_components(coo_matrix((np.ones(len(g) * 2), (np.r_[g[:, 0], g[:, 1]], np.r_[g[:, 1], g[:, 2]])), shape=(key.max() + 1,) * 2)); size = np.bincount(lab[g[:, 0]]); F = F[size[lab[g[:, 0]]] > 400]
u, F = np.unique(F, return_inverse=True); V = V[u]; F = F.reshape(-1, 3)
# calm the lumps: average each spot with its neighbours, a little, without shrinking
key = np.unique(np.round(V[:, :3], 5), axis=0, return_inverse=True)[1].ravel(); nk = key.max() + 1; g = key[F]; E = np.r_[g[:, [0, 1]], g[:, [1, 2]], g[:, [2, 0]]]; E = np.unique(np.sort(E, 1), axis=0); W = coo_matrix((np.ones(len(E) * 2), (np.r_[E[:, 0], E[:, 1]], np.r_[E[:, 1], E[:, 0]])), shape=(nk, nk)).tocsr(); deg = np.asarray(W.sum(1)); pos = np.zeros((nk, 3)); pos[key] = V[:, :3]
ec = np.bincount(np.unique(np.sort(np.r_[g[:, [0, 1]], g[:, [1, 2]], g[:, [2, 0]]], 1), axis=0, return_counts=True)[0][np.unique(np.sort(np.r_[g[:, [0, 1]], g[:, [1, 2]], g[:, [2, 0]]], 1), axis=0, return_counts=True)[1] == 1].ravel(), minlength=nk) > 0
for i in range(C["calm"]):
    for t in (.5, -.52): d = (W @ pos) / deg - pos; d[ec] = 0; pos = pos + t * d
V[:, :3] = pos[key]
def normals(pos, g, rounds):
    n = np.zeros((len(pos), 3)); c = np.cross(pos[g[:, 1]] - pos[g[:, 0]], pos[g[:, 2]] - pos[g[:, 0]])
    for i in range(3): np.add.at(n, g[:, i], c)
    for _ in range(rounds): n = n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12); n = n + W @ n
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)
V[:, 3:6] = normals(pos, g, 3)[key]; print("   body", len(F), "triangles")

# ---- everything is gathered here: place, direction, picture spot, stuff (0 scan, 1 cabin, 2 plain colour in the picture's corner)
parts_v, parts_f, count = [], [], 0
def add(V, F, kind, flip=False):
    global count
    for m in (1, -1):
        w = V.copy(); w[:, [1, 4]] *= m; parts_v.append(np.c_[w, np.full(len(w), kind)]); parts_f.append((F if (m > 0) != flip else F[:, ::-1]) + count); count += len(w)
add(V, F, 0)
def sheet(d0, nu, nv):  # a patch of the cabin
    P = cast(d0); N = slope(P); N /= np.linalg.norm(N, axis=1, keepdims=True); i = np.arange(nu * nv).reshape(nv, nu); q = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4); return P, N, np.r_[q[:, [0, 1, 2]], q[:, [0, 2, 3]]]
DOWN = -.32; atlas = np.zeros((2048, 2048, 3), np.uint8); atlas[:] = C["white"]; pieces = [("top", 1024, 1024, 0, 0), ("side", 1024, 512, 1024, 0), ("front", 512, 512, 1024, 512), ("back", 512, 512, 1536, 512)]
def ray(name, a, b):  # a and b run 0..1 over the patch
    o = np.ones_like(a); return dict(top=np.stack([a * 2 - 1, b, o], 1), side=np.stack([a * 2 - 1, o, DOWN + (1 - DOWN) * b], 1), front=np.stack([o, a, DOWN + (1 - DOWN) * b], 1), back=np.stack([-o, a, DOWN + (1 - DOWN) * b], 1))[name] * ext
for name, w, h, x0, y0 in pieces:
    nu, nv = (121, 41) if name in ("top", "side") else (41, 41); b, a = np.meshgrid(np.linspace(0, 1, nv), np.linspace(0, 1, nu), indexing="ij"); P, N, T = sheet(ray(name, a.ravel(), b.ravel()), nu, nv)
    uv = np.stack([(x0 + 1.5 + a.ravel() * (w - 3)) / 2048, (y0 + 1.5 + b.ravel() * (h - 3)) / 2048], 1); c = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); add(np.c_[P, N, uv], T, 1, flip=(c * N[T[:, 0]]).sum() < 0)
    g = lambda n: np.clip((np.arange(n) - 1) / (n - 3), 0, 1)
    from scipy.ndimage import map_coordinates
    P = P.reshape(nv, nu, 3); b, a = np.meshgrid(g(h) * (nv - 1), g(w) * (nu - 1), indexing="ij"); P = np.stack([map_coordinates(P[..., i], [b.ravel(), a.ravel()], order=1, mode="nearest") for i in range(3)], 1); atlas[y0:y0 + h, x0:x0 + w] = np.clip(paint(P), 0, 255).reshape(h, w, 3)
SW = dict(plate=(188, 190, 188), tyre=(24, 24, 25), dark=(7, 7, 8), white=C["white"], trim=C["trim"], glass=C["glass"])
for i, k in enumerate(SW): atlas[1500:1564, 1100 + i * 80:1164 + i * 80] = SW[k]
spot = lambda k: ((1132 + list(SW).index(k) * 80) / 2048, 1532 / 2048)
def plain(P, N, T, k): c = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); add(np.c_[P, N, np.tile(spot(k), (len(P), 1))], T, 1, flip=(c * N[T[:, 0]]).sum() < 0)
def lathe(prof, x, k, n=72, inward=False, sweep=np.pi):  # spin a (radius, y) outline round an axle
    prof = np.array(prof, float); t = np.linspace(-sweep, sweep, n + 1); r, yy = prof.T; P = np.stack([x + np.outer(np.sin(t), r), np.tile(yy, (n + 1, 1)), H + np.outer(np.cos(t), r)], -1); d = np.gradient(prof, axis=0); nr, ny = -d[:, 1], d[:, 0]; L = np.hypot(nr, ny) + 1e-9; nr, ny = nr / L, ny / L
    if (nr[np.argmax(r)] < 0) != inward: nr, ny = -nr, -ny
    N = np.stack([np.outer(np.sin(t), nr), np.tile(ny, (n + 1, 1)), np.outer(np.cos(t), nr)], -1); m = len(prof); i = np.arange((n + 1) * m).reshape(n + 1, m); q = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4); plain(P.reshape(-1, 3), N.reshape(-1, 3), np.r_[q[:, [0, 1, 2]], q[:, [0, 2, 3]]], k)
TR, RR, face = C["tyre"], C["rim"], C["face"]
for x in (FX, BX):
    s = [(RR - .004, face - .03), (RR + .002, face - .004), (RR + .03, face + .006), (TR - .035, face + .004), (TR - .012, face - .012), (TR, face - .032), (TR, face - .165), (TR - .014, face - .188), (RR, face - .195)]; lathe(s, x, "tyre")
    # the scanned rim, cut out as a disc and pushed flat against the tyre
    W2, G = clip(v, f, lambda V: np.minimum(V[:, 1] - .6, RR + .004 - np.hypot(V[:, 0] - x, V[:, 2] - H))); lathe([(.0, face - .055), (RR + .004, face - .05)], x, "dark", inward=True)
    T2 = cKDTree(W2[:, [0, 2]]); lift = np.percentile(W2[:, 1], 90); W2[:, 1] = np.clip(W2[:, 1] - lift, -.05, .012) + face - .008; add(W2, G, 0)
    well = [(AR + .013, .80), (AR + .013, .52), (.0, .52)]; lathe(well, x, "dark", inward=True, sweep=1.6)
# a dark floor, so the road doesn't show through
xs = np.arange(-2.1, 1.95, .05); z = line(C["under"], xs) + .012; w = np.array([np.abs(V[np.abs(V[:, 0] - x) < .06, 1]).max() for x in xs]) - .10
for x in (FX, BX): w = np.where(np.abs(xs - x) < AR + .03, .52, w)
P = np.concatenate([np.stack([xs, xs * 0, z], 1), np.stack([xs, w, z], 1)]); n = len(xs); i = np.arange(n - 1); T = np.r_[np.stack([i, i + 1, n + i], 1), np.stack([i + 1, n + i + 1, n + i], 1)]; plain(P, np.tile([0, 0, -1.], (len(P), 1)), T, "dark")
# door mirrors: a rounded box on a stalk
mx, my, mz = C["mirror"]; t, h = np.meshgrid(np.linspace(0, 2 * np.pi, 33), np.linspace(-np.pi / 2, np.pi / 2, 17)); e = lambda a, k: np.sign(a) * np.abs(a) ** k; box = np.stack([e(np.cos(h), .55) * e(np.cos(t), .55), e(np.cos(h), .55) * e(np.sin(t), .55), e(np.sin(h), .55)], -1).reshape(-1, 3); i = np.arange(33 * 17).reshape(17, 33); q = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4); T = np.r_[q[:, [0, 1, 2]], q[:, [0, 2, 3]]]
for S, O, k in (((.055, .098, .062), (mx, my, mz), C["mirrorColour"]), ((.035, .06, .018), (mx + .02, my - .12, mz - .05), "trim")): N = np.sign(box) * np.abs(box) ** 3 / np.array(S); plain(box * S + O, N / np.linalg.norm(N, axis=1, keepdims=True), T, k)

# roof rails, and clean number plates
def tube(path, ra, rb, k):
    path = np.array(path, float); d = np.gradient(path, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True); side = np.tile([0, 1., 0], (len(path), 1)); up = np.cross(d, side); up *= np.sign(up[:, 2:] + 1e-9); t = np.linspace(0, 2 * np.pi, 13); N = side[:, None] * np.cos(t)[None, :, None] / ra + up[:, None] * np.sin(t)[None, :, None] / rb; P = path[:, None] + side[:, None] * np.cos(t)[None, :, None] * ra + up[:, None] * np.sin(t)[None, :, None] * rb
    N /= np.linalg.norm(N, axis=2, keepdims=True); i = np.arange(len(path) * 13).reshape(len(path), 13); q = np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], -1).reshape(-1, 4); plain(P.reshape(-1, 3), N.reshape(-1, 3), np.r_[q[:, [0, 1, 2]], q[:, [0, 2, 3]]], k)
if "rails" in C:
    x0, x1, ry = C["rails"]; xs = np.linspace(x0, x1, 60); e = np.minimum(xs - x0, x1 - xs); z = Tr(xs, xs * 0 + ry) @ wR; tube(np.stack([xs, xs * 0 + ry, z - .02 + .072 * np.clip(e / .13, 0, 1) ** .5], 1), .016, .013, "trim")
for x0, x1, y1, z0, z1, col in C["plates"]:
    h, back = (z0 + z1) / 2, x0 < 0; k = (np.abs(V[:, 1]) < .16) & (np.abs(V[:, 2] - h) < .08) & (V[:, 0] > x0) & (V[:, 0] < x1); g = lambda s: np.percentile(V[k & (np.abs(V[:, 2] - h - s * .05) < .03), 0], 4 if back else 96) + (-.008 if back else .008)
    P = np.array([[g(s), yy, h + s * .076] for s in (-1, 1) for yy in (0, .152)]); plain(P, np.tile([-1. if back else 1., 0, 0], (4, 1)), np.array([[0, 1, 3], [0, 3, 2]]), "plate")

# ---- to our axes, and the scan's picture tidied: number plates blanked
A = np.concatenate(parts_v); G = np.concatenate(parts_f); k = C["wb"] * IN / (FX - BX); A[:, 0] = (A[:, 0] - FX) * k; A[:, 1] *= k; A[:, 2] = (A[:, 2] - H) * k + TR * k - .008
import glob
tex = Image.open(glob.glob(f"{D}/{ID}.Base.*")[0]).convert("RGB"); W, Hh = tex.size; px = ImageDraw.Draw(tex)
for x0, x1, y1, z0, z1, col in C["plates"]:
    T = f[((v[f][:, :, 0] > x0) & (v[f][:, :, 0] < x1) & (np.abs(v[f][:, :, 1]) < y1) & (v[f][:, :, 2] > z0) & (v[f][:, :, 2] < z1)).any(1)]
    if col == "around": m = (np.abs(np.abs(v[:, 1]) - .36) < .08) & (np.abs(v[:, 2] - z0 - .1) < .06) & (v[:, 0] < x1); a0 = np.asarray(tex)[(v[m, 7] % 1 * Hh).astype(int) % Hh, (v[m, 6] % 1 * W).astype(int) % W]; col = [int(q) for q in np.median(a0, 0)]; print("   tailgate paint", col)
    for t in T: px.polygon([(v[i, 6] % 1 * W, v[i, 7] % 1 * Hh) for i in t], fill=tuple(col), outline=tuple(col), width=3)
tex.resize((2048, 2048), Image.LANCZOS).save(f"{D}/{ID}-look.webp", quality=86); Image.fromarray(atlas).save(f"{D}/{ID}-cabin.webp", quality=92)
A[:, 6:8] = np.clip(A[:, 6:8], 0, 1); A.astype(np.float32).tofile(f"{D}/{ID}.m.bin"); G.astype(np.uint32).tofile(f"{D}/{ID}.f.bin")
print("   whole car", len(A), "points", len(G), "triangles; box", A[:, :3].min(0).round(3), A[:, :3].max(0).round(3), "length", round(np.ptp(A[:, 0]) / IN, 1), "in")
