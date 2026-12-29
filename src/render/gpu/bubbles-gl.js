// The galaxy map's faction bubbles on the graphics card, drawn: the WebGL2 side of bubbles-pack.js / bubbles-glsl.js. One
// program, a handful of float textures (the spheres, walls, lists and tiles, uploaded afresh for each picture: the scene is
// binned on the processor each redraw) and the cloud volume as a 3D texture (uploaded once, trilinear, repeating), one
// triangle over the map's canvas (mapgl.js), cleared to transparent and drawn in the window only. The picture stays on that
// canvas for the map's context to drawImage; anything wrong on the way (no WebGL2, the card lost, a shader that won't
// build, an error) and nothing is drawn: the caller draws the same picture on the processor, and three failures in a row
// turn the card's bubbles off until a reload.
import { buildScene, nextStep, BUBBLE_MS, BUBBLE_HARD_MS, SMOOTH_REACH, bubbleSmooth } from '../bubbles3d.js';
import { cloudVolume, VOL } from '../bubbletex.js';
import { mapGl, mapGlSized } from './mapgl.js';
import { forgetGeoFrame } from './mapgeo-gl.js';
import { BUBBLES_VS, bubblesFragment, bubblesWorldFragment, BOX_FS, BIN_FS } from './bubbles-glsl.js';
import { packScene, frameUniforms, TILE, GPU_MAX, TEXW } from './bubbles-pack.js';
import { BubbleWorld, prewarmWorld } from './bubbles-world.js';

/** The shader's samplers and the texture units they're bound to. */
export const SAMPLERS = { uSph: 0, uWall: 1, uIdx: 2, uTile: 3, uFac: 4, uVol: 5, uReg: 6, uRTile: 7, uSdf: 8 };
/** The world scene's (stage 4) units: the tiled shader's, and the spheres' flags, the tiles' bits and the items' boxes. */
export const WORLD_SAMPLERS = { ...SAMPLERS, uFlag: 10, uBin: 11, uBox: 12 };
/**
 * Who bins the bubbles to the screen's tiles: 'card' (stage 4, docs/galaxy-map/gpu-stage4.md: the scene kept in the world from frame to
 * frame, bubbles-world.js, and binned by the card each frame, so a moving camera sends nothing up but uniforms) or 'processor' (stage 1's:
 * buildScene each picture, the whole scene sent up). The probe page and the tests can ask for either.
 */
let binning = 'card';
export function setBubbleBinning(how) { binning = how === 'processor' ? 'processor' : 'card'; }
export const bubbleBinning = () => binning;
/** What the last picture sent up (the card's binning: only what the world's update changed; the processor's: the whole scene), for the harness. */
export const bubbleUploads = { texels: 0, bytes: 0, calls: 0, worldMs: 0, builds: 0, updates: 0 };

function shader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the bubbles' shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}

/**
 * The kept picture laid on the canvas (premultiplied; at step 1 a texel for each pixel, at 2 and 3 scaled up bilinear, see below). The picture's texture holds the
 * window only, a texel for each uStep x uStep block of it from its top left corner (the processor's blocks: bubbles3d.js renderScene), so a
 * canvas pixel's place in the picture (uUi: its size in the UI's pixels) is divided by the step, and nothing is laid outside the window.
 */
const BLIT_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex; uniform vec2 uSize, uUi; uniform vec4 uView; uniform int uStep;
out vec4 o;
void main() {
  vec2 ui = gl_FragCoord.xy / uSize * uUi; // (the picture's pixel this one is in, as x from the left and y from the bottom)
  float x = ui.x, y = uUi.y - ui.y;
  if (x < uView.x || x >= uView.z || y < uView.y || y >= uView.w) { o = vec4(0.0); return; }
  ivec2 low = textureSize(uTex, 0);
  if (uStep == 1) { o = texelFetch(uTex, clamp(ivec2(int(floor(x - uView.x)), low.y - 1 - int(floor(y - uView.y))), ivec2(0), low - 1), 0); return; }
  // a coarse picture: the texels are the blocks' samples (at the blocks' middles), scaled up bilinear as the processor's upsample does (bubbles3d.js upsample):
  // the premultiplied colors weighted by their alpha, the silhouette where the bilinear coverage (the weight of the samples that have any alpha) passes a half,
  // the alpha there the covered samples' own, quantized to twentieths again after
  vec2 p = vec2((x - uView.x) / float(uStep) - 0.5, (y - uView.y) / float(uStep) - 0.5);
  vec2 f = fract(p);
  ivec2 i0 = ivec2(floor(p)), i1 = i0 + 1;
  i0 = clamp(i0, ivec2(0), low - 1); i1 = clamp(i1, ivec2(0), low - 1);
  vec4 s00 = texelFetch(uTex, ivec2(i0.x, low.y - 1 - i0.y), 0), s10 = texelFetch(uTex, ivec2(i1.x, low.y - 1 - i0.y), 0);
  vec4 s01 = texelFetch(uTex, ivec2(i0.x, low.y - 1 - i1.y), 0), s11 = texelFetch(uTex, ivec2(i1.x, low.y - 1 - i1.y), 0);
  float w00 = (1.0 - f.x) * (1.0 - f.y), w10 = f.x * (1.0 - f.y), w01 = (1.0 - f.x) * f.y, w11 = f.x * f.y;
  float cov = (s00.a > 0.0 ? w00 : 0.0) + (s10.a > 0.0 ? w10 : 0.0) + (s01.a > 0.0 ? w01 : 0.0) + (s11.a > 0.0 ? w11 : 0.0);
  if (cov < 0.5) { o = vec4(0.0); return; }
  vec4 sum = s00 * w00 + s10 * w10 + s01 * w01 + s11 * w11;
  float qa = floor(sum.a / cov * 20.0 + 0.5);
  if (qa < 1.0) { o = vec4(0.0); return; }
  float al = qa / 20.0;
  o = vec4(sum.rgb / sum.a * al, al);
}`;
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
    this.bu = { tex: gl.getUniformLocation(bp, 'uTex'), size: gl.getUniformLocation(bp, 'uSize'), ui: gl.getUniformLocation(bp, 'uUi'), view: gl.getUniformLocation(bp, 'uView'), step: gl.getUniformLocation(bp, 'uStep') };
    this.pic = { w: 1, h: 1, view: [0, 0, 1, 1], step: 1 }; // (what the kept picture is: the UI's size, the window, the ray step)
    this.timer = timerOf(gl); this.prime = new Set(); // (the card's clock where there is one; the programs drawn with once, whose first draw is not timed: the driver builds them then)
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
  /** The program for a smooth mode ('shade' or 'march', with '-array' after it for the hits kept in an array: setBubbleHits), built on first use: { p, u (its uniform locations) }. */
  program(mode) {
    const gl = this.gl;
    let r = this.progs[mode];
    if (r) return r;
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, BUBBLES_VS));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, bubblesFragment({ shade: !mode.startsWith('march'), hitsArray: mode.endsWith('-array') })));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the bubbles' shader: ${gl.getProgramInfoLog(p)}`);
    gl.useProgram(p);
    for (const [name, unit] of Object.entries(SAMPLERS)) gl.uniform1i(gl.getUniformLocation(p, name), unit);
    const u = {};
    for (const name of ['uF', 'uR', 'uU', 'uC', 'uFoc', 'uView', 'uLow', 'uStep', 'uTilePx', 'uCl0', 'uCl1', 'uAtlas', 'uK', 'uReach', 'uN']) u[name] = gl.getUniformLocation(p, name);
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
    const pc = this.pic;
    gl.uniform1i(this.bu.tex, BLIT_UNIT); gl.uniform2f(this.bu.size, cw, ch); gl.uniform2f(this.bu.ui, pc.w, pc.h); gl.uniform4fv(this.bu.view, pc.view); gl.uniform1i(this.bu.step, pc.step);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }
  /**
   * One picture: the packed scene P (bubbles-pack.js packScene) and its frame numbers U (frameUniforms) drawn on the picture's texture, the
   * window only, one texel for each step x step block of it (the ray step: 1 every pixel). Returns what the draw cost where it was timed
   * (the card's own time, a timer query's result, comes some pictures later: this.timer.take()), else null.
   */
  draw(P, U, step = 1) {
    const gl = this.gl, [W, H] = U.size, [x0, y0, x1, y1] = U.view, lw = Math.max(1, Math.ceil((x1 - x0) / step)), lh = Math.max(1, Math.ceil((y1 - y0) / step));
    this.ensureOut(lw, lh); this.drawn++; this.pic = { w: W, h: H, view: [x0, y0, x1, y1], step };
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    const mode = (P.shade || !P.k ? 'shade' : 'march') + (hitsArray ? '-array' : ''), { p: prog, u } = this.program(mode); // (the march's own code only where the smooth unions are marched: the hard union has no use for it either)
    gl.useProgram(prog);
    if (!this.uploadAtlas(P.atlas)) throw new Error('the bubbles\' filled regions are bigger than the card\'s 3D textures');
    const T = { uSph: P.spheres, uWall: P.walls, uIdx: P.idx, uTile: P.tiles, uFac: P.facs, uReg: P.regions, uRTile: P.rtiles };
    for (const name of Object.keys(T)) this.upload(name, T[name]);
    gl.uniform3f(u.uAtlas, P.atlas ? P.atlas.nx : 1, P.atlas ? P.atlas.ny : 1, P.atlas ? P.atlas.nz : 1);
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uVol); gl.bindTexture(gl.TEXTURE_3D, this.tex.uVol);
    gl.uniform1i(u.uN, P.n);
    gl.uniform3fv(u.uF, U.f); gl.uniform3fv(u.uR, U.r); gl.uniform3fv(u.uU, U.u); gl.uniform2fv(u.uC, U.c); gl.uniform1f(u.uFoc, U.foc);
    gl.uniform4fv(u.uView, U.view); gl.uniform2i(u.uLow, lw, lh); gl.uniform1i(u.uStep, step); gl.uniform1i(u.uTilePx, P.tile); gl.uniform3fv(u.uCl0, U.cl0); gl.uniform3fv(u.uCl1, U.cl1);
    gl.uniform1f(u.uK, U.k || 0); gl.uniform1f(u.uReach, U.reach || 0);
    gl.viewport(0, 0, lw, lh);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(this.vao);
    // (the first draw with a program is not timed: it is when the driver builds it)
    const first = !this.prime.has(mode); this.prime.add(mode);
    const q = first ? null : this.timer.begin();
    gl.drawArrays(gl.TRIANGLES, 0, 3); // (every texel of the texture is written, a transparent one where no bubble is: no clear)
    if (q) this.timer.end(q, step);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return !first;
  }
  // ───────── stage 4: the world scene, binned by the card ─────────
  /** The world scene's ray program for a smooth mode ('shade-world', 'march-world'), and the box and bin programs: built on first use. */
  worldProgram(mode) {
    const gl = this.gl;
    let r = this.progs[`${mode}-world`];
    if (r) return r;
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, BUBBLES_VS));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, bubblesWorldFragment({ shade: !mode.startsWith('march'), hitsArray: mode.endsWith('-array') })));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the bubbles' world shader: ${gl.getProgramInfoLog(p)}`);
    gl.useProgram(p);
    for (const [name, unit] of Object.entries(WORLD_SAMPLERS)) gl.uniform1i(gl.getUniformLocation(p, name), unit);
    const u = {};
    for (const name of ['uF', 'uR', 'uU', 'uC', 'uFoc', 'uView', 'uLow', 'uStep', 'uTilePx', 'uCl0', 'uCl1', 'uAtlas', 'uK', 'uReach', 'uN', 'uBinO', 'uBinN', 'uGrid', 'uE']) u[name] = gl.getUniformLocation(p, name);
    r = this.progs[`${mode}-world`] = { p, u };
    return r;
  }
  auxProgram(name, fs, uniforms) {
    const gl = this.gl;
    let r = this.progs[name];
    if (r) return r;
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, BUBBLES_VS));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the bubbles' ${name} pass: ${gl.getProgramInfoLog(p)}`);
    gl.useProgram(p);
    for (const [sn, unit] of Object.entries(WORLD_SAMPLERS)) gl.uniform1i(gl.getUniformLocation(p, sn), unit);
    const u = {};
    for (const n of uniforms) u[n] = gl.getUniformLocation(p, n);
    r = this.progs[name] = { p, u };
    return r;
  }
  /** An unsigned integer texture (RGBA32UI, nearest) of at least w x h as a framebuffer's color: the box and bin passes' targets. */
  uintTarget(key, w, h) {
    const gl = this.gl;
    let t = this[key];
    if (!t) t = this[key] = { tex: gl.createTexture(), fbo: gl.createFramebuffer(), w: 0, h: 0 };
    if (t.w < w || t.h < h) {
      gl.deleteTexture(t.tex); t.tex = gl.createTexture();
      t.w = Math.max(w, t.w); t.h = Math.max(h, Math.ceil(t.h * 1.25), h);
      gl.activeTexture(gl.TEXTURE0 + (key === 'boxT' ? WORLD_SAMPLERS.uBox : WORLD_SAMPLERS.uBin));
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, t.w, t.h);
      for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, val);
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== 0x8CD5 && !gl.isContextLost()) // (FRAMEBUFFER_COMPLETE)
        throw new Error('the bubbles\' binning target is not complete');
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    return t;
  }
  /**
   * The world's textures up, only what changed since the last picture (bubbles-world.js WorldTex.takeRects: whole where a copy was made or grew
   * or most of it changed, else a few rectangles round its runs of texels). Counts what went up in bubbleUploads.
   */
  uploadWorld(world) {
    const gl = this.gl, ws = this.wstore || (this.wstore = {});
    let texels = 0, calls = 0, bytes = 0;
    for (const [name, T] of Object.entries(world.tex)) {
      const unit = WORLD_SAMPLERS[name], one = T.ch === 1;
      gl.activeTexture(gl.TEXTURE0 + unit);
      let st = ws[name];
      const fresh = !st || st.rows !== T.rows || st.world !== world;
      if (fresh) {
        if (st) gl.deleteTexture(st.tex);
        st = ws[name] = { tex: gl.createTexture(), rows: T.rows, world };
        gl.bindTexture(gl.TEXTURE_2D, st.tex);
        gl.texStorage2D(gl.TEXTURE_2D, 1, one ? gl.R32F : gl.RGBA32F, TEXW, T.rows);
        for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, val);
      } else gl.bindTexture(gl.TEXTURE_2D, st.tex);
      const up = T.takeRects(); // (a few rectangles a texture, not a call for every run of texels written: WorldTex.takeRects)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      if (fresh || up.full) { gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, TEXW, T.rows, one ? gl.RED : gl.RGBA, gl.FLOAT, T.data); texels += TEXW * T.rows; calls++; bytes += T.data.byteLength; continue; }
      for (const [x, y, w, h] of up.rects) {
        const a = y * TEXW + x, n = h > 1 ? TEXW * h : w; // (a band of whole rows, or a span of one)
        gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, w, h, one ? gl.RED : gl.RGBA, gl.FLOAT, T.data.subarray(a * T.ch, (a + n) * T.ch));
        texels += n; calls++; bytes += n * T.ch * 4;
      }
    }
    Object.assign(bubbleUploads, { texels, calls, bytes });
  }
  /**
   * One picture of the world scene: its changes up, then three passes on the card: the items' screen boxes, each tile's bit masks, and the
   * rays (the window only, one texel for each step x step block of it). U: frameUniforms' numbers and uE (the eye relative to the world's
   * origin). Returns whether the ray pass was timed (as draw()).
   */
  drawWorld(world, P, U, step = 1) {
    const gl = this.gl, [W, H] = U.size, [x0, y0, x1, y1] = U.view, lw = Math.max(1, Math.ceil((x1 - x0) / step)), lh = Math.max(1, Math.ceil((y1 - y0) / step));
    this.uploadWorld(world);
    if (!this.uploadAtlas(P.atlas)) throw new Error('the bubbles\' filled regions are bigger than the card\'s 3D textures');
    const cap = world.cap, nr = world.nr, nw = P.noWalls ? 0 : world.walls, gw = Math.max(1, Math.ceil((x1 - x0) / TILE)), gh = Math.max(1, Math.ceil((y1 - y0) / TILE));
    const blendBins = U.k > 0 && !P.shade;
    const sT = Math.ceil(cap / 128), gT = blendBins ? sT : 0, wT = Math.ceil(nw / 128), rT = Math.ceil(nr / 128), binO = [0, sT, sT + gT, sT + gT + wT], binN = [sT, gT, wT, rT], binW = Math.max(1, sT + gT + wT + rT);
    this.lastBins = { binO, binN, gw, gh, binW, cap, nw, nr };
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.SCISSOR_TEST);
    gl.bindVertexArray(this.vao);
    // 1. the boxes
    const nBox = 2 * cap + nr, boxRows = Math.max(1, Math.ceil(nBox / TEXW)), bt = this.uintTarget('boxT', TEXW, boxRows);
    const bx = this.auxProgram('box', BOX_FS, ['uE', 'uF', 'uR', 'uU', 'uC', 'uFoc', 'uK', 'uReach', 'uView', 'uCap', 'uNR']);
    gl.bindFramebuffer(gl.FRAMEBUFFER, bt.fbo); gl.viewport(0, 0, TEXW, boxRows); gl.useProgram(bx.p);
    gl.uniform3fv(bx.u.uE, U.e); gl.uniform3fv(bx.u.uF, U.f); gl.uniform3fv(bx.u.uR, U.r); gl.uniform3fv(bx.u.uU, U.u); gl.uniform2fv(bx.u.uC, U.c); gl.uniform1f(bx.u.uFoc, U.foc);
    gl.uniform1f(bx.u.uK, U.k || 0); gl.uniform1f(bx.u.uReach, U.reach || 0); gl.uniform4fv(bx.u.uView, U.view); gl.uniform1i(bx.u.uCap, cap); gl.uniform1i(bx.u.uNR, nr);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // 2. the tiles' bits
    const tiles = gw * gh, nt = this.uintTarget('binT', binW, tiles);
    const bn = this.auxProgram('bin', BIN_FS, ['uView', 'uTilePx', 'uGW', 'uCap', 'uNW', 'uNR', 'uShade', 'uK', 'uBinO']);
    gl.activeTexture(gl.TEXTURE0 + WORLD_SAMPLERS.uBox); gl.bindTexture(gl.TEXTURE_2D, bt.tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, nt.fbo); gl.viewport(0, 0, binW, tiles); gl.useProgram(bn.p);
    gl.uniform4fv(bn.u.uView, U.view); gl.uniform1f(bn.u.uTilePx, TILE); gl.uniform1i(bn.u.uGW, gw); gl.uniform1i(bn.u.uCap, cap); gl.uniform1i(bn.u.uNW, nw); gl.uniform1i(bn.u.uNR, nr);
    gl.uniform1i(bn.u.uShade, P.shade ? 1 : 0); gl.uniform1f(bn.u.uK, U.k || 0); gl.uniform4iv(bn.u.uBinO, binO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // 3. the rays
    this.ensureOut(lw, lh); this.drawn++; this.pic = { w: W, h: H, view: [x0, y0, x1, y1], step };
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    const mode = (P.shade || !U.k ? 'shade' : 'march') + (hitsArray ? '-array' : ''), { p: prog, u } = this.worldProgram(mode);
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0 + WORLD_SAMPLERS.uBin); gl.bindTexture(gl.TEXTURE_2D, nt.tex);
    gl.activeTexture(gl.TEXTURE0 + WORLD_SAMPLERS.uSdf); gl.bindTexture(gl.TEXTURE_3D, this.tex.uSdf);
    gl.activeTexture(gl.TEXTURE0 + WORLD_SAMPLERS.uVol); gl.bindTexture(gl.TEXTURE_3D, this.tex.uVol);
    gl.uniform3f(u.uAtlas, P.atlas ? P.atlas.nx : 1, P.atlas ? P.atlas.ny : 1, P.atlas ? P.atlas.nz : 1);
    gl.uniform1i(u.uN, cap); gl.uniform3fv(u.uE, U.e); gl.uniform4iv(u.uBinO, binO); gl.uniform4iv(u.uBinN, binN); gl.uniform2i(u.uGrid, gw, gh);
    gl.uniform3fv(u.uF, U.f); gl.uniform3fv(u.uR, U.r); gl.uniform3fv(u.uU, U.u); gl.uniform2fv(u.uC, U.c); gl.uniform1f(u.uFoc, U.foc);
    gl.uniform4fv(u.uView, U.view); gl.uniform2i(u.uLow, lw, lh); gl.uniform1i(u.uStep, step); gl.uniform1i(u.uTilePx, TILE); gl.uniform3fv(u.uCl0, U.cl0); gl.uniform3fv(u.uCl1, U.cl1);
    gl.uniform1f(u.uK, U.k || 0); gl.uniform1f(u.uReach, U.reach || 0);
    gl.viewport(0, 0, lw, lh);
    const key = `${mode}-world`, first = !this.prime.has(key); this.prime.add(key);
    const q = first ? null : this.timer.begin();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (q) this.timer.end(q, step);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return !first;
  }
  /** The last picture's tile bits read back (the tests' and the harness's check against the processor's lists; never in a frame): { w, h, data: Uint32Array }. */
  readBins(which = 'binT') {
    const gl = this.gl, t = this[which];
    if (!t) return null;
    const out = new Uint32Array(t.w * t.h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    try { gl.readPixels(0, 0, t.w, t.h, gl.RGBA_INTEGER, gl.UNSIGNED_INT, out); } finally { gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
    return { w: t.w, h: t.h, data: out };
  }
  /** Waits for the card with a 1-pixel read of the picture's texture: the time (ms) from t0 to the card being done. */
  syncMs(t0) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    try { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.px || (this.px = new Uint8Array(4))); } finally { gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
    return performance.now() - t0;
  }
}

/**
 * The card's own clock for the picture's draw call, where the card has one (EXT_disjoint_timer_query_webgl2): begin() / end(q, step) bracket the
 * draw (step: what it was drawn at), take() returns the results that have come in since, [{ ms, step }], none
 * that a disjoint event spoiled. A result is read only when it is ready, never waited for; at most MAXQ are kept (the oldest let go).
 */
const MAXQ = 6;
let timerOn = true, hitsArray = false;
/** How the shader keeps the hits of a pixel: 'registers' (the default: no array indexed by a variable) or 'array' (the probe page times both: dev/map-gpu-probe.html). The program for the other way is built when it is first drawn with. */
export function setBubbleHits(how) { hitsArray = how === 'array'; }
/** Whether the picture's draw is timed with a timer query where the card has them (the probe page turns it off to time the passes itself: only one query can be open at a time). */
export function setBubbleTimer(on) { timerOn = !!on; }
function timerOf(gl) {
  let ext = null;
  try { ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); } catch { ext = null; }
  const pending = [];
  return {
    get available() { return !!ext && timerOn; },
    begin() {
      if (!ext || !timerOn) return null;
      try {
        const q = gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
        return q;
      } catch { return null; }
    },
    end(q, step) {
      try { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push({ q, step }); while (pending.length > MAXQ) gl.deleteQuery(pending.shift().q); } catch { /* another query was open: this draw is not timed */ }
    },
    take() {
      const out = [];
      if (!ext) return out;
      let disjoint = false;
      try { disjoint = !!gl.getParameter(ext.GPU_DISJOINT_EXT); } catch { disjoint = true; }
      while (pending.length) {
        const e = pending[0];
        let ready = false;
        try { ready = !!gl.getQueryParameter(e.q, gl.QUERY_RESULT_AVAILABLE); } catch { ready = false; }
        if (!ready) break;
        pending.shift();
        try { if (!disjoint) out.push({ ms: Number(gl.getQueryParameter(e.q, gl.QUERY_RESULT)) / 1e6, step: e.step }); gl.deleteQuery(e.q); } catch { /* lost */ }
      }
      return out;
    },
  };
}

// The ray step, as the processor's (bubbles3d.js nextStep, panels.js bubStep): 1, 2 or 3, coarser when a picture cost more than the budget,
// finer again when the finer one would fit well inside it. What it costs here is the card's own time: the timer query's result where the
// card has one (it comes a picture or two late, and only counts if it was for the step now in use), else a 1-pixel read now and then
// (a wait for the card: never every picture, SYNC_EVERY pictures and SYNC_MS apart at the least, the first draw of a program never).
/** The loading screen's warm-up (src/render/warm-list.js): the bubbles' card made, with both its programs ('shade' and 'march') and its cloud volume, kept as the map keeps them. False where there is none. */
export function prewarmBubbles() {
  if (off || standIn !== undefined) return false;
  const m = mapGl();
  if (!m || m.lost || m.gl.isContextLost()) return false;
  if (!inst || inst.gen !== m.generation) inst = new GpuBubbles(m);
  inst.program('march');
  return true;
}
export const SYNC_EVERY = 8, SYNC_MS = 400;
const stepState = { step: 1, source: 'none', ms: 0, draws: 0, lastSync: -1e9, sinceSync: 0 };
/**
 * In the map's one frame (stage 3) nothing is read back, so a card with no clock moves the step by the frames themselves: the time between
 * one moving picture and the next (the browser lets a frame go only when the card is done with the last), eased, against the 60 fps the
 * map is budgeted for (FRAME_PERIOD). Frames dropping (the eased gap past FRAME_SLOW periods, under about 37 fps): a step coarser. Frames
 * on time (under FRAME_FAST periods) for a while: a step finer, but only after a hold that doubles each time a finer step had to be given
 * back soon after (so it does not see-saw). A gap past FRAME_IDLE ms is the map standing still, not a slow frame: it starts the count again.
 */
export const FRAME_PERIOD = 1000 / 60, FRAME_SLOW = 1.6, FRAME_FAST = 1.15, FRAME_IDLE = 250, FRAME_HOLD_MS = 1500, FRAME_JUDGE = 4;
const frameState = { last: -1, ema: 0, period: FRAME_PERIOD, holdUntil: 0, backoff: 0, finerAt: -1e9 };
/** One moving picture of the one frame at time `now` (ms), the step it was drawn at: the next step by the frames' pace (see FRAME_SLOW). Returns the step. */
export function noteMapFrame(now, step = stepState.step) {
  const f = frameState, gap = f.last < 0 ? Infinity : now - f.last;
  f.last = now;
  if (!(gap < FRAME_IDLE)) { f.ema = 0; f.n = 0; return stepState.step; }
  f.ema = f.ema ? f.ema * 0.75 + gap * 0.25 : gap; f.n = (f.n || 0) + 1;
  if (step !== stepState.step || f.n < FRAME_JUDGE) return stepState.step; // (a few frames at a step before it is judged)
  if (f.ema > f.period * FRAME_SLOW && stepState.step < 3) {
    if (now - f.finerAt < FRAME_HOLD_MS * 2) f.backoff = Math.min(4, f.backoff + 1); // (the finer step it just tried was too dear)
    stepState.step++; stepState.source = 'frames'; f.ema = 0; f.n = 0; f.holdUntil = now + FRAME_HOLD_MS * 2 ** f.backoff;
  } else if (f.ema < f.period * FRAME_FAST && stepState.step > 1 && now >= f.holdUntil) {
    stepState.step--; stepState.source = 'frames'; f.ema = 0; f.n = 0; f.finerAt = now; f.holdUntil = now + FRAME_HOLD_MS;
  }
  return stepState.step;
}
/** The ray step the card is at now and what last moved it: { step, source ('timer', 'sync' or 'none'), ms (the last time taken, at its step), draws, timer (the card has a clock) }. */
export const gpuStepState = () => ({ ...stepState, timer: !!(inst && inst.timer.available) });
/** Takes a measured time (ms) of a picture drawn at step `at`: the next picture's step follows the processor's rule. */
export function noteBubbleMs(at, ms, source = 'timer') {
  stepState.ms = ms; stepState.source = source;
  if (at === stepState.step) stepState.step = nextStep(at, ms, BUBBLE_MS, BUBBLE_HARD_MS);
}

let inst = null, failures = 0, off = false, standIn, warmAsked = false;
/** fn run when the page is idle (requestIdleCallback, within 2 s), else soon after this frame. */
const whenIdle = (fn) => { if (typeof requestIdleCallback === 'function') requestIdleCallback(() => fn(), { timeout: 2000 }); else if (typeof setTimeout === 'function') setTimeout(fn, 50); };
/** A stand-in for the card (the tests'): { render(...) -> { canvas, n, walls } | null }, or undefined to use the real one. */
export function setGpuBubblesForTest(s) { standIn = s; }

/** Whether the card's world has newcomers it has not placed yet (bubbles-world.js ADD_MAX a frame): the map draws its bubbles again till it has none. */
export const bubblesPending = () => !!(inst && inst.world && inst.world.pending);
/** The card's bubbles' instance (the harness's: its world and readBins), or null. */
export const gpuBubblesInst = () => inst;
/** Whether the card's bubbles can be tried at all (no WebGL2, or three failures in a row, and they can't). */
export const gpuBubblesOff = () => off;
/** Forget the failures (a reload does; the tests). */
export function resetGpuBubbles() { inst = null; failures = 0; off = false; Object.assign(stepState, { step: 1, source: 'none', ms: 0, draws: 0, lastSync: -1e9, sinceSync: 0 }); Object.assign(frameState, { last: -1, ema: 0, period: FRAME_PERIOD, holdUntil: 0, backoff: 0, finerAt: -1e9 }); }

/**
 * The map's bubbles drawn on the card: spheres (galview.js bubbleSpheres' list, [{ pos, r, fi }]), cols (each faction's
 * [r, g, b]), cam, size { w, h }, view { x0, y0, x1, y1 }, t (seconds), opts.max (spheres, the nearest; GPU_MAX), opts.fill (bubblefill.js's result for these spheres), opts.smoothMode ('shade': the blended normals on the hard spheres, as the processor's default; 'march' or none: the smooth unions marched exactly), opts.step (a ray step to hold, 1 to 3: else the card's own, which follows what the pictures cost: gpuStepState), opts.noWalls (the probe page's), opts.finish (wait for the card: for timing). Returns
 * { canvas (the map's card's, size.w x size.h, transparent where no bubble), n (spheres drawn), walls, step (the ray step it was drawn at: opts.step, or the card's own), ms (the binning and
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
    // the ray step: forced (a still shot, the harness), else the card's own, moved by what the pictures cost (above)
    const forced = opts.step === 1 || opts.step === 2 || opts.step === 3 ? opts.step : 0, step = forced || stepState.step;
    for (const r of inst.timer.take()) noteBubbleMs(r.step, r.ms, 'timer'); // (the timer queries that came in since: for the step in use only)
    let sc, timed, tDraw;
    const gl = m.gl;
    if (binning === 'card') { // (stage 4: the world scene updated with what changed, binned by the card)
      const kS = opts.smooth != null ? Math.max(0, +opts.smooth || 0) : bubbleSmooth(), shade = kS > 0 && opts.smoothMode === 'shade', fill = opts.fill && opts.fill.regions && opts.fill.regions.length ? opts.fill : null;
      const W = inst.world || (inst.world = new BubbleWorld()), tw = performance.now();
      W.sync(spheres, opts.facs || cols.map((c) => c.join()), cols, fill, { kS, shade, C: cam.C, setSig: opts.setSig || '' });
      if (!warmAsked) { warmAsked = true; whenIdle(prewarmWorld); } // (the world's panning code run once while the processor is idle, not in the first panning frames: bubbles-world.js prewarmWorld)
      Object.assign(bubbleUploads, { worldMs: performance.now() - tw, builds: W.stats.builds, updates: W.stats.updates });
      sc = { n: W.n, nw: W.walls, cam, view, size, kS, reach: SMOOTH_REACH * kS };
      const frame = { ...frameUniforms(sc, t), e: W.eye(cam.C) };
      const P = { shade, noWalls: !!opts.noWalls, atlas: fill ? { key: fill.sig, nx: fill.atlas.nx, ny: fill.atlas.ny, nz: fill.atlas.nz, data: fill.atlas.data } : null };
      tDraw = performance.now(); timed = inst.drawWorld(W, P, frame, step);
    } else {
      sc = buildScene(spheres, cols, cam, size, view, { cell: TILE, max: opts.max || GPU_MAX, fill: opts.fill, smooth: opts.smooth, smoothMode: opts.smoothMode });
      if (opts.noWalls) sc.wStart.fill(0); // (for the probe page: no tile has a wall)
      const packed = packScene(sc), frame = frameUniforms(sc, t);
      tDraw = performance.now(); timed = inst.draw(packed, frame, step);
    }
    stepState.draws++;
    // (in the map's one frame, opts.layer, nothing is ever read back (stage 3, docs/galaxy-map/gpu-stage3.md): with no clock the frames' own pace moves the step, noteMapFrame)
    if (opts.layer && !inst.timer.available && !forced) noteMapFrame(typeof performance !== 'undefined' ? performance.now() : 0, step);
    if (!opts.layer && !inst.timer.available && timed && !forced && ++stepState.sinceSync >= SYNC_EVERY && performance.now() - stepState.lastSync >= SYNC_MS) { // (no clock: the draw waited for, now and then)
      stepState.sinceSync = 0;
      const ms = inst.syncMs(tDraw);
      stepState.lastSync = performance.now(); noteBubbleMs(step, ms, 'sync');
    }
    if (opts.finish) gl.finish(); // (for timing: wait for the card; the harness reads a pixel back after the frame)
    if (m.gl.isContextLost()) return null;
    failures = 0;
    const g = inst, out = { n: sc.n, walls: sc.nw, step, ms: typeof performance !== 'undefined' ? performance.now() - t0 : 0, layer: { inst: g, gen: m.generation } };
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
