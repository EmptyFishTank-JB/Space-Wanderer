// How a world chooses its landforms (terrain version 3, docs/terrain/landforms-plan.md section 3): one record a world, worked out from what the body already has (type, radius, gravity, temperature,
// atmosphere, volcanism) and its seed. Stage 1 uses the ridged ranges' and fault scarps' numbers, the relief ceiling and `drama`; the rest (liquid, wind, craters) is here for the later stages. Pure.
import { strHash } from '../render/gfx.js';
import { seed128, layerKey } from './seed.js';
import { TAG, RIDGE_K, RIDGE_EPS, RANGE_HI, RANGE_LO, RIDGE_GAIN, gnoise } from './landforms.js';

const G0 = 9.81;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/** Sol's own id, hashed (world3d.js systemScene keeps it as body.texSeed). */
export const SOL_HASH = strHash('real:sol');
export const isSol = (body) => body.texSeed === SOL_HASH;

/** A world's 128-bit seed for version 3's ground: from the galaxy's seed, the system and the body (world3d.js systemScene's body.sysKey). */
export const seedOf = (body) => (body._s128 ??= seed128(body.sysKey ?? `${body.texSeed}:${body.id}:${body.seed}`));
/** A share 0..1 of the world's seed's word k. */
const share = (body, k, n) => ((seedOf(body)[k] >>> n) & 0xffff) / 65536;
/**
 * How dramatic a world's generated ground is (the owner, 2026-12-22): 1 = true to life. Earth exactly 1; Sol's other bodies 1.3 to 1.6 (their famous features are a later stage, authored at their
 * true places); generated worlds 1.6 to 2.2. Drama is how often and how steep the ridges and scarps are, never the relief ceiling.
 */
export function dramaOf(body) {
  const t = share(body, 3, 0);
  if (isSol(body)) return body.b && body.b.id === 'earth' ? 1 : 1.3 + 0.3 * t;
  return 1.6 + 0.6 * t;
}

/** The most a range may stand over its base (km): about min(9 km x 9.81 / g, 0.007 R, 22 km), times 0.6 for ice. */
export function ceilingKm(body) {
  const g = body.g > 0 ? body.g : 1;
  return Math.min((9 * G0) / g, 0.007 * body.R, 22) * (body.type === 'icy' || (body.b && body.b.type === 'icy') ? 0.6 : 1);
}

/** Earth's ranges (drama 1), tuned to real hillslopes (tests/terrain-v3.test.mjs holds them). */
export const EARTH = { hurst: 0.92, q: 0.3, bump: 2.3, kd: 0.025 };
/** Every layer's key by octave, worked once a world. */
function keysOf(s) {
  const out = [];
  for (const tag of Object.values(TAG)) { out[tag] = []; for (let e = 3; e <= 19; e++) out[tag][e] = layerKey(s, tag, e); }
  return out;
}
const tails = new Map();
/** The mean of the ridged sum (over its weights) for a shape: what stands in for the octaves a coarse grid drops. Measured here over a fixed set of points, kept by shape. */
export function tailOf(q, stp, bump, kd) {
  const k = `${q}:${stp}:${bump}:${kd}`;
  let v = tails.get(k);
  if (v !== undefined) return v;
  const D = [0, 0, 0];
  let tot = 0, s = 9;
  const rnd = () => (((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296) * 3e6);
  for (let i = 0; i < 600; i++) {
    const x = rnd(), y = rnd(), z = rnd();
    let w = 1, amp = 1, norm = 0, sum = 0, damp = 1, dx = 0, dy = 0, dz = 0;
    for (let e = RANGE_HI; e >= RANGE_LO; e--, amp *= stp) {
      const a = e === 12 || e === 13 ? amp * bump : amp, g = gnoise(x, y, z, e, 77 + e, D), r0 = Math.max(0, 1 - RIDGE_K * (Math.sqrt(g * g + RIDGE_EPS * RIDGE_EPS) - RIDGE_EPS)), r = r0 * (1 - q + q * r0);
      sum += a * r * w * damp; norm += a; w = Math.min(1, r * w * RIDGE_GAIN);
      dx += D[0]; dy += D[1]; dz += D[2]; damp = 1 / (1 + kd * 0.67 * (dx * dx + dy * dy + dz * dz)); // (two of the three axes lie along the ground)
    }
    tot += sum / norm;
  }
  tails.set(k, (v = tot / 600));
  return v;
}
/** The record for one world (made once; kept on the body). */
export function geologyOf(body) {
  if (body._geo) return body._geo;
  const b = body.b || {}, type = b.type || body.type, air = b.atmosphere || body.atmosphere, tempK = b.tempK || body.tempK || 0, drama = dramaOf(body), extra = drama - 1;
  const airless = !air || air === 'none' || air === 'trace', thick = air === 'thick';
  const ceil = ceilingKm(body), icy = type === 'icy';
  const activity = clamp((b.volcanism ? 0.55 : 0.2) + Math.min(0.45, (body.R || 3000) / 14000), 0, 1);
  const craters = airless ? (activity < 0.6 ? 1 : 0.6) : thick ? 0.05 : 0.4;
  const liquid = type === 'earth_like' ? 'water' : icy && thick && tempK > 85 && tempK < 100 ? 'methane' : !airless && !thick && type === 'rocky' && share(body, 3, 16) < 0.5 ? 'past water' : 'none';
  // (metres: the ranges' height over their base, the scarps' step and half width, the detail's amplitude at 8 km)
  const rangeM = Math.min(ceil * 0.6, (icy ? 2.9 : 3.9) + 3 * extra) * 1000; // (Earth up to 3.9 km over the base, a generated world up to 6.6 km)
  const scarpM = Math.min(ceil * 100, 520 + 330 * extra), scarpW = Math.max(40, 230 - 150 * extra);
  const G = body._geo = {
    seed: seedOf(body)[2] % 1000000, s128: seedOf(body).slice(), drama, ceilingKm: ceil, activity, craterDensity: craters, liquid, airless, // (seed: the dry worlds' broad fbm's, gfx.js; s128: every noise layer's)
    rangeM, // the ridged ranges' height
    beltWidth: clamp((0.09 + 0.1 * extra) * (airless ? 0.7 : 1), 0.07, 0.22), // how often: the share of the belt noise a range takes
    scarpM, scarpW, scarpT: 0.2 - 0.14 * extra, // the scarp's step (m), half width (m), and the mask's threshold (lower: more of them)
    detailM: Math.min(90 + 60 * extra, ceil * 22) * (airless ? 0.8 : 1), // the rolling detail's amplitude at the 8 km octave
    // (the ranges' shape: Earth as real ranges measure, docs/terrain/stage1; more drama, rougher and sharper)
    hurst: Math.max(0.75, EARTH.hurst - 0.08 * extra), // (lower: more relief in the fine octaves, so steeper)
    q: Math.min(1, EARTH.q + 0.5 * extra), // (the ridge's profile: 0 straight flanks, 1 squared, sharp)
    bump: EARTH.bump - 0.3 * extra, // (the 4 and 8 km octaves' weight)
    kd: EARTH.kd, // (damping where the coarser octaves are steep)
  };
  Object.assign(G, b.geology); // (a hand-made world's own numbers over the generated: src/space/authored.js)
  G.stp = Math.fround(2 ** -G.hurst);
  G.keys = keysOf(G.s128);
  G.tail = Math.fround(tailOf(G.q, G.stp, G.bump, G.kd));
  return G;
}
/** How far over (and under) the sea's level a version 3 world's ground can stand (km): for culling and the camera's bounds. */
const bounds = [];
/** Another stage's share of the bounds (km), worked from the body: stage 4's volcanoes (terrain3.js). */
export const addBound = (f) => { bounds.push(f); };
export const boundKm = (body) => { const G = geologyOf(body); return 1.2 * (body.relief || 0) + (1.25 * G.rangeM + G.scarpM + 2 * G.detailM) / 1000 + 0.5 + (G.airless ? 0 : 1) + bounds.reduce((s, f) => s + f(body), 0); }; // (1 km: stage 3's mesas, scarps and dunes)
