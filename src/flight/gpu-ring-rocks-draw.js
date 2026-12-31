// The ring rocks on the graphics card, drawn (docs/ring-rocks/README.md): the WebGL2 side of gpu-ring-rocks.js. ONE program (gpu-ring-rocks-glsl.js), the
// shape table (sent once through the upload queue: src/render/gpu/upload-queue.js, its job queued as the pool is made behind the loading screen, so no frame
// stalls on it), the instance texture (a frame's rows, tens of KB). One instanced draw a LOD run. It is a pass of the shared GPU frame (src/render/gpu/frame.js):
// the frame's depth tests every pixel (the ring's sheet, the ball, the ships drawn before it) and the pass writes the same depth the later passes read, no
// readback. Resolution independent: the picture's size and focal length are uniforms. The processor draws none of it (its rocks are its own, as before). A failed
// pass leaves the frame as it was and the game goes on without the rocks this frame.
import { gpuDevice, gpuMade, gpuFailed, gpuOk } from '../render/gpu/context.js';
import { frameOf, withZ } from '../render/gpu/frame.js';
import { queueOf } from '../render/gpu/upload-queue.js';
import { glError } from '../render/gpu/gl-check.js';
import { NEAR } from '../walk/raster.js';
import { RR_VS, RR_FS } from './gpu-ring-rocks-glsl.js';
import { TABLE_W, INST_W, INST_ROWS, INST_PER, INST_TEX, packTable, packRows, runOff, runVerts, MAT_VEC4 } from './gpu-ring-rocks.js';
import { LOD_N, SHAPES, ringRockPoolReady } from './ring-rock-shapes.js';

/** ?ringrocks=0: the card draws no field of rocks (the rocks as before: the models' pass or the processor), for comparing. */
export const RING_ROCKS = { on: !/[?&]ringrocks=0\b/.test((typeof location !== 'undefined' && location.search) || '') };
/** The units the samplers are bound to. */
export const UNITS = { uTable: 11, uInst: 12, uBaseZ: 4 };
const TABLE_KEY = 'ring-rocks:table';

function compile(gl, type, src, mode) {
  const s = gl.createShader(type);
  gl.shaderSource(s, withZ(src, mode));
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the ring rocks' shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}
function tex(gl, unit, w, h) {
  const t = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, w, h);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return t;
}

export class GpuRingRocks {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation;
    const p = (this.prog = gl.createProgram());
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, RR_VS, dev.zMode));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, RR_FS, dev.zMode));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the ring rocks' shader: ${gl.getProgramInfoLog(p)}`);
    gl.useProgram(p);
    for (const [n, u] of Object.entries(UNITS)) gl.uniform1i(gl.getUniformLocation(p, n), u);
    this.u = Object.fromEntries(['uRun', 'uView', 'uR', 'uU', 'uF', 'uL', 'uSun', 'uPlanet', 'uShine', 'uRingAx', 'uRing', 'uHaze', 'uMat'].map((n) => [n, gl.getUniformLocation(p, n)]));
    gl.uniform4fv(this.u.uMat, new Float32Array(MAT_VEC4.flat()));
    this.vao = gl.createVertexArray();
    this.table = tex(gl, UNITS.uTable, TABLE_W, SHAPES);
    this.instTex = tex(gl, UNITS.uInst, INST_W, INST_ROWS);
    this.inst = new Float32Array(INST_W * INST_ROWS * 4);
    this.queue = queueOf(gl);
    this.tableState = 'none'; // none -> queued -> ready
    /** What the last frame did: draws, instances, triangles, bytes of instances sent. */
    this.last = { draws: 0, instances: 0, tris: 0, bytes: 0 };
  }
  get frame() { return frameOf(this.dev); }
  ok() { return !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
  /** The shape table queued for the card once the pool is made (ring-rock-shapes.js poolSteps, behind the loading screen); true once it is on the card. */
  tableReady() {
    if (this.tableState === 'ready') return true;
    if (this.tableState === 'none') {
      const pool = ringRockPoolReady(0);
      if (!pool) return false;
      this.queue.texture2D(this.gl, { key: TABLE_KEY, tex: this.table, w: TABLE_W, h: SHAPES, format: this.gl.RGBA, type: this.gl.FLOAT, data: packTable(pool), priority: 1, onDone: () => { this.tableState = 'ready'; } });
      this.tableState = 'queued';
    }
    if (this.tableState === 'queued') this.queue.pump();
    return this.tableState === 'ready';
  }
  /**
   * Draw a frame's plan (ring-field.js planField's) with its numbers (gpu-ring-rocks.js frameNumbers) and camera (view: { f, r, u }). R: the raster { w, h, focal }.
   * True once drawn; false where the card is lost, the table is not on it yet, or the pass failed (the frame is as it was).
   */
  drawRocks(R, plan, nums, view) {
    if (!this.ok() || !this.tableReady()) return false;
    try { this.draw(R, plan, nums, view); gpuOk(); return true; } catch (e) { this.frame.recover(R); gpuFailed(e); console.warn('The ring rocks would not draw:', e); return false; }
  }
  draw(R, plan, nums, view) {
    const gl = this.gl, F = frameOf(this.dev), u = this.u;
    const n = packRows(plan, this.inst), rows = Math.ceil(n / INST_PER);
    this.last = { draws: 0, instances: n, tris: 0, bytes: rows * INST_W * 16 };
    if (!n) return;
    gl.activeTexture(gl.TEXTURE0 + UNITS.uInst);
    gl.bindTexture(gl.TEXTURE_2D, this.instTex);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, INST_W, rows, gl.RGBA, gl.FLOAT, this.inst, 0);
    F.size(R.w, R.h);
    const box = [0, 0, R.w - 1, R.h - 1];
    F.begin(box, null, R);
    gl.useProgram(this.prog);
    gl.uniform4f(u.uView, R.w, R.h, R.focal, NEAR);
    gl.uniform3fv(u.uR, view.r); gl.uniform3fv(u.uU, view.u); gl.uniform3fv(u.uF, view.f);
    gl.uniform3fv(u.uL, nums.uL); gl.uniform4fv(u.uSun, nums.uSun); gl.uniform4fv(u.uPlanet, nums.uPlanet); gl.uniform4fv(u.uShine, nums.uShine);
    gl.uniform3fv(u.uRingAx, nums.uRingAx); gl.uniform4fv(u.uRing, nums.uRing); gl.uniform4fv(u.uHaze, nums.uHaze);
    gl.activeTexture(gl.TEXTURE0 + UNITS.uTable); gl.bindTexture(gl.TEXTURE_2D, this.table);
    gl.activeTexture(gl.TEXTURE0 + UNITS.uInst); gl.bindTexture(gl.TEXTURE_2D, this.instTex);
    gl.activeTexture(gl.TEXTURE0 + UNITS.uBaseZ); gl.bindTexture(gl.TEXTURE_2D, F.read().z);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    gl.bindVertexArray(this.vao);
    for (const run of plan.runs) {
      if (run.first >= n) break;
      const count = Math.min(run.count, n - run.first);
      gl.uniform3i(u.uRun, LOD_N[run.lod], runOff(run.lod), run.first);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, runVerts(run.lod), count);
      this.last.draws++; this.last.tris += (runVerts(run.lod) / 3) * count;
    }
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    for (const k of [UNITS.uTable, UNITS.uInst, UNITS.uBaseZ]) { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, null); }
    F.commit();
    if (gl.isContextLost()) throw new Error('the card was lost drawing the ring rocks');
    if (!F.end(R, box)) throw new Error('the card was lost drawing the ring rocks');
    const err = glError(this, gl, `${F.w}x${F.h}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the ring rocks`);
  }
}

let current = null, brokeGen = -1, stand;
/** The ring rocks' drawer on the card as it is now, or null (no card made, lost, or its shader would not build here). Never makes a card itself. */
export function gpuRingRocks() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuRingRocks(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The ring rocks\' shader would not build here.', e); return null; }
  }
  return current;
}
/** For the tests: a stand-in drawer (null for none, undefined for the real one again). */
export function setGpuRingRocksForTest(s) { stand = s; }
export { INST_TEX };
