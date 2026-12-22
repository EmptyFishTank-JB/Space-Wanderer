// Pure helpers of tools/scale-check-shots.mjs (no browser, no game): the lens, angles, the projection onto the game's picture, and the blobs of a mask. Checked by tests/scale-check.test.mjs.

/** The focal length in pixels of a picture `w` wide with a horizontal field of view `fov` (radians): the renderer's own (dx = (x - w/2) / focal). */
export const focalOf = (fov, w = 320) => w / 2 / Math.tan(fov / 2);
/** The vertical field of view (radians) of a w x h picture with the horizontal one `fov`. */
export const vfovOf = (fov, w = 320, h = 180) => 2 * Math.atan(h / 2 / focalOf(fov, w));
/** The vertical angle (degrees) something from `lo` to `hi` m over the ground spans seen from `eye` m over the same flat ground, `dist` m away along it. */
export const angleSpanDeg = (eye, dist, lo, hi) => ((Math.atan2(eye - lo, dist) - Math.atan2(eye - hi, dist)) * 180) / Math.PI;
/** A point `d` m from the eye (in the axes of the camera: ahead z, right x, up y) on a w x h picture, or null behind the eye. */
export function project(x, y, z, fov, w = 320, h = 180) {
  if (!(z > 0.01)) return null;
  const f = focalOf(fov, w);
  return [w / 2 + (f * x) / z, h / 2 - (f * y) / z];
}
/** Local solar time (hours, 0..24) at `lon` when the star stands over `subLon` (both degrees east). */
export const solarTime = (lon, subLon) => ((((12 + (lon - subLon) / 15) % 24) + 24) % 24);
export const hhmm = (h) => { const m = Math.round(h * 60) % 1440; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
/** The temperature to dew point spread (C) a fair-weather cumulus base `m` over the ground stands for in the real air (about 125 m a degree). */
export const spreadOf = (baseM) => baseM / 125;
/** The 4-connected blobs of a w x h mask (truthy cells), the largest first: { n, x0, y0, x1, y1, cx, cy }. */
export function blobs(mask, w, h) {
  const seen = new Uint8Array(w * h), out = [], stack = [];
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || seen[s]) continue;
    const b = { n: 0, x0: w, y0: h, x1: 0, y1: 0, cx: 0, cy: 0 };
    seen[s] = 1; stack.push(s);
    while (stack.length) {
      const i = stack.pop(), x = i % w, y = (i / w) | 0;
      b.n++; b.cx += x; b.cy += y; b.x0 = Math.min(b.x0, x); b.y0 = Math.min(b.y0, y); b.x1 = Math.max(b.x1, x); b.y1 = Math.max(b.y1, y);
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const j = ny * w + nx;
        if (mask[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    b.cx /= b.n; b.cy /= b.n; out.push(b);
  }
  return out.sort((a, b) => b.n - a.n);
}
