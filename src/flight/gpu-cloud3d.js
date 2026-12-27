// The clouds as a volume on the graphics card (gpu-cloud3d-glsl.js), the numbers and the model. Below the ball's handoff the clouds' sheet (gpu-sea-glsl.js SEA_FS_TOP: a flat plane 2 km up) gives way, from
// 120 km down to 20 km over the world, to a deck with a thickness: a layer between a base and a top that vary with the kind of cloud, grown out of the same coverage field the ball and the sheet read
// (sea-draw.js cloudAt: the world's map, the fair-weather cumulus, Blackwater's storm; the same seed, the same places), so it matches the ball from orbit and is the same weather from the ground.
//
// THE MODEL (one function of a point, in GLSL and here in JS, kept in step by tests/cloud3d.test.mjs):
//   the coverage `a` at the point's column (the union of the map's `mp`, the cumulus `cu`, the storm `st`) is the deck's OPACITY seen from straight above: the column's optical depth is
//   tau = -ln(1 - TAU_K a) (4 at full cover), so from far up the volume is the sheet (the cross-fade between them is smooth), and every cell where the sheet is half cloud is half dense;
//   the column's THICKNESS is by kind: a stratus deck 300 m to 800 m by its cover, cumulus towers from 450 m up to 2.7 km by the cell's own height (a dome: the cell's cover to the 0.6), the storm's
//   dark base 1.5 km (its towers above that are gpu-storm.js's own pass); the BASE is flat, 1.3 km (a world's climate moves it, and scales the thickness and the towers);
//   the density across the column is a bump (a deck's: 30 x^2 (1-x)^2; a cumulus's: 12 x (1-x)^2, dense low with a thin top) times the column's tau over its thickness, eroded by two octaves of
//   3D noise that bites harder where the cover is thin and at the top (the edges ragged, the tops billowing).
// The light: the sun's optical depth is the column above the point (analytic: the bump's own integral) over the sun's slant, plus one real tap toward the sun (a neighbor's tower shades it),
// a floor of multiple scattering, the silver lining of the forward lobe, ambient from the sky stronger at the top (darker bases), the sun reddening as it sets. The ground's and the sea's
// shadows are this volume's optical depth along the sun's ray (sunTau: four taps through the layer), a tall tower throws a longer shadow than a deck.
import { flashClock } from './card-time.js';
import { cloudsOf, cloudParts, texUV, offTexel, seaFarCtx, hazeBeta } from './sea-draw.js';
import { lookOfAny } from '../render/looks.js';
import { gpuCloudLayers } from '../render/gpu/context.js';
import { heightCodeM } from './gpu-ocean.js';

/** The model's numbers (GLSL reads the same from here). Heights in m over the mean sea level, optical depths per column. */
export const CL3 = {
  base: 1300, baseVar: 140, stratMin: 300, stratVar: 500, cuLift: 450, cuTop: 2300, stormThick: 1500, maxThick: 6000, zMin: 800, zMax: 7500,
  tauMax: 4, tauK: 0.985, erode: 1.15,
  // the cross-fade from the ball's sheet: none above FADE_HI (m over the sea), all of it from FADE_LO down
  fadeHi: 120000, fadeHiLayers: 300000, fadeLo: 20000,
  // the shadow's taps (m over the sea: the layer's own heights above the base) and the height each stands for
  tapZ: [60, 420, 950, 1800], tapDz: [300, 400, 700, 1100], shadowK: 0.72, shadowFloor: 0.12,
  // the quality steps (the march's step budget, whether the sun's tap is taken)
  steps: { low: 22, high: 40 },
  maxMarch: 200000,
};

/** A world's climate for its deck: { base, thick, towers, tau } (a thick air's deck is lower and deeper, a cumulus look's towers taller). */
export function climateOf(body) {
  const b = body && (body.b || body), L = (b && lookOfAny(b)) || {}, thick = b && b.atmosphere === 'thick';
  const cu = L.cumulus || 0;
  return { base: thick ? 1000 : CL3.base, thick: thick ? 1.8 : 1, towers: 0.75 + Math.min(cu, 0.6) * 1.6, tau: thick ? 1.4 : 1 };
}
const clamp01 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t);
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** How much of the deck the volume owns at an eye height (m over the sea): 0 from 120 km up (the sheet alone, the ball's), 1 from 20 km down. */
export const volK = (H) => smooth(CL3.fadeHi, CL3.fadeLo, H);
/** The same for the layered weather (weather.js): the volume reaches up to the handoff (300 km), so the layers show from orbit's edge down; eased so the first ten kilometers of the fade are a few percent. */
export const volKLayers = (H) => { const t = smooth(CL3.fadeHiLayers, CL3.fadeLo, H); return t * t * (3 - 2 * t) * 0.5 + t * 0.5; };
/** The quality's step budget (0 for the sheet alone), from a graphics setting's value or ?cloud3d= (0, low, high). */
export function cloud3dSteps(q) { return q === 'low' ? CL3.steps.low : q === 'sheet' || q === 'off' || q === '0' ? 0 : CL3.steps.high; }

/**
 * Whether the layered clouds' thin edges are smoothed (the cloud-speck fix, on by default): the march's per-pixel jitter is interleaved gradient noise and the upsample filters the thin parts of the cloud over
 * 4 x 4 of its samples, edge-aware (gpu-cloud-layers-glsl.js c3Soft). ?cloudsmooth=0 gives the old look (a white-noise jitter, the four nearest samples alone: blocky gray specks at broken cumulus's edges).
 * window.__cloudSmooth (0 or 1), where set, wins: the before-and-after tool's switch within one page (tools/cloud-speck-shots.mjs).
 */
export function cloudSmoothOn(search = (typeof location !== 'undefined' && location.search) || '') {
  if (typeof window !== 'undefined' && window.__cloudSmooth !== undefined) return !!window.__cloudSmooth;
  return !/[?&]cloudsmooth=(0|off)\b/.test(search || '');
}

/** The column of cloud over a point: the three covers (the map's mp, the cumulus cu, the storm st), the tower noise nh and the base's nb (0..1). null where there is none. */
export function columnOf(mp, cu, st, clim, nh = 0.5, nb = 0.5) {
  const a = 1 - (1 - mp) * (1 - cu) * (1 - st);
  if (a < 0.004) return null;
  let th = 0;
  if (mp > 0.004) th = CL3.stratMin + CL3.stratVar * mp ** 0.6;
  if (cu > 0.004) th = Math.max(th, CL3.cuLift + CL3.cuTop * clim.towers * cu ** 0.6 * (0.7 + 0.6 * nh));
  if (st > 0.004) th = Math.max(th, CL3.stormThick * (0.6 + 0.4 * st));
  th = Math.min(th * clim.thick, CL3.maxThick);
  const zB = clim.base + CL3.baseVar * (nb - 0.5) * 2;
  return { a, zB, zT: zB + th, th, tau: -Math.log(1 - CL3.tauK * a) * clim.tau, fc: cu / (mp + cu + 1e-3) };
}
/** The mass of the column at x (0..1 up its thickness), integrating to 1: a deck's bump, a cumulus's low heavy one (fc: the cumulus's share). */
export const bump = (x, fc) => (x <= 0 || x >= 1 ? 0 : (1 - fc) * 30 * x * x * (1 - x) * (1 - x) + fc * 12 * x * (1 - x) * (1 - x));
/** The bump's integral from the base to x: the share of the column's mass under x (the deck's is smootherstep). */
export const bumpCdf = (x, fc) => { const q = clamp01(x); return (1 - fc) * q * q * q * (10 - 15 * q + 6 * q * q) + fc * (6 * q * q - 8 * q * q * q + 3 * q * q * q * q); };
/** The density (1/m) at height z in a column, before the 3D noise's erosion. */
export const densityIn = (col, z) => (col ? (col.tau * bump((z - col.zB) / col.th, col.fc)) / col.th : 0);

const P = [0, 0, 0], UVs = [0, 0], OTs = [0, 0];
/**
 * How lit the ground is under the clouds at a point (1 clear, 1 - shadowK in a thick one's shade): the sun's optical depth along its ray through the volume, four taps at the layer's
 * heights each read from the cloud field where the ray is at that height (the sheet's own rule was one tap at 2 km). K: cloudsOf's; off the drift (texels); (tx, ty, tz) the point's up in the
 * map's frame; (Lx, Ly, Lz) the sun in it; clim: climateOf's; footM the footprint (m, at least the sea's 700). Returns { lit, tau }.
 */
export function sunTau(K, off, tx, ty, tz, Lx, Ly, Lz, clim, footM) {
  const lam = Lx * tx + Ly * ty + Lz * tz;
  if (lam <= 0.02) return 1;
  const km = K.rKm, slant = Math.max(0.06, lam);
  let tau = 0;
  for (let k = 0; k < 4; k++) {
    const z = clim.base + CL3.tapZ[k], s = Math.min(z / 1000 / slant, 165);
    texUV(tx, ty, tz, UVs);
    offTexel(tx, ty, tz, Lx * s, Ly * s, Lz * s, km, OTs);
    cloudParts(K, off, UVs[0] + OTs[0], UVs[1] + OTs[1], tx + (Lx * s) / km, ty + (Ly * s) / km, tz + (Lz * s) / km, footM, 2, P);
    const col = columnOf(P[0], P[1], P[2], clim);
    if (col && z > col.zB && z < col.zT) tau += (densityIn(col, z) * CL3.tapDz[k]) / slant;
  }
  return 1 - CL3.shadowK * (1 - Math.exp(-tau * CL3.erode));
}

// ───────── the block's slots (gpu-sea.js SH.CLV, SH.CLV2) and the frame of a world with no sea ─────────
/** The two vec4s the volume reads: CLV (base m, thickness scale, towers scale, tau scale), CLV2 (the step budget, the volume's share by the eye's height, the quality's tap flag, the footprint floor). */
/** Whether the layered program built on this card (gpu-sea-draw.js clears it where it did not: the old deck draws). */
export const layerState = { ok: true };
const meanOf = new WeakMap();
/** The mean cover of a world's baked cloud map (0..1): a Venus-like world's is most of the sky, an Earth-like's a fifth to a half. */
export function coverMean(tex) {
  if (!tex || !tex.clouds) return 0;
  let m = meanOf.get(tex);
  if (m === undefined) { let s = 0; const C = tex.clouds; for (let k = 0; k < C.length; k += 7) s += C[k]; m = s / Math.ceil(C.length / 7) / 255; meanOf.set(tex, m); }
  return m;
}
/** Whether a world's sky is one total deck (weather.js thick): most of its map is cloud. */
export const totalDeck = (tex) => coverMean(tex) > 0.5;
export function cloud3dSlots(body, H, steps, tex = null, off = 0, layers = gpuCloudLayers() && layerState.ok) {
  const c = climateOf(body), b = body && (body.b || body), thick = totalDeck(tex) ? 1 : 0, ice = b && b.type === 'icy' ? 1 : 0;
  // (CLV3: the layered weather's switch, the terrain's meters a height code, the ice world's share, a thick air's one deck; the sheet's and the old deck's fade as they were)
  // (CLV4: the layers' drifts as turns (the map's drift OFF texels over TEX_W, times each level's rate), kept as a fraction in float64 here so the card's float32 holds them to a thousandth of a cell)
  const T = off / 384, fr = (k) => { const x = T * k; return x - Math.floor(x); };
  return [c.base, c.thick, c.towers, c.tau, steps, layers ? volKLayers(H) : volK(H), steps >= CL3.steps.high ? 1 : 0, 0, layers ? 1 : 0, heightCodeM(tex), ice, thick, fr(1), fr(1.25), fr(1.5), fr(2)];
}

/** Whether a world has any cloud for the volume to grow from: a map's clouds, the cumulus or the storm, in an air (a world without air has none; one without clouds draws none). */
export function hasCloud(body, tex) {
  if (!body || !tex) return false;
  const K = cloudsOf(body, tex);
  return !!(K.C || K.cu > 0 || K.storm);
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/**
 * The frame of a world with clouds and no sea (SeaPass.setup's numbers the cloud pass reads, without the sea: its patches, its waves): the eye's east, north and up (the planet's axis for east),
 * the camera and the sun in them and in the map's frame, the air's haze, the sky and the ball's rim. f is render.js ground()'s numbers (body, eyeB, fB, rB, uB, Lb, mt, tex, atmo, skyC, skyA,
 * airD, limb, rimC, cloudOff, CC, air). R the raster ({ focal, scale }).
 */
export function cloudFrame(R, f, F = {}) {
  const { body, eyeB, fB, rB, uB, Lb, tex } = f;
  const Rm = body.R * 1000, eyeLen = Math.hypot(eyeB[0], eyeB[1], eyeB[2]), nE = [eyeB[0] / eyeLen, eyeB[1] / eyeLen, eyeB[2] / eyeLen];
  const H = (eyeLen - body.R) * 1000, [e1, e2, ax] = body.basis;
  // east: the planet's axis across the up (the first map axis where the eye is over a pole)
  let ex = ax[1] * nE[2] - ax[2] * nE[1], ey = ax[2] * nE[0] - ax[0] * nE[2], ez = ax[0] * nE[1] - ax[1] * nE[0], el = Math.hypot(ex, ey, ez);
  if (el < 1e-4) { const d = dot(e1, nE); ex = e1[0] - nE[0] * d; ey = e1[1] - nE[1] * d; ez = e1[2] - nE[2] * d; el = Math.hypot(ex, ey, ez); }
  ex /= el; ey /= el; ez /= el;
  const E = [ex, ey, ez], Nn = [nE[1] * ez - nE[2] * ey, nE[2] * ex - nE[0] * ez, nE[0] * ey - nE[1] * ex];
  const loc = (v) => [dot(v, E), dot(v, Nn), dot(v, nE)], tf = (v) => [dot(v, e1), dot(v, e2), dot(v, ax)];
  F.body = body; F.tex = tex; F.CC = f.CC; F.E = E; F.Nn = Nn; F.nE = nE; F.Et = tf(E); F.Nt = tf(Nn); F.Ut = tf(nE);
  F.cf = loc(fB); F.cr = loc(rB); F.cu = loc(uB); F.L = loc(Lb); F.Lt = tf(Lb);
  F.H = H; F.Rm = Rm; F.rKm = body.R; F.mt = f.mt || 0; F.curve = 1 / (2 * Rm); F.slide = 0;
  F.cloudOff = f.cloudOff || 0; F.skyC = f.skyC; F.skyA = f.skyA || 0;
  F.X = seaFarCtx(body, tex, F.cloudOff, f.CC, f.seaK ?? 1, F.skyC, F.skyA); F.K = F.X.K;
  F.clouds = !!(F.K.C || F.K.cu || F.K.storm);
  const atmo = f.atmo || 0;
  F.atmo = atmo;
  const sk0 = F.L[2] * 2.5 + 0.3;
  F.skyK = F.skyA * (sk0 <= 0 ? 0 : sk0 >= 1 ? 1 : sk0);
  F.beta = atmo ? hazeBeta(atmo) : 0;
  const airD = f.airD || 100, lo = Math.min(airD, 20);
  F.wOrb = smooth(0, 1, (H / 1000 - lo) / (300 - lo)); F.limb = f.limb || null; F.rimC = f.rimC || null;
  F.above = H > 2000; F.sheetK = smooth(0, 1, Math.abs(H - 2000) / 300);
  return F;
}

/** The sea block's slots a cloud pass reads, for a world with no sea (gpu-sea.js packSea's, without the patches): into out (SEA_FLOATS), with the flags' bits of SFLAG. */
export function packCloudBlock(F, view, SH, SFLAG, out, steps, extraFlags = 0) {
  out.fill(0);
  const put = (j, a = 0, b = 0, c = 0, d = 0) => { const k = j * 4; out[k] = a; out[k + 1] = b; out[k + 2] = c; out[k + 3] = d; };
  const flags = (F.above ? SFLAG.ABOVE : 0) | (F.clouds ? SFLAG.CLOUDS : 0) | (F.limb ? SFLAG.LIMB : 0) | (F.rimC ? SFLAG.RIM : 0) | (F.atmo ? SFLAG.ATMO : 0) | extraFlags;
  put(SH.VIEW, view.W, view.H, view.FOCAL, view.FOCAL / (view.scale || 1));
  put(SH.EYE, F.H, F.Rm, F.curve, 0);
  put(SH.CF, ...F.cf); put(SH.CR, ...F.cr); put(SH.CU, ...F.cu);
  put(SH.L, F.L[0], F.L[1], F.L[2], Math.hypot(F.L[0], F.L[1]) || 1);
  put(SH.ET, ...F.Et); put(SH.NT, ...F.Nt); put(SH.UT, ...F.Ut); put(SH.LT, ...F.Lt);
  put(SH.SKY, F.skyC[0], F.skyC[1], F.skyC[2], F.skyA);
  put(SH.SKY2, F.skyK, F.atmo, F.beta, F.sheetK);
  put(SH.FLG, flags, F.wOrb, 0, 0);
  put(SH.LIMB, ...(F.limb || [0, 0, 0]), 0); put(SH.RIM, ...(F.rimC || [0, 0, 0]), 0);
  put(SH.CCOL, F.CC[0], F.CC[1], F.CC[2], flashClock(F.mt)); // (the cloud lightning's clock: card-time.js)
  const [a, b, c, d, e, g, h, i, j, k, l, m, n1, n2, n3, n4] = cloud3dSlots(F.body, F.H, steps, F.tex, F.cloudOff || 0);
  put(SH.CLV, a, b, c, d); put(SH.CLV2, e, g, h, i); put(SH.CLV3, j, k, l, m); put(SH.CLV4, n1, n2, n3, n4);
  return out;
}
