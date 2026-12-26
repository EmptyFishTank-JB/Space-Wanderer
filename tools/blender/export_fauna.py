"""Export a creature made in Blender to the game's fauna handover (assets/fauna/<id>/), for tools/fauna-import.mjs. docs/fauna/README.md, "Your own creatures".

Run inside Blender:   blender my-creature.blend --background --python tools/blender/export_fauna.py -- --id my-creature --kind grazer [--name "My creature"]
or with the bpy module:  bpyenv/bin/python tools/blender/export_fauna.py --blend my-creature.blend --id my-creature --kind grazer
Then:                 node tools/fauna-import.mjs my-creature        (writes src/fauna/data/my-creature.js)

What the .blend needs (the README has it in full):
- Meters, facing +X, Z up, the feet on Z = 0, the origin on the ground under the middle of the body. (The game's +y is to the animal's right: Blender's -Y.)
- One armature. Its bones are the rig's parts, named as the game's rig knows them: `body` (the root), `neck`, `head`, `tail`, the legs `fl`, `fr`, `hl`, `hr`
  (and `ml`, `mr` for six) each as `<leg>_up`, `<leg>_low`, `<leg>_foot`; a flier's `wing_l_in`, `wing_l_out`, `wing_r_in`, `wing_r_out`; a swimmer's `rear`,
  `ffl_up`, `ffl_low`, `ffr_up`, `ffr_low`. Any other bone (ears, horns, a crest) rides on its parent. A bone's head is its pivot.
- The levels of detail: three collections `LOD0`, `LOD1`, `LOD2` (or mesh objects named `*_lod0`, `*_lod1`, `*_lod2`), each with mesh objects parented to the
  armature (an Armature modifier), every vertex weighted to its bones; each face goes wholly with the bone that holds most of its weight (rigid parts).
- Materials: their names are the materials' names; one image texture for all of them (the first Image Texture node found), saved as textures/<id>.png. A
  material named `eye` or with emission is its own light. A face of a material whose name ends in `_2s` (or with backface culling off) is two-sided.
- A muzzle: an empty named `muzzle` at the mouth (the grazing pose puts it to the ground). Animation actions are not exported: the game's rig animates the
  parts (walk, run, graze, look; flap and glide; swim) from the bones' names and places.
"""
import argparse, json, os, shutil, sys
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..', '..', 'assets', 'fauna')


def args():
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    ap = argparse.ArgumentParser()
    ap.add_argument('--id', required=True)
    ap.add_argument('--kind', default='grazer', choices=['grazer', 'runner', 'flier', 'swimmer'])
    ap.add_argument('--name', default=None)
    ap.add_argument('--blend', default=None)
    ap.add_argument('--out', default=None)
    return ap.parse_args(argv)


def game(v):
    """Blender's frame (facing +X, Z up, Y to the left) to the game's (+x ahead, +y right, +z up)."""
    return [round(float(v.x), 4) + 0.0, round(float(-v.y), 4) + 0.0, round(float(v.z), 4) + 0.0]


def level_objects(k):
    col = bpy.data.collections.get(f'LOD{k}')
    objs = [o for o in col.all_objects if o.type == 'MESH'] if col else []
    if not objs:
        objs = [o for o in bpy.data.objects if o.type == 'MESH' and o.name.lower().endswith(f'_lod{k}')]
    return objs


def bones_of(arm):
    out = []
    for b in arm.data.bones:  # (Blender lists a bone after its parent)
        out.append({'name': b.name, 'parent': b.parent.name if b.parent else None, 'pivot': game(arm.matrix_world @ b.head_local)})
    if not out or out[0]['parent'] is not None:
        raise SystemExit('the armature needs one root bone (body)')
    return out


def texture_image():
    for m in bpy.data.materials:
        if m.use_nodes:
            for n in m.node_tree.nodes:
                if n.type == 'TEX_IMAGE' and n.image:
                    return n.image
    return None


def emissive(m):
    if m.name.lower() == 'eye':
        return True
    if m.use_nodes:
        for n in m.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED' and 'Emission Strength' in n.inputs and n.inputs['Emission Strength'].default_value > 0.01:
                col = n.inputs['Emission Color'].default_value if 'Emission Color' in n.inputs else (0, 0, 0, 1)
                if max(col[:3]) > 0.01:
                    return True
    return False


def hexcolor(m):
    c = m.diffuse_color
    return '#%02x%02x%02x' % tuple(max(0, min(255, int(round(x ** (1 / 2.2) * 255)))) for x in c[:3])


def export_level(objs, bones, k, matnames):
    names = [b['name'] for b in bones]
    faces, parts = [], {n: [] for n in names}
    dg = bpy.context.evaluated_depsgraph_get()
    for o in objs:
        # (the mesh at rest: its armature's pose ignored, so the parts are where they are modeled)
        arm_mods = [m for m in o.modifiers if m.type == 'ARMATURE']
        for m in arm_mods:
            m.show_viewport = False
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        uvl = me.uv_layers.active.data if me.uv_layers.active else None
        groups = {g.index: g.name for g in o.vertex_groups}
        mw, nw = o.matrix_world, o.matrix_world.to_3x3().inverted().transposed()
        for tri in me.loop_triangles:
            w = {}
            for vi in tri.vertices:
                for g in me.vertices[vi].groups:
                    n = groups.get(g.group)
                    if n in parts:
                        w[n] = w.get(n, 0) + g.weight
            part = max(w, key=w.get) if w else names[0]
            mat = o.material_slots[tri.material_index].material if o.material_slots else None
            mname = mat.name if mat else 'default'
            if mname not in matnames:
                matnames[mname] = mat
            fid = f'f{len(faces)}'
            vs = [game(mw @ me.vertices[vi].co) for vi in tri.vertices]
            ns = [game((nw @ Vector(tri.split_normals[i])).normalized()) for i in range(3)]
            uv = [[round(float(uvl[li].uv[0]), 4) + 0.0, round(1 - float(uvl[li].uv[1]), 4) + 0.0] if uvl else [0.0, 0.0] for li in tri.loops]
            # (the game's y is turned over, so each triangle is wound the other way)
            f = {'id': fid, 'material': mname, 'vertices': [vs[0], vs[2], vs[1]], 'uv': [uv[0], uv[2], uv[1]], 'normals': [ns[0], ns[2], ns[1]]}
            if mname.endswith('_2s') or (mat is not None and not getattr(mat, 'use_backface_culling', True)):
                f['twoSided'] = True
            faces.append(f)
            parts[part].append(fid)
        ev.to_mesh_clear()
        for m in arm_mods:
            m.show_viewport = True
    return faces, parts


def main():
    a = args()
    if a.blend:
        bpy.ops.wm.open_mainfile(filepath=os.path.abspath(a.blend))
    arm = next((o for o in bpy.data.objects if o.type == 'ARMATURE'), None)
    if not arm:
        raise SystemExit('no armature: the rig\'s parts are its bones')
    bones = bones_of(arm)
    out = a.out or os.path.join(ROOT, a.id)
    os.makedirs(os.path.join(out, 'textures'), exist_ok=True)
    matnames, levels = {}, []
    for k in range(3):
        objs = level_objects(k)
        if not objs:
            raise SystemExit(f'no meshes for level {k}: a collection LOD{k}, or mesh objects named *_lod{k}')
        levels.append(export_level(objs, bones, k, matnames))
    pts = [v for f in levels[0][0] for v in f['vertices']]
    bounds = {'min': [min(p[i] for p in pts) for i in range(3)], 'max': [max(p[i] for p in pts) for i in range(3)]}
    mz = bpy.data.objects.get('muzzle')
    header = {'id': a.id, 'name': a.name or a.id, 'kind': a.kind, 'rig': 'parts', 'units': 'm', 'axes': '+x ahead, +y right, +z up', 'bounds': bounds,
              'dimensions': {'length': round(bounds['max'][0] - bounds['min'][0], 4), 'width': round(bounds['max'][1] - bounds['min'][1], 4), 'height': round(bounds['max'][2], 4)},
              'bones': bones, 'landmarks': {'muzzle': game(mz.matrix_world.translation)} if mz else {}}
    for k, (faces, parts) in enumerate(levels):
        geo = {'assetType': 'fauna', 'fauna': {**header, 'lod': k}, 'parts': [{'name': b['name'], 'list': 'exterior', 'faces': parts[b['name']]} for b in bones], 'exterior': faces}
        with open(os.path.join(out, 'geometry.json' if k == 0 else f'geometry-lod{k}.json'), 'w') as fh:
            json.dump(geo, fh, separators=(',', ':'))
        print(f'level {k}: {len(faces)} triangles')
    img = texture_image()
    if not img:
        raise SystemExit('no image texture: the game wants one texture for the creature')
    tex = os.path.join(out, 'textures', f'{a.id}.png')
    src = bpy.path.abspath(img.filepath) if img.filepath else ''
    if src and os.path.exists(src) and src.lower().endswith('.png'):
        shutil.copyfile(src, tex)
    else:  # (a packed or painted image: written out as a PNG)
        img.filepath_raw = tex
        img.file_format = 'PNG'
        img.save()
    mats = {}
    for n, m in matnames.items():
        mats[n] = {'label': n, 'color': hexcolor(m) if m else '#808080', **({'emissive': True} if m and emissive(m) else {'texture': f'{a.id}.png'})}
    with open(os.path.join(out, 'materials.json'), 'w') as fh:
        json.dump({'materials': mats}, fh, indent=1)
    print('wrote', out, '- now: node tools/fauna-import.mjs', a.id)


main()
