// People walking a station's concourse: each on a loop of their own through
// the hall and into its rooms (the contracts office, the outfitter, the market,
// the bar, the lounge, the pad gate), stopping a while at some (a terminal to
// read, a counter to lean on), at an easy pace. Where each is at a time t is a
// pure function of t, so the same concourse has the same people about at the
// same moment, and nobody needs stepping. Pure: no DOM.
import { hash, strHash } from '../render/gfx.js';
import { say } from '../aliens/speech.js';

// the hall's walking lanes (m off its port wall), clear of the benches along its sides
const LANES = [0.9, 2.8, 4.7, 6.3];
// where people go: a door's x on the hall, its side (+1 the far side, y 8; -1 the near side, y -2), and a spot
// inside to stand at a while (s); or a spot in the hall itself
const PLACES = {
  board: { door: 19, side: 1, stand: [[17.5, 12.6], [21, 12.4], [16.5, 10.5]], wait: [6, 14] },
  outfit: { door: 35, side: 1, stand: [[33.5, 12.4], [36.5, 12.8]], wait: [6, 12] },
  market: { door: 49, side: 1, stand: [[47.5, 12.5], [50, 12.8], [52, 11]], wait: [5, 12] },
  bar: { door: 21, side: -1, stand: [[18.5, -8.2], [23.5, -8.3], [26, -4.5]], wait: [10, 22] },
  lounge: { door: 43, side: -1, stand: [[38.5, -6.4], [46, -4.2], [50.5, -7.5]], wait: [10, 24] },
  gate: { door: 8, side: 0, stand: [[4.5, 3], [5.5, 1.6]], wait: [3, 6] },
  hallEnd: { hall: [54.6, 3], wait: [3, 6] },
  screens: { hall: [27, 6.4], wait: [4, 9] },
};
const WALKER_LINES = [
  'Can\'t stop: my ship\'s on the pad and the slot\'s booked.',
  'Third time round this hall today. The berth office keeps saying tomorrow.',
  'The market had fresh fruit this morning. Fresh. Out here.',
  'Mind yourself in the bar. The pilots are friendly till the cards come out.',
  'If you\'re looking for crew, try the lounge. Half of them are between ships.',
  'I only came up for the outfitter. Then I came back for the noodles.',
  'They\'ve repainted the gate again. Same gray.',
  'Couriers are paying well this week. Something\'s going on downsystem.',
];
const ROLES = [['Traveler', 0.45], ['Pilot', 0.25], ['Dockhand', 0.15], ['Trader', 0.15]];

/** The legs from the hall's lane at `lane` into a place and back out: [[x, y, wait s], ...]. */
function visit(name, lane, h) {
  const P = PLACES[name], pick = (arr, k) => arr[Math.floor(hash(h, k) * arr.length) % arr.length];
  const wait = P.wait[0] + hash(h, 7) * (P.wait[1] - P.wait[0]);
  if (P.hall) return [[P.hall[0], lane, 0], [P.hall[0], P.hall[1], wait], [P.hall[0], lane, 0]];
  // where to stand: one of the place's spots, and a step or so off it (nobody stands in anyone else's boots)
  const [sx0, sy0] = pick(P.stand, 3), sx = sx0 + (hash(h, 41) - 0.5) * 1.4, sy = sy0 + (hash(h, 42) - 0.5) * 1.0;
  if (P.side === 0) return [[9.2, lane, 0], [9.2, 3, 0], [8, 3, 0], [sx, sy, wait], [8, 3, 0], [9.2, 3, 0], [9.2, lane, 0]]; // through the gate's door
  const wall = P.side > 0 ? 8 : -2, inside = wall + P.side * 1.6;
  return [[P.door, lane, 0], [P.door, wall, 0], [P.door, inside, 0], [sx, sy, wait], [P.door, inside, 0], [P.door, wall, 0], [P.door, lane, 0]];
}

/**
 * The concourse's walkers: n of them, each { role: 'walker', name, sub, look, lines, route: [[x, y, wait], ...]
 * (a loop), legs (its timing), cycle (s), phase (s), speed (m/s) }. looks: a function from a hash key to a look.
 */
export function walkersFor(station, seed = 0, n = 8, looks = null, names = null, aliens = null) {
  const h0 = strHash(`${seed}:${station.id}:walkers`), out = [];
  const places = Object.keys(PLACES);
  for (let i = 0; i < n; i++) {
    const h = h0 + i * 7919, lane = LANES[Math.floor(hash(h, 1) * LANES.length)];
    // two or three places, in an order of their own
    const k = 2 + Math.floor(hash(h, 2) * 2), mine = [];
    for (let j = 0; mine.length < k && j < 12; j++) { const p = places[Math.floor(hash(h, 10 + j) * places.length)]; if (!mine.includes(p)) mine.push(p); }
    const route = mine.flatMap((p, j) => visit(p, lane, h + j * 31));
    const speed = 1.05 + hash(h, 4) * 0.45;
    const legs = timing(route, speed);
    let r = hash(h, 5), role = ROLES[0][0];
    for (const [nm, w] of ROLES) { if (r < w) { role = nm; break; } r -= w; }
    const al = aliens ? aliens(h) : null; // who they are (a person's record from src/aliens/: a human or one of the others), or null
    const q = {
      id: `walker-${i}`, role: 'walker', name: names ? names(h) : `Walker ${i + 1}`, sub: `${role} · passing through`, info: '',
      look: looks ? looks(h) : null, lines: [WALKER_LINES[Math.floor(hash(h, 6) * WALKER_LINES.length)], WALKER_LINES[Math.floor(hash(h, 8) * WALKER_LINES.length)]],
      route, legs, cycle: legs.length ? legs[legs.length - 1].t1 : 1, phase: hash(h, 9) * 600, speed, room: 'cc_hall', at: [route[0][0], route[0][1], 0], facing: 1,
    };
    // (theirs: their name, who they are, what they say; they walk at their own pace, the tall ones longer in the stride)
    if (al) {
      const human = al.species === 'human';
      Object.assign(q, { name: al.name, sub: human ? q.sub : `${al.species[0].toUpperCase()}${al.species.slice(1)} · passing through`, lines: human ? q.lines.map((l, k) => say(al.dialect, l, al.seed, k)) : al.lines.slice(0, 2), person: al, alien: human ? null : al, look: al.look || q.look });
    }
    out.push(q);
  }
  return out;
}

/** A loop's timing: each leg { a: [x, y], b: [x, y], t0, t1 (walking), w (the wait at b, s) }, end to end. */
export function timing(route, speed) {
  const legs = [];
  let t = 0;
  for (let i = 0; i < route.length; i++) {
    const a = route[i], b = route[(i + 1) % route.length];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]), walk = d / speed, w = b[2] || 0;
    legs.push({ a: [a[0], a[1]], b: [b[0], b[1]], t0: t, tw: t + walk, t1: t + walk + w });
    t += walk + w;
  }
  return legs;
}

/** Where a walker is at time t (s): { x, y, dir: [dx, dy] (unit), moving, stride (m walked, for the gait) }. */
export function walkerAt(q, t) {
  if (!q.legs || !q.legs.length) return { x: q.at[0], y: q.at[1], dir: [1, 0], moving: false, stride: 0 };
  const u = (((t + q.phase) % q.cycle) + q.cycle) % q.cycle;
  let lo = 0, hi = q.legs.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (q.legs[m].t1 <= u) lo = m + 1; else hi = m; }
  const L = q.legs[lo], dx = L.b[0] - L.a[0], dy = L.b[1] - L.a[1], d = Math.hypot(dx, dy) || 1;
  const dir = [dx / d, dy / d];
  if (u >= L.tw) return { x: L.b[0], y: L.b[1], dir, moving: false, stride: 0 };
  const k = (u - L.t0) / Math.max(1e-6, L.tw - L.t0);
  return { x: L.a[0] + dx * k, y: L.a[1] + dy * k, dir, moving: true, stride: u * q.speed };
}

/** The room a point stands in (rooms: [{ id, x: [x0, x1], y: [y0, y1] }]), or null. */
export function roomAt(rooms, x, y) {
  for (const r of rooms) if (x >= r.x[0] - 1e-6 && x <= r.x[1] + 1e-6 && y >= r.y[0] - 1e-6 && y <= r.y[1] + 1e-6) return r.id;
  return null;
}
