// The open sea's look on the card (the oceans rework, docs/oceans/rework/): what makes the water plainly visible at 320 x 180 on top of the physically based light the card shares with the
// processor (gpu-sea-glsl.js seaLightN). The processor's picture is unchanged (sea-draw.js): this is card-only, as new visual work is (docs/DECISIONS.md).
//   - THE SKY IN THE WATER: a reflectance that rises from 5% looking straight down to two thirds at grazing by (1 - cos)^3 (Codex's ocean's curve), not Schlick's 2% flat to 60 degrees. With
//     that, a wave's face turned toward the eye and its back turned away differ by tens of levels at the angles the sea is mostly seen at, so the wave trains show over a wide stretch.
//   - THE WATER'S BODY: the light that comes back up out of the water, brighter on the faces turned to the star (the slope's share of it), teal over the navy deep (the light through the
//     crests' thin water, the liquid's own `crest`), a little grain on it from the waves too small to draw.
//   - GLITTER: the star's (and the moon's) glint from facets: cells about a pixel across on the water, each a facet tilted by the slopes the pixel can't show (its hidden variance, a normal
//     draw from it), so the glint is many bright points whose spread is the rough sea's, not a smooth blob. A facet's glint is the sharp lobe's; over many facets the mean is the rough one's.
//   - LESS HAZE: aerial perspective by the distance, with a clear day's visibility (60 km over the sea, the processor's 20 km in murk), so the horizon is crisp on a clear day and closes
//     in under cloud, rain or snow.
//   - THE MOON: the brightest world in the sky that is not the sea's own (planetshine.js: the Moon over Earth, Mavis 1102 over Damian) lights the water at night: its glitter, and a little
//     of its light on the faces. Its brightness is by a night eye's adaptation (log of its light against the star's), not its linear share (a full Moon is 2e-6 of the Sun).
// Pure: tested in Node (tests/sea-look.test.mjs).

/** The look's numbers (the card's shader reads them as constants: gpu-sea-glsl.js LOOK_GLSL). */
export const SEA_LOOK = {
  F0: 0.05, F90: 0.67, FPOW: 3,       // the sky's share: F0 + (F90 - F0) (1 - cos)^FPOW
  slopeK: 2.4, faceMin: 0.55, faceMax: 1.7, // the body's light by the face's turn toward the star: 1 + slopeK (n.L - u.L), held in [faceMin, faceMax]
  slopeG: 3.2,                         // the drawn slopes' gain on the shading normal (the light only: the mesh, the flight and the floating keep the real sea): what a pixel can show of a sea is a
                                       // fraction of its slope (the rest is under the pixel), and that fraction alone does not make the wave trains read at 320 x 180
  heightK: 0.4,                       // the body's light by the wave's height (crests lighter, troughs darker: 1 + heightK h / the sea's crest height), which still shows the long trains where a pixel
                                       // is too wide for their slopes
  slopeFar: 1.2,                       // and the slope gain grows by this share as the pixel's footprint grows past a third of a meter to two (the drawn fraction of the slope falls)
  sss: 0.55,                           // the crests' teal in the body's light (a share of the liquid's crest color times the light)
  grain: 0.22,                         // the waves too small to draw: the body's light varied by this much (peak to peak), fading out where a pixel is wider than the grain
  glitter: 0.85,                       // the glint's share drawn from facets (the rest the smooth rough lobe's)
  facetS2: 0.0005,                     // a facet's own mean square slope (a capillary's)
  cellK: 0.75,                         // a facet cell's side, in the pixel's footprint on the water
  stormLit: 0.8, stormSlope: 0.5, stormHaze: 2.5, // Blackwater's reach (0..1) at a pixel: the star's light hidden by this share, the slopes' gain up by this share, the haze's distance times this over
                                       // the clear day's (so 2.5 times the processor's murk at its middle)
  clearVisM: 60000, murkVisM: 20000,   // the sea's visibility on a clear day and in murk (m: Koschmieder's 3.912 / beta)
  moonMin: -7, moonMax: -3,            // the moon's light against the star's (log10) that a night eye sees as none and as full
};

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
/** The sky's share in the water at the cosine c between the view and the facet's normal (the look's curve), never under the physical one F. */
export function lookFresnel(c, F = 0) {
  const t = 1 - clamp(c, 0, 1);
  return Math.max(F, SEA_LOOK.F0 + (SEA_LOOK.F90 - SEA_LOOK.F0) * t ** SEA_LOOK.FPOW);
}
/** The body's light factor by the face's turn toward the star: lamN = n.L, lam = u.L. */
/** The slope gain at a pixel's footprint foot (m). */
export const slopeGain = (foot) => { const t = clamp((foot - 0.3) / 1.7, 0, 1); return SEA_LOOK.slopeG * (1 + SEA_LOOK.slopeFar * t * t * (3 - 2 * t)); };
/** The body's light by the wave's height h (m) for a sea whose crests stand amax (m). */
export const heightLight = (h, amax) => 1 + SEA_LOOK.heightK * clamp(h / Math.max(amax, 0.3), -1, 1);
export const faceLight = (lamN, lam) => clamp(1 + SEA_LOOK.slopeK * (lamN - lam), SEA_LOOK.faceMin, SEA_LOOK.faceMax);
/** How murky the air over the sea is (0 clear .. 1): the weather at the eye ({ overcast, rain, snow }, wx-here.js) and Blackwater's share (storm 0..1). */
export function seaMurk(wx, storm = 0) {
  const w = wx || {};
  return clamp(Math.max(0.55 * (w.overcast || 0), 1.4 * (w.rain || 0), 1.2 * (w.snow || 0), storm), 0, 1);
}
/** The factor on the processor's haze (hazeBeta's 20 km over the sea) for a murk: 1/3 on a clear day (60 km), all of it in murk. */
export const hazeK = (murk) => { const m = clamp(murk, 0, 1); return SEA_LOOK.murkVisM / (SEA_LOOK.clearVisM + (SEA_LOOK.murkVisM - SEA_LOOK.clearVisM) * m); };
/** The spray's share torn off a crest: none under 15 m/s of wind, all of it by 25; only on the water higher than a third of the sea's crest height (h, amax m) (the shader's spK). */
export function sprayK(U, h, amax) {
  const sm = (x) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
  return sm((U - 15) / 10) * sm((h / Math.max(amax, 0.3) - 0.35) / 0.4);
}
/** A night eye's brightness for a moon whose light is `ratio` of the star's (0..1). */
export const moonK = (ratio) => (ratio > 0 ? clamp((Math.log10(ratio) - SEA_LOOK.moonMin) / (SEA_LOOK.moonMax - SEA_LOOK.moonMin), 0, 1) : 0);

// ── glitter (the shader's GLSL twin is LOOK_GLSL's facetOf) ──
/** A 2D hash in [0, 1) (the shader's h21: the same steps in float32 there). */
export function h21(x, y) {
  let px = (x * 0.1031) % 1, py = (y * 0.1030) % 1, pz = (x * 0.0973) % 1;
  if (px < 0) px += 1; if (py < 0) py += 1; if (pz < 0) pz += 1;
  const d = px * (py + 33.33) + py * (pz + 33.33) + pz * (px + 33.33);
  px += d; py += d; pz += d;
  const r = ((px + py) * pz) % 1;
  return r < 0 ? r + 1 : r;
}
/** The cell side (m) of the two facet levels at a pixel's footprint foot (m), and the blend between them: power-of-two sides round cellK times the footprint, so cells never swim as the eye moves. */
export function facetLevels(foot) {
  const lf = Math.log2(Math.max(foot * SEA_LOOK.cellK, 0.02) / 0.02), l0 = Math.floor(lf);
  return { s0: 0.02 * 2 ** l0, s1: 0.02 * 2 ** (l0 + 1), w1: lf - l0 };
}
/** A facet's slope (east, north) in the cell holding plane point (x, y) at side s, for the hidden mean square slope sig2: a normal draw (Box-Muller) with sig2 / 2 an axis. */
export function facetSlope(x, y, s, sig2) {
  const cx = Math.floor(x / s), cy = Math.floor(y / s), a = Math.max(1e-6, h21(cx + 0.5, cy + 0.5)), b = h21(cx + 17.3, cy + 41.7);
  const r = Math.sqrt(-2 * Math.log(a)) * Math.sqrt(Math.max(0, sig2) / 2);
  return [r * Math.cos(6.283185307 * b), r * Math.sin(6.283185307 * b)];
}
/** Beckmann's lobe for a half vector at cosine cb to the normal, mean square slope s2 (the glint's distribution: seaLightN's p). */
export function beckmann(cb, s2) {
  const c2 = cb * cb, e = (1 - c2) / c2 / s2;
  return e < 30 ? Math.exp(-e) / (Math.PI * s2 * c2 * c2) : 0;
}

/**
 * The frame's look numbers for the card (gpu-sea.js packSea puts them in its block): wx the weather at the eye (stats.wx: { overcast, rain, snow }) or null, moon { D (unit toward it, the
 * sea's body frame), rgb (its light against the star's, linear) } or null, clock (s: the glitter's twinkle, small). Returns { murk, hazeK, moon: { D, k, rgb (0..255) } | null }.
 */
export function seaLookFrame(wx, moon, clock = 0, sunUp = -1) {
  const murk = seaMurk(wx);
  let M = null;
  if (moon && moon.rgb) {
    // (a night eye's: none once the star is up, all of it with the star 9 degrees down)
    const night = clamp((0.05 - sunUp) / 0.2, 0, 1), lum = 0.2126 * moon.rgb[0] + 0.7152 * moon.rgb[1] + 0.0722 * moon.rgb[2], k = moonK(lum) * night * (1 - 0.8 * murk);
    if (k > 0) { const s = Math.max(moon.rgb[0], moon.rgb[1], moon.rgb[2]) || 1; M = { D: moon.D, k, rgb: moon.rgb.map((v) => 255 * clamp(v / s, 0, 1) ** 0.6) }; }
  }
  return { murk, hazeK: hazeK(murk), moon: M, clock: ((clock % 4096) + 4096) % 4096 };
}
let frameLook = null;
/** The frame's look (render-post.js sets it each frame before the sea is drawn; null: a clear day with no moon). */
export function setSeaLook(L) { frameLook = L; }
export function getSeaLook() { return frameLook; }

/** Lambert's sphere's phase function at phase angle a (rad): the lit disk's light against a full one's. */
export const lambertPhase = (a) => (Math.sin(a) + (Math.PI - a) * Math.cos(a)) / Math.PI;
/**
 * The moon over the sea: of the scene's bodies (each { c (km, the star at the origin), R, kind, b }), not the star and not the sea's own world (skip), the one whose light at P (km) is the most
 * against the star's: a Lambert sphere's (2/3) A (R/d)^2 Phi(phase). albedo(b): its Bond albedo. Returns { D (unit toward it, world frame), ratio, id } or null.
 */
export function moonOf(bodies, P, skip, albedo) {
  let best = null;
  const pl = Math.hypot(P[0], P[1], P[2]) || 1;
  for (const b of bodies || []) {
    if (!b || b === skip || b.kind === 'star' || !(b.R > 0) || !b.c) continue;
    const dx = b.c[0] - P[0], dy = b.c[1] - P[1], dz = b.c[2] - P[2], d = Math.hypot(dx, dy, dz);
    if (!(d > b.R)) continue;
    const cl = Math.hypot(b.c[0], b.c[1], b.c[2]) || 1;
    // (the phase angle at the body: between its way to the star and its way to the eye)
    const cosA = clamp((-b.c[0] * -dx - b.c[1] * -dy - b.c[2] * -dz) / (cl * d), -1, 1), a = Math.acos(cosA);
    const ratio = (2 / 3) * albedo(b) * (b.R / d) ** 2 * lambertPhase(a) * (pl / cl) ** 2;
    if (!best || ratio > best.ratio) best = { D: [dx / d, dy / d, dz / d], ratio, id: b.id };
  }
  return best;
}
