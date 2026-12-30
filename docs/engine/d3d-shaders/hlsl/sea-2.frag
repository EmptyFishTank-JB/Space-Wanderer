#version 300 es
uniform highp int uNoUnroll;
precision highp float;
precision highp int;
precision highp sampler2D;
const int OH_N = 24;
const int OH_LIQA = 21, OH_LIQB = 22, OH_LIQC = 23;
const int CLOUDS = 1;
const int CUMULUS = 64;
const int STORM = 128;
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
const float CLOUD_H = 2000.0;
const float SHADE_FOOT = 700.0;
const float CU_KM = 2.4;
const float DETAIL_K = 0.6666666666666666;
const float HZ = 1200.0;
const float KAPPA = 1.25;
#define WATER_N (uO[OH_LIQA].w)
#define FOAM_A (uO[OH_LIQC].w)
const float STORM_AX = 15000.0;
const float STORM_AY = 12500.0;
#define DEEP (uO[OH_LIQA].rgb)
const vec3 SAND = vec3(0.66, 0.62, 0.5);
const vec3 ROCK = vec3(0.2, 0.26, 0.2);
#define KD (uO[OH_LIQB].rgb)
const vec2 COX = vec2(0.003, 5.12e-3);
const float FS_G = 0.8;
const float FS_GC = 0.85;
const float FS_AUREOLE = 0.0042;
const float FS_BACK = 0.0152;
const float FS_BACKWIN = 0.3;
const vec3 FS_TINT = vec3(255.0, 196.0, 140.0);
const float FS_TINTK = 0.45;
const float FS_SILVER = 0.00075;
const float FS_SILVERWIN = 0.15;
float fsFwd(float g, float c) {
  float d = 1.0 + g * g - 2.0 * g * min(c, 1.0);
  return max(0.0, pow((1.0 + g * g) / d, 1.5) - 1.0);
}
float fsWin(float q, float w) { return clamp(1.0 + q / w, 0.0, 1.0); }
float fsBack(float dust, float c, float edge, float q) { return dust * FS_BACK * fsFwd(FS_G, c) * edge * fsWin(q, FS_BACKWIN); }
float fsSilver(float c, float lam) { return FS_SILVER * fsFwd(FS_GC, c) * fsWin(lam, FS_SILVERWIN); }
float lsSmooth(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float lsCone(float cs, float co, float ci) { return cs <= co ? 0.0 : cs >= ci ? 1.0 : lsSmooth(co, ci, cs); }
float lsRange(float d, float range, float core) {
  float x = d / range;
  if (x >= 1.0) return 0.0;
  float w = 1.0 - x * x, q = x / core;
  return (w * w) / (1.0 + q * q);
}
float lsSunSoft(float lam) {
  float x = lam * 1.05 + 0.04, T = 0.3;
  if (x <= 0.0) return 0.0;
  if (x >= 1.0) return 1.0;
  if (x < T) { float s = x / T; return T * s * s * (2.0 - s); }
  if (x > 1.0 - T) { float s = (1.0 - x) / T; return 1.0 - T * s * s * (2.0 - s); }
  return x;
}
layout(std140) uniform Ocean { vec4 uO[OH_N]; };
uniform sampler2D uBaseZ;
float zDecode(vec4 t) { return t.r; }
vec4 zEncode(float z) { return vec4(z, 0.0, 0.0, 1.0); }
uniform sampler2D uFace;
uniform sampler2D uAux;
uniform sampler2D uDepth;
uniform sampler2D uDetail;
uniform sampler2D uTab;
uniform sampler2D uStorm;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
int FLAGS;
float FSD;
float KM;
float KSEED;
float OFF;
float SEAK;
float CU, CUP, CUMEAN, KMT;
float hash3(int x, int y, int s) {
  uint h = uint(x) * 374761393u + uint(y) * 668265263u + uint(s) * 2147483647u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return float(h ^ (h >> 16u)) / 4294967296.0;
}
float corner(ivec3 c, int i, int j, int k, int s) { return hash3(c.x + i + (c.z + k) * 7919, c.y + j, s); }
float lerp(float a, float b, float t) { return a + (b - a) * t; }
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
float bedOct(float n, float cell, float foot, float bias) {
  float mean = clamp(0.5 + bias * 2.6, 0.0, 1.0), k = clamp(cell / (foot * 3.0) - 1.0, 0.0, 1.0);
  if (k <= 0.0) return mean;
  float w = clamp(foot / cell, 0.02, 0.6) * 0.2;
  return mean + (smoothstep(-w, w, n - 0.5 + bias) - mean) * k;
}
float bedRockFar(vec3 t, float footM) {
  float Rm = uO[8].x * 1000.0, r = 0.1047;
  int sd = int(KSEED * 7.0) + 4111;
  float cell = 2400.0, wgt = 0.42;
  for (int q = 0; q < (3) + uNoUnroll; q++) {
    vec3 p = t * (Rm / cell);
    float n = 0.62 * noise3(p, sd + q * 13) + 0.38 * noise3(p * 3.1 + 17.0, sd + q * 13 + 5);
    r += wgt * bedOct(n, cell, footM, -0.08);
    cell *= 0.2; wgt = q == 0 ? 0.24 : 0.18;
  }
  return clamp(r, 0.0, 1.0);
}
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
  for (int q = 0; q < (5) + uNoUnroll; q++) {
    if (q >= octaves) break;
    float w = cell / foot - 1.0;
    if (w <= 0.0) break;
    d += (w < 1.0 ? w : 1.0) * amp * (detailN(fu * k + o + float(q) * 137.3, fv * k + o + float(q) * 71.9) - 0.5);
    cell *= 0.25; k *= 4.0; amp *= 0.62;
  }
  return cl01(base + d * env);
}
float cuCells(float gx, float gy, int s, float bil, float soft) {
  int i0 = int(floor(gx)), j0 = int(floor(gy));
  float best = 0.0;
  for (int dj = -1; dj <= (1) + uNoUnroll; dj++) for (int di = -1; di <= (1) + uNoUnroll; di++) {
    int i = i0 + di, j = j0 + dj;
    if (hash3(i, j, s) > CUP) continue;
    float cx = float(i) + 0.12 + 0.76 * hash3(i, j, s + 2), cy = float(j) + 0.12 + 0.76 * hash3(i, j, s + 4), R = 0.16 + 0.26 * hash3(i, j, s + 6);
    float ex = gx - cx, ey = gy - cy, d = sqrt(ex * ex + ey * ey) / R, v = (1.0 - d + 0.35 * bil) / soft;
    if (v > 0.0) { float c = v >= 1.0 ? 1.0 : v * v * (3.0 - 2.0 * v); if (c > best) best = c; }
  }
  return best;
}
float cumulusAt(float x, float y, float footKm) {
  float fk = footKm / CU_KM;
  if (fk >= 0.4) return CUMEAN;
  float bil = detailN(x / 0.45 + 13.1, y / 0.45 + 7.7) - 0.5, soft = 0.14 + fk * 0.8;
  float best = cuCells(x / CU_KM, y / CU_KM, 601, bil, soft);
  float x2 = (0.8 * x - 0.6 * y) / (CU_KM * 0.71) + 17.3, y2 = (0.6 * x + 0.8 * y) / (CU_KM * 0.71) + 5.9, b2 = cuCells(x2, y2, 701, bil, soft);
  if (b2 > best) best = b2;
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
vec3 roughRefl(float mu, float sigma) {
  float fa = sqrt(mu > 0.002 ? (mu < 1.0 ? mu : 1.0) : 0.002) * float(RL_M - 1), fb = (sigma > 0.0 ? (sigma < RL_SMAX ? sigma : RL_SMAX) : 0.0) / RL_SMAX * float(RL_S - 1);
  int a = int(fa), b = int(fb);
  if (a > RL_M - 2) a = RL_M - 2;
  if (b > RL_S - 2) b = RL_S - 2;
  float u = fa - float(a), v = fb - float(b);
  return (roughAt(a, b) * (1.0 - u) + roughAt(a + 1, b) * u) * (1.0 - v) + (roughAt(a, b + 1) * (1.0 - u) + roughAt(a + 1, b + 1) * u) * v;
}
vec3 skyLight(vec3 c, float k, float el, float s, float dust) {
  float h = 1.0 - (el > 0.0 ? el : 0.0), s2 = s * s, s4 = s2 * s2, kk = k * (0.4 + 0.6 * h * h) + (s > 0.0 ? k * s4 * s4 * s4 * 0.8 : 0.0) + (dust > 0.0 ? k * FS_AUREOLE * dust * fsFwd(FS_G, s) : 0.0);
  return vec3(3.0 + c.x * kk, 4.0 + c.y * kk, 9.0 + c.z * kk);
}
vec3 hazeSky(vec3 skyC, float skyA, vec3 n, vec3 d, vec3 L) {
  float dl = length(d), lam = dot(L, n), vd = dot(d, n) / dl;
  vec3 hv = d / dl - vd * n;
  float hl = length(hv);
  if (hl == 0.0) hl = 1.0;
  float sk0 = lam * 2.5 + 0.3;
  return skyLight(skyC, skyA * cl01(sk0), 0.0, dot(hv, L) / hl, 0.0);
}
vec4 hazeOver(float beta, float mu, vec3 n, vec3 d, vec3 L, vec3 skyC, float skyA) {
  float m = mu > 0.02 ? mu : 0.02;
  return vec4(hazeSky(skyC, skyA, n, d, L), 1.0 - exp(-(beta * HZ) / m));
}
float expN(float x) { return x >= 16.0 ? 0.0 : x <= 0.0 ? 1.0 : exp(-float(int(x * 256.0)) / 256.0); }
vec4 waterBody(float depthM, float cv, float cs, float rock) {
  if (!(depthM > 0.02)) depthM = 0.02;
  if (cv < 0.3) cv = 0.3;
  if (cs < 0.3) cs = 0.3;
  float path = depthM * (1.0 / cv + 1.0 / cs);
  vec3 out3, bedc;
  float bed = 0.0, all = 0.0;
  for (int q = 0; q < (3) + uNoUnroll; q++) {
    float T = expN(KD[q] * path), A = SAND[q] + (ROCK[q] - SAND[q]) * rock, b = 255.0 * KAPPA * A * T;
    out3[q] = DEEP[q] * (1.0 - T) + b; bed += b; all += out3[q];
  }
  return vec4(out3, all > 0.0 ? bed / all : 0.0);
}
float HID = -1.0;
float depthAt(float fu, float fv) {
  if (fu < 0.0 || fu >= TEX_W) fu -= TEX_W * floor(fu / TEX_W);
  fv = clamp(fv, 0.0, TEX_H - 1.001);
  int i0 = min(int(fu), TEX_WI - 1), j0 = int(fv), i1 = i0 + 1 < TEX_WI ? i0 + 1 : 0;
  float a = fu - float(i0), b = fv - float(j0);
  return (texelFetch(uDepth, ivec2(i0, j0), 0).r * (1.0 - a) + texelFetch(uDepth, ivec2(i1, j0), 0).r * a) * (1.0 - b) + (texelFetch(uDepth, ivec2(i0, j0 + 1), 0).r * (1.0 - a) + texelFetch(uDepth, ivec2(i1, j0 + 1), 0).r * a) * b;
}
float waterMottle(float fu, float fv, float footM) {
  int jj = fv < 0.0 ? 0 : fv > TEX_H - 1.0 ? TEX_HI - 1 : int(fv);
  float cell = ((PI * KM) / (TEX_H - 1.0) / DETAIL_K) * cosLat(jj), k = DETAIL_K * 4.0, d = 0.0, amp = 0.09;
  cell *= 0.25;
  float foot = (footM / 1000.0) * 1.5, o = KSEED * 3.1 + 29.0;
  for (int q = 0; q < (2) + uNoUnroll; q++) {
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
  for (int q = 1; q < (10) + uNoUnroll; q++) if (i < 10 && texelFetch(uTab, ivec2(i, TAB_BELTS), 0).r < a) i++;
  vec3 A = texelFetch(uTab, ivec2(i - 1, TAB_BELTS), 0).rgb, B = texelFetch(uTab, ivec2(i, TAB_BELTS), 0).rgb;
  float t = (a - A.x) / (B.x - A.x), e = A.y + (B.y - A.y) * t, n = A.z + (B.z - A.z) * t, U = sqrt(e * e + n * n) * k;
  return U > 0.5 ? U : 0.5;
}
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
vec3 seaFar(vec3 t, float fu, float fv, vec3 v, vec3 L, float footM, float cloudA) {
  float lam = dot(L, t);
  float mu = -dot(v, t);
  if (mu < 0.001) mu = 0.001;
  float n2 = WATER_N * WATER_N, cv = sqrt(max(0.0, 1.0 - (1.0 - mu * mu) / n2)), cs = sqrt(max(0.0, 1.0 - (1.0 - lam * lam) / n2));
  float dm = depthAt(fu, fv);
  if (HID >= 0.0) dm = min(dm, HID);
  vec4 wb = waterBody(dm, cv, cs, dm < 60.0 ? bedRockFar(t, footM) : 0.35);
  vec3 W = wb.xyz * waterMottle(fu, fv, footM);
  float cl0 = 0.0, lit = 1.0;
  if ((FLAGS & (CLOUDS | CUMULUS | STORM)) != 0) {
    cl0 = (FLAGS & CLOUDS) != 0 ? cloudCover(fu + OFF, fv, 1e9, 5) : 0.0;
    if (lam > 0.02) {
      float s = min(CLOUD_H / 1000.0 / lam, 165.0);
      vec2 o = offTexel(t, L * s);
      lit = 1.0 - 0.72 * cloudAt(fu + o.x, fv + o.y, t + L * (s / KM), footM > SHADE_FOOT ? footM : SHADE_FOOT, 2);
    }
  }
  float U = beltWind(asin(clamp(t.z, -1.0, 1.0)), SEAK) * (uO[14].w > 0.5 ? 1.0 + cl0 : 1.0);
  vec3 sky = uO[13].xyz;
  vec3 c = seaLight(W, wb.w, t, v, L, COX.x + COX.y * U, sky, uO[13].w, lit, 3.84e-6 * pow(min(U, 28.0), 3.41));
  if (cloudA > 0.0) {
    float sh = 0.03 + lsSunSoft(lam) + fsSilver(dot(v, L), lam);
    c += (uO[9].xyz * sh - c) * cloudA;
  }
  return c;
}
uniform sampler2D uHi;
uniform vec4 uHiK;
const float HIWF = 1024.0, HIHF = 512.0;
float hiHeight(vec2 st) { return (textureLod(uHi, st, 0.0).a * 255.0 - 128.0) / 1000.0; }
float fbmg(vec3 p, int s, int oct) {
  float a = 0.5, f = 1.0, v = 0.0, n = 0.0;
  for (int i = 0; i < (3) + uNoUnroll; i++) { if (i >= oct) break; v += a * noise3(p * f, s + i * 31); n += a; a *= 0.5; f *= 2.03; }
  return v / n;
}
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
    float kB = clamp((1.0 / 30000.0) / (foot * 1.5) - 1.0, 0.0, 1.0);
    if (kB > 0.0) u += (noise3(T * 30000.0, sd + 11) - 0.5) * min(20.0 / uHiK.w, 0.0025) * kB;
  }
  HID = max(0.0, -u) * uHiK.w;
  return clamp(0.5 - u0 / max(gr, 0.0015), 0.0, 1.0);
}
float shelfDepth(vec3 bp, float foot) {
  if (uHiK.x < 0.5) { HID = -1.0; return -1.0; }
  vec3 c;
  hiShelf(bp, foot, c);
  return HID;
}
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
const vec3 S_LAMP_TINT = vec3(255.0, 240.0, 205.0);
#define S_LAMP_K 0.42
#define S_LAMP_FACE 0.3
#define S_CONE_O 0.3125
#define S_CONE_I 0.9375
const float S_TAU = 6.283185307179586;
const float STORM_U = 28.0;
const vec2 STORM_DIR = vec2(-0.8080275083121519, -0.5891447579422695);
const vec3 FLASH_C = vec3(0.80, 0.90, 1.0);
float gStorm = 0.0;
vec2 gWindShift = vec2(0.0);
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
  for (int dj = -3; dj <= (3) + uNoUnroll; dj++) {
    int j = j0 + dj;
    if (j < 0 || j >= int(S_TEXH)) continue;
    for (int di = -3; di <= (3) + uNoUnroll; di++) {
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
  for (int i = 0; i < (MAXTR) + uNoUnroll; i++) {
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
    for (int k = 0; k < (MAXA) + uNoUnroll; k++) {
      if (k >= K) break;
      float wk = anW(k, d);
      if (wk <= 0.0) continue;
      bool st = anA(k, AN_S).z > 0.5;
      r += sTrainsK(k, d, sN, st ? 1.0 : ko, onCoast && k == a0 && !st, g) * (wk * (1.0 - b));
    }
  }
  if (b > 0.0) {
    r += sTrainsK(a0, d, sF, 1.0, false, g) * b;
    for (int k = 0; k < (MAXA) + uNoUnroll; k++) {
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
  for (int q = 0; q < (2) + uNoUnroll; q++) {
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
  for (int k = 0; k < (MAXA) + uNoUnroll; k++) {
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
uniform float uHandOut;
float hoBayer(ivec2 p) {
  int x = p.x & 3, y = p.y & 3;
  const float B[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  return (B[(y << 2) + x] + 0.5) / 16.0;
}
bool hoBall(ivec2 p) { return uHandOut > 0.001 && 1.0 - uHandOut <= hoBayer(p); }
uniform sampler2D uNodeS;
uniform sampler2D uNodeF;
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
vec2 texUVG(vec3 t) {
  float lat = asin(clamp(t.z, -1.0, 1.0)), lon = atan(t.y, t.x);
  float fu = mod((lon / S_TAU) * TEX_W, TEX_W);
  return vec2(fu, clamp((lat / PI + 0.5) * (TEX_H - 1.0), 0.0, TEX_H - 1.001));
}
vec3 toMap(vec3 a) { return uS[SH_ET].xyz * a.x + uS[SH_NT].xyz * a.y + uS[SH_UT].xyz * a.z; }
vec2 mapAtG(float px, float py, float pz, out vec3 up) {
  float Rm = uS[SH_EYE].y;
  vec3 l = uS[SH_UT].xyz * (Rm + pz) + uS[SH_ET].xyz * px + uS[SH_NT].xyz * py;
  up = l / length(l);
  if (sqrt(px * px + py * py) < S_FAR_M) return vec2(uS[SH_PL1].z + uS[SH_DF].x * px + uS[SH_DF].y * py, uS[SH_PL1].w + uS[SH_DF].z * px + uS[SH_DF].w * py);
  return texUVG(up);
}
float sinLat(vec3 u) { return clamp(dot(vec3(uS[SH_ET].z, uS[SH_NT].z, uS[SH_UT].z), u), -1.0, 1.0); }
const float C3_TAUK = 0.985, C3_ERODE = 1.15, C3_STRATMIN = 300.0, C3_STRATVAR = 500.0, C3_CULIFT = 450.0, C3_CUTOP = 2300.0;
const float C3_STORMTH = 1500.0, C3_MAXTH = 6000.0, C3_BASEVAR = 140.0, C3_SHADOWK = 0.72;
const float C3_TAPZ[4] = float[4](60.0, 420.0, 950.0, 1800.0);
const float C3_TAPDZ[4] = float[4](300.0, 400.0, 700.0, 1100.0);
float c3n3(vec3 p) {
  float zf = floor(p.z), a = p.z - zf;
  a = a * a * (3.0 - 2.0 * a);
  return mix(detailN(p.x + zf * 37.7, p.y + zf * 17.3), detailN(p.x + (zf + 1.0) * 37.7, p.y + (zf + 1.0) * 17.3), a);
}
struct C3Col { float a; float zB; float th; float tau; float fc; };
C3Col c3Col(vec3 tm, float foot, int oct) {
  C3Col c;
  c.a = 0.0; c.zB = 0.0; c.th = 1.0; c.tau = 0.0; c.fc = 0.0;
  vec2 f = texUVG(tm);
  float mp = 0.0, cu = 0.0, st = 0.0;
  if ((FLAGS & CLOUDS) != 0) mp = cloudCover(f.x + OFF, f.y, foot, oct);
  if ((FLAGS & CUMULUS) != 0) {
    int j = f.y < 0.0 ? 0 : f.y > TEX_H - 1.0 ? TEX_HI - 1 : int(f.y);
    cu = cumulusAt(mod(f.x + OFF, TEX_W) * KMT * cosLat(j), f.y * KMT, foot / 1000.0);
  }
  if ((FLAGS & STORM) != 0) st = stormCover(tm);
  float a = 1.0 - (1.0 - mp) * (1.0 - cu) * (1.0 - st);
  if (a < 0.004) return c;
  vec4 clv = uS[SH_CLV];
  vec2 pm = tm.xy * uS[SH_EYE].y;
  float nh = detailN(pm.x / 2400.0 + 3.1, pm.y / 2400.0 + 8.8), nb = detailN(pm.x / 9000.0 + 41.0, pm.y / 9000.0 + 5.0), th = 0.0;
  if (mp > 0.004) th = C3_STRATMIN + C3_STRATVAR * pow(mp, 0.6);
  if (cu > 0.004) th = max(th, C3_CULIFT + C3_CUTOP * clv.z * pow(cu, 0.6) * (0.7 + 0.6 * nh));
  if (st > 0.004) th = max(th, C3_STORMTH * (0.6 + 0.4 * st));
  c.a = a; c.zB = clv.x + C3_BASEVAR * (nb - 0.5) * 2.0; c.th = max(min(th * clv.y, C3_MAXTH), 60.0);
  c.tau = -log(1.0 - C3_TAUK * a) * clv.w; c.fc = cu / (mp + cu + 1e-3);
  return c;
}
float c3Bump(float x, float fc) {
  if (x <= 0.0 || x >= 1.0) return 0.0;
  float q = 1.0 - x;
  return (1.0 - fc) * 30.0 * x * x * q * q + fc * 12.0 * x * q * q;
}
float c3Dens0(C3Col c, float h) { return c.tau * c3Bump((h - c.zB) / c.th, c.fc) / c.th; }
float c3Erode(vec3 pm, float a, float x) {
  float n = 0.65 * c3n3(pm / 650.0) + 0.35 * c3n3(pm / 190.0 + 7.7);
  return smoothstep(0.0, 0.55, n - (1.0 - a) * 0.5 + 0.15 - 0.22 * x);
}
float c3SunLit(vec3 q, vec3 L, float footM) {
  float slant = max(0.06, L.z), tau = 0.0, base = uS[SH_CLV].x;
  for (int k = 0; k < (4) + uNoUnroll; k++) {
    float z = base + C3_TAPZ[k], s = min(z / slant, 165000.0);
    vec3 up2;
    mapAtG(q.x + L.x * s, q.y + L.y * s, z, up2);
    C3Col c = c3Col(up2, footM, 2);
    if (c.a > 0.004 && z > c.zB && z < c.zB + c.th) tau += c3Dens0(c, z) * C3_TAPDZ[k] / slant;
  }
  return 1.0 - C3_SHADOWK * (1.0 - exp(-tau * C3_ERODE));
}
const float WX_CELL = 4.2, WX_CBP = 0.42, WX_ANV = 1700.0;
const float WX_TSt = 5.5, WX_TSc = 6.5, WX_TCu = 9.0, WX_TCb = 40.0, WX_TAn = 3.2, WX_TAc = 2.6, WX_TAs = 3.4, WX_TNs = 16.0;
const float WX_TCi = 0.7, WX_TCc = 1.3, WX_TCs = 0.8;
const float WX_TROE = 12500.0, WX_TROP = 8500.0;
const float WX_TURNM = 0.25, WX_TURNH = 0.55;
const float WX_STD = 900.0, WX_STW = 500.0, WX_STF = 250.0;
const float WX_CGC = 7.5, WX_CGP = 0.5, WX_CGB = 1500.0, WX_CGM = 2200.0, WX_TCg = 22.0, WX_CGK = 34.0;
const int WXG_Y = 27, WXG_NX = 160, WXG_GW = 128, WXG_GH = 64, WXG_N = 96;
struct Wx {
  vec3 pc;
  float zt, zc, sea, hum, ins, sys, lift, lee, lcl, heat, tropo, hz, shSt, stTop, fogF, dry;
  float cCi, cCc, cCs, cAc, cAs, cNs, cCb, cCu, cCg;
  float lowTop, midLo, midHi, hiLo, hiHi;
  vec2 wl, wm, wh;
  vec3 ev, nv;
};
struct WxF { float mp, cu, st, cb, anv, cbid, cg, cgid; vec2 cxy; };
float wxSq(float x) { return x * x; }
float wxSeq(float a, float b, float c, float d, float keep, float s) { float up = smoothstep(a, b, s); return d > 1.0 ? up : up * (1.0 - (1.0 - keep) * smoothstep(c, d, s)); }
vec2 wxWind(float sl, float lev) {
  float a = abs(sl), w = smoothstep(0.35, 0.55, a), sg = sl < 0.0 ? -1.0 : 1.0;
  float u = 0.9 * w - 0.7 * (1.0 - w);
  u *= 1.0 - smoothstep(0.88, 0.98, a) * 1.6;
  float v = 0.22 * sin(a * 6.2832) * sg;
  float k = lev > 1.5 ? 1.9 : lev > 0.5 ? 1.3 : 1.0, tn = (lev > 1.5 ? WX_TURNH : lev > 0.5 ? WX_TURNM : 0.0) * sg;
  u *= k; v *= k;
  float c = cos(tn), s = sin(tn);
  return vec2(u * c - v * s, u * s + v * c);
}
float wxTurn(float k) { vec4 K4 = uS[SH_CLV4]; return k < 1.1 ? K4.x : k < 1.4 ? K4.y : k < 1.8 ? K4.z : K4.w; }
vec3 wxDrift(vec3 p, float k) { float a = wxTurn(k) * S_TAU, c = cos(a), s = sin(a); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
vec3 wxP(vec3 tm, float h, float lamH, float lamV, float k) { return wxDrift(tm, k) * (uS[SH_EYE].y / lamH + h / lamV); }
vec2 wxFib(vec3 tm, float k, float alongKm, float acrossKm) {
  float Rkm = uS[SH_EYE].y / 1000.0, X = fract(atan(tm.y, tm.x) / S_TAU + wxTurn(k));
  float N = 256.0 * max(1.0, floor(S_TAU * Rkm * 0.707 / (256.0 * alongKm) + 0.5));
  return vec2(X * N, clamp(tm.z, -1.0, 1.0) * Rkm / acrossKm);
}
float wxMask(float n, float cov, float soft) { return smoothstep(0.0, 1.0, (n - (1.0 - cov) + 0.5 * soft) / soft); }
float wxTrop(float sl) { return mix(WX_TROE, WX_TROP, pow(smoothstep(0.0, 1.0, abs(sl)), 1.4)); }
float wxCoarse(vec2 f) {
  float gu = fract(f.x / TEX_W) * float(WXG_GW) - 0.5, gv = clamp(f.y / (TEX_H - 1.0) * float(WXG_GH) - 0.5, 0.0, float(WXG_GH) - 1.001);
  int i0 = (int(floor(gu)) + WXG_GW) % WXG_GW, j0 = int(gv), i1 = (i0 + 1) % WXG_GW;
  float wu = fract(gu), wv = gv - float(j0);
  return mix(mix(texelFetch(uTab, ivec2(i0, WXG_Y + j0), 0).r, texelFetch(uTab, ivec2(i1, WXG_Y + j0), 0).r, wu), mix(texelFetch(uTab, ivec2(i0, WXG_Y + j0 + 1), 0).r, texelFetch(uTab, ivec2(i1, WXG_Y + j0 + 1), 0).r, wu), wv);
}
vec2 wxGround(vec2 f) {
  vec4 K5 = uS[SH_CLV5];
  float zc = wxCoarse(f);
  if (K5.z < 1.0) return vec2(zc);
  float d = S_TAU / K5.z, x = mod(fract(f.x / TEX_W) * K5.z - K5.x, K5.z), y = (f.y / (TEX_H - 1.0) - 0.5) * PI / d - K5.y, top = float(WXG_N) - 1.0;
  if (x <= 0.0 || y <= 0.0 || x >= top || y >= top) return vec2(zc);
  int i = min(int(x), WXG_N - 2), j = min(int(y), WXG_N - 2);
  float wu = x - float(i), wv = y - float(j), k = clamp(min(min(x, y), min(top - x, top - y)) / 8.0, 0.0, 1.0);
  vec2 a = texelFetch(uTab, ivec2(WXG_NX + i, WXG_Y + j), 0).rg, b = texelFetch(uTab, ivec2(WXG_NX + i + 1, WXG_Y + j), 0).rg;
  vec2 c = texelFetch(uTab, ivec2(WXG_NX + i, WXG_Y + j + 1), 0).rg, e = texelFetch(uTab, ivec2(WXG_NX + i + 1, WXG_Y + j + 1), 0).rg;
  return mix(vec2(zc), mix(mix(a, b, wu), mix(c, e, wu), wv), k);
}
void wxTerrain(vec2 f, out float zt, out vec2 gr, out float sea) {
  float fu = f.x - TEX_W * floor(f.x / TEX_W), fv = clamp(f.y, 0.0, TEX_H - 1.001);
  int i0 = min(int(fu), TEX_WI - 1), j0 = int(fv), i1 = i0 + 1 < TEX_WI ? i0 + 1 : 0;
  float wu = fu - float(i0), wv = fv - float(j0), Rm = uS[SH_EYE].y;
  float cu = TEX_W / float(WXG_GW), cv = (TEX_H - 1.0) / float(WXG_GH);
  zt = wxCoarse(f);
  float dx = S_TAU * Rm * cosLat(j0) / float(WXG_GW), dy = PI * Rm / float(WXG_GH);
  gr = vec2((wxCoarse(f + vec2(0.5 * cu, 0.0)) - wxCoarse(f - vec2(0.5 * cu, 0.0))) / dx, (wxCoarse(f + vec2(0.0, 0.5 * cv)) - wxCoarse(f - vec2(0.0, 0.5 * cv))) / dy);
  sea = mix(mix(texelFetch(uAux, ivec2(i0, j0), 0).b, texelFetch(uAux, ivec2(i1, j0), 0).b, wu), mix(texelFetch(uAux, ivec2(i0, j0 + 1), 0).b, texelFetch(uAux, ivec2(i1, j0 + 1), 0).b, wu), wv);
}
float wxSeaAt(vec2 f) {
  float fu = f.x - TEX_W * floor(f.x / TEX_W), fv = clamp(f.y, 0.0, TEX_H - 1.001);
  return texelFetch(uAux, ivec2(min(int(fu), TEX_WI - 1), int(fv)), 0).b;
}
Wx wxBroad(vec3 tm, vec2 f, float lamG, vec3 pc) {
  Wx w;
  vec4 K3 = uS[SH_CLV3];
  float sl = tm.z, al = abs(sl), Rm = uS[SH_EYE].y;
  w.pc = pc;
  float zt, sea; vec2 gr;
  wxTerrain(f, zt, gr, sea);
  float zg = wxGround(f).x;
  float rh = max(length(tm.xy), 0.05);
  w.ev = vec3(-tm.y, tm.x, 0.0) / rh; w.nv = cross(tm, w.ev);
  w.wl = wxWind(sl, 0.0); w.wm = wxWind(sl, 1.0); w.wh = wxWind(sl, 2.0);
  float cl = max(sqrt(max(1.0 - sl * sl, 0.0)), 0.2);
  float zUp = wxCoarse(f - vec2(w.wl.x / cl, w.wl.y) * 1.3);
  float seaW = 0.4 * sea + 0.15 * (wxSeaAt(f + vec2(2.5, 0.0)) + wxSeaAt(f - vec2(2.5, 0.0)) + wxSeaAt(f + vec2(0.0, 2.5)) + wxSeaAt(f - vec2(0.0, 2.5)));
  if (uS[SH_CLW4].x > 1.5) { sea = min(sea * uS[SH_CLW4].x, 1.0); seaW = min(seaW * uS[SH_CLW4].x, 1.0); }
  vec3 fc = texelFetch(uFace, ivec2(min(int(f.x - TEX_W * floor(f.x / TEX_W)), TEX_WI - 1), int(clamp(f.y, 0.0, TEX_H - 1.001))), 0).rgb;
  float dry = clamp((fc.r - fc.g) * 4.0 + (fc.r - fc.b) * 0.9 - 0.12, 0.0, 1.0) * (1.0 - sea);
  float iceG = smoothstep(0.78, 0.9, min(min(fc.r, fc.g), fc.b)) * (1.0 - sea);
  float mpB = (FLAGS & CLOUDS) != 0 ? cloudCover(f.x + OFF, f.y, 1e9, 1) : 0.0;
  float thick = K3.w, ice = K3.z;
  float tw = uS[SH_CLV7].w;
  vec3 ps = wxDrift(tm * Rm, 1.25);
  float n1 = 0.62 * c3n3(vec3(ps.xy / 1.9e6, ps.z / 1.9e6 + tw)) + 0.38 * c3n3(vec3(ps.xy / 0.75e6 + 5.1, ps.z / 0.75e6 + tw * 2.0));
  float nH = c3n3(vec3(ps.xy / 1.2e6 + 9.3, ps.z / 1.2e6 + 4.0 + tw * 0.7)), nI = c3n3(vec3(ps.xy / 0.4e6 + 2.7, ps.z / 0.4e6 + 8.1 + tw * 1.4));
  float itcz = exp(-sl * sl / 0.045), trk = exp(-wxSq((al - 0.75) / 0.2)), sub = exp(-wxSq((al - 0.45) / 0.14));
  float lift = clamp(dot(gr, w.wl) * 70.0, -1.0, 1.0), lee = clamp((zUp - zt) / 1800.0, 0.0, 1.0) * (1.0 - sea);
  float hum = 0.32 + 0.3 * itcz + 0.25 * trk - 0.28 * sub + 0.32 * seaW + 0.55 * (mpB - 0.3) - 0.42 * dry + 0.45 * (nH - 0.5) + 0.28 * max(lift, 0.0) - 0.4 * lee;
  hum += uS[SH_CLW2].z + uS[SH_CLW3].x * (1.0 - smoothstep(0.2, 0.55, al)) + uS[SH_CLW3].y * smoothstep(0.6, 0.9, al);
  hum = clamp(hum, 0.02, 1.0);
  float heat = clamp((lamG - 0.04) * 1.8, 0.0, 1.0);
  float ins = clamp(0.1 + 0.55 * heat * (1.0 - 0.55 * seaW) * (1.0 - 0.25 * dry) + 0.3 * itcz * hum + 0.3 * max(lift, 0.0) + 0.25 * (nI - 0.5) - 0.25 * iceG - 0.2 * ice, 0.0, 1.0) * (0.35 + 0.65 * sqrt(hum));
  float sR = n1 + 0.38 * (mpB - 0.3) + 0.2 * trk - 0.16 * sub + 0.1 * itcz * hum - 0.1 * dry;
  float sys = smoothstep(0.36, 0.76, sR);
  if (thick > 0.5) { sys = 1.0; hum = 1.0; ins = 0.05; }
  w.zt = zg; w.zc = zt; w.sea = sea; w.hum = hum; w.ins = ins; w.sys = sys; w.lift = lift; w.lee = lee; w.heat = heat; w.dry = dry;
  float lclB = clamp(250.0 + 2200.0 * pow(1.0 - hum, 1.3) + 400.0 * heat * (1.0 - hum * 0.5) - 420.0 * max(lift, 0.0), 120.0, 3800.0);
  float floorB = mix(600.0, 350.0, smoothstep(0.75, 0.9, hum) * smoothstep(0.08, 0.3, seaW));
  w.lcl = min(3800.0, max(floorB, lclB + min(500.0, 0.18 * max(0.0, zg - 800.0))));
  w.lcl *= 1.0 + uS[SH_CLW2].w;
  w.fogF = smoothstep(0.55, 0.9, hum) * (1.0 - heat) * (1.0 - ins);
  w.stTop = max(0.0, zt) + mix(mix(WX_STD, WX_STW, clamp(hum, 0.0, 1.0)), WX_STF, w.fogF);
  w.shSt = pow(1.0 - ins, 1.3) * (1.0 - 0.7 * smoothstep(0.7, 0.92, sys));
  w.tropo = wxTrop(sl); w.hz = w.tropo / 10500.0;
  float ns = wxSeq(0.76, 0.93, 2.0, 3.0, 1.0, sys) * smoothstep(0.3, 0.6, hum) + 0.7 * max(lift, 0.0) * smoothstep(0.55, 0.8, hum);
  w.cCi = clamp(wxSeq(0.2, 0.46, 0.62, 0.92, 0.5, sys) * (1.0 + 0.8 * ice) + 0.12 * ins * hum, 0.0, 1.0);
  w.cCs = wxSeq(0.3, 0.46, 0.62, 0.8, 0.0, sys) * 0.95;
  w.cAs = clamp(wxSeq(0.52, 0.7, 0.9, 1.0, 0.6, sys), 0.0, 1.0);
  w.cNs = clamp(ns, 0.0, 1.0);
  w.cAc = clamp((smoothstep(0.1, 0.35, sys) * (1.0 - smoothstep(0.5, 0.75, sys)) * 0.9 + 0.8 * lee) * smoothstep(0.2, 0.55, hum), 0.0, 1.0);
  w.cCc = clamp(smoothstep(0.2, 0.5, sys) * (1.0 - smoothstep(0.55, 0.8, sys)) * 0.5 * (0.5 + ice), 0.0, 1.0);
  w.cCu = clamp(ins * (1.0 - w.cNs) * smoothstep(0.15, 0.5, hum), 0.0, 1.0);
  w.cCg = thick > 0.5 ? 0.0 : WX_CGP * smoothstep(0.38, 0.62, ins) * smoothstep(0.35, 0.65, hum) * (1.0 - w.cNs);
  float rd = 1.0 - abs(2.0 * c3n3(vec3(ps.xy / 0.55e6 + 21.0, ps.z / 0.55e6 + tw * 1.6)) - 1.0);
  w.cCb = clamp(max(smoothstep(0.82, 0.95, rd) * smoothstep(0.45, 0.7, sys) * (1.0 - smoothstep(0.95, 1.0, sys)) * (0.35 + 0.65 * ins), itcz * hum * ins * 0.9) * smoothstep(0.25, 0.5, ins + 0.3 * hum), 0.0, 1.0);
  if (thick > 0.5) w.cCb = 0.0;
  w.cCi = clamp(w.cCi * (1.0 + uS[SH_CLW1].w), 0.0, 1.0);
  w.cCs = clamp(w.cCs * (1.0 + uS[SH_CLW2].y), 0.0, 1.0);
  w.cCc = clamp(w.cCc * (1.0 + uS[SH_CLW2].x), 0.0, 1.0);
  w.cAs = clamp(w.cAs * (1.0 + uS[SH_CLW1].y), 0.0, 1.0);
  w.cAc = clamp(w.cAc * (1.0 + uS[SH_CLW1].x), 0.0, 1.0);
  w.cNs = clamp(w.cNs * (1.0 + uS[SH_CLW1].z), 0.0, 1.0);
  w.cCu = clamp(w.cCu * (1.0 + uS[SH_CLW0].z), 0.0, 1.0);
  w.cCg = clamp(w.cCg * (1.0 + uS[SH_CLW0].z), 0.0, 1.0);
  w.cCb = clamp(w.cCb * (1.0 + uS[SH_CLW0].w) * (uS[SH_CLW3].w > 0.5 ? smoothstep(0.6, 0.85, al) : 1.0), 0.0, 1.0);
  float hz = w.hz;
  bool lowAny = mpB > 0.003 || w.cCu > 0.02 || w.cCg > 0.02 || w.cCb > 0.02 || w.cNs > 0.02 || (FLAGS & STORM) != 0;
  w.lowTop = !lowAny ? -1e9 : max(max(mpB > 0.003 ? max(800.0, w.lcl * 0.75 + 1400.0) : 0.0, w.cCu > 0.02 ? w.lcl + 3200.0 : 0.0),
    max(max(w.cCg > 0.02 ? w.lcl + WX_CGB + WX_CGM * 1.25 + 200.0 : 0.0, w.cCb > 0.02 ? w.tropo - zg : 0.0), w.cNs > 0.02 ? 4200.0 : 0.0));
  if (mpB <= 0.003 || w.shSt <= 0.01) w.stTop = -1e9;
  w.midLo = (w.cAc > 0.02 || w.cAs > 0.02) ? 2900.0 * hz : 1e9;
  w.midHi = (w.cAc > 0.02 || w.cAs > 0.02) ? (5100.0) * hz : -1.0;
  w.hiLo = (w.cCi > 0.02 || w.cCs > 0.02 || w.cCc > 0.02) ? 6500.0 * hz : 1e9;
  w.hiHi = (w.cCi > 0.02 || w.cCs > 0.02 || w.cCc > 0.02) ? 10300.0 * hz : -1.0;
  return w;
}
float cbCellsId(float gx, float gy, int s, float pr, float bil, float soft, out float idOut) {
  int i0 = int(floor(gx)), j0 = int(floor(gy));
  float best = 0.0;
  idOut = 0.0;
  for (int dj = -1; dj <= (1) + uNoUnroll; dj++) for (int di = -1; di <= (1) + uNoUnroll; di++) {
    int i = i0 + di, j = j0 + dj;
    if (hash3(i, j, s) > pr) continue;
    float cx = float(i) + 0.15 + 0.7 * hash3(i, j, s + 2), cy = float(j) + 0.15 + 0.7 * hash3(i, j, s + 4), R = 0.2 + 0.25 * hash3(i, j, s + 6);
    float ex = gx - cx, ey = gy - cy, d = sqrt(ex * ex + ey * ey) / R, v = (1.0 - d + 0.35 * bil) / soft;
    if (v > 0.0) { float c = v >= 1.0 ? 1.0 : v * v * (3.0 - 2.0 * v); if (c > best) { best = c; idOut = hash3(i, j, s + 8); } }
  }
  return best;
}
float cbCells(float gx, float gy, int s, float pr, float bil, float soft) { float id; return cbCellsId(gx, gy, s, pr, bil, soft, id); }
WxF wxFine(vec3 tm, vec2 f, float foot, int oct, in Wx w, float mpKnown) {
  WxF q;
  q.mp = 0.0; q.cu = 0.0; q.st = 0.0; q.cb = 0.0; q.anv = 0.0; q.cbid = 0.0; q.cg = 0.0; q.cgid = 0.0;
  int j = f.y < 0.0 ? 0 : f.y > TEX_H - 1.0 ? TEX_HI - 1 : int(f.y);
  q.cxy = vec2(mod(f.x + OFF, TEX_W) * KMT * cosLat(j), f.y * KMT);
  if (mpKnown >= 0.0) q.mp = mpKnown;
  else if ((FLAGS & CLOUDS) != 0) q.mp = cloudCover(f.x + OFF, f.y, foot, oct);
  if ((FLAGS & CUMULUS) != 0) q.cu = cumulusAt(q.cxy.x, q.cxy.y, foot / 1000.0);
  if (w.cCu > 0.02) {
    float fk = foot / 1000.0 / CU_KM, mean = 0.1 * w.cCu, own = mean;
    if (fk < 0.4) {
      float bil = detailN(q.cxy.x / 0.45 + 13.1, q.cxy.y / 0.45 + 7.7) - 0.5;
      float clus = detailN(q.cxy.x / WX_CGK + 2.3, q.cxy.y / WX_CGK + 9.1);
      own = cbCells(q.cxy.x / CU_KM, q.cxy.y / CU_KM, 601, 0.6 * w.cCu * (0.4 + 1.2 * clus), bil, 0.5 + fk * 0.8) * 0.92;
      if (fk > 0.12) own += (mean - own) * ((fk - 0.12) / 0.28);
    }
    q.cu = max(q.cu, own);
  }
  if ((FLAGS & STORM) != 0) q.st = stormCover(tm);
  if (w.cCg > 0.02) {
    float fk = foot / 1000.0 / WX_CGC, clus = detailN(q.cxy.x / WX_CGK + 2.3, q.cxy.y / WX_CGK + 9.1);
    float bil = detailN(q.cxy.x / 1.3 + 8.3, q.cxy.y / 1.3 + 4.7) - 0.5;
    if (fk < 0.6) q.cg = cbCellsId(q.cxy.x / WX_CGC, q.cxy.y / WX_CGC, 933, w.cCg * smoothstep(0.3, 0.75, clus) * 2.0, bil, 0.8 + fk, q.cgid);
  }
  if (w.cCb > 0.02) {
    float bil = detailN(q.cxy.x / 0.9 + 3.3, q.cxy.y / 0.9 + 1.7) - 0.5;
    q.cb = cbCellsId(q.cxy.x / (CU_KM * WX_CELL), q.cxy.y / (CU_KM * WX_CELL), 811, WX_CBP * w.cCb, bil, 1.15, q.cbid);
  }
  return q;
}
float wxAnvil(in WxF q, in Wx w) {
  float a = q.cb;
  for (int m = 1; m < (4) + uNoUnroll; m++) {
    float d = float(m) * 5.5 / (CU_KM * WX_CELL);
    a = max(a, cbCells(q.cxy.x / (CU_KM * WX_CELL) - w.wh.x * d, q.cxy.y / (CU_KM * WX_CELL) - w.wh.y * d, 811, WX_CBP * w.cCb, 0.0, 1.15) * (1.0 - 0.24 * float(m)));
  }
  a = max(a, cbCells(q.cxy.x / (CU_KM * WX_CELL) + w.wh.x * 0.5 * 5.5 / (CU_KM * WX_CELL), q.cxy.y / (CU_KM * WX_CELL) + w.wh.y * 0.5 * 5.5 / (CU_KM * WX_CELL), 811, WX_CBP * w.cCb, 0.0, 1.15) * 0.55);
  return a;
}
float wxH(ivec3 c) { uint h = uint(c.x) * 374761393u + uint(c.y) * 668265263u + uint(c.z) * 2147483647u; h = (h ^ (h >> 13u)) * 1274126177u; return float((h ^ (h >> 16u)) & 65535u) * 1.52587890625e-5; }
float wxN(vec3 p) {
  vec3 i = floor(p), t = p - i; t = t * t * (3.0 - 2.0 * t);
  ivec3 c = ivec3(i);
  float a = mix(mix(wxH(c), wxH(c + ivec3(1, 0, 0)), t.x), mix(wxH(c + ivec3(0, 1, 0)), wxH(c + ivec3(1, 1, 0)), t.x), t.y);
  float b = mix(mix(wxH(c + ivec3(0, 0, 1)), wxH(c + ivec3(1, 0, 1)), t.x), mix(wxH(c + ivec3(0, 1, 1)), wxH(c + ivec3(1, 1, 1)), t.x), t.y);
  return mix(a, b, t.z);
}
float wxBil(vec3 p) { return abs(2.0 * wxN(p) - 1.0); }
vec4 wxWor(vec3 p, int s) {
  ivec3 b = ivec3(floor(p - 0.5));
  float d1 = 9.0, d2 = 9.0, id = 0.0, id2 = 0.0;
  for (int k = 0; k < (2) + uNoUnroll; k++) for (int j = 0; j < (2) + uNoUnroll; j++) for (int i = 0; i < (2) + uNoUnroll; i++) {
    ivec3 g = b + ivec3(i, j, k);
    vec3 fp = vec3(g) + 0.15 + 0.7 * vec3(wxH(g + ivec3(s, 0, 0)), wxH(g + ivec3(0, s + 1, 0)), wxH(g + ivec3(0, 0, s + 2))), r = fp - p;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = wxH(g + ivec3(s + 5, s + 3, s + 1)); id2 = wxH(g + ivec3(s + 9, s + 7, s + 5)); } else if (d < d2) d2 = d;
  }
  return vec4(sqrt(d1), sqrt(d2), id, id2);
}
float wxProf(float x, float a, float b) { return x <= 0.0 || x >= 1.0 ? 0.0 : smoothstep(0.0, a, x) * (1.0 - smoothstep(b, 1.0, x)); }
vec4 wxDens(vec3 pm, vec3 tm, float h, in Wx w, in WxF q, int oct) {
  float rho = 0.0, dark = 0.0, ice = 0.0, rain = 0.0;
  float g = h - w.zt, hz = w.hz, clvw = uS[SH_CLV].w, Rm = uS[SH_EYE].y;
  vec2 cxy = q.cxy;
  if (g > -800.0 && (g < w.lowTop || h < w.stTop)) {
    float mp = q.mp;
    if (mp > 0.01 && w.shSt > 0.01 && h < w.stTop) {
      float th = 260.0 + 420.0 * pow(mp, 0.6), zb = max(w.stTop - th, w.zt + 250.0 * (1.0 - max(w.fogF, w.sea))), x = (h - zb) / max(w.stTop - zb, 1.0);
      x = mix(x, max(x, 0.4), w.fogF);
      if (w.stTop - zb > 60.0 && x > 0.0 && x < 1.0) {
        float cov = clamp(mp * w.shSt * 1.35 * (1.0 + uS[SH_CLW0].x), 0.0, 1.0);
        float n = 0.7 * wxN(wxP(tm, h, 3000.0, 450.0, 1.0)) + 0.3 * wxN(wxP(tm, h, 700.0, 220.0, 1.0) + 3.7);
        rho += cov > 0.01 ? WX_TSt / (0.62 * th) * wxProf(x, 0.3, 0.9) * wxMask(n, cov, 0.55) : 0.0;
      }
    }
    if (mp > 0.01 && w.shSt < 0.99) {
      float gb = max(500.0, w.lcl * 0.75 + 250.0), th = 420.0 + 520.0 * pow(mp, 0.7), x = (g - gb) / th;
      if (x > 0.0 && x < 1.0) {
        float cov = clamp((mp * (1.0 - w.shSt) * 1.3 + 0.1 * w.ins) * (1.0 + uS[SH_CLW0].y), 0.0, 1.0);
        vec3 pc = wxP(tm, h, 3600.0, 2600.0, 1.0);
        vec3 pw = pc + 0.5 * vec3(wxN(pc * 0.4 + 1.7) - 0.5, wxN(pc * 0.4 + 8.3) - 0.5, 0.0);
        vec4 wo = wxWor(pw, 51);
        float edge = wo.y - wo.x;
        float open = mix(0.62, -0.18, cov);
        float mk = smoothstep(open, open + 0.2, edge + 0.3 * (wxN(pc * 2.1) - 0.5));
        float ht = clamp(0.5 + 0.9 * (0.5 - wo.x) + 0.35 * (wo.z - 0.5), 0.25, 1.0);
        vec3 pb = wxP(tm, h, 700.0, 500.0, 1.0);
        float bil = 0.6 * wxBil(pb) + 0.4 * wxBil(pb * 2.7 + 3.1);
        float xr = x / ht;
        float prof = smoothstep(0.0, 0.06, x) * (1.0 - smoothstep(0.55, 1.0, xr + 0.5 * (0.5 - bil) * xr));
        rho += WX_TSc / (0.5 * th) * prof * mk * smoothstep(0.12, 0.5, bil + 0.55 * mk - 0.18);
      }
    }
    if (q.cu > 0.01) {
      float nh = c3n3(pm / 2400.0), th = (300.0 + 1500.0 * uS[SH_CLV].z * pow(q.cu, 0.6) * (0.7 + 0.6 * nh)) * (0.35 + 0.9 * w.ins) * min(uS[SH_CLV].y, 1.2), T = min(th, 6000.0), x = (g - w.lcl) / T;
      if (x > 0.0 && x < 1.0) {
        float tau = -log(1.0 - C3_TAUK * q.cu) * clvw * WX_TCu / 4.0;
        vec3 pd = wxDrift(tm, 1.0) * (Rm + h);
        float b = 0.5 * wxBil(pd / 900.0) + 0.3 * wxBil(pd / 340.0 + 4.1) + 0.2 * wxBil(pd / 130.0 + 9.7);
        float dome = pow(q.cu, 0.45);
        float xt = x / max(dome * (0.72 + 0.6 * (b - 0.4)), 0.1);
        float prof = smoothstep(0.0, 0.04, x) * (1.0 - smoothstep(0.6, 1.0, xt));
        float side = smoothstep(0.2, 0.5, q.cu + 0.85 * (b - 0.42) - 0.55 * x);
        rho += tau / T * 1.7 / (dome + 0.25) * prof * side;
      }
    }
    if (q.st > 0.01) {
      float zB = uS[SH_CLV].x, th = 1500.0 * (0.6 + 0.4 * q.st) * uS[SH_CLV].y, x = (h - zB) / th;
      if (x > 0.0 && x < 1.0) { float d = c3Bump(x, 0.0) * (-log(1.0 - C3_TAUK * q.st) * clvw) / th * C3_ERODE * c3Erode(pm, q.st, x); rho += d; dark += d; }
    }
    if (q.cg > 0.02) {
      float th = WX_CGB + WX_CGM * q.cg * (0.75 + 0.5 * fract(q.cgid * 5.3)), x = (g - w.lcl) / th;
      if (x > 0.0 && x < 1.0) {
        vec3 pd = wxDrift(tm, 1.0) * (Rm + h);
        float b = 0.5 * wxBil(pd / 1400.0) + 0.3 * wxBil(pd / 500.0 + 2.3) + 0.2 * wxBil(pd / 190.0 + 7.1);
        float core = q.cg * (1.25 - 0.45 * x) * (1.0 - 0.45 * x * x * x * x);
        float m = smoothstep(0.12, 0.34, core + 0.8 * (b - 0.42) + 0.08 * (1.0 - x));
        float d = WX_TCg / th * 1.6 * smoothstep(0.0, 0.03, x) * (1.0 - smoothstep(0.9, 1.0, x)) * m;
        rho += d; dark += d * 0.55 * (1.0 - smoothstep(0.0, 0.18, x));
      }
    }
    if (w.cCb > 0.02 && q.cb > 0.02) {
      float gb = w.lcl * 0.9 + 250.0, top = gb + (w.tropo - w.zt - gb) * (0.45 + 0.55 * pow(q.cb, 0.55) * (0.6 + 0.4 * w.cCb)), x = (g - gb) / (top - gb);
      if (x > 0.0 && x < 1.0) {
        vec3 pd = wxDrift(tm, 1.0) * (Rm + h);
        float b = 0.5 * wxBil(pd / 2300.0) + 0.3 * wxBil(pd / 820.0 + 6.1) + 0.2 * wxBil(pd / 300.0 + 2.7);
        float core = q.cb * (1.22 - 0.3 * x) * (1.0 - 0.55 * pow(x, 5.0));
        float m = smoothstep(0.14, 0.36, core + 0.85 * (b - 0.42) + 0.1 * (1.0 - x));
        float d = WX_TCb / (top - gb) * 1.6 * (0.25 + 0.75 * smoothstep(0.0, 0.05, x)) * (1.0 - smoothstep(0.93, 1.0, x)) * m;
        rho += d; dark += d * (1.0 - smoothstep(0.0, 0.7, x) * 0.6) * (1.0 - 0.7 * smoothstep(0.0, 0.1, x));
        dark += d * 0.7 * (1.0 - smoothstep(0.0, 0.09, x));
      }
      if (g < gb + 200.0 && g > 0.0) {
        float rm = smoothstep(0.35, 0.8, q.cb) * (1.0 - smoothstep(0.0, gb, g));
        float d = rm * 0.0011 * smoothstep(0.35, 0.75, wxN(wxP(tm, h, 140.0, 4000.0, 1.0) + 9.9));
        rho += d; rain += d;
      }
    }
    if (w.cNs > 0.02 && g < 4800.0) {
      float zb = w.zt + 250.0 + 250.0 * (1.0 - w.hum), top = w.zt + 4200.0 * (0.7 + 0.3 * w.sys) * hz, x = (h - zb) / (top - zb);
      float nn = 0.65 * wxN(wxP(tm, h, 2800.0, 900.0, 1.25)) + 0.35 * wxN(wxP(tm, h, 800.0, 360.0, 1.25) + 4.4);
      if (x > 0.0 && x < 1.0) {
        float d = WX_TNs / (0.7 * (top - zb)) * wxProf(x, 0.2, 0.6) * wxMask(nn, w.cNs, 0.7);
        rho += d; dark += d;
      }
      if (h > w.zt && h < zb) {
        float d = w.cNs * 0.0005 * smoothstep(0.3, 0.7, wxN(wxP(tm, h, 200.0, 3000.0, 1.0) + 1.3)) * (1.0 - smoothstep(w.zt + 40.0, zb, h));
        rho += d; rain += d; dark += d * 0.5;
      }
    }
  }
  if (w.cCb > 0.02 && g > w.tropo - w.zt - WX_ANV * 1.2) {
    float ta = w.tropo - w.zt, x = (g - (ta - WX_ANV)) / WX_ANV;
    if (x > 0.0 && x < 1.0) {
      float a = wxAnvil(q, w);
      if (a > 0.02) {
        vec2 fb = wxFib(tm, 2.0, 4.0, 1.1);
        float n = 0.55 * wxN(vec3(fb, h / 400.0)) + 0.45 * wxN(wxP(tm, h, 600.0, 320.0, 2.0) + 3.1);
        float under = smoothstep(0.0, 0.45, x + 0.5 * (a - 0.55) + 0.3 * (n - 0.5)), topf = 1.0 - smoothstep(0.8, 0.96, x);
        float d = WX_TAn / (0.5 * WX_ANV) * under * topf * wxMask(n, a, 0.5);
        rho += d; ice += d;
      }
    }
  }
  if (h > w.midLo && h < w.midHi) {
    if (w.cAc > 0.02) {
      float wave = 140.0 * sin(dot(cxy, vec2(w.wm.y, -w.wm.x)) * 0.8) * (1.0 - w.lee * 0.6);
      float x = (h - (3700.0 * hz + wave)) / 480.0;
      if (x > 0.0 && x < 1.0) {
        vec3 pc = wxP(tm, h, 520.0, 380.0, 1.5);
        vec4 wo = wxWor(pc, 71);
        vec2 fb = wxFib(tm, 1.5, 1.0, 1.0), pr = normalize(vec2(-w.wm.y, w.wm.x) + 1e-4);
        float rows = 0.5 + 0.5 * sin(6.2832 * dot(fb, pr) / 2.4 + 5.0 * (wxN(vec3(fb / 6.0, 1.0)) - 0.5));
        float pch = wxN(wxP(tm, h, 14000.0, 14000.0, 1.5) + 8.8);
        float pm1 = clamp(1.0 - wo.x / 0.78, 0.0, 1.0);
        float cv = clamp(w.cAc * (0.35 + 1.1 * pch), 0.0, 1.0);
        float lens = wxN(vec3(fb / 3.0, h / 300.0));
        float puff = smoothstep(0.1, 0.5, pm1 * mix(1.0, 0.45 + 0.9 * rows, 0.7) - (1.0 - cv) * 0.7 + 0.25 * (wxBil(pc * 3.1) - 0.4));
        float m = mix(puff, wxMask(lens, cv, 0.3), w.lee * 0.65);
        float xt = x / (0.4 + 0.6 * pm1);
        float prof = smoothstep(0.0, 0.1, x) * (1.0 - smoothstep(0.5, 1.0, xt));
        rho += WX_TAc / (0.42 * 480.0) * prof * m * (0.45 + 0.9 * pm1);
      }
    }
    if (w.cAs > 0.02) {
      float x = (h - 3300.0 * hz) / (1500.0 * hz);
      if (x > 0.0 && x < 1.0) {
        float n = 0.6 * wxN(wxP(tm, h, 7500.0, 1800.0, 1.5) + 2.2) + 0.28 * wxN(wxP(tm, h, 1900.0, 700.0, 1.5)) + 0.12 * wxN(wxP(tm, h, 520.0, 300.0, 1.5) + 5.0);
        float th = smoothstep(0.0, 1.0, ((n - 0.5) * 3.4 + 0.5 - (1.0 - w.cAs) * 0.95 + 0.06) / 0.62);
        float d = WX_TAs / (0.62 * 1500.0 * hz) * wxProf(x, 0.3, 0.5) * (0.04 + 1.1 * th * th);
        rho += d; dark += d * 0.35;
      }
    }
  }
  if (h > w.hiLo && h < w.hiHi) {
    if (w.cCi > 0.02) {
      float x = (h - 8600.0 * hz) / (1300.0 * hz);
      if (x > 0.0 && x < 1.0) {
        vec2 fb = wxFib(tm, 2.0, 7.0, 0.2);
        float hookZone = smoothstep(0.35, 0.75, wxN(vec3(fb.x / 9.0 + 7.0, fb.y / 160.0, 3.0)));
        float curl = 3.2 * (wxN(vec3(fb.x / 4.0, fb.y / 50.0, h / 9000.0)) - 0.5) * hookZone * 4.0 + 6.0 * (wxN(vec3(fb.x / 14.0, fb.y / 70.0, 5.0)) - 0.5);
        float r1 = 1.0 - abs(2.0 * wxN(vec3(fb.x / 4.5, fb.y / 1.6 + curl, h / 6000.0)) - 1.0);
        float r2 = 1.0 - abs(2.0 * wxN(vec3(fb.x / 1.8 + 9.0, fb.y * 1.7 + curl * 2.2, h / 3500.0)) - 1.0);
        float fib = 0.7 * r1 * r1 * r1 * r1 + 0.3 * r2 * r2 * r2;
        float pch = wxN(vec3(fb.x / 22.0 + 5.0, fb.y / 250.0, h / 20000.0));
        float cv = clamp(w.cCi * (0.4 + 1.0 * pch), 0.0, 1.0);
        float d = WX_TCi / (0.6 * 1300.0 * hz) * wxProf(x, 0.3, 0.5) * smoothstep(0.1, 0.5, fib * (0.35 + 1.2 * cv) - (1.0 - cv) * 0.3);
        rho += d; ice += d;
      }
    }
    if (w.cCc > 0.02) {
      float x = (h - 6900.0 * hz) / (420.0 * hz);
      if (x > 0.0 && x < 1.0) {
        vec3 pc = wxP(tm, h, 520.0, 300.0, 2.0);
        vec4 wo = wxWor(pc, 91);
        vec2 fb = wxFib(tm, 2.0, 1.0, 1.0), pr = normalize(vec2(-w.wh.y, w.wh.x) + 1e-4);
        float rip = 0.5 + 0.5 * sin(6.2832 * dot(fb, pr) / 1.6 + 6.0 * (wxN(vec3(fb / 5.0, 2.0)) - 0.5));
        float pch = wxN(wxP(tm, h, 9000.0, 9000.0, 2.0) + 11.0);
        float cv = clamp(w.cCc * (0.5 + 1.8 * pch), 0.0, 1.0);
        float gr = clamp(1.0 - wo.x / 0.75, 0.0, 1.0);
        float d = WX_TCc / (0.5 * 420.0 * hz) * wxProf(x, 0.3, 0.6) * smoothstep(0.2, 0.55, gr * (0.35 + 0.9 * rip) - (1.0 - cv) * 0.55);
        rho += d; ice += d;
      }
    }
    if (w.cCs > 0.02) {
      float x = (h - 7500.0 * hz) / (1100.0 * hz);
      if (x > 0.0 && x < 1.0) {
        float n = 0.8 * wxN(wxP(tm, h, 12000.0, 2200.0, 2.0) + 6.0) + 0.2 * wxN(wxP(tm, h, 2600.0, 900.0, 2.0));
        float d = WX_TCs / (0.62 * 1100.0 * hz) * wxProf(x, 0.35, 0.5) * (0.3 + 0.7 * smoothstep(0.2, 0.8, (n - 0.5) * 2.0 + 0.5)) * smoothstep(0.0, 0.5, w.cCs);
        rho += d; ice += d;
      }
    }
  }
  return vec4(rho, dark, ice, rain);
}
float c3SunLitG(vec3 q, vec3 L, float footM, float gz) {
  float slant = max(0.06, L.z), tau = 0.0;
  vec3 up0;
  mapAtG(q.x, q.y, gz, up0);
  vec2 uv0 = texUVG(up0);
  float hz = wxTrop(toMap(up0).z) / 10500.0;
  float zl = gz;
  if (gz > 0.5) zl = wxGround(uv0).x;
  for (int k = 0; k < (7) + uNoUnroll; k++) {
    float z = k == 0 ? zl + 350.0 : k == 1 ? zl + 1100.0 : k == 2 ? zl + 2400.0 : k == 3 ? 4050.0 * hz : k == 4 ? 7110.0 * hz : k == 5 ? 8050.0 * hz : 9250.0 * hz;
    float dz = k == 0 ? 500.0 : k == 1 ? 900.0 : k == 2 ? 1700.0 : k == 3 ? 1100.0 * hz : k == 4 ? 300.0 * hz : k == 5 ? 700.0 * hz : 780.0 * hz;
    float s = min(max(z - zl, 60.0) / slant, 165000.0);
    vec3 up2;
    mapAtG(q.x + L.x * s, q.y + L.y * s, z, up2);
    vec2 uv2 = texUVG(up2);
    vec3 tm = toMap(up2);
    Wx w = wxBroad(tm, uv2, dot(L, up2), up2);
    WxF fq = wxFine(tm, uv2, footM, 2, w, -1.0);
    vec4 d = wxDens(tm * (uS[SH_EYE].y + z), tm, z, w, fq, 2);
    float dx = d.x * dz / slant * (k >= 4 ? 0.25 : 1.0);
    tau += dx >= 0.0 && dx < 60.0 ? dx : 0.0;
  }
  return 1.0 - C3_SHADOWK * (1.0 - exp(-min(tau, 60.0) * C3_ERODE));
}
float c3SunLitL(vec3 q, vec3 L, float footM) { return c3SunLitG(q, L, footM, 0.0); }
float c3SunLitX(vec3 q, vec3 L, float footM) { return uS[SH_CLV3].x > 0.5 ? c3SunLitL(q, L, footM) : c3SunLit(q, L, footM); }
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
    lit = (fl & SF_C3D) != 0 ? c3SunLitX(q, L, max(foot0, SHADE_FOOT)) : 1.0 - 0.72 * cloudAt(uv2.x, uv2.y, up2, max(foot0, SHADE_FOOT), 3);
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
const float LK_F0 = 0.05, LK_F90 = 0.67, LK_FPOW = 3.0, LK_SLOPE = 2.4, LK_FMIN = 0.55, LK_FMAX = 1.7;
const float LK_STLIT = 0.8, LK_STSLOPE = 0.5, LK_STHAZE = 2.5;
const float LK_SLOPEG = 3.2, LK_SFAR = 1.2, LK_HK = 0.4, LK_SSS = 0.55, LK_GRAIN = 0.22, LK_GLIT = 0.85, LK_FS2 = 0.0005, LK_CELL = 0.75;
vec2 gXY = vec2(0.0);
float gFoot = 1.0;
float gH = 0.0;
float slopeGain(float foot) { return LK_SLOPEG * (1.0 + LK_SFAR * smv((foot - 0.3) / 1.7)); }
float heightLight(float h, float amax) { return 1.0 + LK_HK * clamp(h / max(amax, 0.3), -1.0, 1.0); }
bool lookOn() { return uS[SH_LOOK].x > 0.5; }
float lookFresnel(float c, float F) { return max(F, LK_F0 + (LK_F90 - LK_F0) * pow(1.0 - clamp(c, 0.0, 1.0), LK_FPOW)); }
float faceLight(float lamN, float lam) { return clamp(1.0 + LK_SLOPE * (lamN - lam), LK_FMIN, LK_FMAX); }
float h21(float x, float y) {
  vec3 p = fract(vec3(x * 0.1031, y * 0.1030, x * 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
vec2 facetSlope(vec2 xy, float s, float sig2) {
  vec2 c = floor(xy / s);
  float a = max(1e-6, h21(c.x + 0.5, c.y + 0.5)), b = h21(c.x + 17.3, c.y + 41.7);
  float r = sqrt(-2.0 * log(a)) * sqrt(max(0.0, sig2) * 0.5);
  return r * vec2(cos(6.283185307 * b), sin(6.283185307 * b));
}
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
float glitter(vec3 n, vec3 v, vec3 Ld, float mu, float sig2) {
  float lf = log2(max(gFoot * LK_CELL, 0.02) / 0.02), l0 = floor(lf), w1 = lf - l0, g = 0.0;
  vec3 ta = normalize(vec3(1.0, 0.0, -n.x / max(n.z, 0.05))), tb = normalize(cross(n, ta));
  for (int i = 0; i < (2) + uNoUnroll; i++) {
    float s = 0.02 * exp2(l0 + float(i));
    vec2 sl = facetSlope(gXY, s, sig2);
    vec3 nf = normalize(n - ta * sl.x - tb * sl.y);
    g += (i == 0 ? 1.0 - w1 : w1) * facetGlint(nf, v, Ld, mu, LK_FS2);
  }
  return g;
}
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
        if (lookOn()) gl = mix(gl, glitter(n, v, L, mu, s2) * lit, LK_GLIT);
        float K = glintK(gl);
        int q = int((lam > 1.0 ? 1.0 : lam) * 255.0);
        vec3 sun = texelFetch(uTab, ivec2(q, TAB_SUN), 0).rgb;
        c += vec3(sun.x > c.x ? (sun.x - c.x) * K : 0.0, sun.y > c.y ? (sun.y - c.y) * K : 0.0, sun.z > c.z ? (sun.z - c.z) * K : 0.0);
      }
    }
  }
  if (lookOn() && uS[SH_LOOK].z > 0.0) {
    vec3 Lm = uS[SH_LOOK2].xyz, hm = normalize(Lm - v);
    float cm = max(dot(hm, n), 1e-3), em = (1.0 - cm * cm) / (cm * cm) / (max(sig2, 0.0004) * 4.0 + LK_FS2);
    if (dot(Lm, u) > 0.0 && em < 12.0) {
      float gm = glitter(n, v, Lm, mu, max(sig2, 0.0004)) * lit * uS[SH_LOOK].z;
      float Km = glintK(gm * 0.35);
      c += max(uS[SH_LOOK3].rgb - c, vec3(0.0)) * Km;
    }
  }
  if (whitecap > 0.0) { float w = whitecap * 0.6, fl = FOAM_A * 255.0 * E + 0.1 * SKY.z; c += vec3(fl - c.x, fl - c.y, fl * 1.02 - c.z) * w; }
  Fout = F;
  return c;
}
float fade2G(float x, float y, float t) {
  float fr = t - floor(t), a = detailN(x + floor(t) * 17.3, y), b = detailN(x + floor(t + 1.0) * 17.3, y);
  return a + (b - a) * fr * fr * (3.0 - 2.0 * fr);
}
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
    U = mix(U, STORM_U, gStorm); streak = smv((U - 6.5) / 5.0); spumeK = smv((U - 16.0) / 6.0);
    wd = normalize(mix(wd, STORM_DIR, gStorm));
  }
  if (streak > 0.0) {
    float across = -wd.y * xy.x + wd.x * xy.y, alongW = wd.x * xy.x + wd.y * xy.y;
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
  if ((fl & SF_BALLAIR) != 0 && wOrb > 0.0) {
    vec4 hb = hazeOver(s2.z, mu, u, v, L, uS[SH_SKY].xyz, uS[SH_SKY].w);
    c += (c0 + (hb.xyz - c0) * hb.w - c) * wOrb;
  }
  if (wOrb > 0.0) {
    float m1 = 1.0 - mu;
    if ((fl & SF_LIMB) != 0) { float lw = m1 * sqrt(sqrt(m1)) * 0.85 * clamp(lamG * 1.3 + 0.45, 0.0, 1.0) * wOrb; c += (uS[SH_LIMB].xyz - c) * lw; }
    if ((fl & SF_RIM) != 0) { float rim = m1 * m1 * m1 * atmo * clamp(lamG + 0.35, 0.0, 1.0) * wOrb; c += (uS[SH_RIM].xyz - c) * rim; }
    if ((fl & SF_RIM) != 0) { float wb = fsBack(FSD, dot(v, L), m1 * m1 * m1, lamG) * wOrb; if (wb > 0.0) c += mix(uS[SH_RIM].xyz, FS_TINT, FS_TINTK) * wb; }
  }
  return c;
}
vec4 nodeSlow(vec2 cxy, out bool ok) {
  float gx = cxy.x / 4.0, gy = cxy.y / 4.0;
  int i = clamp(int(floor(gx)), 0, NG_W - 2), j = clamp(int(floor(gy)), 0, NG_H - 2);
  float a = gx - float(i), b = gy - float(j);
  vec4 s = vec4(0.0);
  ok = true;
  for (int q = 0; q < (4) + uNoUnroll; q++) {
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
  for (int q = 0; q < (4) + uNoUnroll; q++) {
    ivec2 p = ivec2(i + (q & 1), j + (q >> 1));
    vec4 f = texelFetch(uNodeF, p, 0);
    if (f.w < 0.5) ok = false;
    if (f.w > 1.5) shelf = true;
    float w = ((q & 1) == 1 ? a : 1.0 - a) * ((q >> 1) == 1 ? b : 1.0 - b);
    s += f.rgb * w;
  }
  return s;
}
void seaInit() {
  FLAGS = int(uO[11].w);
  KM = uO[8].y; KSEED = uO[8].z;
  SEAK = uO[14].y; OFF = uO[14].z; FSD = uO[12].w;
  CU = uO[15].x; CUP = uO[15].y; CUMEAN = uO[15].z; KMT = uO[15].w;
}
vec3 seaPixel(vec3 q, vec4 nv, bool nvOk, vec2 cxy, float blockIn, out float izOver) {
  izOver = 0.0;
  vec3 E = eyeP(), v0 = q - E;
  float dist = length(v0), H = uS[SH_EYE].x, Rm = uS[SH_EYE].y;
  vec3 cf = uS[SH_CF].xyz, cr = uS[SH_CR].xyz, cu = uS[SH_CU].xyz;
  float tf = dot(v0, cf);
  vec3 v = v0 / dist, vc = v0 / tf;
  float ul = sqrt(q.x * q.x + q.y * q.y + (Rm + q.z) * (Rm + q.z));
  vec3 u = vec3(q.x, q.y, Rm + q.z) / ul;
  vec3 L = uS[SH_L].xyz;
  float mu = max(-dot(v, u), 0.0005);
  float lamG = dot(L, u), foot0 = dist / uS[SH_VIEW].w, rho = sqrt(q.x * q.x + q.y * q.y);
  float footA = foot0 / slantG(mu);
  float blockN = footA >= 3.0 ? 4.0 : footA >= 0.3 ? 2.0 : 1.0;
  int fl = int(uS[SH_FLG].x + 0.5);
  bool waves = (fl & SF_WAVES) != 0, above = (fl & SF_ABOVE) != 0 && (fl & SF_NCLOUD) == 0, clouds = (fl & SF_CLOUDS) != 0;
  float wFar = !waves || rho >= S_FAR_M ? 1.0 : smv((footA - S_FOOT_NEAR) / (S_FOOT_FAR - S_FOOT_NEAR));
  float sheetK = uS[SH_SKY2].w, F1 = uS[SH_VIEW].w;
  vec4 cc = uS[SH_CCOL];
  vec3 CCc = cc.xyz;
  vec3 nearC = vec3(0.0), farC = vec3(0.0);
  float nearIz = 0.0;
  gStorm = 0.0;
  {
    vec4 PL0s = uS[SH_PL0], PL1s = uS[SH_PL1];
    vec2 d = vec2(PL0s.z * q.x + PL0s.w * q.y, PL1s.x * q.x + PL1s.y * q.y);
    for (int ks = 0; ks < (MAXA) + uNoUnroll; ks++) { if (ks >= int(uS[SH_GRID2].z + 0.5)) break; if (anA(ks, AN_S).w > 0.5) gStorm = anStorm(ks, d); }
  }
  if (wFar < 1.0) {
    vec4 PL0 = uS[SH_PL0], PL1 = uS[SH_PL1];
    vec2 d = vec2(PL0.z * q.x + PL0.w * q.y, PL1.x * q.x + PL1.y * q.y);
    vec2 xy = vec2(PL0.x, PL0.y) + d;
    vec2 fuv = vec2(PL1.z + uS[SH_DF].x * q.x + uS[SH_DF].y * q.y, PL1.w + uS[SH_DF].z * q.x + uS[SH_DF].w * q.y);
    float slide = uS[SH_EYE].w, foot = sqrt(footA * footA + slide * slide);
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
    if (nvOk) sl = nv; else sl = nearClouds(q, tf, v, u, mu, foot0, fuv);
    float lit = sl.x, mir = sl.y, Ublk = sl.z, mot = sl.w;
    if (lookOn() && gStorm > 0.0) lit *= 1.0 - LK_STLIT * gStorm;
    if (rho > S_FAR_M / 3.0) {
      float wF = smv((rho - S_FAR_M / 3.0) / ((S_FAR_M * 2.0) / 3.0));
      Upix += (Ublk - Upix) * wF;
      sig2 += (coxMunkG(Upix) - cm0) * wF;
    }
    sig2 = max(sig2, uS[SH_LIQ].y);
    float wcap = (Upix == Uw && gStorm <= 0.0 ? uS[SH_WIND2].z : whitecapCoverG(Upix)) * noSea;
    float sg = lookOn() ? slopeGain(foot) * (1.0 + LK_STSLOPE * gStorm) : 1.0;
    vec3 n = normalize(vec3(u.x - sx * sg, u.y - sy * sg, u.z));
    float depC = dep, hdn = shelfDepth(toMap(u), dist / (uS[SH_VIEW].z * Rm));
    if (hdn >= 0.0 && hdn < depC) depC = hdn;
    float depthM = depC + h, n2w = uO[OH_LIQA].w * uO[OH_LIQA].w, cvw = sqrt(max(0.0, 1.0 - (1.0 - mu * mu) / n2w)), csw = sqrt(max(0.0, 1.0 - (1.0 - lamG * lamG) / n2w));
    float rockB = 0.35;
    if (depthM < 60.0) {
      rockB = bedRockFar(toMap(u), foot0);
      float cell = 24.0;
      for (int q = 0; q < (2) + uNoUnroll; q++) {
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
    vec4 clk = uS[SH_TIME];
    if (depthM < 2.6) {
      float lace = fade2G(xy.x * 0.44 + 57.0, xy.y * 0.44, clk.y) + 0.2 * sin(depthM * 3.0 + h * 2.0 - clk.w);
      shoreF = (1.0 - smv((depthM - 0.1) / 2.3)) * smv((lace - 0.3) / max(0.08, min(0.4, foot * 0.4)));
    }
    vec2 cg;
    if (coastAt(xy, cg)) {
      float sf = coastTex(0, cg).g;
      if (sf > 0.0) surfV = sf * smv(0.35 + h / uS[SH_FLG].z) * smv((fade2G(xy.x * 0.3 + 7.0, xy.y * 0.3 + 101.0, clk.z) + sf - 0.55) / max(0.2, min(0.5, foot * 0.2)));
    }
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
    vec3 lampC = vec3(0.0);
    float pool = 0.0;
    for (int i = 0; i < (MAXLAMP) + uNoUnroll; i++) {
      vec4 A = uS[SH_LAMPS + 2 * i], B = uS[SH_LAMPS + 2 * i + 1];
      if (B.w == 0.0) continue;
      vec3 a = vec3(q.x - A.x, q.y - A.y, (q.z - H) - A.z);
      float dl = length(a);
      if (dl > A.w || dl < 0.01) continue;
      float cone = lsCone(dot(a, B.xyz) / dl, S_CONE_O, S_CONE_I), fc = -dot(a, n) / dl + S_LAMP_FACE;
      pool += B.w * lsRange(dl, A.w, 0.3) * cone * clamp(fc, 0.0, 1.0);
    }
    c += S_LAMP_TINT * (S_LAMP_K * pool);
    float fk = uS[SH_STORM2].z;
    if (fk > 0.01) {
      vec2 bp = uS[SH_STORM3].xy;
      vec3 bl = vec3(bp, 500.0) - vec3(q.xy, 0.0);
      float db = length(bl), att = 0.25 + 0.75 / (1.0 + (db / 2600.0) * (db / 2600.0));
      vec3 bn = bl / db, hv = normalize(bn - v);
      float face = max(dot(n, bn), 0.0), spec = pow(max(dot(n, hv), 0.0), 90.0);
      c += FLASH_C * (fk * att * (26.0 * face + 210.0 * spec + 130.0 * F0));
    }
    if (mir > 0.0 && F0 > 0.03) {
      float shC = 0.03 + lsSunSoft(L.z), ca = mir * F0 * 0.85;
      c += vec3(CCc.x * shC * 0.85 - c.x * 0.5, CCc.y * shC * 0.85 - c.y * 0.5, CCc.z * shC * 0.87 - c.z * 0.5) * ca;
    }
    if (h > 0.0 && L.z > 0.0) {
      float vh = sqrt(v.x * v.x + v.y * v.y), toward = (v.x * L.x + v.y * L.y) / ((vh > 0.0 ? vh : 1.0) * uS[SH_L].w);
      if (toward > 0.0) {
        float k2 = toward * toward, crest = min(1.0, h / uS[SH_FLG].z) * k2 * k2 * 0.55 * lit * min(1.0, L.z * 4.0) * exp(-uO[OH_LIQB].g * 1.5);
        c += uO[OH_LIQC].rgb * crest;
      }
    }
    float direct = lit >= 1.0 ? 1.0 : lit > 0.28 ? (lit - 0.28) / 0.72 : 0.0;
    float foam = foamG(xy, foot, foot0, wfo, shoreF, surfV);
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
    vec3 tm = toMap(u), wm = toMap(v), Lt = uS[SH_LT].xyz;
    vec2 fuv2 = texUVG(tm);
    bool fok;
    bool fsh;
    vec3 fc = nodeFar(cxy, fok, fsh);
    float hd = shelfDepth(tm, dist / (uS[SH_VIEW].z * Rm));
    if (!fok || fsh || (hd >= 0.0 && hd < SHELF_M) || depthAt(fuv2.x, fuv2.y) < SHELF_M) fc = seaFar(tm, fuv2.x, fuv2.y, wm, Lt, foot0, 0.0);
    float a = 0.0;
    if (above && clouds) {
      a = cloudSheet(tm, fuv2.x, fuv2.y, wm, foot0 * (blockN > 1.0 ? blockN * 1.6 : 1.0)) * sheetK;
      if (a > 0.0) { float sh = 0.03 + lsSunSoft(lamG); fc += (CCc * sh - fc) * a; }
    }
    if (wFar >= 1.0 && a > 0.5 && above) izOver = 1.0 / max(1.0, tf - min(165000.0, CLOUD_H / mu) / length(vc));
    if (lookOn() && gStorm > 0.0) fc *= 1.0 - 0.35 * LK_STLIT * gStorm;
    farC = fc;
  }
  vec3 c = wFar >= 1.0 ? farC : wFar <= 0.0 ? nearC : nearC + (farC - nearC) * wFar;
  if (wFar < 1.0 && nearIz > 0.0) izOver = max(izOver, nearIz);
  float hzD = lookOn() && gStorm > 0.0 ? dist * (1.0 + (1.0 / max(uS[SH_LOOK3].w, 0.05) * LK_STHAZE - 1.0) * gStorm) : dist;
  return seaAir(c, hzD, v, u, max(0.0, q.z), mu, lamG);
}
vec4 colorOut(vec3 c) { return vec4(floor(clamp(c, 0.0, 255.0)) / 255.0, 1.0); }
void main() {
  if (hoBall(ivec2(gl_FragCoord.xy))) discard;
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
}