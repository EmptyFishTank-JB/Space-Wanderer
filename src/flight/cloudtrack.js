// GAS GIANT CLOUD RACING: the courses (docs/cloud-racing/). A course is laid round an aerostat over Mavis 1102 (aerostat.js): it starts in the station's own
// structure (Sagan Spire: a ring of gates hung on cables between the four pad platforms, under them, then one hung from the intake funnel; the Huygens Carrier: a
// gate over the bow, one over the deck, one past the stern, a slalom outboard of the fan pods), dives through the haze to the top of the main cloud deck, runs
// a ribbon of fast air there downwind, ducks into the deck itself (where the lightning lives), turns, comes back upwind along a second ribbon (the straight line
// in it is a headwind; a line arced up out of it is longer but clean), and climbs back to the station. The gates away from the station hang under small
// station-keeping gasbags (drogues), so every gate is "hung", as the TODO asks.
//
// The deep part is laid in the prevailing wind's own axes (the wind atmosphere.js gives at the station at mission time 0: its east and north), so the downwind
// run is downwind on any giant. The ribbons ("streams") are the deck top's shear layer, where atmosphere.js layersAt puts its `layer` peak: their speed is
// 18 m/s plus 28 m/s times that layer, plus 0.8 of the station's own wind, along the wind. cloudrace.js carries a craft inside one along with it.
//
// Everything is in the aerostat's own frame (m: x along its f, y along its r, z up along its u, from its middle); sp.L turns a point into body-fixed km.
// Pure and seeded: the same course every visit, so the best times kept for it stay its own.
import { v3 } from './world3d.js';
import { aerostatById, aerostatsOf, SPIRE_PADS, SPIRE } from './aerostat.js';
import { airAt, weatherOf, cloudBands, layersAt } from './atmosphere.js';
import { hash, strHash } from '../render/gfx.js';

/** A seeded generator (racetrack.js rngOf's, kept here so this module imports nothing of the race's: racetrack.js imports it). */
function rngOf(seed) {
  let a = strHash(String(seed)) || 1;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** The prizes for first, second and third (race.js prizesFor's: 6, 3 and 1.5 times the fee). */
const prizesFor = (fee) => [Math.round(fee * 6), Math.round(fee * 3), Math.round(fee * 1.5)];

/** The numbers of the discipline. */
export const CLOUD = {
  gateR: 150, // a gate's inner radius (m): the biggest hulls (141 m long, 62 m across) go through with room
  tightR: 125, // the tighter gates of the station's own ring
  step: 20, // the racing line's sample spacing (m)
  streamW: 420, // a stream's half width (m) and half height (m): a gaussian falloff from its axis
  streamH: 230,
  streamAlt: 3.0, // km over the 1-bar level: the deck top's shear layer, where the streams run
  cloudAlt: 1.3, // km: the gate inside the deck, where the strike cells sit
  boxBack: 650, // the start box: this far (m) behind the start gate along the line
  slotGap: 170, // the grid's spacing abreast in the box (m)
  strike: { warn: 1.8, stroke: 0.22, radius: 170, period: [7, 12] }, // a cell's charge before it strikes (s), the stroke, how near (m) counts as struck, its period
  penalty: 3, // s added to your time for each strike that catches you
  jumpStart: 5, // s added for crossing the start gate before GO
};

// ───────── the courses, authored ─────────
// near: points in the station's frame; deep: points in the wind's frame (a downwind, c crosswind (left of downwind), z up), from the station's axis. Each point
// [x, y, z, hang, r?]; hang: 'arms' (cables to the two pad platforms either side), 'funnel' (cables to the intake funnel), 'drogue' (its own gasbag over it), 'via'
// (no gate: a point the line is bent through, round the platforms' ring and the turns at the ends).
const COURSES = {
  sagan: {
    name: 'Sagan Spire Drop', short: 'SPIRE DROP',
    // the ring under the platforms (counter-clockwise seen from above), the funnel gate, then the deep run, then back in to the start gate
    near: [[540, 0, -170, 'arms', 'tight'], [382, 382, -185, 'via'], [0, 540, -200, 'arms', 'tight'], [-382, 382, -220, 'via'], [-540, 0, -240, 'arms', 'tight'], [-440, -330, -520, 'via'], [-190, -560, -900, 'funnel']],
    deep: [[-3400, -2600, -5600, 'drogue'], [-4800, -1500, -10600, 'drogue'], [-5200, 0, -15000, 'drogue', 'stream'], [-1500, 0, -15100, 'drogue', 'stream'],
      [1900, 300, -16700, 'drogue', 'cloud'], [3900, 2000, -16100, 'drogue', 'cloud'], [2600, 3600, -15000, 'drogue', 'stream'], [-1400, 3600, -14800, 'drogue', 'stream'],
      [-3300, 3000, -10200, 'drogue'], [-2700, 1800, -5200, 'drogue']],
    back: [[900, -1100, -700, 'drogue']],
  },
  huygens: {
    name: 'Huygens Keel Run', short: 'KEEL RUN',
    // over the bow and down the deck, past the stern, the slalom outboard of the port pods, the deep run, then up past the bow and round into the start
    near: [[1700, 0, 140, 'drogue'], [0, 0, 240, 'drogue'], [-1100, 0, 120, 'drogue'], [-1900, 160, 70, 'via'], [-1950, 780, 10, 'via'], [-1000, 860, -30, 'via'], [-200, 780, -40, 'drogue', 'tight'], [700, 780, -40, 'drogue', 'tight']],
    deep: [[-2600, -1200, -3200, 'drogue'], [-3400, -2400, -7400, 'drogue'], [-3000, 0, -11000, 'drogue', 'stream'], [600, 0, -11100, 'drogue', 'stream'],
      [3600, 400, -12700, 'drogue', 'cloud'], [5200, 2100, -12000, 'drogue', 'cloud'], [3900, 3500, -11000, 'drogue', 'stream'], [-100, 3500, -10800, 'drogue', 'stream'],
      [-1800, 2600, -6600, 'drogue'], [-1200, 1600, -2600, 'drogue']],
    back: [[2500, -1100, -900, 'drogue'], [2750, -350, 40, 'via']],
  },
};
/** The aerostats that hold races (every one over Mavis 1102). */
export const CLOUD_VENUES = Object.keys(COURSES);

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** The prevailing wind at an aerostat (mission time 0): its direction in the station's frame (horizontal, unit) and speed (m/s). Calm air: due east. */
export function prevailing(sp) {
  const a = airAt(sp.body, sp.P, 0), w = a.wind.map((v) => v * 1000), x = v3.dot(w, sp.f), y = v3.dot(w, sp.r), ms = Math.hypot(x, y);
  if (ms > 0.5) return { dir: [x / ms, y / ms, 0], ms };
  // (calm: the jets' own east, in the station's frame)
  const ax = sp.body.axis || sp.body.basis[2], east = v3.norm(v3.cross(ax, v3.norm(sp.P))), ex = v3.dot(east, sp.f), ey = v3.dot(east, sp.r), el = Math.hypot(ex, ey) || 1;
  return { dir: [ex / el, ey / el, 0], ms };
}

/** A point in the station's frame from one in the wind's (a downwind, c to the left of downwind, z). */
const fromWind = (W, a, c, z) => [W.dir[0] * a - W.dir[1] * c, W.dir[1] * a + W.dir[0] * c, z];

/** The closed centripetal Catmull-Rom through the gates: sampled every CLOUD.step m; each point { x, y, z, s (m along), t (unit tangent), k (curvature, 1/m), seg (the gate it leaves) }. */
function lineThrough(P) {
  const n = P.length, out = [];
  const knot = (a, b) => Math.sqrt(Math.max(1e-6, v3.len(v3.sub(b, a))));
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    const t1 = knot(p0, p1), t2 = t1 + knot(p1, p2), t3 = t2 + knot(p2, p3);
    const at = (u) => {
      const t = lerp(t1, t2, u);
      const A1 = v3.add(v3.mul(p0, (t1 - t) / t1), v3.mul(p1, t / t1));
      const A2 = v3.add(v3.mul(p1, (t2 - t) / (t2 - t1)), v3.mul(p2, (t - t1) / (t2 - t1)));
      const A3 = v3.add(v3.mul(p2, (t3 - t) / (t3 - t2)), v3.mul(p3, (t - t2) / (t3 - t2)));
      const B1 = v3.add(v3.mul(A1, (t2 - t) / t2), v3.mul(A2, t / t2));
      const B2 = v3.add(v3.mul(A2, (t3 - t) / (t3 - t1)), v3.mul(A3, (t - t1) / (t3 - t1)));
      return v3.add(v3.mul(B1, (t2 - t) / (t2 - t1)), v3.mul(B2, (t - t1) / (t2 - t1)));
    };
    const len = v3.len(v3.sub(p2, p1)), m = Math.max(4, Math.ceil(len / CLOUD.step));
    for (let j = 0; j < m; j++) { const q = at(j / m); out.push({ x: q[0], y: q[1], z: q[2], seg: i }); }
  }
  let s = 0;
  for (let i = 0; i < out.length; i++) {
    const a = out[(i - 1 + out.length) % out.length], b = out[i], c = out[(i + 1) % out.length];
    if (i > 0) s += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    b.s = s;
    const d1 = v3.norm([b.x - a.x, b.y - a.y, b.z - a.z]), d2 = v3.norm([c.x - b.x, c.y - b.y, c.z - b.z]);
    b.t = v3.norm(v3.add(d1, d2));
    const ds = 0.5 * (Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) + Math.hypot(c.x - b.x, c.y - b.y, c.z - b.z));
    b.k = v3.len(v3.sub(d2, d1)) / Math.max(1, ds);
  }
  const last = out[out.length - 1], first = out[0];
  return { pts: out, length: s + Math.hypot(first.x - last.x, first.y - last.y, first.z - last.z) };
}

/** Where a gate's cables go (m, the station's frame): the two pad platforms either side (their undersides), the funnel's flank, or a drogue's gasbag over it. */
function anchorsOf(sp, g) {
  if (g.hang === 'arms') {
    const ang = Math.atan2(g.y, g.x), pads = SPIRE_PADS.map((p) => ({ p, d: Math.abs(Math.atan2(Math.sin(Math.atan2(p.y, p.x) - ang), Math.cos(Math.atan2(p.y, p.x) - ang))) })).sort((a, b) => a.d - b.d).slice(0, 2);
    return pads.map(({ p }) => [p.x * 0.86, p.y * 0.86, SPIRE.pad.top - 14]);
  }
  if (g.hang === 'funnel') {
    const F = SPIRE.funnel, z = Math.min(F.z0, g.z + g.r + 260), k = (F.z0 - z) / (F.z0 - F.z1), r = F.r0 + (F.r1 - F.r0) * k, a = Math.atan2(g.y, g.x);
    return [[Math.cos(a - 0.35) * r, Math.sin(a - 0.35) * r, z], [Math.cos(a + 0.35) * r, Math.sin(a + 0.35) * r, z]];
  }
  return [[g.x, g.y, g.z + g.r + 210]]; // (the drogue's gasbag: 210 m over the ring's top)
}

/** The ribbons of fast air: one along each pair of 'stream' gates, along the wind, from the first gate's point to the second's (extended 1.2 km past each). */
function streamsOf(sp, W, gates) {
  const B = cloudBands(weatherOf(sp.body), sp.body.g || 24), out = [];
  for (let i = 0; i + 1 < gates.length; i++) {
    const a = gates[i], b = gates[i + 1];
    if (a.lane !== 'stream' || b.lane !== 'stream' || a.streamed) continue;
    a.streamed = b.streamed = true;
    const alt = sp.altKm + ((a.z + b.z) / 2) / 1000, layer = layersAt(B, alt).layer, base = 18 + 28 * layer + 0.8 * W.ms;
    // (the ribbon's axis runs along the wind through the middle of the two gates, its length the run between them and 1.2 km more each end)
    const mid = [(a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2], half = Math.abs((b.x - a.x) * W.dir[0] + (b.y - a.y) * W.dir[1]) / 2 + 1200;
    const A = v3.add(mid, v3.mul(W.dir, -half)), Bp = v3.add(mid, v3.mul(W.dir, half));
    const along = (b.x - a.x) * W.dir[0] + (b.y - a.y) * W.dir[1];
    out.push({ a: A, b: Bp, dir: W.dir.slice(), w: CLOUD.streamW, h: CLOUD.streamH, base, layer, alt, gates: [a.k, b.k], with: along > 0 });
  }
  return out;
}

/** The current at a point of the station's frame (m/s, its frame), from a course's streams; k: the share of a stream's speed there (0..1). gust: a factor (1 steady). */
export function streamAt(track, q, gust = 1) {
  let v = [0, 0, 0], k = 0;
  for (const S of track.streams || []) {
    const ab = v3.sub(S.b, S.a), L = v3.len(ab), u = v3.dot(v3.sub(q, S.a), ab) / (L * L);
    if (u < -0.1 || u > 1.1) continue;
    const ends = clamp(Math.min(u, 1 - u) / 0.08, 0, 1), foot = v3.add(S.a, v3.mul(ab, clamp(u, 0, 1))), d = v3.sub(q, foot);
    const dz = d[2], dh = Math.hypot(d[0], d[1]), kk = ends * Math.exp(-((dh / S.w) ** 2) - ((dz / S.h) ** 2));
    if (kk < 1e-3) continue;
    v = v3.add(v, v3.mul(S.dir, S.base * kk * gust)); k = Math.max(k, kk);
  }
  return { v, k };
}
/** How the streams gust: a slow swell of their speed with the race's clock, a pure function (0.85..1.15). */
export const gustAt = (t, i = 0) => 1 + 0.1 * Math.sin(t * 0.37 + i * 1.7) + 0.05 * Math.sin(t * 1.13 + i * 0.6);

/**
 * The strike cells: by each 'cloud' gate, two cells: one close by the line on the approach (60 to 130 m off it, 300 to 900 m short of the gate: the line runs through
 * its reach, so a pilot who sees it charging steps aside), one farther off (300 to 500 m). A column of charge from 1.4 km under the gate to 1.9 km over it.
 */
function cellsOf(sp, gates, rnd, L) {
  const out = [], P = L.pts, len = L.length;
  const at = (s) => { const u = ((s % len) + len) % len; let i = P.findIndex((p) => p.s > u); i = i < 0 ? P.length - 1 : Math.max(0, i - 1); return P[i]; };
  for (const g of gates) {
    if (g.lane !== 'cloud') continue;
    [[60 + rnd() * 70, 300 + rnd() * 600], [300 + rnd() * 200, (rnd() - 0.3) * 900]].forEach(([off, back], j) => {
      const p = at(g.s - back), side = v3.norm(v3.cross(p.t, [0, 0, 1])), sgn = rnd() < 0.5 ? 1 : -1, x = p.x + side[0] * off * sgn, y = p.y + side[1] * off * sgn;
      out.push({ x, y, z0: g.z - 1400, z1: g.z + 1900, k: g.k, near: j === 0, period: lerp(CLOUD.strike.period[0], CLOUD.strike.period[1], rnd()), phase: rnd() * 10 });
    });
  }
  return out;
}

/**
 * A course round an aerostat: { id, name, kind: 'circuit', cloud: true, discipline: 'cloud', apId, bodyId, siteName, laps, gates, pts, length (m), streams, cells, box, slots,
 * wind ({ dir, ms }), hazardKind: 'lightning' }. Each gate { k, x, y, z (m), n (the way through, unit), r (m), hang, anchors, lane ('stream' | 'cloud' | null), hd (its heading, for the hub's preview) }.
 * Null where there is no such aerostat in the scene.
 */
export function cloudTrack(scene, apId, o = {}) {
  const sp = aerostatById(scene, apId), C = COURSES[apId];
  if (!sp || !C) return null;
  const W = prevailing(sp), rnd = rngOf(`cloud:${apId}:${o.seed ?? 'course'}`);
  const P = [];
  const add = (q, wind) => { const [x, y, z] = wind ? fromWind(W, q[0], q[1], q[2]) : q; P.push({ x, y, z, hang: q[3], r: q[4] === 'tight' ? CLOUD.tightR : CLOUD.gateR, lane: q[4] === 'stream' || q[4] === 'cloud' ? q[4] : null }); };
  for (const q of C.near) add(q, false);
  for (const q of C.deep) add(q, true);
  for (const q of C.back) add(q, false);
  const L = lineThrough(P.map((q) => [q.x, q.y, q.z]));
  const gates = P.map((q, j) => ({ q, j })).filter(({ q }) => q.hang !== 'via').map(({ q, j }, k) => {
    const i = L.pts.findIndex((p) => p.seg === j), pt = L.pts[i];
    const g = { k, x: q.x, y: q.y, z: q.z, n: pt.t.slice(), r: q.r, hang: q.hang, lane: q.lane, i, s: pt.s, hd: Math.atan2(pt.t[1], pt.t[0]), alt: sp.altKm + q.z / 1000 };
    g.anchors = anchorsOf(sp, g);
    return g;
  });
  const streams = streamsOf(sp, W, gates), cells = cellsOf(sp, gates, rnd, L);
  // the start box: behind the start gate along the line, the grid abreast in it, all facing the gate
  const g0 = gates[0], back = v3.sub([g0.x, g0.y, g0.z], v3.mul(g0.n, CLOUD.boxBack)), side = v3.norm(v3.cross(g0.n, [0, 0, 1]));
  const box = { x: back[0], y: back[1], z: back[2], n: g0.n.slice(), side, r: 420 };
  const slots = [-2.5, -1.5, -0.5, 0.5, 1.5, 2.5].map((k, i) => { const q = v3.add(back, v3.mul(side, k * CLOUD.slotGap)); return { x: q[0], y: q[1], z: q[2] + (i % 2 ? 40 : -40), n: g0.n.slice() }; });
  const laps = o.laps || 1;
  return {
    id: `cloud:${apId}:${o.variant || 'course'}`, name: C.name, short: C.short, kind: 'circuit', cloud: true, discipline: 'cloud', apId, bodyId: sp.body.id, siteName: sp.name, apAlt: sp.altKm,
    laps, gates, pts: L.pts, length: L.length, streams, cells, box, slots, wind: W, hazardKind: 'lightning',
  };
}

/** A track from a mission's spec { kind: 'cloud', apId, seed?, variant? }: the course round that aerostat (null where it isn't in the scene). */
export const cloudFromSpec = (scene, spec) => cloudTrack(scene, spec.apId, { seed: spec.seed, variant: spec.variant });

/** The station frame's point of a body-fixed km point, and back: { toLocal(P) -> [x, y, z] m, toFixed([x, y, z]) -> km }. */
export function frameOf(sp) {
  return {
    toLocal: (P) => { const d = v3.sub(P, sp.P); return [v3.dot(d, sp.f) * 1000, v3.dot(d, sp.r) * 1000, v3.dot(d, sp.u) * 1000]; },
    toFixed: (q) => sp.L(q[0], q[1], q[2]),
    dirFixed: (d) => v3.add(v3.add(v3.mul(sp.f, d[0]), v3.mul(sp.r, d[1])), v3.mul(sp.u, d[2])),
    dirLocal: (d) => [v3.dot(d, sp.f), v3.dot(d, sp.r), v3.dot(d, sp.u)],
  };
}

/** Whether a port is an aerostat with races: `spire:<id>` of an aerostat in the scene that has a course. */
export const cloudVenue = (scene, port) => !!port && String(port.id).startsWith('spire:') && CLOUD_VENUES.includes(String(port.id).slice(6)) && !!aerostatById(scene, String(port.id).slice(6));

/** The nominal lap of a course (km), for the board's fee (the course itself is built on demand by the racing hub's track book). */
const LAP_KM = { sagan: 46, huygens: 40 };

/**
 * The races on an aerostat's board (missions.js raceWork): a race with a field on its course, and a free time trial on it. The course is the aerostat's own (the same every visit);
 * what changes with the board is the fee, the field and the hour it closes.
 */
export function cloudWork(scene, port, mt, period) {
  if (!cloudVenue(scene, port)) return [];
  const apId = String(port.id).slice(6), C = COURSES[apId], h = strHash(`${scene.sys.id}:${port.id}:crace:${period}`), r = (k) => hash(h, k);
  const issuer = { id: port.id, name: port.name, faction: port.faction }, track = { kind: 'cloud', apId, seed: 'course' }, km = LAP_KM[apId] || 40;
  const fee = Math.round(((100 + km * 36) * 1.2) / 10) * 10, prizes = prizesFor(fee);
  const mk = (variant, extra) => ({ kind: 'race', variant, discipline: 'cloud', system: scene.sys.id, issuer, deadline: mt + (8 + Math.floor(r(variant.length) * 8)) * 3600, stage: 'go', stand: 2 + Math.floor(r(3) * 3), track, ...extra });
  const out = [];
  out.push(mk('cloud', { id: `${port.id}:${period}:crace`, venue: `${port.id}:cloud`, fee, prizes, reward: prizes[0], rivals: 3 + Math.floor(r(9) * 3), title: `Cloud race: the ${C.name}`, text: `A lap of the ${C.name}, about ${km} km in your own ship: through the gates hung round ${port.name}, down through the haze to the cloud deck's top, a ribbon of fast air to ride downwind and another to fight upwind (climb out of it), a gate inside the deck where the lightning strikes (keep clear of a cell as it charges), and back up. Enter on the pad: you launch, fly to the start box behind the first gate and hold there for the lights. Entry ${fee.toLocaleString('en-US')} CR; prizes ${prizes.map((v) => v.toLocaleString('en-US')).join(' / ')} CR for first, second and third.` }));
  out.push({ ...mk('cloud', { id: `${port.id}:ctrial`, venue: `${port.id}:cloud`, fee: 0, prizes: [0, 0, 0], reward: 0, practice: true, rivals: 0, title: `Time trial: the ${C.name}`, text: `Free practice on the ${C.name} in your own ship: the gates, the streams and the lightning to yourself, no entry and no prize. Your best time is kept.` }), deadline: mt + 1e9 });
  return out;
}
export { aerostatsOf };
