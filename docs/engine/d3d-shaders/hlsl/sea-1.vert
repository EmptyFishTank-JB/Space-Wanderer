#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uDepth;
uniform int uLevel;
#define SH_VIEW 0
#define SH_EYE 1
#define SH_CF 2
#define SH_CR 3
#define SH_CU 4
#define SH_L 5
#define SH_ET 6
#define SH_NT 7
#define SH_UT 8
#define SH_LT 9
#define SH_PL0 10
#define SH_PL1 11
#define SH_DF 12
#define SH_INV 13
#define SH_WIND 14
#define SH_WIND2 15
#define SH_SKY 16
#define SH_SKY2 17
#define SH_FLG 18
#define SH_LIMB 19
#define SH_RIM 20
#define SH_CCOL 21
#define SH_GRID 22
#define SH_GRID2 23
#define SH_STORM 24
#define SH_STORM2 25
#define SH_STORM3 26
#define SH_CLV 27
#define SH_CLV2 28
#define SH_CLV3 29
#define SH_CLV4 30
#define SH_CLV5 31
#define SH_CLV6 32
#define SH_CLV7 33
#define SH_CLW0 34
#define SH_CLW1 35
#define SH_CLW2 36
#define SH_CLW3 37
#define SH_CLW4 38
#define SH_CFOG 39
#define SH_CFA0 40
#define SH_CFB0 41
#define SH_CFT0 42
#define SH_CFA1 43
#define SH_CFB1 44
#define SH_CFT1 45
#define SH_TIME 46
#define SH_TIME2 47
#define SH_RAIN 48
#define SH_SHORE 49
#define SH_SHORE2 50
#define SH_LIQ 51
#define SH_LOOK 52
#define SH_LOOK2 53
#define SH_LOOK3 54
#define SH_LAMPS 55
#define SH_SNAP 71
#define SH_COAST 79
#define SH_KO 80
#define SH_CI 96
#define SH_AN 100
#define AN_W 0
#define AN_P 1
#define AN_M 2
#define AN_C0 3
#define AN_C0B 4
#define AN_C1 5
#define AN_C1B 6
#define AN_S 7
#define AN_TR 8
#define ANS 40
#define MAXA 4
#define SEA_N 260
#define MAXTR 16
#define SF_ABOVE 1
#define SF_CLOUDS 2
#define SF_WAVES 4
#define SF_LIMB 8
#define SF_RIM 16
#define SF_ATMO 32
#define SF_BALLAIR 64
#define SF_NCLOUD 128
#define SF_C3D 256
#define S_FAR_M 60000.0
#define S_REACH 1536.0
#define S_BLEND 900.0
#define SHELF_M 100.0
#define S_FOOT_NEAR 40.0
#define S_FOOT_FAR 80.0
#define S_NEAR 0.05
#define NG_W 81
#define NG_H 46
#define MAXLAMP 8
#define S_TEXW 384.0
#define S_TEXH 192.0
#define S_WHITECAP_U 28.0
#define S_LAMP_K 0.42
#define S_LAMP_FACE 0.3
#define S_CONE_O 0.3125
#define S_CONE_I 0.9375
const float S_TAU = 6.283185307179586;
const float STORM_X = -4000.0, STORM_Y = 42000.0, STORM_RX = 35200.0, STORM_RY = 29600.0;
layout(std140) uniform Sea { vec4 uS[SEA_N]; };
uniform highp sampler2DArray uWA;
uniform highp sampler2DArray uWV;
float smv(float t) { t = clamp(t, 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float trainFadeG(float r) { return r <= 4.0 ? 0.0 : r >= 8.0 ? 1.0 : ((r - 4.0) / 4.0) * ((r - 4.0) / 4.0) * (3.0 - (2.0 * (r - 4.0)) / 4.0); }
uniform highp sampler2DArray uCoast;
uniform highp sampler2D uShore;
float koOf(float dep) {
  if (dep >= 15.0) return 1.0;
  float t = max(dep, 0.0) * (63.0 / 15.0);
  int i = int(t);
  float a = t - float(i);
  int j = min(i + 1, 63);
  return uS[SH_KO + (i >> 2)][i & 3] * (1.0 - a) + uS[SH_KO + (j >> 2)][j & 3] * a;
}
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
vec2 sFuv(vec2 d) {
  vec4 inv = uS[SH_INV];
  vec2 q = vec2(inv.x * d.x + inv.y * d.y, inv.z * d.x + inv.w * d.y);
  return vec2(uS[SH_PL1].z + uS[SH_DF].x * q.x + uS[SH_DF].y * q.y, uS[SH_PL1].w + uS[SH_DF].z * q.x + uS[SH_DF].w * q.y);
}
float sDepthMap(vec2 f) {
  float fu = f.x - S_TEXW * floor(f.x / S_TEXW), fv = clamp(f.y, 0.0, S_TEXH - 1.001);
  int i0 = int(fu), j0 = int(fv), i1 = i0 + 1 < int(S_TEXW) ? i0 + 1 : 0;
  float a = fu - float(i0), b = fv - float(j0);
  return (texelFetch(uDepth, ivec2(i0, j0), 0).r * (1.0 - a) + texelFetch(uDepth, ivec2(i1, j0), 0).r * a) * (1.0 - b) + (texelFetch(uDepth, ivec2(i0, j0 + 1), 0).r * (1.0 - a) + texelFetch(uDepth, ivec2(i1, j0 + 1), 0).r * a) * b;
}
float sShoreDist(vec2 f) {
  int i0 = int(f.x), j0 = int(f.y);
  float lat = (f.y / (S_TEXH - 1.0) - 0.5) * 3.141592653589793, Rm = uS[SH_EYE].y;
  float du = (S_TAU * Rm * max(0.05, cos(lat))) / S_TEXW, dv = (3.141592653589793 * Rm) / (S_TEXH - 1.0), best = 4e5;
  for (int dj = -3; dj <= 3; dj++) {
    int j = j0 + dj;
    if (j < 0 || j >= int(S_TEXH)) continue;
    for (int di = -3; di <= 3; di++) {
      int i = ((i0 + di) % int(S_TEXW) + int(S_TEXW)) % int(S_TEXW);
      if (texelFetch(uShore, ivec2(i, j), 0).r > 0.002) continue;
      float cx = float(i0 + di), ex = max(max(cx - f.x, 0.0), f.x - (cx + 1.0)) * du, ey = max(max(float(j) - f.y, 0.0), f.y - (float(j) + 1.0)) * dv;
      best = min(best, sqrt(ex * ex + ey * ey));
    }
  }
  return best;
}
float sShoreFine(vec2 d) {
  vec4 a = uS[SH_SHORE], b = uS[SH_SHORE2];
  if (a.w < 0.5) return -1.0;
  vec2 g = a.xy + vec2(b.x * d.x + b.y * d.y, b.z * d.x + b.w * d.y);
  if (g.x < 0.0 || g.y < 0.0 || g.x >= a.z - 1.0 || g.y >= a.z - 1.0) return -1.0;
  return coastTex(0, g).r;
}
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
      float s = f >= 0.0 && f < S_BLEND ? f : f >= 0.0 ? (f >= S_REACH ? max(sShoreDist(fuv), S_REACH) : mix(f, max(sShoreDist(fuv), f), smv((f - S_BLEND) / (S_REACH - S_BLEND)))) : sShoreDist(fuv);
      return min(uS[SH_LIQ].x, 0.1 * pow(s * s, 1.0 / 3.0) + max(0.0, s - 1e5) * 0.03);
    }
  }
  return dm;
}
vec4 anA(int k, int j) { return uS[SH_AN + k * ANS + j]; }
float stormWG(vec2 xy) {
  float u = (xy.x - STORM_X) / STORM_RX, v = (xy.y - STORM_Y) / STORM_RY, r2 = u * u + v * v;
  if (r2 >= 1.0) return 0.0;
  float k = 1.0 - sqrt(r2);
  return k * k * (3.0 - 2.0 * k);
}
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
vec3 sTrainsK(int k, vec2 d, float s, float ko, bool coast, vec2 g) {
  int n = int(anA(k, AN_P).w + 0.5);
  vec3 r = vec3(0.0);
  for (int i = 0; i < MAXTR; i++) {
    if (i >= n) break;
    vec4 A = anA(k, AN_TR + 2 * i), B = anA(k, AN_TR + 2 * i + 1);
    float w = trainFadeG(B.y / s);
    if (w <= 0.0) continue;
    float p = A.x * d.x + A.y * d.y + A.w, a = A.z * w, sn = sin(p), c = cos(p);
    int li = coast ? int(uS[SH_CI + (i >> 2)][i & 3] + 0.5) : 0;
    if (li > 0) {
      vec4 t = coastTex(li, g);
      r += vec3(a * (sn * t.x + c * t.y), a * A.x * t.z * (c * t.x - sn * t.y), a * A.y * t.z * (c * t.x - sn * t.y));
    } else r += vec3(a * sn, a * A.x * c, a * A.y * c) * ko;
  }
  return r;
}
vec3 sSwellAtD(vec2 d, float foot, float cellFloor, float dep) {
  float dist = max(abs(d.x), abs(d.y)), a = smv((dist - 96.0) / 32.0), b = smv((dist - 480.0) / 32.0);
  float sN = max(2.0 + 6.0 * a, cellFloor), sF = max(max(foot * 0.5, 0.01), cellFloor);
  int K = int(uS[SH_GRID2].z + 0.5), a0 = int(uS[SH_GRID2].w + 0.5);
  float ko = dep >= 15.0 ? 1.0 : koOf(dep);
  vec2 g;
  bool onCoast = coastAt(vec2(uS[SH_PL0].x, uS[SH_PL0].y) + d, g);
  vec3 r = vec3(0.0);
  if (b < 1.0) {
    for (int k = 0; k < MAXA; k++) {
      if (k >= K) break;
      float wk = anW(k, d);
      if (wk <= 0.0) continue;
      bool st = anA(k, AN_S).z > 0.5;
      r += sTrainsK(k, d, sN, st ? 1.0 : ko, onCoast && k == a0 && !st, g) * (wk * (1.0 - b));
    }
  }
  if (b > 0.0) {
    r += sTrainsK(a0, d, sF, 1.0, false, g) * b;
    for (int k = 0; k < MAXA; k++) {
      if (k >= K) break;
      if (anA(k, AN_S).w > 0.5) { float sw = anStorm(k, d); if (sw > 0.0) r += sTrainsK(k, d, sF, 1.0, false, g) * (sw * b); }
    }
  }
  return r;
}
void sWindC(int k, int ci, vec2 d, float foot, inout float h, inout float sx, inout float sy, inout float vv, inout float fo, inout vec2 sw) {
  vec4 a = anA(k, ci == 0 ? AN_C0 : AN_C1), b = anA(k, ci == 0 ? AN_C0B : AN_C1B), M = anA(k, AN_M);
  float texel = a.w;
  vec2 c = vec2(a.x + M.x * d.x + M.z * d.y, a.y + M.y * d.x + M.w * d.y);
  int layer = k * 2 + ci, nm = int(b.y + 0.5) - 1, N0 = int(b.x + 0.5);
  float lod = foot > texel ? log2(foot / texel) : 0.0;
  if (lod >= float(nm - 1)) {
    vec4 T = texelFetch(uWA, ivec3(0, 0, layer), nm), U = texelFetch(uWV, ivec3(0, 0, layer), nm);
    vv += U.x; fo += T.w;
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
    vec4 s00 = texelFetch(uWA, ivec3(c0, r0, layer), mi), s10 = texelFetch(uWA, ivec3(c1, r0, layer), mi), s01 = texelFetch(uWA, ivec3(c0, r1, layer), mi), s11 = texelFetch(uWA, ivec3(c1, r1, layer), mi);
    vec4 s = s00 * w00 + s10 * w10 + s01 * w01 + s11 * w11;
    h += s.x; sx += s.y; sy += s.z; fo += s.w;
    vec4 t00 = texelFetch(uWV, ivec3(c0, r0, layer), mi), t10 = texelFetch(uWV, ivec3(c1, r0, layer), mi), t01 = texelFetch(uWV, ivec3(c0, r1, layer), mi), t11 = texelFetch(uWV, ivec3(c1, r1, layer), mi);
    vec4 t = t00 * w00 + t10 * w10 + t01 * w01 + t11 * w11;
    sw += t.yz;
    vv += max(0.0, t00.x - dot(s00.yz, s00.yz)) * w00 + max(0.0, t10.x - dot(s10.yz, s10.yz)) * w10 + max(0.0, t01.x - dot(s01.yz, s01.yz)) * w01 + max(0.0, t11.x - dot(s11.yz, s11.yz)) * w11;
  }
}
void sWindAll(vec2 d, float foot, float ko, out float h, out float sx, out float sy, out float vv, out float fo, out float wsum, out vec2 sway) {
  h = 0.0; sx = 0.0; sy = 0.0; vv = 0.0; fo = 0.0; wsum = 0.0; sway = vec2(0.0);
  int K = int(uS[SH_GRID2].z + 0.5);
  for (int k = 0; k < MAXA; k++) {
    if (k >= K) break;
    float w = anW(k, d) * ko;
    if (w <= 1e-4 || anA(k, AN_S).z > 1.5) continue;
    float ah = 0.0, asx = 0.0, asy = 0.0, avv = 0.0, afo = 0.0;
    vec2 asw = vec2(0.0);
    sWindC(k, 0, d, foot, ah, asx, asy, avv, afo, asw); sWindC(k, 1, d, foot, ah, asx, asy, avv, afo, asw);
    vec4 M = anA(k, AN_M);
    h += w * ah; sx += w * (M.x * asx + M.y * asy); sy += w * (M.z * asx + M.w * asy);
    float det = M.x * M.w - M.z * M.y;
    sway += w * vec2(M.w * asw.x - M.z * asw.y, M.x * asw.y - M.y * asw.x) / det;
    fo = max(fo, w * afo); vv += w * w * (avv + anA(k, AN_C0B).z); wsum += w;
  }
}
out vec3 vQ;
out vec2 vU;
vec3 sSurf(vec2 u, float cell, float foot) {
  float wh, a, b, c, e, ws;
  vec2 sw;
  sWindAll(u, cell, 1.0, wh, a, b, c, e, ws, sw);
  vec2 d = u + sw;
  float dep = sBedAt(d);
  return vec3(sw, sSwellAtD(d, foot, cell, dep).x + wh * koOf(dep));
}
vec2 sSnap(int l) {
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
  float edge = max(abs(float(i) - half_), abs(float(j) - half_)) / half_, morph = level < int(levels + 0.5) - 1 ? smv((edge - 0.75) / 0.25) : 0.0;
  float ce = cell * (1.0 + morph), foot = ce * 2.0;
  vec3 S = sSurf(u, ce, foot);
  if (morph > 0.0) {
    bool oi = (i & 1) == 1, oj = (j & 1) == 1;
    if (oi || oj) {
      vec2 di = vec2(cell, 0.0), dj = vec2(0.0, cell);
      vec3 sm_;
      if (oi && !oj) sm_ = 0.5 * (sSurf(u - di, ce, foot) + sSurf(u + di, ce, foot));
      else if (oj && !oi) sm_ = 0.5 * (sSurf(u - dj, ce, foot) + sSurf(u + dj, ce, foot));
      else sm_ = 0.25 * (sSurf(u - di - dj, ce, foot) + sSurf(u + di - dj, ce, foot) + sSurf(u - di + dj, ce, foot) + sSurf(u + di + dj, ce, foot));
      S += (sm_ - S) * morph;
    }
  }
  vec2 d = u + S.xy;
  vec4 inv = uS[SH_INV];
  vec2 q = vec2(inv.x * d.x + inv.y * d.y, inv.z * d.x + inv.w * d.y);
  float curve = uS[SH_EYE].z, Rc = 0.5 / curve, r2c = q.x * q.x + q.y * q.y;
  vec3 P = vec3(q, S.z - r2c / (Rc + sqrt(max(Rc * Rc - r2c, 0.0))));
  vQ = P;
  vU = -S.xy;
  vec3 rel = P - vec3(0.0, 0.0, uS[SH_EYE].x);
  vec3 cf = uS[SH_CF].xyz, cr = uS[SH_CR].xyz, cu = uS[SH_CU].xyz;
  float zf = dot(rel, cf);
  gl_Position = vec4(dot(rel, cr) * 2.0 * uS[SH_VIEW].z / uS[SH_VIEW].x, -dot(rel, cu) * 2.0 * uS[SH_VIEW].z / uS[SH_VIEW].y, zf - 2.0 * S_NEAR, zf);
}