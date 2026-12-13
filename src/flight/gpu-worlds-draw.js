// The worlds on the graphics card, drawn: the WebGL2 side of gpu-worlds.js's runs. One program (gpu-worlds-glsl.js), the
// worlds' textures in two texture arrays (a layer each, the least recently used given up for a new world), and for each
// picture size a pair of textures the raster goes up into (its colors, its depths) and a pair it's drawn into (the
// colors, the depths as bytes). A run: its box of the raster up, one triangle drawn over it, the box read back, and
// only once all of that went through, laid into the raster; anything wrong on the way (the card lost, an error) and the
// raster is as it was, the run handed back to the processor to draw the same frame (render-post.js worlds()).
//
// Made on the card context.js keeps (made only once the GPU is chosen), afresh each time the card comes back after a
// loss; built and tried while you're on the GRAPHICS screen choosing it (onWarm: the shader's first build takes a
// tenth of a second or more), not in the middle of a flight.
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk } from '../render/gpu/context.js';
import { SOFTWARE_GPU } from '../render/gpu/choose.js';
import { WORLDS_VS, WORLDS_FS } from './gpu-worlds-glsl.js';
import { packRun, packTextures, RUN_FLOATS, MAX_E, KIND, COST } from './gpu-worlds.js';
import { TEX_W, TEX_H } from '../render/celestial.js';
import { gpuRings } from './gpu-rings-draw.js';

/** The shader's samplers and the texture units they're bound to (the raster's colors and depths, the worlds' faces and extras). */
export const SAMPLERS = { uBase: 0, uBaseZ: 1, uFace: 2, uAux: 3 };
/** How many worlds' textures the card keeps at once: a run's most. */
const LAYERS = MAX_E;

function shader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the worlds' shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}

export class GpuWorlds {
  /** On a card (context.js gpuDevice's): its program, its block, its texture arrays. Throws where they can't be made. */
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation;
    // (what a trip costs on it: a software one's dearer, so a small run stays the processor's: gpu-worlds.js COST)
    this.cost = SOFTWARE_GPU.test((dev.probe && dev.probe.renderer) || '') ? COST.software : COST.card;
    const p = (this.prog = gl.createProgram());
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, WORLDS_VS));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, WORLDS_FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the worlds' shader: ${gl.getProgramInfoLog(p)}`);
    gl.useProgram(p);
    for (const [name, unit] of Object.entries(SAMPLERS)) gl.uniform1i(gl.getUniformLocation(p, name), unit);
    gl.uniformBlockBinding(p, gl.getUniformBlockIndex(p, 'Run'), 0);
    this.vao = gl.createVertexArray(); // (none of its own: the triangle comes from gl_VertexID)
    this.ubo = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, RUN_FLOATS * 4, gl.DYNAMIC_DRAW);
    this.block = new Float32Array(RUN_FLOATS);
    const arr = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, t);
      gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, TEX_W, TEX_H, LAYERS);
      this.nearest(gl.TEXTURE_2D_ARRAY);
      return t;
    };
    this.face = arr(); this.aux = arr();
    this.slots = new Map(); // a world's texture → { layer, used }
    this.stamp = 0;
    this.targets = null;
  }
  nearest(target) {
    const gl = this.gl;
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(target, k, v);
  }
  /** A world's texture's layer, sent up the first time it's wanted (and again only once it's been given up for another). */
  slot(tex, stamp) {
    let s = this.slots.get(tex);
    if (!s) {
      let layer = this.slots.size;
      if (layer >= LAYERS) {
        // the least recently used, not one this run uses
        let old = null;
        for (const [t, v] of this.slots) if (v.used !== stamp && (!old || v.used < old[1].used)) old = [t, v];
        layer = old[1].layer;
        this.slots.delete(old[0]);
      }
      const gl = this.gl, P = packTextures(tex);
      gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uFace);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.face);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, TEX_W, TEX_H, 1, gl.RGBA, gl.UNSIGNED_BYTE, P.face);
      gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uAux);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.aux);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, layer, TEX_W, TEX_H, 1, gl.RGBA, gl.UNSIGNED_BYTE, P.aux);
      s = { layer, used: stamp };
      this.slots.set(tex, s);
    }
    s.used = stamp;
    return s.layer;
  }
  /** The textures and framebuffer for a w×h picture, and the read-back's two buffers (another size's let go). */
  target(w, h) {
    const T0 = this.targets;
    if (T0 && T0.w === w && T0.h === h) return T0;
    const gl = this.gl;
    if (T0) { for (const t of [T0.baseC, T0.baseZ, T0.outC, T0.outZ]) gl.deleteTexture(t); gl.deleteFramebuffer(T0.fb); this.targets = null; }
    const tex = (fmt) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h); this.nearest(gl.TEXTURE_2D); return t; };
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uBase);
    const T = { w, h, baseC: tex(gl.RGBA8), baseZ: tex(gl.R32F), outC: tex(gl.RGBA8), outZ: tex(gl.RGBA8), c: new Uint8Array(w * h * 4), z: new Uint8Array(w * h * 4) };
    T.fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T.outC, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, T.outZ, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the worlds\' framebuffer is incomplete');
    return (this.targets = T);
  }
  /**
   * A run (gpu-worlds.js planRun's) drawn into the raster R: true once it's in; false, with R untouched, where the card
   * is lost or anything failed (counted: three in a row and the GPU is off until a reload, context.js), for the
   * processor to draw it instead.
   */
  drawRun(R, run, o) {
    if (this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return false;
    try {
      if (!this.draw(R, run, o)) return false;
      gpuOk();
      return true;
    } catch (e) {
      gpuFailed(e);
      return false;
    }
  }
  /** drawRun's work: throws on an error, false where the card was lost on the way. */
  draw(R, run, o) {
    const gl = this.gl, T = this.target(R.w, R.h), stamp = ++this.stamp, W = R.w;
    const layers = run.entries.map((e) => (e.kind === KIND.DISC_PLANET ? this.slot(e.S.tex, stamp) : 0));
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, packRun(run, { W, H: R.h, FOCAL: R.focal, cam: o && o.cam }, layers, this.block));
    const [x0, y0, x1, y1] = run.box, w = x1 - x0 + 1, h = y1 - y0 + 1, at = y0 * W + x0;
    // the box up: the raster's colors and depths as they are (rows W apart, as they lie in its buffers)
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, W);
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uBase);
    gl.bindTexture(gl.TEXTURE_2D, T.baseC);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(R.buf), at * 4);
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uBaseZ);
    gl.bindTexture(gl.TEXTURE_2D, T.baseZ);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, gl.RED, gl.FLOAT, R.depth, at);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    // drawn over it
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uFace); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.face);
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uAux); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.aux);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
    gl.viewport(0, 0, W, R.h);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x0, y0, w, h);
    gl.useProgram(this.prog);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.ubo);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    // (a ringed world in the run: its rings over what the pass just left on the card, in this trip, the box read back once; gpu-rings-draw.js)
    const RG = run.ring ? gpuRings() : null;
    if (run.ring && !RG) throw new Error('the card\'s rings were wanted and are gone');
    const out = RG ? RG.over({ w: T.w, h: T.h, c: T.outC, z: T.outZ }, run.ring, { W, H: R.h, FOCAL: R.focal, cam: o && o.cam }, run.box) : T.fb;
    // and back, into buffers of its own first (framebuffer row j is the raster's row j: nothing to flip)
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
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the worlds`);
    // all went through: into the raster, row by row
    const C = new Uint8Array(R.buf), Z = new Uint8Array(R.depth.buffer, R.depth.byteOffset, R.depth.byteLength);
    if (w === W) { // (whole rows, as a world filling the screen has: in one go)
      const a = y0 * W * 4, b = (y1 + 1) * W * 4;
      C.set(T.c.subarray(a, b), a);
      Z.set(T.z.subarray(a, b), a);
    } else for (let y = y0; y <= y1; y++) {
      const a = (y * W + x0) * 4, b = a + w * 4;
      C.set(T.c.subarray(a, b), a);
      Z.set(T.z.subarray(a, b), a);
    }
    return true;
  }
  /**
   * The shader built and tried (the first draw is when a browser really builds it): one pixel drawn with a speck on it,
   * and what comes back checked. Throws where it won't build or gives back the wrong pixel.
   */
  warm() {
    const R = { w: 1, h: 1, focal: 1, buf: new ArrayBuffer(4), depth: new Float32Array(1) };
    new Uint8Array(R.buf).set([10, 20, 30, 255]);
    const S = { x: 0, y: 0, iz: 0.25, a: 0.5, c: [40, 60, 80] };
    if (!this.draw(R, { box: [0, 0, 0, 0], entries: [{ kind: KIND.SPECK, S, box: [0, 0, 0, 0] }] }, null)) throw new Error('the card was lost while its shader was tried');
    const got = [...new Uint8Array(R.buf)];
    if (got.join() !== '30,50,70,255' || R.depth[0] !== 0.25) throw new Error(`the worlds' shader gave back ${got} / ${R.depth[0]}, not 30,50,70,255 / 0.25`);
  }
}

let current = null, stand = undefined;
/**
 * The worlds' drawer on the card as it is now (one a card, made again once it's back after a loss), or null: no card
 * made (RENDERER on SOFTWARE), or it's lost. Never makes a card itself.
 */
export function gpuWorlds() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost()) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuWorlds(dev); } catch (e) { current = null; gpuFailed(e); return null; }
  }
  return current;
}
/** For the tests: a stand-in for the drawer (its drawRun(R, run, o)), null for none, undefined for the real one again. */
export function setGpuWorldsForTest(s) { stand = s; }

// built and tried as the GPU is first chosen on a card (context.js gpuDecide): a throw, and it isn't ('shader')
onWarm((dev) => { const w = new GpuWorlds(dev); w.warm(); current = w; });
