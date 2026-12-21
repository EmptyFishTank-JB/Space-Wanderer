"""Bake each material's tile in Blender (Cycles, one sample at the pixel's middle, the material's channels through an Emission shader) to raw float32.

    <bpy python> bake_reference.py <materials.blend> <outdir> [size=256] [name ...]

Writes <outdir>/<name>.f32: size*size*8 float32, rows bottom-up (as Blender's images, and GL's), per pixel [albedo rgb, height, roughness, emission rgb] (linear),
and <outdir>/index.json {size, mats: {name: {tile_m}}}. The tile is the square [0, tile_m]^2 of the object's x, y at z = 0 (what the GLSL's mat_<name>(vec3(x, y, 0)) is checked against).
"""
import bpy, sys, os, json, struct, array


def find(nt, bl):
    return next(n for n in nt.nodes if n.bl_idname == bl)


def channel_material(src, kind):
    """A copy of src whose Material Output shows one channel as an emission: kind in albedo, height, rough, emit."""
    m = src.copy()
    nt = m.node_tree
    pb = find(nt, 'ShaderNodeBsdfPrincipled'); bump = find(nt, 'ShaderNodeBump')
    em = nt.nodes.new('ShaderNodeEmission')
    em.inputs['Strength'].default_value = 1.0

    def feed(sock, dst):
        if sock.is_linked:
            nt.links.new(sock.links[0].from_socket, dst)
        else:
            v = sock.default_value
            if hasattr(v, '__len__'):
                dst.default_value = (v[0], v[1], v[2], 1.0)
            else:
                dst.default_value = (v, v, v, 1.0)
    if kind == 'albedo':
        feed(pb.inputs['Base Color'], em.inputs['Color'])
    elif kind == 'height':
        feed(bump.inputs['Height'], em.inputs['Color'])
    elif kind == 'rough':
        feed(pb.inputs['Roughness'], em.inputs['Color'])
    else:
        feed(pb.inputs['Emission Color'], em.inputs['Color'])
        s = pb.inputs['Emission Strength']
        if s.is_linked:
            nt.links.new(s.links[0].from_socket, em.inputs['Strength'])
        else:
            em.inputs['Strength'].default_value = s.default_value
    out = find(nt, 'ShaderNodeOutputMaterial')
    for l in list(out.inputs['Surface'].links):
        nt.links.remove(l)
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    return m


def main():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    blend, outdir = a[0], a[1]
    size = int(a[2]) if len(a) > 2 and a[2].isdigit() else 256
    want = [x for x in a[2:] if not x.isdigit()]
    bpy.ops.wm.open_mainfile(filepath=blend)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'; sc.cycles.samples = 1; sc.cycles.use_denoising = False; sc.cycles.use_adaptive_sampling = False
    sc.cycles.pixel_filter_type = 'BOX'; sc.cycles.filter_width = 0.01
    sc.render.resolution_x = sc.render.resolution_y = size; sc.render.resolution_percentage = 100
    sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_depth = '32'; sc.render.image_settings.color_mode = 'RGBA'
    sc.render.film_transparent = False
    sc.view_settings.view_transform = 'Standard'
    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.clip_start = 0.1; cam.clip_end = 100
    co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
    bpy.ops.mesh.primitive_plane_add(size=200.0, location=(0, 0, 0))
    plane = bpy.context.active_object
    os.makedirs(outdir, exist_ok=True)
    mats = [m for m in bpy.data.materials if m.use_nodes and m.node_tree and any(n.bl_idname == 'ShaderNodeBsdfPrincipled' for n in m.node_tree.nodes)]
    index = {'size': size, 'mats': {}}
    for src in sorted(mats, key=lambda m: m.name):
        if want and src.name not in want:
            continue
        T = float(src['tile_m'])
        cam.ortho_scale = T
        co.location = (T / 2, T / 2, 5.0)
        planes = {}
        for kind in ('albedo', 'height', 'rough', 'emit'):
            cm = channel_material(src, kind)
            plane.data.materials.clear(); plane.data.materials.append(cm)
            path = os.path.join(outdir, '_tmp.exr')
            sc.render.filepath = path
            bpy.ops.render.render(write_still=True)
            img = bpy.data.images.load(path, check_existing=False)
            px = array.array('f', [0.0]) * (size * size * 4)
            img.pixels.foreach_get(px)
            planes[kind] = px
            bpy.data.images.remove(img); bpy.data.materials.remove(cm)
        o = array.array('f')
        for i in range(size * size):
            o.extend((planes['albedo'][i * 4], planes['albedo'][i * 4 + 1], planes['albedo'][i * 4 + 2], planes['height'][i * 4], planes['rough'][i * 4], planes['emit'][i * 4], planes['emit'][i * 4 + 1], planes['emit'][i * 4 + 2]))
        with open(os.path.join(outdir, src.name + '.f32'), 'wb') as f:
            o.tofile(f)
        index['mats'][src.name] = {'tile_m': T}
        print('baked', src.name, flush=True)
    try:
        os.remove(os.path.join(outdir, '_tmp.exr'))
    except OSError:
        pass
    with open(os.path.join(outdir, 'index.json'), 'w') as f:
        json.dump(index, f)


main()
