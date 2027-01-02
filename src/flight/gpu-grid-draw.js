// The world's grid on its ground, drawn on the graphics card (gpu-grid.js, gpu-grid-glsl.js): one program, one full-screen triangle over the newest slot of the frame, its color and depth
// read, the color written with the lines on it and the depth as it was. Made on the card context.js keeps, apart from the other passes: a card whose compiler won't build it only loses the
// grid. Importable in Node: nothing runs on load.
import { gpuDevice, gpuMade, onWarm, gpuFeatureOn } from '../render/gpu/context.js';
import { build, VS } from '../render/gpu/compose-gl.js';
import { framePassFs, packOn, packBegin, packEnd } from '../render/gpu/frame-pack.js';
import { glError } from '../render/gpu/gl-check.js';
import { GRID_FS } from './gpu-grid-glsl.js';

const U = { base: 0, baseZ: 1 };

export class GpuGrid {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    this.packed = packOn(); // (Direct3D: one output, the frame's color and depth packed: frame-pack.js)
    const p = (this.prog = build(gl, VS, framePassFs(GRID_FS, this.packed), dev.zMode, 'grid'));
    gl.useProgram(p);
    gl.uniform1i(gl.getUniformLocation(p, 'uBase'), U.base);
    gl.uniform1i(gl.getUniformLocation(p, 'uBaseZ'), U.baseZ);
    this.uG = gl.getUniformLocation(p, 'uG');
    this.vao = gl.createVertexArray();
  }
  get usable() { return this.fails < 3 && !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
  /** The block (gpu-grid.js planGrid's) laid over the frame F's newest slot: the other is written, then it is the newest. */
  over(F, block) {
    const gl = this.gl, was = F.deferred;
    F.deferred = true;
    F.begin([0, 0, F.w - 1, F.h - 1], { c: U.base, z: U.baseZ }, null, true);
    F.deferred = was;
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.useProgram(this.prog);
    gl.uniform4fv(this.uG, block);
    gl.bindVertexArray(this.vao);
    if (this.packed) packBegin(F);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.packed) packEnd(F);
    gl.bindVertexArray(null);
    F.commit();
    return true;
  }
  /** The shader built and tried: only linked and its block found (throws where it won't). */
  warm() {
    if (!this.uG) throw new Error('the grid shader has no block');
    const err = glError(this, this.gl, 'warm');
    if (err !== this.gl.NO_ERROR) throw new Error(`WebGL error ${err} building the grid shader`);
  }
  failed(e) { this.error = e && e.message ? e.message : String(e); if (++this.fails >= 3) console.warn('The grid shader failed three times in a row: no grid on the ground until a reload.', e); }
  ok() { this.fails = 0; }
}

let current = null, stand = undefined, brokeGen = -1;
/** The grid's drawer on the card as it is now (one a card), or null: no card, it is lost, or the shader would not build. Never makes a card itself. */
export function gpuGrid() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('grid')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuGrid(dev); current.warm(); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The grid shader would not build here.', e); return null; }
  }
  return current.usable ? current : null;
}
/** For the tests: a stand-in for the drawer, null for none, undefined for the real one again. */
export function setGpuGridForTest(s) { stand = s; }

onWarm((dev) => {
  try { const g = new GpuGrid(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The grid shader would not build here.', e); throw e; }
}, 'grid');
