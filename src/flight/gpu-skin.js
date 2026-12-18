// The Blender Knockbell on the card (GPU stage 5e's creatures, the user's model: src/fauna/): a creature whose body bends (a spine that squeezes and
// stretches, tiers that snap shut, a rim that waves) is not one mesh the card draws as it stands. The card keeps the creature's REST mesh once (its
// polygon records: colors, flags, culling: gpu-models.js bakePolys, from knockbell-pose.js polys()) and each frame the processor poses the corners
// (knockbell-pose.js pose(): the morphs and the bone chain, typed arrays, no allocation) and writes them into the same stream as the other moving
// parts (gpu-models.js bakeDynamic, one draw with the frame's other posed polygons): the corners as the vertices of the triangles the rest mesh
// has, each face's normal worked out again from its posed corners into a copy of the rest mesh's record table (and the glow's brightness into its
// color). Nothing is read back. The whole of it is in typed arrays that are kept between frames (see `scratch`).
//
// Which level a creature is drawn at: the two nearest that are over LOD0_PX pixels tall are the full model (12,490 triangles), the rest the light one
// (5,004): pose and stream cost scale with the triangles, and a creature is seldom both near and many.
import { rigOf, pose, normalOf, polys as restPolys } from '../fauna/knockbell-pose.js';
import { PT, ROW, VERT } from './gpu-models.js';

// (VERT is 7: the unrolled writes above are three vertices of it)
export const LOD0_PX = 60, LOD0_MAX = 2;
/** The level (0 full, 1 light) for each creature: `px` its height on the screen in pixels, `rank` how many creatures are nearer. */
export const skinLod = (px, rank) => (px >= LOD0_PX && rank < LOD0_MAX ? 0 : 1);

/** The rest mesh of a level on the card's store (baked once; its radius is made wider than the rest pose's, for the stretch). */
export function skinEntry(store, lod) {
  const e = store.mesh(`knockbell:${lod}`, restPolys(lod));
  if (!e.skinned) { e.skinned = true; e.radius *= 1.2; e.rig = rigOf(lod); }
  return e;
}

/** The first record of a table for poly i (gpu-models.js recordAt; written here so this file's constants are used when it is called, not when it is loaded). */
const recAt = (i) => { const per = Math.floor(ROW / PT); return (Math.floor(i / per) * ROW + (i % per) * PT) * 4; };
/** Records that begin a row: a block of polygons starts at a multiple of this, so its table is copied as whole rows. */
export const rowPolys = () => Math.floor(ROW / PT);

/**
 * One creature posed into the stream: its level's rest records copied into `table` at poly `base` (a multiple of rowPolys()), the normals and cull
 * points redone from the posed corners, the glow's color set; its triangles written into `verts` from float `vOff`, tagged with the instance `slot`.
 * Returns the floats written.
 */
export function writeSkin(entry, state, slot, base, verts, vOff, table) {
  const rig = entry.rig, P = pose(rig, state), polys = entry.polys, per = rowPolys();
  table.set(entry.table, (base / per) * ROW * 4);
  const n = [0, 0, 0], gk = Math.max(0, state.glowK);
  let k = vOff;
  for (let j = 0; j < rig.faces.length; j++) {
    const cs = rig.faces[j].corners, p = polys[j], ro = recAt(base + j), pj = base + j;
    const nn = normalOf(P, cs, n);
    if (nn) {
      table[ro] = nn[0]; table[ro + 1] = nn[1]; table[ro + 2] = nn[2];
      table[ro + 12] = nn[0]; table[ro + 13] = nn[1]; table[ro + 14] = nn[2];
    }
    const c0 = cs[0] * 3;
    table[ro + 4] = P[c0]; table[ro + 5] = P[c0 + 1]; table[ro + 6] = P[c0 + 2]; // (the point the backface test is made from)
    if (p.glow) { table[ro + 8] = Math.min(255, p.c[0] * gk); table[ro + 9] = Math.min(255, p.c[1] * gk); table[ro + 10] = Math.min(255, p.c[2] * gk); }
    for (let t = 1; t + 1 < cs.length; t++) {
      // (a fan from the first corner, as trianglesOf cuts the rest mesh; no arrays made here: this runs for every polygon of every creature every frame)
      const c1 = cs[t] * 3, c2 = cs[t + 1] * 3;
      verts[k] = P[c0]; verts[k + 1] = P[c0 + 1]; verts[k + 2] = P[c0 + 2]; verts[k + 3] = 0; verts[k + 4] = 0; verts[k + 5] = pj; verts[k + 6] = slot;
      verts[k + 7] = P[c1]; verts[k + 8] = P[c1 + 1]; verts[k + 9] = P[c1 + 2]; verts[k + 10] = 0; verts[k + 11] = 0; verts[k + 12] = pj; verts[k + 13] = slot;
      verts[k + 14] = P[c2]; verts[k + 15] = P[c2 + 1]; verts[k + 16] = P[c2 + 2]; verts[k + 17] = 0; verts[k + 18] = 0; verts[k + 19] = pj; verts[k + 20] = slot;
      k += 3 * VERT;
    }
  }
  return k - vOff;
}
