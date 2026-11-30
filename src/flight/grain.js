// The ground's grain, close up: a small grayscale detail laid over the
// ground's own colors near the eye (128 is the color as it is), tiling, made
// once per kind of world. Fractal, so laid at a finer scale on each nearer
// ring of the ground's mesh it looks the same at every scale and the ground
// keeps showing more as you come down: pebbles and cracks on rock, crazing on
// ice, a speckle of growth on a living world, ripples of dust on a desert.
// Pure: no DOM.
import { hash } from '../render/gfx.js';

export const GRAIN = 64; // texels a side
const cache = new Map();

/** Value noise that wraps at period p (texel units), smooth. */
function wrapNoise(x, y, p, seed) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  const h = (i, j) => hash(((i % p) + p) % p, ((j % p) + p) % p, seed);
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = h(x0, y0) + (h(x0 + 1, y0) - h(x0, y0)) * sx, b = h(x0, y0 + 1) + (h(x0 + 1, y0 + 1) - h(x0, y0 + 1)) * sx;
  return a + (b - a) * sy;
}

/** The grain for a kind of world (its type): { w, h, data: Uint8Array }, wrapping. */
export function grainFor(type = 'rocky') {
  if (cache.has(type)) return cache.get(type);
  const N = GRAIN, data = new Uint8Array(N * N), seed = type.length * 131 + type.charCodeAt(0);
  const icy = type === 'icy' || type === 'ammonia', alive = type === 'earth_like', metal = type === 'high_metal' || type === 'metal_rich';
  const contrast = icy ? 46 : alive ? 62 : 70;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    // octaves from a quarter of the tile down to two texels, each weaker by about half
    let n = 0, amp = 1, tot = 0;
    for (let o = 0, f = 4; f <= 32; o++, f *= 2) { n += wrapNoise((x / N) * f, (y / N) * f, f, seed + o) * amp; tot += amp; amp *= 0.58; }
    n /= tot;
    let v = 128 + (n - 0.5) * 2 * contrast;
    // cracks: where a ridged noise is near its crest, a thin dark line
    const r = Math.abs(wrapNoise((x / N) * 8, (y / N) * 8, 8, seed + 20) - 0.5);
    if (r < (icy ? 0.022 : 0.014)) v -= icy ? 34 : 40;
    // stones: a few bright pebbles with a shadow below each; growth: a fine speckle
    const hh = hash(x, y, seed + 30);
    if (!alive && hh > (metal ? 0.985 : 0.978)) v += 42;
    else if (!alive && hash(x, y - 1, seed + 30) > 0.978) v -= 30;
    if (alive && hh > 0.86) v += (hash(x, y, seed + 31) - 0.5) * 60;
    data[y * N + x] = Math.max(40, Math.min(230, Math.round(v)));
  }
  const g = { w: N, h: N, data };
  cache.set(type, g);
  return g;
}
