// Terrain version 3's impacts and volcanoes (docs/terrain/landforms-plan.md stage 4): impact craters by size (simple bowls, complex craters with flat floors, central peaks and terraced walls,
// peak-ring and multi-ring basins; raised rims, ejecta, secondary chains, rays as card marks; degraded by age), the maria and lava plains that flood what is older, shield volcanoes with summit
// calderas, flow lobes and basal escarpments, stratovolcanoes with gullied flanks, cinder cone fields, calderas and broad volcanic rises.
//
// FEATURES. A world has a short list of its own (authored at Sol's true places, or placed by its geology: impact-sites.js), and its craters by the million live in CELLS: a size class is a level of
// the cube-face lattice (cubesphere.js, levels -3 and up: four cells a face's edge at -3), a cell holds one crater or none, its radius between 0.125 and 0.25 of the cell. Integers choose, floats
// place, as the scatter does. A sample visits the 3 x 3 cells round it in each class its grid carries (a crater of radius under two vertex spacings is left out: its mean is about nothing), so its
// cost does not grow with the world's crater count. Which features exist is worked out here only (the processor): the card gets each patch's own list, sorted (impactList, packImpacts), and
// evaluates the same profiles (gpu-terrain-impact-glsl.js, line for line).
//
// ORDER. Features are applied oldest first: a crater's inside wipes most of what older ones left there (its rim and ejecta add), a mare floods everything older under its level, a volcano buries
// what it stands on. Both twins sort by the same integer.
//
// Pure: no DOM.
import { gnoise, lhash } from './landforms.js';
import { faceDir, cellsNear, cellCenter, cellAreaM2, dirToFace, projectToFace, FACES, NARROWEST } from './cubesphere.js';

export const IMP = { crater: 1, mare: 2, shield: 3, strato: 4, cones: 5, caldera: 6, rise: 7 };
/** Features a patch's list holds at most, the texels of one, the rows the card's table has (one a patch of a pass), and a feature's numbers. */
export const MAX_IMP = 128, IMP_TEXELS = 5, IMP_ROWS = 64, IMP_P = 10;
/**
 * A class's smallest crater radius against its cell (the largest is twice it); a cell's crater reaches at most 2.4 x 1.04 of its radii, so under 0.64 of the cell: the 3 x 3 cells round a point hold
 * all. The coarsest class is level -3 (four cells a face's edge): a coarser one would reach past what a face's projection can find (cubesphere.js cellsNear); bigger basins are a world's own.
 */
export const CR_K = 0.125, CR_LMIN = -3, XE_PROC = 2.4;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const fr = Math.fround;
/** A number 0..1 of a cell (drylands.js's: the card's dRnd). */
export const rnd = (seed, i, j, k) => (lhash(i, j, k, seed) >>> 8) / 16777216;
/** A feature's k-th noise key. */
const ikey = (seed, k) => lhash(k, 0, 0, seed) | 0;
/** Gradient noise on a feature's own small coordinates (cells of 1), held to -1..1. */
const nz = (x, y, z, key) => { const v = gnoise(x, y, z, 0, key); return v < -1 ? -1 : v > 1 ? 1 : v; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** a laid on the ground at n, unit. */
export const tangentOf = (n, a) => { const d = a[0] * n[0] + a[1] * n[1] + a[2] * n[2]; return unit([a[0] - n[0] * d, a[1] - n[1] * d, a[2] - n[2] * d]); };

// ───────── a crater's numbers ─────────
/**
 * A crater's profile numbers from its radius R (m), its degradation a (0 fresh, 1 worn nearly away) and the world's transition diameter Dt (m: simple below, complex above, falling as gravity rises).
 * Real proportions (Pike's lunar fits, scaled by Dt): simple bowls about a fifth as deep as wide, a rim 0.036 D high; complex ones shallower with size, flat floored, with central peaks and terraces,
 * peak rings above about 9 Dt, outer ring scarps above about 25 Dt. o: { dM (rim to floor today, m), hrM, xe (ejecta's reach in radii), rays (0..1), xray } overrides for a real one.
 * Returns [depth, rim, floor share, peak, terraces, terrace share, peak ring, ring scarps, ejecta reach, rays + 2 floor(ray reach)].
 */
export function craterParams(R, a, Dt, o = {}) {
  const D = 2 * R, cx = smooth(Dt, 1.8 * Dt, D), big = smooth(10 * Dt, 30 * Dt, D);
  let d = mix(0.2 * D, 0.13 * Dt * (D / Dt) ** 0.3, cx), hr = Math.min(mix(0.036 * D, 0.036 * Dt * (D / Dt) ** 0.45, cx), 0.6 * d);
  d = o.dM ?? d * (1 - 0.75 * a ** 1.5 * (1 - 0.6 * big)); // (a basin keeps much of its depth)
  hr = o.hrM ?? hr * (1 - 0.85 * a);
  const xf = cx * (0.3 + 0.25 * smooth(2 * Dt, 8 * Dt, D));
  const hp = cx * d * 0.35 * (1 - smooth(5 * Dt, 12 * Dt, D)) * (1 - 0.75 * a);
  const terN = cx > 0.05 ? 3 + Math.floor(4 * smooth(Dt, 8 * Dt, D)) : 0, terA = cx * 0.85 * (1 - a);
  const ring = d * 0.3 * smooth(6 * Dt, 12 * Dt, D) * (1 - 0.6 * a), mr = d * 0.22 * smooth(18 * Dt, 30 * Dt, D) * (1 - 0.5 * a);
  const xe = o.xe ?? XE_PROC, rays = Math.min(0.999, o.rays ?? 0), xray = Math.floor(o.xray ?? (rays > 0 ? 4 + 30 * rays : 0));
  return [d, hr, xf, hp, terN, terA, ring, mr, xe, rays + 2 * xray];
}

/** How far a feature's height reaches (m): nothing of it is farther. */
function reachOf(F) {
  const R = F.R, p = F.p;
  switch (F.kind) {
    case IMP.crater: return R * p[8] * 1.04;
    case IMP.mare: return Math.max(R, p[1]) * 1.27;
    case IMP.shield: return R * (1 + p[5]) * 1.02;
    case IMP.rise: return R * (1 + p[1]) * 1.02;
    case IMP.strato: return R * 1.02;
    case IMP.cones: return R * 1.17;
    case IMP.caldera: return R * 1.6 * 1.06;
    default: return R;
  }
}
/** How far its marks reach (m): a young crater's rays run far past its ejecta. */
const markReachOf = (F) => (F.kind === IMP.crater ? Math.max(F.reach, F.R * Math.floor(F.p[9] / 2) * 1.02) : F.reach);

/**
 * A feature as both twins read it. kind (IMP), n (unit, body-fixed), e1 (a tangent there: its azimuth's zero; the east for an authored one), R (m), age (0 fresh .. 1 worn: the profile's), seed
 * (taken under 2^22), ord (the order it is applied in: smaller first, the older), p (its numbers, IMP_P), Rm the world's radius (m).
 */
export function makeFeat(kind, n, e1, R, age, seed, ord, p, Rm, name = '') {
  const P = new Array(IMP_P).fill(0);
  p.forEach((v, i) => { P[i] = fr(v); });
  const F = { kind, name, n, c: [n[0] * Rm, n[1] * Rm, n[2] * Rm], e1: tangentOf(n, e1), R: fr(R), age: fr(age), seed: seed % 4194304, ord, p: P }; // (a seed under 2^22: the card's float holds it and a half exactly)
  F.reach = reachOf(F); F.reachMark = markReachOf(F);
  return F;
}

// ───────── the craters in cells ─────────
/**
 * The cell craters' numbers for a world (impact-sites.js): { Rm, seed, p (the share of cells holding one at a face's middle), Dt (m), Lmin, Lmax (the classes: levels of the lattice), ageMul,
 * ageExp (a crater's degradation from its relative age), dm: how the density changes over the world ('flat', 'noise', 'mars'), ax (the world's axis, for 'mars'), keyD (the density noise's key) }.
 */
/** A class's cells along a face's edge (K), their size at a face's middle (m), its smallest crater (m). */
const KS = Array.from({ length: 32 }, (_, i) => 32 * 2 ** (i - 8));
export const classK = (L) => KS[L + 8];
export const classCell = (Rm, L) => (Rm * Math.PI) / 2 / classK(L);
/** The classes a grid of vertex spacing sM carries (their largest crater over two spacings), coarse to fine. */
export function classesFor(P, sM) {
  const out = [];
  if (!P || !(P.p > 0)) return out;
  for (let L = P.Lmin; L <= P.Lmax; L++) { const top = 2 * CR_K * classCell(P.Rm, L); if (top > 2 * sM && top > (P.rMin || 0)) out.push(L); } // (a thick air lets none of the small ones down)
  return out;
}
/** The density's change over the world at a crater's place (1 on average). */
function densAt(P, n) {
  if (P.dm === 'noise') return Math.max(0.25, Math.min(1.35, 0.8 + 0.7 * gnoise(n[0] * P.Rm, n[1] * P.Rm, n[2] * P.Rm, 21, P.keyD)));
  if (P.dm === 'mars') { const s = n[0] * P.ax[0] + n[1] * P.ax[1] + n[2] * P.ax[2]; return 0.3 + 0.9 * smooth(0.45, -0.1, s + 0.12 * gnoise(n[0] * P.Rm, n[1] * P.Rm, n[2] * P.Rm, 20, P.keyD)); } // (the northern lowlands young, the southern highlands old)
  return 1;
}
/** A crater's degradation from its relative age t (0 young .. 1 the oldest). */
export const degradeOf = (P, t) => clamp01((t * P.ageMul) ** P.ageExp);
/** The cells' craters made so far, a world's own table (open addressing on two integers: the class and face with ix, and iy; cleared when it fills). */
const TBITS = 19, TSIZE = 1 << TBITS, TMASK = TSIZE - 1;
const memo = new WeakMap();
function tableOf(P) {
  let T = memo.get(P);
  if (!T) memo.set(P, (T = { ka: new Int32Array(TSIZE).fill(-1), kb: new Int32Array(TSIZE), v: new Int32Array(TSIZE), feats: [], n: 0 }));
  return T;
}
/** The crater of a cell (level L, face f, ix, iy), made once and kept; null where the cell holds none. */
export function cellCrater(P, L, f, ix, iy) {
  const T = tableOf(P), a = ((L + 8) * 6 + f) * 1048576 + ix;
  let h = (Math.imul(a, 0x9e3779b1) ^ Math.imul(iy, 0x85ebca77)) >>> (32 - TBITS);
  for (;;) {
    const k = T.ka[h];
    if (k === -1) break;
    if (k === a && T.kb[h] === iy) { const v = T.v[h]; return v < 0 ? null : T.feats[v]; }
    h = (h + 1) & TMASK;
  }
  const c = makeCell(P, L, f, ix, iy);
  if (T.n > TSIZE * 0.6) { T.ka.fill(-1); T.feats.length = 0; T.n = 0; return c; } // (full: start again; this one is not kept)
  T.ka[h] = a; T.kb[h] = iy; T.n++;
  if (c) { T.v[h] = T.feats.length; T.feats.push(c); } else T.v[h] = -1;
  return c;
}
function makeCell(P, L, f, ix, iy) {
  const K = classK(L), s = (P.seed + 7919 * f + 104729 * (L + 8)) | 0, C = classCell(P.Rm, L);
  const u0 = rnd(s, ix, iy, 0);
  if (u0 >= 0.95) return null;
  const n = faceDir(f, cellCenter(K, ix) + ((rnd(s, ix, iy, 1) - 0.5) * 1.8) / K, cellCenter(K, iy) + ((rnd(s, ix, iy, 2) - 0.5) * 1.8) / K, [0, 0, 0]);
  const p = Math.min(0.95, (P.p * densAt(P, n) * cellAreaM2(P.Rm, K, ix, iy)) / (C * C));
  if (!(u0 < p)) return null;
  const R = CR_K * C * (1 - 0.75 * rnd(s, ix, iy, 3)) ** -0.5, ord = lhash(ix, iy, 99, s) >>> 8, t = 1 - ord / 16777216, a = degradeOf(P, t);
  const rays = a < 0.025 ? (1 - a / 0.025) * 0.7 : 0, xray = rays > 0 ? Math.min(4 + 30 * rays, (0.64 * C) / R) : 0;
  return makeFeat(IMP.crater, n, FACES[f][1], R, a, lhash(ix, iy, L + 8, s) >>> 8, ord, craterParams(R, a, P.Dt, { rays, xray: Math.max(xray, rays > 0 ? 2 : 0) }), P.Rm);
}

// ───────── the world's own features, by place ─────────
const IDX_K = 32, HUGE = 0.4;
/** Every cell of a class (or of the index) a reach of rM round n can touch: by the faces' projection, or all of them where it reaches too far for that. */
function cellsAround(n, Rm, K, rM, visit) {
  if (rM <= HUGE * Rm) return cellsNear(n, Rm, K, rM, visit);
  for (let f = 0; f < 6; f++) for (let y = 0; y < K; y++) for (let x = 0; x < K; x++) visit(f, x, y);
}
const indexOf = new WeakMap();
/** The world list's index: each feature in the level 0 lattice's cells (32 a face's edge) its marks reach. */
function impIndex(imp) {
  let I = indexOf.get(imp);
  if (I) return I;
  I = new Map();
  const put = (k, i) => { if (!I.has(k)) I.set(k, []); I.get(k).push(i); };
  imp.feats.forEach((F, i) => {
    if (F.reachMark > HUGE * imp.Rm) { for (let k = 0; k < 6 * IDX_K * IDX_K; k++) put(k, i); return; } // (a basin reaching past what a face's projection finds: in every cell)
    cellsNear(F.n, imp.Rm, IDX_K, F.reachMark, (f, x, y) => put((f * IDX_K + x) * IDX_K + y, i));
  });
  indexOf.set(imp, I);
  return I;
}
const byOrd = (a, b) => a.ord - b.ord || a.seed - b.seed || a.kind - b.kind;
/** Whether a feature is carried by a grid of spacing sM (a mare always; anything else over two spacings). */
const carried = (F, sM) => F.kind === IMP.mare || F.R > 2 * sM;
const SEEN = { stamp: 0, at: new Map() };

/**
 * The features whose height (or with marks: whose marks too) reaches the direction n (unit) on a grid of spacing sM (m), oldest first, into out. imp: the world's (terrain3.js impactsOf).
 */
export function impactsAt(imp, n, sM, marks = false, out = []) {
  out.length = 0;
  if (!imp) return out;
  const Rm = imp.Rm, px = n[0] * Rm, py = n[1] * Rm, pz = n[2] * Rm;
  if (imp.feats.length) {
    const { f, u, v } = dirToFace(n), i = Math.min(IDX_K - 1, Math.floor(((u + 1) / 2) * IDX_K)), j = Math.min(IDX_K - 1, Math.floor(((v + 1) / 2) * IDX_K));
    for (const k of impIndex(imp).get((f * IDX_K + i) * IDX_K + j) || []) { const F = imp.feats[k]; if (carried(F, sM) && within(F, px, py, pz, marks ? F.reachMark : F.reach)) out.push(F); }
  }
  const P = imp.cells, Ls = classesFor(P, sM);
  if (Ls.length) {
    // (the point on each face's plane, once: cubesphere.js cellsNear's projection; a class's cells round it are then 3 x 3, its craters reaching 0.64 of a cell at most)
    for (let fc = 0; fc < 6; fc++) {
      const q = projectToFace(n, fc);
      if (!q) continue;
      for (const L of Ls) {
        const K = classK(L), span = Math.ceil((0.64 * classCell(Rm, L)) / (NARROWEST * classCell(Rm, L)));
        const ic = Math.floor(((q.u + 1) / 2) * K), jc = Math.floor(((q.v + 1) / 2) * K);
        const i0 = Math.max(0, ic - span), i1 = Math.min(K - 1, ic + span), j0 = Math.max(0, jc - span), j1 = Math.min(K - 1, jc + span);
        for (let y = j0; y <= j1; y++) for (let x = i0; x <= i1; x++) {
          const F = cellCrater(P, L, fc, x, y);
          if (F && carried(F, sM) && within(F, px, py, pz, marks ? F.reachMark : F.reach)) out.push(F);
        }
      }
    }
  }
  return out.length > 1 ? out.sort(byOrd) : out;
}
/** Whether the point (m) is within r of a feature's middle (by the chord: never less than along the ground). */
function within(F, px, py, pz, r) { const dx = px - F.c[0], dy = py - F.c[1], dz = pz - F.c[2]; return dx * dx + dy * dy + dz * dz < r * r; }

/**
 * A patch's list for the card: every feature that reaches any of its samples (mid: its middle, m, body-fixed, float64; rho: how far its farthest sample is, m) on its grid of spacing sM, oldest
 * first. stats (optional) counts what did not fit.
 */
export function impactList(imp, mid, rho, sM, out = [], stats = null) {
  out.length = 0;
  if (!imp) return out;
  const Rm = imp.Rm, ml = Math.hypot(mid[0], mid[1], mid[2]), n = [mid[0] / ml, mid[1] / ml, mid[2] / ml];
  const near = (F, extra) => { const dx = mid[0] - F.c[0], dy = mid[1] - F.c[1], dz = mid[2] - F.c[2], r = F.reachMark + rho + extra; return dx * dx + dy * dy + dz * dz < r * r; };
  if (imp.feats.length) {
    const I = impIndex(imp), stamp = ++SEEN.stamp;
    cellsAround(n, Rm, IDX_K, rho, (f, x, y) => {
      for (const k of I.get((f * IDX_K + x) * IDX_K + y) || []) {
        if (SEEN.at.get(k) === stamp) continue;
        SEEN.at.set(k, stamp);
        const F = imp.feats[k];
        if (carried(F, sM) && near(F, 0)) out.push(F);
      }
    });
    if (SEEN.at.size > 100000) SEEN.at.clear();
  }
  const P = imp.cells;
  for (const L of classesFor(P, sM)) {
    const C = classCell(Rm, L);
    cellsAround(n, Rm, classK(L), rho + 0.64 * C, (f, x, y) => { const F = cellCrater(P, L, f, x, y); if (F && carried(F, sM) && near(F, 0)) out.push(F); });
  }
  out.sort(byOrd);
  if (out.length > MAX_IMP) { if (stats) stats.over = (stats.over || 0) + out.length - MAX_IMP; out.length = MAX_IMP; }
  if (stats) stats.max = Math.max(stats.max || 0, out.length);
  return out;
}

/** A list into the card's table, row `row` (IMP_TEXELS texels a feature): each feature's middle as an offset (m) from mid (the patch's middle). */
export function packImpacts(list, mid, data, row) {
  const o0 = row * MAX_IMP * IMP_TEXELS * 4;
  list.forEach((F, i) => {
    const o = o0 + i * IMP_TEXELS * 4, p = F.p;
    data[o] = F.c[0] - mid[0]; data[o + 1] = F.c[1] - mid[1]; data[o + 2] = F.c[2] - mid[2]; data[o + 3] = F.kind;
    data[o + 4] = F.e1[0]; data[o + 5] = F.e1[1]; data[o + 6] = F.e1[2]; data[o + 7] = F.R;
    data[o + 8] = F.age; data[o + 9] = F.seed; data[o + 10] = p[0]; data[o + 11] = p[1];
    data[o + 12] = p[2]; data[o + 13] = p[3]; data[o + 14] = p[4]; data[o + 15] = p[5];
    data[o + 16] = p[6]; data[o + 17] = p[7]; data[o + 18] = p[8]; data[o + 19] = p[9];
  });
  return list.length;
}

// ───────── the profiles (both twins) ─────────
/** How much of the landforms' ridges a feature's inside flattens (crater floors, volcanoes' bodies, maria): 0..1, the most of any. p: the sample (m); sp: the grid's spacing (a feature fades in with its band). */
export function impactMask(list, px, py, pz, Rm, sp) {
  let m = 0;
  for (const F of list) {
    const dx = px - F.c[0], dy = py - F.c[1], dz = pz - F.c[2], r = 2 * Rm * Math.asin(Math.min(1, Math.sqrt(dx * dx + dy * dy + dz * dz) / (2 * Rm)));
    if (r >= F.reach) continue;
    const x = r / F.R;
    let k = 0;
    if (F.kind === IMP.crater) k = (1 - smooth(0.6, 0.95, x)) * smooth(2000, 8000, F.R) * (1 - F.age) * (1 - smooth(200000, 600000, F.R)) * smooth(2 * sp, 4 * sp, F.R); // (a fresh crater's floor; an old basin keeps its hills)
    else if (F.kind === IMP.shield || F.kind === IMP.strato || F.kind === IMP.caldera) k = 0.8 * (1 - smooth(0.5, 1, x)) * smooth(2 * sp, 4 * sp, F.R);
    else if (F.kind === IMP.mare) k = 0.9 * (1 - smooth(0.8, 1, r / Math.max(F.R, F.p[1])));
    if (k > m) m = k;
  }
  return m;
}

/**
 * The young craters (degradation under 0.15) that keep the rivers off their bowls and rims at the sample (stage 5: they are younger than the rivers): the first four in the list's order, each one's
 * weight 0..1 (YOUNG.k) and radius (YOUNG.r). Returns how many.
 */
export const YOUNG = { k: [0, 0, 0, 0], r: [1, 1, 1, 1], n: 0 };
export function youngMask(list, px, py, pz, Rm) {
  let n = 0;
  YOUNG.k.fill(0); YOUNG.r.fill(1);
  for (const F of list) {
    if (n >= 4) break;
    if (F.kind !== IMP.crater || !(F.age < 0.15)) continue;
    const dx = px - F.c[0], dy = py - F.c[1], dz = pz - F.c[2], r = 2 * Rm * Math.asin(Math.min(1, Math.sqrt(dx * dx + dy * dy + dz * dz) / (2 * Rm))), k = (1 - smooth(1.2, 1.6, r / F.R)) * (1 - smooth(0.05, 0.15, F.age));
    if (k > 0) { YOUNG.k[n] = k; YOUNG.r[n] = F.R; n++; }
  }
  return (YOUNG.n = n);
}
const SEC_C = Array.from({ length: 9 }, (_, k) => Math.fround(Math.cos((k * 6.2831853) / 9))), SEC_S = Array.from({ length: 9 }, (_, k) => Math.fround(Math.sin((k * 6.2831853) / 9)));
const G = { r: 0, x: 0, cs: 1, sn: 0, lx: 0, ly: 0 };
/** The sample's place against a feature: r (m along the ground), x (r / R), cs, sn (the azimuth from e1 toward n x e1), lx, ly (m along e1 and n x e1). False out of reach. */
function geom(F, px, py, pz, Rm, reach) {
  const vx = px - F.c[0], vy = py - F.c[1], vz = pz - F.c[2], ch = Math.sqrt(vx * vx + vy * vy + vz * vz), r = 2 * Rm * Math.asin(Math.min(1, ch / (2 * Rm)));
  if (r >= reach) return false;
  const n = F.n, e = F.e1, vn = vx * n[0] + vy * n[1] + vz * n[2], wx = vx - n[0] * vn, wy = vy - n[1] * vn, wz = vz - n[2] * vn, wl = Math.sqrt(wx * wx + wy * wy + wz * wz);
  const e2x = n[1] * e[2] - n[2] * e[1], e2y = n[2] * e[0] - n[0] * e[2], e2z = n[0] * e[1] - n[1] * e[0];
  G.r = r; G.x = r / F.R;
  if (wl > 1e-3) { G.cs = (wx * e[0] + wy * e[1] + wz * e[2]) / wl; G.sn = (wx * e2x + wy * e2y + wz * e2z) / wl; } else { G.cs = 1; G.sn = 0; }
  G.lx = r * G.cs; G.ly = r * G.sn;
  return true;
}

// (a crater's noises at the sample, shared by both grids)
const N = new Float64Array(8);
function craterNoise(F, cs, sn, x, lx, ly) {
  const s = F.seed;
  N[0] = 0.6 * nz(cs * 3, sn * 3, 0.5, ikey(s, 1)) + 0.25 * nz(cs * 9, sn * 9, 1.5, ikey(s, 2)) + 0.15 * nz(cs * 21, sn * 21, 4.5, ikey(s, 8)); // the rim's scallops
  N[1] = nz(cs * 5, sn * 5, 2.5, ikey(s, 3)) + 0.7 * nz(cs * 13, sn * 13, 7.5, ikey(s, 9)); // the terraces' wander
  N[5] = nz(cs * 4, sn * 4, 9.5, ikey(s, 10)); // where the wall slumped in terraces, where it slid smooth
  N[2] = nz(lx / F.R * 9, ly / F.R * 9, 3.5, ikey(s, 4)); // the central peaks' cluster
  N[3] = nz(cs * 24, sn * 24, x * 2.5, ikey(s, 5)); // the ejecta's hummocks, streaked outward
  const ray = F.p[9] % 2;
  if (ray > 0) N[4] = smooth(0.12, 0.45, Math.abs(nz(cs * 9, sn * 9, 6.5, ikey(s, 6)))) * smooth(-0.35, 0.25, nz(cs * 9, sn * 9, 8.5 + x * 0.35, ikey(s, 7))); else N[4] = 0; // (rays: narrow where the noise stands far from nought, broken along their length)
}
/** A crater's height (m) at x (r / R) on a grid of spacing sp, and how much of the older relief its inside wipes (into K). */
const K = { k: 0, br: 0, dk: 0 };
function crater(F, x, cs, sn, sp, marks) {
  const p = F.p, R = F.R, a = F.age, d = p[0], hr = p[1], xf = p[2], terN = p[4], xe = p[8];
  const ff = smooth(2 * sp, 4 * sp, R);
  const xr = x / (1 + 0.035 * N[0]), soft = smooth(0.15, 0.85, a);
  let h;
  if (xr < 1) {
    const t = xf > 0 ? clamp01((xr - xf) / (1 - xf)) : xr;
    let s = t;
    const ta = terN > 0 ? p[5] * smooth(2 * sp, 5 * sp, ((1 - xf) * R) / terN) * smooth(-0.6, 0.3, N[5]) : 0;
    if (ta > 0) { const k = t * terN + 0.8 * N[1] * t * (1 - t) * terN * 0.5, fl = Math.floor(k); s = mix(t, (fl + smooth(0.3, 0.7, k - fl)) / terN, ta); }
    h = hr - d + d * Math.pow(Math.max(s, 0), 2 - 0.5 * smooth(0, 0.3, xf));
    if (p[3] > 0) { const xp = 0.17 * (1 + 0.25 * N[2]), u = xr / xp; if (u < 1) h += p[3] * smooth(1.5 * sp, 4 * sp, xp * R) * Math.pow(1 - u, 1.4) * (0.8 + 0.2 * N[2]); }
    if (p[6] > 0) h += p[6] * Math.exp(-(((xr - 0.5) / 0.06) ** 2)) * (0.6 + 0.25 * N[1]);
  } else h = (hr / (xr * xr * xr)) * (1 - smooth(0.55 * xe, xe, xr)) * (1 + 0.35 * N[3] * (1 - a) * smooth(1, 1.4, xr) * smooth(2 * sp, 6 * sp, R * 0.25));
  if (p[7] > 0) h -= p[7] * (2 - smooth(1.41, 1.49, xr) - smooth(1.96, 2.04, xr)); // (the outer rings: scarps facing in)
  if (soft > 0) h = mix(h, (hr - d) * (1 - smooth(0, 1.1, xr)) + hr * Math.exp(-(((xr - 1) / 0.32) ** 2)) * (1 - smooth(0.55 * xe, xe, xr)), soft);
  // secondary chains: pits in rows out from a big young crater (nine rows; their ways from a table both twins share)
  if (R > 4000 && a < 0.3 && xr > 1.5 && xr < xe) {
    const sec = Math.floor((Math.atan2(sn, cs) / 6.2831853) * 9 + 0.5), sk = sec < 0 ? sec + 9 : sec, c = SEC_C[sk], sk2 = SEC_S[sk];
    const along = xr * (cs * c + sn * sk2), lat = xr * (sn * c - cs * sk2), j0 = Math.floor((along - 1.5) / 0.22 + 0.25) - 1; // (a pit reaches half a step either way of its middle, which lies in the middle half of its step)
    for (let j = j0; j <= j0 + 1; j++) {
      const q = (sec + 64) * 1024 + j + 512;
      if (rnd(F.seed, q, 1, 0) > 0.75) continue;
      const rho = 0.045 + 0.04 * rnd(F.seed, q, 1, 1), sa = 1.5 + (j + 0.5 + 0.5 * (rnd(F.seed, q, 1, 2) - 0.5)) * 0.22, so = (rnd(F.seed, q, 1, 3) - 0.5) * 0.12 * sa;
      const dd = Math.hypot(along - sa, lat - so) / rho;
      if (dd < 1.3) h += 0.25 * rho * R * (1 - a / 0.3) * smooth(2 * sp, 4 * sp, rho * R) * (dd < 1 ? dd * dd - 0.85 : 0.15 * (1 - smooth(1, 1.3, dd))) * (1 - smooth(0.7 * xe, xe, xr));
    }
  }
  K.k = 0.92 * (1 - smooth(0.8, 1.02, xr)) * (1 - 0.6 * a) * ff;
  if (marks) {
    const ray = p[9] % 2, xray = Math.floor(p[9] / 2), fresh = 1 - smooth(0.02, 0.15, a);
    K.br = Math.max(fresh * 0.55 * (1 - smooth(1.0, 2.2, xr)), ray > 0 ? ray * N[4] * smooth(0.8, 1.2, xr) * (1 - smooth(1.2, xray, xr)) : 0) * smooth(sp, 3 * sp, R);
    K.dk = 0;
  }
  return h * ff;
}
function shieldNoise(F, cs, sn, x) {
  const s = F.seed;
  N[0] = 0.7 * nz(cs * 2.5, sn * 2.5, 1.1, ikey(s, 1)) + 0.3 * nz(cs * 7, sn * 7, 2.2, ikey(s, 2)); // flow lobes
  N[1] = nz(cs * 30, sn * 30, x * 1.5, ikey(s, 3)); // flows
  N[2] = nz(cs * 12, sn * 12, x * 2.5 + 5, ikey(s, 4)); // lava channels
}
function shield(F, x, sp, marks) {
  const p = F.p, R = F.R, H = p[0], xc = p[1], dc = p[2], Hs = p[3], xs = p[4];
  const ff = smooth(2 * sp, 4 * sp, R), xl = x / (1 + p[5] * N[0]);
  let h = 0;
  if (xl < 1) {
    const q = 1 - xl * xl;
    h = H * q * Math.sqrt(q);
    if (p[6] > 0) h += H * p[6] * (0.4 - Math.abs(N[1])) * 4 * xl * (1 - xl) * smooth(2 * sp, 6 * sp, R * xl * 0.05);
  }
  if (Hs > 0) h += Hs * (1 - smooth(xs - Math.max(Hs / (0.58 * R), (1.4 * sp) / R), xs, xl));
  if (xc > 0) {
    const wc = Math.max(0.12 * xc, (1.4 * sp) / R), qc = 1 - xc * xc, floorH = H * qc * Math.sqrt(qc) + Hs - dc, k = 1 - smooth(xc - wc, xc, x);
    h += (Math.min(floorH, h) - h) * k;
  }
  K.k = 0.85 * (1 - smooth(0.6, 1, xl)) * ff;
  if (marks) { K.br = 0; K.dk = xl < 1 ? p[7] * (1 - smooth(0, 0.07, Math.abs(N[2]))) * 4 * xl * (1 - xl) : 0; }
  return h * ff;
}
function stratoNoise(F, cs, sn, x) { N[0] = nz(cs * 26, sn * 26, x * 4, ikey(F.seed, 1)); N[1] = nz(cs * 11, sn * 11, x * 3 + 7, ikey(F.seed, 2)); }
function strato(F, x, cs, sn, sp, marks) {
  const p = F.p, R = F.R, H = p[0], xk = p[1], dk = p[2], e = p[6];
  const ff = smooth(2 * sp, 4 * sp, R);
  let h = 0;
  if (x < 1) {
    h = H * Math.pow(1 - x, e);
    if (p[3] > 0) h *= 1 - p[3] * (1 - smooth(0, 0.35, Math.abs(N[0]))) * 4 * x * (1 - x) * smooth(2 * sp, 6 * sp, x * R * 0.1);
    if (xk > 0) { const rim = H * Math.pow(1 - xk, e), u = x / xk; h += (rim - dk * (1 - Math.min(1, u * u)) - h) * (1 - smooth(0.85 * xk, xk, x)); }
    if (p[4] > -5) h -= smooth(0.8, 0.95, cs * p[8] + sn * p[9]) * p[5] * H * (1 - smooth(0, 0.6, x)); // (a breached crater, a sector blown out: p[8], p[9] its way)
  }
  K.k = 0.85 * (1 - smooth(0.6, 1, x)) * ff;
  if (marks) { K.br = 0; K.dk = x < 1 ? p[7] * (1 - smooth(0, 0.1, Math.abs(N[1]))) * 4 * x * (1 - x) : 0; }
  return Math.max(0, h) * ff;
}
function cones(F, x, cs, sn, lx, ly, sp, marks) {
  const p = F.p, lam = p[0], dens = p[1], Hm = p[2], seed = F.seed;
  const fw = 1 - smooth(0.75, 1, x / (1 + 0.15 * nz(cs * 3, sn * 3, 4.4, ikey(seed, 1))));
  let v = 0;
  if (fw > 0) {
    const i0 = Math.floor(lx / lam), j0 = Math.floor(ly / lam);
    for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
      if (rnd(seed, i, j, 0) >= dens) continue;
      const rb = lam * (0.12 + 0.2 * rnd(seed, i, j, 3)), H = Math.min(Hm * (0.4 + 0.6 * rnd(seed, i, j, 4)), 0.38 * rb);
      const dx = lx - (i + 0.2 + 0.6 * rnd(seed, i, j, 1)) * lam, dy = ly - (j + 0.2 + 0.6 * rnd(seed, i, j, 2)) * lam, xx = Math.sqrt(dx * dx + dy * dy) / rb;
      if (xx >= 1) continue;
      const xt = 0.38;
      let z = H * smooth(0, 1, (1 - xx) / (1 - xt));
      if (xx < xt) z = H - 0.3 * H * (1 - (xx / xt) ** 2);
      v = Math.max(v, z * smooth(2 * sp, 4 * sp, rb));
    }
  }
  K.k = 0;
  if (marks) { K.br = 0; K.dk = p[3] * smooth(0, 8, v) * fw; }
  return v * fw;
}
function caldera(F, x, cs, sn, sp, marks) {
  const p = F.p, R = F.R, ff = smooth(2 * sp, 4 * sp, R), xr = x / (1 + 0.05 * nz(cs * 4, sn * 4, 9.9, ikey(F.seed, 1)));
  let h = p[3] * Math.exp(-(((xr - 1) / 0.12) ** 2)) * (1 - smooth(1.3, 1.6, xr));
  if (xr < 1) {
    h -= p[0] * (1 - smooth(1 - Math.max(p[1], (1.4 * sp) / R), 1, xr));
    if (xr < 0.45) { const q = 1 - (xr / 0.45) ** 2; h += p[0] * p[2] * q * q; }
  }
  K.k = 0.9 * (1 - smooth(0.85, 1, xr)) * ff;
  if (marks) { K.br = 0; K.dk = p[4] * (1 - smooth(0.9, 1, xr)); }
  return h * ff;
}
function rise(F, x, cs, sn, sp, marks) {
  const p = F.p, xl = x / (1 + p[1] * (0.7 * nz(cs * 2, sn * 2, 1.7, ikey(F.seed, 1)) + 0.3 * nz(cs * 5, sn * 5, 2.7, ikey(F.seed, 2))));
  K.k = 0;
  if (marks) { K.br = 0; K.dk = 0; }
  if (xl >= 1) return 0;
  const q = 1 - xl * xl;
  return p[0] * q * q * smooth(2 * sp, 4 * sp, F.R);
}
/** A mare at the sample: its weight and the level it floods to on each grid (MARE). */
const MARE = { w: 0, t0: 0, t1: 0 };
function mare(F, lx, ly, cs, sn, sp) {
  const p = F.p, X = lx / F.R, Y = ly / p[1], s = F.seed;
  const rr = Math.sqrt(X * X + Y * Y) * (1 + 0.14 * nz(cs * 3, sn * 3, 6.6, ikey(s, 1)) + 0.06 * nz(X * 6, Y * 6, 8.8, ikey(s, 2)));
  MARE.w = 1 - smooth(0.82, 1, rr);
  // wrinkle ridges: low, long and winding
  const rid = p[2] > 0 ? (1 - smooth(0, 0.1, Math.abs(nz(lx / 16000, ly / 16000, 3.3, ikey(s, 3))))) * p[2] : 0;
  MARE.t0 = p[0] + rid * smooth(2 * sp, 6 * sp, 1200);
  MARE.t1 = p[0] + rid * smooth(4 * sp, 12 * sp, 1200);
}

const OUT = { h0: 0, h1: 0, br: 0, dk: 0 };
/** Features a sample keeps apart (each one's share, so a younger one can wipe the older ones of its own size and smaller); past these they are summed and kept. */
export const MAX_KEEP = 32;
const KD0 = new Float64Array(MAX_KEEP), KD1 = new Float64Array(MAX_KEEP), KR = new Float64Array(MAX_KEEP);
/** How much of an older feature of radius Ro a younger one of radius R wipes, of its own wipe: all of what is up to twice its size, none of what is four times it (a small crater does not dig the hole of a basin's whole relief). */
const wipeOf = (Ro, R) => smooth(4, 2, Ro / R);
/**
 * The features of list (oldest first) at the sample p (m, on the sea-level sphere), on top of the ground hb0 (m: on the grid of spacing sp) and hb1 (the parent's, 2 sp). Returns { h0, h1 (what
 * they add, m), br, dk (the card's marks: bright, dark, 0..1) }. marks: work the marks out too. A younger feature's inside wipes what older ones of its size and smaller left there (K.k: its wipe);
 * a mare fills to its level over all of it, and counts as its own size.
 */
export function applyImpacts(list, px, py, pz, Rm, sp, hb0, hb1, marks = false, out = OUT) {
  let n = 0, s0 = 0, s1 = 0, f0 = 0, f1 = 0, br = 0, dk = 0; // (n kept apart; s0, s1 their sums; f0, f1 the rest's)
  const keep = (d0, d1, R) => { if (n < MAX_KEEP) { KD0[n] = d0; KD1[n] = d1; KR[n] = R; n++; } else { f0 += d0; f1 += d1; } s0 += d0; s1 += d1; };
  for (const F of list) {
    if (!geom(F, px, py, pz, Rm, marks ? F.reachMark : F.reach)) continue;
    const { x, cs, sn, lx, ly } = G;
    if (F.kind === IMP.mare) {
      if (G.r >= F.reach) continue;
      mare(F, lx, ly, cs, sn, sp);
      if (marks) dk = Math.max(dk, MARE.w * smooth(-20, 20, MARE.t0 - (hb0 + s0)) * F.p[3]);
      keep(MARE.w * Math.max(0, MARE.t0 - (hb0 + s0)), MARE.w * Math.max(0, MARE.t1 - (hb1 + s1)), Math.max(F.R, F.p[1]));
      continue;
    }
    // (the parent's grid first, its fade at twice the spacing; then this grid's, with the marks)
    let d0, d1, k0, k1;
    switch (F.kind) {
      case IMP.crater: craterNoise(F, cs, sn, x, lx, ly); d1 = crater(F, x, cs, sn, 2 * sp, false); k1 = K.k; d0 = crater(F, x, cs, sn, sp, marks); break;
      case IMP.shield: shieldNoise(F, cs, sn, x); d1 = shield(F, x, 2 * sp, false); k1 = K.k; d0 = shield(F, x, sp, marks); break;
      case IMP.strato: stratoNoise(F, cs, sn, x); d1 = strato(F, x, cs, sn, 2 * sp, false); k1 = K.k; d0 = strato(F, x, cs, sn, sp, marks); break;
      case IMP.cones: d1 = cones(F, x, cs, sn, lx, ly, 2 * sp, false); k1 = K.k; d0 = cones(F, x, cs, sn, lx, ly, sp, marks); break;
      case IMP.caldera: d1 = caldera(F, x, cs, sn, 2 * sp, false); k1 = K.k; d0 = caldera(F, x, cs, sn, sp, marks); break;
      case IMP.rise: d1 = rise(F, x, cs, sn, 2 * sp, false); k1 = K.k; d0 = rise(F, x, cs, sn, sp, marks); break;
      default: continue;
    }
    k0 = K.k;
    const br0 = K.br, dk0 = K.dk;
    if (G.r < F.reach) {
      if (k0 > 0 || k1 > 0) {
        s0 = f0; s1 = f1;
        for (let j = 0; j < n; j++) { const w = wipeOf(KR[j], F.R); KD0[j] *= 1 - k0 * w; KD1[j] *= 1 - k1 * w; s0 += KD0[j]; s1 += KD1[j]; }
      }
      keep(d0, d1, F.R);
    }
    if (marks) { if (br0 > br) br = br0; if (dk0 > dk) dk = dk0; }
  }
  const c0 = s0, c1 = s1;
  out.h0 = c0; out.h1 = c1; out.br = br; out.dk = dk;
  return out;
}
