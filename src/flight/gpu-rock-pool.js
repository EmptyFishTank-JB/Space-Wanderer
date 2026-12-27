// The rock pool on the card (unified terrain stage 3, docs/terrain/rocks/README.md): what gpu-ground-draw.js sends and how it orders the draws. Pure, tested in Node; the shaders are
// gpu-rock-pool-glsl.js's.
//   - THE TABLE: a world's 96 shapes (rock-pool.js poolOf), a row each: every LOD's radii in order (LOD_OFF), then a header. Sent once a world (the pool's key), 96 x POOL_W texels.
//   - THE INSTANCES: a rock a row of POOL_INST texels (where it stands, eye-relative meters; its axes; its shape, size, turn and lift; its color, look and seed; its share of a LOD crossfade).
//   - THE DRAWS: one instanced draw a LOD (300, 108, 48 and 12 triangles), the rows sorted by LOD so a draw is a run of rows (WebGL2 has no base instance: the first row is a uniform). A rock in a
//     LOD's crossfade band (rock-pool.js lodPlan) is in two runs, each with its share of a screen-door dither (+t the finer's pixels, -t the coarser's): no LOD pops in, none is drawn where it
//     strays from the finest by over half a pixel at the picture's real focal length (the render scale is in it).
import { LOD_N, LOD_OFF, RADII, POOL_N, lodTris, lodPlan } from './rock-pool.js';

/** Texels a shape's row holds (the radii, four a texel, then two of header), and texels an instance holds. */
export const POOL_W = Math.ceil(RADII / 4) + 2, POOL_HEAD = Math.ceil(RADII / 4), POOL_INST = 6;
/** Rocks a frame's runs hold at most (a rock in a crossfade counts twice). */
export const MAX_POOL = 6144;
/** The rows of the table. */
export const POOL_ROWS = POOL_N;

/** The table for a pool (POOL_ROWS rows of POOL_W RGBA32F texels): radii, then the header (err 1..3, zMin; zMax, look, 0, 0). */
export function packPoolTable(pool, out = new Float32Array(POOL_ROWS * POOL_W * 4)) {
  out.fill(0);
  pool.shapes.forEach((S, r) => {
    const o = r * POOL_W * 4;
    for (let k = 0; k < RADII; k++) out[o + k] = S.radii[k];
    const h = o + POOL_HEAD * 4;
    out[h] = S.err[1]; out[h + 1] = S.err[2]; out[h + 2] = S.err[3]; out[h + 3] = S.zMin;
    out[h + 4] = S.zMax; out[h + 5] = pool.lookId;
  });
  return out;
}

/**
 * The frame's runs: each rock (render.js detail()'s sink record { rel, it, rk (scatter.js PoolRock), c0, sc }) placed in the LOD or two its size on the screen asks for. focal: px of the actual
 * picture. Returns { runs: [{ lod, first, count }], rows: [{ r, fade }] (in run order), lods: [count by LOD], fading: rocks in a band }.
 */
export function planPool(rocks, focal, pool, max = MAX_POOL) {
  const by = LOD_N.map(() => []);
  let fading = 0;
  for (const r of rocks) {
    const S = r.rk.S || pool.shapes[r.rk.idx], size = r.rk.s0 * (r.sc ?? 1), dist = Math.hypot(r.rel[0], r.rel[1], r.rel[2]);
    const p = lodPlan(S.err, size, dist, focal);
    if (p.other == null) by[p.lod].push({ r, fade: 0 });
    else { by[p.lod].push({ r, fade: p.t }); by[p.other].push({ r, fade: -p.t }); fading++; }
  }
  const runs = [], rows = [];
  by.forEach((list, lod) => {
    const n = Math.min(list.length, max - rows.length);
    if (n <= 0) return;
    runs.push({ lod, first: rows.length, count: n });
    for (let i = 0; i < n; i++) rows.push(list[i]);
  });
  return { runs, rows, lods: by.map((l) => l.length), fading };
}

/** One instance's row (POOL_INST texels) into out at row k. */
export function packPoolRock(row, out, k) {
  const { r, fade } = row, it = r.it, rk = r.rk, o = k * POOL_INST * 4;
  out[o] = r.rel[0]; out[o + 1] = r.rel[1]; out[o + 2] = r.rel[2]; out[o + 3] = rk.idx;
  out[o + 4] = it.east[0]; out[o + 5] = it.east[1]; out[o + 6] = it.east[2]; out[o + 7] = rk.s0;
  out[o + 8] = it.north[0]; out[o + 9] = it.north[1]; out[o + 10] = it.north[2]; out[o + 11] = rk.yaw;
  out[o + 12] = it.nn[0]; out[o + 13] = it.nn[1]; out[o + 14] = it.nn[2]; out[o + 15] = fade;
  out[o + 16] = r.c0[0]; out[o + 17] = r.c0[1]; out[o + 18] = r.c0[2]; out[o + 19] = rk.lift;
  out[o + 20] = rk.lookId; out[o + 21] = (it.h1 * 997) % 251; out[o + 22] = r.sc ?? 1; out[o + 23] = r.landK ?? 0.35;
}
/** Triangles a run draws (vertices are three a triangle) and where its LOD's radii start. */
export const runVerts = (lod) => lodTris(LOD_N[lod]) * 3;
export const runOff = (lod) => LOD_OFF[lod];
