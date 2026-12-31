// The last steps of the GPU frame, on the card: the processor's layers laid into it by depth, the 2D overlays (the star's glare,
// explosions, flashes), the camera shake, the palette and dither, and the picture put on a canvas. Each is a pass of the shared
// frame (src/render/gpu/frame.js: read the newest slot, write the next), so a frame that goes through all of them needs no
// readback; the only things that cross to the card are the layers themselves, once each.
//
// The layers (what the processor still draws: the creatures, the specks, the cockpit, the thrusters' glow, the orbit lines):
//   opaque  a Raster the processor drew into with its own drawers (color, 1/z), tested against the frame's depth pixel by pixel
//           where it's laid in: a z-buffer is the same whatever the order, so this is exactly what drawing them into the frame
//           one by one would leave. A pixel it touched with no depth (a glow added to the empty layer) is added to the frame.
//   blend   what the processor blends over what's under it (an orbit line, a beam, a thruster's glow, dust): its drawers record each
//           blend as it would have made it (a pixel, its depth, 'toward this color by this much' or 'plus this much': a BlendList)
//           instead of making it; the card replays the list in the order it was made, a point or a disc a draw, blending in the card's
//           own blender (premultiplied: d' = P + d (1 - A), a lerp being P = c a, A = a and an add P = c, A = 0) and testing each
//           against the frame's depth itself: so the nearer and the farther blends of one pixel are each right, as the processor's
//           own order would have had them. An add is recorded as its whole levels (floor(c w)), as the processor's byte would hold it.
//   overlay a 2D canvas the processor drew with canvas operations (glare, booms, flashes): 'add' lays it on (the 'lighter'
//           it was drawn with), 'over' blends it (a tint's source-over). The glare is shown only where nothing nearer than the
//           star stands at its pixel: the card tests that itself, from the frame's depth, so the processor never needs to know.
// The palette and dither are quantTables' (src/render/post.js) own bytes as textures: the same arithmetic, the same tables.
//
// Made on the card (context.js), warmed with the other shaders; a card where any won't build has no GPU frame (the old per-pass
// path stays). Importable in Node: nothing runs on load.
import { gpuDevice, gpuMade, onWarm } from './context.js';
import { frameOf, GpuFrame, withZ, UPLOAD_UNIT } from './frame.js';
import { quantTables } from '../post.js';
import { TONE, shoulderS } from '../tone.js';
import { GRADE_PIVOT, EXPO_KNEE } from '../grade.js';
import { EYE } from '../hdr-look.js';
import { pack } from '../../walk/raster.js';
import { sizedPair } from './size-pair.js';
import { fitDevice } from './device-canvas.js';
/** A program's uniform location, looked up once and kept on the program (the per-frame passes set their uniforms through it: no lookup a frame). */
const uLoc = (gl, p, n) => { const m = p.__loc || (p.__loc = new Map()); let l = m.get(n); if (l === undefined) { l = gl.getUniformLocation(p, n); m.set(n, l); } return l; };

/** The texture units: the frame's color and depth, then a layer's two textures, then the palette's three. */
export const UNITS = { c: 0, z: 1, lc: 2, lz: 3, t0: 4, t1: 5, t2: 6 };

export const VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
uniform sampler2D uBase;
uniform sampler2D uBaseZ;
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
`;
const PRELUDE = `
  ivec2 P = ivec2(gl_FragCoord.xy);
  vec4 base = texelFetch(uBase, P, 0);
  float bz = zDecode(texelFetch(uBaseZ, P, 0));
`;
/** The fragment shaders, by pass. Colors in 0..1 as the textures hold them; 255 arithmetic where the processor's is whole numbers. */
export const FS = {
  // the opaque layer: nearer than the frame there, it replaces the pixel (and its depth); touched with no depth, it adds
  opaque: `${HEAD}
uniform sampler2D uLC;
uniform sampler2D uLZ;
void main() {${PRELUDE}
  vec4 lc = texelFetch(uLC, P, 0);
  float lz = zDecode(texelFetch(uLZ, P, 0));
  vec4 col = base; float z = bz;
  if (lc.a > 0.5) {
    if (lz > bz) { col = lc; z = lz; }
    else if (lz == 0.0) { col = vec4(base.rgb + lc.rgb, base.a); } // (a byte frame clamps the sum by itself; a float one keeps it)
  }
  oColor = col;
  oDepth = zEncode(z);
}`,
  // the faded layer (GPU stage 5c: a creature partly out of the haze, drawn whole into a layer of its own, its alpha byte the share that shows): nearer than the frame there,
  // the pixel goes toward the layer's color by that share (the processor's mix, the level truncated); the frame's depth stays, as the processor's own put-back leaves it
  fade: `${HEAD}
uniform sampler2D uLC;
uniform sampler2D uLZ;
void main() {${PRELUDE}
  vec4 lc = texelFetch(uLC, P, 0);
  float lz = zDecode(texelFetch(uLZ, P, 0));
  vec4 col = base;
  if (lc.a > 0.0 && lz > bz) {
    vec3 d = floor(base.rgb * 255.0 + 0.5), c = floor(lc.rgb * 255.0 + 0.5);
    col = vec4(clamp(floor(d + (c - d) * lc.a), 0.0, 255.0) / 255.0, 1.0);
  }
  oColor = col;
  oDepth = zEncode(bz);
}`,
  // a 2D canvas laid on (mode 0: added, the glare's test on seen; 1: over), its texels premultiplied as the canvas holds them
  overlay: `${HEAD}
uniform sampler2D uLC;
uniform int uMode;
uniform vec4 uSeen; // the star's pixel and its depth: w > 0 asks for the glare's test
void main() {${PRELUDE}
  vec4 ov = texelFetch(uLC, P, 0);
  float k = 1.0;
  if (uSeen.w > 0.0) {
    ivec2 S = ivec2(uSeen.xy);
    if (S.x >= 0 && S.y >= 0 && S.x < textureSize(uBase, 0).x && S.y < textureSize(uBase, 0).y) k = zDecode(texelFetch(uBaseZ, S, 0)) <= uSeen.z * 1.0001 ? 1.0 : 0.0;
  }
  vec3 d = floor(base.rgb * 255.0 + 0.5), c = floor(ov.rgb * 255.0 + 0.5);
  vec3 r = uMode == 0 ? d + c * k : d * (1.0 - ov.a) + c;
  oColor = vec4(max(floor(r + 0.5), 0.0) / 255.0, base.a); // (no upper clamp: a byte frame clamps by itself, a float one keeps a glare past white)
  oDepth = zEncode(bz);
}`,
  // the picture moved (the camera's shake): what's uncovered is black, nothing's depth
  shift: `${HEAD}
uniform ivec2 uShift;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy), Q = P - uShift, N = textureSize(uBase, 0);
  if (Q.x < 0 || Q.y < 0 || Q.x >= N.x || Q.y >= N.y) { oColor = vec4(0.0, 0.0, 0.0, 1.0); oDepth = zEncode(0.0); return; }
  oColor = texelFetch(uBase, Q, 0);
  oDepth = zEncode(zDecode(texelFetch(uBaseZ, Q, 0)));
}`,
  // the palette and the dither: post.js quantTables' bytes, by the pixel's own place (the cell: ((y & mask) << shift) + (x & mask))
  quant: `${HEAD}
uniform sampler2D uTA;   // cube: the three channels' tables (a row a cell); ramp: the shade by brightness; set: the nudged level
uniform sampler2D uTT;   // set: the nearest color's index, 32768 of them, 256 a row
uniform sampler2D uTC;   // ramp, set: the colors
uniform ivec4 uQ;        // kind (0 cube, 1 ramp, 2 set), mask, shift, 0
int tab(int v, int q, int ch) { vec4 t = texelFetch(uTA, ivec2(v, q), 0); return int(floor((ch == 0 ? t.r : ch == 1 ? t.g : t.b) * 255.0 + 0.5)); }
void main() {${PRELUDE}
  ivec3 v = ivec3(clamp(floor(base.rgb * 255.0 + 0.5), 0.0, 255.0)); // (the tables are of bytes: a float frame's brighter values hold at white)
  int q = ((P.y & uQ.y) << uQ.z) + (P.x & uQ.y);
  vec3 c;
  if (uQ.x == 0) c = vec3(float(tab(v.r, q, 0)), float(tab(v.g, q, 1)), float(tab(v.b, q, 2)));
  else if (uQ.x == 1) {
    int l = (v.r * 77 + v.g * 150 + v.b * 29) >> 8;
    int i = tab(l, q, 0);
    c = floor(texelFetch(uTC, ivec2(i, 0), 0).rgb * 255.0 + 0.5);
  } else {
    int i = (tab(v.r, q, 0) << 10) | (tab(v.g, q, 0) << 5) | tab(v.b, q, 0);
    int n = int(floor(texelFetch(uTT, ivec2(i & 255, i >> 8), 0).r * 255.0 + 0.5));
    c = floor(texelFetch(uTC, ivec2(n, 0), 0).rgb * 255.0 + 0.5);
  }
  oColor = vec4(c / 255.0, base.a);
  oDepth = zEncode(bz);
}`,
  // the filmic tone curve (src/render/tone.js has its twin and the numbers): the picture's linear light through a knee and a shoulder, bright lights going toward white, before the palette
  tone: `${HEAD}
uniform vec4 uT;   // exposure, highlight desaturation, 0, 0
const float KNEE = ${TONE.knee.toFixed(4)};
const float WHITE = ${TONE.white.toFixed(4)};
const float SH = ${shoulderS().toFixed(6)};
const vec3 LW = vec3(${TONE.luma.join(', ')});
vec3 shoulder(vec3 x) {
  vec3 t = max(x - KNEE, 0.0) / (1.0 - KNEE);
  return mix(x, KNEE + (WHITE - KNEE) * ((1.0 + SH) * t) / (1.0 + SH * t), step(KNEE, x));
}
void main() {${PRELUDE}
  vec3 y = shoulder(pow(clamp(base.rgb, 0.0, 1.0), vec3(${TONE.gamma.toFixed(2)})) * uT.x);
  float h = smoothstep(${TONE.shoulder.map((v) => v.toFixed(2)).join(', ')}, max(max(y.r, y.g), y.b)) * uT.y;
  y = mix(y, vec3(dot(y, LW)), h);
  oColor = vec4(pow(clamp(y, 0.0, 1.0), vec3(${(1 / TONE.gamma).toFixed(6)})), base.a);
  oDepth = zEncode(bz);
}`,
  // the color grade by place and mood (src/render/grade.js has its twin gradeRgb and the data), with the eye's exposure where the float frame's boundary could not take it:
  // white balance and the exposure on linear light, then the contrast's S, the shadows' tint, the midtones and the highlights by channel, the saturation; black stays black
  grade: `${HEAD}
uniform sampler2D uEye; // the eye: 1 x 1, its exposure in r (post-gl.js eye)
uniform vec4 uG0; // white balance rgb, contrast
uniform vec4 uG1; // shadows rgb, saturation
uniform vec4 uG2; // the midtones' exponent rgb, 1: the eye's exposure taken
uniform vec4 uG3; // highs rgb, 1: dither (no palette after)
const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
const float KN = ${EXPO_KNEE.toFixed(3)};
void main() {${PRELUDE}
  vec3 l = pow(clamp(base.rgb, 0.0, 1.0), vec3(2.2)) * uG0.rgb;
  if (uG2.w > 0.5) {
    float e = clamp(texelFetch(uEye, ivec2(0), 0).r, ${EYE.eMin.toFixed(3)}, ${EYE.eMax.toFixed(3)});
    if (isnan(e)) e = 1.0;
    l *= e;
    if (e > 1.0) {
      float W = (e - KN) / (1.0 - KN);
      vec3 t = max(l - KN, 0.0) / (1.0 - KN);
      l = mix(l, KN + (1.0 - KN) * (t * (1.0 + t / (W * W))) / (1.0 + t), step(KN, l));
    }
  }
  vec3 c = pow(clamp(l, 0.0, 1.0), vec3(1.0 / 2.2));
  c = clamp(c + (c - ${GRADE_PIVOT.toFixed(3)}) * (uG0.w - 1.0) * 4.0 * c * (1.0 - c), 0.0, 1.0);
  c += uG1.rgb * c * (1.0 - c) * (1.0 - c) * 6.75;
  c = pow(max(c, 0.0), uG2.rgb) * uG3.rgb;
  float y = dot(c, LW);
  c = clamp(mix(vec3(y), c, uG1.w), 0.0, 1.0) * 255.0;
  float d = 0.5;
  if (uG3.w > 0.5) {
    int m[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5); // (the palette's 4 x 4 order, fixed to the screen: the grade's steps on bytes broken up)
    d = (float(m[(P.x & 3) + (P.y & 3) * 4]) + 0.5) / 16.0;
  }
  oColor = vec4(min(floor(c + d), 255.0) / 255.0, base.a);
  oDepth = zEncode(bz);
}`,
};
/** Presenting: the newest color on the device's canvas, rows turned over (the card's first row is the picture's last on a canvas). */
const PRESENT_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uBase;
uniform ivec2 uSize;
out vec4 oColor;
void main() {
  ivec2 P = ivec2(int(gl_FragCoord.x), uSize.y - 1 - int(gl_FragCoord.y));
  vec4 b = texelFetch(uBase, P, 0);
  oColor = vec4(b.rgb * b.a, 1.0); // (the processor's own: a pixel nothing was drawn on is black under the picture)
}`;

/** The blend list's points: one pixel each, tested against the frame's depth, written premultiplied. */
const PTS_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aA; // x, y (the pixel), 1/z, mode (0: add, 1: lerp)
layout(location = 1) in vec4 aB; // r, g, b (the whole levels to add, or the color to go toward), a (how much toward)
uniform vec2 uSize;
flat out vec4 vP;
flat out float vIz;
void main() {
  gl_PointSize = 1.0;
  gl_Position = vec4((aA.x + 0.5) / uSize.x * 2.0 - 1.0, (aA.y + 0.5) / uSize.y * 2.0 - 1.0, 0.0, 1.0);
  vIz = aA.z;
  vP = aA.w > 0.5 ? vec4(aB.rgb * aB.a / 255.0, aB.a) : vec4(aB.rgb / 255.0, 0.0);
}`;
/** The blend list's discs: a quad over the disc's pixels, each pixel's share by the processor's own radial falloff. */
const DISC_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aA; // sx, sy, rr, 1/z
layout(location = 1) in vec4 aB; // amp, r, g, b
uniform vec2 uSize;
flat out vec4 vA;
flat out vec4 vB;
void main() {
  vec2 lo = max(floor(aA.xy - aA.z), 0.0), hi = min(ceil(aA.xy + aA.z) + 1.0, uSize);
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)), p = mix(lo, hi, c);
  gl_Position = vec4(p / uSize * 2.0 - 1.0, 0.0, 1.0);
  vA = aA; vB = aB;
}`;
const BLEND_HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
/*Z_GLSL*/
uniform sampler2D uBaseZ;
layout(location = 0) out vec4 oColor;
`;
const PTS_FS = `${BLEND_HEAD}
flat in vec4 vP;
flat in float vIz;
void main() {
  if (zDecode(texelFetch(uBaseZ, ivec2(gl_FragCoord.xy), 0)) > vIz) discard; // (something nearer is in the way)
  oColor = vP;
}`;
const DISC_FS = `${BLEND_HEAD}
flat in vec4 vA;
flat in vec4 vB;
void main() {
  ivec2 P = ivec2(gl_FragCoord.xy);
  float rr = vA.z, q = (pow(float(P.x) + 0.5 - vA.x, 2.0) + pow(float(P.y) + 0.5 - vA.y, 2.0)) / (rr * rr);
  if (q > 1.0) discard;
  if (zDecode(texelFetch(uBaseZ, P, 0)) > vA.w) discard;
  float w = vB.x * (1.0 - q);
  oColor = vec4(floor(vB.yzw * w) / 255.0, 0.0);
}`;

export function build(gl, vs, fs, mode, what) {
  const sh = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, withZ(src, mode));
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the frame's ${what} shader: ${gl.getShaderInfoLog(s)}`);
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the frame's ${what} shader: ${gl.getProgramInfoLog(p)}`);
  return p;
}

/**
 * What the processor blends over the picture, recorded in the order it blends it and replayed on the card (see the header). The
 * drawers (render.js orbitSeg, plumes, dust) call lerp/add/disc where they would have written a pixel (the card's frame holds the
 * picture, not the raster); `replay(R)` makes them on the raster instead, the processor's own arithmetic, for the frame that must
 * come back before the card has laid them in.
 */
export class BlendList {
  constructor() {
    this.pts = new Float32Array(8 * 4096); this.np = 0;
    this.discs = new Float32Array(8 * 256); this.nd = 0;
    this.runs = []; // [{ disc, from, to }] in the order recorded
  }
  get empty() { return this.np === 0 && this.nd === 0; }
  clear() { this.np = 0; this.nd = 0; this.runs.length = 0; }
  run(disc, at) {
    const r = this.runs, l = r[r.length - 1];
    if (l && l.disc === disc) l.to = at + 1; else r.push({ disc, from: at, to: at + 1 });
  }
  pt(x, y, iz, mode, a, b, c, d) {
    if ((this.np + 1) * 8 > this.pts.length) { const g = new Float32Array(this.pts.length * 2); g.set(this.pts); this.pts = g; }
    const o = this.np * 8, P = this.pts;
    P[o] = x; P[o + 1] = y; P[o + 2] = iz; P[o + 3] = mode; P[o + 4] = a; P[o + 5] = b; P[o + 6] = c; P[o + 7] = d;
    this.run(false, this.np++);
  }
  /** The pixel (x, y) at depth iz, toward color c by a (the processor's p + (c - p) a). */
  lerp(x, y, iz, c, a) { this.pt(x, y, iz, 1, c[0], c[1], c[2], a); }
  /**
   * The pixel plus c w (the glow added; clamped when it's laid in). The processor packs each sum whole (a byte's worth
   * truncated), so an add is worth floor(c w) of a level and no more: kept so, the sum of many faint adds (a thruster's plume
   * is dozens a pixel) comes out as the processor's, not brighter by the fractions it dropped.
   */
  add(x, y, iz, c, w) { this.pt(x, y, iz, 0, Math.floor(c[0] * w), Math.floor(c[1] * w), Math.floor(c[2] * w), 0); }
  /** A disc at (sx, sy), rr px, depth iz: add c (amp (1 - q)) over its pixels (q: the squared radius share). */
  disc(sx, sy, rr, iz, amp, c) {
    if ((this.nd + 1) * 8 > this.discs.length) { const g = new Float32Array(this.discs.length * 2); g.set(this.discs); this.discs = g; }
    const o = this.nd * 8, D = this.discs;
    D[o] = sx; D[o + 1] = sy; D[o + 2] = rr; D[o + 3] = iz; D[o + 4] = amp; D[o + 5] = c[0]; D[o + 6] = c[1]; D[o + 7] = c[2];
    this.run(true, this.nd++);
  }
  /** Made on the raster R by the processor, in the order recorded: render.js's own tests and sums. */
  replay(R) {
    const W = R.w, H = R.h, col = R.color, dep = R.depth, P = this.pts, D = this.discs;
    for (const r of this.runs) {
      if (!r.disc) {
        for (let i = r.from; i < r.to; i++) {
          const o = i * 8, x = P[o], y = P[o + 1];
          if (x < 0 || y < 0 || x >= W || y >= H) continue;
          const k = y * W + x;
          if (dep[k] > P[o + 2]) continue;
          const p = col[k];
          if (P[o + 3] === 1) { const a = P[o + 7]; col[k] = pack([(p & 255) + (P[o + 4] - (p & 255)) * a, ((p >>> 8) & 255) + (P[o + 5] - ((p >>> 8) & 255)) * a, ((p >>> 16) & 255) + (P[o + 6] - ((p >>> 16) & 255)) * a]); }
          else col[k] = pack([(p & 255) + P[o + 4], ((p >>> 8) & 255) + P[o + 5], ((p >>> 16) & 255) + P[o + 6]]);
        }
      } else {
        for (let i = r.from; i < r.to; i++) {
          const o = i * 8, sx = D[o], sy = D[o + 1], rr = D[o + 2], iz = D[o + 3], amp = D[o + 4];
          const x0 = Math.max(0, Math.floor(sx - rr)), x1 = Math.min(W - 1, Math.ceil(sx + rr)), y0 = Math.max(0, Math.floor(sy - rr)), y1 = Math.min(H - 1, Math.ceil(sy + rr));
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const q = ((x + 0.5 - sx) ** 2 + (y + 0.5 - sy) ** 2) / (rr * rr);
            if (q > 1) continue;
            const k = y * W + x;
            if (dep[k] > iz) continue;
            const w = amp * (1 - q), p = col[k];
            col[k] = pack([(p & 255) + D[o + 5] * w, ((p >>> 8) & 255) + D[o + 6] * w, ((p >>> 16) & 255) + D[o + 7] * w]);
          }
        }
      }
    }
  }
}

/**
 * A palette and dither's tables as the card's textures hold them (RGBA8 bytes): post.js quantTables' own arrays laid out for the
 * shader (see FS.quant): A, 256 x m (a row a dither cell: the cube's three channels in r, g and b; a ramp's shade index, or a set's
 * nudged level, in r), T4, 256 x 128 (a set's nearest color's index in r, 32768 of them), C4 (the colors). Pure: the tests run the
 * shader's arithmetic on these and compare it with the processor's pass. Null for no such palette.
 */
export function quantTextures(q) {
  const Q = quantTables(q, {});
  if (!Q) return null;
  const m = Q.m, A = new Uint8Array(256 * m * 4);
  for (let r = 0; r < m; r++) for (let v = 0; v < 256; v++) {
    const i = (r * 256 + v) * 4, j = r * 256 + v;
    if (Q.kind === 'cube') { A[i] = Q.L[0][j]; A[i + 1] = Q.L[1][j]; A[i + 2] = Q.L[2][j]; } else A[i] = Q.kind === 'ramp' ? Q.L[0][j] : Q.I[j];
    A[i + 3] = 255;
  }
  const X = { kind: { cube: 0, ramp: 1, set: 2 }[Q.kind], mask: Q.mask, shift: Q.shift, m, A, T4: null, C4: null, nColors: 0 };
  if (Q.kind === 'set') { X.T4 = new Uint8Array(256 * 128 * 4); for (let i = 0; i < Q.T.length; i++) { X.T4[i * 4] = Q.T[i]; X.T4[i * 4 + 3] = 255; } }
  if (Q.colors) { X.nColors = Q.colors.length; X.C4 = new Uint8Array(X.nColors * 4); Q.colors.forEach((c, i) => { X.C4[i * 4] = c[0]; X.C4[i * 4 + 1] = c[1]; X.C4[i * 4 + 2] = c[2]; X.C4[i * 4 + 3] = 255; }); }
  return X;
}

export class GpuCompose {
  /** On a card (context.js gpuDevice's): the programs. Throws where one won't build. */
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.mode = dev.zMode;
    this.prog = {};
    for (const [name, fs] of Object.entries(FS)) {
      const p = this.prog[name] = build(gl, VS, fs, this.mode, name);
      gl.useProgram(p);
      for (const [n, u] of [['uBase', UNITS.c], ['uBaseZ', UNITS.z], ['uLC', UNITS.lc], ['uLZ', UNITS.lz], ['uTA', UNITS.t0], ['uTT', UNITS.t1], ['uTC', UNITS.t2], ['uEye', UNITS.t0]]) { const l = gl.getUniformLocation(p, n); if (l) gl.uniform1i(l, u); }
    }
    this.prog.pts = build(gl, PTS_VS, PTS_FS, this.mode, 'points');
    this.prog.disc = build(gl, DISC_VS, DISC_FS, this.mode, 'discs');
    for (const n of ['pts', 'disc']) { gl.useProgram(this.prog[n]); gl.uniform1i(gl.getUniformLocation(this.prog[n], 'uBaseZ'), UNITS.z); }
    this.prog.present = build(gl, VS, PRESENT_FS, this.mode, 'present');
    gl.useProgram(this.prog.present);
    gl.uniform1i(gl.getUniformLocation(this.prog.present, 'uBase'), UNITS.c);
    this.vao = gl.createVertexArray();
    this.tex = null; // { w, h, lc, lz, ov }
    this.tabs = new Map(); // a palette and dither's textures
    this.last = { layers: 0, overlays: 0 };
  }
  nearest(t) {
    const gl = this.gl;
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(t, k, v);
  }
  /** A texture, made on the upload unit (a high one, so no pass's table is shadowed), nearest. */
  make(fmt, w, h) {
    const gl = this.gl, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    this.nearest(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return t;
  }
  /** The layers' textures for a w x h picture, kept for two sizes (the view's and the aft camera's, size-pair.js: a third size lets the oldest go). */
  size(w, h) {
    const gl = this.gl, zf = this.mode === 'float' ? gl.R32F : gl.RGBA8;
    return sizedPair(this, 'tex', w, h, () => ({ w, h, lc: this.make(gl.RGBA8, w, h), lz: this.make(zf, w, h), ov: this.make(gl.RGBA8, w, h) }), (T) => { for (const k of ['lc', 'lz', 'ov']) gl.deleteTexture(T[k]); });
  }
  /** Rows y0..y1 of a layer's data up into a texture (whole rows: the layer's own width). */
  upRows(tex, w, y0, y1, format, type, data, offset) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y0, w, y1 - y0 + 1, format, type, data, offset);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
  /** A z array's rows up (the frame's own encoding of depth). */
  upZ(tex, w, y0, y1, Z) {
    const gl = this.gl;
    if (this.mode === 'float') this.upRows(tex, w, y0, y1, gl.RED, gl.FLOAT, Z, y0 * w);
    else this.upRows(tex, w, y0, y1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(Z.buffer, Z.byteOffset, Z.byteLength), y0 * w * 4);
  }
  /** The first and last rows with anything in them (colors or depths), or null. */
  static rows(R) {
    const c = R.color, d = R.depth, w = R.w, h = R.h;
    let y0 = -1, y1 = -1;
    for (let y = 0; y < h && y0 < 0; y++) for (let k = y * w, e = k + w; k < e; k++) if (c[k] !== 0 || d[k] !== 0) { y0 = y; break; }
    if (y0 < 0) return null;
    for (let y = h - 1; y >= y0 && y1 < 0; y--) for (let k = y * w, e = k + w; k < e; k++) if (c[k] !== 0 || d[k] !== 0) { y1 = y; break; }
    return [y0, y1];
  }
  /** A pass over rows [y0, y1] of the frame with a program; `set` binds its own uniforms and textures; commits. */
  pass(F, name, rows, set) {
    const gl = this.gl, was = F.deferred;
    F.deferred = true; // (a pass over some rows carries the rest of the picture along: the whole frame copied, not only the rows)
    F.begin([0, rows[0], F.w - 1, rows[1]], { c: UNITS.c, z: UNITS.z });
    F.deferred = was;
    gl.useProgram(this.prog[name]);
    if (set) set(gl, this.prog[name]);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0 + UNITS.lc); gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0 + UNITS.lz); gl.bindTexture(gl.TEXTURE_2D, null);
    F.commit();
  }
  bindLayer(lc, lz) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + UNITS.lc); gl.bindTexture(gl.TEXTURE_2D, lc);
    if (lz) { gl.activeTexture(gl.TEXTURE0 + UNITS.lz); gl.bindTexture(gl.TEXTURE_2D, lz); }
  }
  /**
   * The processor's opaque layer (a Raster: its color and depth) laid into the frame by depth: sent up once, over the rows it
   * touched. Returns those rows [y0, y1] (for the caller to clear in R), or null where there is nothing in it.
   */
  opaque(F, R) {
    const rows = GpuCompose.rows(R);
    if (!rows) return null;
    const T = this.size(F.w, F.h), gl = this.gl, w = F.w;
    this.upRows(T.lc, w, rows[0], rows[1], gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(R.buf), rows[0] * w * 4);
    this.upZ(T.lz, w, rows[0], rows[1], R.depth);
    F.counts.uploads++; F.counts.px += w * (rows[1] - rows[0] + 1); F.picture?.('opaque layer');
    this.pass(F, 'opaque', rows, () => this.bindLayer(T.lc, T.lz));
    this.last.layers++;
    return rows;
  }
  /** The faded layer (a Raster whose colors' alpha bytes are the shares) laid into the frame, sent up once over the rows it touched, as opaque does. Returns those rows, or null. */
  fade(F, R) {
    const rows = GpuCompose.rows(R);
    if (!rows) return null;
    const T = this.size(F.w, F.h), gl = this.gl, w = F.w;
    this.upRows(T.lc, w, rows[0], rows[1], gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(R.buf), rows[0] * w * 4);
    this.upZ(T.lz, w, rows[0], rows[1], R.depth);
    F.counts.uploads++; F.counts.px += w * (rows[1] - rows[0] + 1); F.picture?.('faded layer');
    this.pass(F, 'fade', rows, () => this.bindLayer(T.lc, T.lz));
    this.last.layers++;
    return rows;
  }
  /**
   * A BlendList replayed on the card over the frame: its points and discs drawn in the order they were recorded, each tested against
   * the frame's depth in the shader and blended into the color (premultiplied) by the card; the frame's depth is left alone. The
   * list is cleared by the caller. False where it's empty.
   */
  blendList(F, B) {
    if (B.empty) return false;
    const gl = this.gl, w = F.w, h = F.h, was = F.deferred;
    F.deferred = true;
    F.begin([0, 0, w - 1, h - 1], { c: UNITS.c, z: UNITS.z });
    F.deferred = was;
    gl.disable(gl.SCISSOR_TEST);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]); // (the depth stays what it was)
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    if (!this.blendBuf) {
      this.blendBuf = gl.createBuffer(); this.blendVao = gl.createVertexArray();
      gl.bindVertexArray(this.blendVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.blendBuf);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
      gl.vertexAttribDivisor(0, 0); gl.vertexAttribDivisor(1, 0);
    }
    gl.bindVertexArray(this.blendVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.blendBuf);
    let n = 0;
    for (const r of B.runs) {
      const src = r.disc ? B.discs : B.pts, count = r.to - r.from, prog = this.prog[r.disc ? 'disc' : 'pts'];
      gl.useProgram(prog);
      gl.uniform2f(uLoc(gl, prog, 'uSize'), w, h);
      gl.bufferData(gl.ARRAY_BUFFER, src.subarray(r.from * 8, r.to * 8), gl.STREAM_DRAW);
      const inst = r.disc ? 1 : 0;
      gl.vertexAttribDivisor(0, inst); gl.vertexAttribDivisor(1, inst);
      if (r.disc) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count); else gl.drawArrays(gl.POINTS, 0, count);
      n += count;
    }
    gl.vertexAttribDivisor(0, 0); gl.vertexAttribDivisor(1, 0);
    gl.disable(gl.BLEND);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindVertexArray(null);
    F.counts.uploads++; F.counts.px += n;
    F.commit();
    this.last.layers++;
    return true;
  }
  /**
   * A 2D canvas (the picture's size) laid on: mode 'add' or 'over'; seen: { x, y, iz } for the glare's test (shown only where the
   * frame's depth at the star's pixel is no nearer than the star), or null.
   */
  overlay(F, canvas, mode, seen = null) {
    const T = this.size(F.w, F.h), gl = this.gl, w = F.w, h = F.h;
    gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, T.ov);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, null);
    F.counts.uploads++; F.counts.px += w * h; F.picture?.('canvas');
    this.pass(F, 'overlay', [0, h - 1], (g, p) => {
      this.bindLayer(T.ov, null);
      g.uniform1i(uLoc(g, p, 'uMode'), mode === 'add' ? 0 : 1);
      g.uniform4f(uLoc(g, p, 'uSeen'), seen ? seen.x : 0, seen ? seen.y : 0, seen ? seen.iz : 0, seen ? 1 : 0);
    });
    this.last.overlays++;
  }
  /**
   * A picture already on the card (a texture of the frame's size, premultiplied, its rows the frame's) laid on as overlay() lays a canvas: nothing sent up. The walk's interior drawn
   * by the card (src/walk/interior-gl.js), where the processor's canvas was laid before.
   */
  overlayTex(F, tex, mode) {
    this.pass(F, 'overlay', [0, F.h - 1], (g, p) => {
      this.bindLayer(tex, null);
      g.uniform1i(uLoc(g, p, 'uMode'), mode === 'add' ? 0 : 1);
      g.uniform4f(uLoc(g, p, 'uSeen'), 0, 0, 0, 0);
    });
    this.last.overlays++;
  }
  /** The picture moved by (jx, jy) pixels, what's uncovered black. */
  shift(F, jx, jy) {
    this.pass(F, 'shift', [0, F.h - 1], (g, p) => g.uniform2i(uLoc(g, p, 'uShift'), jx, jy));
  }
  /** The tables of a palette and dither on the card (made once each). */
  tables(q) {
    const key = `${q.palette}:${q.dither}`;
    let t = this.tabs.get(key);
    if (t) return t;
    const gl = this.gl, X = quantTextures(q);
    if (!X) return null;
    const up = (w, h, data) => { const tex = this.make(gl.RGBA8, w, h); gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT); gl.bindTexture(gl.TEXTURE_2D, tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data); gl.bindTexture(gl.TEXTURE_2D, null); return tex; };
    t = { kind: X.kind, mask: X.mask, shift: X.shift, a: up(256, X.m, X.A), t: X.T4 ? up(256, 128, X.T4) : null, c: X.C4 ? up(X.nColors, 1, X.C4) : null };
    this.tabs.set(key, t);
    return t;
  }
  /** The filmic tone curve over the whole picture (src/render/tone.js: u = toneUniform's [exposure, desat, 0, 0]), before the palette. */
  tone(F, u) {
    this.pass(F, 'tone', [0, F.h - 1], (g, p) => g.uniform4f(uLoc(g, p, 'uT'), u[0], u[1], u[2], u[3]));
    return true;
  }
  /**
   * The color grade over the whole picture (src/render/grade.js: u = gradeUniform's 16 numbers), after the tone curve and before the palette; eye: the eye's 1 x 1 texture
   * (post-gl.js eye) where u asks for its exposure; dither: no palette follows (the grade's steps on bytes broken up by the palette's fixed 4 x 4 order).
   */
  grade(F, u, eye = null, dither = true) {
    this.pass(F, 'grade', [0, F.h - 1], (g, p) => {
      g.uniform4f(uLoc(g, p, 'uG0'), u[0], u[1], u[2], u[3]);
      g.uniform4f(uLoc(g, p, 'uG1'), u[4], u[5], u[6], u[7]);
      g.uniform4f(uLoc(g, p, 'uG2'), u[8], u[9], u[10], eye ? u[11] : 0);
      g.uniform4f(uLoc(g, p, 'uG3'), u[12], u[13], u[14], dither ? 1 : 0);
      g.activeTexture(g.TEXTURE0 + UNITS.t0); g.bindTexture(g.TEXTURE_2D, eye);
    });
    const g = this.gl;
    g.activeTexture(g.TEXTURE0 + UNITS.t0); g.bindTexture(g.TEXTURE_2D, null);
    return true;
  }
  /** The palette and the dither (q: { palette, dither }, graphics.js quantOf's), over the whole picture. */
  quant(F, q) {
    const t = this.tables(q);
    if (!t) return false;
    this.pass(F, 'quant', [0, F.h - 1], (g, p) => {
      for (const [u, tex] of [[UNITS.t0, t.a], [UNITS.t1, t.t || t.a], [UNITS.t2, t.c || t.a]]) { g.activeTexture(g.TEXTURE0 + u); g.bindTexture(g.TEXTURE_2D, tex); }
      g.uniform4i(uLoc(g, p, 'uQ'), t.kind, t.mask, t.shift, 0);
    });
    const g = this.gl;
    for (const u of [UNITS.t0, UNITS.t1, UNITS.t2]) { g.activeTexture(g.TEXTURE0 + u); g.bindTexture(g.TEXTURE_2D, null); }
    return true;
  }
  /**
   * The newest color drawn on the device's canvas (resized to the picture's size, one pixel to a pixel: the picture's own,
   * nothing scaled here): the caller puts that canvas on the page's by one drawImage, scaled by the screen's own filter. Nothing
   * is read back.
   */
  present(F) {
    const gl = this.gl, c = this.dev.canvas, w = F.w, h = F.h;
    fitDevice(c, w, h); // (grown, never set to each pass's size in turn: the picture is the bottom-left w x h of it, device-canvas.js drawDevice puts that corner on a page canvas)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0 + UNITS.c);
    gl.bindTexture(gl.TEXTURE_2D, F.read().color);
    gl.useProgram(this.prog.present);
    gl.uniform2i(uLoc(gl, this.prog.present, 'uSize'), w, h);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, null);
    F.counts.passes++;
    return c;
  }
  /** The shaders tried: a small frame with a layer, a shift and a palette put through them, the numbers checked. Throws where they're wrong. */
  warm() {
    const gl = this.gl, F = new GpuFrame(gl, this.mode), w = 4, h = 4;
    F.size(w, h);
    const R = { w, h, focal: 1, buf: new ArrayBuffer(w * h * 4), depth: new Float32Array(w * h) };
    new Uint32Array(R.buf).fill(0xff402010);
    R.depth.fill(0.5);
    F.upload(R);
    const L = { w, h, buf: new ArrayBuffer(w * h * 4), depth: new Float32Array(w * h) };
    L.color = new Uint32Array(L.buf); L.color[5] = 0xff0000ff; L.depth[5] = 1; // (one pixel, nearer: red)
    this.opaque(F, L);
    this.quant(F, { palette: 'c64', dither: 0 });
    F.toCpu(R);
    const px = (x, y) => [...new Uint8Array(R.buf, (y * w + x) * 4, 4)].join();
    const ok = px(1, 1) === '255,0,0,255' && R.depth[5] === 1 && R.depth[0] === 0.5;
    F.release();
    if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL error trying the frame\'s composing shaders');
    if (!ok) throw new Error(`the frame's composing shaders gave back ${px(1, 1)} / ${R.depth[5]}, not 255,0,0,255 / 1`);
  }
}

let current = null, brokeGen = -1;
/**
 * The composing passes on the card as it is now (one a card, made again once it's back after a loss), or null: no card made,
 * it's lost, or a shader would not build here (then there is no GPU frame: the passes read their boxes back, as they did).
 */
export function gpuCompose() {
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuCompose(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The frame\'s composing shaders would not build here: no GPU frame, the passes read back as they did.', e); return null; }
  }
  return current;
}
/** For the tests: whether the composing passes failed to build on this card's generation. */
export const composeBroken = (generation) => brokeGen === generation;
onWarm((dev) => {
  try { const g = new GpuCompose(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The frame\'s composing shaders would not build here: no GPU frame, the passes read back as they did.', e); }
}, 'compose', { core: true }); // (the one frame itself: a throw here is not a pass left on the processor but no GPU frame at all)
export { frameOf };
