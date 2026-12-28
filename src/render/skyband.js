// The Milky Way's glow across a system's sky, for the Milky Way's systems (src/space/milkyway.js): how bright the
// galaxy's starlight is in each direction from where you are. A direction's brightness is the stars' light summed out
// along the line of sight to the galaxy's edge, each stretch dimmed by the dust in front of it. The dust is a layer
// much thinner than the stars' disk, thicker toward the inner galaxy, clumped into clouds, and laid along the arms'
// inner edges (the density map's dust channel). So from Sol the band is brightest toward Sagittarius, where the bulge
// shows above and below the plane, split by a dark rift where the dust hides the plane itself, and dimmer toward the
// anticenter; from out on the rim the galaxy is a glow over one side of the sky.
//
// The map is kept in the galaxy's frame: columns are galactic longitude (azimuth in x-y, from -180° to 180°), rows
// latitude (elevation toward +z), packed closer near the plane, where the band is. It is computed once for each 250
// ly of position (on arrival in a system: about 40 ms) and cached. The band's points (bandPoints) are drawn from it in
// proportion to its light and turned into the system's own frame (sys.frame, a 3x3 matrix taking the galaxy's
// directions into the system's; with none, the galaxy's own).
import { MW, galaxyMap, galaxyModel } from '../space/milkyway.js';
import { hash, noise3 } from './gfx.js';

export const BAND_W = 96; // columns (longitude, 3.75° each)
export const BAND_H = 48; // rows (latitude: about 1° each near the plane, 9° near the poles)
const QUANT_LY = 250; // the map is the same within each 250 ly cube
const LAT_A = 0.3; // how much of the rows' spacing is even (the rest packs them toward the plane)
const STEPS = 48; // steps along each line of sight, each about a fifth longer than the one before
const S0 = 20, SMAX = 200000; // the first step and the farthest reach (ly)
const DUST_H = 190; // the dust layer's scale height (ly), a third of the stars' thin disk
const DUST_RL = 15000; // its radial scale length (ly): thicker toward the inner galaxy
const KAPPA = 2.6e-4; // extinction a ly in the plane at Sol's radius (about a magnitude a kiloparsec)
const L_DARK = 1500, L_FULL = 30000; // the summed starlight (ly at Sol's density) that looks black, and full bright
const TAU_MAX = 10; // past this much dust nothing more shows
const YOUNG_K = 1.2; // the arms' young stars' extra light, at an arm's full strength (Sol's density 1)
const YOUNG_H = 160; // ... and the scale height of their layer (ly)

/** A row's latitude (rad) from t in -1..1: evenly spaced near the poles, packed toward the plane. */
const latOfT = (t) => (Math.PI / 2) * (LAT_A * t + (1 - LAT_A) * t * t * t);
/** The inverse: t (-1..1) for a latitude (rad). */
function tOfLat(el) {
  const y = (2 * el) / Math.PI;
  let t = Math.max(-1, Math.min(1, y));
  for (let k = 0; k < 8; k++) { const f = LAT_A * t + (1 - LAT_A) * t * t * t - y, df = LAT_A + 3 * (1 - LAT_A) * t * t; t -= f / df; }
  return Math.max(-1, Math.min(1, t));
}
/** The latitude (rad) at a fractional row (0 the bottom edge, BAND_H the top). */
const rowLat = (j) => latOfT((j / BAND_H) * 2 - 1);

/**
 * How bright an amount of summed starlight looks, as an eye sees it, on a log scale: from Sol, the sky toward the
 * galactic poles black, the band round the sky about a third, the star clouds toward the core about 1. A fixed
 * exposure, so out on the rim most of the sky is black, and in the bulge all of it shines, toward the core past 1.
 */
export function bandTone(L) {
  const t = Math.log(Math.max(L, L_DARK) / L_DARK) / Math.log(L_FULL / L_DARK);
  return t * Math.sqrt(t);
}

/** A direction turned by a frame (3x3, as rows; or 9 numbers, row by row), or as it is with none. */
export function applyFrame(F, v) {
  if (!F) return v;
  if (F.length === 9) return [F[0] * v[0] + F[1] * v[1] + F[2] * v[2], F[3] * v[0] + F[4] * v[1] + F[5] * v[2], F[6] * v[0] + F[7] * v[1] + F[8] * v[2]];
  return [F[0][0] * v[0] + F[0][1] * v[1] + F[0][2] * v[2], F[1][0] * v[0] + F[1][1] * v[1] + F[1][2] * v[2], F[2][0] * v[0] + F[2][1] * v[1] + F[2][2] * v[2]];
}

// ───────── the line of sight ─────────
const CX = MW.core[0], CY = MW.core[1], HALO2 = 150000 * 150000, BULGE2 = MW.bulgeR * MW.bulgeR, RIM2 = MW.radius * MW.radius;
let SOLD = 0;
/** The density map's scale: its density at Sol (so a ly through Sol's neighborhood counts 1). */
function solScale() {
  if (!SOLD) { const m = galaxyMap().sample(0, 0); SOLD = (m.r + m.g * 0.55) * (1 + MW.thickK) + haloAt(CX * CX + CY * CY, 0); }
  return SOLD;
}
/** milkyway.js's halo, inlined (this runs a quarter of a million times a map). */
function haloAt(R2, z) {
  const re = Math.sqrt(R2 + (z * z) / 0.4096);
  if (re > 150000) return 0;
  const f = 0.004 * Math.exp(2.8 * Math.log((MW.R0 + 4000) / (re + 4000)));
  if (re <= 120000) return f;
  const t = (re - 120000) / 30000;
  return f * (1 - t * t * (3 - 2 * t));
}
/** The integer hash for the dust's clouds (as milkyway.js's, never Math.sin). */
function ih(a, b, c) {
  let v = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1442695041) ^ 0x2f6b9d1;
  v = Math.imul(v ^ (v >>> 13), 1274126177);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
}
/** How thick the dust's clouds are at a point (0..1): value noise on a 900 ly lattice, 260 ly in height. */
function cloudAt(x, y, z) {
  const fx = x / 900, fy = y / 900, fz = z / 260, ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
  let tx = fx - ix, ty = fy - iy, tz = fz - iz;
  tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty); tz = tz * tz * (3 - 2 * tz);
  const a0 = ih(ix, iy, iz), a1 = ih(ix + 1, iy, iz), b0 = ih(ix, iy + 1, iz), b1 = ih(ix + 1, iy + 1, iz);
  const c0 = ih(ix, iy, iz + 1), c1 = ih(ix + 1, iy, iz + 1), d0 = ih(ix, iy + 1, iz + 1), d1 = ih(ix + 1, iy + 1, iz + 1);
  const lo = a0 + (a1 - a0) * tx + (b0 + (b1 - b0) * tx - a0 - (a1 - a0) * tx) * ty;
  const hi = c0 + (c1 - c0) * tx + (d0 + (d1 - d0) * tx - c0 - (c1 - c0) * tx) * ty;
  return lo + (hi - lo) * tz;
}

// What sight() found at a point: the stars' density (Sol's 1), the light they give (on the same scale), the part of
// that from the arms' young stars, and the dust (Sol's plane 1).
let RHO = 0, LIGHT = 0, ARM = 0, DUST = 0;
/**
 * The stars and the dust at a point (ly): milkyway.js's smoothed density (its map, its height falloff and its halo, the
 * same sums as densityAt(p, true), without making objects); their light, which is the density's but for the arms' young
 * stars, few but bright, in a layer as thin as the dust's (so the band is narrower and brighter along the arms than the
 * star counts alone would make it); and the dust layer. Sets RHO, LIGHT, ARM and DUST.
 */
function sight(x, y, z, data, N) {
  const gx = x - CX, gy = y - CY, R2 = gx * gx + gy * gy, u = gx / MW.mapSize + 0.5, v = gy / MW.mapSize + 0.5, az = z < 0 ? -z : z;
  let r = 0, g = 0, b = 0, h = 0;
  if (u >= 0 && u < 1 && v >= 0 && v < 1) {
    // the map, bilinear (as galaxyMap().sample)
    const fx = u * N - 0.5, fy = v * N - 0.5, x0 = fx < 0 ? 0 : Math.min(N - 1, fx | 0), y0 = fy < 0 ? 0 : Math.min(N - 1, fy | 0);
    const x1 = x0 + 1 < N ? x0 + 1 : x0, y1 = y0 + 1 < N ? y0 + 1 : y0, tx = Math.min(1, Math.max(0, fx - x0)), ty = Math.min(1, Math.max(0, fy - y0));
    const o00 = (y0 * N + x0) * 4, o10 = (y0 * N + x1) * 4, o01 = (y1 * N + x0) * 4, o11 = (y1 * N + x1) * 4;
    const w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
    r = (data[o00] * w00 + data[o10] * w10 + data[o01] * w01 + data[o11] * w11) / 255;
    g = (data[o00 + 1] * w00 + data[o10 + 1] * w10 + data[o01 + 1] * w01 + data[o11 + 1] * w11) / 255;
    b = (data[o00 + 2] * w00 + data[o10 + 2] * w10 + data[o01 + 2] * w01 + data[o11 + 2] * w11) / 255;
    // (milkyway.js's heightFalloff: the thin disk thickening into the bulge, and the thick disk)
    if (r > 0 || g > 0) h = Math.exp(-az / (MW.thinHalfH + (MW.bulgeHalfH - MW.thinHalfH) * Math.exp(-R2 / BULGE2))) + MW.thickK * Math.exp(-az / MW.thickH);
  }
  const sol = SOLD || solScale();
  RHO = ((r + g * 0.55) * h + haloAt(R2, z)) / sol;
  const young = g > 0 ? (YOUNG_K * g * Math.exp(-az / YOUNG_H)) / sol : 0;
  LIGHT = RHO + young;
  ARM = (g * 0.55 * h) / sol + young;
  // the dust: a thin layer, thicker inward, in clouds, and in lanes along the arms' inner edges
  DUST = 0;
  if (az < DUST_H * 8 && R2 < RIM2) {
    const R = Math.sqrt(R2), edge = Math.min(1, (MW.radius - R) / (MW.radius * 0.2)), cloud = cloudAt(x, y, z);
    DUST = (Math.exp(-(Math.max(R, 4000) - MW.R0) / DUST_RL) * edge + 2.2 * b) * Math.exp(-az / DUST_H) * (0.15 + 1.9 * cloud * cloud);
  }
}
/** The stars' density at a point as the band sums it (for the tests: it is densityAt(p, true)'s). */
export function sightDensity(p) {
  const G = galaxyMap();
  sight(p[0], p[1], p[2], G.data, G.size);
  return RHO;
}

/** The steps' far ends (ly), growing geometrically from S0 to SMAX. */
const STEP_END = (() => {
  const out = new Float64Array(STEPS + 1), r = Math.pow(SMAX / S0, 1 / (STEPS - 1));
  for (let k = 1; k <= STEPS; k++) out[k] = S0 * Math.pow(r, k - 1);
  return out;
})();

const cache = new Map();
/** A job's slice (ms): bandMapJob and bandPointsJob yield once they've worked this long. */
const JOB_SLICE_MS = 0.4;
const clockMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
/**
 * The band's map seen from a position (ly, the galaxy's frame): { W, H, lum (the summed starlight in each cell, in ly
 * at Sol's density), cool (how much of it is the arms' young stars, 0..1), pos (the middle of the 250 ly cube it was
 * seen from) }.
 */
export function bandMap(pos) {
  const g = bandMapJob(pos);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}
/**
 * bandMap as a job (Continuum's destination preparation, src/flight/continuum.js): a generator that yields every
 * fraction of a millisecond (JOB_SLICE_MS) and returns the map, cached as bandMap caches it. The same map, cell
 * for cell, as bandMap's.
 */
export function* bandMapJob(pos) {
  const q = pos.map((v) => Math.round(v / QUANT_LY));
  const key = `${galaxyModel()}|${q.join(',')}`; // (the map's version: the band is the whole galaxy's light)
  const hit = cache.get(key);
  if (hit) return hit;
  const at = q.map((v) => v * QUANT_LY);
  const map = { W: BAND_W, H: BAND_H, lum: new Float32Array(BAND_W * BAND_H), cool: new Float32Array(BAND_W * BAND_H), pos: at };
  yield* integrate(map, at);
  const again = cache.get(key); // (made whole by a bandMap call while this job waited between its slices)
  if (again) return again;
  if (cache.size >= 6) cache.delete(cache.keys().next().value); // (each about 3 MB with its points: a few kept, for the systems round you)
  cache.set(key, map);
  return map;
}

/** Sum the starlight along each cell's line of sight, each step's dimmed by the dust before it (a generator: it yields every JOB_SLICE_MS). */
function* integrate(map, pos) {
  const G = galaxyMap(), N = G.size, data = G.data, [px, py, pz] = pos;
  let t0 = clockMs();
  const cosAz = new Float64Array(BAND_W), sinAz = new Float64Array(BAND_W);
  for (let i = 0; i < BAND_W; i++) { const az = ((i + 0.5) / BAND_W) * 2 * Math.PI - Math.PI; cosAz[i] = Math.cos(az); sinAz[i] = Math.sin(az); }
  for (let j = 0; j < BAND_H; j++) {
    const el = rowLat(j + 0.5), ce = Math.cos(el), dz = Math.sin(el);
    for (let i = 0; i < BAND_W; i++) {
      const dx = ce * cosAz[i], dy = ce * sinAz[i];
      let tau = 0, L = 0, La = 0;
      for (let k = 1; k <= STEPS; k++) {
        const s = (STEP_END[k - 1] + STEP_END[k]) / 2, ds = STEP_END[k] - STEP_END[k - 1];
        const x = px + dx * s, y = py + dy * s, z = pz + dz * s, gx = x - CX, gy = y - CY;
        if (gx * gx + gy * gy + z * z > HALO2 && gx * dx + gy * dy + z * dz > 0) break; // (past the halo, going on out)
        sight(x, y, z, data, N);
        const dtau = KAPPA * DUST * ds, seen = Math.exp(-(tau + dtau / 2)) * ds;
        L += LIGHT * seen;
        La += ARM * seen;
        tau += dtau;
        if (tau > TAU_MAX) break;
      }
      const o = j * BAND_W + i;
      map.lum[o] = L;
      map.cool[o] = L > 0 ? Math.min(1, La / L) : 0;
      if (clockMs() - t0 > JOB_SLICE_MS) { yield; t0 = clockMs(); }
    }
  }
}

/** The summed starlight at a fractional cell (column fx, row fy, cells' middles at +0.5), bilinear. */
function lumAtCell(map, fx, fy) {
  fx -= 0.5; fy -= 0.5;
  const x0 = Math.floor(fx), tx = fx - x0, y0 = Math.max(0, Math.min(BAND_H - 1, Math.floor(fy))), y1 = Math.min(BAND_H - 1, y0 + 1), ty = Math.max(0, Math.min(1, fy - y0));
  const xa = ((x0 % BAND_W) + BAND_W) % BAND_W, xb = (xa + 1) % BAND_W, lum = map.lum;
  const a = lum[y0 * BAND_W + xa] + (lum[y0 * BAND_W + xb] - lum[y0 * BAND_W + xa]) * tx, b = lum[y1 * BAND_W + xa] + (lum[y1 * BAND_W + xb] - lum[y1 * BAND_W + xa]) * tx;
  return a + (b - a) * ty;
}
/** The summed starlight in a direction (a unit vector in the galaxy's frame). */
export function bandLum(map, d) {
  const az = Math.atan2(d[1], d[0]), el = Math.asin(Math.max(-1, Math.min(1, d[2])));
  return lumAtCell(map, ((az + Math.PI) / (2 * Math.PI)) * BAND_W, ((tOfLat(el) + 1) / 2) * BAND_H);
}
/** The same at a galactic longitude and latitude (deg). */
export function bandLumAt(map, l, b) {
  const L = (l * Math.PI) / 180, B = (b * Math.PI) / 180;
  return bandLum(map, [Math.cos(B) * Math.cos(L), Math.cos(B) * Math.sin(L), Math.sin(B)]);
}

/** A cell's solid angle (sr) in row j. */
const cellSr = (j) => ((2 * Math.PI) / BAND_W) * (Math.sin(rowLat(j + 1)) - Math.sin(rowLat(j)));
/** How much of the galaxy's light the whole sky holds: its brightness summed over the sphere (sr at full brightness). */
export const bandLight = (map) => lightCdf(map).total;

const WARM = [152, 130, 118], COOL = [116, 126, 168];
/** The map's cells as a running sum of their light, to draw places from in proportion to it. */
function lightCdf(map) {
  const cdf = new Float64Array(BAND_W * BAND_H);
  let total = 0;
  for (let j = 0; j < BAND_H; j++) {
    const sr = cellSr(j);
    for (let i = 0; i < BAND_W; i++) { const o = j * BAND_W + i; total += bandTone(map.lum[o]) * sr; cdf[o] = total; }
  }
  return { cdf, total };
}
/** The k-th place drawn from the map: its cell (o) and fractional column and row (fx, fy), and its direction. */
function drawPlace({ cdf, total }, k, seed) {
  const u = hash(k, 1, seed) * total;
  let lo = 0, hi = cdf.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < u) lo = m + 1; else hi = m; }
  const fx = (lo % BAND_W) + hash(k, 2, seed), fy = ((lo / BAND_W) | 0) + hash(k, 3, seed);
  const az = (fx / BAND_W) * 2 * Math.PI - Math.PI, el = rowLat(fy), ce = Math.cos(el);
  return { o: lo, fx, fy, g: [ce * Math.cos(az), ce * Math.sin(az), Math.sin(el)] };
}
/** The points' colors, from the warm to the cool in eight steps (shared, so thousands of points hold a few arrays). */
const COLORS = Array.from({ length: 9 }, (_, i) => [0, 1, 2].map((q) => Math.round(WARM[q] + ((COOL[q] - WARM[q]) * i) / 8)));
const colorAt = (map, o) => COLORS[Math.round(Math.min(1, map.cool[o]) * 8)];
/** A direction turned into the system's frame, with its azimuth and elevation there. */
const placed = (frame, g) => { const d = applyFrame(frame, g); return { d, az: Math.atan2(d[1], d[0]), el: Math.asin(Math.max(-1, Math.min(1, d[2]))) }; };

const PTS = 10000; // band points for a steradian of sky at full brightness
const MAX_PTS = 14000; // (each costs a little every frame: past this many, each is brighter instead)
/**
 * The band as points to draw, in the system's own frame: [{ d (unit vector), az, el, a (alpha), c (color) }]. They are
 * scattered over the map in proportion to its brightness, so the star clouds are thick with them and the sky away from
 * the band holds a few; how many there are follows how much of the galaxy's light the sky holds. A fine grain fixed to
 * the galaxy's directions clumps them; the warm old stars of the bulge and the disk, the cooler young ones of the arms.
 * In the galaxy's own frame they're made once a map and shared by every system that sees it.
 */
export function bandPoints(map, frame = null) {
  const g = bandPointsJob(map, frame);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}
/** bandPoints as a job (Continuum's destination preparation): yields every JOB_SLICE_MS, returns the same points bandPoints gives. */
export function* bandPointsJob(map, frame = null) {
  if (!frame && map.points) return map.points;
  const L = lightCdf(map), want = PTS * L.total, count = Math.max(600, Math.min(MAX_PTS, Math.round(want))), boost = Math.min(2.5, Math.max(1, want / count)), out = [];
  yield;
  let t0 = clockMs();
  for (let k = 0; k < count; k++) {
    if (clockMs() - t0 > JOB_SLICE_MS) { yield; t0 = clockMs(); }
    const { o, fx, fy, g } = drawPlace(L, k, 405);
    const tone = bandTone(lumAtCell(map, fx, fy));
    // the star clouds' grain: a fine noise fixed to the galaxy's own directions
    const grain = noise3(g[0] * 22 + 40, g[1] * 22 + 40, g[2] * 60 + 40, 23);
    const a = Math.min(0.7, (0.16 + 0.7 * grain * grain) * (0.55 + 0.45 * Math.sqrt(tone)) * boost);
    out.push({ ...placed(frame, g), a, c: colorAt(map, o) });
  }
  if (!frame) { if (map.points) return map.points; map.points = out; } // (made whole by a bandPoints call while this job waited)
  return out;
}
