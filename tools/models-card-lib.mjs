// The pure parts of tools/models-card.mjs (docs/engine/models-card.md): the numbers of a run of frames, and the difference of two pictures. Tested in Node (tests/models-card.test.mjs).

/** Sorted copy's value at fraction q (nearest rank). */
const pick = (s, q) => (s.length ? s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))] : 0);
const r2 = (x) => Math.round(x * 100) / 100;

/** A list of per-frame numbers: median, p90, p99, worst, mean, and how many were over 16.7 ms. */
export function statsOf(xs) {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return { n: 0, median: 0, p90: 0, p99: 0, worst: 0, mean: 0, over16: 0 };
  return { n: s.length, median: r2(pick(s, 0.5)), p90: r2(pick(s, 0.9)), p99: r2(pick(s, 0.99)), worst: r2(s[s.length - 1]), mean: r2(s.reduce((a, x) => a + x, 0) / s.length), over16: s.filter((x) => x > 16.7).length };
}

/** The mean of a per-frame count (fills, calls), two decimals. */
export const meanOf = (xs) => (xs.length ? r2(xs.reduce((a, x) => a + x, 0) / xs.length) : 0);

/**
 * Two RGBA pictures of one size ({ w, h, data }): how many pixels differ at all, by more than `tol` levels in any channel, the largest difference, and the box they are in.
 * A picture of another size: { sameSize: false }.
 */
export function diffPictures(a, b, tol = 2) {
  if (a.w !== b.w || a.h !== b.h) return { sameSize: false };
  let px = 0, over = 0, max = 0, x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (let i = 0, n = a.w * a.h; i < n; i++) {
    const k = i * 4, d = Math.max(Math.abs(a.data[k] - b.data[k]), Math.abs(a.data[k + 1] - b.data[k + 1]), Math.abs(a.data[k + 2] - b.data[k + 2]));
    if (!d) continue;
    px++; if (d > max) max = d;
    if (d > tol) { over++; const x = i % a.w, y = (i / a.w) | 0; if (x < x0) x0 = x; if (y < y0) y0 = y; if (x > x1) x1 = x; if (y > y1) y1 = y; }
  }
  return { sameSize: true, pixels: a.w * a.h, px, over, max, box: over ? [x0, y0, x1, y1] : null };
}
