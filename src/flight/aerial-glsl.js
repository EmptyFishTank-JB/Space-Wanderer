// The air's aerial perspective as one piece of GLSL, read by the world's ball (gpu-ocean-glsl.js hazeOver: the haze seen down through the whole of the air from space) and by the near mesh
// (gpu-ground-glsl.js: the same haze through the part of the air between the eye and the ground), so the two agree where they meet (the handoff at 300 km) at any sun angle, on any world:
// the same sky color (skyLight of the world's sky at the horizon that way), the same optical depth per meter (beta) and scale height (HZ), the same column. Where the eye is high enough
// that the whole of the air is below it, the mesh's column IS the ball's: beta * HZ / mu. Lower, the air above the eye is not between the eye and the ground, and the column shrinks as
// 1 - exp(-eye height / HZ), so the haze fades by itself as you come down (a flat slant path, beta * distance, when the view runs along the ground).
// The includer declares `const float HZ` (the air's scale height in meters) and cl01() first; AIR_GLSL (scatter.js) comes before this.
export const AERIAL_GLSL = `
vec3 skyLight(vec3 c, float k, float el, float s, float dust) {
  float h = 1.0 - (el > 0.0 ? el : 0.0), s2 = s * s, s4 = s2 * s2, kk = k * (0.4 + 0.6 * h * h) + (s > 0.0 ? k * s4 * s4 * s4 * 0.8 : 0.0) + (dust > 0.0 ? k * FS_AUREOLE * dust * fsFwd(FS_G, s) : 0.0);
  return vec3(3.0 + c.x * kk, 4.0 + c.y * kk, 9.0 + c.z * kk);
}
// the haze's color along a ray d (any length) to the point whose up is n: the horizon's sky toward where the ray runs along the ground, by the star's height there (sea-draw.js hazeOver)
vec3 hazeSky(vec3 skyC, float skyA, vec3 n, vec3 d, vec3 L) {
  float dl = length(d), lam = dot(L, n), vd = dot(d, n) / dl;
  vec3 hv = d / dl - vd * n;
  float hl = length(hv);
  if (hl == 0.0) hl = 1.0;
  float sk0 = lam * 2.5 + 0.3;
  return skyLight(skyC, skyA * cl01(sk0), 0.0, dot(hv, L) / hl, 0.0);
}
// the haze seen down through the air from above (hazeOver): [r, g, b, how much of it]. beta the air's optical depth per meter (at sea level), mu the cosine of the ray to the point's up
vec4 hazeOver(float beta, float mu, vec3 n, vec3 d, vec3 L, vec3 skyC, float skyA) {
  float m = mu > 0.02 ? mu : 0.02;
  return vec4(hazeSky(skyC, skyA, n, d, L), 1.0 - exp(-(beta * HZ) / m));
}
// the optical depth along a straight path of length d from a point at height z0 to an eye at z1 (meters over the sea's level; the air thins as exp(-z / HZ))
float hazeTau(float beta0, float d, float z0, float z1) {
  float a = exp(-max(z0, 0.0) / HZ), dz = z1 - z0;
  if (dz > -1.0 && dz < 1.0) return beta0 * d * a;
  float b = exp(-max(z1, 0.0) / HZ);
  return (beta0 * d * HZ * (a - b)) / dz;
}
// the height the haze counts a point at: the ball takes the whole world as at the sea's level (its air is a sphere's), so from high up the mesh does too; as the eye comes down into the air's reach (a dozen to a few dozen
// kilometers over the point) the land's own height, and the air above it only, are what lie between: mountains rise out of the haze
float hazeFloor(float zP, float zE) { return zP * (1.0 - smoothstep(12000.0, 48000.0, zE - zP)); }
// the haze between an eye at height zE and a point at zP (meters over the sea's level), d the distance, mu the cosine of the ray to the point's up (the ball's own, the sphere's normal):
// from steeply above the whole column beta * HZ * (what air lies between the two heights) / mu, which from space is hazeOver's; along the ground the flat path's
float hazeTo(float beta, float d, float mu, float zP, float zE) {
  float along = hazeTau(beta, d, zP, zE);
  float col = beta * HZ * abs(exp(-max(zP, 0.0) / HZ) - exp(-max(zE, 0.0) / HZ)) / max(mu, 0.02);
  return mix(along, col, smoothstep(0.1, 0.25, mu));
}`;

// ───────── the same in JS (the tests' twin of the GLSL above, and what a reader checks it against) ─────────
/** The air's scale height (m): the ball's own (gpu-ocean-glsl.js HZ). */
export const AIR_HZ = 1200;
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** hazeFloor: the height the haze counts a point at. */
export const hazeFloorJS = (zP, zE) => zP * (1 - sstep(12000, 48000, zE - zP));
/** hazeTau: the optical depth along a straight path of length d between heights z0 and z1 (m over the sea). */
export function hazeTauJS(beta, d, z0, z1) {
  const a = Math.exp(-Math.max(z0, 0) / AIR_HZ), dz = z1 - z0;
  if (dz > -1 && dz < 1) return beta * d * a;
  const b = Math.exp(-Math.max(z1, 0) / AIR_HZ);
  return (beta * d * AIR_HZ * (a - b)) / dz;
}
/** hazeTo: the optical depth between an eye at zE and a point at zP, d apart, mu the cosine of the ray to the point's up. */
export function hazeToJS(beta, d, mu, zP, zE) {
  const along = hazeTauJS(beta, d, zP, zE), col = (beta * AIR_HZ * Math.abs(Math.exp(-Math.max(zP, 0) / AIR_HZ) - Math.exp(-Math.max(zE, 0) / AIR_HZ))) / Math.max(mu, 0.02);
  const w = sstep(0.1, 0.25, mu);
  return along + (col - along) * w;
}
/** The ball's haze share for a ray at mu from space (gpu-ocean-glsl.js hazeOver; sea-draw.js hazeOver's out[3]). */
export const ballHaze = (beta, mu) => 1 - Math.exp(-(beta * AIR_HZ) / Math.max(mu, 0.02));
