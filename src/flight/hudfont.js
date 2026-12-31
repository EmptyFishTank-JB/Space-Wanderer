// The cab HUD's resolution: its textures have `k` (the render scale) texels to each of the picture's pixels, and the pixel font gains real detail with them instead of just growing.
//   HiCtx      a drawing context in the picture's pixels (what src/render/gfx.js and the HUD's drawing code think in) over a texture k times finer: fillRect in picture pixels rounds
//              to texels; `tw`, `th` are the texture's texels. At k = 1 it is exactly the plain PixelCtx (src/vehicles/screens.js).
//   text       at k = 1 the game's 3 x 5 font; finer, a stroke font (the same style: pixel strokes, cut corners) drawn at the texture's own grain: 5 x 7 texels a glyph at 1.5x, 7 x 10 at 2x, a
//              glyph's advance and height the same physical size at every scale (4 and 5 picture pixels), so a line of text takes the same room whatever the scale and has more pixels to say it.
//   line, tick fine lines a texel thick at any scale (so a gauge's strokes get thinner as the picture gets finer).
// Pure: no DOM.
import { text as textBase, textWidth, WIDE_GLYPHS, css, snaps, glyphRects } from '../render/gfx.js';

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

const runCache = new Map();
/** A glyph's texels at a scale as rectangles ([[x, y, w, h]...]: gfx.js glyphRects, cached): the same texels, for a stroke a texel thick. */
export function glyphRuns(ch, k) {
  const key = `${ch}|${k}`;
  let R = runCache.get(key);
  if (R) return R;
  const T = glyphTexels(ch, k), w = T.reduce((m, [x]) => Math.max(m, x + 1), 0), h = T.reduce((m, [, y]) => Math.max(m, y + 1), 0);
  const rows = Array.from({ length: h }, () => Array(w).fill('0'));
  for (const [x, y] of T) if (x >= 0 && y >= 0) rows[y][x] = '1';
  R = glyphRects(rows.map((r) => r.join('')));
  for (const [x, y] of T) if (x < 0 || y < 0) R.push([x, y, 1, 1]); // (none expected: a stroke outside its cell kept as it is)
  runCache.set(key, R);
  return R;
}

/** A drawing context in the picture's pixels (w x h) over a texture k times as fine (`tw` x `th` texels). */
export class HiCtx {
  constructor(w, h, k = 1) {
    this.w = w; this.h = h; this.k = k; this.tw = Math.max(1, Math.round(w * k)); this.th = Math.max(1, Math.round(h * k));
    this.data = new Uint32Array(this.tw * this.th); this.fillStyle = 'rgb(0,0,0)';
    this.texSnap = true; // (every rectangle on whole texels: gfx.js snaps, runs of pixels as one rectangle)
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
  const thick = Math.max(F.thick, Math.floor(m)), runs = thick === 1 && snaps(ctx); // (texels a texel thick never overlap: their runs as rectangles, the same texels)
  for (const ch0 of String(str).toUpperCase()) {
    const wide = WIDE_GLYPHS[ch0];
    if (wide) {
      // (a button's own glyph, its rows in even blocks of whole texels, as wide as textWidth says it is)
      const b = Math.max(1, Math.round(F.h / 5)), cols = wide.rows[0].length, x0 = cx + Math.max(0, Math.floor((cols * k - cols * b) / 2)), y0 = oy + Math.round(wide.dy * b);
      col(ctx, c, a);
      wide.rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '1') ctx.texRect(x0 + i * b, y0 + j * b, x0 + (i + 1) * b, y0 + (j + 1) * b); });
      cx += Math.round((cols + 1) * k); continue;
    }
    if (runs) for (const R of glyphRuns(ch0, k)) ctx.texRect(cx + R[0], oy + R[1], cx + R[0] + R[2], oy + R[1] + R[3]);
    else for (const [gx, gy] of glyphTexels(ch0, k)) ctx.texRect(cx + gx, oy + gy, cx + gx + thick, oy + gy + thick);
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
  if (!snaps(ctx)) { for (const [x, y] of walk(Math.round(x0 * k), Math.round(y0 * k), Math.round(x1 * k), Math.round(y1 * k))) ctx.texRect(x, y, x + 1, y + 1); return; }
  // (a straight run of the texels, a row's or a column's, as one rectangle: the same texels, none twice)
  let ax = null, ay = 0, bx = 0, by = 0;
  const flush = () => { if (ax !== null) ctx.texRect(Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx) + 1, Math.max(ay, by) + 1); };
  for (const [x, y] of walk(Math.round(x0 * k), Math.round(y0 * k), Math.round(x1 * k), Math.round(y1 * k))) {
    if (ax !== null && y === by && ay === by && Math.abs(x - bx) === 1 && (ax === bx || Math.sign(x - bx) === Math.sign(bx - ax))) bx = x;
    else if (ax !== null && x === bx && ax === bx && Math.abs(y - by) === 1 && (ay === by || Math.sign(y - by) === Math.sign(by - ay))) by = y;
    else { flush(); ax = bx = x; ay = by = y; }
  }
  flush();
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

/**
 * HiCtx's idea over a real 2D context (the UI layer's): drawing laid out in UI units, k texels to a unit, every
 * rectangle and picture snapped to whole texels, so nothing on the layer is soft or finer than the grid. The context
 * keeps all of its own API (paths, clips, gradients, translate). `fine` sends gfx.js's text to the finer font (k >= 1.25).
 * Call it again to change k (the context's transform is then set to k).
 */
export function gridContext(g, k = 1) {
  if (!g.grid) installGrid(g);
  if (g._kept) g._kept.length = 0;
  g.k = k; g.hair = 0;
  g.setTransform(k, 0, 0, k, 0, 0);
  g.imageSmoothingEnabled = false;
  return g;
}
function installGrid(g) {
  g.grid = true;
  let m = null;
  const fill = g.fillRect.bind(g), draw = g.drawImage.bind(g);
  for (const n of ['translate', 'scale', 'rotate', 'transform', 'setTransform', 'resetTransform']) {
    if (typeof g[n] !== 'function') continue;
    const f = g[n].bind(g);
    g[n] = (...a) => { m = null; return f(...a); };
  }
  // (save leaves the transform as it is, and restore puts back the one of its save: the matrix read then is kept on a stack beside the context's own, not read again
  // with getTransform after every save and restore (a new DOMMatrix each time, most of this function's cost in a busy HUD: docs/engine/cpu-frame.md). A canvas whose
  // size was set since its save has lost its states, so then the matrix is read again, as is one after a restore with no save of ours to match.)
  const kept = [], cv = g.canvas;
  if (typeof g.save === 'function' && typeof g.restore === 'function') {
    const save = g.save.bind(g), restore = g.restore.bind(g);
    g.save = () => { kept.push(m, cv ? cv.width : 0, cv ? cv.height : 0); return save(); };
    g.restore = () => { const r = restore(); if (kept.length) { const h = kept.pop(), w = kept.pop(), was = kept.pop(); if (cv && (cv.width !== w || cv.height !== h)) { m = null; kept.length = 0; } else m = was; } else m = null; return r; };
  }
  g._kept = kept; // (emptied by gridContext: a frame's saves and restores that do not pair up are not carried into the next)
  const M = () => m || (m = g.getTransform());
  g.unturned = () => { const T = M(); return !(T.b || T.c); }; // (gfx.js snaps: rectangles land on whole texels only unturned)
  g.fillRect = (x, y, w, h) => {
    const T = M();
    if (T.b || T.c) return fill(x, y, w, h); // (turned: left as it is)
    const x0 = Math.round(x * T.a + T.e), y0 = Math.round(y * T.d + T.f), x1 = Math.round((x + w) * T.a + T.e), y1 = Math.round((y + h) * T.d + T.f);
    fill((x0 - T.e) / T.a, (y0 - T.f) / T.d, (x1 - x0) / T.a, (y1 - y0) / T.d);
  };
  g.drawImage = (img, ...a) => {
    const T = M();
    if (a.length === 8 || T.b || T.c) return draw(img, ...a);
    const [x, y, w = img.width, h = img.height] = a;
    const x0 = Math.round(x * T.a + T.e), y0 = Math.round(y * T.d + T.f), x1 = Math.round((x + w) * T.a + T.e), y1 = Math.round((y + h) * T.d + T.f);
    draw(img, (x0 - T.e) / T.a, (y0 - T.f) / T.d, (x1 - x0) / T.a, (y1 - y0) / T.d);
  };
  g.texRect = (x0, y0, x1, y1) => g.fillRect(x0 / g.k, y0 / g.k, (x1 - x0) / g.k, (y1 - y0) / g.k);
  g.fine = text;
}
