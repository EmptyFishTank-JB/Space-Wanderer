"""Space Wanderer flora: the shared half of the plant generator (species.py describes the plants, build_flora.py writes the game's files).

Pure Python 3 with numpy and Pillow, so it runs in the cloud container and on any machine; run inside Blender (blender -b -P build_flora.py -- --blend out.blend)
it also builds every mesh as a Blender object named <species>_v<n>_lod<k> (the same names export_owner.py reads back, so a generated plant can be opened,
sculpted and dropped back in as the owner's own).

Frame: meters, +X east, +Y north, +Z up, the foot of the trunk at the origin (the instance's frame in the game: east, north, the ground's up).
A vertex carries (docs/flora/README.md, "Vertex attributes"):
  position, normal (foliage: bent outward from the crown's middle), uv (into the one atlas, flora-tex.png), ao (baked crown occlusion, 0..1),
  mat (material flags: 1 alpha-tested, 2 foliage (two-sided, translucent, wrap light), 4 tinted by the world (alien families), 8 glows at night),
  wind (trunk sway weight, branch bend weight, leaf flutter weight, the branch's own phase), all 0..1.
"""
import math
import random

# ───────────────────────── materials ─────────────────────────
M_ALPHA, M_FOLIAGE, M_ALIEN, M_GLOW = 1, 2, 4, 8
BARK = 0
LEAF = M_ALPHA | M_FOLIAGE


# ───────────────────────── vectors ─────────────────────────
def add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def mul(a, k): return (a[0] * k, a[1] * k, a[2] * k)
def dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
def length(a): return math.sqrt(dot(a, a))
def norm(a):
    l = length(a)
    return (0.0, 0.0, 1.0) if l < 1e-12 else (a[0] / l, a[1] / l, a[2] / l)
def lerp(a, b, t): return (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t)
def clamp(x, a=0.0, b=1.0): return a if x < a else b if x > b else x


def frame_of(d):
    """Two unit axes square to d (and to each other)."""
    d = norm(d)
    h = (0.0, 0.0, 1.0) if abs(d[2]) < 0.9 else (1.0, 0.0, 0.0)
    u = norm(cross(h, d))
    return u, cross(d, u)


def rotate(v, axis, ang):
    """v turned by ang about the unit axis (Rodrigues)."""
    c, s = math.cos(ang), math.sin(ang)
    return add(add(mul(v, c), mul(cross(axis, v), s)), mul(axis, dot(axis, v) * (1 - c)))


# ───────────────────────── the atlas ─────────────────────────
# 8 x 8 tiles of 64 px in a 512 x 512 RGBA texture (textures.py paints them). A tile is named; uv() maps a (u, v) in 0..1 inside a tile to the atlas.
ATLAS = 512
TILE = 64
TILES = {}


def tile(name, col, row, w=1, h=1):
    TILES[name] = (col, row, w, h)


for i, n in enumerate(['bark_brown', 'bark_gray', 'bark_birch', 'bark_pine', 'bark_palm', 'bark_dead', 'bark_root', 'bark_alien']):
    tile(n, i, 0)
for i, n in enumerate(['leaf_oak', 'leaf_maple', 'leaf_birch', 'leaf_acacia', 'leaf_kapok', 'leaf_mangrove', 'leaf_bush', 'leaf_scrub']):
    tile(n, i, 1)
for i, n in enumerate(['needle_spruce', 'needle_pine', 'needle_krumm', 'heather', 'fern', 'cushion', 'fanleaf', 'tumble']):
    tile(n, i, 2)
for i, n in enumerate(['cactus', 'pear', 'barrel', 'agave', 'yucca', 'grass', 'grass_dry', 'reed']):
    tile(n, i, 3)
for i, n in enumerate(['flower_red', 'flower_yellow', 'flower_blue', 'cattail', 'alien_pod', 'alien_fan', 'alien_spiral', 'alien_cap']):
    tile(n, i, 4)
tile('blade_hi', 0, 5)   # a grass blade, the near grass's (gpu-flora-glsl.js reads it)
tile('alien_leaf', 1, 5)
tile('alien_gill', 2, 5)
tile('skirt', 3, 5)      # a fan palm's skirt of dead leaves
tile('flower_white', 4, 5)
tile('lichen', 5, 5)
tile('bark_kapok', 6, 5)
tile('bark_cactus_dry', 7, 5)
tile('frond', 0, 6, 1, 2)      # a coconut palm's frond, 64 x 128: the rachis along v, root at the bottom
tile('frond_dry', 1, 6, 1, 2)


def uv(name, u, v):
    c, r, w, h = TILES[name]
    pad = 0.5 / TILE
    u = clamp(u, pad, 1 - pad)
    v = clamp(v, pad, 1 - pad)
    # (v = 0, a card's root, is the tile's bottom row in the picture; the atlas is sent to the card unflipped, so the shader reads row r from the top)
    return ((c + u * w) * TILE / ATLAS, (r + (1 - v) * h) * TILE / ATLAS)


# ───────────────────────── the mesh ─────────────────────────
class Mesh:
    """Triangles with the flora's vertex attributes. Every add_* takes a wind tuple (trunk, branch, leaf, phase) for its vertices, or a function of the point."""

    def __init__(self):
        self.P, self.N, self.UV, self.AO, self.MAT, self.W, self.I = [], [], [], [], [], [], []

    def v(self, p, n, t, mat, wind, ao=1.0):
        self.P.append(p); self.N.append(norm(n)); self.UV.append(t); self.MAT.append(mat); self.W.append(wind); self.AO.append(ao)
        return len(self.P) - 1

    def tri(self, a, b, c):
        self.I.extend((a, b, c))

    def quad(self, a, b, c, d):
        self.I.extend((a, b, c, a, c, d))

    @property
    def tris(self):
        return len(self.I) // 3

    def extend(self, other):
        o = len(self.P)
        for k in ('P', 'N', 'UV', 'AO', 'MAT', 'W'):
            getattr(self, k).extend(getattr(other, k))
        self.I.extend(i + o for i in other.I)

    def bounds(self):
        if not self.P:
            return (0, 0, 0), (0, 0, 0)
        xs, ys, zs = zip(*self.P)
        return (min(xs), min(ys), min(zs)), (max(xs), max(ys), max(zs))

    # ─── tubes: trunks, branches, roots, stems ───
    def tube(self, pts, radii, sides, tex, wind, uv_rep=1.0, cap=False, ao=None, ribs=0, rib_k=0.0, mat=BARK, closed_end=True):
        """A tube along the polyline pts (radii at each point), sides around; the bark tile wraps once around (twice on a thick trunk) and repeats along by length.
        wind(i, t) -> (trunk, branch, leaf, phase) for the ring at point i (t its share of the length). ribs: a star cross-section (cacti), rib_k how deep."""
        n = len(pts)
        if n < 2 or sides < 3:
            return
        # parallel transport of the frame along the line, so the tube does not twist
        d0 = norm(sub(pts[1], pts[0]))
        u, w = frame_of(d0)
        total = sum(length(sub(pts[i + 1], pts[i])) for i in range(n - 1)) or 1.0
        along = 0.0
        rings = []
        for i in range(n):
            if i == 0:
                d = d0
            elif i == n - 1:
                d = norm(sub(pts[i], pts[i - 1]))
            else:
                d = norm(sub(pts[i + 1], pts[i - 1]))
            # transport u onto the plane square to d
            u = norm(sub(u, mul(d, dot(u, d))))
            w = cross(d, u)
            if i > 0:
                along += length(sub(pts[i], pts[i - 1]))
            t = along / total
            wi = wind(i, t)
            a_o = ao(i, t) if ao else 1.0
            ring = []
            wraps = 1 if radii[0] < 0.25 else 2
            for s in range(sides + 1):
                ang = 2 * math.pi * s / sides
                ca, sa = math.cos(ang), math.sin(ang)
                r = radii[i]
                if ribs:
                    r *= 1 - rib_k * (0.5 - 0.5 * math.cos(ang * ribs))
                nn = add(mul(u, ca), mul(w, sa))
                p = add(pts[i], mul(nn, r))
                tu = (s / sides) * wraps % 1.0 if s < sides else 1.0
                tv = (along / (2 * math.pi * max(radii[0], 0.02) * uv_rep)) % 1.0
                ring.append(self.v(p, nn, uv(tex, tu if s < sides else 0.999, tv), mat, wi, a_o))
            rings.append(ring)
        for i in range(n - 1):
            for s in range(sides):
                a, b, c, d = rings[i][s], rings[i][s + 1], rings[i + 1][s + 1], rings[i + 1][s]
                self.quad(a, b, c, d)
        if cap and closed_end:
            dn = norm(sub(pts[-1], pts[-2]))
            tip = self.v(add(pts[-1], mul(dn, radii[-1] * 0.6)), dn, uv(tex, 0.5, 0.5), mat, wind(n - 1, 1.0), ao(n - 1, 1.0) if ao else 1.0)
            for s in range(sides):
                self.tri(rings[-1][s], rings[-1][s + 1], tip)

    # ─── cards: leaf clusters, sprays, flowers ───
    def card(self, center, right, up, tex, wind_root, wind_tip, normal=None, ao=1.0, mat=LEAF, bend=0.0, segs=1, crown=None, u0=0.0, u1=1.0):
        """A textured quad from center - right to center + right, from its root edge (center) to center + up (the texture's v from 0 at the root to 1 at the tip), bent back along
        its normal by bend (meters at the tip) over segs rows. normal: given, else right x up. crown (c, k): the foliage normal bent toward the outward direction from c by k."""
        n0 = norm(normal or cross(right, up))
        rows = []
        for j in range(segs + 1):
            t = j / segs
            base = add(add(center, mul(up, t)), mul(n0, bend * t * t))
            row = []
            for i, su in ((0, -1.0), (1, 1.0)):
                p = add(base, mul(right, su))
                nn = n0
                if crown:
                    c, k = crown
                    out = norm(sub(p, c))
                    if dot(out, n0) < 0:
                        out = mul(out, -1.0) if k < 0.99 else out
                    nn = norm(lerp(n0, norm(sub(p, c)), k))
                wr = tuple(wind_root[q] + (wind_tip[q] - wind_root[q]) * t for q in range(4))
                row.append(self.v(p, nn, uv(tex, u0 + (u1 - u0) * i, t), mat, wr, ao))
            rows.append(row)
        for j in range(segs):
            self.quad(rows[j][0], rows[j][1], rows[j + 1][1], rows[j + 1][0])

    def cross_cards(self, center, size, tex, wind_root, wind_tip, rng, n=2, crown=None, ao=1.0, mat=LEAF, tilt=0.35, up=(0, 0, 1)):
        """n cards crossed about a turned axis through center (a leaf cluster), each 2*size square, centered (root at the bottom edge)."""
        ax = norm(add(up, (rng.uniform(-tilt, tilt), rng.uniform(-tilt, tilt), 0)))
        a0 = rng.uniform(0, math.pi)
        u, w = frame_of(ax)
        for k in range(n):
            ang = a0 + math.pi * k / n
            right = mul(add(mul(u, math.cos(ang)), mul(w, math.sin(ang))), size)
            self.card(sub(center, mul(ax, size)), right, mul(ax, 2 * size), tex, wind_root, wind_tip, crown=crown, ao=ao, mat=mat)

    def blade(self, root, direction, width, length_, droop, tex, wind_phase, segs=3, mat=LEAF, ao_root=0.55, crown=None, side=None, fold=0.0, u0=0.0, u1=1.0, normal_up=True):
        """A strap leaf or blade from root along direction, drooping under gravity by droop (share of its length), tapering to its tip (the texture's alpha gives the shape).
        fold: the two halves folded up along the midrib into a V (palm fronds, agave)."""
        d = norm(direction)
        sd = norm(side or cross((0, 0, 1), d) if abs(d[2]) < 0.98 else (1, 0, 0))
        pts = []
        p = root
        seg = length_ / segs
        dd = d
        for j in range(segs + 1):
            pts.append(p)
            dd = norm(add(dd, (0, 0, -droop * 2.2 / segs)))
            p = add(p, mul(dd, seg))
        rows = []
        for j, p in enumerate(pts):
            t = j / segs
            dj = norm(sub(pts[min(j + 1, segs)], pts[max(j - 1, 0)]))
            nup = norm(cross(sd, dj)) if normal_up else norm(cross(dj, sd))
            if nup[2] < 0 and normal_up:
                nup = mul(nup, -1.0)
            hw = width * (1.0 if tex not in ('agave', 'yucca') else (1 - 0.85 * t))
            lift = mul(nup, fold * hw)
            a_o = ao_root + (1 - ao_root) * t
            wr = (0.0, 0.25 * t, t, wind_phase)
            nn_c = nup if not crown else norm(lerp(nup, norm(sub(p, crown[0])), crown[1]))
            l = self.v(add(sub(p, mul(sd, hw)), lift), nn_c, uv(tex, u0, t), mat, wr, a_o)
            if fold > 0:
                m = self.v(p, nn_c, uv(tex, 0.5 * (u0 + u1), t), mat, wr, a_o)
            r = self.v(add(add(p, mul(sd, hw)), lift), nn_c, uv(tex, u1, t), mat, wr, a_o)
            rows.append((l, m, r) if fold > 0 else (l, r))
        for j in range(segs):
            a, b = rows[j], rows[j + 1]
            if fold > 0:
                self.quad(a[0], a[1], b[1], b[0]); self.quad(a[1], a[2], b[2], b[1])
            else:
                self.quad(a[0], a[1], b[1], b[0])

    def blob(self, center, radii, tex, wind, rings=5, sides=8, mat=BARK, ao_bottom=0.6, flat_bottom=True, ribs=0, rib_k=0.0, top=1.0, axis_z=(0, 0, 1), axis_x=None):
        """An ellipsoid (pads, barrels, cushions, caps): radii (x, y, z) along axis_x, axis_y = z x x, axis_z. top < 1 cuts it (a dome)."""
        az = norm(axis_z)
        ax = norm(axis_x or frame_of(az)[0])
        ay = cross(az, ax)
        rows = []
        lo = 0.0 if not flat_bottom else 0.5
        for j in range(rings + 1):
            th = math.pi * (lo + (top - lo) * j / rings) if flat_bottom else math.pi * top * j / rings
            # th from 0 (bottom) to pi (top)
            z = -math.cos(th)
            rz = math.sin(th)
            row = []
            for s in range(sides + 1):
                ang = 2 * math.pi * s / sides
                k = 1 - rib_k * (0.5 - 0.5 * math.cos(ang * ribs)) if ribs else 1.0
                lx, ly, lz = math.cos(ang) * rz * radii[0] * k, math.sin(ang) * rz * radii[1] * k, z * radii[2]
                p = add(center, add(add(mul(ax, lx), mul(ay, ly)), mul(az, lz)))
                nl = norm(add(add(mul(ax, lx / max(radii[0], 1e-6) ** 2), mul(ay, ly / max(radii[1], 1e-6) ** 2)), mul(az, lz / max(radii[2], 1e-6) ** 2)))
                ao = ao_bottom + (1 - ao_bottom) * clamp(0.5 + 0.5 * z)
                row.append(self.v(p, nl, uv(tex, s / sides if s < sides else 0.999, j / rings), mat, wind(p), ao))
            rows.append(row)
        for j in range(rings):
            for s in range(sides):
                self.quad(rows[j][s], rows[j][s + 1], rows[j + 1][s + 1], rows[j + 1][s])
        if flat_bottom and lo > 0:
            pass  # (the dome's foot is in the ground)


def rng_for(species, variant):
    """A plant's own random draws: the same species and variant are the same plant on every build."""
    h = 2166136261
    for ch in f'{species}:{variant}':
        h = ((h ^ ord(ch)) * 16777619) & 0xFFFFFFFF
    return random.Random(h)


# ───────────────────────── baked crown occlusion ─────────────────────────
def bake_crown_ao(mesh, center, radii, k=0.55, floor=0.3, foliage_only=False):
    """Darken what lies deep in a crown: a vertex's occlusion by how far inside the ellipsoid (center, radii) it is, and lower in the crown a little more (the sky is above)."""
    for i, p in enumerate(mesh.P):
        if foliage_only and not (mesh.MAT[i] & M_FOLIAGE):
            continue
        q = ((p[0] - center[0]) / radii[0], (p[1] - center[1]) / radii[1], (p[2] - center[2]) / radii[2])
        r = length(q)
        inside = clamp(1 - r)
        below = clamp(-q[2] * 0.5 + 0.5)
        ao = 1 - k * inside - 0.25 * below * clamp(1.2 - r)
        mesh.AO[i] = max(floor, min(mesh.AO[i], ao))


def ground_ao(mesh, h0=0.6, floor=0.45):
    """The foot of a plant darker (the ground's own shade, the grass round it): occlusion rising over the first h0 meters."""
    for i, p in enumerate(mesh.P):
        if p[2] < h0:
            mesh.AO[i] = min(mesh.AO[i], floor + (1 - floor) * clamp(p[2] / h0))


# ───────────────────────── painting the atlas ─────────────────────────
def paint_atlas(seed=7):
    """The 512 x 512 RGBA atlas (numpy uint8, rows from the top): bark tiles opaque, foliage tiles with a hard alpha (the shader's alpha test, eased by the mip level). Pixel art at 64 px a tile:
    a plant on screen at 1X is rarely more than 64 px tall, so a texel is about a pixel at the nearest LOD."""
    import numpy as np
    R = np.random.default_rng(seed)
    A = np.zeros((ATLAS, ATLAS, 4), np.float32)

    def tile_px(name):
        c, r, w, h = TILES[name]
        return A[r * TILE:(r + h) * TILE, c * TILE:(c + w) * TILE]

    def vnoise(h, w, cell, rng):
        gh, gw = h // cell + 2, w // cell + 2
        g = rng.random((gh, gw))
        y = np.arange(h)[:, None] / cell
        x = np.arange(w)[None, :] / cell
        y0, x0 = np.floor(y).astype(int), np.floor(x).astype(int)
        fy, fx = y - y0, x - x0
        fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
        a = g[y0, x0] * (1 - fx) + g[y0, (x0 + 1) % gw] * fx
        b = g[(y0 + 1) % gh, x0] * (1 - fx) + g[(y0 + 1) % gh, (x0 + 1) % gw] * fx
        return a * (1 - fy) + b * fy

    def wrapnoise(h, w, cell, rng):
        # tileable across u (a tube's seam): the noise of a cylinder, as the sum of the plain noise and its mirror blended at the edges
        n = vnoise(h, w, cell, rng)
        k = np.linspace(0, 1, w)[None, :]
        return n * (1 - k) + n[:, ::-1] * k

    def bark(name, base, dark, streak=8, rings=0, birch=False, plates=False, seed_=0):
        t = tile_px(name)
        h, w = t.shape[:2]
        rng = np.random.default_rng(seed + seed_)
        n = 0.55 * wrapnoise(h, w, 4, rng) + 0.3 * wrapnoise(h, w, 2, rng) + 0.15 * rng.random((h, w))
        cols = np.arange(w)
        fur = 0.5 + 0.5 * np.sin(cols / w * 2 * np.pi * streak + 3 * wrapnoise(h, w, 8, rng) * 2)[None, :] if streak else 0
        k = np.clip(0.35 + 0.5 * n + 0.25 * (fur if streak else 0), 0, 1)
        if plates:
            k = k * (0.7 + 0.3 * (vnoise(h, w, 6, rng) > 0.45))
        c = np.array(dark)[None, None, :] * (1 - k[..., None]) + np.array(base)[None, None, :] * k[..., None]
        if rings:
            y = np.arange(h)[:, None]
            band = (np.sin(y / h * 2 * np.pi * rings) > 0.75)
            c = c * np.where(band[..., None], 0.72, 1.0)
        if birch:
            marks = (vnoise(h, w, 5, rng) > 0.72) & ((np.arange(h)[:, None] % 9) < 2)
            c = np.where(marks[..., None], np.array([40, 38, 36]), c)
        t[..., :3] = c
        t[..., 3] = 255

    bark('bark_brown', [112, 86, 62], [50, 38, 28], 7, seed_=1)
    bark('bark_gray', [140, 136, 126], [78, 74, 68], 3, seed_=2)
    bark('bark_birch', [226, 222, 210], [170, 165, 155], 0, birch=True, seed_=3)
    bark('bark_pine', [150, 92, 58], [64, 40, 30], 4, plates=True, seed_=4)
    bark('bark_palm', [150, 128, 96], [86, 70, 52], 2, rings=8, seed_=5)
    bark('bark_dead', [168, 160, 146], [96, 90, 82], 9, seed_=6)
    bark('bark_root', [104, 88, 70], [48, 40, 34], 5, seed_=7)
    bark('bark_alien', [210, 210, 214], [120, 118, 130], 3, rings=5, seed_=8)
    bark('bark_kapok', [150, 146, 128], [90, 88, 76], 2, seed_=9)
    bark('bark_cactus_dry', [150, 130, 96], [96, 80, 60], 6, seed_=10)

    def stamp_ellipse(t, cx, cy, rx, ry, ang, col, a=255):
        h, w = t.shape[:2]
        x0, x1 = int(max(0, cx - max(rx, ry) - 1)), int(min(w, cx + max(rx, ry) + 2))
        y0, y1 = int(max(0, cy - max(rx, ry) - 1)), int(min(h, cy + max(rx, ry) + 2))
        if x1 <= x0 or y1 <= y0:
            return
        yy, xx = np.mgrid[y0:y1, x0:x1]
        dx, dy = xx + 0.5 - cx, yy + 0.5 - cy
        ca, sa = np.cos(ang), np.sin(ang)
        u, v = (dx * ca + dy * sa) / max(rx, 0.5), (-dx * sa + dy * ca) / max(ry, 0.5)
        m = u * u + v * v <= 1
        sl = t[y0:y1, x0:x1]
        sl[m, :3] = col
        sl[m, 3] = a

    def stroke(t, x0, y0, x1, y1, wdt, col):
        n = int(max(abs(x1 - x0), abs(y1 - y0)) * 2) + 1
        for k in range(n + 1):
            s = k / n
            stamp_ellipse(t, x0 + (x1 - x0) * s, y0 + (y1 - y0) * s, wdt, wdt, 0, col)

    def vary(c, rng, k=0.18):
        return np.clip(np.array(c) * (1 + rng.uniform(-k, k)) + rng.uniform(-10, 10, 3), 0, 255)

    def cluster(name, cols, n=70, size=(3.0, 1.6), shape='round', lobes=False, seed_=0, sparse=False, twigs=None):
        t = tile_px(name)
        h, w = t.shape[:2]
        rng = np.random.default_rng(seed + 100 + seed_)
        if twigs:
            for _ in range(5):
                a = rng.uniform(-1.2, 1.2)
                stroke(t, w / 2, h - 2, w / 2 + np.sin(a) * w * 0.4, h - 2 - np.cos(a) * h * 0.75, 0.7, twigs)
        for k in range(n):
            # leaves in a rough ball, root at the bottom middle: the darker ones first (inside), the lighter on top (outside, lit)
            r = np.sqrt(rng.random()) * 0.46
            a = rng.uniform(0, 2 * np.pi)
            cx, cy = w / 2 + np.cos(a) * r * w, h * 0.52 + np.sin(a) * r * h * (0.8 if shape != 'flat' else 0.38)
            if shape == 'flat':
                cy = h * 0.4 + np.sin(a) * r * h * 0.35
            depth = k / n
            base = cols[int(rng.integers(len(cols)))]
            col = vary(np.array(base) * (0.62 + 0.5 * depth), rng)
            rx, ry = size[0] * rng.uniform(0.8, 1.25), size[1] * rng.uniform(0.8, 1.25)
            ang = rng.uniform(0, np.pi)
            stamp_ellipse(t, cx, cy, rx, ry, ang, col)
            if lobes:
                for q in (-1, 1):
                    stamp_ellipse(t, cx + np.cos(ang + q * 1.2) * rx * 0.8, cy + np.sin(ang + q * 1.2) * rx * 0.8, rx * 0.6, ry * 0.9, ang + q * 0.9, col * 0.95)
        if sparse:
            m = vnoise(h, w, 7, rng) > 0.6
            t[m, 3] = 0

    cluster('leaf_oak', [[70, 104, 44], [58, 92, 40], [84, 116, 52]], 150, (3.4, 2.2), lobes=True, seed_=1)
    cluster('leaf_maple', [[86, 124, 46], [72, 112, 40], [100, 132, 52]], 130, (3.4, 2.6), lobes=True, seed_=2)
    cluster('leaf_birch', [[118, 146, 60], [100, 132, 52], [136, 158, 70]], 220, (2.0, 1.4), seed_=3)
    cluster('leaf_acacia', [[92, 112, 50], [80, 100, 46], [106, 122, 60]], 230, (1.6, 1.1), shape='flat', seed_=4)
    cluster('leaf_kapok', [[52, 96, 40], [44, 84, 36], [64, 108, 46]], 140, (3.6, 2.0), seed_=5)
    cluster('leaf_mangrove', [[40, 82, 40], [34, 72, 36], [52, 96, 46]], 150, (3.2, 1.8), seed_=6)
    cluster('leaf_bush', [[72, 110, 46], [60, 98, 40], [86, 122, 54]], 170, (2.6, 1.8), seed_=7)
    cluster('leaf_scrub', [[118, 124, 92], [100, 108, 80], [132, 134, 104]], 70, (1.5, 1.0), seed_=8, sparse=True, twigs=[90, 76, 62])
    cluster('heather', [[150, 90, 140], [120, 70, 120], [70, 96, 60], [60, 84, 52]], 200, (1.3, 1.1), seed_=9)

    # needles: a spruce spray (a twig, needles all along it, drooping tips), a pine tuft (needles fanning from the root), krummholz (dense, dark)
    def spray(name, col, dark, n=26, length_=0.42, droop=0.25, seed_=0, width=1.0):
        t = tile_px(name)
        h, w = t.shape[:2]
        rng = np.random.default_rng(seed + 200 + seed_)
        stroke(t, w / 2, h - 1, w / 2, 3, 0.8, dark)
        for side in (-1, 1):
            for k in range(n):
                y = h - 3 - k * (h - 8) / n
                L = w * length_ * (1 - 0.6 * k / n) * width
                for q in range(3):
                    x1 = w / 2 + side * L * (0.6 + 0.2 * q)
                    stroke(t, w / 2, y, x1, y - L * droop * (0.5 + q * 0.3), 0.55, vary(col if q else dark, rng, 0.12))
    spray('needle_spruce', [46, 78, 58], [32, 56, 44], seed_=1)
    spray('needle_krumm', [40, 70, 50], [28, 48, 38], 30, 0.38, 0.1, seed_=2)
    t = tile_px('needle_pine')
    rng = np.random.default_rng(seed + 230)
    for k in range(70):
        a = rng.uniform(-1.3, 1.3)
        L = rng.uniform(0.55, 0.95) * 60
        stroke(t, 32 + rng.uniform(-3, 3), 62, 32 + np.sin(a) * L * 0.6, 62 - np.cos(a) * L, 0.5, vary([60, 96, 52], rng, 0.15))
    # (more needles, thicker, so a crown keeps its body at a distance; their own draws, so the tiles painted after are as they were)
    more = np.random.default_rng(seed + 231)
    for k in range(90):
        a = more.uniform(-1.45, 1.45)
        L = more.uniform(0.3, 0.9) * 60
        stroke(t, 32 + more.uniform(-5, 5), 62 - more.uniform(0, 8), 32 + np.sin(a) * L * 0.62, 60 - np.cos(a) * L, 0.9, vary([56, 90, 50], more, 0.18))
    # a fern frond: a midrib, its pinnae shrinking to the tip
    t = tile_px('fern')
    stroke(t, 32, 63, 32, 2, 0.7, [60, 96, 40])
    for k in range(18):
        y = 60 - k * 3.3
        L = 26 * (1 - k / 19) ** 0.7 + 2
        for side in (-1, 1):
            for q in range(5):
                s = (q + 1) / 5
                stamp_ellipse(t, 32 + side * L * s, y - L * 0.25 * s, 1.6, 1.0, 0.3 * side, vary([80, 124, 50], rng, 0.1))
    # moss cushion (opaque), with tiny flowers
    t = tile_px('cushion')
    n = vnoise(64, 64, 3, rng) * 0.6 + rng.random((64, 64)) * 0.4
    t[..., :3] = np.array([60, 92, 44]) * (0.6 + 0.6 * n[..., None])
    t[..., 3] = 255
    for k in range(40):
        stamp_ellipse(t, rng.uniform(0, 64), rng.uniform(0, 64), 0.9, 0.9, 0, [236, 220, 236] if k % 3 else [240, 200, 90])
    # lichen-gray rosette, for the alpine cushion's rock-hugging kin and the snag's patches
    t = tile_px('lichen')
    n = vnoise(64, 64, 4, rng)
    t[..., :3] = np.array([150, 158, 120]) * (0.7 + 0.5 * n[..., None]); t[..., 3] = 255
    # a fan palm's leaf: a half disk of segments from the petiole's tip
    t = tile_px('fanleaf')
    for k in range(17):
        a = np.pi * (k / 16) - np.pi / 2
        for q in range(26):
            r = 4 + q * 1.15
            stamp_ellipse(t, 32 + np.sin(a) * r, 60 - np.cos(a) * r * 0.95, 1.6 + q * 0.04, 1.2, a, vary([70, 110, 56], rng, 0.08))
    # a tumbleweed's tangle
    t = tile_px('tumble')
    for k in range(90):
        a, b = rng.uniform(0, 2 * np.pi), rng.uniform(0, 2 * np.pi)
        r1, r2 = np.sqrt(rng.random()) * 28, np.sqrt(rng.random()) * 28
        stroke(t, 32 + np.cos(a) * r1, 32 + np.sin(a) * r1, 32 + np.cos(b) * r2, 32 + np.sin(b) * r2, 0.45, vary([170, 140, 96], rng, 0.15))
    # cactus skins: ribs (lighter crests, darker grooves) along u, spines as pale dots in rows
    def cactus(name, col, spine, ribs=4, dots=7, seed_=0):
        t = tile_px(name)
        rng = np.random.default_rng(seed + 300 + seed_)
        x = np.arange(64)[None, :]
        rib = 0.5 + 0.5 * np.cos(x / 64 * 2 * np.pi * ribs)
        n = vnoise(64, 64, 6, rng)
        t[..., :3] = np.array(col)[None, None, :] * (0.62 + 0.42 * rib[..., None] + 0.12 * n[..., None])
        t[..., 3] = 255
        for i in range(ribs):
            for j in range(dots):
                stamp_ellipse(t, (i + 0.0) * 64 / ribs + 0.5, (j + 0.5) * 64 / dots + (i % 2) * 3, 1.1, 1.1, 0, spine)
    cactus('cactus', [70, 112, 66], [222, 214, 180], 4, 8, 1)
    cactus('barrel', [74, 116, 60], [214, 170, 80], 6, 9, 2)
    t = tile_px('pear')
    n = vnoise(64, 64, 8, rng)
    t[..., :3] = np.array([96, 134, 64])[None, None, :] * (0.75 + 0.35 * n[..., None]); t[..., 3] = 255
    for k in range(30):
        stamp_ellipse(t, rng.uniform(2, 62), rng.uniform(2, 62), 1.0, 1.0, 0, [226, 210, 150])
    # agave and yucca: a strap leaf (the card is the leaf), pale margins; the shape tapers in the mesh, the alpha keeps a little spine at the tip
    for name, col, edge in (('agave', [100, 136, 124], [170, 180, 130]), ('yucca', [96, 120, 72], [150, 150, 96])):
        t = tile_px(name)
        x = np.abs(np.arange(64)[None, :] - 31.5) / 32
        y = np.arange(64)[:, None] / 63
        shade = 0.75 + 0.35 * (1 - x) - 0.1 * y
        t[..., :3] = np.array(col)[None, None, :] * shade[..., None]
        t[x[0] > 0.86, :3] = edge if False else t[x[0] > 0.86, :3]
        t[:, (x[0] > 0.84)] = np.concatenate([np.array(edge, np.float32), [255]])
        t[..., 3] = 255
    # grass: a tuft of blades on one card (the far tufts), and one blade for the near grass's shader
    def grass(name, cols, n=16, hgt=(0.6, 1.0), seed_=0, heads=None):
        t = tile_px(name)
        rng = np.random.default_rng(seed + 400 + seed_)
        for k in range(n):
            x0 = 32 + rng.uniform(-12, 12)
            a = rng.uniform(-0.5, 0.5)
            L = rng.uniform(*hgt) * 62
            x1, y1 = x0 + np.sin(a) * L, 63 - np.cos(a) * L
            col = vary(cols[int(rng.integers(len(cols)))], rng, 0.15)
            steps = 14
            for s in range(steps):
                f = s / steps
                stamp_ellipse(t, x0 + (x1 - x0) * f + a * 6 * f * f, 63 + (y1 - 63) * f, 1.4 * (1 - f) + 0.4, 1.6, 0, col * (0.7 + 0.45 * f))
            if heads:
                stamp_ellipse(t, x1 + a * 6, y1, 1.5, 4, a, heads)
    grass('grass', [[86, 124, 50], [72, 110, 44], [104, 136, 58]], 18, seed_=1)
    grass('grass_dry', [[170, 150, 96], [150, 130, 82], [186, 168, 110]], 18, seed_=2)
    grass('reed', [[90, 120, 60], [76, 106, 52]], 10, (0.8, 1.0), seed_=3)
    t = tile_px('blade_hi')
    for y in range(64):
        f = 1 - y / 63
        hw = 9 * (1 - f) ** 0.9 + 0.6
        t[y, int(32 - hw):int(32 + hw) + 1, :3] = np.array([92, 128, 56]) * (0.6 + 0.5 * f)
        t[y, int(32 - hw):int(32 + hw) + 1, 3] = 255
    # flowers: a few heads on stems on one card, bright enough to read at 1X
    def flowers(name, petal, center, seed_=0):
        t = tile_px(name)
        rng = np.random.default_rng(seed + 500 + seed_)
        for k in range(5):
            x0 = 32 + rng.uniform(-14, 14)
            x1, y1 = x0 + rng.uniform(-6, 6), rng.uniform(8, 30)
            stroke(t, x0, 63, x1, y1, 0.6, [70, 110, 46])
            r = rng.uniform(4.5, 7.0)
            for p in range(7):
                a = p * 2 * np.pi / 7
                stamp_ellipse(t, x1 + np.cos(a) * r * 0.55, y1 + np.sin(a) * r * 0.55, r * 0.5, r * 0.32, a, vary(petal, rng, 0.08))
            stamp_ellipse(t, x1, y1, r * 0.28, r * 0.28, 0, center)
    flowers('flower_red', [214, 54, 50], [60, 30, 20], 1)
    flowers('flower_yellow', [240, 196, 40], [150, 80, 20], 2)
    flowers('flower_blue', [96, 110, 230], [240, 220, 120], 3)
    flowers('flower_white', [240, 238, 230], [230, 180, 40], 4)
    t = tile_px('cattail')
    stroke(t, 32, 63, 32, 4, 0.7, [90, 116, 60])
    stamp_ellipse(t, 32, 18, 3.4, 11, 0, [104, 70, 44])
    # a palm frond (64 x 128): the rachis up the middle, leaflets slanting out and drooping
    for name, col in (('frond', [70, 116, 52]), ('frond_dry', [150, 120, 80])):
        t = tile_px(name)
        h = t.shape[0]
        stroke(t, 32, h - 1, 32, 2, 0.9, np.array(col) * 0.8)
        for k in range(40):
            y = h - 4 - k * (h - 8) / 40
            L = 30 * (1 - (k / 41) ** 1.6)
            for side in (-1, 1):
                stroke(t, 32, y, 32 + side * L, y - L * 0.45, 0.8, vary(col, rng, 0.1))
    t = tile_px('skirt')
    for k in range(40):
        x0 = rng.uniform(4, 60)
        stroke(t, x0, 0, x0 + rng.uniform(-4, 4), rng.uniform(40, 63), 1.2, vary([128, 100, 70], rng, 0.15))
    # the alien families (painted pale: the world's own hue is laid on in the shader, M_ALIEN)
    t = tile_px('alien_pod')
    for k in range(3):
        cx, cy = 20 + k * 12, 22 + (k % 2) * 16
        stroke(t, cx, 0, cx, cy - 8, 0.6, [150, 150, 160])
        stamp_ellipse(t, cx, cy, 6.5, 9, 0, [250, 236, 200])
        stamp_ellipse(t, cx, cy, 4, 6, 0, [255, 250, 230])
    t = tile_px('alien_fan')
    for k in range(13):
        a = np.pi * k / 12 - np.pi / 2
        for q in range(28):
            r = q * 1.1
            stamp_ellipse(t, 32 + np.sin(a) * r, 62 - np.cos(a) * r, 2.6, 1.3, a, [200, 205, 215] if q % 7 else [150, 150, 170])
    t = tile_px('alien_spiral')
    y = np.arange(64)[:, None]
    t[..., :3] = np.array([210, 214, 220]) * (0.75 + 0.25 * np.sin(y / 64 * 2 * np.pi * 6))[..., None]
    t[..., 3] = 255
    t = tile_px('alien_cap')
    n = vnoise(64, 64, 6, rng)
    t[..., :3] = np.array([220, 216, 224]) * (0.8 + 0.25 * n[..., None]); t[..., 3] = 255
    for k in range(16):
        stamp_ellipse(t, rng.uniform(0, 64), rng.uniform(0, 64), 3, 3, 0, [250, 250, 250])
    cluster('alien_leaf', [[200, 204, 214], [180, 184, 200], [220, 222, 230]], 60, (4.0, 2.2), seed_=20)
    t = tile_px('alien_gill')
    x = np.arange(64)[None, :]
    t[..., :3] = np.array([150, 140, 160]) * (0.6 + 0.4 * (np.sin(x / 64 * 2 * np.pi * 16) > 0))[..., None]; t[..., 3] = 255
    # the transparent texels take their tile's mean color: the card's mip levels average them in, and black there would darken every far crown (and the impostors baked from it)
    for (c, r, w, h) in TILES.values():
        t = A[r * TILE:(r + h) * TILE, c * TILE:(c + w) * TILE]
        m = t[..., 3] > 127
        if m.any() and not m.all():
            t[~m, :3] = t[m, :3].mean(axis=0)
    return np.clip(A, 0, 255).astype(np.uint8)
