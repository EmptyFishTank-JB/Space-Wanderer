// The rocks of a ring round the eye (docs/ring-rocks/README.md): a field streamed in shells, each shell a range of sizes laid out in columns through the ring's
// layer, so the near pebbles and boulders, the house-sized rocks a few km off and the mountain-sized bodies tens of km away are all there, each in the size
// range a pixel can show at its distance. A column's rocks are made once from its seed (the same rocks are always in the same places) and kept while the eye
// is near; the frame takes only the ones whose size is over a pixel and a bit (fading in by a screen-door dither between 1.2 and 2.4 px, so none pops in),
// within the view, each in the level of detail its size on the screen asks for (ring-rock-shapes.js err, rock-pool.js lodPlan: a crossfade band, no popping).
//
// The sizes follow a broken power law, as the real rings' particles and the asteroid belts do: the number larger than D falls as D^-q, q about 2.2 below 16 m
// (Saturn's ring particles from centimeters to meters: q 2 to 2.5) and 3.2 above (the large ones are rare: the propeller moonlets of Saturn's A ring are a few
// hundred meters, the belt's big bodies follow Dohnanyi's collisional cascade, q 2.5, steepened at the bottom of the rubble piles' range). Areal densities (per
// km2 of the ring's column at full density, so a thin ring is a dense layer and a thick one a looser cloud) are pressed so a frame holds a few thousand rocks: what
// the pixels cannot show of the rest is the sheet and its haze. Small rocks spin fast and big ones slowly (the spin barrier). Shapes by size: shards and potatoes
// among the small fragments, rubble piles and contact binaries among the big bodies.
//
// On ring version 2 (ring-version.js) the bodies 20 m and up are the solid rocks (fieldSolidsNear: rocksNear's records), so what is drawn is what is knocked
// into and mined. Pure: no DOM.
import { ringBandAt, ringGapAt, ringletK, ringProfile } from '../render/celestial.js';
import { strHash } from '../render/gfx.js';
import { phash } from './rock-pool.js';
import { SHAPES, LOD_N, KIND_IDS, kindOf } from './ring-rock-shapes.js';
import { cardGeom, ringThickKm } from './ring-structure.js';
import { ringMix, rockLookInto, tempOf } from './ring-matter.js';
import { INTENSITY, fieldSites } from './rings.js';

/** The picture's focal length the reach is reckoned at (1X, px): a rock is drawn out to where it is FADE_PX[0] px across, at the 1X picture. */
export const FOCAL_REF = 230;
/** Below FADE_PX[0] px a rock is gone, by FADE_PX[1] it is whole (a screen door between). */
export const FADE_PX = [1.2, 2.4];
/** The most rows a frame draws (a rock in a crossfade is two). */
export const MAX_ROWS = 6000;
/** The smallest body (m across) that is solid on ring version 2. */
export const SOLID_D = 20;
/** The broken power law's knee (m) and slopes, and its areal density: bodies larger than the knee per km2 of the ring's column at full density. */
export const LAW = { knee: 16, qSmall: 2.2, qBig: 3.2, perKm2: 31 };
/** The rows an octave of sizes may give a frame at most (the field is the true law where it gives fewer: the big bodies; the small octaves are thinned to it). */
export const OCTAVE_ROWS = 170;
/** The ms a frame may spend making columns (the nearest shells first: the rest the next frames, fading in as they come). */
export const MAKE_MS = 1.5;
/** How long (s) a column's rocks take to fade in once it is made (a column made late, as the eye arrives, comes in by a screen door, never at once). */
export const BORN_S = 0.6;

/** How far (km) a rock of D m across is drawn: where it is FADE_PX[0] px at the 1X picture. */
export const reachKm = (D) => (D * FOCAL_REF) / FADE_PX[0] / 1000;
/**
 * The shells: an octave of sizes each (0.5 to 2,048 m across), the column size (km: a quarter of the octave's reach), its column density (rocks per km2 at full
 * density): the true law's, or where that would give more than OCTAVE_ROWS a frame, that (the share of the view a frame takes of the reach's disc, a quarter).
 */
export const SHELLS = Array.from({ length: 12 }, (_, s) => {
  const dMin = 0.5 * 2 ** s, dMax = dMin * 2, reach = reachKm(dMax), rMid = reachKm(dMin * 1.41);
  const law = LAW.perKm2 * (cumAbove(dMin) - cumAbove(dMax)), cap = OCTAVE_ROWS / (0.25 * Math.PI * rMid * rMid);
  return { id: s, dMin, dMax, C: reach / 4, n: Math.min(law, cap), law, thinned: law > cap };
});
/** The share of rocks larger than D (m), unnormalized (the broken power law's cumulative). */
export function cumAbove(D) {
  const { knee, qSmall, qBig } = LAW;
  return D >= knee ? Math.pow(D / knee, -qBig) : Math.pow(D / knee, -qSmall);
}
/** The size (m) at a share u (0..1) between a and b of the law (inverse of cumAbove): u 0 is a, 1 is b. */
export function sizeAt(u, a, b) {
  const ca = cumAbove(a), cb = cumAbove(b), c = ca - u * (ca - cb), { knee, qSmall, qBig } = LAW;
  return c <= 1 ? knee * Math.pow(c, -1 / qBig) : knee * Math.pow(c, -1 / qSmall);
}

/**
 * How thick a ring's rocks are rr km from its world, as the card draws the ring (its structure: a generated ring's made table, Sol's bands, Mavis 1102's
 * ringlets), 0..1. A belt's cluster: its own density.
 */
export function structDensity(ring, rr) {
  if (ring.density) return ring.density(rr);
  const R = ring.body.R, x = rr / R, G = ring.cardG || (ring.cardG = cardGeom(ring.geom));
  if (x <= G.inner || x >= G.outer) return 0;
  const b = ringBandAt(G, x);
  const k = b && !ringGapAt(G, x) ? b.rock : 0;
  return k * ringletK(G, x) * Math.min(1, (x - G.inner) / 0.01, (G.outer - x) / 0.01);
}
/** The ring's color rr km out (its band's), for the rocks' tint. */
export function structTint(ring, rr) {
  if (ring.density) return ring.tint;
  const G = ring.cardG || (ring.cardG = cardGeom(ring.geom)), b = ringBandAt(G, rr / ring.body.R);
  return b ? b.tint : ring.tint;
}
void ringProfile;

const SHAPE_BY_KIND = (() => { const out = Object.fromEntries(Object.keys(KIND_IDS).map((k) => [k, []])); for (let i = 0; i < SHAPES; i++) out[kindOf(i)].push(i); return out; })();
/** A shape for a rock D m across (u, v: hashes): the small ones shards and potatoes, the big ones rubble piles and contact binaries more often. */
export function shapeFor(D, u, v) {
  const big = Math.max(0, Math.min(1, Math.log(D / 30) / Math.log(30))); // (0 at 30 m and under, 1 from 900 m)
  const w = { potato: 0.4 - 0.1 * big, elongated: 0.15, binary: 0.04 + 0.2 * big, shard: 0.3 * (1 - big), rubble: 0.11 + 0.35 * big };
  const tot = Object.values(w).reduce((a, b) => a + b, 0);
  let a = 0, kind = 'potato';
  for (const [k, x] of Object.entries(w)) { a += x / tot; if (u < a) { kind = k; break; } }
  const L = SHAPE_BY_KIND[kind];
  return L[Math.min(L.length - 1, Math.floor(v * L.length))];
}

/** A rock's record in a column (Float64Array, STRIDE numbers): ring-local x, y, z (km), D (m), shape, material, r, g, b (albedo 0..1), frost, spin axis (x, y, z), phase, rate (rad/s), ore, n (its number in the column). */
export const STRIDE = 17;
export const F = { X: 0, Y: 1, Z: 2, D: 3, SHAPE: 4, MAT: 5, R: 6, G: 7, B: 8, FROST: 9, AX: 10, AY: 11, AZ: 12, PHASE: 13, RATE: 14, ORE: 15, N: 16 };

/** The field's state for a ring: its columns (made once, kept while near), its mix and thickness. One a ring (kept on the ring's body). */
export function fieldOf(ring, scene) {
  const body = ring.body;
  let S = body._ringField;
  if (!S || S.ringId !== (ring.id || body.id)) {
    const thick = ringThickKm(ring), T = tempOf(body, scene);
    S = body._ringField = { clock: 0, ringId: ring.id || body.id, h: strHash(`ringfield:${ring.id || body.id}`), cols: new Map(), thick, mix: ringMix(ring, scene), cold: Math.max(0, Math.min(1, (190 - T) / 70)), frame: 0, made: 0, sites: fieldSites(scene || ring.scene, ring) };
  }
  return S;
}

/** The sites' density boost at ring-local (x, y): 1, or up to 1 + the site's rocks within 25 km of one (rings.js rocksNear's). */
function siteBoost(sites, x, y) {
  let b = 1;
  for (const s of sites) { const d = Math.hypot(s.local[0] - x, s.local[1] - y); if (d < 25) b = Math.max(b, 1 + INTENSITY[s.intensity].rocks * (1 - d / 25)); }
  return b;
}

/** A column's key: exact for any column within 8.4 million columns of the world's middle (400,000 km at the smallest shell's 48 m). */
export const colKey = (s, i, j) => (s * 16777216 + (i + 8388608)) * 16777216 + (j + 8388608);
/**
 * Column (i, j) of shell s: { rocks (a Float64Array of STRIDE numbers a rock), born (the field's clock when it was made), used }, made from the seed; null where
 * it is not made yet and make is false (the frame's making budget is spent). sites: the ring's resource sites (thicker round them).
 */
export function columnOf(ring, S, s, i, j, make = true) {
  const key = colKey(s, i, j);
  let c = S.cols.get(key);
  if (c) { c.used = S.frame; return c; }
  if (!make) return null;
  const sh = SHELLS[s], C = sh.C, cx = (i + 0.5) * C, cy = (j + 0.5) * C, rr = Math.hypot(cx, cy);
  const dens = structDensity(ring, rr) * siteBoost(S.sites, cx, cy);
  const h = (S.h ^ Math.imul(s + 1, 0x9e3779b9)) | 0, H = (k) => phash(i, j, h, k);
  const lam = dens * sh.n * C * C, n = dens <= 0.01 ? 0 : Math.floor(lam + H(0));
  const rocks = new Float64Array(n * STRIDE), half = S.thick / 2, tint = n ? structTint(ring, rr) : null, LK = S.lk || (S.lk = new Float64Array(5));
  for (let k = 0; k < n; k++) {
    const o = k * STRIDE, q = k * 23 + 1;
    const x = (i + H(q)) * C, y = (j + H(q + 1)) * C, D = sizeAt(H(q + 2), sh.dMin, sh.dMax);
    // its height in the layer: about a gaussian across it (two hashes' sum), the big bodies nearer the middle (they are stirred less)
    const g = (H(q + 3) + H(q + 4) + H(q + 5) - 1.5) / 1.5, mid = 1 / (1 + (D / 1000) / Math.max(0.02, S.thick));
    const z = g * half * mid;
    rockLookInto(LK, 0, S.mix, tint, (h ^ Math.imul(k + 1, 2654435761) ^ Math.imul(i, 40503) ^ Math.imul(j, 9973)) >>> 0, S.cold);
    const az = 2 * H(q + 7) - 1, aa = H(q + 8) * Math.PI * 2, as = Math.sqrt(1 - az * az);
    rocks[o + F.X] = x; rocks[o + F.Y] = y; rocks[o + F.Z] = z; rocks[o + F.D] = D;
    rocks[o + F.SHAPE] = shapeFor(D, H(q + 9), H(q + 10)); rocks[o + F.MAT] = LK[0];
    rocks[o + F.R] = LK[1]; rocks[o + F.G] = LK[2]; rocks[o + F.B] = LK[3]; rocks[o + F.FROST] = LK[4];
    rocks[o + F.AX] = as * Math.cos(aa); rocks[o + F.AY] = as * Math.sin(aa); rocks[o + F.AZ] = az;
    rocks[o + F.PHASE] = H(q + 11) * Math.PI * 2;
    // the spin: a period of tens of seconds for a pebble to hours for a mountain, either way round
    rocks[o + F.RATE] = (H(q + 12) < 0.5 ? -1 : 1) * (0.05 + 0.25 * H(q + 13)) / Math.sqrt(Math.max(1, D));
    rocks[o + F.ORE] = H(q + 14); rocks[o + F.N] = k;
  }
  c = { rocks, used: S.frame, born: S.clock };
  S.cols.set(key, c);
  S.made++;
  return c;
}
/** Columns not used for a while let go (the eye has moved on). */
function prune(S) {
  if (S.cols.size < 4000) return;
  for (const [k, c] of S.cols) if (S.frame - c.used > 120) S.cols.delete(k);
}

/**
 * The frame's rocks: every rock of the field round the eye whose size on the screen is over FADE_PX[0], within the view. ring: rings.js ringOf's record (or a
 * cluster's); L: the eye in the ring's frame ({ x, y, z } km: rings.js ringLocal); view: { f, r, u (the camera's axes, world), focal (px of the real picture),
 * W, H, t (s) }; shapes: the pool's (for each LOD's err). Returns { rows: [{ rel (m, world axes from the eye), D, shape, mat, c, frost, axis, ang, fade, lod,
 * px, z (height over the middle, in half-thicknesses) }] sorted into runs by LOD, runs: [{ lod, first, count }], lods: [count by LOD], fading, culled }.
 */
export function planField(ring, S, L, view, shapes, o = {}) {
  S.frame++;
  S.clock = view.t || 0;
  const e1 = ring.e1, e2 = ring.e2, ax = ring.axis, f = view.f, r = view.r, u = view.u, focal = view.focal, t = view.t || 0;
  const tx = (view.W / 2) / focal * 1.15 + 0.05, ty = (view.H / 2) / focal * 1.15 + 0.05; // (the view's half-width and height as slopes, a margin for a rock's size)
  const by = LOD_N.map(() => []);
  let fading = 0, seen = 0, made = 0, waiting = 0;
  const half = S.thick / 2, clock = o.clock || (() => performance.now()), until = clock() + (o.makeMs ?? MAKE_MS);
  // (the eye's forward axis in the ring's frame: a column wholly behind the eye is passed over)
  const fl = [f[0] * e1[0] + f[1] * e1[1] + f[2] * e1[2], f[0] * e2[0] + f[1] * e2[1] + f[2] * e2[2], f[0] * ax[0] + f[1] * ax[1] + f[2] * ax[2]];
  for (let s = 0; s < SHELLS.length; s++) {
    const sh = SHELLS[s], reach = reachKm(sh.dMax), C = sh.C;
    if (Math.abs(L.z) > reach + half + sh.dMax / 1000) continue;
    const i0 = Math.floor((L.x - reach) / C), i1 = Math.floor((L.x + reach) / C), j0 = Math.floor((L.y - reach) / C), j1 = Math.floor((L.y + reach) / C);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      // (a column wholly past the reach, or wholly behind the eye: skipped before it is made)
      const ccx = (i + 0.5) * C - L.x, ccy = (j + 0.5) * C - L.y, dx = Math.max(0, Math.abs(ccx) - C / 2), dy = Math.max(0, Math.abs(ccy) - C / 2);
      if (dx * dx + dy * dy > reach * reach) continue;
      if (ccx * fl[0] + ccy * fl[1] - L.z * fl[2] < -(C * 0.71 + half + sh.dMax / 1000)) continue;
      let col = columnOf(ring, S, s, i, j, false);
      if (!col) { if (made === 0 || clock() < until) { col = columnOf(ring, S, s, i, j, true); made++; } else { waiting++; continue; } }
      const R = col.rocks, age = (t - col.born) / BORN_S, bornK = col.born === 0 && S.frame <= 2 ? 1 : Math.min(1, Math.max(0, age)); // (the first frame's columns, made ahead, are whole at once)
      if (bornK <= 0 && R.length) continue;
      for (let k = 0; k < R.length; k += STRIDE) {
        const D = R[k + F.D], lx = R[k + F.X] - L.x, ly = R[k + F.Y] - L.y, lz = R[k + F.Z] - L.z;
        const d2 = lx * lx + ly * ly + lz * lz, rk = reachKm(D);
        if (d2 > rk * rk) continue;
        // into the world's axes, meters from the eye
        const wx = (e1[0] * lx + e2[0] * ly + ax[0] * lz) * 1000, wy = (e1[1] * lx + e2[1] * ly + ax[1] * lz) * 1000, wz = (e1[2] * lx + e2[2] * ly + ax[2] * lz) * 1000;
        const zc = wx * f[0] + wy * f[1] + wz * f[2], rad = D / 2;
        if (zc < -rad) continue;
        const zz = Math.max(zc, 0.01), xc = wx * r[0] + wy * r[1] + wz * r[2], yc = wx * u[0] + wy * u[1] + wz * u[2];
        if (Math.abs(xc) - rad > zz * tx || Math.abs(yc) - rad > zz * ty) continue;
        seen++;
        const dist = Math.sqrt(d2) * 1000, px = (D * focal) / Math.max(1, dist), pxRef = (D * FOCAL_REF) / Math.max(1, dist);
        // the small end: a screen door from FADE_PX[0] to FADE_PX[1] (at the 1X picture's size: the same rocks at every scale), and a column's own fade in
        const sz = Math.min(1, Math.max(0, (pxRef - FADE_PX[0]) / (FADE_PX[1] - FADE_PX[0]))) * bornK;
        if (sz <= 0) continue;
        const Sh = shapes[R[k + F.SHAPE]], p = lodPlanR(Sh.err, rad, dist, focal);
        const row = { rel: [wx, wy, wz], D, shape: R[k + F.SHAPE], mat: R[k + F.MAT], c: [R[k + F.R], R[k + F.G], R[k + F.B]], frost: R[k + F.FROST], axis: [R[k + F.AX], R[k + F.AY], R[k + F.AZ]], ang: R[k + F.PHASE] + R[k + F.RATE] * t, fade: 0, px, z: half > 0 ? R[k + F.Z] / half : 0, ore: R[k + F.ORE] };
        if (sz < 1) { row.fade = sz; row.lod = p.other ?? p.lod; by[row.lod].push(row); } // (fading in, it is small: the coarser LOD alone, its share of the screen door)
        else if (p.other == null) { row.lod = p.lod; by[p.lod].push(row); }
        else { by[p.lod].push({ ...row, lod: p.lod, fade: p.t }); by[p.other].push({ ...row, lod: p.other, fade: -p.t }); fading++; }
      }
    }
  }
  for (const k of o.extra || []) by[k.lod].push(k); // (the solid rocks a caller adds: rings.js rocksNear's on version 1, drawn with the field)
  prune(S);
  const out = runsOf(by, fading, seen, o.max ?? MAX_ROWS);
  out.made = made; out.waiting = waiting;
  return out;
}
/** rock-pool.js lodPlan, for a shape whose reach is rad m. */
export function lodPlanR(err, rad, dist, focal) {
  const HALF = 0.5, BAND = 0.3, px = (e) => (e * rad * focal) / Math.max(0.01, dist);
  for (let k = err.length - 1; k >= 1; k--) {
    const e = px(err[k]);
    if (e <= HALF * (1 - BAND)) return { lod: k };
    if (e < HALF) { const s = (HALF - e) / (HALF * BAND), tt = s * s * (3 - 2 * s); return { lod: k - 1, other: k, t: 1 - tt }; }
  }
  return { lod: 0 };
}
/** The rows into runs by LOD, the budget kept: past it, the smallest on the screen go first. */
export function runsOf(by, fading, seen, max) {
  let total = by.reduce((a, l) => a + l.length, 0), cut = 0;
  if (total > max) {
    const all = by.flat().sort((a, b) => b.px - a.px), keep = new Set(all.slice(0, max));
    for (let l = 0; l < by.length; l++) by[l] = by[l].filter((x) => keep.has(x));
    cut = total - max; total = max;
  }
  const runs = [], rows = [];
  by.forEach((list, lod) => { if (!list.length) return; runs.push({ lod, first: rows.length, count: list.length }); for (const x of list) rows.push(x); });
  return { rows, runs, lods: by.map((l) => l.length), fading, seen, cut };
}

/**
 * Ring version 2's solid rocks within range km of a world point W: the field's bodies SOLID_D m and up there, as rings.js rocksNear's records ({ id, p (world),
 * l (ring-local), r (km), seed, ore, d, field: true }). L: the point in the ring's frame (rings.js ringLocal); toWorld(x, y, z): ring-local to world.
 */
export function fieldSolidsNear(ring, S, L, W, range, toWorld) {
  const out = [];
  S.frame++; prune(S);
  for (let s = 0; s < SHELLS.length; s++) {
    const sh = SHELLS[s];
    if (sh.dMax < SOLID_D) continue;
    const C = sh.C, i0 = Math.floor((L.x - range) / C), i1 = Math.floor((L.x + range) / C), j0 = Math.floor((L.y - range) / C), j1 = Math.floor((L.y + range) / C);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const R = columnOf(ring, S, s, i, j).rocks;
      for (let k = 0; k < R.length; k += STRIDE) {
        const D = R[k + F.D];
        if (D < SOLID_D) continue;
        const l = [R[k + F.X], R[k + F.Y], R[k + F.Z]], d = Math.hypot(l[0] - L.x, l[1] - L.y, l[2] - L.z);
        if (d > range + D / 2000) continue;
        out.push({ id: `rock:${ring.body.id}:f${s}:${i}:${j}:${R[k + F.N]}`, p: toWorld(l[0], l[1], l[2]), l, r: D / 2000, seed: (S.h ^ Math.imul(i * 7919 + j, 2654435761) ^ R[k + F.N]) >>> 0, ore: R[k + F.ORE], d, field: true, look: { shape: R[k + F.SHAPE], mat: R[k + F.MAT], c: [R[k + F.R], R[k + F.G], R[k + F.B]], frost: R[k + F.FROST] } });
      }
    }
  }
  return out;
}
