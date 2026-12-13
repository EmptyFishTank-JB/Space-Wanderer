// Forward scattering in a world's air: the sun's glow when you look toward it through air (its aureole, from the ground
// and from orbit across the limb), the bright thin ring round a world's night-side limb with the star behind it, and the
// silver lining on clouds lit from behind. Pure, and the one place its numbers live: the processor (render.js sphereFill,
// drawSky and ground, sea-draw.js) and the card (gpu-ocean-glsl.js, gpu-worlds-glsl.js, which take FS_GLSL below, made from
// these same numbers) both read them, as gpu-models.js's LIGHT is read by both.
//
// The phase is Henyey-Greenstein's with g = 0.8, the aerosols' (Mie's) forward lobe: p(c) = (1 - g²) / (4π (1 + g² - 2gc)^1.5),
// c the cosine between the way you look and the way to the star (looking at it: c = 1), integrating to 1 over the sphere.
// The lobe the pictures use is that over its own peak, so it is 1 looking at the star and falls to under 1% beyond 55 degrees:
// the pictures away from the star stay as they were, and a few degrees from it the air glows. How much air there is to glow
// is the world's dust (dustOf): a clean sea air a little, a dusty or hazy one (Mars's, Titan's) much more.
import { lookOf } from '../render/looks.js';

/**
 * The model's numbers.
 *   g          the lobe's asymmetry (0.8: a half-width of 10 degrees, a long tail)
 *   aureole    the sky's glow round the star, as a share of the sky's own strength, at the star, times the world's dust
 *   back       the limb's ring with the star behind it, in the rim's own color's strength, at the star, times dust
 *   backWin    how far past the terminator (the cosine of the star's height there) the air above is still lit: it stands
 *              up in the star's light well after the ground has gone dark
 *   tint, tintK  the star's light is warmer than the sky's: the ring's color is the rim's, tintK of the way to tint
 *   silver, silverWin  a cloud lit from behind: its extra light at the star, and how far past the terminator it holds
 *   haze       the ground's haze toward the star (render.js ground), its gain at the star, times dust
 */
export const FS = {
  g: 0.8,
  aureole: 1.1,
  back: 4,
  backWin: 0.3,
  tint: [255, 196, 140],
  tintK: 0.45,
  silver: 0.5,
  silverWin: 0.15,
  haze: 0.6,
};
/** The phase function: the share of the light scattered per steradian at cosine c to the star's way (integrates to 1). */
export const hgPhase = (c, g = FS.g) => (1 - g * g) / (4 * Math.PI * hgDen(c, g));
const hgDen = (c, g) => { const d = 1 + g * g - 2 * g * c; return d * Math.sqrt(d); };
/** The phase's peak (looking at the star), 4π · p(1) = (1 + g) / (1 - g)². */
export const FS_PEAK = (1 + FS.g) / ((1 - FS.g) * (1 - FS.g));
/** The forward lobe: the phase over its peak, 1 looking at the star, ~0.004 at right angles to it. */
export const lobe = (c) => ((1 - FS.g * FS.g) / hgDen(c < 1 ? c : 1, FS.g)) / FS_PEAK;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** How much of the star's light the air above a point still has, where the star is at cosine q to the ground's up: 1 above the terminator, 0 at -w. */
export const lightWin = (q, w) => clamp01(1 + q / w);
/** The sky's extra, as a share of its strength k, looking at cosine c to the star, over a world of this dust. */
export const aureoleK = (dust, c) => FS.aureole * dust * lobe(c);
/** The limb's ring, as a share of the rim's color: edge (1 at the surface falling to 0 at the air's top: squared along the halo, cubed up the ball's rim), dust, c the view's cosine to the star, q the star's cosine to the limb's up. */
export const backGlow = (dust, c, edge, q) => dust * FS.back * lobe(c) * edge * lightWin(q, FS.backWin);
/** The rim's color as the star's light tints it. */
export const backTint = (rim) => [rim[0] + (FS.tint[0] - rim[0]) * FS.tintK, rim[1] + (FS.tint[1] - rim[1]) * FS.tintK, rim[2] + (FS.tint[2] - rim[2]) * FS.tintK];
/** A cloud's extra light, as a share of its color, looking at cosine c to the star at a place the star's at cosine lam to the up of. */
export const silverAt = (c, lam) => FS.silver * lobe(c) * lightWin(lam, FS.silverWin);
/** The ground's haze, brightened toward the star: a factor on its color. */
export const hazeK = (dust, c) => 1 + FS.haze * dust * lobe(c);

/** The dust of a world's air by its type (when its look doesn't say): a thin dry air carries the most, a thick one a haze, a wet one the least. */
const DUST = { thin: 1, thick: 0.7 };
const DUST_TYPE = { earth_like: 0.45, water_world: 0.5 };
/** How much dust or haze a world's air carries (1: a dry rocky world's air; Mars's is 2, Titan's and Venus's thick hazes about 1). b: the system's body. */
export function dustOf(b) {
  const L = b ? lookOf(b) : null;
  if (L && L.dust != null) return L.dust;
  if (b && DUST_TYPE[b.type] != null) return DUST_TYPE[b.type];
  return (b && DUST[b.atmosphere]) || 0.6;
}

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
/** The card's side: these numbers and the lobe as GLSL, for the shaders to take (prepended to their source). */
export const FS_GLSL = [
  `const float FS_G = ${f(FS.g)};`,
  `const float FS_PEAK = ${f(FS_PEAK)};`,
  `const float FS_AUREOLE = ${f(FS.aureole)};`,
  `const float FS_BACK = ${f(FS.back)};`,
  `const float FS_BACKWIN = ${f(FS.backWin)};`,
  `const vec3 FS_TINT = vec3(${FS.tint.map(f).join(', ')});`,
  `const float FS_TINTK = ${f(FS.tintK)};`,
  `const float FS_SILVER = ${f(FS.silver)};`,
  `const float FS_SILVERWIN = ${f(FS.silverWin)};`,
  `const float FS_HAZE = ${f(FS.haze)};`,
  'float fsLobe(float c) {',
  '  float d = 1.0 + FS_G * FS_G - 2.0 * FS_G * min(c, 1.0);',
  '  return ((1.0 - FS_G * FS_G) / (d * sqrt(d))) / FS_PEAK;',
  '}',
  'float fsWin(float q, float w) { return clamp(1.0 + q / w, 0.0, 1.0); }',
  'float fsBack(float dust, float c, float edge, float q) { return dust * FS_BACK * fsLobe(c) * edge * fsWin(q, FS_BACKWIN); }',
  'float fsSilver(float c, float lam) { return FS_SILVER * fsLobe(c) * fsWin(lam, FS_SILVERWIN); }',
].join('\n');
