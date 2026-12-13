// A world with seas on the graphics card, drawn: the WebGL2 side of gpu-ocean.js's plan. One program (gpu-ocean-glsl.js), the
// light's tables, the clouds' billows and Blackwater's storm as textures made once, each world's map (its face, its clouds
// glow and open water, the sea's depth) in a few slots given up least recently used, and for each picture size a pair of
// textures the raster goes up into (its colors, its depths) and a pair it's drawn into. A world: its box of the raster up,
// one triangle drawn over it, the box read back (one readback), and only once all of that went through, laid into the
// raster; anything wrong on the way (the card lost, an error) and the raster is as it was, the world handed back to the
// processor to draw the same frame (render-post.js worlds()).
//
// Made on the card context.js keeps, apart from the worlds', giants' and holes' drawers (their own programs): a card whose
// compiler won't build it, or whose limits are too small, only loses the water worlds (the processor draws those). The
// draw takes the raster's colors and depths as the two input textures and writes the two outputs, which is all a shared
// GPU frame (stage 4a) has to provide: the up and back are the only parts that go when the passes chain on the card.
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk } from '../render/gpu/context.js';
import { SOFTWARE_GPU } from '../render/gpu/choose.js';
import { OCEAN_VS, OCEAN_FS } from './gpu-ocean-glsl.js';
import { packOcean, packOceanAux, packDepth, packDetail, packTables, stormOf, OCEAN_FLOATS, COST_OCEAN, TAB, DETAIL_N, OFLAG } from './gpu-ocean.js';
import { TEX_W, TEX_H } from '../render/celestial.js';

/** The shader's samplers and the units they're bound to (each draw binds them afresh: the other drawers use the same units). */
export const SAMPLERS = { uBase: 0, uBaseZ: 1, uFace: 2, uAux: 3, uDepth: 4, uDetail: 5, uTab: 6, uStorm: 7 };
/** How many worlds' maps the card keeps at once (a frame with two or three water worlds loses none). */
const SLOTS = 3;
/** Three failures running and the card's water worlds are the processor's until a reload (the other drawers' counts are their own). */
const MAX_FAILS = 3;

function shader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the ocean's shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}

export class GpuOcean {
  /** On a card (context.js gpuDevice's): its program, block and textures. Throws where they can't be made. */
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    this.cost = SOFTWARE_GPU.test((dev.probe && dev.probe.renderer) || '') ? COST_OCEAN.software : COST_OCEAN.card;
    if (!(gl.getParameter(gl.MAX_UNIFORM_BLOCK_SIZE) >= OCEAN_FLOATS * 4)) throw new Error('the card\'s uniform blocks are too small for a water world');
    const p = (this.prog = gl.createProgram());
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, OCEAN_VS));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, OCEAN_FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the ocean's shader: ${gl.getProgramInfoLog(p)}`);
    gl.useProgram(p);
    for (const [name, unit] of Object.entries(SAMPLERS)) gl.uniform1i(gl.getUniformLocation(p, name), unit);
    gl.uniformBlockBinding(p, gl.getUniformBlockIndex(p, 'Ocean'), 3);
    this.vao = gl.createVertexArray();
    this.ubo = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, OCEAN_FLOATS * 4, gl.DYNAMIC_DRAW);
    this.block = new Float32Array(OCEAN_FLOATS);
    // (made once: the light's tables, the clouds' billows, the storm's grid, left empty till a world has one)
    this.tab = this.table(SAMPLERS.uTab, gl.RGBA32F, TAB.W, TAB.H);
    this.up(SAMPLERS.uTab, this.tab, TAB.W, TAB.H, gl.RGBA, gl.FLOAT, packTables());
    this.detail = this.table(SAMPLERS.uDetail, gl.R32F, DETAIL_N, DETAIL_N);
    this.up(SAMPLERS.uDetail, this.detail, DETAIL_N, DETAIL_N, gl.RED, gl.FLOAT, packDetail());
    const G = stormOf();
    this.storm = this.table(SAMPLERS.uStorm, gl.R32F, G.nx, G.ny);
    this.up(SAMPLERS.uStorm, this.storm, G.nx, G.ny, gl.RED, gl.FLOAT, G.data);
    this.slots = new Map(); // a world's texture → { face, aux, depth, used }
    this.stamp = 0;
    this.targets = null;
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
  up(unit, t, w, h, format, type, data) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, format, type, data);
  }
  /** A world's map on the card (S.tex, the body: sent up the first time it's wanted, and again only once it's been given up for another). */
  slot(S, stamp) {
    const gl = this.gl, tex = S.tex;
    let s = this.slots.get(tex);
    if (!s) {
      if (this.slots.size >= SLOTS) {
        let old = null;
        for (const [t, v] of this.slots) if (v.used !== stamp && (!old || v.used < old[1].used)) old = [t, v];
        for (const k of ['face', 'aux', 'depth']) gl.deleteTexture(old[1][k]);
        this.slots.delete(old[0]);
      }
      const P = packOceanAux(tex, S.b), D = packDepth(S.b, tex);
      s = { face: this.table(SAMPLERS.uFace, gl.RGBA8, TEX_W, TEX_H), aux: this.table(SAMPLERS.uAux, gl.RGBA8, TEX_W, TEX_H), depth: this.table(SAMPLERS.uDepth, gl.R32F, TEX_W, TEX_H), used: stamp };
      this.up(SAMPLERS.uFace, s.face, TEX_W, TEX_H, gl.RGBA, gl.UNSIGNED_BYTE, P.face);
      this.up(SAMPLERS.uAux, s.aux, TEX_W, TEX_H, gl.RGBA, gl.UNSIGNED_BYTE, P.aux);
      this.up(SAMPLERS.uDepth, s.depth, TEX_W, TEX_H, gl.RED, gl.FLOAT, D);
      this.slots.set(tex, s);
    }
    s.used = stamp;
    // (this world's on its units, with the shared tables)
    for (const [unit, t] of [[SAMPLERS.uFace, s.face], [SAMPLERS.uAux, s.aux], [SAMPLERS.uDepth, s.depth], [SAMPLERS.uDetail, this.detail], [SAMPLERS.uTab, this.tab], [SAMPLERS.uStorm, this.storm]]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }
  }
  /** The textures and framebuffer for a w x h picture, and the read-back's two buffers (another size's let go). */
  target(w, h) {
    const T0 = this.targets;
    if (T0 && T0.w === w && T0.h === h) return T0;
    const gl = this.gl;
    if (T0) { for (const t of [T0.baseC, T0.baseZ, T0.outC, T0.outZ]) gl.deleteTexture(t); gl.deleteFramebuffer(T0.fb); this.targets = null; }
    const tex = (unit, fmt) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h); this.nearest(); return t; };
    const T = { w, h, baseC: tex(SAMPLERS.uBase, gl.RGBA8), baseZ: tex(SAMPLERS.uBaseZ, gl.R32F), outC: tex(15, gl.RGBA8), outZ: tex(15, gl.RGBA8), c: new Uint8Array(w * h * 4), z: new Uint8Array(w * h * 4) };
    T.fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T.outC, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, T.outZ, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the ocean\'s framebuffer is incomplete');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return (this.targets = T);
  }
  /**
   * A water world (gpu-ocean.js planOcean's run) drawn into the raster R: true once it's in; false, with R untouched, where
   * the card is lost or anything failed (three in a row and the card's water worlds are the processor's until a reload), for
   * the processor to draw it instead. o: the frame's options (o.cam: the view's axes).
   */
  drawOcean(R, run, o) {
    if (this.fails >= MAX_FAILS || this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return false;
    try {
      if (!this.draw(R, run, o)) return false;
      this.fails = 0; gpuOk();
      return true;
    } catch (e) {
      if (++this.fails >= MAX_FAILS) console.warn('The ocean shader failed three times in a row: the processor draws the water worlds until a reload.', e);
      gpuFailed(e);
      return false;
    }
  }
  /** drawOcean's work: throws on an error, false where the card was lost on the way. */
  draw(R, run, o) {
    const gl = this.gl, W = R.w, T = this.target(W, R.h), stamp = ++this.stamp;
    if (run.warm) { this.block.fill(0); this.block.set([W, R.h, R.focal, 0], 0); this.warmBinds(); }
    else { this.slot(run.S, stamp); packOcean(run, { W, H: R.h, FOCAL: R.focal, cam: o && o.cam }, this.block); }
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
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 3, this.ubo);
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
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing a water world`);
    const C = new Uint8Array(R.buf), Z = new Uint8Array(R.depth.buffer, R.depth.byteOffset, R.depth.byteLength);
    for (let y = y0; y <= y1; y++) {
      const a = (y * W + x0) * 4, b = a + w * 4;
      C.set(T.c.subarray(a, b), a);
      Z.set(T.z.subarray(a, b), a);
    }
    return true;
  }
  /** The warm-up's: the shared tables on their units and a map of zeros on the world's (the shader reads none of it). */
  warmBinds() {
    const gl = this.gl;
    if (!this.blank) this.blank = { face: this.table(SAMPLERS.uFace, gl.RGBA8, TEX_W, TEX_H), aux: this.table(SAMPLERS.uAux, gl.RGBA8, TEX_W, TEX_H), depth: this.table(SAMPLERS.uDepth, gl.R32F, TEX_W, TEX_H) };
    for (const [unit, t] of [[SAMPLERS.uFace, this.blank.face], [SAMPLERS.uAux, this.blank.aux], [SAMPLERS.uDepth, this.blank.depth], [SAMPLERS.uDetail, this.detail], [SAMPLERS.uTab, this.tab], [SAMPLERS.uStorm, this.storm]]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }
  }
  /**
   * The shader built and tried (the first draw is when a browser really builds it): one pixel drawn with nothing for a world
   * to hit (an empty block); it must come back as it went in, depth too. Throws where it won't build or gives back another pixel.
   */
  warm() {
    const R = { w: 1, h: 1, focal: 1, buf: new ArrayBuffer(4), depth: new Float32Array(1) };
    new Uint8Array(R.buf).set([10, 20, 30, 255]);
    R.depth[0] = 0.5;
    if (!this.draw(R, { box: [0, 0, 0, 0], warm: true }, null)) throw new Error('the card was lost while the ocean\'s shader was tried');
    const got = [...new Uint8Array(R.buf)].join();
    if (got !== '10,20,30,255' || R.depth[0] !== 0.5) throw new Error(`the ocean's shader gave back ${got} / ${R.depth[0]}, not 10,20,30,255 / 0.5`);
  }
}

let current = null, stand = undefined, brokeGen = -1;
/**
 * The water worlds' drawer on the card as it is now (one a card, made again once it's back after a loss), or null: no card
 * made (RENDERER on SOFTWARE), it's lost, or its shader would not build here (the processor draws the water worlds). Never
 * makes a card itself.
 */
export function gpuOcean() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuOcean(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The ocean shader would not build here: the processor draws the water worlds.', e); return null; }
  }
  return current;
}
/** For the tests: a stand-in for the drawer (its cost and drawOcean(R, run, o)), null for none, undefined for the real one again. */
export function setGpuOceanForTest(s) { stand = s; }

// built and tried as the GPU is first chosen on a card (context.js gpuDecide), apart from the others': one that won't build
// here is only the water worlds lost (the processor draws them), never the GPU
onWarm((dev) => {
  try { const g = new GpuOcean(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The ocean shader would not build here: the processor draws the water worlds.', e); }
});
export { OFLAG };
