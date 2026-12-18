// The near ground on the graphics card (GLSL ES 3.00, WebGL2): render.js ground() and detail() drawn into the one GPU frame (gpu-ground.js says what and why). Programs:
//   GROUND_VS + GROUND_FS  the rings of triangles, one instanced draw: a ring an instance, a triangle three vertices from the vertex's index alone (the corners, the normal and the
//                          albedo in the static table, the grain's phase in the frame's record); the light (sunSoft's feathered terminator, the starlight floor, the racers' lamps, the
//                          haze toward the star) is the processor's per triangle, in the vertex shader; the grain is laid per pixel, read nearest as Raster.tri reads it
//   ROCK_VS + ROCK_FS      the boulders and stones: an instance a rock, its facets from the shape table (rocks.js rockOf), lit per facet as detail() lights them
//   PLANT_VS + FLAT_FS     the tufts, shrubs and trees: five triangles from the instance alone
// Every constant is the processor's: lighting.js's GLSL, scatter.js's lobe, the near plane (raster.js). Depth is the raster's own (1/z in meters, the same encoding every pass of the
// frame writes: frame.js).
import { GLSL_LIGHT } from './lighting.js';
import { AIR_GLSL } from '../render/scatter.js';
import { NEAR } from '../walk/raster.js';
import { SH, GROUND_VEC4, TRIS, MAX_GRIDS, MAX_LAMPS, SHAPE_TINT, SHAPE_HEAD, MAX_FACETS } from './gpu-ground.js';
import { GRAIN } from './grain.js';
import { CLOUD_NODES, CLOUD_NODES_H } from './gpu-clouds.js';

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
const DEFS = [
  ...Object.entries(SH).filter(([k]) => k !== 'N').map(([k, v]) => `#define SH_${k} ${v}`),
  `#define GR_N ${GROUND_VEC4}`, `#define TRIS ${TRIS}`, `#define MAXG ${MAX_GRIDS}`, `#define MAXL ${MAX_LAMPS}`, `#define S_NEAR ${f(NEAR)}`, `#define GRAIN ${f(GRAIN)}`,
  `#define CLOUD_NODES ${CLOUD_NODES}.0`, `#define CLOUD_NODES_H ${CLOUD_NODES_H}.0`, `#define SHAPE_TINT ${SHAPE_TINT}`, `#define SHAPE_HEAD ${SHAPE_HEAD}`, `#define MAXF ${MAX_FACETS}`,
].join('\n');

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DArray;
precision highp usampler2D;
${DEFS}
${GLSL_LIGHT}
${AIR_GLSL}
layout(std140) uniform Ground { vec4 uG[GR_N]; };
`;

/** The camera's projection of an eye-relative point (body frame, meters): clip coordinates, the view depth in w (the near plane at S_NEAR, as the processor clips). */
const PROJECT = `
vec4 project(vec3 rel) {
  float zf = dot(rel, uG[SH_CF].xyz);
  return vec4(dot(rel, uG[SH_CR].xyz) * 2.0 * uG[SH_VIEW].z / uG[SH_VIEW].x, -dot(rel, uG[SH_CU].xyz) * 2.0 * uG[SH_VIEW].z / uG[SH_VIEW].y, zf - 2.0 * S_NEAR, zf);
}
const vec4 GONE = vec4(0.0, 0.0, -2.0, 1.0);
`;

/** The pixel's own light in the rings' fragment shader (the card's only): each racer's lamp by cone and range and how squarely the surface faces it, at this pixel; the clouds' shadow (a coarse field by screen position) on the star's part. */
const FX_PIXEL = `
  int fl = int(uG[SH_VIEW].w + 0.5);
  if ((fl & 2) != 0) {
    vec2 cu = (gl_FragCoord.xy / uG[SH_VIEW].xy) * vec2(CLOUD_NODES, CLOUD_NODES_H);
    float cl = texture(uCloud, (cu + 0.5) / (vec2(CLOUD_NODES, CLOUD_NODES_H) + 1.0)).r;
    tint -= (1.0 - cl) * vSunK;
  }
  if ((fl & 1) != 0) {
    int nl = int(uG[SH_NL].x + 0.5);
    float lp = 0.0;
    for (int l = 0; l < MAXL; l++) {
      if (l >= nl) break;
      vec4 a = uG[SH_LAMPS + 2 * l], b = uG[SH_LAMPS + 2 * l + 1];
      vec3 v = vPos - a.xyz;
      float dl = length(v);
      if (dl > a.w || dl < 0.01) continue;
      lp += b.w * lsRange(dl, a.w, 0.3) * lsCone(dot(v, b.xyz) / dl, 0.3125, 0.9375) * clamp(-dot(v, vN) / dl + 0.3, 0.0, 1.0);
    }
    tint += vLampK * lp;
  }`;


/** The card's own water look on the ground (stage 3b: nothing in the processor's frame): a river as water, the shore's wet sand. Takes the pixel's color c (land, lit and grained) and returns it with them laid in. */
const WATER_LOOK = `
  if (vW.x > 0.0 || vW.y > 0.0) {
    // the shore's sand, wet where the water's side begins: darker and a little cooler, a sheen toward the sky (the sea's own pass draws the water over the sunk side)
    float wet = smoothstep(0.08, 0.7, vW.y);
    c = mix(c, c * vec3(0.66, 0.68, 0.72), wet);
    // a river: water where the corners' weight is past half, the land's color kept for the bank. Fresnel sky, the star's glint, a lighter shallow at the bank, a lace of foam at its edge
    float wr = vW.x, water = smoothstep(0.4, 0.6, wr);
    if (wr > 0.38) {
      vec3 v = normalize(vPW);
      float mu = clamp(-dot(v, vUp), 0.03, 1.0), fr = 0.02 + 0.98 * pow(1.0 - mu, 5.0);
      vec3 Ls = uG[SH_LB].xyz, sky = uG[SH_HZ].w > 0.5 ? uG[SH_HZC].xyz * 1.4 : vec3(6.0, 8.0, 12.0);
      float deepK = mix(1.18, 0.78, smoothstep(0.6, 1.0, wr));
      vec3 cwat = vWC * deepK * (1.0 - fr) + sky * fr;
      float up = max(dot(vUp, Ls), 0.0), gl = pow(max(dot(reflect(v, vUp), Ls), 0.0), 140.0) * smoothstep(0.0, 0.12, up) * 210.0;
      cwat += vec3(gl);
      float edge = smoothstep(0.38, 0.44, wr) * (1.0 - smoothstep(0.46, 0.56, wr));
      cwat = mix(cwat, vec3(235.0, 240.0, 240.0) * clamp(0.25 + up, 0.0, 1.0), edge * 0.45);
      c = mix(c, min(vec3(255.0), floor(cwat)), water);
    }
  }`;

/** The rings' triangles. */
/** The rings' vertex shader; fx: the lamps' pools and the clouds' shadows are the pixel's (the card's only: the fragment shader), the vertex keeps the star's and the haze. */
export const groundVS = (fx) => `${HEAD}${PROJECT}
uniform highp sampler2DArray uStat;  // RGBA32F, STAT_TEXELS wide, TRIS tall, a layer a ring
uniform highp sampler2D uDyn;        // RGBA32F, DYN_TEXELS wide, MAXG * TRIS tall
flat out vec3 vTint;
flat out vec4 vBase;
flat out vec4 vM;
flat out float vMode;
flat out vec2 vNeg;
out vec2 vD;
out vec2 vW;          // the water's weight at each corner (the river's, the sea's), by the card's own look: smooth over the triangle
flat out vec3 vWC;    // the river's water, lit and hazed as the triangle is
flat out vec3 vUp;
out vec3 vPW;         // the point eye-relative (the view's ray for the water's sky)
${fx ? 'flat out vec3 vSunK;\nflat out vec3 vLampK;\nflat out vec3 vN;\nout vec3 vPos;' : ''}
void main() {
  int vid = gl_VertexID, tri = vid / 3, corner = vid - tri * 3, slot = gl_InstanceID;
  vec4 grid = uG[SH_GRIDS + slot];
  vec4 rec2 = texelFetch(uDyn, ivec2(2, slot * TRIS + tri), 0);
  if (rec2.x < 0.5) { gl_Position = GONE; ${fx ? 'vSunK = vec3(0.0); vLampK = vec3(0.0); vN = vec3(0.0); vPos = vec3(0.0);' : ''} vTint = vec3(0.0); vBase = vec4(0.0); vM = vec4(0.0); vMode = 0.0; vNeg = vec2(0.0); vD = vec2(0.0); vW = vec2(0.0); vWC = vec3(0.0); vUp = vec3(0.0); vPW = vec3(0.0); return; }
  int layer = int(grid.w + 0.5);
  vec4 s0 = texelFetch(uStat, ivec3(0, tri, layer), 0), s1 = texelFetch(uStat, ivec3(1, tri, layer), 0), s2 = texelFetch(uStat, ivec3(2, tri, layer), 0);
  vec3 nn = texelFetch(uStat, ivec3(3, tri, layer), 0).xyz, cc = texelFetch(uStat, ivec3(5, tri, layer), 0).xyz;
  vec4 mm = texelFetch(uStat, ivec3(6, tri, layer), 0);
  vec4 r0 = texelFetch(uDyn, ivec2(0, slot * TRIS + tri), 0), r1 = texelFetch(uDyn, ivec2(1, slot * TRIS + tri), 0);
  vec3 cen = grid.xyz, A = cen + s0.xyz;
  vec3 P = corner == 0 ? s0.xyz : (corner == 1 ? s1.xyz : s2.xyz);
  // the light, as render.js ground() works it for a triangle: the star through sunSoft's feathered terminator, the starlight floor, the racers' lamps
  vec3 Lb = uG[SH_LB].xyz;
  float lam = dot(nn, Lb);
  float lit = 0.06 + lsSunSoft((lam * 1.2 - 0.09) / 1.05);
  float sunT = lit - 0.06;
  int nl = int(uG[SH_NL].x + 0.5);
  ${fx ? 'nl = 0;' : ''}
  for (int l = 0; l < MAXL; l++) {
    if (l >= nl) break;
    vec4 a = uG[SH_LAMPS + 2 * l], b = uG[SH_LAMPS + 2 * l + 1];
    vec3 v = A - a.xyz;
    float dl = length(v);
    if (dl > a.w || dl < 0.01) continue;
    float cone = lsCone(dot(v, b.xyz) / dl, 0.3125, 0.9375), face = clamp(-dot(v, nn) / dl + 0.3, 0.0, 1.0);
    lit += b.w * lsRange(dl, a.w, 0.3) * cone * face;
  }
  vec3 c = cc * lit;
  // the haze toward the star, over the distance (the air's, or a thin one's)
  float hz = 0.0;
  if (uG[SH_HZ].w > 0.5) {
    float dA = max(length(A), 1e-9), dist = dA / 1000.0;
    hz = pow(clamp(dist / (uG[SH_HZ].x * 1.2), 0.0, 1.0), 1.6) * uG[SH_HZ].y;
    float hk = 1.0 + FS_HAZE * uG[SH_HZ].z * fsFwd(FS_G, dot(A, Lb) / dA);
    c = mix(c, uG[SH_HZC].xyz * hk, hz);
  }
  vTint = c;
  // the water in the triangle (stage 3b): the corners' river and sea bits, the river's water color lit as the land is (the card's own look: gpu-coast.test.mjs)
  int wb = int(s2.w + 0.5);
  vW = vec2(float(((wb >> corner) & 1)), float(((wb >> (3 + corner)) & 1)));
  vec3 cw = vec3(60.0, 110.0, 150.0) * 0.95 * lit;
  if (uG[SH_HZ].w > 0.5) cw = mix(cw, uG[SH_HZC].xyz * (1.0 + FS_HAZE * uG[SH_HZ].z * fsFwd(FS_G, dot(A, Lb) / max(length(A), 1e-9))), hz);
  vWC = cw; vUp = texelFetch(uStat, ivec3(4, tri, layer), 0).xyz; vPW = cen + P;
  ${fx ? 'vSunK = cc * sunT * (1.0 - hz); vLampK = cc * (1.0 - hz); vN = nn; vPos = cen + P;' : ''}
  vMode = (hz < 0.6 && (wb & 1) == 0) ? 1.0 : 0.0;
  vBase = r0; vM = mm; vNeg = rec2.zw;
  vD = corner == 0 ? vec2(0.0) : (corner == 1 ? r1.xy : r1.zw);
  gl_Position = project(cen + P);
}`;

/** The grain, a pixel at a time (fx: with the racers' lamps' pools worked per pixel, and the clouds' shadow on the star's light). */
export const groundFS = (fx) => `${HEAD}
uniform highp sampler2D uBaseZ;
uniform highp usampler2D uGrain;
uniform highp usampler2D uBroad;
${'/*Z_GLSL*/'}
flat in vec3 vTint;
flat in vec4 vBase;
flat in vec4 vM;
flat in float vMode;
flat in vec2 vNeg;
in vec2 vD;
in vec2 vW;
flat in vec3 vWC;
flat in vec3 vUp;
in vec3 vPW;
${fx ? 'flat in vec3 vSunK;\nflat in vec3 vLampK;\nflat in vec3 vN;\nin vec3 vPos;\nuniform highp sampler2D uCloud;' : ''}
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  float iz = gl_FragCoord.w;
  if (iz <= zDecode(texelFetch(uBaseZ, P, 0))) discard;
  vec3 tint = vTint;
  ${fx ? FX_PIXEL : ''}
  vec3 c;
  if (vMode > 0.5) {
    // the first grain by the triangle's own meters, the second over it at its own scale and turn: Raster.tri's texel and its (a * b) >> 7
    float tu = vBase.x + vD.x, tv = vBase.y + vD.y;
    int ix = int(vNeg.x > 0.5 ? ceil(tu) : floor(tu)) & 63, iy = int(vNeg.y > 0.5 ? ceil(tv) : floor(tv)) & 63;
    int dd = int(texelFetch(uGrain, ivec2(ix, iy), 0).r);
    float su = vBase.z + vM.x * vD.x + vM.y * vD.y, sv = vBase.w + vM.z * vD.x + vM.w * vD.y;
    int cx = int(floor(su)) & 63, cy = int(floor(sv)) & 63;
    dd = (dd * int(texelFetch(uBroad, ivec2(cx, cy), 0).r)) >> 7;
    c = min(vec3(255.0), floor(tint / 128.0 * float(dd)));
  } else c = floor(clamp(tint, 0.0, 255.0));
  ${WATER_LOOK}
  oColor = vec4(c / 255.0, 1.0);
  oDepth = zEncode(iz);
  gl_FragDepth = iz / (1.0 + iz);
}`;
export const GROUND_VS = groundVS(false), GROUND_FS = groundFS(false);

/** The rocks: an instance each, its facets from the shape table. */
export const ROCK_VS = `${HEAD}${PROJECT}
uniform highp sampler2D uShapes;   // RGBA32F: a row a shape (corners, tints, header)
uniform highp sampler2D uRocks;    // RGBA32F: INST_TEXELS wide, a row an instance
flat out vec3 vTint;
flat out float vMode;
out vec2 vUV;
vec3 corner3(int row, int k) { return texelFetch(uShapes, ivec2(k, row), 0).xyz; }
void main() {
  int vid = gl_VertexID, f = vid / 3, corner = vid - f * 3, inst = gl_InstanceID;
  vec4 i0 = texelFetch(uRocks, ivec2(0, inst), 0), i1 = texelFetch(uRocks, ivec2(1, inst), 0), i2 = texelFetch(uRocks, ivec2(2, inst), 0), i3 = texelFetch(uRocks, ivec2(3, inst), 0), i4 = texelFetch(uRocks, ivec2(4, inst), 0);
  int row = int(i0.w + 0.5);
  vec4 head = texelFetch(uShapes, ivec2(SHAPE_HEAD, row), 0);
  int N = int(head.x + 0.5);
  bool near = i1.w > 0.5;
  int nf = near ? 3 * N : N;
  if (f >= nf) { gl_Position = GONE; vTint = vec3(0.0); vMode = 0.0; vUV = vec2(0.0); return; }
  int ia, ib, ic, top = 2 * N;
  if (near) {
    int k = f / 3, t = f - k * 3, k1 = (k + 1) % N;
    if (t == 0) { ia = k; ib = k1; ic = N + k1; } else if (t == 1) { ia = k; ib = N + k1; ic = N + k; } else { ia = N + k; ib = N + k1; ic = top; }
  } else { ia = f; ib = (f + 1) % N; ic = top; }
  vec3 La = corner3(row, ia), Lb = corner3(row, ib), Lc = corner3(row, ic);
  vec3 east = i1.xyz, north = i2.xyz, up = i3.xyz, rel = i0.xyz;
  vec3 A = rel + east * La.x + north * La.y + up * La.z, B = rel + east * Lb.x + north * Lb.y + up * Lb.z, C = rel + east * Lc.x + north * Lc.y + up * Lc.z;
  vec3 n = cross(B - A, C - A);
  n *= 1.0 / max(length(n), 1e-12);
  vec3 mid = rel + up * (head.y * 0.3);
  if (dot(n, (A + B + C) / 3.0 - mid) < 0.0) n = -n;
  if (dot(n, A) > 0.0) { gl_Position = GONE; vTint = vec3(0.0); vMode = 0.0; vUV = vec2(0.0); return; }
  vec3 tn = texelFetch(uShapes, ivec2(SHAPE_TINT + (near ? f : 3 * N + f), row), 0).xyz;
  float lam = dot(n, uG[SH_LB].xyz), upk = dot(n, up);
  vec3 cf = mix(i4.xyz * tn, uG[SH_LAND].xyz, clamp(upk - 0.35, 0.0, 1.0) * 0.35);
  vTint = cf * (0.18 + 0.95 * lsSunSoft((lam * 1.2 - 0.09) / 1.05) + 0.1 * clamp(upk, 0.0, 1.0));
  vMode = near ? 1.0 : 0.0;
  // the facet's own grain: laid by the two axes its plane lies nearest, a tile to the rock's size
  float lx = dot(n, east), ly = dot(n, north), ax = abs(lx), ay = abs(ly), az = abs(upk);
  int d = ax > ay ? (ax > az ? 0 : 2) : (ay > az ? 1 : 2);
  int pa = d == 0 ? 1 : 0, pb = d == 2 ? 1 : 2;
  vec3 Lk = corner == 0 ? La : (corner == 1 ? Lb : Lc);
  float S = GRAIN / i2.w;
  vUV = vec2(Lk[pa] * S + i3.w, Lk[pb] * S + i4.w);
  gl_Position = project(corner == 0 ? A : (corner == 1 ? B : C));
}`;

export const ROCK_FS = `${HEAD}
uniform highp sampler2D uBaseZ;
uniform highp usampler2D uRockGrain;
${'/*Z_GLSL*/'}
flat in vec3 vTint;
flat in float vMode;
in vec2 vUV;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  float iz = gl_FragCoord.w;
  if (iz <= zDecode(texelFetch(uBaseZ, P, 0))) discard;
  vec3 c;
  if (vMode > 0.5) {
    // (the processor's texel: the whole part toward zero, wrapped)
    int ix = int(vUV.x) & 63, iy = int(vUV.y) & 63;
    float dd = float(texelFetch(uRockGrain, ivec2(ix, iy), 0).r);
    c = min(vec3(255.0), floor(vTint / 128.0 * dd));
  } else c = floor(clamp(vTint, 0.0, 255.0));
  oColor = vec4(c / 255.0, 1.0);
  oDepth = zEncode(iz);
  gl_FragDepth = iz / (1.0 + iz);
}`;

/** The plants: two crossed blades and, on the tall ones, a three-sided crown. */
export const PLANT_VS = `${HEAD}${PROJECT}
uniform highp sampler2D uPlants;
flat out vec3 vTint;
flat out float vMode;
out vec2 vUV;
void main() {
  int vid = gl_VertexID, f = vid / 3, corner = vid - f * 3, inst = gl_InstanceID;
  vec4 i0 = texelFetch(uPlants, ivec2(0, inst), 0), i1 = texelFetch(uPlants, ivec2(1, inst), 0), i2 = texelFetch(uPlants, ivec2(2, inst), 0), i3 = texelFetch(uPlants, ivec2(3, inst), 0), i4 = texelFetch(uPlants, ivec2(4, inst), 0);
  bool tree = i1.w > 0.5;
  if (f >= 2 && !tree) { gl_Position = GONE; vTint = vec3(0.0); vMode = 0.0; vUV = vec2(0.0); return; }
  float s0 = i0.w, a = i2.w;
  vec3 east = i1.xyz, north = i2.xyz, up = i3.xyz;
  vec3 q[3];
  float k = 1.0;
  if (f < 2) {
    float b = a + (f == 1 ? 1.5707963267948966 : 0.0), cb = cos(b) * s0 * 0.4, sb = sin(b) * s0 * 0.4;
    q[0] = vec3(cb, sb, 0.0); q[1] = vec3(-cb, -sb, 0.0); q[2] = vec3(0.0, 0.0, s0);
  } else {
    float b = float(f - 2) * 2.0943951023931953;
    q[0] = vec3(0.0, 0.0, s0 * 1.3); q[1] = vec3(cos(b) * s0 * 0.5, sin(b) * s0 * 0.5, s0 * 0.75); q[2] = vec3(cos(b + 2.1) * s0 * 0.5, sin(b + 2.1) * s0 * 0.5, s0 * 0.75);
    k = 0.8;
  }
  vec3 A = i0.xyz + east * q[0].x + north * q[0].y + up * q[0].z, B = i0.xyz + east * q[1].x + north * q[1].y + up * q[1].z, C = i0.xyz + east * q[2].x + north * q[2].y + up * q[2].z;
  vec3 n = normalize(cross(B - A, C - A));
  float lam = abs(dot(n, uG[SH_LB].xyz));
  vTint = i4.xyz * k * (0.12 + 0.95 * lam);
  vMode = 0.0; vUV = vec2(0.0);
  gl_Position = project(corner == 0 ? A : (corner == 1 ? B : C));
}`;

export const FLAT_FS = `${HEAD}
uniform highp sampler2D uBaseZ;
${'/*Z_GLSL*/'}
flat in vec3 vTint;
flat in float vMode;
in vec2 vUV;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  float iz = gl_FragCoord.w;
  if (iz <= zDecode(texelFetch(uBaseZ, P, 0))) discard;
  oColor = vec4(floor(clamp(vTint, 0.0, 255.0)) / 255.0, 1.0);
  oDepth = zEncode(iz);
  gl_FragDepth = iz / (1.0 + iz);
}`;
