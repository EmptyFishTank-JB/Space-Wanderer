// A world's rings on the graphics card, drawn: the WebGL2 side of gpu-rings.js. One program (gpu-rings-glsl.js), the ring's
// profile as a one-row float texture (sent up again only when it's another ring's). It draws over what another pass has just
// left on the card, never from the raster: over(F, ...) is a pass of the shared GPU frame's own (src/render/gpu/frame.js),
// reading the newest slot and committing the next. So a ringed world is the ball's pass and the rings', on the card, and
// whatever comes back is the frame's to say (gpu-giant-draw.js and gpu-worlds-draw.js do the first and the ending).
//
// Made on the card context.js keeps, apart from the other drawers' programs: a card whose compiler won't build it only loses
// the rings (the ringed worlds are then the processor's whole, as they were), never the GPU.
import { gpuDevice, gpuMade, onWarm, gpuFeatureOn } from '../render/gpu/context.js';
import { GpuFrame, withZ } from '../render/gpu/frame.js';
import { RING_VS, RING_FS } from './gpu-rings-glsl.js';
import { packRing, packProfile, PROF_W, RING_FLOATS } from './gpu-rings.js';
import { cardGeom, ringThickKm } from './ring-structure.js';
import { ringMix, iceOf } from './ring-matter.js';

/**
 * The card's own look for the rings (docs/ring-rocks/README.md): a generated ring (and Mavis 1102's) drawn with its made band and gap table (ring-structure.js:
 * its divisions, gaps, ringlets and colors across the radius), the ice's sparkle close up and the haze of the layer from inside it. ?ringlook=0: the sheet as
 * the processor draws it (the noise bands), for comparing.
 */
export const RING_LOOK = { made: !/[?&]ringlook=0\b/.test((typeof location !== 'undefined' && location.search) || '') };
const looks = new WeakMap();
/** The plan as the card draws it: the made geometry, the block's extra slot (gpu-rings.js HEAD.EXTRA: thickness, ice, the eye's height, on). */
export function cardPlan(plan) {
  if (!RING_LOOK.made) return plan;
  const S = plan.S, G = S.ring;
  let C = looks.get(G);
  if (!C) { C = { G: cardGeom(G), thick: ringThickKm({ geom: G }), ice: iceOf(ringMix({ body: S.b, tint: G.tint || [200, 190, 175] }, null)) }; looks.set(G, C); }
  return { ...plan, S: { ...S, ring: C.G }, extra: [C.thick, C.ice, S.ocA || 0, 1] };
}

/** The shader's samplers and the units they're bound to (high ones: no other pass binds them, and each draw binds them afresh). */
export const SAMPLERS = { uColor: 8, uZ: 9, uProf: 10 };
const BINDING = 3; // (the uniform block's place: the worlds' is 0, the holes' 1, the giants' 2)

function shader(gl, type, src, mode) {
  const s = gl.createShader(type);
  gl.shaderSource(s, withZ(src, mode));
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the rings' shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}

export class GpuRings {
  /** On a card (context.js gpuDevice's): its program, block and profile. Throws where they can't be made. */
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation;
    const p = (this.prog = gl.createProgram());
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, RING_VS, dev.zMode));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, RING_FS, dev.zMode));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the rings' shader: ${gl.getProgramInfoLog(p)}`);
    gl.useProgram(p);
    for (const [name, unit] of Object.entries(SAMPLERS)) gl.uniform1i(gl.getUniformLocation(p, name), unit);
    gl.uniformBlockBinding(p, gl.getUniformBlockIndex(p, 'Ring'), BINDING);
    this.vao = gl.createVertexArray();
    this.ubo = gl.createBuffer();
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferData(gl.UNIFORM_BUFFER, RING_FLOATS * 4, gl.DYNAMIC_DRAW);
    this.block = new Float32Array(RING_FLOATS);
    this.prof = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uProf);
    gl.bindTexture(gl.TEXTURE_2D, this.prof);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, PROF_W, 1);
    this.nearest();
    this.profFor = null;
  }
  nearest() {
    const gl = this.gl;
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  /**
   * The rings of plan (gpu-rings.js planRing's) drawn over the pixels another pass has just left in the shared GPU frame (F:
   * src/render/gpu/frame.js), within box (the pass's own, which holds plan.box: pixels outside it go through as they are): a
   * pass of the frame's own, reading the newest slot and committing the next. view: { W, H, FOCAL, cam }. Throws on an error.
   */
  over(F, plan0, view, box = plan0.box) {
    const plan = cardPlan(plan0), gl = this.gl, prof = packProfile(plan.S.ring);
    if (this.profFor !== prof) {
      gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uProf);
      gl.bindTexture(gl.TEXTURE_2D, this.prof);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PROF_W, 1, gl.RGBA, gl.FLOAT, prof);
      this.profFor = prof;
    }
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, packRing(plan, view, this.block));
    F.begin(box, { c: SAMPLERS.uColor, z: SAMPLERS.uZ });
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uProf); gl.bindTexture(gl.TEXTURE_2D, this.prof);
    gl.useProgram(this.prog);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, BINDING, this.ubo);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    F.commit();
  }
  /**
   * The shader built and tried (the first draw is when a browser really builds it): a 1 x 1 picture with a pixel and a depth,
   * a ring plan whose plane the pixel's ray meets inside its edges, the ring's opacity 0.9 at full: what comes back is checked.
   * Throws where it won't build or gives back another pixel.
   */
  warm() {
    const gl = this.gl, F = new GpuFrame(gl, this.dev.zMode);
    const R = { w: 1, h: 1, focal: 1, buf: new ArrayBuffer(4), depth: new Float32Array([1e-9]) };
    new Uint8Array(R.buf).set([10, 20, 30, 255]);
    F.size(1, 1);
    F.upload(R);
    // (a generated ring 1000 radii out straight ahead, the pixel's ray meeting its plane head on, nothing nearer: the noise's
    // opacity is never under a fifth there, so the pixel is laid over by it toward the tint's half, and covered)
    const S = { ring: { inner: 0.5, outer: 1e6, tint: [100, 100, 100], ringlets: 0 }, rad: 1, ocf: 0, ocr: 0, ocu: 0, fA: 1, rA: 0, uA: 0, ocA: -1000, Ld: [0, 0, 1], ringA: [1, 0, 0] };
    this.over(F, { S, box: [0, 0, 0, 0] }, { W: 1, H: 1, FOCAL: 1, cam: { f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] } });
    F.toCpu(R);
    F.release();
    const out = new Uint8Array(R.buf);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL error trying the rings\' shader');
    if (out[3] !== 255 || (out[0] === 10 && out[1] === 20 && out[2] === 30)) throw new Error(`the rings' shader gave back ${[...out.slice(0, 4)]}, not a pixel laid over by the ring`);
  }
}

let current = null, stand = undefined, brokeGen = -1;
/**
 * The rings' drawer on the card as it is now (one a card, made again once it's back after a loss), or null: no card made
 * (RENDERER on SOFTWARE), it's lost, or its shader would not build here (the processor draws the rings). Never makes a card itself.
 */
export function gpuRings() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('rings')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuRings(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The rings shader would not build here: the processor draws the rings.', e); return null; }
  }
  return current;
}
/** For the tests: a stand-in for the drawer (any object: its over(src, plan, view) is never called in Node), null for none, undefined for the real one again. */
export function setGpuRingsForTest(s) { stand = s; }

// built and tried as the GPU is first chosen on a card (context.js gpuDecide), apart from the worlds': a shader that won't build
// here is only the rings lost, never the GPU
onWarm((dev) => {
  try { const g = new GpuRings(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The rings shader would not build here: the processor draws the rings.', e); throw e; }
});
