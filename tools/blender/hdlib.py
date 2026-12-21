"""Space Wanderer: the shared half of the Blender -> game model pipeline (see README, "Models from Blender").

A model script (tools/blender/models/<id>.py) describes a model with the Builder below, in the GAME's frame (meters; +X fore,
+Y starboard, +Z up). The Builder keeps the Blender scene itself right-handed (it flips Y on the way in, so port is +Y in
Blender and a turntable looks right) and flips it back, and the winding with it, on the way out.

mirror_y (a model's CONFIG paint): the model's frame is the mirror of the game frame the model is DRAWN in. A station is drawn in its own frame (world3d.js stationFrame), whose
r is the mirror of a ship's (f x r = u), so a station model made +Y starboard would be seen as in a mirror (its stenciled name reversed). With mirror_y the exported triangles
are turned over in Y and re-wound (the atlas, the paint and the materials are untouched, and the next LOD still transfers from the model's own frame), and the attach points'
Y is negated; the glb keeps the model as the designer sees it.

run(model_module, out_dir) does the whole build, headless:
  for each LOD the module asks for: build the mesh -> triangulate -> UV unwrap -> bake ambient occlusion with Cycles ->
  rasterize position/normal/material per texel -> paint the atlas (panel lines, plating, grime, decals, baked AO) in numpy ->
  quantize to a 256-color palette -> per-triangle average colors -> write <id>.hdm.json (manifest), <id>.hdm.bin (arrays) and
  <id>.glb (for inspection and other tools).
tools/model-build.mjs then turns the pair into src/models/hd/<id>.js, which the game imports.
Run with the venv's python:  bpyenv/bin/python tools/blender/hdlib.py <model> <out_dir>   (model-build.mjs does it).
"""
import bpy, bmesh, math, json, os, sys, struct, base64, importlib
import numpy as np
from mathutils import Vector, Matrix

# ───────────────────────── small helpers ─────────────────────────
def G(x, y, z):
    """A game-frame point as a Blender vector (Y flipped)."""
    return Vector((x, -y, z))

def lerp(a, b, t):
    return a + (b - a) * t

def smooth(t):
    return t * t * (3 - 2 * t)

def hash2(ix, iy, seed=0):
    h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFF) / 65535.0

hash2v = np.vectorize(hash2, otypes=[float])

def hashn(ix, iy, seed=0):
    """Vectorized integer hash in [0,1) (arrays of ints)."""
    h = (ix.astype(np.uint64) * np.uint64(374761393) + iy.astype(np.uint64) * np.uint64(668265263) + np.uint64(seed * 1442695041 + 1)) & np.uint64(0xFFFFFFFF)
    h = ((h ^ (h >> np.uint64(13))) * np.uint64(1274126177)) & np.uint64(0xFFFFFFFF)
    return ((h ^ (h >> np.uint64(16))) & np.uint64(0xFFFF)).astype(np.float64) / 65535.0

def vnoise(x, y, seed=0):
    ix, iy = np.floor(x).astype(np.int64), np.floor(y).astype(np.int64)
    fx, fy = x - ix, y - iy
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a, b = hashn(ix, iy, seed), hashn(ix + 1, iy, seed)
    c, d = hashn(ix, iy + 1, seed), hashn(ix + 1, iy + 1, seed)
    return lerp(lerp(a, b, fx), lerp(c, d, fx), fy)

# ───────────────────────── the builder ─────────────────────────
class Builder:
    def __init__(self, model_id, lod=0):
        self.id, self.lod = model_id, lod
        self.bm = bmesh.new()
        self.mats = []            # [{name,color,rough,metal,emissive,kind,tag,tex,style}]
        self.matIndex = {}
        self.parts = [{'name': 'hull'}]
        self.partIndex = {'hull': 0}
        self.attach = {}
        self.partLayer = self.bm.faces.layers.int.new('part')
        self.wearLayer = self.bm.faces.layers.int.new('wear')   # 1 on a bevel or a worn edge (the paint lightens it)
        self.wear = 0

    # materials: kind ext|glass|lamp, tag (the game's lamp tag) or None, tex True when it is painted in the atlas
    def mat(self, name, color, rough=0.6, metal=0.0, emissive=None, kind='ext', tag=None, tex=True, style='hull', player=None, **style_args):
        if name in self.matIndex:
            return self.matIndex[name]
        self.matIndex[name] = len(self.mats)
        self.mats.append({'name': name, 'color': list(color), 'rough': rough, 'metal': metal, 'emissive': emissive, 'kind': kind,
                          'tag': tag, 'tex': bool(tex), 'style': style, 'style_args': style_args, 'player': player})
        return self.matIndex[name]

    def part(self, name, **flags):
        if name not in self.partIndex:
            self.partIndex[name] = len(self.parts)
            self.parts.append({'name': name, **flags})
        return self.partIndex[name]

    def _face(self, verts, mat, part):
        try:
            f = self.bm.faces.new(verts)
        except ValueError:
            return None
        f.material_index = self.matIndex[mat] if isinstance(mat, str) else mat
        f[self.partLayer] = self.partIndex[part] if isinstance(part, str) else part
        f[self.wearLayer] = self.wear
        f.smooth = False
        return f

    def tri_count(self):
        """Triangles the mesh will have once triangulated."""
        return sum(len(f.verts) - 2 for f in self.bm.faces)

    def add_attach(self, kind, **item):
        self.attach.setdefault(kind, []).append(item)

    # -- primitives (all in game coordinates) --
    def poly(self, pts, mat, part='hull'):
        """A planar polygon from game-frame points, wound outward as seen in the GAME frame; Blender needs the reverse."""
        vs = [self.bm.verts.new(G(*p)) for p in reversed(pts)]
        return self._face(vs, mat, part)

    def poly_out(self, pts, inside, mat, part='hull'):
        """A polygon whose outward side is the one away from the game-frame point `inside` (the winding is worked out here)."""
        n = [0.0, 0.0, 0.0]
        for i in range(len(pts)):
            a, b = pts[i], pts[(i + 1) % len(pts)]
            n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1])
        c = [sum(p[k] for p in pts) / len(pts) for k in range(3)]
        if sum(n[k] * (c[k] - inside[k]) for k in range(3)) < 0:
            pts = list(reversed(pts))
        return self.poly(list(pts), mat, part)

    def box(self, cx, cy, cz, sx, sy, sz, mat, part='hull', bevel=0.0, mats=None, rot_z=0.0, taper=None):
        """A box centered at (cx,cy,cz), full sizes sx,sy,sz. mats: optional {'top','bottom','front','back','port','starboard'} overrides.
        taper: (fx, fy) top-face scale. bevel: chamfer width."""
        hx, hy, hz = sx / 2, sy / 2, sz / 2
        tx, ty = (taper if taper else (1, 1))
        c, s = math.cos(rot_z), math.sin(rot_z)
        def P(x, y, z):
            k = 1 if z < 0 else 1
            if z > 0: x, y = x * tx, y * ty
            return (cx + x * c - y * s, cy + x * s + y * c, cz + z)
        pts = {(i, j, k): P(i * hx, j * hy, k * hz) for i in (-1, 1) for j in (-1, 1) for k in (-1, 1)}
        m = mats or {}
        faces = [
            ('front', [(1, -1, -1), (1, 1, -1), (1, 1, 1), (1, -1, 1)]),
            ('back', [(-1, 1, -1), (-1, -1, -1), (-1, -1, 1), (-1, 1, 1)]),
            ('starboard', [(1, 1, -1), (-1, 1, -1), (-1, 1, 1), (1, 1, 1)]),
            ('port', [(-1, -1, -1), (1, -1, -1), (1, -1, 1), (-1, -1, 1)]),
            ('top', [(-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)]),
            ('bottom', [(-1, 1, -1), (1, 1, -1), (1, -1, -1), (-1, -1, -1)]),
        ]
        created = []
        for name, idx in faces:
            f = self.poly([pts[i] for i in idx], m.get(name, mat), part)
            if f: created.append(f)
        if bevel > 0 and created:
            edges = list({e for f in created for e in f.edges})
            r = bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, segments=1, affect='EDGES', profile=0.5)
            for f in r['faces']:
                f.material_index = self.matIndex[mat] if isinstance(mat, str) else mat
                f[self.partLayer] = self.partIndex[part] if isinstance(part, str) else part
        f[self.wearLayer] = self.wear
        return created

    def prism(self, ring, z0, z1, mat, part='hull', cap_top=True, cap_bottom=True, top_ring=None):
        """A vertical prism from a game-frame (x,y) ring (counterclockwise in (x, y) algebra, i.e. +x then +y first)
        between z0 and z1, optional different top ring of the same length (a taper)."""
        n = len(ring)
        top = top_ring or ring
        for i in range(n):
            j = (i + 1) % n
            self.poly([(ring[i][0], ring[i][1], z0), (ring[j][0], ring[j][1], z0), (top[j][0], top[j][1], z1), (top[i][0], top[i][1], z1)], mat, part)
        if cap_top: self.poly([(p[0], p[1], z1) for p in reversed(top)], mat, part)
        if cap_bottom: self.poly([(p[0], p[1], z0) for p in ring], mat, part)

    def cyl(self, p0, p1, r0, r1=None, segs=12, mat='hull', part='hull', cap0=True, cap1=True, mats=None, phase=0.0, squash=(1.0, 1.0)):
        """A (tapered) cylinder between two game-frame points."""
        r1 = r0 if r1 is None else r1
        a, b = Vector(p0), Vector(p1)
        ax = (b - a).normalized()
        ref = Vector((0, 0, 1)) if abs(ax.z) < 0.9 else Vector((1, 0, 0))
        u = ax.cross(ref).normalized(); v = ax.cross(u).normalized()
        def ring(c, r):
            return [tuple(c + (u * math.cos(phase + 2 * math.pi * i / segs) * squash[0] + v * math.sin(phase + 2 * math.pi * i / segs) * squash[1]) * r) for i in range(segs)]
        R0, R1 = ring(a, r0), ring(b, r1)
        m = mats or {}
        out = []
        for i in range(segs):
            j = (i + 1) % segs
            f = self.poly([R0[i], R0[j], R1[j], R1[i]], m.get('side', mat), part)
            out.append(f)
        # cap windings follow the axis direction
        if cap0 and r0 > 1e-6: self.poly(list(R0), m.get('cap0', mat), part)
        if cap1 and r1 > 1e-6: self.poly(list(reversed(R1)), m.get('cap1', mat), part)
        return out

    def loft(self, rings, mat, part='hull', cap_first=True, cap_last=True, mat_of=None, closed=True):
        """Quad strips between rings (lists of equal length of game-frame points). Rings run front-to-back or any order: each ring
        lists its points so that, for ring k -> k+1 increasing, the quads wind outward (see hull.py). mat_of(k, i) -> material name."""
        n = len(rings[0])
        faces = []
        for k in range(len(rings) - 1):
            A, B = rings[k], rings[k + 1]
            for i in range(n if closed else n - 1):
                j = (i + 1) % n
                mm = mat_of(k, i) if mat_of else mat
                faces.append(self.poly([A[i], B[i], B[j], A[j]], mm, part))
        if cap_first: self.poly(list(rings[0]), mat, part)
        if cap_last: self.poly(list(reversed(rings[-1])), mat, part)
        return faces

    def inset(self, faces, thickness, depth, mat=None):
        """Panel recess/raise: inset individual faces. depth < 0 pushes them in."""
        fs = [f for f in faces if f and f.is_valid]
        if not fs: return []
        r = bmesh.ops.inset_individual(self.bm, faces=fs, thickness=thickness, depth=depth, use_even_offset=True)
        if mat is not None:
            for f in r['faces']:
                f.material_index = self.matIndex[mat] if isinstance(mat, str) else mat
        return r['faces']

    # ───────── finishing ─────────
    def to_object(self):
        me = bpy.data.meshes.new(f'{self.id}_lod{self.lod}')
        bmesh.ops.triangulate(self.bm, faces=self.bm.faces[:], quad_method='BEAUTY', ngon_method='BEAUTY')
        self.bm.to_mesh(me)
        for m in self.mats:
            me.materials.append(self.blender_material(m))
        ob = bpy.data.objects.new(me.name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob

    def blender_material(self, m):
        bm = bpy.data.materials.new(f"{self.id}_{m['name']}")
        bm.use_nodes = True
        bsdf = bm.node_tree.nodes.get('Principled BSDF')
        bsdf.inputs['Base Color'].default_value = [c / 255 for c in m['color']] + [1]
        bsdf.inputs['Roughness'].default_value = m['rough']
        bsdf.inputs['Metallic'].default_value = m['metal']
        if m['emissive'] or m['kind'] == 'lamp':
            e = m['emissive'] or m['color']
            bsdf.inputs['Emission Color'].default_value = [c / 255 for c in e] + [1]
            bsdf.inputs['Emission Strength'].default_value = 3.0
        return bm

# ───────────────────────── baking and painting ─────────────────────────
def unwrap(ob, margin, angle=52):
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin, area_weight=0.6, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=margin, rotate=True, margin_method="FRACTION")
    bpy.ops.object.mode_set(mode='OBJECT')

def bake_ao(ob, res, distance, samples):
    """Bake ambient occlusion into an res x res image (the whole mesh under one dummy material). Returns a float array (res,res), row 0 = top."""
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.world = scene.world or bpy.data.worlds.new('w')
    scene.world.light_settings.distance = distance
    img = bpy.data.images.new('ao', res, res, alpha=False, float_buffer=False)
    img.colorspace_settings.name = 'Non-Color'
    me = ob.data
    saved = [p.material_index for p in me.polygons]
    saved_mats = list(me.materials)
    dummy = bpy.data.materials.new('ao_dummy'); dummy.use_nodes = True
    nt = dummy.node_tree
    tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = img
    nt.nodes.active = tex
    me.materials.clear(); me.materials.append(dummy)
    for p in me.polygons: p.material_index = 0
    bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.object.bake(type='AO', margin=6, margin_type='EXTEND', use_clear=True)
    px = np.zeros(res * res * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    ao = px.reshape(res, res, 4)[:, :, 0][::-1].copy()   # Blender's row 0 is the bottom
    me.materials.clear()
    for m in saved_mats: me.materials.append(m)
    for p, k in zip(me.polygons, saved): p.material_index = k
    bpy.data.images.remove(img)
    return ao

def raster(uv, pos, mat, res):
    """Rasterize triangles in UV space. uv (T,3,2) in 0..1 (v up), pos (T,3,3) game frame. Returns tri id, position, normal, mat, filled mask; row 0 = top."""
    tri = np.full((res, res), -1, dtype=np.int32)
    P = np.zeros((res, res, 3), dtype=np.float32)
    N = np.zeros((res, res, 3), dtype=np.float32)
    for t in range(len(uv)):
        a = np.array([uv[t, 0, 0] * res, (1 - uv[t, 0, 1]) * res])
        b = np.array([uv[t, 1, 0] * res, (1 - uv[t, 1, 1]) * res])
        c = np.array([uv[t, 2, 0] * res, (1 - uv[t, 2, 1]) * res])
        x0, x1 = int(max(0, math.floor(min(a[0], b[0], c[0])))), int(min(res - 1, math.ceil(max(a[0], b[0], c[0]))))
        y0, y1 = int(max(0, math.floor(min(a[1], b[1], c[1])))), int(min(res - 1, math.ceil(max(a[1], b[1], c[1]))))
        if x1 < x0 or y1 < y0: continue
        xs, ys = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-12: continue
        w0 = ((b[1] - c[1]) * (xs - c[0]) + (c[0] - b[0]) * (ys - c[1])) / d
        w1 = ((c[1] - a[1]) * (xs - c[0]) + (a[0] - c[0]) * (ys - c[1])) / d
        w2 = 1 - w0 - w1
        e = -0.02
        m = (w0 >= e) & (w1 >= e) & (w2 >= e)
        if not m.any(): continue
        p = w0[..., None] * pos[t, 0] + w1[..., None] * pos[t, 1] + w2[..., None] * pos[t, 2]
        n = np.cross(pos[t, 1] - pos[t, 0], pos[t, 2] - pos[t, 0]); nl = np.linalg.norm(n)
        n = n / nl if nl > 0 else np.array([0, 0, 1.0])
        sl = (slice(y0, y1 + 1), slice(x0, x1 + 1))
        tri[sl][m] = t
        P[sl][m] = p[m]
        N[sl][m] = n
    return tri, P, N

def dilate(arrs, filled, iters):
    """Spread filled texels outward (so a bilinear/seam sample finds paint): arrs is a list of (res,res,k) arrays."""
    f = filled.copy()
    for _ in range(iters):
        grow = np.zeros_like(f)
        newv = [np.zeros_like(a) for a in arrs]
        cnt = np.zeros(f.shape, dtype=np.int32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            sh = np.roll(np.roll(f, dy, 0), dx, 1)
            take = sh & ~f
            cnt += take
            for a, nv in zip(arrs, newv):
                nv += np.where(take[..., None], np.roll(np.roll(a, dy, 0), dx, 1), 0)
        add = cnt > 0
        for a, nv in zip(arrs, newv):
            a[add] = (nv[add] / cnt[add][:, None]).astype(a.dtype)
        f = f | add
    return f

def kmeans_palette(rgb, k=256, seed=1, iters=8):
    rng = np.random.default_rng(seed)
    pts = rgb.reshape(-1, 3).astype(np.float32)
    uniq = np.unique(pts.astype(np.uint8), axis=0).astype(np.float32)
    if len(uniq) <= k:
        pal = np.zeros((k, 3), np.float32); pal[:len(uniq)] = uniq
        return pal
    sample = pts[rng.choice(len(pts), min(len(pts), 24000), replace=False)]
    cen = sample[rng.choice(len(sample), k, replace=False)].copy()
    for _ in range(iters):
        d = ((sample[:, None, :] - cen[None]) ** 2).sum(-1)
        lab = d.argmin(1)
        for c in range(k):
            s = sample[lab == c]
            if len(s): cen[c] = s.mean(0)
    return cen

def quantize(rgb, pal):
    flat = rgb.reshape(-1, 3).astype(np.float32)
    idx = np.zeros(len(flat), dtype=np.uint8)
    for i in range(0, len(flat), 8192):
        d = ((flat[i:i + 8192, None, :] - pal[None]) ** 2).sum(-1)
        idx[i:i + 8192] = d.argmin(1)
    return idx.reshape(rgb.shape[:2])

# ───────────────────────── painting: the texture styles ─────────────────────────
def paint(builder, tri, P, N, ao, matid, res, ctx):
    """The atlas colors (res,res,3 floats 0..255) for every texel, from its material's style and its place on the model."""
    out = np.zeros((res, res, 3), np.float32)
    ax = np.abs(N).argmax(-1)                       # the face's dominant axis: 0 x, 1 y, 2 z
    # local panel coordinates: the two axes that are not the dominant one
    A = np.where(ax == 0, P[..., 1], P[..., 0])
    Bc = np.where(ax == 2, P[..., 1], P[..., 2])
    aoc = np.clip(ao, 0, 1)
    for mi, m in enumerate(builder.mats):
        sel = matid == mi
        if not sel.any(): continue
        col = np.array(m['color'], np.float32)
        if not m['tex']:
            out[sel] = col
            continue
        sa = m.get('style_args') or {}
        cell_a, cell_b = sa.get('cell', (2.6, 1.7))
        lw = sa.get('line', 0.11) * ctx['line_scale']
        a, b = A[sel], Bc[sel]
        ia, ib = np.floor(a / cell_a), np.floor(b / cell_b)
        fa, fb = a / cell_a - ia, b / cell_b - ib
        h = hashn(ia.astype(np.int64) + ax[sel] * 97, ib.astype(np.int64), sa.get('seed', 3))
        shade = 1.0 + (h - 0.5) * sa.get('vary', 0.16)
        # panel seams: a dark line on the cell edge with a one-texel soft edge (so a line off the texel grid shades, it does not stair-step), a thin light edge beside it
        tm = ctx.get('texm', 0.08)
        soft = lambda d, w: np.clip((w + 0.5 * tm - d) / tm, 0, 1)
        da = np.minimum(fa, 1 - fa) * cell_a
        db = np.minimum(fb, 1 - fb) * cell_b
        dline = np.minimum(da, db)
        seam = soft(dline, lw * 0.5)
        edge = soft(np.abs(dline - lw * 1.5), lw * 0.5) * (np.minimum(fa, fb) < 0.5)
        shade = shade * (1 - 0.48 * seam) * (1 + 0.1 * edge * (1 - seam))
        # fasteners along the seams
        rv = (np.abs(((a * 3.1) % 1.0) - 0.5) < 0.12) & (np.abs(((b * 3.1) % 1.0) - 0.5) < 0.12) & (dline > lw * 2.2) & (dline < lw * 3.6)
        shade = np.where(rv, shade * 0.72, shade)
        # sub-panel plating in some cells: a second, finer grid
        if sa.get('fine'):
            fa2, fb2 = (a / (cell_a * 0.5)) % 1.0, (b / (cell_b * 0.5)) % 1.0
            d2 = np.minimum(np.minimum(fa2, 1 - fa2) * cell_a * 0.5, np.minimum(fb2, 1 - fb2) * cell_b * 0.5)
            shade = np.where((h > 0.55) & (d2 < lw * 0.6), shade * 0.8, shade)
        # grime: streaks along the flow (x), heavier low and in the dark of the AO
        gx = P[..., 0][sel]
        streak = vnoise(gx * 0.45, b * 2.1, 5) * 0.6 + vnoise(gx * 1.7, b * 6.0, 9) * 0.4
        grime = np.clip((streak - 0.45) * 1.6, 0, 1) * sa.get('grime', 0.35)
        k = np.clip(0.40 + 0.60 * np.power(aoc[sel], 0.85), 0, 1)
        c3 = col[None, :] * (shade * k * (1 - grime * 0.55))[:, None]
        # a warm soot stain behind the engines
        for (sx, sy, sz, sr) in ctx.get('soot', []):
            dd = np.sqrt((P[..., 0][sel] - sx) ** 2 + (P[..., 1][sel] - sy) ** 2 + (P[..., 2][sel] - sz) ** 2)
            s = np.clip(1 - dd / sr, 0, 1)[:, None]
            c3 = c3 * (1 - 0.55 * s) + np.array([40, 30, 24], np.float32) * 0.55 * s
        out[sel] = c3
    # edge wear: bevels show bare metal, lighter and less saturated
    if 'wear' in ctx and ctx['wear'] is not None:
        wm = (ctx['wear'][np.clip(tri, 0, None)] > 0) & (tri >= 0)
        if wm.any():
            lum = out[wm].mean(-1, keepdims=True)
            out[wm] = out[wm] * 0.55 + lum * 0.45 + 22.0
    # decals: functions of position and normal that the model script gives (stripes, chevrons, numbers) -> recolor texels
    for fn in ctx.get('decals', []):
        fn(out, P, N, matid, tri >= 0)
    return np.clip(out, 0, 255)

# ───────────────────────── the build of one LOD ─────────────────────────
def transfer(B, src, tri, P, N, texmat, res):
    """The color of a LOD from the first one (src): for every texel the finest LOD's surface seen from straight above it (a ray along the texel's normal,
    from 12 m out), its painted texel read from the finest atlas at the mip that matches this atlas's size (so the baked detail is a mean, not one sample).
    A texel the ray misses takes the nearest point. A material that is not painted (a lamp, glass) takes its own color."""
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    pos0, uv0, mat0, q0 = src['pos'], src['uv'], src['matid'], src['qimg']
    if 'bvh' not in src:
        verts = [Vector(map(float, p)) for p in pos0.reshape(-1, 3)]
        src['bvh'] = BVHTree.FromPolygons(verts, [(3 * t, 3 * t + 1, 3 * t + 2) for t in range(len(pos0))])
    bvh = src['bvh']
    # the first atlas's mips: 2 x 2 means, by the share of its filled texels (so empty texels do not darken the mean)
    R0 = q0.shape[0]; lv = max(0, int(round(math.log2(R0 / res)))); w = src['fill'].astype(np.float32); c = q0 * w[..., None]
    for _ in range(lv):
        c = c.reshape(c.shape[0] // 2, 2, c.shape[1] // 2, 2, 3).sum((1, 3)); w = w.reshape(w.shape[0] // 2, 2, w.shape[1] // 2, 2).sum((1, 3))
    mip = c / np.maximum(w[..., None], 1e-6); mw = w > 0
    S0 = R0 >> lv
    out = np.zeros((res, res, 3), np.float32)
    ys, xs = np.nonzero(tri >= 0)
    mats0 = B.mats
    for y, x in zip(ys.tolist(), xs.tolist()):
        p, n = P[y, x], N[y, x]
        o = Vector((p[0] + n[0] * 12.0, p[1] + n[1] * 12.0, p[2] + n[2] * 12.0))
        hit = bvh.ray_cast(o, Vector((-n[0], -n[1], -n[2])), 30.0)
        if hit[0] is None:
            hit = bvh.find_nearest(Vector((float(p[0]), float(p[1]), float(p[2]))))
        if hit[0] is None: continue
        t = hit[2]; m = mats0[mat0[t]]
        if not m['tex']: out[y, x] = m['color']; continue
        a, b, c3 = pos0[t]; l = hit[0]
        v0, v1, v2 = b - a, c3 - a, np.array([l.x, l.y, l.z], np.float32) - a
        d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1
        den = d00 * d11 - d01 * d01
        if abs(den) < 1e-12: continue
        bv = (d11 * d20 - d01 * d21) / den; bw = (d00 * d21 - d01 * d20) / den; bu = 1 - bv - bw
        uvp = uv0[t, 0] * bu + uv0[t, 1] * bv + uv0[t, 2] * bw
        px = min(S0 - 1, max(0, int(uvp[0] * S0))); py = min(S0 - 1, max(0, int((1 - uvp[1]) * S0)))
        out[y, x] = mip[py, px] if mw[py, px] else m['color']
    return out

def bake_lod(B, res, ctx, work, src=None):
    import time as _t; T0 = _t.time()
    def say(m): print(f'  [{_t.time() - T0:6.1f}s] {m}', flush=True)
    ob = B.to_object()
    margin = ctx.get('margin_px', 1.6) / res
    unwrap(ob, margin, ctx.get('unwrap_angle', 52))
    me = ob.data
    nT = len(me.polygons)
    uvl = me.uv_layers.active.data
    uv = np.zeros((nT, 3, 2), np.float32)
    pos = np.zeros((nT, 3, 3), np.float32)
    matid = np.zeros(nT, np.int32)
    part = np.zeros(nT, np.int32)
    lay = me.attributes.get('part'); wlay = me.attributes.get('wear')
    wear = np.zeros(nT, np.int32)
    for t, p in enumerate(me.polygons):
        for k, li in enumerate(p.loop_indices):
            uv[t, k] = uvl[li].uv
            v = me.vertices[me.loops[li].vertex_index].co
            pos[t, k] = (v.x, -v.y, v.z)            # back to the game frame
        matid[t] = p.material_index
        if lay is not None: part[t] = lay.data[t].value
        if wlay is not None: wear[t] = wlay.data[t].value
    # triangle winding: Blender's CCW-outward becomes clockwise in the game frame; the game wants the Newell normal outward
    pos = pos[:, ::-1].copy(); uv = uv[:, ::-1].copy()
    say('unwrapped'); ctx['wear'] = wear
    tri, P, N = raster(uv, pos, matid, res); say('rastered')
    ao = bake_ao(ob, res, ctx.get('ao_distance', 7.0), ctx.get('ao_samples', 24)) if src is None else np.ones((res, res), np.float32)
    say('ao')
    filled = tri >= 0
    # the baked occlusion is noisy at a few samples: a 3 x 3 average over the texels of the same material's island (a masked box blur), so the quantizer does not speckle it
    w = filled.astype(np.float32); acc = np.where(filled, ao, 0).astype(np.float32); cnt = w.copy()
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dy or dx: acc += np.roll(np.roll(np.where(filled, ao, 0), dy, 0), dx, 1) * np.roll(np.roll(w, dy, 0), dx, 1); cnt += np.roll(np.roll(w, dy, 0), dx, 1)
    ao = np.where(filled, acc / np.maximum(cnt, 1), ao)
    texmat = np.where(filled, matid[np.clip(tri, 0, None)], 0)
    img = paint(B, tri, P, N, ao, texmat, res, ctx) if src is None else transfer(B, src, tri, P, N, texmat, res)
    say('painted'); fill_idx = dilate([img], filled, 5)
    # palette (a LOD baked from the first keeps its palette: the same colors)
    pal = kmeans_palette(img[filled], 256, seed=1) if src is None else src['palette_f']
    say('palette'); idx = quantize(img, pal); say('quantized')
    qimg = pal[idx]
    # per-triangle color: the mean of the painted (quantized) texels it owns, else a sample at its middle
    tid = tri[filled]
    sums = np.stack([np.bincount(tid, weights=qimg[filled][:, c], minlength=nT) for c in range(3)], 1)
    cnt = np.bincount(tid, minlength=nT).astype(np.float32)
    avg = np.where(cnt[:, None] > 0, sums / np.maximum(cnt[:, None], 1), 0)
    for t in np.where(cnt == 0)[0]:
        cu, cv = uv[t].mean(0)
        x = int(np.clip(cu * res, 0, res - 1)); y = int(np.clip((1 - cv) * res, 0, res - 1))
        avg[t] = qimg[y, x]
    for t in range(nT):
        m = B.mats[matid[t]]
        if not m['tex']: avg[t] = m['color']
    # the export's own copy of the triangles (`pos` and `uv` stay in the model's frame: the next LOD's transfer reads them). With ctx['mirror_y'] (CONFIG paint) the copy is
    # turned over in Y and its winding reversed with it (a mirror makes the Newell normal point inward, a swap of two corners makes it outward again): see mirror_y in
    # the module docstring. The atlas, the per-triangle colors and the materials are the same either way.
    pos_m, uv_m = pos, uv
    vpos, vuv = pos, uv
    if ctx.get('mirror_y'):
        vpos = (pos * np.array([1, -1, 1], np.float32))[:, ::-1].copy(); vuv = uv[:, ::-1].copy()
    # vertex normals: smooth between faces within 38 degrees, so a consumer can shade round things round
    pos, uv = vpos, vuv
    fn = np.cross(pos[:, 1] - pos[:, 0], pos[:, 2] - pos[:, 0]); fl = np.linalg.norm(fn, axis=1, keepdims=True); fn = fn / np.maximum(fl, 1e-12)
    keyp = np.round(pos.reshape(-1, 3) * 1e4).astype(np.int64)
    groups = {}
    for i, k in enumerate(map(tuple, keyp)): groups.setdefault(k, []).append(i // 3)
    vn = np.zeros((nT, 3, 3), np.float32)
    for k, tris in groups.items():
        ns = fn[tris]
        for i, t in enumerate(tris):
            sel = (ns @ fn[t]) > math.cos(math.radians(38))
            s = ns[sel].sum(0); l = np.linalg.norm(s)
            vn[t, [j for j in range(3) if tuple(keyp[t * 3 + j]) == k][0]] = s / l if l > 0 else fn[t]
    # indexed vertices, deduped on (position, uv)
    uvq = np.round(uv * res * 16).astype(np.int32)
    vmap, verts, idxs = {}, [], []
    for t in range(nT):
        tri_idx = []
        for j in range(3):
            key = (tuple(keyp[t * 3 + j]), tuple(uvq[t, j]))
            if key not in vmap:
                vmap[key] = len(verts)
                verts.append((pos[t, j], vn[t, j], uv[t, j]))
            tri_idx.append(vmap[key])
        idxs.append(tri_idx)
    area = 0.5 * np.linalg.norm(np.cross(pos[:, 1] - pos[:, 0], pos[:, 2] - pos[:, 0]), axis=1).sum()
    texM = float(math.sqrt(area / max(1, filled.sum())))      # meters a texel covers, on average
    # (a station's LOD has more than 65,535 vertices: its indices are 32 bit and the manifest says so: idx32)
    return {
        'texM': texM, 'res': res, 'tris': nT, 'verts': verts, 'idx': np.array(idxs, np.uint32 if len(verts) > 65535 else np.uint16), 'mat': matid.astype(np.uint8), 'part': part.astype(np.uint8),
        'color': np.clip(np.round(avg), 0, 255).astype(np.uint8), 'palette': np.clip(np.round(pal), 0, 255).astype(np.uint8),
        'atlas': idx.astype(np.uint8), 'ob': ob, 'ao': ao, 'qimg': np.where(fill_idx[..., None], qimg, 0), 'fill': fill_idx,
        'pos': pos_m, 'uv': uv_m, 'matid': matid, 'palette_f': pal,
    }

def lod_bytes(L):
    """One LOD's arrays as little-endian bytes, each section 4-aligned; returns (bytes, offsets)."""
    V = L['verts']
    pos = np.array([v[0] for v in V], np.float32)
    nrm = np.clip(np.round(np.array([v[1] for v in V]) * 127), -127, 127).astype(np.int8)
    nrm4 = np.zeros((len(V), 4), np.int8); nrm4[:, :3] = nrm
    uv = np.array([[v[2][0] * L['res'], (1 - v[2][1]) * L['res']] for v in V], np.float32)
    uvq = np.clip(np.round(uv * 16), 0, 65535).astype(np.uint16)
    parts = []
    off = {}
    def add(name, arr):
        b = arr.tobytes()
        pad = (-len(b)) % 4
        off[name] = [sum(len(x) for x in parts), len(b)]
        parts.append(b + b'\0' * pad)
    add('pos', pos); add('nrm', nrm4); add('uv', uvq); add('idx', L['idx']); add('mat', L['mat']); add('part', L['part']); add('color', L['color'])
    add('palette', L['palette']); add('atlas', L['atlas'])
    return b''.join(parts), off

def run(module_name, out_dir):
    sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'models'))
    mod = importlib.import_module(module_name)
    os.makedirs(out_dir, exist_ok=True)
    cfg = mod.CONFIG
    results, blobs, atlas_imgs = [], [], []
    manifest_mats = None
    for lod, res in enumerate(cfg['atlas']):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        B = Builder(cfg['id'], lod)
        mod.build(B, lod)
        ctx = dict(cfg.get('paint', {}))
        ctx['line_scale'] = (cfg['atlas'][0] / res) ** 0.85
        ctx['texm'] = cfg.get('texm', 0.08) * cfg['atlas'][0] / res
        ctx.setdefault('decals', getattr(mod, 'decals', lambda lod: [])(lod))
        L = bake_lod(B, res, ctx, out_dir, src=(results[0][1] if (lod > 0 and cfg.get('bake_from_lod0')) else None))
        data, off = lod_bytes(L)
        blobs.append((data, off, L))
        if manifest_mats is None:
            manifest_mats = [{k: v for k, v in m.items() if k not in ('style', 'style_args') and not (k == 'player' and v is None)} for m in B.mats]
        results.append((B, L))
        print(f'lod{lod}: {L["tris"]} tris, {len(L["verts"])} verts, atlas {res}')
        if lod == 0:
            parts, attach = B.parts, B.attach
    # the binary: LOD blocks one after another
    bin_all, lods_meta = b'', []
    for data, off, L in blobs:
        base = len(bin_all)
        lods_meta.append({'tris': L['tris'], 'verts': len(L['verts']), 'idx32': bool(L['idx'].dtype == np.uint32), 'atlas': L['res'], 'texM': round(L['texM'], 4), 'bytes': [base, len(data)],
                          'sections': {k: [base + o[0], o[1]] for k, o in off.items()}})
        bin_all += data
    mirror = bool(cfg.get('paint', {}).get('mirror_y'))
    if mirror:   # the attach points go with the triangles (their Y turned over); the glb is given the flag to put the model back as the designer sees it
        attach = {k: [{kk: ([vv[0], -vv[1], vv[2]] if kk in ('p', 'd', 'center', 'n') else vv) for kk, vv in it.items()} for it in items] for k, items in attach.items()}
    manifest = {
        'schema': 1, 'assetType': 'hd-model', 'id': cfg['id'], 'name': cfg.get('name', cfg['id']), 'units': 'meters',
        'axes': {'x': 'fore', 'y': 'starboard', 'z': 'up'},
        'bounds': cfg['bounds'](attach) if callable(cfg.get('bounds')) else cfg.get('bounds'),
        'lods': lods_meta, 'lodPx': cfg['lodPx'], 'size': cfg['size'],
        'materials': manifest_mats, 'parts': parts, 'attach': attach, 'faceOrder': 'newell-outward',
    }
    # bounds from LOD 0 when the model did not say
    V0 = np.array([v[0] for v in blobs[0][2]['verts']])
    manifest['bounds'] = [np.round(V0.min(0), 3).tolist(), np.round(V0.max(0), 3).tolist()]
    with open(os.path.join(out_dir, f"{cfg['id']}.hdm.json"), 'w') as f:
        json.dump(manifest, f, separators=(',', ':'))
    with open(os.path.join(out_dir, f"{cfg['id']}.hdm.bin"), 'wb') as f:
        f.write(bin_all)
    # inspection output: the atlases as PNGs and a GLB
    glb_scene(results, manifest, out_dir, mirror)
    return manifest

def glb_scene(results, manifest, out_dir, mirror=False):
    """Rebuild the final models (every LOD with its baked atlas) and write them as a GLB, next to PNGs of the atlases."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ids = manifest['id']
    for lod, (B, L) in enumerate(results):
        res = L['res']
        img = bpy.data.images.new(f'{ids}_atlas{lod}', res, res, alpha=False)
        rgba = np.ones((res, res, 4), np.float32)
        rgba[..., :3] = (L['palette'][L['atlas']].astype(np.float32) / 255.0)
        img.pixels.foreach_set(rgba[::-1].reshape(-1))
        img.pack()
        # also keep a PNG on disk
        img.filepath_raw = os.path.join(out_dir, f'atlas{lod}.png'); img.file_format = 'PNG'; img.save()
        mats = []
        for m in B.mats:
            bm = bpy.data.materials.new(f"{ids}_{m['name']}_{lod}")
            bm.use_nodes = True
            bs = bm.node_tree.nodes.get('Principled BSDF')
            if m['tex']:
                tx = bm.node_tree.nodes.new('ShaderNodeTexImage'); tx.image = img; tx.interpolation = 'Closest'
                bm.node_tree.links.new(tx.outputs['Color'], bs.inputs['Base Color'])
            else:
                bs.inputs['Base Color'].default_value = [c / 255 for c in m['color']] + [1]
            bs.inputs['Roughness'].default_value = m['rough']; bs.inputs['Metallic'].default_value = m['metal']
            if m['emissive'] or m['kind'] == 'lamp':
                e = m['emissive'] or m['color']
                bs.inputs['Emission Color'].default_value = [c / 255 for c in e] + [1]; bs.inputs['Emission Strength'].default_value = 3.0
            mats.append(bm)
        V = L['verts']
        me = bpy.data.meshes.new(f'{ids}_lod{lod}')
        sy = 1.0 if mirror else -1.0     # (mirror_y: the exported Y is already Blender's: the mirror of the game frame is the model's own frame)
        co = [(v[0][0], sy * v[0][1], v[0][2]) for v in V]
        faces = [tuple(t) if mirror else tuple(reversed(t)) for t in L['idx'].tolist()]   # back to Blender's outward winding
        me.from_pydata(co, [], faces)
        for m in mats: me.materials.append(m)
        for p, k in zip(me.polygons, L['mat']): p.material_index = int(k)
        uvl = me.uv_layers.new(name='atlas')
        for p in me.polygons:
            for li in p.loop_indices:
                vi = me.loops[li].vertex_index
                uvl.data[li].uv = (float(V[vi][2][0]), float(V[vi][2][1]))
        me.update()
        ob = bpy.data.objects.new(f'lod{lod}', me)
        bpy.context.scene.collection.objects.link(ob)
        if lod == 0:
            for kind, items in manifest['attach'].items():
                for it in items:
                    p = it.get('p') or it.get('center')
                    if not p: continue
                    e = bpy.data.objects.new(f"{kind}:{it.get('id', '')}", None)
                    e.empty_display_size = 0.4
                    e.location = (p[0], (1.0 if mirror else -1.0) * p[1], p[2])
                    bpy.context.scene.collection.objects.link(e)
    try:
        bpy.ops.export_scene.gltf(filepath=os.path.join(out_dir, f"{ids}.glb"), export_format='GLB', export_apply=True)
    except Exception as ex:
        print('glb export failed:', ex)

if __name__ == '__main__':
    argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    m = run(argv[0], argv[1])
    print('built', m['id'], [l['tris'] for l in m['lods']])
