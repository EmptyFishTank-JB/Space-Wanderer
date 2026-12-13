// The galaxy map's faction bubbles, as a fragment shader (GLSL ES 3.00, WebGL2): render/bubbles3d.js's per-pixel ray cast
// (trace, shade, shellAlpha, wallAlpha), rule for rule, over the textures bubbles-pack.js lays out. A pixel's ray is the
// map's (the screen's offsets over the focal length along the camera's axes, framebuffer row j from the top as the
// picture's), cast against its tile's spheres and walls only; the hits kept are the processor's (a shell's where it is
// inside no neighbor, a wall's where it lies inside its lens and in no third bubble's cell), the nearest MAX_LAYERS of
// them by depth, composited front to back as the processor does it: the same alpha, in twentieths (no dither), the same
// fresnel and wall alphas, the clouds sampled from the same volume by the hit's place in space with the same drift.
// The sphere's hit is solved as its closest approach (t0 -+ the half chord) instead of b^2 - a c: the same numbers, but
// without the cancellation that float32 can't take at a long range.
//
// The smooth unions (bubbles3d.js groupField, marchGroup, traceSmooth): a tile's blended spheres (the ones of a same-faction
// group within the blend k of each other) are not hit analytically; the ray's spheres whose reach it enters are gathered, each
// group of them is sphere traced on the smooth minimum of their signed distances, and the crossings are kept as the processor
// keeps them. A wall in filled territory that cuts out an enclosed faction adds that faction's own shell layer under the wall.
//
// The 'shade' mode (bubbles3d.js shadeCos2, the processor's default): a blended sphere keeps its analytic hit, and only its fresnel's
// cos^2 comes from the blended normal (the gradient of the smooth field at the hit, from the sphere's same-faction neighbors within
// the blend). No march at all: the shader is built without the march's code (#define SHADE; BUBBLES_FS_SHADE).
//
// The numbers shared with the processor's (the steps, the cloud's scales, the whites) come from bubbles3d.js and
// bubbletex.js as the shader is built, so they can't drift apart.
import { BUBBLE_STEPS, VOL } from '../bubbletex.js';
import { SCALE0, SCALE1, WHITE_MIX, WALL_WHITE, ENCLOSED_MIX, ENCLOSED_WALL_WHITE, SMOOTH_MAXG, SMOOTH_GROUPS, SMOOTH_ITER, SMOOTH_MIN_STEP, SMOOTH_STEP, SMOOTH_BISECT } from '../bubbles3d.js';
import { SDF_RANGE, HIDE_CELLS, REJECT_CELLS, WALL_DEPTH } from '../bubblefill.js';
import { TEXW, MAX_LAYERS } from './bubbles-pack.js';

const fl = (x) => (Number.isInteger(x) ? `${x}.0` : String(x));

/** One triangle covering the canvas, from the vertex's index alone (no buffers). */
export const BUBBLES_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const HITS_ARRAY_GLSL = `vec3 HA[MAXL]; int nhh = 0;
void addHit(float t, int k, int i, float v) {
  int pos = nhh;
  if (nhh == MAXL) { if (t >= HA[MAXL - 1].x) return; pos = MAXL - 1; } else nhh++;
  while (pos > 0 && HA[pos - 1].x > t) { HA[pos] = HA[pos - 1]; pos--; }
  HA[pos] = vec3(t, float(2 * i + k), v);
}
#define NO_HITS (nhh == 0)
#define NO_HITS (nhh == 0)
`;
const HITS_REGISTERS_GLSL = `${Array.from({ length: MAX_LAYERS }, (_, q) => `vec3 H${q} = vec3(HNONE, 0.0, 0.0);`).join('\n')}
// insertion by swapping the new hit down the line: where it is nearer than the slot's, they trade; what falls off the end is the farthest
// (a tie goes behind the ones already kept, as the processor's insertion does)
void addHit(float t, int k, int i, float v) {
  if (t >= H${MAX_LAYERS - 1}.x) return; // (the line is full of nearer ones)
  vec3 h = vec3(t, float(2 * i + k), v), s;
${Array.from({ length: MAX_LAYERS }, (_, q) => `  if (h.x < H${q}.x) { s = H${q}; H${q} = h; h = s; }`).join('\n')}
}
// the nearest hit taken off the line: the rest move up one
void popHit() {
${Array.from({ length: MAX_LAYERS - 1 }, (_, q) => `  H${q} = H${q + 1};`).join('\n')}
  H${MAX_LAYERS - 1} = vec3(HNONE, 0.0, 0.0);
}
#define NO_HITS (H0.x >= HNONE)
#define NO_HITS (H0.x >= HNONE)
`;

const fsBody = (hitsArray) => `
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler3D;

// (the processor's, from bubbles3d.js and bubbletex.js)
const int MAXL = ${MAX_LAYERS};
const int TEXW_BITS = ${Math.log2(TEXW)};
const int TEXW_MASK = ${TEXW - 1};
const float NEAR = 0.3;
const float STEPS = ${fl(BUBBLE_STEPS)};
const float VOLN = ${fl(VOL)};
const float SCALE0 = ${fl(SCALE0)};
const float SCALE1 = ${fl(SCALE1)};
const float WALL_WHITE = ${fl(WALL_WHITE)};
const float SDF_RANGE = ${fl(SDF_RANGE)};
const float HIDE_CELLS = ${fl(HIDE_CELLS)};
const float REJECT_CELLS = ${fl(REJECT_CELLS)};
const float WALL_DEPTH = ${fl(WALL_DEPTH)};
const float ENC_MIX = ${fl(ENCLOSED_MIX)};
const float ENC_WALL_WHITE = ${fl(ENCLOSED_WALL_WHITE)};
const int MAXG = ${SMOOTH_MAXG};
const int MAXGR = ${SMOOTH_GROUPS};
const int SM_ITER = ${SMOOTH_ITER};
const int SM_BISECT = ${SMOOTH_BISECT};
const float SM_MIN_STEP = ${fl(SMOOTH_MIN_STEP)};
const float SM_STEP = ${fl(SMOOTH_STEP)};
const vec4 WHITE_MIX = vec4(${WHITE_MIX.map(fl).join(', ')});
float whiteMix(int li) { return li <= 0 ? WHITE_MIX.x : li == 1 ? WHITE_MIX.y : li == 2 ? WHITE_MIX.z : WHITE_MIX.w; } // (no array indexed by a variable: D3D11 makes those indexable temps)

uniform sampler2D uSph;   // 2 texels a sphere: [m, r^2] [faction, its neighbors' first index, count, smooth group]
uniform sampler2D uWall;  // 2 texels a wall: [n, k] [sphere i, sphere j, pm, region + 1 (0: a lens wall)]
uniform sampler2D uIdx;   // the neighbor lists, the tiles' sphere lists, their wall lists (R32F)
uniform sampler2D uTile;  // a texel a tile: [first sphere, count, first wall, count] (indices into uIdx)
uniform sampler2D uFac;   // a texel a faction: [r, g, b] 0..255
uniform sampler3D uVol;   // the cloud volume (R8, repeating, trilinear)
uniform sampler2D uReg;   // 4 texels a filled region: [o, h] [n, z offset] [first candidate, count, rep] (bubbles-pack.js)
uniform sampler2D uRTile; // a texel a tile: [first region, count] (indices into uIdx)
uniform sampler3D uSdf;   // the regions' signed distances (RG8: the filled territory's, the spheres' union's), stacked along z
uniform vec3 uAtlas;      // the atlas's size (texels)
uniform vec3 uF, uR, uU;  // the camera's axes: forward, right, up
uniform vec2 uC;          // the screen's middle (px)
uniform float uFoc;       // the focal length (px)
uniform vec4 uView;       // the window to draw in: x0, y0, x1, y1 (px, from the top)
uniform ivec2 uLow;       // the picture's texture's size (texels): the window over the step, rounded up
uniform int uStep;        // the ray step: one ray for each uStep x uStep block of the window (1: every pixel)
uniform int uTilePx;      // a tile's side (px)
uniform vec3 uCl0, uCl1;  // the cloud layers' voxel coordinates at the eye (wrapped), drift included
uniform int uN;           // the spheres' count (the shade mode's neighbor texels follow the spheres' own, bubbles-pack.js)
uniform float uK, uReach; // the smooth unions' blend (ly; 0: none) and how far past its radius a sphere shapes a blended surface

out vec4 outColor;

vec4 fetch(sampler2D s, int k) { return texelFetch(s, ivec2(k & TEXW_MASK, k >> TEXW_BITS), 0); }
int idxAt(int k) { return int(texelFetch(uIdx, ivec2(k & TEXW_MASK, k >> TEXW_BITS), 0).r); }

// The kept hits, nearest first: each is vec3(depth, which, the layer's own number), which = 2 * (a sphere's or a wall's index) + kind (0 a shell,
// 1 a wall), exact in a float; the layer's own number is a shell's cos^2, a wall's depth into the lens. By default they are sixteen registers
// (H0 the nearest), generated here as straight code: they were arrays of MAXL indexed by a variable (the insertion's shifting, the layers' walk),
// which ANGLE's Direct3D 11 makes indexable temps (slow, spilled). HITS_ARRAY builds the shader with the array again, so a card can be timed both
// ways (dev/map-gpu-probe.html): a software card (SwiftShader) keeps an array on its stack and is faster with it.
const float HNONE = 1e30;
${hitsArray ? HITS_ARRAY_GLSL : HITS_REGISTERS_GLSL}

// bubbles3d.js shellAlpha and wallAlpha
float shellAlpha(float cos2, float n) {
  float s = 1.0 - cos2, glow = s * s * s * s, wisp = clamp((n - 0.38) / 0.34, 0.0, 1.0);
  return clamp(0.03 + 0.03 * n + wisp * (0.1 + 0.1 * s) + 0.42 * glow, 0.02, 0.8);
}
float wallAlpha(float wd, float n) {
  float g = 1.0 - wd, wisp = clamp((n - 0.38) / 0.34, 0.0, 1.0);
  return clamp(0.17 + 0.08 * n + wisp * 0.1 + 0.3 * g * g * g, 0.02, 0.7);
}
float rnd(float x) { return floor(x + 0.5); } // (Math.round)

// the filled territory (bubbles3d.js sdfAt, hiddenByFill, marchRegion)
float sdfR(vec4 R0, vec4 R1, vec3 p, int ch) {
  float h = R0.w;
  vec3 q = (p - R0.xyz) / h;
  if (!(q.x >= 0.0 && q.y >= 0.0 && q.z >= 0.0 && q.x < R1.x - 1.0 && q.y < R1.y - 1.0 && q.z < R1.z - 1.0)) return SDF_RANGE * h;
  vec2 v = textureLod(uSdf, vec3((q.x + 0.5) / uAtlas.x, (q.y + 0.5) / uAtlas.y, (q.z + R1.w + 0.5) / uAtlas.z), 0.0).rg;
  return ((ch == 0 ? v.r : v.g) * 2.0 - 1.0) * SDF_RANGE * h;
}
bool hiddenByFill(int rStart, int rCount, vec3 p, vec3 outward) {
  for (int e = 0; e < rCount; e++) {
    int r = idxAt(rStart + e);
    vec4 R0 = fetch(uReg, 4 * r), R1 = fetch(uReg, 4 * r + 1);
    if (sdfR(R0, R1, p + HIDE_CELLS * R0.w * outward, 0) < 0.0) return true;
  }
  return false;
}
// one axis of the ray's slab through a region's box: false where the ray misses it on this axis alone
bool slab(float lo, float up, float dk, inout float t0, inout float t1) {
  if (abs(dk) < 1e-12) return !(lo > 0.0 || up < 0.0);
  float ta = lo / dk, tb = up / dk;
  if (ta > tb) { float q = ta; ta = tb; tb = q; }
  t0 = max(t0, ta); t1 = min(t1, tb);
  return true;
}
void marchRegion(int r, vec3 d, float a) {
  vec4 R0 = fetch(uReg, 4 * r), R1 = fetch(uReg, 4 * r + 1), R2 = fetch(uReg, 4 * r + 2);
  float h = R0.w, dl = sqrt(a);
  vec3 lo = R0.xyz, up = R0.xyz + (R1.xyz - 1.0) * h;
  float t0 = NEAR, t1 = 1e30;
  if (!slab(lo.x, up.x, d.x, t0, t1) || !slab(lo.y, up.y, d.y, t0, t1) || !slab(lo.z, up.z, d.z, t0, t1)) return;
  if (t0 >= t1) return;
  float minStep = 0.35 * h / dl, rej = REJECT_CELLS * h, t = t0, d0 = sdfR(R0, R1, t * d, 0);
  for (int it = 0; it < 400; it++) {
    if (t >= t1) break;
    float tn = min(t1, t + max(minStep, 0.9 * abs(d0) / dl)), d1 = sdfR(R0, R1, tn * d, 0);
    if ((d0 < 0.0) == (d1 < 0.0)) { t = tn; d0 = d1; continue; }
    float ta = t, tb = tn, db = d1;
    bool neg = d0 < 0.0;
    for (int q = 0; q < 5; q++) { float tm = 0.5 * (ta + tb), dm = sdfR(R0, R1, tm * d, 0); if ((dm < 0.0) == neg) ta = tm; else { tb = tm; db = dm; } }
    float th = 0.5 * (ta + tb);
    vec3 p = th * d;
    if (sdfR(R0, R1, p, 1) >= rej) { // (not on a sphere's own skin: that is the sphere's)
      float e = 0.6 * h;
      vec3 g = vec3(sdfR(R0, R1, p + vec3(e, 0.0, 0.0), 0) - sdfR(R0, R1, p - vec3(e, 0.0, 0.0), 0), sdfR(R0, R1, p + vec3(0.0, e, 0.0), 0) - sdfR(R0, R1, p - vec3(0.0, e, 0.0), 0), sdfR(R0, R1, p + vec3(0.0, 0.0, e), 0) - sdfR(R0, R1, p - vec3(0.0, 0.0, e), 0));
      float g2 = dot(g, g), dn = dot(g, d);
      int owner = int(R2.z), cS = int(R2.x), cN = int(R2.y);
      if (cN > 0) {
        float best = 1e30;
        for (int q = 0; q < cN; q++) {
          int m = idxAt(cS + q);
          vec4 M = fetch(uSph, 2 * m);
          vec3 ev = p - M.xyz;
          float pw = dot(ev, ev) - M.w;
          if (pw < best) { best = pw; owner = m; }
        }
      }
      addHit(th, 0, owner, g2 > 0.0 ? min(1.0, dn * dn / (g2 * a)) : 1.0);
    }
    t = tb; d0 = db;
  }
}

#ifndef SHADE
// the smooth unions: the blended field of a group's spheres, marched
int gMem[MAXG]; vec4 gC[MAXG]; float gA[MAXG], gM0[MAXG], gM1[MAXG]; // (a member's radius and the ray's span inside its reach)
// The ray only meets a few of a group's members at a time (each one's reach is a stretch of the ray), so the march's field is
// worked out over those alone: the members sorted by where their stretch begins (gOrd), and the live ones (gAct) the ones whose
// stretch has begun by the step's end and not yet ended before its start. The rest stand at 1e9, as a member out of its reach
// always did, so every number is the one the full loop over the group gave (only the order a few floats are added in moves).
int gOrd[MAXG], gAct[MAXG], gLv[MAXG]; int gNa = 0, gNx = 0;
float groupField(vec3 p, int nm, float t) { // (only the members whose reach the ray is in at t count; none: the reach itself)
  float m = 1e30;
  for (int i = 0; i < MAXG; i++) {
    if (i >= gNa) break;
    int q = gAct[i];
    if (t < gM0[q] || t > gM1[q]) { gA[q] = 1e9; continue; }
    float d = length(p - gC[q].xyz) - gC[q].w; gA[q] = d; m = min(m, d);
  }
  if (m == 1e30) return uReach;
  float S = 0.0;
  for (int i = 0; i < MAXG; i++) { if (i >= gNa) break; float w = uK - (gA[gAct[i]] - m); if (w > 0.0) S += w * w; }
  return m - (S - uK * uK) / (4.0 * uK);
}
const int FEW = 6; // a group this small is looped whole, as it always was: sorting it and keeping its live ones would cost more than it saves
void groupSort(int nm) { // (the members by the start of their stretch, none live yet)
  if (nm <= FEW) {
    for (int q = 0; q < FEW; q++) { if (q >= nm) break; gA[q] = 1e9; gAct[q] = q; }
    gNa = nm; gNx = nm;
    return;
  }
  for (int q = 0; q < MAXG; q++) {
    if (q >= nm) break;
    gA[q] = 1e9;
    int at = q; float key = gM0[q];
    while (at > 0 && gM0[gOrd[at - 1]] > key) { gOrd[at] = gOrd[at - 1]; at--; }
    gOrd[at] = q;
  }
  gNa = 0; gNx = 0;
}
void groupLive(int nm, float t, float tn) { // (the live members for a step from t to tn: those whose stretch ended before t leave, those whose stretch begins by tn join)
  if (nm <= FEW) return;
  int k = 0;
  for (int i = 0; i < MAXG; i++) { if (i >= gNa) break; int q = gAct[i]; if (gM1[q] < t) gA[q] = 1e9; else gAct[k++] = q; }
  gNa = k;
  for (int i = 0; i < MAXG; i++) { if (gNx >= nm || gM0[gOrd[gNx]] > tn) break; gAct[gNa++] = gOrd[gNx++]; }
}
// A crossing found by the march (a surface of the group's blended field) is kept as the layer it makes. That is the dear part
// (the members again, the neighbors of each for a foreign bubble, the normal), and it is the same for every crossing, so the
// march only notes where it found them (the place and which way the field was going) and the notes are worked through together:
// when a ray's few places are full and when its march is over. (A card runs a warp's rays in step: worked where they are found,
// a crossing in any one of its rays held all the others up for it, a few dozen times in a march; worked together it costs the
// most crossings any one of them found.)
const int NB = 4;
float gPT[NB], gPN[NB];
void crossings(int np, int nm, vec3 d, float a, float dl, int rStart, int rCount) {
  for (int c = 0; c < NB; c++) {
    if (c >= np) break;
    float th = gPT[c]; bool neg = gPN[c] > 0.0;
    vec3 p = th * d;
    int nl = 0, own = 0; float m = 1e30;
    for (int q = 0; q < MAXG; q++) { // (the members whose reach the ray is in at th, in the group's order: the field's value there and its nearest)
      if (q >= nm) break;
      if (th < gM0[q] || th > gM1[q]) continue;
      float dq = length(p - gC[q].xyz) - gC[q].w; gA[q] = dq; gLv[nl++] = q;
      if (dq < m) { m = dq; own = q; }
    }
    if (nl == 0) continue;
    bool ok = true;
    for (int e = 0; e < MAXG && ok; e++) { // (inside a foreign sphere: that side of a wall is its)
      if (e >= nl) break;
      int q = gLv[e];
      if (gA[q] - m >= uK) continue;
      vec4 Bi = fetch(uSph, 2 * gMem[q] + 1);
      int s0 = int(Bi.y), sn = int(Bi.z);
      for (int u = 0; u < sn; u++) { int jn = idxAt(s0 + u); vec4 J = fetch(uSph, 2 * jn); vec3 ev = p - J.xyz; if (dot(ev, ev) < J.w && fetch(uSph, 2 * jn + 1).x != Bi.x) { ok = false; break; } } // (a sphere of its own faction is the group's)
    }
    if (ok && rCount > 0 && hiddenByFill(rStart, rCount, p, (neg ? 1.0 : -1.0) * d / dl)) ok = false;
    if (ok) {
      float wo = 0.0;
      for (int e = 0; e < MAXG; e++) { if (e >= nl) break; int q = gLv[e]; if (q != own) { float w = uK - (gA[q] - m); if (w > 0.0) wo += w; } }
      vec3 g = vec3(0.0);
      for (int e = 0; e < MAXG; e++) {
        if (e >= nl) break;
        int q = gLv[e];
        float w = q == own ? 1.0 - wo / (2.0 * uK) : max(0.0, uK - (gA[q] - m)) / (2.0 * uK);
        if (w == 0.0) continue;
        vec3 ev = p - gC[q].xyz;
        g += w * ev / max(length(ev), 1e-20);
      }
      float g2 = dot(g, g), dn = dot(g, d);
      addHit(th, 0, gMem[own], g2 > 0.0 ? min(1.0, dn * dn / (g2 * a)) : 1.0);
    }
  }
}
void marchGroup(int nm, float t0, float t1, vec3 d, float a, int rStart, int rCount) {
  float dl = sqrt(a), minStep = SM_MIN_STEP / dl, t = t0;
  groupSort(nm); groupLive(nm, t, t);
  float d0 = groupField(t * d, nm, t);
  int np = 0;
  for (int it = 0; it < SM_ITER; it++) {
    if (t >= t1) break;
    float tn = min(t1, t + max(minStep, SM_STEP * abs(d0) / dl));
    groupLive(nm, t, tn);
    float d1 = groupField(tn * d, nm, tn);
    if ((d0 < 0.0) == (d1 < 0.0)) { t = tn; d0 = d1; continue; }
    float ta = t, tb = tn, db = d1;
    bool neg = d0 < 0.0;
    for (int q = 0; q < SM_BISECT; q++) { float tm = 0.5 * (ta + tb), dm = groupField(tm * d, nm, tm); if ((dm < 0.0) == neg) ta = tm; else { tb = tm; db = dm; } }
    if (np == NB) { crossings(np, nm, d, a, dl, rStart, rCount); np = 0; }
    gPT[np] = 0.5 * (ta + tb); gPN[np] = neg ? 1.0 : -1.0; np++;
    t = tb; d0 = db;
  }
  if (np > 0) crossings(np, nm, d, a, dl, rStart, rCount);
}

#endif

#ifdef SHADE
// bubbles3d.js shadeCos2: the blended normal at the point p on sphere i (m = 0, so w_j = k - a_j for each neighbor within the blend)
float shadeCos2(int i, vec4 A, vec3 p, vec3 d, float a) {
  vec4 N = fetch(uSph, 2 * uN + i);
  int s0 = int(N.x), sn = int(N.y);
  float wo = 0.0;
  vec3 g = vec3(0.0);
  for (int u = 0; u < sn; u++) {
    int j = idxAt(s0 + u);
    vec4 J = fetch(uSph, 2 * j);
    vec3 e = p - J.xyz;
    float l = length(e);
    if (l == 0.0) l = 1.0;
    float w = uK - (l - sqrt(J.w));
    if (w <= 0.0) continue;
    wo += w; g += (w / (2.0 * uK * l)) * e;
  }
  g += ((1.0 - wo / (2.0 * uK)) / sqrt(A.w)) * (p - A.xyz);
  float g2 = dot(g, g), dn = dot(g, d);
  return g2 > 0.0 ? min(1.0, dn * dn / (g2 * a)) : 1.0;
}
#endif

void main() {
  outColor = vec4(0.0);
  // This texel of the picture's texture is a block of uStep x uStep picture pixels (the window's, from its top left corner, the last ones cut
  // short at its edge): one ray through the block's middle, as the processor casts one per block (bubbles3d.js renderScene: x + step / 2),
  // the texture then scaled up whole by the blit. At uStep 1 it is every pixel's own ray.
  int lx = int(gl_FragCoord.x), ly = uLow.y - 1 - int(gl_FragCoord.y); // (the texel's column, and its row from the top)
  float xc = uView.x + float(lx * uStep) + 0.5 * float(uStep), yc = uView.y + float(ly * uStep) + 0.5 * float(uStep);
  ivec2 tile = clamp(ivec2((int(xc) - int(uView.x)) / uTilePx, (int(yc) - int(uView.y)) / uTilePx), ivec2(0), textureSize(uTile, 0) - 1); // (the tile of the pixel the ray goes through)
  vec4 T0 = texelFetch(uTile, tile, 0);
  int sStart = int(T0.x), sCount = int(T0.y), wStart = int(T0.z), wCount = int(T0.w);
  vec4 RT = texelFetch(uRTile, tile, 0);
  int rStart = int(RT.x), rCount = int(RT.y), gStart = int(RT.z), gCount = int(RT.w);
  if (sCount == 0 && rCount == 0 && gCount == 0) return;
  float sx = (xc - uC.x) / uFoc, sy = (yc - uC.y) / uFoc;
  vec3 d = uF + sx * uR - sy * uU;
  float a = dot(d, d);

  // the spheres' surfaces: a hit is the boundary where it is inside no neighbor
  for (int e = 0; e < sCount; e++) {
    int i = idxAt(sStart + e);
    vec4 A = fetch(uSph, 2 * i), B = fetch(uSph, 2 * i + 1);
    float b = dot(A.xyz, d), t0 = b / a;
    vec3 q = A.xyz - t0 * d;
    float h2 = A.w - dot(q, q);
    if (h2 <= 0.0) continue;
    float s = sqrt(h2 / a);
    int nbS = int(B.y), nbN = int(B.z);
    for (int side = 0; side < 2; side++) {
      float t = side == 1 ? t0 + s : t0 - s;
      if (t < NEAR) continue;
      vec3 p = t * d;
      bool ok = true;
      for (int k = 0; k < nbN; k++) {
        vec4 J = fetch(uSph, 2 * idxAt(nbS + k));
        vec3 ev = p - J.xyz;
        if (dot(ev, ev) < J.w) { ok = false; break; } // (inside another bubble: not the boundary)
      }
      if (ok && rCount > 0 && hiddenByFill(rStart, rCount, p, side == 1 ? d / sqrt(a) : -d / sqrt(a))) ok = false; // (filled territory just outside: the inner side of a pocket, the facing sides of a bridged gap)
#ifdef SHADE
      if (ok) addHit(t, 0, i, B.w >= 0.0 ? shadeCos2(i, A, p, d, a) : h2 / A.w); // (a blended sphere: the blended normal's cos^2)
#else
      if (ok) addHit(t, 0, i, h2 / A.w);
#endif
    }
  }
  // the walls: the radical plane where it lies inside the lens, and no third bubble's cell holds the point
  for (int e = 0; e < wCount; e++) {
    int w = idxAt(wStart + e);
    vec4 A = fetch(uWall, 2 * w), B = fetch(uWall, 2 * w + 1);
    float dn = dot(d, A.xyz);
    if (dn > -1e-12 && dn < 1e-12) continue;
    float t = A.w / dn;
    if (t < NEAR) continue;
    int i = int(B.x), j = int(B.y);
    vec3 p = t * d;
    vec4 Si = fetch(uSph, 2 * i), Sj = fetch(uSph, 2 * j);
    vec3 ev = p - Si.xyz;
    float pw = dot(ev, ev) - Si.w;
    int rg = int(B.w);
    bool ok = true;
    float wd;
    if (rg == 0) {
      if (pw >= 0.0) continue; // outside the lens
      for (int pass = 0; pass < 2 && ok; pass++) {
        vec4 So = pass == 0 ? fetch(uSph, 2 * i + 1) : fetch(uSph, 2 * j + 1);
        int nbS = int(So.y), nbN = int(So.z);
        for (int k = 0; k < nbN; k++) {
          int m = idxAt(nbS + k);
          if (m == i || m == j) continue;
          vec4 M = fetch(uSph, 2 * m);
          ev = p - M.xyz;
          if (dot(ev, ev) - M.w < pw) { ok = false; break; } // (a third bubble's cell holds it)
        }
      }
      wd = clamp(pw / B.z, 0.0, 1.0);
    } else { // a wall inside filled territory: where the plane lies in K (the lens is the lens wall's) and no other candidate's cell holds it
      if (pw < 0.0) continue;
      int r = rg - 1;
      vec4 R0 = fetch(uReg, 4 * r), R1 = fetch(uReg, 4 * r + 1), R2 = fetch(uReg, 4 * r + 2);
      float dk = sdfR(R0, R1, p, 0);
      if (dk >= 0.0) continue;
      int cS = int(R2.x), cN = int(R2.y);
      for (int k = 0; k < cN; k++) {
        int m = idxAt(cS + k);
        if (m == i || m == j) continue;
        vec4 M = fetch(uSph, 2 * m);
        ev = p - M.xyz;
        if (dot(ev, ev) - M.w < pw) { ok = false; break; }
      }
      wd = clamp(-dk / WALL_DEPTH, 0.0, 1.0);
    }
    int wenc = int((B.w - float(rg)) * 4.0 + 0.5);
    if (ok && wenc > 0) { // (a face of an enclosed faction's cell: its own shell layer, then the lit wall over it)
      float wn2 = dot(A.xyz, A.xyz);
      addHit(t, 0, wenc == 1 ? i : j, wn2 > 0.0 ? min(1.0, dn * dn / (wn2 * a)) : 1.0);
    }
    if (ok) addHit(t, 1, w, wd);
  }
#ifndef SHADE
  if (gCount > 0) { // the blended groups: each one's spheres whose reach the ray enters, marched as one field
    int done[MAXGR];
    for (int nd = 0; nd < MAXGR; nd++) {
      float cur = -2.0, t0 = 1e30, t1 = -1e30;
      int nm = 0;
      for (int e = 0; e < gCount; e++) {
        if (nm >= MAXG) break;
        int i = idxAt(gStart + e);
        vec4 B = fetch(uSph, 2 * i + 1);
        float g = B.w;
        if (cur < -1.0) { bool seen = false; for (int q = 0; q < MAXGR; q++) { if (q >= nd) break; if (float(done[q]) == g) { seen = true; break; } } if (seen) continue; }
        else if (g != cur) continue;
        vec4 A = fetch(uSph, 2 * i);
        float R = sqrt(A.w) + uReach, b = dot(A.xyz, d), ta0 = b / a;
        vec3 q3 = A.xyz - ta0 * d;
        float h2 = R * R - dot(q3, q3);
        if (h2 <= 0.0) continue;
        float s = sqrt(h2 / a);
        if (ta0 + s < NEAR) continue;
        cur = g; gMem[nm] = i; gC[nm] = vec4(A.xyz, sqrt(A.w)); gM0[nm] = ta0 - s; gM1[nm] = ta0 + s; nm++;
        t0 = min(t0, ta0 - s); t1 = max(t1, ta0 + s);
      }
      if (cur < -1.0) break;
      done[nd] = int(cur);
      marchGroup(nm, max(NEAR, t0), t1, d, a, rStart, rCount);
    }
  }
#endif
  for (int e = 0; e < rCount; e++) marchRegion(idxAt(rStart + e), d, a); // (the filled territory's own surfaces)
  if (NO_HITS) return;

  // the layers, front to back, as glass
  float T = 1.0;
  vec3 col = vec3(0.0);
  for (int q = 0; q < MAXL; q++) {
${hitsArray ? '    if (q >= nhh) break;\n    vec3 hit = HA[q];' : '    if (NO_HITS) break;\n    vec3 hit = H0; // (the nearest left)'}
    int which = int(hit.y) >> 1; // (its sphere or wall, its kind, its own number)
    bool wall = (int(hit.y) & 1) == 1;
    float hv = hit.z;
    vec3 pd = hit.x * d;
    float n = 0.65 * textureLod(uVol, (uCl0 + pd * SCALE0 + 0.5) / VOLN, 0.0).r + 0.35 * textureLod(uVol, (uCl1 + pd * SCALE1 + 0.5) / VOLN, 0.0).r;
    float al = wall ? wallAlpha(hv, n) : shellAlpha(hv, n);
    float lvl = max(1.0, rnd(al * STEPS));
    int li = min(3, max(0, (int(lvl) - 4) / 2));
    vec3 c;
    if (wall) {
      vec4 B = fetch(uWall, 2 * which + 1);
      vec3 ca = texelFetch(uFac, ivec2(int(fetch(uSph, 2 * int(B.x) + 1).x), 0), 0).rgb, cb = texelFetch(uFac, ivec2(int(fetch(uSph, 2 * int(B.y) + 1).x), 0), 0).rgb;
      int enc = int((B.w - floor(B.w)) * 4.0 + 0.5); // (a wall that cuts an enclosed faction out: mostly its color)
      if (enc > 0) { vec3 m = ENC_MIX * (enc == 1 ? ca : cb) + (1.0 - ENC_MIX) * (enc == 1 ? cb : ca); c = m + (255.0 - m) * (whiteMix(li) + ENC_WALL_WHITE); }
      else { vec3 m = (ca + cb) * 0.5; c = m + (255.0 - m) * (whiteMix(li) + WALL_WHITE); }
    } else {
      vec3 f = texelFetch(uFac, ivec2(int(fetch(uSph, 2 * which + 1).x), 0), 0).rgb;
      c = f + (255.0 - f) * whiteMix(li);
    }
    float w = T * lvl / STEPS;
    col += w * c;
    T *= 1.0 - lvl / STEPS;
    if (T < 0.03) break;
${hitsArray ? '' : '    popHit();'}
  }
  float A = 1.0 - T, qa = max(1.0, rnd(A * STEPS)), alpha = qa / STEPS;
  outColor = vec4(col / A / 255.0 * alpha, alpha); // (premultiplied, as the canvas is made)
}`;

/** The shader, for a smooth mode (shade: the blended normals on the hard spheres, else the smooth unions marched exactly) and the hits as registers or an array (see above). */
export const bubblesFragment = ({ shade = true, hitsArray = false } = {}) => `#version 300 es${shade ? '\n#define SHADE' : ''}${fsBody(hitsArray)}`;
/** The shader with the smooth unions marched exactly (smoothMode 'march'). */
export const BUBBLES_FS = bubblesFragment({ shade: false });
/** The shader without the march: the blended spheres keep their hits and the blended normal shades them (smoothMode 'shade': the processor's default). */
export const BUBBLES_FS_SHADE = bubblesFragment({ shade: true });
