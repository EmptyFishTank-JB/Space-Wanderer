// The galaxy map's faction bubbles on the graphics card, drawn: the WebGL2 side of bubbles-pack.js / bubbles-glsl.js. One
// program, a handful of float textures (the spheres, walls, lists and tiles, uploaded afresh for each picture: the scene is
// binned on the processor each redraw) and the cloud volume as a 3D texture (uploaded once, trilinear, repeating), one
// triangle over the map's canvas (mapgl.js), cleared to transparent and drawn in the window only. The picture stays on that
// canvas for the map's context to drawImage; anything wrong on the way (no WebGL2, the card lost, a shader that won't
// build, an error) and nothing is drawn: the caller draws the same picture on the processor, and three failures in a row
// turn the card's bubbles off until a reload.
import { buildScene } from '../bubbles3d.js';
import { cloudVolume, VOL } from '../bubbletex.js';
import { mapGl, mapGlSized } from './mapgl.js';
import { forgetGeoFrame } from './mapgeo-gl.js';
import { BUBBLES_VS, BUBBLES_FS, BUBBLES_FS_SHADE } from './bubbles-glsl.js';
import { packScene, frameUniforms, TILE, GPU_MAX } from './bubbles-pack.js';

/** The shader's samplers and the texture units they're bound to. */
export const SAMPLERS = { uSph: 0, uWall: 1, uIdx: 2, uTile: 3, uFac: 4, uVol: 5, uReg: 6, uRTile: 7, uSdf: 8 };

function shader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the bubbles' shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}

/** The kept picture laid on the canvas (premultiplied, nearest: the picture's pixels scaled up whole). */
const BLIT_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform vec2 uSize;
out vec4 o;
void main() { o = texelFetch(uTex, ivec2(floor(gl_FragCoord.xy / uSize * vec2(textureSize(uTex, 0)))), 0); }`;
const BLIT_UNIT = 9;

export class GpuBubbles {
  /** On the map's card (mapgl.js): its program and textures. Throws where they can't be made. */
  constructor(m) {
    const gl = (this.gl = m.gl);
    this.m = m; this.gen = m.generation;
    this.progs = {}; // (the programs, each built when first drawn with: 'shade' (no march in it) and 'march'; program(mode))
    this.program('shade');
    this.vao = gl.createVertexArray();
    // the picture is drawn to a texture of its own (its size: the map's UI units), kept between frames, and laid on the map's
    // canvas (the device's pixels, nearest, as the 2D canvas scales it) wherever the layer order puts it: one blit a frame
    this.drawn = 0; this.fbo = gl.createFramebuffer(); this.out = gl.createTexture(); this.outW = 0; this.outH = 0;
    const bp = (this.blitProg = gl.createProgram());
    gl.attachShader(bp, shader(gl, gl.VERTEX_SHADER, BUBBLES_VS));
    gl.attachShader(bp, shader(gl, gl.FRAGMENT_SHADER, BLIT_FS));
    gl.linkProgram(bp);
    if (!gl.getProgramParameter(bp, gl.LINK_STATUS)) throw new Error(`the bubbles' blit: ${gl.getProgramInfoLog(bp)}`);
    this.bu = { tex: gl.getUniformLocation(bp, 'uTex'), size: gl.getUniformLocation(bp, 'uSize') };
    this.tex = {}; this.store = {}; // (the packed textures, made by upload() when first sent, and what each was made as)
    this.tex.uSdf = gl.createTexture(); this.sdfKey = null; this.sdfMax = gl.getParameter(gl.MAX_3D_TEXTURE_SIZE);
    // the cloud volume: VOL^3 bytes, x fastest, trilinear and repeating (bubbles3d.js cloudAt's own lerp)
    const v = (this.tex.uVol = gl.createTexture());
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uVol);
    gl.bindTexture(gl.TEXTURE_3D, v);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, VOL, VOL, VOL, 0, gl.RED, gl.UNSIGNED_BYTE, cloudVolume());
    for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT], [gl.TEXTURE_WRAP_R, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_3D, k, val);
  }
  /** The program for a smooth mode ('shade' or 'march'), built on first use: { p, u (its uniform locations) }. */
  program(mode) {
    const gl = this.gl;
    let r = this.progs[mode];
    if (r) return r;
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, BUBBLES_VS));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, mode === 'march' ? BUBBLES_FS : BUBBLES_FS_SHADE));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the bubbles' shader: ${gl.getProgramInfoLog(p)}`);
    gl.useProgram(p);
    for (const [name, unit] of Object.entries(SAMPLERS)) gl.uniform1i(gl.getUniformLocation(p, name), unit);
    const u = {};
    for (const name of ['uF', 'uR', 'uU', 'uC', 'uFoc', 'uView', 'uH', 'uTilePx', 'uCl0', 'uCl1', 'uAtlas', 'uK', 'uReach', 'uN']) u[name] = gl.getUniformLocation(p, name);
    r = this.progs[mode] = { p, u };
    return r;
  }
  /**
   * A packed float texture (bubbles-pack.js: { w, h, ch, data }) up on its unit, nearest, clamped. The texture's storage is made once
   * and kept (immutable, the rows it was made with or more: the shader reads whole texels by their place, so rows past the packed
   * ones are never looked at), and each picture's rows are written into it (texSubImage2D): a new storage only where the picture
   * has more rows than any before it (grown by half again), not the whole texture made afresh, parameters set again, every frame.
   */
  upload(name, T) {
    const gl = this.gl, unit = SAMPLERS[name], one = T.ch === 1;
    gl.activeTexture(gl.TEXTURE0 + unit);
    let st = this.store[name];
    if (!st || st.w !== T.w || st.h < T.h || st.ch !== T.ch) {
      if (st) gl.deleteTexture(this.tex[name]);
      const h = st && st.w === T.w && st.ch === T.ch ? Math.max(T.h, Math.ceil(st.h * 1.5)) : T.h;
      this.tex[name] = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.tex[name]);
      gl.texStorage2D(gl.TEXTURE_2D, 1, one ? gl.R32F : gl.RGBA32F, T.w, h);
      for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, val);
      st = this.store[name] = { w: T.w, h, ch: T.ch };
    } else gl.bindTexture(gl.TEXTURE_2D, this.tex[name]);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, T.w, T.h, one ? gl.RED : gl.RGBA, gl.FLOAT, T.data);
  }
  /** The filled regions' atlas (bubblefill.js: RG8, trilinear, clamped) up on its unit, once for each fill; a one-texel stand-in where there is none. Returns false where the card's 3D textures are too small for it. */
  uploadAtlas(at) {
    const gl = this.gl, key = at ? at.key : '-';
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uSdf);
    gl.bindTexture(gl.TEXTURE_3D, this.tex.uSdf);
    if (this.sdfKey === key) return true;
    if (at && (at.nx > this.sdfMax || at.ny > this.sdfMax || at.nz > this.sdfMax)) return false;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RG8, at ? at.nx : 1, at ? at.ny : 1, at ? at.nz : 1, 0, gl.RG, gl.UNSIGNED_BYTE, at ? at.data : new Uint8Array([255, 255]));
    for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, val);
    this.sdfKey = key;
    return true;
  }
  /** The picture's texture sized w x h, as the framebuffer's color. */
  ensureOut(w, h) {
    const gl = this.gl;
    if (this.outW === w && this.outH === h) return;
    gl.activeTexture(gl.TEXTURE0 + BLIT_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, this.out);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, val);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.out, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.outW = w; this.outH = h;
  }
  /** The kept picture over what is on the canvas (cw x ch device pixels): one draw call. clear: the canvas cleared first (the picture alone). */
  blit(cw, ch, clear = false) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cw, ch);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST);
    if (clear) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
    gl.useProgram(this.blitProg);
    gl.activeTexture(gl.TEXTURE0 + BLIT_UNIT); gl.bindTexture(gl.TEXTURE_2D, this.out);
    gl.uniform1i(this.bu.tex, BLIT_UNIT); gl.uniform2f(this.bu.size, cw, ch);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }
  /** One picture: the packed scene P (bubbles-pack.js packScene) and its frame numbers U (frameUniforms) drawn on the picture's texture, the window only. */
  draw(P, U) {
    const gl = this.gl, [W, H] = U.size, [x0, y0, x1, y1] = U.view;
    this.ensureOut(W, H); this.drawn++;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    const { p: prog, u } = this.program(P.shade || !P.k ? 'shade' : 'march'); // (the march's own code only where the smooth unions are marched: the hard union has no use for it either)
    gl.useProgram(prog);
    if (!this.uploadAtlas(P.atlas)) throw new Error('the bubbles\' filled regions are bigger than the card\'s 3D textures');
    const T = { uSph: P.spheres, uWall: P.walls, uIdx: P.idx, uTile: P.tiles, uFac: P.facs, uReg: P.regions, uRTile: P.rtiles };
    for (const name of Object.keys(T)) this.upload(name, T[name]);
    gl.uniform3f(u.uAtlas, P.atlas ? P.atlas.nx : 1, P.atlas ? P.atlas.ny : 1, P.atlas ? P.atlas.nz : 1);
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uVol); gl.bindTexture(gl.TEXTURE_3D, this.tex.uVol);
    gl.uniform1i(u.uN, P.n);
    gl.uniform3fv(u.uF, U.f); gl.uniform3fv(u.uR, U.r); gl.uniform3fv(u.uU, U.u); gl.uniform2fv(u.uC, U.c); gl.uniform1f(u.uFoc, U.foc);
    gl.uniform4fv(u.uView, U.view); gl.uniform1f(u.uH, H); gl.uniform1i(u.uTilePx, P.tile); gl.uniform3fv(u.uCl0, U.cl0); gl.uniform3fv(u.uCl1, U.cl1);
    gl.uniform1f(u.uK, U.k || 0); gl.uniform1f(u.uReach, U.reach || 0);
    gl.viewport(0, 0, W, H);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(Math.max(0, x0), Math.max(0, H - y1), Math.max(0, x1 - x0), Math.max(0, y1 - y0)); // (GL's rows count from the bottom)
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
}

let inst = null, failures = 0, off = false, standIn;
/** A stand-in for the card (the tests'): { render(...) -> { canvas, n, walls } | null }, or undefined to use the real one. */
export function setGpuBubblesForTest(s) { standIn = s; }

/** Whether the card's bubbles can be tried at all (no WebGL2, or three failures in a row, and they can't). */
export const gpuBubblesOff = () => off;
/** Forget the failures (a reload does; the tests). */
export function resetGpuBubbles() { inst = null; failures = 0; off = false; }

/**
 * The map's bubbles drawn on the card: spheres (galview.js bubbleSpheres' list, [{ pos, r, fi }]), cols (each faction's
 * [r, g, b]), cam, size { w, h }, view { x0, y0, x1, y1 }, t (seconds), opts.max (spheres, the nearest; GPU_MAX), opts.fill (bubblefill.js's result for these spheres), opts.smoothMode ('shade': the blended normals on the hard spheres, as the processor's default; 'march' or none: the smooth unions marched exactly), opts.finish (wait for the card: for timing). Returns
 * { canvas (the map's card's, size.w x size.h, transparent where no bubble), n (spheres drawn), walls, ms (the binning and
 * the draw call: the card's own time isn't known until it's read back) } or null where it can't be drawn (the caller
 * draws it on the processor).
 */
export function renderBubblesGpu(spheres, cols, cam, size, view, t, opts = {}) {
  if (standIn !== undefined) return standIn ? standIn.render(spheres, cols, cam, size, view, t, opts) : null;
  if (off) return null;
  // opts.layer: the picture is for the map's one frame (mapgeo-gl.js), laid on the canvas by whoever has it (the canvas is that frame's size, not this one's);
  // else it is put on the canvas, sized to the picture's, for a drawImage (the way it has always been used)
  const m = opts.layer ? mapGl() : mapGlSized(size.w, size.h);
  if (!m || m.lost || m.gl.isContextLost()) return null;
  try {
    if (!inst || inst.gen !== m.generation) inst = new GpuBubbles(m);
    const at = opts.fill && opts.fill.regions && opts.fill.regions.length ? opts.fill.atlas : null;
    if (at && (at.nx > inst.sdfMax || at.ny > inst.sdfMax || at.nz > inst.sdfMax)) return null; // (the filled regions' atlas is bigger than this card's 3D textures: the processor draws it, and the card is not counted as failing)
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const sc = buildScene(spheres, cols, cam, size, view, { cell: TILE, max: opts.max || GPU_MAX, fill: opts.fill, smooth: opts.smooth, smoothMode: opts.smoothMode });
    inst.draw(packScene(sc), frameUniforms(sc, t));
    if (opts.finish) m.gl.finish(); // (for timing: wait for the card; the harness reads a pixel back after the frame)
    if (m.gl.isContextLost()) return null;
    failures = 0;
    const g = inst, out = { n: sc.n, walls: sc.nw, ms: typeof performance !== 'undefined' ? performance.now() - t0 : 0, layer: { inst: g, gen: m.generation } };
    // .canvas: the picture on the map's canvas alone (one blit), made when asked for: the layer's users never ask
    Object.defineProperty(out, 'canvas', { enumerable: true, get() { const mm = mapGl(); if (!mm || mm.lost || g.gen !== mm.generation) return null; if (mm.canvas.width !== size.w || mm.canvas.height !== size.h) { mm.canvas.width = size.w; mm.canvas.height = size.h; } forgetGeoFrame(); g.blit(size.w, size.h, true); return mm.canvas; } });
    return out;
  } catch (e) {
    if (m.gl.isContextLost()) return null; // (lost mid-draw: the processor draws, the card is rebuilt when it comes back)
    inst = null;
    if (++failures >= 3) { off = true; console.warn('The GPU bubbles failed three times in a row: the processor draws them until a reload.', e); }
    return null;
  }
}
