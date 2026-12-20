// The ten genera in three layers, drawn (weather.js says what and why; gpu-cloud-wx-glsl.js is the density). Two programs:
//   SEA_FS_CLOUDL    the march, at half the picture's size (uScl 2): one raymarch through every layer. It writes the premultiplied color (RGBA16F) and, where the cloud is past half opaque, the distance's inverse
//                    (R32F) into a small framebuffer of its own, from the frame the sea, the ground and the sky left (its depth read at the pixel's block);
//   SEA_FS_CLOUDL_UP the depth-aware upsample into the frame, in two draws like the old volume's: the color blended on (one, one minus alpha), the depth alone by the depth test. Each full-size pixel takes the
//                    four half-size samples round it weighted by how near their own surface's depth is to its (an edge of a hull or a ridge keeps its cloud on the right side of it).
// The march (the old volume's skeleton): along the pixel's ray through the shell between the sea and the tropopause (exact spheres), clipped by what the frame holds there; the eye's column's broad fields kept
// for ~3.5 km of the ray; where no level holds the height the ray skips to the nearest level's edge (empty space), where one does it steps by the level's own length (low fine, mid 1.8 times, high 3.2); the
// budget of fine steps by the quality; a fixed per-pixel jitter; front to back, early out at 97% opaque. The light at a sample: the sun through the cloud toward it (two or four taps, each a full column of
// all ten genera) and through the layers above it (analytic), one tap straight up for the ambient the cloud above takes (dark bases), a three-term multiple scattering, the forward lobe and the silver lining,
// the sun reddening as it sets, the albedo lowered where the cloud is a rain-bearing one; the air between the eye and the cloud is the sea's own (seaAir). A veil of ice (cirrostratus, thin cirrus) makes the
// 22 degree halo about the sun. Inside a cloud the same integral fogs the pixels from the first step, so the fog thickens with the density, no switch.
import { COMMON, INIT } from './gpu-sea-glsl.js';
import { CL3 } from './gpu-cloud3d.js';
import { WX } from './weather.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);

export const SEA_FS_CLOUDL = `${COMMON}${INIT}
uniform float uScl;
uniform int uDbg;   // 1: the march's own numbers as colors (red the steps used, green the opacity, blue the last level), a dev hook (window.__c3dbg)
const float WL_ZMAX = ${f(WX.tropo.equator + 1500)}, WL_REACH = ${f(CL3.maxMarch)};

vec3 wxShade(vec3 pos, vec3 up, float h, vec4 d, in Wx w, vec3 v, float foot, int taps, float Rm, vec3 cc, int lv, float mpK) {
  vec3 L = uS[SH_L].xyz;
  float lamU = dot(L, up), lamE = lamU + sqrt(2.0 * max(h, 0.0) / Rm), sunU = lsSunSoft(lamE);
  float tauL = wxTauAbove(w, h) / max(0.12, lamU + 0.05) * 0.9;
  if (uDbg == 3) taps = 0; // (dev: no taps)
  if (uDbg == 4) return vec3(200.0); // (dev: the density alone)
  if (lv >= 4) taps = 1; // (a thin high layer: one tap toward the sun is enough)
  for (int k = 0; k < 4; k++) {
    if (k >= taps) break;
    float dist = k == 0 ? 130.0 : k == 1 ? 520.0 : 1500.0, seg = k == 0 ? 190.0 : k == 1 ? 450.0 : 1200.0;
    if (taps < 3) { dist = k == 0 ? 220.0 : 1100.0; seg = k == 0 ? 400.0 : 1500.0; }
    if (taps == 1) { dist = 450.0; seg = 1300.0; }
    vec3 p2 = pos + L * dist;
    float r2 = length(p2);
    vec3 up2 = p2 / r2, tm2 = toMap(up2);
    vec2 f2 = texUVG(tm2);
    WxF q2 = wxFine(tm2, f2, foot * 2.0, 2, w, mpK);
    vec4 d2 = wxDens(toMap(p2), tm2, r2 - Rm, w, q2, 2);
    tauL += d2.x * seg;
  }
  // the ambient: the cloud straight above shades the sky's light (a base is dark)
  float aoTau = wxTauAbove(w, h) * 0.6;
  if (lv < 4) { // (the thin high layers take the layers above by their covers alone: no tap straight up)
    vec3 p3 = pos + up * 520.0;
    float r3 = length(p3);
    vec3 up3 = p3 / r3, tm3 = toMap(up3);
    WxF q3 = wxFine(tm3, texUVG(tm3), foot * 2.0, 2, w, mpK);
    aoTau += wxDens(toMap(p3), tm3, r3 - Rm, w, q3, 2).x * 520.0;
  }
  float cs = dot(v, L), k = clamp(fsFwd(0.55, cs) / 16.0, 0.0, 1.0);
  float Tsun = exp(-tauL * 0.9) * (0.55 + 0.45 * k) + 0.22 * exp(-tauL * 0.25) + 0.08 * exp(-tauL * 0.07);
  float warm = (1.0 - smoothstep(0.04, 0.32, lamE)) * min(1.0, uS[SH_SKY2].y * 40.0);
  vec3 sunC = mix(vec3(1.0), vec3(1.0, 0.6, 0.36), warm);
  float skyK = uS[SH_SKY2].x, amb = 0.04 + skyK * (0.2 + 0.5 * exp(-aoTau * 0.09));
  float silver = fsSilver(cs, lamE) * exp(-tauL * 0.35) * sunU;
  float df = d.y / max(d.x, 1e-9), rf = d.w / max(d.x, 1e-9), iz = d.z / max(d.x, 1e-9);
  vec3 col = cc * mix(1.0, 0.72, df) * mix(1.0, 0.8, rf);
  col = mix(col, col * vec3(0.93, 0.98, 1.06), iz);
  return max(col * (amb + sunU * Tsun * sunC + silver), cc * 0.05);
}

void main() {
  seaInit();
  gl_FragDepth = 1e-12;
  vec2 fcen = (floor(gl_FragCoord.xy) + 0.5) * uScl;
  ivec2 P = ivec2(fcen);
  float W = uS[SH_VIEW].x, Hh = uS[SH_VIEW].y, FOC = uS[SH_VIEW].z;
  float dx = (fcen.x - W / 2.0) / FOC, dy = -(fcen.y - Hh / 2.0) / FOC;
  vec3 v0 = uS[SH_CF].xyz + uS[SH_CR].xyz * dx + uS[SH_CU].xyz * dy;
  float vl = length(v0), H = uS[SH_EYE].x, Rm = uS[SH_EYE].y;
  vec3 v = v0 / vl, L = uS[SH_L].xyz;
  vec4 clv2 = uS[SH_CLV2];
  float vk = clv2.y;
  int steps = int(clv2.x * (clv2.z > 0.5 ? 1.0 : 0.55) + 0.5), taps = clv2.z > 0.5 ? 2 : 1; // (VOLUME HIGH two taps toward the sun, LOW one)
  vec3 o = vec3(0.0, 0.0, Rm + H);
  float bq = dot(o, v), co = dot(o, o);
  float tS = 1e9, zb = zDecode(texelFetch(uBaseZ, P, 0));
  if (zb > 0.0) tS = vl / zb;
  { float dd = bq * bq - (co - Rm * Rm); if (dd >= 0.0) { float t0 = -bq - sqrt(dd); if (t0 > 0.0) tS = min(tS, t0); } }

  // ── the sheet from above (the ball's own, what the volume is faded from) ──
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
      float a = cloudAt(fuv.x, fuv.y, tm, dist / FOC * uScl, 5) * uS[SH_SKY2].w;
      if (a > 0.004) {
        float lamG = dot(L, up), mu = max(-dot(v, up), 0.0005);
        float sh = 0.03 + lsSunSoft(lamG) + fsSilver(dot(v, L), lamG) * uS[SH_FLG].y;
        sCol = floor(clamp(seaAir(uS[SH_CCOL].xyz * sh, dist, v, up, CLOUD_H, mu, lamG), 0.0, 255.0));
        sA = a; sIz = 1.0 / t;
      }
    }
  }

  // ── the volume: all ten genera ──
  vec3 vCol = vec3(0.0), halo = vec3(0.0), sunGl = vec3(0.0);
  float glowA = 0.0;
  float vA = 0.0, vIz = 0.0, dbgN = 0.0, dbgL = 0.0, nanD = 0.0, nanS = 0.0;
  if (vk > 0.0 && steps > 0) {
    float R1 = Rm + WL_ZMAX, R0 = Rm, dd = bq * bq - (co - R1 * R1);
    if (dd >= 0.0) {
      float sq = sqrt(dd), a0 = -bq - sq, a1 = -bq + sq;
      float s0 = max(a0, 0.0), e0 = a1, s1 = 1e30, e1 = -1.0;
      float d0 = bq * bq - (co - R0 * R0);
      if (d0 >= 0.0) {
        float q0 = sqrt(d0), i0 = -bq - q0, i1 = -bq + q0;
        if (i1 > 0.0) { if (i0 > 0.0) { e0 = min(a1, i0); s1 = i1; e1 = a1; } else { e0 = -1.0; s1 = i1; e1 = a1; } }
      }
      float tEnd = min(tS, s0 + (clv2.z > 0.5 ? WL_REACH : 90000.0)); // (VOLUME LOW sees 90 km along a ray, HIGH 200)
      e0 = min(e0, tEnd); e1 = min(e1, tEnd);
      float len0 = max(e0 - s0, 0.0), len1 = max(e1 - s1, 0.0), ltot = len0 + len1;
      if (ltot > 1.0) {
        float t = s0, segEnd = e0;
        int seg = 0;
        if (len0 <= 0.0) { seg = 1; t = s1; segEnd = e1; }
        float T = 1.0, wsum = 0.0, dsum = 0.0, tHalf = -1.0, tauIce = 0.0;
        vec3 acc = vec3(0.0);
        float jit = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        Wx w;
        bool have = false, emptyLast = false;
        int nf = 0;
        float dsLast = 30.0;
        vec3 wP = vec3(0.0);
        t += jit * 40.0;
        for (int i = 0; i < 150; i++) {
          if (nf >= steps + steps / 2 || i > steps * 3 + 30) break;
          if (t >= segEnd) {
            if (seg == 0 && len1 > 0.0) { seg = 1; t = s1 + jit * 40.0; segEnd = e1; } else break;
            if (t >= segEnd) break;
          }
          // (the sample is a stratified one in the step that began here: each pixel's own jitter, so thin layers are not sampled on one set of rings)
          float tj = t + jit * dsLast;
          vec3 pos = o + v * tj;
          float r = length(pos), h = r - Rm, foot = tj / FOC * uScl;
          vec3 up = pos / r, tm = toMap(up);
          vec2 f2 = texUVG(tm);
          vec3 dp = pos - wP;
          if (!have || dot(dp, dp) > (emptyLast ? 1.6e8 : 4.5e7)) { w = wxBroad(tm, f2, dot(L, up), pos); wP = pos; have = true; }
          float dsF = clamp(max(foot * 1.5, t * 0.055), 28.0, 2600.0);
          dsLast = dsF;
          int lv = wxLevels(w, h);
          emptyLast = lv == 0;
          if (lv == 0) {
            float gap = wxGap(w, h), vz = max(abs(dot(v, up)), 0.03);
            t += clamp(gap / vz * 0.92, dsF * 1.5, 12000.0);
            continue;
          }
          float ds = min(min(dsF * ((lv & 1) != 0 ? 1.0 : (lv & 2) != 0 ? 1.8 : 2.4), (lv & 1) != 0 ? 2600.0 : (lv & 2) != 0 ? 700.0 : 500.0), segEnd - t + 1.0);
          dsLast = ds;
          WxF q = wxFine(tm, f2, foot, (lv & 1) != 0 ? 4 : 1, w, -1.0);
          if ((lv & 1) != 0 && lv == 1 && q.mp < 0.01 && q.cu < 0.01 && q.st < 0.01 && q.cb < 0.02 && w.cNs < 0.02) { t += ds * 2.0; continue; }
          dbgL = float(lv);
          vec4 d = wxDens(toMap(pos), tm, h, w, q, 4);
          if (any(isnan(d)) || any(isinf(d))) nanD = 1.0;
          if (d.x < 0.0) nanD = 0.5;
          if (d.x > 2e-5) {
            ds = min(ds, (taps > 1 ? 3.0 : 5.0) / d.x); dsLast = ds; // (a dense sample covers no more than three mean free paths: no single sample is a whole tower, and the step shortens where the cloud is dense)
            nf++; dbgN = float(nf);
            float Ts = exp(-d.x * ds), wt = T * (1.0 - Ts);
            if (d.x * ds > 0.03) acc += wt * wxShade(pos, up, h, d, w, v, foot, (taps == 1 && lv > 1) ? 0 : taps, Rm, uS[SH_CCOL].xyz, lv, q.mp);
            else if (d.x * ds > 0.0004) { // (a faint wisp: its light is the sky's and the sun's through the layers above, no taps)
              float lamE = dot(L, up) + sqrt(2.0 * max(h, 0.0) / Rm), tAb = wxTauAbove(w, h) / max(0.12, dot(L, up) + 0.05) * 0.9;
              float skyK2 = uS[SH_SKY2].x, warm2 = (1.0 - smoothstep(0.04, 0.32, lamE)) * min(1.0, uS[SH_SKY2].y * 40.0);
              acc += wt * uS[SH_CCOL].xyz * ((0.04 + skyK2 * 0.55) * 1.0 + lsSunSoft(lamE) * (exp(-tAb) * 0.8 + 0.1) * mix(vec3(1.0), vec3(1.0, 0.6, 0.36), warm2) + fsSilver(dot(v, L), lamE) * 0.5 * lsSunSoft(lamE));
            }
            if (uDbg != 8 && w.cCb > 0.3 && q.cb > 0.45) { float fl = uDbg == 2 ? q.cb * 0.9 * smoothstep(0.04, 0.25, (h - w.zt - w.lcl * 0.9 - 250.0) / max(w.tropo - w.zt - w.lcl * 0.9 - 250.0, 1000.0)) : wxFlash(q, w, h - w.zt, uS[SH_CCOL].w); acc += wt * fl * vec3(190.0, 205.0, 255.0) * 1.4; }
            wsum += wt; dsum += wt * tj;
            tauIce += d.z * ds;
            if (tHalf < 0.0 && 1.0 - T * Ts > 0.5) tHalf = tj;
            T *= Ts;
            if (T < 0.03) break;
          }
          t += ds;
        }
        vA = 1.0 - T;
        if (vA > 0.003) {
          float dm = dsum / max(wsum, 1e-6);
          vec3 pm = o + v * dm;
          float rm = length(pm);
          vec3 um = pm / rm;
          vec3 raw = acc / vA;
          // (the air's haze over a cloud far along the ray: it can grey it toward the sky but never ink it black, which a thick mid deck seen edge-on at the horizon did: the floor is 0.55 of its own light)
          vCol = clamp(uDbg == 6 ? raw : max(seaAir(raw, min(dm, 150000.0), v, um, clamp(rm - Rm, 0.0, 20000.0), max(-dot(v, um), 0.0005), dot(L, um)), raw * 0.55), 0.0, 255.0);
          vIz = tHalf > 0.0 ? vl / max(tHalf, 1.0) : 0.0;
        }
        // the 22 degree halo of the veil of ice about the sun (and the fainter outer ring)
        float ang = acos(clamp(dot(v, L), -1.0, 1.0)), sunU = lsSunSoft(dot(L, vec3(0.0, 0.0, 1.0)));
        float ring = exp(-wxSq((ang - WX_HALO) / WX_HALOW)) + 0.16 * exp(-wxSq((ang - 0.668) / 0.05)) + 0.05 * exp(-wxSq(ang / 0.5));
        vec3 ringC = mix(vec3(1.0, 0.7, 0.6), vec3(0.72, 0.86, 1.0), smoothstep(WX_HALO - 0.015, WX_HALO + 0.05, ang));
        halo = (1.0 - exp(-tauIce * 4.5)) * ring * 85.0 * sunU * ringC * clamp(T * 1.5, 0.0, 1.0);
        // the sun through a thin sheet as through ground glass: a bright blur with no edge (the cloud's alpha takes over the disc over a few degrees, so the disc's own edge is not seen)
        float tauT = -log(max(T, 1e-3)), thin = (1.0 - exp(-tauT * 2.2)) * exp(-tauT * 0.6);
        sunGl = sunU * thin * (exp(-wxSq(ang / 0.05)) * 380.0 + exp(-wxSq(ang / 0.2)) * 80.0) * vec3(1.0, 0.97, 0.9);
        glowA = clamp(thin * 1.8 * exp(-wxSq(ang / 0.07)), 0.0, 0.9);
      }
    }
  }

  if (uDbg == 5) { oColor = vec4(nanD, isnan(vCol.x) || isnan(vA) ? 1.0 : 0.0, vA, 1.0); oDepth = vec4(0.0, 0.0, 0.0, 1.0); return; }
  if (uDbg == 1) { oColor = vec4(dbgN / float(steps + steps / 2), vA, dbgL / 7.0, 1.0); oDepth = vec4(0.0, 0.0, 0.0, 1.0); return; }
  // ── the two together ──
  float A = (1.0 - vk) * sA + vk * (vA + (1.0 - vA) * glowA);
  float hl = max(max(halo.r, max(halo.g, halo.b)), max(sunGl.r, max(sunGl.g, sunGl.b)));
  if (A <= 0.004 && hl < 0.4) { oColor = vec4(0.0); oDepth = vec4(0.0); return; }
  bool useV = vA > 0.5 && vIz > 0.0 && (vk >= 0.5 || sA <= 0.5);
  float iz = useV ? vIz : sA > 0.5 ? sIz : 0.0;
  oDepth = vec4(A > 0.5 ? iz : 0.0, 0.0, 0.0, 1.0);
  vec4 fc = vec4(((1.0 - vk) * sCol * sA + vk * (vCol * vA + halo + sunGl)) / 255.0, A);
  if (any(isnan(fc)) || any(isinf(fc))) { if (uDbg == 7) { oColor = vec4(1.0, 0.0, 1.0, 1.0); return; } oColor = vec4(0.0); oDepth = vec4(0.0); return; } // (a stray NaN is no cloud, not black ink)
  oColor = fc;
}`;

export const SEA_FS_CLOUDL_UP = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uBaseZ;
uniform sampler2D uCh;
uniform int uMode;
/*Z_GLSL*/
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
// the half-size sample (i, j)'s surface: the frame's depth at its block's middle pixel
float zAtHalf(ivec2 ij, ivec2 lim) { return zDecode(texelFetch(uBaseZ, min(ij * 2 + 1, lim), 0)); }
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy), lim = textureSize(uBaseZ, 0) - 1, hs = textureSize(uCh, 0) - 1;
  float z0 = zDecode(texelFetch(uBaseZ, P, 0));
  vec2 u = (gl_FragCoord.xy / 2.0) - 0.5, fr = fract(u);
  ivec2 i0 = ivec2(floor(u));
  vec4 sum = vec4(0.0);
  float ws = 0.0, best = -1.0, bestIz = 0.0;
  for (int k = 0; k < 4; k++) {
    ivec2 dk = ivec2(k & 1, k >> 1), ij = clamp(i0 + dk, ivec2(0), hs);
    float bw = (dk.x == 1 ? fr.x : 1.0 - fr.x) * (dk.y == 1 ? fr.y : 1.0 - fr.y);
    float zk = zAtHalf(ij, lim), rd = abs(zk - z0) / (max(zk, z0) + 1e-9);
    float wk = bw * exp(-min(rd, 1.0) * 28.0) + 1e-5;
    vec4 c = texelFetch(uCh, ij, 0);
    sum += c * wk; ws += wk;
    if (wk > best) { best = wk; bestIz = c.r; }
  }
  if (uMode == 0) { oColor = sum / ws; oDepth = vec4(0.0); return; }
  gl_FragDepth = 1e-12;
  float iz = bestIz;
  if (iz <= 0.0) discard;
  oColor = vec4(0.0);
  oDepth = zEncode(iz);
  gl_FragDepth = iz / (1.0 + iz);
}`;

/** The weather field read out for the tools and the tests (GpuSea.debugWeather): a lat/lon grid's covers in four packets (uPack), a float target. Never part of a frame. */
export const SEA_FS_WXDBG = `${COMMON}${INIT}
uniform vec4 uBox;   // lat0, lat1, lon0, lon1 (rad)
uniform vec3 uGrid;  // nx, ny, the sun's height
uniform int uPack;
void main() {
  seaInit();
  vec2 uv = gl_FragCoord.xy / uGrid.xy;
  float lat = mix(uBox.x, uBox.y, uv.y), lon = mix(uBox.z, uBox.w, uv.x);
  vec3 tm = vec3(cos(lat) * cos(lon), cos(lat) * sin(lon), sin(lat));
  vec2 f = texUVG(tm);
  Wx w = wxBroad(tm, f, uGrid.z, vec3(0.0));
  float mp = (FLAGS & CLOUDS) != 0 ? cloudCover(f.x + OFF, f.y, 1e9, 1) : 0.0;
  if (uPack == 0) oColor = vec4(w.cCi, w.cCs, w.cAs, w.cNs);
  else if (uPack == 1) oColor = vec4(w.cAc, w.cCc, w.cCb, w.cCu);
  else if (uPack == 2) oColor = vec4(w.sys, w.hum, w.ins, w.zt);
  else oColor = vec4(mp, w.shSt, w.lift, w.lee);
  oDepth = vec4(0.0);
}`;

/**
 * The ground's shade under the clouds, on the card (the ground's `uCloud`): the sun's optical depth through all ten genera (c3SunLitG, the function the sea's nodes use) at a coarse grid of the picture's
 * pixels, where each node's ray meets the ground (the sphere under the eye: uGs.x its height over the sea); a CLOUD_NODES + 1 by CLOUD_NODES_H + 1 R8 texture the ground's fragment shader reads by its pixel's
 * place on the screen. Drawn each frame before the ground, no readback.
 */
export const SEA_FS_SHADOW = `${COMMON}${INIT}
uniform vec4 uGs;   // the ground under the eye's height over the sea (m), the nodes across, the nodes down
void main() {
  seaInit();
  oDepth = vec4(0.0);
  vec2 nd = uGs.yz;
  vec2 px = floor(gl_FragCoord.xy) / nd * uS[SH_VIEW].xy;
  float FOC = uS[SH_VIEW].z;
  float dx = (px.x - uS[SH_VIEW].x * 0.5) / FOC, dy = -(px.y - uS[SH_VIEW].y * 0.5) / FOC;
  vec3 v0 = uS[SH_CF].xyz + uS[SH_CR].xyz * dx + uS[SH_CU].xyz * dy;
  vec3 v = v0 / length(v0), L = uS[SH_L].xyz;
  float H = uS[SH_EYE].x, Rm = uS[SH_EYE].y, gz = uGs.x, Rg = Rm + gz;
  vec3 o = vec3(0.0, 0.0, Rm + H);
  float bq = dot(o, v), dd = bq * bq - (dot(o, o) - Rg * Rg), lit = 1.0;
  if (dd >= 0.0 && L.z > 0.02) {
    float t = -bq - sqrt(dd);
    if (t > 0.0) {
      vec3 pos = o + v * t;
      lit = c3SunLitG(vec3(pos.x, pos.y, 0.0), L, max(700.0, t * (uS[SH_VIEW].x / nd.x) / FOC), gz);
    }
  }
  oColor = vec4(lit, 0.0, 0.0, 1.0);
}`;

/**
 * Inside a cloud, the cockpit too: after the models' pass (the cockpit's own pass is drawn after the clouds, so the cloud's integral never reached its pixels), the pixels of the frame that are within 8 m of the eye
 * (the cockpit's shell and glass) are veiled toward the color the cloud has behind them, by how near the cloud's half-opaque distance is (inside it: well under 500 m): the canopy view grays with the world outside it,
 * consistently. The HUD is drawn after and stays crisp. Reads the march's half-size targets (color, the inverse distance); one draw, no readback.
 */
export const SEA_FS_VEIL = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uBaseZ;
uniform sampler2D uCh;
uniform sampler2D uZ;
/*Z_GLSL*/
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy), hs = textureSize(uCh, 0) - 1;
  float zb = zDecode(texelFetch(uBaseZ, P, 0));
  oDepth = vec4(0.0);
  if (zb < 0.12) discard;   // (farther than 8 m: the world's, the cloud pass has fogged it)
  ivec2 hp = clamp(P / 2, ivec2(0), hs);
  float iz = texelFetch(uZ, hp, 0).r;
  vec4 c = texelFetch(uCh, hp, 0);
  if (iz <= 0.0 || c.a < 0.05) discard;
  float k = (1.0 - smoothstep(80.0, 520.0, 1.0 / iz)) * min(1.0, c.a * 1.1) * 0.6;
  oColor = vec4(c.rgb / max(c.a, 0.05) * k, k);
}`;
