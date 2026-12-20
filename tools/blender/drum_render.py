"""Renders for the drum2 and drum3 station (Cycles, CPU): the exterior turntable, the front with the slot and the approach lights lit, a cutaway showing the hangar
and the ring of bays between the hulls, the inside of the hangar with its clear wide pads, and a bay with a ship lowered into it. Each at full size and in the
game's pixel look (320 x 180 through the game's palette and dither, x4). The geometry is drumlib.py's, the same functions the game's models are built from
(no bake: plain colors per material).

    bpyenv/bin/python tools/blender/drum_render.py --out docs/models/drum2 [--what turntable,front,cutaway,hangar,bay] [--samples 24] [--size 1280]
"""
import bpy, bmesh, math, os, sys, importlib.util
import numpy as np
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import drumlib as D
from hdlib import Builder, G

spec = importlib.util.spec_from_file_location('drum_pixel', os.path.join(HERE, 'drum_pixel.py')); PX = importlib.util.module_from_spec(spec); spec.loader.exec_module(PX)
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
opt = {'out': '.', 'what': 'turntable,front,cutaway,hangar,bay', 'samples': '24', 'size': '1280', 'glb': '', 'lod': '0'}   # (--glb file: the built hull with its baked atlas instead of the plain colors; --lod n: which of its LODs)
for i, a in enumerate(argv):
    if a.startswith('--') and i + 1 < len(argv): opt[a[2:]] = argv[i + 1]
OUT = opt['out']; os.makedirs(OUT, exist_ok=True)
SAMPLES, WIDTH = int(opt['samples']), int(opt['size'])
WHAT = opt['what'].split(',')

def build(name, fn, lod=0, cut=None):
    """One model's objects, from drumlib: a Blender object with the mesh's materials; cut: a box (center, half sizes in game frame) removed with a boolean."""
    B = Builder(name, lod); D.mats(B); D.parts(B); fn(B)
    ob = B.to_object(); ob.name = name
    return B, ob

def add_quads(name, quads, color, strength=6.0):
    """Emissive quads (game-frame corner lists) as one object."""
    me = bpy.data.meshes.new(name); verts, faces = [], []
    for q in quads:
        i = len(verts); verts += [(p[0], -p[1], p[2]) for p in q]; faces.append((i, i + 1, i + 2, i + 3))
    me.from_pydata(verts, [], faces); me.update()
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (0, 0, 0, 1); b.inputs['Emission Color'].default_value = [c / 255 for c in color] + [1]; b.inputs['Emission Strength'].default_value = strength
    me.materials.append(m); ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    return ob

def sq(c, du, dv, n):
    """A square in the plane normal to axis n (0 x, 1 y, 2 z) around c."""
    ax = [(1, 2), (0, 2), (0, 1)][n]
    pts = []
    for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
        p = list(c); p[ax[0]] += a * du; p[ax[1]] += b * dv; pts.append(tuple(p))
    return pts

def lamps():
    """The lights the game draws, as emissive quads: the slot's, the approach rings', the name strip."""
    xo = D.HALF_L + 1.0; hw, hh = D.SLOT_W / 2, D.SLOT_H / 2
    out = {'green': [], 'red': [], 'blue': [], 'amber': []}
    for i in range(5):
        z = -hh + 6 + i * ((D.SLOT_H - 12) / 4)
        out['green'].append(sq((xo, hw + 7, z), 0, 0, 0)) if False else None
        out['green'].append([(xo, hw + 4, z - 2.5), (xo, hw + 10, z - 2.5), (xo, hw + 10, z + 2.5), (xo, hw + 4, z + 2.5)])
        out['red'].append([(xo, -hw - 10, z - 2.5), (xo, -hw - 4, z - 2.5), (xo, -hw - 4, z + 2.5), (xo, -hw - 10, z + 2.5)])
    for k in range(1, 13):
        x = D.HALF_L + 250 * k; s = 6 + k * .4
        def Q(y, z): return [(x, y - s, z - s), (x, y + s, z - s), (x, y + s, z + s), (x, y - s, z + s)]
        out['green'].append(Q(hw + 10, 0)); out['red'].append(Q(-hw - 10, 0)); out['blue'] += [Q(0, hh + 14), Q(0, -hh - 14)]
    for i in range(-6, 7): out['blue'].append([(xo, i * 30 - 8, hh + 14 + 40), (xo, i * 30 + 8, hh + 14 + 40), (xo, i * 30 + 8, hh + 14 + 46), (xo, i * 30 - 8, hh + 14 + 46)])
    return out

def platforms(B, which=None):
    """The pads' platforms (deck, hazard border, a post), for the hangar shots."""
    for p in D.pad_list():
        if which and p['n'] not in which: continue
        F = D.Frame(p['c'], (1.0, 0.0, 0.0), p['t'] if 't' in p else (0.0, p['up'][2], -p['up'][1]), p['up'])
        ln, wd = D.PAD_SIZES[p['size']]; b = {'S': 2.5, 'M': 4, 'L': 6}[p['size']]
        D.obox(B, F.pt(0, 0, -1.0), F.axes(), (ln / 2, wd / 2, 1.2), 'steel', 'hull')
        D.obox(B, F.pt(0, 0, 0.15), F.axes(), (ln / 2 - b, wd / 2 - b, .12), 'deck', 'hull', skip=(5,))
        for (x, y, sx, sy) in ((0, wd / 2 - b / 2, ln / 2, b / 2), (0, -wd / 2 + b / 2, ln / 2, b / 2), (ln / 2 - b / 2, 0, b / 2, wd / 2 - b), (-ln / 2 + b / 2, 0, b / 2, wd / 2 - b)):
            D.obox(B, F.pt(x, y, 0.2), F.axes(), (sx, sy, .12), 'hazard', 'hull', skip=(5,))

def ship_standin(B, F, ln=60.0, wd=36.0, h=10.0):
    """A ship-sized stand-in (a wedge and a canopy) in a pad's frame."""
    D.obox(B, F.pt(0, 0, h / 2 + 1), F.axes(), (ln / 2, wd / 2 * .5, h / 2), 'hull_g', 'hull')
    D.obox(B, F.pt(-ln * .05, 0, h / 2 + 1), F.axes(), (ln * .32, wd / 2, h * .22), 'hull_w', 'hull')
    D.obox(B, F.pt(ln * .22, 0, h + 2.4), F.axes(), (ln * .1, wd * .15, h * .2), 'glass', 'hull')
    for s in (-1, 1): D.obox(B, F.pt(-ln / 2, s * wd * .25, h * .5), F.axes(), (2.0, 3.0, 2.5), 'nozzle', 'hull')

def boolean_cut(obs, center, half):
    cut = bpy.data.objects.new('cutter', None)
    bpy.ops.mesh.primitive_cube_add(size=2, location=(center[0], -center[1], center[2])); cb = bpy.context.object; cb.scale = half; cb.name = 'cutter'
    for ob in obs:
        m = ob.modifiers.new('cut', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = cb; m.solver = 'FLOAT'
    cb.hide_render = True; cb.hide_viewport = True
    return cb

def world(strength=0.5):
    w = bpy.data.worlds.new('space'); sc.world = w; w.use_nodes = True
    nt = w.node_tree; nt.nodes.clear()
    bg = nt.nodes.new('ShaderNodeBackground'); wo = nt.nodes.new('ShaderNodeOutputWorld')
    tc = nt.nodes.new('ShaderNodeTexCoord'); vo = nt.nodes.new('ShaderNodeTexVoronoi'); vo.inputs['Scale'].default_value = 340; vo.feature = 'F1'
    ramp = nt.nodes.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].position = 0.0; ramp.color_ramp.elements[1].position = 0.04
    ramp.color_ramp.elements[0].color = (1, 1, 1, 1); ramp.color_ramp.elements[1].color = (0.003, 0.004, 0.009, 1)
    nt.links.new(tc.outputs['Generated'], vo.inputs['Vector']); nt.links.new(vo.outputs['Distance'], ramp.inputs['Fac']); nt.links.new(ramp.outputs['Color'], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = strength; nt.links.new(bg.outputs['Background'], wo.inputs['Surface'])

def light(kind, energy, color, rot=None, loc=None, size=None):
    l = bpy.data.lights.new(kind, kind.upper()); l.energy = energy; l.color = color
    if kind == 'sun': l.angle = math.radians(0.6)
    if kind == 'point': l.shadow_soft_size = size or 8.0
    ob = bpy.data.objects.new(kind, l); bpy.context.scene.collection.objects.link(ob)
    if rot: ob.rotation_euler = rot
    if loc: ob.location = (loc[0], -loc[1], loc[2])
    return ob

sc = bpy.context.scene
def setup(res_w, res_h, samples):
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = samples; sc.cycles.use_denoising = True
    try: sc.cycles.denoiser = 'OPENIMAGEDENOISE'
    except Exception: pass
    sc.render.resolution_x, sc.render.resolution_y = res_w, res_h; sc.render.resolution_percentage = 100
    sc.view_settings.view_transform = 'Standard'
camO = None
def camera():
    global camO
    cam = bpy.data.cameras.new('cam'); cam.clip_start = 0.3; cam.clip_end = 40000
    camO = bpy.data.objects.new('cam', cam); sc.collection.objects.link(camO); sc.camera = camO
    return cam
def look(pos, target, lens=35, up=(0, 0, 1)):
    P = Vector((pos[0], -pos[1], pos[2])); T = Vector((target[0], -target[1], target[2]))
    camO.location = P; camO.data.lens = lens
    z = (P - T).normalized(); x = Vector(up).cross(z).normalized(); y = z.cross(x)
    camO.rotation_euler = Matrix([[x[0], y[0], z[0]], [x[1], y[1], z[1]], [x[2], y[2], z[2]]]).to_euler()

def shoot(name, pos, target, lens=35, up=(0, 0, 1)):
    """Full size and the pixel look (320 x 180 native, through the game's palette and dither, x4)."""
    look(pos, target, lens, up)
    setup(WIDTH, WIDTH * 9 // 16, SAMPLES)
    sc.render.filepath = os.path.join(OUT, f'{name}.png'); bpy.ops.render.render(write_still=True)
    setup(320, 180, max(48, SAMPLES * 3))
    sc.render.filepath = os.path.join('/tmp', f'_px_{name}.png'); bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(sc.render.filepath); w, h = img.size
    a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1, :, :3]
    a = np.clip(a, 0, 1) ** (1 / 2.2) if False else a
    q = PX.upscale(PX.quantize(a, 'c256', 4), 4)
    out = bpy.data.images.new('px', q.shape[1], q.shape[0], alpha=False)
    rgba = np.ones((q.shape[0], q.shape[1], 4), np.float32); rgba[..., :3] = q
    out.pixels.foreach_set(rgba[::-1].reshape(-1)); out.filepath_raw = os.path.join(OUT, f'{name}-px.png'); out.file_format = 'PNG'; out.save()
    bpy.data.images.remove(img); bpy.data.images.remove(out)
    print('wrote', name, flush=True)

def clear():
    global sc
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene

# ───────── the exterior: a turntable of the hull and the front with its lights ─────────
def hull_scene(front_lamps=False):
    clear(); world(); camera()
    if opt['glb']:
        bpy.ops.import_scene.gltf(filepath=opt['glb'])
        for ob in list(bpy.data.objects):
            if ob.type == 'MESH' and ob.name != f"lod{opt['lod']}": bpy.data.objects.remove(ob, do_unlink=True)
    else:
        B, hull = build('hull', lambda B: D.build_hull(B, int(opt['lod']), attach=False))
    light('sun', 4.5, (1.0, 0.96, 0.9), rot=(0.9, 0.3, 0.8)); light('sun', 0.5, (0.55, 0.7, 1.0), rot=(2.2, 0.2, -2.0))
    if front_lamps:
        L = lamps()
        for k, col in (('green', (90, 255, 140)), ('red', (255, 90, 80)), ('blue', (200, 230, 255))): add_quads(k, L[k], col, 3.0)

if 'turntable' in WHAT:
    hull_scene()
    for i in range(6):
        a = i * math.pi / 3 + 0.5
        shoot(f'exterior-{i + 1}', (4300 * math.cos(a) * 0.55 + 1400, 4300 * math.sin(a), 1500 + 300 * math.sin(a)), (0, 0, 0), 32)
if 'detail' in WHAT:
    hull_scene(True)
    for name, pos, tgt, lens in (('d-front-300', (1200, 150, 70), (900, 0, 20), 28), ('d-side-100', (330, 1000, 150), (-120, 900, 30), 28), ('d-corner', (1260, 760, 560), (820, 400, 330), 28),
                                 ('d-name', (-250, 1900, 100), (-100, 900, 20), 35), ('d-back', (-3200, 1500, 900), (-600, 0, 0), 35), ('d-back-close', (-1500, 700, 380), (-900, 120, 80), 30),
                                 ('d-slot', (1080, 60, 30), (900, 0, 0), 30), ('d-girder', (700, 1180, 520), (527, 900, 380), 30), ('d-hull-side', (300, 2600, 500), (0, 0, 0), 35)):
        shoot(name, pos, tgt, lens)
if 'front' in WHAT:
    hull_scene(True)
    shoot('front', (4700, 700, 520), (900, 0, 0), 35)
    shoot('front-close', (1900, 340, 190), (900, 0, 0), 35)

# ───────── the cutaway: a quarter of the hull taken away: the hangar, its pads, the bays under them and the ring between the hulls ─────────
if 'cutaway' in WHAT:
    clear(); world(0.4); camera()
    objs = []
    B, o = build('hull', lambda B: D.build_hull(B, 1, attach=False)); objs.append(o)
    B, o = build('hangar', lambda B: (D.build_hangar(B, 0), platforms(B))); objs.append(o)
    def bays(B):
        for p in D.pad_list():
            D.build_bay(B, p['size'], D.bay_frame(p))
    B, o = build('bays', bays); objs.append(o)
    B, o = build('ring', lambda B: D.build_ring(B)); objs.append(o)
    boolean_cut(objs, (-150, 700, -700), (1500, 700, 700))
    light('sun', 4.5, (1.0, 0.96, 0.9), rot=(1.2, -0.4, -0.5)); light('sun', 2.6, (0.7, 0.8, 1.0), rot=(0.4, 0.2, 2.4)); light('sun', 1.6, (0.9, 0.9, 1.0), rot=(2.6, 0.5, 0.3))
    shoot('cutaway', (2600, 2600, -1900), (-100, -150, -250), 34)
    shoot('cutaway-end', (2200, 1500, -1100), (-200, -80, -280), 40)

# ───────── inside the hangar: the pads clear and wide ─────────
if 'hangar' in WHAT:
    clear(); world(0.05); camera()
    def hang(B): D.build_hangar(B, 0); platforms(B)
    build('hangar', hang)
    for x in (600, 350, 100, -150, -400, -650):
        for (y, z) in ((0, 0), (200, 100), (-200, 100), (200, -100), (-200, -100)): light('point', 2.2e4, (1.0, 0.96, 0.88), loc=(x, y, z), size=14)
    shoot('hangar', (690, 0, -60), (-420, 0, -330), 30)
    shoot('hangar-wall', (300, -60, 40), (-300, 160, 40), 28, up=(0, 0, 1))

# ───────── a bay with a ship lowered into it ─────────
if 'bay' in WHAT:
    clear(); world(0.02); camera()
    def bay(B):
        D.build_bay(B, 'L'); F = D.Frame((0, 0, -(D.BAY_DEPTH['L'] - D.BAY_DECK) - 1.2)); ship_standin(B, F, 60, 36, 10)
        # the platform on its cradle
        D.obox(B, F.pt(0, 0, -.6), F.axes(), (85, 63.75, 1.2), 'steel', 'hull'); D.obox(B, F.pt(0, 0, .15), F.axes(), (79, 57.75, .12), 'deck', 'hull', skip=(5,))
    build('bay', bay)
    for (x, y) in ((60, -40), (-60, 40), (0, 0), (60, 40), (-60, -40)): light('point', 1.6e4, (1.0, 0.96, 0.88), loc=(x, y, -14), size=6)
    shoot('bay', (80, -50, -28), (-30, 12, -44), 32)
    shoot('bay-2', (-85, 55, -22), (30, -10, -46), 30)
print('done', flush=True)
