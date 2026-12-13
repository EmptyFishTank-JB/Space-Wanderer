// The GPU frame: the picture's color and depth as the graphics card holds them, one object every card pass can draw into
// instead of each reading its own box back. It is made for a picture's size (taken from the raster, never 320 x 180: the
// game will offer more) and keeps two slots, each a color texture (RGBA8) and a depth texture (the raster's own float,
// 1/z in meters, its four bytes held as RGBA8, so the card needs no float targets), and one hardware depth buffer for
// passes that sort their own triangles (the models').
//
// A pass reads the newest slot (`read`: its textures) and draws into the other (`write`: its framebuffer, color 0 and
// depth bits 1), then `commit`s: the written slot is the newest. Where the pixels live is tracked ('cpu': the raster
// holds the newest, 'gpu': the card does), so
//   - `upload(R, box)` sends the raster's box up only if the processor has drawn since (a chain of card passes sends once);
//   - `download(R, box)` brings the box back into the raster, and the raster is then the newest again;
//   - a pass that follows another with nothing drawn on the processor between needs neither.
// That is what stage 5 builds on (post effects and the final picture on the card, with no readback at all): the passes
// chain through commit, and the last one is presented from `read` instead of downloaded. Today the models' pass is the
// one on it (src/flight/gpu-models-draw.js): the worlds' and the black hole's passes keep their own targets and read
// back each its own box, and moving them here is a matter of reading `read()` where they read their base textures and
// drawing into `write()` where they draw into theirs.
//
// Counts, for the benchmark: how many uploads and readbacks (each a trip across, whatever its number of textures) and
// readPixels calls a frame made (resetCounts at its start). A WebGL2 card; importable in Node, nothing runs on load.

/** The texture units a pass can leave to the frame's own binding (the models' pass uses them as its base). */
export const FRAME_UNITS = { z: 4 };

export class GpuFrame {
  /** gl: the WebGL2 context (context.js gpuDevice's). */
  constructor(gl) {
    this.gl = gl;
    this.w = 0; this.h = 0;
    this.slots = null; this.depth = null;
    this.cur = 0; // the slot with the newest pixels
    this.where = 'cpu'; // who holds the newest pixels: the raster ('cpu') or the card ('gpu')
    this.hwValid = false; // the hardware depth buffer matches the newest pixels' depth
    this.counts = { uploads: 0, readbacks: 0, readPixels: 0, passes: 0, px: 0 };
    this.buf = null;
  }
  /** The slot's textures and framebuffer: color, depth bits. */
  static slot(gl, w, h, depthRb) {
    const tex = () => {
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      return t;
    };
    const s = { color: tex(), z: tex(), fb: gl.createFramebuffer() };
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, s.color, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, s.z, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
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
    this.slots = [GpuFrame.slot(gl, w, h, this.depth), GpuFrame.slot(gl, w, h, this.depth)];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.w = w; this.h = h; this.cur = 0; this.where = 'cpu'; this.hwValid = false;
    this.buf = { c: new Uint8Array(w * h * 4), z: new Uint8Array(w * h * 4) };
  }
  release() {
    const gl = this.gl;
    if (this.slots) for (const s of this.slots) { gl.deleteTexture(s.color); gl.deleteTexture(s.z); gl.deleteFramebuffer(s.fb); }
    if (this.depth) gl.deleteRenderbuffer(this.depth);
    this.slots = null; this.depth = null; this.w = 0; this.h = 0;
  }
  resetCounts() { for (const k of Object.keys(this.counts)) this.counts[k] = 0; }
  /** The textures holding the newest pixels (a pass samples these). */
  read() { return this.slots[this.cur]; }
  /** The slot a pass draws into (its framebuffer), the other. */
  write() { return this.slots[1 - this.cur]; }
  /**
   * The raster's box (x0, y0, x1, y1 inclusive) up to the newest slot, if the processor holds the newest pixels; does
   * nothing where the card does. Rows are W apart in the raster's buffers, as they lie.
   */
  upload(R, box) {
    if (this.where === 'gpu') return false;
    const gl = this.gl, [x0, y0, x1, y1] = box, w = x1 - x0 + 1, h = y1 - y0 + 1, W = this.w, at = y0 * W + x0, s = this.read();
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, W);
    gl.activeTexture(gl.TEXTURE0 + FRAME_UNITS.z);
    gl.bindTexture(gl.TEXTURE_2D, s.color);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(R.buf), at * 4);
    gl.bindTexture(gl.TEXTURE_2D, s.z);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(R.depth.buffer, R.depth.byteOffset, R.depth.byteLength), at * 4);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    this.counts.uploads++; this.counts.px += w * h;
    this.where = 'gpu'; this.hwValid = false;
    return true;
  }
  /**
   * A pass begins on a box: the newest slot's pixels there copied into the slot it draws into (a blit, on the card), the
   * hardware depth buffer cleared there, the write framebuffer bound with the scissor on the box.
   */
  begin(box) {
    const gl = this.gl, [x0, y0, x1, y1] = box, a = this.read(), b = this.write();
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, a.fb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, b.fb);
    for (const k of [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]) {
      gl.readBuffer(k);
      gl.drawBuffers(k === gl.COLOR_ATTACHMENT0 ? [k, gl.NONE] : [gl.NONE, k]);
      gl.blitFramebuffer(x0, y0, x1 + 1, y1 + 1, x0, y0, x1 + 1, y1 + 1, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fb);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    gl.viewport(0, 0, this.w, this.h);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    gl.depthMask(true);
    gl.clearDepth(0);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    this.counts.passes++;
  }
  /** The pass is done: what it drew into is the newest. */
  commit() {
    this.cur = 1 - this.cur;
    this.where = 'gpu'; this.hwValid = false;
    const gl = this.gl;
    gl.disable(gl.SCISSOR_TEST);
  }
  /**
   * The newest pixels' box back into the raster (colors and depths), one trip: into buffers of its own first, and the
   * raster written only once nothing went wrong (the card lost on the way, or an error: false, the raster as it was).
   */
  download(R, box) {
    const gl = this.gl, [x0, y0, x1, y1] = box, w = x1 - x0 + 1, h = y1 - y0 + 1, W = this.w, at = y0 * W + x0, s = this.read(), T = this.buf;
    gl.pixelStorei(gl.PACK_ROW_LENGTH, W);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, s.fb);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.readPixels(x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, T.c, at * 4);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.readPixels(x0, y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, T.z, at * 4);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    gl.pixelStorei(gl.PACK_ROW_LENGTH, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (gl.isContextLost()) return false;
    const err = gl.getError();
    if (err !== gl.NO_ERROR) throw new Error(`WebGL error ${err} reading the GPU frame back`);
    const C = new Uint8Array(R.buf), Z = new Uint8Array(R.depth.buffer, R.depth.byteOffset, R.depth.byteLength);
    if (w === W) { const a = y0 * W * 4, b = (y1 + 1) * W * 4; C.set(T.c.subarray(a, b), a); Z.set(T.z.subarray(a, b), a); }
    else for (let y = y0; y <= y1; y++) { const a = (y * W + x0) * 4, b = a + w * 4; C.set(T.c.subarray(a, b), a); Z.set(T.z.subarray(a, b), a); }
    this.counts.readbacks++; this.counts.readPixels += 2; this.counts.px += w * h;
    this.where = 'cpu'; // (the raster is the newest again: the next pass sends it up afresh)
    return true;
  }
}
