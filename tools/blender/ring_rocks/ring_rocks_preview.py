# The rings' rocks in Blender (docs/ring-rocks/README.md): lays out the game's 64 shapes (src/flight/ring-rock-shapes.js, exported by `node tools/ring-rock-export.mjs`) in a grid,
# eight across, each in one of the five materials in turn (water ice, dirty ice, silicate, carbonaceous, iron-nickel: src/flight/ring-matter.js), the cavity of each vertex as
# its vertex color (where the card puts regolith and frost), faceted as the game draws them. One row block a LOD with --all-lods. The game makes the shapes itself; this
# only shows them, so a kind's parameters (KINDS in ring-rock-shapes.js) can be judged and tuned, as tools/blender/rock_pool_preview.py does for the ground's rocks.
#   blender --python tools/blender/ring_rocks/ring_rocks_preview.py -- exports/ring-rocks.json [--lod 0 | --all-lods] [--render out.png]
import json
import sys

import bpy

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
src = argv[0] if argv else 'exports/ring-rocks.json'
all_lods = '--all-lods' in argv
lod_only = int(argv[argv.index('--lod') + 1]) if '--lod' in argv else 0
render = argv[argv.index('--render') + 1] if '--render' in argv else None
data = json.load(open(src))

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)

# the five materials: albedo, roughness from how mirror-like (spec), metal; the cavity color multiplied in (regolith darker in the hollows)
mats = []
for m in data['materials']:
    mat = bpy.data.materials.new(m['key'])
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (m['c'][0] / 255, m['c'][1] / 255, m['c'][2] / 255, 1)
    bsdf.inputs['Roughness'].default_value = max(0.05, 1 - m['spec'])
    bsdf.inputs['Metallic'].default_value = float(m['metal'])
    attr = nt.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'cavity'
    mix = nt.nodes.new('ShaderNodeMixRGB')
    mix.blend_type = 'MULTIPLY'
    mix.inputs['Fac'].default_value = 0.35
    mix.inputs['Color1'].default_value = bsdf.inputs['Base Color'].default_value
    nt.links.new(attr.outputs['Color'], mix.inputs['Color2'])
    nt.links.new(mix.outputs['Color'], bsdf.inputs['Base Color'])
    mats.append(mat)

for s in data['shapes']:
    for lod in s['lods']:
        if not all_lods and lod['lod'] != lod_only:
            continue
        me = bpy.data.meshes.new(f"{s['kind']}{s['i']}_lod{lod['lod']}")
        me.from_pydata([tuple(v) for v in lod['verts']], [], [tuple(t) for t in lod['tris']])
        me.validate()
        col = me.color_attributes.new('cavity', 'FLOAT_COLOR', 'POINT')
        for k, c in enumerate(lod['cav']):
            g = 1 - c
            col.data[k].color = (g, g, g, 1)
        ob = bpy.data.objects.new(me.name, me)
        ob.data.materials.append(mats[s['i'] % len(mats)])
        row = (s['i'] // 8) + (lod['lod'] * 9 if all_lods else 0)
        ob.location = ((s['i'] % 8) * 2.6, -row * 2.6, 0)
        bpy.context.collection.objects.link(ob)
        for p in me.polygons:
            p.use_smooth = False

bpy.ops.object.light_add(type='SUN', location=(0, 0, 20))
bpy.context.object.data.energy = 4
bpy.context.object.rotation_euler = (0.9, 0.2, 0.6)
bpy.context.scene.world = bpy.context.scene.world or bpy.data.worlds.new('space')
bpy.context.scene.world.color = (0.01, 0.01, 0.012)
if render:
    bpy.ops.object.camera_add(location=(9, -30, 26), rotation=(0.85, 0, 0))
    bpy.context.scene.camera = bpy.context.object
    bpy.context.scene.render.filepath = render
    bpy.ops.render.render(write_still=True)
