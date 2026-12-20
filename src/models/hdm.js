// The game's reader for a model built in Blender (tools/blender/hdlib.py, node tools/model-build.mjs; the README's "Models from Blender"): the
// compact format ("hd-model", schema 1) and what it becomes for the models pass, the same polygons models.js makes by hand ({ pts, n, c, kind,
// tag, tex, uv, gear }), so the card (gpu-models.js) and the processor both draw it. Pure: no DOM, no Blender, runs in Node.
//
// A model is a manifest (JSON: materials, parts, attach points, the LODs' sizes) and one binary of little-endian arrays, a block a LOD:
//   pos f32x3, nrm i8x4 (the vertex normal, smoothed within 38 degrees), uv u16x2 (1/16 texel), idx u16x3 (a triangle each, wound so Newell's
//   normal points out of the solid in the GAME's frame: x fore, y starboard, z up), mat u8 / part u8 (a triangle's material and part), color
//   u8x3 (a triangle's average painted color: what it is drawn in beyond the texture's reach), palette u8x3 x 256 and atlas u8 (w*h indices,
//   the baked texture: plating, panel lines, grime, decals and ambient occlusion painted in Blender).
// Materials say how a triangle is drawn: kind (ext: lit and textured; glass; lamp: a light, with a game TAG such as nav, thrust, beacon), tag, tex.
// Attach points (the manifest's `attach`): seat, eye, hardpoints (muzzle p, direction d), thrusters (nozzle p, d, r), lights (tag, p), gear (foot p),
// wheels, dock, utility, ... in the model's frame, in meters; a test checks them against the registry (shiptypes.js).

const AL = 4;
/** Base64 text to bytes (the browser's atob, or Node's Buffer). */
export function bytesOfBase64(s) {
  if (typeof Buffer !== 'undefined') { const b = Buffer.from(s, 'base64'); const u = new Uint8Array(b.length); u.set(b); return u; }
  const t = atob(s), u = new Uint8Array(t.length);
  for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i);
  return u;
}
const view = (Type, bytes, [off, len]) => {
  // (a typed view needs an aligned start: the build aligns every section to four bytes; a copy where it is not)
  if (off % AL === 0 && bytes.byteOffset % AL === 0) return new Type(bytes.buffer, bytes.byteOffset + off, len / Type.BYTES_PER_ELEMENT);
  return new Type(bytes.slice(off, off + len).buffer);
};

/** A model from its manifest and its bytes: { id, manifest, lods: [{ tris, verts, pos, nrm, uv, idx, mat, part, color, atlas: { w, h, data (RGBA words), wrap } }], bounds, attach, materials, parts }. */
export function decodeModel(manifest, bytes) {
  if (!manifest || manifest.assetType !== 'hd-model' || manifest.schema !== 1) throw new Error('not an hd-model, schema 1');
  const lods = manifest.lods.map((L) => {
    const S = L.sections, res = L.atlas;
    const pal = view(Uint8Array, bytes, S.palette), ix = view(Uint8Array, bytes, S.atlas);
    const data = new Uint32Array(res * res);
    for (let i = 0; i < data.length; i++) { const k = ix[i] * 3; data[i] = (255 << 24) | (pal[k + 2] << 16) | (pal[k + 1] << 8) | pal[k]; }
    return {
      tris: L.tris, verts: L.verts,
      pos: view(Float32Array, bytes, S.pos), nrm: view(Int8Array, bytes, S.nrm), uv: view(Uint16Array, bytes, S.uv), idx: view(Uint16Array, bytes, S.idx),
      mat: view(Uint8Array, bytes, S.mat), part: view(Uint8Array, bytes, S.part), color: view(Uint8Array, bytes, S.color),
      atlas: { w: res, h: res, data, wrap: false },
    };
  });
  return { id: manifest.id, manifest, lods, bounds: manifest.bounds, attach: manifest.attach, materials: manifest.materials, parts: manifest.parts, size: manifest.size, lodPx: manifest.lodPx };
}

/** The LOD for a model `px` pixels long on the screen (lodPx: the smallest size each LOD is for, near to far). */
export function lodFor(model, px) {
  const t = model.lodPx;
  for (let i = 0; i < t.length; i++) if (px >= t[i]) return Math.min(i, model.lods.length - 1);
  return model.lods.length - 1;
}

/**
 * The polygons of one LOD, in the game's mesh format. scale: a model drawn at another size than it was built (1 for the registry's own size);
 * keep(part): optionally leave parts out. Textured materials carry the atlas and texel coordinates (the card reads texels as the processor does,
 * nearest; beyond LIGHT.closeM the card draws the triangle's average color).
 */
export function polysOf(model, lod = 0, { scale = 1, keep = null } = {}) {
  const L = model.lods[lod], out = [], M = model.materials, P = model.parts;
  for (let t = 0; t < L.tris; t++) {
    const m = M[L.mat[t]], part = P[L.part[t]];
    if (keep && !keep(part)) continue;
    const a = L.idx[t * 3], b = L.idx[t * 3 + 1], c = L.idx[t * 3 + 2], pts = [a, b, c].map((i) => [L.pos[i * 3] * scale, L.pos[i * 3 + 1] * scale, L.pos[i * 3 + 2] * scale]);
    const u = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]], w = [pts[2][0] - pts[0][0], pts[2][1] - pts[0][1], pts[2][2] - pts[0][2]];
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(n[0], n[1], n[2]);
    if (l < 1e-9) continue; // (a sliver)
    const f = { pts, n: [n[0] / l, n[1] / l, n[2] / l], c: m.tex ? [L.color[t * 3], L.color[t * 3 + 1], L.color[t * 3 + 2]] : m.color.slice(), kind: m.kind };
    if (m.tag) f.tag = m.tag;
    if (m.tex && m.kind === 'ext') f.tex = L.atlas, f.uv = [a, b, c].map((i) => [L.uv[i * 2] / 16, L.uv[i * 2 + 1] / 16]);
    if (part.gear) f.gear = true;
    out.push(f);
  }
  return out;
}

/** An attach point by kind (and id): the manifest's, as it is. */
export const attachOf = (model, kind, id) => (model.attach[kind] || []).find((a) => !id || a.id === id) || null;

/** Triangles and bytes by LOD: what the models pass pays (the poly record is 176 bytes, the atlas 4 a texel once). */
export function costOf(model) {
  return model.lods.map((L, i) => ({ lod: i, tris: L.tris, verts: L.verts, atlas: L.atlas.w, recordBytes: L.tris * 176, atlasBytes: L.atlas.w * L.atlas.h * 4 }));
}
