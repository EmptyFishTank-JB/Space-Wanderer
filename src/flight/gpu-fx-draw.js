// A race's particles on the graphics card, drawn: the WebGL2 side of gpu-fx.js. Two programs (gpu-fx-glsl.js: discs as instanced quads, lines as GL lines), each particle one instance of 12 floats; in the one GPU
// frame (src/render/gpu/frame.js) the pass reads the frame's depth and adds the particles' light by it, with no readback. Anything wrong on the way (the card lost, an error) and the caller lays the same
// particles in on the processor (FxList.toBlend).
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk } from '../render/gpu/context.js';
import { frameOf } from '../render/gpu/frame.js';
import { build } from '../render/gpu/compose-gl.js';
import { DISC_VS, DISC_FS, LINE_VS, LINE_FS, RING_VS, RING_FS } from './gpu-fx-glsl.js';
import { FX } from './gpu-fx.js';

const MAX_FAILS = 3;
export class GpuFx {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    if (dev.zMode !== 'float') throw new Error('the effects want float render targets');
    this.prog = {};
    for (const [n, vs, fs] of [['disc', DISC_VS, DISC_FS], ['line', LINE_VS, LINE_FS], ['ring', RING_VS, RING_FS]]) {
      const p = build(gl, vs, fs, dev.zMode, `fx ${n}`);
      gl.useProgram(p); gl.uniform1i(gl.getUniformLocation(p, 'uBaseZ'), 0);
      this.prog[n] = { p, u: { view: gl.getUniformLocation(p, 'uView'), f: gl.getUniformLocation(p, 'uF'), r: gl.getUniformLocation(p, 'uR'), u: gl.getUniformLocation(p, 'uU') } };
    }
    this.buf = gl.createBuffer(); this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 48, i * 16); gl.vertexAttribDivisor(i, 1); }
    this.ringBuf = gl.createBuffer(); this.ringVao = gl.createVertexArray(); // (a ring is four vec4: its own array)
    gl.bindVertexArray(this.ringVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.ringBuf);
    for (let i = 0; i < 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 64, i * 16); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(null);
    this.last = { rings: 0, discs: 0, lines: 0, draws: 0, bytes: 0 };
  }
  /** The list's particles added into the frame by depth (list: gpu-fx.js FxList). True once laid in; false (the frame untouched but for what is committed) where the card is lost or failed. */
  particles(list) {
    if (this.fails >= MAX_FAILS || this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return false;
    try {
      this.draw(list); this.fails = 0; gpuOk(); return true;
    } catch (e) {
      this.error = String((e && e.message) || e);
      if (++this.fails >= MAX_FAILS) console.warn('The effects shader failed three times in a row: the processor lays the particles in until a reload.', e);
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
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    let draws = 0, bytes = 0;
    const set = (P) => { gl.useProgram(P.p); gl.uniform4f(P.u.view, v.W, v.H, v.FOCAL, v.scale ?? v.W / 320); gl.uniform3fv(P.u.f, v.f); gl.uniform3fv(P.u.r, v.r); gl.uniform3fv(P.u.u, v.u); };
    if (list.nr) {
      // (the rings first: the orbit lines and the wells' shells are mixed in under the light the rest adds)
      const data = new Float32Array(list.Rg.subarray(0, list.nr * FX.ringFloats));
      let top = 8;
      for (let i = 0; i < list.nr; i++) top = Math.max(top, list.Rg[i * FX.ringFloats + 11]);
      gl.bindVertexArray(this.ringVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.ringBuf);
      set(this.prog.ring); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW); bytes += data.byteLength;
      gl.drawArraysInstanced(gl.LINES, 0, 2 * top, list.nr); draws++;
      gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    }
    if (list.nd) {
      const data = new Float32Array(list.D.subarray(0, list.nd * FX.floats));
      set(this.prog.disc); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW); bytes += data.byteLength;
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, list.nd); draws++;
    }
    if (list.nl) {
      const data = new Float32Array(list.L.subarray(0, list.nl * FX.floats));
      set(this.prog.line); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW); bytes += data.byteLength;
      gl.drawArraysInstanced(gl.LINES, 0, 2, list.nl); draws++;
    }
    gl.disable(gl.BLEND);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindVertexArray(null);
    Fr.counts.uploads++; Fr.counts.px += list.nd + list.nl + list.nr;
    Fr.commit();
    this.last = { rings: list.nr, discs: list.nd, lines: list.nl, draws, bytes };
    const err = gl.getError();
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the effects`);
  }
  /** Built and tried: one disc over a 1 x 1 frame. Throws where it won't build. */
  warm() {
    const Fr = frameOf(this.dev);
    Fr.size(1, 1);
    const R = { w: 1, h: 1, buf: new ArrayBuffer(4), depth: new Float32Array(1) };
    Fr.upload(R);
    const l = { nd: 1, nl: 1, nr: 1, D: new Float64Array(12), L: new Float64Array(12), Rg: new Float64Array(16), view: { W: 1, H: 1, FOCAL: 1, scale: 1, f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] } };
    l.D.set([0, 0, 10, 1, 0, 0, 0, 0, 0.4, 70, 0.6, 1.6]); l.L.set([0, 0, 10, 1, 0, 0, 12, 0, 0, 0, 0, 0.5]); l.Rg.set([0, 0, 10, 0.5, 1, 0, 0, 0, 0, 1, 0, 8, 255, 255, 255, 0.1]);
    this.draw(l);
    Fr.where = 'cpu';
  }
}
let current = null, stand = undefined, brokeGen = -1;
/** The effects' drawer on the card as it is now, or null (no card, lost, or its shader would not build). */
export function gpuFx() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuFx(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The effects shader would not build here: the processor lays the particles in.', e); return null; }
  }
  return current;
}
/** For the tests: a stand-in for the drawer (particles(list)), null for none, undefined for the real one again. */
export function setGpuFxForTest(s) { stand = s; }
onWarm((dev) => { try { const g = new GpuFx(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The effects shader would not build here: the processor lays the particles in.', e); } });
