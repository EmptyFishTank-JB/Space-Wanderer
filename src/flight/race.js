// A race on a track (src/flight/racetrack.js): the start grid and its countdown, the speeders on it (yours and the
// rivals', each one the same hover craft of src/flight/speeder.js), gates taken in order, laps, who is ahead, the
// split to the best time, the finish, the purse, and the best times kept per track. The rivals follow the line
// with a skill each and a mild rubber band. Pure: no DOM, no world beyond the track's own ground.
import { newSpeeder, stepSpeeder, settle, SPEEDER } from './speeder.js';
import { craftSpec, isVehicle } from '../vehicles/model.js';
import { TRACK, rngOf, nearestPoint, obstaclesNear } from './racetrack.js';

export const RACE = {
  countdown: 4.2, // the lights: three red, then go (s before the start)
  bump: 4.2, // two speeders closer than this (m) bump
  dnfAfter: 75, // s after the winner, and you're done
  rivals: [3, 5],
  band: { start: 250, span: 800, behind: 0.04, ahead: 0.05 }, // the rubber band: from this gap (m), over this much more, how much faster or slower a rival is
  respawnGrace: 1.2, // s of no knocks after a respawn
  finishRun: 7, // s the speeder keeps going after the line before the result is shown
};

/** The names the rivals race under, the same few again and again so a track has its regulars. */
export const RIVALS = ['Vesna Okafor', 'Dov Marsh', 'Kit Sundqvist', 'Mara Quist', 'Teo Ferro', 'Juno Adeyemi', 'Pell Hollis', 'Sana Varela'];

/** A racer: a speeder with a name, a skill and its place in the race. */
function racer(id, name, slot, player, skill, lane, craft = 'placeholder') {
  const c = newSpeeder(slot.x, slot.y, slot.psi, 0, craftSpec(craft));
  return { id, name, player, craft, c, skill, lane, laneT: 0, gatesDone: 0, lap: 0, splits: [], finished: null, last: { x: slot.x, y: slot.y, psi: slot.psi, k: -1 }, hint: 0, missed: 0, stuck: 0, place: 0, bestLap: null, lapStart: 0, boostWish: 0, graceT: 0, respawns: 0, bumps: 0 };
}

/**
 * A new race. opts: { name (the player's), rivals (how many, else 3 to 5 by the seed), laps, practice (no rivals, a time
 * trial), seed, env: { g, air } }. The speeders are put on the grid, on the ground, still.
 */
export function newRace(track, opts = {}) {
  const rnd = rngOf(`${track.id}:${opts.seed ?? 0}:grid`);
  const nRiv = opts.practice ? 0 : opts.rivals ?? RACE.rivals[0] + Math.floor(rnd() * (RACE.rivals[1] - RACE.rivals[0] + 1));
  const env = envOf(track, opts.env);
  const race = { track, laps: opts.laps || track.laps, phase: 'grid', t: -RACE.countdown, racers: [], env, practice: !!opts.practice, finishOrder: [], pending: null, events: [], seed: opts.seed ?? 0, result: null, total: 0 };
  race.total = track.kind === 'circuit' ? track.gates.length * race.laps + 1 : track.gates.length;
  // the grid: the player starts fourth of the six slots (or last, with fewer), the rivals on the others
  const order = [];
  const slots = track.slots;
  const playerSlot = Math.min(nRiv, 3);
  const free = slots.map((_, i) => i).filter((i) => i !== playerSlot);
  for (let i = 0; i < nRiv; i++) order.push(free[i]);
  const mine = isVehicle(opts.craft) ? opts.craft : 'placeholder';
  race.racers.push(racer('you', opts.name || 'You', slots[playerSlot], true, 1, 0, mine));
  const names = RIVALS.slice().sort(() => 0).slice(0, 8);
  for (let i = 0; i < nRiv; i++) {
    const skill = 0.9 + rnd() * 0.12, lane = (rnd() - 0.5) * 14;
    race.racers.push(racer(`r${i}`, names[(i + Math.floor(rnd() * 3)) % names.length], slots[order[i]], false, skill, lane, rivalCraft(i, mine, opts.seed ?? track.id)));
  }
  // (no two with the same name)
  const seen = new Set();
  race.racers.forEach((r, i) => { if (!r.player) { let n = r.name, k = 0; while (seen.has(n)) n = RIVALS[(i + ++k) % RIVALS.length]; r.name = n; seen.add(n); } });
  for (const r of race.racers) { settle(r.c, env); r.c.hull = 1; }
  race.player = race.racers[0];
  rank(race);
  return race;
}

/**
 * The craft rival i drives: a mix of the racer, the saucer and the sphere, going round them from a start the seed sets (so any field of three or more has each); the
 * placeholder slab when the player has chosen it (an old-looking field for an old-looking craft).
 */
export function rivalCraft(i, mine, seed = 0) {
  if (!isVehicle(mine)) return 'placeholder';
  const ids = ['hover-racer', 'hover-saucer', 'hover-sphere'], first = Math.floor(rngOf(`${seed}:rivals:craft`)() * ids.length) % ids.length;
  return ids[(first + i) % ids.length];
}

/** The world a race is run in: the ground, the pull of gravity, the air, and the obstacles. */
export function envOf(track, o = {}) {
  return { ground: track.ground, g: o.g ?? 3.7, air: o.air ?? 0, obstacles: (x, y, r) => obstaclesNear(track, x, y, r) };
}

// ───────── gates ─────────
const gateAt = (race, gatesDone) => { const g = race.track.gates; return g[gatesDone % g.length]; };
/** The gate a racer is heading for. */
export const nextGate = (race, r) => (r.finished != null ? null : gateAt(race, r.gatesDone));
/** The distance (m) from a point to a gate's plane along its heading, and how far to the side of its middle. */
function gateFrame(g, x, y) { const dx = x - g.x, dy = y - g.y, c = Math.cos(g.hd), s = Math.sin(g.hd); return { along: dx * c + dy * s, side: -dx * s + dy * c }; }
/** The average distance between gates (m), for turning a progress into meters. */
const spacingOf = (race) => race.track.length / race.track.gates.length;

/** A racer's progress, in gates (a fraction toward the next). */
export function progress(race, r) {
  if (r.finished != null) return race.total + 1 - r.finished / 1e6; // (finished: ahead of all, the earlier the further)
  const g = nextGate(race, r), prev = r.gatesDone > 0 ? gateAt(race, r.gatesDone - 1) : null;
  const c = r.c;
  const dNext = Math.hypot(g.x - c.x, g.y - c.y), dPrev = prev ? Math.hypot(g.x - prev.x, g.y - prev.y) : Math.max(dNext, spacingOf(race));
  const f = clamp01(1 - dNext / Math.max(60, dPrev));
  return r.gatesDone + Math.min(0.97, f);
}
const clamp01 = (v) => Math.max(0, Math.min(1, v));
/** The rank of every racer (1 is first), set on each as .place. Finished ones by their time. */
export function rank(race) {
  const P = race.racers.map((r) => ({ r, p: r.finished != null ? 1e6 - r.finished : progress(race, r) }));
  P.sort((a, b) => b.p - a.p);
  P.forEach((q, i) => { q.r.place = i + 1; });
  return race.racers;
}

function takeGate(race, r, k, at) {
  r.gatesDone++;
  r.splits.push(at);
  r.last = { x: r.c.x, y: r.c.y, psi: r.c.psi, k };
  if (r.player) race.events.push({ type: 'gate', t: race.t, k, n: r.gatesDone, speed: r.c.speed });
  // (a lap: the start gate again)
  const circuit = race.track.kind === 'circuit';
  if (circuit && k === 0 && r.gatesDone > 1) {
    r.lap++;
    const lapT = at - r.lapStart; r.lapStart = at;
    if (r.bestLap == null || lapT < r.bestLap) r.bestLap = lapT;
    if (r.player) race.events.push({ type: 'lap', t: race.t, lap: r.lap, time: lapT });
  }
  if (r.gatesDone >= race.total) finish(race, r, at);
}
function finish(race, r, at) {
  r.finished = at;
  race.finishOrder.push(r);
  r.place = race.finishOrder.length;
  if (r.player) {
    race.events.push({ type: 'finish', t: race.t, time: at, place: r.place });
    race.pending = { at: race.t + RACE.finishRun };
    race.result = { place: r.place, time: at, bestLap: r.bestLap, racers: race.racers.length, practice: race.practice, track: race.track.id };
  }
}

/** Put a racer back at the last gate it took (or its grid slot), still, on the ground, facing along the line. */
export function respawn(race, r) {
  const L = r.last, c = r.c;
  let x = L.x, y = L.y, psi = L.psi;
  if (L.k >= 0) { const g = race.track.gates[L.k]; x = g.x; y = g.y; psi = g.hd; }
  c.x = x; c.y = y; c.psi = psi; c.vx = c.vy = c.vz = 0; c.speed = c.fwd = c.lat = c.slip = 0; c.crash = 0; c.crashed = false; c.bank = c.pitch = 0; c.steer = 0; c.drifting = false; c.hull = Math.max(c.hull, 0.45); c.z = race.env.ground(x, y) + (c.hover ?? SPEEDER.hover);
  c.boost = Math.max(c.boost, 0.5);
  r.graceT = RACE.respawnGrace; r.respawns++;
  if (r.player) race.events.push({ type: 'respawn', t: race.t });
}

// ───────── the rivals ─────────
/** What a rival does with the controls this step: follow the line (offset by its lane), slow for the bends. */
export function rivalInput(race, r, dt) {
  const tr = race.track, c = r.c, pts = tr.pts, n = pts.length;
  const near = nearestPoint(tr, c.x, c.y, r.hint, 30);
  r.hint = near.i;
  const spd = Math.max(c.fwd, 5), step = TRACK.lineStep;
  const P = c.P || SPEEDER;
  // (the craft's own turn: a wide-turning craft looks further down the line to start its turns sooner, a quick one nearer)
  const look = Math.max(26, Math.min(130, spd * 0.5 * Math.sqrt(SPEEDER.turn / P.turn))), k = Math.round(look / step);
  const idx = (i) => (tr.kind === 'circuit' ? ((i % n) + n) % n : Math.min(n - 1, i));
  // the lane wanders a little, the way a driver does
  const lane = r.lane * Math.sin(race.t * 0.13 + r.skill * 9) * 0.9 + r.lane * 0.2;
  const T = pts[idx(near.i + k)], tx = T.x - Math.sin(T.hd) * -lane, ty = T.y + Math.cos(T.hd) * -lane;
  let err = Math.atan2(ty - c.y, tx - c.x) - c.psi;
  err = Math.atan2(Math.sin(err), Math.cos(err));
  const steer = Math.max(-1, Math.min(1, -err * 2.6));
  // the bends ahead set the speed it can carry
  let kmax = 0;
  for (let j = 0; j < Math.round(Math.min(360, spd * 2.2 * (SPEEDER.brake / P.brake)) / step); j += 2) { // (a craft that brakes softer looks further ahead)
    const a = pts[idx(near.i + j)], b = pts[idx(near.i + j + 3)];
    let d = b.hd - a.hd; d = Math.atan2(Math.sin(d), Math.cos(d));
    kmax = Math.max(kmax, Math.abs(d) / (3 * step));
  }
  // (a mild rubber band: well ahead of you it eases, well behind it presses a little)
  const gap = (progress(race, race.player) - progress(race, r)) * spacingOf(race), B = RACE.band;
  const band = gap > B.start ? 1 + B.behind * Math.min(1, (gap - B.start) / B.span) : gap < -B.start ? 1 - B.ahead * Math.min(1, (-gap - B.start) / B.span) : 1;
  // (the speed it can carry round a bend: the pull its pads hold, a share of the craft's own, over the bend's curvature)
  const vTop = P.top * 0.97 * r.skill * band, vCorner = kmax > 1e-4 ? Math.sqrt((46 * (P.latMax / SPEEDER.latMax) * r.skill) / kmax) : Infinity;
  const vWant = Math.min(vTop, vCorner), vf = c.fwd;
  const throttle = Math.max(0, Math.min(1, (vWant - vf) / 10)), brake = Math.max(0, Math.min(1, (vf - vWant * 1.04) / (14 * (P.brake / SPEEDER.brake))));
  r.boostWish -= dt;
  const boost = c.boost > 0.7 && vWant >= vTop * 0.99 && Math.abs(err) < 0.05 && vf > 60 && (r.boostWish > 0 || (r.boostWish < -4 && Math.sin(race.t * 1.7 + r.skill * 50) > 0.8 && (r.boostWish = 1.6)));
  void dt;
  return { steer, throttle: brake > 0.1 ? 0 : throttle, brake, boost: !!boost, drift: false };
}

// ───────── a step ─────────
/**
 * Advance the race dt seconds. input: the player's { steer, throttle, brake, boost, drift } (held at the grid until GO).
 * Returns the events of the step (gates, laps, the finish, respawns, GO, bumps).
 */
export function stepRace(race, dt, input) {
  race.events = [];
  const was = race.t;
  race.t += dt;
  if (race.phase === 'grid' && race.t >= 0) { race.phase = 'run'; race.events.push({ type: 'go' }); }
  if (race.phase === 'grid') {
    const lights = Math.min(3, Math.floor((race.t + RACE.countdown) / (RACE.countdown / 4.2)));
    if (Math.floor(was) !== Math.floor(race.t) && race.t < 0) race.events.push({ type: 'count', n: Math.ceil(-race.t) });
    void lights;
  }
  const running = race.phase !== 'grid';
  for (const r of race.racers) {
    const c = r.c, wasX = c.x, wasY = c.y;
    r.graceT = Math.max(0, r.graceT - dt);
    let inp;
    if (!running) inp = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false };
    else if (r.player) inp = r.finished != null ? { steer: 0, throttle: 0, brake: 0.55, boost: false, drift: false } : input;
    else inp = r.finished != null ? { steer: 0, throttle: 0.35, brake: 0, boost: false, drift: false } : rivalInput(race, r, dt);
    const hull0 = c.hull;
    stepSpeeder(c, inp, dt, race.env);
    if (r.graceT > 0) { c.hull = hull0; c.crash = 0; }
    if (!running) { c.vx = c.vy = 0; }
    if (r.finished == null && running) {
      // the next gate: its plane crossed this step
      const g = nextGate(race, r), a = gateFrame(g, wasX, wasY), b = gateFrame(g, c.x, c.y);
      if (a.along < 0 && b.along >= 0 && Math.abs(a.along - b.along) < 80) {
        const f = a.along / (a.along - b.along), side = a.side + (b.side - a.side) * f;
        if (Math.abs(side) <= TRACK.halfWidth + 2) takeGate(race, r, g.k, race.t - dt * (1 - f));
        else { r.missed++; if (r.player) race.events.push({ type: 'missed', k: g.k, side }); }
      }
      // a hard crash: back to the last gate after the crash time
      if (c.crashed && c.crash <= 0) { c.crashed = false; respawn(race, r); }
      // a rival stuck: put back
      if (!r.player) { r.stuck = c.speed < 6 ? r.stuck + dt : 0; if (r.stuck > 2.5) { r.stuck = 0; respawn(race, r); } }
    }
    if (r.player && c.hit && c.hit.t > c.t - 0.05 && c.hit.fresh !== c.hit.t) { c.hit.fresh = c.hit.t; race.events.push({ type: 'knock', kind: c.hit.kind, impact: c.hit.impact }); }
  }
  // racers bump one another
  const R = race.racers;
  for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) {
    const a = R[i].c, b = R[j].c, dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d >= RACE.bump || d < 1e-6 || Math.abs((a.z - b.z)) > 4) continue;
    const nx = dx / d, ny = dy / d, rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    // (the lighter one is pushed more: each takes the other's share of the mass)
    const ma = a.P ? a.P.mass : 1, mb = b.P ? b.P.mass : 1, fa = mb / (ma + mb) * 2, fb = ma / (ma + mb) * 2;
    const push = (RACE.bump - d) / 2;
    a.x -= nx * push * fa; a.y -= ny * push * fa; b.x += nx * push * fb; b.y += ny * push * fb;
    if (rel < 0) {
      const j2 = -rel * 0.55;
      a.vx -= nx * j2 * fa; a.vy -= ny * j2 * fa; b.vx += nx * j2 * fb; b.vy += ny * j2 * fb;
      a.vx *= 0.985; a.vy *= 0.985; b.vx *= 0.985; b.vy *= 0.985;
      R[i].bumps++; R[j].bumps++;
      if (R[i].player || R[j].player) race.events.push({ type: 'bump', impact: -rel });
    }
  }
  rank(race);
  // the winner's done: the rest have so long, then they're counted by where they were
  const first = race.finishOrder[0];
  if (first && race.player.finished == null && first.finished != null && race.t - first.finished > RACE.dnfAfter) {
    race.player.finished = race.t; race.finishOrder.push(race.player); race.player.place = race.finishOrder.length;
    race.result = { place: race.player.place, time: null, dnf: true, racers: R.length, practice: race.practice, track: race.track.id };
    race.pending = { at: race.t };
  }
  if (race.pending && race.t >= race.pending.at && race.phase !== 'done') { race.phase = 'done'; race.events.push({ type: 'done', result: race.result }); }
  return race.events;
}

// ───────── what the player's told ─────────
/** The player's split to the best time at the gate just taken (s, + slower), or null with none kept. best: { splits: [...] }. */
export function splitTo(best, r) {
  if (!best || !best.splits || !r.splits.length) return null;
  const i = r.splits.length - 1;
  return best.splits[i] != null ? r.splits[i] - best.splits[i] : null;
}
/** The lap the player is on (1-based) and the laps there are. */
export const lapOf = (race, r) => ({ lap: Math.min(race.laps, (race.track.kind === 'circuit' ? r.lap : 0) + 1), laps: race.laps });
/** The gate the player is heading for, as a count of the lap's gates: { k (0-based), of }. */
export const gateOf = (race, r) => { const n = race.track.gates.length, g = nextGate(race, r); return { k: g ? g.k : n - 1, of: n }; };

// ───────── the purse and the best times ─────────
/** What a race costs to enter, by its length (cr). */
export const feeFor = (track) => Math.round((100 + (track.length / 1000) * 36) / 10) * 10;
/** The prizes for first, second and third (cr), in the fee's terms. */
export const prizesFor = (fee) => [Math.round(fee * 6), Math.round(fee * 3), Math.round(fee * 1.5)];
/** What a finishing place pays (cr): 0 below third, and for a practice or a time trial. */
export const prizeFor = (place, fee, practice = false) => (practice ? 0 : prizesFor(fee)[place - 1] || 0);

/** The best times kept on a profile for a track: { total, splits, lap }, or null. */
export const bestOf = (profile, trackId) => (profile && profile.raceBest && profile.raceBest[trackId]) || null;
/** Keep a result if it is the best for its track; returns { record (a new best total), lapRecord }. */
export function recordBest(profile, race) {
  const r = race.player;
  if (!profile || r.finished == null || (race.result && race.result.dnf)) return { record: false, lapRecord: false };
  profile.raceBest = profile.raceBest || {};
  const id = race.track.id, was = profile.raceBest[id];
  const record = !was || r.finished < was.total, lapRecord = r.bestLap != null && (!was || was.lap == null || r.bestLap < was.lap);
  if (record || lapRecord) profile.raceBest[id] = { total: record ? r.finished : was.total, splits: record ? r.splits.slice() : was.splits, lap: lapRecord ? r.bestLap : was.lap, name: race.track.name };
  return { record, lapRecord };
}
/** A time as M:SS.cc. */
export function fmtTime(t) {
  if (t == null || !Number.isFinite(t)) return '-:--.--';
  const sign = t < 0 ? '-' : '', a = Math.abs(t), m = Math.floor(a / 60), s = a - m * 60;
  return `${sign}${m}:${s < 10 ? '0' : ''}${s.toFixed(2)}`;
}
/** A split as +0.42 or -1.30. */
export const fmtSplit = (d) => (d == null ? '' : `${d >= 0 ? '+' : '-'}${Math.abs(d).toFixed(2)}`);
