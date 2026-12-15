// The race's minimap, in a corner of the racing HUD: the track's line, its gates (the next one lit), you as an arrow and the rivals as dots in their own colors.
// Two ways to draw it, chosen by the track unless told:
//  - FIT (a circuit, or a short run): the whole track in the frame, north up, so the shape of the lap is the picture and you learn it;
//  - FOLLOW (a long run, where the whole of it would be a few pixels): a window of about a kilometer either way that follows you, heading up, you low in the frame so the
//    road ahead has the room: the bend that is coming is the one drawn.
// Cheap: the track's line is flattened and measured once per track (outlineOf, cached on the track), a frame draws only the part in the window (follow) or at most a few
// hundred segments (fit), in whole pixels, and nothing is allocated per frame beyond a few small arrays. Pure apart from drawing: view() and the layout are plain numbers.
import { rect, line, px } from '../render/gfx.js';

export const MAP = {
  size: 60, // the frame's side on a 320x180 layer, px (80 on a taller one)
  pad: 5, // the track's margin inside the frame
  follow: { radius: 1000, fitBelow: 2600, ahead: 0.62 }, // the window's radius (m, from its middle to its edge); a track whose extent is under this is fitted whole; how far down the frame you sit (0 top, 1 bottom)
  gate: { len: 3, next: 5 }, // a gate's half length on the map, px
};
const C = { branch: [255, 175, 70], road: [150, 175, 190], roadDark: [4, 8, 12], gate: [110, 215, 255], next: [255, 205, 90], start: [238, 246, 250], me: [255, 150, 50], shade: [6, 8, 10], rule: [60, 84, 78], done: [70, 90, 100], dim: [120, 150, 142] };

/** The frame's rectangle on a layer of W x H: top left, under the place and the lap, over the drift: clear of every other part of the HUD (layout() in speederhud.js includes it). */
export function mapRect(W = 320, H = 180) {
  const m = 5, s = H >= 240 ? 80 : MAP.size;
  return { x: m, y: m + 33, w: s, h: s };
}

const cache = new WeakMap();
/** The track's line flattened, measured, once: { n, xy (Float32Array x, y, ...), closed, minx, maxx, miny, maxy, extent (the longer side, m), step }. */
export function outlineOf(track) {
  let o = cache.get(track);
  if (o) return o;
  const pts = track.pts, n = pts.length, xy = new Float32Array(n * 2);
  let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
  for (let i = 0; i < n; i++) { const p = pts[i]; xy[i * 2] = p.x; xy[i * 2 + 1] = p.y; minx = Math.min(minx, p.x); maxx = Math.max(maxx, p.x); miny = Math.min(miny, p.y); maxy = Math.max(maxy, p.y); }
  for (const b of track.branches || []) for (const p of b.pts) { minx = Math.min(minx, p.x); maxx = Math.max(maxx, p.x); miny = Math.min(miny, p.y); maxy = Math.max(maxy, p.y); }
  o = { n, xy, closed: track.kind === 'circuit', minx, maxx, miny, maxy, extent: Math.max(maxx - minx, maxy - miny), step: n > 1 ? Math.hypot(xy[2] - xy[0], xy[3] - xy[1]) || 20 : 20 };
  cache.set(track, o);
  return o;
}

/**
 * How the map is laid over the world: { mode ('fit' | 'follow'), k (px per m), cx, cy (the frame's point where world (x0, y0) is), x0, y0 (m), th (the rotation: the world's up, in radians of the heading) } for a
 * frame w x h. m: { track, me: { x, y, psi }, mode ('auto' | 'north' | 'heading') }.
 */
export function mapView(m, w, h) {
  const o = outlineOf(m.track), want = m.mode || 'auto';
  const fit = want === 'north' || (want === 'auto' && (o.closed || o.extent <= MAP.follow.fitBelow));
  if (fit) {
    const bw = Math.max(1, o.maxx - o.minx), bh = Math.max(1, o.maxy - o.miny), k = Math.min((w - 2 * MAP.pad) / bw, (h - 2 * MAP.pad) / bh);
    return { mode: 'fit', k, cx: w / 2, cy: h / 2, x0: (o.minx + o.maxx) / 2, y0: (o.miny + o.maxy) / 2, th: Math.PI / 2 };
  }
  const k = (Math.min(w, h) / 2 - 2) / MAP.follow.radius;
  return { mode: 'follow', k, cx: w / 2, cy: h * MAP.follow.ahead, x0: m.me.x, y0: m.me.y, th: m.me.psi };
}
/** A world point as a point of the frame (px) under a view: the heading th drawn up (north up is th = pi / 2). Writes into out [x, y]. */
export function toMap(v, x, y, out = [0, 0]) {
  const dx = x - v.x0, dy = y - v.y0, f = dx * Math.cos(v.th) + dy * Math.sin(v.th), r = dx * Math.sin(v.th) - dy * Math.cos(v.th);
  out[0] = v.cx + r * v.k; out[1] = v.cy - f * v.k;
  return out;
}

/** A segment (x0, y0)-(x1, y1) clipped to the frame 0..w x 0..h (Liang-Barsky): [x0, y0, x1, y1] into out, or false when none of it is inside. */
export function clipSeg(x0, y0, x1, y1, w, h, out = [0, 0, 0, 0]) {
  let t0 = 0, t1 = 1;
  const dx = x1 - x0, dy = y1 - y0;
  const P = [-dx, dx, -dy, dy], Q = [x0, w - 1 - x0, y0, h - 1 - y0];
  for (let i = 0; i < 4; i++) {
    if (P[i] === 0) { if (Q[i] < 0) return false; continue; }
    const q = Q[i] / P[i];
    if (P[i] < 0) { if (q > t1) return false; if (q > t0) t0 = q; } else { if (q < t0) return false; if (q < t1) t1 = q; }
  }
  out[0] = x0 + t0 * dx; out[1] = y0 + t0 * dy; out[2] = x0 + t1 * dx; out[3] = y0 + t1 * dy;
  return out;
}

/**
 * Draw the minimap in its rectangle r (mapRect). ctx: the UI layer's; m: { track, me: { x, y, psi }, rivals: [{ x, y, c }], next (the next gate's k, or -1 when
 * done), at (the player's nearest point on the line), mode ('auto', 'north' or 'heading') }. t: the clock (s), for the next gate's pulse.
 */
export function drawRaceMap(ctx, m, r, t = 0) {
  if (!m || !m.track || !m.me) return;
  const o = outlineOf(m.track), v = mapView(m, r.w, r.h), A = [0, 0], B = [0, 0], S = [0, 0, 0, 0], X = r.x, Y = r.y;
  const inside = (p) => p[0] >= 0 && p[0] < r.w && p[1] >= 0 && p[1] < r.h;
  /** A line in the frame, clipped to it. */
  const ln = (c, x0, y0, x1, y1, al = 1) => { if (clipSeg(x0, y0, x1, y1, r.w, r.h, S)) line(ctx, c, X + S[0], Y + S[1], X + S[2], Y + S[3], al); };
  rect(ctx, C.shade, X - 1, Y - 1, r.w + 2, r.h + 2, 0.55);
  rect(ctx, C.rule, X - 1, Y - 1, r.w + 2, 1, 0.6); rect(ctx, C.rule, X - 1, Y + r.h, r.w + 2, 1, 0.6); rect(ctx, C.rule, X - 1, Y, 1, r.h, 0.6); rect(ctx, C.rule, X + r.w, Y, 1, r.h, 0.6);
  // the sea's own: the station, its pads and the rig's columns as rings (a water course)
  for (const q of m.track.marks || []) {
    const rr = Math.max(1.5, q.r * v.k);
    for (let a = 0; a < 12; a++) { const a0 = (a / 12) * Math.PI * 2, a1 = ((a + 1) / 12) * Math.PI * 2; toMap(v, q.x + Math.cos(a0) * q.r, q.y + Math.sin(a0) * q.r, A); toMap(v, q.x + Math.cos(a1) * q.r, q.y + Math.sin(a1) * q.r, B); ln(q.kind === 'leg' ? C.next : C.dim, A[0], A[1], B[0], B[1], 0.6); }
    void rr;
  }
  // the line: in a window only the part of it near the player (a window's radius and a bit either way along it), else all of it
  const follow = v.mode === 'follow', span = follow ? Math.ceil((MAP.follow.radius * 1.5) / o.step) : o.n, at = Math.max(0, Math.min(o.n - 1, m.at || 0));
  const lo = follow ? at - span : 0, hi = (follow ? at + span : o.n - 1) + (o.closed && !follow ? 1 : 0);
  for (let pass = 0; pass < 2; pass++) {
    let prev = false;
    for (let i = lo; i <= hi; i++) {
      const j = o.closed ? ((i % o.n) + o.n) % o.n : i;
      if (j < 0 || j >= o.n) { prev = false; continue; }
      toMap(v, o.xy[j * 2], o.xy[j * 2 + 1], B);
      // (a dark line under, a light one over: it reads on any ground)
      if (prev) { if (pass === 0) { ln(C.roadDark, A[0] - 1, A[1], B[0] - 1, B[1], 0.55); ln(C.roadDark, A[0] + 1, A[1], B[0] + 1, B[1], 0.55); } else ln(C.road, A[0], A[1], B[0], B[1], 0.95); }
      A[0] = B[0]; A[1] = B[1]; prev = true;
    }
  }
  // a fork's branches: the shortcut drawn in its own color beside the main line (both are the course: a gate takes either)
  for (const b of m.track.branches || []) {
    let prev = false;
    for (let j = 0; j < b.pts.length; j++) {
      toMap(v, b.pts[j].x, b.pts[j].y, B);
      if (prev) { ln(C.roadDark, A[0] - 1, A[1], B[0] - 1, B[1], 0.5); ln(C.branch, A[0], A[1], B[0], B[1], 0.95); }
      A[0] = B[0]; A[1] = B[1]; prev = true;
    }
  }
  // the gates: a tick across the line; on a run the ones taken dim; the next lit and pulsing; the start's white
  const gates = m.track.gates, G = MAP.gate;
  for (const g of gates) {
    toMap(v, g.x, g.y, A);
    if (!inside(A)) continue;
    const next = g.k === m.next, w = next ? G.next : G.len;
    // (across the track: the heading turned a quarter, then into the frame's rotation)
    const a = g.hd + Math.PI / 2, dx = Math.cos(a), dy = Math.sin(a), sx = dx * Math.sin(v.th) - dy * Math.cos(v.th), sy = -(dx * Math.cos(v.th) + dy * Math.sin(v.th));
    const col = next ? C.next : g.k === 0 ? C.start : !o.closed && (m.next < 0 || g.k < m.next) ? C.done : C.gate, al = next ? 0.7 + 0.3 * Math.sin(t * 8) ** 2 : 0.9;
    ln(col, A[0] - sx * w, A[1] - sy * w, A[0] + sx * w, A[1] + sy * w, al);
    if (next) rect(ctx, col, X + Math.round(A[0]) - 1, Y + Math.round(A[1]) - 1, 3, 3, al);
    if (g.alt) { toMap(v, g.alt.x, g.alt.y, A); if (inside(A)) { const a2 = g.alt.hd + Math.PI / 2, dx2 = Math.cos(a2), dy2 = Math.sin(a2), sx2 = dx2 * Math.sin(v.th) - dy2 * Math.cos(v.th), sy2 = -(dx2 * Math.cos(v.th) + dy2 * Math.sin(v.th)); ln(next ? C.next : C.branch, A[0] - sx2 * w, A[1] - sy2 * w, A[0] + sx2 * w, A[1] + sy2 * w, al); } }
  }
  // the rivals: a dot each in its own color; you: an arrow along your heading, on top
  const R = m.rivals || [];
  for (let i = 0; i < R.length; i++) { toMap(v, R[i].x, R[i].y, A); if (inside(A)) rect(ctx, R[i].c || C.dim, X + Math.round(A[0]) - 1, Y + Math.round(A[1]) - 1, 3, 3, 1); }
  toMap(v, m.me.x, m.me.y, A);
  const fx = Math.cos(m.me.psi), fy = Math.sin(m.me.psi), ax = fx * Math.sin(v.th) - fy * Math.cos(v.th), ay = -(fx * Math.cos(v.th) + fy * Math.sin(v.th)); // (the heading, in the frame)
  const cx = A[0], cy = A[1], tx = cx + ax * 5, ty = cy + ay * 5, lx = cx - ax * 3 - ay * 3, ly = cy - ay * 3 + ax * 3, rx = cx - ax * 3 + ay * 3, ry = cy - ay * 3 - ax * 3, nx = cx - ax * 1.2, ny = cy - ay * 1.2;
  ln(C.me, tx, ty, lx, ly); ln(C.me, tx, ty, rx, ry); ln(C.me, lx, ly, nx, ny); ln(C.me, rx, ry, nx, ny);
  if (inside(A)) px(ctx, C.start, X + Math.round(cx), Y + Math.round(cy));
  if (follow) rect(ctx, C.dim, X + 2, Y + 2, 1, 3, 0.8); // (a tick at the top of the frame: heading up)
}
