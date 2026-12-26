"""What the wild families' Blender scripts share (tools/blender/wildfauna.py; the Frosthorn's own script, frosthorn.py, keeps its copy).

A creature is rigid parts on a tree (each part one bone's, with its pivot), built from lofted tubes, spikes and blades, each
face carrying its part, its material and its corners' places in a texture atlas. The texture is not colors but MASKS, so one
model is recolored per species at load (src/fauna/wild-model.js):

    R  shade      the light a texel keeps: ambient occlusion (BVH rays), grain, fur streaks, horn rings; 204 is plain
    G  stripes    0..255 how much of the stripe pattern is here
    B  spots      0..255 how much of the spot pattern is here
    A  region     0..127 coat (0 the back, 127 the belly: countershading), 160..200 keratin (horn, hoof, claw, beak),
                  220..255 bare skin (muzzle, wing membrane, flipper)

The frame is the game's: +x ahead, +y right, +z up, meters, feet on z = 0, standing. Deterministic: seeds only, no clock.
"""
import json, math, os, struct, zlib, random
import numpy as np
import bpy  # noqa: F401  (mathutils comes with it)
from mathutils import Vector
from mathutils.bvhtree import BVHTree

V = Vector


def lerp(a, b, t):
    return a + (b - a) * t


def spline(keys, t):
    """Catmull-Rom through keys [(value tuple)], t in [0, len-1]."""
    n = len(keys)
    i = min(int(t), n - 2)
    u = t - i
    p = [keys[max(i - 1, 0)], keys[i], keys[i + 1], keys[min(i + 2, n - 1)]]
    out = []
    for k in range(len(p[0])):
        a, b, c, d = (q[k] for q in p)
        out.append(0.5 * (2 * b + (-a + c) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (-a + 3 * b - 3 * c + d) * u ** 3))
    return out


class Atlas:
    """Rectangles packed on shelves into a square texture of `size` texels: add(name, w, h) in texels."""

    def __init__(self, size, rects):
        self.size, self.rects = size, {}
        x = y = row = 0
        for name, w, h in sorted(rects, key=lambda r: -r[2]):
            if x + w > size:
                x, y, row = 0, y + row, 0
            if y + h > size:
                raise ValueError(f'atlas full at {name}')
            self.rects[name] = (x, y, w, h)
            x += w
            row = max(row, h)

    def uv(self, rect, a, b):
        x, y, w, h = self.rects[rect]
        T = self.size
        return ((x + 0.5 + min(max(a, 0), 1) * (w - 1)) / T, (y + 0.5 + min(max(b, 0), 1) * (h - 1)) / T)


class Mesh:
    def __init__(self, atlas):
        self.atlas = atlas
        self.faces = []  # dict(part, mat, pts [Vector], uv, n [Vector] or None, kind, rect)

    def face(self, part, mat, pts, rect, uvl, normals=None, kind=None, two=False):
        uv = [self.atlas.uv(rect, a, b) for a, b in uvl]
        self.faces.append(dict(part=part, mat=mat, pts=[V(p) for p in pts], uv=uv, n=[V(n) for n in normals] if normals else None, kind=kind, rect=rect, two=two))

    def tris(self, parts=None):
        return sum(len(f['pts']) - 2 for f in self.faces if parts is None or f['part'] in parts)


class Loft:
    """A tube along keys (x, y, z, half width, half height); ring angle 0 at the top, going over the right side."""

    def __init__(self, keys, wobble=0.0, seed=1, flat=0.0, side=V((0, 1, 0))):
        self.keys, self.wobble, self.seed, self.flat, self.side = keys, wobble, seed, flat, side

    def frame(self, s):
        t = s * (len(self.keys) - 1)
        c = spline(self.keys, t)
        a = spline(self.keys, max(t - 0.02, 0))
        b = spline(self.keys, min(t + 0.02, len(self.keys) - 1))
        d = V((b[0] - a[0], b[1] - a[1], b[2] - a[2])).normalized()
        right = V(self.side)
        up = d.cross(right)
        if up.length < 1e-4:
            up = V((0, 0, 1)) if abs(d.z) < 0.9 else V((1, 0, 0))
        up.normalize()
        if up.z < 0 and abs(d.z) < 0.9:
            up = -up
        right = up.cross(d).normalized()
        if right.dot(self.side) < 0:
            right = -right
        return V(c[:3]), d, right, up, max(c[3], 0.001), max(c[4], 0.001)

    def point(self, s, a, grow=0.0):
        c, d, r, u, w, h = self.frame(s)
        k = 1.0 + self.wobble * math.sin(a * 3 + s * 17 + self.seed) * math.sin(s * 11 + self.seed * 2)
        ca, sa = math.cos(a), math.sin(a)
        if self.flat and ca < 0:
            h *= 1 - self.flat
        return c + r * (sa * (w * k + grow)) + u * (ca * (h * k + grow))

    def normal(self, s, a):
        e = 1e-3
        ps = self.point(min(s + e, 1), a) - self.point(max(s - e, 0), a)
        pa = self.point(s, a + e) - self.point(s, a - e)
        n = pa.cross(ps)
        c = self.frame(s)[0]
        if n.length < 1e-12:
            n = self.point(s, a) - c
        if n.dot(self.point(s, a) - c) < 0:
            n = -n
        return n.normalized()

    def build(self, mesh, part, mat, rect, nl, na, cap0=True, cap1=True, s0=0.0, s1=1.0):
        for i in range(nl):
            sa, sb = lerp(s0, s1, i / nl), lerp(s0, s1, (i + 1) / nl)
            for j in range(na):
                a0, a1 = 2 * math.pi * j / na, 2 * math.pi * (j + 1) / na
                pts = [self.point(sa, a0), self.point(sb, a0), self.point(sb, a1), self.point(sa, a1)]
                ns = [self.normal(sa, a0), self.normal(sb, a0), self.normal(sb, a1), self.normal(sa, a1)]
                uv = [(sa, j / na), (sb, j / na), (sb, (j + 1) / na), (sa, (j + 1) / na)]
                for tri in ((0, 1, 2), (0, 2, 3)):
                    mesh.face(part, mat, [pts[k] for k in tri], rect, [uv[k] for k in tri], [ns[k] for k in tri])
        for s, cap, sign in ((s0, cap0, -1), (s1, cap1, 1)):
            if not cap:
                continue
            c, d = self.frame(s)[0], self.frame(s)[1]
            tip = c + d * (sign * 0.18 * min(self.frame(s)[4], 0.5))
            for j in range(na):
                a0, a1 = 2 * math.pi * j / na, 2 * math.pi * (j + 1) / na
                p0, p1 = self.point(s, a0), self.point(s, a1)
                pts = [tip, p1, p0] if sign > 0 else [tip, p0, p1]
                mesh.face(part, mat, pts, rect, [(s, (j + 0.5) / na)] * 3, [d * sign, self.normal(s, a1 if sign > 0 else a0), self.normal(s, a0 if sign > 0 else a1)])


def tube(mesh, part, mat, rect, pts, radii, nl, na, ridge=0.0, hollow=None, kind=None):
    """A tube along pts [(x, y, z)] with radii along it (a horn, an antenna, a tusk, a claw): ringed ridges if ridge;
    the tip closed, or open and dark inside (hollow: the material inside)."""
    def ring(i):
        s = i / nl
        t = s * (len(pts) - 1)
        c = V(spline(pts, t))
        d = (V(spline(pts, min(t + 0.03, len(pts) - 1))) - V(spline(pts, max(t - 0.03, 0)))).normalized()
        ref = V((0, 0, 1)) - d * d.z
        a = ref.normalized() if ref.length > 0.1 else V((1, 0, 0))
        b = d.cross(a).normalized()
        r = spline([(x,) for x in radii], s * (len(radii) - 1))[0]
        r *= 1.0 + ridge * (0.5 if i % 2 else -0.35) * (1 - s * 0.6)
        return c, a, b, max(r, 0.004), d

    rings = [ring(i) for i in range(nl + 1)]
    P = lambda i, j: rings[i][0] + (rings[i][1] * math.cos(2 * math.pi * j / na) + rings[i][2] * math.sin(2 * math.pi * j / na)) * rings[i][3]
    N = lambda i, j: (rings[i][1] * math.cos(2 * math.pi * j / na) + rings[i][2] * math.sin(2 * math.pi * j / na)).normalized()
    for i in range(nl):
        for j in range(na):
            q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            uv = [(a / nl, b / na) for a, b in q]
            p = [P(*c) for c in q]
            nrm = (p[1] - p[0]).cross(p[2] - p[0])
            order = ((0, 1, 2), (0, 2, 3)) if nrm.dot(N(i, j)) > 0 else ((0, 2, 1), (0, 3, 2))
            for tri in order:
                mesh.face(part, mat, [p[c] for c in tri], rect, [uv[c] for c in tri], [N(*q[c]) for c in tri], kind=kind)
    c, a, b, r, d = rings[nl]
    end = c - d * 0.04 if hollow else c + d * r * 1.5
    for j in range(na):
        p0, p1 = P(nl, j), P(nl, j + 1)
        tri = [end, p0, p1]
        if (tri[1] - tri[0]).cross(tri[2] - tri[0]).dot(d) * (-1 if hollow else 1) < 0:
            tri = [end, p1, p0]
        mesh.face(part, hollow or mat, tri, rect, [(1, 0.5)] * 3, None, kind='hollow' if hollow else kind)


def spike(mesh, part, mat, rect, base_c, tip, rad, n, nseg=1, bend=V((0, 0, 0)), kind='spike'):
    d = tip - base_c
    a = d.orthogonal().normalized()
    b = d.normalized().cross(a).normalized()
    ring = lambda t, j: base_c + d * t + bend * math.sin(math.pi * t) + (a * math.cos(2 * math.pi * j / n) + b * math.sin(2 * math.pi * j / n)) * rad * (1 - t)
    for i in range(nseg):
        t0, t1 = i / nseg, (i + 1) / nseg
        for j in range(n):
            last = i == nseg - 1
            q = [ring(t0, j), tip if last else ring(t1, j), None if last else ring(t1, j + 1), ring(t0, j + 1)]
            for tri in ([(0, 1, 3)] if last else [(0, 1, 2), (0, 2, 3)]):
                p = [q[k] for k in tri]
                nrm = (p[1] - p[0]).cross(p[2] - p[0])
                mid = base_c + d * ((t0 + t1) / 2)
                if nrm.dot((p[0] + p[1] + p[2]) / 3 - mid) < 0:
                    p = [p[0], p[2], p[1]]
                mesh.face(part, mat, p, rect, [(t0, j / n), (t1, j / n), (t0, (j + 1) / n)], None, kind=kind)


def blade(mesh, part, mat, rect, base, d, side, length, width, segs, variant, nvar, ln, kind='tuft'):
    """A two-sided blade (a tuft of fur, a feather, a fin ray) from base along d, `side` across it."""
    u0, u1 = variant / nvar + 0.004, (variant + 1) / nvar - 0.004
    um = (u0 + u1) / 2
    tip = base + d * length
    if segs == 1:
        mesh.face(part, mat, [base - side * width / 2, tip, base + side * width / 2], rect, [(u0, 0.0), (um, 1.0), (u1, 0.0)], [ln, ln, ln], kind=kind, two=True)
        return
    mid = base + d * length * 0.55
    a0, a1 = base - side * width / 2, base + side * width / 2
    b0, b1 = mid - side * width * 0.4, mid + side * width * 0.4
    mesh.face(part, mat, [a0, b0, a1], rect, [(u0, 0.0), (u0 + 0.02, 0.55), (u1, 0.0)], [ln] * 3, kind=kind, two=True)
    mesh.face(part, mat, [a1, b0, b1], rect, [(u1, 0.0), (u0 + 0.02, 0.55), (u1 - 0.02, 0.55)], [ln] * 3, kind=kind, two=True)
    mesh.face(part, mat, [b0, tip, b1], rect, [(u0 + 0.02, 0.55), (um, 1.0), (u1 - 0.02, 0.55)], [ln] * 3, kind=kind, two=True)


def panel(mesh, part, mat, rect, P, nu, nv, two=True, kind=None, thick=None):
    """A surface P(u, v) -> Vector over [0,1]^2 cut nu x nv (a wing, a fin, a crest sail); with thick(u, v) its other face too
    (the faces wound outward: away from the other face)."""
    if thick:
        n0 = (P(0.6, 0.5) - P(0.4, 0.5)).cross(P(0.5, 0.6) - P(0.5, 0.4))
        if n0.dot(thick(0.5, 0.5)) > 0:  # (the front would face into the plate: walk it the other way)
            P0 = P
            P = lambda a, b: P0(a, 1 - b)
            t0 = thick
            thick = lambda a, b: t0(a, 1 - b)
    for i in range(nu):
        for j in range(nv):
            q = [(i / nu, j / nv), ((i + 1) / nu, j / nv), ((i + 1) / nu, (j + 1) / nv), (i / nu, (j + 1) / nv)]
            p = [P(*c) for c in q]
            for tri in ((0, 1, 2), (0, 2, 3)):
                mesh.face(part, mat, [p[k] for k in tri], rect, [q[k] for k in tri], None, kind=kind, two=two and thick is None)
            if thick:
                pb = [P(*c) - thick(*c) for c in q]
                for tri in ((0, 2, 1), (0, 3, 2)):
                    mesh.face(part, mat, [pb[k] for k in tri], rect, [q[k] for k in tri], None, kind=kind)
    if thick:  # (the rim between the two faces)
        edge = [(i / nu, 0.0) for i in range(nu)] + [(1.0, j / nv) for j in range(nv)] + [(1 - i / nu, 1.0) for i in range(nu)] + [(0.0, 1 - j / nv) for j in range(nv)]
        for k in range(len(edge)):
            a, b = edge[k], edge[(k + 1) % len(edge)]
            pa, pb_, qa, qb = P(*a), P(*b), P(*a) - thick(*a), P(*b) - thick(*b)
            mesh.face(part, mat, [pa, qa, pb_], rect, [a, a, b], None, kind='rim')
            mesh.face(part, mat, [pb_, qa, qb], rect, [b, a, b], None, kind='rim')


def eye(mesh, part, c, n, r, k):
    """A glossy dome of an eye, its own light (the material 'eye' is emissive)."""
    a = n.orthogonal().normalized()
    b = n.cross(a).normalized()
    tip = c + n * r * 0.55
    for j in range(k):
        p0 = c + (a * math.cos(2 * math.pi * j / k) + b * math.sin(2 * math.pi * j / k)) * r
        p1 = c + (a * math.cos(2 * math.pi * (j + 1) / k) + b * math.sin(2 * math.pi * (j + 1) / k)) * r
        p = [tip, p0, p1]
        if (p[1] - p[0]).cross(p[2] - p[0]).dot(n) < 0:
            p = [tip, p1, p0]
        mesh.face(part, 'eye', p, mesh_rect(mesh), [(0.5, 0.5)] * 3, None, kind='eye')


def mesh_rect(mesh):
    return next(iter(mesh.atlas.rects))


# ───────────── normals of the flat-made faces, smoothed within their own surface ─────────────
def smooth_flat(mesh):
    acc = {}
    key = lambda f, p: (f['part'], f['mat'], round(p.x, 3), round(p.y, 3), round(p.z, 3))
    for f in mesh.faces:
        p = f['pts']
        fn = (p[1] - p[0]).cross(p[2] - p[0])
        f['fn'] = fn.normalized() if fn.length > 1e-12 else V((0, 0, 1))
        if f['n'] is None:
            for q in p:
                acc.setdefault(key(f, q), []).append(f['fn'])
    for f in mesh.faces:
        if f['n'] is None:
            f['n'] = []
            for q in f['pts']:
                s = V((0, 0, 0))
                for n in acc[key(f, q)]:
                    if n.dot(f['fn']) > 0.6:
                        s += n
                f['n'].append(s.normalized() if s.length > 1e-9 else f['fn'])


def occlusion(mesh, reach=0.9, ground=True):
    """Per face corner, the share of the sky a point of the surface sees (blades left out of what shades)."""
    solid = [f for f in mesh.faces if f['kind'] not in ('tuft', 'feather')]
    verts, tris = [], []
    for f in solid:
        i = len(verts)
        verts += f['pts'][:3]
        tris.append((i, i + 1, i + 2))
    tree = BVHTree.FromPolygons(verts, tris)
    rng = random.Random(7)
    dirs = []
    while len(dirs) < 40:
        d = V((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1)))
        if 0.1 < d.length <= 1:
            dirs.append(d.normalized())
    cache = {}

    def ao(p, n):
        k = (round(p.x, 2), round(p.y, 2), round(p.z, 2), round(n.x, 1), round(n.y, 1), round(n.z, 1))
        if k not in cache:
            o = p + n * 0.012
            tot = hit = 0.0
            for d in dirs:
                c = d.dot(n)
                if c <= 0.1:
                    continue
                tot += c
                if tree.ray_cast(o, d, reach)[0] is not None or (ground and d.z < -0.05 and o.z + d.z * reach < 0):
                    hit += c
            cache[k] = 1 - hit / max(tot, 1e-6)
        return cache[k]

    for f in mesh.faces:
        f['ao'] = [1.0, 1.0, 1.0] if f['kind'] in ('tuft', 'feather') else [ao(p, n) for p, n in zip(f['pts'], f['n'])]


def noise3(P, scale, seed):
    """Value noise at points P (N, 3)."""
    q = P * scale
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)

    def h(dx, dy, dz):
        v = ((i[:, 0] + dx) * 374761393 + (i[:, 1] + dy) * 668265263 + (i[:, 2] + dz) * 2147483647 + seed * 1442695041) & 0xFFFFFFFF
        v = ((v ^ (v >> 13)) * 1274126177) & 0xFFFFFFFF
        return ((v ^ (v >> 16)) & 0xFFFF) / 65535.0

    x0 = h(0, 0, 0) * (1 - f[:, 0]) + h(1, 0, 0) * f[:, 0]
    x1 = h(0, 1, 0) * (1 - f[:, 0]) + h(1, 1, 0) * f[:, 0]
    x2 = h(0, 0, 1) * (1 - f[:, 0]) + h(1, 0, 1) * f[:, 0]
    x3 = h(0, 1, 1) * (1 - f[:, 0]) + h(1, 1, 1) * f[:, 0]
    return (x0 * (1 - f[:, 1]) + x1 * f[:, 1]) * (1 - f[:, 2]) + (x2 * (1 - f[:, 1]) + x3 * f[:, 1]) * f[:, 2]


def cells3(P, scale, seed):
    """Distance to the nearest of a jittered lattice's points (Worley), at points P (N, 3), in cells."""
    q = P * scale
    i = np.floor(q).astype(np.int64)
    best = np.full(len(P), 9.0)
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                c = i + np.array([dx, dy, dz])
                h = (c[:, 0] * 73856093 ^ c[:, 1] * 19349663 ^ c[:, 2] * 83492791 ^ seed * 2654435761) & 0xFFFFFFFF
                j = np.stack([((h >> s) & 0x3FF) / 1023.0 for s in (0, 10, 20)], 1)
                best = np.minimum(best, np.linalg.norm(c + 0.15 + 0.7 * j - q, axis=1))
    return best


def paint_masks(mesh, regions, size):
    """The masks texture (see the header): regions(mat, rect, p (N,3), n (N,3), uv (N,2) in the rect) -> (shade 0..1.3, stripes 0..1, spots 0..1, region 0..1)
    for the texels of each face; the blades' strips (rect 'tuft' or 'feather') painted by regions too, with p None."""
    img = np.zeros((size, size, 4))
    done = np.zeros((size, size), bool)
    for rect in ('tuft', 'feather'):
        if rect not in mesh.atlas.rects:
            continue
        x0, y0, w, h = mesh.atlas.rects[rect]
        yy, xx = np.mgrid[0:h, 0:w]
        uv = np.stack([xx.ravel() / max(w - 1, 1), yy.ravel() / max(h - 1, 1)], 1)
        s, a, b, r = regions('blade', rect, None, None, uv)
        img[y0:y0 + h, x0:x0 + w] = np.stack([s, a, b, r], 1).reshape(h, w, 4)
        done[y0:y0 + h, x0:x0 + w] = True
    for f in mesh.faces:
        if f['kind'] in ('tuft', 'feather', 'eye'):
            continue
        uv = np.array(f['uv']) * size - 0.5
        P = np.array([list(p) for p in f['pts']])
        N = np.array([list(n) for n in f['n']])
        A = np.array(f['ao'])
        mn = np.clip(np.floor(uv.min(0) - 1).astype(int), 0, size - 1)
        mx = np.clip(np.ceil(uv.max(0) + 1).astype(int), 0, size - 1)
        gx, gy = np.meshgrid(np.arange(mn[0], mx[0] + 1), np.arange(mn[1], mx[1] + 1))
        g = np.stack([gx.ravel(), gy.ravel()], 1).astype(float)
        d = (uv[1, 1] - uv[2, 1]) * (uv[0, 0] - uv[2, 0]) + (uv[2, 0] - uv[1, 0]) * (uv[0, 1] - uv[2, 1])
        if abs(d) < 1e-9:
            continue
        l0 = ((uv[1, 1] - uv[2, 1]) * (g[:, 0] - uv[2, 0]) + (uv[2, 0] - uv[1, 0]) * (g[:, 1] - uv[2, 1])) / d
        l1 = ((uv[2, 1] - uv[0, 1]) * (g[:, 0] - uv[2, 0]) + (uv[0, 0] - uv[2, 0]) * (g[:, 1] - uv[2, 1])) / d
        L0 = np.stack([l0, l1, 1 - l0 - l1], 1)
        inside = (L0 > -0.12).all(1)
        if not inside.any():
            continue
        L = np.clip(L0[inside], 0, 1)
        L /= L.sum(1)[:, None]
        gi = g[inside].astype(int)
        keep = ~done[gi[:, 1], gi[:, 0]] | (L0[inside] > -0.001).all(1)
        L, gi = L[keep], gi[keep]
        if not len(gi):
            continue
        p, n = L @ P, L @ N
        n /= np.maximum(np.linalg.norm(n, axis=1), 1e-9)[:, None]
        x, y, w, h = mesh.atlas.rects[f['rect']]
        ruv = np.stack([(gi[:, 0] - x) / max(w - 1, 1), (gi[:, 1] - y) / max(h - 1, 1)], 1)
        s, a, b, r = regions(f['mat'], f['rect'], p, n, ruv)
        ao = np.clip(L @ A, 0, 1)
        s = s * (0.38 + 0.62 * ao)
        img[gi[:, 1], gi[:, 0]] = np.stack([s, a, b, r], 1)
        done[gi[:, 1], gi[:, 0]] = True
    for _ in range(6):  # (the painted texels grown into the empty ones round them, so the smaller copies don't darken at seams)
        for ax, sh in ((0, 1), (0, -1), (1, 1), (1, -1)):
            d2 = np.roll(done, sh, ax)
            take = d2 & ~done
            img[take] = np.roll(img, sh, ax)[take]
            done |= take
    img[~done] = (0.8, 0, 0, 0.2)
    out = np.zeros((size, size, 4))
    out[..., 0] = np.clip(img[..., 0] / 1.25, 0, 1) * 255  # (shade: 1.0 is 204, so up to 1.25 brighter)
    out[..., 1:4] = np.clip(img[..., 1:4], 0, 1) * 255
    return np.clip(np.round(out), 0, 255).astype(np.uint8)


def write_png(path, img):
    h, w, c = img.shape
    raw = b''.join(b'\x00' + img[y].tobytes() for y in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xFFFFFFFF)
    ct = 6 if c == 4 else 2
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, ct, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


def r4(x):
    return round(float(x), 4) + 0.0


def export(mesh, lod, bounds, header, parts):
    """One level as the fauna handover (assetType "fauna", rig "parts": tools/fauna-import.mjs importRigid). parts: [(name, parent, pivot)]."""
    ext, by = [], {name: [] for name, _, _ in parts}
    for i, f in enumerate(mesh.faces):
        fid = f'f{i}'
        by[f['part']].append(fid)
        d = {'id': fid, 'material': f['mat'], 'vertices': [[r4(c) for c in p] for p in f['pts']], 'uv': [[r4(u), r4(v)] for u, v in f['uv']],
             'normals': [[round(float(c), 3) + 0.0 for c in n] for n in f['n']]}
        if f['two']:
            d['twoSided'] = True
        ext.append(d)
    pts = [p for f in mesh.faces for p in f['pts']]
    F = dict(header)
    F.update({'rig': 'parts', 'lod': lod, 'units': 'm', 'axes': '+x ahead, +y right, +z up',
              'dimensions': {**header.get('dimensions', {}), 'length': r4(max(p.x for p in pts) - min(p.x for p in pts)), 'width': r4(max(p.y for p in pts) - min(p.y for p in pts)), 'height': r4(max(p.z for p in pts))},
              'bounds': bounds, 'bones': [{'name': n, 'parent': p, 'pivot': [r4(c) for c in q]} for n, p, q in parts]})
    return {'assetType': 'fauna', 'fauna': F, 'parts': [{'name': n, 'list': 'exterior', 'faces': by[n]} for n, _, _ in parts], 'exterior': ext}


def write_creature(out, cid, meshes, header, parts, materials, regions, tex_size, ground=True):
    """Smooths, shades (AO), paints the masks and writes geometry.json, geometry-lod1.json, geometry-lod2.json, materials.json, textures/<id>.png."""
    os.makedirs(os.path.join(out, 'textures'), exist_ok=True)
    for m in meshes:
        smooth_flat(m)
        if ground:
            for f in m.faces:  # (nothing under the ground the feet stand on)
                for p in f['pts']:
                    p.z = max(p.z, 0.0)
    occlusion(meshes[0], ground=ground)
    write_png(os.path.join(out, 'textures', f'{cid}.png'), paint_masks(meshes[0], regions, tex_size))
    pts = [p for f in meshes[0].faces for p in f['pts']]
    bounds = {'min': [r4(min(p[i] for p in pts)) for i in range(3)], 'max': [r4(max(p[i] for p in pts)) for i in range(3)]}
    counts = []
    for lod, m in enumerate(meshes):
        name = 'geometry.json' if lod == 0 else f'geometry-lod{lod}.json'
        with open(os.path.join(out, name), 'w') as fh:
            json.dump(export(m, lod, bounds, header, parts), fh, separators=(',', ':'))
        counts.append(m.tris())
    with open(os.path.join(out, 'materials.json'), 'w') as fh:
        json.dump({'masks': True, 'materials': {k: {'label': l, 'color': c, **({'emissive': True} if k == 'eye' else {'texture': f'{cid}.png'})} for k, (l, c) in materials.items()}}, fh, indent=1)
    return counts, bounds
