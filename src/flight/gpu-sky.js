// The sky on the graphics card: render.js drawSky's gradient, nebulae, band, stars, halos, constellation lines and companion, drawn straight into the one GPU frame, so a flight frame sends no
// picture up for the sky. One full-screen pass (the air's gradient, or the dark, with the nebulae, and depth 0) and one draw of points (each a pixel added, as add() does: floor(c * a) is
// what the processor's truncation adds to a whole number). The stars and the band are a buffer made once a system (their directions; the card projects them); the constellations' pixels and
// the companion are a small buffer a frame. Card-only work: the processor's drawSky is left as it is (the fallback where this program will not build). Importable in Node: nothing runs on load.
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk, gpuFeatureOn } from '../render/gpu/context.js';
import { build, VS } from '../render/gpu/compose-gl.js';
import { framePassFs, packOn, packBegin, packEnd } from '../render/gpu/frame-pack.js';
import { AIR_GLSL, AIR, G } from '../render/scatter.js';
import { glError } from '../render/gpu/gl-check.js';
import { ENGINE } from '../render/gpu/state-cache.js';

/** Floats a point: its direction (or, for a screen one, its pixel) and amplitude; its color and whether it is a screen one; its pixel offset. */
export const SKY_FLOATS = 12;
export const MAX_NEBULAE = 48;

/** A point's record into out: d a world direction, c a color, a its amplitude (before the air's dimming), (dx, dy) pixels off the point's own, screen: d is a pixel (x, y) already. */
export function skyPoint(out, d, c, a, dx = 0, dy = 0, screen = false) { out.push(d[0], d[1], screen ? 0 : d[2], a, c[0], c[1], c[2], screen ? 1 : 0, dx, dy, 0, 0); }

/** The points that do not change while you are in a system (skyPoints' stars and band, as drawSky puts them): a Float32Array of records. */
export function staticSky(sk) {
  const out = [];
  for (const b of sk.band) skyPoint(out, b.d, b.c, b.a);
  for (const s of sk.stars) {
    skyPoint(out, s.d, s.c, s.a);
    if (s.big) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) skyPoint(out, s.d, s.c, s.a * 0.4, dx, dy);
    if (sk.band && s.m < 1.2) {
      const k = Math.min(1, (1.2 - s.m) / 3) * s.a;
      for (const [dx, dy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) skyPoint(out, s.d, s.c, 0.22 * k, dx, dy);
      for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) skyPoint(out, s.d, s.c, 0.16 * k, dx, dy);
    }
  }
  return new Float32Array(out);
}

const f = (x) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
/** The full-screen pass: the air's sky (drawSky's sums) or the dark, the nebulae over it (cloud(), in the order given), depth 0. */
export const SKY_FS = `#version 300 es
precision highp float;
precision highp int;
/*Z_GLSL*/
layout(location = 0) out vec4 oColor;
layout(location = 1) out vec4 oDepth;
uniform vec4 uView;      // W, H, FOCAL, air (1) or the dark (0)
uniform vec3 uF, uR, uU, uUp, uL;
uniform vec4 uSky;       // the air's color, its strength
uniform float uFs;       // its dust
uniform int uN;
uniform vec4 uNeb[${MAX_NEBULAE}];  // x, y, radius, strength
uniform vec4 uNebC[${MAX_NEBULAE}]; // color, seed
${AIR_GLSL}
// gfx.js hash() and noise3()
float hash3(int x, int y, int s) {
  uint h = uint(x) * 374761393u + uint(y) * 668265263u + uint(s) * 2147483647u;
  h = (h ^ (h >> 13u)) * 1274126177u;
  return float(h ^ (h >> 16u)) / 4294967296.0;
}
float corner(ivec3 c, int i, int j, int k, int s) { return hash3(c.x + i + (c.z + k) * 7919, c.y + j, s); }
float noise3(vec3 p, int s) {
  vec3 p0 = floor(p), t = p - p0;
  t = t * t * (3.0 - 2.0 * t);
  ivec3 c = ivec3(p0);
  return mix(mix(mix(corner(c, 0, 0, 0, s), corner(c, 1, 0, 0, s), t.x), mix(corner(c, 0, 1, 0, s), corner(c, 1, 1, 0, s), t.x), t.y),
             mix(mix(corner(c, 0, 0, 1, s), corner(c, 1, 0, 1, s), t.x), mix(corner(c, 0, 1, 1, s), corner(c, 1, 1, 1, s), t.x), t.y), t.z);
}
void main() {
  vec2 P = floor(gl_FragCoord.xy); // (framebuffer row j is the raster's row j)
  vec3 col = vec3(2.0, 3.0, 8.0);
  if (uView.w > 0.5) {
    float dx = (P.x + 0.5 - uView.x / 2.0) / uView.z, dy = -(P.y + 0.5 - uView.y / 2.0) / uView.z;
    vec3 d = normalize(uF + uR * dx + uU * dy);
    float zu = dot(d, uUp), sc = dot(d, uL), h = 1.0 - max(zu, 0.0), s = max(sc, 0.0), s2 = s * s, s4 = s2 * s2, k = uSky.w;
    float kk = k * (0.4 + 0.6 * h * h) + k * 0.8 * s4 * s4 * s2 * s2 + (uFs > 0.0 ? k * ${f(AIR.AUREOLE)} * uFs * fsFwd(${f(G.AIR)}, sc) : 0.0);
    col = clamp(floor(vec3(3.0, 4.0, 9.0) + uSky.rgb * kk), 0.0, 255.0);
  }
  for (int i = 0; i < ${MAX_NEBULAE}; i++) {
    if (i >= uN) break;
    vec4 n = uNeb[i], nc = uNebC[i];
    float gx = (P.x - n.x) / n.z, gy = (P.y - n.y) / n.z, q = gx * gx + gy * gy;
    if (q >= 1.0) continue;
    float w = (1.0 - q) * (1.0 - q) * n.w;
    if (nc.w != 0.0) w *= 0.4 + 0.9 * noise3(vec3(gx * 3.0 + nc.w, gy * 3.0, nc.w * 0.1), 7);
    col = clamp(floor(col + nc.rgb * w), 0.0, 255.0);
  }
  oColor = vec4(col / 255.0, 1.0);
  oDepth = zEncode(0.0);
}`;
export const POINT_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aPos;   // direction (or a pixel), amplitude
layout(location = 1) in vec4 aColor; // color, screen
layout(location = 2) in vec4 aOff;   // pixels off
uniform vec4 uView;                  // W, H, FOCAL, dim
uniform vec3 uF, uR, uU;
out vec3 vAdd;
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 1.0; vAdd = vec3(0.0);
  vec2 px;
  if (aColor.w > 0.5) px = aPos.xy;
  else {
    float z = dot(aPos.xyz, uF);
    if (z < 0.05) return;
    px = vec2(floor(uView.x / 2.0 + uView.z * dot(aPos.xyz, uR) / z), floor(uView.y / 2.0 - uView.z * dot(aPos.xyz, uU) / z));
  }
  px += aOff.xy;
  if (px.x < 0.0 || px.y < 0.0 || px.x >= uView.x || px.y >= uView.y) return;
  vAdd = max(floor(aColor.rgb * (aPos.w * uView.w)), 0.0) / 255.0;
  gl_Position = vec4((px.x + 0.5) / uView.x * 2.0 - 1.0, (px.y + 0.5) / uView.y * 2.0 - 1.0, 0.0, 1.0);
}`;
export const POINT_FS = `#version 300 es
precision highp float;
in vec3 vAdd;
layout(location = 0) out vec4 oColor;
void main() { oColor = vec4(vAdd, 1.0); }`;

export class GpuSky {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    this.packed = packOn(); // (Direct3D: the background one output, the frame's color and depth packed: frame-pack.js)
    this.bg = build(gl, VS, framePassFs(SKY_FS, this.packed), dev.zMode, 'sky');
    this.pt = build(gl, POINT_VS, POINT_FS, dev.zMode, 'sky points');
    const locs = (p, names) => Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)]));
    this.u = locs(this.bg, ['uView', 'uF', 'uR', 'uU', 'uUp', 'uL', 'uSky', 'uFs', 'uN', 'uNeb', 'uNebC']);
    this.pu = locs(this.pt, ['uView', 'uF', 'uR', 'uU']);
    const mk = () => {
      const buf = gl.createBuffer(), vao = gl.createVertexArray();
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, SKY_FLOATS * 4, i * 16); }
      gl.bindVertexArray(null);
      return { buf, vao, n: 0, key: null };
    };
    this.fixed = mk(); this.moving = mk(); this.empty = gl.createVertexArray();
    this.nebA = new Float32Array(MAX_NEBULAE * 4); this.nebC = new Float32Array(MAX_NEBULAE * 4);
    this.last = null;
  }
  /**
   * The moving points into B's buffer without a new array or a new buffer each frame (ENGINE.streams, state-cache.js): copied into a scratch array kept from frame to frame and sent with
   * bufferSubData into storage that grows (by doubling) only when they outgrow it. The draw reads the first B.n records, the same floats as before: the same pixels.
   */
  stream(B, list) {
    const gl = this.gl, n = list.length;
    if (!this.scratch || this.scratch.length < n) this.scratch = new Float32Array(Math.max(4096, 1 << Math.ceil(Math.log2(n))));
    const a = this.scratch;
    for (let i = 0; i < n; i++) a[i] = list[i];
    gl.bindBuffer(gl.ARRAY_BUFFER, B.buf);
    if ((B.cap || 0) < a.length) { gl.bufferData(gl.ARRAY_BUFFER, a.byteLength, gl.DYNAMIC_DRAW); B.cap = a.length; }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, a, 0, n);
    B.n = n / SKY_FLOATS;
    this.streamed = (this.streamed || 0) + n * 4;
  }
  get usable() { return this.fails < 3 && !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
  /**
   * The sky into the frame F (all of it, colors and depth: nothing is carried over, nothing sent up). s: { W, H, FOCAL, f, r, u, air: null | { up, L, c, k, fs }, nebulae: [{ x, y, rad, a, c, seed }],
   * key (what the fixed points are made from), fixed (a function giving them), moving (an array of records), dim, fixedK (the fixed points' share, default 1: 0 leaves the stars and band out) }. True once drawn; false (nothing committed) where it fails.
   */
  sky(F, s) {
    if (!this.usable) return false;
    try { this.draw(F, s); this.fails = 0; gpuOk(); return true; } catch (e) {
      this.error = String((e && e.message) || e);
      if (++this.fails >= 3) console.warn('The sky\'s shader failed three times in a row: the processor draws the sky until a reload.', e);
      gpuFailed(e);
      return false;
    }
  }
  draw(F, s) {
    const gl = this.gl, was = F.deferred;
    F.deferred = true;
    F.begin([0, 0, F.w - 1, F.h - 1], null, null, true);
    F.deferred = was;
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.SCISSOR_TEST);
    gl.useProgram(this.bg);
    const air = s.air, u = this.u;
    gl.uniform4f(u.uView, s.W, s.H, s.FOCAL, air ? 1 : 0);
    gl.uniform3fv(u.uF, s.f); gl.uniform3fv(u.uR, s.r); gl.uniform3fv(u.uU, s.u);
    if (air) { gl.uniform3fv(u.uUp, air.up); gl.uniform3fv(u.uL, air.L); gl.uniform4f(u.uSky, air.c[0], air.c[1], air.c[2], air.k); gl.uniform1f(u.uFs, air.fs > 0 ? air.fs : 0); }
    const nn = Math.min(MAX_NEBULAE, s.nebulae.length);
    for (let i = 0; i < nn; i++) { const n = s.nebulae[i]; this.nebA.set([n.x, n.y, n.rad, n.a], i * 4); this.nebC.set([n.c[0], n.c[1], n.c[2], n.seed], i * 4); }
    gl.uniform1i(u.uN, nn);
    if (nn) { gl.uniform4fv(u.uNeb, this.nebA.subarray(0, nn * 4)); gl.uniform4fv(u.uNebC, this.nebC.subarray(0, nn * 4)); }
    gl.bindVertexArray(this.empty);
    if (this.packed) packBegin(F);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.packed) packEnd(F);
    // the points: added one by one, saturating, as the processor's add() (the depth left at 0)
    let bytes = 0, points = 0;
    if (s.dim > 0.01) {
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE);
      gl.useProgram(this.pt);
      gl.uniform4f(this.pu.uView, s.W, s.H, s.FOCAL, s.dim);
      gl.uniform3fv(this.pu.uF, s.f); gl.uniform3fv(this.pu.uR, s.r); gl.uniform3fv(this.pu.uU, s.u);
      const set = (B, data) => { gl.bindBuffer(gl.ARRAY_BUFFER, B.buf); gl.bufferData(gl.ARRAY_BUFFER, data, B === this.fixed ? gl.STATIC_DRAW : gl.STREAM_DRAW); B.n = data.length / SKY_FLOATS; B.cap = 0; bytes += data.byteLength; };
      if (s.key !== this.fixed.key) { set(this.fixed, s.fixed()); this.fixed.key = s.key; }
      if (s.moving.length && ENGINE.streams) this.stream(this.moving, s.moving); else if (s.moving.length) set(this.moving, new Float32Array(s.moving)); else this.moving.n = 0;
      const fk = s.fixedK ?? 1; // (the stars and band left out where another pass draws them: Continuum's jump, gpu-jump-draw.js)
      for (const B of [this.fixed, this.moving]) {
        if (!B.n || (B === this.fixed && fk <= 0.001)) continue;
        gl.uniform4f(this.pu.uView, s.W, s.H, s.FOCAL, B === this.fixed ? s.dim * fk : s.dim);
        gl.bindVertexArray(B.vao); gl.drawArrays(gl.POINTS, 0, B.n); points += B.n;
      }
      gl.disable(gl.BLEND);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    }
    gl.bindVertexArray(null);
    F.commit();
    this.last = { points, nebulae: nn, bytes: bytes + (this.streamed || 0) };
    this.streamed = 0;
    const err = glError(this, gl, `${F.w}x${F.h}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the sky`);
  }
}

let current = null, stand = undefined, brokeGen = -1;
/** The sky's drawer on the card as it is now (one a card), or null: no card, it is lost, or the shader would not build (the processor draws the sky). Never makes a card itself. */
export function gpuSky() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('sky')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuSky(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The sky\'s shader would not build here: the processor draws it.', e); return null; }
  }
  return current.usable ? current : null;
}
/** For the tests: a stand-in for the drawer (sky(F, s)), null for none, undefined for the real one again. */
export function setGpuSkyForTest(s) { stand = s; }
onWarm((dev) => { try { current = new GpuSky(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The sky\'s shader would not build here: the processor draws it.', e); throw e; } }, 'sky');
