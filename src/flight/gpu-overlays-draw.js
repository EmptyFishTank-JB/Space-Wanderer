// The flight frame's 2D overlays on the graphics card, drawn: the WebGL2 side of gpu-overlays.js (GPU stage 5e). Three programs (gpu-overlays-glsl.js): the streaks and the glows as instanced quads, the tint as one
// pass over the frame. All in ONE pass of the shared GPU frame (src/render/gpu/frame.js): the picture's color is blended into, its depth read (the streaks and the glare are tested against it) and left alone, with no
// readback. What goes up is the records (48 bytes a streak or glow) and a handful of uniforms: no canvas, nothing the picture's size. Anything wrong on the way (the card lost, an error) and the caller has the
// processor draw the canvases as it did before (render.js overlays).
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk } from '../render/gpu/context.js';
import { frameOf } from '../render/gpu/frame.js';
import { build } from '../render/gpu/compose-gl.js';
import { STREAK_VS, STREAK_FS, GLOW_VS, GLOW_FS, TINT_VS, TINT_FS } from './gpu-overlays-glsl.js';
import { OV, tintLayers } from './gpu-overlays.js';

const MAX_FAILS = 3;
export class GpuOverlays {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    if (dev.zMode !== 'float') throw new Error('the overlays want float render targets');
    this.prog = {};
    for (const [n, vs, fs] of [['streak', STREAK_VS, STREAK_FS], ['glow', GLOW_VS, GLOW_FS], ['tint', TINT_VS, TINT_FS]]) {
      const p = build(gl, vs, fs, dev.zMode, `overlay ${n}`), loc = (u) => gl.getUniformLocation(p, u);
      gl.useProgram(p);
      if (loc('uBaseZ')) gl.uniform1i(loc('uBaseZ'), 0);
      this.prog[n] = { p, u: { view: loc('uView'), f: loc('uF'), r: loc('uR'), u: loc('uU'), time: loc('uTime'), skim: loc('uSkim'), sup: loc('uSup'), flash: loc('uFlash') } };
    }
    this.buf = gl.createBuffer(); this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 48, i * 16); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(null);
    this.empty = gl.createVertexArray();
    this.last = { streaks: 0, glows: 0, tint: false, draws: 0, bytes: 0 };
  }
  /** The list's overlays blended into the frame. True once laid in; false (the frame untouched but for what is committed) where the card is lost or failed. */
  overlays(list) {
    if (this.fails >= MAX_FAILS || this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return false;
    try {
      this.draw(list); this.fails = 0; gpuOk(); return true;
    } catch (e) {
      this.error = String((e && e.message) || e);
      if (++this.fails >= MAX_FAILS) console.warn('The overlays\' shader failed three times in a row: the processor draws them until a reload.', e);
      gpuFailed(e);
      return false;
    }
  }
  draw(list) {
    const gl = this.gl, Fr = frameOf(this.dev), v = list.view, w = Fr.w, h = Fr.h;
    const was = Fr.deferred; Fr.deferred = true;
    Fr.begin([0, 0, w - 1, h - 1], { z: 0 });
    Fr.deferred = was;
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]); // (the depth stays what it was)
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    let draws = 0, bytes = 0;
    const set = (P) => {
      gl.useProgram(P.p); gl.uniform4f(P.u.view, v.W, v.H, v.FOCAL, v.scale);
      gl.uniform3fv(P.u.f, v.f); gl.uniform3fv(P.u.r, v.r); gl.uniform3fv(P.u.u, v.u);
      if (P.u.time) gl.uniform1f(P.u.time, Math.floor(v.t * 8));
    };
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    if (list.ns) {
      const data = new Float32Array(list.S.subarray(0, list.ns * OV.floats));
      set(this.prog.streak); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW); bytes += data.byteLength;
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, list.ns); draws++;
    }
    if (list.ng) {
      const data = new Float32Array(list.G.subarray(0, list.ng * OV.floats));
      set(this.prog.glow); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW); bytes += data.byteLength;
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, list.ng); draws++;
    }
    const T = list.tint;
    if (T && (T.skim || T.sup || T.flash > 0)) {
      const P = this.prog.tint;
      gl.bindVertexArray(this.empty);
      gl.useProgram(P.p); gl.uniform4f(P.u.view, v.W, v.H, v.FOCAL, v.scale);
      gl.uniform4f(P.u.skim, T.skim ? T.skim.k : 0, T.skim ? T.skim.hot : 0, T.skim ? 1 : 0, 0);
      gl.uniform4f(P.u.sup, T.sup ? 1 : 0, 0, 0, 0);
      gl.uniform4f(P.u.flash, T.flash || 0, 0, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3); draws++; bytes += 48;
    }
    gl.disable(gl.BLEND);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindVertexArray(null);
    Fr.counts.uploads++; Fr.counts.px += list.ns + list.ng;
    Fr.commit();
    this.last = { streaks: list.ns, glows: list.ng, tint: !!(T && (T.skim || T.sup || T.flash > 0)), draws, bytes };
    const err = gl.getError();
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the overlays`);
  }
  /** Built and tried: one streak, one glow and a tint over a 4 x 4 frame. Throws where it won't build. */
  warm() {
    const Fr = frameOf(this.dev);
    Fr.size(4, 4);
    const R = { w: 4, h: 4, buf: new ArrayBuffer(64), depth: new Float32Array(16) };
    Fr.upload(R);
    const l = { ns: 1, ng: 1, S: new Float64Array(12), G: new Float64Array(12), tint: { skim: { k: 1, hot: 0.5 }, sup: true, flash: 0.2 }, view: { W: 4, H: 4, FOCAL: 4, scale: 1, t: 0, f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] } };
    l.S.set([0, 0, 100, 0.5, 0, 0, 80, 0.5, 1, 0, 0, 0]); l.G.set([0, 0, 100, 3, 255, 255, 255, 0.5, -1, 0, 0, 0]);
    this.draw(l);
    Fr.where = 'cpu';
  }
}
let current = null, stand = undefined, brokeGen = -1;
/** The overlays' drawer on the card as it is now, or null (no card, lost, or its shader would not build). */
export function gpuOverlays() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuOverlays(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The overlays\' shader would not build here: the processor draws them.', e); return null; }
  }
  return current;
}
/** For the tests: a stand-in for the drawer (overlays(list)), null for none, undefined for the real one again. */
export function setGpuOverlaysForTest(s) { stand = s; }
onWarm((dev) => { try { const g = new GpuOverlays(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The overlays\' shader would not build here: the processor draws them.', e); } });
export { tintLayers };
