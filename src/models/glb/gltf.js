// A glTF 2.0 binary (.glb) read into plain arrays: our own reader, no library. Pure (no DOM, no WebGL), so it runs in Node, on the main thread or in
// the loader's worker (worker.js). What it reads:
//   - the container: the 12-byte header, the JSON chunk and the BIN chunk; data: URIs for any other buffer (an external file is refused);
//   - accessors of every component type (BYTE .. FLOAT), normalized or not, strided or packed, sparse; KHR_mesh_quantization is just that
//     (positions as SHORT or BYTE, scaled back by the node's transform);
//   - EXT_meshopt_compression / KHR_meshopt_compression buffer views, through the vendored meshoptimizer decoder (src/vendor/meshopt/), handed in;
//   - meshes (triangles, strips and fans; points and lines are skipped and counted), the node hierarchy (matrix or TRS), EXT_mesh_gpu_instancing,
//     materials (baseColorFactor, emissiveFactor x KHR_materials_emissive_strength, metallic, roughness, doubleSided, alphaMode, unlit),
//     KHR_lights_punctual, cameras, and every object's `extras` (Blender's custom properties).
// KHR_draco_mesh_compression is refused with a message that says what to do instead (docs/engine/glb-loader.md: why no Draco decoder).
// Everything stays in the FILE's own axes here; bake.js turns it into the game's (axes.js).

import { parseKtx2 } from '../../render/gpu/ktx2.js'; // (a texture's KTX2 header: texturesOf)

export const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a, CHUNK_BIN = 0x004e4942;

/** The extensions this reader understands (a file whose extensionsRequired names another is refused). */
export const SUPPORTED_EXT = new Set(['EXT_mesh_gpu_instancing', 'KHR_mesh_quantization', 'EXT_meshopt_compression', 'KHR_meshopt_compression', 'KHR_materials_emissive_strength', 'KHR_lights_punctual', 'KHR_materials_unlit', 'KHR_texture_transform', 'KHR_materials_specular', 'KHR_materials_ior', 'KHR_texture_basisu']);

/** An error in a .glb, with what to do about it where there is something. */
export class GlbError extends Error { constructor(msg) { super(msg); this.name = 'GlbError'; } }

/** The JSON and the binary chunk of a .glb (ArrayBuffer or Uint8Array): { json, bin (Uint8Array or null) }. */
export function readGlb(src) {
  const u8 = src instanceof Uint8Array ? src : new Uint8Array(src);
  if (u8.byteLength < 20) throw new GlbError('not a .glb: too short');
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (dv.getUint32(0, true) !== GLB_MAGIC) throw new GlbError('not a .glb: no glTF magic (a .gltf text file must be packed as .glb)');
  const ver = dv.getUint32(4, true);
  if (ver !== 2) throw new GlbError(`a glTF ${ver} file: only glTF 2.0 is read`);
  const len = Math.min(dv.getUint32(8, true), u8.byteLength);
  let at = 12, json = null, bin = null;
  while (at + 8 <= len) {
    const n = dv.getUint32(at, true), type = dv.getUint32(at + 4, true), body = u8.subarray(at + 8, at + 8 + n);
    if (type === CHUNK_JSON && !json) json = JSON.parse(new TextDecoder().decode(body));
    else if (type === CHUNK_BIN && !bin) bin = body;
    at += 8 + n + ((4 - (n % 4)) % 4);
  }
  if (!json) throw new GlbError('a .glb with no JSON chunk');
  return { json, bin };
}

const COMPS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const CTYPE = {
  5120: { size: 1, get: (dv, o) => dv.getInt8(o), norm: (v) => Math.max(v / 127, -1) },
  5121: { size: 1, get: (dv, o) => dv.getUint8(o), norm: (v) => v / 255 },
  5122: { size: 2, get: (dv, o) => dv.getInt16(o, true), norm: (v) => Math.max(v / 32767, -1) },
  5123: { size: 2, get: (dv, o) => dv.getUint16(o, true), norm: (v) => v / 65535 },
  5125: { size: 4, get: (dv, o) => dv.getUint32(o, true), norm: (v) => v },
  5126: { size: 4, get: (dv, o) => dv.getFloat32(o, true), norm: (v) => v },
};

function dataUri(uri) {
  const m = /^data:[^;,]*(;base64)?,(.*)$/s.exec(uri);
  if (!m) return null;
  if (!m[1]) return new TextEncoder().encode(decodeURIComponent(m[2]));
  if (typeof atob === 'function') { const s = atob(m[2]), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  return new Uint8Array(Buffer.from(m[2], 'base64'));
}

/**
 * A glTF document's data reader: buffers, buffer views (decoded where meshopt-compressed) and accessors, each read once.
 * opts.meshopt: the meshoptimizer decoder (src/vendor/meshopt/meshopt_decoder.mjs MeshoptDecoder, its `ready` awaited), needed only by a file that uses it.
 */
export class GltfData {
  constructor(json, bin, opts = {}) {
    this.json = json; this.bin = bin; this.meshopt = opts.meshopt || null;
    this.buffers = []; this.views = []; this.acc = [];
    this.stats = { decodedBytes: 0, meshoptViews: 0 };
  }
  buffer(i) {
    if (this.buffers[i]) return this.buffers[i];
    const b = (this.json.buffers || [])[i];
    if (!b) throw new GlbError(`buffer ${i} is missing`);
    let u8;
    if (b.uri == null) { if (!this.bin) { if (b.extensions && (b.extensions.EXT_meshopt_compression || b.extensions.KHR_meshopt_compression)) return (this.buffers[i] = null); throw new GlbError(`buffer ${i} has no data (no BIN chunk)`); } u8 = this.bin; }
    else { u8 = dataUri(b.uri); if (!u8) throw new GlbError(`buffer ${i} is an external file (${b.uri}): export as one .glb so everything is inside it`); }
    return (this.buffers[i] = u8);
  }
  /** A buffer view's bytes and stride: { u8, stride }. A meshopt-compressed view is decoded here, once. */
  view(i) {
    if (this.views[i]) return this.views[i];
    const v = this.json.bufferViews[i];
    if (!v) throw new GlbError(`buffer view ${i} is missing`);
    const ext = v.extensions && (v.extensions.EXT_meshopt_compression || v.extensions.KHR_meshopt_compression);
    if (ext) {
      const D = this.meshopt;
      if (!D) throw new GlbError('the file is meshopt-compressed and no decoder was given (src/vendor/meshopt/meshopt_decoder.mjs)');
      const src = this.buffer(ext.buffer).subarray(ext.byteOffset || 0, (ext.byteOffset || 0) + ext.byteLength);
      const out = new Uint8Array(ext.count * ext.byteStride);
      D.decodeGltfBuffer(out, ext.count, ext.byteStride, src, ext.mode, ext.filter || 'NONE');
      this.stats.meshoptViews++; this.stats.decodedBytes += out.byteLength;
      return (this.views[i] = { u8: out, stride: ext.byteStride });
    }
    const buf = this.buffer(v.buffer);
    if (!buf) throw new GlbError(`buffer view ${i} points at a fallback buffer with no data`);
    const o = v.byteOffset || 0;
    return (this.views[i] = { u8: buf.subarray(o, o + v.byteLength), stride: v.byteStride || 0 });
  }
  /**
   * An accessor as numbers: { a (Float32Array, or Uint32Array for unnormalized integer SCALARs: indices), count, n (components) }. Normalized integers
   * are mapped to -1..1 or 0..1 as the spec says; unnormalized integers come out as their values (KHR_mesh_quantization positions).
   */
  accessor(i) {
    if (this.acc[i]) return this.acc[i];
    const A = this.json.accessors[i];
    if (!A) throw new GlbError(`accessor ${i} is missing`);
    const n = COMPS[A.type], T = CTYPE[A.componentType];
    if (!n || !T) throw new GlbError(`accessor ${i}: unknown type ${A.type} / ${A.componentType}`);
    const ints = A.componentType !== 5126 && !A.normalized && n === 1;
    const out = ints ? new Uint32Array(A.count * n) : new Float32Array(A.count * n);
    if (A.bufferView != null) {
      const { u8, stride } = this.view(A.bufferView), es = T.size * n, st = stride || es, base = A.byteOffset || 0;
      // fast paths: packed floats, packed uint16/uint32 indices
      if (A.componentType === 5126 && st === es && ((u8.byteOffset + base) & 3) === 0) out.set(new Float32Array(u8.buffer, u8.byteOffset + base, A.count * n));
      else if (ints && A.componentType === 5123 && st === 2 && ((u8.byteOffset + base) & 1) === 0) out.set(new Uint16Array(u8.buffer, u8.byteOffset + base, A.count));
      else if (ints && A.componentType === 5125 && st === 4 && ((u8.byteOffset + base) & 3) === 0) out.set(new Uint32Array(u8.buffer, u8.byteOffset + base, A.count));
      else {
        const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), nf = A.normalized ? T.norm : null;
        for (let k = 0; k < A.count; k++) for (let c = 0; c < n; c++) { const v = T.get(dv, base + k * st + c * T.size); out[k * n + c] = nf ? nf(v) : v; }
      }
    }
    if (A.sparse) {
      const S = A.sparse, I = S.indices, V = S.values, IT = CTYPE[I.componentType];
      const iv = this.view(I.bufferView), vv = this.view(V.bufferView);
      const di = new DataView(iv.u8.buffer, iv.u8.byteOffset, iv.u8.byteLength), dvv = new DataView(vv.u8.buffer, vv.u8.byteOffset, vv.u8.byteLength), nf = A.normalized ? T.norm : null;
      for (let k = 0; k < S.count; k++) {
        const at = IT.get(di, (I.byteOffset || 0) + k * IT.size);
        for (let c = 0; c < n; c++) { const v = T.get(dvv, (V.byteOffset || 0) + (k * n + c) * T.size); out[at * n + c] = nf ? nf(v) : v; }
      }
    }
    return (this.acc[i] = { a: out, count: A.count, n });
  }
}

// ───── matrices: column-major 4 x 4, as glTF writes them ─────
export const M4 = {
  id: () => new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  mul(a, b) {
    const o = new Float64Array(16);
    for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    return o;
  },
  /** From translation, rotation (a quaternion x, y, z, w) and scale. */
  trs(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]) {
    const [x, y, z, w] = q, xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
    return new Float64Array([
      (1 - 2 * (yy + zz)) * s[0], 2 * (xy + wz) * s[0], 2 * (xz - wy) * s[0], 0,
      2 * (xy - wz) * s[1], (1 - 2 * (xx + zz)) * s[1], 2 * (yz + wx) * s[1], 0,
      2 * (xz + wy) * s[2], 2 * (yz - wx) * s[2], (1 - 2 * (xx + yy)) * s[2], 0,
      t[0], t[1], t[2], 1,
    ]);
  },
  point: (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]],
  dir: (m, p) => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2], m[1] * p[0] + m[5] * p[1] + m[9] * p[2], m[2] * p[0] + m[6] * p[1] + m[10] * p[2]],
  det3: (m) => m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]),
};
const nodeLocal = (n) => (n.matrix ? Float64Array.from(n.matrix) : M4.trs(n.translation, n.rotation, n.scale));

/** A glTF color (linear 0..1) as the game's byte (sRGB, 0..255): the game's colors are written in sRGB; Blender's exporter writes linear factors. */
export const toSrgb8 = (c) => { const v = Math.max(0, Math.min(1, c)); return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)); };
/** The other way: a byte (sRGB) as glTF's linear factor (the tools' writer). */
export const toLinear = (b) => { const v = b / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };

/** The base name of a Blender object (its ".001" duplicate suffix taken off). */
export const baseName = (s) => String(s || '').replace(/\.\d{3,}$/, '');

/**
 * A whole document read: {
 *   meshes: [{ name, prims: [{ pos (Float32Array xyz), idx (Uint32Array, triangles), mat (index or -1), col (Float32Array rgb per vertex, linear) | null }] }],
 *   materials: [{ name, base [r, g, b, a] (linear), emissive [r, g, b] (linear, strength applied), metallic, roughness, doubleSided, alphaMode, unlit }],
 *   nodes: [{ name, mesh (-1: none), world (Float64Array 16, file axes), parent, extras, light, camera, inst (null or [Float64Array 16] of instance worlds) }],
 *   lights, asset, extras (the scene's and the asset's), stats: { tris, skipped, meshoptViews, decodedBytes }
 * }. opts: { meshopt }.
 */
export function parseGltf(json, bin, opts = {}) {
  const req = json.extensionsRequired || [];
  if (req.includes('KHR_draco_mesh_compression') || (json.extensionsUsed || []).includes('KHR_draco_mesh_compression'))
    throw new GlbError('Draco-compressed (KHR_draco_mesh_compression): not read by the game. Export with compression off, then pack it: node tools/glb-pack.mjs <file.glb> (meshopt and quantization, smaller and faster to load; docs/engine/glb-loader.md)');
  for (const e of req) if (!SUPPORTED_EXT.has(e)) throw new GlbError(`the file requires ${e}, which the game does not read`);
  const D = new GltfData(json, bin, opts), stats = { tris: 0, skipped: 0 };
  const materials = (json.materials || []).map((m, i) => {
    const pbr = m.pbrMetallicRoughness || {}, bc = pbr.baseColorFactor || [1, 1, 1, 1], ex = m.extensions || {};
    const es = ex.KHR_materials_emissive_strength ? ex.KHR_materials_emissive_strength.emissiveStrength : 1, ef = m.emissiveFactor || [0, 0, 0];
    return { name: m.name || `material${i}`, base: bc.slice(), emissive: ef.map((v) => v * es), metallic: pbr.metallicFactor ?? 1, roughness: pbr.roughnessFactor ?? 1, doubleSided: !!m.doubleSided, alphaMode: m.alphaMode || 'OPAQUE', unlit: !!ex.KHR_materials_unlit, extras: m.extras || null, textured: !!(pbr.baseColorTexture), baseColorTexture: pbr.baseColorTexture ? pbr.baseColorTexture.index : -1 };
  });
  const meshes = (json.meshes || []).map((m, mi) => ({
    name: m.name || `mesh${mi}`, extras: m.extras || null,
    prims: (m.primitives || []).map((p) => {
      const mode = p.mode ?? 4;
      if (p.extensions && p.extensions.KHR_draco_mesh_compression) throw new GlbError('Draco-compressed primitive: export with compression off, then node tools/glb-pack.mjs');
      if (mode < 4 || p.attributes.POSITION == null) { stats.skipped++; return null; }
      const P = D.accessor(p.attributes.POSITION), nv = P.count;
      let pos = P.a;
      if (P.n !== 3) throw new GlbError(`mesh ${m.name}: POSITION is not VEC3`);
      if (!(pos instanceof Float32Array)) pos = Float32Array.from(pos);
      let idx = p.indices != null ? D.accessor(p.indices).a : null;
      if (!idx) { idx = new Uint32Array(nv); for (let i = 0; i < nv; i++) idx[i] = i; }
      else if (!(idx instanceof Uint32Array)) idx = Uint32Array.from(idx);
      if (mode === 5 || mode === 6) { // a strip or a fan as triangles
        const t = [];
        for (let i = 2; i < idx.length; i++) {
          if (mode === 6) t.push(idx[0], idx[i - 1], idx[i]);
          else if (i % 2 === 0) t.push(idx[i - 2], idx[i - 1], idx[i]); else t.push(idx[i - 1], idx[i - 2], idx[i]);
        }
        idx = Uint32Array.from(t);
      }
      let col = null;
      if (p.attributes.COLOR_0 != null) { const C = D.accessor(p.attributes.COLOR_0); col = new Float32Array(nv * 3); for (let i = 0; i < nv; i++) for (let c = 0; c < 3; c++) col[i * 3 + c] = C.a[i * C.n + c]; }
      stats.tris += Math.floor(idx.length / 3);
      return { pos, idx, mat: p.material ?? -1, col };
    }).filter(Boolean),
  }));
  const lightsExt = (json.extensions && json.extensions.KHR_lights_punctual && json.extensions.KHR_lights_punctual.lights) || [];
  const N = json.nodes || [], nodes = N.map((n, i) => ({ index: i, name: n.name || `node${i}`, mesh: n.mesh ?? -1, world: null, parent: -1, extras: n.extras || null, light: n.extensions && n.extensions.KHR_lights_punctual ? n.extensions.KHR_lights_punctual.light : -1, camera: n.camera ?? -1, inst: null, children: n.children || [] }));
  const scene = (json.scenes || [])[json.scene ?? 0];
  let roots = scene ? scene.nodes || [] : null;
  if (!roots) { const kid = new Set(N.flatMap((n) => n.children || [])); roots = N.map((_, i) => i).filter((i) => !kid.has(i)); }
  const seen = new Set();
  const walk = (i, parentM, parent) => {
    if (seen.has(i)) throw new GlbError(`node ${i} is reached twice (a cycle or a shared child)`);
    seen.add(i);
    const n = N[i], o = nodes[i];
    o.world = M4.mul(parentM, nodeLocal(n)); o.parent = parent;
    const gi = n.extensions && n.extensions.EXT_mesh_gpu_instancing;
    if (gi && n.mesh != null) {
      const a = gi.attributes || {}, T = a.TRANSLATION != null ? D.accessor(a.TRANSLATION) : null, R = a.ROTATION != null ? D.accessor(a.ROTATION) : null, S = a.SCALE != null ? D.accessor(a.SCALE) : null;
      const cnt = (T || R || S || { count: 0 }).count;
      o.inst = new Array(cnt);
      for (let k = 0; k < cnt; k++) o.inst[k] = M4.mul(o.world, M4.trs(T ? [T.a[k * 3], T.a[k * 3 + 1], T.a[k * 3 + 2]] : undefined, R ? [R.a[k * 4], R.a[k * 4 + 1], R.a[k * 4 + 2], R.a[k * 4 + 3]] : undefined, S ? [S.a[k * 3], S.a[k * 3 + 1], S.a[k * 3 + 2]] : undefined));
    }
    for (const c of n.children || []) walk(c, o.world, i);
  };
  for (const r of roots) walk(r, M4.id(), -1);
  const lights = lightsExt.map((l, i) => ({ name: l.name || `light${i}`, type: l.type, color: l.color || [1, 1, 1], intensity: l.intensity ?? 1, range: l.range ?? 0, spot: l.spot || null }));
  Object.assign(stats, D.stats);
  return { meshes, materials, textures: texturesOf(json, D), nodes: nodes.filter((n) => n.world), lights, asset: json.asset || {}, extras: { ...(json.asset && json.asset.extras), ...(json.extras || {}), ...(scene && scene.extras) }, stats };
}

/**
 * The file's textures (docs/engine/memory.md): each glTF texture's image, a KTX2 one (KHR_texture_basisu's source, or an image of mimeType image/ktx2) read as far
 * as its header (src/render/gpu/ktx2.js: its format, its size, whether it is Basis Universal), a PNG, JPEG or WebP one as its bytes. The bytes are views into the
 * file (no copy). Not drawn yet: a .glb's faces are flat colors on the card (docs/engine/glb-loader.md); this is what a textured face will read.
 */
function texturesOf(json, D) {
  const imgs = json.images || [];
  return (json.textures || []).map((t, i) => {
    const src = t.extensions && t.extensions.KHR_texture_basisu ? t.extensions.KHR_texture_basisu.source : t.source;
    const im = imgs[src];
    if (!im) return { index: i, error: 'no image' };
    let bytes = null;
    try { bytes = im.bufferView != null ? D.view(im.bufferView).u8 : im.uri ? dataUri(im.uri) : null; } catch (e) { return { index: i, error: String(e.message || e) }; }
    if (!bytes) return { index: i, name: im.name || '', error: `an external image (${im.uri}): export as one .glb` };
    const mime = im.mimeType || (bytes[0] === 0xab && bytes[1] === 0x4b ? 'image/ktx2' : bytes[0] === 0x89 ? 'image/png' : bytes[0] === 0xff ? 'image/jpeg' : 'application/octet-stream');
    const out = { index: i, name: im.name || '', mime, bytes, sampler: t.sampler ?? -1 };
    if (mime === 'image/ktx2') { try { const k = parseKtx2(bytes); Object.assign(out, { w: k.w, h: k.h, vkFormat: k.vkFormat, format: k.format ? k.format.name : null, basis: k.basis, levels: k.levels.length }); } catch (e) { out.error = String(e.message || e); } }
    return out;
  });
}

/** A .glb's bytes read whole: readGlb then parseGltf. */
export function parseGlb(src, opts = {}) {
  const { json, bin } = readGlb(src);
  return parseGltf(json, bin, opts);
}
