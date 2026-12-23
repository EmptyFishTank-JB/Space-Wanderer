// Continuum's jump on the graphics card, the pure part: the sky the trip flies through, packed once for the card, and the
// numbers a frame hands it. The trip's stars are the real ones: every star of the sky left behind and of the sky ahead
// (render/sky.js: the catalog's at their real places and brightness, the generated galaxy's near ones), each by its place in
// the galaxy (ly) and its absolute magnitude, so the card works out from the camera's place on the line between the two
// systems where each is and how bright, with parallax by its true distance. At the trip's ends the card's sky is the one the
// processor's raster draws (render.js drawSky's pixels and weights), so the jump leaves and arrives with no cut; between, the
// stars move continuously, stream past as short streaks, and the star ahead brightens in its real color.
//
// What goes up: a star 32 bytes (place from the source star, absolute magnitude, color, flags) and a band point 32 bytes (its
// direction in the galaxy's frame, alpha, color, which sky) at the trip's start, and once more when the destination's sky is
// made. A frame sends only uniforms: the camera's place and axes, the two stars it leaves and approaches (worked out here in
// doubles, as they come within a light-minute of the camera), the weights. No per-star work on the processor a frame.
// tests/continuum.test.mjs checks the mirror functions here against render/sky.js; src/flight/gpu-jump-glsl.js is the card's.
import { toGalaxy, travelK, KM_PER_LY } from './continuum.js';
import { absMagOf } from '../render/sky.js';
import { hash, hex } from '../render/gfx.js';

/** A star of the field: x, y, z (ly from the source star, the galaxy's frame), M (absolute magnitude), r, g, b (0-255), flags (spare). */
export const STAR_FLOATS = 8;
/** A band point: its direction (the galaxy's frame), alpha, r, g, b, which sky (0 the one left, 1 the one ahead), spare. */
export const BAND_FLOATS = 8;
export const MAG_LIMIT = 6.2;
const PC10 = 32.6156;
/** How long a star's streak is, in the trip's time (s): the shutter. */
export const STREAK_S = 0.14;
/** The glow's growth past this magnitude (a star brighter than any in a sky: one the trip passes close, the one ahead near the end). */
export const GLOW_FROM = -2;
/** Pixels nearer than this (1 / m) are the cockpit, your own ship: the trip's fade leaves them alone. */
export const IZ_FAR = 1 / 400;

/** A star's apparent magnitude at d ly. */
export const apparentMag = (M, d) => M + 5 * Math.log10(Math.max(d, 1e-12) / PC10);
/** Its alpha, as render.js skyPoints has it. */
export const starAlpha = (m) => Math.min(1, Math.max(0, 0.25 + (MAG_LIMIT - m) / 5));
/**
 * Whether (how much) a star past the sky's limit shows: at the trip's ends the raster's hard cut at magnitude 6.2 (so the
 * card's sky is the raster's), between them a soft edge 0.3 magnitudes either side of it, so a star crossing the limit as the
 * trip brings it nearer fades in rather than popping.
 */
export function limitFade(m, k) {
  const w = 0.3 * Math.sin(Math.PI * Math.min(1, Math.max(0, k)));
  if (w < 1e-3) return m <= MAG_LIMIT ? 1 : 0;
  const t = Math.min(1, Math.max(0, (MAG_LIMIT + w - m) / (2 * w)));
  return t * t * (3 - 2 * t);
}
/** The camera's place at trip share k, ly from the source star in the galaxy's frame: from the ship's place in the system left to its drop-out point in the one ahead. */
export function camAt(v, k) {
  const D = [v.to[0] - v.from[0], v.to[1] - v.from[1], v.to[2] - v.from[2]], a = v.startOff, b = v.endOff;
  return [a[0] + k * (D[0] + b[0] - a[0]), a[1] + k * (D[1] + b[1] - a[1]), a[2] + k * (D[2] + b[2] - a[2])];
}
/** A star's direction (unit, the galaxy's frame) and distance (ly) from the camera at k: p its place, ly from the source star. */
export function starFrom(v, p, k) {
  const c = camAt(v, k), d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], r = Math.hypot(d[0], d[1], d[2]) || 1e-12;
  return { d: [d[0] / r, d[1] / r, d[2] / r], r };
}
/**
 * The two stars of the trip itself, in doubles: the one left (place 0) and the one ahead (to - from), their directions in the
 * galaxy's frame and magnitudes from the camera at k. Near either end the camera is light-minutes from one of them; the card's
 * floats would lose it, so these two go up as uniforms.
 */
export function endStars(v, k) {
  const c = camAt(v, k), D = [v.to[0] - v.from[0], v.to[1] - v.from[1], v.to[2] - v.from[2]];
  const one = (p, M) => { const d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]], r = Math.hypot(d[0], d[1], d[2]) || 1e-15; return { d: d.map((x) => x / r), r, m: apparentMag(M, r) }; };
  return { from: one([0, 0, 0], v.fromM), to: one(D, v.toM) };
}
/** A direction projected (the picture's pixel, as render.js put() floors it), or null behind the camera. cam: { f, r, u } in the same frame; view { W, H, FOCAL }. */
export function project(d, cam, view) {
  const z = d[0] * cam.f[0] + d[1] * cam.f[1] + d[2] * cam.f[2];
  if (z < 0.05) return null;
  return [Math.floor(view.W / 2 + (view.FOCAL * (d[0] * cam.r[0] + d[1] * cam.r[1] + d[2] * cam.r[2])) / z), Math.floor(view.H / 2 - (view.FOCAL * (d[0] * cam.u[0] + d[1] * cam.u[1] + d[2] * cam.u[2])) / z)];
}

/** render.js skyPoints' faint field: 900 points fixed in a system's own frame, as bright as the galaxy's light round it (made once: the same for every sky but its brightness). */
let FIELD_PTS = null;
function fieldPoints() {
  if (FIELD_PTS) return FIELD_PTS;
  const TAU = Math.PI * 2;
  FIELD_PTS = [];
  for (let i = 0; i < 900; i++) {
    const az = hash(i, 6, 404) * TAU, el = Math.asin(hash(i, 7, 404) * 2 - 1);
    FIELD_PTS.push({ d: [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)], a: 0.08 + hash(i, 8, 404) * 0.25, c: [200, 200, 220] });
  }
  return FIELD_PTS;
}

/** A field job's slice (ms): it yields once it has worked this long. */
export const FIELD_SLICE_MS = 0.35;
const clockMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
let fieldN = 0;
/**
 * The trip's sky for the card, as a job (a generator yielding every FIELD_SLICE_MS; run a slice a frame by the pilot while the trip
 * goes): returns { stars (Float32Array, STAR_FLOATS each), nStars, band (BAND_FLOATS each), nBand, version, fromM, toM, fromC, toC,
 * full }. fromSky and toSky: render/sky.js skies (toSky null until the destination's is made: the stars only it has are then too faint
 * to see from where the trip starts; full false); from, to: the two systems (getSystem's: id, pos, frame). The two systems' own stars
 * are left out of the list (they go up as uniforms: endStars).
 */
export function* jumpFieldJob(seed, space, from, fromSky, to, toSky) {
  let t0 = clockMs();
  const tick = () => clockMs() - t0 > FIELD_SLICE_MS;
  const skip = new Set([from.id, to.id]), seen = new Map();
  for (const sky of [fromSky, toSky]) if (sky) for (const s of sky.stars) if (s.p && Number.isFinite(s.M) && !skip.has(s.id) && !seen.has(s.id)) seen.set(s.id, s);
  const stars = new Float32Array(Math.max(1, seen.size) * STAR_FLOATS), O = from.pos;
  let i = 0;
  for (const s of seen.values()) {
    const o = i * STAR_FLOATS;
    stars[o] = s.p[0] - O[0]; stars[o + 1] = s.p[1] - O[1]; stars[o + 2] = s.p[2] - O[2]; stars[o + 3] = s.M;
    stars[o + 4] = s.c[0]; stars[o + 5] = s.c[1]; stars[o + 6] = s.c[2]; stars[o + 7] = s.pulsar ? 1 : 0;
    i++;
  }
  if (tick()) { yield; t0 = clockMs(); }
  const FP = fieldPoints(), parts = [[0, fromSky, from], [1, toSky, to]].filter(([, sky]) => sky && sky.band);
  const nBand = parts.reduce((n, [, sky]) => n + sky.band.points.length + FP.length, 0), band = new Float32Array(Math.max(1, nBand) * BAND_FLOATS);
  let j = 0, nBand0 = 0;
  for (const [which, sky, sys] of parts) {
    const put = (d, a, c) => { const g = toGalaxy(sys, d), o = j * BAND_FLOATS; band[o] = g[0]; band[o + 1] = g[1]; band[o + 2] = g[2]; band[o + 3] = a; band[o + 4] = c[0]; band[o + 5] = c[1]; band[o + 6] = c[2]; band[o + 7] = which; j++; };
    for (const b of sky.band.points) { put(b.d, b.a, b.c); if (tick()) { yield; t0 = clockMs(); } }
    const fk = sky.band.field;
    for (const b of FP) { put(b.d, b.a * fk, b.c); if (tick()) { yield; t0 = clockMs(); } }
    if (which === 0) nBand0 = j;
  }
  const A = absMagOf(seed, from, space), B = absMagOf(seed, to, space);
  return { stars, nStars: seen.size, band, nBand, nBand0, version: ++fieldN, fromId: from.id, toId: to.id, fromM: A.M, toM: B.M, fromC: A.c, toC: B.c, full: !!toSky };
}
/** A field with no stars in it yet, only the two systems' own (the trip's first frames, while its job runs). */
export function emptyField(seed, space, from, to) {
  const A = absMagOf(seed, from, space), B = absMagOf(seed, to, space);
  return { stars: new Float32Array(STAR_FLOATS), nStars: 0, band: new Float32Array(BAND_FLOATS), nBand: 0, nBand0: 0, version: ++fieldN, fromId: from.id, toId: to.id, fromM: A.M, toM: B.M, fromC: A.c, toC: B.c, full: false, empty: true };
}
/** jumpFieldJob made whole, at once (the tests, the screenshots' set-ups). */
export function jumpField(seed, space, from, fromSky, to, toSky) {
  const g = jumpFieldJob(seed, space, from, fromSky, to, toSky);
  let r = g.next();
  while (!r.done) r = g.next();
  return r.value;
}

/** The tunnel's tint: the color of the star ahead (its class's), as the old tunnel had it. */
export const tintOf = (space, cls) => hex((cls && space.starClasses[cls] && space.starClasses[cls].color) || '#cfe0ff');

/**
 * A frame's numbers for the card. jv: continuum.js jumpView's; field: jumpField's; cam: the camera's axes in the live
 * system's frame; dust: the streaks' travel so far. Returns the uniforms in plain arrays: the camera's place and axes in the
 * galaxy's frame, the place a streak's tail was at, the two end stars, the weights.
 */
export function jumpUniforms(jv, field, cam, extra = {}) {
  const v = { from: jv.from, to: jv.to, startOff: jv.startOff, endOff: jv.endOff, fromM: field.fromM, toM: field.toM };
  const k = jv.k, kTail = Math.max(0, k - (jv.rate || 0) * STREAK_S);
  const sys = jv.sys;
  const g = (d) => toGalaxy(sys, d);
  const E = endStars(v, k);
  const D = [v.to[0] - v.from[0], v.to[1] - v.from[1], v.to[2] - v.from[2]], dl = Math.hypot(D[0], D[1], D[2]) || 1;
  return {
    k, kTail, cam: camAt(v, k), camTail: camAt(v, kTail), f: g(cam.f), r: g(cam.r), u: g(cam.u),
    fromStar: [...E.from.d, E.from.m], toStar: [...E.to.d, E.to.m], fromC: field.fromC, toC: field.toC,
    sceneK: jv.sceneK, speed: Math.min(1, (jv.rate || 0) / 0.1875), travel: D.map((x) => x / dl), bandW: k, ...extra,
  };
}
export { travelK, KM_PER_LY };
