// Continuum's jump on the card (GLSL ES 3.00, WebGL2): the trip's sky drawn into the one GPU frame (src/render/gpu/frame.js), in one
// pass of it. Four programs, all reading the frame's depth so the cockpit and your own ship (nearer than IZ_FAR) are left alone:
//   MIX   the picture beyond them (the live system: its worlds, its star's disc, the nebulae and constellation lines) smeared radially
//         out from the point the trip heads for as the jump begins, until even its middle is past the frame's edge (gpu-jump.js STRETCH,
//         stretchOf), faded in under the snapped stars after the switch, with a glow of the star ahead's color at that point, as strong
//         as the trip is fast;
//   BAND  the Milky Way's band and the faint field, both skies' points by their directions, the sky left behind fading as the one
//         ahead comes in (no parallax: they're far);
//   STAR  the stars by their places: each projected from the camera's place on the trip, its magnitude from its true distance,
//         drawn in the raster's own pattern (render.js drawSky: the pixel, the cross at magnitude 1.2, the halo) with a glow past
//         any sky's brightest and a streak back to where it was a shutter ago; under the stretch, a radial streak out from the point
//         ahead (gpu-jump.js streakEnds), the head moved out with it, snapping back to the exact place as it ends;
//   DUST  streaks of light streaming past the camera along the trip, as many as it is fast (none at rest: none at the ends).
// The view (size, focal length, render scale) and the camera's axes are uniforms; nothing assumes 320 x 180.
import { IZ_FAR, GLOW_FROM, MAG_LIMIT, STAR_SOFT } from './gpu-jump.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
export const JUMP_HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
uniform sampler2D uBaseZ;
uniform vec4 uView;    // W, H, focal, the render scale
uniform vec3 uF, uR, uU; // the camera's axes, the galaxy's frame
uniform float uSkyK;   // how much of the trip's sky shows (1 - the live scene's share)
uniform float uStarK;  // the trip's own stars and band (1: the live sky's are left out of the picture; 0 for the no-cut check)
uniform vec2 uCtr;     // the point the stretch is from: the star ahead on the screen (px)
const float IZ_FAR = ${f(IZ_FAR)};
const float MAG_LIMIT = ${f(MAG_LIMIT)};
vec2 project(vec3 d, float z) { return vec2(uView.x * 0.5 + uView.z * dot(d, uR) / z, uView.y * 0.5 - uView.z * dot(d, uU) / z); }
bool nearAt(ivec2 P) { return zDecode(texelFetch(uBaseZ, P, 0)) >= IZ_FAR; }
vec4 clipOf(vec2 p) { return vec4(p / uView.xy * 2.0 - 1.0, 0.0, 1.0); }
const vec4 CULL = vec4(2.0, 2.0, 0.0, 1.0);
// a pixel h under a stretch s (gpu-jump.js streakEnds): r(1 + s) + push s from the point ahead, along its line from it (the push eased in
// over soft pixels of r: a star right on the point, which has no line from it, stays a point)
vec2 stretchAt(vec2 h, float s, float push, float soft) { vec2 q = h - uCtr; float r = length(q); vec2 d = r > 1e-6 ? q / r : vec2(0.0, -1.0); float pu = soft > 0.0 ? push * smoothstep(0.0, soft, r) : push; return uCtr + d * (r * (1.0 + s) + pu * s); }
`;

/** The full picture, one triangle. */
export const MIX_VS = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
export const MIX_FS = `${JUMP_HEAD}
uniform sampler2D uBaseC;
uniform vec3 uBg;      // the dark between the stars (0..1)
uniform vec4 uBody;    // the live picture's stretch: sIn, sOut, push (px), its weight
uniform vec4 uGlow;    // the point ahead (x, y in pixels), its strength, its radius (px)
uniform vec3 uTint;    // the star ahead's color (0..1)
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oZ;
// the live picture smeared radially from the point ahead: the pixel X shows, brightest first, what sat between the radii the stretch
// carries to it (its head the inner end, fading toward the outer); the cockpit and your own ship are neither smeared nor smeared over
vec3 smear(vec2 X) {
  ivec2 sz = textureSize(uBaseC, 0);
  vec2 q = X - uCtr; float R = length(q); vec2 d = R > 1e-6 ? q / R : vec2(0.0, -1.0);
  float push = uBody.z * uView.w;
  float r0 = max(0.0, (R - push * uBody.y) / (1.0 + uBody.y)), r1 = (R - push * uBody.x) / (1.0 + uBody.x);
  vec3 acc = uBg;
  if (r1 <= 0.0) return acc;
  float n = clamp(ceil(r1 - r0) + 1.0, 1.0, 48.0);
  for (int i = 0; i < 48; i++) {
    if (float(i) >= n) break;
    float s = n > 1.0 ? float(i) / (n - 1.0) : 1.0;
    ivec2 Q = ivec2(floor(uCtr + d * mix(r0, r1, s)));
    if (Q.x < 0 || Q.y < 0 || Q.x >= sz.x || Q.y >= sz.y) continue;
    if (zDecode(texelFetch(uBaseZ, Q, 0)) >= IZ_FAR) continue;
    acc = max(acc, texelFetch(uBaseC, Q, 0).rgb * (0.15 + 0.85 * s * s));
  }
  return acc;
}
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 c = texelFetch(uBaseC, P, 0);
  float z = zDecode(texelFetch(uBaseZ, P, 0));
  if (z < IZ_FAR) {
    vec3 col = uBody.y > 0.0 ? smear(gl_FragCoord.xy) : c.rgb;
    col = mix(uBg, col, uBody.w);
    if (uGlow.z > 0.0) { vec2 q = (gl_FragCoord.xy - uGlow.xy) / uGlow.w; col += uTint * uGlow.z * exp(-dot(q, q)); }
    c.rgb = col;
  }
  oColor = vec4(min(c.rgb, vec3(1.0)), c.a);
  oZ = zEncode(z);
}`;

/** A band point: aA = direction (the galaxy's frame), alpha; aB = color (0-255), which sky (0 left, 1 ahead). One pixel (a GL point), added. */
export const BAND_VS = `${JUMP_HEAD}
uniform float uBandW;  // the sky ahead's share (the trip's k)
layout(location = 0) in vec4 aA;
layout(location = 1) in vec4 aB;
flat out vec3 vC;
void main() {
  float w = aB.w < 0.5 ? 1.0 - uBandW : uBandW, a = aA.w * w * uStarK;
  float z = dot(aA.xyz, uF);
  vC = vec3(0.0);
  if (a < 0.002 || z < 0.05) { gl_Position = CULL; return; }
  vec2 pix = floor(project(aA.xyz, z));
  gl_Position = clipOf(pix + 0.5); gl_PointSize = 1.0; // (a point: one pixel, one vertex)
  vC = aB.rgb * a / 255.0;
}`;
export const BAND_FS = `${JUMP_HEAD}
flat in vec3 vC;
layout(location = 0) out vec4 oColor;
void main() {
  if (nearAt(ivec2(gl_FragCoord.xy))) discard;
  oColor = vec4(vC, 0.0);
}`;

/**
 * A star: aA = place (ly from the source star, the galaxy's frame), absolute magnitude; aB = color (0-255), flags. uEnd 1 or 2: the
 * star left or the one ahead, from the uniforms (their places are light-minutes off at the ends: worked out in doubles). A quad
 * along its streak (tail to head), as wide as its pattern; the fragment lays the raster's pattern at the head and the streak behind.
 */
export const STAR_VS = `${JUMP_HEAD}
uniform vec3 uCam, uCamTail; // the camera's place now and a shutter ago (ly from the source star)
uniform float uK;             // the trip's share (the limit's soft edge)
uniform vec4 uFromStar, uToStar; // direction, magnitude
uniform vec4 uEndW;           // the end stars' weights (left, ahead), the streaks' strength
uniform vec4 uStr;            // the stretch: sIn, sOut, push (px at 1X), on
uniform int uEnd;
layout(location = 0) in vec4 aA;
layout(location = 1) in vec4 aB;
flat out vec4 vH;   // the head's pixel (x, y), its magnitude, alpha
flat out vec4 vT;   // the tail (x, y), the glow's radius, the streak's length
flat out vec3 vC;
float fade(float m) {
  float w = 0.3 * sin(3.14159265 * clamp(uK, 0.0, 1.0));
  if (w < 1e-3) return m <= MAG_LIMIT ? 1.0 : 0.0;
  return smoothstep(MAG_LIMIT + w, MAG_LIMIT - w, m);
}
void main() {
  vec3 d, dT; float m, ew = 1.0;
  vec3 col = aB.rgb;
  if (uEnd == 1) { d = uFromStar.xyz; dT = d; m = uFromStar.w; ew = uEndW.x; }
  else if (uEnd == 2) { d = uToStar.xyz; dT = d; m = uToStar.w; ew = uEndW.y; }
  else {
    vec3 rel = aA.xyz - uCam; float r = length(rel);
    d = rel / r; dT = normalize(aA.xyz - uCamTail);
    m = aA.w + 5.0 * log(max(r, 1e-9) / 32.6156) / log(10.0);
  }
  float a = clamp(0.25 + (MAG_LIMIT - m) / 5.0, 0.0, 1.0) * fade(m) * (uEnd == 0 ? uStarK : ew);
  float z = dot(d, uF), zT = dot(dT, uF);
  vH = vec4(0.0); vT = vec4(0.0); vC = vec3(0.0);
  if (a < 0.002 || z < 0.05) { gl_Position = CULL; return; }
  vec2 h = floor(project(d, z)) + 0.5;
  vec2 t = zT > 0.05 ? project(dT, zT) : h;
  float S = uView.w, glowR = m < ${f(GLOW_FROM)} ? min(60.0 * S, 2.0 + (${f(GLOW_FROM)} - m) * 2.5 * S) : 0.0;
  float R = max(m < 1.2 ? 2.5 : 1.0, glowR * 1.6) + 0.75;
  // the stretch (not the star ahead: it is the point the stretch is from): the head out to r(1 + sIn), the streak on out to r(1 + sOut)
  bool str = uStr.w > 0.5 && uStr.y > 0.0 && uEnd != 2;
  if (str) { float pu = uStr.z * S; vec2 h0 = h; if (uStr.x > 0.0) h = floor(stretchAt(h0, uStr.x, pu, ${f(STAR_SOFT)} * S)) + 0.5; t = stretchAt(h0, uStr.y, pu, ${f(STAR_SOFT)} * S); }
  vec2 ax = t - h; float L = length(ax), Lmax = (str ? 900.0 : 60.0) * S;
  if (L > Lmax) { t = h + ax * (Lmax / L); ax = t - h; L = Lmax; } // (a streak past a shutter's reach, or the stretch's past the frame: cut, the far side of it off the picture anyway)
  if ((uEndW.z <= 0.0 && !str) || L < 1.0) { ax = vec2(1.0, 0.0); L = 0.0; t = h; } else ax /= L;
  vec2 nrm = vec2(-ax.y, ax.x);
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  vec2 p = h - ax * R + ax * (L + 2.0 * R) * c.x + nrm * R * (c.y * 2.0 - 1.0);
  gl_Position = clipOf(p);
  vH = vec4(h, m, a); vT = vec4(t, glowR, L); vC = col / 255.0;
}`;
export const STAR_FS = `${JUMP_HEAD}
uniform vec4 uEndW;
uniform vec4 uStr;
flat in vec4 vH;
flat in vec4 vT;
flat in vec3 vC;
layout(location = 0) out vec4 oColor;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  if (nearAt(P)) discard;
  vec2 o = floor(gl_FragCoord.xy) - floor(vH.xy);
  float ax = abs(o.x), ay = abs(o.y), m = vH.z, w = 0.0;
  // the raster's own pattern (render.js drawSky put() and its halo): the pixel, the cross for the bright, the halo past 1.2
  if (ax + ay < 0.5) w = 1.0;
  if (m < 1.2) {
    if (abs(ax + ay - 1.0) < 0.5) w += 0.4;
    float kk = min(1.0, (1.2 - m) / 3.0);
    if (abs(ax - 1.0) < 0.5 && abs(ay - 1.0) < 0.5) w += 0.22 * kk;
    if ((abs(ax - 2.0) < 0.5 && ay < 0.5) || (ax < 0.5 && abs(ay - 2.0) < 0.5)) w += 0.16 * kk;
  }
  // past any sky's brightest (a star the trip passes close, the one ahead near the end): a glow
  if (vT.z > 0.0) { vec2 q = (gl_FragCoord.xy - vH.xy) / max(vT.z, 1.0); w += clamp((${f(GLOW_FROM)} - m) / 4.0, 0.0, 1.0) * 0.7 * exp(-2.0 * dot(q, q)); }
  // the streak back to where it was a shutter ago, fading toward its tail
  if (vT.w >= 1.0) {
    vec2 ab = vT.xy - vH.xy, ap = gl_FragCoord.xy - vH.xy;
    float t = clamp(dot(ap, ab) / dot(ab, ab), 0.0, 1.0), dd = length(ap - ab * t);
    float k = uStr.w > 0.5 ? 0.9 / (1.0 + vT.w / (120.0 * uView.w)) : uEndW.z * 0.8 / (1.0 + vT.w / 30.0); // (the stretch's long streaks kept brighter along their length)
    if (t > 0.0) w += k * (1.0 - smoothstep(0.3, 1.0, dd)) * pow(1.0 - t, 1.5);
  }
  if (w <= 0.0) discard;
  oColor = vec4(vC * vH.w * w, 0.0);
}`;

/** The streaks streaming past: no attributes, each from its instance's hash, in a tube about the trip's line round the camera. */
export const DUST_VS = `${JUMP_HEAD}
uniform vec3 uTravel;  // the trip's direction (the galaxy's frame)
uniform vec4 uDust;    // how far the streaks have come, the trip's speed (0..1), their length, their count
uniform vec3 uTint;
flat out vec4 vA;      // head (x, y), tail (x, y)
flat out vec4 vC;      // color, alpha
uint hsh(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; x ^= x >> 16; return x; }
float h01(uint i, uint k) { return float(hsh(i * 7919u + k * 104729u + 17u) & 0xffffffu) / 16777215.0; }
void main() {
  uint i = uint(gl_InstanceID);
  vec3 T = uTravel, e1 = normalize(cross(T, abs(T.z) < 0.9 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0))), e2 = cross(T, e1);
  float rho = 0.35 + 2.6 * h01(i, 1u) * h01(i, 1u), th = 6.2831853 * h01(i, 2u);
  float zz = 14.0 * fract(h01(i, 3u) - uDust.x * (0.6 + 0.8 * h01(i, 4u))) - 1.5;
  vec3 P = rho * (cos(th) * e1 + sin(th) * e2) + zz * T, Q = P + T * uDust.z * (0.4 + h01(i, 5u));
  float z = dot(P, uF), zq = dot(Q, uF);
  vA = vec4(0.0); vC = vec4(0.0);
  float a = 0.6 * uDust.y * uSkyK * (0.2 + 0.8 * h01(i, 6u) * h01(i, 6u)) * smoothstep(12.5, 7.0, zz) * smoothstep(0.1, 0.8, z);
  if (a < 0.004 || z < 0.1 || zq < 0.1) { gl_Position = CULL; return; }
  vec2 h = project(P, z), t = project(Q, zq), ax = t - h;
  float L = max(length(ax), 0.001); ax /= L;
  vec2 nrm = vec2(-ax.y, ax.x);
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  gl_Position = clipOf(h - ax + ax * (L + 2.0) * c.x + nrm * 1.25 * (c.y * 2.0 - 1.0));
  vA = vec4(h, t); vC = vec4(mix(uTint, vec3(1.0), 0.35 + 0.4 * h01(i, 7u)), a);
}`;
export const DUST_FS = `${JUMP_HEAD}
flat in vec4 vA;
flat in vec4 vC;
layout(location = 0) out vec4 oColor;
void main() {
  if (nearAt(ivec2(gl_FragCoord.xy))) discard;
  vec2 ab = vA.zw - vA.xy, ap = gl_FragCoord.xy - vA.xy;
  float t = clamp(dot(ap, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0), dd = length(ap - ab * t);
  float w = (1.0 - smoothstep(0.25, 1.0, dd)) * (1.0 - t * 0.85);
  if (w <= 0.0) discard;
  oColor = vec4(vC.rgb * vC.a * w, 0.0);
}`;
