// Terrain version 3's dry land and wind (docs/terrain/landforms-plan.md stage 3): dune fields (barchan, transverse, linear, star), mesas and buttes, escarpments with alluvial fans at their foot,
// yardangs, badlands, playas and desert pavement. Every one lives in a REGION (a circle on the ground with its own wind, size and seed): a short list a world, made once on the processor
// (dry-regions.js) and read by both twins, this one and gpu-terrain-dry-glsl.js (same numbers, same order). A region's own coordinates are x along its wind, y across, in meters, worked from the
// point's offset to the region's middle (an integer 1024 m cell and the rest, as landforms.js's noise), so the card loses nothing. Band limit: every profile widens its steepest step to 1.4 vertex
// spacings, and what a grid cannot carry fades to its mean. Pure.
import { gnoise, lhash, eMinOf } from './landforms.js';

export const DRY_KIND = { erg: 1, mesa: 2, scarp: 3, yardang: 4, badlands: 5, playa: 6, pavement: 7 };
export const DUNE = { barchan: 0, transverse: 1, linear: 2, star: 3 };
/** Regions a world holds at most, and the floats of one (four texels). */
export const MAX_DRY = 96, DRY_FLOATS = 16;
/** The slopes (rise per meter): a dune's windward side about 10 degrees (15 in its middle), its slip face 35.5 (over the Beetle's 34), a cliff 72, talus 33 (under 34: it can be climbed). */
export const WINDWARD = 0.1763, SLIP = 0.7133, CLIFF = 3.08, TALUS = 0.6494;
const LINEAR_SIDE = 0.404;

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const fract = (v) => v - Math.floor(v);

/** A feature cell's own number 0..1 (the k-th of them). */
const rnd = (seed, i, j, k) => (lhash(i, j, k, seed) >>> 8) / 16777216;

/**
 * The regions as the numbers both twins read. list: [{ kind, sub, n (unit), d (the wind's unit tangent at n: where it blows to), rM (m), lam (m), h (m), a, seed }], Rm the world's radius (m).
 */
export function packRegions(list, Rm, out = new Float32Array(MAX_DRY * DRY_FLOATS)) {
  list.slice(0, MAX_DRY).forEach((g, i) => {
    const o = i * DRY_FLOATS, c = [g.n[0] * Rm, g.n[1] * Rm, g.n[2] * Rm], ci = c.map((v) => Math.floor(v / 1024));
    out[o] = ci[0]; out[o + 1] = ci[1]; out[o + 2] = ci[2]; out[o + 3] = g.kind + 8 * (g.sub || 0);
    out[o + 4] = c[0] - ci[0] * 1024; out[o + 5] = c[1] - ci[1] * 1024; out[o + 6] = c[2] - ci[2] * 1024; out[o + 7] = g.rM;
    out[o + 8] = g.d[0]; out[o + 9] = g.d[1]; out[o + 10] = g.d[2]; out[o + 11] = g.lam;
    out[o + 12] = g.h; out[o + 13] = g.seed % 1000003; out[o + 14] = g.a ?? 0.5; out[o + 15] = g.vary ? 1 : 0; // (vary: a transverse field's spacing wanders, its crests break: terrain version 4)
  });
  return out;
}

/** What a region is at a point: its local x, y (m), and its weight there (1 inside, 0 outside, the edge wandering). Null where the point is out of reach. */
function reach(f, o, px, py, pz, G, edge) {
  const rx = px - (f[o] * 1024 + f[o + 4]), ry = py - (f[o + 1] * 1024 + f[o + 5]), rz = pz - (f[o + 2] * 1024 + f[o + 6]), r = f[o + 7];
  if (rx * rx + ry * ry + rz * rz > 1.69 * r * r) return null;
  const cx = f[o] * 1024 + f[o + 4], cy = f[o + 1] * 1024 + f[o + 5], cz = f[o + 2] * 1024 + f[o + 6], il = 1 / Math.sqrt(cx * cx + cy * cy + cz * cz), nx = cx * il, ny = cy * il, nz = cz * il;
  const dx = f[o + 8], dy = f[o + 9], dz = f[o + 10], tx = ny * dz - nz * dy, ty = nz * dx - nx * dz, tz = nx * dy - ny * dx;
  const x = rx * dx + ry * dy + rz * dz, y = rx * tx + ry * ty + rz * tz;
  if (edge.v === undefined) edge.v = gnoise(px, py, pz, 13, G.keys[TAG_DRY_EDGE][13]);
  const rr = (Math.sqrt(x * x + y * y) * (1 + 0.22 * edge.v)) / r;
  return { x, y, rr, w: 1 - smooth(0.7, 1, rr) };
}
export const TAG_DRY_EDGE = 13, TAG_DRY_A = 14, TAG_DRY_B = 15, TAG_DRY_C = 16;

/** The share of the ranges' and the detail's height the ground under these regions gives up (sand fills it, or it lies flat): 0 none, 1 all. */
export function dryDamp(regs, G, px, py, pz) {
  const f = regs.data, edge = {};
  let damp = 0;
  for (let i = 0; i < regs.count; i++) {
    const o = i * DRY_FLOATS, code = f[o + 3], kind = code % 8, sub = (code / 8) | 0;
    const g = reach(f, o, px, py, pz, G, edge);
    if (!g) continue;
    const k = kind === 1 ? (sub === DUNE.barchan ? 0.7 : 1) : kind === 6 ? 1 : kind === 4 ? 0.7 : kind === 2 ? 0.55 : kind === 3 ? 0.5 : kind === 5 ? 0.4 : 0;
    damp = Math.max(damp, k * (kind === 6 ? 1 - smooth(0.8, 1.05, g.rr) : g.w));
  }
  return damp;
}

// ───────── the profiles: x along the wind, y across (m), sp the grid's spacing (m); what comes back is the height (m) ─────────
const noiseAt = (G, tag, p, e) => gnoise(p[0], p[1], p[2], Math.max(3, Math.min(19, e)), G.keys[tag][Math.max(3, Math.min(19, e))]);
const log2i = (v) => Math.round(Math.log2(v));

function transverse(G, p, x, y, lam, h, sp, d, vary = 0) {
  const e = log2i(3 * lam);
  // (vary (a region of terrain version 4's planet generator): the spacing wanders along the wind, a quarter or so either way over a dozen crests, each crest still its own spacing's shape (its faces
  // at their angles: the wander is slow, so the spacing hardly changes within a crest); and each crest breaks off here and there along its length, flat sand between (a crest's height is its own,
  // changing only from one crest to the next where the ground between them is flat, so no face steepens). Without it every crest along the wind is the last one again: a ruled field)
  let u0 = 0, lamL = lam;
  if (vary) {
    const dl = 0.5 * lam, n0 = noiseAt(G, TAG_DRY_A, p, e + 3), n1 = noiseAt(G, TAG_DRY_A, [p[0] + d[0] * dl, p[1] + d[1] * dl, p[2] + d[2] * dl], e + 3);
    u0 = 2.5 * n0; lamL = lam / Math.max(0.6, 1 + 5 * (n1 - n0)); // (the spacing from the phase's own slope along the wind, 2.5 lam dn/dx)
  }
  p = [p[0] - d[0] * x, p[1] - d[1] * x, p[2] - d[2] * x]; // (the noises change along the crests only: every face keeps its angle)
  const u = x / lam + u0 + 0.9 * noiseAt(G, TAG_DRY_A, p, e) + 0.18 * noiseAt(G, TAG_DRY_B, p, e - 2);
  const hm0 = Math.min(h * (0.6 + 0.4 * clamp01(0.5 + 1.2 * noiseAt(G, TAG_DRY_C, p, e - 1))), lamL / 7.7);
  let hm = hm0, kMean = 1;
  if (vary) { const c = (((Math.floor(u) % 61) + 61) % 61) * lam * 2.3; hm = hm0 * smooth(-0.35, 0.1, noiseAt(G, TAG_DRY_B, [p[0] + d[0] * c, p[1] + d[1] * c, p[2] + d[2] * c], e)); kMean = BREAK_MEAN; }
  const X = fract(u) * lamL, Lw = Math.max(hm / WINDWARD, 1.4 * sp), Ls = Math.max(hm / SLIP, 1.4 * sp);
  let v = 0;
  if (X < Lw) { const t = X / Lw; v = hm * t * t * (3 - 2 * t); } else if (X < Lw + Ls) v = hm * (1 - (X - Lw) / Ls);
  // (what a grid too coarse for the crests carries: their mean, with the unbroken crest's faces and the breaks' mean share)
  const mean = vary ? (hm0 * kMean * 0.5 * (Math.max(hm0 / WINDWARD, 1.4 * sp) + Math.max(hm0 / SLIP, 1.4 * sp))) / lamL : (hm * 0.5 * (Lw + Ls)) / lamL;
  return mix(v, mean, smooth(lamL / 14, lamL / 5, sp));
}
/** What a varied transverse field's breaks leave of its crests' cross-section, on average (it goes as the height squared: smooth(-0.35, 0.1, n)^2 over the noise's spread is 0.59; a coarse grid's mean against the fine one's, tests/planet-rivers-dunes.test.mjs). */
export const BREAK_MEAN = 0.6;
function linear(G, p, x, y, lam, h, sp) {
  const e = log2i(3 * lam);
  const q = y / lam + 0.5 * noiseAt(G, TAG_DRY_A, p, e) + 0.1 * noiseAt(G, TAG_DRY_B, p, e - 2);
  const hm = Math.min(h * (0.65 + 0.35 * clamp01(0.5 + 1.4 * noiseAt(G, TAG_DRY_C, p, e - 2))), lam * LINEAR_SIDE * 0.46);
  const s = fract(q) - 0.5, D = Math.abs(s) * lam, L = Math.max((hm / LINEAR_SIDE) * (s > 0 ? 1 : 0.75), 1.4 * sp);
  const t = Math.max(0, 1 - D / L);
  return mix(hm * t * (0.55 + 0.45 * t), (hm * L * 0.8) / lam, smooth(lam / 12, lam / 4, sp));
}
function barchan(G, p, x, y, lam, h, sp, seed, dens) {
  const i0 = Math.floor(x / lam), j0 = Math.floor(y / lam);
  let v = 0;
  for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
    if (rnd(seed, i, j, 0) >= dens) continue;
    const H = h * (0.45 + 0.55 * rnd(seed, i, j, 3)), W = Math.min(6 * H, 0.45 * lam);
    const dx = x - (i + 0.2 + 0.6 * rnd(seed, i, j, 1)) * lam, dy = y - (j + 0.2 + 0.6 * rnd(seed, i, j, 2)) * lam, s = dy / W;
    if (s <= -1 || s >= 1) continue;
    const hy = H * (1 - s * s), d = dx - 0.9 * W * s * s;
    if (d <= 0) { const t = 1 + d / Math.max(hy / WINDWARD, 1.4 * sp); if (t > 0) v = Math.max(v, hy * t * t * (3 - 2 * t)); } else v = Math.max(v, hy * Math.max(0, 1 - d / Math.max(hy / SLIP, 1.4 * sp)));
  }
  return mix(v, h * 0.06, smooth(h * 1.5, h * 5, sp));
}
function star(G, p, x0, y0, lam, h, sp, seed, dens) {
  const e = log2i(lam / 3), x = x0 + 0.11 * lam * noiseAt(G, TAG_DRY_A, p, e), y = y0 + 0.11 * lam * noiseAt(G, TAG_DRY_B, p, e);
  const i0 = Math.floor(x / lam), j0 = Math.floor(y / lam);
  let v = 0;
  for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
    if (rnd(seed, i, j, 0) >= dens) continue;
    const H = h * (0.5 + 0.5 * rnd(seed, i, j, 3)), R = Math.min(5.5 * H, 0.74 * lam);
    const dx = x - (i + 0.25 + 0.5 * rnd(seed, i, j, 1)) * lam, dy = y - (j + 0.25 + 0.5 * rnd(seed, i, j, 2)) * lam, r = Math.sqrt(dx * dx + dy * dy);
    if (r >= R) continue;
    // (three arms, each a ridge running out from the peak, curving a little, its two faces at 30 degrees; a fourth, short one, on most)
    const turn = 6.2831853 * rnd(seed, i, j, 4), bend = (rnd(seed, i, j, 5) - 0.5) * 2.2;
    // (the massif under the arms: a broad foot)
    const b = Math.max(0, 1 - r / (0.62 * R));
    v = Math.max(v, H * 0.55 * b * (0.4 + 0.6 * b));
    for (let k = 0; k < 4; k++) {
      const long = k < 3 ? 1 : 0.55, ang = turn + (k < 3 ? k * 2.0943951 : 1.05) + (bend * r) / R;
      const ax = Math.cos(ang), ay = Math.sin(ang), along = dx * ax + dy * ay, perp = along > 0 ? Math.abs(dy * ax - dx * ay) : r;
      const top = H * (1 - r / (R * long));
      if (top > 0) v = Math.max(v, top - perp * 0.5 * (k < 3 ? 1 : 1.2));
    }
  }
  return mix(v, h * 0.08, smooth(lam / 14, lam / 5, sp));
}
/** Mesas and buttes: cells of lam meters; a flat caprock, a steep face (with two ledges) over a talus apron at 33 degrees. Returns the height; rock (the strata's share) goes into out.rock. */
function mesas(G, p, x, y, lam, h, sp, seed, dens, out) {
  const e = log2i(lam / 5), n1 = noiseAt(G, TAG_DRY_A, p, e), n2 = noiseAt(G, TAG_DRY_B, p, 6);
  const i0 = Math.floor(x / lam), j0 = Math.floor(y / lam);
  let v = 0, rock = 0;
  for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
    if (rnd(seed, i, j, 0) >= dens) continue;
    const u = rnd(seed, i, j, 3), rm = lam * (0.08 + 0.26 * u * u);
    const H = Math.min(h * (0.55 + 0.45 * rnd(seed, i, j, 4)), 2.8 * rm);
    const dx = x - (i + 0.25 + 0.5 * rnd(seed, i, j, 1)) * lam, dy = y - (j + 0.25 + 0.5 * rnd(seed, i, j, 2)) * lam;
    const d = Math.sqrt(dx * dx + dy * dy) - rm * (1 + 0.5 * n1) - 16 * n2;
    const cw = Math.max((H * 0.55) / CLIFF, 1.4 * sp), Lt = Math.max((H * 0.45) / TALUS, 1.4 * sp);
    let z = 0, k = 0;
    if (d <= -cw) { z = H; k = 0.75; } else if (d <= 0) { const q = -d / cw; z = H * 0.45 + H * 0.55 * (q + 0.06 * Math.sin(q * 12.5663706)); k = 1; } else if (d < Lt) { z = H * 0.45 * (1 - d / Lt); k = 0.35 * (1 - d / Lt); }
    if (z > v) { v = z; rock = k; }
  }
  const fade = smooth(lam / 28, lam / 9, sp);
  out.rock = rock * (1 - fade);
  return mix(v, h * dens * 0.05, fade);
}
/** An escarpment: a plateau on the wind's side of a wandering line, a cliff and talus down from its rim, alluvial fans (bajada) below the gully mouths, lam apart. */
function scarp(G, p, x, y, lam, h, sp, seed, out) {
  const s = x + 1400 * noiseAt(G, TAG_DRY_A, p, 12) + 240 * noiseAt(G, TAG_DRY_B, p, 9) - 40 * Math.abs(noiseAt(G, TAG_DRY_C, p, 7));
  const cw = Math.max((h * 0.6) / CLIFF, 1.4 * sp), Lt = Math.max((h * 0.4) / TALUS, 1.4 * sp);
  let v = 0, rock = 0, fan = 0;
  if (s >= 0) { v = h; rock = 0.6 * (1 - smooth(60, 400, s)) + 0.25; } else if (s > -cw) { const q = 1 + s / cw; v = h * 0.4 + h * 0.6 * (q + 0.05 * Math.sin(q * 12.5663706)); rock = 1; } else if (s > -cw - Lt) { v = h * 0.4 * (1 + (s + cw) / Lt); rock = 0.3; }
  if (s < 0) {
    const sa = -cw - Lt * 0.55, j0 = Math.floor(y / lam), ch = 1 - 0.22 * Math.abs(noiseAt(G, TAG_DRY_C, p, 6));
    for (let j = j0 - 1; j <= j0 + 1; j++) {
      const Rf = lam * (0.7 + 0.6 * rnd(seed, j, 0, 2)), Hf = Math.min(h * 0.16, 60) * (0.5 + 0.5 * rnd(seed, j, 0, 3));
      const du = s - sa, dv = y - (j + 0.2 + 0.6 * rnd(seed, j, 0, 1)) * lam;
      const t = Math.max(0, 1 - Math.sqrt(du * du + dv * dv) / Rf);
      fan = Math.max(fan, Hf * t * Math.sqrt(t) * ch);
    }
  }
  out.rock = rock;
  return Math.max(v, fan);
}
/** Yardangs: streamlined ridges along the wind, the blunt head into it, in staggered rows lam apart. */
function yardangs(G, p, x, y, lam, h, sp, seed, dens, out) {
  const L = lam * 4.5, j0 = Math.floor(y / lam);
  let v = 0;
  for (let j = j0 - 1; j <= j0 + 1; j++) {
    const off = rnd(seed, j, 0, 7) * L, i0 = Math.floor((x - off) / L);
    for (let i = i0 - 1; i <= i0 + 1; i++) {
      if (rnd(seed, i, j, 0) >= dens) continue;
      const A = 0.45 * L * (0.6 + 0.4 * rnd(seed, i, j, 3)), B = lam * (0.2 + 0.14 * rnd(seed, i, j, 4));
      const dx = x - off - (i + 0.5 + 0.3 * (rnd(seed, i, j, 1) - 0.5)) * L, dy = y - (j + 0.5 + 0.3 * (rnd(seed, i, j, 2) - 0.5)) * lam;
      const along = Math.max(dx, 0) / A, Ax = dx < 0 ? A * 0.55 : A, Bx = B * Math.max(0.3, 1 - 0.5 * along);
      const ex = dx / Ax, ey = dy / Bx, q = Math.sqrt(ex * ex + ey * ey);
      if (q >= 1) continue;
      const lo = Math.min(0.55, Math.max(0, 1 - (1.4 * sp) / Bx));
      v = Math.max(v, h * (0.5 + 0.5 * rnd(seed, i, j, 5)) * (1 - smooth(lo, 1, q)) * (1 - 0.4 * Math.min(1, along)));
    }
  }
  const fade = smooth(lam / 8, lam / 2.5, sp);
  out.rock = smooth(1, 4, v) * (1 - fade);
  return mix(v, h * 0.08, fade);
}
/** Badlands: a dense dissected ground, sharp gully floors and round divides, at three scales (lam, lam / 4, lam / 16). */
function badlands(G, p, x, y, lam, h, sp) {
  const e0 = log2i(lam), eMin = eMinOf(sp), wx = 0.28 * lam * noiseAt(G, TAG_DRY_A, p, e0 - 1), wy = 0.28 * lam * noiseAt(G, TAG_DRY_B, p, e0 - 1);
  const q = [p[0] + wx, p[1] + wy, p[2] - wx];
  const g = (e) => (e >= eMin ? Math.min(1, Math.abs(noiseAt(G, TAG_DRY_C, q, e)) * 2.8) : 0.55);
  return h * (0.62 * g(e0) + 0.27 * g(e0 - 2) + 0.11 * g(e0 - 4) - 0.55);
}

/**
 * The dry landforms at a point p (m on the sea-level sphere, as landforms.js): out.own and out.par get the height (m) they add on the grid of spacing sp and on its parent's; out.pw, out.pl the
 * playa's share and level (m over the sea); out.flags [sand, playa, strata, arid] (0..1, for the card's look and the tools). k: how far they are let (0 at the sea and on settlements).
 */
export function dryLand(regs, G, px, py, pz, sp, k, out) {
  const f = regs.data, edge = {}, p = [px, py, pz], tmp = { rock: 0 };
  out.own = 0; out.par = 0; out.pw = 0; out.pl = 0;
  const fl = out.flags || (out.flags = [0, 0, 0, 0]);
  fl[0] = fl[1] = fl[2] = fl[3] = 0;
  if (!(k > 0)) return out;
  for (let i = 0; i < regs.count; i++) {
    const o = i * DRY_FLOATS, code = f[o + 3], kind = code % 8, sub = (code / 8) | 0;
    const g = reach(f, o, px, py, pz, G, edge);
    if (!g) continue;
    const { x, y } = g, lam = f[o + 11], h = f[o + 12], seed = f[o + 13], a = f[o + 14];
    if (kind === 6) {
      const w = (1 - smooth(0.62, 0.98, g.rr)) * k;
      if (w > out.pw) { out.pw = w; out.pl = h; }
      fl[1] = Math.max(fl[1], w); fl[3] = Math.max(fl[3], g.w * k);
      continue;
    }
    const w = g.w * k;
    if (!(w > 0)) continue;
    fl[3] = Math.max(fl[3], w);
    for (let pass = 0; pass < 2; pass++) {
      const s = pass ? 2 * sp : sp;
      let z = 0;
      tmp.rock = 0;
      if (kind === 1) z = sub === 0 ? barchan(G, p, x, y, lam, h, s, seed, a) : sub === 1 ? transverse(G, p, x, y, lam, h, s, [f[o + 8], f[o + 9], f[o + 10]], f[o + 15]) : sub === 2 ? linear(G, p, x, y, lam, h, s) : star(G, p, x, y, lam, h, s, seed, a);
      else if (kind === 2) z = mesas(G, p, x, y, lam, h, s, seed, a, tmp);
      else if (kind === 3) z = scarp(G, p, x, y, lam, h, s, seed, tmp);
      else if (kind === 4) z = yardangs(G, p, x, y, lam, h, s, seed, a, tmp);
      else if (kind === 5) { z = badlands(G, p, x, y, lam, h, s); tmp.rock = 0.7; }
      if (pass) out.par += z * w;
      else {
        out.own += z * w;
        if (kind === 1) fl[0] = Math.max(fl[0], w * (sub === 0 ? clamp01(z / 2) : 1));
        fl[2] = Math.max(fl[2], tmp.rock * w);
      }
    }
  }
  return out;
}
