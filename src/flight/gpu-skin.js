// Fauna whose bodies bend, on the card (GPU stage 5e's creatures; the Blender Knockbell is the first, src/fauna/): bones that squeeze, stretch and turn, tiers that
// fold shut by morphs. THE CARD POSES THEM (the default). A level's rest mesh is uploaded ONCE as static buffers: the mesh's vertices carry a corner number, a
// corner table (a texture: four texels a corner: the rest point and its bone; up to three morph deltas, each with the channel that weighs it) and the poly records
// (colors, flags, culling, and the corners its normal is made from). Each frame a creature costs one small block in the skin texture (SKIN: 64 texels = 1 KB, of
// which the Knockbell's 15 bones' matrices, 18 morph weights and the glow's brightness are 250 floats): the vertex shader (gpu-models-glsl.js, F_SKIN) works out
// each corner's pose as the processor does (the morphs in rest space, then its bone's matrix), a face's normal from its posed corners (the flat-shaded look kept)
// and the glow's color, so the creatures of one level are ONE instanced draw with the rest of the models' pass. Nothing is read back.
//
// Any fauna with bones and morphs comes the same way: give gpuSkinEntry a `kind` { id, polys(lod), rig(lod) (rest, bone, faces, ch, d: knockbell-pose.js skinRigOf),
// boneCount (at most 16), channels (at most 60), fill(state, bones, chan) -> glow }, and packSkin the creature's state.
//
// The processor's own posing (the older way: the corners posed in JavaScript and streamed each frame through gpu-models.js bakeDynamic, about 0.8 ms and 1 MB a full
// creature) is kept as the measuring stick and a switch: `SKIN.gpu = false` or `?skin=cpu` in the address (skinEntry, writeSkin below).
import { rigOf, pose, normalOf, polys as restPolys, skinRigOf, skinFill, CHANNELS, BONE_COUNT } from '../fauna/knockbell-pose.js';
import { PT, ROW, VERT, FLAG, SKIN_BLOCK, recordAt } from './gpu-models.js';

/** Where a creature is posed: `gpu` the card (the default), false the processor into the dynamic stream. A flag, not a setting: tests flip it. */
export const SKIN = { gpu: !/[?&]skin=cpu\b/.test((globalThis.location && globalThis.location.search) || '') };
// (SKIN_BLOCK: the block a creature's pose is in the skin texture, 64 texels = 1 KB, is gpu-models.js's: the shader's text is made from it)
/** The bytes of a creature's block. */
export const skinBytes = () => SKIN_BLOCK.texels * 16;

/** The Knockbell as a kind of the card's skin (any other creature is a kind like this one). */
export const KNOCKBELL_KIND = { id: 'knockbell', polys: restPolys, rig: skinRigOf, boneCount: BONE_COUNT, channels: CHANNELS, fill: skinFill };

/** A flat polygon's normal from three of its corners (a quad: its diagonals, as Newell's sum is; a triangle: its two edges; a bigger flat one: the three that span the most) -> [a, b, c, d] (d: -1 for the edges' form). */
function normalCorners(P, cs) {
  const at = (i) => [P[cs[i] * 3], P[cs[i] * 3 + 1], P[cs[i] * 3 + 2]];
  if (cs.length === 3) return [cs[0], cs[1], cs[2], -1];
  if (cs.length === 4) return [cs[0], cs[1], cs[2], cs[3]];
  let best = [0, 1, 2], area = -1;
  for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) for (let k = j + 1; k < cs.length; k++) {
    const a = at(i), b = at(j), c = at(k), u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const l = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]);
    if (l > area) { area = l; best = [i, j, k]; }
  }
  return [cs[best[0]], cs[best[1]], cs[best[2]], -1];
}

/**
 * A level's rest mesh on the card's store for the card's own skin (baked once, patched once: its vertices carry corner numbers, its records the F_SKIN flag, the
 * four corners of the normal and the glow's mark; `entry.skin.corners` is the corner table, four texels a corner, ROW texels a row). Its radius is made wider than the rest pose's, for the stretch.
 */
export function gpuSkinEntry(store, lod, kind = KNOCKBELL_KIND) {
  const e = store.mesh(`${kind.id}:gpu:${lod}`, kind.polys(lod));
  if (e.skin) return e;
  const R = kind.rig(lod), per = Math.floor(ROW / 4), rows = Math.ceil(R.nC / per);
  if (kind.boneCount > SKIN_BLOCK.maxBones || kind.channels > SKIN_BLOCK.maxChannels) throw new Error(`${kind.id}: more bones or morph channels than a skin block holds`);
  const corners = new Float32Array(rows * ROW * 4);
  for (let c = 0; c < R.nC; c++) {
    const base = Math.floor(c / per) * ROW * 4 + (c % per) * 16;
    corners[base] = R.rest[c * 3]; corners[base + 1] = R.rest[c * 3 + 1]; corners[base + 2] = R.rest[c * 3 + 2]; corners[base + 3] = R.bone[c];
    for (let s = 0; s < 3; s++) {
      const b = base + 4 + s * 4;
      corners[b] = R.d[c * 9 + s * 3]; corners[b + 1] = R.d[c * 9 + s * 3 + 1]; corners[b + 2] = R.d[c * 9 + s * 3 + 2]; corners[b + 3] = R.ch[c * 3 + s] + 1; // (the channel's number + 1: 0 none)
    }
  }
  // the vertices: a corner's number where the rest point was (the polygon is fanned from its first corner, as bakePolys cut it); the records: flag, normal's corners, glow
  let k = 0;
  R.faces.forEach((f, j) => {
    const cs = f.corners, ro = recordAt(j), nc = normalCorners(R.rest, cs);
    for (let t = 1; t + 1 < cs.length; t++) for (const c of [cs[0], cs[t], cs[t + 1]]) { e.verts[k * VERT] = c; e.verts[k * VERT + 1] = 0; e.verts[k * VERT + 2] = 0; k++; }
    e.table[ro + 27] += FLAG.SKIN;
    e.table[ro + 36] = nc[0]; e.table[ro + 37] = nc[1]; e.table[ro + 38] = nc[2]; e.table[ro + 39] = nc[3];
    e.table[ro + 40] = e.polys[j].glow ? 1 : 0;
  });
  e.skin = { kind, corners, rows, nCorners: R.nC, bytes: corners.byteLength };
  e.radius *= 1.2;
  return e;
}

/**
 * One creature's block (SKIN_BLOCK.texels * 4 floats) into `out` at float `off`: the bones' matrices, the morph weights, the glow's brightness. Allocates nothing.
 * (Zero the block first where the kind has fewer bones or channels than the block.)
 */
export function packSkin(entry, state, out, off) {
  const K = entry.skin.kind, bones = out.subarray(off, off + K.boneCount * 12), chan = out.subarray(off + SKIN_BLOCK.chanAt * 4, off + SKIN_BLOCK.chanAt * 4 + K.channels);
  out[off + SKIN_BLOCK.glowAt * 4] = K.fill(state, bones, chan);
}
/** Where a creature's block starts in the skin table's floats (rows of ROW texels), and the floats a table of n creatures takes. */
export const skinAt = (i) => { const per = Math.floor(ROW / SKIN_BLOCK.texels); return (Math.floor(i / per) * ROW + (i % per) * SKIN_BLOCK.texels) * 4; };
export const skinFloats = (n) => Math.max(1, Math.ceil(n / Math.floor(ROW / SKIN_BLOCK.texels))) * ROW * 4;

// Which level a creature is drawn at: the two nearest that are over LOD0_PX pixels tall are the full model (12,490 triangles), the rest the light one
// (5,004): pose and stream cost scale with the triangles, and a creature is seldom both near and many.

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
