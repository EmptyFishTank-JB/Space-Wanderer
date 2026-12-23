// The wind sea's FFT on the graphics card (GLSL ES 3.00): the shaders of sea-gfft.js's passes, drawn by gpu-sea-draw.js as full-screen triangles (gpu-sea-glsl.js TRI_VS). All four read the grids
// side by side in one atlas, four across and two down (sea-gfft.js ATLAS): a tile is a patch's one cascade, layer 2 k + c.
//   SPECTRUM  each wave of a grid turned to the moment from the drawn heights (a texture) and the loop's phase: the eight fields' spectra, two complex numbers a target
//   STEP      one Stockham radix-2 pass along the rows or the columns
//   FOAM      where the sway folds the surface now, over what it folded before, faded (a ping-pong: the foam that lingers)
//   ASSEMBLE  a tile's surface for the sea's shaders: the heights, the slopes at the point the sway moves each texel to, the foam; and the slopes' second moment, the sway and its Jacobian
// sea-gfft.js has each pass's arithmetic in JS (spectrumTexel, stockham, assembleTexel), which the tests hold to the processor's transform.
import { FFT_N, CHOP, SEA_LOOP } from './sea-fft.js';
import { ATLAS } from './sea-gfft.js';

const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
#define N ${FFT_N}
#define COLS ${ATLAS.cols}
#define TILES ${ATLAS.tiles}
const float TAU = 6.283185307179586;
`;
const PAIR = `
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
`;

export const FFT_FS_SPECTRUM = `${HEAD}${PAIR}
uniform sampler2D uH0;                // (a re, a im, the frequency's turns a loop, 0)
uniform vec4 uTile[TILES];            // (2 pi / L, texel m, 1: slopes by transform, 1: live)
uniform float uPhase;                 // the moment's place in the ${SEA_LOOP} s loop, 0..1
float fd4(float t) { return abs(t) < 1e-9 ? 1.0 : (8.0 * sin(t) - sin(2.0 * t)) / (6.0 * t); }
// two real fields' spectra A and B packed as A + i B
vec2 pk(vec2 A, vec2 B) { return vec2(A.x - B.y, A.y + B.x); }
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy), tile = P / N, ij = P - tile * N;
  vec4 T = uTile[tile.y * COLS + tile.x];
  o0 = vec4(0.0); o1 = vec4(0.0);
  if (T.w < 0.5) return;
  ivec2 m = (ivec2(N) - ij) % N;
  vec4 a = texelFetch(uH0, tile * N + ij, 0), b = texelFetch(uH0, tile * N + m, 0);
  if (a.z < 0.5) return;              // (no wave of this length on the grid)
  float ph = TAU * fract(a.z * uPhase), c = cos(ph), s = sin(ph);
  float Hr = a.x * c + a.y * s + b.x * c + b.y * s, Hi = a.y * c - a.x * s - b.y * c + b.x * s;
  int ii = ij.x < N / 2 ? ij.x : ij.x - N, jj = ij.y < N / 2 ? ij.y : ij.y - N;
  float kx = float(ii) * T.x, ky = float(jj) * T.x, k = length(vec2(kx, ky)), ux = kx / k, uy = ky / k;
  float fx = fd4(kx * T.y), fy = fd4(ky * T.y);
  float gx = T.z > 0.5 ? kx : kx * fx, gy = T.z > 0.5 ? ky : ky * fy;
  vec2 H = vec2(Hr, Hi), iH = vec2(-Hi, Hr);
  o0 = vec4(pk(H, ux * iH), pk(uy * iH, gx * iH));
  o1 = vec4(pk(gy * iH, -kx * fx * ux * H), pk(-ky * fy * uy * H, -ky * fy * ux * H));
}`;

export const FFT_FS_STEP = `${HEAD}${PAIR}
uniform sampler2D uS0, uS1;
uniform int uNs, uAxis;               // the sub-transform's size; 0 along rows, 1 along columns
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy), tile = P / N, ij = P - tile * N;
  int idx = uAxis == 0 ? ij.x : ij.y, base = (idx / (2 * uNs)) * uNs, off = idx % uNs, i0 = base + off, i1 = i0 + N / 2;
  float ang = TAU * float(idx % (2 * uNs)) / float(2 * uNs), c = cos(ang), s = sin(ang);
  ivec2 a = tile * N + (uAxis == 0 ? ivec2(i0, ij.y) : ivec2(ij.x, i0)), b = tile * N + (uAxis == 0 ? ivec2(i1, ij.y) : ivec2(ij.x, i1));
  vec4 x0 = texelFetch(uS0, a, 0), x1 = texelFetch(uS0, b, 0), y0 = texelFetch(uS1, a, 0), y1 = texelFetch(uS1, b, 0);
  o0 = x0 + vec4(c * x1.r - s * x1.g, s * x1.r + c * x1.g, c * x1.b - s * x1.a, s * x1.b + c * x1.a);
  o1 = y0 + vec4(c * y1.r - s * y1.g, s * y1.r + c * y1.g, c * y1.b - s * y1.a, s * y1.b + c * y1.a);
}`;

/** The Jacobian of the sway from the transform's targets (dDx/dx in s1.g, dDy/dy in s1.b, dDx/dy in s1.a). */
const JAC = `
float jacobian(vec4 b) { float A = 1.0 + ${CHOP} * b.g, D = 1.0 + ${CHOP} * b.b, B = ${CHOP} * b.a; return A * D - B * B; }
`;

export const FFT_FS_FOAM = `${HEAD}
uniform sampler2D uS1, uPrev;
uniform vec4 uFoam[TILES];            // (the fold's bias, its softness, what's left of the foam after this step, 1: forget what came before)
out vec4 oFoam;
${JAC}
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy), tile = P / N;
  vec4 F = uFoam[tile.y * COLS + tile.x];
  float v = F.y > 0.0 ? clamp((F.x - jacobian(texelFetch(uS1, P, 0))) / F.y, 0.0, 1.0) : 0.0;
  float prev = F.w > 0.5 ? 0.0 : texelFetch(uPrev, P, 0).r * F.z;
  oFoam = vec4(max(v, prev), 0.0, 0.0, 1.0);
}`;

export const FFT_FS_ASSEMBLE = `${HEAD}${PAIR}
uniform sampler2D uS0, uS1, uFoamTex;
uniform ivec2 uAt;                    // the tile's corner in the atlas
${JAC}
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy) + uAt;
  vec4 a = texelFetch(uS0, P, 0), b = texelFetch(uS1, P, 0);
  float det = jacobian(b), dc = max(det, 0.2), A = 1.0 + ${CHOP} * b.g, D = 1.0 + ${CHOP} * b.b, B = ${CHOP} * b.a, gx = a.a, gy = b.r;
  float sx = (D * gx - B * gy) / dc, sy = (-B * gx + A * gy) / dc;
  o0 = vec4(a.r, sx, sy, texelFetch(uFoamTex, P, 0).r);
  o1 = vec4(sx * sx + sy * sy, ${CHOP} * a.g, ${CHOP} * a.b, det);
}`;
