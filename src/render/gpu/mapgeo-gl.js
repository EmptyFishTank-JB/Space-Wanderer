// The galaxy map's geometry on the graphics card, drawn: the WebGL2 side of mapgeo-pack.js / mapgeo-glsl.js (stage 2 of the
// map's GPU port). One program, one instance buffer. A frame of the map is a short run of passes, each the recording of one
// stretch of the map's drawing (the grid; the stems and footings; the stars; the constellations; the lines to the
// bubbles; the route and where you are; the stems of the pick; the arrows), because the 2D drawing that has to come between
// them (the grid's labels, the galaxy's own picture, the regions, the bubbles, the emblems, the names, the sight) cannot be
// moved: each pass is drawn on the card's canvas, cleared first, and put into the map's context with drawImage right
// where the processor would have drawn it, so the layers lie in the picture's own order. A pass is one draw call.
// The card's canvas is the map's window at the screen's own pixels (the UI's scale, so the fine strokes are as fine as the
// processor's); anything wrong on the way (no WebGL2, the card lost, a shader that won't build, an error) and that pass is
// drawn by the processor from the same recording, and three frames in a row with a failure turn the card's geometry off
// until a reload.
import { geoGlSized } from './mapgl.js';
import { GEO_VS, GEO_FS } from './mapgeo-glsl.js';
import { GeoRec, replay, STRIDE } from './mapgeo-pack.js';

function shader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the map geometry's shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}

/** The program and its buffer on the geometry's card. */
export class GpuGeo {
  constructor(m) {
    const gl = (this.gl = m.gl);
    this.m = m; this.gen = m.generation;
    const p = (this.prog = gl.createProgram());
    gl.attachShader(p, shader(gl, gl.VERTEX_SHADER, GEO_VS));
    gl.attachShader(p, shader(gl, gl.FRAGMENT_SHADER, GEO_FS));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`the map geometry's shader: ${gl.getProgramInfoLog(p)}`);
    this.u = { size: gl.getUniformLocation(p, 'uSize'), add: gl.getUniformLocation(p, 'uAdd'), sc: gl.getUniformLocation(p, 'uS') };
    this.vao = gl.createVertexArray(); this.buf = gl.createBuffer(); this.cap = 0;
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    ['aA', 'aB', 'aC'].forEach((name, i) => {
      const loc = gl.getAttribLocation(p, name);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, STRIDE * 4, i * 16); gl.vertexAttribDivisor(loc, 1);
    });
    gl.bindVertexArray(null);
  }
  /** A recording (a GeoRec) drawn on the canvas cleared first, at scale s (device pixels per UI unit): one instanced draw of its quads. */
  draw(rec, w, h, s) {
    const gl = this.gl, n = rec.n;
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    const bytes = n * STRIDE * 4;
    if (bytes > this.cap) { this.cap = Math.max(bytes, this.cap * 2, 1 << 16); gl.bufferData(gl.ARRAY_BUFFER, this.cap, gl.DYNAMIC_DRAW); }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, rec.data());
    gl.uniform2f(this.u.size, w, h); gl.uniform1f(this.u.add, rec.additive ? 1 : 0); gl.uniform1f(this.u.sc, s);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.clearColor(0, 0, 0, rec.additive ? 1 : 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    if (rec.additive) gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ZERO, gl.ONE); else gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }
}

const SYNC = new Uint8Array(4);
let inst = null, failures = 0, off = false, standIn;
/** A stand-in for the card (the tests'): { begin(w, h, scale) -> a frame (rec, add, flush(ctx, rec)) | null }, or undefined to use the real one. */
export function setGpuGeoForTest(s) { standIn = s; }
/** Whether the card's geometry can be tried at all (no WebGL2, or three frames in a row with a failure, and it can't). */
export const gpuGeoOff = () => off;
/** Forget the failures (a reload does; the tests). */
export function resetGpuGeo() { inst = null; failures = 0; off = false; }

/**
 * One frame of the map's geometry on the card. rec: the normal pass's recording (over), add: the stars' (additive); both are
 * handed to the map's drawing as its context (the recorder has the calls the drawing makes). flush(ctx[, which]) draws a
 * recording on the card and puts it into ctx (the map's 2D context), or, if the card can't, has the processor draw it from
 * the same recording: either way the pass is done and the recording emptied. w, h: the window in UI units; scale: the UI's
 * (device pixels to a UI unit; ctx's transform).
 */
export class GeoFrame {
  constructor(m, gpu, w, h, scale, opts = {}) {
    this.m = m; this.gpu = gpu; this.w = w; this.h = h; this.scale = scale; this.opts = opts;
    this.rec = new GeoRec(false); this.add = new GeoRec(true);
    this.rec.scale = this.add.scale = scale;
    this.failed = false; this.err = null;
    this.stats = { passes: 0, instances: 0, ms: 0, replayed: 0 };
  }
  flush(ctx, which = this.rec) {
    if (!which.n) return;
    const st = this.stats, t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    st.passes++; st.instances += which.n;
    if (!this.failed) {
      try {
        const gl = this.m.gl, s = this.scale, W = Math.round(this.w * s), H = Math.round(this.h * s);
        this.gpu.draw(which, W, H, s);
        if (this.opts.finish) { gl.finish(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, SYNC); } // (for timing: a pixel read back is the sure wait)
        if (gl.isContextLost()) throw new Error('the card was lost');
        const t = ctx.getTransform ? ctx.getTransform() : null;
        ctx.save();
        if (t && (t.a !== 1 || t.e || t.f)) ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = false;
        if (which.additive) ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(this.m.canvas, t ? t.e : 0, t ? t.f : 0);
        ctx.restore();
        which.reset();
        st.ms += (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
        return;
      } catch (e) { this.failed = true; this.err = e; }
    }
    replay(ctx, which); st.replayed++;
    which.reset();
    st.ms += (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
  }
  /** The frame is over: a failure in it counts (three frames running and the card's geometry is off until a reload); a clean one starts the count again. */
  end() {
    if (this.failed) {
      if (!this.m.gl.isContextLost()) { inst = null; if (++failures >= 3) { off = true; console.warn('The GPU map geometry failed three frames in a row: the processor draws it until a reload.', this.err); } }
    } else failures = 0;
    return !this.failed;
  }
}

/**
 * Begin a frame of the map's geometry on the card: a GeoFrame (w x h in UI units, scale the context's), or null where it
 * can't be drawn (no WebGL2, the card lost, off after three failed frames, the shader not building): the caller draws the
 * same frame on the processor.
 */
export function beginGeoFrame(w, h, scale = 1, opts = {}) {
  if (standIn !== undefined) return standIn ? standIn.begin(w, h, scale, opts) : null;
  if (off) return null;
  const W = Math.round(w * scale), H = Math.round(h * scale), m = geoGlSized(W, H);
  if (!m) return null;
  try {
    if (!inst || inst.gen !== m.generation) inst = new GpuGeo(m);
  } catch (e) {
    if (m.gl.isContextLost()) return null;
    inst = null;
    if (++failures >= 3) { off = true; console.warn('The GPU map geometry failed three times in a row: the processor draws it until a reload.', e); }
    return null;
  }
  return new GeoFrame(m, inst, w, h, scale, opts);
}
