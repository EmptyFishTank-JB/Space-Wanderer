import { lookOf } from './looks.js';
// Forward scattering: the light a dusty or hazy medium throws on toward the eye when the eye looks toward the light through it.
// Small grains (a micron across, as the dust of Saturn's E ring and Jupiter's halo is) scatter most of what they catch within a few
// degrees of straight on, so a faint dusty ring seen with the sun behind it blazes, while a dense icy ring (a sheet of meter-wide
// lumps, blocking the light rather than passing it on) goes dark. Pure numbers, no DOM: the processor's pixels (render.js,
// menurender.js), the card's shaders (gpu-rings-glsl.js, gpu-giant-glsl.js, which take the constants from here) and the tests all
// read this one file, so the two paths can't drift.
//
// The phase function is Henyey-Greenstein: p(g, c) = (1 - g^2) / (4 pi (1 + g^2 - 2 g c)^1.5), c the cosine of the angle the light
// is turned through (1 = straight on, the eye looking at the sun through the medium; -1 = thrown straight back; 0 = side on), g
// how lopsided the grains are (0 isotropic, toward 1 all forward). It integrates to 1 over the sphere (the test checks it).
// The renderer wants it relative to the side-on light the old pictures had, so hgRel(g, c) = p(g, c) / p(g, 0), which is 1 at 90
// degrees (where everything looked as it did before this) and only grows toward the light: fwdBoost(g, k, c) = 1 + k (hgRel - 1)
// where hgRel > 1, and exactly 1 elsewhere.
const FOUR_PI = 4 * Math.PI;
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Henyey-Greenstein, normalized over the sphere (c = cos of the scattering angle: 1 straight on). */
export const hg = (g, c) => (1 - g * g) / (FOUR_PI * (1 + g * g - 2 * g * c) ** 1.5);
/** The phase function relative to 90 degrees (side on): 1 there, more toward the light, less away from it. */
export const hgRel = (g, c) => ((1 + g * g) / (1 + g * g - 2 * g * c)) ** 1.5;
/** 1 where the eye isn't looking toward the light (c <= 0), more where it is: 1 + k (hgRel - 1). */
export const fwdBoost = (g, k, c) => 1 + k * Math.max(0, hgRel(g, c) - 1);

/** The lopsidedness of each medium's grains. Dust of a micron: very forward; a haze or smoke of finer droplets and soot: less. */
export const G = { RING_DUST: 0.7, NEBULA: 0.55, BELT_DUST: 0.65, DEBRIS: 0.6, GIANT_HAZE: 0.6, AIR: 0.8, CLOUD: 0.85 };

/**
 * The rings' light (render.js sphereFill, gpu-rings-glsl.js). A ring sheet's opacity k (0..1, celestial.js ringProfile as drawn) and
 * its dust fraction df (0 all ice lumps, 1 all fine dust) decide how it takes the light:
 *   - tau, the optical depth the opacity stands for: -ln(1 - k), k held under TAU_MAX_K (the densest ring, B, ends near 4), and
 *     only the ice's share of it, (1 - df), blocks light: what is drawn of a dusty ring is a haze, its grains too sparse to shadow;
 *   - the lit face (the eye on the side of the sheet the sun is on): the old 0.5 + 0.5 |cos| (the sun's height over the sheet),
 *     brightened near zero phase by the opposition surge of the ice, 1 + OPP_K exp(-(alpha / OPP_W)^2) of its share, alpha the
 *     phase angle (the eye's angle off the sun) in radians; dust doesn't surge;
 *   - the unlit face (the sun on the far side): only what comes through, TRANS_FLOOR + TRANS_K tau exp(-tau / mu) of the ice's
 *     share, mu the sun's height over the sheet (the longer path through it when low), plus DUST_DIM of the dust's share of the
 *     lit face's light: dense rings go dark (B, tau 4: next to nothing), thin ones glow faintly (C, the Cassini Division);
 *   - forward scatter, on either face, added as light (not blended over what's behind): GLOW_K k df (hgRel - 1), hgRel the Henyey-
 *     Greenstein phase of the angle the light is turned through (G.RING_DUST), thinned by exp(-tau / mu).
 * Where the planet's shadow lies on the sheet it has the old 0.12 and nothing more (no sun to scatter), on the unlit face less (ringShadeLit):
 * nothing comes through there, so it is the floor alone. The shadow's edge is soft: the star's disc seen from there, and the pixel (ringlight.js).
 */
export const RING = {
  TAU_MAX_K: 0.98, MU_MIN: 0.04,
  OPP_K: 0.3, OPP_W: 0.09,
  TRANS_K: 2.0, TRANS_FLOOR: 0.03, DUST_DIM: 0.3,
  GLOW_K: 0.22,
  DUST_BAND: 0.92, DUST_TAU: 0.05, DUST_GEN: 0.9,
  // the rings' shadow on the ball: the opacity along the sun's ray through the sheet, SHADOW_K of the light stopped where it is black
  SHADOW_K: 0.85,
  // ...fading in over the ball's own soft terminator (the sun's height there, from TERM_LO to TERM_HI: its light, and so the shadow on it, thins out
  // to the night side the same way, not in a cut at the line), found by SOFT_N taps over the pixel and the star's disc (ringlight.js); MUV the least
  // cosine of the view to the ball that the taps' spread is stretched by (the limb)
  SHADOW_TERM_LO: -0.08, SHADOW_TERM_HI: 0.2, SHADOW_MUV: 0.15,
  // what the sheet shows in the planet's own shadow: the old 0.12 on the lit face (the planet's light and the sky's); on the unlit face only the
  // dust's share of that (the ice has no sun to let through, so it is never lighter than where the sun does come through)
  SHADOW_LIT: 0.12,
};

/** The optical depth a drawn opacity stands for. */
export const ringTau = (k) => -Math.log(1 - Math.min(Math.max(k, 0), RING.TAU_MAX_K));
/**
 * A band's dust fraction: its own (band.dustFrac, set by hand in sol.json where the real ring is known to be dusty though it has
 * lumps too: Saturn's F ring), else the dust bands' (b.dust: Jupiter's halo, Saturn's D, G and E rings...) 0.92, else read from
 * its real optical depth: the thinner it is the more of what's there is dust (tau 1e-3: 0.9; 0.1: 0.12; 0.5 and over: none).
 */
export function bandDust(b) {
  if (!b) return 0;
  if (b.dustFrac != null) return b.dustFrac;
  if (b.dust) return RING.DUST_BAND;
  return b.tau > 0 ? RING.DUST_GEN * Math.exp(-b.tau / RING.DUST_TAU) : 0;
}
/** A generated ring's (or Mavis 1102's: no bands) dust fraction from its opacity: the thin parts are the dusty ones. */
export const dustOfK = (k) => RING.DUST_GEN * (1 - clamp01(k)) ** 1.5;

/**
 * What a ring pixel not in the planet's shadow gets: { shade (what the tint is multiplied by, blended in by the opacity), glow
 * (the tint's share added on top) }.
 * k: the opacity there; df: the dust fraction; base: 0.5 + 0.5 |cos| of the sun on the sheet; mu: |cos| the same;
 * sameSide: the eye is on the sun's side of the sheet; cosT: the sun's direction . the eye's ray (1 = looking at the sun);
 * out: where to put them (an object, reused), else a new one.
 */
export function ringLight(k, df, base, mu, sameSide, cosT, out = {}) {
  const tau = ringTau(k) * (1 - df), m = Math.max(mu, RING.MU_MIN), thru = Math.exp(-tau / m);
  let shade;
  if (sameSide) {
    const alpha = Math.acos(Math.min(1, Math.max(-1, -cosT)));
    shade = base * (1 + RING.OPP_K * (1 - df) * Math.exp(-((alpha / RING.OPP_W) ** 2)));
  } else {
    shade = (1 - df) * (RING.TRANS_FLOOR + RING.TRANS_K * tau * thru) + df * RING.DUST_DIM * base;
  }
  out.shade = shade;
  out.glow = df * k * RING.GLOW_K * Math.max(0, hgRel(G.RING_DUST, cosT) - 1) * thru;
  return out;
}
/** What the sheet shows where the planet's shadow lies on it (df its dust fraction, sameSide the eye on the sun's side of the sheet): never lighter than the same place in the sun. */
export const ringShadeLit = (df, sameSide) => (sameSide ? RING.SHADOW_LIT : (1 - df) * RING.TRANS_FLOOR + df * RING.DUST_DIM * RING.SHADOW_LIT);
/** The share of the sun's light a ring stops at a point on the ball (how dark its shadow is there): k opacity, df dust, mu the sun's height over the sheet. */
export function ringShadowK(k, df, mu) {
  const tau = ringTau(k) * (1 - df), m = Math.max(mu, RING.MU_MIN);
  return RING.SHADOW_K * (1 - Math.exp(-tau / m));
}

/** The haze lit from behind: how the nebula's layers, a belt's dust, a blast's smoke and a giant's limb haze brighten toward the light. */
export const HAZE = {
  NEBULA_K: 0.3,    // nebula haze lit by a star behind it: the weight of the forward lobe
  BELT_K: 0.012,     // a belt's dust over the picture: the sunward glow's strength per unit of dust
  BELT_REACH: 8,     // km of dust a pixel's ray goes through at most
  BELT_ROCKS: 1600,  // rocks drawn at which the dust is thickest (a quiet ring's 100 to 400, a hazardous site's 1500)
  DEBRIS_K: 0.1,     // a blast's smoke: the weight of the forward lobe
  GIANT_K: 0.06,     // a gas giant's air round its limb (the halo past the edge), the sun behind it: the weight of the forward lobe
  GIANT_LIMB_K: 0.01, // the thin haze on the limb itself, the sun behind it: its rim color added, this much of the lobe
};

// ───────── a solid world's air ─────────
// Aerosols (Mie's) scatter forward: look toward the star through a world's air and it glows. Every term here is `fwd`, the lobe above
// the side-on light the old pictures had, so it is exactly 0 away from the star and the pictures there are untouched. AIR the lobe of
// the air's aerosols (g = 0.8: half as bright 10 degrees from the star as at it), CLOUD of a cloud's droplets (g = 0.85). Their k's are
// per unit of the world's dust (airDust), each the peak share of what it multiplies: the sky's strength round the star (AUREOLE), the
// rim's color along a limb with the star behind it (BACK), a cloud's own color (SILVER), the ground's haze color (HAZE); the shaders
// (gpu-ocean-glsl.js, gpu-worlds-glsl.js) take them from AIR_GLSL, made from these numbers.
//   BACK_WIN  how far past the terminator (the cosine of the star's height there) the air above is still lit: twilight lasts until the star
//             is about 17 degrees under the horizon, and the air stands up in the light well after the ground has gone dark
//   TINT, TINT_K  the star's light is warmer than the sky's: the ring's color is the rim's, TINT_K of the way to TINT
//   SILVER_WIN  how far past the terminator a cloud still has its silver edge
export const AIR = { AUREOLE: 0.0042, BACK: 0.0152, BACK_WIN: 0.3, TINT: [255, 196, 140], TINT_K: 0.45, SILVER: 0.00075, SILVER_WIN: 0.15, HAZE: 0.0023 };
/** The lobe above side-on light, 0 at and past 90 degrees from the light: hgRel - 1 where positive (c a cosine to the light, 1 at it). */
export const fwd = (g, c) => Math.max(0, hgRel(g, c < 1 ? c : 1) - 1);
/** How much of the star's light the air above a point still has, the star at cosine q to the up there: 1 above the terminator, 0 at -w. */
export const lightWin = (q, w) => clamp01(1 + q / w);
/** The sky's extra, as a share of its strength, looking at cosine c to the star, over a world of this dust. */
export const aureoleK = (dust, c) => AIR.AUREOLE * dust * fwd(G.AIR, c);
/** The limb's ring, as a share of the rim's tinted color: edge (1 at the surface, 0 at the air's top), c the view's cosine to the star, q the star's cosine to the limb's up. */
export const airBack = (dust, c, edge, q) => dust * AIR.BACK * fwd(G.AIR, c) * edge * lightWin(q, AIR.BACK_WIN);
/** The rim's color as the star's light tints it. */
export const airTint = (rim) => [rim[0] + (AIR.TINT[0] - rim[0]) * AIR.TINT_K, rim[1] + (AIR.TINT[1] - rim[1]) * AIR.TINT_K, rim[2] + (AIR.TINT[2] - rim[2]) * AIR.TINT_K];
/** A cloud's extra light, as a share of its color, looking at cosine c to the star at a place the star is at cosine lam to the up of. */
export const silverAt = (c, lam) => AIR.SILVER * fwd(G.CLOUD, c) * lightWin(lam, AIR.SILVER_WIN);
/** The ground's haze, brightened toward the star: a factor on its color. */
export const hazeK = (dust, c) => 1 + AIR.HAZE * dust * fwd(G.AIR, c);
/** A world's dust by its type when its look doesn't say: a thin dry air carries the most, a thick one a haze, a wet one the least. */
const DUST = { thin: 1, thick: 0.7 }, DUST_TYPE = { earth_like: 0.45, water_world: 0.5 };
/** How much dust or haze a world's air carries (1: a dry rocky world's; Mars's 2, Titan's and Venus's thick hazes 1; a look's own `dust`). b: the system's body. */
export function dustOf(b) {
  const L = b ? lookOf(b) : null;
  if (L && L.dust != null) return L.dust;
  if (b && DUST_TYPE[b.type] != null) return DUST_TYPE[b.type];
  return (b && DUST[b.atmosphere]) || 0.6;
}
const gf = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
/** The card's side: these numbers and the lobe as GLSL (prepended to the shaders of gpu-ocean-glsl.js and gpu-worlds-glsl.js). */
export const AIR_GLSL = [
  `const float FS_G = ${gf(G.AIR)};`, `const float FS_GC = ${gf(G.CLOUD)};`,
  `const float FS_AUREOLE = ${gf(AIR.AUREOLE)};`, `const float FS_BACK = ${gf(AIR.BACK)};`, `const float FS_BACKWIN = ${gf(AIR.BACK_WIN)};`,
  `const vec3 FS_TINT = vec3(${AIR.TINT.map(gf).join(', ')});`, `const float FS_TINTK = ${gf(AIR.TINT_K)};`,
  `const float FS_SILVER = ${gf(AIR.SILVER)};`, `const float FS_SILVERWIN = ${gf(AIR.SILVER_WIN)};`, `const float FS_HAZE = ${gf(AIR.HAZE)};`,
  'float fsFwd(float g, float c) {',
  '  float d = 1.0 + g * g - 2.0 * g * min(c, 1.0);',
  '  return max(0.0, pow((1.0 + g * g) / d, 1.5) - 1.0);',
  '}',
  'float fsWin(float q, float w) { return clamp(1.0 + q / w, 0.0, 1.0); }',
  'float fsBack(float dust, float c, float edge, float q) { return dust * FS_BACK * fsFwd(FS_G, c) * edge * fsWin(q, FS_BACKWIN); }',
  'float fsSilver(float c, float lam) { return FS_SILVER * fsFwd(FS_GC, c) * fsWin(lam, FS_SILVERWIN); }',
].join('\n');
