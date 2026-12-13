// The galaxy map's geometry on the graphics card, drawn: the WebGL2 side of mapgeo-pack.js / mapgeo-glsl.js (stage 2 of the
// map's GPU port). One program, one instance buffer, ONE frame. A frame of the map is a short run of passes, each the recording
// of one stretch of the map's drawing (the grid; the stems and footings; the stars; the constellations; the rings; the route
// and where you are; the stems of the pick; the arrows), with the faction bubbles' kept picture laid among them where the
// layers have it. The passes are only recorded as the map's drawing goes (flush(): the instances copied into the frame's one
// array, a range of it); present() then uploads that array once, draws every range in order (one draw call each, the bubbles'
// picture one more) on the card's one canvas, cleared to transparent, and puts the canvas into the map's context with ONE
// drawImage. (It was a drawImage a pass, eight or more a frame, each a flush and a copy of the whole canvas, and a readback
// each where the map's 2D canvas is on the processor.) The 2D drawing that cannot move to the card (the galaxy's own picture,
// the regions below it all; the labels, emblems, names, the sight and the panels above) is laid under and over this one
// layer by the map (panels.js drawGalaxy). The card's canvas is the map's window at the screen's own pixels (the UI's scale,
// so the fine strokes are as fine as the processor's); anything wrong on the way (no WebGL2, the card lost, a shader that
// won't build, an error) and the frame's geometry is drawn by the processor from the same recordings, and three frames in a
// row with a failure turn the card's geometry off until a reload. A frame that is the last one over again (the same
// instances, the same bubbles' picture) is not drawn again or uploaded again: the canvas keeps it.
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
    this.locs = [];
    ['aA', 'aB', 'aC'].forEach((name, i) => {
      const loc = gl.getAttribLocation(p, name);
      this.locs.push(loc);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, STRIDE * 4, i * 16); gl.vertexAttribDivisor(loc, 1);
    });
    gl.bindVertexArray(null);
  }
  /** Starts the frame: the canvas cleared to transparent, w x h device pixels, scale s; the frame's instances (all the passes', a Float32Array) up in the one buffer. */
  begin(w, h, s, data) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    if (data.byteLength > this.cap) { this.cap = Math.max(data.byteLength, this.cap * 2, 1 << 16); gl.bufferData(gl.ARRAY_BUFFER, this.cap, gl.DYNAMIC_DRAW); }
    if (data.byteLength) gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    gl.uniform2f(this.u.size, w, h); gl.uniform1f(this.u.sc, s);
    this.bound = true;
  }
  /** n instances from instance `first` of the frame's buffer, one draw call; additive: laid on what is there (the stars'), else over it. */
  range(first, n, additive) {
    const gl = this.gl;
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
    this.locs.forEach((loc, i) => gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, STRIDE * 4, first * STRIDE * 4 + i * 16));
    gl.uniform1f(this.u.add, additive ? 1 : 0);
    gl.enable(gl.BLEND);
    if (additive) gl.blendFunc(gl.ONE, gl.ONE); else gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
    gl.disable(gl.BLEND);
  }
}

let inst = null, failures = 0, off = false, standIn, kept = null;
/** A stand-in for the card (the tests'): { begin(w, h, scale) -> a frame (rec, add, flush(ctx, rec)) | null }, or undefined to use the real one. A stand-in's flush draws each pass on the spot; the real frame's does not (deferred). */
export function setGpuGeoForTest(s) { standIn = s; }
/** The canvas was drawn on by someone else: the frame kept on it is gone. */
export function forgetGeoFrame() { kept = null; }
/** Whether the card's geometry can be tried at all (no WebGL2, or three frames in a row with a failure, and it can't). */
export const gpuGeoOff = () => off;
/** Forget the failures (a reload does; the tests). */
export function resetGpuGeo() { inst = null; failures = 0; off = false; kept = null; }

/**
 * One frame of the map's geometry on the card. rec: the normal pass's recording (over), add: the stars' (additive); both are
 * handed to the map's drawing as its context (the recorder has the calls the drawing makes). flush(ctx[, which]) ends a pass
 * (the recording emptied): on the real frame (deferred) it only keeps the pass, in order, for present(); a stand-in's draws
 * it on the spot. bubbles(layer): the bubbles' picture (renderBubblesGpu's .layer) laid at this place in the order.
 * present(ctx): the frame drawn on the card and put into ctx (the map's 2D context) with one drawImage, or, if the card
 * can't, drawn by the processor from the recordings. w, h: the window in UI units; scale: the UI's (ctx's transform).
 */
export class GeoFrame {
  constructor(m, gpu, w, h, scale, opts = {}) {
    this.m = m; this.gpu = gpu; this.w = w; this.h = h; this.scale = scale; this.opts = opts;
    this.deferred = typeof gpu.begin === 'function'; // (a program that only has draw(rec, w, h, s), a stand-in, draws each pass on the spot, as the first version of this did)
    this.rec = new GeoRec(false); this.add = new GeoRec(true);
    this.rec.scale = this.add.scale = scale;
    this.failed = false; this.err = null;
    this.segs = []; this.pool = new Float32Array(STRIDE * 4096); this.used = 0; // (instances)
    this.stats = { passes: 0, instances: 0, ms: 0, replayed: 0, composites: 0, uploads: 0, skipped: 0, draws: 0 };
  }
  /** A pass drawn on the spot and put into ctx (the stand-ins': no deferred frame). */
  flushNow(ctx, which) {
    const st = this.stats, t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    st.passes++; st.instances += which.n;
    if (!this.failed) {
      try {
        const gl = this.m.gl, s = this.scale;
        this.gpu.draw(which, Math.round(this.w * s), Math.round(this.h * s), s);
        if (gl.isContextLost()) throw new Error('the card was lost');
        const t = ctx.getTransform ? ctx.getTransform() : null;
        ctx.save();
        if (t && (t.a !== 1 || t.e || t.f)) ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = false;
        if (which.additive) ctx.globalCompositeOperation = 'lighter';
        ctx.drawImage(this.m.canvas, t ? t.e : 0, t ? t.f : 0); st.composites++;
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
  flush(ctx, which = this.rec) {
    if (!which.n) return;
    if (!this.deferred) return this.flushNow(ctx, which);
    const st = this.stats, d = which.data();
    st.passes++; st.instances += which.n;
    if ((this.used + which.n) * STRIDE > this.pool.length) { const g = new Float32Array(Math.max(this.pool.length * 2, (this.used + which.n) * STRIDE)); g.set(this.pool); this.pool = g; }
    this.pool.set(d, this.used * STRIDE);
    this.segs.push({ from: this.used, n: which.n, add: !!which.additive });
    this.used += which.n;
    which.reset();
  }
  /** The bubbles' picture (a layer of renderBubblesGpu) laid here among the passes. */
  bubbles(layer) { this.segs.push({ layer }); }
  /** The recorded passes (and only they) drawn by the processor, in 2D. */
  replayAll(ctx) {
    for (const g of this.segs) {
      if (g.layer) continue;
      const rec = new GeoRec(g.add); rec.f = this.pool.subarray(g.from * STRIDE, (g.from + g.n) * STRIDE); rec.n = g.n;
      replay(ctx, rec); this.stats.replayed++;
    }
  }
  /** The frame on the card and into ctx, one drawImage; returns whether the card drew it. */
  present(ctx) {
    const st = this.stats, t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    if (!this.failed && (this.segs.length || this.used)) {
      try {
        const gl = this.m.gl, s = this.scale, W = Math.round(this.w * s), H = Math.round(this.h * s), data = this.pool.subarray(0, this.used * STRIDE);
        // (the same frame as the last: the canvas holds it)
        const key = `${this.m.generation},${W},${H},${s},${this.segs.map((g) => (g.layer ? `L${g.layer.gen}${g.layer.id || ''}` : `${g.add ? 'a' : 'n'}${g.from}.${g.n}`)).join()}`;
        let same = !!kept && kept.key === key && kept.data.length === data.length && !this.opts.finish;
        if (same) for (let i = 0; i < data.length; i++) if (kept.data[i] !== data[i]) { same = false; break; }
        if (same && this.segs.some((g) => g.layer && g.layer.inst.drawn !== g.layer.stamp)) same = false; // (a new bubbles' picture since)
        if (same) st.skipped++;
        else {
          this.gpu.begin(W, H, s, data); st.uploads++;
          for (const g of this.segs) { if (g.layer) g.layer.inst.blit(W, H, false); else this.gpu.range(g.from, g.n, g.add); st.draws++; }
          for (const g of this.segs) if (g.layer) g.layer.stamp = g.layer.inst.drawn;
          gl.bindVertexArray(null);
          kept = { key, data: data.slice() };
        }
        if (this.opts.finish) gl.finish(); // (for timing: wait for the card; the harness reads a pixel back after the frame)
        if (gl.isContextLost()) throw new Error('the card was lost');
        const t = ctx.getTransform ? ctx.getTransform() : null;
        ctx.save();
        if (t && (t.a !== 1 || t.e || t.f)) ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(this.m.canvas, t ? t.e : 0, t ? t.f : 0); st.composites++;
        ctx.restore();
        st.ms += (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
        return true;
      } catch (e) { this.failed = true; this.err = e; kept = null; }
    }
    if (this.failed) this.replayAll(ctx);
    st.ms += (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
    return false;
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
  if (kept && kept.key.split(',')[0] !== String(m.generation)) kept = null;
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
