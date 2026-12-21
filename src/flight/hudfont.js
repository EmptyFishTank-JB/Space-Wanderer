// The cab HUD's resolution: its textures have `k` (the render scale) texels to each of the picture's pixels, and the pixel font gains real detail with them instead of just growing.
//   HiCtx      a drawing context in the picture's pixels (what src/render/gfx.js and the HUD's drawing code think in) over a texture k times finer: fillRect in picture pixels rounds
//              to texels; `tw`, `th` are the texture's texels. At k = 1 it is exactly the plain PixelCtx (src/vehicles/screens.js).
//   text       at k = 1 the game's 3 x 5 font; finer, a stroke font (the same style: pixel strokes, cut corners) drawn at the texture's own grain: 5 x 7 texels a glyph at 1.5x, 7 x 10 at 2x, a
//              glyph's advance and height the same physical size at every scale (4 and 5 picture pixels), so a line of text takes the same room whatever the scale and has more pixels to say it.
//   line, tick fine lines a texel thick at any scale (so a gauge's strokes get thinner as the picture gets finer).
// Pure: no DOM.
import { text as textBase, textWidth, WIDE_GLYPHS, css } from '../render/gfx.js';

export { textWidth };

/** The glyphs as strokes on a 4 x 6 grid (x right, y down): polylines, ';' between them. A single point is a dot. */
export const STROKES = {
  A: '0,6 0,1 1,0 3,0 4,1 4,6;0,3 4,3', B: '0,0 3,0 4,1 4,2 3,3 0,3;0,0 0,6;3,3 4,4 4,5 3,6 0,6', C: '4,1 3,0 1,0 0,1 0,5 1,6 3,6 4,5', D: '0,0 0,6;0,0 2,0 4,2 4,4 2,6 0,6',
  E: '4,0 0,0 0,6 4,6;0,3 3,3', F: '4,0 0,0 0,6;0,3 3,3', G: '4,1 3,0 1,0 0,1 0,5 1,6 3,6 4,5 4,3 2,3', H: '0,0 0,6;4,0 4,6;0,3 4,3',
  I: '1,0 3,0;2,0 2,6;1,6 3,6', J: '4,0 4,5 3,6 1,6 0,5', K: '0,0 0,6;4,0 1,3 4,6;0,3 1,3', L: '0,0 0,6 4,6', M: '0,6 0,0 2,3 4,0 4,6', N: '0,6 0,0 4,6 4,0',
  O: '1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,1 1,0', P: '0,6 0,0 3,0 4,1 4,2 3,3 0,3', Q: '1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,1 1,0;2,4 4,6', R: '0,6 0,0 3,0 4,1 4,2 3,3 0,3;2,3 4,6',
  S: '4,1 3,0 1,0 0,1 0,2 1,3 3,3 4,4 4,5 3,6 1,6 0,5', T: '0,0 4,0;2,0 2,6', U: '0,0 0,5 1,6 3,6 4,5 4,0', V: '0,0 2,6 4,0', W: '0,0 1,6 2,3 3,6 4,0',
  X: '0,0 4,6;4,0 0,6', Y: '0,0 2,3 4,0;2,3 2,6', Z: '0,0 4,0 0,6 4,6',
  0: '1,0 3,0 4,1 4,5 3,6 1,6 0,5 0,1 1,0;1,4 3,2', 1: '1,1 2,0 2,6;1,6 3,6', 2: '0,1 1,0 3,0 4,1 4,2 0,6 4,6', 3: '0,0 4,0 2,2 3,2 4,3 4,5 3,6 1,6 0,5',
  4: '3,6 3,0 0,4 4,4', 5: '4,0 0,0 0,3 3,3 4,4 4,5 3,6 1,6 0,5', 6: '3,0 1,0 0,1 0,5 1,6 3,6 4,5 4,4 3,3 0,3', 7: '0,0 4,0 1,6',
  8: '1,0 3,0 4,1 4,2 3,3 1,3 0,2 0,1 1,0;1,3 0,4 0,5 1,6 3,6 4,5 4,4 3,3', 9: '1,6 3,6 4,5 4,1 3,0 1,0 0,1 0,2 1,3 4,3',
  '-': '1,3 3,3', ':': '2,1 2,1;2,5 2,5', '.': '2,6 2,6', '/': '4,0 0,6', '%': '0,0 1,0 1,1 0,1 0,0;3,5 4,5 4,6 3,6 3,5;4,0 0,6', '+': '2,1 2,5;0,3 4,3',
  '>': '0,0 4,3 0,6', '<': '4,0 0,3 4,6', _: '0,6 4,6', '(': '3,0 1,2 1,4 3,6', ')': '1,0 3,2 3,4 1,6', '[': '3,0 1,0 1,6 3,6', ']': '1,0 3,0 3,6 1,6',
  '·': '2,3 2,3', '°': '1,0 3,0 3,2 1,2 1,0', ',': '3,5 2,6', "'": '2,0 2,2', '?': '0,1 1,0 3,0 4,1 4,2 2,4;2,6 2,6', '!': '2,0 2,4;2,6 2,6', '&': '4,6 1,3 0,2 0,1 1,0 2,0 3,1 3,2 0,5 1,6 3,6 4,5',
};
const PARSED = Object.fromEntries(Object.entries(STROKES).map(([ch, s]) => [ch, s.split(';').map((l) => l.trim().split(/\s+/).map((p) => p.split(',').map(Number)))]));
/** The finer font's metrics at an effective scale k (texels to a picture pixel): { adv (advance, texels), w, h (a glyph's cell, texels), thick }. */
export const fontAt = (k) => { const adv = Math.round(4 * k), h = Math.max(5, Math.floor(5 * k)); return { adv, w: adv - 1, h, thick: k >= 2.75 ? 2 : 1 }; };
/** Whether a scale draws the stroke font (1x keeps the game's own 3 x 5). */
export const fineAt = (k) => k >= 1.25;

/** Texels (x, y) on the line between two texel points (Bresenham). */
function* walk(x0, y0, x1, y1) {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (let i = 0; i < 4000; i++) {
    yield [x0, y0];
    if (x0 === x1 && y0 === y1) return;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}
const glyphCache = new Map();
/** A glyph's texels at a scale: [[x, y]...] in its cell (cached). */
export function glyphTexels(ch, k) {
  const key = `${ch}|${k}`;
  let g = glyphCache.get(key);
  if (g) return g;
  const F = fontAt(k), sx = (F.w - 1) / 4, sy = (F.h - 1) / 6, seen = new Set(), out = [];
  const put = (x, y) => { const id = y * 64 + x; if (!seen.has(id)) { seen.add(id); out.push([x, y]); } };
  for (const pl of PARSED[ch] || []) {
    const P = pl.map(([x, y]) => [Math.round(x * sx), Math.round(y * sy)]);
    if (P.length === 1) put(P[0][0], P[0][1]);
    for (let i = 1; i < P.length; i++) for (const [x, y] of walk(P[i - 1][0], P[i - 1][1], P[i][0], P[i][1])) put(x, y);
  }
  glyphCache.set(key, g = out);
  return g;
}

/** A drawing context in the picture's pixels (w x h) over a texture k times as fine (`tw` x `th` texels). */
export class HiCtx {
  constructor(w, h, k = 1) {
    this.w = w; this.h = h; this.k = k; this.tw = Math.max(1, Math.round(w * k)); this.th = Math.max(1, Math.round(h * k));
    this.data = new Uint32Array(this.tw * this.th); this.fillStyle = 'rgb(0,0,0)';
  }
  set fillStyle(s) { this._s = s; const m = /^rgba?\(([^)]*)\)/.exec(s); const p = m ? m[1].split(',').map(Number) : [0, 0, 0]; this._c = [p[0] | 0, p[1] | 0, p[2] | 0, p.length > 3 ? p[3] : 1]; }
  get fillStyle() { return this._s; }
  /** A rectangle in picture pixels (rounded to texels). */
  fillRect(x, y, w, h) { const k = this.k; this.texRect(Math.round(x * k), Math.round(y * k), Math.round((x + w) * k), Math.round((y + h) * k)); }
  /** A rectangle in texels, from (x0, y0) up to but not including (x1, y1). */
  texRect(x0, y0, x1, y1) {
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(this.tw, x1); y1 = Math.min(this.th, y1);
    const [r, g, b, a] = this._c, d = this.data, tw = this.tw;
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) {
      const q = j * tw + i;
      if (a >= 1) { d[q] = (255 << 24) | (b << 16) | (g << 8) | r; continue; }
      const p = d[q], pr = p & 255, pg = (p >>> 8) & 255, pb = (p >>> 16) & 255;
      d[q] = (255 << 24) | (Math.round(pb + (b - pb) * a) << 16) | (Math.round(pg + (g - pg) * a) << 8) | Math.round(pr + (r - pr) * a);
    }
  }
  texel(x, y) { this.texRect(x, y, x + 1, y + 1); }
  clear(c) { this.fillStyle = `rgb(${c[0]},${c[1]},${c[2]})`; this.texRect(0, 0, this.tw, this.th); }
}
const col = (ctx, c, a = 1) => { ctx.fillStyle = css(c, a); };

/** Text at (x, y) in picture pixels (the top left of the glyphs), `m` times the size: the 3 x 5 font at 1x, the stroke font finer. Returns the x after it, in picture pixels. */
export function text(ctx, str, x, y, c, a = 1, m = 1) {
  const k = (ctx.k || 1) * m;
  if (!ctx.k || !fineAt(k)) return textBase(ctx, str, x, y, c, a);
  const F = fontAt(k), ox = Math.round(x * ctx.k), oy = Math.round(y * ctx.k);
  col(ctx, c, a);
  let cx = ox;
  for (const ch0 of String(str).toUpperCase()) {
    if (WIDE_GLYPHS[ch0]) { const nx = textBase(ctx, ch0, cx / ctx.k, y, c, a); cx = Math.round(nx * ctx.k); continue; } // (a button's own glyph: the game's, in blocks)
    for (const [gx, gy] of glyphTexels(ch0, k)) ctx.texRect(cx + gx, oy + gy, cx + gx + F.thick, oy + gy + F.thick);
    cx += F.adv;
  }
  return cx / ctx.k;
}
/** Where a line of text ends, in picture pixels, from x (m times the size). */
export const textEnd = (str, x, m = 1) => x + (textWidth(str) + 1) * m - 1;

/** A line a texel thick from (x0, y0) to (x1, y1) in picture pixels (floats are fine: they round to texels). */
export function line(ctx, c, x0, y0, x1, y1, a = 1) {
  const k = ctx.k || 1;
  col(ctx, c, a);
  for (const [x, y] of walk(Math.round(x0 * k), Math.round(y0 * k), Math.round(x1 * k), Math.round(y1 * k))) ctx.texRect(x, y, x + 1, y + 1);
}
/** A one texel wide vertical tick at picture x from picture y0, `len` picture pixels long (at 1x: the pixel it always was). */
export function vtick(ctx, c, x, y0, len, a = 1) {
  const k = ctx.k || 1, X = Math.round(x * k), Y = Math.round(y0 * k);
  col(ctx, c, a); ctx.texRect(X, Y, X + 1, Y + Math.max(1, Math.round(len * k)));
}
/** A circle's outline, one texel thick, center and radius in picture pixels. */
export function ring(ctx, c, cx, cy, r, a = 1) {
  const k = ctx.k || 1, R = r * k, n = Math.max(24, Math.ceil(R * 6));
  col(ctx, c, a);
  for (let i = 0; i < n; i++) { const q = (i / n) * Math.PI * 2; const x = Math.round(cx * k + Math.cos(q) * R), y = Math.round(cy * k + Math.sin(q) * R); ctx.texRect(x, y, x + 1, y + 1); }
}
