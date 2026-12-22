// The flight HUD's shapes on the HUD's pixel grid (docs/hud/pixel-grid/README.md), in place of canvas paths and
// gradients, which would be soft: filled polygons and ovals in whole texels, and gradient patches put through the
// picture palette's own ordered dither (src/render/post.js). All in UI units; the grain is the context's (ctx.k texels
// to a unit; a plain context: the picture's pixel). Pure apart from the gradient's cached canvas.
import { css, GRAIN } from '../render/gfx.js';
import { BAYER } from '../render/post.js';

/** The texels to a UI unit a context draws at. */
export const gridOf = (ctx) => (ctx.texRect && ctx.k > 0 ? ctx.k : GRAIN);

/** A polygon [[x, y]...] filled, a texel row at a time (a texel is in when its middle is). */
export function polyFill(ctx, c, pts, a = 1) {
  const g = gridOf(ctx), P = pts.map(([x, y]) => [x * g, y * g]);
  let lo = Infinity, hi = -Infinity;
  for (const [, y] of P) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
  ctx.fillStyle = css(c, a);
  for (let y = Math.floor(lo); y < Math.ceil(hi); y++) {
    const m = y + 0.5, xs = [];
    for (let i = 0; i < P.length; i++) {
      const [ax, ay] = P[i], [bx, by] = P[(i + 1) % P.length];
      if ((ay <= m && by > m) || (by <= m && ay > m)) xs.push(ax + ((m - ay) / (by - ay)) * (bx - ax));
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const x0 = Math.ceil(xs[i] - 0.5), x1 = Math.ceil(xs[i + 1] - 0.5);
      if (x1 > x0) ctx.fillRect(x0 / g, y / g, (x1 - x0) / g, 1 / g);
    }
  }
}
/** An oval filled in whole texels, never less than one (a rock on the radar). */
export function ovalFill(ctx, c, cx, cy, rx, ry, a = 1) {
  const g = gridOf(ctx), X = cx * g, Y = cy * g, RX = rx * g, RY = ry * g;
  ctx.fillStyle = css(c, a);
  let n = 0;
  for (let y = Math.floor(Y - RY); y <= Math.floor(Y + RY); y++) {
    const dy = (y + 0.5 - Y) / RY;
    if (Math.abs(dy) > 1) continue;
    const w = RX * Math.sqrt(1 - dy * dy), x0 = Math.ceil(X - w - 0.5), x1 = Math.ceil(X + w - 0.5);
    if (x1 > x0) { ctx.fillRect(x0 / g, y / g, (x1 - x0) / g, 1 / g); n++; }
  }
  if (!n) ctx.fillRect(Math.floor(X) / g, Math.floor(Y) / g, 1 / g, 1 / g);
}

/** The dither's steps of alpha and of color. */
const A_STEPS = 16, C_STEP = 8;
/**
 * A color ramp's value ([r, g, b, a], a 0..1) at texel (i, j) through the 4 x 4 ordered dither: alpha in sixteenths,
 * the color in steps of 8, each texel taking the step below or above by its place in the pattern.
 */
export function dithered([r, g, b, a], i, j) {
  const th = (BAYER[4][((j & 3) << 2) | (i & 3)] + 0.5) / 16;
  const q = (v, step) => Math.max(0, Math.min(255, Math.floor(v / step + th) * step));
  return [q(r, C_STEP), q(g, C_STEP), q(b, C_STEP), Math.min(1, Math.floor(a * A_STEPS + th) / A_STEPS)];
}
const patches = new Map();
/**
 * A gradient patch at (x, y), w x h units: at(u, v) the ramp's [r, g, b, a] at a point of the patch (in its own units),
 * or null outside its shape. Painted once a texel, dithered, into a canvas kept by `key` (which must say everything the
 * picture depends on); where there is no canvas (a test), in rows.
 */
export function ditherPatch(ctx, key, x, y, w, h, at) {
  const g = gridOf(ctx), tw = Math.max(1, Math.round(w * g)), th = Math.max(1, Math.round(h * g)), k = `${key}|${tw}x${th}`;
  let cv = patches.get(k);
  if (!cv && ctx.drawImage && typeof ImageData !== 'undefined' && (typeof OffscreenCanvas !== 'undefined' || typeof document !== 'undefined')) {
    const data = new Uint8ClampedArray(tw * th * 4);
    for (let j = 0; j < th; j++) for (let i = 0; i < tw; i++) {
      const v = at((i + 0.5) / g, (j + 0.5) / g);
      if (!v) continue;
      const [r, gg, b, a] = dithered(v, i, j), q = (j * tw + i) * 4;
      data[q] = r; data[q + 1] = gg; data[q + 2] = b; data[q + 3] = a * 255;
    }
    cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(tw, th) : Object.assign(document.createElement('canvas'), { width: tw, height: th });
    cv.getContext('2d').putImageData(new ImageData(data, tw, th), 0, 0);
    patches.set(k, cv);
    if (patches.size > 24) patches.delete(patches.keys().next().value);
  }
  if (cv) { ctx.drawImage(cv, x, y, tw / g, th / g); return; }
  for (let v = 0; v < h; v++) { const p = at(w / 2, v + 0.5); if (p) { ctx.fillStyle = css(p, p[3]); ctx.fillRect(x, y + v, w, 1); } }
}
/** A vertical ramp's [r, g, b, a] at t (0..1) from stops [[t, [r, g, b, a]]...]. */
export function ramp(stops, t) {
  if (t <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [t1, c1] = stops[i], [t0, c0] = stops[i - 1];
    if (t <= t1) { const f = (t - t0) / (t1 - t0 || 1); return c0.map((v, k) => v + (c1[k] - v) * f); }
  }
  return stops[stops.length - 1][1];
}
