// A small glTF 2.0 binary (.glb) writer for the tools (the test content of tools/glb-export.mjs, the fixtures of tests/glb-*.test.mjs, tools/glb-pack.mjs):
// meshes, materials, nodes (TRS or matrix, children), EXT_mesh_gpu_instancing, KHR_lights_punctual, extras, and optionally KHR_mesh_quantization (a
// mesh's positions as normalized SHORTs, the node's transform scaling them back) and EXT_meshopt_compression (through the vendored encoder,
// tools/vendor/meshopt/). Everything is in the FILE's axes: GAME below turns the game's points, faces and transforms into a +Y-up file, as
// Blender's exporter writes one. Not loaded by the game.

/** The game's axes to a file's: 'y' (glTF's +Y up, Blender's default: file = (gx, gz, gy)), 'z' (Blender's own: file = (gx, -gy, gz)), 'game'. Both mirrors swap a face's winding. */
export const GAME = {
  point: (up, p) => (up === 'y' ? [p[0], p[2], p[1]] : up === 'z' ? [p[0], -p[1], p[2]] : [p[0], p[1], p[2]]),
  mirrors: (up) => up === 'y' || up === 'z',
  /** A game-axes rotation (rows, 9) as the file's quaternion (x, y, z, w): A R A^T, where A (its own inverse) is the axes' matrix. */
  quat(up, R) {
    const A = up === 'y' ? [[1, 0, 0], [0, 0, 1], [0, 1, 0]] : up === 'z' ? [[1, 0, 0], [0, -1, 0], [0, 0, 1]] : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const M = [0, 1, 2].map((i) => [0, 1, 2].map((j) => { let s = 0; for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) s += A[i][a] * R[a * 3 + b] * A[j][b]; return s; }));
    return quatOf(M);
  },
};
/** A rotation matrix (rows, proper) as a quaternion [x, y, z, w]. */
export function quatOf(m) {
  const t = m[0][0] + m[1][1] + m[2][2];
  let x, y, z, w;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; w = s / 4; x = (m[2][1] - m[1][2]) / s; y = (m[0][2] - m[2][0]) / s; z = (m[1][0] - m[0][1]) / s; }
  else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) { const s = Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]) * 2; w = (m[2][1] - m[1][2]) / s; x = s / 4; y = (m[0][1] + m[1][0]) / s; z = (m[0][2] + m[2][0]) / s; }
  else if (m[1][1] > m[2][2]) { const s = Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]) * 2; w = (m[0][2] - m[2][0]) / s; x = (m[0][1] + m[1][0]) / s; y = s / 4; z = (m[1][2] + m[2][1]) / s; }
  else { const s = Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]) * 2; w = (m[1][0] - m[0][1]) / s; x = (m[0][2] + m[2][0]) / s; y = (m[1][2] + m[2][1]) / s; z = s / 4; }
  const l = Math.hypot(x, y, z, w);
  return [x / l, y / l, z / l, w / l];
}
/** A rotation about the game's +Z by yaw (rad), rows. */
export const yawR = (a) => [Math.cos(a), -Math.sin(a), 0, Math.sin(a), Math.cos(a), 0, 0, 0, 1];

const pad4 = (n) => (n + 3) & ~3;

export class GlbWriter {
  /** opts: { meshopt (the encoder, its `ready` awaited, or null), quantize (positions as SHORT where a mesh is used by one node with no children) }. */
  constructor(opts = {}) {
    this.opts = opts;
    this.json = { asset: { version: '2.0', generator: 'space-wanderer tools/glb-write.mjs' }, scenes: [], scene: 0, nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [] };
    this.parts = []; this.len = 0; this.used = new Set(); this.lights = [];
    this.meshInfo = [];
    this.fallback = 0; // (bytes the meshopt fallback buffer stands for)
  }
  ext(name) { this.used.add(name); }
  /** Raw bytes into the binary chunk (aligned); returns its byte offset. */
  bytes(u8) {
    const off = this.len;
    this.parts.push(u8); this.len += u8.byteLength;
    const p = pad4(this.len) - this.len;
    if (p) { this.parts.push(new Uint8Array(p)); this.len += p; }
    return off;
  }
  /** A buffer view for bytes: meshopt-compressed where asked and possible (mode 'ATTRIBUTES', 'TRIANGLES', 'INDICES'), else plain. */
  view(u8, stride, mode = null, count = 0, target = undefined) {
    const E = this.opts.meshopt;
    if (E && mode) {
      const enc = E.encodeGltfBuffer(u8, count, stride, mode);
      const off = this.bytes(enc);
      this.ext('EXT_meshopt_compression');
      const bv = { buffer: 1, byteOffset: this.fallback, byteLength: u8.byteLength, extensions: { EXT_meshopt_compression: { buffer: 0, byteOffset: off, byteLength: enc.byteLength, byteStride: stride, count, mode } } };
      if (mode === 'ATTRIBUTES') bv.byteStride = stride;
      if (target) bv.target = target;
      this.fallback += pad4(u8.byteLength);
      return this.json.bufferViews.push(bv) - 1;
    }
    const off = this.bytes(u8), bv = { buffer: 0, byteOffset: off, byteLength: u8.byteLength };
    if (mode === 'ATTRIBUTES' && target === 34962 && stride && stride % 4 === 0) bv.byteStride = stride; // (a vertex attribute's stride: the quantized positions are 6 bytes padded to 8)
    if (target) bv.target = target;
    return this.json.bufferViews.push(bv) - 1;
  }
  accessor(a) { return this.json.accessors.push(a) - 1; }
  /** A material: { name, base [r, g, b, a] linear, emissive [r, g, b] linear, strength, metallic, roughness, doubleSided, alpha ('OPAQUE' | 'BLEND'), extras }. */
  material(m) {
    const o = { name: m.name, pbrMetallicRoughness: { baseColorFactor: m.base || [1, 1, 1, 1], metallicFactor: m.metallic ?? 0, roughnessFactor: m.roughness ?? 0.6 } };
    if (m.emissive) { o.emissiveFactor = m.emissive; if (m.strength && m.strength !== 1) { o.extensions = { KHR_materials_emissive_strength: { emissiveStrength: m.strength } }; this.ext('KHR_materials_emissive_strength'); } }
    if (m.doubleSided) o.doubleSided = true;
    if (m.alpha) o.alphaMode = m.alpha;
    if (m.extras) o.extras = m.extras;
    return this.json.materials.push(o) - 1;
  }
  /** A mesh: prims [{ pos (Float32Array xyz), idx (Uint32Array), mat, col? (Float32Array rgb linear) }]. quantize: store positions as SHORTs (the node must call dequant). */
  mesh(name, prims, quantize = false) {
    const out = { name, primitives: [] }, info = { quant: null };
    for (const pr of prims) {
      const nv = pr.pos.length / 3, attrs = {};
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let v = 0; v < nv; v++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pr.pos[v * 3 + k]); hi[k] = Math.max(hi[k], pr.pos[v * 3 + k]); }
      if (quantize) {
        // one offset and scale for the whole mesh (its first primitive's box, grown by the rest's: here, a single box over all of them)
        if (!info.quant) {
          const L = [Infinity, Infinity, Infinity], H = [-Infinity, -Infinity, -Infinity];
          for (const q of prims) for (let v = 0; v < q.pos.length; v += 3) for (let k = 0; k < 3; k++) { L[k] = Math.min(L[k], q.pos[v + k]); H[k] = Math.max(H[k], q.pos[v + k]); }
          const c = L.map((l, k) => (l + H[k]) / 2), s = Math.max(1e-6, ...H.map((h, k) => (h - L[k]) / 2));
          info.quant = { c, s };
        }
        const { c, s } = info.quant, q = new Int16Array(nv * 4);
        for (let v = 0; v < nv; v++) for (let k = 0; k < 3; k++) q[v * 4 + k] = Math.round(((pr.pos[v * 3 + k] - c[k]) / s) * 32767);
        const bv = this.view(new Uint8Array(q.buffer), 8, 'ATTRIBUTES', nv, 34962);
        const qmin = [0, 1, 2].map((k) => Math.round(((lo[k] - c[k]) / s) * 32767)), qmax = [0, 1, 2].map((k) => Math.round(((hi[k] - c[k]) / s) * 32767));
        attrs.POSITION = this.accessor({ bufferView: bv, componentType: 5122, normalized: true, count: nv, type: 'VEC3', min: qmin.map((x) => Math.max(x / 32767, -1)), max: qmax.map((x) => x / 32767) });
        this.ext('KHR_mesh_quantization');
      } else {
        const bv = this.view(new Uint8Array(Float32Array.from(pr.pos).buffer), 12, 'ATTRIBUTES', nv, 34962);
        attrs.POSITION = this.accessor({ bufferView: bv, componentType: 5126, count: nv, type: 'VEC3', min: lo, max: hi });
      }
      if (pr.col) {
        const c8 = new Uint8Array(nv * 4);
        for (let v = 0; v < nv; v++) { for (let k = 0; k < 3; k++) c8[v * 4 + k] = Math.round(Math.max(0, Math.min(1, pr.col[v * 3 + k])) * 255); c8[v * 4 + 3] = 255; }
        attrs.COLOR_0 = this.accessor({ bufferView: this.view(c8, 4, 'ATTRIBUTES', nv, 34962), componentType: 5121, normalized: true, count: nv, type: 'VEC4' });
      }
      const big = nv > 65535, idx = big ? Uint32Array.from(pr.idx) : Uint16Array.from(pr.idx);
      const ib = this.view(new Uint8Array(idx.buffer, 0, idx.byteLength), big ? 4 : 2, this.opts.meshopt ? 'TRIANGLES' : null, idx.length, 34963);
      const p = { attributes: attrs, indices: this.accessor({ bufferView: ib, componentType: big ? 5125 : 5123, count: idx.length, type: 'SCALAR' }) };
      if (pr.mat != null && pr.mat >= 0) p.material = pr.mat;
      out.primitives.push(p);
    }
    this.meshInfo.push(info);
    return this.json.meshes.push(out) - 1;
  }
  /**
   * A node: { name, mesh, translation, rotation (quaternion), scale, matrix, children, extras, light ({ type, color, intensity, range }), instances ({ t: [[x, y, z]...], r: [[x, y, z, w]...], s: [[x, y, z]...] }) }.
   * A quantized mesh's offset and scale are folded into the node's TRS (only for nodes with no children and no instances).
   */
  node(n) {
    const o = { name: n.name };
    if (n.matrix) o.matrix = n.matrix;
    else {
      let t = n.translation, r = n.rotation, s = n.scale;
      const q = n.mesh != null && this.meshInfo[n.mesh] && this.meshInfo[n.mesh].quant;
      if (q) {
        if ((n.children && n.children.length) || n.instances) throw new Error(`node ${n.name}: a quantized mesh needs a node with no children or instances`);
        // world = T R S (c + s_q x): fold the offset in as T + R S c and the scale as S s_q
        const S = s || [1, 1, 1], R = r || [0, 0, 0, 1], c = q.c.map((v, k) => v * S[k]), rc = rotQ(R, c), T = t || [0, 0, 0];
        t = [T[0] + rc[0], T[1] + rc[1], T[2] + rc[2]]; s = S.map((v) => v * q.s);
      }
      if (t) o.translation = t; if (r) o.rotation = r; if (s) o.scale = s;
    }
    if (n.mesh != null) o.mesh = n.mesh;
    if (n.children && n.children.length) o.children = n.children;
    if (n.extras) o.extras = n.extras;
    if (n.light) { o.extensions = { KHR_lights_punctual: { light: this.lights.push(n.light) - 1 } }; this.ext('KHR_lights_punctual'); }
    if (n.instances) {
      const I = n.instances, cnt = (I.t || I.r || I.s).length, attrs = {};
      const put = (rows, comps) => { const f = new Float32Array(cnt * comps); rows.forEach((v, i) => f.set(v, i * comps)); return this.accessor({ bufferView: this.view(new Uint8Array(f.buffer), comps * 4, 'ATTRIBUTES', cnt), componentType: 5126, count: cnt, type: comps === 3 ? 'VEC3' : 'VEC4' }); };
      if (I.t) attrs.TRANSLATION = put(I.t, 3);
      if (I.r) attrs.ROTATION = put(I.r, 4);
      if (I.s) attrs.SCALE = put(I.s, 3);
      o.extensions = { ...(o.extensions || {}), EXT_mesh_gpu_instancing: { attributes: attrs } };
      this.ext('EXT_mesh_gpu_instancing');
    }
    return this.json.nodes.push(o) - 1;
  }
  scene(nodes, extras) { const s = { nodes }; if (extras) s.extras = extras; this.json.scenes.push(s); }
  /** The file. */
  toGlb() {
    const J = this.json;
    if (!J.scenes.length) this.scene(J.nodes.map((_, i) => i).filter((i) => !J.nodes.some((n) => (n.children || []).includes(i))));
    if (!J.materials.length) delete J.materials;
    if (this.lights.length) J.extensions = { ...(J.extensions || {}), KHR_lights_punctual: { lights: this.lights } };
    J.buffers = [{ byteLength: this.len }];
    if (this.used.has('EXT_meshopt_compression')) J.buffers.push({ byteLength: this.fallback, extensions: { EXT_meshopt_compression: { fallback: true } } });
    J.extensionsUsed = [...this.used];
    const req = [...this.used].filter((e) => e === 'EXT_meshopt_compression' || e === 'KHR_mesh_quantization');
    if (req.length) J.extensionsRequired = req;
    const jb = new TextEncoder().encode(JSON.stringify(J)), jl = pad4(jb.byteLength), bl = pad4(this.len);
    const out = new Uint8Array(12 + 8 + jl + 8 + bl), dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.byteLength, true);
    dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true); out.set(jb, 20); out.fill(0x20, 20 + jb.byteLength, 20 + jl);
    let at = 20 + jl;
    dv.setUint32(at, bl, true); dv.setUint32(at + 4, 0x004e4942, true); at += 8;
    for (const p of this.parts) { out.set(p, at); at += p.byteLength; }
    return out;
  }
}
/** A vector turned by a quaternion [x, y, z, w]. */
function rotQ(q, v) {
  const [x, y, z, w] = q, ix = w * v[0] + y * v[2] - z * v[1], iy = w * v[1] + z * v[0] - x * v[2], iz = w * v[2] + x * v[1] - y * v[0], iw = -x * v[0] - y * v[1] - z * v[2];
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}

/** The vendored meshopt encoder, ready (tools/vendor/meshopt/meshopt_encoder.mjs). */
export async function meshoptEncoder() {
  const { MeshoptEncoder } = await import('./vendor/meshopt/meshopt_encoder.mjs');
  await MeshoptEncoder.ready;
  return MeshoptEncoder;
}

/**
 * Game-frame faces (polygons as point lists, outward by the game's Newell rule) as one primitive's file-axes points and triangles: fanned, the winding
 * reversed where the axes mirror. faces: [{ pts: [[x, y, z]...] }]; returns { pos, idx }.
 */
export function primOfFaces(up, faces) {
  const pos = [], idx = [], rev = GAME.mirrors(up);
  for (const f of faces) {
    const b = pos.length / 3;
    for (const p of f.pts) pos.push(...GAME.point(up, p));
    for (let i = 1; i + 1 < f.pts.length; i++) if (rev) idx.push(b, b + i + 1, b + i); else idx.push(b, b + i, b + i + 1);
  }
  return { pos: Float32Array.from(pos), idx: Uint32Array.from(idx) };
}

// ───── a primitive built in the game's axes: quads and grids, turned into the file's at the end ─────
export class Prim {
  constructor() { this.p = []; this.i = []; }
  v(x, y, z) { this.p.push(x, y, z); return this.p.length / 3 - 1; }
  /** A planar polygon, outward by the game's Newell rule (counterclockwise seen from outside in the game's frame). */
  poly(pts) { const b = this.p.length / 3; for (const q of pts) this.p.push(q[0], q[1], q[2]); for (let k = 1; k + 1 < pts.length; k++) this.i.push(b, b + k, b + k + 1); }
  /** A grid of nu x nv quads from o along u and v (its outward side: u x v by the game's cross product). */
  grid(o, u, v, nu, nv) {
    const b = this.p.length / 3;
    for (let j = 0; j <= nv; j++) for (let k = 0; k <= nu; k++) this.p.push(o[0] + (u[0] * k) / nu + (v[0] * j) / nv, o[1] + (u[1] * k) / nu + (v[1] * j) / nv, o[2] + (u[2] * k) / nu + (v[2] * j) / nv);
    for (let j = 0; j < nv; j++) for (let k = 0; k < nu; k++) { const a = b + j * (nu + 1) + k; this.i.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1); }
  }
  /** A box (c center, h half sizes), each face split n x n, outward. */
  box(c, h, n = 1) {
    const [x0, y0, z0] = [c[0] - h[0], c[1] - h[1], c[2] - h[2]], X = 2 * h[0], Y = 2 * h[1], Z = 2 * h[2];
    this.grid([x0 + X, y0, z0], [0, Y, 0], [0, 0, Z], n, n); this.grid([x0, y0, z0], [0, 0, Z], [0, Y, 0], n, n);
    this.grid([x0, y0 + Y, z0], [0, 0, Z], [X, 0, 0], n, n); this.grid([x0, y0, z0], [X, 0, 0], [0, 0, Z], n, n);
    this.grid([x0, y0, z0 + Z], [X, 0, 0], [0, Y, 0], n, n); this.grid([x0, y0, z0], [0, Y, 0], [X, 0, 0], n, n);
  }
  /** A cylinder about +Z (c: its foot's center), seg sides, rings bands, capped. */
  cyl(c, r, h, seg, rings = 1, caps = true) {
    const b = this.p.length / 3;
    for (let j = 0; j <= rings; j++) for (let k = 0; k < seg; k++) { const a = (k / seg) * Math.PI * 2; this.p.push(c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), c[2] + (h * j) / rings); }
    for (let j = 0; j < rings; j++) for (let k = 0; k < seg; k++) { const a = b + j * seg + k, n = b + j * seg + ((k + 1) % seg); this.i.push(a, n, n + seg, a, n + seg, a + seg); }
    if (caps) { const top = [], bot = []; for (let k = 0; k < seg; k++) { const a = (k / seg) * Math.PI * 2; top.push([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), c[2] + h]); bot.unshift([c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), c[2]]); } this.poly(top); this.poly(bot); }
  }
  /** A UV sphere. */
  sphere(c, r, seg, rings) {
    const b = this.p.length / 3;
    for (let j = 0; j <= rings; j++) { const e = -Math.PI / 2 + (Math.PI * j) / rings; for (let k = 0; k <= seg; k++) { const a = (k / seg) * Math.PI * 2; this.p.push(c[0] + r * Math.cos(e) * Math.cos(a), c[1] + r * Math.cos(e) * Math.sin(a), c[2] + r * Math.sin(e)); } }
    for (let j = 0; j < rings; j++) for (let k = 0; k < seg; k++) { const a = b + j * (seg + 1) + k; this.i.push(a, a + 1, a + seg + 2, a, a + seg + 2, a + seg + 1); }
  }
  get tris() { return this.i.length / 3; }
  /** The file's points and triangles (winding reversed where the axes mirror). */
  toFile(up = 'y') {
    const n = this.p.length / 3, pos = new Float32Array(n * 3), idx = new Uint32Array(this.i.length), rev = GAME.mirrors(up);
    for (let v = 0; v < n; v++) pos.set(GAME.point(up, [this.p[v * 3], this.p[v * 3 + 1], this.p[v * 3 + 2]]), v * 3);
    for (let t = 0; t < this.i.length; t += 3) { idx[t] = this.i[t]; idx[t + 1] = rev ? this.i[t + 2] : this.i[t + 1]; idx[t + 2] = rev ? this.i[t + 1] : this.i[t + 2]; }
    return { pos, idx };
  }
}
