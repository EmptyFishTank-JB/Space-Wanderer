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
import { BUBBLES_VS, BUBBLES_FS } from './bubbles-glsl.js';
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

export class GpuBubbles {
  /** On the map's card (mapgl.js): its program and textures. Throws where they can't be made. */
  constructor(m) {
    const gl = (this.gl = m.gl);
    this.m = m; this.gen = m.generation;
    const p = (this.prog = gl.createProgram());
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, BUBBLES_VS));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, BUBBLES_FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the bubbles' shader: ${gl.getProgramInfoLog(p)}`);
    gl.useProgram(p);
    for (const [name, unit] of Object.entries(SAMPLERS)) gl.uniform1i(gl.getUniformLocation(p, name), unit);
    this.u = {};
    for (const name of ['uF', 'uR', 'uU', 'uC', 'uFoc', 'uView', 'uH', 'uTilePx', 'uCl0', 'uCl1', 'uAtlas', 'uK', 'uReach']) this.u[name] = gl.getUniformLocation(p, name);
    this.vao = gl.createVertexArray();
    this.tex = {};
    for (const name of ['uSph', 'uWall', 'uIdx', 'uTile', 'uFac', 'uReg', 'uRTile']) { this.tex[name] = gl.createTexture(); }
    this.tex.uSdf = gl.createTexture(); this.sdfKey = null; this.sdfMax = gl.getParameter(gl.MAX_3D_TEXTURE_SIZE);
    // the cloud volume: VOL^3 bytes, x fastest, trilinear and repeating (bubbles3d.js cloudAt's own lerp)
    const v = (this.tex.uVol = gl.createTexture());
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uVol);
    gl.bindTexture(gl.TEXTURE_3D, v);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, VOL, VOL, VOL, 0, gl.RED, gl.UNSIGNED_BYTE, cloudVolume());
    for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT], [gl.TEXTURE_WRAP_R, gl.REPEAT]]) gl.texParameteri(gl.TEXTURE_3D, k, val);
  }
  /** A packed float texture (bubbles-pack.js: { w, h, ch, data }) up on its unit, nearest, clamped. */
  upload(name, T) {
    const gl = this.gl, unit = SAMPLERS[name], one = T.ch === 1;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, this.tex[name]);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, one ? gl.R32F : gl.RGBA32F, T.w, T.h, 0, one ? gl.RED : gl.RGBA, gl.FLOAT, T.data);
    for (const [k, val] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, val);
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
  /** One picture: the packed scene P (bubbles-pack.js packScene) and its frame numbers U (frameUniforms) drawn on the canvas, the window only. */
  draw(P, U) {
    const gl = this.gl, [W, H] = U.size, [x0, y0, x1, y1] = U.view;
    gl.useProgram(this.prog);
    if (!this.uploadAtlas(P.atlas)) throw new Error('the bubbles\' filled regions are bigger than the card\'s 3D textures');
    const T = { uSph: P.spheres, uWall: P.walls, uIdx: P.idx, uTile: P.tiles, uFac: P.facs, uReg: P.regions, uRTile: P.rtiles };
    for (const name of Object.keys(T)) this.upload(name, T[name]);
    gl.uniform3f(this.u.uAtlas, P.atlas ? P.atlas.nx : 1, P.atlas ? P.atlas.ny : 1, P.atlas ? P.atlas.nz : 1);
    gl.activeTexture(gl.TEXTURE0 + SAMPLERS.uVol); gl.bindTexture(gl.TEXTURE_3D, this.tex.uVol);
    const u = this.u;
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
  }
}

const SYNC = new Uint8Array(4);
let inst = null, failures = 0, off = false, standIn;
/** A stand-in for the card (the tests'): { render(...) -> { canvas, n, walls } | null }, or undefined to use the real one. */
export function setGpuBubblesForTest(s) { standIn = s; }

/** Whether the card's bubbles can be tried at all (no WebGL2, or three failures in a row, and they can't). */
export const gpuBubblesOff = () => off;
/** Forget the failures (a reload does; the tests). */
export function resetGpuBubbles() { inst = null; failures = 0; off = false; }

/**
 * The map's bubbles drawn on the card: spheres (galview.js bubbleSpheres' list, [{ pos, r, fi }]), cols (each faction's
 * [r, g, b]), cam, size { w, h }, view { x0, y0, x1, y1 }, t (seconds), opts.max (spheres, the nearest; GPU_MAX), opts.fill (bubblefill.js's result for these spheres), opts.finish (wait for the card: for timing). Returns
 * { canvas (the map's card's, size.w x size.h, transparent where no bubble), n (spheres drawn), walls, ms (the binning and
 * the draw call: the card's own time isn't known until it's read back) } or null where it can't be drawn (the caller
 * draws it on the processor).
 */
export function renderBubblesGpu(spheres, cols, cam, size, view, t, opts = {}) {
  if (standIn !== undefined) return standIn ? standIn.render(spheres, cols, cam, size, view, t, opts) : null;
  if (off) return null;
  const m = mapGlSized(size.w, size.h);
  if (!m) return null;
  try {
    if (!inst || inst.gen !== m.generation) inst = new GpuBubbles(m);
    const at = opts.fill && opts.fill.regions && opts.fill.regions.length ? opts.fill.atlas : null;
    if (at && (at.nx > inst.sdfMax || at.ny > inst.sdfMax || at.nz > inst.sdfMax)) return null; // (the filled regions' atlas is bigger than this card's 3D textures: the processor draws it, and the card is not counted as failing)
    const t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    const sc = buildScene(spheres, cols, cam, size, view, { cell: TILE, max: opts.max || GPU_MAX, fill: opts.fill, smooth: opts.smooth });
    inst.draw(packScene(sc), frameUniforms(sc, t));
    if (opts.finish) { m.gl.finish(); m.gl.readPixels(0, 0, 1, 1, m.gl.RGBA, m.gl.UNSIGNED_BYTE, SYNC); } // (for timing: wait for the card: a pixel read back is the sure wait)
    if (m.gl.isContextLost()) return null;
    failures = 0;
    return { canvas: m.canvas, n: sc.n, walls: sc.nw, ms: typeof performance !== 'undefined' ? performance.now() - t0 : 0 };
  } catch (e) {
    if (m.gl.isContextLost()) return null; // (lost mid-draw: the processor draws, the card is rebuilt when it comes back)
    inst = null;
    if (++failures >= 3) { off = true; console.warn('The GPU bubbles failed three times in a row: the processor draws them until a reload.', e); }
    return null;
  }
}
