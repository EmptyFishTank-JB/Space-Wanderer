"""Space Wanderer flora: the species. Each is a function (rng, lod) -> Mesh, in meters, the foot at the origin, +Z up; and a row of SPECIES saying what it is.

The three levels of detail are the SAME plant (the same draws from its rng, made first, before the level is looked at), with less of it: the nearest has every branch as a tube and
every leaf cluster as crossed cards; the middle keeps the limbs and merges the clusters into fewer, bigger ones over the same crown; the far keeps the trunk and a handful of big
cards on the crown's shell. So the silhouette holds and the game's dithered crossfade between them shows nothing. The impostor is baked on the card from the middle level.
"""
import math
from flora_lib import (Mesh, BARK, LEAF, M_ALPHA, M_FOLIAGE, M_ALIEN, M_GLOW, add, sub, mul, norm, cross, dot, length, lerp, rotate, frame_of, clamp, bake_crown_ao, ground_ao)

GOLD = math.pi * (3 - math.sqrt(5))
SIDES = (7, 5, 4)   # a trunk's sides at each level
FOL = LEAF


def still(_i=0, _t=0.0):
    return (0.0, 0.0, 0.0, 0.0)


def trunk_wind(H, phase=0.0):
    """A trunk's sway weight: none at the foot, rising as the square of the height share."""
    return lambda p: (clamp(p[2] / H) ** 2, 0.0, 0.0, phase)


def line(a, b, n, wob=0.0, rng=None, sag=0.0):
    """n + 1 points from a to b, wobbled sideways, sagging (or rising, sag < 0) in the middle."""
    pts = []
    for i in range(n + 1):
        t = i / n
        p = lerp(a, b, t)
        p = add(p, (0, 0, -sag * 4 * t * (1 - t)))
        if wob and rng and 0 < i < n:
            p = add(p, (rng.uniform(-wob, wob), rng.uniform(-wob, wob), rng.uniform(-wob, wob) * 0.5))
        pts.append(p)
    return pts


def curve(a, d, L, n, bend=(0, 0, 0), rng=None, wob=0.0):
    """n + 1 points from a, starting along d, turned a little toward bend each step (gravity, phototropism), length L."""
    pts = [a]
    d = norm(d)
    p = a
    for i in range(n):
        d = norm(add(d, mul(bend, 1.0 / n)))
        if rng and wob:
            d = norm(add(d, (rng.uniform(-wob, wob), rng.uniform(-wob, wob), rng.uniform(-wob, wob))))
        p = add(p, mul(d, L / n))
        pts.append(p)
    return pts


def tube_on(m, pts, r0, r1, sides, tex, H, phase, branch=0.0, mat=BARK, ao=None, cap=True, ribs=0, rib_k=0.0, uv_rep=1.0):
    """A tube on pts from radius r0 to r1, its wind: the trunk's sway by height, the branch bend growing along it from branch (0 for a trunk) to branch + 0.6."""
    n = len(pts)
    radii = [r0 + (r1 - r0) * (i / (n - 1)) for i in range(n)]
    m.tube(pts, radii, sides, tex, lambda i, t: (clamp(pts[i][2] / H) ** 2, clamp(branch + (0.6 * t if branch > 0 or t > 0 and branch < 0 else 0)), 0.0, phase),
           ao=ao, cap=cap, ribs=ribs, rib_k=rib_k, mat=mat, uv_rep=uv_rep)


# ───────────────────────── a broadleaf crown (oak, maple, birch, kapok, mangrove, pine's tufts, bushes) ─────────────────────────
def broadleaf(rng, lod, H, bole, crown_r, crown_h, leaf, bark, limbs=6, rise=0.45, twigs=4, cluster=0.9, trunk_r=None, lean=0.04, leader=0.75, spread=1.0,
              stems=1, flat=0.0, hang=0.0, cards=2, sides=None, ao_k=0.55, mat=FOL, foot=None, flat_cards=False):
    """A tree from a trunk (or stems), limbs out to the crown's ellipsoid (center at bole + crown_h / 2, radii crown_r, crown_r, crown_h / 2), twigs off the limbs, leaf clusters at the twigs.
    Every draw is made first (the plan); the level then decides what of the plan is built."""
    tr = trunk_r or 0.018 * H + 0.04
    cz = bole + crown_h * 0.5
    C = (0.0, 0.0, cz)
    Rx, Rz = crown_r, crown_h * 0.5
    # ── the plan ──
    stems_plan = []
    for s in range(stems):
        a = rng.uniform(0, 2 * math.pi)
        off = (math.cos(a) * 0.15 * (stems > 1), math.sin(a) * 0.15 * (stems > 1), 0.0)
        tip = (off[0] + rng.uniform(-lean, lean) * H + (math.cos(a) * crown_r * 0.25 if stems > 1 else 0), off[1] + rng.uniform(-lean, lean) * H + (math.sin(a) * crown_r * 0.25 if stems > 1 else 0), bole + crown_h * leader)
        stems_plan.append((off, tip, rng.random()))
    limbs_plan = []
    for k in range(limbs):
        st = stems_plan[k % stems]
        t0 = rng.uniform(0.0, 0.75) if leader > 0.5 else rng.uniform(0.0, 0.25)
        start = lerp((st[0][0], st[0][1], bole * 0.92), st[1], t0)
        az = k * GOLD * 2 + rng.uniform(-0.3, 0.3)
        el = rise + rng.uniform(-0.15, 0.15) - flat * 0.3
        d = norm((math.cos(az) * math.cos(el), math.sin(az) * math.cos(el), math.sin(el)))
        # the limb's tip: where its line leaves the crown's ellipsoid (times spread)
        rel = sub(start, C)
        a_ = (d[0] / Rx) ** 2 + (d[1] / Rx) ** 2 + (d[2] / Rz) ** 2
        b_ = 2 * ((rel[0] * d[0]) / Rx ** 2 + (rel[1] * d[1]) / Rx ** 2 + (rel[2] * d[2]) / Rz ** 2)
        c_ = (rel[0] / Rx) ** 2 + (rel[1] / Rx) ** 2 + (rel[2] / Rz) ** 2 - 1
        disc = max(0.0, b_ * b_ - 4 * a_ * c_)
        L = max(0.3, (-b_ + math.sqrt(disc)) / (2 * a_)) * 0.88 * spread
        tw = []
        for j in range(twigs):
            u = 0.35 + 0.65 * (j + rng.uniform(0, 0.8)) / twigs
            aa = rng.uniform(0, 2 * math.pi)
            tw.append((u, aa, rng.uniform(0.3, 0.5), rng.uniform(-0.2, 0.5), rng.random(), [(rng.uniform(0.2, 1.0), rng.uniform(0, 2 * math.pi), rng.random(), rng.uniform(0.85, 1.2)) for _ in range(3)]))
        limbs_plan.append((start, d, L, rng.random(), tw, rng.uniform(-0.15, 0.15)))
    shell = [(rng.uniform(0, 2 * math.pi), rng.uniform(-0.6, 0.9), rng.uniform(0.55, 0.85), rng.random()) for _ in range(14)]
    # ── the build ──
    m = Mesh()
    sides_ = sides or SIDES[lod]
    for off, tip, ph in stems_plan:
        n = 5 if lod == 0 else 3 if lod == 1 else 2
        pts = line((off[0], off[1], -0.15), tip, n, wob=0.0)
        tube_on(m, pts, tr / math.sqrt(stems), tr * 0.25, sides_, bark, H, ph, ao=lambda i, t: 0.75 + 0.25 * t)
    if foot:
        foot(m, rng, lod)
    # where the nearest level's clusters are (the plan's own places): the far level's few big cards stand on a share of them, so its crown is the same size and shape
    tips = []
    for start, d, L, ph, tw, droop in limbs_plan:
        pts = curve(start, d, L, 2, bend=(0, 0, -hang - droop * 0.3))
        for (u, aa, lf, up, tph, leaves) in tw:
            base = lerp(pts[0], pts[-1], u)
            side = norm(cross(d, (0, 0, 1))) if abs(d[2]) < 0.95 else (1, 0, 0)
            td = norm(add(add(d, mul(rotate(side, d, aa), 0.9)), (0, 0, up - hang)))
            tips.append((add(lerp(base, add(base, mul(td, L * lf)), 0.7), (0, 0, cluster * 0.2)), (ph + tph) % 1))
    if lod == 2:
        # the far level: the main limbs as three-sided tubes where they show (a tree with a long bole), then big cards over the clusters' places
        for start, d, L, ph, tw, droop in limbs_plan[: max(2, limbs // 3)]:
            if L > crown_r * 0.6 and bole > H * 0.3:
                tube_on(m, [start, add(start, mul(d, L * 0.6))], tr * 0.45, tr * 0.2, 3, bark, H, ph, 0.1, cap=False)
        n = min(len(tips), 12 if not flat_cards else 9)
        # (an even share of the clusters, the outermost first: they make the silhouette)
        order = sorted(range(len(tips)), key=lambda i: -length(sub(tips[i][0], C)))
        pick = sorted(order[: max(n, len(tips) * 2 // 3)], key=lambda i: math.atan2(tips[i][0][1], tips[i][0][0]))
        pick = [pick[int(k * len(pick) / n)] for k in range(n)]
        size = cluster * math.sqrt(len(tips) * (3 if lod == 0 else 1) * 1.7 ** 2 / max(n, 1)) * 0.62
        for i in pick:
            p, ph = tips[i]
            p = lerp(C, p, 0.85)
            if flat_cards:
                _flat_card(m, p, size * 1.05, leaf, ph, C, rng, mat)
            else:
                m.cross_cards(p, size, leaf, (clamp(p[2] / H) ** 2, 0.4, 0.3, ph), (clamp(p[2] / H) ** 2, 0.7, 0.8, ph), rng, n=2, crown=(C, 0.7), mat=mat)
    else:
        for start, d, L, ph, tw, droop in limbs_plan:
            n = 4 if lod == 0 else 2
            pts = curve(start, d, L, n, bend=(0, 0, -hang - droop * 0.3), rng=None)
            tube_on(m, pts, tr * 0.5, tr * 0.12, 4 if lod == 0 else 3, bark, H, ph, 0.05, cap=False)
            for (u, aa, lf, up, tph, leaves) in tw:
                base = pts[min(len(pts) - 1, int(u * (len(pts) - 1)))]
                base = lerp(pts[0], pts[-1], u)
                side = norm(cross(d, (0, 0, 1))) if abs(d[2]) < 0.95 else (1, 0, 0)
                td = norm(add(add(d, mul(rotate(side, d, aa), 0.9)), (0, 0, up - hang)))
                tl = L * lf
                tip = add(base, mul(td, tl))
                if lod == 0:
                    tube_on(m, [base, tip], tr * 0.12, tr * 0.04, 3, bark, H, (ph + tph) % 1, 0.4, cap=False)
                    for (s_, a2, lph, sz) in leaves[: 3 if not flat_cards else 2]:
                        p = add(lerp(base, tip, 0.45 + 0.55 * s_), (0, 0, cluster * 0.2))
                        if flat_cards:
                            _flat_card(m, p, cluster * sz * 1.1, leaf, (ph + lph) % 1, C, rng, mat)
                        else:
                            m.cross_cards(p, cluster * sz, leaf, (clamp(p[2] / H) ** 2, 0.6, 0.35, (ph + lph) % 1), (clamp(p[2] / H) ** 2, 0.9, 1.0, (ph + lph) % 1), rng, n=cards, crown=(C, 0.75), mat=mat)
                else:
                    p = add(lerp(base, tip, 0.75), (0, 0, cluster * 0.2))
                    if flat_cards:
                        _flat_card(m, p, cluster * 1.75, leaf, (ph + tph) % 1, C, rng, mat)
                    else:
                        m.cross_cards(p, cluster * 1.7, leaf, (clamp(p[2] / H) ** 2, 0.6, 0.35, (ph + tph) % 1), (clamp(p[2] / H) ** 2, 0.9, 1.0, (ph + tph) % 1), rng, n=2, crown=(C, 0.75), mat=mat)
    bake_crown_ao(m, C, (Rx * 1.05, Rx * 1.05, Rz * 1.1), k=ao_k)
    ground_ao(m)
    return m


def _flat_card(m, p, size, tex, ph, C, rng, mat=FOL):
    """A leaf layer lying flat (an acacia's umbrella): a card in the horizontal plane, turned at random, a little tilted."""
    a = rng.uniform(0, math.pi)
    right = (math.cos(a) * size, math.sin(a) * size, 0.0)
    fwd = (-math.sin(a) * size * 2, math.cos(a) * size * 2, rng.uniform(-0.15, 0.15) * size)
    m.card(sub(p, mul(fwd, 0.5)), right, fwd, tex, (0.5, 0.6, 0.4, ph), (0.5, 0.8, 1.0, ph), normal=(0, 0, 1), crown=(C, 0.5), mat=mat)


# ───────────────────────── conifers ─────────────────────────
def conifer(rng, lod, H, crown_base, R, tex, bark, whorl=0.5, per=5, droop=0.35, flag=False, top_card=True, ao_k=0.5, narrow=1.0):
    """A spruce or fir: a straight trunk, whorls of branches shorter toward the top (a cone), each branch a spray card drooping. flag: branches only downwind (+X), krummholz."""
    tr = 0.02 * H + 0.05
    z0 = H * crown_base
    nwh = max(3, int((H - z0) / whorl))
    plan = []
    for k in range(nwh):
        z = z0 + (H - z0) * (k + rng.uniform(0, 0.3)) / nwh
        f = (H - z) / (H - z0)
        Lb = R * (f ** 0.95) * rng.uniform(0.85, 1.1) * narrow + 0.2
        az0 = rng.uniform(0, 2 * math.pi)
        br = []
        for j in range(per):
            az = az0 + 2 * math.pi * j / per + rng.uniform(-0.3, 0.3)
            if flag:
                az = rng.uniform(-1.1, 1.1)
            br.append((az, Lb * rng.uniform(0.85, 1.1), rng.uniform(-0.05, 0.12), rng.random()))
        plan.append((z, br))
    m = Mesh()
    ph0 = rng.random()
    n = 5 if lod == 0 else 3 if lod == 1 else 2
    tube_on(m, line((0, 0, -0.15), (0, 0, H * 0.98), n), tr, tr * 0.15, SIDES[lod], bark, H, ph0, ao=lambda i, t: 0.55 + 0.45 * t)
    C = (0.0, 0.0, z0 + (H - z0) * 0.4)
    if lod == 2:
        # three crossed vertical planes of the tree's own silhouette (the spray tile is a cone), and a skirt of four cards at the crown's foot
        for k in range(3):
            a = ph0 * math.pi + k * math.pi / 3
            right = (math.cos(a) * R * narrow * 1.05, math.sin(a) * R * narrow * 1.05, 0)
            if flag:
                right = (abs(right[0]) * 0.5 + R * 0.3, right[1] * 0.6, 0)
            m.card((right[0] * 0.5 if flag else 0, 0, z0 - 0.2), right, (0, 0, H - z0 + 0.2), 'needle_krumm', (0.0, 0.2, 0.2, ph0), (1.0, 0.4, 0.6, ph0), crown=(C, 0.6))
    else:
        step = 1 if lod == 0 else 2
        per_keep = 1
        for k in range(0, len(plan), step):
            z, br = plan[k]
            for j, (az, Lb, up, ph) in enumerate(br):
                d = norm((math.cos(az), math.sin(az), up))
                st = (0, 0, z)
                tip = add(st, mul(d, Lb))
                tip = add(tip, (0, 0, -droop * Lb * 0.4))
                if lod == 0 and Lb > 0.6:
                    tube_on(m, [st, tip], tr * 0.25 * (Lb / R + 0.2), 0.01, 3, bark, H, ph, 0.1, cap=False)
                side = norm(cross(d, (0, 0, 1)))
                if flag and j % 2 == 1:
                    side = (0.0, 0.0, 1.0)  # (krummholz: every other spray stands on edge, so the flagged crown reads from the side too)
                w = Lb * (0.5 if lod == 0 else 0.75) * (1.4 if step == 2 else 1.0)
                wr, wt = (clamp(z / H) ** 2, 0.1, 0.1, ph), (clamp(z / H) ** 2, 0.8, 0.7, ph)
                m.card(st, mul(side, w), sub(tip, st), tex, wr, wt, bend=-droop * Lb * 0.3, segs=2 if lod == 0 else 1, crown=(C, 0.55))
        if top_card:
            # the leader: a narrow spire of two crossed cards (the spray tile narrows to its tip)
            st = R * 0.16 + 0.15
            for k in range(2):
                a = ph0 * math.pi + k * math.pi / 2
                m.card((0, 0, H - st * 2.2), (math.cos(a) * st * 0.55, math.sin(a) * st * 0.55, 0), (0, 0, st * 2.5), tex, (1.0, 0.2, 0.2, ph0), (1.0, 0.5, 0.8, ph0))
    bake_crown_ao(m, (0, 0, z0 + (H - z0) * 0.35), (R * 1.0 + 0.2, R * 1.0 + 0.2, (H - z0) * 0.6), k=ao_k)
    ground_ao(m)
    return m


# ───────────────────────── the species ─────────────────────────
def spruce(rng, lod):
    fir = rng.random() < 0.5
    H = rng.uniform(14, 24)
    return conifer(rng, lod, H, rng.uniform(0.05, 0.15), H * (0.17 if fir else 0.21), 'needle_spruce', 'bark_gray' if fir else 'bark_brown', whorl=0.55, per=5 if fir else 6, droop=0.15 if fir else 0.45, narrow=0.9 if fir else 1.0)


def pine(rng, lod):
    H = rng.uniform(14, 22)
    # (a full crown: many limbs, big tufts overlapping, so it reads as a pine's mass and not a few pom-poms on a pole)
    return broadleaf(rng, lod, H, H * rng.uniform(0.42, 0.5), H * rng.uniform(0.21, 0.26), H * 0.53, 'needle_pine', 'bark_pine', limbs=13, rise=0.25, twigs=5, cluster=1.85, leader=0.95, lean=0.03)


def krummholz(rng, lod):
    H = rng.uniform(1.2, 2.6)
    m = conifer(rng, lod, H, 0.0, H * 0.45, 'needle_krumm', 'bark_dead', whorl=0.22, per=4, droop=0.05, flag=True, top_card=False)
    return m


def oak(rng, lod):
    H = rng.uniform(13, 20)
    return broadleaf(rng, lod, H, H * rng.uniform(0.22, 0.3), H * rng.uniform(0.42, 0.52), H * 0.7, 'leaf_oak', 'bark_brown', limbs=9, rise=0.4, twigs=6, cluster=1.25, leader=0.45, trunk_r=0.035 * H + 0.1, hang=0.1)


def maple(rng, lod):
    H = rng.uniform(12, 20)
    return broadleaf(rng, lod, H, H * rng.uniform(0.25, 0.32), H * rng.uniform(0.3, 0.36), H * 0.68, 'leaf_maple', 'bark_gray', limbs=8, rise=0.7, twigs=6, cluster=1.15, leader=0.65)


def birch(rng, lod):
    H = rng.uniform(12, 18)
    return broadleaf(rng, lod, H, H * 0.35, H * rng.uniform(0.18, 0.23), H * 0.62, 'leaf_birch', 'bark_birch', limbs=8, rise=0.55, twigs=6, cluster=0.9, leader=0.9, trunk_r=0.012 * H + 0.05, hang=0.35, stems=1 + (rng.random() < 0.35))


def _buttress(m, rng, lod, tr, H):
    n = 5 if lod < 2 else 3
    for k in range(n):
        a = 2 * math.pi * k / n + rng.uniform(-0.3, 0.3)
        out = (math.cos(a), math.sin(a), 0)
        side = (-math.sin(a), math.cos(a), 0)
        Lx, Lz, th = tr * rng.uniform(3.5, 5.0), tr * rng.uniform(6, 9), tr * 0.18
        # a fin: a thin wedge from the trunk out along the ground, its top edge curving down (two faces and the top)
        prof = [(0.0, Lz), (0.35, Lz * 0.45), (0.7, Lz * 0.15), (1.0, 0.0)]
        rows = []
        for (u, z) in prof:
            p = add(mul(out, tr * 0.7 + u * Lx), (0, 0, z))
            b = add(mul(out, tr * 0.7 + u * Lx), (0, 0, -0.2))
            w = th * (1 - 0.6 * u)
            rows.append([m.v(add(q, mul(side, s * w)), mul(side, s), (0.1 + 0.8 * u, 0.1 + 0.8 * qz), BARK, (0, 0, 0, 0), 0.55 + 0.4 * qz) for s in (-1, 1) for (q, qz) in ((b, 0.0), (p, 1.0))])
        from flora_lib import uv as _uv
        for r in rows:
            for i in range(4):
                m.UV[r[i]] = _uv('bark_kapok', m.UV[r[i]][0], m.UV[r[i]][1])
        for j in range(len(rows) - 1):
            a0, b0 = rows[j], rows[j + 1]
            m.quad(a0[0], b0[0], b0[1], a0[1])
            m.quad(a0[3], b0[3], b0[2], a0[2])
            m.quad(a0[1], b0[1], b0[3], a0[3])


def kapok(rng, lod):
    H = rng.uniform(30, 44)
    tr = 0.02 * H + 0.2
    return broadleaf(rng, lod, H, H * 0.66, H * rng.uniform(0.3, 0.38), H * 0.3, 'leaf_kapok', 'bark_kapok', limbs=8, rise=0.3, twigs=5, cluster=2.4, leader=0.4, trunk_r=tr, flat=0.6,
                     foot=lambda m, r, l: _buttress(m, r, l, tr, H))


def acacia(rng, lod):
    H = rng.uniform(6, 11)
    return broadleaf(rng, lod, H, H * 0.55, H * rng.uniform(0.55, 0.7), H * 0.3, 'leaf_acacia', 'bark_brown', limbs=7, rise=0.5, twigs=5, cluster=1.7, leader=0.2, stems=1, flat=1.0,
                     trunk_r=0.025 * H + 0.06, lean=0.08, flat_cards=True)


def _stilts(m, rng, lod, H, tr):
    n = 10 if lod == 0 else 6 if lod == 1 else 4
    for k in range(n):
        a = 2 * math.pi * k / n + rng.uniform(-0.25, 0.25)
        z0 = rng.uniform(0.8, 1.8)
        r1 = rng.uniform(1.6, 2.8)
        p0, p2 = (math.cos(a) * tr * 0.6, math.sin(a) * tr * 0.6, z0), (math.cos(a) * r1, math.sin(a) * r1, -0.2)
        p1 = (math.cos(a) * r1 * 0.55, math.sin(a) * r1 * 0.55, z0 + 0.35)
        pts = [lerp(lerp(p0, p1, t), lerp(p1, p2, t), t) for t in (i / (4 if lod < 2 else 2) for i in range((4 if lod < 2 else 2) + 1))]
        tube_on(m, pts, tr * 0.28, tr * 0.2, 4 if lod == 0 else 3, 'bark_root', H, 0, cap=False, ao=lambda i, t: 0.6 + 0.3 * (1 - t))


def mangrove(rng, lod):
    H = rng.uniform(5, 10)
    tr = 0.03 * H + 0.06
    return broadleaf(rng, lod, H, H * 0.38, H * rng.uniform(0.38, 0.48), H * 0.58, 'leaf_mangrove', 'bark_root', limbs=8, rise=0.45, twigs=4, cluster=1.1, leader=0.5, trunk_r=tr,
                     foot=lambda m, r, l: _stilts(m, r, l, H, tr))


def snag(rng, lod):
    """A dead standing tree: a broken top, a few stubs of limbs, no leaves, weathered silver."""
    H = rng.uniform(8, 16)
    tr = 0.025 * H + 0.08
    m = Mesh()
    ph = rng.random()
    pts = line((0, 0, -0.15), (rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), H), 5 if lod == 0 else 3, wob=0.1, rng=rng)
    tube_on(m, pts, tr, tr * 0.55, SIDES[lod], 'bark_dead', H, ph, ao=lambda i, t: 0.7 + 0.3 * t)
    nb = 7 if lod == 0 else 4 if lod == 1 else 2
    for k in range(nb):
        z = H * rng.uniform(0.35, 0.9)
        a = rng.uniform(0, 2 * math.pi)
        d = norm((math.cos(a), math.sin(a), rng.uniform(-0.1, 0.6)))
        L = H * rng.uniform(0.08, 0.22) * (1.0 if k < 4 else 0.5)
        st = (pts[0][0] + (pts[-1][0] - pts[0][0]) * z / H, pts[0][1] + (pts[-1][1] - pts[0][1]) * z / H, z)
        tube_on(m, curve(st, d, L, 2, bend=(0, 0, -0.2)), tr * 0.3, tr * 0.08, 3, 'bark_dead', H, ph, 0.1)
    ground_ao(m)
    return m


def coconut(rng, lod):
    """A coconut palm: a leaning trunk curving up, ringed, a crown of drooping feather fronds, a cluster of nuts."""
    H = rng.uniform(10, 20)
    tr = 0.15 + 0.004 * H
    lean = rng.uniform(0.08, 0.22)
    az = rng.uniform(0, 2 * math.pi)
    ph = rng.random()
    n = 8 if lod == 0 else 4 if lod == 1 else 3
    pts = []
    for i in range(n + 1):
        t = i / n
        off = lean * H * (t ** 1.6) * (1 - 0.4 * t)
        pts.append((math.cos(az) * off, math.sin(az) * off, H * t - 0.15 * (1 - t)))
    m = Mesh()
    tube_on(m, pts, tr * 1.35, tr * 0.9, SIDES[lod] + (1 if lod == 0 else 0), 'bark_palm', H, ph, ao=lambda i, t: 0.75 + 0.25 * t, uv_rep=0.5)
    top = pts[-1]
    nf = 16 if lod == 0 else 9 if lod == 1 else 6
    C = add(top, (0, 0, -0.5))
    fr = [(GOLD * 2 * k + rng.uniform(-0.2, 0.2), rng.uniform(-0.25, 0.6), rng.uniform(0.85, 1.1), rng.random()) for k in range(16)]
    for k in range(nf):
        a, el, s, fph = fr[k * 16 // nf]
        L = 5.4 * s * (H / 15) ** 0.3
        d = (math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el))
        m.blade(top, d, 1.15 * s if lod < 2 else 1.3 * s, L, 0.55 + 0.25 * (1 - el), 'frond' if k < nf - 2 or lod == 2 else 'frond_dry', (ph + fph) % 1, segs=4 if lod == 0 else 3 if lod == 1 else 2,
                fold=0.35 if lod < 2 else 0.0, crown=(C, 0.5), ao_root=0.5)
    # the wind: a frond's whole length bends (the branch weight), its leaflets flutter
    if lod < 2:
        for k in range(3 if lod == 0 else 1):
            a = k * 2.1
            m.blob(add(top, (math.cos(a) * 0.3, math.sin(a) * 0.3, -0.45)), (0.17, 0.17, 0.2), 'bark_root', lambda p: (1.0, 0.0, 0.0, ph), rings=3, sides=5, flat_bottom=False)
    for i in range(len(m.W)):
        w = m.W[i]
        m.W[i] = (clamp(m.P[i][2] / H) ** 2, max(w[1], w[2] * 0.8), w[2], w[3])
    ground_ao(m)
    return m


def fan_palm(rng, lod):
    """A fan palm (Washingtonia-like): a straight trunk, a skirt of dead leaves under the crown, fan leaves on long stalks."""
    H = rng.uniform(9, 18)
    tr = 0.22 + 0.004 * H
    ph = rng.random()
    m = Mesh()
    top = (rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), H)
    tube_on(m, line((0, 0, -0.15), top, 4 if lod == 0 else 2), tr * 1.25, tr * 0.95, SIDES[lod], 'bark_palm', H, ph, uv_rep=0.6)
    # the skirt: a cone of hanging dead leaves (two layers of cards round the trunk)
    ns = 8 if lod == 0 else 6 if lod == 1 else 4
    sk = 2.2 if lod < 2 else 2.0
    for k in range(ns):
        a = 2 * math.pi * k / ns
        r = tr * 2.6
        p = (top[0] + math.cos(a) * r, top[1] + math.sin(a) * r, H - sk)
        right = (-math.sin(a) * r * 0.85, math.cos(a) * r * 0.85, 0)
        m.card(p, right, (math.cos(a) * 0.3, math.sin(a) * 0.3, sk), 'skirt', (clamp((H - sk) / H) ** 2, 0, 0, ph), (1.0, 0, 0.1, ph), normal=(math.cos(a), math.sin(a), 0))
    nf = 18 if lod == 0 else 11 if lod == 1 else 7
    C = top
    for k in range(nf):
        a = GOLD * 2 * k
        el = 0.2 + 0.9 * ((k * 7) % nf) / nf - 0.25
        d = norm((math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el)))
        L = 1.9
        st = add(top, (0, 0, 0.1))
        tip = add(st, mul(d, L))
        if lod == 0:
            tube_on(m, [st, tip], 0.04, 0.025, 3, 'bark_root', H, ph, 0.3, cap=False)
        # the fan: square to its stalk, turned up a little, its round edge outward
        side = norm(cross(d, (0, 0, 1)))
        up = norm(add(d, (0, 0, 0.6)))
        m.card(sub(tip, mul(up, 0.1)), mul(side, 1.5), mul(up, 2.5), 'fanleaf', (1.0, 0.4, 0.3, (ph + k * 0.13) % 1), (1.0, 0.8, 1.0, (ph + k * 0.13) % 1), crown=(C, 0.5))
    ground_ao(m)
    return m


def bush(rng, lod):
    H = rng.uniform(1.0, 2.6)
    return broadleaf(rng, lod, H, 0.12, H * rng.uniform(0.45, 0.6), H * 0.85, 'leaf_bush', 'bark_brown', limbs=6, rise=0.75, twigs=3, cluster=0.45 * H ** 0.6, leader=0.5, stems=3, trunk_r=0.03, spread=1.05)


def scrub(rng, lod):
    """Desert scrub (creosote, sagebrush): many thin stems from the root, sparse gray-green leaves."""
    H = rng.uniform(0.6, 1.6)
    return broadleaf(rng, lod, H, 0.05, H * rng.uniform(0.55, 0.7), H * 0.9, 'leaf_scrub', 'bark_dead', limbs=7, rise=0.9, twigs=2, cluster=0.32 * H ** 0.5 + 0.1, leader=0.5, stems=5, trunk_r=0.02, ao_k=0.3)


def tumbleweed(rng, lod):
    r = rng.uniform(0.35, 0.6)
    m = Mesh()
    ph = rng.random()
    n = 5 if lod == 0 else 3 if lod == 1 else 2
    C = (0, 0, r * 0.9)
    for k in range(n):
        m.cross_cards(add(C, (rng.uniform(-0.1, 0.1) * r, rng.uniform(-0.1, 0.1) * r, 0)), r * 0.8, 'tumble', (0, 0.1, 0.3, ph), (0, 0.3, 0.8, ph), rng, n=2, tilt=1.2, crown=(C, 0.3))
    ground_ao(m, 0.3, 0.6)
    return m


def heather(rng, lod):
    r = rng.uniform(0.3, 0.6)
    m = Mesh()
    ph = rng.random()
    n = 7 if lod == 0 else 4 if lod == 1 else 2
    C = (0, 0, 0.0)
    for k in range(n):
        a, d = rng.uniform(0, 2 * math.pi), rng.uniform(0, 0.6) * r
        s = r * (0.6 if lod == 0 else 0.7 if lod == 1 else 0.8)
        m.cross_cards((math.cos(a) * d, math.sin(a) * d, s * 0.7), s, 'heather', (0, 0.0, 0.1, ph), (0, 0.2, 0.6, ph), rng, n=2, tilt=0.3, crown=(C, 0.6))
    ground_ao(m, 0.4, 0.55)
    return m


def fern(rng, lod):
    L = rng.uniform(0.6, 1.3)
    m = Mesh()
    n = 11 if lod == 0 else 7 if lod == 1 else 5
    C = (0, 0, 0.0)
    for k in range(n):
        a = GOLD * 2 * k + rng.uniform(-0.2, 0.2)
        el = rng.uniform(0.9, 1.3)
        d = (math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el))
        m.blade((0, 0, 0.02), d, L * 0.28, L, 0.32, 'fern', rng.random(), segs=3 if lod == 0 else 2, crown=(C, 0.4), ao_root=0.4)
    return m


def cushion(rng, lod):
    """An alpine cushion plant: a low dense dome of moss-green, flecked with flowers."""
    r = rng.uniform(0.25, 0.55)
    m = Mesh()
    m.blob((0, 0, -0.02), (r, r * rng.uniform(0.8, 1.0), r * 0.45), 'cushion', lambda p: (0, 0, 0, 0), rings=4 if lod == 0 else 3 if lod == 1 else 2, sides=10 if lod == 0 else 7 if lod == 1 else 5, ao_bottom=0.55)
    return m


def saguaro(rng, lod):
    """A saguaro: a tall ribbed column, arms out and up (none on a young one), each ribbed too."""
    H = rng.uniform(5, 12)
    r = rng.uniform(0.22, 0.32)
    sides = 16 if lod == 0 else 10 if lod == 1 else 6
    ribs = 12 if lod == 0 else 5 if lod == 1 else 0
    m = Mesh()
    ph = rng.random()
    n = 6 if lod == 0 else 4 if lod == 1 else 2
    pts = line((0, 0, -0.2), (0, 0, H), n)
    rr = [r * (0.9 + 0.1 * math.sin(math.pi * min(1, i / n * 1.1))) for i in range(n + 1)]
    m.tube(pts, rr, sides, 'cactus', lambda i, t: (clamp(pts[i][2] / H) ** 2 * 0.15, 0, 0, ph), ribs=ribs, rib_k=0.12, cap=True, uv_rep=0.4)
    arms = rng.choice([1, 2, 2, 3, 3, 4]) if H > 6.5 else rng.choice([0, 1, 1])
    for k in range(arms):
        a = rng.uniform(0, 2 * math.pi)
        z = H * rng.uniform(0.35, 0.65)
        out = (math.cos(a), math.sin(a), 0)
        ra = r * rng.uniform(0.6, 0.8)
        L1, L2 = rng.uniform(0.5, 0.9), H * rng.uniform(0.2, 0.4)
        p0 = (0, 0, z)
        p1 = add(p0, mul(out, r + L1))
        p2 = add(p1, (0, 0, L2))
        steps = 6 if lod == 0 else 4 if lod == 1 else 2
        pa = [lerp(lerp(p0, add(p1, (0, 0, -0.15)), t), lerp(add(p1, (0, 0, -0.15)), add(p1, (0, 0, L1 * 0.8)), t), t) for t in (i / steps for i in range(steps + 1))]
        pa += line(pa[-1], p2, 2 if lod == 0 else 1)[1:]
        m.tube(pa, [ra] * len(pa), max(5, sides * 3 // 4), 'cactus', lambda i, t: (clamp(z / H) ** 2 * 0.15, 0, 0, ph), ribs=ribs, rib_k=0.12, cap=True, uv_rep=0.4)
    ground_ao(m, 0.8, 0.5)
    return m


def prickly_pear(rng, lod):
    m = Mesh()
    ph = rng.random()
    pads = []

    def grow(p, d, size, depth):
        pads.append((p, d, size))
        if depth == 0 or len(pads) > 14:
            return
        for k in range(rng.choice([1, 2, 2, 3])):
            a = rng.uniform(-0.9, 0.9)
            side = norm(cross(d, (0, 0, 1))) if abs(d[2]) < 0.95 else (1, 0, 0)
            nd = norm(add(d, mul(side, a)))
            grow(add(p, mul(d, size * 1.55)), norm(add(nd, (rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), 0.7))), size * rng.uniform(0.75, 0.95), depth - 1)
    for k in range(rng.choice([2, 3])):
        a = rng.uniform(0, 2 * math.pi)
        grow((math.cos(a) * 0.1, math.sin(a) * 0.1, 0.0), norm((math.cos(a) * 0.5, math.sin(a) * 0.5, 1)), rng.uniform(0.16, 0.24), 3)
    keep = pads if lod == 0 else pads[::1] if lod == 1 else pads[::2]
    for (p, d, s) in keep:
        side = norm(cross(d, (0, 0, 1))) if abs(d[2]) < 0.95 else (1, 0, 0)
        m.blob(add(p, mul(d, s * 0.95)), (s * 0.75, s * 0.18, s), 'pear', lambda q: (0, 0.05, 0, ph), rings=4 if lod == 0 else 3, sides=7 if lod == 0 else 5 if lod == 1 else 4,
               flat_bottom=False, axis_z=d, axis_x=side, ao_bottom=0.7)
    ground_ao(m, 0.4, 0.5)
    return m


def barrel(rng, lod):
    r = rng.uniform(0.25, 0.45)
    m = Mesh()
    m.blob((0, 0, r * 0.55), (r, r, r * rng.uniform(1.0, 1.5)), 'barrel', lambda p: (0, 0, 0, 0), rings=6 if lod == 0 else 4 if lod == 1 else 3, sides=18 if lod == 0 else 10 if lod == 1 else 6,
           ribs=18 if lod == 0 else 10 if lod == 1 else 0, rib_k=0.12, ao_bottom=0.5, flat_bottom=True)
    return m


def agave(rng, lod):
    m = Mesh()
    n = 22 if lod == 0 else 14 if lod == 1 else 10
    L = rng.uniform(0.7, 1.3)
    C = (0, 0, 0.0)
    for k in range(n):
        a = GOLD * 2 * k
        # (a flat open rosette of broad leaves: narrow upright ones blurred away in its impostor but for the middle, a little dark pyramid)
        el = 0.15 + 0.75 * (k / n) ** 0.8
        d = (math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el))
        m.blade((0, 0, 0.05), d, L * 0.22, L * (1.05 - 0.35 * k / n), 0.15, 'agave', rng.random() * 0.2, segs=3 if lod == 0 else 2, mat=M_FOLIAGE, fold=0.5 if lod < 2 else 0.0, crown=(C, 0.3), ao_root=0.7)
    for i in range(len(m.W)):
        m.W[i] = (0, 0, 0, 0)
    return m


def yucca(rng, lod):
    """A yucca / Joshua tree: a short trunk forking into branches, each ending in a ball of stiff thin leaves."""
    H = rng.uniform(1.5, 5.0)
    m = Mesh()
    ph = rng.random()
    tr = 0.08 + 0.03 * H
    tips = []

    def fork(p, d, L, depth):
        e = add(p, mul(norm(d), L))
        tube_on(m, line(p, e, 2 if lod == 0 else 1), tr * (0.5 + 0.5 * depth / 2), tr * (0.4 + 0.4 * depth / 2), 5 if lod == 0 else 4, 'bark_dead', H, ph, 0.05)
        if depth == 0:
            tips.append(e)
            return
        for k in range(2 if H > 2.5 else 1):
            a = rng.uniform(0, 2 * math.pi)
            fork(e, norm((math.cos(a) * 0.7, math.sin(a) * 0.7, 1)), L * 0.65, depth - 1)
    fork((0, 0, -0.1), (0, 0, 1), H * 0.45, 2 if H > 2.5 else 1)
    for t in tips:
        nl = 14 if lod == 0 else 7 if lod == 1 else 0
        for k in range(nl):
            a = GOLD * 2 * k
            el = -0.5 + 1.8 * k / nl
            d = (math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el))
            m.blade(t, d, 0.05, 0.55, 0.05, 'yucca', ph, segs=1, crown=(t, 0.4))
        if lod == 2:
            m.cross_cards(add(t, (0, 0, 0.0)), 0.5, 'needle_pine', (0.5, 0.3, 0.3, ph), (0.5, 0.5, 0.6, ph), rng, n=2, tilt=0.2)
    ground_ao(m)
    return m


def tuft(rng, lod, tex='grass', H=None):
    H = H or rng.uniform(0.35, 0.8)
    m = Mesh()
    n = 4 if lod == 0 else 3 if lod == 1 else 2
    a0 = rng.uniform(0, math.pi)
    for k in range(n):
        a = a0 + math.pi * k / n
        right = (math.cos(a) * H * 0.55, math.sin(a) * H * 0.55, 0)
        m.card((0, 0, -0.03), right, (rng.uniform(-0.05, 0.05), rng.uniform(-0.05, 0.05), H), tex, (0, 0, 0, rng.random()), (0, 0.3, 1.0, rng.random()), crown=((0, 0, -H * 0.3), 0.5), ao=1.0)
    for i in range(len(m.AO)):
        m.AO[i] = 0.55 + 0.45 * clamp(m.P[i][2] / H)
    return m


def grass(rng, lod):
    return tuft(rng, lod, 'grass')


def tussock(rng, lod):
    H = rng.uniform(0.45, 0.9)
    m = tuft(rng, lod, 'grass_dry', H)
    if lod < 2:
        m2 = tuft(rng, lod, 'grass_dry', H * 0.7)
        for i, p in enumerate(m2.P):
            m2.P[i] = (p[0] + 0.12, p[1] - 0.08, p[2])
        m.extend(m2)
    return m


FLOWER = ['flower_red', 'flower_yellow', 'flower_blue']


def wildflowers(rng, lod, variant=0):
    """A patch of flowers: grass and three or four clumps of one color, the heads big enough to read as a fleck of color at 1X."""
    m = Mesh()
    tex = FLOWER[variant % 3]
    n = 4 if lod == 0 else 3 if lod == 1 else 2
    for k in range(n):
        a, d = rng.uniform(0, 2 * math.pi), rng.uniform(0, 0.35)
        H = rng.uniform(0.4, 0.65) * (1.15 if lod == 2 else 1.0)
        c = (math.cos(a) * d, math.sin(a) * d, -0.02)
        for q in range(2):
            b = rng.uniform(0, math.pi) + q * math.pi / 2
            m.card(c, (math.cos(b) * H * 0.5, math.sin(b) * H * 0.5, 0), (0, 0, H), tex, (0, 0, 0, rng.random()), (0, 0.3, 1.0, rng.random()), crown=((0, 0, -0.2), 0.4))
    if lod < 2:
        m.extend(tuft(rng, lod, 'grass', 0.35))
    return m


def reeds(rng, lod):
    H = rng.uniform(1.4, 2.4)
    m = Mesh()
    n = 4 if lod == 0 else 3 if lod == 1 else 2
    for k in range(n):
        a = math.pi * k / n + rng.uniform(-0.2, 0.2)
        m.card((rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15), -0.05), (math.cos(a) * H * 0.35, math.sin(a) * H * 0.35, 0), (0, 0, H), 'reed', (0, 0, 0, rng.random()), (0, 0.4, 1.0, rng.random()))
    if lod < 2:
        for k in range(2):
            a = rng.uniform(0, math.pi)
            m.card((rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2), -0.05), (math.cos(a) * 0.25, math.sin(a) * 0.25, 0), (0, 0, H * 1.05), 'cattail', (0, 0, 0, rng.random()), (0, 0.5, 0.6, rng.random()))
    return m


# ───────────────────────── the alien families (pale: the world's hue laid on in the shader) ─────────────────────────
AL = M_ALIEN


def lantern(rng, lod):
    """A lantern tree: a bulbous trunk, arching stalks, glowing pods hanging from their tips (they light up at night)."""
    H = rng.uniform(5, 10)
    m = Mesh()
    ph = rng.random()
    tr = 0.25 + 0.03 * H
    tube_on(m, line((0, 0, -0.2), (0, 0, H * 0.45), 3 if lod == 0 else 2), tr * 1.4, tr * 0.6, SIDES[lod], 'bark_alien', H, ph, mat=BARK | AL)
    ns = 9 if lod == 0 else 6 if lod == 1 else 4
    for k in range(ns):
        a = GOLD * 2 * k
        d = (math.cos(a) * 0.6, math.sin(a) * 0.6, 1.0)
        pts = curve((0, 0, H * 0.42), d, H * rng.uniform(0.55, 0.75), 5 if lod == 0 else 3 if lod == 1 else 2, bend=(math.cos(a) * 0.8, math.sin(a) * 0.8, -1.5))
        tube_on(m, pts, tr * 0.25, tr * 0.08, 4 if lod == 0 else 3, 'bark_alien', H, (ph + k * 0.1) % 1, 0.1, mat=BARK | AL)
        tip = pts[-1]
        side = norm(cross(sub(tip, pts[-2]), (0, 0, 1)))
        # the pods: a card hanging down from the tip (its texture's stalks at the top), glowing
        m.card(add(tip, (0, 0, -1.6)), mul(side, 0.8), (0, 0, 1.6), 'alien_pod', (1.0, 0.8, 0.6, ph), (1.0, 0.8, 0.2, ph), normal=norm(cross(side, (0, 0, 1))), mat=M_ALPHA | M_FOLIAGE | AL | M_GLOW)
        if lod < 2:
            m.cross_cards(lerp(pts[len(pts) // 2], tip, 0.5), 0.6 + 0.04 * H, 'alien_leaf', (0.5, 0.5, 0.3, ph), (0.5, 0.8, 1.0, ph), rng, n=2, mat=LEAF | AL)
    ground_ao(m)
    return m


def fan_tree(rng, lod):
    """A fan tree: a slender trunk, broad veined membranes held up and out like sails."""
    H = rng.uniform(6, 14)
    m = Mesh()
    ph = rng.random()
    tr = 0.12 + 0.015 * H
    top = (rng.uniform(-0.4, 0.4), rng.uniform(-0.4, 0.4), H)
    tube_on(m, line((0, 0, -0.2), top, 4 if lod == 0 else 2, wob=0.15, rng=rng), tr, tr * 0.4, SIDES[lod], 'bark_alien', H, ph, mat=BARK | AL)
    nf = 7 if lod == 0 else 5 if lod == 1 else 4
    for k in range(nf):
        a = GOLD * 2 * k
        z = H * (0.55 + 0.45 * k / nf)
        st = lerp((0, 0, 0), top, z / H)
        d = norm((math.cos(a), math.sin(a), 0.9))
        side = norm(cross(d, (0, 0, 1)))
        s = H * (0.32 - 0.12 * k / nf)
        m.card(st, mul(side, s * 0.75), mul(d, s * 1.4), 'alien_fan', (clamp(z / H) ** 2, 0.4, 0.2, (ph + k * 0.17) % 1), (clamp(z / H) ** 2, 0.8, 0.7, (ph + k * 0.17) % 1), bend=-s * 0.2, segs=2 if lod == 0 else 1, mat=LEAF | AL)
    ground_ao(m)
    return m


def spiral(rng, lod):
    """A spiral: a trunk twisting up in a helix, a ribbon of leaf winding round it."""
    H = rng.uniform(4, 9)
    m = Mesh()
    ph = rng.random()
    turns = rng.uniform(1.5, 3.0)
    n = 24 if lod == 0 else 12 if lod == 1 else 6
    R = H * 0.12
    pts = [(math.cos(2 * math.pi * turns * i / n) * R * (i / n) ** 0.5, math.sin(2 * math.pi * turns * i / n) * R * (i / n) ** 0.5, H * i / n - 0.15 * (1 - i / n)) for i in range(n + 1)]
    tube_on(m, pts, 0.18 + 0.02 * H, 0.05, SIDES[lod], 'bark_alien', H, ph, mat=BARK | AL)
    # the ribbon: a strip winding round the helix outside it
    rows = []
    for i in range(n + 1):
        t = i / n
        a = 2 * math.pi * turns * t + 1.0
        r1, r2 = R * 1.2 + 0.2, R * 1.2 + 0.2 + H * 0.18 * math.sin(math.pi * min(1, t * 1.2))
        p1 = (math.cos(a) * r1, math.sin(a) * r1, H * t)
        p2 = (math.cos(a) * r2, math.sin(a) * r2, H * t + H * 0.05)
        nn = norm((-math.sin(a), math.cos(a), 0.4))
        from flora_lib import uv as _uv
        w = (clamp(t) ** 2, 0.4 * t, 0.5, ph)
        rows.append((m.v(p1, nn, _uv('alien_spiral', 0.02, t), LEAF | AL, w, 0.7), m.v(p2, nn, _uv('alien_spiral', 0.98, t), LEAF | AL, w, 1.0)))
    for i in range(n):
        m.quad(rows[i][0], rows[i][1], rows[i + 1][1], rows[i + 1][0])
    ground_ao(m)
    return m


def cap(rng, lod):
    """A cap: a thick pale stem, a broad dome cap, gills under it."""
    H = rng.uniform(2.5, 7)
    m = Mesh()
    ph = rng.random()
    r = 0.15 + 0.06 * H
    top = (rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2), H)
    tube_on(m, line((0, 0, -0.2), top, 3 if lod == 0 else 2), r * 1.3, r, SIDES[lod] + 2, 'bark_alien', H, ph, mat=BARK | AL)
    cr = H * rng.uniform(0.35, 0.55)
    w = lambda p: (clamp(p[2] / H) ** 2 * 0.4, 0, 0, ph)
    m.blob(add(top, (0, 0, -cr * 0.1)), (cr, cr, cr * 0.45), 'alien_cap', w, rings=5 if lod == 0 else 3 if lod == 1 else 2, sides=14 if lod == 0 else 9 if lod == 1 else 6, mat=BARK | AL, ao_bottom=0.9)
    # the gills: a flat disk under the cap, facing down
    sides = 14 if lod == 0 else 9 if lod == 1 else 6
    from flora_lib import uv as _uv
    c0 = m.v(add(top, (0, 0, -cr * 0.08)), (0, 0, -1), _uv('alien_gill', 0.5, 0.5), BARK | AL, w(top), 0.5)
    ring = [m.v(add(top, (math.cos(2 * math.pi * s / sides) * cr * 0.98, math.sin(2 * math.pi * s / sides) * cr * 0.98, -cr * 0.12)), (0, 0, -1), _uv('alien_gill', s / sides, 0.95), BARK | AL, w(top), 0.7) for s in range(sides + 1)]
    for s in range(sides):
        m.tri(c0, ring[s + 1], ring[s])
    ground_ao(m)
    return m


# ───────────────────────── the table ─────────────────────────
# id, builder, variants, kind (tree: has a far impostor and stands to 3.2 km; shrub; ground), the wind's stiffness (1 stiff .. 0 limp), family
S = lambda id_, fn, n, kind, stiff, family='earth': dict(id=id_, fn=fn, variants=n, kind=kind, stiff=stiff, family=family)
SPECIES = [
    S('spruce', spruce, 3, 'tree', 0.6), S('pine', pine, 3, 'tree', 0.6), S('krummholz', krummholz, 2, 'shrub', 0.9),
    S('oak', oak, 3, 'tree', 0.7), S('maple', maple, 3, 'tree', 0.6), S('birch', birch, 3, 'tree', 0.4), S('kapok', kapok, 2, 'tree', 0.8),
    S('acacia', acacia, 3, 'tree', 0.7), S('mangrove', mangrove, 2, 'tree', 0.7), S('snag', snag, 2, 'tree', 1.0),
    S('coconut', coconut, 3, 'tree', 0.35), S('fan_palm', fan_palm, 2, 'tree', 0.5),
    S('bush', bush, 3, 'shrub', 0.5), S('scrub', scrub, 3, 'shrub', 0.6), S('tumbleweed', tumbleweed, 2, 'ground', 0.8), S('heather', heather, 2, 'ground', 0.7),
    S('fern', fern, 3, 'ground', 0.3), S('cushion', cushion, 2, 'ground', 1.0),
    S('saguaro', saguaro, 3, 'tree', 1.0), S('prickly_pear', prickly_pear, 3, 'shrub', 1.0), S('barrel', barrel, 2, 'ground', 1.0), S('agave', agave, 2, 'shrub', 1.0), S('yucca', yucca, 3, 'shrub', 0.9),
    S('grass', grass, 3, 'ground', 0.2), S('tussock', tussock, 2, 'ground', 0.3), S('wildflowers', wildflowers, 3, 'ground', 0.25), S('reeds', reeds, 2, 'ground', 0.2),
    S('lantern', lantern, 2, 'tree', 0.5, 'alien'), S('fan_tree', fan_tree, 2, 'tree', 0.5, 'alien'), S('spiral', spiral, 2, 'tree', 0.7, 'alien'), S('cap', cap, 2, 'tree', 0.9, 'alien'),
]
