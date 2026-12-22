// The last processor-drawn parts of the flight frame on the graphics card, drawn: the WebGL2 side of gpu-last.js (GPU stage 5g). Programs (gpu-last-glsl.js): the points (specks, far points of light, a creature's smudge: instanced
// quads) and the cab (the visor, the struts, the rover's dash: triangles in the view's angles, and the aft camera's picture as a texture). Each is ONE pass of the shared GPU frame (src/render/gpu/frame.js): the picture's
// color is blended into, its depth read and, for a point of light and the cab, written, with no readback. What goes up is the records (48 bytes a point) and the cab's triangles (24 bytes a vertex) and, a frame, the
// small image of the rover's rear view. Anything wrong on the way (the card lost, an error) and the caller has the processor do it as it did before.
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk, gpuFeatureOn } from '../render/gpu/context.js';
import { frameOf } from '../render/gpu/frame.js';
import { build } from '../render/gpu/compose-gl.js';
import { POINT_VS, POINT_FS, CAB_VS, CAB_FS, CABIMG_VS, CABIMG_FS } from './gpu-last-glsl.js';
import { LAST, PT, REF, CABOPT } from './gpu-last.js';
import { glError } from '../render/gpu/gl-check.js';

const MAX_FAILS = 3;
export class GpuLast {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    if (dev.zMode !== 'float') throw new Error('the last parts want float render targets');
    this.prog = {};
    for (const [n, vs, fs] of [['point', POINT_VS, POINT_FS], ['cab', CAB_VS, CAB_FS], ['cabimg', CABIMG_VS, CABIMG_FS]]) {
      const p = build(gl, vs, fs, dev.zMode, `last ${n}`), loc = (u) => gl.getUniformLocation(p, u);
      gl.useProgram(p);
      gl.uniform1i(loc('uBaseZ'), 0);
      if (loc('uImg')) gl.uniform1i(loc('uImg'), 5);
      this.prog[n] = { p, u: { view: loc('uView'), f: loc('uF'), r: loc('uR'), u: loc('uU'), ref: loc('uRef'), depth: loc('uDepth'), rect: loc('uRect') } };
    }
    this.buf = gl.createBuffer(); this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 48, i * 16); gl.vertexAttribDivisor(i, 1); }
    this.cabBuf = gl.createBuffer(); this.cabVao = gl.createVertexArray();
    gl.bindVertexArray(this.cabVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.cabBuf);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 24, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 24, 8);
    gl.bindVertexArray(null);
    this.emptyVao = gl.createVertexArray();
    this.img = null;
    this.last = { points: 0, dots: 0, smudges: 0, cabTris: 0, images: 0, draws: 0, bytes: 0 };
  }
  ok() { return this.fails < MAX_FAILS && !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
  /** The list's points laid into the frame by depth. True once laid in; false (the frame untouched but for what is committed) where the card is lost or failed. */
  points(list) {
    if (!this.ok()) return false;
    try { this.drawPoints(list); this.fails = 0; gpuOk(); return true; } catch (e) { return this.fail(e, 'points'); }
  }
  /** The cab's triangles (gpu-last.js cabOps: { tris, n, images }) laid over the frame, depth too. */
  cab(ops, view) {
    if (!this.ok()) return false;
    try { this.drawCab(ops, view); this.fails = 0; gpuOk(); return true; } catch (e) { return this.fail(e, 'cab'); }
  }
  fail(e, what) {
    this.error = String((e && e.message) || e);
    if (++this.fails >= MAX_FAILS) console.warn(`The last parts' shader failed three times in a row (${what}): the processor draws them until a reload.`, e);
    gpuFailed(e);
    return false;
  }
  begin(Fr) {
    const gl = this.gl, w = Fr.w, h = Fr.h;
    const was = Fr.deferred; Fr.deferred = true;
    Fr.begin([0, 0, w - 1, h - 1], { z: 0 });
    Fr.deferred = was;
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST);
  }
  uniforms(P, v) {
    const gl = this.gl;
    gl.useProgram(P.p); gl.uniform4f(P.u.view, v.W, v.H, v.FOCAL, v.scale ?? v.W / 320);
    if (P.u.f) { gl.uniform3fv(P.u.f, v.f); gl.uniform3fv(P.u.r, v.r); gl.uniform3fv(P.u.u, v.u); }
  }
  drawPoints(list) {
    const gl = this.gl, Fr = frameOf(this.dev), v = list.view, D = list.D, n = list.n, S = LAST.floats;
    // the points that take the depth first (a far ship, a rock: opaque), then the mixes and the smudges over them
    const dots = [], rest = [];
    for (let i = 0; i < n; i++) (D[i * S + 3] === PT.dot ? dots : rest).push(i);
    const pack = (idx) => { const a = new Float32Array(idx.length * S); idx.forEach((i, j) => { for (let k = 0; k < S; k++) a[j * S + k] = D[i * S + k]; }); return a; };
    this.begin(Fr);
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    const P = this.prog.point;
    this.uniforms(P, v);
    let draws = 0, bytes = 0;
    if (dots.length) {
      const a = pack(dots);
      gl.disable(gl.BLEND); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.bufferData(gl.ARRAY_BUFFER, a, gl.STREAM_DRAW); bytes += a.byteLength;
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, dots.length); draws++;
    }
    if (rest.length) {
      const a = pack(rest);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      gl.bufferData(gl.ARRAY_BUFFER, a, gl.STREAM_DRAW); bytes += a.byteLength;
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, rest.length); draws++;
    }
    gl.disable(gl.BLEND);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindVertexArray(null);
    Fr.counts.uploads++; Fr.counts.px += n;
    Fr.commit();
    this.last = { ...this.last, points: n, dots: dots.length, smudges: list.nSmudge, draws, bytes };
    const err = glError(this, gl, `points|${Fr.w}x${Fr.h}|${dots.length > 0}${rest.length > 0}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the points`);
  }
  drawCab(ops, v) {
    const gl = this.gl, Fr = frameOf(this.dev);
    this.begin(Fr);
    let draws = 0, bytes = 0;
    const ref = REF, P = this.prog.cab, Q = this.prog.cabimg;
    const setRef = (X) => gl.uniform4f(X.u.ref, ref.focal, ref.w / 2, ref.h / 2, CABOPT.cabPinned ? 1 : 0);
    // the triangles: laid over with their alpha, then the depth where they stand (a pass of its own: a float depth is not blended)
    if (ops.n) {
      gl.bindVertexArray(this.cabVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.cabBuf);
      const a = new Float32Array(ops.tris);
      for (let i = 0; i < a.length; i += 6) { a[i + 2] /= 255; a[i + 3] /= 255; a[i + 4] /= 255; }
      gl.bufferData(gl.ARRAY_BUFFER, a, gl.STREAM_DRAW); bytes += a.byteLength;
      this.uniforms(P, v); setRef(P);
      gl.uniform1i(P.u.depth, 0); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
      gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, ops.n); draws++;
      gl.disable(gl.BLEND);
      gl.uniform1i(P.u.depth, 1); gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]);
      gl.drawArrays(gl.TRIANGLES, 0, ops.n); draws++;
    }
    // the images (the rover's aft camera): a texture each, sent now (small), nearest
    let k = 0;
    for (const im of ops.images) {
      const t = this.imageTex(k++, im.img);
      gl.bindVertexArray(this.emptyVao);
      this.uniforms(Q, v); setRef(Q); gl.uniform4f(Q.u.rect, im.rect[0], im.rect[1], im.rect[2], im.rect[3]);
      gl.activeTexture(gl.TEXTURE0 + 5); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.uniform1i(Q.u.depth, 0); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); draws++;
      gl.uniform1i(Q.u.depth, 1); gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); draws++;
      gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE0);
      bytes += (im.img.width || 0) * (im.img.height || 0) * 4;
    }
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindVertexArray(null);
    Fr.counts.uploads++;
    Fr.commit();
    this.last = { ...this.last, cabTris: ops.n / 3, images: ops.images.length, draws, bytes };
    const err = glError(this, gl, `cab|${Fr.w}x${Fr.h}|${ops.images.length > 0}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the cab`);
  }
  /** A texture for the k-th image, filled from the canvas now (a live picture: drawn again each frame). */
  imageTex(k, img) {
    const gl = this.gl;
    this.img = this.img || [];
    let t = this.img[k];
    if (!t) {
      t = this.img[k] = gl.createTexture();
      gl.activeTexture(gl.TEXTURE0 + 5); gl.bindTexture(gl.TEXTURE_2D, t);
      for (const [p, val] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, p, val);
    }
    gl.activeTexture(gl.TEXTURE0 + 5); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    return t;
  }
  /** Built and tried: one point of each kind and one triangle over a 4 x 4 frame. Throws where it won't build. */
  warm() {
    const Fr = frameOf(this.dev);
    Fr.size(4, 4);
    const R = { w: 4, h: 4, buf: new ArrayBuffer(64), depth: new Float32Array(16) };
    Fr.upload(R);
    const v = { W: 4, H: 4, FOCAL: 4, scale: 1, f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] };
    const l = { n: 3, nSmudge: 1, D: new Float64Array(36), view: v };
    l.D.set([0, 0, 10, PT.mix, 255, 255, 255, 0.5, 0, 0, 0, 1, 0, 0, 10, PT.dot, 255, 255, 255, 1, 0, 0, 0, 1, 0, 0, 10, PT.smudge, 255, 255, 255, 0.5, 1, 0, 0, 1]);
    this.drawPoints(l);
    this.drawCab({ n: 3, tris: new Float32Array([0, 0, 255, 0, 0, 1, 160, 0, 255, 0, 0, 1, 0, 90, 255, 0, 0, 1]), images: [] }, v);
    Fr.where = 'cpu';
  }
}
let current = null, stand = undefined, brokeGen = -1;
/** The last parts' drawer on the card as it is now, or null (no card, lost, or its shader would not build). */
export function gpuLast() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('last')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuLast(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The last parts\' shader would not build here: the processor draws them.', e); return null; }
  }
  return current;
}
/** For the tests: a stand-in for the drawer (points(list), cab(ops, view)), null for none, undefined for the real one again. */
export function setGpuLastForTest(s) { stand = s; }
onWarm((dev) => { try { const g = new GpuLast(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The last parts\' shader would not build here: the processor draws them.', e); throw e; } });
