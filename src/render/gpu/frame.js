// The GPU frame: the picture's color and depth as the graphics card holds them, one object every card pass draws into
// instead of each reading its own box back. It is made for a picture's size (taken from the raster, never 320 x 180: the
// game will offer more) and keeps two slots, each a color texture and a depth texture, and one hardware depth buffer
// for passes that sort their own triangles (the models').
//
// THE COLOR (two modes, colorModeFor). 'ldr' is an RGBA8 slot: the frame as it has always been. 'hdr' is an RGBA16F slot
// (docs/float-frame/README.md): the same gamma 2.2 encoding, but values above 1 stay (light brighter than white: a lamp, a
// glare's core, glows laid on glows) until the end, where the tone pass (post-gl.js boundary) takes the picture down to an
// RGBA8 frame, so only one rounding to 8 bits happens. The processor's picture still goes up and comes back as bytes: up
// through a staging RGBA8 texture and one copy (WebGL2 cannot upload bytes into a float texture), down by a float read
// rounded here (anything above white is clipped there, as a byte frame would have clipped it).
//
// THE DEPTH ENCODING (one, for every pass). The raster's depth is 1/z in meters as a float32, 0 meaning infinitely far.
// The frame holds it as
//   'float'  an R32F texture, where the card can render to float textures (EXT_color_buffer_float: every desktop card, most
//            phones). A pass reads and writes the float itself; uploading is the raster's Float32Array as it lies.
//   'bytes'  an RGBA8 texture holding the float32's four bytes (the fallback, for a card with no float targets). A pass
//            unpacks them with uintBitsToFloat and packs them with floatBitsToUint: bit for bit the same float.
// Both hold exactly the processor's float32, so they match it exactly (a depth is never rounded on the way); the choice is
// only what the card can render to. 'float' is preferred because it saves each pass the unpacking, halves nothing but costs
// nothing, and uploads with no conversion. The shaders take their reads and writes from zGlsl(mode) (one snippet, spliced in
// where a shader has the placeholder Z_PLACEHOLDER), so no pass knows which it has.
//
// A pass reads the newest slot (`read`) and draws into the other (`write`), then `commit`s: the written slot is the newest.
// Where the pixels live is tracked ('cpu': the raster holds the newest, 'gpu': the card does), so
//   - `upload(R)` sends the raster up only if the processor has drawn since (a chain of card passes sends once);
//   - `toCpu(R)` brings the frame back into the raster (the readback), and only when something on the processor needs it;
//   - a pass that follows another with nothing drawn on the processor between needs neither.
// In `deferred` mode (the one-frame renderer, src/flight/render-post.js) nothing comes back until the processor wants it;
// otherwise (the passes' own use, the parity page, the tests) each pass ends by bringing its box back as it always did.
//
// Counts, for the benchmark: uploads and readbacks (each a trip across, whatever its number of textures), readPixels calls,
// draw passes, and captures (a readback somebody asked for: a screenshot, the parity page; never part of a frame's own
// work). resetCounts at a frame's start. A WebGL2 card; importable in Node, nothing runs on load.

import { stripGlsl } from './glsl-strip.js';
import { glError } from './gl-check.js';
import { quiet } from './readback-watch.js';
import { copierOf, bytesFromFloat } from './frame-hdr.js';
import { ENGINE, scissorEpoch } from './state-cache.js';

/** The texture units a pass can leave to the frame's own binding (the models' pass uses them as its base). */
export const FRAME_UNITS = { z: 4 };
/** The texture unit the raster's upload goes through (a high one: no pass keeps a table there). */
export const UPLOAD_UNIT = 31;
export { colorModeFor, probeHdr, bytesFromFloat } from './frame-hdr.js';
/** What a shader holds a place for the depth snippet with. */
export const Z_PLACEHOLDER = '/*Z_GLSL*/';

/**
 * The depth snippet for a mode: zDecode(texel) (a texel of the depth texture, to the 1/z float) and zEncode(z) (what to write
 * to the depth attachment). GLSL ES 3.00.
 */
export function zGlsl(mode) {
  if (mode === 'float') {
    return `float zDecode(vec4 t) { return t.r; }
vec4 zEncode(float z) { return vec4(z, 0.0, 0.0, 1.0); }`;
  }
  return `float zDecode(vec4 t) { uvec4 b = uvec4(t * 255.0 + 0.5); return uintBitsToFloat(b.x | (b.y << 8u) | (b.z << 16u) | (b.w << 24u)); }
vec4 zEncode(float z) { uint u = floatBitsToUint(z); return vec4(float(u & 255u), float((u >> 8u) & 255u), float((u >> 16u) & 255u), float(u >> 24u)) / 255.0; }`;
}
/**
 * Loops the compiler cannot unroll (a fragment shader's `for (int i = a; i < N; i++)` becomes `i < N + uNoUnroll`, the uniform never set, so always 0). On Windows ANGLE turns GLSL into HLSL
 * and Microsoft's FXC unrolls a loop with a constant count, and unrolls the ones inside it: the cloud march (steps x light taps x genera), the sea's 7 x 7 wave grid and 120-step march
 * come out as hundreds of thousands of instructions and take minutes to build (the freeze on switching RENDERER to GPU). With a count it can't see, FXC keeps the loop as a loop. The result
 * is the same (the bound is the same), no loop has a texture() with an implicit derivative in it (tests/gpu-shader-build.test.mjs checks), and ?unroll=1 gives the sources as written (a comparison).
 */
export const NO_UNROLL_UNIFORM = 'uniform highp int uNoUnroll;';
const LOOP_RE = /for\s*\(\s*int\s+(\w+)\s*=\s*([^;{}]+?);\s*\1\s*(<=|<)\s*([^;{}&|?!=<>]+?)\s*;/g;
// (a down-count, `for (int i = A; i >= B; i--)`: its bound lowered by the same 0)
const DOWN_RE = /for\s*\(\s*int\s+(\w+)\s*=\s*([^;{}]+?);\s*\1\s*(>=|>)\s*([^;{}&|?!=<>]+?)\s*;(\s*(?:\1\s*--|--\s*\1)\s*\))/g;
/**
 * Which loops noUnroll hides, by the card's backend (setLoopRule, from the real renderer's name when the context is made; docs/engine/d3d-shaders.md):
 *   'd3d'  Direct3D (ANGLE's D3D11 and D3D9 backends, Chrome's and Electron's default on Windows), and a card whose name is not known: every counted loop, vertex shaders and down-counts too,
 *          since FXC writes out every loop whose count it can see (the near sea's vertex shader had a 7 x 7 shore search and 16-train loops);
 *   'gl'   every other backend (OpenGL, Vulkan, Metal, SwiftShader): a fragment shader's up-counting loops only, as before the Direct3D work. Their compilers unroll well and fast, and a vertex
 *          loop they can unroll draws faster (the sea's vertex shader: about half a millisecond a frame on an RTX 3060 Ti, by the OpenGL backend).
 */
let loopRule = 'd3d';
export const loopRuleOf = (renderer) => (!renderer || /Direct3D|\bD3D(9|1[01])/i.test(String(renderer)) ? 'd3d' : 'gl');
export function setLoopRule(renderer) { const q = typeof location !== 'undefined' && /[?&]looprule=(d3d|gl|none)\b/.exec(location.search || ''), r = q ? q[1] : loopRuleOf(renderer); // (?looprule=d3d|gl|none: that one, whatever the card; none hides no loop, for comparing frame times on a card that unrolls well)
   if (r !== loopRule) { loopRule = r; leanCache.clear(); } return loopRule; }
export const loopRuleNow = () => loopRule;
export function noUnroll(src, rule = loopRule) {
  if (src.includes(NO_UNROLL_UNIFORM)) return src; // (never twice)
  if (rule === 'none') return src;
  if (rule !== 'd3d' && /\bgl_Position\b/.test(src)) return src; // (a vertex shader's loops: left to a compiler that unrolls them well)
  let n = 0;
  let out = src.replace(LOOP_RE, (m, v, a, op, b) => { n++; return `for (int ${v} = ${a}; ${v} ${op} (${b}) + uNoUnroll;`; });
  if (rule === 'd3d') out = out.replace(DOWN_RE, (m, v, a, op, b, inc) => { n++; return `for (int ${v} = ${a}; ${v} ${op} (${b}) - uNoUnroll;${inc}`; });
  if (!n) return src;
  const at = src.indexOf('\n', src.indexOf('#version'));
  return at < 0 ? src : out.slice(0, at + 1) + NO_UNROLL_UNIFORM + '\n' + out.slice(at + 1);
}
const UNROLL_ASKED = () => typeof location !== 'undefined' && /[?&]unroll=1\b/.test(location.search || '');
/** A shader's source with the depth snippet put where it has the placeholder (and its loops made un-unrollable: noUnroll). */
export const withZ = (src, mode) => { const z = src.split(Z_PLACEHOLDER).join(zGlsl(mode)); return UNROLL_ASKED() ? z : noUnroll(z); };
/**
 * withZ for a shader made of a big shared library (the sea's): the depth snippet put in, then the comments and every function, const and uniform main() does not reach taken out (glsl-strip.js: a program
 * is built from the part it uses, not the library's 80,000 characters), then the loops made un-unrollable. Cached by source and mode: the cut is done once. ?strip=0 gives withZ's (a comparison).
 */
const leanCache = new Map();
export function withZLean(src, mode, keep = []) {
  if (typeof location !== 'undefined' && /[?&]strip=0\b/.test(location.search || '')) return withZ(src, mode);
  const key = loopRule + mode + '\u0001' + src;
  let out = leanCache.get(key);
  if (out === undefined) {
    const z = stripGlsl(src.split(Z_PLACEHOLDER).join(zGlsl(mode)), keep);
    out = UNROLL_ASKED() ? z : noUnroll(z);
    leanCache.set(key, out);
  }
  return out;
}

/** The mode a card takes: 'float' where it renders to float textures and the page address doesn't ask for 'bytes' (?gpuz=bytes, a test). */
export function zModeFor(gl, search = '') {
  let ask = null;
  try { ask = new URLSearchParams(search || '').get('gpuz'); } catch { /* no address */ }
  if (ask === 'bytes') return 'bytes';
  let ext = null;
  try { ext = gl.getExtension('EXT_color_buffer_float'); } catch { ext = null; }
  return ext ? 'float' : 'bytes';
}

export class GpuFrame {
  /** gl: the WebGL2 context (context.js gpuDevice's); mode: 'float' or 'bytes' (zModeFor's); colorMode: 'hdr' (RGBA16F slots) or 'ldr' (RGBA8). */
  constructor(gl, mode = 'bytes', colorMode = 'ldr') {
    this.gl = gl;
    this.mode = mode;
    this.colorMode = mode === 'float' ? colorMode : 'ldr';
    this.stage = null; // (hdr: the RGBA8 texture the processor's bytes go up into)
    this.w = 0; this.h = 0;
    this.slots = null; this.depth = null;
    this._cur = 0; // the slot with the newest pixels (cur)
    this.dirty = 'all'; // where the other slot differs from the newest: null (nowhere), a box [x0, y0, x1, y1] inclusive, or 'all' (the copy in begin: only this, ENGINE.boxes)
    this.passBox = null; this.passEpoch = null; // (the box the pass in progress drew in, and the scissor epoch it began at: commit tells by it whether the pass stayed inside)
    this.where = 'cpu'; // who holds the newest pixels: the raster ('cpu') or the card ('gpu')
    this.deferred = false; // true: nothing is read back until the processor needs it (a frame's whole chain)
    this.hwValid = false; // the hardware depth buffer matches the newest pixels' depth
    this.poisoned = false; // the card was lost under a frame: its pixels are gone, the frame is drawn again on the processor
    this.counts = { uploads: 0, readbacks: 0, readPixels: 0, passes: 0, px: 0, captures: 0 };
    this.buf = null; this.bound = null;
  }
  /** The slot with the newest pixels. Set from outside (a pass that drew a slot of its own and made it the newest: walk-card.js, post-gl.js): the other slot is then taken to differ everywhere. */
  get cur() { return this._cur; }
  set cur(v) { if (v !== this._cur) this.dirty = 'all'; this._cur = v; }
  /** A box added to where the slots differ (null: nowhere so far; 'all' stays 'all'). */
  stain(box) {
    const d = this.dirty;
    if (d === 'all' || !box) { if (!box) this.dirty = 'all'; return; }
    if (box[0] <= 0 && box[1] <= 0 && box[2] >= this.w - 1 && box[3] >= this.h - 1) { this.dirty = 'all'; return; }
    this.dirty = d ? [Math.min(d[0], box[0]), Math.min(d[1], box[1]), Math.max(d[2], box[2]), Math.max(d[3], box[3])] : box.slice();
  }
  /** The slot's textures and framebuffer: color, depth (in the mode's format), the hardware depth bits. */
  static slot(gl, w, h, depthRb, mode, colorMode = 'ldr') {
    // (made on a unit of its own, and let go of there: a texture left bound where a pass keeps its tables would be both read and drawn into)
    gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT);
    const tex = (fmt) => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, fmt, w, h);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      return t;
    };
    const s = { color: tex(colorMode === 'hdr' ? gl.RGBA16F : gl.RGBA8), z: tex(mode === 'float' ? gl.R32F : gl.RGBA8), fb: gl.createFramebuffer() };
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, s.color, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, s.z, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('the GPU frame\'s framebuffer is incomplete');
    return s;
  }
  /** Made (again) for a w x h picture, the old one's textures let go. The pixels are then the raster's. */
  size(w, h) {
    if (this.w === w && this.h === h && this.slots) return;
    const gl = this.gl;
    this.release();
    this.depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT32F, w, h);
    this.slots = [GpuFrame.slot(gl, w, h, this.depth, this.mode, this.colorMode), GpuFrame.slot(gl, w, h, this.depth, this.mode, this.colorMode)];
    if (this.colorMode === 'hdr') {
      gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT);
      this.stage = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.stage);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.w = w; this.h = h; this._cur = 0; this.dirty = 'all'; this.where = 'cpu'; this.hwValid = false;
    this.buf = { c: new Uint8Array(w * h * 4), f: this.colorMode === 'hdr' ? new Float32Array(w * h * 4) : null, z: this.mode === 'float' ? new Float32Array(w * h * 4) : new Uint8Array(w * h * 4) };
  }
  release() {
    const gl = this.gl;
    if (this.slots) for (const s of this.slots) { gl.deleteTexture(s.color); gl.deleteTexture(s.z); gl.deleteFramebuffer(s.fb); }
    if (this.depth) gl.deleteRenderbuffer(this.depth);
    if (this.stage) gl.deleteTexture(this.stage);
    if (this.pack) { gl.deleteTexture(this.pack.tex); gl.deleteFramebuffer(this.pack.fb); this.pack = null; } // (the packed passes' target: frame-pack.js)
    this.stage = null; this.slots = null; this.depth = null; this.w = 0; this.h = 0;
  }
  /**
   * A picture the processor drew is being sent to the card (the raster, a layer of it, a canvas of the picture's size): counted apart from the records that go up with `uploads`
   * (tools/golden-run.mjs fails a step where a frame sends one). what: which, kept by name.
   */
  picture(what) { this.pictures = (this.pictures || 0) + 1; (this.pictureNames || (this.pictureNames = new Set())).add(what); }
  resetCounts() { this.pictureNames = null; this.pictures = 0; for (const k of Object.keys(this.counts)) this.counts[k] = 0; }
  /** The textures holding the newest pixels (a pass samples these). */
  read() { return this.slots[this.cur]; }
  /** The slot a pass draws into (its framebuffer), the other. */
  write() { return this.slots[1 - this.cur]; }
  /**
   * The raster up to the newest slot, if the processor holds the newest pixels; does nothing where the card does. box
   * (x0, y0, x1, y1 inclusive) sends only that part (the passes' own use: the part they read); omitted, all of it (a chain
   * of passes sends the whole raster once, for the next to find it there). Rows are W apart in the raster's buffers.
   */
  upload(R, box = null) {
    if (this.where === 'gpu') return false;
    const gl = this.gl, [x0, y0, x1, y1] = box || [0, 0, this.w - 1, this.h - 1], w = x1 - x0 + 1, h = y1 - y0 + 1, W = this.w, at = y0 * W + x0, s = this.read();
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, W);
    gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT);
    gl.bindTexture(gl.TEXTURE_2D, this.stage || s.color);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(R.buf), at * 4);
    gl.bindTexture(gl.TEXTURE_2D, s.z);
    if (this.mode === 'float') gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, gl.RED, gl.FLOAT, R.depth, at);
    else gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(R.depth.buffer, R.depth.byteOffset, R.depth.byteLength), at * 4);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    if (this.stage) this.stageInto(s, [x0, y0, w, h]);
    this.stain([x0, y0, x1, y1]); // (the newest slot changed there: the other differs)
    this.counts.uploads++; this.counts.px += w * h; this.picture('raster');
    this.where = 'gpu'; this.hwValid = false;
    return true;
  }
  /**
   * The staged bytes copied into a float slot's color, over a box. A pass may call upload (through begin) with its own state already set (program, vertex array,
   * blending): all that this touches is kept and put back.
   */
  stageInto(s, [x, y, w, h]) {
    const gl = this.gl, k = copierOf(gl, this.gen || 0);
    if (!k) throw new Error('the frame\'s upload shader would not build');
    const was = {
      program: gl.getParameter(gl.CURRENT_PROGRAM), vao: gl.getParameter(gl.VERTEX_ARRAY_BINDING), unit: gl.getParameter(gl.ACTIVE_TEXTURE),
      draw: gl.getParameter(gl.DRAW_FRAMEBUFFER_BINDING), read: gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), view: gl.getParameter(gl.VIEWPORT), box: gl.getParameter(gl.SCISSOR_BOX),
      mask: gl.getParameter(gl.COLOR_WRITEMASK), on: [gl.SCISSOR_TEST, gl.DEPTH_TEST, gl.BLEND, gl.CULL_FACE].map((c) => [c, gl.isEnabled(c)]),
    };
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.fb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]);
    for (const [c] of was.on) gl.disable(c);
    gl.enable(gl.SCISSOR_TEST); gl.scissor(x, y, w, h);
    gl.viewport(0, 0, this.w, this.h);
    gl.colorMask(true, true, true, true);
    gl.useProgram(k.p); gl.uniform1i(k.loc, UPLOAD_UNIT); gl.bindVertexArray(k.vao);
    gl.activeTexture(gl.TEXTURE0 + UPLOAD_UNIT); gl.bindTexture(gl.TEXTURE_2D, this.stage);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, was.draw || null); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, was.read || null);
    gl.useProgram(was.program || null); gl.bindVertexArray(was.vao || null); gl.activeTexture(was.unit || gl.TEXTURE0);
    if (was.view) gl.viewport(was.view[0], was.view[1], was.view[2], was.view[3]);
    if (was.box) gl.scissor(was.box[0], was.box[1], was.box[2], was.box[3]);
    if (was.mask) gl.colorMask(was.mask[0], was.mask[1], was.mask[2], was.mask[3]);
    for (const [c, on] of was.on) if (on) gl.enable(c); else gl.disable(c);
  }
  /**
   * A pass begins on a box: the raster up first if the processor drew since, the newest slot's pixels (all of them: a chain of
   * passes on different boxes must carry the rest along) copied into the slot it draws into on the card, the hardware depth
   * buffer cleared on the box, the write framebuffer bound with the scissor on the box. units { c, z }: the texture units the
   * pass's shader reads the newest color and depth from (bound here); omitted, the depth on FRAME_UNITS.z only.
   */
  begin(box, units = null, R = null, full = false) {
    if (R) this.upload(R, this.deferred ? null : box);
    const gl = this.gl, [x0, y0, x1, y1] = box, a = this.read(), b = this.write();
    gl.disable(gl.SCISSOR_TEST);
    // (full: the pass writes every pixel of the picture itself, color and depth: the post passes' own use, which leaves out the copy and the hardware depth clear)
    // (boxes: in a frame's chain the write slot is made equal to the newest only where they differ, what the passes since drew; the whole picture otherwise, as it always was)
    if (this.passBox) this.dirty = 'all'; // (a pass began and never committed: what it drew in the write slot is unknown)
    const boxes = this.deferred && ENGINE.boxes && scissorEpoch(gl) !== null, d = this.dirty;
    if (!full && !(boxes && d === null)) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, a.fb);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, b.fb);
      // (the whole picture, not the box: the pass writes only its box, and what's outside it is in the slot it will become)
      const bx = boxes && d !== 'all' ? [d[0], d[1], d[2] + 1, d[3] + 1] : this.deferred ? [0, 0, this.w, this.h] : [x0, y0, x1 + 1, y1 + 1];
      for (const k of [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]) {
        gl.readBuffer(k);
        gl.drawBuffers(k === gl.COLOR_ATTACHMENT0 ? [k, gl.NONE] : [gl.NONE, k]);
        gl.blitFramebuffer(bx[0], bx[1], bx[2], bx[3], bx[0], bx[1], bx[2], bx[3], gl.COLOR_BUFFER_BIT, gl.NEAREST);
      }
      gl.readBuffer(gl.COLOR_ATTACHMENT0);
    }
    // (now the two slots are the same, except: a full pass copies nothing, a pass outside a chain only its box)
    this.dirty = full || !this.deferred ? 'all' : null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    this.bound = units;
    if (units) {
      if (units.c != null) { gl.activeTexture(gl.TEXTURE0 + units.c); gl.bindTexture(gl.TEXTURE_2D, a.color); }
      if (units.z != null) { gl.activeTexture(gl.TEXTURE0 + units.z); gl.bindTexture(gl.TEXTURE_2D, a.z); }
    }
    gl.viewport(0, 0, this.w, this.h);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    this.passBox = [x0, y0, x1, y1]; this.passEpoch = scissorEpoch(gl);
    if (!full) {
      gl.depthMask(true);
      gl.clearDepth(0);
      gl.clear(gl.DEPTH_BUFFER_BIT);
    }
    this.counts.passes++;
  }
  /** The pass is done: what it drew into is the newest. */
  commit() {
    // (the units the pass read the frame from are let go: the next pass writes into this slot, and a unit still holding it would be a loop)
    const gl = this.gl, u = this.bound;
    if (u) for (const k of [u.c, u.z]) if (k != null) { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, null); }
    this.bound = null;
    // (the slot drawn is the newest: the other differs where the pass drew, its box if the scissor was left on it the whole pass, else anywhere)
    const e = scissorEpoch(gl), box = this.passBox, wasDirty = this.dirty;
    this._cur = 1 - this._cur;
    this.dirty = wasDirty === 'all' || e === null || e !== this.passEpoch || !box ? 'all' : box;
    this.passBox = null; this.passEpoch = null;
    this.where = 'gpu'; this.hwValid = false;
    this.gl.disable(this.gl.SCISSOR_TEST);
  }
  /**
   * A pass ends: in deferred mode, nothing (the pixels stay on the card); otherwise its box comes back into the raster, as
   * every pass has always done. Returns false where the card was lost on the way.
   */
  end(R, box) {
    if (this.deferred) return !this.gl.isContextLost();
    return this.toCpu(R, box);
  }
  /**
   * The newest pixels (all of them, or a box) back into the raster, colors and depths, one trip: into buffers of its own
   * first, and the raster written only once nothing went wrong (the card lost on the way, or an error: false, the raster as
   * it was). Afterward the raster holds the newest. Does nothing where it already does. `captured`: counted as a capture.
   */
  toCpu(R, box = null, captured = false) {
    if (this.where !== 'gpu') return true;
    const gl = this.gl, [x0, y0, x1, y1] = box || [0, 0, this.w - 1, this.h - 1], w = x1 - x0 + 1, h = y1 - y0 + 1, W = this.w, at = y0 * W + x0, s = this.read(), T = this.buf;
    gl.pixelStorei(gl.PACK_ROW_LENGTH, W);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.fb);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    // (counted here, below, as the frame's own trip: left out of the readback watch's strays)
    quiet(() => {
      if (T.f) gl.readPixels(x0, y0, w, h, gl.RGBA, gl.FLOAT, T.f, at * 4); // (a float slot: read as floats, rounded below)
      else gl.readPixels(x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, T.c, at * 4);
      gl.readBuffer(gl.COLOR_ATTACHMENT1);
      if (this.mode === 'float') gl.readPixels(x0, y0, w, h, gl.RGBA, gl.FLOAT, T.z, at * 4);
      else gl.readPixels(x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, T.z, at * 4);
    });
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.pixelStorei(gl.PACK_ROW_LENGTH, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (gl.isContextLost()) { this.poisoned = true; return false; }
    const err = glError(this, gl, `${this.w}x${this.h}`);
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} reading the GPU frame back`);
    const C = new Uint8Array(R.buf);
    for (let y = y0; y <= y1; y++) {
      const a = (y * W + x0) * 4, b = a + w * 4;
      if (T.f) bytesFromFloat(T.f, T.c, a, b);
      C.set(T.c.subarray(a, b), a);
      if (this.mode === 'float') for (let k = y * W + x0, e = k + w; k < e; k++) R.depth[k] = T.z[k * 4];
      else new Uint8Array(R.depth.buffer, R.depth.byteOffset, R.depth.byteLength).set(T.z.subarray(a, b), a);
    }
    if (captured) this.counts.captures++; else this.counts.readbacks++;
    this.counts.readPixels += 2; this.counts.px += w * h;
    this.where = 'cpu'; // (the raster is the newest again: the next pass sends it up afresh)
    return true;
  }
  /** The processor is about to draw into the raster: whatever the card holds is brought back first, and the raster is the newest. */
  needCpu(R) {
    if (this.where === 'gpu') { if (!this.toCpu(R)) return false; }
    this.where = 'cpu';
    return true;
  }
  /**
   * A pass failed on the card: the newest pixels that did get committed back into the raster (the pass drew into the other
   * slot, so they're whole), so the processor draws the step. A lost card has nothing to give: the frame is poisoned and
   * drawn again on the processor. Returns whether the raster now holds the picture so far.
   */
  recover(R) {
    const gl = this.gl;
    this.dirty = 'all'; this.passBox = null;
    if (gl.isContextLost()) { this.poisoned = true; return false; }
    try {
      gl.disable(gl.SCISSOR_TEST);
      // (not deferred: the card's frame only ever held the passes' own boxes, and the raster has all it needs: it's the processor's again)
      if (!this.deferred) { this.where = 'cpu'; return true; }
      return this.needCpu(R);
    } catch { this.poisoned = true; return false; }
  }
  /**
   * The newest color as RGBA8 bytes, rows top to bottom, for a screenshot or the parity page: a readback somebody asked
   * for (counted as a capture, not a frame's trip). Null where the card holds nothing or is lost.
   */
  capture() {
    if (!this.slots || this.gl.isContextLost()) return null;
    const gl = this.gl, s = this.read(), W = this.w, H = this.h, out = new Uint8Array(W * H * 4); // (framebuffer row j is the raster's row j: nothing to flip)
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.fb);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    quiet(() => { // (a capture, counted below: not the frame's)
      if (this.colorMode === 'hdr') { const f = new Float32Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.FLOAT, f); bytesFromFloat(f, out, 0, out.length); }
      else gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, out);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.counts.captures++; this.counts.readPixels++;
    return out;
  }
}

const frames = new WeakMap();
/** The shared frame's color mode changed (the comparison tool's own use: tools/float-frame-shots.mjs): made again in the new mode at its next asking. */
export function setColorMode(dev, mode) {
  dev.colorMode = mode;
  const f = frames.get(dev);
  if (f) { f.release(); frames.delete(dev); }
}
/**
 * The device's one shared frame (every pass draws into it): made the first time it's asked for, with the device's depth mode,
 * and made again once the card comes back after a loss.
 */
export function frameOf(dev) {
  if (lent && lent.dev === dev && lent.F.gen === dev.generation) return lent.F; // (a frame lent for a second view, withFrame)
  let f = frames.get(dev);
  if (!f || f.gen !== dev.generation) {
    f = new GpuFrame(dev.gl, dev.zMode || 'bytes', dev.colorMode || 'ldr');
    f.gen = dev.generation;
    frames.set(dev, f);
  }
  return f;
}
let lent = null;
/**
 * fn run with F in place of the device's shared frame: every pass that asks frameOf(dev) draws into F (its own size and color mode, its textures its own), so a second view (the
 * Beetle's aft camera, src/flight/card-feed.js) is drawn by the same passes without touching the main frame's pixels. F.gen must be the device's generation (else the shared frame).
 */
export function withFrame(dev, F, fn) {
  const was = lent;
  lent = { dev, F };
  try { return fn(); } finally { lent = was; }
}
