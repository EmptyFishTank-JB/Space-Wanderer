// The race's 3D minimap, drawn in the same corner box as the flat one (racemap.js), for tracks whose height, jumps, forks or crossovers a flat map can't show
// (a built raceway; later the tube tracks that loop and corkscrew). Low detail but truly 3D:
//  - the track is a ribbon (a center line, two edges at the deck's real width, a line between them where it is wide), drawn back to front so what is nearer
//    covers what is farther, each part dimmer with distance; a jump's gap is left open; a ground run is dimmer than a deck; a branch is drawn in its own color;
//  - heights are exaggerated to fill a good share of the frame (zk) and sparse ticks drop from the ribbon to the ground, so a ramp or a deck on its pylons reads;
//  - the gates are short bars across the ribbon, the next one lit; you are an arrow on the ribbon with a stem to the ground, the rivals dots;
//  - the camera is an orbit: it turns to the way you head (eased, the same at any frame rate), and tilts lower (more side-on) the more the track climbs, and for the
//    height it is climbing right now; it frames the whole track (fit) or a window round you (follow), as the flat map does.
// A mild perspective (a few tenths of a percent a meter, over the radius) and no allocation per frame but a few small arrays: the ribbon's world points are cached
// on the track (ribbonsOf), a frame projects them and sorts the segments. Pure apart from drawing; the camera and the choice of map are plain numbers (tested).
import { rect, line, px, text } from '../render/gfx.js';
import { clipSeg, MAP, outlineOf } from './racemap.js';

export const MAP3 = {
  elev: { flat: 60, steep: 34 }, // the camera's elevation over the horizon (deg): for a flat track, for one that climbs a lot
  steepAt: 120, // m of height range for the full tilt
  rate: { yaw: 3.2, fit: 1.4, pitch: 1.6 }, // how fast the camera eases to its aim (1/s): the turn when following a window, the turn when the whole track is framed, the tilt
  exag: { max: 7, share: 0.3 }, // the heights' stretch: at most this, aiming at this share of the frame's side for the whole range
  persp: 0.28, // the perspective: the scale changes this much over the radius
  needRange: 28, // AUTO: 3D where the track's height range (m) is at least this,
  needFork: true, // ...or where it has a fork,
  needOver: 70, // ...or where it crosses over itself with this much height between (m)
  follow: { radius: 900 },
  tick: 9, // a stilt from the ribbon to the ground at every this many points (of the 20 m line)
};
const C = { deck: [170, 205, 225], ground: [150, 140, 110], branch: [255, 175, 70], gap: [120, 90, 70], edge: [90, 125, 150], gate: [110, 215, 255], next: [255, 205, 90], start: [238, 246, 250], me: [255, 150, 50], stilt: [70, 90, 105], shade: [6, 8, 10], rule: [60, 84, 78], dim: [120, 150, 142], done: [70, 90, 100] };
const hOf = (p) => (p.z != null ? p.z : p.g != null ? p.g : 0);
const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const cache = new WeakMap();

/** A track's height story, cached: { lo, hi, range, forks, over (the most height between two parts of it that lie over one another), extent }. */
export function heightOf(track) {
  let o = cache.get(track);
  if (o && o.hs) return o.hs;
  const pts = track.pts, n = pts.length;
  let lo = Infinity, hi = -Infinity;
  for (const p of pts) { const h = hOf(p); lo = Math.min(lo, h); hi = Math.max(hi, h); }
  for (const b of track.branches || []) for (const p of b.pts) { const h = hOf(p); lo = Math.min(lo, h); hi = Math.max(hi, h); }
  // crossovers: points of the line far apart along it and near in the plan, and how far apart in height
  let over = 0;
  const step = 60, cell = new Map();
  for (let i = 0; i < n; i += 3) { const p = pts[i], key = `${Math.floor(p.x / step)},${Math.floor(p.y / step)}`; (cell.get(key) || cell.set(key, []).get(key)).push(i); }
  for (const [key, list] of cell) {
    const [kx, ky] = key.split(',').map(Number);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const j of cell.get(`${kx + dx},${ky + dy}`) || []) for (const i of list) {
      const gap = Math.min(Math.abs(j - i), n - Math.abs(j - i));
      if (gap < 20) continue;
      if (Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y) < 60) over = Math.max(over, Math.abs(hOf(pts[i]) - hOf(pts[j])));
    }
  }
  const hs = { lo, hi, range: hi - lo, forks: (track.branches || []).length, over, extent: outlineOf(track).extent };
  if (!o) cache.set(track, (o = {}));
  o.hs = hs;
  return hs;
}

/** Whether a track wants the 3D map: its own request (track.map3d), else its height range, a fork or a crossover. */
export function wantsMap3d(track) {
  if (track.map3d === true) return true;
  if (track.map3d === false) return false;
  const h = heightOf(track);
  return h.range >= MAP3.needRange || (MAP3.needFork && h.forks > 0) || h.over >= MAP3.needOver;
}
/** Which map is drawn: setting ('auto' | '2d' | '3d', the RACE MAP row) on a track: '2d' or '3d'. */
export function chooseMapView(setting, track) {
  if (setting === '2d') return '2d';
  if (setting === '3d') return '3d';
  return wantsMap3d(track) ? '3d' : '2d';
}

/** A new camera: { yaw (the heading drawn up, rad), elev (rad), at (the clock) }. */
export const newCam3 = () => ({ yaw: null, elev: (MAP3.elev.flat * Math.PI) / 180, fit: true });
/**
 * Ease the camera toward its aim, the same at any frame rate (exponential: the same after a second whether in one step or sixty). t: { psi (your heading), climb (m of height
 * changing over the next stretch of the line, for a little more tilt) }, the track for its height range, fit: whether the whole track is framed (a slower turn).
 */
export function stepCam3(cam, dt, t, track, fit = true) {
  const hs = heightOf(track), d = Math.PI / 180, k = Math.min(1, hs.range / MAP3.steepAt);
  const aim = (MAP3.elev.flat + (MAP3.elev.steep - MAP3.elev.flat) * k - 6 * Math.min(1, Math.abs(t.climb || 0) / 22)) * d;
  if (cam.yaw == null) { cam.yaw = t.psi; cam.elev = aim; }
  cam.fit = fit;
  const ry = 1 - Math.exp(-(fit ? MAP3.rate.fit : MAP3.rate.yaw) * dt), rp = 1 - Math.exp(-MAP3.rate.pitch * dt);
  cam.yaw += wrapPi(t.psi - cam.yaw) * ry;
  cam.elev += (aim - cam.elev) * rp;
  return cam;
}

/** The ribbons to draw, cached: [{ pts, closed, kind ('main' | 'branch') }] (the main line, then each branch's own stretch). */
export function ribbonsOf(track) {
  const o = cache.get(track) || (cache.set(track, {}), cache.get(track));
  if (o.rib) return o.rib;
  o.rib = [{ pts: track.pts, closed: track.kind === 'circuit', kind: 'main' }, ...(track.branches || []).map((b) => ({ pts: b.pts, closed: false, kind: 'branch' }))];
  return o.rib;
}

/**
 * How the map is laid over the track: { cx, cy (the frame's point of the view's center), k (px per m), x0, y0, z0, th (the heading drawn up), sinE, cosE, zk (the heights' stretch), R (m: the
 * radius that fits the frame), fit }. m: { track, me: { x, y, z, psi }, cam3 }, w x h the frame.
 */
export function view3(m, w, h, cam = null) {
  const o = outlineOf(m.track), hs = heightOf(m.track), c = cam || m.cam3 || { yaw: m.me.psi, elev: (MAP3.elev.flat * Math.PI) / 180 };
  const fit = o.closed || o.extent <= 2600;
  const size = Math.min(w, h) / 2 - MAP.pad;
  let x0, y0, z0, R;
  if (fit) { x0 = (o.minx + o.maxx) / 2; y0 = (o.miny + o.maxy) / 2; z0 = (hs.lo + hs.hi) / 2; R = Math.max(1, Math.hypot(o.maxx - o.minx, o.maxy - o.miny) / 2) * 0.86; }
  else { x0 = m.me.x; y0 = m.me.y; z0 = m.me.z != null ? m.me.z : (hs.lo + hs.hi) / 2; R = MAP3.follow.radius; }
  const k = size / R, zk = Math.max(1, Math.min(MAP3.exag.max, (MAP3.exag.share * 2 * R) / Math.max(1, hs.range)));
  return { fit, x0, y0, z0, th: c.yaw, sinE: Math.sin(c.elev), cosE: Math.cos(c.elev), zk, k, R, cx: w / 2, cy: fit ? h / 2 : h * 0.6 };
}
/** A world point (x, y, z m) on the map under a view: [sx, sy, depth] into out (depth: larger is farther from the eye). */
export function project3(v, x, y, z, out = [0, 0, 0]) {
  const dx = x - v.x0, dy = y - v.y0, c = Math.cos(v.th), s = Math.sin(v.th);
  const fwd = dx * c + dy * s, right = dx * s - dy * c, hz = (z - v.z0) * v.zk;
  const depth = fwd * v.cosE - hz * v.sinE, ps = 1 / (1 + (MAP3.persp * depth) / v.R);
  out[0] = v.cx + right * v.k * ps; out[1] = v.cy - (fwd * v.sinE + hz * v.cosE) * v.k * ps; out[2] = depth;
  return out;
}
const shade = (c, d, R) => { const f = Math.max(0.42, Math.min(1.1, 0.78 - (0.34 * d) / R)); return [c[0] * f, c[1] * f, c[2] * f]; };

// a few reused arrays, so a frame allocates nothing worth the name
const A = [0, 0, 0], B = [0, 0, 0], L = [0, 0, 0], Rr = [0, 0, 0], S = [0, 0, 0, 0];
let segs = new Float32Array(0), order = [];

/**
 * Draw the 3D minimap in its rectangle r (racemap.js mapRect). ctx: the UI layer's; m: { track, me: { x, y, z, psi }, rivals: [{ x, y, z, c }], next (the next gate's k),
 * done, cam3 }; t the clock (s).
 */
export function drawRaceMap3d(ctx, m, r, t = 0) {
  if (!m || !m.track || !m.me) return;
  const v = view3(m, r.w, r.h), X = r.x, Y = r.y, rib = ribbonsOf(m.track);
  const ln = (c, x0, y0, x1, y1, al = 1) => { if (clipSeg(x0, y0, x1, y1, r.w, r.h, S)) line(ctx, c, X + S[0], Y + S[1], X + S[2], Y + S[3], al); };
  const inside = (p) => p[0] >= 0 && p[0] < r.w && p[1] >= 0 && p[1] < r.h;
  rect(ctx, C.shade, X - 1, Y - 1, r.w + 2, r.h + 2, 0.55);
  rect(ctx, C.rule, X - 1, Y - 1, r.w + 2, 1, 0.6); rect(ctx, C.rule, X - 1, Y + r.h, r.w + 2, 1, 0.6); rect(ctx, C.rule, X - 1, Y, 1, r.h, 0.6); rect(ctx, C.rule, X + r.w, Y, 1, r.h, 0.6);
  // the ribbon's segments, far to near: each its far end's depth, then drawn in that order
  let n = 0;
  for (const rb of rib) n += rb.pts.length;
  if (segs.length < n * 2) segs = new Float32Array(n * 2);
  order.length = 0;
  let base = 0;
  for (let q = 0; q < rib.length; q++) {
    const P = rib[q].pts, cnt = P.length, last = rib[q].closed ? cnt : cnt - 1;
    for (let i = 0; i < last; i++) {
      const a = P[i], b = P[(i + 1) % cnt];
      const dx = (a.x + b.x) / 2 - v.x0, dy = (a.y + b.y) / 2 - v.y0, hz = (hOf(a) + hOf(b)) / 2 - v.z0;
      const d = (dx * Math.cos(v.th) + dy * Math.sin(v.th)) * v.cosE - hz * v.zk * v.sinE;
      segs[(base + i) * 2] = d; segs[(base + i) * 2 + 1] = q * 65536 + i;
      order.push(base + i);
    }
    base += cnt;
  }
  order.sort((p, q) => segs[q * 2] - segs[p * 2]);
  for (const e of order) {
    const code = segs[e * 2 + 1], q = Math.floor(code / 65536), i = code - q * 65536, rb = rib[q], P = rb.pts, a = P[i], b = P[(i + 1) % P.length];
    const gap = a.gap || b.gap, ground = a.deck === false && b.deck === false, hw = Math.min(a.hw || 0, b.hw || 0);
    const col = gap ? C.gap : rb.kind === 'branch' ? C.branch : ground ? C.ground : C.deck;
    project3(v, a.x, a.y, hOf(a), A); project3(v, b.x, b.y, hOf(b), B);
    const dep = (A[2] + B[2]) / 2;
    if (gap) { ln(shade(col, dep, v.R), A[0], A[1], B[0], B[1], 0.5); continue; }
    // the stilts: now and then a tick down to the ground under a deck
    if (!ground && a.deck !== false && i % MAP3.tick === 0 && a.g != null) { project3(v, a.x, a.y, a.g, L); ln(shade(C.stilt, dep, v.R), A[0], A[1], L[0], L[1], 0.55); }
    // the ribbon: the edges at the deck's own width (a ground run has none), the center over them
    if (hw > 0 && v.k * hw * 2 > 1.6) {
      const ax = -Math.sin(a.hd) * hw, ay = Math.cos(a.hd) * hw, bx = -Math.sin(b.hd) * hw, by = Math.cos(b.hd) * hw, za = hOf(a), zb = hOf(b);
      project3(v, a.x + ax, a.y + ay, za, L); project3(v, b.x + bx, b.y + by, zb, Rr);
      const l0x = L[0], l0y = L[1], l1x = Rr[0], l1y = Rr[1];
      project3(v, a.x - ax, a.y - ay, za, L); project3(v, b.x - bx, b.y - by, zb, Rr);
      const ec = shade(C.edge, dep, v.R);
      ln(ec, l0x, l0y, l1x, l1y, 0.9); ln(ec, L[0], L[1], Rr[0], Rr[1], 0.9);
      if (v.k * hw * 2 > 3.2) { ln(shade(col, dep, v.R), (l0x + L[0]) / 2 + (A[0] - (l0x + L[0]) / 2) * 0.5, (l0y + L[1]) / 2 + (A[1] - (l0y + L[1]) / 2) * 0.5, (l1x + Rr[0]) / 2 + (B[0] - (l1x + Rr[0]) / 2) * 0.5, (l1y + Rr[1]) / 2 + (B[1] - (l1y + Rr[1]) / 2) * 0.5, 0.35); }
    }
    ln(shade(col, dep, v.R), A[0], A[1], B[0], B[1], 0.95);
  }
  // the gates: a bar across the ribbon (its true width), the next one lit and pulsing, the start's white
  for (const g of m.track.gates) {
    const next = g.k === m.next, hw = (g.hw || 22) * (next ? 1.15 : 0.85), z = g.z != null ? g.z : g.g, gx = -Math.sin(g.hd) * hw, gy = Math.cos(g.hd) * hw;
    project3(v, g.x + gx, g.y + gy, z, L); project3(v, g.x - gx, g.y - gy, z, Rr);
    const col = next ? C.next : g.k === 0 ? C.start : m.track.kind !== 'circuit' && (m.next < 0 || g.k < m.next) ? C.done : C.gate;
    ln(shade(col, (L[2] + Rr[2]) / 2, v.R * 3), L[0], L[1], Rr[0], Rr[1], next ? 0.7 + 0.3 * Math.sin(t * 8) ** 2 : 0.95);
    if (next) { project3(v, g.x, g.y, z + 12, A); ln(col, (L[0] + Rr[0]) / 2, (L[1] + Rr[1]) / 2, A[0], A[1], 0.8); }
  }
  // the rivals: a dot each with a short stem to the ribbon's ground; you: an arrow along your heading with a stem down to the ground, on top
  for (const rv of m.rivals || []) {
    project3(v, rv.x, rv.y, rv.z != null ? rv.z : v.z0, A);
    if (inside(A)) rect(ctx, rv.c || C.dim, X + Math.round(A[0]) - 1, Y + Math.round(A[1]) - 1, 3, 3, 1);
  }
  const me = m.me, mz = me.z != null ? me.z : v.z0;
  project3(v, me.x, me.y, mz, A);
  if (me.g != null) { project3(v, me.x, me.y, me.g, L); ln(C.stilt, A[0], A[1], L[0], L[1], 0.8); }
  project3(v, me.x + Math.cos(me.psi) * 16, me.y + Math.sin(me.psi) * 16, mz, B);
  let dx = B[0] - A[0], dy = B[1] - A[1];
  const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
  const cx = A[0], cy = A[1], tx = cx + dx * 5, ty = cy + dy * 5, lx = cx - dx * 3 - dy * 3, ly = cy - dy * 3 + dx * 3, rx = cx - dx * 3 + dy * 3, ry = cy - dy * 3 - dx * 3, nx = cx - dx * 1.2, ny = cy - dy * 1.2;
  ln(C.me, tx, ty, lx, ly); ln(C.me, tx, ty, rx, ry); ln(C.me, lx, ly, nx, ny); ln(C.me, rx, ry, nx, ny);
  if (inside(A)) px(ctx, C.start, X + Math.round(cx), Y + Math.round(cy));
  text(ctx, '3D', X + r.w - 9, Y + 2, C.dim, 0.8);
}
