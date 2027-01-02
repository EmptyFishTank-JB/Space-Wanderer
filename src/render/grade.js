// Color grading by place and mood (graphics setting COLOR GRADING: off / subtle / full; card only, the processor's picture is left as it was). One pass of the card's frame
// (src/render/gpu/compose-gl.js FS.grade, run by src/flight/render-post.js gpuTail after the tone curve and before the palette, the dither and the film look) turns the picture's
// colors by a grade: white balance, a contrast curve, a shadow tint, midtones and highlights by channel (lift, gamma and gain), saturation. The grades are data, one per context
// (GRADES below: deep space, inside the ice giant and Mavis 1102 and deeper in them, a sunset on a world with air, its night side, under water and deeper, the station interiors by
// type, Continuum's jump, and a combat alert laid over whatever else), mixed by how much each context holds (gradeTarget: src/flight/grade-context.js works the contexts out from
// the scene) and eased over time (GradeMix), so walking out of a hall or diving under the waves turns the colors over a second or so, never at a cut.
//
// Every step keeps black black (a multiplier, a curve through 0, a tint that is 0 at black and at white): space stays black and the stars are still points of light. A grade at its
// neutral is no pass at all (gradeUniform returns null): with the setting OFF the picture is the same to the byte. The pass also carries the eye's exposure (hdr-look.js) where the
// float frame's boundary cannot (a walk's interior laid over the view after it; a byte frame): see gradeRgb's `e`.
// Pure and importable in Node: gradeRgb is the shader's twin, for the tests.

/**
 * A grade: temp (the white balance, -1 cool to +1 warm), tint (-1 green to +1 magenta), sat (saturation, 1 as drawn), contrast (an S round the middle gray, 1 as drawn), shadows
 * (a tint added to the dark tones, 0 at black and white, peaking at a third), mids (by channel: the midtones' gamma, over 1 brighter), highs (by channel: the gain, the brights).
 */
export const NEUTRAL = { temp: 0, tint: 0, sat: 1, contrast: 1, shadows: [0, 0, 0], mids: [1, 1, 1], highs: [1, 1, 1] };

/** The grades by context (the art direction: tune these). */
export const GRADES = {
  // deep space: neutral, slightly cool, a touch of contrast
  space: { temp: -0.12, tint: 0, sat: 0.98, contrast: 1.04, shadows: [-0.004, 0, 0.012], mids: [1, 1, 1], highs: [0.99, 1, 1.01] },
  // inside the ice giant: cold cyan, losing its color the deeper you go
  iceGiant: { temp: -0.45, tint: -0.1, sat: 0.84, contrast: 0.98, shadows: [-0.01, 0.01, 0.03], mids: [0.97, 1, 1.03], highs: [0.96, 1, 1.03] },
  iceGiantDeep: { temp: -0.7, tint: -0.15, sat: 0.55, contrast: 0.93, shadows: [-0.015, 0.015, 0.035], mids: [0.94, 1, 1.04], highs: [0.92, 0.98, 1.02] },
  // inside Mavis 1102: warm amber, deeper and richer further down
  mavis: { temp: 0.5, tint: 0.05, sat: 1.06, contrast: 1.05, shadows: [0.02, 0.005, -0.015], mids: [1.04, 1, 0.94], highs: [1.03, 0.99, 0.9] },
  mavisDeep: { temp: 0.75, tint: 0.08, sat: 0.95, contrast: 1.0, shadows: [0.03, 0.008, -0.02], mids: [1.06, 0.99, 0.9], highs: [1.04, 0.97, 0.84] },
  // any other gas giant's air: the warm grade, lighter
  giantWarm: { temp: 0.25, tint: 0.02, sat: 1.02, contrast: 1.03, shadows: [0.01, 0.003, -0.008], mids: [1.02, 1, 0.97], highs: [1.01, 1, 0.95] },
  // the star low on a world with air: warm brights, a little violet in the shadows
  sunset: { temp: 0.45, tint: 0.08, sat: 1.08, contrast: 1.06, shadows: [0.01, -0.004, 0.012], mids: [1.04, 1, 0.95], highs: [1.04, 0.99, 0.92] },
  // the night side near a world: blue shadows, less color (the eye's rods)
  night: { temp: -0.35, tint: 0.02, sat: 0.8, contrast: 1.03, shadows: [-0.01, 0, 0.035], mids: [0.97, 0.99, 1.04], highs: [0.97, 0.99, 1.03] },
  // under water: green-blue, the reds gone first, grayer deeper
  underwater: { temp: -0.4, tint: -0.25, sat: 0.9, contrast: 0.95, shadows: [-0.015, 0.015, 0.02], mids: [0.95, 1.02, 1.02], highs: [0.92, 1, 0.99] },
  underwaterDeep: { temp: -0.7, tint: -0.2, sat: 0.6, contrast: 0.9, shadows: [-0.02, 0.01, 0.03], mids: [0.9, 1, 1.04], highs: [0.85, 0.97, 1] },
  // Continuum's jump: punchier, a violet cast
  jump: { temp: -0.15, tint: 0.12, sat: 1.15, contrast: 1.12, shadows: [0.004, -0.004, 0.02], mids: [1, 1, 1.02], highs: [1.02, 1, 1.03] },
  // a combat alert, laid over whatever else holds (its weight is the alert's, halved: subtle)
  alert: { temp: 0.1, tint: 0.05, sat: 0.95, contrast: 1.06, shadows: [0.012, -0.004, -0.004], mids: [1.02, 0.99, 0.98], highs: [1.04, 0.98, 0.97] },
  // the interiors you walk, by type (src/walk: the place's kind)
  walkShip: { temp: -0.08, tint: -0.03, sat: 0.96, contrast: 1.04, shadows: [-0.005, 0.004, 0.01], mids: [1, 1, 1.01], highs: [1, 1, 1] },
  walkStation: { temp: -0.15, tint: -0.12, sat: 0.9, contrast: 1.06, shadows: [-0.008, 0.008, 0.004], mids: [0.99, 1.01, 1], highs: [0.99, 1.01, 1] },
  walkAerostat: { temp: 0.35, tint: 0.04, sat: 1.04, contrast: 1.03, shadows: [0.012, 0.004, -0.01], mids: [1.03, 1, 0.96], highs: [1.03, 1, 0.95] },
  walkCarrier: { temp: -0.25, tint: 0, sat: 0.82, contrast: 1.1, shadows: [-0.006, 0, 0.02], mids: [0.98, 0.99, 1.02], highs: [0.98, 0.99, 1.02] },
  walkUndersea: { temp: -0.3, tint: -0.18, sat: 0.92, contrast: 1, shadows: [-0.012, 0.012, 0.016], mids: [0.96, 1.01, 1.02], highs: [0.95, 1, 1] },
};
/** The walk's places (src/walk, walk.place) to their interior grade: the ship, a station's concourse, an aerostat's promenade, the carrier's Keel Gallery, the moon pool. */
export const WALK_GRADES = { ship: 'walkShip', concourse: 'walkStation', promenade: 'walkAerostat', keel: 'walkCarrier', moonpool: 'walkUndersea' };
export const walkGrade = (place) => {
  if (!place) return null;
  for (const [k, g] of Object.entries(WALK_GRADES)) if (place === k || place.startsWith(k)) return g;
  return 'walkShip';
};
/** The COLOR GRADING setting's values to strengths. */
export const GRADE_STRENGTH = { 0: 0, 1: 0.55, 2: 1 };

// ── a grade as a vector, to mix and ease ──
/** A grade as 13 numbers: temp, tint, sat, contrast, shadows rgb, mids rgb, highs rgb. */
export const toVec = (g) => [g.temp, g.tint, g.sat, g.contrast, ...g.shadows, ...g.mids, ...g.highs];
export const fromVec = (v) => ({ temp: v[0], tint: v[1], sat: v[2], contrast: v[3], shadows: v.slice(4, 7), mids: v.slice(7, 10), highs: v.slice(10, 13) });
const N0 = toVec(NEUTRAL);
const VEC = Object.fromEntries(Object.entries(GRADES).map(([k, g]) => [k, toVec(g)]));
const lerpV = (a, b, t) => (t >= 1 ? b.slice() : a.map((x, i) => x + (b[i] - x) * t));
const clamp01 = (x) => Math.min(1, Math.max(0, x));

/**
 * The contexts' weights (grade-context.js gradeState's) to the grade they ask for, as a vector. Layered in order, each over what is under it by its weight: deep space under all,
 * then the night side, the sunset, a giant's air, the water, an interior, the jump; the alert laid on last as a share of its own difference from neutral (so it tints whatever
 * holds). s: { night, sunset, giant: { kind: 'ice' | 'mavis' | 'warm', k, deep }, under: { k, deep }, walk (a place, or null), jump, alert }, every weight 0..1.
 */
export function gradeTarget(s = {}) {
  let v = VEC.space.slice();
  const over = (g, w) => { if (w > 0) v = lerpV(v, g, clamp01(w)); };
  over(VEC.night, s.night || 0);
  over(VEC.sunset, s.sunset || 0);
  if (s.giant && s.giant.k > 0) {
    const [a, b] = s.giant.kind === 'ice' ? ['iceGiant', 'iceGiantDeep'] : s.giant.kind === 'mavis' ? ['mavis', 'mavisDeep'] : ['giantWarm', 'giantWarm'];
    over(lerpV(VEC[a], VEC[b], clamp01(s.giant.deep || 0)), s.giant.k);
  }
  if (s.under && s.under.k > 0) over(lerpV(VEC.underwater, VEC.underwaterDeep, clamp01(s.under.deep || 0)), s.under.k);
  const wg = walkGrade(s.walk);
  if (wg) over(VEC[wg], 1);
  over(VEC.jump, s.jump || 0);
  const a = clamp01(s.alert || 0) * 0.5;
  if (a > 0) v = v.map((x, i) => x + (VEC.alert[i] - N0[i]) * a);
  return v;
}

/**
 * The grade eased over time: each frame toward its target with a time constant of `tau` seconds, snapped to it after a gap (a pause, a menu, a scene loaded) or at the first.
 * The clock is the page's (a still clock holds it).
 */
export class GradeMix {
  constructor(tau = 1.2, gap = 1) { this.tau = tau; this.gap = gap; this.v = null; this.t = null; this.snapNext = false; }
  /** The grade now for target vector `to` at time `now` (ms). */
  step(to, now) {
    const dt = this.t == null ? Infinity : (now - this.t) / 1000;
    this.t = now;
    if (!this.v || this.snapNext || !(dt >= 0) || dt > this.gap) { this.v = to.slice(); this.snapNext = false; return this.v; }
    const a = 1 - Math.exp(-dt / this.tau);
    for (let i = 0; i < to.length; i++) this.v[i] += (to[i] - this.v[i]) * a;
    return this.v;
  }
  snap() { this.snapNext = true; }
}
/** The one grade mix both frame ends share (render-post.js, grade-end.js): one easing whichever ends the picture. */
export const GRADE_MIX = new GradeMix();

const LUMA = [0.2126, 0.7152, 0.0722];
/** The white balance's channel multipliers (linear light) for temp and tint, their luminance 1. */
export function whiteBalance(temp, tint) {
  const m = [Math.exp(0.2 * temp), Math.exp(-0.12 * tint), Math.exp(-0.2 * temp)], y = m[0] * LUMA[0] + m[1] * LUMA[1] + m[2] * LUMA[2];
  return m.map((x) => x / y);
}
/** A vector's distance from neutral that still counts (under it the pass is skipped). */
export const GRADE_EPS = 1e-4;
/**
 * The shader's uniforms for grade vector v at strength k (0..1, the setting's), with the exposure from the eye's texture taken (eye: true) or not: a Float32Array of 16 (four
 * vec4s: white balance rgb and the contrast; shadows rgb and saturation; the midtones' exponent rgb and 1 for the eye; highs rgb and 0), or null where nothing would change.
 */
export function gradeUniform(v, k, eye = false, out = new Float32Array(16)) {
  const g = N0.map((n, i) => n + (v[i] - n) * clamp01(k));
  if (!eye && g.every((x, i) => Math.abs(x - N0[i]) < GRADE_EPS)) return null;
  const wb = whiteBalance(g[0], g[1]);
  out.set([wb[0], wb[1], wb[2], g[3], g[4], g[5], g[6], g[2], 1 / Math.max(0.2, g[7]), 1 / Math.max(0.2, g[8]), 1 / Math.max(0.2, g[9]), eye ? 1 : 0, g[10], g[11], g[12], 0]);
  return out;
}

/** The pivot of the contrast's S (display value) and the knee above which an exposure over 1 rolls the brights off toward white (linear, tone.js's). */
export const GRADE_PIVOT = 0.42;
export const EXPO_KNEE = 0.45;
/**
 * The pass on one pixel (bytes in, display values 0..1 out, before the dither): the shader's arithmetic in float64. u: gradeUniform's; e: the eye's exposure where u asks for it.
 * The exposure: the light times e; over 1, the brights over the knee are rolled off by an extended Reinhard curve whose white is e (so 1 still maps to 1 and nothing clips harder).
 */
export function gradeRgb(r, g, b, u, e = 1) {
  let l = [r, g, b].map((x, i) => Math.pow(x / 255, 2.2) * u[i]);
  if (u[11] > 0.5) {
    l = l.map((x) => x * e);
    if (e > 1) {
      const W = (e - EXPO_KNEE) / (1 - EXPO_KNEE);
      l = l.map((x) => { if (x <= EXPO_KNEE) return x; const t = (x - EXPO_KNEE) / (1 - EXPO_KNEE); return EXPO_KNEE + (1 - EXPO_KNEE) * (t * (1 + t / (W * W))) / (1 + t); });
    }
  }
  let c = l.map((x) => Math.pow(clamp01(x), 1 / 2.2));
  c = c.map((x) => clamp01(x + (x - GRADE_PIVOT) * (u[3] - 1) * 4 * x * (1 - x)));
  c = c.map((x, i) => x + u[4 + i] * x * (1 - x) * (1 - x) * 6.75);
  c = c.map((x, i) => Math.pow(Math.max(0, x), u[8 + i]) * u[12 + i]);
  const y = c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];
  return c.map((x) => clamp01(y + (x - y) * u[7]));
}
