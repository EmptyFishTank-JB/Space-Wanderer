"""The wild families: the animals of the generated life worlds (docs/fauna/README.md). Each family is one model with every
optional part on it (horns of two kinds, crests, tusks, a mane, streamers); a world's species keeps some, recolors the masks
texture and stretches the proportions at load (src/fauna/wild.js picks them from the world's seed, src/fauna/wild-model.js
makes them). There is no concept art for generated worlds' fauna in assets/concepts/: the shapes follow living animals'
build (the weight over the legs, the joints where they bend), adapted, none copied.

Run with a python that has bpy:  bpyenv/bin/python tools/blender/wildfauna.py [family ...]
It writes assets/fauna/wild-<family>/{geometry.json, geometry-lod1.json, geometry-lod2.json, materials.json, textures/wild-<family>.png};
then `node tools/fauna-import.mjs wild-<family>` packs each into src/fauna/data/wild-<family>.js. Deterministic.

Families (triangles at the three levels, every option on; the options are listed in the export's fauna.options):
  grazer   a heavy plains grazer, 1.7 m at the shoulder: four legs, hooves, a mane; horns (lyre or sweeping), dorsal plates, tusks
  strider  a long-legged browser, 1.4 m at the shoulder, a long neck: antlers or spiral horns, a neck frill, a mane
  skitter  a small six-legged runner, 1.1 m long: a shell, mandibles; antennae, dorsal spines
  glider   a flier, 3.2 m across the wings: two-part wings that flap and fold, a tail fan; a crest, tail streamers
  wader    a shore and sea animal, 2.6 m: flippers, a fluke; a dorsal fin, tusks, a head knob
"""
import math, os, random, sys
import numpy as np
import bpy  # noqa: F401  (mathutils comes with it)
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from faunalib import Atlas, Mesh, Loft, tube, spike, blade, panel, eye, write_creature, noise3, cells3, lerp  # noqa: E402

V = Vector
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..', 'assets', 'fauna')

MATERIALS = {
    'coat': ('Coat (recolored per species)', '#8a7458'), 'keratin': ('Horn, hoof and claw', '#d8ccb0'),
    'skin': ('Bare skin, membrane', '#5a4a44'), 'eye': ('Eye', '#ffd27a'),
}


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def make_regions(size, mid_z, stripe_f=5.0, spot_f=3.2, chitin=False):
    """The masks painter for a family: size (m, the pattern's scale), mid_z (the body's middle height, for countershading)."""
    def regions(mat, rect, p, n, uv):
        if p is None:  # (a blade's strip: dark root to bright tip, hairs along it)
            u, v = uv[:, 0], uv[:, 1]
            var = np.floor(u * 8)
            hair = noise3(np.stack([u * 90 + var * 31, v * 3, np.zeros_like(u)], 1), 1.0, 3)
            s = (0.62 + 0.5 * np.clip(v * 1.2, 0, 1)) * (0.85 + 0.3 * hair) * (1 - 0.15 * np.abs((u * 8) % 1 - 0.5) * 2)
            stripes = np.clip(0.4 * (1 - v), 0, 1) * 0.5
            return s, stripes, np.zeros_like(u), np.full_like(u, 0.12 if rect == 'tuft' else 0.05)
        n1, n2, n3 = noise3(p, 5.0 / size, 1), noise3(p, 16.0 / size, 2), noise3(p, 46.0 / size, 4)
        if mat == 'keratin':
            k = uv[:, 0] if rect in ('horn', 'antler') else np.zeros(len(p))
            s = (0.75 + 0.25 * (0.5 + 0.5 * np.sin(k * 30 * math.pi))) * (0.85 + 0.3 * n3) * (0.75 + 0.35 * k)
            return s, np.zeros(len(p)), np.zeros(len(p)), np.full(len(p), 0.70 + 0.06 * n2)
        if mat == 'skin':
            s = (0.8 + 0.35 * n2) * (0.9 + 0.2 * np.sin(p[:, 2] * 60 / size + n1 * 6))
            return s, np.zeros(len(p)), np.zeros(len(p)), np.full(len(p), 0.95)
        # the coat: countershaded (lighter under), streaked; stripes across the flanks, spots on the back, both faded underneath
        belly = np.clip(smoothstep(0.1, -0.75, n[:, 2]) * 0.8 + smoothstep(mid_z, mid_z - 0.5 * size, p[:, 2]) * 0.4, 0, 1)
        streak = noise3(np.stack([p[:, 0] * 0.25 + p[:, 2] * 0.1, p[:, 1], p[:, 2]], 1), 22.0 / size, 9)
        s = (0.86 + 0.28 * n2) * (0.84 + 0.3 * streak)
        if chitin:  # (a shell's segments: dark seams, glossy plates)
            seg = (p[:, 0] * 9 / size) % 1
            s = s * (0.8 + 0.35 * smoothstep(0.0, 0.25, seg)) * (1 - 0.35 * smoothstep(0.9, 1.0, seg))
        band = np.sin(p[:, 0] * stripe_f * math.tau / size + (n1 - 0.5) * 4 + np.abs(p[:, 1]) * 2)
        stripes = smoothstep(0.35, 0.75, band) * (1 - belly) * smoothstep(mid_z - 0.6 * size, mid_z + 0.1 * size, p[:, 2])
        d = cells3(p, spot_f / size, 5)
        spots = smoothstep(0.42, 0.26, d + (n3 - 0.5) * 0.12) * (1 - belly) ** 1.5
        return s, stripes, spots, belly * 0.5
    return regions


def leg(m, name, hip, knee, ankle, toe, r, fine, mat='coat', hoof=None, claws=0, rect_up='leg_up', rect_low='leg_low', rect_foot='foot'):
    """A leg of three parts: name_up (hip to knee), name_low (knee to ankle), name_foot (ankle to the ground); r: the radii at hip, knee, ankle, toe."""
    nl, na = fine
    hx, kx, ax, tx = (V(p) for p in (hip, knee, ankle, toe))
    up = Loft([(*(hx + V((0, 0, r[0] * 0.9))), r[0] * 0.85, r[0]), (*hx, r[0], r[0] * 1.1), (*((hx + kx) / 2), r[0] * 0.8, r[0] * 0.85), (*kx, r[1], r[1])], seed=11)
    low = Loft([(*(kx + V((0, 0, r[1] * 0.4))), r[1], r[1]), (*((kx + ax) / 2), r[1] * 0.75, r[1] * 0.8), (*ax, r[2], r[2])], seed=13)
    foot = Loft([(*(ax + V((0, 0, r[2] * 0.4))), r[2], r[2]), (*((ax + tx) / 2), r[2] * 0.85, r[2] * 0.9), (*tx, r[3], r[3] * 0.8)], seed=17)
    up.build(m, name + '_up', mat, rect_up, nl, na, cap0=nl > 1, cap1=nl > 2)
    low.build(m, name + '_low', mat, rect_low, nl, na, cap0=nl > 2, cap1=nl > 2)
    foot.build(m, name + '_foot', mat, rect_foot, max(1, nl - 1), na, cap0=nl > 2, cap1=hoof is None)
    if hoof:  # (a hoof: a keratin cuff to the ground, split in two at the full level)
        h0 = V((tx.x, tx.y, max(tx.z, 0.0)))
        hl = Loft([(h0.x - 0.01, h0.y, h0.z + hoof * 1.3, r[3] * 1.02, r[3] * 0.92), (h0.x + 0.015, h0.y, h0.z + hoof * 0.5, r[3] * 1.12, r[3] * 1.05), (h0.x + 0.03, h0.y, 0.0, r[3] * 1.2, r[3] * 1.12)], seed=19)
        hl.build(m, name + '_foot', 'keratin', 'hoof', max(1, nl // 2), na, cap0=False, cap1=True)
        if nl > 3:
            spike(m, name + '_foot', 'skin', 'hoof', V((h0.x + r[3] * 1.1, h0.y, 0.02)), V((h0.x + r[3] * 1.25, h0.y, hoof * 1.1)), r[3] * 0.12, 3)
    for k in range(claws):
        dy = (k - (claws - 1) / 2) * r[3] * 0.9
        base = V((tx.x + r[3] * 0.5, tx.y + dy, max(r[3] * 0.6, 0.02)))
        spike(m, name + '_foot', 'keratin', 'claw', base, base + V((r[3] * 1.6, dy * 0.3, -base.z + 0.002)), r[3] * 0.35, 5 if nl > 3 else 3, 2 if nl > 3 else 1, V((0, 0, r[3] * 0.3)))


def fur_cover(m, rng, part, loft, rows, cols, s_range, a_test, length, width, segs, lift=0.35, hang=0.5, back=1.0, rect='tuft'):
    for i in range(rows):
        for j in range(cols):
            s = lerp(*s_range, (i + rng.uniform(0.15, 0.85)) / rows)
            a = 2 * math.pi * (j + rng.uniform(0, 1) + (i % 2) * 0.5) / cols
            if not a_test(s, a):
                continue
            p, n = loft.point(s, a), loft.normal(s, a)
            flow = V((-back, 0, -hang))
            t = flow - n * flow.dot(n)
            if t.length < 0.05:
                t = V((-1, 0, 0)) - n * n.x
            t.normalize()
            side = n.cross(t).normalized()
            d = (t + n * lift * rng.uniform(0.6, 1.4)).normalized()
            L = length(s, a) if callable(length) else length
            blade(m, part, 'coat', rect, p - n * 0.01, d, side, L * rng.uniform(0.8, 1.25), width * rng.uniform(0.8, 1.2), segs, rng.randrange(8), 8, (n + t * 0.15).normalized())


def plates(m, part, loft, s_list, height, base_w, nseg, thick=0.025):
    """Dorsal plates along a loft's top (angle 0): each a thick leaf leaning back."""
    for i, s in enumerate(s_list):
        c, d, r, u, w, h = loft.frame(s)
        top = loft.point(s, 0.0) - u * 0.02
        H = height(s) if callable(height) else height
        P = lambda a, b, top=top, d=d, u=u, H=H: top + d * ((a - 0.5) * base_w * (1 - b) - b * H * 0.35) + u * (b * H * (1 - 0.6 * (a - 0.5) ** 2 * 4 * 0.3))
        panel(m, part, 'keratin', 'plate', P, nseg, nseg, thick=lambda a, b, r=r: r * thick * (1 - b * 0.8) * 2)


# ═════════════════════════════════ the grazer ═════════════════════════════════
def grazer(lod):
    G = dict(fine=[(26, 24), (6, 9), (4, 6)][lod])
    atlas = Atlas(512, [('body', 256, 192), ('neck', 128, 96), ('head', 128, 96), ('leg_up', 96, 96), ('leg_low', 96, 64), ('foot', 64, 64), ('hoof', 64, 32),
                        ('horn', 192, 32), ('tuft', 192, 64), ('plate', 64, 64), ('ear', 32, 32), ('claw', 32, 32), ('tail', 64, 32), ('muzzle', 64, 32)])
    m = Mesh(atlas)
    BODY = Loft([(-1.48, 0, 1.28, 0.18, 0.20), (-1.30, 0, 1.31, 0.44, 0.46), (-0.95, 0, 1.28, 0.55, 0.54), (-0.35, 0, 1.22, 0.60, 0.60), (0.25, 0, 1.28, 0.62, 0.64),
                 (0.72, 0, 1.38, 0.54, 0.62), (1.02, 0, 1.36, 0.40, 0.48), (1.18, 0, 1.32, 0.24, 0.28)], wobble=0.03, seed=3, flat=0.1)
    NECK = Loft([(0.82, 0, 1.52, 0.36, 0.44), (1.18, 0, 1.70, 0.28, 0.34), (1.48, 0, 1.84, 0.21, 0.25), (1.62, 0, 1.88, 0.19, 0.21)], seed=8)
    HEAD = Loft([(1.50, 0, 1.94, 0.17, 0.20), (1.68, 0, 1.92, 0.19, 0.21), (1.88, 0, 1.76, 0.15, 0.16), (2.06, 0, 1.56, 0.12, 0.12), (2.14, 0, 1.46, 0.09, 0.09)], seed=5)
    TAIL = Loft([(-1.40, 0, 1.50, 0.07, 0.07), (-1.56, 0, 1.36, 0.055, 0.055), (-1.64, 0, 1.08, 0.04, 0.04), (-1.66, 0, 0.86, 0.025, 0.025)], seed=4)
    nl, na = G['fine']
    BODY.build(m, 'body', 'coat', 'body', nl, na)
    NECK.build(m, 'neck', 'coat', 'neck', max(2, nl * 2 // 5), max(5, na * 3 // 4), cap0=False, cap1=False)
    HEAD.build(m, 'head', 'coat', 'head', max(3, nl // 2), max(5, na * 3 // 4), cap0=lod < 2)
    TAIL.build(m, 'tail', 'coat', 'tail', max(1, nl // 4), max(3, na // 3), cap0=False)
    if lod < 2:  # (the tail's tuft)
        rng = random.Random(41)
        for k in range(14 if lod == 0 else 4):
            a = k * 2.4
            base = V((-1.65, math.cos(a) * 0.02, 0.92 + 0.08 * (k % 3)))
            d = V((-0.15 + 0.1 * math.cos(a), 0.25 * math.sin(a), -1)).normalized()
            blade(m, 'tail', 'coat', 'tuft', base, d, V((0, 1, 0)).cross(d).normalized() if abs(d.y) < 0.9 else V((1, 0, 0)), 0.32 * rng.uniform(0.8, 1.2), 0.06, 1 if lod else 2, k % 8, 8, V((-1, 0, 0)))
    # the muzzle's bare skin and nostrils, the eyes, the ears
    MUZ = Loft([(2.02, 0, 1.56, 0.125, 0.13), (2.10, 0, 1.49, 0.11, 0.11), (2.15, 0, 1.44, 0.07, 0.07)], seed=6)
    MUZ.build(m, 'head', 'skin', 'muzzle', 2 if lod == 0 else 1, max(5, na * 3 // 4), cap0=False, s0=0.0, s1=1.0)
    for s in (-1, 1):
        if lod < 2:
            c = HEAD.point(0.3, s * 1.25, 0.0)
            eye(m, 'head', c, (c - HEAD.frame(0.3)[0]).normalized(), 0.035, 8 if lod == 0 else 4)
        ear = 'ear_l' if s < 0 else 'ear_r'
        b0 = V((1.60, 0.14 * s, 2.08))
        P = lambda a, b, b0=b0, s=s: b0 + V((-0.10 * b - 0.05 * (a - 0.5), s * (0.04 + 0.22 * b), 0.06 * b)) + V((0, 0, 1)) * (a - 0.5) * 0.11 * (1 - b * 0.7)
        panel(m, ear, 'coat', 'ear', P, 3 if lod == 0 else 1, 4 if lod == 0 else 1, thick=lambda a, b: V((0, 0, 0.015)))
    for nm, sgn, H, K, A, T in (('fl', -1, (0.78, 0.33, 1.22), (0.68, 0.36, 0.78), (0.76, 0.36, 0.40), (0.78, 0.36, 0.05)),
                                ('fr', 1, (0.78, 0.33, 1.22), (0.68, 0.36, 0.78), (0.76, 0.36, 0.40), (0.78, 0.36, 0.05)),
                                ('hl', -1, (-0.98, 0.32, 1.22), (-0.80, 0.36, 0.80), (-1.10, 0.36, 0.46), (-1.04, 0.36, 0.05)),
                                ('hr', 1, (-0.98, 0.32, 1.22), (-0.80, 0.36, 0.80), (-1.10, 0.36, 0.46), (-1.04, 0.36, 0.05))):
        y = lambda p: (p[0], p[1] * sgn, p[2])
        front = nm[0] == 'f'
        leg(m, nm, y(H), y(K), y(A), y(T), (0.25 if front else 0.28, 0.12, 0.09, 0.085), [(8, 12), (3, 5), (1, 4)][lod], hoof=0.08)
    rng = random.Random(1102)
    # the options: a mane (tufts along the neck's top), lyre horns (horn_a), sweeping horns (horn_b), dorsal plates (crest, crest_n), tusks
    if lod < 2:
        fur_cover(m, rng, 'mane', NECK, 10 if lod == 0 else 3, 26 if lod == 0 else 8, (0.0, 0.95), lambda s, a: math.cos(a) > 0.55, 0.22, 0.09 * (1 if lod == 0 else 2), 3 if lod == 0 else 1, lift=0.6, hang=0.2, back=0.9)
        fur_cover(m, rng, 'mane', HEAD, 3 if lod == 0 else 1, 14 if lod == 0 else 5, (0.0, 0.25), lambda s, a: math.cos(a) > 0.6, 0.16, 0.08 * (1 if lod == 0 else 2), 3 if lod == 0 else 1, lift=0.8, hang=-0.2, back=0.6)
        fur_cover(m, rng, 'body', BODY, 8 if lod == 0 else 3, 30 if lod == 0 else 10, (0.55, 0.92), lambda s, a: math.cos(a) > 0.3, 0.14, 0.09 * (1 if lod == 0 else 2), 2 if lod == 0 else 1, lift=0.5, hang=0.4, back=1.0)
    hf = [(30, 10), (6, 4), (3, 3)][lod]
    for s in (-1, 1):
        y = lambda pts: [(p[0], p[1] * s, p[2]) for p in pts]
        tube(m, 'horn_a', 'keratin', 'horn', y([(1.60, 0.12, 2.02), (1.54, 0.24, 2.30), (1.44, 0.40, 2.52), (1.50, 0.52, 2.74), (1.62, 0.50, 2.86)]), [0.075, 0.062, 0.048, 0.03, 0.01], *hf, ridge=0.25 if lod == 0 else 0)
        tube(m, 'horn_b', 'keratin', 'horn', y([(1.58, 0.15, 2.00), (1.52, 0.42, 2.10), (1.64, 0.68, 2.08), (1.86, 0.74, 1.92), (2.02, 0.62, 1.80)]), [0.12, 0.10, 0.075, 0.045, 0.012], *hf, ridge=0.2 if lod == 0 else 0)
        tube(m, 'tusk', 'keratin', 'claw', y([(2.02, 0.09, 1.42), (2.14, 0.15, 1.38), (2.24, 0.20, 1.46), (2.26, 0.20, 1.58)]), [0.042, 0.034, 0.022, 0.006], *[(12, 7), (3, 4), (2, 3)][lod])
    pn = [4, 1, 1][lod]
    plates(m, 'crest', BODY, [0.18, 0.28, 0.38, 0.48, 0.58, 0.68, 0.78][:: (1 if lod == 0 else 2)], lambda s: 0.22 + 0.16 * math.sin(s * math.pi), 0.26, pn)
    plates(m, 'crest_n', NECK, [0.15, 0.45, 0.75][:: (1 if lod < 2 else 2)], lambda s: 0.20 - 0.08 * s, 0.22, pn)
    return m


GRAZER_PARTS = [('body', None, (0.0, 0.0, 1.30)), ('neck', 'body', (0.86, 0.0, 1.56)), ('head', 'neck', (1.55, 0.0, 1.90)), ('tail', 'body', (-1.40, 0.0, 1.50)),
                ('ear_l', 'head', (1.60, -0.14, 2.08)), ('ear_r', 'head', (1.60, 0.14, 2.08)),
                ('mane', 'neck', (0.86, 0.0, 1.56)), ('horn_a', 'head', (1.60, 0.0, 2.02)), ('horn_b', 'head', (1.58, 0.0, 2.0)), ('tusk', 'head', (2.02, 0.0, 1.42)),
                ('crest', 'body', (0.0, 0.0, 1.80)), ('crest_n', 'neck', (1.0, 0.0, 1.9))]
for _nm, _s, _H, _K, _A in (('fl', -1, (0.78, 0.33, 1.22), (0.68, 0.36, 0.78), (0.76, 0.36, 0.40)), ('fr', 1, (0.78, 0.33, 1.22), (0.68, 0.36, 0.78), (0.76, 0.36, 0.40)),
                            ('hl', -1, (-0.98, 0.32, 1.22), (-0.80, 0.36, 0.80), (-1.10, 0.36, 0.46)), ('hr', 1, (-0.98, 0.32, 1.22), (-0.80, 0.36, 0.80), (-1.10, 0.36, 0.46))):
    _y = lambda p: (p[0], p[1] * _s, p[2])
    GRAZER_PARTS += [(_nm + '_up', 'body', _y(_H)), (_nm + '_low', _nm + '_up', _y(_K)), (_nm + '_foot', _nm + '_low', _y(_A))]


# ═════════════════════════════════ the strider ═════════════════════════════════
ST_LEGS = (('fl', -1, (0.52, 0.19, 1.12), (0.44, 0.21, 0.70), (0.52, 0.21, 0.36), (0.54, 0.21, 0.04)), ('fr', 1, (0.52, 0.19, 1.12), (0.44, 0.21, 0.70), (0.52, 0.21, 0.36), (0.54, 0.21, 0.04)),
           ('hl', -1, (-0.60, 0.18, 1.14), (-0.44, 0.21, 0.74), (-0.74, 0.21, 0.42), (-0.70, 0.21, 0.04)), ('hr', 1, (-0.60, 0.18, 1.14), (-0.44, 0.21, 0.74), (-0.74, 0.21, 0.42), (-0.70, 0.21, 0.04)))


def strider(lod):
    atlas = Atlas(512, [('body', 224, 160), ('neck', 160, 96), ('head', 128, 96), ('leg_up', 96, 96), ('leg_low', 96, 64), ('foot', 64, 64), ('hoof', 64, 32),
                        ('horn', 192, 32), ('antler', 128, 32), ('tuft', 192, 64), ('plate', 64, 64), ('ear', 64, 32), ('claw', 32, 32), ('tail', 64, 32), ('muzzle', 64, 32)])
    m = Mesh(atlas)
    nl, na = [(20, 18), (5, 8), (3, 5)][lod]
    BODY = Loft([(-0.90, 0, 1.18, 0.12, 0.14), (-0.76, 0, 1.20, 0.26, 0.28), (-0.40, 0, 1.16, 0.30, 0.32), (0.10, 0, 1.16, 0.31, 0.34), (0.50, 0, 1.22, 0.29, 0.36), (0.72, 0, 1.24, 0.20, 0.26), (0.82, 0, 1.24, 0.11, 0.14)], wobble=0.02, seed=3, flat=0.08)
    NECK = Loft([(0.60, 0, 1.32, 0.17, 0.24), (0.80, 0, 1.62, 0.12, 0.14), (0.96, 0, 1.92, 0.095, 0.11), (1.04, 0, 2.06, 0.09, 0.10)], seed=8)
    HEAD = Loft([(0.98, 0, 2.10, 0.09, 0.11), (1.10, 0, 2.10, 0.10, 0.115), (1.26, 0, 2.00, 0.075, 0.08), (1.38, 0, 1.92, 0.05, 0.05), (1.42, 0, 1.89, 0.03, 0.03)], seed=5)
    TAIL = Loft([(-0.86, 0, 1.30, 0.04, 0.05), (-0.98, 0, 1.30, 0.035, 0.04), (-1.04, 0, 1.18, 0.02, 0.02)], seed=4)
    BODY.build(m, 'body', 'coat', 'body', nl, na)
    NECK.build(m, 'neck', 'coat', 'neck', max(2, nl // 2), max(5, na * 2 // 3), cap0=False, cap1=False)
    HEAD.build(m, 'head', 'coat', 'head', max(3, nl // 2), max(5, na * 2 // 3), cap0=lod < 2)
    TAIL.build(m, 'tail', 'coat', 'tail', max(1, nl // 5), max(3, na // 3), cap0=False)
    MUZ = Loft([(1.34, 0, 1.94, 0.06, 0.062), (1.40, 0, 1.90, 0.045, 0.045), (1.43, 0, 1.885, 0.025, 0.025)], seed=6)
    MUZ.build(m, 'head', 'skin', 'muzzle', 1, max(5, na * 2 // 3), cap0=False)
    for s in (-1, 1):
        if lod < 2:
            c = HEAD.point(0.35, s * 1.3)
            eye(m, 'head', c, (c - HEAD.frame(0.35)[0]).normalized(), 0.03, 8 if lod == 0 else 4)
        b0 = V((1.04, 0.07 * s, 2.18))
        P = lambda a, b, b0=b0, s=s: b0 + V((-0.12 * b, s * (0.03 + 0.26 * b), 0.10 * b)) + V((-0.3, 0, 1)).normalized() * (a - 0.5) * 0.12 * math.sin(math.pi * min(1, b * 1.1 + 0.05))
        panel(m, 'ear_l' if s < 0 else 'ear_r', 'coat', 'ear', P, 3 if lod == 0 else 1, 5 if lod == 0 else 2, thick=lambda a, b: V((0.006, 0, 0.012)))
    for nm, sgn, H, K, A, T in ST_LEGS:
        y = lambda p: (p[0], p[1] * sgn, p[2])
        leg(m, nm, y(H), y(K), y(A), y(T), (0.12 if nm[0] == 'f' else 0.15, 0.055, 0.042, 0.04), [(7, 10), (2, 5), (1, 3)][lod], hoof=0.06)
    rng = random.Random(77)
    if lod < 2:
        fur_cover(m, rng, 'mane', NECK, 9 if lod == 0 else 3, 20 if lod == 0 else 6, (0.0, 0.95), lambda s, a: math.cos(a) > 0.6, 0.12, 0.05 * (1 if lod == 0 else 2), 2 if lod == 0 else 1, lift=0.7, hang=0.0, back=0.8)
        for k in range(10 if lod == 0 else 3):
            a = k * 2.4
            d = V((-0.4, 0.3 * math.sin(a), -1)).normalized()
            blade(m, 'tail', 'coat', 'tuft', V((-1.02, 0.01 * math.cos(a), 1.2)), d, V((1, 0, 0)).cross(d).normalized(), 0.2, 0.05, 1, k % 8, 8, V((-1, 0, 0)))
    hf = [(18, 7), (4, 4), (2, 3)][lod]
    for s in (-1, 1):
        y = lambda pts: [(p[0], p[1] * s, p[2]) for p in pts]
        # antlers (horn_a): a beam back and up, with tines
        beam = y([(1.02, 0.05, 2.20), (0.98, 0.14, 2.42), (0.90, 0.24, 2.62), (0.86, 0.30, 2.80), (0.90, 0.30, 2.94)])
        tube(m, 'horn_a', 'keratin', 'antler', beam, [0.03, 0.026, 0.022, 0.016, 0.006], *hf)
        tines = [((0.99, 0.13 * s, 2.38), (1.12, 0.18 * s, 2.50)), ((0.91, 0.23 * s, 2.60), (1.02, 0.30 * s, 2.74)), ((0.87, 0.29 * s, 2.78), (0.80, 0.42 * s, 2.86))]
        for a0, a1 in tines[: (3 if lod == 0 else 2 if lod == 1 else 0)]:
            spike(m, 'horn_a', 'keratin', 'antler', V(a0), V(a1), 0.016, 5 if lod == 0 else 3, 2 if lod == 0 else 1, V((0, 0, 0.02)))
        # spiral horns (horn_b): twisted, straight up and back
        sp = [(1.03 - 0.08 * t, (0.06 + 0.04 * math.cos(t * 9)) * s, 2.18 + 0.55 * t + 0.03 * math.sin(t * 9)) for t in [i / 8 for i in range(9)]]
        tube(m, 'horn_b', 'keratin', 'horn', sp, [0.035, 0.03, 0.026, 0.02, 0.008], *[(30, 7), (6, 4), (3, 3)][lod], ridge=0.3 if lod == 0 else 0)
    # a neck frill (crest_n): a fan of skin on rays down the neck's top
    if True:
        P = lambda a, b: NECK.point(lerp(0.1, 0.85, a), 0.0) + V((-0.06, 0, 0.16 + 0.06 * math.sin(a * math.pi))) * b + V((0, 0, 0.02 * math.sin(a * 14) * b))
        panel(m, 'crest_n', 'skin', 'plate', P, [10, 3, 2][lod], [3, 1, 1][lod], thick=lambda a, b: V((0, 0.01, 0)))
    return m


STRIDER_PARTS = [('body', None, (0.0, 0.0, 1.18)), ('neck', 'body', (0.62, 0.0, 1.36)), ('head', 'neck', (1.02, 0.0, 2.06)), ('tail', 'body', (-0.86, 0.0, 1.30)),
                 ('ear_l', 'head', (1.04, -0.07, 2.18)), ('ear_r', 'head', (1.04, 0.07, 2.18)), ('mane', 'neck', (0.62, 0.0, 1.36)),
                 ('horn_a', 'head', (1.02, 0.0, 2.20)), ('horn_b', 'head', (1.03, 0.0, 2.18)), ('crest_n', 'neck', (0.70, 0.0, 1.6))]
for _nm, _s, _H, _K, _A, _T in ST_LEGS:
    _y = lambda p: (p[0], p[1] * _s, p[2])
    STRIDER_PARTS += [(_nm + '_up', 'body', _y(_H)), (_nm + '_low', _nm + '_up', _y(_K)), (_nm + '_foot', _nm + '_low', _y(_A))]


# ═════════════════════════════════ the skitter (six legs) ═════════════════════════════════
SK_LEGS = []
for _nm, _x, _ky, _ax in (('f', 0.20, 0.34, 0.36), ('m', 0.04, 0.38, 0.06), ('h', -0.12, 0.36, -0.26)):
    for _side, _s in (('l', -1), ('r', 1)):
        SK_LEGS.append((_nm + _side, (_x, 0.09 * _s, 0.34), (_x + (_ax - _x) * 0.35, _ky * _s, 0.50), (_x + (_ax - _x) * 0.8, 0.50 * _s, 0.16), (_ax, 0.55 * _s, 0.02)))


def skitter(lod):
    atlas = Atlas(256, [('body', 128, 64), ('abdomen', 96, 64), ('head', 64, 48), ('leg_up', 64, 32), ('leg_low', 64, 32), ('foot', 32, 32), ('claw', 32, 32),
                        ('horn', 96, 16), ('plate', 32, 32), ('antler', 32, 16)])
    m = Mesh(atlas)
    nl, na = [(14, 14), (4, 7), (2, 5)][lod]
    THX = Loft([(-0.10, 0, 0.36, 0.10, 0.09), (0.00, 0, 0.38, 0.14, 0.12), (0.14, 0, 0.38, 0.14, 0.12), (0.26, 0, 0.36, 0.10, 0.09)], seed=3, flat=0.2)
    ABD = Loft([(-0.08, 0, 0.38, 0.10, 0.09), (-0.22, 0, 0.42, 0.20, 0.16), (-0.42, 0, 0.42, 0.22, 0.17), (-0.60, 0, 0.36, 0.14, 0.11), (-0.68, 0, 0.32, 0.05, 0.05)], seed=9, flat=0.25)
    HEAD = Loft([(0.24, 0, 0.36, 0.09, 0.08), (0.32, 0, 0.36, 0.11, 0.09), (0.42, 0, 0.33, 0.08, 0.07), (0.46, 0, 0.31, 0.03, 0.03)], seed=5)
    THX.build(m, 'body', 'coat', 'body', nl, na)
    ABD.build(m, 'abdomen', 'coat', 'abdomen', nl, na, cap0=False)
    HEAD.build(m, 'head', 'coat', 'head', max(2, nl // 2), na, cap0=False)
    for s in (-1, 1):  # (mandibles, eye clusters)
        b = V((0.42, 0.05 * s, 0.30))
        spike(m, 'head', 'keratin', 'claw', b, b + V((0.10, -0.035 * s, -0.04)), 0.022, 5 if lod == 0 else 3, 2 if lod == 0 else 1, V((0, 0.02 * s, 0)))
        if lod < 2:
            for k, (u, a, r) in enumerate(((0.45, 1.1, 0.024), (0.55, 0.8, 0.018), (0.35, 0.7, 0.014))[: (3 if lod == 0 else 1)]):
                c = HEAD.point(u, s * a)
                eye(m, 'head', c, (c - HEAD.frame(u)[0]).normalized(), r, 6 if lod == 0 else 4)
    for nm, H, K, A, T in SK_LEGS:
        leg(m, nm, H, K, A, T, (0.035, 0.028, 0.02, 0.012), [(5, 6), (2, 4), (1, 3)][lod], claws=1 if lod < 2 else 0)
    # options: antennae (horn_a), dorsal spines (crest), a shell's ridge plates (plates on the abdomen: crest too)
    for s in (-1, 1):
        tube(m, 'horn_a', 'keratin', 'antler', [(0.40, 0.04 * s, 0.38), (0.48, 0.12 * s, 0.50), (0.56, 0.22 * s, 0.56), (0.66, 0.30 * s, 0.54)], [0.008, 0.006, 0.005, 0.002], *[(10, 4), (3, 3), (1, 3)][lod])
    for i, u in enumerate([0.15, 0.3, 0.45, 0.6, 0.75][:: (1 if lod == 0 else 2)]):
        for s in (-0.5, 0.5) if lod == 0 else (0.0,):
            base = ABD.point(u, s) - ABD.normal(u, s) * 0.01
            spike(m, 'crest', 'keratin', 'plate', base, base + ABD.normal(u, s) * (0.11 - i * 0.012) + V((-0.06, 0, 0)), 0.02, 5 if lod == 0 else 3, 2 if lod == 0 else 1)
    return m


SKITTER_PARTS = [('body', None, (0.06, 0.0, 0.37)), ('abdomen', 'body', (-0.08, 0.0, 0.38)), ('head', 'body', (0.25, 0.0, 0.36)), ('horn_a', 'head', (0.40, 0.0, 0.38)), ('crest', 'abdomen', (-0.3, 0.0, 0.55))]
for _nm, _H, _K, _A, _T in SK_LEGS:
    SKITTER_PARTS += [(_nm + '_up', 'body', _H), (_nm + '_low', _nm + '_up', _K), (_nm + '_foot', _nm + '_low', _A)]


# ═════════════════════════════════ the glider (a flier) ═════════════════════════════════
def glider(lod):
    """Origin at the body's middle (a flier's frame, not the ground): wings spread at rest, the flap turns them about the shoulders."""
    atlas = Atlas(256, [('body', 96, 64), ('head', 64, 48), ('wing', 128, 64), ('wingtip', 96, 64), ('feather', 128, 32), ('tail', 64, 32), ('claw', 32, 16), ('plate', 32, 32)])
    m = Mesh(atlas)
    nl, na = [(14, 14), (4, 7), (3, 5)][lod]
    BODY = Loft([(-0.46, 0, -0.02, 0.06, 0.05), (-0.30, 0, 0.0, 0.12, 0.11), (-0.02, 0, 0.02, 0.15, 0.14), (0.20, 0, 0.03, 0.12, 0.12), (0.32, 0, 0.05, 0.07, 0.07)], seed=3, flat=0.1)
    HEAD = Loft([(0.28, 0, 0.06, 0.06, 0.06), (0.40, 0, 0.10, 0.075, 0.075), (0.50, 0, 0.10, 0.06, 0.055), (0.56, 0, 0.08, 0.03, 0.03)], seed=5)
    BODY.build(m, 'body', 'coat', 'body', nl, na)
    HEAD.build(m, 'head', 'coat', 'head', max(2, nl // 2), na, cap0=False, cap1=False)
    spike(m, 'head', 'keratin', 'claw', V((0.55, 0, 0.08)), V((0.74, 0, 0.03)), 0.032, 6 if lod == 0 else 3, 2 if lod == 0 else 1, V((0, 0, 0.012)))
    for s in (-1, 1):
        if lod < 2:
            c = HEAD.point(0.55, s * 1.2)
            eye(m, 'head', c, (c - HEAD.frame(0.55)[0]).normalized(), 0.018, 6 if lod == 0 else 4)
        # legs tucked under, claws back
        b = V((-0.12, 0.06 * s, -0.10))
        spike(m, 'body', 'skin', 'claw', b, b + V((-0.26, 0.02 * s, -0.03)), 0.025, 5 if lod == 0 else 3, 1)
        # the wing: inner (shoulder to wrist) and outer (wrist to tip), a thin airfoil, the leading edge thick
        side = 'l' if s < 0 else 'r'
        Pi = lambda a, b, s=s: V((lerp(0.16, -0.20, b) + lerp(0.0, -0.06, a) + 0.03 * math.sin(math.pi * b) * (1 - a), s * lerp(0.12, 0.85, a), 0.04 + 0.03 * math.sin(math.pi * b) * (1 - 0.5 * a) + 0.03 * a))
        Po = lambda a, b, s=s: V((lerp(lerp(0.10, -0.06, a), lerp(-0.26, -0.18, a), b) - 0.22 * a * a, s * lerp(0.85, 1.62, a), 0.07 + 0.02 * math.sin(math.pi * b) * (1 - a) - 0.02 * a))
        panel(m, 'wing_' + side + '_in', 'coat', 'wing', Pi, [8, 3, 2][lod], [5, 2, 1][lod], thick=lambda a, b: V((0, 0, 0.035 * (1 - b) * (1 - 0.6 * a) + 0.004)))
        panel(m, 'wing_' + side + '_out', 'coat', 'wingtip', Po, [8, 3, 2][lod], [4, 2, 1][lod], thick=lambda a, b: V((0, 0, 0.02 * (1 - b) * (1 - 0.7 * a) + 0.003)))
        if lod < 2:  # (primary feathers past the outer wing's edge, secondaries along the inner's)
            for k in range(9 if lod == 0 else 3):
                a = (k + 0.5) / (9 if lod == 0 else 3)
                base = Po(a, 0.9)
                d = V((-0.55 - 0.4 * a, s * 0.35 * a, -0.02)).normalized()
                blade(m, 'wing_' + side + '_out', 'coat', 'feather', base, d, V((0, 0, 1)).cross(d).normalized(), 0.22 + 0.12 * a, 0.07, 2 if lod == 0 else 1, k % 8, 8, V((0, 0, 1)), kind='feather')
            for k in range(7 if lod == 0 else 2):
                a = (k + 0.5) / (7 if lod == 0 else 2)
                base = Pi(a, 0.9)
                d = V((-1, s * 0.05, -0.02)).normalized()
                blade(m, 'wing_' + side + '_in', 'coat', 'feather', base, d, V((0, 0, 1)).cross(d).normalized(), 0.16, 0.08, 2 if lod == 0 else 1, (k + 3) % 8, 8, V((0, 0, 1)), kind='feather')
    # the tail fan
    for k in range(9 if lod == 0 else 4 if lod == 1 else 2):
        a = (k / max(1, (9 if lod == 0 else 4 if lod == 1 else 2) - 1) - 0.5) * 1.1
        d = V((-math.cos(a), math.sin(a), 0.0))
        blade(m, 'tail', 'coat', 'feather', V((-0.40, 0, 0.0)), d, V((0, 0, 1)).cross(d).normalized(), 0.34, 0.10, 2 if lod == 0 else 1, k % 8, 8, V((0, 0, 1)), kind='feather')
    # options: a head crest (crest), two long tail streamers (streamers)
    for k in range(5 if lod == 0 else 2):
        b = HEAD.point(0.3 + k * 0.08, 0.0)
        d = V((-0.8, 0, 0.6 - k * 0.08)).normalized()
        blade(m, 'crest', 'coat', 'feather', b, d, V((0, 1, 0)), 0.16 - k * 0.012, 0.04, 2 if lod == 0 else 1, k % 8, 8, V((0, 0, 1)), kind='feather')
    for s in (-1, 1):
        tube(m, 'streamers', 'coat', 'tail', [(-0.40, 0.03 * s, 0.0), (-0.75, 0.08 * s, -0.02), (-1.10, 0.10 * s, -0.06), (-1.30, 0.12 * s, -0.04)], [0.012, 0.01, 0.008, 0.002], *[(10, 4), (3, 3), (2, 3)][lod])
        if lod < 2:
            blade(m, 'streamers', 'coat', 'feather', V((-1.22, 0.11 * s, -0.05)), V((-1, 0.1 * s, 0)).normalized(), V((0, 0, 1)), 0.18, 0.08, 1, 5, 8, V((0, 0, 1)), kind='feather')
    return m


GLIDER_PARTS = [('body', None, (0.0, 0.0, 0.0)), ('head', 'body', (0.30, 0.0, 0.06)), ('tail', 'body', (-0.40, 0.0, 0.0)),
                ('wing_l_in', 'body', (0.04, -0.12, 0.05)), ('wing_l_out', 'wing_l_in', (0.0, -0.85, 0.07)), ('wing_r_in', 'body', (0.04, 0.12, 0.05)), ('wing_r_out', 'wing_r_in', (0.0, 0.85, 0.07)),
                ('crest', 'head', (0.42, 0.0, 0.16)), ('streamers', 'tail', (-0.40, 0.0, 0.0))]


# ═════════════════════════════════ the wader (shore and sea) ═════════════════════════════════
def wader(lod):
    """Lying on its belly at rest (z = 0 the ground under it); it swims at the surface, a hand of it above the water."""
    atlas = Atlas(512, [('body', 256, 128), ('rear', 192, 96), ('head', 128, 96), ('fluke', 128, 64), ('flipper', 96, 64), ('plate', 64, 64), ('claw', 32, 32), ('horn', 64, 32), ('neck', 96, 64)])
    m = Mesh(atlas)
    nl, na = [(22, 22), (5, 8), (3, 6)][lod]
    BODY = Loft([(-0.40, 0, 0.36, 0.34, 0.32), (0.00, 0, 0.40, 0.40, 0.38), (0.40, 0, 0.42, 0.37, 0.38), (0.72, 0, 0.46, 0.26, 0.28), (0.86, 0, 0.50, 0.19, 0.21)], wobble=0.02, seed=3, flat=0.25)
    REAR = Loft([(-0.32, 0, 0.36, 0.33, 0.31), (-0.70, 0, 0.30, 0.25, 0.24), (-1.02, 0, 0.24, 0.15, 0.15), (-1.20, 0, 0.21, 0.08, 0.08)], seed=9, flat=0.2)
    NECK = Loft([(0.80, 0, 0.48, 0.21, 0.23), (0.98, 0, 0.56, 0.17, 0.18), (1.10, 0, 0.60, 0.15, 0.16)], seed=8)
    HEAD = Loft([(1.06, 0, 0.62, 0.15, 0.16), (1.22, 0, 0.64, 0.16, 0.15), (1.40, 0, 0.58, 0.12, 0.11), (1.54, 0, 0.52, 0.08, 0.07), (1.58, 0, 0.50, 0.03, 0.03)], seed=5)
    BODY.build(m, 'body', 'coat', 'body', nl, na)
    REAR.build(m, 'rear', 'coat', 'rear', max(3, nl * 2 // 3), na, cap0=False, cap1=False)
    NECK.build(m, 'neck', 'coat', 'neck', max(2, nl // 4), max(5, na * 3 // 4), cap0=False, cap1=False)
    HEAD.build(m, 'head', 'coat', 'head', max(3, nl // 2), max(5, na * 3 // 4), cap0=False)
    for s in (-1, 1):
        if lod < 2:
            c = HEAD.point(0.35, s * 1.0)
            eye(m, 'head', c, (c - HEAD.frame(0.35)[0]).normalized(), 0.032, 8 if lod == 0 else 4)
            for k in range(5 if lod == 0 else 2):  # (whiskers)
                b = HEAD.point(0.8, s * (1.3 + 0.1 * k))
                spike(m, 'head', 'keratin', 'claw', b, b + V((0.06, s * 0.18, -0.03 + 0.02 * k)), 0.004, 3, 1)
        side = 'l' if s < 0 else 'r'
        # a fore flipper in two parts (the arm and the blade), a hind flipper on the rear
        up = Loft([(0.52, 0.30 * s, 0.30, 0.09, 0.07), (0.56, 0.42 * s, 0.18, 0.08, 0.06), (0.60, 0.48 * s, 0.10, 0.07, 0.045)], seed=12)
        up.build(m, 'ff' + side + '_up', 'coat', 'flipper', [5, 2, 1][lod], [8, 5, 4][lod], cap0=False)
        Pb = lambda a, b, s=s: V((0.60 + 0.12 * b - 0.30 * a, s * (0.48 + 0.34 * a + 0.02 * b), 0.06 - 0.04 * a))
        panel(m, 'ff' + side + '_low', 'skin', 'flipper', Pb, [5, 2, 1][lod], [3, 1, 1][lod], thick=lambda a, b: V((0, 0, 0.035 * (1 - a) + 0.008)))
        Ph = lambda a, b, s=s: V((-0.92 - 0.12 * a - 0.05 * b, s * (0.12 + 0.28 * a), 0.18 - 0.1 * a + 0.06 * b))
        panel(m, 'rear', 'skin', 'flipper', Ph, [4, 2, 1][lod], [2, 1, 1][lod], thick=lambda a, b: V((0, 0, 0.025)))
    # the fluke: a broad two-lobed tail
    Pf = lambda a, b: V((-1.16 - 0.36 * b * (0.4 + 0.6 * abs(a - 0.5) * 2), (a - 0.5) * (0.2 + 0.9 * b), 0.21 + 0.03 * b))
    panel(m, 'tail', 'skin', 'fluke', Pf, [8, 3, 2][lod], [4, 2, 1][lod], thick=lambda a, b: V((0, 0, 0.04 * (1 - b) + 0.01)))
    # options: a dorsal fin (crest), tusks, a horn knob on the brow (horn_a)
    Pd = lambda a, b: V((lerp(-0.10, -0.55, a) - 0.25 * b, 0.0, 0.0)) + REAR.point(lerp(0.05, 0.6, a), 0.0) * 0 + V((0, 0, 0.62 - 0.12 * a + 0.32 * b * (1 - a) ** 0.7))
    panel(m, 'crest', 'coat', 'plate', Pd, [6, 2, 1][lod], [4, 1, 1][lod], thick=lambda a, b: V((0, 0.03 * (1 - b) + 0.005, 0)))
    for s in (-1, 1):
        tube(m, 'tusk', 'keratin', 'claw', [(1.48, 0.06 * s, 0.50), (1.52, 0.08 * s, 0.36), (1.48, 0.09 * s, 0.20), (1.40, 0.09 * s, 0.10)], [0.03, 0.026, 0.016, 0.004], *[(12, 7), (3, 4), (2, 3)][lod])
    tube(m, 'horn_a', 'keratin', 'horn', [(1.20, 0, 0.76), (1.28, 0, 0.90), (1.36, 0, 0.96)], [0.07, 0.04, 0.01], *[(10, 9), (3, 5), (2, 3)][lod], ridge=0.2 if lod == 0 else 0)
    return m


WADER_PARTS = [('body', None, (0.0, 0.0, 0.40)), ('rear', 'body', (-0.32, 0.0, 0.36)), ('tail', 'rear', (-1.14, 0.0, 0.21)), ('neck', 'body', (0.80, 0.0, 0.48)), ('head', 'neck', (1.08, 0.0, 0.62)),
               ('ffl_up', 'body', (0.52, -0.30, 0.30)), ('ffl_low', 'ffl_up', (0.60, -0.48, 0.10)), ('ffr_up', 'body', (0.52, 0.30, 0.30)), ('ffr_low', 'ffr_up', (0.60, 0.48, 0.10)),
               ('crest', 'rear', (-0.3, 0.0, 0.6)), ('tusk', 'head', (1.48, 0.0, 0.50)), ('horn_a', 'head', (1.20, 0.0, 0.76))]


FAMILIES = {
    'grazer': dict(build=grazer, parts=GRAZER_PARTS, tex=512, regions=make_regions(1.6, 1.3), kind='grazer', name='Plains grazer', size='large',
                   options=['mane', 'horn_a', 'horn_b', 'crest', 'tusk'], groups={'crest': ['crest', 'crest_n']}, landmarks={'muzzle': [2.14, 0.0, 1.44]},
                   budget=[12000, 1500, 400], dims={'shoulder': 1.7}),
    'strider': dict(build=strider, parts=STRIDER_PARTS, tex=512, regions=make_regions(1.0, 1.18, stripe_f=7), kind='grazer', name='Long-legged browser', size='medium',
                    options=['mane', 'horn_a', 'horn_b', 'crest'], groups={'crest': ['crest_n']}, landmarks={'muzzle': [1.42, 0.0, 1.89]}, budget=[7000, 1000, 300], dims={'shoulder': 1.4}),
    'skitter': dict(build=skitter, parts=SKITTER_PARTS, tex=256, regions=make_regions(0.5, 0.38, stripe_f=4, spot_f=2.5, chitin=True), kind='runner', name='Six-legged runner', size='small',
                    options=['horn_a', 'crest'], groups={}, landmarks={'muzzle': [0.50, 0.0, 0.28]}, budget=[4000, 700, 200], dims={'shoulder': 0.5}),
    'glider': dict(build=glider, parts=GLIDER_PARTS, tex=256, regions=make_regions(0.6, 0.0, stripe_f=3, spot_f=3), kind='flier', name='Glider', size='medium',
                   options=['crest', 'streamers'], groups={}, landmarks={'muzzle': [0.74, 0.0, 0.03]}, budget=[4000, 700, 200], dims={'span': 3.24}, ground=False),
    'wader': dict(build=wader, parts=WADER_PARTS, tex=512, regions=make_regions(1.2, 0.4), kind='swimmer', name='Shore wader', size='large',
                  options=['crest', 'tusk', 'horn_a'], groups={}, landmarks={'muzzle': [1.58, 0.0, 0.50]}, budget=[7000, 1000, 300], dims={'length': 2.8}),
}


def main(names):
    for fam in names:
        F = FAMILIES[fam]
        cid = f'wild-{fam}'
        meshes = [F['build'](lod) for lod in (0, 1, 2)]
        header = {'id': cid, 'name': F['name'], 'kind': F['kind'], 'family': fam, 'size': F['size'], 'options': F['options'], 'optionParts': {o: F['groups'].get(o, [o]) for o in F['options']},
                  'landmarks': F['landmarks'], 'dimensions': F['dims']}
        counts, bounds = write_creature(os.path.join(ROOT, cid), cid, meshes, header, F['parts'], MATERIALS, F['regions'], F['tex'], ground=F.get('ground', True))
        opt = {p for o in F['options'] for p in header['optionParts'][o]}
        base = [m.tris([p for p, _, _ in F['parts'] if p not in opt]) for m in meshes]
        print(cid, 'triangles (all options):', counts, 'without options:', base, 'budget:', F['budget'], 'bounds', bounds)


if __name__ == '__main__':  # (nyxar_fauna.py takes its legs and plates from here)
    main(sys.argv[1:] or list(FAMILIES))
