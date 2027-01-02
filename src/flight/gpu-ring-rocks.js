// The ring rocks on the graphics card (docs/ring-rocks/README.md): what gpu-ring-rocks-draw.js sends and how. Pure, tested in Node; the shaders are
// gpu-ring-rocks-glsl.js's.
//   - THE TABLE: the pool's 64 shapes (ring-rock-shapes.js), a row each: every LOD's vertices two to a texel (radius, cavity; radius, cavity), then a header texel
//     (each LOD's err past the finest, the shape's kind). Sent once, through the upload queue, before a ring is near (prefetched: never on the frame that needs it).
//   - THE INSTANCES: a rock four texels (where it is from the eye in meters, its shape; its spin axis and angle; its reach in meters, its share of a screen door,
//     its material, its height in the ring's layer; its albedo and frost), INST_PER of them to a row of the instance texture. Sent each frame (a few thousand
//     rocks: tens of KB).
//   - THE DRAWS: one instanced draw a LOD run (768, 192, 48, 12 triangles), the rows sorted by LOD so a run is a run of rows (no base instance in WebGL2: the
//     run's first row is a uniform).
//   - THE FRAME'S NUMBERS: the star's direction, its light (a world's shadow on the eye cut it), the ring's planet (its place and size: its shadow on each rock,
//     its light), the ring's layer (its thickness, its optical depth, the eye's height: the light filtering through the layer to a rock deep in it and the haze
//     between rocks), packed by frameNumbers.
import { LOD_N, LOD_OFF, VERTS, SHAPES, lodTris } from './ring-rock-shapes.js';
import { MATERIALS } from './ring-matter.js';

/** Texels a shape's row holds: its vertices two to a texel, then the header. */
export const TABLE_W = Math.ceil(VERTS / 2) + 1, TABLE_HEAD = Math.ceil(VERTS / 2);
/** Texels an instance takes, instances to a row of the instance texture, the texture's rows (so its most instances). */
export const INST_TEX = 4, INST_PER = 256, INST_ROWS = 24, INST_MAX = INST_PER * INST_ROWS;
export const INST_W = INST_TEX * INST_PER;

/** The table for a pool (SHAPES rows of TABLE_W RGBA32F texels). */
export function packTable(pool, out = new Float32Array(SHAPES * TABLE_W * 4)) {
  out.fill(0);
  pool.shapes.forEach((S, row) => {
    const o = row * TABLE_W * 4;
    for (let k = 0; k < VERTS; k++) { out[o + k * 2] = S.radii[k]; out[o + k * 2 + 1] = S.cav[k]; }
    const h = o + TABLE_HEAD * 4;
    out[h] = S.err[1]; out[h + 1] = S.err[2]; out[h + 2] = S.err[3]; out[h + 3] = S.kindId;
  });
  return out;
}
/** Where a LOD's vertices start in a row (vertex numbers: the shader halves it for the texel). */
export const runOff = (lod) => LOD_OFF[lod];
/** Vertices a run draws (three a triangle). */
export const runVerts = (lod) => lodTris(LOD_N[lod]) * 3;

/** One row (ring-field.js planField's) into the instance data at instance k. */
export function packRow(row, out, k) {
  const o = k * INST_TEX * 4;
  out[o] = row.rel[0]; out[o + 1] = row.rel[1]; out[o + 2] = row.rel[2]; out[o + 3] = row.shape;
  out[o + 4] = row.axis[0]; out[o + 5] = row.axis[1]; out[o + 6] = row.axis[2]; out[o + 7] = row.ang % (Math.PI * 2);
  out[o + 8] = row.D / 2; out[o + 9] = row.fade; out[o + 10] = row.mat; out[o + 11] = row.z || 0;
  out[o + 12] = row.c[0]; out[o + 13] = row.c[1]; out[o + 14] = row.c[2]; out[o + 15] = row.frost || 0;
}
/** Every row of a plan packed (rows in run order), into out (INST_MAX instances at most). Returns the instances packed. */
export function packRows(plan, out) {
  const n = Math.min(plan.rows.length, INST_MAX);
  for (let k = 0; k < n; k++) packRow(plan.rows[k], out, k);
  return n;
}

/** The materials' numbers the fragment shader takes (a vec4 each: spec, sparkle, B0 (the opposition surge), metal). */
export const MAT_VEC4 = MATERIALS.map((m) => [m.spec, m.sparkle, m.B0, m.metal]);

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
/**
 * The frame's numbers for the shaders. h: { eye (world km), L (unit, toward the star), sunK (the star's share the eye sees: a world's shadow), planet (the ring's
 * world: { c (world km), R (km) }, or null for a belt's cluster), sunTan (the star's angular radius, tan), axis (the ring's plane's normal), thick (km), tau (the
 * layer's optical depth at the eye), hz (the eye's height over the ring's middle, km), haze (the ring's color there, 0..255, lit), dust (its dust fraction),
 * shine (the world's light on the rocks: 0..1, its lit share as the rocks see it), shineC (its color 0..255) }. Returns the uniforms' values.
 */
export function frameNumbers(h) {
  const P = h.planet;
  const pr = P ? [P.c[0] - h.eye[0], P.c[1] - h.eye[1], P.c[2] - h.eye[2]] : [0, 0, 0];
  return {
    uL: norm(h.L), uSun: [h.sunK ?? 1, 0.035, h.t || 0, h.sunTan || 0.0005],
    uPlanet: [pr[0], pr[1], pr[2], P ? P.R : 0],
    uShine: [...(h.shineC || [200, 180, 150]), P ? Math.max(0, Math.min(1, h.shine ?? 0)) : 0],
    uRingAx: norm(h.axis || [0, 0, 1]), uRing: [Math.max(0.005, h.thick || 0.1), Math.max(0, h.tau || 0), h.hz || 0, h.hazeK ?? HAZE_K],
    uHaze: [...(h.haze || [180, 170, 160]), h.dust || 0],
  };
}
/** How strongly the layer's optical depth hazes the view inside it (1: the real tau along the path; less: the near rocks carry most of it). */
export const HAZE_K = 0.06;
/** The star's direction's dot with the ring's plane normal, folded: the light filtering into the layer. (For the tests.) */
export const sunIntoLayer = (L, axis) => Math.abs(dot(norm(L), norm(axis)));
