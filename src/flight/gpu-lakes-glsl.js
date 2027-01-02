// The lakes-and-leads pass's shader (gpu-lakes.js says what it is): one full-screen triangle, the frame's color and depth read; where a pixel's ray meets the liquid's level (or the sea ice's top)
// inside a lake or an ice field, and nothing drawn there stands in front of it, the liquid or the ice is laid over the frame. The shapes and the waves are lakes.js's, line for line.
import { HANDOFF_GLSL } from './handoff-fade.js';
import { LH, LAKES_N, LAKE_STRIDE, FIELD_STRIDE, WARPS, LEADS, HOLES, TRAINS } from './gpu-lakes.js';
import { REFLECT_LAKES_GLSL } from './water-reflect-glsl.js'; // (water reflections: docs/water-reflect/README.md)

const DEFS = Object.entries(LH).map(([k, v]) => `#define LH_${k} ${v}`).join('\n');

export const LAKES_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
${HANDOFF_GLSL}
${DEFS}
uniform sampler2D uBase;
uniform sampler2D uBaseZ;
uniform vec4 uL[${LAKES_N}];
${REFLECT_LAKES_GLSL}
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;

float h21(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float warpAt(int b, vec2 p) {
  float s = 0.0;
  for (int k = 0; k < ${WARPS}; k++) { vec4 w = uL[b + 4 + k]; s += w.w * sin(w.x * p.x + w.y * p.y + w.z); }
  return s;
}
// the region's trains at an offset from the eye: the surface's slope (east, north), what a pixel can't show of it left as roughness
vec3 slopes(int b, vec2 off, float fp, float depth) {
  vec2 sl = vec2(0.0);
  float lost = 0.0;
  int n = int(uL[b + 2].z + 0.5);
  float mt = uL[LH_VIEW].w;
  for (int k = 0; k < ${TRAINS}; k++) {
    if (k >= n) break;
    vec4 t = uL[b + 4 + ${WARPS} + k];
    float kk = length(t.xy), a = t.w * smoothstep(0.0, 1.0, depth / max(0.05, 2.0 * t.w));
    float show = clamp((6.2831853 / kk / max(fp, 0.001) - 2.0) / 3.0, 0.0, 1.0);
    sl += a * t.xy * cos(dot(t.xy, off) + t.z) * show;
    lost += 0.5 * (a * kk) * (a * kk) * (1.0 - show * show);
  }
  return vec3(sl, lost);
}
float fresnel(float c, float F0, float F90) { float m = 1.0 - clamp(c, 0.0, 1.0); return F0 + (F90 - F0) * m * m * m * m * m; }
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uBase, P, 0);
  float zb = zDecode(texelFetch(uBaseZ, P, 0));
  oColor = base; oDepth = zEncode(zb);
  if (hoBall(P)) return; // (the handoff's band: the ball's pixel, as it is for the ground and the sea: handoff-fade.js)
  float W = uL[LH_VIEW].x, Hh = uL[LH_VIEW].y, FOC = uL[LH_VIEW].z;
  float dx = (gl_FragCoord.x - W * 0.5) / FOC, dy = -(gl_FragCoord.y - Hh * 0.5) / FOC;
  vec3 v = uL[LH_FWD].xyz + uL[LH_RGT].xyz * dx + uL[LH_UPC].xyz * dy;
  float vl = length(vec3(1.0, dx, dy));
  vec3 rd = normalize(v), up = uL[LH_UP].xyz;
  float h = uL[LH_EYE].x, Rr = uL[LH_EYE].y, u = dot(rd, up);
  if (u >= 0.0) return;
  float c = h * (2.0 * Rr + h), bq = (Rr + h) * u, disc = bq * bq - c;
  if (disc < 0.0) return;
  float t = c / (-bq + sqrt(disc));
  float tG = zb > 0.0 ? vl / zb : 1e12;
  bool front = false;
  if (t > tG + max(0.4, 0.004 * t + 0.03 * max(t - 2000.0, 0.0))) {
    // something stands in front: nothing to lay, but a lake's low shore ground (under 6 m over the level) may carry its crust
    if (uL[LH_RGT].w > 0.5 || tG > 4000.0 || h + u * tG + tG * tG / (2.0 * Rr) > 6.0) return;
    t = tG; front = true;
  }
  vec3 d = rd * t, pu = normalize(up * (Rr + h) + d);
  float graze = clamp(-dot(rd, pu), 0.02, 1.0), fp = t / FOC / sqrt(graze);
  int regions = int(uL[LH_FWD].w + 0.5);
  bool field = uL[LH_RGT].w > 0.5;
  int stride = field ? ${FIELD_STRIDE} : ${LAKE_STRIDE};
  int at = -1;
  float s = 1e12;
  vec2 q = vec2(0.0), off = vec2(0.0);
  for (int i = 0; i < ${LAKES_N}; i++) {
    if (i >= regions) break;
    int b = LH_REG + i * stride;
    vec2 o = vec2(dot(d, uL[b].xyz), dot(d, uL[b + 1].xyz)), p = o + vec2(uL[b].w, uL[b + 1].w);
    float r = length(p);
    if (r > uL[b + 2].y + fp) continue;
    float e = r - uL[b + 2].x + warpAt(b, p);
    if (e < s) { s = e; at = b; q = p; off = o; }
  }
  if (at < 0 || s > max(fp, 45.0)) return;                       // (45 m of crust past a shore)
  float day = uL[LH_SUN].w, lum = 0.06 + 0.94 * day;
  vec3 Ls = uL[LH_SUN].xyz, sky = uL[LH_SKY].xyz, haze = uL[LH_HAZE].xyz, baseC = base.rgb * 255.0;
  vec3 ea = uL[at].xyz, no = uL[at + 1].xyz, vdir = -rd;
  float hz = pow(clamp(t / 1000.0 / (uL[LH_EYE].z * 1.2), 0.0, 1.0), 1.6) * uL[LH_EYE].w * 0.32;
  vec3 col = baseC;
  float cover = 0.0, zc = t;
  // the sky the liquid mirrors: the haze at the horizon to the sky overhead, by the star's day
  if (!field) {
    // ── Nyxar: liquid methane and ethane ──
    float cov = front ? 0.0 : clamp(0.5 - s / fp, 0.0, 1.0);
    float depth = min(60.0, 0.1 * pow(max(-s, 0.0), 0.6666667) + 0.02);
    vec3 sl = slopes(at, off, fp, depth);
    vec3 N = normalize(pu - ea * sl.x - no * sl.y);
    float F = fresnel(max(0.02, dot(vdir, N)), uL[LH_FR].x, uL[LH_FR].y);
    vec3 r = reflect(rd, N);
    float el = max(0.0, dot(r, pu));
    vec3 mirror = mix(haze, sky * 0.55, smoothstep(0.0, 0.45, el)) * (0.2 + 0.8 * lum);
    mirror = reflLake(mirror, N, pu, sl.z); // (water reflections: the shore and what stands over the lake, water-reflect-glsl.js)
    float sig = 0.0002 + 2.0 * sl.z;
    float glint = pow(max(0.0, dot(r, Ls)), 1.0 / sig) * 0.6 * day;
    vec3 T = exp(-uL[LH_KD].xyz * depth * 6.0);
    vec3 body = mix(uL[LH_DEEP].xyz * lum, baseC * 0.55, T);       // (clear but stained: the shallows' bed, near black past a few meters)
    col = mix(body, mirror, F) + vec3(255.0, 176.0, 96.0) * glint;
    cover = cov;
    // the shore: a black wet lip at the liquid's edge, and behind it the pale crust the lake leaves as it falls (Titan's lakes have such margins), broken into patches
    if (cov < 1.0 && s > 0.0) {
      float rim = smoothstep(2.0, 6.0, s) * smoothstep(44.0, 12.0, s + 14.0 * vn(q / 11.0));
      vec3 crust = baseC * 1.5 + haze * (0.2 + 0.1 * vn(q / 2.3) * (1.0 - smoothstep(0.5, 2.0, fp)));
      baseC = mix(baseC, crust, rim * (0.55 + 0.45 * vn(q / 27.0 + 5.0)));
      baseC *= 1.0 - 0.5 * clamp(1.0 - s / 3.0, 0.0, 1.0);
    }
  } else {
    // ── Kelvaris: sea ice and its leads ──
    float open = 1e12, crack = 1e12, hwo = 0.0;
    int nl = int(uL[at + 3].z + 0.5), nh = int(uL[at + 3].w + 0.5);
    for (int k = 0; k < ${LEADS}; k++) {
      if (k >= nl) break;
      int j = at + ${LAKE_STRIDE} + k * 4;
      vec4 A = uL[j], B = uL[j + 1], C = uL[j + 2], D = uL[j + 3];
      vec2 rel = q - A.xy;
      float sa = dot(rel, A.zw), tt = -rel.x * A.w + rel.y * A.z, over = abs(sa) - B.x;
      tt -= C.w * sin(C.z * sa + D.x) + D.z * sin(D.y * sa + D.w);
      if (over > 400.0 || abs(tt) > 400.0) continue;
      float hw = B.y * (0.65 + 0.35 * sin(B.z * sa + B.w)) * clamp(-over / (0.25 * B.x), 0.0, 1.0);
      float side = tt < 0.0 ? -5.0 : 5.0;
      float dd = length(vec2(max(0.0, over), tt)) - hw + 2.6 * sin(0.19 * sa + side) * sin(0.057 * sa + B.w) + 1.3 * sin(0.53 * sa + 2.0 * side);
      crack = min(crack, dd);
      if (sin(C.x * sa + C.y) <= 0.72 && dd < open) { open = dd; hwo = hw; }
    }
    for (int k = 0; k < ${HOLES}; k++) {
      if (k >= nh) break;
      vec4 H = uL[at + ${LAKE_STRIDE + LEADS * 4} + k];
      float dd = length(q - H.xy) - H.z + 14.0 * sin(q.x * 0.05 + 1.0) * sin(q.y * 0.043);
      if (dd < open) { open = dd; hwo = H.z; }
      crack = min(crack, dd);
    }
    float inField = clamp(0.5 - s / fp, 0.0, 1.0) * smoothstep(0.0, 2500.0, -s);
    if (inField <= 0.0 && crack > 30.0) return;
    float thin = uL[LH_UPC].w;
    // the sheet: glassy blue-white, wind-packed snow and darker bare ice, the pattern gone where a pixel can't hold it
    float n1 = vn(q / 34.0), n2 = vn(q / 430.0 + 7.0);
    float fine = 1.0 - smoothstep(8.0, 40.0, fp);
    vec3 ice = baseC * vec3(0.84, 0.97, 1.12) * (0.9 + 0.22 * n2 + 0.16 * (n1 - 0.5) * fine);
    col = mix(baseC, ice, inField);
    cover = 1.0;
    // pressure rubble heaped along a crack's lips
    float rub = smoothstep(9.0, 0.0, abs(crack - 4.0)) * step(0.55, vn(q / 3.2));
    col = mix(col, col * 1.28 + 8.0 * lum, rub * (1.0 - smoothstep(2.0, 10.0, fp)));
    // thin ice: dark, translucent, the water showing through, darkest at the edge
    float tk = smoothstep(thin, 0.0, crack);
    vec3 dark = vec3(20.0, 38.0, 50.0) * lum + haze * 0.06;
    col = mix(col, dark + col * 0.28, tk * (0.62 + 0.18 * n1 * fine));
    // refrozen stretches: nilas, nearly black, finger-rafted
    float frozen = clamp(0.5 - crack / fp, 0.0, 1.0);
    float finger = (smoothstep(0.55, 0.68, vn(vec2(q.x * 0.9 + q.y * 0.2, q.y * 0.11 - q.x * 0.02))) - 0.3) * (1.0 - smoothstep(0.4, 1.6, fp));
    col = mix(col, dark * (1.0 + 0.22 * finger) + haze * 0.08, frozen);
    // open water
    float wcov = clamp(0.5 - open / fp, 0.0, 1.0) * clamp((2.0 * hwo + 0.5 * fp) / (1.5 * fp), 0.0, 1.0);
    if (wcov > 0.0) {
      vec3 sl = slopes(at, off, fp, 50.0);
      vec3 N = normalize(pu - ea * sl.x - no * sl.y);
      vec3 r = reflect(rd, N);
      float el = max(0.0, dot(r, pu));
      vec3 mirror = mix(haze, sky, smoothstep(0.0, 0.4, el)) * (0.2 + 0.8 * lum);
      mirror = reflLake(mirror, N, pu, sl.z); // (water reflections, in the leads)
      float F = fresnel(max(0.02, dot(vdir, N)), 0.02, 0.8);
      float glint = pow(max(0.0, dot(r, Ls)), 1.0 / (0.002 + 2.0 * sl.z)) * day;
      vec3 water = mix(vec3(4.0, 17.0, 26.0) * lum, mirror, F) + vec3(255.0, 232.0, 200.0) * glint * 0.7;
      // frazil and grease ice: matte slicks drawn out in streaks, thickest along the lips
      float streak = vn(vec2(q.x * 0.021 + q.y * 0.008, q.y * 0.19 - q.x * 0.07));
      float grease = smoothstep(0.42, 0.72, streak) * (0.35 + 0.65 * smoothstep(-18.0, -1.0, open));
      grease = mix(grease, 0.35, smoothstep(3.0, 14.0, fp));
      water = mix(water, vec3(52.0, 70.0, 82.0) * lum + mirror * 0.05, grease * 0.85);
      // pancake ice in the wider water: round cakes with raised pale rims
      float wide = smoothstep(-3.0, -9.0, open) * smoothstep(0.5, 0.7, vn(q / 47.0 + 3.0));
      if (wide > 0.0) {
        // (cakes of several sizes, jostled: the nearest of the nine cells' round each)
        vec2 p = q / 2.6 + vec2(vn(q / 9.0), vn(q / 9.0 + 31.0)) * 0.9, cell = floor(p);
        float disk = 0.0, rim = 0.0, shade = 0.0;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
          vec2 g = cell + vec2(float(i), float(j));
          float pick = h21(g + 5.0);
          if (pick < 0.3) continue;
          float rad = 0.3 + 0.55 * pick * pick, rr = length(p - g - vec2(h21(g), h21(g + 17.0)));
          float in_ = smoothstep(rad + 0.06, rad - 0.04, rr);
          if (in_ > disk) { disk = in_; rim = smoothstep(0.13, 0.0, abs(rr - rad + 0.05)); shade = h21(g + 9.0); }
        }
        vec3 cake = (vec3(78.0, 96.0, 110.0) * (0.8 + 0.4 * shade) + rim * 58.0) * lum + mirror * 0.04;
        float close_ = 1.0 - smoothstep(0.6, 2.2, fp);
        water = mix(water, mix(mix(water, cake, 0.55), mix(water, cake, disk), close_), wide);
      }
      col = mix(col, mix(water, haze, hz), wcov);
      // (its own depth: the freeboard under the sheet, so a hull floating in it shows down to its waterline)
      if (wcov > 0.5) zc = min(t + uL[LH_UP].w / max(1e-4, -u), t * 1.5 + 8.0);
    }
  }
  if (!field) col = mix(col, haze, hz);                             // (the air, as the ground's own haze has it; the ice keeps the ground's)
  col = mix(baseC, col, cover);
  oColor = vec4(floor(clamp(col, 0.0, 255.0) + 0.5) / 255.0, base.a);
  oDepth = zEncode(cover > 0.5 ? vl / zc : zb);
}`;
