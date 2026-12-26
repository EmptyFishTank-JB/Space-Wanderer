// The worlds' shader (GLSL ES 3.00, WebGL2): render.js sphereFill's pixels for the stars and the solid worlds without
// rings, cloud()'s for a star's corona and speckDraw's for a world's speck, a run of them (gpu-worlds.js) drawn over the
// raster's own colors and depths, entry after entry in the run's order, each pixel by the same rules and in the same
// steps as the processor's, so it comes out the same. Its numbers come in as a block (gpu-worlds.js packRun); the
// textures are gpu-worlds-draw.js's.
//
// Kept the same by construction: one triangle over the screen, a pixel's ray as the processor makes it (framebuffer
// row j is the raster's row j: nothing flipped), what's drawn there read from the raster as it was (base and baseZ)
// and written back whole, no blending and no discard; after each entry the color truncated and held to 0..255, as
// raster.js pack() does; textures read texel by texel (texelFetch) and blended by hand, as render.js texAt does; the
// hash and the noise in uint arithmetic, bit for bit gfx.js's; and the depth back as its float32's four bytes. Where
// float32 can't hold what the processor's float64 does (the eye's place in kilometers, the time, detail finer than
// DETAIL_MAX), the numbers are made small first (packRun) or the world stays the processor's (canDraw).

import { AIR_GLSL } from '../render/scatter.js';
import { GLSL_LIGHT } from './lighting.js';
import { GIANT_GLSL } from './giantstar.js';

/** One triangle covering the screen, from the vertex's index alone (no buffers). */
export const WORLDS_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

export const WORLDS_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;

// (gpu-worlds.js's, the same numbers: tests/gpu-worlds.test.mjs reads them from here)
const int MAX_E = 16;
const int ENTRY = 12;
const int DISC_STAR = 1;
const int DISC_PLANET = 2;
const int GLOW = 3;
const int SPECK = 4;
const int CLOUDS = 1;
const int GLOWTEX = 2;
const int DETAIL = 4;
const int ATMO = 8;
const int HALO = 16;
const int LIMB = 32;
const int HI = 64;
const int TEX_WI = 384;
const int TEX_HI = 192;
const float TEX_W = 384.0;
const float TEX_H = 192.0;
const float TAU = 6.283185307179586;
const float PI = 3.141592653589793;
// (the air's forward scattering: scatter.js's numbers and lobe, the processor's own)
${AIR_GLSL}
${GLSL_LIGHT}

layout(std140) uniform Run { vec4 uView; vec4 uE[MAX_E * ENTRY]; };
uniform sampler2D uBase;
uniform sampler2D uBaseZ;
/*Z_GLSL*/
uniform sampler2DArray uFace;
uniform sampler2DArray uAux;
uniform vec2 uStar; // (the float frame's star, emissive.js star and point as factors on the gamma value: its face and its far white point; 1, 1 on a byte frame)
uniform sampler2D uHi; // (the fine map of the one world in the run that has it: 1024 x 512, RGBA8, linear, mipmapped)
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;

// gfx.js hash(): Math.imul's products are uint multiplication's low 32 bits, its >>> uint's >>
float hash3(int x, int y, int s) {
  uint h = uint(x) * 374761393u + uint(y) * 668265263u + uint(s) * 2147483647u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return float(h ^ (h >> 16u)) / 4294967296.0;
}
float corner(ivec3 c, int i, int j, int k, int s) { return hash3(c.x + i + (c.z + k) * 7919, c.y + j, s); }
float lerp(float a, float b, float t) { return a + (b - a) * t; }
// gfx.js noise3() at p + lat, lat whole steps of its lattice: what's too big for a float32 (the time's phase) added
// to the lattice's corners as integers, the fraction kept in p
float noise3o(vec3 p, ivec3 lat, int s) {
  vec3 p0 = floor(p), t = p - p0;
  t = t * t * (3.0 - 2.0 * t);
  ivec3 c = ivec3(p0) + lat;
  return lerp(
    lerp(lerp(corner(c, 0, 0, 0, s), corner(c, 1, 0, 0, s), t.x), lerp(corner(c, 0, 1, 0, s), corner(c, 1, 1, 0, s), t.x), t.y),
    lerp(lerp(corner(c, 0, 0, 1, s), corner(c, 1, 0, 1, s), t.x), lerp(corner(c, 0, 1, 1, s), corner(c, 1, 1, 1, s), t.x), t.y),
    t.z);
}
// a texel of a world's face or its extras (clouds, glow), 0..255 as the processor's arrays hold it
vec3 face(int i, int j, int layer) { return round(texelFetch(uFace, ivec3(i, j, layer), 0).rgb * 255.0); }
vec2 aux(int i, int j, int layer) { return round(texelFetch(uAux, ivec3(i, j, layer), 0).rg * 255.0); }

${GIANT_GLSL}
// a star's face (render.js sphereFill, its star): granules turning over with the time, darker to the limb. The card's own past the
// processor's (giantstar.js): a cool giant's cells ([10].x), a hot star's colors without the warm lift ([10].z 0), and no granule
// contour lines on a very large disc
vec3 starColor(int e, vec3 bp, float mu) {
  if (uE[e + 10].x > 0.5) return giantFace(e, bp, mu);
  vec4 e7 = uE[e + 7], e8 = uE[e + 8];
  float ttF = e7.w;
  int ttI = int(e8.w);
  vec3 p = bp * 16.0;
  float n1 = noise3o(vec3(p.x + ttF, p.y, p.z), ivec3(ttI, 0, 0), 9);
  float n2 = noise3o(vec3(p.x * 0.23 - ttF, p.y * 0.23, p.z * 0.23), ivec3(-ttI, 0, 0), 12);
  float n3 = e7.z > 90.0 ? noise3o(vec3(p.x * 4.0, p.y * 4.0 + ttF, p.z * 4.0), ivec3(0, ttI, 0), 13) : 0.5;
  float lane = abs(n1 - 0.5) < 0.035 ? mix(0.9, 1.0, smoothstep(110.0, 200.0, e7.z)) : 1.0; // (the lines fade out on a very large disc)
  float gran = (0.84 + 0.18 * n1 + 0.1 * (n2 - 0.5) + 0.08 * (n3 - 0.5)) * lane;
  float kk = (0.5 + 0.5 * mu) * gran;
  float m7 = pow(max(0.0, mu), 0.7);
  vec3 hot = e8.xyz, limbC = uE[e + 9].xyz;
  return min(vec3(255.0), (limbC + (hot - limbC) * m7) * kk + vec3(20.0, 10.0, 0.0) * uE[e + 10].z);
}

// a solid world's face (render.js sphereFill, its world): its texture, finer detail as you come in, its clouds, the
// light, its limb, what glows of its own and its air's rim. bp its point turned with it, nn the same from the eye's
// axes, t how far along the ray (in its radius)
vec3 planetColor(int e, int flags, int layer, int seed, vec3 bp, vec3 nn, float mu, float cs, float t, float F) {
  vec4 e7 = uE[e + 7];
  float R = e7.x;
  float lat = asin(clamp(bp.z, -1.0, 1.0)), lon = atan(bp.y, bp.x);
  float fu = (lon / TAU) * TEX_W;
  if (fu < 0.0) fu += TEX_W;
  if (fu >= TEX_W) fu -= TEX_W;
  float fv = clamp((lat / PI + 0.5) * (TEX_H - 1.0), 0.0, TEX_H - 1.001);
  int i0 = int(fu), j0 = int(fv), i1 = (i0 + 1) % TEX_WI, j1 = min(j0 + 1, TEX_HI - 1);
  float wu = fu - float(i0), wv = fv - float(j0);
  vec3 c = (face(i0, j0, layer) * (1.0 - wu) + face(i1, j0, layer) * wu) * (1.0 - wv) + (face(i0, j1, layer) * (1.0 - wu) + face(i1, j1, layer) * wu) * wv;
  if ((flags & HI) != 0) { // (a plate world's fine map: its color read with the card's own filtering, in place of the 384 map's blocks)
    float footTex = (t / F) * 1024.0 / TAU;
    c = textureLod(uHi, vec2(lon / TAU + (lon < 0.0 ? 1.0 : 0.0) + 0.5 / 1024.0, ((lat / PI + 0.5) * 511.0 + 0.5) / 512.0), max(0.0, log2(max(footTex * 0.7, 1.0)))).rgb * 255.0;
  }
  if ((flags & DETAIL) != 0) {
    float foot = (t * R) / F, dk = 0.0, Fq = 96.0;
    for (int q = 0; q < 4; q++) {
      float cell = R / Fq, w = cell / (foot * 1.5) - 1.0;
      if (w <= 0.0) break;
      dk += min(1.0, w) * 0.15 * (noise3o(bp * Fq, ivec3(0), seed + q) - 0.5);
      Fq *= 4.0;
    }
    c *= 1.0 + dk;
  }
  float ca = 0.0;
  if ((flags & CLOUDS) != 0) {
    float cu = floor(fu + e7.y);
    if (cu >= TEX_W) cu -= TEX_W;
    ca = aux(int(cu), j0, layer).r / 255.0;
    if (ca > 0.0) c += (uE[e + 8].xyz - c) * ca;
  }
  float lam = dot(nn, uE[e + 6].xyz);
  float sh = 0.03 + lsSunSoft(lam);
  c *= sh;
  if (ca > 0.0) c += uE[e + 8].xyz * (fsSilver(cs, lam) * ca);
  if ((flags & LIMB) != 0) {
    float lw = pow(max(0.0, 1.0 - mu), 1.25) * 0.85 * clamp(lam * 1.3 + 0.45, 0.0, 1.0);
    c += (uE[e + 10].xyz - c) * lw;
  }
  if ((flags & GLOWTEX) != 0) {
    float gl = aux(i0, j0, layer).g / 255.0;
    if (gl > 0.0) c += uE[e + 11].xyz * (gl * (0.6 + 0.6 * (1.0 - clamp(sh, 0.0, 1.0))));
  }
  if ((flags & ATMO) != 0) {
    float m = 1.0 - mu;
    float rim = m * m * m * uE[e + 8].w * clamp(lam + 0.35, 0.0, 1.0);
    c += (uE[e + 9].xyz - c) * rim;
    float wb = fsBack(uE[e + 10].w, cs, m * m * m, lam);
    if (wb > 0.0) c += mix(uE[e + 9].xyz, FS_TINT, FS_TINTK) * wb;
  }
  return c;
}

void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uBase, P, 0);
  vec3 col = round(base.rgb * 255.0);
  float alpha = round(base.a * 255.0);
  float dep = zDecode(texelFetch(uBaseZ, P, 0));
  float W = uView.x, H = uView.y, F = uView.z;
  int n = int(uView.w);
  vec2 pc = vec2(P);
  // the pixel's ray, as the processor's (y down the raster), in the eye's axes: forward, right, up
  float dx = (pc.x + 0.5 - W / 2.0) / F, dy = -(pc.y + 0.5 - H / 2.0) / F;
  vec3 d = vec3(1.0, dx, dy);
  float a = 1.0 + dx * dx + dy * dy;
  for (int i = 0; i < MAX_E; i++) {
    if (i >= n) break;
    int e = i * ENTRY;
    vec4 box = uE[e + 1];
    if (pc.x < box.x || pc.y < box.y || pc.x > box.z || pc.y > box.w) continue;
    vec4 e0 = uE[e];
    int kind = int(e0.x);
    if (kind == GLOW) {
      // cloud(): a soft glow on the sky, behind anything solid
      vec4 g = uE[e + 2], gc = uE[e + 3];
      float gx = (pc.x - g.x) / g.z, gy = (pc.y - g.y) / g.z, q = gx * gx + gy * gy;
      if (q < 1.0 && !(dep > gc.w)) { col = clamp(floor(col + gc.rgb * ((1.0 - q) * (1.0 - q) * g.w)), 0.0, 255.0); alpha = 255.0; }
      continue;
    }
    if (kind == SPECK) {
      // speckDraw(), a world's: its light added where nothing solid is, and its depth once it's bright enough to hide what's behind
      vec4 s = uE[e + 2];
      if (uE[e + 3].w > 0.5) { if (s.z > dep) { col = vec3(255.0 * uStar.y); dep = s.z; alpha = 255.0; } continue; } // (a star's: a white point, speckDraw's)
      if (s.z > dep) {
        if (!(dep > 0.0)) { col = clamp(floor(col + uE[e + 3].rgb * s.w), 0.0, 255.0); alpha = 255.0; }
        dep = max(dep, s.w > 0.4 ? s.z : 0.0);
      }
      continue;
    }
    // a disc: the ray against the ball, in its radius (the eye from its middle, oc: |oc|² = 1 + c2)
    int flags = int(e0.y);
    vec4 e2 = uE[e + 2];
    vec3 oc = e2.xyz;
    float c2 = e2.w, R = uE[e + 7].x;
    float bq = dot(oc, d);
    vec3 cx = cross(oc, d);
    float q2 = dot(cx, cx);
    float disc = a - q2; // (bq² - a·c2 without two big squares taken apart)
    bool hit = false;
    if (disc >= 0.0) {
      float t = c2 / (-bq + sqrt(disc)); // (the near root, in the form that keeps its digits)
      if (t > 0.0) {
        float iz = 1.0 / (t * R * 1000.0);
        // (the handoff's band (handoff-fade.js): the ground's world drawn as it was above the handoff, its depth on the sphere zR of its radius, the lowest the ground goes; 0 on every other disc)
        float zR = kind == DISC_PLANET ? uE[e + 11].w : 0.0;
        if (zR > 0.0) { float dz = a * zR * zR - q2, tz = dz >= 0.0 ? (c2 + 1.0 - zR * zR) / (-bq + sqrt(dz)) : -1.0; iz = tz > 0.0 ? 1.0 / (tz * R * 1000.0) : iz * 0.999; }
        if (iz > dep) {
          hit = true;
          vec3 nn = oc + d * t;
          vec3 bp = vec3(dot(nn, uE[e + 3].xyz), dot(nn, uE[e + 4].xyz), dot(nn, uE[e + 5].xyz));
          float mu = -dot(nn, d) / sqrt(a);
          vec3 c = kind == DISC_STAR ? starColor(e, bp, mu) : planetColor(e, flags, int(e0.z), int(e0.w), bp, nn, mu, dot(d, uE[e + 6].xyz) / sqrt(a), t, F);
          col = clamp(floor(c), 0.0, 255.0);
          if (kind == DISC_STAR) col *= uStar.x; // (above white on a float frame: its middle over, its darkened limb under)
          alpha = 255.0;
          dep = iz;
        }
      }
    }
    if (!hit && (flags & HALO) != 0) {
      // the air: a glow round the limb, lit on the day side
      float tc = -bq / a;
      if (tc > 0.0 && dep < 1.0 / (tc * R * 1000.0)) {
        float aD = uE[e + 9].w, hmin = sqrt(max(0.0, q2 / a)) - 1.0;
        if (hmin < aD && hmin > 0.0) {
          vec3 q = oc + d * tc;
          float lit = clamp(dot(q, uE[e + 6].xyz) / length(q) + 0.3, 0.0, 1.0);
          float k = 1.0 - hmin / aD;
          float w = k * k * uE[e + 8].w * 0.85 * lit;
          // (and the air lit from behind, the star's light scattered forward along the limb: scatter.js)
          float wb = fsBack(uE[e + 10].w, dot(d, uE[e + 6].xyz) / sqrt(a), k * k, dot(q, uE[e + 6].xyz) / length(q));
          if (w > 0.004 || wb > 0.004) { col = clamp(floor(col + uE[e + 9].xyz * w + mix(uE[e + 9].xyz, FS_TINT, FS_TINTK) * wb), 0.0, 255.0); alpha = 255.0; }
        }
      }
    }
  }
  oColor = vec4(col, alpha) / 255.0;
  // the depth as the shared frame holds it (frame.js: the float itself, or its four bytes)
  oDepth = zEncode(dep);
}`;

/** The shader's hash (hash3), the same steps in JS: uint products (Math.imul's low bits), unsigned shifts. Its uint. */
export function hashBits(x, y, s) {
  let h = (Math.imul(x >>> 0, 374761393) + Math.imul(y >>> 0, 668265263) + Math.imul(s >>> 0, 2147483647)) >>> 0;
  h = Math.imul((h ^ (h >>> 13)) >>> 0, 1274126177) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}
/** hash3 as the card gives it: the uint made a float32 (24 bits kept), over 2³². */
export const hashTwin = (x, y, s) => Math.fround(hashBits(x, y, s)) / 4294967296;
/** The shader's noise3o in JS (float64, hashBits for the hash): gfx.js noise3(p + lat) with lat whole steps of the lattice. */
export function noise3oTwin(p, lat, s) {
  const lerp = (a, b, t) => a + (b - a) * t, sm = (t) => t * t * (3 - 2 * t);
  const p0 = p.map(Math.floor), t = p.map((v, i) => sm(v - p0[i])), c = p0.map((v, i) => v + lat[i]);
  const h = (i, j, k) => hashBits(c[0] + i + (c[2] + k) * 7919, c[1] + j, s) / 4294967296;
  return lerp(lerp(lerp(h(0, 0, 0), h(1, 0, 0), t[0]), lerp(h(0, 1, 0), h(1, 1, 0), t[0]), t[1]), lerp(lerp(h(0, 0, 1), h(1, 0, 1), t[0]), lerp(h(0, 1, 1), h(1, 1, 1), t[0]), t[1]), t[2]);
}
