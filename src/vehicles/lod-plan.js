// The racers' levels of detail on the card (the owner's pinned item, 2026-12-21: "LOD switching is too visible"; docs/DECISIONS.md's LOD rule; docs/terrain/rocks/README.md "LOD"). Three levels:
// the full model (LOD 0), a middle one made here from it (about 40% of its triangles: vertex clustering part by part, so the pivots' parts still turn alone), and the light one from Blender
// (LOD 1). Each knows how far it strays from the full one (meters: the most any sampled point of either surface lies from the other), so a level is drawn only where that is under half a pixel
// at the picture's real focal length (the render scale is in it), with a dithered crossfade over the band before it. Pure: no DOM. The processor keeps its own two levels (model.js pickLod).
import { unpack, triangulate, modelOf } from './model.js';
import { CRAFT_LOD } from './lod-table.js';

/** The levels by detail (finest first): 0 the full model, 2 the middle one (made here), 1 Blender's light one. */
export const LOD_ORDER = [0, 2, 1];
/** The middle level's share of the full model's triangles. */
export const MID_SHARE = 0.4;
/** Drawn alone under HALF_PX * (1 - BAND) of a pixel of error; crossfaded up to HALF_PX; never past it. */
export const HALF_PX = 0.5, BAND = 0.3;

const tris = (recs) => { const out = []; for (const r of recs) { const v = r.vertices; if (v.length === 3) out.push({ ...r, vertices: v }); else for (const t of triangulate(v)) out.push({ ...r, vertices: t.map((k) => v[k]) }); } return out; };

/**
 * The middle level's polygon records (unpack's form: { id, part, material, vertices } a triangle each), from the full model: every part's vertices clustered on one grid (its cell chosen so about
 * MID_SHARE of the triangles are left), each cluster at its vertices' mean, the triangles that fold to a line or a point dropped. A part's triangles stay its own.
 */
export function midRecords(model, share = MID_SHARE, cell = null) {
  const T = tris(unpack(model, 0)), want = T.length * share;
  const run = (h) => {
    const out = [], seen = new Set();
    const byPart = new Map();
    for (const t of T) (byPart.get(t.part) || byPart.set(t.part, []).get(t.part)).push(t);
    for (const [part, list] of byPart) {
      const cl = new Map(), key = (v) => (Math.floor(v[0] / h) + 100000) * 4e10 + (Math.floor(v[1] / h) + 100000) * 2e5 + (Math.floor(v[2] / h) + 100000);
      for (const t of list) for (const v of t.vertices) { const k = key(v); const c = cl.get(k) || cl.set(k, [0, 0, 0, 0]).get(k); c[0] += v[0]; c[1] += v[1]; c[2] += v[2]; c[3]++; }
      for (const t of list) {
        const ks = t.vertices.map(key);
        if (ks[0] === ks[1] || ks[1] === ks[2] || ks[0] === ks[2]) continue;
        const sig = `${part}|${[...ks].sort((x, y) => x - y).join('|')}`;
        if (seen.has(sig)) continue;
        seen.add(sig);
        out.push({ id: `${t.id}~m`, part, material: t.material, vertices: ks.map((k) => { const c = cl.get(k); return [c[0] / c[3], c[1] / c[3], c[2] / c[3]]; }) });
      }
    }
    return out;
  };
  if (cell) { const out = run(cell); out.cell = cell; return out; } // (lod-table.js keeps each craft's cell: one pass)
  // (the cell by bisection on its log: the count falls as the cell grows)
  let lo = 0.002, hi = 2, best = null;
  for (let i = 0; i < 14; i++) {
    const h = Math.sqrt(lo * hi), out = run(h);
    if (!best || Math.abs(out.length - want) < Math.abs(best.length - want)) { best = out; best.cell = h; }
    if (out.length > want) lo = h; else hi = h;
  }
  return best;
}

// ───────── how far a level strays ─────────
/** The distance from p to the triangle a, b, c (Ericson's closest point). */
function ptTri(p, a, b, c) {
  const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const dot = (x, y) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2], dist = (q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return dist(a);
  const bp = [p[0] - b[0], p[1] - b[1], p[2] - b[2]], d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return dist(b);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return dist([a[0] + ab[0] * v, a[1] + ab[1] * v, a[2] + ab[2] * v]); }
  const cp = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return dist(c);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return dist([a[0] + ac[0] * w, a[1] + ac[1] * w, a[2] + ac[2] * w]); }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + (d5 - d6)); return dist([b[0] + (c[0] - b[0]) * w, b[1] + (c[1] - b[1]) * w, b[2] + (c[2] - b[2]) * w]); }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den;
  return dist([a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]);
}
/** A grid of triangles for nearest-surface queries: { h, cells: Map, near(p) -> distance }. */
function triGrid(T, h) {
  const cells = new Map(), k = (i, j, l) => `${i},${j},${l}`;
  for (const t of T) {
    const v = t.vertices, lo = [0, 1, 2].map((a) => Math.floor(Math.min(v[0][a], v[1][a], v[2][a]) / h)), hi = [0, 1, 2].map((a) => Math.floor(Math.max(v[0][a], v[1][a], v[2][a]) / h));
    for (let i = lo[0]; i <= hi[0]; i++) for (let j = lo[1]; j <= hi[1]; j++) for (let l = lo[2]; l <= hi[2]; l++) { const key = k(i, j, l); (cells.get(key) || cells.set(key, []).get(key)).push(v); }
  }
  return (p) => {
    const c = p.map((x) => Math.floor(x / h));
    let best = Infinity;
    for (let r = 0; r < 6 && best > (r - 1) * h; r++) for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) for (let l = -r; l <= r; l++) {
      if (Math.max(Math.abs(i), Math.abs(j), Math.abs(l)) !== r) continue;
      for (const v of cells.get(k(c[0] + i, c[1] + j, c[2] + l)) || []) { const d = ptTri(p, v[0], v[1], v[2]); if (d < best) best = d; }
    }
    return best === Infinity ? 6 * h : best;
  };
}
/** How far two surfaces stray from each other (m): the most any vertex of either lies from the other's triangles (both ways; up to `samples` vertices each, spread). */
export function strays(A, B, samples = 3000) {
  const gA = triGrid(A, 0.25), gB = triGrid(B, 0.25);
  let worst = 0;
  for (const [src, g] of [[A, gB], [B, gA]]) {
    const verts = src.flatMap((t) => t.vertices), step = Math.max(1, Math.floor(verts.length / samples));
    for (let i = 0; i < verts.length; i += step) worst = Math.max(worst, g(verts[i]));
  }
  return worst;
}

const MID = new Map(), ERR = new Map();
/** A craft's middle level's records, made once. */
export function midOf(id) {
  if (!MID.has(id)) { const M = modelOf(id); MID.set(id, M ? midRecords(M, MID_SHARE, CRAFT_LOD[id] ? CRAFT_LOD[id].cell : null) : null); }
  return MID.get(id);
}
/** A craft's levels' errors against its full model (m), by level index: { 0: 0, 2: the middle's, 1: the light's }: lod-table.js's (node tools/craft-lod-table.mjs), else worked out (a second or two). */
export function lodErrors(id, fresh = false) {
  if (!fresh && CRAFT_LOD[id]) return { 0: 0, 2: CRAFT_LOD[id].mid, 1: CRAFT_LOD[id].light };
  if (!fresh && ERR.has(id)) return ERR.get(id);
  const M = modelOf(id);
  if (!M) return null;
  const full = tris(unpack(M, 0)), e = { 0: 0, 2: strays(full, midOf(id)), 1: strays(full, tris(unpack(M, 1))) };
  if (e[1] < e[2]) e[1] = e[2]; // (the light level is never drawn nearer than the middle one)
  ERR.set(id, e);
  return e;
}

/**
 * The plan for a craft dist m away on a picture of focal length focal px: { lod, other, t } (other and t inside a crossfade band: the finer `lod` by the share t of a screen-door dither, the coarser
 * `other` by the rest). err: lodErrors' numbers.
 */
export function craftPlan(err, dist, focal, noMid = false) {
  const px = (lod) => (err[lod] * focal) / Math.max(0.05, dist), order = noMid ? [0, 1] : LOD_ORDER;
  for (let k = order.length - 1; k >= 1; k--) {
    const lod = order[k], e = px(lod);
    if (e <= HALF_PX * (1 - BAND)) return { lod };
    if (e < HALF_PX) { const s = (HALF_PX - e) / (HALF_PX * BAND), sm = s * s * (3 - 2 * s); return { lod: order[k - 1], other: lod, t: 1 - sm }; }
  }
  return { lod: 0 };
}

const WARM = new Set();
/** Whether a craft's middle level is made; if not, it is made soon (a task of its own, so the frame that first wants it does not wait: until then the plan skips it). */
export function midReady(id) {
  if (MID.has(id)) return true;
  if (!WARM.has(id)) { WARM.add(id); setTimeout(() => { midOf(id); }, 0); }
  return false;
}
/** The card's plan for a craft (craftPlan on its table's errors; the middle level left out until it is made). */
export function cardPlan(id, dist, focal) {
  const e = lodErrors(id);
  if (!e) return null;
  return craftPlan(e, dist, focal, !midReady(id));
}
