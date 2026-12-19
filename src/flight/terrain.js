// Plate tectonics for generated rocky and living worlds: a seeded set of plates (spherical Voronoi on a warped sphere), each
// continental or oceanic, turning about a pole of its own. Where two meet, their relative motion makes the boundary: a
// folded range (continent against continent), a coastal range and a trench (ocean under continent), an island arc and a
// trench (ocean against ocean), a rift or a mid-ocean ridge (apart), a fault (sliding). The fields are worked out once per
// world on a padded cube map (bicubic, so the ground is continuous), and relief() adds noise on top at every scale.
// Heights are in units of the world's relief (1 = the highest range); the sea's level is 0 on a world with seas. Pure.
import { hash, strHash, fbm3, noise3 } from '../render/gfx.js';

const LEGACY = typeof process !== 'undefined' && !!process.env && process.env.SW_LEGACY_TERRAIN === '1';
const N = 64, PAD = 2, M = N + 2 * PAD, CH = 4;
const NO = ['gas_giant', 'ice_giant', 'water_world', 'star'];
/** The relief (km) a generated world's terrain stands to (the same as world3d.js systemScene's). */
export const reliefKmOf = (b) => (NO.includes(b.type) || b.kind === 'star' ? 0 : Math.min(8, (b.radiusKm || 3000) * 0.0012) * (b.type === 'icy' ? 0.6 : 1));
/** Whether a world gets plates: generated (no look of its own), solid, and big enough to have had a crust that moved. */
export const hasPlates = (b) => !LEGACY && !!b && !b.look && !b.authored && !NO.includes(b.type) && b.kind !== 'star' && (b.radiusKm || 0) >= 1500;

const FACES = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [1, 0, 0], [0, 1, 0]]];
const cache = new Map();
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const gauss = (d, s) => Math.exp(-(d / s) * (d / s));
const hump = (d, s) => { const t = d / s; return t * Math.exp(1 - t); }; // 0 at the boundary, 1 at s out, then fading

/** A world's plates and fields (cached by its seed key), or null where it has none. */
export function terrainFor(b, sysSeed) {
  if (!hasPlates(b)) return null;
  const key = `${sysSeed}:${b.id}`;
  let P = cache.get(key);
  if (P) return P;
  P = buildPlanet(b, strHash(key) % 100000);
  if (cache.size >= 24) cache.delete(cache.keys().next().value);
  cache.set(key, P);
  return P;
}

function buildPlanet(b, seed) {
  const R = b.radiusKm, living = b.type === 'earth_like', icy = b.type === 'icy' || b.type === 'ammonia';
  const r = (k) => hash(k, 77, seed);
  const np = (R >= 5000 ? 16 + Math.floor(r(1) * 9) : R >= 3000 ? 10 + Math.floor(r(1) * 7) : 5 + Math.floor(r(1) * 4));
  // seeds spread by best candidate: each the farthest of a few tries from those placed
  const plates = [];
  for (let i = 0; i < np; i++) {
    let best = null, bd = -1;
    for (let t = 0; t < 3; t++) {
      const z = r(100 + i * 40 + t * 3) * 2 - 1, a = r(101 + i * 40 + t * 3) * Math.PI * 2, rr = Math.sqrt(1 - z * z), c = [rr * Math.cos(a), rr * Math.sin(a), z];
      let md = 9; for (const p of plates) md = Math.min(md, Math.hypot(c[0] - p.c[0], c[1] - p.c[1], c[2] - p.c[2]));
      if (md > bd) { bd = md; best = c; }
    }
    const az = r(5000 + i * 7) * 2 - 1, aa = r(5001 + i * 7) * Math.PI * 2, ar = Math.sqrt(1 - az * az), sp = 0.35 + 0.65 * r(5002 + i * 7);
    plates.push({ c: best, om: [ar * Math.cos(aa) * sp, ar * Math.sin(aa) * sp, az * sp], cont: r(6000 + i) < (living ? 0.42 : 0.5), base: 0 });
  }
  if (!plates.some((p) => p.cont)) plates[0].cont = true;
  if (!plates.some((p) => !p.cont)) plates[plates.length - 1].cont = false;
  for (const [i, p] of plates.entries()) p.base = living ? (p.cont ? 0.12 + 0.1 * r(7000 + i) : -0.42 - 0.1 * r(7001 + i)) : (p.cont ? 0.3 + 0.12 * r(7000 + i) : -0.34 - 0.1 * r(7001 + i));
  const pairs = [];
  for (let i = 0; i < np; i++) { pairs.push([]); for (let j = 0; j < np; j++) { const d = [plates[i].c[0] - plates[j].c[0], plates[i].c[1] - plates[j].c[1], plates[i].c[2] - plates[j].c[2]], l = Math.hypot(...d) || 1; pairs[i].push([d[0] / l, d[1] / l, d[2] / l]); } }
  const hot = []; // hotspots: shield volcanoes
  if (b.volcanism || r(9) < 0.25) for (let i = 0; i < 2 + Math.floor(r(10) * 3); i++) { const z = r(200 + i) * 2 - 1, a = r(210 + i) * Math.PI * 2, rr = Math.sqrt(1 - z * z); hot.push({ c: [rr * Math.cos(a), rr * Math.sin(a), z], h: 0.22 + 0.25 * r(220 + i), s: 0.035 + 0.03 * r(230 + i) }); }
  const P = { seed, plates, pairs, hot, living, icy, amp: icy ? 0.55 : 1, grid: null, stripe: 0.02 + 0.01 * r(11), seaFrac: 0.55 + 0.2 * r(12), k1: 0.34, k2: 0.16 };
  P.grid = new Float32Array(6 * M * M * CH); P.built = new Uint8Array(6);
  // the sea's level: a share of the ground under it (a world with seas), else the middle of the heights, from a coarse sample of every face
  const tmp = new Float64Array(CH), tot = [], K = 12;
  for (let f = 0; f < 6; f++) for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) { const d = faceDir(f, (2 * i + 1) / K - 1, (2 * j + 1) / K - 1); fieldAt(P, d[0], d[1], d[2], tmp); tot.push(tmp[0] + tmp[1]); }
  tot.sort((p, q) => p - q);
  P.shift = tot[Math.floor(tot.length * (living ? P.seaFrac : 0.5))] || 0;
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
  for (let i = 0; i < np; i++) { const d = qx * pl[i].c[0] + qy * pl[i].c[1] + qz * pl[i].c[2]; dots[i] = d; if (d > da) { da = d; a = i; } }
  let sw = 0, sb = 0;
  for (let i = 0; i < np; i++) { const dd = dots[i] - da; if (dd < -0.4) continue; const e = Math.exp(dd / 0.05); sw += e; sb += e * pl[i].base; }
  let up = 0, mt = 0, dsel = 0.5, best = 0;
  const A = pl[a], amp = P.amp;
  for (let b = 0; b < np; b++) {
    if (b === a || dots[b] < da - 0.45) continue;
    const m = P.pairs[a][b], d = Math.asin(Math.max(-1, Math.min(1, qx * m[0] + qy * m[1] + qz * m[2])));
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
      u += Wc * (0.75 * gauss(d, 0.08) + 0.14 * gauss(d, 0.18)); mm += Wc * gauss(d, 0.09);
      u += Wd * (-0.09 * gauss(d, 0.07) + 0.1 * hump(d, 0.08)); mm += Wd * 0.2 * hump(d, 0.08);
    } else if (A.cont) { // coastal range over a trench
      u += Wc * 0.62 * hump(d, 0.035); mm += Wc * hump(d, 0.04);
    } else if (B.cont) { // the trench on the ocean's side
      u -= Wc * 0.5 * hump(d, 0.015);
    } else { // ocean against ocean: an arc on the overriding plate (the lower index), a trench on the other
      const arc = a < b ? Wc * 0.8 * hump(d, 0.04) * (0.15 + 0.85 * smooth(0.4, 0.58, noise3(x * 22, y * 22, z * 22, s + 17))) : 0;
      u += arc - (a < b ? 0 : Wc * 0.5 * hump(d, 0.015)); if (a < b) mm += Wc * 0.5 * hump(d, 0.04);
      u += Wd * 0.24 * gauss(d, 0.09); mm += Wd * 0.2 * gauss(d, 0.08); // the mid-ocean ridge
    }
    if (!(A.cont && B.cont) && A.cont !== B.cont) u += 0; // (a margin pulling apart: nothing more than the base's own slope)
    const jog = (noise3(x * 30, y * 30, z * 30, s + 19) > 0.5 ? 1 : -1) * 0.012; // transform: a fault whose line steps aside
    u -= Wt * 0.03 * gauss(d + jog, 0.02); mm += Wt * 0.12 * gauss(d, 0.03);
    up += u * amp; mt += mm;
    const sc = Math.abs(u) + mm;
    if (sc > best) { best = sc; dsel = d; }
  }
  for (const h of P.hot) { const d = Math.acos(Math.min(1, x * h.c[0] + y * h.c[1] + z * h.c[2])); up += h.h * gauss(d, h.s); }
  out[0] = sb / sw; out[1] = up; out[2] = dsel; out[3] = Math.min(1, mt * amp);
  return a;
}

/** The plate under a direction, with the field there: { plate, base, uplift, d, mountain }. */
export function plateInfo(P, n) {
  const o = new Float64Array(CH), plate = fieldAt(P, n[0], n[1], n[2], o);
  return { plate, base: o[0] - P.shift, uplift: o[1], d: o[2], mountain: o[3], cont: P.plates[plate].cont };
}

const G = new Float64Array(CH);
var DOTS = new Float64Array(64);
const cub = (t, p0, p1, p2, p3) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
/** The cube map's four fields, bicubic, at a unit direction (into G). */
function sample(P, x, y, z) {
  const ax = Math.abs(x), ay = Math.abs(y), az = Math.abs(z);
  const f = ax >= ay && ax >= az ? (x > 0 ? 0 : 1) : ay >= az ? (y > 0 ? 2 : 3) : (z > 0 ? 4 : 5);
  if (!P.built[f]) buildFace(P, f);
  const [nn, ss, tt] = FACES[f], dn = x * nn[0] + y * nn[1] + z * nn[2];
  const u = Math.atan((x * ss[0] + y * ss[1] + z * ss[2]) / dn) * 4 / Math.PI, v = Math.atan((x * tt[0] + y * tt[1] + z * tt[2]) / dn) * 4 / Math.PI;
  const gu = (u + 1) * 0.5 * N - 0.5 + PAD, gv = (v + 1) * 0.5 * N - 0.5 + PAD, i0 = Math.floor(gu), j0 = Math.floor(gv), fu = gu - i0, fv = gv - j0, g = P.grid, base = f * M * M;
  for (let c = 0; c < CH; c++) {
    const col = (j) => { const o = (base + j * M + i0 - 1) * CH + c; return cub(fu, g[o], g[o + CH], g[o + 2 * CH], g[o + 3 * CH]); };
    G[c] = cub(fv, col(j0 - 1), col(j0), col(j0 + 1), col(j0 + 2));
  }
}

/**
 * The ground's height at a unit direction, in units of the world's relief (sea level 0 on a world with seas): the plates'
 * fields, the folded ridges along a range, the lowlands smooth and the mountains rough. fine: the small scales too (the
 * ground's own; the painted map takes the coarse).
 */
export function terrainUnit(P, n, fine = true) {
  const x = n[0], y = n[1], z = n[2], s = P.seed;
  sample(P, x, y, z);
  const m = Math.max(0, Math.min(1, G[3])), d = G[2];
  let h = G[0] + G[1] - P.shift;
  h += (fbm3(x * 2.6 + 11, y * 2.6 + 7, z * 2.6, s + 1, 3) - 0.5) * P.k1 + (fbm3(x * 9 + 4, y * 9, z * 9 - 3, s + 2, 3) - 0.5) * P.k2;
  const land = smooth(0.02, 0.14, h), old = 1 - Math.abs(fbm3(x * 4 + 2, y * 4, z * 4 - 1, s + 6, 3) * 2 - 1), basin = fbm3(x * 3.2 - 5, y * 3.2 + 1, z * 3.2, s + 8, 2) - 0.5;
  h += land * (old * old * old * 0.2 - 0.05 + basin * 0.22); // (fossil belts, eroded; low basins)
  const hi = clamp01((h - 0.02) / 0.5), rough = (h < -0.05 ? 0.2 : 0.32 + 0.68 * Math.max(m, hi)) * (P.icy ? 0.7 : 1);
  if (m > 0.02) {
    const warp = fbm3(x * 24, y * 24, z * 24, s + 3, 2) - 0.5, st = 1 - Math.abs(Math.sin(Math.PI * (d / P.stripe + warp * 1.6)));
    const rr = 1 - Math.abs(fbm3(x * 80 + 9, y * 80, z * 80 - 5, s + 4, 3) * 2 - 1);
    h += m * (0.3 * rr * rr + 0.16 * st * st * (0.4 + rr) - 0.06);
  }
  if (fine) {
    const mid = fbm3(x * 40, y * 40, z * 40, s + 5, 3) - 0.5, ridge = 0.5 - Math.abs(fbm3(x * 300, y * 300, z * 300, s + 7, 3) - 0.5) * 2, hill = fbm3(x * 2500, y * 2500, z * 2500, s + 9, 2) - 0.5;
    h += rough * (mid * 0.3 + ridge * 0.24 * (0.5 + Math.max(0, mid) * 3) + hill * 0.08);
  }
  const a = Math.abs(h); return a > 0.7 ? Math.sign(h) * (0.7 + 0.3 * Math.tanh((a - 0.7) / 0.3)) : h; // (the highest peaks and deepest trenches soften toward 1: relief stays within its bounds)
}
