"""Bakes the Trailglass Beetle's light into per-corner data for the game (src/vehicles/data/trailglass-beetle-bake.js, made by tools/beetle-bake.mjs from this script's output).

    bpyenv/bin/python tools/blender/bake_beetle_light.py -- --lod 0 --out DIR [--src assets/vehicles/trailglass-beetle] [--bake ao,sky,bounce] [--samples 128]

The owner's export (geometry*.json, materials.json, layout.json) is only read, never written. The whole model of the chosen level is rebuilt in one mesh (every part's faces, then its sheets, in
the export's own order: the order the importer walks them, so tools/beetle-bake.mjs finds each game face's corners again), over a ground plane, and baked with Cycles into a corner color
attribute (one value for each corner of each face: a face's corner is lit from its own face, so a wall and a floor meeting at an edge have each their own value there):

    ao      ambient occlusion, distance 0.7 m (the cab's corners, the wheel wells, the underbody)
    sky     a neutral daylight sky (a uniform white dome, no sun: the game lights the sun itself), the diffuse light that reaches the surface, direct and indirect, 1 = an open upward face
    bounce  the "lights on" state: every lamp of layout.json `lights` that is on at night (the cab's strips and bays, the floor LEDs, the step and sill lights, the console, the headlamps,
            the roof bar, the searchlights, the reverse lamps; not the brakes, the signals and the thrusters, which come and go) and the emissive materials that go with them, the diffuse light
            their paths bring (direct and bounced off the cabin's own walls, so a teal panel tints its neighbors); the three lights marked `fill` are left out (they stand for the bounce Cycles has).

It writes DIR/lod<N>-<name>.f32 (float32, one RGB triple per corner of the export's faces, none for the readouts' picture) and DIR/lod<N>.json (the face table). Metals are made rough and mostly
diffuse for the bake (the game's lighting is diffuse: a mirror would bake black), the glass is let through (the cab fills with sky light through its windows).
"""
import argparse, json, math, os, sys, time
import numpy as np
import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
ap = argparse.ArgumentParser()
ap.add_argument('--src', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets', 'vehicles', 'trailglass-beetle'))
ap.add_argument('--out', required=True)
ap.add_argument('--lod', type=int, default=0)
ap.add_argument('--bake', default='ao,sky,bounce')
ap.add_argument('--samples', type=int, default=0, help='0: 64 for ao, 64 for sky, 128 for bounce')
ap.add_argument('--ao-distance', type=float, default=0.7)
ap.add_argument('--fill', action='store_true', help='include the lights marked fill')
ap.add_argument('--parts', default='', help='only these parts (names, comma separated), for tests')
ap.add_argument('--threads', type=int, default=0)
A = ap.parse_args(argv)
SRC = os.path.abspath(A.src)
os.makedirs(A.out, exist_ok=True)
t0 = time.time()
log = lambda *a: print(f'[{time.time() - t0:7.1f}s]', *a, flush=True)


def lin(c):
    """An sRGB byte color (hex string or 0-255 triple) as the linear floats Blender wants."""
    if isinstance(c, str):
        c = [int(c[i:i + 2], 16) for i in (1, 3, 5)]
    f = lambda v: (v / 255.0 / 12.92) if v / 255.0 <= 0.04045 else (((v / 255.0) + 0.055) / 1.055) ** 2.4
    return [f(v) for v in c[:3]]


geo_file = 'geometry.json' if A.lod == 0 else f'geometry-lod{A.lod}.json'
G = json.load(open(os.path.join(SRC, geo_file)))
M = json.load(open(os.path.join(SRC, 'materials.json')))['materials']
LAY = json.load(open(os.path.join(SRC, 'layout.json')))
S = float(G['scale'])
V = np.array(G['vertices'], dtype=np.float64).reshape(-1, 3) / S
only = set(x for x in A.parts.split(',') if x)

# ───────── the model, in one mesh ─────────
faces, fmat, table = [], [], []  # table: [part name, group, first face, face count, sheets start (face index within the part)]
for p in G['parts']:
    if p['group'] == 'readouts' or (only and p['name'] not in only):
        continue
    first = len(faces)
    nf = len(p['faces'])
    for f in p['faces'] + p.get('sheets', []):
        faces.append(f[1:]); fmat.append(f[0])
    table.append([p['name'], p['group'], first, len(faces) - first, nf])
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.unit_settings.system = 'METRIC'
# The game draws the faces over KEEP_AREA of each group (or with a long edge) (tools/beetle-import.mjs; a bolt or a thread under a few square centimeters is a sub-pixel greeble): those are the ones baked (the targets);
# the rest stay in the scene as occluders and bounce light, in a second object that is not baked. The lower levels keep every face.
KEEP = {'outside': 3e-4, 'inside': 1.5e-4, 'wheels': 1e-3, 'springs': 3e-4, 'hooks': 3e-4, 'frit': 3e-4}
# ...and also each face with an edge of KEEP_EDGE meters or more, but a glass tile (the importer's KEEP_EDGE: a thin trim strip is under the area but is seen as a line)
KEEP_EDGE = 0.015
def longest_edge(f):
    p = V[f]; return float(np.linalg.norm(p - np.roll(p, -1, axis=0), axis=1).max())
glass_names = set(n for n, m in M.items() if m.get('alpha') is not None and m['alpha'] < 1)
def face_area(f):
    p = V[f]; o = p[0]; n = np.cross(p[1:-1] - o, p[2:] - o).sum(axis=0)
    return float(np.linalg.norm(n) / 2)
face_group = []
for row in table:
    face_group += [row[1]] * row[3]
KEEP_ALL = True  # the importer's KEEP_ALL (tools/beetle-import.mjs): the card draws every face of the export, so every face is baked
if A.lod == 0 and not KEEP_ALL:
    target = np.array([face_area(f) >= KEEP.get(g, 3e-4) or (longest_edge(f) >= KEEP_EDGE and G['materials'][m] not in glass_names) for f, g, m in zip(faces, face_group, fmat)])
else:
    target = np.ones(len(faces), dtype=bool)
def make(name, idx):
    me = bpy.data.meshes.new(name)
    fs = [faces[i] for i in idx]
    used = np.unique(np.array([i for f in fs for i in f]))
    remap = -np.ones(len(V), dtype=np.int64); remap[used] = np.arange(len(used))
    me.from_pydata(V[used].tolist(), [], [[int(remap[i]) for i in f] for f in fs])
    assert len(me.polygons) == len(fs), f'the mesh lost faces: {len(me.polygons)} of {len(fs)}'
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob)
    return me, ob
tidx = np.nonzero(target)[0]
me, ob = make('beetle', tidx)
oidx = np.nonzero(~target)[0]
if len(oidx):
    ome, oob = make('occluders', oidx)
log(f'lod {A.lod}: {len(faces)} faces, {len(tidx)} baked ({len(me.loops)} corners), {len(oidx)} occluders')

# ───────── materials ─────────
# emission strengths (W/m2/sr as Blender's Emission counts) of the paints that are lamps, and which of the layout's switches turn them on: every lamp but the brakes, signals and thrusters is on in the "lights on" bake
EMIT = {'CabinLed': 6.0, 'LampDiffuser': 3.0, 'NightLampDiffuser': 2.5, 'NightLampLed': 5.0, 'HeadlampLed': 10.0, 'RingHeadlamp': 3.0, 'RoofbarLed': 8.0, 'ReverseWhite': 0.0,
        'RingSearchlamp': 3.0, 'SearchlampLed': 10.0, 'PressureGreen': 1.5, 'ChargeLamp': 1.0, 'MarkerAmber': 1.0, 'MarkerBlue': 1.0}
emit_nodes = []  # (strength input, value)
glass = set()
mats = []
for name in G['materials']:
    m = M.get(name, {'color': '#808080'})
    mat = bpy.data.materials.new(name); mat.use_nodes = True
    nt = mat.node_tree; nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    if m.get('alpha') is not None and m['alpha'] < 1:
        n = nt.nodes.new('ShaderNodeBsdfTransparent'); nt.links.new(n.outputs[0], out.inputs[0]); glass.add(name)
    elif m.get('emissive'):
        n = nt.nodes.new('ShaderNodeEmission'); n.inputs['Color'].default_value = (*lin(m['color']), 1.0)
        n.inputs['Strength'].default_value = EMIT.get(name, 2.0); emit_nodes.append((n.inputs['Strength'], EMIT.get(name, 2.0)))
        nt.links.new(n.outputs[0], out.inputs[0])
    else:
        n = nt.nodes.new('ShaderNodeBsdfPrincipled'); n.inputs['Base Color'].default_value = (*lin(m['color']), 1.0)
        n.inputs['Metallic'].default_value = min(0.25, m.get('metallic', 0.0)); n.inputs['Roughness'].default_value = max(0.5, m.get('roughness', 0.5))
        nt.links.new(n.outputs[0], out.inputs[0])
    mats.append(mat)
fm = np.array(fmat, dtype=np.int32)
for o_ in [x for x in (me, ome if len(oidx) else None) if x is not None]:
    for m_ in mats: o_.materials.append(m_)
me.polygons.foreach_set('material_index', fm[tidx])
me.update()
if len(oidx):
    ome.polygons.foreach_set('material_index', fm[oidx]); ome.update()

# ───────── the ground: a plane of rough regolith (what the wheels stand on) ─────────
gm = bpy.data.meshes.new('ground'); gob = bpy.data.objects.new('ground', gm); sc.collection.objects.link(gob)
R = 60.0
gm.from_pydata([(-R, -R, 0), (R, -R, 0), (R, R, 0), (-R, R, 0)], [], [(0, 1, 2, 3)])
gmat = bpy.data.materials.new('ground'); gmat.use_nodes = True
gp = [n for n in gmat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'][0]; gp.inputs['Base Color'].default_value = (0.22, 0.19, 0.16, 1.0); gp.inputs['Roughness'].default_value = 1.0
gm.materials.append(gmat)

# ───────── the lamps ─────────
def basis(aim):
    z = -Vector(aim).normalized()
    ref = Vector((1, 0, 0)) if abs(z.x) < 0.9 else Vector((0, 1, 0))
    y = (ref - z * ref.dot(z)).normalized()
    x = y.cross(z)
    return x, y, z

OFF = ('brake_lights', 'turn_port', 'turn_stbd', 'thrusters')  # not baked: they come and go
lights = []
for L in LAY['lights']:
    if L.get('switch') in OFF or (L.get('fill') and not A.fill) or L['name'] == 'readouts':
        continue
    kind = L['kind']
    ld = bpy.data.lights.new(L['name'], {'area': 'AREA', 'spot': 'SPOT', 'point': 'POINT'}[kind])
    ld.color = lin(L['color']); ld.energy = L['watts']
    lo = bpy.data.objects.new(L['name'], ld); sc.collection.objects.link(lo)
    lo.location = L['at']
    if kind in ('area', 'spot'):
        x, y, z = basis(L['aim'])
        from mathutils import Matrix
        lo.matrix_world = Matrix(((x.x, y.x, z.x, L['at'][0]), (x.y, y.y, z.y, L['at'][1]), (x.z, y.z, z.z, L['at'][2]), (0, 0, 0, 1)))
    if kind == 'area':
        ld.shape = 'RECTANGLE'; ld.size = L['size'][0]; ld.size_y = L['size'][1]
    elif kind == 'spot':
        ld.spot_size = math.radians(L['cone']); ld.spot_blend = 0.35; ld.shadow_soft_size = 0.05
    else:
        ld.shadow_soft_size = 0.04
    lights.append(lo)
log(f'{len(lights)} lights, {len(emit_nodes)} emissive paints')

# ───────── Cycles ─────────
sc.render.engine = 'CYCLES'
cy = sc.cycles
cy.device = 'CPU'
cy.max_bounces = 4; cy.diffuse_bounces = 4; cy.glossy_bounces = 1; cy.transmission_bounces = 2; cy.transparent_max_bounces = 12
cy.use_denoising = False
if A.threads:
    sc.render.threads_mode = 'FIXED'; sc.render.threads = A.threads
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True
bg = world.node_tree.nodes['Background']
bake = sc.render.bake
bake.target = 'VERTEX_COLORS'
bake.use_clear = True
attr = me.color_attributes.new('bk', 'FLOAT_COLOR', 'CORNER'); me.color_attributes.active_color = attr
for o in bpy.context.view_layer.objects:
    o.select_set(False)
ob.select_set(True); bpy.context.view_layer.objects.active = ob
buf = np.zeros(len(me.loops) * 4, dtype=np.float32)
lens = np.array([len(f) for f in faces]); starts = np.concatenate([[0], np.cumsum(lens)[:-1]]); total_corners = int(lens.sum())
tcorner = np.concatenate([np.arange(starts[i], starts[i] + lens[i]) for i in tidx])  # (the target object's loops, in its face order, as corners of the whole)


def setup(kind):
    on = kind == 'bounce'
    for lo in lights:
        lo.hide_render = not on
    for inp, v in emit_nodes:
        inp.default_value = v if on else 0.0
    bg.inputs['Strength'].default_value = 1.0 if kind == 'sky' else 0.0
    bg.inputs['Color'].default_value = (1.0, 1.0, 1.0, 1.0)


def run(kind):
    setup(kind)
    n = A.samples or {'ao': 64, 'sky': 64, 'bounce': 128}[kind]
    cy.samples = n
    t = time.time()
    if kind == 'ao':
        world.light_settings.distance = A.ao_distance
        bpy.ops.object.bake(type='AO')
    else:
        bake.use_pass_direct = True; bake.use_pass_indirect = True; bake.use_pass_color = False
        bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'})
    attr.data.foreach_get('color', buf)
    ct = buf.reshape(-1, 4)[:, :3].copy()
    c = np.zeros((total_corners, 3), dtype=np.float32)   # (the occluders are not baked: zeros; the packer only reads the game's own faces)
    c[tcorner] = ct
    c.astype('<f4').tofile(os.path.join(A.out, f'lod{A.lod}-{kind}.f32'))
    log(f'{kind}: {n} samples, {time.time() - t:.0f}s, mean {c.mean():.4f} p50 {np.percentile(c, 50):.4f} p99 {np.percentile(c, 99):.4f} max {c.max():.3f}')


for kind in A.bake.split(','):
    run(kind)
json.dump({'lod': A.lod, 'geometry': geo_file, 'scale': S, 'corners': total_corners, 'faces': len(faces), 'baked_faces': int(len(tidx)), 'parts': table, 'bake': A.bake.split(','), 'fill': bool(A.fill)}, open(os.path.join(A.out, f'lod{A.lod}.json'), 'w'))
log('done')
