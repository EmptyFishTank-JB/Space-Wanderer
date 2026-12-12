// A black hole on the graphics card, drawn: the WebGL2 side of gpu-hole.js's plan. One program (gpu-hole-glsl.js), the photon
// paths' table and the gas's other tables as textures (made once), the gas's radial table (made again when the hole's
// activity or style changes), and for each picture size a pair of textures the raster goes up into (its colors, its depths)
// and a pair it's drawn into. A hole: the box of its raster up, one triangle drawn over it, the box read back, and only once
// all of that went through, laid into the raster; anything wrong on the way (the card lost, an error) and the raster is as it
// was, the hole handed back to the processor to draw the same frame (render-post.js holeOnCard).
//
// Made on the card context.js keeps, apart from the worlds' drawer (gpu-worlds-draw.js): a card whose limits are too small for
// it, or whose compiler won't build it, only loses the holes (the processor draws those) and keeps the worlds.
import { gpuDevice, gpuMade, onWarm } from '../render/gpu/context.js';
import { SOFTWARE_GPU } from '../render/gpu/choose.js';
import { HOLE_VS, HOLE_FS, HOLE_FLOATS } from './gpu-hole-glsl.js';
import { packHole } from './gpu-hole.js';
import { bendTable, NPHI, GAS_TABLES } from './accretion.js';

/** The shader's samplers and the units they're bound to. */
export const SAMPLERS = { uBase: 8, uBaseZ: 9, uBend: 10, uBs: 11, uRD: 12, uPat: 13, uLut: 14, uTrig: 15 };
/** Three failures running and the card's holes are the processor's until a reload (the worlds' count is its own). */
const MAX_FAILS = 3;

function shader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the hole's shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}

export class GpuHole {
  /** On a card (context.js gpuDevice's): its program, block and tables. Throws where they can't be made. */
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    if (!(gl.getParameter(gl.MAX_UNIFORM_BLOCK_SIZE) >= HOLE_FLOATS * 4)) throw new Error('the card\'s uniform blocks are too small for a black hole');
    if (!(gl.getParameter(gl.MAX_TEXTURE_SIZE) >= NPHI)) throw new Error('the card\'s textures are too small for the photon paths');
    const p = (this.prog = gl.createProgram());
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, HOLE_VS));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, HOLE_FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the hole's shader: ${gl.getProgramInfoLog(p)}`);
    gl.useProgram(p);
    for (const [name, unit] of Object.entries(SAMPLERS)) gl.uniform1i(gl.getUniformLocation(p, name), unit);
    gl.uniformBlockBinding(p, gl.getUniformBlockIndex(p, 'Hole'), 1);
    this.vao = gl.createVertexArray();
    this.ubo = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, HOLE_FLOATS * 4, gl.DYNAMIC_DRAW);
    this.block = new Float32Array(HOLE_FLOATS);
    // the tables (accretion.js): the photon paths, their impact parameters, the streaks, the colors by temperature, the angles
    const T = bendTable(), G = GAS_TABLES;
    this.bend = this.table(SAMPLERS.uBend, gl.R32F, NPHI, T.nb, gl.RED, T.U);
    this.bs = this.table(SAMPLERS.uBs, gl.R32F, T.nb, 1, gl.RED, Float32Array.from(T.bs));
    this.pat = this.table(SAMPLERS.uPat, gl.R32F, G.PN_W, G.PN_H, gl.RED, G.PAT);
    const lut = new Float32Array(G.LUT_N * 4);
    for (let i = 0; i < G.LUT_N; i++) { lut[i * 4] = G.LUT[i * 3]; lut[i * 4 + 1] = G.LUT[i * 3 + 1]; lut[i * 4 + 2] = G.LUT[i * 3 + 2]; lut[i * 4 + 3] = 1; }
    this.lut = this.table(SAMPLERS.uLut, gl.RGBA32F, G.LUT_N, 1, gl.RGBA, lut);
    const trig = new Float32Array(NPHI * 2);
    for (let j = 0; j < NPHI; j++) { trig[j * 2] = G.COS[j]; trig[j * 2 + 1] = G.SIN[j]; }
    this.trig = this.table(SAMPLERS.uTrig, gl.RG32F, NPHI, 1, gl.RG, trig);
    this.rd = null; this.rdSrc = null;
    this.targets = null;
    this.emulateGrid = false; // (the processor's grid of one-pixel cells, bilinear: for the parity page)
  }
  /** A float table as a texture on its unit, read texel by texel. */
  table(unit, fmt, w, h, format, data) {
    const gl = this.gl, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    this.nearest();
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, format, gl.FLOAT, data);
    return t;
  }
  nearest() {
    const gl = this.gl;
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  /** The gas's table by radius (makeView's V.RD: made again for a new activity or style, so the same array is the same table). */
  radial(RD) {
    if (this.rdSrc === RD) return;
    const gl = this.gl;
    if (this.rd) gl.deleteTexture(this.rd);
    this.rd = this.table(SAMPLERS.uRD, gl.R32F, 6, GAS_TABLES.RAD_N, gl.RED, RD);
    this.rdSrc = RD;
  }
  /** The textures and framebuffer for a w×h picture, and the read-back's two buffers (another size's let go). */
  target(w, h) {
    const T0 = this.targets;
    if (T0 && T0.w === w && T0.h === h) return T0;
    const gl = this.gl;
    if (T0) { for (const t of [T0.baseC, T0.baseZ, T0.outC, T0.outZ]) gl.deleteTexture(t); gl.deleteFramebuffer(T0.fb); this.targets = null; }
    const tex = (unit, fmt) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h); this.nearest(); return t; };
    const T = { w, h, baseC: tex(SAMPLERS.uBase, gl.RGBA8), baseZ: tex(SAMPLERS.uBaseZ, gl.R32F), outC: tex(7, gl.RGBA8), outZ: tex(7, gl.RGBA8), c: new Uint8Array(w * h * 4), z: new Uint8Array(w * h * 4) };
    T.fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T.outC, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, T.outZ, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the hole\'s framebuffer is incomplete');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return (this.targets = T);
  }
  /**
   * A planned hole (gpu-hole.js planHole's, with the gas's view V in it) drawn into the raster R: true once it's in; false,
   * with R untouched, where the card is lost or anything failed (three in a row and the card's holes are the processor's
   * until a reload), for the processor to draw it instead.
   */
  drawHole(R, plan) {
    if (this.fails >= MAX_FAILS || this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return false;
    try {
      if (!this.draw(R, plan)) return false;
      this.fails = 0;
      return true;
    } catch (e) {
      if (++this.fails >= MAX_FAILS) console.warn('The black hole shader failed three times in a row: the processor draws the holes until a reload.', e);
      return false;
    }
  }
  /** drawHole's work: throws on an error, false where the card was lost on the way. */
  draw(R, plan) {
    const gl = this.gl, W = R.w, T = this.target(W, R.h);
    if (plan.V) this.radial(plan.V.RD);
    else if (!this.rd) this.radial(new Float32Array(GAS_TABLES.RAD_N * 6));
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, packHole(plan, this.emulateGrid, this.block));
    const [x0, y0, x1, y1] = plan.draw, w = x1 - x0 + 1, h = y1 - y0 + 1, at = y0 * W + x0;
    // the box up: the raster's colors and depths as they are (rows W apart, as they lie in its buffers)
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, W);
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uBase);
    gl.bindTexture(gl.TEXTURE_2D, T.baseC);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(R.buf), at * 4);
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uBaseZ);
    gl.bindTexture(gl.TEXTURE_2D, T.baseZ);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, gl.RED, gl.FLOAT, R.depth, at);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    // (the tables on their units: the worlds' drawer may have bound others there)
    for (const [unit, t] of [[SAMPLERS.uBend, this.bend], [SAMPLERS.uBs, this.bs], [SAMPLERS.uRD, this.rd], [SAMPLERS.uPat, this.pat], [SAMPLERS.uLut, this.lut], [SAMPLERS.uTrig, this.trig]]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
    gl.viewport(0, 0, W, R.h);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x0, y0, w, h);
    gl.useProgram(this.prog);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 1, this.ubo);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    gl.pixelStorei(gl.PACK_ROW_LENGTH, W);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.fb);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, T.c, at * 4);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.readPixels(x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, T.z, at * 4);
    gl.pixelStorei(gl.PACK_ROW_LENGTH, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (gl.isContextLost()) return false;
    const err = gl.getError();
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing a black hole`);
    // all went through: into the raster, row by row
    const C = new Uint8Array(R.buf), Z = new Uint8Array(R.depth.buffer, R.depth.byteOffset, R.depth.byteLength);
    for (let y = y0; y <= y1; y++) {
      const a = (y * W + x0) * 4, b = a + w * 4;
      C.set(T.c.subarray(a, b), a);
      Z.set(T.z.subarray(a, b), a);
    }
    return true;
  }
  /**
   * The shader built and tried (the first draw is when a browser really builds it): a hole with no gas and no jets, small, on
   * a 32 × 32 picture of one color; the pixels the lens leaves alone come back as they went in and the shadow's middle
   * black with its depth. Throws where it won't build or gives back the wrong thing.
   */
  warm() {
    const N = 32, R = { w: N, h: N, buf: new ArrayBuffer(N * N * 4), depth: new Float32Array(N * N) };
    new Uint32Array(R.buf).fill(0xff1e140a);
    const plan = { W: N, H: N, cx: 16, cy: 16, L: 8, iz: 0.25, izNear: 0.5, t: 0, V: null, box: [0, 0, 31, 31], draw: [0, 0, 31, 31], curves: [], polys: [], shadow: 8 * 0.42, rsPx: (8 * 0.42) / 2.598076211353316, reach: 25.6, reachB: 0 };
    if (!this.draw(R, plan)) throw new Error('the card was lost while the hole\'s shader was tried');
    const px = (x, y) => [...new Uint8Array(R.buf, (y * N + x) * 4, 4)].join();
    if (px(16, 16) !== '0,0,0,255' || R.depth[16 * N + 16] !== 0.25) throw new Error(`the hole's shader gave back ${px(16, 16)} / ${R.depth[16 * N + 16]} in the shadow, not 0,0,0,255 / 0.25`);
    if (px(31, 31) !== '10,20,30,255') throw new Error(`the hole's shader gave back ${px(31, 31)} off the hole, not 10,20,30,255`);
  }
}

let current = null, stand = undefined, brokeGen = -1;
/**
 * The holes' drawer on the card as it is now (one a card, made again once it's back after a loss), or null: no card made
 * (RENDERER on SOFTWARE), it's lost, or its shader would not build or the card is too small (the processor draws the holes).
 * Never makes a card itself.
 */
export function gpuHole() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation) return null;
  // (a software card, the processor standing in for one, traces the holes slower than the processor's own grid does: left to it)
  if (SOFTWARE_GPU.test((dev.probe && dev.probe.renderer) || '')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuHole(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The black hole shader would not build here: the processor draws the holes.', e); return null; }
  }
  return current;
}
/** For the tests: a stand-in for the drawer (its drawHole(R, plan)), null for none, undefined for the real one again. */
export function setGpuHoleForTest(s) { stand = s; }

// built and tried as the GPU is first chosen on a card (context.js gpuDecide), apart from the worlds': one that won't build
// here is only the holes lost (the processor draws them), never the GPU
onWarm((dev) => {
  try { const h = new GpuHole(dev); h.warm(); current = h; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The black hole shader would not build here: the processor draws the holes.', e); }
});
