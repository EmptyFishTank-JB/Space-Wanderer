"""Turntable stills of a built model straight from Blender (its GLB, the baked atlas on it): python hd_turntable.py <glb> <out_prefix> [lod] [W H] [views...]
Views are 'name:azimuth:elevation' in degrees (azimuth 0 = from the stern, 90 = from starboard...). Cycles, CPU, nearest-sampled textures."""
import bpy, sys, math, os
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
glb, prefix = argv[0], argv[1]
lod = int(argv[2]) if len(argv) > 2 else 0
W, H = (int(argv[3]), int(argv[4])) if len(argv) > 4 else (960, 540)
views = argv[5:] or ['iso:35:22', 'front:180:12', 'side:90:6', 'top:0:80', 'aft:0:12', 'below:60:-35']
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
objs = [o for o in bpy.context.scene.objects if o.type == 'MESH']
for o in objs:
    if o.name != f'lod{lod}' and not o.name.startswith(f'lod{lod}'): o.hide_render = True; o.hide_viewport = True
keep = [o for o in objs if not o.hide_render]
for o in keep:
    for s in o.material_slots:
        for n in s.material.node_tree.nodes:
            if n.type == 'TEX_IMAGE': n.interpolation = 'Closest'
mn = Vector((1e9,) * 3); mx = Vector((-1e9,) * 3)
for o in keep:
    for v in o.bound_box:
        w = o.matrix_world @ Vector(v)
        mn = Vector(map(min, mn, w)); mx = Vector(map(max, mx, w))
ctr, size = (mn + mx) / 2, (mx - mn).length
sc = bpy.context.scene
sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 48; sc.cycles.use_denoising = False
sc.render.resolution_x, sc.render.resolution_y = W, H
sc.render.image_settings.file_format = 'PNG'
sc.view_settings.view_transform = 'Standard'
world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True
bg = world.node_tree.nodes['Background']; bg.inputs[0].default_value = (0.02, 0.025, 0.04, 1); bg.inputs[1].default_value = 0.6
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 4.5
so = bpy.data.objects.new('sun', sun); sc.collection.objects.link(so); so.rotation_euler = (math.radians(50), 0, math.radians(35))
fill = bpy.data.lights.new('fill', 'SUN'); fill.energy = 0.9
fo = bpy.data.objects.new('fill', fill); sc.collection.objects.link(fo); fo.rotation_euler = (math.radians(70), 0, math.radians(-140))
under = bpy.data.lights.new('under', 'SUN'); under.energy = 1.1
uo = bpy.data.objects.new('under', under); sc.collection.objects.link(uo); uo.rotation_euler = (math.radians(-125), 0, math.radians(20))
cam = bpy.data.cameras.new('cam'); cam.lens = 50
co = bpy.data.objects.new('cam', cam); sc.collection.objects.link(co); sc.camera = co
for v in views:
    name, az, el = v.split(':'); az, el = math.radians(float(az)), math.radians(float(el))
    d = size * 1.45
    # azimuth 0: the camera behind the model (-X in the game frame; the GLB is Y-up, so use the Blender import frame: model +X fore -> Blender -Y? keep to the importer's)
    fwd = Vector((0, 1, 0))
    pos = ctr + Vector((-math.cos(az) * math.cos(el), -math.sin(az) * math.cos(el), math.sin(el))) * d
    co.location = pos
    co.rotation_euler = (ctr - pos).to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = f'{prefix}-{name}.png'
    bpy.ops.render.render(write_still=True)
print('done')
