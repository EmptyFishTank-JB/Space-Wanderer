"""
Render a Blender character into a SPRITE SET for the game: every action from N yaws x M elevation bands, packed into sheet
PNGs with a manifest.json (the format src/render/spritechar.js reads; see assets/models/CHARACTERS.md).

Run it headless:

    blender -b character.blend -P tools/blender/render_sprites.py -- --out assets/sprites/<id> [options]

or from Blender's Text editor (Run Script; with no `--`, the defaults below apply and --out is //sprites/<blend name>/).
Written against the bpy API of Blender 3.6 and 4.x (it needs numpy, which Blender ships). It changes the open scene
(camera, render settings, object visibility) while it runs and puts them back when it is done; it never saves your .blend.

The character:  the meshes (and the armature) in the collection --collection (default "char"; if there is none, every mesh
object in the scene that is not named col_*, proxy_* or _*). Model it facing +X, standing on the ground with the origin at the
point between its feet, +Z up, in meters (Blender's own axes: +Y is its left). Its actions are the armature's, named idle,
walk, run, talk, shoot, crouch, hurt and die (also idle_01, walk.001 ...). An action's custom properties can set sprite_fps,
sprite_loop (1 or 0) and sprite_skip (1).

Arguments (all optional except where noted):
  --out DIR              where the manifest and sheets go (default //sprites/<id>/ next to the .blend)
  --id ID                the set's id, and its folder name (default: the collection's name or the .blend's)
  --name TEXT            a display name (default: the id)
  --collection NAME      the character's collection (default char)
  --armature NAME        the armature to animate (default: the first in the collection)
  --actions LIST         comma list, in order (default idle,walk,run,talk,shoot,crouch,hurt,die); one that is missing is skipped
  --loops LIST           actions that loop by default (default idle,walk,run,talk); the others play once and hold their last frame
  --yaws N               yaw directions round the figure, 8 or 16 (default 8). Yaw 0 is the camera in FRONT of the figure,
                         looking at its face; yaw k is the camera k*360/N degrees round toward the figure's RIGHT hand
                         (so 90 degrees is its right side, 180 its back)
  --elevations=LIST      camera height angles in degrees, + above and looking down (default -25,0,30,60,85; write it with an
                         equals sign, --elevations=-25,0,30, since a value that starts with a minus looks like an option)
  --symmetric            the figure is left-right symmetric: with --half-yaws, only yaws 0..N/2 are rendered and the game
                         mirrors the others. Never use it for a figure with a bag on one hip, a held weapon and so on
  --half-yaws            (with --symmetric) render only half
  --ppm N                pixels per meter (default 32: the walk's own texel density for people, 1:1 at about 7 m)
  --fps N                sprite frames a second for an action that has no sprite_fps (default 10)
  --max-frames N         at most this many frames an action (default 24)
  --margin N             empty pixels round the figure's extent in every frame (default 2)
  --sheet-size N         a sheet is at most N x N pixels (default 2048)
  --alpha-threshold F    alpha at or above F is solid, below it clear: crisp edges, no blur (default 0.5)
  --palette P            none (default), c16, c64, c256, gray, amber, green (the game's own palettes, read from
                         src/render/post.js), or a file: JSON [[r,g,b] ...] or ["#rrggbb" ...], a .hex list or a GIMP .gpl
  --lighting L           studio (default: Workbench, a neutral key light fixed to the camera, so the shading is the same
                         from every view), flat (no shading), or scene (your own engine, lights and materials, film transparent)
  --color-type T         Workbench only: texture (default: base-color image textures, else the material's Viewport Display
                         color), material (Viewport Display color) or object
  --outline              a dark outline round the figure (Workbench)
  --normals              also write camera-space normal sheets: rgb = n*0.5+0.5 (x right, y up, z toward the camera)
  --depth                also write depth sheets: 8 bits, 0.5 on the anchor's plane, 1 nearest the camera, 0 farthest
  --height M             the figure's height in meters (default: measured from its mesh)
  --eye-height M         its eye height (default: the z of an empty named "eye", else 0.93 x height)
  --dry-run              measure and report the frame size and counts; render nothing
  --keep-frames          keep the raw per-frame renders in <out>/frames/

The manifest (manifest.json), version 1:
  { format: "space-wanderer-sprite-char", version: 1, id, name, height, eye, ppm, facing: "+x",
    frame: { w, h }, anchor: { x, y },            every frame is w x h pixels; the feet are at (x, y) in each
    yaws, yawsRendered, symmetric, yawZero: "front", yawDirection: "right",
    elevations: [degrees, ascending],
    sheets: [{ color, normal?, depth?, w, h }],
    actions: { name: { frames, fps, loop, rects: [[sheet, x, y] ...] } } }
  A frame's rect is rects[(elevationIndex * yawsRendered + yaw) * frames + frame].
"""
import json
import math
import os
import re
import sys
import zlib
import struct
import argparse

import bpy
import numpy as np
from mathutils import Vector

FORMAT = 'space-wanderer-sprite-char'
DEFAULT_ACTIONS = 'idle,walk,run,talk,shoot,crouch,hurt,die'
DEFAULT_LOOPS = 'idle,walk,run,talk'
# the game's palettes (src/render/post.js PALETTES), used when the repo file cannot be read
FALLBACK_PALETTES = {
    'c16': {'set': [[0, 0, 0], [20, 22, 40], [44, 52, 84], [86, 104, 150], [150, 180, 220], [236, 240, 244], [56, 58, 64], [104, 106, 112], [168, 170, 176],
                    [92, 56, 40], [176, 104, 56], [236, 184, 92], [64, 96, 48], [120, 200, 150], [40, 120, 130], [168, 52, 44]]},
    'c64': {'levels': [4, 4, 4]}, 'c256': {'levels': [8, 8, 4]},
    'gray': {'ramp': [[10, 10, 12], [88, 90, 94], [168, 170, 174], [240, 240, 236]]},
}


def parse_args(argv):
    p = argparse.ArgumentParser(prog='render_sprites.py', description='Render a Blender character into a sprite set.')
    p.add_argument('--out'); p.add_argument('--id'); p.add_argument('--name')
    p.add_argument('--collection', default='char'); p.add_argument('--armature')
    p.add_argument('--actions', default=DEFAULT_ACTIONS); p.add_argument('--loops', default=DEFAULT_LOOPS)
    p.add_argument('--yaws', type=int, default=8, choices=[8, 16])
    p.add_argument('--elevations', default='-25,0,30,60,85')
    p.add_argument('--symmetric', action='store_true'); p.add_argument('--half-yaws', action='store_true')
    p.add_argument('--ppm', type=float, default=32.0); p.add_argument('--fps', type=float, default=10.0)
    p.add_argument('--max-frames', type=int, default=24); p.add_argument('--margin', type=int, default=2)
    p.add_argument('--sheet-size', type=int, default=2048)
    p.add_argument('--alpha-threshold', type=float, default=0.5)
    p.add_argument('--palette', default='none')
    p.add_argument('--lighting', default='studio', choices=['studio', 'flat', 'scene'])
    p.add_argument('--color-type', default='texture', choices=['texture', 'material', 'object'])
    p.add_argument('--outline', action='store_true')
    p.add_argument('--normals', action='store_true'); p.add_argument('--depth', action='store_true')
    p.add_argument('--height', type=float); p.add_argument('--eye-height', type=float)
    p.add_argument('--dry-run', action='store_true'); p.add_argument('--keep-frames', action='store_true')
    a = p.parse_args(argv)
    if a.half_yaws and not a.symmetric:
        p.error('--half-yaws needs --symmetric: only a left-right symmetric figure may be mirrored')
    return a


# ───────── small image helpers (no PIL: Blender does not ship it) ─────────
def write_png(path, rgba):
    """rgba: uint8 array (h, w, 4), row 0 at the top."""
    h, w, _ = rgba.shape
    raw = np.concatenate([np.zeros((h, 1), np.uint8), rgba.reshape(h, w * 4)], axis=1).tobytes()

    def chunk(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(png)


def read_tga(path):
    """An uncompressed 24/32-bit Targa (Blender's TARGA_RAW) as uint8 (h, w, 4) RGBA, row 0 at the top."""
    with open(path, 'rb') as f:
        b = f.read()
    idlen, cmap, itype = b[0], b[1], b[2]
    if itype != 2 or cmap != 0:
        raise RuntimeError('unexpected Targa type %d' % itype)
    w, h, bpp, desc = b[12] | (b[13] << 8), b[14] | (b[15] << 8), b[16], b[17]
    ch = bpp // 8
    a = np.frombuffer(b, np.uint8, w * h * ch, 18 + idlen).reshape(h, w, ch)
    if not (desc & 0x20):
        a = a[::-1]
    out = np.empty((h, w, 4), np.uint8)
    out[:, :, 0], out[:, :, 1], out[:, :, 2] = a[:, :, 2], a[:, :, 1], a[:, :, 0]
    out[:, :, 3] = a[:, :, 3] if ch == 4 else 255
    return out


def load_palette(spec):
    """None, or an (n, 3) array of colors, or ('levels', [r, g, b]) for a cube. Named ones come from the repo's post.js."""
    if spec in (None, '', 'none'):
        return None
    if spec in ('c16', 'c64', 'c256', 'gray', 'amber', 'green'):
        entry = None
        repo = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'src', 'render', 'post.js')
        try:
            text = open(repo, encoding='utf-8').read()
            m = re.search(r'\b%s:\s*\{\s*(set|ramp|levels):\s*(\[.*?\])\s*\}' % spec, text, re.S)
            if m:
                entry = {m.group(1): json.loads(m.group(2))}
        except (OSError, ValueError):
            entry = None
        entry = entry or FALLBACK_PALETTES.get(spec)
        if entry is None:
            raise SystemExit('palette %s: not in the repo and no fallback' % spec)
        if 'levels' in entry:
            return ('levels', entry['levels'])
        return np.array(entry.get('set') or entry['ramp'], np.float32)
    text = open(spec, encoding='utf-8').read()
    cols = []
    if spec.lower().endswith('.json'):
        for c in json.loads(text):
            cols.append([int(c[i:i + 2], 16) for i in (1, 3, 5)] if isinstance(c, str) else list(c)[:3])
    elif spec.lower().endswith('.gpl'):
        for line in text.splitlines():
            m = re.match(r'\s*(\d+)\s+(\d+)\s+(\d+)', line)
            if m:
                cols.append([int(m.group(i)) for i in (1, 2, 3)])
    else:
        for line in text.splitlines():
            m = re.match(r'\s*#?([0-9a-fA-F]{6})\b', line)
            if m:
                h = m.group(1)
                cols.append([int(h[i:i + 2], 16) for i in (0, 2, 4)])
    if not cols:
        raise SystemExit('palette %s: no colors found' % spec)
    return np.array(cols, np.float32)


def quantize(rgb, pal):
    """rgb: uint8 (..., 3); pal from load_palette. Nearest color (a cube is rounded per channel)."""
    if pal is None:
        return rgb
    if isinstance(pal, tuple):
        lv = np.array(pal[1], np.float32)
        return (np.round(rgb.astype(np.float32) / 255.0 * (lv - 1)) * (255.0 / (lv - 1))).astype(np.uint8)
    flat = rgb.reshape(-1, 3)
    key = (flat[:, 0].astype(np.uint32) << 16) | (flat[:, 1].astype(np.uint32) << 8) | flat[:, 2].astype(np.uint32)
    uniq, inv = np.unique(key, return_inverse=True)
    u = np.stack([(uniq >> 16) & 255, (uniq >> 8) & 255, uniq & 255], 1).astype(np.float32)
    # weighted by the red's mean, as the game's own table does (post.js setTable)
    rm = (u[:, None, 0] + pal[None, :, 0]) / 2
    d = (2 + rm / 256) * (u[:, None, 0] - pal[None, :, 0]) ** 2 + 4 * (u[:, None, 1] - pal[None, :, 1]) ** 2 + (2 + (255 - rm) / 256) * (u[:, None, 2] - pal[None, :, 2]) ** 2
    best = pal[np.argmin(d, axis=1)].astype(np.uint8)
    return best[inv].reshape(rgb.shape)


# ───────── the character ─────────
def character_objects(scene, a):
    coll = bpy.data.collections.get(a.collection)
    objs = list(coll.all_objects) if coll else list(scene.objects)
    skip = re.compile(r'^(col_|proxy_|_)', re.I)
    meshes = [o for o in objs if o.type == 'MESH' and not skip.match(o.name)]
    arms = [o for o in objs if o.type == 'ARMATURE']
    arm = bpy.data.objects.get(a.armature) if a.armature else (arms[0] if arms else None)
    if not meshes:
        raise SystemExit('no mesh objects in collection "%s" (or the scene): nothing to render' % a.collection)
    return coll, meshes, arm


def pick_actions(a, arm):
    """[(key, action or None)] for each wanted action; a character with no armature gets one still 'idle'."""
    if arm is None:
        return [('idle', None)]
    out = []
    for key in [k.strip() for k in a.actions.split(',') if k.strip()]:
        found = [x for x in bpy.data.actions if (x.name == key or x.name.startswith(key + '_') or x.name.startswith(key + '.')) and not x.get('sprite_skip')]
        if found:
            out.append((key, sorted(found, key=lambda x: x.name)[0]))
        else:
            print('render_sprites: no action named %s: skipped' % key)
    if not out:
        raise SystemExit('the armature has none of the actions %s' % a.actions)
    return out


def set_action(arm, act):
    ad = arm.animation_data or arm.animation_data_create()
    try:
        ad.use_nla = False
    except AttributeError:
        pass
    ad.action = act
    slots = getattr(act, 'slots', None)  # Blender 4.4+: an action's slots
    if slots and hasattr(ad, 'action_slot') and ad.action_slot is None:
        ad.action_slot = slots[0]


def sample_frames(a, key, act, scene):
    """The scene frames to render for an action, and (fps, loop)."""
    if act is None:
        return [scene.frame_current], a.fps, True
    fs, fe = float(act.frame_range[0]), float(act.frame_range[1])
    fps = float(act.get('sprite_fps', a.fps))
    loop = bool(act['sprite_loop']) if 'sprite_loop' in act else key in [k.strip() for k in a.loops.split(',')]
    span = max(0.0, fe - fs)
    secs = span / (scene.render.fps / (scene.render.fps_base or 1.0))
    if loop:  # the last frame repeats the first: leave it out
        n = max(1, min(a.max_frames, int(round(secs * fps))))
        return [fs + span * i / n for i in range(n)], fps, True
    n = max(2, min(a.max_frames, int(round(secs * fps)) + 1))
    return [fs + span * i / (n - 1) for i in range(n)], fps, False


def world_points(scene, meshes, cap=6000):
    """The posed character's vertices in world space (numpy (n, 3)), thinned to cap points keeping the extremes."""
    dg = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in meshes:
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        try:
            n = len(me.vertices)
            if not n:
                continue
            co = np.empty(n * 3, np.float32)
            me.vertices.foreach_get('co', co)
            co = co.reshape(n, 3)
            M = np.array(ev.matrix_world, np.float32)
            pts.append(co @ M[:3, :3].T + M[:3, 3])
        finally:
            ev.to_mesh_clear()
    P = np.concatenate(pts) if pts else np.zeros((1, 3), np.float32)
    if len(P) > cap:
        keep = {int(i) for ax in range(3) for i in (P[:, ax].argmin(), P[:, ax].argmax())}
        idx = np.concatenate([np.fromiter(keep, int), np.linspace(0, len(P) - 1, cap).astype(int)])
        P = P[idx]
    return P


def camera_basis(yaw_deg, elev_deg):
    """Blender-space unit vectors for a camera at yaw (toward the figure's right = -Y) and elevation: d (to the eye), right, up."""
    th, e = math.radians(yaw_deg), math.radians(max(-89.5, min(89.5, elev_deg)))
    d = Vector((math.cos(e) * math.cos(th), -math.cos(e) * math.sin(th), math.sin(e)))
    quat = (-d).to_track_quat('-Z', 'Y')
    m = quat.to_matrix()
    return d, m @ Vector((1, 0, 0)), m @ Vector((0, 1, 0)), quat


# ───────── the scene ─────────
def engine_ids():
    return list(bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items.keys())


def setup_render(scene, a, w, h, layer):
    """Render settings for a pass: layer is 'color', 'normal' or 'depth'."""
    r = scene.render
    r.resolution_x, r.resolution_y, r.resolution_percentage = w, h, 100
    r.film_transparent = True
    r.use_border = False
    r.image_settings.file_format = 'TARGA_RAW'  # uncompressed 8-bit RGBA: read back exactly, no PNG filters to undo
    r.image_settings.color_mode = 'RGBA'
    r.image_settings.color_depth = '8'
    try:
        r.dither_intensity = 0.0  # no dither noise in the 8-bit output
    except AttributeError:
        pass
    vs = scene.view_settings
    # color: the display's sRGB. The normal and depth passes are data, written as the numbers are: Raw, no curve
    for attr, val in (('view_transform', 'Standard' if layer == 'color' else 'Raw'), ('look', 'None'), ('exposure', 0.0), ('gamma', 1.0)):
        try:
            setattr(vs, attr, val)
        except (TypeError, AttributeError):
            pass
    scene.display.render_aa = 'OFF'
    if layer == 'color' and a.lighting != 'scene':
        r.engine = 'BLENDER_WORKBENCH'
        sh = scene.display.shading
        sh.light = 'FLAT' if a.lighting == 'flat' else 'STUDIO'
        sh.color_type = a.color_type.upper()
        sh.show_specular_highlight = False
        sh.show_shadows = False
        sh.show_cavity = False
        sh.show_object_outline = bool(a.outline)
        sh.object_outline_color = (0.0, 0.0, 0.0)
        sh.use_world_space_lighting = False  # the light follows the camera: the same shading from every view
        sh.show_xray = False
    elif layer != 'color':
        ids = engine_ids()
        r.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in ids else 'BLENDER_EEVEE'
    # one sample, so no anti-aliasing blur whatever the engine
    for eng, attr in ((getattr(scene, 'eevee', None), 'taa_render_samples'), (getattr(scene, 'cycles', None), 'samples')):
        try:
            setattr(eng, attr, 1)
        except (AttributeError, TypeError):
            pass
    try:
        scene.cycles.use_denoising = False
        scene.cycles.filter_width = 0.01
    except (AttributeError, TypeError):
        pass


def pass_material(kind, dist, half):
    mat = bpy.data.materials.new('_sprite_pass_' + kind)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out, em = nt.nodes.new('ShaderNodeOutputMaterial'), nt.nodes.new('ShaderNodeEmission')
    em.inputs['Strength'].default_value = 1.0
    nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    if kind == 'normal':
        geo, tr, ma = nt.nodes.new('ShaderNodeNewGeometry'), nt.nodes.new('ShaderNodeVectorTransform'), nt.nodes.new('ShaderNodeVectorMath')
        tr.vector_type, tr.convert_from, tr.convert_to = 'NORMAL', 'WORLD', 'CAMERA'
        ma.operation = 'MULTIPLY_ADD'
        ma.inputs[1].default_value = (0.5, 0.5, 0.5)
        ma.inputs[2].default_value = (0.5, 0.5, 0.5)
        nt.links.new(geo.outputs['Normal'], tr.inputs['Vector'])
        nt.links.new(tr.outputs['Vector'], ma.inputs[0])
        nt.links.new(ma.outputs['Vector'], em.inputs['Color'])
    else:
        cam, mr = nt.nodes.new('ShaderNodeCameraData'), nt.nodes.new('ShaderNodeMapRange')
        mr.clamp = True
        mr.inputs['From Min'].default_value = dist + half   # the far end: 0
        mr.inputs['From Max'].default_value = dist - half   # the near end: 1
        mr.inputs['To Min'].default_value, mr.inputs['To Max'].default_value = 0.0, 1.0
        nt.links.new(cam.outputs['View Z Depth'], mr.inputs['Value'])
        nt.links.new(mr.outputs['Result'], em.inputs['Color'])
    return mat


def main(argv):
    a = parse_args(argv)
    scene = bpy.context.scene
    blend = os.path.splitext(os.path.basename(bpy.data.filepath))[0] or 'character'
    coll, meshes, arm = character_objects(scene, a)
    sid = a.id or (coll.name if coll and a.collection != 'char' else blend)
    out_dir = os.path.abspath(a.out or bpy.path.abspath('//sprites/%s' % sid))
    actions = pick_actions(a, arm)
    elevs = sorted({float(x) for x in a.elevations.split(',') if x.strip()})
    if any(abs(e) > 89.5 for e in elevs):
        print('render_sprites: an elevation of +-90 is degenerate: clamped to 89.5')
    N = a.yaws
    yaws_rendered = N // 2 + 1 if (a.symmetric and a.half_yaws) else N

    # restore these when done
    saved_hide = {o: o.hide_render for o in scene.objects}
    saved_cam, saved_engine, saved_frame, saved_path = scene.camera, scene.render.engine, scene.frame_current, scene.render.filepath
    saved_action = (arm.animation_data.action if arm and arm.animation_data else None)
    cam_obj = None
    mats = []
    try:
        keep = set(meshes) | ({arm} if arm else set())
        for o in scene.objects:
            if o not in keep and not (a.lighting == 'scene' and o.type == 'LIGHT'):
                o.hide_render = True
            elif o in keep:
                o.hide_render = False

        # ── measure: the extent of the posed figure over every action, from every view ──
        sampled = []  # (action key, act, frames list, fps, loop)
        clouds = []
        for key, act in actions:
            if arm is not None and act is not None:
                set_action(arm, act)
            fr, fps, loop = sample_frames(a, key, act, scene)
            sampled.append((key, act, fr, fps, loop))
            idx = sorted({int(round(i * (len(fr) - 1) / max(1, min(len(fr), 12) - 1))) for i in range(min(len(fr), 12))})
            for i in idx:
                scene.frame_set(int(math.floor(fr[i])), subframe=fr[i] - math.floor(fr[i]))
                clouds.append(world_points(scene, meshes))
        P = np.concatenate(clouds)
        height = a.height or float(P[:, 2].max())
        eye_obj = bpy.data.objects.get('eye')
        eye = a.eye_height or (float(eye_obj.matrix_world.translation.z) if eye_obj else height * 0.93)
        rmax = top = bottom = 0.0
        views = [(y * 360.0 / N, e) for e in elevs for y in range(N)]
        for yaw, el in views:
            _, rx, up, _q = camera_basis(yaw, el)
            pr, pu = P @ np.array(rx, np.float32), P @ np.array(up, np.float32)
            rmax, top, bottom = max(rmax, float(np.abs(pr).max())), max(top, float(pu.max())), min(bottom, float(pu.min()))
        m = a.margin
        W = 2 * (int(math.ceil(rmax * a.ppm)) + m)
        ay = int(math.ceil(top * a.ppm)) + m
        H = ay + int(math.ceil(-bottom * a.ppm)) + m
        ax = W // 2
        per_action = {k: len(fr) for k, _, fr, _, _ in sampled}
        total = sum(n * len(elevs) * yaws_rendered for n in per_action.values())
        cols = a.sheet_size // W
        rows = a.sheet_size // H
        if cols < 1 or rows < 1:
            raise SystemExit('a %dx%d frame does not fit a %d sheet: raise --sheet-size or lower --ppm' % (W, H, a.sheet_size))
        print('render_sprites: %s: frame %dx%d, anchor (%d, %d), height %.3f m, %d yaws x %d bands, %d frames in all, %d to a sheet'
              % (sid, W, H, ax, ay, height, yaws_rendered, len(elevs), total, cols * rows))
        for k, n in per_action.items():
            print('  %-8s %d frames' % (k, n))
        if a.dry_run:
            return

        # ── the camera ──
        cam_data = bpy.data.cameras.new('_sprite_cam')
        cam_data.type = 'ORTHO'
        cam_data.sensor_fit = 'AUTO'
        cam_data.ortho_scale = max(W, H) / a.ppm  # the larger side spans this many meters
        reach = float(np.linalg.norm(P, axis=1).max())
        dist = reach + 2.0
        cam_data.clip_start, cam_data.clip_end = 0.05, dist + reach + 4.0
        cam_obj = bpy.data.objects.new('_sprite_cam', cam_data)
        scene.collection.objects.link(cam_obj)
        cam_obj.rotation_mode = 'QUATERNION'
        scene.camera = cam_obj

        layers = ['color'] + (['normal'] if a.normals else []) + (['depth'] if a.depth else [])
        pal = load_palette(a.palette)
        os.makedirs(out_dir, exist_ok=True)
        tmp = os.path.join(out_dir, 'frames')
        os.makedirs(tmp, exist_ok=True)
        results = {}   # layer -> action key -> list of (h, w, 4) arrays, in rect order
        mask = {}      # action key -> the color pass's solid mask, the alpha every layer shares
        half = reach + 1.0
        for layer in layers:
            setup_render(scene, a, W, H, layer)
            if layer != 'color':
                mat = pass_material(layer, dist, half)
                mats.append(mat)
                bpy.context.view_layer.material_override = mat
            results[layer] = {}
            for key, act, fr, fps, loop in sampled:
                if arm is not None and act is not None:
                    set_action(arm, act)
                frames = []
                for ei, el in enumerate(elevs):
                    for yi in range(yaws_rendered):
                        d, rx, up, quat = camera_basis(yi * 360.0 / N, el)
                        T = up * ((ay - H / 2.0) / a.ppm)  # the image's middle: the anchor (the origin), lifted so it lands on pixel ay
                        cam_obj.location = T + d * dist
                        cam_obj.rotation_quaternion = quat
                        for fi, f in enumerate(fr):
                            scene.frame_set(int(math.floor(f)), subframe=f - math.floor(f))
                            path = os.path.join(tmp, '%s_%s_%d_%d_%d.tga' % (layer, key, ei, yi, fi))
                            scene.render.filepath = path
                            bpy.ops.render.render(write_still=True)
                            img = read_tga(path)
                            os.remove(path)
                            frames.append(img)
                results[layer][key] = frames
            if layer != 'color':
                bpy.context.view_layer.material_override = None

        # ── threshold, palette, outline-free crisp alpha; then pack ──
        thr = int(round(a.alpha_threshold * 255))
        for key in results['color']:
            for i, img in enumerate(results['color'][key]):
                solid = img[:, :, 3] >= max(1, thr)
                rgb = np.where(solid[:, :, None], quantize(img[:, :, :3], pal), 0).astype(np.uint8)
                results['color'][key][i] = np.concatenate([rgb, (solid * 255).astype(np.uint8)[:, :, None]], axis=2)
                mask.setdefault(key, []).append(solid)
            for layer in layers[1:]:
                for i, img in enumerate(results[layer][key]):
                    s = mask[key][i]
                    if layer == 'depth':
                        g = img[:, :, 0]
                        px = np.stack([g, g, g], axis=2)
                    else:
                        px = img[:, :, :3]
                    results[layer][key][i] = np.concatenate([np.where(s[:, :, None], px, 0).astype(np.uint8), (s * 255).astype(np.uint8)[:, :, None]], axis=2)

        per = cols * rows
        sheets = []        # [{w, h, files: {layer: name}}]
        arrays = {l: [] for l in layers}
        rects = {k: [] for k, *_ in sampled}
        n = 0
        for key, *_ in sampled:
            for i in range(len(results['color'][key])):
                si, cell = n // per, n % per
                x, y = (cell % cols) * W, (cell // cols) * H
                if si == len(sheets):
                    sheets.append({'cells': 0})
                    for l in layers:
                        arrays[l].append(np.zeros((rows * H, cols * W, 4), np.uint8))
                for l in layers:
                    arrays[l][si][y:y + H, x:x + W] = results[l][key][i]
                sheets[si]['cells'] += 1
                rects[key].append([si, x, y])
                n += 1
        manifest_sheets = []
        for si, s in enumerate(sheets):
            used_rows = int(math.ceil(s['cells'] / float(cols)))
            entry = {}
            for l in layers:
                name = 'sheet-%d%s.png' % (si, '' if l == 'color' else '-' + l)
                write_png(os.path.join(out_dir, name), arrays[l][si][:used_rows * H, :cols * W])
                entry[l] = name
            entry['w'], entry['h'] = cols * W, used_rows * H
            manifest_sheets.append(entry)

        man_actions = {}
        for key, act, fr, fps, loop in sampled:
            man_actions[key] = {'frames': len(fr), 'fps': fps, 'loop': loop, 'rects': rects[key]}
        manifest = {
            'format': FORMAT, 'version': 1, 'id': sid, 'name': a.name or sid, 'generator': 'tools/blender/render_sprites.py',
            'blender': bpy.app.version_string, 'source': os.path.basename(bpy.data.filepath),
            'height': round(height, 4), 'eye': round(eye, 4), 'ppm': a.ppm, 'facing': '+x',
            'frame': {'w': W, 'h': H}, 'anchor': {'x': ax, 'y': ay},
            'yaws': N, 'yawsRendered': yaws_rendered, 'symmetric': bool(a.symmetric), 'yawZero': 'front', 'yawDirection': 'right',
            'elevations': elevs, 'alphaThreshold': a.alpha_threshold, 'palette': a.palette, 'lighting': a.lighting,
            'sheets': manifest_sheets, 'actions': man_actions,
        }
        if a.normals:
            manifest['normals'] = {'space': 'camera', 'encoding': 'rgb = n * 0.5 + 0.5', 'axes': 'x right, y up, z toward the camera'}
        if a.depth:
            manifest['depth'] = {'encoding': '8 bit', 'anchorValue': 0.5, 'range': round(2 * half, 4), 'note': '1 is range/2 m nearer the camera than the anchor plane, 0 that far behind it'}
        with open(os.path.join(out_dir, 'manifest.json'), 'w') as f:
            json.dump(manifest, f)
            f.write('\n')
        if not a.keep_frames:
            try:
                os.rmdir(tmp)
            except OSError:
                pass
        print('render_sprites: wrote %s (%d sheets, %d frames)' % (out_dir, len(sheets), n))
    finally:
        for o, hide in saved_hide.items():
            try:
                o.hide_render = hide
            except ReferenceError:
                pass
        try:
            bpy.context.view_layer.material_override = None
        except Exception:
            pass
        scene.camera, scene.render.engine, scene.render.filepath = saved_cam, saved_engine, saved_path
        scene.frame_set(saved_frame)
        if arm is not None and arm.animation_data:
            arm.animation_data.action = saved_action
        if cam_obj is not None:
            data = cam_obj.data
            bpy.data.objects.remove(cam_obj)
            bpy.data.cameras.remove(data)
        for mat in mats:
            bpy.data.materials.remove(mat)


if __name__ == '__main__':
    main(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
