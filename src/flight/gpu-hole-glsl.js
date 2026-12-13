// A black hole's shader (GLSL ES 3.00, WebGL2): render.js blackHole's pixels (the lens, the shadow, the photon ring), the gas
// accretion.js traceRay marches through the bent light, the flares and the hot spot in it, and render.js jets, all in one
// pass over the box that holds them, drawn over the raster's own colors and depths as they are (gpu-hole-draw.js), a pixel
// at a time: every pixel traces its own ray every frame (the processor's grid of cells, a few rows a frame, is why the disk
// smears into bands while the view turns). The numbers come in as a block (gpu-hole.js packHole), the tables as textures.
//
// Kept the same by construction: the march is traceRay line for line (the same windows round the disk's plane crossings,
// the same steps, the same gas), the lens is blackHole's (L²/d from the middle, the other side inside the ring, the source
// pixel held to the hole's box, the shadow writing the hole's depth, what is in front of the hole left alone), and the jets
// are the processor's splats summed along each stretch of the curve (a Gaussian across, its integral along: erf), the far
// one before the lens (so the lens bends it), the near one after. Pixels come out as the processor's pack() leaves
// them: truncated, held to 0..255; the depth as its float32's four bytes, as the worlds' shader does.
import { DPHI, NPHI, B_CRIT, RS_ISCO, JET_LEN, JET_R0, GAS_TABLES, JET_S, COMP_NS, COMP_VEC4 } from './accretion.js';

/** How many flares at once the block holds (three channels, two lives overlapping at most), points in a jet's curve, stretches of it a chunk. */
export const MAX_FLARES = 6;
export const JET_POINTS = JET_S.length;
export const JET_CHUNK = 8;
export const JET_CHUNKS = Math.ceil((JET_POINTS - 1) / JET_CHUNK);
/** The block's vec4s: the head, the flares (three each), the curves' headers and boxes, their chunks' circles and points, the companion star's (accretion.js companionView). */
export const HEAD = 16;
export const HOLE_VEC4 = HEAD + MAX_FLARES * 3 + 4 + 4 + 4 * JET_CHUNKS + 4 * JET_POINTS + COMP_VEC4;
export const HOLE_FLOATS = HOLE_VEC4 * 4;

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);

export const HOLE_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

export const HOLE_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

// (accretion.js's and gpu-hole.js's, the same numbers: tests/gpu-hole.test.mjs reads them from here)
const int NPHI = ${NPHI};
const int END = ${NPHI - 3};
const float DPHI = ${f(DPHI)};
const float B_CRIT = ${f(B_CRIT)};
const float RS_ISCO = ${f(RS_ISCO)};
const int RAD_N = ${GAS_TABLES.RAD_N};
const int LUT_N = ${GAS_TABLES.LUT_N};
const int PN_W = ${GAS_TABLES.PN_W};
const int PN_H = ${GAS_TABLES.PN_H};
const float LNR0 = ${f(GAS_TABLES.LNR0)};
const float LNR1 = ${f(GAS_TABLES.LNR1)};
const float LT = ${f(Math.log(GAS_TABLES.T_HI / GAS_TABLES.T_LO))};
const float JET_LEN = ${f(JET_LEN)};
const float JET_R0 = ${f(JET_R0)};
const int MAXF = ${MAX_FLARES};
const int CH = ${JET_CHUNK};
const int NCH = ${JET_CHUNKS};
const int MAXP = ${JET_POINTS};
const int NS = ${COMP_NS};
const float TAU = 6.283185307179586;
const float PI = 3.141592653589793;

layout(std140) uniform Hole {
  vec4 h0;   // W, H, how many flares, the grid emulated (1) or every pixel traced (0)
  vec4 h1;   // the hole's middle cx, cy, its lens L, its reach (3.2 L)
  vec4 h2;   // the shadow's radius, rs in pixels, its depth iz (0: none), the nearest depth that is bent
  vec4 h3;   // the hole's box, the lens's source held to it: x0, y0, x1, y1 (pixels, inclusive)
  vec4 h4;   // the lone ring's flicker (t · 2 round a turn), the exposure, the photon ring's strength and width
  vec4 h5;   // rIn, rOut, kappa, beam
  vec4 h6;   // pmix, hr, kh, edge
  vec4 h7;   // outer, gapC, xs, xo
  vec4 h8;   // p2, flares (1 or 0), how far the gas reaches in rs (b), gas (1 or 0)
  vec4 h9;   // cn, nx, ny, spin
  vec4 h10;  // c1, c2, x1, x2
  vec4 h11;  // y1, y2, tA, tB
  vec4 h12;  // wA, sx, sy, sk
  vec4 h13;  // the hot spot: x, y, 2 s², 2 z²
  vec4 h14;  // its amplitude, its color's log temperature, on (1 or 0), the jets' knots' turn (t / 3.2 round a turn)
  vec4 h15;  // jets before the lens (1 or 0), jets after it, how far the gas reaches in pixels (past the lens's reach where a companion star stands), 0
  vec4 uFL[MAXF * 3];   // each flare: [cos, sin, R, height] [radial, tangential, vertical size, amplitude] [loop, loop radius, tube width, side]
  vec4 uPL[4];          // each curve: its points, near (1 or 0), sinp, sin psi
  vec4 uPB[4];          // its box (padded by what its splats reach)
  vec4 uCh[4 * NCH];    // its chunks' circles: x, y, radius
  vec4 uPt[4 * MAXP];   // its points: x, y, s, b (x < -1e8: hidden behind the shadow)
  vec4 uCp[${COMP_VEC4}];   // the companion star and its stream (accretion.js companionView): [0] on, cos, sin of its angle, its distance a; [1] radius, tip, bound, r1; [2] color, brightness; [3] stream edge radius, stream brightness, clump phase, hot spot brightness; [4] hot spot x, y, glow, limb; then NS samples of the stream: direction x, y, width, length
};
uniform sampler2D uBase;   // the raster's colors, as they are
uniform sampler2D uBaseZ;  // and its depths
uniform sampler2D uBend;   // the photon paths: u at turn angle j · DPHI for the impact parameter of row i (R32F, NPHI × nb)
uniform sampler2D uBs;     // the impact parameters (R32F, nb × 1)
uniform sampler2D uRD;     // the gas by radius (R32F, 6 × RAD_N)
uniform sampler2D uPat;    // the streaks (R32F, PN_W × PN_H)
uniform sampler2D uLut;    // the colors by temperature (RGBA32F, LUT_N × 1)
uniform sampler2D uTrig;   // cos and sin of j · DPHI (RG32F, NPHI × 1)
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;

float sstepf(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float rnd(float x) { return floor(x + 0.5); } // (Math.round)
float halfH(float R) { return h6.y > 0.0 ? h6.y * R : h6.z * R * (0.014 + 0.003 * R); }

// ───────── the photon paths ─────────
float bAt(int i) { return texelFetch(uBs, ivec2(i, 0), 0).r; }
void bRow(float b, out int lo, out float fr) {
  int nb = textureSize(uBs, 0).x;
  if (b <= bAt(0)) { lo = 0; fr = 0.0; return; }
  if (b >= bAt(nb - 1)) { lo = nb - 2; fr = 1.0; return; }
  int l = 0, h = nb - 1;
  for (int k = 0; k < 14; k++) { if (h - l <= 1) break; int m = (l + h) >> 1; if (bAt(m) <= b) l = m; else h = m; }
  lo = l; fr = (b - bAt(l)) / (bAt(h) - bAt(l));
}
float uTab(int row, int j) { return texelFetch(uBend, ivec2(j, row), 0).r; }
float patAt(int x, int y) { return texelFetch(uPat, ivec2(x, y), 0).r; }
// accretion.js pattern(): the streaks' texture turned round the disk (angle) and out (log radius), bilinear
float pattern(float ang, float R) {
  float fx = fract(ang / TAU) * float(PN_W), fy = clamp(((log(R) - LNR0) / (LNR1 - LNR0)) * float(PN_H), 0.0, float(PN_H) - 1.001);
  int x0 = int(floor(fx)), y0 = int(floor(fy)), x1 = (x0 + 1) % PN_W;
  float tx = fx - float(x0), ty = fy - float(y0);
  return (patAt(x0, y0) * (1.0 - tx) + patAt(x1, y0) * tx) * (1.0 - ty) + (patAt(x0, y0 + 1) * (1.0 - tx) + patAt(x1, y0 + 1) * tx) * ty;
}
float rd(int i, int c) { return texelFetch(uRD, ivec2(c, i), 0).r; }
// accretion.js starRadius: the companion's surface toward cos = c (1: toward the hole)
float starRadius(float Rs, float tip, float c) { return Rs * (1.0 + tip * pow(c > 0.0 ? c : 0.0, 4.0) + (c < 0.0 ? 0.06 * c * c : 0.0)); }

// ───────── one ray through the gas: accretion.js traceRay ─────────
// b: the pixel's distance from the hole's middle in rs, (ux, uy): its direction on the picture (up is +y). Returns the gas's
// light (rgb, linear) and how much of what is behind shows through (a).
vec4 trace(float b, float ux, float uy) {
  float cn = h9.x, sw = h9.w, c1 = h10.x, c2 = h10.y, tA = h11.z, tB = h11.w, wA = h12.x;
  float rIn = h5.x, rOut = h5.y, kap = h5.z, beam = h5.w, pmix = h6.x, edgeW = h6.w, outerF = h7.x, gapC = h7.y, xs = h7.z, xo = h7.w, p2 = h8.x;
  bool flaresOn = h8.y > 0.5, spotOn = h14.z > 0.5;
  int nfl = int(h0.z);
  bool hasEv = nfl > 0 || spotOn;
  float wm = flaresOn ? 4.8 : 3.6, thr = flaresOn ? 4.6 : 3.4, fine = 0.2;
  int ib; float fb; bRow(b, ib, fb);
  int rowA = ib, rowB = ib + 1;
  float fa = 1.0 - fb;
  float en = ux * h9.y + uy * h9.z, E1 = ux * h10.z + uy * h11.x, E2 = ux * h10.w + uy * h11.y;
  float falls = b < B_CRIT * 0.995 ? 0.0 : 1.0;
  // the companion star and its stream (accretion.js companionView: on, then where and how bright)
  bool hasC = uCp[0].x > 0.5;
  float cC = uCp[0].y, sC = uCp[0].z, aC = uCp[0].w, RsC = uCp[1].x, tipC = uCp[1].y, bndC = uCp[1].z, r1C = uCp[1].w;
  float rHitC = uCp[3].x, phC = uCp[3].z, spAmp = uCp[3].w, hx = uCp[4].x, hy = uCp[4].y, glowC = uCp[4].z, limbC = uCp[4].w, zC = bndC * 0.8;
  float uLo = 1.0 / max(rOut * 1.25, hasC ? aC + bndC : 0.0);
  int WIN[16];
  int nw = 0;
  float m = length(vec2(cn, en));
  if (m < 0.45) {
    // (a ray this near the plane can run through the slab without crossing it: the whole path is looked over)
    int j0 = -1; float prev = 0.0;
    for (int k = 1; k < END; k += 4) { float uk = uTab(rowA, k) * fa + uTab(rowB, k) * fb; if (uk >= uLo) { j0 = k; break; } if (uk < prev) break; prev = uk; }
    if (j0 < 0) return vec4(0.0, 0.0, 0.0, falls);
    WIN[0] = j0; WIN[1] = END; nw = 1;
  } else {
    float p0 = atan(-cn, en); if (p0 < 0.0) p0 += PI;
    for (int q = 0; q < 8; q++) {
      float phi = p0 + float(q) * PI;
      if (!(phi < float(END) * DPHI && nw < 7)) break;
      int jc = int(rnd(phi / DPHI));
      if (jc < 2) continue;
      float uc = uTab(rowA, jc) * fa + uTab(rowB, jc) * fb;
      if (uc <= 1e-5) break;
      if (uc >= 0.999) { if (1.0 / uc < rIn - 0.5) break; }
      float rc = 1.0 / uc;
      int a = 0, c = 0; bool anyW = false;
      if (!(rc < rIn - 0.6 || rc > rOut * 1.3)) { float hc = halfH(max(rc, rIn)), w = min(1.6, (wm * hc) / (rc * m)); a = max(1, int(floor((phi - w) / DPHI))); c = min(END, int(ceil((phi + w) / DPHI))); anyW = true; }
      if (hasC) { // (the star and its stream stand out of the slab, up to the star's bound over the plane)
        float w = min(1.6, zC / (rc * m));
        int a2 = max(1, int(floor((phi - w) / DPHI))), c2 = min(END, int(ceil((phi + w) / DPHI)));
        if (anyW) { if (a2 < a) a = a2; if (c2 > c) c = c2; } else { a = a2; c = c2; anyW = true; }
      }
      if (!anyW) continue;
      if (nw > 0 && a <= WIN[nw * 2 - 1]) { if (c > WIN[nw * 2 - 1]) WIN[nw * 2 - 1] = c; } else { WIN[nw * 2] = a; WIN[nw * 2 + 1] = c; nw++; }
    }
    if (nw == 0) return vec4(0.0, 0.0, 0.0, falls);
  }
  vec3 C = vec3(0.0);
  float trem = 1.0;
  bool dead = false;
  for (int wi = 0; wi < 8; wi++) {
    if (!(wi < nw && trem > 0.02 && !dead)) break;
    int j = WIN[wi * 2], jEnd = WIN[wi * 2 + 1];
    for (int guard = 0; guard < 1300; guard++) {
      if (!(j < jEnd && trem > 0.02)) break;
      float u = uTab(rowA, j) * fa + uTab(rowB, j) * fb;
      if (u >= 0.999) { dead = true; break; }
      if (u <= 1e-5) break; // (out again)
      float up = ((uTab(rowA, j + 1) * fa + uTab(rowB, j + 1) * fb) - u) / DPHI, r = 1.0 / u, rp = -up / (u * u);
      vec2 cs = texelFetch(uTrig, ivec2(j, 0), 0).rg;
      float cp = cs.x, sp = cs.y, q = cn * cp + en * sp;
      float z = r * q, pa = c1 * cp + E1 * sp, pb = c2 * cp + E2 * sp, R0 = r * sqrt(pa * pa + pb * pb);
      float dz = rp * q + r * (-cn * sp + en * cp);
      float hh = halfH(R0 > rIn ? R0 : rIn), az = abs(z), dsr = sqrt(rp * rp + r * r);
      // the companion, part one: how near the star, its stream and the hot spot are, and so how long a step may be (rs)
      float lim = 1e9, Pa = 0.0, Pb = 0.0, dc = 0.0, qx = 0.0, qy = 0.0, cth = 0.0, sr = 9.0, fS = 0.0, latS = 0.0, wdS = 1.0, arcS = 0.0;
      bool inStream = false;
      if (hasC) {
        Pa = r * pa; Pb = r * pb; qx = Pa - aC * cC; qy = Pb - aC * sC; dc = sqrt(qx * qx + qy * qy + z * z);
        if (dc < bndC) { cth = dc > 1e-6 ? -(qx * cC + qy * sC) / dc : 0.0; sr = dc / starRadius(RsC, tipC, cth); lim = 0.45; }
        else lim = 0.7 * (dc - bndC);
        float gapR = R0 < rHitC - 2.4 ? rHitC - 2.4 - R0 : (R0 > r1C + 1.0 ? R0 - r1C - 1.0 : 0.0);
        float dd = gapR;
        if (gapR < 6.0 && R0 > 1e-6) {
          fS = clamp((r1C - R0) / (r1C - rHitC), 0.0, 1.0);
          float xs2 = fS * float(NS - 1);
          int i0 = min(NS - 2, int(floor(xs2)));
          float tq = xs2 - float(i0);
          vec4 S0 = uCp[5 + i0], S1 = uCp[6 + i0];
          float dx = S0.x + (S1.x - S0.x) * tq, dy = S0.y + (S1.y - S0.y) * tq;
          wdS = S0.z + (S1.z - S0.z) * tq; arcS = S0.w + (S1.w - S0.w) * tq;
          latS = dx * Pb - dy * Pa;
          if (dx * Pa + dy * Pb > 0.3 * R0) { dd = sqrt(latS * latS + 1.5 * z * z + gapR * gapR); inStream = gapR == 0.0; } else dd = 99.0;
        } else dd = 99.0;
        lim = min(lim, dd < 4.0 * wdS ? 0.3 : max(0.3, 0.7 * (dd - 4.0 * wdS)));
        float sx = Pa - hx, sy = Pb - hy;
        lim = min(lim, max(0.3, 0.6 * (sqrt(sx * sx + sy * sy + z * z) - 5.0)));
      }
      int stepC = hasC ? max(1, int(floor(lim / (dsr * DPHI)))) : 100000;
      int stp;
      bool slab = !(az > thr * hh || R0 < rIn - 0.3 || R0 > rOut * 1.15);
      if (!slab) {
        // out of the slab: stride toward it as fast as the path's climb allows
        float need = az > thr * hh ? (az - (thr - 0.6) * hh) / (abs(dz) + 1e-4) : 0.06;
        stp = max(1, min(min(R0 < rIn - 0.3 ? 6 : 20, int(floor((0.7 * need) / DPHI))), stepC));
      } else {
        // in the slab: the gas here and the path's length over this step
        float dza = abs(dz);
        stp = max(1, min(min(14, stepC), int(rnd(min((0.55 * hh) / (dza + 0.05 * dsr), (fine * R0) / dsr) / DPHI))));
        if (hasEv && stp > 2) {
          // (a flare or the hot spot near: steps short enough to sample it, a quarter of its size)
          float Pa0 = r * pa, Pb0 = r * pb, lim2 = 1e9;
          if (spotOn && abs(Pa0 - h13.x) < 2.6 && abs(Pb0 - h13.y) < 2.6 && az < 2.6) lim2 = 0.22;
          for (int fi = 0; fi < MAXF; fi++) {
            if (fi >= nfl || !(lim2 > 0.3)) break;
            vec4 F0 = uFL[fi * 3], F1 = uFL[fi * 3 + 1], F2 = uFL[fi * 3 + 2];
            float dxx = Pa0 - F0.z * F0.x, dyy = Pb0 - F0.z * F0.y, rad = 3.6 * max(max(F1.x, F1.y), F2.y + F2.z);
            if (dxx * dxx + dyy * dyy < rad * rad) lim2 = 0.3;
          }
          if (lim2 < 1e8) { int mm = max(1, int(floor(lim2 / (dsr * DPHI)))); if (mm < stp) stp = mm; }
        }
      }
      float R = R0 > rIn ? R0 : rIn, ds = dsr * DPHI * float(stp);
      if (hasC) {
        // part two: the light the companion gives over this step
        if (sr < 1.9) {
          float cc = cth > 0.0 ? cth : 0.0, irr = 1.0 + 0.5 * cc * cc, dens = sstepf(1.012, 0.955, sr);
          if (dens > 0.0) {
            float dPa = rp * pa + r * (-c1 * sp + E1 * cp), dPb = rp * pb + r * (-c2 * sp + E2 * cp), dl = sqrt(dPa * dPa + dPb * dPb + dz * dz);
            if (dl == 0.0) dl = 1.0;
            float mu = min(1.0, abs(qx * dPa + qy * dPb + z * dz) / (dc * dl + 1e-9)), limb = 1.0 - limbC * (1.0 - mu), e = exp(-25.0 * dens * ds), lm = limb > 0.05 ? limb : 0.05;
            float tx = -(qx * cC + qy * sC), ty = -qx * sC + qy * cC;
            float mot = 0.78 + 0.44 * pattern(3.0 * atan(ty, tx), exp(LNR0 + (atan(z, length(vec2(tx, ty))) / PI + 0.5) * (LNR1 - LNR0)));
            float a = trem * (1.0 - e) * uCp[2].w * irr * lm * mot;
            C += a * vec3(uCp[2].x, uCp[2].y * pow(lm, 0.3), uCp[2].z * pow(lm, 0.8));
            trem *= e;
          }
          if (sr > 0.9 && glowC > 0.0) { float gl = glowC * exp(-(sr > 0.98 ? sr - 0.98 : 0.0) * RsC / 0.7) * trem * ds * irr; C += gl * uCp[2].xyz; }
        }
        if (inStream) {
          float qq = (latS * latS) / (wdS * wdS) + (z * z) / (0.64 * wdS * wdS);
          if (qq < 12.0) {
            float knot = 0.5 + 0.5 * cos(TAU * (arcS / 6.5 - phC + 0.27 * sin(arcS / 9.3))), clump = 0.45 + knot * knot;
            float amp = uCp[3].y * (0.55 + 1.0 * pow(fS, 1.4)) * clump * min(1.0, fS * 18.0 + 0.15) * sstepf(rHitC - 1.6, rHitC, R0);
            int li = clamp(int(rnd((log((1800.0 + 10200.0 * pow(fS, 1.7)) / ${f(GAS_TABLES.T_LO)}) / LT) * float(LUT_N - 1))), 0, LUT_N - 1);
            float a = trem * amp * exp(-0.5 * qq) * ds;
            C += a * texelFetch(uLut, ivec2(li, 0), 0).rgb;
          }
        }
        {
          // (the hot spot where the stream strikes the disk's edge: a blob stretched along the rim, white-blue)
          float sx = Pa - hx, sy = Pb - hy, cr = hx / rHitC, sr2 = hy / rHitC, dr = sx * cr + sy * sr2, dtn = -sx * sr2 + sy * cr, qs = (dr * dr) / 0.6 + (dtn * dtn) / 2.2 + (z * z) / 1.0;
          if (qs < 14.0) {
            int li = clamp(int(rnd((log(11000.0 / ${f(GAS_TABLES.T_LO)}) / LT) * float(LUT_N - 1))), 0, LUT_N - 1);
            float a = trem * spAmp * exp(-0.5 * qs) * ds * 0.5;
            C += a * texelFetch(uLut, ivec2(li, 0), 0).rgb;
          }
        }
      }
      if (!slab) { j += stp; continue; }
      float zz = z / hh, zq = zz * zz;
      float dens = exp(-0.5 * zq) * sstepf(rIn - 0.2, rIn + edgeW, R) * pow(max(0.0, 1.0 - sstepf(rOut * outerF, rOut, R)), flaresOn ? 1.6 : 1.0);
      if (dens > 0.004 || hasEv) {
        float Pa = r * pa, Pb = r * pb;
        // the gas's speed (Keplerian, a static observer's), its direction n x P, against the light's way out
        int ri = min(RAD_N - 1, int((R - rIn) * 50.0));
        float beta = rd(ri, 1), gam = rd(ri, 2);
        float dPa = rp * pa + r * (-c1 * sp + E1 * cp), dPb = rp * pb + r * (-c2 * sp + E2 * cp), dl = sqrt(dPa * dPa + dPb * dPb + dz * dz);
        if (dl == 0.0) dl = 1.0;
        float rr = sqrt(Pa * Pa + Pb * Pb);
        if (rr == 0.0) rr = 1.0;
        float cosT = (Pb * dPa - Pa * dPb) / (rr * dl);
        float g = (1.0 / (gam * (1.0 - beta * cosT))) * sqrt(1.0 - 1.0 / (r > 1.05 ? r : 1.05)), lg = log(g);
        if (dens > 0.004) {
          // the pattern: streaks and clumps orbiting at Keplerian rates, two copies crossfaded as the shear is let go
          float ang = atan(Pb, Pa), om = rd(ri, 0) * ((h6.y > 0.0 || flaresOn) ? 1.0 : sw);
          float pv = 0.0;
          if (wA > 0.03) pv += wA * pattern(ang - om * tA, R);
          if (wA < 0.97) pv += (1.0 - wA) * pattern(ang - om * tB + 1.7, R);
          if (p2 > 0.0) {
            float q2 = 0.0;
            if (wA > 0.03) q2 += wA * pattern(3.0 * (ang - om * tA) + 1.3, R * 1.3);
            if (wA < 0.97) q2 += (1.0 - wA) * pattern(3.0 * (ang - om * tB + 1.7) + 1.3, R * 1.3);
            pv += p2 * (q2 - pv);
          }
          float x = max(0.0, pv * xs - xo), clump = pmix < 1.0 ? 0.9 * (1.0 - pmix) + pmix * (gapC + 2.6 * x * sqrt(x)) : gapC + 2.6 * x * sqrt(x);
          float dtau = kap * dens * ds * (0.4 + 0.6 * clump) * (0.3 + 0.7 * rd(ri, 5)), e = exp(-dtau);
          int li = int(rnd(((rd(ri, 4) + lg + 0.35 * (pv - 0.5)) / LT) * float(LUT_N - 1)));
          li = clamp(li, 0, LUT_N - 1);
          float a = trem * (1.0 - e) * rd(ri, 3) * clump * exp(beam * lg);
          trem *= e;
          C += a * texelFetch(uLut, ivec2(li, 0), 0).rgb;
        }
        if (spotOn) {
          // the hot spot: a soft blob circling near the innermost stable orbit, beamed as the gas is
          float sx = Pa - h13.x, sy = Pb - h13.y, qs = (sx * sx + sy * sy) / h13.z + (z * z) / h13.w;
          if (qs < 14.0) {
            int li = int(rnd(((h14.y + lg) / LT) * float(LUT_N - 1)));
            li = clamp(li, 0, LUT_N - 1);
            float a = trem * h14.x * exp(-qs) * ds * exp(3.0 * lg);
            C += a * texelFetch(uLut, ivec2(li, 0), 0).rgb;
          }
        }
        for (int fi = 0; fi < MAXF; fi++) {
          if (fi >= nfl) break;
          // a plasma flare: a plume (a soft blob that stretches up) or an arch (a loop of plasma standing on the surface), blue-white, beamed
          vec4 F0 = uFL[fi * 3], F1 = uFL[fi * 3 + 1], F2 = uFL[fi * 3 + 2];
          float ca = F0.x, sa = F0.y, fx = Pa - F0.z * ca, fy = Pb - F0.z * sa, dr = fx * ca + fy * sa, dt = -fx * sa + fy * ca;
          float qf;
          if (F2.x == 0.0) { float dh = z - F0.w; qf = (dr * dr) / (F1.x * F1.x) + (dt * dt) / (F1.y * F1.y) + (dh * dh) / (F1.z * F1.z); }
          else { float zl = z * F2.w; if (zl < -0.3) continue; float d = sqrt(dt * dt + zl * zl) - F2.y, w = F2.z; qf = (d * d) / (w * w) + (dr * dr) / (F1.x * F1.x); }
          if (qf > 12.0) continue;
          float e = exp(-0.5 * qf), a = trem * F1.w * e * ds * exp(1.5 * lg), w = min(1.0, e * 1.3);
          C += a * vec3(0.28 + 0.5 * w, 0.5 + 0.4 * w, 1.0);
        }
      }
      j += stp;
    }
  }
  return vec4(C, dead ? 0.0 : trem * falls);
}

// ───────── the jets: render.js jets ─────────
float erf1(float x) { // (Abramowitz and Stegun 7.1.26, to 1.5e-7)
  float a = abs(x), t = 1.0 / (1.0 + 0.3275911 * a);
  float y = 1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-a * a);
  return x < 0.0 ? -y : y;
}
// accretion.js jetAt: half width (rs), brightness, knots
vec3 jetAt(float s, bool nearJ) {
  float x = max(0.0, s - JET_R0), width = 0.09 + 0.006 * x + 0.002 * x * x / (1.0 + x / 30.0);
  float fade = pow(1.0 + x / 4.0, -1.15) * (1.0 - sstepf(JET_LEN * 0.6, JET_LEN, s)) * (nearJ ? 1.0 : 0.55);
  float kn = 0.5 + 0.5 * cos(TAU * (s / 9.5 - h14.w + 0.31 * sin(s / 17.0)));
  return vec3(width, fade, 0.62 + 0.9 * kn * kn * kn * min(1.0, x / 5.0));
}
// the light the jets of one kind (near: 1, else 0) put on the pixel at pc: the processor lays a Gaussian splat every half
// pixel along each stretch of the curve; summed, that is the Gaussian across times its integral along the stretch
vec3 jets(vec2 pc, float nearWant) {
  vec3 add = vec3(0.0);
  float rsPx = h2.y;
  for (int q = 0; q < 4; q++) {
    vec4 hd = uPL[q];
    if (hd.x < 1.5 || hd.y != nearWant) continue;
    vec4 bb = uPB[q];
    if (pc.x < bb.x || pc.y < bb.y || pc.x > bb.z || pc.y > bb.w) continue;
    int n = int(hd.x), nseg = n - 1;
    bool second = (q & 1) == 1;
    for (int c = 0; c < NCH; c++) {
      int i0 = c * CH;
      if (i0 >= nseg) break;
      vec4 ci = uCh[q * NCH + c];
      vec2 dc = pc - ci.xy;
      if (dot(dc, dc) > ci.z * ci.z) continue;
      for (int k = 0; k < CH; k++) {
        int i = i0 + k;
        if (i >= nseg) break;
        vec4 A = uPt[q * MAXP + i], B = uPt[q * MAXP + i + 1];
        if (A.x < -1e8 || B.x < -1e8) continue;
        vec2 e = B.xy - A.xy;
        float len = length(e);
        if (len < 1e-4) continue;
        vec2 dir = e / len, qv = pc - A.xy;
        float upos = dot(qv, dir), dp = dot(qv, vec2(-dir.y, dir.x));
        // (this stretch as it is at its middle: how bright and wide the splats along it are)
        float sm = 0.5 * (A.z + B.z), bm = 0.5 * (A.w + B.w);
        vec3 J = jetAt(sm, nearWant > 0.5);
        float mt = clamp(bm / max(0.3, sm * hd.w), 0.8, 2.6);
        float wpx = max(0.8, J.x * rsPx * (second ? 1.0 : mt));
        float Qb = J.y * J.z * (second ? 0.3 : 1.0) * min(2.2, 1.0 / hd.z) * (0.2 / wpx) * 2.0;
        // (a splat under 0.004 is not laid at all, the processor's own cut: its splats are as far apart as len / ceil(len / 0.5))
        if (Qb * min(1.0, len / ceil(len / 0.5) / 0.5) < 0.004) continue;
        float room = 6.8 * wpx * wpx - dp * dp;
        if (room <= 0.0) continue;
        float hw = sqrt(room), lo = max(0.0, upos - hw), hi = min(len, upos + hw);
        if (hi <= lo) continue;
        float I0 = Qb / 0.5;
        float gp = exp(-0.5 * dp * dp / (wpx * wpx));
        float k1 = 0.7071067811865476 / wpx, w3 = wpx * 0.5773502691896258, k3 = 0.7071067811865476 / w3;
        float v1 = I0 * gp * wpx * 1.2533141373155003 * (erf1((hi - upos) * k1) - erf1((lo - upos) * k1));
        float v3 = I0 * gp * gp * gp * w3 * 1.2533141373155003 * (erf1((hi - upos) * k3) - erf1((lo - upos) * k3));
        add += vec3(95.0 * v1 + 150.0 * v3, 140.0 * v1 + 105.0 * v3, 255.0 * v1);
      }
    }
  }
  return add;
}
vec3 packed3(vec3 c) { return clamp(floor(c), 0.0, 255.0); } // (raster.js pack)

void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uBase, P, 0);
  vec3 col = round(base.rgb * 255.0);
  float alpha = round(base.a * 255.0);
  float dep = texelFetch(uBaseZ, P, 0).r;
  vec2 pc = vec2(P) + 0.5;
  float cx = h1.x, cy = h1.y, L = h1.z, reach = h1.w, shadow = h2.x, rsPx = h2.y, iz = h2.z, izNear = h2.w;
  bool farJets = h15.x > 0.5, nearJets = h15.y > 0.5, gasOn = h8.w > 0.5;
  // (the jet before the lens, on a pixel with nothing solid on it)
  vec3 outc = col;
  float outz = dep;
  if (farJets && !(dep > 0.0)) { outc = packed3(col + jets(pc, 0.0)); alpha = 255.0; }
  vec2 dv = pc - vec2(cx, cy);
  float dd = length(dv);
  bool inBox = P.x >= int(h3.x) && P.y >= int(h3.y) && P.x <= int(h3.z) && P.y <= int(h3.w);
  bool front = iz > 0.0 && dep > izNear;
  bool inGas = gasOn && dd > reach && dd <= h15.z; // (the gas of a hole with a companion star, out past the lens's reach)
  if (((inBox && dd <= reach) || inGas) && !front) {
    vec3 p;
    bool done = false;
    if (dd < shadow) {
      p = vec3(0.0);
      outz = max(dep, iz > 0.0 ? iz : 1e-9);
    } else if (dd > L * 3.2) {
      p = outc; // (past the lens: the picture as it was)
    } else {
      // where the light came from: L^2/d nearer the middle (past it, inside the ring: the other side)
      float sd = dd - (L * L) / dd;
      ivec2 sp = ivec2(clamp(rnd(cx + (dv.x / dd) * sd), h3.x, h3.z), clamp(rnd(cy + (dv.y / dd) * sd), h3.y, h3.w));
      float sz = texelFetch(uBaseZ, sp, 0).r;
      if (iz > 0.0 && sz > izNear) { done = true; p = outc; } // (the light it would show is hidden behind something in front: left as it is)
      else {
        vec4 sb = texelFetch(uBase, sp, 0);
        p = round(sb.rgb * 255.0);
        if (farJets && !(sz > 0.0)) p = packed3(p + jets(vec2(sp) + 0.5, 0.0));
        // the photon ring, a hair outside the shadow, flickering a little (the gas's own ring stands in for it)
        float rr = abs(dd - shadow * 1.08), ringW = max(1.0, L * 0.05);
        if (!gasOn && rr < ringW) { float g = (1.0 - rr / ringW) * (0.75 + 0.25 * sin(h4.x + atan(dv.y, dv.x) * 3.0)); p = packed3(p + vec3(255.0, 200.0, 150.0) * g * 0.9); }
      }
    }
    if (!done) {
      if (gasOn && dd > shadow * 0.9 && dd < shadow * 1.4) {
        // the thin photon ring hugging the shadow, too thin for the traced rays to show, the side coming toward us stronger
        float bb = dd / rsPx, side = clamp(((dv.x * h12.y - dv.y * h12.z) / dd) * h12.w * h9.w, -1.0, 1.0);
        float x = (bb - B_CRIT * 1.03) / max(B_CRIT * h4.w, 1.0 / rsPx);
        float rg = h4.z * exp(-x * x) * (0.55 + 0.6 * (side + 1.0)) * (bb >= B_CRIT * 0.99 ? 1.0 : 0.0);
        if (rg > 0.004) p = packed3(p + vec3(255.0, 215.0, 150.0) * min(1.0, rg));
      }
      if (gasOn) {
        // the traced gas here, over what's behind it (tone mapped: bright gas goes white)
        vec4 gv = vec4(0.0);
        // (every pixel's own ray, or, to compare with the processor, its grid of one-pixel cells: bilinear between four traced ones)
        int ncell = h0.w > 0.5 ? 4 : 1;
        vec2 fl0 = floor(dv), ft = dv - fl0;
        for (int ci = 0; ci < 4; ci++) {
          if (ci >= ncell) break;
          vec2 g = ncell == 1 ? dv : fl0 + vec2(float(ci & 1), float(ci >> 1));
          float wt = ncell == 1 ? 1.0 : (((ci & 1) == 1) ? ft.x : 1.0 - ft.x) * (((ci >> 1) == 1) ? ft.y : 1.0 - ft.y);
          float gd = length(g), gb = gd / rsPx;
          gv += (gb > h8.z || gd < 1e-6 ? vec4(0.0, 0.0, 0.0, 1.0) : trace(gb, g.x / gd, -g.y / gd)) * wt;
        }
        float tr = gv.a;
        if (tr < 0.999 || gv.r + gv.g + gv.b > 0.002) p = packed3(p * tr + 255.0 * (1.0 - exp(-gv.rgb * h4.y)));
      }
      outc = p; alpha = 255.0;
    }
  }
  if (nearJets && !(outz > iz * 1.05)) { outc = packed3(outc + jets(pc, 1.0)); alpha = 255.0; }
  oColor = vec4(outc, alpha) / 255.0;
  uint zb = floatBitsToUint(outz);
  oDepth = vec4(uvec4(zb, zb >> 8u, zb >> 16u, zb >> 24u) & 255u) / 255.0;
}`;
