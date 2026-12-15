// A race track boiled down to a few dozen points: what the racing hub (src/flight/racinghub.js) draws as a turning preview and what a career record keeps
// (profile.racing.tracks[id].shape) so a track raced at another settlement can still be shown. A shape is { pts: [[x, y, z]] (m, whole numbers), closed, start: [x, y, hd],
// branch: [[x, y, z]] | null (a fork's shortcut), hz: [[a, b]] (index ranges of pts over a chasm or lava channel; a > b wraps) }. Pure: no DOM.
const hOf = (p) => (p.z != null ? p.z : p.g != null ? p.g : 0);

/** A live track's shape, at most maxPts points along the line. */
export function shapeOf(track, maxPts = 72) {
  const P = track.pts, n = P.length, step = Math.max(1, Math.ceil(n / maxPts)), pts = [];
  for (let i = 0; i < n; i += step) pts.push([Math.round(P[i].x), Math.round(P[i].y), Math.round(hOf(P[i]))]);
  if (track.kind !== 'circuit' && (n - 1) % step) pts.push([Math.round(P[n - 1].x), Math.round(P[n - 1].y), Math.round(hOf(P[n - 1]))]); // (a run ends where it ends)
  const g0 = track.gates && track.gates[0], B = (track.branches || [])[0];
  let branch = null;
  if (B && B.pts && B.pts.length > 1) { const bs = Math.max(1, Math.ceil(B.pts.length / 24)); branch = []; for (let i = 0; i < B.pts.length; i += bs) branch.push([Math.round(B.pts[i].x), Math.round(B.pts[i].y), Math.round(hOf(B.pts[i]))]); }
  const hz = (track.hazards || []).filter((h) => h.i0 != null).map((h) => [Math.floor(h.i0 / step) % pts.length, Math.ceil(h.i1 / step) % pts.length]);
  return { pts, closed: track.kind === 'circuit', start: g0 ? [Math.round(g0.x), Math.round(g0.y), +(g0.hd || 0).toFixed(2)] : null, branch, hz };
}

/** A shape's extent and heights: { minx, maxx, miny, maxy, lo, hi, range, extent (the longer side, m), length (m along the line) }. */
export function shapeBounds(s) {
  let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity, lo = Infinity, hi = -Infinity, length = 0;
  const all = s.branch ? s.pts.concat(s.branch) : s.pts;
  for (const p of all) { minx = Math.min(minx, p[0]); maxx = Math.max(maxx, p[0]); miny = Math.min(miny, p[1]); maxy = Math.max(maxy, p[1]); lo = Math.min(lo, p[2]); hi = Math.max(hi, p[2]); }
  const m = s.pts.length;
  for (let i = 0; i + 1 < m + (s.closed ? 1 : 0); i++) { const a = s.pts[i], b = s.pts[(i + 1) % m]; length += Math.hypot(b[0] - a[0], b[1] - a[1]); }
  return { minx, maxx, miny, maxy, lo, hi, range: hi - lo, extent: Math.max(maxx - minx, maxy - miny), length };
}
