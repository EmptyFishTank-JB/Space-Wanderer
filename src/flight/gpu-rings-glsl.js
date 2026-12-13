// A world's rings, the shader (GLSL ES 3.00, WebGL2): render.js sphereFill's ring pixels (see gpu-rings.js for what they
// are), laid over what a ball's pass left on the card: its colors and its depths (the depth as the float32's four bytes in an
// RGBA8 texture, as the worlds', giants' and holes' passes write them). One triangle over the box, a pixel's ray as the
// processor makes it, and per pixel the same steps: the ray against the equator's plane, the profile (celestial.js
// ringProfile: the table's bands and gaps summed over the radii the pixel spans, the grain, or the generated ring's noise
// bands), the ringlets (ringletK), the fade near the eye, the world's shadow, the tint at the light's strength, laid over by
// the opacity, the depth taken where it's over a half; no blending and no discard, the color truncated and held to 0..255 as
// raster.js pack() does. Its numbers come in as a block (gpu-rings.js packRing) and the profile as a texture.
//
// Written to be drawn into any frame the passes share: it reads a color texture and a depth texture and writes the same two,
// knowing nothing of what drew them.
import { MAX_B, MAX_G, PROF_W, RING_VEC4, HEAD } from './gpu-rings.js';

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
// celestial.js ringTintAt: the first band that holds x, else the ring's own
vec3 ringTint(float x, int nb, vec3 own) {
  for (int i = 0; i < MAX_B; i++) {
    if (i >= nb) break;
    vec4 b = prof(i);
    if (x >= b.x && x < b.y) return texelFetch(uProf, ivec2(MAX_B + i, 0), 0).rgb;
  }
  return own;
}
// celestial.js ringletK: 1 on a ringlet, less in the narrow gap between two, blurred to their average past what a pixel can show
float ringletK(float x, float pp, float inner, float outer, float n) {
  if (n <= 0.0) return 1.0;
  float span = outer - inner, lane = 0.5 + 0.5 * cos(((x - inner) / span) * n * TAU);
  float sharp = clamp01(1.0 - (pp * n * 2.0) / span), g = 1.0 - lane;
  g *= g; g *= g;
  return 1.0 - sharp * 0.85 * g;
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
    // the plane met tr (in the world's radii) along the ray; trKm what the processor's tr is
    float tr = abs(dA) > 1e-30 ? -ax.w / dA : -1.0, trKm = tr * R;
    float iz = 1.0 / (trKm * 1000.0);
    if (tr > 0.0 && iz > dep) {
      vec3 p = eye.xyz + d * tr;
      float rr = length(p);
      if (rr > ed.x && rr < ed.y) {
        int nb = int(ed.z), ng = int(ed.w);
        bool bands = kd.y > 0.5;
        float pp = tr / (F * max(0.1, abs(dA)));
        float ra = ringProfile(rr, pp, nb, ng, bands, ed.x, ed.y) * 0.9 * clamp01((trKm - 6.0) / 90.0) * ringletK(rr, pp, ed.x, ed.y, kd.x);
        float along = dot(p, lt.xyz);
        bool shadow = along < 0.0 && length(p - lt.xyz * along) < 1.0;
        float lit = shadow ? 0.12 : lt.w;
        vec3 rc = (bands ? ringTint(rr, nb, uR[H_TINT].rgb) : uR[H_TINT].rgb) * lit;
        col = clamp(floor(col + (rc - col) * ra), 0.0, 255.0);
        alpha = 255.0;
        if (ra > 0.5) dep = max(dep, iz);
      }
    }
  }
  oColor = vec4(col, alpha) / 255.0;
  uint z = floatBitsToUint(dep);
  oDepth = vec4(uvec4(z, z >> 8u, z >> 16u, z >> 24u) & 255u) / 255.0;
}`;
