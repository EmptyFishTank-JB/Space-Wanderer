// The look of a built track (src/flight/builttrack.js), in the game's model format (flat panels, meters; x ahead, y to starboard, z up). Low poly on purpose, and cheap:
//  - built once per track and kept on it: the DECK as chunks of six segments (120 m), each with its pylons (T-frames and H-frames), guard rails and light posts in it, and
//    two levels of detail (near: the slab's markings, rails, braces, plinths, lamp arms; far: the slab, box columns, a lamp each), each too in a night version with the lamps' light pools laid on the deck;
//  - the gates, one mesh each by state: the ARCH (two posts and a header across the deck, lit panels) and the RING (a round gate, as big as the deck, its foot at the deck's edges);
//  - a strip of ground for each hazard (a chasm: dark with a rim of broken rock; lava: glowing), the picture of the pit the physics has (the terrain itself can't be carved).
// RaceSession.models() hands out the chunks near and in front of the camera by distance and frustum.
import { BUILT } from './builttrack.js';

const CONC = [[132, 134, 138], [124, 126, 131]], EDGE = [232, 124, 38], STRIPE = [238, 214, 80], SIDE = [78, 84, 96], UNDER = [56, 60, 68], RAMPEDGE = [70, 200, 130], JUMPEDGE = [70, 200, 255];
const COL = [118, 120, 126], BEAM = [196, 146, 52], BRACE = [150, 120, 60], RAIL = [[232, 234, 238], [214, 62, 46]], POST = [96, 100, 108], LAMP = [255, 238, 176], POOL = [104, 94, 56];
const GATE_COLORS = { next: [90, 235, 255], done: [70, 170, 110], far: [255, 185, 80], start: [255, 255, 255] };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/** A builder of panels in a chunk's frame: world points (x, y, z) are taken into it (x along the anchor's heading, y to its right, z up from the anchor). */
function frameOf(ax, ay, az, hd) {
  const c = Math.cos(hd), s = Math.sin(hd);
  const T = (x, y, z) => [(x - ax) * c + (y - ay) * s, (x - ax) * s - (y - ay) * c, z - az];
  const out = [];
  /** A panel from world points, its normal toward `hint` (a world direction). */
  const quad = (pts, hint, col, kind = 'ext', tag) => {
    const n0 = unit(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0])));
    const n = dot(n0, hint) < 0 ? [-n0[0], -n0[1], -n0[2]] : n0;
    const P = pts.map((p) => T(p[0], p[1], p[2])), N = [n[0] * c + n[1] * s, n[0] * s - n[1] * c, n[2]];
    const q = { pts: P, n: N, c: col, kind };
    if (tag) q.tag = tag;
    out.push(q);
  };
  return { out, quad, T };
}

/** A deck point's world position at lateral lat (m, left positive) and dz over its surface. */
const at = (p, lat, dz = 0) => [p.x - Math.sin(p.hd) * lat, p.y + Math.cos(p.hd) * lat, p.z + lat * Math.tan(p.bank) + dz];
const UP = [0, 0, 1], DOWN = [0, 0, -1];

/** A box standing on the ground: its four sides, w wide (across the heading) and d deep, from z0 to z1 (world), at (x, y), turned to hd. */
function column(F, x, y, z0, z1, w, d, hd, col, withTop = false) {
  const c = Math.cos(hd), s = Math.sin(hd), P = (u, v, z) => [x + c * u - s * v, y + s * u + c * v, z];
  const hu = d / 2, hv = w / 2;
  const sides = [[[-hu, -hv], [hu, -hv], [0, -1]], [[hu, -hv], [hu, hv], [1, 0]], [[hu, hv], [-hu, hv], [0, 1]], [[-hu, hv], [-hu, -hv], [-1, 0]]];
  for (const [a, b, n] of sides) F.quad([P(a[0], a[1], z0), P(b[0], b[1], z0), P(b[0], b[1], z1), P(a[0], a[1], z1)], [c * n[0] - s * n[1], s * n[0] + c * n[1], 0], col);
  if (withTop) F.quad([P(-hu, -hv, z1), P(hu, -hv, z1), P(hu, hv, z1), P(-hu, hv, z1)], UP, col);
}
/** A beam across the deck under it: from lateral l0 to l1, x depth `d` along the heading, `h` tall, hung with its top at `top` below the deck's surface line at its place. */
function beam(F, p, l0, l1, top, h, d, col) {
  const c = Math.cos(p.hd), s = Math.sin(p.hd), tb = Math.tan(p.bank);
  const P = (lat, fw, dz) => [p.x - s * lat + c * fw, p.y + c * lat + s * fw, p.z + lat * tb + dz];
  const f = d / 2;
  F.quad([P(l0, -f, top), P(l1, -f, top), P(l1, -f, top - h), P(l0, -f, top - h)], [-c, -s, 0], col);
  F.quad([P(l0, f, top), P(l1, f, top), P(l1, f, top - h), P(l0, f, top - h)], [c, s, 0], col);
  F.quad([P(l0, -f, top - h), P(l1, -f, top - h), P(l1, f, top - h), P(l0, f, top - h)], DOWN, col);
}

/**
 * The chunks of a track's deck: [{ id, route, ax, ay, az, hd, rad, near, far, nearNight, farNight, p: the anchor's center }] and the hazards' strips, built once on
 * track.meshes. The chunk's anchor is the deck's point in the middle of it; its mesh is in that point's frame.
 */
export function meshesOf(tr) {
  if (tr.meshes) return tr.meshes;
  const hw = BUILT.halfWidth, t = BUILT.thick, chunks = [], per = 6;
  const routes = [{ P: tr.pts, closed: true, route: 0 }, ...(tr.branches || []).map((b) => ({ P: b.pts, closed: false, route: 1 }))];
  const pylonsBy = new Map(), postsBy = new Map();
  for (const q of tr.pylons) { const k = `${q.route}:${Math.floor(q.i / per)}`; (pylonsBy.get(k) || pylonsBy.set(k, []).get(k)).push(q); }
  for (const q of tr.posts) { const k = `${q.route}:${Math.floor(q.i / per)}`; (postsBy.get(k) || postsBy.set(k, []).get(k)).push(q); }
  for (const { P, closed, route } of routes) {
    const m = P.length;
    for (let c0 = 0; c0 * per < m; c0++) {
      const i0 = c0 * per, i1 = Math.min(m - 1 + (closed ? 1 : 0), i0 + per), segs = [];
      for (let i = i0; i < i1; i++) { const a = P[i % m], b = P[(i + 1) % m]; if (a.deck && b.deck) segs.push([i, a, b]); }
      const pyl = pylonsBy.get(`${route}:${c0}`) || [], pst = postsBy.get(`${route}:${c0}`) || [];
      if (!segs.length && !pyl.length) continue;
      const mid = segs.length ? segs[Math.floor(segs.length / 2)][1] : P[i0 % m], ax = mid.x, ay = mid.y, az = mid.z;
      const build = (lod, night) => {
        const F = frameOf(ax, ay, az, mid.hd);
        for (const [i, a, b] of segs) deckSegment(F, a, b, i, hw, t, lod, night);
        for (const q of pyl) pylon(F, q, lod);
        for (const q of pst) lampPost(F, q, lod, night);
        return F.out;
      };
      const near = build(0, false), far = build(1, false), nearNight = build(0, true), farNight = build(1, true);
      let rad = 20;
      for (const q of nearNight) for (const v of q.pts) rad = Math.max(rad, Math.hypot(v[0], v[1], v[2]));
      chunks.push({ id: `${route}:${c0}`, route, ax, ay, az, hd: mid.hd, rad, near, far, nearNight, farNight });
    }
  }
  const hazards = tr.hazards.map((h, k) => hazardStrip(tr, h, k));
  tr.meshes = { chunks, hazards, gates: new Map() };
  return tr.meshes;
}

/** One segment of the deck between points a and b: the lanes, the center stripe, the edge strips, the sides and the underside, the rails. */
function deckSegment(F, a, b, i, hw, t, lod, night) {
  const bridge = !!(a.bridge && b.bridge);
  const jump = a.kind === 'kicker' || a.kind === 'landing' || b.kind === 'kicker' || b.kind === 'landing';
  const ramp = a.kind === 'ramp' || a.kind === 'forkdeck' || b.kind === 'ramp' || b.kind === 'forkdeck';
  const edgeC = jump ? JUMPEDGE : ramp ? RAMPEDGE : EDGE, lane = CONC[i & 1];
  const thick = bridge ? 3 : t;
  const L = lod === 0 ? [-hw, -hw + 1.4, -0.45, 0.45, hw - 1.4, hw] : [-hw, -hw + 1.4, hw - 1.4, hw];
  const cols = lod === 0 ? [edgeC, lane, (i & 1) ? CONC[0] : STRIPE, lane, edgeC] : [edgeC, lane, edgeC];
  for (let k = 0; k < cols.length; k++) F.quad([at(a, L[k]), at(b, L[k]), at(b, L[k + 1]), at(a, L[k + 1])], UP, cols[k]);
  // the jump's chevrons, lit, so the kicker reads from afar and at night
  if (jump && lod === 0 && (a.kind === 'kicker' || a.kind === 'landing')) for (const side of [-1, 1]) F.quad([at(a, side * 9, 0.06), at(b, side * 9, 0.06), at(b, side * 15, 0.06), at(a, side * 15, 0.06)], UP, [90, 230, 255], 'lamp', 'glow');
  // the sides and the underside
  F.quad([at(a, hw), at(b, hw), at(b, hw, -thick), at(a, hw, -thick)], [-Math.sin(a.hd), Math.cos(a.hd), 0], SIDE);
  F.quad([at(a, -hw), at(b, -hw), at(b, -hw, -thick), at(a, -hw, -thick)], [Math.sin(a.hd), -Math.cos(a.hd), 0], SIDE);
  if (lod === 0) F.quad([at(a, -hw, -thick), at(b, -hw, -thick), at(b, hw, -thick), at(a, hw, -thick)], DOWN, UNDER);
  // guard rails along both edges where the line has them
  if (a.rail && b.rail) {
    const rc = RAIL[i & 1], H = BUILT.railH, ri = hw - 0.6, ro = hw - 0.2;
    for (const s of [-1, 1]) {
      F.quad([at(a, s * ri), at(b, s * ri), at(b, s * ri, H), at(a, s * ri, H)], [0, 0, 0].map((_, k) => (k === 0 ? Math.sin(a.hd) * s : k === 1 ? -Math.cos(a.hd) * s : 0)), rc);
      if (lod === 0) {
        F.quad([at(a, s * ro), at(b, s * ro), at(b, s * ro, H), at(a, s * ro, H)], [-Math.sin(a.hd) * s, Math.cos(a.hd) * s, 0], rc);
        F.quad([at(a, s * ri, H), at(b, s * ri, H), at(b, s * ro, H), at(a, s * ro, H)], UP, [200, 204, 210]);
      }
    }
  }
  void night;
}

/** A pylon: a T (one column and a crossbeam) or an H (two columns, a cross brace and a beam), its columns on the ground. */
function pylon(F, q, lod) {
  const p = { x: q.x, y: q.y, z: q.z, hd: q.hd, bank: q.bank };
  const wide = lod === 0 ? 2.4 : 2.8;
  for (const c of q.cols) {
    column(F, c.x, c.y, c.gz - 1.2, c.top - 1.2, wide, wide, q.hd, COL);
    if (lod === 0) column(F, c.x, c.y, c.gz - 1.2, c.gz + 1.1, wide + 1.4, wide + 1.4, q.hd, [96, 98, 104], true); // (the plinth)
  }
  if (q.type === 'T') {
    beam(F, p, -15, 15, -BUILT.thick, 1.6, 1.8, BEAM);
  } else {
    const a = q.cols[0], b = q.cols[1];
    beam(F, p, a.off - 3, b.off + 3, -BUILT.thick, 1.6, 1.8, BEAM);
    if (lod === 0) {
      // (a cross brace between the columns, and the diagonals)
      const lo = (c) => Math.max(c.gz + 6, (c.gz + c.top) / 2 - 1), hi = (c) => c.top - 3, cosH = Math.cos(q.hd), sinH = Math.sin(q.hd), fw = 0.4;
      const Pt = (c, z, dx = 0) => [c.x + cosH * dx, c.y + sinH * dx, z];
      void fw;
      beam(F, { ...p, z: lo(a), bank: 0 }, a.off + 1.2, b.off - 1.2, 0, 1.0, 1.2, BRACE);
      const za0 = lo(a), za1 = hi(a);
      for (const dxs of [-0.4, 0.4]) {
        F.quad([Pt(a, za0, dxs), Pt(b, za1, dxs), Pt(b, za1 - 0.8, dxs), Pt(a, za0 - 0.8 + 0.0, dxs)], [-sinH, cosH, 0], BRACE);
        F.quad([Pt(b, za0, dxs), Pt(a, za1, dxs), Pt(a, za1 - 0.8, dxs), Pt(b, za0 - 0.8, dxs)], [-sinH, cosH, 0], BRACE);
      }
    }
  }
}

/** A light post: a pole at the deck's edge, an arm over the deck, a lamp; at night, the pool of light under it on the deck. */
function lampPost(F, q, lod, night) {
  const p = { x: q.x, y: q.y, z: q.z, hd: q.hd, bank: q.bank }, s = q.side, lat = s * (q.hw - 1.5), H = BUILT.lamp.h, w = lod === 0 ? 0.55 : 0.8;
  const base = at(p, lat), top = base[2] + H, arm = at(p, lat - s * 4.6);
  column(F, base[0], base[1], base[2] - 0.6, top, w, w, q.hd, POST);
  if (lod === 0) F.quad([[base[0], base[1], top], [arm[0], arm[1], top], [arm[0], arm[1], top - 0.35], [base[0], base[1], top - 0.35]], [-Math.sin(q.hd) * 0, 0, 1], POST);
  // the lamp head: lit from within, always (a lamp on a pole reads at any hour)
  const c = Math.cos(q.hd), sn = Math.sin(q.hd), hx = arm[0], hy = arm[1], hz = top - 0.35;
  F.quad([[hx - c * 0.9, hy - sn * 0.9, hz], [hx + c * 0.9, hy + sn * 0.9, hz], [hx + c * 0.9 + sn * 0.4, hy + sn * 0.9 - c * 0.4, hz], [hx - c * 0.9 + sn * 0.4, hy - sn * 0.9 - c * 0.4, hz]], DOWN, LAMP, 'lamp', 'post');
  // the lamp head carries its tag, so the renderer can put a halo on it (render.js halos)
  if (night) {
    // (a light pool on the deck, feathered: nested 12-sided ellipses a little over the surface, long along the track, centered under the lamp and a little in; each ring a step brighter than the one outside it, the outermost no brighter than the deck at night, so it fades into the deck and has no edge to alias)
    const cl = lat - s * 6.5;
    POOL_RINGS.forEach(([sc, k], j) => {
      const ring = [];
      for (let n = 0; n < 12; n++) { const th = (n / 12) * Math.PI * 2, la = clamp(cl + Math.cos(th) * 10.5 * sc, -q.hw + 0.4, q.hw - 0.4), fw = Math.sin(th) * 15 * sc; ring.push([p.x - Math.sin(q.hd) * la + c * fw, p.y + Math.cos(q.hd) * la + sn * fw, q.z + la * Math.tan(q.bank) + 0.09 + 0.012 * j]); }
      const col = [POOL[0] * k, POOL[1] * k, POOL[2] * k];
      F.quad([ring[0], ring[1], ring[2], ring[3]], UP, col, 'lamp'); F.quad([ring[3], ring[4], ring[5], ring[6]], UP, col, 'lamp'); F.quad([ring[6], ring[7], ring[8], ring[9]], UP, col, 'lamp'); F.quad([ring[9], ring[10], ring[11], ring[0]], UP, col, 'lamp'); F.quad([ring[0], ring[3], ring[6], ring[9]], UP, col, 'lamp');
    });
  }
}
/** The pool's rings, outermost first: [the ellipse's scale, the share of the pool's color]. */
export const POOL_RINGS = [[1, 0.2], [0.82, 0.34], [0.64, 0.5], [0.46, 0.68], [0.28, 0.85], [0.14, 1]];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** A hazard's strip drawn on the ground (the chasm or the lava channel under a bridge, or a jump's gap): in a frame of its own at its middle. */
function hazardStrip(tr, h, k) {
  const P = tr.pts, n = P.length, lava = h.kind === 'lava', half = h.half;
  const idx = []; for (let i = h.i0; ; i = (i + 1) % n) { idx.push(i); if (i === h.i1) break; if (idx.length > n) break; }
  const mid = P[idx[Math.floor(idx.length / 2)]], F = frameOf(mid.x, mid.y, tr.baseGround(mid.x, mid.y), mid.hd);
  const G = (p, lat, dz = 0.32) => { const x = p.x - Math.sin(p.hd) * lat, y = p.y + Math.cos(p.hd) * lat; return [x, y, tr.baseGround(x, y) + dz]; };
  const rim = lava ? [78, 40, 26] : [74, 64, 56], core = lava ? [255, 112, 26] : [10, 10, 14], inner = lava ? [255, 196, 70] : [4, 4, 7];
  const levels = [-half, -half + 9, -half * 0.35, half * 0.35, half - 9, half];
  for (let q = 0; q + 1 < idx.length; q++) {
    const a = P[idx[q]], b = P[idx[q + 1]];
    const cols = [rim, core, inner, core, rim];
    for (let j = 0; j < 5; j++) {
      const c = cols[j], isLamp = lava && (j === 1 || j === 2 || j === 3);
      F.quad([G(a, levels[j]), G(b, levels[j]), G(b, levels[j + 1]), G(a, levels[j + 1])], UP, c, isLamp ? 'lamp' : 'ext', isLamp && j === 2 ? 'glow' : undefined);
    }
  }
  let rad = 20;
  for (const q of F.out) for (const v of q.pts) rad = Math.max(rad, Math.hypot(v[0], v[1], v[2]));
  return { id: `hz${k}`, mesh: F.out, ax: mid.x, ay: mid.y, az: tr.baseGround(mid.x, mid.y), hd: mid.hd, rad };
}

// ───────── the gates ─────────
/** A gate's mesh (a deck gate, 'arch' or 'ring'; a 'ground' one is the old ring: speedermesh.gateMesh), by its state ('next', 'done', 'far', 'start') and the start lights (lit 0..4). */
export function builtGateMesh(tr, g, state = 'far', lit = 0, alt = false) {
  const M = meshesOf(tr), q = alt ? g.alt : g, key = `${g.k}:${alt ? 1 : 0}:${state}:${lit | 0}`;
  let m = M.gates.get(key);
  if (m) return m;
  const col = GATE_COLORS[state] || GATE_COLORS.far, out = [], bk = q.bank || 0, cb = Math.cos(bk), sb = Math.sin(bk);
  // (a point in the deck's own frame: a to the right along the deck, b up from it; the gate's plane is x = 0)
  const Pt = (x, a, b) => [x, a * cb + b * sb, -a * sb + b * cb];
  const face = (pts, n, c, kind = 'ext', tag) => { const nn = [n[0], n[1] * cb + n[2] * sb, -n[1] * sb + n[2] * cb]; const o = { pts, n: nn, c, kind }; if (tag) o.tag = tag; out.push(o); };
  const bx = (x0, x1, a0, a1, b0, b1, c, lampFaces = false) => {
    const V = (x, a, b) => Pt(x, a, b);
    face([V(x0, a0, b0), V(x1, a0, b0), V(x1, a0, b1), V(x0, a0, b1)], [0, -1, 0], c);
    face([V(x0, a1, b0), V(x0, a1, b1), V(x1, a1, b1), V(x1, a1, b0)], [0, 1, 0], c);
    face([V(x0, a0, b1), V(x1, a0, b1), V(x1, a1, b1), V(x0, a1, b1)], [0, 0, 1], c);
    face([V(x0, a0, b0), V(x0, a1, b0), V(x1, a1, b0), V(x1, a0, b0)], [0, 0, -1], c);
    if (!lampFaces) { face([V(x1, a0, b0), V(x1, a1, b0), V(x1, a1, b1), V(x1, a0, b1)], [1, 0, 0], c); face([V(x0, a0, b0), V(x0, a0, b1), V(x0, a1, b1), V(x0, a1, b0)], [-1, 0, 0], c); }
  };
  const W = (q.hwDeck || BUILT.halfWidth) + 1.2;
  if (q.style === 'ring') {
    // a ring as wide as the deck: the part of a circle over the deck's plane, its feet on the deck's edges
    const R = 30, Z = 6, N = 22, seg = [];
    for (let i = 0; i < N; i++) {
      const a0 = (i / N) * Math.PI * 2, a1 = ((i + 1) / N) * Math.PI * 2;
      const p0 = [Math.cos(a0) * R, Math.sin(a0) * R + Z], p1 = [Math.cos(a1) * R, Math.sin(a1) * R + Z];
      if (p0[1] < -0.6 && p1[1] < -0.6) continue;
      seg.push([a0, a1]);
    }
    for (const [a0, a1] of seg) {
      const am = (a0 + a1) / 2, pt = (a, r) => [Math.cos(a) * r, Math.sin(a) * r + Z], o0 = pt(a0, R + 1.1), o1 = pt(a1, R + 1.1), i0 = pt(a0, R - 1.1), i1 = pt(a1, R - 1.1), nr = [Math.cos(am), Math.sin(am)];
      const c = (v, x) => Pt(x, v[0], Math.max(v[1], -0.6));
      face([c(o0, -1), c(o1, -1), c(o1, 1), c(o0, 1)], [0, nr[0], nr[1]], [150, 156, 166]);
      face([c(i0, -1), c(i0, 1), c(i1, 1), c(i1, -1)], [0, -nr[0], -nr[1]], [120, 126, 136]);
      face([c(o0, 1), c(o1, 1), c(i1, 1), c(i0, 1)], [1, 0, 0], col, 'lamp', state === 'next' ? 'glow' : undefined);
      face([c(o1, -1), c(o0, -1), c(i0, -1), c(i1, -1)], [-1, 0, 0], col, 'lamp', state === 'next' ? 'glow' : undefined);
      const l0 = pt(a0 + 0.02, R - 1.15), l1 = pt(a1 - 0.02, R - 1.15);
      for (const x of [-0.5, 0.5]) face([c(l0, x - 0.14), c(l0, x + 0.14), c(l1, x + 0.14), c(l1, x - 0.14)], [0, -nr[0], -nr[1]], col, 'lamp', state === 'next' ? 'glow' : undefined);
    }
    for (const s of [-1, 1]) bx(-1.2, 1.2, s * 30 - 1.8, s * 30 + 1.8, -5, 1.5, [88, 92, 100]);
  } else {
    // the arch: two posts just outside the deck's edges, a header across them, lit panels on its faces and a strip down each post
    const H0 = 13.5, H1 = 17.2;
    for (const s of [-1, 1]) {
      bx(-1.2, 1.2, s * W - 1.0, s * W + 1.0, -5, H1, [112, 116, 124]);
      face([Pt(1.22, s * (W - 1.0), 2), Pt(1.22, s * (W - 1.0), H0), Pt(1.22, s * (W - 0.6), H0), Pt(1.22, s * (W - 0.6), 2)], [1, 0, 0], col, 'lamp', state === 'next' ? 'glow' : undefined);
      face([Pt(-1.22, s * (W - 1.0), 2), Pt(-1.22, s * (W - 1.0), H0), Pt(-1.22, s * (W - 0.6), H0), Pt(-1.22, s * (W - 0.6), 2)], [-1, 0, 0], col, 'lamp', state === 'next' ? 'glow' : undefined);
    }
    bx(-1.3, 1.3, -W - 1.0, W + 1.0, H0, H1, [100, 104, 114], true);
    for (const x of [-1.34, 1.34]) {
      const nx = x > 0 ? 1 : -1;
      for (const [a0, a1] of [[-W + 3, -3], [3, W - 3]]) face(x > 0 ? [Pt(x, a0, H0 + 0.7), Pt(x, a0, H1 - 0.7), Pt(x, a1, H1 - 0.7), Pt(x, a1, H0 + 0.7)] : [Pt(x, a0, H0 + 0.7), Pt(x, a1, H0 + 0.7), Pt(x, a1, H1 - 0.7), Pt(x, a0, H1 - 0.7)], [nx, 0, 0], col, 'lamp', state === 'next' ? 'glow' : undefined);
      face(x > 0 ? [Pt(x, -2.5, H0 + 0.7), Pt(x, -2.5, H1 - 0.7), Pt(x, 2.5, H1 - 0.7), Pt(x, 2.5, H0 + 0.7)] : [Pt(x, -2.5, H0 + 0.7), Pt(x, 2.5, H0 + 0.7), Pt(x, 2.5, H1 - 0.7), Pt(x, -2.5, H1 - 0.7)], [nx, 0, 0], [255, 255, 255], 'lamp');
    }
  }
  // the start gate carries a bar of lights over it: three red, then green
  if (state === 'start') {
    const top = q.style === 'ring' ? 38 : 19;
    bx(-0.6, 0.6, -9, 9, top, top + 1.8, [60, 64, 72]);
    for (let k = 0; k < 3; k++) {
      const c = lit >= 4 ? [80, 255, 120] : k < lit ? [255, 60, 50] : [70, 30, 30], y = -5.5 + k * 5.5;
      face([Pt(-0.65, y - 1.4, top + 0.2), Pt(-0.65, y + 1.4, top + 0.2), Pt(-0.65, y + 1.4, top + 1.6), Pt(-0.65, y - 1.4, top + 1.6)], [-1, 0, 0], c, 'lamp');
      face([Pt(0.65, y - 1.4, top + 0.2), Pt(0.65, y - 1.4, top + 1.6), Pt(0.65, y + 1.4, top + 1.6), Pt(0.65, y + 1.4, top + 0.2)], [1, 0, 0], c, 'lamp');
    }
  }
  M.gates.set(key, out);
  return out;
}
