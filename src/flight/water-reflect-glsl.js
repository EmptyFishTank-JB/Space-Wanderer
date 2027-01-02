// Water reflections' shaders (water-reflect.js says what and why). Two parts:
//   - REFLECT_GLSL: the water's side, spliced into the water shaders (the near sea's seaLightN and far branch, gpu-sea-glsl.js; Nyxar's lakes and Kelvaris's leads, gpu-lakes-glsl.js):
//     one texture read, at the pixel moved by the waves' tilt, the reflected scene laid over the water's own sky term by its share (the texture's alpha is the sky's share, so a unit
//     with nothing bound, which reads (0, 0, 0, 1), changes nothing).
//   - RESOLVE_FS: the pass that makes that texture, at the reflected view's size, once a frame before the water is drawn: the planar view where it was drawn, the screen-space march
//     over the frame's depth for the rest (far water, a high eye), each faded by the water's distance.
import { FADE_M, PUSH, MAX_PUSH, BLUR, FAR_LOD } from './water-reflect.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : String(x));

/** The texture unit the reflection is read from by every water shader (no other pass binds it; the near sea's own run 0 to 15 and 20 to 23). */
export const REFLECT_UNIT = 26;

/**
 * The water's side. reflOver(sky, n, up, cr, cu, S, focal, sig2): the water's own sky term (0..255) with the reflected scene over it; n the water's normal (the waves a pixel shows: they move
 * the lookup), up its mean up, cr and cu the camera's right and up (all in one frame), S the picture's size (px), focal its focal length (px), sig2 the slopes' variance of the waves too small
 * to draw (they blur the mirror: the texture's mip). reflFar(c, mu, S): the far water's color (0..255) with the reflected scene over it by Schlick's Fresnel at the cosine mu (the far sea has
 * no normal of its own: its waves are under a pixel).
 */
export const REFLECT_GLSL = `
uniform highp sampler2D uRefl; // the water's reflection (water-reflect-view.js): rgb the reflected scene in the frame's encoding, premultiplied by its share; a the sky's share (1: nothing reflected); mipmapped
vec3 reflOver(vec3 sky, vec3 n, vec3 up, vec3 cr, vec3 cu, vec2 S, float focal, float sig2) {
  vec3 dn = n - up;
  vec2 o = clamp(vec2(dot(dn, cr), -dot(dn, cu)) * (${f(PUSH)} * focal), vec2(-${f(MAX_PUSH)} * S.y), vec2(${f(MAX_PUSH)} * S.y));
  // (the waves too small to draw blur the mirror: their slopes' spread, as an angle on the reflected view's texels, picks the mip)
  float lod = log2(max(1.0, sqrt(max(sig2, 0.0)) * focal * (float(textureSize(uRefl, 0).y) / S.y) * ${f(BLUR)}));
  vec4 r = textureLod(uRefl, clamp((gl_FragCoord.xy + o) / S, vec2(0.0), vec2(1.0)), lod);
  return sky * r.a + r.rgb * 255.0;
}
vec3 reflFar(vec3 c, float mu, vec2 S) {
  vec4 r = textureLod(uRefl, gl_FragCoord.xy / S, ${f(FAR_LOD)});
  float m = 1.0 - clamp(mu, 0.0, 1.0), m2 = m * m, F = 0.02 + 0.98 * m2 * m2 * m;
  return c * (1.0 - (1.0 - r.a) * F) + r.rgb * (255.0 * F);
}
`;

/** The near sea's calls (its block's names: the picture's size and focal length, the camera's axes in the sea's frame). */
export const REFLECT_SEA_GLSL = `${REFLECT_GLSL}
vec3 reflSky(vec3 sky, vec3 n, vec3 u, float sig2) { return reflOver(sky, n, u, uS[SH_CR].xyz, uS[SH_CU].xyz, uS[SH_VIEW].xy, uS[SH_VIEW].z, sig2); }
vec3 reflSeaFar(vec3 c, float mu) { return reflFar(c, mu, uS[SH_VIEW].xy); }
`;

/** The lakes' calls (their block's names, body frame). */
export const REFLECT_LAKES_GLSL = `${REFLECT_GLSL}
vec3 reflLake(vec3 sky, vec3 N, vec3 up, float rough) { return reflOver(sky, N, up, uL[LH_RGT].xyz, uL[LH_UPC].xyz, uL[LH_VIEW].xy, uL[LH_VIEW].z, rough); }
`;

/** The march's steps over the picture (each farther than the last by MARCH_GROW) and the refinement's halvings after a crossing. */
export const MARCH_STEPS = 24, MARCH_GROW = 1.45, REFINE = 5;
/** The lamps' streaks at night: texels over and under gathered, the brightness a lamp has past STREAK_T (the frame's encoding), their share. */
export const STREAK = 8, STREAK_T = 0.55, STREAK_K = 1.6;

/**
 * The resolve: one full-screen triangle at the reflected view's size. For each pixel, the ray of the main picture's matching pixel meets the water's sphere (or misses it: nothing);
 * the planar view's pixel there where it has something (its depth over 0), else, with the march on, the ray reflected off the mean water marched over the main frame's depth.
 * Out: rgb the reflected scene premultiplied by its share, a the sky's share.
 */
export const RESOLVE_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
uniform sampler2D uPC;   // the planar view's color (its frame's newest slot)
uniform sampler2D uPZ;   // its depth
uniform sampler2D uMC;   // the main frame's color, as the water finds it (the march)
uniform sampler2D uMZ;   // its depth
uniform vec4 uV;         // the main picture's width, height, focal length; the planar view's share (0: none drawn)
uniform vec4 uE;         // the eye's height over the water (m), the water's radius (m), 1 with the march, the march's first step (m)
uniform vec4 uF;         // the camera's axes in the water's frame (z up at the eye's nadir)
uniform vec4 uR;
uniform vec4 uU;
uniform vec4 uO;         // the target's width and height; z: the lamps' streaks (1 at night, 0 by day)
uniform vec4 uQF;        // the camera's axes in the water's frame as the planar view was drawn (this frame's, or the last frame's where its view stands for this one: water-reflect.js REUSE)
uniform vec4 uQR;
uniform vec4 uQU;
layout(location = 0) out vec4 oColor;

// the main frame's depth as a forward distance (m) at pixel p; 0 for nothing there (the sky)
float mainZ(vec2 p) { float iz = zDecode(texelFetch(uMZ, ivec2(p), 0)); return iz > 0.0 ? 1.0 / iz : 0.0; }
// a point (m from the eye, the water's frame) on the main picture: x, y pixels and its forward distance
vec3 onPic(vec3 s) {
  float z = dot(s, uF.xyz);
  return vec3(uV.x * 0.5 + uV.z * dot(s, uR.xyz) / z, uV.y * 0.5 - uV.z * dot(s, uU.xyz) / z, z);
}

void main() {
  vec2 S = uO.xy;
  vec2 P = gl_FragCoord.xy / S * uV.xy;
  float dx = (P.x - uV.x * 0.5) / uV.z, dy = -(P.y - uV.y * 0.5) / uV.z;
  vec3 v0 = uF.xyz + uR.xyz * dx + uU.xyz * dy;
  float H = uE.x, Rm = uE.y;
  float a2 = dot(v0, v0), bq = v0.z * (Rm + H), cq = H * (2.0 * Rm + H), disc = bq * bq - a2 * cq;
  oColor = vec4(0.0, 0.0, 0.0, 1.0);
  if (disc < 0.0 || bq >= 0.0) return; // (the ray misses the water: the sky's)
  float t = cq / (-bq + sqrt(disc)), vl = sqrt(a2), dist = t * vl;
  float fade = 1.0 - smoothstep(${f(FADE_M[0])}, ${f(FADE_M[1])}, dist);
  if (fade <= 0.0) return;
  // the planar view: what it holds at this pixel (anything at all: its depth over 0), where the camera's axes it was drawn with send this pixel's ray (the same pixel when they are this frame's;
  // the camera's turn since taken out where the last frame's view stands for this one; the edge's texels past the picture's edge)
  float cov = 0.0;
  vec3 col = vec3(0.0);
  ivec2 pi = ivec2(gl_FragCoord.xy);
  if (uV.w > 0.0) {
    float qz = max(dot(v0, uQF.xyz), 1e-4);
    vec2 qs = vec2(uV.x * 0.5 + uV.z * dot(v0, uQR.xyz) / qz, uV.y * 0.5 - uV.z * dot(v0, uQU.xyz) / qz) / uV.xy * S;
    pi = clamp(ivec2(floor(qs)), ivec2(0), ivec2(S) - 1);
    if (zDecode(texelFetch(uPZ, pi, 0)) > 0.0) { cov = uV.w; col = texelFetch(uPC, pi, 0).rgb; }
  }
  // lamps at night: the waves stretch a bright light's reflection into a streak down the water (what the texels over and under it have past a lamp's brightness, added)
  vec3 streak = vec3(0.0);
  if (uV.w > 0.0 && uO.z > 0.0) {
    ivec2 top = ivec2(uO.xy) - 1;
    for (int k = 1; k <= ${STREAK}; k++) {
      float w = 1.0 - float(k) / ${f(STREAK + 1)};
      vec3 a = texelFetch(uPC, clamp(pi + ivec2(0, k), ivec2(0), top), 0).rgb, b = texelFetch(uPC, clamp(pi - ivec2(0, k), ivec2(0), top), 0).rgb;
      streak += (max(a - vec3(${f(STREAK_T)}), vec3(0.0)) + max(b - vec3(${f(STREAK_T)}), vec3(0.0))) * w;
    }
    streak *= uO.z * uV.w * ${f(STREAK_K)};
  }
  // the march, where the planar view leaves anything to it: the ray off the mean water (its sphere's normal) across the main frame's depth
  if (uE.z > 0.5 && cov < 1.0) {
    vec3 qe = v0 * t, q = vec3(qe.xy, H + qe.z), u = normalize(vec3(q.xy, Rm + q.z)), v = v0 / vl;
    vec3 rr = v - 2.0 * dot(v, u) * u;
    float d = uE.w * (1.0 + dist * 0.002), dPrev = 0.0, hit = -1.0;
    for (int i = 0; i < ${MARCH_STEPS}; i++) {
      vec3 sp = onPic(qe + rr * d);
      if (sp.z < 0.5 || sp.x < 0.0 || sp.y < 0.0 || sp.x >= uV.x || sp.y >= uV.y) break; // (behind the eye, off the picture: nothing it can show)
      float zf = mainZ(sp.xy);
      if (zf > 0.0 && zf < sp.z && sp.z - zf < max(4.0, (d - dPrev) * 1.5)) { hit = d; break; }
      dPrev = d; d *= ${f(MARCH_GROW)};
    }
    if (hit > 0.0) {
      // (the crossing between the last step before it and the hit, halved a few times)
      float lo = dPrev, hi = hit;
      for (int k = 0; k < ${REFINE}; k++) {
        float m = 0.5 * (lo + hi);
        vec3 sp = onPic(qe + rr * m);
        float zf = mainZ(sp.xy);
        if (zf > 0.0 && zf < sp.z) hi = m; else lo = m;
      }
      vec3 sp = onPic(qe + rr * hi);
      vec2 e = min(sp.xy, uV.xy - sp.xy) / (0.08 * uV.y); // (faded toward the picture's edges, where what it would show is off it)
      float k = clamp(min(e.x, e.y), 0.0, 1.0) * (1.0 - cov);
      col = col + (texelFetch(uMC, ivec2(sp.xy), 0).rgb - col) * (k / max(cov + k, 1e-4));
      cov += k;
    }
  }
  cov = clamp(cov, 0.0, 1.0) * fade;
  oColor = vec4(col * cov + streak * fade, 1.0 - cov); // (premultiplied: the mips blur the reflected scene and its share together; the streaks are light added)
}`;
