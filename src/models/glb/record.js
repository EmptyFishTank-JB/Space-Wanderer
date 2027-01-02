// The models pass's poly record for a .glb's faces (src/flight/gpu-models.js writeRecord's layout, PT texels of four floats), written without
// importing the renderer, so the loader's worker stays small. A .glb's faces are flat and untextured, so ONE record serves every face of a material
// in a chunk (F_GLB): each vertex carries its face's normal (octahedral, in the texel slot) and its plane's offset (in the instance slot), and the
// shader reads them from the vertex instead of the record (gpu-models-glsl.js). That is 84 bytes a triangle on the card, where a record per face is
// 260. The numbers below are gpu-models.js's own; tests/glb-record.test.mjs checks they still are.

/** gpu-models.js's PT (texels a record), ROW (texels a table row), VERT (floats a vertex), KIND and FLAG, as the shader reads them. */
export const PT = 11, ROW = 1024, VERT = 7;
export const KIND = { ext: 0, int: 1, lamp: 2, glass: 3, shield: 4, window: 5, nozzle: 6, other: 7 };
export const FLAG = { CULL: 1, HASN: 2, TWO: 2048, GLB: 32768 };
/** Records a table row holds. */
export const PER_ROW = Math.floor(ROW / PT);
/** Where record i starts in a table's floats. */
export const recordAt = (i) => (Math.floor(i / PER_ROW) * ROW + (i % PER_ROW) * PT) * 4;
/** A table's floats for n records (whole rows, at least one). */
export const tableFloats = (n) => Math.max(1, Math.ceil(n / PER_ROW)) * ROW * 4;

/**
 * One material's record into out at floats off: color [r, g, b] (0..255, sRGB), kind (a KIND name), two (double-sided: turned to the eye, lit, never
 * culled), rough and metal (its material's roughness and metalness, 0..1, for the sky light's reflection: texel 10's z holds 1 + rough, its w metal;
 * 0 there, a material that does not say: the shader's own by kind). Everything else is the plain model's: no tag, no texture, no group.
 */
export function writeGlbRecord(out, off, color, kind = 'ext', two = false, rough = null, metal = null) {
  out.fill(0, off, off + PT * 4);
  out[off + 3] = 1; // (has a normal: the vertex's)
  out[off + 7] = KIND[kind] ?? KIND.ext;
  out[off + 8] = color[0]; out[off + 9] = color[1]; out[off + 10] = color[2];
  out[off + 14] = 1; out[off + 15] = 1; // (ln: unused; sh 1)
  out[off + 27] = FLAG.HASN | FLAG.GLB | (two ? FLAG.TWO : FLAG.CULL);
  out[off + 28] = -1; out[off + 29] = 1; // (no texture, one level)
  if (rough != null && Number.isFinite(rough)) { out[off + 42] = 1 + Math.max(0, Math.min(1, rough)); out[off + 43] = Number.isFinite(metal) ? Math.max(0, Math.min(1, metal)) : 0; }
}

/** A unit vector as two numbers in -1..1 (octahedral): gpu-models.js octEncode, which the shader's octDecode undoes. */
export function octEncode(x, y, z) {
  const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let u = x / l, v = y / l;
  if (z < 0) { const ou = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1), ov = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1); u = ou; v = ov; }
  return [u, v];
}
