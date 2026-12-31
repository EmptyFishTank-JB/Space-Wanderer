// The Milky Way, finite and at its real size: the galaxy of the 'milky-way-v1' world model (new careers). Positions are
// in light-years in the game's own frame, heliocentric galactic: Sol at (0, 0, 0); x points at the galactic center
// (Sagittarius A*, galactic longitude 0), 26,000 ly away; y toward longitude 90°, the way the disk turns at Sol; z is
// height, toward the north galactic pole. So a direction's azimuth in x-y is its galactic longitude, and its elevation
// its latitude. Seen from the north, the disk turns clockwise.
//
// The density (after the galaxy map spec and its density file): a top-down map baked once into a 512 × 512 RGBA array
// (R the base density: the bulge, the bar, the disk falling off to its rim; G the spiral arms; B the dust lanes on the
// arms' inner edges) over a 100,000 ly square on the core, and in height an analytic falloff: a thin disk 550 ly to its
// half-height in the arms thickening to 5,000 ly in the bulge, a thick disk, and a sparse halo. Close in, a 3D noise
// clumps the stars so the map's 195 ly pixels never show.
//
// The arms follow a published map: the log spirals fitted to masers by Reid et al. (2019, ApJ 885, 131), scaled so the
// core is 26,000 ly from Sol: the two major arms (Scutum-Centaurus and Perseus), two minor ones (Sagittarius-Carina and
// Norma-Outer) and the Local Arm, the Orion Spur, through Sol. The bar is 27,000 ly long, its near end seen from Sol at
// galactic longitude +28°.
//
// Stars come in 20 ly cubes: each cube's count drawn around the density at its middle (about 30 near Sol), seeded from
// the cube's integer coordinates by the project's own integer hash, so every browser builds the same galaxy. Their ids:
// `mw1:cx.cy.cz.n` (n the draw, so a star left out never moves another's id). The real stars near Sol (and the best-known
// ones farther out) are a catalog placed where they are, ids `real:<key>` ('real:sol'); generated stars keep out of the
// bubble the catalog covers. Pure: no DOM.
//
// Two versions of the top-down map (the galaxy's world model, docs/galmap-mw/README.md). 'milky-way-v1', the first: Reid's arms
// each drawn over the stretch of azimuth it was given, which left every arm on one side of the core, wrapped round it like a
// nautilus shell, with Sagittarius-Carina and Norma-Outer bent into near circles past their kinks, and a bulge 8,000 ly round.
// 'milky-way-v2' (new careers): a barred spiral, four arms at one pitch (MW2.pitch) each wound from near the bar's ends out to
// the rim, crossing Sol's azimuth where Reid puts them (Scutum-Centaurus and Perseus the major pair, 180 degrees apart; Sagittarius-Carina
// and Norma-Outer the minor, Norma becoming the Outer arm a turn out), the Local Arm as before, a smaller bulge and a
// flat-ended bar. Within MW2.keepLy of Sol v2's map is v1's to the byte (blended to v2 over MW2.blendLy), so the stars
// round Sol, everything settled and the catalog's neighbors, are the same in both; farther out the stars follow the new map.
// A career keeps the version it began in (world.js careerGalaxy): saves made before v2 stay on v1. galaxyModel() is the
// one in use; the caches below are each kept per version.
import { hashString, seedRng, rand } from '../sim/rng.js';

export const MW = {
  id: 'milky-way-v1',
  core: [26000, 0, 0], // Sagittarius A*
  R0: 26000, // Sol to the core
  radius: 50000, // the disk's edge (its stars fading out over the last fifth)
  mapSize: 100000, // the top-down map's side, on the core
  mapPx: 512,
  maxZoom: 140000, // the galaxy map's farthest zoom
  bulgeR: 8000,
  bulgeHalfH: 5000, // the disk's half-height in the bulge
  thinHalfH: 550, // ... and in the arms
  thickH: 2900, // the thick disk's scale height
  thickK: 0.12,
  barTipLon: 28, // (deg: where the bar's near end is seen from Sol)
  barHalfLen: 13500,
  barHalfWid: 3600,
  cubeLy: 20,
  starsAtSol: 30, // per 20 ly cube, about the real count near the Sun
  maxPerCube: 260, // (a cap on the core's crowding, for the searches' sake)
  catalogLy: 15, // the bubble the catalog covers: no generated stars in it
};
const D2R = Math.PI / 180;
const KPC = MW.R0 / 8.15; // light-years to a kiloparsec, at Reid's 8.15 kpc to the center

/** The map's versions (the galaxy's world model), oldest first; a new career's is MW_MODEL_DEFAULT. */
export const MW_MODELS = ['milky-way-v1', 'milky-way-v2'];
export const MW_MODEL_DEFAULT = 'milky-way-v2';
let MODEL = MW_MODEL_DEFAULT;
/**
 * Whether a point (ly) is where v2's stars are v1's, star for star: its cube's middle (a cube's stars are drawn from the map round its
 * middle, bilinear over the texels a texel away) well inside MW2.keepLy of Sol, where v2's texels are v1's.
 */
export function sameInBoth(p) {
  const C = MW.cubeLy, mx = (Math.floor(p[0] / C) + 0.5) * C, my = (Math.floor(p[1] / C) + 0.5) * C;
  return Math.hypot(mx, my) < MW2.keepLy - 2 * (MW.mapSize / MW.mapPx) - C;
}
/** The version in use (the career's: world.js careerGalaxy sets it as the career loads). */
export const galaxyModel = () => MODEL;
/** Use a version of the map (an unknown one is refused: the version in use is kept). Returns the version in use. */
export function setGalaxyModel(id) {
  if (MW_MODELS.includes(id)) MODEL = id;
  return MODEL;
}
/**
 * v2's shape: the arms' one pitch (deg), how far from Sol (ly) its map is v1's exactly and over how much more it blends to
 * its own, the bulge's radius on the map (ly: the thickening in height, heightFalloff, is MW.bulgeR in both), the disk's
 * scale length (ly) and the bar's half-width (ly: its half-length MW.barHalfLen).
 */
export const MW2 = { pitch: 11, keepLy: 8000, blendLy: 8000, bulgeR: 3800, diskH: 13000, barHalfWid: 2700 };

/**
 * The arms, Reid et al. 2019 table 2: where each kinks (azimuth βk from the Sun's direction, the way the disk turns, and
 * radius Rk, kpc), its pitch inside and outside the kink (ψ, deg) and its width (kpc); the azimuths it's drawn over;
 * how strong it is.
 */
export const ARMS = [
  { name: 'Scutum-Centaurus', k: 1, betaK: 23, Rk: 4.91, psiIn: 14.1, psiOut: 12.1, w: 0.23, from: -40, to: 280 },
  { name: 'Perseus', k: 1, betaK: 40, Rk: 8.87, psiIn: 10.3, psiOut: 8.7, w: 0.35, from: -60, to: 290 },
  { name: 'Sagittarius-Carina', k: 0.62, betaK: 24, Rk: 6.04, psiIn: 17.1, psiOut: 1.0, w: 0.27, from: -30, to: 240 },
  { name: 'Norma-Outer', k: 0.62, betaK: 18, Rk: 4.46, psiIn: -1.0, psiOut: 19.5, w: 0.14, from: -20, to: 300 },
  { name: 'Local Arm (Orion Spur)', k: 0.5, betaK: 9, Rk: 8.26, psiIn: 11.4, psiOut: 11.4, w: 0.31, from: -40, to: 70 },
];
/** An arm's radius (ly) at a galactocentric azimuth β (deg: 0 toward Sol, increasing the way the disk turns). */
export function armRadius(arm, beta) {
  const psi = (beta < arm.betaK ? arm.psiIn : arm.psiOut) * D2R;
  return arm.Rk * KPC * Math.exp(-(beta - arm.betaK) * D2R * Math.tan(psi));
}
/** A point (x, y: ly from Sol, in the plane) as galactocentric radius (ly) and azimuth β (deg). */
export function polar(x, y) {
  const dx = x - MW.core[0], dy = y - MW.core[1];
  // (at β, the point is the core + R (-cos β, sin β): β = 0 toward Sol, β = 90 toward +y, the way the disk turns)
  return { R: Math.hypot(dx, dy), beta: Math.atan2(dy, -dx) / D2R };
}
/** A point in the plane from galactocentric radius (ly) and azimuth β (deg). */
export const fromPolar = (R, beta) => [MW.core[0] - R * Math.cos(beta * D2R), MW.core[1] + R * Math.sin(beta * D2R)];
/**
 * v2's four arms: each one log spiral at MW2.pitch, R(β) = R0 exp(-β tan ψ), R0 where it crosses Sol's azimuth (β = 0): Reid's
 * own arm there (armRadius(arm, 0)), so near Sol the arms are where the masers put them; `rin` (kpc) where it starts, near the
 * bar's ends, fading in over the next 1.5 kpc; `k` its strength, `w` its width (kpc) as Reid's. The Local Arm is v1's.
 */
export const ARMS2 = [
  { name: 'Scutum-Centaurus', k: 1, R0: armRadius(ARMS[0], 0), w: 0.3, rin: 3.9 },
  { name: 'Perseus', k: 1, R0: armRadius(ARMS[1], 0), w: 0.36, rin: 3.9 },
  { name: 'Sagittarius-Carina', k: 0.62, R0: armRadius(ARMS[2], 0), w: 0.27, rin: 3.6 },
  { name: 'Norma-Outer', k: 0.62, R0: armRadius(ARMS[3], 0), w: 0.24, rin: 3.4 },
];
const TAN2 = Math.tan(MW2.pitch * D2R);
/** A v2 arm's radius (ly) at a galactocentric azimuth β (deg, unwrapped: β - 360 is a turn farther out). */
export const armRadius2 = (arm, beta) => arm.R0 * Math.exp(-beta * D2R * TAN2);
/** The azimuths (deg, unwrapped) a v2 arm is drawn over: from its start near the bar out to the rim. */
export const armSpan2 = (arm) => ({ to: Math.log(arm.R0 / (arm.rin * KPC)) / (D2R * TAN2), from: Math.log(arm.R0 / MW.radius) / (D2R * TAN2) });

/**
 * The arms' names along them, for the map's labels: [{ name, R (ly), beta (deg) }] every 25 degrees of each arm in the version
 * in use (inside 0.25 and 0.95 of the way out).
 */
export function armMarks() {
  const out = [], put = (name, R, b) => { if (R >= 0.25 * MW.R0 && R <= 0.95 * MW.radius) out.push({ name, R, beta: b }); };
  if (MODEL === 'milky-way-v1') { for (const A of ARMS) for (let b = A.from + 15; b <= A.to - 10; b += 25) put(A.name, armRadius(A, b), b); return out; }
  for (const A of ARMS2) { const sp = armSpan2(A); for (let b = sp.from + 15; b <= sp.to - 30; b += 25) put(A.name, armRadius2(A, b), b); }
  const L = ARMS[4];
  for (let b = L.from + 15; b <= L.to - 10; b += 25) put(L.name, armRadius(L, b), b);
  return out;
}

/**
 * The bar's angle φ (deg) to the line from the core to Sol, its near end on the positive-longitude side: the one that puts
 * the near end (half its length out) at galactic longitude MW.barTipLon as seen from Sol.
 */
export const BAR_PHI = (() => {
  const want = Math.tan(MW.barTipLon * D2R), a = MW.barHalfLen;
  let lo = 0, hi = 89.9;
  for (let k = 0; k < 60; k++) { const m = (lo + hi) / 2, t = (a * Math.sin(m * D2R)) / (MW.R0 - a * Math.cos(m * D2R)); if (t < want) lo = m; else hi = m; }
  return (lo + hi) / 2;
})();

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (t) => t * t * (3 - 2 * t);

// ── the project's integer hash and value noise (never Math.sin) ──
function ihash(a, b, c, s) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041) ^ Math.imul(s | 0, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2654435761);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
function noise3(x, y, z, s) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z), fx = smooth(x - ix), fy = smooth(y - iy), fz = smooth(z - iz);
  const v = (a, b, c) => ihash(ix + a, iy + b, iz + c, s);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(v(0, 0, 0), v(1, 0, 0), fx), l(v(0, 1, 0), v(1, 1, 0), fx), fy), l(l(v(0, 0, 1), v(1, 0, 1), fx), l(v(0, 1, 1), v(1, 1, 1), fx), fy), fz);
}
const noise2 = (x, y, s) => noise3(x, y, 0.5, s);

/**
 * The arms at a point in the plane: { arm (0..1, the strongest), dust (0..1, on the arms' inner edges), name (the arm it's
 * in, or null) }.
 */
export function armsAt(x, y, model = MODEL) {
  if (model !== 'milky-way-v1') return armsAt2(x, y);
  const { R, beta } = polar(x, y);
  let arm = 0, dust = 0, name = null;
  if (R < 0.6 * KPC || R > MW.radius) return { arm, dust, name };
  for (const A of ARMS) {
    for (const b of [beta - 360, beta, beta + 360]) {
      if (b < A.from - 30 || b > A.to + 30) continue;
      const Ra = armRadius(A, b);
      if (Ra < 2.6 * KPC || Ra > MW.radius * 1.05) continue;
      // (wider out where they're wider, faded past their mapped ends)
      const sig = A.w * KPC * (0.75 + 0.35 * (Ra / MW.R0)), d = (R - Ra) / sig, ends = clamp01(1 - Math.max(A.from - b, b - A.to, 0) / 30);
      const v = A.k * Math.exp(-0.5 * d * d) * ends;
      if (v > arm) { arm = v; name = v > 0.35 ? A.name : name; }
      const dl = (R - (Ra - sig * 0.9)) / (sig * 0.45); // (the dust a little inside the arm)
      dust = Math.max(dust, A.k * Math.exp(-0.5 * dl * dl) * ends);
    }
  }
  return { arm: clamp01(arm), dust: clamp01(dust), name };
}
/** v2's arms at a point in the plane (armsAt's): the four wound arms, each turn of each, and v1's Local Arm. */
function armsAt2(x, y) {
  const { R, beta } = polar(x, y);
  let arm = 0, dust = 0, name = null;
  if (R < 0.6 * KPC || R > MW.radius) return { arm, dust, name };
  const add = (k, Ra, sig, ends, nm) => {
    const d = (R - Ra) / sig, v = k * Math.exp(-0.5 * d * d) * ends;
    if (v > arm) { arm = v; name = v > 0.35 ? nm : name; }
    const dl = (R - (Ra - sig * 0.9)) / (sig * 0.45); // (the dust a little inside the arm, on its inner edge)
    dust = Math.max(dust, k * Math.exp(-0.5 * dl * dl) * ends);
  };
  for (const A of ARMS2) {
    const r0 = A.rin * KPC;
    for (let t = -2; t <= 2; t++) {
      const Ra = armRadius2(A, beta + 360 * t);
      if (Ra < 0.75 * r0 || Ra > MW.radius * 1.1) continue;
      const sig = A.w * KPC * (0.75 + 0.35 * (Ra / MW.R0));
      add(A.k, Ra, sig, smooth(clamp01((Ra - 0.85 * r0) / (1.5 * KPC))), A.name);
    }
  }
  const L = ARMS[4]; // (the Local Arm, the Orion Spur, as v1 has it: a short spur between Sagittarius and Perseus)
  for (const b of [beta - 360, beta, beta + 360]) {
    if (b < L.from - 30 || b > L.to + 30) continue;
    const Ra = armRadius(L, b), sig = L.w * KPC * (0.75 + 0.35 * (Ra / MW.R0));
    add(L.k, Ra, sig, clamp01(1 - Math.max(L.from - b, b - L.to, 0) / 30), L.name);
  }
  return { arm: clamp01(arm), dust: clamp01(dust), name };
}

/** One texel of v1's map (its old stars, arms, dust: 0..255 each) at a point in the plane (ly). */
function texelV1(x, y, ax) {
  const dx = x - MW.core[0], dy = y - MW.core[1], r = Math.hypot(dx, dy);
  if (r >= MW.radius) return [0, 0, 0];
  const edge = clamp01((MW.radius - r) / (MW.radius * 0.22));
  const bulge = Math.exp(-(r * r) / (MW.bulgeR * MW.bulgeR));
  const along = dx * ax[0] + dy * ax[1], across = -dx * ax[1] + dy * ax[0];
  const bar = 0.75 * Math.exp(-((across / MW.barHalfWid) ** 2 + (along / MW.barHalfLen) ** 2));
  const clump = 0.65 + 0.7 * noise2(x * 0.00016 + 13.7, y * 0.00016 - 9.2, 7);
  const disk = 0.42 * Math.exp(-r / 21000);
  const A = armsAt(x, y, 'milky-way-v1');
  return [Math.round(clamp01((bulge + bar + disk) * edge) * 255), Math.round(clamp01(A.arm * clump * 0.9 * edge * (1 - bulge * 0.6)) * 255), Math.round(clamp01(A.dust * Math.exp(-r / 22000) * 1.6 * clump * edge) * 255)];
}
/**
 * One texel of v2's own map (before the blend into v1's round Sol): a disk falling off over MW2.diskH (as bright as v1's at Sol), a
 * bulge MW2.bulgeR round, a bar with flat ends (its brightness along it a fourth-power fall), the wound arms (dimmer outward).
 */
function texelV2(x, y, ax) {
  const dx = x - MW.core[0], dy = y - MW.core[1], r = Math.hypot(dx, dy);
  if (r >= MW.radius) return [0, 0, 0];
  const edge = clamp01((MW.radius - r) / (MW.radius * 0.22));
  const bulge = 0.5 * Math.exp(-(r * r) / (MW2.bulgeR * MW2.bulgeR));
  const along = dx * ax[0] + dy * ax[1], across = -dx * ax[1] + dy * ax[0];
  const bar = 0.5 * Math.exp(-((across / MW2.barHalfWid) ** 2) - (along / MW.barHalfLen) ** 4);
  const clump = 0.65 + 0.7 * noise2(x * 0.00016 + 13.7, y * 0.00016 - 9.2, 7);
  const disk = 0.42 * Math.exp(-MW.R0 / 21000) * Math.exp((MW.R0 - r) / MW2.diskH); // (v1's at Sol's radius)
  // (the arms' light falling outward with the disk's, as a real spiral's does: as v1's at Sol, half of it near the rim, at most 1.5 times it inside)
  const A = armsAt2(x, y), inner = clamp01(bulge * 2), fall = Math.min(1.5, Math.exp(-(r - MW.R0) / 26000));
  return [Math.round(clamp01((bulge + bar + disk) * edge) * 255), Math.round(clamp01(A.arm * fall * clump * 0.9 * edge * (1 - inner * 0.6)) * 255), Math.round(clamp01(A.dust * Math.exp(-r / 22000) * 1.6 * clump * edge) * 255)];
}

const MAPS = new Map();
/**
 * The top-down density map of the version in use (or `model`), baked once each: { model, size, data (RGBA), sample(x, y) → { r, g, b }
 * (0..1, bilinear) }. v2's: within MW2.keepLy of Sol v1's texels exactly, blending to its own over the next MW2.blendLy.
 */
export function galaxyMap(model = MODEL) {
  const hit = MAPS.get(model);
  if (hit) return hit;
  return mapOf(model, bakeGalaxyMap(model));
}
/**
 * A map baked elsewhere (src/space/galaxy-map-worker.js: off the main thread while the game's modules load, src/load.js) taken as the map of `model`:
 * the same bytes galaxyMap would bake (bakeGalaxyMap, the one function). Ignored if the map is made already or the bytes are not a map's. Returns whether it was taken.
 */
export function adoptGalaxyMap(model, data) {
  if (MAPS.has(model) || !MW_MODELS.includes(model) || !(data instanceof Uint8Array) || data.length !== MW.mapPx * MW.mapPx * 4) return false;
  mapOf(model, data);
  return true;
}
/** The density map's texels for `model` (RGBA, MW.mapPx square): what galaxyMap keeps. Pure: the worker and the main thread bake the same bytes. */
export function bakeGalaxyMap(model = MODEL) {
  const N = MW.mapPx, data = new Uint8Array(N * N * 4), v2 = model !== 'milky-way-v1';
  // the bar's axis: from the core toward its near end, at azimuth BAR_PHI (its tip at longitude +28° from Sol)
  const nearEnd = fromPolar(1, BAR_PHI), ax = [nearEnd[0] - MW.core[0], nearEnd[1] - MW.core[1]];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = MW.core[0] + ((i + 0.5) / N - 0.5) * MW.mapSize, y = MW.core[1] + ((j + 0.5) / N - 0.5) * MW.mapSize, o = (j * N + i) * 4;
    data[o + 3] = 255;
    const w = v2 ? smooth(clamp01((Math.hypot(x, y) - MW2.keepLy) / MW2.blendLy)) : 0; // (how much of v2's own: none near Sol)
    const a = w < 1 ? texelV1(x, y, ax) : null, b = w > 0 ? texelV2(x, y, ax) : null;
    for (let c = 0; c < 3; c++) data[o + c] = !b ? a[c] : !a ? b[c] : Math.round(a[c] + (b[c] - a[c]) * w);
  }
  return data;
}
function mapOf(model, data) {
  const N = MW.mapPx;
  const sample = (x, y) => {
    const u = (x - MW.core[0]) / MW.mapSize + 0.5, v = (y - MW.core[1]) / MW.mapSize + 0.5;
    if (!(u >= 0 && u < 1 && v >= 0 && v < 1)) return { r: 0, g: 0, b: 0 };
    const fx = u * N - 0.5, fy = v * N - 0.5, x0 = Math.max(0, Math.min(N - 1, Math.floor(fx))), y0 = Math.max(0, Math.min(N - 1, Math.floor(fy)));
    const x1 = Math.min(N - 1, x0 + 1), y1 = Math.min(N - 1, y0 + 1), tx = clamp01(fx - x0), ty = clamp01(fy - y0);
    const at = (c) => { const a = data[(y0 * N + x0) * 4 + c], b = data[(y0 * N + x1) * 4 + c], d = data[(y1 * N + x0) * 4 + c], e = data[(y1 * N + x1) * 4 + c]; return (a + (b - a) * tx + (d - a + (e - d - (b - a)) * tx) * ty) / 255; };
    return { r: at(0), g: at(1), b: at(2) };
  };
  const M = { model, size: N, data, sample };
  MAPS.set(model, M);
  return M;
}

/** How the disk thins with height at a point (0..1): a thin disk thickening into the bulge, and a thick disk. */
export function heightFalloff(x, y, z) {
  const dx = x - MW.core[0], dy = y - MW.core[1], r2 = dx * dx + dy * dy, bf = Math.exp(-r2 / (MW.bulgeR * MW.bulgeR));
  const half = MW.thinHalfH + (MW.bulgeHalfH - MW.thinHalfH) * bf;
  return Math.exp(-Math.abs(z) / half) + MW.thickK * Math.exp(-Math.abs(z) / MW.thickH);
}
/** The sparse halo's density at a point (a faint, flattened sphere out past the disk). */
export function haloAt(x, y, z) {
  const dx = x - MW.core[0], dy = y - MW.core[1], re = Math.hypot(dx, dy, z / 0.64);
  if (re > 150000) return 0;
  return 0.004 * ((MW.R0 + 4000) / (re + 4000)) ** 2.8 * (1 - smooth(clamp01((re - 120000) / 30000)));
}

/**
 * The stellar density at a point (ly), on the scale where the disk round Sol is about 1 (without the noise, `smoothed`):
 * { density, arm (0..1), dust (0..1) }.
 */
export function densityAt(p, smoothed = false) {
  const m = galaxyMap().sample(p[0], p[1]), h = heightFalloff(p[0], p[1], p[2]);
  const noise = smoothed ? 1 : 0.65 + 0.7 * noise3(p[0] * 0.0045, p[1] * 0.0045, p[2] * 0.0045, 11);
  return { density: ((m.r + m.g * 0.55) * h * noise + haloAt(p[0], p[1], p[2])) / SOL_DENSITY(), arm: clamp01(m.g * h), dust: clamp01(m.b * h) };
}
const solD = new Map();
function SOL_DENSITY() {
  if (!solD.has(MODEL)) { const m = galaxyMap().sample(0, 0); solD.set(MODEL, (m.r + m.g * 0.55) * (1 + MW.thickK) + haloAt(0, 0, 0)); }
  return solD.get(MODEL);
}

/** A Poisson draw (Knuth's, for small means; normal approximation above 40). */
function poisson(st, lambda) {
  if (lambda > 40) { const u = Math.max(1e-9, rand(st)), v = rand(st); return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v))); }
  const L = Math.exp(-lambda);
  let k = 0, p = 1;
  do { k++; p *= rand(st); } while (p > L && k < 200);
  return k - 1;
}

/**
 * A star's class, drawn from the classes' frequencies (space.starClasses), hot blue-white ones (O, B, A) more common in
 * the arms, as young stars are.
 */
function classAt(st, classes, arm) {
  let total = 0;
  const w = {};
  for (const k in classes) { w[k] = classes[k].freq * (k === 'O' || k === 'B' ? 1 + 6 * arm : k === 'A' ? 1 + 2 * arm : 1); total += w[k]; }
  let r = rand(st) * total;
  for (const k in w) { r -= w[k]; if (r <= 0) return k; }
  return 'M';
}

const cubeCache = new Map();
/**
 * The stars in one 20 ly cube (cx, cy, cz its integer coordinates): the catalog's real stars in it first, then the
 * generated ones, each { id (`real:<key>` or `mw1:cx.cy.cz.n`), pos (ly), cls, real? (its catalog entry), name? }.
 * Seeded by the galaxy's seed and the cube, so every visit finds the same stars in the same order.
 */
export function starsInCube(seed, cx, cy, cz, space) {
  const key = `${MODEL}|${seed}|${cx}|${cy}|${cz}`; // (the map's version too: its seed is the galaxy's name, the same in both)
  const hit = cubeCache.get(key);
  if (hit) return hit;
  const C = MW.cubeLy, mid = [(cx + 0.5) * C, (cy + 0.5) * C, (cz + 0.5) * C];
  const out = [];
  for (const s of catalogIn(cx, cy, cz)) out.push({ id: `real:${s.key}`, pos: s.pos, cls: s.cls, real: s, name: s.name });
  const D = densityAt(mid), lambda = Math.min(MW.maxPerCube, MW.starsAtSol * D.density);
  const st = seedRng(hashString(`${MW.id}|${seed}|${cx}|${cy}|${cz}`));
  const n = poisson(st, lambda);
  for (let i = 0; i < n; i++) {
    const pos = [(cx + rand(st)) * C, (cy + rand(st)) * C, (cz + rand(st)) * C];
    const cls = classAt(st, space.starClasses, D.arm);
    if (Math.hypot(pos[0], pos[1], pos[2]) < MW.catalogLy) continue; // (the catalog's bubble round Sol: real stars only)
    if (Math.hypot(pos[0] - MW.core[0], pos[1] - MW.core[1], pos[2] - MW.core[2]) < 3) continue; // (nothing on Sagittarius A*)
    out.push({ id: `mw1:${cx}.${cy}.${cz}.${i}`, pos, cls });
  }
  if (cubeCache.size > 20000) cubeCache.clear();
  cubeCache.set(key, out);
  return out;
}

// ───────── the catalog: real stars where they are ─────────
// Each from its J2000 right ascension and declination (hours, degrees) and distance (ly), turned into the galactic frame
// by the IAU's rotation: the game's own (x toward the center, y toward l = 90°, z toward the north galactic pole).
export const EQ2GAL = [
  [-0.0548755604, -0.873437090, -0.4838350155],
  [0.4941094279, -0.4448296300, 0.7469822445],
  [-0.8676661490, -0.1980763734, 0.4559837762],
];
/** A position (ly, the game's frame) from J2000 right ascension (h), declination (deg) and distance (ly). */
export function fromRaDec(raH, decDeg, ly) {
  const a = raH * 15 * D2R, d = decDeg * D2R, e = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
  return EQ2GAL.map((r) => (r[0] * e[0] + r[1] * e[1] + r[2] * e[2]) * ly);
}
/** Galactic longitude and latitude (deg) of a direction in the game's frame. */
export function galLonLat(p) {
  const l = Math.atan2(p[1], p[0]) / D2R, b = Math.atan2(p[2], Math.hypot(p[0], p[1])) / D2R;
  return { l: (l + 360) % 360, b };
}
const hms = (h, m, s) => h + m / 60 + s / 3600;
const dms = (d, m, s) => Math.sign(d || 1) * (Math.abs(d) + m / 60 + s / 3600);
/**
 * The real stars: { key, name, ra (h), dec (deg), ly, cls (the game's class), spec (its spectral type), v (its visual
 * magnitude as seen from Earth, a pair's or a triple's together), settled? (a real system the story has people in: its
 * faction, outpost and pop, as ports.js inhabited gives them, or null for one it has none in; left out, the rules decide),
 * companions?, star? (a giant's published size, the generated class's ranges otherwise: { radiusSun, tempK (its surface), massSun,
 * label, src (where the numbers are from) }, its luminosity worked out from the two (system.js realStar)) }; Sol has its absolute magnitude (absMag)
 * instead. The nearest first (all the systems within about 13 ly the catalog knows), then the best known farther out.
 */
export const CATALOG_SRC = [
  { key: 'sol', name: 'Sol', pos: [0, 0, 0], cls: 'G', spec: 'G2V', absMag: 4.83 },
  { key: 'proxima', name: 'Proxima Centauri', ra: hms(14, 29, 43), dec: dms(-62, 40, 46), ly: 4.246, cls: 'M', spec: 'M5.5Ve', v: 11.13, settled: { faction: 'meridian', outpost: false, pop: 0.35 } },
  { key: 'alpha-centauri', name: 'Alpha Centauri', ra: hms(14, 39, 36), dec: dms(-60, 50, 2), ly: 4.37, cls: 'G', spec: 'G2V + K1V', v: -0.27, settled: { faction: 'meridian', outpost: false, pop: 0.7 } },
  { key: 'barnard', name: "Barnard's Star", ra: hms(17, 57, 48.5), dec: dms(4, 41, 36), ly: 5.96, cls: 'M', spec: 'M4V', v: 9.51, settled: null },
  { key: 'wolf-359', name: 'Wolf 359', ra: hms(10, 56, 29), dec: dms(7, 0, 53), ly: 7.86, cls: 'M', spec: 'M6V', v: 13.51, settled: null },
  { key: 'lalande-21185', name: 'Lalande 21185', ra: hms(11, 3, 20), dec: dms(35, 58, 12), ly: 8.31, cls: 'M', spec: 'M2V', v: 7.52, settled: null },
  { key: 'sirius', name: 'Sirius', ra: hms(6, 45, 8.9), dec: dms(-16, 42, 58), ly: 8.6, cls: 'A', spec: 'A1V + DA2', v: -1.46, settled: null },
  { key: 'luyten-726-8', name: 'Luyten 726-8', ra: hms(1, 39, 1), dec: dms(-17, 57, 1), ly: 8.73, cls: 'M', spec: 'M5.5V + M6V', v: 12.0, settled: null },
  { key: 'ross-154', name: 'Ross 154', ra: hms(18, 49, 49), dec: dms(-23, 50, 10), ly: 9.7, cls: 'M', spec: 'M3.5V', v: 10.44, settled: null },
  { key: 'ross-248', name: 'Ross 248', ra: hms(23, 41, 55), dec: dms(44, 10, 30), ly: 10.29, cls: 'M', spec: 'M5.5V', v: 12.29 },
  { key: 'epsilon-eridani', name: 'Epsilon Eridani', ra: hms(3, 32, 55.8), dec: dms(-9, 27, 30), ly: 10.48, cls: 'K', spec: 'K2V', v: 3.73, settled: null },
  { key: 'lacaille-9352', name: 'Lacaille 9352', ra: hms(23, 5, 52), dec: dms(-35, 51, 11), ly: 10.72, cls: 'M', spec: 'M0.5V', v: 7.34, settled: null },
  { key: 'ross-128', name: 'Ross 128', ra: hms(11, 47, 44), dec: dms(0, 48, 16), ly: 11.01, cls: 'M', spec: 'M4V', v: 11.13, settled: null },
  { key: 'ez-aquarii', name: 'EZ Aquarii', ra: hms(22, 38, 33), dec: dms(-15, 18, 7), ly: 11.11, cls: 'M', spec: 'M5V', v: 12.3 },
  { key: '61-cygni', name: '61 Cygni', ra: hms(21, 6, 54), dec: dms(38, 44, 58), ly: 11.4, cls: 'K', spec: 'K5V + K7V', v: 4.8, settled: null },
  { key: 'procyon', name: 'Procyon', ra: hms(7, 39, 18), dec: dms(5, 13, 30), ly: 11.46, cls: 'F', spec: 'F5IV-V + DQZ', v: 0.34, settled: null },
  { key: 'struve-2398', name: 'Struve 2398', ra: hms(18, 42, 47), dec: dms(59, 37, 49), ly: 11.49, cls: 'M', spec: 'M3V + M3.5V', v: 8.47 },
  { key: 'groombridge-34', name: 'Groombridge 34', ra: hms(0, 18, 23), dec: dms(44, 1, 23), ly: 11.62, cls: 'M', spec: 'M1.5V', v: 8.02 },
  { key: 'dx-cancri', name: 'DX Cancri', ra: hms(8, 29, 49), dec: dms(26, 46, 37), ly: 11.68, cls: 'M', spec: 'M6.5V', v: 14.81 },
  { key: 'epsilon-indi', name: 'Epsilon Indi', ra: hms(22, 3, 22), dec: dms(-56, 47, 10), ly: 11.87, cls: 'K', spec: 'K5V', v: 4.69, settled: null },
  { key: 'tau-ceti', name: 'Tau Ceti', ra: hms(1, 44, 4), dec: dms(-15, 56, 15), ly: 11.91, cls: 'G', spec: 'G8V', v: 3.5, settled: null },
  { key: 'gj-1061', name: 'GJ 1061', ra: hms(3, 36, 0), dec: dms(-44, 30, 46), ly: 11.98, cls: 'M', spec: 'M5.5V', v: 13.03 },
  { key: 'yz-ceti', name: 'YZ Ceti', ra: hms(1, 12, 31), dec: dms(-16, 59, 56), ly: 12.11, cls: 'M', spec: 'M4.5V', v: 12.07 },
  { key: 'luyten', name: "Luyten's Star", ra: hms(7, 27, 24), dec: dms(5, 13, 33), ly: 12.35, cls: 'M', spec: 'M3.5V', v: 9.87, settled: null },
  { key: 'teegarden', name: "Teegarden's Star", ra: hms(2, 53, 1), dec: dms(16, 52, 53), ly: 12.5, cls: 'M', spec: 'M7V', v: 15.13, settled: null },
  { key: 'kapteyn', name: "Kapteyn's Star", ra: hms(5, 11, 40.6), dec: dms(-45, 1, 6), ly: 12.83, cls: 'M', spec: 'M1VI', v: 8.85 },
  { key: 'lacaille-8760', name: 'Lacaille 8760', ra: hms(21, 17, 15), dec: dms(-38, 52, 3), ly: 12.95, cls: 'M', spec: 'M0V', v: 6.67 },
  { key: 'kruger-60', name: 'Kruger 60', ra: hms(22, 27, 59), dec: dms(57, 41, 45), ly: 13.07, cls: 'M', spec: 'M3V + M4V', v: 9.59 },
  { key: 'wolf-1061', name: 'Wolf 1061', ra: hms(16, 30, 18), dec: dms(-12, 39, 45), ly: 14.0, cls: 'M', spec: 'M3V', v: 10.07 },
  { key: 'van-maanen', name: "Van Maanen's Star", ra: hms(0, 49, 10), dec: dms(5, 23, 19), ly: 14.1, cls: 'D', spec: 'DZ8', v: 12.38 },
  { key: 'altair', name: 'Altair', ra: hms(19, 50, 47), dec: dms(8, 52, 6), ly: 16.73, cls: 'A', spec: 'A7V', v: 0.76 },
  { key: 'vega', name: 'Vega', ra: hms(18, 36, 56), dec: dms(38, 47, 1), ly: 25.04, cls: 'A', spec: 'A0V', v: 0.03 },
  { key: 'fomalhaut', name: 'Fomalhaut', ra: hms(22, 57, 39), dec: dms(-29, 37, 20), ly: 25.13, cls: 'A', spec: 'A3V', v: 1.16 },
  { key: 'pollux', name: 'Pollux', ra: hms(7, 45, 19), dec: dms(28, 1, 34), ly: 33.8, cls: 'K', spec: 'K0III', v: 1.14, star: { radiusSun: 9.06, tempK: 4586, massSun: 1.91, label: 'orange giant', src: 'Baines 2008 (interferometric radius), Heiter 2015 (Teff)' } },
  { key: 'arcturus', name: 'Arcturus', ra: hms(14, 15, 40), dec: dms(19, 10, 57), ly: 36.7, cls: 'K', spec: 'K1.5III', v: -0.05, star: { radiusSun: 25.4, tempK: 4286, massSun: 1.08, label: 'orange giant', src: 'Ramírez & Allende Prieto 2011' } },
  { key: 'zeta-2-reticuli', name: 'Zeta² Reticuli', ra: hms(3, 18, 13), dec: dms(-62, 30, 23), ly: 39.3, cls: 'G', spec: 'G1V', v: 5.24 },
  { key: 'capella', name: 'Capella', ra: hms(5, 16, 41), dec: dms(45, 59, 53), ly: 42.9, cls: 'G', spec: 'G3III + G0III', v: 0.08, star: { radiusSun: 11.98, tempK: 4970, massSun: 2.57, label: 'yellow giant', src: 'Torres 2015 (Capella Aa)' } },
  { key: 'castor', name: 'Castor', ra: hms(7, 34, 36), dec: dms(31, 53, 18), ly: 51, cls: 'A', spec: 'A1V', v: 1.58 },
  { key: 'aldebaran', name: 'Aldebaran', ra: hms(4, 35, 55), dec: dms(16, 30, 33), ly: 65.3, cls: 'K', spec: 'K5III', v: 0.86, star: { radiusSun: 45.1, tempK: 3900, massSun: 1.16, label: 'orange giant', src: 'Richichi & Roccatagliata 2005, Stock 2018' } },
  { key: 'regulus', name: 'Regulus', ra: hms(10, 8, 22), dec: dms(11, 58, 2), ly: 79.3, cls: 'B', spec: 'B8IVn', v: 1.35 },
  { key: 'spica', name: 'Spica', ra: hms(13, 25, 12), dec: dms(-11, 9, 41), ly: 250, cls: 'B', spec: 'B1V', v: 0.97 },
  { key: 'canopus', name: 'Canopus', ra: hms(6, 23, 57), dec: dms(-52, 41, 45), ly: 310, cls: 'F', spec: 'A9II', v: -0.74, star: { radiusSun: 71, tempK: 7400, massSun: 8, label: 'bright giant', src: 'Cruzalèbes 2013 (radius), Smiljanic 2006 (Teff)' } },
  { key: 'polaris', name: 'Polaris', ra: hms(2, 31, 49), dec: dms(89, 15, 51), ly: 433, cls: 'F', spec: 'F7Ib', v: 1.98, star: { radiusSun: 37.5, tempK: 6015, massSun: 5.4, label: 'yellow supergiant', src: 'Evans 2018' } },
  { key: 'betelgeuse', name: 'Betelgeuse', ra: hms(5, 55, 10), dec: dms(7, 24, 25), ly: 548, cls: 'M', spec: 'M1-2Ia', v: 0.42, star: { radiusSun: 764, tempK: 3600, massSun: 18, label: 'red supergiant', src: 'Joyce 2020 (radius, mass), Levesque & Massey 2020 (Teff)' } },
  { key: 'antares', name: 'Antares', ra: hms(16, 29, 24), dec: dms(-26, 25, 55), ly: 550, cls: 'M', spec: 'M1.5Iab', v: 0.96, star: { radiusSun: 680, tempK: 3660, massSun: 12, label: 'red supergiant', src: 'Ohnaka 2013' } },
  { key: 'rigel', name: 'Rigel', ra: hms(5, 14, 32), dec: dms(-8, 12, 6), ly: 860, cls: 'B', spec: 'B8Ia', v: 0.13, star: { radiusSun: 78.9, tempK: 12100, massSun: 21, label: 'blue supergiant', src: 'Moravveji 2012, Przybilla 2006' } },
  { key: 'deneb', name: 'Deneb', ra: hms(20, 41, 26), dec: dms(45, 16, 49), ly: 2615, cls: 'A', spec: 'A2Ia', v: 1.25, star: { radiusSun: 203, tempK: 8525, massSun: 19, label: 'white supergiant', src: 'Schiller & Przybilla 2008' } },
  { key: 'sagittarius-a', name: 'Sagittarius A*', pos: MW.core, cls: 'BH', spec: 'supermassive black hole, about 4 million solar masses' },
];
/** A star's absolute visual magnitude (as seen from 10 pc), from its magnitude seen from Earth and its distance (ly). */
export const absMagnitude = (v, ly) => v - 5 * Math.log10(ly / 32.6156);
/**
 * The catalog in the game's frame: [{ key, name, pos, cls, spec, v?, absMag (null for Sagittarius A*, which shines in
 * nothing the eye sees) }].
 */
export const CATALOG = CATALOG_SRC.map((s) => ({
  ...s,
  pos: s.pos || fromRaDec(s.ra, s.dec, s.ly),
  absMag: s.absMag ?? (s.v != null && s.ly > 0 ? absMagnitude(s.v, s.ly) : null),
}));
const byCube = new Map();
for (const s of CATALOG) {
  const k = s.pos.map((v) => Math.floor(v / MW.cubeLy)).join('|');
  if (!byCube.has(k)) byCube.set(k, []);
  byCube.get(k).push(s);
}
/** The catalog's stars in a cube. */
export const catalogIn = (cx, cy, cz) => byCube.get(`${cx}|${cy}|${cz}`) || [];
/** A catalog star by its key ('sol', 'sirius' ...), or null. */
export const catalogStar = (key) => CATALOG.find((s) => s.key === key) || null;
/** The id a catalog star has in the galaxy ('real:sol'), or null. */
export const catalogId = (key) => (catalogStar(key) ? `real:${key}` : null);
