// The lakes-and-leads pass on the graphics card, drawn (gpu-lakes.js, gpu-lakes-glsl.js): one program, one full-screen triangle over the newest slot of the frame, the frame's depth read and written. Made on the card
// context.js keeps, apart from the other passes: a card whose compiler won't build it only loses the lakes' look. Importable in Node: nothing runs on load.
import { gpuDevice, gpuMade, onWarm, gpuFeatureOn } from '../render/gpu/context.js';
import { build, VS } from '../render/gpu/compose-gl.js';
import { framePassFs, packOn, packBegin, packEnd } from '../render/gpu/frame-pack.js';
import { glError } from '../render/gpu/gl-check.js';
import { LAKES_FS } from './gpu-lakes-glsl.js';
import { LAKES_FLOATS } from './gpu-lakes.js';
import { setHand } from './handoff-fade.js';
import { REFLECT_UNIT } from './water-reflect-glsl.js';

const U = { base: 0, baseZ: 1 };

export class GpuLakes {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    this.packed = packOn(); // (Direct3D: one output, the frame's color and depth packed: frame-pack.js)
    const p = (this.prog = build(gl, VS, framePassFs(LAKES_FS, this.packed), dev.zMode, 'lakes'));
    gl.useProgram(p);
    gl.uniform1i(gl.getUniformLocation(p, 'uBase'), U.base);
    gl.uniform1i(gl.getUniformLocation(p, 'uBaseZ'), U.baseZ);
    { const l = gl.getUniformLocation(p, 'uRefl'); if (l) gl.uniform1i(l, REFLECT_UNIT); } // (water reflections: bound by water-reflect-view.js)
    this.uL = gl.getUniformLocation(p, 'uL');
    this.vao = gl.createVertexArray();
    this.last = null;
  }
  get usable() { return this.fails < 3 && !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
  /** The block (gpu-lakes.js planLakes') laid over the frame F's newest slot: the other is written, then it is the newest. */
  over(F, block, hand = 1) {
    const gl = this.gl, was = F.deferred;
    setHand(gl, [this.prog], hand); // (the handoff's band: the ball's pixels left to it, handoff-fade.js)
    F.deferred = true;
    F.begin([0, 0, F.w - 1, F.h - 1], { c: U.base, z: U.baseZ }, null, true);
    F.deferred = was;
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.useProgram(this.prog);
    gl.uniform4fv(this.uL, block);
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
    if (!this.uL) throw new Error('the lakes shader has no block');
    const err = glError(this, this.gl, 'warm');
    if (err !== this.gl.NO_ERROR) throw new Error(`WebGL error ${err} building the lakes shader`);
  }
  failed(e) { this.error = e && e.message ? e.message : String(e); if (++this.fails >= 3) console.warn('The lakes shader failed three times in a row: no lakes or leads until a reload.', e); }
  ok() { this.fails = 0; }
}

let current = null, stand = undefined, brokeGen = -1;
/** The lakes pass's drawer on the card as it is now (one a card), or null: no card, it is lost, or the shader would not build. Never makes a card itself. */
export function gpuLakes() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('lakes')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuLakes(dev); current.warm(); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The lakes shader would not build here.', e); return null; }
  }
  return current.usable ? current : null;
}
/** For the tests: a stand-in for the drawer, null for none, undefined for the real one again. */
export function setGpuLakesForTest(s) { stand = s; }
export { LAKES_FLOATS };

onWarm((dev) => {
  try { const g = new GpuLakes(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The lakes shader would not build here.', e); throw e; }
}, 'lakes', { heavy: true }); // (heavy: left on the processor, not kept, when the warm-up's whole time is used up before its turn)
