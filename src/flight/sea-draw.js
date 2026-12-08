// The sea as the eye sees it, a pixel at a time: the waves of sea.js (through the grids of sea-field.js) near the eye,
// the same sea by its statistics out to the horizon, and from orbit the same light again on the world's ball
// (render.js sphereFill reads seaFar and cloudSheet from here). The light is water's own, as far as a pixel can show
// it:
// - Fresnel's reflectance for water's index (1.33): a fiftieth straight down, all of it at grazing, so the sea goes
//   from its own deep color under you to the sky's at the horizon;
// - the sky reflected (the same sky drawn above the horizon, and the world's clouds in it);
// - the water's own color, the light it sends back up: the map's deep-water color, and where the water is shallow the
//   floor seen through it, each color taken out by the water on the way down and back (red first: Pope and Fry's
//   absorption, so sand under a few meters of water turns turquoise and under thirty the floor is gone);
// - sunlight through a thin crest, seen toward the sun: an emerald glow;
// - the sun's glint off the slopes: Cox and Munk's spread of slopes for the wind, less what the pixel already shows of
//   them, so the glint is the broad path it is from afar and the sharp sparkle of single waves close in, never a pixel
//   that flashes for one frame (the slopes a pixel can't show widen it instead);
// - foam where waves break (a crest falling faster than its own weight can hold it, and the surf over the reef), as it
//   lingers and fades, and the long streaks a stronger wind draws out along itself; whitecaps too small to see from
//   afar as the brightening they make;
// - the world's clouds as a sheet 2 km up: under you from above, over you from below, their shadows on the water (a
//   craft's own shadow on the water takes only the sunlit share of its light, not the sky's reflection);
// - the air between, as the ground's haze, and from high up its rim, as the ball's.
// Near the eye each ray is marched over the waves (from the top of the highest crest down, a step at a time, as far as
// a crest still stands a pixel tall), so a near crest hides the water behind it; past that, the sea's mean level, a
// sphere, intersected exactly. The march goes a ray to each of the picture's 320 × 180 pixels at any render scale, and
// each of those cells is shaded once (at a finer scale its pixels share the color, each with its own depth, so the
// shore and a crest's edge are the finer scale's); the far sea, with no wave a pixel could show, once a block of two by
// two cells.
// After Codex's damian-helm preview (proposals/damian-helm/coast.frag): its march over the near crests, its depth color
// and shallow floor, Fresnel sky, glint, shore and crest foam, wind-drawn streaks and haze, here on the processor into
// the game's own picture and depth, filtered by what a pixel can show.
import { SeaField } from './sea-field.js';
import { anchorFor, planeXY, phaseNow, coxMunk, whitecapCover, beltWind, hsOf, trainFade, WATER } from './sea.js';
import { stormWeight } from './coast.js';
import { TEX_W, TEX_H } from '../render/celestial.js';
import { hash } from '../render/gfx.js';

const TAU = Math.PI * 2;
/** How high the clouds of a world with seas stand (m): one sheet, its bases and tops together. */
export const CLOUD_H = 2000;

// ───────── water's light ─────────
/** Fresnel's reflectance of water (n 1.33) for unpolarized light, by the cosine of the angle of incidence: a table. */
const FRES_N = 1024;
const FRES = Float32Array.from({ length: FRES_N + 2 }, (_, i) => {
  const c = Math.min(1, i / FRES_N), n = WATER.n, s2 = (1 - c * c) / (n * n), ct = Math.sqrt(Math.max(0, 1 - s2));
  const rs = (c - n * ct) / (c + n * ct), rp = (n * c - ct) / (n * c + ct);
  return c === 0 ? 1 : 0.5 * (rs * rs + rp * rp);
});
/** Water's reflectance at the cosine c of the angle of incidence (0..1): 0.0201 straight on, 1 at grazing. */
export function fresnel(c) {
  if (!(c > 0)) return 1;
  if (c >= 1) return FRES[FRES_N];
  const f = c * FRES_N, i = f | 0;
  return FRES[i] + (FRES[i + 1] - FRES[i]) * (f - i);
}
/**
 * Smith's masking for a sea whose slopes spread as Cox and Munk's (Beckmann's, roughness al): the share of the facets
 * seen at cosine c from the vertical that aren't hidden behind others (Walter's fit).
 */
function smith(c, al) {
  const nu = c / (Math.sqrt(Math.max(1e-6, 1 - c * c)) * al);
  if (nu >= 1.6) return 1;
  return 1 / (1 + (1 - 1.259 * nu + 0.396 * nu * nu) / (3.535 * nu + 2.181 * nu * nu));
}
/** The sun's own color in its glint (a little warm). */
const SUN_C = [255, 246, 228];
/**
 * The sun's color by how high it stands (the sine of its height, in 256 steps): reddened through the air it shines
 * through (the path's length about 1 / (sin h + 0.025) air masses; each air mass takes 3% of red, 6% of green, 13% of
 * blue, as Rayleigh's scattering and a little haze do).
 */
const SUN_LOW = Float32Array.from({ length: 256 * 3 }, (_, k) => { const am = 1 / ((((k / 3) | 0) + 0.5) / 255 + 0.025); return SUN_C[k % 3] * Math.exp(-[0.03, 0.06, 0.13][k % 3] * am); });

/**
 * The clouds' finer billows: a table of value noise, 256 × 256 (a byte's steps), tiled, read in the map's own texels (so the same at
 * every distance, and the same wherever the map is read: the ball from orbit, the sea near, the GPU's twin).
 */
export const DETAIL_N = 256;
export const DETAIL = Float32Array.from({ length: DETAIL_N * DETAIL_N }, (_, k) => Math.floor(hash(k % DETAIL_N, (k / DETAIL_N) | 0, 977) * 256) / 255);
/** The cosine of the latitude of a texture row (how narrow a texel is east to west there). */
const COSLAT = Float32Array.from({ length: TEX_H + 1 }, (_, j) => Math.max(0.05, Math.cos(((Math.min(j, TEX_H - 1) / (TEX_H - 1)) - 0.5) * Math.PI)));
/** The billows' value noise at (x, y) detail cells: smooth between the table's values, tiled every DETAIL_N. */
function detail(x, y) {
  const i = Math.floor(x), j = Math.floor(y);
  let a = x - i, b = y - j;
  a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
  const i0 = i & (DETAIL_N - 1), i1 = (i + 1) & (DETAIL_N - 1), r0 = (j & (DETAIL_N - 1)) * DETAIL_N, r1 = ((j + 1) & (DETAIL_N - 1)) * DETAIL_N, D = DETAIL;
  const p = D[r0 + i0] + (D[r0 + i1] - D[r0 + i0]) * a, q = D[r1 + i0] + (D[r1 + i1] - D[r1 + i0]) * a;
  return p + (q - p) * b;
}
/**
 * The detail table's noise changing with time t as foam does (no drift: two layers of it, offset, each fading in as the
 * other fades out), for the lace of foam and surf: as the same place's noise in 3D would, at a third of its cost.
 */
function fade2(x, y, t) {
  const f = t - Math.floor(t), a = detail(x + Math.floor(t) * 17.3, y), b = detail(x + Math.floor(t + 1) * 17.3, y);
  return a + (b - a) * f * f * (3 - 2 * f);
}
/** How many of the billows' cells to a map texel, the first octave (each next one four times as many). */
export const DETAIL_K = DETAIL_N / TEX_W;

/**
 * How much cloud there is at a point (0..1): the map's clouds between its texels (fu, fv: texels, the drift already
 * added), and finer billows on them as near as the pixel can show (footM: the pixel's size there, m; rKm the world's
 * radius): each octave a quarter of the last (84 km, 21, 5, 1.3 km and 330 m on a world Damian's size), faded in as
 * it grows past a pixel and a half, so the clouds sharpen as you come in and never swim. The same for the ball from
 * orbit and the sea near, so the two meet.
 */
export function cloudCover(C, fu, fv, footM, rKm, seed, octaves = 5) {
  if (fu < 0 || fu >= TEX_W) fu -= TEX_W * Math.floor(fu / TEX_W);
  if (fv < 0) fv = 0; else if (fv > TEX_H - 1.001) fv = TEX_H - 1.001;
  const i0 = fu | 0, j0 = fv | 0, i1 = i0 + 1 < TEX_W ? i0 + 1 : 0, wu = fu - i0, wv = fv - j0, r0 = j0 * TEX_W, r1 = r0 + TEX_W;
  const base = ((C[r0 + i0] * (1 - wu) + C[r0 + i1] * wu) * (1 - wv) + (C[r1 + i0] * (1 - wu) + C[r1 + i1] * wu) * wv) / 255;
  if (base <= 0.002) return 0;
  // the billows: strongest where the sky is half covered (a broken deck), none under a clear sky or an overcast one
  const env = 3.2 * base * (1 - base) + 0.15;
  // (a cell's size, km, east to west where it's narrowest)
  let cell = ((Math.PI * rKm) / (TEX_H - 1) / DETAIL_K) * COSLAT[j0], k = DETAIL_K, amp = 0.9, d = 0;
  const foot = (footM / 1000) * 1.5, o = seed * 5.3;
  for (let q = 0; q < octaves; q++, cell *= 0.25, k *= 4, amp *= 0.62) {
    const w = cell / foot - 1;
    if (w <= 0) break;
    d += (w < 1 ? w : 1) * amp * (detail(fu * k + o + q * 137.3, fv * k + o + q * 71.9) - 0.5);
  }
  const a = base + d * env;
  return a <= 0 ? 0 : a >= 1 ? 1 : a;
}

/**
 * The sky's light along a direction from a world's surface (the same sky drawn above the horizon there, render.js
 * drawSky): its color c, how strong k, el the direction's height (its cosine from the zenith... sine of its elevation),
 * s its cosine to the sun. Into out.
 */
export function skyLight(c, k, el, s, out) {
  const h = 1 - (el > 0 ? el : 0), s2 = s * s, s4 = s2 * s2, kk = k * (0.4 + 0.6 * h * h) + (s > 0 ? k * s4 * s4 * s4 * 0.8 : 0);
  out[0] = 3 + c[0] * kk; out[1] = 4 + c[1] * kk; out[2] = 9 + c[2] * kk;
  return out;
}
const SKY = [0, 0, 0];

/**
 * The sea's light at a point, the whole of it the pixel can't resolve into waves (the sea from afar; the near sea's own
 * pass adds the waves it can): its water's color br, bg, bb (the map's, lit fully), the point's up (ux, uy, uz), the
 * eye's ray to it (vx, vy, vz: unit), the sun's direction (Lx, Ly, Lz), sig2 the slopes' total variance (Cox-Munk's,
 * both ways), the sky (skyC; skyA its air's strength, before the sun: render.js skyFill's), lit (1 in sunlight, less under a cloud's shadow), whitecap (the share of the sea
 * white). Into out: [r, g, b]; returns Fresnel's reflectance there.
 */
export function seaLight(br, bg, bb, ux, uy, uz, vx, vy, vz, Lx, Ly, Lz, sig2, skyC, skyA, lit, whitecap, out) {
  let mu = -(vx * ux + vy * uy + vz * uz);
  if (mu < 0.0005) mu = 0.0005;
  const lam = Lx * ux + Ly * uy + Lz * uz;
  const sun = lam * 1.05 + 0.04, sh = 0.03 + (sun <= 0 ? 0 : sun >= 1 ? 1 : sun) * lit;
  const F = fresnel(mu);
  // the reflected sky: its height is the view's own (a mirror), its angle to the sun from the reflection
  const skyK = skyA * (lam * 2.5 + 0.3 <= 0 ? 0 : lam * 2.5 + 0.3 >= 1 ? 1 : lam * 2.5 + 0.3);
  skyLight(skyC, skyK, mu, vx * Lx + vy * Ly + vz * Lz + 2 * mu * lam, SKY);
  const kb = sh * (1 - F);
  let r = br * kb + SKY[0] * F, g = bg * kb + SKY[1] * F, b = bb * kb + SKY[2] * F;
  // the glint: Cox-Munk's slopes, the share facing to mirror the sun into the eye
  if (lam > 0) {
    let hx = Lx - vx, hy = Ly - vy, hz = Lz - vz;
    const hl = Math.sqrt(hx * hx + hy * hy + hz * hz);
    hx /= hl; hy /= hl; hz /= hl;
    const cb = hx * ux + hy * uy + hz * uz;
    if (cb > 0.05) {
      const c2 = cb * cb, z2 = (1 - c2) / c2, e = z2 / sig2;
      if (e < 30) {
        // (its radiance against a white surface the sun shines straight on: π F p / (4 cos θv cos⁴β), the facets that
        // hide each other at a slant taken out (Smith's, for these slopes), then eased into what a pixel can show, so
        // a low sun's path is blinding where it's thickest and still has the waves in it)
        const p = Math.exp(-e) / (Math.PI * sig2), Fh = fresnel(hx * Lx + hy * Ly + hz * Lz), al = Math.sqrt(sig2);
        const gl = ((Math.PI * Fh * p) / (4 * (mu > 0.02 ? mu : 0.02) * c2 * c2)) * smith(mu, al) * smith(lam, al) * lit;
        const k = Math.min(1.15, 0.45 * Math.log(1 + 2 * gl)), q = ((lam > 1 ? 1 : lam) * 255) | 0;
        // (the sun through the air: reddened the lower it stands, as Rayleigh's scattering takes the blue first)
        r += SUN_LOW[q * 3] * k; g += SUN_LOW[q * 3 + 1] * k; b += SUN_LOW[q * 3 + 2] * k;
      }
    }
  }
  // whitecaps too small to see, by how much of the sea they whiten
  if (whitecap > 0) { const w = whitecap * 0.6, fl = 0.55 * 255 * sh + 0.1 * SKY[2]; r += (fl - r) * w; g += (fl - g) * w; b += (fl * 1.02 - b) * w; }
  // (how much of it the sun lights, as against the sky's reflection: what a shadow on the water can take away)
  const all = r + g + b, sky = (SKY[0] + SKY[1] + SKY[2]) * F;
  SUN_SHARE = all > 1 ? Math.max(0, Math.min(1, 1 - sky / all)) : 1;
  out[0] = r; out[1] = g; out[2] = b;
  return F;
}
/** The share of the last seaLight's color that the sun lit (0..1): a shadow on water darkens that much, not the sky in it. */
export let SUN_SHARE = 1;

/** The wind's strength (m/s) a far pixel of a world's sea is shaded by: its latitude's belt, more under Damian's clouds. */
export const farWind = (body, latRad, cloud, seaK) => beltWind(body, latRad, seaK) * (body.b && body.b.authored === 'damian' ? 1 + cloud : 1);

/** How soft a cloud's shadow on the water is (m: as if seen through a pixel this big), and its reflection half as soft. */
const SHADE_FOOT = 2500;
/** How far from the point under the eye (m) the near sea's pass shades the water as the ball does from orbit. */
export const FAR_M = 60000;
const SF = [0, 0, 0];
/**
 * The sea far off, as a pixel of it shows it from orbit (render.js sphereFill's water, and the near world's sea past
 * FAR_M, so the two are the same where one hands over to the other): the map's water lit as seaLight lights it, the
 * slopes' spread by the wind of its latitude (stronger under Damian's clouds), the clouds' shadows on it and the clouds'
 * sheet over it, each where the sheet is, 2 km up (the sun's ray from the water, the eye's ray to it). (tx, ty, tz): the
 * point's up in the map's frame (e1, e2, the axis); fu, fv its texels; (vx, vy, vz) the eye's ray to it (unit, the same
 * frame); (Lx, Ly, Lz) the sun; footM the pixel's size there (m); D, C the map's colors and clouds; CC the clouds'
 * color. Into out; returns how much cloud is over it (0..1).
 */
export function seaFar(body, D, C, CC, tx, ty, tz, fu, fv, vx, vy, vz, Lx, Ly, Lz, footM, rKm, seed, cloudOff, seaK, skyC, skyA, out, cloudA = -1, sheetK = 1) {
  texRGB(D, fu, fv, SF);
  waterMottle(fu, fv, footM, rKm, seed, SF);
  const lam = Lx * tx + Ly * ty + Lz * tz;
  let cl0 = 0, lit = 1;
  if (C) {
    cl0 = cloudCover(C, fu + cloudOff, fv, 1e9, rKm, seed);
    if (lam > 0.02) {
      const s = Math.min(CLOUD_H / 1000 / lam, 165);
      offTexel(tx, ty, tz, Lx * s, Ly * s, Lz * s, rKm, OT);
      lit = 1 - 0.72 * cloudCover(C, fu + OT[0] + cloudOff, fv + OT[1], footM > SHADE_FOOT ? footM : SHADE_FOOT, rKm, seed, 2);
    }
  }
  const U = farWind(body, Math.asin(tz > 1 ? 1 : tz < -1 ? -1 : tz), cl0, seaK);
  seaLight(SF[0], SF[1], SF[2], tx, ty, tz, vx, vy, vz, Lx, Ly, Lz, coxMunk(U), skyC, skyA, lit, whitecapCover(U), out);
  const a = cloudA >= 0 ? cloudA : C ? cloudSheet(C, tx, ty, tz, fu, fv, vx, vy, vz, footM, rKm, seed, cloudOff) * sheetK : 0;
  if (a > 0) {
    const sun = lam * 1.05 + 0.04, sh = 0.03 + (sun <= 0 ? 0 : sun >= 1 ? 1 : sun);
    out[0] += (CC[0] * sh - out[0]) * a; out[1] += (CC[1] * sh - out[1]) * a; out[2] += (CC[2] * sh - out[2]) * a;
  }
  return a;
}
/**
 * The clouds' sheet seen from above over a point of a world (its up (tx, ty, tz) in the map's frame, its texels fu, fv;
 * the eye's ray (vx, vy, vz)): where the ray crossed the sheet 2 km up on its way down (as far back toward the eye as
 * the sheet is high over the slant), how much cloud is there (0..1).
 */
export function cloudSheet(C, tx, ty, tz, fu, fv, vx, vy, vz, footM, rKm, seed, cloudOff) {
  let mu = -(vx * tx + vy * ty + vz * tz);
  if (mu < 0.0005) mu = 0.0005;
  const s = Math.min(CLOUD_H / 1000 / mu, 165);
  offTexel(tx, ty, tz, -vx * s, -vy * s, -vz * s, rKm, OT);
  return cloudCover(C, fu + OT[0] + cloudOff, fv + OT[1], footM, rKm, seed);
}
/**
 * The open water's color seen from afar varied a little (±6%: its plankton and the currents that carry it, in patches
 * tens of kilometers across), as near as the pixel shows it, so the map's big texels don't show as creases: into c.
 */
export function waterMottle(fu, fv, footM, rKm, seed, c) {
  let cell = ((Math.PI * rKm) / (TEX_H - 1) / DETAIL_K) * COSLAT[fv < 0 ? 0 : fv > TEX_H - 1 ? TEX_H - 1 : fv | 0], k = DETAIL_K * 4, d = 0, amp = 0.09;
  cell *= 0.25;
  const foot = (footM / 1000) * 1.5, o = seed * 3.1 + 29;
  for (let q = 0; q < 2; q++, cell *= 0.25, k *= 4, amp *= 0.6) {
    const w = cell / foot - 1;
    if (w <= 0) break;
    d += (w < 1 ? w : 1) * amp * (detail(fu * k + o, fv * k + o) - 0.5);
  }
  if (d !== 0) { const m = 1 + d; c[0] *= m; c[1] *= m; c[2] *= m; }
  return c;
}
const OT = [0, 0];
/** How many texels (fu, fv) an offset (ox, oy, oz) km from the point (tx, ty, tz) moves (to first order): into out. */
function offTexel(tx, ty, tz, ox, oy, oz, rKm, out) {
  let r2 = tx * tx + ty * ty;
  if (r2 < 0.0025) r2 = 0.0025;
  const rr = Math.sqrt(r2);
  out[0] = ((-ox * ty + oy * tx) / (r2 * rKm)) * (TEX_W / TAU);
  out[1] = ((-(ox * tx + oy * ty) * tz + oz * r2) / (rr * rKm)) * ((TEX_H - 1) / Math.PI);
  return out;
}
/** A point's texels from its up in the map's frame (as the ball reads its map): into out. */
export function texUV(tx, ty, tz, out) {
  const lat = Math.asin(tz > 1 ? 1 : tz < -1 ? -1 : tz), lon = Math.atan2(ty, tx);
  let fu = ((lon / TAU) * TEX_W) % TEX_W; if (fu < 0) fu += TEX_W;
  out[0] = fu; out[1] = Math.max(0, Math.min(TEX_H - 1.001, (lat / Math.PI + 0.5) * (TEX_H - 1)));
  return out;
}

// ───────── the near sea's pass ─────────
const LN4 = Math.log(4);
const sm = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/**
 * A level's values at (x, y) (bilinear), weighted by w and added into acc: [h, he, hn, brk, foam, the slope's variance
 * it leaves unseen, the weight of the levels that carry foam].
 */
function addLevel(Lv, x, y, w, acc) {
  const N = Lv.N, fx = (x - Lv.x0) / Lv.s, fy = (y - Lv.y0) / Lv.s;
  let i = fx | 0, j = fy | 0;
  if (i < 0) i = 0; else if (i > N - 2) i = N - 2;
  if (j < 0) j = 0; else if (j > N - 2) j = N - 2;
  const a = fx - i, b = fy - j, o = j * N + i;
  const w00 = (1 - a) * (1 - b) * w, w10 = a * (1 - b) * w, w01 = (1 - a) * b * w, w11 = a * b * w;
  const H = Lv.h, E = Lv.he, Nn = Lv.hn, B = Lv.brk;
  acc[0] += H[o] * w00 + H[o + 1] * w10 + H[o + N] * w01 + H[o + N + 1] * w11;
  acc[1] += E[o] * w00 + E[o + 1] * w10 + E[o + N] * w01 + E[o + N + 1] * w11;
  acc[2] += Nn[o] * w00 + Nn[o + 1] * w10 + Nn[o + N] * w01 + Nn[o + N + 1] * w11;
  acc[3] += B[o] * w00 + B[o + 1] * w10 + B[o + N] * w01 + B[o + N + 1] * w11;
  if (Lv.foam) {
    // (the foam on every other texel)
    const M = N / 2, gx = fx / 2, gy = fy / 2;
    let p = gx | 0, q = gy | 0;
    if (p < 0) p = 0; else if (p > M - 2) p = M - 2;
    if (q < 0) q = 0; else if (q > M - 2) q = M - 2;
    const c = gx - p, d = gy - q, u = q * M + p, Fm = Lv.foam;
    acc[4] += ((Fm[u] * (1 - c) + Fm[u + 1] * c) * (1 - d) + (Fm[u + M] * (1 - c) + Fm[u + M + 1] * c) * d) * w;
  }
  acc[5] += Lv.sig2Un * w;
  if (Lv.foam) acc[6] += w;
}
/** How far inside a level a point is, as a weight: 1 well in, falling to 0 over the last eighth toward its edge. */
function inside(Lv, x, y) {
  const n = Lv.N - 1, fx = (x - Lv.x0) / Lv.s, fy = (y - Lv.y0) / Lv.s, m = Math.min(fx, fy, n - fx, n - fy);
  return m <= 0 ? 0 : m >= n * 0.125 ? 1 : m / (n * 0.125);
}

export class SeaPass {
  constructor() {
    this.field = new SeaField();
    this.acc = new Float64Array(7);
    this.col = new Float64Array(3);
    this.p3 = new Float64Array(2);
    this.cells = { t: new Float64Array(320 * 180), z: new Float64Array(320 * 180), k: new Uint8Array(320 * 180) };
    // (the far sea's color a block of two by two cells, and the frame it was worked out in)
    this.farC = new Float64Array(160 * 90 * 5); this.farAt = new Int32Array(160 * 90).fill(-1); this.frame = 0;
    this.stats = {};
    // the frame, worked out once a frame (one shape, so the loops reading it stay quick): the eye's frame (E, Nn, nE:
    // east, north, up at the point under it; their parts in the map's frame Et, Nt, Ut), the camera in it (cf, cr, cu),
    // the sun (L, and Lt in the map's frame), the anchor's plane round the point under the eye (XY0, J: a meter east and
    // north there), the map's texels there and per meter (T0, dfu, dfv), the eye's height H (m), the world's radius Rm
    this.F = {
      body: null, tex: null, D: null, C: null, CC: null, E: null, Nn: null, nE: null, Et: null, Nt: null, Ut: null, cf: null, cr: null, cu: null, L: null, Lt: null,
      XY0: null, J: null, T0: null, dfu: null, dfv: null, H: 0, Rm: 0, rKm: 0, mt: 0, curve: 0, amax: 1, smax: 0, reach: 0, U: 0, sig2CM: 0, seaK: 1, seed: 1,
      cloudOff: 0, sheetK: 1, skyC: null, skyA: 0, atmo: 0, hazeC: null, hor: 1, hazeK: 0.4, hazeTo: 0.5, wOrb: 0, limb: null, rimC: null, slide: 0, above: true,
      wc: 0, trains: null, storm: null, farT: null, farS: null, lamMax: 0, coast: false, G: null, levels: null, windE: 1, windN: 0, drift: 0, streak: 0, spume: 0, Lh: 1,
    };
  }

  /**
   * The near world's sea drawn into the raster R: its pixels below the horizon where nothing nearer is drawn (the land
   * the ground's mesh drew stands in front where it's nearer, so the shore is where the water meets it), each with its
   * depth, and its clouds' sheet. f: the frame, as render.js ground() has it: { body, eyeB (the eye, body-fixed km),
   * fB, rB, uB (the camera's axes there), Lb (the sun's direction there), mt (the mission's clock, s), tex (the world's
   * map), atmo, hazeC, hor (km), air (the air the eye is in, render.js skyFill's, or null), skyC, skyA (the air's
   * strength before the sun), airD (the air's depth, km), vel (m/s: how fast the eye crosses the water), limb, rimC (the
   * ball's, for its rim from high up), cloudOff (texels: the clouds' drift), CC (their color), seed, seaK }.
   */
  draw(R, f) {
    const now = () => (typeof performance !== 'undefined' ? performance.now() : 0);
    const t0 = now();
    this.setup(R, f);
    const t1 = now();
    const m = this.march(R);
    const t2 = now();
    const seaPx = this.shade(R);
    const t3 = now();
    const A0 = this.A0;
    this.stats = { build: this.field.ms, pre: +(t1 - t0).toFixed(1), march: +(t2 - t1).toFixed(1), shade: +(t3 - t2).toFixed(1), ms: +(t3 - t0).toFixed(1), marched: m.marched, steps: m.marched ? +(m.steps / m.marched).toFixed(1) : 0, sea: seaPx, amax: +this.F.amax.toFixed(2), U: +this.F.U.toFixed(1), Hs: +hsOf(A0.trains).toFixed(2) };
    return this.stats;
  }

  /** The frame's numbers (this.F), and the waves' grids worked out for now. */
  setup(R, f) {
    const F = this.F, { body, eyeB, fB, rB, uB, Lb, mt, tex } = f;
    const Rm = body.R * 1000;
    const eyeLen = Math.hypot(eyeB[0], eyeB[1], eyeB[2]);
    const nE = [eyeB[0] / eyeLen, eyeB[1] / eyeLen, eyeB[2] / eyeLen];
    const H = (eyeLen - body.R) * 1000;
    const A0 = anchorFor(body, nE);
    this.A0 = A0;
    // the eye's own frame: east and north (along the anchor's), up
    const ed = dot(A0.e, nE);
    let ex = A0.e[0] - nE[0] * ed, ey = A0.e[1] - nE[1] * ed, ez = A0.e[2] - nE[2] * ed;
    const el = Math.hypot(ex, ey, ez); ex /= el; ey /= el; ez /= el;
    const E = [ex, ey, ez], Nn = [nE[1] * ez - nE[2] * ey, nE[2] * ex - nE[0] * ez, nE[0] * ey - nE[1] * ex];
    const loc = (v) => [dot(v, E), dot(v, Nn), dot(v, nE)];
    // the anchor's plane round the point under the eye: where a point a few hundred meters east or north of it falls
    const XY0 = planeXY(A0, nE, [0, 0]), J = [0, 0, 0, 0], d3 = [0, 0, 0], q2 = [0, 0];
    const at = (a, b) => { const px = nE[0] * Rm + E[0] * a + Nn[0] * b, py = nE[1] * Rm + E[1] * a + Nn[1] * b, pz = nE[2] * Rm + E[2] * a + Nn[2] * b, l = Math.hypot(px, py, pz); d3[0] = px / l; d3[1] = py / l; d3[2] = pz / l; return d3; };
    planeXY(A0, at(500, 0), q2); J[0] = q2[0]; J[2] = q2[1]; planeXY(A0, at(-500, 0), q2); J[0] = (J[0] - q2[0]) / 1000; J[2] = (J[2] - q2[1]) / 1000;
    planeXY(A0, at(0, 500), q2); J[1] = q2[0]; J[3] = q2[1]; planeXY(A0, at(0, -500), q2); J[1] = (J[1] - q2[0]) / 1000; J[3] = (J[3] - q2[1]) / 1000;
    // the eye's frame in the map's (e1, e2, the axis: where its texels, its clouds' billows and the far sea are worked out)
    const [e1, e2, ax] = body.basis, tf = (v) => [dot(v, e1), dot(v, e2), dot(v, ax)];
    const Et = tf(E), Nt = tf(Nn), Ut = tf(nE);
    // the map round the point under the eye: its texels, and how they change a meter east and north
    const T0 = [0, 0], Te = [0, 0], Tn = [0, 0];
    const uvOf = (n, out) => texUV(dot(n, e1), dot(n, e2), dot(n, ax), out);
    uvOf(nE, T0); uvOf(at(1000, 0), Te); uvOf(at(0, 1000), Tn);
    const dfu = [wrapD(Te[0] - T0[0]) / 1000, wrapD(Tn[0] - T0[0]) / 1000], dfv = [(Te[1] - T0[1]) / 1000, (Tn[1] - T0[1]) / 1000];
    // the waves near: the grids worked out for now (none from so high that even the longest swell is under a pixel)
    const scale = R.scale || 1, F1 = R.focal / scale;
    const lamMax = A0.trains.reduce((m, t) => Math.max(m, t.lam), A0.storm && A0.coast ? A0.storm.reduce((m, t) => Math.max(m, t.lam), 0) : 0);
    const waves = H < lamMax * R.focal * 0.5;
    const field = waves ? this.field.build(body, nE, H, mt) : NO_FIELD;
    this.field.ms = waves ? this.field.ms : 0;
    F.body = body; F.tex = tex; F.D = tex.data; F.C = tex.clouds || null; F.CC = f.CC; F.E = E; F.Nn = Nn; F.nE = nE; F.Et = Et; F.Nt = Nt; F.Ut = Ut;
    F.cf = loc(fB); F.cr = loc(rB); F.cu = loc(uB); F.L = loc(Lb); F.Lt = tf(Lb); F.XY0 = XY0; F.J = J; F.T0 = T0; F.dfu = dfu; F.dfv = dfv;
    F.H = H; F.Rm = Rm; F.rKm = body.R; F.mt = mt; F.curve = 1 / (2 * Rm);
    F.amax = Math.max(0.3, field.amax); F.smax = field.smax; F.reach = Math.min(1.5 * F.amax * F1, 6000);
    const st = A0.st;
    F.U = st.U; F.wc = whitecapCover(st.U); F.sig2CM = coxMunk(st.U); F.seaK = f.seaK ?? 1; F.seed = f.seed || 1; F.cloudOff = f.cloudOff || 0;
    F.skyC = f.skyC; F.skyA = f.skyA || 0;
    const atmo = f.atmo || 0, airIn = !!(f.air && f.air.b === body);
    F.atmo = atmo; F.hazeC = f.hazeC; F.hor = f.hor; F.hazeK = airIn ? Math.max(0.15, f.air.k / (atmo || 1)) : 0.4; F.hazeTo = airIn ? f.air.k : 0.5;
    const airD = f.airD || 100;
    F.wOrb = sm((H / 1000 - airD) / (300 - airD)); F.limb = f.limb || null; F.rimC = f.rimC || null;
    F.slide = (f.vel || 0) / 30; F.above = H > CLOUD_H;
    // (the clouds' sheet a few hundred meters thick: it thins to nothing as the eye comes up to it, from above or below)
    F.sheetK = sm(Math.abs(H - CLOUD_H) / 300);
    F.trains = A0.trains; F.storm = A0.storm; F.coast = !!A0.coast; F.G = field.G || null; F.levels = field.levels;
    // (the trains longest first, their phases now: for the sea past the grids)
    A0.farT ??= A0.trains.slice().sort((a, b) => b.lam - a.lam);
    A0.farS ??= A0.storm && A0.coast ? A0.storm.slice().sort((a, b) => b.lam - a.lam) : null;
    for (const t of A0.farT) phaseNow(t, mt);
    if (A0.farS) for (const t of A0.farS) phaseNow(t, mt);
    F.farT = A0.farT; F.farS = A0.farS; F.lamMax = Math.max(A0.farT[0] ? A0.farT[0].lam : 0, A0.farS && A0.farS[0] ? A0.farS[0].lam : 0);
    F.windE = Math.cos(st.dir); F.windN = Math.sin(st.dir); F.drift = 0.03 * st.U * mt; F.streak = sm((st.U - 6.5) / 5); F.spume = sm((st.U - 16) / 6);
    F.Lh = Math.hypot(F.L[0], F.L[1]) || 1;
  }

  /**
   * The march, a ray to each of the picture's 320 × 180 pixels (at any render scale): from where the ray comes down to
   * the highest crest, while a crest there would still stand a pixel tall; each step as long as the ray can go and not
   * pass under the steepest slope the waves have, and never shorter than a pixel's worth along the water; one secant
   * at the crossing. Past that reach the sea's mean level, a sphere, intersected exactly. Each cell's hit: its distance
   * ahead (t), height (z) and how it was found (k: 1 a crest, 2 the mean level, 0 none, or something nearer drawn).
   */
  march(R) {
    const F = this.F, { cf, cr, cu, XY0, J, H, Rm, curve, amax, smax, reach } = F;
    const W1 = 320, H1 = 180, scale = R.scale || 1, W = R.w, Hh = R.h, F1 = R.focal / scale, dep = R.depth;
    const CT = this.cells.t, CZ = this.cells.z, CK = this.cells.k;
    let marched = 0, steps = 0;
    for (let y = 0; y < H1; y++) {
      const dy = -(y + 0.5 - H1 / 2) / F1, py0 = Math.floor(y * scale), py1 = Math.min(Hh - 1, Math.floor((y + 1) * scale - 1e-9));
      for (let x = 0; x < W1; x++) {
        const dx = (x + 0.5 - W1 / 2) / F1, c = y * W1 + x;
        const vx = cf[0] + cr[0] * dx + cu[0] * dy, vy = cf[1] + cr[1] * dx + cu[1] * dy, vz = cf[2] + cr[2] * dx + cu[2] * dy;
        CK[c] = 0;
        // the mean level: the sphere (from the world's middle: c = H (2R + H), with no cancellation)
        const a2 = vx * vx + vy * vy + vz * vz, bq = vz * (Rm + H), cq = H * (2 * Rm + H), disc = bq * bq - a2 * cq;
        const tS = disc >= 0 && bq < 0 ? cq / (-bq + Math.sqrt(disc)) : -1;
        if (tS < 0 && vz >= 0) continue;
        // what's drawn on this cell's pixels already: the nearest of it, and whether any of them is still open
        const px0 = Math.floor(x * scale), px1 = Math.min(W - 1, Math.floor((x + 1) * scale - 1e-9));
        let nearZ = Infinity, farZ = 0;
        for (let yy = py0; yy <= py1; yy++) for (let xx = px0; xx <= px1; xx++) { const iz = dep[yy * W + xx], z = iz > 0 ? 1 / iz : Infinity; if (z < nearZ) nearZ = z; if (z > farZ) farZ = z; }
        let tHit = -1, zHit = 0, kind = 0;
        if (vz < 0) {
          const hh = vx * vx + vy * vy;
          let t = H > amax ? (H - amax) / -vz : 0;
          const tEnd = Math.min(reach, tS > 0 ? tS * 1.5 + 50 : reach, farZ);
          if (t < tEnd) {
            marched++;
            const ax = J[0] * vx + J[1] * vy, ay = J[2] * vx + J[3] * vy, rl = Math.sqrt(a2) / F1, along = 0.5 / Math.max(0.02, -vz / Math.sqrt(a2));
            let pt = t, pg = 1e9, n = 0;
            for (; n < 48 && t < tEnd; n++) {
              const foot = t * rl, g = H + vz * t + hh * t * t * curve - this.heightAt(XY0[0] + ax * t, XY0[1] + ay * t, foot);
              if (g < 0) { tHit = pg < 1e8 ? pt + ((t - pt) * pg) / (pg - g) : t; zHit = H + vz * tHit + hh * tHit * tHit * curve; kind = 1; break; }
              pt = t; pg = g;
              const drop = -vz - 2 * hh * t * curve;
              t += Math.max(g / ((drop > 0 ? drop : 0) + smax * Math.sqrt(hh) + 1e-3), foot * along, 0.05);
            }
            steps += n + 1;
          }
        }
        if (kind === 0 && tS > 0) { tHit = tS; kind = 2; }
        if (kind && tHit < nearZ) { CT[c] = tHit; CZ[c] = zHit; CK[c] = kind; }
      }
    }
    return { marched, steps };
  }

  /**
   * Every pixel shaded: the sea where its cell has it (near, or far as from orbit), the clouds' underside elsewhere. The
   * sea is shaded once a cell of the picture's 320 × 180 (at a finer render scale each of its pixels takes that color,
   * the edges still its own: its depth by its own ray), and the far sea, with no wave a pixel could show, once a block
   * of two by two cells.
   */
  shade(R) {
    const F = this.F, { cf, cr, cu, H, Rm } = F;
    const W1 = 320, H1 = 180, scale = R.scale || 1, W = R.w, Hh = R.h, FOC = R.focal, F1 = FOC / scale, col = R.color, dep = R.depth, out = this.col;
    const CT = this.cells.t, CZ = this.cells.z, CK = this.cells.k, sky = F.C && !F.above;
    // (each pixel's sunlit share, for a craft's shadow on the water: 255, all of it, where the sea isn't drawn)
    if (!this.sunShare || this.sunShare.length !== W * Hh) this.sunShare = new Uint8Array(W * Hh);
    const sun = this.sunShare;
    sun.fill(255);
    this.frame = (this.frame + 1) | 0;
    let seaPx = 0;
    for (let y = 0; y < H1; y++) {
      const dy1 = -(y + 0.5 - H1 / 2) / F1, py0 = Math.floor(y * scale), py1 = Math.min(Hh - 1, Math.ceil((y + 1) * scale) - 1);
      for (let x = 0; x < W1; x++) {
        const c = y * W1 + x, kind = CK[c], px0 = Math.floor(x * scale), px1 = Math.min(W - 1, Math.ceil((x + 1) * scale) - 1);
        if (!kind) {
          // no sea here: seen from under the clouds, their sheet over it (a pixel at a time: the sky behind each its own)
          if (sky) for (let py = py0; py <= py1; py++) for (let px = px0; px <= px1; px++) {
            const k = py * W + px, dx = (px + 0.5 - W / 2) / FOC, dy = -(py + 0.5 - Hh / 2) / FOC;
            const vz0 = cf[2] + cr[2] * dx + cu[2] * dy;
            if (vz0 > 0.004 && dep[k] === 0) this.skyCloud(R, k, cf[0] + cr[0] * dx + cu[0] * dy, cf[1] + cr[1] * dx + cu[1] * dy, vz0, FOC);
          }
          continue;
        }
        // the cell's sea, by its own ray (the march's), once
        const dx1 = (x + 0.5 - W1 / 2) / F1, tc = CT[c];
        const cx0 = cf[0] + cr[0] * dx1 + cu[0] * dy1, cy0 = cf[1] + cr[1] * dx1 + cu[1] * dy1, cz0 = cf[2] + cr[2] * dx1 + cu[2] * dy1;
        let shaded = false, izC = 0, color = 0, share = 255;
        for (let py = py0; py <= py1; py++) for (let px = px0; px <= px1; px++) {
          const k = py * W + px;
          // each pixel's own hit: on a crest, its ray against the height of the cell's hit; else its own on the sphere
          let t = tc;
          if (scale !== 1) {
            const dx = (px + 0.5 - W / 2) / FOC, dy = -(py + 0.5 - Hh / 2) / FOC;
            const vx0 = cf[0] + cr[0] * dx + cu[0] * dy, vy0 = cf[1] + cr[1] * dx + cu[1] * dy, vz0 = cf[2] + cr[2] * dx + cu[2] * dy;
            if (kind === 1) { t = vz0 < -1e-6 ? (CZ[c] - H) / vz0 : tc; if (!(t > 0)) t = tc; }
            else {
              const a2 = vx0 * vx0 + vy0 * vy0 + vz0 * vz0, bq = vz0 * (Rm + H), cq = H * (2 * Rm + H), disc = bq * bq - a2 * cq;
              if (disc < 0 || bq >= 0) continue;
              t = cq / (-bq + Math.sqrt(disc));
            }
          }
          if (1 / t <= dep[k]) continue;
          if (!shaded) {
            izC = this.pixel(cx0, cy0, cz0, tc, F1, out, x, y);
            color = 0xff000000 | (cl8(out[2]) << 16) | (cl8(out[1]) << 8) | cl8(out[0]);
            share = (SUN_SHARE * 255) | 0; shaded = true;
          }
          seaPx++;
          col[k] = color;
          // (its depth its own, or the clouds' where they hide the water)
          dep[k] = izC > 1 / tc * 1.0000001 ? izC : 1 / t;
          sun[k] = share;
        }
      }
    }
    return seaPx;
  }

  /**
   * One pixel of sea: its ray (vx0, vy0, vz0: the eye's frame, as long as its forward part is 1) meeting the water t m
   * ahead. Its color into out; returns its depth (1/z: the water's, or the clouds' over it where they hide it).
   */
  pixel(vx0, vy0, vz0, t, FOC, out, cx, cy) {
    const F = this.F, { H, Rm, L } = F;
    const vl = Math.sqrt(vx0 * vx0 + vy0 * vy0 + vz0 * vz0), vx = vx0 / vl, vy = vy0 / vl, vz = vz0 / vl;
    const qx = vx0 * t, qy = vy0 * t, qz = H + vz0 * t, dist = t * vl;
    // the point's own up (the sphere's), how high the sun stands over it
    const ul = Math.sqrt(qx * qx + qy * qy + (Rm + qz) * (Rm + qz)), ux = qx / ul, uy = qy / ul, uz = (Rm + qz) / ul;
    let mu = -(vx * ux + vy * uy + vz * uz);
    if (mu < 0.0005) mu = 0.0005;
    const lamG = L[0] * ux + L[1] * uy + L[2] * uz, foot0 = dist / FOC, rho = Math.sqrt(qx * qx + qy * qy);
    let iz = 1 / t;
    if (rho >= FAR_M) {
      // far: the sea as the ball has it from orbit (seaFar), no wave a pixel could show
      const { Et, Nt, Ut, Lt } = F;
      const tx = Et[0] * ux + Nt[0] * uy + Ut[0] * uz, ty = Et[1] * ux + Nt[1] * uy + Ut[1] * uz, tz = Et[2] * ux + Nt[2] * uy + Ut[2] * uz;
      const wx = Et[0] * vx + Nt[0] * vy + Ut[0] * vz, wy = Et[1] * vx + Nt[1] * vy + Ut[1] * vz, wz = Et[2] * vx + Nt[2] * vy + Ut[2] * vz;
      // (once a block of two by two cells: the first of them that's far works it out, the rest take it)
      const blk = (cy >> 1) * 160 + (cx >> 1), FC = this.farC;
      let a;
      if (this.farAt[blk] === this.frame) { out[0] = FC[blk * 5]; out[1] = FC[blk * 5 + 1]; out[2] = FC[blk * 5 + 2]; a = FC[blk * 5 + 3]; SUN_SHARE = FC[blk * 5 + 4]; }
      else {
        texUV(tx, ty, tz, this.p3);
        a = seaFar(F.body, F.D, F.C, F.CC, tx, ty, tz, this.p3[0], this.p3[1], wx, wy, wz, Lt[0], Lt[1], Lt[2], foot0, F.rKm, F.seed, F.cloudOff, F.seaK, F.skyC, F.skyA, out, -1, F.above ? F.sheetK : 0);
        this.farAt[blk] = this.frame; FC[blk * 5] = out[0]; FC[blk * 5 + 1] = out[1]; FC[blk * 5 + 2] = out[2]; FC[blk * 5 + 3] = a; FC[blk * 5 + 4] = SUN_SHARE;
      }
      if (a > 0.5 && F.above) iz = 1 / Math.max(1, t - Math.min(165000, CLOUD_H / mu) / vl);
    } else iz = this.near(qx, qy, t, vx, vy, vz, vx0, vy0, vz0, ux, uy, uz, mu, lamG, foot0, rho, out);
    this.air(dist, mu, lamG, out);
    return iz;
  }

  /** The near sea's pixel (pixel's args): its waves, the water's own color over its floor, the sky in it, foam, clouds. */
  near(qx, qy, t, vx, vy, vz, vx0, vy0, vz0, ux, uy, uz, mu, lamG, foot0, rho, out) {
    const F = this.F, { XY0, J, T0, dfu, dfv, Et, Nt, Ut, L, C, Rm, mt } = F, acc = this.acc, levels = F.levels;
    const xp = XY0[0] + J[0] * qx + J[1] * qy, yp = XY0[1] + J[2] * qx + J[3] * qy;
    // how big the pixel is on the water: across it, and along it where the water's seen slant (widened by how far the
    // water slides under it in a frame, so flying low over it doesn't flicker)
    const footA = foot0 / Math.sqrt(mu > 0.02 ? mu : 0.02), foot = Math.sqrt(footA * footA + F.slide * F.slide);
    // the map's color here (from the eye's own texels) and the point's place in the map's frame
    const fu = T0[0] + dfu[0] * qx + dfu[1] * qy, fv = T0[1] + dfv[0] * qx + dfv[1] * qy;
    let bx = Ut[0] * Rm + Et[0] * qx + Nt[0] * qy, by = Ut[1] * Rm + Et[1] * qx + Nt[1] * qy, bz = Ut[2] * Rm + Et[2] * qx + Nt[2] * qy;
    const bl = Math.sqrt(bx * bx + by * by + bz * bz); bx /= bl; by /= bl; bz /= bl;
    // ── the waves the pixel can show: the grids by its size, the finer and the coarser blended by it ──
    acc[0] = acc[1] = acc[2] = acc[3] = acc[4] = acc[5] = acc[6] = 0;
    const lod = foot > 1 ? Math.log(foot) / LN4 : 0;
    let Lv = lod | 0, fr = lod - Lv, wIn = Lv < levels.length ? inside(levels[Lv], xp, yp) : 0;
    while (Lv < levels.length && wIn === 0) { Lv++; fr = 0; wIn = Lv < levels.length ? inside(levels[Lv], xp, yp) : 0; }
    if (Lv < levels.length) {
      const b2 = fr > 1 - wIn ? fr : 1 - wIn;
      addLevel(levels[Lv], xp, yp, 1 - b2, acc);
      if (b2 > 0) {
        if (Lv + 1 < levels.length && inside(levels[Lv + 1], xp, yp) > 0) addLevel(levels[Lv + 1], xp, yp, b2, acc);
        else this.farWaves(xp, yp, foot, b2);
      }
    } else this.farWaves(xp, yp, foot, 1);
    const h = acc[0];
    // the slopes from the anchor's plane into the eye's frame; the normal; the slope the pixel leaves unseen (the
    // anchor's wind near, the latitude's farther out: the ball's own from orbit)
    const sx = J[0] * acc[1] + J[2] * acc[2], sy = J[1] * acc[1] + J[3] * acc[2];
    let sig2 = acc[5], Upix = F.U;
    if (rho > FAR_M / 3) {
      const wF = sm((rho - FAR_M / 3) / ((FAR_M * 2) / 3)), cl0 = C ? cloudCover(C, fu + F.cloudOff, fv, 1e9, F.rKm, F.seed) : 0;
      Upix += (farWind(F.body, Math.asin(bz), cl0, F.seaK) - Upix) * wF;
      sig2 += coxMunk(Upix) - F.sig2CM;
    }
    if (sig2 < 0.002) sig2 = 0.002;
    let nx = ux - sx, ny = uy - sy, nz = uz;
    const nl = Math.sqrt(nx * nx + ny * ny + nz * nz); nx /= nl; ny /= nl; nz /= nl;
    // the clouds' shadow here: the sheet where the sun's ray from the water meets it
    let lit = 1;
    if (C && L[2] > 0.02) {
      const s = Math.min((CLOUD_H - h) / L[2], 165000), sxC = qx + L[0] * s, syC = qy + L[1] * s;
      lit = 1 - 0.72 * cloudCover(C, T0[0] + dfu[0] * sxC + dfu[1] * syC + F.cloudOff, T0[1] + dfv[0] * sxC + dfv[1] * syC, foot0 > SHADE_FOOT ? foot0 : SHADE_FOOT, F.rKm, F.seed, 2);
    }
    // the water's own color: the map's, and the floor through shallow water
    texRGB(F.D, fu, fv, SF2);
    waterMottle(fu, fv, foot0, F.rKm, F.seed, SF2);
    let depthM = 1e4;
    if (Lv < levels.length) depthM = -this.field.bedAtXY(levels[Lv], xp, yp) + h;
    if (F.G && F.coast) { const gb = this.coastBed(F.G, xp, yp); if (gb !== null) depthM = -gb + h; }
    const shoreFoam = depthM < 60 ? this.floor(xp, yp, depthM, mu, lamG, foot, h, mt) : 0;
    const F0 = seaLight(SF2[0], SF2[1], SF2[2], nx, ny, nz, vx, vy, vz, L[0], L[1], L[2], sig2, F.skyC, F.skyA, lit, (Upix === F.U ? F.wc : whitecapCover(Upix)) * (1 - acc[6]), out);
    // the sky's clouds in the water, mirrored
    if (C && F0 > 0.04) this.mirroredCloud(qx, qy, h, vx, vy, vz, nx, ny, nz, bx, by, bz, foot0, lamG, F0, out);
    // sunlight through a thin crest, seen toward the sun: emerald
    if (h > 0 && L[2] > 0) {
      const toward = (vx * L[0] + vy * L[1]) / ((Math.sqrt(vx * vx + vy * vy) || 1) * F.Lh);
      if (toward > 0) {
        const k2 = toward * toward, crest = Math.min(1, h / F.amax) * k2 * k2 * 0.5 * lit * Math.min(1, L[2] * 4) * CREST_T;
        out[0] += 14 * crest; out[1] += 125 * crest; out[2] += 105 * crest;
      }
    }
    // foam
    const foam = this.foam(xp, yp, h, foot, foot0, shoreFoam);
    if (foam > 0) {
      const sk0 = lamG * 2.5 + 0.3, skyK = F.skyA * (sk0 <= 0 ? 0 : sk0 >= 1 ? 1 : sk0);
      const shF = 0.03 + Math.max(0, Math.min(1, lamG * 1.05 + 0.04)) * lit, fl = WATER.foamA * 255 * (0.3 + shF) + 0.12 * skyK * F.skyC[2];
      out[0] += (fl * 0.98 - out[0]) * foam; out[1] += (fl - out[1]) * foam; out[2] += (fl * 1.01 - out[2]) * foam;
    }
    // the clouds' sheet between the eye and the water, seen from above it
    if (F.above && C && vz0 < 0) {
      const tc = (CLOUD_H - F.H) / vz0;
      if (tc > 0 && tc < t) {
        const cxp = vx0 * tc, cyp = vy0 * tc;
        let lx = Ut[0] * Rm + Et[0] * cxp + Nt[0] * cyp, ly = Ut[1] * Rm + Et[1] * cxp + Nt[1] * cyp, lz = Ut[2] * Rm + Et[2] * cxp + Nt[2] * cyp;
        const ll = Math.sqrt(lx * lx + ly * ly + lz * lz); lx /= ll; ly /= ll; lz /= ll;
        const a = cloudCover(C, T0[0] + dfu[0] * cxp + dfu[1] * cyp + F.cloudOff, T0[1] + dfv[0] * cxp + dfv[1] * cyp, (tc / t) * foot0, F.rKm, F.seed) * F.sheetK;
        if (a > 0) {
          const CC = F.CC, shC = 0.03 + Math.max(0, Math.min(1, lamG * 1.05 + 0.04));
          out[0] += (CC[0] * shC - out[0]) * a; out[1] += (CC[1] * shC - out[1]) * a; out[2] += (CC[2] * shC - out[2]) * a;
          if (a > 0.5) return 1 / tc;
        }
      }
    }
    return 1 / t;
  }

  /**
   * The floor through shallow water, into SF2 (the water's own color: each color taken out on the way down to the floor
   * and back up, by the angles light takes in the water, bent toward the vertical on the way in: Beer and Lambert with
   * Pope and Fry's absorption, so red goes first); returns the shore's wash where it's only a couple of meters deep.
   */
  floor(xp, yp, depthM, mu, lamG, foot, h, mt) {
    const F = this.F, n2 = WATER.n * WATER.n, cv = 1 - (1 - mu * mu) / n2, cs = 1 - (1 - lamG * lamG) / n2;
    const path = (depthM > 0 ? depthM : 0) * (1 / Math.sqrt(cv > 0.3 ? cv : 0.3) + 1 / Math.sqrt(cs > 0.3 ? cs : 0.3));
    const tR = expN(WATER.Kd[0] * path), tG = expN(WATER.Kd[1] * path), tB = expN(WATER.Kd[2] * path);
    // the floor: sand, and darker rock and weed in patches some meters across (only where they're a few pixels)
    const pat = foot < 6 ? (detail(xp * 0.11 + 31, yp * 0.11) - 0.5) * (1 - foot / 6) : 0;
    const rock = sm(0.5 + pat * 2.2);
    SF2[0] = SF2[0] * (1 - tR) + 255 * (0.55 - 0.33 * rock) * tR; SF2[1] = SF2[1] * (1 - tG) + 255 * (0.5 - 0.26 * rock) * tG; SF2[2] = SF2[2] * (1 - tB) + 255 * (0.38 - 0.18 * rock) * tB;
    // the wash at the shore: lace where the water's a couple of meters deep, coming and going with the waves
    if (depthM >= 2.6) return 0;
    const lace = fade2(xp * 0.44 + 57, yp * 0.44, mt * 0.12) + 0.2 * Math.sin(depthM * 3 + h * 2 - mt);
    return (1 - sm((depthM - 0.1) / 2.3)) * sm((lace - 0.3) / Math.max(0.08, Math.min(0.4, foot * 0.4)));
  }

  /** The sky's clouds mirrored in the water (the reflected ray up to their sheet), mixed into out by Fresnel's F0. */
  mirroredCloud(qx, qy, h, vx, vy, vz, nx, ny, nz, bx, by, bz, foot0, lamG, F0, out) {
    const F = this.F, { T0, dfu, dfv } = F;
    const cosi = -(vx * nx + vy * ny + vz * nz), rz = vz + 2 * cosi * nz;
    if (rz <= 0.02) return;
    const s = Math.min((CLOUD_H - h) / rz, 120000), mxC = qx + (vx + 2 * cosi * nx) * s, myC = qy + (vy + 2 * cosi * ny) * s;
    const a = cloudCover(F.C, T0[0] + dfu[0] * mxC + dfu[1] * myC + F.cloudOff, T0[1] + dfv[0] * mxC + dfv[1] * myC, Math.max(foot0, s * 0.006, SHADE_FOOT / 2), F.rKm, F.seed, 2);
    if (a <= 0) return;
    const CC = F.CC, L = F.L, shC = 0.03 + Math.max(0, Math.min(1, L[2] * 1.05 + 0.04)), ca = a * F0 * 0.85;
    const sk0 = lamG * 2.5 + 0.3, sk = SKYR(F.skyC, F.skyA * (sk0 <= 0 ? 0 : sk0 >= 1 ? 1 : sk0), rz);
    out[0] += (CC[0] * shC * 0.8 - sk[0]) * ca; out[1] += (CC[1] * shC * 0.8 - sk[1]) * ca; out[2] += (CC[2] * shC * 0.82 - sk[2]) * ca;
  }

  /**
   * How much foam a pixel shows (0..1): whitecaps where crests broke in the last few seconds (a hard-edged lace that
   * softens only as far as the pixel's too big to show it), the surf over the reef where the waves break by depth, the
   * shore's wash, and the wind's streaks: windrows from a fresh breeze and the long lines of spume in a gale, each a line
   * some tens of centimeters across seen through a pixel's width (a far one a faint thread, never a flicker).
   */
  foam(xp, yp, h, foot, foot0, shoreFoam) {
    const F = this.F, mt = F.mt, seed = F.seed, fw = this.acc[4];
    let foam = shoreFoam;
    if (fw > 0.02) {
      const lace = fade2(xp * 0.7 + 91, yp * 0.7 + 13, mt * 0.25);
      const v = sm((fw * (0.55 + lace) - 0.45) / Math.max(0.06, Math.min(0.5, foot * 0.25)));
      if (v > foam) foam = v;
    }
    if (F.G && F.coast) {
      const sf = this.coastSurf(F.G, xp, yp);
      if (sf > 0) { const v = sf * sm(0.35 + h / F.amax) * sm((fade2(xp * 0.3 + 7, yp * 0.3 + 101, mt * 0.2) + sf - 0.55) / Math.max(0.2, Math.min(0.5, foot * 0.2))); if (v > foam) foam = v; }
    }
    if (F.streak > 0) {
      const U = F.U, across = -F.windN * xp + F.windE * yp, alongW = F.windE * xp + F.windN * yp - F.drift;
      const S1 = 14 + 1.5 * U, w1 = 0.7 + 0.04 * U, idx = Math.round(across / S1), dl = Math.abs(across - idx * S1);
      const cover = Math.max(0, Math.min(dl + foot0 / 2, w1 / 2) - Math.max(dl - foot0 / 2, -w1 / 2)) / Math.max(foot0, 1e-3);
      // (broken into lengths of some tens of meters, fainter where the pixel is wider than the line is long)
      if (cover > 0) { const v = Math.min(1, cover) * F.streak * 0.45 * sm((detail(alongW * 0.035 + 149, idx * 0.37) - 0.55) / 0.2) * sm(1.5 - foot0 / 6); if (v > foam) foam = v; }
      if (F.spume > 0) {
        const S2 = 5.5, w2 = 0.9, i2 = Math.round(across / S2 + 0.5), d2 = Math.abs(across - (i2 - 0.5) * S2);
        const c2 = Math.max(0, Math.min(d2 + foot0 / 2, w2 / 2) - Math.max(d2 - foot0 / 2, -w2 / 2)) / Math.max(foot0, 1e-3);
        if (c2 > 0) { const v = Math.min(1, c2) * F.spume * sm((detail(alongW * 0.012 + 211, i2 * 0.41 + 37) - 0.3) / 0.2); if (v > foam) foam = v; }
      }
    }
    return foam;
  }

  /** The air between the eye and a pixel dist m off: the ground's haze low down; high up the ball's limb and rim. */
  air(dist, mu, lamG, out) {
    const F = this.F, atmo = F.atmo;
    if (!atmo) return;
    if (F.wOrb < 1) {
      const q = dist / 1000 / (F.hor * 1.2), hz = pow16(q) * atmo * 0.8 * F.hazeK * (1 - F.wOrb), c = F.hazeC, k = F.hazeTo;
      out[0] += (c[0] * k - out[0]) * hz; out[1] += (c[1] * k - out[1]) * hz; out[2] += (c[2] * k - out[2]) * hz;
    }
    if (F.wOrb > 0) {
      const m1 = 1 - mu, w = F.wOrb;
      if (F.limb) { const lw = m1 * Math.sqrt(Math.sqrt(m1)) * 0.85 * Math.max(0, Math.min(1, lamG * 1.3 + 0.45)) * w, c = F.limb; out[0] += (c[0] - out[0]) * lw; out[1] += (c[1] - out[1]) * lw; out[2] += (c[2] - out[2]) * lw; }
      const rim = m1 * m1 * m1 * atmo * Math.max(0, Math.min(1, lamG + 0.35)) * w, c = F.rimC;
      out[0] += (c[0] - out[0]) * rim; out[1] += (c[1] - out[1]) * rim; out[2] += (c[2] - out[2]) * rim;
    }
  }

  /** The sea's height for the march at (x, y) of the anchor's plane, from the grid a pixel of foot meters reads. */
  heightAt(x, y, foot) {
    const levels = this.F.levels;
    let L = foot > 1 ? (Math.log(foot) / LN4) | 0 : 0;
    for (; L < levels.length; L++) {
      const Lv = levels[L], N = Lv.N, fx = (x - Lv.x0) / Lv.s, fy = (y - Lv.y0) / Lv.s;
      if (fx < 0 || fy < 0 || fx >= N - 1 || fy >= N - 1) continue;
      const i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, o = j * N + i, h = Lv.h;
      return (h[o] * (1 - a) + h[o + 1] * a) * (1 - b) + (h[o + N] * (1 - a) + h[o + N + 1] * a) * b;
    }
    return 0;
  }

  /**
   * Past the grids: the anchor's trains themselves, those long enough to show at this pixel's size (faded as a grid
   * fades them, its texel half the pixel), added into acc with weight w; what they can't show counted as roughness.
   */
  farWaves(x, y, foot, w) {
    const F = this.F, acc = this.acc, s = foot / 2;
    let h = 0, he = 0, hn = 0, brk = 0, sig = 0;
    if (F.lamMax > 4 * s) {
      // (longest first: past the first too short to show, none of the rest shows either)
      const T = F.farT;
      for (let i = 0; i < T.length; i++) {
        const t = T[i], fade = trainFade(t.lam / s);
        if (fade <= 0) break;
        const p = t.kx * x + t.ky * y + t.ph, a = t.a * fade, sn = Math.sin(p), cs = Math.cos(p), ak = a * t.k;
        h += a * sn; he += a * t.kx * cs; hn += a * t.ky * cs; brk += a * t.q * sn; sig += ak * ak * 0.5;
      }
      const S = F.farS;
      if (S) {
        const sw = stormWeight(x, y);
        if (sw > 0) for (let i = 0; i < S.length; i++) {
          const t = S[i], fade = trainFade(t.lam / s);
          if (fade <= 0) break;
          const p = t.kx * x + t.ky * y + t.ph, a = t.a * fade * sw, sn = Math.sin(p), cs = Math.cos(p), ak = a * t.k;
          h += a * sn; he += a * t.kx * cs; hn += a * t.ky * cs; brk += a * t.q * sn; sig += ak * ak * 0.5;
        }
      }
      acc[0] += h * w; acc[1] += he * w; acc[2] += hn * w; acc[3] += brk * w;
    }
    const u = F.sig2CM - sig;
    acc[5] += (u > 0.002 ? u : 0.002) * w;
  }

  /** The coast's floor at (x, y) of its anchor's plane (m), from its waves' grid, or null off it. */
  coastBed(G, x, y) {
    const fx = (x - G.x0) / G.s, fy = (y - G.x0) / G.s, n = G.n;
    if (fx < 0 || fy < 0 || fx >= n - 1 || fy >= n - 1) return null;
    const i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, o = j * n + i, B = G.bed;
    return (B[o] * (1 - a) + B[o + 1] * a) * (1 - b) + (B[o + n] * (1 - a) + B[o + n + 1] * a) * b;
  }
  /** How hard the surf breaks at (x, y) of the coast's plane (0..1), or 0 off its grid. */
  coastSurf(G, x, y) {
    const fx = (x - G.x0) / G.s, fy = (y - G.x0) / G.s, n = G.n;
    if (fx < 0 || fy < 0 || fx >= n - 1 || fy >= n - 1) return 0;
    const i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, o = j * n + i, S = G.surf;
    return ((S[o] * (1 - a) + S[o + 1] * a) * (1 - b) + (S[o + n] * (1 - a) + S[o + n + 1] * a) * b) / 255;
  }

  /** A pixel of sky, seen from under the clouds' sheet: the sheet's underside where the ray meets it, through the air. */
  skyCloud(R, k, vx0, vy0, vz0, FOC) {
    const F = this.F, { H, Rm, curve, Et, Nt, Ut, T0, dfu, dfv, L, CC } = F;
    // where the ray climbs to the sheet (the sheet curving away below it: the quadratic's nearer root)
    const hh = vx0 * vx0 + vy0 * vy0, A = hh * curve, B = vz0, Cq = H - CLOUD_H, disc = B * B - 4 * A * Cq;
    if (disc < 0) return;
    const tc = (2 * -Cq) / (B + Math.sqrt(disc));
    if (!(tc > 0)) return;
    const cx = vx0 * tc, cy = vy0 * tc, rc = Math.sqrt(cx * cx + cy * cy);
    if (rc > 250000) return;
    let lx = Ut[0] * Rm + Et[0] * cx + Nt[0] * cy, ly = Ut[1] * Rm + Et[1] * cx + Nt[1] * cy, lz = Ut[2] * Rm + Et[2] * cx + Nt[2] * cy;
    const ll = Math.sqrt(lx * lx + ly * ly + lz * lz); lx /= ll; ly /= ll; lz /= ll;
    let fu, fv;
    if (rc < FAR_M) { fu = T0[0] + dfu[0] * cx + dfu[1] * cy; fv = T0[1] + dfv[0] * cx + dfv[1] * cy; }
    else { texUV(lx, ly, lz, this.p3); fu = this.p3[0]; fv = this.p3[1]; }
    const vl = Math.sqrt(hh + vz0 * vz0), dist = tc * vl;
    // (and fading into the sky with distance, as the air between hides it: Koschmieder's, about 40 km of seeing)
    const a = cloudCover(F.C, fu + F.cloudOff, fv, dist / FOC, F.rKm, F.seed) * Math.exp((-3.912 * dist) / 40000) * F.sheetK;
    if (a <= 0) return;
    const col = R.color, p = col[k];
    let r = p & 255, g = (p >>> 8) & 255, b = (p >>> 16) & 255;
    // the underside: lit from above through the cloud, darker the thicker it is
    const lamC = L[2] * 1.05 + 0.04, shC = (0.03 + (lamC <= 0 ? 0 : lamC >= 1 ? 1 : lamC)) * (1 - 0.45 * a);
    let cr = CC[0] * shC, cg = CC[1] * shC, cb = CC[2] * shC;
    // through the air: as the ground's haze, by how far
    if (F.atmo) {
      const q = dist / 1000 / (F.hor * 1.2), hz = pow16(q) * F.atmo * 0.8 * F.hazeK, c = F.hazeC, kk = F.hazeTo;
      cr += (c[0] * kk - cr) * hz; cg += (c[1] * kk - cg) * hz; cb += (c[2] * kk - cb) * hz;
    }
    r += (cr - r) * a; g += (cg - g) * a; b += (cb - b) * a;
    col[k] = 0xff000000 | (cl8(b) << 16) | (cl8(g) << 8) | cl8(r);
    if (a > 0.5) R.depth[k] = 1 / tc;
  }
}
const SF2 = [0, 0, 0];
/** The grids when there are none to work out (the eye too high for any wave to show). */
const NO_FIELD = { levels: [], amax: 0, smax: 0, G: null, ms: 0 };
/** q^1.6 for q in 0..1 (the haze's growth with distance, as the ground's mesh has it), from a table; 1 past 1. */
const POW16 = Float32Array.from({ length: 1026 }, (_, i) => Math.min(1, i / 1024) ** 1.6);
const pow16 = (q) => { if (q >= 1) return 1; if (!(q > 0)) return 0; const f = q * 1024, i = f | 0; return POW16[i] + (POW16[i + 1] - POW16[i]) * (f - i); };
/** How much of the light under a crest gets through its last meter and a half of water (green's share). */
const CREST_T = Math.exp(-WATER.Kd[1] * 1.5);
/** e^(−x) from a table (x ≥ 0; 0 past 16). */
const EXP_T = Float32Array.from({ length: 4097 }, (_, i) => Math.exp(-i / 256));
const expN = (x) => (x >= 16 ? 0 : x <= 0 ? 1 : EXP_T[(x * 256) | 0]);
const SKYR_ = [0, 0, 0];
/** The sky's light straight up from the water at height rz (its reflection's), sun ignored: for a reflected cloud's mix. */
function SKYR(c, k, rz) { return skyLight(c, k, rz, 0, SKYR_); }

const cl8 = (v) => (v <= 0 ? 0 : v >= 255 ? 255 : v | 0);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const wrapD = (d) => (d > TEX_W / 2 ? d - TEX_W : d < -TEX_W / 2 ? d + TEX_W : d);
/** The map's color at texels (fu, fv), bilinear: into out. */
function texRGB(Dt, fu, fv, out) {
  if (fu < 0 || fu >= TEX_W) fu -= TEX_W * Math.floor(fu / TEX_W);
  if (fv < 0) fv = 0; else if (fv > TEX_H - 1.001) fv = TEX_H - 1.001;
  const i0 = fu | 0, j0 = fv | 0, i1 = i0 + 1 < TEX_W ? i0 + 1 : 0, wu = fu - i0, wv = fv - j0;
  const p00 = (j0 * TEX_W + i0) * 3, p10 = (j0 * TEX_W + i1) * 3, p01 = p00 + TEX_W * 3, p11 = p10 + TEX_W * 3;
  for (let q = 0; q < 3; q++) out[q] = (Dt[p00 + q] * (1 - wu) + Dt[p10 + q] * wu) * (1 - wv) + (Dt[p01 + q] * (1 - wu) + Dt[p11 + q] * wu) * wv;
  return out;
}
