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
import { SHADOW_TAPS } from '../render/ringlight.js';

/** A JS number as a GLSL float literal. */
const fl = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));
/** The shadow's taps (ringlight.js SHADOW_TAPS) as a GLSL array of vec2: the pixel's offsets (px, py), or the star's disc's (sx, sy). */
const tapArray = (name, ax, ay) => `const vec2 ${name}[${SHADOW_TAPS.length}] = vec2[${SHADOW_TAPS.length}](${SHADOW_TAPS.map((t) => `vec2(${fl(t[ax])}, ${fl(t[ay])})`).join(', ')});`;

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
const int H_VIEW = ${HEAD.VIEW}, H_BOX = ${HEAD.BOX}, H_EYE = ${HEAD.EYE}, H_AXIS = ${HEAD.AXIS}, H_LIGHT = ${HEAD.LIGHT}, H_EDGES = ${HEAD.EDGES}, H_KIND = ${HEAD.KIND}, H_TINT = ${HEAD.TINT}, H_EXTRA = ${HEAD.EXTRA};
const float TAU = 6.283185307179586;
// (scatter.js's, the same numbers: tests/forward-scatter.test.mjs reads them from here)
const float TAU_MAX_K = ${fl(RING.TAU_MAX_K)}, MU_MIN = ${fl(RING.MU_MIN)};
const float OPP_K = ${fl(RING.OPP_K)}, OPP_W = ${fl(RING.OPP_W)};
const float TRANS_K = ${fl(RING.TRANS_K)}, TRANS_FLOOR = ${fl(RING.TRANS_FLOOR)}, DUST_DIM = ${fl(RING.DUST_DIM)};
const float GLOW_K = ${fl(RING.GLOW_K)}, DUST_GEN = ${fl(RING.DUST_GEN)};
const float SHADOW_K = ${fl(RING.SHADOW_K)};
const float TERM_LO = ${fl(RING.SHADOW_TERM_LO)}, TERM_HI = ${fl(RING.SHADOW_TERM_HI)}, SHADOW_MUV = ${fl(RING.SHADOW_MUV)}, SHADOW_LIT = ${fl(RING.SHADOW_LIT)};
const int SOFT_N = ${SHADOW_TAPS.length};
${tapArray('TAP_PX', 'px', 'py')}
${tapArray('TAP_SUN', 'sx', 'sy')}
const float G_RING_DUST = ${fl(GSCAT.RING_DUST)};

layout(std140) uniform Ring { vec4 uR[RING_VEC4]; };
uniform sampler2D uColor;
uniform sampler2D uZ;
/*Z_GLSL*/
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

// ringlight.js ringShadowRay: the share of the sun's light the rings stop at a point n (a unit vector) of the ball, the ray to the sun crossing the sheet (no cut at the night side: ringShadowOn's, below); pp the radii a pixel spans there
float ringShadowRay(vec3 n, vec3 Ld, vec3 A, float pp, int nb, int ng, bool bands, float inner, float outer, float ringlets) {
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
// ringlight.js ringShadowOn: one ray, none on the night side
float ringShadowOn(vec3 n, vec3 Ld, vec3 A, float pp, int nb, int ng, bool bands, float inner, float outer, float ringlets) {
  if (dot(n, Ld) <= 0.0) return 0.0;
  return ringShadowRay(n, Ld, A, pp, nb, ng, bands, inner, outer, ringlets);
}
float smth(float a, float b, float x) { float t = clamp01((x - a) / (b - a)); return t * t * (3.0 - 2.0 * t); }
// ringlight.js ringShadowSoft: the ray taken SOFT_N times over the pixel's spot on the ball and the star's disc, each as much as the ball's own light there (eased in from the terminator), averaged. v the pixel's ray (unit); the view's right and up are (0, 1, 0) and (0, 0, 1)
float ringShadowSoft(vec3 n, vec3 v, vec3 Ld, vec3 A, float pp, float sunTan, int nb, int ng, bool bands, float inner, float outer, float ringlets) {
  float aL = dot(A, Ld);
  if (aL == 0.0) return 0.0;
  float mu0 = max(SHADOW_MUV, -dot(v, n)), reach = pp / mu0;
  if (dot(n, Ld) < TERM_LO - reach) return 0.0;
  float s0 = -dot(A, n) / aL, ia = 1.0 / abs(aL);
  if (s0 < -reach * ia) return 0.0;
  float sp = max(s0, 0.0), rr0 = length(n + Ld * sp);
  float M = 1.5 * reach * (1.0 + ia) + 2.0 * sunTan * (sp + reach * ia + 1.0);
  if (rr0 + M < inner || rr0 - M > outer) return 0.0;
  vec3 e1 = abs(Ld.z) < 0.9 ? normalize(vec3(-Ld.y, Ld.x, 0.0)) : normalize(vec3(0.0, -Ld.z, Ld.y));
  vec3 e2 = cross(Ld, e1);
  float sum = 0.0;
  for (int i = 0; i < SOFT_N; i++) {
    vec3 dl = vec3(0.0, TAP_PX[i].x, TAP_PX[i].y) * pp;
    vec3 m = normalize(n + dl + v * (dot(dl, n) / mu0));
    vec3 L = normalize(Ld + sunTan * (e1 * TAP_SUN[i].x + e2 * TAP_SUN[i].y));
    float w = smth(TERM_LO, TERM_HI, dot(m, L));
    if (w <= 0.0) continue;
    sum += w * ringShadowRay(m, L, A, pp * 0.5, nb, ng, bands, inner, outer, ringlets);
  }
  return sum / float(SOFT_N);
}
// ringlight.js planetShadow: the planet's shadow on the sheet at p, 1 inside the cylinder, its edge a smoothstep as wide as the star's disc seen from there and a pixel
float planetShadow(vec3 p, vec3 Ld, float pp, float sunTan) {
  float along = dot(p, Ld);
  if (along >= 0.0) return 0.0;
  float d = length(p - Ld * along), w = -sunTan * along + 0.5 * pp;
  if (w < 1e-9) return d < 1.0 ? 1.0 : 0.0;
  float c = clamp01((1.0 + w - d) / (2.0 * w));
  return c * c * (3.0 - 2.0 * c);
}

// the card's own (docs/ring-rocks/README.md): ice's sparkle on the sheet close up. Cells on the ring's plane a pixel's footprint across (a power of two in km, so
// they stay put as the eye moves), a few of them each holding a crystal facet turned its own way: a glint where that facet mirrors the star to the eye.
float rgH2(vec2 p) { vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float sparkle(vec3 p, float R, float ppKm, vec3 d, vec3 Ld, vec3 ax, float ice) {
  float cell = exp2(ceil(log2(max(ppKm * 1.5, 1e-4))));
  vec3 e1 = normalize(abs(ax.x) < 0.9 ? cross(ax, vec3(1.0, 0.0, 0.0)) : cross(ax, vec3(0.0, 1.0, 0.0))), e2 = cross(ax, e1);
  vec2 q = vec2(dot(p, e1), dot(p, e2)) * R / cell, id = floor(q);
  if (rgH2(id) < 1.0 - 0.06 * ice) return 0.0;
  vec3 nf = normalize(ax * (rgH2(id + 7.1) < 0.5 ? -1.0 : 1.0) + (e1 * (rgH2(id + 3.3) - 0.5) + e2 * (rgH2(id + 5.9) - 0.5)) * 1.6);
  return pow(max(dot(reflect(-Ld, nf), -normalize(d)), 0.0), 300.0);
}
// the haze inside the ring's layer: the length (km) of the eye's way to a point tKm along the ray that lies in |h| < H, the eye at height he, the ray's slope dh
float slabKm(float he, float dh, float H, float tKm) {
  if (abs(dh) < 1e-9) return abs(he) < H ? tKm : 0.0;
  float t0 = clamp((-H - he) / dh, 0.0, tKm), t1 = clamp((H - he) / dh, 0.0, tKm);
  return abs(t1 - t0);
}

void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uColor, P, 0);
  vec3 col = round(base.rgb * 255.0);
  float alpha = round(base.a * 255.0);
  float dep = zDecode(texelFetch(uZ, P, 0));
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
        float sh = ringShadowSoft(pb / nl, normalize(d), lt.xyz, ax.xyz, tB / F, uR[H_TINT].w, nb, ng, bands, ed.x, ed.y, kd.x);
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
        vec4 exN = uR[H_EXTRA];
        // (near the eye the sheet fades as the rocks stand for it; on the card, outside the layer, the unresolved particles below the rocks a carpet still: a third of it)
        float rp = ringProfile(rr, pp, nb, ng, bands, ed.x, ed.y) * ringletK(rr, pp, ed.x, ed.y, kd.x);
        float ra = rp * 0.9 * clamp01((trKm - 6.0) / 90.0);
        if (exN.w > 0.5 && abs(exN.z) > exN.x * 0.5) ra = rp * 0.9 * (0.33 + 0.67 * clamp01((trKm - 6.0) / 90.0));
        // (seen from inside a giant's air, card only: the way crosses the sheet slant, through tau / |cos| of it, so the arch low in the sky is a solid band, not a see-through streak)
        if (kd.w > 0.5 && ra > 0.0) ra = min(0.98, 1.0 - exp(-ringTau(ra) / max(abs(dA) / length(d), 0.03)));
        // (the world's shadow, its edge soft: planetShadow)
        float sc = planetShadow(p, lt.xyz, pp, uR[H_TINT].w);
        float lit = lt.w, gl = 0.0;
        vec4 bt = bands ? ringTint(rr, nb, uR[H_TINT].rgb) : vec4(uR[H_TINT].rgb, 0.0);
        if (ra > 0.0) {
          // the light on the sheet (scatter.js ringLight), the floor alone where the planet's shadow lies (scatter.js ringShadeLit)
          float kE = ra / 0.9, cT = dot(lt.xyz, d) / length(d), aL = kd.z;
          float df = bands ? bt.a : dustOfK(kE), tau = ringTau(kE) * (1.0 - df), thru = exp(-tau / max(abs(aL), MU_MIN));
          bool same = ax.w * aL >= 0.0;
          if (same) {
            float q = acos(clamp(-cT, -1.0, 1.0)) / OPP_W;
            lit = lt.w * (1.0 + OPP_K * (1.0 - df) * exp(-q * q));
          } else {
            lit = (1.0 - df) * (TRANS_FLOOR + TRANS_K * tau * thru) + df * DUST_DIM * lt.w;
          }
          gl = df * kE * GLOW_K * max(0.0, hgRel(G_RING_DUST, cT) - 1.0) * thru;
          float floorLit = same ? SHADOW_LIT : (1.0 - df) * TRANS_FLOOR + df * DUST_DIM * SHADOW_LIT;
          lit += (floorLit - lit) * sc; gl *= 1.0 - sc;
        }
        vec3 rc = bt.rgb;
        col = clamp(floor(col + (rc * lit - col) * ra + rc * gl), 0.0, 255.0);
        // (the card's own: ice crystals glinting on the lit face close up, fading out past a few thousand km)
        vec4 ex = uR[H_EXTRA];
        if (ex.w > 0.5 && ex.y > 0.05 && ra > 0.0 && ax.w * kd.z >= 0.0 && trKm < 6000.0) {
          float sp = sparkle(p, R, pp * R, d, lt.xyz, ax.xyz, ex.y) * ex.y * min(1.0, ra * 2.0) * (1.0 - sc) * (1.0 - smth(2000.0, 6000.0, trKm));
          col = clamp(floor(col + vec3(255.0, 250.0, 240.0) * sp * 1.4), 0.0, 255.0);
        }
        alpha = 255.0;
        if (ra > 0.5) dep = max(dep, iz);
      }
    }
  }
  // (the card's own: inside the ring's layer, the haze of its rocks and dust along the way through it, to what is drawn there or a long way off)
  vec4 ex = uR[H_EXTRA];
  if (ex.w > 0.5 && ex.x > 0.0 && abs(ex.z) < ex.x * 6.0 && !(pc.x < box.x || pc.y < box.y || pc.x > box.z || pc.y > box.w)) {
    vec4 eye = uR[H_EYE], ax = uR[H_AXIS], ed = uR[H_EDGES], kd = uR[H_KIND], lt = uR[H_LIGHT];
    float R = eye.w, rrE = length(eye.xyz - ax.xyz * ax.w);
    if (rrE > ed.x && rrE < ed.y) {
      float dx = (pc.x + 0.5 - vw.x / 2.0) / vw.z, dy = -(pc.y + 0.5 - vw.y / 2.0) / vw.z;
      vec3 d = normalize(vec3(1.0, dx, dy));
      float k = ringProfile(rrE, 1e-6, int(ed.z), int(ed.w), kd.y > 0.5, ed.x, ed.y) * ringletK(rrE, 1e-6, ed.x, ed.y, kd.x);
      float tKm = dep > 0.0 ? 1.0 / (dep * 1000.0) * length(vec3(1.0, dx, dy)) : ex.x * 400.0;
      float path = slabKm(ex.z, dot(d, ax.xyz), ex.x * 0.5, min(tKm, ex.x * 400.0));
      float fog = clamp((1.0 - exp(-ringTau(k) * 0.06 * path / ex.x)), 0.0, 0.75);
      if (fog > 0.0) {
        vec4 bt = kd.y > 0.5 ? ringTint(rrE, int(ed.z), uR[H_TINT].rgb) : vec4(uR[H_TINT].rgb, 0.0);
        float cT = dot(lt.xyz, d), df = bt.a, tauE = ringTau(k), muL = abs(kd.z);
        // (the layer's light at the eye's height: the lit face's, the unlit face's transmission, between them in the middle)
        float side = clamp(ex.z * sign(kd.z) / max(ex.x * 0.5, 1e-3), -1.0, 1.0), thruL = TRANS_FLOOR + TRANS_K * tauE * exp(-tauE / max(muL, MU_MIN));
        vec3 hc = bt.rgb * mix(thruL, lt.w, 0.5 + 0.5 * side) * (1.0 + df * max(0.0, hgRel(G_RING_DUST, cT) - 1.0) * 0.5);
        col = clamp(floor(col + (hc - col) * fog), 0.0, 255.0);
        alpha = 255.0;
      }
    }
  }
  oColor = vec4(col, alpha) / 255.0;
  oDepth = zEncode(dep);
}`;
