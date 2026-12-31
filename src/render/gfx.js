// Low-level pixel drawing for the 320×180 framebuffer. Everything snaps to
// whole pixels; colors are [r, g, b] arrays (0..255).

/** The picture's width: 320, or wider on a wider screen (FILL SCREEN: more of the world to the sides). Read it live. */
export let W = 320;
export const W_BASE = 320;
/** Set the picture's width (the app does, as the screen and the SCREEN option ask). */
export function setPictureWidth(w) { W = Math.max(W_BASE, Math.round(w)); }
export const H = 180;
export const PPM = 32; // pixels per meter inside the ship
export const FLOOR = 150; // floor line (screen y)
export const CEIL = 40; // ceiling line

export const hex = (h) => {
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const cl = (v) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v));
export const css = (c, a = 1) => (a >= 1 ? `rgb(${cl(c[0])},${cl(c[1])},${cl(c[2])})` : `rgba(${cl(c[0])},${cl(c[1])},${cl(c[2])},${a})`);
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
/**
 * Math.hypot of two or three numbers, the same double to the bit, made without its garbage: V8's own builtin (src/builtins/math.tq MathHypot, the
 * same steps since 2019: each |x| over the largest, their squares summed with Kahan's compensation, the root times the largest) writes the arguments
 * into a new array and boxes its result, about 160 bytes a call, which the galaxy map's 12,000 stars a frame and a world's map texels made garbage of
 * (docs/engine/cpu-frame2.md). tests/cpu-frame2.test.mjs holds these equal to Math.hypot on millions of numbers, the edge cases among them.
 */
export function hypot2(a, b) {
  a = Math.abs(a); b = Math.abs(b);
  if (a !== a || b !== b) return a === Infinity || b === Infinity ? Infinity : NaN; // (an infinity wins over a NaN, as in the builtin)
  const max = a > b ? a : b;
  if (max === Infinity) return Infinity;
  if (max === 0) return 0;
  let sum = 0, comp = 0, n = a / max, s = n * n - comp, p = sum + s;
  comp = (p - sum) - s; sum = p;
  n = b / max; s = n * n - comp; p = sum + s; comp = (p - sum) - s; sum = p;
  return Math.sqrt(sum) * max;
}
/** Math.hypot of three numbers, the same double to the bit, without its garbage (hypot2). */
export function hypot3(a, b, c) {
  a = Math.abs(a); b = Math.abs(b); c = Math.abs(c);
  let max = 0, nan = false;
  if (a !== a) nan = true; else if (a > max) max = a;
  if (b !== b) nan = true; else if (b > max) max = b;
  if (c !== c) nan = true; else if (c > max) max = c;
  if (max === Infinity) return Infinity;
  if (nan) return NaN;
  if (max === 0) return 0;
  let sum = 0, comp = 0, n = a / max, s = n * n - comp, p = sum + s;
  comp = (p - sum) - s; sum = p;
  n = b / max; s = n * n - comp; p = sum + s; comp = (p - sum) - s; sum = p;
  n = c / max; s = n * n - comp; p = sum + s; comp = (p - sum) - s; sum = p;
  return Math.sqrt(sum) * max;
}

/**
 * The grain the pixel drawing keeps to: 1, the picture's own pixels; or a render scale, so many of a canvas's pixels to
 * each of the picture's (walking with the voyage's own sky outside the glass: src/walk/render.js sets it round the 2D
 * scenes it draws there). Everything is still placed in the picture's terms; a pixel (px), a line, a disc's rows and a
 * rectangle's edges are the canvas's finer ones, and the scenes drawn a row or a column at a time step by GRAIN's.
 */
export let GRAIN = 1;
/** Set the grain (1 or more), returning the one it was (to put back after). */
export function setGrain(g) { const was = GRAIN; GRAIN = g > 1 ? g : 1; return was; }

export function rect(ctx, c, x, y, w, h, a = 1) {
  if (ctx.gpu && ctx.gpu.isGeoRec) return ctx.gpu.box(Math.round(x), Math.round(y), Math.round(w), Math.round(h), c, a); // (the galaxy map's recorder for the card, render/gpu/mapgeo-pack.js)
  ctx.fillStyle = css(c, a);
  if (ctx.hair > 1 && ((w === 1 && h >= 3) || (h === 1 && w >= 3))) { const q = 1 / ctx.hair; // (short ones are steps of a band, left whole)
    ctx.fillRect(Math.round(x), Math.round(y), w === 1 ? q : Math.round(w), h === 1 ? q : Math.round(h)); return; } // (the HUD's one-unit strokes: a texel thick)
  if (GRAIN === 1) ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  else { const g = GRAIN, x0 = Math.round(x * g), y0 = Math.round(y * g); ctx.fillRect(x0 / g, y0 / g, Math.round(w * g) / g, Math.round(h * g) / g); }
}
export function px(ctx, c, x, y, a = 1) {
  if (ctx.gpu && ctx.gpu.isGeoRec) return ctx.gpu.box(Math.round(x), Math.round(y), 1, 1, c, a);
  ctx.fillStyle = css(c, a);
  if (GRAIN === 1) ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
  else { const g = GRAIN; ctx.fillRect(Math.round(x * g) / g, Math.round(y * g) / g, 1 / g, 1 / g); }
}
/**
 * ctx.hair (the flight HUD's, on the UI layer finer than 1 texel a unit: src/flight/hudstyles/index.js): lines,
 * one-unit strokes and ellipses are a texel thick. ctx.k is the texels to a unit.
 */
export const grainOf = (ctx) => (ctx.hair > 1 ? ctx.hair : GRAIN); // (a number: a recorder's every property is a function)
/** One texel at a unit position (a dot of a thin curve: a whole unit where there is no finer grain). */
export function cell(ctx, c, x, y, a = 1) {
  const g = grainOf(ctx);
  ctx.fillStyle = css(c, a); ctx.fillRect(Math.round(x * g) / g, Math.round(y * g) / g, 1 / g, 1 / g);
}
/** A box's outline, a unit thick; on a finer grid a texel thick, its corners closed. */
export function frame(ctx, c, x, y, w, h, a = 1) {
  if (!(ctx.hair > 1)) { rect(ctx, c, x, y, w, 1, a); rect(ctx, c, x, y + h - 1, w, 1, a); rect(ctx, c, x, y + 1, 1, h - 2, a); rect(ctx, c, x + w - 1, y + 1, 1, h - 2, a); return; }
  const q = 1 / ctx.hair;
  ctx.fillStyle = css(c, a);
  ctx.fillRect(x, y, w, q); ctx.fillRect(x, y + h - q, w, q); ctx.fillRect(x, y + q, q, h - 2 * q); ctx.fillRect(x + w - q, y + q, q, h - 2 * q);
}
export function hline(ctx, c, x0, x1, y, a = 1) { rect(ctx, c, Math.min(x0, x1), y, Math.abs(x1 - x0) + 1, 1, a); }
export function vline(ctx, c, x, y0, y1, a = 1) { rect(ctx, c, x, Math.min(y0, y1), 1, Math.abs(y1 - y0) + 1, a); }

export function line(ctx, c, x0, y0, x1, y1, a = 1) {
  if (ctx.gpu && ctx.gpu.isGeoRec) return ctx.gpu.hard(x0, y0, x1, y1, c, a);
  // (stepped a pixel at a time: the grain's pixels)
  const g = grainOf(ctx), q = 1 / g;
  x0 = Math.round(x0 * g); y0 = Math.round(y0 * g); x1 = Math.round(x1 * g); y1 = Math.round(y1 * g);
  ctx.fillStyle = css(c, a);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  if (snaps(ctx)) { runLine(ctx, x0, y0, x1, y1, q, 2000 * g); return; } // (the same pixels, a straight run of them a rectangle: docs/deep-giant-perf/)
  for (let i = 0, n = 2000 * g; i < n; i++) {
    ctx.fillRect(x0 * q, y0 * q, q, q);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
}

/**
 * Whether ctx puts every rectangle on whole texels, unturned (hudfont.js's gridContext with no turn in its transform, its HiCtx): there a run
 * of pixels side by side in a row or a column can be filled as one rectangle and the pixels are the same ones (each rectangle's edges round
 * to the texels the pixels' own would, and they never overlap). Elsewhere (a plain canvas, a recorder) every pixel is still its own.
 */
export const snaps = (ctx) => ctx.texSnap === true || (ctx.grid === true && typeof ctx.unturned === 'function' && ctx.unturned() === true);
/** The Bresenham line from (x0, y0) to (x1, y1) in grain pixels (q = 1 / grain), its straight runs (a row's or a column's) one fillRect each. */
function runLine(ctx, x0, y0, x1, y1, q, n) {
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy, ax = x0, ay = y0, bx = x0, by = y0; // (the run so far: from a to b, along a row or a column)
  const flush = () => { const lx = Math.min(ax, bx), ly = Math.min(ay, by); ctx.fillRect(lx * q, ly * q, (Math.abs(bx - ax) + 1) * q, (Math.abs(by - ay) + 1) * q); };
  for (let i = 1; i < n; i++) {
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
    // (on along the run's own row or column, the next pixel joins it; else the run is filled and a new one begins)
    if (y0 === by && ay === by && x0 === bx + sx) bx = x0;
    else if (x0 === bx && ax === bx && y0 === by + sy) by = y0;
    else { flush(); ax = bx = x0; ay = by = y0; }
  }
  flush();
}
/** A glyph's lit pixels (rows of '0' and '1') as rectangles: each row's runs, a run joined with the same run in the rows under it. [[x, y, w, h]...], the same pixels, none twice. */
export function glyphRects(rows) {
  const out = [], open = new Map(); // (open: a run's "x,w" -> its rectangle, while the row before had it too)
  rows.forEach((r, j) => {
    const now = new Map();
    for (let i = 0; i < r.length;) {
      if (r[i] !== '1') { i++; continue; }
      let e = i;
      while (e < r.length && r[e] === '1') e++;
      const key = `${i},${e - i}`, R = open.get(key);
      if (R) { R[3]++; now.set(key, R); } else { const N = [i, j, e - i, 1]; out.push(N); now.set(key, N); }
      i = e;
    }
    open.clear();
    for (const [k, v] of now) open.set(k, v);
  });
  return out;
}
const GLYPH_RECTS = new Map();
const rectsOfGlyph = (key, rows) => { let R = GLYPH_RECTS.get(key); if (!R) GLYPH_RECTS.set(key, (R = glyphRects(rows))); return R; };
/**
 * The HUD's text as pictures (docs/deep-giant-perf/README.md, the second round): a string drawn again and again on the UI layer was a few dozen fillRects every frame (some two thousand
 * a frame in a giant's air), each an op the browser replays. Where it is certain to come out the same pixels, a string seen in two frames is drawn once into a little canvas of its own
 * (its glyphs' rectangles, as text() lays them) and laid on with one drawImage, one texel to one texel. Only on a real 2D context with the UI layer's snapping (gridContext, unturned) at a
 * whole number of texels to a unit and a whole-texel offset, a flat fill (a faded string's picture is drawn in its faded color, so the picture holds the premultiplied pixels the
 * rectangles would blend: not through globalAlpha, which rounds differently), the context itself not faded, blended other than over, filtered or shadowed: there a picture laid on
 * whole texels with no smoothing is its pixels exactly, as the rectangles were (tools/hud-text-runs-check.mjs, byte for byte in Chromium). Anywhere else (a recorder, a stand-in, a
 * fraction of a texel) null: the rectangles as before.
 */
const realCtx = (ctx) => (typeof CanvasRenderingContext2D !== 'undefined' && ctx instanceof CanvasRenderingContext2D) || (typeof OffscreenCanvasRenderingContext2D !== 'undefined' && ctx instanceof OffscreenCanvasRenderingContext2D);
const runCanvas = (w, h) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : null);
/** The cache (real: which contexts it is used on, canvas: how its pictures are made; a test puts its own in), and its counts. */
export const TEXT_RUNS = { max: 384, made: 0, drawn: 0, seen: new Map(), runs: new Map(), real: realCtx, canvas: runCanvas };
/** The texels to a unit where pictures may stand in for ctx's rectangles in fill (the conditions above), else 0. */
function pictureScale(ctx, fill) {
  if (!TEXT_RUNS.real(ctx) || ctx.grid !== true || ctx.texSnap === true || typeof ctx.getTransform !== 'function' || !ctx.canvas || ctx.globalAlpha !== 1 || ctx.globalCompositeOperation !== 'source-over') return 0;
  if ((ctx.filter && ctx.filter !== 'none') || ctx.shadowBlur > 0 || (ctx.shadowColor && ctx.shadowColor !== 'rgba(0, 0, 0, 0)' && (ctx.shadowOffsetX || ctx.shadowOffsetY)) || ctx.imageSmoothingEnabled) return 0;
  const T = ctx.getTransform(), k = T.a;
  if (T.b || T.c || T.d !== k || !(k >= 1) || k !== Math.round(k) || T.e !== Math.round(T.e) || T.f !== Math.round(T.f) || typeof fill !== 'string' || !/^(#[0-9a-f]{6}|rgba?\()/i.test(fill)) return 0;
  return k;
}
/**
 * The picture for `key` drawn in fill on ctx, or null (the rectangles then, as before): made the second time it is asked for, from layout() { rects ([x, y, w, h] in units, any
 * origin), x0, y0, x1, y1 (the least box to keep, units), ...more kept with it }. { cv, x0, y0, w, h, ... }: laid on at (x + x0, y + y0), w by h units.
 */
function pictureOf(ctx, fill, key, layout) {
  const R = TEXT_RUNS, k = pictureScale(ctx, fill);
  if (!k) return null;
  key = `${k}|${fill}|${key}`;
  let pic = R.runs.get(key);
  if (pic) { R.runs.delete(key); R.runs.set(key, pic); R.drawn++; return pic; } // (most recent last: the oldest goes first)
  const n = (R.seen.get(key) || 0) + 1;
  if (n < 2) { if (R.seen.size > R.max * 4) R.seen.clear(); R.seen.set(key, n); return null; } // (the first time: drawn as rectangles; numbers that change every frame never make one)
  R.seen.delete(key);
  const L = layout();
  let { x0 = 0, y0 = 0, x1 = 1, y1 = 1 } = L;
  for (const Q of L.rects) { x0 = Math.min(x0, Q[0]); y0 = Math.min(y0, Q[1]); x1 = Math.max(x1, Q[0] + Q[2]); y1 = Math.max(y1, Q[1] + Q[3]); }
  const cv = R.canvas((x1 - x0) * k, (y1 - y0) * k), g = cv && cv.getContext('2d');
  if (!g || typeof g.fillRect !== 'function') return null;
  g.fillStyle = fill;
  for (const Q of L.rects) g.fillRect((Q[0] - x0) * k, (Q[1] - y0) * k, Q[2] * k, Q[3] * k);
  pic = { ...L, rects: null, cv, x0, y0, w: x1 - x0, h: y1 - y0 };
  R.runs.set(key, pic); R.made++;
  if (R.runs.size > R.max) R.runs.delete(R.runs.keys().next().value);
  return pic;
}
/** A string's picture (text() lays it on at its left, its top + y0, and goes on by adv), or null. */
export function textRunOf(ctx, str, fill) {
  return pictureOf(ctx, fill, `t|${str}`, () => {
    // its rectangles, as text() lays them (a button's glyph a pixel at a time), and how far it goes on
    const rects = [];
    let cx = 0;
    for (const ch of str.toUpperCase()) {
      const w = WIDE_GLYPHS[ch];
      if (w) { w.rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '1') rects.push([cx + i, w.dy + j, 1, 1]); }); cx += r0(w); continue; }
      const g = GLYPHS[ch] ? ch : ' ';
      for (const Q of rectsOfGlyph(g, GLYPH_ROWS(GLYPHS[g]))) rects.push([cx + Q[0], Q[1], Q[2], Q[3]]);
      cx += 4;
    }
    return { rects, x0: 0, y0: 0, x1: 1, y1: 5, adv: cx };
  });
}

/** Filled pixel disc (its rows the grain's). */
export function disc(ctx, c, cx, cy, r, a = 1) {
  ctx.fillStyle = css(c, a);
  const g = grainOf(ctx), q = 1 / g, R = Math.max(0.5, r) * g, X = cx * g, Y = cy * g;
  for (let y = -Math.ceil(R); y <= Math.ceil(R); y++) {
    const w = Math.floor(Math.sqrt(Math.max(0, R * R - y * y)));
    if (R * R - y * y < 0) continue;
    ctx.fillRect(Math.round(X - w) * q, Math.round(Y + y) * q, (2 * w + 1) * q, q);
  }
}

/** Soft additive glow (uses a radial gradient; call with ctx.globalCompositeOperation = 'lighter' for light). */
export function glow(ctx, c, cx, cy, r, a = 1) {
  if (r <= 0) return;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  g.addColorStop(0, css(c, a));
  g.addColorStop(1, css(c, 0));
  ctx.fillStyle = g;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
}

// Deterministic hash noise (renderer-side; never touches the sim RNG).
export function hash(x, y = 0, s = 0) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(s | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function strHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}

const lerp = (a, b, t) => a + (b - a) * t;
const sm = (t) => t * t * (3 - 2 * t);
/** 3D value noise in [0,1). */
export function noise3(x, y, z, s = 0) {
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
  const tx = sm(x - x0), ty = sm(y - y0), tz = sm(z - z0);
  // (the eight corners' hashes written out: a closure made on every call was the game's biggest allocation, tens of MB a second in flight; the same integers, the same result: docs/engine/cpu-frame.md)
  const a0 = x0 + z0 * 7919, a1 = x0 + (z0 + 1) * 7919, y1 = y0 + 1;
  // (and hash(x, y, s) itself written out for each, the same integer steps in the same order: called, where V8 had spent its inlining budget on the
  // callers (terrain.js shape, celestial.js rockColor), each hash boxed its double, half of a world's map's garbage: docs/engine/cpu-frame2.md)
  const hy0 = Math.imul(y0 | 0, 668265263), hy1 = Math.imul(y1 | 0, 668265263), hs = Math.imul(s | 0, 2147483647);
  let h = (Math.imul(a0 | 0, 374761393) + hy0 + hs) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); const c000 = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  h = (Math.imul((a0 + 1) | 0, 374761393) + hy0 + hs) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); const c100 = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  h = (Math.imul(a0 | 0, 374761393) + hy1 + hs) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); const c010 = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  h = (Math.imul((a0 + 1) | 0, 374761393) + hy1 + hs) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); const c110 = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  h = (Math.imul(a1 | 0, 374761393) + hy0 + hs) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); const c001 = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  h = (Math.imul((a1 + 1) | 0, 374761393) + hy0 + hs) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); const c101 = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  h = (Math.imul(a1 | 0, 374761393) + hy1 + hs) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); const c011 = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  h = (Math.imul((a1 + 1) | 0, 374761393) + hy1 + hs) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); const c111 = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  return lerp(lerp(lerp(c000, c100, tx), lerp(c010, c110, tx), ty), lerp(lerp(c001, c101, tx), lerp(c011, c111, tx), ty), tz);
}
export function fbm3(x, y, z, s = 0, oct = 3) {
  let a = 0.5, f = 1, v = 0, n = 0;
  // (each octave noise3(x * f, y * f, z * f, s + i * 31) written out, its steps and their order the same, so the same doubles: called, its three
  // coordinates and its answer were boxed every octave where V8 left it uninlined, a quarter of a world's map's garbage: docs/engine/cpu-frame2.md)
  for (let i = 0; i < oct; i++) {
    const X = x * f, Y = y * f, Z = z * f, S = s + i * 31;
    const x0 = Math.floor(X), y0 = Math.floor(Y), z0 = Math.floor(Z);
    const tx = sm(X - x0), ty = sm(Y - y0), tz = sm(Z - z0);
    const a0 = x0 + z0 * 7919, a1 = x0 + (z0 + 1) * 7919, y1 = y0 + 1;
    const hy0 = Math.imul(y0 | 0, 668265263), hy1 = Math.imul(y1 | 0, 668265263), hs = Math.imul(S | 0, 2147483647);
    let h = (Math.imul(a0 | 0, 374761393) + hy0 + hs) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); const c000 = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    h = (Math.imul((a0 + 1) | 0, 374761393) + hy0 + hs) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); const c100 = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    h = (Math.imul(a0 | 0, 374761393) + hy1 + hs) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); const c010 = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    h = (Math.imul((a0 + 1) | 0, 374761393) + hy1 + hs) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); const c110 = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    h = (Math.imul(a1 | 0, 374761393) + hy0 + hs) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); const c001 = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    h = (Math.imul((a1 + 1) | 0, 374761393) + hy0 + hs) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); const c101 = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    h = (Math.imul(a1 | 0, 374761393) + hy1 + hs) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); const c011 = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    h = (Math.imul((a1 + 1) | 0, 374761393) + hy1 + hs) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); const c111 = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    v += a * lerp(lerp(lerp(c000, c100, tx), lerp(c010, c110, tx), ty), lerp(lerp(c001, c101, tx), lerp(c011, c111, tx), ty), tz);
    n += a; a *= 0.5; f *= 2.03;
  }
  return v / n;
}
export function noise1(x, s = 0) {
  const x0 = Math.floor(x);
  return lerp(hash(x0, 0, s), hash(x0 + 1, 0, s), sm(x - x0));
}

// 3×5 pixel font for diegetic signage, monitors and terminals.
export const GLYPHS = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
  F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010',
  K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '010101101101010',
  P: '110101110100100', Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
  Z: '111001010100111', 0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110',
  4: '101101111001001', 5: '111100110001110', 6: '011100111101111', 7: '111001010010010', 8: '111101111101111',
  9: '111101111001110', '-': '000000111000000', ':': '000010000010000', '.': '000000000000010', '/': '001001010100100',
  '%': '101001010100101', '+': '000010111010000', ' ': '000000000000000', '>': '100010001010100', '_': '000000000000111',
  '(': '010100100100010', ')': '010001001001010', '[': '110100100100110', ']': '011001001001011', '<': '001010100010001', '·': '000000010000000', '°': '111101111000000', ',': '000000000010100', "'": '010010000000000', '?': '110001010000010', '!': '010010010000010', '&': '010101010101011',
};
/**
 * Wider glyphs, for a controller's buttons (src/ui/controls.js, BUTTON_STYLES): PlayStation's cross, circle, square and
 * triangle (5 × 5), and a face button by where it sits, as Nintendo draws it: four dots in a diamond, the one meant
 * bigger (7 × 7, standing a pixel above and below the line). In the private use area, so no text ever has them
 * by chance. { rows, dy (from the line's top) }.
 */
export const WIDE_GLYPHS = {
  '\uE000': { rows: ['10001', '01010', '00100', '01010', '10001'], dy: 0 }, // ✕
  '\uE001': { rows: ['01110', '10001', '10001', '10001', '01110'], dy: 0 }, // ○
  '\uE002': { rows: ['11111', '10001', '10001', '10001', '11111'], dy: 0 }, // □
  '\uE003': { rows: ['00100', '01010', '01010', '10001', '11111'], dy: 0 }, // △
  '\uE030': { rows: ['00100', '01010', '10001', '01110', '01110'], dy: 0 }, // ⇧ (the Shift key in a prompt: SHIFT+L reads as this and L; controls.js promptOf)
};
// the diamonds: each button a single dot, the one meant a bigger, round one (a plus, at this size)
{
  const C = { bottom: [3, 5], right: [5, 3], left: [1, 3], top: [3, 1] };
  ['bottom', 'right', 'left', 'top'].forEach((which, n) => {
    const g = Array.from({ length: 7 }, () => Array(7).fill('0'));
    for (const [k, [x, y]] of Object.entries(C)) {
      g[y][x] = '1';
      if (k === which) for (const [dx, dy] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) g[y + dy][x + dx] = '1';
    }
    WIDE_GLYPHS[String.fromCharCode(0xe010 + n)] = { rows: g.map((r) => r.join('')), dy: -1 };
  });
}
const glyphW = (ch) => (WIDE_GLYPHS[ch] ? WIDE_GLYPHS[ch].rows[0].length + 1 : 4);
export function text(ctx, str, x, y, c, a = 1) {
  if (ctx.gpu === ctx && ctx.isGeoRec && ctx.text && !ctx.capturing) return ctx.text(str, x, y, c, a, (cap) => { cap.capturing = true; try { return text(cap, str, x, y, c, a); } finally { cap.capturing = false; } }); // (the galaxy map's recorder for the card: a string's texels worked out once, render/gpu/mapgeo-pack.js GeoRec.text)
  if (ctx.gpu && ctx.gpu.isGeoRec && ctx.gpu.k >= 1.25) return ctx.gpu.fineText(ctx.gpu, str, x, y, c, a); // (the galaxy map's recorder for the card on a finer UI: the stroke font's texels, recorded)
  if (ctx.fine && ctx.k >= 1.25) return ctx.fine(ctx, str, x, y, c, a); // (the UI layer finer than 1 texel a unit: hudfont.js's finer font, the same advance)
  ctx.fillStyle = css(c, a);
  let cx = Math.round(x);
  if (snaps(ctx)) { // (each glyph's pixels a few rectangles, the same pixels: docs/deep-giant-perf/)
    const Y = Math.round(y);
    const run = textRunOf(ctx, String(str), ctx.fillStyle); // (a string drawn in two frames: one picture of its pixels, laid on whole texels: textRunOf)
    if (run) { ctx.drawImage(run.cv, cx, Y + run.y0, run.w, run.h); return cx + run.adv; }
    for (const ch of String(str).toUpperCase()) {
      const w = WIDE_GLYPHS[ch];
      if (w) { w.rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '1') ctx.fillRect(cx + i, Y + w.dy + j, 1, 1); }); cx += r0(w); continue; } // (a button's glyph, rare: as it was)
      const g = GLYPHS[ch] ? ch : ' ';
      for (const R of rectsOfGlyph(g, GLYPH_ROWS(GLYPHS[g]))) ctx.fillRect(cx + R[0], Y + R[1], R[2], R[3]);
      cx += 4;
    }
    return cx;
  }
  for (const ch of String(str).toUpperCase()) {
    const w = WIDE_GLYPHS[ch];
    if (w) { w.rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) if (r[i] === '1') ctx.fillRect(cx + i, Math.round(y) + w.dy + j, 1, 1); }); cx += r0(w); continue; }
    const g = GLYPHS[ch] || GLYPHS[' '];
    for (let i = 0; i < 15; i++) if (g[i] === '1') ctx.fillRect(cx + (i % 3), Math.round(y) + Math.floor(i / 3), 1, 1);
    cx += 4;
  }
  return cx;
}
const r0 = (w) => w.rows[0].length + 1;
const GLYPH_ROWS = (g) => [g.slice(0, 3), g.slice(3, 6), g.slice(6, 9), g.slice(9, 12), g.slice(12, 15)];
/**
 * An ellipse's outline in whole pixels, one pixel wide, no smoothing (the midpoint algorithm): the pixel look, where a
 * canvas stroke would be a soft, fine line. Center and radii rounded to whole pixels.
 */
export function pixelEllipse(ctx, c, cx, cy, rx, ry, a = 1) {
  const g = ctx.hair > 1 ? ctx.hair : 1, q = 1 / g; // (on the HUD's finer grid: the same ellipse, its pixels texels)
  cx = Math.round(Math.round(cx) * g); cy = Math.round(Math.round(cy) * g); rx = Math.max(1, Math.round(Math.max(1, Math.round(rx)) * g)); ry = Math.max(1, Math.round(Math.max(1, Math.round(ry)) * g));
  ctx.fillStyle = css(c, a);
  // (where rectangles snap, gfx.js snaps: each row's runs of the outline one rectangle, the same pixels, each once; on the UI layer, an outline drawn in two frames one picture)
  if (snaps(ctx)) {
    const R = ellipseRuns(rx, ry);
    const pic = g === 1 ? pictureOf(ctx, ctx.fillStyle, `e|${rx}|${ry}`, () => ({ rects: R.map(([x, y, w]) => [x, y, w, 1]), x0: -rx, y0: -ry, x1: rx + 1, y1: ry + 1 })) : null;
    if (pic) { ctx.drawImage(pic.cv, cx + pic.x0, cy + pic.y0, pic.w, pic.h); return; }
    for (const [x, y, w] of R) ctx.fillRect((cx + x) * q, (cy + y) * q, w * q, q);
    return;
  }
  for (const [x, y] of ellipsePixels(rx, ry)) ctx.fillRect((cx + x) * q, (cy + y) * q, q, q);
}
/** The midpoint ellipse's pixels round (0, 0), each once, in the order they are found: [[x, y]...]. */
function ellipsePixels(rx, ry) {
  const out = [], seen = new Set(), put = (x, y) => { const k = (x + 4096) * 16384 + (y + 4096); if (seen.has(k)) return; seen.add(k); out.push([x, y]); };
  const four = (x, y) => { put(x, y); put(-x, y); put(x, -y); put(-x, -y); };
  const a2 = rx * rx, b2 = ry * ry;
  let x = 0, y = ry, d = b2 - a2 * ry + a2 / 4;
  while (b2 * x <= a2 * y) { four(x, y); if (d < 0) d += b2 * (2 * x + 3); else { d += b2 * (2 * x + 3) + a2 * (-2 * y + 2); y--; } x++; }
  d = b2 * (x + 0.5) ** 2 + a2 * (y - 1) ** 2 - a2 * b2;
  while (y >= 0) { four(x, y); if (d > 0) d += a2 * (-2 * y + 3); else { d += b2 * (2 * x + 2) + a2 * (-2 * y + 3); x++; } y--; }
  return out;
}
const ELL_RUNS = new Map();
/** The outline's runs round (0, 0), each row's neighbors joined: [[x, y, w]...] (kept by radii: the HUD's rings are the same few every frame). */
export function ellipseRuns(rx, ry) {
  const key = rx * 65536 + ry;
  let R = ELL_RUNS.get(key);
  if (R) return R;
  const rows = new Map();
  for (const [x, y] of ellipsePixels(rx, ry)) { let r = rows.get(y); if (!r) rows.set(y, (r = [])); r.push(x); }
  R = [];
  for (const [y, xs] of rows) {
    xs.sort((p, r) => p - r);
    for (let i = 0; i < xs.length;) { let e = i; while (e + 1 < xs.length && xs[e + 1] === xs[e] + 1) e++; R.push([xs[i], y, xs[e] - xs[i] + 1]); i = e + 1; }
  }
  if (ELL_RUNS.size > 256) ELL_RUNS.clear();
  ELL_RUNS.set(key, R);
  return R;
}
/** An ellipse filled in whole pixels, row by row (its edge stepped, not smoothed). */
export function pixelEllipseFill(ctx, c, cx, cy, rx, ry, a = 1) {
  ctx.fillStyle = css(c, a);
  const g = ctx.hair > 1 ? ctx.hair : 1, q = 1 / g;
  cx = Math.round(Math.round(cx) * g); cy = Math.round(Math.round(cy) * g); rx *= g; ry *= g;
  for (let y = -Math.round(ry); y <= Math.round(ry); y++) { const k = y / ry, w = Math.round(rx * Math.sqrt(Math.max(0, 1 - k * k))); ctx.fillRect((cx - w) * q, (cy + y) * q, (2 * w + 1) * q, q); }
}
/** A line of hints with its items set apart: where two spaces ran them together, a dot between. */
let hintFn = null;
/** A pass over every hint line before it's drawn (controls.js's: with a controller connected, keys named as its buttons). */
export const setHintFn = (f) => { hintFn = f; };
export const sep = (str) => (hintFn ? hintFn(String(str)) : String(str)).replace(/ {2,}/g, ' · ');
export const textWidth = (str) => { let n = 0; for (const ch of String(str)) n += glyphW(ch); return n - 1; };
/**
 * A heading, underlined in the HUD's style (the lead under a target's name: a line a pixel tall two below the letters,
 * the text's own color, a little faint), as wide as the text.
 */
export function heading(ctx, str, x, y, c, a = 1) {
  text(ctx, str, x, y, c, a);
  rect(ctx, c, Math.round(x), Math.round(y) + 7, textWidth(str), 1, 0.6 * a);
}
/** Words into lines no wider than w pixels (the pixel font's own widths: some letters are wider than 4). */
export function wrapPx(s, w) {
  const out = [];
  let cur = '';
  for (const word of String(s).split(/\s+/)) {
    const t = cur ? `${cur} ${word}` : word;
    if (cur && textWidth(t) > w) { out.push(cur); cur = word; } else cur = t;
  }
  if (cur) out.push(cur);
  return out;
}
/** A string cut to no wider than w pixels, ending in a point if it was cut. */
export function cutPx(s, w) {
  s = String(s);
  if (textWidth(s) <= w) return s;
  while (s.length > 1 && textWidth(`${s}.`) > w) s = s.slice(0, -1);
  return `${s}.`;
}
