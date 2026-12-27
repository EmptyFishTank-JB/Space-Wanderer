// The rivers and canyons on the card: rivers.js applyRivers, line for line (same numbers, same order), for gpu-terrain-glsl.js LAND_LIB (it uses DRY_LIB's dRnd and smth). The records come in uRivT,
// one row a patch (or a shadow window), RIV_TEXELS texels each (rivers.js packRivers), already chosen and sorted on the processor; uRivN of them in row uRivRow. rivApply() is called after the
// impacts and the playas; it leaves the card's marks in gRiv (water, a dry bed).
import { MAX_RIV, RIV_TEXELS, BAND_LO } from './rivers.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);

export const RIV_LIB = `
#define MAX_RIV ${MAX_RIV}
uniform highp sampler2D uRivT;
uniform int uRivN;
uniform int uRivRow;
vec3 gRiv = vec3(0.0); // (water, a dry bed, a shape 2 valley's wall)
vec4 rT(int i, int k) { return texelFetch(uRivT, ivec2(i * ${RIV_TEXELS} + k, uRivRow), 0); }
float rWander(int seed, float x) { float i = floor(x), fr = x - i, a = dRnd(seed, int(i), 0, 9), b = dRnd(seed, int(i) + 1, 0, 9), s = fr * fr * (3.0 - 2.0 * fr); return 2.0 * (a + (b - a) * s) - 1.0; }
float rW;
float rCap(vec4 t2, vec4 t3, float d, float z, float sp, float al, int seed, bool v2, float tl, float sk) {
  float cw = t2.z, cd = t2.w, fw = t3.x, ws = t3.y, ter = t3.z;
  float kc = smth(0.5 * sp, 1.5 * sp, cw), ch = d < cw ? -cd * kc * (1.0 - (d / cw) * (d / cw)) : 0.0;
  if (v2) {
    float span = t3.w / ws, scale = fw + span + 1.0, kw = smth(2.0 * sp, 6.0 * sp, span) * smth(0.0, 0.25, tl) * smth(0.0, 0.25, 1.0 - tl), ww = 0.06 * span * kw, A = (0.1 + 0.1 * clamp((ws - 0.06) / 0.34, 0.0, 1.0)) * span * kw;
    float xr = max(0.0, d - ww * rWander(seed + 1, al / (2.5 * scale)) - cw - fw), so = A * (0.75 * rWander(seed + 3, al / (1.4 * scale)) + 0.25 * rWander(seed + 4, al / (0.35 * scale)));
    float x = max(0.0, xr - so * xr / sqrt(xr * xr + 0.49 * span * span));
    rW = ws * (sqrt(x * x + sk * sk) - sk);
    return z + ch + rW;
  }
  float span = t3.w / ws, scale = fw + span + 1.0, ww = (ter > 0.0 ? 0.28 : 0.06) * span * smth(2.0 * sp, 6.0 * sp, span);
  float x = max(0.0, d - ww * rWander(seed + 1, al / (2.5 * scale)) - cw - fw), w = ws * x;
  rW = w;
  if (ter > 0.0) { float kt = smth(3.0 * sp, 6.0 * sp, ter), sh = 0.45 * rWander(seed + 2, al / (4.0 * scale)), q = w / ter + sh, fl = floor(q); w = mix(w, max(0.0, ter * (fl + smth(0.5, 1.0, q - fl) - sh)), kt); }
  return z + ch + w;
}
// the marks packed with stage 4's bright mark in one half float (the slope texture's third value): bright (0..0.98) + 2 q, q 1..7 a dry bed's share in sevenths, 9..15 water's (8 + sevenths), 16
// more on a shape 2 valley's wall (terrain version 4 only: there bright is kept to a 32nd)
float rivPack(float bright) {
  float qw = floor(clamp(gRiv.x, 0.0, 1.0) * 7.0 + 0.5), qd = floor(clamp(gRiv.y, 0.0, 1.0) * 7.0 + 0.5);
  return min(clamp(bright, 0.0, 1.0), 0.98) + 2.0 * ((qw > 0.0 ? 8.0 + qw : qd) + (gRiv.z > 0.5 ? 16.0 : 0.0));
}
float rSmin(float a, float b, float k) { if (k <= 0.0) return min(a, b); float h = clamp(0.5 + (0.5 * (b - a)) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }
// the records at the sample (off: its offset from the middle the list was made for) over the ground h0 (this grid) and h1 (the parent's): the ground after on each (m)
float rKeep(float c) { float m = 0.0; for (int i = 0; i < 4; i++) m = max(m, gYK[i] * (1.0 - smth(0.4 * gYR[i], 1.2 * gYR[i], c))); return 1.0 - m; }
vec2 rivApply(vec3 off, float sp, float h0, float h1, bool young) {
  gRiv = vec3(0.0);
  bool rYoung = young;
  vec3 up = normalize(vec3(gCi) * 1024.0 + gCf + off);
  float g0 = h0, g1 = h1, szR = -1.0, r0 = h0, r1 = h1;
  for (int i = 0; i < MAX_RIV; i++) {
    if (i >= uRivN) break;
    vec4 t0 = rT(i, 0), t1 = rT(i, 1), t2 = rT(i, 2), t3 = rT(i, 3), t4 = rT(i, 4), t5 = rT(i, 5);
    int kind = int(t0.w + 0.5), seed = int(t5.z + 0.5);
    bool v2 = seed >= 4194304; // (shape 2 in the seed's 23rd bit: rivers.js packRivers)
    if (v2) seed -= 4194304;
    vec3 av = off - t0.xyz;
    float size = t1.w, reach = t5.w;
    if (kind == 2) {
      vec3 v = av - up * dot(av, up);
      float r = length(v);
      if (r >= reach) continue;
      vec3 b = t1.xyz, sv = cross(up, b);
      float R = t2.z, c = r > 1e-3 ? dot(v, b) / r : 1.0, x = r / R, sn = r > 1e-3 ? dot(v, sv) / r : 0.0;
      float wgt = smth(t2.w - 0.2, t2.w + 0.08, c) * (1.0 - smth(0.75, 1.0, x));
      float cone = t2.x + (t2.y - t2.x) * pow(min(x, 1.0), 0.85);
      int nd = int(t3.y + 0.5);
      for (int k = 0; k < 2; k++) {
        float s = k == 1 ? 2.0 * sp : sp, kb = smth(${f(BAND_LO)} * s, ${f(2 * BAND_LO)} * s, size) * (rYoung ? rKeep(abs(cone - (k == 1 ? h1 : h0))) : 1.0), w = wgt * kb;
        float h = k == 1 ? h1 : h0;
        h = t3.x > 0.0 ? h + max(0.0, cone - h) * w : h + (cone - h) * w * 0.9;
        if (nd > 0 && w > 0.0) {
          float kc = smth(0.5 * s, 1.5 * s, t3.z), th = atan(sn, c);
          for (int j = 0; j < 8; j++) {
            if (j >= nd) break;
            float tj = ((float(j) + 0.5) / float(nd) - 0.5) * 2.0 * t4.x * 0.8 + 0.25 * t4.x * (dRnd(seed, j, 0, 1) - 0.5) * x, dth = th - tj;
            if (cos(dth) <= 0.0) continue;
            float dd = r * abs(sin(dth)), cwj = t3.z * (0.5 + 0.5 * x);
            if (dd < cwj) {
              h -= t3.w * kc * (1.0 - (dd / cwj) * (dd / cwj)) * smth(0.02, 0.15, x) * w;
              if (k == 0) gRiv.x = max(gRiv.x, t4.w * w * smth(0.25 * s, 0.75 * s, cwj) * (1.0 - smth(0.7, 1.0, dd / cwj)));
            }
          }
        }
        if (k == 1) h1 = h; else h0 = h;
      }
      continue;
    }
    vec3 e = t1.xyz - t0.xyz;
    vec3 v = av - up * dot(av, up);
    e -= up * dot(e, up);
    float L2 = dot(e, e), L = sqrt(L2), tt = dot(v, e) / L2, t = clamp(tt, 0.0, 1.0);
    vec3 sv = cross(up, e) / L;
    float lat = dot(v, sv), ma = t4.x, wob = t5.x, d;
    if (tt < 0.0) d = sqrt(lat * lat + tt * tt * L2);
    else if (tt > 1.0) d = sqrt(lat * lat + (tt - 1.0) * (tt - 1.0) * L2);
    else d = abs(lat - ma * sin(6.283185307179586 * fract(0.5 * t4.y * t)) - (wob != 0.0 ? wob * rWander(seed, (t * L) / t5.y) * 4.0 * t * (1.0 - t) : 0.0));
    if (d - ma - abs(wob) >= reach) continue;
    float z = t2.x + (t2.y - t2.x) * t, hmax = t3.w;
    if (size != szR) { szR = size; r0 = h0; r1 = h1; }
    for (int k = 0; k < 2; k++) {
      float s = k == 1 ? 2.0 * sp : sp, kb = smth(${f(BAND_LO)} * s, ${f(2 * BAND_LO)} * s, size);
      if (!(kb > 0.0)) continue;
      float h = k == 1 ? h1 : h0, g = k == 1 ? g1 : g0, ze = min(max(z, g - hmax), g - 0.5), hn;
      if (v2) {
        float b = k == 1 ? r1 : r0, cap = rCap(t2, t3, d, ze, s, t * L, seed, true, t, t4.z), u = rW / max(0.5, b - ze), su = 1.0 - smth(0.0, 1.0, u), cut = max(0.0, b - cap) * su, fade = (1.0 - smth(0.75 * hmax, hmax, rW)) * kb * (rYoung ? rKeep(cut) : 1.0);
        hn = rSmin(h, b - cut * fade, 0.2 * max(0.0, g - ze) * su * fade);
        if (k == 0) gRiv.z = max(gRiv.z, smth(1.0, 8.0, h - hn)); // (a valley's wall: the card's gullies drawn to its size, gpu-terrain-light.js slopeShade)
      } else {
        float cap = rCap(t2, t3, d, ze, s, t * L, seed, false, 0.0, 0.0), cut = h - rSmin(h, cap, t4.z), fade = (1.0 - smth(0.75 * hmax, hmax, rW)) * kb * (rYoung ? rKeep(cut) : 1.0);
        hn = h - cut * fade;
      }
      if (k == 1) h1 = hn;
      else {
        h0 = hn;
        if (t4.w != 0.0) {
          float m = (1.0 - smth(t2.z, t2.z + 0.6 * s, d)) * smth(0.15 * s, 0.6 * s, t2.z) * (1.0 - smth(0.5, 3.0, hn - ze)) * kb;
          if (t4.w > 0.0) gRiv.x = max(gRiv.x, m * t4.w); else gRiv.y = max(gRiv.y, -m * t4.w);
        }
      }
    }
  }
  return vec2(h0, h1);
}
`;
