// A race's particles on the graphics card, drawn: the WebGL2 side of gpu-fx.js. Two programs (gpu-fx-glsl.js: discs as instanced quads, lines as GL lines), each particle one instance of 12 floats; in the one GPU
// frame (src/render/gpu/frame.js) the pass reads the frame's depth and adds the particles' light by it, with no readback. Anything wrong on the way (the card lost, an error) and the caller lays the same
// particles in on the processor (FxList.toBlend).
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk, gpuFeatureOn } from '../render/gpu/context.js';
import { frameOf, UPLOAD_UNIT } from '../render/gpu/frame.js';
import { build } from '../render/gpu/compose-gl.js';
import { DISC_VS, DISC_FS, LINE_VS, LINE_FS, RING_VS, RING_FS, SMOKE_VS, SMOKE_FS, HAZE_VS, HAZE_FS, RIBBON_VS, RIBBON_FS } from './gpu-fx-glsl.js';
import { TRAIL } from './engine-trail.js';
import { FX, GLOW_HDR } from './gpu-fx.js';
import { SMOKE, sortBack, obscure } from './race-smoke.js';
import { glError } from '../render/gpu/gl-check.js';
import { ENGINE } from '../render/gpu/state-cache.js';
import { sizedPair } from '../render/gpu/size-pair.js';

const MAX_FAILS = 3;
/** The units the air's fog map is read from (gpu-fx-glsl.js AIR_FOG: what is drawn into it, gpu-air-draw.js fogMap): apart from the frame's depth (0); the smoke's haze pass binds its own 1..3 before it draws. */
export const AIR_UNITS = { L: 2, T: 3 };
/**
 * The air's fog map on its units for a pass whose programs declare uAirL and uAirT (the effects, the overlays), or, with no air, the units let go (null). Never left as they are: a draw checks every
 * active sampler against what its unit holds, whether the shader reads it this frame or not, and the near ground leaves its integer grains (R8UI) on units 2 and 3 (gpu-ground-draw.js
 * GROUND_SAMPLERS uBroad, uRockGrain): a float sampler on an integer texture is INVALID_OPERATION on every draw (the 1282 the near ground reported in the exposure strip, docs/engine/gl-probe.md).
 * An empty unit reads (0, 0, 0, 1) and is refused by nothing.
 */
export function bindAir(gl, A) {
  gl.activeTexture(gl.TEXTURE0 + AIR_UNITS.L); gl.bindTexture(gl.TEXTURE_2D, A ? A.tL : null);
  gl.activeTexture(gl.TEXTURE0 + AIR_UNITS.T); gl.bindTexture(gl.TEXTURE_2D, A ? A.tT : null);
}
export class GpuFx {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    if (dev.zMode !== 'float') throw new Error('the effects want float render targets');
    this.prog = {};
    for (const [n, vs, fs] of [['disc', DISC_VS, DISC_FS], ['line', LINE_VS, LINE_FS], ['ring', RING_VS, RING_FS], ['smoke', SMOKE_VS, SMOKE_FS], ['haze', HAZE_VS, HAZE_FS], ['ribbon', RIBBON_VS, RIBBON_FS]]) {
      const p = build(gl, vs, fs, dev.zMode, `fx ${n}`);
      gl.useProgram(p); gl.uniform1i(gl.getUniformLocation(p, 'uBaseZ'), 0);
      if (n === 'haze') for (const [k, v] of [['uBg', 1], ['uD0', 2], ['uD1', 3]]) gl.uniform1i(gl.getUniformLocation(p, k), v);
      for (const [k, v] of [['uAirL', AIR_UNITS.L], ['uAirT', AIR_UNITS.T]]) { const l = gl.getUniformLocation(p, k); if (l) gl.uniform1i(l, v); } // (the air's fog map: gpu-fx-glsl.js AIR_FOG)
      this.prog[n] = { p, u: { lamp: gl.getUniformLocation(p, 'uLamp'), nlamp: gl.getUniformLocation(p, 'uNLamp'), sunC: gl.getUniformLocation(p, 'uSunC'), sunV: gl.getUniformLocation(p, 'uSunV'), heat: gl.getUniformLocation(p, 'uHeat'), gain: gl.getUniformLocation(p, 'uGain'), view: gl.getUniformLocation(p, 'uView'), f: gl.getUniformLocation(p, 'uF'), r: gl.getUniformLocation(p, 'uR'), u: gl.getUniformLocation(p, 'uU'), amb: gl.getUniformLocation(p, 'uAmb'), ps: gl.getUniformLocation(p, 'uPs'), fog: gl.getUniformLocation(p, 'uFog'), airG: gl.getUniformLocation(p, 'uAirG'), airS: gl.getUniformLocation(p, 'uAirS') } };
    }
    this.buf = gl.createBuffer(); this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 48, i * 16); gl.vertexAttribDivisor(i, 1); }
    this.ringBuf = gl.createBuffer(); this.ringVao = gl.createVertexArray(); // (a ring is four vec4: its own array)
    gl.bindVertexArray(this.ringVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.ringBuf);
    for (let i = 0; i < 4; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 64, i * 16); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(null);
    this.smokeBuf = gl.createBuffer(); this.smokeVao = gl.createVertexArray();
    gl.bindVertexArray(this.smokeVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.smokeBuf);
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 48, i * 16); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(null);
    // the trails' ribbons (engine-trail.js): six vec4 an instance, one buffer made once at the most a frame holds, written in place
    this.ribBuf = gl.createBuffer(); this.ribVao = gl.createVertexArray();
    gl.bindVertexArray(this.ribVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.ribBuf);
    gl.bufferData(gl.ARRAY_BUFFER, TRAIL.floats * 4 * Math.max(TRAIL.ribbons.glow, TRAIL.ribbons.smoke), gl.DYNAMIC_DRAW);
    for (let i = 0; i < 6; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, TRAIL.floats * 4, i * 16); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(null);
    this.psU = new Float32Array(16);
    this.last = { rings: 0, discs: 0, lines: 0, draws: 0, bytes: 0, smoke: 0, smokeBytes: 0, ribbons: 0 };
  }
  /** The trails' ribbons of one kind (0 the glow, 1 the smoke) drawn into the frame (the blend already set: added, or laid over where the alpha says). Returns the bytes sent. */
  ribbons(list, kind, set) {
    const gl = this.gl, n = kind ? list.nsm : list.ngl, A = kind ? list.Rsm : list.Rgl, P = this.prog.ribbon, v = list.view, L = list.trailLight, F = v.f, R = v.r, U = v.u;
    if (!n) return 0;
    gl.bindVertexArray(this.ribVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.ribBuf);
    set(P);
    const eye = (d) => [d[0] * R[0] + d[1] * R[1] + d[2] * R[2], d[0] * U[0] + d[1] * U[1] + d[2] * U[2], d[0] * F[0] + d[1] * F[1] + d[2] * F[2]];
    gl.uniform4fv(P.u.fog, L && L.fog ? L.fog : [0, 0, 0, 0]);
    if (kind && L) {
      gl.uniform3fv(P.u.sunV, eye(L.sun)); gl.uniform4fv(P.u.sunC, L.sunC); gl.uniform3fv(P.u.amb, L.amb);
      const S = this.psU; S.fill(0);
      for (let i = 0; i < Math.min(2, L.ps.length); i++) { const e = eye(L.ps[i].D), o = i * 8; S[o] = e[0]; S[o + 1] = e[1]; S[o + 2] = e[2]; S[o + 3] = 1; S[o + 4] = L.ps[i].rgb[0]; S[o + 5] = L.ps[i].rgb[1]; S[o + 6] = L.ps[i].rgb[2]; }
      gl.uniform4fv(P.u.ps, S);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, A, 0, n * TRAIL.floats);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * (TRAIL.sub + 1), n);
    gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    return n * TRAIL.floats * 4;
  }
  /** The list's particles added into the frame by depth (list: gpu-fx.js FxList). True once laid in; false (the frame untouched but for what is committed) where the card is lost or failed. */
  particles(list) {
    if (this.fails >= MAX_FAILS || this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return false;
    try {
      if (list.nd || list.nl || list.nr || list.ngl || list.nsm) this.draw(list);
      else this.last = { rings: 0, discs: 0, lines: 0, draws: 0, bytes: 0, smoke: 0, smokeBytes: 0, ribbons: 0 };
      if (list.ns) this.smoke(list);
      this.fails = 0; gpuOk(); return true;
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
    // (in a giant's air: the air's fog map this frame, list.air (render-post.js flushLayers), its two textures bound for the discs, lines and ribbons to read; none: their uAirG says off)
    const A = list.air && list.air.tL ? list.air : null;
    bindAir(gl, A); // (no air: the units let go, never left holding another pass's textures: bindAir)
    const set = (P) => {
      gl.useProgram(P.p); gl.uniform4f(P.u.view, v.W, v.H, v.FOCAL, v.scale ?? v.W / 320); gl.uniform3fv(P.u.f, v.f); gl.uniform3fv(P.u.r, v.r); gl.uniform3fv(P.u.u, v.u);
      if (P.u.airG) { if (A) { gl.uniform4f(P.u.airG, A.nbx, A.nby, A.step, 1); gl.uniform4f(P.u.airS, A.s0, A.lr, A.n, A.off || 0); } else gl.uniform4f(P.u.airG, 1, 1, 1, 0); }
    };
    if (list.nr) {
      // (the rings first: the orbit lines and the wells' shells are mixed in under the light the rest adds)
      const data = this.f32(list.Rg, list.nr * FX.ringFloats);
      let top = 8;
      for (let i = 0; i < list.nr; i++) top = Math.max(top, list.Rg[i * FX.ringFloats + 11]);
      gl.bindVertexArray(this.ringVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.ringBuf);
      set(this.prog.ring); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW); bytes += data.byteLength;
      gl.drawArraysInstanced(gl.LINES, 0, 2 * top, list.nr); draws++;
      gl.bindVertexArray(this.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    }
    if (list.nsm) { bytes += this.ribbons(list, 1, set); draws++; } // (the trails' smoke under the burns' light)
    if (list.nd) {
      const data = this.f32(list.D, list.nd * FX.floats);
      set(this.prog.disc); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW); bytes += data.byteLength;
      const screen = Fr.colorMode === 'hdr' && GLOW_HDR.screen; // (the float frame: the discs as light that saturates at white, dst + src (1 - dst): gpu-fx.js GLOW_HDR)
      if (screen) gl.blendFuncSeparate(gl.ONE_MINUS_DST_COLOR, gl.ONE, gl.ZERO, gl.ONE);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, list.nd); draws++;
      if (screen) gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    }
    if (list.ngl) { // (the boost's glowing trail, added; on the float frame saturating at white as the discs do: gpu-fx.js GLOW_HDR, no bloom starbursts from it)
      const screen = Fr.colorMode === 'hdr' && GLOW_HDR.screen;
      if (screen) gl.blendFuncSeparate(gl.ONE_MINUS_DST_COLOR, gl.ONE, gl.ZERO, gl.ONE);
      bytes += this.ribbons(list, 0, set); draws++;
      if (screen) gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    }
    if (list.nl) {
      const data = this.f32(list.L, list.nl * FX.floats);
      set(this.prog.line); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW); bytes += data.byteLength;
      gl.drawArraysInstanced(gl.LINES, 0, 2, list.nl); draws++;
    }
    gl.disable(gl.BLEND);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindVertexArray(null);
    if (A) for (const u of [AIR_UNITS.L, AIR_UNITS.T]) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, null); } // (the fog map let go: the next frame's map is drawn into these textures)
    Fr.counts.uploads++; Fr.counts.px += list.nd + list.nl + list.nr + (list.ngl || 0) + (list.nsm || 0);
    Fr.commit();
    this.last = { rings: list.nr, discs: list.nd, lines: list.nl, draws, bytes, ribbons: (list.ngl || 0) + (list.nsm || 0) };
    const err = glError(this, gl, `fx|${Fr.w}x${Fr.h}|${list.nr > 0}${list.nd > 0 || (list.ngl || 0) + (list.nsm || 0) > 0}${list.nl > 0}`); // (the trails' ribbons with the discs in the key: a trail lingering after its burn is no new key of eight more asks; warm() draws both kinds once)
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the effects`);
  }
  /**
   * A list's first n numbers as float32 for bufferData: a new array each time (as it was), or with ENGINE.streams (state-cache.js) a view of one scratch array kept from frame to frame (bufferData copies
   * at the call, so the next list may reuse it): the same floats, no garbage a frame.
   */
  f32(list, n) {
    if (!ENGINE.streams) return new Float32Array(list.subarray(0, n));
    if (!this.scratch || this.scratch.length < n) this.scratch = new Float32Array(Math.max(1024, 1 << Math.ceil(Math.log2(Math.max(1, n)))));
    const a = this.scratch.subarray(0, n);
    a.set(list.subarray(0, n));
    return a;
  }
  /** The density target (two half-float textures, the picture's size in retro pixels over the render scale), made for this size. */
  densityTarget(w, h) {
    const gl = this.gl;
    // (kept for two sizes, the view's and the aft camera's: size-pair.js)
    return sizedPair(this, 'dt', w, h, () => {
      gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT);
      const tex = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, w, h); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; };
      const t0 = tex(), t1 = tex(), fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t0, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, t1, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      gl.bindTexture(gl.TEXTURE_2D, null);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the smoke density target is incomplete');
      return { w, h, t0, t1, fb };
    }, (d) => { gl.deleteTexture(d.t0); gl.deleteTexture(d.t1); gl.deleteFramebuffer(d.fb); });
  }
  /**
   * The smoke, as a volume of haze (gpu-fx-glsl.js SMOKE_*, HAZE_*): the nearest SMOKE.max puffs (race-smoke.js sortBack: far to near) added into a density target the picture's size in retro pixels (one
   * instanced quad each, one upload of 48 bytes a puff), then one pass laying the haze over the frame, which it reads as the picture behind it.
   */
  smoke(list) {
    const gl = this.gl, Fr = frameOf(this.dev), v = list.view, sun = list.sun || { dir: [0, 0, 1], k: 0 };
    const data = sortBack(list.S, list.ns, v.f);
    if (!data.length) return;
    const sc = v.scale ?? v.W / 320, dw = Math.max(1, Math.ceil(v.W / sc)), dh = Math.max(1, Math.ceil(v.H / sc)), T = this.densityTarget(dw, dh), d = sun.dir, F = v.f, R = v.r, U = v.u;
    const view = (P) => { gl.uniform4f(P.u.view, v.W, v.H, v.FOCAL, sc); gl.uniform3fv(P.u.f, F); gl.uniform3fv(P.u.r, R); gl.uniform3fv(P.u.u, U); };
    // one: the density (the frame's own depth is read where it stands; nothing of the frame is written)
    const was = Fr.deferred; Fr.deferred = true;
    Fr.begin([0, 0, Fr.w - 1, Fr.h - 1], { c: 1, z: 0 });
    Fr.deferred = was;
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb); gl.viewport(0, 0, dw, dh);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]); gl.clearBufferfv(gl.COLOR, 1, [0, 0, 0, 0]);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    const P = this.prog.smoke;
    gl.useProgram(P.p); view(P);
    gl.uniform3f(P.u.sunV, d[0] * R[0] + d[1] * R[1] + d[2] * R[2], d[0] * U[0] + d[1] * U[1] + d[2] * U[2], d[0] * F[0] + d[1] * F[1] + d[2] * F[2]);
    gl.uniform4f(P.u.sunC, 1.0, 0.95, 0.86, sun.k); gl.uniform1f(P.u.gain, SMOKE.gain);
    { // the racers' lamps, into the eye's axes (the world's axes dotted with the eye's)
      const nl = Math.min(FX.lamps, list.nlp || 0), Lw = list.Lp, A = new Float32Array(8 * FX.lamps), to = (x, y, z, o) => { A[o] = x * R[0] + y * R[1] + z * R[2]; A[o + 1] = x * U[0] + y * U[1] + z * U[2]; A[o + 2] = x * F[0] + y * F[1] + z * F[2]; };
      for (let i = 0; i < nl; i++) { const o = i * 8; to(Lw[o], Lw[o + 1], Lw[o + 2], o); A[o + 3] = Lw[o + 3]; to(Lw[o + 4], Lw[o + 5], Lw[o + 6], o + 4); A[o + 7] = Lw[o + 7]; }
      gl.uniform4fv(P.u.lamp, A); gl.uniform1f(P.u.nlamp, nl);
    }
    gl.bindVertexArray(this.smokeVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.smokeBuf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, data.length / FX.floats);
    gl.disable(gl.BLEND);
    // two: the haze over the frame (the write slot; the pass writes every pixel)
    gl.bindFramebuffer(gl.FRAMEBUFFER, Fr.write().fb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    gl.viewport(0, 0, Fr.w, Fr.h);
    const H = this.prog.haze;
    gl.useProgram(H.p); view(H);
    gl.uniform4f(H.u.heat, (performance.now() / 1000) % 1000, SMOKE.block, SMOKE.wobble, SMOKE.opacity);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, T.t0);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, T.t1);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    for (const u of [2, 3]) { gl.activeTexture(gl.TEXTURE0 + u); gl.bindTexture(gl.TEXTURE_2D, null); }
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindVertexArray(null);
    Fr.counts.uploads++; Fr.counts.px += data.length / FX.floats;
    Fr.commit();
    const L = this.last; this.last = { ...L, smoke: data.length / FX.floats, smokeBytes: data.byteLength, draws: L.draws + 2, bytes: L.bytes + data.byteLength };
    const err = glError(this, gl, `smoke|${Fr.w}x${Fr.h}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the smoke`);
  }
  /** Built and tried: one disc over a 1 x 1 frame. Throws where it won't build. */
  warm() {
    const Fr = frameOf(this.dev);
    Fr.size(1, 1);
    const R = { w: 1, h: 1, buf: new ArrayBuffer(4), depth: new Float32Array(1) };
    Fr.upload(R);
    const l = { nd: 1, nl: 1, nr: 1, ns: 1, S: new Float64Array([0, 0, 10, 1, 200, 200, 200, 0.5, 1, 0.3, 0, 0]), sun: null, D: new Float64Array(12), L: new Float64Array(12), Rg: new Float64Array(16), view: { W: 1, H: 1, FOCAL: 1, scale: 1, f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0] } };
    l.Rgl = new Float32Array(TRAIL.floats); l.Rsm = new Float32Array(TRAIL.floats); l.ngl = 1; l.nsm = 1;
    for (const A of [l.Rgl, l.Rsm]) A.set([0, 0, 8, 0, 0, 0, 9, 1, 0, 0, 11, 1, 0, 0, 12, 0, 200, 200, 200, A === l.Rsm ? 1 : 0, 0, 2, 0.4, 0.5]);
    l.trailLight = { sun: [0, 0, 1], sunC: [1, 1, 1, 1], amb: [0, 0, 0], ps: [], fog: [0.5, 0.5, 0.5, 300] };
    l.D.set([0, 0, 10, 1, 0, 0, 0, 0, 0.4, 70, 0.6, 1.6]); l.L.set([0, 0, 10, 1, 0, 0, 12, 0, 0, 0, 0, 0.5]); l.Rg.set([0, 0, 10, 0.5, 1, 0, 0, 0, 0, 1, 0, 8, 255, 255, 255, 0.1]);
    this.draw(l); this.smoke(l);
    Fr.where = 'cpu';
  }
}
let current = null, stand = undefined, brokeGen = -1;
/** The effects' drawer on the card as it is now, or null (no card, lost, or its shader would not build). */
export function gpuFx() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('fx')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuFx(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The effects shader would not build here: the processor lays the particles in.', e); return null; }
  }
  return current;
}
/** For the tests: a stand-in for the drawer (particles(list)), null for none, undefined for the real one again. */
export function setGpuFxForTest(s) { stand = s; }
onWarm((dev) => { try { const g = new GpuFx(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The effects shader would not build here: the processor lays the particles in.', e); throw e; } });
