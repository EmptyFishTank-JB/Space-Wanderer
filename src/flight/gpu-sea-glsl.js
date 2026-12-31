// The near sea on the graphics card (GLSL ES 3.00, WebGL2): sea-draw.js SeaPass's water as a mesh drawn into the one GPU frame (gpu-sea.js says what and why). Programs:
//   SEA_VS + SEA_FS_MESH   the water near the eye: a clipmap of rings (one lattice, indexed), the waves of the swell's trains and the wind's grids, the wind's sway moving the vertices sideways
//                          evaluated in the vertex shader at the vertex's cell, the pixel shaded in the fragment shader from the same waves at the pixel's own size
//   TRI_VS + SEA_FS_FAR    the sea past the mesh, one full-screen triangle: the mean sea's sphere found for each pixel, shaded as the ball from orbit is (the far ocean's shader)
//   TRI_VS + SEA_FS_NODES  the slow terms, at a grid of nodes every four cells of the 320 x 180 picture (sea-draw.js fromNodes): two small float textures the pixels blend between
// Every wave and every light function is the processor's, in the same steps; the shared library is gpu-ocean-glsl.js's (the clouds, the water's color, seaLight's pieces, the haze),
// every constant made from the numbers the processor reads. Depth is the raster's own (1/z in meters, the same encoding every pass of the frame writes: frame.js).
import { OCEAN_LIB } from './gpu-ocean-glsl.js';
import { HANDOFF_GLSL } from './handoff-fade.js';
import { CLOUD3D_LIB } from './gpu-cloud3d-lib-glsl.js';
import { SEA_LAMP } from './lighting.js';
import { BLACKWATER } from './coast.js';
import { SH, AN, AN_STRIDE, SEA_VEC4, SFLAG, GRID, NODES, MAX_TRAINS, MAX_ANCHORS } from './gpu-sea.js';
import { FAR_M, STORM_SHAPE } from './sea-draw.js';
import { STORM_LOOK } from './gpu-storm.js';
import { NEAR } from '../walk/raster.js';
import { SHORE_BLEND_M, WHITECAP_U } from './sea.js';
import { SHORE } from './shore.js';
import { TEX_W, TEX_H } from '../render/celestial.js';
import { SEA_LOOK } from './sea-look.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
/** The depth (m) below which the water's color is deep water's alone (blue 0.03 a meter, a path of two to three depths: nothing of a floor shows from 100 m): the shelf's pixels are worked out above it, not blended from the nodes. */
export const SHELF_M = 100;
const DEFS = [
  ...Object.entries(SH).filter(([k]) => k !== 'N').map(([k, v]) => `#define SH_${k} ${v}`),
  ...Object.entries(AN).map(([k, v]) => `#define AN_${k} ${v}`), `#define ANS ${AN_STRIDE}`, `#define MAXA ${MAX_ANCHORS}`,
  `#define SEA_N ${SEA_VEC4}`, `#define MAXTR ${MAX_TRAINS}`,
  ...Object.entries(SFLAG).map(([k, v]) => `#define SF_${k} ${v}`),
  `#define S_FAR_M ${f(FAR_M)}`, `#define S_REACH ${f(SHORE.reach)}`, `#define S_BLEND ${f(SHORE_BLEND_M)}`, `#define SHELF_M ${f(SHELF_M)}`, `#define S_FOOT_NEAR ${f(GRID.footNear)}`, `#define S_FOOT_FAR ${f(GRID.footFar)}`, `#define S_NEAR ${f(NEAR)}`,
  `#define NG_W ${NODES.w}`, `#define NG_H ${NODES.h}`, `#define MAXLAMP ${SEA_LAMP.max}`,
  `#define S_TEXW ${f(TEX_W)}`, `#define S_TEXH ${f(TEX_H)}`, `#define S_WHITECAP_U ${f(WHITECAP_U)}`,
  `const vec3 S_LAMP_TINT = vec3(${SEA_LAMP.tint.map(f).join(', ')});`, `#define S_LAMP_K ${f(SEA_LAMP.k)}`, `#define S_LAMP_FACE ${f(SEA_LAMP.face)}`,
  `#define S_CONE_O ${f(SEA_LAMP.cone[0])}`, `#define S_CONE_I ${f(SEA_LAMP.cone[1])}`,
].join('\n');

/** The waves, shared by the vertex and the fragment shaders: the block, the wind's grids (one layer a patch's grid), the swell's trains, the fade the processor's grids give them. */
const WAVES = `
${DEFS}
const float S_TAU = 6.283185307179586;
const float STORM_U = ${f(BLACKWATER.U)};
const vec2 STORM_DIR = vec2(${f(Math.cos(BLACKWATER.dir))}, ${f(Math.sin(BLACKWATER.dir))});
const vec3 FLASH_C = vec3(0.80, 0.90, 1.0);
float gStorm = 0.0;   // Blackwater's reach at the pixel being shaded (0 elsewhere)
vec2 gWindShift = vec2(0.0);   // from the pixel's point back to the lattice point the wind sea's sway moved there (the mesh's pixels: vU)
const float STORM_X = ${f(BLACKWATER.x)}, STORM_Y = ${f(BLACKWATER.y)}, STORM_RX = ${f(BLACKWATER.ax)}, STORM_RY = ${f(BLACKWATER.ay)};
layout(std140) uniform Sea { vec4 uS[SEA_N]; };
uniform highp sampler2DArray uWA;   // the wind grids' mips, layer 2 k + c (the card's own FFT: gpu-sea-fft-glsl.js): h, the slopes where the sway moves the point, foam
uniform highp sampler2DArray uWV;   // the same layers: the slopes' second moment (its spread over the slopes' own square is what a mip can't show), the sway (m, east and north on the patch's plane), its Jacobian
float smv(float t) { t = clamp(t, 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
// sea.js trainFade: none under four texels a wave, all of it from eight
float trainFadeG(float r) { return r <= 4.0 ? 0.0 : r >= 8.0 ? 1.0 : ((r - 4.0) / 4.0) * ((r - 4.0) / 4.0) * (3.0 - (2.0 * (r - 4.0)) / 4.0); }
uniform highp sampler2DArray uCoast;   // RGBA32F, the coast's grid: layer 0 floor (m, up) and surf (0..1), layer 1+ a turned train's C, S, K (gpu-sea-draw.js)
uniform highp sampler2D uShore;        // R8: the map's sea mask (a byte 1 where open water: read as 1 / 255), for a shore's beach profile
// openFactor's cut by depth (the table's linear blend)
float koOf(float dep) {
  if (dep >= 15.0) return 1.0;
  float t = max(dep, 0.0) * (63.0 / 15.0);
  int i = int(t);
  float a = t - float(i);
  int j = min(i + 1, 63);
  return uS[SH_KO + (i >> 2)][i & 3] * (1.0 - a) + uS[SH_KO + (j >> 2)][j & 3] * a;
}
// the coast's grid at a plane point xy (its anchor's plane): the grid's texel place g, and whether it is on the grid
bool coastAt(vec2 xy, out vec2 g) {
  vec4 c = uS[SH_COAST];
  g = (xy - vec2(c.y)) / c.z;
  return c.w > 1.0 && g.x >= 0.0 && g.y >= 0.0 && g.x < c.w - 1.0 && g.y < c.w - 1.0;
}
vec4 coastTex(int layer, vec2 g) {
  ivec2 i0 = ivec2(floor(g));
  vec2 f = g - vec2(i0);
  return mix(mix(texelFetch(uCoast, ivec3(i0, layer), 0), texelFetch(uCoast, ivec3(i0 + ivec2(1, 0), layer), 0), f.x), mix(texelFetch(uCoast, ivec3(i0 + ivec2(0, 1), layer), 0), texelFetch(uCoast, ivec3(i0 + ivec2(1, 1), layer), 0), f.x), f.y);
}
// the map's texels at a plane point d (meters from the plane's origin, the point under the eye)
vec2 sFuv(vec2 d) {
  vec4 inv = uS[SH_INV];
  vec2 q = vec2(inv.x * d.x + inv.y * d.y, inv.z * d.x + inv.w * d.y);
  return vec2(uS[SH_PL1].z + uS[SH_DF].x * q.x + uS[SH_DF].y * q.y, uS[SH_PL1].w + uS[SH_DF].z * q.x + uS[SH_DF].w * q.y);
}
// the depth map's value at texels (fu, fv), bilinear, wrapping east and west (sea-draw.js depthAt)
float sDepthMap(vec2 f) {
  float fu = f.x - S_TEXW * floor(f.x / S_TEXW), fv = clamp(f.y, 0.0, S_TEXH - 1.001);
  int i0 = int(fu), j0 = int(fv), i1 = i0 + 1 < int(S_TEXW) ? i0 + 1 : 0;
  float a = fu - float(i0), b = fv - float(j0);
  return (texelFetch(uDepth, ivec2(i0, j0), 0).r * (1.0 - a) + texelFetch(uDepth, ivec2(i1, j0), 0).r * a) * (1.0 - b) + (texelFetch(uDepth, ivec2(i0, j0 + 1), 0).r * (1.0 - a) + texelFetch(uDepth, ivec2(i1, j0 + 1), 0).r * a) * b;
}
// sea.js shoreDistM: how far (m) a point is from the nearest dry texel of the map, looking a few texels round
float sShoreDist(vec2 f) {
  int i0 = int(f.x), j0 = int(f.y);
  float lat = (f.y / (S_TEXH - 1.0) - 0.5) * 3.141592653589793, Rm = uS[SH_EYE].y;
  float du = (S_TAU * Rm * max(0.05, cos(lat))) / S_TEXW, dv = (3.141592653589793 * Rm) / (S_TEXH - 1.0), best = 4e5;
  for (int n = 0; n < 49; n++) { // (the 7 x 7 texels in one flat loop, di fastest: Direct3D's compiler builds nested loops many times slower; the nearest is the nearest in any order)
    int dj = n / 7 - 3, di = n - 7 * (n / 7) - 3, j = j0 + dj;
    if (j < 0 || j >= int(S_TEXH)) continue;
    int i = ((i0 + di) % int(S_TEXW) + int(S_TEXW)) % int(S_TEXW);
    if (texelFetch(uShore, ivec2(i, j), 0).r > 0.002) continue;
    float cx = float(i0 + di), ex = max(max(cx - f.x, 0.0), f.x - (cx + 1.0)) * du, ey = max(max(float(j) - f.y, 0.0), f.y - (float(j) + 1.0)) * dv;
    best = min(best, sqrt(ex * ex + ey * ey));
  }
  return best;
}
// the drawn and felt coast's distance (m) at a plane point, from its square round the eye (shore.js: in the coast texture's first layer): -1 off the square or with none
float sShoreFine(vec2 d) {
  vec4 a = uS[SH_SHORE], b = uS[SH_SHORE2];
  if (a.w < 0.5) return -1.0;
  vec2 g = a.xy + vec2(b.x * d.x + b.y * d.y, b.z * d.x + b.w * d.y);
  if (g.x < 0.0 || g.y < 0.0 || g.x >= a.z - 1.0 || g.y >= a.z - 1.0) return -1.0;
  return coastTex(0, g).r;
}
// the floor's depth (m, down from the mean sea; negative where an islet stands out of it) at a plane point d: the coast's surveyed bed on its grid, else the map's
float sBedAt(vec2 d) {
  int mode = int(uS[SH_COAST].x + 0.5);
  if (mode == 0) return 1e4;
  vec2 g;
  if (coastAt(vec2(uS[SH_PL0].x, uS[SH_PL0].y) + d, g)) return -coastTex(0, g).r;
  if (mode == 3) return 4000.0;
  vec2 fuv = sFuv(d);
  float dm = sDepthMap(fuv);
  if (mode == 2) {
    float f = sShoreFine(d);
    if (f < S_REACH || dm < 300.0) {
      // (sea.js blendShore: the drawn and felt coast's distance near the shore, the map's own past it; its loop only where it counts)
      // (the map's distance asked for once, where it is used: Direct3D's compiler puts a copy of the 7 x 7 search in at every call it sees: docs/engine/d3d-shaders.md)
      bool fine = f >= 0.0 && f < S_BLEND;
      float sd = fine ? 0.0 : sShoreDist(fuv);
      float s = fine ? f : f >= 0.0 ? (f >= S_REACH ? max(sd, S_REACH) : mix(f, max(sd, f), smv((f - S_BLEND) / (S_REACH - S_BLEND)))) : sd;
      return min(uS[SH_LIQ].x, 0.1 * pow(s * s, 1.0 / 3.0) + max(0.0, s - 1e5) * 0.03);
    }
  }
  return dm;
}
vec4 anA(int k, int j) { return uS[SH_AN + k * ANS + j]; }
// a patch's weight at a plane point d (m from the plane's origin): the corner weights' bilinear over the coarsest grid's span, held at its edge (sea-field.js windAt)
// Blackwater's reach at a point of the coast's plane (coast.js stormWeight): 1 in its middle, a smoothstep to nothing at its ellipse
float stormWG(vec2 xy) {
  float u = (xy.x - STORM_X) / STORM_RX, v = (xy.y - STORM_Y) / STORM_RY, r2 = u * u + v * v;
  if (r2 >= 1.0) return 0.0;
  float k = 1.0 - sqrt(r2);
  return k * k * (3.0 - 2.0 * k);
}
// the storm's reach at plane point d (m from the eye's plane's origin) on patch k's own plane
float anStorm(int k, vec2 d) {
  vec4 S = anA(k, AN_S), M = anA(k, AN_M);
  return stormWG(vec2(S.x + M.x * d.x + M.z * d.y, S.y + M.y * d.x + M.w * d.y));
}
float anW(int k, vec2 d) {
  vec4 w = anA(k, AN_W), p = anA(k, AN_P);
  float u = clamp((d.x + p.x) * p.z, 0.0, 1.0), v = clamp((d.y + p.y) * p.z, 0.0, 1.0);
  float r = (w.x * (1.0 - u) + w.y * u) * (1.0 - v) + (w.z * (1.0 - u) + w.w * u) * v;
  return anA(k, AN_S).z > 0.5 ? r * anStorm(k, d) : r;
}
// one patch's trains, moved onto the eye's plane, at a plane point d, read at a texel s: [h, slope east, slope north], unweighted. ko: the depth's cut (openFactor's) on every train the reef does not turn;
// coast (the eye's own patch on a surveyed coast, d on its grid at g): the long trains as the reef has made them (coastWavesOf: the height by C and S, the wave number by K), uncut
// one train i of patch k at d (sTrainsK's turn: sSwellAtD walks every term's trains in one flat loop, no loop in here)
vec3 sTrainStep(int k, int i, vec2 d, float s, float ko, bool coast, vec2 g) {
  vec4 A = anA(k, AN_TR + 2 * i), B = anA(k, AN_TR + 2 * i + 1);
  float w = trainFadeG(B.y / s);
  if (w <= 0.0) return vec3(0.0);
  float p = A.x * d.x + A.y * d.y + A.w, a = A.z * w, sn = sin(p), c = cos(p);
  int li = coast ? int(uS[SH_CI + (i >> 2)][i & 3] + 0.5) : 0;
  if (li > 0) {
    vec4 t = coastTex(li, g);
    return vec3(a * (sn * t.x + c * t.y), a * A.x * t.z * (c * t.x - sn * t.y), a * A.y * t.z * (c * t.x - sn * t.y));
  }
  return vec3(a * sn, a * A.x * c, a * A.y * c) * ko;
}
// the swell at a plane point: the patches' trains weighted where the processor has grids (2 m texels to 96 m, 8 m to 480 m: eased where they step), the eye's own patch's alone, unweighted, past them
// at the pixel's half; cellFloor: the vertex's cell, under which no wave is held; dep: the floor's depth there (sBedAt), which cuts the near grids' waves (the shallows) and turns the coast's
vec3 sSwellAtD(vec2 d, float foot, float cellFloor, float dep) {
  float dist = max(abs(d.x), abs(d.y)), a = smv((dist - 96.0) / 32.0), b = smv((dist - 480.0) / 32.0);
  float sN = max(2.0 + 6.0 * a, cellFloor), sF = max(max(foot * 0.5, 0.01), cellFloor);
  int K = int(uS[SH_GRID2].z + 0.5), a0 = int(uS[SH_GRID2].w + 0.5);
  float ko = dep >= 15.0 ? 1.0 : koOf(dep);
  vec2 g;
  bool onCoast = coastAt(vec2(uS[SH_PL0].x, uS[SH_PL0].y) + d, g);
  vec3 r = vec3(0.0);
  // (the three kinds of term in the order they were summed: the near grids' patches k (while b < 1), the eye's own patch a0 past them (b > 0), then Blackwater's trains past the grids (b > 0);
  // every term's trains in one flat loop with one call of sTrainStep (Direct3D's compiler builds a copy at every call, and nested loops many times slower: docs/engine/d3d-shaders.md).
  // A term's numbers are set at its first train; its trains summed from zero in order, the sum put in times its weight after its last, as the old call returned it; the counter jumps past a
  // term that is not wanted, and past the trains a patch does not have)
  vec3 rt = vec3(0.0);
  int k = 0, ntr = 0;
  float s = 1.0, kk = 1.0, wt = 0.0;
  bool co = false;
  for (int n = 0; n < (2 * MAXA + 1) * MAXTR; n++) {
    int t = n / MAXTR, i = n - t * MAXTR;
    if (i == 0) {
      bool on = true;
      co = false;
      if (t < MAXA) {
        k = t;
        float wk = 0.0;
        if (!(b < 1.0) || k >= K) on = false; else wk = anW(k, d);
        if (on && wk <= 0.0) on = false;
        if (on) { bool st = anA(k, AN_S).z > 0.5; s = sN; kk = st ? 1.0 : ko; co = onCoast && k == a0 && !st; wt = wk * (1.0 - b); }
      } else if (t == MAXA) {
        // (the eye's own patch, unweighted, past the grids)
        k = a0;
        if (!(b > 0.0)) on = false; else { s = sF; kk = 1.0; wt = b; }
      } else {
        // (Blackwater's trains past the grids, by the storm's reach alone: sea-draw.js farWaves)
        k = t - MAXA - 1;
        float sw = 0.0;
        if (!(b > 0.0) || k >= K || !(anA(k, AN_S).w > 0.5)) on = false; else sw = anStorm(k, d);
        if (on && !(sw > 0.0)) on = false;
        if (on) { s = sF; kk = 1.0; wt = sw * b; }
      }
      if (!on) { n = t * MAXTR + MAXTR - 1; continue; }
      ntr = int(anA(k, AN_P).w + 0.5); rt = vec3(0.0);
    }
    if (i < ntr) rt += sTrainStep(k, i, d, s, kk, co, g);
    if (i + 1 >= ntr) { r += rt * wt; n = t * MAXTR + MAXTR - 1; }
  }
  return r;
}
vec3 sSwellAt(vec2 d, float foot, float cellFloor) { return sSwellAtD(d, foot, cellFloor, sBedAt(d)); }
// one patch's wind grid (cascade ci) at a plane point d: the processor's windAt for one grid: its mips blended as the pixel's foot says, adding h, the slopes, the hidden variance, the foam and the sway
// (one mip level q of one of a patch's two grids, of the two levels blended: sWindAll walks the four in one flat loop, ci then q, as the old two calls and their loop had them)
void sWindStep(int k, int ci, int q, vec2 d, float foot, inout float h, inout float sx, inout float sy, inout float vv, inout float fo, inout vec2 sw) {
  vec4 a = anA(k, ci == 0 ? AN_C0 : AN_C1), b = anA(k, ci == 0 ? AN_C0B : AN_C1B), M = anA(k, AN_M);
  float texel = a.w;
  vec2 c = vec2(a.x + M.x * d.x + M.z * d.y, a.y + M.y * d.x + M.w * d.y);
  int layer = k * 2 + ci, nm = int(b.y + 0.5) - 1, N0 = int(b.x + 0.5);
  float lod = foot > texel ? log2(foot / texel) : 0.0;
  if (lod >= float(nm - 1)) {
    // (the whole grid under the pixel: none of its slopes can be shown, all are roughness)
    if (q == 0) { vec4 T = texelFetch(uWA, ivec3(0, 0, layer), nm), U = texelFetch(uWV, ivec3(0, 0, layer), nm); vv += U.x; fo += T.w; }
    return;
  }
  int m0 = int(lod);
  float fr = lod - float(m0);
  {
    float wq = q == 1 ? fr : 1.0 - fr;
    if (wq < 0.004) return;
    int mi = min(m0 + q, nm);
    int n = N0 >> mi;
    float mtexel = texel * float(1 << mi), off = 0.5 - 0.5 / float(1 << mi);
    float fx = c.x / mtexel - off, fy = c.y / mtexel - off;
    float flx = floor(fx), fly = floor(fy);
    int ix = int(flx), iy = int(fly), msk = n - 1;
    float u = fx - flx, v = fy - fly;
    int c0 = ix & msk, c1 = (ix + 1) & msk, r0 = iy & msk, r1 = (iy + 1) & msk;
    float w00 = (1.0 - u) * (1.0 - v) * wq, w10 = u * (1.0 - v) * wq, w01 = (1.0 - u) * v * wq, w11 = u * v * wq;
    vec4 s00 = texelFetch(uWA, ivec3(c0, r0, layer), mi), s10 = texelFetch(uWA, ivec3(c1, r0, layer), mi), s01 = texelFetch(uWA, ivec3(c0, r1, layer), mi), s11 = texelFetch(uWA, ivec3(c1, r1, layer), mi);
    vec4 s = s00 * w00 + s10 * w10 + s01 * w01 + s11 * w11;
    h += s.x; sx += s.y; sy += s.z; fo += s.w;
    vec4 t00 = texelFetch(uWV, ivec3(c0, r0, layer), mi), t10 = texelFetch(uWV, ivec3(c1, r0, layer), mi), t01 = texelFetch(uWV, ivec3(c0, r1, layer), mi), t11 = texelFetch(uWV, ivec3(c1, r1, layer), mi);
    vec4 t = t00 * w00 + t10 * w10 + t01 * w01 + t11 * w11;
    sw += t.yz;
    vv += max(0.0, t00.x - dot(s00.yz, s00.yz)) * w00 + max(0.0, t10.x - dot(s10.yz, s10.yz)) * w10 + max(0.0, t01.x - dot(s01.yz, s01.yz)) * w01 + max(0.0, t11.x - dot(s11.yz, s11.yz)) * w11;
  }
}
// the wind's sea at a plane point: every patch's two grids, weighted (windAt): h, the slopes on the eye's plane, the variance the pixel can't show, the foam, the weights' sum, and the sway on the eye's plane
void sWindAll(vec2 d, float foot, float ko, out float h, out float sx, out float sy, out float vv, out float fo, out float wsum, out vec2 sway) {
  h = 0.0; sx = 0.0; sy = 0.0; vv = 0.0; fo = 0.0; wsum = 0.0; sway = vec2(0.0);
  int K = int(uS[SH_GRID2].z + 0.5);
  // (every patch's four steps in one flat loop: a patch's weight and sums set at its first step, put in at its last, in the old order)
  float w = 0.0, ah = 0.0, asx = 0.0, asy = 0.0, avv = 0.0, afo = 0.0;
  vec2 asw = vec2(0.0);
  bool skip = true;
  for (int n = 0; n < MAXA * 4; n++) {
    int k = n >> 2, j = n & 3;
    if (k >= K) break;
    if (j == 0) {
      w = anW(k, d) * ko; skip = w <= 1e-4 || anA(k, AN_S).z > 1.5;
      ah = 0.0; asx = 0.0; asy = 0.0; avv = 0.0; afo = 0.0; asw = vec2(0.0);
    }
    if (skip) continue;
    sWindStep(k, j >> 1, j & 1, d, foot, ah, asx, asy, avv, afo, asw);
    if (j < 3) continue;
    vec4 M = anA(k, AN_M);
    h += w * ah; sx += w * (M.x * asx + M.y * asy); sy += w * (M.z * asx + M.w * asy);
    float det = M.x * M.w - M.z * M.y;
    sway += w * vec2(M.w * asw.x - M.z * asw.y, M.x * asw.y - M.y * asw.x) / det;
    fo = max(fo, w * afo); vv += w * w * (avv + anA(k, AN_C0B).z); wsum += w;
  }
}
`;

/**
 * The mesh's vertex shader: a vertex of its level's lattice from gl_VertexID (the index buffer's: gpu-sea.js meshIndices) and uLevel, moved sideways by the wind sea's sway (the chop: the crests
 * sharpen) and raised by the waves where it stands, geomorphed toward the next level at its edge.
 */
export const SEA_VS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uDepth;
uniform int uLevel;
${WAVES}
out vec3 vQ;         // the point in the eye's frame: m east, north, up from the point under the eye's own tangent plane
out vec2 vU;         // from the point (plane m) back to the lattice point the wind sea moved there: where its slopes and foam are read
// the surface over a lattice point u (plane m): the sway that moves it (xy, m) and its height there (z): the swell's trains and the depth at the point it moves to, the wind's grids at u,
// at a texel (the vertex's cell, eased as the processor's grids are)
vec3 sSurf(vec2 u, float cell, float foot) {
  float wh, a, b, c, e, ws;
  vec2 sw;
  sWindAll(u, cell, 1.0, wh, a, b, c, e, ws, sw);
  vec2 d = u + sw;
  float dep = sBedAt(d);
  return vec3(sw, sSwellAtD(d, foot, cell, dep).x + wh * koOf(dep));
}
vec2 sSnap(int l) {
  // the level's lattice origin in plane meters from the eye's: packed two to a vec4 after the block's end
  vec4 v = uS[SH_SNAP + (l >> 1)];
  return (l & 1) == 1 ? v.zw : v.xy;
}
void main() {
  int G = int(uS[SH_GRID].w + 0.5), level = uLevel, W = G + 1;
  int j = gl_VertexID / W, i = gl_VertexID - j * W;
  float cell = uS[SH_GRID].z * exp2(float(level));
  float half_ = float(G / 2);
  vec2 u = sSnap(level) + vec2(float(i) - half_, float(j) - half_) * cell;
  float levels = uS[SH_GRID2].y;
  // (the geomorph: at the outer quarter of a level its odd vertices move onto the next level's lines, so the two meet without a crack: the surfaces of the lattice points either side averaged)
  float edge = max(abs(float(i) - half_), abs(float(j) - half_)) / half_, morph = level < int(levels + 0.5) - 1 ? smv((edge - 0.75) / 0.25) : 0.0;
  float ce = cell * (1.0 + morph), foot = ce * 2.0;
  vec3 S = sSurf(u, ce, foot);
  if (morph > 0.0) {
    bool oi = (i & 1) == 1, oj = (j & 1) == 1;
    if (oi || oj) {
      // (the two neighbors along the odd axis, or the four diagonal ones, in one loop with one call: Direct3D's compiler puts a copy of sSurf (its shore grids and wave trains) in at every call,
      // and six calls made this the slowest vertex shader to build: docs/engine/d3d-shaders.md. The same points, the same sums in the same order, the same weights: u - di - dj is u + (-cell, -cell))
      int n = oi && oj ? 4 : 2;
      vec3 sm_ = vec3(0.0);
      for (int k = 0; k < n; k++) {
        float sx = (k & 1) == 1 ? cell : -cell, sy = (k & 2) == 2 ? cell : -cell;
        sm_ += sSurf(u + (oi && oj ? vec2(sx, sy) : oi ? vec2(sx, 0.0) : vec2(0.0, sx)), ce, foot);
      }
      sm_ *= n == 4 ? 0.25 : 0.5;
      S += (sm_ - S) * morph;
    }
  }
  vec2 d = u + S.xy;
  vec4 inv = uS[SH_INV];
  vec2 q = vec2(inv.x * d.x + inv.y * d.y, inv.z * d.x + inv.w * d.y);
  // (the sphere's own drop under the eye's tangent plane, r^2 / (R + sqrt(R^2 - r^2)), not the parabola r^2 / 2R: the parabola stands over the sphere by r^4 / 8R^3, 4 m at 300 km out and 30 m at
  // 500, so from a few hundred km up the near sea's outer levels lay over low land a few meters above the sea's level and showed as flat patches of water that came and went: docs/approach-snaps)
  float curve = uS[SH_EYE].z, Rc = 0.5 / curve, r2c = q.x * q.x + q.y * q.y;
  vec3 P = vec3(q, S.z - r2c / (Rc + sqrt(max(Rc * Rc - r2c, 0.0))));
  vQ = P;
  vU = -S.xy;
  vec3 rel = P - vec3(0.0, 0.0, uS[SH_EYE].x);
  vec3 cf = uS[SH_CF].xyz, cr = uS[SH_CR].xyz, cu = uS[SH_CU].xyz;
  float zf = dot(rel, cf);
  gl_Position = vec4(dot(rel, cr) * 2.0 * uS[SH_VIEW].z / uS[SH_VIEW].x, -dot(rel, cu) * 2.0 * uS[SH_VIEW].z / uS[SH_VIEW].y, zf - 2.0 * S_NEAR, zf);
}`;

/** One triangle covering the screen, from the vertex's index alone. */
export const TRI_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

/**
 * The fragment shaders' common part: the library (the far ocean's), the waves, and the sea's own steps (sea-draw.js near(), pixel(), nearClouds(), foam(), air()), each a function of what
 * its processor twin takes, in the eye's own frame (x east, y north, z up from the point under the eye; the camera's axes in it).
 */
export const COMMON = `${OCEAN_LIB}
${WAVES}
${HANDOFF_GLSL}
uniform sampler2D uNodeS;   // the near sea's slow terms at the nodes: lit, mir, wind, mottle (w: 1 where the node's ray meets the sea)
uniform sampler2D uNodeF;   // the far sea's color at the nodes (w: 1 where it was worked out)
uniform sampler2D uShadePx; // the volume's shade on the water at each pixel whose nodes miss the sea (SEA_FS_SHADEPX, the shade pass), read by the sea's pixel instead of working it out

vec3 eyeP() { return vec3(0.0, 0.0, uS[SH_EYE].x); }
float slantG(float mu) { return pow(max(0.02, min(mu, 1.0)), 0.7); }
float coxMunkG(float U) { return COX.x + COX.y * U; }
float whitecapCoverG(float U) { return 3.84e-6 * pow(min(U, S_WHITECAP_U), 3.41); }
float hazeTauG(float beta0, float d, float z0, float z1) {
  float a = exp(-max(z0, 0.0) / HZ), dz = z1 - z0;
  if (dz > -1.0 && dz < 1.0) return beta0 * d * a;
  float b = exp(-max(z1, 0.0) / HZ);
  return (beta0 * d * HZ * (a - b)) / dz;
}
// the map's texels of a point's up in the map's frame (sea-draw.js texUV)
vec2 texUVG(vec3 t) {
  float lat = asin(clamp(t.z, -1.0, 1.0)), lon = atan(t.y, t.x);
  float fu = mod((lon / S_TAU) * TEX_W, TEX_W);
  return vec2(fu, clamp((lat / PI + 0.5) * (TEX_H - 1.0), 0.0, TEX_H - 1.001));
}
// the map's frame from the eye's
vec3 toMap(vec3 a) { return uS[SH_ET].xyz * a.x + uS[SH_NT].xyz * a.y + uS[SH_UT].xyz * a.z; }
// a point (px, py m from the eye's, pz up): its texels (xy) and its up in the map's frame (into up)
vec2 mapAtG(float px, float py, float pz, out vec3 up) {
  float Rm = uS[SH_EYE].y;
  vec3 l = uS[SH_UT].xyz * (Rm + pz) + uS[SH_ET].xyz * px + uS[SH_NT].xyz * py;
  up = l / length(l);
  if (sqrt(px * px + py * py) < S_FAR_M) return vec2(uS[SH_PL1].z + uS[SH_DF].x * px + uS[SH_DF].y * py, uS[SH_PL1].w + uS[SH_DF].z * px + uS[SH_DF].w * py);
  return texUVG(up);
}
// the Etc. frame's latitude's sine at a point whose up is (ux, uy, uz) in the eye's frame
float sinLat(vec3 u) { return clamp(dot(vec3(uS[SH_ET].z, uS[SH_NT].z, uS[SH_UT].z), u), -1.0, 1.0); }

${CLOUD3D_LIB}
// sea-draw.js nearClouds: [lit, the sheet's reflection, 0, the far wind, the mottle], from the point (q) on the mean sea (or the surface's), t the forward distance
// the volume's shade on the water at q (the sun's optical depth through the clouds' stack: gpu-cloud3d.js), where nearClouds uses it (clouds on, SF_C3D, the star up); 1 elsewhere. Kept apart from
// nearClouds so the sea's pixel can take it from the shade pass's texture instead: Direct3D's compiler took minutes over the cloud stack put into the sea's pixel (docs/engine/d3d-shaders.md)
float shade3dAt(vec3 q, float foot0) {
  vec3 L = uS[SH_L].xyz;
  int fl = int(uS[SH_FLG].x + 0.5);
  return (fl & SF_CLOUDS) != 0 && (fl & SF_C3D) != 0 && L.z > 0.02 ? c3SunLitX(q, L, max(foot0, SHADE_FOOT)) : 1.0;
}
// s3: the volume's shade at q (shade3dAt's, or the shade pass's for the pixel)
vec4 nearClouds(vec3 q, float t, vec3 v, vec3 u, float mu, float foot0, vec2 fuv, float s3) {
  vec3 L = uS[SH_L].xyz;
  float H = uS[SH_EYE].x, sheetK = uS[SH_SKY2].w;
  int fl = int(uS[SH_FLG].x + 0.5);
  float cl0 = (FLAGS & CLOUDS) != 0 ? cloudBase(fuv.x + OFF, fuv.y) : 0.0;
  float Uf = beltWind(asin(sinLat(u)), SEAK) * (uO[14].w > 0.5 ? 1.0 + cl0 : 1.0);
  float mot = waterMottle(fuv.x, fuv.y, foot0);
  if ((fl & SF_CLOUDS) == 0) return vec4(1.0, 0.0, Uf, mot);
  float lit = 1.0, mir = 0.0;
  if (L.z > 0.02) {
    float s = min(CLOUD_H / L.z, 165000.0);
    vec3 up2; vec2 uv2 = mapAtG(q.x + L.x * s, q.y + L.y * s, CLOUD_H, up2);
    lit = (fl & SF_C3D) != 0 ? s3 : 1.0 - 0.72 * cloudAt(uv2.x, uv2.y, up2, max(foot0, SHADE_FOOT), 3); // (SF_C3D: the volume's shade, the sun's optical depth through the layer: gpu-cloud3d.js)
  }
  float rz = v.z + 2.0 * mu * u.z;
  if (rz > 0.02 && (fl & SF_ABOVE) == 0) {
    float s = min(CLOUD_H / rz, 120000.0), d = s + t;
    vec3 r = v + 2.0 * mu * u;
    vec3 up2; vec2 uv2 = mapAtG(q.x + r.x * s, q.y + r.y * s, CLOUD_H, up2);
    mir = cloudAt(uv2.x, uv2.y, up2, max(foot0, d / 400.0), 3) * exp(-hazeTauG(uS[SH_SKY2].z, s, 0.0, CLOUD_H)) * sheetK;
  }
  return vec4(lit, mir, Uf, mot);
}

// ───────── the card's look (sea-look.js says what and why; its JS twins are tested) ─────────
const float LK_F0 = ${f(SEA_LOOK.F0)}, LK_F90 = ${f(SEA_LOOK.F90)}, LK_FPOW = ${f(SEA_LOOK.FPOW)}, LK_SLOPE = ${f(SEA_LOOK.slopeK)}, LK_FMIN = ${f(SEA_LOOK.faceMin)}, LK_FMAX = ${f(SEA_LOOK.faceMax)};
const float LK_STLIT = ${f(SEA_LOOK.stormLit)}, LK_STSLOPE = ${f(SEA_LOOK.stormSlope)}, LK_STHAZE = ${f(SEA_LOOK.stormHaze)};
const float LK_SLOPEG = ${f(SEA_LOOK.slopeG)}, LK_SFAR = ${f(SEA_LOOK.slopeFar)}, LK_HK = ${f(SEA_LOOK.heightK)}, LK_SSS = ${f(SEA_LOOK.sss)}, LK_GRAIN = ${f(SEA_LOOK.grain)}, LK_GLIT = ${f(SEA_LOOK.glitter)}, LK_FS2 = ${f(SEA_LOOK.facetS2)}, LK_CELL = ${f(SEA_LOOK.cellK)};
vec2 gXY = vec2(0.0);   // the pixel's point on its anchor's plane (m): the facets' and the grain's cells
float gFoot = 1.0;      // the pixel's footprint on the water (m)
float gH = 0.0;         // the wave's height at the pixel (m)
float slopeGain(float foot) { return LK_SLOPEG * (1.0 + LK_SFAR * smv((foot - 0.3) / 1.7)); }
float heightLight(float h, float amax) { return 1.0 + LK_HK * clamp(h / max(amax, 0.3), -1.0, 1.0); }
bool lookOn() { return uS[SH_LOOK].x > 0.5; }
float lookFresnel(float c, float F) { return max(F, LK_F0 + (LK_F90 - LK_F0) * pow(1.0 - clamp(c, 0.0, 1.0), LK_FPOW)); }
float faceLight(float lamN, float lam) { return clamp(1.0 + LK_SLOPE * (lamN - lam), LK_FMIN, LK_FMAX); }
// sea-look.js h21: a 2D hash in [0, 1)
float h21(float x, float y) {
  vec3 p = fract(vec3(x * 0.1031, y * 0.1030, x * 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
// sea-look.js facetSlope: the slope of the facet in the cell (side s) holding plane point xy, a normal draw from the hidden mean square slope sig2
vec2 facetSlope(vec2 xy, float s, float sig2) {
  vec2 c = floor(xy / s);
  float a = max(1e-6, h21(c.x + 0.5, c.y + 0.5)), b = h21(c.x + 17.3, c.y + 41.7);
  float r = sqrt(-2.0 * log(a)) * sqrt(max(0.0, sig2) * 0.5);
  return r * vec2(cos(6.283185307 * b), sin(6.283185307 * b));
}
// a light's glint off one facet (normal nf) toward direction Ld: Beckmann's sharp lobe times Fresnel and the masking (seaLightN's own steps)
float facetGlint(vec3 nf, vec3 v, vec3 Ld, float mu, float s2) {
  float lamN = dot(Ld, nf);
  if (lamN <= 0.0) return 0.0;
  vec3 h = normalize(Ld - v);
  float cb = dot(h, nf);
  if (cb <= 0.05) return 0.0;
  float c2 = cb * cb, e = (1.0 - c2) / c2 / s2;
  if (e >= 30.0) return 0.0;
  float p = exp(-e) / (PI * s2), al = sqrt(s2);
  return ((PI * fresnelOf(dot(h, Ld)) * p) / (4.0 * mu * c2 * c2)) * smithOf(mu, al) * smithOf(lamN, al);
}
// the glitter: the glint of the facets in the two cell levels round the pixel's footprint (sea-look.js facetLevels), each tilted from the drawn normal n by its own draw from the hidden slopes
float glitter(vec3 n, vec3 v, vec3 Ld, float mu, float sig2) {
  float lf = log2(max(gFoot * LK_CELL, 0.02) / 0.02), l0 = floor(lf), w1 = lf - l0, g = 0.0;
  vec3 ta = normalize(vec3(1.0, 0.0, -n.x / max(n.z, 0.05))), tb = normalize(cross(n, ta));
  for (int i = 0; i < 2; i++) {
    float s = 0.02 * exp2(l0 + float(i));
    vec2 sl = facetSlope(gXY, s, sig2);
    vec3 nf = normalize(n - ta * sl.x - tb * sl.y);
    g += (i == 0 ? 1.0 - w1 : w1) * facetGlint(nf, v, Ld, mu, LK_FS2);
  }
  return g;
}

// sea-draw.js seaLight with the macro up u apart from the normal n (the near sea's), the water's own color W (and its floor's share bed); F: the reflectance
vec3 seaLightN(vec3 W, float bed, vec3 n, vec3 u, vec3 v, vec3 L, float sig2, vec3 skyC, float skyA, float lit, float whitecap, out float Fout) {
  float mu = -dot(v, n);
  if (mu < 0.001) mu = 0.001;
  float lam = dot(L, u), lamN = dot(L, n);
  float sunE = lsSunSoft(lam) * lit, sk0 = lam * 2.5 + 0.3, skyK = skyA * cl01(sk0);
  float amb = 0.03 + 0.12 * skyK, E = sunE + amb;
  float sigma = sqrt(sig2 > 0.0 ? sig2 : 0.0);
  vec3 RR = roughRefl(mu, sigma);
  vec3 rv = v + 2.0 * mu * n;
  float rel = dot(rv, u) + RR.z;
  rel = rel < 0.0 ? 0.0 : rel > 1.0 ? 1.0 : rel;
  vec3 SKY = skyLight(skyC, skyK, rel, dot(rv, L), FSD);
  float Fs = RR.x, Fd = RR.y;
  vec3 Wl = W;
  if (lookOn()) {
    // (the card's look: the sky's share by the look's curve; the body's light brighter on the faces turned to the star, the crests' teal in it, the grain of the waves too small to draw)
    Fs = lookFresnel(mu, Fs + Fd) - Fd;
    float gr = 1.0 + LK_GRAIN * ((detailN(gXY.x * 0.3 + 13.0, gXY.y * 0.3 + 71.0) - 0.5) * (1.0 - smv((gFoot - 1.5) / 3.0)) * 0.65 + (detailN(gXY.x * 1.1 + 5.0, gXY.y * 1.1 + 29.0) - 0.5) * (1.0 - smv((gFoot - 0.4) / 0.8)) * 0.35) * 2.0;
    float mk = uS[SH_LOOK].z, faceM = mk > 0.0 ? max(0.0, dot(uS[SH_LOOK2].xyz, n)) * mk * 0.25 : 0.0;
    Wl = (W * faceLight(lamN, lam) + uO[OH_LIQC].rgb * (LK_SSS * max(lam, 0.0) * lit)) * gr * heightLight(gH, uS[SH_FLG].z) + uS[SH_LOOK3].rgb * (0.06 * faceM);
  }
  float F = Fs + Fd, kb = (1.0 - F) * E, kd = Fd * E * 0.5;
  vec3 c = Wl * (kb + kd) + SKY * Fs;
  if (lam > 0.0 && lamN > 0.0) {
    vec3 h = L - v;
    h /= length(h);
    float cb = dot(h, n), s2 = sig2 > 0.0004 ? sig2 : 0.0004;
    if (cb > 0.05) {
      float c2 = cb * cb, e = (1.0 - c2) / c2 / s2;
      if (e < 30.0) {
        float p = exp(-e) / (PI * s2), Fh = fresnelOf(dot(h, L)), al = sqrt(s2);
        float gl = ((PI * Fh * p) / (4.0 * mu * c2 * c2)) * smithOf(mu, al) * smithOf(lamN, al) * lit;
        if (lookOn()) gl = mix(gl, glitter(n, v, L, mu, s2) * lit, LK_GLIT); // (the glint broken up into the facets' glitter)
        float K = glintK(gl);
        int q = int((lam > 1.0 ? 1.0 : lam) * 255.0);
        vec3 sun = texelFetch(uTab, ivec2(q, TAB_SUN), 0).rgb;
        c += vec3(sun.x > c.x ? (sun.x - c.x) * K : 0.0, sun.y > c.y ? (sun.y - c.y) * K : 0.0, sun.z > c.z ? (sun.z - c.z) * K : 0.0);
      }
    }
  }
  // the moon's glitter (the card's look: the brightest world in the sky not the sea's own, by a night eye's brightness)
  if (lookOn() && uS[SH_LOOK].z > 0.0) {
    vec3 Lm = uS[SH_LOOK2].xyz, hm = normalize(Lm - v);
    float cm = max(dot(hm, n), 1e-3), em = (1.0 - cm * cm) / (cm * cm) / (max(sig2, 0.0004) * 4.0 + LK_FS2);
    if (dot(Lm, u) > 0.0 && em < 12.0) { // (only where the rough lobe, widened four times for the facets' spread, can reach: the rest of the sea is spared the facets)
      float gm = glitter(n, v, Lm, mu, max(sig2, 0.0004)) * lit * uS[SH_LOOK].z;
      float Km = glintK(gm * 0.35);
      c += max(uS[SH_LOOK3].rgb - c, vec3(0.0)) * Km;
    }
  }
  if (whitecap > 0.0) { float w = whitecap * 0.6, fl = FOAM_A * 255.0 * E + 0.1 * SKY.z; c += vec3(fl - c.x, fl - c.y, fl * 1.02 - c.z) * w; }
  Fout = F;
  return c;
}

// sea-draw.js fade2: the billows' noise changing with time as foam does
float fade2G(float x, float y, float t) {
  float fr = t - floor(t), a = detailN(x + floor(t) * 17.3, y), b = detailN(x + floor(t + 1.0) * 17.3, y);
  return a + (b - a) * fr * fr * (3.0 - 2.0 * fr);
}
// sea-draw.js foam(): whitecaps (the grids' foam), the wind's streaks and the gale's spume; xp, yp the plane's own meters
float foamG(vec2 xy, float foot, float foot0, float fw, float shoreF, float surfV) {
  float foam = shoreF;
  if (fw > 0.01) {
    float far = smv((foot - 1.5) / 6.0), v = fw * far;
    if (far < 1.0) { float lace = fade2G(xy.x * 0.9 + 91.0, xy.y * 0.9 + 13.0, uS[SH_TIME].x); v += smv((fw * (0.6 + 0.8 * lace) - 0.42) / max(0.05, min(0.5, foot * 0.2))) * (1.0 - far); }
    foam = max(foam, v);
  }
  foam = max(foam, surfV);
  vec4 w = uS[SH_WIND], w2 = uS[SH_WIND2];
  float streak = w.w, spumeK = w2.x, U = w2.y;
  vec2 wd = w.xy;
  if (gStorm > 0.0) {
    // (Blackwater's wind at this pixel: the open sea's toward the storm's by its reach: more and longer streaks, spume torn from the crests, the wind's way turned toward the storm's)
    U = mix(U, STORM_U, gStorm); streak = smv((U - 6.5) / 5.0); spumeK = smv((U - 16.0) / 6.0);
    wd = normalize(mix(wd, STORM_DIR, gStorm));
  }
  if (streak > 0.0) {
    float across = -wd.y * xy.x + wd.x * xy.y, alongW = wd.x * xy.x + wd.y * xy.y; // (the drift along the wind is taken off the noise's cells below: TIME2)
    float S1 = 14.0 + 1.5 * U, w1 = 0.7 + 0.04 * U, idx = floor(across / S1 + 0.5), dl = abs(across - idx * S1);
    float cover = max(0.0, min(dl + foot0 / 2.0, w1 / 2.0) - max(dl - foot0 / 2.0, -w1 / 2.0)) / max(foot0, 1e-3);
    if (cover > 0.0) foam = max(foam, min(1.0, cover) * streak * 0.45 * smv((detailN(alongW * 0.035 - uS[SH_TIME2].x + 149.0, idx * 0.37) - 0.55) / 0.2) * smv(1.5 - foot0 / 6.0));
    if (spumeK > 0.0) {
      float S2 = 5.5, w2w = 0.9, i2 = floor(across / S2 + 0.5 + 0.5), d2 = abs(across - (i2 - 0.5) * S2);
      float c2 = max(0.0, min(d2 + foot0 / 2.0, w2w / 2.0) - max(d2 - foot0 / 2.0, -w2w / 2.0)) / max(foot0, 1e-3);
      if (c2 > 0.0) foam = max(foam, min(1.0, c2) * spumeK * smv((detailN(alongW * 0.012 - uS[SH_TIME2].y + 211.0, i2 * 0.41 + 37.0) - 0.3) / 0.2));
    }
  }
  return foam;
}
// sea-draw.js air(): the haze between the eye and the point, and from high up the ball's limb and rim
vec3 seaAir(vec3 c, float dist, vec3 v, vec3 u, float zpt, float mu, float lamG) {
  vec4 s2 = uS[SH_SKY2];
  float atmo = s2.y, H = uS[SH_EYE].x;
  if (atmo <= 0.0) return c;
  vec3 L = uS[SH_L].xyz;
  float wOrb = uS[SH_FLG].y;
  int fl = int(uS[SH_FLG].x + 0.5);
  vec3 c0 = c;
  float T = exp(-hazeTauG(s2.z, dist, H, zpt)), hz = 1.0 - T;
  if (hz > 0.002) {
    float s = v.z > 0.0 ? dot(v, L) : (v.x * L.x + v.y * L.y) / (sqrt(v.x * v.x + v.y * v.y) > 0.0 ? sqrt(v.x * v.x + v.y * v.y) : 1.0);
    vec3 hzc = skyLight(uS[SH_SKY].xyz, s2.x, v.z > 0.0 ? v.z : 0.0, s, 0.0);
    c += (hzc - c) * hz;
  }
  // from high up the haze is the ball's (aerial-glsl.js hazeOver, the same GLSL the ball and the near mesh read): the air's whole column along the sphere's own slant, in the sky's color by the star's
  // height at the POINT (the processor's own takes it under the eye, and its flat path), so the sea at the handoff (300 km) and the ball's agree at any sun; it gives way to the processor's as the eye
  // comes down into the air (wOrb: none under 20 km), where the flat path is the right one
  if ((fl & SF_BALLAIR) != 0 && wOrb > 0.0) {
    vec4 hb = hazeOver(s2.z, mu, u, v, L, uS[SH_SKY].xyz, uS[SH_SKY].w);
    c += (c0 + (hb.xyz - c0) * hb.w - c) * wOrb;
  }
  if (wOrb > 0.0) {
    float m1 = 1.0 - mu;
    if ((fl & SF_LIMB) != 0) { float lw = m1 * sqrt(sqrt(m1)) * 0.85 * clamp(lamG * 1.3 + 0.45, 0.0, 1.0) * wOrb; c += (uS[SH_LIMB].xyz - c) * lw; }
    if ((fl & SF_RIM) != 0) { float rim = m1 * m1 * m1 * atmo * clamp(lamG + 0.35, 0.0, 1.0) * wOrb; c += (uS[SH_RIM].xyz - c) * rim; }
    // the air's forward-scattered light round the star, the ball's own (gpu-ocean-glsl.js worldColor: fsBack of the dust, by the rim's edge and the star's height): without it the mesh at low sun was 6 to 11 darker than the ball at the handoff
    if ((fl & SF_RIM) != 0) { float wb = fsBack(FSD, dot(v, L), m1 * m1 * m1, lamG) * wOrb; if (wb > 0.0) c += mix(uS[SH_RIM].xyz, FS_TINT, FS_TINTK) * wb; }
  }
  return c;
}

`;

const NODEREAD = `
// the slow terms (lit, mir, far wind, mottle) at a cell, blended from the four nodes round it; ok false where one misses the sea
vec4 nodeSlow(vec2 cxy, out bool ok) {
  float gx = cxy.x / 4.0, gy = cxy.y / 4.0;
  int i = clamp(int(floor(gx)), 0, NG_W - 2), j = clamp(int(floor(gy)), 0, NG_H - 2);
  float a = gx - float(i), b = gy - float(j);
  vec4 s = vec4(0.0);
  ok = true;
  for (int q = 0; q < 4; q++) {
    ivec2 p = ivec2(i + (q & 1), j + (q >> 1));
    vec4 n = texelFetch(uNodeS, p, 0), f = texelFetch(uNodeF, p, 0);
    if (f.w < 0.5) ok = false;
    float w = ((q & 1) == 1 ? a : 1.0 - a) * ((q >> 1) == 1 ? b : 1.0 - b);
    s += n * w;
  }
  return s;
}
vec3 nodeFar(vec2 cxy, out bool ok, out bool shelf) {
  float gx = cxy.x / 4.0, gy = cxy.y / 4.0;
  int i = clamp(int(floor(gx)), 0, NG_W - 2), j = clamp(int(floor(gy)), 0, NG_H - 2);
  float a = gx - float(i), b = gy - float(j);
  vec3 s = vec3(0.0);
  ok = true; shelf = false;
  for (int q = 0; q < 4; q++) {
    ivec2 p = ivec2(i + (q & 1), j + (q >> 1));
    vec4 f = texelFetch(uNodeF, p, 0);
    if (f.w < 0.5) ok = false;
    if (f.w > 1.5) shelf = true;   // (a node over the fine map's shelf: the pixels round it are worked out, not blended: a shelf's edge is sharper than a node's spacing)
    float w = ((q & 1) == 1 ? a : 1.0 - a) * ((q >> 1) == 1 ? b : 1.0 - b);
    s += f.rgb * w;
  }
  return s;
}
`;

/** Setting the library's globals from the block (the far ocean's main does the same from its own). */
export const INIT = `
void seaInit() {
  FLAGS = int(uO[11].w);
  KM = uO[8].y; KSEED = uO[8].z;
  SEAK = uO[14].y; OFF = uO[14].z; FSD = uO[12].w;
  CU = uO[15].x; CUP = uO[15].y; CUMEAN = uO[15].z; KMT = uO[15].w;
}
`;

/** The whole sea's pixel (sea-draw.js pixel()): the point q on the water (the eye's frame), its slow terms, the cell; into c, the depth's reciprocal replaced (izOver > 0) where the clouds hide the water. */
const PIXEL = `
vec3 seaPixel(vec3 q, vec4 nv, bool nvOk, vec2 cxy, float blockIn, out float izOver) {
  izOver = 0.0;
  vec3 E = eyeP(), v0 = q - E;
  float dist = length(v0), H = uS[SH_EYE].x, Rm = uS[SH_EYE].y;
  vec3 cf = uS[SH_CF].xyz, cr = uS[SH_CR].xyz, cu = uS[SH_CU].xyz;
  float tf = dot(v0, cf);
  vec3 v = v0 / dist, vc = v0 / tf;   // vc: the ray as the processor's march has it (its forward part 1)
  float ul = sqrt(q.x * q.x + q.y * q.y + (Rm + q.z) * (Rm + q.z));
  vec3 u = vec3(q.x, q.y, Rm + q.z) / ul;
  vec3 L = uS[SH_L].xyz;
  float mu = max(-dot(v, u), 0.0005);
  float lamG = dot(L, u), foot0 = dist / uS[SH_VIEW].w, rho = sqrt(q.x * q.x + q.y * q.y);
  float footA = foot0 / slantG(mu);
  // (the processor shades a pixel a block of two by two cells (and four by four where the pixel is 3 m across) when it is 0.3 m across or more on the water, and reads the clouds' sheet as wide as the block: sea-draw.js blended)
  float blockN = footA >= 3.0 ? 4.0 : footA >= 0.3 ? 2.0 : 1.0;
  int fl = int(uS[SH_FLG].x + 0.5);
  bool waves = (fl & SF_WAVES) != 0, above = (fl & SF_ABOVE) != 0 && (fl & SF_NCLOUD) == 0, clouds = (fl & SF_CLOUDS) != 0; // (SF_NCLOUD: the sheet from above is SEA_FS_TOP's, one layer over the land and the sea)
  float wFar = !waves || rho >= S_FAR_M ? 1.0 : smv((footA - S_FOOT_NEAR) / (S_FOOT_FAR - S_FOOT_NEAR));
  float sheetK = uS[SH_SKY2].w, F1 = uS[SH_VIEW].w;
  vec4 cc = uS[SH_CCOL];
  vec3 CCc = cc.xyz;
  vec3 nearC = vec3(0.0), farC = vec3(0.0);
  float nearIz = 0.0;
  // Blackwater's reach at the pixel (for the near sea's storm sea, and the card's look on both: its haze and its hidden star)
  gStorm = 0.0;
  {
    vec4 PL0s = uS[SH_PL0], PL1s = uS[SH_PL1];
    vec2 d = vec2(PL0s.z * q.x + PL0s.w * q.y, PL1s.x * q.x + PL1s.y * q.y);
    for (int ks = 0; ks < MAXA; ks++) { if (ks >= int(uS[SH_GRID2].z + 0.5)) break; if (anA(ks, AN_S).w > 0.5) gStorm = anStorm(ks, d); }
  }
  if (wFar < 1.0) {
    // ── the near sea: its waves, its sky, foam, the lamps ──
    vec4 PL0 = uS[SH_PL0], PL1 = uS[SH_PL1];
    vec2 d = vec2(PL0.z * q.x + PL0.w * q.y, PL1.x * q.x + PL1.y * q.y);
    vec2 xy = vec2(PL0.x, PL0.y) + d;
    vec2 fuv = vec2(PL1.z + uS[SH_DF].x * q.x + uS[SH_DF].y * q.y, PL1.w + uS[SH_DF].z * q.x + uS[SH_DF].w * q.y);
    float slide = uS[SH_EYE].w, foot = sqrt(footA * footA + slide * slide);
    // the floor under it (the shallows' cut on the waves, the coast's turned swell: stage 3b)
    float dep = sBedAt(d);
    vec3 sw = sSwellAtD(d, foot, 0.0, dep);
    float wh, wsx, wsy, wvv, wfo, wsum;
    vec2 wsway;
    sWindAll(d + gWindShift, foot, koOf(dep), wh, wsx, wsy, wvv, wfo, wsum, wsway);
    float h = sw.x + wh, pe = sw.y + wsx, pn = sw.z + wsy;
    float sx = PL0.z * pe + PL1.x * pn, sy = PL0.w * pe + PL1.y * pn;
    float noSea = 1.0 - min(wsum, 1.0);
    float cm0 = gStorm > 0.0 ? coxMunkG(STORM_U * gStorm + uS[SH_WIND2].y * (1.0 - gStorm)) : uS[SH_WIND2].w;
    float sig2 = wvv + noSea * cm0, Uw = uS[SH_WIND2].y + (STORM_U - uS[SH_WIND2].y) * gStorm, Upix = Uw;
    vec4 sl;
    if (nvOk) sl = nv; else sl = nearClouds(q, tf, v, u, mu, foot0, fuv, texelFetch(uShadePx, ivec2(gl_FragCoord.xy), 0).r); // (the volume's shade from the shade pass: the same point for the far sea's pixels)
    float lit = sl.x, mir = sl.y, Ublk = sl.z, mot = sl.w;
    if (lookOn() && gStorm > 0.0) lit *= 1.0 - LK_STLIT * gStorm; // (the card's look: under Blackwater's towers the star is hidden, its glint with it)
    if (rho > S_FAR_M / 3.0) {
      float wF = smv((rho - S_FAR_M / 3.0) / ((S_FAR_M * 2.0) / 3.0));
      Upix += (Ublk - Upix) * wF;
      sig2 += (coxMunkG(Upix) - cm0) * wF;
    }
    sig2 = max(sig2, uS[SH_LIQ].y);
    float wcap = (Upix == Uw && gStorm <= 0.0 ? uS[SH_WIND2].z : whitecapCoverG(Upix)) * noSea;
    float sg = lookOn() ? slopeGain(foot) * (1.0 + LK_STSLOPE * gStorm) : 1.0; // (steeper in Blackwater's wind) // (the card's look: the drawn slopes' gain on the light, sea-look.js)
    vec3 n = normalize(vec3(u.x - sx * sg, u.y - sy * sg, u.z));
    // the water's own color: deep water's, the floor through it where it's shallow (sea-draw.js near(): the depth is the floor's with the wave's height on it), and the shore's wash and the reef's surf
    // (the shelf of the fine map under the pixel, where the world has one: the water's color reads the shallower of the two floors, as the ball's does; the waves' cut keeps the map's)
    float depC = dep, hdn = shelfDepth(toMap(u), dist / (uS[SH_VIEW].z * Rm));
    if (hdn >= 0.0 && hdn < depC) depC = hdn;
    float depthM = depC + h, n2w = uO[OH_LIQA].w * uO[OH_LIQA].w, cvw = sqrt(max(0.0, 1.0 - (1.0 - mu * mu) / n2w)), csw = sqrt(max(0.0, 1.0 - (1.0 - lamG * lamG) / n2w));
    // the floor through the water (docs/coast-blur): the far sea's own patches (gpu-ocean-glsl.js bedRockFar, the same at the same point: no step where the far sea takes over), and on the plane the
    // finer ones (24 m and 6 m cells of rock and weed in the sand) and the sand's ripples (0.9 m), each crisp where it spans pixels and its mean where it doesn't; once a single soft 9 m blot
    float rockB = 0.35;
    if (depthM < 60.0) {
      rockB = bedRockFar(toMap(u), foot0);
      float cell = 24.0;
      for (int q = 0; q < 2; q++) {
        float n4 = 0.62 * detailN(xy.x / cell + 31.0 + float(q) * 71.0, xy.y / cell) + 0.38 * detailN(xy.x * 3.1 / cell + 7.0, xy.y * 3.1 / cell + 57.0 + float(q) * 31.0);
        rockB += (q == 0 ? 0.22 : 0.14) * (bedOct(n4, cell, foot, -0.04) - clamp(0.5 - 0.04 * 2.6, 0.0, 1.0));
        cell *= 0.25;
      }
      float kr = clamp(0.9 / (foot * 4.0) - 1.0, 0.0, 1.0);
      if (kr > 0.0) { float ang = detailN(xy.x * 0.004 + 3.0, xy.y * 0.004) * 6.0; rockB += 0.09 * kr * (1.0 - rockB) * sin(dot(xy, vec2(cos(ang), sin(ang))) * (S_TAU / 0.9) + 5.0 * detailN(xy.x * 0.07, xy.y * 0.07 + 9.0)); }
      rockB = clamp(rockB, 0.0, 1.0);
    }
    vec3 Wc = DEEP * mot;
    float bedK = 0.0;
    if (depthM <= 90.0) { vec4 wb = waterBody(depthM, cvw, csw, rockB); Wc = wb.rgb * mot; bedK = wb.w; }
    float shoreF = 0.0, surfV = 0.0;
    vec4 clk = uS[SH_TIME]; // (the foam's clocks, reduced in float64: card-time.js)
    if (depthM < 2.6) {
      float lace = fade2G(xy.x * 0.44 + 57.0, xy.y * 0.44, clk.y) + 0.2 * sin(depthM * 3.0 + h * 2.0 - clk.w);
      shoreF = (1.0 - smv((depthM - 0.1) / 2.3)) * smv((lace - 0.3) / max(0.08, min(0.4, foot * 0.4)));
    }
    vec2 cg;
    if (coastAt(xy, cg)) {
      float sf = coastTex(0, cg).g;
      if (sf > 0.0) surfV = sf * smv(0.35 + h / uS[SH_FLG].z) * smv((fade2G(xy.x * 0.3 + 7.0, xy.y * 0.3 + 101.0, clk.z) + sf - 0.55) / max(0.2, min(0.5, foot * 0.2)));
    }
    // breakers where a beach's shelf shoals (docs/coast-blur, card only): a shore drawn by its distance (BED.BEACH), the water shallower than the waves can stand (breaking from about 1.3 times the swell's
    // height, crest to trough, and a meter more for the bores' run in, down to the swash), bores of foam a wavelength apart (the shallow water's: 6.3 s times sqrt(g d)) running in to the beach once a wash period, each a sharp front with a fading wake, broken up along
    // the shore; their mean coverage where the lines are under a few pixels, so they never shimmer or switch
    if (int(uS[SH_COAST].x + 0.5) == 2) {
      float Aw = max(uS[SH_FLG].z, 0.05), fS = sShoreFine(d);
      if (fS >= 0.0 && dep < 2.6 * Aw + 1.2 && fS < S_REACH) {
        float kb = smv((2.6 * Aw + 1.2 - dep) / (1.3 * Aw + 0.6)) * (1.0 - smv((fS - 0.6 * S_REACH) / (0.4 * S_REACH)));
        float Sb = 6.3 * sqrt(9.81 * max(dep, 0.4)), ph = fS / Sb + clk.w / S_TAU + 0.3 * detailN(xy.x * 0.004 + 61.0, xy.y * 0.004), v = ph - floor(ph);
        float line = smv((v - 0.45) / 0.5) * smv((v - 0.45) / 0.5) * (1.0 - smv((v - 0.965) / 0.035));
        float kAA = clamp(Sb / (foot * 4.0) - 1.0, 0.0, 1.0);
        float brk = kb * mix(0.2, line, kAA) * smv((detailN(xy.x * 0.05 + 17.0, xy.y * 0.05 + 5.0) - 0.25) / 0.3);
        surfV = max(surfV, brk * 0.9);
      }
    }
    float F0;
    gXY = xy; gFoot = foot; gH = h;
    vec3 c = seaLightN(Wc, bedK, n, u, v, L, sig2, uS[SH_SKY].xyz, uS[SH_SKY].w, lit, wcap, F0);
    // the lamps' pools
    vec3 lampC = vec3(0.0);
    float pool = 0.0;
    for (int i = 0; i < MAXLAMP; i++) {
      vec4 A = uS[SH_LAMPS + 2 * i], B = uS[SH_LAMPS + 2 * i + 1];
      if (B.w == 0.0) continue;
      vec3 a = vec3(q.x - A.x, q.y - A.y, (q.z - H) - A.z);
      float dl = length(a);
      if (dl > A.w || dl < 0.01) continue;
      float cone = lsCone(dot(a, B.xyz) / dl, S_CONE_O, S_CONE_I), fc = -dot(a, n) / dl + S_LAMP_FACE;
      pool += B.w * lsRange(dl, A.w, 0.3) * cone * clamp(fc, 0.0, 1.0);
    }
    c += S_LAMP_TINT * (S_LAMP_K * pool);
    // lightning: a stroke lights the sea by its distance from the bolt (the card's own: the processor draws none): a wash on the swell's faces, the crests' glitter, the sky's mirror
    float fk = uS[SH_STORM2].z;
    if (fk > 0.01) {
      vec2 bp = uS[SH_STORM3].xy;
      vec3 bl = vec3(bp, 500.0) - vec3(q.xy, 0.0);
      float db = length(bl), att = 0.25 + 0.75 / (1.0 + (db / 2600.0) * (db / 2600.0));
      vec3 bn = bl / db, hv = normalize(bn - v);
      float face = max(dot(n, bn), 0.0), spec = pow(max(dot(n, hv), 0.0), 90.0);
      c += FLASH_C * (fk * att * (26.0 * face + 210.0 * spec + 130.0 * F0));
    }
    // the sky's clouds in the water, mirrored
    if (mir > 0.0 && F0 > 0.03) {
      float shC = 0.03 + lsSunSoft(L.z), ca = mir * F0 * 0.85;
      c += vec3(CCc.x * shC * 0.85 - c.x * 0.5, CCc.y * shC * 0.85 - c.y * 0.5, CCc.z * shC * 0.87 - c.z * 0.5) * ca;
    }
    // sunlight through a thin crest, seen toward the sun: emerald
    if (h > 0.0 && L.z > 0.0) {
      float vh = sqrt(v.x * v.x + v.y * v.y), toward = (v.x * L.x + v.y * L.y) / ((vh > 0.0 ? vh : 1.0) * uS[SH_L].w);
      if (toward > 0.0) {
        float k2 = toward * toward, crest = min(1.0, h / uS[SH_FLG].z) * k2 * k2 * 0.55 * lit * min(1.0, L.z * 4.0) * exp(-uO[OH_LIQB].g * 1.5);
        c += uO[OH_LIQC].rgb * crest;
      }
    }
    // foam
    float direct = lit >= 1.0 ? 1.0 : lit > 0.28 ? (lit - 0.28) / 0.72 : 0.0;
    float foam = foamG(xy, foot, foot0, wfo, shoreF, surfV);
    // spray: the gale tears the crests' tops off and blows them downwind, a white speckle over the highest water (the card's look: by the wind past 15 m/s, never in a calm)
    if (lookOn()) {
      float Usp = mix(uS[SH_WIND2].y, STORM_U, gStorm), spK = smv((Usp - 15.0) / 10.0) * smv((h / max(uS[SH_FLG].z, 0.3) - 0.35) / 0.4);
      if (spK > 0.0) {
        vec2 wd2 = normalize(mix(uS[SH_WIND].xy + vec2(1e-4, 0.0), STORM_DIR, gStorm)), q2 = vec2(dot(xy, wd2) - uS[SH_TIME2].x * 6.0, dot(xy, vec2(-wd2.y, wd2.x)));
        float sp = smv((detailN(q2.x * 0.35 + 7.0, q2.y * 1.1 + 3.0) - 0.45) / 0.3) * (1.0 - smv((foot - 1.0) / 3.0)) + 0.35 * smv((foot - 1.0) / 3.0);
        foam = max(foam, min(1.0, spK * sp * 0.85));
      }
    }
    if (foam > 0.0) {
      float sk0 = lamG * 2.5 + 0.3, skyK = uS[SH_SKY].w * cl01(sk0), amb = 0.45 + 0.55 * direct;
      float sunF = lsSunSoft(lamG) * lit, fl2 = uO[OH_LIQC].w * 255.0 * ((0.3 * amb + 0.03) + sunF) + 0.12 * skyK * uS[SH_SKY].z * amb;
      c += (vec3(fl2 * 0.98, fl2, fl2 * 1.01) - c) * foam;
    }
    // the clouds' sheet between the eye and the water, seen from above it
    nearIz = 0.0;
    if (above && clouds && vc.z < 0.0) {
      float tc = (CLOUD_H - H) / vc.z;
      if (tc > 0.0 && tc < tf) {
        vec3 up2; vec2 uv2 = mapAtG(vc.x * tc, vc.y * tc, CLOUD_H, up2);
        float ab = cloudAt(uv2.x, uv2.y, up2, (tc / tf) * foot0 * (blockN > 1.0 ? blockN * 1.6 : 1.0), 5) * sheetK;
        if (ab > 0.0) {
          float shC = 0.03 + lsSunSoft(lamG);
          c += (CCc * shC - c) * ab;
          if (ab > 0.5) nearIz = 1.0 / tc;
        }
      }
    }
    nearC = c;
  }
  if (wFar > 0.0) {
    // ── the far sea: as the ball has it from orbit, no wave a pixel could show ──
    vec3 tm = toMap(u), wm = toMap(v), Lt = uS[SH_LT].xyz;
    vec2 fuv2 = texUVG(tm);
    bool fok;
    bool fsh;
    vec3 fc = nodeFar(cxy, fok, fsh);
    // the fine map's shelf, as the ball has it (the same GLSL: gpu-ocean-glsl.js hiShelf): the depth under the pixel at its own size sets HID, which seaFar takes the water's color from
    float hd = shelfDepth(tm, dist / (uS[SH_VIEW].z * Rm));
    // (and over the map's own shallows: the floor's patches show there at the pixel's size, which the nodes' four-cell blend smeared: docs/coast-blur)
    if (!fok || fsh || (hd >= 0.0 && hd < SHELF_M) || depthAt(fuv2.x, fuv2.y) < SHELF_M) fc = seaFar(tm, fuv2.x, fuv2.y, wm, Lt, foot0, 0.0);
    float a = 0.0;
    if (above && clouds) {
      a = cloudSheet(tm, fuv2.x, fuv2.y, wm, foot0 * (blockN > 1.0 ? blockN * 1.6 : 1.0)) * sheetK;
      if (a > 0.0) { float sh = 0.03 + lsSunSoft(lamG); fc += (CCc * sh - fc) * a; }
    }
    if (wFar >= 1.0 && a > 0.5 && above) izOver = 1.0 / max(1.0, tf - min(165000.0, CLOUD_H / mu) / length(vc));
    if (lookOn() && gStorm > 0.0) fc *= 1.0 - 0.35 * LK_STLIT * gStorm; // (the card's look: the far water under the towers darker, its glare hidden)
    farC = fc;
  }
  vec3 c = wFar >= 1.0 ? farC : wFar <= 0.0 ? nearC : nearC + (farC - nearC) * wFar;
  if (wFar < 1.0 && nearIz > 0.0) izOver = max(izOver, nearIz);
  // (the card's look: the haze thinned for the eye's weather (packSea), thickened again over Blackwater's water by its reach, toward the processor's murk and past it in the rain)
  float hzD = lookOn() && gStorm > 0.0 ? dist * (1.0 + (1.0 / max(uS[SH_LOOK3].w, 0.05) * LK_STHAZE - 1.0) * gStorm) : dist;
  return seaAir(c, hzD, v, u, max(0.0, q.z), mu, lamG);
}
`;

const OUT = `
vec4 colorOut(vec3 c) { return vec4(floor(clamp(c, 0.0, 255.0)) / 255.0, 1.0); }
`;

/** The mesh's fragment shader: a point of the water by the vertex shader's interpolation. */
export const SEA_FS_MESH = `${COMMON}${NODEREAD}${INIT}${PIXEL}${OUT}
in vec3 vQ;
in vec2 vU;
void main() {
  if (hoBall(ivec2(gl_FragCoord.xy))) discard; // (the handoff's band: the ball's pixel, as it is for the ground: handoff-fade.js)
  seaInit();
  gWindShift = vU;
  ivec2 P = ivec2(gl_FragCoord.xy);
  float iz = gl_FragCoord.w;
  if (iz <= zDecode(texelFetch(uBaseZ, P, 0))) discard;
  float F1 = uS[SH_VIEW].w, sc = uS[SH_VIEW].z / F1;
  vec2 cxy = gl_FragCoord.xy / sc;
  bool ok;
  vec4 nv = nodeSlow(cxy, ok);
  float over;
  vec3 c = seaPixel(vQ, nv, ok, cxy, 1.0, over);
  oColor = colorOut(c);
  if (over > 0.0) iz = max(iz, over);
  oDepth = zEncode(iz);
  gl_FragDepth = iz / (1.0 + iz);
}`;

/** The far sea's fragment shader: the mean sea's sphere under each pixel's ray, past the mesh. */
export const SEA_FS_FAR = `${COMMON}${NODEREAD}${INIT}${PIXEL}${OUT}
void main() {
  if (hoBall(ivec2(gl_FragCoord.xy))) discard; // (the handoff's band: the ball's pixel, as it is for the ground: handoff-fade.js)
  seaInit();
  ivec2 P = ivec2(gl_FragCoord.xy);
  float W = uS[SH_VIEW].x, Hh = uS[SH_VIEW].y, FOC = uS[SH_VIEW].z, F1 = uS[SH_VIEW].w, sc = FOC / F1;
  float dx = (gl_FragCoord.x - W / 2.0) / FOC, dy = -(gl_FragCoord.y - Hh / 2.0) / FOC;
  vec3 cf = uS[SH_CF].xyz, cr = uS[SH_CR].xyz, cu = uS[SH_CU].xyz;
  vec3 v0 = cf + cr * dx + cu * dy;
  float H = uS[SH_EYE].x, Rm = uS[SH_EYE].y;
  float a2 = dot(v0, v0), bq = v0.z * (Rm + H), cq = H * (2.0 * Rm + H), disc = bq * bq - a2 * cq;
  if (disc < 0.0 || bq >= 0.0) discard;
  float t = cq / (-bq + sqrt(disc));
  float iz = 1.0 / t;
  if (iz <= zDecode(texelFetch(uBaseZ, P, 0))) discard;
  vec3 q = vec3(v0.x * t, v0.y * t, H + v0.z * t);
  // (inside the mesh's square the mesh is the sea, its troughs lower than the mean sea this pass finds: left to it)
  if ((int(uS[SH_FLG].x + 0.5) & SF_WAVES) != 0 && uS[SH_GRID2].y > 0.5) {
    vec4 PL0 = uS[SH_PL0], PL1 = uS[SH_PL1];
    vec2 d = vec2(PL0.z * q.x + PL0.w * q.y, PL1.x * q.x + PL1.y * q.y);
    if (max(abs(d.x), abs(d.y)) < uS[SH_GRID2].x * 0.96) discard;
  }
  vec2 cxy = gl_FragCoord.xy / sc;
  bool ok;
  vec4 nv = nodeSlow(cxy, ok);
  float over;
  vec3 c = seaPixel(q, nv, ok, cxy, 1.0, over);
  oColor = colorOut(c);
  if (over > 0.0) iz = max(iz, over);
  oDepth = zEncode(iz);
  gl_FragDepth = iz / (1.0 + iz);
}`;

/** The nodes' fragment shader: sea-draw.js node(): each node's ray to the mean sea, the slow terms there (target 0), the far sea's color there (target 1, w: it was worked out). */
export const SEA_FS_NODES = `${COMMON}${INIT}
uniform sampler2D uNodeSh; // the volume's shade at each node (R32F, the shade pass's node mode)
void main() {
  seaInit();
  float i = floor(gl_FragCoord.x), j = floor(gl_FragCoord.y), F1 = uS[SH_VIEW].w;
  float dx = (4.0 * i - 160.0) / F1, dy = -(4.0 * j - 90.0) / F1;
  vec3 cf = uS[SH_CF].xyz, cr = uS[SH_CR].xyz, cu = uS[SH_CU].xyz;
  vec3 v0 = cf + cr * dx + cu * dy;
  float H = uS[SH_EYE].x, Rm = uS[SH_EYE].y;
  float a2 = dot(v0, v0), bq = v0.z * (Rm + H), cq = H * (2.0 * Rm + H), disc = bq * bq - a2 * cq;
  oColor = vec4(0.0); oDepth = vec4(0.0);
  if (disc < 0.0 || bq >= 0.0) return;
  float t = cq / (-bq + sqrt(disc)), vl = sqrt(a2);
  vec3 v = v0 / vl, q = vec3(v0.x * t, v0.y * t, H + v0.z * t);
  float ul = sqrt(q.x * q.x + q.y * q.y + (Rm + q.z) * (Rm + q.z));
  vec3 u = vec3(q.x, q.y, Rm + q.z) / ul;
  float mu = max(-dot(v, u), 0.0005), foot0 = (t * vl) / F1;
  vec2 fuv = vec2(uS[SH_PL1].z + uS[SH_DF].x * q.x + uS[SH_DF].y * q.y, uS[SH_PL1].w + uS[SH_DF].z * q.x + uS[SH_DF].w * q.y);
  // (the volume's shade at the node: the shade pass's node mode worked it out just before, the same function at the same point (SEA_FS_SHADEPX uNodeMode 1); only read where it is wanted,
  // the flags that make the shade pass draw it: Direct3D's compiler built the whole cloud stack into this program for it)
  oColor = nearClouds(q, t, v, u, mu, foot0, fuv, texelFetch(uNodeSh, ivec2(gl_FragCoord.xy), 0).r);
  vec3 tm = toMap(u), wm = toMap(v);
  vec2 f2 = texUVG(tm);
  float hd = shelfDepth(tm, (t * vl) / (uS[SH_VIEW].z * Rm));
  oDepth = vec4(seaFar(tm, f2.x, f2.y, wm, uS[SH_LT].xyz, foot0, 0.0), (hd >= 0.0 && hd < SHELF_M) || depthAt(f2.x, f2.y) < SHELF_M ? 2.0 : 1.0);
}`;

/**
 * The shade pass (docs/engine/d3d-shaders.md): the volume's shade on the water (shade3dAt) at each pixel the sea's pixel would work it out itself, where one of the four nodes round it misses the sea
 * (nodeSlow's ok false: a band under the horizon), into an R32F target of the picture's size the mesh and the far sea read. Worked out where any node of the 4 x 4 round the pixel misses (a margin:
 * never fewer pixels than the sea's pixel reads), at the far sea's point on the pixel's ray, as SEA_FS_FAR and seaPixel find it (the mesh's own point there is the wave's, a few meters off, under a
 * shade 700 m wide at least); a ray over the mean sea's horizon (a crest of the mesh there) at the horizon's distance. A program of its own: with the cloud stack in the sea's pixel, or in the nodes'
 * program beside the nodes' own work, Direct3D's compiler took far longer than for the stack alone.
 */
export const SEA_FS_SHADEPX = `${COMMON}${INIT}
// does node (i, j)'s ray meet the mean sea (as SEA_FS_NODES finds it)
bool nodeHits(float i, float j) {
  float F1 = uS[SH_VIEW].w, dx = (4.0 * i - 160.0) / F1, dy = -(4.0 * j - 90.0) / F1;
  vec3 v0 = uS[SH_CF].xyz + uS[SH_CR].xyz * dx + uS[SH_CU].xyz * dy;
  float H = uS[SH_EYE].x, Rm = uS[SH_EYE].y;
  float a2 = dot(v0, v0), bq = v0.z * (Rm + H), cq = H * (2.0 * Rm + H), disc = bq * bq - a2 * cq;
  return !(disc < 0.0 || bq >= 0.0);
}
uniform int uNodeMode; // 1: the shade at each node instead (a target of the nodes' size), for SEA_FS_NODES to read: the node's point and footprint as it finds them
void main() {
  seaInit();
  oDepth = vec4(0.0);
  // (each mode finds its point and footprint, then one call of shade3dAt: Direct3D's compiler builds a copy of the whole cloud stack at every call)
  vec3 q = vec3(0.0);
  float foot = 0.0;
  if (uNodeMode == 1) {
    float i = floor(gl_FragCoord.x), j = floor(gl_FragCoord.y), F1 = uS[SH_VIEW].w;
    float dx = (4.0 * i - 160.0) / F1, dy = -(4.0 * j - 90.0) / F1;
    vec3 cf = uS[SH_CF].xyz, cr = uS[SH_CR].xyz, cu = uS[SH_CU].xyz;
    vec3 v0 = cf + cr * dx + cu * dy;
    float H = uS[SH_EYE].x, Rm = uS[SH_EYE].y;
    float a2 = dot(v0, v0), bq = v0.z * (Rm + H), cq = H * (2.0 * Rm + H), disc = bq * bq - a2 * cq;
    oColor = vec4(1.0, 0.0, 0.0, 1.0);
    if (disc < 0.0 || bq >= 0.0) return;
    float t = cq / (-bq + sqrt(disc)), vl = sqrt(a2);
    q = vec3(v0.x * t, v0.y * t, H + v0.z * t); foot = (t * vl) / F1;
  } else {
    float W = uS[SH_VIEW].x, Hh = uS[SH_VIEW].y, FOC = uS[SH_VIEW].z, F1 = uS[SH_VIEW].w, sc = FOC / F1;
    vec2 cxy = gl_FragCoord.xy / sc;
    int i0 = clamp(int(floor(cxy.x / 4.0)), 0, NG_W - 2), j0 = clamp(int(floor(cxy.y / 4.0)), 0, NG_H - 2);
    bool need = false;
    for (int k = 0; k < 16; k++) {
      int ni = i0 - 1 + (k & 3), nj = j0 - 1 + (k >> 2);
      if (ni < 0 || nj < 0 || ni >= NG_W || nj >= NG_H) continue;
      if (!nodeHits(float(ni), float(nj))) { need = true; break; }
    }
    if (!need) discard;
    float dx = (gl_FragCoord.x - W / 2.0) / FOC, dy = -(gl_FragCoord.y - Hh / 2.0) / FOC;
    vec3 v0 = uS[SH_CF].xyz + uS[SH_CR].xyz * dx + uS[SH_CU].xyz * dy;
    float H = uS[SH_EYE].x, Rm = uS[SH_EYE].y;
    float a2 = dot(v0, v0), bq = v0.z * (Rm + H), cq = H * (2.0 * Rm + H), disc = bq * bq - a2 * cq;
    float t = disc < 0.0 || bq >= 0.0 ? sqrt(cq / a2) : cq / (-bq + sqrt(disc));
    q = vec3(v0.x * t, v0.y * t, H + v0.z * t);
    vec3 E = eyeP(), w0 = q - E;
    foot = length(w0) / uS[SH_VIEW].w;
  }
  oColor = vec4(shade3dAt(q, foot), 0.0, 0.0, 1.0);
}`;

/**
 * The clouds' sheet seen from under it, over the sky (sea-draw.js skyPixel and skyCorner): where nothing is drawn (the frame's depth is 0 and no sea went over it), the sheet's
 * underside where the pixel's ray climbs to it 2 km up, lit by the sky and the sun, through the haze between. The processor works it at the corners of blocks of two by two cells; the
 * card at every pixel.
 */
export const SEA_FS_SKY = `${COMMON}${INIT}
void main() {
  if (hoBall(ivec2(gl_FragCoord.xy))) discard; // (the handoff's band: the ball's pixel, as it is for the ground: handoff-fade.js)
  seaInit();
  ivec2 P = ivec2(gl_FragCoord.xy);
  if (zDecode(texelFetch(uBaseZ, P, 0)) != 0.0) discard;
  float W = uS[SH_VIEW].x, Hh = uS[SH_VIEW].y, FOC = uS[SH_VIEW].z, F1 = uS[SH_VIEW].w;
  float dx = (gl_FragCoord.x - W / 2.0) / FOC, dy = -(gl_FragCoord.y - Hh / 2.0) / FOC;
  vec3 v0 = uS[SH_CF].xyz + uS[SH_CR].xyz * dx + uS[SH_CU].xyz * dy;
  if (v0.z <= 0.004) discard;
  float H = uS[SH_EYE].x, Rm = uS[SH_EYE].y, curve = uS[SH_EYE].z;
  float hh = v0.x * v0.x + v0.y * v0.y, A = hh * curve, B = v0.z, Cq = H - CLOUD_H, disc = B * B - 4.0 * A * Cq;
  if (disc < 0.0) discard;
  float tc = (2.0 * -Cq) / (B + sqrt(disc));
  if (!(tc > 0.0)) discard;
  float cx = v0.x * tc, cy = v0.y * tc, rc = sqrt(cx * cx + cy * cy);
  if (rc > 250000.0) discard;
  vec3 l = uS[SH_UT].xyz * (Rm + CLOUD_H) + uS[SH_ET].xyz * cx + uS[SH_NT].xyz * cy;
  l /= length(l);
  vec2 fuv = rc < S_FAR_M ? vec2(uS[SH_PL1].z + uS[SH_DF].x * cx + uS[SH_DF].y * cy, uS[SH_PL1].w + uS[SH_DF].z * cx + uS[SH_DF].w * cy) : texUVG(l);
  float vl = sqrt(hh + v0.z * v0.z), dist = tc * vl, el = v0.z / vl;
  float a = cloudAt(fuv.x, fuv.y, l, ((dist / F1) * 3.0) / max(0.05, el), 5) * uS[SH_SKY2].w;
  if (a <= 0.004) discard;
  vec3 L = uS[SH_L].xyz;
  float sunU = lsSunSoft(L.z), toSun = dot(v0, L) / vl, side = pow(1.0 - el, 4.0), ts = toSun > 0.0 ? pow(toSun, 8.0) : 0.0;
  float shade = 0.06 + 0.3 * uS[SH_SKY2].x + sunU * (0.42 * (1.0 - 0.45 * a) + 0.3 * side + 0.5 * ts * (1.0 - a));
  float T = exp(-hazeTauG(uS[SH_SKY2].z, dist, H, CLOUD_H)), a2 = a * T;
  vec4 base = texelFetch(uBase, P, 0);
  vec3 col = floor(base.rgb * 255.0 + 0.5);
  col += (uS[SH_CCOL].xyz * shade - col) * a2;
  oColor = vec4(floor(clamp(col, 0.0, 255.0)) / 255.0, base.a);
  oDepth = zEncode(a > 0.5 ? 1.0 / max(1.0, dist) : 0.0);
  gl_FragDepth = 1e-12;
}`;

/**
 * The clouds' sheet seen from above it, over everything the frame holds (the land the mesh drew, the sea, the ships behind it): one full-screen pass after the sea and the sky, the layer the ball's sheet
 * (gpu-ocean-glsl.js cloudSheet) continues below the handoff. Each pixel's ray meets the sphere 2 km over the mean sea (exact, not the ball's flat parallax: the two agree to the first order), the cloud
 * there is `cloudAt` (the world's map, the cumulus, Blackwater's storm: the library's one function) at the pixel's own footprint, so the sheet gains detail as the eye comes down, and it is lit and hazed as
 * the ball lights and hazes it (the star's soft sun at the sheet's point, the silver lining from high up, then the air between by the sea's own seaAir: from high up the ball's column, lower the
 * processor's path to the sheet), thinning to nothing as the eye comes up to the deck (sheetK). uMode 0: the color, blended onto the frame (alpha: the cloud's cover), depth-tested against it;
 * uMode 1: the depth alone where the sheet is past half opaque (what is behind it is hidden for what is drawn after). The eye under the deck is SEA_FS_SKY's.
 */
export const SEA_FS_TOP = `${COMMON}${INIT}
uniform int uMode;
void main() {
  if (hoBall(ivec2(gl_FragCoord.xy))) discard; // (the handoff's band: the ball's pixel, as it is for the ground: handoff-fade.js)
  seaInit();
  float W = uS[SH_VIEW].x, Hh = uS[SH_VIEW].y, FOC = uS[SH_VIEW].z;
  float dx = (gl_FragCoord.x - W / 2.0) / FOC, dy = -(gl_FragCoord.y - Hh / 2.0) / FOC;
  vec3 v0 = uS[SH_CF].xyz + uS[SH_CR].xyz * dx + uS[SH_CU].xyz * dy;
  float H = uS[SH_EYE].x, Rm = uS[SH_EYE].y;
  float a2 = dot(v0, v0), bq = v0.z * (Rm + H), cq = (H - CLOUD_H) * (2.0 * Rm + H + CLOUD_H), disc = bq * bq - a2 * cq;
  if (disc < 0.0 || bq >= 0.0 || cq <= 0.0) discard;
  float t = cq / (-bq + sqrt(disc));
  vec3 q = vec3(v0.x * t, v0.y * t, H + v0.z * t);
  float rc = sqrt(q.x * q.x + q.y * q.y), vl = sqrt(a2), dist = t * vl;
  vec3 up = vec3(q.x, q.y, Rm + q.z);
  up /= length(up);
  vec3 v = v0 / vl, tm = toMap(up);
  vec2 fuv = rc < S_FAR_M ? vec2(uS[SH_PL1].z + uS[SH_DF].x * q.x + uS[SH_DF].y * q.y, uS[SH_PL1].w + uS[SH_DF].z * q.x + uS[SH_DF].w * q.y) : texUVG(tm);
  float a = cloudAt(fuv.x, fuv.y, tm, dist / FOC, 5) * uS[SH_SKY2].w;
  if (a <= 0.004) discard;
  float iz = 1.0 / t;
  gl_FragDepth = iz / (1.0 + iz); // (the sheet's own depth in both draws: the test is against what the frame holds, and a path that leaves it unwritten leaves it undefined)
  if (uMode == 1) {
    if (a <= 0.5) discard;
    oColor = vec4(0.0);
    oDepth = zEncode(iz);
    return;
  }
  vec3 L = uS[SH_L].xyz;
  float lamG = dot(L, up), mu = max(-dot(v, up), 0.0005);
  float sh = 0.03 + lsSunSoft(lamG) + fsSilver(dot(v, L), lamG) * uS[SH_FLG].y;
  vec3 c = seaAir(uS[SH_CCOL].xyz * sh, dist, v, up, CLOUD_H, mu, lamG);
  oColor = vec4(floor(clamp(c, 0.0, 255.0)) / 255.0, a);
  oDepth = vec4(0.0);
}`;

/**
 * Blackwater's towers, its rain and its lightning, along each pixel's ray (stage 3b, job 3; sea-draw.js stormPixel's march, kept, with the card's own rain and bolt on it). One full-screen pass in
 * two draws over the frame the sea and the sky left:
 *   uMode 0  the color, blended onto the frame (alpha: how much of it): the rain's veil (curtains of shafts hanging under the cloud's base, drifting with the wind, the denser the longer the ray is in them,
 *            each lit by the flash), the tower the ray enters (dark in its body, bright at its sunward tops, lit from inside by a stroke), the haze between, and the bolt (a jagged column from the base to the
 *            water, a cell wide);
 *   uMode 1  the tower's depth alone, where it hides what is behind it (the processor's: past half opaque), by the same hit.
 * A pixel's surface is what the frame already holds there (the ground, a ship) or the mean sea where its ray meets it: nothing past it is drawn.
 */
export const SEA_FS_STORM = `${COMMON}${INIT}
uniform int uMode;
const float TW_BASE = ${f(STORM_SHAPE.base)}, TW_TOP = ${f(STORM_SHAPE.top)}, TW_AX = ${f(STORM_SHAPE.ax)}, TW_AY = ${f(STORM_SHAPE.ay)};
const float RAIN_CELL = ${f(STORM_LOOK.rainCell)}, RAIN_TOP = ${f(STORM_LOOK.rainTop)}, RAIN_SLANT = ${f(STORM_LOOK.drift)};
float twTop(vec2 p) { return TW_BASE + (TW_TOP - TW_BASE) * (0.55 + 0.45 * stormAt(p.x * 1.25, p.y * 1.25)) * (0.82 + 0.36 * detailN(p.x / 3100.0 + 17.9, p.y / 3100.0 + 61.3)); }
// whether a track point (the storm's frame, height z) is inside a tower: its cloud there (0 outside). The wall's threshold moves with the height (the oceans rework: a tower was its footprint stood
// straight up, so the sky between two read as a hard-sided column of light), and the base is ragged
float twEdge(vec2 p, float z) { return 0.04 + 0.16 * detailN(p.x / 1700.0 + z / 650.0 + 3.1, p.y / 1700.0 - z / 900.0 + 8.7); }
float twInside(vec2 p, float z) {
  float c = stormAt(p.x, p.y), base = TW_BASE * (0.72 + 0.16 * detailN(p.x / 900.0 + 41.0, p.y / 900.0 + 7.0));
  return c > twEdge(p, z) && z > base && z < twTop(p) ? c : 0.0;
}
// the rain's shafts at a point under the base: curtains a few hundred meters wide that lean downwind and drift (0..1)
// (ds: the march's step there, m: where it spans the curtains' cells their noise is taken at its mean (the oceans rework: undersampled, the curtains far off aliased into a stair-stepped band over the horizon))
float rainAt(vec2 p, float z, float ds) {
  vec2 q = (p + STORM_DIR * (z * RAIN_SLANT)) / RAIN_CELL;
  vec4 d = uS[SH_RAIN]; // (the curtains' drift downwind in noise cells, one for each octave: card-time.js rainOffsets)
  float k1 = 1.0 - smv((ds / RAIN_CELL - 0.35) / 0.9), k2 = 1.0 - smv((3.1 * ds / RAIN_CELL - 0.35) / 0.9);
  float n = 0.5 + 0.62 * (detailN(q.x + d.x + 71.0, q.y + d.y + 9.0) - 0.5) * k1 + 0.38 * (detailN(q.x * 3.1 + d.z + 5.0, q.y * 3.1 + d.w + 40.0) - 0.5) * k2;
  return smv((n - 0.5 + 0.12 * (1.0 - k1)) / 0.28);
}
// the bolt's lateral jag at a height (m): two octaves of the stroke's own noise
float boltJag(float z, float n) { return (detailN(z / 120.0 + n * 3.7, n * 1.3 + 0.5) - 0.5) * 260.0 + (detailN(z / 33.0 + n * 7.1, n * 2.9 + 3.5) - 0.5) * 70.0; }
void main() {
  if (hoBall(ivec2(gl_FragCoord.xy))) discard; // (the handoff's band: the ball's pixel, as it is for the ground: handoff-fade.js)
  seaInit();
  ivec2 P = ivec2(gl_FragCoord.xy);
  float W = uS[SH_VIEW].x, Hh = uS[SH_VIEW].y, FOC = uS[SH_VIEW].z, F1 = uS[SH_VIEW].w;
  float dx = (gl_FragCoord.x - W / 2.0) / FOC, dy = -(gl_FragCoord.y - Hh / 2.0) / FOC;
  vec3 v0 = uS[SH_CF].xyz + uS[SH_CR].xyz * dx + uS[SH_CU].xyz * dy;
  float vh = length(v0.xy);
  if (vh < 1e-6) discard;
  float H = uS[SH_EYE].x, Rm = uS[SH_EYE].y, curve = uS[SH_EYE].z;
  vec4 S0 = uS[SH_STORM], S1 = uS[SH_STORM2], S2 = uS[SH_STORM3];
  // the surface: what the frame holds here, or the mean sea the ray meets
  float tS = 1e9, zb = zDecode(texelFetch(uBaseZ, P, 0));
  if (zb > 0.0) tS = 1.0 / zb;
  { float a2 = dot(v0, v0), bq = v0.z * (Rm + H), cq = H * (2.0 * Rm + H), disc = bq * bq - a2 * cq; if (disc >= 0.0 && bq < 0.0) tS = min(tS, cq / (-bq + sqrt(disc))); }
  float sMax = tS * vh;
  vec2 u = v0.xy / vh, ce = S0.zw, cn = S1.xy;
  float tanE = v0.z / vh, flash = S1.z;
  vec2 o = -S0.xy, e = vec2(dot(o, ce), dot(o, cn)), dd = vec2(dot(u, ce), dot(u, cn));
  // the ray's reach through the storm's ellipse, a little wider than its core for its ragged edge
  float ax = TW_AX * 1.35, ay = TW_AY * 1.35, qa = dd.x * dd.x / (ax * ax) + dd.y * dd.y / (ay * ay), qb = 2.0 * (e.x * dd.x / (ax * ax) + e.y * dd.y / (ay * ay)), qc = e.x * e.x / (ax * ax) + e.y * e.y / (ay * ay) - 1.0, dsc = qb * qb - 4.0 * qa * qc;
  float s0 = 0.0, s1 = -1.0;
  if (dsc > 0.0) { s0 = max(0.0, (-qb - sqrt(dsc)) / (2.0 * qa)); s1 = min((-qb + sqrt(dsc)) / (2.0 * qa), sMax); }
  vec3 CC = uS[SH_CCOL].xyz, L = uS[SH_L].xyz;
  float skyK = uS[SH_SKY2].x, beta = uS[SH_SKY2].z, sunU = lsSunSoft(L.z);
  // ── the march: the rain by the way, the first tower's edge ──
  float tau = 0.0, rainLit = 0.0, rainS = 0.0, sHit = -1.0, cHit = 0.0, s = max(s0, 25.0), sPrev = s;
  s += max(25.0, 0.045 * s) * h21(gl_FragCoord.x * 1.37, gl_FragCoord.y * 2.11); // (a fixed jitter of the march's start: what is left of the steps shows as a fine dither, not stairs)
  if (s1 > s) {
    for (int i = 0; i < 200; i++) {
      if (s > s1) break;
      vec2 pw = e + dd * s;
      float z = H + s * tanE - s * s * curve;
      float c = twInside(pw, z);
      if (c > 0.0) { sHit = s; cHit = c; break; }
      if (uMode == 0 && z > 0.0 && z < TW_BASE * RAIN_TOP) {
        float cv = stormAt(pw.x, pw.y);
        if (cv > 0.25) {
          float ds = max(25.0, 0.045 * s), dn = rainAt(pw, z, ds) * smv((cv - 0.25) / 0.5) * (1.0 - 0.55 * z / (TW_BASE * RAIN_TOP));
          tau += 0.0014 * dn * ds;
          rainLit += dn * ds; rainS += dn * ds * s;
        }
      }
      sPrev = s;
      s += max(25.0, 0.045 * s);
    }
  }
  float sTow = -1.0, edge = 0.0, zT = 0.0, up = 0.0, cT = 0.0;
  vec3 towC = vec3(0.0);
  if (sHit > 0.0) {
    // close in on the edge, so neighboring rays find the same one (no stripes)
    float lo = sPrev, hi = sHit;
    for (int q = 0; q < 6; q++) { float m = 0.5 * (lo + hi); if (twInside(e + dd * m, H + m * tanE - m * m * curve) > 0.0) hi = m; else lo = m; }
    float sh = hi;
    vec2 pw = e + dd * sh;
    zT = H + sh * tanE - sh * sh * curve;
    float top = twTop(pw);
    cT = stormAt(pw.x, pw.y);
    for (int q = 1; q <= 4; q++) { float cq = twInside(e + dd * (sh + float(q) * 600.0), H + (sh + float(q) * 600.0) * tanE - (sh + float(q) * 600.0) * (sh + float(q) * 600.0) * curve); if (cq > cT) cT = cq; }
    up = clamp((zT - TW_BASE) / (top - TW_BASE), 0.0, 1.0);
    float lightK = 0.16 + 0.1 * skyK + sunU * (0.85 * up * sqrt(up) + 0.2 * max(0.0, -dot(u, L.xy)) * up);
    edge = smv((cT - twEdge(pw, zT)) / 0.4) * min(1.0, (top - zT) / 400.0 + 0.15) * smv((zT - TW_BASE * 0.7) / 260.0); // (soft at the walls and the base: by how thick the cloud the ray goes into is, on a gentler ramp)
    towC = CC * vec3(lightK * 0.9, lightK * 0.94, lightK);
    // a stroke lights the cloud from inside: the nearer the bolt, the more, the thick body glowing most
    if (flash > 0.01) {
      float db = length(u * sh - S2.xy), att = 0.3 + 0.7 / (1.0 + (db / 3200.0) * (db / 3200.0));
      towC += FLASH_C * (flash * att * 255.0 * (0.25 + 0.55 * min(1.0, cT)) * (0.6 + 0.4 * (1.0 - up)));
    }
    sTow = sh;
  }
  float distT = sTow * sqrt(1.0 + tanE * tanE), Tt = sTow > 0.0 ? exp(-hazeTauG(beta, distT, H, zT)) : 0.0, aT = edge * Tt;
  if (uMode == 1) {
    if (!(sTow > 0.0 && edge > 0.5)) discard;
    float tt = sTow / vh;
    if (tt >= tS) discard;
    float iz = 1.0 / tt;
    oColor = vec4(0.0);
    oDepth = zEncode(iz);
    gl_FragDepth = iz / (1.0 + iz);
    return;
  }
  if (sTow > 0.0 && sTow / vh >= tS) { aT = 0.0; }
  // ── the veil: the rain along the ray up to the tower (or the end of the track) ──
  // (the curtains are seen through the air between: the haze at their mean distance along the ray, and the height they hang at)
  float rainD = rainLit > 0.0 ? (rainS / rainLit) * sqrt(1.0 + tanE * tanE) : 0.0;
  float aR = min(0.82, 1.0 - exp(-tau)) * (rainLit > 0.0 ? exp(-hazeTauG(beta, rainD, H, 300.0)) : 1.0);
  vec3 rainC = CC * (0.11 + 0.2 * skyK + sunU * 0.1);
  if (aR > 0.0 && flash > 0.01) rainC += FLASH_C * (flash * 255.0 * 0.55);
  // ── the bolt: a column from the base to the water at the stroke's foot ──
  float aB = 0.0, glow = 0.0;
  if (flash > 0.18) {
    float sStar = dot(S2.xy, u);
    if (sStar > 5.0 && sStar < sMax && (sTow < 0.0 || sStar < sTow)) {
      float zS = H + sStar * tanE - sStar * sStar * curve;
      if (zS > 0.0 && zS < TW_BASE * 0.84) {
        vec2 perp = vec2(-u.y, u.x);
        float sd = dot(S2.xy - sStar * u, perp) - boltJag(zS, S2.z), wM = 1.0 * sStar * sqrt(1.0 + tanE * tanE) / F1, ad = abs(sd);
        aB = (1.0 - smv((ad / wM - 0.45) / 0.55)) * smv((flash - 0.18) / 0.3) * smv((TW_BASE * 0.84 - zS) / 120.0);
        glow = flash * 0.32 * exp(-ad / (wM * 7.0)) * (1.0 - aB);
      }
    }
  }
  // the layers, far to near: the tower, then the veil over it, then the bolt (the veil is in front of the tower; the bolt is drawn in front of both, a bolt behind a tower is not drawn)
  float aTv = aT * (1.0 - aR), a = aR + aTv;
  vec3 col = a > 0.0 ? (rainC * aR + towC * aTv) / a : vec3(0.0);
  vec3 boltC = vec3(238.0, 244.0, 255.0);
  col = (col * a * (1.0 - aB) + boltC * aB + FLASH_C * 255.0 * glow * 0.5) ;
  float aa = a * (1.0 - aB) + aB + glow;
  aa = min(aa, 1.0);
  if (aa <= 0.003) discard;
  col /= aa;
  oColor = vec4(floor(clamp(col, 0.0, 255.0)) / 255.0, aa);
  oDepth = vec4(0.0);
}`;
