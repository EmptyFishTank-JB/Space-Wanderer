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
export const G = { RING_DUST: 0.7, NEBULA: 0.55, BELT_DUST: 0.65, DEBRIS: 0.6, GIANT_HAZE: 0.6 };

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
 * Where the planet's shadow lies on the sheet it has the old 0.12 and nothing more (no sun to scatter).
 */
export const RING = {
  TAU_MAX_K: 0.98, MU_MIN: 0.04,
  OPP_K: 0.3, OPP_W: 0.09,
  TRANS_K: 2.0, TRANS_FLOOR: 0.03, DUST_DIM: 0.3,
  GLOW_K: 0.22,
  DUST_BAND: 0.92, DUST_TAU: 0.05, DUST_GEN: 0.9,
  // the rings' shadow on the ball: the opacity along the sun's ray through the sheet, SHADOW_K of the light stopped where it is black
  SHADOW_K: 0.85,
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
