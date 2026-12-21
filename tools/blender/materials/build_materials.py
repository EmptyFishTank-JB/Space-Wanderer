"""Build the terrain materials (procedural nodes only) into assets/materials/terrain-materials.blend.

    <bpy python> tools/blender/materials/build_materials.py [out.blend]

Each material: albedo (Base Color), height (the Bump node's Height input; the normal is derived from it), roughness, and for glowing lava an emission.
Object coordinates are meters; `tile_m` (custom property) is the size of the square the game bakes. Edit a material here (or in Blender: open the .blend,
change the nodes, save), then run `node tools/mat2glsl.mjs` to regenerate src/flight/gen/terrain-materials-glsl.js. Only nodes tools/blender/mat2glsl supports may be used.
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from matlib import Mat

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
OUT = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else (sys.argv[1] if len(sys.argv) > 1 and sys.argv[1].endswith('.blend') else os.path.join(ROOT, 'assets', 'materials', 'terrain-materials.blend'))

MATS = []
def material(f):
    MATS.append(f); return f


def pebbles(m, p, scale, rim=0.35):
    """A field of rounded stones: 1 at a stone's middle, 0 in the gaps."""
    d = m.voronoi(p, scale, 'F1')
    return m.maprange(d, 0.0, rim + 0.25, 1.0, 0.0, True, 'SMOOTHSTEP')


@material
def regolith():
    m = Mat('regolith', 2.0, 'Fine airless dust with pebbles and a scatter of stones')
    p = m.pos(1.0)
    fine = m.noise(p, 70.0, 5.0, 0.6)
    mid = m.noise(m.pos(1.0, (3, 1, 2)), 9.0, 4.0, 0.55)
    peb = pebbles(m, m.pos(1.0, (1, 5, 3)), 11.0)
    peb2 = pebbles(m, m.pos(1.0, (7, 2, 4)), 31.0, 0.3)
    rocks = m.maprange(m.voronoi(m.pos(1.0, (2, 9, 5)), 3.2, 'F1'), 0.0, 0.2, 1.0, 0.0, True, 'SMOOTHSTEP')  # stones a hand wide, scattered thin
    thin = m.maprange(m.noise(m.pos(1.0, (8, 3, 3)), 2.0, 2.0, 0.5), 0.45, 0.6, 0.0, 1.0)
    stones = m.math('MULTIPLY', rocks, thin)
    crk = m.maprange(m.voronoi(m.pos(1.0, (4, 4, 9)), 1.7, 'DISTANCE_TO_EDGE'), 0.0, 0.03, 1.0, 0.0, True)  # shrinkage cracks, thin and dark
    crack = m.math('MULTIPLY', crk, m.maprange(m.noise(m.pos(1.0, (6, 1, 7)), 1.1, 2.0, 0.5), 0.35, 0.55, 0.0, 1.0))
    h = m.math('ADD', m.math('MULTIPLY', fine, 0.3), m.math('ADD', m.math('MULTIPLY', mid, 0.2), m.math('ADD', m.math('MULTIPLY', peb, 0.25), m.math('ADD', m.math('MULTIPLY', peb2, 0.15), m.math('MULTIPLY', stones, 0.5)))), clamp=True)
    h = m.math('SUBTRACT', h, m.math('MULTIPLY', crack, 0.3), clamp=True)
    alb = m.ramp(m.math('ADD', m.math('MULTIPLY', fine, 0.6), m.math('MULTIPLY', mid, 0.4)), [(0.2, '#4a4038'), (0.5, '#7d7064'), (0.8, '#a69887')])
    alb = m.mix(m.math('MULTIPLY', m.math('SUBTRACT', peb, peb2), 0.5), alb, m.ramp(fine, [(0.0, '#2e2924'), (1.0, '#64584c')]), 'MIX')
    alb = m.mix(m.math('MULTIPLY', stones, 0.85), alb, m.ramp(mid, [(0.0, '#241f1b'), (1.0, '#6a5d51')]), 'MIX')
    alb = m.mix(m.math('MULTIPLY', crack, 0.75), alb, '#120e0b', 'MIX')
    return m.finish(alb, h, m.maprange(fine, 0, 1, 0.82, 0.97), None, 0.9)


@material
def rock():
    m = Mat('rock', 4.0, 'Bare layered rock, ridged and sheared')
    p = m.pos(1.0)
    ridge = m.noise(p, 1.6, 7.0, 0.55, 2.2, 'RIDGED_MULTIFRACTAL', 1.0, 2.0)
    warp = m.noise(m.pos(1.0, (4, 2, 7)), 3.0, 3.0, 0.5)
    strata = m.wave(m.pos((1.0, 1.0, 1.0), (0, 0, 0), (0.3, 0.1, 0.0)), 1.1, 'BANDS', 'Z', 'SINE', 2.5, 3.0, 2.0, 0.5)
    grain = m.noise(m.pos(1.0, (2, 9, 1)), 80.0, 4.0, 0.55)
    crk = m.voronoi(m.pos(1.0, (5, 5, 5)), 1.3, 'DISTANCE_TO_EDGE')
    crack = m.maprange(crk, 0.0, 0.028, 1.0, 0.0, True)
    h = m.math('SUBTRACT', m.math('ADD', m.math('MULTIPLY', ridge, 0.45), m.math('ADD', m.math('MULTIPLY', strata, 0.2), m.math('MULTIPLY', grain, 0.2))), m.math('MULTIPLY', crack, 0.25), clamp=True)
    base = m.ramp(m.math('ADD', m.math('MULTIPLY', ridge, 0.5), m.math('MULTIPLY', strata, 0.5)), [(0.0, '#3b3632'), (0.45, '#6f665d'), (0.75, '#8f8579'), (1.0, '#b5aa9a')])
    alb = m.mix(m.math('MULTIPLY', grain, 0.5), base, m.ramp(grain, [(0.0, '#2a2622'), (1.0, '#a79b8c')]), 'OVERLAY')
    alb = m.mix(m.math('MULTIPLY', crack, 0.65), alb, '#14110f', 'MIX')
    return m.finish(alb, h, m.maprange(grain, 0, 1, 0.65, 0.92), None, 1.0)


@material
def basalt():
    m = Mat('basalt', 3.0, 'Cracked dark basalt: polygonal fractures, vesicles')
    p = m.pos(1.0)
    cell = m.voronoi(p, 1.4, 'DISTANCE_TO_EDGE')
    crack = m.maprange(cell, 0.0, 0.07, 1.0, 0.0, True, 'SMOOTHSTEP')
    plate = m.voronoi(p, 1.4, 'F1')
    grain = m.noise(m.pos(1.0, (1, 2, 3)), 55.0, 5.0, 0.6)
    ves = m.voronoi(m.pos(1.0, (9, 4, 1)), 38.0, 'F1')
    vesicle = m.maprange(ves, 0.0, 0.3, 1.0, 0.0, True, 'SMOOTHSTEP')
    lump = m.noise(m.pos(1.0, (6, 6, 2)), 4.0, 3.0, 0.5)
    h = m.math('SUBTRACT', m.math('ADD', m.math('MULTIPLY', lump, 0.45), m.math('MULTIPLY', grain, 0.25)), m.math('ADD', m.math('MULTIPLY', crack, 0.5), m.math('MULTIPLY', vesicle, 0.12)), clamp=True)
    h = m.math('ADD', h, 0.3, clamp=True)
    a = m.ramp(m.math('ADD', m.math('MULTIPLY', grain, 0.5), m.math('MULTIPLY', lump, 0.5)), [(0.0, '#16151a'), (0.5, '#2b2a2f'), (1.0, '#4c4a4e')])
    a = m.mix(m.math('MULTIPLY', plate, 0.25), a, m.ramp(lump, [(0, '#2a2420'), (1, '#4a423b')]), 'MIX')
    a = m.mix(m.math('MULTIPLY', crack, 0.9), a, '#070606', 'MIX')
    a = m.mix(m.math('MULTIPLY', vesicle, 0.6), a, '#0a0909', 'MIX')
    return m.finish(a, h, m.maprange(grain, 0, 1, 0.5, 0.85), None, 1.0)


@material
def crust():
    m = Mat('crust', 3.0, 'Cooled lava crust: ropey folds, fine cracks, dull red glints')
    p = m.pos(1.0)
    rope = m.wave(m.pos((1.0, 1.0, 1.0), (0, 0, 0), (0.0, 0.0, 0.5)), 3.2, 'BANDS', 'X', 'SAW', 6.0, 3.0, 2.0, 0.6)
    lump = m.noise(m.pos(1.0, (3, 3, 3)), 2.5, 4.0, 0.55)
    grain = m.noise(m.pos(1.0, (8, 1, 6)), 60.0, 4.0, 0.6)
    cr = m.voronoi(m.pos(1.0, (2, 7, 2)), 5.0, 'DISTANCE_TO_EDGE')
    crack = m.maprange(cr, 0.0, 0.04, 1.0, 0.0, True)
    h = m.math('ADD', m.math('MULTIPLY', rope, 0.35), m.math('ADD', m.math('MULTIPLY', lump, 0.35), m.math('MULTIPLY', grain, 0.15)))
    h = m.math('SUBTRACT', h, m.math('MULTIPLY', crack, 0.3), clamp=True)
    a = m.ramp(m.math('ADD', m.math('MULTIPLY', h, 0.8), m.math('MULTIPLY', grain, 0.2)), [(0.0, '#0b0a0b'), (0.4, '#1e1b1c'), (0.75, '#37302f'), (1.0, '#5c4c46')])
    a = m.mix(m.math('MULTIPLY', m.maprange(grain, 0.6, 0.9, 0.0, 1.0), crack), a, '#5a1e0c', 'MIX')
    return m.finish(a, h, m.maprange(rope, 0, 1, 0.55, 0.9), None, 1.0)


@material
def lava():
    m = Mat('lava', 3.0, 'Glowing lava: bright cracks in a drifting dark skin')
    p = m.pos(1.0)
    flow = m.noise(m.pos(1.0, (1, 4, 2)), 1.7, 4.0, 0.55)
    cr = m.voronoi(m.pos(1.0, (3, 3, 3)), 1.3, 'DISTANCE_TO_EDGE')
    cr2 = m.voronoi(m.pos(1.0, (6, 1, 9)), 3.1, 'DISTANCE_TO_EDGE')
    grain = m.noise(m.pos(1.0, (2, 2, 8)), 40.0, 4.0, 0.6)
    glow = m.maprange(m.math('MINIMUM', cr, m.math('MULTIPLY', cr2, 1.4)), 0.0, 0.13, 1.0, 0.0, True, 'SMOOTHSTEP')
    glow = m.math('MULTIPLY', glow, m.maprange(flow, 0.25, 0.7, 0.35, 1.0))
    skin = m.math('ADD', m.math('MULTIPLY', flow, 0.5), m.math('MULTIPLY', grain, 0.5))
    h = m.math('SUBTRACT', m.math('ADD', m.math('MULTIPLY', skin, 0.8), 0.2), m.math('MULTIPLY', glow, 0.45), clamp=True)
    a = m.ramp(skin, [(0.0, '#050404'), (0.5, '#160f0d'), (1.0, '#2e211c')])
    hot = m.ramp(glow, [(0.0, '#7a1203'), (0.5, '#ff4a06'), (1.0, '#ffc23a')])
    a = m.mix(m.maprange(glow, 0.05, 0.4, 0.0, 1.0), a, hot, 'MIX')
    return m.finish(a, h, m.maprange(glow, 0, 1, 0.85, 0.35), (hot, m.math('MULTIPLY', m.maprange(glow, 0.1, 1.0, 0.0, 1.0), 5.0)), 0.8)


@material
def grass():
    m = Mat('grass', 1.0, 'Short living grass: stretched blade streaks, clumps')
    p = m.pos((1.0, 1.0, 0.25))
    blade = m.noise(m.pos((90.0, 90.0, 12.0)), 1.0, 3.0, 0.6)
    clump = m.noise(m.pos(1.0, (4, 4, 4)), 7.0, 3.0, 0.5)
    pat = m.noise(m.pos(1.0, (9, 2, 5)), 24.0, 3.0, 0.55)
    h = m.math('ADD', m.math('MULTIPLY', blade, 0.55), m.math('MULTIPLY', clump, 0.35), clamp=True)
    a = m.ramp(m.math('ADD', m.math('MULTIPLY', blade, 0.55), m.math('MULTIPLY', clump, 0.45)), [(0.0, '#1a3a12'), (0.4, '#2f5e1c'), (0.7, '#4c8a2a'), (1.0, '#86b744')])
    a = m.mix(m.math('MULTIPLY', pat, 0.4), a, m.ramp(pat, [(0.0, '#3f6a1c'), (1.0, '#8aa332')]), 'MIX')
    return m.finish(a, h, m.maprange(blade, 0, 1, 0.55, 0.9), None, 0.6)


@material
def dry_grass():
    m = Mat('dry_grass', 1.0, 'Dry straw-colored grass')
    blade = m.noise(m.pos((100.0, 100.0, 14.0)), 1.0, 3.0, 0.6)
    clump = m.noise(m.pos(1.0, (6, 1, 8)), 6.0, 3.0, 0.5)
    pat = m.noise(m.pos(1.0, (2, 8, 3)), 19.0, 3.0, 0.55)
    h = m.math('ADD', m.math('MULTIPLY', blade, 0.55), m.math('MULTIPLY', clump, 0.35), clamp=True)
    a = m.ramp(m.math('ADD', m.math('MULTIPLY', blade, 0.5), m.math('MULTIPLY', clump, 0.5)), [(0.0, '#4a3b1d'), (0.4, '#8a7336'), (0.75, '#b89b52'), (1.0, '#dcc27a')])
    a = m.mix(m.math('MULTIPLY', pat, 0.35), a, m.ramp(pat, [(0.0, '#6f5427'), (1.0, '#c8b160')]), 'MIX')
    return m.finish(a, h, m.maprange(blade, 0, 1, 0.65, 0.95), None, 0.6)


@material
def soot():
    m = Mat('soot', 2.0, 'Burnt ground: black ash, charcoal flecks')
    ash = m.noise(m.pos(1.0), 45.0, 6.0, 0.62)
    drift = m.noise(m.pos(1.0, (5, 5, 1)), 4.0, 4.0, 0.5)
    fleck = m.voronoi(m.pos(1.0, (2, 8, 8)), 22.0, 'F1')
    fl = m.maprange(fleck, 0.0, 0.25, 1.0, 0.0, True, 'SMOOTHSTEP')
    h = m.math('ADD', m.math('MULTIPLY', ash, 0.5), m.math('ADD', m.math('MULTIPLY', drift, 0.3), m.math('MULTIPLY', fl, 0.15)), clamp=True)
    a = m.ramp(m.math('ADD', m.math('MULTIPLY', ash, 0.5), m.math('MULTIPLY', drift, 0.5)), [(0.0, '#050505'), (0.5, '#141313'), (1.0, '#3a3836')])
    a = m.mix(m.math('MULTIPLY', fl, 0.35), a, '#5b5753', 'MIX')
    return m.finish(a, h, m.maprange(ash, 0, 1, 0.75, 1.0), None, 0.8)


@material
def dirt():
    m = Mat('dirt', 1.5, 'Brown soil with small stones and clods')
    fine = m.noise(m.pos(1.0), 55.0, 5.0, 0.6)
    clod = m.noise(m.pos(1.0, (3, 6, 2)), 7.0, 4.0, 0.55)
    st = pebbles(m, m.pos(1.0, (4, 1, 9)), 16.0, 0.3)
    h = m.math('ADD', m.math('MULTIPLY', fine, 0.3), m.math('ADD', m.math('MULTIPLY', clod, 0.4), m.math('MULTIPLY', st, 0.3)), clamp=True)
    a = m.ramp(m.math('ADD', m.math('MULTIPLY', fine, 0.4), m.math('MULTIPLY', clod, 0.6)), [(0.0, '#2c1d12'), (0.5, '#5a3d27'), (1.0, '#85603f')])
    a = m.mix(m.math('MULTIPLY', st, 0.6), a, m.ramp(fine, [(0, '#3e3a35'), (1, '#756e64')]), 'MIX')
    return m.finish(a, h, m.maprange(fine, 0, 1, 0.8, 1.0), None, 0.9)


@material
def sand():
    m = Mat('sand', 2.0, 'Wind-rippled sand with fine grain')
    rip = m.wave(m.pos((1.0, 1.0, 1.0), (0, 0, 0), (0.0, 0.0, 0.4)), 2.4, 'BANDS', 'X', 'SINE', 3.0, 2.0, 1.5, 0.5)
    dune = m.noise(m.pos(1.0, (2, 5, 1)), 1.2, 3.0, 0.5)
    grain = m.noise(m.pos(1.0, (7, 3, 6)), 120.0, 3.0, 0.65)
    h = m.math('ADD', m.math('MULTIPLY', rip, 0.5), m.math('ADD', m.math('MULTIPLY', dune, 0.3), m.math('MULTIPLY', grain, 0.15)), clamp=True)
    a = m.ramp(m.math('ADD', m.math('MULTIPLY', rip, 0.5), m.math('MULTIPLY', grain, 0.5)), [(0.0, '#a58a5c'), (0.5, '#cdb283'), (1.0, '#e8d5a6')])
    return m.finish(a, h, m.maprange(grain, 0, 1, 0.85, 1.0), None, 0.5)


@material
def mud():
    m = Mat('mud', 1.5, 'Wet mud drying into cracked plates')
    cr = m.voronoi(m.pos(1.0), 2.6, 'DISTANCE_TO_EDGE')
    crack = m.maprange(cr, 0.0, 0.06, 1.0, 0.0, True, 'SMOOTHSTEP')
    plate = m.voronoi(m.pos(1.0), 2.6, 'F1')
    slop = m.noise(m.pos(1.0, (1, 1, 7)), 5.0, 4.0, 0.55)
    fine = m.noise(m.pos(1.0, (3, 8, 2)), 60.0, 4.0, 0.6)
    h = m.math('SUBTRACT', m.math('ADD', m.math('MULTIPLY', slop, 0.45), m.math('MULTIPLY', fine, 0.15)), m.math('MULTIPLY', crack, 0.45), clamp=True)
    h = m.math('ADD', h, 0.3, clamp=True)
    a = m.ramp(m.math('ADD', m.math('MULTIPLY', slop, 0.6), m.math('MULTIPLY', fine, 0.4)), [(0.0, '#1b130d'), (0.5, '#3a2819'), (1.0, '#5e4329')])
    a = m.mix(m.math('MULTIPLY', plate, 0.2), a, '#6f5a43', 'OVERLAY')
    a = m.mix(m.math('MULTIPLY', crack, 0.85), a, '#0d0805', 'MIX')
    return m.finish(a, h, m.maprange(slop, 0, 1, 0.25, 0.7), None, 0.9)


@material
def snow():
    m = Mat('snow', 2.0, 'Packed snow: soft wind crust, glints')
    soft = m.noise(m.pos(1.0), 3.0, 4.0, 0.5)
    crust_ = m.wave(m.pos((1.0, 1.0, 1.0), (0, 0, 0), (0.0, 0.0, 0.6)), 3.5, 'BANDS', 'X', 'SINE', 2.0, 2.0, 1.5, 0.5)
    sparkle = m.noise(m.pos(1.0, (3, 3, 3)), 90.0, 2.0, 0.6)
    h = m.math('ADD', m.math('MULTIPLY', soft, 0.6), m.math('ADD', m.math('MULTIPLY', crust_, 0.25), m.math('MULTIPLY', sparkle, 0.1)), clamp=True)
    a = m.ramp(m.math('ADD', m.math('MULTIPLY', soft, 0.7), m.math('MULTIPLY', sparkle, 0.3)), [(0.0, '#b8c6d6'), (0.5, '#e4ecf4'), (1.0, '#ffffff')])
    return m.finish(a, h, m.maprange(sparkle, 0, 1, 0.45, 0.8), None, 0.4)


@material
def ice():
    m = Mat('ice', 2.0, 'Blue-white ice with frozen cracks and bubbles')
    cr = m.voronoi(m.pos(1.0), 1.5, 'DISTANCE_TO_EDGE')
    crack = m.maprange(cr, 0.0, 0.035, 1.0, 0.0, True)
    cr2 = m.voronoi(m.pos(1.0, (5, 2, 6)), 4.4, 'DISTANCE_TO_EDGE')
    crack2 = m.maprange(cr2, 0.0, 0.025, 1.0, 0.0, True)
    cloud = m.noise(m.pos(1.0, (1, 9, 4)), 3.5, 5.0, 0.55)
    bub = m.voronoi(m.pos(1.0, (7, 7, 7)), 26.0, 'F1')
    bubble = m.maprange(bub, 0.0, 0.2, 1.0, 0.0, True, 'SMOOTHSTEP')
    h = m.math('SUBTRACT', m.math('ADD', m.math('MULTIPLY', cloud, 0.4), 0.45), m.math('ADD', m.math('MULTIPLY', crack, 0.35), m.math('MULTIPLY', crack2, 0.15)), clamp=True)
    a = m.ramp(cloud, [(0.0, '#6fa3c9'), (0.5, '#a9cde3'), (1.0, '#e6f3fa')])
    a = m.mix(m.math('MULTIPLY', m.math('MAXIMUM', crack, crack2), 0.8), a, '#f4fbff', 'MIX')
    a = m.mix(m.math('MULTIPLY', bubble, 0.25), a, '#d5e8f3', 'MIX')
    return m.finish(a, h, m.maprange(cloud, 0, 1, 0.08, 0.35), None, 0.5)


if __name__ == '__main__':
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for f in MATS:
        f()
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    for m in bpy.data.materials:
        m.use_fake_user = True
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=OUT)
    print('wrote', OUT, [m.name for m in bpy.data.materials])
