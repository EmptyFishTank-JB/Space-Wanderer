"""The settlement's control tower (a station exterior module), high detail. Built in the settlement's own frame (src/flight/models.js baseMesh:
x along its north, y across, z up; the old tower's box stood at x 0..18, y -9..9 from z 0.3, its cab to z 84.3 and its beacon to 92.3), so it
replaces the hand-coded tower where it stood, and nothing else of the settlement moves.

Concept followed: assets/concepts/stations/surface/canyon-spaceport/canyon-spaceport-view.jpg (the cream octagonal control tower with a banded
shaft, a corbelled gallery, a glazed cab with a roof of dishes and a mast, a lattice mast beside it), its colors; ideas, not a copy.
"""
import math, sys, os
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from hdlib import Builder
import numpy as np

CONFIG = {
    'id': 'control-tower', 'name': 'Control tower', 'atlas': [512, 256, 128], 'lodPx': [110, 28, 0],
    'size': {'length': 92, 'span': 30, 'height': 92},
    'bounds': None,
    'paint': {'ao_distance': 9.0, 'ao_samples': 24, 'soot': []},
}
CX, CY, Z0 = 9.0, 0.0, 0.3     # the old tower's footprint middle and its foot

def octa(r, rot=math.pi / 8, n=8, cx=CX, cy=CY):
    return [(cx + r * math.cos(rot + 2 * math.pi * i / n), cy + r * math.sin(rot + 2 * math.pi * i / n)) for i in range(n)]

def build(B, lod):
    d = [1.0, 0.5, 0.0][lod]
    sand, sand2, trim, orange, dark = (214, 200, 172), (198, 184, 156), (130, 128, 124), (214, 118, 48), (56, 56, 60)
    B.mat('conc', sand, .8, 0, style='hull', cell=(5.5, 3.6), seed=31, vary=.10, grime=.30, line=.12)
    B.mat('conc2', sand2, .8, 0, style='hull', cell=(4.0, 2.6), seed=33, vary=.12, grime=.34, line=.12)
    B.mat('trim', trim, .6, .2, style='hull', cell=(3.2, 2.2), seed=35, vary=.14, grime=.3, line=.1)
    B.mat('orange', orange, .6, 0, style='hull', cell=(3.0, 1.6), seed=37, vary=.1, grime=.2, line=.1)
    B.mat('dark', dark, .5, .4, style='hull', cell=(1.6, 1.2), seed=39, vary=.2, grime=.4, line=.08)
    B.mat('glass', (70, 110, 130), .1, 0, kind='glass', tex=False)
    B.mat('win', (255, 214, 150), .3, 0, kind='lamp', tex=False)
    B.mat('beacon', (255, 80, 70), .3, 0, kind='lamp', tag='beacon', tex=False)
    B.mat('redlamp', (255, 70, 60), .3, 0, kind='lamp', tag='glow', tex=False)
    B.mat('floodlamp', (255, 244, 214), .3, 0, kind='lamp', tex=False)
    B.part('cab'); B.part('mast')
    n8 = 8
    # ───── plinth: an octagonal footing with buttresses, a door and a ramp ─────
    B.prism(octa(13.2), Z0, Z0 + 3.2, 'trim', cap_bottom=False, top_ring=octa(12.2))
    B.prism(octa(12.2), Z0 + 3.2, Z0 + 4.4, 'conc2', top_ring=octa(9.6), cap_bottom=False)
    if d >= 1:
        for k in range(8):
            a = math.pi / 8 + 2 * math.pi * k / 8
            B.box(CX + 11.4 * math.cos(a), CY + 11.4 * math.sin(a), Z0 + 3.0, 2.2, 3.0, 6.0, 'conc2', bevel=0.12, rot_z=a)
    # the door: a frame and a dark opening toward -y, a ramp down to the apron
    B.box(CX, CY - 12.7, Z0 + 2.0, 5.2, 1.0, 4.0, 'dark', bevel=0.0 if lod == 2 else 0.1)
    B.box(CX, CY - 12.4, Z0 + 2.1, 4.0, .5, 3.4, 'win')
    if lod < 2:
        B.box(CX, CY - 15.0, Z0 + .5, 7.0, 5.0, 1.0, 'trim', taper=(1, .6))
    # ───── the shaft: octagonal, tapering, banded ─────
    zs = [Z0 + 4.4, Z0 + 20, Z0 + 38, Z0 + 56, Z0 + 64]
    rs = [9.2, 8.4, 7.6, 6.9, 6.6]
    for k in range(4):
        B.prism(octa(rs[k]), zs[k], zs[k + 1], 'conc' if k % 2 == 0 else 'conc2', cap_bottom=False, cap_top=False, top_ring=octa(rs[k + 1]))
    # the faces' ribs and the bands between lifts
    if d >= 1:
        for k in range(8):
            a = 2 * math.pi * k / 8
            for z0, z1, r0, r1 in zip(zs, zs[1:], rs, rs[1:]):
                rr = (r0 + r1) / 2 * math.cos(math.pi / 8) + .12
                B.box(CX + rr * math.cos(a), CY + rr * math.sin(a), (z0 + z1) / 2, .5, .7, z1 - z0, 'trim', bevel=0.06, rot_z=a)
    for z, r in ((zs[1], rs[1]), (zs[2], rs[2]), (zs[3], rs[3])):
        B.prism(octa(r + .35), z - .5, z + .5, 'orange' if z != zs[2] else 'trim', cap_bottom=True, cap_top=True)
    # windows: a lit slit on every other face, every lift
    for k in range(4 if lod < 2 else 0):
        a = math.pi / 8 + 2 * math.pi * (2 * k) / 8
        for z0, z1, r0, r1 in zip(zs, zs[1:], rs, rs[1:]):
            rr = (r0 + r1) / 2 * math.cos(math.pi / 8) + .1
            for dz in ((-3, 3) if lod == 0 else (0,)):
                B.box(CX + rr * math.cos(a), CY + rr * math.sin(a), (z0 + z1) / 2 + dz, .25, 2.4, 1.6, 'win', rot_z=a)
    # ───── the gallery: a corbelled ring and its rail, the balcony at mid height ─────
    B.prism(octa(6.6), zs[4], zs[4] + 1.6, 'trim', cap_bottom=False, top_ring=octa(10.0))
    B.prism(octa(10.0), zs[4] + 1.6, zs[4] + 6.0, 'conc', cap_bottom=False, cap_top=False)
    B.prism(octa(10.0), zs[4] + 6.0, zs[4] + 6.8, 'trim', top_ring=octa(10.6), cap_bottom=False)
    if d >= 1:
        for k in range(16):
            a = 2 * math.pi * k / 16
            B.box(CX + 10.9 * math.cos(a), CY + 10.9 * math.sin(a), zs[4] + 7.5, .16, .16, 1.4, 'dark')
        B.prism(octa(10.9), zs[4] + 8.2, zs[4] + 8.4, 'dark')
    B.prism(octa(7.8), zs[2] - 6, zs[2] - 5.4, 'trim')
    # ───── the cab: slanted glass all round, mullions, a roof with its parapet ─────
    cz0 = zs[4] + 6.8
    B.prism(octa(10.6), cz0, cz0 + 1.2, 'dark', cap_bottom=False, top_ring=octa(10.6))
    ring0, ring1 = octa(10.4, rot=0.0), octa(11.8, rot=0.0)
    B.prism(ring0, cz0 + 1.2, cz0 + 8.8, 'glass', 'cab', cap_bottom=False, cap_top=False, top_ring=ring1)
    for k in range(8 if lod < 2 else 0):
        a = 2 * math.pi * k / 8
        B.cyl((CX + 10.4 * math.cos(a), CY + 10.4 * math.sin(a), cz0 + 1.2), (CX + 11.8 * math.cos(a), CY + 11.8 * math.sin(a), cz0 + 8.8), .16, .16, 5, 'dark', 'cab', cap0=False, cap1=False)
    if d >= 1:
        for z in (cz0 + 4.0,):
            B.prism(octa(11.1, rot=0.0), z, z + .2, 'dark')
        for k in range(8):   # consoles' lit glow behind the glass
            a = 2 * math.pi * (k + .5) / 8
            B.box(CX + 8.0 * math.cos(a), CY + 8.0 * math.sin(a), cz0 + 2.4, 2.2, 1.0, .7, 'win', rot_z=a)
    B.prism(octa(12.2, rot=0.0), cz0 + 8.8, cz0 + 10.0, 'trim', cap_bottom=True, top_ring=octa(12.6, rot=0.0))
    B.prism(octa(12.6, rot=0.0), cz0 + 10.0, cz0 + 11.0, 'conc2', cap_bottom=False, top_ring=octa(7.0, rot=0.0))
    # ───── the roof: mast, dishes, a radar, floodlamps, the beacon ─────
    rz = cz0 + 11.0
    B.cyl((CX, CY, rz), (CX, CY, rz + 9.0), .7, .35, 8 if lod < 2 else 4, 'trim', 'mast')
    B.cyl((CX, CY, rz + 9.0), (CX, CY, rz + 12.0), .12, .08, 5, 'dark', 'mast')
    B.box(CX, CY, rz + 12.4, .5, .5, .5, 'beacon', 'mast')
    if lod < 2:
        for (ox, oy, h, r) in ((-3.2, 2.8, 2.6, 1.5), (3.0, -2.8, 2.0, 1.2), (-2.4, -3.0, 1.2, 1.0)):
            B.cyl((CX + ox, CY + oy, rz - .2), (CX + ox, CY + oy, rz + h), .2, .2, 6, 'dark', 'mast')
            B.cyl((CX + ox, CY + oy, rz + h), (CX + ox + r * .3, CY + oy, rz + h + .4), .15, r, 12 if lod == 0 else 8, 'conc', 'mast')
        B.box(CX + 0, CY + 3.6, rz + 5.0, 1.8, .3, 5.0, 'dark', 'mast')   # a radar blade
        for k in range(4):
            a = math.pi / 4 + k * math.pi / 2
            B.box(CX + 4.6 * math.cos(a), CY + 4.6 * math.sin(a), rz + .5, .5, .5, 1.0, 'floodlamp')
    if d >= 1:
        for k in range(8):   # a ring of arms and lamps under the roof edge
            a = 2 * math.pi * k / 8
            B.box(CX + 12.7 * math.cos(a), CY + 12.7 * math.sin(a), cz0 + 9.6, .7, 1.4, .5, 'floodlamp', rot_z=a)
        for k in range(8):
            a = math.pi / 8 + 2 * math.pi * k / 8
            B.box(CX + 12.9 * math.cos(a), CY + 12.9 * math.sin(a), cz0 + 10.5, .3, 1.6, .3, 'dark', rot_z=a)
    # ───── a lattice mast beside it (the concept's), with cross braces and a red lamp ─────
    mx, my, mh = CX + 20.0, CY + 9.0, 36.0
    legs = [(mx + s * 1.6, my + t * 1.6) for s in (-1, 1) for t in (-1, 1)]
    top = [(mx + s * .6, my + t * .6) for s in (-1, 1) for t in (-1, 1)]
    for (a, b) in zip(legs, top):
        B.cyl((a[0], a[1], Z0), (b[0], b[1], Z0 + mh), .14, .09, 5 if lod else 6, 'dark', 'mast', cap0=False, cap1=False)
    for k in range(0, (7 if lod == 0 else 3 if lod == 1 else 0)):
        z = Z0 + k * mh / 7
        w0, w1 = 1.6 - k * (1.0 / 7), 1.6 - (k + 1) * (1.0 / 7)
        B.cyl((mx - w0, my - w0, z), (mx + w1, my - w1, z + mh / 7), .06, .06, 4, 'dark', 'mast', cap0=False, cap1=False)
        B.cyl((mx + w0, my + w0, z), (mx - w1, my + w1, z + mh / 7), .06, .06, 4, 'dark', 'mast', cap0=False, cap1=False)
    B.box(mx, my, Z0 + mh + .4, .5, .5, .5, 'redlamp', 'mast')
    # a pair of tanks and a small shed at the foot (the concept's), outside the tower's ring
    if lod < 2:
        for (tx, ty) in ((-9.0, -17.0), (-9.0, -22.0)):
            B.cyl((tx, ty, Z0), (tx, ty, Z0 + 5.0), 2.2, 2.2, 12 if lod == 0 else 6, 'conc2')
            B.cyl((tx, ty, Z0 + 5.0), (tx, ty, Z0 + 6.4), 2.2, .6, 12 if lod == 0 else 6, 'trim')
        B.box(CX + 20.0, CY - 12.0, Z0 + 2.0, 8.0, 6.0, 4.0, 'conc2', bevel=0.15 if d else 0)
        B.box(CX + 20.0, CY - 12.0, Z0 + 4.1, 8.4, 6.4, .3, 'trim')
    # ───── attach points ─────
    B.add_attach('beacon', id='top', p=[CX, CY, rz + 12.4], tag='beacon')
    B.add_attach('lights', id='mast', p=[mx, my, Z0 + mh + .4], tag='glow')
    B.add_attach('dock', id='door', p=[CX, CY - 12.9, Z0 + 2.0], note='the foot door, toward -y')
    B.add_attach('eye', id='cab', p=[CX, CY, cz0 + 3.0], note='the controllers\' eye height')

def decals(lod):
    def bands(out, P, N, matid, filled):
        z = P[..., 2]
        side = (np.abs(N[..., 2]) < 0.5) & filled & (matid <= 1)
        stripe = side & (((z - 0.3) % 18.0) < 0.9) & (z < 80)
        out[stripe] = np.array([214, 118, 48], np.float32) * 0.9
        # a dark number panel and an airlock stripe near the foot
        foot = side & (z < 4.4) & (np.mod(P[..., 0] + P[..., 1], 2.4) < 1.2)
        out[foot] = out[foot] * 0.8
    return [bands]
