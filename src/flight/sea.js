// The sea: one function for the height of the water anywhere on a world with seas, at any moment of the mission's
// clock, read by everything that needs it (the picture's waves, sea-field.js and sea-draw.js; the flight's contact,
// craft.js). It's waves as they really are, as far as a few dozen of them can be:
// - each a train of linear (Airy) waves, its speed from the dispersion relation ω² = g k tanh(k h) with the world's own
//   pull (Damian 1020's 8.74 m/s², so its seas run taller and slower than Earth's for the same wind) and the depth
//   of the water under it;
// - the sea a swell from distant weather (three long trains close in length, so they beat into sets) and a sea raised
//   by the wind where you are: a JONSWAP spectrum sized by the wind's speed and the fetch it has blown over (fully
//   developed out on the open ocean, short and low on a lake), every wave of it at once by a Fourier transform
//   (sea-fft.js: two grids of 128 × 128 wave numbers, the crests sharpened by the chop, the foam where they fold);
// - the winds by latitude: the trades, the westerlies, the calms between (each world's own strength: its look's
//   seaK), stronger under Damian's storm spirals;
// - on Damian's surveyed coast (coast.js), the swell slowing, shortening and steepening over the reef as the water
//   shoals (shoaling), its crests bending round toward the shallows (refraction, by the phase it loses crossing them),
//   breaking once it's taller than 0.78 of the depth, and coming over the reef lower than it went in;
// - Blackwater's own seas, built by its 28 m/s wind and its own swell, inside its reach.
// Plane waves can't lie on a sphere, so each patch of a world about 250 km across (a cell of a cube's face laid over
// it) has its own: its trains laid out on the plane touching the ground at its middle, its anchor. Where two meet,
// each one's sea fades into the next over a band (their weights' squares summing to one, so the sea's height holds
// steady across it); the coast is its cell's anchor, moved to it.
// Where this approximates (said where it's done):
// - the swell's trains add linearly (no chop: a long swell's crests are round); the wind's sea is sharpened by its chop;
// - the wind's sea feels the depth only as a cut (shoaling by the swell's peak, never taller than the water holds),
//   not as the reef's refraction (that's the swell's);
// - refraction is the phase lost along each train's own way over the bed, not rays: no caustics behind the reef;
// - off the coast, the depth only weakens or caps the waves (shallows on Earth's shores); their lengths stay deep
//   water's, Damian's broad drowned plateaus (20 m and deeper) taken as deep for the waves;
// - no tides (Damian, locked to Mavis 1102, has no moon to raise them; its sun's tide is left out).
// Everything is a function of the place and the mission time: no randomness, nothing remembered from frame to frame
// but caches. Heights in meters; body-fixed unit directions; mt in seconds. Pure: no DOM.
import { bodyTexture, TEX_W, TEX_H } from '../render/celestial.js';
import { lookOfAny } from '../render/looks.js';
import { hash, noise3 } from '../render/gfx.js';
import { hasCoast, coastFrame, coastBedXY, coastPlateau, damianDepthM, stormWeight, BLACKWATER, DAMIAN_COAST } from './coast.js';
import { makeOcean, makeOceanGen, sampleWaves, PHYS_K } from './sea-fft.js';
import { shoreNearM, SHORE } from './shore.js';
import { liquidOf } from './liquid.js';
import { isLakeWorld, lakeSample, lakeMaxM, lakeDepthM } from './lakes.js';

/** The wave field's shape, as a number: raised when the sea's waves change, so a tool or a note can tell. */
export const SEA_REV = 3; // (3: the wind waves' frequencies whole turns of a 1,000 s loop, for the card's transform: sea-fft.js SEA_LOOP)
const TAU = Math.PI * 2;

/**
 * Water as the light and the waves meet it: its refractive index (n) and the Fresnel reflectance straight down (F0);
 * how fast it takes red, green and blue out of light (Kd, per meter: pure water's absorption, Pope and Fry 1997, with
 * a clear ocean's scattering); breaking (a crest's downward pull past 0.4 g, Longuet-Higgins; by depth, a wave taller
 * than 0.78 of it, McCowan); foam (fresh whitecap reflectance about 0.55, fading in about 3 s: Callaghan et al.); the
 * Cox-Munk mean square slope of a clean sea (σ² = 0.003 + 5.12e-3 U); the light lost per meter underwater (c, about
 * 25 m of seeing); and where the light's window overhead ends seen from under the water (Snell's, 48.8°).
 */
export const WATER = {
  n: 1.33, F0: 0.0201, Kd: [0.35, 0.07, 0.03], foamA: 0.55, breakB: 0.4, breakDepth: 0.78, foamTau: 3,
  coxMunk: [0.003, 5.12e-3], beam: 0.12, snell: 0.8517,
};

// ───────── waves over depth ─────────
/** k (rad/m) of a wave of angular frequency omega (rad/s) in water depth m deep under pull g (m/s²): ω² = g k tanh(k h). */
export function dispersionK(omega, depth, g) {
  const k0 = (omega * omega) / g;
  if (!(depth > 0)) return Infinity;
  if (k0 * depth > 20) return k0; // (deep: tanh is 1 to 1e-17)
  // Fenton and McKee's start, then Newton's steps on g k tanh(k h) - ω²
  let k = k0 / Math.tanh((k0 * depth) ** 0.75) ** (2 / 3);
  for (let i = 0; i < 3; i++) {
    const t = Math.tanh(k * depth), f = g * k * t - omega * omega, df = g * t + g * k * depth * (1 - t * t);
    k -= f / df;
  }
  return k;
}
// k h from ω² h / g (y tanh y = x), from a table by √x: the renderer and the shoaling ask it for every texel
const KH_N = 2048, KH_U = Math.sqrt(14);
const KH = Float64Array.from({ length: KH_N + 2 }, (_, i) => { const x = ((i / KH_N) * KH_U) ** 2; if (x === 0) return 0; let y = x < 1 ? Math.sqrt(x) : x; for (let n = 0; n < 40; n++) { const t = Math.tanh(y); y -= (y * t - x) / (t + y * (1 - t * t)); } return y; });
/** kh for x = ω² h / g (y tanh y = x), to about 1e-6 (deep water past x = 14: kh = x). */
export function khOf(x) {
  if (!(x > 0)) return 0;
  if (x >= 14) return x;
  const f = (Math.sqrt(x) / KH_U) * KH_N, i = f | 0;
  return KH[i] + (KH[i + 1] - KH[i]) * (f - i);
}
/** How much taller a wave of angular frequency omega stands in water depth m deep than in deep water (√(cg0 / cg)). */
export function shoaling(omega, depth, g) {
  if (!(depth > 0)) return 0;
  const x = (omega * omega * depth) / g;
  if (x >= 14) return 1;
  const kh = khOf(x), s = Math.sinh(2 * kh), n = 0.5 * (1 + (2 * kh) / s), c = omega / (kh / depth);
  return Math.sqrt(g / (2 * omega) / (n * c));
}

// ───────── the winds and the sea they raise ─────────
/**
 * The winds by latitude (the southern hemisphere's: [|latitude|°, east, north m/s]; the north's mirrored): the calms
 * near the equator, the trades blowing from the southeast toward it, the calms of the horse latitudes, the westerlies,
 * the polar easterlies; then each world's own strength (its look's seaK: Damian's run a quarter stronger).
 */
export const BELTS = [[0, -3, 0], [8, -5, 1.5], [18, -6, 3.5], [26, -5, 4.5], [32, -1, 2], [38, 6, -0.5], [48, 10, -1.5], [58, 9, -1], [66, -2, 1], [75, -6, 2], [90, -3, 0]];
function beltAt(latDeg) {
  const a = Math.min(90, Math.abs(latDeg));
  let i = 1;
  while (i < BELTS.length - 1 && BELTS[i][0] < a) i++;
  const A = BELTS[i - 1], B = BELTS[i], t = (a - A[0]) / (B[0] - A[0]);
  const e = A[1] + (B[1] - A[1]) * t, n = A[2] + (B[2] - A[2]) * t;
  return [e, latDeg >= 0 ? -n : n];
}
export const seaKOf = (body) => (lookOfAny(body.b) || {}).seaK ?? 1;
/**
 * The wind's speed by latitude alone (m/s): its belt's, at the world's own strength. What the sea far off is shaded by
 * (its glint's width), where working out the whole of windAt for every pixel would cost too much; Damian's clouds
 * strengthen it there too (the caller's, sampled for the picture anyway). latRad: radians.
 */
export function beltWind(body, latRad, k = seaKOf(body)) {
  const a = Math.min(90, Math.abs((latRad * 180) / Math.PI));
  let i = 1;
  while (i < BELTS.length - 1 && BELTS[i][0] < a) i++;
  const A = BELTS[i - 1], B = BELTS[i], t = (a - A[0]) / (B[0] - A[0]);
  const e = A[1] + (B[1] - A[1]) * t, n = A[2] + (B[2] - A[2]) * t, U = Math.sqrt(e * e + n * n) * k;
  return U > 0.5 ? U : 0.5;
}
const latOf = (body, nB) => { const ax = body.basis[2]; return Math.asin(Math.max(-1, Math.min(1, nB[0] * ax[0] + nB[1] * ax[1] + nB[2] * ax[2]))); };
const lonOf = (body, nB) => { const [e1, e2] = body.basis; return Math.atan2(nB[0] * e2[0] + nB[1] * e2[1] + nB[2] * e2[2], nB[0] * e1[0] + nB[1] * e1[1] + nB[2] * e1[2]); };

/** A world's texture coordinates (texels, smooth) at a body-fixed direction: [fu, fv], as the sphere reads its map. */
export function texelOf(body, nB) {
  const lat = latOf(body, nB), lon = lonOf(body, nB);
  let fu = ((lon / TAU) * TEX_W) % TEX_W; if (fu < 0) fu += TEX_W;
  return [fu, Math.max(0, Math.min(TEX_H - 1.001, (lat / Math.PI + 0.5) * (TEX_H - 1)))];
}

const masks = new WeakMap();
/**
 * Where a world's map is open water (1) and where it isn't (0), a texel a byte: Earth's own sea mask (its seas and
 * lakes), a generated living world's blue, a water world everywhere but its ice. Kept with the texture.
 */
export function seaMaskOf(body) {
  const tex = bodyTexture(body.b, body.texSeed);
  let M = masks.get(tex);
  if (M) return M;
  M = new Uint8Array(TEX_W * TEX_H);
  const D = tex.data, water = body.type === 'water_world';
  for (let k = 0; k < M.length; k++) {
    const r = D[k * 3], g = D[k * 3 + 1], b = D[k * 3 + 2];
    M[k] = tex.sea ? tex.sea[k] : water ? (r + g + b > 600 ? 0 : 1) : b > r * 1.6 && b > g * 1.08 ? 1 : 0;
  }
  masks.set(tex, M);
  return M;
}
/** How much of the map is open water round a point (0..1, between texels' middles), for the light from afar. */
export function wetFrac(body, fu, fv, M = seaMaskOf(body)) {
  const i0 = fu | 0, j0 = fv | 0, i1 = (i0 + 1) % TEX_W, j1 = Math.min(TEX_H - 1, j0 + 1), a = fu - i0, b = fv - j0;
  return (M[j0 * TEX_W + i0] * (1 - a) + M[j0 * TEX_W + i1] * a) * (1 - b) + (M[j1 * TEX_W + i0] * (1 - a) + M[j1 * TEX_W + i1] * a) * b;
}

const fetchCache = new WeakMap();
/**
 * How far the wind has blown over open water to reach a point (km), by the map: from the point back upwind until the
 * shore (at most 3,000 km, the open ocean's). A water world's is the open ocean's everywhere. dir: the way the wind
 * blows (rad from east).
 */
export function fetchKm(body, nB, dir) {
  if (body.type === 'water_world') return 3000;
  const M = seaMaskOf(body), [fu, fv] = texelOf(body, nB), i = fu | 0, j = fv | 0;
  const oct = ((Math.round(dir / (TAU / 8)) % 8) + 8) % 8, key = (j * TEX_W + i) * 8 + oct;
  let C = fetchCache.get(M);
  if (!C) { C = new Float32Array(TEX_W * TEX_H * 8).fill(-1); fetchCache.set(M, C); }
  if (C[key] >= 0) return C[key];
  const lat = (j / (TEX_H - 1) - 0.5) * Math.PI, du = TAU * body.R * Math.max(0.05, Math.cos(lat)) / TEX_W, dv = (Math.PI * body.R) / (TEX_H - 1);
  const a = (oct * TAU) / 8, se = -Math.cos(a), sn = -Math.sin(a), step = 0.5;
  let u = i + 0.5, v = j + 0.5, km = 0;
  if (!M[j * TEX_W + i]) km = 0;
  else for (let n = 0; n < 4000 && km < 3000; n++) {
    u += (se * step * Math.min(du, dv)) / du; v += (sn * step * Math.min(du, dv)) / dv; km += step * Math.min(du, dv);
    const ii = ((Math.floor(u) % TEX_W) + TEX_W) % TEX_W, jj = Math.floor(v);
    if (jj < 0 || jj >= TEX_H || !M[jj * TEX_W + ii]) break;
  }
  C[key] = Math.min(3000, Math.max(1, km));
  return C[key];
}

/**
 * The wind at a point of a world with seas: { U (m/s, ten meters up), dir (the way it blows, rad from east) }: its
 * latitude's belt, its own strength, a slow wander across the world; on Damian stronger under its clouds (its storm
 * spirals, its storm tracks: up to twice), and Blackwater's own near the coast.
 */
export function windAt(body, nB) {
  const lat = latOf(body, nB), [e0, n0] = beltAt((lat * 180) / Math.PI), k = seaKOf(body);
  const wander = 1 + 0.3 * (noise3(nB[0] * 3 + 5, nB[1] * 3, nB[2] * 3, (body.seed || 1) + 301) - 0.5);
  let e = e0 * k * wander, n = n0 * k * wander;
  if (hasCoast(body)) {
    const tex = bodyTexture(body.b, body.texSeed);
    if (tex.clouds) {
      const [fu, fv] = texelOf(body, nB), i0 = fu | 0, j0 = fv | 0, i1 = (i0 + 1) % TEX_W, j1 = Math.min(TEX_H - 1, j0 + 1), a = fu - i0, b = fv - j0, C = tex.clouds;
      const cl = ((C[j0 * TEX_W + i0] * (1 - a) + C[j0 * TEX_W + i1] * a) * (1 - b) + (C[j1 * TEX_W + i0] * (1 - a) + C[j1 * TEX_W + i1] * a) * b) / 235;
      e *= 1 + cl; n *= 1 + cl;
    }
    const F = coastFrame(body), w = nB[0] * F.n0[0] + nB[1] * F.n0[1] + nB[2] * F.n0[2];
    if (w > 0.99) {
      const x = (F.Rm * (nB[0] * F.e[0] + nB[1] * F.e[1] + nB[2] * F.e[2])) / w, y = (F.Rm * (nB[0] * F.n[0] + nB[1] * F.n[1] + nB[2] * F.n[2])) / w;
      const s = stormWeight(x, y);
      if (s > 0) { e += (BLACKWATER.U * Math.cos(BLACKWATER.dir) - e) * s; n += (BLACKWATER.U * Math.sin(BLACKWATER.dir) - n) * s; }
    }
  }
  return { U: Math.max(0.5, Math.hypot(e, n)), dir: Math.atan2(n, e) };
}

/**
 * A sea raised by wind U (m/s) over fetch km under pull g: { Hs (m, significant height: four times the standard
 * deviation of the surface), Tp (s, the peak period) }. Fetch-limited growth (JONSWAP, as the Shore Protection Manual
 * gives it: g Hs/U² = 1.6e-3 (g F/U²)^½, g Tp/U = 0.286 (g F/U²)^⅓), up to the fully developed sea (Pierson-Moskowitz:
 * Hs = 0.21 U²/g, ωp = 0.877 g/U).
 */
export function windSea(U, fetch, g) {
  const chi = (g * fetch * 1000) / (U * U);
  const hs = Math.min(0.21, 1.6e-3 * Math.sqrt(chi)), tp = Math.min(TAU / 0.877, 0.286 * Math.cbrt(chi));
  return { Hs: (hs * U * U) / g, Tp: (tp * U) / g };
}
/** Whitecaps stop growing at about this wind (m/s): past it the streaks and spume take over and the foam itself does not (Holthuijsen et al. 2012), so the cover is held at its value here (0.33). */
export const WHITECAP_U = 28;
/** The share of the sea white with whitecaps at wind U (Monahan and O'Muircheartaigh: 3.84e-6 U^3.41, held at WHITECAP_U's). */
export const whitecapCover = (U) => 3.84e-6 * Math.min(U, WHITECAP_U) ** 3.41;
/** The Beaufort force of a wind (m/s). */
export const beaufortOf = (U) => Math.min(12, Math.round(Math.cbrt((U / 0.836) ** 2)));
/** The mean square slope of a clean sea under wind U (Cox and Munk), all of its waves down to the smallest. */
export const coxMunk = (U) => WATER.coxMunk[0] + WATER.coxMunk[1] * U;

/**
 * The sea at a point: { U, dir (the wind), fetch (km), beaufort, wind: { Hs, Tp, dir } (the sea it raises there),
 * swell: { Hs, Tp, dir } (from the westerlies' storms, poleward: Hs 1.5 to 3 m, periods 11 to 14 s on Earth, longer
 * under a weaker pull), sig2 (Cox-Munk), whitecap (Monahan) }.
 */
export function seaState(body, nB) {
  const g = body.g || 9.81, k = seaKOf(body), liq = liquidOf(body), wind = windAt(body, nB), dir = wind.dir, U = Math.min(wind.U, liq.windMax);
  // (a liquid's mirror-calm: under its least wind no wave is raised at all)
  const calm = U < liq.windMin;
  const fetch = Math.min(fetchKm(body, nB, dir), 3000), ws = calm ? { Hs: 0, Tp: 1 } : windSea(U, fetch, g);
  const lat = latOf(body, nB), a = Math.abs(lat) * (180 / Math.PI);
  // (the swell: the westerlies' storms, its height growing poleward to them; its way toward the equator and the east)
  const Hsw = 2.0 * k * (0.7 + 0.3 * Math.min(1, Math.max(0, (a - 10) / 30)));
  const Tsw = 10.4 * Math.sqrt(9.81 / g) * k ** 0.35, swDir = lat < 0 ? 0.93 : -0.93;
  // (a lake or a sheltered sea: a swell can't come into it farther than the fetch lets it)
  const shelter = Math.min(1, fetch / 600) * liq.swell;
  return { U, dir, fetch, beaufort: beaufortOf(U), wind: { Hs: ws.Hs, Tp: ws.Tp, dir }, swell: { Hs: Hsw * shelter, Tp: Tsw, dir: swDir }, sig2: calm ? liq.sigMin : coxMunk(U), whitecap: calm ? 0 : whitecapCover(U) };
}

// ───────── the trains ─────────
const SWELL_RATIO = [[1, 0, 2.7], [0.857, 0.105, 2.1], [0.673, -0.087, 1.55]]; // (Codex's three: λ against the peak's, its turn (rad), its share)
const WIND_F = [0.85, 1, 1.2, 1.5, 2, 2.7], WIND_TURN = [0.436, -0.175, 0.611, -0.524, 0.262, -0.785];
/** JONSWAP's spectral density's shape at f (Hz) round a peak at fp (γ 3.3; the scale's taken out when the heights are set). */
function jonswap(f, fp) {
  const s = f <= fp ? 0.07 : 0.09, r = Math.exp(-((f - fp) ** 2) / (2 * s * s * fp * fp));
  return f ** -5 * Math.exp(-1.25 * (fp / f) ** 4) * 3.3 ** r;
}
/** The tail of a standard normal (the share over z), for sizing the short waves by the whitecaps. */
const tailZ = (p) => { let lo = 0, hi = 8; for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; (0.5 * erfc(m / Math.SQRT2) > p ? (lo = m) : (hi = m)); } return (lo + hi) / 2; };
function erfc(x) { const t = 1 / (1 + 0.5 * Math.abs(x)), y = t * Math.exp(-x * x - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))); return x >= 0 ? y : 2 - y; }

/**
 * The trains for a sea state under pull g: [{ lam (m, in deep water), k (rad/m), dir (rad from east), kx, ky (on the
 * anchor's plane: east, north), omega (rad/s), a (m, half the crest to trough), phi (rad), q (ω²/g, so a·q·sin is the
 * crest's downward pull in g), group: 'swell' | 'wind' | 'short' }]. seed: the anchor's (each its own phases).
 * The swell: three trains a little apart in length and heading, in Codex's proportions, so they beat into sets of
 * seven to ten waves. The wind sea: six samples of a JONSWAP spectrum round its peak, each turned a little off the
 * wind (spread as cos²), their heights set so the sea's significant height is the wind's. The short waves: three
 * shorter again, each half the last, steep enough (with the rest) that the share of the sea with a crest's pull past
 * 0.4 g is Monahan's whitecap cover for the wind: the breaking the eye sees is the breaking the wind makes.
 */
export function makeTrains(st, g, seed = 0, groups = null) {
  const out = [], want = (q) => !groups || groups.includes(q);
  const add = (lam, dir, a, group) => {
    const k = TAU / lam, omega = Math.sqrt(g * k);
    a = Math.min(a, 0.3 / k); // (never steeper than a wave can stand: ak ≤ 0.44, kept well inside it)
    out.push({ lam, k, dir, kx: k * Math.cos(dir), ky: k * Math.sin(dir), omega, a, phi: hash(seed, out.length, 977) * TAU, q: (omega * omega) / g, group });
  };
  // the swell
  if (st.swell.Hs > 0.01 && want('swell')) {
    const lp = (g * st.swell.Tp * st.swell.Tp) / TAU, tot = SWELL_RATIO.reduce((s, r) => s + r[2] * r[2], 0), m0 = (st.swell.Hs / 4) ** 2;
    for (const [lr, turn, share] of SWELL_RATIO) add(lp * lr, st.swell.dir + turn, Math.sqrt((2 * m0 * share * share) / tot), 'swell');
  }
  // the wind sea
  if (!want('wind')) return out;
  const fp = 1 / st.wind.Tp, E = WIND_F.map((r, i) => {
    const f = r * fp, lo = i ? Math.sqrt(WIND_F[i - 1] * r) * fp : f * 0.92, hi = i < WIND_F.length - 1 ? Math.sqrt(WIND_F[i + 1] * r) * fp : f * 1.2;
    return jonswap(f, fp) * (hi - lo) * Math.cos(WIND_TURN[i]) ** 2;
  });
  const Et = E.reduce((s, x) => s + x, 0), m0w = (st.wind.Hs / 4) ** 2;
  let lamMin = Infinity, sigW = 0;
  WIND_F.forEach((r, i) => {
    const f = r * fp, lam = g / (TAU * f * f), a = Math.sqrt((2 * m0w * E[i]) / Et);
    lamMin = Math.min(lamMin, lam);
    add(lam, st.wind.dir + WIND_TURN[i], a, 'wind');
  });
  for (const t of out) sigW += (t.a * t.q) ** 2 / 2;
  // the short waves: as steep as the whitecaps need. A crest breaks where all the trains' pulls add past 0.4 g; with
  // so few trains that isn't the normal distribution a whole spectrum's would be (it has a far shorter tail), so their
  // steepness is found by trying it: the share of a field of random phases that breaks, Monahan's for the wind
  const shorts = [[0.5, -0.35], [0.25, 0.52], [0.125, 0]].map(([r, turn]) => [lamMin * r, turn]).filter(([lam]) => lam >= 1.5);
  if (shorts.length && want('short')) {
    const ak = shortSteepness(out.map((t) => t.a * t.q), shorts.length, st.whitecap);
    for (const [lam, turn] of shorts) add(lam, st.dir + turn, ak / (TAU / lam), 'short');
  }
  return out;
}
/**
 * How steep (ak) n short trains must be so that, with the others' pulls (aq, in g), the share of the sea whose crests'
 * pull passes 0.4 g is share: by bisection, over 4,096 sets of phases fixed by a hash (so the same every time).
 */
function shortSteepness(aq, n, share) {
  const M = 4096, m = aq.length + n, S = new Float64Array(M * m);
  for (let i = 0; i < M * m; i++) S[i] = Math.sin(hash(i, 17, 4243) * TAU);
  const breaks = (ak) => { let c = 0; for (let i = 0; i < M; i++) { let B = 0, o = i * m; for (let j = 0; j < aq.length; j++) B += aq[j] * S[o + j]; for (let j = 0; j < n; j++) B += ak * S[o + aq.length + j]; if (B > WATER.breakB) c++; } return c / M; };
  let lo = 0.02, hi = 0.3;
  if (breaks(lo) >= share) return lo;
  if (breaks(hi) <= share) return hi;
  for (let k = 0; k < 18; k++) { const mid = (lo + hi) / 2; if (breaks(mid) < share) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
/**
 * How much of a train a grid of texels s m apart (or a pixel 2 s across) shows, by its length over s: none under four
 * texels a wave (bilinear between so few would crease it), all of it from eight.
 */
export const trainFade = (r) => (r <= 4 ? 0 : r >= 8 ? 1 : ((r - 4) / 4) * ((r - 4) / 4) * (3 - (2 * (r - 4)) / 4));
/** A train set's significant height (m): four times the surface's standard deviation. */
export const hsOf = (trains) => 4 * Math.sqrt(trains.reduce((s, t) => s + (t.a * t.a) / 2, 0));

// ───────── anchors: a plane for each patch of the world ─────────
/** A cube face's (gnomonic) place for a direction: { F (0..5), u, v (−1..1) }, as ground.js lays its grids. */
function faceOf(n) {
  const a0 = Math.abs(n[0]), a1 = Math.abs(n[1]), a2 = Math.abs(n[2]);
  const i = a0 >= a1 && a0 >= a2 ? 0 : a1 >= a2 ? 1 : 2, j = (i + 1) % 3, k = (i + 2) % 3, s = n[i] < 0 ? -1 : 1, ai = Math.abs(n[i]);
  return { F: i * 2 + (s > 0 ? 1 : 0), i, j, k, s, u: n[j] / ai, v: n[k] / ai };
}
function dirOn(F, u, v) {
  const i = F >> 1, s = F & 1 ? 1 : -1, d = [0, 0, 0];
  d[i] = s; d[(i + 1) % 3] = u; d[(i + 2) % 3] = v;
  const l = Math.hypot(d[0], d[1], d[2]);
  return [d[0] / l, d[1] / l, d[2] / l];
}
/** How many anchors along each cube face's edge: about 256 km apart. */
const cellsOf = (body) => Math.max(4, Math.round((2 * body.R) / 256));
/** The blend band: this share of a cell on each side of its edge. */
const BAND = 0.1;

const anchorCache = new Map();
/**
 * An anchor (a cell's plane): { key, n0 (its middle, body-fixed), e, n (east and north there), Rm (the world's radius,
 * m), st (the sea state there), trains, coast (Damian's coast: this cell's anchor moved to it), storm (Blackwater's
 * trains, weighted by its reach), sig2Trains (the slope variance its trains carry) }. Kept.
 */
function anchorOf(body, F, ci, cj) {
  const N = cellsOf(body), key = `${body.texSeed ?? ''}:${body.id}:${body.R}:${F}:${ci}:${cj}`;
  let A = anchorCache.get(key);
  if (A) return A;
  let n0 = dirOn(F, -1 + ((ci + 0.5) * 2) / N, -1 + ((cj + 0.5) * 2) / N), coast = false;
  const CF = coastFrame(body);
  if (CF) { const c = cellOf(body, CF.n0); if (c.F === F && c.i === ci && c.j === cj) { n0 = CF.n0; coast = true; } }
  const ax = body.basis[2];
  let e = [ax[1] * n0[2] - ax[2] * n0[1], ax[2] * n0[0] - ax[0] * n0[2], ax[0] * n0[1] - ax[1] * n0[0]];
  let el = Math.hypot(e[0], e[1], e[2]);
  if (el < 1e-6) { const b0 = body.basis[0]; e = [b0[1] * n0[2] - b0[2] * n0[1], b0[2] * n0[0] - b0[0] * n0[2], b0[0] * n0[1] - b0[1] * n0[0]]; el = Math.hypot(e[0], e[1], e[2]); }
  e = [e[0] / el, e[1] / el, e[2] / el];
  const n = [n0[1] * e[2] - n0[2] * e[1], n0[2] * e[0] - n0[0] * e[2], n0[0] * e[1] - n0[1] * e[0]];
  const g = body.g || 9.81, st = seaState(body, n0), seed = (body.seed || 1) * 7 + F * 100003 + ci * 1009 + cj;
  // the swell as trains; the wind's sea as a spectrum (oceanOf, made when it's first asked for)
  const trains = makeTrains(st, g, seed, ['swell']);
  let storm = null, stormSea = null;
  if (coast) {
    // Blackwater: its own swell (Codex's three crossing headings) as trains, and the sea its 28 m/s wind raises over its
    // fetch as a spectrum of its own
    storm = [];
    const lp = (g * BLACKWATER.swellTp ** 2) / TAU, m0 = (BLACKWATER.swellHs / 4) ** 2;
    BLACKWATER.swellDirs.forEach((d, i) => { const lam = lp * [1.17, 1, 0.85][i], k = TAU / lam, om = Math.sqrt(g * k), a = Math.sqrt((2 * m0) / 3); storm.push({ lam, k, dir: d, kx: k * Math.cos(d), ky: k * Math.sin(d), omega: om, a, phi: hash(seed, 90 + i, 977) * TAU, q: (om * om) / g, group: 'storm' }); });
    stormSea = { U: BLACKWATER.U, wind: { ...windSea(BLACKWATER.U, BLACKWATER.fetchKm, g), dir: BLACKWATER.dir } };
    st.storm = { Hs: Math.hypot(hsOf(storm), stormSea.wind.Hs), U: BLACKWATER.U };
  }
  // (the depth the wind's waves run in: the plateau's round the coast, the open sea's elsewhere)
  const depth = coast ? coastPlateau(body) : Math.max(20, -bedAt(body, n0));
  const sig2Trains = trains.reduce((s, t) => s + (t.a * t.k) ** 2 / 2, 0);
  A = { key, F, ci, cj, n0, e, n, Rm: body.R * 1000, st, trains, storm, stormSea, coast, depth, seed, g, sig2Trains, amax: trains.reduce((s, t) => s + t.a, 0) + 2 * st.wind.Hs, ocean: null, stormOcean: null };
  if (anchorCache.size > 256) anchorCache.delete(anchorCache.keys().next().value);
  anchorCache.set(key, A);
  return A;
}
function cellOf(body, nB) {
  const N = cellsOf(body), f = faceOf(nB);
  const fu = ((f.u + 1) / 2) * N, fv = ((f.v + 1) / 2) * N;
  return { F: f.F, i: Math.min(N - 1, Math.max(0, Math.floor(fu))), j: Math.min(N - 1, Math.max(0, Math.floor(fv))), fu, fv, N };
}
/** The anchor of the cell next to (F, i, j) by (di, dj): across a cube edge, the cell there. */
function neighbor(body, F, i, j, di, dj, N) {
  const ii = i + di, jj = j + dj;
  if (ii >= 0 && ii < N && jj >= 0 && jj < N) return anchorOf(body, F, ii, jj);
  const d = dirOn(F, -1 + ((ii + 0.5) * 2) / N, -1 + ((jj + 0.5) * 2) / N), c = cellOf(body, d);
  return anchorOf(body, c.F, c.i, c.j);
}
const sm = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/**
 * The anchors whose seas are at a body-fixed direction, and how much of each: [{ A, w }] (one, or two or four in the
 * bands where cells meet), their weights' squares summing to one (each anchor's sea is its own, so this keeps the
 * sea's height the same through the band). Into out (reused).
 */
export function anchorsAt(body, nB, out = []) {
  const c = cellOf(body, nB), x = c.fu - c.i, y = c.fv - c.j;
  out.length = 0;
  const wx = x < BAND ? [[0, 0.5 + 0.5 * sm(x / BAND)], [-1, 0.5 - 0.5 * sm(x / BAND)]] : x > 1 - BAND ? [[0, 0.5 + 0.5 * sm((1 - x) / BAND)], [1, 0.5 - 0.5 * sm((1 - x) / BAND)]] : [[0, 1]];
  const wy = y < BAND ? [[0, 0.5 + 0.5 * sm(y / BAND)], [-1, 0.5 - 0.5 * sm(y / BAND)]] : y > 1 - BAND ? [[0, 0.5 + 0.5 * sm((1 - y) / BAND)], [1, 0.5 - 0.5 * sm((1 - y) / BAND)]] : [[0, 1]];
  let s2 = 0;
  for (const [di, a] of wx) for (const [dj, b] of wy) {
    const w = a * b;
    if (w <= 1e-6) continue;
    const A = di || dj ? neighbor(body, c.F, c.i, c.j, di, dj, c.N) : anchorOf(body, c.F, c.i, c.j);
    const same = out.find((o) => o.A === A); // (round a cube's corner two offsets can land in one cell)
    if (same) same.w += w; else out.push({ A, w });
  }
  for (const o of out) s2 += o.w * o.w;
  const k = 1 / Math.sqrt(s2);
  for (const o of out) o.w *= k;
  out.sort((p, q) => q.w - p.w);
  return out;
}
/**
 * An anchor's wind sea as a spectrum (sea-fft.js makeOcean: its sea state's wind sea, the wind's whitecap cover), made
 * once; storm: Blackwater's instead (the coast's anchor only).
 */
export function oceanOf(A, storm = false) {
  if (storm) {
    if (!A.stormSea) return null;
    return (A.stormOcean ??= makeOcean(A.stormSea.wind, A.stormSea.U, A.g, Math.max(20, A.depth), A.seed + 55, whitecapCover(A.stormSea.U)));
  }
  if (A.ocean) return A.ocean;
  // (made whole now, from wherever warmOcean's slices had got it to: the same work in the same order, so the same ocean)
  const job = (A.oceanJob ??= makeOceanGen(A.st.wind, A.st.U, A.g, A.depth, A.seed, A.st.whitecap));
  for (;;) { const r = job.next(); if (r.done) { A.oceanJob = null; return (A.ocean = r.value); } }
}
/**
 * An anchor's wind-sea spectrum made a slice at a time, until `until` (a performance.now() time, ms): true when it is made. Making one whole is 50 to 90 ms, and a world's handoff
 * wants up to four at once (the cells' blend): the spike of the 300 km handoff (docs/perf/cpu-hotspots/). oceanOf takes it from where this left it.
 */
export function warmOcean(A, until) {
  if (A.ocean) return true;
  const job = (A.oceanJob ??= makeOceanGen(A.st.wind, A.st.U, A.g, A.depth, A.seed, A.st.whitecap));
  for (;;) {
    const r = job.next();
    if (r.done) { A.oceanJob = null; A.ocean = r.value; return true; }
    if (performance.now() >= until) return false;
  }
}
/**
 * The seas at a body-fixed direction made ready ahead of the eye: the cell's own anchor, then the neighbors' it is within `reach` of a cell's width of (the cells blend over a band of 10% of a cell, so
 * these are the ones it is about to need), each a slice at a time until `until`. True when all of them are made.
 */
export function warmSea(body, nB, until, reach = 0.4) {
  const c = cellOf(body, nB), x = c.fu - c.i, y = c.fv - c.j;
  if (!warmOcean(anchorOf(body, c.F, c.i, c.j), until)) return false;
  const dx = x < reach ? [-1, 0] : x > 1 - reach ? [0, 1] : [0], dy = y < reach ? [-1, 0] : y > 1 - reach ? [0, 1] : [0];
  for (const dj of dy) for (const di of dx) if ((di || dj) && !warmOcean(neighbor(body, c.F, c.i, c.j, di, dj, c.N), until)) return false;
  return true;
}
/** An anchor's whole sea's significant height (m): its swell's and its wind sea's together. */
export const anchorHs = (A) => Math.hypot(hsOf(A.trains), A.st.wind.Hs);
/** The anchor a direction mostly belongs to (the frame the picture lays its waves out in there). */
export const anchorFor = (body, nB) => { const c = cellOf(body, nB); return anchorOf(body, c.F, c.i, c.j); };
/** A body-fixed direction's place on an anchor's plane (m east and north of its middle): into out. */
export function planeXY(A, nB, out) {
  const w = nB[0] * A.n0[0] + nB[1] * A.n0[1] + nB[2] * A.n0[2];
  out[0] = (A.Rm * (nB[0] * A.e[0] + nB[1] * A.e[1] + nB[2] * A.e[2])) / w;
  out[1] = (A.Rm * (nB[0] * A.n[0] + nB[1] * A.n[1] + nB[2] * A.n[2])) / w;
  return out;
}

// ───────── the sea floor ─────────
/**
 * How deep a shore's water is (m) a distance d m out from it: Dean's equilibrium beach profile (h = 0.1 d^⅔ for a
 * sandy shore, 6 m at 500 m, 215 m at 100 km where the shelf ends), steepening down the slope beyond to the ocean's
 * floor at 4 km.
 */
export const deanDepth = (d) => Math.min(4000, 0.1 * Math.cbrt(d * d) + Math.max(0, d - 1e5) * 0.03);
/**
 * How far a point is from the nearest dry ground on the map (m), looking a few texels round (past that, far out at
 * sea: 400 km), so every shore shoals and breaks however it's drawn.
 */
export function shoreDistM(body, nB) {
  const M = seaMaskOf(body), [fu, fv] = texelOf(body, nB), i0 = fu | 0, j0 = fv | 0;
  const lat = latOf(body, nB), du = (TAU * body.R * 1000 * Math.max(0.05, Math.cos(lat))) / TEX_W, dv = (Math.PI * body.R * 1000) / (TEX_H - 1);
  let best = 4e5;
  for (let dj = -3; dj <= 3; dj++) {
    const j = j0 + dj;
    if (j < 0 || j >= TEX_H) continue;
    for (let di = -3; di <= 3; di++) {
      const i = (((i0 + di) % TEX_W) + TEX_W) % TEX_W;
      if (M[j * TEX_W + i]) continue;
      // (the distance to that dry texel's square)
      const cx = i0 + di, ex = Math.max(cx - fu, 0, fu - (cx + 1)) * du, ey = Math.max(j - fv, 0, fv - (j + 1)) * dv;
      best = Math.min(best, Math.hypot(ex, ey));
    }
  }
  return best;
}
/** Whether the coast that is drawn and felt (shore.js) may be near a point: a dry texel of the map among the nine round it. */
export function coastNear(body, nB) {
  const M = seaMaskOf(body), [fu, fv] = texelOf(body, nB), i0 = fu | 0, j0 = fv | 0;
  for (let j = Math.max(0, j0 - 1); j <= Math.min(TEX_H - 1, j0 + 1); j++) for (let di = -1; di <= 1; di++) if (!M[j * TEX_W + ((i0 + di + TEX_W) % TEX_W)]) return true;
  return false;
}
/** How far a shore's distance comes from the drawn and felt coast (shore.js) before the map's own takes over: from this many meters to SHORE.reach. */
export const SHORE_BLEND_M = 900;
/** The fine coast's distance f (m, SHORE.reach where none) and the map's coarse c as one: the fine near the shore, smoothly the coarse past it (the shader's). */
export const blendShore = (f, c) => (f >= SHORE.reach ? Math.max(c, SHORE.reach) : f + (Math.max(c, f) - f) * sm((f - SHORE_BLEND_M) / (SHORE.reach - SHORE_BLEND_M)));
/** How far (m) a point of a mapped sea is from the shore: the coast as it is drawn and felt, the map's texels past a kilometer or two of it. */
export const shoreAtM = (body, nB) => (coastNear(body, nB) ? blendShore(shoreNearM(body, nB), shoreDistM(body, nB)) : shoreDistM(body, nB));
/**
 * The sea floor at a body-fixed direction (m, from the sea's level: negative under water): Damian's surveyed coast
 * (Codex's floor, on its plateau), Damian's map elsewhere (its plateaus 20 m down and deeper), a shore's beach profile
 * on Earth and the generated living worlds, a generated water world's open ocean. Positive where the ground stands
 * out of the water (only the coast's islets: dry land elsewhere is the relief's).
 */
export function bedAt(body, nB, coarse = false) {
  if (isLakeWorld(body)) return -lakeDepthM(body, nB);
  if (hasCoast(body)) {
    const F = coastFrame(body), w = nB[0] * F.n0[0] + nB[1] * F.n0[1] + nB[2] * F.n0[2];
    if (w > 0.9999) {
      const x = (F.Rm * (nB[0] * F.e[0] + nB[1] * F.e[1] + nB[2] * F.e[2])) / w, y = (F.Rm * (nB[0] * F.n[0] + nB[1] * F.n[1] + nB[2] * F.n[2])) / w;
      if (Math.abs(x) < DAMIAN_COAST.outer && Math.abs(y) < DAMIAN_COAST.outer) return coastBedXY(x, y, coastPlateau(body));
    }
    return -damianDepthM(body, nB);
  }
  if (body.type === 'water_world') return -4000;
  // (coarse: the processor's picture, sea-field.js, keeps the map's own distance as it always drew it; what is felt and the card's picture take the drawn coast's)
  return -Math.min(liquidOf(body).maxDepth, deanDepth(coarse ? shoreDistM(body, nB) : shoreAtM(body, nB)));
}

// ───────── the coast's waves ─────────
/** The trains the coast's reef turns and slows (m: those this long and longer); shorter ones are only cut by its depth. */
export const COAST_LAM = 40;
/** The coast's grid for its waves: 8 m texels over the reef's 3.2 km square (its reach). */
export const COAST_GRID = { s: 8, n: 401 };
const coastWaves = new WeakMap();
/**
 * What the coast does to each of its anchor's trains, on a grid over the reef: { s, n, x0, bed (Float32, m), and per
 * train t: C[t], S[t] (Int16, ×8192: the train's height there against the open sea's, as T cos Δφ and T sin Δφ: T how
 * much taller (shoaling, and lower once it's broken), Δφ the phase it has lost crossing the shallows), K[t] (Uint8,
 * ×32: its wave number there against deep water's), and surf (Uint8, ×255: how hard the sea's breaking by depth) }.
 * Worked out once, each train swept across the grid from upwave (an upwind difference of its own way: the phase it
 * loses is ∫(k(h) − k0) ds, its height carried along and cut where the sea breaks), then faded back to the open sea's
 * over the grid's last 300 m so the two meet.
 */
export function coastWavesOf(body, A) {
  if (!A || !A.coast) return null;
  let G = coastWaves.get(A);
  if (G) return G;
  const { s, n } = COAST_GRID, x0 = -((n - 1) / 2) * s, g = body.g || 9.81, plateau = coastPlateau(body), N = n * n;
  const bed = new Float32Array(N);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) bed[j * n + i] = coastBedXY(x0 + i * s, x0 + j * s, plateau);
  const Hs0 = anchorHs(A), edge = 300, half = ((n - 1) / 2) * s;
  const C = [], S = [], K = [], surf = new Uint8Array(N);
  const phase = new Float64Array(N), keep = new Float64Array(N);
  for (const t of A.trains) {
    if (t.lam < COAST_LAM) { C.push(null); S.push(null); K.push(null); continue; } // (short: only cut by the depth, openFactor)
    const cx = Math.cos(t.dir), cy = Math.sin(t.dir), ax = Math.abs(cx), ay = Math.abs(cy), sx = cx >= 0 ? 1 : -1, sy = cy >= 0 ? 1 : -1;
    const Ct = new Int16Array(N), St = new Int16Array(N), Kt = new Uint8Array(N);
    for (let jj = 0; jj < n; jj++) {
      const j = sy > 0 ? jj : n - 1 - jj;
      for (let ii = 0; ii < n; ii++) {
        const i = sx > 0 ? ii : n - 1 - ii, o = j * n + i, h = -bed[o];
        const up = (di, dj) => { const a = i - di, b = j - dj; return a < 0 || b < 0 || a >= n || b >= n ? -1 : b * n + a; };
        const ou = up(sx, 0), ov = up(0, sy);
        // (the phase lost and the height kept, from the texels upwave: the open sea's at the grid's edge)
        const pu = ou < 0 ? 0 : phase[ou], pv = ov < 0 ? 0 : phase[ov], ku = ou < 0 ? 1 : keep[ou], kv = ov < 0 ? 1 : keep[ov];
        let kLoc = t.k, Ks = 1;
        if (h <= 0.05) { kLoc = t.k * 8; Ks = 0; }
        else {
          const x = (t.omega * t.omega * h) / g;
          if (x < 14) { kLoc = khOf(x) / h; Ks = shoaling(t.omega, h, g); }
        }
        phase[o] = (ax * pu + ay * pv + (kLoc - t.k) * s) / (ax + ay);
        // (broken: a wave can't be taller than 0.78 of the depth; the sea's height scaled with this train's shoaling)
        const cap = h <= 0.05 ? 0 : (WATER.breakDepth * h) / Math.max(1e-3, Hs0 * 1.4 * Ks);
        keep[o] = Math.min((ax * ku + ay * kv) / (ax + ay), cap, 1);
        const T = keep[o] * Ks;
        // (faded back to the open sea's toward the grid's edge)
        const xm = x0 + i * s, ym = x0 + j * s, r = Math.max(Math.abs(xm), Math.abs(ym)), f = sm((half - r) / edge);
        const Tf = 1 + (T - 1) * f, P = phase[o] * f;
        Ct[o] = Math.round(Math.max(-32767, Math.min(32767, Tf * Math.cos(P) * 8192)));
        St[o] = Math.round(Math.max(-32767, Math.min(32767, Tf * Math.sin(P) * 8192)));
        Kt[o] = Math.min(255, Math.round((1 + (kLoc / t.k - 1) * f) * 32));
        if (t === A.trains[0]) {
          // (how hard it breaks: the sea taller than the water can hold here, where it hasn't already broken upwave)
          const over = h <= 0.05 ? 0 : (Hs0 * 1.4 * Ks * Math.min((ax * ku + ay * kv) / (ax + ay), 1)) / (WATER.breakDepth * h);
          surf[o] = Math.round(255 * Math.max(0, Math.min(1, (over - 0.85) / 0.6)) * f);
        }
      }
    }
    C.push(Ct); S.push(St); K.push(Kt);
  }
  G = { s, n, x0, bed, C, S, K, surf };
  coastWaves.set(A, G);
  return G;
}

// ───────── the height of the sea ─────────
const AN = [], XY = [0, 0];
/** Each train's phase now (rad, φ − ω mt reduced in float64 to a turn: mt can be 1e9 s), kept on the train by mt. */
export function phaseNow(t, mt) {
  if (t.mt !== mt) { t.mt = mt; let p = (t.phi - t.omega * mt) % TAU; if (p < 0) p += TAU; t.ph = p; }
  return t.ph;
}
/**
 * The sea at a body-fixed direction at mission time mt: { h (m over the sea's level), he, hn (its slopes east and
 * north on the anchor's plane), brk (a crest's downward pull, in g: past 0.4 it breaks), surf (0..1, breaking by depth),
 * depth (m of water under the mean level), bed (m) }, into out. Every train of every anchor there, as the picture's
 * waves have them: this is what the flight stands on and what the eye sees.
 */
export function seaSample(body, nB, mt, out = {}) {
  if (isLakeWorld(body)) return lakeSample(body, nB, mt, out); // (Nyxar's lakes and Kelvaris's leads: lakes.js, the same trains the card draws)
  const anchors = anchorsAt(body, nB, AN), bed = bedAt(body, nB), depth = Math.max(0, -bed);
  let h = 0, he = 0, hn = 0, brk = 0, surf = 0, J = 1;
  for (const { A, w } of anchors) {
    planeXY(A, nB, XY);
    const x = XY[0], y = XY[1], G = A.coast ? coastWavesOf(body, A) : null;
    let gi = -1, ga = 0, gb = 0;
    if (G) {
      const fx = (x - G.x0) / G.s, fy = (y - G.x0) / G.s;
      if (fx >= 0 && fy >= 0 && fx < G.n - 1 && fy < G.n - 1) { const i = fx | 0, j = fy | 0; gi = j * G.n + i; ga = fx - i; gb = fy - j; }
    }
    const lin = openFactor(body, A, depth);
    if (gi >= 0) surf = Math.max(surf, w * bil8(G.surf, gi, G.n, ga, gb) / 255);
    A.trains.forEach((t, ti) => {
      const turned = gi >= 0 && G.C[ti];
      let p = t.kx * x + t.ky * y + phaseNow(t, mt), amp = t.a * w * (turned ? 1 : lin), kf = 1;
      if (turned) {
        const c = bil16(G.C[ti], gi, G.n, ga, gb) / 8192, s = bil16(G.S[ti], gi, G.n, ga, gb) / 8192;
        amp *= Math.hypot(c, s); p += Math.atan2(s, c); kf = bil8(G.K[ti], gi, G.n, ga, gb) / 32;
      }
      const sn = Math.sin(p), cs = Math.cos(p);
      h += amp * sn; he += amp * t.kx * kf * cs; hn += amp * t.ky * kf * cs; brk += amp * t.q * kf * sn;
    });
    // the wind's sea: the spectrum's biggest waves (as the picture's grids have them), cut by the depth
    if (lin > 0) {
      const O = oceanOf(A);
      for (let c = 0; c < O.cascades.length; c++) {
        sampleWaves(O.cascades[c].topWaves(PHYS_K[c]), x, y, mt, FW);
        h += w * lin * FW[0]; he += w * lin * FW[1]; hn += w * lin * FW[2]; if (FW[3] < J) J = FW[3];
      }
    }
    if (A.storm) {
      const sw = stormWeight(x, y);
      if (sw > 0) {
        for (const t of A.storm) {
          const p = t.kx * x + t.ky * y + phaseNow(t, mt), amp = t.a * w * sw * lin, sn = Math.sin(p), cs = Math.cos(p);
          h += amp * sn; he += amp * t.kx * cs; hn += amp * t.ky * cs; brk += amp * t.q * sn;
        }
        const O = oceanOf(A, true);
        for (let c = 0; c < O.cascades.length; c++) {
          sampleWaves(O.cascades[c].topWaves(PHYS_K[c]), x, y, mt, FW);
          h += w * sw * lin * FW[0]; he += w * sw * lin * FW[1]; hn += w * sw * lin * FW[2];
        }
      }
    }
  }
  out.h = h; out.he = he; out.hn = hn; out.brk = brk; out.surf = surf; out.depth = depth; out.bed = bed; out.J = J;
  return out;
}
const FW = [0, 0, 0, 1];
/**
 * Off the coast's grid: how the open sea's trains stand in water depth m deep (one factor for them all): shoaling by
 * the swell's peak, the sea cut to what the depth can hold (0.55 of it for the significant height: about 0.78 for the
 * tallest). Water deeper than 15 m is taken as deep (Damian's plateaus, the open ocean).
 */
export function openFactor(body, A, depth) {
  if (depth >= 15) return 1;
  if (depth <= 0.05) return 0;
  const t = A.trains[0], g = body.g || 9.81, Ks = t ? shoaling(t.omega, depth, g) : 1, Hs = anchorHs(A) * Ks;
  return Ks * Math.min(1, (0.55 * depth) / Math.max(1e-3, Hs));
}
const bil16 = (G, o, n, a, b) => (G[o] * (1 - a) + G[o + 1] * a) * (1 - b) + (G[o + n] * (1 - a) + G[o + n + 1] * a) * b;
const bil8 = bil16;

/**
 * No water stands higher than this over the sea's level at a direction (m): every train of the patches there at their crests at once, and twice the wind sea's (and Blackwater's) significant heights.
 * What flies above it need not ask the sea where it is.
 */
export function seaMaxM(body, nB) {
  if (isLakeWorld(body)) return lakeMaxM(body, nB);
  let top = 0;
  for (const { A } of anchorsAt(body, nB, MAXA_AT)) {
    let m = A.amax;
    if (A.storm) { for (const t of A.storm) m += t.a; m += 2 * A.stormSea.wind.Hs; }
    if (m > top) top = m;
  }
  return top;
}
const MAXA_AT = [];

/**
 * The water at a body-fixed direction at mission time mt, the way Codex's letter asks for it (classifySurface):
 * { bedM (the floor), waterM (the sea's surface now), depthM (water over the floor there), wet }: what the flight
 * decides contact by.
 */
export function surfaceAt(body, nB, mt) {
  const s = seaSample(body, nB, mt, SURF);
  const waterM = s.h, depthM = Math.max(0, waterM - s.bed);
  return { bedM: s.bed, waterM, depthM, wet: depthM > 0, slopeE: s.he, slopeN: s.hn };
}
const SURF = {};
