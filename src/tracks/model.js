// A Blender-made tube track (assets/models/<track-id>/, brought in by tools/model-import.mjs as src/tracks/data/<id>.js) unpacked for use: a chunk's
// polygons, a material's texture in the hulls' texel shape. Nothing here draws or races: it is what the tube racing's own modules read the
// module with (the README, "Importing a track", has the module's shape). Pure: no DOM.

/** One chunk's polygons: [{ pts: [[x, y, z]...] (meters), uv: [[u, v]...] | null (texels, as the hulls' faces have them), material (its role's name) }]. */
export function unpackChunk(track, chunk) {
  const V = chunk.vertices, U = chunk.uv, S = chunk.scale, T = chunk.uvScale, out = [];
  for (const f of chunk.faces) {
    const pts = [], uv = U.length && track.materials[track.matNames[f[0]]].tex ? [] : null;
    for (let i = 1; i < f.length; i++) {
      pts.push([V[f[i] * 3] / S, V[f[i] * 3 + 1] / S, V[f[i] * 3 + 2] / S]);
      if (uv) uv.push([U[f[i] * 2] / T, U[f[i] * 2 + 1] / T]);
    }
    out.push({ pts, uv, material: track.matNames[f[0]] });
  }
  return out;
}
const texCache = new WeakMap();
/** A material's texture as the rasters take it, { w, h, data (Uint32Array of packed RGBA words), wrap }, or null for a plain one. */
export function trackTexture(track, name) {
  const m = track.materials[name];
  if (!m || !m.tex) return null;
  let t = texCache.get(m);
  if (!t) { t = { w: m.tex.w, h: m.tex.h, data: Uint32Array.from(m.tex.data), wrap: m.tex.wrap }; texCache.set(m, t); }
  return t;
}
/** The chunks to draw for a segment: its near chunk (or its light one when far), and its outside parts unless the camera is inside the closed tube. */
export function chunksOf(track, seg, { far = false, inside = false } = {}) {
  const e = track.bySeg[seg];
  if (!e) return [];
  const near = far && e.lod1 >= 0 ? e.lod1 : e.near, out = far && e.lod1Out >= 0 ? e.lod1Out : far && e.lod1 >= 0 ? -1 : e.nearOut;
  return [near, ...(inside ? [] : [out])].filter((i) => i >= 0).map((i) => track.chunks[i]);
}
