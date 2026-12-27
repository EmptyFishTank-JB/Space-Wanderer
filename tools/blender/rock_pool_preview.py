# The rock pool in Blender (unified terrain stage 3, docs/terrain/rocks/README.md): lays out the game's shapes (src/flight/rock-pool.js, exported by `node tools/rock-pool-export.mjs`) in a grid,
# one row a LOD, so a shape's parameter set can be judged and tuned (KINDS, LOOKS in rock-pool.js). The game generates the shapes itself; this only shows them.
#   blender --python tools/blender/rock_pool_preview.py -- exports/rock-pool.json [--lod 0] [--render out.png]
import json
import sys

import bpy

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
src = argv[0] if argv else 'exports/rock-pool.json'
lod_only = int(argv[argv.index('--lod') + 1]) if '--lod' in argv else None
render = argv[argv.index('--render') + 1] if '--render' in argv else None
data = json.load(open(src))

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)
mat = bpy.data.materials.new('rock')
mat.use_nodes = True
mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.42, 0.38, 0.34, 1)
for s in data['shapes']:
    for k, lod in enumerate(s['lods']):
        if lod_only is not None and k != lod_only:
            continue
        me = bpy.data.meshes.new(f"rock{s['i']}_lod{k}")
        me.from_pydata([tuple(v) for v in lod['verts']], [], [tuple(t) for t in lod['tris']])
        me.validate()
        bpy.ops.object.select_all(action='DESELECT')
        ob = bpy.data.objects.new(me.name, me)
        ob.data.materials.append(mat)
        ob.location = ((s['i'] % 16) * 3.0, (s['i'] // 16) * 3.0 + (0 if lod_only is not None else k * 20.0), -s['zMin'])
        bpy.context.collection.objects.link(ob)
        for p in me.polygons:
            p.use_smooth = False
bpy.ops.object.light_add(type='SUN', location=(0, 0, 20))
bpy.context.object.data.energy = 4
bpy.context.object.rotation_euler = (0.9, 0.2, 0.6)
if render:
    bpy.ops.object.camera_add(location=(22, -30, 40), rotation=(0.75, 0, 0.35))
    bpy.context.scene.camera = bpy.context.object
    bpy.context.scene.render.filepath = render
    bpy.ops.render.render(write_still=True)
