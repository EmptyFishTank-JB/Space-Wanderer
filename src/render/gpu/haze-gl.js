// The galaxy map's territory HAZE on the graphics card (render/haze.js is the processor's twin, sum for sum). Three small passes on
// the map's own card (mapgl.js), all at the low resolution of haze.js hazeDims except the last:
//   1. splat: one instanced draw, a quad over each sphere's texels (the instance list haze.js buildScene makes: the sphere in the
//      camera's axes, its texel box, its faction color); the fragment shader evaluates the sphere's line integral at its texel and the
//      two additive targets (RGBA16F) take the sums: [w c, w] and [x^P]
//   2. resolve: one triangle at the buffer's size, the sums to the premultiplied color (RGBA8)
//   3. blit: that small picture, bilinear, over the map's canvas where the geometry's frame puts the layer (the window only)
// Anything wrong on the way (no WebGL2 or float color buffers, the card lost, a shader that won't build, an error) and nothing is
// drawn: the caller draws the same haze on the processor, and three failures in a row turn the card's haze off until a reload.
import { buildHaze, hazeDims, hazeWorld, hazeTexels, HazeWorld, hazeBlobs, hazeCount, STRIDE, HAZE_P, HAZE_Q, HAZE_DN, HAZE_D0, HAZE_A, HAZE_NEAR } from '../haze.js';
import { mapGl, mapGlSized, mapGlGeneration } from './mapgl.js';
import { forgetGeoFrame } from './mapgeo-gl.js';

/** A buffer write's cost counted as this many bytes sent (a join that sends no more than this saves a call), and the most calls a buffer. */
export const CALL_BYTES = 8192, MAX_RECTS = 16;
/**
 * Sorted, disjoint runs [[a, b]] (b exclusive) joined where the gap between two is at most `gap`, then, past `max`, across the smallest gaps
 * till there are `max`: the same items sent in fewer calls (the haze's instances; it lived in bubbles-world.js, removed with the bubble view).
 */
export function joinRuns(runs, gap, max = MAX_RECTS) {
  const R = [];
  for (const [a, b] of runs) { const l = R[R.length - 1]; if (l && a - l[1] <= gap) l[1] = Math.max(l[1], b); else R.push([a, b]); }
  while (R.length > max) { let k = 0; for (let i = 1; i + 1 < R.length; i++) if (R[i + 1][0] - R[i][1] < R[k + 1][0] - R[k][1]) k = i; R.splice(k, 2, [R[k][0], R[k + 1][1]]); }
  return R;
}

const fl = (x) => (Number.isInteger(x) ? `${x}.0` : String(x));

const SPLAT_VS = `#version 300 es
precision highp float;
uniform vec2 uBuf; // the buffer's size (texels)
in vec4 aA; // mf, mr, mu, r
in vec4 aB; // i0, j0, i1, j1 (texels; the quad is [i0, i1) x [j0, j1))
in vec4 aC; // r, g, b, the color's weight
flat out vec4 vA;
flat out vec4 vC;
void main() {
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  vec2 p = mix(aB.xy, aB.zw, c);
  gl_Position = vec4(p / uBuf * 2.0 - 1.0, 0.0, 1.0);
  vA = aA; vC = aC;
}`;
/**
 * The world splat (stage 4): the instances are haze.js hazeWorld's, uploaded once a set; this works out what buildHaze worked out on the
 * processor every frame: the sphere in the camera's axes (the eye uE relative to the origin subtracted), its silhouette's box (haze.js
 * silhouette, rule for rule) and the texels it reaches within uTi; one that can't show is put off the target (nothing drawn).
 */
export const SPLAT_WORLD_VS = `#version 300 es
precision highp float;
uniform vec2 uBuf;
uniform vec3 uE, uF, uR, uU;
uniform vec4 uCam; // cx, cy, foc, S
uniform vec4 uTi;  // the texels in reach: i0, j0, i1, j1 (the last included)
in vec4 aA; // x, y, z (relative to the origin), r
in vec4 aB;
in vec4 aC; // r, g, b, the color's weight
flat out vec4 vA;
flat out vec4 vC;
void main() {
  vec3 m = aA.xyz - uE;
  float mf = dot(m, uF), mr = dot(m, uR), mu = dot(m, uU), rad = aA.w, D2 = mf * mf + mr * mr + mu * mu;
  vec4 b = vec4(-1e9, 1e9, -1e9, 1e9);
  bool shows = rad > 0.0 && !(mf < -rad); // (an emptied slot, r 0: nothing)
  if (shows && !(D2 <= rad * rad * 1.0001 || mf < rad * 1.0001)) {
    float kk = mf * mf - rad * rad, ex = rad * sqrt(max(0.0, mr * mr + kk)), ey = rad * sqrt(max(0.0, mu * mu + kk));
    b = vec4(uCam.x + uCam.z * (mr * mf - ex) / kk - 1.0, uCam.x + uCam.z * (mr * mf + ex) / kk + 1.0, uCam.y - uCam.z * (mu * mf + ey) / kk - 1.0, uCam.y - uCam.z * (mu * mf - ey) / kk + 1.0);
  }
  float S = uCam.w, i0 = max(uTi.x, ceil(b.x / S - 0.5)), i1 = min(uTi.z, floor(b.y / S - 0.5)), j0 = max(uTi.y, ceil(b.z / S - 0.5)), j1 = min(uTi.w, floor(b.w / S - 0.5));
  if (!shows || i1 < i0 || j1 < j0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = vec4(0.0); vC = vec4(0.0); return; }
  vec2 c = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  vec2 p = mix(vec2(i0, j0), vec2(i1 + 1.0, j1 + 1.0), c);
  gl_Position = vec4(p / uBuf * 2.0 - 1.0, 0.0, 1.0);
  vA = vec4(mf, mr, mu, rad); vC = aC;
}`;
export const SPLAT_FS = `#version 300 es
precision highp float;
uniform vec4 uCam; // cx, cy, foc, S (the texel's size in the picture's px)
flat in vec4 vA;
flat in vec4 vC;
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
const float NEAR = ${fl(HAZE_NEAR)};
const float INV_DN = ${fl(1 / HAZE_DN)};
void main() {
  vec2 s = (gl_FragCoord.xy * uCam.w - uCam.xy) / uCam.z;
  float sx = s.x, sy = s.y, mf = vA.x, mr = vA.y, mu = vA.z, r = vA.w, ir2 = 1.0 / (r * r);
  float a = 1.0 + sx * sx + sy * sy, bq = mf + sx * mr - sy * mu;
  vec3 c = vec3(-mr * sy - mu * sx, mu + mf * sy, mf * sx - mr);
  float w = 1.0 - dot(c, c) / a * ir2;
  if (w <= 0.0) discard;
  float h = r * sqrt(w), na = sqrt(a), u0 = max(NEAR * na - bq / na, -h);
  if (u0 >= h) discard;
  float x = ((2.0 / 3.0) * w * h - (w * u0 - u0 * u0 * u0 * ir2 / 3.0)) * INV_DN, x2 = x * x;
  float wq = ${HAZE_Q === 1 ? 'x' : 'x2'} * vC.w;
  o0 = vec4(wq * vC.rgb, wq);
  o1 = vec4(x2 * x2, 0.0, 0.0, 0.0);
}`;
const TRI_VS = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID & 1) << 2) - 1.0, float((gl_VertexID & 2) << 1) - 1.0);
  gl_Position = vec4(p, 0.0, 1.0);
}`;
export const RESOLVE_FS = `#version 300 es
precision highp float;
uniform sampler2D uT0, uT1;
out vec4 o;
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy);
  vec4 t0 = texelFetch(uT0, q, 0);
  float sp = texelFetch(uT1, q, 0).r;
  if (!(sp > 1e-12) || !(t0.a > 0.0)) { o = vec4(0.0); return; }
  float D = ${fl(HAZE_DN)} * sqrt(sqrt(sp)), a = ${fl(HAZE_A)} * (1.0 - exp(-D / ${fl(HAZE_D0)}));
  o = vec4(t0.rgb * (a / t0.a), a);
}`;
const BLIT_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uSize; // the canvas (device px)
uniform vec3 uPic; // the picture's W, H and the texel's size S (picture px)
out vec4 o;
void main() {
  vec2 pic = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) * uPic.xy / uSize;
  o = texture(uTex, pic / (vec2(textureSize(uTex, 0)) * uPic.z));
}`;

function shader(gl, type, src, what) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the haze's ${what}: ${gl.getShaderInfoLog(s)}`);
  return s;
}
function program(gl, vs, fs, what, attribs = null) {
  const p = gl.createProgram();
  gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, vs, `${what} vertex shader`));
  gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, fs, `${what} shader`));
  if (attribs) attribs.forEach((a, i) => gl.bindAttribLocation(p, i, a));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`the haze's ${what}: ${gl.getProgramInfoLog(p)}`);
  return p;
}

export class GpuHaze {
  /** On the map's card (mapgl.js): its programs, targets and buffers. Throws where they can't be made (no float color buffers). */
  constructor(m) {
    const gl = (this.gl = m.gl);
    this.m = m; this.gen = m.generation; this.drawn = 0;
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('the haze needs float color buffers (EXT_color_buffer_float)');
    this.splat = program(gl, SPLAT_VS, SPLAT_FS, 'splat', ['aA', 'aB', 'aC']);
    this.resolve = program(gl, TRI_VS, RESOLVE_FS, 'resolve');
    this.blitP = program(gl, TRI_VS, BLIT_FS, 'blit');
    this.su = { buf: gl.getUniformLocation(this.splat, 'uBuf'), cam: gl.getUniformLocation(this.splat, 'uCam') };
    this.ru = { t0: gl.getUniformLocation(this.resolve, 'uT0'), t1: gl.getUniformLocation(this.resolve, 'uT1') };
    this.bu = { tex: gl.getUniformLocation(this.blitP, 'uTex'), size: gl.getUniformLocation(this.blitP, 'uSize'), pic: gl.getUniformLocation(this.blitP, 'uPic') };
    this.vao = gl.createVertexArray(); this.buf = gl.createBuffer(); this.cap = 0;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    [0, 1, 2].forEach((i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, STRIDE * 4, i * 16); gl.vertexAttribDivisor(i, 1); });
    gl.bindVertexArray(null);
    this.empty = gl.createVertexArray(); // (the resolve's and the blit's triangle: from the vertex's index alone)
    this.acc = [gl.createTexture(), gl.createTexture()]; this.out = gl.createTexture();
    this.fboAcc = gl.createFramebuffer(); this.fboOut = gl.createFramebuffer(); this.bw = 0; this.bh = 0; this.pic = [1, 1, 1];
  }
  tex(t, fmt, w, h, filter) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  /** The buffer's textures sized bw x bh (immutable storage: made again when the size changes). */
  ensure(bw, bh) {
    const gl = this.gl;
    if (this.bw === bw && this.bh === bh) return;
    for (const t of [...this.acc, this.out]) gl.deleteTexture(t);
    this.acc = [gl.createTexture(), gl.createTexture()]; this.out = gl.createTexture();
    this.tex(this.acc[0], gl.RGBA16F, bw, bh, gl.NEAREST); this.tex(this.acc[1], gl.RGBA16F, bw, bh, gl.NEAREST); this.tex(this.out, gl.RGBA8, bw, bh, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboAcc);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.acc[0], 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.acc[1], 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE && !gl.isContextLost()) throw new Error('the haze\'s float targets are not complete on this card');
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboOut);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.out, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.bw = bw; this.bh = bh;
  }
  /**
   * One picture of the world instances (stage 4): w (hazeWorld's { n, inst, O, key }) up only when its key changed, then the splat's
   * vertex shader places each one for the camera, and the resolve as draw(). cam, size, view as buildHaze's.
   */
  drawWorld(w, cam, size, view) {
    const gl = this.gl;
    if (!this.splatW) {
      this.splatW = program(gl, SPLAT_WORLD_VS, SPLAT_FS, 'world splat', ['aA', 'aB', 'aC']);
      this.wu = {}; for (const n of ['uBuf', 'uE', 'uF', 'uR', 'uU', 'uCam', 'uTi']) this.wu[n] = gl.getUniformLocation(this.splatW, n);
      this.vaoW = gl.createVertexArray(); this.bufW = gl.createBuffer(); this.wKey = null;
      gl.bindVertexArray(this.vaoW); gl.bindBuffer(gl.ARRAY_BUFFER, this.bufW);
      [0, 1, 2].forEach((i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, STRIDE * 4, i * 16); gl.vertexAttribDivisor(i, 1); });
      gl.bindVertexArray(null);
    }
    this.draw({ dims: hazeDims(size.w, size.h), cam, size, view, n: w.n, world: w });
  }
  /** The world splat's program, its instances (the slots written since the last picture: all of them for a new list or another context, else their runs) and uniforms. */
  worldSplat(w, cam, size, view, bw, bh, S) {
    const gl = this.gl;
    gl.useProgram(this.splatW);
    gl.bindVertexArray(this.vaoW); gl.bindBuffer(gl.ARRAY_BUFFER, this.bufW);
    const fresh = this.wKey !== w || this.wCap !== w.cap, up = w.take();
    if (fresh || up.full) { gl.bufferData(gl.ARRAY_BUFFER, w.inst, gl.DYNAMIC_DRAW); this.wKey = w; this.wCap = w.cap; hazeUploads.bytes = w.inst.byteLength; }
    // (a pan's scattered slots in a few calls, not one a run: joinRuns)
    else for (const [a, b] of joinRuns(up.runs, Math.ceil(CALL_BYTES / (STRIDE * 4)), MAX_RECTS)) { const part = w.inst.subarray(a * STRIDE, b * STRIDE); gl.bufferSubData(gl.ARRAY_BUFFER, a * STRIDE * 4, part); hazeUploads.bytes += part.byteLength; }
    const e = [cam.C[0] - w.O[0], cam.C[1] - w.O[1], cam.C[2] - w.O[2]];
    gl.uniform2f(this.wu.uBuf, bw, bh); gl.uniform3fv(this.wu.uE, e); gl.uniform3fv(this.wu.uF, cam.f); gl.uniform3fv(this.wu.uR, cam.r); gl.uniform3fv(this.wu.uU, cam.u);
    gl.uniform4f(this.wu.uCam, cam.cx, cam.cy, cam.foc, S); gl.uniform4fv(this.wu.uTi, hazeTexels(size, view));
  }
  /** One picture: the scene (haze.js buildScene) splatted and resolved into the small texture (the window is laid on the canvas by blit). */
  draw(sc) {
    const gl = this.gl, { bw, bh, S } = sc.dims, { cx, cy, foc } = sc.cam;
    this.ensure(bw, bh); this.drawn++; this.pic = [sc.size.w, sc.size.h, S];
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.SCISSOR_TEST); gl.disable(gl.CULL_FACE);
    gl.viewport(0, 0, bw, bh);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboAcc);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
    if (sc.n && sc.world) this.worldSplat(sc.world, sc.cam, sc.size, sc.view, bw, bh, S); // (stage 4: the kept list, placed by the vertex shader)
    else if (sc.n) {
      gl.useProgram(this.splat);
      gl.uniform2f(this.su.buf, bw, bh); gl.uniform4f(this.su.cam, cx, cy, foc, S);
      gl.bindVertexArray(this.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
      const bytes = sc.inst.byteLength;
      if (bytes > this.cap) { this.cap = Math.max(bytes, this.cap * 2, 1 << 14); gl.bufferData(gl.ARRAY_BUFFER, this.cap, gl.DYNAMIC_DRAW); }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, sc.inst);
    }
    if (sc.n) {
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sc.n);
      gl.disable(gl.BLEND);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fboOut);
    gl.useProgram(this.resolve);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.acc[0]);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.acc[1]);
    gl.uniform1i(this.ru.t0, 0); gl.uniform1i(this.ru.t1, 1);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindVertexArray(null);
    this.view = sc.view;
  }
  /** The small picture over what is on the canvas (cw x ch device pixels), bilinear, in the window only. clear: the canvas cleared first (the picture alone). */
  blit(cw, ch, clear = false) {
    const gl = this.gl, [W, H, S] = this.pic, v = this.view;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cw, ch);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    if (clear) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    gl.enable(gl.SCISSOR_TEST);
    const x0 = Math.max(0, Math.round((v.x0 * cw) / W)), x1 = Math.min(cw, Math.round((v.x1 * cw) / W)), y0 = Math.max(0, Math.round((v.y0 * ch) / H)), y1 = Math.min(ch, Math.round((v.y1 * ch) / H));
    gl.scissor(x0, ch - y1, Math.max(0, x1 - x0), Math.max(0, y1 - y0)); // (GL's rows count from the bottom)
    gl.useProgram(this.blitP);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.out);
    gl.uniform1i(this.bu.tex, 0); gl.uniform2f(this.bu.size, cw, ch); gl.uniform3f(this.bu.pic, W, H, S);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(null);
  }
}

let inst = null, failures = 0, off = false, standIn;
/** What the last world picture sent up (bytes: the instances, a set's first picture only), for the harness. */
export const hazeUploads = { bytes: 0 };
let hazeWorldOn = true, world = null;
/** Whether the haze's instances are kept in the world and placed by the card (stage 4: the default) or made by the processor each picture (buildHaze). */
export function setHazeWorld(on) { hazeWorldOn = !!on; }
export const hazeWorldMode = () => (hazeWorldOn ? 'w' : 'p');
/** A stand-in for the card (the tests'): { render(...) -> { canvas, n } | null }, or undefined to use the real one. */
export function setGpuHazeForTest(s) { standIn = s; }
/** The loading screen's warm-up (src/render/warm-list.js): the haze's programs, targets and buffers made on the map's card now, kept as the map keeps them. False where there is none. */
export function prewarmHaze() {
  if (off || standIn !== undefined) return false;
  const m = mapGl();
  if (!m || m.lost || m.gl.isContextLost()) return false;
  if (!inst || inst.gen !== m.generation) inst = new GpuHaze(m);
  return true;
}
/** Whether the card's haze can be tried at all (no WebGL2 or float color buffers, or three failures in a row, and it can't). */
export const gpuHazeOff = () => off;
/** Forget the failures (a reload does; the tests). */
export function resetGpuHaze() { inst = null; failures = 0; off = false; }

/**
 * The map's haze drawn on the card: spheres (galview.js bubbleSpheres' list), cols, cam, size { w, h }, view { x0, y0, x1, y1 }, opts.max,
 * opts.fill (bubblefill.js's result for these spheres), opts.layer (for the map's one frame, laid by whoever has it), opts.finish (wait for
 * the card: for timing). Returns { n, ms, layer, canvas } or null where it can't be drawn (the caller draws it on the processor).
 */
export function renderHazeGpu(spheres, cols, cam, size, view, opts = {}) {
  if (standIn !== undefined) return standIn ? standIn.render(spheres, cols, cam, size, view, opts) : null;
  if (off) return null;
  const m = opts.layer ? mapGl() : mapGlSized(size.w, size.h);
  if (!m || m.lost || m.gl.isContextLost()) return null;
  try {
    hazeUploads.bytes = 0;
    if (!inst || inst.gen !== m.generation) inst = new GpuHaze(m);
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    let sc;
    const cap = opts.max || 6000, total = spheres.length + (opts.fill ? hazeBlobs(opts.fill, spheres).length : 0);
    if (hazeWorldOn && (total <= cap || hazeCount(spheres, cam, size, view, opts.fill, cap) <= cap)) { // (none to leave out by distance: all of them, or all that reach the picture, under the cap; else buildHaze's nearest)
      if (!world) world = new HazeWorld();
      world.sync(spheres, cols, cam.C, { fill: opts.fill, setSig: opts.setSig || '' });
      inst.drawWorld(world, cam, size, view);
      sc = { n: world.n };
    } else { sc = buildHaze(spheres, cols, cam, size, view, { fill: opts.fill, max: opts.max || 6000 }); inst.draw(sc); }
    if (opts.finish) m.gl.finish();
    if (m.gl.isContextLost()) return null;
    failures = 0;
    const g = inst, out = { n: sc.n, ms: typeof performance !== 'undefined' ? performance.now() - t0 : 0, layer: { inst: g, gen: m.generation, id: 'haze' } };
    Object.defineProperty(out, 'canvas', { enumerable: true, get() { const mm = mapGl(); if (!mm || mm.lost || g.gen !== mm.generation) return null; if (mm.canvas.width !== size.w || mm.canvas.height !== size.h) { mm.canvas.width = size.w; mm.canvas.height = size.h; } forgetGeoFrame(); g.blit(size.w, size.h, true); return mm.canvas; } });
    return out;
  } catch (e) {
    if (m.gl.isContextLost()) return null;
    inst = null;
    if (++failures >= 3) { off = true; console.warn('The GPU haze failed three times in a row: the processor draws it until a reload.', e); }
    return null;
  }
}
export { mapGlGeneration, hazeDims, HAZE_P };
