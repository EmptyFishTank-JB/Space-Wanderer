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

/**
 * The gloss on a hull's glass (the canopy, drawn as one opaque, tinted patch a face, kind 'glass': render.js model(), gpu-models-glsl.js): a sun glint, Blinn-Phong, and a faint sky rim.
 *   glint  k * sun * sunSoft(n.L) * (n.H)^power, H the half vector of the sun L and the view V (both unit, from the face to the star and to the eye): peaks where the face mirrors the star to the eye, falls to nothing
 *          within a few degrees of it (power 48: half at about 10 degrees), and is feathered by sunSoft at the terminator, so a face turned from the star has none and nothing has an edge. Added in the picture's units (0..255) in `tint`.
 *   rim    rim * env * (1 - n.V)^rimPower, in rimTint: what a pane gives back of the sky at a graze, so glass on the night side still reads as glass. env is the surroundings' light, as the glass has it.
 * Angles and unit vectors only, never a pixel: the same at any render scale. GLSL_GLASS is the twin the card's shader takes (gpu-models-glsl.js), built from these numbers.
 */
export const GLASS_SPEC = { k: 0.42, power: 48, tint: [255, 248, 232], rim: 0.1, rimPower: 3, rimTint: [150, 195, 235] };

/** The glint's strength (0..k) on a face of normal n, the sun at L (unit, to the star), the eye at V (unit, to the eye), the star's share `sun`. */
export function glassGlint(n, L, V, sun = 1) {
  const hx = L[0] + V[0], hy = L[1] + V[1], hz = L[2] + V[2], hl = Math.hypot(hx, hy, hz);
  if (hl < 1e-6) return 0;
  const nh = (n[0] * hx + n[1] * hy + n[2] * hz) / hl;
  if (nh <= 0) return 0;
  return GLASS_SPEC.k * sun * sunSoft(n[0] * L[0] + n[1] * L[1] + n[2] * L[2]) * Math.pow(Math.min(1, nh), GLASS_SPEC.power);
}
/** The rim's strength (0..rim) of a face of normal n seen from V, in the light `env` (1: as in the open). */
export function glassRim(n, V, env = 1) {
  const nv = Math.min(1, Math.max(0, n[0] * V[0] + n[1] * V[1] + n[2] * V[2]));
  return GLASS_SPEC.rim * env * Math.pow(1 - nv, GLASS_SPEC.rimPower);
}
/** What the gloss adds to a glass face's color ([r, g, b], picture units, to be added to the lit glass and clamped by the raster). */
export function glassGloss(n, L, V, sun = 1, env = 1) {
  const g = glassGlint(n, L, V, sun), r = glassRim(n, V, env), T = GLASS_SPEC.tint, R = GLASS_SPEC.rimTint;
  return [T[0] * g + R[0] * r, T[1] * g + R[1] * r, T[2] * g + R[2] * r];
}

const gf = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
const gv = (c) => `vec3(${c.map(gf).join(', ')})`;
/** The same, in GLSL: lsGlassGloss(n, L, V, sun, env), after GLSL_LIGHT (it takes lsSunSoft). */
export const GLSL_GLASS = `
#define GS_K ${gf(GLASS_SPEC.k)}
#define GS_POWER ${gf(GLASS_SPEC.power)}
#define GS_TINT ${gv(GLASS_SPEC.tint)}
#define GS_RIM ${gf(GLASS_SPEC.rim)}
#define GS_RIM_POWER ${gf(GLASS_SPEC.rimPower)}
#define GS_RIM_TINT ${gv(GLASS_SPEC.rimTint)}
vec3 lsGlassGloss(vec3 n, vec3 L, vec3 V, float sun, float env) {
  vec3 h = L + V;
  float hl = length(h), g = 0.0;
  if (hl >= 1e-6) {
    float nh = dot(n, h) / hl;
    if (nh > 0.0) g = GS_K * sun * lsSunSoft(dot(n, L)) * pow(min(1.0, nh), GS_POWER);
  }
  float r = GS_RIM * env * pow(1.0 - clamp(dot(n, V), 0.0, 1.0), GS_RIM_POWER);
  return GS_TINT * g + GS_RIM_TINT * r;
}
`;
