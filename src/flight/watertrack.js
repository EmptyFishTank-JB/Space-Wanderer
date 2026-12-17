// A race course on the open sea round an ocean station (src/flight/oceanstation.js): the same track as racetrack.js makes (a line of points, gates, a grid, rocks,
// obstacles) laid on water. Two shapes, both seeded by the station and the seed, so the same station gives the same course:
//   CIRCUIT: a loop round the station, 3.3 to 5.6 km, three laps, 480 to 640 m between gates, keeping well off its skirt and its pads and clear of the rig's columns;
//   RUN:     from the pontoon grid by the station out to sea and back in a long bend, to the drilling rig, the last gate between its columns (the finish is under the rig's deck).
// The gates alternate a floating RING and an ARCH on two pontoons; lit buoys mark the line (a red can to port, a green cone to starboard, a white spar on the outside of a bend);
// floating light posts stand off the line for the night; the grid is a pontoon raft; the obstacles are the station's skirt and its pads, the rig's four columns and a few sea
// rocks and stacks (kinds: 'dome' the station (it draws itself), 'leg' a column of the rig, 'rock' a rock: the rocks' radius is the knock's, a leg is a solid column).
// The hazards are the rogue swells (watersurface.js: great crests that run through the course now and then, many on a STORM board) and the columns.
// A track has track.water: the surface (watersurface.js), whose clock the race sets, and track.ground is the sea's height now. Pure: no DOM.
import { v3 } from './world3d.js';
import { makeFrame, rngOf, TRACK, resample, spline, curvature, resetHeading, buildIndex } from './racetrack.js';
import { strHash } from '../render/gfx.js';
import { waterSurface } from './watersurface.js';
import { RING, PAD, RIG, rigLegs, padAt } from './oceanstation.js';
import { placingsOf, solidsOf } from './trackside.js';

const lerp = (a, b, t) => a + (b - a) * t;
const TAU = Math.PI * 2;
/** The water course's numbers. */
export const WATER = {
  spacing: [480, 640], // between gates on a circuit, m
  halfWidth: 20, // a gate counts within this far of its middle, m: the whole structure (the ring's frame reaches 19.6 m out, the arch's pontoons 19.1 m), so passing near its ends still counts
  circuitLength: [3300, 5600],
  keepStation: 360, // the least the line comes to the station's middle, m
  keepLeg: 75, // ...and to a column of the rig
  buoyEvery: 100, buoyOff: 27, postEvery: 160, postOff: 48, // the buoys beside the line and the light posts further out, m
  maxCurve: 1 / 130,
  rigCenter: [-RIG.y, RIG.x], // the rig's middle in the track's frame (x east, y north): the station's model has x north, y west
};
/** A point of the station's model frame (x north, y west) in the track's (x east, y north). */
export const toLocal = (mx, my) => [-my, mx];

/** The things in the sea a craft can hit: the station, its pads, the rig's columns (the track's frame). */
export function seaObstacles() {
  const out = [{ x: 0, y: 0, r: RING.skirt + 6, h: 30, kind: 'dome', name: 'the skirt' }];
  PAD.angles.forEach((_, i) => { const [mx, my] = padAt(i + 1), [x, y] = toLocal(mx, my); out.push({ x, y, r: PAD.r + 5, h: 11, kind: 'dome', name: `pad ${i + 1}` }); });
  for (const l of rigLegs()) { const [x, y] = toLocal(l.x, l.y); out.push({ x, y, r: l.r + 1.6, h: 40, kind: 'leg', name: 'a rig column' }); }
  return out;
}

const minDist = (pts, f) => { let m = Infinity; for (const p of pts) m = Math.min(m, f(p)); return m; };

/** The circuit's line: a loop of seeded shape round the station. */
function circuitLine(seed, legs) {
  let best = null;
  for (let attempt = 0; attempt < 48; attempt++) {
    const rnd = rngOf(`${seed}:wcircuit:${attempt}`), Rm = lerp(560, 780, rnd()), h2 = 0.04 + 0.13 * rnd(), h3 = 0.02 + 0.08 * rnd(), p2 = rnd() * TAU, p3 = rnd() * TAU, sx = 1 + rnd() * 0.3, rot = rnd() * TAU, way = rnd() < 0.5 ? 1 : -1;
    const raw = [];
    for (let i = 0; i < 360; i++) {
      const th = (i / 360) * TAU, rr = Rm * (1 + h2 * Math.cos(2 * th + p2) + h3 * Math.cos(3 * th + p3)), x = rr * Math.cos(th) * sx, y = rr * Math.sin(th);
      raw.push({ x: x * Math.cos(rot) - y * Math.sin(rot), y: x * Math.sin(rot) + y * Math.cos(rot) });
    }
    let line = resample(raw, TRACK.lineStep, true);
    if (way < 0) { line.pts.reverse(); line.pts.forEach((p, i) => { p.s = i * (line.length / line.pts.length); }); resetHeading(line.pts, true); }
    const kv = curvature(line.pts, true), kmax = Math.max(...kv.map(Math.abs)), dS = minDist(line.pts, (p) => Math.hypot(p.x, p.y));
    const dL = Math.min(...legs.map((l) => minDist(line.pts, (p) => Math.hypot(p.x - l.x, p.y - l.y))));
    const cost = Math.max(0, WATER.keepStation - dS) * 20 + Math.max(0, WATER.keepLeg - dL) * 30 + Math.max(0, kmax - WATER.maxCurve) * 6e5 + Math.max(0, WATER.circuitLength[0] - line.length) + Math.max(0, line.length - WATER.circuitLength[1]) + attempt * 0.2;
    if (!best || cost < best.cost) best = { cost, line, attempt };
  }
  return best;
}

/** The run's line: from the grid by the station out to sea and round, in to the rig and through it between its two northern columns. */
function runLine(seed, rigC) {
  let best = null;
  for (let attempt = 0; attempt < 24; attempt++) {
    const rnd = rngOf(`${seed}:wrun:${attempt}`), a0 = (rnd() - 0.5) * 0.7, dir = rnd() < 0.5 ? 1 : -1, polar = (a, r) => ({ x: Math.cos(a) * r, y: Math.sin(a) * r });
    const way = [polar(a0, 470), polar(a0 + dir * (0.45 + 0.2 * rnd()), 820 + 200 * rnd()), polar(a0 + dir * (1.2 + 0.3 * rnd()), 1250 + 300 * rnd()), polar(a0 + dir * (2.35 + 0.3 * rnd()), 1250 + 250 * rnd()),
      { x: rigC[0], y: rigC[1] + 640 }, { x: rigC[0], y: rigC[1] + 360 }, { x: rigC[0], y: rigC[1] + 150 }, { x: rigC[0], y: rigC[1] }];
    // (a spline through them, then the last stretch straightened: the line down the gap between the columns is the straight one)
    const sp = spline(way, false, 14);
    let line = resample(sp, TRACK.lineStep, false);
    for (let it = 0; it < 6; it++) { const q = line.pts, w = 5; line = resample(q.map((p, i) => { if (i < 2 || i > q.length - 3 || Math.abs(p.y - rigC[1]) < 520 && Math.abs(p.x - rigC[0]) < 60) return { x: p.x, y: p.y }; let x = 0, y = 0, c = 0; for (let k = -w; k <= w; k++) { const j = Math.max(0, Math.min(q.length - 1, i + k)); x += q[j].x; y += q[j].y; c++; } return { x: x / c, y: y / c }; }), TRACK.lineStep, false); }
    const kv = curvature(line.pts, false), kmax = Math.max(...kv.map(Math.abs)), dS = minDist(line.pts.slice(0, Math.floor(line.pts.length * 0.9)), (p) => Math.hypot(p.x, p.y));
    const cost = Math.max(0, WATER.keepStation - dS) * 20 + Math.max(0, kmax - WATER.maxCurve) * 6e5 + Math.abs(line.length - 4200) * 0.2 + attempt * 0.2;
    if (!best || cost < best.cost) best = { cost, line, attempt, a0 };
  }
  return best;
}

/** The start grid: slots (x, y, psi) behind the first gate on the pontoon raft, two across, rows 17 m apart (racetrack.js gridOf's, on the sea). */
function gridOf(tr) {
  const g0 = tr.gates[0], slots = [], n = tr.pts.length;
  for (let k = 0; k < 8; k++) {
    const row = Math.floor(k / 2), side = k % 2 ? 1 : -1, back = 22 + row * 17 + (k % 2) * 6;
    const j = tr.kind === 'circuit' ? (((g0.i - Math.round(back / TRACK.lineStep)) % n) + n) % n : Math.max(0, g0.i - Math.round(back / TRACK.lineStep));
    const q = tr.pts[j], px = -Math.sin(q.hd), py = Math.cos(q.hd);
    slots.push({ x: q.x + px * side * 8, y: q.y + py * side * 8, psi: q.hd });
  }
  return slots;
}

/**
 * The checkpoint and finish markers (tr.buoys, styles 'check' and 'finish'): a lit tower either side of each gate's approach (60 m before it, `gate` its k, glowing when that gate is the next),
 * and tall chequered poles either side of the finish. Every gate's role: 'start' (the first), 'finish' (a run's last), else 'check'.
 */
function markGates(tr) {
  for (const g of tr.gates) g.role = g.start ? 'start' : g.finish ? 'finish' : 'check';
  for (const g of tr.gates) {
    const nx = -Math.sin(g.hd), ny = Math.cos(g.hd);
    for (const side of [-1, 1]) {
      if (g.k > 0 || tr.kind === 'circuit') tr.buoys.push({ x: g.x - Math.cos(g.hd) * 60 + nx * 27 * side, y: g.y - Math.sin(g.hd) * 60 + ny * 27 * side, style: 'check', side, gate: g.k, i: g.i });
      if (g.role === 'finish' || (g.role === 'start' && tr.kind === 'circuit')) tr.buoys.push({ x: g.x + nx * 25 * side, y: g.y + ny * 25 * side, style: 'finish', side, i: g.i });
    }
  }
}

/** Gates, rocks, buoys and light posts on a line. */
function furnish(tr, rnd, obstacles) {
  const { pts } = tr, n = pts.length, circuit = tr.kind === 'circuit';
  const count = Math.max(5, Math.round(tr.length / lerp(WATER.spacing[0], WATER.spacing[1], rnd())));
  tr.gates = [];
  for (let k = 0; k < count; k++) {
    const i = circuit ? Math.round((k * n) / count) % n : Math.min(n - 1, Math.round(((k + 1) * (n - 1)) / count)), p = pts[i];
    tr.gates.push({ k, i, x: p.x, y: p.y, hd: p.hd, s: p.s, g: 0, style: k % 2 ? 'arch' : 'ring', hw: WATER.halfWidth });
  }
  tr.gateCount = count;
  const near = (x, y, d) => tr.gates.some((g) => Math.hypot(g.x - x, g.y - y) < d);
  const clearOf = (x, y, d) => obstacles.every((o) => Math.hypot(o.x - x, o.y - y) > o.r + d);
  // rocks and stacks beside the line
  tr.rocks = [];
  for (let i = 12; i < n; i += 6 + Math.floor(rnd() * 6)) {
    if (rnd() > 0.5) continue;
    const p = pts[i], side = rnd() < 0.5 ? -1 : 1, off = 34 + rnd() * 46, big = rnd() < 0.1, rad = big ? 10 + rnd() * 12 : 2.4 + rnd() * 4.2;
    const x = p.x - Math.sin(p.hd) * off * side, y = p.y + Math.cos(p.hd) * off * side;
    if (near(x, y, 60) || !clearOf(x, y, big ? 60 : 30) || Math.hypot(x, y) < WATER.keepStation) continue;
    tr.rocks.push({ x, y, r: rad, h: rad * (big ? 1.8 : 1.5), seed: 1 + Math.floor(rnd() * 99999), kind: 'rock', g: 0, stack: big });
  }
  // the buoys: a can to port and a cone to starboard every 100 m, a spar on the outside of the bends
  tr.buoys = [];
  const kv = curvature(pts, circuit), per = Math.max(1, Math.round(WATER.buoyEvery / TRACK.lineStep));
  for (let i = 0, pair = 0; i < n; i += per, pair++) {
    const p = pts[i], nx = -Math.sin(p.hd), ny = Math.cos(p.hd);
    if (near(p.x, p.y, 36)) continue;
    // every fifth pair is a lattice tower (lit, with an antenna), the rest a can to port and a cone to starboard; a small lane buoy halfway between them
    for (const side of [-1, 1]) {
      const x = p.x + nx * WATER.buoyOff * side, y = p.y + ny * WATER.buoyOff * side;
      if (!clearOf(x, y, 12) || tr.rocks.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + 10)) continue;
      tr.buoys.push({ x, y, style: pair % 5 === 4 ? 'tower' : side > 0 ? 'can' : 'cone', side, i });
    }
    const h = i + Math.floor(per / 2), q = pts[h % n];
    if (per > 1 && (circuit || h < n)) for (const side of [-1, 1]) {
      const x = q.x - Math.sin(q.hd) * WATER.buoyOff * 0.85 * side, y = q.y + Math.cos(q.hd) * WATER.buoyOff * 0.85 * side;
      if (near(x, y, 36) || !clearOf(x, y, 12) || tr.rocks.some((o) => Math.hypot(o.x - x, o.y - y) < o.r + 10)) continue;
      tr.buoys.push({ x, y, style: 'lane', side, i: h % n });
    }
    if (Math.abs(kv[i]) > 1 / 380 && Math.abs(kv[i]) >= Math.abs(kv[(i + 1) % n]) && Math.abs(kv[i]) >= Math.abs(kv[(i + n - 1) % n])) {
      const side = kv[i] > 0 ? -1 : 1, x = p.x + nx * (WATER.buoyOff + 14) * side, y = p.y + ny * (WATER.buoyOff + 14) * side;
      // (a tight bend gets the big turn marker, a gentle one the white spar)
      if (clearOf(x, y, 12)) tr.buoys.push({ x, y, style: Math.abs(kv[i]) > 1 / 260 ? 'turn' : 'spar', side, i });
    }
  }
  // the light posts, for the night: further out, alternating sides
  tr.posts = [];
  const pe = Math.max(1, Math.round(WATER.postEvery / TRACK.lineStep));
  for (let i = 0, c = 0; i < n; i += pe, c++) {
    const p = pts[i], side = c % 2 ? 1 : -1, x = p.x - Math.sin(p.hd) * WATER.postOff * side, y = p.y + Math.cos(p.hd) * WATER.postOff * side;
    if (near(x, y, 30) || !clearOf(x, y, 15)) continue;
    tr.posts.push({ x, y, i, side });
  }
}

/**
 * A water course. body, base (an ocean station of the scene), kind 'circuit' | 'p2p', seed, storm (the sea's rogue swells many). Returns a track as racetrack.js
 * makes, with `water` (the sea) and `water: true` kinds of marks, or null.
 */
export function waterTrack(body, base, kind, seed, storm = false) {
  const F = makeFrame(body, base.nb), water = waterSurface(body, base.nb, F, { seed: `${seed}:${base.id}`, storm }), obstacles = seaObstacles(), legs = obstacles.filter((o) => o.kind === 'leg'), rigC = WATER.rigCenter;
  let line, extra = {};
  if (kind === 'p2p') { const b = runLine(seed, rigC); line = b.line; extra = { end: { x: rigC[0], y: rigC[1] }, endName: 'the rig' }; } else line = circuitLine(seed, legs).line;
  const tr = { kind, seed: String(seed), siteName: base.name, bodyId: body.id, nb: base.nb, frame: F, pts: line.pts, length: line.length, laps: kind === 'circuit' ? (line.length < 4600 ? 3 : 2) : 1, water, storm, discipline: 'water', hazardKind: storm ? 'storm' : 'swell', ...extra };
  tr.ground = (x, y) => water.h(x, y, water.now);
  const rnd = rngOf(`${seed}:wfurnish`);
  furnish(tr, rnd, obstacles);
  // a circuit's start is its first gate nearest the seeded start angle (east of the station); a run starts where its line does
  if (kind === 'circuit') {
    const a0 = (rngOf(`${seed}:wstart`)() - 0.5) * 1.2;
    let bk = 0, bd = Infinity;
    tr.gates.forEach((g, k) => { const d = Math.abs(Math.atan2(Math.sin(Math.atan2(g.y, g.x) - a0), Math.cos(Math.atan2(g.y, g.x) - a0))); if (d < bd) { bd = d; bk = k; } });
    if (bk) {
      const shift = tr.gates[bk].i, n = tr.pts.length;
      tr.pts = tr.pts.map((_, i) => tr.pts[(i + shift) % n]);
      tr.pts.forEach((p, i) => { p.s = i * (tr.length / n); });
      tr.gates = tr.gates.map((_, k) => { const src = tr.gates[(k + bk) % tr.gates.length]; return { ...src, k, i: (src.i - shift + n) % n, s: ((src.i - shift + n) % n) * (tr.length / n), style: k % 2 ? 'arch' : 'ring' }; });
      for (const b of tr.buoys) b.i = (b.i - shift + n) % n;
      for (const q of tr.posts) q.i = (q.i - shift + n) % n;
    }
  } else { const last = tr.gates[tr.gates.length - 1]; last.style = 'arch'; last.finish = true; last.hw = WATER.halfWidth; }
  tr.gates[0].style = 'arch'; tr.gates[0].start = true;
  markGates(tr);
  tr.slots = gridOf(tr);
  const q0 = tr.pts[Math.max(0, tr.gates[0].i - Math.round(47 / TRACK.lineStep))];
  tr.grid = { x: q0.x, y: q0.y, hd: tr.gates[0].hd, len: 86, wid: 34 };
  tr.id = `${kind}:water:${body.id}:${base.id}:${strHash(String(seed)).toString(36)}${storm ? ':storm' : ''}`;
  tr.name = kind === 'p2p' ? `${base.name} to the rig` : `${base.name} ${['Regatta', 'Buoy Race', 'Cup', 'Sprint', 'Sea Run'][Math.floor(rnd() * 5)]}${storm ? ' (STORM)' : ''}`;
  tr.obstacles = [...obstacles, ...tr.rocks];
  tr.index = buildIndex(tr.obstacles);
  tr.marks = obstacles; // (for the minimap)
  return tr;
}

// ───────── a course from a file (assets/models/harbor-run/course.json): the line, the gates and the grid are the file's; the pieces along it are the trackside kit's (trackside.js), drawn by the card ─────────
const files = new Map();
/** Register a course file by name (a race spec's `file`): course.json parsed, and the pieces' table (data/harbor-run-pieces.json). False if it is not a course. */
export function registerWaterFile(id, course, table) {
  if (!course) { files.delete(id); return true; }
  if (!course.line || !course.gates || !course.slots || !course.props || !table || course.kind !== 'circuit') return false;
  files.set(id, { course, table, placings: placingsOf(course, table) });
  return true;
}
export const waterFileIds = () => [...files.keys()];
/** A registered course file's name, length (km) and laps, for the race board. */
export const waterFileInfo = (id) => { const E = files.get(id); return E ? { name: E.course.name || id, km: E.course.length / 1000, laps: E.course.laps || 2 } : null; };
/** The course file's placings (trackside.js placingsOf), or null. */
export const waterFilePlacings = (id) => (files.get(id) || {}).placings || null;

/** A water course made from a file: its line resampled to TRACK.lineStep, its gates and slots as given; no rocks, buoys, posts or gate meshes of its own (the pieces are all of that), and the pieces' footprints the obstacles. */
/** How far across a file course's gate counts: the whole structure's half span (its piece's bounds across the way, +Y), never less than the file's own halfWidth. */
export const gateSpan = (g, table) => { const P = table && (table.pieces || table)[g.prop], b = P && P.bounds; return Math.max(g.halfWidth || 0, b ? Math.max(Math.abs(b[0][1]), Math.abs(b[1][1])) : 0); };
export function waterFileTrack(body, base, id) {
  const E = files.get(id);
  if (!E) return null;
  const C = E.course, F = makeFrame(body, base.nb), water = waterSurface(body, base.nb, F, { seed: `${id}:${base.id}`, storm: false }), obstacles = [...seaObstacles(), ...solidsOf(E.placings)];
  const line = resample(C.line.map(([x, y]) => ({ x, y })), TRACK.lineStep, true), pts = line.pts;
  const nearest = (x, y) => { let b = 0, bd = Infinity; pts.forEach((p, i) => { const d = (p.x - x) ** 2 + (p.y - y) ** 2; if (d < bd) { bd = d; b = i; } }); return b; };
  const tr = { kind: 'circuit', seed: id, siteName: base.name, bodyId: body.id, nb: base.nb, frame: F, pts, length: line.length, laps: C.laps || 2, water, storm: false, discipline: 'water', hazardKind: 'swell', file: id };
  tr.ground = (x, y) => water.h(x, y, water.now);
  tr.gates = C.gates.map((g) => { const i = nearest(g.x, g.y); return { k: g.k, i, x: g.x, y: g.y, hd: g.hd, s: pts[i].s, g: 0, style: /ring/.test(g.prop) ? 'ring' : 'arch', hw: gateSpan(g, E.table), role: g.role, prop: g.prop, ...(g.role === 'start' ? { start: true } : {}) }; });
  tr.gateCount = tr.gates.length;
  tr.buoys = []; tr.posts = []; tr.rocks = [];
  tr.slots = C.slots.map((q) => ({ x: q.x, y: q.y, psi: q.psi }));
  const g0 = tr.gates[0];
  tr.grid = { x: tr.slots.reduce((a, q) => a + q.x, 0) / tr.slots.length, y: tr.slots.reduce((a, q) => a + q.y, 0) / tr.slots.length, hd: g0.hd, len: 86, wid: 34 };
  tr.id = `circuit:water:${body.id}:${base.id}:${id}`;
  tr.name = C.name || id;
  tr.obstacles = obstacles; tr.index = buildIndex(obstacles);
  tr.marks = seaObstacles(); // (for the minimap)
  return tr;
}

/** A track from a spec { kind: 'water', shape: 'circuit' | 'p2p', seed, baseId, storm }: the scene's ocean station is the place. Null where there is none. */
export function waterFromSpec(scene, spec) {
  const base = spec.baseId ? scene.bases.find((b) => b.id === spec.baseId) : scene.bases.find((b) => b.ocean);
  if (!base || !base.ocean) return null;
  const body = scene.byId[base.bodyId], tr = spec.file ? waterFileTrack(body, base, spec.file) : waterTrack(body, base, spec.shape === 'p2p' ? 'p2p' : 'circuit', spec.seed, !!spec.storm);
  if (tr && scene.mt != null) { tr.water.t0 = scene.mt; tr.water.now = scene.mt; }
  return tr;
}
void v3;
