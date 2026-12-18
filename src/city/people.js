// The people who live in the streets (stage S, part two). The first city life's pedestrians walk a day's routine door to door (life.js); these are the ones who stay: they eat at the food stalls and stand
// in their queues, sit on benches and on the lawn, wait at the bus stops and board the buses that really stop there, smoke and talk outside doors, look in shop windows, drop things in bins, jog the park's
// ring, walk dogs, push cleaning carts along a street (the litter goes as they pass), unload vans at doors, tend the stalls, and crowd the clubs' doors at night. Each person belongs to a *use slot* of a
// street cell (streets.js: a bench's two seats, a stall's counter spots and queue, a stop's shelter, a bin, a door's smoking and chatting places, the lawn): a slot's spot runs in cycles, and a cycle's
// person (their look, whether they come, how long they stay, where they walk in from and out to) is a function of the seed, the slot, the cycle and the hour of the day: no state, so a clock jump costs nothing
// and a replay is the same street. Bus waiters follow the buses' timetable (the clock t, seconds) instead.
//
// What this module returns is pure data ({ figs, buses, ... }); `emitFolk` turns it into the life pass's boxes (figure.js: sit, stand-eat, queue, walk, talk, jog, smoke, crouch, carry).
import { strHash } from '../render/gfx.js';
import { DISTRICT } from './gen.js';
import { emitFigure } from './figure.js';
import { outdoorShare, umbrellaIn, personRoll } from './conditions.js';
import { cellOf, cellsNear, routesOf, busesNear, busAt, litterPresent, crewAt, segPoint, segYaw, lat, BUS, ST, STREET, KIND, PROFILE } from './streets.js';

export const FOLK = { R: 150, CAP: 280, WALK: 1.3, DOGS: 6, BUS_R: 340 };
const D = DISTRICT;
const mod = (a, n) => ((a % n) + n) % n;
const H = (a, b = 0, c = 0, d = 0) => { let h = (Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2246822519) ^ Math.imul(d | 0, 3266489917)) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; h = Math.imul(h ^ (h >>> 16), 2246822519) >>> 0; return ((h ^ (h >>> 15)) >>> 0) / 4294967296; };
const smooth = (u) => { u = Math.min(1, Math.max(0, u)); return u * u * (3 - 2 * u); };
const circ = (h, c) => Math.abs(mod(h - c + 12, 24) - 12), bump = (h, c, s) => Math.exp(-0.5 * (circ(h, c) / s) ** 2);
const rgb = (r, g, b) => [r / 255, g / 255, b / 255];

/** How likely a place's spot is to be taken at an hour of the day (0..1), by what the place is for. Lunch and supper for eating, the night for the clubs, midday for the lawn, the commutes for the stops. */
export const RATE = {
  eat: (h) => Math.min(1, 0.07 + 0.95 * bump(h, 12.8, 1.0) + 0.8 * bump(h, 19.3, 1.3) + 0.25 * bump(h, 8, 0.8) + 0.3 * bump(h, 23.2, 1.6)),
  queue: (h) => Math.min(1, 0.05 + 0.8 * bump(h, 12.8, 1.0) + 0.7 * bump(h, 19.3, 1.3) + 0.25 * bump(h, 23.2, 1.6)),
  sit: (h) => Math.min(1, 0.1 + 0.55 * bump(h, 13.2, 3.2) + 0.35 * bump(h, 18.8, 1.8)),
  smoke: (h) => Math.min(1, 0.08 + 0.4 * bump(h, 11, 3) + 0.4 * bump(h, 16, 3) + 0.5 * bump(h, 22.5, 2)),
  chat: (h) => Math.min(1, 0.1 + 0.45 * bump(h, 13, 4) + 0.5 * bump(h, 21.5, 2.2)),
  window: (h) => Math.min(1, 0.05 + 0.65 * bump(h, 15.3, 3.4) + 0.2 * bump(h, 20, 1.5)),
  club: (h) => Math.min(1, 0.04 + 0.95 * bump(h, 23.3, 2.0)),
  lawn: (h) => Math.min(1, 0.04 + 0.85 * bump(h, 13.2, 2.0)),
  drop: (h) => 0.12 + 0.35 * bump(h, 13, 4) + 0.2 * bump(h, 20, 2),
  buy: (h) => 0.1 + 0.3 * bump(h, 13, 4) + 0.35 * bump(h, 22, 2.5),
  wait: (h) => Math.min(1, 0.2 + 0.7 * Math.max(bump(h, 8.1, 1.4), bump(h, 17.6, 1.7)) + 0.3 * bump(h, 12.8, 2.6)),
  jog: (h) => Math.min(1, 0.04 + 0.9 * bump(h, 6.9, 0.9) + 0.9 * bump(h, 18.1, 1.4) + 0.3 * bump(h, 12.2, 1.2)),
  dog: (h) => Math.min(1, 0.05 + 0.9 * Math.max(bump(h, 7.6, 1.0), bump(h, 18.6, 1.6))),
  deliver: (h) => (h > 6.8 && h < 16.5 ? 0.85 : 0.05),
};
/** The roles: how often a spot's cycle comes round (h), how long a stay is (h), the pose (or a list), whether a spot's people come together (a group). */
const ROLES = {
  eat: { period: 0.2, dwell: [0.06, 0.13], pose: 'eat', rate: RATE.eat },
  queue: { period: 0.15, dwell: [0.02, 0.055], pose: 'queue', rate: RATE.queue, item: 'bag' },
  sit: { period: 0.3, dwell: [0.08, 0.26], pose: 'sit', rate: RATE.sit },
  smoke: { period: 0.28, dwell: [0.04, 0.09], pose: 'smoke', rate: RATE.smoke },
  chat: { period: 0.34, dwell: [0.1, 0.28], pose: 'talk', rate: RATE.chat, group: true },
  window: { period: 0.28, dwell: [0.025, 0.07], pose: 'stand', rate: RATE.window },
  club: { period: 0.45, dwell: [0.18, 0.4], pose: ['talk', 'queue', 'smoke', 'talk'], rate: RATE.club, group: true },
  lawn: { period: 0.55, dwell: [0.2, 0.45], pose: 'lawn', rate: RATE.lawn },
  drop: { period: 0.07, dwell: [0.0009, 0.0016], pose: 'drop', rate: RATE.drop },
  buy: { period: 0.1, dwell: [0.0012, 0.003], pose: 'stand', rate: RATE.buy },
};
const seedOf = (plan) => (plan._fseed ??= strHash(`${plan.seed}:folk`) >>> 0);

// ───────── routes: where a visitor walks in from and out to ─────────
const uv = (cell, a, x, y) => (a === 0 ? [x - cell.X, y - cell.Y] : [y - cell.Y, x - cell.X]);
const xy = (cell, a, u, v) => (a === 0 ? [cell.X + u, cell.Y + v] : [cell.X + v, cell.Y + u]);
function pathOf(pts) { const out = [pts[0]]; for (const p of pts.slice(1)) { const q = out[out.length - 1]; if (Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05) out.push(p); } let len = 0; const cum = [0]; for (let i = 1; i < out.length; i++) { len += Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]); cum.push(len); } return { pts: out, cum, len }; }
const along = (P, s) => { s = Math.min(P.len, Math.max(0, s)); let i = 1; while (i < P.cum.length - 1 && s > P.cum[i]) i++; const a = P.pts[i - 1], b = P.pts[i], f = (s - P.cum[i - 1]) / ((P.cum[i] - P.cum[i - 1]) || 1); return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f, yaw: Math.atan2(b[1] - a[1], b[0] - a[0]) }; };
/** The way from an origin to a spot on a slot (sd picks the origin: a door's wall, a corner of the segment, the park's gate). */
function routeTo(cell, slot, spot, sd) {
  if (slot.k === 'lawn') { const c = cell.park, gates = [[c.x - 40, c.y], [c.x + 40, c.y], [c.x, c.y - 40], [c.x, c.y + 40]], g = gates[(H(sd, 1) * 4) | 0]; return pathOf([g, [spot.x, spot.y]]); }
  const a = slot.a, s = slot.side, v0 = s * ST.WALKER, [us, vs] = uv(cell, a, spot.x, spot.y);
  if (slot.k === 'door') return pathOf([xy(cell, a, ...uv(cell, a, slot.x, slot.y).map((c, n) => (n === 1 ? c + s * 1.8 : c))), [spot.x, spot.y]]);
  const doors = cell.slots.filter((q) => q.k === 'door' && q.seg === slot.seg && q.side === slot.side), r = H(sd, 2);
  const pts = [];
  if (doors.length && r < 0.4) { const d = doors[(H(sd, 3) * doors.length) | 0], [ud] = uv(cell, a, d.x, d.y); pts.push(xy(cell, a, ud, v0 + s * 1.8), xy(cell, a, ud, v0)); } else pts.push(xy(cell, a, r < 0.7 ? 9 : 87, v0));
  pts.push(xy(cell, a, us, v0), [spot.x, spot.y]);
  return pathOf(pts);
}
const reversed = (P) => pathOf([...P.pts].reverse());

// ───────── a spot's visitor ─────────
const LOOKS = (key, n, k) => (Math.imul(key ^ Math.imul(n + 1, 2654435761), 40503) + k * 977) >>> 8 & 0xffffff;
/**
 * The person at a spot of a slot at an hour (or null): { x, y, yaw, pose, phase (distance walked / 0.72, or a gesture clock for the caller to add), moving, id, scale, slot, role, state ('in' | 'use' | 'out'), item }.
 */
export function visitor(plan, cell, slot, spot, k, hour, t) {
  const role = spot.role, R = ROLES[role]; if (!R) return null;
  const seedN = seedOf(plan), key = strHash(slot.id), P = R.period, gk = R.group ? 0 : k;
  const x = hour + H(seedN, key, gk, 11) * P, n = Math.floor(x / P), u = x - n * P, sd = (H(seedN, key, n, 12 + gk) * 4294967295) | 0;
  if (H(sd, R.group ? k : 0, 1) >= R.rate(hour) * (slot.k === 'door' && role === 'club' && !slot.club ? 0 : 1) * (R.group && k ? 0.85 : 1)) return null;
  const dwell = R.dwell[0] + (R.dwell[1] - R.dwell[0]) * H(sd, 2), pin = routeTo(cell, slot, spot, sd ^ (k * 7919)), pout = reversed(routeTo(cell, slot, spot, (sd ^ 0x5bd1) + k * 31));
  const tin = pin.len / FOLK.WALK / 3600, tout = pout.len / FOLK.WALK / 3600, id = LOOKS(key, n, k);
  const base = { id, slot: slot.id, role, k, item: R.item || null, z: slot.z };
  const pose = Array.isArray(R.pose) ? R.pose[(H(sd, 4 + k) * R.pose.length) | 0] : R.pose;
  if (u < tin) { const s = (u / tin) * pin.len, p = along(pin, s); return { ...base, ...p, pose: 'walk', moving: true, phase: s / 0.72, scale: smooth(s / 3), state: 'in' }; }
  if (u < tin + dwell) return { ...base, x: spot.x, y: spot.y, yaw: spot.yaw, pose, moving: false, phase: t * 2.1 + id % 97, scale: 1, state: 'use' };
  if (u < tin + dwell + tout) { const s = ((u - tin - dwell) / tout) * pout.len, p = along(pout, s); return { ...base, ...p, pose: 'walk', moving: true, phase: s / 0.72 + 3, scale: smooth((pout.len - s) / 3), state: 'out', item: role === 'queue' || role === 'eat' ? 'food' : base.item }; }
  return null;
}

// ───────── the bus stops' people (on the buses' timetable) ─────────
const stopEvent = (route, leg, m) => { const key = `${leg},${m}`, c = (route._stopEv ||= new Map()); let e = c.get(key); if (e === undefined) { e = route.ev.find((q) => q.stop === m && q.leg === leg) || null; c.set(key, e); } return e; };
const BOARD = { first: 1.5, gap: 1.7, walk: 3.2 };
/** The people at a stop slot at clock t (s) and hour: those waiting (walking in before the bus comes, standing in the shelter or in the queue), boarding when it stops, and those who step off. */
function stopFolk(plan, cell, slot, t, hour, out) {
  const route = routesOf(plan)[slot.route], leg = slot.d > 0 ? 0 : 1, e = stopEvent(route, leg, slot.m); if (!route || !e) return;
  const seedN = seedOf(plan), a = slot.a, s = slot.side, crowd = RATE.wait(hour), door = [slot.door[0], slot.door[1]];
  for (let kb = 0; kb < route.nb; kb++) {
    const base = e.t0 - route.phase - (kb * route.T) / route.nb, n0 = Math.floor((t - base) / route.T);
    for (const nn of [n0, n0 + 1]) {
      const A = base + nn * route.T, dt = t - A, sd = (H(seedN, strHash(slot.id), nn, kb) * 4294967295) | 0;
      for (let w = 0; w < slot.spots.length; w++) {
        const spot = slot.spots[w]; if (H(sd, w, 3) >= crowd * (spot.role === 'wait' ? 0.9 : 0.55)) continue;
        const lead = 5 + 38 * H(sd, w, 4), pin = routeTo(cell, slot, spot, sd + w * 13), tin = pin.len / FOLK.WALK, boardAt = BOARD.first + w * BOARD.gap, id = LOOKS(strHash(slot.id), nn * 8 + kb, w);
        if (dt < -lead - tin || dt > boardAt + BOARD.walk) continue;
        if (dt < -lead) { const q = (dt + lead + tin) / tin, p = along(pin, q * pin.len); out.push({ id, slot: slot.id, role: 'wait', k: w, ...p, pose: 'walk', moving: true, phase: q * pin.len / 0.72, scale: smooth(q * pin.len / 3), state: 'in' }); }
        else if (dt < boardAt) out.push({ id, slot: slot.id, role: 'wait', k: w, x: spot.x, y: spot.y, yaw: spot.yaw, pose: spot.role === 'wait' && H(sd, w, 5) < 0.5 ? 'stand' : 'queue', moving: false, phase: t * 1.7 + id % 89, scale: 1, state: 'use' });
        else { const q = (dt - boardAt) / BOARD.walk, [u0, v0] = uv(cell, a, spot.x, spot.y), [ud, vd] = uv(cell, a, door[0], door[1]), mid = xy(cell, a, ud, s * ST.WALKER), P = pathOf([[spot.x, spot.y], mid, [door[0], door[1]]]), p = along(P, q * P.len); void u0; void v0; void vd; out.push({ id, slot: slot.id, role: 'board', k: w, ...p, pose: 'walk', moving: true, phase: q * P.len / 0.72, scale: smooth((1 - q) * 4), state: 'board' }); }
      }
      // (those who step off: a few, walking out along the sidewalk to a corner)
      for (let j = 0; j < 3; j++) {
        if (H(sd, 40 + j, 6) >= 0.55 || dt < 1 + j * 1.2) continue;
        const [ud] = uv(cell, a, door[0], door[1]), end = H(sd, 50 + j, 7) < 0.5 ? 9 : 87, P = pathOf([[door[0], door[1]], xy(cell, a, ud, s * ST.WALKER), xy(cell, a, end, s * ST.WALKER)]), q = (dt - 1 - j * 1.2) * FOLK.WALK;
        if (q > P.len) continue;
        out.push({ id: LOOKS(strHash(slot.id), nn * 8 + kb, 20 + j), slot: slot.id, role: 'alight', k: j, ...along(P, q), pose: 'walk', moving: true, phase: q / 0.72, scale: Math.min(smooth(q / 1.2), smooth((P.len - q) / 4)), state: 'out' });
      }
    }
  }
}

// ───────── the street as a whole ─────────
/**
 * The street's people and things at an hour and clock for an eye: { figs, buses, carts, dogs, vans, litter, steam, counts }. figs: the people (see `visitor`), buses: poses, carts: the cleaning crews' carts,
 * dogs: [{ x, y, yaw, phase, owner }], vans: [{ x, y, yaw }], litter: the pieces on the street now, steam: the stalls' steam. Capped by distance (FOLK.R, FOLK.CAP).
 */
export function folkAt(plan, hour, t, eye, opts = {}) {
  const R = opts.r ?? FOLK.R, out = { figs: [], buses: [], carts: [], dogs: [], vans: [], litter: [], steam: [], counts: {} };
  const seedN = seedOf(plan), cells = cellsNear(plan, eye[0], eye[1], R), cnt = out.counts;
  for (const { i, j } of cells) {
    const cell = cellOf(plan, i, j); cell.X ??= lat(i); cell.Y ??= lat(j);
    for (const slot of cell.slots) {
      if (Math.hypot(slot.x - eye[0], slot.y - eye[1]) > R) continue;
      if (slot.k === 'stop') { stopFolk(plan, cell, slot, t, hour, out.figs); continue; }
      if (slot.k === 'stall') {
        const vend = slot.spots.find((q) => q.role === 'vendor'), op = slot.open, open = op[1] > 24 ? hour >= op[0] || hour < op[1] - 24 : hour >= op[0] && hour < op[1];
        if (open) {
          if (vend) out.figs.push({ id: LOOKS(strHash(slot.id), 0, 99), slot: slot.id, role: 'vendor', k: 0, x: vend.x, y: vend.y, yaw: vend.yaw, pose: 'tend', moving: false, phase: t * 1.4, scale: 1, state: 'use' });
          out.steam.push({ x: slot.steam[0], y: slot.steam[1], id: strHash(slot.id) });
        }
        if (!open) continue;
      }
      if (slot.k === 'lawn') { jogs(plan, slot, hour, t, out, seedN); }
      if (slot.k === 'load') { delivery(plan, slot, hour, t, out, seedN); continue; }
      if (slot.k === 'stall' || slot.k === 'bench' || slot.k === 'door' || slot.k === 'bin' || slot.k === 'vend' || slot.k === 'lawn') slot.spots.forEach((spot, k) => { if (spot.role === 'vendor') return; const p = visitor(plan, cell, slot, spot, k, hour, t); if (p) out.figs.push(p); });
    }
    // (a cleaning crew with a cart on a street, a dog walker on another)
    for (const seg of cell.segs) {
      const c = crewAt(seg, hour);
      if (c) {
        const [cx, cy] = segPoint(seg, c.u, c.side * ST.WALKER), dir = c.side > 0 ? 1 : -1, yaw = segYaw(seg, dir * 1, 0) * 1, ph = c.u / 0.72;
        const yw = c.side > 0 ? segYaw(seg, 1, 0) : segYaw(seg, -1, 0);
        const [px, py] = segPoint(seg, c.u - (c.side > 0 ? 1 : -1) * 1.5, c.side * ST.WALKER);
        out.figs.push({ id: LOOKS(seg.id, 1, 1), slot: `${seg.id}:crew`, role: 'crew', k: 0, x: px, y: py, yaw: yw, pose: 'walk', moving: true, phase: ph, scale: 1, state: 'use', vest: true });
        const [qx, qy] = segPoint(seg, c.u - (c.side > 0 ? 1 : -1) * 3.6, c.side * (ST.WALKER + 1.0));
        out.figs.push({ id: LOOKS(seg.id, 1, 2), slot: `${seg.id}:crew`, role: 'crew', k: 1, x: qx, y: qy, yaw: segYaw(seg, 0, c.side), pose: 'clean', moving: false, phase: t * 1.4, scale: 1, state: 'use', vest: true });
        out.carts.push({ x: cx, y: cy, yaw: yw });
      }
      if (seg.dog && out.dogs.length < FOLK.DOGS) {
        const r = RATE.dog(hour); if (H(seedN, seg.id, Math.floor(hour * 2), 9) < r) {
          const side = H(seedN, seg.id, 5) < 0.5 ? 1 : -1, L = 72, s = mod(hour * 3600 * 1.2 + H(seedN, seg.id, 6) * 2 * L, 2 * L), up = s < L, u = 12 + (up ? s : 2 * L - s), dir = up ? 1 : -1, [x, y] = segPoint(seg, u, side * ST.WALKER);
          if (Math.hypot(x - eye[0], y - eye[1]) < R) {
            const yw = segYaw(seg, dir, 0), [dx, dy] = segPoint(seg, u + dir * 1.5, side * (ST.WALKER + 0.8));
            out.figs.push({ id: LOOKS(seg.id, 2, 3), slot: `${seg.id}:dog`, role: 'dog', k: 0, x, y, yaw: yw, pose: 'walk', moving: true, phase: s / 0.72, scale: 1, state: 'use' });
            out.dogs.push({ x: dx, y: dy, yaw: yw, phase: s / 0.5, owner: [x, y], id: seg.id });
          }
        }
      }
    }
    // (the pieces of litter still on the street)
    if (Math.hypot(cell.x - eye[0], cell.y - eye[1]) < STREET.LITTER_R + 70) {
      const segs = new Map(cell.segs.map((q) => [q.id, q]));
      for (const p of cell.litter) if (Math.hypot(p.x - eye[0], p.y - eye[1]) < STREET.LITTER_R && litterPresent(p, segs.get(p.seg), hour)) out.litter.push(p);
    }
  }
  // (the buses)
  out.buses = busesNear(plan, t, eye[0], eye[1], FOLK.BUS_R);
  const rain = opts.rain || 0;
  if (rain > 0.05) { // (the rain: who stays out is a roll of their own look, the same in and out of their spot; the rest carry an umbrella)
    out.figs = out.figs.filter((f) => personRoll(f.id, 1) < outdoorShare(f.role, rain));
    for (const f of out.figs) if (umbrellaIn(f.role, f.moving, rain, personRoll(f.id, 2))) f.umbrella = true;
    const dogs = new Set(out.figs.filter((f) => f.role === 'dog').map((f) => f.slot)); out.dogs = out.dogs.filter((d) => dogs.has(`${d.id}:dog`));
  }
  out.figs = out.figs.filter((f) => (f.x - eye[0]) ** 2 + (f.y - eye[1]) ** 2 <= R * R); // (a person walking in from past the reach is not drawn until inside it)
  if (out.figs.length > FOLK.CAP) out.figs = out.figs.map((f) => ({ f, d: (f.x - eye[0]) ** 2 + (f.y - eye[1]) ** 2 })).sort((p, q) => p.d - q.d).slice(0, FOLK.CAP).map((q) => q.f);
  for (const f of out.figs) cnt[f.role] = (cnt[f.role] || 0) + 1;
  cnt.figs = out.figs.length; cnt.litter = out.litter.length; cnt.buses = out.buses.length; cnt.cells = cells.length;
  return out;
}
function jogs(plan, slot, hour, t, out, seedN) {
  const r = slot.ring, L = 8 * r.h;
  for (let n = 0; n < 3; n++) {
    if (H(seedN, strHash(slot.id), n, Math.floor(hour * 3)) >= RATE.jog(hour)) continue;
    const v = 2.8 + 0.5 * H(seedN, strHash(slot.id), n, 3), s = mod(hour * 3600 * v + n * L / 3 + H(seedN, strHash(slot.id), n, 4) * L, L), side = Math.floor(s / (2 * r.h)), f = (s % (2 * r.h)) - r.h;
    const p = [[r.x + f, r.y - r.h, 0], [r.x + r.h, r.y + f, Math.PI / 2], [r.x - f, r.y + r.h, Math.PI], [r.x - r.h, r.y - f, -Math.PI / 2]][side];
    out.figs.push({ id: LOOKS(strHash(slot.id), 5, n), slot: slot.id, role: 'jog', k: n, x: p[0], y: p[1], yaw: p[2], pose: 'jog', moving: true, phase: s / 1.2, scale: 1, state: 'use', z: r.z });
  }
}
function delivery(plan, slot, hour, t, out, seedN) {
  const P = 1.4, key = strHash(slot.id), x = hour + H(seedN, key, 1) * P, n = Math.floor(x / P);
  if (H(seedN, key, n, 2) >= RATE.deliver(hour)) return;
  const [vx, vy, s] = slot.van, door = slot.door;
  out.vans.push({ x: vx, y: vy, yaw: Math.PI / 2, s });
  // (the worker: from the van's rear to the door with a box, and back empty)
  const rear = [vx - s * 0.2, vy + 3.2], to = [door[0], door[1]], len = Math.hypot(to[0] - rear[0], to[1] - rear[1]), T = (2 * len) / 1.1, c = mod(t, T + 6), out_ = c < len / 1.1, back = c >= len / 1.1 && c < T, f = out_ ? c / (len / 1.1) : back ? 1 - (c - len / 1.1) / (len / 1.1) : 0;
  const px = rear[0] + (to[0] - rear[0]) * f, py = rear[1] + (to[1] - rear[1]) * f, yaw = Math.atan2((back ? -1 : 1) * (to[1] - rear[1]), (back ? -1 : 1) * (to[0] - rear[0]));
  out.figs.push({ id: LOOKS(key, n, 7), slot: slot.id, role: 'deliver', k: 0, x: px, y: py, yaw: out_ || back ? yaw : Math.PI / 2, pose: out_ ? 'carry' : back ? 'walk' : 'stand', moving: out_ || back, phase: t * 1.5, scale: 1, state: 'use', vest: true });
}

// ───────── drawing them as boxes ─────────
const BUS_BODY = [rgb(40, 90, 150), rgb(200, 70, 60), rgb(60, 140, 100), rgb(220, 170, 50)], WHITE = rgb(255, 244, 214), RED = rgb(255, 30, 24), AMBER = rgb(255, 170, 60), DARK = rgb(24, 26, 32), GLASS = rgb(255, 214, 140);
/** The frame's records for the street's people and things: into `B` (a box sink with `box` and `part`, like life.js's). hour: the local hour. Returns the counts by kind. */
export function emitFolk(B, folk, t, hour) {
  const c = { figs: 0, buses: 0, litter: 0, dogs: 0, carts: 0, vans: 0, steam: 0 }, n0 = B.n;
  for (const f of folk.figs) { emitFigure(B, { x: f.x, y: f.y, z: f.z ?? ST.Z + ST.SIDEWALK_H, yaw: f.yaw, pose: f.pose, phase: f.phase, id: f.id, vest: f.vest, scale: f.scale, item: f.item === 'food' ? undefined : f.item, umbrella: f.umbrella }); c.figs++; }
  for (const b of folk.buses) {
    const col = BUS_BODY[b.route % BUS_BODY.length], night = hour < 6 || hour > 18.5;
    B.part(b.x, b.y, 0.45, b.yaw, 0, 0, 0, BUS.len, BUS.wid, BUS.hgt - 0.45, col); B.part(b.x, b.y, 0.45, b.yaw, 0, 0, 1.3, BUS.len - 0.4, BUS.wid + 0.04, 1.0, GLASS, night ? 1.3 : 0.25);
    B.part(b.x, b.y, 0.45, b.yaw, BUS.len / 2 - 0.05, 0, 0.5, 0.15, BUS.wid * 0.7, 0.28, WHITE, 3.2, 2); B.part(b.x, b.y, 0.45, b.yaw, -BUS.len / 2 + 0.05, 0, 0.5, 0.15, BUS.wid * 0.7, 0.28, RED, b.v < 0.2 ? 4 : 1.7, 2);
    B.part(b.x, b.y, 0.45, b.yaw, BUS.len / 2 - 0.1, 0, 2.55, 0.1, 1.5, 0.3, AMBER, 2.2); // (the route sign)
    if (b.stop >= 0) { const off = (b.a === 0 ? 1 : -1) * (BUS.wid / 2 + 0.02); B.part(b.x, b.y, 0.45, b.yaw, BUS.len / 2 - 2.6, off, 0, 1.4, 0.06, 2.2, DARK, 0.3); } // (the door open)
    c.buses++;
  }
  for (const p of folk.litter) { B.box(p.x, p.y, ST.Z + 0.17, p.yaw, p.sz, p.sz * 0.8, p.h, p.col, p.k === 'bags' ? 0 : 0.05); c.litter++; }
  for (const k of folk.carts) { B.part(k.x, k.y, ST.Z + 0.17, k.yaw, 0, 0, 0.25, 1.2, 0.7, 0.7, rgb(60, 130, 170)); B.part(k.x, k.y, ST.Z + 0.17, k.yaw, 0.1, 0, 0.95, 0.9, 0.55, 0.1, rgb(40, 40, 44)); B.part(k.x, k.y, ST.Z + 0.17, k.yaw, 0.55, 0, 0.95, 0.06, 0.5, 0.4, rgb(255, 150, 20), 1.0); c.carts++; }
  for (const d of folk.dogs) { const sw = Math.sin(d.phase) * 0.05; B.part(d.x, d.y, ST.Z + 0.17, d.yaw, 0, 0, 0.24, 0.55, 0.22, 0.26, [0.62, 0.45, 0.28]); B.part(d.x, d.y, ST.Z + 0.17, d.yaw, 0.34, 0, 0.36, 0.2, 0.17, 0.2, [0.55, 0.4, 0.25]); B.part(d.x, d.y, ST.Z + 0.17, d.yaw, -0.32, sw, 0.42, 0.18, 0.05, 0.05, [0.5, 0.36, 0.22]); for (const o of [-0.2, 0.2]) for (const q of [-0.07, 0.07]) B.part(d.x, d.y, ST.Z + 0.17, d.yaw, o + sw * q * 8, q * 1.2, 0, 0.07, 0.06, 0.24, [0.5, 0.36, 0.22]); c.dogs++; }
  for (const v of folk.vans) { B.part(v.x, v.y, 0.45, v.yaw, 0, 0, 0, 5.6, 2.0, 2.0, [0.92, 0.92, 0.92]); B.part(v.x, v.y, 0.45, v.yaw, 2.2, 0, 1.0, 1.2, 1.9, 0.7, DARK); B.part(v.x, v.y, 0.45, v.yaw, 2.8, 0.7, 0.4, 0.18, 0.3, 0.2, WHITE, 3.2, 2); B.part(v.x, v.y, 0.45, v.yaw, 2.8, -0.7, 0.4, 0.18, 0.3, 0.2, WHITE, 3.2, 2); B.part(v.x, v.y, 0.45, v.yaw, -2.8, 0, 0.2, 0.1, 1.6, 1.6, DARK); c.vans++; }
  for (const s of folk.steam) for (let k = 0; k < 3; k++) { const q = ((t * 0.45 + k / 3 + (s.id % 7) * 0.13) % 1), z = ST.Z + 1.3 + q * 1.6, sz = 0.22 + 0.35 * q * (1 - q) * 2; B.box(s.x + Math.sin(t + k * 2 + s.id) * 0.15 * q, s.y + Math.cos(t * 0.8 + k) * 0.12 * q, z, 0, sz, sz, sz, [0.82, 0.84, 0.88], 0.5 * (1 - q)); c.steam++; }
  c.boxes = B.n - n0;
  return c;
}
export { PROFILE, KIND };

/** A fixed buffer of the street's moving boxes (the life pass's Boxes: 12 floats a box). */
export class FolkBoxes {
  constructor(cap = 9000) { this.a = new Float32Array(cap * 12); this.cap = cap; this.n = 0; }
  reset() { this.n = 0; }
  box(x, y, z, yaw, sx, sy, sz, c, em = 0, kind = 0) {
    if (this.n >= this.cap) return;
    const o = this.n++ * 12, a = this.a; a[o] = x; a[o + 1] = y; a[o + 2] = z; a[o + 3] = yaw; a[o + 4] = sx; a[o + 5] = sy; a[o + 6] = sz; a[o + 7] = kind; a[o + 8] = c[0]; a[o + 9] = c[1]; a[o + 10] = c[2]; a[o + 11] = em;
  }
  part(x, y, z, yaw, ox, oy, oz, sx, sy, sz, c, em = 0, kind = 0) { const cy = Math.cos(yaw), sn = Math.sin(yaw); this.box(x + ox * cy - oy * sn, y + ox * sn + oy * cy, z + oz, yaw, sx, sy, sz, c, em, kind); }
}
/**
 * The rain's streaks round the eye (kind 7 boxes: thin, a meter long, falling 11 m/s, a fraction of the cells' by the rain): a pure function of the clock, so a streak is where it should be as the eye moves. Two grids,
 * fine near (3 m cells within 15 m) and coarse out to 40 m, each cell with three layers. Returns how many were written.
 */
export function rainStreaks(sink, eye, t, rain) {
  const n0 = sink.n, ZS = 26, FALL = 11, col = [0.66, 0.74, 0.84];
  for (const [cs, half, keep] of [[3, 5, 1], [8, 5, 0.8]]) {
    const i0 = Math.floor(eye[0] / cs), j0 = Math.floor(eye[1] / cs);
    for (let i = i0 - half; i <= i0 + half; i++) for (let j = j0 - half; j <= j0 + half; j++) {
      if (cs === 8 && Math.abs(i - i0) <= 1 && Math.abs(j - j0) <= 1) continue; // (the near cells are the fine grid's)
      for (let k = 0; k < 3; k++) {
        if (H(i, j, k, 41) >= rain * 0.9 * keep) continue;
        const x = (i + H(i, j, k, 42)) * cs, y = (j + H(i, j, k, 43)) * cs, z = ST.Z + mod(H(i, j, k, 44) * ZS - t * FALL * (0.9 + 0.2 * H(i, j, k, 45)), ZS);
        sink.box(x, y, z, 0, 0.012, 0.012, 0.95, col, 1, 7);
      }
    }
  }
  return sink.n - n0;
}
/** One frame of the street's moving things for the card: { n (boxes), inst (Float32Array), counts, folk } (puddles: when it rains, o.wet 0..1). */
export function streetFrame(plan, hour, t, eye, sink, o = {}) {
  sink.reset();
  const folk = folkAt(plan, hour, t, eye, o), counts = emitFolk(sink, folk, t, hour), c = counts;
  if (o.rain > 0.04 && eye[2] < 140) c.streaks = rainStreaks(sink, eye, t, o.rain);
  if (o.wet > 0.25) for (const { i, j } of cellsNear(plan, eye[0], eye[1], 90)) for (const p of cellOf(plan, i, j).puddles) sink.box(p.x, p.y, ST.Z + 0.035, p.yaw, p.w, p.d, 0.012, [0.1, 0.13, 0.18], 0, KIND.puddle);
  return { n: sink.n, inst: sink.a, counts: { ...counts, ...folk.counts }, folk };
}
