// A gas giant on the graphics card, drawn: the WebGL2 side of gpu-giant.js's plan. One program (gpu-giant-glsl.js), the
// field's two tables and the painting as textures (made again when the giant's field changes), and for each picture size a
// pair of textures the raster goes up into (its colors, its depths) and a pair it's drawn into. A giant: its box of the
// raster up, one triangle drawn over it, the box read back, and only once all of that went through, laid into the raster;
// anything wrong on the way (the card lost, an error) and the raster is as it was, the giant handed back to the processor to
// draw the same frame (render-post.js worlds()).
//
// Made on the card context.js keeps, apart from the worlds' drawer and the holes' (their own programs): a card whose
// compiler won't build it, or whose limits are too small, only loses the giants (the processor draws those).
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk } from '../render/gpu/context.js';
import { SOFTWARE_GPU } from '../render/gpu/choose.js';
import { GIANT_VS, GIANT_FS } from './gpu-giant-glsl.js';
import { packGiant, packField, packPaint, GIANT_FLOATS, COST_GIANT } from './gpu-giant.js';
import { NL, NI } from './giantflow.js';
import { TEX_W, TEX_H } from '../render/celestial.js';
import { gpuRings } from './gpu-rings-draw.js';

/** The shader's samplers and the units they're bound to (each draw binds them afresh: the worlds' and holes' drawers use the same units). */
export const SAMPLERS = { uBase: 0, uBaseZ: 1, uTab: 2, uPal: 3, uPaint: 4 };
/** Three failures running and the card's giants are the processor's until a reload (the worlds' count is its own). */
const MAX_FAILS = 3;

function shader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the giant's shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}

export class GpuGiant {
  /** On a card (context.js gpuDevice's): its program, block and textures. Throws where they can't be made. */
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    this.cost = SOFTWARE_GPU.test((dev.probe && dev.probe.renderer) || '') ? COST_GIANT.software : COST_GIANT.card;
    if (!(gl.getParameter(gl.MAX_UNIFORM_BLOCK_SIZE) >= GIANT_FLOATS * 4)) throw new Error('the card\'s uniform blocks are too small for a giant');
    const p = (this.prog = gl.createProgram());
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, GIANT_VS));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, GIANT_FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the giant's shader: ${gl.getProgramInfoLog(p)}`);
    gl.useProgram(p);
    for (const [name, unit] of Object.entries(SAMPLERS)) gl.uniform1i(gl.getUniformLocation(p, name), unit);
    gl.uniformBlockBinding(p, gl.getUniformBlockIndex(p, 'Giant'), 2);
    this.vao = gl.createVertexArray();
    this.ubo = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, GIANT_FLOATS * 4, gl.DYNAMIC_DRAW);
    this.block = new Float32Array(GIANT_FLOATS);
    this.tab = this.table(SAMPLERS.uTab, gl.RGBA32F, NL, 1);
    this.pal = this.table(SAMPLERS.uPal, gl.RGBA32F, NI, 3);
    this.paint = this.table(SAMPLERS.uPaint, gl.RGBA8, TEX_W, TEX_H);
    this.field = null; this.tex = null; // (what's on them now)
    this.targets = null;
    this.emptyTables();
  }
  /** A texture on its unit, read texel by texel. */
  table(unit, fmt, w, h) {
    const gl = this.gl, t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
    this.nearest();
    return t;
  }
  nearest() {
    const gl = this.gl;
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  emptyTables() {
    const gl = this.gl;
    this.up(SAMPLERS.uTab, this.tab, NL, 1, gl.RGBA, gl.FLOAT, new Float32Array(NL * 4));
    this.up(SAMPLERS.uPal, this.pal, NI, 3, gl.RGBA, gl.FLOAT, new Float32Array(NI * 12));
    this.up(SAMPLERS.uPaint, this.paint, TEX_W, TEX_H, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(TEX_W * TEX_H * 4));
  }
  up(unit, t, w, h, format, type, data) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, format, type, data);
  }
  /** The giant's tables on their units: sent up again only when it's another field or another painting than the last's. */
  tables(S) {
    const gl = this.gl, GF = S.flow.GF;
    if (this.field !== GF) {
      const P = packField(GF);
      this.up(SAMPLERS.uTab, this.tab, NL, 1, gl.RGBA, gl.FLOAT, P.tab);
      this.up(SAMPLERS.uPal, this.pal, NI, 3, gl.RGBA, gl.FLOAT, P.pal);
      this.field = GF;
    }
    if (this.tex !== S.tex) { this.up(SAMPLERS.uPaint, this.paint, TEX_W, TEX_H, gl.RGBA, gl.UNSIGNED_BYTE, packPaint(S.tex)); this.tex = S.tex; }
    for (const [unit, t] of [[SAMPLERS.uTab, this.tab], [SAMPLERS.uPal, this.pal], [SAMPLERS.uPaint, this.paint]]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }
  }
  /** The textures and framebuffer for a w x h picture, and the read-back's two buffers (another size's let go). */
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
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the giant\'s framebuffer is incomplete');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return (this.targets = T);
  }
  /**
   * A giant (gpu-giant.js planGiant's run) drawn into the raster R: true once it's in; false, with R untouched, where the
   * card is lost or anything failed (three in a row and the card's giants are the processor's until a reload), for the
   * processor to draw it instead. o: the frame's options (o.cam: the view's axes).
   */
  drawGiant(R, run, o) {
    if (this.fails >= MAX_FAILS || this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return false;
    try {
      if (!this.draw(R, run, o)) return false;
      this.fails = 0; gpuOk();
      return true;
    } catch (e) {
      if (++this.fails >= MAX_FAILS) console.warn('The giant shader failed three times in a row: the processor draws the giants until a reload.', e);
      gpuFailed(e);
      return false;
    }
  }
  /** drawGiant's work: throws on an error, false where the card was lost on the way. */
  draw(R, run, o) {
    const gl = this.gl, W = R.w, T = this.target(W, R.h);
    if (run.warm) {
      // (the warm-up's: an empty block over the one pixel, its tables as they were made)
      this.block.fill(0); this.block.set([W, R.h, R.focal, 1, 0, 0, 0, 0], 0);
    } else { this.tables(run.S); packGiant(run, { W, H: R.h, FOCAL: R.focal, scale: W / 320, cam: o && o.cam }, this.block); }
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.block);
    const [x0, y0, x1, y1] = run.box, w = x1 - x0 + 1, h = y1 - y0 + 1, at = y0 * W + x0;
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, W);
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uBase);
    gl.bindTexture(gl.TEXTURE_2D, T.baseC);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(R.buf), at * 4);
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uBaseZ);
    gl.bindTexture(gl.TEXTURE_2D, T.baseZ);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, gl.RED, gl.FLOAT, R.depth, at);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
    gl.viewport(0, 0, W, R.h);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x0, y0, w, h);
    gl.useProgram(this.prog);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 2, this.ubo);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    // (a ringed giant's rings over its ball, in this trip: they're drawn over what the pass just left on the card, and the box read back once; gpu-rings-draw.js)
    const RG = run.ring ? gpuRings() : null;
    if (run.ring && !RG) throw new Error('the card\'s rings were wanted and are gone');
    const out = RG ? RG.over({ w: T.w, h: T.h, c: T.outC, z: T.outZ }, run.ring, { W, H: R.h, FOCAL: R.focal, cam: o && o.cam }) : T.fb;
    gl.pixelStorei(gl.PACK_ROW_LENGTH, W);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, out);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, T.c, at * 4);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.readPixels(x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, T.z, at * 4);
    gl.pixelStorei(gl.PACK_ROW_LENGTH, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (gl.isContextLost()) return false;
    const err = gl.getError();
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing a giant`);
    const C = new Uint8Array(R.buf), Z = new Uint8Array(R.depth.buffer, R.depth.byteOffset, R.depth.byteLength);
    for (let y = y0; y <= y1; y++) {
      const a = (y * W + x0) * 4, b = a + w * 4;
      C.set(T.c.subarray(a, b), a);
      Z.set(T.z.subarray(a, b), a);
    }
    return true;
  }
  /**
   * The shader built and tried (the first draw is when a browser really builds it): one pixel drawn with nothing for a
   * giant to hit (an empty block); it must come back as it went in, depth too. Throws where it won't build or gives
   * back another pixel.
   */
  warm() {
    const R = { w: 1, h: 1, focal: 1, buf: new ArrayBuffer(4), depth: new Float32Array(1) };
    new Uint8Array(R.buf).set([10, 20, 30, 255]);
    R.depth[0] = 0.5;
    if (!this.draw(R, { box: [0, 0, 0, 0], warm: true }, null)) throw new Error('the card was lost while the giant\'s shader was tried');
    const got = [...new Uint8Array(R.buf)].join();
    if (got !== '10,20,30,255' || R.depth[0] !== 0.5) throw new Error(`the giant's shader gave back ${got} / ${R.depth[0]}, not 10,20,30,255 / 0.5`);
  }
}

let current = null, stand = undefined, brokeGen = -1;
/**
 * The giants' drawer on the card as it is now (one a card, made again once it's back after a loss), or null: no card
 * made (RENDERER on SOFTWARE), it's lost, or its shader would not build here (the processor draws the giants). Never
 * makes a card itself.
 */
export function gpuGiant() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuGiant(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The giant shader would not build here: the processor draws the giants.', e); return null; }
  }
  return current;
}
/** For the tests: a stand-in for the drawer (its cost and drawGiant(R, run, o)), null for none, undefined for the real one again. */
export function setGpuGiantForTest(s) { stand = s; }

// built and tried as the GPU is first chosen on a card (context.js gpuDecide), apart from the worlds': one that won't build
// here is only the giants lost (the processor draws them), never the GPU
onWarm((dev) => {
  try { const g = new GpuGiant(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The giant shader would not build here: the processor draws the giants.', e); }
});
