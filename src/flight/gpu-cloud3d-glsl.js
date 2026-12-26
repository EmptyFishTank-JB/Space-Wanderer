// The clouds' deck as a volume, drawn (gpu-cloud3d.js says what and why): one full-screen pass over the frame the sea, the ground and the sky left, in two draws like the sheet's (gpu-sea-glsl.js
// SEA_FS_TOP, which it replaces below the ball's handoff and under the deck, SEA_FS_SKY's coarse underside too):
//   uMode 0  the color, premultiplied, blended onto the frame (one, one minus alpha): the sheet (the ball's own, flat, 2 km up, as SEA_FS_TOP lights and hazes it) where the eye is high, and the
//            march through the volume where it is low, the two cross-faded by height (gpu-cloud3d.js volK: all sheet over 120 km, all volume under 20 km, so the handoff's numbers are the sheet's);
//   uMode 1  the depth alone, where the deck is past half opaque (what is behind it is hidden for what is drawn after), from a shorter march with no light in it.
// The march: along the pixel's ray through the shell between the lowest base and the highest top (exact spheres, in the planet's own radius), clipped by what the frame holds there (the ground and ships
// in the depth, the mean sea's sphere); coarse steps over the empty (the column's cover and its height window alone) and fine ones in the cloud (the density, one light tap), the steps as long as a
// pixel and a half is wide at that distance and never fewer than the budget allows; early out at 97% opaque; a fixed per-pixel jitter on the first step (stable, no temporal noise). Front to back:
// each step adds its in-scattered light by the transmittance so far. What the ray left behind it is seen through the cloud: the deck is a premultiplied blend over the frame. The air between the eye
// and the cloud is the sea's own (seaAir) at the cloud's mean distance, the ball's aerial perspective included.
import { COMMON, INIT } from './gpu-sea-glsl.js';
import { CL3 } from './gpu-cloud3d.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);

export const SEA_FS_CLOUD3D = `${COMMON}${INIT}
uniform int uMode;
const float C3_ZMIN = ${f(CL3.zMin)}, C3_ZMAX = ${f(CL3.zMax)}, C3_REACH = ${f(CL3.maxMarch)};

// the light at a point of the cloud (0..255): the sun through the layer above it (analytic) and one tap, ambient sky weaker low in the deck, silver on the thin edges against the sun
vec3 c3Shade(vec3 pos, vec3 up, float h, C3Col c, float x, vec3 v, float foot, bool tap, float Rm) {
  vec3 L = uS[SH_L].xyz;
  float lamU = dot(L, up), lamE = lamU + sqrt(2.0 * max(h, 0.0) / Rm), sunU = lsSunSoft(lamE);
  float tauL = c.tau * (1.0 - c3Cdf(x, c.fc)) / max(0.12, lamU + 0.05);
  if (tap) {
    vec3 p2 = pos + L * 420.0;
    float r2 = length(p2);
    C3Col c2 = c3Col(toMap(p2 / r2), foot * 2.0, 2);
    float h2 = r2 - Rm, x2 = (h2 - c2.zB) / c2.th;
    if (c2.a > 0.004 && x2 > 0.0 && x2 < 1.0) tauL += c3Dens0(c2, h2) * 420.0 * 1.1;
  }
  float Tsun = exp(-tauL * 0.9) + 0.18 * exp(-tauL * 0.2);
  float cs = dot(v, L), k = clamp(fsFwd(0.55, cs) / 16.0, 0.0, 1.0);
  float warm = (1.0 - smoothstep(0.04, 0.32, lamE)) * min(1.0, uS[SH_SKY2].y * 40.0);
  vec3 sunC = mix(vec3(1.0), vec3(1.0, 0.6, 0.36), warm);
  float skyK = uS[SH_SKY2].x, amb = 0.06 + 0.34 * skyK * (0.28 + 0.72 * x);
  float lit = sunU * Tsun * (0.55 + 0.45 * k), silver = fsSilver(cs, lamE) * exp(-tauL * 0.35) * sunU;
  return uS[SH_CCOL].xyz * (amb + lit * sunC + silver);
}

void main() {
  if (hoBall(ivec2(gl_FragCoord.xy))) discard; // (the handoff's band: the ball's pixel, as it is for the ground: handoff-fade.js)
  seaInit();
  gl_FragDepth = 1e-12;
  ivec2 P = ivec2(gl_FragCoord.xy);
  float W = uS[SH_VIEW].x, Hh = uS[SH_VIEW].y, FOC = uS[SH_VIEW].z;
  float dx = (gl_FragCoord.x - W / 2.0) / FOC, dy = -(gl_FragCoord.y - Hh / 2.0) / FOC;
  vec3 v0 = uS[SH_CF].xyz + uS[SH_CR].xyz * dx + uS[SH_CU].xyz * dy;
  float vl = length(v0), H = uS[SH_EYE].x, Rm = uS[SH_EYE].y;
  vec3 v = v0 / vl, L = uS[SH_L].xyz;
  vec4 clv2 = uS[SH_CLV2];
  float vk = clv2.y;
  int steps = int(clv2.x + 0.5);
  if (uMode == 1) steps = min(steps, 16);
  vec3 o = vec3(0.0, 0.0, Rm + H);
  float bq = dot(o, v), co = dot(o, o);
  // what the frame holds along the ray: the ground and the ships in its depth, the mean sea's sphere
  float tS = 1e9, zb = zDecode(texelFetch(uBaseZ, P, 0));
  if (zb > 0.0) tS = vl / zb;
  { float dd = bq * bq - (co - Rm * Rm); if (dd >= 0.0) { float t0 = -bq - sqrt(dd); if (t0 > 0.0) tS = min(tS, t0); } }

  // ── the sheet: the ball's, from above (SEA_FS_TOP's own light and haze), what the volume is faded from ──
  vec3 sCol = vec3(0.0);
  float sA = 0.0, sIz = 0.0;
  if (vk < 1.0 && H > CLOUD_H) {
    float a2 = dot(v0, v0), bs = v0.z * (Rm + H), cs = (H - CLOUD_H) * (2.0 * Rm + H + CLOUD_H), disc = bs * bs - a2 * cs;
    if (disc >= 0.0 && bs < 0.0 && cs > 0.0) {
      float t = cs / (-bs + sqrt(disc));
      vec3 q = vec3(v0.x * t, v0.y * t, H + v0.z * t);
      float dist = t * vl;
      vec3 up = vec3(q.x, q.y, Rm + q.z);
      up /= length(up);
      vec3 tm = toMap(up);
      vec2 fuv = texUVG(tm);
      float a = cloudAt(fuv.x, fuv.y, tm, dist / FOC, 5) * uS[SH_SKY2].w;
      if (a > 0.004) {
        float lamG = dot(L, up), mu = max(-dot(v, up), 0.0005);
        float sh = 0.03 + lsSunSoft(lamG) + fsSilver(dot(v, L), lamG) * uS[SH_FLG].y;
        sCol = floor(clamp(seaAir(uS[SH_CCOL].xyz * sh, dist, v, up, CLOUD_H, mu, lamG), 0.0, 255.0));
        sA = a; sIz = 1.0 / t;
      }
    }
  }

  // ── the volume ──
  vec3 vCol = vec3(0.0);
  float vA = 0.0, vIz = 0.0;
  if (vk > 0.0 && steps > 0) {
    float R1 = Rm + C3_ZMAX, R0 = Rm + C3_ZMIN, dd = bq * bq - (co - R1 * R1);
    if (dd >= 0.0) {
      float sq = sqrt(dd), a0 = -bq - sq, a1 = -bq + sq;
      float s0 = max(a0, 0.0), e0 = a1, s1 = 1e30, e1 = -1.0;
      float d0 = bq * bq - (co - R0 * R0);
      if (d0 >= 0.0) {
        float q0 = sqrt(d0), i0 = -bq - q0, i1 = -bq + q0;
        if (i1 > 0.0) { if (i0 > 0.0) { e0 = min(a1, i0); s1 = i1; e1 = a1; } else { e0 = -1.0; s1 = i1; e1 = a1; } }
      }
      float tEnd = min(tS, s0 + C3_REACH);
      e0 = min(e0, tEnd); e1 = min(e1, tEnd);
      float len0 = max(e0 - s0, 0.0), len1 = max(e1 - s1, 0.0), ltot = len0 + len1;
      if (ltot > 1.0) {
        float t = s0, segEnd = e0;
        int seg = 0;
        if (len0 <= 0.0) { seg = 1; t = s1; segEnd = e1; }
        float T = 1.0, wsum = 0.0, dsum = 0.0, tHalf = -1.0;
        vec3 acc = vec3(0.0);
        float jit = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        bool fine = false, shade = uMode == 0, tap = clv2.z > 0.5 && uMode == 0;
        int nf = 0, miss = 0;
        t += jit * 40.0;
        for (int i = 0; i < 80; i++) {
          if (nf >= steps) break;
          if (t >= segEnd) {
            if (seg == 0 && len1 > 0.0) { seg = 1; t = s1 + jit * 40.0; segEnd = e1; fine = false; } else break;
            if (t >= segEnd) break;
          }
          vec3 pos = o + v * t;
          float r = length(pos), h = r - Rm, foot = t / FOC;
          vec3 up = pos / r, tm = toMap(up);
          float dsF = max(clamp(foot * 1.5, 28.0, 450.0), ltot / (0.8 * float(steps))), dsC = dsF * 2.6;
          if (!fine) {
            C3Col c = c3Col(tm, foot, 3);
            if (c.a > 0.01 && h > c.zB - dsC * 0.5 && h < c.zB + c.th + dsC * 0.5) { fine = true; miss = 0; t = max(t - dsC * 0.55, seg == 0 ? s0 : s1); }
            else t += dsC;
            continue;
          }
          C3Col c = c3Col(tm, foot, 5);
          float x = (h - c.zB) / c.th, rho = 0.0;
          bool inside = c.a > 0.004 && x > 0.0 && x < 1.0;
          if (inside) rho = c3Dens0(c, h) * C3_ERODE * c3Erode(toMap(pos), c.a, x);
          nf++;
          if (rho > 2e-5) {
            float ds = min(dsF, segEnd - t + 1.0), Ts = exp(-rho * ds), w = T * (1.0 - Ts);
            if (shade) acc += w * c3Shade(pos, up, h, c, x, v, foot, tap, Rm);
            wsum += w; dsum += w * t;
            if (tHalf < 0.0 && 1.0 - T * Ts > 0.5) tHalf = t;
            T *= Ts; miss = 0;
            if (T < 0.03) break;
          } else if (++miss > 3 && !inside) fine = false;
          t += dsF;
        }
        vA = 1.0 - T;
        if (vA > 0.003) {
          if (uMode == 1) {
            if (tHalf > 0.0) vIz = vl / max(tHalf, 1.0);
          } else {
            float dm = dsum / max(wsum, 1e-6);
            vec3 pm = o + v * dm;
            float rm = length(pm);
            vec3 um = pm / rm;
            vCol = clamp(seaAir(acc / vA, dm, v, um, rm - Rm, max(-dot(v, um), 0.0005), dot(L, um)), 0.0, 255.0);
          }
        }
      }
    }
  }

  // ── the two together ──
  float A = (1.0 - vk) * sA + vk * vA;
  if (A <= 0.004) discard;
  if (uMode == 1) {
    bool useV = vA > 0.5 && vIz > 0.0 && (vk >= 0.5 || sA <= 0.5);
    float iz = useV ? vIz : sA > 0.5 ? sIz : 0.0;
    if (A <= 0.5 || iz <= 0.0) discard;
    oColor = vec4(0.0);
    oDepth = zEncode(iz);
    gl_FragDepth = iz / (1.0 + iz);
    return;
  }
  oColor = vec4(((1.0 - vk) * sCol * sA + vk * vCol * vA) / 255.0, A);
  oDepth = vec4(0.0);
}`;
