// The near ground on the graphics card (GLSL ES 3.00, WebGL2): render.js ground() and detail() drawn into the one GPU frame (gpu-ground.js says what and why). Programs:
//   GROUND_VS + GROUND_FS  the rings of triangles, one instanced draw: a ring an instance, a triangle three vertices from the vertex's index alone (the corners, the normal and the
//                          albedo in the static table, the grain's phase in the frame's record); the light (sunSoft's feathered terminator, the starlight floor, the racers' lamps, the
//                          haze toward the star) is the processor's per triangle, in the vertex shader; the grain is laid per pixel, read nearest as Raster.tri reads it
//   ROCK_VS + ROCK_FS      the boulders and stones: an instance a rock, its facets from the shape table (rocks.js rockOf), lit per facet as detail() lights them
//   PLANT_VS + FLAT_FS     the tufts, shrubs and trees: five triangles from the instance alone
// Every constant is the processor's: lighting.js's GLSL, scatter.js's lobe, the near plane (raster.js). Depth is the raster's own (1/z in meters, the same encoding every pass of the
// frame writes: frame.js).
import { WXG_DECL, WXG_LIB } from './gpu-wx-ground-glsl.js';
import { HANDOFF_GLSL } from './handoff-fade.js';
import { GLSL_LIGHT } from './lighting.js';
import { AERIAL_GLSL } from './aerial-glsl.js';
import { AIR_GLSL } from '../render/scatter.js';
import { NEAR } from '../walk/raster.js';
import { SH, GROUND_VEC4, TRIS, MAX_GRIDS, MAX_LAMPS, SHAPE_TINT, SHAPE_HEAD, MAX_FACETS, GN } from './gpu-ground.js';
import { CELLS } from './ground.js';
import { TEX_W, TEX_H, HI_W, HI_H } from '../render/celestial.js';
import { GRAIN } from './grain.js';
import { CLOUD_NODES, CLOUD_NODES_H } from './gpu-clouds.js';
import { SHADOW_LIB } from './gpu-terrain-shadow.js';

export const INSTANCE_SHADOW = `${SHADOW_LIB}
uniform vec4 uShEye; // (on the unified surface: the eye's place, body-fixed, m, and the world's radius, m: the terrain's long shadows, gpu-terrain-shadow.js)
uniform vec2 uShK;   // (x: 1 where there are shadows to look up; y: the share of a rock's ambient light left in one)
float instanceSun(vec3 rel) { vec3 w = uShEye.xyz + rel; float d = length(w); return sunShadow(w / d, d - uShEye.w); }`;

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
const DEFS = [
  ...Object.entries(SH).filter(([k]) => k !== 'N').map(([k, v]) => `#define SH_${k} ${v}`),
  `#define GR_N ${GROUND_VEC4}`, `#define TRIS ${TRIS}`, `#define MAXG ${MAX_GRIDS}`, `#define MAXL ${MAX_LAMPS}`, `#define S_NEAR ${f(NEAR)}`, `#define GRAIN ${f(GRAIN)}`, `#define GN_F ${f(GN)}`, `#define HALF_F ${f(CELLS / 2)}`,
  `#define CLOUD_NODES ${CLOUD_NODES}.0`, `#define CLOUD_NODES_H ${CLOUD_NODES_H}.0`, `#define SHAPE_TINT ${SHAPE_TINT}`, `#define SHAPE_HEAD ${SHAPE_HEAD}`, `#define MAXF ${MAX_FACETS}`, `#define TEX_WF ${f(TEX_W)}`, `#define TEX_HF ${f(TEX_H)}`, `#define HI_WF ${f(HI_W)}`, `#define HI_HF ${f(HI_H)}`,
].join('\n');

export const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
precision highp usampler2D;
${DEFS}
${GLSL_LIGHT}
${AIR_GLSL}
const float HZ = 1200.0;   // (the air's scale height in meters: the ball's own, gpu-ocean-glsl.js)
float cl01(float x) { return x <= 0.0 ? 0.0 : x >= 1.0 ? 1.0 : x; }
${AERIAL_GLSL}
layout(std140) uniform Ground { vec4 uG[GR_N]; };
`;

/** The camera's projection of an eye-relative point (body frame, meters): clip coordinates, the view depth in w (the near plane at S_NEAR, as the processor clips). */
export const PROJECT = `
uniform vec4 uClipP[2]; // the water reflection's clip (src/render/gpu/clip-plane.js): the water's up (body frame) and offset, 1 / 2R; all 0 (nothing clipped) but in the reflected view
out float vClipD;       // the point's height over the water's sphere there (m; clipped under 0 by the fragment shaders that read it)
vec4 project(vec3 rel) {
  float zf = dot(rel, uG[SH_CF].xyz), cn = dot(rel, uClipP[0].xyz);
  vClipD = cn + uClipP[0].w + (dot(rel, rel) - cn * cn) * uClipP[1].x;
  return vec4(dot(rel, uG[SH_CR].xyz) * 2.0 * uG[SH_VIEW].z / uG[SH_VIEW].x, -dot(rel, uG[SH_CU].xyz) * 2.0 * uG[SH_VIEW].z / uG[SH_VIEW].y, zf - 2.0 * S_NEAR, zf);
}
const vec4 GONE = vec4(0.0, 0.0, -2.0, 1.0);
`;

/** The pixel's own light in the rings' fragment shader (the card's only): each racer's lamp by cone and range and how squarely the surface faces it, at this pixel; the clouds' shadow (a coarse field by screen position) on the star's part. */
const FX_PIXEL = `
  if ((fl & 2) != 0) {
    vec2 cu = (gl_FragCoord.xy / uG[SH_VIEW].xy) * vec2(CLOUD_NODES, CLOUD_NODES_H);
    float cl = texture(uCloud, (cu + 0.5) / (vec2(CLOUD_NODES, CLOUD_NODES_H) + 1.0)).r;
    tint -= (1.0 - cl) * vSunK;
  }
  if ((fl & 1) != 0) {
    int nl = int(uG[SH_NL].x + 0.5);
    float lp = 0.0;
    for (int l = 0; l < MAXL; l++) {
      if (l >= nl) break;
      vec4 a = uG[SH_LAMPS + 2 * l], b = uG[SH_LAMPS + 2 * l + 1];
      vec3 v = vPos - a.xyz;
      float dl = length(v);
      if (dl > a.w || dl < 0.01) continue;
      lp += b.w * lsRange(dl, a.w, 0.3) * lsCone(dot(v, b.xyz) / dl, 0.3125, 0.9375) * clamp(-dot(v, vN) / dl + 0.3, 0.0, 1.0);
    }
    tint += vLampK * lp;
  }`;


/** The card's own water look on the ground (stage 3b: nothing in the processor's frame): a river as water, the shore's wet sand. Takes the pixel's color c (land, lit and grained) and returns it with them laid in. */
const WATER_LOOK = `
  if (wv.x > 0.0 || wv.y > 0.0) {
    // the shore's sand, wet where the water's side begins: darker and a little cooler, a sheen toward the sky (the sea's own pass draws the water over the sunk side)
    float wet = smoothstep(0.08, 0.7, wv.y);
    c = mix(c, c * vec3(0.66, 0.68, 0.72), wet);
    // a river: water where the corners' weight is past half, the land's color kept for the bank. Fresnel sky, the star's glint, a lighter shallow at the bank, a lace of foam at its edge
    float wr = wv.x, water = smoothstep(0.4, 0.6, wr);
    if (wr > 0.38) {
      vec3 v = normalize(vPW);
      float mu = clamp(-dot(v, vUp), 0.03, 1.0), fr = 0.02 + 0.98 * pow(1.0 - mu, 5.0);
      vec3 Ls = uG[SH_LB].xyz, sky = uG[SH_HZ].w > 0.5 ? uG[SH_HZC].xyz * 1.4 : vec3(6.0, 8.0, 12.0);
      float deepK = mix(1.18, 0.78, smoothstep(0.6, 1.0, wr));
      vec3 cwat = vWC * deepK * (1.0 - fr) + sky * fr;
      float up = max(dot(vUp, Ls), 0.0), gl = pow(max(dot(reflect(v, vUp), Ls), 0.0), 140.0) * smoothstep(0.0, 0.12, up) * 210.0;
      cwat += vec3(gl);
      float edge = smoothstep(0.38, 0.44, wr) * (1.0 - smoothstep(0.46, 0.56, wr));
      cwat = mix(cwat, vec3(235.0, 240.0, 240.0) * clamp(0.25 + up, 0.0, 1.0), edge * 0.45);
      c = mix(c, min(vec3(255.0), floor(cwat)), water);
    }
  }`;


/**
 * The crisp look (the card's own; view.fx bit 4): the ground's color, light and normal per PIXEL instead of per triangle, so the near ground has no tiles or diamonds from 300 km to the surface.
 *   - the normal is the vertices' smooth ones interpolated (the sun's terminator, the lamps and the haze are worked per pixel from it, the processor's own formulas);
 *   - the color is the world's map read per pixel (the fine map where the world has one, else the 384 map; linear, mipmapped by the pixel's footprint), the same source the ball is drawn from, so the
 *     handoff at 300 km does not change color; over it the ground's own terms from the real height and slope: bare rock on steep ground, a thin beach near the sea's level, wet sand,
 *     and detail noise at every scale from 16 m to 16 km (an octave only where a pixel can show it, so it neither shimmers nor aliases);
 *   - a river is the vertices' drainage share, wobbled per pixel, so its banks wind between the vertices.
 * The noise lattice is the world's own meters: a ring hands its middle's lattice cell (1024 m cells, taken mod 4096, in float64 on the processor) and where in it, so float32 keeps a meter at any size of world.
 */
const CRISP_LIB = `
float hsh(ivec3 p) {
  uint h = (uint(p.x) * 73856093u) ^ (uint(p.y) * 19349663u) ^ (uint(p.z) * 83492791u);
  h ^= h >> 15; h *= 2246822519u; h ^= h >> 13; h *= 3266489917u; h ^= h >> 16;
  return float(h & 65535u) * (1.0 / 65535.0);
}
// value noise on cells of 2^e meters: loc the point in meters from the ring's lattice cell, K that cell (1024 m, mod 4096)
// a texel (integer) of the grain on the ground's plane (the ring's cube face: the two axes ax of the body's), texels 2^lo meters wide
ivec2 gcell(vec3 loc, vec3 K, ivec2 ax, int lo) {
  float s = exp2(float(lo));
  vec2 l = vec2(loc[ax.x], loc[ax.y]), k = vec2(K[ax.x], K[ax.y]);
  if (lo <= 10) return ivec2(k + 0.5) * (1 << (10 - lo)) + ivec2(floor(l / s));
  return ivec2(floor((k * 1024.0 + l) / s));
}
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
// a grain texel of a 64 x 64 texture at a global texel q, in one tiling (shift half a tile or none), the tile's own offset, turn and flip
float tileTex(highp usampler2D tx, ivec2 q, int salt) {
  ivec2 l = q & 63, t = (q - l) >> 6;
  uint h = uint(t.x) * 374761393u ^ uint(t.y) * 668265263u ^ uint(salt) * 2246822519u;
  h = (h ^ (h >> 13)) * 1274126177u; h ^= h >> 16;
  if ((h & 4096u) != 0u) l.x = 63 - l.x;
  if ((h & 8192u) != 0u) l.y = 63 - l.y;
  if ((h & 16384u) != 0u) l = l.yx;
  return float(texelFetch(tx, (l + ivec2(int(h & 63u), int((h >> 6) & 63u))) & 63, 0).r);
}
float grainTiled(highp usampler2D tx, ivec2 q, int salt) {
  vec2 f = (vec2(q & 63) + 0.5) * (1.0 / 64.0), s = sin(C_PI * f);
  s *= s;
  vec2 c = 1.0 - s;
  vec4 w = vec4(s.x * s.y, c.x * s.y, s.x * c.y, c.x * c.y);
  w *= w; w *= w; w *= 1.0 / (w.x + w.y + w.z + w.w); // (the windows to the fourth power: a seam is blended over a short way, and most of a tile is one tiling's own, so a crack or a pebble stays whole)
  float v = w.x * (tileTex(tx, q, salt) - 128.0) + w.y * (tileTex(tx, q + ivec2(32, 0), salt + 11) - 128.0) + w.z * (tileTex(tx, q + ivec2(0, 32), salt + 22) - 128.0) + w.w * (tileTex(tx, q + ivec2(32, 32), salt + 33) - 128.0);
  return 128.0 + v * inversesqrt(dot(w, w));
}
in vec4 vNH;
in vec4 vLR;
flat in float vSlot;
`;
const crispFn = (fx) => `
// the pixel's lit color: returns the tint (the albedo times the light, hazed), the water's weights in wv, whether the grain is laid
vec3 crispTint(int fl, out vec2 wv, out float gk, out vec4 aer, out vec4 vl) {
  int slot = int(vSlot + 0.5);
  vec4 rg = uG[SH_RING + slot], kk = uG[SH_RING + MAXG + slot], of = uG[SH_RING + 2 * MAXG + slot];
  vec3 nP = normalize(vNH.xyz), K = kk.xyz, loc = of.xyz + vLR.xyz;
  // the normal the star's light and the bare rock read (with the ball's look, bit 8): the ball shades by the sphere's normal alone, so just under the handoff so does the mesh, and the relief's slopes
  // come in as the eye comes down (all of them by half the handoff's height): a shaded slope the ball never showed would be a step in the picture
  bool seam = (fl & 16) != 0;
  float zf = 1.0 / max(gl_FragCoord.w, 1e-9), foot = zf / uG[SH_VIEW].z, hm = vNH.w;
  vec3 dd = normalize(rg.xyz + vLR.xyz * rg.w);
  vec3 bp = vec3(dot(dd, uG[SH_BAS1].xyz), dot(dd, uG[SH_BAS2].xyz), dot(dd, uG[SH_BAS3].xyz));
  float lat = asin(clamp(bp.z, -1.0, 1.0)), lon = atan(bp.y, bp.x), xs = lon / C_TAU;
  if (xs < 0.0) xs += 1.0;
  float Rm = 1.0 / rg.w, live = uG[SH_MAPK].z;
  // detail at every scale a pixel can show: a lightness and a little warm and cool
  // (an octave a pixel can't show is not worked: its fade is exactly 0 there)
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
  // the seamless look: the scales below the 16 m octave (4 m, 1 m, 25 cm) so no scale between it and the grain is missing as the ground comes up to the eye, and a bump on the pixel's normal from the octaves
  // 25 cm to 256 m (their height by their own size: the light finds each as it can resolve it, and none flickers: an octave is only worked where it spans a few pixels)
  float hb = 0.0;
  if (seam) {
    float f4 = smoothstep(fa, fb, 4.0), f1 = smoothstep(fa, fb, 1.0), f025 = smoothstep(fa, fb, 0.25);
    float n4 = 0.5, n1 = 0.5, n025 = 0.5;
    if (f4 > 0.0) n4 = lnoise(loc, K, 2);
    if (f1 > 0.0) n1 = lnoise(loc, K, 0);
    if (f025 > 0.0) n025 = lnoise(loc, K, -2);
    dk += (n4 - 0.5) * 0.2 * f4 + (n1 - 0.5) * 0.18 * f1 + (n025 - 0.5) * 0.16 * f025;
    hb = 0.09 * ((n025 - 0.5) * 0.25 * f025 + (n1 - 0.5) * f1 + (n4 - 0.5) * 4.0 * f4 + (n16 - 0.5) * 16.0 * f16 + (n64 - 0.5) * 64.0 * f64 + (n256 - 0.5) * 256.0 * f256);
    vec3 sx = dFdx(vPW), sy = dFdy(vPW), r1 = cross(sy, nP), r2 = cross(nP, sx);
    float det = dot(sx, r1);
    nP = normalize(abs(det) * nP - sign(det) * (dFdx(hb) * r1 + dFdy(hb) * r2));
  }
  bool aerK = (fl & 8) != 0;
  vec3 dd0 = normalize(rg.xyz + vLR.xyz * rg.w), nS = nP;
  if (aerK && uG[SH_AER0].z > 0.0) { float sw = min(300000.0, 0.08 / rg.w); nS = normalize(mix(dd0, nP, 1.0 - smoothstep(0.5 * sw, sw, uG[SH_AER0].z))); }
  // the map's color, read where the pixel is; magnified far past its texel (the fine map's is tens of km), the lookup is shifted a fraction of a texel by two smooth noises (and fades away
  // at the sea's shore, and toward the handoff, where the ball is drawn from the same map unshifted), so the texels do not show as blocks or bilinear diamonds
  vec2 wp = vec2(0.0);
  if (seam) {
    float texM = C_TAU * Rm / (uG[SH_MAPK].x > 0.5 ? HI_WF : TEX_WF), swh = min(300000.0, 0.08 / rg.w);
    float wa = smoothstep(3.0, 16.0, texM / foot) * (1.0 - smoothstep(0.08 * swh, 0.25 * swh, uG[SH_AER0].z));
    if (live > 0.5) wa *= smoothstep(10.0, 60.0, hm);
    if (wa > 0.0) {
      int e1 = clamp(int(floor(log2(texM * 2.0) + 0.5)), 8, 17);
      vec3 o1 = vec3(7.3, 3.1, 5.7) * exp2(float(e1));
      float wx = lnoise(loc + o1, K, e1), wy = lnoise(loc - o1.zxy, K, e1);
      wp = vec2((wx - 0.5) * 0.7 + (n16k - 0.5) * 0.3, (wy - 0.5) * 0.7 + (n4k - 0.5) * 0.3) * 0.55 * wa;
    }
  }
  vec3 base; float mapH = hm;
  if (uG[SH_MAPK].x > 0.5) {
    vec4 s0 = textureLod(uHi, vec2(xs + (0.5 + wp.x) / HI_WF, ((lat / C_PI + 0.5) * (HI_HF - 1.0) + 0.5 + wp.y) / HI_HF), max(0.0, log2(max(foot * ((fl & 8) != 0 ? 0.7 : 1.0) / (C_TAU * Rm / HI_WF), 1.0))));
    base = s0.rgb * 255.0;
    if (live > 0.5) mapH = (s0.a * 255.0 - 128.0) / 1000.0 * uG[SH_MAPK].y;
  } else base = textureLod(uMap, vec2(xs + (0.5 + wp.x) / TEX_WF, ((lat / C_PI + 0.5) * (TEX_HF - 1.0) + 0.5 + wp.y) / TEX_HF), max(0.0, log2(max(foot / (C_TAU * Rm / TEX_WF), 1.0)))).rgb * 255.0;
  vec3 c = base * (1.0 + dk) * vec3(1.0 + wm, 1.0, 1.0 - wm);
  // bare rock where the face is steep (the pixel's own normal: not the triangle's), tinted by the world's rock
  float slope = dot(nS, dd), rk = clamp((0.88 - slope) * 4.5, 0.0, 1.0);
  vec3 rock = uG[SH_ROCK].xyz * (0.8 + 0.4 * n64) * (1.0 + 0.5 * dk);
  // the seabed (bit 64): below the sea's level the ground is the floor, sand on the shelf, silt and then dark ooze with the depth, and it is lit through the water (below)
  bool bed = (fl & 64) != 0 && hm < -0.3;
  float dpt = max(0.0, -hm);
  if (bed) {
    float ripple = 0.5 + 0.5 * sin((loc.x * 0.9 + loc.z * 0.5 + (n16 - 0.5) * 5.0) * 2.4);
    vec3 sand = vec3(198.0, 184.0, 142.0) * (0.86 + 0.28 * n16 + 0.06 * ripple * (1.0 - smoothstep(2.0, 20.0, dpt))), silt = vec3(104.0, 106.0, 98.0) * (0.8 + 0.4 * n64), ooze = vec3(66.0, 68.0, 76.0) * (0.8 + 0.4 * n256);
    c = mix(mix(silt, sand, 1.0 - smoothstep(5.0, 90.0, dpt)), ooze, smoothstep(250.0, 2500.0, dpt)) * (1.0 + 0.7 * dk);
    rk = clamp((0.9 - slope) * 4.5, 0.0, 1.0);
  }
  // strata in the bare rock (the nearer faces first: a band a pixel can't show is not worked): beds of a few meters, tens and a hundred or so, each its own lightness and warmth, by the real height with the
  // noise bending them, so a face reads as layered rock (a steep face now shows rock from 21 degrees up)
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
  // a thin beach at the sea's level and the sand wet where the water's edge is (a living world; not under snow); only on a triangle with a corner in the sea (vW.y, the corners' sea bits): low ground
  // far from any sea (a plain a few meters over the datum, 15% of real:sol Earth's land) is no beach, and painted as one it was flat pale lobes the ball never shows, popping in at the handoff and
  // changing shape as the rings refined (docs/approach-snaps)
  float lv = live * (1.0 - cold) * (1.0 - rk) * (bed ? 0.0 : 1.0) * smoothstep(0.0, 0.25, vW.y);
  float sandK = lv * (1.0 - smoothstep(1.5, 9.0, hm));
  c = mix(c, vec3(206.0, 190.0, 146.0) * (0.88 + 0.24 * n16), 0.78 * sandK);
  if (!bed) c = wxSurface(c, nP, dd0, loc, K, foot, n16, length(vPW)); // (the weather on the ground: snow, the wet, puddles; nothing in clear dry weather: gpu-wx-ground-glsl.js)
  wv = vec2(0.0);
  if (live > 0.5 && !bed) {
    float rw = vLR.w + 0.35 * ((0.55 * lnoise(loc, K, 7) + 0.45 * lnoise(loc, K, 5)) - 0.5);
    // (the rivers grow in under the handoff, from nothing at it to all of them a fifth of the way down: the ball has none, and a river's water drawn at once was a pop: docs/approach-snaps)
    vec3 gE = uG[SH_GRIDS + slot].xyz;
    float RrE = 1.0 / rg.w, nuE = -2.0 * RrE * dot(rg.xyz, gE) + dot(gE, gE), eyeH = of.w + nuE / (sqrt(max(RrE * RrE + nuE, 0.0)) + RrE), swE = min(300000.0, 0.08 * (RrE - of.w));
    wv.x = vLR.w > 0.02 ? rw * smoothstep(swE, 0.8 * swE, eyeH) : 0.0;
    wv.y = (1.0 - smoothstep(0.3, 3.2, hm)) * 0.9;
  }
  // the light: the star through sunSoft's terminator on the pixel's normal, the starlight floor, the racers' lamps
  vec3 Lb = uG[SH_LB].xyz;
  // (with the ball's aerial look, bit 8: the ball's own light: its floor and its terminator, so the light is the same each side of the handoff: gpu-worlds-glsl.js planetColor)
  float lam0 = dot(nS, Lb), flr = aerK ? 0.03 : 0.06;
  float lit = flr + lsSunSoft(aerK ? lam0 : (lam0 * 1.2 - 0.09) / 1.05), sunT = lit - flr;
  int nl = int(uG[SH_NL].x + 0.5);
  for (int l = 0; l < MAXL; l++) {
    if (l >= nl) break;
    vec4 a = uG[SH_LAMPS + 2 * l], b = uG[SH_LAMPS + 2 * l + 1];
    vec3 v = vPW - a.xyz;
    float dl = length(v);
    if (dl > a.w || dl < 0.01) continue;
    lit += b.w * lsRange(dl, a.w, 0.3) * lsCone(dot(v, b.xyz) / dl, 0.3125, 0.9375) * clamp(-dot(v, nP) / dl + 0.3, 0.0, 1.0);
  }
  float hz = 0.0, hzT = 0.0;
  // the sky's fill (bit 32): a face the star does not reach is lit by the sky and by the ground round it, not left to the starlight floor (black). Only the DEFICIT against flat ground here is added, so level
  // ground (and the ball's own look at the handoff) is exactly as it was: the fill is what a tilted face lacks of the light a level one has, by the air's strength, the star's height and how much sky the face sees
  vec3 litV = vec3(lit);
  float lamF = dot(dd0, Lb);
  if ((fl & 32) != 0) {
    float litFlat = flr + lsSunSoft(aerK ? lamF : (lamF * 1.2 - 0.09) / 1.05);
    float deficit = max(0.0, litFlat - (flr + sunT)), day = smoothstep(-0.12, 0.3, lamF);
    bool air = uG[SH_HZ].w > 0.5;
    vec3 skyC = uG[SH_AER1].w > 0.0 ? uG[SH_AER1].xyz : vec3(0.0);
    vec3 tintS = mix(vec3(1.0), skyC / max(max(skyC.r, max(skyC.g, skyC.b)), 1.0), skyC.r + skyC.g + skyC.b > 0.0 ? 0.5 : 0.0);
    float seen = 0.55 + 0.45 * clamp(dot(nP, dd0), 0.0, 1.0);
    // (and a tilted face's own share of the sky and the lit ground round it, whatever the star does on level ground: a face is never left to the floor)
    float tilt = smoothstep(0.02, 0.3, 1.0 - clamp(dot(nP, dd0), 0.0, 1.0));
    litV += tintS * ((air ? 0.8 : 0.18) * deficit * seen * (0.4 + 0.6 * day) + (air ? 0.4 : 0.07) * tilt * (0.3 + 0.7 * day) * (1.0 - 0.7 * sunT));
  }
  if (bed) {
    // through the water: the star's light by the path down to the point (slanted by the star's height), red first, and the sky's fill straight down; a deep floor keeps a faint blue glow of the scattered light
    vec3 KW = vec3(0.2, 0.026, 0.009);
    float up = max(0.45, lamF);
    vec3 attS = exp(-KW * dpt / up), attA = exp(-KW * dpt);
    vec3 glow = vec3(0.04, 0.2, 0.3) * 0.13 * smoothstep(-0.1, 0.3, lamF) * exp(-0.012 * dpt);
    litV = (litV - vec3(flr)) * attS + vec3(flr) * attA + glow;
  }
  vec3 tint = c * litV;
  if (!bed) tint = wxSheen(tint, -vPW / max(length(vPW), 1e-9), dd0, Lb, sunT); // (the sky and the star in the wet: gpu-wx-ground-glsl.js)
  aer = vec4(0.0); vl = vec4(0.0);
  float dA = max(length(vPW), 1e-9);
  // (the haze takes the point's own height (hazeFloor eases it to the sea's level from high up), not one clamped to the ground's under the eye: that clamp held a plateau at the sea's level while the eye
  // was over the water and let it go once the eye crossed the coast, the whole land's haze jumping in one frame: docs/approach-snaps)
  if (aerK && uG[SH_AER0].z > 0.0) {
    // the ball's limb and air's rim (gpu-worlds-glsl.js planetColor), by the share of the air the eye has under it (none from the ground, all from space), so they fade as the haze does
    float mu = clamp(-dot(vPW / dA, dd), 0.0, 1.0), zP = hazeFloor(max(hm, 0.0), uG[SH_AER0].z), colF = clamp(abs(exp(-zP / HZ) - exp(-uG[SH_AER0].z / HZ)), 0.0, 1.0), lamS = dot(dd, Lb), m = 1.0 - mu;
    if (uG[SH_AER2].w > 0.5) vl.x = pow(max(0.0, m), 1.25) * 0.85 * clamp(lamS * 1.3 + 0.45, 0.0, 1.0) * colF;
    if (uG[SH_AER1].w > 0.0) vl.y = m * m * m * uG[SH_AER1].w * clamp(lamS + 0.35, 0.0, 1.0) * colF;
  }
  if (uG[SH_HZ].w > 0.5 && !((fl & 64) != 0 && uG[SH_AER0].z < 0.0)) { // (an eye under the sea: no air between, the water's own fog is the underwater pass's)
    if ((fl & 8) != 0 && uG[SH_AER0].x > 0.0) {
      // the ball's own haze (aerial-glsl.js), through the air between the eye and this point: laid over the pixel's finished color (the grain and the water first: haze takes contrast away, it does not carry it)
      float mu = clamp(-dot(vPW / dA, dd), 0.0, 1.0), zP = hazeFloor(max(hm, 0.0), uG[SH_AER0].z);
      float k = 1.0 - exp(-hazeTo(uG[SH_AER0].x, dA, mu, zP, uG[SH_AER0].z));
      aer = vec4(hazeSky(uG[SH_AER1].xyz, uG[SH_AER0].y, dd, vPW, Lb), k);
      hz = k;
    } else {
      float dist = dA / 1000.0;
      hz = pow(clamp(dist / (uG[SH_HZ].x * 1.2), 0.0, 1.0), 1.6) * uG[SH_HZ].y;
      float hk = 1.0 + FS_HAZE * uG[SH_HZ].z * fsFwd(FS_G, dot(vPW, Lb) / dA);
      tint = mix(tint, uG[SH_HZC].xyz * hk, hz);
      hzT = hz;
    }
  }
  ${fx ? `if ((fl & 2) != 0) {
    vec2 cu = (gl_FragCoord.xy / uG[SH_VIEW].xy) * vec2(CLOUD_NODES, CLOUD_NODES_H);
    float cl = texture(uCloud, (cu + 0.5) / (vec2(CLOUD_NODES, CLOUD_NODES_H) + 1.0)).r;
    tint -= (1.0 - cl) * c * sunT * (1.0 - hzT);
  }` : ''}
  // the grain (pebbles, cracks, speckle: the world's two grain textures) read by the world's own meters, so it runs on unbroken across cells and rings: a texel two pixels wide, two sizes crossfaded
  gk = -1.0;
  if (hz < 0.6 && wv.x < 0.4) {
    vec3 ad = abs(rg.xyz);
    ivec2 ax = (ad.x >= ad.y && ad.x >= ad.z) ? ivec2(1, 2) : (ad.y >= ad.z ? ivec2(2, 0) : ivec2(0, 1));
    float e = clamp(log2(2.0 * foot), -6.0, 14.0), fe = fract(e);
    int lo = int(floor(e));
    float g0, g1, b0, b1;
    if (seam) {
      // (no repeat: each 64-texel tile of a scale is a window of the texture at its own random offset, turn and flip, and four tilings, each shifted half a tile from the next, are blended by windows that
      // are nil on their own tile's edges, with the variance kept (so a seam never shows and the blend does not wash the grain out): a pattern never comes round again, on the ground or in the sky's view of it)
      // (each scale's tiles hashed by the scale itself, not by which of the two crossfaded slots reads it: where the footprint crosses a power of two the finer slot hands its scale on to the
      // coarser, and with a salt per slot the same scale's tiles turned another way there, a seam at a fixed distance that swept the ground as the eye came down: docs/approach-snaps)
      g0 = grainTiled(uGrain, gcell(loc, K, ax, lo), 64 + lo); g1 = grainTiled(uGrain, gcell(loc, K, ax, lo + 1), 65 + lo);
      b0 = grainTiled(uBroad, gcell(loc, K, ax.yx, lo + 2), 130 + lo); b1 = grainTiled(uBroad, gcell(loc, K, ax.yx, lo + 3), 131 + lo);
    } else {
      g0 = float(texelFetch(uGrain, gcell(loc, K, ax, lo) & 63, 0).r); g1 = float(texelFetch(uGrain, gcell(loc, K, ax, lo + 1) & 63, 0).r);
      b0 = float(texelFetch(uBroad, gcell(loc, K, ax.yx, lo + 2) & 63, 0).r); b1 = float(texelFetch(uBroad, gcell(loc, K, ax.yx, lo + 3) & 63, 0).r);
    }
    gk = floor(mix(g0, g1, fe) * mix(b0, b1, fe) / 128.0);
    // (with the ball's look: the grain is detail, it leaves the mean as it found it (the textures' own mean is below 128: they would darken the ground by a tenth), and a texel wider than a few hundred meters is
    // no grain of the surface: its contrast goes as the texel grows, so the ball, which has none, and the mesh come to the same picture)
    if ((fl & 8) != 0) gk = 128.0 + (gk / max(uG[SH_AER3].w, 0.3) - 128.0) * (1.0 - smoothstep(64.0, 2048.0, 2.0 * foot));
  }
  return tint;
}`;

/** The rings' triangles. */
/** The rings' vertex shader; fx: the lamps' pools and the clouds' shadows are the pixel's (the card's only: the fragment shader), the vertex keeps the star's and the haze. */
export const groundVS = (fx) => `${HEAD}${PROJECT}
uniform highp sampler2DArray uStat;  // RGBA32F, STAT_TEXELS wide, TRIS tall, a layer a ring
uniform highp sampler2D uDyn;        // RGBA32F, DYN_TEXELS wide, MAXG * TRIS tall
flat out vec3 vTint;
flat out vec4 vBase;
flat out vec4 vM;
flat out float vMode;
flat out vec2 vNeg;
out vec2 vD;
out vec2 vW;          // the water's weight at each corner (the river's, the sea's), by the card's own look: smooth over the triangle
flat out vec3 vWC;    // the river's water, lit and hazed as the triangle is
flat out vec3 vUp;
out vec3 vPW;         // the point eye-relative (the view's ray for the water's sky)
out vec4 vNH;         // the crisp look's: the corner's smooth normal and its height (m)
out vec4 vLR;         // the point's meters from the ring's middle and the river's share
flat out float vSlot;
${fx ? 'flat out vec3 vSunK;\nflat out vec3 vLampK;\nflat out vec3 vN;\nout vec3 vPos;' : ''}
void main() {
  int vid = gl_VertexID, tri = vid / 3, corner = vid - tri * 3, slot = gl_InstanceID;
  vec4 grid = uG[SH_GRIDS + slot];
  vec4 rec2 = texelFetch(uDyn, ivec2(2, slot * TRIS + tri), 0);
  if (rec2.x < 0.5) { gl_Position = GONE; ${fx ? 'vSunK = vec3(0.0); vLampK = vec3(0.0); vN = vec3(0.0); vPos = vec3(0.0);' : ''} vTint = vec3(0.0); vBase = vec4(0.0); vM = vec4(0.0); vMode = 0.0; vNeg = vec2(0.0); vD = vec2(0.0); vW = vec2(0.0); vWC = vec3(0.0); vUp = vec3(0.0); vPW = vec3(0.0); vNH = vec4(0.0); vLR = vec4(0.0); vSlot = 0.0; return; }
  int layer = int(grid.w + 0.5);
  vec4 s0 = texelFetch(uStat, ivec3(0, tri, layer), 0), s1 = texelFetch(uStat, ivec3(1, tri, layer), 0), s2 = texelFetch(uStat, ivec3(2, tri, layer), 0);
  vec3 nn = texelFetch(uStat, ivec3(3, tri, layer), 0).xyz, cc = texelFetch(uStat, ivec3(5, tri, layer), 0).xyz;
  vec4 mm = texelFetch(uStat, ivec3(6, tri, layer), 0);
  vec4 r0 = texelFetch(uDyn, ivec2(0, slot * TRIS + tri), 0), r1 = texelFetch(uDyn, ivec2(1, slot * TRIS + tri), 0);
  vec3 cen = grid.xyz, A = cen + s0.xyz;
  vec3 P = corner == 0 ? s0.xyz : (corner == 1 ? s1.xyz : s2.xyz);
  // the light, as render.js ground() works it for a triangle: the star through sunSoft's feathered terminator, the starlight floor, the racers' lamps
  vec3 Lb = uG[SH_LB].xyz;
  float lam = dot(nn, Lb);
  float lit = 0.06 + lsSunSoft((lam * 1.2 - 0.09) / 1.05);
  float sunT = lit - 0.06;
  int nl = int(uG[SH_NL].x + 0.5);
  ${fx ? 'nl = 0;' : ''}
  for (int l = 0; l < MAXL; l++) {
    if (l >= nl) break;
    vec4 a = uG[SH_LAMPS + 2 * l], b = uG[SH_LAMPS + 2 * l + 1];
    vec3 v = A - a.xyz;
    float dl = length(v);
    if (dl > a.w || dl < 0.01) continue;
    float cone = lsCone(dot(v, b.xyz) / dl, 0.3125, 0.9375), face = clamp(-dot(v, nn) / dl + 0.3, 0.0, 1.0);
    lit += b.w * lsRange(dl, a.w, 0.3) * cone * face;
  }
  vec3 c = cc * lit;
  // the haze toward the star, over the distance (the air's, or a thin one's)
  float hz = 0.0;
  if (uG[SH_HZ].w > 0.5) {
    float dA = max(length(A), 1e-9), dist = dA / 1000.0;
    hz = pow(clamp(dist / (uG[SH_HZ].x * 1.2), 0.0, 1.0), 1.6) * uG[SH_HZ].y;
    float hk = 1.0 + FS_HAZE * uG[SH_HZ].z * fsFwd(FS_G, dot(A, Lb) / dA);
    c = mix(c, uG[SH_HZC].xyz * hk, hz);
  }
  vTint = c;
  // the water in the triangle (stage 3b): the corners' river and sea bits, the river's water color lit as the land is (the card's own look: gpu-coast.test.mjs)
  int wb = int(s2.w + 0.5);
  vW = vec2(float(((wb >> corner) & 1)), float(((wb >> (3 + corner)) & 1)));
  vec3 cw = vec3(60.0, 110.0, 150.0) * 0.95 * lit;
  if (uG[SH_HZ].w > 0.5 && !(((int(uG[SH_VIEW].w + 0.5) & 12) == 12) && uG[SH_AER0].x > 0.0)) cw = mix(cw, uG[SH_HZC].xyz * (1.0 + FS_HAZE * uG[SH_HZ].z * fsFwd(FS_G, dot(A, Lb) / max(length(A), 1e-9))), hz);
  vec3 upv = texelFetch(uStat, ivec3(4, tri, layer), 0).xyz;
  vWC = cw; vUp = upv;
  vec3 P2 = P;
  {
    vec4 t7 = texelFetch(uStat, ivec3(7, tri, layer), 0), t8 = texelFetch(uStat, ivec3(8, tri, layer), 0);
    float hc = corner == 0 ? t7.x : (corner == 1 ? t7.y : t7.z);
    vec3 nc = texelFetch(uStat, ivec3(9 + corner, tri, layer), 0).xyz;
    float rsv = corner == 0 ? t8.x : (corner == 1 ? t8.y : t8.z);
    // the seamless look: a vertex slides to the height and the normal its ring's coarser lattice has there as the ring gives way to the next (CDLOD's geomorph). The weight is by the vertex's cells
    // from the eye in the ring's own lattice (none within 4.5 cells, all by 7: a ring's rim is 7 cells from the eye at nearest, and the next ring out begins to morph at 4.5 of its own, twice as far);
    // for the finest ring it is also by height (its cells high: the ring is swapped for a coarser at 23.6 and brought back at 11.8, in step with the grids' own rule), so the swap shows nothing
    if ((int(uG[SH_VIEW].w + 0.5) & 16) != 0) {
      vec4 mo = uG[SH_MORPH + slot], t12 = texelFetch(uStat, ivec3(12, tri, layer), 0), tn = texelFetch(uStat, ivec3(13 + corner, tri, layer), 0);
      float vj = floor(tn.w / GN_F), vi = tn.w - vj * GN_F;
      float dC = max(abs(vi - HALF_F - mo.x), abs(vj - HALF_F - mo.y));
      float mw = smoothstep(4.5, 7.0, dC);
      if (mo.z >= 0.0) mw = max(mw, smoothstep(11.8, 23.6, mo.z));
      float hT = corner == 0 ? t12.x : (corner == 1 ? t12.y : t12.z);
      P2 = P + upv * ((hT - hc) * mw);
      hc = mix(hc, hT, mw);
      nc = normalize(mix(nc, tn.xyz, mw));
      vec4 t16 = texelFetch(uStat, ivec3(16, tri, layer), 0);
      rsv = mix(rsv, corner == 0 ? t16.x : (corner == 1 ? t16.y : t16.z), mw);
    }
    vNH = vec4(nc, hc);
    vLR = vec4(P, rsv);
    vSlot = float(slot);
  }
  vPW = cen + P2;
  ${fx ? 'vSunK = cc * sunT * (1.0 - hz); vLampK = cc * (1.0 - hz); vN = nn; vPos = cen + P2;' : ''}
  vMode = (hz < 0.6 && (wb & 1) == 0) ? 1.0 : 0.0;
  vBase = r0; vM = mm; vNeg = rec2.zw;
  vD = corner == 0 ? vec2(0.0) : (corner == 1 ? r1.xy : r1.zw);
  gl_Position = project(cen + P2);
}`;

/** The grain, a pixel at a time (fx: with the racers' lamps' pools worked per pixel, and the clouds' shadow on the star's light). */
export const groundFS = (fx) => `${HEAD}${CRISP_LIB}${WXG_DECL}${WXG_LIB}${HANDOFF_GLSL}
uniform highp sampler2D uBaseZ;
uniform highp usampler2D uGrain;
uniform highp usampler2D uBroad;
${'/*Z_GLSL*/'}
flat in vec3 vTint;
flat in vec4 vBase;
flat in vec4 vM;
flat in float vMode;
flat in vec2 vNeg;
in vec2 vD;
in vec2 vW;
flat in vec3 vWC;
flat in vec3 vUp;
in vec3 vPW;
${fx ? 'flat in vec3 vSunK;\nflat in vec3 vLampK;\nflat in vec3 vN;\nin vec3 vPos;\nuniform highp sampler2D uCloud;' : ''}
${crispFn(fx)}
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
in float vClipD;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  if (vClipD < 0.0) discard; // (under the water, in the water's reflected view: clip-plane.js)
  if (hoBall(P)) discard; // (the handoff's band: this pixel is the ball's, as it is for the sea and the sheet: handoff-fade.js)
  float iz = gl_FragCoord.w;
  // (the depth of the surface the corners' heights make, not of the flat triangle between them: a ring's triangle is a chord, under the sphere by its sagitta, up to tens of meters on the outer
  // rings' cells, so low ground a few meters over the sea's level lay under the sea's own sphere and the far sea was drawn over it (pale lobes that came and went as the rings refined): the point is
  // lifted along the world's up to the radius its interpolated height gives, from small numbers only (the ring's middle, its height, the point from it), and the ray's depth taken there)
  {
    int sl = int(vSlot + 0.5);
    vec4 rgD = uG[SH_RING + sl];
    vec3 yD = vPW - uG[SH_GRIDS + sl].xyz;
    float RrD = 1.0 / rgD.w, dyD = dot(rgD.xyz, yD), nuD = 2.0 * RrD * dyD + dot(yD, yD), drD = nuD / (sqrt(max(RrD * RrD + nuD, 0.0)) + RrD); // (|middle + y| - |middle|, in a form float32 keeps on the outer rings' hundreds of km)
    float sag = (vNH.w - uG[SH_RING + 2 * MAXG + sl].w) - drD;
    if (sag > 0.0) {
      float tD = length(vPW);
      float cD = max(0.06, -dot(vPW / tD, normalize(rgD.xyz + yD * rgD.w)));
      iz *= tD / max(tD - sag / cD, 0.5 * tD); // (iz is 1 / the view's depth: the ray's length scales it)
    }
  }
  if (iz <= zDecode(texelFetch(uBaseZ, P, 0))) discard;
  int fl = int(uG[SH_VIEW].w + 0.5);
  vec3 tint = vTint;
  vec2 wv = vW;
  float mode = vMode;
  float gk = -1.0;
  vec4 aer = vec4(0.0), vl = vec4(0.0);
  if ((fl & 4) != 0) { tint = crispTint(fl, wv, gk, aer, vl); mode = 0.0; if (gWxSnow > 0.0 && gk >= 0.0) gk = mix(gk, 128.0 + (gk - 128.0) * 0.3, gWxSnow); } // (fresh snow hides the ground's grain)
  ${fx ? 'else {' + FX_PIXEL + '\n  }' : ''}
  vec3 c;
  if (gk >= 0.0) c = min(vec3(255.0), floor(tint / 128.0 * gk));
  else if (mode > 0.5) {
    // the first grain by the triangle's own meters, the second over it at its own scale and turn: Raster.tri's texel and its (a * b) >> 7
    float tu = vBase.x + vD.x, tv = vBase.y + vD.y;
    int ix = int(vNeg.x > 0.5 ? ceil(tu) : floor(tu)) & 63, iy = int(vNeg.y > 0.5 ? ceil(tv) : floor(tv)) & 63;
    int dd = int(texelFetch(uGrain, ivec2(ix, iy), 0).r);
    float su = vBase.z + vM.x * vD.x + vM.y * vD.y, sv = vBase.w + vM.z * vD.x + vM.w * vD.y;
    int cx = int(floor(su)) & 63, cy = int(floor(sv)) & 63;
    dd = (dd * int(texelFetch(uBroad, ivec2(cx, cy), 0).r)) >> 7;
    c = min(vec3(255.0), floor(tint / 128.0 * float(dd)));
  } else c = floor(clamp(tint, 0.0, 255.0));
  ${WATER_LOOK}
  if (aer.w > 0.0 || vl.x > 0.0 || vl.y > 0.0) {
    c = mix(c, aer.xyz, aer.w);
    c += (uG[SH_AER2].xyz - c) * vl.x;
    c += (uG[SH_AER3].xyz - c) * vl.y;
    c = floor(clamp(c, 0.0, 255.0));
  }
  oColor = vec4(c / 255.0, 1.0);
  oDepth = zEncode(iz);
  gl_FragDepth = iz / (1.0 + iz);
}`;
export const GROUND_VS = groundVS(false), GROUND_FS = groundFS(false);

/** The rocks: an instance each, its facets from the shape table. */
export const ROCK_VS = `${HEAD}${PROJECT}${INSTANCE_SHADOW}
uniform highp sampler2D uShapes;   // RGBA32F: a row a shape (corners, tints, header)
uniform highp sampler2D uRocks;    // RGBA32F: INST_TEXELS wide, a row an instance
flat out vec3 vTint;
flat out float vMode;
out vec2 vUV;
vec3 corner3(int row, int k) { return texelFetch(uShapes, ivec2(k, row), 0).xyz; }
void main() {
  int vid = gl_VertexID, f = vid / 3, corner = vid - f * 3, inst = gl_InstanceID;
  vec4 i0 = texelFetch(uRocks, ivec2(0, inst), 0), i1 = texelFetch(uRocks, ivec2(1, inst), 0), i2 = texelFetch(uRocks, ivec2(2, inst), 0), i3 = texelFetch(uRocks, ivec2(3, inst), 0), i4 = texelFetch(uRocks, ivec2(4, inst), 0);
  int row = int(i0.w + 0.5);
  vec4 head = texelFetch(uShapes, ivec2(SHAPE_HEAD, row), 0);
  int N = int(head.x + 0.5);
  // (i1.w: 0 or 1 the far or the near shape; or, from the seamless look, the growth 255ths times 256 plus the near shape's weight 255ths: a rock grows out of the ground at the end of its reach,
  // and the near shape's shoulders slide onto the far shape's edges as the eye leaves its near range, so the shape changes without a pop)
  float sk = 1.0, wk = i1.w > 0.5 ? 1.0 : 0.0;
  if (i1.w >= 2.0) { float sI = floor(i1.w / 256.0); sk = sI / 255.0; wk = (i1.w - sI * 256.0) / 255.0; }
  bool near = wk > 0.0;
  int nf = near ? 3 * N : N;
  if (f >= nf) { gl_Position = GONE; vTint = vec3(0.0); vMode = 0.0; vUV = vec2(0.0); return; }
  int ia, ib, ic, top = 2 * N;
  if (near) {
    int k = f / 3, t = f - k * 3, k1 = (k + 1) % N;
    if (t == 0) { ia = k; ib = k1; ic = N + k1; } else if (t == 1) { ia = k; ib = N + k1; ic = N + k; } else { ia = N + k; ib = N + k1; ic = top; }
  } else { ia = f; ib = (f + 1) % N; ic = top; }
  vec3 La = corner3(row, ia), Lb = corner3(row, ib), Lc = corner3(row, ic), Lt = corner3(row, top);
  vec3 east = i1.xyz, north = i2.xyz, up = i3.xyz, rel = i0.xyz;
  if (near && wk < 1.0) {
    // a shoulder (corner N..2N-1) slides to the nearest point on the edge from its foot to the crown, the far shape's: the foot is the corner N below it
    if (ia >= N && ia < top) { vec3 Fa = corner3(row, ia - N), d = Lt - Fa; La = mix(Fa + d * clamp(dot(La - Fa, d) / dot(d, d), 0.0, 1.0), La, wk); }
    if (ib >= N && ib < top) { vec3 Fb = corner3(row, ib - N), d = Lt - Fb; Lb = mix(Fb + d * clamp(dot(Lb - Fb, d) / dot(d, d), 0.0, 1.0), Lb, wk); }
    if (ic >= N && ic < top) { vec3 Fc = corner3(row, ic - N), d = Lt - Fc; Lc = mix(Fc + d * clamp(dot(Lc - Fc, d) / dot(d, d), 0.0, 1.0), Lc, wk); }
  }
  La *= sk; Lb *= sk; Lc *= sk; Lt *= sk;
  vec3 A = rel + east * La.x + north * La.y + up * La.z, B = rel + east * Lb.x + north * Lb.y + up * Lb.z, C = rel + east * Lc.x + north * Lc.y + up * Lc.z;
  vec3 n = cross(B - A, C - A);
  n *= 1.0 / max(length(n), 1e-12);
  vec3 mid = rel + up * (head.y * 0.3);
  if (dot(n, (A + B + C) / 3.0 - mid) < 0.0) n = -n;
  if (dot(n, A) > 0.0) { gl_Position = GONE; vTint = vec3(0.0); vMode = 0.0; vUV = vec2(0.0); return; }
  vec3 tn = texelFetch(uShapes, ivec2(SHAPE_TINT + (near ? f : 3 * N + f), row), 0).xyz;
  if (near && wk < 1.0) tn = mix(texelFetch(uShapes, ivec2(SHAPE_TINT + 3 * N + f / 3, row), 0).xyz, tn, wk);
  float lam = dot(n, uG[SH_LB].xyz), upk = dot(n, up);
  vec3 cf = mix(i4.xyz * tn, uG[SH_LAND].xyz, clamp(upk - 0.35, 0.0, 1.0) * 0.35);
  vTint = cf * (0.18 + 0.95 * lsSunSoft((lam * 1.2 - 0.09) / 1.05) + 0.1 * clamp(upk, 0.0, 1.0));
  if (uShK.x > 0.5) { float lost = 1.0 - instanceSun(rel); vTint -= cf * lost * (0.8 * lsSunSoft((lam * 1.2 - 0.09) / 1.05) + 0.18 * (1.0 - uShK.y)); }
  vMode = near ? wk : 0.0;
  // the facet's own grain: laid by the two axes its plane lies nearest, a tile to the rock's size
  float lx = dot(n, east), ly = dot(n, north), ax = abs(lx), ay = abs(ly), az = abs(upk);
  int d = ax > ay ? (ax > az ? 0 : 2) : (ay > az ? 1 : 2);
  int pa = d == 0 ? 1 : 0, pb = d == 2 ? 1 : 2;
  vec3 Lk = corner == 0 ? La : (corner == 1 ? Lb : Lc);
  float S = GRAIN / i2.w;
  vUV = vec2(Lk[pa] / max(sk, 0.004) * S + i3.w, Lk[pb] / max(sk, 0.004) * S + i4.w);
  gl_Position = project(corner == 0 ? A : (corner == 1 ? B : C));
}`;

export const ROCK_FS = `${HEAD}
uniform highp sampler2D uBaseZ;
uniform highp usampler2D uRockGrain;
${'/*Z_GLSL*/'}
flat in vec3 vTint;
flat in float vMode;
in vec2 vUV;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
in float vClipD;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  if (vClipD < 0.0) discard; // (under the water, in the water's reflected view: clip-plane.js)
  float iz = gl_FragCoord.w;
  if (iz <= zDecode(texelFetch(uBaseZ, P, 0))) discard;
  vec3 c;
  if (vMode > 0.0) {
    // (the processor's texel: the whole part toward zero, wrapped; the grain comes in with the near shape, from the seamless look's morph)
    int ix = int(vUV.x) & 63, iy = int(vUV.y) & 63;
    float dd = float(texelFetch(uRockGrain, ivec2(ix, iy), 0).r);
    if (vMode < 1.0) dd = mix(128.0, dd, vMode);
    c = min(vec3(255.0), floor(vTint / 128.0 * dd));
  } else c = floor(clamp(vTint, 0.0, 255.0));
  oColor = vec4(c / 255.0, 1.0);
  oDepth = zEncode(iz);
  gl_FragDepth = iz / (1.0 + iz);
}`;

/** The plants: two crossed blades and, on the tall ones, a three-sided crown. */
export const PLANT_VS = `${HEAD}${PROJECT}${INSTANCE_SHADOW}
uniform highp sampler2D uPlants;
flat out vec3 vTint;
flat out float vMode;
out vec2 vUV;
void main() {
  int vid = gl_VertexID, f = vid / 3, corner = vid - f * 3, inst = gl_InstanceID;
  vec4 i0 = texelFetch(uPlants, ivec2(0, inst), 0), i1 = texelFetch(uPlants, ivec2(1, inst), 0), i2 = texelFetch(uPlants, ivec2(2, inst), 0), i3 = texelFetch(uPlants, ivec2(3, inst), 0), i4 = texelFetch(uPlants, ivec2(4, inst), 0);
  bool tree = i1.w > 0.5;
  if (f >= 2 && !tree) { gl_Position = GONE; vTint = vec3(0.0); vMode = 0.0; vUV = vec2(0.0); return; }
  float s0 = i0.w, a = i2.w;
  vec3 east = i1.xyz, north = i2.xyz, up = i3.xyz;
  vec3 q[3];
  float k = 1.0;
  if (f < 2) {
    float b = a + (f == 1 ? 1.5707963267948966 : 0.0), cb = cos(b) * s0 * 0.4, sb = sin(b) * s0 * 0.4;
    q[0] = vec3(cb, sb, 0.0); q[1] = vec3(-cb, -sb, 0.0); q[2] = vec3(0.0, 0.0, s0);
  } else {
    float b = float(f - 2) * 2.0943951023931953;
    q[0] = vec3(0.0, 0.0, s0 * 1.3); q[1] = vec3(cos(b) * s0 * 0.5, sin(b) * s0 * 0.5, s0 * 0.75); q[2] = vec3(cos(b + 2.1) * s0 * 0.5, sin(b + 2.1) * s0 * 0.5, s0 * 0.75);
    k = 0.8;
  }
  vec3 A = i0.xyz + east * q[0].x + north * q[0].y + up * q[0].z, B = i0.xyz + east * q[1].x + north * q[1].y + up * q[1].z, C = i0.xyz + east * q[2].x + north * q[2].y + up * q[2].z;
  vec3 n = normalize(cross(B - A, C - A));
  float lam = abs(dot(n, uG[SH_LB].xyz));
  vTint = i4.xyz * k * (0.12 + 0.95 * lam);
  if (uShK.x > 0.5) { float lost = 1.0 - instanceSun(i0.xyz); vTint -= i4.xyz * k * lost * (0.8 * lam + 0.12 * (1.0 - uShK.y)); }
  vMode = 0.0; vUV = vec2(0.0);
  gl_Position = project(corner == 0 ? A : (corner == 1 ? B : C));
}`;

export const FLAT_FS = `${HEAD}
uniform highp sampler2D uBaseZ;
${'/*Z_GLSL*/'}
flat in vec3 vTint;
flat in float vMode;
in vec2 vUV;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
in float vClipD;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  if (vClipD < 0.0) discard; // (under the water, in the water's reflected view: clip-plane.js)
  float iz = gl_FragCoord.w;
  if (iz <= zDecode(texelFetch(uBaseZ, P, 0))) discard;
  oColor = vec4(floor(clamp(vTint, 0.0, 255.0)) / 255.0, 1.0);
  oDepth = zEncode(iz);
  gl_FragDepth = iz / (1.0 + iz);
}`;
