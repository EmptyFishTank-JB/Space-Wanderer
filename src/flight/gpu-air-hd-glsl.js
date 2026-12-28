// The HD showcase's giant air (offline quality, not real-time; docs/hd-showcase/README.md): one fragment pass over the whole picture that marches a ray for every pixel
// through the same air the game marches (gpu-air-glsl.js sampleAt: the decks, the storm's tower and anvil, the authored colors, the cloud map), with these over it:
//   - a ray per pixel (no ray grid to interpolate), many short steps, the start of each ray jittered (sub-frames averaged on the page: no dither, no palette);
//   - each noise scale as fine as a pixel's own footprint (not the grid's), so the cloud's own detail shows at 1080p and 4K;
//   - detail noise that erodes the decks' edges (three octaves, curl-like warping): crisp, billowy edges instead of the grid's soft ones;
//   - the star's light marched through the cloud toward it from every point (towers and lumps shading each other, light shafts through the gaps in the haze),
//     with a multiple-scattering approximation (four octaves of a two-lobe Henyey-Greenstein, each dimmer, wider and less shadowed) and a powder term:
//     silver linings on edges toward the star, the dark lee of a tower.
// The game's own shader source is taken as it is and patched here (hdPatch: each patch must match once, or the build throws, so a change to the game's text is noticed by
// tests/hd-showcase.test.mjs, never silently drawn wrong). Nothing here is used by the game: only dev/hd-showcase.js builds it (gpu-air-hd.js).
import { AIR_SAMPLE, AIR_DEFS } from './gpu-air-glsl.js';

/** Replace `from` by `to` in src: exactly one match, or throws (the game's shader text changed under the showcase). */
export function hdPatch(src, from, to) {
  const i = src.indexOf(from);
  if (i < 0 || src.indexOf(from, i + 1) >= 0) throw new Error(`hd showcase: the game's air shader no longer has exactly one "${from.trim().slice(0, 60)}"`);
  return src.slice(0, i) + to + src.slice(i + from.length);
}

/** The game's sampleAt with the HD hooks in (each under AIR_HD, so the patched text without the define is the game's own). */
export function hdSample() {
  let s = `#ifndef HDQ\n#define HDQ false\n#endif\n${AIR_SAMPLE}`;
  // the decks' cover eroded by the detail noise, just before it becomes their thickness
  s = hdPatch(s, '  float sigD = U_DECK.w, sigL = U_LOW.w;', '#ifdef AIR_HD\n  hdErode(p, dist, fd, fl);\n#endif\n  float sigD = U_DECK.w, sigL = U_LOW.w;');
  // the middling noise not softened near the eye: the HD steps follow it
  s = hdPatch(s, 'if (RICH && dist < 12.0) {', 'if (RICH && !HDQ && dist < 12.0) {');
  // the star's light by a march toward it from every point (thick or thin: shafts in the haze), in place of the game's cheap three looks and slope
  s = hdPatch(s, '    if (thick > 0.03 && rSunK > 0.0 && dist < 2500.0) {', '#ifdef AIR_HD\n    hdLight(p, h, dist, thick, sunL, difL);\n    if (false) {\n#else\n    if (thick > 0.03 && rSunK > 0.0 && dist < 2500.0) {\n#endif');
  return s;
}

/** The ray's settings between the grid's points at a fractional ray coordinate, and the way's own (gpu-air-glsl.js PROPS, its float form for a ray per pixel). */
const PROPS_HD = `
uniform sampler2D uProps;
vec4 propAt(int gi, int gj, int m) { return texelFetch(uProps, ivec2(gi * 6 + m, gj), 0); }
// g: the pixel's place on the ray grid (rays, not pixels); the grid's points are every G rays
void loadPropsF(vec2 g) {
  float G = U_GRID3.z;
  int gx = int(U_GRID2.z + 0.5), gy = int(U_GRID2.w + 0.5);
  vec2 gp = clamp(max(g, vec2(0.0)) / G, vec2(0.0), vec2(float(gx - 1), float(gy - 1)));
  int gi = min(int(floor(gp.x)), gx - 2), gj = min(int(floor(gp.y)), gy - 2);
  gi = max(gi, 0); gj = max(gj, 0);
  vec2 f = clamp(gp - vec2(float(gi), float(gj)), 0.0, 1.0);
  int gi1 = min(gi + 1, gx - 1), gj1 = min(gj + 1, gy - 1);
  float wa = (1.0 - f.x) * (1.0 - f.y), wb = f.x * (1.0 - f.y), wc = (1.0 - f.x) * f.y, we = f.x * f.y;
  for (int m = 0; m < 6; m++) Q[m] = propAt(gi, gj, m) * wa + propAt(gi1, gj, m) * wb + propAt(gi, gj1, m) * wc + propAt(gi1, gj1, m) * we;
}
float crossAt(vec3 d, float bq, float perp) {
  float R = U_HZM.z, dist = U_HZM.w, Rm = R + U_DECK.x, Rt = U_RT.x, t0 = 0.0;
  if (dist > Rt) { float dT = (Rt - perp) * (Rt + perp); t0 = dT > 0.0 ? max(0.0, -bq - sqrt(dT)) : 0.0; }
  float tr = t0 + 60.0, dM = (Rm - perp) * (Rm + perp);
  if (dM > 0.0) { float s = sqrt(dM), a = -bq - s, b = -bq + s, tm = a > 0.0 ? a : b > 0.0 ? b : -1.0; if (tm > 0.0 && tm < tr) tr = tm; }
  return tr;
}
vec3 rayDir(float dx, float dy) { return normalize(U_CAMF.xyz + U_CAMR.xyz * dx + U_CAMU.xyz * dy); }
void settleQ(vec3 d, float bq, float perp) {
  float hk = U_DR2.y;
  if (hk > 0.0) {
    float tr = crossAt(d, bq, perp);
    vec3 p = U_EYE.xyz + d * tr;
    Q[5].y = sm3(-0.02, 0.04, -dot(p, d) / length(p)) * hk;
  }
}
`;

/** The HD hooks themselves: the detail erosion, the light march toward the star, multiple scattering. */
const HOOKS = `
// ───────── HD: the detail noise and the light ─────────
uniform vec4 uHD;   // jitter x, y (px), the sub-frame's seed, the steps' scale (1: the game's own lengths)
uniform vec4 uHD2;  // erosion (0..1), the detail's size (km of k), the light march's reach (km of k), shadow strength (optical depth's scale)
uniform vec4 uHD3;  // forward lobe g, back lobe g, the phase's scale (so a side-lit point is as bright as the game's), powder (0..1)
uniform vec4 uHD4;  // the most steps a ray, the light march's steps, ambient in shadow (0..1), detail's octaves
vec3 gHdDir = vec3(0.0, 0.0, 1.0); // (the ray's way, for the phase)
mat3 HDR1 = mat3(0.8, 0.36, -0.48, -0.6, 0.48, -0.64, 0.0, 0.8, 0.6);
float hdFbm(vec3 q, int oct) {
  float a = 0.0, w = 0.5, s = 0.0;
  for (int o = 0; o < 4; o++) {
    if (o >= oct) break;
    a += w * nz(q); s += w;
    q = HDR1 * q * 2.07 + vec3(1.7, 9.2, 3.1);
    w *= 0.5;
  }
  return a / s;
}
// the decks' edges eaten into by the detail (where they are neither empty nor whole): remap(cover, e, 1), e from billowy noise warped by a curl-like field
void hdErode(vec3 p, float dist, inout float fd, inout float fl) {
  bool d0 = fd <= 0.0 || fd >= 0.999, l0 = fl <= 0.0 || fl >= 0.999;
  if (d0 && l0) return;
  float k = U_HZT.z, sz = uHD2.y * k, fp = U_FT.x * dist + 1e-4;
  float wt = clamp01((sz / fp - 1.5) / 3.0); // (only as fine as the pixel can hold: farther, its mean, so it never sparkles)
  if (wt <= 0.0) return;
  vec3 q = (p - rW * U_DR.x + U_OA.xyz) / sz;
  vec3 w = vec3(nz(q * 0.31 + vec3(5.1, 0.0, 0.0)), nz(q * 0.31 + vec3(0.0, 7.3, 0.0)), nz(q * 0.31 + vec3(0.0, 0.0, 3.9))) - 0.5;
  q += w * 2.2;
  int oct = int(uHD4.w + 0.5);
  float fine = clamp01((0.25 * sz / fp - 1.5) / 3.0); // (the finest octaves only near)
  float n = hdFbm(q, fine > 0.5 ? oct : max(1, oct - 1));
  float puff = sm3(0.28, 0.72, n); // (rounded heads where the noise is high, eaten away where it is low)
  float e = uHD2.x * wt * (1.0 - puff);
  if (!d0) fd = clamp01((fd - e) / max(1.0 - e, 0.05));
  if (!l0) fl = clamp01((fl - e * 0.8) / max(1.0 - e * 0.8, 0.05));
}
// the main deck's thickness at a point for the light march (the game's cheapDeck, with the storm's tower and anvil)
float hdDeck(vec3 p) {
  float k = U_HZT.z, h = length(p) - U_HZM.z, carry = exp(-((h - 5.0) * (h - 5.0)) / 1600.0);
  vec3 xa = p - rW * (U_DR.x * carry) + U_OA.xyz;
  float nl = nz(vec3(0.8 * xa.x + 0.36 * xa.y - 0.48 * xa.z, -0.6 * xa.x + 0.48 * xa.y - 0.64 * xa.z, 0.8 * xa.y + 0.6 * xa.z) * U_NZ.x + vec3(0.0, 0.0, 17.3));
  nl = 0.5 + (nl - 0.5) * clamp01((U_NZ.z / gFp - 2.0) / 3.0);
  float lift, ext;
  relief(p, gFp, lift, ext);
  float w;
  vec4 m = mapAt(p, gFp, w);
  float tw = sm3(0.55, 0.85, nl), tower = rTowerH * tw;
  float sh0 = mix(rLift, mapLift(m.a), w) + lift + (nl - 0.5) * 7.0 * k, xd = h - U_DECK.x - sh0, ud = xd / (xd > 0.0 ? U_DECK.y + ext + tower + 2.0 * k : U_DECK.z + 2.0 * k), ud2 = ud * ud;
  float s = U_DECK.w * clamp01((exp(-ud2 * ud2) * (mix(rCover, mapCover(m.a), w) + (nl - 0.5) * 1.4) - 0.22) / 0.38);
  if (rTowerH > 0.0) { float x = (h - rAnvil) / (2.4 * k); if (x * x < 9.0) s += U_DECK.w * 0.45 * rStormC * sm3(0.36, 0.7, nl) * exp(-x * x); }
  return s;
}
float hdHash(vec3 p) { p = fract(p * 0.1031 + uHD.z * 0.137); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
// the optical depth toward the star from p: steps growing outward (the first short, for the edges' own shade), fewer for thin air
float hdSunTau(vec3 p, float dist, bool thin) {
  float k = U_HZT.z, reach = uHD2.z * k;
  int n = int(uHD4.y + 0.5);
  if (thin) n = max(3, n / 2);
  float tau = 0.0, t = 0.0, j = hdHash(p * 7.3);
  float r = 1.0 + 3.0 / float(n); // (each step that much longer than the last)
  float s0 = reach * (r - 1.0) / (pow(r, float(n)) - 1.0);
  float seg = s0;
  for (int i = 0; i < 16; i++) {
    if (i >= n) break;
    vec3 q = p + U_LB.xyz * (t + seg * (0.3 + 0.4 * j));
    tau += hdDeck(q) * seg;
    t += seg; seg *= r;
  }
  return tau;
}
// a two-lobe Henyey-Greenstein, 1 for light scattered evenly
float hdHG(float c, float g) { float g2 = g * g; return (1.0 - g2) / pow(max(1.0 + g2 - 2.0 * g * c, 1e-4), 1.5); }
float hdPhase(float c, float k) { return mix(hdHG(c, uHD3.x * k), hdHG(c, uHD3.y * k), 0.22); }
// the star's light at a point: shadowed by the march toward it, scattered many times (octaves), edges toward the star darker (powder); the in-cloud glow dimmer deep in shade
void hdLight(vec3 p, float h, float dist, float thick, inout vec3 sunL, inout vec3 difL) {
  if (rSunK <= 0.0) return;
  float far = sm3(250.0, 600.0, dist);
  if (far >= 1.0) { sunL *= 0.9; return; }
  float tau = hdSunTau(p, dist, thick < 0.03) * uHD2.w;
  float c = dot(gHdDir, U_LB.xyz), ms = 0.0, a = 1.0, b = 1.0, g = 1.0;
  for (int i = 0; i < 4; i++) { ms += a * hdPhase(c, g) * exp(-b * tau); a *= 0.55; b *= 0.4; g *= 0.6; }
  float powder = mix(1.0, 1.0 - exp(-2.5 * thick / max(U_DECK.w, 1e-3) - 0.3 * tau), uHD3.w * (1.0 - 0.6 * max(c, 0.0)));
  float k = mix(ms * uHD3.z * powder / rPhase, 0.9, far);
  sunL *= k;
  difL *= mix(uHD4.z + (1.0 - uHD4.z) * exp(-0.35 * tau), 1.0, far);
}
`;

/** The HD pass's fragment shader: a ray for every pixel through the game's air, laid over the frame by its depth. */
export function hdOverFs() {
  return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
/*Z_GLSL*/
${AIR_DEFS}
#define GIANT_MARCH 1
#define AIR_HD 1
#define HDQ true
void hdErode(vec3 p, float dist, inout float fd, inout float fl);
void hdLight(vec3 p, float h, float dist, float thick, inout vec3 sunL, inout vec3 difL);
${hdSample()}
${PROPS_HD}
${HOOKS}
uniform sampler2D uBase;
uniform sampler2D uBaseZ;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uBase, P, 0);
  float dep = zDecode(texelFetch(uBaseZ, P, 0)), dep0 = dep;
  vec2 px = vec2(P) + 0.5 + uHD.xy;
  float dx = (px.x - U_GRID3.x) / U_GRID.w, dy = -(px.y - U_GRID3.y) / U_GRID.w, ln = sqrt(1.0 + dx * dx + dy * dy);
  float fade = U_FADE.x;
  if (fade > 0.0 && dep > 0.0) {
    vec3 dv = vec3(1.0, dx, dy);
    float a = dot(dv, dv), bq = U_SPH.x * dv.x + U_SPH.y * dv.y + U_SPH.z * dv.z, disc = bq * bq - a * U_SPH.w;
    if (disc >= 0.0) { float tt = (-bq - sqrt(disc)) / a; if (tt > 0.0 && dep * tt * 1000.0 < 1.0 + 1e-4) dep = 0.0; }
  }
  vec3 d = rayDir(dx, dy), OB = U_EYE.xyz;
  gHdDir = d;
  float bq = dot(OB, d), perp = length(OB - bq * d), R = U_HZM.z, dist = U_HZM.w, Rt = U_RT.x, Rf = U_RT.y, kk = U_HZT.z;
  // the way through the air: where it comes in, where it ends (the top, the dark floor, or what is drawn)
  float t = 0.0, t1, bgv = 1.0;
  int done = 0;
  float dT = (Rt - perp) * (Rt + perp);
  t1 = dT > 0.0 ? -bq + sqrt(dT) : 0.0;
  if (dist > Rt) { float t0 = dT > 0.0 ? -bq - sqrt(dT) : -1.0; if (t0 < 0.0) done = 3; else t = t0; }
  if (done == 0) {
    float dF = (Rf - perp) * (Rf + perp);
    if (dist <= Rf) { t1 = 0.0; bgv = 0.0; }
    else if (dF > 0.0) { float tf = -bq - sqrt(dF); if (tf > 0.0 && tf < t1) { t1 = tf; bgv = 0.0; } }
  }
  float sDrawn = dep > 0.0 ? ln / (dep * 1000.0) : 1e9, tEnd = min(t1, sDrawn);
  float T = 1.0, hlf = 0.0;
  vec3 L = vec3(0.0);
  if (done == 0 && t < tEnd) {
    loadPropsF(px / U_GRID.z - 0.5);
    settleQ(d, bq, perp);
    setRay(dot(d, U_LB.xyz));
    float sk = uHD.w, j = hdHash(vec3(px, 3.7));
    int maxN = int(uHD4.x + 0.5);
    bool first = true;
    for (int n = 0; n < 2048; n++) {
      if (n >= maxN || t >= tEnd - 1e-5 || T < 0.003) break;
      vec3 p = OB + d * t;
      float rr = length(p), h = rr - R;
      sampleAt(p, h, t);
      float sig = max(gSig, 1e-6), dt;
      float dh = abs(dot(p, d) / rr), idh = 1.0 / max(dh, 1e-3), far = 0.33 * 11.0 * kk;
      // the game's own choice of step (haze.js ray), each length scaled by sk
      if (gClear > 0.15) {
        float mx = far + t * 0.25, lim = (gClear + 0.2) * idh, dHz = abs(rr - R - U_HZM.x) - 2.6 * U_HZM.y, lh = (dHz > 0.0 ? dHz + 0.3 : 3.0 * kk) * idh;
        dt = min(min(0.8 / sig, min(lim, lh)), mx);
        dt = min(dt, max(sk * 6.0 * kk, t * 0.05)); // (clear air: short enough for the shafts the cloud's shade casts through the haze)
      } else if (!gPoss) {
        dt = min(min(0.8 / sig, 0.12 * far + t * 0.16), (2.5 * kk) * idh) * sk;
      } else {
        float f0 = (sig < 0.4 ? 0.3 : 0.1) * kk, gr = sig < 0.4 ? 0.22 : 0.14;
        dt = min(min(0.8 / max(sig, 0.05), max(f0, t * gr)), (0.8 * kk) * idh) * sk;
      }
      if (rTowerH > 0.0) { float xa = h - rAnvil; if (xa * xa < 52.0 * kk * kk) dt = min(dt, max(0.2 * 11.0 * kk, t * 0.04) * sk); }
      if (h < U_DECK.x + 30.0 * kk && h > U_DECK.x - 9.0 * kk) dt = min(dt, max(13.0 * kk, t * 0.13) * sk);
      if (abs(gVeil) < 4.0 * kk) dt = min(dt, max(0.6 * kk * idh, 0.05 * t) * sk);
      if (T < 0.3) dt *= 1.0 + (0.3 - T) * 3.0;
      dt = max(dt, 0.004 + t * 2e-4);
      if (first) { dt *= j; first = false; } // (the first step a random share of itself: the sub-frames average the steps' banding away)
      if (t + dt > tEnd) dt = tEnd - t;
      float e = exp(-sig * dt);
      L += (T / sig) * gS * (1.0 - e);
      if (hlf == 0.0 && T * e < 0.5) hlf = t + log(T / 0.5) / sig;
      T *= e; t += dt;
    }
    if (T < 0.003) T = 0.0;
  }
  // what is behind: the frame where something is drawn, or the sky past the air's top; the dark floor where the ray ends on it
  float bgK = done == 3 ? 1.0 : (sDrawn < t1 ? 1.0 : bgv);
  float outDep = dep;
  if (dep == 0.0 && T < 0.12 && hlf > 0.0) outDep = ln / (hlf * 1000.0);
  if (fade > 0.0 && dep0 > 0.0 && dep == 0.0) outDep = 0.0;
  vec3 c = L + T * bgK * base.rgb * 255.0;
  if (fade > 0.0) c = c * (1.0 - fade) + base.rgb * 255.0 * fade;
  oColor = vec4(max(c, 0.0) / 255.0, base.a);
  oDepth = zEncode(outDep);
}`;
}
