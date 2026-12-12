// The galaxy map's geometry for the graphics card (stage 2 of the map's GPU port): what the shader reads, recorded from the
// map's own drawing. The map's drawing code (the grid, the stems and footings, the stars' pixels, the route, the arrows)
// is unchanged: handed a recorder where it would be handed the 2D context, it draws into it, and what it draws becomes
// instances of one little primitive: 12 floats each, kind in the third of the second four. Pure, so Node can test every
// layout; mapgeo-gl.js uploads them and mapgeo-glsl.js draws them.
//
//   kind 0  FINE   a fine antialiased stroke: A = (x0, y0, x1, y1), B = (width, 0, 0, 0), C = (r, g, b, alpha)
//   kind 1  HARD   a pixel line as gfx.js line draws it (Bresenham between rounded ends): A = (x0, y0, dx, dy) whole
//                  pixels, B = (0, 0, 1, 0), C = (r, g, b, alpha)
//   kind 2  BOX    a rectangle's coverage (whole pixels fill; a fraction is antialiased): A = (x, y, w, h), B = (0, 0, 2, 0)
//   kind 3  FOOT   a footing: 24 dots half a pixel across round an ellipse, its inside filled faintly: A = (cx, cy, exX, exY),
//                  B = (eyX, eyY, 3, fill alpha), C = (r, g, b, dot alpha)
// colors 0..1 (the 0..255 the map uses, divided once here). A recorder is one pass: its instances in the order they were drawn.
import { stemPieces } from '../../flight/galview.js';

export const STRIDE = 12;
export const KIND = { FINE: 0, HARD: 1, BOX: 2, FOOT: 3 };
/** A footing's dots (the processor's drawFooting default). */
export const FOOT_N = 24, FOOT_DOT = 0.5, FOOT_FILL = 0.2;

/** A color string as the map writes them to a canvas, 'rgb(r,g,b)' or 'rgba(r,g,b,a)', as [r, g, b, a] (0..255, 0..1); null if it is not one. */
export function parseRgba(s) {
  const m = /^rgba?\(\s*([\d.eE+-]+)\s*,\s*([\d.eE+-]+)\s*,\s*([\d.eE+-]+)\s*(?:,\s*([\d.eE+-]+)\s*)?\)$/.exec(String(s));
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Math.max(0, Math.min(1, Number(m[4])))];
}

/**
 * The pixels a Bresenham line from (0, 0) to (dx, dy) lights, as the shader works them out: along its longer axis one
 * pixel a step, the other coordinate the slope times the step, rounded half away from zero (the processor's walk, which
 * rounds so at its ties, step for step). [[x, y]] from the start to the end.
 */
export function hardPixels(dx, dy) {
  const xm = Math.abs(dx) >= Math.abs(dy), maj = xm ? dx : dy, mn = xm ? dy : dx, sl = maj === 0 ? 0 : mn / maj, out = [];
  const lo = Math.min(0, maj), hi = Math.max(0, maj);
  for (let i = lo; i <= hi; i++) { const v = sl * i, j = (v < 0 ? -1 : 1) * Math.floor(Math.abs(v) + 0.5); out.push(xm ? [i, j] : [j, i]); }
  return out;
}

/** Trapezoid mass of a unit pixel seen along a direction (|cos|, |sin| = a, b): the share of its area below offset x from its middle (shader's tz). */
export function trapCdf(x, a, b) {
  const M = (a + b) / 2, m = Math.abs(a - b) / 2, h = 1 / Math.max(a, b, 1e-6), r = Math.max(M - m, 1e-6);
  if (x <= -M) return 0;
  if (x >= M) return 1;
  if (x < -m) return (h * (x + M) * (x + M)) / (2 * r);
  if (x <= m) return (h * r) / 2 + h * (x + m);
  return 1 - (h * (M - x) * (M - x)) / (2 * r);
}
/** The coverage of the pixel whose middle is (sx, d) (along the line from its start, across it) by a stroke w wide and L long of direction t = [tx, ty]. */
export function fineCoverage(sx, d, w, L, tx, ty) {
  const a = Math.abs(tx), b = Math.abs(ty);
  return (trapCdf(d + w / 2, a, b) - trapCdf(d - w / 2, a, b)) * (trapCdf(L - sx, a, b) - trapCdf(-sx, a, b));
}

/**
 * One pass's recording. Made with `additive` set for the stars' pass (laid on the picture with 'lighter', as the galaxy's own
 * picture is), else a normal one (over). It stands in for the 2D context where the map's drawing takes one: gfx.js's rect, px
 * and line, galview.js's strokeStem and drawFooting each hand it what they would draw (the .gpu hook, this), and the rest of
 * a context the grid's and the arrows' strokes use is here too (save, restore, lineWidth, strokeStyle, beginPath, moveTo,
 * lineTo, stroke, fillRect, fillStyle).
 */
export class GeoRec {
  constructor(additive = false, cap = 4096) {
    this.additive = additive;
    this.f = new Float32Array(cap * STRIDE); this.n = 0;
    this.gpu = this; this.isGeoRec = true; // (the hook the drawing code looks for, and what it checks it by)
    this.lineWidth = 1; this.strokeStyle = 'rgb(0,0,0)'; this.fillStyle = 'rgb(0,0,0)'; this.lineCap = 'butt';
    this.path = []; this.stack = [];
  }
  reset() { this.n = 0; this.path.length = 0; this.stack.length = 0; }
  /** The room for one more instance; its offset. */
  next() {
    if ((this.n + 1) * STRIDE > this.f.length) { const g = new Float32Array(this.f.length * 2); g.set(this.f); this.f = g; }
    return STRIDE * this.n++;
  }
  put(k, a0, a1, a2, a3, b0, b1, b3, c, al) {
    const f = this.f, o = this.next();
    f[o] = a0; f[o + 1] = a1; f[o + 2] = a2; f[o + 3] = a3; f[o + 4] = b0; f[o + 5] = b1; f[o + 6] = k; f[o + 7] = b3;
    f[o + 8] = c[0] / 255; f[o + 9] = c[1] / 255; f[o + 10] = c[2] / 255; f[o + 11] = al;
  }
  // ── the primitives ──
  /** A fine stroke w wide (butt ends) between two points, color c (0..255) at alpha a. */
  fine(x0, y0, x1, y1, w, c, a) { if (a > 0 && w > 0) this.put(KIND.FINE, x0, y0, x1, y1, w, 0, 0, c, a); }
  /** gfx.js line: a pixel line between rounded ends, at alpha a. */
  hard(x0, y0, x1, y1, c, a) { if (a > 0) { x0 = Math.round(x0); y0 = Math.round(y0); this.put(KIND.HARD, x0, y0, Math.round(x1) - x0, Math.round(y1) - y0, 0, 0, 0, c, a); } }
  /** A rectangle (x, y, w, h) filled with color c at alpha a. */
  box(x, y, w, h, c, a) { if (a > 0 && w > 0 && h > 0) this.put(KIND.BOX, x, y, w, h, 0, 0, 0, c, a); }
  /** A pixel's worth of light, added (the stars' pass): the pixel whose corner is (X, Y), color c times a. */
  px(X, Y, c, a) { if (a > 0) this.put(KIND.BOX, X, Y, 1, 1, 0, 0, 0, c, a); }
  /** galview.js strokeStem: the stem in its pieces, each a fine stroke fading out toward the star. */
  stem(q, foot, c, a, w = 0.5, fadePx = 8) { for (const [x0, y0, x1, y1, k] of stemPieces(q, foot, fadePx)) this.fine(x0, y0, x1, y1, w, c, a * k); }
  /**
   * galview.js drawFooting: for each multiple in mults a ring of dots, the outermost ring's inside filled at a fifth of the alpha.
   * f: { x, y, ex: [dx, dy], ey: [dx, dy] }. One instance a ring (the dots and the fill are all one color, so they stack in any order).
   */
  footing(f, mults, c, a, { dot = FOOT_DOT, fill = FOOT_FILL } = {}) {
    const big = Math.max(...mults);
    mults.forEach((m, j) => {
      const fa = m === big && !(j < mults.length - 1 && mults[j + 1] === big) ? fill * Math.min(1, a * 1.5) : 0;
      this.put(KIND.FOOT, f.x, f.y, f.ex[0] * m, f.ex[1] * m, f.ey[0] * m, f.ey[1] * m, fa, c, a * (j ? 0.55 : 0.9));
    });
    void dot;
  }
  // ── a 2D context's calls, for the grid's and the arrows' strokes ──
  save() { this.stack.push([this.lineWidth, this.strokeStyle, this.fillStyle]); }
  restore() { const s = this.stack.pop(); if (s) [this.lineWidth, this.strokeStyle, this.fillStyle] = s; }
  getTransform() { return { a: this.scale || 1 }; }
  beginPath() { this.path.length = 0; }
  moveTo(x, y) { this.path.push(x, y, 0); }
  lineTo(x, y) { this.path.push(x, y, 1); }
  /** Each moveTo, lineTo pair a stroke (a path's segments laid down in order, as over; the grid's are apart or butt to butt, thin enough that it is the same). */
  stroke() {
    const col = parseRgba(this.strokeStyle), p = this.path;
    if (!col) return;
    for (let i = 3; i < p.length; i += 3) if (p[i + 2] === 1) this.fine(p[i - 3], p[i - 2], p[i], p[i + 1], this.lineWidth, col, col[3]);
  }
  fillRect(x, y, w, h) { const col = parseRgba(this.fillStyle); if (col) this.box(x, y, w, h, col, col[3]); }
  /** The instances as they were drawn: a Float32Array view (n x STRIDE). */
  data() { return this.f.subarray(0, this.n * STRIDE); }
  /** What was recorded, as { kind, a, b, c } lists (for the tests and the replay). */
  list() {
    const out = [], f = this.f;
    for (let i = 0; i < this.n; i++) { const o = i * STRIDE; out.push({ kind: f[o + 6], A: Array.from(f.subarray(o, o + 4)), B: [f[o + 4], f[o + 5], f[o + 7]], C: Array.from(f.subarray(o + 8, o + 12)) }); }
    return out;
  }
}

/**
 * The recording drawn by the processor, in 2D (the fallback when the card cannot draw a pass: the frame's picture is the
 * same, drawn by the canvas where the card would have drawn it).
 */
export function replay(ctx, rec, rgba = (c, a) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a})`) {
  ctx.save();
  if (rec.additive) ctx.globalCompositeOperation = 'lighter';
  for (const e of rec.list()) {
    const c = e.C, col = rgba(c, c[3]);
    if (e.kind === KIND.FINE) { ctx.lineWidth = e.B[0]; ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(e.A[0], e.A[1]); ctx.lineTo(e.A[2], e.A[3]); ctx.stroke(); }
    else if (e.kind === KIND.HARD) { ctx.fillStyle = col; for (const [x, y] of hardPixels(e.A[2], e.A[3])) ctx.fillRect(e.A[0] + x, e.A[1] + y, 1, 1); }
    else if (e.kind === KIND.BOX) { ctx.fillStyle = col; ctx.fillRect(e.A[0], e.A[1], e.A[2], e.A[3]); }
    else if (e.kind === KIND.FOOT) {
      const ex = [e.A[2], e.A[3]], ey = [e.B[0], e.B[1]], at = (i) => { const an = (i / FOOT_N) * Math.PI * 2, co = Math.cos(an), si = Math.sin(an); return [e.A[0] + ex[0] * co + ey[0] * si, e.A[1] + ex[1] * co + ey[1] * si]; };
      if (e.B[2] > 0) { ctx.fillStyle = rgba(c, e.B[2]); ctx.beginPath(); for (let i = 0; i < FOOT_N; i++) { const [x, y] = at(i); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); } ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = col;
      for (let i = 0; i < FOOT_N; i++) { const [x, y] = at(i); ctx.fillRect(x - FOOT_DOT / 2, y - FOOT_DOT / 2, FOOT_DOT, FOOT_DOT); }
    }
  }
  ctx.restore();
}
