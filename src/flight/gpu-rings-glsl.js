// A world's rings, the shader (GLSL ES 3.00, WebGL2): render.js sphereFill's ring pixels (see gpu-rings.js for what they
// are), laid over what a ball's pass left on the card: its colors and its depths (the depth as the float32's four bytes in an
// RGBA8 texture, as the worlds', giants' and holes' passes write them). One triangle over the box, a pixel's ray as the
// processor makes it, and per pixel the same steps: the ray against the equator's plane, the profile (celestial.js
// ringProfile: the table's bands and gaps summed over the radii the pixel spans, the grain, or the generated ring's noise
// bands), the ringlets (ringletK), the fade near the eye, the world's shadow, the tint at the light on the sheet (scatter.js
// ringLight: the lit face with the ice's opposition surge, the unlit face's transmission, each band's dust forward-scattering
// toward the sun, that last added over the blend), laid over by the opacity, the depth taken where it's over a half; before
// them the rings' shadow on the ball, from the depth the ball left (ringlight.js ringShadowOn); no blending and no discard, the
// color truncated and held to 0..255 as raster.js pack() does. Its numbers come in as a block (gpu-rings.js packRing) and the profile as a texture.
//
// Written to be drawn into any frame the passes share: it reads a color texture and a depth texture and writes the same two,
// knowing nothing of what drew them.
import { MAX_B, MAX_G, PROF_W, RING_VEC4, HEAD } from './gpu-rings.js';
import { RING, G as GSCAT } from '../render/scatter.js';

/** A JS number as a GLSL float literal. */
const fl = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));

/** One triangle covering the screen, from the vertex's index alone (no buffers). */
export const RING_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

export const RING_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

// (gpu-rings.js's, the same numbers: tests/gpu-rings.test.mjs reads them from here)
const int MAX_B = ${MAX_B};
const int MAX_G = ${MAX_G};
const int PROF_W = ${PROF_W};
const int RING_VEC4 = ${RING_VEC4};
const int H_VIEW = ${HEAD.VIEW}, H_BOX = ${HEAD.BOX}, H_EYE = ${HEAD.EYE}, H_AXIS = ${HEAD.AXIS}, H_LIGHT = ${HEAD.LIGHT}, H_EDGES = ${HEAD.EDGES}, H_KIND = ${HEAD.KIND}, H_TINT = ${HEAD.TINT};
const float TAU = 6.283185307179586;
// (scatter.js's, the same numbers: tests/forward-scatter.test.mjs reads them from here)
const float TAU_MAX_K = ${fl(RING.TAU_MAX_K)}, MU_MIN = ${fl(RING.MU_MIN)};
const float OPP_K = ${fl(RING.OPP_K)}, OPP_W = ${fl(RING.OPP_W)};
const float TRANS_K = ${fl(RING.TRANS_K)}, TRANS_FLOOR = ${fl(RING.TRANS_FLOOR)}, DUST_DIM = ${fl(RING.DUST_DIM)};
const float GLOW_K = ${fl(RING.GLOW_K)}, DUST_GEN = ${fl(RING.DUST_GEN)};
const float SHADOW_K = ${fl(RING.SHADOW_K)};
const float G_RING_DUST = ${fl(GSCAT.RING_DUST)};

layout(std140) uniform Ring { vec4 uR[RING_VEC4]; };
uniform sampler2D uColor;
uniform sampler2D uZ;
uniform sampler2D uProf;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;

float clamp01(float v) { return clamp(v, 0.0, 1.0); }
// gfx.js hash(): Math.imul's products are uint multiplication's low 32 bits, its >>> uint's >>
float rgHash(int x, int y, int s) {
  uint h = uint(x) * 374761393u + uint(y) * 668265263u + uint(s) * 2147483647u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return float(h ^ (h >> 16u)) / 4294967296.0;
}
// gfx.js noise3(x, 0, 0, s): the lattice's other two axes fall on whole numbers, so only its x lerp is left
float rgNoise(float x, int s) {
  float x0 = floor(x), t = x - x0;
  t = t * t * (3.0 - 2.0 * t);
  int i = int(x0);
  float a = rgHash(i, 0, s), b = rgHash(i + 1, 0, s);
  return a + (b - a) * t;
}
vec4 prof(int i) { return texelFetch(uProf, ivec2(i, 0), 0); }

// celestial.js ringProfile(G, x, perPx): the opacity x radii out, perPx the radii a pixel spans there
float ringProfile(float x, float pp, int nb, int ng, bool bands, float inner, float outer) {
  if (!bands) {
    float band = rgNoise(x * 14.0, 3);
    return clamp01(0.25 + band * 0.75) * (x < inner + 0.12 ? 0.5 : 1.0) * (abs(x - (inner + outer) * 0.55) < 0.05 ? 0.2 : 1.0);
  }
  float lo = x - pp * 0.5, hi = x + pp * 0.5, sum = 0.0;
  for (int i = 0; i < MAX_B; i++) {
    if (i >= nb) break;
    vec4 b = prof(i);
    float ov = min(hi, b.y) - max(lo, b.x);
    if (ov > 0.0) sum += ov * b.z;
  }
  for (int j = 0; j < MAX_G; j++) {
    if (j >= ng) break;
    vec4 g = prof(2 * MAX_B + j);
    float ov = min(hi, g.y) - max(lo, g.x);
    if (ov > 0.0) sum -= ov * g.z;
  }
  float k = max(0.0, sum / pp);
  if (k <= 0.0) return 0.0;
  // (the ringlets within a band: a grain about 100 km across, seen only where a pixel is finer than it)
  float grain = clamp01(1.0 - pp * 1200.0);
  return grain > 0.0 ? clamp01(k * (1.0 + grain * 0.5 * (rgNoise(x * 600.0, 11) - 0.5))) : k;
}
// celestial.js ringTintAt and scatter.js bandDust: the first band that holds x, its tint and its dust fraction (the texel's
// fourth number); else the ring's own and no dust
vec4 ringTint(float x, int nb, vec3 own) {
  for (int i = 0; i < MAX_B; i++) {
    if (i >= nb) break;
    vec4 b = prof(i);
    if (x >= b.x && x < b.y) return texelFetch(uProf, ivec2(MAX_B + i, 0), 0);
  }
  return vec4(own, 0.0);
}
// scatter.js: the Henyey-Greenstein phase relative to 90 degrees, a generated ring's dust from its opacity, the optical depth of an opacity
float hgRel(float g, float c) { float a = 1.0 + g * g; return pow(a / (a - 2.0 * g * c), 1.5); }
float dustOfK(float k) { return DUST_GEN * pow(1.0 - clamp01(k), 1.5); }
float ringTau(float k) { return -log(1.0 - min(max(k, 0.0), TAU_MAX_K)); }
// celestial.js ringletK: 1 on a ringlet, less in the narrow gap between two, blurred to their average past what a pixel can show
float ringletK(float x, float pp, float inner, float outer, float n) {
  if (n <= 0.0) return 1.0;
  float span = outer - inner, lane = 0.5 + 0.5 * cos(((x - inner) / span) * n * TAU);
  float sharp = clamp01(1.0 - (pp * n * 2.0) / span), g = 1.0 - lane;
  g *= g; g *= g;
  return 1.0 - sharp * 0.85 * g;
}

// ringlight.js ringShadowOn: the share of the sun's light the rings stop at a point n (a unit vector) of the ball; pp the radii a pixel spans there
float ringShadowOn(vec3 n, vec3 Ld, vec3 A, float pp, int nb, int ng, bool bands, float inner, float outer, float ringlets) {
  if (dot(n, Ld) <= 0.0) return 0.0;
  float aL = dot(A, Ld);
  if (aL == 0.0) return 0.0;
  float s = -dot(A, n) / aL;
  if (s <= 0.0) return 0.0;
  float rr = length(n + Ld * s);
  if (!(rr > inner && rr < outer)) return 0.0;
  float mu = abs(aL), p = pp / max(0.1, mu);
  float k = ringProfile(rr, p, nb, ng, bands, inner, outer) * ringletK(rr, p, inner, outer, ringlets);
  if (!(k > 0.0)) return 0.0;
  float df = bands ? ringTint(rr, nb, vec3(0.0)).a : dustOfK(k);
  return SHADOW_K * (1.0 - exp(-ringTau(k) * (1.0 - df) / max(mu, MU_MIN)));
}

void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uColor, P, 0);
  vec3 col = round(base.rgb * 255.0);
  float alpha = round(base.a * 255.0);
  uvec4 zb = uvec4(round(texelFetch(uZ, P, 0) * 255.0));
  float dep = uintBitsToFloat(zb.x | (zb.y << 8u) | (zb.z << 16u) | (zb.w << 24u));
  vec4 vw = uR[H_VIEW], box = uR[H_BOX];
  float W = vw.x, H = vw.y, F = vw.z;
  vec2 pc = vec2(P);
  if (!(pc.x < box.x || pc.y < box.y || pc.x > box.z || pc.y > box.w)) {
    // the pixel's ray as the processor's (y down the raster), in the eye's axes: forward, right, up
    float dx = (pc.x + 0.5 - W / 2.0) / F, dy = -(pc.y + 0.5 - H / 2.0) / F;
    vec3 d = vec3(1.0, dx, dy);
    vec4 eye = uR[H_EYE], ax = uR[H_AXIS], lt = uR[H_LIGHT], ed = uR[H_EDGES], kd = uR[H_KIND];
    float R = eye.w, dA = dot(ax.xyz, d);
    int nb = int(ed.z), ng = int(ed.w);
    bool bands = kd.y > 0.5;
    // the rings' shadow on the ball, found from the depth it left: a point on the unit sphere
    if (dep > 0.0) {
      float tB = 1.0 / (dep * 1000.0) / R;
      vec3 pb = eye.xyz + d * tB;
      float nl = length(pb);
      if (abs(nl - 1.0) < 0.003) {
        float sh = ringShadowOn(pb / nl, lt.xyz, ax.xyz, tB / F, nb, ng, bands, ed.x, ed.y, kd.x);
        if (sh > 0.0) col = floor(col * (1.0 - sh));
      }
    }
    // the plane met tr (in the world's radii) along the ray; trKm what the processor's tr is
    float tr = abs(dA) > 1e-30 ? -ax.w / dA : -1.0, trKm = tr * R;
    float iz = 1.0 / (trKm * 1000.0);
    if (tr > 0.0 && iz > dep) {
      vec3 p = eye.xyz + d * tr;
      float rr = length(p);
      if (rr > ed.x && rr < ed.y) {
        float pp = tr / (F * max(0.1, abs(dA)));
        float ra = ringProfile(rr, pp, nb, ng, bands, ed.x, ed.y) * 0.9 * clamp01((trKm - 6.0) / 90.0) * ringletK(rr, pp, ed.x, ed.y, kd.x);
        float along = dot(p, lt.xyz);
        bool shadow = along < 0.0 && length(p - lt.xyz * along) < 1.0;
        float lit = shadow ? 0.12 : lt.w, gl = 0.0;
        vec4 bt = bands ? ringTint(rr, nb, uR[H_TINT].rgb) : vec4(uR[H_TINT].rgb, 0.0);
        if (!shadow && ra > 0.0) {
          // the light on the sheet (scatter.js ringLight)
          float kE = ra / 0.9, cT = dot(lt.xyz, d) / length(d), aL = kd.z;
          float df = bands ? bt.a : dustOfK(kE), tau = ringTau(kE) * (1.0 - df), thru = exp(-tau / max(abs(aL), MU_MIN));
          if (ax.w * aL >= 0.0) {
            float q = acos(clamp(-cT, -1.0, 1.0)) / OPP_W;
            lit = lt.w * (1.0 + OPP_K * (1.0 - df) * exp(-q * q));
          } else {
            lit = (1.0 - df) * (TRANS_FLOOR + TRANS_K * tau * thru) + df * DUST_DIM * lt.w;
          }
          gl = df * kE * GLOW_K * max(0.0, hgRel(G_RING_DUST, cT) - 1.0) * thru;
        }
        vec3 rc = bt.rgb;
        col = clamp(floor(col + (rc * lit - col) * ra + rc * gl), 0.0, 255.0);
        alpha = 255.0;
        if (ra > 0.5) dep = max(dep, iz);
      }
    }
  }
  oColor = vec4(col, alpha) / 255.0;
  uint z = floatBitsToUint(dep);
  oDepth = vec4(uvec4(z, z >> 8u, z >> 16u, z >> 24u) & 255u) / 255.0;
}`;
