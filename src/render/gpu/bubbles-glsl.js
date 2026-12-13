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
// The numbers shared with the processor's (the steps, the cloud's scales, the whites) come from bubbles3d.js and
// bubbletex.js as the shader is built, so they can't drift apart.
import { BUBBLE_STEPS, VOL } from '../bubbletex.js';
import { SCALE0, SCALE1, WHITE_MIX, WALL_WHITE } from '../bubbles3d.js';
import { SDF_RANGE, HIDE_CELLS, REJECT_CELLS, WALL_DEPTH } from '../bubblefill.js';
import { TEXW, MAX_LAYERS } from './bubbles-pack.js';

const fl = (x) => (Number.isInteger(x) ? `${x}.0` : String(x));

/** One triangle covering the canvas, from the vertex's index alone (no buffers). */
export const BUBBLES_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;

export const BUBBLES_FS = `#version 300 es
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
const float WHITE_MIX[4] = float[4](${WHITE_MIX.map(fl).join(', ')});

uniform sampler2D uSph;   // 2 texels a sphere: [m, r^2] [faction, its neighbors' first index, count]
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
uniform float uH;         // the picture's height (px)
uniform int uTilePx;      // a tile's side (px)
uniform vec3 uCl0, uCl1;  // the cloud layers' voxel coordinates at the eye (wrapped), drift included

out vec4 outColor;

vec4 fetch(sampler2D s, int k) { return texelFetch(s, ivec2(k & TEXW_MASK, k >> TEXW_BITS), 0); }
int idxAt(int k) { return int(texelFetch(uIdx, ivec2(k & TEXW_MASK, k >> TEXW_BITS), 0).r); }

// the kept hits, nearest first: depth, kind (0 shell, 1 wall), which (a sphere, a wall), and the layer's own number
// (a shell's cos^2, a wall's depth into the lens)
float ht[MAXL]; int hk[MAXL]; int hi[MAXL]; float hv[MAXL]; int nh = 0;
void addHit(float t, int k, int i, float v) {
  int pos = nh;
  if (nh == MAXL) { if (t >= ht[MAXL - 1]) return; pos = MAXL - 1; } else nh++;
  while (pos > 0 && ht[pos - 1] > t) { ht[pos] = ht[pos - 1]; hk[pos] = hk[pos - 1]; hi[pos] = hi[pos - 1]; hv[pos] = hv[pos - 1]; pos--; }
  ht[pos] = t; hk[pos] = k; hi[pos] = i; hv[pos] = v;
}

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
void marchRegion(int r, vec3 d, float a) {
  vec4 R0 = fetch(uReg, 4 * r), R1 = fetch(uReg, 4 * r + 1), R2 = fetch(uReg, 4 * r + 2);
  float h = R0.w, dl = sqrt(a);
  vec3 lo = R0.xyz, up = R0.xyz + (R1.xyz - 1.0) * h;
  float t0 = NEAR, t1 = 1e30;
  for (int k = 0; k < 3; k++) {
    float dk = d[k];
    if (abs(dk) < 1e-12) { if (lo[k] > 0.0 || up[k] < 0.0) return; continue; }
    float ta = lo[k] / dk, tb = up[k] / dk;
    if (ta > tb) { float q = ta; ta = tb; tb = q; }
    t0 = max(t0, ta); t1 = min(t1, tb);
  }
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


void main() {
  outColor = vec4(0.0);
  int px = int(gl_FragCoord.x), py = int(uH - gl_FragCoord.y); // the pixel's column and its row from the top
  if (float(px) < uView.x || float(px) >= uView.z || float(py) < uView.y || float(py) >= uView.w) return;
  ivec2 tile = ivec2((px - int(uView.x)) / uTilePx, (py - int(uView.y)) / uTilePx);
  vec4 T0 = texelFetch(uTile, tile, 0);
  int sStart = int(T0.x), sCount = int(T0.y), wStart = int(T0.z), wCount = int(T0.w);
  vec4 RT = texelFetch(uRTile, tile, 0);
  int rStart = int(RT.x), rCount = int(RT.y);
  if (sCount == 0 && rCount == 0) return;
  float sx = (gl_FragCoord.x - uC.x) / uFoc, sy = (uH - gl_FragCoord.y - uC.y) / uFoc;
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
      if (ok) addHit(t, 0, i, h2 / A.w);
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
    if (ok) addHit(t, 1, w, wd);
  }
  for (int e = 0; e < rCount; e++) marchRegion(idxAt(rStart + e), d, a); // (the filled territory's own surfaces)
  if (nh == 0) return;

  // the layers, front to back, as glass
  float T = 1.0;
  vec3 col = vec3(0.0);
  for (int q = 0; q < MAXL; q++) {
    if (q >= nh) break;
    vec3 pd = ht[q] * d;
    float n = 0.65 * textureLod(uVol, (uCl0 + pd * SCALE0 + 0.5) / VOLN, 0.0).r + 0.35 * textureLod(uVol, (uCl1 + pd * SCALE1 + 0.5) / VOLN, 0.0).r;
    bool wall = hk[q] == 1;
    float al = wall ? wallAlpha(hv[q], n) : shellAlpha(hv[q], n);
    float lvl = max(1.0, rnd(al * STEPS));
    int li = min(3, max(0, (int(lvl) - 4) / 2));
    vec3 c;
    if (wall) {
      vec4 B = fetch(uWall, 2 * hi[q] + 1);
      vec3 ca = texelFetch(uFac, ivec2(int(fetch(uSph, 2 * int(B.x) + 1).x), 0), 0).rgb, cb = texelFetch(uFac, ivec2(int(fetch(uSph, 2 * int(B.y) + 1).x), 0), 0).rgb;
      vec3 m = (ca + cb) * 0.5;
      c = m + (255.0 - m) * (WHITE_MIX[li] + WALL_WHITE);
    } else {
      vec3 f = texelFetch(uFac, ivec2(int(fetch(uSph, 2 * hi[q] + 1).x), 0), 0).rgb;
      c = f + (255.0 - f) * WHITE_MIX[li];
    }
    float w = T * lvl / STEPS;
    col += w * c;
    T *= 1.0 - lvl / STEPS;
    if (T < 0.03) break;
  }
  float A = 1.0 - T, qa = max(1.0, rnd(A * STEPS)), alpha = qa / STEPS;
  outColor = vec4(col / A / 255.0 * alpha, alpha); // (premultiplied, as the canvas is made)
}`;
