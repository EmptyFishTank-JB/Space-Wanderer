// Continuum's jump on the graphics card, drawn: the WebGL2 side of gpu-jump.js. ONE pass of the shared GPU frame (src/render/gpu/frame.js):
// the picture beyond the cockpit stretched out (or in) from the point ahead (MIX), then the band, the stars and the streaks added over it (gpu-jump-glsl.js), the frame's depth
// read to leave the cockpit and your own ship alone, nothing read back. The trip's sky (gpu-jump.js jumpField: 32 bytes a star and a band
// point) goes up when it changes (the trip's start, and once the destination's sky is made); a frame sends uniforms only. Card-only: the
// processor's renderer keeps its old tunnel (docs/DECISIONS.md, the graphics card leads).
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk, gpuFeatureOn } from '../render/gpu/context.js';
import { frameOf } from '../render/gpu/frame.js';
import { build } from '../render/gpu/compose-gl.js';
import { glError } from '../render/gpu/gl-check.js';
import { JUMP_HEAD, MIX_VS, MIX_FS, BAND_VS, BAND_FS, STAR_VS, STAR_FS, DUST_VS, DUST_FS } from './gpu-jump-glsl.js';
import { STAR_FLOATS, BAND_FLOATS } from './gpu-jump.js';

/** How many streaks stream past at full speed. */
export const DUST_N = 520;
const MAX_FAILS = 3;
const UNIFORMS = ['uBaseZ', 'uBaseC', 'uView', 'uF', 'uR', 'uU', 'uSkyK', 'uStarK', 'uCtr', 'uBg', 'uBody', 'uGlow', 'uTint', 'uBandW', 'uCam', 'uCamTail', 'uK', 'uFromStar', 'uToStar', 'uEndW', 'uStr', 'uEnd', 'uTravel', 'uDust'];
/** A direction (the galaxy's frame) on the picture, in pixels, or null behind the camera. */
const onScreen = (d, U, view) => { const z = d[0] * U.f[0] + d[1] * U.f[1] + d[2] * U.f[2]; return z > 0.05 ? [view.W / 2 + (view.FOCAL * (d[0] * U.r[0] + d[1] * U.r[1] + d[2] * U.r[2])) / z, view.H / 2 - (view.FOCAL * (d[0] * U.u[0] + d[1] * U.u[1] + d[2] * U.u[2])) / z] : null; };

export class GpuJump {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    this.prog = {};
    for (const [n, vs, fs] of [['mix', MIX_VS, MIX_FS], ['band', BAND_VS, BAND_FS], ['star', STAR_VS, STAR_FS], ['dust', DUST_VS, DUST_FS]]) {
      const p = build(gl, vs, fs, dev.zMode, `jump ${n}`), u = {};
      for (const k of UNIFORMS) u[k] = gl.getUniformLocation(p, k);
      gl.useProgram(p);
      if (u.uBaseZ) gl.uniform1i(u.uBaseZ, 0);
      if (u.uBaseC) gl.uniform1i(u.uBaseC, 1);
      this.prog[n] = { p, u };
    }
    const vao = (buf) => {
      const a = gl.createVertexArray();
      gl.bindVertexArray(a); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16); gl.vertexAttribDivisor(i, 1); }
      gl.bindVertexArray(null);
      return a;
    };
    this.starBuf = gl.createBuffer(); this.bandBuf = gl.createBuffer();
    for (const b of [this.starBuf, this.bandBuf]) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(8), gl.STATIC_DRAW); }
    this.starVao = vao(this.starBuf); this.bandVao = vao(this.bandBuf);
    gl.bindVertexArray(this.bandVao); for (let i = 0; i < 2; i++) gl.vertexAttribDivisor(i, 0); gl.bindVertexArray(null); // (the band: points, a vertex each)
    this.emptyVao = gl.createVertexArray();
    this.fieldVersion = -1; this.nStars = 0; this.nBand = 0;
    this.last = { stars: 0, band: 0, dust: 0, draws: 0, bytes: 0, uploads: 0 };
  }
  ok() { return this.fails < MAX_FAILS && !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
  /** The trip's sky laid into the frame: true once drawn, false (the frame as it was committed) where the card is lost or failed. U: gpu-jump.js jumpUniforms'; field: jumpField's; view: { W, H, FOCAL, scale }. */
  draw(field, U, view) {
    if (!this.ok()) return false;
    try { this.drawJump(field, U, view); this.fails = 0; gpuOk(); return true; } catch (e) { return this.fail(e); }
  }
  fail(e) {
    this.error = String((e && e.message) || e);
    if (++this.fails >= MAX_FAILS) console.warn('The jump\'s sky shader failed three times in a row: the old tunnel is drawn until a reload.', e);
    gpuFailed(e);
    return false;
  }
  /** The field up, when it's a new one (the trip's start, the destination's sky made). */
  upload(field) {
    if (field.version === this.fieldVersion) return 0;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.starBuf); gl.bufferData(gl.ARRAY_BUFFER, field.stars, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.bandBuf); gl.bufferData(gl.ARRAY_BUFFER, field.band, gl.STATIC_DRAW);
    this.fieldVersion = field.version; this.nStars = field.nStars; this.nBand = field.nBand; this.nBand0 = field.nBand0 ?? field.nBand;
    this.last.uploads++;
    return field.stars.byteLength + field.band.byteLength;
  }
  common(P, U, view) {
    const gl = this.gl, u = P.u;
    gl.useProgram(P.p);
    gl.uniform4f(u.uView, view.W, view.H, view.FOCAL, view.scale ?? view.W / 320);
    gl.uniform3fv(u.uF, U.f); gl.uniform3fv(u.uR, U.r); gl.uniform3fv(u.uU, U.u);
    gl.uniform1f(u.uSkyK, 1 - U.sceneK);
    gl.uniform1f(u.uStarK, U.starK ?? 1 - U.sceneK);
    gl.uniform2f(u.uCtr, this.ctr[0], this.ctr[1]);
  }
  drawJump(field, U, view) {
    const gl = this.gl, Fr = frameOf(this.dev), w = Fr.w, h = Fr.h;
    const bytes = this.upload(field);
    // the stretch's point: the star ahead on the picture (none behind the camera: no stretch then, the live picture just fades)
    const ctr = onScreen(U.toStar || U.travel, U, view);
    this.ctr = ctr || [view.W / 2, view.H / 2];
    const st = ctr && U.stretch ? U.stretch : [0, 0, 0], bd = ctr && U.body ? U.body : [0, 0, 0];
    Fr.begin([0, 0, w - 1, h - 1], { c: 1, z: 0 }, null, true); // (full: MIX writes every pixel's color and depth)
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    let draws = 0;
    // the picture beyond the cockpit, faded as the live scene goes (or comes), and the glow ahead
    const M = this.prog.mix;
    this.common(M, U, view);
    gl.uniform3fv(M.u.uBg, [2 / 255, 3 / 255, 8 / 255]);
    gl.uniform4f(M.u.uBody, bd[0], bd[1], bd[2], ctr ? (U.baseW ?? U.sceneK) : U.sceneK);
    const tz = U.travel[0] * U.f[0] + U.travel[1] * U.f[1] + U.travel[2] * U.f[2];
    const gx = tz > 0.05 ? view.W / 2 + (view.FOCAL * (U.travel[0] * U.r[0] + U.travel[1] * U.r[1] + U.travel[2] * U.r[2])) / tz : -1e5;
    const gy = tz > 0.05 ? view.H / 2 - (view.FOCAL * (U.travel[0] * U.u[0] + U.travel[1] * U.u[1] + U.travel[2] * U.u[2])) / tz : -1e5;
    gl.uniform4f(M.u.uGlow, gx, gy, 0.16 * U.speed * (1 - U.sceneK), view.H * 0.22);
    gl.uniform3fv(M.u.uTint, U.tint.map((x) => x / 255));
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3); draws++;
    // then added over it: the band, the stars, the streaks
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    const starK = U.starK ?? 1 - U.sceneK;
    if (this.nBand && starK > 0.001) {
      const B = this.prog.band;
      this.common(B, U, view);
      gl.uniform1f(B.u.uBandW, U.bandW);
      gl.bindVertexArray(this.bandVao);
      // (each sky's points only while it shows: the one left fades as the one ahead comes in)
      const n0 = this.nBand0, n1 = this.nBand - n0;
      if (n0 && (1 - U.bandW) > 0.003) { gl.drawArrays(gl.POINTS, 0, n0); draws++; }
      if (n1 && U.bandW > 0.003) { gl.drawArrays(gl.POINTS, n0, n1); draws++; }
    }
    if (starK > 0.001 || U.sceneK < 0.999) {
      const S = this.prog.star;
      this.common(S, U, view);
      gl.uniform3fv(S.u.uCam, U.cam); gl.uniform3fv(S.u.uCamTail, U.camTail); gl.uniform1f(S.u.uK, U.k);
      gl.uniform4fv(S.u.uFromStar, U.fromStar); gl.uniform4fv(S.u.uToStar, U.toStar);
      const ew = U.endW || [1 - U.sceneK, 1 - U.sceneK];
      gl.uniform4f(S.u.uEndW, ew[0], ew[1], U.streak ?? 1, 0);
      gl.uniform4f(S.u.uStr, st[0], st[1], st[2], st[1] > 0 ? 1 : 0);
      gl.bindVertexArray(this.starVao);
      if (this.nStars) { gl.uniform1i(S.u.uEnd, 0); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.nStars); draws++; }
      // the two stars of the trip, from the uniforms, each in its own color (the attribute's color is the field's first star's: set here instead)
      for (const [e, c] of [[1, U.fromC], [2, U.toC]]) {
        gl.uniform1i(S.u.uEnd, e);
        gl.disableVertexAttribArray(1); gl.vertexAttrib4f(1, c[0], c[1], c[2], 0);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 1); draws++;
        gl.enableVertexAttribArray(1);
      }
    }
    const dust = U.speed > 0.01 ? DUST_N : 0;
    if (dust) {
      const D = this.prog.dust;
      this.common(D, U, view);
      gl.uniform3fv(D.u.uTravel, U.travel); gl.uniform4f(D.u.uDust, U.dust, U.speed, 0.6 + 2.6 * U.speed, dust);
      gl.uniform3fv(D.u.uTint, U.tint.map((x) => x / 255));
      gl.bindVertexArray(this.emptyVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, dust); draws++;
    }
    gl.disable(gl.BLEND);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindVertexArray(null);
    if (bytes) Fr.counts.uploads++;
    Fr.commit();
    this.last = { ...this.last, stars: this.nStars, band: this.nBand, dust, draws, bytes, stretch: +st[1].toFixed(3), body: +bd[1].toFixed(3) };
    const err = glError(this, gl, `jump|${w}x${h}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the jump's sky`);
  }
  /** Built and tried on a 4 x 4 frame. Throws where it won't build. */
  warm() {
    const Fr = frameOf(this.dev);
    Fr.size(4, 4);
    const R = { w: 4, h: 4, buf: new ArrayBuffer(64), depth: new Float32Array(16) };
    Fr.upload(R);
    const field = { version: -2, stars: new Float32Array([0, 0, 1, 1, 255, 255, 255, 0]), nStars: 1, band: new Float32Array([0, 0, 1, 0.5, 255, 255, 255, 0]), nBand: 1 };
    const U = { k: 0.5, kTail: 0.4, cam: [0, 0, 0], camTail: [0, 0, -0.1], f: [0, 0, 1], r: [1, 0, 0], u: [0, 1, 0], fromStar: [0, 0, -1, 0], toStar: [0, 0, 1, -3], fromC: [255, 255, 255], toC: [255, 255, 255], sceneK: 0.5, speed: 1, travel: [0, 0, 1], bandW: 0.5, tint: [200, 220, 255], dust: 0.3 };
    this.drawJump(field, U, { W: 4, H: 4, FOCAL: 4, scale: 1 });
    this.fieldVersion = -1;
    Fr.where = 'cpu';
  }
}
let current = null, stand = undefined, brokeGen = -1;
/** The jump's drawer on the card as it is now, or null (no card, lost, or its shader would not build). */
export function gpuJump() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('jump')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuJump(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The jump\'s sky shader would not build here: the old tunnel is drawn.', e); return null; }
  }
  return current;
}
/** For the tests: a stand-in for the drawer (draw(field, U, view)), null for none, undefined for the real one again. */
export function setGpuJumpForTest(s) { stand = s; }
onWarm((dev) => { try { const g = new GpuJump(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The jump\'s sky shader would not build here: the old tunnel is drawn.', e); throw e; } }, 'jump', { sources: () => [JUMP_HEAD, MIX_FS, BAND_VS, STAR_VS, STAR_FS, DUST_VS] });
