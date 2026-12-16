// The light's shape, in plain functions: the cone of a spot, the reach of a lamp, the terminator of a world, the blink of a
// beacon. Each is smooth (no step, no corner where it ends) so nothing in the picture has a hard line to alias on a 320 x 180
// raster, and each has a GLSL twin (GLSL_LIGHT) so the card computes the same numbers as the processor. Resolution
// independent: every argument is an angle's cosine, a distance or a phase, never a pixel.

const clamp01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x);

/** Hermite smoothstep: 0 at/below a, 1 at/above b, zero slope at both. */
export function smoothstep(a, b, x) { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); }

/**
 * A spot's cone, from the cosine of the angle off its axis (cs): 0 at the outer angle's cosine (co), 1 at the inner's (ci),
 * a smoothstep between, so the beam fades to nothing with no edge (the old ramp was straight, and ended in a corner).
 */
export function coneFalloff(cs, co, ci) { return cs <= co ? 0 : cs >= ci ? 1 : smoothstep(co, ci, cs); }

/**
 * How far a lamp reaches, at distance d (m) from it, for a light of range `range`: close to the inverse square (the core
 * is the share of the range where it is half as bright), windowed by (1 - x^2)^2 so it is exactly 0 at the range with no
 * slope there: no circle where it stops. 1 at the lamp.
 */
export function rangeFalloff(d, range, core = 0.3) {
  const x = d / range;
  if (x >= 1) return 0;
  const w = 1 - x * x, q = x / core;
  return (w * w) / (1 + q * q);
}

/** The sun's share on a surface of cosine lam to it, as the worlds take it (lam * 1.05 + 0.04, held to 0..1), eased in at both ends (a toe and a shoulder 0.3 wide) so the terminator and the noon spot have no corner. */
export function sunSoft(lam) {
  const x = lam * 1.05 + 0.04, T = 0.3;
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  if (x < T) { const s = x / T; return T * s * s * (2 - s); }
  if (x > 1 - T) { const s = (1 - x) / T; return 1 - T * s * s * (2 - s); }
  return x;
}

/**
 * How a lamp's pool lies on the sea (the near sea's pass, sea-draw.js, and its twin on the card, gpu-sea-glsl.js): the lamps are o.lamps' (a racer's underglow and headlamp), lit
 * as the ground lights them (cone, range, and how squarely the surface faces the lamp: render.js ground()); the water takes the pool as light on it, tinted, `k` of the tint
 * in the picture's units for a pool of strength 1 (the sea's own color stays under it: it is added).
 */
export const SEA_LAMP = { tint: [255, 240, 205], k: 0.42, face: 0.3, cone: [0.3125, 0.9375], max: 8 };

/** A blink that eases: 0..1 from a sine's value s (-1..1) by a smoothstep from lo to hi (a hard blink is s > 0). */
export function softOn(s, lo = -0.25, hi = 0.25) { return smoothstep(lo, hi, s); }

/** A 4 x 4 ordered dither (Bayer) offset, -0.5..0.5 of a level, for pixel x, y: laid on a smooth gradient it breaks the bands of an 8-bit ramp into a pattern the eye averages. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export function bayer(x, y) { return (BAYER[((y & 3) << 2) | (x & 3)] + 0.5) / 16 - 0.5; }

/** The same, in GLSL (the card's shaders take it by `${GLSL_LIGHT}` before their own code). */
export const GLSL_LIGHT = `
float lsSmooth(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float lsSoftOn(float s, float lo, float hi) { return lsSmooth(lo, hi, s); }
float lsCone(float cs, float co, float ci) { return cs <= co ? 0.0 : cs >= ci ? 1.0 : lsSmooth(co, ci, cs); }
float lsRange(float d, float range, float core) {
  float x = d / range;
  if (x >= 1.0) return 0.0;
  float w = 1.0 - x * x, q = x / core;
  return (w * w) / (1.0 + q * q);
}
float lsSunSoft(float lam) {
  float x = lam * 1.05 + 0.04, T = 0.3;
  if (x <= 0.0) return 0.0;
  if (x >= 1.0) return 1.0;
  if (x < T) { float s = x / T; return T * s * s * (2.0 - s); }
  if (x > 1.0 - T) { float s = (1.0 - x) / T; return 1.0 - T * s * s * (2.0 - s); }
  return x;
}
`;
