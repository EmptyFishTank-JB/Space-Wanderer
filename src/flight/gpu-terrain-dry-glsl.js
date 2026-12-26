// The dry landforms on the card: drylands.js, line for line (same numbers, same order), for gpu-terrain-glsl.js LAND_LIB (it uses its gnoise, layerKey, hmix, gCi and smth). The regions come in
// uDry, one row a region of four texels (drylands.js packRegions). dryDamp() and dryLand() are called by terrain3At; dryLand also leaves the card's marks in gDry (sand, playa, strata, arid).
import { WINDWARD, SLIP, CLIFF, TALUS, BREAK_MEAN } from './drylands.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);

export const DRY_LIB = `
uniform highp sampler2D uDry;
uniform int uDryN;
vec4 gDry = vec4(0.0);
float dRock = 0.0;
float dNoise(vec3 p, uint tag, int e) { int k = clamp(e, 3, 19); return gnoise(p, k, layerKey(tag, k)); }
int dLog2(float v) { return int(floor(log2(v) + 0.5)); }
float dRnd(int seed, int i, int j, int k) { return float(hmix(hmix(hmix(uint(seed) * 0x165667b1u + uint(i)) + uint(j)) + uint(k)) >> 8) / 16777216.0; }
float dFr(float v) { return v - floor(v); }
float c01(float v) { return clamp(v, 0.0, 1.0); }

float dTransverse(vec3 p, float x, float y, float lam, float h, float sp, vec3 d, float vary) {
  int e = dLog2(3.0 * lam);
  float u0 = 0.0, lamL = lam;
  if (vary > 0.5) { // (terrain version 4: the spacing wanders along the wind, the crests break: drylands.js transverse)
    float dl = 0.5 * lam, n0 = dNoise(p, 14u, e + 3), n1 = dNoise(p + d * dl, 14u, e + 3);
    u0 = 2.5 * n0; lamL = lam / max(0.6, 1.0 + 5.0 * (n1 - n0));
  }
  p -= d * x;
  float u = x / lam + u0 + 0.9 * dNoise(p, 14u, e) + 0.18 * dNoise(p, 15u, e - 2);
  float hm0 = min(h * (0.6 + 0.4 * c01(0.5 + 1.2 * dNoise(p, 16u, e - 1))), lamL / 7.7), hm = hm0, kMean = 1.0;
  if (vary > 0.5) { float c = mod(floor(u), 61.0) * lam * 2.3; hm = hm0 * smth(-0.35, 0.1, dNoise(p + d * c, 15u, e)); kMean = ${f(BREAK_MEAN)}; }
  float X = dFr(u) * lamL, Lw = max(hm / ${f(WINDWARD)}, 1.4 * sp), Ls = max(hm / ${f(SLIP)}, 1.4 * sp), v = 0.0;
  if (X < Lw) { float t = X / Lw; v = hm * t * t * (3.0 - 2.0 * t); } else if (X < Lw + Ls) v = hm * (1.0 - (X - Lw) / Ls);
  float mean = vary > 0.5 ? (hm0 * kMean * 0.5 * (max(hm0 / ${f(WINDWARD)}, 1.4 * sp) + max(hm0 / ${f(SLIP)}, 1.4 * sp))) / lamL : (hm * 0.5 * (Lw + Ls)) / lamL;
  return mix(v, mean, smth(lamL / 14.0, lamL / 5.0, sp));
}
float dLinear(vec3 p, float x, float y, float lam, float h, float sp) {
  int e = dLog2(3.0 * lam);
  float q = y / lam + 0.5 * dNoise(p, 14u, e) + 0.1 * dNoise(p, 15u, e - 2);
  float hm = min(h * (0.65 + 0.35 * c01(0.5 + 1.4 * dNoise(p, 16u, e - 2))), lam * 0.404 * 0.46);
  float s = dFr(q) - 0.5, D = abs(s) * lam, L = max((hm / 0.404) * (s > 0.0 ? 1.0 : 0.75), 1.4 * sp);
  float t = max(0.0, 1.0 - D / L);
  return mix(hm * t * (0.55 + 0.45 * t), (hm * L * 0.8) / lam, smth(lam / 12.0, lam / 4.0, sp));
}
float dBarchan(vec3 p, float x, float y, float lam, float h, float sp, int seed, float dens) {
  int i0 = int(floor(x / lam)), j0 = int(floor(y / lam));
  float v = 0.0;
  for (int j = j0 - 1; j <= j0 + 1; j++) for (int i = i0 - 1; i <= i0 + 1; i++) {
    if (dRnd(seed, i, j, 0) >= dens) continue;
    float H = h * (0.45 + 0.55 * dRnd(seed, i, j, 3)), W = min(6.0 * H, 0.45 * lam);
    float dx = x - (float(i) + 0.2 + 0.6 * dRnd(seed, i, j, 1)) * lam, dy = y - (float(j) + 0.2 + 0.6 * dRnd(seed, i, j, 2)) * lam, s = dy / W;
    if (s <= -1.0 || s >= 1.0) continue;
    float hy = H * (1.0 - s * s), d = dx - 0.9 * W * s * s;
    if (d <= 0.0) { float t = 1.0 + d / max(hy / ${f(WINDWARD)}, 1.4 * sp); if (t > 0.0) v = max(v, hy * t * t * (3.0 - 2.0 * t)); } else v = max(v, hy * max(0.0, 1.0 - d / max(hy / ${f(SLIP)}, 1.4 * sp)));
  }
  return mix(v, h * 0.06, smth(h * 1.5, h * 5.0, sp));
}
float dStar(vec3 p, float x0, float y0, float lam, float h, float sp, int seed, float dens) {
  int e = dLog2(lam / 3.0);
  float x = x0 + 0.11 * lam * dNoise(p, 14u, e), y = y0 + 0.11 * lam * dNoise(p, 15u, e);
  int i0 = int(floor(x / lam)), j0 = int(floor(y / lam));
  float v = 0.0;
  for (int j = j0 - 1; j <= j0 + 1; j++) for (int i = i0 - 1; i <= i0 + 1; i++) {
    if (dRnd(seed, i, j, 0) >= dens) continue;
    float H = h * (0.5 + 0.5 * dRnd(seed, i, j, 3)), R = min(5.5 * H, 0.74 * lam);
    float dx = x - (float(i) + 0.25 + 0.5 * dRnd(seed, i, j, 1)) * lam, dy = y - (float(j) + 0.25 + 0.5 * dRnd(seed, i, j, 2)) * lam, r = sqrt(dx * dx + dy * dy);
    if (r >= R) continue;
    float turn = 6.2831853 * dRnd(seed, i, j, 4), bend = (dRnd(seed, i, j, 5) - 0.5) * 2.2;
    float b = max(0.0, 1.0 - r / (0.62 * R));
    v = max(v, H * 0.55 * b * (0.4 + 0.6 * b));
    for (int k = 0; k < 4; k++) {
      float lg = k < 3 ? 1.0 : 0.55, ang = turn + (k < 3 ? float(k) * 2.0943951 : 1.05) + (bend * r) / R;
      float ax = cos(ang), ay = sin(ang), along = dx * ax + dy * ay, perp = along > 0.0 ? abs(dy * ax - dx * ay) : r;
      float top = H * (1.0 - r / (R * lg));
      if (top > 0.0) v = max(v, top - perp * 0.5 * (k < 3 ? 1.0 : 1.2));
    }
  }
  return mix(v, h * 0.08, smth(lam / 14.0, lam / 5.0, sp));
}
float dMesas(vec3 p, float x, float y, float lam, float h, float sp, int seed, float dens) {
  int e = dLog2(lam / 5.0);
  float n1 = dNoise(p, 14u, e), n2 = dNoise(p, 15u, 6);
  int i0 = int(floor(x / lam)), j0 = int(floor(y / lam));
  float v = 0.0, rock = 0.0;
  for (int j = j0 - 1; j <= j0 + 1; j++) for (int i = i0 - 1; i <= i0 + 1; i++) {
    if (dRnd(seed, i, j, 0) >= dens) continue;
    float u = dRnd(seed, i, j, 3), rm = lam * (0.08 + 0.26 * u * u);
    float H = min(h * (0.55 + 0.45 * dRnd(seed, i, j, 4)), 2.8 * rm);
    float dx = x - (float(i) + 0.25 + 0.5 * dRnd(seed, i, j, 1)) * lam, dy = y - (float(j) + 0.25 + 0.5 * dRnd(seed, i, j, 2)) * lam;
    float d = sqrt(dx * dx + dy * dy) - rm * (1.0 + 0.5 * n1) - 16.0 * n2;
    float cw = max((H * 0.55) / ${f(CLIFF)}, 1.4 * sp), Lt = max((H * 0.45) / ${f(TALUS)}, 1.4 * sp);
    float z = 0.0, k = 0.0;
    if (d <= -cw) { z = H; k = 0.75; } else if (d <= 0.0) { float q = -d / cw; z = H * 0.45 + H * 0.55 * (q + 0.06 * sin(q * 12.5663706)); k = 1.0; } else if (d < Lt) { z = H * 0.45 * (1.0 - d / Lt); k = 0.35 * (1.0 - d / Lt); }
    if (z > v) { v = z; rock = k; }
  }
  float fade = smth(lam / 28.0, lam / 9.0, sp);
  dRock = rock * (1.0 - fade);
  return mix(v, h * dens * 0.05, fade);
}
float dScarp(vec3 p, float x, float y, float lam, float h, float sp, int seed) {
  float s = x + 1400.0 * dNoise(p, 14u, 12) + 240.0 * dNoise(p, 15u, 9) - 40.0 * abs(dNoise(p, 16u, 7));
  float cw = max((h * 0.6) / ${f(CLIFF)}, 1.4 * sp), Lt = max((h * 0.4) / ${f(TALUS)}, 1.4 * sp);
  float v = 0.0, rock = 0.0, fan = 0.0;
  if (s >= 0.0) { v = h; rock = 0.6 * (1.0 - smth(60.0, 400.0, s)) + 0.25; } else if (s > -cw) { float q = 1.0 + s / cw; v = h * 0.4 + h * 0.6 * (q + 0.05 * sin(q * 12.5663706)); rock = 1.0; } else if (s > -cw - Lt) { v = h * 0.4 * (1.0 + (s + cw) / Lt); rock = 0.3; }
  if (s < 0.0) {
    float sa = -cw - Lt * 0.55, ch = 1.0 - 0.22 * abs(dNoise(p, 16u, 6));
    int j0 = int(floor(y / lam));
    for (int j = j0 - 1; j <= j0 + 1; j++) {
      float Rf = lam * (0.7 + 0.6 * dRnd(seed, j, 0, 2)), Hf = min(h * 0.16, 60.0) * (0.5 + 0.5 * dRnd(seed, j, 0, 3));
      float du = s - sa, dv = y - (float(j) + 0.2 + 0.6 * dRnd(seed, j, 0, 1)) * lam;
      float t = max(0.0, 1.0 - sqrt(du * du + dv * dv) / Rf);
      fan = max(fan, Hf * t * sqrt(t) * ch);
    }
  }
  dRock = rock;
  return max(v, fan);
}
float dYardangs(vec3 p, float x, float y, float lam, float h, float sp, int seed, float dens) {
  float L = lam * 4.5, v = 0.0;
  int j0 = int(floor(y / lam));
  for (int j = j0 - 1; j <= j0 + 1; j++) {
    float off = dRnd(seed, j, 0, 7) * L;
    int i0 = int(floor((x - off) / L));
    for (int i = i0 - 1; i <= i0 + 1; i++) {
      if (dRnd(seed, i, j, 0) >= dens) continue;
      float A = 0.45 * L * (0.6 + 0.4 * dRnd(seed, i, j, 3)), B = lam * (0.2 + 0.14 * dRnd(seed, i, j, 4));
      float dx = x - off - (float(i) + 0.5 + 0.3 * (dRnd(seed, i, j, 1) - 0.5)) * L, dy = y - (float(j) + 0.5 + 0.3 * (dRnd(seed, i, j, 2) - 0.5)) * lam;
      float along = max(dx, 0.0) / A, Ax = dx < 0.0 ? A * 0.55 : A, Bx = B * max(0.3, 1.0 - 0.5 * along);
      float ex = dx / Ax, ey = dy / Bx, q = sqrt(ex * ex + ey * ey);
      if (q >= 1.0) continue;
      float lo = min(0.55, max(0.0, 1.0 - (1.4 * sp) / Bx));
      v = max(v, h * (0.5 + 0.5 * dRnd(seed, i, j, 5)) * (1.0 - smth(lo, 1.0, q)) * (1.0 - 0.4 * min(1.0, along)));
    }
  }
  float fade = smth(lam / 8.0, lam / 2.5, sp);
  dRock = smth(1.0, 4.0, v) * (1.0 - fade);
  return mix(v, h * 0.08, fade);
}
float dBad(vec3 p, int e, int eMin) { return e >= eMin ? min(1.0, abs(dNoise(p, 16u, e)) * 2.8) : 0.55; }
float dBadlands(vec3 p, float x, float y, float lam, float h, float sp) {
  int e0 = dLog2(lam), eMin = int(ceil(log2(2.0 * sp) - 1e-4));
  float wx = 0.28 * lam * dNoise(p, 14u, e0 - 1), wy = 0.28 * lam * dNoise(p, 15u, e0 - 1);
  vec3 q = p + vec3(wx, wy, -wx);
  return h * (0.62 * dBad(q, e0, eMin) + 0.27 * dBad(q, e0 - 2, eMin) + 0.11 * dBad(q, e0 - 4, eMin) - 0.55);
}

struct DryAt { float x, y, rr, w; };
bool dReach(vec4 t0, vec4 t1, vec4 t2, vec3 loc, float edge, out DryAt g) {
  vec3 c = t0.xyz * 1024.0 + t1.xyz, rel = vec3(gCi - ivec3(t0.xyz)) * 1024.0 + (loc - t1.xyz);
  float r = t1.w;
  if (dot(rel, rel) > 1.69 * r * r) return false;
  vec3 n = normalize(c), d = t2.xyz, tt = cross(n, d);
  g.x = dot(rel, d); g.y = dot(rel, tt);
  g.rr = (sqrt(g.x * g.x + g.y * g.y) * (1.0 + 0.22 * edge)) / r;
  g.w = 1.0 - smth(0.7, 1.0, g.rr);
  return true;
}
float dryDamp(vec3 loc) {
  if (uDryN == 0) return 0.0;
  float damp = 0.0, edge = gnoise(loc, 13, layerKey(13u, 13));
  for (int i = 0; i < 96; i++) {
    if (i >= uDryN) break;
    vec4 t0 = texelFetch(uDry, ivec2(0, i), 0), t1 = texelFetch(uDry, ivec2(1, i), 0), t2 = texelFetch(uDry, ivec2(2, i), 0);
    int code = int(t0.w + 0.5), kind = code % 8, sub = code / 8;
    DryAt g;
    if (!dReach(t0, t1, t2, loc, edge, g)) continue;
    float k = kind == 1 ? (sub == 0 ? 0.7 : 1.0) : kind == 6 ? 1.0 : kind == 4 ? 0.7 : kind == 2 ? 0.55 : kind == 3 ? 0.5 : kind == 5 ? 0.4 : 0.0;
    damp = max(damp, k * (kind == 6 ? 1.0 - smth(0.8, 1.05, g.rr) : g.w));
  }
  return damp;
}
// x the height added on this grid, y on the parent's, z the playa's share, w its level (m); gDry the marks
vec4 dryLand(vec3 loc, float sp, float k) {
  vec4 o = vec4(0.0);
  gDry = vec4(0.0);
  if (uDryN == 0 || !(k > 0.0)) return o;
  float edge = gnoise(loc, 13, layerKey(13u, 13));
  for (int i = 0; i < 96; i++) {
    if (i >= uDryN) break;
    vec4 t0 = texelFetch(uDry, ivec2(0, i), 0), t1 = texelFetch(uDry, ivec2(1, i), 0), t2 = texelFetch(uDry, ivec2(2, i), 0);
    int code = int(t0.w + 0.5), kind = code % 8, sub = code / 8;
    DryAt g;
    if (!dReach(t0, t1, t2, loc, edge, g)) continue;
    vec4 t3 = texelFetch(uDry, ivec2(3, i), 0);
    float x = g.x, y = g.y, lam = t2.w, h = t3.x, a = t3.z;
    int seed = int(t3.y + 0.5);
    if (kind == 6) {
      float w = (1.0 - smth(0.62, 0.98, g.rr)) * k;
      if (w > o.z) { o.z = w; o.w = h; }
      gDry.y = max(gDry.y, w); gDry.w = max(gDry.w, g.w * k);
      continue;
    }
    float w = g.w * k;
    if (!(w > 0.0)) continue;
    gDry.w = max(gDry.w, w);
    for (int pass = 0; pass < 2; pass++) {
      float s = pass == 1 ? 2.0 * sp : sp, z = 0.0;
      dRock = 0.0;
      if (kind == 1) z = sub == 0 ? dBarchan(loc, x, y, lam, h, s, seed, a) : sub == 1 ? dTransverse(loc, x, y, lam, h, s, t2.xyz, t3.w) : sub == 2 ? dLinear(loc, x, y, lam, h, s) : dStar(loc, x, y, lam, h, s, seed, a);
      else if (kind == 2) z = dMesas(loc, x, y, lam, h, s, seed, a);
      else if (kind == 3) z = dScarp(loc, x, y, lam, h, s, seed);
      else if (kind == 4) z = dYardangs(loc, x, y, lam, h, s, seed, a);
      else if (kind == 5) { z = dBadlands(loc, x, y, lam, h, s); dRock = 0.7; }
      if (pass == 1) o.y += z * w;
      else {
        o.x += z * w;
        if (kind == 1) gDry.x = max(gDry.x, w * (sub == 0 ? c01(z / 2.0) : 1.0));
        gDry.z = max(gDry.z, dRock * w);
      }
    }
  }
  return o;
}
// the marks as one number (six bits each), for the height texture's spare value
float dryPack() { vec4 q = floor(clamp(gDry, 0.0, 1.0) * 63.0 + 0.5); return q.x + 64.0 * q.y + 4096.0 * q.z + 262144.0 * q.w; }
`;
