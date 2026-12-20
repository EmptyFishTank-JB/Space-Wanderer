"""Space Wanderer: the drum station's geometry, shared by the model scripts (tools/blender/models/drum*.py) and the render script.

The drum (drum2, 2026-12-20; the owner's shape): a cube 1800 m on a side whose axial length equals its face width (axis +X, out of the slot), the
four long edges chamfered into a regular octagon (apothem 900, side 1800 / (1 + sqrt 2) = 745.6), then every rim edge chamfered back half its own
span (372.8) into both faces. The solid is convex: 2 end plates (octagons of apothem 527.2), 8 sides (rectangles 745.6 x 1054.4) and 16 chamfers
(trapezoids). Detail on top at the racers' bar: raised panels, ribs, armor bands, windows, vents, radiators, masts and dishes.

Concept files followed: assets/concepts/ships/station-orbital-drum-001.webp .. -004.webp (the segmented hull of chamfered panels with dark ribs and
orange trim; the armored rim; the cutaway hangar with gantries and catwalks; the radial back wall with the blue hub; at the rear the engine cluster).

Everything is in the GAME frame (meters; +X the axis out of the slot, +Y starboard, +Z up); hdlib's Builder turns it into Blender's. The numbers
that the game also holds (src/flight/world3d.js STATION, PAD_SIZES, PAD_X, PADS) are repeated here and checked by tests/drum2.test.mjs.
"""
import math, random

W = 1800.0
A_OUT = W / 2                       # the outer apothem
SIDE = W / (1 + math.sqrt(2))       # a side of the octagon
RIM = SIDE / 2                      # the rim chamfer's setback
PLATE = A_OUT - RIM                 # the end plates' apothem (527.2)
HALF_L = W / 2
R_OUT = A_OUT / math.cos(math.pi / 8)
HANG_A = 330.0
HANG_X = (-W / 2 + 140.0, W / 2 - 150.0)
TUNNEL = 150.0
SLOT_W, SLOT_H = 200.0, 54.0
PAD_SIZES = {'S': (40.0, 30.0), 'M': (80.0, 60.0), 'L': (170.0, 127.5)}      # (len along the axis, wid across the face)
PAD_X = [(-620.0, 'L'), (-420.0, 'M'), (-250.0, 'M'), (-90.0, 'S'), (60.0, 'S')]
FACE_ORDER = [6, 7, 5, 0, 4, 1, 3, 2]
BAY_DEPTH = {'S': 36.0, 'M': 48.0, 'L': 66.0}
BAY_DECK = 4.0
BAY_MARGIN = 6.0
COAMING = 3.0

# ───────── vectors ─────────
def add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def mul(a, k): return (a[0] * k, a[1] * k, a[2] * k)
def dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
def norm(a):
    l = math.sqrt(dot(a, a)) or 1.0
    return (a[0] / l, a[1] / l, a[2] / l)
def lin(*terms):
    """The sum of (vector, k) terms."""
    r = (0.0, 0.0, 0.0)
    for v, k in terms: r = add(r, mul(v, k))
    return r

def face_dir(k):
    """The unit vector from the axis out to face k (0 the +Y wall, 2 the +Z ceiling, 4 the -Y wall, 6 the floor)."""
    a = k * math.pi / 4
    return (0.0, math.cos(a), math.sin(a))

def pad_list():
    """The 40 pads as world3d.js PADS has them: n, face, x, size, len, wid, center, up."""
    out, n = [], 1
    for k in FACE_ORDER:
        d = face_dir(k)
        for x, size in PAD_X:
            ln, wd = PAD_SIZES[size]
            out.append({'n': n, 'face': k, 'x': x, 'size': size, 'len': ln, 'wid': wd,
                        'c': (x, d[1] * HANG_A, d[2] * HANG_A), 'up': (0.0, -d[1], -d[2])})
            n += 1
    for p in out:
        U = p['up']; p['t'] = (0.0, U[2], -U[1])          # the pad's across-axis, as padFrame has it
    return out

# ───────── 2D polygon helpers (a region is a convex polygon in a plane's (u, v)) ─────────
def area(p):
    return 0.5 * sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p)))

def clip(poly, a, b, c):
    """Keep the part of a polygon with a*u + b*v <= c."""
    out = []
    for i in range(len(poly)):
        p, q = poly[i], poly[(i + 1) % len(poly)]
        dp, dq = a * p[0] + b * p[1] - c, a * q[0] + b * q[1] - c
        if dp <= 0: out.append(p)
        if (dp < 0 < dq) or (dq < 0 < dp):
            t = dp / (dp - dq)
            out.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
    return out

def clip_box(poly, u0, u1, v0, v1):
    for a, b, c in ((1, 0, u1), (-1, 0, -u0), (0, 1, v1), (0, -1, -v0)):
        poly = clip(poly, a, b, c)
        if len(poly) < 3: return []
    return poly

def regular(n, apothem, rot=0.0):
    """A regular polygon's corners (counterclockwise), its flat sides facing angles rot + k * 2pi / n."""
    r = apothem / math.cos(math.pi / n)
    return [(r * math.cos(rot + (k + 0.5) * 2 * math.pi / n), r * math.sin(rot + (k + 0.5) * 2 * math.pi / n)) for k in range(n)]

def inset_poly(poly, d):
    """A convex counterclockwise polygon moved in by d on every side."""
    out = poly
    for i in range(len(poly)):
        p, q = poly[i], poly[(i + 1) % len(poly)]
        ex, ey = q[0] - p[0], q[1] - p[1]; l = math.hypot(ex, ey) or 1.0
        nx, ny = ey / l, -ex / l                   # the outward normal of a counterclockwise edge
        out = clip(out, nx, ny, nx * p[0] + ny * p[1] - d)
        if len(out) < 3: return []
    return out

# ───────── a surface: a plane in the station's frame with 2D coordinates ─────────
class Surf:
    """A plane (origin O, in-plane axis e2, normal n; e1 = e2 x n) that things are built on in (u, v, height). Heights run along n."""
    def __init__(self, B, O, e2, n):
        self.B, self.O, self.e2, self.n = B, O, e2, n
        self.e1 = cross(e2, n)

    def pt(self, u, v, h=0.0):
        return lin((self.O, 1), (self.e1, u), (self.e2, v), (self.n, h))

    def _ccw(self, poly):
        return poly if area(poly) >= 0 else list(reversed(poly))

    def poly(self, poly, h, mat, part='hull'):
        """A flat polygon at height h, facing along n."""
        if len(poly) < 3 or abs(area(poly)) < 1e-4: return None
        return self.B.poly([self.pt(u, v, h) for u, v in self._ccw(poly)], mat, part)

    def quad(self, u0, u1, v0, v1, h, mat, part='hull'):
        return self.poly([(u0, v0), (u1, v0), (u1, v1), (u0, v1)], h, mat, part)

    def slab_poly(self, poly, h0, h1, mat, part='hull', top_mat=None, bottom=False):
        """An extruded convex polygon from h0 to h1: a top and its walls (and a bottom, facing away)."""
        poly = self._ccw(poly)
        if len(poly) < 3 or abs(area(poly)) < 1e-4: return
        top = [self.pt(u, v, h1) for u, v in poly]
        low = [self.pt(u, v, h0) for u, v in poly]
        self.B.poly(top, top_mat or mat, part)
        for i in range(len(poly)):
            j = (i + 1) % len(poly)
            self.B.poly([low[i], low[j], top[j], top[i]], mat, part)
        if bottom: self.B.poly(list(reversed(low)), mat, part)

    def slab(self, u0, u1, v0, v1, h0, h1, mat, part='hull', top_mat=None, bottom=False):
        self.slab_poly([(u0, v0), (u1, v0), (u1, v1), (u0, v1)], h0, h1, mat, part, top_mat, bottom)

    def cells(self, region, us, vs, gap, h0, h1, mat_of, part='hull', flat=False):
        """Panels over a convex region (a list of half-planes (a, b, c): a u + b v <= c): the grid us x vs, each cell pulled in by gap / 2. mat_of(i, j) -> material.
        flat: no slab, the cell's face only (at h1)."""
        n = 0
        for i in range(len(us) - 1):
            for j in range(len(vs) - 1):
                poly = [(us[i] + gap / 2, vs[j] + gap / 2), (us[i + 1] - gap / 2, vs[j] + gap / 2), (us[i + 1] - gap / 2, vs[j + 1] - gap / 2), (us[i] + gap / 2, vs[j + 1] - gap / 2)]
                for a, b, c in region:
                    poly = clip(poly, a, b, c - gap / 2)
                    if len(poly) < 3: break
                if len(poly) < 3 or abs(area(poly)) < 2.0: continue
                if flat: self.poly(poly, h1, mat_of(i, j), part)
                else: self.slab_poly(poly, h0, h1, mat_of(i, j), part)
                n += 1
        return n

def halfplanes(poly):
    """The half-planes (a, b, c) of a convex counterclockwise polygon."""
    out = []
    for i in range(len(poly)):
        p, q = poly[i], poly[(i + 1) % len(poly)]
        ex, ey = q[0] - p[0], q[1] - p[1]; l = math.hypot(ex, ey) or 1.0
        nx, ny = ey / l, -ex / l
        out.append((nx, ny, nx * p[0] + ny * p[1]))
    return out

def obox(B, c, axes, half, mat, part='hull', skip=()):
    """An oriented box: center c, three orthonormal axes, half sizes. Every face wound outward (from the center)."""
    corners = {}
    for i in (-1, 1):
        for j in (-1, 1):
            for k in (-1, 1):
                corners[(i, j, k)] = lin((c, 1), (axes[0], i * half[0]), (axes[1], j * half[1]), (axes[2], k * half[2]))
    faces = [[(1, -1, -1), (1, 1, -1), (1, 1, 1), (1, -1, 1)], [(-1, -1, -1), (-1, 1, -1), (-1, 1, 1), (-1, -1, 1)],
             [(-1, 1, -1), (1, 1, -1), (1, 1, 1), (-1, 1, 1)], [(-1, -1, -1), (1, -1, -1), (1, -1, 1), (-1, -1, 1)],
             [(-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)], [(-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1)]]
    for n, f in enumerate(faces):
        if n in skip: continue
        B.poly_out([corners[q] for q in f], c, mat, part)

def beam(B, p0, p1, w, h, up, mat, part='hull'):
    """A box from p0 to p1, w wide and h high (up: the direction its height runs), its ends square."""
    d = norm(sub(p1, p0)); s = norm(cross(d, up)); u2 = cross(s, d)
    obox(B, lin((p0, .5), (p1, .5)), (d, s, u2), (math.sqrt(dot(sub(p1, p0), sub(p1, p0))) / 2, w / 2, h / 2), mat, part)

# ───────── the materials and parts: the same list in every LOD (a triangle carries its material's index) ─────────
def mats(B):
    cell = (24.0, 16.0)
    B.mat('hull_w', (226, 226, 220), .65, .1, style='hull', cell=cell, seed=11, vary=.10, grime=.30, line=.14)
    B.mat('hull_g', (164, 168, 178), .6, .2, style='hull', cell=cell, seed=13, vary=.12, grime=.34, line=.14)
    B.mat('hull_d', (84, 88, 100), .55, .3, style='hull', cell=cell, seed=17, vary=.14, grime=.40, line=.14)
    B.mat('orange', (224, 116, 44), .55, .1, style='hull', cell=cell, seed=19, vary=.08, grime=.22, line=.12)
    B.mat('trim', (186, 172, 118), .55, .2, style='hull', cell=cell, seed=21, vary=.1, grime=.26, line=.12)
    B.mat('rad', (206, 210, 220), .5, .4, style='hull', cell=(8.0, 6.0), seed=23, vary=.10, grime=.2, line=.12)
    B.mat('wall_a', (104, 108, 118), .6, .2, style='hull', cell=(14.0, 10.0), seed=25, vary=.12, grime=.36, line=.12)
    B.mat('wall_b', (92, 96, 106), .6, .2, style='hull', cell=(14.0, 10.0), seed=27, vary=.14, grime=.36, line=.12)
    B.mat('rib', (62, 64, 72), .5, .4, style='hull', cell=(10.0, 8.0), seed=29, vary=.16, grime=.4, line=.12)
    B.mat('steel', (130, 134, 144), .45, .6, style='hull', cell=(8.0, 6.0), seed=31, vary=.14, grime=.3, line=.12)
    B.mat('deck', (58, 62, 70), .7, .1, style='hull', cell=(12.0, 8.0), seed=33, vary=.12, grime=.4, line=.12)
    B.mat('hazard', (232, 188, 44), .6, 0, tex=False)
    B.mat('glass', (70, 120, 150), .1, 0, kind='glass', tex=False)
    B.mat('win', (255, 214, 150), .3, 0, kind='lamp', tex=False)
    B.mat('winblue', (120, 220, 255), .3, 0, kind='lamp', tex=False)
    B.mat('flood', (255, 246, 222), .3, 0, kind='lamp', tex=False)
    B.mat('beacon', (255, 80, 70), .3, 0, kind='lamp', tag='beacon', tex=False)
    B.mat('nozzle', (150, 200, 255), .3, 0, kind='lamp', tex=False)
    B.mat('lens_g', (90, 255, 140), .3, 0, kind='lamp', tex=False)
    B.mat('lens_r', (255, 90, 80), .3, 0, kind='lamp', tex=False)
    B.mat('dark', (34, 36, 42), .5, .3, tex=False)
    B.mat('solar', (36, 54, 96), .3, .5, tex=False)

PARTS = ['hull', 'sides', 'chamfer', 'front', 'back', 'slot', 'trim', 'windows', 'masts', 'dishes', 'radiators', 'engines',
         'hangar', 'tunnel', 'walls', 'ribs', 'coaming', 'gantry', 'ends', 'bay', 'bayfloor', 'bayarms', 'ring']
INNER_PARTS = ['hangar', 'tunnel', 'walls', 'ribs', 'coaming', 'gantry', 'ends']

def parts(B, inner=()):
    for p in PARTS:
        B.part(p, inner=True) if p in inner else B.part(p)

def hsel(*ks):
    """A deterministic number in [0, 1) from integers."""
    return random.Random(hash(ks) & 0xFFFFFFFF).random()

# ───────── the hull ─────────
class Rnd:
    def __init__(self, seed): self.r = random.Random(seed)
    def u(self): return self.r.random()
    def pick(self, xs): return xs[int(self.r.random() * len(xs)) % len(xs)]

def side_surf(B, k):
    d = face_dir(k)
    return Surf(B, (0.0, A_OUT * d[1], A_OUT * d[2]), (1.0, 0.0, 0.0), d)

def chamfer_surf(B, k, front):
    d = face_dir(k); s = math.sqrt(.5); sx = 1.0 if front else -1.0
    n = (sx * s, d[1] * s, d[2] * s)
    e2 = (sx * s, -d[1] * s, -d[2] * s)
    return Surf(B, (sx * (HALF_L - RIM), A_OUT * d[1], A_OUT * d[2]), e2, n)

def build_hull(B, lod, attach=True):
    """The exterior (drum3: drumhull.py builds it at the high-detail bar). lod 0 full, 1 the big forms, 2 the silhouette."""
    import drumhull
    return drumhull.build_hull(B, lod, attach)

def build_hull_drum2(B, lod, attach=True):
    """The drum2 exterior, kept for reference (sides, chamfers, end plates, trim, windows, masts, radiators, engines)."""
    det = 2 - lod
    rnd = Rnd(7)
    U, V = SIDE / 2, PLATE                                   # a side's half extents (across, along)
    slant = RIM * math.sqrt(2)
    uplate = PLATE * math.tan(math.pi / 8)
    # ── the eight sides ──
    for k in range(8):
        d = face_dir(k); S = side_surf(B, k)
        S.quad(-U, U, -V, V, 0, 'hull_d', 'sides')
        if det == 0: continue
        nu, nv = 6, 8
        us = [-U + 2 * U * i / nu for i in range(nu + 1)]
        vs = [-V + 2 * V * j / nv for j in range(nv + 1)]
        region = [(1, 0, U), (-1, 0, U), (0, 1, V), (0, -1, V)]
        def mat_of(i, j, k=k):
            h = hsel(k, i, j, 1)
            return 'hull_w' if h < .55 else 'hull_g' if h < .85 else 'orange'
        S.cells(region, us, vs, 5.0, 0.0, 2.6, mat_of, 'sides', flat=(det == 0))      # (LOD 1 keeps the raised panels: the shading of the edges is what makes LODs match)
        for j in (2, 6):                                      # orange armor bands along two of the gutters
            S.slab(-U, U, vs[j] - 2.2, vs[j] + 2.2, 0.5, 4.2 if det == 2 else 2.0, 'orange', 'trim')
        if det == 1:
            for j in (2, 5):                                  # a lit window strip down the middle of two rows
                v = (vs[j] + vs[j + 1]) / 2
                for i in range(nu): S.quad(us[i] + 14, us[i + 1] - 14, v - 3, v + 3, 1.5, 'win', 'windows')
            continue
        for i in range(nu):
            for j in range(nv):
                u0, u1, v0, v1 = us[i] + 1.5, us[i + 1] - 1.5, vs[j] + 1.5, vs[j + 1] - 1.5
                uc, vc = (u0 + u1) / 2, (v0 + v1) / 2
                h = hsel(k, i, j, 2)
                if j in (2, 5):                               # a row of lit windows
                    for q in range(4):
                        wu = u0 + 10 + q * ((u1 - u0 - 20) / 3.0)
                        S.slab(wu - 11, wu + 11, vc - 6, vc + 6, 2.6, 3.6, 'dark', 'windows')
                        S.quad(wu - 9, wu + 9, vc - 4, vc + 4, 3.65, 'win' if hsel(k, i, j, q) > .12 else 'hull_d', 'windows')
                elif h < .38:                                  # a raised inner plate
                    S.slab(uc - 34, uc + 34, vc - 38, vc + 38, 2.6, 3.8, 'hull_g' if h < .2 else 'hull_w', 'sides')
                    S.slab(uc - 12, uc + 12, vc - 14, vc + 14, 3.8, 4.8, 'hull_d', 'sides')
                elif h < .55:                                  # a louvered vent
                    S.slab(uc - 28, uc + 28, vc - 20, vc + 20, 2.6, 3.4, 'dark', 'sides')
                    for s in range(6): S.slab(uc - 26, uc + 26, vc - 17 + s * 6.4, vc - 14 + s * 6.4, 3.4, 4.8, 'hull_d', 'sides')
                elif h < .70:                                  # equipment housings
                    for q in range(2):
                        r = hsel(k, i, j, 10 + q)
                        S.slab(uc - 30 + q * 34 - 10, uc - 30 + q * 34 + 10 + r * 8, vc - 14 - r * 6, vc + 14 + r * 6, 2.6, 6 + r * 9, 'hull_d' if q else 'steel', 'sides')
                elif h < .78:                                  # a hatch with hazard edges
                    S.slab(uc - 30, uc + 30, vc - 22, vc + 22, 2.6, 3.4, 'hull_d', 'sides')
                    for e in (-1, 1):
                        S.quad(uc - 30, uc + 30, vc + e * 20 - 1.2, vc + e * 20 + 1.2, 3.45, 'hazard', 'sides')
        # radiator fins on the odd sides, a mast with its beacon on the even
        if k % 2 == 1:
            for f in range(12):
                S.slab(-150 + f * 11, -150 + f * 11 + 2.2, -250, -170, 2.6, 40, 'rad', 'radiators')
            S.slab(-158, -150 + 12 * 11 + 8, -254, -166, 2.6, 5, 'hull_d', 'radiators')
        else:
            mu, mv = 90 + 60 * hsel(k, 41), 120 * (hsel(k, 42) - .5)
            S.slab(mu - 2.5, mu + 2.5, mv - 2.5, mv + 2.5, 2.6, 78, 'steel', 'masts')
            S.slab(mu - 14, mu + 14, mv - 1, mv + 1, 56, 58, 'steel', 'masts')
            S.slab(mu - 1, mu + 1, mv - 14, mv + 14, 62, 64, 'steel', 'masts')
            S.slab(mu - 3, mu + 3, mv - 3, mv + 3, 78, 85, 'beacon', 'masts')
            if attach: B.add_attach('beacons', id=f'mast_{k}', p=list(S.pt(mu, mv, 82)))
        # dishes
        if k in (1, 4, 6):
            for q, (du, dv) in enumerate(((-170, 260), (170, 300))):
                p0 = S.pt(du, dv, 2.0); p1 = S.pt(du, dv, 14.0)
                B.cyl(p0, p1, 3.0, 3.0, 8 if det > 1 else 6, 'steel', 'dishes')
                tilt = norm(lin((d, 1), ((0, 0, 1) if k != 6 else (0, 0, -1), .55), ((1, 0, 0), .35 * (1 if q else -1))))
                tip = lin((p1, 1), (tilt, 9.0))
                B.cyl(tip, lin((tip, 1), (tilt, 1.6)), 17.0, 2.0, 16, 'rad', 'dishes', cap0=True, cap1=True)
                B.cyl(lin((tip, 1), (tilt, 1.0)), lin((tip, 1), (tilt, 15.0)), .5, .5, 4, 'steel', 'dishes')
                if attach: B.add_attach('dishes', id=f'dish_{k}_{q}', p=list(tip), d=list(tilt))
    # ── the axial edges: the girders, in orange blocks ──
    for k in range(8):
        a = (k + .5) * math.pi / 4; r = R_OUT + 2.0
        dirn = (0.0, math.cos(a), math.sin(a)); tan = (0.0, -math.sin(a), math.cos(a))
        if det == 2:
            nb = 19
            for b in range(nb):
                x0 = -PLATE + b * (2 * PLATE / nb) + 3; x1 = x0 + 2 * PLATE / nb - 6
                obox(B, ((x0 + x1) / 2, dirn[1] * r, dirn[2] * r), ((1, 0, 0), dirn, tan), ((x1 - x0) / 2, 4.0, 11.0), 'orange', 'trim')
        else:
            obox(B, (0, dirn[1] * r, dirn[2] * r), ((1, 0, 0), dirn, tan), (PLATE, 4.0, 11.0), 'orange', 'trim')
    # ── the sixteen chamfers ──
    reg_plate = regular(8, PLATE, 0.0)
    for front in (True, False):
        sx = 1.0 if front else -1.0
        for k in range(8):
            C = chamfer_surf(B, k, front)
            # the trapezoid: half width U at v 0, uplate at v = slant
            tz = [(-U, 0), (U, 0), (uplate, slant), (-uplate, slant)]
            C.poly(tz, 0, 'hull_d', 'chamfer')
            if det == 0: continue
            reg = halfplanes(tz)
            nu, nv = 5, 4
            us = [-U + 2 * U * i / nu for i in range(nu + 1)]
            vs = [slant * j / nv for j in range(nv + 1)]
            C.cells(reg, us, vs, 5.0, 0.0, 2.4, lambda i, j, k=k, f=front: ('hull_w' if hsel(k, i, j, 5 if f else 6) < .6 else 'hull_g'), 'chamfer', flat=(det == 0))
            if det == 2:
                for j in (1, 3):                              # window strips
                    v = (vs[j] + vs[j + 1]) / 2; hw = U - (U - uplate) * v / slant - 26
                    for i in range(-3, 4):
                        uu = i * hw / 3.6
                        C.slab(uu - 17, uu + 17, v - 9, v + 9, 2.4, 3.6, 'dark', 'windows')
                        C.quad(uu - 14, uu + 14, v - 6, v + 6, 3.65, 'win' if hsel(k, i, j, 9) > .15 else 'hull_d', 'windows')
        # the hips and the rim beams: orange armor along the chamfers' edges
        for k in range(8):
            a = (k + .5) * math.pi / 4
            p0 = (sx * (HALF_L - RIM), math.cos(a) * R_OUT, math.sin(a) * R_OUT)
            rp = PLATE / math.cos(math.pi / 8)
            p1 = (sx * HALF_L, math.cos(a) * rp, math.sin(a) * rp)
            dd = norm(sub(p1, p0)); outn = norm(lin(((0, math.cos(a), math.sin(a)), 1), ((sx, 0, 0), 1)))
            beam(B, p0, p1, 9.0, 6.0, outn, 'orange', 'trim')
            # rim beam along the side face's end edge (between hips k-1 and k), in blocks
            d0 = face_dir(k); t0 = (0.0, -d0[2], d0[1])
            e0 = lin(((sx * (HALF_L - RIM), d0[1] * A_OUT, d0[2] * A_OUT), 1), (t0, -U)); e1 = lin(((sx * (HALF_L - RIM), d0[1] * A_OUT, d0[2] * A_OUT), 1), (t0, U))
            nb = 12 if det == 2 else 1
            for b in range(nb):
                f0 = (b + .06) / nb; f1 = (b + .94) / nb
                if det == 1: f0, f1 = .02, .98
                q0 = lin((e0, 1 - f0), (e1, f0)); q1 = lin((e0, 1 - f1), (e1, f1))
                beam(B, q0, q1, 8.0, 5.0, norm(lin((d0, 1), ((sx, 0, 0), .6))), 'orange', 'trim')
        # end-plate edge beams, in blocks (the plate's octagon: apothem PLATE, face k at angle k * 45 deg)
        for k in range(8):
            d0 = face_dir(k); t0 = (0.0, -d0[2], d0[1]); c0 = (sx * HALF_L, d0[1] * PLATE, d0[2] * PLATE)
            hw2 = uplate
            nb = 6 if det == 2 else 1
            for b in range(nb):
                f0, f1 = ((b + .08) / nb, (b + .92) / nb) if det == 2 else (.04, .96)
                q0 = lin((c0, 1), (t0, -hw2 + 2 * hw2 * f0)); q1 = lin((c0, 1), (t0, -hw2 + 2 * hw2 * f1))
                beam(B, lin((q0, 1), (d0, 1.5)), lin((q1, 1), (d0, 1.5)), 9.0, 4.0, norm(lin(((sx, 0, 0), 1))), 'orange', 'trim')
    build_front(B, lod, attach)
    build_back(B, lod, attach)

def plate_surf(B, front):
    sx = 1.0 if front else -1.0
    return Surf(B, (sx * HALF_L, 0.0, 0.0), (0.0, 0.0, 1.0), (sx, 0.0, 0.0))

def slot_regions():
    hw, hh = SLOT_W / 2, SLOT_H / 2
    return hw, hh

def build_front(B, lod, attach):
    """The front end plate round the slot: radial and gridded panels, the slot's frame, the name strip, floodlights."""
    det = 2 - lod
    S = plate_surf(B, True)                                  # u = y, v = z
    uplate = PLATE * math.tan(math.pi / 8)
    hw, hh = slot_regions()
    FW = 14.0
    octa = regular(8, PLATE, 0.0)
    pieces = []
    base = octa
    for poly in (clip(base, 0, -1, -hh), clip(base, 0, 1, -hh), clip(clip(clip(base, -1, 0, -hw), 0, -1, hh), 0, 1, hh), clip(clip(clip(base, 1, 0, -hw), 0, -1, hh), 0, 1, hh)):
        pass
    top = clip(base, 0, -1, -hh)          # v >= hh
    bot = clip(base, 0, 1, -hh)           # v <= -hh
    lef = clip(clip(clip(base, -1, 0, -hw), 0, 1, hh), 0, -1, hh)   # u <= -hw within |v| <= hh
    rig = clip(clip(clip(base, 1, 0, -hw), 0, 1, hh), 0, -1, hh)
    for poly in (top, bot, lef, rig):
        S.poly(poly, 0, 'hull_d', 'front')
    if det >= 1:
        step = 105.0
        us = [-PLATE * 1.1 + step * i for i in range(0, int(2.2 * PLATE / step) + 2)]
        for poly in (top, bot, lef, rig):
            reg = halfplanes(S._ccw(poly))
            S.cells(reg, us, us, 6.0, 0.0, 2.6, lambda i, j: 'hull_w' if hsel(i, j, 77) < .5 else 'hull_g', 'front', flat=(det == 0))
    # the slot's frame, heavy and layered, the trim colour, with hazard chevrons on its lower lip
    if det >= 1:
        for (u0, u1, v0, v1) in ((-hw - FW, hw + FW, hh, hh + FW), (-hw - FW, hw + FW, -hh - FW, -hh), (-hw - FW, -hw, -hh, hh), (hw, hw + FW, -hh, hh)):
            S.slab(u0, u1, v0, v1, 0, 7 if det == 2 else 3, 'trim', 'slot')
        for (u0, u1, v0, v1) in ((-hw - FW - 8, hw + FW + 8, hh + FW, hh + FW + 8), (-hw - FW - 8, hw + FW + 8, -hh - FW - 8, -hh - FW), (-hw - FW - 8, -hw - FW, -hh - FW, hh + FW), (hw + FW, hw + FW + 8, -hh - FW, hh + FW)):
            S.slab(u0, u1, v0, v1, 0, 4 if det == 2 else 2, 'orange', 'slot')
        if det == 2:
            for i in range(-8, 9):
                S.quad(i * 22 - 5, i * 22 + 5, -hh - FW + 2, -hh - 2, 7.1, 'hazard' if i % 2 else 'dark', 'slot')
            # the name strip: a row of lit panels over the slot
            for i in range(-6, 7):
                S.slab(i * 30 - 10, i * 30 + 10, hh + FW + 38, hh + FW + 48, 0, 1.6, 'dark', 'windows')
                S.quad(i * 30 - 8, i * 30 + 8, hh + FW + 40, hh + FW + 46, 1.65, 'winblue', 'windows')
            # floodlight housings round the slot
            for i, (uu, vv) in enumerate(((-hw - 60, hh + 60), (hw + 60, hh + 60), (-hw - 60, -hh - 60), (hw + 60, -hh - 60), (-hw - 150, 0), (hw + 150, 0))):
                S.slab(uu - 9, uu + 9, vv - 9, vv + 9, 0, 9, 'steel', 'slot')
                S.quad(uu - 6, uu + 6, vv - 6, vv + 6, 9.1, 'flood', 'slot')
    if det == 2:                                             # radial ribs from the slot's frame to the rim, and a ring of lamps' housings between
        for k in range(8):
            a = k * math.pi / 4 + math.pi / 8
            rr = (230 + 150) / 2
            obox(B, (HALF_L + 2.0, math.cos(a) * (rr + 100), math.sin(a) * (rr + 100)), ((0, math.cos(a), math.sin(a)), (0, -math.sin(a), math.cos(a)), (1, 0, 0)), (150.0, 5.0, 2.4), 'hull_d', 'front')
        for k in range(16):
            a = k * math.pi / 8
            obox(B, (HALF_L + 3.0, math.cos(a) * 420, math.sin(a) * 420), ((0, math.cos(a), math.sin(a)), (0, -math.sin(a), math.cos(a)), (1, 0, 0)), (7.0, 7.0, 3.0), 'flood', 'front')
    # the rim ring of armored blocks just inside the plate's edge
    if det == 2:
        for k in range(8):
            d0 = face_dir(k); t0 = (0.0, -d0[2], d0[1])
            for b in range(5):
                ua = -uplate * .78 + b * (uplate * 1.56 / 4.0)
                c0 = lin(((HALF_L + 5, 0, 0), 1), (d0, PLATE - 26), (t0, ua))
                obox(B, c0, ((1, 0, 0), d0, t0), (5.0, 8.0, 16.0), 'orange' if b % 2 == 0 else 'hull_d', 'front')

def build_back(B, lod, attach):
    """The back end plate: radial panels, the hub collar, the engine cluster with its nozzles, radiators and the aft mast."""
    det = 2 - lod
    S = plate_surf(B, False)                                  # u = -y, v = z
    octa = regular(8, PLATE, 0.0)
    S.poly(octa, 0, 'hull_d', 'back')
    if det >= 1:
        step = 105.0
        us = [-PLATE * 1.1 + step * i for i in range(0, int(2.2 * PLATE / step) + 2)]
        S.cells(halfplanes(S._ccw(octa)), us, us, 4.0, 0.0, 1.6, lambda i, j: 'hull_g' if hsel(i, j, 88) < .5 else 'hull_w', 'back', flat=(det == 1))
    if det == 0: return
    xb = -HALF_L
    # the hub collar and the engine cluster, behind the plate
    B.cyl((xb, 0, 0), (xb - 60, 0, 0), 150, 120, 24 if det == 2 else 12, 'hull_g', 'engines')
    B.cyl((xb - 60, 0, 0), (xb - 110, 0, 0), 120, 100, 24 if det == 2 else 12, 'hull_d', 'engines')
    for q in range(4):
        a = math.pi / 4 + q * math.pi / 2; yy, zz = 260 * math.cos(a), 260 * math.sin(a)
        B.cyl((xb, yy, zz), (xb - 150, yy, zz), 52, 46, 16 if det == 2 else 8, 'hull_w', 'engines')
        B.cyl((xb - 150, yy, zz), (xb - 180, yy, zz), 46, 58, 16 if det == 2 else 8, 'hull_d', 'engines')
        B.cyl((xb - 180, yy, zz), (xb - 183, yy, zz), 52, 52, 16 if det == 2 else 8, 'nozzle', 'engines')
        if attach: B.add_attach('thrusters', id=f'eng_{q}', p=[xb - 183, yy, zz], d=[-1, 0, 0], r=52)
        if det == 2:
            for g in range(6):
                ga = g * math.pi / 3
                obox(B, (xb - 70 - g * 14, yy + 56 * math.cos(ga), zz + 56 * math.sin(ga)), ((1, 0, 0), (0, math.cos(ga), math.sin(ga)), (0, -math.sin(ga), math.cos(ga))), (5.0, 5.0, 14.0), 'steel', 'engines')
    # radiator wings: four tall fin banks standing off the plate
    for q in range(4):
        a = q * math.pi / 2
        d0 = (0.0, math.cos(a), math.sin(a)); t0 = (0.0, -math.sin(a), math.cos(a))
        for f in range(8 if det == 2 else 3):
            c0 = lin(((xb - 6 - f * 20, 0, 0), 1), (d0, 400), )
            obox(B, c0, ((1, 0, 0), d0, t0), (2.0, 150.0, 70.0), 'rad', 'radiators')
        beam(B, (xb - 2, d0[1] * 250, d0[2] * 250), (xb - 2, d0[1] * 540, d0[2] * 540), 8, 8, (1, 0, 0), 'steel', 'radiators')
    # the aft mast with its beacon
    beam(B, (xb - 110, 0, 0), (xb - 330, 0, 0), 5, 5, (0, 0, 1), 'steel', 'masts')
    obox(B, (xb - 335, 0, 0), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (4, 4, 4), 'beacon', 'masts')
    if attach: B.add_attach('beacons', id='aft', p=[xb - 335, 0, 0])

# ───────── the hangar (the inside) ─────────
def hangar_surf(B, k):
    d = face_dir(k); n = (0.0, -d[1], -d[2])
    return Surf(B, (0.0, HANG_A * d[1], HANG_A * d[2]), (1.0, 0.0, 0.0), n)

def pad_holes(k):
    """The pad openings on face k: (x0, x1, half width, size) with the coaming's margin."""
    return [(x - PAD_SIZES[s][0] / 2 - .6, x + PAD_SIZES[s][0] / 2 + .6, PAD_SIZES[s][1] / 2 + .6, s) for x, s in PAD_X]

def build_hangar(B, lod, attach=True):
    """The hangar, its tunnel and end walls: wall plates between ribs, the pads' openings with their coamings, corner girders with floodlights,
    trays and gantry arches in the gaps (never over a pad). Interior polygons are wound toward the inside of the space (the surface's normal is inward)."""
    rnd = Rnd(5)
    HW = HANG_A * math.tan(math.pi / 8)                        # half the face's width (136.7)
    x0, x1 = HANG_X
    for k in range(8):
        S = hangar_surf(B, k)                                  # u runs across the face (e1 = e2 x n), v along the axis
        holes = pad_holes(k)
        # the x intervals: pad intervals (a strip each side of the opening) and the gaps (full width)
        cuts = sorted(set([x0, x1] + [h[0] - COAMING for h in holes] + [h[1] + COAMING for h in holes]))
        for a, b in zip(cuts, cuts[1:]):
            mid = (a + b) / 2
            hole = next((h for h in holes if h[0] - COAMING - .01 <= mid <= h[1] + COAMING + .01), None)
            regions = [(-HW, HW)] if not hole else [(-HW, -hole[2] - COAMING), (hole[2] + COAMING, HW)]
            for (ua, ub) in regions:
                if ub - ua < .5: continue
                S.quad(ua, ub, a, b, 0, 'rib', 'walls')
                nu = max(1, int(round((ub - ua) / 34.0))); nv = max(1, int(round((b - a) / 52.0)))
                us = [ua + (ub - ua) * i / nu for i in range(nu + 1)]; vs = [a + (b - a) * j / nv for j in range(nv + 1)]
                if lod == 0 or True:
                    S.cells([(1, 0, ub), (-1, 0, -ua), (0, 1, b), (0, -1, -a)], us, vs, 1.6, 0, .7, lambda i, j, k=k: 'wall_a' if (i + j + k) % 2 else 'wall_b', 'walls')
        # the openings' coamings: a raised frame with hazard stripes and the corner lights' housings
        for (a, b, hw, s) in holes:
            S.slab(-hw - COAMING, -hw, a - COAMING, b + COAMING, 0, 1.8, 'steel', 'coaming')
            S.slab(hw, hw + COAMING, a - COAMING, b + COAMING, 0, 1.8, 'steel', 'coaming')
            S.slab(-hw, hw, a - COAMING, a, 0, 1.8, 'steel', 'coaming')
            S.slab(-hw, hw, b, b + COAMING, 0, 1.8, 'steel', 'coaming')
            for sgn in (-1, 1):
                nstr = max(2, int((b - a) / 14))
                for q in range(0, nstr, 2):
                    xa = a + (b - a) * q / nstr; xb = a + (b - a) * (q + 1) / nstr
                    S.quad(sgn * (hw + COAMING / 2) - .8, sgn * (hw + COAMING / 2) + .8, xa, xb, 1.85, 'hazard', 'coaming')
            # the shaft's dark throat: the opening's four walls dropping away
            T = 14.0
            for (p0, p1) in (((-hw, a), (hw, a)), ((hw, a), (hw, b)), ((hw, b), (-hw, b)), ((-hw, b), (-hw, a))):
                pa, pb = S.pt(p0[0], p0[1], 0), S.pt(p1[0], p1[1], 0)
                B.poly([pb, pa, S.pt(p0[0], p0[1], -T), S.pt(p1[0], p1[1], -T)], 'dark', 'walls')
        # ribs in the gaps: dark arches across the face, a lamp strip along each
        gaps = [(h0[1] + COAMING, h1[0] - COAMING) for h0, h1 in zip(holes, holes[1:])] + [(holes[-1][1] + COAMING, x1)]
        for (a, b) in gaps:
            if b - a < 40: continue
            nrib = max(1, int((b - a) / 90.0)) if b - a > 120 else 1
            for q in range(nrib):
                xr = a + (b - a) * (q + .5) / nrib
                S.slab(-HW, HW, xr - 2.0, xr + 2.0, 0.7, 4.0, 'rib', 'ribs')
                S.quad(-HW + 8, HW - 8, xr - .5, xr + .5, 4.05, 'flood', 'ribs')
        # a gantry arch in each of the middle gaps: two legs at the corners and a beam across, 18 m up, with a trolley and a hook
        for gi, (a, b) in enumerate(gaps[:-1]):
            if gi == 0 or b - a < 70: continue
            xr = (a + b) / 2
            for sgn in (-1, 1):
                S.slab(sgn * (HW - 6) - 3, sgn * (HW - 6) + 3, xr - 3, xr + 3, 0.7, 18, 'steel', 'gantry')
            S.slab(-HW + 3, HW - 3, xr - 3, xr + 3, 18, 22, 'orange' if gi % 2 else 'steel', 'gantry')
            tu = (hsel(k, gi, 3) - .5) * HW
            S.slab(tu - 6, tu + 6, xr - 4, xr + 4, 14.5, 18, 'hull_d', 'gantry')
            B.cyl(S.pt(tu, xr, 14.5), S.pt(tu, xr, 6.0), .5, .5, 4, 'dark', 'gantry')
            S.slab(tu - 2, tu + 2, xr - 2, xr + 2, 3.5, 6.0, 'steel', 'gantry')
        # conduits and a cable tray down the face's long edges
        for sgn in (-1, 1):
            S.slab(sgn * (HW - 14) - 3, sgn * (HW - 14) + 3, x0 + 2, x1 - 2, 0.7, 3.0, 'steel', 'ribs')
            S.slab(sgn * (HW - 24) - 1.4, sgn * (HW - 24) + 1.4, x0 + 2, x1 - 2, 0.7, 2.4, 'dark', 'ribs')
    # the corner girders between faces, each with a floodlight every 25 m
    Rc = HANG_A / math.cos(math.pi / 8)
    for k in range(8):
        a = (k + .5) * math.pi / 4
        dirn = (0.0, math.cos(a), math.sin(a)); tan = (0.0, -math.sin(a), math.cos(a))
        c0 = ((x0 + x1) / 2, dirn[1] * (Rc - 5), dirn[2] * (Rc - 5))
        obox(B, c0, ((1, 0, 0), dirn, tan), ((x1 - x0) / 2, 5.0, 7.0), 'steel', 'ribs')
        for q in range(int((x1 - x0) / 25)):
            xx = x0 + 12 + q * 25
            if abs(xx - x0) < 6: continue
            c1 = (xx, dirn[1] * (Rc - 10.6), dirn[2] * (Rc - 10.6))
            obox(B, c1, ((1, 0, 0), dirn, tan), (5.0, .6, 3.0), 'flood', 'ribs')
    # the end walls: the back wall (radial panels and the hub's iris), the front wall (round the tunnel's mouth)
    oct8 = regular(8, HANG_A, 0.0)
    Bk = Surf(B, (x0, 0.0, 0.0), (0.0, 0.0, 1.0), (1.0, 0.0, 0.0))     # facing +x, into the hangar
    Bk.poly(oct8, 0, 'rib', 'ends')
    step = 60.0; us = [-370 + step * i for i in range(0, 13)]
    Bk.cells(halfplanes(Bk._ccw(oct8)), us, us, 2.0, 0, 1.0, lambda i, j: 'wall_a' if (i + j) % 2 else 'wall_b', 'ends')
    ring = regular(16, 70, 0.0)
    Bk.slab_poly(ring, 0, 3, 'steel', 'ends')
    Bk.slab_poly(regular(16, 52, 0.0), 3, 4, 'dark', 'ends')
    Bk.poly(regular(16, 34, 0.0), 4.2, 'winblue', 'ends')
    Ft = Surf(B, (x1, 0.0, 0.0), (0.0, 0.0, 1.0), (-1.0, 0.0, 0.0))     # facing -x, into the hangar
    hw, hh = SLOT_W / 2, SLOT_H / 2
    for poly in (clip(oct8, 0, -1, -hh), clip(oct8, 0, 1, -hh), clip(clip(clip(oct8, -1, 0, -hw), 0, -1, hh), 0, 1, hh), clip(clip(clip(oct8, 1, 0, -hw), 0, -1, hh), 0, 1, hh)):
        if len(poly) < 3: continue
        Ft.poly(poly, 0, 'rib', 'ends')
        step = 60.0; us2 = [-370 + step * i for i in range(0, 13)]
        Ft.cells(halfplanes(Ft._ccw(poly)), us2, us2, 2.0, 0, 1.0, lambda i, j: 'wall_a' if (i + j) % 2 else 'wall_b', 'ends')
    for (u0, u1, v0, v1) in ((-hw - 10, hw + 10, hh, hh + 10), (-hw - 10, hw + 10, -hh - 10, -hh), (-hw - 10, -hw, -hh, hh), (hw, hw + 10, -hh, hh)):
        Ft.slab(u0, u1, v0, v1, 0, 4, 'trim', 'ends')
    # offices: lit window blocks either side of the tunnel's mouth
    for sgn in (-1, 1):
        for q in range(3):
            Ft.slab(sgn * (150 + q * 46) - 18, sgn * (150 + q * 46) + 18, -22, 22, 0, 10, 'hull_d', 'ends')
            Ft.quad(sgn * (150 + q * 46) - 14, sgn * (150 + q * 46) + 14, -4, 12, 10.05, 'win', 'ends')
    # the tunnel: four walls, a ring frame every 12.5 m
    xt0, xt1 = x1, HALF_L
    cyc = [(xt0, -hw, hh), (xt0, hw, hh), (xt0, hw, -hh), (xt0, -hw, -hh)]
    # (each wall faces the tunnel's inside)
    for (p, q) in ((cyc[0], cyc[1]), (cyc[1], cyc[2]), (cyc[2], cyc[3]), (cyc[3], cyc[0])):
        P0, P1 = p, q
        quad = [P0, P1, (P1[0] + (xt1 - xt0), P1[1], P1[2]), (P0[0] + (xt1 - xt0), P0[1], P0[2])]
        # (poly_out winds a face away from the point given: one beyond the wall, out in the hull, so the face looks in)
        c = tuple(sum(v[i] for v in quad) / 4 for i in range(3))
        B.poly_out(quad, (c[0], c[1] * 3, c[2] * 3), 'rib', 'tunnel')
    nring = 12
    for q in range(nring):
        xx = xt0 + 6 + q * ((xt1 - xt0 - 12) / (nring - 1))
        for sgn in (-1, 1):
            obox(B, (xx, sgn * (hw - 1.4), 0), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (1.5, 1.4, hh), 'steel', 'tunnel')
            obox(B, (xx, 0, sgn * (hh - 1.4)), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (1.5, hw, 1.4), 'steel', 'tunnel')

# ───────── a bay: below one pad (local frame: x along the axis, y across, z along the pad's up; z = 0 the hangar wall's plane) ─────────
class Frame:
    """Local (x, y, z) -> station coordinates: origin o, axes ex, ey, ez."""
    def __init__(self, o=(0, 0, 0), ex=(1, 0, 0), ey=(0, 1, 0), ez=(0, 0, 1)):
        self.o, self.ex, self.ey, self.ez = o, ex, ey, ez
    def pt(self, x, y, z): return lin((self.o, 1), (self.ex, x), (self.ey, y), (self.ez, z))
    def dir(self, x, y, z): return lin((self.ex, x), (self.ey, y), (self.ez, z))
    def axes(self): return (self.ex, self.ey, self.ez)

def bay_frame(pad):
    """The frame of a pad's bay: x along the axis, y across (the pad's t), z the pad's up; z < 0 is below the wall's plane."""
    return Frame(pad['c'], (1.0, 0.0, 0.0), pad['t'], pad['up'])

def build_bay(B, size, F=None, lod=0, attach=True):
    """One bay (class S, M or L): the room under a pad, closed all round: floor with the lift's cradle, ribbed walls, lamp strips, the ceiling (the hatch's
    underside) with its opening, an overhead gantry, fuel and service arms on the long walls, a lit control booth on one end, louvers. Faces wound
    toward the inside of the room (viewed from inside the bay)."""
    F = F or Frame()
    ln, wd = PAD_SIZES[size]; D = BAY_DEPTH[size]
    hx, hy = ln / 2 + BAY_MARGIN, wd / 2 + BAY_MARGIN       # the room's half extents
    zc = -3.5                                                # the ceiling's underside (the hatch's thickness above it)
    zf = -D                                                  # the floor
    def P(x, y, z): return F.pt(x, y, z)
    def inside_pt(): return F.pt(0, 0, (zc + zf) / 2)
    def quad_in(pts, mat, part='bay'):
        # (poly_out winds a face away from a point: a point beyond the face, on the room's far side of it, makes it look into the room)
        q = [P(*p) for p in pts]; c = tuple(sum(v[i] for v in q) / len(q) for i in range(3)); r = inside_pt()
        B.poly_out(q, (2 * c[0] - r[0], 2 * c[1] - r[1], 2 * c[2] - r[2]), mat, part)
    # the room's four walls and floor and ceiling (a ceiling with the opening)
    def wallq(x0, x1, y0, y1, z0, z1, mat, part='bay'):
        quad_in([(x0, y0, z0), (x1, y1, z0), (x1, y1, z1), (x0, y0, z1)], mat, part)
    wallq(-hx, hx, -hy, -hy, zf, zc, 'wall_a'); wallq(-hx, hx, hy, hy, zf, zc, 'wall_a')
    wallq(-hx, -hx, -hy, hy, zf, zc, 'wall_b'); wallq(hx, hx, -hy, hy, zf, zc, 'wall_b')
    quad_in([(-hx, -hy, zf), (hx, -hy, zf), (hx, hy, zf), (-hx, hy, zf)], 'deck')
    ox, oy = ln / 2 + .6, wd / 2 + .6                        # the opening
    for (x0, x1, y0, y1) in ((-hx, hx, -hy, -oy), (-hx, hx, oy, hy), (-hx, -ox, -oy, oy), (ox, hx, -oy, oy)):
        quad_in([(x0, y0, zc), (x1, y0, zc), (x1, y1, zc), (x0, y1, zc)], 'rib')
    # the hatch's frame round the opening (a thick collar down from the ceiling) and the shaft above is the hangar's own
    det = 2 - lod
    # the lift's cradle: four posts and a frame on the floor the platform comes down onto, hazard edges
    for sx in (-1, 1):
        for sy in (-1, 1):
            obox(B, P(sx * (ln / 2 - 5), sy * (wd / 2 - 5), zf + 1.5 + BAY_DECK / 2), F.axes(), (4.0, 4.0, BAY_DECK / 2 + 1.5), 'steel', 'bayfloor')
    obox(B, P(0, 0, zf + .6), F.axes(), (ln / 2 - 6, wd / 2 - 6, .6), 'hazard', 'bayfloor', skip=(5,))
    obox(B, P(0, 0, zf + .9), F.axes(), (ln / 2 - 9, wd / 2 - 9, .6), 'deck', 'bayfloor', skip=(5,))
    # wall ribs and bands: a rib every ~14 m along the long walls and the ends, a band at the floor and one below the ceiling
    for sy in (-1, 1):
        nrib = max(2, int(2 * hx / 14.0))
        for q in range(nrib + 1):
            x = -hx + 2 * hx * q / nrib
            obox(B, P(x, sy * (hy - 1.0), (zf + zc) / 2), F.axes(), (.9, 1.0, (zc - zf) / 2 - .2), 'rib', 'bay')
        obox(B, P(0, sy * (hy - .6), zf + 2.2), F.axes(), (hx - 1, .6, 1.2), 'hazard', 'bay', skip=(2, 3) if sy > 0 else (2, 3))
        obox(B, P(0, sy * (hy - .8), zc - 3.6), F.axes(), (hx - 1, .8, 1.8), 'steel', 'bay')
        # lamp strips (the bay's lights) along each long wall under the ceiling band
        for q in range(max(2, int(2 * hx / 9))):
            x = -hx + 6 + q * ((2 * hx - 12) / max(1, int(2 * hx / 9) - 1))
            obox(B, P(x, sy * (hy - 1.6), zc - 6.4), F.axes(), (2.2, .4, .5), 'flood', 'bay')
    for sx in (-1, 1):
        nrib = max(2, int(2 * hy / 14.0))
        for q in range(nrib + 1):
            y = -hy + 2 * hy * q / nrib
            obox(B, P(sx * (hx - 1.0), y, (zf + zc) / 2), F.axes(), (1.0, .9, (zc - zf) / 2 - .2), 'rib', 'bay')
    # wall plates between the ribs on the long walls (raised a little, alternating), the floor's plating, a fuel line and a cable tray along each long wall
    if det >= 1:
        for sy in (-1, 1):
            nrib = max(2, int(2 * hx / 14.0))
            for q in range(nrib):
                x0 = -hx + 2 * hx * q / nrib + 1.4; x1 = -hx + 2 * hx * (q + 1) / nrib - 1.4
                for (za, zb) in ((zf + 3.5, zf + (zc - zf) * .45), (zf + (zc - zf) * .45 + 1.0, zc - 8.5)):
                    obox(B, P((x0 + x1) / 2, sy * (hy - .35), (za + zb) / 2), F.axes(), ((x1 - x0) / 2, .35, (zb - za) / 2), 'wall_b' if (q + int(za)) % 2 else 'wall_a', 'bay')
        nx = max(2, int((2 * hx) / 12.0)); ny = max(2, int((2 * hy) / 12.0))
        for i in range(nx):
            for j in range(ny):
                x0 = -hx + 2 * hx * i / nx + .8; x1 = -hx + 2 * hx * (i + 1) / nx - .8; y0 = -hy + 2 * hy * j / ny + .8; y1 = -hy + 2 * hy * (j + 1) / ny - .8
                if abs((x0 + x1) / 2) < ln / 2 - 4 and abs((y0 + y1) / 2) < wd / 2 - 4: continue      # (under the cradle: its own plating)
                obox(B, P((x0 + x1) / 2, (y0 + y1) / 2, zf + .15), F.axes(), ((x1 - x0) / 2, (y1 - y0) / 2, .15), 'deck' if (i + j) % 2 else 'rib', 'bayfloor', skip=(5,))
        for sy in (-1, 1):
            B.cyl(P(-hx + 1, sy * (hy - 5.6), zf + 7.5), P(hx - 1, sy * (hy - 5.6), zf + 7.5), .55, .55, 8, 'orange' if sy > 0 else 'hazard', 'bayarms')
            for q in range(7):
                x = -hx + 6 + q * ((2 * hx - 12) / 6)
                obox(B, P(x, sy * (hy - 4.3), zf + 6.2), F.axes(), (.4, 1.3, .4), 'steel', 'bayarms')
            obox(B, P(0, sy * (hy - 2.6), zc - 8.0), F.axes(), (hx - 2, 1.6, .25), 'dark', 'bay')
            for q in range(int(2 * hx / 6)):
                obox(B, P(-hx + 3 + q * 6, sy * (hy - 2.6), zc - 8.0), F.axes(), (.2, 1.7, .3), 'steel', 'bay')
    # louver banks high on the end walls
    for sx in (-1, 1):
        for q in range(4):
            obox(B, P(sx * (hx - .6), -hy * .6 + q * hy * .4, zc - 10), F.axes(), (.6, 5.0, 2.0), 'dark', 'bay')
            for s in range(4): obox(B, P(sx * (hx - .9), -hy * .6 + q * hy * .4, zc - 10.5 + s * 1.1), F.axes(), (.5, 5.2, .35), 'steel', 'bay')
    # the control booth on one end: a glass-fronted box with a lit window and a catwalk to it
    bx = -hx + 6.5
    obox(B, P(bx, 0, zc - 12.5), F.axes(), (6.0, min(14.0, hy * .5), 5.0), 'hull_d', 'bayarms')
    B.poly_out([P(bx + 6.2, -min(11.0, hy * .4), zc - 14.2), P(bx + 6.2, min(11.0, hy * .4), zc - 14.2), P(bx + 6.2, min(11.0, hy * .4), zc - 9.8), P(bx + 6.2, -min(11.0, hy * .4), zc - 9.8)], P(bx + 40, 0, zc - 12), 'win', 'bayarms')
    obox(B, P(bx + 9, 0, zc - 18.0), F.axes(), (9.0, 1.2, .3), 'steel', 'bayarms')
    # the overhead gantry: two rails along the long walls and a bridge across with its trolley and hook
    for sy in (-1, 1): obox(B, P(0, sy * (hy - 3.0), zc - 2.0), F.axes(), (hx - 2, .8, .8), 'steel', 'bayarms')
    obox(B, P(hx * .25, 0, zc - 2.4), F.axes(), (1.8, hy - 3, .9), 'orange', 'bayarms')
    obox(B, P(hx * .25, hy * .3, zc - 4.2), F.axes(), (2.6, 2.6, 1.4), 'hull_d', 'bayarms')
    B.cyl(P(hx * .25, hy * .3, zc - 5.6), P(hx * .25, hy * .3, zc - 14), .35, .35, 4, 'dark', 'bayarms')
    obox(B, P(hx * .25, hy * .3, zc - 14.8), F.axes(), (.9, .9, .9), 'steel', 'bayarms')
    # fuel and service arms on the long walls: a base on a rail, an upper and a fore arm, a nozzle head, and a hose looped between
    n_arms = {'S': 2, 'M': 3, 'L': 4}[size]
    for sy in (-1, 1):
        for q in range(n_arms):
            x = -hx * .55 + q * (hx * 1.15 / max(1, n_arms - 1))
            z0 = zf + 9 + (q % 2) * 6
            obox(B, P(x, sy * (hy - 2.4), z0), F.axes(), (2.2, 2.0, 2.2), 'hull_d', 'bayarms')
            elbow = P(x, sy * (hy - 9.0), z0 + 5.0); head = P(x + (4 if q % 2 else -4), sy * (hy - 16.0), z0 + 1.2)
            beam(B, P(x, sy * (hy - 3.5), z0), elbow, 1.4, 1.4, F.ez, 'orange' if sy > 0 else 'hazard', 'bayarms')
            beam(B, elbow, head, 1.1, 1.1, F.ez, 'steel', 'bayarms')
            obox(B, lin((head, 1)), F.axes(), (.9, .9, .9), 'dark', 'bayarms')
            B.cyl(P(x + 1.2, sy * (hy - 3.0), z0 - .5), P(x + 1.2, sy * (hy - 3.0), zf + 4), .4, .4, 5, 'dark', 'bayarms')
        # a fuel tank cluster against the long wall at the floor
        for q in range(2 if size != 'S' else 1):
            xx = hx * (.45 - q * .9)
            B.cyl(P(xx, sy * (hy - 5), zf + 1), P(xx, sy * (hy - 5), zf + 11), 3.0, 3.0, 12 if det == 2 else 8, 'steel', 'bayarms')
    return {'depth': D, 'hx': hx, 'hy': hy}

# ───────── the ring between the hulls (the cutaway render only: nothing of it is seen in the game) ─────────
def build_ring(B, lod=0):
    """Service decks, corridors, tanks and the utilities spine in the 570 m thick ring between the hangar (apothem 330) and the outer hull (900),
    behind the bays (which end at 330 + 66): a corridor deck, fuel tanks, a reactor ring and the trunks that run the drum's length."""
    x0, x1 = HANG_X[0] + 30, HANG_X[1] - 30
    rnd = Rnd(3)
    for k in range(8):
        d = face_dir(k); t = (0.0, -d[2], d[1])
        def at(x, u, r): return lin(((x, 0, 0), 1), (d, r), (t, u))
        # the service corridor deck just under the bays (r 410), a long box with lit windows along it, ribs every 60 m
        obox(B, at((x0 + x1) / 2, 0, 412), ((1, 0, 0), t, d), ((x1 - x0) / 2, 120.0, 4.0), 'deck', 'ring')
        for q in range(int((x1 - x0) / 60)):
            xx = x0 + 30 + q * 60
            obox(B, at(xx, 0, 424), ((1, 0, 0), t, d), (1.5, 120.0, 8.0), 'rib', 'ring')
            for sgn in (-1, 1): obox(B, at(xx, sgn * 119, 424), ((1, 0, 0), t, d), (4.0, .5, 3.0), 'win', 'ring')
        # fuel and water tanks between r 460 and 700, in banks
        for q in range(int((x1 - x0) / 110)):
            xx = x0 + 55 + q * 110
            for sgn in (-1, 0, 1):
                B.cyl(at(xx - 36, sgn * 74, 560), at(xx + 36, sgn * 74, 560), 30, 30, 18, 'steel', 'ring')
                B.cyl(at(xx - 36, sgn * 74, 640), at(xx + 36, sgn * 74, 640), 24, 24, 16, 'hull_g', 'ring')
        # the radial service shafts between the bays: tall boxes from the corridor deck to the hull
        for q in range(5):
            xx = x0 + (x1 - x0) * (q + .5) / 5
            obox(B, at(xx, 150, 640), ((1, 0, 0), t, d), (8.0, 8.0, 250.0), 'rib', 'ring')
    # the utilities spine: a trunk along each corner at r 480, and a ring of reactors toward the back
    for k in range(8):
        a = (k + .5) * math.pi / 4; Rc = 520.0 / math.cos(math.pi / 8)
        dirn = (0.0, math.cos(a), math.sin(a)); tan = (0.0, -math.sin(a), math.cos(a))
        obox(B, ((x0 + x1) / 2, dirn[1] * Rc, dirn[2] * Rc), ((1, 0, 0), dirn, tan), ((x1 - x0) / 2, 14.0, 14.0), 'orange', 'ring')
        obox(B, ((x0 + x1) / 2, dirn[1] * (Rc + 24), dirn[2] * (Rc + 24)), ((1, 0, 0), dirn, tan), ((x1 - x0) / 2, 6.0, 6.0), 'steel', 'ring')
        for q in range(2):
            B.cyl((x0 + 60 + q * 90, dirn[1] * (Rc + 90), dirn[2] * (Rc + 90)), (x0 + 130 + q * 90, dirn[1] * (Rc + 90), dirn[2] * (Rc + 90)), 38, 38, 20, 'hull_w', 'ring')
