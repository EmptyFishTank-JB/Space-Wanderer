// The giant's one cloud field, in the air (gas giants stage 4): what's pure of it (tested in Node). The field that paints a giant's face from orbit (giantflow.js, run on the
// card by gpu-giant-glsl.js) is also drawn into a map of the ground under you, its color and the height of its cloud tops, and the air's march reads that map
// (gpu-air-glsl.js) for its decks' cover, height and color: what you saw from orbit is what you fly into. The map is three nested squares of a tangent plane (orthographic,
// about an anchor under the eye), fine near and coarse far, each redrawn when you have gone a quarter of its half-width from its anchor or its clouds have drifted a
// texel and a half, a strip a frame (the first time, and after a jump, all at once). Deterministic: a map is a function of its anchor, the field's frame and the giant.
import { packGiant, GIANT_FLOATS, HEAD } from './gpu-giant.js';

export const MAP_SIZE = 384;
export const MAP_LEVELS = 3;
export const MAP_STRIPS = 8;
/** The squares' half-widths (km) for a giant of radius R: 350 km (under 2 km a texel), 2,200 km (11 km), and out to the far horizon (at most 14,000 km). */
export const halfKm = (R) => [350, 2200, Math.min(14000, R * 0.45)];
/** km a texel of level l. */
export const texelKm = (R, l) => (2 * halfKm(R)[l]) / MAP_SIZE;

const norm = (v) => { const n = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / n, v[1] / n, v[2] / n]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** The plane about an anchor (body-fixed, any length): { a (unit), e (east), n (north) }. */
export function mapBasis(anchor) {
  const a = norm(anchor);
  let e = cross([0, 0, 1], a);
  if (Math.hypot(e[0], e[1], e[2]) < 1e-3) e = cross([0, 1, 0], a);
  e = norm(e);
  return { a, e, n: cross(a, e) };
}

/**
 * How stale level l is: over 1 it wants redrawing. built: { anchor (unit), wt, key } or null (Infinity). eye: unit, body-fixed; wt: the field's weather time; key: the giant.
 * The move: a quarter of the half-width; the drift: the winds (taken as 100 m/s) across a texel and a half. Over 4 (a jump, another giant) it is drawn at once.
 */
export function staleness(built, eye, wt, key, R, l) {
  if (!built || built.key !== key) return Infinity;
  const half = halfKm(R)[l], a = built.anchor;
  const move = R * Math.hypot(eye[0] - a[0], eye[1] - a[1], eye[2] - a[2]) / (half * 0.25);
  const drift = (Math.abs(wt - built.wt) * 0.1) / (texelKm(R, l) * 1.5);
  return Math.max(move, drift);
}

/**
 * The field's frame as the map's shader reads it: gpu-giant.js's block (packGiant), with no view (no eye, no screen: the relief's octaves as fine as a map texel, the
 * frame's lightning left out). flow: { GF, FR, tex } (render.js giantAir); R: the giant's radius (km). Into out (GIANT_FLOATS).
 */
export function packMapBlock(flow, R, out = new Float32Array(GIANT_FLOATS)) {
  const S = {
    flow, rad: R, oo: R * R * 1e6, ocf: 0, ocr: 0, ocu: 0, c2: 0, T0: [1, 0, 0], T1: [0, 1, 0], T2: [0, 0, 1], Ld: [0, 0, 1], tex: flow.tex, storms: [],
  };
  packGiant({ S, box: [0, 0, 0, 0] }, { W: 320, H: 180, FOCAL: 200, scale: 1, cam: { f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] } }, out);
  out[HEAD.FLD * 4 + 3] = 1;
  return out;
}

const lum = (c) => (c[0] * 0.3 + c[1] * 0.5 + c[2] * 0.2) / 255;
/** The map's own numbers for a level: [a, half], [e, R], [n, texel], [size, lumDeck, lumEdge, 0]. W: the giant's weather (its deck's and edge's colors, for its bright zones). */
export function packLevel(basis, R, l, W, out = new Float32Array(16)) {
  const H = halfKm(R)[l];
  out.set([...basis.a, H, ...basis.e, R, ...basis.n, texelKm(R, l), MAP_SIZE, lum(W.deck), lum(W.edge), 0]);
  return out;
}
