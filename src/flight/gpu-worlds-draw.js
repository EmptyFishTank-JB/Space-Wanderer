// The worlds on the graphics card, drawn: the WebGL2 side of gpu-worlds.js's runs. One program (gpu-worlds-glsl.js), the
// worlds' textures in two texture arrays (a layer each, the least recently used given up for a new world). A run draws
// into the shared GPU frame (src/render/gpu/frame.js: the raster's colors and depths as the card holds them): the raster
// up first if the processor drew since, one triangle over the run's box reading the frame and writing the next slot, and
// that is all: nothing comes back unless the processor needs it (a frame's chain) or, outside a chain, the box does (the
// parity page, the tests). Anything wrong on the way (the card lost, an error) and the raster is as it was, the run handed
// back to the processor to draw the same frame (render-post.js worlds()).
//
// Made on the card context.js keeps (made only once the GPU is chosen), afresh each time the card comes back after a
// loss; built and tried while you're on the GRAPHICS screen choosing it (onWarm: the shader's first build takes a
// tenth of a second or more), not in the middle of a flight.
import { gpuDevice, gpuMade, onWarm, gpuFailed, gpuOk } from '../render/gpu/context.js';
import { frameOf, withZ } from '../render/gpu/frame.js';
import { SOFTWARE_GPU } from '../render/gpu/choose.js';
import { WORLDS_VS, WORLDS_FS } from './gpu-worlds-glsl.js';
import { packRun, packTextures, hiEntryOf, RUN_FLOATS, MAX_E, KIND, COST } from './gpu-worlds.js';
import { TEX_W, TEX_H } from '../render/celestial.js';
import { gpuRings } from './gpu-rings-draw.js';

/** The shader's samplers and the texture units they're bound to (the raster's colors and depths, the worlds' faces and extras). */
export const SAMPLERS = { uBase: 0, uBaseZ: 1, uFace: 2, uAux: 3, uHi: 4 };
/** How many worlds' textures the card keeps at once: a run's most. */
const LAYERS = MAX_E;

function shader(gl, type, src, mode) {
  const s = gl.createShader(type);
  gl.shaderSource(s, withZ(src, mode));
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
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, WORLDS_VS, dev.zMode));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, WORLDS_FS, dev.zMode));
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
  }
  /** The fine map of the run's world that has one (a 1024 x 512 RGBA8, mipmapped, linear, wrapping round the world), sent the first time and kept for the two latest; a 1 x 1 one where there is none. */
  hiTable(e) {
    const gl = this.gl;
    if (!this.hiSlots) { this.hiSlots = new Map(); this.hiBlank = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.hiBlank); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1); this.nearest(gl.TEXTURE_2D); }
    if (!e) return this.hiBlank;
    const hi = e.S.tex.hi;
    let s = this.hiSlots.get(hi);
    if (!s) {
      if (this.hiSlots.size >= 2) { const [k, v] = this.hiSlots.entries().next().value; gl.deleteTexture(v); this.hiSlots.delete(k); }
      s = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, s);
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(hi.w, hi.h))) + 1, gl.RGBA8, hi.w, hi.h);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, hi.w, hi.h, gl.RGBA, gl.UNSIGNED_BYTE, hi.rgba);
      gl.generateMipmap(gl.TEXTURE_2D);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      this.hiSlots.set(hi, s);
    } else { this.hiSlots.delete(hi); this.hiSlots.set(hi, s); }
    return s;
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
  /**
   * A run (gpu-worlds.js planRun's) drawn into the raster R: true once it's in; false, with R untouched, where the card
   * is lost or anything failed (counted: three in a row and the GPU is off until a reload, context.js), for the
   * processor to draw it instead.
   */
  drawRun(R, run, o) {
    if (this.dev.lost || this.dev.generation !== this.gen || this.gl.isContextLost()) return false;
    try {
      if (!this.draw(R, run, o)) { frameOf(this.dev).recover(R); return false; }
      gpuOk();
      return true;
    } catch (e) {
      frameOf(this.dev).recover(R);
      gpuFailed(e);
      return false;
    }
  }
  /** drawRun's work: throws on an error, false where the card was lost on the way. */
  draw(R, run, o) {
    const gl = this.gl, F = frameOf(this.dev), stamp = ++this.stamp, W = R.w;
    F.size(R.w, R.h);
    const layers = run.entries.map((e) => (e.kind === KIND.DISC_PLANET ? this.slot(e.S.tex, stamp) : 0));
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, packRun(run, { W, H: R.h, FOCAL: R.focal, cam: o && o.cam }, layers, this.block));
    // the frame: the raster up if the processor drew since, its pixels carried into the slot this pass draws into
    F.begin(run.box, { c: SAMPLERS.uBase, z: SAMPLERS.uBaseZ }, R);
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uFace); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.face);
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uAux); gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.aux);
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uHi); gl.bindTexture(gl.TEXTURE_2D, this.hiTable(hiEntryOf(run)));
    gl.useProgram(this.prog);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, this.ubo);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    F.commit();
    // (a ringed world in the run: its rings over what the pass just left on the card, in this trip; gpu-rings-draw.js)
    const RG = run.ring ? gpuRings() : null;
    if (run.ring && !RG) throw new Error('the card\'s rings were wanted and are gone');
    if (RG) RG.over(F, run.ring, { W, H: R.h, FOCAL: R.focal, cam: o && o.cam }, run.box);
    const ok = F.end(R, run.box);
    if (!ok) return false;
    const err = gl.getError();
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} drawing the worlds`);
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
