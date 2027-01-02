// The post effects on the card (GPU stage 5b): the passes of src/render/post.js (the haze, light shafts, ambient occlusion, depth of
// field, bloom, FXAA, sharpening) and the flight's night vision, each a pass of the shared GPU frame (frame.js: read the newest slot, write
// the next) so a frame with every effect on still needs no readback; the SSAA downsample into a smaller frame of its own; and the film
// look's chromatic fringes, grain and dark corners, drawn from a canvas onto the card's canvas for the page's one drawImage.
//
// Each one follows its processor pass line by line (the same blocks, the same reach in render scale, the same thresholds and curves,
// the same integer luma), so a picture is the same to within a level or two of rounding. Where the processor works on a small copy of
// the picture (bloom, depth of field, shafts, occlusion) the card does too: the copy is a float texture a block of `b` pixels to a
// texel, `b` taken from the render scale as post.js takes it (never a picture size), gathered, blurred and read back up between its four
// nearest texels in the same arithmetic. The world-depth snapshot (what the haze and the depth of field leave alone: the worlds, hazed
// by their own faces) is a copy of the frame's depth made on the card when the worlds are drawn, so the haze no longer reads the frame back.
//
// Float render targets are needed (EXT_color_buffer_float: the frame's 'float' mode, every desktop card); where there are none the frame
// keeps the processor's effects, as before. Importable in Node: nothing runs on load.
import { tickClock } from '../../flight/card-time.js';
import { gpuDevice, gpuMade, onWarm, gpuFeatureOn } from './context.js';
import { UPLOAD_UNIT, GpuFrame } from './frame.js';
import { build, VS } from './compose-gl.js';
import { framePassFs, packOn, packBegin, packEnd } from './frame-pack.js';
import { SEA_SHARE, SHADOW_K } from '../../flight/gpu-fx.js';
import { leftoverShaders } from './leftovers-glsl.js';
import { cardPictureOf } from './card-picture.js';
import { TONE, shoulderS, shoulderSlope1 } from '../tone.js';
import { bloomHdrOptions } from '../picture-fx.js';
import { EYE } from '../hdr-look.js';
import { sizedPair, dropPair } from './size-pair.js';
import { fitDevice } from './device-canvas.js';

/** The texture units a post pass reads from: the frame's color and depth, the depth snapshot, a small copy, another small copy. */
export const PU = { c: 0, z: 1, s: 7, a: 8, b: 9 };
/** The most clouds a neutron star's jets can have on the card (the processor draws 2 x 46). */
export const JET_MAX = 128;

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
uniform sampler2D uBase;
uniform sampler2D uBaseZ;
uniform sampler2D uSnap;
uniform sampler2D uA;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
ivec3 bytesAt(ivec2 p) { return ivec3(floor(texelFetch(uBase, p, 0).rgb * 255.0 + 0.5)); }
int lumaOf(ivec3 c) { return (c.r * 77 + c.g * 150 + c.b * 29) >> 8; }
// where a pixel falls in a copy b times smaller: its two nearest texels and how far between (post.js upTables)
void upAxis(int x, int b, int ln, out int i0, out int i1, out float a) {
  float f = max(0.0, (float(x) + 0.5) / float(b) - 0.5);
  int c0 = min(ln - 1, int(f));
  i0 = c0; i1 = min(ln - 1, c0 + 1); a = min(1.0, f - float(c0));
}
`;
const PRE = `
  ivec2 P = ivec2(gl_FragCoord.xy);
  ivec2 N = textureSize(uBase, 0);
  vec4 base = texelFetch(uBase, P, 0);
  float bz = zDecode(texelFetch(uBaseZ, P, 0));
`;
/** The frame pass's last lines: the color in 0..255 (stored by the card's own rounding; no upper clamp: a byte frame clamps at 255 by itself, a float one keeps what is brighter), alpha and depth as they were. */
const OUT = (c) => `oColor = vec4(max(${c}, 0.0) / 255.0, base.a);
  oDepth = zEncode(bz);`;
/** A small pass writes one float texel a cell. */
const SHEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
uniform sampler2D uBase;
uniform sampler2D uBaseZ;
uniform sampler2D uSnap;
uniform sampler2D uA;
out vec4 o;
ivec3 bytesAt(ivec2 p) { return ivec3(floor(texelFetch(uBase, p, 0).rgb * 255.0 + 0.5)); }
int lumaOf(ivec3 c) { return (c.r * 77 + c.g * 150 + c.b * 29) >> 8; }
`;

/** The frame passes (the whole picture each: color and depth in, color and depth out). */
export const FRAME_FS = {
  // post.js fogPass: toward the haze's color by how far, along t^power; the sky and what the snapshot says is the worlds' left alone
  fog: `${HEAD}
uniform vec3 uCol;
uniform vec4 uF; // near, span, max, power
uniform int uKeep;
void main() {${PRE}
  vec3 c = base.rgb * 255.0;
  if (bz > 0.0 && !(uKeep == 1 && bz == zDecode(texelFetch(uSnap, P, 0)))) {
    float t = (1.0 / bz - uF.x) / uF.y;
    if (t > 0.0) {
      float i = t >= 1.0 ? 256.0 : floor(t * 256.0);
      float f = i > 0.0 ? uF.z * pow(i / 256.0, uF.w) : 0.0;
      c += (uCol - c) * f;
    }
  }
  ${OUT('c')}
}`,
  // post.js shaftsPass, last step: the smeared light (a small copy) read up between its four nearest texels and added in the star's color
  shaftsUp: `${HEAD}
uniform ivec3 uG; // b, lw, lh
uniform vec3 uCol; // the star's color times k times 2.2
void main() {${PRE}
  int x0, x1, y0, y1; float ax, ay;
  upAxis(P.x, uG.x, uG.y, x0, x1, ax); upAxis(P.y, uG.x, uG.z, y0, y1, ay);
  float s00 = texelFetch(uA, ivec2(x0, y0), 0).r, s10 = texelFetch(uA, ivec2(x1, y0), 0).r, s01 = texelFetch(uA, ivec2(x0, y1), 0).r, s11 = texelFetch(uA, ivec2(x1, y1), 0).r;
  float top = s00 + (s10 - s00) * ax, bot = s01 + (s11 - s01) * ax, v = top + (bot - top) * ay;
  vec3 c = base.rgb * 255.0;
  if (v >= 0.002) c += uCol * v;
  ${OUT('c')}
}`,
  // post.js dofPass, last step: toward the blurred copy by how far from the focus, the sky the most
  dofUp: `${HEAD}
uniform ivec3 uG; // b, lw, lh
uniform vec4 uD; // 1/focus, near, full, max
uniform ivec3 uFl; // sky, keep, log
void main() {${PRE}
  vec3 c = base.rgb * 255.0;
  bool skip = (bz <= 0.0 && uFl.x == 0) || (uFl.y == 1 && bz == zDecode(texelFetch(uSnap, P, 0)));
  if (!skip) {
    float r = bz <= 0.0 ? 1e30 : bz < uD.x ? uD.x / bz : bz / uD.x;
    if (r > uD.y) {
      float k = r >= uD.z ? uD.w : uD.w * (uFl.z == 1 ? log(r / uD.y) / log(uD.z / uD.y) : (r - uD.y) / (uD.z - uD.y));
      int x0, x1, y0, y1; float ax, ay;
      upAxis(P.x, uG.x, uG.y, x0, x1, ax); upAxis(P.y, uG.x, uG.z, y0, y1, ay);
      vec3 L = texelFetch(uA, ivec2(x0, y0), 0).rgb * ((1.0 - ax) * (1.0 - ay)) + texelFetch(uA, ivec2(x1, y0), 0).rgb * (ax * (1.0 - ay))
             + texelFetch(uA, ivec2(x0, y1), 0).rgb * ((1.0 - ax) * ay) + texelFetch(uA, ivec2(x1, y1), 0).rgb * (ax * ay);
      c += (L - c) * k;
    }
  }
  ${OUT('c')}
}`,
  // post.js aoPass, last step: the smoothed occlusion of the picture's own grid, darkening what's solid
  aoUp: `${HEAD}
uniform ivec3 uG; // s, aw, ah
uniform float uK;
void main() {${PRE}
  vec3 c = base.rgb * 255.0;
  if (bz > 0.0) {
    float a = texelFetch(uA, ivec2(P.x / uG.x, P.y / uG.x), 0).r;
    if (a > 0.001) c *= 1.0 - uK * a;
  }
  ${OUT('c')}
}`,
  // post.js bloomPass, last step: the blurred bright part read up between its four nearest texels and added, k strong
  bloomUp: `${HEAD}
uniform ivec3 uG; // b, lw, lh
uniform float uK;
float E(ivec2 q) { vec3 v = texelFetch(uA, q, 0).rgb; return v.r + v.g + v.b; }
void main() {${PRE}
  int x0, x1, y0, y1; float ax, ay;
  upAxis(P.x, uG.x, uG.y, x0, x1, ax); upAxis(P.y, uG.x, uG.z, y0, y1, ay);
  vec3 c = base.rgb * 255.0;
  if (E(ivec2(x0, y0)) + E(ivec2(x1, y0)) + E(ivec2(x0, y1)) + E(ivec2(x1, y1)) >= 0.02) {
    c += texelFetch(uA, ivec2(x0, y0), 0).rgb * ((1.0 - ax) * (1.0 - ay) * uK) + texelFetch(uA, ivec2(x1, y0), 0).rgb * (ax * (1.0 - ay) * uK)
       + texelFetch(uA, ivec2(x0, y1), 0).rgb * ((1.0 - ax) * ay * uK) + texelFetch(uA, ivec2(x1, y1), 0).rgb * (ax * ay * uK);
  }
  ${OUT('c')}
}`,
  // post.js fxaaPass: FXAA's way, the same search along the edge, on the colors as they were (this slot's read)
  fxaa: `${HEAD}
int LU(ivec2 p) { return lumaOf(bytesAt(clamp(p, ivec2(0), textureSize(uBase, 0) - 1))); }
void main() {${PRE}
  vec3 outc = base.rgb * 255.0;
  if (P.x >= 1 && P.y >= 1 && P.x < N.x - 1 && P.y < N.y - 1) {
    int lM = LU(P), lN = LU(P + ivec2(0, -1)), lS = LU(P + ivec2(0, 1)), lE = LU(P + ivec2(1, 0)), lW = LU(P + ivec2(-1, 0));
    int hi = max(max(max(lM, lN), max(lS, lE)), lW), lo = min(min(min(lM, lN), min(lS, lE)), lW);
    int range = hi - lo;
    if (!(range < 12 || float(range) < float(hi) * 0.125)) {
      int lNW = LU(P + ivec2(-1, -1)), lNE = LU(P + ivec2(1, -1)), lSW = LU(P + ivec2(-1, 1)), lSE = LU(P + ivec2(1, 1));
      int horz = abs(lNW + lNE - 2 * lN) + 2 * abs(lW + lE - 2 * lM) + abs(lSW + lSE - 2 * lS);
      int vert = abs(lNW + lSW - 2 * lW) + 2 * abs(lN + lS - 2 * lM) + abs(lNE + lSE - 2 * lE);
      bool isH = horz >= vert;
      int l1 = isH ? lN : lW, l2 = isH ? lS : lE, g1 = abs(l1 - lM), g2 = abs(l2 - lM);
      int side = g1 >= g2 ? -1 : 1;
      int lSide = side < 0 ? l1 : l2;
      float grad = float(max(g1, g2)) / 4.0, avg = float(lM + lSide) / 2.0;
      ivec2 along = isH ? ivec2(1, 0) : ivec2(0, 1), across = isH ? ivec2(0, side) : ivec2(side, 0);
      int room0 = isH ? P.x : P.y, room1 = isH ? N.x - 1 - P.x : N.y - 1 - P.y;
      int lim0 = min(8, room0), lim1 = min(8, room1);
      int dn = 1, dp = 1;
      ivec2 q = P - along;
      float en = float(LU(q) + LU(q + across)) / 2.0 - avg;
      for (int i = 0; i < 8; i++) { if (!(dn < lim0 && abs(en) < grad)) break; dn++; q -= along; en = float(LU(q) + LU(q + across)) / 2.0 - avg; }
      q = P + along;
      float ep = float(LU(q) + LU(q + across)) / 2.0 - avg;
      for (int i = 0; i < 8; i++) { if (!(dp < lim1 && abs(ep) < grad)) break; dp++; q += along; ep = float(LU(q) + LU(q + across)) / 2.0 - avg; }
      bool nearer = dn < dp;
      int dist = nearer ? dn : dp, span = dn + dp;
      float endD = nearer ? en : ep;
      bool smaller = float(lM) - avg < 0.0;
      float off = ((endD < 0.0) != smaller) ? 0.5 - float(dist) / float(span) : 0.0;
      float sub = clamp(abs(float(2 * (lN + lS + lE + lW) + lNW + lNE + lSW + lSE) / 12.0 - float(lM)) / float(range), 0.0, 1.0);
      float subOff = sub * sub * (3.0 - 2.0 * sub) * sub * 0.75;
      if (subOff > off) off = subOff;
      if (off > 0.01) {
        vec3 nb = floor(texelFetch(uBase, P + across, 0).rgb * 255.0 + 0.5);
        outc = outc + (nb - outc) * off;
      }
    }
  }
  vec4 b0 = base;
  oColor = vec4(clamp(outc, 0.0, 255.0) / 255.0, b0.a);
  oDepth = zEncode(bz);
}`,
  // post.js sharpenPass: contrast-adaptive, each pixel pushed from its four neighbors' mean, less where the contrast is high
  sharpen: `${HEAD}
uniform float uPeak;
void main() {${PRE}
  vec3 c = base.rgb * 255.0;
  if (P.x >= 1 && P.y >= 1 && P.x < N.x - 1 && P.y < N.y - 1) {
    vec3 n = floor(texelFetch(uBase, P + ivec2(0, -1), 0).rgb * 255.0 + 0.5), s = floor(texelFetch(uBase, P + ivec2(0, 1), 0).rgb * 255.0 + 0.5);
    vec3 e = floor(texelFetch(uBase, P + ivec2(1, 0), 0).rgb * 255.0 + 0.5), w = floor(texelFetch(uBase, P + ivec2(-1, 0), 0).rgb * 255.0 + 0.5);
    float g = c.g, mn = min(min(min(g, n.g), min(s.g, e.g)), w.g), mx = max(max(max(g, n.g), max(s.g, e.g)), w.g);
    if (mx != mn) {
      float amp = sqrt(clamp(min(mn, 255.0 - mx) / mx, 0.0, 1.0)), wt = amp * uPeak;
      if (wt <= -0.001) c = (c + wt * (n + s + e + w)) * (1.0 / (1.0 + 4.0 * wt));
    }
  }
  ${OUT('c')}
}`,
  // the flight's night vision (render.js nightVision): what little light there is, amplified into green, with a grain, and every depth edge bright
  nightVision: `${HEAD}
uniform int uFrame;
float hash3(int x, int y, int s) {
  uint h = uint(x) * 374761393u + uint(y) * 668265263u + uint(s) * 2147483647u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return float(h ^ (h >> 16u)) / 4294967296.0;
}
void main() {${PRE}
  vec3 c0 = base.rgb * 255.0;
  float lum = min(255.0, floor(c0.r * 0.3 + c0.g * 0.59 + c0.b * 0.11 + 0.5));
  float amp = 1.0 - exp(-sqrt(lum / 255.0) * 5.5);
  float a = amp * 0.88 + (bz > 0.0 ? 0.12 : 0.02) + (hash3(P.y * N.x + P.x, uFrame, 77) - 0.5) * 0.06;
  float izx = P.x + 1 < N.x ? zDecode(texelFetch(uBaseZ, P + ivec2(1, 0), 0)) : bz, izy = P.y + 1 < N.y ? zDecode(texelFetch(uBaseZ, P + ivec2(0, 1), 0)) : bz;
  float big = max(bz, max(izx, izy));
  if (big > 0.0 && (abs(izx - bz) > big * 0.12 || abs(izy - bz) > big * 0.12)) a = max(a, 0.78);
  a = clamp(a, 0.0, 1.0);
  vec3 c = vec3(12.0 + 170.0 * a * a, 30.0 + 225.0 * a, 14.0 + 150.0 * a * a);
  ${OUT('c')}
}`,
};

// ───────── the float frame (frame.js colorMode 'hdr'): bloom over half floats, and the tone pass that ends the float frame ─────────
/** A frame's stored value made safe: nothing negative, no NaN (a byte frame stored neither). */
const CLEAN = `vec3 clean(vec3 s) { return mix(max(s, vec3(0.0)), vec3(0.0), isnan(s)); }`;
FRAME_FS.bloomUpHdr = `${HEAD}
uniform ivec3 uG; // b, lw, lh
uniform float uK;
${CLEAN}
float E(ivec2 q) { vec3 v = texelFetch(uA, q, 0).rgb; return v.r + v.g + v.b; }
void main() {${PRE}
  int x0, x1, y0, y1; float ax, ay;
  upAxis(P.x, uG.x, uG.y, x0, x1, ax); upAxis(P.y, uG.x, uG.z, y0, y1, ay);
  vec3 c = base.rgb * 255.0;
  if (E(ivec2(x0, y0)) + E(ivec2(x1, y0)) + E(ivec2(x0, y1)) + E(ivec2(x1, y1)) >= 1e-4) {
    vec3 L = texelFetch(uA, ivec2(x0, y0), 0).rgb * ((1.0 - ax) * (1.0 - ay)) + texelFetch(uA, ivec2(x1, y0), 0).rgb * (ax * (1.0 - ay))
           + texelFetch(uA, ivec2(x0, y1), 0).rgb * ((1.0 - ax) * ay) + texelFetch(uA, ivec2(x1, y1), 0).rgb * (ax * ay);
    // (added to the encoded values as the byte bloom adds (added as linear light, 1% of white lifts black by 31 levels and every star sat in a gray veil), and as there never past white:
    // only a source's own light, not the glow round it, reaches the tone curve's tail)
    c = min(c + L * (255.0 * uK), max(c, vec3(255.0)));
  }
  ${OUT('c')}
}`;
/** The boundary: the float frame's picture through exposure and the tone curve (tone.js toneLinear) into a byte one, with a fixed half-level ordered dither where no palette follows. */
const BOUNDARY_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
uniform sampler2D uBase;
uniform sampler2D uBaseZ;
uniform vec4 uT; // exposure, highlight desaturation, 1: the curve (0: a plain clamp), 1: dither
uniform sampler2D uGl;  // the glare at the copy's size (hdr-look.js; glareUp's level 0)
uniform sampler2D uEye; // the eye: 1 x 1, its exposure in r (eyeAdapt)
uniform vec4 uGs; // the glare's strength (0: none), the render scale (the picture's own pixel), the copy's block b, 1: the eye's exposure taken
uniform ivec2 uGn; // the glare copy's size
uniform sampler2D uGx;  // the glare's cross at the picture's own pixels (0 strength: none)
uniform vec4 uGc; // the cross's strength, its block (the picture's pixel in the frame's), its copy's size
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
const float KNEE = ${TONE.knee.toFixed(4)};
const float WHITE = ${TONE.white.toFixed(4)};
const float SH = ${shoulderS().toFixed(6)};
const float SLOPE1 = ${shoulderSlope1().toFixed(6)};
const vec3 LW = vec3(${TONE.luma.join(', ')});
${CLEAN}
float shoulder(float x) {
  if (x <= KNEE) return x;
  if (x <= 1.0) { float t = (x - KNEE) / (1.0 - KNEE); return KNEE + (WHITE - KNEE) * ((1.0 + SH) * t) / (1.0 + SH * t); }
  return 1.0 - (1.0 - WHITE) * exp(-SLOPE1 * (x - 1.0) / (1.0 - WHITE));
}
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uBase, P, 0);
  vec3 s = clean(base.rgb), v;
  if (uGs.x > 0.0) {
    // the glare, read at the middle of the game's own 320 x 180 pixel this one is in (so it steps as the picture's pixels do), between its copy's four nearest texels, and added
    // as the float frame's bloom adds (to the encoded values, never past white by itself: only a source's own light reaches the curve's tail)
    vec2 f = max((floor(vec2(P) / uGs.y) + 0.5) * uGs.y / uGs.z - 0.5, vec2(0.0));
    ivec2 i0 = min(ivec2(f), uGn - 1), i1 = min(i0 + 1, uGn - 1);
    vec2 a = min(f - vec2(i0), vec2(1.0));
    vec3 G = mix(mix(texelFetch(uGl, i0, 0).rgb, texelFetch(uGl, ivec2(i1.x, i0.y), 0).rgb, a.x), mix(texelFetch(uGl, ivec2(i0.x, i1.y), 0).rgb, texelFetch(uGl, i1, 0).rgb, a.x), a.y);
    if (uGc.x > 0.0) G += texelFetch(uGx, min(ivec2(vec2(P) / uGc.y), ivec2(uGc.zw) - 1), 0).rgb * uGc.x;
    s = min(s + clean(G) * uGs.x, max(s, vec3(1.0)));
  }
  if (uT.z > 0.5) {
    float ex = uT.x * (uGs.w > 0.5 ? clamp(texelFetch(uEye, ivec2(0), 0).r, ${EYE.eMin.toFixed(3)}, ${EYE.eMax.toFixed(3)}) : 1.0);
    vec3 l = min(pow(s, vec3(2.2)), vec3(64.0)) * ex;
    vec3 y = vec3(shoulder(l.r), shoulder(l.g), shoulder(l.b));
    float h = smoothstep(${TONE.shoulder.map((x) => x.toFixed(2)).join(', ')}, max(max(y.r, y.g), y.b)) * uT.y;
    y = mix(y, vec3(dot(y, LW)), h);
    v = pow(clamp(y, 0.0, 1.0), vec3(1.0 / 2.2)) * 255.0;
  } else v = min(s, vec3(1.0)) * 255.0;
  float d = 0.5;
  if (uT.w > 0.5) {
    int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5); // (the 4 x 4 order the palette's dither uses: fixed to the screen, never moving)
    d = (float(m[(P.x & 3) + (P.y & 3) * 4]) + 0.5) / 16.0;
  }
  oColor = vec4(min(floor(v + d), 255.0) / 255.0, clamp(base.a, 0.0, 1.0));
  oDepth = zEncode(zDecode(texelFetch(uBaseZ, P, 0)));
}`;

/** The small passes (one float texel a cell of a copy b times smaller than the picture). */
export const SMALL_FS = {
  // shaftsPass, first step: the sky's brightness (and the star's: nothing nearer than it in front) in each block, weighted by its falloff from the star
  shaftsGather: `${SHEAD}
uniform ivec2 uB; // b, 0
uniform vec4 uS; // the star in cells (x, y), the reach in cells, the nearest depth that still lets its light through
uniform float uCnt;
void main() {
  ivec2 g = ivec2(gl_FragCoord.xy), N = textureSize(uBase, 0);
  float d2 = (pow(float(g.x) - uS.x, 2.0) + pow(float(g.y) - uS.y, 2.0)) / (uS.z * uS.z);
  float f = d2 > 4.0 ? 0.0 : exp(-d2 * 1.5) * uCnt, M = 0.0;
  if (f > 0.0) {
    ivec2 lo = g * uB.x, hi = min(lo + uB.x, N);
    for (int y = lo.y; y < hi.y; y++) for (int x = lo.x; x < hi.x; x++) {
      ivec2 p = ivec2(x, y);
      if (zDecode(texelFetch(uBaseZ, p, 0)) > uS.w) continue;
      int l = lumaOf(bytesAt(p));
      if (l > 0) M += float(l) * f;
    }
  }
  o = vec4(M, 0.0, 0.0, 1.0);
}`,
  // shaftsPass, second step: toward the star, 20 steps, most of the way there but never farther than its reach
  shaftsSmear: `${SHEAD}
uniform ivec2 uLn;
uniform vec3 uS; // the star in cells, the reach
void main() {
  ivec2 g = ivec2(gl_FragCoord.xy);
  vec2 e = uS.xy - vec2(g);
  float d = length(e); if (d == 0.0) d = 1.0;
  float L = min(d * 0.9, uS.z);
  vec2 st = (e / d) * (L / 20.0), p = vec2(g) + 0.5;
  float acc = 0.0, wgt = 1.0;
  for (int i = 0; i < 20; i++) {
    ivec2 q = ivec2(p);
    if (q.x >= 0 && q.y >= 0 && q.x < uLn.x && q.y < uLn.y) acc += texelFetch(uA, q, 0).r * wgt;
    wgt *= 0.94; p += st;
  }
  o = vec4(acc / 20.0, 0.0, 0.0, 1.0);
}`,
  // the float frame's bloom, first step: the threshold is given as LINEAR light (picture-fx.js: the byte threshold's own, (threshold / 255) ^ 2.2) and each pixel's clipped color is
  // measured as the byte bloom measures it (its integer luma, the same square curve above the threshold), so a picture with nothing over white glows exactly as it did; what is
  // brighter than white adds a share of its excess
  bloomGatherHdr: `${SHEAD}
uniform ivec2 uB; // b, 0
uniform vec2 uT; // the threshold (linear light), the share of the light over white
void main() {
  ivec2 g = ivec2(gl_FragCoord.xy), N = textureSize(uBase, 0);
  float thr = floor(pow(uT.x, 1.0 / 2.2) * 255.0 + 0.5), span = 1.0 / (255.0 - thr);
  vec3 L = vec3(0.0);
  ivec2 lo = g * uB.x, hi = min(lo + uB.x, N);
  for (int y = lo.y; y < hi.y; y++) for (int x = lo.x; x < hi.x; x++) {
    vec3 s = texelFetch(uBase, ivec2(x, y), 0).rgb;
    if (any(isnan(s))) continue;
    s = clamp(s, vec3(0.0), vec3(6.6));
    vec3 w = min(s, vec3(1.0));
    float l = float(lumaOf(ivec3(floor(w * 255.0 + 0.5))));
    if (l <= thr) continue;
    float u = (l - thr) * span;
    L = max(L, w * (u * u) + (s - w) * uT.y);
  }
  o = vec4(L, 1.0);
}`,
  // bloomPass, first step: each block keeps its brightest bright part, squared
  bloomGather: `${SHEAD}
uniform ivec2 uB; // b, threshold
void main() {
  ivec2 g = ivec2(gl_FragCoord.xy), N = textureSize(uBase, 0);
  float span = 1.0 / float(255 - uB.y);
  vec3 L = vec3(0.0);
  ivec2 lo = g * uB.x, hi = min(lo + uB.x, N);
  for (int y = lo.y; y < hi.y; y++) for (int x = lo.x; x < hi.x; x++) {
    ivec3 c = bytesAt(ivec2(x, y));
    int l = lumaOf(c);
    if (l <= uB.y) continue;
    float u = float(l - uB.y) * span, s = u * u;
    L = max(L, vec3(c) * s);
  }
  o = vec4(L, 1.0);
}`,
  // dofPass, first step: the picture averaged into blocks (those at the edges smaller)
  dofShrink: `${SHEAD}
uniform ivec2 uB;
void main() {
  ivec2 g = ivec2(gl_FragCoord.xy), N = textureSize(uBase, 0);
  ivec2 lo = g * uB.x, hi = min(lo + uB.x, N);
  vec3 s = vec3(0.0);
  for (int y = lo.y; y < hi.y; y++) for (int x = lo.x; x < hi.x; x++) s += vec3(bytesAt(ivec2(x, y)));
  o = vec4(s * (1.0 / float((hi.x - lo.x) * (hi.y - lo.y))), 1.0);
}`,
  // post.js blur: a box blur of radius r along one axis of a small copy, the edges held
  blur: `${SHEAD}
uniform ivec4 uBl; // the step (1, 0) or (0, 1), the radius, 0
uniform ivec2 uLn;
void main() {
  ivec2 g = ivec2(gl_FragCoord.xy);
  vec3 s = vec3(0.0);
  for (int d = -4; d <= 4; d++) {
    if (d < -uBl.z || d > uBl.z) continue;
    ivec2 q = clamp(g + uBl.xy * d, ivec2(0), uLn - 1);
    s += texelFetch(uA, q, 0).rgb;
  }
  o = vec4(s * (1.0 / float(2 * uBl.z + 1)), 1.0);
}`,
  // aoPass, first step: the crease measure for each cell of the picture's own grid, from the depth alone
  aoGrid: `${SHEAD}
uniform ivec2 uS; // the cell's size in pixels, 0
uniform vec3 uA3; // focal, radius, k (unused here)
void main() {
  ivec2 g = ivec2(gl_FragCoord.xy), N = textureSize(uBase, 0);
  int s = uS.x;
  int x = min(N.x - 1, g.x * s + (s >> 1)), y = min(N.y - 1, g.y * s + (s >> 1));
  float iz = zDecode(texelFetch(uBaseZ, ivec2(x, y), 0)), occ = 0.0;
  if (iz > 0.0) {
    float rMin = 1.5 * float(s), rMax = 9.0 * float(s);
    float r = clamp(uA3.x * uA3.y * iz, rMin, rMax);
    float nearZ = iz * 1.6, inv = 1.0 / (2.0 * iz);
    for (int j = 0; j < 4; j++) {
      vec2 dir = j == 0 ? vec2(1.0, 0.0) : j == 1 ? vec2(0.0, 1.0) : j == 2 ? vec2(0.7071, 0.7071) : vec2(0.7071, -0.7071);
      ivec2 o2 = ivec2(floor(dir * r + 0.5));
      if (x - o2.x < 0 || x + o2.x < 0 || x - o2.x >= N.x || x + o2.x >= N.x || y - o2.y < 0 || y + o2.y < 0 || y - o2.y >= N.y || y + o2.y >= N.y) continue;
      float za = zDecode(texelFetch(uBaseZ, ivec2(x + o2.x, y + o2.y), 0)), zb = zDecode(texelFetch(uBaseZ, ivec2(x - o2.x, y - o2.y), 0));
      if (za <= 0.0 || zb <= 0.0 || za > nearZ || zb > nearZ) continue;
      float e = (za + zb) * inv - 1.004;
      if (e > 0.0) occ += e > 1.0 / 9.0 ? 1.0 : e * 9.0;
    }
    occ *= 0.25;
  }
  o = vec4(occ, 0.0, 0.0, 1.0);
}`,
  // aoPass, second step: a 3 x 3 average on the grid (the edge cells over the cells they have)
  aoSmooth: `${SHEAD}
uniform ivec2 uLn;
void main() {
  ivec2 g = ivec2(gl_FragCoord.xy);
  float sum = 0.0, c = 0.0;
  for (int yy = g.y - 1; yy <= g.y + 1; yy++) for (int xx = g.x - 1; xx <= g.x + 1; xx++) {
    if (xx >= 0 && yy >= 0 && xx < uLn.x && yy < uLn.y) { sum += texelFetch(uA, ivec2(xx, yy), 0).r; c += 1.0; }
  }
  o = vec4(sum / c, 0.0, 0.0, 1.0);
}`,
};

/** A ship's cast shadow (render.js shadowCasts): its triangles drawn into a mask wherever the frame's depth is the ground's there (post.js's fillShadow's test). */
const SHADOW_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aP; // x, y (the picture's pixels), 1/z
uniform vec2 uSize;
out float vIz;
void main() {
  gl_Position = vec4(aP.x / uSize.x * 2.0 - 1.0, aP.y / uSize.y * 2.0 - 1.0, 0.0, 1.0);
  vIz = aP.z;
}`;
const SHADOW_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
uniform sampler2D uBaseZ;
in float vIz;
out vec4 o;
void main() {
  float dz = zDecode(texelFetch(uBaseZ, ivec2(gl_FragCoord.xy), 0));
  float zs = 1.0 / vIz, zp = dz > 0.0 ? 1.0 / dz : 1e30;
  if (abs(zp - zs) > 0.6 + zs * 0.025) discard; // (not the ground it falls on: the ship itself, something nearer, the sky)
  o = vec4(1.0);
}`;
/** The shadow's darkening: the mask's pixels (floor, as the processor's pack truncates) by d. */
FRAME_FS.shadowDarken = `${HEAD}
uniform float uD;
void main() {${PRE}
  vec3 c = base.rgb * 255.0;
  if (texelFetch(uA, P, 0).r > 0.5) c = floor(c * uD);
  ${OUT('c')}
}`;

/** Ship shadows, four to a mask (a channel each): the casts' triangles where the frame's depth is the ground's (or the water's: a wider tolerance). */
const SHADOWN_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
uniform sampler2D uBaseZ;
uniform float uTol;
in float vIz;
out vec4 o;
void main() {
  float dz = zDecode(texelFetch(uBaseZ, ivec2(gl_FragCoord.xy), 0));
  float zs = 1.0 / vIz, zp = dz > 0.0 ? 1.0 / dz : 1e30;
  if (abs(zp - zs) > 0.6 + zs * uTol) discard;
  o = vec4(1.0);
}`;
/** The masks' darkening: each channel's cast by its own factor, one after the other as the processor does (where two fall, twice). uMode 1: the soft edge on the water, a sum over the window / its area. */
FRAME_FS.shadowDarken4 = `${HEAD}
uniform vec4 uD;
uniform float uArea;
void main() {${PRE}
  vec3 c = base.rgb * 255.0;
  vec4 m = texelFetch(uA, P, 0);
  for (int i = 0; i < 4; i++) {
    float v = i == 0 ? m.r : i == 1 ? m.g : i == 2 ? m.b : m.a;
    float d = uD[i];
    if (uArea > 0.0) { float cov = v / uArea; if (cov > 0.0) c = floor(c * (1.0 - (1.0 - d) * cov)); }
    else if (v > 0.5) c = floor(c * d);
  }
  ${OUT('c')}
}`;
SMALL_FS.boxSum = `${SHEAD}
uniform ivec4 uBx; // dx, dy, r, 0
uniform ivec2 uLn;
void main() {
  ivec2 g = ivec2(gl_FragCoord.xy);
  vec4 s = vec4(0.0);
  for (int k = -16; k <= 16; k++) {
    if (k < -uBx.z || k > uBx.z) continue;
    ivec2 q = g + ivec2(k * uBx.x, k * uBx.y);
    if (q.x >= 0 && q.y >= 0 && q.x < uLn.x && q.y < uLn.y) s += texelFetch(uA, q, 0);
  }
  o = s;
}`;

// ───────── the motion blur (app.js motionBlur): the last frame's picture laid over this one, fading; a cut (the picture's 8 x 8 likeness changed a lot) lets go of it ─────────
/** The picture's 8 x 8 likeness: the average of each eighth of it (sampled 16 x 16 times a cell, whatever the picture's size). */
SMALL_FS.mbSig = `${SHEAD}
void main() {
  ivec2 g = ivec2(gl_FragCoord.xy);
  vec2 N = vec2(textureSize(uBase, 0)), a = vec2(g) * N / 8.0, ext = N / 8.0;
  vec3 s = vec3(0.0);
  for (int j = 0; j < 16; j++) for (int i = 0; i < 16; i++) s += vec3(bytesAt(ivec2(a + (vec2(i, j) + 0.5) * ext / 16.0)));
  o = vec4(s / 256.0, 1.0);
}`;
/** How far this frame's likeness is from the last's: the sum of the differences, a share of 192 (64 cells, three channels), in the one texel. */
SMALL_FS.mbDiff = `${SHEAD}
uniform sampler2D uPrev;
void main() {
  float d = 0.0;
  for (int y = 0; y < 8; y++) for (int x = 0; x < 8; x++) d += dot(abs(texelFetch(uA, ivec2(x, y), 0).rgb - texelFetch(uPrev, ivec2(x, y), 0).rgb), vec3(1.0));
  o = vec4(d / 192.0, 0.0, 0.0, 1.0);
}`;
FRAME_FS.mbBlend = `${HEAD}
uniform sampler2D uPrev;
uniform vec2 uMb; // the share of the last picture that stays, whether there is one
void main() {${PRE}
  vec3 c = base.rgb * 255.0;
  float cut = texelFetch(uA, ivec2(0), 0).r > 28.0 ? 1.0 : 0.0, a = uMb.y > 0.5 ? uMb.x * (1.0 - cut) : 0.0;
  c += (floor(texelFetch(uPrev, P, 0).rgb * 255.0 + 0.5) - c) * a;
  ${OUT('c')}
}`;

/** SSAA's downsample: the finer frame averaged over each pixel's footprint (area weights: exact for a whole ratio and a fractional one), into the render scale's frame. */
const SSAA_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
uniform sampler2D uBase;
uniform ivec2 uDst;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy), S = textureSize(uBase, 0);
  vec2 ratio = vec2(S) / vec2(uDst), a = vec2(P) * ratio, b = a + ratio;
  vec4 sum = vec4(0.0);
  float tot = 0.0;
  for (int y = int(floor(a.y)); y < int(ceil(b.y)) && y < S.y; y++) {
    float wy = min(float(y + 1), b.y) - max(float(y), a.y);
    for (int x = int(floor(a.x)); x < int(ceil(b.x)) && x < S.x; x++) {
      float w = wy * (min(float(x + 1), b.x) - max(float(x), a.x));
      sum += texelFetch(uBase, ivec2(x, y), 0) * w; tot += w;
    }
  }
  // (the average of whole levels, truncated to a level: the browser's own drawImage average (Skia's software scaler, the processor's way) drops the fraction, and a pixel's value is never left to the card's rounding of a tie)
  vec4 avg = sum / tot;
  oColor = vec4(floor(avg.rgb * 255.0 + 1e-3) / 255.0, avg.a);
  oDepth = zEncode(0.0);
}`;

/** The film look: the picture (a canvas's pixels) split into its three channels a little off one another, a grain, the darker corners; at film.js's own sizes. */
const FILM_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uSrc;
uniform ivec2 uMid;      // the look's own size (film.js: half the screen's, or the picture's if bigger)
uniform vec4 uP;         // ca, grain, vignette, 0 (0: that part is off, its work skipped)
uniform ivec2 uMode;     // 0 nearest, 1 smooth, 2 sharp (the whole-number step); the sharp step's n
uniform vec4 uNoise;     // frame, offset x, offset y, constant (>= 0: no randomness, for tests)
out vec4 oColor;
vec3 texel(ivec2 q) { return texelFetch(uSrc, clamp(q, ivec2(0), textureSize(uSrc, 0) - 1), 0).rgb; }
// the picture at u, v (0..1 across it) by the canvas's way of scaling: nearest, bilinear, or bilinear over a whole-number nearest step
vec3 pic(vec2 uv) {
  ivec2 S = textureSize(uSrc, 0);
  if (uMode.x == 0) return texel(ivec2(floor(uv * vec2(S))));
  if (uMode.x == 1) {
    vec2 q = uv * vec2(S) - 0.5, f = fract(q);
    ivec2 i = ivec2(floor(q));
    return mix(mix(texel(i), texel(i + ivec2(1, 0)), f.x), mix(texel(i + ivec2(0, 1)), texel(i + ivec2(1, 1)), f.x), f.y);
  }
  float n = float(uMode.y);
  vec2 q = uv * vec2(S) * n - 0.5, f = fract(q);
  ivec2 i = ivec2(floor(q)), lim = S * uMode.y - 1;
  ivec2 a = clamp(i, ivec2(0), lim) / uMode.y, b = clamp(i + ivec2(1, 0), ivec2(0), lim) / uMode.y, c = clamp(i + ivec2(0, 1), ivec2(0), lim) / uMode.y, d = clamp(i + 1, ivec2(0), lim) / uMode.y;
  return mix(mix(texel(a), texel(b), f.x), mix(texel(c), texel(d), f.x), f.y);
}
float hash2(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec2 M = vec2(uMid), p = vec2(gl_FragCoord.x, M.y - gl_FragCoord.y), s = vec2(uP.x);
  vec3 c = pic(p / M);
  if (uP.x > 0.0) {
    c.g = pic((p + M * s * 0.5) / (M * (1.0 + s))).g;
    c.r = pic((p + M * s) / (M * (1.0 + 2.0 * s))).r;
  }
  // the grain: noise laid over softly (overlay), at the look's own pixels
  if (uP.y > 0.0) {
    float v = uNoise.w >= 0.0 ? uNoise.w : hash2(floor(p + vec2(uNoise.y, uNoise.z)) + uNoise.x * 17.0);
    vec3 bl = vec3(v);
    vec3 ov = mix(2.0 * c * bl, vec3(1.0) - 2.0 * (vec3(1.0) - c) * (vec3(1.0) - bl), step(0.5, c));
    c = mix(c, ov, uP.y);
  }
  // the corners: black, none within 0.45 of the way out to the corner, the look's strength at it
  if (uP.z > 0.0) {
    float r = length(p - M * 0.5), R = length(M) * 0.5;
    c *= 1.0 - uP.z * clamp((r - R * 0.45) / (R * 0.55), 0.0, 1.0);
  }
  oColor = vec4(c, 1.0);
}`;

// ───────── the float frame's glare and eye (hdr-look.js): copies at the game's 320 x 180, nothing read back ─────────
// the glare, first step: each block's light ABOVE white (linear, each channel's own excess, at most uCap), averaged over the block: a picture with nothing over white gathers nothing
// (taken at the eye's exposure, uPrev's r, where the eye is on: a view the eye has stopped down for glares less, as it would through a stopped-down lens)
SMALL_FS.glareGather = `${SHEAD}
uniform sampler2D uPrev;
uniform ivec2 uB; // b, 1: the eye's exposure taken
uniform vec2 uCap; // the most a pixel's excess counts for, the light it is counted over (1: white; the cross: only bright points)
void main() {
  ivec2 g = ivec2(gl_FragCoord.xy), N = textureSize(uBase, 0);
  ivec2 lo = g * uB.x, hi = min(lo + uB.x, N);
  float ex = uB.y > 0 ? clamp(texelFetch(uPrev, ivec2(0), 0).r, ${EYE.eMin.toFixed(3)}, ${EYE.eMax.toFixed(3)}) : 1.0;
  vec3 S = vec3(0.0);
  for (int y = lo.y; y < hi.y; y++) for (int x = lo.x; x < hi.x; x++) {
    vec3 s = texelFetch(uBase, ivec2(x, y), 0).rgb;
    if (any(isnan(s)) || max(s.r, max(s.g, s.b)) <= 0.6) continue;
    S += min(max(pow(min(s, vec3(6.6)), vec3(2.2)) * ex - uCap.y, vec3(0.0)), vec3(uCap.x));
  }
  o = vec4(S / float(uB.x * uB.x), 1.0);
}`;
// the glare, the chain down: a copy half the size of the last, each texel a 4 x 4 tent (1 3 3 1) round its 2 x 2 (the light spread, its density kept)
SMALL_FS.glareDown = `${SHEAD}
uniform ivec2 uLn; // the bigger copy's size
void main() {
  ivec2 g = ivec2(gl_FragCoord.xy);
  vec3 s = vec3(0.0);
  for (int j = -1; j <= 2; j++) for (int i = -1; i <= 2; i++) {
    float w = (i == -1 || i == 2 ? 1.0 : 3.0) * (j == -1 || j == 2 ? 1.0 : 3.0);
    s += texelFetch(uA, clamp(g * 2 + ivec2(i, j), ivec2(0), uLn - 1), 0).rgb * w;
  }
  o = vec4(s * (1.0 / 64.0), 1.0);
}`;
// the glare, the chain up: a level's own light plus uF.x times the wider level's, read up between its four nearest texels
SMALL_FS.glareUp = `${SHEAD}
uniform sampler2D uPrev;
uniform ivec2 uLn; // the wider level's size
uniform vec2 uF; // fall, 0
void main() {
  ivec2 g = ivec2(gl_FragCoord.xy);
  vec2 f = max((vec2(g) + 0.5) * 0.5 - 0.5, vec2(0.0));
  ivec2 i0 = min(ivec2(f), uLn - 1), i1 = min(i0 + 1, uLn - 1);
  vec2 a = min(f - vec2(i0), vec2(1.0));
  vec3 W = mix(mix(texelFetch(uA, i0, 0).rgb, texelFetch(uA, ivec2(i1.x, i0.y), 0).rgb, a.x), mix(texelFetch(uA, ivec2(i0.x, i1.y), 0).rgb, texelFetch(uA, i1, 0).rgb, a.x), a.y);
  o = vec4(texelFetch(uPrev, g, 0).rgb + W * uF.x, 1.0);
}`;
// the glare's cross: the light over white at the picture's own pixels (a gather of the picture's pixel blocks) carried along its rows and columns, uX.x pixels each way, falling
// off by uDecay a pixel: a one-pixel four-pointed star of light, square to the picture's pixels, as a lens's would be
SMALL_FS.glareCross = `${SHEAD}
uniform ivec2 uLn;
uniform ivec2 uX; // reach, 0
uniform float uDecay;
void main() {
  ivec2 g = ivec2(gl_FragCoord.xy);
  vec3 s = vec3(0.0);
  float w = 1.0;
  for (int d = 1; d <= 32; d++) {
    if (d > uX.x) break;
    w *= uDecay;
    if (g.x + d < uLn.x) s += texelFetch(uA, ivec2(g.x + d, g.y), 0).rgb * w;
    if (g.x - d >= 0) s += texelFetch(uA, ivec2(g.x - d, g.y), 0).rgb * w;
    if (g.y + d < uLn.y) s += texelFetch(uA, ivec2(g.x, g.y + d), 0).rgb * w;
    if (g.y - d >= 0) s += texelFetch(uA, ivec2(g.x, g.y - d), 0).rgb * w;
  }
  o = vec4(s, 1.0);
}`;
// the eye's meter, the first step of its chain down to 1 x 1 (every pixel counted, so a small bright thing moving never makes it flicker): one texel a block of the picture
// (uB.x pixels square, blockOf(EYE.block, scale): 80 x 45 at any render scale), up to EYE.samples x EYE.samples of its pixels (all of them up to that size), each pixel's luminance
// (linear) counted where it is lit; weighted by the block's place toward the middle (hdr-look.js eyeWeight): r the weighted sum of the lit logs, g of the lit count, b of the count
SMALL_FS.eyeMeter = `${SHEAD}
const int NS = ${EYE.samples};
const vec3 LW = vec3(${EYE.luma.join(', ')});
uniform ivec2 uB; // b, 0
void main() {
  ivec2 g = ivec2(gl_FragCoord.xy), N = textureSize(uBase, 0), M = (N + uB.x - 1) / uB.x, lo = g * uB.x;
  int n = min(uB.x, NS);
  float lg = 0.0, lit = 0.0, cnt = 0.0, st = float(uB.x) / float(n);
  for (int b = 0; b < NS; b++) {
    if (b >= n) break;
    for (int a = 0; a < NS; a++) {
      if (a >= n) break;
      ivec2 p = lo + ivec2((vec2(a, b) + 0.5) * st);
      if (p.x >= N.x || p.y >= N.y) continue;
      vec3 s = texelFetch(uBase, p, 0).rgb;
      if (any(isnan(s))) continue;
      cnt += 1.0;
      float l = dot(pow(clamp(s, vec3(0.0), vec3(6.6)), vec3(2.2)), LW);
      if (l > ${EYE.lit}) { lg += log(min(l, 64.0)); lit += 1.0; }
    }
  }
  vec2 uv = (vec2(g) + 0.5) / vec2(M) - 0.5;
  float wt = 1.0 - ${EYE.center.toFixed(3)} * min(1.0, dot(uv, uv) / 0.5);
  o = vec4(lg * wt, lit * wt, cnt * wt, 1.0);
}`;
// the chain's next step: each texel the sum of a uK.x x uK.x square of the last (at most 8: the meter's 80 x 45 to 16 x 9)
SMALL_FS.eyeDown = `${SHEAD}
uniform ivec2 uK; // k, 0
void main() {
  ivec2 g = ivec2(gl_FragCoord.xy), N = textureSize(uA, 0);
  vec3 s = vec3(0.0);
  for (int j = 0; j < 8; j++) {
    if (j >= uK.x) break;
    for (int i = 0; i < 8; i++) {
      if (i >= uK.x) break;
      ivec2 p = g * uK.x + ivec2(i, j);
      if (p.x < N.x && p.y < N.y) s += texelFetch(uA, p, 0).rgb;
    }
  }
  o = vec4(s, 1.0);
}`;
// the eye itself (1 x 1), the chain's last step: the sums (at most EYE.cells) added up; the picture's own target (hdr-look.js eyeTarget) eased (eyeStep), the light the eye is adapted
// to eased toward the picture's light times the place's key, and the exposure taken (hdr-look.js eyeAdapt, the twin): r the exposure, g the eased target, b the log of the light
// adapted to, a the log of the light now
SMALL_FS.eyeAdapt = `${SHEAD}
uniform sampler2D uPrev;
uniform vec3 uDt; // seconds since the last, 1: snap, the place's light key
float smooth1(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
void main() {
  ivec2 N = textureSize(uA, 0);
  float sw = 0.0, sl = 0.0, sc = 0.0;
  for (int j = 0; j < ${EYE.cells[1]}; j++) {
    if (j >= N.y) break;
    for (int i = 0; i < ${EYE.cells[0]}; i++) {
      if (i >= N.x) break;
      vec4 m = texelFetch(uA, ivec2(i, j), 0);
      sw += m.b; sl += m.r; sc += m.g;
    }
  }
  float L = sc > 0.0 ? exp(sl / sc) : 0.0, cover = sw > 0.0 ? sc / sw : 0.0, t = 1.0;
  if (L > ${EYE.hi.toFixed(4)}) t = max(${EYE.min.toFixed(3)}, pow(${EYE.hi.toFixed(4)} / L, ${EYE.down.toFixed(3)}));
  else if (L < ${EYE.lo.toFixed(4)}) t = min(${EYE.max.toFixed(3)}, pow(${EYE.lo.toFixed(4)} / max(L, 1e-6), ${EYE.up.toFixed(3)}));
  float w = smooth1(${EYE.coverLo.toFixed(3)}, ${EYE.coverHi.toFixed(3)}, cover);
  t = exp(log(t) * w);
  vec4 P = texelFetch(uPrev, ivec2(0), 0);
  float e = P.g, La = P.b, Ls = log(max(L * max(uDt.z, 1e-4), 1e-6));
  bool snap = uDt.y > 0.5 || !(e > 0.0) || isnan(e) || isinf(e) || isnan(La) || isinf(La) || uDt.x > ${EYE.gap.toFixed(2)};
  if (snap) { e = t; La = Ls; }
  else {
    e = exp(log(e) + (log(t) - log(e)) * (1.0 - exp(-max(uDt.x, 0.0) / (t < e ? ${EYE.tauDown.toFixed(3)} : ${EYE.tauUp.toFixed(3)}))));
    La += (Ls - La) * (1.0 - exp(-max(uDt.x, 0.0) / (Ls > La ? ${EYE.adaptIn.toFixed(3)} : ${EYE.adaptOut.toFixed(3)}))) * w;
  }
  float tr = exp(clamp((Ls - La) * ${EYE.trans.toFixed(3)}, ${Math.log(EYE.transMin).toFixed(4)}, ${Math.log(EYE.transMax).toFixed(4)}) * w);
  o = vec4(clamp(e * tr, ${EYE.eMin.toFixed(3)}, ${EYE.eMax.toFixed(3)}), e, La, Ls);
}`;

/** The place a render scale's block comes to: post.js takes b = max(2, round(k * scale)) for every copy (round half up). */
export const blockOf = (k, scale) => Math.max(2, Math.floor(k * scale + 0.5));
/** A copy b times smaller: its width and height (post.js upTables). */
export const smallOf = (w, h, b) => [Math.ceil(w / b), Math.ceil(h / b)];
/** The eye's chain for a w x h picture: the meter's size (blocks of blockOf(EYE.block, w / 320)), the step down to at most EYE.cells (k, at most 8) and its size. */
export function eyeChain(w, h) {
  const [mw, mh] = smallOf(w, h, blockOf(EYE.block, w / 320)), k = Math.min(8, Math.max(1, Math.ceil(mw / EYE.cells[0]), Math.ceil(mh / EYE.cells[1])));
  return [mw, mh, k, Math.ceil(mw / k), Math.ceil(mh / k)];
}

export class GpuPost {
  /** On a card (context.js gpuDevice's): the programs. Throws where one won't build or the card has no float targets. */
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    if (dev.zMode !== 'float') throw new Error('the post passes need float render targets');
    this.dev = dev; this.gen = dev.generation; this.mode = dev.zMode;
    this.prog = {};
    this.packed = packOn(); // (Direct3D: the passes over the whole frame, the boundary and the downsample one output each, the color and the depth packed: frame-pack.js)
    const names = [['uBase', PU.c], ['uBaseZ', PU.z], ['uSnap', PU.s], ['uA', PU.a], ['uPrev', PU.b]];
    for (const [group, table] of [['frame', FRAME_FS], ['small', SMALL_FS]]) {
      for (const [name, fs] of Object.entries(table)) {
        const p = build(gl, VS, group === 'frame' ? framePassFs(fs, this.packed) : fs, this.mode, `post ${name}`);
        gl.useProgram(p);
        for (const [n, u] of names) { const l = gl.getUniformLocation(p, n); if (l) gl.uniform1i(l, u); }
        this.prog[name] = { p, loc: {}, group };
      }
    }
    for (const [name, fs, units] of [['ssaa', SSAA_FS, [['uBase', PU.c]]], ['film', FILM_FS, [['uSrc', 0]]]]) {
      const p = build(gl, VS, name === 'ssaa' ? framePassFs(fs, this.packed) : fs, this.mode, `post ${name}`);
      gl.useProgram(p);
      for (const [n, u] of units) gl.uniform1i(gl.getUniformLocation(p, n), u);
      this.prog[name] = { p, loc: {}, group: name };
    }
    {
      const p = build(gl, VS, framePassFs(BOUNDARY_FS, this.packed), this.mode, 'post boundary');
      gl.useProgram(p);
      gl.uniform1i(gl.getUniformLocation(p, 'uBase'), PU.c); gl.uniform1i(gl.getUniformLocation(p, 'uBaseZ'), PU.z);
      gl.uniform1i(gl.getUniformLocation(p, 'uGl'), PU.a); gl.uniform1i(gl.getUniformLocation(p, 'uEye'), PU.s); gl.uniform1i(gl.getUniformLocation(p, 'uGx'), PU.b);
      this.prog.boundary = { p, loc: {}, group: 'boundary' };
    }
    this.shadowProg = build(gl, SHADOW_VS, SHADOW_FS, this.mode, 'post shadow');
    gl.useProgram(this.shadowProg);
    gl.uniform1i(gl.getUniformLocation(this.shadowProg, 'uBaseZ'), PU.z);
    this.shadowNProg = build(gl, SHADOW_VS, SHADOWN_FS, this.mode, 'post shadows');
    gl.useProgram(this.shadowNProg);
    gl.uniform1i(gl.getUniformLocation(this.shadowNProg, 'uBaseZ'), PU.z);
    this.vao = gl.createVertexArray();
    this.pool = new Map(); // small textures by name
    this.snap = null; // { w, h, tex, fb }: the worlds' depth
    this.film = null; // { tex, w, h, src, stamp }: the canvas the film look reads, as last sent up
    this.filmFrom = { card: 0, upload: 0, kept: 0 }; // where the film look's picture came from, frames so far
    this.cur = null;
    this.eyeAt = 0; // which of the eye's two 1 x 1 textures holds the newest
    this.eyeSnap = false; // the next eye pass takes its target at once (a tool's still pictures; a scene cut)
  }
  // ───────── small things ─────────
  at(name) { this.cur = this.prog[name]; this.gl.useProgram(this.cur.p); return this.cur; }
  loc(n) { const c = this.cur, l = c.loc; return n in l ? l[n] : (l[n] = this.gl.getUniformLocation(c.p, n)); }
  i1(n, a) { this.gl.uniform1i(this.loc(n), a); }
  i2(n, a, b) { this.gl.uniform2i(this.loc(n), a, b); }
  i3(n, a, b, c) { this.gl.uniform3i(this.loc(n), a, b, c); }
  i4(n, a, b, c, d) { this.gl.uniform4i(this.loc(n), a, b, c, d); }
  f1(n, a) { this.gl.uniform1f(this.loc(n), a); }
  f3(n, a, b, c) { this.gl.uniform3f(this.loc(n), a, b, c); }
  f4(n, a, b, c, d) { this.gl.uniform4f(this.loc(n), a, b, c, d); }
  tex(fmt, w, h) {
    const gl = this.gl, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return t;
  }
  /** A float texture and its framebuffer, w x h, kept by name, for two sizes (the view's and the aft camera's, size-pair.js: made again only for a third size). */
  small(key, w, h, fmt = this.gl.RGBA32F) {
    const gl = this.gl, H = this.sized || (this.sized = Object.create(null));
    const s = sizedPair(H, key, w, h, () => {
      const tex = this.tex(fmt, w, h), fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('a post copy\'s framebuffer is incomplete');
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { w, h, tex, fb, fmt };
    }, (x) => { gl.deleteTexture(x.tex); gl.deleteFramebuffer(x.fb); }, { fmt });
    this.pool.set(key, s);
    return s;
  }
  bind(unit, tex) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); }
  /**
   * A pass into a small copy: the frame's newest color and depth (and the textures `ins` { unit: texture } names) bound for the
   * program to read; one triangle over the copy. `set` binds the program's own uniforms.
   */
  smallPass(F, name, target, ins, set) {
    const gl = this.gl, r = F.read();
    this.bind(PU.c, r.color); this.bind(PU.z, r.z);
    for (const [u, t] of Object.entries(ins || {})) this.bind(+u, t);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb);
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, target.w, target.h);
    this.at(name);
    if (set) set();
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    F.counts.passes++;
    this.bind(PU.c, null); this.bind(PU.z, null);
    for (const u of Object.keys(ins || {})) this.bind(+u, null);
  }
  /** A pass over the whole frame (colors and depths in, out): the newest slot read, the other written, then it is the newest. `ins`: other textures bound for it. */
  framePass(F, name, ins, set) {
    const gl = this.gl, was = F.deferred;
    F.deferred = true;
    F.begin([0, 0, F.w - 1, F.h - 1], { c: PU.c, z: PU.z }, null, true);
    F.deferred = was;
    this.at(name);
    for (const [u, t] of Object.entries(ins || {})) this.bind(+u, t);
    if (set) set();
    gl.bindVertexArray(this.vao);
    if (this.packed) packBegin(F);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.packed) packEnd(F);
    for (const u of Object.keys(ins || {})) this.bind(+u, null);
    F.commit();
  }
  /** A small copy blurred (radius r, `times` over: along x then along y each), in place by ping-pong between the copy and a twin. Returns the one holding the result. */
  blurred(F, a, key, r, times) {
    const twin = this.small(`${key}:twin`, a.w, a.h, a.fmt);
    let src = a, dst = twin;
    for (let t = 0; t < times; t++) {
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        this.smallPass(F, 'blur', dst, { [PU.a]: src.tex }, () => { this.i4('uBl', dx, dy, r, 0); this.i2('uLn', a.w, a.h); });
        [src, dst] = [dst, src];
      }
    }
    return src;
  }
  // ───────── the world-depth snapshot ─────────
  /** The frame's depth copied on the card (nothing read back): what the haze and the depth of field are to leave alone. The raster must be up first (frame.upload). */
  snapshot(F) {
    const gl = this.gl;
    // (one for the view's size and one for the aft camera's, size-pair.js: not made again at each feed draw)
    const s = sizedPair(this, 'snap', F.w, F.h, () => {
      const tex = this.tex(gl.R32F, F.w, F.h), fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { w: F.w, h: F.h, tex, fb };
    }, (x) => { gl.deleteTexture(x.tex); gl.deleteFramebuffer(x.fb); });
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, F.read().fb);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, s.fb);
    gl.blitFramebuffer(0, 0, F.w, F.h, 0, 0, F.w, F.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    F.counts.snapshots = (F.counts.snapshots || 0) + 1;
    s.valid = true;
    return s;
  }
  /** The snapshot brought back as a Float32Array of the raster's depths (a card trouble's way out only: the processor then does the haze). Null with none. */
  readSnapshot() {
    const s = this.snap, gl = this.gl;
    if (!s || !s.valid) return null;
    const T = new Float32Array(s.w * s.h * 4), out = new Float32Array(s.w * s.h);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.fb);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0, 0, s.w, s.h, gl.RGBA, gl.FLOAT, T);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (let k = 0; k < out.length; k++) out[k] = T[k * 4];
    return out;
  }
  /** The second frame (the render scale's, where SSAA has the first at twice as fine): made for w x h, kept. */
  frame2(w, h, mode = null) {
    const color = mode || this.dev.colorMode || 'ldr'; // (mode: 'ldr' for a picture already past the float frame's end, render-post.js gpuTail's cover)
    if (this.F2 && this.F2.colorMode !== color) { this.F2.release(); this.F2 = null; }
    const F = this.F2 || (this.F2 = new GpuFrame(this.gl, this.mode, color));
    F.size(w, h);
    F.deferred = true;
    return F;
  }
  /** The byte frame the float one ends into (boundary): made for w x h, kept. FXAA, sharpening, the motion blur and the palette run on it. */
  ldrFrame(w, h) {
    const F = this.L || (this.L = new GpuFrame(this.gl, this.mode, 'ldr'));
    F.size(w, h);
    F.deferred = true;
    return F;
  }
  /**
   * The boundary (the float frame's end): G's newest picture through the exposure and tone curve (u: tone.js toneUniform's, or null for TONE MAPPING off: a plain clamp)
   * into the byte frame of its size, dithered by half a level (dither: where no palette and dither follow). Returns the byte frame.
   */
  boundary(G, u, dither, look = null) {
    const gl = this.gl, L = this.ldrFrame(G.w, G.h), r = G.read(), b = L.write(), gk = look && look.glare ? look.glare : null, eye = look && look.eye ? look.eye : null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.viewport(0, 0, G.w, G.h);
    this.bind(PU.c, r.color); this.bind(PU.z, r.z);
    this.at('boundary');
    this.f4('uT', u ? u[0] : 1, u ? u[1] : 0, u ? 1 : 0, dither ? 1 : 0);
    if (gk) { this.bind(PU.a, gk.tex.tex); this.i2('uGn', gk.tex.w, gk.tex.h); if (gk.cross) this.bind(PU.b, gk.cross.tex); }
    this.f4('uGc', gk && gk.cross ? gk.crossK : 0, gk && gk.cross ? gk.cb : 1, gk && gk.cross ? gk.cross.w : 1, gk && gk.cross ? gk.cross.h : 1);
    if (eye) this.bind(PU.s, eye.tex);
    this.f4('uGs', gk ? gk.k : 0, gk ? gk.scale : 1, gk ? gk.b : 1, eye && u ? 1 : 0);
    gl.bindVertexArray(this.vao);
    if (this.packed) packBegin(L);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.packed) packEnd(L);
    this.bind(PU.c, null); this.bind(PU.z, null); this.bind(PU.a, null); this.bind(PU.s, null); this.bind(PU.b, null);
    L.cur = 1 - L.cur; L.where = 'gpu'; L.hwValid = false;
    L.counts.passes++;
    return L;
  }
  /** Whether a snapshot of this frame's size is held. */
  hasSnapshot(F) { return !!this.snap && this.snap.valid && this.snap.w === F.w && this.snap.h === F.h; }
  dropSnapshot() { if (this.snap) this.snap.valid = false; if (this.snapSpare) this.snapSpare.valid = false; }
  // ───────── the effects: each as its processor pass takes its options (post.js) ─────────
  /** fogPass: o { color, near, far, max, power, keep (the snapshot says the worlds: left alone) }. */
  haze(F, o) {
    const { color, near = 0, far, max = 1, power = 1, keep = false } = o;
    if (!(max > 0) || !(far > near)) return false;
    const k = keep && this.hasSnapshot(F);
    this.framePass(F, 'fog', { [PU.s]: this.snap ? this.snap.tex : null }, () => {
      this.f3('uCol', color[0], color[1], color[2]); this.f4('uF', near, far - near, max, power); this.i1('uKeep', k ? 1 : 0);
    });
    return true;
  }
  /** shaftsPass: o { x, y, iz, color, k, scale }. */
  shafts(F, o) {
    const { x: sx, y: sy, iz: izStar = 0, color, k = 0.5, scale = 1 } = o, w = F.w, h = F.h;
    const b = blockOf(4, scale), [lw, lh] = smallOf(w, h, b);
    const M = this.small('shM', lw, lh), S = this.small('shS', lw, lh), lx = sx / b, ly = sy / b, reach = lw / 3;
    this.smallPass(F, 'shaftsGather', M, null, () => { this.i2('uB', b, 0); this.f4('uS', lx, ly, reach, izStar * 1.0001); this.f1('uCnt', 1 / (b * b * 255)); });
    this.smallPass(F, 'shaftsSmear', S, { [PU.a]: M.tex }, () => { this.i2('uLn', lw, lh); this.f3('uS', lx, ly, reach); });
    this.framePass(F, 'shaftsUp', { [PU.a]: S.tex }, () => { this.i3('uG', b, lw, lh); this.f3('uCol', color[0] * k * 2.2, color[1] * k * 2.2, color[2] * k * 2.2); });
    return true;
  }
  /** dofPass: o { focus, max, scale, near, full, sky, keep, log }. */
  dof(F, o) {
    const { focus, max = 0.85, scale = 1, near = 2, full = 8, sky = true, keep = false, log = false } = o, w = F.w, h = F.h;
    if (!(focus > 0)) return false;
    const b = blockOf(2, scale), [lw, lh] = smallOf(w, h, b), L = this.small('dofL', lw, lh);
    this.smallPass(F, 'dofShrink', L, null, () => this.i2('uB', b, 0));
    const B = this.blurred(F, L, 'dofL', 1, 2), k = keep && this.hasSnapshot(F);
    this.framePass(F, 'dofUp', { [PU.a]: B.tex, [PU.s]: this.snap ? this.snap.tex : null }, () => { this.i3('uG', b, lw, lh); this.f4('uD', 1 / focus, near, full, max); this.i3('uFl', sky ? 1 : 0, k ? 1 : 0, log ? 1 : 0); });
    return true;
  }
  /** aoPass: o { focal, radius, k, scale }. */
  ao(F, o) {
    const { focal, radius = 0.35, k = 0.55, scale = 1 } = o, w = F.w, h = F.h;
    const s = Math.max(1, Math.floor(scale + 0.5)), aw = Math.ceil(w / s), ah = Math.ceil(h / s);
    const A = this.small('aoA', aw, ah), T = this.small('aoT', aw, ah);
    this.smallPass(F, 'aoGrid', A, null, () => { this.i2('uS', s, 0); this.f3('uA3', focal, radius, k); });
    this.smallPass(F, 'aoSmooth', T, { [PU.a]: A.tex }, () => this.i2('uLn', aw, ah));
    this.framePass(F, 'aoUp', { [PU.a]: T.tex }, () => { this.i3('uG', s, aw, ah); this.f1('uK', k); });
    return true;
  }
  /** bloomPass: o { k, threshold, passes, scale }. */
  bloom(F, o = {}) {
    if (F.colorMode === 'hdr') return this.bloomHdr(F, o.thresholdLin != null ? o : bloomHdrOptions(o.threshold > 190 ? 1 : 2, o.scale));
    const { k = 0.8, threshold = 190, passes = 2, scale = 1 } = o, w = F.w, h = F.h;
    const b = blockOf(4, scale), [lw, lh] = smallOf(w, h, b), L = this.small('blL', lw, lh);
    this.smallPass(F, 'bloomGather', L, null, () => this.i2('uB', b, threshold));
    const B = this.blurred(F, L, 'blL', 2, passes);
    this.framePass(F, 'bloomUp', { [PU.a]: B.tex }, () => { this.i3('uG', b, lw, lh); this.f1('uK', k); });
    return true;
  }
  /** Bloom on the float frame: o { k, thresholdLin, over, passes, scale } (picture-fx.js bloomHdrOptions); copies in half floats. */
  bloomHdr(F, o) {
    const { k, thresholdLin, over, passes, scale = 1 } = o, w = F.w, h = F.h;
    const b = blockOf(4, scale), [lw, lh] = smallOf(w, h, b), L = this.small('blH', lw, lh, this.gl.RGBA16F);
    this.smallPass(F, 'bloomGatherHdr', L, null, () => { this.i2('uB', b, 0); this.gl.uniform2f(this.loc('uT'), thresholdLin, over); });
    const B = this.blurred(F, L, 'blH', 2, passes);
    this.framePass(F, 'bloomUpHdr', { [PU.a]: B.tex }, () => { this.i3('uG', b, lw, lh); this.f1('uK', k); });
    return true;
  }
  /**
   * The float frame's glare (hdr-look.js glareOptions o): the light above white gathered into a copy at the game's 320 x 180 (blocks of b = blockOf(4, scale) pixels), down a
   * chain of half-size copies and back up, the cross along the first copy's rows and columns. Small passes only: the boundary lays it on the picture. Returns
   * { tex (the first level's sum), k, b, scale } for boundary(), or null on a byte frame.
   */
  glare(F, o, eye = null) {
    if (F.colorMode !== 'hdr' || !o) return null;
    const gl = this.gl, half = gl.RGBA16F, b = blockOf(4, o.scale), [lw, lh] = smallOf(F.w, F.h, b), G = [this.small('glG0', lw, lh, half)], ins = eye ? { [PU.b]: eye.tex } : null;
    this.smallPass(F, 'glareGather', G[0], ins, () => { this.i2('uB', b, eye ? 1 : 0); this.gl.uniform2f(this.loc('uCap'), o.cap, 1); });
    for (let i = 1; i < o.levels; i++) {
      const P = G[i - 1], [w, h] = [Math.max(1, Math.ceil(P.w / 2)), Math.max(1, Math.ceil(P.h / 2))], T = this.small(`glG${i}`, w, h, half);
      this.smallPass(F, 'glareDown', T, { [PU.a]: P.tex }, () => this.i2('uLn', P.w, P.h));
      G.push(T);
    }
    let U = G[o.levels - 1];
    for (let i = o.levels - 2; i >= 0; i--) {
      const T = this.small(`glU${i}`, G[i].w, G[i].h, half), W = U;
      this.smallPass(F, 'glareUp', T, { [PU.a]: W.tex, [PU.b]: G[i].tex }, () => { this.i2('uLn', W.w, W.h); this.gl.uniform2f(this.loc('uF'), o.fall, 0); });
      U = T;
    }
    // the cross, at the picture's own pixels (blocks of the render scale's, rounded): the light over white gathered there, then carried along the rows and columns
    let X = null, cb = 1;
    if (o.cross > 0 && o.reach > 0) {
      cb = Math.max(1, Math.round(o.scale));
      const [cw, ch] = smallOf(F.w, F.h, cb), B = this.small('glB', cw, ch, half);
      X = this.small('glX', cw, ch, half);
      this.smallPass(F, 'glareGather', B, ins, () => { this.i2('uB', cb, eye ? 1 : 0); this.gl.uniform2f(this.loc('uCap'), o.cap, o.crossOver); });
      this.smallPass(F, 'glareCross', X, { [PU.a]: B.tex }, () => { this.i2('uLn', cw, ch); this.i2('uX', Math.min(32, o.reach), 0); this.f1('uDecay', o.decay); });
    }
    return { tex: U, k: o.k, b, scale: o.scale, cross: X, crossK: o.cross, cb };
  }
  /**
   * The eye (hdr-look.js EYE): the picture metered down a chain to 1 x 1 (eyeChain: every pixel into blocks, their sums into at most EYE.cells, those into the eye), and the
   * exposure eased toward its target from the last one, dt seconds on (the next one snapped when eyeSnap is set). All on the card: { tex } for boundary() (or the grade pass,
   * compose-gl.js) to read, the newest of two 1 x 1 float textures. Null on a byte frame unless `bytes` (the grade pass takes the exposure there: a walk's cover, a byte frame).
   */
  eye(F, dt, bytes = false, key = 1) {
    if (F.colorMode !== 'hdr' && !bytes) return null;
    const [mw, mh, k, dw, dh] = eyeChain(F.w, F.h), M = this.small('eyeM', mw, mh), D = this.small('eyeD', dw, dh);
    const A = [this.small('eyeA', 1, 1), this.small('eyeB', 1, 1)], from = A[this.eyeAt], to = A[1 - this.eyeAt], snap = this.eyeSnap;
    this.smallPass(F, 'eyeMeter', M, null, () => this.i2('uB', blockOf(EYE.block, F.w / 320), 0));
    this.smallPass(F, 'eyeDown', D, { [PU.a]: M.tex }, () => this.i2('uK', k, 0));
    this.smallPass(F, 'eyeAdapt', to, { [PU.a]: D.tex, [PU.b]: from.tex }, () => this.gl.uniform3f(this.loc('uDt'), dt, snap ? 1 : 0, key));
    this.eyeAt = 1 - this.eyeAt; this.eyeSnap = false;
    return to;
  }
  /** The eye as it stands, read back: { exposure (taken), target (the picture's own, eased), adapted (the light the eye is adapted to), light (now) }, or null. For the tools only (a readback): the game never calls it. */
  eyeRead() {
    const s = this.pool.get(this.eyeAt ? 'eyeB' : 'eyeA'), gl = this.gl;
    if (!s) return null;
    const px = new Float32Array(4);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.fb); gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, px);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { exposure: +px[0].toFixed(4), target: +px[1].toFixed(4), adapted: +Math.exp(px[2]).toFixed(5), light: +Math.exp(px[3]).toFixed(5) };
  }
  /** fxaaPass. */
  fxaa(F) { this.framePass(F, 'fxaa', null, null); return true; }
  /** sharpenPass: o { k }. */
  sharpen(F, o = {}) {
    const k = o.k == null ? 0.5 : o.k;
    this.framePass(F, 'sharpen', null, () => this.f1('uPeak', -1 / (8 - 3 * Math.min(1, Math.max(0, k)))));
    return true;
  }
  /**
   * A ship's shadow: tris (render.js shadowCasts: [a, b, c], each x, y, 1/z in the picture's pixels) drawn into a mask where the frame's depth is the ground's
   * there, then the mask's pixels darkened by 1 - 0.62 k, as render.js shadows does (each ship's by itself: where two fall, twice).
   */
  shadow(F, tris, k) {
    if (!tris.length) return false;
    const gl = this.gl, w = F.w, h = F.h, mask = this.small('shadow', w, h, gl.R8), data = new Float32Array(tris.length * 9);
    tris.forEach((t, i) => { for (let v = 0; v < 3; v++) { data[i * 9 + v * 3] = t[v][0]; data[i * 9 + v * 3 + 1] = t[v][1]; data[i * 9 + v * 3 + 2] = t[v][2]; } });
    if (!this.shBuf) {
      this.shBuf = gl.createBuffer(); this.shVao = gl.createVertexArray();
      gl.bindVertexArray(this.shVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.shBuf);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    }
    gl.bindVertexArray(this.shVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
    F.counts.uploads++;
    gl.bindFramebuffer(gl.FRAMEBUFFER, mask.fb);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    this.bind(PU.z, F.read().z);
    gl.useProgram(this.shadowProg);
    gl.uniform2f(gl.getUniformLocation(this.shadowProg, 'uSize'), w, h);
    gl.drawArrays(gl.TRIANGLES, 0, tris.length * 3);
    F.counts.passes++;
    this.bind(PU.z, null);
    gl.bindVertexArray(null);
    this.framePass(F, 'shadowDarken', { [PU.a]: mask.tex }, () => this.f1('uD', 1 - 0.62 * k));
    return true;
  }
  /**
   * The racers' shadows, any number of them, on the ground or the water (render.js shadowCasts: casts [{ tris, k }], each tri's corners x, y, 1/z in the picture's pixels): four casts to a mask
   * (a channel each, one draw a cast), one darkening pass a mask. o { water, scale }: over the water the card drew, the depth's tolerance is the water's (0.12) and the edge is soft (the mask summed over
   * a window of 1.5 pixels a render scale each way, render.js seaShadow) and takes only the sunlit share the open sea has (gpu-fx.js SEA_SHARE). Nothing is read back.
   */
  shadows(F, casts, o = {}) {
    if (!casts.length) return false;
    const gl = this.gl, w = F.w, h = F.h, water = !!o.water, r = Math.max(1, Math.round(1.5 * (o.scale || 1))), rr = Math.min(16, r);
    const total = casts.reduce((n, c) => n + c.tris.length, 0), data = new Float32Array(total * 9);
    let at = 0; const spans = [];
    for (const c of casts) { const a = at; for (const t of c.tris) { for (let v = 0; v < 3; v++) { data[at * 9 + v * 3] = t[v][0]; data[at * 9 + v * 3 + 1] = t[v][1]; data[at * 9 + v * 3 + 2] = t[v][2]; } at++; } spans.push([a, at]); }
    if (!this.shBuf) {
      this.shBuf = gl.createBuffer(); this.shVao = gl.createVertexArray();
      gl.bindVertexArray(this.shVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.shBuf);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    }
    gl.bindVertexArray(this.shVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.shBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
    F.counts.uploads++;
    for (let g0 = 0; g0 < casts.length; g0 += 4) {
      const mask = this.small('shadowN', w, h, gl.RGBA8);
      gl.bindFramebuffer(gl.FRAMEBUFFER, mask.fb);
      gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
      gl.viewport(0, 0, w, h);
      gl.colorMask(true, true, true, true); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      this.bind(PU.z, F.read().z);
      gl.useProgram(this.shadowNProg);
      gl.uniform2f(gl.getUniformLocation(this.shadowNProg, 'uSize'), w, h);
      gl.uniform1f(gl.getUniformLocation(this.shadowNProg, 'uTol'), water ? 0.12 : 0.025);
      const n = Math.min(4, casts.length - g0), D = [1, 1, 1, 1];
      for (let i = 0; i < n; i++) {
        gl.colorMask(i === 0, i === 1, i === 2, i === 3);
        const [a, b] = spans[g0 + i];
        if (b > a) gl.drawArrays(gl.TRIANGLES, a * 3, (b - a) * 3);
        D[i] = 1 - SHADOW_K * casts[g0 + i].k * (water ? SEA_SHARE / 255 : 1);
        F.counts.passes++;
      }
      gl.colorMask(true, true, true, true);
      this.bind(PU.z, null);
      gl.bindVertexArray(null);
      let tex = mask.tex, area = 0;
      if (water) {
        const A = this.small('shadowH', w, h, gl.RGBA16F), B = this.small('shadowV', w, h, gl.RGBA16F);
        this.smallPass(F, 'boxSum', A, { [PU.a]: mask.tex }, () => { this.i4('uBx', 1, 0, rr, 0); this.i2('uLn', w, h); });
        this.smallPass(F, 'boxSum', B, { [PU.a]: A.tex }, () => { this.i4('uBx', 0, 1, rr, 0); this.i2('uLn', w, h); });
        tex = B.tex; area = (2 * rr + 1) ** 2;
      }
      // (on the water the soft edge scales the darkening itself: 1 - k share cov, so the factor passed is 1 - k share and the mask's cover scales it)
      this.framePass(F, 'shadowDarken4', { [PU.a]: tex }, () => { this.f4('uD', D[0], D[1], D[2], D[3]); this.f1('uArea', area); });
    }
    return true;
  }
  /**
   * The motion blur (the app's: k the share of the last picture that stays from a frame at 60 a second, 0.3 low, 0.5 high; fewer frames a second, less of it each):
   * the last picture, kept on the card, laid over this one; a cut (the 8 x 8 likeness changed by more than 28 a channel) or a frame that wasn't the one before lets
   * go of it. o { k, dt, frame }. Nothing is read back: the likeness's difference is a texel the blend reads.
   */
  motionBlur(F, o) {
    const gl = this.gl, w = F.w, h = F.h, m = this.mb || (this.mb = { have: false, frame: -9, i: 0, prev: null });
    if (!m.prev || m.prev.w !== w || m.prev.h !== h) {
      if (m.prev) { gl.deleteTexture(m.prev.tex); gl.deleteFramebuffer(m.prev.fb); }
      const tex = this.tex(gl.RGBA8, w, h), fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      m.prev = { w, h, tex, fb }; m.have = false;
    }
    const have = m.have && m.frame === o.frame - 1, now = this.small(`mbSig${m.i}`, 8, 8), before = this.small(`mbSig${1 - m.i}`, 8, 8), D = this.small('mbDiff', 1, 1);
    this.smallPass(F, 'mbSig', now, null, null);
    if (have) this.smallPass(F, 'mbDiff', D, { [PU.a]: now.tex, [PU.b]: before.tex }, null);
    const a = o.k ** Math.max(1, Math.min(4, (o.dt || 1 / 60) * 60));
    this.framePass(F, 'mbBlend', { [PU.a]: D.tex, [PU.b]: m.prev.tex }, () => this.gl.uniform2f(this.loc('uMb'), a, have ? 1 : 0));
    // (this picture, blended, is what the next is laid over)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, F.read().fb); gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, m.prev.fb);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    m.have = true; m.frame = o.frame; m.i = 1 - m.i;
    return true;
  }
  /** A frame with no motion blur: the picture kept for it is let go. */
  motionBlurOff() { if (this.mb) this.mb.have = false; }
  /** The flight's night vision at time t (s). */
  nightVision(F, t) { this.framePass(F, 'nightVision', null, () => this.i1('uFrame', Math.floor((t || 0) * 24))); return true; }
  /** The frame F (the finer picture) averaged down into G (the render scale's): G's newest slot is then the picture, its depths nothing. */
  downsample(F, G) {
    const gl = this.gl, w = G.w, h = G.h, r = F.read(), b = G.write();
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, w, h);
    this.bind(PU.c, r.color);
    this.at('ssaa');
    this.i2('uDst', w, h);
    gl.bindVertexArray(this.vao);
    if (this.packed) packBegin(G);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.packed) packEnd(G);
    this.bind(PU.c, null);
    G.cur = 1 - G.cur; G.where = 'gpu'; G.hwValid = false;
    G.counts.passes++;
    return true;
  }
  // ───────── the film look ─────────
  /**
   * The film look on the card: `src` (a canvas of the picture's own size) into the device's canvas at film.js's look size (mw x mh), the
   * channels' fringes (ca, a share of the width), the grain (grain, how much), the corners (vignette). filter: 'pixel' | 'smooth' | 'sharp'
   * as film.js's upscaling; n the sharp step's whole number. noise: a constant instead of the grain's randomness (tests). Returns the canvas.
   * Where `src` is still just what the card's frame put there (card-picture.js), the frame's own texture is read and nothing is
   * sent up; else `src` is uploaded, unless it is the canvas sent last with the same p.stamp (a held picture: it hasn't changed).
   */
  filmLook(src, p) {
    const gl = this.gl, c = this.dev.canvas, sw = src.width, sh = src.height, { mw, mh, ca, grain, vignette, filter, n = 1, t = 0, noise = -1 } = p;
    const card = cardPictureOf(src, this.dev.generation);
    let f = this.film;
    if (!card && (!f || f.w !== sw || f.h !== sh)) { if (f) gl.deleteTexture(f.tex); f = this.film = { w: sw, h: sh, tex: this.tex(gl.RGBA8, sw, sh), src: null, stamp: null }; }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, card ? card.tex : f.tex);
    if (card) this.filmFrom.card++;
    else if (p.stamp != null && f.src === src && f.stamp === p.stamp) this.filmFrom.kept++;
    else {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, sw, sh, gl.RGBA, gl.UNSIGNED_BYTE, src);
      f.src = src; f.stamp = p.stamp ?? null;
      this.filmFrom.upload++;
    }
    fitDevice(c, mw, mh, !!p.exact); // (the bottom-left mw x mh of the card's canvas: device-canvas.js, the frame's present shares it at another size; exactly that size where it is drawn smoothed)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, mw, mh);
    this.at('film');
    this.i2('uMid', mw, mh); this.f4('uP', ca, grain, vignette, 0); this.i2('uMode', filter === 'pixel' ? 0 : filter === 'smooth' ? 1 : 2, n);
    this.f4('uNoise', tickClock(t, 24, 4096), Math.floor(Math.random() * 192), Math.floor(Math.random() * 192), noise);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return c;
  }
  release() {
    const gl = this.gl;
    if (this.mb && this.mb.prev) { gl.deleteTexture(this.mb.prev.tex); gl.deleteFramebuffer(this.mb.prev.fb); this.mb = null; }
    const drop = (s) => { gl.deleteTexture(s.tex); gl.deleteFramebuffer(s.fb); };
    for (const k of Object.keys(this.sized || {})) if (!k.endsWith('Spare')) dropPair(this.sized, k, drop);
    this.sized = null; this.pool.clear();
    dropPair(this, 'snap', drop);
    if (this.film) { gl.deleteTexture(this.film.tex); this.film = null; }
  }
  // ───────── the flight frame's leftovers (GPU stage 5c: leftovers-glsl.js) ─────────
  /**
   * The leftovers' programs, built once on their own (a shader that won't build here turns off only these three: the processor draws them, as before). True where they're there.
   */
  leftovers() {
    if (this.lo !== undefined) return this.lo;
    const gl = this.gl;
    try {
      const names = [['uBase', PU.c], ['uBaseZ', PU.z], ['uSnap', PU.s], ['uA', PU.a], ['uPrev', PU.b]];
      for (const [name, fs] of Object.entries(leftoverShaders(HEAD, PRE, OUT))) {
        const p = build(gl, VS, framePassFs(fs, this.packed), this.mode, `post ${name}`);
        gl.useProgram(p);
        for (const [n, u] of names) { const l = gl.getUniformLocation(p, n); if (l) gl.uniform1i(l, u); }
        this.prog[name] = { p, loc: {}, group: 'frame' };
      }
      if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL error trying the leftovers\' shaders');
      this.lo = true;
    } catch (e) { this.lo = false; console.warn('The flight frame\'s leftovers\' shaders would not build here: the processor draws them.', e); }
    return this.lo;
  }
  /** render.js beltHaze on the card: P is its beltHazeOf (the numbers), focal the picture's, one pass. False where the program isn't there. */
  beltHaze(F, P, focal) {
    if (!this.leftovers()) return false;
    this.framePass(F, 'beltHaze', null, () => { this.f4('uL', P.Lf, P.Lr, P.Lu, focal); this.f4('uK', P.K * P.dens, P.reach, P.g, P.ga); this.f3('uC', P.c[0], P.c[1], P.c[2]); });
    return true;
  }
  /** render.js spotlight on the card: one pass a light (the next adds to what the last left, as the processor's loop does), each given render.js spotOf's numbers and the light itself (L.range, L.k). focal: the picture's. */
  spotlight(F, lights, focal) {
    if (!this.leftovers()) return false;
    for (const { L, S } of lights) {
      this.framePass(F, 'spotlight', null, () => {
        this.f4('uS', L.range, S.izMin, S.co, S.ci); this.f4('uP', S.lp[0], S.lp[1], S.lp[2], L.k); this.f3('uD', S.ld[0], S.ld[1], S.ld[2]); this.f3('uT', S.tc[0], S.tc[1], S.tc[2]); this.f1('uF', focal);
      });
    }
    return true;
  }
  /**
   * render.js neutronDraw on the card: N is its neutronOf (the jets' discs, their color, the star), one pass; the discs go up as a small float texture (a row of their
   * middles, radii and strengths, a row of their depths). At most JET_MAX of them (the processor draws 2 x 46).
   */
  jets(F, N) {
    if (!this.leftovers() || N.discs.length > JET_MAX) return false;
    const gl = this.gl, T = this.small('jets', JET_MAX, 2), data = new Float32Array(JET_MAX * 8);
    N.discs.forEach((d, i) => { data[i * 4] = d.px; data[i * 4 + 1] = d.py; data[i * 4 + 2] = d.rad; data[i * 4 + 3] = d.a; data[(JET_MAX + i) * 4] = d.iz; });
    gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, T.tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, JET_MAX, 2, gl.RGBA, gl.FLOAT, data);
    gl.bindTexture(gl.TEXTURE_2D, null);
    F.counts.uploads++;
    const s = N.star;
    this.framePass(F, 'jets', { [PU.a]: T.tex }, () => {
      this.i2('uN', N.discs.length, s ? 1 : 0); this.i2('uSt', s && s.x >= 0 && s.y >= 0 && s.x < F.w && s.y < F.h ? s.x : -1, s ? s.y : -1);
      this.f3('uJc', N.c[0], N.c[1], N.c[2]); this.f3('uGc', s ? s.c[0] : 0, s ? s.c[1] : 0, s ? s.c[2] : 0); this.f4('uGl', s ? s.sx : 0, s ? s.sy : 0, s ? s.rad : 1, s ? s.a : 0);
    });
    return true;
  }
  /** The shaders tried: built (compiled and linked); nothing is drawn. Throws where they're wrong. */
  warm() {
    const gl = this.gl;
    this.leftovers(); // (their own: a failure here leaves only them to the processor)
    if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL error trying the post shaders');
  }
}

let current = null, brokeGen = -1, forcedOff = false;
/** For the tests and the parity page: the post passes off (the processor does the effects, as GPU stage 5a had it), or back on. */
export function setGpuPostOff(off) { forcedOff = !!off; }
/** The post passes on the card as it is now, or null: no card made, it's lost, it has no float targets, or a shader would not build here (then the processor's effects stay). */
export function gpuPost() {
  if (!gpuMade() || forcedOff) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('post') || dev.zMode !== 'float') return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuPost(dev); current.warm(); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The post effects\' shaders would not build here: the processor does them.', e); return null; }
  }
  return current;
}
/** For the tests: whether the post passes failed to build on this card's generation. */
export const postBroken = (generation) => brokeGen === generation;
onWarm((dev) => {
  if (dev.zMode !== 'float') return;
  try { const g = new GpuPost(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The post effects\' shaders would not build here: the processor does them.', e); throw e; }
});
