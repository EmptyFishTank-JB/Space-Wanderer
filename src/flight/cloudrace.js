// GAS GIANT CLOUD RACING: a race on a course of cloudtrack.js, flown in your own ship (docs/cloud-racing/). The bookkeeping is race.js's own: the gates
// taken in order (the start gate, every gate of each lap, the start gate again to finish), the laps and their best, the splits against the best time kept
// (race.js splitTo, recordBest), the places, the finish order by the moment each crossed, the winner's 75 s and the rest out (RACE.dnfAfter), the purse
// (racemission.js finishRace). What is the cloud's own:
// - the start: you enter on the pad, launch, fly to the start box behind the first gate and hold there (STAGE); then the lights (GRID, race.js's 4.2 s); a
//   crossing of the start gate before GO costs CLOUD.jumpStart s;
// - you are not stepped here: the flight flies your ship, and each step hands in where it is and how fast (the station's frame, m and m/s);
// - the rivals are other pilots' ships flying the racing line kinematically: their pace by the field's skill (race.js fieldSkills), held to the ship's own
//   limits (its top speed, its boost and the boost's cool-down, and how hard flight assist can turn it: SHIP.alat), carried by the streams (cloudtrack.js
//   streamAt) and, the better ones, climbing out of a stream that runs against them;
// - the lightning: each strike cell charges (CLOUD.strike.warn s) and strikes; anyone within CLOUD.strike.radius of its column then is struck: you lose
//   CLOUD.penalty s (added to your time), a rival is slowed for a moment.
// Pure: no DOM, no world (the course's frame only).
import { v3 } from './world3d.js';
import { RACE, RIVALS, fieldSkills, ratingFor, difficultyOf, tierOf, prizeFor } from './race.js';
import { CLOUD, streamAt, gustAt } from './cloudtrack.js';
import { strHash } from '../render/gfx.js';

/** The ship as the rivals fly it (craft.js SPEC.ship and its flight assist): top speed, boost, its seconds and cool-down, and the most it can turn (m/s² sideways: the assist's acceleration). */
export const SHIP = { vmax: 260, boost: 460, boostS: 3, boostCool: 6, alat: 45, accel: 45, stage: 150 };
/** The pilots' ships: the classes that race (padboard.js CLASSES ids), dealt round the field. */
export const RIVAL_SHIPS = ['wren', 'tern', 'kestrel', 'courser', 'linnet'];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function rng(seed) {
  let a = strHash(String(seed)) || 1;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ───────── the line ─────────
/** The point of the course's line at s (m along it; any s, wrapped round the lap; before the start gate (s < 0 on the first lap) it runs back out of the start gate along its way through). */
export function lineAt(track, s) {
  const P = track.pts, L = track.length, g0 = track.gates[0];
  if (s < 0) { const p0 = P[g0.i]; return { x: p0.x + g0.n[0] * s, y: p0.y + g0.n[1] * s, z: p0.z + g0.n[2] * s, t: g0.n, k: 0 }; }
  const u = ((s % L) + L) % L;
  // (binary search on s; the sample's own spacing is CLOUD.step)
  let lo = 0, hi = P.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P[m].s <= u) lo = m; else hi = m; }
  const a = P[lo], b = P[(lo + 1) % P.length], span = (lo + 1 < P.length ? b.s : L) - a.s, f = span > 0 ? clamp((u - a.s) / span, 0, 1) : 0;
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, t: a.t, k: Math.max(a.k, b.k), i: lo };
}
/** The tightest bend (curvature, 1/m) in the next `ahead` m of the line from s. */
export function bendAhead(track, s, ahead = 300) {
  let k = 0;
  for (let d = 0; d <= ahead; d += CLOUD.step * 2) k = Math.max(k, lineAt(track, s + d).k);
  return k;
}
/** The fastest a ship can take a bend of curvature k (m/s) with its turn (SHIP.alat, four times boosting). */
export const bendSpeed = (k, boosting = false) => Math.sqrt((SHIP.alat * (boosting ? 4 : 1)) / Math.max(1e-6, k));
/** The side and up of the line at a point (unit, the station's frame). */
function sideUp(t) { const side = v3.norm(v3.cross(t, [0, 0, 1])), up = v3.norm(v3.cross(side, t)); return { side, up }; }

// ───────── a new race ─────────
function racer(id, name, player, skill, slot, ship) {
  return { id, name, player, skill, ship, slot, gatesDone: 0, lap: 0, splits: [], finished: null, place: 0, bestLap: null, lapStart: 0, penalty: 0, strikes: 0, missed: 0, s: -CLOUD.boxBack, v: 0, off: [0, 0], boostT: 0, boostCD: 0, slowT: 0, p: [slot.x, slot.y, slot.z], prev: null, fwd: slot.n.slice(), jump: false, si: -1 };
}

/**
 * A new cloud race on a course. opts: { name, rivals (how many; else 3 to 5 by the seed), laps, practice (alone: a time trial), seed, fee, venue (for the field's rating), difficulty,
 * skills (the rivals' own, for the tests) }. Everyone sits in the start box; the race waits in STAGE for you.
 */
export function newCloudRace(track, opts = {}) {
  const rnd = rng(`${track.id}:${opts.seed ?? 0}:cgrid`);
  const nRiv = opts.practice ? 0 : Math.min(5, opts.rivals ?? 3 + Math.floor(rnd() * 3));
  const race = { track, laps: opts.laps || track.laps || 1, phase: 'stage', t: -RACE.countdown, stageT: 0, inBox: 0, racers: [], practice: !!opts.practice, finishOrder: [], events: [], seed: opts.seed ?? 0, result: null, pending: null, strikes: [], fee: opts.fee || 0, cloud: true };
  race.total = track.gates.length * race.laps + 1;
  const slots = track.slots, playerSlot = Math.min(nRiv, 2);
  race.racers.push(racer('you', opts.name || 'You', true, 1, slots[playerSlot], null));
  const difficulty = difficultyOf(opts.difficulty), rating = opts.rating ?? ratingFor(opts.fee ?? 600, opts.venue ?? track.id);
  const skills = opts.skills || fieldSkills(rating, difficulty, nRiv, rnd), free = slots.map((_, i) => i).filter((i) => i !== playerSlot);
  const first = Math.floor(rnd() * RIVALS.length);
  for (let i = 0; i < nRiv; i++) race.racers.push(racer(`r${i}`, RIVALS[(first + i * 3) % RIVALS.length], false, skills[i], slots[free[i]], RIVAL_SHIPS[(first + i) % RIVAL_SHIPS.length]));
  race.field = { rating, difficulty, skills: skills.slice(0, nRiv), top: nRiv ? tierOf(Math.max(...skills.slice(0, nRiv))) : null };
  race.player = race.racers[0];
  rank(race);
  return race;
}

// ───────── gates ─────────
const gateOfK = (race, n) => race.track.gates[n % race.track.gates.length];
/** The gate a racer is heading for (null once finished). */
export const nextGate = (race, r) => (r.finished != null ? null : gateOfK(race, r.gatesDone));
/** A point against a gate: how far past its plane (m, + through) and how far from its middle across it. */
export function gateFrame(g, q) {
  const d = [q[0] - g.x, q[1] - g.y, q[2] - g.z], along = v3.dot(d, g.n), off = v3.sub(d, v3.mul(g.n, along));
  return { along, off: v3.len(off) };
}
function takeGate(race, r, at) {
  const g = nextGate(race, r);
  r.gatesDone++;
  r.splits.push(at + r.penalty);
  if (r.player) race.events.push({ type: 'gate', t: race.t, k: g.k, n: r.gatesDone });
  if (g.k === 0 && r.gatesDone > 1) {
    r.lap++;
    const lapT = at - r.lapStart; r.lapStart = at;
    if (r.bestLap == null || lapT < r.bestLap) r.bestLap = lapT;
    if (r.player) race.events.push({ type: 'lap', t: race.t, lap: r.lap, time: lapT });
  }
  if (r.gatesDone >= race.total) finish(race, r, at + r.penalty);
}
function finish(race, r, at) {
  r.finished = at;
  const o = race.finishOrder; let i = o.length; while (i > 0 && o[i - 1].finished > at) i--;
  o.splice(i, 0, r); o.forEach((x, j) => { x.place = j + 1; });
  const P = race.player;
  if (r.player) {
    race.events.push({ type: 'finish', t: race.t, time: at, place: r.place });
    race.pending = { at: race.t + RACE.finishRun };
    race.result = { place: r.place, time: at, bestLap: r.bestLap, racers: race.racers.length, practice: race.practice, track: race.track.id, penalty: r.penalty, strikes: r.strikes };
  } else if (P.finished != null && race.result) race.result.place = P.place;
}

// ───────── progress and places ─────────
/** How far along the race a racer is (m from the start gate, every lap counted). */
export function progressOf(race, r) {
  if (r.finished != null) return 1e9 - r.finished;
  if (!r.player) return r.s; // (a rival's s runs on round the laps)
  const L = race.track.length, n = race.track.gates.length;
  if (r.gatesDone === 0) return Math.min(0, r.s);
  let s = r.s;
  if (r.gatesDone % n === 0 && s < L * 0.5) s += L; // (over the line's end, the start gate not yet taken again)
  return r.lap * L + s;
}
/** The places (1 first), each racer's .place; the finished by their times. */
export function rank(race) {
  const P = race.racers.map((r) => ({ r, p: r.finished != null ? 2e9 - r.finished : progressOf(race, r) }));
  P.sort((a, b) => b.p - a.p);
  P.forEach((q, i) => { q.r.place = i + 1; });
  return race.racers;
}
/** The player's place on the line (m along it) from where he is: the nearest sample within a window round the last one (any sample at the first look). */
function playerS(race, r) {
  const P = race.track.pts, n = P.length, q = r.p;
  const near = (i) => { const p = P[((i % n) + n) % n]; return (p.x - q[0]) ** 2 + (p.y - q[1]) ** 2 + (p.z - q[2]) ** 2; };
  let best = r.si, bd = r.si >= 0 ? near(r.si) : Infinity;
  const from = r.si >= 0 ? r.si - 40 : 0, to = r.si >= 0 ? r.si + 120 : n;
  for (let i = from; i < to; i++) { const d = near(i); if (d < bd) { bd = d; best = ((i % n) + n) % n; } }
  if (Math.sqrt(bd) > 3000 && r.si >= 0) { for (let i = 0; i < n; i++) { const d = near(i); if (d < bd) { bd = d; best = i; } } } // (lost: a search of the whole line)
  r.si = best;
  // (before the start gate on the first lap: negative, back along its way through)
  if (r.gatesDone === 0) { const g0 = race.track.gates[0], a = gateFrame(g0, q).along; if (a < 0 || best > n * 0.6) return Math.min(0, a); }
  return P[best].s;
}

// ───────── the rivals ─────────
/** A rival's aim this step: how fast it wants to go (m/s), and whether it boosts. */
function rivalPace(race, r, dt, cur) {
  const track = race.track, skillK = 0.8 + 0.2 * clamp(r.skill, 0, 1.1), top = SHIP.vmax * skillK;
  const boosting = r.boostT > 0, care = 0.9 + 0.1 * clamp(r.skill, 0, 1), brake = SHIP.accel * 0.9, reach = (r.v * r.v) / (2 * brake) + 200;
  // (each bend ahead: as fast as it can be taken, and no faster than the ship can brake down to that by the time it gets there)
  let want = boosting ? SHIP.boost : top;
  for (let d = 0; d <= reach; d += 40) { const vb = bendSpeed(lineAt(track, r.s + d).k, boosting) * care; want = Math.min(want, Math.sqrt(vb * vb + 2 * brake * d)); }
  // a boost on a straight, when it's ready (the better pilots more often)
  if (!boosting && r.boostCD <= 0 && race.phase === 'run' && bendAhead(track, r.s, 3600) < 1 / 3000 && hash01(race, r, Math.floor(race.t)) < 0.25 + 0.5 * r.skill) { r.boostT = SHIP.boostS; r.boostCD = SHIP.boostS + SHIP.boostCool; }
  if (r.slowT > 0) want *= 0.55;
  void dt; void cur;
  return want;
}
const hash01 = (race, r, k) => rng(`${race.track.id}:${race.seed}:${r.id}:${k}`)();
/** Where s is between the gates: the gate before and after (by the line's own s), and how far between (0..1). */
export function between(track, s) {
  const L = track.length, u = ((s % L) + L) % L, G = track.gates;
  let a = G[G.length - 1], b = G[0];
  for (let k = 0; k < G.length; k++) if (G[k].s <= u) { a = G[k]; b = G[(k + 1) % G.length]; }
  const sa = a.s, sb = b.s > sa ? b.s : b.s + L, uu = u < sa ? u + L : u;
  return { a, b, f: clamp((uu - sa) / Math.max(1, sb - sa), 0, 1) };
}
/**
 * A rival's offset from the line (m: [side, up]): from its slot in the box to the line by the start gate; on a leg where a stream runs against the line, the better pilots arc up out of it
 * (up to 420 m at the leg's middle, through the gates at its ends).
 */
function rivalOffset(race, r, cur) {
  const track = race.track, ease = clamp((r.s + CLOUD.boxBack) / (CLOUD.boxBack + 250), 0, 1), g0 = track.gates[0], { side } = sideUp(g0.n), c0 = track.pts[g0.i];
  const slot0 = [v3.dot(v3.sub([r.slot.x, r.slot.y, r.slot.z], [c0.x, c0.y, c0.z]), side), r.slot.z - c0.z];
  let lift = 0;
  if (r.skill >= 0.55 && r.s > 0 && cur && v3.dot(cur.v, lineAt(track, r.s).t) < -8) lift = 420 * clamp((r.skill - 0.55) / 0.3, 0, 1) * Math.sin(Math.PI * between(track, r.s).f);
  r.lift = lift;
  return [slot0[0] * (1 - ease) + dodgeOf(race, r), slot0[1] * (1 - ease) + lift];
}
/**
 * A rival's step aside from a strike cell charging near its way (m, along the line's side): the pilots above a rookie's skill see it (the better, the more of them),
 * and step out to clear its reach by 120 m, easing back once it has struck. Deterministic: by the race's clock.
 */
function dodgeOf(race, r) {
  if (race.phase !== 'run' || r.skill < 0.45) return 0;
  let off = 0;
  for (const c of cellsAt(race.track, race.t)) {
    if (c.phase !== 'charge') continue;
    const C = c.cell, ahead = lineAt(race.track, r.s + r.v * (1 - c.k) * CLOUD.strike.warn), dx = ahead.x - C.x, dy = ahead.y - C.y;
    if (Math.hypot(dx, dy) > CLOUD.strike.radius + 60 || ahead.z < C.z0 || ahead.z > C.z1) continue;
    if (hash01(race, r, `dodge:${c.i}:${c.n}`) > 0.35 + 0.7 * r.skill) continue; // (a slower eye now and then)
    const { side } = sideUp(ahead.t), cs = dx * side[0] + dy * side[1], need = CLOUD.strike.radius + 120 - Math.abs(cs);
    off += Math.sign(cs || 1) * Math.max(0, need) * Math.min(1, c.k * 2.2);
  }
  return off;
}
function stepRival(race, r, dt) {
  const track = race.track;
  r.boostT = Math.max(0, r.boostT - dt); r.boostCD = Math.max(0, r.boostCD - dt); r.slowT = Math.max(0, r.slowT - dt);
  const here = lineAt(track, r.s), cur = streamAt(track, [here.x, here.y, here.z], gustAt(race.t, 0)), felt = r.lift > 1 ? streamAt(track, [here.x, here.y, here.z + r.lift], gustAt(race.t, 0)) : cur;
  if (race.phase === 'run' || race.phase === 'done') {
    const want = r.finished != null ? SHIP.vmax * 0.6 : rivalPace(race, r, dt, cur), a = r.boostT > 0 ? SHIP.accel * 4 : SHIP.accel;
    r.v = clamp(r.v + clamp(want - r.v, -a * dt, a * dt), 0, SHIP.boost);
    // (carried by the stream along the line; a climb out of one costs a little way)
    const carry = v3.dot(felt.v, here.t), ds = (r.v + carry) * dt * (r.lift > 50 ? 0.992 : 1);
    r.s += Math.max(0, ds);
  }
  r.off = rivalOffset(race, r, cur);
  const L = lineAt(track, r.s), { side, up } = sideUp(L.t);
  r.prev = r.p;
  r.p = v3.add(v3.add([L.x, L.y, L.z], v3.mul(side, r.off[0])), v3.mul(up, r.off[1]));
  r.fwd = L.t;
}

/** A stand-in pilot on the line (the developer's scripted lap and the tests): a rival of skill `skill` (1: the best line) starting from your slot. Step it with stepGhost. */
export function newGhost(race, skill = 1) { const r = racer('ghost', 'Ghost', false, skill, race.player.slot, null); return r; }
/** Fly the stand-in a step (as a rival flies): its place (p), its way (fwd) and its speed (v, m/s) along the line. */
export function stepGhost(race, g, dt) { const was = g.p; stepRival(race, g, race.phase === 'run' || race.phase === 'done' ? dt : 0); g.vel = dt > 0 ? v3.mul(v3.sub(g.p, was), 1 / dt) : [0, 0, 0]; return g; }

// ───────── the lightning ─────────
/** The strike cells' state at race time t: each { cell, i, phase: 'quiet' | 'charge' | 'stroke', k (0..1 through the charge or stroke), n (its strike count) }. Strikes only once the race runs. */
export function cellsAt(track, t) {
  const S = CLOUD.strike;
  return (track.cells || []).map((c, i) => {
    if (t < 0) return { cell: c, i, phase: 'quiet', k: 0, n: -1 };
    const u = (t - c.phase) / c.period, n = Math.floor(u), into = (u - n) * c.period; // (seconds since its last strike)
    if (n >= 0 && into < S.stroke) return { cell: c, i, phase: 'stroke', k: into / S.stroke, n };
    const toNext = c.period - into;
    if (toNext < S.warn) return { cell: c, i, phase: 'charge', k: 1 - toNext / S.warn, n: n + 1 };
    return { cell: c, i, phase: 'quiet', k: 0, n };
  });
}
/** Whether a point is inside a strike's reach (its column, CLOUD.strike.radius about it, its length and a little more). */
export const inStrike = (c, q) => Math.hypot(q[0] - c.x, q[1] - c.y) < CLOUD.strike.radius && q[2] > c.z0 - 120 && q[2] < c.z1 + 120;

// ───────── a step ─────────
/**
 * Advance the race dt s. me: where your ship is and how fast ({ p: [x, y, z] m, v: [vx, vy, vz] m/s, in the station's frame }). Returns the step's events: 'staged' (the lights are coming),
 * 'count', 'go', 'jumpstart', 'gate', 'missed', 'lap', 'finish', 'charge' (a cell begins to charge: { cell }), 'strike' ({ cell, x, y, z0, z1 }), 'struck' ({ who, penalty }), 'done'.
 */
export function stepCloudRace(race, dt, me) {
  race.events = [];
  const P = race.player, track = race.track, g0 = track.gates[0];
  P.prev = P.p; P.p = me.p.slice(); P.vel = me.v ? me.v.slice() : [0, 0, 0];
  // STAGE: waiting for you to come into the box and hold there; the lights come anyway after SHIP.stage s
  if (race.phase === 'stage') {
    race.stageT += dt;
    const B = track.box, d = Math.hypot(P.p[0] - B.x, P.p[1] - B.y, P.p[2] - B.z), slow = v3.len(P.vel) < 90;
    race.inBox = d < B.r && slow ? race.inBox + dt : 0;
    if (race.inBox > 1.5 || race.stageT > SHIP.stage) { race.phase = 'grid'; race.t = -RACE.countdown; race.events.push({ type: 'staged', inBox: race.inBox > 1.5 }); }
  } else {
    const was = race.t;
    race.t += dt;
    if (race.phase === 'grid') {
      if (Math.floor(was) !== Math.floor(race.t) && race.t < 0) race.events.push({ type: 'count', n: Math.ceil(-race.t) });
      // (over the start gate's plane before GO, near it: a jump start)
      if (!P.jump) { const f = gateFrame(g0, P.p); if (f.along > 0 && f.off < g0.r * 3) { P.jump = true; P.penalty += CLOUD.jumpStart; race.events.push({ type: 'jumpstart', penalty: CLOUD.jumpStart }); } }
      if (race.t >= 0) { race.phase = 'run'; race.events.push({ type: 'go' }); }
    }
  }
  const running = race.phase === 'run' || race.phase === 'done';
  // the rivals
  for (const r of race.racers) if (!r.player) stepRival(race, r, running ? dt : 0);
  // gates: the next one's plane crossed this step, inside its ring
  if (running) {
    for (const r of race.racers) {
      if (r.finished != null || !r.prev) continue;
      const g = nextGate(race, r), a = gateFrame(g, r.prev), b = gateFrame(g, r.p);
      if (a.along < 0 && b.along >= 0 && b.along - a.along < 900) {
        const f = a.along / (a.along - b.along), off = a.off + (b.off - a.off) * f;
        if (off <= g.r + 15 || !r.player) takeGate(race, r, race.t - dt * (1 - f));
        else if (off < g.r * 4) { r.missed++; race.events.push({ type: 'missed', k: g.k, off }); }
      }
    }
    if (!P.jump && P.gatesDone === 0) P.jump = true; // (the start's watch is over at GO)
  }
  // the lightning: a cell's charge begins, it strikes, and who it catches
  if (race.phase === 'run') {
    const now = cellsAt(track, race.t), before = cellsAt(track, race.t - dt);
    now.forEach((c, i) => {
      if (c.phase === 'charge' && before[i].phase !== 'charge') race.events.push({ type: 'charge', cell: i });
      if (c.phase === 'stroke' && before[i].phase !== 'stroke') {
        const C = c.cell;
        race.events.push({ type: 'strike', cell: i, x: C.x, y: C.y, z0: C.z0, z1: C.z1 });
        race.strikes.push({ cell: i, t: race.t });
        for (const r of race.racers) {
          if (r.finished != null || !inStrike(C, r.p)) continue;
          r.strikes++;
          if (r.player) { r.penalty += CLOUD.penalty; race.events.push({ type: 'struck', who: r.id, penalty: CLOUD.penalty }); } else r.slowT = 2.5;
        }
      }
    });
  }
  // the player's place on the line, then the places
  P.s = playerS(race, P);
  rank(race);
  // the winner's in: the rest have RACE.dnfAfter s
  const first = race.finishOrder[0];
  if (first && P.finished == null && race.t - first.finished > RACE.dnfAfter) {
    P.finished = race.t; race.finishOrder.push(P); P.place = race.finishOrder.length;
    race.result = { place: P.place, time: null, dnf: true, racers: race.racers.length, practice: race.practice, track: track.id };
    race.pending = { at: race.t };
  }
  if (race.pending && race.t >= race.pending.at && race.phase !== 'done') { race.phase = 'done'; race.events.push({ type: 'done', result: race.result }); }
  return race.events;
}

// ───────── what the HUD is told ─────────
/** The finish's list: each racer's place, name, time (or, still out, how far it has to go to the line: `behind`, m), and whether it is you. */
export function standingsOf(race) {
  const lead = race.finishOrder[0];
  return race.racers.slice().sort((a, b) => a.place - b.place).map((r) => ({ place: r.place, name: r.player ? 'YOU' : r.name, you: r.player, time: r.finished != null && !(r.player && race.result && race.result.dnf) ? r.finished : null, lead: r.finished != null && lead ? r.finished - lead.finished : null, behind: r.finished == null ? Math.max(0, race.laps * race.track.length - progressOf(race, r)) : null, out: r.player && race.result && race.result.dnf }));
}
/** The purse your place would win now (cr). */
export const purseOf = (race) => (race.practice ? 0 : prizeFor(race.player.place, race.fee, false));
