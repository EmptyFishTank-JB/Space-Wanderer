"""The Courser (Meridian Drive Works multi-role ship), modeled to the hover racers' bar. Game frame: +X fore, +Y starboard, +Z up, meters.

Concept followed: assets/concepts/ships/small-civilian-aged-multi-purpose-001.webp (the catalog's "player starter ship": a chunky faceted white
and gray gunship with a long faceted canopy on the nose, chin guns under it, wing-mounted guns, a utility turret on the back, dorsal nacelle
humps with louvered intakes, rear engines with glowing cores, thin orange lines, and a splayed mechanical leg with a foot on a hinge). Also read
for the plan: small-civilian-aged-multi-purpose-exploration-001 (the cleaner shuttle: not copied). Ideas, not a copy.

The plan and every number the game uses stay the Courser's own (src/flight/shiptypes.js: 28 m long, 38.4 m across the wing, hardpoints, seat, gear
feet at z -4, three engines at y -7/0/7, nav lamps).

LOD 0 about 20k triangles (the racers' lod0 is 16k-25k), LOD 1 about 3k, LOD 2 a silhouette of a few hundred. Materials with the racers' player slots
(`player: 'paint'` the livery accent, `'light'` the lamps). Parts: gear (stows), canopy (pivot at the rear hinge), ramp (pivot at the flank's foot),
engines, guns, lights; a part's pivot/axis/range are in the manifest.
"""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from hdlib import Builder, G
import numpy as np

CONFIG = {
    'id': 'courser', 'name': 'Courser', 'atlas': [1024, 512, 128], 'lodPx': [24, 9, 0],   # LOD 0 until the ship is this many pixels long, LOD 1 until the next, then LOD 2 (crossfaded over a band)
    'size': {'length': 28, 'span': 38.4, 'height': 8.2},
    'bounds': None,
    'texm': 0.06,
    'paint': {'ao_distance': 5.0, 'ao_samples': 24, 'soot': [(-15.6, -7, 0, 4.5), (-15.6, 0, 0, 4.5), (-15.6, 7, 0, 4.5)]},
}

# the registry's numbers (src/flight/shiptypes.js, courser): the model's attach points are these
SEAT = [9.4, 0, 1.25]
HARDPOINTS = [('hp_m_p', 'medium', 'port wing', [9, -9, 0.4]), ('hp_m_s', 'medium', 'starboard wing', [9, 9, 0.4]),
              ('hp_s_p', 'small', 'port nose', [13, -3.2, -1.1]), ('hp_s_s', 'small', 'starboard nose', [13, 3.2, -1.1])]
ENGINE_Y, ENGINE_X, NOZZLE_X = [-7, 0, 7], -14.0, -15.65
GEAR = [(8, 0), (-8, -6), (-8, 6)]
GEAR_TOP, GEAR_FEET = -2.3, -4.0

# ───────── the fuselage: sections (x, half-width, top, bottom, shoulder share) ─────────
SECT = [(-14.0, 9.6, 2.9, -2.1, .62), (-11.0, 8.7, 3.25, -2.45, .62), (-6.0, 7.2, 3.45, -2.75, .6), (0.0, 6.0, 3.15, -2.7, .58),
        (5.0, 5.0, 2.75, -2.45, .55), (9.5, 3.9, 2.0, -2.0, .5), (12.0, 2.6, 1.05, -1.5, .5), (14.0, 1.25, .55, -.75, .5)]
RIDGE = 0.22

def prof(x):
    if x <= SECT[0][0]: return list(SECT[0][1:])
    for a, b in zip(SECT, SECT[1:]):
        if a[0] <= x <= b[0]:
            t = (x - a[0]) / (b[0] - a[0])
            return [a[i] + (b[i] - a[i]) * t for i in range(1, 5)]
    return list(SECT[-1][1:])

def hw(x): return prof(x)[0]
def ztop(x, y=0.0):
    w, top, bot, sh = prof(x)
    y = abs(y)
    if y <= w * sh: return top + RIDGE * (1 - y / (w * sh))
    zu = top - 0.30 * (top - bot)
    return top + (zu - top) * min(1.0, (y - w * sh) / (w * (1 - sh)))
def zbot(x, y=0.0):
    w, top, bot, sh = prof(x)
    y = abs(y)
    return bot - 0.12 * (1 - min(1.0, y / (0.62 * w)))

def ring_at(x):
    w, top, bot, sh = prof(x)
    zu, zl = top - 0.30 * (top - bot), bot + 0.32 * (top - bot)
    return [(x, 0, top + RIDGE), (x, w * sh, top), (x, w, zu), (x, w, zl), (x, .62 * w, bot), (x, 0, bot - .12),
            (x, -.62 * w, bot), (x, -w, zl), (x, -w, zu), (x, -w * sh, top)]

# ───────── the wing: planform (root leading edge, tip leading, tip trailing, root trailing) ─────────
W_RLE, W_TLE, W_TTE, W_RTE = (7.0, 4.4), (-2.0, 19.2), (-10.0, 19.2), (-12.0, 8.6)
W_TOP = (0.35, 0.04)      # top z at the root and the tip
W_BOT = (-0.65, -0.34)
def wing_edge(side, t, which):
    """Point (x, y) on the leading (0) or trailing (1) edge, t 0 root .. 1 tip, for side (-1 port, 1 starboard)."""
    a, b = (W_RLE, W_TLE) if which == 0 else (W_RTE, W_TTE)
    return (a[0] + (b[0] - a[0]) * t, side * (a[1] + (b[1] - a[1]) * t))
def wing_t(y): return min(1.0, max(0.0, (abs(y) - W_RLE[1]) / (W_TLE[1] - W_RLE[1])))
def wing_top(x, y): t = wing_t(y); return W_TOP[0] + (W_TOP[1] - W_TOP[0]) * t

def build(B, lod):
    d = [1.0, 0.5, 0.0][lod]
    segs = [16, 10, 6][lod]
    F = lod == 0
    # materials: the livery's cream and grey blocking, the accent orange is the player's paint slot (the racers' convention), lamps are the light slots
    B.mat('cream', (224, 223, 214), .55, 0, style='hull', cell=(3.6, 2.6), seed=3, vary=.09, grime=.24, line=.07)
    B.mat('cream2', (212, 211, 201), .55, 0, style='hull', cell=(2.8, 1.9), seed=7, vary=.11, grime=.28, line=.07)
    B.mat('grey', (122, 128, 136), .5, .15, style='hull', cell=(2.2, 1.6), seed=11, vary=.13, grime=.26, line=.075)
    B.mat('slate', (84, 90, 100), .5, .2, style='hull', cell=(1.3, 1.0), seed=13, vary=.13, grime=.3, line=.06)
    B.mat('dark', (48, 52, 58), .45, .4, style='hull', cell=(0.9, 0.7), seed=17, vary=.2, grime=.4, line=.05)
    B.mat('orange', (232, 140, 44), .5, 0, style='hull', cell=(1.6, 1.0), seed=19, vary=.08, grime=.15, line=.05, player='paint')
    B.mat('engine', (68, 70, 76), .35, .6, style='hull', cell=(1.0, .8), seed=23, vary=.18, grime=.5, line=.05)
    B.mat('steel', (150, 154, 160), .3, .8, style='hull', cell=(0.8, 0.6), seed=29, vary=.15, grime=.2, line=.04)
    B.mat('glass', (64, 104, 124), .1, 0, kind='glass', tex=False)
    B.mat('nav_red', (255, 70, 60), .3, 0, kind='lamp', tag='nav', tex=False, player='light')
    B.mat('nav_green', (80, 255, 130), .3, 0, kind='lamp', tag='nav', tex=False, player='light')
    B.mat('thrust', (140, 200, 255), .2, 0, kind='lamp', tag='thrust', tex=False, player='light')
    B.mat('beacon', (255, 90, 60), .3, 0, kind='lamp', tag='beacon', tex=False, player='light')
    B.mat('lamp_white', (245, 240, 220), .3, 0, kind='lamp', tex=False, player='light')
    B.part('gear', gear=True)
    B.part('engines'); B.part('guns'); B.part('lights')
    B.part('canopy', pivot=[4.6, 0, 2.5], axis=[0, 1, 0], range=[0, 60], note='hinged at the rear of the glass; opens up and back')
    B.part('ramp', pivot=[-2.0, -7.0, -1.9], axis=[1, 0, 0], range=[0, 75], note='the port flank boarding ramp: hinged at its foot, drops outward')
    B.part('turret_p', pivot=[-3.2, -4.4, 3.4], axis=[0, 0, 1], range=[-180, 180], note='a utility mount turns')
    B.part('turret_s', pivot=[-3.2, 4.4, 3.4], axis=[0, 0, 1], range=[-180, 180], note='a utility mount turns')

    def rivets(p0, p1, n, nrm=(0, 0, 1), m='dark', r=.045):
        if not F: return
        for i in range(n):
            t = i / max(1, n - 1)
            c = [p0[k] + (p1[k] - p0[k]) * t + nrm[k] * r * .5 for k in range(3)]
            B.box(c[0], c[1], c[2], r * 2, r * 2, r, m)
    def pipe(pts, r=.09, m='dark', sg=6, clamps=False, part='hull'):
        for a, b in zip(pts, pts[1:]):
            B.cyl(a, b, r, r, sg, m, part, cap0=False, cap1=False)
        if clamps and F:
            for a, b in zip(pts, pts[1:]):
                for t in (0.25, 0.75):
                    c = [a[k] + (b[k] - a[k]) * t for k in range(3)]
                    B.box(c[0], c[1], c[2] + r * .4, .22, .22, r * 2.4, 'slate')
    def louvers(x0, x1, y, z, n, sy, sz=.12, m='dark', tilt=0.0):
        """Slats across a vent: n boxes between x0 and x1 at (y, z)."""
        for k in range(n):
            xx = x0 + (x1 - x0) * (k + .5) / n
            B.box(xx, y, z, (x1 - x0) / n * .55, sy, sz, m)
    def sphere(c, r, mat, part='hull', n=8, rows=5):
        rings = []
        for j in range(1, rows):
            a = math.pi * j / rows
            rings.append([(c[0] + r * math.cos(a), c[1] + r * math.sin(a) * math.cos(2 * math.pi * i / n), c[2] + r * math.sin(a) * math.sin(2 * math.pi * i / n)) for i in range(n)])
        B.loft(rings, mat, part, cap_first=True, cap_last=True)

    # ───── the fuselage: faceted sections, recessed panels, the orange line round chosen panels ─────
    xs = [-14, -11, -8.5, -6, -3, 0, 2.5, 5, 7.5, 9.5, 11, 12.5, 14] if lod == 0 else [-14, -9, -4, 0, 5, 9.5, 12, 14] if lod == 1 else [-14, -6, 3, 9.5, 14]
    rings = [ring_at(x) for x in xs]
    def block(k, i):
        x = (xs[k] + xs[k + 1]) / 2
        if x > 11.2: return 'grey' if i in (0, 1, 9) else 'slate'
        if i in (0, 1, 9): return 'grey' if (x < -11.5 or (3.0 < x < 6.0 and i == 0)) else ('cream2' if k % 2 else 'cream')
        if i in (2, 8): return 'cream2' if x > -1 else 'cream'
        if i in (3, 7): return 'grey'
        return 'slate' if k % 2 else 'grey'
    faces = B.loft(rings, 'cream', mat_of=block, cap_first=True, cap_last=True)
    nk = len(xs) - 1
    if lod < 2:
        grid = [[faces[k * 10 + i] for i in range(10)] for k in range(nk)]
        top = [grid[k][i] for k in range(nk) for i in (0, 1, 9)]
        side = [grid[k][i] for k in range(nk) for i in (2, 8)]
        low = [grid[k][i] for k in range(nk) for i in (3, 7, 4, 6, 5)]
        B.inset(top, 0.13, -0.045)
        B.inset(side, 0.13, -0.04)
        B.inset(low, 0.12, -0.04)
        # the orange lines: the rim of chosen top panels (thin, and the player's paint slot)
        if F:
            picks = [grid[k][i] for (k, i) in ((3, 1), (3, 9), (5, 1), (5, 9), (7, 0), (4, 0), (6, 2), (6, 8), (9, 1), (9, 9))]
            for f in picks:
                if f and f.is_valid:
                    r = B.inset([f], 0.085, 0.0)
                    for q in r: q.material_index = B.matIndex['orange']
    if F:
        # rivet rows on the deck's ring seams and along its long seams
        for x in xs[2:-2]:
            w, tp, bt, sh = prof(x)
            n = int(w * sh * 2 / 0.8)
            for j in range(n + 1):
                y = -w * sh + (2 * w * sh) * j / max(1, n)
                B.box(x, y, ztop(x, y) + .02, .1, .1, .05, 'dark')
        for fy in (-0.5, 0.5):
            for k in range(2, len(xs) - 3):
                x0, x1 = xs[k], xs[k + 1]
                for t in (0.25, 0.5, 0.75):
                    x = x0 + (x1 - x0) * t; w, tp, bt, sh = prof(x); y = fy * w * sh
                    B.box(x, y, ztop(x, y) + .02, .1, .1, .05, 'slate')
    # ───── wings: slabs, panels, flap lines, hinge fairings ─────
    for s in (-1, 1):
        rle, tle, tte, rte = [(a[0], s * a[1]) for a in (W_RLE, W_TLE, W_TTE, W_RTE)]
        def pt(p, which, up): return (p[0], p[1], (W_TOP if up else W_BOT)[which])
        top = [pt(rle, 0, 1), pt(tle, 1, 1), pt(tte, 1, 1), pt(rte, 0, 1)]
        bot = [pt(rle, 0, 0), pt(tle, 1, 0), pt(tte, 1, 0), pt(rte, 0, 0)]
        mid = (0.5 * (rle[0] + tte[0]), s * 12.0, -0.15)
        topF = []
        ncol, nrow = (4, 3) if F else (3, 2) if lod == 1 else (1, 1)
        def gp(u, v, tp):   # u along the span 0..1, v along the chord 0..1 (leading to trailing)
            a = [top[0][k] + (top[1][k] - top[0][k]) * u for k in range(3)] if tp else [bot[0][k] + (bot[1][k] - bot[0][k]) * u for k in range(3)]
            b = [top[3][k] + (top[2][k] - top[3][k]) * u for k in range(3)] if tp else [bot[3][k] + (bot[2][k] - bot[3][k]) * u for k in range(3)]
            return tuple(a[k] + (b[k] - a[k]) * v for k in range(3))
        for i in range(ncol):
            for j in range(nrow):
                u0, u1, v0, v1 = i / ncol, (i + 1) / ncol, j / nrow, (j + 1) / nrow
                m = 'cream' if (i + j) % 2 == 0 else 'cream2'
                if i == ncol - 1 and lod < 2: m = 'grey'
                f = B.poly_out([gp(u0, v0, 1), gp(u1, v0, 1), gp(u1, v1, 1), gp(u0, v1, 1)], mid, m, 'hull')
                topF.append(f)
                B.poly_out([gp(u0, v0, 0), gp(u1, v0, 0), gp(u1, v1, 0), gp(u0, v1, 0)], mid, 'grey' if j else 'slate', 'hull')
        # edges: leading, trailing, tip, root
        B.poly_out([top[0], top[1], bot[1], bot[0]], mid, 'grey')
        B.poly_out([top[3], top[2], bot[2], bot[3]], mid, 'slate')
        B.poly_out([top[1], top[2], bot[2], bot[1]], mid, 'slate')
        B.poly_out([top[0], top[3], bot[3], bot[0]], mid, 'slate')
        if lod < 2: B.inset(topF, 0.1, -0.03)
        if F:
            # aileron lines and hinge fairings along the trailing edge, a leading-edge sensor strip
            for u in (0.30, 0.55, 0.80):
                a = wing_edge(s, u, 1); z = wing_top(a[0], a[1]) + .1
                B.box(a[0] + .55, a[1], z - .12, 1.0, .5, .22, 'slate', bevel=.04)
            for u in (0.18, 0.42, 0.66, 0.9):
                a = wing_edge(s, u, 0); z = wing_top(a[0], a[1])
                B.box(a[0] - .5, a[1], z + .03, .9, .55, .1, 'dark', bevel=.02)
            # wing-root fillet strakes
            B.box(-3.0, s * 5.6, 0.62, 8.0, .6, .5, 'grey', bevel=.06, taper=(.9, .8))
            # rivet lines along the aileron seams and the root
            for u in (0.30, 0.55, 0.80):
                a = wing_edge(s, u, 0); b = wing_edge(s, u, 1)
                rivets((a[0] - 1.6, a[1], wing_top(a[0], a[1]) + .03), (b[0] + 1.6, b[1], wing_top(b[0], b[1]) + .03), 9, m='slate')
            # a stenciled-looking raised pad and a tie-down ring on each wing
            B.box(-5.2, s * 13.4, wing_top(-5.2, 13.4) + .05, 1.6, 1.0, .1, 'dark', bevel=.03)
            B.cyl((-5.2, s * 13.4, wing_top(-5.2, 13.4) + .1), (-5.2, s * 13.4, wing_top(-5.2, 13.4) + .22), .28, .28, 8, 'steel', cap0=False)
        if lod < 2:
            # wing-tip nav housing: red to port, green to starboard
            m = 'nav_red' if s < 0 else 'nav_green'
            y = s * 19.2
            B.box(-8.0, y - s * .1, 0.18, 1.9, .5, .62, 'slate', 'lights', bevel=.05 if d else 0)
            B.box(-8.0, y + s * .22, 0.2, 1.4, .14, .42, m, 'lights')
            if F:
                B.box(-2.4, y - s * .1, 0.0, .5, .5, .3, 'lamp_white', 'lights')   # a leading-edge tip lamp
        # underside: a chain of hardpoint-free pylons? keep it clean; an under-wing vent grille
        if F:
            louvers(-8.0, -3.0, s * 12.0, -0.62, 8, 1.6, .06)

    # ───── the canopy: a long faceted bubble on the nose, frame and mullions, seats and a lit console under it ─────
    def canopy_ring(x, wd, hh):
        z0 = ztop(x, 0) - 0.18
        pts = [(-1.0, 0), (-.8, .5), (-.36, 1.0), (.36, 1.0), (.8, .5), (1.0, 0)]
        return [(x, wd * a, z0 + hh * b) for a, b in pts]
    cx = [(4.6, 2.6, .9), (6.8, 2.6, 1.0), (9.0, 2.3, .95), (10.9, 1.75, .7), (12.2, 1.1, .3)]
    cr = [canopy_ring(*c) for c in cx]
    B.loft(cr, 'glass', part='canopy', closed=False, cap_first=False, cap_last=False)
    if lod < 2: B.cyl((4.4, -2.7, ztop(4.4, 0) - .1), (4.4, 2.7, ztop(4.4, 0) - .1), 0.17, 0.17, 6 if lod else 5, 'slate', 'canopy')
    if lod < 2:
        for r in cr:
            for a, b in zip(r, r[1:]):
                B.cyl(a, b, 0.075, 0.075, 6 if F else 4, 'slate', 'canopy', cap0=False, cap1=False)
        for j in range(6):
            for a, b in zip(cr, cr[1:]):
                w = 0.1 if j in (2, 3) else 0.08
                B.cyl(a[j], b[j], w, w, 6 if F else 4, 'slate', 'canopy', cap0=False, cap1=False)
        B.cyl(cr[-1][0], cr[-1][-1], 0.1, 0.1, 6, 'slate', 'canopy', cap0=False, cap1=False)
        # a brow plate over the glass, a wiper and a sensor blister
        B.box(12.4, 0, ztop(12.4, 0) + .06, 1.5, 1.7, .22, 'grey', 'hull', bevel=.05 if d else 0, taper=(.8, .85))
    if F:
        zc = ztop(9.2, 0) - 0.18
        for s in (-1, 1):   # two seats with headrests, harness straps and a side console under the glass
            B.box(9.0, 0.78 * s, zc + .34, 1.0, .64, .3, 'slate', 'canopy', bevel=0.05)
            B.box(8.62, 0.78 * s, zc + .8, .2, .56, .8, 'slate', 'canopy', bevel=0.04)
            B.box(8.55, 0.78 * s, zc + 1.3, .26, .36, .24, 'dark', 'canopy', bevel=.04)
            B.box(8.78, 0.78 * s - .18, zc + 0.85, .05, .06, .75, 'orange', 'canopy')
            B.box(8.78, 0.78 * s + .18, zc + 0.85, .05, .06, .75, 'orange', 'canopy')
            B.box(9.4, 1.52 * s, zc + .5, 1.2, .28, .5, 'dark', 'canopy', bevel=.03)
        B.box(10.5, 0, zc + .28, 1.1, 2.4, .5, 'dark', 'canopy', taper=(.7, 1), bevel=.04)
        for k in range(5):
            B.box(10.2 + .03 * k, (k - 2) * .42, zc + .62, .42, .32, .02, 'lamp_white', 'canopy')
        for k in range(3): B.box(10.1, (k - 1) * .75, zc + .75, .06, .5, .3, 'slate', 'canopy')
        B.box(9.7, 0, zc + 1.6, .5, 1.8, .1, 'slate', 'canopy', bevel=.02)   # an overhead panel

    # ───── the nose: chin intake pods, the chin guns on sponsons, landing lamps, a sensor blister ─────
    for s in (-1, 1):
        x0, x1 = 7.6, 12.2
        B.box((x0 + x1) / 2, 3.0 * s, -1.0, x1 - x0, 1.6, 1.3, 'grey', 'guns', bevel=0.1 if d else 0, taper=(.9, .85))
        if lod < 2: B.box((x0 + x1) / 2 - .2, 3.0 * s, -.3, x1 - x0 - 1.0, 1.2, .24, 'cream', 'guns')
        if lod < 2: B.box(10.3, 3.0 * s, -1.0, .4, 1.22, 1.02, 'dark', 'guns')
        B.cyl((11.4, 3.2 * s, -1.1), (13.0, 3.2 * s, -1.1), 0.15, 0.15, 8 if lod < 2 else 5, 'dark', 'guns')
        if lod < 2: B.cyl((12.5, 3.2 * s, -1.1), (13.0, 3.2 * s, -1.1), 0.24, 0.24, 8, 'engine', 'guns')
        if F:
            for k in range(4): B.cyl((11.7 + k * .28, 3.2 * s, -1.1), (11.8 + k * .28, 3.2 * s, -1.1), .22, .22, 8, 'engine', 'guns')
            B.box(11.0, 3.0 * s, -0.42, 1.6, .5, .1, 'dark', 'guns')
            B.cyl((10.0, 3.0 * s + s * .9, -1.0), (10.0, 3.0 * s + s * .9, -.3), .11, .11, 6, 'steel', 'guns')
        B.box(12.6, 0.62 * s, -0.62, .55, .55, .22, 'lamp_white', 'lights')   # landing lamps, under the nose
    # the nose's grilled intakes (the concept's black louvered scoops at the chin)
    for s in (-1, 1):
        if lod < 2: B.box(10.6, 1.8 * s, -0.42, 2.0, .8, .6, 'dark', 'hull', bevel=.06 if d else 0, taper=(.85, .8))
        if F: louvers(9.8, 11.4, 1.8 * s, -0.08, 5, .6, .06, 'slate')
    if F:
        sphere((13.2, 0, 0.18), .34, 'steel', 'hull', 8, 5)   # a forward sensor blister
        B.cyl((13.0, 0, .18), (13.05, 0, .18), .34, .34, 8, 'dark', cap0=True)

    # ───── dorsal: utility turret mounts, louvered engine intakes, a sensor dome, antennas, vent grilles, armor plates, conduits ─────
    for s, pn in ((-1, 'turret_p'), (1, 'turret_s')):
        if lod == 2: break
        x, y = -3.2, 4.4 * s
        z = ztop(x, y)
        B.cyl((x, y, z - .1), (x, y, z + .3), 1.15, 1.0, max(8, segs), 'slate', 'hull')
        B.cyl((x, y, z + .3), (x, y, z + .5), 0.9, 0.7, max(8, segs), 'grey', pn)
        B.box(x + .5, y, z + .7, 1.7, 0.95, .45, 'cream', pn, bevel=0.08 if d else 0, taper=(.8, .8))
        B.cyl((x + 1.3, y - .22, z + .72), (x + 2.6, y - .22, z + .72), .1, .1, 6, 'dark', pn)
        B.cyl((x + 1.3, y + .22, z + .72), (x + 2.6, y + .22, z + .72), .1, .1, 6, 'dark', pn)
        if F:
            B.box(x - .25, y, z + .78, .6, .8, .3, 'dark', pn)
            B.box(x + .6, y, z + 1.0, .9, .5, .1, 'slate', pn)
            for a in range(0, 360, 60):   # bolts round the turret ring
                ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
                B.cyl((x + 1.05 * ca, y + 1.05 * sa, z + .3), (x + 1.05 * ca, y + 1.05 * sa, z + .4), .06, .06, 5, 'dark', cap0=False)
    for s in ((-1, 1) if lod < 2 else ()):   # louvered intake scoops on the nacelle humps (the concept's dark vented fairings)
        x0, x1, y = -10.6, -4.8, 7.0 * s
        z = ztop(x0, y)
        B.box((x0 + x1) / 2, y, z + .5, x1 - x0, 3.2, 1.0, 'cream2', bevel=0.12 if d else 0, taper=(.74, .8))
        B.box((x0 + x1) / 2, y, z + .96, x1 - x0 - 1.4, 2.4, .14, 'dark')
        if F:
            for k in range(9): B.box(x0 + .9 + k * (x1 - x0 - 1.8) / 8, y, z + 1.0, .2, 2.3, .16, 'slate')
            B.box(x1 + .05, y, z + .5, .12, 2.6, .7, 'dark')
            rivets((x0 + .4, y - 1.5 * s, z + .98), (x1 - .4, y - 1.5 * s, z + .98), 8, m='slate')
            rivets((x0 + .4, y + 1.5 * s, z + .98), (x1 - .4, y + 1.5 * s, z + .98), 8, m='slate')
    if lod < 2:
        z = ztop(-6.5, 0)
        B.cyl((-6.5, 0, z), (-6.5, 0, z + .2), 1.0, 0.9, max(8, segs), 'slate')
        B.cyl((-6.5, 0, z + .2), (-6.5, 0, z + .78), .78, .15, max(8, segs), 'cream')
        B.cyl((-9.0, 0, ztop(-9, 0)), (-9.0, 0, ztop(-9, 0) + 1.2), .05, .03, 5, 'dark')
        B.box(-11.5, 0, ztop(-11.5, 0) + .3, 1.5, 1.0, .5, 'slate', bevel=0.06 if d else 0)
    B.box(-11, 0, ztop(-11, 0) + .62, .5, .5, .25, 'beacon', 'lights')
    if lod < 2:
        # a sensor tower on the port shoulder (the concept's camera head on a stalk), a comms whip on the starboard
        zt = ztop(-1.0, -3.6)
        B.cyl((-1.0, -3.6, zt), (-1.0, -3.6, zt + .8), .22, .2, 8, 'grey')
        B.box(-1.0, -3.6, zt + 1.05, 1.0, .8, .6, 'cream', bevel=.06 if d else 0)
        B.box(-.45, -3.6, zt + 1.05, .12, .6, .4, 'dark')
        if F:
            B.cyl((-.42, -3.6, zt + 1.05), (-.36, -3.6, zt + 1.05), .17, .17, 8, 'lamp_white', cap0=True)
            B.cyl((-1.0, 3.8, ztop(-1.0, 3.8)), (-1.0, 3.8, ztop(-1.0, 3.8) + 1.3), .04, .03, 5, 'dark')
            B.box(-1.0, 3.8, ztop(-1.0, 3.8) + 1.2, .06, .5, .06, 'dark')
    if F:
        rng = np.random.default_rng(5)
        spots = [(-12.2, 0, 3.0, 2.0), (-8.5, 0, 2.2, 1.8), (-1.0, 0, 2.8, 2.0), (-12, 9, 3.0, 2.4), (-12, -9, 3.0, 2.4), (-8.5, 11, 2.4, 1.6), (-8.5, -11, 2.4, 1.6),
                 (1.5, 3.0, 2.4, 1.4), (1.5, -3.0, 2.4, 1.4), (6.0, 1.6, 1.8, 1.0), (6.0, -1.6, 1.8, 1.0), (-4.5, 7.5, 1.6, 1.4), (-4.5, -7.5, 1.6, 1.4)]
        for (x, y, sx, sy) in spots:
            z = ztop(x, y)
            B.box(x, y, z + .05, sx, sy, .2, 'grey' if rng.random() > .5 else 'slate', bevel=0.05, taper=(.92, .9))
            B.box(x + .2, y, z + .2, sx * .5, sy * .45, .07, 'dark')
            rivets((x - sx * .4, y - sy * .38, z + .16), (x + sx * .4, y - sy * .38, z + .16), 5)
            rivets((x - sx * .4, y + sy * .38, z + .16), (x + sx * .4, y + sy * .38, z + .16), 5)
        # access hatches with handles, flush lamps
        for (x, y) in ((-1.6, 1.3), (-1.6, -1.3), (3.2, 2.2), (3.2, -2.2), (-9.5, 3.4), (-9.5, -3.4)):
            B.box(x, y, ztop(x, y) + .05, 1.1, .8, .1, 'slate', bevel=0.03)
            B.box(x, y, ztop(x, y) + .12, .6, .08, .05, 'dark')
        B.cyl((3.6, 0, ztop(3.6, 0) + .02), (3.6, 0, ztop(3.6, 0) + .16), .34, .3, 6, 'steel')   # the hex hatch of the concept
        # conduits along the spine with clamps
        for sy in (-1.0, 1.0):
            pipe([(-12.6, sy, ztop(-12.6, sy) + .14), (-9.0, sy, ztop(-9.0, sy) + .14), (-6.0, sy, ztop(-6.0, sy) + .14)], .09, 'dark', 6, clamps=True)
        pipe([(-9.6, -3.5, 2.0), (-11.5, -3.5, 2.6), (-13.6, -3.5, 2.5)], .12, 'dark'); pipe([(-9.6, 3.5, 2.0), (-11.5, 3.5, 2.6), (-13.6, 3.5, 2.5)], .12, 'dark')
        # flush vent grilles on the dorsal deck
        for (x, y) in ((-4.0, -1.6), (-4.0, 1.6)):
            B.box(x, y, ztop(x, y) + .04, 1.9, 1.1, .08, 'dark')
            louvers(x - .8, x + .8, y, ztop(x, y) + .1, 6, .9, .05, 'slate')
        # RCS quads: a block with four nozzles, at the nose, the wing tips, the tail
        for (x, y, z, dx) in ((13.0, 1.1, .15, 1), (13.0, -1.1, .15, 1), (-8.0, 19.0, .55, -1), (-8.0, -19.0, .55, -1), (11.0, 2.7, .55, 1), (11.0, -2.7, .55, 1), (-14.1, 11.0, 2.2, -1), (-14.1, -11.0, 2.2, -1)):
            B.box(x, y, z, .9, .6, .6, 'slate', bevel=0.04)
            for jy, jz in ((-.18, -.18), (.18, -.18), (-.18, .18), (.18, .18)):
                B.cyl((x + .45 * dx, y + jy, z + jz), (x + .7 * dx, y + jy, z + jz), .07, .1, 6, 'dark', cap0=False)
    # ───── the flank: a side hatch and the boarding ramp, handrails, vents, the hex panel ─────
    for s in (-1, 1):
        if lod == 2: break
        x = -2.0
        y = hw(x) * s
        zu = prof(x)[1] - .3 * (prof(x)[1] - prof(x)[2])
        # the side hatch frame
        B.box(x, y * .985, -.2, 3.6, .14, 2.0, 'slate', 'ramp' if s < 0 else 'hull', bevel=0.04 if d else 0)
        B.box(x, y * .985 + .08 * s, -.2, 3.1, .08, 1.6, 'dark', 'ramp' if s < 0 else 'hull')
        if F:
            B.box(x + 1.0, y * .985 + .15 * s, -.2, .12, .08, .5, 'orange', 'ramp' if s < 0 else 'hull')
            for k in range(5): B.box(-12.2 + k * .5, hw(-12.2) * s * .985, 1.1, .22, .1, 1.0, 'dark')
            for k in range(7): B.box(3.6 + k * .45, hw(3.6) * s * .985, 0.6, .22, .1, .9, 'slate')
            pipe([(5.5, y * 0.985 * hw(5.5) / hw(-2.0), zu - .4), (7.0, hw(7.0) * s * .985, zu - .4)], .07, 'dark')
    # ───── guns: a pod on each wing, a barrel with a shroud, cooling rings, a feed chute and an ammunition drum ─────
    for s in (-1, 1):
        wz = wing_top(4.0, 9.0 * s)
        B.box(2.9, 9.2 * s, wz + .62, 5.4, 1.6, 1.3, 'slate', 'guns', bevel=0.1 if d else 0, taper=(.9, .8))
        if lod < 2: B.box(2.9, 9.2 * s, wz + 1.3, 3.8, 1.1, .22, 'cream', 'guns')
        if lod < 2: B.box(5.6, 9.2 * s, 0.4, .5, 1.3, 1.1, 'dark', 'guns')
        B.cyl((5.6, 9.0 * s, 0.4), (9.0, 9.0 * s, 0.4), 0.2, 0.2, 8 if lod < 2 else 6, 'dark', 'guns')
        if lod < 2:
            B.cyl((8.45, 9.0 * s, 0.4), (9.0, 9.0 * s, 0.4), 0.3, 0.3, 10, 'engine', 'guns')
            B.cyl((5.6, 9.0 * s, 0.4), (7.8, 9.0 * s, 0.4), 0.33, 0.33, 10, 'engine', 'guns', cap0=False, cap1=False)
            B.cyl((5.6, 9.5 * s, 0.4), (8.9, 9.5 * s, 0.4), 0.1, 0.1, 6, 'dark', 'guns')
        if F:
            for k in range(5): B.cyl((6.0 + k * .38, 9.0 * s, 0.4), (6.1 + k * .38, 9.0 * s, 0.4), .4, .4, 10, 'steel', 'guns')
            B.box(3.4, 9.2 * s, wz + 1.55, 1.6, .9, .55, 'dark', 'guns', bevel=0.05)
            B.cyl((3.2, 9.2 * s - .5, wz + 1.5), (3.2, 9.2 * s + .5, wz + 1.5), .34, .34, 10, 'dark', 'guns')
            pipe([(4.6, 9.2 * s, wz + 1.1), (5.2, 9.0 * s, wz + .6), (5.6, 9.0 * s, 0.7)], .08, 'dark')
            rivets((1.0, 9.2 * s - .7, wz + 1.0), (4.8, 9.2 * s - .7, wz + 1.0), 7, (0, -1 if s > 0 else 1, 0), 'steel')
            for k in range(3): B.cyl((8.0 + k * .3, 9.0 * s, 0.4), (8.1 + k * .3, 9.0 * s, 0.4), .22, .22, 8, 'engine', 'guns')

    # ───── engines: three nacelles with intake lips, ribs, nozzle petals, a glowing core and a thrust disc at the registry's places ─────
    for y in ENGINE_Y:
        n = max(8, segs) if lod < 2 else 5
        ph = math.pi / n
        B.cyl((-9.0, y, 0), (ENGINE_X, y, 0), 2.35, 2.2, n, 'grey', 'engines', cap0=False, cap1=False, phase=ph)
        if lod < 2: B.cyl((ENGINE_X, y, 0), (-14.9, y, 0), 2.2, 2.35, n, 'engine', 'engines', cap0=False, cap1=False, phase=ph)
        if lod < 2:
            # the bell: petals that flare aft, a throat ring, a glowing core inside
            P = 16 if F else 8
            for k in range(P):
                a0, a1 = 2 * math.pi * k / P, 2 * math.pi * (k + 1) / P
                def c(a, x, r): return (x, y + r * math.cos(a), r * math.sin(a))
                B.poly([c(a0, -14.9, 2.35), c(a1, -14.9, 2.35), c(a1, NOZZLE_X, 2.05), c(a0, NOZZLE_X, 2.05)], 'dark' if k % 2 else 'engine', 'engines')
                B.poly([c(a1, -14.9, 2.2), c(a0, -14.9, 2.2), c(a0, NOZZLE_X + .02, 1.8), c(a1, NOZZLE_X + .02, 1.8)], 'steel' if k % 2 else 'slate', 'engines')
                B.poly([c(a0, NOZZLE_X, 2.05), c(a1, NOZZLE_X, 2.05), c(a1, NOZZLE_X + .02, 1.8), c(a0, NOZZLE_X + .02, 1.8)], 'dark', 'engines')
            # the glow disc (a fan facing aft) and a hot inner cone
            disc = [(NOZZLE_X - .02, y + 1.55 * math.cos(ph + 2 * math.pi * i / n), 1.55 * math.sin(ph + 2 * math.pi * i / n)) for i in range(n)]
            B.poly(list(reversed(disc)), 'thrust', 'engines')
            B.cyl((NOZZLE_X + .02, y, 0), (NOZZLE_X + .8, y, 0), 1.45, .5, n, 'engine', 'engines', cap0=False, cap1=True, phase=ph)
            B.cyl((NOZZLE_X + .02, y, 0), (NOZZLE_X + .03, y, 0), 1.5, 1.5, n, 'dark', 'engines', cap0=False, cap1=False, phase=ph)
        else:
            disc = [(NOZZLE_X - .02, y + 1.55 * math.cos(ph + 2 * math.pi * i / n), 1.55 * math.sin(ph + 2 * math.pi * i / n)) for i in range(n)]
            B.poly(list(reversed(disc)), 'thrust', 'engines')
            B.cyl((-14.0, y, 0), (NOZZLE_X + .05, y, 0), 2.35, 1.95, n, 'dark', 'engines', cap0=False, cap1=False, phase=ph)
        if F:
            for a in range(0, 360, 30):   # ribs on the cowl, radiator fins round the flank
                ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
                B.cyl((-14.2, y + 2.3 * ca, 2.3 * sa), (-15.5, y + 2.2 * ca, 2.2 * sa), .09, .09, 4, 'dark', 'engines', cap0=False, cap1=False)
                B.box(-11.4, y + 2.75 * ca, 2.75 * sa, 3.0, .08 + .18 * abs(sa), .08 + .18 * abs(ca), 'engine', 'engines')
            B.cyl((-8.6, y, 0), (-9.2, y, 0), 2.48, 2.48, n, 'slate', 'engines', cap0=False, cap1=False, phase=ph)
            B.cyl((-12.6, y, 0), (-12.9, y, 0), 2.5, 2.5, n, 'steel', 'engines', cap0=False, cap1=False, phase=ph)
            for k in range(8):
                a = 2 * math.pi * k / 8
                B.box(-9.0, y + 2.4 * math.cos(a), 2.4 * math.sin(a), .3, .16, .16, 'dark', 'engines')
    if F:
        for y in (-3.5, 3.5): pipe([(-9.6, y, 1.9), (-11.5, y, 2.2), (-13.5, y, 1.9)], .16, 'dark')

    # ───── belly: hatches and ribs, the rover bay's doors, a ventral turret blister ─────
    if lod < 2:
        for k, x in enumerate((-12.5, -10.5, -8.5, -4.2, -2.2, -0.2, 1.8) if F else (-10.5, -4.2, 1.8)):
            for s in (-1, 1):
                B.box(x, 5.0 * s, zbot(x, 5.0 * s) - .04, 1.6, 2.4, .1, 'grey' if k % 2 else 'slate', bevel=0.03 if d else 0)
        B.box(-2.0, 0, zbot(-2, 0) - .05, 6.0, 3.6, .1, 'dark')
        B.box(-2.0, 0, zbot(-2, 0) - .1, 5.4, 3.0, .06, 'slate')
        if F:
            for k in range(6): B.box(-4.2 + k * 1.0, 0, zbot(-2, 0) - .16, .1, 2.8, .06, 'dark')
            sphere((6.0, 0, zbot(6.0, 0) - .02), .42, 'steel', 'hull', 8, 4)
    # gear bays: a dark rim on the belly where each leg stows
    for (x, y) in GEAR:
        zb = zbot(x, y)
        B.box(x, y, zb + .04, 3.0, 2.4, .12, 'dark')
        if F: B.box(x, y, zb - .02, 2.5, 2.0, .06, 'slate')

    # ───── landing gear: a hip, a splayed upper strut, a knee, a lower leg with a piston, an ankle and a hinged foot ─────
    for (x, y) in GEAR:
        zb = zbot(x, y)
        top = zb + .1
        if lod == 2:
            B.cyl((x, y, top), (x, y, GEAR_FEET + .3), .3, .25, 4, 'slate', 'gear')
            B.box(x, y, GEAR_FEET + .14, 2.4, 2.0, .28, 'dark', 'gear')
            continue
        out = 1 if y > 0 else (-1 if y < 0 else 0)
        sx = -1 if x > 0 else 1    # the leg's splay (the nose leg splays aft, the rear legs forward)
        B.box(x, y, top + .05, 1.6, 1.4, .5, 'dark', 'gear', bevel=.05 if d else 0)
        B.cyl((x, y - .9, top + .3), (x, y + .9, top + .3), .36, .36, 10 if lod < 2 else 5, 'engine', 'gear')
        kx, ky, kz = x + sx * 1.0, y + out * .7, GEAR_FEET + 1.6
        B.cyl((x, y, top + .3), (kx, ky, kz), 0.46, 0.4, 12 if lod < 2 else 4, 'slate', 'gear')
        B.cyl((kx, ky - .62, kz), (kx, ky + .62, kz), .42, .42, 10 if lod < 2 else 5, 'engine', 'gear')
        ax_, ay_, az_ = kx + sx * .45, ky + out * .2, GEAR_FEET + .7
        B.cyl((kx, ky, kz), (ax_, ay_, az_ + .2), 0.36, 0.3, 12 if lod < 2 else 4, 'dark', 'gear')
        B.cyl((kx - sx * .3, ky + out * .15, kz - .1), (ax_ - sx * .1, ay_, az_ + .5), 0.12, 0.12, 6 if lod < 2 else 3, 'steel', 'gear') if lod < 2 else None
        if lod < 2:
            B.cyl((x - sx * .6, y, top + .2), (kx - sx * .1, ky, kz + .3), 0.1, 0.1, 6, 'steel', 'gear')    # the brace piston
            B.cyl((ax_, ay_ - .6, az_), (ax_, ay_ + .6, az_), .32, .32, 10, 'engine', 'gear')            # the ankle
            for t in (0.3, 0.55, 0.8):   # collars on the strut and the leg, and a knee guard
                B.cyl((x + (kx - x) * t, y + (ky - y) * t, top + .3 + (kz - top - .3) * t), (x + (kx - x) * t + .0, y + (ky - y) * t, top + .3 + (kz - top - .3) * t + .16), .56, .56, 10, 'dark', 'gear', cap0=True, cap1=True)
            B.box(kx + sx * .15, ky + out * .1, kz + .05, .9, .7, .6, 'slate', 'gear', bevel=.06 if d else 0, taper=(.8, .8))
        B.box(ax_ + sx * .1, ay_, GEAR_FEET + .16, 3.0, 2.5, .32, 'dark', 'gear', bevel=0.1 if d else 0, taper=(.92, .92))
        if F:
            B.box(ax_ + sx * .3, ay_, GEAR_FEET + .34, 1.2, 1.0, .12, 'slate', 'gear')
            B.box(ax_ - sx * 1.1, ay_, GEAR_FEET + .3, .5, 1.7, .22, 'dark', 'gear', taper=(.7, 1))
            B.box(ax_ + sx * 1.3, ay_, GEAR_FEET + .12, .5, 1.9, .2, 'engine', 'gear', taper=(.6, 1))
            for jy in (-.8, .8):
                for jx in (-1.0, 0.0, 1.0): B.cyl((ax_ + sx * (.1 + jx * .5), ay_ + jy, GEAR_FEET + .32), (ax_ + sx * (.1 + jx * .5), ay_ + jy, GEAR_FEET + .42), .09, .09, 5, 'steel', 'gear', cap0=False)
            for k in range(7): B.box(ax_ + sx * .1 + (k - 3) * .38, ay_, GEAR_FEET + .04, .14, 2.2, .06, 'engine', 'gear')   # the foot's treads
            pipe([(x, y + .3, top + .1), (kx, ky + .3, kz + .1), (ax_, ay_ + .3, az_)], .05, 'dark', 5, part='gear')

    # ───── attach points ─────
    B.add_attach('seat', id='seat', p=SEAT)
    B.add_attach('eye', id='eye', p=SEAT)
    for hid, size, where, m in HARDPOINTS:
        B.add_attach('hardpoints', id=hid, size=size, where=where, p=m, d=[1, 0, 0])
    for i, y in enumerate(ENGINE_Y):
        B.add_attach('thrusters', id=f'thr_{i}', p=[NOZZLE_X, y, 0], d=[-1, 0, 0], r=1.55)
    B.add_attach('lights', id='nav_p', tag='nav', p=[-8.0, -19.5, 0.35], color=[255, 70, 60])
    B.add_attach('lights', id='nav_s', tag='nav', p=[-8.0, 19.5, 0.35], color=[80, 255, 130])
    B.add_attach('lights', id='beacon', tag='beacon', p=[-11, 0, ztop(-11, 0) + .75], color=[255, 90, 60])
    for i, (x, y) in enumerate(GEAR):
        B.add_attach('gear', id=f'gear_{i}', p=[x, y, GEAR_FEET], top=[x, y, GEAR_TOP])
    B.add_attach('utility', id='um_p', p=[-3.2, -4.4, ztop(-3.2, -4.4) + 1.0])
    B.add_attach('utility', id='um_s', p=[-3.2, 4.4, ztop(-3.2, 4.4) + 1.0])
    B.add_attach('dock', id='hatch', p=[0, -20, -1.5], note='the registry hatch (boarding gangway)')
    B.add_attach('ramp', id='ramp', p=[-2.0, -hw(-2.0), -0.2], note='the port flank hatch and its boarding ramp (part: ramp)')

# ───────────────────────── the texture decals ─────────────────────────
GLYPH = {'C': '111100100100111', 'O': '111101101101111', 'U': '101101101101111', 'R': '110101110101101', 'S': '111100111001111', 'E': '111100110100111',
         'M': '101111111101101', 'D': '110101101101110', 'W': '101101111111101', '0': '111101101101111', '1': '010110010010111', '2': '110001010100111',
         '3': '110001010001110', '4': '101101111001001', '5': '111100110001110', '6': '011100111101111', '7': '111001010010010', '8': '111101111101111', '9': '111101111001110', '-': '000000111000000'}

def stamp(out, a, b, a0, b0, text, size, color, mask, flipa=False):
    """Paint text onto the texels whose in-plane coordinates (a, b) fall inside the text's box at (a0, b0) (b up); size: meters a glyph pixel."""
    x = 0
    for ch in text:
        g = GLYPH.get(ch)
        if g:
            for gy in range(5):
                for gx in range(3):
                    if g[gy * 3 + gx] == '1':
                        ua = a0 + (x + gx) * size * (-1 if flipa else 1); vb = b0 + (4 - gy) * size
                        sel = mask & (((a - ua) * (-1 if flipa else 1)) >= 0) & (((a - ua) * (-1 if flipa else 1)) < size) & (b >= vb) & (b < vb + size)
                        out[sel] = color
        x += 4

def decals(lod):
    """Paint rules on top of the plating: grey blocking, the hazard stripes by the engines, the stenciled flank numbers, dark wear along the edges."""
    def livery(out, P, N, matid, filled):
        x, y, z = P[..., 0], P[..., 1], P[..., 2]
        ay = np.abs(y)
        up = N[..., 2] > 0.4
        cream = ((matid == 0) | (matid == 1)) & filled
        # the concept's grey blocking over the cream: the rear deck, a stripe down the spine's flanks, the wing tips
        blocks = (((x < -11.4) & up) | ((ay > 15.0) & up) | ((ay < 1.2) & (x > -12) & (x < -9.0) & up)) & cream
        out[blocks] = out[blocks] * np.array([0.58, 0.62, 0.68], np.float32)
        # hazard strip behind each engine, on the stern face
        face = (N[..., 0] < -0.6) & (x < -13.9)
        stripe = face & (np.mod(y * 1.2 + z * 1.2, 2.0) < 1.0) & (np.abs(z) > 2.0)
        out[stripe & filled] = np.array([40, 42, 48], np.float32)
        # the flank markings: MDW and the registry number, white stencil on the dark band, port and starboard
        for s, side in ((-1, N[..., 1] < -0.7), (1, N[..., 1] > 0.7)):
            m = side & filled & (x > -8) & (x < 3)
            stamp(out, x, z, -6.8 if s > 0 else -2.0, -1.55, 'MDW-04', 0.11, np.array([235, 235, 225], np.float32), m, flipa=(s < 0))
        up_m = up & filled & (ay < 6.0)
        stamp(out, x, y, -11.0, -3.1, 'COURSER', 0.12, np.array([70, 74, 80], np.float32), up_m & (N[..., 2] > 0.9))
        # dark soot and edge wear: a darkening toward the engines and the leading edges (the baked occlusion has the rest)
        wear = (x < -12.5) & filled
        out[wear] = out[wear] * 0.82
    return [livery]
