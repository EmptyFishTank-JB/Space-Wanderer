// A line-for-line JS twin of the height function in gpu-terrain-glsl.js (HEIGHT_LIB), reading ONLY what the card is given (terrainParams: the plates' padded cube map, the islands, the drainage raster, the craters,
// the sea mask and a few numbers), never the world's own objects. The tests compare it with relief() (the function the wheels, the saves and the mesh of the near ground stand on) at many points, so a
// fault in what the card is sent (a layout, a missing term) shows in Node, and tools/terrain-gpu-check.mjs compares the card's own output with both. Pure.
import { noise3, fbm3 } from '../render/gfx.js';
import { landforms } from './landforms.js';
import { dryBase3, roomOf, fades, applyFlats3 } from './terrain3.js';
import { impactsAt, impactMask, applyImpacts, youngMask, YOUNG } from './impacts.js';
import { dryLand, dryDamp } from './drylands.js';
import { riversAt, applyRivers } from './rivers.js';

const PI = Math.PI, M = 72, CH = 4, PAD = 4, SEAM = 0.075;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const FN = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], FS = [[0, 1, 0], [0, 1, 0], [1, 0, 0], [1, 0, 0], [1, 0, 0], [1, 0, 0]], FT = [[0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 0, 1], [0, 1, 0], [0, 1, 0]];
const cub = (t, p0, p1, p2, p3) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function sampleFace(grid, f, d, out) {
  const dn = dot(d, FN[f]), u = (Math.atan(dot(d, FS[f]) / dn) * 4) / PI, v = (Math.atan(dot(d, FT[f]) / dn) * 4) / PI;
  const gu = (u + 1) * 0.5 * 64 - 0.5 + PAD, gv = (v + 1) * 0.5 * 64 - 0.5 + PAD, fi = Math.floor(gu), fj = Math.floor(gv), fu = gu - fi, fv = gv - fj;
  const at = (i, j, c) => grid[((f * M + clamp(j, 0, M - 1)) * M + clamp(i, 0, M - 1)) * CH + c];
  for (let c = 0; c < CH; c++) {
    const row = (j) => cub(fu, at(fi - 1, j, c), at(fi, j, c), at(fi + 1, j, c), at(fi + 2, j, c));
    out[c] = cub(fv, row(fj - 1), row(fj), row(fj + 1), row(fj + 2));
  }
  return Math.max(Math.abs(u), Math.abs(v));
}
function faceIdx(d) {
  const ax = Math.abs(d[0]), ay = Math.abs(d[1]), az = Math.abs(d[2]);
  return ax >= ay && ax >= az ? (d[0] > 0 ? 0 : 1) : ay >= az ? (d[1] > 0 ? 2 : 3) : d[2] > 0 ? 4 : 5;
}
function plateField(grid, d) {
  const f = faceIdx(d), G = [0, 0, 0, 0], m = sampleFace(grid, f, d, G);
  if (m < 1 - SEAM) return G;
  const a = f >> 1, o1 = a === 0 ? 1 : 0, o2 = a === 2 ? 1 : 2, k = Math.abs(d[o1]) >= Math.abs(d[o2]) ? o1 : o2, f2 = k * 2 + (d[k] > 0 ? 0 : 1), G2 = [0, 0, 0, 0];
  sampleFace(grid, f2, d, G2);
  let w = (1 - m) / SEAM; w = w < 0 ? 0 : w;
  const t = 0.5 + 0.5 * (w * w * (3 - 2 * w));
  return G.map((g, c) => g * t + G2[c] * (1 - t));
}
/** Version 3's: every face that reaches the direction, weighted (terrain.js sample3). */
function plateField3(grid, d) {
  const M_ = Math.max(Math.abs(d[0]), Math.abs(d[1]), Math.abs(d[2])), sum = [0, 0, 0, 0], g = [0, 0, 0, 0];
  let tot = 0;
  for (let k = 0; k < 3; k++) {
    const w = smth(1 - SEAM, 1, (Math.atan(Math.abs(d[k]) / M_) * 4) / PI);
    if (!(w > 0)) continue;
    sampleFace(grid, k * 2 + (d[k] > 0 ? 0 : 1), d, g);
    for (let c = 0; c < CH; c++) sum[c] += g[c] * w;
    tot += w;
  }
  return sum.map((x) => x / tot);
}
function rivAt(riv, d) {
  let fu = (Math.atan2(d[2], d[0]) / (PI * 2)) * 1024 - 0.5;
  if (fu < 0) fu += 1024;
  const fv = clamp((Math.asin(clamp(d[1], -1, 1)) / PI + 0.5) * 512 - 0.5, 0, 511);
  const i0 = Math.floor(fu), j0 = Math.floor(fv), i1 = i0 + 1 >= 1024 ? 0 : i0 + 1, j1 = j0 + 1 >= 512 ? 511 : j0 + 1, a = fu - i0, b = fv - j0;
  return [0, 1].map((c) => (riv[(j0 * 1024 + i0) * 2 + c] * (1 - a) + riv[(j0 * 1024 + i1) * 2 + c] * a) * (1 - b) + (riv[(j1 * 1024 + i0) * 2 + c] * (1 - a) + riv[(j1 * 1024 + i1) * 2 + c] * a) * b);
}
const soften = (h) => { const a = Math.abs(h); return a > 0.7 ? Math.sign(h) * (0.7 + 0.3 * Math.tanh((a - 0.7) / 0.3)) : h; };

/** terrain.js shape() up to the fine octaves: { h: the smooth ground before the soft clamp, rough, mount, river }. */
function shapeCoarse(p, d, three = false) {
  const [x, y, z] = d, P = p.P, s = P.seed, G = three ? plateField3(p.grid, d) : plateField(p.grid, d), m = clamp(G[3], 0, 1), dd = G[2];
  let h = G[0] + G[1] - P.shift;
  h += (fbm3(x * 2.6 + 11, y * 2.6 + 7, z * 2.6, s + 1, 3) - 0.5) * P.k1 + (fbm3(x * 9 + 4, y * 9, z * 9 - 3, s + 2, 3) - 0.5) * P.k2;
  for (const c of p.isl) { const dt = x * c.c[0] + y * c.c[1] + z * c.c[2]; if (dt > c.cut) { const t = p.pg32 ? (x - c.c[0]) ** 2 + (y - c.c[1]) ** 2 + (z - c.c[2]) ** 2 : 2 - 2 * dt; h += c.h * Math.exp(-t / (c.s * c.s)); } }
  const land = smth(0.02, 0.14, h), inland = smth(0.08, 0.3, h), old = 1 - Math.abs(fbm3(x * 4 + 2, y * 4, z * 4 - 1, s + 6, 3) * 2 - 1), basin = fbm3(x * 3.2 - 5, y * 3.2 + 1, z * 3.2, s + 8, 2) - 0.5;
  const plat = smth(0.54, 0.64, fbm3(x * 1.8 + 5, y * 1.8, z * 1.8 + 3, s + 31, 2)), old2 = 1 - Math.abs(fbm3(x * 7 - 3, y * 7 + 2, z * 7, s + 32, 3) * 2 - 1);
  h += land * (old * old * old * 0.26 - 0.05 + basin * 0.3) + inland * (plat * 0.15 + 0.07 * old2 * old2 * old2 * old2 * (1 - plat * 0.6));
  if (h < 0) { const a = -h; h = -a * (0.45 + 0.55 * smth(0.08, 0.4, a)); }
  const hi = clamp((h - 0.02) / 0.5, 0, 1), rough = (h < -0.05 ? 0.2 : 0.32 + 0.68 * Math.max(m, hi)) * (P.icy ? 0.7 : 1), hc = h + 0.11 * m;
  if (m > 0.02) {
    const warp = fbm3(x * 24, y * 24, z * 24, s + 3, 2) - 0.5, st = 1 - Math.abs(Math.sin(PI * (dd / P.stripe + warp * 1.6))), rr = 1 - Math.abs(fbm3(x * 80 + 9, y * 80, z * 80 - 5, s + 4, 3) * 2 - 1);
    h += m * (0.3 * rr * rr + 0.16 * st * st * (0.4 + rr) - 0.06);
  }
  if (h > 0.3) h = 0.3 + (h - 0.3) * 0.6;
  let river = 0;
  if (p.rivOn) { const [v, l] = rivAt(p.riv, d); river = Math.max(v, l); if (v > 0 && h > 0) h -= Math.min(0.034 * v, 0.6 * h); if (l > 0) h += (-0.045 - h) * l; }
  return { h, rough, mount: m, river, hc };
}
function shapeFine(p, d, h, rough) {
  const [x, y, z] = d, s = p.P.seed;
  const mid = fbm3(x * 40, y * 40, z * 40, s + 5, 3) - 0.5, ridge = 0.5 - Math.abs(fbm3(x * 300, y * 300, z * 300, s + 7, 3) - 0.5) * 2, hill = fbm3(x * 2500, y * 2500, z * 2500, s + 9, 2) - 0.5;
  return h + rough * (mid * 0.3 + ridge * 0.24 * (0.5 + Math.max(0, mid) * 3) + hill * 0.08);
}
function craterRelief(p, n) {
  let h = 0;
  for (const C of p.craters) {
    const d = dot(n, C.n);
    if (d < C.cosOut) continue;
    const th = Math.acos(Math.min(1, d)) / C.rad, depth = Math.min(p.R * C.rad * 0.05, p.relief * 1.2);
    h += th < 0.84 ? -depth * (1 - (th / 0.84) ** 2) * 0.9 + depth * 0.1 : depth * 0.35 * Math.max(0, 1 - Math.abs(th - 0.92) / 0.23);
  }
  return h;
}
function maskWet(p, td) {
  const [TW, TH] = p.TEX, lat = Math.asin(clamp(td[1], -1, 1)), lon = Math.atan2(td[2], td[0]);
  let fu = (lon / (PI * 2)) * TW; fu -= Math.floor(fu / TW) * TW;
  const fv = clamp((lat / PI + 0.5) * (TH - 1), 0, TH - 1), i0 = Math.floor(fu), j0 = Math.floor(fv), i1 = (i0 + 1) % TW, j1 = Math.min(TH - 1, j0 + 1), a = fu - i0, b = fv - j0, M_ = p.sea;
  return 0.5 - ((M_[j0 * TW + i0] * (1 - a) + M_[j0 * TW + i1] * a) * (1 - b) + (M_[j1 * TW + i0] * (1 - a) + M_[j1 * TW + i1] * a) * b);
}

/** The height (km over the sea's level: relief() without the settlements' flats) at a body-fixed unit direction n, and the sea's sign (m: under 0 is open sea), from terrainParams' numbers only. */
export function terrainAtRef(p, n) {
  const R = p.relief, td = [dot(n, p.e1), dot(n, p.ax), dot(n, p.e2)];
  let raw, coarseU = 1;
  if (p.plates) {
    const { h: hc, rough } = shapeCoarse(p, td), c = soften(hc);
    let u = soften(shapeFine(p, td, hc, rough));
    coarseU = c;
    if (p.seas > 0 && u < 0.55) { const k = c <= 0 ? 0 : c >= 0.06 ? 1 : (c / 0.06) ** 2 * (3 - 2 * (c / 0.06)); u = c + (u - c) * k; }
    raw = clamp(R * u + (noise3(n[0] * 30000, n[1] * 30000, n[2] * 30000, p.bodySeed + 11) - 0.5) * Math.min(0.02, R * 0.0025) + craterRelief(p, n), -1.09 * R, 1.09 * R);
  } else {
    const [x, y, z] = n, s = p.bodySeed;
    const spine = (1 - Math.abs(fbm3(x * 9 + 3, y * 9, z * 9 - 2, s + 13, 3) * 2 - 1)) ** 4, big = fbm3(x * 3 + 11, y * 3 + 7, z * 3, s, 4) - 0.5, mid = fbm3(x * 40, y * 40, z * 40, s + 5, 3) - 0.5;
    const ridge = 0.5 - Math.abs(fbm3(x * 300, y * 300, z * 300, s + 7, 3) - 0.5) * 2, hill = fbm3(x * 2500, y * 2500, z * 2500, s + 9, 2) - 0.5, bump = noise3(x * 30000, y * 30000, z * 30000, s + 11) - 0.5;
    raw = R * (big * 1.4 + mid * 0.3 + ridge * 0.24 * (0.5 + Math.max(0, mid) * 3) + hill * 0.08 + spine * 0.35) + bump * Math.min(0.02, R * 0.0025) + craterRelief(p, n);
  }
  let hKm = raw, wetM = 1000;
  if (p.seas === 2) { wetM = coarseU * R * 1000; hKm = coarseU < 0 ? 0 : Math.max(raw, 0.004); }
  else if (p.seas === 1) { const w = maskWet(p, td); wetM = w * 1000; hKm = w < 0 ? 0 : Math.max(raw, 0.004); }
  for (const fl of p.flats || []) { // (world3d.js reliefOver's settlements' flats; the distance by the chord, as the card's float32 wants)
    const d = 2 * Math.asin(Math.min(1, Math.hypot(n[0] - fl.n[0], n[1] - fl.n[1], n[2] - fl.n[2]) * 0.5)) * p.R;
    if (d < fl.r * 2.2) { const k = clamp((fl.r * 2.2 - d) / (fl.r * 1.2), 0, 1); hKm += (fl.h - hKm) * k * k * (3 - 2 * k); }
  }
  return { hKm, wetM };
}

/**
 * Version 3 (terrain3.js heightSmooth3) from terrainParams' numbers only, at vertex spacing sM (m): { hKm (at that spacing), parKm (at twice it), wetM }.
 */
export function terrainAtRef3(p, n, sM) {
  const R = p.relief, td = [dot(n, p.e1), dot(n, p.ax), dot(n, p.e2)];
  let u, rough, mount = 0, river = 0, kc = 1, wet = false, wetM = 1000;
  if (p.plates) {
    const B = shapeCoarse(p, td, true);
    u = B.h; rough = B.rough; mount = B.mount; river = B.river;
    if (p.seas === 2) { wetM = u * R * 1000; wet = u < 0; }
    if (p.seas > 0) kc = smth(0, 0.06, p.pg32 ? B.hc : u); // (terrain version 4: the coast's fade from the ground without the ranges' fine ridges, which a float32 card cannot hold to a meter there)
  } else [u, rough] = dryBase3(p.geo.seed, n[0], n[1], n[2]);
  if (p.seas === 1) { const w = maskWet(p, td); wetM = w * 1000; wet = w < 0; if (!p.plates) kc = smth(0.02, 0.45, w); }
  if (wet) { const h = applyFlats3(0, n, p.R, p.flats); return { hKm: h, parKm: h, wetM }; }
  const base = R * u, f = fades(n, p.R, p.flats, kc, river), Rm = p.R * 1000;
  const px = n[0] * Rm, py = n[1] * Rm, pz = n[2] * Rm, regs = p.dry, D = { own: 0, par: 0, pw: 0, pl: 0, flags: [0, 0, 0, 0] };
  const fl = (p.imp && p.imp.flat) || 0, list = impactsAt(p.imp, n, sM, false, []), m0 = Math.max(fl, list.length ? impactMask(list, px, py, pz, Rm, sM) : 0), m1 = Math.max(fl, list.length ? impactMask(list, px, py, pz, Rm, 2 * sM) : 0); // (stage 4: impacts.js, terrain3.js height3)
  const damp = regs && regs.count ? dryDamp(regs, p.geo, px, py, pz) * f.kDry : 0;
  const L = landforms(p.geo, px, py, pz, sM, mount, rough, f.fadeK * (1 - damp), f.detailK * (1 - 0.85 * damp) * (1 - 0.5 * m0), roomOf(u), [0, 0], m0);
  if (m1 !== m0) L[1] = landforms(p.geo, px, py, pz, sM, mount, rough, f.fadeK * (1 - damp), f.detailK * (1 - 0.85 * damp) * (1 - 0.5 * m1), roomOf(u), [0, 0], m1)[1];
  if (regs && regs.count) dryLand(regs, p.geo, px, py, pz, sM, f.kDry, D);
  const hb0 = base * 1000 + L[0] + D.own, hb1 = base * 1000 + L[1] + D.par, A = list.length ? applyImpacts(list, px, py, pz, Rm, sM, hb0, hb1, true, {}) : { h0: 0, h1: 0, br: 0, dk: 0 };
  let q0 = hb0 + A.h0 * kc, q1 = hb1 + A.h1 * kc;
  q0 += (D.pl - q0) * D.pw; q1 += (D.pl - q1) * D.pw;
  const rl = p.rv ? riversAt(p.rv, n, sM, []) : [], RV = rl.length ? applyRivers(rl, px, py, pz, n[0], n[1], n[2], sM, q0, q1, true, {}, list.length && youngMask(list, px, py, pz, Rm) ? YOUNG : null) : { h0: q0, h1: q1, wet: 0, dry: 0 }; // (stage 5: rivers.js)
  RV.h0 = q0 + (RV.h0 - q0) * (1 - D.pw); RV.h1 = q1 + (RV.h1 - q1) * (1 - D.pw);
  const at = (q) => { let h = q / 1000; if (p.seas) h = Math.max(h, 0.004); return applyFlats3(h, n, p.R, p.flats); };
  return { hKm: at(RV.h0), parKm: at(RV.h1), wetM, flags: D.flags, marks: [A.br, A.dk], riv: [RV.wet, RV.dry] };
}
