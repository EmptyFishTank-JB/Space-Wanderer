// Plate tectonics for generated rocky and living worlds: a seeded set of plates (spherical Voronoi on a warped sphere), each
// continental or oceanic, turning about a pole of its own. Where two meet, their relative motion makes the boundary: a
// folded range (continent against continent), a coastal range and a trench (ocean under continent), an island arc and a
// trench (ocean against ocean), a rift or a mid-ocean ridge (apart), a fault (sliding). The fields are worked out once per
// world on a padded cube map (bicubic, so the ground is continuous), and relief() adds noise on top at every scale.
// Heights are in units of the world's relief (1 = the highest range); the sea's level is 0 on a world with seas. Pure.
import { hash, strHash, fbm3, noise3 } from '../render/gfx.js';
import { pgDefault } from './planet-gen.js';
import { trackCache, bytesDeep } from '../render/resource-life.js';
import { climateGen, climateHere } from './planet-climate.js';

const LEGACY = typeof process !== 'undefined' && !!process.env && process.env.SW_LEGACY_TERRAIN === '1';
const N = 64, PAD = 4, M = N + 2 * PAD, CH = 4;
const NO = ['gas_giant', 'ice_giant', 'water_world', 'star'];
/** The relief (km) a generated world's terrain stands to (the same as world3d.js systemScene's). */
export const reliefKmOf = (b) => (NO.includes(b.type) || b.kind === 'star' ? 0 : Math.min(8, (b.radiusKm || 3000) * 0.0012) * (b.type === 'icy' ? 0.6 : 1));
/** Whether a world gets plates: generated (no look of its own), solid, and big enough to have had a crust that moved. */
export const hasPlates = (b) => !LEGACY && !!b && !b.look && (!b.authored || b.authored === 'tamsin') && !NO.includes(b.type) && b.kind !== 'star' && (b.radiusKm || 0) >= 1500;

const FACES = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [1, 0, 0], [0, 1, 0]]];
const cache = new Map();
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const gauss = (d, s) => Math.exp(-(d / s) * (d / s));
const hump = (d, s) => { const t = d / s; return t * Math.exp(1 - t); }; // 0 at the boundary, 1 at s out, then fading

/**
 * A world's plates and fields (cached by its seed key), or null where it has none. pg: the planet generator's plates (terrain version 4, planet-gen.js: the same plates, with the crust's age in the
 * heights and the hotspots' tracks along the plates' motion); by default whether the scenes' default version has it for this world (a world's own version: world3d.js terrainOf).
 */
export function terrainFor(b, sysSeed, pg = pgDefault(b)) {
  if (!hasPlates(b)) return null;
  const base = `${sysSeed}:${b.id}`, key = pg ? `${base}:pg` : base;
  let P = cache.get(key);
  if (P) return P;
  P = runWhole(planetGen(b, strHash(base) % 100000, pg));
  keep(key, P);
  return P;
}
/** A world's plates if they're made already, else null (never builds them). */
export const peekTerrain = (b, sysSeed, pg = pgDefault(b)) => cache.get(`${sysSeed}:${b.id}${pg ? ':pg' : ''}`) || null;
trackCache('plates (terrain.js)', () => { let bytes = 0; for (const P of cache.values()) bytes += bytesDeep(P, 2); return { n: cache.size, cap: 24, bytes }; });
let CAP = 24; // (the plates kept; a job worker keeps fewer: src/jobs/world-jobs.js)
const keep = (key, P) => { while (cache.size >= CAP) cache.delete(cache.keys().next().value); cache.set(key, P); };
/** How many worlds' plates are kept (a job worker holds only the few it works on). */
export const capTerrainCache = (n) => { CAP = Math.max(1, n | 0); while (cache.size > CAP) cache.delete(cache.keys().next().value); };
/**
 * A world's plates made by a job worker (src/jobs/world-jobs.js worldBase: the same planetGen, facesGen and drainage on the same inputs, so the same numbers) taken in.
 * Where this thread has none, Q is kept as they are, its drainage set to fade in (as the sliced job leaves it). Where it has them already (made here meanwhile:
 * others hold them), only what this thread hasn't made yet is copied in: the faces not built, the drainage not landed, the climate. Returns the plates kept.
 */
export function adoptTerrain(b, sysSeed, Q) {
  if (!Q || !hasPlates(b)) return null;
  const key = `${sysSeed}:${b.id}${Q.pg ? ':pg' : ''}`, P = cache.get(key);
  if (!P) { if (Q.living && Q.riv) { Q.rivJob = null; Q.rivK = 0; } keep(key, Q); return Q; }
  if (Q.grid && Q.built) for (let f = 0; f < 6; f++) if (!P.built[f] && Q.built[f]) { const n = M * M * CH; P.grid.set(Q.grid.subarray(f * n, (f + 1) * n), f * n); P.built[f] = 1; }
  if (Q.clim && !P.clim) P.clim = Q.clim;
  if (P.living && Q.riv && (P.riv === undefined || P.rivJob)) { P.riv = Q.riv; P.rivJob = null; P.rivK = 0; }
  return P;
}
const runWhole = (g) => { let r; while (!(r = g.next()).done); return r.value; };
/** A world's plates made as a job in slices (a generator, its value the plates); null where it has none or already has them. world-prep.js drives it between frames. */
export function terrainJob(b, sysSeed, pg = pgDefault(b)) {
  if (!hasPlates(b)) return null;
  const base = `${sysSeed}:${b.id}`, key = pg ? `${base}:pg` : base;
  if (cache.has(key)) return null;
  return (function* () { const P = yield* planetGen(b, strHash(base) % 100000, pg); keep(key, P); return P; })();
}
/** The cube map's six faces of a world as a job in slices (the faces are otherwise made one at a time as the ground over them is first asked for, a face about 20 ms). */
export function* facesGen(P) {
  const tmp = new Float64Array(CH);
  for (let f = 0; f < 6; f++) {
    if (P.built[f]) continue;
    for (let j = 0; j < M; j++) {
      if ((j & 7) === 7 || (P.pg && (j & 1))) yield; // (the planet generator's crust costs more a texel: a slice every two rows)
      for (let i = 0; i < M; i++) { const d = faceDir(f, -1 + (2 * (i - PAD) + 1) / N, -1 + (2 * (j - PAD) + 1) / N), o = ((f * M + j) * M + i) * CH; fieldAt(P, d[0], d[1], d[2], tmp); P.grid[o] = tmp[0]; P.grid[o + 1] = tmp[1]; P.grid[o + 2] = tmp[2]; P.grid[o + 3] = tmp[3]; }
    }
    P.built[f] = 1;
  }
}
/** Whether all six faces are made. */
export const facesBuilt = (P) => P.built.every((v) => v === 1);

function* planetGen(b, seed, pg = false) {
  const R = b.radiusKm, living = b.type === 'earth_like', icy = b.type === 'icy' || b.type === 'ammonia';
  const r = (k) => hash(k, 77, seed);
  const np = (R >= 5000 ? 14 + Math.floor(r(1) * 15) : R >= 3000 ? 9 + Math.floor(r(1) * 8) : 5 + Math.floor(r(1) * 4));
  // seeds spread by best candidate (from one try, a clumped scatter, to four, an even one) and each plate with a weight: a few big plates and many small (weighted Voronoi)
  const tries = 1 + Math.floor(r(14) * 4), plates = [];
  for (let i = 0; i < np; i++) {
    let best = null, bd = -1;
    for (let t = 0; t < tries; t++) {
      const z = r(100 + i * 40 + t * 3) * 2 - 1, a = r(101 + i * 40 + t * 3) * Math.PI * 2, rr = Math.sqrt(1 - z * z), c = [rr * Math.cos(a), rr * Math.sin(a), z];
      let md = 9; for (const p of plates) md = Math.min(md, Math.hypot(c[0] - p.c[0], c[1] - p.c[1], c[2] - p.c[2]));
      if (md > bd) { bd = md; best = c; }
    }
    const az = r(5000 + i * 7) * 2 - 1, aa = r(5001 + i * 7) * Math.PI * 2, ar = Math.sqrt(1 - az * az), sp = 0.35 + 0.65 * r(5002 + i * 7), q = r(5003 + i * 7);
    plates.push({ c: best, om: [ar * Math.cos(aa) * sp, ar * Math.sin(aa) * sp, az * sp], cont: false, base: 0, w: 0.13 * q * q * q - 0.045 });
  }
  const P = { seed, plates, chord: null, hot: [], isl: [], living, icy, amp: icy ? 0.55 : 1, grid: null, stripe: 0.02 + 0.01 * r(11), seaFrac: 0.6 + 0.12 * r(12), k1: 0.34, k2: 0.16, shift: 0, pg, rec: pg ? { radiusKm: R, tempK: b.tempK, type: b.type } : null };
  const chord = [];
  for (let i = 0; i < np; i++) { chord.push([]); for (let j = 0; j < np; j++) chord[i].push(Math.hypot(plates[i].c[0] - plates[j].c[0], plates[i].c[1] - plates[j].c[1], plates[i].c[2] - plates[j].c[2]) || 1); }
  P.chord = chord;
  if (pg) P.cl = pairMotion(plates); // (the planet generator: how each pair of plates meets, worked at the middle between them)
  // each plate's share of the sphere and who its neighbors are, from an even scatter of points (no warp: the shares are only a guide)
  const area = new Float64Array(np), adj = [], NS = 1400;
  for (let i = 0; i < np; i++) adj.push(new Float64Array(np));
  for (let k = 0; k < NS; k++) {
    if ((k & 255) === 255) yield;
    const z = 1 - (2 * k + 1) / NS, a = k * 2.399963, rr = Math.sqrt(1 - z * z), x = rr * Math.cos(a), y = rr * Math.sin(a);
    let a1 = -1, d1 = -9, a2 = -1, d2 = -9;
    for (let i = 0; i < np; i++) { const d = x * plates[i].c[0] + y * plates[i].c[1] + z * plates[i].c[2] + plates[i].w; if (d > d1) { a2 = a1; d2 = d1; a1 = i; d1 = d; } else if (d > d2) { a2 = i; d2 = d; } }
    area[a1] += 1 / NS; if (d1 - d2 < 0.05) { adj[a1][a2]++; adj[a2][a1]++; }
  }
  // which plates carry continents: one or two big ones grown over neighbors (sometimes a single supercontinent), then the rest scattered as medium and small ones
  const cf = (living ? 0.4 + 0.1 * r(15) : 0.42 + 0.12 * r(15)), super_ = r(16) < 0.2, parts = super_ ? [0.8, 0.07, 0.05] : r(17) < 0.5 ? [0.5, 0.25, 0.1, 0.06] : [0.42, 0.28, 0.12, 0.06, 0.04];
  const isCont = new Uint8Array(np), grp = new Int32Array(np).fill(-1); let share = 0, ng = 0;
  const order = [...plates.keys()].sort((p, q) => r(8000 + p) - r(8000 + q));
  const touches = (i, g) => { for (let j = 0; j < np; j++) if (isCont[j] && adj[i][j] > 0 && (g < 0 || grp[j] !== g)) return true; return false; }; // (plate i borders a continental plate, of another group than g)
  const gs = [], quota = [];
  // the continents' seeds first (the biggest plates that touch no other continent), then all of them grow together over their neighbors
  for (const pc of parts) {
    const free = order.filter((i) => !isCont[i]), apart = free.filter((i) => !touches(i, -1)), pool = (apart.length ? apart : free).sort((p, q) => area[q] - area[p]).slice(0, gs.length ? 4 : 3), s0 = pool[Math.floor(r(18 + gs.length) * pool.length)];
    if (s0 === undefined) break;
    isCont[s0] = 1; grp[s0] = gs.length; share += area[s0]; gs.push([s0]); quota.push(cf * pc);
  }
  const gsh = gs.map((g) => area[g[0]]);
  for (let guard = 0; guard < 60; guard++) {
    let grew = false;
    for (let g = 0; g < gs.length; g++) {
      if (gsh[g] >= quota[g]) continue;
      let bj = -1, bs = -1;
      for (const i of gs[g]) for (const j of order) if (!isCont[j] && adj[i][j] > 0 && !touches(j, g) && gsh[g] + area[j] < quota[g] * 1.3 && adj[i][j] + 3 * r(8100 + j) > bs) { bs = adj[i][j] + 3 * r(8100 + j); bj = j; }
      if (bj < 0) { gsh[g] = quota[g]; continue; }
      isCont[bj] = 1; grp[bj] = g; gs[g].push(bj); gsh[g] += area[bj]; share += area[bj]; grew = true;
    }
    if (!grew) break;
  }
  ng = gs.length;
  for (const i of order) if (share < cf * 0.97 && !isCont[i] && area[i] < 0.09 && share + area[i] < cf * 1.15 && (!touches(i, -1) || r(8200 + i) < 0.2)) { isCont[i] = 1; grp[i] = ng++; share += area[i]; }
  if (!isCont.some((x) => x)) isCont[order[0]] = 1;
  if (isCont.every((x) => x)) isCont[order[order.length - 1]] = 0;
  for (const [i, p] of plates.entries()) { p.cont = !!isCont[i]; p.grp = grp[i]; p.base = living ? (p.cont ? 0.12 + 0.1 * r(7000 + i) : -0.42 - 0.12 * r(7001 + i)) : (p.cont ? 0.3 + 0.12 * r(7000 + i) : -0.34 - 0.1 * r(7001 + i)); }
  P.seaFrac = 1 - Math.max(0.24, Math.min(0.42, share * 0.78 + 0.03 * (r(12) - 0.5))); // (the land about four fifths of the continental crust: the rest is shelf)
  // hotspots (shield volcanoes) and island chains: a hotspot's track across the sea floor, the islands older and smaller along it
  if (b.volcanism || r(9) < 0.25) for (let i = 0; i < 2 + Math.floor(r(10) * 3); i++) { const z = r(200 + i) * 2 - 1, a = r(210 + i) * Math.PI * 2, rr = Math.sqrt(1 - z * z); P.hot.push({ c: [rr * Math.cos(a), rr * Math.sin(a), z], h: 0.22 + 0.25 * r(220 + i), s: 0.035 + 0.03 * r(230 + i) }); }
  if (living) {
    const addIsl = (c, h, s) => P.isl.push({ c, h, s, cut: Math.cos(Math.min(3.2 * s, 1)) });
    const nCh = 2 + Math.floor(r(300) * 4);
    for (let i = 0; i < nCh; i++) {
      const z = r(310 + i) * 2 - 1, a = r(320 + i) * Math.PI * 2, rr = Math.sqrt(1 - z * z), c0 = [rr * Math.cos(a), rr * Math.sin(a), z], ta = r(330 + i) * Math.PI * 2;
      let t1 = [-c0[1], c0[0], 0]; const tl = Math.hypot(...t1) || 1; t1 = [t1[0] / tl, t1[1] / tl, t1[2] / tl]; const t2 = [c0[1] * t1[2] - c0[2] * t1[1], c0[2] * t1[0] - c0[0] * t1[2], c0[0] * t1[1] - c0[1] * t1[0]];
      let hd = [t1[0] * Math.cos(ta) + t2[0] * Math.sin(ta), t1[1] * Math.cos(ta) + t2[1] * Math.sin(ta), t1[2] * Math.cos(ta) + t2[2] * Math.sin(ta)]; const n = 4 + Math.floor(r(340 + i) * 6), sp = 0.03 + 0.03 * r(350 + i), bend = (r(360 + i) - 0.5) * (pg ? 0.25 : 0.5);
      if (pg) hd = trackDir(plates, c0) || hd; // (the planet generator: a hotspot's islands are carried off along its plate's motion, the youngest and tallest over the hotspot)
      for (let k = 0; k < n; k++) {
        const ang = k * sp, off = (r(370 + i * 20 + k) - 0.5) * sp * 0.7 + bend * ang, pc = [c0[0] * Math.cos(ang) + hd[0] * Math.sin(ang), c0[1] * Math.cos(ang) + hd[1] * Math.sin(ang), c0[2] * Math.cos(ang) + hd[2] * Math.sin(ang)];
        const nx = [pc[1] * hd[2] - pc[2] * hd[1], pc[2] * hd[0] - pc[0] * hd[2], pc[0] * hd[1] - pc[1] * hd[0]], c = [pc[0] + nx[0] * off, pc[1] + nx[1] * off, pc[2] + nx[2] * off], l = Math.hypot(...c);
        addIsl([c[0] / l, c[1] / l, c[2] / l], 0.95 - 0.5 * (k / n) + 0.15 * (r(380 + i * 20 + k) - 0.5), 0.022 - 0.01 * (k / n) + 0.006 * r(390 + i * 20 + k));
      }
    }
    for (let i = 0; i < 18; i++) { const z = r(400 + i) * 2 - 1, a = r(420 + i) * Math.PI * 2, rr = Math.sqrt(1 - z * z); addIsl([rr * Math.cos(a), rr * Math.sin(a), z], 0.55 + 0.35 * r(440 + i), 0.008 + 0.014 * r(460 + i)); }
  }
  P.grid = new Float32Array(6 * M * M * CH); P.built = new Uint8Array(6);
  // the sea's level: the share of the ground under it (a world with seas), else the middle of the heights, from a coarse sample of every face; twice, as the lowlands' shape depends on the level
  const K = 14;
  for (let pass = 0; pass < 3; pass++) {
    const tot = [];
    for (let f = 0; f < 6; f++) for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) { if (!i && !(j & 3)) yield; const d = faceDir(f, (2 * i + 1) / K - 1, (2 * j + 1) / K - 1); fieldAt(P, d[0], d[1], d[2], G); tot.push(shape(P, d[0], d[1], d[2], false)); }
    tot.sort((p, q) => p - q);
    const q = tot[Math.floor(tot.length * (living ? P.seaFrac : 0.5))] || 0;
    P.shift += q * (pass < 2 ? 0.9 : 1);
  }
  return P;
}

/** The unit direction at a face's (u, v) in -1..1 (a tangent warp, so cells are even). */
function faceDir(f, u, v) {
  const [nn, ss, tt] = FACES[f], a = Math.tan(u * Math.PI / 4), c = Math.tan(v * Math.PI / 4);
  const x = nn[0] + ss[0] * a + tt[0] * c, y = nn[1] + ss[1] * a + tt[1] * c, z = nn[2] + ss[2] * a + tt[2] * c, l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}
/** One face's padded grid, worked out when first asked for (a settlement's flat asks for one face, not six). */
function buildFace(P, f) {
  const grid = P.grid, tmp = new Float64Array(CH);
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const d = faceDir(f, -1 + (2 * (i - PAD) + 1) / N, -1 + (2 * (j - PAD) + 1) / N), o = ((f * M + j) * M + i) * CH;
    fieldAt(P, d[0], d[1], d[2], tmp);
    grid[o] = tmp[0]; grid[o + 1] = tmp[1]; grid[o + 2] = tmp[2]; grid[o + 3] = tmp[3];
  }
  P.built[f] = 1;
}
/** The fields at a unit direction: out = [base, uplift, distance to the boundary (rad), mountain share]. Also returns the nearest plate's index. */
function fieldAt(P, x, y, z, out) {
  const s = P.seed;
  // the sphere warped, so boundaries wind
  let qx = x + (noise3(x * 2.2 + 1.7, y * 2.2, z * 2.2 - 2.9, s + 101) - 0.5) * 0.7 + (noise3(x * 6 + 3, y * 6, z * 6, s + 111) - 0.5) * 0.12, qy = y + (noise3(x * 2.2 + 1.7, y * 2.2 + 1, z * 2.2 - 2.9, s + 102) - 0.5) * 0.7 + (noise3(x * 6 + 3, y * 6 + 1, z * 6, s + 112) - 0.5) * 0.12, qz = z + (noise3(x * 2.2 + 1.7, y * 2.2 + 2, z * 2.2 - 2.9, s + 103) - 0.5) * 0.7 + (noise3(x * 6 + 3, y * 6 + 2, z * 6, s + 113) - 0.5) * 0.12;
  const ql = Math.hypot(qx, qy, qz) || 1; qx /= ql; qy /= ql; qz /= ql;
  const pl = P.plates, np = pl.length;
  let a = 0, da = -2;
  const dots = DOTS;
  for (let i = 0; i < np; i++) { const d = qx * pl[i].c[0] + qy * pl[i].c[1] + qz * pl[i].c[2] + pl[i].w; dots[i] = d; if (d > da) { da = d; a = i; } }
  let sw = 0, sb = 0;
  if (P.pg) { CR.t = 1; CR.dc = 9; CR.kind = 0; CR.dk = 9; }
  for (let i = 0; i < np; i++) { const dd = dots[i] - da; if (dd < -0.4) continue; const e = Math.exp(dd / 0.05); sw += e; sb += e * (P.pg ? pl[i].base + crustAdj(P, i, a, qx, qy, qz) : pl[i].base); }
  let up = 0, mt = 0, dsel = 0.5, best = 0;
  const A = pl[a], amp = P.amp;
  for (let b = 0; b < np; b++) {
    if (b === a || dots[b] < da - 0.45) continue;
    const d = Math.asin(Math.min(1, (da - dots[b]) / P.chord[a][b])); // (from the weighted boundary)
    if (d > 0.3) continue;
    // the boundary's direction of travel: from a toward b along the ground, and the plates' motions there
    const B = pl[b];
    let nx = B.c[0] - A.c[0], ny = B.c[1] - A.c[1], nz = B.c[2] - A.c[2]; const dn = nx * qx + ny * qy + nz * qz; nx -= qx * dn; ny -= qy * dn; nz -= qz * dn;
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
    const rx = A.om[0] - B.om[0], ry = A.om[1] - B.om[1], rz = A.om[2] - B.om[2]; // relative turning; the velocity there is r × q
    const vx = ry * qz - rz * qy, vy = rz * qx - rx * qz, vz = rx * qy - ry * qx;
    const cl = Math.max(-1, Math.min(1, (vx * nx + vy * ny + vz * nz) / 0.9)); // closing (+) or opening (-)
    const Wc = smooth(0.0, 0.3, cl), Wd = smooth(0.15, 0.5, -cl), Wt = Math.max(0, 1 - Wc - Wd);
    let u = 0, mm = 0;
    if (A.cont && B.cont) { // folded range, a plateau behind it; apart, a rift
      const kk = A.grp === B.grp ? 0.45 : 1; // (within one continent a boundary is an old, worn belt; between continents a collision)
      u += kk * Wc * (0.75 * gauss(d, 0.08) + 0.14 * gauss(d, 0.18)); mm += kk * Wc * gauss(d, 0.09);
      u += Wd * (-0.09 * gauss(d, 0.07) + 0.1 * hump(d, 0.08)); mm += Wd * 0.2 * hump(d, 0.08);
    } else if (A.cont) { // coastal range over a trench
      u += Wc * 0.62 * hump(d, 0.035); mm += Wc * hump(d, 0.04);
    } else if (B.cont) { // the trench on the ocean's side
      u -= Wc * 0.5 * hump(d, 0.015);
    } else { // ocean against ocean: an arc on the overriding plate (the lower index), a trench on the other
      const arc = a < b ? Wc * 0.8 * hump(d, 0.04) * (0.15 + 0.85 * smooth(0.4, 0.58, noise3(x * 22, y * 22, z * 22, s + 17))) : 0;
      u += arc - (a < b ? 0 : Wc * 0.5 * hump(d, 0.015)); if (a < b) mm += Wc * 0.5 * hump(d, 0.04);
      u += Wd * (P.pg ? 0.1 : 0.24) * gauss(d, 0.09); mm += Wd * 0.2 * gauss(d, 0.08); // the mid-ocean ridge (the planet generator: its broad rise is the young crust's, crustAdj; this is the axis)
    }
    if (!(A.cont && B.cont) && A.cont !== B.cont) u += 0; // (a margin pulling apart: nothing more than the base's own slope)
    const jog = (noise3(x * 12, y * 12, z * 12, s + 19) - 0.5) * 0.06; // transform: a fault whose line wanders (smoothly: no step)
    u -= Wt * 0.03 * gauss(d + jog, 0.02); mm += Wt * 0.12 * gauss(d, 0.03);
    up += u * amp; mt += mm;
    const sc = Math.abs(u) + mm;
    if (sc > best) { best = sc; dsel = d; }
    if (P.pg && d < CR.dk) { CR.dk = d; CR.kind = Wc >= Wd && Wc >= Wt ? 1 : Wd >= Wt ? 2 : 3; } // (the nearest boundary's kind, for the maps: 1 closing, 2 opening, 3 sliding)
  }
  for (const h of P.hot) { const d = Math.acos(Math.min(1, x * h.c[0] + y * h.c[1] + z * h.c[2])); up += h.h * gauss(d, h.s); }
  out[0] = sb / sw; out[1] = up; out[2] = dsel; out[3] = Math.min(1, mt * amp);
  return a;
}

// ---- the planet generator's crust (terrain version 4: planet-gen.js) ----
/** The age the crust has where it was made at a spreading boundary, as a share of the oldest sea floor (180 million years), and the continental crust's distance from a closing boundary. */
const CR = { t: 1, dc: 9, kind: 0, dk: 9 };
/** The oldest sea floor's age (million years) and the distance (rad) from its ridge at which the sea floor is that old. */
export const OCEAN_MYR = 180, OCEAN_RAD = 0.75;
/**
 * How the planet generator moves plate i's base at the warped point q (units of the relief): a sea floor sinks as it ages away from its ridge (the depth grows as the root of the age, flattening
 * when old: Parsons and Sclater's curve), a continent stands a little higher near the closing boundaries that built it and lower over its old interior (the cratons). Continuous in q: every
 * distance is the plates' own dot products. a: the plate q lies on (its numbers are kept in CR for crustAt).
 */
function crustAdj(P, i, a, qx, qy, qz) {
  const pl = P.plates, A = pl[i], np = pl.length, dots = DOTS;
  let dr = 9, dc = 9;
  for (let j = 0; j < np; j++) {
    if (j === i) continue;
    const g = (dots[i] - dots[j]) / P.chord[i][j];
    if (g > 1.2) continue;
    const d = Math.asin(Math.max(0, Math.min(1, g))), B = pl[j];
    let nx = B.c[0] - A.c[0], ny = B.c[1] - A.c[1], nz = B.c[2] - A.c[2]; const dn = nx * qx + ny * qy + nz * qz; nx -= qx * dn; ny -= qy * dn; nz -= qz * dn;
    const nl = Math.hypot(nx, ny, nz) || 1, rx = A.om[0] - B.om[0], ry = A.om[1] - B.om[1], rz = A.om[2] - B.om[2];
    const cl = Math.max(-1, Math.min(1, ((ry * qz - rz * qy) * nx + (rz * qx - rx * qz) * ny + (rx * qy - ry * qx) * nz) / nl / 0.9));
    dr = Math.min(dr, d + 1.5 * (1 - smooth(0.15, 0.5, -cl))); // (the nearest spreading boundary: a closing or sliding one counts as far)
    dc = Math.min(dc, d + 1.5 * (1 - smooth(0.0, 0.3, cl)));
  }
  if (A.cont) {
    if (i === a) CR.dc = dc;
    return 0.05 * gauss(dc, 0.22) - 0.035 * smooth(0.3, 0.8, dc); // (young belts stand up; the old shields are worn down)
  }
  const t = Math.min(1, dr / OCEAN_RAD);
  if (i === a) CR.t = t;
  return 0.18 - 0.48 * Math.sqrt(t) * (1 - 0.3 * t);
}
/** The closing speed of every pair of plates at the middle between them (+ toward each other): unused by the heights (they work it at the point), kept for the maps' legend. */
function pairMotion(plates) {
  const n = plates.length, out = [];
  for (let i = 0; i < n; i++) {
    out.push(new Float32Array(n));
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const A = plates[i], B = plates[j], m = [A.c[0] + B.c[0], A.c[1] + B.c[1], A.c[2] + B.c[2]], ml = Math.hypot(...m) || 1, q = [m[0] / ml, m[1] / ml, m[2] / ml];
      let nn = [B.c[0] - A.c[0], B.c[1] - A.c[1], B.c[2] - A.c[2]]; const dn = nn[0] * q[0] + nn[1] * q[1] + nn[2] * q[2]; nn = [nn[0] - q[0] * dn, nn[1] - q[1] * dn, nn[2] - q[2] * dn]; const nl = Math.hypot(...nn) || 1;
      const r = [A.om[0] - B.om[0], A.om[1] - B.om[1], A.om[2] - B.om[2]], v = [r[1] * q[2] - r[2] * q[1], r[2] * q[0] - r[0] * q[2], r[0] * q[1] - r[1] * q[0]];
      out[i][j] = (v[0] * nn[0] + v[1] * nn[1] + v[2] * nn[2]) / nl;
    }
  }
  return out;
}
/** The way a hotspot's track runs from c (unit): its plate's motion there (the plate whose middle is nearest, weighted as the Voronoi is, unwarped); null where the plate barely moves. */
function trackDir(plates, c) {
  let a = 0, da = -9;
  for (let i = 0; i < plates.length; i++) { const d = c[0] * plates[i].c[0] + c[1] * plates[i].c[1] + c[2] * plates[i].c[2] + plates[i].w; if (d > da) { da = d; a = i; } }
  const o = plates[a].om, v = [o[1] * c[2] - o[2] * c[1], o[2] * c[0] - o[0] * c[2], o[0] * c[1] - o[1] * c[0]], l = Math.hypot(...v);
  return l > 0.05 ? [v[0] / l, v[1] / l, v[2] / l] : null;
}
/**
 * The planet generator's crust at a unit direction (the terrain's frame), for the maps and the tools: { plate, cont, ageMyr (a sea floor's age, or a continent's in millions of years), boundary
 * (the nearest boundary's kind: 'closing', 'opening', 'sliding'), d (rad to it) }. Null on plates that are not the generator's.
 */
export function crustAt(P, n) {
  if (!P || !P.pg) return null;
  const o = new Float64Array(CH), plate = fieldAt(P, n[0], n[1], n[2], o), cont = P.plates[plate].cont;
  const old = 1 - Math.abs(fbm3(n[0] * 4 + 2, n[1] * 4, n[2] * 4 - 1, P.seed + 6, 3) * 2 - 1); // (shape()'s own fossil belts: a continent's oldest cores)
  const ageMyr = cont ? 200 + 3300 * smooth(0.05, 0.75, CR.dc) * (0.55 + 0.45 * (1 - old)) : OCEAN_MYR * CR.t;
  return { plate, cont, ageMyr, boundary: ['', 'closing', 'opening', 'sliding'][CR.kind] || '', d: CR.dk, base: o[0] - P.shift, uplift: o[1], mountain: o[3] };
}

/** The plate under a direction, with the field there: { plate, base, uplift, d, mountain }. */
export function plateInfo(P, n) {
  const o = new Float64Array(CH), plate = fieldAt(P, n[0], n[1], n[2], o);
  return { plate, base: o[0] - P.shift, uplift: o[1], d: o[2], mountain: o[3], cont: P.plates[plate].cont };
}

const G = new Float64Array(CH);
var DOTS = new Float64Array(64);
const cub = (t, p0, p1, p2, p3) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
/** One face's four fields, bicubic, at a unit direction (into out); returns the larger of the direction's |u| and |v| on that face (1 at the face's edge). */
function sampleFace(P, f, x, y, z, out) {
  if (!P.built[f]) buildFace(P, f);
  const FA = FACES[f], nn = FA[0], ss = FA[1], tt = FA[2], dn = x * nn[0] + y * nn[1] + z * nn[2];
  const u = Math.atan((x * ss[0] + y * ss[1] + z * ss[2]) / dn) * 4 / Math.PI, v = Math.atan((x * tt[0] + y * tt[1] + z * tt[2]) / dn) * 4 / Math.PI;
  const gu = (u + 1) * 0.5 * N - 0.5 + PAD, gv = (v + 1) * 0.5 * N - 0.5 + PAD, i0 = Math.floor(gu), j0 = Math.floor(gv), fu = gu - i0, fv = gv - j0, g = P.grid, base = f * M * M;
  // (the four columns written out, in the order the arguments were: a closure made for each channel on every call was a world's map's biggest garbage after the noise's: docs/engine/cpu-frame2.md)
  for (let c = 0; c < CH; c++) {
    let o = (base + (j0 - 1) * M + i0 - 1) * CH + c;
    const c0 = cub(fu, g[o], g[o + CH], g[o + 2 * CH], g[o + 3 * CH]);
    o = (base + j0 * M + i0 - 1) * CH + c;
    const c1 = cub(fu, g[o], g[o + CH], g[o + 2 * CH], g[o + 3 * CH]);
    o = (base + (j0 + 1) * M + i0 - 1) * CH + c;
    const c2 = cub(fu, g[o], g[o + CH], g[o + 2 * CH], g[o + 3 * CH]);
    o = (base + (j0 + 2) * M + i0 - 1) * CH + c;
    out[c] = cub(fv, c0, c1, c2, cub(fu, g[o], g[o + CH], g[o + 2 * CH], g[o + 3 * CH]));
  }
  return Math.max(Math.abs(u), Math.abs(v));
}
export const BLEND = () => ({ seam: SEAM, pad: PAD, n: N });
const G2 = new Float64Array(CH), SEAM = 0.075; // (no more than (2 PAD - 3) / N = 5/64: past that the bicubic reads off the padded grid; a test holds it) // (the blend zone: a face's own grid gives way to its neighbor's over the last 0.075 of u, v, so the two grids' small differences don't show as a step at the edge)
const faceIdx = (x, y, z) => { const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z); return ax >= ay && ax >= az ? (x > 0 ? 0 : 1) : ay >= az ? (y > 0 ? 2 : 3) : (z > 0 ? 4 : 5); };
/** The cube map's four fields, bicubic, at a unit direction (into G), the two grids cross-faded near a face's edge. */
function sample(P, x, y, z) {
  const f = faceIdx(x, y, z), m = sampleFace(P, f, x, y, z, G);
  if (m < 1 - SEAM) return;
  // the neighbor across the nearer edge: the face of the direction's next largest axis
  const a = f >> 1; // (the face's axis)
  const o1 = a === 0 ? 1 : 0, o2 = a === 2 ? 1 : 2, v = [x, y, z], k = Math.abs(v[o1]) >= Math.abs(v[o2]) ? o1 : o2, f2 = k * 2 + (v[k] > 0 ? 0 : 1);
  sampleFace(P, f2, x, y, z, G2);
  let w = (1 - m) / SEAM; w = w < 0 ? 0 : w; const t = 0.5 + 0.5 * (w * w * (3 - 2 * w)); // (1 at 1 - SEAM, a half at the edge itself)
  for (let c = 0; c < CH; c++) G[c] = G[c] * t + G2[c] * (1 - t);
}

/** The shape of the ground from the fields in G at (x, y, z) (without rivers): the plates' fields, the folded ridges along a range, plateaus, basins and eroded belts inland, the shelves and slopes of the sea floor, the lowlands smooth and the mountains rough. */
function shape(P, x, y, z, fine, open) { // (open: terrain version 3's broad shape, with no soft limit at the top: nothing is clipped)
  const s = P.seed, m = Math.max(0, Math.min(1, G[3])), d = G[2];
  let h = G[0] + G[1] - P.shift;
  h += (fbm3(x * 2.6 + 11, y * 2.6 + 7, z * 2.6, s + 1, 3) - 0.5) * P.k1 + (fbm3(x * 9 + 4, y * 9, z * 9 - 3, s + 2, 3) - 0.5) * P.k2;
  const isl = P.isl;
  for (let i = 0; i < isl.length; i++) { const c = isl[i], dd = x * c.c[0] + y * c.c[1] + z * c.c[2]; if (dd > c.cut) { const t = P.pg ? (x - c.c[0]) ** 2 + (y - c.c[1]) ** 2 + (z - c.c[2]) ** 2 : 2 - 2 * dd; h += c.h * Math.exp(-t / (c.s * c.s)); } } // (the planet generator: the chord squared, which a float32 card holds near the island where 2 - 2 dd loses its digits)
  const land = smooth(0.02, 0.14, h), inland = smooth(0.08, 0.3, h), old = 1 - Math.abs(fbm3(x * 4 + 2, y * 4, z * 4 - 1, s + 6, 3) * 2 - 1), basin = fbm3(x * 3.2 - 5, y * 3.2 + 1, z * 3.2, s + 8, 2) - 0.5;
  const plat = smooth(0.54, 0.64, fbm3(x * 1.8 + 5, y * 1.8, z * 1.8 + 3, s + 31, 2)), old2 = 1 - Math.abs(fbm3(x * 7 - 3, y * 7 + 2, z * 7, s + 32, 3) * 2 - 1);
  h += land * (old * old * old * 0.26 - 0.05 + basin * 0.3) + inland * (plat * 0.15 + 0.07 * old2 * old2 * old2 * old2 * (1 - plat * 0.6)); // (fossil belts, eroded; low basins; tablelands)
  if (h < 0) { const a = -h; h = -a * (0.45 + 0.55 * smooth(0.08, 0.4, a)); } // (a shelf off the coast, then the slope)
  const hi = clamp01((h - 0.02) / 0.5), rough = (h < -0.05 ? 0.2 : 0.32 + 0.68 * Math.max(m, hi)) * (P.icy ? 0.7 : 1), hPre = h;
  if (m > 0.02) {
    const warp = fbm3(x * 24, y * 24, z * 24, s + 3, 2) - 0.5, st = 1 - Math.abs(Math.sin(Math.PI * (d / P.stripe + warp * 1.6)));
    const rr = 1 - Math.abs(fbm3(x * 80 + 9, y * 80, z * 80 - 5, s + 4, 3) * 2 - 1);
    h += m * (0.3 * rr * rr + 0.16 * st * st * (0.4 + rr) - 0.06);
  }
  if (h > 0.3) h = 0.3 + (h - 0.3) * 0.6; // (the high ground eased: ranges stand out of a lower, wider country, and the tallest peaks are few)
  if (P.riv) h = carve(P, x, y, z, h, (fine || open) && P.rivK !== undefined ? P.rivK : 1); // (the ground's own heights fade the carving in while a world's drainage lands in slices; the map's never do)
  if (fine) {
    const mid = fbm3(x * 40, y * 40, z * 40, s + 5, 3) - 0.5, ridge = 0.5 - Math.abs(fbm3(x * 300, y * 300, z * 300, s + 7, 3) - 0.5) * 2, hill = fbm3(x * 2500, y * 2500, z * 2500, s + 9, 2) - 0.5;
    h += rough * (mid * 0.3 + ridge * 0.24 * (0.5 + Math.max(0, mid) * 3) + hill * 0.08);
  }
  if (open) { OPEN.rough = rough; OPEN.mount = m; OPEN.hc = hPre + 0.11 * m; return h; } // (hc: the ground without the ranges' fine ridges, their mean put in: what terrain version 4 fades its landforms toward the coast by)
  const a = Math.abs(h); return a > 0.7 ? Math.sign(h) * (0.7 + 0.3 * Math.tanh((a - 0.7) / 0.3)) : h; // (the highest peaks and deepest trenches soften toward 1: relief stays within its bounds)
}
/**
 * The ground's height at a unit direction, in units of the world's relief (sea level 0 on a world with seas): the plates'
 * fields, the folded ridges along a range, the lowlands smooth and the mountains rough, river valleys and lake basins cut in.
 * fine: the small scales too (the ground's own; the painted map takes the coarse).
 */
export function terrainUnit(P, n, fine = true) {
  if (P.living && P.riv === undefined) buildRivers(P);
  sample(P, n[0], n[1], n[2]);
  return shape(P, n[0], n[1], n[2], fine);
}

/**
 * The cube map's fields for terrain version 3 (into G): every face whose grid reaches the direction, weighted by how near its axis is to being the largest; continuous everywhere. (sample() above
 * blends one neighbor only, chosen by which is nearer, so it steps along the corners' diagonals: versions 1 and 2 keep it, bit for bit.)
 */
function sample3(P, x, y, z) {
  const v = [x, y, z], M = Math.max(Math.abs(x), Math.abs(y), Math.abs(z));
  let tot = 0;
  G3.fill(0);
  for (let k = 0; k < 3; k++) {
    const w = smooth(1 - SEAM, 1, (Math.atan(Math.abs(v[k]) / M) * 4) / Math.PI);
    if (!(w > 0)) continue;
    sampleFace(P, k * 2 + (v[k] > 0 ? 0 : 1), x, y, z, G2);
    for (let c = 0; c < CH; c++) G3[c] += G2[c] * w;
    tot += w;
  }
  for (let c = 0; c < CH; c++) G[c] = G3[c] / tot;
}
const G3 = new Float64Array(CH);
const OPEN = { h: 0, rough: 0, mount: 0, river: 0, hc: 0 };
/**
 * Terrain version 3's broad ground (units of the world's relief): shape() up to the fine octaves, with no soft limit at the top, the rivers carved; with the roughness, the plates' mountain field and how much of a
 * river's valley or a lake's basin is here. One object, overwritten by the next call.
 */
export function terrainBase3(P, n) {
  if (P.living && P.riv === undefined) buildRivers(P);
  sample3(P, n[0], n[1], n[2]);
  OPEN.h = shape(P, n[0], n[1], n[2], false, true);
  OPEN.river = 0;
  if (P.riv) { rasterAt(P.riv.vl, 2, n[0], n[1], n[2], RV); OPEN.river = Math.max(RV[0], RV[1]); }
  return OPEN;
}

/** terrainBase3's height with no river carved (stage 3's dry regions are placed by it: the list must not depend on whether a world's drainage is in yet). */
export function broadDry(P, n) {
  const riv = P.riv;
  P.riv = null;
  sample3(P, n[0], n[1], n[2]);
  const h = shape(P, n[0], n[1], n[2], false, true);
  P.riv = riv;
  return { h, mount: OPEN.mount }; // (shape() left the plates' mountain field in OPEN)
}

// ---- drainage: rivers and lakes on a coarse map, worked out once per living world (lazily, on the first height asked for) ----
const HW = 384, HH = 192, RW = 1024, RH = 512, SX = RW / HW, SY = RH / HH;
const rowOf = (y) => (Math.asin(Math.max(-1, Math.min(1, y))) / Math.PI + 0.5) * RH - 0.5;
/** A raster (RW x RH, equirectangular: row 0 the south pole, interleaved `ch` channels) sampled bilinearly at a unit direction into out. */
function rasterAt(arr, ch, x, y, z, out) {
  let fu = Math.atan2(z, x) / (Math.PI * 2) * RW - 0.5; if (fu < 0) fu += RW;
  let fv = rowOf(y); fv = fv < 0 ? 0 : fv > RH - 1 ? RH - 1 : fv;
  const i0 = Math.floor(fu), j0 = Math.floor(fv), i1 = i0 + 1 >= RW ? 0 : i0 + 1, j1 = j0 + 1 >= RH ? RH - 1 : j0 + 1, a = fu - i0, b = fv - j0;
  for (let c = 0; c < ch; c++) out[c] = (arr[(j0 * RW + i0) * ch + c] * (1 - a) + arr[(j0 * RW + i1) * ch + c] * a) * (1 - b) + (arr[(j1 * RW + i0) * ch + c] * (1 - a) + arr[(j1 * RW + i1) * ch + c] * a) * b;
}
const RV = new Float64Array(2);
/** The ground lowered along a river (a valley, gentler near the sea so a bed never drops below the sea's level) and under a lake (a basin below the sea). */
function carve(P, x, y, z, h, k) {
  rasterAt(P.riv.vl, 2, x, y, z, RV);
  const v = RV[0] * k, l = RV[1] * k;
  if (v > 0 && h > 0) h -= Math.min(0.034 * v, 0.6 * h);
  if (l > 0) h += (-0.045 - h) * l;
  return h;
}
/** The drainage worked out in one go (the first height asked of a world nobody prepared: the old, hitching way). */
function buildRivers(P) { const g = riversGen(P); while (!g.next().done); P.rivJob = null; }
/** Start a living world's drainage as a job to be done in slices (stepRivers); until it lands its heights carry no rivers or lakes. */
export function startRivers(P) { if (!P || !P.living || P.riv !== undefined) return; P.riv = null; P.rivJob = (function* () { yield* facesGen(P); yield* riversGen(P); P.rivJob = null; P.rivK = 0; })(); }
/** Work at the drainage job for about ms milliseconds; true once it's done (the carving then fades in over a couple of seconds: fadeRivers). */
export function stepRivers(P, ms) {
  if (!P.rivJob) return true;
  const end = performance.now() + ms;
  for (;;) {
    const r = P.rivJob.next();
    if (r.done) return true;
    if (performance.now() >= end) return false;
  }
}
/** Fade the ground's river and lake carving in (dt seconds of a 2.5 s ramp), so the relief doesn't pop when the drainage lands. */
export function fadeRivers(P, dt) { if (P.rivK !== undefined && P.rivK < 1) P.rivK = Math.min(1, P.rivK + dt / 2.5); }
/** Finish a world's drainage now, whole (the player is low over it: the ground must not change under them from here on). */
export function settleRivers(P) {
  if (!P || !P.living) return;
  if (P.riv === undefined) buildRivers(P);
  else if (P.rivJob) { while (!P.rivJob.next().done); }
  P.rivJob = null; P.rivK = 1;
}
/** Where a world's drainage stands: 'none' (no rivers here), 'idle', 'building', 'fading', 'ready'. */
export const riversState = (P) => (!P || !P.living ? 'none' : P.riv === undefined ? 'idle' : P.rivJob ? 'building' : P.rivK !== undefined && P.rivK < 1 ? 'fading' : 'ready');
/** Rivers and lakes of a living world: a flow down from high ground to the sea over a 384 x 192 map (depressions filled, lakes where deep), the big flows drawn as lines into a 1024 x 512 raster. P.riv = { vl: valley and lake carve, r: river share 0..255 for painting }. */
function* riversGen(P) {
  P.riv = null; // (while the heights are asked: no carve)
  const N = HW * HH, h = new Float32Array(N), d = [0, 0, 0], s = P.seed;
  const dirOf = (i, j) => { const lat = ((j + 0.5) / HH - 0.5) * Math.PI, lon = ((i + 0.5) / HW) * Math.PI * 2, cl = Math.cos(lat); return [cl * Math.cos(lon), Math.sin(lat), cl * Math.sin(lon)]; };
  const wt = new Float32Array(N), C = P.pg ? P.clim || (yield* climateGen(P, P.rec)) : null, relKm = C ? C.relKm : 0; // (the planet generator: the flow is its climate's runoff, planet-climate.js)
  for (let j = 0; j < HH; j++) for (let i = 0; i < HW; i++) {
    if ((i & 127) === 127) yield; // (a slice every 128 cells: well under a millisecond)
    const dd = dirOf(i, j), k = j * HW + i; h[k] = terrainUnit(P, dd, false);
    const lat = Math.abs(Math.asin(dd[1])) * 180 / Math.PI;
    wt[k] = C ? climateHere(C, dd, Math.max(0, h[k]) * relKm).runoff : Math.max(0.12, (0.3 + 0.9 * Math.exp(-((lat / 16) ** 2)) + 0.7 * Math.exp(-(((lat - 52) / 15) ** 2)) - 0.45 * Math.exp(-(((lat - 27) / 8) ** 2))) * (0.55 + 0.9 * fbm3(dd[0] * 3 + 7, dd[1] * 3, dd[2] * 3, s + 41, 2)));
  }
  // priority flood from the sea: every land cell drains to the neighbor it was reached from; a depression is filled to its lowest rim
  const lev = new Float32Array(N), down = new Int32Array(N).fill(-1), closed = new Uint8Array(N), ord = new Int32Array(N); let no = 0;
  const heap = new Int32Array(N + 8); let hn = 0;
  const less = (a, b) => lev[a] < lev[b], push = (k) => { let i = hn++; heap[i] = k; while (i > 0) { const p = (i - 1) >> 1; if (!less(heap[i], heap[p])) break; const t = heap[i]; heap[i] = heap[p]; heap[p] = t; i = p; } };
  const pop = () => { const top = heap[0]; heap[0] = heap[--hn]; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < hn && less(heap[l], heap[m])) m = l; if (r < hn && less(heap[r], heap[m])) m = r; if (m === i) break; const t = heap[i]; heap[i] = heap[m]; heap[m] = t; i = m; } return top; };
  const nb = (k, f) => { const i = k % HW, j = (k / HW) | 0; for (let dj = -1; dj <= 1; dj++) { const jj = j + dj; if (jj < 0 || jj >= HH) continue; for (let di = -1; di <= 1; di++) { if (!di && !dj) continue; f(jj * HW + ((i + di + HW) % HW)); } } };
  for (let k = 0; k < N; k++) if (h[k] <= 0) { closed[k] = 1; lev[k] = 0; }
  for (let k = 0; k < N; k++) if (closed[k]) { if ((k & 2047) === 0) yield; let edge = false; nb(k, (q) => { if (!closed[q]) edge = true; }); if (edge) push(k); }
  if (hn === 0) { P.riv = { vl: new Float32Array(RW * RH * 2), r: new Uint8Array(RW * RH) }; return; }
  while (hn) {
    if ((no & 511) === 511) yield;
    const c = pop(); ord[no++] = c;
    nb(c, (q) => { if (closed[q]) return; closed[q] = 1; lev[q] = Math.max(h[q], lev[c] + 1e-6); down[q] = c; push(q); });
  }
  const acc = new Float32Array(N); for (let k = 0; k < N; k++) acc[k] = h[k] > 0 ? wt[k] : 0;
  for (let t = no - 1; t >= 0; t--) { if ((t & 8191) === 0) yield; const k = ord[t], q = down[k]; if (q >= 0 && h[k] > 0) acc[q] += acc[k]; }
  // lakes: flooded depressions deep enough, not at the coast and not high, the biggest few
  const lakeId = new Int32Array(N).fill(-1), lakes = [];
  for (let k = 0; k < N; k++) {
    if ((k & 4095) === 0) yield;
    if (lakeId[k] >= 0 || h[k] <= 0 || lev[k] - h[k] < 0.022 || lev[k] > 0.4) continue;
    const id = lakes.length, cells = [k], stack = [k]; lakeId[k] = id;
    while (stack.length) { const c = stack.pop(); nb(c, (q) => { if (lakeId[q] < 0 && h[q] > 0 && lev[q] - h[q] >= 0.022 && Math.abs(lev[q] - lev[k]) < 0.02) { lakeId[q] = id; cells.push(q); stack.push(q); } }); }
    lakes.push(cells);
  }
  lakes.sort((p, q) => q.length - p.length);
  const nearSea = (k) => { let r = false; for (let dj = -3; dj <= 3 && !r; dj++) for (let di = -3; di <= 3; di++) { const jj = ((k / HW) | 0) + dj; if (jj < 0 || jj >= HH) continue; if (h[jj * HW + ((k % HW) + di + HW) % HW] <= 0) { r = true; break; } } return r; };
  const vl = new Float32Array(RW * RH * 2), rv = new Uint8Array(RW * RH), V = new Float32Array(RW * RH), L = new Float32Array(RW * RH);
  let nLake = 0;
  for (const cells of lakes) {
    if (nLake >= 9 || cells.length < 2 || cells.length > 900) continue;
    if (cells.some((k) => { const lat = Math.abs(((((k / HW) | 0) + 0.5) / HH - 0.5)) * 180; return lat > 72 || nearSea(k); })) continue;
    nLake++;
    for (const k of cells) { const i = k % HW, j = (k / HW) | 0; for (let yy = Math.round(j * SY); yy < Math.round((j + 1) * SY); yy++) for (let xx = Math.round(i * SX); xx < Math.round((i + 1) * SX); xx++) L[yy * RW + xx] = 1; }
  }
  // rivers: from where the flow gathers to the sea, each cell's line to its downstream neighbor, bent a little, widening with the flow
  yield; let T = 0; { const land = []; for (let k = 0; k < N; k++) if (h[k] > 0) land.push(acc[k]); const sorted = Float32Array.from(land).sort(); land.length = 0; for (let k = 0; k < sorted.length; k++) land.push(sorted[k]); T = Math.max(25, land[Math.floor(land.length * 0.965)] || 25); }
  const seg = (x0, y0, x1, y1, w, dep) => {
    if (x1 - x0 > RW / 2) x1 -= RW; else if (x0 - x1 > RW / 2) x1 += RW;
    const xa = Math.floor(Math.min(x0, x1) - w - 2), xb = Math.ceil(Math.max(x0, x1) + w + 2), ya = Math.max(0, Math.floor(Math.min(y0, y1) - w - 2)), yb = Math.min(RH - 1, Math.ceil(Math.max(y0, y1) + w + 2)), dx = x1 - x0, dy = y1 - y0, ll = dx * dx + dy * dy || 1;
    for (let yy = ya; yy <= yb; yy++) for (let xx = xa; xx <= xb; xx++) {
      const px = xx + 0.5, py = yy + 0.5; let t = ((px - x0) * dx + (py - y0) * dy) / ll; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dist = Math.hypot(px - x0 - dx * t, py - y0 - dy * t), cov = Math.max(0, Math.min(1, w + 0.5 - dist)); if (cov <= 0) continue;
      const o = yy * RW + ((xx % RW) + RW) % RW, v = Math.round(cov * 255); if (v > rv[o]) rv[o] = v; if (cov * dep > V[o]) V[o] = cov * dep;
    }
  };
  for (let k = 0; k < N; k++) {
    if ((k & 63) === 0) yield;
    if (h[k] <= 0 || acc[k] < T || lakeId[k] >= 0) continue;
    const q = down[k]; if (q < 0) continue;
    const i = k % HW, j = (k / HW) | 0, lat = Math.abs(((j + 0.5) / HH - 0.5)) * 180; if (lat > 78) continue;
    const i2 = q % HW, j2 = (q / HW) | 0, x0 = (i + 0.5) * SX, y0 = (j + 0.5) * SY; let x1 = (i2 + 0.5) * SX, y1 = (j2 + 0.5) * SY;
    if (x1 - x0 > RW / 2) x1 -= RW; else if (x0 - x1 > RW / 2) x1 += RW;
    const f = Math.log2(acc[k] / T), w = 0.35 + 0.3 * Math.min(4, f), dep = 0.45 + 0.14 * Math.min(4, f), nx = -(y1 - y0), ny = x1 - x0, jit = (hash(k, 3, s) - 0.5) * 0.8;
    const mx = (x0 + x1) / 2 + nx * jit * 0.5, my = (y0 + y1) / 2 + ny * jit * 0.5;
    seg(x0, y0, mx, my, w, dep); seg(mx, my, x1, y1, w, dep);
  }
  // the valley is wider and softer than the river: a blur of the line; the lake's edge softened too
  const blur = function* (a, r, passes) { const tmp = new Float32Array(RW * RH); for (let p = 0; p < passes; p++) { for (let j = 0; j < RH; j++) { if ((j & 7) === 0) yield; for (let i = 0; i < RW; i++) { let t = 0; for (let k = -r; k <= r; k++) t += a[j * RW + ((i + k + RW) % RW)]; tmp[j * RW + i] = t / (2 * r + 1); } } for (let j = 0; j < RH; j++) { if ((j & 7) === 0) yield; for (let i = 0; i < RW; i++) { let t = 0; for (let k = -r; k <= r; k++) t += tmp[Math.max(0, Math.min(RH - 1, j + k)) * RW + i]; a[j * RW + i] = t / (2 * r + 1); } } } };
  yield* blur(V, 2, 2); yield* blur(L, 2, 2);
  for (let o = 0; o < RW * RH; o++) { if ((o & 32767) === 0) yield; vl[o * 2] = Math.min(1, V[o] * 2.4); const l = clamp01((L[o] - 0.2) / 0.5); vl[o * 2 + 1] = l * l * (3 - 2 * l); }
  P.riv = { vl, r: rv, lakes: nLake };
}
/** The river's share (0..1) and the lake's (0..1) at a unit direction of a living world, for painting the map and the ground (the river as a line of the drainage; the lake as the basin cut into the terrain). */
export function riverAt(P, n) {
  if (!P.living) return 0;
  if (P.riv === undefined) buildRivers(P);
  if (!P.riv) return 0;
  rasterAt1(P.riv.r, n[0], n[1], n[2]);
  return RV1;
}
let RV1 = 0;
function rasterAt1(arr, x, y, z) {
  let fu = Math.atan2(z, x) / (Math.PI * 2) * RW - 0.5; if (fu < 0) fu += RW;
  let fv = rowOf(y); fv = fv < 0 ? 0 : fv > RH - 1 ? RH - 1 : fv;
  const i0 = Math.floor(fu), j0 = Math.floor(fv), i1 = i0 + 1 >= RW ? 0 : i0 + 1, j1 = j0 + 1 >= RH ? RH - 1 : j0 + 1, a = fu - i0, b = fv - j0;
  RV1 = ((arr[j0 * RW + i0] * (1 - a) + arr[j0 * RW + i1] * a) * (1 - b) + (arr[j1 * RW + i0] * (1 - a) + arr[j1 * RW + i1] * a) * b) / 255;
}
