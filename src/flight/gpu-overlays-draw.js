// The flight frame's 2D overlays on the graphics card, drawn: the WebGL2 side of gpu-overlays.js (GPU stage 5e). Three programs (gpu-overlays-glsl.js): the streaks and the glows as instanced quads, the tint as one
// pass over the frame. All in ONE pass of the shared GPU frame (src/render/gpu/frame.js): the picture's color is blended into, its depth read (the streaks and the glare are tested against it) and left alone, with no
// readback. What goes up is the records (48 bytes a streak or glow) and a handful of uniforms: no canvas, nothing the picture's size. Anything wrong on the way (the card lost, an error) and the caller has the
// processor draw the canvases as it did before (render.js overlays).
import { tickClock } from './card-time.js';
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk, gpuFeatureOn } from '../render/gpu/context.js';
import { frameOf } from '../render/gpu/frame.js';
import { build } from '../render/gpu/compose-gl.js';
import { STREAK_VS, STREAK_FS, STREAK_BENT_VS, STREAK_BENT_FS, GLOW_VS, GLOW_FS, SPARK_VS, SPARK_FS, TINT_VS, TINT_FS } from './gpu-overlays-glsl.js';
import { emissiveFor } from '../render/emissive.js';
import { OV, tintLayers } from './gpu-overlays.js';
import { glError } from '../render/gpu/gl-check.js';
import { AIR_UNITS } from './gpu-fx-draw.js';

const MAX_FAILS = 3;
export class GpuOverlays {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    if (dev.zMode !== 'float') throw new Error('the overlays want float render targets');
    this.prog = {};
    for (const [n, vs, fs] of [['streak', STREAK_VS, STREAK_FS], ['bent', STREAK_BENT_VS, STREAK_BENT_FS], ['glow', GLOW_VS, GLOW_FS], ['spark', SPARK_VS, SPARK_FS], ['tint', TINT_VS, TINT_FS]]) {
      const p = build(gl, vs, fs, dev.zMode, `overlay ${n}`), loc = (u) => gl.getUniformLocation(p, u);
      gl.useProgram(p);
      if (loc('uBaseZ')) gl.uniform1i(loc('uBaseZ'), 0);
      for (const [k, v] of [['uAirL', AIR_UNITS.L], ['uAirT', AIR_UNITS.T]]) if (loc(k)) gl.uniform1i(loc(k), v); // (the air's fog map: gpu-fx-glsl.js AIR_FOG)
      this.prog[n] = { p, u: { airG: loc('uAirG'), airS: loc('uAirS'), view: loc('uView'), f: loc('uF'), r: loc('uR'), u: loc('uU'), time: loc('uTime'), skim: loc('uSkim'), sup: loc('uSup'), flash: loc('uFlash'), lens: loc('uLens'), lens2: loc('uLens2'), seg: loc('uSeg'), glare: loc('uGlare') } };
    }
    this.buf = gl.createBuffer(); this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 48, i * 16); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(null);
    this.empty = gl.createVertexArray();
    this.last = { streaks: 0, glows: 0, sparks: 0, segs: 0, bent: 0, tint: false, draws: 0, bytes: 0 };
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
    let draws = 0, bytes = 0, bent = 0;
    // (in a giant's air on the card: the air's fog map this frame (list.air, render-post.js gpuTail), read by the streaks and glows that carry a distance for it; none: uAirG says off)
    const A = list.air && list.air.tL ? list.air : null;
    if (A) { gl.activeTexture(gl.TEXTURE0 + AIR_UNITS.L); gl.bindTexture(gl.TEXTURE_2D, A.tL); gl.activeTexture(gl.TEXTURE0 + AIR_UNITS.T); gl.bindTexture(gl.TEXTURE_2D, A.tT); gl.activeTexture(gl.TEXTURE0); }
    const set = (P) => {
      gl.useProgram(P.p); gl.uniform4f(P.u.view, v.W, v.H, v.FOCAL, v.scale);
      gl.uniform3fv(P.u.f, v.f); gl.uniform3fv(P.u.r, v.r); gl.uniform3fv(P.u.u, v.u);
      if (P.u.time) gl.uniform1f(P.u.time, tickClock(v.t, 8));
      if (P.u.airG) { if (A) { gl.uniform4f(P.u.airG, A.nbx, A.nby, A.step, 1); gl.uniform4f(P.u.airS, A.s0, A.lr, A.n, A.off || 0); } else gl.uniform4f(P.u.airG, 1, 1, 1, 0); }
    };
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    if (list.ns) {
      // (the streaks seen straight are one quad each over the head and tail; one bent by a black hole's lens, a pass over the frame with the lens turned round: the records carry the flag)
      const all = list.S.subarray(0, list.ns * OV.floats), bentIdx = [];
      for (let i = 0; i < list.ns; i++) if (all[i * OV.floats + 9] > 0.5 && list.lens) bentIdx.push(i);
      const straight = bentIdx.length ? Array.from({ length: list.ns }, (_, i) => i).filter((i) => !bentIdx.includes(i)) : null;
      if (!straight || straight.length) {
        const rows = straight ? straight.flatMap((i) => Array.from(all.subarray(i * OV.floats, (i + 1) * OV.floats))) : null;
        const data = new Float32Array(rows || all);
        set(this.prog.streak); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW); bytes += data.byteLength;
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, data.length / OV.floats); draws++;
      }
      if (bentIdx.length) {
        const data = new Float32Array(bentIdx.flatMap((i) => Array.from(all.subarray(i * OV.floats, (i + 1) * OV.floats))));
        const L = list.lens, P = this.prog.bent;
        set(P); gl.uniform4f(P.u.lens, L.cx, L.cy, L.L, L.reach); gl.uniform2f(P.u.lens2, L.shadow, 0);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW); bytes += data.byteLength;
        gl.drawArraysInstanced(gl.TRIANGLES, 0, 3, bentIdx.length); draws++; bent = bentIdx.length;
      }
    }
    if (list.ng) {
      const data = new Float32Array(list.G.subarray(0, list.ng * OV.floats));
      set(this.prog.glow); gl.uniform1f(this.prog.glow.u.glare, emissiveFor('glare', Fr.colorMode === 'hdr')); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW); bytes += data.byteLength;
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, list.ng); draws++;
    }
    if (list.nsp) {
      const data = new Float32Array(list.Sp.subarray(0, list.nsp * OV.floats)), P = this.prog.spark;
      set(P); gl.uniform1i(P.u.seg, 0); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW); bytes += data.byteLength;
      gl.drawArraysInstanced(gl.POINTS, 0, 1, list.nsp); draws++;
    }
    if (list.nsg) {
      const data = new Float32Array(list.Sg.subarray(0, list.nsg * OV.floats)), P = this.prog.spark;
      set(P); gl.uniform1i(P.u.seg, 1); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW); bytes += data.byteLength;
      gl.drawArraysInstanced(gl.LINES, 0, 2, list.nsg); draws++;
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
    Fr.counts.uploads++; Fr.counts.px += list.ns + list.ng + list.nsp + list.nsg;
    Fr.commit();
    this.last = { streaks: list.ns, glows: list.ng, sparks: list.nsp, segs: list.nsg, bent, tint: !!(T && (T.skim || T.sup || T.flash > 0)), draws, bytes };
    const err = glError(this, gl, `${Fr.w}x${Fr.h}|${list.ns > 0}${list.ng > 0}${list.nsp > 0}${list.nsg > 0}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the overlays`);
  }
  /** Built and tried: one streak, one glow and a tint over a 4 x 4 frame. Throws where it won't build. */
  warm() {
    const Fr = frameOf(this.dev);
    Fr.size(4, 4);
    const R = { w: 4, h: 4, buf: new ArrayBuffer(64), depth: new Float32Array(16) };
    Fr.upload(R);
    const l = { ns: 1, ng: 1, nsp: 1, nsg: 1, S: new Float64Array(12), G: new Float64Array(12), Sp: new Float64Array(12), Sg: new Float64Array(12), lens: { cx: 2, cy: 2, L: 2, reach: 6, shadow: 1 }, tint: { skim: { k: 1, hot: 0.5 }, sup: true, flash: 0.2 }, view: { W: 4, H: 4, FOCAL: 4, scale: 1, t: 0, f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] } };
    l.S.set([0, 0, 100, 0.5, 0, 0, 80, 0.5, 1, 1, 0, 0]); l.G.set([0, 0, 100, 3, 255, 255, 255, 0.5, -1, 1, 0, 0]); l.Sp.set([0, 0, 100, 0.5, 255, 255, 255, 0, 0, 0, 0, 0]); l.Sg.set([0, 0, 100, 0.5, 255, 255, 255, 0, 0, 1, 100, 0]);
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
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('overlays')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuOverlays(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The overlays\' shader would not build here: the processor draws them.', e); return null; }
  }
  return current;
}
/** For the tests: a stand-in for the drawer (overlays(list)), null for none, undefined for the real one again. */
export function setGpuOverlaysForTest(s) { stand = s; }
onWarm((dev) => { try { const g = new GpuOverlays(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The overlays\' shader would not build here: the processor draws them.', e); throw e; } });
export { tintLayers };
