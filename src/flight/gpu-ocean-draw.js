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
import { onSystemLeft } from '../render/resource-life.js';
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk, gpuFeatureOn } from '../render/gpu/context.js';
import { frameOf, withZ } from '../render/gpu/frame.js';
import { SOFTWARE_GPU } from '../render/gpu/choose.js';
import { OCEAN_VS, OCEAN_FS } from './gpu-ocean-glsl.js';
import { packOcean, packOceanAux, packDepth, packDetail, packTables, stormOf, OCEAN_FLOATS, COST_OCEAN, TAB, DETAIL_N, OFLAG } from './gpu-ocean.js';
import { TEX_W, TEX_H } from '../render/celestial.js';
import { terrainFor, reliefKmOf } from './terrain.js';
import { WXG, coarseGround, NearGround } from './wx-ground.js';
import { WXG_TEX } from './gpu-cloud-wx-glsl.js';
import { fineMap } from './gpu-fine-map.js';
import { glError } from '../render/gpu/gl-check.js';

/** The shader's samplers and the units they're bound to (each draw binds them afresh: the other drawers use the same units). */
export const SAMPLERS = { uBase: 0, uBaseZ: 1, uFace: 2, uAux: 3, uDepth: 4, uDetail: 5, uTab: 6, uStorm: 7, uHi: 8 };
/** How many worlds' maps the card keeps at once (a frame with two or three water worlds loses none). */
const SLOTS = 3;
/** Three failures running and the card's water worlds are the processor's until a reload (the other drawers' counts are their own). */
const MAX_FAILS = 3;

function shader(gl, type, src, mode) {
  const s = gl.createShader(type);
  gl.shaderSource(s, withZ(src, mode));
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
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, OCEAN_VS, dev.zMode));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, OCEAN_FS, dev.zMode));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the ocean's shader: ${gl.getProgramInfoLog(p)}`);
    gl.useProgram(p);
    this.locHiK = gl.getUniformLocation(p, 'uHiK');
    for (const [name, unit] of Object.entries(SAMPLERS)) gl.uniform1i(gl.getUniformLocation(p, name), unit);
    gl.uniformBlockBinding(p, gl.getUniformBlockIndex(p, 'Ocean'), 3);
    this.vao = gl.createVertexArray();
    this.ubo = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, OCEAN_FLOATS * 4, gl.DYNAMIC_DRAW);
    this.block = new Float32Array(OCEAN_FLOATS);
    // (made once: the light's tables, the clouds' billows, the storm's grid, left empty till a world has one)
    this.tab = this.table(SAMPLERS.uTab, gl.RGBA32F, TAB.W, TAB.H + WXG_TEX.rows); // (the weather's ground under its own rows)
    this.near = new NearGround(); this.wxBody = null; this.wxSerial = 0;
    this.up(SAMPLERS.uTab, this.tab, TAB.W, TAB.H, gl.RGBA, gl.FLOAT, packTables());
    this.detail = this.table(SAMPLERS.uDetail, gl.R32F, DETAIL_N, DETAIL_N);
    this.up(SAMPLERS.uDetail, this.detail, DETAIL_N, DETAIL_N, gl.RED, gl.FLOAT, packDetail());
    const G = stormOf();
    this.storm = this.table(SAMPLERS.uStorm, gl.R32F, G.nx, G.ny);
    this.up(SAMPLERS.uStorm, this.storm, G.nx, G.ny, gl.RED, gl.FLOAT, G.data);
    this.slots = new Map(); // a world's texture → { face, aux, depth, used }
    this.stamp = 0;
  }
  /** A 1 x 1 map for the fine map's unit where a world has none (the shader never reads it then). */
  blankHi() {
    if (this.blankH) return this.blankH;
    const gl = this.gl, t = (this.blankH = gl.createTexture());
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uHi);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);
    this.nearest();
    return t;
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
        for (const k of ['face', 'aux', 'depth']) if (old[1][k]) gl.deleteTexture(old[1][k]);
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
    // (the fine map of a plate world (celestial.js plateHiGen), 1024 x 512 with mips: the one texture the near ground and the near sea read too, gpu-fine-map.js)
    const hi = tex.hi ? fineMap(this.dev, tex.hi, SAMPLERS.uHi) : this.blankHi();
    // (this world's on its units, with the shared tables)
    for (const [unit, t] of [[SAMPLERS.uFace, s.face], [SAMPLERS.uAux, s.aux], [SAMPLERS.uDepth, s.depth], [SAMPLERS.uDetail, this.detail], [SAMPLERS.uTab, this.tab], [SAMPLERS.uStorm, this.storm], [SAMPLERS.uHi, hi]]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }
  }
  /**
   * The ground under the weather for a world (wx-ground.js), into the tables' texture where it has changed (call after slot(): the texture is on its unit), for an eye at lat, lon (rad, the map's frame), altM
   * over the sea. Returns the near tile's slot [i0, j0, cells round the world, 0] (all 0 where there is none).
   */
  weatherGround(body, lat, lon, altM) {
    const gl = this.gl, put = (x, w, h, data) => { gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uTab); gl.bindTexture(gl.TEXTURE_2D, this.tab); gl.texSubImage2D(gl.TEXTURE_2D, 0, x, WXG_TEX.y, w, h, gl.RGBA, gl.FLOAT, data); };
    const C = coarseGround(body);
    if (this.wxBody !== C) { this.wxBody = C; this.wxSerial = 0; put(0, WXG.GW, WXG.GH, C); }
    const T = this.near.update(body, lat, lon, altM);
    if (!T || T.body !== body) return [0, 0, 0, 0];
    if (this.wxSerial !== T.serial) { this.wxSerial = T.serial; put(WXG_TEX.nearX, WXG.N, WXG.N, T.data); }
    return [((T.i0 % T.nLon) + T.nLon) % T.nLon, T.j0, T.nLon, 0];
  }
  /**
   * A water world (gpu-ocean.js planOcean's run) drawn into the raster R: true once it's in; false, with R untouched, where
   * the card is lost or anything failed (three in a row and the card's water worlds are the processor's until a reload), for
   * the processor to draw it instead. o: the frame's options (o.cam: the view's axes).
   */
  drawOcean(R, run, o) {
    if (this.fails >= MAX_FAILS || this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return false;
    try {
      if (!this.draw(R, run, o)) { frameOf(this.dev).recover(R); return false; }
      this.fails = 0; gpuOk();
      return true;
    } catch (e) {
      frameOf(this.dev).recover(R);
      if (++this.fails >= MAX_FAILS) console.warn('The ocean shader failed three times in a row: the processor draws the water worlds until a reload.', e);
      gpuFailed(e);
      return false;
    }
  }
  /** drawOcean's work: throws on an error, false where the card was lost on the way. */
  draw(R, run, o) {
    const gl = this.gl, W = R.w, F = frameOf(this.dev), stamp = ++this.stamp;
    F.size(R.w, R.h);
    if (run.warm) { this.block.fill(0); this.block.set([W, R.h, R.focal, 0], 0); this.warmBinds(); }
    else { this.slot(run.S, stamp); packOcean(run, { W, H: R.h, FOCAL: R.focal, cam: o && o.cam }, this.block); }
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, this.block);
    F.begin(run.box, { c: SAMPLERS.uBase, z: SAMPLERS.uBaseZ }, R);
    gl.useProgram(this.prog);
    if (this.locHiK) { const hk = run.warm ? null : this.hiK(run.S); gl.uniform4f(this.locHiK, hk ? 1 : 0, hk ? hk[0] : 0, hk ? hk[1] : 1, hk ? hk[2] : 0); }
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 3, this.ubo);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    F.commit();
    if (!F.end(R, run.box)) return false;
    const err = glError(this, gl, `${F.w}x${F.h}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing a water world`);
    return true;
  }
  /** What the shader needs about a world's fine map beyond the texels: [the terrain's seed, its roughness's factor, its relief in meters], or null where the world has none. */
  hiK(S) {
    if (!S.tex || !S.tex.hi) return null;
    const P = terrainFor(S.b.b, S.b.texSeed);
    return P ? [P.seed, P.icy ? 0.7 : 1, reliefKmOf(S.b.b) * 1000] : null;
  }
  /** The warm-up's: the shared tables on their units and a map of zeros on the world's (the shader reads none of it). */
  warmBinds() {
    const gl = this.gl;
    if (!this.blank) this.blank = { face: this.table(SAMPLERS.uFace, gl.RGBA8, TEX_W, TEX_H), aux: this.table(SAMPLERS.uAux, gl.RGBA8, TEX_W, TEX_H), depth: this.table(SAMPLERS.uDepth, gl.R32F, TEX_W, TEX_H) };
    for (const [unit, t] of [[SAMPLERS.uFace, this.blank.face], [SAMPLERS.uAux, this.blank.aux], [SAMPLERS.uDepth, this.blank.depth], [SAMPLERS.uDetail, this.detail], [SAMPLERS.uTab, this.tab], [SAMPLERS.uStorm, this.storm], [SAMPLERS.uHi, this.blankHi()]]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }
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
// a system left: the weather's near tile and its job let go (each holds its world's body, and the body its caches: docs/crash-memory/README.md)
onSystemLeft(() => { if (current) { current.near = new NearGround(); current.wxBody = null; current.wxSerial = 0; } });
/**
 * The water worlds' drawer on the card as it is now (one a card, made again once it's back after a loss), or null: no card
 * made (RENDERER on SOFTWARE), it's lost, or its shader would not build here (the processor draws the water worlds). Never
 * makes a card itself.
 */
export function gpuOcean() {
  if (stand !== undefined) return stand;
  return gpuOceanReal();
}
/** The far ocean's own drawer whatever a test has put in its place (the near sea, gpu-sea-draw.js, reads its maps and tables from it): null where there is none. */
export function gpuOceanReal() {
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('ocean')) return null;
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
  try { const g = new GpuOcean(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The ocean shader would not build here: the processor draws the water worlds.', e); throw e; }
});
export { OFLAG };
