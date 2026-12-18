// The Knockbell's body, posed: the Blender model (src/fauna/data/knockbell.js: both detail levels, its bone chain, its morphs) unpacked into typed arrays
// once, then posed for a creature's state (knockbell-motion.js knockbellState) by `pose()`, as the handover has it:
//   1. the morphs, in rest space: shut_T1..6 (tier k's vanes folded shut, a weight from -0.08 to 1) and, on the open side only, the rim's wave
//      (rest + A*(sin(phase)*wave90 + (1 - sin(phase) - cos(phase))/2 * waveflip), A the tier's openness squared);
//   2. the bone chain: each Seg_k scales along its own axis and turns about its head; each bone's head sits at its parent's posed tail, the turns
//      carry on down the chain and the scale does not ("inherit scale: none"), so squeezing a Seg moves everything under it without squeezing the tiers.
// Done on the processor, per corner, into typed arrays (pose() allocates nothing): a level is ~25,000 corners and ~2,500 of them far, and a
// frame's pose of the near one is a fraction of a millisecond. `polys()` gives the rest polygons for the card (gpu-models.js bakes them once);
// `write()` puts a pose into the card's per-frame stream (normals worked out from the posed corners; the glow's brightness in its color).
import { MODEL } from './data/knockbell.js';
import { triangulate, isFlatConvex } from '../vehicles/model.js';

const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
export const BONES = MODEL.bones.map((b) => b.name);
const boneIndex = new Map(BONES.map((n, i) => [n, i]));
/** Bones in the chain (Crown, Seg_0, Node_1, Seg_1 ... Seg_6, Weight). */
export const BONE_COUNT = BONES.length;
/** The segments' bone numbers (Seg_0..Seg_6) and the tier nodes' (Node_1..Node_6). */
export const SEG_BONE = Array.from({ length: 7 }, (_, k) => boneIndex.get(`Seg_${k}`));
export const NODE_BONE = Array.from({ length: 6 }, (_, k) => boneIndex.get(`Node_${k + 1}`));
const bones = MODEL.bones.map((b) => {
  const d = [b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]], len = Math.hypot(...d);
  return { head: b.head, d, axis: d.map((c) => c / len), parent: b.parent == null ? -1 : boneIndex.get(b.parent), stretches: !!b.stretches };
});
const looks = {};
for (const [k, m] of Object.entries(MODEL.materials)) looks[k] = { c: hex(m.color), lamp: !!m.emissive };
/** Materials drawn two-sided (the cilia are strips seen from both sides). */
const TWO_SIDED = new Set(['cilia']);

const rigs = [];
/** A level unpacked: { nC (corners), rest (Float32Array 3 a corner), part (bone of each corner), partStart, faces: [{ corners: [corner index], mat, glow }], morphs, tris }. */
export function rigOf(lod) {
  if (rigs[lod]) return rigs[lod];
  const L = MODEL.lods[lod], S = L.scale, V = L.vertices, faces = [], f0 = [], partStart = [0];
  let nC = 0, nF = 0;
  for (const part of L.parts) for (const f of part.faces) { f0.push(nC); nC += f.length - 1; nF++; }
  const rest = new Float32Array(nC * 3), part = new Uint8Array(nC), face0 = Int32Array.from(f0), faceBone = new Uint8Array(nF);
  let c = 0, fi = 0;
  for (const p of L.parts) {
    const bi = boneIndex.get(p.name);
    for (const f of p.faces) {
      const corners = [];
      for (let i = 1; i < f.length; i++, c++) { rest[c * 3] = V[f[i] * 3] / S; rest[c * 3 + 1] = V[f[i] * 3 + 1] / S; rest[c * 3 + 2] = V[f[i] * 3 + 2] / S; part[c] = bi; corners.push(c); }
      faceBone[fi++] = bi;
      const mat = MODEL.matNames[f[0]], pts = corners.map((q) => [rest[q * 3], rest[q * 3 + 1], rest[q * 3 + 2]]);
      // (a face that is flat and convex is a fan from its first corner, as the raster fans it; any other is cut)
      if (corners.length <= 4 || isFlatConvex(pts)) faces.push({ corners, mat, bone: bi });
      else for (const t of triangulate(pts)) faces.push({ corners: t.map((k) => corners[k]), mat, bone: bi });
    }
  }
  const morphs = {};
  for (const m of L.morphs) {
    // (the deltas are in the face's corner order, three integers a corner)
    const idx2 = new Int32Array(m.deltas.length / 3), dl = new Float32Array(m.deltas.length);
    let o = 0;
    for (const face of m.faces) { const start = face0[face], n = (face + 1 < nF ? face0[face + 1] : nC) - start; for (let j = 0; j < n; j++) idx2[o + j] = start + j; o += n; }
    for (let i = 0; i < dl.length; i++) dl[i] = m.deltas[i] / S;
    morphs[m.name] = { idx: idx2, d: dl };
  }
  let tris = 0;
  for (const f of faces) tris += f.corners.length - 2;
  return (rigs[lod] = { lod, nC, rest, part, faces, morphs, tris, work: new Float32Array(nC * 3), out: new Float32Array(nC * 3), mats: new Float32Array(BONE_COUNT * 12) });
}

/** The state of a creature standing as the model does: open, no spine movement. */
export function restState(open = 1) {
  const o = Math.max(0, Math.min(1, open));
  return { open: o, shut: Array(6).fill(1 - o), wave: Array(6).fill(0), phase: 0, seg: Array.from({ length: 7 }, () => ({ s: 1, ax: 0, ay: 0 })), glow: 1.5 + 3.5 * o, glowK: (1.5 + 3.5 * o) / 5, z: 0, knock: null };
}

// 3x3 products on flat arrays
function rotXY(ax, ay, out) {
  const cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay);
  // Rx(ax) * Ry(ay)
  out[0] = cy; out[1] = 0; out[2] = sy;
  out[3] = sx * sy; out[4] = cx; out[5] = -sx * cy;
  out[6] = -cx * sy; out[7] = sx; out[8] = cx * cy;
}
const R_ = new Float64Array(9), Rt = new Float64Array(9 * BONE_COUNT), Hd = new Float64Array(3 * BONE_COUNT);
/**
 * Each bone's posed frame: its head's place (Hd) and turn (Rt: the parents' turns multiplied, no scales), then the matrix M and offset T of its corners
 * (v' = M v + T, with v in rest space: scaled along the bone's own axis about its head, turned, put at its head): 12 floats a bone into mats.
 */
export function boneMats(state, mats = new Float32Array(BONE_COUNT * 12)) {
  for (let i = 0; i < BONE_COUNT; i++) {
    const b = bones[i], s = b.stretches ? segOf(state, i).s : 1, R = Rt.subarray(i * 9, i * 9 + 9);
    if (b.parent < 0) { R.set([1, 0, 0, 0, 1, 0, 0, 0, 1]); Hd[0] = b.head[0]; Hd[1] = b.head[1]; Hd[2] = b.head[2]; }
    else {
      const p = bones[b.parent], P = Rt.subarray(b.parent * 9, b.parent * 9 + 9), ps = p.stretches ? segOf(state, b.parent).s : 1;
      // the head at the parent's posed tail
      for (let r = 0; r < 3; r++) Hd[i * 3 + r] = Hd[b.parent * 3 + r] + (P[r * 3] * p.d[0] + P[r * 3 + 1] * p.d[1] + P[r * 3 + 2] * p.d[2]) * ps;
      const sg = b.stretches ? segOf(state, i) : null;
      if (sg) rotXY(sg.ax, sg.ay, R_); else R_.set([1, 0, 0, 0, 1, 0, 0, 0, 1]);
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) R[r * 3 + c] = P[r * 3] * R_[c] + P[r * 3 + 1] * R_[3 + c] + P[r * 3 + 2] * R_[6 + c];
    }
    // M = R * (I + (s - 1) a a^T)
    const a = b.axis, k = s - 1, S = [1 + k * a[0] * a[0], k * a[0] * a[1], k * a[0] * a[2], k * a[1] * a[0], 1 + k * a[1] * a[1], k * a[1] * a[2], k * a[2] * a[0], k * a[2] * a[1], 1 + k * a[2] * a[2]];
    const m = mats.subarray(i * 12, i * 12 + 12);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m[r * 3 + c] = R[r * 3] * S[c] + R[r * 3 + 1] * S[3 + c] + R[r * 3 + 2] * S[6 + c];
    for (let r = 0; r < 3; r++) m[9 + r] = Hd[i * 3 + r] - (m[r * 3] * b.head[0] + m[r * 3 + 1] * b.head[1] + m[r * 3 + 2] * b.head[2]);
  }
  return mats;
}
const segOf = (state, bone) => state.seg[SEG_BONE.indexOf(bone)];

/** The rig's corners posed for a state, into rig.out (and returned): morphs first (in rest space), then the bones. */
export function pose(rig, state) {
  const w = rig.work, rest = rig.rest;
  w.set(rest);
  // the tiers' shut morphs (a weight of 0 is skipped)
  for (let k = 0; k < 6; k++) {
    const wt = state.shut[k];
    if (Math.abs(wt) < 1e-4) continue;
    const m = rig.morphs[`shut_T${k + 1}`], idx = m.idx, d = m.d;
    for (let i = 0, n = idx.length; i < n; i++) { const c = idx[i] * 3, j = i * 3; w[c] += wt * d[j]; w[c + 1] += wt * d[j + 1]; w[c + 2] += wt * d[j + 2]; }
  }
  // the open rim's wave: only the open side, each tier by its own openness squared
  const sn = Math.sin(state.phase), cs = Math.cos(state.phase), fb = (1 - sn - cs) / 2;
  let any = false;
  for (let k = 0; k < 6; k++) if (state.wave[k] > 1e-4) any = true;
  if (any) {
    const m90 = rig.morphs.wave90, mf = rig.morphs.waveflip;
    for (const [m, g] of [[m90, sn], [mf, fb]]) {
      const idx = m.idx, d = m.d, part = rig.part;
      for (let i = 0, n = idx.length; i < n; i++) {
        const q = idx[i], A = state.wave[part[q] - NODE_BONE[0] >> 1];
        if (!(A > 1e-4)) continue;
        const c = q * 3, j = i * 3, a = A * g;
        w[c] += a * d[j]; w[c + 1] += a * d[j + 1]; w[c + 2] += a * d[j + 2];
      }
    }
  }
  const mats = boneMats(state, rig.mats), out = rig.out, part = rig.part;
  for (let c = 0, n = rig.nC; c < n; c++) {
    const m = part[c] * 12, x = w[c * 3], y = w[c * 3 + 1], z = w[c * 3 + 2];
    out[c * 3] = mats[m] * x + mats[m + 1] * y + mats[m + 2] * z + mats[m + 9];
    out[c * 3 + 1] = mats[m + 3] * x + mats[m + 4] * y + mats[m + 5] * z + mats[m + 10];
    out[c * 3 + 2] = mats[m + 6] * x + mats[m + 7] * y + mats[m + 8] * z + mats[m + 11];
  }
  return out;
}

/** A polygon's unit normal from its posed corners (Newell's sum; null for a sliver). */
export function normalOf(P, corners, out = [0, 0, 0]) {
  let nx = 0, ny = 0, nz = 0;
  const n = corners.length;
  for (let i = 0; i < n; i++) {
    const a = corners[i] * 3, b = corners[(i + 1) % n] * 3;
    nx += (P[a + 1] - P[b + 1]) * (P[a + 2] + P[b + 2]); ny += (P[a + 2] - P[b + 2]) * (P[a] + P[b]); nz += (P[a] - P[b]) * (P[a + 1] + P[b + 1]);
  }
  const l = Math.hypot(nx, ny, nz);
  if (l < 1e-12) return null;
  out[0] = nx / l; out[1] = ny / l; out[2] = nz / l;
  return out;
}

const restPolysOf = [];
/**
 * A level's rest polygons for the card's mesh bake (gpu-models.js bakePolys; one cut: the cache keys on the array): the model open, as the Blender file has it,
 * { pts, n (outward), c, kind ('ext', or 'lamp' for the glow), noCull/two for the strips, glow: true on the glowing ones }. The glow's brightness is set per frame
 * (write); the polygons carry no `tag`, so the card's own pulse does not run over the creature's.
 */
export function polys(lod) {
  if (restPolysOf[lod]) return restPolysOf[lod];
  const rig = rigOf(lod), P = rig.rest, out = [];
  for (const f of rig.faces) {
    const n = normalOf(P, f.corners), look = looks[f.mat];
    out.push({ pts: f.corners.map((q) => [P[q * 3], P[q * 3 + 1], P[q * 3 + 2]]), n: n || [0, 0, 1], c: look.c, kind: look.lamp ? 'lamp' : 'ext', ...(TWO_SIDED.has(f.mat) ? { noCull: true, two: true } : {}), ...(look.lamp ? { glow: true } : {}) });
  }
  restPolysOf[lod] = out;
  return out;
}
/** The polygons posed for a state, for the processor's raster (the legacy path: faunaMesh): { pts, n, c, kind, tag: 'glow' on the lamps, noCull } as the other fauna's. */
export function posedPolys(lod, state) {
  const rig = rigOf(lod), P = pose(rig, state), out = [];
  for (const f of rig.faces) {
    const n = normalOf(P, f.corners), look = looks[f.mat];
    out.push({ pts: f.corners.map((q) => [P[q * 3], P[q * 3 + 1], P[q * 3 + 2]]), n: TWO_SIDED.has(f.mat) ? null : n || [0, 0, 1], c: look.c, kind: look.lamp ? 'lamp' : 'ext', ...(look.lamp ? { tag: 'glow', node: f.bone, i: f.bone } : {}) });
  }
  out.tris = rig.tris;
  return out;
}

// ───────── the card's skin (src/flight/gpu-skin.js): the same pose as numbers a shader can take ─────────
/** Morph channels the card's block carries: shut_T1..6 (0..5), the rim wave's sin part a tier (6..11: wave90 weight), its flip part (12..17: waveflip weight). */
export const CHANNELS = 18;
const skinRigs = [];
/**
 * A level as the card's skin wants it (the general shape every fauna gives it): { nC, rest (3 a corner), bone (a corner's bone), faces: [{ corners }],
 * ch (Int8Array, 3 a corner: the channels of the up to three morph deltas the corner has, -1 none), d (Float32Array, 9 a corner: those deltas, rest space) }.
 * Here every corner of a tier's vanes has its tier's shut morph and the two wave morphs; the weights of the channels are the creature's (skinFill).
 */
export function skinRigOf(lod) {
  if (skinRigs[lod]) return skinRigs[lod];
  const rig = rigOf(lod), n = rig.nC, ch = new Int8Array(n * 3).fill(-1), d = new Float32Array(n * 9);
  const slots = { wave90: [1, 6], waveflip: [2, 12] };
  for (const [name, m] of Object.entries(rig.morphs)) {
    const shut = /^shut_T(\d)$/.exec(name);
    for (let i = 0; i < m.idx.length; i++) {
      const q = m.idx[i], tier = (rig.part[q] - NODE_BONE[0]) >> 1;
      const slot = shut ? 0 : slots[name][0], channel = shut ? +shut[1] - 1 : slots[name][1] + tier;
      ch[q * 3 + slot] = channel;
      d[q * 9 + slot * 3] = m.d[i * 3]; d[q * 9 + slot * 3 + 1] = m.d[i * 3 + 1]; d[q * 9 + slot * 3 + 2] = m.d[i * 3 + 2];
    }
  }
  return (skinRigs[lod] = { nC: n, rest: rig.rest, bone: rig.part, faces: rig.faces, ch, d });
}
/** A creature's pose as the card takes it: the bones' matrices into bones (BONE_COUNT * 12 floats), the morph channels' weights into chan (CHANNELS floats), and the glow's brightness (returned). */
export function skinFill(state, bones, chan) {
  boneMats(state, bones);
  const sn = Math.sin(state.phase), cs = Math.cos(state.phase), fb = (1 - sn - cs) / 2;
  for (let k = 0; k < 6; k++) { chan[k] = state.shut[k]; chan[6 + k] = state.wave[k] * sn; chan[12 + k] = state.wave[k] * fb; }
  return Math.max(0, state.glowK);
}
