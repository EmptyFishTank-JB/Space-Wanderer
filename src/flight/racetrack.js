// Race tracks laid over a world's ground, from a settlement and a seed: the same settlement always gives the same
// track. Two kinds: a CIRCUIT (a closed loop of 4 to 10 km round or near the settlement, 2 or 3 laps) and a POINT TO
// POINT run (between two settlements 10 to 60 km apart on a world, or from a settlement out to a relay mast where
// there is no second one near, by a route that keeps to the valleys and off the steep ground).
//
// A track lives in a local flat frame on the ground at the settlement (x east, y north, meters; src/flight/speeder.js
// drives in it); `frame` maps it onto the world: a body-fixed direction and height for any (x, y). Pure: no DOM.
import { v3, relief, wetAt, atLatLon } from './world3d.js';
import { strHash } from '../render/gfx.js';
import { builtFromSpec } from './builttrack.js';
import { waterFromSpec } from './watertrack.js';
import { tubeFromSpec } from './tubetrack.js';
import { cloudFromSpec } from './cloudtrack.js'; // (gas giant cloud racing: a course round an aerostat)

export const TRACK = {
  keepOut: 330, // the settlement's own ground (its domes), m: a solid thing the speeder bounces off
  clear: 760, // the least a circuit comes to the settlement's middle, m
  spacing: [520, 760], // between gates on a circuit, m
  p2pSpacing: [760, 960], // ...and on a point to point
  halfWidth: 23, // a gate counts within this far of its middle, m
  postsAt: 18, // a gate's posts, either side of its middle
  lineStep: 20, // the centerline's points, m
  cell: 400, // the route finder's grid, m
  circuitLength: [4000, 10000],
  p2pRange: [10, 60], // km between two settlements for a run between them
  maxCurve: 1 / 150, // tightest bend a circuit has, 1/m
};

/** A small seeded generator (mulberry32) from a string. */
export function rngOf(seed) {
  let a = strHash(String(seed)) || 1;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ───────── the local frame on a world ─────────
/** A frame on a body's ground at a body-fixed direction nb: e1 east, e2 north (tangent unit vectors), the ground's height in meters, and the maps in and out. */
export function makeFrame(body, nb) {
  const n = v3.norm(nb), ax = body.basis ? body.basis[2] : [0, 0, 1];
  let e2 = v3.sub(ax, v3.mul(n, v3.dot(ax, n)));
  if (v3.len(e2) < 1e-6) e2 = v3.cross(n, [1, 0, 0]);
  e2 = v3.norm(e2);
  const e1 = v3.norm(v3.cross(e2, n)); // (east: e1 x e2 = up)
  const R = body.R;
  /** The body-fixed unit direction over local (x, y). */
  const dir = (x, y) => v3.norm(v3.add(v3.mul(n, R), v3.mul(v3.add(v3.mul(e1, x), v3.mul(e2, y)), 0.001)));
  const frame = {
    n, e1, e2, R,
    dir,
    /** The ground's height over the sphere at (x, y), meters. */
    ground: (x, y) => relief(body, dir(x, y)) * 1000,
    /** A point in the body-fixed frame (km) at height z m over local (x, y). */
    point: (x, y, z) => v3.mul(dir(x, y), R + z / 1000),
    /** The local (x, y) of a body-fixed point (km) (the inverse of dir, near the origin). */
    local: (p) => { const d = v3.norm(p), k = R / Math.max(1e-9, v3.dot(d, n)); const q = v3.sub(v3.mul(d, k), v3.mul(n, R)); return [v3.dot(q, e1) * 1000, v3.dot(q, e2) * 1000]; },
    /** The body-fixed forward and up vectors of an attitude at (x, y): heading psi (rad), bank and pitch (rad, bank positive to starboard down). */
    attitude: (x, y, psi, bank = 0, pitch = 0) => {
      const up = dir(x, y), h = v3.add(v3.mul(e1, Math.cos(psi)), v3.mul(e2, Math.sin(psi)));
      let f = v3.norm(v3.sub(h, v3.mul(up, v3.dot(h, up))));
      let r = v3.norm(v3.cross(f, up)), u = up;
      // pitch about the right axis (nose up positive), bank about the nose (starboard down positive)
      const rot = (v, axis, a) => { const c = Math.cos(a), s = Math.sin(a), d = v3.dot(axis, v), x2 = v3.cross(axis, v); return [v[0] * c + x2[0] * s + axis[0] * d * (1 - c), v[1] * c + x2[1] * s + axis[1] * d * (1 - c), v[2] * c + x2[2] * s + axis[2] * d * (1 - c)]; };
      if (pitch) { f = rot(f, r, pitch); u = rot(u, r, pitch); }
      if (bank) { r = rot(r, f, bank); u = rot(u, f, bank); }
      return { f, r, u };
    },
  };
  return frame;
}

// ───────── a centerline ─────────
/** A polyline resampled at a uniform step: [{ x, y, s, hd }] (hd: the way it heads). closed: the last point joins the first. */
export function resample(raw, step, closed) {
  const P = closed ? [...raw, raw[0]] : raw, cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y));
  const total = cum[cum.length - 1], n = Math.max(2, Math.round(total / step)), out = [];
  let j = 0;
  for (let i = 0; i < (closed ? n : n + 1); i++) {
    const s = (total * i) / n;
    while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const t = (s - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]);
    out.push({ x: lerp(P[j].x, P[j + 1].x, t), y: lerp(P[j].y, P[j + 1].y, t), s });
  }
  const m = out.length;
  for (let i = 0; i < m; i++) {
    const a = out[closed ? (i + m - 1) % m : Math.max(0, i - 1)], b = out[closed ? (i + 1) % m : Math.min(m - 1, i + 1)];
    out[i].hd = Math.atan2(b.y - a.y, b.x - a.x);
  }
  return { pts: out, length: total };
}
/** Catmull-Rom through points (closed or open), dense. */
export function spline(P, closed, per = 12) {
  const n = P.length, out = [];
  const at = (i) => P[closed ? ((i % n) + n) % n : clamp(i, 0, n - 1)];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y) });
    }
  }
  if (!closed) out.push({ ...P[n - 1] });
  return out;
}
/** The signed curvature (1/m, left positive) at each point of a resampled line. */
export function curvature(pts, closed) {
  const m = pts.length;
  return pts.map((p, i) => {
    const a = pts[closed ? (i + m - 1) % m : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % m : Math.min(m - 1, i + 1)];
    let d = b.hd - a.hd; d = Math.atan2(Math.sin(d), Math.cos(d));
    const ds = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return d / ds;
  });
}

// ───────── what a track is made of ─────────
/** Gates, pylons-to-be and rocks on a centerline. */
function furnish(tr, G, rnd) {
  const { pts } = tr, n = pts.length;
  tr.gates = [];
  const count = Math.max(4, Math.round(tr.length / lerp(tr.kind === 'circuit' ? TRACK.spacing[0] : TRACK.p2pSpacing[0], tr.kind === 'circuit' ? TRACK.spacing[1] : TRACK.p2pSpacing[1], rnd())));
  tr.gateCount = count;
  const stepIdx = tr.kind === 'circuit' ? n / count : (n - 1) / (count - 1 + 1e-9);
  for (let k = 0; k < count; k++) {
    const i = tr.kind === 'circuit' ? Math.round(k * stepIdx) % n : Math.min(n - 1, Math.round((k + 1) * ((n - 1) / count)));
    const p = pts[i];
    tr.gates.push({ k, i, x: p.x, y: p.y, hd: p.hd, s: p.s, g: G(p.x, p.y) });
  }
  for (const p of pts) p.g = G(p.x, p.y);
  // rocks beside the line (some close enough to cut a corner into), here and there a big one
  tr.rocks = [];
  const r2 = rnd;
  for (let i = 12; i < n; i += 5 + Math.floor(r2() * 5)) {
    if (r2() > 0.62) continue;
    const p = pts[i], side = r2() < 0.5 ? -1 : 1, off = 24 + r2() * 38, big = r2() < 0.08, rad = big ? 11 + r2() * 12 : 2.2 + r2() * 4.6;
    const x = p.x - Math.sin(p.hd) * off * side, y = p.y + Math.cos(p.hd) * off * side;
    if (tr.gates.some((g) => Math.hypot(g.x - x, g.y - y) < 45)) continue;
    if (Math.hypot(x, y) < TRACK.keepOut + 60) continue;
    tr.rocks.push({ x, y, r: rad, h: rad * (big ? 1.2 : 1.7), seed: 1 + Math.floor(r2() * 99999), kind: 'rock', g: G(x, y) });
  }
}

/** Which of a track's points a local (x, y) is nearest, searching near a hint (an index) first. */
export function nearestPoint(tr, x, y, hint = 0, span = 40, line = null) {
  const pts = line || tr.pts, n = pts.length;
  let best = -1, bd = Infinity;
  const test = (i) => { const d = (pts[i].x - x) ** 2 + (pts[i].y - y) ** 2; if (d < bd) { bd = d; best = i; } };
  if (tr.kind === 'circuit') for (let k = -span; k <= span; k++) test(((hint + k) % n + n) % n);
  else for (let k = Math.max(0, hint - span); k <= Math.min(n - 1, hint + span); k++) test(k);
  if (bd > 160 * 160 || best < 0) for (let i = 0; i < n; i++) test(i); // (lost: all of them)
  return { i: best, d: Math.sqrt(bd) };
}

/** The start grid: slots (x, y, psi) behind the first gate, two across, rows 16 m apart; slot 0 is the pole. */
function gridOf(tr) {
  const g0 = tr.gates[0], p0 = tr.pts[g0.i], slots = [];
  for (let k = 0; k < 8; k++) {
    const row = Math.floor(k / 2), side = k % 2 ? 1 : -1, back = 20 + row * 17 + (k % 2) * 6;
    const j = tr.kind === 'circuit' ? ((g0.i - Math.round(back / TRACK.lineStep)) % tr.pts.length + tr.pts.length) % tr.pts.length : Math.max(0, g0.i - Math.round(back / TRACK.lineStep));
    const q = tr.pts[j], px = -Math.sin(q.hd), py = Math.cos(q.hd);
    slots.push({ x: q.x + px * side * 8, y: q.y + py * side * 8, psi: q.hd });
  }
  void p0;
  return slots;
}

// ───────── circuits ─────────
/**
 * A circuit round a settlement. site: { name, nb } (the settlement's body-fixed direction); seed: anything (the same
 * gives the same track); length (m, optional): the target length, else from the seed (4 to 10 km). Returns a track.
 */
export function circuitTrack(body, site, seed, length = null) {
  const G0 = makeFrame(body, site.nb), rnd0 = rngOf(`${seed}:circuit`);
  const L = length || lerp(TRACK.circuitLength[0], TRACK.circuitLength[1], rnd0());
  let best = null;
  for (let attempt = 0; attempt < 28; attempt++) {
    const rnd = rngOf(`${seed}:circuit:${attempt}`);
    const h2 = 0.12 + rnd() * 0.3, h3 = 0.06 + rnd() * 0.2, h4 = rnd() * 0.12, p2 = rnd() * 6.283, p3 = rnd() * 6.283, p4 = rnd() * 6.283, sx = 1 + rnd() * 0.7, rot = rnd() * 6.283, way = rnd() < 0.5 ? 1 : -1;
    const raw = [];
    for (let i = 0; i < 360; i++) {
      const th = (i / 360) * 6.283185, rr = 1 + h2 * Math.cos(2 * th + p2) + h3 * Math.cos(3 * th + p3) + h4 * Math.cos(4 * th + p4);
      const x = rr * Math.cos(th) * sx, y = rr * Math.sin(th);
      raw.push({ x: x * Math.cos(rot) - y * Math.sin(rot), y: x * Math.sin(rot) + y * Math.cos(rot) });
    }
    let per = 0;
    for (let i = 0; i < raw.length; i++) per += Math.hypot(raw[(i + 1) % raw.length].x - raw[i].x, raw[(i + 1) % raw.length].y - raw[i].y);
    const k = L / per, a0 = rnd() * 6.283;
    // (where it lies: its middle out from the settlement by what the loop's own size and the clearance ask for)
    let pts = raw.map((p) => ({ x: p.x * k, y: p.y * k }));
    const ext = Math.max(...pts.map((p) => Math.hypot(p.x, p.y)));
    const off = ext + TRACK.clear + 40;
    pts = pts.map((p) => ({ x: p.x + Math.cos(a0) * off * 0.78, y: p.y + Math.sin(a0) * off * 0.78 }));
    let line = resample(pts, TRACK.lineStep, true);
    // the point nearest the settlement is where the start is, and it keeps its distance
    const dmin = Math.min(...line.pts.map((p) => Math.hypot(p.x, p.y)));
    if (dmin < TRACK.clear) { const sh = TRACK.clear - dmin + 30, dx = Math.cos(a0) * sh, dy = Math.sin(a0) * sh; line = resample(pts.map((p) => ({ x: p.x + dx, y: p.y + dy })), TRACK.lineStep, true); }
    if (way < 0) { line.pts.reverse(); line.pts.forEach((p, i) => { p.s = i * (line.length / line.pts.length); }); resetHeading(line.pts, true); }
    const kv = curvature(line.pts, true), kmax = Math.max(...kv.map(Math.abs));
    let wet = 0, steep = 0, over = 0, hmin = Infinity, hmax = -Infinity;
    const gs = line.pts.map((p) => G0.ground(p.x, p.y));
    for (let i = 0; i < gs.length; i++) {
      const p = line.pts[i], q = gs[(i + 1) % gs.length];
      const sl = Math.abs(q - gs[i]) / TRACK.lineStep;
      steep += Math.max(0, sl - 0.1) ** 2; over += sl;
      hmin = Math.min(hmin, gs[i]); hmax = Math.max(hmax, gs[i]);
      if (body.seas && i % 3 === 0 && wetAt(body, G0.dir(p.x, p.y))) wet++;
    }
    const cost = wet * 1e4 + Math.max(0, kmax - TRACK.maxCurve) * 3e5 + steep * 4e3 + (over / gs.length) * 300 + (hmax - hmin) * 0.02;
    if (!best || cost < best.cost) best = { cost, line, attempt };
  }
  const tr = { kind: 'circuit', seed: String(seed), siteName: site.name, bodyId: body.id, nb: site.nb, frame: G0, pts: best.line.pts, length: best.line.length, laps: best.line.length < 6500 ? 3 : 2, ground: G0.ground, attempt: best.attempt };
  const rnd = rngOf(`${seed}:furnish`);
  furnish(tr, G0.ground, rnd);
  tr.slots = gridOf(tr);
  // the start is the gate nearest the settlement: the points renumbered to begin there
  rebase(tr);
  tr.id = `circuit:${body.id}:${site.id || site.name}:${strHash(String(seed)).toString(36)}`;
  tr.name = `${site.name} ${['Circuit', 'Loop', 'Ring', 'Sprint', 'Run'][Math.floor(rnd() * 5)]}`;
  tr.obstacles = [{ x: 0, y: 0, r: TRACK.keepOut, h: 48, kind: 'dome' }, ...tr.rocks];
  tr.index = buildIndex(tr.obstacles);
  return tr;
}
export function resetHeading(pts, closed) {
  const m = pts.length;
  for (let i = 0; i < m; i++) {
    const a = pts[closed ? (i + m - 1) % m : Math.max(0, i - 1)], b = pts[closed ? (i + 1) % m : Math.min(m - 1, i + 1)];
    pts[i].hd = Math.atan2(b.y - a.y, b.x - a.x);
  }
}
/** Renumber a circuit's points and gates so gate 0 is the one nearest the settlement. */
function rebase(tr) {
  let best = 0, bd = Infinity;
  tr.gates.forEach((g, k) => { const d = Math.hypot(g.x, g.y); if (d < bd) { bd = d; best = k; } });
  if (best === 0) return;
  const shift = tr.gates[best].i, n = tr.pts.length;
  tr.pts = tr.pts.map((_, i) => tr.pts[(i + shift) % n]);
  let s = 0; tr.pts.forEach((p, i) => { p.s = i * (tr.length / n); s = p.s; }); void s;
  tr.gates = tr.gates.map((g, k) => { const src = tr.gates[(k + best) % tr.gates.length]; return { ...src, k, i: (src.i - shift + n) % n, s: ((src.i - shift + n) % n) * (tr.length / n) }; });
  tr.slots = gridOf(tr);
}

// ───────── point to point ─────────
/** Settlements on a body within range of one another: [{ a, b, km }], the nearer first within TRACK.p2pRange. */
export function p2pPairs(scene) {
  const out = [];
  for (let i = 0; i < scene.bases.length; i++) for (let j = i + 1; j < scene.bases.length; j++) {
    const A = scene.bases[i], B = scene.bases[j];
    if (A.bodyId !== B.bodyId) continue;
    const body = scene.byId[A.bodyId], km = Math.acos(clamp(v3.dot(A.nb, B.nb), -1, 1)) * body.R;
    if (km >= TRACK.p2pRange[0] && km <= TRACK.p2pRange[1]) out.push({ a: A, b: B, km });
  }
  return out;
}
/** Where a relay mast stands for a run out of a settlement with no other near: seeded, 12 to 38 km off over dry ground. */
export function relayFor(body, site, seed) {
  const rnd = rngOf(`${seed}:relay`), F = makeFrame(body, site.nb);
  for (let k = 0; k < 40; k++) {
    const km = 12 + rnd() * 26, a = rnd() * 6.283, x = Math.cos(a) * km * 1000, y = Math.sin(a) * km * 1000;
    if (body.seas && wetAt(body, F.dir(x, y))) continue;
    return { x, y, dir: F.dir(x, y), km };
  }
  return null;
}

/**
 * A run from one settlement to another (a, b: { name, nb }) or to a relay mast (b: { name, x, y } in a's local frame).
 * The route is found over the ground on a 400 m grid (A*): steep ground costs a lot, wet ground can't be crossed,
 * and a height above the lowest ground in the band costs a little, so it keeps to the valleys.
 */
export function p2pTrack(body, a, b, seed) {
  const F = makeFrame(body, a.nb), rnd = rngOf(`${seed}:p2p`);
  const end = b.x != null ? { x: b.x, y: b.y } : (() => { const q = F.local(v3.mul(b.nb, body.R)); return { x: q[0], y: q[1] }; })();
  const D = Math.hypot(end.x, end.y), cell = TRACK.cell, ux = end.x / D, uy = end.y / D, px = -uy, py = ux;
  const half = Math.max(2000, D * 0.22), nU = Math.ceil(D / cell) + 2, nV = Math.ceil((2 * half) / cell) + 1;
  const hc = new Map(), H = (i, j) => { const k = i * 4096 + j; let v = hc.get(k); if (v === undefined) { const x = ux * i * cell + px * (j - (nV - 1) / 2) * cell, y = uy * i * cell + py * (j - (nV - 1) / 2) * cell; v = { h: F.ground(x, y), x, y, wet: body.seas && wetAt(body, F.dir(x, y)) }; hc.set(k, v); } return v; };
  let hRef = Infinity;
  for (let i = 0; i < nU; i += 3) for (let j = 0; j < nV; j += 3) hRef = Math.min(hRef, H(i, j).h);
  const goalI = Math.round(D / cell), goalJ = (nV - 1) / 2, startJ = goalJ;
  const key = (i, j) => i * 4096 + j, open = new Map(), came = new Map(), gs = new Map();
  const hf = (i, j) => Math.hypot((goalI - i) * cell, (goalJ - j) * cell);
  gs.set(key(0, startJ), 0); open.set(key(0, startJ), hf(0, startJ));
  let found = false;
  for (let guard = 0; guard < 60000 && open.size; guard++) {
    let ck = -1, cf = Infinity;
    for (const [k, f] of open) if (f < cf) { cf = f; ck = k; }
    open.delete(ck);
    const ci = Math.floor(ck / 4096), cj = ck % 4096;
    if (ci === goalI && Math.abs(cj - goalJ) < 1) { found = true; break; }
    const C = H(ci, cj);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue;
      const ni = ci + di, nj = cj + dj;
      if (ni < 0 || ni >= nU || nj < 0 || nj >= nV) continue;
      const N = H(ni, nj);
      if (N.wet) continue;
      const d = Math.hypot(di, dj) * cell, sl = Math.abs(N.h - C.h) / d;
      const step = d * (1 + 2.2 * (sl / 0.22) ** 2 + (sl > 0.45 ? 40 : 0)) + d * 0.0006 * Math.max(0, (N.h + C.h) / 2 - hRef);
      const g = gs.get(ck) + step, nk = key(ni, nj);
      if (g < (gs.get(nk) ?? Infinity)) { gs.set(nk, g); came.set(nk, ck); open.set(nk, g + hf(ni, nj) * 1.0); }
    }
  }
  if (!found) return null;
  const path = [];
  for (let k = key(goalI, goalJ), guard = 0; k !== undefined && guard < 5000; k = came.get(k), guard++) { const q = H(Math.floor(k / 4096), k % 4096); path.push({ x: q.x, y: q.y }); }
  path.reverse();
  // (from the settlement's own ground, not its middle, and to the other's; smoothed)
  const cut = (P, from, to) => { const out = []; let s = 0; for (let i = 0; i < P.length; i++) { if (i) s += Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y); out.push({ ...P[i], s }); } return out.filter((p) => p.s >= from && p.s <= to); };
  const total = path.reduce((s, p, i) => (i ? s + Math.hypot(p.x - path[i - 1].x, p.y - path[i - 1].y) : 0), 0);
  const trimmed = cut(path, 700, total - 700);
  if (trimmed.length < 4) return null;
  // (the grid's own kinks eased out: a few passes of averaging, the ends held, so a bend is a bend a speeder can take)
  let sm = resample(spline(trimmed, false, 10), TRACK.lineStep, false);
  for (let pass = 0; pass < 14; pass++) {
    const q = sm.pts, w = 6;
    sm = resample(q.map((p, i) => { if (i < 2 || i > q.length - 3) return { x: p.x, y: p.y }; let x = 0, y = 0, c = 0; for (let k = -w; k <= w; k++) { const j = Math.max(0, Math.min(q.length - 1, i + k)); x += q[j].x; y += q[j].y; c++; } return { x: x / c, y: y / c }; }), TRACK.lineStep, false);
  }
  const line = sm;
  const tr = { kind: 'p2p', seed: String(seed), siteName: a.name, endName: b.name, bodyId: body.id, nb: a.nb, frame: F, pts: line.pts, length: line.length, laps: 1, ground: F.ground, end };
  furnish(tr, F.ground, rngOf(`${seed}:furnish`));
  tr.slots = gridOf(tr);
  tr.id = `p2p:${body.id}:${a.id || a.name}:${b.id || b.name}:${strHash(String(seed)).toString(36)}`;
  tr.name = `${a.name} to ${b.name}`;
  tr.obstacles = [{ x: 0, y: 0, r: TRACK.keepOut, h: 48, kind: 'dome' }, ...(b.x == null ? [{ x: end.x, y: end.y, r: TRACK.keepOut, h: 48, kind: 'dome' }] : []), ...tr.rocks];
  tr.index = buildIndex(tr.obstacles);
  return tr;
}

// ───────── obstacles ─────────
/** A grid of cells over the obstacles, so a speeder asks only the few near it. */
export function buildIndex(obs) {
  const cell = 120, map = new Map();
  obs.forEach((o, i) => {
    const r = o.r + 4;
    for (let cx = Math.floor((o.x - r) / cell); cx <= Math.floor((o.x + r) / cell); cx++) for (let cy = Math.floor((o.y - r) / cell); cy <= Math.floor((o.y + r) / cell); cy++) { const k = `${cx},${cy}`; (map.get(k) || map.set(k, []).get(k)).push(i); }
  });
  return { cell, map, obs };
}
/** The obstacles near (x, y) within r. */
export function obstaclesNear(tr, x, y, r = 4) {
  const I = tr.index, out = [], c = I.cell, seen = new Set();
  for (let cx = Math.floor((x - r) / c); cx <= Math.floor((x + r) / c); cx++) for (let cy = Math.floor((y - r) / c); cy <= Math.floor((y + r) / c); cy++) for (const i of I.map.get(`${cx},${cy}`) || []) if (!seen.has(i)) { seen.add(i); out.push(I.obs[i]); }
  return out;
}

// ───────── what's along the line ─────────
/**
 * The pylons along the line near a point of it (index i), within `ahead` and `behind` meters: [{ x, y, g, side, hd, k }]
 * at both sides every `every` m, close to the line so the ground goes by between them. Pure, on demand: a track keeps none.
 */
export function pylonsNear(tr, i, ahead = 900, behind = 120, every = 46, off = 17) {
  const out = [], n = tr.pts.length, per = Math.max(1, Math.round(every / TRACK.lineStep));
  const from = -Math.round(behind / TRACK.lineStep), to = Math.round(ahead / TRACK.lineStep);
  for (let k = from; k <= to; k++) {
    let j = i + k;
    if (tr.kind === 'circuit') j = ((j % n) + n) % n; else if (j < 0 || j >= n) continue;
    if (((j % per) + per) % per !== 0) continue;
    const p = tr.pts[j], nx = -Math.sin(p.hd), ny = Math.cos(p.hd);
    for (const side of [-1, 1]) {
      const x = p.x + nx * off * side, y = p.y + ny * off * side;
      out.push({ x, y, g: tr.ground(x, y), side, hd: p.hd, k: j });
    }
  }
  return out;
}
/** Chevron markers on the ground along the line itself, every `every` m, over the same stretch: [{ x, y, g, hd, k }]. */
export function markersNear(tr, i, ahead = 700, behind = 60, every = 100) {
  const out = [], n = tr.pts.length, per = Math.max(1, Math.round(every / TRACK.lineStep));
  for (let k = -Math.round(behind / TRACK.lineStep); k <= Math.round(ahead / TRACK.lineStep); k++) {
    let j = i + k;
    if (tr.kind === 'circuit') j = ((j % n) + n) % n; else if (j < 0 || j >= n) continue;
    if (((j % per) + per) % per !== 0) continue;
    const p = tr.pts[j];
    out.push({ x: p.x, y: p.y, g: tr.ground(p.x, p.y), hd: p.hd, k: j });
  }
  return out;
}

/** The target length of a circuit from its seed (m): what circuitTrack makes when it's given none. */
export const circuitLengthFor = (seed) => lerp(TRACK.circuitLength[0], TRACK.circuitLength[1], rngOf(`${seed}:circuit`)());

/**
 * A track from a mission's spec: { kind: 'circuit' | 'p2p', seed, baseId, partnerId? (a settlement), dev?: { bodyId } }. The settlement is
 * the scene's own; a dev spec (no settlement: the developer page, a test) goes on a seeded dry spot of a world. Null where there's no
 * route (a point to point run the ground won't give).
 */
export function trackFromSpec(scene, spec) {
  if (spec.kind === 'water') return waterFromSpec(scene, spec); // (the sea round an ocean station: watertrack.js)
  if (spec.kind === 'tube') return tubeFromSpec(scene, spec); // (a tube track on a site, above the ground: tubetrack.js)
  if (spec.kind === 'cloud') return cloudFromSpec(scene, spec); // (a course round an aerostat in a giant's air: cloudtrack.js)
  const base = spec.baseId ? scene.bases.find((b) => b.id === spec.baseId) : null;
  const body = base ? scene.byId[base.bodyId] : scene.byId[spec.dev && spec.dev.bodyId];
  if (!body) return null;
  const site = base ? siteOfBase(base) : devSite(body, spec.seed);
  if (!site) return null;
  if (spec.kind === 'built') return builtFromSpec(scene, spec);
  if (spec.kind === 'circuit') return circuitTrack(body, site, spec.seed, circuitLengthFor(spec.seed));
  const partner = spec.partnerId ? scene.bases.find((b) => b.id === spec.partnerId) : null;
  if (partner) return p2pTrack(body, site, siteOfBase(partner), spec.seed);
  const relay = relayFor(body, site, spec.seed);
  return relay ? p2pTrack(body, site, { name: `${site.name} Relay`, x: relay.x, y: relay.y }, spec.seed) : null;
}
/** A dry, level-ish spot on a world for a track with no settlement (the developer page): seeded, so the same every time. */
export function devSite(body, seed) {
  const rnd = rngOf(`${seed}:site`);
  for (let k = 0; k < 120; k++) {
    const nb = atLatLon(body, (rnd() - 0.5) * 1.2, rnd() * 6.283);
    if (body.seas && wetAt(body, nb)) continue;
    const F = makeFrame(body, nb);
    let lo = Infinity, hi = -Infinity;
    for (const [x, y] of [[0, 0], [600, 0], [-600, 0], [0, 600], [0, -600]]) { const g = F.ground(x, y); lo = Math.min(lo, g); hi = Math.max(hi, g); }
    if (hi - lo < 90) return { id: `dev:${body.id}:${k}`, name: `${body.name} Test Field`, nb };
  }
  return null;
}

/** A body-fixed-direction site for a settlement of a scene (the scene's own record), as circuitTrack wants it. */
export const siteOfBase = (base) => ({ id: base.id, name: base.name, nb: base.nb });
export { atLatLon };
