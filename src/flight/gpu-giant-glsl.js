// A gas giant's shader (GLSL ES 3.00, WebGL2): render.js sphereFill's pixels for a giant's face, giantflow.js's field worked
// out at every pixel instead of on its grid of four, drawn over the raster's own colors and depths. Its numbers come in
// as a block (gpu-giant.js packGiant: the frame's phases, vortices, chains and lightning) and as tables (the streamlines'
// label and the jets' turn by latitude, the colors by streamline, the painting).
//
// The same as the processor's by construction, function for function: cornerAt (the streamline's label with the jets'
// meander, the vortices and the cat's eyes, the two phases of carried noise, the relief's height), vortexAt, streaksIn,
// compose and shadeIn; the relief's light as GiantFace.relief has it (its slope toward the star at one grid cell either
// side, the shadows along six taps) with the heights worked out where the processor interpolates them; the streaks'
// width (fw) from the label's change across the screen (dFdx, dFdy: the processor's from its grid's cubic); the star's
// lightning, what glows of its own, the air's halo round the limb. One triangle over the screen, the pixel's ray as
// the processor makes it, no blending and no discard, the color truncated and held to 0..255 as raster.js pack() does,
// the depth back as its float32's four bytes.
//
// What float32 changes: the noise's hash is the same bits (uint arithmetic), its lattice coordinates a few digits shorter
// (the noise is continuous across a cell, so that is a smaller value, never a jump), the exponential falloffs are exp()
// not the processor's table.
//
// What the card draws its own way (2026-12-31, the owner: the great storm "shows as a spiral... like a swirl that was just overlaid"): the storms. Not the
// processor's wall, eye and spiral arms laid over the bands but ovals the bands flow round, each with its kind's colors, its turbulent wake and its puffs
// (giant-storm.js STORM_GLSL; docs/giant-storms/README.md). The processor's picture keeps what it drew.
import { NL, NI, TAPS } from './giantflow.js';
import { TEX_W, TEX_H } from '../render/celestial.js';
import { G as GSCAT, HAZE } from '../render/scatter.js';
import { HEAD, VORT_AT, CHAIN_AT, FLASH_AT, STORM_AT, GIANT_VEC4, MAX_V, MAX_C, MAX_F, GFLAG, NT_KEY } from './gpu-giant.js';
import { STORM_GLSL } from './giant-storm.js';
import { GREAT_ASPECT } from './greatstorm.js';
import { AURORA_GLSL } from './aurora.js';
import { STREAK_GLSL, LOD_NOISE_GLSL } from './giant-lod.js';

/** One triangle covering the screen, from the vertex's index alone (no buffers). */
export const GIANT_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);

export const GIANT_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

// (giantflow.js's and gpu-giant.js's, the same numbers: tests/gpu-giant.test.mjs reads them from here)
const int NL = ${NL};
const int NI = ${NI};
const int MAX_V = ${MAX_V};
const int MAX_C = ${MAX_C};
const int MAX_F = ${MAX_F};
const int VORT_AT = ${VORT_AT};
const int CHAIN_AT = ${CHAIN_AT};
const int FLASH_AT = ${FLASH_AT};
const int STORM_AT = ${STORM_AT};
const int GIANT_VEC4 = ${GIANT_VEC4};
const int H_VIEW = ${HEAD.VIEW}, H_BOX = ${HEAD.BOX}, H_OC = ${HEAD.OC}, H_T0 = ${HEAD.T0}, H_T1 = ${HEAD.T1}, H_T2 = ${HEAD.T2}, H_LD = ${HEAD.LD}, H_GEO = ${HEAD.GEO};
const int H_FLD = ${HEAD.FLD}, H_LOOK = ${HEAD.LOOK}, H_RIM = ${HEAD.RIM}, H_LIMB = ${HEAD.LIMB}, H_EDGE = ${HEAD.EDGE}, H_TROUGH = ${HEAD.TROUGH}, H_PAL = ${HEAD.PAL}, H_POL = ${HEAD.POL};
const int H_GREAT = ${HEAD.GREAT}, H_AUR0 = ${HEAD.AUR0}, H_AUR1 = ${HEAD.AUR1}, H_AUR2 = ${HEAD.AUR2}, H_AUR3 = ${HEAD.AUR3};
const float GREAT_ASPECT = ${f(GREAT_ASPECT)};
const int H_FLAGS = ${HEAD.FLAGS}, H_GLOWC = ${HEAD.GLOWC}, H_AIR = ${HEAD.AIR}, H_AIR2 = ${HEAD.AIR2}, H_PH0 = ${HEAD.PH0}, H_PH1 = ${HEAD.PH1}, H_PHZ = ${HEAD.PHZ};
const int F_HALO = ${GFLAG.HALO};
const int F_GLOW = ${GFLAG.GLOW};
const int F_BAKE = ${GFLAG.BAKE};
const int F_LIMB = ${GFLAG.LIMB};
const int TEX_WI = ${TEX_W};
const int TEX_HI = ${TEX_H};
const float TEX_W = ${f(TEX_W)};
const float TEX_H = ${f(TEX_H)};
const float TAU = 6.283185307179586;
const float PI = 3.141592653589793;
// (scatter.js's, the same numbers: a giant's thin limb haze brighter toward the star behind it, tests/forward-scatter.test.mjs reads them from here)
const float G_GIANT_HAZE = ${f(GSCAT.GIANT_HAZE)};
const float GIANT_HAZE_K = ${f(HAZE.GIANT_K)}, GIANT_LIMB_K = ${f(HAZE.GIANT_LIMB_K)};
const uint NT_KEY = ${NT_KEY}u;
const float TAPS[6] = float[6](${TAPS.map(f).join(', ')});

layout(std140) uniform Giant { vec4 uG[GIANT_VEC4]; };
uniform sampler2D uBase;
uniform sampler2D uBaseZ;
/*Z_GLSL*/
uniform sampler2D uTab;
uniform sampler2D uPal;
uniform sampler2D uPaint;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;

// the frame's, set once in main
float gR, gRelX, gNrm, gMer, gKh, gK, gGp, gScale, gFocal;
int gSeed, gNV, gNC;
vec4 gLook;
vec3 gOC, gT0, gT1, gT2, gLd;
float gC2, gChi0, gISpan, gSPol0, gSPol1, gPolN, gPolS, gKhT;

float clamp01(float x) { return clamp(x, 0.0, 1.0); }
float smth(float a, float b, float x) { float t = clamp01((x - a) / (b - a)); return t * t * (3.0 - 2.0 * t); }
float wrapA(float a) { return a - TAU * floor((a + PI) / TAU); }

// giantflow.js h3 / vn3: the four integers' hash (xor, not the worlds' sum), the 3D value noise
float h3(ivec3 c, int s) {
  uint h = (uint(c.x) * 374761393u) ^ (uint(c.y) * 668265263u) ^ (uint(c.z) * 2147483647u) ^ (uint(s) * 1274126177u);
  h = (h ^ (h >> 13u)) * 1274126177u;
  return float(h ^ (h >> 16u)) / 4294967296.0;
}
float vn3(vec3 p, int s) {
  vec3 fl = floor(p), t = p - fl;
  t = t * t * (3.0 - 2.0 * t);
  ivec3 c = ivec3(fl);
  float a = h3(c, s), b = h3(c + ivec3(1, 0, 0), s), cc = h3(c + ivec3(0, 1, 0), s), d = h3(c + ivec3(1, 1, 0), s);
  float e = h3(c + ivec3(0, 0, 1), s), ff = h3(c + ivec3(1, 0, 1), s), g = h3(c + ivec3(0, 1, 1), s), hh = h3(c + ivec3(1, 1, 1), s);
  float ab = a + (b - a) * t.x, cd = cc + (d - cc) * t.x, ef = e + (ff - e) * t.x, gh = g + (hh - g) * t.x, p0 = ab + (cd - ab) * t.y;
  return p0 + (ef + (gh - ef) * t.y - p0) * t.z;
}
// the 1D noise's table (4096 cells, h3(i, 7, 3, 9157)) as the hash itself, and vn1 from it
float nt(int i) {
  uint h = (uint(i & 4095) * 374761393u) ^ NT_KEY;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return float(h ^ (h >> 16u)) / 4294967296.0;
}
float vn1(float x, int s) {
  float xf = floor(x);
  int i = (int(xf) + s * 1031) & 4095;
  float u = x - xf; u = u * u * (3.0 - 2.0 * u);
  float a = nt(i);
  return a + (nt(i + 1) - a) * u;
}

// the amplitude noise at a continuous level of detail, its octaves fixed on the world (giant-lod.js: the owner's ripples, 2026-12-30)
${LOD_NOISE_GLSL}
// a vortex of the frame (gpu-giant.js packGiant)
struct Vort { float lat, lonC, w, chiK, om0, sgn, lifeK, obK, armK, mainK, cs, sn, c2, s2, lon0, great; }; // (lifeK, obK: the storm's life and its outbreak, storm-life.js; the processor's eye and wall, never read here, were there)
Vort vortex(int q) {
  vec4 a = uG[VORT_AT + q * 4], b = uG[VORT_AT + q * 4 + 1], c = uG[VORT_AT + q * 4 + 2], d = uG[VORT_AT + q * 4 + 3];
  return Vort(a.x, a.y, a.z, a.w, b.x, b.y, b.z, b.w, c.x, c.y, c.z, c.w, d.x, d.y, d.z, d.w);
}
// giantflow.js's grid point's values (cornerAt), here worked out where the pixel is
struct Cn { float chi, a0, a1, bill, hv, glow, kh, vm; int near; float ndx, ndy, eye, wall, arm, dome, core, sr, pf, it; }; // (sr, pf, it: the nearest storm's fuzzed radius, its puffs and its inner arcs, giant-storm.js)

// the colors by streamline at chi: the rows i and i+1 blended, floats 0-3, 4-7, 8-9 in the three vec4s
void palAt(float chi, out vec4 p0, out vec4 p1, out vec4 p2) {
  float u = (chi - gChi0) * gISpan;
  u = u < 0.0 ? 0.0 : u > float(NI) - 1.001 ? float(NI) - 1.001 : u;
  int i = int(u);
  float fr = u - float(i);
  p0 = mix(texelFetch(uPal, ivec2(i, 0), 0), texelFetch(uPal, ivec2(i + 1, 0), 0), fr);
  p1 = mix(texelFetch(uPal, ivec2(i, 1), 0), texelFetch(uPal, ivec2(i + 1, 1), 0), fr);
  p2 = mix(texelFetch(uPal, ivec2(i, 2), 0), texelFetch(uPal, ivec2(i + 1, 2), 0), fr);
}

// the storms (giant-storm.js): ovals the bands flow round, their kinds' colors, wakes and puffs
${STORM_GLSL}
// a vortex at (E, N) of its widths (E along the ground), r its distance as the processor measures it: the card's storm's shape (no wall, eye or arms), and the core a
// painted storm's paint is turned in (giantflow.js vortexAt's)
void vortexAt(int q, float E, float N, float r, out float sr, out float X, out float Y, out float dome, out float ring, out float core) {
  stormShape(vortex(q), stormP(q), E, N, sr, X, Y, dome, ring);
  core = smth(1.3, 0.8, r);
}

/**
 * giantflow.js cornerAt at a body-fixed direction b, pixels kmPx km across (in 320-wide pixels). full false: only what
 * the relief's height wants (the vortices' wall, the phases' height), no streamline label, no chains, no colors.
 */
Cn corner(vec3 b, float kmPx, bool full) {
  Cn c;
  float R = gR, k = gK, kx = gKh;
  float lat = asin(clamp(b.z, -1.0, 1.0)), lon = atan(b.y, b.x), cl = cos(lat);
  float fi = (lat / PI + 0.5) * float(NL - 1);
  int i0 = min(NL - 2, int(fi));
  float fl = fi - float(i0);
  vec4 t0 = texelFetch(uTab, ivec2(i0, 0), 0), t1 = texelFetch(uTab, ivec2(i0 + 1, 0), 0);
  float om = t0.y + (t1.y - t0.y) * fl;
  float chi = t0.x + (t1.x - t0.x) * fl;
  chi += 0.018 * sin(2.0 * lon - gMer) * R * 0.6;
  // the vortices
  float vm = 0.0, vdx = 0.0, vdy = 0.0, vr = 0.0, nr2 = 100.0, ndx = 0.0, ndy = 0.0, dLat = 0.0; // (the nearest within 10 of its widths, not 4: its wake runs that far, giant-storm.js)
  int vb = -1, near = -1;
  for (int q = 0; q < MAX_V; q++) {
    if (q >= gNV) break;
    Vort v = vortex(q);
    float E = (wrapA(lon - v.lonC) * cl) / v.w, dx = E / (v.great > 0.0 ? GREAT_ASPECT : 1.5), dy = (lat - v.lat) / v.w, r2 = dx * dx + dy * dy;
    if (r2 < nr2) { nr2 = r2; near = q; ndx = dx; ndy = dy; }
    // (the streamlines bent round its oval, as the flow past an obstacle: giant-storm.js stormDefl; the processor's bump, chiK, not drawn)
    if (full) dLat += stormDefl(v, stormP(q).x, E, dy); // (the relief's taps want no label)
    if (r2 > 9.0) continue;
    float r = sqrt(r2);
    float m = smth(2.6, 1.4, r) * v.lifeK; // (a storm's turn as strong as its life)
    if (m > vm) { vm = m; vb = q; vdx = dx; vdy = dy; vr = r; }
  }
  if (dLat != 0.0) chi += chiAt(lat + dLat) - chiAt(lat);
  float eye = 0.0, wall = 0.0, arm = 0.5, dome = 0.0, core = 0.0, sr = 9.0, sX = 0.0, sY = 0.0, ring = 0.0, nE = 0.0;
  if (near >= 0) {
    Vort v = vortex(near);
    nE = ndx * (v.great > 0.0 ? GREAT_ASPECT : 1.5);
    vortexAt(near, nE, ndy, sqrt(nr2), sr, sX, sY, dome, ring, core);
    if (!(v.mainK > 0.5)) core = 0.0;
  }
  // the cat's eyes along the band edges
  float kh = 0.0;
  if (full) {
    for (int q = 0; q < MAX_C; q++) {
      if (q >= gNC) break;
      vec4 c0 = uG[CHAIN_AT + q * 2], c1 = uG[CHAIN_AT + q * 2 + 1];
      float eta = (lat - c0.x) / c0.y;
      if (eta * eta > 25.0) continue;
      float xi = (wrapA(lon - c1.x) * cl * TAU) / c0.z;
      float life = gKhT + 1.02 * vn1((xi / TAU) * 0.3 + 3.1 * c1.y, gSeed + 41);
      float eps = 0.93 * clamp01(vn1((xi / TAU) * 0.7 + 57.3 * c1.y + life, gSeed + 40 + int(c1.y)) * 1.7 - 0.4);
      if (eps > 0.0) chi += c0.w * log(1.0 - (eps * cos(xi)) / cosh(eta));
      float kk = eps * exp(-eta * eta * 0.3);
      if (kk > kh) kh = kk;
    }
  }
  // the two phases
  float lb0 = 2400.0 * kx, la0 = 9000.0 * kx, la1 = 250.0 * kx, la1w = kmPx * 30.0, minL = kmPx * 4.0 * gGp, cap = gRelX * 4.0 * k;
  int nb = 0;
  { float l = lb0; for (int n = 0; n < 6; n++) { if (!(l > minL)) break; nb++; l *= 0.5; } }
  float amp0 = 0.0, amp1 = 0.0, warp = 0.0, bill = 0.0, hv = 0.0;
  float g0 = 1.0 - vm, g1 = vm, gn = 1.0 / sqrt(g0 * g0 + g1 * g1);
  vec4 PZ = uG[H_PHZ];
  for (int q = 0; q < 2; q++) {
    vec4 P = uG[q == 0 ? H_PH0 : H_PH1];
    float pa = P.x, pw = P.y, ox = P.z, oy = P.w, oz = q == 0 ? PZ.x : PZ.y;
    if (pw < 1e-3) continue;
    float A0 = 0.0, A1 = 0.0, Wp = 0.0, Bl = 0.0, Hv = 0.0;
    if (g0 > 0.001) {
      float lk = lon - om * pa, cx = cl * cos(lk) * R, cy = cl * sin(lk) * R, cz = b.z * R;
      if (full) {
        A0 = vn3(vec3(cx / la0 + ox, cy / la0, (cz / la0) * 5.0 + oz), gSeed + 1) - 0.5;
        A1 = lodNoise(vec3(cx, cy, cz * 5.0), vec3(oy, 0.0, -ox), la1, la1w, gSeed + 2);
        Wp = vn3(vec3(cx / (la0 * 0.5) + oz, cy / (la0 * 0.5), (cz / la0) * 3.0 + oy), gSeed + 3) - 0.5;
      }
      float l = lb0;
      for (int o2 = 0; o2 < 6; o2++) {
        if (o2 >= nb) break;
        float aa = o2 == 0 ? 0.4 : pow(0.62, float(o2));
        float wq = clamp01(l / minL - 1.0), n0 = vn3(vec3(cx / (l * 2.5) + ox + float(o2 * 31), cy / (l * 2.5), cz / l + oz), gSeed + 10 + o2);
        float n = o2 < 1 ? n0 - 0.5 : abs(2.0 * n0 - 1.0) - 0.3;
        Bl += wq * aa * n; Hv += wq * n * min(0.22 * l, cap);
        l *= 0.5;
      }
      A0 *= g0; A1 *= g0; Wp *= g0; Bl *= g0; Hv *= g0;
    }
    if (g1 > 0.001) {
      Vort v = vortex(vb);
      // (turned as one inside its oval and less out through its collar: the processor's exp(-r^2) turn winds the billows into a spiral over the phase's life; giant-storm.js)
      float th = -v.om0 * 0.7 * smth(1.6, 0.7, vr) * pa, cth = cos(th), sth = sin(th);
      float qx = (vdx * cth - vdy * sth) * v.w * R * 1.5, qy = (vdx * sth + vdy * cth) * v.w * R, rr = length(vec2(qx, qy));
      float b1 = 0.0, h1 = 0.0, l = lb0;
      for (int o2 = 0; o2 < 6; o2++) {
        if (o2 >= nb) break;
        float aa = o2 == 0 ? 0.4 : pow(0.62, float(o2));
        float wq = clamp01(l / minL - 1.0), n0 = vn3(vec3(rr / l + oy + float(o2 * 31), qx / (l * 2.5), qy / (l * 2.5) + ox), gSeed + 20 + o2);
        float n = o2 < 1 ? n0 - 0.5 : abs(2.0 * n0 - 1.0) - 0.3;
        b1 += wq * aa * n; h1 += wq * n * min(0.22 * l, cap);
        l *= 0.5;
      }
      Bl += g1 * b1; Hv += g1 * h1;
      if (full) {
        A0 += g1 * (vn3(vec3(rr / la0 + ox, qx / (la0 * 2.0), qy / (la0 * 2.0) + oz), gSeed + 5) - 0.5);
        A1 += g1 * lodNoise(vec3(rr, qx * 0.5, qy * 0.5), vec3(oy, 0.0, -ox), la1, la1w, gSeed + 6);
        Wp += g1 * (vn3(vec3(rr / (la0 * 0.5) + oz, qx / la0, qy / la0 + oy), gSeed + 7) - 0.5);
      }
    }
    amp0 += pw * A0 * gn; amp1 += pw * A1 * gn; warp += pw * Wp * gn; bill += pw * Bl * gn; hv += pw * Hv * gn;
  }
  wall = 0.6 * ring; // (the storm's collar churned most: its tops' billows)
  float nr = gNrm, wk = 1.0 + 1.5 * wall;
  chi += warp * nr * 3000.0 * kx;
  // (the storm's wake and collar: the label folded into filaments and eddies, the puffs; giant-storm.js stormTurb)
  float pf = 0.0, it = 0.0;
  if (full && near >= 0) {
    Vort v = vortex(near);
    vec4 sp = stormP(near);
    float T, tw;
    stormTurb(v, sp, nE, ndy, sr, sX, sY, ring, kmPx, T, tw, pf, it);
    chi += tw * T * STORM_FOLD * stormAxes(sp.x, v.great).y * v.w * R * (t0.z + (t1.z - t0.z) * fl);
  }
  c.chi = chi;
  c.a0 = clamp01(0.5 + amp0 * nr * 2.4); c.a1 = clamp01(0.5 + amp1 * nr * 2.6);
  c.bill = bill * nr * 1.6 * gLook.y * wk;
  // the storm's relief for the light: an anticyclone's dome, a dark spot's hollow (giant-storm.js), let go while the storm spans few grid cells
  float hvV = 0.0;
  if (near >= 0) {
    Vort v = vortex(near);
    float res = smth(1.5, 4.0, (0.55 * v.w * R) / (kmPx * gGp));
    if (res > 0.0) hvV = min(gRelX * k, 0.006 * v.w * R) * res * stormDomeK(stormP(near).x) * dome;
  }
  c.hv = hv * nr * gLook.y * wk + hvV;
  c.glow = 0.0;
  if (full) { vec4 p0, p1, p2; palAt(chi, p0, p1, p2); c.glow = p2.y; }
  c.kh = kh; c.vm = vm; c.near = near; c.ndx = ndx; c.ndy = ndy;
  c.eye = eye; c.wall = 0.0; c.arm = arm; c.dome = dome; c.core = core; c.sr = sr; c.pf = pf; c.it = it;
  return c;
}

// the look's painting at (lat, lon), blended between its texels (giantflow.js bakeAt), 0..255
vec3 bakeAt(float lat, float lon) {
  float fu = mod((lon / TAU) * TEX_W, TEX_W);
  float fv = clamp((lat / PI + 0.5) * (TEX_H - 1.0), 0.0, TEX_H - 1.001);
  int ia = int(fu), ja = int(fv), ib = (ia + 1) % TEX_WI, jb = ja + 1;
  float wu = fu - float(ia), wv = fv - float(ja);
  vec3 p00 = round(texelFetch(uPaint, ivec2(ia, ja), 0).rgb * 255.0), p10 = round(texelFetch(uPaint, ivec2(ib, ja), 0).rgb * 255.0);
  vec3 p01 = round(texelFetch(uPaint, ivec2(ia, jb), 0).rgb * 255.0), p11 = round(texelFetch(uPaint, ivec2(ib, jb), 0).rgb * 255.0);
  return (p00 * (1.0 - wu) + p10 * wu) * (1.0 - wv) + (p01 * (1.0 - wu) + p11 * wu) * wv;
}

${STREAK_GLSL}
// giantflow.js streaksIn: a 1D noise across the streamlines, its sizes from a fixed ladder; (the streak, its height, its slope). Each octave the mean over the pixel's footprint
// along chi (sw: km of chi a pixel spans; giant-lod.js): sampled at the pixel's middle alone, the fine ridged streaks beat against the pixel grid in rings round the point
// under the eye that slid as the distance changed (the owner's ripples, 2026-12-30). The processor's keep their one sample.
vec3 streaks(float chi, float fw, float sw, float a0, float a1) {
  float k = gKh, sk = gLook.x, base = 6000.0 * k, i2 = 1.0 / (fw * 2.0), i16 = 1.0 / (fw * 16.0);
  float st = 0.0, w2 = 0.0, sh = 0.0, dh = 0.0;
  float ratio = base / (fw * 32.0);
  // (the whole part of its log2: ES 3.00 has no findMSB, log2 is checked against the powers either side)
  int q0 = 0;
  if (ratio >= 1.0) { q0 = ratio >= 2147483000.0 ? 30 : int(log2(ratio)); if (exp2(float(q0)) > ratio) q0--; else if (exp2(float(q0 + 1)) <= ratio) q0++; }
  float l = base * exp2(-float(min(q0, 23)));
  for (int j = 0; j < 5; j++) {
    int q = q0 + j;
    if (q >= 24) break;
    float a = l * i2 - 1.0, bb = 2.0 - l * i16, wq = clamp01(a) * clamp01(bb);
    if (wq <= 0.0) { if (a < 0.0) break; l *= 0.5; continue; }
    bool rg = l < 900.0 * k;
    vec2 N = streakOct(chi / l, (sw * STREAK_FOOT) / l, (gSeed + 20 + q) * 1031, rg);
    float n = N.x, dn = N.y;
    float v = wq * (rg ? a0 * 0.35 + a1 * 0.65 : a0 * 0.5);
    st += v * n; sh += v * n * l; dh += v * dn; w2 += wq * wq;
    l *= 0.5;
  }
  if (w2 > 0.0) { float iw = 1.0 / sqrt(w2); return vec3(st * iw * 3.2 * sk, sh * iw * 0.12 * sk, dh * iw * 0.12 * sk); }
  return vec3(0.0);
}

// giantflow.js compose: the color before it's lit (rgb), its glow, the streak's ridge (how fast its height changes along chi)
void compose(Cn c, vec3 b, float fw, float sw, float FP, out vec3 rgb, out float glow, out float ridge) {
  vec3 SX = streaks(c.chi, fw, sw, c.a0, c.a1);
  float zonalK = gLook.w;
  float sK = (0.35 + 0.65 * smth(4.0, 60.0, FP)) * (1.0 - 0.5 * c.wall), st = SX.x * sK;
  vec4 p0, p1, p2;
  palAt(c.chi, p0, p1, p2);
  float near = 1.0 - smth(5.0, 80.0, FP), s = 0.6 * st + (0.18 + 0.3 * near) * c.bill + 0.14 * (c.arm - 0.5) * c.vm;
  float m = s * 2.2 > 1.0 ? 0.5 : s * 2.2 < -1.0 ? -0.5 : s * 1.1, gk = 1.0 + 0.45 * s;
  // (floats 0-2 mean, 3-5 lightest fifth, 6-8 darkest: the three vec4s' .xyz, .w and next .xy, next .zw and the last's .x)
  vec3 mean = p0.xyz, lite = vec3(p0.w, p1.x, p1.y), dark = vec3(p1.z, p1.w, p2.x);
  rgb = mean + m * (lite - dark);
  float lat = asin(clamp(b.z, -1.0, 1.0)), lon = atan(b.y, b.x);
  if (zonalK < 1.0) rgb += (bakeAt(lat, lon) - rgb) * (1.0 - zonalK);
  int flags = int(uG[H_FLAGS].x);
  if (c.core > 0.0 && (flags & F_BAKE) != 0 && c.near >= 0) {
    Vort v = vortex(c.near);
    if (v.mainK > 0.5) {
      float dx = c.ndx * v.cs - c.ndy * v.sn, dy = c.ndx * v.sn + c.ndy * v.cs, la = v.lat + dy * v.w;
      rgb += (bakeAt(la, v.lon0 + (dx * 1.5 * v.w) / max(0.1, cos(la))) - rgb) * c.core;
    }
  }
  float az = abs(b.z);
  if (az > gSPol0) {
    float pk = smth(gSPol0, gSPol1, az);
    rgb += (bakeAt(lat, lon - (b.z > 0.0 ? gPolN : gPolS)) - rgb) * pk;
  }
  rgb *= gk;
  vec3 E = uG[H_EDGE].xyz, Tr = uG[H_TROUGH].xyz;
  float gg = c.near >= 0 && vortex(c.near).great > 0.0 ? 1.0 : 0.0; // (a great storm's: giantflow.js compose)
  float pale = clamp01((c.bill - 0.35) * 1.2) * 0.15 + c.wall * 0.22 * (0.6 + 0.4 * clamp01(0.5 + st)) + c.kh * 0.2 * clamp01(st * 2.0) + 0.3 * gg * c.wall;
  rgb += (E - rgb) * pale;
  float darkK = c.eye * 0.55 + clamp01(-st - 0.5) * 0.15 + gg * 0.22 * clamp01(c.core - c.arm * 1.6 - c.wall) * (1.0 - c.eye);
  rgb += (Tr * 0.6 - rgb) * darkK;
  // (the storm's own colors and its puffs: giant-storm.js stormColor; a painted storm's paint stays its core)
  rgb = stormColor(rgb, c.near, c.sr, c.pf, c.it, gk, c.core > 0.0 && (flags & F_BAKE) != 0);
  glow = c.glow; ridge = SX.z * sK;
}

float faceLit(float lam) { return smth(-0.08, 0.55, lam) * (0.25 + 0.75 * max(lam, 0.0)) * 1.15; }
float nexp(float x) { return x >= 16.0 ? 0.0 : exp(-x); }
// giantflow.js shadeIn: the color lit (rgb), the light it got (k)
vec3 shade(vec3 c, float lam, float mu, float rel, out float kOut) {
  float exposure = gLook.z;
  float base = faceLit(lam), lim = 0.45 + 0.55 * sqrt(max(mu, 0.0));
  float k = (0.02 + base * rel) * lim * exposure, wz = (lam - 0.06) / 0.12, warm = wz * wz < 9.0 ? nexp(wz * wz) * 0.35 : 0.0;
  vec3 o = vec3(c.x * k * (1.0 + warm * 0.25), c.y * k * (1.0 - warm * 0.05), c.z * k * (1.0 - warm * 0.25));
  if (o.x > 170.0) o.x = 170.0 + 85.0 * (1.0 - nexp((o.x - 170.0) / 85.0));
  if (o.y > 170.0) o.y = 170.0 + 85.0 * (1.0 - nexp((o.y - 170.0) / 85.0));
  if (o.z > 170.0) o.z = 170.0 + 85.0 * (1.0 - nexp((o.z - 170.0) / 85.0));
  int flags = int(uG[H_FLAGS].x);
  if ((flags & F_LIMB) != 0) {
    float x = mu < 1.0 ? 1.0 - mu : 0.0, lw = x * sqrt(sqrt(x)) * 0.85 * clamp01(lam * 1.3 + 0.45);
    o += (uG[H_LIMB].xyz - o) * lw;
  }
  float rw = (1.0 - nexp(0.035 / (mu > 0.01 ? mu : 0.01))) * smth(-0.15, 0.3, lam) * 0.9;
  o += (uG[H_RIM].xyz - o) * rw;
  kOut = k;
  return o;
}

// the height at a screen position (raster pixels, a pixel's own middle at x + 0.5), false off the ball
bool heightAtPx(vec2 pc, out float h) {
  float W = uG[H_VIEW].x, H = uG[H_VIEW].y;
  float dx = (pc.x - W / 2.0) / gFocal, dy = -(pc.y - H / 2.0) / gFocal;
  vec3 d = vec3(1.0, dx, dy);
  float a = 1.0 + dx * dx + dy * dy, bq = dot(gOC, d);
  vec3 cx = cross(gOC, d);
  float disc = a - dot(cx, cx);
  h = 0.0;
  if (disc < 0.0) return false;
  float t = gC2 / (-bq + sqrt(disc));
  if (t <= 0.0) return false;
  vec3 nn = normalize(gOC + d * t);
  float sa = sqrt(a), mu = max(0.05, -dot(nn, d) / sa);
  vec3 bv = vec3(dot(nn, gT0), dot(nn, gT1), dot(nn, gT2));
  float kmPx = (t * gR * sa) / (gFocal / gScale) / sqrt(mu);
  h = corner(bv, kmPx, false).hv;
  return true;
}

// aurora.js: the auroras' curtains over a body-fixed direction (card only)
${AURORA_GLSL}
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uBase, P, 0);
  vec3 col = round(base.rgb * 255.0);
  float alpha = round(base.a * 255.0);
  float dep = zDecode(texelFetch(uBaseZ, P, 0));
  vec4 view = uG[H_VIEW], box = uG[H_BOX];
  float W = view.x, H = view.y, F = view.z;
  gFocal = F; gScale = view.w;
  vec4 oc4 = uG[H_OC]; gOC = oc4.xyz; gC2 = oc4.w;
  gT0 = uG[H_T0].xyz; gT1 = uG[H_T1].xyz; gT2 = uG[H_T2].xyz; gLd = uG[H_LD].xyz;
  vec4 geo = uG[H_GEO], fld = uG[H_FLD];
  gR = geo.x; gRelX = geo.y; gNrm = geo.z; gMer = geo.w;
  gKh = fld.x; gK = fld.y; gSeed = int(fld.z); gGp = fld.w;
  gLook = uG[H_LOOK];
  vec4 pal = uG[H_PAL], pol = uG[H_POL];
  gChi0 = pal.x; gISpan = pal.y; gSPol0 = pal.z; gSPol1 = pal.w; gPolN = pol.x; gPolS = pol.y; gKhT = pol.z;
  gNV = int(uG[H_EDGE].w); gNC = int(uG[H_TROUGH].w);
  int nf = int(pol.w), flags = int(uG[H_FLAGS].x);
  vec2 pc = vec2(P);
  bool inBox = !(pc.x < box.x || pc.y < box.y || pc.x > box.z || pc.y > box.w);
  float dx = (pc.x + 0.5 - W / 2.0) / F, dy = -(pc.y + 0.5 - H / 2.0) / F;
  vec3 d = vec3(1.0, dx, dy);
  float a = 1.0 + dx * dx + dy * dy, sa = sqrt(a);
  float bq = dot(gOC, d);
  vec3 cx = cross(gOC, d);
  float q2 = dot(cx, cx), disc = a - q2;
  // (a ray that misses the ball takes the nearest point of its limb, so the label's change across the screen runs on
  // smoothly over the edge: only within three pixels of it)
  float tt = disc >= 0.0 ? gC2 / (-bq + sqrt(disc)) : -bq / a;
  vec3 nn = gOC + d * tt;
  bool onBall = disc >= 0.0 && tt > 0.0;
  bool nearBall = inBox && (onBall || (tt > 0.0 && length(nn) <= 1.0 + (3.0 * tt * sa) / F));
  float chi = 0.0, FP = 1.0, mu = 1.0;
  vec3 bv = vec3(0.0, 0.0, 1.0), nu = vec3(1.0, 0.0, 0.0);
  Cn c;
  if (nearBall) {
    nu = normalize(nn);
    bv = vec3(dot(nu, gT0), dot(nu, gT1), dot(nu, gT2));
    mu = -dot(nu, d) / sa;
    float muc = max(0.05, mu);
    FP = (tt * gR * sa) / F / sqrt(muc);
    c = corner(bv, FP * gScale, true);
    chi = c.chi;
  }
  float gxs = dFdx(chi), gys = dFdy(chi);
  bool hit = false;
  if (inBox && onBall) {
    float iz = 1.0 / (tt * gR * 1000.0);
    if (iz > dep) {
      hit = true;
      float lam = dot(nu, gLd);
      float fw = max(abs(gxs), abs(gys));
      fw = max(fw, FP * 0.25);
      vec3 rgb; float glow, ridge;
      compose(c, bv, fw, abs(gxs) + abs(gys), FP, rgb, glow, ridge);
      // the relief's light: its slope toward the star one grid cell either side, the lee of what stands taller along six taps
      vec2 sdir = vec2(gLd.y, -gLd.z);
      float sl = length(sdir);
      sdir = sl > 0.0 ? sdir / sl : vec2(0.0);
      float cell = gGp * gScale, kmC = (FP * gScale) * gGp, h0 = c.hv;
      // (the two slope taps (q -2, -1) and the six lee taps (q 0..5, while the star is up) in one loop with one call: Direct3D's compiler puts a copy of heightAtPx (27,000 characters) in at
      // every call it sees: docs/engine/d3d-shaders.md. The same points (+-cell is cell * +-1.0) and the same sums in the same order)
      float ha = 0.0, hb = 0.0, occ = 0.0, s1l = sqrt(max(0.0, 1.0 - lam * lam)), tanE = lam / max(0.05, s1l);
      bool oa = false, ob = false;
      for (int qi = 0; qi < 8; qi++) {
        int q = qi - 2;
        if (q >= 0 && !(lam > 0.01)) break;
        float st = q == -2 ? 1.0 : q == -1 ? -1.0 : TAPS[max(q, 0)], hh;
        bool ok = heightAtPx(pc + vec2(0.5) + sdir * (cell * st), hh);
        if (q == -2) { oa = ok; ha = hh; continue; }
        if (q == -1) { ob = ok; hb = hh; continue; }
        if (!ok) break;
        float over = (hh - h0) * 2.5 * 0.5 - st * kmC * tanE;
        if (over > 0.0) { float oc = over / (st * kmC * tanE * 0.6 + 1e-6); if (oc > occ) occ = oc > 1.0 ? 1.0 : oc; }
      }
      float slope = oa && ob ? (ha - hb) / (2.0 * kmC) : oa ? (ha - h0) / kmC : ob ? (h0 - hb) / kmC : 0.0;
      float tilt = clamp(2.5 * slope, -1.2, 1.2);
      float lamR = lam * cos(tilt) + s1l * sin(tilt);
      float rel = clamp((max(0.0, lamR) + 0.04) / (max(0.0, lam) + 0.04), 0.38, 1.5);
      if (lam > 0.01) rel *= 1.0 - 0.7 * occ;
      // (the streaks' little ridges, lit from their own slope toward the star)
      float slopeS = (ridge * (gxs * sdir.x + gys * sdir.y)) / FP, ti = slopeS * 2.5, tl = clamp(ti, -1.0, 1.0);
      float s1 = lam < 1.0 && lam > -1.0 ? sqrt(1.0 - lam * lam) : 0.0, t2 = tl * tl;
      float lamS = lam * (1.0 - t2 * (0.5 - t2 / 24.0)) + s1 * tl * (1.0 - t2 / 6.0);
      float relS = (max(lamS, 0.0) + 0.04) / (max(lam, 0.0) + 0.04);
      relS = clamp(relS, 0.5, 1.6);
      float kLight;
      vec3 lit = shade(rgb, lam, mu, rel * relS, kLight);
      // (the thin haze at the limb, the star behind the world: its grains throw the light on toward the eye, the rim's color added; scatter.js hgRel)
      float cT = dot(gLd, d) / sa;
      if (cT > 0.0) { float ga = 1.0 + G_GIANT_HAZE * G_GIANT_HAZE; lit += uG[H_RIM].xyz * ((1.0 - nexp(0.035 / (mu > 0.01 ? mu : 0.01))) * GIANT_LIMB_K * max(0.0, pow(ga / (ga - 2.0 * G_GIANT_HAZE * cT), 1.5) - 1.0)); }
      // lightning in its storms, a cell lit from inside for a moment
      float flashK = 0.0;
      for (int q = 0; q < MAX_F; q++) {
        if (q >= nf) break;
        vec4 L0 = uG[FLASH_AT + q * 2], L1 = uG[FLASH_AT + q * 2 + 1];
        float dd = 1.0 - dot(bv, L0.xyz);
        if (dd < L0.w) { float e = 1.0 - dd / L0.w; flashK += e * e * L1.x; }
      }
      if (flashK != 0.0) lit += vec3(225.0, 215.0, 255.0) * flashK;
      // what glows of its own, on the night side as on the day
      if ((flags & F_GLOW) != 0 && glow > 0.0) lit += uG[H_GLOWC].xyz * (glow * (0.6 + 0.6 * (1.0 - clamp01(kLight))));
      // the auroras (aurora.js): the curtains over the poles, seen from above, the night side's, the day washing them out; a
      // slant look through them (toward the limb) longer and brighter
      float aur = auroraAt(bv, uG[H_AUR0], uG[H_AUR1], 0.0);
      if (aur > 0.002) {
        float night = 0.06 + 0.94 * smth(0.12, -0.12, lam);
        lit += mix(uG[H_AUR2].xyz, uG[H_AUR3].xyz, 0.3) * (aur * night * 1.8 / max(0.3, mu));
      }
      col = clamp(floor(lit), 0.0, 255.0);
      alpha = 255.0;
      dep = iz;
    }
  }
  if (!hit && inBox && (flags & F_HALO) != 0) {
    // the air: a glow round the limb, lit on the day side
    float tc = -bq / a;
    if (tc > 0.0 && dep < 1.0 / (tc * gR * 1000.0)) {
      float aD = uG[H_AIR].w, hmin = sqrt(max(0.0, q2 / a)) - 1.0;
      if (hmin < aD && hmin > 0.0) {
        vec3 q = gOC + d * tc;
        float lit = clamp(dot(q, gLd) / length(q) + 0.3, 0.0, 1.0);
        float kk = 1.0 - hmin / aD;
        // (forward scatter: the haze's grains turn the star's light on toward the eye when it looks toward the star past the limb; scatter.js fwdBoost)
        float cT = dot(gLd, d) / sa, ga = 1.0 + G_GIANT_HAZE * G_GIANT_HAZE, fb = 1.0 + GIANT_HAZE_K * max(0.0, pow(ga / (ga - 2.0 * G_GIANT_HAZE * cT), 1.5) - 1.0);
        float w = kk * kk * uG[H_AIR2].x * 0.85 * lit * fb;
        if (w > 0.004) { col = clamp(floor(col + uG[H_AIR].xyz * w), 0.0, 255.0); alpha = 255.0; }
      }
    }
  }
  if (!hit && inBox && uG[H_AUR0].w > 0.0) {
    // the auroras over the limb: the curtains' glow where the way passes through their shell (h0 +- hw over the ball), seen
    // edge-on, the foot pink and the top violet (aurora.js)
    float tc = -bq / a;
    if (tc > 0.0 && dep < 1.0 / (tc * gR * 1000.0)) {
      float hmin = (sqrt(max(0.0, q2 / a)) - 1.0) * gR, h0 = uG[H_AUR2].w, hw = uG[H_AUR3].w, z = (hmin - h0) / hw;
      if (z > -2.5 && z < 2.5) {
        vec3 q = gOC + d * tc, qn = normalize(q), qb = vec3(dot(qn, gT0), dot(qn, gT1), dot(qn, gT2));
        float aur = auroraAt(qb, uG[H_AUR0], uG[H_AUR1], 0.0);
        if (aur > 0.002) {
          float night = 0.1 + 0.9 * smth(0.15, -0.15, dot(qn, gLd)), w = aur * night * exp(-z * z) * 3.0;
          col = clamp(floor(col + mix(uG[H_AUR2].xyz, uG[H_AUR3].xyz, clamp01(0.5 + 0.35 * z)) * w), 0.0, 255.0); alpha = 255.0;
        }
      }
    }
  }
  oColor = vec4(col, alpha) / 255.0;
  oDepth = zEncode(dep);
}`;
