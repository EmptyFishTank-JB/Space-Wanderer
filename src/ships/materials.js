// A hull's finishes: each a small palette-indexed tile (16×16, or 32×16 for an
// instrument face laid once across its display), expanded into the rasters'
// texture shape { w, h, data (packed RGBA), wrap }, nearest texel, so the
// pixels stay pixels. A face's texels come from a planar projection in its own
// plane (its first edge one way, square to it the other), a tile every
// tileMeters, or the whole tile once across the face ('fit'). Glass is a
// dither of its tint over what's beyond, a pixel in four, which reads as smoked
// glass at 320×180. Each finish also has its average color, for a face too far
// off to show its texels, and a glow (it lights itself). Pure: no DOM.
import { pack } from '../walk/raster.js';

const hexRGB = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const sub = (a, b) => a.map((v, i) => v - b[i]);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const len = (a) => Math.hypot(...a);
const unit = (v) => { const l = len(v) || 1; return v.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

const sets = new WeakMap();
/** The finishes of a material atlas ({ [id]: { palette, tile, tileMeters, projection, emissive, alpha } }), expanded once. */
export function materialSet(atlas) {
  let s = sets.get(atlas);
  if (s) return s;
  const out = {};
  for (const [id, m] of Object.entries(atlas)) {
    const h = m.tile.length, w = m.tile[0].length, data = new Uint32Array(w * h), sum = [0, 0, 0];
    const glass = (m.alpha ?? (id === 'glass' ? 0.3 : 1)) < 0.99;
    m.tile.forEach((row, y) => [...row].forEach((ch, x) => {
      let c = hexRGB(m.palette[ch] || '#ff00ff');
      sum[0] += c[0]; sum[1] += c[1]; sum[2] += c[2];
      if (glass) c = c.map((v, k) => v + ([74, 135, 155][k] - v) * 0.35);
      data[y * w + x] = pack(c);
    }));
    // glass: a fine dither of its tint (a texel in nine, a centimeter and a half each) over what's beyond, laid by the meter
    let tex = { w, h, data, wrap: m.projection !== 'fit' }, per = 1 / (m.tileMeters || 1);
    if (glass) {
      const t = [74, 135, 155].map((v, k) => Math.round(v * 0.65 + (sum[k] / (w * h)) * 0.35)), g = new Uint32Array(9);
      g[4] = pack(t);
      tex = { w: 3, h: 3, data: g, wrap: true }; per = 1 / 0.045;
    }
    out[id] = {
      id, tex, avg: sum.map((v) => Math.round(v / (w * h))), glow: m.emissive || 0,
      fit: m.projection === 'fit' && !glass, per, glass, label: m.label || id,
    };
  }
  s = { byId: out, get: (id) => out[id] || out.steel || Object.values(out)[0] };
  sets.set(atlas, s);
  return s;
}

/** The light a face takes from its own facing, when it isn't given one (as the proposal shades its faces). */
export const faceShade = (n) => 0.65 + Math.abs(n[0]) * 0.1 + Math.abs(n[1]) * 0.04 + Math.abs(n[2]) * 0.22;

/**
 * A face's texels, one [u, v] a point: projected in the plane of the points its texture is laid on (tv, else its own),
 * a tile every tileMeters (times the face's scale), or the tile once across them ('fit'). Null for a face with no plane.
 */
export function uvsOf(f, mat) {
  const ref = f.tv || f.pts, o = ref[0];
  const e = ref.slice(1).map((p) => sub(p, o)).find((d) => len(d) > 1e-5);
  if (!e) return null;
  const u = unit(e), nn = ref.slice(2).map((p) => cross(u, sub(p, o))).find((n) => len(n) > 1e-5);
  if (!nn) return null;
  const n = unit(nn), v = cross(n, u), T = mat.tex;
  const proj = (p) => { const l = sub(p, o); return [dot(l, u), dot(l, v)]; };
  const uv = f.pts.map(proj);
  if (mat.fit) {
    const rr = ref.map(proj), lo = [0, 1].map((k) => Math.min(...rr.map((p) => p[k]))), hi = [0, 1].map((k) => Math.max(...rr.map((p) => p[k])));
    return uv.map((q) => [Math.max(0.001, Math.min(0.999, (q[0] - lo[0]) / (hi[0] - lo[0] || 1))) * T.w, Math.max(0.001, Math.min(0.999, (hi[1] - q[1]) / (hi[1] - lo[1] || 1))) * T.h]);
  }
  const k = (f.scale ?? 1) * mat.per;
  return uv.map((q) => [q[0] * k * T.w, q[1] * k * T.h]);
}
