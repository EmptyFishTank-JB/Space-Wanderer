"""Space Wanderer: the drum station's hull at the high-detail bar (drum3, 2026-12-20). Called by drumlib.build_hull.

Concept files followed (assets/concepts/ships/): station-orbital-drum-001.webp to -004.webp: the segmented hull of chamfered armor plates with dark ribs and
orange trim, the heavy armored rim, the front plate round the slot with its radial structure, the radial back wall with the hub and the engine cluster.

What it builds (game frame, meters; LOD 0 the full thing, 1 the big forms only, 2 the silhouette; LODs 1 and 2 take their color from LOD 0's atlas, hdlib.transfer):
  the eight sides    layered plates with thickness and beveled edges (large plate, inset sub-panels, hatches, louvers, equipment, clamp sockets, vents, domes, floodlights),
                     lit window strips with frames, orange armor bands with hazard edging, conduits in the seams, radiator banks with fins, lattice masts with the beacons, dishes
  the sixteen        the same plate language on the trapezoids, window strips, vents
  chamfers
  the framing        heavy beveled girders along every edge of the chamfered cube (the eight axial edges, sixteen hips, sixteen rim edges, sixteen plate edges) in blocks
                     with flanges, hazard ends and conduits; corner nodes with RCS thruster blocks
  the front plate    a deep armored rim, eight heavy radial buttresses, recessed panel rings, the slot's frame with its lamp pockets and hazard stripes, light housings,
                     guidance light bars, the name strip
  the back plate     a reactor face: the hub and the engine cluster, radial trusses, maintenance gantries with railings, heat-exchanger banks, a service docking port, the
                     interface flange the other station kinds plug into
"""
import math
from drumlib import *

# The station's local frame is the MIRROR of the model's frame (src/flight/world3d.js stationFrame: f x r = u, right-handed, so a model with +Y starboard shows its starboard on
# the viewer's left): the build is turned over in Y on export (drum.py CONFIG paint mirror_y, hdlib bake_lod), which is what makes the stenciled name read left to right. The
# slot's lamps are the game's (drumlamps.js: green +Y, red -Y of the station's frame), so the lenses on the hull are built swapped here and the export puts them right.
LENS_PLUS, LENS_MINUS = 'lens_r', 'lens_g'

# ───────── frames and solids ─────────
def frame(B, o, e2, n):
    """A Surf at o whose heights run along n and whose v along e2 (made square to n); u is e2 x n."""
    n = norm(n); e2 = norm(sub(e2, mul(n, dot(e2, n))))
    return Surf(B, o, e2, n)

def offset_poly(poly, d):
    """A convex counterclockwise polygon with every edge moved in by d, the same vertex count (mitered)."""
    n = len(poly); out = []
    for i in range(n):
        p0, p1, p2 = poly[i - 1], poly[i], poly[(i + 1) % n]
        e1 = (p1[0] - p0[0], p1[1] - p0[1]); l1 = math.hypot(*e1) or 1.0
        e2 = (p2[0] - p1[0], p2[1] - p1[1]); l2 = math.hypot(*e2) or 1.0
        n1 = (-e1[1] / l1, e1[0] / l1); n2 = (-e2[1] / l2, e2[0] / l2)
        k = d / max(0.25, 1 + n1[0] * n2[0] + n1[1] * n2[1])
        out.append((p1[0] + (n1[0] + n2[0]) * k, p1[1] + (n1[1] + n2[1]) * k))
    return out

def frust(S, poly, h0, h1, b, mat, part='hull', top=None, wear=True):
    """A plate with thickness and a beveled edge: the polygon's footprint at h0, a top at h1 moved in by b (the slope is the bevel)."""
    poly = S._ccw(poly)
    if len(poly) < 3 or abs(area(poly)) < 1.0: return
    m = min(math.hypot(poly[(i + 1) % len(poly)][0] - poly[i][0], poly[(i + 1) % len(poly)][1] - poly[i][1]) for i in range(len(poly)))
    b = min(b, m * .3, math.sqrt(abs(area(poly))) * .3)
    tp = offset_poly(poly, b) if b > 1e-3 else poly
    lo = [S.pt(u, v, h0) for u, v in poly]; hi = [S.pt(u, v, h1) for u, v in tp]
    S.B.wear = 1 if wear else 0
    for i in range(len(poly)):
        j = (i + 1) % len(poly)
        S.B.poly([lo[i], lo[j], hi[j], hi[i]], mat, part)
    S.B.wear = 0
    S.B.poly(hi, top or mat, part)

def frust_rect(S, u0, u1, v0, v1, h0, h1, b, mat, part='hull', top=None, wear=True):
    frust(S, [(u0, v0), (u1, v0), (u1, v1), (u0, v1)], h0, h1, b, mat, part, top, wear)

def block(B, c, ax, half, b, mat, part='hull', top=None, up=2):
    """A beveled block: center c, orthonormal axes ax = (a0, a1, a2), half sizes; the top is the +a2 face, the sides slope in by b on the top and the whole thing stands
    on its footprint. (The bottom is left open: it sits on something.)"""
    a0, a1, a2 = ax
    S = Surf(B, lin((c, 1), (a2, -half[2])), a1, a2)   # e1 = a1 x a2: use u along e1
    e1 = S.e1
    # re-express the half sizes along e1 and e2 (= a1)
    hu = abs(dot(e1, a0)) * half[0] + abs(dot(e1, a1)) * half[1] + abs(dot(e1, a2)) * half[2]
    frust_rect(S, -hu, hu, -half[1], half[1], 0, 2 * half[2], b, mat, part, top)

def rbox(B, c, a_u, a_v, a_h, hu, hv, hh, b, mat, part='hull', top=None, floor=False):
    """A beveled box on its own frame: u along a_u, v along a_v, heights along a_h (right-handed a_u x a_v = a_h); c the middle of the bottom."""
    S = Surf(B, c, a_v, a_h)
    frust_rect(S, -hu, hu, -hv, hv, 0, hh, b, mat, part, top)
    return S

def cyl_ring(B, c, ax, r0, r1, length, segs, mat, part, cap=True):
    B.cyl(c, lin((c, 1), (ax, length)), r0, r1, segs, mat, part, cap0=False, cap1=cap)

def dome(B, c, n, r, segs, rings, mat, part):
    """A half sphere on c, its pole along n."""
    ref = (0.0, 0.0, 1.0) if abs(n[2]) < .9 else (1.0, 0.0, 0.0)
    u = norm(cross(n, ref)); v = cross(n, u)
    def P(t, a): return lin((c, 1), (n, r * math.sin(t)), (u, r * math.cos(t) * math.cos(a)), (v, r * math.cos(t) * math.sin(a)))
    for i in range(rings):
        t0, t1 = i * (math.pi / 2) / rings, (i + 1) * (math.pi / 2) / rings
        for s in range(segs):
            a0, a1 = s * 2 * math.pi / segs, (s + 1) * 2 * math.pi / segs
            if i == rings - 1: B.poly([P(t0, a0), P(t0, a1), P(t1, 0)], mat, part)
            else: B.poly([P(t0, a0), P(t0, a1), P(t1, a1), P(t1, a0)], mat, part)

def bowl(B, c, n, r, depth, segs, rings, mat, part, back=None):
    """A dish: a paraboloid bowl opening along n (its inside faces n), with a thin shell behind."""
    ref = (0.0, 0.0, 1.0) if abs(n[2]) < .9 else (1.0, 0.0, 0.0)
    u = norm(cross(n, ref)); v = cross(n, u)
    def P(s, a, th=0.0): return lin((c, 1), (n, depth * s * s - th), (u, r * s * math.cos(a)), (v, r * s * math.sin(a)))
    for i in range(rings):
        s0, s1 = i / rings, (i + 1) / rings
        for k in range(segs):
            a0, a1 = k * 2 * math.pi / segs, (k + 1) * 2 * math.pi / segs
            if i == 0: B.poly([P(s0, a0), P(s1, a0), P(s1, a1)], mat, part); B.poly([P(s0, a1, 1.2), P(s1, a1, 1.2), P(s1, a0, 1.2)], back or mat, part)
            else:
                B.poly([P(s0, a0), P(s1, a0), P(s1, a1), P(s0, a1)], mat, part)
                B.poly([P(s0, a1, 1.2), P(s1, a1, 1.2), P(s1, a0, 1.2), P(s0, a0, 1.2)], back or mat, part)
    for k in range(segs):                                     # the rim's thickness
        a0, a1 = k * 2 * math.pi / segs, (k + 1) * 2 * math.pi / segs
        B.poly([P(1, a1), P(1, a0), P(1, a0, 1.2), P(1, a1, 1.2)], 'steel', part)

def lattice_mast(B, S, mu, mv, H, det, beacon_attach=None):
    """A triangulated mast of four legs and braces on a plate, with platforms, a cross-arm and a beacon block at the top."""
    w0, w1 = 7.0, 2.6
    lv = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    def leg_pt(k, h): w = w0 + (w1 - w0) * h / H; return S.pt(mu + lv[k][0] * w, mv + lv[k][1] * w, h)
    for k in range(4):
        B.cyl(leg_pt(k, 0), leg_pt(k, H), .8, .6, 4, 'steel', 'masts', cap0=False, cap1=False)
    lev = [H * i / 6 for i in range(7)]
    for i in range(6):
        for k in range(4):
            a, b2 = k, (k + 1) % 4
            B.cyl(leg_pt(a, lev[i]), leg_pt(b2, lev[i + 1]), .4, .4, 3, 'steel', 'masts', cap0=False, cap1=False)
    for h in (lev[2], lev[4], H):
        w = w0 + (w1 - w0) * h / H + 1.6
        frust_rect(S, mu - w, mu + w, mv - w, mv + w, h, h + 1.2, .5, 'hull_d', 'masts')
    # a cross-arm with two antenna blades and the beacon block
    frust_rect(S, mu - 15, mu + 15, mv - .9, mv + .9, H * .72, H * .72 + 1.8, .4, 'steel', 'masts')
    frust_rect(S, mu - .9, mu + .9, mv - 12, mv + 12, H * .6, H * .6 + 1.8, .4, 'steel', 'masts')
    B.cyl(S.pt(mu, mv, H + 1.2), S.pt(mu, mv, H + 7), .7, .4, 4, 'steel', 'masts')
    frust_rect(S, mu - 2.6, mu + 2.6, mv - 2.6, mv + 2.6, H + 1.2, H + 7.5, 1.0, 'beacon', 'masts')

def bed(S, us, vs, gap, margin, region, mat, part):
    """The bed under a grid of plates, only where it can be seen: strips in the seams between the plates and along the borders (a plate stands on its own footprint, so the
    bed under it is never seen and gets no texels). us, vs: the grid's lines (the first and last are the borders); region: half-planes (a, b, c) of the surface's outline."""
    def put(u0, u1, v0, v1):
        poly = [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]
        for a, b, c in region:
            poly = clip(poly, a, b, c)
            if len(poly) < 3: return
        S.poly(poly, 0, mat, part)
    uo = [us[0]] + [None] * (len(us) - 2) + [us[-1]]
    ub = [(us[0] - 1, us[0] + gap / 2 + margin + .6)] + [(us[i] - gap / 2 - .6, us[i] + gap / 2 + .6) for i in range(1, len(us) - 1)] + [(us[-1] - gap / 2 - margin - .6, us[-1] + 1)]
    vb = [(vs[0] - 1, vs[0] + gap / 2 + margin + .6)] + [(vs[j] - gap / 2 - .6, vs[j] + gap / 2 + .6) for j in range(1, len(vs) - 1)] + [(vs[-1] - gap / 2 - margin - .6, vs[-1] + 1)]
    for (a0, a1) in ub: put(a0, a1, vs[0] - 1, vs[-1] + 1)
    for (b0, b1) in vb:
        for (a0, a1), (c0, c1) in zip(ub, ub[1:]): put(a1, c0, b0, b1)

# ───────── what goes on a plate (a rectangle in a surface's u, v) ─────────
def window_row(S, u0, u1, vc, h, n, hv, det, seed):
    """A strip of lit windows with frames and mullions across [u0, u1] at v = vc: each a dark frame, the lit pane, a bar."""
    w = (u1 - u0) / n
    for q in range(n):
        a, b = u0 + q * w + 2.0, u0 + (q + 1) * w - 2.0
        frust_rect(S, a, b, vc - hv, vc + hv, h, h + 1.4, .7, 'dark', 'windows')
        lit = hsel(seed, q) > .13
        S.quad(a + 1.4, b - 1.4, vc - hv + 1.4, vc + hv - 1.4, h + 1.45, 'win' if lit else 'glass', 'windows')
        if det == 2 and (b - a) > 9:
            S.quad((a + b) / 2 - .35, (a + b) / 2 + .35, vc - hv + 1.4, vc + hv - 1.4, h + 1.5, 'dark', 'windows')

def louvers(S, u0, u1, v0, v1, h, n, mat_slat='hull_d'):
    frust_rect(S, u0, u1, v0, v1, h, h + .5, .4, 'dark', 'sides')
    d = (v1 - v0) / n
    for s in range(n):
        frust_rect(S, u0 + 1.2, u1 - 1.2, v0 + s * d + .6, v0 + (s + 1) * d - .9, h + .5, h + 1.9, .5, mat_slat, 'sides')

def hatch(S, uc, vc, hu, hv, h, mat, hazard=True):
    frust_rect(S, uc - hu, uc + hu, vc - hv, vc + hv, h, h + .8, .5, 'hull_d', 'sides')
    frust_rect(S, uc - hu + 2, uc + hu - 2, vc - hv + 2, vc + hv - 2, h + .8, h + 1.4, .5, mat, 'sides')
    if hazard:
        for e in (-1, 1):
            n = max(2, int(hu * 2 / 4))
            for s in range(0, n, 2):
                a = uc - hu + 2 + s * (hu * 2 - 4) / n; b = uc - hu + 2 + (s + 1) * (hu * 2 - 4) / n
                S.quad(a, b, vc + e * (hv - 1.6) - .7, vc + e * (hv - 1.6) + .7, h + 1.45, 'hazard', 'sides')
    S.quad(uc - 2, uc + 2, vc - .5, vc + .5, h + 1.5, 'steel', 'sides')    # the handle

def clamp_socket(S, uc, vc, r, h, det):
    """A docking-clamp socket: an octagonal collar, a dark throat, four lugs."""
    ring = [(uc + r * math.cos(a), vc + r * math.sin(a)) for a in [math.pi / 8 + k * math.pi / 4 for k in range(8)]]
    frust(S, ring, h, h + 3.2, 1.6, 'steel', 'sides')
    inner = [(uc + r * .62 * math.cos(a), vc + r * .62 * math.sin(a)) for a in [math.pi / 8 + k * math.pi / 4 for k in range(8)]]
    S.poly(inner, h + 3.25, 'dark', 'sides')
    for k in range(4):
        a = k * math.pi / 2
        frust_rect(S, uc + (r * .86) * math.cos(a) - 2, uc + (r * .86) * math.cos(a) + 2, vc + (r * .86) * math.sin(a) - 2, vc + (r * .86) * math.sin(a) + 2, h + 3.2, h + 5, .6, 'hazard' if k % 2 else 'orange', 'sides')

def cowl(S, uc, vc, hu, hv, h, det):
    """A heat vent: a raised cowl with slits and a rim."""
    frust_rect(S, uc - hu, uc + hu, vc - hv, vc + hv, h, h + 3.0, 1.2, 'hull_g', 'sides')
    for s in range(5):
        v = vc - hv + 3 + s * (2 * hv - 6) / 4.0
        S.quad(uc - hu + 3, uc + hu - 3, v - .6, v + .6, h + 3.05, 'dark', 'sides')
    frust_rect(S, uc - hu * .25, uc + hu * .25, vc - hv * .25, vc + hv * .25, h + 3.0, h + 4.6, .6, 'steel', 'sides')

def equipment(S, uc, vc, hu, hv, h, r):
    """A tank on a cradle and a box with a pipe."""
    frust_rect(S, uc - hu, uc - hu * .1, vc - hv * .6, vc + hv * .6, h, h + 4 + r * 4, 1.0, 'steel', 'sides')
    B = S.B
    B.cyl(S.pt(uc + hu * .35, vc - hv * .55, h + 3.2), S.pt(uc + hu * .35, vc + hv * .55, h + 3.2), 3.0, 3.0, 8, 'hull_w', 'sides')
    frust_rect(S, uc + hu * .1, uc + hu * .6, vc - hv * .7, vc + hv * .7, h, h + 1.6, .5, 'hull_d', 'sides')

def floodlight(S, uc, vc, h, mat='flood'):
    frust_rect(S, uc - 2.5, uc + 2.5, vc - 2.5, vc + 2.5, h, h + 3.5, .8, 'steel', 'sides')
    S.quad(uc - 1.6, uc + 1.6, vc - 1.6, vc + 1.6, h + 3.55, mat, 'sides')

def subpanels(S, u0, u1, v0, v1, h, nu, nv, rn, k, i, j):
    """A grid of raised sub-panels on a plate."""
    gu, gv = (u1 - u0) / nu, (v1 - v0) / nv
    for a in range(nu):
        for b in range(nv):
            r = hsel(k, i, j, a, b, 3)
            frust_rect(S, u0 + a * gu + .7, u0 + (a + 1) * gu - .7, v0 + b * gv + .7, v0 + (b + 1) * gv - .7, h, h + .55 + .35 * r, .3, 'hull_w' if r < .5 else 'hull_g', 'sides')

def plate_greebles(S, k, i, j, u0, u1, v0, v1, h, det, face):
    """The detail on a large plate [u0, u1] x [v0, v1] whose top is at h: sub-panels, hatches, louvers, equipment, sockets, vents, floods, domes. By the plate's hash."""
    uc, vc = (u0 + u1) / 2, (v0 + v1) / 2; hu, hv = (u1 - u0) / 2, (v1 - v0) / 2
    r = hsel(k, i, j, 2)
    B = S.B
    # the plate's own second layer, a step in from the rim (a large plate, then a smaller one on it)
    inset = 5.5
    frust_rect(S, u0 + inset, u1 - inset, v0 + inset, v1 - inset, h, h + .7, .5, 'hull_g' if r > .5 else 'hull_w', 'sides')
    h2 = h + .7
    for cu, cv in ((u0 + 3, v0 + 3), (u1 - 3, v0 + 3), (u1 - 3, v1 - 3), (u0 + 3, v1 - 3)):      # the corner bolt blocks
        frust_rect(S, cu - 1.4, cu + 1.4, cv - 1.4, cv + 1.4, h, h + 1.0, .4, 'steel', 'sides')
    if r < .25:
        subpanels(S, u0 + inset + 3, u1 - inset - 3, v0 + inset + 3, v1 - inset - 3, h2, 3, 3, r, k, i, j)
    elif r < .40:
        louvers(S, uc - hu * .55, uc + hu * .55, vc - hv * .4, vc + hv * .4, h2, 9)
        hatch(S, uc, v0 + inset + 9, hu * .35, 7, h2, 'hull_w')
    elif r < .55:
        for q in range(2): equipment(S, uc - hu * .45 + q * hu * .9, vc, hu * .4, hv * .55, h2, hsel(k, i, j, 10 + q))
        cowl(S, uc, v0 + inset + 12, 12, 8, h2, det)
    elif r < .67:
        hatch(S, uc, vc, hu * .6, hv * .5, h2, 'hull_w')
        floodlight(S, uc - hu * .6, vc + hv * .62, h2); floodlight(S, uc + hu * .6, vc + hv * .62, h2)
    elif r < .76:
        clamp_socket(S, uc, vc, min(hu, hv) * .42, h2, det)
        subpanels(S, u0 + inset + 3, u1 - inset - 3, v0 + inset + 2, v0 + inset + 28, h2, 4, 1, r, k, i, j)
    elif r < .85:
        cowl(S, uc - hu * .35, vc, hu * .28, hv * .35, h2, det); cowl(S, uc + hu * .35, vc, hu * .28, hv * .35, h2, det)
        hatch(S, uc, v0 + inset + 12, hu * .3, 6, h2, 'hull_w', hazard=False)
    elif r < .93:
        dome(B, S.pt(uc, vc, h2), S.n, 14.0, 12, 3, 'hull_w', 'sides')
        frust_rect(S, uc - 18, uc + 18, vc - 18, vc + 18, h2, h2 + 2.0, .8, 'steel', 'sides')
        dome(B, S.pt(uc, vc, h2 + 2.0), S.n, 11.0, 12, 3, 'glass', 'sides')
    else:
        subpanels(S, u0 + inset + 3, uc - 3, v0 + inset + 3, v1 - inset - 3, h2, 2, 4, r, k, i, j)
        louvers(S, uc + 4, u1 - inset - 3, vc - hv * .5, vc + hv * .5, h2, 7)
    # every plate: a conduit along its lower seam edge with brackets, and a stenciled-panel mark (the paint adds the number)
    B.cyl(S.pt(u0 + 12, v0 + 2.6, h + 1.0), S.pt(u1 - 12, v0 + 2.6, h + 1.0), 0.9, 0.9, 6, 'steel', 'sides', cap0=False, cap1=False)
    for q in range(4):
        uq = u0 + 20 + q * (u1 - u0 - 40) / 3.0
        frust_rect(S, uq - 1.1, uq + 1.1, v0 + 1.3, v0 + 3.9, h, h + 1.9, .3, 'hull_d', 'sides')

# ───────── the sides ─────────
def build_sides(B, det, attach):
    U, V = SIDE / 2, PLATE
    nu, nv, gap = 6, 8, 6.0
    us = [-U + 2 * U * i / nu for i in range(nu + 1)]
    vs = [-V + 2 * V * j / nv for j in range(nv + 1)]
    for k in range(8):
        d = face_dir(k); S = side_surf(B, k)
        if det == 0: S.quad(-U, U, -V, V, 0, 'hull_d', 'sides'); continue
        bed(S, us, vs, gap, 17.0, [(1, 0, U + 1), (-1, 0, U + 1), (0, 1, V + 1), (0, -1, V + 1)], 'hull_d', 'sides')
        for i in range(nu):
            for j in range(nv):
                u0, u1, v0, v1 = us[i] + gap / 2, us[i + 1] - gap / 2, vs[j] + gap / 2, vs[j + 1] - gap / 2
                if i == 0: u0 += 17                                     # leave the girder's seat
                if i == nu - 1: u1 -= 17
                h = hsel(k, i, j, 1)
                mat = 'hull_w' if h < .55 else 'hull_g' if h < .85 else 'orange'
                corridor = det == 2 and k in (0, 1, 2) and i in (2, 3)        # plain plates, the stencil's field (the paint, drumdecals.py)
                if corridor: mat = 'hull_w'
                frust_rect(S, u0, u1, v0, v1, 0, 3.2, 1.4, mat, 'sides')
                if corridor:
                    for cu, cv in ((u0 + 3, v0 + 3), (u1 - 3, v0 + 3), (u1 - 3, v1 - 3), (u0 + 3, v1 - 3)):
                        frust_rect(S, cu - 1.4, cu + 1.4, cv - 1.4, cv + 1.4, 3.2, 4.2, .4, 'steel', 'sides')
                    continue
                if j in (2, 5):                                         # a row of lit windows
                    window_row(S, u0 + 10, u1 - 10, (v0 + v1) / 2, 3.2, 4 if det == 2 else 1, 5.5, det, hsel(k, i, j, 7) * 1000)
                    if det == 2:
                        frust_rect(S, u0 + 5, u1 - 5, (v0 + v1) / 2 - 11, (v0 + v1) / 2 + 11, 3.2, 3.8, .5, 'hull_g' if h < .5 else 'hull_w', 'sides')
                        hatch(S, (u0 + u1) / 2, v0 + 16, 14, 5, 3.8, 'hull_w', hazard=False)
                elif det == 2:
                    plate_greebles(S, k, i, j, u0, u1, v0, v1, 3.2, det, d)
        for j in (2, 6):                                                # orange armor bands along two gutters, with hazard edging
            v = vs[j]
            frust_rect(S, -U + 8, U - 8, v - 3.2, v + 3.2, 0, 4.6 if det == 2 else 4.2, 1.4, 'orange', 'trim')
            if det == 2:
                n = 36
                for e in (-1, 1):
                    for s in range(n):
                        a = -U + 12 + s * (2 * U - 24) / n
                        S.quad(a, a + (2 * U - 24) / n * .5, v + e * 2.5 - .5, v + e * 2.5 + .5, 4.65, 'hazard', 'trim')
        # conduits in the long gutters (between the plates), with clamps
        for i in (1, 3, 5):
            u = us[i]
            B.cyl(S.pt(u + 1.2, -V + 14, 1.0), S.pt(u + 1.2, V - 14, 1.0), 1.3, 1.3, 6 if det == 2 else 4, 'steel', 'trim', cap0=False, cap1=False)
            if det == 2:
                for q in range(12):
                    v = -V + 40 + q * (2 * V - 80) / 11.0
                    frust_rect(S, u - 1.4, u + 3.8, v - 1.5, v + 1.5, 0, 2.7, .5, 'hull_d', 'trim')
        if det < 2: pass
        # radiator banks (the odd sides) with a manifold, masts with beacons (the even), dishes on three
        if k % 2 == 1:
            nf = 14 if det == 2 else 3
            for f in range(nf):
                frust_rect(S, -150 + f * (300.0 / nf), -150 + f * (300.0 / nf) + (300.0 / nf) * .45, -262, -168, 3.2, 38, .5 if det == 2 else .2, 'rad', 'radiators')
            frust_rect(S, -158, 158, -266, -164, 3.2, 8, 2.0, 'hull_d', 'radiators')
            if det == 2:
                for e in (-1, 1): B.cyl(S.pt(-150, -215 + e * 40, 10), S.pt(150, -215 + e * 40, 10), 2.2, 2.2, 8, 'steel', 'radiators')
                for f in range(0, 15, 2):
                    frust_rect(S, -150 + f * (300.0 / 14), -150 + f * (300.0 / 14) + 5, -266, -164, 38, 40, .6, 'hull_d', 'radiators')
        else:
            mu, mv = 90 + 60 * hsel(k, 41), 120 * (hsel(k, 42) - .5)
            if det == 2:
                lattice_mast(B, S, mu, mv, 78.0, det)
            else:
                B.cyl(S.pt(mu, mv, 3), S.pt(mu, mv, 78), 4.5, 2.0, 4, 'steel', 'masts')
                frust_rect(S, mu - 2.6, mu + 2.6, mv - 2.6, mv + 2.6, 78, 84.5, 1.0, 'beacon', 'masts')
            if attach: B.add_attach('beacons', id=f'mast_{k}', p=list(S.pt(mu, mv, 82)))
        if k in (1, 4, 6):
            for q, (du, dv) in enumerate(((-170, 260), (170, 300))):
                p0 = S.pt(du, dv, 3.2); p1 = S.pt(du, dv, 16.0)
                B.cyl(p0, p1, 3.4, 3.0, 8 if det == 2 else 4, 'steel', 'dishes')
                tilt = norm(lin((d, 1), ((0, 0, 1) if k != 6 else (0, 0, -1), .55), ((1, 0, 0), .35 * (1 if q else -1))))
                tip = lin((p1, 1), (tilt, 9.0))
                B.cyl(p1, tip, 3.0, 4.5, 6, 'hull_d', 'dishes', cap0=False, cap1=False)
                bowl(B, tip, tilt, 18.0, 5.5, 14 if det == 2 else 8, 3 if det == 2 else 2, 'rad', 'dishes', 'hull_w')
                if det == 2:
                    for s in range(3):
                        a = s * 2 * math.pi / 3
                        ref = (0.0, 0.0, 1.0) if abs(tilt[2]) < .9 else (1.0, 0.0, 0.0)
                        uu = norm(cross(tilt, ref)); vv = cross(tilt, uu)
                        B.cyl(lin((tip, 1), (uu, 17 * math.cos(a)), (vv, 17 * math.sin(a)), (tilt, 5.5)), lin((tip, 1), (tilt, 14.0)), .35, .35, 3, 'steel', 'dishes', cap0=False, cap1=False)
                    B.cyl(lin((tip, 1), (tilt, 13.5)), lin((tip, 1), (tilt, 16.5)), 1.4, 2.4, 6, 'dark', 'dishes')
                if attach: B.add_attach('dishes', id=f'dish_{k}_{q}', p=list(tip), d=list(tilt))

# ───────── the chamfers ─────────
def build_chamfers(B, det):
    U = SIDE / 2; slant = RIM * math.sqrt(2); uplate = PLATE * math.tan(math.pi / 8)
    for front in (True, False):
        for k in range(8):
            C = chamfer_surf(B, k, front)
            tz = [(-U, 0), (U, 0), (uplate, slant), (-uplate, slant)]
            if det == 0: C.poly(tz, 0, 'hull_d', 'chamfer'); continue
            reg = halfplanes(tz)
            nu, nv = (5, 4) if det == 2 else (3, 2)
            us = [-U + 2 * U * i / nu for i in range(nu + 1)]
            vs = [slant * j / nv for j in range(nv + 1)]
            gap = 5.0
            bed(C, us, vs, gap, 9.0, reg, 'hull_d', 'chamfer')
            for i in range(nu):
                for j in range(nv):
                    cell = [(us[i] + gap / 2, vs[j] + gap / 2), (us[i + 1] - gap / 2, vs[j] + gap / 2), (us[i + 1] - gap / 2, vs[j + 1] - gap / 2), (us[i] + gap / 2, vs[j + 1] - gap / 2)]
                    for a, b, c in reg:
                        cell = clip(cell, a, b, c - 9.0)
                        if len(cell) < 3: break
                    if len(cell) < 3 or abs(area(cell)) < 30: continue
                    h = hsel(k, i, j, 5 if front else 6)
                    mat = 'hull_w' if h < .55 else 'hull_g'
                    frust(C, cell, 0, 2.8, 1.2, mat, 'chamfer')
                    if det < 2: continue
                    u0 = min(p[0] for p in cell); u1 = max(p[0] for p in cell); v0 = min(p[1] for p in cell); v1 = max(p[1] for p in cell)
                    rect = [(u0 + 6, v0 + 6), (u1 - 6, v0 + 6), (u1 - 6, v1 - 6), (u0 + 6, v1 - 6)]
                    full = all(a * q[0] + b * q[1] <= c - 9.0 for a, b, c in reg for q in rect)
                    u0, u1, v0, v1 = u0 + 6, u1 - 6, v0 + 6, v1 - 6
                    r = hsel(k, i, j, 8 if front else 9)
                    if j in (1, 3) and full:
                        window_row(C, u0 + 8, u1 - 8, (v0 + v1) / 2, 2.8, 3, 4.5, det, r * 1000)
                    elif full and r < .35:
                        subpanels(C, u0 + 5, u1 - 5, v0 + 5, v1 - 5, 2.8, 3, 2, r, k, i, j)
                    elif full and r < .55:
                        louvers(C, (u0 + u1) / 2 - 22, (u0 + u1) / 2 + 22, (v0 + v1) / 2 - 12, (v0 + v1) / 2 + 12, 2.8, 7)
                    elif full and r < .62:
                        hatch(C, (u0 + u1) / 2, (v0 + v1) / 2, 20, 11, 2.8, 'hull_w')
                    elif full and r < .72:
                        cowl(C, (u0 + u1) / 2, (v0 + v1) / 2, 14, 9, 2.8, det)
                    elif full and r < .8:
                        floodlight(C, (u0 + u1) / 2 - 12, (v0 + v1) / 2, 2.8); floodlight(C, (u0 + u1) / 2 + 12, (v0 + v1) / 2, 2.8)
                    if full:
                        frust_rect(C, u0 + 4, u1 - 4, v0 + 4, v1 - 4, 2.8, 3.4, .4, 'hull_g' if mat == 'hull_w' else 'hull_w', 'chamfer')
                        B.cyl(C.pt(u0 + 8, v0 + 2.3, 3.4), C.pt(u1 - 8, v0 + 2.3, 3.4), .6, .6, 5, 'steel', 'chamfer', cap0=False, cap1=False)

# ───────── the framing: girders along every edge, corner nodes with thrusters ─────────
def girder(B, p0, p1, up, width, h0, h1, bevel, pitch, det, part='trim', flange=4):
    """A heavy beveled girder from p0 to p1 in blocks of ~pitch: its width across, standing from h0 to h1 along `up`, hazard ends and flanges, conduits alongside."""
    L = math.sqrt(dot(sub(p1, p0), sub(p1, p0))); d = norm(sub(p1, p0))
    S = frame(B, p0, d, up)
    n = max(1, int(round(L / pitch))) if det == 2 else max(1, int(round(L / (pitch * 5)))) if det == 1 else 1
    seg = L / n; gp = 1.6 if det == 2 else 0.0
    for s in range(n):
        v0, v1 = s * seg + gp / 2, (s + 1) * seg - gp / 2
        fl = det == 2 and s % flange == 0
        frust_rect(S, -width / 2, width / 2, v0, v1, h0, h1, bevel, 'orange', part)
        if det == 2:
            frust_rect(S, -width * .3, width * .3, v0 + 3, v1 - 3, h1, h1 + 2.4, .8, 'hull_d' if s % 2 else 'orange', part)
            if s % flange == flange - 1:                             # a hazard stripe on the block's top end
                S.quad(-width * .3, width * .3, v1 - 3.4, v1 - 1.6, h1 + 2.45, 'hazard', part)
            if fl:                                                    # a flange: a wider ring round the girder
                frust_rect(S, -width * .62, width * .62, v0 - gp / 2 + seg * .42, v0 - gp / 2 + seg * .58, h0, h1 + 1.2, .8, 'hull_g', part)
            # a conduit either side, with its bracket
        if det == 2 and s % 2 == 0:
            for e in (-1, 1):
                B.cyl(S.pt(e * (width / 2 + 2.0), v0, h0 + 2.2), S.pt(e * (width / 2 + 2.0), v1 + seg, h0 + 2.2), 1.0, 1.0, 5, 'steel', part, cap0=False, cap1=False)
    return S

def corner_node(B, c, a_u, a_v, a_h, det, thrust):
    """A corner node: a beveled block with a step on it, and (thrust) an RCS block of four nozzles."""
    if det == 0: return
    rbox(B, lin((c, 1), (a_h, -6)), a_u, a_v, a_h, 22, 22, 22, 5, 'orange', 'trim')
    if det < 2: return
    rbox(B, lin((c, 1), (a_h, 14)), a_u, a_v, a_h, 14, 14, 6, 2, 'hull_d', 'trim')
    if thrust:
        for e in (-1, 1):
            for ax in (a_u, a_v):
                base = lin((c, 1), (ax, e * 23), (a_h, 5))
                B.cyl(base, lin((base, 1), (ax, e * 5.5)), 3.0, 4.6, 8, 'dark', 'trim', cap0=False, cap1=True)
                B.cyl(lin((base, 1), (ax, e * 5.5)), lin((base, 1), (ax, e * 5.8)), 3.8, 3.8, 8, 'nozzle', 'trim')

def build_framing(B, det):
    s2 = math.sqrt(.5)
    # the eight axial edges
    for k in range(8):
        a = (k + .5) * math.pi / 4
        dirn = (0.0, math.cos(a), math.sin(a))
        p0 = (-PLATE, dirn[1] * (R_OUT - 5), dirn[2] * (R_OUT - 5)); p1 = (PLATE, dirn[1] * (R_OUT - 5), dirn[2] * (R_OUT - 5))
        girder(B, add(p0, (22, 0, 0)), add(p1, (-22, 0, 0)), dirn, 30.0, 0, 13.0, 3.5, 40.0, det)
    for front in (True, False):
        sx = 1.0 if front else -1.0
        for k in range(8):
            a = (k + .5) * math.pi / 4; dirn = (0.0, math.cos(a), math.sin(a)); tan = (0.0, -math.sin(a), math.cos(a))
            p0 = (sx * (HALF_L - RIM), dirn[1] * R_OUT, dirn[2] * R_OUT)
            rp = PLATE / math.cos(math.pi / 8)
            p1 = (sx * HALF_L, dirn[1] * rp, dirn[2] * rp)
            dd = norm(sub(p1, p0)); upv = norm(lin((dirn, 1), ((sx, 0, 0), 1)))
            # the hip: from node to node
            girder(B, add(p0, mul(dd, 26)), sub(p1, mul(dd, 26)), upv, 28.0, -4, 11.0, 3.2, 38.0, det)
            # the rim edge across the side face (between the axial girders k-1 and k, at u in [-U, U] of side k) and the plate edge across the plate's octagon side k
            d0 = face_dir(k); t0 = (0.0, -d0[2], d0[1]); U = SIDE / 2
            c0 = (sx * (HALF_L - RIM), d0[1] * A_OUT, d0[2] * A_OUT)
            up_r = norm(lin((d0, 1.7071), ((sx, 0, 0), .7071)))
            girder(B, lin((c0, 1), (t0, -U + 26), (d0, -3)), lin((c0, 1), (t0, U - 26), (d0, -3)), up_r, 26.0, 0, 11.0, 3.0, 38.0, det)
            cp = (sx * HALF_L, d0[1] * PLATE, d0[2] * PLATE); hw = PLATE * math.tan(math.pi / 8)
            up_p = norm(lin(((sx, 0, 0), 1.7071), (d0, .7071)))
            girder(B, lin((cp, 1), (t0, -hw + 26), (d0, -2)), lin((cp, 1), (t0, hw - 26), (d0, -2)), up_p, 26.0, 0, 11.0, 3.0, 38.0, det)
            # the nodes: the rim-hip junction (with its thruster block) and the plate corner
            node_up = norm(lin((dirn, 1), ((sx, 0, 0), .6)))
            corner_node(B, p0, tan, norm(cross(node_up, tan)), node_up, det, True)
            pn_up = norm(lin(((sx, 0, 0), 1), (dirn, .6)))
            corner_node(B, p1, tan, norm(cross(pn_up, tan)), pn_up, det, det == 2 and k % 2 == 0)

# ───────── the front plate ─────────
def polar_cell(S, r0, r1, a0, a1):
    return [(r0 * math.cos(a0), r0 * math.sin(a0)), (r1 * math.cos(a0), r1 * math.sin(a0)), (r1 * math.cos(a1), r1 * math.sin(a1)), (r0 * math.cos(a1), r0 * math.sin(a1))]

def build_front(B, lod, attach):
    det = 2 - lod
    S = Surf(B, (HALF_L, 0.0, 0.0), (0.0, 0.0, 1.0), (1.0, 0.0, 0.0))           # u = y, v = z
    hw, hh = SLOT_W / 2, SLOT_H / 2; FW = 14.0
    octa = regular(8, PLATE, 0.0)
    hp = halfplanes(octa)
    base = octa
    top = clip(base, 0, -1, -hh); bot = clip(base, 0, 1, -hh)
    lef = clip(clip(clip(base, -1, 0, -hw), 0, 1, hh), 0, -1, hh); rig = clip(clip(clip(base, 1, 0, -hw), 0, 1, hh), 0, -1, hh)
    for poly in (top, bot, lef, rig): S.poly(poly, 0, 'hull_d', 'front')
    if det == 0: return
    # the deep armored rim: eight trapezoid slabs round the plate's edge, in two steps, and the recessed panel rings inside it
    RIMW = 44.0
    rim_in = offset_poly(octa, RIMW); rim_a = offset_poly(octa, 20.0); rim_b = offset_poly(octa, 40.0)
    for k in range(8):
        i0, i1 = k, (k + 1) % 8
        frust(S, [(octa[i0][0] * .965, octa[i0][1] * .965), (octa[i1][0] * .965, octa[i1][1] * .965), rim_in[i1], rim_in[i0]], 0, 11.0, 3.0, 'hull_g', 'front')
        if det == 2:
            frust(S, [rim_a[i0], rim_a[i1], rim_b[i1], rim_b[i0]], 11.0, 19.0, 2.6, 'orange', 'front')
            for q in range(1, 6):                                   # lamp pods along the rim
                f = q / 6.0
                pu = (rim_a[i0][0] * (1 - f) + rim_a[i1][0] * f) * .985; pv = (rim_a[i0][1] * (1 - f) + rim_a[i1][1] * f) * .985
                frust_rect(S, pu - 6, pu + 6, pv - 6, pv + 6, 19.0, 22.5, 1.2, 'steel', 'front')
                S.quad(pu - 3.5, pu + 3.5, pv - 3.5, pv + 3.5, 22.55, 'flood', 'front')
    # panel rings: sectors between radii, hash-colored, gaps showing the dark bed
    rings = [(135, 205, 16), (205, 275, 16), (275, 350, 24), (350, 425, 32), (425, 500, 32)] if det == 2 else [(135, 270, 8), (270, 400, 16), (400, 500, 16)]
    BUTT = [k * math.pi / 4 + math.pi / 8 for k in range(8)]
    for ri, (r0, r1, n) in enumerate(rings):
        for s in range(n):
            a0, a1 = s * 2 * math.pi / n, (s + 1) * 2 * math.pi / n
            am = (a0 + a1) / 2
            if any(abs(((am - b + math.pi) % (2 * math.pi)) - math.pi) < 0.115 + 24.0 / ((r0 + r1) / 2) * .5 for b in BUTT) and r0 >= 200: continue
            cell = polar_cell(S, r0 + 2.5, r1 - 2.5, a0 + 2.5 / r1, a1 - 2.5 / r1)
            for a, b, c in hp:
                cell = clip(cell, a, b, c - RIMW - 4)
                if len(cell) < 3: break
            if len(cell) < 3 or abs(area(cell)) < 40: continue
            # (the slot's rectangle and its frame stay clear: the rings start outside it)
            h = hsel(ri, s, 77)
            mat = 'hull_w' if h < .5 else 'hull_g'
            frust(S, cell, 0, 3.0 + (ri % 2) * .6, 1.2, mat, 'front')
            if det == 2 and len(cell) == 4:
                uc = sum(p[0] for p in cell) / 4; vc = sum(p[1] for p in cell) / 4
                ang = math.atan2(vc, uc)
                if ri >= 1 and h > .15:
                    rad_, arc_ = (r1 - r0) / 2 - 11, (r0 + r1) / 2 * (a1 - a0) / 2 - 11
                    if rad_ > 6 and arc_ > 6:
                        S2 = Surf(B, S.pt(uc, vc, 3.0 + (ri % 2) * .6), (0.0, math.cos(ang), math.sin(ang)), (1.0, 0.0, 0.0))
                        hz = hsel(ri, s, 5)
                        if hz < .3: louvers(S2, -arc_ * .8, arc_ * .8, -rad_ * .7, rad_ * .7, 0.6, 6)
                        elif hz < .5: hatch(S2, 0, 0, arc_ * .6, rad_ * .55, 0.6, 'hull_w')
                        elif hz < .65: cowl(S2, 0, 0, arc_ * .45, rad_ * .45, 0.6, det)
                        elif hz < .8: equipment(S2, 0, 0, arc_ * .7, rad_ * .6, 0.6, .5)
                tu, tv = -math.sin(ang), math.cos(ang); ru, rv = math.cos(ang), math.sin(ang)
                rad = (r1 - r0) / 2 - 8; arc = (r0 + r1) / 2 * (a1 - a0) / 2 - 8
                if arc > 5 and rad > 5:
                    pts = [(uc + ru * (-rad) + tu * (-arc), vc + rv * (-rad) + tv * (-arc)), (uc + ru * rad + tu * (-arc), vc + rv * rad + tv * (-arc)), (uc + ru * rad + tu * arc, vc + rv * rad + tv * arc), (uc + ru * (-rad) + tu * arc, vc + rv * (-rad) + tv * arc)]
                    frust(S, pts, 3.0 + (ri % 2) * .6, 3.9 + (ri % 2) * .6, .6, 'hull_g' if mat == 'hull_w' else 'hull_w', 'front')
                    if h > .8:
                        S.quad(uc - 2.5, uc + 2.5, vc - 2.5, vc + 2.5, 4.6, 'hazard', 'front')
    if det == 2:                                              # the rings' seams: low ribs in the gaps between the rings
        for rr, mat in ((205, 'rib'), (275, 'rib'), (350, 'orange'), (425, 'rib')):
            for s_ in range(40):
                a0, a1 = s_ * 2 * math.pi / 40 + .004, (s_ + 1) * 2 * math.pi / 40 - .004
                frust(S, polar_cell(S, rr - 1.2, rr + 1.2, a0, a1), 0, 1.7, .5, mat, 'front')
    # the heavy radial buttresses: wedge prisms from the inner ring to the rim, climbing as they go out
    for ba in BUTT:
        ru = (math.cos(ba), math.sin(ba)); tu = (-math.sin(ba), math.cos(ba))
        r_in, r_out = 215.0, 515.0
        w_in, w_out = 18.0, 31.0; h_in, h_out = 9.0, 27.0
        def P(r, t, h): return S.pt(ru[0] * r + tu[0] * t, ru[1] * r + tu[1] * t, h)
        def wedge(w0, w1, h0, h1, mat, topmat=None, bev=3.0):
            # a prism with a sloped top: the foot r_in..r_out, the top rising h0 -> h1, a bevel on both flanks (faces wound away from a point inside)
            ins = P((r_in + r_out) / 2, 0, h_in * .3)
            for sg in (-1, 1):
                B.wear = 1
                B.poly_out([P(r_in, sg * w0, 0), P(r_out, sg * w1, 0), P(r_out, sg * (w1 - bev), h1), P(r_in, sg * (w0 - bev * .6), h0)], ins, mat, 'front')
                B.wear = 0
            B.poly_out([P(r_in, -(w0 - bev * .6), h0), P(r_in, (w0 - bev * .6), h0), P(r_out, (w1 - bev), h1), P(r_out, -(w1 - bev), h1)], ins, topmat or mat, 'front')
            B.poly_out([P(r_in, -w0, 0), P(r_in, w0, 0), P(r_in, w0 - bev * .6, h0), P(r_in, -(w0 - bev * .6), h0)], ins, mat, 'front')
            B.poly_out([P(r_out, -w1, 0), P(r_out, w1, 0), P(r_out, w1 - bev, h1), P(r_out, -(w1 - bev), h1)], ins, mat, 'front')
        wedge(w_in, w_out, h_in, h_out, 'hull_g', 'orange')
        if det == 2:
            # ribs across the buttress's top, a step and a conduit along each flank
            for q in range(1, 9):
                f = q / 9.0; r = r_in + (r_out - r_in) * f; hh_ = h_in + (h_out - h_in) * f
                wq = (w_in + (w_out - w_in) * f) - 4
                frust(S, [(ru[0] * (r - 1.6) + tu[0] * (-wq), ru[1] * (r - 1.6) + tu[1] * (-wq)), (ru[0] * (r + 1.6) + tu[0] * (-wq), ru[1] * (r + 1.6) + tu[1] * (-wq)), (ru[0] * (r + 1.6) + tu[0] * wq, ru[1] * (r + 1.6) + tu[1] * wq), (ru[0] * (r - 1.6) + tu[0] * wq, ru[1] * (r - 1.6) + tu[1] * wq)], hh_ - .5, hh_ + 2.4, .6, 'hull_d', 'front')
            for sg in (-1, 1):
                B.cyl(P(r_in + 8, sg * (w_in + 6), 3.0), P(r_out - 8, sg * (w_out + 7), 3.0), 1.4, 1.4, 6, 'steel', 'front', cap0=False, cap1=False)
            # a lamp pod at the buttress's foot
    # the slot's frame: layered, heavy, with lamp pockets (the game's lamps sit in them), hazard stripes on the lower lip and the sides
    FH = 10.0 if det == 2 else 6.0
    zs = [-hh + 6 + i * ((SLOT_H - 12) / 4) for i in range(5)]
    frust_rect(S, -hw - FW, hw + FW, hh, hh + FW, 0, FH, 2.2, 'trim', 'slot')
    frust_rect(S, -hw - FW, hw + FW, -hh - FW, -hh, 0, FH, 2.2, 'trim', 'slot')
    for sg in (-1, 1):
        u_in, u_out = (hw, hw + FW) if sg > 0 else (-hw - FW, -hw)
        bars = [(-hh, zs[0] - 5.5)] + [(zs[i] + 5.5, zs[i + 1] - 5.5) for i in range(4)] + [(zs[4] + 5.5, hh)]
        for (z0, z1) in bars: frust_rect(S, u_in, u_out, z0, z1, 0, FH, 1.4, 'trim', 'slot')
        for z in zs:
            S.quad(u_in + 2.2, u_out - 2.2, z - 5.0, z + 5.0, .25, 'dark', 'slot')
            frust_rect(S, u_in + 1.0, u_in + 2.2, z - 5.5, z + 5.5, 0, 2.4, .3, 'steel', 'slot'); frust_rect(S, u_out - 2.2, u_out - 1.0, z - 5.5, z + 5.5, 0, 2.4, .3, 'steel', 'slot')
    if det == 2:
        for (u0, u1, v0, v1) in ((-hw - FW - 9, hw + FW + 9, hh + FW, hh + FW + 9), (-hw - FW - 9, hw + FW + 9, -hh - FW - 9, -hh - FW), (-hw - FW - 9, -hw - FW, -hh - FW, hh + FW), (hw + FW, hw + FW + 9, -hh - FW, hh + FW)):
            frust_rect(S, u0, u1, v0, v1, 0, 5.0, 1.8, 'orange', 'slot')
        for i in range(-9, 10):                                   # hazard chevrons along the lower lip and on top of the frame
            S.quad(i * 12 - 3.2, i * 12 + 3.2, -hh - FW + 2.5, -hh - 2.5, FH + .05, 'hazard' if i % 2 else 'dark', 'slot')
            S.quad(i * 12 - 3.2, i * 12 + 3.2, hh + 2.5, hh + FW - 2.5, FH + .05, 'hazard' if i % 2 == 0 else 'dark', 'slot')
        # the approach-light housings at the four corners: heavy boxes with a lens, green to port (+y), red to starboard (-y)
        for (uu, vv, lens) in ((hw + FW + 26, hh + 4, LENS_PLUS), (hw + FW + 26, -hh - 4, LENS_PLUS), (-hw - FW - 26, hh + 4, LENS_MINUS), (-hw - FW - 26, -hh - 4, LENS_MINUS)):
            frust_rect(S, uu - 10, uu + 10, vv - 10, vv + 10, 0, 12.0, 2.6, 'steel', 'slot')
            frust_rect(S, uu - 7, uu + 7, vv - 7, vv + 7, 12.0, 14.0, 1.0, 'hull_d', 'slot')
            S.quad(uu - 4.5, uu + 4.5, vv - 4.5, vv + 4.5, 14.1, lens, 'slot')
        # the guidance light bars: either side of the slot along the long axis, and one below it; a dark housing with lit segments
        def lightbar(u0, u1, v0, v1, mat, along_u):
            frust_rect(S, u0, u1, v0, v1, 0, 3.4, 1.0, 'dark', 'slot')
            n = 8
            for q in range(n):
                if along_u: S.quad(u0 + 2 + q * (u1 - u0 - 4) / n + 1.2, u0 + 2 + (q + 1) * (u1 - u0 - 4) / n - 1.2, v0 + 1.1, v1 - 1.1, 3.45, mat, 'slot')
                else: S.quad(u0 + 1.1, u1 - 1.1, v0 + 2 + q * (v1 - v0 - 4) / n + 1.2, v0 + 2 + (q + 1) * (v1 - v0 - 4) / n - 1.2, 3.45, mat, 'slot')
        for sg in (-1, 1):
            m = LENS_PLUS if sg > 0 else LENS_MINUS
            lightbar(sg * (hw + FW + 62) - (0 if sg > 0 else 78), sg * (hw + FW + 62) + (78 if sg > 0 else 0), -3.0, 3.0, m, True)
        lightbar(-3.0, 3.0, -hh - FW - 105, -hh - FW - 26, 'winblue', False)
        # the name strip over the slot: a row of lit panels in a frame
        frust_rect(S, -195, 195, hh + FW + 34, hh + FW + 52, 0, 2.4, .8, 'dark', 'windows')
        for i in range(-6, 7): S.quad(i * 30 - 9, i * 30 + 9, hh + FW + 38, hh + FW + 48, 2.45, 'winblue', 'windows')
        # floodlight housings round the slot, and a row of sensor boxes under the rim
        for (uu, vv) in ((-hw - 62, hh + 62), (hw + 62, hh + 62), (-hw - 62, -hh - 62), (hw + 62, -hh - 62), (-hw - 150, 0), (hw + 150, 0)):
            frust_rect(S, uu - 9, uu + 9, vv - 9, vv + 9, 0, 9, 1.8, 'steel', 'slot')
            frust_rect(S, uu - 6, uu + 6, vv - 6, vv + 6, 9, 10.5, .8, 'hull_d', 'slot')
            S.quad(uu - 4.6, uu + 4.6, vv - 4.6, vv + 4.6, 10.55, 'flood', 'slot')

# ───────── the back plate ─────────
def build_back(B, lod, attach):
    det = 2 - lod
    xb = -HALF_L
    S = Surf(B, (xb, 0.0, 0.0), (0.0, 0.0, 1.0), (-1.0, 0.0, 0.0))            # u = -y, v = z; heights run aft
    octa = regular(8, PLATE, 0.0)
    S.poly(octa, 0, 'hull_d', 'back')
    if det == 0: return
    hp = halfplanes(octa)
    # armored rim like the front's, lighter
    RIMW = 36.0
    rim_in = offset_poly(octa, RIMW)
    for k in range(8):
        i0, i1 = k, (k + 1) % 8
        frust(S, [(octa[i0][0] * .965, octa[i0][1] * .965), (octa[i1][0] * .965, octa[i1][1] * .965), rim_in[i1], rim_in[i0]], 0, 12.0, 3.6, 'hull_g', 'back')
    # the interface flange the other station kinds plug into (a shaft or cylinder up to 300 m across): a ring of lugs and bolts at r 310
    for q in range(24):
        a = q * math.pi / 12; r = 318.0
        rbox(B, S.pt(r * math.cos(a), r * math.sin(a), 0), S.e1, S.e2, S.n, 14, 9, 6, 1.6, 'orange' if q % 2 else 'hull_d', 'back')
    if attach: B.add_attach('mounts', id='aft_interface', p=[xb, 0, 0], r=310.0, d=[-1, 0, 0])
    # panel rings (r 330 to 500) in sectors, radial trusses between them
    rings = [(335, 405, 24), (405, 480, 32)] if det == 2 else [(335, 480, 16)]
    for ri, (r0, r1, n) in enumerate(rings):
        for s in range(n):
            a0, a1 = s * 2 * math.pi / n, (s + 1) * 2 * math.pi / n
            cell = polar_cell(S, r0 + 2.5, r1 - 2.5, a0 + 2.5 / r1, a1 - 2.5 / r1)
            for a, b, c in hp:
                cell = clip(cell, a, b, c - RIMW - 3)
                if len(cell) < 3: break
            if len(cell) < 3 or abs(area(cell)) < 40: continue
            frust(S, cell, 0, 3.0, 1.2, 'hull_w' if hsel(ri, s, 88) < .5 else 'hull_g', 'back')
    # the hub: a collar with a ribbed housing, the reactor core (a lit blue ring) and the engine cluster
    segs = 28 if det == 2 else 12
    B.cyl((xb, 0, 0), (xb - 40, 0, 0), 160, 140, segs, 'hull_g', 'engines')
    B.cyl((xb - 40, 0, 0), (xb - 75, 0, 0), 140, 120, segs, 'hull_d', 'engines')
    B.cyl((xb - 75, 0, 0), (xb - 110, 0, 0), 120, 100, segs, 'hull_g', 'engines')
    if det == 2:
        for q in range(12):
            a = q * math.pi / 6
        for q in range(16):                                        # the housing's ribs
            a = q * math.pi / 8
            B.cyl((xb - 40, 130 * math.cos(a), 130 * math.sin(a)), (xb - 108, 94 * math.cos(a), 94 * math.sin(a)), 3.0, 3.0, 4, 'steel', 'engines', cap0=False, cap1=False)
        B.cyl((xb - 110, 0, 0), (xb - 118, 0, 0), 76, 76, 28, 'winblue', 'engines')           # the lit core
        B.cyl((xb - 118, 0, 0), (xb - 124, 0, 0), 60, 40, 28, 'dark', 'engines')
    for q in range(4):
        a = math.pi / 4 + q * math.pi / 2; yy, zz = 260 * math.cos(a), 260 * math.sin(a)
        sg = 20 if det == 2 else 10
        B.cyl((xb, yy, zz), (xb - 30, yy, zz), 62, 58, sg, 'hull_g', 'engines')
        B.cyl((xb - 30, yy, zz), (xb - 150, yy, zz), 52, 46, sg, 'hull_w', 'engines')
        B.cyl((xb - 150, yy, zz), (xb - 180, yy, zz), 46, 60, sg, 'hull_d', 'engines')
        B.cyl((xb - 180, yy, zz), (xb - 183, yy, zz), 54, 54, sg, 'nozzle', 'engines')
        if det == 2:
            for rr in (60, 90, 120):                                # the cooling bands round the barrel
                B.cyl((xb - rr, yy, zz), (xb - rr - 8, yy, zz), 56, 56, sg, 'orange', 'engines')
            for g in range(8):                                        # the gimbal struts
                ga = g * math.pi / 4
                B.cyl((xb - 30, yy + 62 * math.cos(ga), zz + 62 * math.sin(ga)), (xb - 70, yy + 54 * math.cos(ga), zz + 54 * math.sin(ga)), 2.4, 2.4, 4, 'steel', 'engines', cap0=False, cap1=False)
        if attach: B.add_attach('thrusters', id=f'eng_{q}', p=[xb - 183, yy, zz], d=[-1, 0, 0], r=52)
    # radial trusses from the hub's flange to the rim: two chords and cross braces, 22 m off the plate, with a maintenance gantry (grating and railings) along each
    for q in range(8):
        a = q * math.pi / 4 + math.pi / 8
        ru = (math.cos(a), math.sin(a)); tu = (-math.sin(a), math.cos(a))
        def P(r, t, h): return B_pt(S, ru, tu, r, t, h)
        r0, r1 = 165.0, 500.0
        for t in (-7, 7):
            for hh_ in (10, 26):
                B.cyl(P(r0, t, hh_), P(r1, t, hh_), 1.4, 1.4, 5 if det == 2 else 4, 'steel', 'back', cap0=False, cap1=False)
        nbr = 12 if det == 2 else 4
        for i in range(nbr):
            ra, rb = r0 + (r1 - r0) * i / nbr, r0 + (r1 - r0) * (i + 1) / nbr
            for t in (-7, 7): B.cyl(P(ra, t, 10 if i % 2 else 26), P(rb, t, 26 if i % 2 else 10), .9, .9, 4, 'steel', 'back', cap0=False, cap1=False)
            if i % 2 == 0: B.cyl(P(ra, -7, 18), P(ra, 7, 18), .9, .9, 4, 'steel', 'back', cap0=False, cap1=False)
        if det == 2:
            # the gantry: a walkway of grating 6 m off the center, with railings and posts
            for i in range(0, 9):
                r = r0 + 30 + i * (r1 - r0 - 80) / 8.0
                B.cyl(P(r, 20, 0), P(r, 20, 12), .7, .7, 4, 'steel', 'back', cap0=False, cap1=False)
                B.cyl(P(r, 33, 0), P(r, 33, 12), .7, .7, 4, 'steel', 'back', cap0=False, cap1=False)
            for t in (20, 33): B.cyl(P(r0 + 30, t, 12), P(r1 - 50, t, 12), .6, .6, 4, 'steel', 'back', cap0=False, cap1=False)
            B.cyl(P(r0 + 30, 20, 6), P(r1 - 50, 20, 6), .5, .5, 4, 'steel', 'back', cap0=False, cap1=False)
            walk = [P(r0 + 30, 20, 0.6), P(r1 - 50, 20, 0.6), P(r1 - 50, 33, 0.6), P(r0 + 30, 33, 0.6)]
            B.poly(walk, 'deck', 'back'); B.poly(list(reversed(walk)), 'deck', 'back')
    # heat exchangers: four banks of fins standing off the plate between the trusses, with a header pipe and a frame
    for q in range(4):
        a = q * math.pi / 2
        d0 = (0.0, math.cos(a), math.sin(a)); t0 = (0.0, -math.sin(a), math.cos(a))
        nf = 9 if det == 2 else 4
        for f in range(nf):
            c0 = lin(((xb - 8 - f * 17, 0, 0), 1), (d0, 405))
            rb = Surf(B, lin(((xb - 6 - f * 17, 0, 0), 1), (d0, 262)), d0, (-1.0, 0, 0))
            frust_rect(rb, -62, 62, 0, 270, 0, 3.4, .5, 'rad', 'radiators')
        # the frame and the header pipes
        for e in (-1, 1):
            B.cyl(lin(((xb - 2, 0, 0), 1), (d0, 262), (t0, e * 62)), lin(((xb - 2 - 17 * nf, 0, 0), 1), (d0, 262), (t0, e * 62)), 2.6, 2.6, 6, 'steel', 'radiators')
            B.cyl(lin(((xb - 2, 0, 0), 1), (d0, 532), (t0, e * 62)), lin(((xb - 2 - 17 * nf, 0, 0), 1), (d0, 532), (t0, e * 62)), 2.6, 2.6, 6, 'steel', 'radiators')
        B.cyl(lin(((xb - 2 - 17 * nf, 0, 0), 1), (d0, 262), (t0, -62)), lin(((xb - 2 - 17 * nf, 0, 0), 1), (d0, 532), (t0, -62)), 2.2, 2.2, 5, 'orange', 'radiators')
        B.cyl(lin(((xb - 2 - 17 * nf, 0, 0), 1), (d0, 262), (t0, 62)), lin(((xb - 2 - 17 * nf, 0, 0), 1), (d0, 532), (t0, 62)), 2.2, 2.2, 5, 'orange', 'radiators')
        beam(B, (xb - 2, d0[1] * 250, d0[2] * 250), (xb - 2, d0[1] * 262, d0[2] * 262), 8, 8, (1, 0, 0), 'steel', 'radiators')
    # the service docking port: a collar on the plate at 55 degrees, r 420: a ring with a dark throat, hazard stripes and guide lights, on a short arm
    pa = math.radians(55.0); pc = (xb, 420 * math.cos(pa), 420 * math.sin(pa))
    ps = Surf(B, pc, (0, math.cos(pa), math.sin(pa)), (-1.0, 0.0, 0.0))
    ring = [(46 * math.cos(t), 46 * math.sin(t)) for t in [k * math.pi / 8 for k in range(16)]]
    frust(ps, ring, 0, 10, 4.0, 'hull_g', 'back')
    ring2 = [(33 * math.cos(t), 33 * math.sin(t)) for t in [k * math.pi / 8 for k in range(16)]]
    frust(ps, ring2, 10, 24, 3.0, 'orange', 'back')
    ring3 = [(20 * math.cos(t), 20 * math.sin(t)) for t in [k * math.pi / 8 for k in range(16)]]
    ps.poly(ring3, 24.1, 'dark', 'back')
    for q in range(8):
        a = q * math.pi / 4 + math.pi / 8
    for q in range(4):
        a = q * math.pi / 2
        frust_rect(ps, 41 * math.cos(a) - 2.5, 41 * math.cos(a) + 2.5, 41 * math.sin(a) - 2.5, 41 * math.sin(a) + 2.5, 10, 13, .6, 'steel', 'back')
        ps.quad(41 * math.cos(a) - 1.4, 41 * math.cos(a) + 1.4, 41 * math.sin(a) - 1.4, 41 * math.sin(a) + 1.4, 13.05, 'lens_g' if q % 2 else 'lens_r', 'back')
    if attach: B.add_attach('ports', id='service', p=list(ps.pt(0, 0, 25)), d=[-1, 0, 0])
    # the aft mast with its beacon
    beam(B, (xb - 110, 0, 0), (xb - 330, 0, 0), 5, 5, (0, 0, 1), 'steel', 'masts')
    obox(B, (xb - 335, 0, 0), ((1, 0, 0), (0, 1, 0), (0, 0, 1)), (4, 4, 4), 'beacon', 'masts')
    if attach: B.add_attach('beacons', id='aft', p=[xb - 335, 0, 0])

def B_pt(S, ru, tu, r, t, h):
    """A point on the back plate at a polar direction (ru, tu in the plate's y, z) radius r, tangential t, standing h aft."""
    y, z = ru[0] * r + tu[0] * t, ru[1] * r + tu[1] * t
    return (HALF_L * -1.0 - h, y, z)

def pt2(ru, tu, r, t): return (ru[0] * r + tu[0] * t, ru[1] * r + tu[1] * t)

def build_hull(B, lod, attach=True):
    det = 2 - lod
    build_sides(B, det, attach)
    build_chamfers(B, det)
    build_framing(B, det)
    build_front(B, lod, attach)
    build_back(B, lod, attach)
