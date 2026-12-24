"""The Frosthorn, Kelvaris's herd grazer (assets/concepts/kelvaris/kelvaris-fauna-sheet-1.jpg, adapted, not copied: a shaggy, humped
ice-plains grazer, 2.5 m at the shoulder, a blue bony face shield and ridged hollow horns).

Run with the venv's python:  bpyenv/bin/python tools/blender/frosthorn.py [--render out.png]
It writes assets/fauna/frosthorn/{geometry.json, geometry-lod1.json, geometry-lod2.json, materials.json, textures/frosthorn.png};
then `node tools/model-import.mjs frosthorn` packs them into src/fauna/data/frosthorn.js. Deterministic: one seed, no clock.

The frame is the game's (+x ahead, +y right, +z up, meters, feet on z = 0, standing). The animal is rigid parts on a tree (PARTS:
name, parent, pivot): src/fauna/frosthorn-rig.js turns them. Fur is tufts (blades) laid over a lofted body, lit by the body's own
normal. UVs are laid out by hand (ATLAS) and the texture is painted in numpy from each texel's 3D point, with ambient occlusion
cast with mathutils' BVH.
"""
import json, math, os, sys, struct, zlib, random
import numpy as np
import bpy  # noqa: F401  (mathutils comes with it)
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'assets', 'fauna', 'frosthorn')
TEX = 1024
V = Vector

# ───────────── the rig: rigid parts, each turned about its pivot (parents first) ─────────────
FRONT = dict(hip=(0.78, 0.56, 1.52), knee=(0.90, 0.60, 0.74), ankle=(0.84, 0.62, 0.20))
HIND = dict(hip=(-1.18, 0.52, 1.46), knee=(-1.36, 0.58, 0.76), ankle=(-1.20, 0.60, 0.20))
LEGS = [('fl', FRONT, -1), ('fr', FRONT, 1), ('hl', HIND, -1), ('hr', HIND, 1)]  # (side -1: left, y < 0)
PARTS = [('body', None, (0.0, 0.0, 1.8)), ('neck', 'body', (1.05, 0.0, 1.95)), ('head', 'neck', (1.95, 0.0, 1.72)), ('tail', 'body', (-1.92, 0.0, 1.95))]
for leg, L, s in LEGS:
    at = lambda p: (p[0], p[1] * s, p[2])
    PARTS += [(leg + '_up', 'body', at(L['hip'])), (leg + '_low', leg + '_up', at(L['knee'])), (leg + '_foot', leg + '_low', at(L['ankle']))]

MATERIALS = {
    'fur': ('Shaggy frost fur', '#c9cedd'), 'hide': ('Dark leg hide', '#3b4152'), 'plate': ('Blue face shield', '#2a4f86'),
    'horn': ('Ridged horn', '#aeb2bb'), 'hoof': ('Hoof and claw', '#1d212c'), 'eye': ('Glowing eye', '#6fe0ff'),
}

# ───────────── the atlas: each surface's rectangle (x, y, w, h) in texels ─────────────
ATLAS = {
    'body': (0, 0, 640, 384), 'neck': (640, 0, 384, 256), 'head': (640, 256, 384, 256), 'plate': (0, 384, 384, 384), 'horn': (384, 384, 640, 128),
    'leg_up': (384, 512, 320, 256), 'leg_low': (704, 512, 320, 256), 'foot': (0, 768, 256, 256), 'tuft': (256, 768, 768, 256),
}
TUFTS = 8  # (fur blade variants side by side in the tuft rectangle)


class Mesh:
    def __init__(self):
        self.faces = []  # dict(part, mat, pts [Vector], uv [(u,v) 0..1 of the atlas], n [Vector] or None, kind, flow)

    def face(self, part, mat, pts, rect, uvl, normals=None, kind=None, ref=None):
        """uvl: the corners' places inside `rect`, each 0..1."""
        x, y, w, h = ATLAS[rect]
        uv = [((x + 0.5 + min(max(a, 0), 1) * (w - 1)) / TEX, (y + 0.5 + min(max(b, 0), 1) * (h - 1)) / TEX) for a, b in uvl]
        self.faces.append(dict(part=part, mat=mat, pts=[V(p) for p in pts], uv=uv, n=[V(n) for n in normals] if normals else None, kind=kind, rect=rect, ref=ref))

    def tris(self):
        return sum(len(f['pts']) - 2 for f in self.faces)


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


class Loft:
    """A tube along keys (x, y, z, half width, half height); ring angle 0 at the top, going over the right side."""

    def __init__(self, keys, wobble=0.0, seed=1, flat=0.0):
        self.keys, self.wobble, self.seed, self.flat = keys, wobble, seed, flat

    def frame(self, s):
        t = s * (len(self.keys) - 1)
        c = spline(self.keys, t)
        a = spline(self.keys, max(t - 0.02, 0))
        b = spline(self.keys, min(t + 0.02, len(self.keys) - 1))
        d = V((b[0] - a[0], b[1] - a[1], b[2] - a[2])).normalized()
        right = V((0, 1, 0))
        up = d.cross(right)
        if up.length < 1e-4:
            up = V((0, 0, 1))
        up.normalize()
        if up.z < 0 and abs(d.z) < 0.9:
            up = -up
        right = up.cross(d).normalized()
        if right.y < 0:
            right = -right
        return V(c[:3]), d, right, up, max(c[3], 0.001), max(c[4], 0.001)

    def point(self, s, a, grow=0.0):
        c, d, r, u, w, h = self.frame(s)
        k = 1.0 + self.wobble * math.sin(a * 3 + s * 17 + self.seed) * math.sin(s * 11 + self.seed * 2)
        ca, sa = math.cos(a), math.sin(a)
        if self.flat and ca < 0:  # (a flatter belly)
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

    def build(self, mesh, part, mat, rect, nl, na, vflip=False, cap0=True, cap1=True):
        for i in range(nl):
            s0, s1 = i / nl, (i + 1) / nl
            for j in range(na):
                a0, a1 = 2 * math.pi * j / na, 2 * math.pi * (j + 1) / na
                pts = [self.point(s0, a0), self.point(s1, a0), self.point(s1, a1), self.point(s0, a1)]
                ns = [self.normal(s0, a0), self.normal(s1, a0), self.normal(s1, a1), self.normal(s0, a1)]
                uv = [(s0, j / na), (s1, j / na), (s1, (j + 1) / na), (s0, (j + 1) / na)]
                for tri in ((0, 1, 2), (0, 2, 3)):
                    mesh.face(part, mat, [pts[k] for k in tri], rect, [uv[k] for k in tri], [ns[k] for k in tri])
        for s, cap, sign in ((0.0, cap0, -1), (1.0, cap1, 1)):
            if not cap:
                continue
            c, d = self.frame(s)[0], self.frame(s)[1]
            tip = c + d * (sign * 0.06 * min(self.frame(s)[4], 0.5) * 3)
            for j in range(na):
                a0, a1 = 2 * math.pi * j / na, 2 * math.pi * (j + 1) / na
                p0, p1 = self.point(s, a0), self.point(s, a1)
                pts = [tip, p1, p0] if sign > 0 else [tip, p0, p1]
                mesh.face(part, mat, pts, rect, [(s, (j + 0.5) / na)] * 3, [d * sign, self.normal(s, a1 if sign > 0 else a0), self.normal(s, a0 if sign > 0 else a1)])


# the lofts of the animal (the same at every level: only how finely they are cut, so the silhouettes match)
BODY = Loft([(-2.02, 0, 1.78, 0.22, 0.24), (-1.72, 0, 1.76, 0.58, 0.52), (-1.15, 0, 1.70, 0.74, 0.66), (-0.45, 0, 1.68, 0.76, 0.72),
             (0.25, 0, 1.86, 0.88, 0.92), (0.80, 0, 1.92, 0.86, 0.96), (1.20, 0, 1.80, 0.66, 0.74), (1.45, 0, 1.70, 0.40, 0.46)], wobble=0.04, seed=3, flat=0.12)
NECK = Loft([(0.95, 0, 1.92, 0.58, 0.68), (1.40, 0, 1.86, 0.46, 0.56), (1.82, 0, 1.76, 0.36, 0.42), (2.08, 0, 1.68, 0.30, 0.34)], wobble=0.03, seed=8)
HEAD = Loft([(1.86, 0, 1.80, 0.34, 0.36), (2.14, 0, 1.68, 0.38, 0.40), (2.42, 0, 1.42, 0.29, 0.30), (2.62, 0, 1.12, 0.19, 0.20), (2.68, 0, 0.98, 0.09, 0.10)], seed=5)
TAIL = Loft([(-1.90, 0, 1.98, 0.17, 0.17), (-2.18, 0, 1.86, 0.15, 0.17), (-2.40, 0, 1.55, 0.11, 0.13), (-2.48, 0, 1.28, 0.04, 0.05)], wobble=0.08, seed=4)


def leg_lofts(L, s):
    y = lambda p: p[1] * s
    hip, knee, ankle = L['hip'], L['knee'], L['ankle']
    front = L is FRONT
    up = Loft([(hip[0] - 0.02, y(hip) * 0.88, hip[2] + 0.34, 0.24, 0.30), (hip[0], y(hip), hip[2], 0.29 if front else 0.31, 0.34 if front else 0.42),
               ((hip[0] + knee[0]) / 2, (y(hip) + y(knee)) / 2, (hip[2] + knee[2]) / 2, 0.23, 0.27 if front else 0.31), (knee[0], y(knee), knee[2] - 0.04, 0.17, 0.19)], seed=11)
    low = Loft([(knee[0], y(knee), knee[2] + 0.07, 0.17, 0.19), ((knee[0] + ankle[0]) / 2, (y(knee) + y(ankle)) / 2, (knee[2] + ankle[2]) / 2, 0.135, 0.15), (ankle[0], y(ankle), ankle[2] - 0.02, 0.155, 0.17)], seed=13)
    foot = Loft([(ankle[0], y(ankle), ankle[2] + 0.04, 0.16, 0.17), (ankle[0] + 0.05, y(ankle), 0.10, 0.22, 0.24), (ankle[0] + 0.07, y(ankle), 0.005, 0.23, 0.26)], seed=17)
    return up, low, foot


# ───────────── fur ─────────────
def tuft(mesh, rng, part, loft, s, a, length, width, lift, segs, hang=0.55, back=1.0):
    p = loft.point(s, a)
    n = loft.normal(s, a)
    flow = V((-back, 0, -hang))
    t = flow - n * flow.dot(n)
    if t.length < 0.2:
        t = V((0, 0, -1)) - n * V((0, 0, -1)).dot(n)
    if t.length < 0.05:
        t = V((-1, 0, 0))
    t.normalize()
    side = n.cross(t).normalized()
    v = rng.randrange(TUFTS)
    u0, u1 = v / TUFTS + 0.004, (v + 1) / TUFTS - 0.004
    um = (u0 + u1) / 2
    d = (t + n * lift).normalized()
    base = p - n * 0.03
    jit = side * rng.uniform(-0.25, 0.25) * width
    mid = base + d * length * 0.55 + n * 0.03 + jit * 0.5
    tip = base + d * length + V((0, 0, -0.06 * length)) + jit
    if tip.z < 0.45 and part == 'body':
        tip.z = 0.45
    ln = (n + t * 0.15).normalized()
    if segs == 1:
        mesh.face(part, 'fur', [base - side * width / 2, tip, base + side * width / 2], 'tuft', [(u0, 0.0), (um, 1.0), (u1, 0.0)], [ln, ln, ln], kind='tuft')
        return
    a0, a1 = base - side * width / 2, base + side * width / 2
    b0, b1 = mid - side * width * 0.36, mid + side * width * 0.36
    mesh.face(part, 'fur', [a0, b0, a1], 'tuft', [(u0, 0.0), (u0 + 0.02, 0.55), (u1, 0.0)], [ln, ln, ln], kind='tuft')
    mesh.face(part, 'fur', [a1, b0, b1], 'tuft', [(u1, 0.0), (u0 + 0.02, 0.55), (u1 - 0.02, 0.55)], [ln, ln, ln], kind='tuft')
    mesh.face(part, 'fur', [b0, tip, b1], 'tuft', [(u0 + 0.02, 0.55), (um, 1.0), (u1 - 0.02, 0.55)], [ln, ln, ln], kind='tuft')


def fur(mesh, lod):
    rng = random.Random(1102)
    k = 1.0 if lod == 0 else 2.0  # (the light level's blades are fewer, longer and wider: the same outline)

    def cover(part, loft, rows, cols, s_range, length, width, lift, segs, skip=None, hang=0.55, back=1.0):
        for i in range(rows):
            for j in range(cols):
                s = lerp(*s_range, (i + rng.uniform(0.15, 0.85)) / rows)
                a = 2 * math.pi * (j + rng.uniform(0.0, 1.0) + (i % 2) * 0.5) / cols
                if skip and skip(s, a):
                    continue
                L = length(s, a) if callable(length) else length
                tuft(mesh, rng, part, loft, s, a, L * rng.uniform(0.8, 1.25) * (1 if lod == 0 else 1.25), width * rng.uniform(0.8, 1.2) * k, lift * rng.uniform(0.6, 1.4), segs, hang, back)

    under = lambda a: math.cos(a) < -0.6
    if lod == 0:
        cover('body', BODY, 22, 31, (0.03, 0.97), lambda s, a: 0.52 if math.cos(a) < 0 else 0.30 + 0.14 * max(0, math.sin((s - 0.35) * 3.5)), 0.17, 0.30, 3,
              skip=lambda s, a: under(a) and 0.2 < s < 0.7 and int(s * 97) % 2 == 0)
        cover('neck', NECK, 9, 21, (0.02, 0.86), lambda s, a: 0.62 if math.cos(a) < -0.1 else 0.36, 0.17, 0.32, 3, hang=1.1, back=0.8)
        cover('tail', TAIL, 7, 9, (0.05, 0.98), 0.34, 0.12, 0.30, 3)
        cover('head', HEAD, 4, 12, (0.0, 0.34), 0.30, 0.13, 0.35, 3, skip=lambda s, a: math.cos(a) > 0.15, hang=1.2, back=0.6)
    else:
        cover('body', BODY, 9, 17, (0.04, 0.96), lambda s, a: 0.55 if math.cos(a) < 0 else 0.34, 0.20, 0.30, 1)
        cover('neck', NECK, 3, 10, (0.05, 0.85), lambda s, a: 0.62 if math.cos(a) < -0.1 else 0.36, 0.18, 0.32, 1, hang=1.1, back=0.8)
        cover('tail', TAIL, 2, 5, (0.1, 0.9), 0.36, 0.14, 0.30, 1)
    for leg, L, sgn in LEGS:  # (a skirt of long fur over each upper leg)
        up = leg_lofts(L, sgn)[0]
        cover(leg + '_up', up, 5 if lod == 0 else 2, 11 if lod == 0 else 5, (0.12, 0.72), 0.34, 0.12, 0.22, 3 if lod == 0 else 1, hang=2.2, back=0.35)


# ───────────── horns, face shield, eyes, hooves ─────────────
def horn(mesh, part, keys, radii, nl, na, ridge, sgn):
    """A hollow ridged horn along keys (x, y, z): ringed ridges, the tip open and dark inside."""
    pts = [(k[0], k[1] * sgn, k[2]) for k in keys]

    def ring(i):
        s = i / nl
        t = s * (len(pts) - 1)
        c = V(spline(pts, t))
        d = (V(spline(pts, min(t + 0.03, len(pts) - 1))) - V(spline(pts, max(t - 0.03, 0)))).normalized()
        a = d.orthogonal().normalized()
        ref = V((0, 0, 1)) - d * d.z
        a = ref.normalized() if ref.length > 0.1 else V((1, 0, 0))
        b = d.cross(a).normalized()
        r = spline([(x,) for x in radii], s * (len(radii) - 1))[0]
        r *= 1.0 + ridge * (0.5 if i % 2 else -0.35) * (1 - s * 0.6)
        return c, a, b, max(r, 0.012), d

    rings = [ring(i) for i in range(nl + 1)]
    P = lambda i, j: rings[i][0] + (rings[i][1] * math.cos(2 * math.pi * j / na) + rings[i][2] * math.sin(2 * math.pi * j / na)) * rings[i][3]
    N = lambda i, j: (rings[i][1] * math.cos(2 * math.pi * j / na) + rings[i][2] * math.sin(2 * math.pi * j / na)).normalized()
    for i in range(nl):
        for j in range(na):
            q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            uv = [(a / nl, b / na) for a, b in q]
            p = [P(*c) for c in q]
            nrm = (p[1] - p[0]).cross(p[2] - p[0])
            out = N(i, j)
            order = ((0, 1, 2), (0, 2, 3)) if nrm.dot(out) > 0 else ((0, 2, 1), (0, 3, 2))
            for tri in order:
                mesh.face(part, 'horn', [p[c] for c in tri], 'horn', [uv[c] for c in tri], [N(*q[c]) for c in tri])
    c, a, b, r, d = rings[nl]
    deep = c - d * 0.05
    for j in range(na):
        p0, p1 = P(nl, j), P(nl, j + 1)
        mesh.face(part, 'hoof', [deep, p0, p1], 'horn', [(1, 0.5)] * 3, None, kind='hollow')


def plate_point(u, v, grow):
    """A point on the face shield: u along the face (0 brow .. 1 muzzle tip), v across (-1..1)."""
    s = lerp(0.14, 0.93, u)
    half = lerp(1.75, 1.05, u) * (1 - 0.25 * max(0, u - 0.8) / 0.2)  # (the angle it wraps round)
    a = v * half
    ridge = 0.075 * max(0, 1 - abs(v) * 4) + 0.035 * max(0, 1 - abs(abs(v) - 0.66) * 7)
    lip = 0.05 * max(0, abs(v) - 0.85) / 0.15
    step = 0.018 * (int(u * 6) % 2)  # (growth ridges)
    return HEAD.point(s, a, grow + ridge + lip + step)


def face_shield(mesh, nu, nv):
    for i in range(nu):
        for j in range(nv):
            q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            uv = [(a / nu, b / nv) for a, b in q]
            p = [plate_point(a / nu, b / nv * 2 - 1, 0.055) for a, b in q]
            c = HEAD.frame(lerp(0.14, 0.93, (i + 0.5) / nu))[0]
            nrm = (p[1] - p[0]).cross(p[2] - p[0])
            order = ((0, 1, 2), (0, 2, 3)) if nrm.dot(p[0] - c) > 0 else ((0, 2, 1), (0, 3, 2))
            for tri in order:
                mesh.face('head', 'plate', [p[k] for k in tri], 'plate', [uv[k] for k in tri], None, kind='plate')
    # its rim: a skirt down to the hide, so it stands proud of the head
    edge = [(i / nu, -1.0) for i in range(nu + 1)] + [(1.0, j / nv * 2 - 1) for j in range(1, nv + 1)] + [(i / nu, 1.0) for i in range(nu - 1, -1, -1)] + [(0.0, j / nv * 2 - 1) for j in range(nv - 1, 0, -1)]
    for k in range(len(edge)):
        a, b = edge[k], edge[(k + 1) % len(edge)]
        pa, pb = plate_point(a[0], a[1], 0.055), plate_point(b[0], b[1], 0.055)
        qa, qb = plate_point(a[0], a[1], -0.02), plate_point(b[0], b[1], -0.02)
        for tri, uv in (((pa, qa, pb), ((0.02, 0.02), (0.02, 0.01), (0.06, 0.02))), ((pb, qa, qb), ((0.06, 0.02), (0.02, 0.01), (0.06, 0.01)))):
            mesh.face('head', 'plate', list(tri), 'plate', list(uv), None, kind='rim')


def spike(mesh, part, mat, rect, base_c, tip, rad, n, nseg=1, bend=V((0, 0, 0))):
    d = tip - base_c
    a = d.orthogonal().normalized()
    b = d.normalized().cross(a).normalized()
    ring = lambda t, j: base_c + d * t + bend * math.sin(math.pi * t) + (a * math.cos(2 * math.pi * j / n) + b * math.sin(2 * math.pi * j / n)) * rad * (1 - t)
    for i in range(nseg):
        t0, t1 = i / nseg, (i + 1) / nseg
        for j in range(n):
            q = [ring(t0, j), ring(t1, j), ring(t1, j + 1), ring(t0, j + 1)]
            tris = [(0, 1, 3)] if i == nseg - 1 else [(0, 1, 2), (0, 2, 3)]
            if i == nseg - 1:
                q = [ring(t0, j), tip + bend * 0, None, ring(t0, j + 1)]
            for tri in tris:
                p = [q[k] for k in tri]
                nrm = (p[1] - p[0]).cross(p[2] - p[0])
                mid = base_c + d * ((t0 + t1) / 2)
                if nrm.dot((p[0] + p[1] + p[2]) / 3 - mid) < 0:
                    p = [p[0], p[2], p[1]]
                mesh.face(part, mat, p, rect, [(t0, j / n), (t1, j / n), (t0, (j + 1) / n)], None, kind='spike')


def build(lod):
    m = Mesh()
    fine = (30, 26) if lod == 0 else (7, 10) if lod == 1 else (4, 7)
    BODY.build(m, 'body', 'fur', 'body', *fine)
    NECK.build(m, 'neck', 'fur', 'neck', *((11, 18) if lod == 0 else (3, 8) if lod == 1 else (2, 5)), cap0=False)
    HEAD.build(m, 'head', 'fur', 'head', *((14, 18) if lod == 0 else (4, 8) if lod == 1 else (3, 5)), cap0=lod < 2)
    TAIL.build(m, 'tail', 'fur', 'body', *((9, 9) if lod == 0 else (3, 5) if lod == 1 else (2, 4)), cap0=False)
    for leg, L, sgn in LEGS:
        up, low, foot = leg_lofts(L, sgn)
        up.build(m, leg + '_up', 'fur', 'leg_up', *((8, 12) if lod == 0 else (3, 6) if lod == 1 else (1, 4)), cap0=lod < 2, cap1=lod == 0)
        low.build(m, leg + '_low', 'hide', 'leg_low', *((8, 11) if lod == 0 else (2, 6) if lod == 1 else (1, 4)), cap0=lod == 0, cap1=lod == 0)
        foot.build(m, leg + '_foot', 'hide', 'foot', *((5, 12) if lod == 0 else (2, 6) if lod == 1 else (1, 4)), cap0=lod == 0, cap1=lod < 2)
        ax, ay = L['ankle'][0], L['ankle'][1] * sgn
        if lod < 2:  # (three claws forward, a dew claw behind)
            for k, dy in enumerate((-0.14, 0.0, 0.14)):
                base = V((ax + 0.22 - abs(dy) * 0.3, ay + dy, 0.10))
                spike(m, leg + '_foot', 'hoof', 'foot', base, base + V((0.24 - abs(dy) * 0.3, dy * 0.45, -0.098)), 0.085 if lod == 0 else 0.11, 7 if lod == 0 else 3, 3 if lod == 0 else 1, V((0, 0, 0.035)))
            if lod == 0:
                base = V((ax - 0.15, ay, 0.26))
                spike(m, leg + '_foot', 'hoof', 'foot', base, base + V((-0.16, 0, -0.10)), 0.05, 6, 2)
                for k in range(5):  # (frost spurs up the shank)
                    base = V((lerp(L['knee'][0], L['ankle'][0], 0.15 + k * 0.14) - 0.10, ay, lerp(L['knee'][2], L['ankle'][2], 0.15 + k * 0.14)))
                    spike(m, leg + '_low', 'horn', 'horn', base, base + V((-0.17 + k * 0.015, 0, -0.07)), 0.035, 5)
    # the horns: two great ones from the brow, out, back over, then sweeping forward and down past the face; two short ones from the cheeks
    for sgn in (-1, 1):
        horn(m, 'head', [(2.04, 0.24, 1.98), (1.90, 0.62, 2.42), (2.02, 0.92, 2.78), (2.46, 1.02, 2.80), (2.92, 0.90, 2.46), (3.12, 0.70, 2.02)],
             [0.16, 0.14, 0.115, 0.085, 0.05, 0.012], *((34, 12) if lod == 0 else (8, 5) if lod == 1 else (4, 3)), 0.30 if lod == 0 else 0.0, sgn)
        horn(m, 'head', [(2.16, 0.33, 1.58), (2.30, 0.66, 1.36), (2.70, 0.74, 1.20), (3.02, 0.60, 1.34)],
             [0.11, 0.085, 0.05, 0.01], *((18, 10) if lod == 0 else (5, 4) if lod == 1 else (2, 3)), 0.28 if lod == 0 else 0.0, sgn)
    face_shield(m, *((24, 20) if lod == 0 else (6, 6) if lod == 1 else (3, 4)))
    # crest points along the shield's middle and the hooked point at the muzzle
    crest = [0.1, 0.24, 0.38, 0.52, 0.66] if lod == 0 else [0.15, 0.5] if lod == 1 else []
    for i, u in enumerate(crest):
        base = plate_point(u, 0.0, 0.03)
        n = (base - HEAD.frame(lerp(0.14, 0.93, u))[0]).normalized()
        spike(m, 'head', 'plate', 'plate', base, base + n * (0.19 - i * 0.022) + V((-0.10, 0, 0.04)), 0.055, 5 if lod == 0 else 3, 2 if lod == 0 else 1)
    for sgn in (-1, 1):
        base = plate_point(0.94, sgn * 0.55, 0.03)
        spike(m, 'head', 'plate', 'plate', base, base + V((-0.02, sgn * 0.04, -0.30)), 0.07 if lod == 0 else 0.09, 7 if lod == 0 else 3, 4 if lod == 0 else 1, V((0.07, 0, 0)))
        # the eyes: two a side, set in the shield, glowing
        for u, v, r in ((0.36, 0.56, 0.060), (0.50, 0.66, 0.038)):
            if lod == 2 and r < 0.05:
                continue
            c = plate_point(u, v * sgn, 0.082)
            n = (c - HEAD.frame(lerp(0.14, 0.93, u))[0]).normalized()
            a = n.orthogonal().normalized()
            b = n.cross(a).normalized()
            k = 9 if lod == 0 else 4
            tip = c + n * r * 0.55
            for j in range(k):
                p0 = c + (a * math.cos(2 * math.pi * j / k) + b * math.sin(2 * math.pi * j / k)) * r
                p1 = c + (a * math.cos(2 * math.pi * (j + 1) / k) + b * math.sin(2 * math.pi * (j + 1) / k)) * r
                p = [tip, p0, p1]
                if (p[1] - p[0]).cross(p[2] - p[0]).dot(n) < 0:
                    p = [tip, p1, p0]
                m.face('head', 'eye', p, 'plate', [(0.5, 0.5)] * 3, None, kind='eye')
    if lod < 2:
        fur(m, lod)
    return m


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


# ───────────── the texture ─────────────
def occlusion(mesh):
    """Per face corner, the share of the sky a point of the surface sees (the fur's blades left out of what shades)."""
    solid = [f for f in mesh.faces if f['kind'] not in ('tuft',)]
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
            o = p + n * 0.025
            tot = hit = 0.0
            for d in dirs:
                c = d.dot(n)
                if c <= 0.1:
                    continue
                tot += c
                if tree.ray_cast(o, d, 0.9)[0] is not None or (d.z < -0.05 and o.z + d.z * 0.9 < 0):
                    hit += c
            cache[k] = 1 - hit / max(tot, 1e-6)
        return cache[k]

    for f in mesh.faces:
        f['ao'] = [1.0, 1.0, 1.0] if f['kind'] == 'tuft' else [ao(p, n) for p, n in zip(f['pts'], f['n'])]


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


def mix(a, b, t):
    t = np.clip(t, 0, 1)[:, None]
    return a * (1 - t) + np.array(b, float) * t


def paint(mesh):
    img = np.zeros((TEX, TEX, 3))
    done = np.zeros((TEX, TEX), bool)
    # the fur blades' strips: a dark root to a bright tip, hairs along it
    x0, y0, w, h = ATLAS['tuft']
    yy, xx = np.mgrid[0:h, 0:w]
    v = yy / (h - 1)
    var = (xx * TUFTS // w)
    u = (xx * TUFTS / w) % 1
    base = np.array([152, 160, 188.]) + (np.array([238, 240, 247.]) - np.array([152, 160, 188.])) * np.clip(v * 1.25, 0, 1)[..., None]
    P = np.stack([xx.ravel() * 0.11 + var.ravel() * 31, yy.ravel() * 0.012, np.zeros(w * h)], 1)
    hair = noise3(P, 1.0, 3).reshape(h, w)
    base *= (0.86 + 0.26 * hair)[..., None]
    base *= (1 - 0.14 * np.abs(u - 0.5) * 2)[..., None]
    base *= np.where(var % 4 == 3, 0.90, 1.0)[..., None]
    img[y0:y0 + h, x0:x0 + w] = base
    done[y0:y0 + h, x0:x0 + w] = True
    for f in mesh.faces:
        if f['kind'] in ('tuft', 'eye'):
            continue
        uv = np.array(f['uv']) * TEX - 0.5
        P = np.array([list(p) for p in f['pts']])
        N = np.array([list(n) for n in f['n']])
        A = np.array(f['ao'])
        mn = np.floor(uv.min(0) - 1).astype(int)
        mx = np.ceil(uv.max(0) + 1).astype(int)
        mn = np.clip(mn, 0, TEX - 1)
        mx = np.clip(mx, 0, TEX - 1)
        gx, gy = np.meshgrid(np.arange(mn[0], mx[0] + 1), np.arange(mn[1], mx[1] + 1))
        g = np.stack([gx.ravel(), gy.ravel()], 1).astype(float)
        d = (uv[1, 1] - uv[2, 1]) * (uv[0, 0] - uv[2, 0]) + (uv[2, 0] - uv[1, 0]) * (uv[0, 1] - uv[2, 1])
        if abs(d) < 1e-9:
            continue
        l0 = ((uv[1, 1] - uv[2, 1]) * (g[:, 0] - uv[2, 0]) + (uv[2, 0] - uv[1, 0]) * (g[:, 1] - uv[2, 1])) / d
        l1 = ((uv[2, 1] - uv[0, 1]) * (g[:, 0] - uv[2, 0]) + (uv[0, 0] - uv[2, 0]) * (g[:, 1] - uv[2, 1])) / d
        l2 = 1 - l0 - l1
        L = np.stack([l0, l1, l2], 1)
        inside = (L > -0.12).all(1)
        if not inside.any():
            continue
        L = np.clip(L[inside], 0, 1)
        L /= L.sum(1)[:, None]
        gi = g[inside].astype(int)
        keep = ~done[gi[:, 1], gi[:, 0]] | (np.stack([l0, l1, l2], 1)[inside] > -0.001).all(1)
        L, gi = L[keep], gi[keep]
        if not len(gi):
            continue
        p = L @ P
        nz = (L @ N)[:, 2]
        ao = L @ A
        mat = f['mat']
        n1, n2, n3 = noise3(p, 5.0, 1), noise3(p, 16.0, 2), noise3(p, 46.0, 4)
        if mat == 'fur':
            c = np.tile(np.array([190, 196, 214.]), (len(p), 1))
            c = mix(c, (236, 238, 246), nz * 1.1 + (n1 - 0.5))
            c = mix(c, (118, 126, 156), (1.35 - p[:, 2]) * 1.1 + (n1 - 0.55) * 0.9)
            streak = noise3(np.stack([p[:, 0] * 0.22 + p[:, 2] * 0.1, p[:, 1], p[:, 2]], 1), 24.0, 9)
            c *= (0.82 + 0.34 * streak)[:, None]
            c = mix(c, (150, 156, 184), (n1 * n2 - 0.42) * 2.5)
            if f['rect'] == 'leg_up':
                c = mix(c, (66, 72, 92), (1.30 - p[:, 2] + (n2 - 0.5) * 0.5) * 2.2)
        elif mat == 'hide':
            c = np.tile(np.array([58, 64, 82.]), (len(p), 1))
            c *= (0.75 + 0.5 * n2)[:, None]
            c = mix(c, (34, 38, 50), (np.sin(p[:, 2] * 46 + n1 * 5) - 0.55) * 1.6)
            c = mix(c, (168, 180, 202), (n3 - 0.72) * 5 + (n1 - 0.68) * 3)
        elif mat == 'horn':
            s = np.clip((L @ np.array([u for u, v in f['uv']]) * TEX - ATLAS['horn'][0]) / ATLAS['horn'][2], 0, 1) if f['rect'] == 'horn' else np.zeros(len(p))
            c = np.tile(np.array([92, 96, 112.]), (len(p), 1))
            c = mix(c, (214, 214, 208), s * 1.15)
            c *= (0.78 + 0.22 * (0.5 + 0.5 * np.sin(s * 34 * math.pi)) + 0.18 * (n3 - 0.5))[:, None]
            c = mix(c, (62, 110, 150), (0.22 - s) * 3 * (n2 > 0.45))
        elif mat == 'plate':
            uu = np.clip((L @ np.array([u for u, v in f['uv']]) * TEX - ATLAS['plate'][0]) / ATLAS['plate'][2], 0, 1)
            vv = np.clip((L @ np.array([v for u, v in f['uv']]) * TEX - ATLAS['plate'][1]) / ATLAS['plate'][3], 0, 1) * 2 - 1
            c = np.tile(np.array([30, 52, 92.]), (len(p), 1))
            c = mix(c, (46, 98, 158), n1 * 1.4 - 0.2)
            # scutes: growth bands and seams, a pale frost on their leading edges, cyan veins along the ridges
            band = (uu * 6 + np.abs(vv) * 1.4) % 1
            c *= (0.72 + 0.42 * band)[:, None]
            c = mix(c, (14, 20, 38), (0.1 - band) * 12)
            c = mix(c, (150, 184, 214), (band - 0.9) * 9 * (n2 > 0.35))
            vein = np.minimum(np.abs(np.abs(vv) - 0.33 - 0.08 * np.sin(uu * 9)), np.abs(np.abs(vv) - 0.82))
            c = mix(c, (92, 208, 240), (0.035 - vein) * 30)
            c = mix(c, (196, 206, 220), (np.abs(vv) - 0.93) * 14)
            c = mix(c, (16, 22, 40), (n3 - 0.74) * 5)
            if f['kind'] in ('rim', 'spike'):
                c = mix(np.tile(np.array([70, 120, 168.]), (len(p), 1)), (20, 28, 48), n2 * 1.6 - 0.5)
        else:  # hoof
            c = np.tile(np.array([30, 33, 44.]), (len(p), 1)) * (0.8 + 0.5 * n2)[:, None]
            c = mix(c, (130, 140, 160), (n3 - 0.76) * 5)
        c = c * (0.42 + 0.58 * np.clip(ao, 0, 1))[:, None]
        c = mix(c, (44, 52, 88), (1 - np.clip(ao, 0, 1)) * 0.25)
        img[gi[:, 1], gi[:, 0]] = np.clip(c, 0, 255)
        done[gi[:, 1], gi[:, 0]] = True
    # grow the painted texels into the empty ones round them, so the smaller copies don't darken at seams
    for _ in range(6):
        for ax, sh in ((0, 1), (0, -1), (1, 1), (1, -1)):
            d2 = np.roll(done, sh, ax)
            take = d2 & ~done
            img[take] = np.roll(img, sh, ax)[take]
            done |= take
    img[~done] = (150, 156, 176)
    return np.clip(img, 0, 255).astype(np.uint8)


def write_png(path, rgb):
    h, w, _ = rgb.shape
    raw = b''.join(b'\x00' + rgb[y].tobytes() for y in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xFFFFFFFF)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


# ───────────── writing ─────────────
def r4(x):
    return round(float(x), 4) + 0.0


def export(mesh, lod, bounds):
    ext, parts = [], {name: [] for name, _, _ in PARTS}
    for i, f in enumerate(mesh.faces):
        fid = f'f{i}'
        parts[f['part']].append(fid)
        d = {'id': fid, 'material': f['mat'], 'vertices': [[r4(c) for c in p] for p in f['pts']], 'uv': [[r4(u), r4(v)] for u, v in f['uv']],
             'normals': [[round(float(c), 3) + 0.0 for c in n] for n in f['n']]}
        if f['kind'] == 'tuft':
            d['twoSided'] = True
        ext.append(d)
    pts = [p for f in mesh.faces for p in f['pts']]
    return {
        'assetType': 'fauna',
        'fauna': {'id': 'frosthorn', 'name': 'Frosthorn', 'kind': 'grazer', 'rig': 'parts', 'lod': lod, 'units': 'm', 'axes': '+x ahead, +y right, +z up',
                  'dimensions': {'shoulder': 2.5, 'length': r4(max(p.x for p in pts) - min(p.x for p in pts)), 'width': r4(max(p.y for p in pts) - min(p.y for p in pts)), 'height': r4(max(p.z for p in pts))},
                  'bounds': bounds, 'bones': [{'name': n, 'parent': p, 'pivot': [r4(c) for c in q]} for n, p, q in PARTS]},
        'parts': [{'name': n, 'list': 'exterior', 'faces': parts[n]} for n, _, _ in PARTS],
        'exterior': ext,
    }


def main():
    os.makedirs(os.path.join(OUT, 'textures'), exist_ok=True)
    meshes = [build(lod) for lod in (0, 1, 2)]
    for m in meshes:
        smooth_flat(m)
        for f in m.faces:  # (nothing under the ground the feet stand on)
            for p in f['pts']:
                p.z = max(p.z, 0.0)
    occlusion(meshes[0])
    write_png(os.path.join(OUT, 'textures', 'frosthorn.png'), paint(meshes[0]))
    pts = [p for f in meshes[0].faces for p in f['pts']]
    bounds = {'min': [r4(min(p[i] for p in pts)) for i in range(3)], 'max': [r4(max(p[i] for p in pts)) for i in range(3)]}
    for lod, m in enumerate(meshes):
        name = 'geometry.json' if lod == 0 else f'geometry-lod{lod}.json'
        with open(os.path.join(OUT, name), 'w') as fh:
            json.dump(export(m, lod, bounds), fh, separators=(',', ':'))
        print(name, m.tris(), 'triangles')
    with open(os.path.join(OUT, 'materials.json'), 'w') as fh:
        json.dump({'materials': {k: {'label': l, 'color': c, **({'emissive': True} if k == 'eye' else {'texture': 'frosthorn.png'})} for k, (l, c) in MATERIALS.items()}}, fh, indent=1)
    print('bounds', bounds)


main()
