"""mat2glsl: read the materials of a .blend and write GLSL, one function per material, into a generated JS module.

    <bpy python> mat2glsl.py <materials.blend> <out.js>

A material is Material Output -> Principled BSDF (Base Color = albedo, Roughness, Emission Color x Strength) with its Normal fed by a Bump node whose Height input is the
material's height. The graph behind those sockets may use the nodes below (and nothing else: any other node stops the run with an error that names the node and the material).
Coordinates: Texture Coordinate's Object output is the point `p` in meters.

Supported: Texture Coordinate (Object), Mapping (Point), Noise (3D; fBm, multifractal, ridged, hetero; no distortion), Voronoi (3D Euclidean; F1, F2, distance to edge; no detail),
Wave (bands, rings; sine, saw, triangle; distortion), Color Ramp (linear, constant, ease), Mix (float, color, vector; uniform factor), Math, Map Range (float), Invert, Clamp,
Separate/Combine XYZ, Value, RGB.
"""
import bpy, sys, os, math, json


class Unsupported(Exception):
    pass


def num(x):
    s = '%.9g' % x
    return s if any(c in s for c in '.e') or 'n' in s else s + '.0'


def vec(v):
    return 'vec3(%s, %s, %s)' % (num(v[0]), num(v[1]), num(v[2]))


class Gen:
    def __init__(self, mat):
        self.mat = mat; self.nt = mat.node_tree; self.lines = []; self.memo = {}; self.n = 0

    def err(self, node, why=''):
        raise Unsupported("material '%s': unsupported node '%s' (%s)%s" % (self.mat.name, node.name, node.bl_idname, ': ' + why if why else ''))

    def tmp(self, ty, expr):
        self.n += 1
        v = 'v%d' % self.n
        self.lines.append('  %s %s = %s;' % (ty, v, expr))
        return v

    def default(self, sock, ty):
        d = sock.default_value
        if hasattr(d, '__len__'):
            return vec(d) if ty == 'vec3' else num(sum(d[:3]) / 3.0)
        return ('vec3(%s)' % num(d)) if ty == 'vec3' else num(float(d))

    def get(self, sock, ty):
        """The GLSL expression of an input socket as 'float' or 'vec3'."""
        if not sock.is_linked:
            return self.default(sock, ty)
        link = sock.links[0]
        fs = link.from_socket
        expr, have = self.out(link.from_node, fs)
        if have == ty:
            return expr
        if ty == 'vec3':
            return 'vec3(%s)' % expr
        return 'bl_bw(%s)' % expr if fs.type == 'RGBA' else '(dot(%s, vec3(1.0)) / 3.0)' % expr

    def out(self, node, fs):
        key = (node.name, fs.identifier)
        if key not in self.memo:
            self.memo[key] = self.node(node, fs)
        return self.memo[key]

    def node(self, n, fs):
        t = n.bl_idname
        g = lambda name, ty: self.get(n.inputs[name], ty)
        if n.mute:
            self.err(n, 'muted')
        if t == 'ShaderNodeTexCoord':
            if fs.name != 'Object':
                self.err(n, "only the Object output is supported, not '%s'" % fs.name)
            return 'p', 'vec3'
        if t == 'ShaderNodeMapping':
            if n.vector_type != 'POINT':
                self.err(n, 'only Point mapping')
            v = g('Vector', 'vec3'); r = g('Rotation', 'vec3')
            rot = n.inputs['Rotation']
            e = 'bl_euler(%s) * (%s * %s)' % (r, v, g('Scale', 'vec3')) if (rot.is_linked or any(abs(x) > 1e-9 for x in rot.default_value)) else '(%s * %s)' % (v, g('Scale', 'vec3'))
            return self.tmp('vec3', '%s + %s' % (e, g('Location', 'vec3'))), 'vec3'
        if t == 'ShaderNodeTexNoise':
            if n.noise_dimensions != '3D':
                self.err(n, 'only 3D')
            if fs.name != 'Factor':
                self.err(n, 'only the Factor output')
            d = n.inputs['Distortion']
            if d.is_linked or d.default_value != 0:
                self.err(n, 'distortion is not supported')
            if not n.inputs['Vector'].is_linked:
                self.err(n, 'the Vector input must be linked')
            co = '(%s * %s)' % (g('Vector', 'vec3'), g('Scale', 'float'))
            a = (co, g('Detail', 'float'), g('Roughness', 'float'), g('Lacunarity', 'float'))
            k = n.noise_type
            if k == 'FBM':
                e = 'bl_fbm(%s, %s, %s, %s, %s)' % (*a, 'true' if n.normalize else 'false')
            elif k == 'MULTIFRACTAL':
                e = 'bl_multi(%s, %s, %s, %s)' % a
            elif k == 'RIDGED_MULTIFRACTAL':
                e = 'bl_ridged(%s, %s, %s, %s, %s, %s)' % (*a, g('Offset', 'float'), g('Gain', 'float'))
            elif k == 'HETERO_TERRAIN':
                e = 'bl_hetero(%s, %s, %s, %s, %s)' % (*a, g('Offset', 'float'))
            else:
                self.err(n, 'noise type ' + k)
            return self.tmp('float', e), 'float'
        if t == 'ShaderNodeTexVoronoi':
            if n.voronoi_dimensions != '3D' or n.distance != 'EUCLIDEAN' or n.feature not in ('F1', 'F2', 'DISTANCE_TO_EDGE'):
                self.err(n, 'only 3D Euclidean F1, F2, distance to edge')
            if n.feature != 'DISTANCE_TO_EDGE':
                dt = n.inputs['Detail']
                if dt.is_linked or dt.default_value != 0:
                    self.err(n, 'fractal detail is not supported')
            if fs.name not in ('Distance', 'Color'):
                self.err(n, 'only the Distance and Color outputs')
            if not n.inputs['Vector'].is_linked:
                self.err(n, 'the Vector input must be linked')
            co = '(%s * %s)' % (g('Vector', 'vec3'), g('Scale', 'float'))
            v = self.tmp('vec4', 'bl_voronoi(%s, %s, %d)' % (co, g('Randomness', 'float'), {'F1': 0, 'F2': 1, 'DISTANCE_TO_EDGE': 2}[n.feature]))
            self.memo[(n.name, 'Distance')] = (v + '.x', 'float'); self.memo[(n.name, 'Color')] = (v + '.yzw', 'vec3')
            return self.memo[(n.name, fs.identifier)]
        if t == 'ShaderNodeTexWave':
            if fs.name not in ('Fac', 'Factor', 'Color'):
                self.err(n, 'only the Color and Fac outputs')
            if not n.inputs['Vector'].is_linked:
                self.err(n, 'the Vector input must be linked')
            ty = 0 if n.wave_type == 'BANDS' else 1
            dn = n.bands_direction if ty == 0 else n.rings_direction
            di = {'X': 0, 'Y': 1, 'Z': 2, 'DIAGONAL': 3, 'SPHERICAL': 3}[dn]
            pr = {'SIN': 0, 'SAW': 1, 'TRI': 2}[n.wave_profile]
            e = 'bl_wave(%s * %s, 1.0, %s, %s, %s, %s, %s, %d, %d, %d)' % (g('Vector', 'vec3'), g('Scale', 'float'), g('Distortion', 'float'), g('Detail', 'float'), g('Detail Scale', 'float'), g('Detail Roughness', 'float'), g('Phase Offset', 'float'), ty, di, pr)
            v = self.tmp('float', e)
            return (v, 'float') if fs.name != 'Color' else ('vec3(%s)' % v, 'vec3')
        if t == 'ShaderNodeValToRGB':
            if fs.name != 'Color':
                self.err(n, 'only the Color output')
            cr = n.color_ramp
            if cr.interpolation not in ('LINEAR', 'CONSTANT', 'EASE') or cr.color_mode != 'RGB':
                self.err(n, 'ramp interpolation %s / %s' % (cr.interpolation, cr.color_mode))
            f = self.tmp('float', g('Fac', 'float'))
            els = list(cr.elements)
            c = self.tmp('vec3', vec(els[0].color))
            for a, b in zip(els, els[1:]):
                if cr.interpolation == 'CONSTANT':
                    self.lines.append('  %s = mix(%s, %s, step(%s, %s));' % (c, c, vec(b.color), num(b.position), f))
                else:
                    w = 'clamp((%s - %s) / %s, 0.0, 1.0)' % (f, num(a.position), num(max(b.position - a.position, 1e-9)))
                    if cr.interpolation == 'EASE':
                        w = 'smoothstep(0.0, 1.0, %s)' % w
                    self.lines.append('  %s = mix(%s, %s, %s);' % (c, c, vec(b.color), w))
            return c, 'vec3'
        if t == 'ShaderNodeMix':
            if n.factor_mode != 'UNIFORM':
                self.err(n, 'only a uniform factor')
            dt = n.data_type
            if dt not in ('FLOAT', 'RGBA', 'VECTOR'):
                self.err(n, 'data type ' + dt)
            ty = 'float' if dt == 'FLOAT' else 'vec3'
            sfx = {'FLOAT': 'Float', 'RGBA': 'Color', 'VECTOR': 'Vector'}[dt]
            ins = {s.identifier: s for s in n.inputs}
            f = self.get(ins['Factor_Float'], 'float')
            if n.clamp_factor and dt != 'VECTOR':
                f = 'clamp(%s, 0.0, 1.0)' % f
            a = self.get(ins['A_' + sfx], ty); b = self.get(ins['B_' + sfx], ty)
            bt = n.blend_type if dt == 'RGBA' else 'MIX'
            if bt == 'MIX': e = 'mix(%s, %s, %s)' % (a, b, f)
            elif bt == 'ADD': e = '(%s + %s * %s)' % (a, b, f)
            elif bt == 'SUBTRACT': e = '(%s - %s * %s)' % (a, b, f)
            elif bt == 'MULTIPLY': e = 'mix(%s, %s * %s, %s)' % (a, a, b, f)
            elif bt == 'SCREEN': e = 'mix(%s, 1.0 - (1.0 - %s) * (1.0 - %s), %s)' % (a, a, b, f)
            elif bt == 'DARKEN': e = 'mix(%s, min(%s, %s), %s)' % (a, a, b, f)
            elif bt == 'LIGHTEN': e = 'mix(%s, max(%s, %s), %s)' % (a, a, b, f)
            elif bt == 'DIFFERENCE': e = 'mix(%s, abs(%s - %s), %s)' % (a, a, b, f)
            elif bt == 'OVERLAY':
                va, vb, ff = self.tmp('vec3', a), self.tmp('vec3', b), self.tmp('float', f)
                e = 'vec3(bl_ovl(%s.x, %s.x, %s), bl_ovl(%s.y, %s.y, %s), bl_ovl(%s.z, %s.z, %s))' % (va, vb, ff, va, vb, ff, va, vb, ff)
            else:
                self.err(n, 'blend type ' + bt)
            if n.clamp_result:
                e = 'clamp(%s, 0.0, 1.0)' % e
            return self.tmp(ty, e), ty
        if t == 'ShaderNodeMath':
            a, b, c = (self.get(n.inputs[i], 'float') for i in range(3))
            op = n.operation
            E = {'ADD': '%s + %s', 'SUBTRACT': '%s - %s', 'MULTIPLY': '%s * %s', 'DIVIDE': '(%s) == 0.0 ? 0.0 : 0.0', 'MINIMUM': 'min(%s, %s)', 'MAXIMUM': 'max(%s, %s)', 'LESS_THAN': 'float(%s < %s)', 'GREATER_THAN': 'float(%s > %s)', 'POWER': 'bl_pow(%s, %s)', 'MODULO': 'bl_mod(%s, %s)'}
            if op == 'DIVIDE': e = '(%s) == 0.0 ? 0.0 : (%s) / (%s)' % (b, a, b)
            elif op in E: e = E[op] % (a, b)
            elif op == 'MULTIPLY_ADD': e = '%s * %s + %s' % (a, b, c)
            elif op == 'SQRT': e = 'sqrt(max(%s, 0.0))' % a
            elif op == 'ABSOLUTE': e = 'abs(%s)' % a
            elif op == 'SINE': e = 'sin(%s)' % a
            elif op == 'COSINE': e = 'cos(%s)' % a
            elif op == 'FRACT': e = '%s - floor(%s)' % (a, a)
            elif op == 'FLOOR': e = 'floor(%s)' % a
            elif op == 'CEIL': e = 'ceil(%s)' % a
            elif op == 'ROUND': e = 'floor(%s + 0.5)' % a
            else: self.err(n, 'operation ' + op)
            if n.use_clamp:
                e = 'clamp(%s, 0.0, 1.0)' % e
            return self.tmp('float', e), 'float'
        if t == 'ShaderNodeMapRange':
            if n.data_type != 'FLOAT' or n.interpolation_type not in ('LINEAR', 'SMOOTHSTEP', 'SMOOTHERSTEP'):
                self.err(n, 'only float linear / smoothstep')
            v, a0, a1, b0, b1 = (g(k, 'float') for k in ('Value', 'From Min', 'From Max', 'To Min', 'To Max'))
            fct = self.tmp('float', '(%s) == (%s) ? 0.0 : ((%s) - (%s)) / ((%s) - (%s))' % (a0, a1, v, a0, a1, a0))
            if n.interpolation_type == 'SMOOTHSTEP':
                fct = self.tmp('float', 'clamp(%s, 0.0, 1.0)' % fct); fct = self.tmp('float', '%s * %s * (3.0 - 2.0 * %s)' % (fct, fct, fct))
            elif n.interpolation_type == 'SMOOTHERSTEP':
                fct = self.tmp('float', 'clamp(%s, 0.0, 1.0)' % fct); fct = self.tmp('float', '%s * %s * %s * (%s * (%s * 6.0 - 15.0) + 10.0)' % ((fct,) * 5))
            r = '(%s) + %s * ((%s) - (%s))' % (b0, fct, b1, b0)
            if n.clamp:
                r = 'clamp(%s, min(%s, %s), max(%s, %s))' % (r, b0, b1, b0, b1)
            return self.tmp('float', r), 'float'
        if t == 'ShaderNodeInvert':
            f = g('Fac', 'float'); c = g('Color', 'vec3')
            return self.tmp('vec3', 'mix(%s, 1.0 - %s, %s)' % (c, c, f)), 'vec3'
        if t == 'ShaderNodeClamp':
            return self.tmp('float', 'clamp(%s, %s, %s)' % (g('Value', 'float'), g('Min', 'float'), g('Max', 'float'))), 'float'
        if t == 'ShaderNodeSeparateXYZ':
            v = self.tmp('vec3', g('Vector', 'vec3'))
            for i, c in enumerate('XYZ'):
                self.memo[(n.name, c)] = (v + '.' + c.lower(), 'float')
            return self.memo[(n.name, fs.identifier)]
        if t == 'ShaderNodeCombineXYZ':
            return self.tmp('vec3', 'vec3(%s, %s, %s)' % (g('X', 'float'), g('Y', 'float'), g('Z', 'float'))), 'vec3'
        if t == 'ShaderNodeValue':
            return num(fs.default_value), 'float'
        if t == 'ShaderNodeRGB':
            return vec(fs.default_value), 'vec3'
        self.err(n)


def convert(mat):
    nt = mat.node_tree
    outs = [n for n in nt.nodes if n.bl_idname == 'ShaderNodeOutputMaterial' and n.is_active_output] or [n for n in nt.nodes if n.bl_idname == 'ShaderNodeOutputMaterial']
    if not outs or not outs[0].inputs['Surface'].is_linked:
        raise Unsupported("material '%s': no Material Output with a surface" % mat.name)
    pb = outs[0].inputs['Surface'].links[0].from_node
    if pb.bl_idname != 'ShaderNodeBsdfPrincipled':
        raise Unsupported("material '%s': unsupported node '%s' (%s): the surface must be a Principled BSDF" % (mat.name, pb.name, pb.bl_idname))
    g = Gen(mat)
    alb = g.get(pb.inputs['Base Color'], 'vec3')
    rough = g.get(pb.inputs['Roughness'], 'float')
    nin = pb.inputs['Normal']
    h = '0.5'
    if nin.is_linked:
        bn = nin.links[0].from_node
        if bn.bl_idname != 'ShaderNodeBump':
            raise Unsupported("material '%s': unsupported node '%s' (%s): the Normal must come from a Bump node" % (mat.name, bn.name, bn.bl_idname))
        h = g.get(bn.inputs['Height'], 'float')
    es = pb.inputs['Emission Strength']; ec = pb.inputs['Emission Color']
    emissive = es.is_linked or es.default_value > 0
    emit = 'vec3(0.0)'
    if emissive:
        emit = '%s * %s' % (g.get(ec, 'vec3'), g.get(es, 'float'))
    body = '\n'.join(g.lines)
    code = 'MatSample mat_%s(vec3 p) {\n%s\n  MatSample m;\n  m.albedo = %s;\n  m.height = %s;\n  m.rough = %s;\n  m.emit = %s;\n  return m;\n}\n' % (mat.name, body, alb, h, rough, emit)
    return code, emissive


def main():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else sys.argv[1:]
    blend, out = a[0], a[1]
    bpy.ops.wm.open_mainfile(filepath=blend)
    here = os.path.dirname(os.path.abspath(__file__))
    lib = open(os.path.join(here, 'glsl_lib.glsl')).read()
    mats = sorted([m for m in bpy.data.materials if m.use_nodes and m.node_tree and m.get('tile_m') is not None], key=lambda m: m.name)
    funcs, meta = [], []
    try:
        for i, m in enumerate(mats):
            code, emissive = convert(m)
            funcs.append(code)
            meta.append({'name': m.name, 'id': i, 'tile_m': float(m['tile_m']), 'emissive': emissive, 'desc': str(m.get('desc', ''))})
    except Unsupported as e:
        print('mat2glsl error: ' + str(e), file=sys.stderr)
        sys.exit(2)
    esc = lambda s: s.replace('\\', '\\\\').replace('`', '\\`').replace('${', '\\${')
    js = ['// generated by tools/blender/mat2glsl, do not edit (source: assets/materials/terrain-materials.blend; rebuild: node tools/mat2glsl.mjs)\n',
          '/** Blender\'s noise, ported (hash, Perlin, fBm and the other fractal types, Voronoi, Wave). */\nexport const MATERIAL_LIB = `\n' + esc(lib) + '`;\n\n',
          '/** The materials, in this order (a texture array layer is the id): name, tile size in meters, whether it glows. */\nexport const MATERIALS = ' + json.dumps(meta, indent=1) + ';\n\n',
          '/** One GLSL function a material: MatSample mat_<name>(vec3 p), p in meters. albedo linear, height 0..1, roughness 0..1, emit linear HDR. */\nexport const MATERIAL_FUNCS = `\nstruct MatSample { vec3 albedo; float height; float rough; vec3 emit; };\n' + esc('\n'.join(funcs)) + '`;\n']
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    open(out, 'w').write(''.join(js))
    print('mat2glsl: wrote %s (%d materials)' % (out, len(mats)))


main()
