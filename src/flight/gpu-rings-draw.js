// A world's rings on the graphics card, drawn: the WebGL2 side of gpu-rings.js. One program (gpu-rings-glsl.js), the ring's
// profile as a one-row float texture (sent up again only when it's another ring's), and for each picture size a pair of
// textures and a framebuffer the rings are drawn into. It draws over what another pass has just left on the card, never from
// the raster: over(T, ...) takes that pass's targets (its color and depth textures, the same RGBA8 pair every pass writes), draws
// the rings over them within the box, and hands back the framebuffer to read from. So a ringed world is one trip: the ball's
// pass, then the rings', then one read-back of the box (gpu-giant-draw.js and gpu-worlds-draw.js do the first and the reading;
// where a shared frame of the passes' own comes, the same over() draws into it).
//
// Made on the card context.js keeps, apart from the other drawers' programs: a card whose compiler won't build it only loses
// the rings (the ringed worlds are then the processor's whole, as they were), never the GPU.
import { gpuDevice, gpuMade, onWarm } from '../render/gpu/context.js';
import { RING_VS, RING_FS } from './gpu-rings-glsl.js';
import { packRing, packProfile, PROF_W, RING_FLOATS } from './gpu-rings.js';

/** The shader's samplers and the units they're bound to (high ones: no other pass binds them, and each draw binds them afresh). */
export const SAMPLERS = { uColor: 8, uZ: 9, uProf: 10 };
const BINDING = 3; // (the uniform block's place: the worlds' is 0, the holes' 1, the giants' 2)

function shader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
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
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, RING_VS));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, RING_FS));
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
    this.targets = null;
  }
  nearest() {
    const gl = this.gl;
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }
  /** The textures and framebuffer a w x h picture's rings are drawn into (another size's let go). */
  target(w, h) {
    const T0 = this.targets;
    if (T0 && T0.w === w && T0.h === h) return T0;
    const gl = this.gl;
    if (T0) { gl.deleteTexture(T0.c); gl.deleteTexture(T0.z); gl.deleteFramebuffer(T0.fb); this.targets = null; }
    const tex = () => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uColor); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h); this.nearest(); return t; };
    const T = { w, h, c: tex(), z: tex() };
    T.fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T.c, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, T.z, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the rings\' framebuffer is incomplete');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return (this.targets = T);
  }
  /**
   * The rings of plan (gpu-rings.js planRing's) drawn over the color and depth textures of another pass (src: { w, h, c, z }, the
   * RGBA8 pair its framebuffer wrote), within box (the pass's own, which holds plan.box: pixels outside the rings' own box go
   * through as they are): the framebuffer that now holds the result (read its two attachments as the pass's own are read; only
   * the box is drawn, so only the box is meaningful). view: { W, H, FOCAL, cam }. Throws on an error.
   */
  over(src, plan, view, box = plan.box) {
    const gl = this.gl, T = this.target(src.w, src.h), prof = packProfile(plan.S.ring);
    if (this.profFor !== prof) {
      gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uProf);
      gl.bindTexture(gl.TEXTURE_2D, this.prof);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, PROF_W, 1, gl.RGBA, gl.FLOAT, prof);
      this.profFor = prof;
    }
    gl.bindBuffer(gl.UNIFORM_BUFFER, this.ubo);
    gl.bufferSubData(gl.UNIFORM_BUFFER, 0, packRing(plan, view, this.block));
    return this.drawOver(src, T, box);
  }
  /** The draw itself (over's, and warm's): the box of src's pictures, the rings over them, into T; T's framebuffer. */
  drawOver(src, T, box) {
    const gl = this.gl, [x0, y0, x1, y1] = box;
    for (const [unit, t] of [[SAMPLERS.uColor, src.c], [SAMPLERS.uZ, src.z], [SAMPLERS.uProf, this.prof]]) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.fb);
    gl.viewport(0, 0, T.w, T.h);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    gl.useProgram(this.prog);
    gl.bindBufferBase(gl.UNIFORM_BUFFER, BINDING, this.ubo);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return T.fb;
  }
  /**
   * The shader built and tried (the first draw is when a browser really builds it): a 1 x 1 picture with a pixel and a depth,
   * a ring plan whose plane the pixel's ray meets inside its edges, the ring's opacity 0.9 at full: what comes back is checked.
   * Throws where it won't build or gives back another pixel.
   */
  warm() {
    const gl = this.gl, mk = (data) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uColor); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1); this.nearest(); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(data)); return t; };
    const zbytes = new Uint8Array(new Float32Array([1e-9]).buffer);
    const src = { w: 1, h: 1, c: mk([10, 20, 30, 255]), z: mk([...zbytes]) };
    // (a generated ring 1000 radii out straight ahead, the pixel's ray meeting its plane head on, nothing nearer: the noise's
    // opacity is never under a fifth there, so the pixel is laid over by it toward the tint's half, and covered)
    const S = { ring: { inner: 0.5, outer: 1e6, tint: [100, 100, 100], ringlets: 0 }, rad: 1, ocf: 0, ocr: 0, ocu: 0, fA: 1, rA: 0, uA: 0, ocA: -1000, Ld: [0, 0, 1], ringA: [1, 0, 0] };
    const T = this.target(1, 1), plan = { S, box: [0, 0, 0, 0] };
    this.over(src, plan, { W: 1, H: 1, FOCAL: 1, cam: { f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] } });
    const out = new Uint8Array(8);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.fb);
    gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out, 0);
    gl.readBuffer(gl.COLOR_ATTACHMENT1); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out, 4);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.deleteTexture(src.c); gl.deleteTexture(src.z);
    if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL error trying the rings\' shader');
    if (out[3] !== 255 || out[0] === 10 && out[1] === 20 && out[2] === 30) throw new Error(`the rings' shader gave back ${[...out.slice(0, 4)]}, not a pixel laid over by the ring`);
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
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation) return null;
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
  try { const g = new GpuRings(dev); g.warm(); current = g; } catch (e) { current = null; brokeGen = dev.generation; console.warn('The rings shader would not build here: the processor draws the rings.', e); }
});
