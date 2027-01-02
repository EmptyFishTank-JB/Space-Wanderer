// The underwater pass on the graphics card, drawn (gpu-under.js, gpu-under-glsl.js): one program, one full-screen triangle over the newest slot of the frame, the frame's depth read and kept. Made on the card context.js
// keeps, apart from the other passes: a card whose compiler won't build it only loses the underwater view (the sea seen from below is then whatever the passes drew). Importable in Node: nothing runs on load.
import { gpuDevice, gpuMade, onWarm, gpuFeatureOn } from '../render/gpu/context.js';
import { build, VS } from '../render/gpu/compose-gl.js';
import { framePassFs, packOn, packBegin, packEnd } from '../render/gpu/frame-pack.js';
import { UNDER_FS } from './gpu-under-glsl.js';
import { UNDER_FLOATS } from './gpu-under.js';

const U = { base: 0, baseZ: 1 };

export class GpuUnder {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    this.packed = packOn(); // (Direct3D: one output, the frame's color and depth packed: frame-pack.js)
    const p = (this.prog = build(gl, VS, framePassFs(UNDER_FS, this.packed), dev.zMode, 'underwater'));
    gl.useProgram(p);
    gl.uniform1i(gl.getUniformLocation(p, 'uBase'), U.base);
    gl.uniform1i(gl.getUniformLocation(p, 'uBaseZ'), U.baseZ);
    this.uU = gl.getUniformLocation(p, 'uU');
    this.vao = gl.createVertexArray();
    this.last = null;
  }
  get usable() { return this.fails < 3 && !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
  /** The block (gpu-under.js planUnder's) laid over the frame F's newest slot: the other is written, then it is the newest. */
  over(F, block) {
    const gl = this.gl, was = F.deferred;
    F.deferred = true;
    F.begin([0, 0, F.w - 1, F.h - 1], { c: U.base, z: U.baseZ }, null, true);
    F.deferred = was;
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.useProgram(this.prog);
    gl.uniform4fv(this.uU, block);
    gl.bindVertexArray(this.vao);
    if (this.packed) packBegin(F);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.packed) packEnd(F);
    F.commit();
    this.last = { px: F.w * F.h };
    return true;
  }
  /** The shader built and tried: a 4 x 4 frame is not drawn, only the program is linked and its block's location found (throws where it won't). */
  warm() {
    if (!this.uU) throw new Error('the underwater shader has no block');
    const err = this.gl.getError();
    if (err !== this.gl.NO_ERROR) throw new Error(`WebGL error ${err} building the underwater shader`);
  }
  failed(e) { this.error = e && e.message ? e.message : String(e); if (++this.fails >= 3) console.warn('The underwater shader failed three times in a row: the sea is not seen from below until a reload.', e); }
  ok() { this.fails = 0; }
}

let current = null, stand = undefined, brokeGen = -1;
/** The underwater pass's drawer on the card as it is now (one a card), or null: no card, it is lost, or the shader would not build. Never makes a card itself. */
export function gpuUnder() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('under')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuUnder(dev); current.warm(); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The underwater shader would not build here.', e); return null; }
  }
  return current.usable ? current : null;
}
/** For the tests: a stand-in for the drawer, null for none, undefined for the real one again. */
export function setGpuUnderForTest(s) { stand = s; }
export { UNDER_FLOATS };

onWarm((dev) => {
  try { const g = new GpuUnder(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The underwater shader would not build here.', e); throw e; }
}, 'under', { heavy: true }); // (heavy: left on the processor, not kept, when the warm-up's whole time is used up before its turn)
