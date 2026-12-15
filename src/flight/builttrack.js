// A BUILT track: an engineered, mostly elevated raceway laid over a world's ground from a settlement and a seed (the same gives the same track).
// What it is made of (all in the local flat frame of racetrack.js: x east, y north, z the height over the world's sphere, meters):
//  - the DECK: 54 m wide (the old tracks' marked corridor is 34 m between pylons, a gate takes 46), a slab 1.5 m thick on pylons (T-frames and H-frames,
//    alternating, every 40 m), its height following the ground with limits on its slope so it is smooth over rough ground; banked into the turns
//    (the inside edge down), with crests and dips; guard rails on the curves and the high stretches, open edges elsewhere;
//  - RAMPS down to the ground for a stretch (the race goes on over the natural terrain there, as on the other tracks) and back up;
//  - a JUMP or two: a kicker, a gap over a chasm (or a lava channel) and a landing ramp, its slope worked out for the world's gravity so a craft at
//    its design speed lands on the ramp's upper part; a craft too slow falls in;
//  - BRIDGES over a chasm or a lava channel (the terrain can't be carved in the picture, so a strip drawn on the ground stands for it, and under the
//    deck there is a "falls" volume: the track's own ground function is lowered there, so a craft that leaves the deck sinks into it);
//  - a FORK: the deck splits, one branch a ramp down to a ground shortcut with rocks to weave through, rejoining by a ramp up; the gate there takes either;
//  - gates, two styles (a ring across the deck and an arch/portal), light posts along the deck's edges.
// A track is the same shape the other tracks are (kind 'circuit', pts, gates, slots, ground, obstacles, index) plus: built: true, deckAt / surface / carve (the physics' view
// of the deck), routes (the full lap by each way: [main, by the fork's branch]), branches, jumps, hazards, pylons, posts, rails.
import { rngOf, makeFrame, TRACK, siteOfBase, devSite } from './racetrack.js';
import { relief, wetAt } from './world3d.js';
import { strHash } from '../render/gfx.js';

export const BUILT = {
  halfWidth: 27, // the deck's half width (m): 54 m across
  thick: 1.5, // the slab's thickness
  rMin: 125, // the tightest bend of the center line (m)
  clear: 7, // the least the deck stands over the ground it crosses
  slope: 0.085, // the steepest the deck climbs or falls in its general run
  ramp: 0.08, // the slope of a ramp to the ground
  railH: 1.6, // the guard rails' height
  hw: 29, // a deck gate takes a craft within this far of its middle
  step: 20, // the line's points
  bankK: 80, bankMax: 0.42, // the bank: curvature (1/m) times this, at most this (rad)
  hazardHalf: 46, hazardDepth: 55, // a chasm or a lava channel under a bridge: its half width and how far the ground is lowered in it (m)
  hold: 4, // the seconds held at the last gate after a fall
  jump: { v: 125, kick: 5, gap: 3, land: 5, downforce: 18, range: 130, drop: 2.5 }, // design speed (m/s), the points of the kicker, of the gap, of the landing, the pads' downforce in the air (m/s2), the design range (m)
  lamp: { every: 3, h: 9 }, // a light post every this many points, this tall
};
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth01 = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

/** What the pads' downforce makes of a world's gravity in the air (m/s2): a jump is a hop of a second or so on any world. */
export const airGravity = (g) => g + BUILT.jump.downforce;
/** A jump's plan on a world of gravity g: { slope (the kicker's), rise (m), gapLen, landLen, range }. A craft at the design speed lands about a third of the way down the landing ramp. */
export function jumpPlan(g) {
  const J = BUILT.jump, G = airGravity(g), s = clamp((G * J.range) / (2 * J.v * J.v), 0.05, 0.16), d = BUILT.step;
  return { slope: s, rise: s * (J.kick - 1.5) * d, gapLen: (J.gap + 1) * d, landLen: (J.land - 1) * d, range: J.range, G };
}
/** Whether a world has lava for the hazard: a volcanic one, or a hot one. */
export function lavaWorld(body) {
  const b = body.b || body;
  return !!(b.volcanism || body.volcanism || (b.tempK || body.tempK || 0) > 700);
}

// ───────── the plan: a closed shape with hairpins, sweepers and chicanes ─────────
function catmull(P, per = 16) {
  const n = P.length, out = [];
  for (let i = 0; i < n; i++) {
    const p0 = P[(i + n - 1) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t, f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y) });
    }
  }
  return out;
}
/** A closed polyline resampled at a uniform step: [{ x, y, hd, s }], and its length. */
function resampleClosed(raw, step) {
  const m = raw.length, cum = [0];
  for (let i = 1; i <= m; i++) cum.push(cum[i - 1] + Math.hypot(raw[i % m].x - raw[i - 1].x, raw[i % m].y - raw[i - 1].y));
  const total = cum[m], n = Math.max(8, Math.round(total / step)), out = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const s = (total * i) / n;
    while (j < m - 1 && cum[j + 1] < s) j++;
    const t = (s - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]), a = raw[j], b = raw[(j + 1) % m];
    out.push({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), s });
  }
  heads(out, true);
  return { pts: out, length: total };
}
function heads(P, closed) {
  const m = P.length;
  for (let i = 0; i < m; i++) { const a = P[closed ? (i + m - 1) % m : Math.max(0, i - 1)], b = P[closed ? (i + 1) % m : Math.min(m - 1, i + 1)]; P[i].hd = Math.atan2(b.y - a.y, b.x - a.x); }
}
/** Signed curvature (1/m, left positive), smoothed over a few points. */
function curvatureOf(P, closed, w = 2) {
  const m = P.length, ds = BUILT.step, raw = P.map((p, i) => {
    const a = P[closed ? (i + m - w) % m : Math.max(0, i - w)], b = P[closed ? (i + w) % m : Math.min(m - 1, i + w)];
    return wrap(b.hd - a.hd) / (ds * Math.max(1, closed ? 2 * w : (Math.min(m - 1, i + w) - Math.max(0, i - w))));
  });
  return raw;
}
/** The shape: control points round an ellipse with lobes (hairpins) and a chicane, by a template, as a closed polyline of length near L (m). */
function shapeOf(rnd, L, tpl) {
  const N = tpl === 'technical' ? 11 : tpl === 'fast' ? 7 : 9, r0 = L / (TAU * 1.1), rot = rnd() * TAU, sx = 1 + rnd() * 0.5, C = [];
  const hair = tpl === 'fast' ? 1 : 2, tooth = new Set();
  while (tooth.size < hair) tooth.add(Math.floor(rnd() * N));
  for (let i = 0; i < N; i++) {
    let th = (i / N) * TAU + (rnd() - 0.5) * 0.4 * (TAU / N), rr = r0 * (tpl === 'fast' ? 0.85 + rnd() * 0.35 : 0.68 + rnd() * 0.62);
    if (tooth.has(i)) { rr *= 1.5; th += (rnd() - 0.5) * 0.1; }
    else if (tooth.has((i + 1) % N) || tooth.has((i + N - 1) % N)) rr *= 0.8;
    C.push({ x: Math.cos(th) * rr * sx, y: Math.sin(th) * rr });
  }
  // a chicane: two points either side of the chord of the longest edge
  let bi = 0, bd = 0;
  for (let i = 0; i < N; i++) { const d = Math.hypot(C[(i + 1) % N].x - C[i].x, C[(i + 1) % N].y - C[i].y); if (d > bd && !tooth.has(i) && !tooth.has((i + 1) % N)) { bd = d; bi = i; } }
  const A = C[bi], B = C[(bi + 1) % N], dx = B.x - A.x, dy = B.y - A.y, nl = Math.hypot(dx, dy) || 1, off = Math.min(110, nl * 0.09) * (rnd() < 0.5 ? 1 : -1);
  const px = -dy / nl * off, py = dx / nl * off;
  C.splice(bi + 1, 0, { x: A.x + dx * 0.36 + px, y: A.y + dy * 0.36 + py }, { x: A.x + dx * 0.66 - px, y: A.y + dy * 0.66 - py });
  const c = Math.cos(rot), s = Math.sin(rot);
  return catmull(C.map((p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c })), 18);
}
/** Ease out the bends tighter than 1/rMin: a few passes pulling a point toward its neighbors' middle where the bend is too tight; then scale to the length. */
function relax(raw, L) {
  let P = resampleClosed(raw, BUILT.step), len = P.length;
  for (let pass = 0; pass < 140; pass++) {
    const m = P.pts.length, kv = curvatureOf(P.pts, true, 1);
    let worst = 0;
    const nx = P.pts.map((p, i) => {
      const k = Math.abs(kv[i]); worst = Math.max(worst, k);
      if (k * BUILT.rMin * 1.04 <= 1) return { x: p.x, y: p.y };
      const a = P.pts[(i + m - 1) % m], b = P.pts[(i + 1) % m], w = clamp((k * BUILT.rMin - 1) * 0.9, 0.1, 0.6);
      return { x: lerp(p.x, (a.x + b.x) / 2, w), y: lerp(p.y, (a.y + b.y) / 2, w) };
    });
    P = resampleClosed(nx, BUILT.step); len = P.length;
    if (worst * BUILT.rMin * 1.04 <= 1 && pass > 4) break;
  }
  const k = L / len;
  return resampleClosed(P.pts.map((p) => ({ x: p.x * k, y: p.y * k })), BUILT.step);
}
const crowded = (P, min) => {
  const n = P.length, cell = new Map();
  let bad = 0;
  P.forEach((p, i) => { const key = `${Math.floor(p.x / min)},${Math.floor(p.y / min)}`; (cell.get(key) || cell.set(key, []).get(key)).push(i); });
  P.forEach((p, i) => {
    for (let cx = Math.floor(p.x / min) - 1; cx <= Math.floor(p.x / min) + 1; cx++) for (let cy = Math.floor(p.y / min) - 1; cy <= Math.floor(p.y / min) + 1; cy++) for (const j of cell.get(`${cx},${cy}`) || []) {
      const gap = Math.min(Math.abs(i - j), n - Math.abs(i - j));
      if (gap > 24 && Math.hypot(p.x - P[j].x, p.y - P[j].y) < min) bad++;
    }
  });
  return bad;
};

// ───────── the fork's branch ─────────
/** A shortcut from main[a] to main[b]: a smooth curve between them heading as the deck does at each, [{ x, y }] strictly between, or null. */
function branchOf(main, a, b, side, bulge) {
  const A = main[a], B = main[b], n = main.length, chord = Math.hypot(B.x - A.x, B.y - A.y), d = chord * 0.5;
  const t0 = A.hd + side * bulge, t1 = B.hd - side * bulge, out = [];
  const N = 120;
  for (let i = 1; i < N; i++) {
    const t = i / N, h00 = 2 * t ** 3 - 3 * t * t + 1, h10 = t ** 3 - 2 * t * t + t, h01 = -2 * t ** 3 + 3 * t * t, h11 = t ** 3 - t * t;
    out.push({ x: h00 * A.x + h10 * d * Math.cos(t0) + h01 * B.x + h11 * d * Math.cos(t1), y: h00 * A.y + h10 * d * Math.sin(t0) + h01 * B.y + h11 * d * Math.sin(t1) });
  }
  void n;
  const chain = [{ x: A.x, y: A.y }, ...out, { x: B.x, y: B.y }];
  // resample at the step
  const cum = [0];
  for (let i = 1; i < chain.length; i++) cum.push(cum[i - 1] + Math.hypot(chain[i].x - chain[i - 1].x, chain[i].y - chain[i - 1].y));
  const total = cum[cum.length - 1], m = Math.max(6, Math.round(total / BUILT.step)), res = [];
  let j = 0;
  for (let i = 1; i < m; i++) {
    const s = (total * i) / m;
    while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const t = (s - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]);
    res.push({ x: lerp(chain[j].x, chain[j + 1].x, t), y: lerp(chain[j].y, chain[j + 1].y, t) });
  }
  return { mid: res, length: total };
}
/** The fork to use: a window [a, b] of the main line over a bend, with a shortcut across it that keeps clear of the rest of the track; { a, b, mid, length } or null. */
function findFork(main, rnd, all = false, base = null) {
  const n = main.length, tries = [], found = [];
  for (let a = 34; a < n - 60; a++) for (const len of [46, 54, 62, 70, 80]) {
    const b = a + len;
    if (b >= n - 8) continue;
    let arc = 0, turn = 0;
    for (let i = a; i < b; i++) { arc += BUILT.step; turn += Math.abs(wrap(main[i + 1].hd - main[i].hd)); }
    const chord = Math.hypot(main[b].x - main[a].x, main[b].y - main[a].y);
    if (arc / chord > 1.14 && turn > 0.9) tries.push({ a, b, ratio: arc / chord, arc });
  }
  tries.sort((p, q) => q.ratio - p.ratio);
  const picks = tries.filter((_, i) => i % 5 === 0).slice(0, 40).sort(() => rnd() - 0.5);
  for (const t of picks) {
    const left = wrap(main[t.b].hd - main[t.a].hd) > 0;
    for (const bulge of [0.12, 0.25, 0.0]) {
      const br = branchOf(main, t.a, t.b, left ? -1 : 1, bulge);
      if (!br || br.length > t.arc * 0.93) continue;
      // keeps clear of the rest of the line, and its own bend isn't too tight
      let ok = true;
      const chain = [main[t.a], ...br.mid, main[t.b]];
      for (let i = 1; i < chain.length - 1 && ok; i++) {
        const q = chain[i], f = i / chain.length;
        for (let j = 0; j < n; j++) {
          const inWin = j >= t.a - 14 && j <= t.b + 14;
          if (inWin && (f < 0.22 || f > 0.78)) continue;
        }
        if (i > 3 && i < chain.length - 4) {
          const a = chain[i - 1], b = chain[i + 1], h0 = Math.atan2(q.y - a.y, q.x - a.x), h1 = Math.atan2(b.y - q.y, b.x - q.x);
        }
      }
      if (ok) {
        // (and room for the ramps: enough of it clear of the deck for a ramp down and up)
        let j1 = -1, j2 = -1;
        chain.forEach((q, j) => { if (j === 0 || j === chain.length - 1) return; let d = Infinity; for (let m2 = t.a - 14; m2 <= t.b + 14; m2++) { const P = main[((m2 % n) + n) % n]; d = Math.min(d, Math.hypot(P.x - q.x, P.y - q.y)); } if (d >= 2 * BUILT.halfWidth - 10) { if (j1 < 0) j1 = j; j2 = j; } });
        // (the ground it crosses mustn't be steep or broken: the speeder is to run over it)
        let rough = false;
        if (base) { let prev = null; for (let j = Math.floor(chain.length * 0.25); j < Math.floor(chain.length * 0.75) && !rough; j++) { const q = chain[j], gz = base(q.x, q.y), gl = base(q.x - Math.sin(0) * 0 + 14, q.y), gr = base(q.x, q.y + 14); if (prev != null && Math.abs(gz - prev) / BUILT.step > 0.12) rough = true; if (Math.abs(gl - gz) > 5.5 || Math.abs(gr - gz) > 5.5) rough = true; prev = gz; } }
        if (!rough && j1 >= 0 && j2 - j1 >= 28) { const c = { a: t.a, b: t.b, mid: br.mid, length: br.length, span: j2 - j1 }; if (!all) return c; found.push(c); break; }
      }
    }
    if (all && found.length >= 14) break;
  }
  return all ? found : null;
}

// ───────── the height profile ─────────
/** The least deck z at each point that is at least `lower`, with `fixed` values held: the fewest raises so no fall is steeper than `m` (a Lipschitz majorant), smoothed. */
function solveProfile(lower, fixed, closed, m) {
  const n = lower.length, ds = BUILT.step, z = lower.slice();
  fixed.forEach((v, i) => { z[i] = v; });
  const lip = () => {
    for (let r = 0; r < (closed ? 2 : 1); r++) {
      for (let i = 1; i < n + (closed ? n : 0); i++) { const k = i % n, p = (i - 1) % n; if (!fixed.has(k)) z[k] = Math.max(z[k], z[p] - m * ds); }
      for (let i = n - 2; i >= -(closed ? n : 0); i--) { const k = ((i % n) + n) % n, nx = (k + 1) % n; if (!fixed.has(k)) z[k] = Math.max(z[k], z[nx] - m * ds); }
    }
  };
  lip();
  for (let pass = 0; pass < 8; pass++) {
    for (let it = 0; it < 6; it++) {
      const c = z.slice();
      for (let i = 0; i < n; i++) { if (fixed.has(i)) continue; const a = c[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = c[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]; z[i] = (a + 2 * c[i] + b) / 4; }
    }
    for (let i = 0; i < n; i++) if (!fixed.has(i)) z[i] = Math.max(z[i], lower[i]);
    lip();
  }
  return z;
}

// ───────── the spatial index the physics asks ─────────
class SegGrid {
  constructor(cell = 40) { this.cell = cell; this.map = new Map(); this.segs = []; }
  add(seg, pad) {
    const i = this.segs.length, c = this.cell;
    this.segs.push(seg);
    const x0 = Math.min(seg.ax, seg.bx) - pad, x1 = Math.max(seg.ax, seg.bx) + pad, y0 = Math.min(seg.ay, seg.by) - pad, y1 = Math.max(seg.ay, seg.by) + pad;
    for (let cx = Math.floor(x0 / c); cx <= Math.floor(x1 / c); cx++) for (let cy = Math.floor(y0 / c); cy <= Math.floor(y1 / c); cy++) { const k = cx * 100003 + cy; (this.map.get(k) || this.map.set(k, []).get(k)).push(i); }
  }
  at(x, y) { return this.map.get(Math.floor(x / this.cell) * 100003 + Math.floor(y / this.cell)) || EMPTY; }
}
const EMPTY = [];

/** A deck segment's record from two points a, b (each with x, y, z, bank, hw, rail, hd): what the physics needs, the line's direction and length. */
function segOf(a, b, route, i) {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
  return { ax: a.x, ay: a.y, bx: b.x, by: b.y, ux: dx / len, uy: dy / len, len, a, b, route, i };
}

// ───────── the track ─────────
/**
 * A built circuit round a settlement. site: { name, nb, id }; seed; opt: { g (the world's gravity), hazard ('chasm' | 'lava'), length (m) }.
 */
export function builtCircuit(body, site, seed, opt = {}) {
  // (a shape the ground leaves no room for a fork on is laid again from the next variant of the seed: the same seed gives the same one)
  let tr = null, keep = null;
  for (let v = 0; v < 8; v++) {
    tr = builtOnce(body, site, seed, opt, v);
    if (tr.branches.length && tr.jumps.length) return tr;
    if (tr.branches.length && !keep) keep = tr;
  }
  return keep || tr;
}
function builtOnce(body, site, seed, opt, v) {
  const rseed = v ? `${seed}~${v}` : String(seed);
  const g = opt.g ?? body.g ?? 3.7, hazardKind = opt.hazard || (lavaWorld(body) ? 'lava' : 'chasm'), F = makeFrame(body, site.nb), base = F.ground, B = BUILT, ds = B.step, hw = B.halfWidth;
  const rnd0 = rngOf(`${rseed}:built`), L = opt.length || lerp(4600, 7200, rnd0());
  // 1. the plan: the best of a number of shapes (the seed's template), each tested for tight bends, a crowded line, wet ground, a fork that fits
  let best = null;
  const tpls = ['technical', 'mixed', 'fast'], tpl = tpls[Math.floor(rnd0() * 3)];
  for (let attempt = 0; attempt < 44; attempt++) {
    const rnd = rngOf(`${rseed}:built:${attempt}`);
    let P;
    try { P = relax(shapeOf(rnd, L, tpl), L); } catch { continue; }
    const ext = Math.max(...P.pts.map((p) => Math.hypot(p.x, p.y))), a0 = rnd() * TAU, off = ext + TRACK.clear + 120;
    let pts = P.pts.map((p) => ({ x: p.x + Math.cos(a0) * off * 0.8, y: p.y + Math.sin(a0) * off * 0.8 }));
    const dmin = Math.min(...pts.map((p) => Math.hypot(p.x, p.y)));
    if (dmin < TRACK.clear + 90) { const sh = TRACK.clear + 90 - dmin + 20; pts = pts.map((p) => ({ x: p.x + Math.cos(a0) * sh, y: p.y + Math.sin(a0) * sh })); }
    // (the point of the line nearest the settlement is point 0: the line renumbered to begin there)
    let s0 = 0, sd = Infinity;
    pts.forEach((p, i) => { const d = Math.hypot(p.x, p.y); if (d < sd) { sd = d; s0 = i; } });
    pts = pts.map((_, i) => pts[(i + s0) % pts.length]);
    heads(pts, true);
    pts.forEach((p, i) => { p.s = i * ds; });
    const kv = curvatureOf(pts, true, 1), kmax = Math.max(...kv.map(Math.abs));
    let wet = 0, steep = 0;
    const gs = pts.map((p) => base(p.x, p.y));
    for (let i = 0; i < pts.length; i++) { steep += Math.max(0, Math.abs(gs[(i + 1) % pts.length] - gs[i]) / ds - 0.12) ** 2; if (body.seas && i % 3 === 0 && wetAt(body, F.dir(pts[i].x, pts[i].y))) wet++; }
    const crowd = crowded(pts, 100), fork = findFork(pts, rnd, true, base);
    const cost = wet * 1e4 + Math.max(0, kmax * B.rMin - 1.05) * 4e5 + crowd * 400 + steep * 2e3 + (fork.length ? 0 : 6e4) + Math.abs(P.length - L) * 5;
    if (!best || cost < best.cost) best = { cost, pts, fork, attempt, kv };
    if (cost < 50) break;
  }
  const main = best.pts, n = main.length, rnd = rngOf(`${rseed}:built:furnish`);
  // 2. the line, numbered from the start
  const pts = main;
  let fork = null;
  const kv = curvatureOf(pts, true, 2).map((_, i, A) => (A[i - 1 < 0 ? n - 1 : i - 1] + 2 * A[i] + A[(i + 1) % n]) / 4);
  // 3. the features along the line, each a window of points kept apart from the others
  const taken = new Array(n).fill(0), room = (i0, i1, pad = 6) => { for (let i = i0 - pad; i <= i1 + pad; i++) if (taken[((i % n) + n) % n]) return false; return true; }, take = (i0, i1, v = 1) => { for (let i = i0; i <= i1; i++) taken[((i % n) + n) % n] = v; };
  take(-10, 26); // (the start)
  const kinds = new Array(n).fill('deck');
  const plan = jumpPlan(g), J = B.jump;
  const nrm = (p) => [-Math.sin(p.hd), Math.cos(p.hd)];
  const gc = pts.map((p) => base(p.x, p.y)), gm = pts.map((p) => { const [nx, ny] = nrm(p); return Math.max(gc[pts.indexOf(p)], base(p.x + nx * hw * 0.9, p.y + ny * hw * 0.9), base(p.x - nx * hw * 0.9, p.y - ny * hw * 0.9)); });
  const ph1 = rnd0() * 6, wave = (i) => 2.6 * Math.sin((i * ds) / 330 + ph1) + 1.6 * Math.sin((i * ds) / 140 + 2);
  const lower = pts.map((_, i) => gm[i] + B.clear + 1.5 + wave(i) * 0.5);
  // the fork: the first candidate (the best-shaped first) whose ramps fit: the drop from the deck to the ground it crosses over a run clear of the deck
  const A0 = best.fork;
  for (const c of A0) {
    let gmin = Infinity;
    const chainG = c.mid.map((q) => base(q.x, q.y));
    for (let j = Math.floor(c.mid.length * 0.35); j < Math.floor(c.mid.length * 0.65); j++) gmin = Math.min(gmin, chainG[j]);
    const drop = Math.max(lower[c.a], lower[c.b]) + 3 - gmin, need = 2 * Math.ceil(drop / (0.16 * ds)) + 6;
    if (need <= c.span && room(c.a - 8, c.b + 8, 0)) { fork = c; take(c.a - 8, c.b + 8); break; }
  }
  // a jump: a straight window for the approach, the kicker, the gap and the landing
  const jumpLen = 8 + J.kick + J.gap + J.land + 6;
  let jump = null;
  for (let tryN = 0; tryN < 480 && !jump; tryN++) {
    const i0 = 12 + Math.floor(rnd() * (n - 12 - jumpLen)), lim = tryN < 160 ? 1 / 650 : tryN < 320 ? 1 / 420 : 1 / 300;
    let straight = true;
    for (let i = i0; i < i0 + jumpLen && straight; i++) if (Math.abs(kv[i % n]) > lim) straight = false;
    // (and on a straight chord: the line is straightened between its ends, which are a few meters off at most)
    if (straight) { const A1 = pts[i0 % n], B1 = pts[(i0 + jumpLen) % n]; let dev = 0; const L1 = Math.hypot(B1.x - A1.x, B1.y - A1.y) || 1; for (let i = i0; i < i0 + jumpLen; i++) { const q = pts[i % n]; dev = Math.max(dev, Math.abs(-(q.x - A1.x) * (B1.y - A1.y) / L1 + (q.y - A1.y) * (B1.x - A1.x) / L1)); } if (dev > (tryN < 160 ? 5 : 8)) straight = false; }
    if (straight && room(i0, i0 + jumpLen, 3)) { jump = { i0 }; take(i0, i0 + jumpLen); const A1 = { x: pts[i0 % n].x, y: pts[i0 % n].y }, B1 = { x: pts[(i0 + jumpLen) % n].x, y: pts[(i0 + jumpLen) % n].y }; for (let i = i0 + 1; i < i0 + jumpLen; i++) { const q = pts[i % n], t = (i - i0) / jumpLen, w = smooth01(Math.min(t, 1 - t) / 0.35); q.x = lerp(q.x, lerp(A1.x, B1.x, t), w); q.y = lerp(q.y, lerp(A1.y, B1.y, t), w); } heads(pts, true); }
  }
  // a ground stretch with its ramps, and two bridges over a hazard
  const groundLen = 22 + Math.floor(rnd() * 8), rampN = 11;
  let ground = null;
  for (let tryN = 0; tryN < 160 && !ground; tryN++) {
    const i0 = 20 + Math.floor(rnd() * (n - 20 - groundLen - 2 * rampN));
    if (room(i0 - rampN, i0 + groundLen + rampN, 2)) { ground = { a: i0, b: i0 + groundLen - 1 }; take(i0 - rampN, i0 + groundLen + rampN); }
  }
  const bridges = [];
  for (let k = 0; k < 2; k++) for (let tryN = 0; tryN < 160 && bridges.length <= k; tryN++) {
    const len = 14 + Math.floor(rnd() * 8), i0 = 14 + Math.floor(rnd() * (n - 14 - len));
    if (room(i0, i0 + len, 3)) { bridges.push({ a: i0, b: i0 + len - 1, open: k === 0 }); take(i0, i0 + len); }
  }
  // 4. the ground under the line (the deck's whole width counts) and the deck's height
  const fixed = new Map();
  if (jump) {
    const j0 = jump.i0 + 8, ks = j0, kl = j0 + J.kick - 1, ls = kl + J.gap + 1, le = ls + J.land - 1;
    let z0 = -Infinity;
    for (let i = jump.i0; i <= le + 4; i++) z0 = Math.max(z0, lower[i % n]);
    z0 += 1.5;
    Object.assign(jump, { ks, kl, ls, le, z0, plan });
    for (let q = 0; q < J.kick; q++) fixed.set((ks + q) % n, z0 + plan.slope * ds * (q === 0 ? 0 : q - 0.5)); // (the first piece at half the slope: the pads take up the slope in two steps)
    const top = z0 + plan.slope * ds * (J.kick - 1.5);
    for (let q = 0; q < J.gap; q++) fixed.set((kl + 1 + q) % n, top);
    for (let q = 0; q < J.land; q++) fixed.set((ls + q) % n, top - J.drop * (q / (J.land - 1)));
    jump.top = top;
    for (let i = jump.i0; i < ks; i++) fixed.set(i % n, z0);
  }
  let z = solveProfile(lower, fixed, true, B.slope);
  // the ground stretch: the deck comes down by a ramp (the slope B.ramp), runs on the ground, and goes back up
  const ptsDeck = new Array(n).fill(true);
  const rampOver = (a, b) => {
    const dz = Math.max(z[(a - 1 + n) % n], z[(b + 1) % n]) - Math.min(gc[a], gc[b]);
    return clamp(Math.ceil(dz / (B.ramp * ds)) + 1, 6, 14);
  };
  const zDeck = z.slice(), sep = new Array(n).fill(0);
  if (ground) {
    const R = rampOver(ground.a, ground.b);
    ground.R = R;
    for (let i = ground.a; i <= ground.b; i++) { const k = i % n; ptsDeck[k] = false; z[k] = gc[k] + 0.3; kinds[k] = 'ground'; }
    for (let q = 1; q <= R; q++) {
      for (const k of [(ground.a - q + n) % n, (ground.b + q) % n]) {
        const t = smooth01(q / R), zz = lerp(gc[k] + 0.3, zDeck[k], t);
        z[k] = Math.max(zz, lerp(gc[k], gm[k], t) + 0.3); kinds[k] = 'ramp'; sep[k] = 1 - t;
      }
    }
  }
  // 5. bends: the bank (the inside edge down), faded near the ramps and the jump
  let bank = kv.map((k) => clamp(-k * B.bankK, -B.bankMax, B.bankMax));
  for (let pass = 0; pass < 14; pass++) bank = bank.map((_, i) => (bank[(i + n - 1) % n] + 2 * bank[i] + bank[(i + 1) % n]) / 4);
  // (no bank on the ground stretch or the jump, a third of it on the ramps: a weight, eased, so the bank never jumps)
  let wb = pts.map((_, i) => (kinds[i] === 'ground' || (jump && i >= jump.i0 - 2 && i <= jump.le + 6) ? 0 : kinds[i] === 'ramp' ? 0.35 : 1));
  for (let pass = 0; pass < 10; pass++) wb = wb.map((w, i) => (w === 0 ? 0 : Math.min(w, (wb[(i + n - 1) % n] + 2 * w + wb[(i + 1) % n]) / 4)));
  bank = bank.map((b2, i) => b2 * wb[i]);
  // 6. the points' records
  pts.forEach((p, i) => { p.g = gc[i]; p.z = z[i]; p.bank = bank[i]; p.hw = ptsDeck[i] ? hw : 0; p.deck = ptsDeck[i]; p.kind = kinds[i]; p.k = kv[i]; p.rail = 0; });
  // (a jump: the points in its gap have no deck, and the kicker and the landing are marked)
  if (jump) {
    for (let q = 0; q < J.gap; q++) { const p = pts[(jump.kl + 1 + q) % n]; p.deck = false; p.gap = true; p.hw = hw; p.kind = 'gap'; }
    for (let q = 0; q < J.kick; q++) pts[(jump.ks + q) % n].kind = 'kicker';
    for (let q = 0; q < J.land; q++) pts[(jump.ls + q) % n].kind = 'landing';
    const vmin = J.v * 0.9; // (the speed the kicker needs: below about this the gap is not cleared)
    for (let i = jump.i0; i <= jump.kl; i++) pts[((i % n) + n) % n].vmin = vmin;
  }
  // 7. rails: on the curves and the high stretches, not on a jump, a ramp or an open bridge; short runs joined or dropped
  const rail = pts.map((p, i) => (p.deck && p.kind === 'deck' && (Math.abs(p.k) > 1 / 330 || p.z - p.g > 15) ? 1 : 0));
  for (const br of bridges) for (let i = br.a - 1; i <= br.b + 1; i++) rail[((i % n) + n) % n] = br.open ? 0 : 1;
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) { if (!rail[i] && rail[(i + n - 1) % n] && rail[(i + 1) % n]) rail[i] = 1; if (rail[i] && !rail[(i + n - 1) % n] && !rail[(i + 1) % n]) rail[i] = 0; }
  pts.forEach((p, i) => { p.rail = p.deck ? rail[i] : 0; });
  // 8. the fork's branch: its points, heights (ground-hugging between ramps), bank, rails off
  const branches = [];
  let branch = null;
  if (fork) {
    const a = fork.a, b = fork.b, mid = fork.mid.map((q) => ({ x: q.x, y: q.y }));
    const bp = [pts[a], ...mid, pts[b]];
    bp.slice(1, -1).forEach((p, i) => { p.s = pts[a].s + (i + 1) * ds; });
    // (the shared ends are the main line's own points and keep their heading)
    const headsB = () => { for (let j = 1; j < bp.length - 1; j++) bp[j].hd = Math.atan2(bp[j + 1].y - bp[j - 1].y, bp[j + 1].x - bp[j - 1].x); };
    headsB();
    const m = bp.length, win = (j) => { let bi = a - 14, bd2 = Infinity; for (let q = a - 14; q <= b + 14; q++) { const P = pts[((q % n) + n) % n], d = Math.hypot(P.x - bp[j].x, P.y - bp[j].y); if (d < bd2) { bd2 = d; bi = q; } } return { bi: ((bi % n) + n) % n, d: bd2 }; };
    const near = bp.map((_, j) => win(j)), isSep = near.map((q, j) => j > 0 && j < m - 1 && q.d >= 2 * hw - 10);
    const gB = bp.map((p) => (p.g != null && p === pts[a] || p === pts[b] ? p.g : base(p.x, p.y)));
    let j1 = isSep.indexOf(true), j2 = isSep.lastIndexOf(true);
    if (j1 < 0 || j2 - j1 < 12) { fork = null; } else {
      const zA = (j) => { const P = pts[near[j].bi], dx = bp[j].x - P.x, dy = bp[j].y - P.y, lat = dx * -Math.sin(P.hd) + dy * Math.cos(P.hd); return P.z + lat * Math.tan(P.bank) - 0.35; };
      const gmB = bp.map((p, j) => { const nx = -Math.sin(p.hd || 0), ny = Math.cos(p.hd || 0); return Math.max(gB[j], base(p.x + nx * 20, p.y + ny * 20), base(p.x - nx * 20, p.y - ny * 20)); });
      // the ramp down from j1 and up to j2; the slope allowed grows if the run is short
      const dropZ = Math.max(zA(j1), zA(j2)) - Math.min(gB[j1], gB[j2]);
      let R = Math.ceil(dropZ / (0.16 * ds)) + 1;
      if (R < 6) R = 6;
      if (j1 + 2 * R + 4 > j2) fork = null;
      else {
        const zB = bp.map((_, j) => {
          if (j <= j1 || j >= j2) return zA(j);
          const dDown = j - j1, dUp = j2 - j, t = clamp(Math.min(dDown, dUp) / R, 0, 1), zd = dDown < dUp ? zA(j1) : zA(j2);
          return Math.max(lerp(zd, gB[j] + 0.3, t), gB[j] + 0.3);
        });
        // (the ground run: the points between the ramps lie on the ground)
        const deckB = bp.map((_, j) => !(j > j1 + R && j < j2 - R));
        bp.forEach((p, j) => {
          if (p === pts[a] || p === pts[b]) return;
          p.g = gB[j]; p.z = deckB[j] ? zB[j] : gB[j] + 0.3; p.deck = deckB[j]; p.hw = deckB[j] ? hw : 0; p.kind = deckB[j] ? (j <= j1 || j >= j2 ? 'forkdeck' : 'ramp') : 'ground';
          p.bank = isSep[j] ? 0 : pts[near[j].bi].bank; p.rail = 0; p.k = 0; p.branch = 1; p.hd = p.hd ?? 0;
        });
        headsB();
        branch = { id: 'ground', a, b, pts: bp, j1, j2, R, ground: [j1 + R + 1, j2 - R - 1], length: fork.length };
        branches.push(branch);
      }
    }
  }
  // 9. gates: spaced along the line, none in a jump, one at the fork's middle with its twin on the shortcut
  const spacing = lerp(560, 760, rnd()), count = Math.max(7, Math.round((n * ds) / spacing)), stepIdx = n / count, gates = [];
  const bad = (i) => { const p = pts[i % n]; return p.kind === 'kicker' || p.kind === 'gap' || p.kind === 'landing' || (jump && i % n >= jump.i0 && i % n <= jump.le + 3); };
  let forkMid = fork && branch ? Math.round((fork.a + fork.b) / 2) : -1;
  for (let k = 0; k < count; k++) {
    let i = Math.round(k * stepIdx) % n;
    if (forkMid >= 0 && Math.abs(i - forkMid) < stepIdx * 0.7 && Math.abs(i - forkMid) > 0) i = forkMid;
    let guard = 0;
    while (bad(i) && guard++ < 30) i = (i + 1) % n;
    if (gates.some((q) => q.i === i)) continue;
    gates.push({ i });
  }
  if (forkMid >= 0 && !gates.some((q) => q.i === forkMid)) { gates.sort((x, y) => Math.abs(x.i - forkMid) - Math.abs(y.i - forkMid)); gates[0].i = forkMid; }
  gates.sort((x, y) => x.i - y.i);
  // (only the fork's own gate lies between the split and the rejoin: another there would be on one branch only)
  if (forkMid >= 0) for (let q = gates.length - 1; q >= 0; q--) if (gates[q].i > fork.a && gates[q].i < fork.b && gates[q].i !== forkMid) gates.splice(q, 1);
  const sty = Math.floor(rnd() * 2);
  gates.forEach((q, k) => {
    const p = pts[q.i], onDeck = p.deck, style = !onDeck ? 'ground' : (k + sty) % 2 === 0 ? 'arch' : 'ring';
    Object.assign(q, { k, x: p.x, y: p.y, hd: p.hd, s: p.s, g: p.z, z: p.z, gz: p.g, hw: onDeck ? B.hw : TRACK.halfWidth, style, bank: onDeck ? p.bank : 0, deck: onDeck, hwDeck: p.hw });
  });
  if (branch) {
    const gk = gates.find((q) => q.i === forkMid) || gates[0], mj = Math.round((branch.ground[0] + branch.ground[1]) / 2), p = branch.pts[mj];
    gk.alt = { x: p.x, y: p.y, hd: p.hd, g: p.z, z: p.z, gz: p.g, hw: TRACK.halfWidth, style: 'ground', bank: 0, deck: false, route: 1, j: mj };
    gk.fork = true;
  }
  // 10. the routes: the whole lap by each way
  const routes = [pts];
  if (branch) { const alt = [...pts.slice(0, branch.a), ...branch.pts, ...pts.slice(branch.b + 1)]; routes.push(alt); }
  // 11. the physics' view: the deck's segments, the hazards' carved ground
  const deckGrid = new SegGrid(40), carveGrid = new SegGrid(48);
  const addRoute = (P, closed, route) => { const m = P.length, last = closed ? m : m - 1; for (let i = 0; i < last; i++) { const a = P[i], b = P[(i + 1) % m]; if (a.deck && b.deck) { const sg = segOf(a, b, route, i); sg.e0 = !!(P[(i + m - 1) % m].deck && (closed || i > 0)); sg.e1 = !!(P[(i + 2) % m].deck && (closed || i + 2 < m)); deckGrid.add(sg, hw + 2); } } };
  addRoute(pts, true, 0);
  if (branch) addRoute(branch.pts, false, 1);
  for (const br of bridges) for (let i = br.a; i <= br.b + 1; i++) pts[i % n].bridge = true;
  const hazards = [];
  const addHazard = (i0, i1, kind, why) => {
    const hz = { kind, i0: i0 % n, i1: i1 % n, why, half: B.hazardHalf, depth: B.hazardDepth, route: 0 };
    hazards.push(hz);
    for (let i = i0; i < i1; i++) { const a = pts[i % n], b = pts[(i + 1) % n], sg = segOf(a, b, 0, i % n); sg.hz = hz; sg.first = i === i0; sg.last = i === i1 - 1; carveGrid.add(sg, B.hazardHalf + 8); }
  };
  for (const br of bridges) addHazard(br.a, br.b, hazardKind, br.open ? 'bridge-open' : 'bridge');
  if (jump) addHazard(jump.kl, jump.ls, hazardKind, 'jump');
  const tmp = { z: 0, nx: 0, ny: 0, nz: 1, lat: 0, hw, rail: 0, i: 0, route: 0, bank: 0, slope: 0, ux: 1, uy: 0, kind: 'deck' };
  /** The deck under (x, y) reached by a craft at height zRef (the highest surface that is at most `tol` over it), as { z, nx, ny, nz, lat, hw, rail, ... } (reused: read it at once), or null. */
  const deckAt = (x, y, zRef = Infinity, tol = 3) => {
    let bz = -Infinity, bs = null, bl = 0, bt = 0;
    for (const si of deckGrid.at(x, y)) {
      const s = deckGrid.segs[si], dx = x - s.ax, dy = y - s.ay, along = dx * s.ux + dy * s.uy;
      const lat = -dx * s.uy + dy * s.ux, wedge = Math.abs(lat) * 0.17 + 0.3; // (past a joint into the next piece, but only the wedge on the outside of a bend: more the farther out; not past the end of a deck)
      if (along < (s.e0 ? -wedge : 0) || along > s.len + (s.e1 ? wedge : 0)) continue;
      const tu = along / s.len, t = clamp(tu, 0, 1);
      if (Math.abs(lat) > s.a.hw) continue;
      const bk = lerp(s.a.bank, s.b.bank, t), zc = s.a.z + (s.b.z - s.a.z) * clamp(tu, -0.5, 1.5), zz = zc + lat * Math.tan(bk);
      if (zz > zRef + tol) continue;
      if (zz > bz) { bz = zz; bs = s; bl = lat; bt = t; }
    }
    if (!bs) return null;
    const bk = lerp(bs.a.bank, bs.b.bank, bt), sl = (bs.b.z - bs.a.z) / bs.len, tau = Math.tan(bk), lx = -bs.uy, ly = bs.ux;
    const nx = -(sl * bs.ux + tau * lx), ny = -(sl * bs.uy + tau * ly), nl = Math.sqrt(nx * nx + ny * ny + 1);
    tmp.z = bz; tmp.nx = nx / nl; tmp.ny = ny / nl; tmp.nz = 1 / nl; tmp.lat = bl; tmp.hw = bs.a.hw; tmp.rail = bs.a.rail && bs.b.rail ? 1 : 0; tmp.i = bs.i; tmp.route = bs.route; tmp.bank = bk; tmp.slope = sl; tmp.ux = bs.ux; tmp.uy = bs.uy; tmp.kind = bs.a.kind;
    return tmp;
  };
  /** How far the ground is lowered at (x, y) by a hazard (m, 0 outside), and which kind it is: into carveKind. */
  const carve = (x, y) => {
    let d = 0;
    for (const si of carveGrid.at(x, y)) {
      const s = carveGrid.segs[si], dx = x - s.ax, dy = y - s.ay, along = dx * s.ux + dy * s.uy;
      if (along < -2 || along > s.len + 2) continue;
      const lat = Math.abs(-dx * s.uy + dy * s.ux);
      let k = smooth01((s.hz.half - lat) / 9);
      if (k <= 0) continue;
      if (s.first) k *= smooth01((along + 2) / 9);
      if (s.last) k *= smooth01((s.len + 2 - along) / 9);
      d = Math.max(d, k * s.hz.depth);
    }
    return d;
  };
  const ground0 = base;
  const carved = (x, y) => ground0(x, y) - carve(x, y);
  const surface = (x, y, zRef = Infinity) => { const dk = deckAt(x, y, zRef); return dk ? dk.z : carved(x, y); };
  // 12. pylons: T-frames and H-frames alternating every other point, on the ground, under the deck; none where the ground is a hazard
  const pylons = [];
  const addPylons = (P, closed, route) => {
    const m = P.length;
    let ord = 0;
    for (let i = 0; i < m; i += 2) {
      const p = P[i];
      if (!p.deck || p.gap || (route === 1 && (i === 0 || i === m - 1))) continue;
      const nxt = P[(i + 1) % m], prv = P[(i + m - 1) % m];
      if (!(nxt.deck && (closed || i + 1 < m)) && !(prv.deck)) continue;
      const clearance = p.z - p.g;
      if (clearance < 3.5) continue;
      const type = ord % 2 === 0 ? 'T' : 'H', offs = type === 'T' ? [0] : [-hw * 0.55, hw * 0.55];
      const cols = [];
      let ok = true;
      for (const off of offs) {
        const nx = -Math.sin(p.hd), ny = Math.cos(p.hd), x = p.x + nx * off, y = p.y + ny * off, gz = base(x, y), top = p.z + off * Math.tan(p.bank) - B.thick;
        if (carve(x, y) > 0.2 || gz > top - 1.8) { ok = false; break; }
        cols.push({ x, y, gz, top, off });
      }
      if (!ok) continue;
      pylons.push({ route, i, type, hd: p.hd, x: p.x, y: p.y, z: p.z, bank: p.bank, cols, h: clearance }); ord++;
    }
  };
  addPylons(pts, true, 0);
  if (branch) addPylons(branch.pts, false, 1);
  // 13. light posts at the deck's edges, alternating sides
  const posts = [];
  const addPosts = (P, route) => { for (let i = 0; i < P.length; i += B.lamp.every) { const p = P[i]; if (!p.deck || p.gap || p.kind === 'ramp' && p.z - p.g < 2) continue; const side = ((i / B.lamp.every) | 0) % 2 ? 1 : -1; posts.push({ route, i, side, x: p.x, y: p.y, hd: p.hd, z: p.z, bank: p.bank, hw: p.hw }); } };
  addPosts(pts, 0);
  if (branch) addPosts(branch.pts.slice(1, -1), 1);
  // 14. rocks: along the shortcut's run, a slalom to weave through; a few beside the ground stretch
  const rocks = [];
  const addRock = (x, y, r, big) => { if (Math.hypot(x, y) < TRACK.keepOut + 60) return; rocks.push({ x, y, r, h: r * (big ? 1.2 : 1.7), seed: 1 + Math.floor(rnd() * 99999), kind: 'rock', g: base(x, y) }); };
  if (branch) for (let j = branch.ground[0]; j <= branch.ground[1]; j += 4) { const p = branch.pts[j], side = ((j >> 2) % 2 ? 1 : -1), off = 12 + rnd() * 7, r = 2.6 + rnd() * 2.6; addRock(p.x - Math.sin(p.hd) * off * side, p.y + Math.cos(p.hd) * off * side, r, false); }
  if (ground) for (let i = ground.a; i <= ground.b; i += 5 + Math.floor(rnd() * 4)) { const p = pts[i % n], side = rnd() < 0.5 ? -1 : 1, off = 26 + rnd() * 30, big = rnd() < 0.1; addRock(p.x - Math.sin(p.hd) * off * side, p.y + Math.cos(p.hd) * off * side, big ? 10 + rnd() * 10 : 2.4 + rnd() * 4.4, big); }
  // 15. the track
  const length = n * ds;
  const tr = {
    kind: 'circuit', built: true, seed: String(seed), siteName: site.name, bodyId: body.id, nb: site.nb, frame: F, pts, length, laps: length < 6300 ? 3 : 2, ground: carved, baseGround: base, attempt: best.attempt, variant: v, template: tpl,
    gates, gateCount: gates.length, rocks, hazardKind, g, width: 2 * hw, map3d: true,
    routes, branches, jumps: jump ? [jump] : [], hazards, bridges, groundRun: ground, pylons, posts, deckAt, surface, carve,
    deckGrid, walls: null,
  };
  tr.slots = gridOf(tr);
  tr.id = `built:${body.id}:${site.id || site.name}:${strHash(String(seed)).toString(36)}`;
  tr.name = `${site.name} ${['Raceway', 'Viaduct', 'Skyway', 'Overpass', 'Deckway'][Math.floor(rnd() * 5)]}`;
  tr.obstacles = [{ x: 0, y: 0, r: TRACK.keepOut, h: 48, kind: 'dome' }, ...rocks];
  tr.index = buildIndex(tr.obstacles);
  return tr;
}

/** The grid: 8 slots behind the first gate, two across, on the deck (the slots' z is the deck's). */
function gridOf(tr) {
  const g0 = tr.gates[0], n = tr.pts.length, slots = [];
  for (let k = 0; k < 8; k++) {
    const row = Math.floor(k / 2), side = k % 2 ? 1 : -1, back = 20 + row * 17 + (k % 2) * 6, j = ((g0.i - Math.round(back / BUILT.step)) % n + n) % n, q = tr.pts[j];
    slots.push({ x: q.x - Math.sin(q.hd) * side * 9, y: q.y + Math.cos(q.hd) * side * 9, psi: q.hd });
  }
  return slots;
}
function buildIndex(obs) {
  const cell = 120, map = new Map();
  obs.forEach((o, i) => { const r = o.r + 4; for (let cx = Math.floor((o.x - r) / cell); cx <= Math.floor((o.x + r) / cell); cx++) for (let cy = Math.floor((o.y - r) / cell); cy <= Math.floor((o.y + r) / cell); cy++) { const k = `${cx},${cy}`; (map.get(k) || map.set(k, []).get(k)).push(i); } });
  return { cell, map, obs };
}
/** The track's line for a route (0: the main line; 1: by the fork's shortcut). */
export const routePts = (tr, r = 0) => (tr.routes && tr.routes[r | 0]) || tr.pts;

/** A built track from a mission's spec: { seed, baseId | dev: { bodyId }, hazard? }. */
export function builtFromSpec(scene, spec) {
  const base = spec.baseId ? scene.bases.find((b) => b.id === spec.baseId) : null;
  const body = base ? scene.byId[base.bodyId] : scene.byId[spec.dev && spec.dev.bodyId];
  if (!body) return null;
  const site = base ? siteOfBase(base) : devSite(body, spec.siteSeed || spec.seed);
  if (!site) return null;
  return builtCircuit(body, site, spec.seed, { g: body.g || 3.7, hazard: spec.hazard || undefined });
}
