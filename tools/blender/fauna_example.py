"""A starting .blend for a creature of your own (docs/fauna/README.md, "Your own creatures"): the armature with the rig's bone names, three levels of
detail as collections LOD0/LOD1/LOD2 of meshes weighted to the bones, one image texture, an emissive `eye` material and a `muzzle` empty. The shapes are
plain on purpose (rounded boxes): replace them with your own, keep the names, and export with tools/blender/export_fauna.py.

    bpyenv/bin/python tools/blender/fauna_example.py out/my-creature.blend
"""
import math, os, sys
import bpy
import bmesh
from mathutils import Vector


def clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)


# the rig: name, parent, head (pivot), tail; meters, facing +X, Z up, feet on Z = 0
BONES = [('body', None, (0, 0, 1.0), (0.5, 0, 1.0)), ('neck', 'body', (0.55, 0, 1.15), (0.85, 0, 1.45)), ('head', 'neck', (0.85, 0, 1.45), (1.2, 0, 1.3)),
         ('tail', 'body', (-0.6, 0, 1.1), (-0.9, 0, 0.8))]
for leg, x in (('fl', 0.45), ('fr', 0.45), ('hl', -0.45), ('hr', -0.45)):
    y = 0.22 if leg[1] == 'l' else -0.22  # (Blender's +Y is the animal's left)
    BONES += [(f'{leg}_up', 'body', (x, y, 0.9), (x - 0.05, y, 0.5)), (f'{leg}_low', f'{leg}_up', (x - 0.05, y, 0.5), (x, y, 0.15)), (f'{leg}_foot', f'{leg}_low', (x, y, 0.15), (x + 0.08, y, 0.0))]


def armature():
    ad = bpy.data.armatures.new('Rig')
    ob = bpy.data.objects.new('Rig', ad)
    bpy.context.scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    for name, parent, head, tail in BONES:
        b = ad.edit_bones.new(name)
        b.head, b.tail = Vector(head), Vector(tail)
        if parent:
            b.parent = ad.edit_bones[parent]
    bpy.ops.object.mode_set(mode='OBJECT')
    return ob


def material(name, color, image=None, emit=False):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    m.diffuse_color = (*color, 1)
    bs = m.node_tree.nodes.get('Principled BSDF')
    if image:
        t = m.node_tree.nodes.new('ShaderNodeTexImage')
        t.image = image
        m.node_tree.links.new(t.outputs['Color'], bs.inputs['Base Color'])
    if emit:
        bs.inputs['Emission Color'].default_value = (*color, 1)
        bs.inputs['Emission Strength'].default_value = 2.0
    return m


def part_box(bm, a, b, r, seg):
    """A rounded box (a cylinder of `seg` sides, capped) from a to b, radius r."""
    a, b = Vector(a), Vector(b)
    d = (b - a)
    m = d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    m.translation = (a + b) / 2
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r * 0.85, depth=d.length, matrix=m)


def level(k, col, rig, mats):
    seg = [12, 6, 4][k]
    for name, parent, head, tail in BONES:
        me = bpy.data.meshes.new(f'{name}_lod{k}')
        bm = bmesh.new()
        r = 0.32 if name == 'body' else 0.14 if name in ('neck', 'head') else 0.05 if name == 'tail' else 0.07
        part_box(bm, head, tail, r, seg)
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new(f'{name}_lod{k}', me)
        col.objects.link(ob)
        ob.data.materials.append(mats['hide'])
        g = ob.vertex_groups.new(name=name)
        g.add(list(range(len(me.vertices))), 1.0, 'REPLACE')
        ob.parent = rig
        mod = ob.modifiers.new('Armature', 'ARMATURE')
        mod.object = rig
        me.uv_layers.new(name='UV')
        for i, l in enumerate(me.uv_layers.active.data):
            l.uv = ((i % 7) / 7, ((i // 7) % 7) / 7)
        if name == 'head':  # (the eyes)
            for s in (-1, 1):
                em = bpy.data.meshes.new(f'eye{s}_lod{k}')
                bm = bmesh.new()
                bmesh.ops.create_uvsphere(bm, u_segments=6, v_segments=4, radius=0.03, matrix=__import__('mathutils').Matrix.Translation((1.0, 0.11 * s, 1.43)))
                bm.to_mesh(em)
                bm.free()
                eo = bpy.data.objects.new(f'eye{s}_lod{k}', em)
                col.objects.link(eo)
                eo.data.materials.append(mats['eye'])
                eg = eo.vertex_groups.new(name='head')
                eg.add(list(range(len(em.vertices))), 1.0, 'REPLACE')
                eo.parent = rig


def main(path):
    clear()
    rig = armature()
    img = bpy.data.images.new('hide', 64, 64)
    img.pixels = [v for i in range(64 * 64) for v in ((0.45 + 0.1 * ((i // 64 // 8 + i % 64 // 8) % 2)), 0.36, 0.26, 1.0)]
    img.pack()
    mats = {'hide': material('hide', (0.5, 0.38, 0.26), img), 'eye': material('eye', (1.0, 0.8, 0.3), emit=True)}
    for k in range(3):
        col = bpy.data.collections.new(f'LOD{k}')
        bpy.context.scene.collection.children.link(col)
        level(k, col, rig, mats)
    mz = bpy.data.objects.new('muzzle', None)
    mz.location = (1.2, 0, 1.3)
    bpy.context.scene.collection.objects.link(mz)
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(path))
    print('wrote', path)


main(sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else sys.argv[1])
