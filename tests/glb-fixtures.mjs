// Shared builders for the .glb loader's tests (tests/glb-*.test.mjs): small files made in memory with the tools' writer (tools/glb-write.mjs) and
// baked as the game bakes them. Not a test file itself.
import { GlbWriter, GAME, Prim, meshoptEncoder, yawR } from '../tools/glb-write.mjs';
import { bakeGlb } from '../src/models/glb/asset.js';
import { toLinear } from '../src/models/glb/gltf.js';

export { GlbWriter, GAME, Prim, meshoptEncoder, yawR, bakeGlb };
export const lin = (c) => c.map(toLinear);
/** A game-frame box as a primitive in the file's axes (outward faces). */
export function boxPrim(c, h, up = 'y', n = 1) { const P = new Prim(); P.box(c, h, n); return P.toFile(up); }
/** A game-frame placement (R rows, t, s) as a node's TRS in the file's axes. */
export const placed = (up, R, t, s = 1) => ({ translation: GAME.point(up, t), rotation: GAME.quat(up, R), ...(s !== 1 ? { scale: [s, s, s] } : {}) });
/** The face normals of a baked chunk (decoded from its vertices) with each face's middle (game axes, the asset's frame). */
export function facesOf(c) {
  const V = c.verts, out = [];
  for (let t = 0; t < c.tris; t++) {
    const o = t * 21, u = V[o + 3], v = V[o + 4];
    let x = u, y = v, z = 1 - Math.abs(u) - Math.abs(v);
    if (z < 0) { x = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1); y = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1); }
    const l = Math.hypot(x, y, z);
    out.push({ n: [x / l, y / l, z / l], m: [0, 1, 2].map((k) => (V[o + k] + V[o + 7 + k] + V[o + 14 + k]) / 3 + c.center[k]), d: V[o + 6], rec: V[o + 5], p: [0, 1, 2].map((j) => [V[o + j * 7] + c.center[0], V[o + j * 7 + 1] + c.center[1], V[o + j * 7 + 2] + c.center[2]]) });
  }
  return out;
}
/** Write a file and bake it: build(w) adds to a GlbWriter; opts: { meshopt, up (the scene's `up` property: 'Z' marks a +Z-up file), bake (bakeAsset opts) }. */
export async function make(build, opts = {}) {
  const w = new GlbWriter({ meshopt: opts.meshopt ? await meshoptEncoder() : null });
  const roots = build(w);
  if (roots) w.scene(roots, opts.sceneExtras);
  const bytes = w.toGlb();
  return { bytes, ...(await bakeGlb(bytes, opts.bake || {})) };
}
