// The impacts and volcanoes on the card: impacts.js's profiles, line for line (same numbers, same order), for gpu-terrain-glsl.js LAND_LIB (it uses its gnoise lattice's hmix and gvec, DRY_LIB's dRnd and
// smth). The features come in uImp, one row a patch (or a shadow window), IMP_TEXELS texels each (impacts.js packImpacts), already chosen and sorted on the processor; uImpN of them in row uImpRow.
// impMask() is called before the landforms (the ranges give way inside craters, volcanoes and maria), impApply() after the dry land; it leaves the card's marks in gImp (bright, dark).
import { MAX_IMP, IMP_TEXELS, MAX_KEEP } from './impacts.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
/** The secondary chains' rows: nine ways out (impacts.js crater). */
const SEC = Array.from({ length: 9 }, (_, k) => (k * 6.2831853) / 9);

export const IMP_LIB = `
#define MAX_IMP ${MAX_IMP}
uniform highp sampler2D uImp;
uniform int uImpN;
uniform int uImpRow;
vec2 gImp = vec2(0.0);
const float SEC_C[9] = float[9](${SEC.map((a) => f(Math.cos(a))).join(', ')});
const float SEC_S[9] = float[9](${SEC.map((a) => f(Math.sin(a))).join(', ')});
vec4 iT(int i, int k) { return texelFetch(uImp, ivec2(i * ${IMP_TEXELS} + k, uImpRow), 0); }
uint ikey(int seed, int k) { return hmix(hmix(hmix(uint(seed) * 0x165667b1u + uint(k)))); }
// gradient noise on a feature's own small coordinates (landforms.js gnoise at e = 0), held to -1..1
float inz(vec3 q, uint key) {
  vec3 fl = floor(q), t = q - fl;
  ivec3 cell = ivec3(fl);
  vec3 w = t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
  uint sx = key * 0x165667b1u + uint(cell.x), h0 = hmix(sx), h1 = hmix(sx + 1u), y = uint(cell.y), z = uint(cell.z);
  uint h00 = hmix(h0 + y), h10 = hmix(h1 + y), h01 = hmix(h0 + y + 1u), h11 = hmix(h1 + y + 1u);
  float a = dot(gvec(hmix(h00 + z)), t), b = dot(gvec(hmix(h10 + z)), t - vec3(1, 0, 0)), c = dot(gvec(hmix(h01 + z)), t - vec3(0, 1, 0)), d = dot(gvec(hmix(h11 + z)), t - vec3(1, 1, 0));
  float e1 = dot(gvec(hmix(h00 + z + 1u)), t - vec3(0, 0, 1)), f = dot(gvec(hmix(h10 + z + 1u)), t - vec3(1, 0, 1)), g = dot(gvec(hmix(h01 + z + 1u)), t - vec3(0, 1, 1)), h = dot(gvec(hmix(h11 + z + 1u)), t - vec3(1, 1, 1));
  float ab = a + (b - a) * w.x, cd = c + (d - c) * w.x, ef = e1 + (f - e1) * w.x, gh = g + (h - g) * w.x, l = ab + (cd - ab) * w.y, m = ef + (gh - ef) * w.y;
  return clamp(l + (m - l) * w.z, -1.0, 1.0);
}
float iReach(int kind, float R, vec4 t2, vec4 t3, vec4 t4) {
  if (kind == 1) return R * t4.z * 1.04;
  if (kind == 2) return max(R, t2.w) * 1.27;
  if (kind == 3) return R * (1.0 + t3.w) * 1.02;
  if (kind == 7) return R * (1.0 + t2.w) * 1.02;
  if (kind == 4) return R * 1.02;
  if (kind == 5) return R * 1.17;
  if (kind == 6) return R * 1.6 * 1.06;
  return R;
}
float impMask(vec3 off, float sp) {
  float m = 0.0, Rm = uT3.y * 1000.0;
  for (int i = 0; i < MAX_IMP; i++) {
    if (i >= uImpN) break;
    vec4 t0 = iT(i, 0), t1 = iT(i, 1), t2 = iT(i, 2), t3 = iT(i, 3), t4 = iT(i, 4);
    int kind = int(t0.w + 0.5);
    float R = t1.w, r = 2.0 * Rm * asin(min(1.0, length(off - t0.xyz) / (2.0 * Rm)));
    if (r >= iReach(kind, R, t2, t3, t4)) continue;
    float x = r / R, k = 0.0;
    if (kind == 1) k = (1.0 - smth(0.6, 0.95, x)) * smth(2000.0, 8000.0, R) * (1.0 - t2.x) * (1.0 - smth(200000.0, 600000.0, R)) * smth(2.0 * sp, 4.0 * sp, R);
    else if (kind == 3 || kind == 4 || kind == 6) k = 0.8 * (1.0 - smth(0.5, 1.0, x)) * smth(2.0 * sp, 4.0 * sp, R);
    else if (kind == 2) k = 0.9 * (1.0 - smth(0.8, 1.0, r / max(R, t2.w)));
    m = max(m, k);
  }
  return m;
}
// impacts.js youngMask: the young craters that keep the rivers off their bowls and rims, the first four (weights into gYK, radii into gYR); whether there are any
vec4 gYK = vec4(0.0), gYR = vec4(1.0);
bool impYoung(vec3 off) {
  float Rm = uT3.y * 1000.0;
  int n = 0;
  gYK = vec4(0.0); gYR = vec4(1.0);
  for (int i = 0; i < MAX_IMP; i++) {
    if (i >= uImpN || n >= 4) break;
    vec4 t0 = iT(i, 0), t1 = iT(i, 1), t2 = iT(i, 2);
    if (int(t0.w + 0.5) != 1 || !(t2.x < 0.15)) continue;
    float r = 2.0 * Rm * asin(min(1.0, length(off - t0.xyz) / (2.0 * Rm))), k = (1.0 - smth(1.2, 1.6, r / t1.w)) * (1.0 - smth(0.05, 0.15, t2.x));
    if (k > 0.0) { gYK[n] = k; gYR[n] = t1.w; n++; }
  }
  return n > 0;
}
float N0, N1, N2, N3, N4, N5, iK, iBr, iDk;
float iCrater(float R, float a, int seed, vec4 t2, vec4 t3, vec4 t4, float x, float cs, float sn, float sp, bool marks) {
  float d = t2.z, hr = t2.w, xf = t3.x, terN = t3.z, xe = t4.z;
  float ff = smth(2.0 * sp, 4.0 * sp, R), xr = x / (1.0 + 0.035 * N0), soft = smth(0.15, 0.85, a), h;
  if (xr < 1.0) {
    float t = xf > 0.0 ? clamp((xr - xf) / (1.0 - xf), 0.0, 1.0) : xr, s = t;
    float ta = terN > 0.0 ? t3.w * smth(2.0 * sp, 5.0 * sp, ((1.0 - xf) * R) / terN) * smth(-0.6, 0.3, N5) : 0.0;
    if (ta > 0.0) { float k = t * terN + 0.8 * N1 * t * (1.0 - t) * terN * 0.5, fl = floor(k); s = mix(t, (fl + smth(0.3, 0.7, k - fl)) / terN, ta); }
    h = hr - d + d * pow(max(s, 0.0), 2.0 - 0.5 * smth(0.0, 0.3, xf));
    if (t3.y > 0.0) { float xp = 0.17 * (1.0 + 0.25 * N2), u = xr / xp; if (u < 1.0) h += t3.y * smth(1.5 * sp, 4.0 * sp, xp * R) * pow(1.0 - u, 1.4) * (0.8 + 0.2 * N2); }
    if (t4.x > 0.0) { float q = (xr - 0.5) / 0.06; h += t4.x * exp(-(q * q)) * (0.6 + 0.25 * N1); }
  } else h = (hr / (xr * xr * xr)) * (1.0 - smth(0.55 * xe, xe, xr)) * (1.0 + 0.35 * N3 * (1.0 - a) * smth(1.0, 1.4, xr) * smth(2.0 * sp, 6.0 * sp, R * 0.25));
  if (t4.y > 0.0) h -= t4.y * (2.0 - smth(1.41, 1.49, xr) - smth(1.96, 2.04, xr));
  if (soft > 0.0) { float q = (xr - 1.0) / 0.32; h = mix(h, (hr - d) * (1.0 - smth(0.0, 1.1, xr)) + hr * exp(-(q * q)) * (1.0 - smth(0.55 * xe, xe, xr)), soft); }
  if (R > 4000.0 && a < 0.3 && xr > 1.5 && xr < xe) {
    int sec = int(floor((atan(sn, cs) / 6.2831853) * 9.0 + 0.5)), sk = sec < 0 ? sec + 9 : sec; // (the chain's row: its way out from a table, not the card's own trigonometry)
    float along = xr * (cs * SEC_C[sk] + sn * SEC_S[sk]), lat = xr * (sn * SEC_C[sk] - cs * SEC_S[sk]);
    int j0 = int(floor((along - 1.5) / 0.22 + 0.25)) - 1;
    for (int j = j0; j <= j0 + 1; j++) {
      int q = (sec + 64) * 1024 + j + 512;
      if (dRnd(seed, q, 1, 0) > 0.75) continue;
      float rho = 0.045 + 0.04 * dRnd(seed, q, 1, 1), sa = 1.5 + (float(j) + 0.5 + 0.5 * (dRnd(seed, q, 1, 2) - 0.5)) * 0.22, so = (dRnd(seed, q, 1, 3) - 0.5) * 0.12 * sa;
      float dd = length(vec2(along - sa, lat - so)) / rho;
      if (dd < 1.3) h += 0.25 * rho * R * (1.0 - a / 0.3) * smth(2.0 * sp, 4.0 * sp, rho * R) * (dd < 1.0 ? dd * dd - 0.85 : 0.15 * (1.0 - smth(1.0, 1.3, dd))) * (1.0 - smth(0.7 * xe, xe, xr));
    }
  }
  iK = 0.92 * (1.0 - smth(0.8, 1.02, xr)) * (1.0 - 0.6 * a) * ff;
  if (marks) {
    float ray = mod(t4.w, 2.0), xray = floor(t4.w / 2.0), fresh = 1.0 - smth(0.02, 0.15, a);
    iBr = max(fresh * 0.55 * (1.0 - smth(1.0, 2.2, xr)), ray > 0.0 ? ray * N4 * smth(0.8, 1.2, xr) * (1.0 - smth(1.2, xray, xr)) : 0.0) * smth(sp, 3.0 * sp, R);
    iDk = 0.0;
  }
  return h * ff;
}
float iShield(float R, vec4 t2, vec4 t3, vec4 t4, float x, float sp, bool marks) {
  float H = t2.z, xc = t2.w, dc = t3.x, Hs = t3.y, xs = t3.z;
  float ff = smth(2.0 * sp, 4.0 * sp, R), xl = x / (1.0 + t3.w * N0), h = 0.0;
  if (xl < 1.0) {
    float q = 1.0 - xl * xl;
    h = H * q * sqrt(q);
    if (t4.x > 0.0) h += H * t4.x * (0.4 - abs(N1)) * 4.0 * xl * (1.0 - xl) * smth(2.0 * sp, 6.0 * sp, R * xl * 0.05);
  }
  if (Hs > 0.0) h += Hs * (1.0 - smth(xs - max(Hs / (0.58 * R), (1.4 * sp) / R), xs, xl));
  if (xc > 0.0) {
    float wc = max(0.12 * xc, (1.4 * sp) / R), qc = 1.0 - xc * xc, floorH = H * qc * sqrt(qc) + Hs - dc, k = 1.0 - smth(xc - wc, xc, x);
    h += (min(floorH, h) - h) * k;
  }
  iK = 0.85 * (1.0 - smth(0.6, 1.0, xl)) * ff;
  if (marks) { iBr = 0.0; iDk = xl < 1.0 ? t4.y * (1.0 - smth(0.0, 0.07, abs(N2))) * 4.0 * xl * (1.0 - xl) : 0.0; }
  return h * ff;
}
float iStrato(float R, vec4 t2, vec4 t3, vec4 t4, float x, float cs, float sn, float sp, bool marks) {
  float H = t2.z, xk = t2.w, dk = t3.x, e = t4.x;
  float ff = smth(2.0 * sp, 4.0 * sp, R), h = 0.0;
  if (x < 1.0) {
    h = H * pow(1.0 - x, e);
    if (t3.y > 0.0) h *= 1.0 - t3.y * (1.0 - smth(0.0, 0.35, abs(N0))) * 4.0 * x * (1.0 - x) * smth(2.0 * sp, 6.0 * sp, x * R * 0.1);
    if (xk > 0.0) { float rim = H * pow(1.0 - xk, e), u = x / xk; h += (rim - dk * (1.0 - min(1.0, u * u)) - h) * (1.0 - smth(0.85 * xk, xk, x)); }
    if (t3.z > -5.0) h -= smth(0.8, 0.95, cs * t4.z + sn * t4.w) * t3.w * H * (1.0 - smth(0.0, 0.6, x));
  }
  iK = 0.85 * (1.0 - smth(0.6, 1.0, x)) * ff;
  if (marks) { iBr = 0.0; iDk = x < 1.0 ? t4.y * (1.0 - smth(0.0, 0.1, abs(N1))) * 4.0 * x * (1.0 - x) : 0.0; }
  return max(0.0, h) * ff;
}
float iCones(int seed, vec4 t2, vec4 t3, float x, float cs, float sn, float lx, float ly, float sp, bool marks) {
  float lam = t2.z, dens = t2.w, Hm = t3.x;
  float fw = 1.0 - smth(0.75, 1.0, x / (1.0 + 0.15 * inz(vec3(cs * 3.0, sn * 3.0, 4.4), ikey(seed, 1)))), v = 0.0;
  if (fw > 0.0) {
    int i0 = int(floor(lx / lam)), j0 = int(floor(ly / lam));
    for (int j = j0 - 1; j <= j0 + 1; j++) for (int i = i0 - 1; i <= i0 + 1; i++) {
      if (dRnd(seed, i, j, 0) >= dens) continue;
      float rb = lam * (0.12 + 0.2 * dRnd(seed, i, j, 3)), H = min(Hm * (0.4 + 0.6 * dRnd(seed, i, j, 4)), 0.38 * rb);
      float dx = lx - (float(i) + 0.2 + 0.6 * dRnd(seed, i, j, 1)) * lam, dy = ly - (float(j) + 0.2 + 0.6 * dRnd(seed, i, j, 2)) * lam, xx = sqrt(dx * dx + dy * dy) / rb;
      if (xx >= 1.0) continue;
      float z = H * smth(0.0, 1.0, (1.0 - xx) / (1.0 - 0.38));
      if (xx < 0.38) { float q = xx / 0.38; z = H - 0.3 * H * (1.0 - q * q); }
      v = max(v, z * smth(2.0 * sp, 4.0 * sp, rb));
    }
  }
  iK = 0.0;
  if (marks) { iBr = 0.0; iDk = t3.y * smth(0.0, 8.0, v) * fw; }
  return v * fw;
}
float iCaldera(float R, int seed, vec4 t2, vec4 t3, float x, float cs, float sn, float sp, bool marks) {
  float ff = smth(2.0 * sp, 4.0 * sp, R), xr = x / (1.0 + 0.05 * inz(vec3(cs * 4.0, sn * 4.0, 9.9), ikey(seed, 1))), q0 = (xr - 1.0) / 0.12;
  float h = t3.y * exp(-(q0 * q0)) * (1.0 - smth(1.3, 1.6, xr));
  if (xr < 1.0) {
    h -= t2.z * (1.0 - smth(1.0 - max(t2.w, (1.4 * sp) / R), 1.0, xr));
    if (xr < 0.45) { float q = 1.0 - (xr / 0.45) * (xr / 0.45); h += t2.z * t3.x * q * q; }
  }
  iK = 0.9 * (1.0 - smth(0.85, 1.0, xr)) * ff;
  if (marks) { iBr = 0.0; iDk = t3.z * (1.0 - smth(0.9, 1.0, xr)); }
  return h * ff;
}
float iRise(float R, int seed, vec4 t2, float x, float cs, float sn, float sp, bool marks) {
  float xl = x / (1.0 + t2.w * (0.7 * inz(vec3(cs * 2.0, sn * 2.0, 1.7), ikey(seed, 1)) + 0.3 * inz(vec3(cs * 5.0, sn * 5.0, 2.7), ikey(seed, 2))));
  iK = 0.0;
  if (marks) { iBr = 0.0; iDk = 0.0; }
  if (xl >= 1.0) return 0.0;
  float q = 1.0 - xl * xl;
  return t2.z * q * q * smth(2.0 * sp, 4.0 * sp, R);
}
// the features at the sample (off: its offset from the middle the list was made for), on the ground hb0 (this grid) and hb1 (the parent's): x what they add on this grid, y on the parent's (m)
float kd0[${MAX_KEEP}], kd1[${MAX_KEEP}], kr[${MAX_KEEP}];
vec2 impApply(vec3 off, float sp, float hb0, float hb1) {
  float s0 = 0.0, s1 = 0.0, f0 = 0.0, f1 = 0.0, Rm = uT3.y * 1000.0;
  int n = 0;
  gImp = vec2(0.0);
  vec3 mid = vec3(gCi) * 1024.0 + gCf;
  for (int i = 0; i < MAX_IMP; i++) {
    if (i >= uImpN) break;
    vec4 t0 = iT(i, 0), t1 = iT(i, 1), t2 = iT(i, 2), t3 = iT(i, 3), t4 = iT(i, 4);
    int kind = int(t0.w + 0.5), seed = int(t2.y + 0.5);
    float R = t1.w, reach = iReach(kind, R, t2, t3, t4), reachM = kind == 1 ? max(reach, R * floor(t4.w / 2.0) * 1.02) : reach;
    vec3 v = off - t0.xyz;
    float r = 2.0 * Rm * asin(min(1.0, length(v) / (2.0 * Rm)));
    if (r >= reachM) continue;
    vec3 nc = normalize(mid + t0.xyz), e1 = t1.xyz, e2 = cross(nc, e1), w = v - nc * dot(v, nc);
    float wl = length(w), cs = 1.0, sn = 0.0;
    if (wl > 1e-3) { cs = dot(w, e1) / wl; sn = dot(w, e2) / wl; }
    float x = r / R, lx = r * cs, ly = r * sn, a = t2.x, d0 = 0.0, d1 = 0.0, k0 = 0.0, k1 = 0.0;
    if (kind == 2) {
      if (r >= reach) continue;
      float X = lx / R, Y = ly / t2.w;
      float rr = sqrt(X * X + Y * Y) * (1.0 + 0.14 * inz(vec3(cs * 3.0, sn * 3.0, 6.6), ikey(seed, 1)) + 0.06 * inz(vec3(X * 6.0, Y * 6.0, 8.8), ikey(seed, 2)));
      float mw = 1.0 - smth(0.82, 1.0, rr), rid = t3.x > 0.0 ? (1.0 - smth(0.0, 0.1, abs(inz(vec3(lx / 16000.0, ly / 16000.0, 3.3), ikey(seed, 3))))) * t3.x : 0.0;
      float m0 = t2.z + rid * smth(2.0 * sp, 6.0 * sp, 1200.0), m1 = t2.z + rid * smth(4.0 * sp, 12.0 * sp, 1200.0);
      gImp.y = max(gImp.y, mw * smth(-20.0, 20.0, m0 - (hb0 + s0)) * t3.y);
      float e0 = mw * max(0.0, m0 - (hb0 + s0)), e1 = mw * max(0.0, m1 - (hb1 + s1));
      if (n < ${MAX_KEEP}) { kd0[n] = e0; kd1[n] = e1; kr[n] = max(R, t2.w); n++; } else { f0 += e0; f1 += e1; }
      s0 += e0; s1 += e1;
      continue;
    }
    iBr = 0.0; iDk = 0.0;
    if (kind == 1) {
      N0 = 0.6 * inz(vec3(cs * 3.0, sn * 3.0, 0.5), ikey(seed, 1)) + 0.25 * inz(vec3(cs * 9.0, sn * 9.0, 1.5), ikey(seed, 2)) + 0.15 * inz(vec3(cs * 21.0, sn * 21.0, 4.5), ikey(seed, 8));
      N1 = inz(vec3(cs * 5.0, sn * 5.0, 2.5), ikey(seed, 3)) + 0.7 * inz(vec3(cs * 13.0, sn * 13.0, 7.5), ikey(seed, 9));
      N5 = inz(vec3(cs * 4.0, sn * 4.0, 9.5), ikey(seed, 10));
      N2 = inz(vec3(lx / R * 9.0, ly / R * 9.0, 3.5), ikey(seed, 4));
      N3 = inz(vec3(cs * 24.0, sn * 24.0, x * 2.5), ikey(seed, 5));
      N4 = mod(t4.w, 2.0) > 0.0 ? smth(0.12, 0.45, abs(inz(vec3(cs * 9.0, sn * 9.0, 6.5), ikey(seed, 6)))) * smth(-0.35, 0.25, inz(vec3(cs * 9.0, sn * 9.0, 8.5 + x * 0.35), ikey(seed, 7))) : 0.0;
      d1 = iCrater(R, a, seed, t2, t3, t4, x, cs, sn, 2.0 * sp, false); k1 = iK; d0 = iCrater(R, a, seed, t2, t3, t4, x, cs, sn, sp, true);
    } else if (kind == 3) {
      N0 = 0.7 * inz(vec3(cs * 2.5, sn * 2.5, 1.1), ikey(seed, 1)) + 0.3 * inz(vec3(cs * 7.0, sn * 7.0, 2.2), ikey(seed, 2));
      N1 = inz(vec3(cs * 30.0, sn * 30.0, x * 1.5), ikey(seed, 3));
      N2 = inz(vec3(cs * 12.0, sn * 12.0, x * 2.5 + 5.0), ikey(seed, 4));
      d1 = iShield(R, t2, t3, t4, x, 2.0 * sp, false); k1 = iK; d0 = iShield(R, t2, t3, t4, x, sp, true);
    } else if (kind == 4) {
      N0 = inz(vec3(cs * 26.0, sn * 26.0, x * 4.0), ikey(seed, 1)); N1 = inz(vec3(cs * 11.0, sn * 11.0, x * 3.0 + 7.0), ikey(seed, 2));
      d1 = iStrato(R, t2, t3, t4, x, cs, sn, 2.0 * sp, false); k1 = iK; d0 = iStrato(R, t2, t3, t4, x, cs, sn, sp, true);
    } else if (kind == 5) { d1 = iCones(seed, t2, t3, x, cs, sn, lx, ly, 2.0 * sp, false); k1 = iK; d0 = iCones(seed, t2, t3, x, cs, sn, lx, ly, sp, true); }
    else if (kind == 6) { d1 = iCaldera(R, seed, t2, t3, x, cs, sn, 2.0 * sp, false); k1 = iK; d0 = iCaldera(R, seed, t2, t3, x, cs, sn, sp, true); }
    else if (kind == 7) { d1 = iRise(R, seed, t2, x, cs, sn, 2.0 * sp, false); k1 = iK; d0 = iRise(R, seed, t2, x, cs, sn, sp, true); }
    else continue;
    k0 = iK;
    if (r < reach) {
      if (k0 > 0.0 || k1 > 0.0) {
        s0 = f0; s1 = f1;
        for (int j = 0; j < ${MAX_KEEP}; j++) {
          if (j >= n) break;
          float w = smth(4.0, 2.0, kr[j] / R);
          kd0[j] *= 1.0 - k0 * w; kd1[j] *= 1.0 - k1 * w; s0 += kd0[j]; s1 += kd1[j];
        }
      }
      if (n < ${MAX_KEEP}) { kd0[n] = d0; kd1[n] = d1; kr[n] = R; n++; } else { f0 += d0; f1 += d1; }
      s0 += d0; s1 += d1;
    }
    gImp = max(gImp, vec2(iBr, iDk));
  }
  return vec2(s0, s1);
}
`;
