// The weather on the ground, the surfaces' part (GLSL ES 3.00): wet ground, puddles with the rain's ripples, fresh snow (wx-here.js says what and why; its uniforms: wxUniforms). Included in the
// near ground's rings (gpu-ground-glsl.js, terrain version 1's crisp look) and the unified surface (gpu-terrain-glsl.js, versions 2 to 4), after their lnoise and hsh: the same world-anchored lattice,
// so a puddle is where it was however the eye comes back to it. Card only. Every uniform is 0 in clear, dry weather, and then neither function touches the pixel (the pictures stay as they were, to
// the byte).
//   wxSurface   the albedo (out to the eye's weather's reach, uWx3.w): snow on the faces that hold it (patchy where it is thin), the ground darkened by the wet, the puddles in the flat low spots, darker still under their water
//   wxSheen     after the light: the sky in the wet film and the puddles by Fresnel (overcast: a gray sky), the star's glint once the cloud has gone, the rain's rings on the puddles
export const WXG_DECL = `
uniform vec4 uWx0; // the rain (0..1), the snow falling, the wet film, the snow lying
uniform vec4 uWx1; // the puddles' fill, overcast (0..1), the clock (s, 0..600), methane (1)
uniform vec4 uWx2; // the wind's way (body frame, along the ground), its speed (m/s)
uniform vec4 uWx3; // the liquid's color (0..255), the reach of the eye's weather (m: the ground's state is the column over the eye's, faded out by this far)
`;
export const WXG_LIB = `
// ───────── the weather on the ground (gpu-wx-ground-glsl.js) ─────────
float gWxWet = 0.0, gWxPud = 0.0, gWxSnow = 0.0;
vec3 gWxN = vec3(0.0, 0.0, 1.0);
bool wxGroundOn() { return uWx0.z + uWx0.w + uWx1.x > 0.0; }
// the rain's rings on a puddle: a cell of 25 cm a drop at its own moment, its ring growing and fading (every period a whole number of the clock's 600 s); the slope it gives the water (m/m, the
// cell's two lattice axes in the ground's plane picked by the face's up)
vec3 wxRipple(vec3 loc, vec3 K, vec3 up, float rain) {
  vec3 q = loc / 0.25, fl = floor(q), f = q - fl;
  ivec3 ic = ivec3(K + 0.5) * 4096 + ivec3(fl);
  vec3 tilt = vec3(0.0);
  for (int k = 0; k < 2; k++) {
    float h1 = hsh(ic + ivec3(k * 7, 3, 11)), h2 = hsh(ic + ivec3(5, k * 13, 2)), h3 = hsh(ic + ivec3(9, 1, k * 5 + 4));
    if (h1 > rain * 0.9) continue;
    float per = 600.0 / floor(400.0 + 500.0 * h2); // (a drop every 0.67 to 1.5 s)
    float ph = fract(uWx1.z / per + h3), r = ph * 0.12;
    vec3 c = vec3(0.25 + 0.5 * h2, 0.25 + 0.5 * h3, 0.25 + 0.5 * h1), d = (f - c) * 0.25;
    d -= up * dot(d, up);
    float dl = length(d);
    float ring = exp(-pow((dl - r) / 0.012, 2.0)) * (1.0 - ph) * (1.0 - ph);
    tilt += dl > 1e-4 ? d / dl * ring * 0.5 : vec3(0.0);
  }
  return tilt;
}
// the albedo under the weather: c (0..255), nP the pixel's normal, dd the world's up there, foot the pixel's size (m), n16 the ground's 16 m noise; sets gWxWet, gWxPud, gWxSnow and gWxN for wxSheen
vec3 wxSurface(vec3 c, vec3 nP, vec3 dd, vec3 loc, vec3 K, float foot, float n16, float dist) {
  gWxWet = 0.0; gWxPud = 0.0; gWxSnow = 0.0; gWxN = nP;
  if (!wxGroundOn()) return c;
  float reach = 1.0 - smoothstep(0.35 * uWx3.w, uWx3.w, dist);
  if (reach <= 0.0) return c;
  float up = dot(nP, dd), fa = foot * 1.5, fb = foot * 5.0;
  // fresh snow: on the faces that hold it (not the steep), in patches while it is thin (the 2 m and 8 m noises, their mean where the pixel can't show them), whole once it is deep
  if (uWx0.w > 0.0) {
    float k2 = smoothstep(fa, fb, 2.0), k8 = smoothstep(fa, fb, 8.0);
    float pa = 0.55 * mix(0.5, lnoise(loc + vec3(17.0, 3.0, 9.0), K, 1), k2) + 0.45 * mix(0.5, lnoise(loc + vec3(5.0, 29.0, 1.0), K, 3), k8);
    float cov = uWx0.w * 1.25 - 0.12;
    gWxSnow = smoothstep(0.45, 0.78, up) * smoothstep(pa - 0.12, pa + 0.12, cov) * reach;
    vec3 snowC = uWx1.w > 0.5 ? vec3(290.0, 270.0, 224.0) : vec3(325.0, 330.0, 342.0); // (fresh snow gives back three or four times the light bare ground does: past 255 before the light)
    c = mix(c, snowC * (0.93 + 0.07 * n16), gWxSnow);
  }
  // the wet film (not under the snow): the ground a good deal darker, rock less so
  gWxWet = uWx0.z * (1.0 - gWxSnow) * reach;
  if (gWxWet > 0.0) c *= 1.0 - 0.42 * gWxWet;
  // puddles where the ground is level and low (the 2 m and 8 m noises: bigger as they fill), darker under their water
  if (uWx1.x > 0.0 && up > 0.955) {
    float k2 = smoothstep(fa, fb, 2.0), k8 = smoothstep(fa, fb, 8.0);
    float pm = 0.5 * mix(0.5, lnoise(loc + vec3(3.3, 7.1, 1.9), K, 1), k2) + 0.5 * mix(0.5, lnoise(loc + vec3(11.0, 2.0, 23.0), K, 3), k8);
    float lvl = 0.3 + 0.32 * uWx1.x;
    gWxPud = smoothstep(lvl, lvl - 0.05, pm) * smoothstep(0.955, 0.985, up) * (1.0 - gWxSnow) * smoothstep(0.0, 0.15, uWx1.x) * reach;
    c = mix(c, c * 0.45, gWxPud);
  }
  // the water's normal: the film smooths the ground's bumps by half, a puddle is level, ringed by the rain where a pixel can show the rings
  vec3 nW = normalize(mix(nP, dd, 0.5));
  if (gWxPud > 0.0) {
    vec3 tilt = uWx0.x > 0.0 && foot < 0.06 ? wxRipple(loc, K, dd, uWx0.x) * (1.0 - smoothstep(0.02, 0.06, foot)) : vec3(0.0);
    nW = normalize(mix(nW, dd, gWxPud) + tilt);
  }
  gWxN = nW;
  return c;
}
// the light the water gives back: tint (0..255, the lit ground), Vv toward the eye, Lb the star, sunT the star's share of the light there
vec3 wxSheen(vec3 tint, vec3 Vv, vec3 dd, vec3 Lb, float sunT) {
  float w = max(gWxWet * 0.55, gWxPud);
  if (w <= 0.0) return tint;
  float cv = clamp(dot(Vv, gWxN), 0.0, 1.0), F = 0.02 + 0.98 * pow(1.0 - cv, 5.0);
  vec3 sky = uG[SH_HZC].xyz;
  float L = dot(sky, vec3(0.3, 0.55, 0.15));
  sky = mix(sky, vec3(L * 0.82), uWx1.y);
  if (uWx1.w > 0.5) sky *= uWx3.xyz / 255.0; // (methane: its tholin stain in what it gives back)
  tint = mix(tint, sky, clamp(F * w, 0.0, 1.0));
  vec3 Hh = normalize(Lb + Vv);
  float nh = max(dot(gWxN, Hh), 0.0);
  tint += vec3(255.0, 246.0, 230.0) * (w * 1.4 * pow(nh, 90.0) * sunT * (1.0 - uWx1.y));
  return tint;
}
`;

// ── the frame's weather for the passes that read it (render-post.js sets it once a frame from wx-here.js wxUniforms; zeros: clear and dry) ──
const ZERO = new Float32Array(16);
let frameWx = ZERO;
/** This frame's weather uniforms (16 floats: uWx0..uWx3), or null for none. */
export function setFrameWx(U) { frameWx = U && U.length === 16 ? U : ZERO; }
export const frameWxNow = () => frameWx;
export const WXG_NAMES = ['uWx0', 'uWx1', 'uWx2', 'uWx3'];
/** A program's locations of the four (null where it has none). */
export const wxLocsOf = (gl, p) => WXG_NAMES.map((n) => gl.getUniformLocation(p, n));
/** The four set on the program in use from this frame's weather (or U). */
export function wxSet(gl, L, U = frameWx) { for (let i = 0; i < 4; i++) if (L[i]) gl.uniform4f(L[i], U[i * 4], U[i * 4 + 1], U[i * 4 + 2], U[i * 4 + 3]); }

// ── the glass's water (the models' pass: gpu-models-glsl.js glassWater): the rain on it, its wet, the clock, the air's push (render-post.js wxFrame) ──
const ZERO4 = new Float32Array(4);
let glassWx = ZERO4;
export function setGlassWx(g) { glassWx = g && g.length === 4 ? g : ZERO4; }
export const glassWxNow = () => glassWx;
