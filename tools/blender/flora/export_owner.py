"""Space Wanderer flora: the owner's own plants, from a .blend, into the game (assets/flora/owner/flora.json + flora.bin, the format of docs/flora/README.md).

    blender -b my_trees.blend -P tools/blender/flora/export_owner.py -- [--out assets/flora/owner] [--atlas my_atlas.png]

Objects named <species>_v<n>_lod<k> (species one of the game's ids: tools/blender/flora/species.py SPECIES, e.g. oak_v0_lod0, oak_v0_lod1, oak_v0_lod2; n from 0, every variant
needs all three levels) take the place of the generated species of that id; a species not in the .blend keeps the generated one. Per object:
  - meters, +Z up, the foot of the trunk at the object's origin (its transforms are applied on export);
  - one UV map, into the game's atlas (assets/flora/flora-tex.png; or --atlas, which is then copied over it: keep the generated tiles where you still use them);
  - material slots by name: anything starting "leaf" or "foliage" is alpha-tested foliage (two-sided, light through it, wrap light); "alien" adds the world's hue; "glow" lights at night;
    any other slot is bark (opaque);
  - optional attributes (point domain): "ao" (FLOAT, 0..1, baked occlusion; default 1), "wind" (FLOAT_COLOR: trunk sway, branch bend, leaf flutter, phase, all 0..1; default: the trunk's
    sway by the height share squared, a leaf's flutter 1 on foliage). A plant made by build_flora.py inside Blender has both already.
"""
import json
import math
import os
import struct
import sys

import bpy  # noqa: E402  (run inside Blender)

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from flora_lib import M_ALPHA, M_FOLIAGE, M_ALIEN, M_GLOW  # noqa: E402
from build_flora import STRIDE  # noqa: E402


def args_of():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    opt = lambda n, d=None: a[a.index(n) + 1] if n in a else d
    root = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
    return dict(out=opt('--out', os.path.join(root, 'assets', 'flora', 'owner')), atlas=opt('--atlas'))


def mat_flags(name):
    n = (name or '').lower()
    f = 0
    if n.startswith('leaf') or n.startswith('foliage'):
        f |= M_ALPHA | M_FOLIAGE
    if 'alien' in n:
        f |= M_ALIEN
    if 'glow' in n:
        f |= M_GLOW
    return f


def mesh_of(ob):
    """The object's triangles in the game's vertex layout: (vertex bytes, indices, bounds)."""
    dg = bpy.context.evaluated_depsgraph_get()
    eo = ob.evaluated_get(dg)
    me = eo.to_mesh()
    me.transform(ob.matrix_world)
    me.calc_loop_triangles()
    uvl = me.uv_layers.active
    ao = me.attributes.get('ao')
    wind = me.attributes.get('wind')
    H = max((v.co.z for v in me.vertices), default=1.0) or 1.0
    out, idx, seen = bytearray(), [], {}
    q = lambda x: max(-127, min(127, int(round(x * 127))))
    u16 = lambda x: max(0, min(65535, int(round(x * 65535))))
    u8 = lambda x: max(0, min(255, int(round(x * 255))))
    lo, hi = [1e9] * 3, [-1e9] * 3
    for tri in me.loop_triangles:
        flags = mat_flags(me.materials[tri.material_index].name if me.materials and tri.material_index < len(me.materials) and me.materials[tri.material_index] else '')
        for li in tri.loops:
            vi = me.loops[li].vertex_index
            co, n = me.vertices[vi].co, me.loops[li].normal
            uv = uvl.data[li].uv if uvl else (0.5, 0.5)
            key = (vi, round(uv[0], 6), round(uv[1], 6), flags, round(n.x, 3), round(n.y, 3), round(n.z, 3))
            k = seen.get(key)
            if k is None:
                a = ao.data[vi].value if ao else 1.0
                w = tuple(wind.data[vi].color) if wind else ((max(0.0, co.z) / H) ** 2, 0.0, 1.0 if flags & M_FOLIAGE else 0.0, 0.0)
                out += struct.pack('<3f4b2H4B4B', co.x, co.y, co.z, q(n.x), q(n.y), q(n.z), 0, u16(uv[0]), u16(1 - uv[1]), u8(a), flags, 0, 0, u8(w[0]), u8(w[1]), u8(w[2]), u8(w[3] % 1.0))
                k = seen[key] = len(seen)
                for d in range(3):
                    lo[d] = min(lo[d], co[d]); hi[d] = max(hi[d], co[d])
            idx.append(k)
    eo.to_mesh_clear()
    return out, idx, lo, hi


def main():
    o = args_of()
    os.makedirs(o['out'], exist_ok=True)
    found = {}
    for ob in bpy.data.objects:
        if ob.type != 'MESH':
            continue
        parts = ob.name.rsplit('_', 2)
        if len(parts) != 3 or not parts[1].startswith('v') or not parts[2].startswith('lod'):
            continue
        try:
            v, k = int(parts[1][1:]), int(parts[2][3:])
        except ValueError:
            continue
        found.setdefault(parts[0], {}).setdefault(v, {})[k] = ob
    gen = json.load(open(os.path.join(HERE, '..', '..', '..', 'assets', 'flora', 'flora.json')))
    known = {s['id']: s for s in gen['species']}
    vbuf, ibuf, species = bytearray(), [], []
    for sid, vars_ in sorted(found.items()):
        if sid not in known:
            print(f'{sid}: not a species of the game (tools/blender/flora/species.py): left out')
            continue
        row = {'id': sid, 'kind': known[sid]['kind'], 'stiff': known[sid]['stiff'], 'family': known[sid]['family'], 'variants': []}
        for v in sorted(vars_):
            lods = vars_[v]
            if sorted(lods) != [0, 1, 2]:
                print(f'{sid}_v{v}: needs lod0, lod1 and lod2 (has {sorted(lods)}): left out')
                continue
            var = {'lods': []}
            for k in range(3):
                vb, ix, lo, hi = mesh_of(lods[k])
                base = len(vbuf) // STRIDE
                vbuf += vb
                var['lods'].append({'first': len(ibuf), 'count': len(ix), 'verts': len(vb) // STRIDE, 'tris': len(ix) // 3})
                ibuf.extend(base + i for i in ix)
                if k == 0:
                    r = max(math.hypot(x, y) for x in (lo[0], hi[0]) for y in (lo[1], hi[1]))
                    var.update({'h': round(hi[2], 3), 'r': round(r, 3), 'zmin': round(lo[2], 3), 'box': [round(x, 3) for x in (*lo, *hi)]})
            row['variants'].append(var)
        if row['variants']:
            species.append(row)
            print(f"{sid}: {len(row['variants'])} variants")
    while len(vbuf) % 4:
        vbuf += b'\0'
    out = {'version': 1, 'note': 'the owner\'s plants (tools/blender/flora/export_owner.py)', 'stride': STRIDE, 'layout': gen['layout'], 'materials': gen['materials'], 'atlas': gen['atlas'],
           'species': species, 'vertexBytes': len(vbuf), 'indexOffset': len(vbuf), 'indexCount': len(ibuf)}
    with open(os.path.join(o['out'], 'flora.bin'), 'wb') as f:
        f.write(vbuf)
        f.write(struct.pack(f'<{len(ibuf)}I', *ibuf))
    with open(os.path.join(o['out'], 'flora.json'), 'w') as f:
        json.dump(out, f, indent=1)
    if o['atlas']:
        import shutil
        shutil.copyfile(o['atlas'], os.path.join(HERE, '..', '..', '..', 'assets', 'flora', 'flora-tex.png'))
    print(f'{len(species)} species -> {o["out"]}')


if __name__ == '__main__':
    main()
