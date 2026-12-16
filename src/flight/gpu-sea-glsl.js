// The near sea on the graphics card (GLSL ES 3.00, WebGL2): sea-draw.js SeaPass's water as a mesh drawn into the one GPU frame (gpu-sea.js says what and why). Programs:
//   SEA_VS + SEA_FS_MESH   the water near the eye: a clipmap of rings made from the vertex's index alone (no buffers), the waves of the swell's trains and the wind's grids
//                          evaluated in the vertex shader at the vertex's cell, the pixel shaded in the fragment shader from the same waves at the pixel's own size
//   TRI_VS + SEA_FS_FAR    the sea past the mesh, one full-screen triangle: the mean sea's sphere found for each pixel, shaded as the ball from orbit is (the far ocean's shader)
//   TRI_VS + SEA_FS_NODES  the slow terms, at a grid of nodes every four cells of the 320 x 180 picture (sea-draw.js fromNodes): two small float textures the pixels blend between
// Every wave and every light function is the processor's, in the same steps; the shared library is gpu-ocean-glsl.js's (the clouds, the water's color, seaLight's pieces, the haze),
// every constant made from the numbers the processor reads. Depth is the raster's own (1/z in meters, the same encoding every pass of the frame writes: frame.js).
import { OCEAN_LIB } from './gpu-ocean-glsl.js';
import { SEA_LAMP } from './lighting.js';
import { SH, AN, AN_STRIDE, SEA_VEC4, SFLAG, GRID, NODES, MAX_TRAINS, MAX_ANCHORS } from './gpu-sea.js';
import { FAR_M } from './sea-draw.js';
import { NEAR } from '../walk/raster.js';
import { WATER } from './sea.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
const DEFS = [
  ...Object.entries(SH).filter(([k]) => k !== 'N').map(([k, v]) => `#define SH_${k} ${v}`),
  ...Object.entries(AN).map(([k, v]) => `#define AN_${k} ${v}`), `#define ANS ${AN_STRIDE}`, `#define MAXA ${MAX_ANCHORS}`,
  `#define SEA_N ${SEA_VEC4}`, `#define MAXTR ${MAX_TRAINS}`,
  ...Object.entries(SFLAG).map(([k, v]) => `#define SF_${k} ${v}`),
  `#define S_FAR_M ${f(FAR_M)}`, `#define S_FOOT_NEAR ${f(GRID.footNear)}`, `#define S_FOOT_FAR ${f(GRID.footFar)}`, `#define S_NEAR ${f(NEAR)}`,
  `#define NG_W ${NODES.w}`, `#define NG_H ${NODES.h}`, `#define MAXLAMP ${SEA_LAMP.max}`,
  `#define S_FOAMA ${f(WATER.foamA)}`, `#define S_CREST_T ${f(Math.exp(-WATER.Kd[1] * 1.5))}`,
  `const vec3 S_LAMP_TINT = vec3(${SEA_LAMP.tint.map(f).join(', ')});`, `#define S_LAMP_K ${f(SEA_LAMP.k)}`, `#define S_LAMP_FACE ${f(SEA_LAMP.face)}`,
  `#define S_CONE_O ${f(SEA_LAMP.cone[0])}`, `#define S_CONE_I ${f(SEA_LAMP.cone[1])}`,
].join('\n');

/** The waves, shared by the vertex and the fragment shaders: the block, the wind's grids (one layer a patch's grid), the swell's trains, the fade the processor's grids give them. */
const WAVES = `
${DEFS}
const float S_TAU = 6.283185307179586;
layout(std140) uniform Sea { vec4 uS[SEA_N]; };
uniform highp sampler2DArray uWA;   // the wind grids' mips, layer 2 k + c: RGBA32F, h, dh/dx, dh/dy, foam
uniform highp sampler2DArray uWV;   // the same layers' slopes' hidden variance, R32F
float smv(float t) { t = clamp(t, 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
// sea.js trainFade: none under four texels a wave, all of it from eight
float trainFadeG(float r) { return r <= 4.0 ? 0.0 : r >= 8.0 ? 1.0 : ((r - 4.0) / 4.0) * ((r - 4.0) / 4.0) * (3.0 - (2.0 * (r - 4.0)) / 4.0); }
vec4 anA(int k, int j) { return uS[SH_AN + k * ANS + j]; }
// a patch's weight at a plane point d (m from the plane's origin): the corner weights' bilinear over the coarsest grid's span, held at its edge (sea-field.js windAt)
float anW(int k, vec2 d) {
  vec4 w = anA(k, AN_W), p = anA(k, AN_P);
  float u = clamp((d.x + p.x) * p.z, 0.0, 1.0), v = clamp((d.y + p.y) * p.z, 0.0, 1.0);
  return (w.x * (1.0 - u) + w.y * u) * (1.0 - v) + (w.z * (1.0 - u) + w.w * u) * v;
}
// one patch's trains, moved onto the eye's plane, at a plane point d, read at a texel s: [h, slope east, slope north], unweighted
vec3 sTrainsK(int k, vec2 d, float s) {
  int n = int(anA(k, AN_P).w + 0.5);
  vec3 r = vec3(0.0);
  for (int i = 0; i < MAXTR; i++) {
    if (i >= n) break;
    vec4 A = anA(k, AN_TR + 2 * i), B = anA(k, AN_TR + 2 * i + 1);
    float w = trainFadeG(B.y / s);
    if (w <= 0.0) continue;
    float p = A.x * d.x + A.y * d.y + A.w, a = A.z * w, c = cos(p);
    r += vec3(a * sin(p), a * A.x * c, a * A.y * c);
  }
  return r;
}
// the swell at a plane point: the patches' trains weighted where the processor has grids (2 m texels to 96 m, 8 m to 480 m: eased where they step), the eye's own patch's alone, unweighted, past them
// at the pixel's half; cellFloor: the vertex's cell, under which no wave is held
vec3 sSwellAt(vec2 d, float foot, float cellFloor) {
  float dist = max(abs(d.x), abs(d.y)), a = smv((dist - 96.0) / 32.0), b = smv((dist - 480.0) / 32.0);
  float sN = max(2.0 + 6.0 * a, cellFloor), sF = max(max(foot * 0.5, 0.01), cellFloor);
  int K = int(uS[SH_GRID2].z + 0.5), a0 = int(uS[SH_GRID2].w + 0.5);
  vec3 r = vec3(0.0);
  if (b < 1.0) {
    for (int k = 0; k < MAXA; k++) { if (k >= K) break; r += sTrainsK(k, d, sN) * (anW(k, d) * (1.0 - b)); }
  }
  if (b > 0.0) r += sTrainsK(a0, d, sF) * b;
  return r;
}
// one patch's wind grid (cascade ci) at a plane point d: the processor's windAt for one grid: its mips blended as the pixel's foot says, adding h, the slopes, the hidden variance and the foam
void sWindC(int k, int ci, vec2 d, float foot, inout float h, inout float sx, inout float sy, inout float vv, inout float fo) {
  vec4 a = anA(k, ci == 0 ? AN_C0 : AN_C1), b = anA(k, ci == 0 ? AN_C0B : AN_C1B), M = anA(k, AN_M);
  float texel = a.w;
  vec2 c = vec2(a.x + M.x * d.x + M.z * d.y, a.y + M.y * d.x + M.w * d.y);
  int layer = k * 2 + ci, nm = int(b.y + 0.5) - 1, N0 = int(b.x + 0.5);
  float lod = foot > texel ? log2(foot / texel) : 0.0;
  if (lod >= float(nm - 1)) {
    vec4 T = texelFetch(uWA, ivec3(0, 0, layer), nm);
    float V = texelFetch(uWV, ivec3(0, 0, layer), nm).r;
    vv += V + T.y * T.y + T.z * T.z; fo += T.w;
    return;
  }
  int m0 = int(lod);
  float fr = lod - float(m0);
  for (int q = 0; q < 2; q++) {
    float wq = q == 1 ? fr : 1.0 - fr;
    if (wq < 0.004) continue;
    int mi = min(m0 + q, nm);
    int n = N0 >> mi;
    float mtexel = texel * float(1 << mi), off = 0.5 - 0.5 / float(1 << mi);
    float fx = c.x / mtexel - off, fy = c.y / mtexel - off;
    float flx = floor(fx), fly = floor(fy);
    int ix = int(flx), iy = int(fly), msk = n - 1;
    float u = fx - flx, v = fy - fly;
    int c0 = ix & msk, c1 = (ix + 1) & msk, r0 = iy & msk, r1 = (iy + 1) & msk;
    float w00 = (1.0 - u) * (1.0 - v) * wq, w10 = u * (1.0 - v) * wq, w01 = (1.0 - u) * v * wq, w11 = u * v * wq;
    vec4 s = texelFetch(uWA, ivec3(c0, r0, layer), mi) * w00 + texelFetch(uWA, ivec3(c1, r0, layer), mi) * w10 + texelFetch(uWA, ivec3(c0, r1, layer), mi) * w01 + texelFetch(uWA, ivec3(c1, r1, layer), mi) * w11;
    h += s.x; sx += s.y; sy += s.z; fo += s.w;
    vv += texelFetch(uWV, ivec3(c0, r0, layer), mi).r * w00 + texelFetch(uWV, ivec3(c1, r0, layer), mi).r * w10 + texelFetch(uWV, ivec3(c0, r1, layer), mi).r * w01 + texelFetch(uWV, ivec3(c1, r1, layer), mi).r * w11;
  }
}
// the wind's sea at a plane point: every patch's two grids, weighted (windAt): h, the slopes on the eye's plane, the variance the pixel can't show, the foam, the weights' sum
void sWindAll(vec2 d, float foot, out float h, out float sx, out float sy, out float vv, out float fo, out float wsum) {
  h = 0.0; sx = 0.0; sy = 0.0; vv = 0.0; fo = 0.0; wsum = 0.0;
  int K = int(uS[SH_GRID2].z + 0.5);
  for (int k = 0; k < MAXA; k++) {
    if (k >= K) break;
    float w = anW(k, d);
    if (w <= 1e-4) continue;
    float ah = 0.0, asx = 0.0, asy = 0.0, avv = 0.0, afo = 0.0;
    sWindC(k, 0, d, foot, ah, asx, asy, avv, afo); sWindC(k, 1, d, foot, ah, asx, asy, avv, afo);
    vec4 M = anA(k, AN_M);
    h += w * ah; sx += w * (M.x * asx + M.y * asy); sy += w * (M.z * asx + M.w * asy);
    fo = max(fo, w * afo); vv += w * w * (avv + anA(k, AN_C0B).z); wsum += w;
  }
}
`;

/** The mesh's vertex shader: a vertex's cell of its level from gl_VertexID and gl_InstanceID, its height from the waves at its cell's size, geomorphed toward the next level at its edge. */
export const SEA_VS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
${WAVES}
out vec3 vQ;         // the point in the eye's frame: m east, north, up from the point under the eye's own tangent plane
// the swell and the wind's grids at a plane point, at a texel (the vertex's cell, eased as the processor's grids are)
float sHeight(vec2 d, float cell, float foot) {
  float wh, a, b, c, e, ws;
  sWindAll(d, cell, wh, a, b, c, e, ws);
  return sSwellAt(d, foot, cell).x + wh;
}
vec2 sSnap(int l) {
  // the level's lattice origin in plane meters from the eye's: packed two to a vec4 after the block's end
  vec4 v = uS[SH_SNAP + (l >> 1)];
  return (l & 1) == 1 ? v.zw : v.xy;
}
void main() {
  int G = int(uS[SH_GRID].w + 0.5);
  int level = gl_InstanceID, quad = gl_VertexID / 6, cn = gl_VertexID - quad * 6;
  int ci = quad % G, cj = quad / G;
  int ox = (cn == 1 || cn == 3 || cn == 4) ? 1 : 0, oy = (cn == 2 || cn == 4 || cn == 5) ? 1 : 0;
  float cell = uS[SH_GRID].z * exp2(float(level));
  vec2 org = sSnap(level);
  int i = ci + ox, j = cj + oy;
  float half_ = float(G / 2);
  vec2 d = org + vec2(float(i) - half_, float(j) - half_) * cell;
  // (the next finer level's quads are left to it: a quad whose middle is inside the finer level's square is collapsed)
  bool hole = false;
  if (level > 0) {
    float c1 = cell * 0.5;
    vec2 o1 = sSnap(level - 1), mid = org + (vec2(float(ci), float(cj)) + 0.5 - half_) * cell;
    hole = abs(mid.x - o1.x) < half_ * c1 && abs(mid.y - o1.y) < half_ * c1;
  }
  float levels = uS[SH_GRID2].y;
  // (the geomorph: at the outer quarter of a level its odd vertices move onto the next level's lines, so the two meet without a crack)
  float edge = max(abs(float(i) - half_), abs(float(j) - half_)) / half_, morph = level < int(levels + 0.5) - 1 ? smv((edge - 0.75) / 0.25) : 0.0;
  float ce = cell * (1.0 + morph), foot = ce * 2.0;
  float h = sHeight(d, ce, foot);
  if (morph > 0.0) {
    bool oi = (i & 1) == 1, oj = (j & 1) == 1;
    if (oi || oj) {
      vec2 di = vec2(cell, 0.0), dj = vec2(0.0, cell);
      float hm;
      if (oi && !oj) hm = 0.5 * (sHeight(d - di, ce, foot) + sHeight(d + di, ce, foot));
      else if (oj && !oi) hm = 0.5 * (sHeight(d - dj, ce, foot) + sHeight(d + dj, ce, foot));
      else hm = 0.25 * (sHeight(d - di - dj, ce, foot) + sHeight(d + di - dj, ce, foot) + sHeight(d - di + dj, ce, foot) + sHeight(d + di + dj, ce, foot));
      h += (hm - h) * morph;
    }
  }
  vec4 inv = uS[SH_INV];
  vec2 q = vec2(inv.x * d.x + inv.y * d.y, inv.z * d.x + inv.w * d.y);
  float curve = uS[SH_EYE].z;
  vec3 P = vec3(q, h - (q.x * q.x + q.y * q.y) * curve);
  vQ = P;
  if (hole) { gl_Position = vec4(0.0, 0.0, -2.0, 1.0); return; }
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
const COMMON = `${OCEAN_LIB}
${WAVES}
uniform sampler2D uNodeS;   // the near sea's slow terms at the nodes: lit, mir, wind, mottle (w: 1 where the node's ray meets the sea)
uniform sampler2D uNodeF;   // the far sea's color at the nodes (w: 1 where it was worked out)

vec3 eyeP() { return vec3(0.0, 0.0, uS[SH_EYE].x); }
float slantG(float mu) { return pow(max(0.02, min(mu, 1.0)), 0.7); }
float coxMunkG(float U) { return COX.x + COX.y * U; }
float whitecapCoverG(float U) { return min(1.0, 3.84e-6 * pow(U, 3.41)); }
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

// sea-draw.js nearClouds: [lit, the sheet's reflection, 0, the far wind, the mottle], from the point (q) on the mean sea (or the surface's), t the forward distance
vec4 nearClouds(vec3 q, float t, vec3 v, vec3 u, float mu, float foot0, vec2 fuv) {
  vec3 L = uS[SH_L].xyz;
  float H = uS[SH_EYE].x, sheetK = uS[SH_SKY2].w;
  int fl = int(uS[SH_FLG].x + 0.5);
  float cl0 = (FLAGS & CLOUDS) != 0 ? cloudCover(fuv.x + OFF, fuv.y, 1e9, 5) : 0.0;
  float Uf = beltWind(asin(sinLat(u)), SEAK) * (uO[14].w > 0.5 ? 1.0 + cl0 : 1.0);
  float mot = waterMottle(fuv.x, fuv.y, foot0);
  if ((fl & SF_CLOUDS) == 0) return vec4(1.0, 0.0, Uf, mot);
  float lit = 1.0, mir = 0.0;
  if (L.z > 0.02) {
    float s = min(CLOUD_H / L.z, 165000.0);
    vec3 up2; vec2 uv2 = mapAtG(q.x + L.x * s, q.y + L.y * s, CLOUD_H, up2);
    lit = 1.0 - 0.72 * cloudAt(uv2.x, uv2.y, up2, max(foot0, SHADE_FOOT), 3);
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
  Fout = F;
  return c;
}

// sea-draw.js fade2: the billows' noise changing with time as foam does
float fade2G(float x, float y, float t) {
  float fr = t - floor(t), a = detailN(x + floor(t) * 17.3, y), b = detailN(x + floor(t + 1.0) * 17.3, y);
  return a + (b - a) * fr * fr * (3.0 - 2.0 * fr);
}
// sea-draw.js foam(): whitecaps (the grids' foam), the wind's streaks and the gale's spume; xp, yp the plane's own meters
float foamG(vec2 xy, float foot, float foot0, float fw) {
  float mt = uS[SH_CCOL].w, foam = 0.0;
  if (fw > 0.01) {
    float far = smv((foot - 1.5) / 6.0), v = fw * far;
    if (far < 1.0) { float lace = fade2G(xy.x * 0.9 + 91.0, xy.y * 0.9 + 13.0, mt * 0.25); v += smv((fw * (0.6 + 0.8 * lace) - 0.42) / max(0.05, min(0.5, foot * 0.2))) * (1.0 - far); }
    foam = max(foam, v);
  }
  vec4 w = uS[SH_WIND], w2 = uS[SH_WIND2];
  float streak = w.w;
  if (streak > 0.0) {
    float U = w2.y, across = -w.y * xy.x + w.x * xy.y, alongW = w.x * xy.x + w.y * xy.y - w.z;
    float S1 = 14.0 + 1.5 * U, w1 = 0.7 + 0.04 * U, idx = floor(across / S1 + 0.5), dl = abs(across - idx * S1);
    float cover = max(0.0, min(dl + foot0 / 2.0, w1 / 2.0) - max(dl - foot0 / 2.0, -w1 / 2.0)) / max(foot0, 1e-3);
    if (cover > 0.0) foam = max(foam, min(1.0, cover) * streak * 0.45 * smv((detailN(alongW * 0.035 + 149.0, idx * 0.37) - 0.55) / 0.2) * smv(1.5 - foot0 / 6.0));
    if (w2.x > 0.0) {
      float S2 = 5.5, w2w = 0.9, i2 = floor(across / S2 + 0.5 + 0.5), d2 = abs(across - (i2 - 0.5) * S2);
      float c2 = max(0.0, min(d2 + foot0 / 2.0, w2w / 2.0) - max(d2 - foot0 / 2.0, -w2w / 2.0)) / max(foot0, 1e-3);
      if (c2 > 0.0) foam = max(foam, min(1.0, c2) * w2.x * smv((detailN(alongW * 0.012 + 211.0, i2 * 0.41 + 37.0) - 0.3) / 0.2));
    }
  }
  return foam;
}
// sea-draw.js air(): the haze between the eye and the point, and from high up the ball's limb and rim
vec3 seaAir(vec3 c, float dist, vec3 v, float zpt, float mu, float lamG) {
  vec4 s2 = uS[SH_SKY2];
  float atmo = s2.y, H = uS[SH_EYE].x;
  if (atmo <= 0.0) return c;
  vec3 L = uS[SH_L].xyz;
  float T = exp(-hazeTauG(s2.z, dist, H, zpt)), hz = 1.0 - T;
  if (hz > 0.002) {
    float s = v.z > 0.0 ? dot(v, L) : (v.x * L.x + v.y * L.y) / (sqrt(v.x * v.x + v.y * v.y) > 0.0 ? sqrt(v.x * v.x + v.y * v.y) : 1.0);
    vec3 hzc = skyLight(uS[SH_SKY].xyz, s2.x, v.z > 0.0 ? v.z : 0.0, s, 0.0);
    c += (hzc - c) * hz;
  }
  float wOrb = uS[SH_FLG].y;
  int fl = int(uS[SH_FLG].x + 0.5);
  if (wOrb > 0.0) {
    float m1 = 1.0 - mu;
    if ((fl & SF_LIMB) != 0) { float lw = m1 * sqrt(sqrt(m1)) * 0.85 * clamp(lamG * 1.3 + 0.45, 0.0, 1.0) * wOrb; c += (uS[SH_LIMB].xyz - c) * lw; }
    if ((fl & SF_RIM) != 0) { float rim = m1 * m1 * m1 * atmo * clamp(lamG + 0.35, 0.0, 1.0) * wOrb; c += (uS[SH_RIM].xyz - c) * rim; }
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
vec3 nodeFar(vec2 cxy, out bool ok) {
  float gx = cxy.x / 4.0, gy = cxy.y / 4.0;
  int i = clamp(int(floor(gx)), 0, NG_W - 2), j = clamp(int(floor(gy)), 0, NG_H - 2);
  float a = gx - float(i), b = gy - float(j);
  vec3 s = vec3(0.0);
  ok = true;
  for (int q = 0; q < 4; q++) {
    ivec2 p = ivec2(i + (q & 1), j + (q >> 1));
    vec4 f = texelFetch(uNodeF, p, 0);
    if (f.w < 0.5) ok = false;
    float w = ((q & 1) == 1 ? a : 1.0 - a) * ((q >> 1) == 1 ? b : 1.0 - b);
    s += f.rgb * w;
  }
  return s;
}
`;

/** Setting the library's globals from the block (the far ocean's main does the same from its own). */
const INIT = `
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
  bool waves = (fl & SF_WAVES) != 0, above = (fl & SF_ABOVE) != 0, clouds = (fl & SF_CLOUDS) != 0;
  float wFar = !waves || rho >= S_FAR_M ? 1.0 : smv((footA - S_FOOT_NEAR) / (S_FOOT_FAR - S_FOOT_NEAR));
  float sheetK = uS[SH_SKY2].w, F1 = uS[SH_VIEW].w;
  vec4 cc = uS[SH_CCOL];
  vec3 CCc = cc.xyz;
  vec3 nearC = vec3(0.0), farC = vec3(0.0);
  float nearIz = 0.0;
  if (wFar < 1.0) {
    // ── the near sea: its waves, its sky, foam, the lamps ──
    vec4 PL0 = uS[SH_PL0], PL1 = uS[SH_PL1];
    vec2 d = vec2(PL0.z * q.x + PL0.w * q.y, PL1.x * q.x + PL1.y * q.y);
    vec2 xy = vec2(PL0.x, PL0.y) + d;
    vec2 fuv = vec2(PL1.z + uS[SH_DF].x * q.x + uS[SH_DF].y * q.y, PL1.w + uS[SH_DF].z * q.x + uS[SH_DF].w * q.y);
    float slide = uS[SH_EYE].w, foot = sqrt(footA * footA + slide * slide);
    vec3 sw = sSwellAt(d, foot, 0.0);
    float wh, wsx, wsy, wvv, wfo, wsum;
    sWindAll(d, foot, wh, wsx, wsy, wvv, wfo, wsum);
    float h = sw.x + wh, pe = sw.y + wsx, pn = sw.z + wsy;
    float sx = PL0.z * pe + PL1.x * pn, sy = PL0.w * pe + PL1.y * pn;
    float noSea = 1.0 - min(wsum, 1.0);
    float sig2 = wvv + noSea * uS[SH_WIND2].w, Uw = uS[SH_WIND2].y, Upix = Uw;
    vec4 sl;
    if (nvOk) sl = nv; else sl = nearClouds(q, tf, v, u, mu, foot0, fuv);
    float lit = sl.x, mir = sl.y, Ublk = sl.z, mot = sl.w;
    if (rho > S_FAR_M / 3.0) {
      float wF = smv((rho - S_FAR_M / 3.0) / ((S_FAR_M * 2.0) / 3.0));
      Upix += (Ublk - Upix) * wF;
      sig2 += (coxMunkG(Upix) - uS[SH_WIND2].w) * wF;
    }
    sig2 = max(sig2, 0.002);
    float wcap = (Upix == Uw ? uS[SH_WIND2].z : whitecapCoverG(Upix)) * noSea;
    vec3 n = normalize(vec3(u.x - sx, u.y - sy, u.z));
    vec3 Wc = DEEP * mot;
    float F0;
    vec3 c = seaLightN(Wc, 0.0, n, u, v, L, sig2, uS[SH_SKY].xyz, uS[SH_SKY].w, lit, wcap, F0);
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
    // the sky's clouds in the water, mirrored
    if (mir > 0.0 && F0 > 0.03) {
      float shC = 0.03 + lsSunSoft(L.z), ca = mir * F0 * 0.85;
      c += vec3(CCc.x * shC * 0.85 - c.x * 0.5, CCc.y * shC * 0.85 - c.y * 0.5, CCc.z * shC * 0.87 - c.z * 0.5) * ca;
    }
    // sunlight through a thin crest, seen toward the sun: emerald
    if (h > 0.0 && L.z > 0.0) {
      float vh = sqrt(v.x * v.x + v.y * v.y), toward = (v.x * L.x + v.y * L.y) / ((vh > 0.0 ? vh : 1.0) * uS[SH_L].w);
      if (toward > 0.0) {
        float k2 = toward * toward, crest = min(1.0, h / uS[SH_FLG].z) * k2 * k2 * 0.55 * lit * min(1.0, L.z * 4.0) * S_CREST_T;
        c += vec3(14.0, 125.0, 105.0) * crest;
      }
    }
    // foam
    float direct = lit >= 1.0 ? 1.0 : lit > 0.28 ? (lit - 0.28) / 0.72 : 0.0;
    float foam = foamG(xy, foot, foot0, wfo);
    if (foam > 0.0) {
      float sk0 = lamG * 2.5 + 0.3, skyK = uS[SH_SKY].w * cl01(sk0), amb = 0.45 + 0.55 * direct;
      float sunF = lsSunSoft(lamG) * lit, fl2 = S_FOAMA * 255.0 * ((0.3 * amb + 0.03) + sunF) + 0.12 * skyK * uS[SH_SKY].z * amb;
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
    vec3 fc = nodeFar(cxy, fok);
    if (!fok) fc = seaFar(tm, fuv2.x, fuv2.y, wm, Lt, foot0, 0.0);
    float a = 0.0;
    if (above && clouds) {
      a = cloudSheet(tm, fuv2.x, fuv2.y, wm, foot0 * (blockN > 1.0 ? blockN * 1.6 : 1.0)) * sheetK;
      if (a > 0.0) { float sh = 0.03 + lsSunSoft(lamG); fc += (CCc * sh - fc) * a; }
    }
    if (wFar >= 1.0 && a > 0.5 && above) izOver = 1.0 / max(1.0, tf - min(165000.0, CLOUD_H / mu) / length(vc));
    farC = fc;
  }
  vec3 c = wFar >= 1.0 ? farC : wFar <= 0.0 ? nearC : nearC + (farC - nearC) * wFar;
  if (wFar < 1.0 && nearIz > 0.0) izOver = max(izOver, nearIz);
  return seaAir(c, dist, v, max(0.0, q.z), mu, lamG);
}
`;

const OUT = `
vec4 colorOut(vec3 c) { return vec4(floor(clamp(c, 0.0, 255.0)) / 255.0, 1.0); }
`;

/** The mesh's fragment shader: a point of the water by the vertex shader's interpolation. */
export const SEA_FS_MESH = `${COMMON}${NODEREAD}${INIT}${PIXEL}${OUT}
in vec3 vQ;
void main() {
  seaInit();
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
  oColor = nearClouds(q, t, v, u, mu, foot0, fuv);
  vec3 tm = toMap(u), wm = toMap(v);
  vec2 f2 = texUVG(tm);
  oDepth = vec4(seaFar(tm, f2.x, f2.y, wm, uS[SH_LT].xyz, foot0, 0.0), 1.0);
}`;

/**
 * The clouds' sheet seen from under it, over the sky (sea-draw.js skyPixel and skyCorner): where nothing is drawn (the frame's depth is 0 and no sea went over it), the sheet's
 * underside where the pixel's ray climbs to it 2 km up, lit by the sky and the sun, through the haze between. The processor works it at the corners of blocks of two by two cells; the
 * card at every pixel.
 */
export const SEA_FS_SKY = `${COMMON}${INIT}
void main() {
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
