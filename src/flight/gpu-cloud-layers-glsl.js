// The ten genera in three layers, drawn (weather.js says what and why; gpu-cloud-wx-glsl.js is the density). Two programs (and the soft filter between them, SEA_FS_CLOUDL_SOFT, below):
//   SEA_FS_CLOUDL    the march, at half the picture's size (uScl 2): one raymarch through every layer. It writes the premultiplied color (RGBA16F) and, where the cloud is past half opaque, the distance's inverse
//                    (R32F) into a small framebuffer of its own, from the frame the sea, the ground and the sky left (its depth read at the pixel's block);
//   SEA_FS_CLOUDL_UP the depth-aware upsample into the frame, in two draws like the old volume's: the color blended on (one, one minus alpha), the depth alone by the depth test. Each full-size pixel takes the
//                    four half-size samples round it weighted by how near their own surface's depth is to its (an edge of a hull or a ridge keeps its cloud on the right side of it). By default the color
//                    it reads is first softened at the half size (SEA_FS_CLOUDL_SOFT, the cloud-speck fix: thin edges smooth, not blocky specks; ?cloudsmooth=0 the march's own).
// The march (the old volume's skeleton): along the pixel's ray through the shell between the sea and the tropopause (exact spheres), clipped by what the frame holds there; the eye's column's broad fields kept
// for ~3.5 km of the ray; where no level holds the height the ray skips to the nearest level's edge (empty space), where one does it steps by the level's own length (low fine, mid 1.8 times, high 3.2); the
// budget of fine steps by the quality; a fixed per-pixel jitter; front to back, early out at 97% opaque. The light at a sample: the sun through the cloud toward it (two or four taps, each a full column of
// all ten genera) and through the layers above it (analytic), one tap straight up for the ambient the cloud above takes (dark bases), a three-term multiple scattering, the forward lobe and the silver lining,
// the sun reddening as it sets, the albedo lowered where the cloud is a rain-bearing one; the air between the eye and the cloud is the sea's own (seaAir). A veil of ice (cirrostratus, thin cirrus) makes the
// 22 degree halo about the sun. Inside a cloud the same integral fogs the pixels from the first step, so the fog thickens with the density, no switch.
// NEAR THE EYE ONLY (weather.js WX.near): inside a cloud the extinction is raised to a real cumulus's (visibility 130 m, a cumulonimbus 80 m) within a few hundred meters, with wisps of 25 to 70 m that drift
// with the cloud and stream past; farther off, the light's taps and the ground's shade keep the densities as they are. THE POOLED FOG (weather.js fogPoolOf: valley and canyon fog, clear nights and dawns) is
// its own analytic layer (wxPool): no steps of the march, no jitter; the ground's depth cuts it, so peaks stand out of it and valleys fill.
// Beside the color the march writes, for the upsample and the pass that fades ships, herds and cities into the cloud (SEA_FS_VEIL): (the depth to write: the cloud's inverse depth where it is past half opaque
// and at least 2 km off, else 0; the frame's own inverse depth the march saw; where the cloud starts, m; where it is half opaque, m).
import { COMMON, INIT } from './gpu-sea-glsl.js';
import { HANDOFF_GLSL } from './handoff-fade.js';
import { CL3 } from './gpu-cloud3d.js';
import { WX } from './weather.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);

// the march's ray: the pixel's direction (at the march's scale uScl), the eye's center, the frame's surface along it (tS: where it hides the cloud, cut by the sea level's sphere; tGround: before the cut).
// Both the march and the fogs' pass (SEA_FS_CLOUDF) take it from here, so they see the very same ray
const CL_RAY = `  vec2 fcen = (floor(gl_FragCoord.xy) + 0.5) * uScl;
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
  float zbSurf = max(zb, 0.0);
  float tGround = tS; // (the surface the picture drew, before the sea level's cut below: the canyons' floors lie under it, and their fog with them)
  { float dd = bq * bq - (co - Rm * Rm); if (dd >= 0.0) { float t0 = -bq - sqrt(dd); if (t0 > 0.0) tS = min(tS, t0); } }
`;
// what the march and the fogs' pass share: the sea's common part, the fogs' and the light's functions (each program is cut to what its main() reaches: glsl-strip.js)
const CL_LIB = `${COMMON}${INIT}
uniform sampler2D uFogC; // the fogs' pass's color (premultiplied, 0..255, and its opacity: RGBA32F)
uniform sampler2D uFogT; // where the fog starts and where it is half opaque, m (RGBA32F)
uniform float uScl;
uniform int uDbg;   // 1: the march's own numbers as colors (red the steps used, green the opacity, blue the last level), a dev hook (window.__c3dbg)
uniform int uSmooth; // 1 (the default, gpu-cloud3d.js cloudSmoothOn): the jitter spread evenly over every 3 x 3 of pixels, for the soft filter (SEA_FS_CLOUDL_SOFT); 0 (?cloudsmooth=0): the old white-noise hash
const float WL_ZMAX = ${f(WX.tropo.equator + 1500)}, WL_REACH = ${f(CL3.maxMarch)};
const float WN_SIG = 3.9 / ${f(WX.near.vis)}, WN_SIGCB = 3.9 / ${f(WX.near.visCb)}, WN_FROM = ${f(WX.near.from)}, WN_TO = ${f(WX.near.to)}, WN_WISP = ${f(WX.near.wisp)};

// a fog's color along the ray (0..255): lit by the sky it lies under, then the air's haze to where it is half opaque
vec3 wxFogCol(in Wx w, vec3 o, vec3 v, float lamG, float zTop, float tHalf, float tM) {
  float Rm = uS[SH_EYE].y;
  vec3 L = uS[SH_L].xyz;
  float lamE = lamG + sqrt(2.0 * max(zTop, 0.0) / Rm), tAb = wxTauAbove(w, zTop) / max(0.12, lamG + 0.05) * 0.9;
  float warm = (1.0 - smoothstep(0.04, 0.32, lamE)) * min(1.0, uS[SH_SKY2].y * 40.0);
  vec4 K7 = uS[SH_CLV7];
  vec3 base = K7.x >= 0.0 ? K7.xyz : uS[SH_CCOL].xyz;
  // (lit by the sky it lies under, more than the clouds above: a fog at dawn is pale, not a black slab)
  vec3 col = uS[SH_SKY].xyz * uS[SH_SKY2].x * 0.55 + base * (0.09 + uS[SH_SKY2].x * 0.6 + lsSunSoft(lamE) * (exp(-tAb) * 0.6 + 0.08) * mix(vec3(1.0), vec3(1.0, 0.6, 0.36), warm) + fsSilver(dot(v, L), lamE) * 0.35 * lsSunSoft(lamE));
  float dm = min(tHalf < 1e8 ? tHalf : tM * 0.5, 150000.0);
  vec3 pm = o + v * dm, um = normalize(pm);
  col = clamp(seaAir(col, dm, v, um, max(length(pm) - Rm, 0.0), max(-dot(v, um), 0.0005), dot(L, um)), 0.0, 255.0);
  return col;
}
// the pooled fog along the ray (to tEnd): (its color 0..255 times its opacity, the opacity); t0 where it starts, tHalf where it is half opaque (1e9: not)
vec4 wxPool(vec3 o, vec3 v, float tEnd, float foot, out float t0, out float tHalf) {
  t0 = 1e9; tHalf = 1e9;
  vec4 K6 = uS[SH_CLV6];
  float depth = K6.x, sig = K6.y, gain = K6.z, fall = max(K6.w, 1.0), Rm = uS[SH_EYE].y, H = uS[SH_EYE].x;
  if (gain <= 0.0 || sig <= 0.0 || (H > 12000.0 && dot(o, v) >= 0.0)) return vec4(0.0);
  float tM = min(tEnd, 60000.0);
  if (tM <= 1.0) return vec4(0.0);
  // the weather of the column the ray mostly crosses near (a calm clear night or dawn, humid air)
  vec3 pc = o + v * min(tM * 0.5, 5000.0), L = uS[SH_L].xyz;
  vec3 upc = normalize(pc), tmc = toMap(upc);
  float lamG = dot(L, upc);
  if (lamG > 0.45 && uS[SH_CLW3].z <= 0.0) return vec4(0.0);
  Wx w = wxBroad(tmc, texUVG(tmc), lamG, pc);
  float cov = gain * smoothstep(0.45, 0.72, w.hum) * (1.0 - smoothstep(0.14, 0.42, lamG)) * (1.0 - smoothstep(0.6, 0.8, w.sys)) * (1.0 - smoothstep(0.35, 0.65, w.ins));
  float keep = uS[SH_CLW3].z; // (a world whose fog stays: that share of it in humid air, whatever the sun's height, fading by day above it)
  if (keep > 0.0) cov = max(cov, gain * keep * smoothstep(0.4, 0.65, w.hum));
  if (cov < 0.02) return vec4(0.0);
  float tau = 0.0, ta = 0.0, zTop = 0.0, ha = H;
  for (int k = 1; k <= 14; k++) {
    float q = float(k) / 14.0, tb = tM * q * q, tm1 = 0.5 * (ta + tb);
    vec3 pb = o + v * tb, pm = o + v * tm1;
    float hb = length(pb) - Rm;
    vec3 upm = normalize(pm), tm = toMap(upm);
    float zF = wxGround(texUVG(tm)).y + depth;
    // (the run split at its middle: the sphere's curve)
    float hm = length(pm) - Rm, u0 = (zF - ha) / fall + 0.5, um = (zF - hm) / fall + 0.5, u1 = (zF - hb) / fall + 0.5;
    float frac = 0.5 * (wxPoolRun(u0, um) + wxPoolRun(um, u1));
    if (frac > 0.002) {
      vec3 pd = wxDrift(tm, 1.0) * Rm;
      float bank = 0.65 * wxN(pd / 9000.0) + 0.35 * wxN(pd / 2300.0 + 5.2), m = wxMask(bank, clamp(cov * 1.15, 0.0, 1.0), 0.4);
      float dt = sig * m * frac * (tb - ta);
      if (dt > 0.001) {
        if (t0 > 1e8) { t0 = ha > zF ? ta + (tb - ta) * clamp((ha - zF) / max(ha - hb, 1.0), 0.0, 1.0) : ta; zTop = zF; }
        if (tau < 0.69 && tau + dt >= 0.69) tHalf = ta + (tb - ta) * (0.69 - tau) / dt;
        tau += dt;
      }
    }
    ta = tb; ha = hb;
    if (tau > 5.0) break;
  }
  if (tau <= 0.003) return vec4(0.0);
  float A = 1.0 - exp(-tau);
  return vec4(wxFogCol(w, o, v, lamG, zTop, tHalf, tM) * A, A);
}

// the fog canyons' sheets (canyon-fog.js, whose canyonFogAt is the twin): each a footprint (|across| < half, |along| < len) with a top that runs with the canyon's floor. The ray is cut to the
// footprint first (across and along are linear along it), so a canyon a few km wide is sampled finely however far off it is
vec4 wxCanyon(vec3 o, vec3 v, float tEnd, out float t0, out float tHalf) {
  t0 = 1e9; tHalf = 1e9;
  vec4 K = uS[SH_CFOG];
  float Rm = uS[SH_EYE].y, H = uS[SH_EYE].x, tau = 0.0, zTop = 0.0, lamF = 0.0, tMf = 0.0;
  if (H > 12000.0 && dot(o, v) >= 0.0) return vec4(0.0);
  vec3 L = uS[SH_L].xyz;
  for (int i = 0; i < 2; i++) {
    vec4 A = i == 0 ? uS[SH_CFA0] : uS[SH_CFA1], B = i == 0 ? uS[SH_CFB0] : uS[SH_CFB1], T = i == 0 ? uS[SH_CFT0] : uS[SH_CFT1];
    float half_ = B.w, len = T.w, slope = i == 0 ? K.z : K.w;
    if (half_ <= 0.0) continue;
    vec3 mo = toMap(o), mv = toMap(v);
    vec2 p0 = vec2(dot(mo, B.xyz), dot(mo, T.xyz)), dp = vec2(dot(mv, B.xyz), dot(mv, T.xyz)), lim = vec2(half_, len);
    float a = 1.0, b = tEnd;
    for (int k = 0; k < 2; k++) {
      if (abs(dp[k]) < 1e-6) { if (abs(p0[k]) >= lim[k]) b = 0.0; continue; }
      float q = (-lim[k] - p0[k]) / dp[k], r = (lim[k] - p0[k]) / dp[k];
      a = max(a, min(q, r)); b = min(b, max(q, r));
    }
    if (b <= a) continue;
    vec3 mid = o + v * (0.5 * (a + b));
    if (dot(toMap(normalize(mid)), A.xyz) <= 0.9) continue; // (the far side of the world)
    float lam = dot(L, normalize(mid)), gain = mix(1.0, K.y, smoothstep(0.12, 0.32, lam));
    float ta = a, ha = length(o + v * a) - Rm;
    for (int k = 1; k <= 16; k++) {
      float q = float(k) / 16.0, tb = a + (b - a) * q * (0.35 + 0.65 * q), tm = 0.5 * (ta + tb);
      vec3 pm = o + v * tm;
      float hb = length(o + v * tb) - Rm, hm = length(pm) - Rm;
      vec2 xy = p0 + dp * tm;
      float zF = A.w + slope * xy.y, u0 = (zF - ha) / 80.0 + 0.5, um = (zF - hm) / 80.0 + 0.5, u1 = (zF - hb) / 80.0 + 0.5;
      float frac = 0.5 * (wxPoolRun(u0, um) + wxPoolRun(um, u1));
      if (frac > 0.002) {
        vec2 edge = 1.0 - smoothstep(0.72 * lim, lim, abs(xy));
        vec3 pd = wxDrift(toMap(normalize(pm)), 1.0) * Rm;
        float m = 0.55 + 0.45 * smoothstep(0.25, 0.75, 0.65 * wxN(pd / 1700.0) + 0.35 * wxN(pd / 430.0 + 5.2));
        float dt = K.x * gain * edge.x * edge.y * m * frac * (tb - ta);
        if (dt > 0.001) {
          t0 = min(t0, ha > zF ? ta + (tb - ta) * clamp((ha - zF) / max(ha - hb, 1.0), 0.0, 1.0) : ta);
          if (tau < 0.69 && tau + dt >= 0.69) tHalf = ta + (tb - ta) * (0.69 - tau) / dt;
          tau += dt; zTop = zF; lamF = lam; tMf = b;
        }
      }
      ta = tb; ha = hb;
      if (tau > 5.0) break;
    }
  }
  if (tau <= 0.003) return vec4(0.0);
  float alpha = 1.0 - exp(-tau);
  vec3 pc = o + v * min(tMf * 0.5, 5000.0), up = normalize(pc), tmc = toMap(up);
  Wx w = wxBroad(tmc, texUVG(tmc), lamF, pc);
  return vec4(wxFogCol(w, o, v, lamF, zTop, tHalf, tMf) * alpha, alpha);
}

// A lit sample's light taps (the march's state machine below looks the clouds up at one point a turn: a sample, or one of its taps; docs/engine/d3d-shaders.md). The taps toward the sun (k < 4,
// while k < taps), then the ambient's: the cloud straight above shades the sky's light (a base is dark; k == 4, the thin high layers take the layers above by their covers alone: no tap straight up).
// How many toward the sun: -1 none at all (dev: the density alone).
int wxTapsOf(int taps, int lv) {
  if (uDbg == 3) taps = 0; // (dev: no taps)
  if (uDbg == 4) return -1; // (dev: the density alone)
  if (lv >= 4) taps = 1; // (a thin high layer: one tap toward the sun is enough)
  return taps;
}
// tap k's point and the length it stands for; false where it is not taken
bool wxTap(int k, int taps, int lv, vec3 pos, vec3 up, out vec3 p2, out float seg) {
  vec3 L = uS[SH_L].xyz;
  p2 = pos; seg = 0.0;
  if (taps < 0) return false;
  if (k < 4) {
    if (k >= taps) return false;
    float dist = k == 0 ? 130.0 : k == 1 ? 520.0 : 1500.0; seg = k == 0 ? 190.0 : k == 1 ? 450.0 : 1200.0;
    if (taps < 3) { dist = k == 0 ? 220.0 : 1100.0; seg = k == 0 ? 400.0 : 1500.0; }
    if (taps == 1) { dist = 450.0; seg = 1300.0; }
    p2 = pos + L * dist;
    return true;
  }
  if (lv < 4) { seg = 520.0; p2 = pos + up * 520.0; return true; }
  return false;
}
// the first tap from k on that is taken (5: none)
int wxNextTap(int k, int taps, int lv) {
  for (int j = 0; j < 5; j++) { if (j < k) continue; if (taps >= 0 && ((j < 4 && j < taps) || (j == 4 && lv < 4))) return j; }
  return 5;
}
// the sample's light from its taps' optical depths: tauL toward the sun, aoTau straight up (each its column above, then the taps' added in their order)
vec3 wxShadeLit(vec3 up, float h, vec4 d, vec3 v, float Rm, vec3 cc, float tauL, float aoTau) {
  vec3 L = uS[SH_L].xyz;
  float lamU = dot(L, up), lamE = lamU + sqrt(2.0 * max(h, 0.0) / Rm), sunU = lsSunSoft(lamE);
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

`;

export const SEA_FS_CLOUDL = `${CL_LIB}void main() {
  seaInit();
  gl_FragDepth = 1e-12;
${CL_RAY}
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
  float tFirst = 1e9, tHalfC = 1e9, tMid = 0.0;
  vec4 pool = vec4(0.0);
  float pT0 = 1e9, pHalf = 1e9;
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
        // (the jitter: a fixed one per pixel, no temporal noise. The old white-noise hash left neighbors that both hit or both missed a thin edge's lump, which the 2 x 2 upsample made blocky gray specks.
        // The fix's: interleaved gradient noise (Jimenez 2014: any 3 x 3 of pixels holds nine evenly spread offsets) with four tenths of the hash added, so that no lattice of the pattern shows where the
        // cloud is sparse (a pure gradient noise drew a crosshatch over thin cumulus seen from above); the soft filter (SEA_FS_CLOUDL_SOFT) averages it back to the edge's true thinness)
        float hsh = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453), ign = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
        float jit = uSmooth != 0 ? fract(ign + 0.4 * hsh) : hsh;
        Wx w;
        bool have = false, emptyLast = false;
        int nf = 0;
        float dsLast = 30.0;
        vec3 wP = vec3(0.0);
        // (each turn looks the clouds up at one point: the march's next sample (mode 0), or one of that sample's light taps (mode 1 + k). One call of wxFine and wxDens for both: Direct3D's compiler
        // puts a copy of the density (100,000 characters) in at every call it sees (docs/engine/d3d-shaders.md); the sample's own work, its taps' points and its light are as they were, in order)
        int i = 0, mode = 0, sLv = 0, sTaps = 0, sShade = 0;
        vec3 sPos = vec3(0.0), sUp = vec3(0.0);
        vec4 sD = vec4(0.0);
        float sH = 0.0, sFoot = 0.0, sDs = 0.0, sTj = 0.0, sWt = 0.0, sTs = 1.0, sMurk = 0.0, sWisp = 0.0, sTauL = 0.0, sAo = 0.0;
        WxF sQ;
        for (int it = 0; it < 900; it++) {
          vec3 eP = vec3(0.0), eTm = vec3(0.0), pos = vec3(0.0), up = vec3(0.0), tm = vec3(0.0);
          vec2 eF = vec2(0.0), f2 = vec2(0.0);
          float eFoot = 0.0, eMp = -1.0, eSeg = 0.0, tj = 0.0, r = 0.0, h = 0.0, foot = 0.0, ds = 0.0;
          int eOct = 2, lv = 0;
          if (mode == 0) {
            if (i >= 150) break;
            int ic = i; i++;
            if (nf >= steps + steps / 2 || ic > steps * 3 + 30) break;
            if (t >= segEnd) {
              if (seg == 0 && len1 > 0.0) { seg = 1; t = s1; segEnd = e1; } else break;
              if (t >= segEnd) break;
            }
            // (the sample is a stratified one in the step that began here: each pixel's own jitter, so thin layers are not sampled on one set of rings)
            tj = min(t + jit * dsLast, max(t, segEnd - 0.5)); // (never past what the frame holds)
            pos = o + v * tj;
            r = length(pos); h = r - Rm; foot = tj / FOC * uScl;
            up = pos / r; tm = toMap(up);
            f2 = texUVG(tm);
            vec3 dp = pos - wP;
            if (!have || dot(dp, dp) > (emptyLast ? 1.6e8 : 4.5e7)) { w = wxBroad(tm, f2, dot(L, up), pos); wP = pos; have = true; }
            float dsF = clamp(max(foot * 1.5, t * 0.055), t < 300.0 ? 16.0 : 28.0, 2600.0);
            dsLast = dsF;
            if (h < 9000.0) w.zt = wxGround(f2).x; // (the low cloud's ground at the sample, not at the cached column: no blocks on slopes)
            lv = wxLevels(w, h);
            emptyLast = lv == 0;
            if (lv == 0) {
              float gap = wxGap(w, h), vz = max(abs(dot(v, up)), 0.03);
              t += clamp(gap / vz * 0.92, dsF * 1.5, 12000.0);
              continue;
            }
            ds = min(min(dsF * ((lv & 1) != 0 ? 1.0 : (lv & 2) != 0 ? 1.8 : 2.4), (lv & 1) != 0 ? 2600.0 : (lv & 2) != 0 ? 700.0 : 500.0), max(segEnd - t, 1.0));
            dsLast = ds;
            eP = pos; eTm = tm; eF = f2; eFoot = foot; eOct = (lv & 1) != 0 ? 4 : 1; eMp = -1.0;
          } else {
            // (a light tap of the sample in hand)
            vec3 p2;
            wxTap(mode - 1, sTaps, sLv, sPos, sUp, p2, eSeg);
            float r2 = length(p2);
            vec3 up2 = p2 / r2;
            eTm = toMap(up2); eF = texUVG(eTm); eP = p2; eFoot = sFoot * 2.0; eOct = 2; eMp = sQ.mp; h = r2 - Rm;
          }
          WxF q = wxFine(eTm, eF, eFoot, eOct, w, eMp); // (a light tap's: wxFine(tm2, f2, foot * 2.0, 2, w, mpK) as it was, the map's cover reused)
          if (mode == 0 && (lv & 1) != 0 && lv == 1 && q.mp < 0.01 && q.cu < 0.01 && q.st < 0.01 && q.cb < 0.02 && q.cg < 0.02 && w.cNs < 0.02) { t += ds * 2.0; continue; }
          if (mode == 0) dbgL = float(lv);
          vec4 d = wxDens(toMap(eP), eTm, h, w, q, 2); // (its last argument is not read: the march's 4 and the taps' 2 were the same)
          if (mode != 0) {
            float t2 = d.x * eSeg;
            if (mode - 1 < 4) sTauL += t2; else sAo += t2;
            int nk = wxNextTap(mode, sTaps, sLv);
            if (nk < 5) { mode = nk + 1; continue; }
            mode = 0;
          } else {
            if (any(isnan(d)) || any(isinf(d))) nanD = 1.0;
            if (d.x < 0.0) nanD = 0.5;
            // near the eye, inside cloud (not rain, not ice): a real cloud's murk, with wisps drifting with it
            float nk = 1.0 - smoothstep(WN_FROM, WN_TO, tj), wisp = 0.0, murk = 0.0;
            if (nk > 0.0) {
              // (inside a cumulus's or a congestus's own body the billows' hollows are murk too: a cloud has no clear rooms in its middle)
              float gc = h - w.zt - w.lcl, core = 0.0;
              if (gc > 30.0) {
                core = smoothstep(0.35, 0.65, q.cu) * (1.0 - smoothstep(0.6, 1.0, gc / ((300.0 + 1200.0 * q.cu) * (0.35 + 0.9 * w.ins))));
                core = max(core, smoothstep(0.3, 0.6, q.cg) * (1.0 - smoothstep(0.7, 1.0, gc / (WX_CGB + WX_CGM * q.cg))));
              }
              float solid = max(d.x - d.z - d.w, 0.0), mk = max(smoothstep(2e-4, 1.5e-3, solid), core);
              if (mk > 0.0) {
                float wk = 1.0 - smoothstep(WN_WISP * 0.3, WN_WISP, tj), mod1 = 1.0;
                if (wk > 0.0) {
                  vec3 pd = wxDrift(tm, 1.0) * (Rm + h);
                  float n = 0.62 * wxN(pd / 70.0) + 0.38 * wxN(pd / 26.0 + 3.3);
                  wisp = (0.6 * (n - 0.5) + 0.4 * (wxN(pd / 160.0 + 7.9) - 0.5)) * wk;
                  mod1 = mix(1.0, smoothstep(0.22, 0.78, n) * 1.9 + 0.08, wk);
                }
                float sig = w.cCb > 0.2 && q.cb > 0.35 ? WN_SIGCB : WN_SIG, add = max(sig * mk * mod1 - solid, 0.0) * nk;
                float k = (d.x + add) / d.x;
                murk = nk * mk; // (by how far inside and how near, not by how much was added: a dense core is as gray)
                d.x += add; d.y *= k;
              }
            }
            if (!(d.x > 2e-5)) { t += ds; continue; }
            ds = min(ds, (taps > 1 ? 3.0 : 5.0) / d.x); // (a dense sample covers no more than three mean free paths: no single sample is a whole tower, and the step shortens where the cloud is dense)
            if (tj > WN_TO && d.x * ds < 0.05) ds = max(ds, min(0.05 / d.x, (segEnd - t) / float(max(1, steps + steps / 2 - nf)))); // (thin cloud and rain: longer steps, so the budget reaches the ray's end)
            dsLast = ds;
            nf++; dbgN = float(nf);
            if (tFirst > 1e8) tFirst = t;
            float Ts = exp(-d.x * ds), wt = T * (1.0 - Ts);
            sShade = d.x * ds > 0.03 ? 2 : d.x * ds > 0.0004 ? 1 : 0;
            sPos = pos; sUp = up; sD = d; sH = h; sFoot = foot; sDs = ds; sTj = tj; sWt = wt; sTs = Ts; sMurk = murk; sWisp = wisp; sLv = lv; sQ = q;
            if (sShade == 2) {
              sTaps = wxTapsOf((taps == 1 && lv > 1) ? 0 : taps, lv);
              sTauL = wxTauAbove(w, h) / max(0.12, dot(L, up) + 0.05) * 0.9; sAo = wxTauAbove(w, h) * 0.6;
              int nk = wxNextTap(0, sTaps, sLv);
              if (nk < 5) { mode = nk + 1; continue; }
            }
          }
          // the sample's light, its taps in (or none wanted), and the march goes on
          if (sShade == 2) {
            vec3 lc = sTaps < 0 ? vec3(200.0) : wxShadeLit(sUp, sH, sD, v, Rm, uS[SH_CCOL].xyz, sTauL, sAo);
            // (inside, the light is diffuse: no brighter than a gray white, no silver toward the sun, the wisps its lights and darks)
            if (sMurk > 0.0) lc = mix(lc, min(lc * 0.8, uS[SH_CCOL].xyz * 0.76) * (1.0 + 1.5 * sWisp), sMurk);
            acc += sWt * lc;
          }
          else if (sShade == 1) { // (a faint wisp: its light is the sky's and the sun's through the layers above, no taps)
            float lamE = dot(L, sUp) + sqrt(2.0 * max(sH, 0.0) / Rm), tAb = wxTauAbove(w, sH) / max(0.12, dot(L, sUp) + 0.05) * 0.9;
            float skyK2 = uS[SH_SKY2].x, warm2 = (1.0 - smoothstep(0.04, 0.32, lamE)) * min(1.0, uS[SH_SKY2].y * 40.0);
            acc += sWt * uS[SH_CCOL].xyz * ((0.04 + skyK2 * 0.55) * 1.0 + lsSunSoft(lamE) * (exp(-tAb) * 0.8 + 0.1) * mix(vec3(1.0), vec3(1.0, 0.6, 0.36), warm2) + fsSilver(dot(v, L), lamE) * 0.5 * lsSunSoft(lamE));
          }
          if (uDbg != 8 && w.cCb > 0.3 && sQ.cb > 0.45) { float fl = uDbg == 2 ? sQ.cb * 0.9 * smoothstep(0.04, 0.25, (sH - w.zt - w.lcl * 0.9 - 250.0) / max(w.tropo - w.zt - w.lcl * 0.9 - 250.0, 1000.0)) : wxFlash(sQ, w, sH - w.zt, uS[SH_CCOL].w); acc += sWt * fl * vec3(190.0, 205.0, 255.0) * 1.4; }
          wsum += sWt; dsum += sWt * sTj;
          tauIce += sD.z * sDs;
          if (tHalf < 0.0 && 1.0 - T * sTs > 0.5) tHalf = sTj;
          T *= sTs;
          if (T < 0.03) break;
          t += sDs;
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
          tHalfC = tHalf > 0.0 ? tHalf : 1e9;
          tMid = dm;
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
    // the pooled fog and the canyons' (SEA_FS_CLOUDF: a pass of its own just before the march, the same ray's at the same pixel, its numbers kept exact in two RGBA32F targets): Direct3D's compiler
    // took minutes over the march with the two fogs' own loops in it (docs/engine/d3d-shaders.md)
    pool = texelFetch(uFogC, ivec2(gl_FragCoord.xy), 0);
    vec2 pT = texelFetch(uFogT, ivec2(gl_FragCoord.xy), 0).xy;
    pT0 = pT.x; pHalf = pT.y;
  }

  if (uDbg == 5) { oColor = vec4(nanD, isnan(vCol.x) || isnan(vA) ? 1.0 : 0.0, vA, 1.0); oDepth = vec4(0.0, 0.0, 0.0, 1.0); return; }
  if (uDbg == 1) { oColor = vec4(dbgN / float(steps + steps / 2), vA, dbgL / 7.0, 1.0); oDepth = vec4(0.0, 0.0, 0.0, 1.0); return; }
  // ── the two together: the layers' cloud and the pooled fog, the nearer in front ──
  float cA = vA + (1.0 - vA) * glowA;
  vec3 cC = vCol * vA + halo + sunGl;
  if (pool.a > 0.0) {
    bool front = vA <= 0.003 || pT0 < tMid;
    cC = front ? pool.rgb + (1.0 - pool.a) * cC : cC + (1.0 - cA) * pool.rgb;
    cA = 1.0 - (1.0 - cA) * (1.0 - pool.a);
    tFirst = min(tFirst, pT0);
    tHalfC = min(tHalfC, pHalf);
    if (vA <= 0.003) tMid = pHalf < 1e8 ? pHalf : min(tS, 60000.0) * 0.5;
  }
  float A = (1.0 - vk) * sA + vk * cA;
  float hl = max(max(halo.r, max(halo.g, halo.b)), max(sunGl.r, max(sunGl.g, sunGl.b)));
  if (A <= 0.004 && hl < 0.4) { oColor = vec4(0.0); oDepth = vec4(0.0, zbSurf, 0.0, 0.0); return; }
  // where the murk starts and where it is half way (a thin cloud's: twice its middle's distance past its start)
  float d0 = tFirst, dh = tHalfC < 1e8 ? tHalfC : max(2.0 * tMid - tFirst, tFirst + 50.0);
  bool useV = cA > 0.5 && tHalfC < 1e8 && (vk >= 0.5 || sA <= 0.5);
  float iz = 0.0;
  if (A > 0.5) {
    if (useV) iz = tHalfC >= 2000.0 ? vl / tHalfC : 0.0; // (a cloud nearer than 2 km writes no depth: what stands in it fades instead of popping out)
    else if (sA > 0.5) iz = sIz;
  }
  if (d0 > 1e8 && sA > 0.0) { d0 = vl / max(sIz, 1e-12); dh = d0 + 100.0; }
  oDepth = vec4(iz, zbSurf, min(d0, 1e8), min(dh, 1e8));
  vec4 fc = vec4(((1.0 - vk) * sCol * sA + vk * cC) / 255.0, A);
  if (any(isnan(fc)) || any(isinf(fc))) { if (uDbg == 7) { oColor = vec4(1.0, 0.0, 1.0, 1.0); return; } oColor = vec4(0.0); oDepth = vec4(0.0, zbSurf, 0.0, 0.0); return; } // (a stray NaN is no cloud, not black ink)
  oColor = fc;
}`;

/** The pooled fog and the fog canyons' sheets along the march's ray (wxPool, wxCanyon), at the march's size, just before it: (color, opacity) and (start, half opaque) for the march to put in. */
export const SEA_FS_CLOUDF = `${CL_LIB}void main() {
  seaInit();
  gl_FragDepth = 1e-12;
${CL_RAY}  vec4 pool = vec4(0.0);
  float pT0 = 1e9, pHalf = 1e9;
  if (vk > 0.0 && steps > 0) {
    pool = wxPool(o, v, min(tS, 60000.0), max(1.0, vl * uScl), pT0, pHalf);
    if (uS[SH_CFOG].x > 0.0) { // (the fog canyons' own sheets: the nearer of the two fogs in front)
      float cT0, cHalf;
      vec4 cf = wxCanyon(o, v, min(zb > 0.0 ? tGround : tS, 90000.0), cT0, cHalf);
      if (cf.a > 0.0) {
        pool = cT0 < pT0 ? vec4(cf.rgb + (1.0 - cf.a) * pool.rgb, 1.0 - (1.0 - cf.a) * (1.0 - pool.a)) : vec4(pool.rgb + (1.0 - pool.a) * cf.rgb, 1.0 - (1.0 - cf.a) * (1.0 - pool.a));
        pT0 = min(pT0, cT0); pHalf = min(pHalf, cHalf);
      }
    }
  }
  oColor = pool;
  oDepth = vec4(pT0, pHalf, 0.0, 0.0);
}`;

export const SEA_FS_CLOUDL_UP = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
${HANDOFF_GLSL}
uniform sampler2D uBaseZ;
uniform sampler2D uCh;
uniform int uMode;
/*Z_GLSL*/
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
// the half-size sample (i, j)'s surface: the frame's depth at its block's middle pixel
float zAtHalf(ivec2 ij, ivec2 lim) { return zDecode(texelFetch(uBaseZ, min(ij * 2 + 1, lim), 0)); }
void main() {
  if (hoBall(ivec2(gl_FragCoord.xy))) discard; // (the handoff's band: the ball's pixel, as it is for the ground: handoff-fade.js)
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

/**
 * THE SOFT FILTER (the cloud-speck fix; on by default, ?cloudsmooth=0 leaves it out: gpu-cloud3d.js cloudSmoothOn): one draw at the march's half size between the march and the upsample, from the march's
 * two targets into a third (RGBA16F) the upsample and the veil then read instead of the march's color. The gray blocky specks at broken cumulus's thin edges were one sample's hit or miss of a lump smaller
 * than a step (the jitter's), made a 2 x 2 block by the upsample. Each sample here takes the 5 x 5 round it, each weighted by how near its surface's depth is to the sample's own (a hull's or a ridge's edge
 * keeps its cloud on its side) and, where both are cloud, by how near the two clouds start (a near cumulus's edge over a far deck stays its own), under two Gaussians: a narrow one (sigma 0.7 of a sample)
 * the cloud takes where it is opaque (its body's texture kept, the jitter's sparkle in sunlit tops averaged) and a wide one (sigma 1.3) where it is thin (a broken edge's few hits spread to the soft veil they
 * stand for). The march's jitter (interleaved gradient noise with a share of the hash: every 3 x 3 of samples spread over the step) is what it averages back to the true opacity. 25 taps of the two targets
 * at the half size (a quarter of the pixels the upsample has); no readback.
 */
export const SEA_FS_CLOUDL_SOFT = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uCh;   // the march's color (premultiplied)
uniform sampler2D uZ;    // the march's second target: (the cloud's inverse depth, the surface's inverse depth the march saw, where the cloud starts m, where it is half opaque m)
layout(location = 0) out vec4 oColor;
void main() {
  ivec2 ij0 = ivec2(gl_FragCoord.xy), hs = textureSize(uCh, 0) - 1;
  vec4 z0 = texelFetch(uZ, ij0, 0);
  float a0 = texelFetch(uCh, ij0, 0).a;
  vec4 sN = vec4(0.0), sW = vec4(0.0);
  float wN = 0.0, wW = 0.0;
  for (int k = 0; k < 25; k++) {
    ivec2 dk = ivec2(k % 5, k / 5) - 2, ij = clamp(ij0 + dk, ivec2(0), hs);
    vec4 c = texelFetch(uCh, ij, 0), cz = texelFetch(uZ, ij, 0);
    float rd = abs(cz.g - z0.g) / (max(cz.g, z0.g) + 1e-9), e = exp(-min(rd, 1.0) * 28.0) + 1e-6;
    if (a0 > 0.05 && c.a > 0.05 && z0.b > 1.0 && cz.b > 1.0) e *= exp(-3.0 * abs(log(cz.b / z0.b)));
    float r2 = float(dk.x * dk.x + dk.y * dk.y), kN = exp(-r2 * 1.02) * e, kW = exp(-r2 * 0.296) * e;
    sN += c * kN; wN += kN; sW += c * kW; wW += kW;
  }
  vec4 n = sN / max(wN, 1e-9), w = sW / max(wW, 1e-9);
  oColor = mix(w, n, smoothstep(0.55, 0.95, n.a));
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
 * After the things are drawn (ships, herds, cities, props, rocks and the cockpit: their passes come after the clouds', so the cloud's integral never reached their pixels), they fade into it: a pixel nearer than
 * the surface the march saw (and not the cloud's own depth) is a thing; its share of the cloud is by where the cloud starts and where it is half opaque (the march's targets), so it fades with distance
 * instead of popping. uOwn: pixels nearer than it (your own craft) keep at least 30% of themselves. The cockpit's (within 8 m) are veiled by the cloud's nearness instead: the canopy view grays with the world
 * outside, consistently. The HUD is drawn after and stays crisp. Reads the march's half-size targets; one draw, no readback.
 */
export const SEA_FS_VEIL = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uBaseZ;
uniform sampler2D uCh;
uniform sampler2D uZ;
uniform vec4 uView;   // W, H, FOCAL, your own craft's reach (m)
/*Z_GLSL*/
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy), hs = textureSize(uCh, 0) - 1;
  float zb = zDecode(texelFetch(uBaseZ, P, 0));
  oDepth = vec4(0.0);
  if (zb <= 0.0) discard;
  vec2 q = vec2((gl_FragCoord.x - uView.x * 0.5) / uView.z, (gl_FragCoord.y - uView.y * 0.5) / uView.z);
  float dist = sqrt(1.0 + dot(q, q)) / zb;
  // the four march samples round the pixel
  vec2 u = gl_FragCoord.xy / 2.0 - 0.5;
  ivec2 i0 = ivec2(floor(u));
  float surf = 0.0;
  vec4 c = vec4(0.0), m = vec4(0.0);
  for (int k = 0; k < 4; k++) {
    ivec2 ij = clamp(i0 + ivec2(k & 1, k >> 1), ivec2(0), hs);
    vec4 cz = texelFetch(uZ, ij, 0), cc = texelFetch(uCh, ij, 0);
    surf = max(surf, max(cz.r, cz.g));
    if (cc.a > c.a) { c = cc; m = cz; }
  }
  if (c.a < 0.02) discard;
  bool cockpit = dist < 8.0;
  if (!cockpit && zb <= surf * 1.02) discard;   // (the ground, the sea or the cloud itself: the march saw them)
  float k;
  if (cockpit) k = (1.0 - smoothstep(80.0, 520.0, m.a)) * min(1.0, c.a * 1.1) * 0.6 * step(m.b, 8.0 + 200.0);
  else {
    k = c.a * (1.0 - exp2(-max(dist - m.b, 0.0) / max(m.a - m.b, 8.0)));
    if (dist < uView.w) k = min(k, 0.7);
  }
  if (k <= 0.004) discard;
  oColor = vec4(c.rgb / max(c.a, 0.02) * k, k);
}`;
