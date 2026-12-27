// The unified planet terrain on the graphics card (GLSL ES 3.00, WebGL2): gpu-terrain.js says what and why. Programs:
//   HEIGHT_VS + HEIGHT_FS  one patch's heights into a layer of a float texture (35 x 35 samples: its 33 x 33 vertices and a border of one): the height function of terrain.js + world3d.js (relief) in GLSL
//   TERRAIN_VS + TERRAIN_FS  the patches, one instanced draw: a patch's grid and skirt from the vertex's index alone, the heights and offsets read from the layers, the geomorph, the light and haze
//
// WHAT IS PORTED of relief() (world3d.js reliefOver / rawRelief): the plates' fields (the cube map, bicubic, the two faces' cross-fade at an edge: terrain.js sample), shape() whole (the fbm octaves, the
// folded belts, plateaus, the shelf and slope of the sea floor, the ridged mountains, the islands, the rivers' valleys and lakes carved from the drainage raster), the fine octaves, the coast's blend, the
// 30000-per-radian bump, the craters, the world's sea (a plate world's where the smooth ground is below 0, a map world's from its sea mask), the sea's level and the land's least height. A world with no plates takes
// rawRelief's own noise formula. NOT PORTED: a settlement's levelled flat (body.flats: a city's apron is flat in relief(), not in the card's mesh), and the sea's own floor (the ocean pass draws the sea).
// Every noise is world3d.js's hash (the same integer arithmetic: a uint's wrap is Math.imul's) on the same lattice, so the heights agree with relief() to float32's rounding (tests/gpu-terrain.test.mjs).
import { WXG_DECL, WXG_LIB } from './gpu-wx-ground-glsl.js';
import { GLSL_LIGHT } from './lighting.js';
import { AERIAL_GLSL } from './aerial-glsl.js';
import { AIR_GLSL } from '../render/scatter.js';
import { NEAR } from '../walk/raster.js';
import { SH, GROUND_VEC4, MAX_GRIDS, MAX_LAMPS } from './gpu-ground.js';
import { N, NS, INST_TEXELS, MORPH0, MAX_ISL, MAX_CRATERS } from './gpu-terrain.js';
import { TEX_W, TEX_H, HI_W, HI_H } from '../render/celestial.js';
import { MATERIAL_SURFACE } from './gpu-terrain-materials.js';
import { SHADOW_LIB } from './gpu-terrain-shadow.js';
import { LIGHT3_LIB } from './gpu-terrain-light.js';
import { DRY_LIB } from './gpu-terrain-dry-glsl.js';
import { DRY_LOOK_LIB } from './gpu-terrain-dry-look.js';
import { IMP_LIB } from './gpu-terrain-impact-glsl.js';
import { RIV_LIB } from './gpu-terrain-river-glsl.js';
import { RIV_LOOK_LIB } from './gpu-terrain-river-look.js';
import { IMP_LOOK_LIB } from './gpu-terrain-impact-look.js';
import { DECAL_LIB } from './gpu-terrain-decal-glsl.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
const DEFS = [
  ...Object.entries(SH).filter(([k]) => k !== 'N').map(([k, v]) => `#define SH_${k} ${v}`),
  `#define GR_N ${GROUND_VEC4}`, `#define MAXG ${MAX_GRIDS}`, `#define MAXL ${MAX_LAMPS}`, `#define S_NEAR ${f(NEAR)}`, `#define GN ${N}`, `#define NS ${NS}`, `#define INST_TEXELS ${INST_TEXELS}`,
  `#define MORPH0 ${f(MORPH0)}`, `#define MAX_ISL ${MAX_ISL}`, `#define MAX_CR ${MAX_CRATERS}`, `#define TEX_WF ${f(TEX_W)}`, `#define TEX_HF ${f(TEX_H)}`, `#define HI_WF ${f(HI_W)}`, `#define HI_HF ${f(HI_H)}`,
].join('\n');

const PREC = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
${DEFS}
`;

/**
 * The height function. Inputs (uniforms): uGrid (the plates' cube map: RGBA32F, 72 x 72, six layers), uRiv (the drainage's valley and lake raster, RG32F 1024 x 512), uIsl (the islands: two texels each),
 * uCrat (the craters: two texels each), uSea (a map world's sea mask, R8 TEX_W x TEX_H), and the numbers uT0..uT3 and the world's axes. terrainAt(n) takes a body-fixed unit direction and returns the
 * ground's height in km over the sea's level as relief() does (hKm), and a signed number for where the sea is (wetM: under 0 is open sea; for a plate world the smooth ground's height in meters, for a map
 * world the mask's bilinear share (a half less the mask's bilinear share: under 0 where it is mostly sea), times 1000).
 */
export const HEIGHT_LIB = `
uniform highp sampler2DArray uGrid;
uniform highp sampler2D uRiv;
uniform highp sampler2D uIsl;
uniform highp sampler2D uCrat;
uniform highp sampler2D uSea;
uniform vec4 uT0; // x: 1 where the world has plates, y: the world's relief (km), z: the plates' seed, w: the world's seed (body.seed)
uniform vec4 uT1; // k1, k2, stripe, shift (the plates')
uniform vec4 uT2; // x: the ice world's flag, y: the sea (0 none, 1 a map's mask, 2 the plates'), z: the rivers' carve on, w: the craters' count
uniform vec4 uT3; // x: the islands' count, y: the world's radius (km)
uniform vec3 uE1; uniform vec3 uAX; uniform vec3 uE2;
uniform vec4 uFlatN[32]; // (the settlements' flats: xyz the middle's direction, w the radius, km)
uniform float uFlatH[32]; // (their heights, km)
uniform int uFlats;
const float PI = 3.14159265359;
float hsh3(int x, int y, int s) {
  uint h = uint(x) * 374761393u + uint(y) * 668265263u + uint(s) * 2147483647u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return float(h ^ (h >> 16)) / 4294967296.0;
}
float vnoise(vec3 p, int s) {
  vec3 fl = floor(p), t = p - fl;
  ivec3 b = ivec3(fl);
  t = t * t * (3.0 - 2.0 * t);
  int x0 = b.x, y0 = b.y, z0 = b.z, za = z0 * 7919 + x0, zb = (z0 + 1) * 7919 + x0;
  float a = mix(mix(hsh3(za, y0, s), hsh3(za + 1, y0, s), t.x), mix(hsh3(za, y0 + 1, s), hsh3(za + 1, y0 + 1, s), t.x), t.y);
  float c = mix(mix(hsh3(zb, y0, s), hsh3(zb + 1, y0, s), t.x), mix(hsh3(zb, y0 + 1, s), hsh3(zb + 1, y0 + 1, s), t.x), t.y);
  return mix(a, c, t.z);
}
float fbm(vec3 p, int s, int oct) {
  float a = 0.5, fq = 1.0, v = 0.0, n = 0.0;
  for (int i = 0; i < 4; i++) { if (i >= oct) break; v += a * vnoise(p * fq, s + i * 31); n += a; a *= 0.5; fq *= 2.03; }
  return v / n;
}
float smth(float a, float b, float v) { float t = clamp((v - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
// ---- the plates' cube map (terrain.js sampleFace, sample) ----
const vec3 FN[6] = vec3[6](vec3(1, 0, 0), vec3(-1, 0, 0), vec3(0, 1, 0), vec3(0, -1, 0), vec3(0, 0, 1), vec3(0, 0, -1));
const vec3 FSx[6] = vec3[6](vec3(0, 1, 0), vec3(0, 1, 0), vec3(1, 0, 0), vec3(1, 0, 0), vec3(1, 0, 0), vec3(1, 0, 0));
const vec3 FTx[6] = vec3[6](vec3(0, 0, 1), vec3(0, 0, 1), vec3(0, 0, 1), vec3(0, 0, 1), vec3(0, 1, 0), vec3(0, 1, 0));
vec4 cub4(float t, vec4 p0, vec4 p1, vec4 p2, vec4 p3) { return p1 + 0.5 * t * (p2 - p0 + t * (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3 + t * (3.0 * (p1 - p2) + p3 - p0))); }
vec4 gtex(int i, int j, int f) { return texelFetch(uGrid, ivec3(clamp(i, 0, 71), clamp(j, 0, 71), f), 0); }
float sampleFace(int f, vec3 d, out vec4 o) {
  float dn = dot(d, FN[f]);
  float u = atan(dot(d, FSx[f]) / dn) * 4.0 / PI, v = atan(dot(d, FTx[f]) / dn) * 4.0 / PI;
  float gu = (u + 1.0) * 0.5 * 64.0 - 0.5 + 4.0, gv = (v + 1.0) * 0.5 * 64.0 - 0.5 + 4.0, fi = floor(gu), fj = floor(gv);
  int i0 = int(fi), j0 = int(fj);
  float fu = gu - fi, fv = gv - fj;
  vec4 r0 = cub4(fu, gtex(i0 - 1, j0 - 1, f), gtex(i0, j0 - 1, f), gtex(i0 + 1, j0 - 1, f), gtex(i0 + 2, j0 - 1, f));
  vec4 r1 = cub4(fu, gtex(i0 - 1, j0, f), gtex(i0, j0, f), gtex(i0 + 1, j0, f), gtex(i0 + 2, j0, f));
  vec4 r2 = cub4(fu, gtex(i0 - 1, j0 + 1, f), gtex(i0, j0 + 1, f), gtex(i0 + 1, j0 + 1, f), gtex(i0 + 2, j0 + 1, f));
  vec4 r3 = cub4(fu, gtex(i0 - 1, j0 + 2, f), gtex(i0, j0 + 2, f), gtex(i0 + 1, j0 + 2, f), gtex(i0 + 2, j0 + 2, f));
  o = cub4(fv, r0, r1, r2, r3);
  return max(abs(u), abs(v));
}
int faceIdx(vec3 d) {
  vec3 a = abs(d);
  return (a.x >= a.y && a.x >= a.z) ? (d.x > 0.0 ? 0 : 1) : (a.y >= a.z ? (d.y > 0.0 ? 2 : 3) : (d.z > 0.0 ? 4 : 5));
}
vec4 plateField(vec3 d) {
  int f = faceIdx(d);
  vec4 G;
  float m = sampleFace(f, d, G);
  if (m < 1.0 - 0.075) return G;
  int a = f >> 1, o1 = a == 0 ? 1 : 0, o2 = a == 2 ? 1 : 2;
  int k = abs(d[o1]) >= abs(d[o2]) ? o1 : o2;
  int f2 = k * 2 + (d[k] > 0.0 ? 0 : 1);
  vec4 G2;
  sampleFace(f2, d, G2);
  float w = (1.0 - m) / 0.075; w = w < 0.0 ? 0.0 : w;
  float t = 0.5 + 0.5 * (w * w * (3.0 - 2.0 * w));
  return G * t + G2 * (1.0 - t);
}
// ---- the rivers' raster (terrain.js rasterAt, carve) ----
vec2 rivAt(vec3 d) {
  float fu = atan(d.z, d.x) / (PI * 2.0) * 1024.0 - 0.5;
  if (fu < 0.0) fu += 1024.0;
  float fv = (asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5) * 512.0 - 0.5;
  fv = clamp(fv, 0.0, 511.0);
  float i0f = floor(fu), j0f = floor(fv);
  int i0 = int(i0f), j0 = int(j0f), i1 = i0 + 1 >= 1024 ? 0 : i0 + 1, j1 = j0 + 1 >= 512 ? 511 : j0 + 1;
  float a = fu - i0f, b = fv - j0f;
  vec2 v00 = texelFetch(uRiv, ivec2(i0, j0), 0).rg, v10 = texelFetch(uRiv, ivec2(i1, j0), 0).rg, v01 = texelFetch(uRiv, ivec2(i0, j1), 0).rg, v11 = texelFetch(uRiv, ivec2(i1, j1), 0).rg;
  return (v00 * (1.0 - a) + v10 * a) * (1.0 - b) + (v01 * (1.0 - a) + v11 * a) * b;
}
float softenU(float h) { float a = abs(h); return a > 0.7 ? sign(h) * (0.7 + 0.3 * tanh((a - 0.7) / 0.3)) : h; }
// version 3 (terrain.js sample3): every face that reaches the direction, weighted, so no step along the corners' diagonals
vec4 plateField3(vec3 d) {
  vec3 a = abs(d);
  float M = max(a.x, max(a.y, a.z)), tot = 0.0;
  vec4 sum = vec4(0.0);
  for (int k = 0; k < 3; k++) {
    float w = smth(1.0 - 0.075, 1.0, atan(a[k] / M) * 4.0 / PI);
    if (w <= 0.0) continue;
    vec4 G;
    sampleFace(k * 2 + (d[k] > 0.0 ? 0 : 1), d, G);
    sum += G * w; tot += w;
  }
  return sum / tot;
}
bool gThree = false;
// (what shape() knows that version 3's landforms ask; gHc: the ground without the ranges' fine ridges, their mean put in, what version 4 fades its landforms toward the coast by)
float gMount = 0.0, gRiver = 0.0, gHc = 0.0;
// terrain.js shape() up to the fine octaves: returns the smooth ground (before the soft clamp) and the roughness the fine octaves scale by
float shapeCoarse(vec3 d, out float rough) {
  float x = d.x, y = d.y, z = d.z;
  int s = int(uT0.z + 0.5);
  vec4 G = gThree ? plateField3(d) : plateField(d);
  float m = clamp(G.w, 0.0, 1.0), dd = G.z;
  float h = G.x + G.y - uT1.w;
  h += (fbm(vec3(x * 2.6 + 11.0, y * 2.6 + 7.0, z * 2.6), s + 1, 3) - 0.5) * uT1.x + (fbm(vec3(x * 9.0 + 4.0, y * 9.0, z * 9.0 - 3.0), s + 2, 3) - 0.5) * uT1.y;
  int ni = int(uT3.x + 0.5);
  for (int i = 0; i < MAX_ISL; i++) {
    if (i >= ni) break;
    vec4 c = texelFetch(uIsl, ivec2(0, i), 0), q = texelFetch(uIsl, ivec2(1, i), 0);
    float dt = x * c.x + y * c.y + z * c.z;
    if (dt > c.w) { vec3 e = d - c.xyz; float t = uT3.z > 0.5 ? dot(e, e) : 2.0 - 2.0 * dt; h += q.x * exp(-t / (q.y * q.y)); } // (version 4: the chord squared, held in float32 near the island)
  }
  float land = smth(0.02, 0.14, h), inland = smth(0.08, 0.3, h);
  float old = 1.0 - abs(fbm(vec3(x * 4.0 + 2.0, y * 4.0, z * 4.0 - 1.0), s + 6, 3) * 2.0 - 1.0), basin = fbm(vec3(x * 3.2 - 5.0, y * 3.2 + 1.0, z * 3.2), s + 8, 2) - 0.5;
  float plat = smth(0.54, 0.64, fbm(vec3(x * 1.8 + 5.0, y * 1.8, z * 1.8 + 3.0), s + 31, 2)), old2 = 1.0 - abs(fbm(vec3(x * 7.0 - 3.0, y * 7.0 + 2.0, z * 7.0), s + 32, 3) * 2.0 - 1.0);
  h += land * (old * old * old * 0.26 - 0.05 + basin * 0.3) + inland * (plat * 0.15 + 0.07 * old2 * old2 * old2 * old2 * (1.0 - plat * 0.6));
  if (h < 0.0) { float a = -h; h = -a * (0.45 + 0.55 * smth(0.08, 0.4, a)); }
  float hi = clamp((h - 0.02) / 0.5, 0.0, 1.0);
  rough = (h < -0.05 ? 0.2 : 0.32 + 0.68 * max(m, hi)) * (uT2.x > 0.5 ? 0.7 : 1.0);
  gHc = h + 0.11 * m;
  if (m > 0.02) {
    float warp = fbm(vec3(x * 24.0, y * 24.0, z * 24.0), s + 3, 2) - 0.5, st = 1.0 - abs(sin(PI * (dd / uT1.z + warp * 1.6)));
    float rr = 1.0 - abs(fbm(vec3(x * 80.0 + 9.0, y * 80.0, z * 80.0 - 5.0), s + 4, 3) * 2.0 - 1.0);
    h += m * (0.3 * rr * rr + 0.16 * st * st * (0.4 + rr) - 0.06);
  }
  if (h > 0.3) h = 0.3 + (h - 0.3) * 0.6;
  gMount = m; gRiver = 0.0;
  if (uT2.z > 0.5) {
    vec2 rv = rivAt(d);
    gRiver = max(rv.x, rv.y);
    if (rv.x > 0.0 && h > 0.0) h -= min(0.034 * rv.x, 0.6 * h);
    if (rv.y > 0.0) h += (-0.045 - h) * rv.y;
  }
  return h;
}
float shapeFine(vec3 d, float hCoarse, float rough) {
  float x = d.x, y = d.y, z = d.z;
  int s = int(uT0.z + 0.5);
  float mid = fbm(vec3(x * 40.0, y * 40.0, z * 40.0), s + 5, 3) - 0.5, ridge = 0.5 - abs(fbm(vec3(x * 300.0, y * 300.0, z * 300.0), s + 7, 3) - 0.5) * 2.0, hill = fbm(vec3(x * 2500.0, y * 2500.0, z * 2500.0), s + 9, 2) - 0.5;
  return hCoarse + rough * (mid * 0.3 + ridge * 0.24 * (0.5 + max(0.0, mid) * 3.0) + hill * 0.08);
}
float craterRelief(vec3 n) {
  float h = 0.0;
  int nc = int(uT2.w + 0.5);
  float R = uT3.y, rel = uT0.y;
  for (int i = 0; i < MAX_CR; i++) {
    if (i >= nc) break;
    vec4 c = texelFetch(uCrat, ivec2(0, i), 0), q = texelFetch(uCrat, ivec2(1, i), 0);
    float dt = dot(n, c.xyz);
    if (dt < c.w) continue;
    float th = acos(min(1.0, dt)) / q.x, depth = min(R * q.x * 0.05, rel * 1.2);
    h += th < 0.84 ? -depth * (1.0 - (th / 0.84) * (th / 0.84)) * 0.9 + depth * 0.1 : depth * 0.35 * max(0.0, 1.0 - abs(th - 0.92) / 0.23);
  }
  return h;
}
// the map world's sea: the mask's bilinear share (wetFrac's own convention) (a half less the mask's bilinear share: under 0 where it is mostly sea)
float maskWet(vec3 td) {
  float lat = asin(clamp(td.y, -1.0, 1.0)), lon = atan(td.z, td.x);
  float fu = lon / (PI * 2.0) * TEX_WF; fu = fu - floor(fu / TEX_WF) * TEX_WF;
  float fv = clamp((lat / PI + 0.5) * (TEX_HF - 1.0), 0.0, TEX_HF - 1.0);
  int i0 = int(fu), j0 = int(fv), i1 = (i0 + 1) % int(TEX_WF), j1 = min(int(TEX_HF) - 1, j0 + 1);
  float a = fu - float(i0), b = fv - float(j0);
  float m00 = texelFetch(uSea, ivec2(i0, j0), 0).r, m10 = texelFetch(uSea, ivec2(i1, j0), 0).r, m01 = texelFetch(uSea, ivec2(i0, j1), 0).r, m11 = texelFetch(uSea, ivec2(i1, j1), 0).r;
  return 0.5 - ((m00 * (1.0 - a) + m10 * a) * (1.0 - b) + (m01 * (1.0 - a) + m11 * a) * b);
}
// the ground's height (km over the sea's level) at a body-fixed unit direction, world3d.js reliefOver (the settlements' flats in), and where the sea is (see above)
void terrainAt(vec3 n, out float hKm, out float wetM) {
  float R = uT0.y, raw;
  vec3 td = vec3(dot(n, uE1), dot(n, uAX), dot(n, uE2));
  float coarseU = 1.0;
  if (uT0.x > 0.5) {
    float rough;
    float hc = shapeCoarse(td, rough);
    float c = softenU(hc), u = softenU(shapeFine(td, hc, rough));
    coarseU = c;
    if (uT2.y > 0.5 && u < 0.55) { float k = c <= 0.0 ? 0.0 : c >= 0.06 ? 1.0 : (c / 0.06) * (c / 0.06) * (3.0 - 2.0 * (c / 0.06)); u = c + (u - c) * k; }
    int bs = int(uT0.w + 0.5);
    float h = R * u + (vnoise(n * 30000.0, bs + 11) - 0.5) * min(0.02, R * 0.0025) + craterRelief(n);
    raw = clamp(h, -1.09 * R, 1.09 * R);
  } else {
    float x = n.x, y = n.y, z = n.z;
    int s = int(uT0.w + 0.5);
    float spine = pow(1.0 - abs(fbm(vec3(x * 9.0 + 3.0, y * 9.0, z * 9.0 - 2.0), s + 13, 3) * 2.0 - 1.0), 4.0);
    float big = fbm(vec3(x * 3.0 + 11.0, y * 3.0 + 7.0, z * 3.0), s, 4) - 0.5;
    float mid = fbm(vec3(x * 40.0, y * 40.0, z * 40.0), s + 5, 3) - 0.5;
    float ridge = 0.5 - abs(fbm(vec3(x * 300.0, y * 300.0, z * 300.0), s + 7, 3) - 0.5) * 2.0;
    float hill = fbm(vec3(x * 2500.0, y * 2500.0, z * 2500.0), s + 9, 2) - 0.5;
    float bump = vnoise(vec3(x * 30000.0, y * 30000.0, z * 30000.0), s + 11) - 0.5;
    raw = R * (big * 1.4 + mid * 0.3 + ridge * 0.24 * (0.5 + max(0.0, mid) * 3.0) + hill * 0.08 + spine * 0.35) + bump * min(0.02, R * 0.0025) + craterRelief(n);
  }
  hKm = raw; wetM = 1000.0;
  int sea = int(uT2.y + 0.5);
  if (sea == 2) { wetM = coarseU * R * 1000.0; hKm = coarseU < 0.0 ? 0.0 : max(raw, 0.004); }
  else if (sea == 1) { float w = maskWet(td); wetM = w * 1000.0; hKm = w < 0.0 ? 0.0 : max(raw, 0.004); }
  for (int i = 0; i < 32; i++) {
    if (i >= uFlats) break;
    vec4 fl = uFlatN[i];
    float d = 2.0 * asin(min(1.0, length(n - fl.xyz) * 0.5)) * uT3.y;
    if (d < fl.w * 2.2) { float k = clamp((fl.w * 2.2 - d) / (fl.w * 1.2), 0.0, 1.0); hKm += (uFlatH[i] - hKm) * k * k * (3.0 - 2.0 * k); }
  }
}
`;

/**
 * Terrain version 3 (terrain3.js heightSmooth3, landforms.js): after HEIGHT_LIB. terrain3At(off, ...) takes a sample's offset (m) from the patch's middle on the sea-level sphere (the offsets' own
 * texture: float32 to millimeters), the middle given as gCi (its 1024 m cell) and gCf (where in it), and the vertex spacing gS; it gives the height (m) at that spacing and at twice it (the
 * parent's grid, for the geomorph) and wetM. Every noise is read on the meters' lattice: the same integers as the processor's, so nothing steps.
 */
export const LAND_LIB = `
uniform vec4 uL0; // the ranges' height (m), the belts' width, the scarps' step (m), their half width (m)
uniform vec4 uL1; // the scarps' mask threshold, the detail's amplitude (m), the octaves' gain (2^-Hurst), the ridge's profile
uniform vec4 uL2; // the 4 and 8 km octaves' weight, the damping, the dropped octaves' mean, how much of the ranges' ridges give way over the whole world (stage 4: impact-sites.js flat)
uniform uvec4 uSeed; // the world's 128-bit seed (seed.js)
uniform int uLSeed; // (the dry worlds' broad fbm)
uniform int uEMin; // the finest octave this grid carries (landforms.js eMinOf), worked on the processor
vec2 gSlope = vec2(0.0); // the ridged ranges' own slope (m/m), east and north: card only, for later erosion and shading
ivec3 gCi; vec3 gCf; float gS;
uint hmix(uint v) { uint m = (v ^ (v >> 15)) * 0x5bd1e995u; return m ^ (m >> 13); }
// a corner's gradient (landforms.js grad)
vec3 gvec(uint h) {
  int k = int(h & 15u);
  float a = (k & 1) == 0 ? 1.0 : -1.0, b = (k & 2) == 0 ? 1.0 : -1.0;
  vec3 g = k < 8 ? vec3(a, 0, 0) : vec3(0, a, 0);
  if (k < 4) g.y += b; else if (k == 12 || k == 14) g.x += b; else g.z += b;
  return g;
}
// gradient noise of the point gCi * 1024 + loc (m) on cells of 2^e m, and its derivative per cell
float gnoised(vec3 loc, int e, uint key, out vec3 der) {
  ivec3 cell; vec3 t;
  if (e <= 10) {
    vec3 q = loc / float(1 << e), fl = floor(q);
    cell = gCi * (1 << (10 - e)) + ivec3(fl); t = q - fl;
  } else {
    int sh = e - 10;
    ivec3 a = gCi >> sh, b = gCi - (a << sh);
    vec3 q = (vec3(b) * 1024.0 + loc) / float(1 << e), fl = floor(q);
    cell = a + ivec3(fl); t = q - fl;
  }
  vec3 w = t * t * t * (t * (t * 6.0 - 15.0) + 10.0), dw = 30.0 * t * t * (t * (t - 2.0) + 1.0);
  uint sx = key * 0x165667b1u + uint(cell.x), h0 = hmix(sx), h1 = hmix(sx + 1u), y = uint(cell.y), z = uint(cell.z);
  uint h00 = hmix(h0 + y), h10 = hmix(h1 + y), h01 = hmix(h0 + y + 1u), h11 = hmix(h1 + y + 1u);
  vec3 ga = gvec(hmix(h00 + z)), gb = gvec(hmix(h10 + z)), gc = gvec(hmix(h01 + z)), gd = gvec(hmix(h11 + z));
  vec3 ge = gvec(hmix(h00 + z + 1u)), gf = gvec(hmix(h10 + z + 1u)), gg = gvec(hmix(h01 + z + 1u)), gh = gvec(hmix(h11 + z + 1u));
  float a = dot(ga, t), b = dot(gb, t - vec3(1, 0, 0)), c = dot(gc, t - vec3(0, 1, 0)), d = dot(gd, t - vec3(1, 1, 0));
  float e1 = dot(ge, t - vec3(0, 0, 1)), f = dot(gf, t - vec3(1, 0, 1)), g = dot(gg, t - vec3(0, 1, 1)), h = dot(gh, t - vec3(1, 1, 1));
  float ab = mix(a, b, w.x), cd = mix(c, d, w.x), ef = mix(e1, f, w.x), gk = mix(g, h, w.x), l = mix(ab, cd, w.y), m = mix(ef, gk, w.y);
  der = mix(mix(mix(ga, gb, w.x), mix(gc, gd, w.x), w.y), mix(mix(ge, gf, w.x), mix(gg, gh, w.x), w.y), w.z)
      + dw * vec3(mix(mix(b - a, d - c, w.y), mix(f - e1, h - g, w.y), w.z), mix(cd - ab, gk - ef, w.z), m - l);
  return mix(l, m, w.z);
}
float gnoise(vec3 loc, int e, uint key) { vec3 d; return gnoised(loc, e, key, d); }
// seed.js pcg4d and layerKey
uint layerKey(uint tag, int e) {
  uvec4 v = uvec4(uSeed.x, uSeed.y, tag, uint(e)) * 1664525u + 1013904223u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  v ^= v >> 16u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  return v.x;
}
// landforms.js landforms(), line for line: x the height on the grid whose finest octave is uEMin (spacing gS), y on the parent's
vec2 landforms(vec3 loc, float mount, float rough, float fadeK, float detailK, float room, float flatK) {
  int eMin = uEMin;
  float own = 0.0, par = 0.0, stp = uL1.z, q = uL1.w, bump = uL2.x, kd = uL2.y, tail = uL2.z;
  gSlope = vec2(0.0);
  if (detailK > 0.0) {
    float a = 0.0, b = 0.0, amp = uL1.y * (0.3 + 0.7 * rough) * detailK;
    for (int e = 13; e >= 3; e--) {
      if (e < eMin) break;
      float v = amp * gnoise(loc, e, layerKey(1u, e));
      a += v;
      if (e > eMin) b += v;
      amp *= stp;
    }
    own += a; par += b;
  }
  if (fadeK > 0.0) {
    vec3 qp = loc + 5000.0 * vec3(gnoise(loc, 15, layerKey(3u, 15)), gnoise(loc, 15, layerKey(4u, 15)), gnoise(loc, 15, layerKey(5u, 15)));
    float bn = abs(gnoise(qp, 19, layerKey(6u, 19)) + 0.35 * gnoise(qp, 17, layerKey(7u, 17)));
    float line = 1.0 - smth(uL0.y * 0.35, uL0.y, bn), belt = max(line, smth(0.05, 0.6, mount));
    if (belt > 0.0) {
      float M = uL0.x * (0.62 + 0.38 * smth(-0.35, 0.35, gnoise(loc, 17, layerKey(8u, 17)))) * belt * fadeK * room;
      vec3 n = normalize(vec3(gCi) * 1024.0 + loc), ds = vec3(0.0), slope = vec3(0.0), der;
      float sum = 0.0, psum = 0.0, w = 1.0, pw = 1.0, norm = 0.0, amp = 1.0, rem = 0.0, prem = 0.0, damp = 1.0, pdamp = 1.0;
      for (int e = 14; e >= 5; e--) {
        float a = (e == 12 || e == 13) ? amp * bump : amp;
        norm += a;
        if (e < eMin) { rem += a; prem += a; }
        else {
          float g = gnoised(qp, e, layerKey(2u, e), der), sg = sqrt(g * g + 0.04 * 0.04), r0 = max(0.0, 1.0 - 1.55 * (sg - 0.04)), r = r0 * (1.0 - q + q * r0), c = a * r * w * damp;
          sum += c;
          vec3 dt = der - dot(der, n) * n;
          if (r0 > 0.0) slope += a * w * damp * (1.0 - q + 2.0 * q * r0) * (-1.55) * (g / sg) * dt / float(1 << e);
          w = clamp(r * w * 2.2, 0.0, 1.0);
          ds += dt;
          damp = 1.0 / (1.0 + kd * dot(ds, ds));
          if (e > eMin) { psum += c; pw = w; pdamp = damp; } else prem += a;
        }
        amp *= stp;
      }
      float uplift = 0.22 * M;
      own += uplift + ((1.0 - flatK) * M * (sum + tail * w * damp * rem)) / norm;
      par += uplift + ((1.0 - flatK) * M * (psum + tail * pw * pdamp * prem)) / norm;
      slope *= (1.0 - flatK) * M / norm;
      vec3 ax = cross(uAX, n), east = normalize(dot(ax, ax) > 1e-8 ? ax : cross(uE1, n)); // (the world's east; at a pole, any way along the ground)
      gSlope = vec2(dot(slope, east), dot(slope, cross(n, east)));
    }
    float mask = smth(uL1.x, uL1.x + 0.16, gnoise(loc, 16, layerKey(9u, 16)));
    if (mask > 0.0) {
      float d0 = gnoise(qp, 15, layerKey(10u, 15)) * 16384.0;
      float H = uL0.z * mask * fadeK * (1.0 - flatK) * smth(-0.05, 0.3, gnoise(loc, 13, layerKey(11u, 13)));
      float j9 = 9 >= eMin ? 0.3 * 512.0 * gnoise(loc, 9, layerKey(12u, 9)) : 0.0, j7 = 7 >= eMin ? 0.3 * 128.0 * gnoise(loc, 7, layerKey(12u, 7)) : 0.0, j5 = 5 >= eMin ? 0.3 * 32.0 * gnoise(loc, 5, layerKey(12u, 5)) : 0.0;
      for (int k = 0; k < 2; k++) {
        float sp = k == 0 ? gS : 2.0 * gS, d = d0;
        if (9 >= eMin + k) d += j9;
        if (7 >= eMin + k) d += j7;
        if (5 >= eMin + k) d += j5;
        float wd = max(uL0.w, 1.4 * sp), v = H * smth(-wd, wd, d) * (1.0 - smth(700.0, 4200.0, d));
        if (k == 0) own += v; else par += v;
      }
    }
  }
  return vec2(own, par);
}
${DRY_LIB}
${IMP_LIB}
${RIV_LIB}
float applyFlats3(float h, vec3 n) {
  for (int i = 0; i < 32; i++) {
    if (i >= uFlats) break;
    vec4 fl = uFlatN[i];
    float d = 2.0 * asin(min(1.0, length(n - fl.xyz) * 0.5)) * uT3.y, outer = fl.w * 2.2 + 2.0;
    if (d < outer) { float k = clamp((outer - d) / (outer - fl.w), 0.0, 1.0); h += (uFlatH[i] - h) * k * k * (3.0 - 2.0 * k); }
  }
  return h;
}
void terrain3At(vec3 off, out float hOwn, out float hPar, out float wetM) {
  vec3 loc = gCf + off;
  vec3 n = normalize(vec3(gCi) * 1024.0 + loc);
  float R = uT0.y, Rkm = uT3.y, u, rough, mount = 0.0, river = 0.0, kc = 1.0;
  vec3 td = vec3(dot(n, uE1), dot(n, uAX), dot(n, uE2));
  int sea = int(uT2.y + 0.5);
  bool wet = false;
  wetM = 1000.0;
  if (uT0.x > 0.5) {
    gThree = true;
    u = shapeCoarse(td, rough);
    mount = gMount; river = gRiver;
    if (sea == 2) { wetM = u * R * 1000.0; wet = u < 0.0; }
    if (sea > 0) kc = smth(0.0, 0.06, uT3.z > 0.5 ? gHc : u); // (uT3.z: terrain version 4's coast fade, gpu-terrain-ref.js)
  } else {
    float x = n.x, y = n.y, z = n.z;
    int s = uLSeed;
    float spine = pow(1.0 - abs(fbm(vec3(x * 9.0 + 3.0, y * 9.0, z * 9.0 - 2.0), s + 13, 3) * 2.0 - 1.0), 4.0);
    float big = fbm(vec3(x * 3.0 + 11.0, y * 3.0 + 7.0, z * 3.0), s, 4) - 0.5;
    float mid = fbm(vec3(x * 40.0, y * 40.0, z * 40.0), s + 5, 3) - 0.5;
    u = big * 1.4 + mid * 0.3 + spine * 0.35;
    rough = clamp(0.5 + 1.6 * mid + 0.4 * spine, 0.3, 1.0);
  }
  if (sea == 1) {
    float w = maskWet(td);
    wetM = w * 1000.0; wet = w < 0.0;
    if (uT0.x < 0.5) kc = smth(0.02, 0.45, w);
  }
  if (wet) { hOwn = hPar = applyFlats3(0.0, n) * 1000.0; return; }
  float kf = 1.0;
  for (int i = 0; i < 32; i++) {
    if (i >= uFlats) break;
    vec4 fl = uFlatN[i];
    float d = 2.0 * asin(min(1.0, length(n - fl.xyz) * 0.5)) * Rkm;
    if (d < fl.w * 2.2 + 10.0) kf = min(kf, smth(fl.w * 2.2 + 2.0, fl.w * 2.2 + 10.0, d));
  }
  float fadeK = kc * kf * (1.0 - smth(0.02, 0.25, river)), detailK = kc * (0.3 + 0.7 * kf) * (1.0 - 0.6 * smth(0.05, 0.4, river));
  float base = R * u;
  float m0 = max(uL2.w, impMask(off, gS)), m1 = max(uL2.w, impMask(off, 2.0 * gS)); // (stage 4: impacts.js; the ranges' ridges give way inside craters, volcanoes and maria, on each grid as its own band has them)
  float kDry = kc * kf, damp = dryDamp(loc) * kDry; // (stage 3: drylands.js, terrain3.js heightSmooth3)
  float room = 1.0 - 0.55 * smth(0.25, 0.85, u);
  vec2 L = landforms(loc, mount, rough, fadeK * (1.0 - damp), detailK * (1.0 - 0.85 * damp) * (1.0 - 0.5 * m0), room, m0);
  if (m1 != m0) L.y = landforms(loc, mount, rough, fadeK * (1.0 - damp), detailK * (1.0 - 0.85 * damp) * (1.0 - 0.5 * m1), room, m1).y;
  vec4 D = dryLand(loc, gS, kDry);
  float hb0 = base * 1000.0 + L.x + D.x, hb1 = base * 1000.0 + L.y + D.y;
  vec2 A = impApply(off, gS, hb0, hb1);
  float q0 = hb0 + A.x * kc, q1 = hb1 + A.y * kc;
  q0 += (D.w - q0) * D.z; q1 += (D.w - q1) * D.z;
  vec2 RV = rivApply(off, gS, q0, q1, uRivN > 0 && impYoung(off)); // (stage 5: rivers.js; the valleys, canyons, fans and deltas over everything before)
  RV = vec2(q0, q1) + (RV - vec2(q0, q1)) * (1.0 - D.z); // (a playa stays level)
  float a = RV.x * 0.001, b = RV.y * 0.001;
  if (sea > 0) { a = max(a, 0.004); b = max(b, 0.004); }
  hOwn = applyFlats3(a, n) * 1000.0;
  hPar = applyFlats3(b, n) * 1000.0;
}
`;

/** The height pass of a version 3 world: the patch's offsets (the layer the draw reads too) give each sample's place. */
export const HEIGHT3_FS = () => `${PREC}${HEIGHT_LIB}${LAND_LIB}
uniform highp sampler2DArray uOff;
uniform int uLayer;
uniform ivec3 uCi;
uniform vec3 uCf;
uniform float uSpacing;
layout(location = 0) out vec4 oH;
layout(location = 1) out vec4 oSlope; // (the ranges' slope, m/m east and north; stage 4's marks, bright and dark: card only)
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  gCi = uCi; gCf = uCf; gS = uSpacing;
  float hOwn, hPar, wetM;
  terrain3At(texelFetch(uOff, ivec3(t, uLayer), 0).xyz, hOwn, hPar, wetM);
  oH = vec4(hOwn, wetM, hPar, dryPack());
  oSlope = vec4(gSlope, rivPack(gImp.x), gImp.y);
}`;

/** The same ground over a window of a face's lattice (the sun shadow's heights, gpu-terrain-shadow.js): the point (i, j) of the window uWin (face, i0, j0, du), its height into x. */
export const HEIGHTW_FS = () => `${PREC}${HEIGHT_LIB}${LAND_LIB}
uniform ivec3 uCi;
uniform vec3 uCf;
uniform vec3 uMid; // (the window's middle on the sea-level sphere, m)
uniform vec4 uWin;
uniform float uSpacing;
layout(location = 0) out vec4 oH;
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  gCi = uCi; gCf = uCf; gS = uSpacing;
  int f = int(uWin.x + 0.5);
  float u = -1.0 + (uWin.y + float(t.x)) * uWin.w, v = -1.0 + (uWin.z + float(t.y)) * uWin.w;
  vec3 n = normalize(FN[f] + FSx[f] * tan(u * PI / 4.0) + FTx[f] * tan(v * PI / 4.0));
  float hOwn, hPar, wetM;
  terrain3At(n * (uT3.y * 1000.0) - uMid, hOwn, hPar, wetM);
  oH = vec4(hOwn, 0.0, 0.0, 1.0);
}`;

/** The height pass: one patch's 35 x 35 samples into a layer, a screen-filling triangle. uPatch: the lattice origin (x, y), the face, the level; uStep: u's step a sample. */
export const HEIGHT_VS = `${PREC}
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
export const HEIGHT_FS = `${PREC}${HEIGHT_LIB}
uniform ivec4 uPatch;
uniform float uStep;
layout(location = 0) out vec4 oH;
vec3 faceDirAt(int f, float u, float v) {
  float a = tan(u * PI / 4.0), c = tan(v * PI / 4.0);
  return normalize(FN[f] + FSx[f] * a + FTx[f] * c);
}
void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  int i = t.x - 1, j = t.y - 1;
  float u = -1.0 + float(uPatch.x + i) * uStep, v = -1.0 + float(uPatch.y + j) * uStep;
  vec3 n = faceDirAt(uPatch.z, u, v);
  float hKm, wetM;
  terrainAt(n, hKm, wetM);
  oH = vec4(hKm * 1000.0, wetM, 0.0, 1.0);
}`;

const HEAD = `${PREC}${GLSL_LIGHT}
${AIR_GLSL}
const float HZ = 1200.0;
float cl01(float x) { return x <= 0.0 ? 0.0 : x >= 1.0 ? 1.0 : x; }
${AERIAL_GLSL}
layout(std140) uniform Ground { vec4 uG[GR_N]; };
uniform vec4 uTr;  // x: the world's radius (m), y: the skirt's depth share of a patch's edge, z: flags (1 the ball's aerial look), w: the share of the screen the fade covers
uniform int uMode; // (1: the relief over the ball from high up)
`;

const PROJECT = `
vec4 project(vec3 rel) {
  float zf = dot(rel, uG[SH_CF].xyz);
  return vec4(dot(rel, uG[SH_CR].xyz) * 2.0 * uG[SH_VIEW].z / uG[SH_VIEW].x, -dot(rel, uG[SH_CU].xyz) * 2.0 * uG[SH_VIEW].z / uG[SH_VIEW].y, zf - 2.0 * S_NEAR, zf);
}
const vec4 GONE = vec4(0.0, 0.0, -2.0, 1.0);
`;

/** The patches' vertex shader. A patch: a 34 x 34 grid of quads (the 32 x 32 of the patch and a ring of skirt); the vertex's place from the layers, morphed toward the parent's grid by its distance. */
export const TERRAIN_VS = `${HEAD}${PROJECT}
uniform highp sampler2D uInst;
uniform highp sampler2DArray uH;
uniform highp sampler2DArray uO;
uniform bool uV3; // (terrain version 3: the height texture's third value is the parent grid's height, its own band limit; the geomorph goes to it)
uniform highp sampler2DArray uS; // (version 3: the ridged ranges' slope, m/m east and north: the height pass's second target)
out vec2 vSlope;
out vec4 vDry; // (stage 3's marks: sand, playa, strata, arid)
out vec2 vImp; // (stage 4's marks: bright (rays, fresh ejecta), dark (maria, lava))
out vec2 vRiv; // (stage 5's marks: water, a dry bed: unpacked here, so they interpolate)
out float vRivW; // (and a shape 2 valley's wall, terrain version 4)
out vec3 vPW;
out vec3 vN;
out vec3 vDir;
out vec3 vLoc;
flat out vec3 vK;
out float vH;
out float vWet;
flat out float vCover;
const float PI = 3.14159265359;
const vec3 FN[6] = vec3[6](vec3(1, 0, 0), vec3(-1, 0, 0), vec3(0, 1, 0), vec3(0, -1, 0), vec3(0, 0, 1), vec3(0, 0, -1));
const vec3 FSx[6] = vec3[6](vec3(0, 1, 0), vec3(0, 1, 0), vec3(1, 0, 0), vec3(1, 0, 0), vec3(1, 0, 0), vec3(1, 0, 0));
const vec3 FTx[6] = vec3[6](vec3(0, 0, 1), vec3(0, 0, 1), vec3(0, 0, 1), vec3(0, 0, 1), vec3(0, 1, 0), vec3(0, 1, 0));
int gLayer, gFace; float gStep; ivec2 gBase;
vec3 dirAt(ivec2 ij) {
  float u = -1.0 + float(gBase.x + ij.x) * gStep, v = -1.0 + float(gBase.y + ij.y) * gStep;
  return normalize(FN[gFace] + FSx[gFace] * tan(u * PI / 4.0) + FTx[gFace] * tan(v * PI / 4.0));
}
// a sample's place: its offset from the patch's middle (the sea-level sphere) and the height along its direction
vec3 posAt(ivec2 ij, out float h) {
  ivec3 q = ivec3(ij + 1, gLayer);
  h = texelFetch(uH, q, 0).x;
  return texelFetch(uO, q, 0).xyz + dirAt(ij) * h;
}
vec3 posAt(ivec2 ij) { float h; return posAt(ij, h); }
vec3 parAt(ivec2 ij) { ivec3 q = ivec3(ij + 1, gLayer); return texelFetch(uO, q, 0).xyz + dirAt(ij) * texelFetch(uH, q, 0).z; }
void main() {
  int inst = gl_InstanceID;
  vec4 t0 = texelFetch(uInst, ivec2(0, inst), 0), t1 = texelFetch(uInst, ivec2(1, inst), 0), t2 = texelFetch(uInst, ivec2(2, inst), 0), t3 = texelFetch(uInst, ivec2(3, inst), 0), t4 = texelFetch(uInst, ivec2(4, inst), 0);
  gLayer = int(t0.x + 0.5); gFace = int(t0.y + 0.5); gStep = t0.w; gBase = ivec2(t1.xy + 0.5);
  float level = t0.z;
  int vid = gl_VertexID, cell = vid / 6, k = vid - cell * 6, cx = cell % (NS - 1), cy = cell / (NS - 1);
  ivec2 o = k == 0 ? ivec2(0, 0) : k == 1 ? ivec2(1, 0) : k == 2 ? ivec2(1, 1) : k == 3 ? ivec2(0, 0) : k == 4 ? ivec2(1, 1) : ivec2(0, 1);
  int gi = cx + o.x, gj = cy + o.y;
  bool skirt = gi == 0 || gj == 0 || gi == NS - 1 || gj == NS - 1;
  ivec2 ij = ivec2(clamp(gi - 1, 0, GN), clamp(gj - 1, 0, GN));
  float h;
  vec3 p = posAt(ij, h);
  vec3 crel = t2.xyz;
  // the geomorph: an odd vertex slides to the mean of the two even ones its parent's cell joins (the parent's own triangles), by its distance to the eye
  ivec2 od = ij & 1;
  vec3 target = p;
  float dist = length(crel + p), mk = clamp((dist / t2.w - MORPH0) / (1.0 - MORPH0), 0.0, 1.0);
  if (uV3) { // (the parent's heights are read only where the morph is under way)
    if (mk <= 0.0) target = p;
    else if (od.x == 1 && od.y == 0) target = 0.5 * (parAt(ij - ivec2(1, 0)) + parAt(ij + ivec2(1, 0)));
    else if (od.x == 0 && od.y == 1) target = 0.5 * (parAt(ij - ivec2(0, 1)) + parAt(ij + ivec2(0, 1)));
    else if (od.x == 1 && od.y == 1) target = 0.5 * (parAt(ij - ivec2(1, 1)) + parAt(ij + ivec2(1, 1)));
    else target = parAt(ij);
  }
  else if (od.x == 1 && od.y == 0) target = 0.5 * (posAt(ij - ivec2(1, 0)) + posAt(ij + ivec2(1, 0)));
  else if (od.x == 0 && od.y == 1) target = 0.5 * (posAt(ij - ivec2(0, 1)) + posAt(ij + ivec2(0, 1)));
  else if (od.x == 1 && od.y == 1) target = 0.5 * (posAt(ij - ivec2(1, 1)) + posAt(ij + ivec2(1, 1)));
  vec3 q = mix(p, target, mk);
  vec3 dir = dirAt(ij);
  // the normal: the smooth surface's, from the samples either side (the border's, so the patches agree on their edge)
  vec3 du = posAt(ij + ivec2(1, 0)) - posAt(ij - ivec2(1, 0)), dv = posAt(ij + ivec2(0, 1)) - posAt(ij - ivec2(0, 1));
  vec3 nn = cross(du, dv);
  nn = normalize(nn) * (dot(nn, dir) < 0.0 ? -1.0 : 1.0);
  if (uV3 && mk > 0.0) { // (and the normal goes with it, to the parent's surface's)
    vec3 pn = cross(parAt(ij + ivec2(1, 0)) - parAt(ij - ivec2(1, 0)), parAt(ij + ivec2(0, 1)) - parAt(ij - ivec2(0, 1)));
    pn = normalize(pn) * (dot(pn, dir) < 0.0 ? -1.0 : 1.0);
    nn = normalize(mix(nn, pn, mk));
  }
  if (skirt) q -= dir * max(1.0, uTr.y * uTr.x * (PI / 2.0) * exp2(-level));
  vec3 rel = crel + q;
  gl_Position = project(rel);
  vPW = rel; vN = nn; vDir = dir; vLoc = t4.xyz + p; vK = t3.xyz;
  vec4 sl4 = uV3 ? texelFetch(uS, ivec3(ij + 1, gLayer), 0) : vec4(0.0);
  float rq = floor(sl4.z * 0.5);
  vSlope = sl4.xy; vImp = vec2(sl4.z - 2.0 * rq, sl4.w);
  vRivW = rq >= 16.0 ? 1.0 : 0.0; rq -= vRivW * 16.0;
  vRiv = vec2(rq > 8.0 ? (rq - 8.0) / 7.0 : 0.0, rq < 8.0 ? rq / 7.0 : 0.0);
  float dm = uV3 ? texelFetch(uH, ivec3(ij + 1, gLayer), 0).w : 0.0;
  vDry = vec4(mod(dm, 64.0), mod(floor(dm / 64.0), 64.0), mod(floor(dm / 4096.0), 64.0), floor(dm / 262144.0)) / 63.0;
  vH = h; vWet = texelFetch(uH, ivec3(ij + 1, gLayer), 0).y; vCover = t4.w;
}`;

// ───────── the pixel ─────────
const FS_LIB = `
float hsh(ivec3 p) {
  uint h = (uint(p.x) * 73856093u) ^ (uint(p.y) * 19349663u) ^ (uint(p.z) * 83492791u);
  h ^= h >> 15; h *= 2246822519u; h ^= h >> 13; h *= 3266489917u; h ^= h >> 16;
  return float(h & 65535u) * (1.0 / 65535.0);
}
// value noise on cells of 2^e meters: loc the point in meters from the patch's lattice cell, K that cell (1024 m, mod 4096)
float lnoise(vec3 loc, vec3 K, int e) {
  float s = exp2(float(e));
  int mask = (1 << (22 - e)) - 1;
  ivec3 i0; vec3 f;
  if (e <= 10) { vec3 q = loc / s, fl = floor(q); i0 = ivec3(K + 0.5) * (1 << (10 - e)) + ivec3(fl); f = q - fl; }
  else { vec3 q = (K * 1024.0 + loc) / s, fl = floor(q); i0 = ivec3(fl); f = q - fl; }
  f = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(hsh((i0) & mask), hsh((i0 + ivec3(1, 0, 0)) & mask), f.x), mix(hsh((i0 + ivec3(0, 1, 0)) & mask), hsh((i0 + ivec3(1, 1, 0)) & mask), f.x), f.y);
  float b = mix(mix(hsh((i0 + ivec3(0, 0, 1)) & mask), hsh((i0 + ivec3(1, 0, 1)) & mask), f.x), mix(hsh((i0 + ivec3(0, 1, 1)) & mask), hsh((i0 + ivec3(1, 1, 1)) & mask), f.x), f.y);
  return mix(a, b, f.z);
}
const float C_TAU = 6.28318530718, C_PI = 3.14159265359;
uniform highp sampler2D uMap;
uniform highp sampler2D uHi;
uniform highp sampler2D uBaseZ;
float bayer4(ivec2 p) {
  int x = p.x & 3, y = p.y & 3;
  const float B[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  return (B[(y << 2) + x] + 0.5) / 16.0;
}
`;

/**
 * The pixel's color, light and haze. The look is the near ground's crisp look (gpu-ground-glsl.js crispTint) on the ball's own light and haze (bit 8, the aerial look), taken to every altitude:
 *   - the normal the star and the bare rock read is the sphere's up high and the relief's as the eye comes down, so the picture does not change as the relief comes in (the ball shades by the sphere alone);
 *   - the color is the world's map read per pixel (the fine map where there is one), its lookup shifted a fraction of a texel by two smooth noises where the map is magnified past its texel, so no block shows;
 *   - detail noise at every scale from 25 cm to 16 km, each octave only where a pixel can show it (its fade is exact 0 otherwise: it neither shimmers nor aliases), which also bumps the normal;
 *   - bare rock on steep ground, strata in it, a beach at the sea's level;
 * no texture tiles anywhere: every term is a noise of the point's own meters, or the map.
 */
export const TERRAIN_FS = `${HEAD}${FS_LIB}${WXG_DECL}${WXG_LIB}
${'/*Z_GLSL*/'}
in vec3 vPW;
in vec3 vN;
in vec3 vDir;
in vec3 vLoc;
flat in vec3 vK;
in float vH;
in float vWet;
flat in float vCover;
in vec2 vSlope;
in vec4 vDry;
in vec2 vImp;
in vec2 vRiv;
in float vRivW;
uniform bool uS2; // (terrain version 3 with stage 2's scale and light; off, the picture is stage 1's)
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
// THE SURFACE SLOT: the pixel's albedo from where it is (loc, K: its meters; nS: the normal the light reads; slope: dot(normal, up); hm: height over the sea, m; lat), what the map says there (base) and
// what a pixel can show of each scale of noise (n16 .. n16k and their fades). Stage 2's Blender-baked material swatches (a texture array blended by slope, altitude and biome, triplanar on cliffs, anti-tiled)
// and stage 3's crater decals replace the body of this function and nothing else: the normal, the light, the haze and the depth below take the color it returns.
struct SurfIn { vec3 base; vec3 loc; vec3 K; vec3 nS; vec3 nP; vec3 dd; float slope, hm, foot, live, dk, wm, fa, fb, n16, n64, n256, n1k, n4k, n16k, lat; };
float gAltK = 0.0;
vec3 gAltRock = vec3(0.0); // (version 3 high on a living world: the rock is the altitude's color, gpu-terrain-light.js altitudeColor)
${MATERIAL_SURFACE}
${SHADOW_LIB}
${LIGHT3_LIB}
${DRY_LOOK_LIB}
${IMP_LOOK_LIB}
${DECAL_LIB}
${RIV_LOOK_LIB}
vec3 surface(SurfIn s) {
  float dk = s.dk, wm = s.wm, hm = s.hm, fa = s.fa, fb = s.fb, n16 = s.n16, n64 = s.n64, n256 = s.n256, live = s.live, slope = s.slope;
  vec3 base = s.base;
  vec3 c = base * (1.0 + dk) * vec3(1.0 + wm, 1.0, 1.0 - wm);
  // bare rock where the face is steep, tinted by the world's rock, with strata
  float rk = clamp((0.88 - slope) * 4.5, 0.0, 1.0);
  vec3 rock = mix(uG[SH_ROCK].xyz, gAltRock, gAltK) * (0.8 + 0.4 * n64) * (1.0 + 0.5 * dk);
  float rks = clamp((0.975 - slope) * 7.0, 0.0, 1.0) * 0.75;
  rk = max(rk, rks);
  if (rk > 0.0) {
    float hs = hm + (n64 - 0.5) * 7.0 + (n256 - 0.5) * 34.0 + (n16 - 0.5) * 1.6;
    float b1 = hsh(ivec3(int(floor(hs / 2.7)), 7, 1)), b2 = hsh(ivec3(int(floor(hs / 14.0)), 3, 2)), b3 = hsh(ivec3(int(floor(hs / 83.0)), 5, 3));
    float sb = (b1 - 0.5) * 0.22 * smoothstep(fa, fb, 2.7) + (b2 - 0.5) * 0.3 * smoothstep(fa, fb, 14.0) + (b3 - 0.5) * 0.34 * smoothstep(fa, fb, 83.0);
    rock *= vec3(1.0 + sb * 1.15, 1.0 + sb * 0.9, 1.0 + sb * 0.55);
    float seam1 = 1.0 - smoothstep(0.0, 0.05, abs(fract(hs / 14.0) - 0.5) - 0.45);
    rock *= 1.0 - 0.16 * seam1 * smoothstep(fa, fb, 14.0);
  }
  float cold = smoothstep(196.0, 232.0, min(base.r, min(base.g, base.b)));
  c = mix(c, rock, rk * (1.0 - 0.4 * cold));
  // a thin beach at the sea's level (a living world; not under snow)
  float sandK = live * (1.0 - cold) * (1.0 - rk) * (1.0 - smoothstep(1.5, 9.0, hm));
  c = mix(c, vec3(206.0, 190.0, 146.0) * (0.88 + 0.24 * n16), 0.78 * sandK);
  return c;
}
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  float iz = gl_FragCoord.w;
  float zB = zDecode(texelFetch(uBaseZ, P, 0));
  // (version 3 from high up: the relief laid over the world's ball, where the patches are not drawn in their own right: only over that ball's own pixels, gpu-terrain-light.js)
  bool modul = uMode > 0;
  if (modul) { if (!(zB > iz * 0.9 && zB < iz * 1.1)) discard; if (vCover >= 0.999 || vCover > bayer4(P)) discard; }
  else {
    if (iz <= zB) discard;
    if (vCover < 0.999 && vCover <= bayer4(P)) discard;
  }
  if (vWet < 0.0) discard;
  vec3 nP = normalize(vN), dd = normalize(vDir), loc = vLoc, K = vK;
  float zf = 1.0 / max(gl_FragCoord.w, 1e-9), foot = zf / uG[SH_VIEW].z, hm = vH, Rm = uTr.x;
  bool aerK = uTr.z > 0.5;
  vec3 bp = vec3(dot(dd, uG[SH_BAS1].xyz), dot(dd, uG[SH_BAS2].xyz), dot(dd, uG[SH_BAS3].xyz));
  float lat = asin(clamp(bp.z, -1.0, 1.0)), lon = atan(bp.y, bp.x), xs = lon / C_TAU;
  if (xs < 0.0) xs += 1.0;
  float live = uG[SH_MAPK].z;
  // detail at every scale a pixel can show
  float fa = foot * 1.5, fb = foot * 5.0;
  float f16 = smoothstep(fa, fb, 16.0), f64 = smoothstep(fa, fb, 64.0), f256 = smoothstep(fa, fb, 256.0), f1k = smoothstep(fa, fb, 1024.0), f4k = smoothstep(fa, fb, 4096.0), f16k = smoothstep(fa, fb, 16384.0);
  float n16 = 0.5, n64 = 0.5, n256 = 0.5, n1k = 0.5, n4k = 0.5, n16k = 0.5;
  if (f16 > 0.0) n16 = lnoise(loc, K, 4);
  if (f64 > 0.0) n64 = lnoise(loc, K, 6);
  if (f256 > 0.0) n256 = lnoise(loc, K, 8);
  if (f1k > 0.0) n1k = lnoise(loc, K, 10);
  if (f4k > 0.0) n4k = lnoise(loc, K, 12);
  if (f16k > 0.0) n16k = lnoise(loc, K, 14);
  float dk = (n16 - 0.5) * 0.20 * f16 + (n64 - 0.5) * 0.24 * f64 + (n256 - 0.5) * 0.28 * f256 + (n1k - 0.5) * 0.28 * f1k + (n4k - 0.5) * 0.26 * f4k + (n16k - 0.5) * 0.2 * f16k;
  float wm = ((n256 - 0.5) * f256 + (n1k - 0.5) * f1k) * 0.16;
  float f4 = smoothstep(fa, fb, 4.0), f1 = smoothstep(fa, fb, 1.0), f025 = smoothstep(fa, fb, 0.25);
  float n4 = 0.5, n1 = 0.5, n025 = 0.5;
  if (f4 > 0.0) n4 = lnoise(loc, K, 2);
  if (f1 > 0.0) n1 = lnoise(loc, K, 0);
  if (f025 > 0.0) n025 = lnoise(loc, K, -2);
  dk += (n4 - 0.5) * 0.2 * f4 + (n1 - 0.5) * 0.18 * f1 + (n025 - 0.5) * 0.16 * f025;
  // a bump on the pixel's normal from the octaves 25 cm to 256 m (their height by their own size; none flickers: an octave is worked only where it spans a few pixels)
  float hb = 0.09 * ((n025 - 0.5) * 0.25 * f025 + (n1 - 0.5) * f1 + (n4 - 0.5) * 4.0 * f4 + (n16 - 0.5) * 16.0 * f16 + (n64 - 0.5) * 64.0 * f64 + (n256 - 0.5) * 256.0 * f256);
  {
    vec3 sx = dFdx(vPW), sy = dFdy(vPW), r1 = cross(sy, nP), r2 = cross(nP, sx);
    float det = dot(sx, r1);
    if (abs(det) > 1e-12) nP = normalize(abs(det) * nP - sign(det) * (dFdx(hb) * r1 + dFdy(hb) * r2));
  }
  vec3 nS = nP;
  float zE = uG[SH_AER0].z;
  if (aerK && !uS2) { float sw = min(300000.0, 0.08 * Rm); nS = normalize(mix(dd, nP, 1.0 - smoothstep(0.5 * sw, sw, zE))); } // (version 3's ground lights by its own shape from any height, as the ball's relief overlay does)
  // the map's color where the pixel is, its lookup shifted by two smooth noises where the map is magnified past its texel
  float texM = C_TAU * Rm / (uG[SH_MAPK].x > 0.5 ? HI_WF : TEX_WF);
  vec2 wp = vec2(0.0);
  float wa = smoothstep(3.0, 16.0, texM / foot);
  if (wa > 0.0) {
    int e1 = clamp(int(floor(log2(texM * 2.0) + 0.5)), 8, 17);
    vec3 o1 = vec3(7.3, 3.1, 5.7) * exp2(float(e1));
    float wx = lnoise(loc + o1, K, e1), wy = lnoise(loc - o1.zxy, K, e1);
    wp = vec2((wx - 0.5) * 0.7 + (n16k - 0.5) * 0.3, (wy - 0.5) * 0.7 + (n4k - 0.5) * 0.3) * 0.55 * wa;
  }
  vec3 base;
  if (uG[SH_MAPK].x > 0.5) base = textureLod(uHi, vec2(xs + (0.5 + wp.x) / HI_WF, ((lat / C_PI + 0.5) * (HI_HF - 1.0) + 0.5 + wp.y) / HI_HF), max(0.0, log2(max(foot * 0.7 / (C_TAU * Rm / HI_WF), 1.0)))).rgb * 255.0;
  else base = textureLod(uMap, vec2(xs + (0.5 + wp.x) / TEX_WF, ((lat / C_PI + 0.5) * (TEX_HF - 1.0) + 0.5 + wp.y) / TEX_HF), max(0.0, log2(max(foot / (C_TAU * Rm / TEX_WF), 1.0)))).rgb * 255.0;
  vec3 baseMap = base;
  // (and from farther still, where a pixel is several kilometers, the new ground's color and shape are only hinted: by the pixel, so the surface and the overlay agree where they are dithered together)
  float farFade = uS2 ? smoothstep(2000.0, 7000.0, foot) : 0.0;
  if (uSnowK > 0.5) gSnowDT = (textureLod(uMap, vec2(xs + 0.5 / TEX_WF, ((lat / C_PI + 0.5) * (TEX_HF - 1.0) + 0.5) / TEX_HF), 0.0).a * 255.0 - 128.0) * 0.25; // (version 4: the climate's own snow line, gpu-terrain-light.js snowCode)
  if (uS2) base = mix(altitudeColor(base, hm, lat, normalize(vN), dd, uAXd, live, n64, n256, n4k), base, farFade);
  SurfIn si;
  si.base = base; si.loc = loc; si.K = K; si.nS = nS; si.nP = nP; si.dd = dd; si.slope = dot(nS, dd); si.hm = hm; si.foot = foot; si.live = live; si.dk = dk; si.wm = wm; si.fa = fa; si.fb = fb;
  si.n16 = n16; si.n64 = n64; si.n256 = n256; si.n1k = n1k; si.n4k = n4k; si.n16k = n16k; si.lat = lat;
  // the materials (stage 2) where they are baked; the stage 1 look where not (or the flag's materials off)
  SurfOut so; so.grad = vec3(0.0); so.rough = 0.9; so.glow = vec3(0.0);
  vec3 c = uMatK.x > 0.5 ? surfaceMat(si, so) : vec3(-1.0);
  if (c.x < 0.0) c = surface(si);
  else {
    // the material's own bump on the normal the light reads (its mips flatten it with distance), then the aerial blend of it again
    nP = normalize(nP - (so.grad - nP * dot(nP, so.grad)));
    nS = nP;
    if (aerK && !uS2) { float sw2 = min(300000.0, 0.08 * Rm); nS = normalize(mix(dd, nP, 1.0 - smoothstep(0.5 * sw2, sw2, zE))); }
  }
  if (uS2 && uFx.z > 0.5) { // (version 3: the gullies of a world with air, the slumping and terraces of one without; card only, no height changes)
    Slopes sg = slopeShade(c, nP, vN, vSlope, dd, loc, K, hm, foot, n64, n256, n1k, uFx.z < 1.5, vRivW);
    c = sg.c; nP = sg.n; nS = nP;
  }
  if (uS2) { // (version 3 stage 3: sand, pavement, playa crust and strata; card only)
    DryShade ds = dryShade(c, nP, vDry, dd, loc, K, hm, foot, n16, n64, n256, n1k);
    c = ds.c; nP = ds.n; nS = nP;
  }
  if (uS2 && (vImp.x > 0.002 || vImp.y > 0.002)) c = impactShade(c, vImp, loc, K, foot, n16, n64, n256); // (stage 4: rays, fresh ejecta, maria and lava; card only)
  if (uDecalN > 0 && !modul) { DecalOut dc = craterDecals(c, nP, vPW, foot, n16, n64); c = dc.c; nP = dc.n; nS = nP; } // (stage 3's crater decals: color and normal, no height; crater-decals.js)
  if (uS2 && (vRiv.x > 0.01 || vRiv.y > 0.01)) { RivShade rs = riverShade(c, nP, vRiv, dd, foot, n16, n64, n256); c = rs.c; nP = rs.n; nS = nP; so.rough = min(so.rough, rs.rough); } // (stage 5: water in the channels, dry beds; card only)
  if (!modul) c = wxSurface(c, nP, dd, loc, K, foot, n16, length(vPW)); // (the weather on the ground: snow, the wet, puddles; nothing in clear dry weather: gpu-wx-ground-glsl.js)
  if (farFade > 0.0) nS = normalize(mix(nS, dd, 0.3 * farFade));
  // the light: the star through sunSoft's terminator on the pixel's normal (the ball's own floor and terminator with the aerial look)
  vec3 Lb = uG[SH_LB].xyz;
  float lam0 = dot(nS, Lb), flr = aerK ? 0.03 : 0.06;
  float lit = flr + lsSunSoft(aerK ? lam0 : (lam0 * 1.2 - 0.09) / 1.05), sunT = lit - flr;
  // (version 3: the ground's long shadows, gpu-terrain-shadow.js; only worked where the star is in the sky at all)
  float seenSun = 1.0;
  if (uS2 && uFx.x > 0.5 && sunT > 0.0) seenSun = sunShadow(dd, hm);
  // the sky's fill: a face the star does not reach is lit by the sky and the ground round it (only the deficit against level ground is added, so level ground is as the ball has it)
  vec3 litV = vec3(lit);
  float lamF = dot(dd, Lb);
  {
    float litFlat = flr + lsSunSoft(aerK ? lamF : (lamF * 1.2 - 0.09) / 1.05);
    float deficit = max(0.0, litFlat - (flr + sunT)), day = smoothstep(-0.12, 0.3, lamF);
    bool air = uG[SH_HZ].w > 0.5;
    vec3 skyC = uG[SH_AER1].w > 0.0 ? uG[SH_AER1].xyz : vec3(0.0);
    vec3 tintS = mix(vec3(1.0), skyC / max(max(skyC.r, max(skyC.g, skyC.b)), 1.0), skyC.r + skyC.g + skyC.b > 0.0 ? 0.5 : 0.0);
    float seen = 0.55 + 0.45 * clamp(dot(nP, dd), 0.0, 1.0);
    float tilt = smoothstep(0.02, 0.3, 1.0 - clamp(dot(nP, dd), 0.0, 1.0));
    // (version 3 keeps less of this fill: with real shadows, a face turned from the star may be darker, and the relief reads)
    float kFill = uS2 ? 0.65 : 1.0;
    litV += tintS * kFill * ((air ? 0.8 : 0.18) * deficit * seen * (0.4 + 0.6 * day) + (air ? 0.4 : 0.07) * tilt * (0.3 + 0.7 * day) * (1.0 - 0.7 * sunT));
  }
  if (uS2) {
    // (a shadowed face keeps the sky's share of the light it lost, blue where there is air, next to nothing where there is none; the low sun is warm)
    bool air = uG[SH_HZ].w > 0.5;
    float lost = sunT * (1.0 - seenSun);
    float low = air ? (1.0 - smoothstep(0.02, 0.35, lamF)) * smoothstep(-0.08, 0.05, lamF) * (1.0 - smoothstep(30000.0, 120000.0, zE)) : 0.0;
    litV += vec3(sunT * seenSun) * low * vec3(0.55, 0.3, 0.05); // (warmer, and brighter as the eye grows used to a low sun)
    litV -= vec3(lost);
    litV += lost * (air ? uFx.w * vec3(0.9, 0.95, 1.1) : vec3(0.02));
    // (and nowhere darker than the open sky leaves a shaded place: a valley at a low sun still reads)
    litV = max(litV, air ? vec3(0.12, 0.125, 0.14) * smoothstep(-0.05, 0.2, lamF) : vec3(flr * 0.8));
    sunT *= seenSun;
  }
  if (modul) {
    // the ball's pixel, times what the relief does to the light and the color against the smooth sphere it was lit as
    vec3 under = texelFetch(uBaseC, P, 0).rgb;
    float sphereLit = flr + lsSunSoft(aerK ? lamF : (lamF * 1.2 - 0.09) / 1.05);
    // (the light's change whole; the color's mostly as brightness: the air over the ball has already tinted it, and a channel times two would glare through it)
    vec3 kc = (c + 6.0) / (baseMap + 6.0);
    float kl = dot(kc, vec3(0.299, 0.587, 0.114));
    vec3 k = 1.0 + 0.9 * ((litV + 0.03) / (sphereLit + 0.03) * mix(vec3(1.0), mix(vec3(kl), kc, 0.25), 0.5) - 1.0);
    // (a cloud over it keeps its own light: whiter and brighter than the ground there)
    float lumU = dot(under, vec3(0.299, 0.587, 0.114)) * 255.0, lumG = dot(baseMap, vec3(0.299, 0.587, 0.114)) * clamp(sphereLit, 0.0, 1.0);
    float chroma = max(under.r, max(under.g, under.b)) - min(under.r, min(under.g, under.b));
    float cloud = smoothstep(20.0, 70.0, lumU - lumG) * (1.0 - smoothstep(0.06, 0.2, chroma));
    float dA2 = max(length(vPW), 1e-9), mu2 = clamp(-dot(vPW / dA2, dd), 0.0, 1.0);
    k = mix(clamp(k, 0.55, 1.4), vec3(1.0), max(cloud, max(1.0 - smoothstep(0.05, 0.35, mu2), 1.0 - uModeK)));
    oColor = vec4(floor(clamp(under * 255.0 * k, 0.0, 255.0)) / 255.0, 1.0);
    oDepth = zEncode(zB);
    gl_FragDepth = iz / (1.0 + iz);
    return;
  }
  vec3 tint = c * litV;
  {
    // a sheen on the smooth materials (ice, wet mud, snow) and the glow of lava (unlit)
    vec3 Vv = -vPW / max(length(vPW), 1e-9), Hh = normalize(Lb + Vv);
    float sh = (1.0 - so.rough), nh = max(dot(nS, Hh), 0.0);
    tint += vec3(255.0, 246.0, 230.0) * (sh * sh * sh * 0.35 * pow(nh, 24.0 + 80.0 * sh) * sunT) + so.glow;
  }
  tint = wxSheen(tint, -vPW / max(length(vPW), 1e-9), dd, Lb, sunT); // (the sky and the star in the wet: gpu-wx-ground-glsl.js)
  vec4 aer = vec4(0.0); vec2 vl = vec2(0.0);
  float dA = max(length(vPW), 1e-9);
  if (aerK && uG[SH_AER0].z > 0.0) {
  // (the haze takes the point's own height, not one clamped to the ground's under the eye: that clamp made the whole land's haze jump as the eye crossed a coast; the same fix as gpu-ground-glsl.js, docs/approach-snaps)
    float mu = clamp(-dot(vPW / dA, dd), 0.0, 1.0), zP = hazeFloor(max(hm, 0.0), uG[SH_AER0].z), colF = clamp(abs(exp(-zP / HZ) - exp(-uG[SH_AER0].z / HZ)), 0.0, 1.0), lamS = dot(dd, Lb), m = 1.0 - mu;
    if (uG[SH_AER2].w > 0.5) vl.x = pow(max(0.0, m), 1.25) * 0.85 * clamp(lamS * 1.3 + 0.45, 0.0, 1.0) * colF;
    if (uG[SH_AER1].w > 0.0) vl.y = m * m * m * uG[SH_AER1].w * clamp(lamS + 0.35, 0.0, 1.0) * colF;
  }
  vec3 tintClear = tint;
  if (uG[SH_HZ].w > 0.5) {
    if (aerK && uG[SH_AER0].x > 0.0) {
      float mu = clamp(-dot(vPW / dA, dd), 0.0, 1.0), zP = hazeFloor(max(hm, 0.0), uG[SH_AER0].z);
      float k = 1.0 - exp(-hazeTo(uG[SH_AER0].x, dA, mu, zP, uG[SH_AER0].z));
      aer = vec4(hazeSky(uG[SH_AER1].xyz, uG[SH_AER0].y, dd, vPW, Lb), k);
    } else {
      float dist = dA / 1000.0;
      float hz = pow(clamp(dist / (uG[SH_HZ].x * 1.2), 0.0, 1.0), 1.6) * uG[SH_HZ].y;
      float hk = 1.0 + FS_HAZE * uG[SH_HZ].z * fsFwd(FS_G, dot(vPW, Lb) / dA);
      tint = mix(tint, uG[SH_HZC].xyz * hk, hz);
    }
  }
  c = floor(clamp(tint, 0.0, 255.0));
  if (aer.w > 0.0 || vl.x > 0.0 || vl.y > 0.0) {
    c = mix(c, aer.xyz, aer.w);
    c += (uG[SH_AER2].xyz - c) * vl.x;
    c += (uG[SH_AER3].xyz - c) * vl.y;
    c = floor(clamp(c, 0.0, 255.0));
  }
  if (uS2 && uFx.y > 0.5 && uG[SH_HZ].w > 0.5) {
    // (version 3 near the ground: layers of air, ridge behind ridge; from high up the ball's own haze above, so the two meet)
    float high = smoothstep(12000.0, 60000.0, zE);
    if (high < 1.0) {
      vec4 a3 = aerial3(dd, vPW, Lb, hm, zE);
      vec3 near3 = mix(tintClear, a3.xyz, a3.w);
      near3 += (uG[SH_AER2].xyz - near3) * vl.x * 0.3;
      c = floor(clamp(mix(near3, c, high), 0.0, 255.0));
    }
  }
  oColor = vec4(c / 255.0, 1.0);
  oDepth = zEncode(iz);
  gl_FragDepth = iz / (1.0 + iz);
}`;
