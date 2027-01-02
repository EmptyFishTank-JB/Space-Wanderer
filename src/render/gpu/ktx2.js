// KTX2 textures (docs/engine/memory.md): the Khronos container for card-ready texture data, read and written by our own code, and the card's compressed formats.
//   parseKtx2(bytes)          -> { vkFormat, w, h, levels: [{ data, w, h }] (level 0 the full size), supercompression, kv, format (FORMATS' entry or null), basis }
//                                A Basis Universal file (BasisLZ/ETC1S or UASTC: supercompression 1, or the UASTC color model) is read as far as its header and
//                                marked basis: true; its transcoding is not built in (no encoder could be run to make a test file: see the note), and uploadKtx2
//                                refuses it with a message, as the .glb reader refuses Draco.
//   writeKtx2({ vkFormat, w, h, levels, kv })  -> bytes (the tools: tools/ktx2-pack.mjs)
//   compressedSupport(gl)     -> { bptc, s3tc, etc, astc } (the extensions, asked once a context)
//   uploadKtx2(gl, ktx, o)    -> { tex, internalFormat, bytes, decoded }: storage for every level, the blocks sent through the upload queue (o.queue, o.key,
//                                o.priority: a block row at a time, src/render/gpu/upload-queue.js), NEAREST filtering unless o.filter (the pixel look), and where
//                                the card lacks the format a BC7 file is decoded to RGBA8 on the processor (bc7.js: the same texels, four times the memory).
// Colors: the game's textures are sRGB-encoded bytes read as they are (UNORM), so only the UNORM formats are used: an _SRGB file would be decoded to linear by the card.

import { decodeBC7 } from './bc7.js';

const ID = [0xab, 0x4b, 0x54, 0x58, 0x20, 0x32, 0x30, 0xbb, 0x0d, 0x0a, 0x1a, 0x0a];
/** vkFormat -> { name, block (texels a side), bytes (a block), gl (the WebGL internal format), ext (the support key), model (the DFD color model) }. */
export const FORMATS = {
  37: { name: 'R8G8B8A8_UNORM', block: 1, bytes: 4, gl: 0x8058, ext: null, model: 1 },
  131: { name: 'BC1_RGB_UNORM', block: 4, bytes: 8, gl: 0x83f0, ext: 's3tc', model: 128 },
  133: { name: 'BC1_RGBA_UNORM', block: 4, bytes: 8, gl: 0x83f1, ext: 's3tc', model: 128 },
  137: { name: 'BC3_UNORM', block: 4, bytes: 16, gl: 0x83f3, ext: 's3tc', model: 130 },
  145: { name: 'BC7_UNORM', block: 4, bytes: 16, gl: 0x8e8c, ext: 'bptc', model: 134 },
  147: { name: 'ETC2_R8G8B8_UNORM', block: 4, bytes: 8, gl: 0x9274, ext: 'etc', model: 161 },
  151: { name: 'ETC2_R8G8B8A8_UNORM', block: 4, bytes: 16, gl: 0x9278, ext: 'etc', model: 161 },
  157: { name: 'ASTC_4x4_UNORM', block: 4, bytes: 16, gl: 0x93b0, ext: 'astc', model: 162 },
};
export const VK = { RGBA8: 37, BC1: 131, BC3: 137, BC7: 145, ETC2: 147, ASTC4: 157 };
const MODEL_UASTC = 166, MODEL_ETC1S = 163;

export function parseKtx2(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < 12; i++) if (u8[i] !== ID[i]) throw new Error('not a KTX2 file');
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), u32 = (o) => dv.getUint32(o, true), u64 = (o) => dv.getUint32(o, true) + dv.getUint32(o + 4, true) * 4294967296;
  const vkFormat = u32(12), w = u32(20), h = Math.max(1, u32(24)), depth = u32(28), layers = u32(32), faces = u32(36), nLevels = Math.max(1, u32(40)), supercompression = u32(44);
  if (depth > 1 || layers > 1 || faces !== 1) throw new Error('KTX2: only plain 2D textures are read (no depth, arrays or cube maps)');
  const dfdOff = u32(48), kvdOff = u32(56), kvdLen = u32(60);
  const model = dfdOff ? u8[dfdOff + 4 + 8] : 0; // (the first descriptor block's color model: after totalSize, the block's vendor/type word and version/size)
  const kv = {};
  for (let p = kvdOff, end = kvdOff + kvdLen; p + 4 <= end;) {
    const n = u32(p), s = u8.subarray(p + 4, p + 4 + n), z = s.indexOf(0);
    if (z > 0) kv[new TextDecoder().decode(s.subarray(0, z))] = new TextDecoder().decode(s.subarray(z + 1, s[n - 1] === 0 ? n - 1 : n));
    p += 4 + n; p += (4 - (p % 4)) % 4;
  }
  const basis = supercompression === 1 || model === MODEL_UASTC || model === MODEL_ETC1S;
  const levels = [];
  for (let l = 0; l < nLevels; l++) {
    const o = 80 + l * 24, off = u64(o), len = u64(o + 8);
    levels.push({ data: u8.subarray(off, off + len), w: Math.max(1, w >> l), h: Math.max(1, h >> l) });
  }
  if (supercompression && supercompression !== 1) throw new Error(`KTX2: supercompression ${supercompression} (Zstandard or ZLIB) is not read: write the levels plain`);
  return { vkFormat, w, h, levels, supercompression, kv, format: FORMATS[vkFormat] || null, basis, model };
}

/** A KTX2 file: o: { vkFormat, w, h, levels: [Uint8Array] (level 0 first), kv: { key: value } }. */
export function writeKtx2(o) {
  const F = FORMATS[o.vkFormat];
  if (!F) throw new Error(`KTX2: vkFormat ${o.vkFormat} is not one this writer knows`);
  const n = o.levels.length, enc = new TextEncoder();
  // the data format descriptor: one basic block (a sample for a block format, four for RGBA8)
  const samples = F.block === 1 ? [[0, 7, 0], [8, 7, 1], [16, 7, 2], [24, 7, 15]] : [[0, F.bytes * 8 - 1, 0]];
  const blockSize = 24 + 16 * samples.length, dfd = new Uint8Array(4 + blockSize), dd = new DataView(dfd.buffer);
  dd.setUint32(0, dfd.length, true); dd.setUint32(4, 0, true); dd.setUint16(8, 2, true); dd.setUint16(10, blockSize, true);
  dfd[12] = F.model; dfd[13] = 1; dfd[14] = 1; dfd[15] = 0; // (BT.709 primaries, linear transfer: the bytes are read as they are, UNORM)
  dfd[16] = F.block - 1; dfd[17] = F.block - 1; dfd[20] = F.bytes;
  samples.forEach(([off, len, ch], i) => { const s = 28 + i * 16; dd.setUint16(s, off, true); dfd[s + 2] = len; dfd[s + 3] = ch; dd.setUint32(s + 8, 0, true); dd.setUint32(s + 12, len >= 32 ? 0xffffffff : (2 ** (len + 1)) - 1, true); });
  const kvParts = [];
  for (const [k, v] of Object.entries(o.kv || { KTXwriter: 'space-wanderer ktx2.js' })) { const kb = enc.encode(k), vb = enc.encode(v), len = kb.length + 1 + vb.length + 1, buf = new Uint8Array(4 + len + ((4 - ((4 + len) % 4)) % 4)); new DataView(buf.buffer).setUint32(0, len, true); buf.set(kb, 4); buf.set(vb, 4 + kb.length + 1); kvParts.push(buf); }
  const kvd = new Uint8Array(kvParts.reduce((a, b) => a + b.length, 0)); { let p = 0; for (const b of kvParts) { kvd.set(b, p); p += b.length; } }
  const dfdOff = 80 + n * 24, kvdOff = dfdOff + dfd.length;
  let p = kvdOff + kvd.length;
  const align = Math.max(4, F.bytes), offs = new Array(n);
  for (let l = n - 1; l >= 0; l--) { p += (align - (p % align)) % align; offs[l] = p; p += o.levels[l].length; } // (the smallest level first in the file, as the format asks)
  const out = new Uint8Array(p), dv = new DataView(out.buffer);
  out.set(ID, 0);
  dv.setUint32(12, o.vkFormat, true); dv.setUint32(16, 1, true); dv.setUint32(20, o.w, true); dv.setUint32(24, o.h, true); dv.setUint32(28, 0, true); dv.setUint32(32, 0, true); dv.setUint32(36, 1, true); dv.setUint32(40, n, true); dv.setUint32(44, 0, true);
  dv.setUint32(48, dfdOff, true); dv.setUint32(52, dfd.length, true); dv.setUint32(56, kvdOff, true); dv.setUint32(60, kvd.length, true);
  for (let l = 0; l < n; l++) { const q = 80 + l * 24; dv.setUint32(q, offs[l], true); dv.setUint32(q + 8, o.levels[l].length, true); dv.setUint32(q + 16, o.levels[l].length, true); out.set(o.levels[l], offs[l]); }
  out.set(dfd, dfdOff); out.set(kvd, kvdOff);
  return out;
}

const support = new WeakMap();
/** The compressed families a context reads (each extension asked once, which also turns it on). */
export function compressedSupport(gl) {
  let s = support.get(gl);
  if (!s) {
    const has = (n) => { try { return !!gl.getExtension(n); } catch { return false; } };
    s = { bptc: has('EXT_texture_compression_bptc'), s3tc: has('WEBGL_compressed_texture_s3tc'), etc: has('WEBGL_compressed_texture_etc'), astc: has('WEBGL_compressed_texture_astc') };
    support.set(gl, s);
  }
  return s;
}
/** The bytes a level of a format takes (whole blocks). */
export const levelBytes = (F, w, h) => Math.ceil(w / F.block) * Math.ceil(h / F.block) * F.bytes;

/**
 * A KTX2 file's texture on the card. o: { queue (an UploadQueue: the levels sent a block row at a time within its budget; none: at once), key, priority,
 * filter (true: LINEAR, else NEAREST, the pixel look) }. Returns { tex, internalFormat, bytes (on the card), decoded (true where the card lacked the format) }.
 */
export function uploadKtx2(gl, ktx, o = {}) {
  if (ktx.basis) throw new Error('KTX2: a Basis Universal file (ETC1S or UASTC) needs a transcoder, not built in: write BC7 (node tools/ktx2-pack.mjs)');
  let F = ktx.format;
  if (!F) throw new Error(`KTX2: vkFormat ${ktx.vkFormat} is not one the game reads`);
  let levels = ktx.levels, decoded = false;
  if (F.ext && !compressedSupport(gl)[F.ext]) {
    if (ktx.vkFormat !== VK.BC7) throw new Error(`KTX2: this card does not read ${F.name}`);
    levels = levels.map((L) => ({ data: decodeBC7(L.data, L.w, L.h), w: L.w, h: L.h })); F = FORMATS[VK.RGBA8]; decoded = true; // (the same texels, as RGBA8)
  }
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, levels.length, F.gl, ktx.w, ktx.h);
  const nearest = !o.filter, mip = levels.length > 1;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, nearest ? (mip ? gl.NEAREST_MIPMAP_NEAREST : gl.NEAREST) : (mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR));
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, nearest ? gl.NEAREST : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.bindTexture(gl.TEXTURE_2D, null);
  let bytes = 0;
  levels.forEach((L, l) => {
    bytes += levelBytes(F, L.w, L.h);
    const key = `${o.key || 'ktx2'}:${l}`;
    if (F.block === 1) {
      if (o.queue) o.queue.texture2D(gl, { key, tex, level: l, w: L.w, h: L.h, format: gl.RGBA, type: gl.UNSIGNED_BYTE, data: L.data, priority: o.priority ?? 1 });
      else { gl.bindTexture(gl.TEXTURE_2D, tex); gl.texSubImage2D(gl.TEXTURE_2D, l, 0, 0, L.w, L.h, gl.RGBA, gl.UNSIGNED_BYTE, L.data); gl.bindTexture(gl.TEXTURE_2D, null); }
    } else if (o.queue) o.queue.compressed2D(gl, { key, tex, level: l, w: L.w, h: L.h, format: F.gl, block: F.block, blockBytes: F.bytes, data: L.data, priority: o.priority ?? 1 });
    else { gl.bindTexture(gl.TEXTURE_2D, tex); gl.compressedTexSubImage2D(gl.TEXTURE_2D, l, 0, 0, L.w, L.h, F.gl, L.data); gl.bindTexture(gl.TEXTURE_2D, null); }
  });
  return { tex, internalFormat: F.gl, bytes, decoded, levels: levels.length };
}
