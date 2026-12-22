// The city lights, the haze over cities and the industrial smoke on the graphics card: two small passes of the one GPU frame (src/render/gpu/frame.js), after the city's own, both card-only
// (the processor draws none; GPU-first). Zero readbacks: nothing comes back, the passes read the frame's color and depth where it is on the card and write the next slot.
//   drawLights: ONE triangle over the picture; the world's night side lit from its sites (src/city/lights.js) and its haze domes fogged, by the surface the pixel's depth says it is on (gpu-lights-glsl.js).
//   drawSmoke: an instanced quad a puff, 12 puffs on each stack of the city's industrial yard, each puff placed by the vertex shader from the clock (no per-frame data but a few uniforms), alpha-blended, lit by the star.
import { gpuDevice, gpuMade, gpuFailed, gpuOk } from '../render/gpu/context.js';
import { frameOf, withZ } from '../render/gpu/frame.js';
import { NEAR } from '../walk/raster.js';
import { LIGHTS_VS, LIGHTS_FS, LIGHTS_MAX, SMOKE_VS, SMOKE_FS, SMOKE_N, SMOKE_LIFE } from './gpu-lights-glsl.js';
import { FLAG } from '../city/gen.js';
import { glError } from '../render/gpu/gl-check.js';

const BLOCK_FLOATS = (LIGHTS_MAX * 4 + 8) * 4, UNIT_C = 5, UNIT_Z = 4, UBO_AT = 2;
function compile(gl, type, src, mode, what) {
  const s = gl.createShader(type);
  gl.shaderSource(s, withZ(src, mode));
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the ${what} shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}
function program(gl, vs, fs, mode, what) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs, mode, what)); gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs, mode, what));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the ${what} shader: ${gl.getProgramInfoLog(p)}`);
  return p;
}
const locs = (gl, p, names) => Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)]));

export class GpuLights {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation;
    const p = (this.prog = program(gl, LIGHTS_VS, LIGHTS_FS, dev.zMode, 'lights'));
    gl.useProgram(p);
    gl.uniform1i(gl.getUniformLocation(p, 'uBase'), UNIT_C); gl.uniform1i(gl.getUniformLocation(p, 'uBaseZ'), UNIT_Z);
    gl.uniformBlockBinding(p, gl.getUniformBlockIndex(p, 'Sites'), UBO_AT);
    this.u = locs(gl, p, ['uView', 'uEye', 'uAF', 'uAR', 'uAU', 'uSun', 'uWarm', 'uCool', 'uOpt']);
    this.ubo = gl.createBuffer(); gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo); gl.bufferData(gl.UNIFORM_BUFFER, BLOCK_FLOATS * 4, gl.DYNAMIC_DRAW);
    this.block = new Float32Array(BLOCK_FLOATS);
    this.vao = gl.createVertexArray();
    const q = (this.sprog = program(gl, SMOKE_VS, SMOKE_FS, dev.zMode, 'smoke'));
    gl.useProgram(q); gl.uniform1i(gl.getUniformLocation(q, 'uBaseZ'), UNIT_Z);
    this.su = locs(gl, q, ['uView', 'uOrg', 'uF', 'uR', 'uN', 'uWind', 'uSunDir', 'uSunK', 'uGlow']);
    this.svao = gl.createVertexArray(); this.sbuf = null; this.splan = null; this.stacks = 0;
    /** What the last frame did: lights sites and haze domes drawn, uniform bytes sent, smoke puffs, bytes. */
    this.last = { sites: 0, haze: 0, bytes: 0, puffs: 0, smokeBytes: 0 };
  }
  get frame() { return frameOf(this.dev); }
  ok() { return !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
  /**
   * The lights on the picture: spec { n (sites), sites (a Float32Array block of 4 vec4 each, lights.js packSites), haze: [{ dir, reach (rad), tau, power, height (m) }], eye (body-fixed, in the world's radius), Rm (m), f, r, u (the camera's axes, body-fixed),
   * sun (body-fixed), warm, cool, gain }. True once drawn; false where the card is lost or failed (the frame as it was).
   */
  drawLights(R, spec) {
    if (!this.ok()) return false;
    try { this.lights(R, spec); gpuOk(); return true; } catch (e) { this.frame.recover(R); gpuFailed(e); console.warn('The lights would not draw:', e); return false; }
  }
  lights(R, spec) {
    const gl = this.gl, F = frameOf(this.dev), u = this.u, B = this.block;
    B.fill(0); B.set(spec.sites.subarray(0, spec.n * 16), 0);
    const hz = spec.haze.slice(0, 4), at = LIGHTS_MAX * 16;
    hz.forEach((h, i) => { B.set([h.dir[0], h.dir[1], h.dir[2], h.reach, h.tau, h.power, h.height, h.elev || 0], at + i * 8); });
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo); gl.bufferSubData(gl.UNIFORM_BUFFER, 0, B);
    F.size(R.w, R.h);
    const box = [0, 0, R.w - 1, R.h - 1];
    F.begin(box, { c: UNIT_C, z: UNIT_Z }, R, true);
    gl.useProgram(this.prog);
    gl.uniform4f(u.uView, R.w, R.h, R.focal, spec.n); gl.uniform4f(u.uEye, spec.eye[0], spec.eye[1], spec.eye[2], spec.Rm);
    gl.uniform3fv(u.uAF, spec.f); gl.uniform3fv(u.uAR, spec.r); gl.uniform3fv(u.uAU, spec.u);
    gl.uniform4f(u.uSun, spec.sun[0], spec.sun[1], spec.sun[2], hz.length); gl.uniform3fv(u.uWarm, spec.warm); gl.uniform3fv(u.uCool, spec.cool); gl.uniform4f(u.uOpt, spec.gain ?? 1, 1, 0, 0);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, UBO_AT, this.ubo);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    F.commit();
    if (gl.isContextLost() || !F.end(R, box)) throw new Error('the card was lost drawing the lights');
    const err = glError(this, gl, `lights|${F.w}x${F.h}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the lights`);
    this.last = { ...this.last, sites: spec.n, haze: hz.length, bytes: BLOCK_FLOATS * 4 };
  }
  /** A city's stacks (the plan's, FLAG.stack) as the smoke's emitters, sent once for each plan: x, y, the top's height (m, over the port's level), a seed. */
  loadStacks(plan) {
    if (this.splan === plan) return 0;
    const gl = this.gl, list = plan.recs.filter((b) => b.flags & FLAG.stack), d = new Float32Array(list.length * 4);
    list.forEach((b, i) => { d[i * 4] = b.x; d[i * 4 + 1] = b.y; d[i * 4 + 2] = b.base + b.h; d[i * 4 + 3] = ((b.seed * 0.6180339887) % 1); });
    if (this.sbuf) gl.deleteBuffer(this.sbuf);
    this.sbuf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.sbuf); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW);
    gl.bindVertexArray(this.svao); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0); gl.vertexAttribDivisor(0, SMOKE_N); gl.bindVertexArray(null);
    this.splan = plan; this.stacks = list.length;
    return d.byteLength;
  }
  /** The smoke of a city's stacks (hand: city/site.js cityHand's, with `smog`: { wind: [n, e] m/s, day, glow: [r, g, b], glowK }). True once drawn. */
  drawSmoke(R, plan, hand) {
    if (!this.ok()) return false;
    try { this.smoke(R, plan, hand); gpuOk(); return true; } catch (e) { this.frame.recover(R); gpuFailed(e); console.warn('The smoke would not draw:', e); return false; }
  }
  smoke(R, plan, hand) {
    const gl = this.gl, F = frameOf(this.dev), u = this.su, sent = this.loadStacks(plan);
    this.last = { ...this.last, puffs: 0, smokeBytes: sent };
    if (!this.stacks) return;
    F.size(R.w, R.h);
    const box = [0, 0, R.w - 1, R.h - 1], S = hand.smog, sc = hand.cam;
    F.begin(box, null, R);
    gl.useProgram(this.sprog);
    gl.uniform4f(u.uView, R.w, R.h, R.focal, NEAR);
    gl.uniform3fv(u.uOrg, hand.org); gl.uniform3fv(u.uF, hand.F); gl.uniform3fv(u.uR, hand.R); gl.uniform3fv(u.uN, hand.N);
    gl.uniform4f(u.uWind, S.wind[0], S.wind[1], (hand.time || 0) % SMOKE_LIFE, hand.Rm); // (the puffs' ages are fract(clock / SMOKE_LIFE): the wrap has no seam)
    // (the star in the camera's frame: right, up, ahead: its direction in the port's frame dotted with the camera's axes)
    const s = hand.sunS, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    gl.uniform3f(u.uSunDir, dot(s, sc.r), dot(s, sc.u), dot(s, sc.f)); // (the star in the camera's frame: right, up, ahead)
    gl.uniform4f(u.uSunK, S.day, S.glowK, 0, 0); gl.uniform3fv(u.uGlow, S.glow);
    gl.activeTexture(gl.TEXTURE0 + UNIT_Z); gl.bindTexture(gl.TEXTURE_2D, F.read().z);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]); // (the color only: the puffs are alpha, they leave the depth as it was)
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.bindVertexArray(this.svao);
    const n = this.stacks * SMOKE_N;
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindTexture(gl.TEXTURE_2D, null);
    F.commit();
    if (gl.isContextLost() || !F.end(R, box)) throw new Error('the card was lost drawing the smoke');
    const err = glError(this, gl, `smoke|${F.w}x${F.h}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the smoke`);
    this.last.puffs = n;
  }
}

let current = null, brokeGen = -1;
/** The lights' drawer on the card as it is now, or null (no card made, lost, or its shader would not build here). Never makes a card itself. */
export function gpuLights() {
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuLights(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The lights\' shader would not build here.', e); return null; }
  }
  return current;
}
