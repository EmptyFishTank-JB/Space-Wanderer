// The walked interior on the graphics card: the helm's bridge, and any room seen from aboard with the view outside behind its glass. The walk's raster (raster.js) writes its
// triangles down instead of filling them (record mode: screen x, y, 1/z, u/z, v/z and the material, the very corners tri() would fill), hull3d.js writes down the hull round the
// glass, and this draws them into a picture of the frame's size on the card, inside the flight's own GPU frame (render-post.js gpuTail, o.cover with `card`), where it is laid over
// the view outside as the processor's canvas was. The steps, all on the card, nothing read back:
//   1. the hull: flat triangles by their depth (nearest wins), as renderShip's z-buffer did;
//   2. the interior over it: its own depth, textured triangles (nearest texel, perspective-correct from u/z, v/z, the holes of a texture let through, the shade as tri()'s
//      whole-number arithmetic) and flat ones; its 1/z kept beside the color, 0 where it drew nothing (the hull and the glass);
//   3. the graphics settings' depth effects on the interior's own pixels (walk/render.js post, render/post.js): ambient occlusion on the picture's grid, smoothed, then the fog
//      toward the average color of the interior's pixels (every seventh, as averageColor), summed on the card in two small passes;
//   4. the room's tint and the heat's strobe over the whole (the canvas's fillRect, source-over), the result premultiplied, as a canvas upload would have been.
//   A fight's flashes (raster.js plotFx) are drawn after step 2, against its depth; what is drawn on the picture after the view (the gun in your hand) after step 4.
// The textures (the walls' plating, the live back walls, the furniture's faces, the people's sprites) go into one atlas, each sent once: by its object, and the small ones by their
// texels (the sprites and the lift's panel are new objects every frame with the same picture). A full atlas starts again with the frame's own.
// Anything wrong (no WebGL2, no float color buffers, a shader that won't build, an error) and the card does not take the frame: the walk fills the same triangles on the processor.
// Importable in Node: nothing runs on load but the warm-up's registration.
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk, gpuFeatureOn } from '../render/gpu/context.js';
import { residency } from '../render/gpu/residency.js';

const MAX_FAILS = 3;
/** Whether the pass times itself on the card (the check tool turns it on). */
export const INTERIOR_TIMER = { on: false };
/**
 * Floats a triangle (one instance each): x0, y0, x1, y1 | x2, y2, mode (0 flat, 1 clamped, 2 wrapping), shade (tri()'s 0..) | the reference point rx, ry, e, 0 |
 * the weights' planes about it: w0, dw0/dx, dw0/dy, w1 | dw1/dx, dw1/dy, w2, dw2/dx | dw2/dy, 1/z, d(1/z)/dx, d(1/z)/dy | u/z, its two slopes, atlas x | v/z, its two slopes, atlas y |
 * texture w, h | the flat color (four bytes, the last word). The planes are worked out here in doubles, about a point on the screen near the triangle (planes()): the shader then
 * only adds small terms, so its single floats land on tri()'s texel where the corners themselves are far off the screen (a wall cut at the near plane, seen down its length:
 * evaluated from the corners in single floats, about one pixel in a hundred took the next texel there, docs/engine/walk-perf.md).
 */
const VF = 35;
/** Textures up to this many texels are known by their picture (a hash of the texels), bigger ones by their object. */
const HASH_MAX = 1 << 14;
/** The depth: 1/z is written as (1/z) / IZ_SPAN (1/z at most 1 / 0.05 m = 20), the greater nearer: a float's precision is then relative to 1/z itself, as tri()'s comparison of 1/z is (written as 1 - (1/z) / IZ_SPAN, near 1.0, it told 1/z apart only to about 4e-6, and faces nearly in one plane, a door's leaf in its wall, tied on the card where tri() saw the nearer: docs/engine/walk-perf.md). */
const IZ_SPAN = 64;
/**
 * The depth's lowest TIE_BITS mantissa bits dropped (a step of 2^-16 of 1/z, about 1.5e-5 of it): faces in one plane (a box face flush with a wall, two people's cards on one spot) then tie
 * exactly and the first drawn keeps the pixel, as tri() keeps it (its doubles split them, if at all, by rounding noise far below a float's); the card's single floats split them by
 * one rounding step either way, a strip or a speckle of the later face showing through (a fight's corridor: 158 pixels of a still, 1 after). The smallest offset the game draws a face
 * by (4 mm: a door's lamp, a lid over its well) is 1.5e-5 of the distance out to 270 m: still told apart. The flashes' test and the 1/z the effects use are not rounded.
 */
const TIE_BITS = 7, TIE_MASK = (~((1 << TIE_BITS) - 1)) >>> 0;

// Each triangle is drawn grown by a pixel round (its corners moved out along the weights, so the rasterizer's own snapping and edge rule never leave a pixel out), and every pixel is
// tested in the fragment shader exactly as the processor's tri() tests it: the three edge weights at the pixel's center, in down to -e; 1/z, u/z and v/z from those weights. So the
// card takes the very pixels the processor's raster took, whatever its subpixel precision.
const DRAW_VS = `#version 300 es
precision highp float;
uniform vec2 uSize;
layout(location = 0) in vec4 aP0; // x0, y0, x1, y1
layout(location = 1) in vec4 aP1; // x2, y2, mode, shade
layout(location = 2) in vec4 aR;  // the reference point, e
layout(location = 3) in vec4 aW0; // w0, dw0/dx, dw0/dy, w1
layout(location = 4) in vec4 aW1; // dw1/dx, dw1/dy, w2, dw2/dx
layout(location = 5) in vec4 aW2; // dw2/dy, 1/z, its slopes
layout(location = 6) in vec4 aU;  // u/z, its slopes, atlas x
layout(location = 7) in vec4 aV;  // v/z, its slopes, atlas y
layout(location = 8) in vec2 aT;  // texture w, h
layout(location = 9) in vec4 aCol; // the flat color, 0..1
flat out vec4 vP1;
flat out vec4 vR;
flat out vec4 vW0;
flat out vec4 vW1;
flat out vec4 vW2;
flat out vec4 vU;
flat out vec4 vV;
flat out vec2 vT;
flat out vec4 vCol;
void main() {
  vec2 A = aP0.xy, B = aP0.zw, C = aP1.xy;
  float area = abs((B.x - A.x) * (C.y - A.y) - (B.y - A.y) * (C.x - A.x));
  // each edge moved out by a pixel: as weights, e_k = 1 px / the height over that edge (capped for a sliver)
  vec3 e = min(vec3(length(C - B), length(A - C), length(B - A)) / max(area, 1e-12), vec3(64.0));
  int k = gl_VertexID;
  vec3 w = k == 0 ? vec3(1.0 + e.y + e.z, -e.y, -e.z) : k == 1 ? vec3(-e.x, 1.0 + e.x + e.z, -e.z) : vec3(-e.x, -e.y, 1.0 + e.x + e.y);
  vec2 P = w.x * A + w.y * B + w.z * C;
  gl_Position = vec4(P / uSize * 2.0 - 1.0, 0.5, 1.0); // (texel row y is the picture's row y, as the frame's)
  vP1 = aP1; vR = aR; vW0 = aW0; vW1 = aW1; vW2 = aW2; vU = aU; vV = aV; vT = aT; vCol = aCol;
}`;
const DRAW_FS = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D uAtlas;
uniform float uHull; // 1: the hull (no 1/z kept: the interior's effects leave it alone)
flat in vec4 vP1;
flat in vec4 vR;
flat in vec4 vW0;
flat in vec4 vW1;
flat in vec4 vW2;
flat in vec4 vU;
flat in vec4 vV;
flat in vec2 vT;
flat in vec4 vCol;
layout(location = 0) out vec4 oC;
layout(location = 1) out vec4 oZ;
void main() {
  vec2 d = gl_FragCoord.xy - vR.xy; // (from the triangle's reference point: small numbers, the planes' own)
  float w0 = vW0.x + vW0.y * d.x + vW0.z * d.y, w1 = vW0.w + vW1.x * d.x + vW1.y * d.y, w2e = vW1.z + vW1.w * d.x + vW2.x * d.y;
  float E = -vR.z;
  if (w0 < E || w1 < E || w2e < E) discard;
  float iz = vW2.y + vW2.z * d.x + vW2.w * d.y;
  vec3 col;
  if (vP1.z < 0.5) col = floor(vCol.rgb * 255.0 + 0.5);
  else {
    int tw = int(vT.x), th = int(vT.y);
    int ix = int((vU.x + vU.y * d.x + vU.z * d.y) / iz), iy = int((vV.x + vV.y * d.x + vV.z * d.y) / iz); // (truncated toward zero, as tri()'s | 0)
    if (vP1.z > 1.5) { ix -= tw * int(floor(float(ix) / float(tw))); iy -= th * int(floor(float(iy) / float(th))); }
    ix = clamp(ix, 0, tw - 1); iy = clamp(iy, 0, th - 1);
    vec4 t = texelFetch(uAtlas, ivec2(int(vU.w) + ix, int(vV.w) + iy), 0);
    if (t.a * 255.0 < 127.5) discard; // (a hole: a door, a window, an empty corner of a sprite)
    vec3 bb = floor(t.rgb * 255.0 + 0.5);
    float sh = vP1.w;
    col = sh == 256.0 ? bb : min(vec3(255.0), floor(bb * sh / 256.0));
  }
  gl_FragDepth = uintBitsToFloat(floatBitsToUint(clamp(iz / ${IZ_SPAN}.0, 0.0, 1.0)) & ${TIE_MASK}u); // (nearest wins, the first drawn on a tie: tri()'s test, by GREATER; TIE_MASK below)
  oC = vec4(col / 255.0, 1.0);
  oZ = vec4(uHull > 0.5 ? 0.0 : iz, 0.0, 0.0, 0.0);
}`;
// A fight's flashes (raster.js plotFx's primitives) and the rectangles drawn on the picture after it (the gun in your hand): each an instance, a box of whole pixels; a disc's
// pixels kept where dd = ((x - px)^2 + (y - py)^2) / r2 is at most 1, its color by the same thresholds as plotFx (x, y the pixel's own whole numbers, as plotFx's loop has them).
// The flashes are tested against the interior's depth as plotFx tests them (1/z no farther than what is there less 1e-4: GEQUAL against (1/z + 1e-4) / IZ_SPAN) and write
// neither depth nor 1/z (a flash hides nothing; the occlusion and the fog go by the surface behind it, as the processor's passes did).
const FX_VS = `#version 300 es
precision highp float;
uniform vec2 uSize;
layout(location = 0) in vec4 aBox;  // x0, y0, x1, y1 (pixel edges)
layout(location = 1) in vec4 aDisc; // px - x0, py - y0, r2, kind (0 a box, 1 a disc)
layout(location = 2) in vec2 aZ;    // the depth to test, 0
layout(location = 3) in vec4 aC0;
layout(location = 4) in vec4 aC1;
layout(location = 5) in vec4 aC2;
flat out vec4 vBox;
flat out vec4 vDisc;
flat out float vZ;
flat out vec4 vC0;
flat out vec4 vC1;
flat out vec4 vC2;
void main() {
  int k = gl_VertexID;
  vec2 P = vec2(k == 1 || k == 2 || k == 4 ? aBox.z : aBox.x, k == 2 || k == 4 || k == 5 ? aBox.w : aBox.y);
  gl_Position = vec4(P / uSize * 2.0 - 1.0, 0.5, 1.0);
  vBox = aBox; vDisc = aDisc; vZ = aZ.x; vC0 = aC0; vC1 = aC1; vC2 = aC2;
}`;
const FX_FS = `#version 300 es
precision highp float;
flat in vec4 vBox;
flat in vec4 vDisc;
flat in float vZ;
flat in vec4 vC0;
flat in vec4 vC1;
flat in vec4 vC2;
layout(location = 0) out vec4 oC;
void main() {
  vec4 c = vC0;
  if (vDisc.w > 0.5) {
    vec2 q = floor(gl_FragCoord.xy) - vBox.xy - vDisc.xy;
    float dd = (q.x * q.x + q.y * q.y) / vDisc.z;
    if (dd > 1.0) discard;
    c = dd < 0.25 ? vC0 : dd < 0.7 ? vC1 : vC2;
  }
  gl_FragDepth = clamp(vZ, 0.0, 1.0);
  oC = vec4(c.rgb, 1.0);
}`;
/** Floats an fx instance: the box (4), the disc (4), the depth and a spare, the three colors' words. */
const FXF = 13;
const TRI_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
`;
// ambient occlusion, per cell of the picture's grid (render/post.js aoPass, rule for rule): pairs of points opposite each other round the cell's pixel
const AO_FS = `${HEAD}
uniform sampler2D uZ;
uniform vec4 uAo; // focal, radius, scale s, 0
out vec4 o;
void main() {
  ivec2 N = textureSize(uZ, 0), g = ivec2(gl_FragCoord.xy);
  int s = int(uAo.z);
  int x = min(N.x - 1, g.x * s + (s >> 1)), y = min(N.y - 1, g.y * s + (s >> 1));
  float iz = texelFetch(uZ, ivec2(x, y), 0).r, occ = 0.0;
  if (iz > 0.0) {
    float r = clamp(uAo.x * uAo.y * iz, 1.5 * float(s), 9.0 * float(s));
    float nearZ = iz * 1.6, inv = 1.0 / (2.0 * iz);
    vec2 D[4] = vec2[4](vec2(1.0, 0.0), vec2(0.0, 1.0), vec2(0.7071, 0.7071), vec2(0.7071, -0.7071));
    for (int j = 0; j < 4; j++) {
      int ox = int(floor(D[j].x * r + 0.5)), oy = int(floor(D[j].y * r + 0.5));
      if (x - ox < 0 || x + ox < 0 || x - ox >= N.x || x + ox >= N.x || y - oy < 0 || y + oy < 0 || y - oy >= N.y || y + oy >= N.y) continue;
      float za = texelFetch(uZ, ivec2(x + ox, y + oy), 0).r, zb = texelFetch(uZ, ivec2(x - ox, y - oy), 0).r;
      if (za <= 0.0 || zb <= 0.0 || za > nearZ || zb > nearZ) continue;
      float e = (za + zb) * inv - 1.004;
      if (e > 0.0) occ += e > 1.0 / 9.0 ? 1.0 : e * 9.0;
    }
    occ *= 0.25;
  }
  o = vec4(occ, 0.0, 0.0, 0.0);
}`;
const SMOOTH_FS = `${HEAD}
uniform sampler2D uA;
out vec4 o;
void main() {
  ivec2 N = textureSize(uA, 0), g = ivec2(gl_FragCoord.xy);
  float sum = 0.0, c = 0.0;
  for (int yy = -1; yy <= 1; yy++) for (int xx = -1; xx <= 1; xx++) { ivec2 q = g + ivec2(xx, yy); if (q.x >= 0 && q.y >= 0 && q.x < N.x && q.y < N.y) { sum += texelFetch(uA, q, 0).r; c += 1.0; } }
  o = vec4(sum / c, 0.0, 0.0, 0.0);
}`;
// the occlusion put on the interior's pixels (bytes, rounded as the processor's clamped bytes are)
const APPLY_FS = `${HEAD}
uniform sampler2D uC, uZ, uT;
uniform vec4 uAo; // 0, 0, scale s, k
out vec4 o;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 c = texelFetch(uC, P, 0);
  float iz = texelFetch(uZ, P, 0).r;
  if (iz > 0.0) {
    float a = texelFetch(uT, P / int(uAo.z), 0).r;
    if (a > 0.001) c.rgb = floor(floor(c.rgb * 255.0 + 0.5) * (1.0 - uAo.w * a) + 0.5) / 255.0;
  }
  o = c;
}`;
// the average color of the interior's pixels, every seventh (render/post.js averageColor): 256 partial sums, then one
const SUM_FS = `${HEAD}
uniform sampler2D uC, uZ;
out vec4 o;
void main() {
  ivec2 N = textureSize(uC, 0);
  int idx = int(gl_FragCoord.y) * 16 + int(gl_FragCoord.x), total = N.x * N.y;
  vec4 s = vec4(0.0);
  for (int j = 0; j < 8192; j++) {
    int k = 7 * (idx + 256 * j);
    if (k >= total) break;
    ivec2 q = ivec2(k % N.x, k / N.x);
    if (texelFetch(uZ, q, 0).r > 0.0) s += vec4(floor(texelFetch(uC, q, 0).rgb * 255.0 + 0.5), 1.0);
  }
  o = s;
}`;
const SUM2_FS = `${HEAD}
uniform sampler2D uS;
out vec4 o;
void main() {
  vec4 s = vec4(0.0);
  for (int y = 0; y < 16; y++) for (int x = 0; x < 16; x++) s += texelFetch(uS, ivec2(x, y), 0);
  o = s;
}`;
// the end: the fog on the interior's pixels, the tints over the whole, premultiplied
const END_FS = `${HEAD}
uniform sampler2D uC, uZ, uAvg;
uniform vec4 uFog; // on, near, far, max
uniform float uPow;
uniform vec4 uTint0, uTint1; // rgb 0..1, alpha (0: none)
out vec4 o;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 c = texelFetch(uC, P, 0);
  float iz = texelFetch(uZ, P, 0).r;
  vec3 b = floor(c.rgb * 255.0 + 0.5);
  if (uFog.x > 0.5 && iz > 0.0) {
    vec4 s = texelFetch(uAvg, ivec2(0, 0), 0);
    float t = (1.0 / iz - uFog.y) / (uFog.z - uFog.y);
    if (s.a > 0.0 && t > 0.0) {
      float f = uFog.w * pow((t >= 1.0 ? 256.0 : floor(t * 256.0)) / 256.0, uPow);
      b = floor(b + (s.rgb / s.a - b) * f + 0.5);
    }
  }
  vec4 r = vec4(b / 255.0 * c.a, c.a);
  r = vec4(uTint0.rgb * uTint0.a, uTint0.a) + r * (1.0 - uTint0.a);
  r = vec4(uTint1.rgb * uTint1.a, uTint1.a) + r * (1.0 - uTint1.a);
  o = r;
}`;

/**
 * A triangle's weights and its 1/z, u/z and v/z as planes about a reference point (the middle of its box, kept on the w x h picture), written into V from o: rx, ry, (e, 0 left to the
 * caller), w0, dw0/dx, dw0/dy, w1, dw1/dx, dw1/dy, w2, dw2/dx, dw2/dy, 1/z and its slopes, u/z and its slopes (one float skipped for the atlas x), v/z and its slopes. The weights
 * are tri()'s edge functions over the area (w2 the third edge's own, the one its test uses); 1/z, u/z and v/z interpolate with 1 - w0 - w1 as tri() does. Corners: [x, y, 1/z, u/z, v/z]
 * (the hull's [x, y, z]: 1/z from z, no texels). Exported for the tests.
 */
export function planes(V, o, A, B, C, hull, W, H) {
  const ax = A[0], ay = A[1], bx = B[0], by = B[1], cx = C[0], cy = C[1];
  const ia = 1 / ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
  const clampTo = (v, hi) => (v < 0 ? 0 : v > hi ? hi : v);
  const rx = clampTo((Math.min(ax, bx, cx) + Math.max(ax, bx, cx)) / 2, W), ry = clampTo((Math.min(ay, by, cy) + Math.max(ay, by, cy)) / 2, H);
  const w0 = ((cx - bx) * (ry - by) - (cy - by) * (rx - bx)) * ia, w0x = -(cy - by) * ia, w0y = (cx - bx) * ia;
  const w1 = ((ax - cx) * (ry - cy) - (ay - cy) * (rx - cx)) * ia, w1x = -(ay - cy) * ia, w1y = (ax - cx) * ia;
  const w2 = ((bx - ax) * (ry - ay) - (by - ay) * (rx - ax)) * ia, w2x = -(by - ay) * ia, w2y = (bx - ax) * ia;
  const lin = (k, pa, pb, pc) => { V[k] = w0 * pa + w1 * pb + (1 - w0 - w1) * pc; V[k + 1] = w0x * (pa - pc) + w1x * (pb - pc); V[k + 2] = w0y * (pa - pc) + w1y * (pb - pc); };
  V[o] = rx; V[o + 1] = ry;
  V[o + 4] = w0; V[o + 5] = w0x; V[o + 6] = w0y; V[o + 7] = w1;
  V[o + 8] = w1x; V[o + 9] = w1y; V[o + 10] = w2; V[o + 11] = w2x;
  V[o + 12] = w2y;
  if (hull) { lin(o + 13, 1 / A[2], 1 / B[2], 1 / C[2]); V[o + 16] = V[o + 17] = V[o + 18] = V[o + 20] = V[o + 21] = V[o + 22] = 0; }
  else { lin(o + 13, A[2], B[2], C[2]); lin(o + 16, A[3], B[3], C[3]); lin(o + 20, A[4], B[4], C[4]); }
}

function program(gl, vs, fs, what) {
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the interior's ${what} shader: ${gl.getShaderInfoLog(s)}`);
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`the interior's ${what} shader: ${gl.getProgramInfoLog(p)}`);
  return p;
}

/** An FNV-1a hash of a texture's texels and size (the small ones: known by their picture). */
export function texHash(t) {
  let h = 0x811c9dc5 ^ t.w ^ (t.h << 16) ^ (t.wrap ? 0x40000000 : 0);
  const d = t.data;
  for (let i = 0, n = t.w * t.h; i < n; i++) h = Math.imul(h ^ d[i], 0x01000193);
  return `${t.w}x${t.h}:${h >>> 0}`;
}

/**
 * The atlas's bookkeeping, on the processor (no GL: tested in Node): where each texture of the frame sits, which must be sent. Shelves, rows of the tallest texture in them. place(list)
 * takes the frame's textures and returns { slots: Map(tex -> [x, y]), send: [tex...], reset } or null where one will not fit even in an empty atlas.
 */
export class AtlasPlan {
  constructor(w, h) { this.w = w; this.h = h; this.start(); this.resets = 0; }
  start() { this.byKey = new Map(); this.byObj = new WeakMap(); this.bigSlots = new WeakMap(); this.shelves = []; this.y = 0; }
  key(t) {
    if (t.w * t.h > HASH_MAX) return t;
    let k = this.byObj.get(t);
    if (k === undefined || k.rev !== (t.rev | 0)) { k = { key: texHash(t), rev: t.rev | 0 }; this.byObj.set(t, k); } // (a texture refilled in place bumps its rev: hashed again)
    return k.key;
  }
  alloc(w, h) {
    for (const s of this.shelves) if (h <= s.h && s.x + w <= this.w) { const at = [s.x, s.y]; s.x += w; return at; }
    if (this.y + h > this.h || w > this.w) return null;
    const s = { y: this.y, h, x: w };
    this.shelves.push(s); this.y += h;
    return [0, s.y];
  }
  place(texs) {
    const slots = new Map(), send = [];
    let reset = false;
    for (let pass = 0; pass < 2; pass++) {
      let ok = true;
      for (const t of texs) {
        if (slots.has(t)) continue;
        const k = this.key(t), big = typeof k !== 'string';
        let e = big ? this.bigSlots.get(t) : this.byKey.get(k);
        if (!e || e.rev !== (t.rev | 0)) {
          const at = e ? e.at : this.alloc(t.w, t.h);
          if (!at) { ok = false; break; }
          e = { at, rev: t.rev | 0 };
          if (big) this.bigSlots.set(t, e); else this.byKey.set(k, e);
          send.push(t);
        }
        slots.set(t, e.at);
      }
      if (ok) return { slots, send, reset };
      if (pass === 1) return null;
      this.start(); this.resets++; reset = true; slots.clear(); send.length = 0; // (full: the frame's own textures from an empty atlas)
    }
    return null;
  }
}

/** Frames the interiors' atlas is kept unused before it is let go (about a minute at 60 fps): residency.js. */
export const IDLE_FRAMES = 3600;
export class InteriorCard {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0; this.error = '';
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('no float color buffers');
    this.prog = {
      draw: program(gl, DRAW_VS, DRAW_FS, 'draw'), ao: program(gl, TRI_VS, AO_FS, 'occlusion'), smooth: program(gl, TRI_VS, SMOOTH_FS, 'smoothing'),
      apply: program(gl, TRI_VS, APPLY_FS, 'occlusion'), sum: program(gl, TRI_VS, SUM_FS, 'average'), sum2: program(gl, TRI_VS, SUM2_FS, 'average'), end: program(gl, TRI_VS, END_FS, 'end'),
      fx: program(gl, FX_VS, FX_FS, 'flashes'),
    };
    this.u = {};
    for (const [n, p] of Object.entries(this.prog)) { const m = (this.u[n] = {}); for (const k of ['uSize', 'uAtlas', 'uHull', 'uZ', 'uAo', 'uA', 'uC', 'uT', 'uS', 'uAvg', 'uFog', 'uPow', 'uTint0', 'uTint1']) m[k] = gl.getUniformLocation(p, k); }
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.atlasW = Math.min(4096, max); this.atlasH = Math.min(2048, max);
    this.atlas = null; this.plan = new AtlasPlan(this.atlasW, this.atlasH);
    this.atlasNow(); // (made at the warm-up, as before; let go after a minute unused, made again at the next interior drawn: atlasNow)
    this.buf = gl.createBuffer(); this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    for (let i = 0; i < 8; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, VF * 4, i * 16); gl.vertexAttribDivisor(i, 1); }
    gl.enableVertexAttribArray(8); gl.vertexAttribPointer(8, 2, gl.FLOAT, false, VF * 4, 128); gl.vertexAttribDivisor(8, 1);
    gl.enableVertexAttribArray(9); gl.vertexAttribPointer(9, 4, gl.UNSIGNED_BYTE, true, VF * 4, 136); gl.vertexAttribDivisor(9, 1); // (the flat color's four bytes, the triangle's last word)
    gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.empty = gl.createVertexArray();
    // (a fight's flashes and the rectangles over the picture: their own instances, FXF floats each)
    this.fxBuf = gl.createBuffer(); this.fxVao = gl.createVertexArray();
    gl.bindVertexArray(this.fxVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.fxBuf);
    for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, FXF * 4, i * 16); gl.vertexAttribDivisor(i, 1); }
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 2, gl.FLOAT, false, FXF * 4, 32); gl.vertexAttribDivisor(2, 1);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(3 + i); gl.vertexAttribPointer(3 + i, 4, gl.UNSIGNED_BYTE, true, FXF * 4, 40 + i * 4); gl.vertexAttribDivisor(3 + i, 1); }
    gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.fxVerts = new Float32Array(FXF * 1024); this.fxWords = new Uint32Array(this.fxVerts.buffer);
    this.verts = new Float32Array(VF * 4096); this.words = new Uint32Array(this.verts.buffer);
    this.T = null; this.small = null;
    this.last = { tris: 0, hull: 0, sent: 0, sentPx: 0, resets: 0, passes: 0, draws: 0, ms: 0 };
  }
  ok() { return this.fails < MAX_FAILS && !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
  tex(fmt, w, h) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return t;
  }
  fbo(color, depth = null) {
    const gl = this.gl, f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    color.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    if (depth) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    const st = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (st !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error(`the interior's target is incomplete (${st})`);
    return f;
  }
  /** The targets for a picture of w x h (made again when the size or the grid changes). */
  targets(w, h, s) {
    const T = this.T;
    if (T && T.w === w && T.h === h && T.s === s) return T;
    const gl = this.gl;
    if (T) { for (const k of ['c', 'z', 'c2', 'a', 'at', 'out']) gl.deleteTexture(T[k]); for (const k of ['fDraw', 'fApply', 'fA', 'fAt', 'fOut']) gl.deleteFramebuffer(T[k]); gl.deleteRenderbuffer(T.depth); }
    const aw = Math.ceil(w / s), ah = Math.ceil(h / s);
    const N = { w, h, s, aw, ah, c: this.tex(gl.RGBA8, w, h), z: this.tex(gl.R32F, w, h), c2: this.tex(gl.RGBA8, w, h), a: this.tex(gl.R32F, aw, ah), at: this.tex(gl.R32F, aw, ah), out: this.tex(gl.RGBA8, w, h) };
    N.depth = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, N.depth); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT32F, w, h); gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    N.fDraw = this.fbo([N.c, N.z], N.depth); N.fApply = this.fbo([N.c2]); N.fA = this.fbo([N.a]); N.fAt = this.fbo([N.at]); N.fOut = this.fbo([N.out]);
    if (!this.small) { const s1 = this.tex(gl.RGBA32F, 16, 16), s2 = this.tex(gl.RGBA32F, 1, 1); this.small = { s1, s2, f1: this.fbo([s1]), f2: this.fbo([s2]) }; }
    return (this.T = N);
  }
  /**
   * The cover drawn: rec an InteriorRecord (raster.js; its fx, a fight's flashes, drawn after its triangles), o { w, h, ao: { focal, scale } | null, fog: bool, tints: [[r, g, b (0..255), a]...]
   * (two at most), rects: [[x0, y0, x1, y1, color word]...] drawn over it all (the gun in your hand) }. Returns the texture
   * (premultiplied, the picture's rows as the frame's), or null where the card failed (the caller fills the triangles on the processor).
   */
  draw(rec, o) {
    if (!this.ok()) return null;
    const gl = this.gl;
    try { const t = this.drawIt(rec, o); this.fails = 0; gpuOk(); return t; } catch (e) {
      this.error = String((e && e.message) || e);
      if (++this.fails >= MAX_FAILS) console.warn('The interior\'s pass on the card failed three times in a row: the processor draws it until a reload.', e);
      gpuFailed(e);
      try { this.restore(gl); } catch { /* lost */ }
      return null;
    }
  }
  restore(gl) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST); // (the depth test as the other passes expect it: this one draws by GREATER)
    gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null); gl.useProgram(null);
    for (let i = 0; i < 4; i++) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.activeTexture(gl.TEXTURE0);
  }
  /** The frame's textures into the atlas (those not there yet). */
  /**
   * The atlas on the card: it is a cache of the textures the interiors draw (AtlasPlan), so while the player is flying it is let go after IDLE_FRAMES unused
   * (residency.js: 32 MB at 4096 x 2048) and made again, empty, the next time an interior is drawn: the plan starts afresh and the frame's textures go up in it, as they
   * do when the plan fills (the same texels sampled; only their places in the atlas differ).
   */
  atlasNow() {
    if (this.atlas) { this.atlasRes.touch(); return this.atlas; }
    this.atlas = this.tex(this.gl.RGBA8, this.atlasW, this.atlasH);
    this.plan.start();
    this.atlasRes = residency.add('interior atlas', { category: 'textures', bytes: this.atlasW * this.atlasH * 4, idleFrames: IDLE_FRAMES, evict: () => { if (this.atlas) this.gl.deleteTexture(this.atlas); this.atlas = null; } });
    return this.atlas;
  }
  upload(rec) {
    this.atlasNow();
    const L = rec.list, texs = new Set();
    for (let i = 3; i < L.length; i += 4) if (L[i].tex) texs.add(L[i].tex);
    const P = this.plan.place(texs);
    if (!P) throw new Error('a texture too big for the atlas');
    const gl = this.gl;
    let px = 0;
    if (P.send.length) {
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.atlas);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      for (const t of P.send) { const at = P.slots.get(t); gl.texSubImage2D(gl.TEXTURE_2D, 0, at[0], at[1], t.w, t.h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(t.data.buffer, t.data.byteOffset, t.w * t.h * 4)); px += t.w * t.h; }
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    this.last.sent = P.send.length; this.last.sentPx = px; this.last.resets = this.plan.resets;
    return P.slots;
  }
  /** The instances of a list of triangles: interior ([a, b, c, mat], corners [x, y, 1/z, u/z, v/z]) or the hull ([a, b, c, color], corners [x, y, z]). */
  fill(L, slots, hull) {
    const n = L.length >> 2;
    if (this.verts.length < n * VF) { let m = this.verts.length; while (m < n * VF) m *= 2; this.verts = new Float32Array(m); this.words = new Uint32Array(this.verts.buffer); }
    const V = this.verts, U = this.words, e = hull ? 1e-6 : 1e-4, W = this.vw || 0, H = this.vh || 0; // (the processor's edge tests: renderShip's -1e-6, tri()'s -1e-4)
    for (let i = 0, o = 0; i < L.length; i += 4, o += VF) {
      const A = L[i], B = L[i + 1], C = L[i + 2], m = L[i + 3];
      V[o] = A[0]; V[o + 1] = A[1]; V[o + 2] = B[0]; V[o + 3] = B[1]; V[o + 4] = C[0]; V[o + 5] = C[1];
      let mode = 0, sh = 0, ax = 0, ay = 0, tw = 0, th = 0, col = 0;
      if (hull) col = 0xff000000 | ((Math.round(m[2]) & 255) << 16) | ((Math.round(m[1]) & 255) << 8) | (Math.round(m[0]) & 255);
      else if (m.tex) { const at = slots.get(m.tex); ax = at[0]; ay = at[1]; tw = m.tex.w; th = m.tex.h; mode = m.tex.wrap ? 2 : 1; sh = Math.round((m.shade ?? 1) * 256); }
      else col = m.color >>> 0;
      V[o + 6] = mode; V[o + 7] = sh;
      planes(V, o + 8, A, B, C, hull, W, H);
      V[o + 10] = e; V[o + 11] = 0; V[o + 27] = ax; V[o + 31] = ay; V[o + 32] = tw; V[o + 33] = th; U[o + 34] = col;
    }
    return n;
  }
  /**
   * Instances of a fight's flashes (raster.js plotFx's primitives: depth-tested) or of rectangles over the picture ([x0, y0, x1, y1, color word] in pixels: not tested), drawn into the
   * bound target, in their order (later over earlier, as plotFx and the canvas's fillRect). Returns 1 for a draw, 0 for none.
   */
  fxDraw(L, rects) {
    const n = L.length;
    if (!n) return 0;
    if (this.fxVerts.length < n * FXF) { let m = this.fxVerts.length; while (m < n * FXF) m *= 2; this.fxVerts = new Float32Array(m); this.fxWords = new Uint32Array(this.fxVerts.buffer); }
    const V = this.fxVerts, U = this.fxWords;
    for (let i = 0, o = 0; i < n; i++, o += FXF) {
      const e = L[i];
      if (rects) { V[o] = e[0]; V[o + 1] = e[1]; V[o + 2] = e[2]; V[o + 3] = e[3]; V[o + 4] = V[o + 5] = V[o + 6] = V[o + 7] = 0; V[o + 8] = 0; U[o + 10] = U[o + 11] = U[o + 12] = e[4] >>> 0; }
      else if (e.k === 0) { V[o] = e.x; V[o + 1] = e.y; V[o + 2] = e.x + 1; V[o + 3] = e.y + 1; V[o + 4] = V[o + 5] = V[o + 6] = V[o + 7] = 0; V[o + 8] = (e.iz + 1e-4) / IZ_SPAN; U[o + 10] = U[o + 11] = U[o + 12] = e.c >>> 0; }
      else { V[o] = e.xa; V[o + 1] = e.ya; V[o + 2] = e.xb + 1; V[o + 3] = e.yb + 1; V[o + 4] = e.px - e.xa; V[o + 5] = e.py - e.ya; V[o + 6] = e.r2; V[o + 7] = 1; V[o + 8] = (e.iz + 1e-4) / IZ_SPAN; U[o + 10] = e.c0 >>> 0; U[o + 11] = e.c1 >>> 0; U[o + 12] = e.c2 >>> 0; }
      V[o + 9] = 0;
    }
    const gl = this.gl;
    gl.useProgram(this.prog.fx);
    gl.uniform2f(this.u.fx.uSize, this.vw, this.vh);
    gl.bindVertexArray(this.fxVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.fxBuf);
    gl.bufferData(gl.ARRAY_BUFFER, V.subarray(0, n * FXF), gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
    return 1;
  }
  /** The card's own time for the pass, where asked (INTERIOR_TIMER.on: the check tool) and the card can tell (EXT_disjoint_timer_query_webgl2): a query a frame, read when it is ready, frames later (no picture read back). */
  timerBegin() {
    const gl = this.gl;
    if (!INTERIOR_TIMER.on) return null;
    const X = this.tq === undefined ? (this.tq = gl.getExtension('EXT_disjoint_timer_query_webgl2')) : this.tq;
    if (!X) return null;
    const q = (this.queries ||= []);
    while (q.length && gl.getQueryParameter(q[0], gl.QUERY_RESULT_AVAILABLE)) { const r = q.shift(); if (!gl.getParameter(X.GPU_DISJOINT_EXT)) this.last.gpuMs = +(gl.getQueryParameter(r, gl.QUERY_RESULT) / 1e6).toFixed(3); gl.deleteQuery(r); }
    if (q.length > 8) return null;
    const t = gl.createQuery(); gl.beginQuery(X.TIME_ELAPSED_EXT, t); q.push(t);
    return X;
  }
  drawIt(rec, o) {
    const X = this.timerBegin();
    try { return this.drawPass(rec, o); } finally { if (X) this.gl.endQuery(X.TIME_ELAPSED_EXT); }
  }
  drawPass(rec, o) {
    const t0 = performance.now(), gl = this.gl, w = o.w, h = o.h, s = o.ao ? Math.max(1, Math.round(o.ao.scale)) : 1, T = this.targets(w, h, s);
    const slots = this.upload(rec);
    let passes = 0, draws = 0;
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fDraw);
    gl.viewport(0, 0, w, h);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]); gl.clearBufferfv(gl.DEPTH, 0, [0]);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.depthMask(true);
    const D = this.prog.draw, u = this.u.draw;
    gl.useProgram(D);
    gl.uniform2f(u.uSize, w, h); gl.uniform1i(u.uAtlas, 0);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    this.vw = w; this.vh = h; // (the reference points are kept on the picture: planes())
    const run = (L, hull) => {
      const n = this.fill(L, slots, hull);
      if (!n) return;
      gl.uniform1f(u.uHull, hull ? 1 : 0);
      gl.bufferData(gl.ARRAY_BUFFER, this.verts.subarray(0, n * VF), gl.STREAM_DRAW);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, n); draws++;
    };
    // the hull first, by its own depth; then the interior over it, by its own (where it drew it covers the hull, as the canvas's source-over of an opaque pixel did)
    run(rec.hull, true);
    if (rec.hull.length) gl.clearBufferfv(gl.DEPTH, 0, [0]);
    run(rec.list, false);
    if (rec.fx && rec.fx.length) {
      // a fight's flashes over the interior, tested against its depth, writing only the color (the occlusion and the fog after them, as the processor's passes ran after the plots)
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]); gl.depthFunc(gl.GEQUAL); gl.depthMask(false);
      draws += this.fxDraw(rec.fx, false);
      gl.depthMask(true); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    }
    passes++;
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.empty);
    const tri = (f, vw, vh, p, set) => { gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.viewport(0, 0, vw, vh); gl.useProgram(p); set(); gl.drawArrays(gl.TRIANGLES, 0, 3); passes++; draws++; };
    const bind = (unit, tex, loc) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(loc, unit); };
    let C = T.c;
    if (o.ao) {
      const A = this.u.ao;
      tri(T.fA, T.aw, T.ah, this.prog.ao, () => { bind(1, T.z, A.uZ); gl.uniform4f(A.uAo, o.ao.focal, 0.35, s, 0); });
      tri(T.fAt, T.aw, T.ah, this.prog.smooth, () => bind(2, T.a, this.u.smooth.uA));
      const P = this.u.apply;
      tri(T.fApply, w, h, this.prog.apply, () => { bind(0, T.c, P.uC); bind(1, T.z, P.uZ); bind(2, T.at, P.uT); gl.uniform4f(P.uAo, 0, 0, s, 0.55); });
      C = T.c2;
    }
    if (o.fog) {
      const S = this.u.sum;
      tri(this.small.f1, 16, 16, this.prog.sum, () => { bind(0, C, S.uC); bind(1, T.z, S.uZ); });
      tri(this.small.f2, 1, 1, this.prog.sum2, () => bind(2, this.small.s1, this.u.sum2.uS));
    }
    const E = this.u.end, tn = o.tints || [];
    tri(T.fOut, w, h, this.prog.end, () => {
      bind(0, C, E.uC); bind(1, T.z, E.uZ); bind(2, this.small.s2, E.uAvg);
      gl.uniform4f(E.uFog, o.fog ? 1 : 0, 6, 140, 0.4); gl.uniform1f(E.uPow, 1.3);
      const ti = (i) => (tn[i] ? [tn[i][0] / 255, tn[i][1] / 255, tn[i][2] / 255, tn[i][3]] : [0, 0, 0, 0]);
      gl.uniform4fv(E.uTint0, ti(0)); gl.uniform4fv(E.uTint1, ti(1));
    });
    if (o.rects && o.rects.length) {
      // what is drawn on the picture after the view (the gun in your hand), over the tints, opaque: as the canvas's fillRect after the view was
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.fOut); gl.viewport(0, 0, w, h);
      draws += this.fxDraw(o.rects, true); passes++;
    }
    this.restore(gl);
    this.last = { ...this.last, gpuMs: this.last.gpuMs ?? null, tris: rec.list.length >> 2, hull: rec.hull.length >> 2, fx: rec.fx ? rec.fx.length : 0, rects: o.rects ? o.rects.length : 0, passes, draws, ms: +(performance.now() - t0).toFixed(3), size: [w, h], ao: !!o.ao, fog: !!o.fog };
    return T.out;
  }
  /** Built and tried on a small picture: a textured square and a flat one. Throws where it won't build. */
  warm() {
    const rec = { list: [], hull: [] }, tex = { w: 2, h: 2, data: new Uint32Array([0xff0000ff, 0xff00ff00, 0xffff0000, 0x00000000]) };
    const q = (x0, y0, x1, y1, iz, mat) => { const P = (x, y, uu, vv) => [x, y, iz, uu * iz, vv * iz]; rec.list.push(P(x0, y0, 0, 0), P(x1, y0, 2, 0), P(x1, y1, 2, 2), mat, P(x0, y0, 0, 0), P(x1, y1, 2, 2), P(x0, y1, 0, 2), mat); };
    q(0, 0, 4, 4, 0.5, { tex, shade: 1 });
    q(4, 0, 8, 4, 0.5, { color: 0xff336699 });
    rec.fx = [{ k: 0, x: 1, y: 1, iz: 0.6, c: 0xff00ffff }, { k: 1, xa: 4, xb: 7, ya: 0, yb: 3, px: 5.5, py: 1.5, r2: 4, iz: 0.6, c0: 0xffffffff, c1: 0xff0080ff, c2: 0xff004080 }];
    if (!this.drawIt(rec, { w: 8, h: 4, ao: { focal: 4, scale: 1 }, fog: true, tints: [[255, 0, 0, 0.1]], rects: [[6, 2, 8, 4, 0xff202020]] })) throw new Error('the interior\'s pass drew nothing');
    const err = this.gl.getError();
    if (err !== this.gl.NO_ERROR && !this.gl.isContextLost()) throw new Error(`WebGL error ${err} drawing the interior`);
  }
}

let current = null, brokeGen = -1, stand;
/** The card's interior pass, or null (no card, lost, the pass skipped or broken). */
export function interiorCard() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('interior')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new InteriorCard(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The interior\'s pass would not build here: the processor draws it.', e); return null; }
  }
  return current.ok() ? current : null;
}
/** For the tests: a stand-in (draw(rec, o) -> a texture or null), null for none, undefined for the real one again. */
export function setInteriorCardForTest(s) { stand = s; }
onWarm((dev) => { try { const g = new InteriorCard(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The interior\'s pass would not build here: the processor draws it.', e); throw e; } }, 'interior', { sources: () => [DRAW_VS, DRAW_FS, AO_FS, SMOOTH_FS, APPLY_FS, SUM_FS, SUM2_FS, END_FS, FX_VS, FX_FS] });
