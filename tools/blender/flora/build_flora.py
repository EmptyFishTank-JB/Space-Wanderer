"""Space Wanderer flora: build the game's plant files (assets/flora/flora.json, flora.bin, flora-tex.png) from species.py.

    python3 tools/blender/flora/build_flora.py [--out assets/flora] [--only oak,pine]
    blender -b -P tools/blender/flora/build_flora.py -- [--out assets/flora] [--blend flora.blend]   (also builds every mesh as a Blender object, and saves the .blend)

Deterministic: the same files on every run (every plant's draws come from its species and variant: flora_lib.rng_for). The format is docs/flora/README.md's.
"""
import inspect
import json
import math
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import flora_lib as F  # noqa: E402
from species import SPECIES  # noqa: E402

STRIDE = 28
LODS = 3


def args_of():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    opt = lambda n, d=None: a[a.index(n) + 1] if n in a else d
    root = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
    return dict(out=opt('--out', os.path.join(root, 'assets', 'flora')), only=(opt('--only') or '').split(',') if opt('--only') else None, blend=opt('--blend'))


def pack_vertex(buf, m, i):
    p, n, t, ao, mat, w = m.P[i], m.N[i], m.UV[i], m.AO[i], m.MAT[i], m.W[i]
    q = lambda x: max(-127, min(127, int(round(x * 127))))
    u16 = lambda x: max(0, min(65535, int(round(x * 65535))))
    u8 = lambda x: max(0, min(255, int(round(x * 255))))
    buf += struct.pack('<3f4b2H4B4B', p[0], p[1], p[2], q(n[0]), q(n[1]), q(n[2]), 0, u16(t[0]), u16(t[1]), u8(ao), mat & 255, 0, 0, u8(w[0]), u8(w[1]), u8(w[2]), u8(w[3] % 1.0))


def build(species_row, variant, lod):
    fn = species_row['fn']
    rng = F.rng_for(species_row['id'], variant)
    if 'variant' in inspect.signature(fn).parameters:
        return fn(rng, lod, variant=variant)
    return fn(rng, lod)


def main():
    o = args_of()
    os.makedirs(o['out'], exist_ok=True)
    vbuf, ibuf = bytearray(), []
    out = {'version': 1, 'note': 'Space Wanderer flora (docs/flora/README.md): built by tools/blender/flora/build_flora.py; do not edit by hand',
           'stride': STRIDE, 'layout': {'position': [0, 'f32x3'], 'normal': [12, 'snorm8x4'], 'uv': [16, 'unorm16x2'], 'aoMat': [20, 'unorm8x4 (ao, material flags, 0, 0)'], 'wind': [24, 'unorm8x4 (trunk, branch, leaf, phase)']},
           'materials': {'alpha': F.M_ALPHA, 'foliage': F.M_FOLIAGE, 'alien': F.M_ALIEN, 'glow': F.M_GLOW},
           'atlas': {'file': 'flora-tex.png', 'size': F.ATLAS, 'tile': F.TILE, 'tiles': {k: list(v) for k, v in F.TILES.items()}}, 'species': []}
    blender = None
    try:
        import bpy  # noqa: F401
        blender = bpy
    except ImportError:
        pass
    total_tris = [0, 0, 0]
    for sp in SPECIES:
        if o['only'] and sp['id'] not in o['only']:
            continue
        row = {'id': sp['id'], 'kind': sp['kind'], 'stiff': sp['stiff'], 'family': sp['family'], 'variants': []}
        for v in range(sp['variants']):
            var = {'lods': []}
            lo, hi = None, None
            for lod in range(LODS):
                m = build(sp, v, lod)
                if lod == 0:
                    lo, hi = m.bounds()
                base = len(vbuf) // STRIDE
                for i in range(len(m.P)):
                    pack_vertex(vbuf, m, i)
                first = len(ibuf)
                ibuf.extend(base + i for i in m.I)
                var['lods'].append({'first': first, 'count': len(m.I), 'verts': len(m.P), 'tris': m.tris})
                total_tris[lod] += m.tris
                if blender:
                    to_blender(blender, f"{sp['id']}_v{v}_lod{lod}", m)
            r = max(math.hypot(lo[0], lo[1]), math.hypot(hi[0], lo[1]), math.hypot(lo[0], hi[1]), math.hypot(hi[0], hi[1]))
            var.update({'h': round(hi[2], 3), 'r': round(r, 3), 'zmin': round(lo[2], 3), 'box': [round(x, 3) for x in (*lo, *hi)]})
            row['variants'].append(var)
        out['species'].append(row)
        print(f"{sp['id']:13s} " + '  '.join(f"v{i}: {x['h']:5.1f} m, {'/'.join(str(l['tris']) for l in x['lods'])} tris" for i, x in enumerate(row['variants'])))
    while len(vbuf) % 4:
        vbuf += b'\0'
    out['vertexBytes'] = len(vbuf)
    out['indexOffset'] = len(vbuf)
    out['indexCount'] = len(ibuf)
    with open(os.path.join(o['out'], 'flora.bin'), 'wb') as f:
        f.write(vbuf)
        f.write(struct.pack(f'<{len(ibuf)}I', *ibuf))
    with open(os.path.join(o['out'], 'flora.json'), 'w') as f:
        json.dump(out, f, indent=1)
    atlas = F.paint_atlas()
    from PIL import Image
    Image.fromarray(atlas, 'RGBA').save(os.path.join(o['out'], 'flora-tex.png'), optimize=True)
    print(f'{len(vbuf) // STRIDE} vertices, {len(ibuf) // 3} triangles (lod0 {total_tris[0]}, lod1 {total_tris[1]}, lod2 {total_tris[2]}), {(len(vbuf) + 4 * len(ibuf)) / 1e6:.2f} MB -> {o["out"]}')
    if blender and o['blend']:
        blender.ops.wm.save_as_mainfile(filepath=os.path.abspath(o['blend']))


def to_blender(bpy, name, m):
    """The mesh as a Blender object (game frame = Blender's: +Z up), its uv and the flora's attributes kept as color/float attributes, so export_owner.py can read a generated plant back."""
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(p) for p in m.P], [], [tuple(m.I[i:i + 3]) for i in range(0, len(m.I), 3)])
    uvl = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            uvl.data[li].uv = (m.UV[vi][0], 1 - m.UV[vi][1])
    for nm, vals in (('ao', m.AO), ('mat', [float(x) for x in m.MAT])):
        a = me.attributes.new(nm, 'FLOAT', 'POINT')
        a.data.foreach_set('value', vals)
    w = me.attributes.new('wind', 'FLOAT_COLOR', 'POINT')
    w.data.foreach_set('color', [c for x in m.W for c in x])
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)


if __name__ == '__main__':
    main()
