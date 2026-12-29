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
//
// Stage 3 (docs/galaxy-map/gpu-stage3.md): on the real card the frame is the WHOLE map (`full`). The canvas is cleared to the map's
// backdrop (the window opaque, as the processor's picture makes it); the galaxy's own picture is a segment drawn by the card
// (galdisk-gl.js) instead of a processor picture sent up every frame; the regions are instances; and what was a 2D layer laid over
// the frame (the grid's labels, the emblems, the names, the sight, the panels and their text) is recorded too, into `top`, and drawn
// last, each pass scissored to the window it was drawn in (the map's window or the whole UI). The one drawImage then puts the whole
// map into the UI layer: no readback, no processor picture, the frame's instances its one upload. Only a fallback sends a picture up
// (`picture`: the processor's bubbles or haze where the card could not draw them), and only when it changed (stats.pictures).
import { geoGlSized, geoGl } from './mapgl.js';
import { GEO_VS, GEO_FS } from './mapgeo-glsl.js';
import { GeoRec, replay, STRIDE } from './mapgeo-pack.js';
import { GpuDisk } from './galdisk-gl.js';
import { galaxyModel } from '../../space/milkyway.js';
import { StarDeck } from './mapstars.js';

/** The map's backdrop (panels.js drawGalaxy: [2, 3, 7] at 0.95) and the window's (opaque: the processor's picture of the galaxy is laid on it with every pixel's alpha 1). */
export const BACKDROP = [2, 3, 7], BACKDROP_A = 0.95;
/** A processor's picture (a fallback's) laid on the canvas: a textured quad, premultiplied. */
const PIC_VS = `#version 300 es
uniform vec4 uDst; uniform vec2 uSize;
out vec2 vUv;
void main() {
  vec2 q = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 p = uDst.xy + q * uDst.zw;
  vUv = q;
  gl_Position = vec4(p.x / uSize.x * 2.0 - 1.0, 1.0 - p.y / uSize.y * 2.0, 0.0, 1.0);
}`;
const PIC_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex; in vec2 vUv; out vec4 o;
void main() { o = texture(uTex, vUv); }`;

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
  begin(w, h, s, data, bg = null) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.SCISSOR_TEST); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    if (bg) { // (the whole map: its backdrop (none where the map was given no size of its own: the caller's backdrop is under it), and its window opaque)
      const k = BACKDROP_A / 255;
      if (bg.bare) gl.clearColor(0, 0, 0, 0); else gl.clearColor(BACKDROP[0] * k, BACKDROP[1] * k, BACKDROP[2] * k, BACKDROP_A);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (bg.win) { gl.enable(gl.SCISSOR_TEST); gl.scissor(...bg.win); gl.clearColor(BACKDROP[0] * k, BACKDROP[1] * k, BACKDROP[2] * k, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.disable(gl.SCISSOR_TEST); }
    } else { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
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
  /** A processor's picture (a canvas) laid over what is there at dst [x, y, w, h] device pixels, nearest or smooth; sent up only when its stamp changed. Returns whether it was sent up. */
  /** The pictures' program (made the first time a picture is laid, or by the loading screen's warm-up: prewarmMapGeo). */
  ensurePic() {
    const gl = this.gl;
    if (!this.pic) {
      const mk = (type, src) => { const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`the map's picture shader: ${gl.getShaderInfoLog(sh)}`); return sh; };
      const pr = gl.createProgram(); gl.attachShader(pr, mk(gl.VERTEX_SHADER, PIC_VS)); gl.attachShader(pr, mk(gl.FRAGMENT_SHADER, PIC_FS)); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(`the map's picture shader: ${gl.getProgramInfoLog(pr)}`);
      this.pic = { prog: pr, dst: gl.getUniformLocation(pr, 'uDst'), size: gl.getUniformLocation(pr, 'uSize'), tex: gl.getUniformLocation(pr, 'uTex'), texs: new Map(), vao: gl.createVertexArray() };
    }
    return this.pic;
  }
  picture(p, W, H) {
    const gl = this.gl;
    this.ensurePic();
    const P = this.pic;
    let e = P.texs.get(p.slot);
    if (!e) { e = { tex: gl.createTexture(), stamp: null }; P.texs.set(p.slot, e); }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, e.tex);
    let sent = false;
    if (e.stamp !== p.stamp || p.stamp == null) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, p.src);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      e.stamp = p.stamp; sent = true;
    }
    const f = p.smooth ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.useProgram(P.prog); gl.uniform1i(P.tex, 0); gl.uniform4fv(P.dst, p.dst); gl.uniform2f(P.size, W, H);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(P.vao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    return sent;
  }
}

let inst = null, disk = null, deck = null, failures = 0, off = false, standIn, kept = null, keptBuf = new Float32Array(0);
const SPARE = []; // (the arrays of the last frame that ended: the next frame's)
/** A stand-in for the card (the tests'): { begin(w, h, scale) -> a frame (rec, add, flush(ctx, rec)) | null }, or undefined to use the real one. A stand-in's flush draws each pass on the spot; the real frame's does not (deferred). */
export function setGpuGeoForTest(s) { standIn = s; }
/** The canvas was drawn on by someone else: the frame kept on it is gone. */
export function forgetGeoFrame() { kept = null; }
/** Whether the card's geometry can be tried at all (no WebGL2, or three frames in a row with a failure, and it can't). */
export const gpuGeoOff = () => off;
/** Forget the failures (a reload does; the tests). */
export function resetGpuGeo() { inst = null; disk = null; deck = null; failures = 0; off = false; kept = null; }
let deckOn = true;
/**
 * The loading screen's warm-up (src/render/warm-list.js): one part of the map's card made ready now, so the map's first frames build and upload nothing: 'geo' its
 * geometry's program, 'disk' the Milky Way's picture (its programs, its 512 x 512 map and its 24,000 points: the tables), 'stars' the stars' deck's program and buffers.
 * Kept just as the map's own frame keeps them (the same caches). False where there is no card (the processor draws the map) or the geometry is off.
 */
export function prewarmMapGeo(part) {
  if (off || standIn !== undefined) return false;
  const m = geoGl();
  if (!m || m.lost || m.gl.isContextLost()) return false;
  if (part === 'geo') { if (!inst || inst.gen !== m.generation) inst = new GpuGeo(m); inst.ensurePic(); }
  if (part === 'disk' && (!disk || disk.gen !== m.generation || disk.model !== galaxyModel())) { if (disk && disk.gen === m.generation) disk.dispose(); disk = new GpuDisk(m); }
  if (part === 'stars' && deckOn) { deck ||= new StarDeck(); if (deck.gl !== m.gl || deck.gen !== m.generation) deck.init(m); }
  return true;
}
/** Stage 5's star deck on (the default) or off (stage 4's way: every star's instances recorded by the processor each frame; the comparisons and tools/galmap-stage5.mjs). */
export function setStarDeck(on) { deckOn = !!on; }
export const starDeckOn = () => deckOn;
/** The star deck as it stands (the tests'), or null before the first whole-map frame. */
export const starDeckNow = () => deck;
/** The deck's uniforms as a key (a frame whose deck and camera are the last frame's is that frame again). */
const starsKey = (u) => [...u.C, ...u.f, ...u.u, u.cx, u.cy, u.foc, u.dist, u.MW, u.H, u.sizeK, ...u.ras].join(' ');

/**
 * One frame of the map's geometry on the card. rec: the normal pass's recording (over), add: the stars' (additive); both are
 * handed to the map's drawing as its context (the recorder has the calls the drawing makes). flush(ctx[, which]) ends a pass
 * (the recording emptied): on the real frame (deferred) it only keeps the pass, in order, for present(); a stand-in's draws
 * it on the spot. bubbles(layer): the territory's picture (the haze's .layer, haze-gl.js) laid at this place in the order.
 * present(ctx): the frame drawn on the card and put into ctx (the map's 2D context) with one drawImage, or, if the card
 * can't, drawn by the processor from the recordings. w, h: the window in UI units; scale: the UI's (ctx's transform).
 */
export class GeoFrame {
  constructor(m, gpu, w, h, scale, opts = {}) {
    this.m = m; this.gpu = gpu; this.w = w; this.h = h; this.scale = scale; this.opts = opts;
    this.deferred = typeof gpu.begin === 'function'; // (a program that only has draw(rec, w, h, s), a stand-in, draws each pass on the spot, as the first version of this did)
    this.full = this.deferred; // (stage 3: the real card's frame is the whole map; see the head of this file)
    // (stage 4: the recorders and the frame's instance array are the last frame's, emptied: a frame made ~0.8 MB of fresh arrays, and their growth, every frame)
    const P = SPARE.pop() || { rec: new GeoRec(false), add: new GeoRec(true), top: new GeoRec(false), pool: new Float32Array(STRIDE * 4096) };
    this.spare = P;
    this.rec = P.rec; this.add = P.add; this.top = P.top;
    for (const r of [this.rec, this.add, this.top]) { r.reset(); r.merge = false; r.smooth = false; r.lineWidth = 1; r.strokeStyle = 'rgb(0,0,0)'; r.fillStyle = 'rgb(0,0,0)'; r.lineCap = 'butt'; }
    this.rec.scale = this.add.scale = this.top.scale = scale;
    for (const r of [this.rec, this.add, this.top]) r.setK(scale);
    this.top.merge = true; // (the labels' and panels' text: a row of a glyph's pixels one instance)
    if (this.full) this.rec.smooth = this.add.smooth = true; // (the lanes, the route, the constellations: fine strokes at their exact ends)
    this.clip = null; // (the window the passes flushed now are scissored to, UI units [x, y, w, h]; null the whole canvas)
    this.win = null; // (the whole map's: its window, made opaque, UI units [x, y, w, h])
    this.failed = false; this.err = null;
    this.segs = []; this.pool = P.pool; this.used = 0; // (instances)
    this.stats = { passes: 0, instances: 0, ms: 0, replayed: 0, composites: 0, uploads: 0, skipped: 0, draws: 0, pictures: 0, readbacks: 0, full: this.full };
  }
  /** The window the next passes are scissored to ([x, y, w, h] UI units), or null for the whole canvas. */
  clipTo(c) { this.clip = c ? c.slice() : null; }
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
  flush(ctx, which = this.rec, clip = this.clip) {
    if (!which.n) return;
    if (!this.deferred) return this.flushNow(ctx, which);
    const st = this.stats, d = which.data();
    st.passes++; st.instances += which.n;
    if ((this.used + which.n) * STRIDE > this.pool.length) { const g = new Float32Array(Math.max(this.pool.length * 2, (this.used + which.n) * STRIDE)); g.set(this.pool); this.pool = this.spare.pool = g; }
    this.pool.set(d, this.used * STRIDE);
    this.segs.push({ from: this.used, n: which.n, add: !!which.additive, clip });
    this.used += which.n;
    which.reset();
  }
  /** Stage 5: the map's star deck (render/gpu/mapstars.js), kept from frame to frame; null where the frame is not the whole map on the card. */
  starDeck() { return this.full && deckOn ? (deck ||= new StarDeck()) : null; }
  /**
   * The deck's stars laid here (additive, as the stars' pass), u the camera's uniforms (StarDeck.draw), cpu(rec) the same stars recorded by the
   * processor's rules for a frame the card could not draw.
   */
  stars(d, u, cpu) { this.segs.push({ stars: { deck: d, u, cpu, stamp: d.stamp }, clip: this.clip }); }
  /** The territory's picture (a layer of the haze, haze-gl.js renderHazeGpu) laid here among the passes. */
  bubbles(layer) { this.segs.push({ layer }); }
  /**
   * The galaxy's own picture (galdisk-gl.js) laid here: spec { view, alpha, x0, y0, w, h (the window, UI units), key (what it depends on),
   * cpu(ctx) (the processor's picture of it, for a frame the card could not draw) }.
   */
  macro(spec) { this.segs.push({ macro: spec, clip: this.clip }); }
  /**
   * A processor's picture laid here (a fallback: the bubbles or the haze the card could not draw): src a canvas, at [x, y, w, h] UI units
   * (default the whole frame), smooth (bilinear) or nearest, slot (which picture: its texture is kept), stamp (what it shows: sent up again
   * only when that changes; null every time).
   */
  picture(src, { x = 0, y = 0, w = this.w, h = this.h, smooth = false, slot = 'pic', stamp = null, clip = this.clip } = {}) { if (src) this.segs.push({ pic: { src, x, y, w, h, smooth, slot, stamp }, clip }); }
  /** The recorded passes (and only they) drawn by the processor, in 2D; the whole map's (full) with its backdrop, the processor's galaxy and the pictures, each in its window. */
  replayAll(ctx) {
    if (this.full && !this.bare) { ctx.save(); ctx.fillStyle = `rgba(${BACKDROP.join(',')},${BACKDROP_A})`; ctx.fillRect(0, 0, this.w, this.h); ctx.restore(); }
    for (const g of this.segs) {
      if (g.layer) continue;
      const clipped = this.full && g.clip && ctx.clip;
      if (clipped) { ctx.save(); ctx.beginPath(); ctx.rect(...g.clip); ctx.clip(); }
      if (g.macro) { if (g.macro.cpu) g.macro.cpu(ctx); }
      else if (g.stars) { const rec = new GeoRec(true); rec.smooth = true; g.stars.cpu(rec); replay(ctx, rec); this.stats.replayed++; }
      else if (g.pic) { ctx.save(); ctx.imageSmoothingEnabled = !!g.pic.smooth; ctx.drawImage(g.pic.src, g.pic.x, g.pic.y, g.pic.w, g.pic.h); ctx.restore(); }
      else { const rec = new GeoRec(g.add); rec.f = this.pool.subarray(g.from * STRIDE, (g.from + g.n) * STRIDE); rec.n = g.n; replay(ctx, rec); this.stats.replayed++; }
      if (clipped) ctx.restore();
    }
  }
  /** The frame on the card and into ctx, one drawImage; returns whether the card drew it. */
  present(ctx) {
    const st = this.stats, t0 = typeof performance !== 'undefined' ? performance.now() : 0;
    if (!this.failed && (this.segs.length || this.used || this.full)) {
      try {
        const gl = this.m.gl, s = this.scale, W = Math.round(this.w * s), H = Math.round(this.h * s), data = this.pool.subarray(0, this.used * STRIDE);
        // (the same frame as the last: the canvas holds it)
        const clipKey = (g) => (g.clip ? `[${g.clip.join(' ')}]` : '');
        const key = `${this.m.generation},${W},${H},${s},${this.full ? 'F' : ''},${this.segs.map((g) => (g.layer ? `L${g.layer.gen}${g.layer.id || ''}` : g.macro ? `M${g.macro.key}${clipKey(g)}` : g.stars ? `S${g.stars.stamp}:${starsKey(g.stars.u)}${clipKey(g)}` : g.pic ? `P${g.pic.slot}:${g.pic.stamp}${clipKey(g)}` : `${g.add ? 'a' : 'n'}${g.from}.${g.n}${clipKey(g)}`)).join()}`;
        let same = !!kept && kept.key === key && kept.n === data.length && !this.opts.finish && !this.segs.some((g) => g.pic && g.pic.stamp == null);
        if (same) for (let i = 0; i < data.length; i++) if (keptBuf[i] !== data[i]) { same = false; break; }
        if (same && this.segs.some((g) => g.layer && g.layer.inst.drawn !== g.layer.stamp)) same = false; // (a new bubbles' picture since)
        if (same) st.skipped++;
        else {
          // (the window, device pixels, GL's rows from the foot: a clip in UI units)
          const box = (c) => { const x0 = Math.round(c[0] * s), y0 = Math.round(c[1] * s), x1 = Math.round((c[0] + c[2]) * s), y1 = Math.round((c[1] + c[3]) * s); return [x0, H - y1, Math.max(0, x1 - x0), Math.max(0, y1 - y0)]; };
          this.gpu.begin(W, H, s, data, this.full ? { win: this.win ? box(this.win) : null, bare: !!this.bare } : null); st.uploads++;
          for (const g of this.segs) {
            if (g.layer) { g.layer.inst.blit(W, H, false); st.draws++; continue; }
            if (g.macro) { if (!disk || disk.gen !== this.m.generation || disk.model !== galaxyModel()) { if (disk && disk.gen === this.m.generation) disk.dispose(); disk = new GpuDisk(this.m); } st.draws += disk.draw(g.macro, W, H, s); continue; }
            if (g.clip) { gl.enable(gl.SCISSOR_TEST); gl.scissor(...box(g.clip)); }
            if (g.stars) g.stars.deck.draw(this.m, W, H, s, g.stars.u);
            else if (g.pic) { const p = g.pic; if (this.gpu.picture({ ...p, dst: [p.x * s, p.y * s, p.w * s, p.h * s] }, W, H)) st.pictures++; }
            else this.gpu.range(g.from, g.n, g.add);
            st.draws++;
            if (g.clip) gl.disable(gl.SCISSOR_TEST);
          }
          for (const g of this.segs) if (g.layer) g.layer.stamp = g.layer.inst.drawn;
          gl.bindVertexArray(null);
          if (keptBuf.length < data.length) keptBuf = new Float32Array(Math.max(data.length, keptBuf.length * 2));
          keptBuf.set(data); kept = { key, n: data.length }; // (the frame kept for the next one to be compared with: copied into one array kept for it, not a fresh copy every frame)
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
    if (this.spare) { SPARE.length = 0; SPARE.push(this.spare); this.spare = null; } // (its arrays for the next frame)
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
