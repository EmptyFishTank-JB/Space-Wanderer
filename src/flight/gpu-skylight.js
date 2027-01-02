// Sky light on the card (skylight.js has the why and the units): the game's own surroundings drawn into a small cube map
// a few times a second, projected into nine spherical-harmonic numbers a color for the diffuse light and blurred into a
// few levels for the reflections, all on the card: nothing is read back, nothing big is sent up (the disks' few dozen
// numbers as uniforms; the stars' and band's points once a system, the sky's own records, gpu-sky.js staticSky).
//
//   the stars   a cube of their own (STAR_VS/FS): each point of the sky's records added into its texel as the light it
//               carries (its display value's linear light times a 1X pixel's solid angle, over the texel's): drawn once a
//               system, the points never move in it.
//   the cube    CUBE_FS, a face at a time: the air's sky (drawSky's sums) or the dark, the stars' cube dimmed by the air,
//               the worlds' disks lit and dark with their air's rim, the ring; alpha: the share planetshine gives.
//   the SH      SH_FS: nine texels (RGBA32F), each a coefficient summed over the cube's 8 x 8 level, times 1 - alpha.
//   the shine   PRE_FS: a cube with SKY.levels levels, each the cube blurred over a cone (SKY.cone): the reflections' by roughness.
//
// The models' shader binds uSkySH (the nine) and uSkyCube (the blurred cube): gpu-models-draw.js. Card-only work.
// Importable in Node: nothing runs on load.
import { gpuDevice, gpuMade, onWarm, gpuFeatureOn } from '../render/gpu/context.js';
import { build, VS } from '../render/gpu/compose-gl.js';
import { SKY, FACES, skyUniforms } from './skylight.js';
import { STAR_VS, STAR_FS, CUBE_FS, SH_FS, PRE_FS } from './gpu-skylight-glsl.js';
import { SKY_FLOATS } from './gpu-sky.js';

export { STAR_VS, STAR_FS, CUBE_FS, SH_FS, PRE_FS } from './gpu-skylight-glsl.js';

/** The cube's level a blur of cone c reads, a face of n: its texels about the taps' spacing. */
export const preLod = (cone, n) => (cone <= 0 ? 0 : Math.max(0, Math.log2((cone * n) / (Math.PI / 2) / 2.2)));

export class GpuSkylight {
  constructor(dev) {
    const gl = (this.gl = dev.gl);
    this.dev = dev; this.gen = dev.generation; this.fails = 0;
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('the sky light needs float color buffers (EXT_color_buffer_float)');
    this.starP = build(gl, STAR_VS, STAR_FS, dev.zMode, 'sky light stars');
    this.cubeP = build(gl, VS, CUBE_FS, dev.zMode, 'sky light cube');
    this.shP = build(gl, VS, SH_FS, dev.zMode, 'sky light SH');
    this.preP = build(gl, VS, PRE_FS, dev.zMode, 'sky light shine');
    const locs = (p, names) => Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(p, n)]));
    this.us = locs(this.starP, ['uFf', 'uFr', 'uFu', 'uN', 'uPix']);
    this.uc = locs(this.cubeP, ['uFf', 'uFr', 'uFu', 'uN', 'uB', 'uNB', 'uRing', 'uAir', 'uStars', 'uStarsOn']);
    this.uh = locs(this.shP, ['uSrc', 'uF', 'uR', 'uU', 'uM', 'uLod']);
    this.up = locs(this.preP, ['uFf', 'uFr', 'uFu', 'uN', 'uSrc', 'uCone', 'uLod']);
    this.fb = gl.createFramebuffer();
    this.empty = gl.createVertexArray();
    this.pts = { buf: gl.createBuffer(), vao: gl.createVertexArray(), n: 0, key: null };
    gl.bindVertexArray(this.pts.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.pts.buf);
    for (let i = 0; i < 2; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, SKY_FLOATS * 4, i * 16); }
    gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.size = 0; this.stars = null; this.raw = null; this.shine = null;
    this.sh = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.sh);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, 9, 1);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.bindTexture(gl.TEXTURE_2D, null);
    this.uni = null; this.made = false; this.last = null;
    this.faceU = { f: new Float32Array(18), r: new Float32Array(18), u: new Float32Array(18) };
    FACES.forEach((F, k) => { this.faceU.f.set(F.f, k * 3); this.faceU.r.set(F.r, k * 3); this.faceU.u.set(F.u, k * 3); });
  }
  get usable() { return this.fails < 3 && !this.dev.lost && this.dev.generation === this.gen && !this.gl.isContextLost(); }
  /** True once a cube has been made: the models may read it. */
  get ready() { return this.made && this.usable; }
  cube(n, levels) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, t);
    gl.texStorage2D(gl.TEXTURE_CUBE_MAP, levels, gl.RGBA16F, n, n);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, levels > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_CUBE_MAP, k, gl.CLAMP_TO_EDGE);
    return t;
  }
  sized(n) {
    if (this.size === n) return;
    const gl = this.gl;
    for (const t of [this.stars, this.raw, this.shine]) if (t) gl.deleteTexture(t);
    const L = Math.floor(Math.log2(n)) + 1;
    this.stars = this.cube(n, 1); this.raw = this.cube(n, L); this.shine = this.cube(n, Math.min(SKY.levels, L));
    this.size = n; this.levels = Math.min(SKY.levels, L); this.pts.key = null; this.made = false;
  }
  face(tex, k, level, n) {
    const gl = this.gl;
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + k, tex, level);
    gl.viewport(0, 0, n, n);
  }
  faceUniforms(u, k, n) {
    const gl = this.gl, F = FACES[k];
    gl.uniform3fv(u.uFf, F.f); gl.uniform3fv(u.uFr, F.r); gl.uniform3fv(u.uFu, F.u); gl.uniform1f(u.uN, n);
  }
  /**
   * A new cube from the surroundings S (skylight.js skyScene). o: { n (the face, px), shine (the reflections' levels too), starKey (what the points are made from), starPoints() (gpu-sky.js
   * staticSky's records), pix (a 1X screen pixel's solid angle) }. The GL state it touches is put back: the framebuffer and viewport bound before, the blend and scissor off as passes expect.
   * Returns true when drawn; false (the cube left as it was) where it fails.
   */
  update(S, o) {
    if (!this.usable) return false;
    const gl = this.gl;
    const was = { fb: gl.getParameter(gl.FRAMEBUFFER_BINDING), view: gl.getParameter(gl.VIEWPORT), scissor: gl.isEnabled(gl.SCISSOR_TEST) };
    try {
      this.draw(S, o);
      this.fails = 0; this.made = true;
      return true;
    } catch (e) {
      this.error = String((e && e.message) || e);
      if (++this.fails >= 3) console.warn('The sky light failed three times in a row: the hulls are lit without it until a reload.', e);
      return false;
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, was.fb);
      gl.viewport(was.view[0], was.view[1], was.view[2], was.view[3]);
      if (was.scissor) gl.enable(gl.SCISSOR_TEST); else gl.disable(gl.SCISSOR_TEST);
      gl.bindVertexArray(null);
    }
  }
  draw(S, o) {
    const gl = this.gl, n = o.n || SKY.face[2], t0 = performance.now();
    this.sized(n);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
    let points = 0;
    // the stars' cube: once a system (the points do not move in it)
    if (o.starKey !== this.pts.key) {
      const data = o.starPoints ? o.starPoints() : null;
      this.pts.n = data ? data.length / SKY_FLOATS : 0;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.pts.buf);
      gl.bufferData(gl.ARRAY_BUFFER, data && data.length ? data : new Float32Array(SKY_FLOATS), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.useProgram(this.starP);
      gl.uniform1f(this.us.uPix, o.pix || 1e-4);
      gl.bindVertexArray(this.pts.vao);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      for (let k = 0; k < 6; k++) {
        this.face(this.stars, k, 0, n);
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        this.faceUniforms(this.us, k, n);
        if (this.pts.n) gl.drawArrays(gl.POINTS, 0, this.pts.n);
      }
      gl.disable(gl.BLEND);
      this.pts.key = o.starKey; points = this.pts.n;
    }
    // the surroundings, a face at a time
    const U = (this.uni = skyUniforms(S, this.uni || undefined));
    gl.useProgram(this.cubeP);
    const uc = this.uc;
    gl.uniform4fv(uc.uB, U.bodies); gl.uniform1i(uc.uNB, U.nb); gl.uniform4fv(uc.uRing, U.ring); gl.uniform4fv(uc.uAir, U.air);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.stars); gl.uniform1i(uc.uStars, 0); gl.uniform1f(uc.uStarsOn, this.pts.n ? 1 : 0);
    gl.bindVertexArray(this.empty);
    for (let k = 0; k < 6; k++) { this.face(this.raw, k, 0, n); this.faceUniforms(uc, k, n); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.raw);
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
    // the nine coefficients
    const m = Math.min(n, SKY.shTexels);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.sh, 0);
    gl.viewport(0, 0, 9, 1);
    gl.useProgram(this.shP);
    gl.uniform1i(this.uh.uSrc, 0);
    gl.uniform3fv(this.uh.uF, this.faceU.f); gl.uniform3fv(this.uh.uR, this.faceU.r); gl.uniform3fv(this.uh.uU, this.faceU.u);
    gl.uniform1i(this.uh.uM, m); gl.uniform1f(this.uh.uLod, Math.log2(n / m));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // the reflections' levels
    let shine = 0;
    if (o.shine) {
      gl.useProgram(this.preP);
      gl.uniform1i(this.up.uSrc, 0);
      for (let lv = 0; lv < this.levels; lv++) {
        const nl = n >> lv, cone = SKY.cone[lv] ?? SKY.cone[SKY.cone.length - 1];
        gl.uniform1f(this.up.uCone, cone); gl.uniform1f(this.up.uLod, preLod(cone, n));
        for (let k = 0; k < 6; k++) { this.face(this.shine, k, lv, nl); this.faceUniforms(this.up, k, nl); gl.drawArrays(gl.TRIANGLES, 0, 3); shine++; }
      }
    }
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, null);
    this.shineMade = !!o.shine || this.shineMade;
    this.last = { n, points, draws: 6 + 1 + shine + (points ? 6 : 0), bodies: U.nb, ring: U.ring[7] > 0.5, air: U.air[7] > 0.5, ms: +(performance.now() - t0).toFixed(3) };
  }
}

let current = null, stand = undefined, brokeGen = -1;
/** The sky light's drawer on the card as it is now, or null (no card, lost, the programs would not build, or no float buffers). Never makes a card itself. */
export function gpuSkylight() {
  if (stand !== undefined) return stand;
  if (!gpuMade()) return null;
  const dev = gpuDevice();
  if (!dev || dev.lost || dev.gl.isContextLost() || brokeGen === dev.generation || !gpuFeatureOn('skylight')) return null;
  if (!current || current.gen !== dev.generation) {
    try { current = new GpuSkylight(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The sky light would not build here: the hulls are lit without it.', e); return null; }
  }
  return current.usable ? current : null;
}
/** For the tests: a stand-in, null for none, undefined for the real one again. */
export function setGpuSkylightForTest(s) { stand = s; }
onWarm((dev) => { try { current = new GpuSkylight(dev); } catch (e) { current = null; brokeGen = dev.generation; console.warn('The sky light would not build here: the hulls are lit without it.', e); throw e; } }, 'skylight');
