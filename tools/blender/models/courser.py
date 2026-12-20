"""The Courser (Meridian Drive Works multi-role ship), high detail. Game frame: +X fore, +Y starboard, +Z up, meters.

Concept followed: assets/concepts/ships/small-civilian-aged-multi-purpose-001.webp (the catalog's "player starter ship": white and
gray faceted gunship, long faceted canopy, nose guns, a turret mount on the back, rear engine nacelles, thin orange lines, splayed
landing legs), its colors and panel blocking. The plan and every number the game uses are the Courser's own (src/flight/shiptypes.js:
28 m long, 38 m across the wing, hardpoints, seat, gear feet at z -4, three engines at y -7/0/7, nav lights).
"""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from hdlib import Builder, G
import numpy as np

CONFIG = {
    'id': 'courser', 'name': 'Courser', 'atlas': [512, 256, 128], 'lodPx': [90, 26, 0],   # LOD 0 from this many px of ship length, LOD 1 from this, then LOD 2
    'size': {'length': 28, 'span': 38, 'height': 8.2},
    'bounds': None,
    'paint': {'ao_distance': 6.0, 'ao_samples': 28, 'soot': [(-15.6, -7, 0, 4.5), (-15.6, 0, 0, 4.5), (-15.6, 7, 0, 4.5)]},
}

# the registry's numbers (src/flight/shiptypes.js, courser), the model's attach points are these
SEAT = [9.4, 0, 1.25]
HARDPOINTS = [('hp_m_p', 'medium', 'port wing', [9, -9, 0.4]), ('hp_m_s', 'medium', 'starboard wing', [9, 9, 0.4]),
              ('hp_s_p', 'small', 'port nose', [13, -3.2, -1.1]), ('hp_s_s', 'small', 'starboard nose', [13, 3.2, -1.1])]
ENGINE_Y, ENGINE_X, NOZZLE_X = [-7, 0, 7], -14.0, -15.65
GEAR = [(8, 0), (-8, -6), (-8, 6)]
GEAR_TOP, GEAR_FEET = -2.3, -4.0

# hull sections: x, half-width, top, bottom, dz (the wing's mid-line), shoulder share
# (the tops are the classic's less the ridge, so the ridge peaks where the classic hull did: the collision box's top, z 4.2)
SECT = [(-14, 19, 2.45, -2.4, 0, .42), (-6, 16.5, 3.85, -3, 0, .45), (3, 10.5, 4.05, -2.6, 0, .5), (9.5, 5.2, 2.9, -1.8, 0, .55), (14, 1.4, .9, -.6, -.1, .55)]

def prof(x):
    for a, b in zip(SECT, SECT[1:]):
        if a[0] <= x <= b[0]:
            t = (x - a[0]) / (b[0] - a[0])
            return [a[i] + (b[i] - a[i]) * t for i in range(1, 6)]
    return list(SECT[0][1:]) if x < SECT[0][0] else list(SECT[-1][1:])

RIDGE = 0.15
def ztop(x, y):
    w, top, bot, dz, sh = prof(x)
    y = abs(y); e = 0.2
    if y <= w * sh: return top + RIDGE * (1 - y / (w * sh))
    return top + ((dz + e) - top) * min(1, (y - w * sh) / (w * (1 - sh)))
def zbot(x, y):
    w, top, bot, dz, sh = prof(x)
    y = abs(y); e = 0.2
    if y <= 0.6 * w: return bot - 0.03 * (1 - y / (0.6 * w))
    return bot + ((dz - e) - bot) * min(1, (y - 0.6 * w) / (0.4 * w))
def wing(x): return prof(x)[0]

def ring_at(x, k=1.0):
    w, top, bot, dz, sh = prof(x)
    e = 0.2
    return [(x, 0, top + RIDGE), (x, w * sh, top), (x, w, dz + e), (x, w, dz - e), (x, .6 * w, bot), (x, 0, bot - .03),
            (x, -.6 * w, bot), (x, -w, dz - e), (x, -w, dz + e), (x, -w * sh, top)]

def build(B, lod):
    d = [1.0, 0.5, 0.0][lod]
    segs = [16, 8, 6][lod]
    cream, grey, dark, orange = (222, 221, 212), (118, 124, 132), (52, 56, 62), (226, 138, 44)
    B.mat('cream', cream, .55, 0, style='hull', cell=(4.4, 3.1), seed=3, vary=.10, grime=.26, line=.085)
    B.mat('cream2', (210, 208, 198), .55, 0, style='hull', cell=(3.2, 2.2), seed=7, vary=.12, grime=.30, line=.085)
    B.mat('grey', grey, .5, .15, style='hull', cell=(2.6, 1.9), seed=11, vary=.14, grime=.28, line=.09)
    B.mat('slate', (88, 94, 104), .5, .2, style='hull', cell=(1.4, 1.1), seed=13, vary=.14, grime=.3)
    B.mat('dark', dark, .45, .4, style='hull', cell=(0.9, 0.7), seed=17, vary=.2, grime=.4, line=.07)
    B.mat('orange', orange, .5, 0, style='hull', cell=(2.0, 1.0), seed=19, vary=.1, grime=.2)
    B.mat('engine', (70, 70, 76), .35, .6, style='hull', cell=(1.1, .8), seed=23, vary=.18, grime=.5, line=.06)
    B.mat('glass', (60, 100, 120), .1, 0, kind='glass', tex=False)
    B.mat('nav_red', (255, 70, 60), .3, 0, kind='lamp', tag='nav', tex=False)
    B.mat('nav_green', (80, 255, 130), .3, 0, kind='lamp', tag='nav', tex=False)
    B.mat('thrust', (140, 190, 255), .2, 0, kind='lamp', tag='thrust', tex=False)
    B.mat('beacon', (255, 90, 60), .3, 0, kind='lamp', tag='beacon', tex=False)
    B.mat('lamp_white', (245, 240, 220), .3, 0, kind='lamp', tex=False)
    B.part('gear', gear=True)
    B.part('engines'); B.part('guns'); B.part('canopy'); B.part('lights')

    # ───── the hull: sections, faceted, panel blocking cream / grey ─────
    xs = [-14, -10, -6, -1.5, 3, 6.2, 9.5, 12, 14] if lod < 2 else [-14, -6, 3, 9.5, 14]
    rings = [ring_at(x) for x in xs]
    block = lambda k, i: ('grey' if (xs[k] > 6.2 and i in (0, 1, 9)) or xs[k] >= 12 else
                          'orange' if i in (2, 8) and -10 <= xs[k] <= -1.5 else
                          'slate' if i in (2, 3, 7, 8) else
                          ('cream' if i in (0, 1, 9) and k % 2 == 0 else 'cream2' if i in (0, 1, 9) else 'grey' if i in (3, 4, 6, 7) else 'slate'))
    faces = B.loft(rings, 'cream', mat_of=block, cap_first=True, cap_last=True)
    if d >= 1:
        top = [f for k, row in enumerate(zip(*[iter(faces)] * 10)) for i, f in enumerate(row) if i in (0, 1, 9) and f]
        bot = [f for k, row in enumerate(zip(*[iter(faces)] * 10)) for i, f in enumerate(row) if i in (4, 5) and f]
        B.inset(top, 0.16, -0.05)
        B.inset(bot, 0.14, -0.05)

    # ───── the canopy: a long faceted bubble over the seat, three panes across the screen ─────
    def canopy_ring(x, wd, hh):
        z0 = ztop(x, 0) - 0.15
        pts = [(-1.0, 0), (-.78, .55), (-.32, 1.0), (.32, 1.0), (.78, .55), (1.0, 0)]
        return [(x, wd * a, z0 + hh * b) for a, b in pts]
    cx = [(4.6, 2.5, .85), (6.8, 2.5, .98), (9.0, 2.2, .92), (11.0, 1.6, .66), (12.2, 1.05, .3)]
    cr = [canopy_ring(*c) for c in cx]
    # winding: a strip from the stern ring forward, as the hull's
    cf = B.loft(cr, 'glass', part='canopy', closed=False, cap_first=False, cap_last=False)
    # the coaming under it and the frame: mullions along every ring edge and every longitudinal line
    B.cyl((4.4, -2.5, ztop(4.4, 0) - .1), (4.4, 2.5, ztop(4.4, 0) - .1), 0.16, 0.16, 6, 'slate', 'canopy')
    for r in (cr if lod < 2 else []):
        for a, b in zip(r, r[1:]):
            B.cyl(a, b, 0.07, 0.07, 5 if lod else 4, 'slate', 'canopy', cap0=False, cap1=False)
    for j in (range(6) if lod < 2 else []):
        for a, b in zip(cr, cr[1:]):
            B.cyl(a[j], b[j], 0.075 if j not in (2, 3) else 0.1, 0.075 if j not in (2, 3) else 0.1, 5, 'slate', 'canopy', cap0=False, cap1=False)
    if lod < 2: B.cyl(cr[-1][0], cr[-1][-1], 0.09, 0.09, 5, 'slate', 'canopy', cap0=False, cap1=False)
    # the pilot's headrest silhouette and a console glow seen through the glass
    B.box(9.4, 0, ztop(9.4, 0) - .1, 1.8, 1.7, .25, 'dark', 'canopy')
    if d >= 1:
        B.box(10.3, 0, ztop(10.3, 0) + .12, 0.9, 1.6, .22, 'lamp_white', 'canopy')

    # ───── dorsal: utility turret mounts (the two utility slots), intakes, sensor dome, antenna, vent grilles ─────
    for s in ((-1, 1) if lod < 2 else ()):
        x, y = -3.2, 4.4 * s
        z = ztop(x, y)
        B.cyl((x, y, z - .1), (x, y, z + .3), 1.15, 1.0, max(8, segs), 'slate', 'guns')
        B.cyl((x, y, z + .3), (x, y, z + .5), 0.9, 0.7, max(8, segs), 'grey', 'guns')
        B.box(x + .5, y, z + .7, 1.7, 0.95, .45, 'cream', 'guns', bevel=0.08 if d else 0, taper=(.8, .8))
        B.cyl((x + 1.3, y - .22, z + .72), (x + 2.6, y - .22, z + .72), .1, .1, 6, 'dark', 'guns')
        B.cyl((x + 1.3, y + .22, z + .72), (x + 2.6, y + .22, z + .72), .1, .1, 6, 'dark', 'guns')
    for s in ((-1, 1) if lod < 2 else ()):   # intake scoops with grilles at the engine roots
        x0, x1, y = -9.8, -5.2, 7.2 * s
        z = ztop(x0, y)
        B.box((x0 + x1) / 2, y, z + .45, x1 - x0, 3.0, .95, 'grey', bevel=0.12 if d else 0, taper=(.78, .8))
        if d >= 1:
            for k in range(7 if lod == 0 else 3):
                xx = x0 + .5 + k * (x1 - x0 - 1.0) / (6 if lod == 0 else 2)
                B.box(xx, y, z + .95, .22, 2.2, .16, 'dark')
    if lod < 2:
        B.cyl((-4.5, 0, ztop(-4.5, 0)), (-4.5, 0, ztop(-4.5, 0) + .2), 1.0, 0.9, max(8, segs), 'slate')
        B.cyl((-4.5, 0, ztop(-4.5, 0) + .2), (-4.5, 0, ztop(-4.5, 0) + .75), .78, .15, max(8, segs), 'cream')
        B.cyl((-9.0, 0, ztop(-9, 0)), (-9.0, 0, ztop(-9, 0) + 1.0), .05, .03, 5, 'dark')
        B.box(-11, 0, ztop(-11, 0) + .3, 1.3, .9, .5, 'slate', bevel=0.06 if d else 0)
    B.box(-11, 0, ztop(-11, 0) + .62, .5, .5, .25, 'beacon', 'lights')
    # raised armor plates along the spine and the shoulders, deterministic
    if d >= 1:
        rng = np.random.default_rng(5)
        spots = [(-12.2, 0, 3.0, 2.0), (-7.5, 0, 2.6, 2.0), (0.5, 0, 3.4, 2.2), (-12, 9, 3.0, 2.4), (-12, -9, 3.0, 2.4), (-6, 11.5, 2.4, 1.6), (-6, -11.5, 2.4, 1.6),
                 (1.0, 6.4, 2.6, 1.8), (1.0, -6.4, 2.6, 1.8), (6.0, 3.6, 1.8, 1.2), (6.0, -3.6, 1.8, 1.2), (-2.0, 8.5, 2.4, 1.6), (-2.0, -8.5, 2.4, 1.6)]
        for (x, y, sx, sy) in spots:
            z = ztop(x, y)
            B.box(x, y, z + .05, sx, sy, .22, 'grey' if rng.random() > .5 else 'slate', bevel=0.05, taper=(.92, .9))
            B.box(x + .2, y, z + .22, sx * .5, sy * .45, .08, 'dark')
        # flush hatch rings and small RCS blocks at the nose and wing tips
        for s in (-1, 1):
            B.box(11.2, 0.9 * s, ztop(11.2, 0.9 * s) + .1, 1.0, .6, .16, 'dark')
            wx = -9.5
            B.box(wx, 17.0 * s, 0.9, 1.8, 0.9, .7, 'slate', bevel=0.06)
            B.box(wx + .95, 17.0 * s, 0.9, .1, .6, .4, 'dark')
            # side louvers on the wing-root flanks
        for s in (-1, 1):
            for k in range(6):
                x = -1.0 + k * .62
                zz = 1.0
                B.box(x, wing(x) * s * 0.93, zz, .26, .1, .9, 'dark')

    # ───── guns: the medium pair on a short stub wing each, the small pair under the chin ─────
    for s in (-1, 1):
        # the stub wing: a plate from the wing's root out to the pod
        ring = [(1.5, 7.9 * s), (8.7, 8.6 * s), (8.7, 9.9 * s), (3.0, 10.8 * s)]
        if s < 0: ring = list(reversed(ring))
        B.prism(ring, -0.15, 0.55, 'grey', 'guns')
        # the pod: a housing, the barrel and its muzzle ring ending at the hardpoint
        B.box(5.2, 9.2 * s, 0.4, 5.0, 1.5, 1.35, 'slate', 'guns', bevel=0.1 if d else 0, taper=(.9, .8))
        B.box(5.2, 9.2 * s, 1.05, 3.4, 1.0, .25, 'cream', 'guns')
        B.cyl((7.6, 9.0 * s, 0.4), (9.0, 9.0 * s, 0.4), 0.2, 0.2, 8 if lod < 2 else 6, 'dark', 'guns')
        if d >= 1:
            B.cyl((8.45, 9.0 * s, 0.4), (9.0, 9.0 * s, 0.4), 0.3, 0.3, 10, 'engine', 'guns')
            B.cyl((7.6, 9.45 * s, 0.4), (8.9, 9.45 * s, 0.4), 0.1, 0.1, 6, 'dark', 'guns')
        B.box(7.5, 9.2 * s, 0.4, .5, 1.3, 1.1, 'dark', 'guns')
        # the small gun, hung under the chin
        B.box(9.8, 3.2 * s, -1.0, 3.4, 1.2, 1.1, 'slate', 'guns', bevel=0.08 if d else 0, taper=(.9, .85))
        B.box(9.2, 2.6 * s, -.55, 2.0, .6, .3, 'cream', 'guns')
        B.cyl((11.4, 3.2 * s, -1.1), (13.0, 3.2 * s, -1.1), 0.15, 0.15, 8 if lod < 2 else 5, 'dark', 'guns')
        if d >= 1:
            B.cyl((12.5, 3.2 * s, -1.1), (13.0, 3.2 * s, -1.1), 0.24, 0.24, 8, 'engine', 'guns')

    # ───── engines: three nacelles, bells and glowing throats at the registry's places ─────
    for y in ENGINE_Y:
        n = max(8, segs) if lod < 2 else 6
        B.cyl((-9.0, y, 0), (ENGINE_X, y, 0), 2.35, 2.2, n, 'grey', 'engines', cap0=False, cap1=False, phase=math.pi / n)
        B.cyl((ENGINE_X, y, 0), (-14.9, y, 0), 2.2, 2.35, n, 'engine', 'engines', cap0=False, cap1=False, phase=math.pi / n)
        B.cyl((-14.9, y, 0), (NOZZLE_X + .05, y, 0), 2.35, 1.95, n, 'dark', 'engines', cap0=False, cap1=False, phase=math.pi / n)
        # the rim facing aft and the throat: a ring, then the glow disc
        B.cyl((NOZZLE_X, y, 0), (NOZZLE_X + .05, y, 0), 1.95, 1.55, n, 'dark', 'engines', cap0=False, cap1=False, phase=math.pi / n)
        # the glow disc: a fan facing aft (-x), the thrust lamp
        disc = [(NOZZLE_X - .02, y + 1.55 * math.cos(math.pi / n + 2 * math.pi * i / n), 1.55 * math.sin(math.pi / n + 2 * math.pi * i / n)) for i in range(n)]
        B.poly(list(reversed(disc)), 'thrust', 'engines')   # (facing aft: -x)
        if d >= 1:
            for a in range(0, 360, 45):   # ribs on the bell
                ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
                B.cyl((-14.2, y + 2.3 * ca, 2.3 * sa), (-15.5, y + 2.2 * ca, 2.2 * sa), .09, .09, 4, 'dark', 'engines', cap0=False, cap1=False)
            B.cyl((-8.6, y, 0), (-9.2, y, 0), 2.48, 2.48, n, 'slate', 'engines', cap0=False, cap1=False, phase=math.pi / n)

    # ───── landing gear: the bay, the strut and its piston, a brace, a splayed foot ─────
    for (x, y) in GEAR:
        zb = zbot(x, y)
        B.box(x, y, zb + .04, 3.0, 2.4, .12, 'dark', bevel=0.0)   # the bay's rim, part of the hull
        B.part('gear', gear=True)
        top = zb + .1
        B.cyl((x, y, top), (x, y, GEAR_FEET + 1.2), 0.3, 0.26, 10 if lod < 2 else 4, 'slate', 'gear')
        B.cyl((x, y, GEAR_FEET + 1.4), (x, y, GEAR_FEET + .3), 0.17, 0.17, 8 if lod < 2 else 5, 'engine', 'gear')
        sgn = -1 if x > 0 else 1
        B.cyl((x + sgn * 1.15, y, top + .15), (x + .05 * sgn, y, GEAR_FEET + 1.5), 0.11, 0.11, 6, 'dark', 'gear') if d >= 1 else None
        B.box(x, y, GEAR_FEET + .12, 2.5, 2.1, .24, 'dark', 'gear', bevel=0.08 if d else 0, taper=(.92, .92))
        if d >= 1:
            B.box(x + .2, y, GEAR_FEET + .3, 1.2, 1.0, .12, 'slate', 'gear')
            B.cyl((x, y - .95, GEAR_FEET + .5), (x, y + .95, GEAR_FEET + .5), .18, .18, 6, 'engine', 'gear')

    # ───── lights: the nav lamps on the wing tips (red to port, green to starboard), at the registry's TAG places ─────
    for s, m in ((-1, 'nav_red'), (1, 'nav_green')):
        x = -8.0
        y = wing(x) * s
        B.box(x, y + .12 * s, 0.35, 1.5, 0.28, .55, 'slate', 'lights')
        B.box(x, y + .32 * s, 0.35, 1.15, 0.12, .4, m, 'lights')
    for s in (-1, 1):
        B.box(12.6, 0.55 * s, -0.55, .5, .5, .22, 'lamp_white', 'lights')   # landing lamps, under the nose

    # ───── the full level only: what you see from a few meters ─────
    if lod == 0:
        zc = ztop(9.2, 0) - 0.15
        for s in (-1, 1):   # two seats, a console and its lit strips, under the glass (the pilot's and a second pair of hands')
            B.box(9.0, 0.78 * s, zc + .32, .9, .62, .3, 'slate', 'canopy', bevel=0.05)
            B.box(8.65, 0.78 * s, zc + .78, .16, .56, .75, 'slate', 'canopy', bevel=0.04)
            B.box(8.62, 0.78 * s, zc + 1.25, .22, .34, .22, 'dark', 'canopy')
        B.box(10.4, 0, zc + .3, 1.0, 2.0, .5, 'dark', 'canopy', taper=(.7, 1))
        for k in range(3):
            B.box(10.22 + .03 * k, (k - 1) * .55, zc + .6, .5, .4, .02, 'lamp_white', 'canopy')
        # radiator fins round each engine's flank, intake lips, a pump manifold
        for y in ENGINE_Y:
            for a in range(0, 360, 30):
                ca, sa = math.cos(math.radians(a)), math.sin(math.radians(a))
                B.box(-11.4, y + 2.75 * ca, 2.75 * sa, 3.0, .08 + .18 * abs(sa), .08 + .18 * abs(ca), 'engine', 'engines')
        for y in (-3.5, 3.5):
            B.cyl((-9.6, y, 1.9), (-13.5, y, 1.9), .16, .16, 6, 'dark', 'engines', cap0=False, cap1=False)
        # conduits along the spine with their clamps
        for sy in (-1.0, 1.0):
            B.cyl((-12.6, sy, ztop(-12.6, sy) + .14), (-6.0, sy, ztop(-6.0, sy) + .14), .09, .09, 6, 'dark', cap0=False, cap1=False)
            for k in range(7):
                xx = -12.2 + k * .95
                B.box(xx, sy, ztop(xx, sy) + .12, .22, .34, .16, 'slate')
        # belly: hatches and ribs, the rover bay's doors
        for k, x in enumerate((-12.5, -10.5, -8.5, -4.2, -2.2, -0.2, 1.8)):
            for s in (-1, 1):
                B.box(x, 5.0 * s, zbot(x, 5.0 * s) - .04, 1.6, 2.4, .1, 'grey' if k % 2 else 'slate', bevel=0.03)
        B.box(-2.0, 0, zbot(-2, 0) - .05, 6.0, 3.6, .1, 'dark')
        B.box(-2.0, 0, zbot(-2, 0) - .1, 5.4, 3.0, .06, 'slate')
        # flank vents and handrails, the side hatch's frame
        for s in (-1, 1):
            for k in range(5):
                B.box(-12.2 + k * .5, wing(-12.2) * s * .95, 1.4, .22, .08, 1.0, 'dark')
            y = wing(2.0) * s
            B.box(2.0, y * .96, .4, 2.6, .1, 1.7, 'slate', bevel=0.04)
            B.box(2.0, y * .96 + .06 * s, .4, 2.2, .05, 1.3, 'dark')
        # sensor mast and a dish on the port wing, a second beacon pair at the tail
        B.cyl((-6.5, -9.5, ztop(-6.5, -9.5)), (-6.5, -9.5, ztop(-6.5, -9.5) + .8), .12, .08, 6, 'dark')
        B.cyl((-6.5, -9.5, ztop(-6.5, -9.5) + .8), (-6.5, -9.5, ztop(-6.5, -9.5) + 1.1), .1, .55, 12, 'cream')
        B.cyl((-6.5, -9.5, ztop(-6.5, -9.5) + 1.1), (-6.5, -9.5, ztop(-6.5, -9.5) + 1.18), .55, .5, 12, 'slate')
        # RCS clusters: a block with four nozzles, at the nose, the wing tips and the tail
        for (x, y, z, dx) in ((13.4, 0.0, .1, 1), (-9.5, 18.0, .5, -1), (-9.5, -18.0, .5, -1), (11.0, 2.6, .3, 1), (11.0, -2.6, .3, 1), (-14.1, 12.5, 1.9, -1), (-14.1, -12.5, 1.9, -1)):
            B.box(x, y, z, .9, .6, .6, 'slate', bevel=0.04)
            for jy, jz in ((-.18, -.18), (.18, -.18), (-.18, .18), (.18, .18)):
                B.cyl((x + .45 * dx, y + jy, z + jz), (x + .7 * dx, y + jy, z + jz), .07, .1, 6, 'dark', cap0=False)
        # gun details: a cooling ring set and an ammunition drum on each
        for s in (-1, 1):
            for k in range(4):
                B.cyl((7.7 + k * .3, 9.0 * s, 0.4), (7.8 + k * .3, 9.0 * s, 0.4), .28, .28, 8, 'engine', 'guns', cap0=True, cap1=True)
            B.box(4.2, 9.2 * s, 1.5, 1.6, .9, .55, 'dark', 'guns', bevel=0.05)
            B.cyl((4.0, 9.2 * s - .5, 1.4), (4.0, 9.2 * s + .5, 1.4), .32, .32, 8, 'dark', 'guns')
            for k in range(3):
                B.cyl((11.9 + k * .3, 3.2 * s, -1.1), (12.0 + k * .3, 3.2 * s, -1.1), .22, .22, 8, 'engine', 'guns')
        # raised hatches with a handle, panels with a lamp
        for (x, y) in ((-1.6, 1.3), (-1.6, -1.3), (3.2, 2.4), (3.2, -2.4), (-8.5, 3.2), (-8.5, -3.2)):
            B.box(x, y, ztop(x, y) + .05, 1.1, .8, .12, 'slate', bevel=0.03)
            B.box(x, y, ztop(x, y) + .13, .7, .08, .05, 'dark')

    # ───── attach points ─────
    B.add_attach('seat', id='seat', p=SEAT)
    B.add_attach('eye', id='eye', p=SEAT)
    for hid, size, where, m in HARDPOINTS:
        B.add_attach('hardpoints', id=hid, size=size, where=where, p=m, d=[1, 0, 0])
    for i, y in enumerate(ENGINE_Y):
        B.add_attach('thrusters', id=f'thr_{i}', p=[NOZZLE_X, y, 0], d=[-1, 0, 0], r=1.55)
    B.add_attach('lights', id='nav_p', tag='nav', p=[-8.0, -wing(-8.0) - .32, 0.35], color=[255, 70, 60])
    B.add_attach('lights', id='nav_s', tag='nav', p=[-8.0, wing(-8.0) + .32, 0.35], color=[80, 255, 130])
    B.add_attach('lights', id='beacon', tag='beacon', p=[-11, 0, ztop(-11, 0) + .75], color=[255, 90, 60])
    for i, (x, y) in enumerate(GEAR):
        B.add_attach('gear', id=f'gear_{i}', p=[x, y, GEAR_FEET], top=[x, y, GEAR_TOP])
    B.add_attach('utility', id='um_p', p=[-3.2, -4.4, ztop(-3.2, -4.4) + 1.0])
    B.add_attach('utility', id='um_s', p=[-3.2, 4.4, ztop(-3.2, 4.4) + 1.0])
    B.add_attach('dock', id='hatch', p=[0, -20, -1.5], note='the registry hatch (boarding gangway)')

def decals(lod):
    """Paint rules on top of the plating: thin orange lines, the numbered flank, the hazard strip by the engines."""
    def orange_lines(out, P, N, matid, filled):
        x, y, z = P[..., 0], P[..., 1], P[..., 2]
        ay = np.abs(y)
        up = N[..., 2] > 0.4
        hull = (matid <= 1) | (matid == 2)
        o = np.array([226, 138, 44], np.float32)
        lines = np.zeros(x.shape, bool)
        lines |= up & (np.abs(ay - 2.1) < 0.09) & (x > -12.5) & (x < 4.0)                       # beside the spine
        lines |= up & (np.abs(ay - (11.8 + 0.0 * x)) < 0.09) & (x > -13) & (x < -3)               # across the wing
        lines |= up & (np.abs(x + 5.0) < 0.09) & (ay > 2.1) & (ay < 12.5)                         # a cross seam
        lines |= up & (np.abs(x - 6.6) < 0.08) & (ay < 4.0)                                       # in front of the canopy
        lines |= (np.abs(N[..., 1]) > 0.7) & (np.abs(z - 0.6) < 0.07) & (x > -6) & (x < 9)       # a belt line on the flanks
        # a dashed stripe at the wing tips
        lines |= up & (ay > 15.0) & (ay < 15.25) & (np.mod(x, 1.2) < 0.7) & (x > -13) & (x < -5)
        out[lines & hull & filled] = o
        # the concept's grey blocking over the cream: wing tips, the rear deck, a stripe down the spine (the plating and the shade stay)
        wx = np.interp(x, [-14, -6, 3, 9.5, 14], [19, 16.5, 10.5, 5.2, 1.4])
        cream = (matid <= 1) & filled & up
        blocks = ((ay > wx * 0.80) | (x < -10.8) | ((ay < 1.5) & (x > -12) & (x < 3.2))) & cream
        out[blocks] = out[blocks] * np.array([0.56, 0.60, 0.66], np.float32)
        # the hazard strip behind each engine and a dark engine collar on the hull face
        face = (N[..., 0] < -0.6) & (x < -13.9)
        stripe = face & (np.mod(y * 1.4 + z * 1.4, 2.0) < 1.0) & (np.abs(z) > 2.0)
        out[stripe & filled & hull] = np.array([40, 42, 48], np.float32)
    return [orange_lines]
