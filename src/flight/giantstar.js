// A giant star's face on the graphics card (the owner, 2026-12-26: Betelgeuse "massive in your face" on arrival; docs/DECISIONS.md).
// Card-only, as the owner's rule for new visual work has it: the processor's star (render.js sphereFill) draws what it always drew.
//
// What a cool giant's face looks like, after the interferometric images of Betelgeuse and Antares (VLTI/PIONIER, ALMA) and the
// 3D convection models of red supergiants (Chiavassa et al.): a handful of huge convection cells across the disc, each a
// brighter, hotter middle sinking into dark lanes at its edges, smaller cells inside them; one side brighter than the other (a big
// hot plume, as the images show); a strong darkening to the limb; and for a red supergiant a soft, extended envelope round the disc
// (its molecular layer, the MOLsphere). A hot supergiant (Rigel, Deneb) keeps the ordinary face, in its own color: the card takes a
// hot star's colors from its surface temperature (a blackbody's: sysmap-star.js tempColor), so Deneb at 8,525 K reads white, not
// the orange-tan the processor's warm limb mix gives a large disc. Very large discs lose the dwarf's granule contour lines.
//
// Pure: packRun (gpu-worlds.js) asks it for an entry's numbers, the shader (gpu-worlds-glsl.js) has GIANT_GLSL.
import { tempColor } from './sysmap-star.js';

/** The face's kinds: none (the ordinary face), a cool giant's cells, and a red supergiant's (bigger cells, its envelope). */
export const GIANT = { NONE: 0, COOL: 1, SUPER: 2 };
/**
 * The knobs: coolK (a giant cooler than this, K, gets the cells), superSun (a cool giant this big, in the Sun's radii, is a red
 * supergiant), cells (the cells' frequency on the unit sphere: a cool giant's, a supergiant's), hotK (a star at least this hot gets
 * its colors from its temperature on the card), glare (a giant's glare at its weakest, for a disc of glareBig px across its radius
 * and more, from glareSmall px down at full), envelope (the supergiant's corona: its color pulled toward, the strength).
 */
export const GIANT_K = { coolK: 5500, superSun: 300, cells: [2.6, 1.55], fine: 4.2, hotK: 7000, glare: 0.2, glareSmall: 30, glareBig: 150, envelope: { c: [255, 96, 48], mix: 0.55, a: 0.62 } };

const sim = (b) => (b && b.b) || b || {};
/** Whether a star (a scene body or its system record) is a giant: a catalog giant (system.js realStar) or a generated red giant or carbon star. */
export const isGiant = (b) => { const s = sim(b); return !!s.giant || s.variant === 'RG' || s.variant === 'C'; };
/** The face a star gets on the card: GIANT.NONE, COOL or SUPER. */
export function giantMode(b) {
  const s = sim(b);
  if (!isGiant(s) || !(s.tempK > 0) || s.tempK >= GIANT_K.coolK) return GIANT.NONE;
  return (s.radiusSun || 0) >= GIANT_K.superSun ? GIANT.SUPER : GIANT.COOL;
}
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a, k) => [a[0] * k[0], a[1] * k[1], a[2] * k[2]];
/**
 * The card's colors for a star's face, { hot (its middle), limb, warm (1: the processor's warm lift of +20, +10, 0 kept; 0: not) },
 * or null where the card keeps the processor's (render.js sphereSetup's hot and limbC: every star cooler than hotK that isn't a cool giant).
 */
export function cardStarColors(b) {
  const s = sim(b), T = s.tempK, mode = giantMode(s);
  if (!(T > 0)) return null;
  const tc = tempColor(T);
  if (mode) return { hot: mix(tc, [255, 120, 50], 0.35), limb: mul(tc, [0.6, 0.3, 0.16]), warm: 0 }; // (a deep red limb, the middle orange, not washed to white)
  if (T >= GIANT_K.hotK) return { hot: mix(tc, [255, 255, 255], 0.3), limb: mix(mul(tc, [0.8, 0.8, 0.84]), [235, 225, 215], 0.15), warm: 0 }; // (a hot star's limb a little dimmer, still its own white or blue)
  return null;
}
/** A 32-bit hash. */
const h32 = (a) => { a |= 0; a = Math.imul(a ^ (a >>> 16), 0x7feb352d); a = Math.imul(a ^ (a >>> 15), 0x846ca68b); return (a ^ (a >>> 16)) >>> 0; };
/** The side of a giant that's brighter (its big hot plume): a unit vector on its own sphere, from its seed, a little toward its equator. */
export function hotSide(seed) {
  const u = h32((seed | 0) + 0x51ed) / 4294967296, v = h32((seed | 0) + 0x9e37) / 4294967296;
  const lon = u * Math.PI * 2, lat = (v - 0.5) * 1.2;
  return [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
}
/**
 * The entry's two spare vec4s for a star (gpu-worlds.js packRun's [10] and [11]): [mode, the cells' frequency, warm (1 keeps the
 * processor's warm lift), 0], [the bright side (x, y, z), 0]. b: the scene's star body (its seed and record).
 */
export function giantPack(b) {
  const mode = giantMode(b), C = cardStarColors(b);
  const warm = C ? C.warm : 1;
  if (!mode) return [[0, 0, warm, 0], [0, 0, 0, 0]];
  return [[mode, mode === GIANT.SUPER ? GIANT_K.cells[1] : GIANT_K.cells[0], warm, 0], [...hotSide(b.seed || 0), 0]];
}
/** A giant's glare on the card: full for a small disc, down to GIANT_K.glare for a large one (prad: its radius on the screen, px). */
export function giantGlareK(b, prad) {
  if (!isGiant(b) || !(prad > GIANT_K.glareSmall)) return 1;
  const t = Math.min(1, (prad - GIANT_K.glareSmall) / (GIANT_K.glareBig - GIANT_K.glareSmall));
  return 1 - (1 - GIANT_K.glare) * t * t * (3 - 2 * t);
}
/** A star's corona on the card (render.js coronaOf's record): a red supergiant's is its envelope, redder and stronger; any other as it is. */
export function giantCorona(C, b) {
  if (!C || giantMode(b) !== GIANT.SUPER) return C;
  const E = GIANT_K.envelope;
  return { ...C, c: mix(C.c, E.c, E.mix), a: E.a };
}

/**
 * The shader's part (in gpu-worlds-glsl.js, before starColor): Worley's cellular noise on the star's sphere and the giant's face.
 * hash3 and noise3o are the shader's own. bp: the point on the star's unit sphere (turned with it), mu: the cosine to the eye.
 */
export const GIANT_GLSL = `
// F1 and F2, the nearest two of a cell's seeded points (Worley), at p
vec2 worley(vec3 p, int s) {
  vec3 c = floor(p), f = p - c;
  ivec3 ci = ivec3(c);
  float d1 = 9.0, d2 = 9.0;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    ivec3 q = ci + ivec3(i, j, k);
    int hx = q.x + q.z * 7919;
    vec3 o = vec3(hash3(hx, q.y, s), hash3(hx, q.y, s + 1), hash3(hx, q.y, s + 2));
    vec3 dv = vec3(float(i), float(j), float(k)) + o - f;
    float d = dot(dv, dv);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return sqrt(vec2(d1, d2));
}
// a cool giant's face: a few huge convection cells (bright middles, dark lanes), finer cells in them, one side brighter, a deep limb
vec3 giantFace(int e, vec3 bp, float mu) {
  vec4 g0 = uE[e + 10], g1 = uE[e + 11];
  float fq = g0.y, sup = g0.x > 1.5 ? 1.0 : 0.0;
  float ttF = uE[e + 7].w;
  vec3 warp = vec3(noise3o(bp * 2.1, ivec3(0), 31), noise3o(bp * 2.1 + 5.3, ivec3(0), 32), noise3o(bp * 2.1 - 3.7, ivec3(0), 33)) - 0.5;
  vec2 w1 = worley(bp * fq + warp * 0.55, 21);
  vec2 w2 = worley(bp * fq * ${GIANT_K.fine.toFixed(2)} + warp * 1.4 + vec3(ttF * 0.02, 0.0, 0.0), 24);
  float lane1 = smoothstep(0.0, 0.22, w1.y - w1.x), lane2 = smoothstep(0.0, 0.14, w2.y - w2.x);
  float mid = 1.0 - smoothstep(0.0, 0.9, w1.x);
  float side = clamp(0.5 + 0.5 * dot(bp, g1.xyz), 0.0, 1.0);
  float g = (0.5 + 0.5 * mid) * (0.55 + 0.45 * lane1) * (0.82 + 0.18 * lane2) * (0.72 + 0.5 * side * side) * (0.92 + 0.16 * noise3o(bp * 9.0, ivec3(0), 35));
  float limb = mix(0.22, 1.0, pow(max(0.0, mu), 0.62 + 0.2 * sup));
  float m = clamp(pow(max(0.0, mu), 0.9) * (0.35 + 0.75 * g), 0.0, 1.0);
  vec3 hot = uE[e + 8].xyz, limbC = uE[e + 9].xyz;
  return min(vec3(255.0), (limbC + (hot - limbC) * m) * limb * (0.55 + 0.6 * g));
}
`;
