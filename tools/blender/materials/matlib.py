"""Helpers to build the terrain materials from procedural nodes only (run in bpy: see build_materials.py).

A material here is: Texture Coordinate (Object) -> Mapping -> procedural nodes -> Principled BSDF (Base Color, Roughness, Emission) with a Bump node
(its Height input is the material's height; the normal is derived from it) -> Material Output. The object coordinate is the point's place in METERS; the
custom property `tile_m` is the size in meters of the square the game bakes (a seamless tile, see src/flight/gpu-terrain-materials.js).
"""
import bpy


def lin(h):
    """'#rrggbb' (sRGB) -> linear (r, g, b, 1)."""
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    f = lambda v: v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
    return (f(c[0]), f(c[1]), f(c[2]), 1.0)


class Mat:
    def __init__(self, name, tile_m, desc=''):
        self.m = bpy.data.materials.new(name)
        self.m.use_nodes = True
        self.nt = self.m.node_tree
        for n in list(self.nt.nodes):
            self.nt.nodes.remove(n)
        self.m['tile_m'] = float(tile_m)
        self.m['desc'] = desc
        self.x = 0
        tc = self.nt.nodes.new('ShaderNodeTexCoord')
        tc.location = (-1400, 0)
        self.tc = tc

    def _set(self, sock, v):
        if v is None:
            return
        if isinstance(v, str):
            v = lin(v)
        if hasattr(v, 'node'):  # an output socket
            self.nt.links.new(v, sock)
        elif isinstance(v, (tuple, list)):
            n = len(sock.default_value)
            sock.default_value = tuple(list(v) + [1.0] * (n - len(v)))[:n]
        else:
            sock.default_value = v

    def node(self, kind, props=None, **inputs):
        """inputs: by socket name (spaces as _): Scale=3, Vector=socket. Math/Mix inputs by position: a=, b=, c=, f=."""
        n = self.nt.nodes.new(kind)
        n.location = (-1200 + 200 * (len(self.nt.nodes) % 8), 300 * ((len(self.nt.nodes) // 8) - 1))
        for k, v in (props or {}).items():
            setattr(n, k, v)
        for k, v in inputs.items():
            self._set(n.inputs[k.replace('_', ' ')], v)
        return n

    def pos(self, scale=1.0, loc=(0, 0, 0), rot=(0, 0, 0)):
        mp = self.node('ShaderNodeMapping', {'vector_type': 'POINT'}, Vector=self.tc.outputs['Object'])
        self._set(mp.inputs['Location'], loc); self._set(mp.inputs['Rotation'], rot)
        self._set(mp.inputs['Scale'], (scale, scale, scale) if not isinstance(scale, (tuple, list)) else scale)
        return mp.outputs['Vector']

    def noise(self, vec, scale=5.0, detail=2.0, rough=0.5, lac=2.0, kind='FBM', offset=0.0, gain=1.0, normalize=True):
        n = self.node('ShaderNodeTexNoise', {'noise_dimensions': '3D', 'noise_type': kind, 'normalize': normalize}, Vector=vec, Scale=scale, Detail=detail, Roughness=rough, Lacunarity=lac)
        if kind in ('RIDGED_MULTIFRACTAL', 'HYBRID_MULTIFRACTAL', 'HETERO_TERRAIN'):
            n.inputs['Offset'].default_value = offset
        if kind in ('RIDGED_MULTIFRACTAL', 'HYBRID_MULTIFRACTAL'):
            n.inputs['Gain'].default_value = gain
        return n.outputs['Factor']

    def voronoi(self, vec, scale=5.0, feature='F1', rand=1.0, out='Distance'):
        n = self.node('ShaderNodeTexVoronoi', {'voronoi_dimensions': '3D', 'feature': feature, 'distance': 'EUCLIDEAN'}, Vector=vec, Scale=scale, Randomness=rand)
        return n.outputs[out]

    def wave(self, vec, scale=5.0, kind='BANDS', direction='X', profile='SINE', distortion=0.0, detail=2.0, dscale=1.0, drough=0.5, phase=0.0):
        props = {'wave_type': kind, 'wave_profile': {'SINE': 'SIN', 'SAW': 'SAW', 'TRIANGLE': 'TRI'}.get(profile, profile)}
        props['bands_direction' if kind == 'BANDS' else 'rings_direction'] = direction
        n = self.node('ShaderNodeTexWave', props, Vector=vec, Scale=scale, Distortion=distortion, Detail=detail, Detail_Scale=dscale, Detail_Roughness=drough, Phase_Offset=phase)
        return n.outputs['Fac']

    def ramp(self, fac, stops, interp='LINEAR'):
        """stops: [(pos, '#rrggbb' or (r,g,b,a) linear or a float for gray)]"""
        n = self.node('ShaderNodeValToRGB', Fac=fac)
        n.color_ramp.interpolation = interp
        el = n.color_ramp.elements
        while len(el) > len(stops):
            el.remove(el[-1])
        while len(el) < len(stops):
            el.new(0.5)
        for e, (p, c) in zip(el, stops):
            e.position = p
            e.color = lin(c) if isinstance(c, str) else ((c, c, c, 1.0) if isinstance(c, (int, float)) else tuple(c))
        return n.outputs['Color']

    def gray(self, fac, a=0.0, b=1.0, interp='LINEAR'):
        return self.ramp(fac, [(0.0, a), (1.0, b)], interp)

    def math(self, op, a=None, b=None, c=None, clamp=False):
        n = self.node('ShaderNodeMath', {'operation': op, 'use_clamp': clamp})
        for i, v in enumerate((a, b, c)):
            if v is not None:
                self._set(n.inputs[i], v)
        return n.outputs['Value']

    def maprange(self, v, a0, a1, b0, b1, clamp=True, interp='LINEAR'):
        n = self.node('ShaderNodeMapRange', {'data_type': 'FLOAT', 'interpolation_type': interp, 'clamp': clamp}, Value=v)
        self._set(n.inputs['From Min'], a0); self._set(n.inputs['From Max'], a1); self._set(n.inputs['To Min'], b0); self._set(n.inputs['To Max'], b1)
        return n.outputs['Result']

    def mix(self, f, a, b, blend='MIX', kind='RGBA', clamp=False):
        n = self.node('ShaderNodeMix', {'data_type': kind, 'blend_type': blend, 'clamp_factor': True, 'clamp_result': clamp})
        sfx = {'RGBA': 'Color', 'FLOAT': 'Float', 'VECTOR': 'Vector'}[kind]
        by = lambda col, ident: next(x for x in col if x.identifier == ident)
        self._set(by(n.inputs, 'Factor_Float'), f)
        self._set(by(n.inputs, 'A_' + sfx), a); self._set(by(n.inputs, 'B_' + sfx), b)
        return by(n.outputs, 'Result_' + sfx)

    def finish(self, albedo, height, rough, emit=None, bump=0.6):
        pb = self.node('ShaderNodeBsdfPrincipled')
        self._set(pb.inputs['Base Color'], albedo)
        self._set(pb.inputs['Roughness'], rough)
        if emit is not None:
            self._set(pb.inputs['Emission Color'], emit[0]); self._set(pb.inputs['Emission Strength'], emit[1])
        bm = self.node('ShaderNodeBump', {}, Strength=bump, Distance=0.05, Height=height)
        self.nt.links.new(bm.outputs['Normal'], pb.inputs['Normal'])
        out = self.node('ShaderNodeOutputMaterial')
        self.nt.links.new(pb.outputs['BSDF'], out.inputs['Surface'])
        return self.m
