"""Nyxar's own animals, from the owner's concept sheets (assets/concepts/nyxar/), adapted, not copied. Four of the fifteen:

  nyxar-tarstrider      Tar Strider: a tall long-necked grazer, about 8 m to the head, column legs, a sagging belly, dorsal knobs
  nyxar-tarback         Tarback Beetle: a shore grazer 2.5 m long under a domed, split shell; six legs, antennae
  nyxar-misthound       Mist Hound: a lean pack stalker, 1.2 m at the shoulder, a bulging throat organ, long whiskers
  nyxar-skimmer         Methane Skimmer: a glider 7 m across, leathery membrane wings on finger struts, a long head and crest

Built with faunalib.py and wildfauna.py's legs: the same rigid parts, bone names and masks texture as the wild families, so
src/fauna/wild-rig.js moves them and src/fauna/wild-model.js colors them (their colors: src/fauna/nyxar.js).

Run with a python that has bpy:  bpyenv/bin/python tools/blender/nyxar_fauna.py [id ...]
then `node tools/fauna-import.mjs <id>`. Deterministic.
"""
import math, os, random, sys
import bpy  # noqa: F401  (mathutils comes with it)
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from faunalib import Atlas, Mesh, Loft, tube, spike, blade, panel, eye, write_creature, lerp  # noqa: E402
from wildfauna import leg, make_regions, plates, MATERIALS  # noqa: E402

V = Vector
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets', 'fauna')


def leg_parts(legs):
    out = []
    for nm, H, K, A, _T in legs:
        out += [(nm + '_up', 'body', H), (nm + '_low', nm + '_up', K), (nm + '_foot', nm + '_low', A)]
    return out


def mirrored(rows):
    """[(name stem, hip, knee, ankle, toe)] given for the left (y > 0 is the right): both sides."""
    out = []
    for stem, *pts in rows:
        for side, s in (('l', -1), ('r', 1)):
            out.append((stem + side, *[(p[0], p[1] * s, p[2]) for p in pts]))
    return out


# ═════════════════════════════════ Tar Strider ═════════════════════════════════
TS_LEGS = mirrored([('f', (1.35, 0.75, 4.05), (1.20, 0.95, 2.30), (1.42, 1.00, 0.75), (1.55, 1.00, 0.12)),
                    ('h', (-1.75, 0.75, 3.95), (-1.35, 0.95, 2.40), (-2.05, 1.00, 0.90), (-1.90, 1.00, 0.12))])


def tarstrider(lod):
    atlas = Atlas(512, [('body', 256, 192), ('neck', 192, 96), ('head', 96, 64), ('leg_up', 96, 96), ('leg_low', 96, 64), ('foot', 64, 64), ('hoof', 64, 32),
                        ('tuft', 128, 32), ('plate', 64, 64), ('claw', 32, 32), ('tail', 96, 48), ('muzzle', 64, 32)])
    m = Mesh(atlas)
    nl, na = [(30, 36), (8, 12), (4, 7)][lod]
    BODY = Loft([(-2.55, 0, 4.00, 0.30, 0.35), (-2.10, 0, 4.20, 0.95, 1.00), (-1.20, 0, 4.25, 1.20, 1.30), (0.00, 0, 4.20, 1.25, 1.45), (1.05, 0, 4.45, 1.15, 1.35),
                 (1.85, 0, 4.55, 0.80, 0.95), (2.25, 0, 4.50, 0.40, 0.50)], wobble=0.035, seed=21, flat=0.05)
    NECK = Loft([(1.60, 0, 4.90, 0.62, 0.75), (2.45, 0, 5.55, 0.40, 0.46), (3.00, 0, 6.55, 0.30, 0.34), (3.45, 0, 7.35, 0.25, 0.28), (3.95, 0, 7.65, 0.23, 0.25)], wobble=0.02, seed=8)
    HEAD = Loft([(3.80, 0, 7.68, 0.24, 0.27), (4.25, 0, 7.66, 0.30, 0.30), (4.70, 0, 7.46, 0.24, 0.22), (5.05, 0, 7.24, 0.17, 0.14), (5.20, 0, 7.12, 0.08, 0.07)], seed=5)
    TAIL = Loft([(-2.40, 0, 4.15, 0.42, 0.45), (-3.30, 0, 3.65, 0.28, 0.30), (-4.30, 0, 2.70, 0.17, 0.18), (-5.10, 0, 1.90, 0.09, 0.09), (-5.65, 0, 1.55, 0.02, 0.02)], seed=4)
    BODY.build(m, 'body', 'coat', 'body', nl, na)
    NECK.build(m, 'neck', 'coat', 'neck', max(4, nl * 2 // 3), max(6, na // 2), cap0=False, cap1=False)
    HEAD.build(m, 'head', 'coat', 'head', max(3, nl // 3), max(5, na // 2), cap0=lod < 2)
    TAIL.build(m, 'tail', 'coat', 'tail', max(3, nl // 3), max(4, na // 3), cap0=False)
    for s in (-1, 1):  # (small eyes high on the head, nostrils' dark rims)
        if lod < 2:
            c = HEAD.point(0.35, s * 1.15)
            eye(m, 'head', c, (c - HEAD.frame(0.35)[0]).normalized(), 0.075, 8 if lod == 0 else 4)
    for nm, H, K, A, T in TS_LEGS:
        front = nm[0] == 'f'
        leg(m, nm, H, K, A, T, (0.68 if front else 0.80, 0.42, 0.32, 0.35), [(10, 16), (4, 7), (2, 5)][lod], hoof=0.16)
    # dorsal knobs down the back and neck, tar drips (hanging blades) under the belly and throat
    if lod < 2:
        plates(m, 'body', BODY, [0.16, 0.26, 0.36, 0.46, 0.56, 0.66, 0.76, 0.86][:: (1 if lod == 0 else 2)], lambda s: 0.22 + 0.2 * math.sin(s * math.pi), 0.42, 2 if lod == 0 else 1, thick=0.05)
        plates(m, 'neck', NECK, [0.12, 0.26, 0.40, 0.54, 0.68, 0.82][:: (1 if lod == 0 else 3)], lambda s: 0.20 - 0.10 * s, 0.26, 1, thick=0.05)
    rng = random.Random(311)
    for k in range([44, 8, 0][lod]):
        on_neck = k % 3 == 0
        L = NECK if on_neck else BODY
        u, a = rng.uniform(0.08, 0.75) if on_neck else rng.uniform(0.18, 0.82), math.pi + rng.uniform(-0.8, 0.8)
        p = L.point(u, a)
        blade(m, 'neck' if on_neck else 'body', 'skin', 'tuft', p, V((-0.06, 0, -1)).normalized(), V((1, 0, 0)), rng.uniform(0.18, 0.55), rng.uniform(0.07, 0.14), 1, k % 8, 8, V((0, math.copysign(1, p.y or 1), 0)))
    return m


TS_PARTS = [('body', None, (0.0, 0.0, 4.2)), ('neck', 'body', (1.75, 0.0, 4.95)), ('head', 'neck', (3.85, 0.0, 7.65)), ('tail', 'body', (-2.35, 0.0, 4.15))] + leg_parts(TS_LEGS)


# ═════════════════════════════════ Tarback Beetle ═════════════════════════════════
TB_LEGS = mirrored([('f', (0.55, 0.42, 0.62), (0.90, 0.85, 0.72), (1.10, 0.98, 0.22), (1.28, 1.05, 0.03)),
                    ('m', (0.05, 0.50, 0.62), (0.05, 1.02, 0.74), (0.02, 1.16, 0.22), (0.02, 1.26, 0.03)),
                    ('h', (-0.45, 0.45, 0.62), (-0.82, 0.90, 0.72), (-1.04, 1.02, 0.22), (-1.26, 1.10, 0.03))])


def tarback(lod):
    atlas = Atlas(512, [('body', 160, 128), ('abdomen', 256, 192), ('head', 128, 96), ('leg_up', 96, 64), ('leg_low', 96, 64), ('foot', 64, 48), ('claw', 32, 32),
                        ('horn', 128, 24), ('plate', 64, 64), ('antler', 96, 16), ('muzzle', 32, 32)])
    m = Mesh(atlas)
    nl, na = [(26, 32), (7, 12), (3, 7)][lod]
    THX = Loft([(0.20, 0, 0.72, 0.42, 0.30), (0.50, 0, 0.80, 0.55, 0.42), (0.78, 0, 0.78, 0.45, 0.36), (0.95, 0, 0.68, 0.24, 0.22)], seed=3, flat=0.45)
    ABD = Loft([(0.38, 0, 0.82, 0.50, 0.42), (0.05, 0, 0.92, 0.82, 0.66), (-0.45, 0, 0.95, 0.90, 0.72), (-0.95, 0, 0.82, 0.68, 0.56), (-1.28, 0, 0.64, 0.24, 0.22)], wobble=0.012, seed=9, flat=0.55)
    HEAD = Loft([(0.90, 0, 0.62, 0.25, 0.20), (1.08, 0, 0.58, 0.27, 0.19), (1.26, 0, 0.48, 0.17, 0.12), (1.34, 0, 0.42, 0.07, 0.05)], seed=5)
    THX.build(m, 'body', 'coat', 'body', max(3, nl // 2), na)
    ABD.build(m, 'abdomen', 'keratin' if lod == 9 else 'coat', 'abdomen', nl, na, cap0=False)
    HEAD.build(m, 'head', 'coat', 'head', max(2, nl // 3), max(6, na // 2), cap0=False)
    if lod < 2:  # (the seam down the shell's middle and the ridges beside it)
        for off, r in ((0.0, 0.028), (0.62, 0.016), (-0.62, 0.016), (1.15, 0.014), (-1.15, 0.014)):
            if lod == 1 and abs(off) > 0.8:
                continue
            pts = [tuple(ABD.point(u, off, 0.006)) for u in (0.06, 0.24, 0.42, 0.60, 0.78, 0.94)]
            tube(m, 'abdomen', 'keratin', 'horn', pts, [r * 0.6, r, r, r, r * 0.8, r * 0.3], 18 if lod == 0 else 5, 5 if lod == 0 else 3)
        rim = 1.62
        for s in (-1, 1):
            pts = [tuple(ABD.point(u, s * rim, 0.01)) for u in (0.08, 0.28, 0.48, 0.68, 0.88)]
            tube(m, 'abdomen', 'keratin', 'horn', pts, [0.03, 0.045, 0.045, 0.035, 0.015], 16 if lod == 0 else 4, 6 if lod == 0 else 3)
    for s in (-1, 1):  # (mandibles, eyes, antennae)
        b = V((1.28, 0.10 * s, 0.42))
        spike(m, 'head', 'keratin', 'claw', b, b + V((0.22, -0.07 * s, -0.10)), 0.045, 7 if lod == 0 else 3, 3 if lod == 0 else 1, V((0, 0.05 * s, 0)))
        if lod < 2:
            c = HEAD.point(0.45, s * 1.2)
            eye(m, 'head', c, (c - HEAD.frame(0.45)[0]).normalized(), 0.055, 8 if lod == 0 else 4)
        tube(m, 'horn_a', 'keratin', 'antler', [(1.20, 0.12 * s, 0.68), (1.45, 0.30 * s, 0.98), (1.72, 0.48 * s, 1.08), (1.95, 0.58 * s, 0.94)], [0.028, 0.02, 0.014, 0.006], *[(12, 5), (3, 3), (2, 3)][lod], ridge=0.25 if lod == 0 else 0)
    for nm, H, K, A, T in TB_LEGS:
        leg(m, nm, H, K, A, T, (0.13, 0.095, 0.065, 0.04), [(9, 10), (3, 5), (1, 3)][lod], claws=2 if lod == 0 else 1 if lod == 1 else 0)
    rng = random.Random(57)
    if lod == 0:  # (tar-crusted knobs on the shell, spines on the legs' knees)
        for k in range(60):
            u, a = rng.uniform(0.1, 0.9), rng.uniform(-1.45, 1.45)
            p, n = ABD.point(u, a), ABD.normal(u, a)
            spike(m, 'abdomen', 'keratin', 'plate', p - n * 0.008, p + n * rng.uniform(0.012, 0.035), rng.uniform(0.02, 0.04), 4)
        for nm, H, K, A, T in TB_LEGS:
            for t in (0.3, 0.6):
                b = V(K).lerp(V(A), t)
                spike(m, nm + '_low', 'keratin', 'claw', b, b + V((-0.06, math.copysign(0.09, b.y), 0.05)), 0.022, 4)
    return m


TB_PARTS = [('body', None, (0.45, 0.0, 0.72)), ('abdomen', 'body', (0.35, 0.0, 0.80)), ('head', 'body', (0.93, 0.0, 0.62)), ('horn_a', 'head', (1.20, 0.0, 0.68))] + leg_parts(TB_LEGS)


# ═════════════════════════════════ Mist Hound ═════════════════════════════════
MH_LEGS = mirrored([('f', (0.48, 0.19, 0.98), (0.40, 0.21, 0.60), (0.50, 0.22, 0.20), (0.62, 0.22, 0.03)),
                    ('h', (-0.55, 0.18, 1.00), (-0.34, 0.22, 0.66), (-0.70, 0.22, 0.30), (-0.58, 0.22, 0.03))])


def misthound(lod):
    atlas = Atlas(512, [('body', 224, 160), ('neck', 128, 96), ('head', 160, 96), ('leg_up', 96, 96), ('leg_low', 96, 64), ('foot', 64, 64),
                        ('tuft', 192, 64), ('ear', 64, 48), ('claw', 32, 32), ('tail', 128, 32), ('muzzle', 64, 32), ('sac', 128, 96), ('horn', 128, 16), ('plate', 32, 32)])
    m = Mesh(atlas)
    nl, na = [(30, 28), (8, 10), (3, 6)][lod]
    BODY = Loft([(-0.78, 0, 1.00, 0.08, 0.10), (-0.66, 0, 1.03, 0.20, 0.22), (-0.34, 0, 1.02, 0.19, 0.22), (0.00, 0, 1.06, 0.17, 0.20), (0.34, 0, 1.06, 0.25, 0.33), (0.62, 0, 1.08, 0.20, 0.26), (0.76, 0, 1.10, 0.10, 0.13)], wobble=0.02, seed=13)
    NECK = Loft([(0.56, 0, 1.18, 0.15, 0.20), (0.80, 0, 1.36, 0.10, 0.13), (0.98, 0, 1.48, 0.09, 0.11)], seed=8)
    HEAD = Loft([(0.93, 0, 1.50, 0.11, 0.12), (1.08, 0, 1.52, 0.135, 0.12), (1.24, 0, 1.46, 0.085, 0.08), (1.40, 0, 1.40, 0.055, 0.055), (1.46, 0, 1.38, 0.028, 0.028)], seed=5)
    SAC = Loft([(0.62, 0, 1.00, 0.04, 0.04), (0.74, 0, 0.94, 0.14, 0.17), (0.90, 0, 1.02, 0.16, 0.19), (1.02, 0, 1.20, 0.12, 0.13), (1.08, 0, 1.36, 0.04, 0.04)], wobble=0.04, seed=31)
    TAIL = Loft([(-0.74, 0, 1.08, 0.05, 0.05), (-1.05, 0, 0.98, 0.035, 0.035), (-1.35, 0, 0.80, 0.022, 0.022), (-1.62, 0, 0.76, 0.012, 0.012), (-1.78, 0, 0.82, 0.004, 0.004)], seed=4)
    BODY.build(m, 'body', 'coat', 'body', nl, na)
    NECK.build(m, 'neck', 'coat', 'neck', max(2, nl // 3), max(6, na // 2), cap0=False, cap1=False)
    HEAD.build(m, 'head', 'coat', 'head', max(3, nl // 2), max(6, na * 2 // 3), cap0=lod < 2)
    SAC.build(m, 'neck', 'skin', 'sac', max(3, nl // 3), max(5, na // 2))
    TAIL.build(m, 'tail', 'coat', 'tail', max(2, nl // 3), max(3, na // 4), cap0=False)
    for s in (-1, 1):
        if lod < 2:
            c = HEAD.point(0.33, s * 1.1)
            eye(m, 'head', c, (c - HEAD.frame(0.33)[0]).normalized(), 0.032, 8 if lod == 0 else 4)
            for k in range(5 if lod == 0 else 2):  # (whiskers, long and drooping)
                b = HEAD.point(0.78 + k * 0.035, s * (1.6 + 0.15 * k))
                tube(m, 'head', 'keratin', 'horn', [tuple(b), tuple(b + V((0.02, s * 0.20, -0.02 - 0.03 * k))), tuple(b + V((-0.14 - 0.04 * k, s * (0.30 + 0.03 * k), -0.20 - 0.05 * k)))],
                     [0.005, 0.0035, 0.0015], 6 if lod == 0 else 2, 3)
        b0 = V((0.99, 0.08 * s, 1.61))
        P = lambda a, b, b0=b0, s=s: b0 + V((-0.07 * b, s * (0.02 + 0.09 * b), 0.20 * b)) + V((1, 0.3 * s, 0)).normalized() * (a - 0.5) * 0.12 * (1 - b * 0.9)
        panel(m, 'ear_l' if s < 0 else 'ear_r', 'coat', 'ear', P, 4 if lod == 0 else 1, 5 if lod == 0 else 2, thick=lambda a, b: V((0, 0, 0.012 * (1 - b) + 0.002)))
    for nm, H, K, A, T in MH_LEGS:
        leg(m, nm, H, K, A, T, (0.11 if nm[0] == 'f' else 0.13, 0.055, 0.035, 0.038), [(9, 12), (3, 5), (1, 3)][lod], claws=3 if lod == 0 else 0)
    rng = random.Random(909)
    if lod < 2:  # (a short ridge of hair down the spine and neck)
        for k in range(70 if lod == 0 else 10):
            on_neck = k % 4 == 0
            L, part = (NECK, 'neck') if on_neck else (BODY, 'body')
            u = rng.uniform(0.05, 0.9)
            p = L.point(u, rng.uniform(-0.22, 0.22))
            d = V((-0.8, 0, 0.6)).normalized()
            blade(m, part, 'coat', 'tuft', p, d, V((1, 0, 0)).cross(V((0, 0, 1))).normalized(), rng.uniform(0.07, 0.13), 0.04 if lod == 0 else 0.09, 1, k % 8, 8, V((0, 0, 1)))
    return m


MH_PARTS = [('body', None, (0.0, 0.0, 1.04)), ('neck', 'body', (0.60, 0.0, 1.20)), ('head', 'neck', (0.96, 0.0, 1.48)), ('tail', 'body', (-0.74, 0.0, 1.08)),
            ('ear_l', 'head', (0.99, -0.08, 1.61)), ('ear_r', 'head', (0.99, 0.08, 1.61))] + leg_parts(MH_LEGS)


# ═════════════════════════════════ Methane Skimmer (a flier: origin at the body's middle) ═════════════════════════════════
def skimmer(lod):
    atlas = Atlas(512, [('body', 160, 96), ('head', 160, 64), ('wing', 256, 160), ('wingtip', 256, 128), ('horn', 192, 24), ('claw', 64, 32), ('tail', 96, 32), ('plate', 64, 32), ('feather', 32, 32)])
    m = Mesh(atlas)
    nl, na = [(18, 18), (6, 8), (3, 5)][lod]
    BODY = Loft([(-0.85, 0, -0.02, 0.07, 0.07), (-0.50, 0, 0.0, 0.20, 0.20), (0.0, 0, 0.04, 0.27, 0.28), (0.42, 0, 0.08, 0.20, 0.22), (0.70, 0, 0.14, 0.11, 0.12)], seed=3, flat=0.1)
    HEAD = Loft([(0.62, 0, 0.14, 0.10, 0.11), (0.95, 0, 0.28, 0.13, 0.13), (1.22, 0, 0.30, 0.10, 0.09), (1.62, 0, 0.22, 0.045, 0.04), (1.90, 0, 0.17, 0.012, 0.012)], seed=5)
    TAIL = Loft([(-0.80, 0, -0.02, 0.07, 0.07), (-1.30, 0, -0.05, 0.035, 0.035), (-1.85, 0, -0.03, 0.015, 0.015)], seed=4)
    BODY.build(m, 'body', 'coat', 'body', nl, na)
    HEAD.build(m, 'head', 'coat', 'head', max(3, nl // 2), na, cap0=False, cap1=False)
    TAIL.build(m, 'tail', 'coat', 'tail', max(2, nl // 3), max(3, na // 3), cap0=False)
    crest = lambda a, b: V((lerp(1.05, 0.80, a) - 0.55 * b, 0.0, 0.38 - 0.02 * a + 0.30 * b * (1 - a) ** 0.6))
    panel(m, 'head', 'skin', 'plate', crest, [8, 3, 1][lod], [4, 2, 1][lod], thick=lambda a, b: V((0, 0.02 * (1 - b) + 0.004, 0)))
    tv = lambda a, b: V((-1.65 - 0.45 * b, (a - 0.5) * 0.55 * math.sin(math.pi * min(1, b * 0.9 + 0.08)), -0.03))
    panel(m, 'tail', 'skin', 'plate', tv, [6, 2, 1][lod], [4, 2, 1][lod], thick=lambda a, b: V((0, 0, 0.012)))
    for s in (-1, 1):
        if lod < 2:
            c = HEAD.point(0.30, s * 1.15)
            eye(m, 'head', c, (c - HEAD.frame(0.30)[0]).normalized(), 0.038, 8 if lod == 0 else 4)
        b = V((-0.30, 0.13 * s, -0.20))  # (the legs trail)
        tube(m, 'body', 'skin', 'claw', [tuple(b), tuple(b + V((-0.40, 0.06 * s, -0.06))), tuple(b + V((-0.78, 0.07 * s, -0.04)))], [0.06, 0.035, 0.014], [6, 2, 1][lod], [6, 4, 3][lod])
        side = 'l' if s < 0 else 'r'
        # the arm's bones (leading edge) and the membrane: inner to the wrist at y 1.6, outer to the tip at 3.5; the trailing edge scalloped between the fingers
        wrist, tip = V((0.55, s * 1.60, 0.16)), V((-0.30, s * 3.50, 0.10))
        lead_in = lambda a, s=s: V((lerp(0.35, 0.55, a) + 0.10 * math.sin(math.pi * a), s * lerp(0.20, 1.60, a), lerp(0.10, 0.16, a) + 0.06 * math.sin(math.pi * a)))
        trail_in = lambda a, s=s: V((lerp(-0.80, -0.78, a) + 0.20 * math.sin(math.pi * a), s * lerp(0.14, 1.60, a), lerp(-0.02, 0.06, a)))
        lead_out = lambda a, wrist=wrist, tip=tip, s=s: wrist.lerp(tip, a) + V((0.22 * math.sin(math.pi * a), 0, 0.04 * math.sin(math.pi * a)))
        trail_out = lambda a, tip=tip, s=s: V((lerp(-0.78, -0.30, a ** 1.4) - 0.30 * math.sin(math.pi * a) + 0.28 * abs(math.sin(3 * math.pi * a)) * (1 - 0.4 * a), s * lerp(1.60, 3.50, a), lerp(0.06, 0.10, a)))
        Pi = lambda a, b, li=lead_in, ti=trail_in: li(a).lerp(ti(a), b) + V((0, 0, 0.07 * math.sin(math.pi * b) * math.sin(math.pi * min(1, a * 0.8 + 0.1))))
        Po = lambda a, b, lo=lead_out, to=trail_out: lo(a).lerp(to(a), b) + V((0, 0, 0.06 * math.sin(math.pi * b) * (1 - a)))
        panel(m, 'wing_' + side + '_in', 'skin', 'wing', Pi, [12, 4, 2][lod], [8, 3, 1][lod], thick=lambda a, b: V((0, 0, 0.014)))
        panel(m, 'wing_' + side + '_out', 'skin', 'wingtip', Po, [18, 6, 3][lod], [6, 2, 1][lod], thick=lambda a, b: V((0, 0, 0.008)))
        rod = lambda part, pts, r0, r1: tube(m, part, 'coat', 'tail', [tuple(p) for p in pts], [r0, (r0 + r1) / 2, r1], [8, 3, 2][lod], [7, 4, 3][lod])
        rod('wing_' + side + '_in', [lead_in(0.0), lead_in(0.5), lead_in(1.0)], 0.085, 0.055)
        rod('wing_' + side + '_out', [lead_out(0.0), lead_out(0.5), lead_out(1.0)], 0.055, 0.008)
        if lod < 2:  # (the fingers through the outer membrane, the claws at the wrist)
            for k, a in enumerate((0.335, 0.667)):
                rod('wing_' + side + '_out', [wrist, wrist.lerp(trail_out(a), 0.5) + V((0.10, 0, 0.05)), trail_out(a)], 0.028, 0.006)
            for k in range(3 if lod == 0 else 1):
                b0 = wrist + V((0.03, s * 0.07 * k, 0))
                spike(m, 'wing_' + side + '_out', 'keratin', 'claw', b0, b0 + V((0.20, s * 0.03 * k, 0.06 - 0.03 * k)), 0.025, 5 if lod == 0 else 3, 2 if lod == 0 else 1, V((0, 0, 0.04)))
    return m


SK_PARTS = [('body', None, (0.0, 0.0, 0.0)), ('head', 'body', (0.66, 0.0, 0.14)), ('tail', 'body', (-0.80, 0.0, -0.02)),
            ('wing_l_in', 'body', (0.10, -0.20, 0.10)), ('wing_l_out', 'wing_l_in', (0.55, -1.60, 0.16)), ('wing_r_in', 'body', (0.10, 0.20, 0.10)), ('wing_r_out', 'wing_r_in', (0.55, 1.60, 0.16))]

ANIMALS = {
    'nyxar-tarstrider': dict(build=tarstrider, parts=TS_PARTS, tex=512, regions=make_regions(3.4, 4.2, stripe_f=4, spot_f=4.5), kind='grazer', name='Tar Strider', size='huge',
                             landmarks={'muzzle': [5.20, 0.0, 7.12]}, budget=[18000, 2500, 500], dims={'shoulder': 5.4}),
    'nyxar-tarback': dict(build=tarback, parts=TB_PARTS, tex=512, regions=make_regions(1.2, 0.8, stripe_f=5, spot_f=5.0, chitin=True), kind='runner', name='Tarback Beetle', size='large',
                          landmarks={'muzzle': [1.42, 0.0, 0.34]}, budget=[9000, 1200, 350], dims={'length': 2.5}),
    'nyxar-misthound': dict(build=misthound, parts=MH_PARTS, tex=512, regions=make_regions(0.8, 1.05, stripe_f=6, spot_f=5.0), kind='grazer', name='Mist Hound', size='medium',
                            landmarks={'muzzle': [1.46, 0.0, 1.38]}, budget=[12000, 1500, 350], dims={'shoulder': 1.25}),
    'nyxar-skimmer': dict(build=skimmer, parts=SK_PARTS, tex=512, regions=make_regions(1.4, 0.0, stripe_f=3, spot_f=3), kind='flier', name='Methane Skimmer', size='large',
                          landmarks={'muzzle': [1.90, 0.0, 0.17]}, budget=[8000, 1200, 350], dims={'span': 7.0}, ground=False),
}


def main(names):
    for cid in names:
        F = ANIMALS[cid]
        meshes = [F['build'](lod) for lod in (0, 1, 2)]
        header = {'id': cid, 'name': F['name'], 'kind': F['kind'], 'family': cid, 'size': F['size'], 'options': [], 'optionParts': {},
                  'landmarks': F['landmarks'], 'dimensions': F['dims']}
        counts, bounds = write_creature(os.path.join(ROOT, cid), cid, meshes, header, F['parts'], MATERIALS, F['regions'], F['tex'], ground=F.get('ground', True))
        print(cid, 'triangles:', counts, 'budget:', F['budget'], 'bounds', bounds)


if __name__ == '__main__':
    main(sys.argv[1:] or list(ANIMALS))
