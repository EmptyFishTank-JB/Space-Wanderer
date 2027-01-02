// A world with seas on the graphics card (GLSL ES 3.00, WebGL2): render.js sphereFill's pixels for a world with seas, clouds
// and air (its seaS branch), at every pixel: its land as ever, its water as sea-draw.js seaFar shades it, its clouds'
// sheet (cloudSheet), the haze down through its air (hazeOver), the limb, the glow of its own, the air's rim and the halo
// round it, drawn over the raster's own colors and depths by the same rules as the worlds' shader (gpu-worlds-glsl.js):
// the raster is read as it was (base and baseZ) and written back whole, no blending and no discard, the color truncated
// and held to 0..255 as raster.js pack() does, the depth back as its float32's four bytes. Its numbers come in as a
// block (gpu-ocean.js packOcean); the textures (the map's face, its clouds, glow and open-water mask, the sea's depth, the
// clouds' billow table, the light's tables, Blackwater's storm) are gpu-ocean-draw.js's, read texel by texel (texelFetch)
// and blended by hand, as the processor reads them. The sea's functions are sea-draw.js's, each in its own steps: where a
// table's lookup is nearest or bilinear it is here, the hash and the noise in uint arithmetic as gfx.js has them.

import { AIR_GLSL } from '../render/scatter.js';
import { GLSL_LIGHT } from './lighting.js';
import { AERIAL_GLSL } from './aerial-glsl.js';
import { WHITECAP_U } from './sea.js';

/** One triangle covering the screen, from the vertex's index alone (no buffers). */
export const OCEAN_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

/**
 * The part of the shader every pass over the sea shares (the near sea's, gpu-sea-glsl.js, reads it too): the block and the samplers, the
 * clouds, the water's light (seaLight, seaFar), the haze; everything up to the world's own pixel. It declares oColor and oDepth.
 */
export const OCEAN_LIB = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

// (gpu-ocean.js's, the same numbers: tests/gpu-ocean.test.mjs reads them from here)
const int OH_N = 24;
const int OH_LIQA = 21, OH_LIQB = 22, OH_LIQC = 23;   // (the sea's liquid: gpu-ocean.js putLiquid)
const int CLOUDS = 1;
const int GLOWTEX = 2;
const int DETAIL = 4;
const int ATMO = 8;
const int HALO = 16;
const int LIMB = 32;
const int CUMULUS = 64;
const int STORM = 128;
const int HAZE = 256;
const int LSHADE = 512;
const int TEX_WI = 384;
const int TEX_HI = 192;
const float TEX_W = 384.0;
const float TEX_H = 192.0;
const float TAU = 6.283185307179586;
const float PI = 3.141592653589793;
const int TAB_FRES = 0;
const int TAB_SUN = 1;
const int TAB_ROUGH = 2;
const int TAB_BELTS = 26;
const int RL_M = 48;
const int RL_S = 24;
const float RL_SMAX = 0.6;
// (sea-draw.js's, sea.js's and coast.js's own)
const float CLOUD_H = 2000.0;
const float SHADE_FOOT = 700.0;
const float CU_KM = 2.4;
const float DETAIL_K = 0.6666666666666666;
const float HZ = 1200.0;
const float KAPPA = 1.25;
// (the sea's liquid: its numbers in the block, liquid.js; water's are what these were)
#define WATER_N (uO[OH_LIQA].w)
#define FOAM_A (uO[OH_LIQC].w)
const float STORM_AX = 15000.0;
const float STORM_AY = 12500.0;
#define DEEP (uO[OH_LIQA].rgb)
const vec3 SAND = vec3(0.66, 0.62, 0.5);
const vec3 ROCK = vec3(0.2, 0.26, 0.2);
#define KD (uO[OH_LIQB].rgb)
const vec2 COX = vec2(0.003, 5.12e-3);
// (the air's forward scattering: scatter.js's numbers and lobe, the processor's own)
${AIR_GLSL}
${GLSL_LIGHT}

layout(std140) uniform Ocean { vec4 uO[OH_N]; };
uniform sampler2D uBase;
uniform sampler2D uBaseZ;
/*Z_GLSL*/
uniform sampler2D uFace;
uniform sampler2D uAux;
uniform sampler2D uDepth;
uniform sampler2D uDetail;
uniform sampler2D uTab;
uniform sampler2D uStorm;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;

int FLAGS;
float FSD;      // the air's dust (scatter.js dustOf), 0 where it has none
float KM;       // the clouds' radius (km)
float KSEED;    // their seed
float OFF;      // their drift (texels)
float SEAK;
float CU, CUP, CUMEAN, KMT;

// gfx.js hash(): Math.imul's products are uint multiplication's low 32 bits, its >>> uint's >>
float hash3(int x, int y, int s) {
  uint h = uint(x) * 374761393u + uint(y) * 668265263u + uint(s) * 2147483647u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return float(h ^ (h >> 16u)) / 4294967296.0;
}
float corner(ivec3 c, int i, int j, int k, int s) { return hash3(c.x + i + (c.z + k) * 7919, c.y + j, s); }
float lerp(float a, float b, float t) { return a + (b - a) * t; }
// gfx.js noise3()
float noise3(vec3 p, int s) {
  vec3 p0 = floor(p), t = p - p0;
  t = t * t * (3.0 - 2.0 * t);
  ivec3 c = ivec3(p0);
  return lerp(
    lerp(lerp(corner(c, 0, 0, 0, s), corner(c, 1, 0, 0, s), t.x), lerp(corner(c, 0, 1, 0, s), corner(c, 1, 1, 0, s), t.x), t.y),
    lerp(lerp(corner(c, 0, 0, 1, s), corner(c, 1, 0, 1, s), t.x), lerp(corner(c, 0, 1, 1, s), corner(c, 1, 1, 1, s), t.x), t.y),
    t.z);
}
float cl01(float x) { return x <= 0.0 ? 0.0 : x >= 1.0 ? 1.0 : x; }

// ───────── the seabed's own pattern under shallow water (card only; docs/coast-blur): sand, and rock and weed in patches ─────────
// One octave: n (noise, 0 to 1; the two-noise sum's share over its middle goes as 0.5 + 2.6 bias near it) cut at its middle (+ bias) into patches whose edge is a pixel wide where the cell spans several pixels (crisp at any height and angle), faded to the patches'
// mean share where the cell shrinks under three pixels (so nothing shimmers, and nothing switches: the mean is what the pixel would average to). foot: the pixel's size, cell: the octave's, the same unit.
float bedOct(float n, float cell, float foot, float bias) {
  float mean = clamp(0.5 + bias * 2.6, 0.0, 1.0), k = clamp(cell / (foot * 3.0) - 1.0, 0.0, 1.0);
  if (k <= 0.0) return mean;
  float w = clamp(foot / cell, 0.02, 0.6) * 0.2;
  return mean + (smoothstep(-w, w, n - 0.5 + bias) - mean) * k;
}
// How much of the floor at a point t of the map's frame is rock and weed (0 sand, 1 all of it), for waterBody's rock: patches of 2.4 km, 480 m and 96 m, each edge broken by the next finer noise,
// on the world's sphere (meters: R km in uO[8].x). Their mean is 0.35, the share the sea far off always had, which is what a pixel wider than the 96 m patches sees: the ball from orbit unchanged.
float bedRockFar(vec3 t, float footM) {
  float Rm = uO[8].x * 1000.0, r = 0.1047; // (0.35 - 0.84 x the octaves' mean share, 0.292: 0.35 exactly where all three are under a pixel)
  int sd = int(KSEED * 7.0) + 4111;
  float cell = 2400.0, wgt = 0.42;
  for (int q = 0; q < 3; q++) {
    vec3 p = t * (Rm / cell);
    float n = 0.62 * noise3(p, sd + q * 13) + 0.38 * noise3(p * 3.1 + 17.0, sd + q * 13 + 5);
    r += wgt * bedOct(n, cell, footM, -0.08);
    cell *= 0.2; wgt = q == 0 ? 0.24 : 0.18;
  }
  return clamp(r, 0.0, 1.0);
}

// ───────── the clouds (sea-draw.js cloudCover, cumulusAt, stormAt, cloudAt, cloudSheet) ─────────
float detailN(float x, float y) {
  float fi = floor(x), fj = floor(y);
  float a = x - fi, b = y - fj;
  a = a * a * (3.0 - 2.0 * a); b = b * b * (3.0 - 2.0 * b);
  int i = int(fi), j = int(fj);
  int i0 = i & 255, i1 = (i + 1) & 255, r0 = j & 255, r1 = (j + 1) & 255;
  float p00 = texelFetch(uDetail, ivec2(i0, r0), 0).r, p10 = texelFetch(uDetail, ivec2(i1, r0), 0).r;
  float p01 = texelFetch(uDetail, ivec2(i0, r1), 0).r, p11 = texelFetch(uDetail, ivec2(i1, r1), 0).r;
  float p = p00 + (p10 - p00) * a, q = p01 + (p11 - p01) * a;
  return p + (q - p) * b;
}
float cosLat(int j) { return max(0.05, cos((float(min(j, TEX_HI - 1)) / (TEX_H - 1.0) - 0.5) * PI)); }
float cloudTex(int i, int j) { return floor(texelFetch(uAux, ivec2(i, j), 0).r * 255.0 + 0.5); }

// the map's cover with no detail (cloudCover with a footprint no octave resolves: 1e9 m, whatever the world's size, so its octave loop adds nothing): cloudCover's own steps, no loop
float cloudBase(float fu, float fv) {
  if (fu < 0.0 || fu >= TEX_W) fu -= TEX_W * floor(fu / TEX_W);
  fv = clamp(fv, 0.0, TEX_H - 1.001);
  int i0 = min(int(fu), TEX_WI - 1), j0 = int(fv);
  int i1 = i0 + 1 < TEX_WI ? i0 + 1 : 0;
  float wu = fu - float(i0), wv = fv - float(j0);
  float base = ((cloudTex(i0, j0) * (1.0 - wu) + cloudTex(i1, j0) * wu) * (1.0 - wv) + (cloudTex(i0, j0 + 1) * (1.0 - wu) + cloudTex(i1, j0 + 1) * wu) * wv) / 255.0;
  return base <= 0.002 ? 0.0 : cl01(base);
}
float cloudCover(float fu, float fv, float footM, int octaves) {
  if (fu < 0.0 || fu >= TEX_W) fu -= TEX_W * floor(fu / TEX_W);
  fv = clamp(fv, 0.0, TEX_H - 1.001);
  int i0 = min(int(fu), TEX_WI - 1), j0 = int(fv);
  int i1 = i0 + 1 < TEX_WI ? i0 + 1 : 0;
  float wu = fu - float(i0), wv = fv - float(j0);
  float base = ((cloudTex(i0, j0) * (1.0 - wu) + cloudTex(i1, j0) * wu) * (1.0 - wv) + (cloudTex(i0, j0 + 1) * (1.0 - wu) + cloudTex(i1, j0 + 1) * wu) * wv) / 255.0;
  if (base <= 0.002) return 0.0;
  float env = 3.2 * base * (1.0 - base) + 0.15;
  float cell = ((PI * KM) / (TEX_H - 1.0) / DETAIL_K) * cosLat(j0), k = DETAIL_K, amp = 0.9, d = 0.0;
  float foot = (footM / 1000.0) * 1.5, o = KSEED * 5.3;
  for (int q = 0; q < 5; q++) {
    if (q >= octaves) break;
    float w = cell / foot - 1.0;
    if (w <= 0.0) break;
    d += (w < 1.0 ? w : 1.0) * amp * (detailN(fu * k + o + float(q) * 137.3, fv * k + o + float(q) * 71.9) - 0.5);
    cell *= 0.25; k *= 4.0; amp *= 0.62;
  }
  return cl01(base + d * env);
}

// one cumulus cell of a lattice (cumulusAt's): its cloud at (gx, gy) cells, where it beats best (no loop in here: the loops that walk the cells are flat, docs/engine/d3d-shaders.md)
void cuCellStep(float gx, float gy, int i, int j, int s, float bil, float soft, inout float best) {
  if (hash3(i, j, s) > CUP) return;
  float cx = float(i) + 0.12 + 0.76 * hash3(i, j, s + 2), cy = float(j) + 0.12 + 0.76 * hash3(i, j, s + 4), R = 0.16 + 0.26 * hash3(i, j, s + 6);
  float ex = gx - cx, ey = gy - cy, d = sqrt(ex * ex + ey * ey) / R, v = (1.0 - d + 0.35 * bil) / soft;
  if (v > 0.0) { float c = v >= 1.0 ? 1.0 : v * v * (3.0 - 2.0 * v); if (c > best) best = c; }
}
// the cumulus cover: two lattices (the second turned), the most cloud of the nine cells round the point on each, the higher of the two (sea-draw.js cumulusAt). The 18 cells in one flat loop, the
// first lattice's nine, then the second's, di fastest, as the two calls of the old nested loops had them: the most of all 18 is the higher of the two lattices' most
float cumulusAt(float x, float y, float footKm) {
  float fk = footKm / CU_KM;
  if (fk >= 0.4) return CUMEAN;
  float bil = detailN(x / 0.45 + 13.1, y / 0.45 + 7.7) - 0.5, soft = 0.14 + fk * 0.8, best = 0.0;
  float gx0 = x / CU_KM, gy0 = y / CU_KM, gx1 = (0.8 * x - 0.6 * y) / (CU_KM * 0.71) + 17.3, gy1 = (0.6 * x + 0.8 * y) / (CU_KM * 0.71) + 5.9;
  int i0 = int(floor(gx0)), j0 = int(floor(gy0)), i1 = int(floor(gx1)), j1 = int(floor(gy1));
  for (int n = 0; n < 18; n++) {
    int k = n / 9, m = n - 9 * k;
    cuCellStep(k == 0 ? gx0 : gx1, k == 0 ? gy0 : gy1, (k == 0 ? i0 : i1) + m % 3 - 1, (k == 0 ? j0 : j1) + m / 3 - 1, k == 0 ? 601 : 701, bil, soft, best);
  }
  best *= 0.92;
  return fk > 0.12 ? best + (CUMEAN - best) * ((fk - 0.12) / 0.28) : best;
}

float stormAt0(float x, float y) {
  float u = x / STORM_AX, v = y / STORM_AY, r2 = u * u + v * v;
  if (r2 > 2.2) return 0.0;
  float r = sqrt(r2) * (1.0 + 0.28 * (detailN(x / 2600.0 + 51.7, y / 2600.0 + 3.1) - 0.5) + 0.12 * (detailN(x / 900.0 + 7.7, y / 900.0 + 33.3) - 0.5));
  float k = (1.12 - r) / 0.3;
  return k <= 0.0 ? 0.0 : k >= 1.0 ? 1.0 : k * k * (3.0 - 2.0 * k);
}
// (Blackwater's cloud on its grid of nodes, bilinear between; a point off the grid worked out as it stands)
float stormAt(float x, float y) {
  float u = x / STORM_AX, v = y / STORM_AY;
  if (u * u + v * v > 2.25) return 0.0;
  vec4 g0 = uO[19], g1 = uO[20];
  float fx = (x - g1.x) / g0.z, fy = (y - g1.y) / g0.z;
  int i = int(floor(fx)), j = int(floor(fy));
  if (i < 0 || j < 0 || i >= int(g0.x) - 1 || j >= int(g0.y) - 1) return stormAt0(x, y);
  float a = fx - float(i), b = fy - float(j);
  float n00 = texelFetch(uStorm, ivec2(i, j), 0).r, n10 = texelFetch(uStorm, ivec2(i + 1, j), 0).r;
  float n01 = texelFetch(uStorm, ivec2(i, j + 1), 0).r, n11 = texelFetch(uStorm, ivec2(i + 1, j + 1), 0).r;
  return (n00 * (1.0 - a) + n10 * a) * (1.0 - b) + (n01 * (1.0 - a) + n11 * a) * b;
}
float stormCover(vec3 t) {
  vec4 n0 = uO[16];
  float w = dot(t, n0.xyz);
  if (w < 0.995) return 0.0;
  float x = (n0.w * dot(t, uO[17].xyz)) / w - uO[20].z, y = (n0.w * dot(t, uO[18].xyz)) / w - uO[20].w;
  return stormAt(x, y);
}

// how much cloud there is at a point: the map's, the cumulus, the storm: one sheet (sea-draw.js cloudAt)
float cloudAt(float fu, float fv, vec3 t, float footM, int octaves) {
  float a = (FLAGS & CLOUDS) != 0 ? cloudCover(fu + OFF, fv, footM, octaves) : 0.0;
  if ((FLAGS & CUMULUS) != 0) {
    int j = fv < 0.0 ? 0 : fv > TEX_H - 1.0 ? TEX_HI - 1 : int(fv);
    float cl = cosLat(j), c = cumulusAt(mod(fu + OFF, TEX_W) * KMT * cl, fv * KMT, footM / 1000.0);
    a = a + c - a * c;
  }
  if ((FLAGS & STORM) != 0) { float s = stormCover(t); if (s > 0.0) a = a + s - a * s; }
  return a;
}
// how many texels an offset (km, in the map's frame) from a point moves it (sea-draw.js offTexel)
vec2 offTexel(vec3 t, vec3 o) {
  float r2 = t.x * t.x + t.y * t.y;
  if (r2 < 0.0025) r2 = 0.0025;
  float rr = sqrt(r2);
  return vec2(((-o.x * t.y + o.y * t.x) / (r2 * KM)) * (TEX_W / TAU), ((-(o.x * t.x + o.y * t.y) * t.z + o.z * r2) / (rr * KM)) * ((TEX_H - 1.0) / PI));
}
float cloudSheet(vec3 t, float fu, float fv, vec3 v, float footM) {
  float mu = -dot(v, t);
  if (mu < 0.0005) mu = 0.0005;
  float s = min(CLOUD_H / 1000.0 / mu, 165.0);
  vec2 o = offTexel(t, -v * s);
  return cloudAt(fu + o.x, fv + o.y, t - v * (s / KM), footM, 5);
}

// ───────── the water's light (sea-draw.js) ─────────
// (the table is water's; another liquid's is it remapped to run from its own F0 straight down to 1 grazing: water's, unchanged)
float fresnelTab(float c);
float fresnelOf(float c) { float t = fresnelTab(c), f0 = uO[OH_LIQB].w; return t + (f0 - 0.0201) * (1.0 - t) / (1.0 - 0.0201); }
float fresnelTab(float c) {
  if (!(c > 0.0)) return 1.0;
  if (c >= 1.0) return texelFetch(uTab, ivec2(1024, TAB_FRES), 0).r;
  float f = c * 1024.0;
  int i = int(f);
  float a = texelFetch(uTab, ivec2(i, TAB_FRES), 0).r, b = texelFetch(uTab, ivec2(i + 1, TAB_FRES), 0).r;
  return a + (b - a) * (f - float(i));
}
float smithOf(float c, float al) {
  float nu = c / (sqrt(max(1e-6, 1.0 - c * c)) * al);
  if (nu >= 1.6) return 1.0;
  return 1.0 / (1.0 + (1.0 - 1.259 * nu + 0.396 * nu * nu) / (3.535 * nu + 2.181 * nu * nu));
}
float glintK(float g) {
  float f = (g / (1.0 + g)) * 1024.0;
  int i = int(f);
  float a = texelFetch(uTab, ivec2(i, TAB_FRES), 0).g, b = texelFetch(uTab, ivec2(i + 1, TAB_FRES), 0).g;
  return a + (b - a) * (f - float(i));
}
vec3 roughAt(int a, int b) { return texelFetch(uTab, ivec2(a, TAB_ROUGH + b), 0).rgb; }
// the rough sea's reflectance at mu, sigma: [the sky's share, the sea's share, how much higher] (roughRefl)
vec3 roughRefl(float mu, float sigma) {
  float fa = sqrt(mu > 0.002 ? (mu < 1.0 ? mu : 1.0) : 0.002) * float(RL_M - 1), fb = (sigma > 0.0 ? (sigma < RL_SMAX ? sigma : RL_SMAX) : 0.0) / RL_SMAX * float(RL_S - 1);
  int a = int(fa), b = int(fb);
  if (a > RL_M - 2) a = RL_M - 2;
  if (b > RL_S - 2) b = RL_S - 2;
  float u = fa - float(a), v = fb - float(b);
  return (roughAt(a, b) * (1.0 - u) + roughAt(a + 1, b) * u) * (1.0 - v) + (roughAt(a, b + 1) * (1.0 - u) + roughAt(a + 1, b + 1) * u) * v;
}
${AERIAL_GLSL}
float expN(float x) { return x >= 16.0 ? 0.0 : x <= 0.0 ? 1.0 : exp(-float(int(x * 256.0)) / 256.0); }
// the water's own color over a floor depthM deep (waterBody): into rgb; w the floor's share of it
vec4 waterBody(float depthM, float cv, float cs, float rock) {
  if (!(depthM > 0.02)) depthM = 0.02;
  if (cv < 0.3) cv = 0.3;
  if (cs < 0.3) cs = 0.3;
  float path = depthM * (1.0 / cv + 1.0 / cs);
  vec3 out3, bedc;
  float bed = 0.0, all = 0.0;
  for (int q = 0; q < 3; q++) {
    float T = expN(KD[q] * path), A = SAND[q] + (ROCK[q] - SAND[q]) * rock, b = 255.0 * KAPPA * A * T;
    out3[q] = DEEP[q] * (1.0 - T) + b; bed += b; all += out3[q];
  }
  return vec4(out3, all > 0.0 ? bed / all : 0.0);
}
// (the ball's fine map sets this: the water's depth from the fine heights, so a shore the map draws sharp shoals as it does: min'd with the coarse map's; -1 for none)
float HID = -1.0;
float depthAt(float fu, float fv) {
  if (fu < 0.0 || fu >= TEX_W) fu -= TEX_W * floor(fu / TEX_W);
  fv = clamp(fv, 0.0, TEX_H - 1.001);
  int i0 = min(int(fu), TEX_WI - 1), j0 = int(fv), i1 = i0 + 1 < TEX_WI ? i0 + 1 : 0;
  float a = fu - float(i0), b = fv - float(j0);
  return (texelFetch(uDepth, ivec2(i0, j0), 0).r * (1.0 - a) + texelFetch(uDepth, ivec2(i1, j0), 0).r * a) * (1.0 - b) + (texelFetch(uDepth, ivec2(i0, j0 + 1), 0).r * (1.0 - a) + texelFetch(uDepth, ivec2(i1, j0 + 1), 0).r * a) * b;
}
// the open water's color varied a little (waterMottle): the factor on it
float waterMottle(float fu, float fv, float footM) {
  int jj = fv < 0.0 ? 0 : fv > TEX_H - 1.0 ? TEX_HI - 1 : int(fv);
  float cell = ((PI * KM) / (TEX_H - 1.0) / DETAIL_K) * cosLat(jj), k = DETAIL_K * 4.0, d = 0.0, amp = 0.09;
  cell *= 0.25;
  float foot = (footM / 1000.0) * 1.5, o = KSEED * 3.1 + 29.0;
  for (int q = 0; q < 2; q++) {
    float w = cell / foot - 1.0;
    if (w <= 0.0) break;
    d += (w < 1.0 ? w : 1.0) * amp * (detailN(fu * k + o, fv * k + o) - 0.5);
    cell *= 0.25; k *= 4.0; amp *= 0.6;
  }
  return d != 0.0 ? 1.0 + d : 1.0;
}
float beltWind(float latRad, float k) {
  float a = min(90.0, abs((latRad * 180.0) / PI));
  int i = 1;
  for (int q = 1; q < 10; q++) if (i < 10 && texelFetch(uTab, ivec2(i, TAB_BELTS), 0).r < a) i++;
  vec3 A = texelFetch(uTab, ivec2(i - 1, TAB_BELTS), 0).rgb, B = texelFetch(uTab, ivec2(i, TAB_BELTS), 0).rgb;
  float t = (a - A.x) / (B.x - A.x), e = A.y + (B.y - A.y) * t, n = A.z + (B.z - A.z) * t, U = sqrt(e * e + n * n) * k;
  return U > 0.5 ? U : 0.5;
}

// the sea's light at a point (seaLight): n = u = the point's up in the map's frame here
vec3 seaLight(vec3 W, float bed, vec3 n, vec3 v, vec3 L, float sig2, vec3 skyC, float skyA, float lit, float whitecap) {
  float mu = -dot(v, n);
  if (mu < 0.001) mu = 0.001;
  float lam = dot(L, n), lamN = lam;
  float sunE = lsSunSoft(lam) * lit, sk0 = lam * 2.5 + 0.3, skyK = skyA * cl01(sk0);
  float amb = 0.03 + 0.12 * skyK, E = sunE + amb;
  float sigma = sqrt(sig2 > 0.0 ? sig2 : 0.0);
  vec3 RR = roughRefl(mu, sigma);
  vec3 rv = v + 2.0 * mu * n;
  float rel = dot(rv, n) + RR.z;
  rel = rel < 0.0 ? 0.0 : rel > 1.0 ? 1.0 : rel;
  vec3 SKY = skyLight(skyC, skyK, rel, dot(rv, L), FSD);
  float Fs = RR.x, Fd = RR.y, F = Fs + Fd, kb = (1.0 - F) * E, kd = Fd * E * 0.5;
  vec3 c = W * (kb + kd) + SKY * Fs;
  if (lam > 0.0 && lamN > 0.0) {
    vec3 h = L - v;
    h /= length(h);
    float cb = dot(h, n), s2 = sig2 > 0.0004 ? sig2 : 0.0004;
    if (cb > 0.05) {
      float c2 = cb * cb, e = (1.0 - c2) / c2 / s2;
      if (e < 30.0) {
        float p = exp(-e) / (PI * s2), Fh = fresnelOf(dot(h, L)), al = sqrt(s2);
        float gl = ((PI * Fh * p) / (4.0 * mu * c2 * c2)) * smithOf(mu, al) * smithOf(lamN, al) * lit;
        float K = glintK(gl);
        int q = int((lam > 1.0 ? 1.0 : lam) * 255.0);
        vec3 sun = texelFetch(uTab, ivec2(q, TAB_SUN), 0).rgb;
        c += vec3(sun.x > c.x ? (sun.x - c.x) * K : 0.0, sun.y > c.y ? (sun.y - c.y) * K : 0.0, sun.z > c.z ? (sun.z - c.z) * K : 0.0);
      }
    }
  }
  if (whitecap > 0.0) { float w = whitecap * 0.6, fl = FOAM_A * 255.0 * E + 0.1 * SKY.z; c += vec3(fl - c.x, fl - c.y, fl * 1.02 - c.z) * w; }
  return c;
}

// the sea far off (seaFar): a point's up t in the map's frame, its texels, the eye's ray v to it, the sun L, the pixel's size (m), the cloud over it
vec3 seaFar(vec3 t, float fu, float fv, vec3 v, vec3 L, float footM, float cloudA) {
  float lam = dot(L, t);
  float mu = -dot(v, t);
  if (mu < 0.001) mu = 0.001;
  float n2 = WATER_N * WATER_N, cv = sqrt(max(0.0, 1.0 - (1.0 - mu * mu) / n2)), cs = sqrt(max(0.0, 1.0 - (1.0 - lam * lam) / n2));
  float dm = depthAt(fu, fv);
  if (HID >= 0.0) dm = min(dm, HID);
  vec4 wb = waterBody(dm, cv, cs, dm < 60.0 ? bedRockFar(t, footM) : 0.35); // (the floor's own patches where it shows through: docs/coast-blur)
  vec3 W = wb.xyz * waterMottle(fu, fv, footM);
  float cl0 = 0.0, lit = 1.0;
  if ((FLAGS & (CLOUDS | CUMULUS | STORM)) != 0) {
    cl0 = (FLAGS & CLOUDS) != 0 ? cloudBase(fu + OFF, fv) : 0.0;
    if (lam > 0.02) {
      float s = min(CLOUD_H / 1000.0 / lam, 165.0);
      vec2 o = offTexel(t, L * s);
      lit = 1.0 - 0.72 * cloudAt(fu + o.x, fv + o.y, t + L * (s / KM), footM > SHADE_FOOT ? footM : SHADE_FOOT, 2);
    }
  }
  float U = beltWind(asin(clamp(t.z, -1.0, 1.0)), SEAK) * (uO[14].w > 0.5 ? 1.0 + cl0 : 1.0);
  vec3 sky = uO[13].xyz;
  vec3 c = seaLight(W, wb.w, t, v, L, COX.x + COX.y * U, sky, uO[13].w, lit, 3.84e-6 * pow(min(U, ${WHITECAP_U}.0), 3.41));
  if (cloudA > 0.0) {
    float sh = 0.03 + lsSunSoft(lam) + fsSilver(dot(v, L), lam);
    c += (uO[9].xyz * sh - c) * cloudA;
  }
  return c;
}
// how much of the map is open water round a point (sea.js wetFrac)
float wetFrac(float fu, float fv) {
  int i0 = min(int(fu), TEX_WI - 1), j0 = int(fv), i1 = (i0 + 1) % TEX_WI, j1 = min(TEX_HI - 1, j0 + 1);
  float a = fu - float(i0), b = fv - float(j0);
  float m00 = floor(texelFetch(uAux, ivec2(i0, j0), 0).b * 255.0 + 0.5), m10 = floor(texelFetch(uAux, ivec2(i1, j0), 0).b * 255.0 + 0.5);
  float m01 = floor(texelFetch(uAux, ivec2(i0, j1), 0).b * 255.0 + 0.5), m11 = floor(texelFetch(uAux, ivec2(i1, j1), 0).b * 255.0 + 0.5);
  return (m00 * (1.0 - a) + m10 * a) * (1.0 - b) + (m01 * (1.0 - a) + m11 * a) * b;
}
vec3 faceAt(int i, int j) { return floor(texelFetch(uFace, ivec2(i, j), 0).rgb * 255.0 + 0.5); }

// ───────── the fine map's shelf, one piece of GLSL for the ball and the near sea (the way aerial-glsl.js is shared) ─────────
// the fine map of a plate world (celestial.js plateHiGen: 1024 x 512, RGBA8: its color, its height as a code in alpha, 128 the sea's level, 1000 to the relief unit), read with the card's own
// filtering. uHiK: x 1 where the world has one, y the terrain's seed, z its roughness's factor, w its relief in meters
uniform sampler2D uHi;
uniform vec4 uHiK;
const float HIWF = 1024.0, HIHF = 512.0;
float hiHeight(vec2 st) { return (textureLod(uHi, st, 0.0).a * 255.0 - 128.0) / 1000.0; }
float fbmg(vec3 p, int s, int oct) {
  float a = 0.5, f = 1.0, v = 0.0, n = 0.0;
  for (int i = 0; i < 3; i++) { if (i >= oct) break; v += a * noise3(p * f, s + i * 31); n += a; a *= 0.5; f *= 2.03; }
  return v / n;
}
// a point's color from the fine map, and how much of it is water: the coast is where the filtered height crosses the sea's level (a contour, sharp and smooth at any zoom); the ground's own fine terms
// (terrain.js shape: the folded noises, as many octaves as a pixel can show) are added to the water's depth (the shelf's floor), not to the coast. bp: the point in the map's frame, foot: the pixel's size in
// the world's radii (the ball: t * sqrt(a) / F; the sea: the distance over the focal length over the radius). c: out, the color; HID is set for the water's depth (m): the shelf the ball and the
// near sea both show, from the same heights. Needs uHiK.x > 0.5.
float hiShelf(vec3 bp, float foot, out vec3 c) {
  float lat = asin(clamp(bp.z, -1.0, 1.0)), lon = atan(bp.y, bp.x);
  float x = lon / TAU; if (x < 0.0) x += 1.0;
  vec2 st = vec2(x + 0.5 / HIWF, ((lat / PI + 0.5) * (HIHF - 1.0) + 0.5) / HIHF);
  float footTex = foot * HIWF / TAU;
  float lod = max(0.0, log2(max(footTex * 0.7, 1.0)));
  vec4 s0 = textureLod(uHi, st, lod);
  c = s0.rgb * 255.0;
  float dl = clamp(footTex * 0.7, 0.05, 1.5);
  float u0 = (s0.a * 255.0 - 128.0) / 1000.0, ux = hiHeight(st + vec2(dl / HIWF, 0.0)), uy = hiHeight(st + vec2(0.0, dl / HIHF));
  float gr = abs(ux - u0) + abs(uy - u0), u = u0;
  if (abs(u0) < 0.16) {
    vec3 T = vec3(bp.x, bp.z, bp.y);
    int sd = int(uHiK.y);
    float kM = clamp((1.0 / 40.0) / (foot * 1.5) - 1.0, 0.0, 1.0), kR = clamp((1.0 / 300.0) / (foot * 1.5) - 1.0, 0.0, 1.0), kH = clamp((1.0 / 2500.0) / (foot * 1.5) - 1.0, 0.0, 1.0);
    float mid = (fbmg(T * 40.0, sd + 5, 3) - 0.5) * kM;
    float ridge = mix(0.28, 0.5 - abs(fbmg(T * 300.0, sd + 7, 3) - 0.5) * 2.0, kR);
    float hill = kH > 0.0 ? (fbmg(T * 2500.0, sd + 9, 2) - 0.5) * kH : 0.0;
    float rough = (0.32 + 0.68 * clamp((u0 - 0.02) / 0.5, 0.0, 1.0)) * uHiK.z;
    u += rough * (mid * 0.3 + ridge * 0.24 * (0.5 + max(0.0, mid) * 3.0) + hill * 0.08);
    // (and the ground's last term, world3d.js rawRelief's bump: up to 20 m in cells of a few hundred meters, there when a pixel is under ~180 m: the shore a pixel shows from low down has its fine edge,
    // as the mesh's does; the ball at 300 km never reaches it)
    float kB = clamp((1.0 / 30000.0) / (foot * 1.5) - 1.0, 0.0, 1.0);
    if (kB > 0.0) u += (noise3(T * 30000.0, sd + 11) - 0.5) * min(20.0 / uHiK.w, 0.0025) * kB;
  }
  HID = max(0.0, -u) * uHiK.w;
  // (the coast is the map's own contour, u0: where the game puts it, wetAt's terrainUnit(fine = false) < 0, the same line the near mesh's sunk cells follow. The fine terms are the ground's, added to the
  // land's heights and to the water's depth, never to where the sea ends: with them in the contour the shelf drew water over low land the game stands on, flat plains the mesh then showed as pale lobes in it)
  return clamp(0.5 - u0 / max(gr, 0.0015), 0.0, 1.0);
}
float hiWorld(vec3 bp, float t, float a, float F, out vec3 c) { return hiShelf(bp, t * sqrt(a) / F, c); }
// the water's depth (m) under a point of the map's frame, from the fine map: HID (-1 where the world has no fine map). The near sea's: the shelf at the pixel's own size
float shelfDepth(vec3 bp, float foot) {
  if (uHiK.x < 0.5) { HID = -1.0; return -1.0; }
  vec3 c;
  hiShelf(bp, foot, c);
  return HID;
}
`;

export const OCEAN_FS = OCEAN_LIB + `
// the open-water mask's share round a point as the ball reads it (wetFrac's, but where the block says so: uO[4].w texels west, uO[5].w how far toward the nearest texel's boxes, footTex the pixel in
// texels): a map world of terrain version 1, whose wetAt (the game's sea, the mesh's) is the nearest texel by floor and round, half a texel east of the bilinear's middles (handoff-fade.js maskRead)
float maskShare(float fu, float fv, float footTex) {
  float off = uO[4].w, sh = uO[5].w;
  if (off == 0.0 && sh <= 0.0) return wetFrac(fu, fv);
  float gu = fu - off;
  if (gu < 0.0) gu += TEX_W;
  int i0 = min(int(gu), TEX_WI - 1), j0 = int(fv), i1 = (i0 + 1) % TEX_WI, j1 = min(TEX_HI - 1, j0 + 1);
  float a = gu - float(i0), b = fv - float(j0);
  float w = max(1.0 - sh, footTex); // (the ramp between two texels' middles, in texels: 1 the bilinear, toward 0 the boxes with a pixel's ramp)
  if (w < 1.0) { a = clamp((a - 0.5) / w + 0.5, 0.0, 1.0); b = clamp((b - 0.5) / w + 0.5, 0.0, 1.0); }
  float m00 = floor(texelFetch(uAux, ivec2(i0, j0), 0).b * 255.0 + 0.5), m10 = floor(texelFetch(uAux, ivec2(i1, j0), 0).b * 255.0 + 0.5);
  float m01 = floor(texelFetch(uAux, ivec2(i0, j1), 0).b * 255.0 + 0.5), m11 = floor(texelFetch(uAux, ivec2(i1, j1), 0).b * 255.0 + 0.5);
  return (m00 * (1.0 - a) + m10 * a) * (1.0 - b) + (m01 * (1.0 - a) + m11 * a) * b;
}
// the world's pixel (render.js sphereFill, the seaS branch): bp its point turned with it, nn the same from the eye's axes,
// d the pixel's ray (1, dx, dy), mu the cosine to the eye, t how far along the ray (in its radius), a |d|^2, F the focal length
vec3 worldColor(vec3 bp, vec3 nn, vec3 d, float mu, float t, float a, float F) {
  float R = uO[8].x;
  float lat = asin(clamp(bp.z, -1.0, 1.0)), lon = atan(bp.y, bp.x);
  float fu = (lon / TAU) * TEX_W;
  if (fu < 0.0) fu += TEX_W;
  if (fu >= TEX_W) fu -= TEX_W;
  float fv = clamp((lat / PI + 0.5) * (TEX_H - 1.0), 0.0, TEX_H - 1.001);
  int i0 = min(int(fu), TEX_WI - 1), j0 = int(fv), i1 = (i0 + 1) % TEX_WI, j1 = min(j0 + 1, TEX_HI - 1);
  float wu = fu - float(i0), wv = fv - float(j0);
  vec3 c = (faceAt(i0, j0) * (1.0 - wu) + faceAt(i1, j0) * wu) * (1.0 - wv) + (faceAt(i0, j1) * (1.0 - wu) + faceAt(i1, j1) * wu) * wv;
  float footM = (t * R * 1000.0 * sqrt(a)) / F;
  float wf = maskShare(fu, fv, footM / (TAU * R * 1000.0 / TEX_W));
  if (uHiK.x > 0.5) wf = hiWorld(bp, t, a, F, c);
  vec3 Ld = uO[6].xyz;
  float lam = dot(nn, Ld);
  float il = 1.0 / sqrt(a);
  vec3 w = vec3(dot(d, uO[3].xyz), dot(d, uO[4].xyz), dot(d, uO[5].xyz)) * il;
  // (a world drawn from a map, no fine map: the coast is the open-water mask's half-way contour, anti-aliased over the pixel's own footprint, not the mask's bilinear share blended over a whole texel:
  // that was a shore a hundred km wide on Earth from a few thousand km down, and the near mesh's coast (wetAt, the map's own) came in sharp at the handoff in one frame. A pixel wider than a texel
  // keeps the share as it was: docs/approach-snaps)
  if (uHiK.x <= 0.5 && wf > 0.0 && wf < 1.0) { float hw = clamp(0.5 * footM / (TAU * R * 1000.0 / TEX_W), 0.03, 0.5); wf = smoothstep(0.5 - hw, 0.5 + hw, wf); }
  float ca = (FLAGS & (CLOUDS | CUMULUS | STORM)) != 0 ? cloudSheet(bp, fu, fv, w, footM) : 0.0;
  float sh = 0.03 + lsSunSoft(lam), shG = sh;
  // (the clouds' shadow on the land: the sea's own rule (seaFar), as the near mesh has it from the same sheet: the sun's ray up to the sheet 2 km over the point, a footprint of 700 m at least)
  if ((FLAGS & LSHADE) != 0 && lam > 0.02) {
    float ss = min(CLOUD_H / 1000.0 / lam, 165.0);
    vec3 Lm = uO[7].xyz;
    vec2 so = offTexel(bp, Lm * ss);
    shG = 0.03 + lsSunSoft(lam) * (1.0 - 0.72 * cloudAt(fu + so.x, fv + so.y, bp + Lm * (ss / KM), footM > SHADE_FOOT ? footM : SHADE_FOOT, 2));
  }
  vec3 CC = uO[9].xyz;
  if (wf < 1.0) {
    if ((FLAGS & DETAIL) != 0) {
      float foot = (t * R) / F, dk = 0.0, Fq = 96.0;
      for (int q = 0; q < 4; q++) {
        float cell = R / Fq, ww = cell / (foot * 1.5) - 1.0;
        if (ww <= 0.0) break;
        dk += min(1.0, ww) * 0.15 * (noise3(bp * Fq, int(uO[8].w) + q) - 0.5);
        Fq *= 4.0;
      }
      c *= 1.0 + dk;
    }
    c = c * (1.0 - ca) * shG + CC * (sh * ca);
    if (ca > 0.0) c += CC * (fsSilver(dot(w, uO[7].xyz), lam) * ca);
  }
  if (wf > 0.0) c += (seaFar(bp, fu, fv, w, uO[7].xyz, footM, ca) - c) * wf;
  if ((FLAGS & HAZE) != 0) {
    vec4 hz = hazeOver(uO[14].x, mu, nn, d, Ld, uO[13].xyz, uO[13].w);
    c += (hz.xyz - c) * hz.w;
  }
  if ((FLAGS & LIMB) != 0) {
    float lw = pow(max(0.0, 1.0 - mu), 1.25) * 0.85 * clamp(lam * 1.3 + 0.45, 0.0, 1.0);
    c += (uO[11].xyz - c) * lw;
  }
  if ((FLAGS & GLOWTEX) != 0) {
    float gl = floor(texelFetch(uAux, ivec2(i0, j0), 0).g * 255.0 + 0.5) / 255.0;
    if (gl > 0.0) c += uO[12].xyz * (gl * (0.6 + 0.6 * (1.0 - clamp(sh, 0.0, 1.0))));
  }
  if ((FLAGS & ATMO) != 0) {
    float m = 1.0 - mu;
    float rim = m * m * m * uO[9].w * clamp(lam + 0.35, 0.0, 1.0);
    c += (uO[10].xyz - c) * rim;
    float wb = fsBack(FSD, dot(w, uO[7].xyz), m * m * m, lam);
    if (wb > 0.0) c += mix(uO[10].xyz, FS_TINT, FS_TINTK) * wb;
  }
  return c;
}

void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uBase, P, 0);
  vec3 col = floor(base.rgb * 255.0 + 0.5);
  float alpha = floor(base.a * 255.0 + 0.5);
  float dep = zDecode(texelFetch(uBaseZ, P, 0));
  vec2 pc = vec2(P);
  vec4 box = uO[1];
  if (!(pc.x < box.x || pc.y < box.y || pc.x > box.z || pc.y > box.w)) {
    FLAGS = int(uO[11].w);
    KM = uO[8].y; KSEED = uO[8].z;
    SEAK = uO[14].y; OFF = uO[14].z; FSD = uO[12].w;
    CU = uO[15].x; CUP = uO[15].y; CUMEAN = uO[15].z; KMT = uO[15].w;
    float W = uO[0].x, H = uO[0].y, F = uO[0].z;
    float dx = (pc.x + 0.5 - W / 2.0) / F, dy = -(pc.y + 0.5 - H / 2.0) / F;
    vec3 d = vec3(1.0, dx, dy);
    float a = 1.0 + dx * dx + dy * dy;
    vec4 e2 = uO[2];
    vec3 oc = e2.xyz;
    float c2 = e2.w, R = uO[8].x;
    float bq = dot(oc, d);
    vec3 cx = cross(oc, d);
    float q2 = dot(cx, cx);
    float disc = a - q2;
    bool hit = false;
    if (disc >= 0.0) {
      float t = c2 / (-bq + sqrt(disc));
      if (t > 0.0) {
        float iz = 1.0 / (t * R * 1000.0);
        // (the handoff's band, uO[3].w: the ball drawn as it was above the handoff, its depth taken on the sphere zR of its radius, the lowest the ground goes, so the near world lies in front of it:
        // handoff-fade.js. Where the ray passes over that sphere (the limb's last pixel) a hair behind the ball's own)
        float zR = uO[3].w;
        if (zR > 0.0) { float dz = a * zR * zR - q2, tz = dz >= 0.0 ? (c2 + 1.0 - zR * zR) / (-bq + sqrt(dz)) : -1.0; iz = tz > 0.0 ? 1.0 / (tz * R * 1000.0) : iz * 0.999; }
        if (iz > dep) {
          hit = true;
          vec3 nn = oc + d * t;
          vec3 bp = vec3(dot(nn, uO[3].xyz), dot(nn, uO[4].xyz), dot(nn, uO[5].xyz));
          float mu = -dot(nn, d) / sqrt(a);
          col = clamp(floor(worldColor(bp, nn, d, mu, t, a, F)), 0.0, 255.0);
          alpha = 255.0;
          dep = iz;
        }
      }
    }
    if (!hit && (FLAGS & HALO) != 0) {
      // the air: a glow round the limb, lit on the day side
      float tc = -bq / a;
      if (tc > 0.0 && dep < 1.0 / (tc * R * 1000.0)) {
        float aD = uO[10].w, hmin = sqrt(max(0.0, q2 / a)) - 1.0;
        if (hmin < aD && hmin > 0.0) {
          vec3 q = oc + d * tc;
          float lit = clamp(dot(q, uO[6].xyz) / length(q) + 0.3, 0.0, 1.0);
          float k = 1.0 - hmin / aD;
          float w = k * k * uO[9].w * 0.85 * lit;
          // (and the air lit from behind, the star's light scattered forward along the limb: scatter.js)
          float wb = fsBack(FSD, dot(d, uO[6].xyz) / sqrt(a), k * k, dot(q, uO[6].xyz) / length(q));
          if (w > 0.004 || wb > 0.004) { col = clamp(floor(col + uO[10].xyz * w + mix(uO[10].xyz, FS_TINT, FS_TINTK) * wb), 0.0, 255.0); alpha = 255.0; }
        }
      }
    }
  }
  oColor = vec4(col, alpha) / 255.0;
  oDepth = zEncode(dep);
}`;
