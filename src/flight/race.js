// A race on a track (src/flight/racetrack.js): the start grid and its countdown, the speeders on it (yours and the
// rivals', each one the same hover craft of src/flight/speeder.js), gates taken in order, laps, who is ahead, the
// split to the best time, the finish, the purse, and the best times kept per track. The rivals drive the racing line
// (src/flight/driver.js) with a skill each, by the tiers of the race's field, and a mild rubber band. Pure: no DOM, no world beyond the track's own ground.
import { newSpeeder, stepSpeeder, settle, SPEEDER } from './speeder.js';
import { craftSpec, isVehicle } from '../vehicles/model.js';
import { TRACK, rngOf, obstaclesNear } from './racetrack.js';
import { BUILT, routePts } from './builttrack.js';
import { BOARD } from '../vehicles/boarding.js';
import { driverOf, drive, bestRoute, planOf, EXPERT } from './driver.js';

export const RACE = {
  countdown: 4.2, // the lights: three red, then go (s before the start)
  park: 3, // the grid sits parked first, canopies and doors open, nobody moving (s)
  board: BOARD.window, // then the craft close up for the race at about real time (s) up to the go, the lights in the last 4.2 s of it; the session holds the race's own clock for `lead` s first (RaceSession and TubeSession: the race itself starts on its 4.2 s count as it always did)
  bump: 4.2, // two speeders closer than this (m) bump
  dnfAfter: 75, // s after the winner, and you're done
  rivals: [3, 5],
  band: { start: 250, span: 700, behind: 0, ahead: 0 }, // the rubber band, OFF (a rival drives its own pace, no speed cheats: it was +3% behind you and -1.2% ahead): from this gap (m) to you, over this much more, how much faster (behind you) or slower (ahead of you) a rival drives, as a share of its speed
  respawnGrace: 1.2, // s of no knocks after a respawn
  finishRun: 7, // s the speeder keeps going after the line before the result is shown
};

/**
 * The AUTOPILOT after the line: when the player crosses it his speeder is handed to the AI driver, which keeps it going (a cool-down lap on a circuit, at AFTER.cruise of the pace the plan holds, with the
 * boost where a jump needs it) among the rivals still running, while the results card and the menus are over the live race. The player takes it back by any steering or throttle (or the brake, the boost, the
 * drift) once the grace has passed and he has let go of the controls at least once (holding the throttle across the line is not a take-back); after that it is his again. It never touches what has
 * been recorded (his time, his place, the result, the splits): only where the speeder goes. A point-to-point run has no more road: the autopilot brakes to a stop at the line, as the speeder always did.
 * race.auto (a developer's driver standing in for the player all along) never gives the controls back; race.afterAI = false is the old way (the speeder is braked to a stop at the line).
 */
export const AFTER = { grace: 1.5, stick: 0.3, throttle: 0.3, cruise: 0.82, skill: 0.78, stop: 0.55 };
/** Whether the player's speeder goes to the autopilot at the line in this race: not where it is turned off (race.afterAI = false) and not for one who did not cross it (the winner's time-out: a DNF). */
export const afterOn = (race) => race.afterAI !== false && !(race.result && race.result.dnf);
/** The hand-over, at the line: the player's speeder is the autopilot's from now (r.after). Returns its state. */
export function handOver(race, r) {
  if (!r.after) { r.after = { mode: 'ai', t: 0, armed: false, drv: null }; race.events.push({ type: 'autopilot', t: race.t }); }
  return r.after;
}
/** Whether a reading of the controls is a take-back: steering or throttle (or the brake, the boost, the drift) beyond a light touch. */
export const takesOver = (i) => !!i && (Math.abs(i.steer || 0) >= AFTER.stick || (i.throttle || 0) >= AFTER.throttle || (i.brake || 0) >= AFTER.throttle || !!i.boost || !!i.drift);
/**
 * The controls of a player who has finished: the autopilot's (drive(A): the state `r.after`, { mode: 'ai' | 'player', t (s since the line), armed }) or his own once he has taken it back. input: his reading.
 * Pushes the race's events 'autopilot' (the hand-over, once) and 'takeback'.
 */
export function afterInput(race, r, input, dt, drive) {
  const A = r.after || handOver(race, r);
  A.t += dt;
  if (A.mode === 'ai' && !race.auto) {
    const active = takesOver(input);
    if (A.t >= AFTER.grace && !active) A.armed = true;
    if (A.armed && active) { A.mode = 'player'; race.events.push({ type: 'takeback', t: race.t }); }
  }
  return A.mode === 'player' ? input : drive(A);
}

/** The names the rivals race under, the same few again and again so a track has its regulars. */
export const RIVALS = ['Vesna Okafor', 'Dov Marsh', 'Kit Sundqvist', 'Mara Quist', 'Teo Ferro', 'Juno Adeyemi', 'Pell Hollis', 'Sana Varela'];

/**
 * The rivals' skill tiers (the driver's skill, 0..1 the expert reference's, a little over for the best: src/flight/driver.js). A tier is a band of skill; each rival has its own number in it.
 * Alone, against the expert reference on the same craft (tools/race-gap.mjs): a rookie is 13 to 21% slower, a pro 6 to 9%, an ace 1 to 2%; and the slips (a rookie goes wide or late into a bend on about two laps in five, an ace on one in forty).
 */
export const TIERS = [{ id: 'rookie', name: 'ROOKIE', s: 0.3, upTo: 0.45 }, { id: 'pro', name: 'PRO', s: 0.6, upTo: 0.78 }, { id: 'ace', name: 'ACE', s: 0.9, upTo: Infinity }];
/** The tier of a skill. */
export const tierOf = (s) => TIERS.find((t) => s < t.upTo);
/** The RACE DIFFICULTY option: it shifts the whole field's skill (the same race, softer or harder rivals). */
export const DIFFICULTY = { easy: { name: 'EASY', shift: -0.25 }, normal: { name: 'NORMAL', shift: 0 }, hard: { name: 'HARD', shift: 0.2 } };
export const DIFFICULTIES = ['easy', 'normal', 'hard'];
export const difficultyOf = (d) => (DIFFICULTY[d] ? d : 'normal');
/** How tough a race's field is by what it costs to enter and where it is held (0..1): a higher fee, tougher rivals; the venue (a hash of its name) moves it a little either way. */
export function ratingFor(fee, venue = '') {
  let h = 0; for (const ch of String(venue)) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return Math.max(0, Math.min(1, (fee - 300) / 1500 + (((h >>> 0) % 1000) / 1000 - 0.5) * 0.16));
}
/** The best rival's skill in a field of a rating at a difficulty: from 0.90 (the cheapest races) to 1.04 (the dearest) on NORMAL, so the best rival is about 2 percent off the expert to level with it's pace; EASY takes 0.25 off, HARD puts 0.2 on (the expert's pace and a little over). */
export const fieldTop = (rating, difficulty = 'normal') => Math.max(0.05, Math.min(1.1, 0.9 + 0.14 * rating + DIFFICULTY[difficultyOf(difficulty)].shift));
/** The skills of a field of n, the best first: each below the one before by a step (0.05 to 0.12, wider in the cheap races and narrower in the dear ones, where the field is a pack of aces). rnd: a generator. */
export function fieldSkills(rating, difficulty, n, rnd) {
  const out = [];
  let s = fieldTop(rating, difficulty);
  for (let i = 0; i < n; i++) { out.push(Math.max(0.02, s)); s -= (0.05 + 0.07 * rnd()) * (1.3 - 0.6 * rating); }
  return out;
}
/** What the race board says about a race's field at a difficulty: { tier (the best rival's), tiers (each rival's), label }. */
export function fieldLabel(fee, venue, difficulty = 'normal', rivals = 4) {
  const rating = ratingFor(fee, venue), top = fieldTop(rating, difficulty), n = Math.max(1, rivals), last = Math.max(0.02, top - (0.085 * (1.3 - 0.6 * rating)) * (n - 1));
  const a = tierOf(top), b = tierOf(last);
  return { rating, top, tier: a, label: a === b ? a.name : `${a.name} TO ${b.name}` };
}

/** A racer: a speeder with a name, a skill and its place in the race. */
function racer(id, name, slot, player, skill, lane, craft = 'placeholder') {
  const c = newSpeeder(slot.x, slot.y, slot.psi, 0, craftSpec(craft));
  return { id, name, player, craft, c, skill, lane, laneT: 0, gatesDone: 0, lap: 0, splits: [], finished: null, last: { x: slot.x, y: slot.y, psi: slot.psi, k: -1 }, hint: 0, missed: 0, stuck: 0, place: 0, bestLap: null, lapStart: 0, boostWish: 0, graceT: 0, respawns: 0, bumps: 0, route: 0, hold: 0, falls: 0, penalty: 0, mistake: null, lapRoute: -1 };
}

/**
 * A new race. opts: { name (the player's), rivals (how many, else 3 to 5 by the seed), laps, practice (no rivals, a time
 * trial), seed, env: { g, air }, fee (what it cost to enter: the tougher the field the more it costs), difficulty ('easy' | 'normal' | 'hard': the RACE DIFFICULTY option),
 * skills (the rivals' own skills, for the tests and the balance tool) }. The speeders are put on the grid, on the ground, still.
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
  race.racers.push(racer('you', opts.name || 'You', slots[playerSlot], true, EXPERT, 0, mine));
  const names = RIVALS.slice().sort(() => 0).slice(0, 8);
  // the field: its rating from the fee and the venue, shifted by the difficulty; the skills best first, dealt to the grid in a seeded order
  const difficulty = difficultyOf(opts.difficulty), rating = opts.rating ?? ratingFor(opts.fee ?? feeFor(track), opts.venue ?? track.id);
  const skills = opts.skills || fieldSkills(rating, difficulty, nRiv, rnd), deal = Array.from({ length: nRiv }, (_, i) => i);
  for (let i = nRiv - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [deal[i], deal[j]] = [deal[j], deal[i]]; }
  race.field = { rating, difficulty, skills: skills.slice(0, nRiv), top: skills.length ? tierOf(Math.max(...skills.slice(0, nRiv))) : null };
  for (let i = 0; i < nRiv; i++) {
    const lane = (rnd() - 0.5) * 10;
    race.racers.push(racer(`r${i}`, names[(i + Math.floor(rnd() * 3)) % names.length], slots[order[i]], false, skills[deal[i]], lane, rivalCraft(i, mine, opts.seed ?? track.id)));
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
 * The craft rival i drives: a mix of the racer, the saucer, the sphere and the four newer hulls (talon, outrigger, eleven, pill; the budget in tubesession.js drops the extra ones to their light model), going round them from a start the seed sets (so any field of three or more has each); the
 * placeholder slab when the player has chosen it (an old-looking field for an old-looking craft).
 */
export function rivalCraft(i, mine, seed = 0) {
  if (!isVehicle(mine)) return 'placeholder';
  const ids = ['hover-racer', 'hover-saucer', 'hover-sphere', 'hover-talon', 'hover-outrigger', 'hover-eleven', 'hover-pill'], first = Math.floor(rngOf(`${seed}:rivals:craft`)() * ids.length) % ids.length;
  return ids[(first + i) % ids.length];
}

/** The world a race is run in: the ground, the pull of gravity, the air, and the obstacles. */
export function envOf(track, o = {}) {
  const env = { ground: track.ground, g: o.g ?? 3.7, air: o.air ?? 0, obstacles: (x, y, r) => obstaclesNear(track, x, y, r) };
  // (a water track: the sea's height at a place and a moment (the speeder asks it at its own clock, t0 + its time), and the sea's handling: src/flight/watertrack.js)
  if (track.water) Object.assign(env, { water: track.water.params, waterH: track.water.h, t0: track.water.t0 });
  // (a built track: the deck, its rails and what lies under its hazards; the speeder rides the surface, flies where there is none, and falls into a hazard: src/flight/speeder.js)
  if (track.built) Object.assign(env, { surface: track.surface, deckAt: track.deckAt, carve: track.carve, baseGround: track.baseGround, hazard: track.hazardKind, downforce: BUILT.jump.downforce });
  return env;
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
  const dNext = gateDist(g, c.x, c.y), dPrev = prev ? Math.hypot(g.x - prev.x, g.y - prev.y) : Math.max(dNext, spacingOf(race));
  const f = clamp01(1 - dNext / Math.max(60, dPrev));
  return r.gatesDone + Math.min(0.97, f);
}
/** The distance from a point to a gate, or to its twin on the fork's other branch if that is nearer. */
export const gateDist = (g, x, y) => (g.alt ? Math.min(Math.hypot(g.x - x, g.y - y), Math.hypot(g.alt.x - x, g.alt.y - y)) : Math.hypot(g.x - x, g.y - y));
const clamp01 = (v) => Math.max(0, Math.min(1, v));
/** The rank of every racer (1 is first), set on each as .place. Finished ones by their time. */
export function rank(race) {
  const P = race.racers.map((r) => ({ r, p: r.finished != null ? 1e6 - r.finished : progress(race, r) }));
  P.sort((a, b) => b.p - a.p);
  P.forEach((q, i) => { q.r.place = i + 1; });
  return race.racers;
}

function takeGate(race, r, k, at, alt = false) {
  r.gatesDone++;
  r.splits.push(at);
  r.last = { x: r.c.x, y: r.c.y, psi: r.c.psi, k, alt };
  if (alt) r.viaAlt = (r.viaAlt || 0) + 1;
  if (r.player && race.track.routes && race.track.routes.length > 1 && race.track.gates[k].alt) race.events.push({ type: 'fork', k, branch: alt ? 1 : 0 });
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
/** Put a racer in the finish order by the time it crossed (interpolated within the step), not the order the step handled it in: two that cross in the same step are placed by their times, and the places (and the player's result) follow. */
function enterFinish(race, r) {
  const o = race.finishOrder; let i = o.length; while (i > 0 && o[i - 1].finished > r.finished) i--;
  o.splice(i, 0, r); o.forEach((x, j) => { x.place = j + 1; });
  const P = race.player; if (P && P !== r && P.finished != null && race.result) { race.result.place = P.place; const e = race.events.find((x) => x.type === 'finish'); if (e) e.place = P.place; }
}
function finish(race, r, at) {
  r.finished = at;
  enterFinish(race, r);
  if (r.player) {
    race.events.push({ type: 'finish', t: race.t, time: at, place: r.place });
    race.pending = { at: race.t + RACE.finishRun };
    if (afterOn(race)) handOver(race, r); // (the line: the speeder is the autopilot's from here)
    race.result = { place: r.place, time: at, bestLap: r.bestLap, racers: race.racers.length, practice: race.practice, track: race.track.id };
  }
}

/**
 * Put a racer back at the last gate it took (or its grid slot), still, on the ground (or the deck: a gate's own height), facing along the line. opts.hold: the seconds it
 * is held there after a fall (the time penalty).
 */
export function respawn(race, r, opts = {}) {
  const L = r.last, c = r.c, env = race.env;
  let x = L.x, y = L.y, psi = L.psi, z = null;
  if (L.k >= 0) {
    const G = race.track.gates[L.k], q = L.alt && G.alt ? G.alt : G;
    x = q.x; y = q.y; psi = q.hd; if (q.deck) z = q.z;
    if (G.alt) r.route = L.alt ? 1 : 0;
  }
  c.x = x; c.y = y; c.psi = psi; c.vx = c.vy = c.vz = 0; c.speed = c.fwd = c.lat = c.slip = 0; c.crash = 0; c.crashed = false; c.bank = c.pitch = 0; c.steer = 0; c.drifting = false; c.hull = Math.max(c.hull, 0.45);
  c.air = false; c.fell = null; c.deckZ = null; c.offT = 99;
  c.z = (z != null ? z : env.surface ? env.surface(x, y, Infinity) : env.ground(x, y)) + (c.hover ?? SPEEDER.hover);
  c.boost = Math.max(c.boost, 0.5);
  r.graceT = RACE.respawnGrace; r.respawns++; r.fallT = null; r.mistake = null; // (a slip is made once)
  if (opts.hold) { r.hold = opts.hold; r.penalty += opts.hold; }
  if (r.player) race.events.push({ type: 'respawn', t: race.t, hold: opts.hold || 0 });
}

/** The autopilot's controls: the line at AFTER.skill and a cool-down's pace; on a run (no more road) it brakes to a stop. */
function afterDrive(race, r, A, dt) {
  if (race.track.kind !== 'circuit') return { steer: 0, throttle: 0, brake: r.c.fwd > 1 ? AFTER.stop : 0, boost: false, drift: false }; // (braked to a stop, and not on into the slow reverse a brake held at a standstill gives)
  const D = A.drv || (A.drv = driverOf(AFTER.skill));
  return drive(race, r, dt, D, { band: race.track.built ? 1 : AFTER.cruise, lane: 0 });
}

// ───────── the rivals ─────────
/** What a rival does with the controls this step: the racing line at its skill (src/flight/driver.js), with the rubber band and any slip. A player passed in (the tests and the balance tool, standing in for a driver) drives as the expert: no band, no slips. */
export function rivalInput(race, r, dt) {
  const D = r.drv && r.drv.s === r.skill ? r.drv : (r.drv = driverOf(r.skill));
  if (r.player && race.track.routes && r.lapRoute !== r.lap) { r.lapRoute = r.lap; r.route = pickRoute(race, r); }
  const T = r.player ? null : trafficOf(race, r, D, dt);
  const lane = r.lane + Math.sin(race.t * 0.13 + r.skill * 9) * D.wander * 0.35 + (T ? T.lane : 0);
  return drive(race, r, dt, D, { band: (r.player ? 1 : bandOf(race, r)) * (T ? T.cap : 1), mistake: r.player ? null : r.mistake, lane });
}

/**
 * The rivals racing each other (a rival's, never the player's own driver): a slower racer in its way is PASSED (the aim moves out to the side with the room by a craft's width and a half, back when it is
 * clear) and with no room it lifts to his speed and does not drive into him; a faster one close behind is DEFENDED against once (the aim moves toward him by up to 4 m, for 2 s at most, then a rest of
 * 3 s: a driver covers a position, he does not weave). On a built raceway the deck's edge is close, so there it only lifts (no sideways moves). No speed it does not have: a cap at most, never a boost.
 * State on r.tr: { lane (m, eased), t (the defense), end }. Returns { lane (m, left +), cap (a factor on the plan's speed) }.
 */
export function trafficOf(race, r, D, dt) {
  const c = r.c, st = r.tr || (r.tr = { lane: 0, t: null, end: -9 }), cf = Math.cos(c.psi), sf = Math.sin(c.psi), free = !race.track.built && race.phase === 'run';
  let block = null, bd = Infinity, chase = null, cd = Infinity;
  for (const o of race.racers) {
    if (o === r || o.finished != null || o.c.air || o.c.fell) continue;
    const dx = o.c.x - c.x, dy = o.c.y - c.y, ahead = dx * cf + dy * sf, left = -dx * sf + dy * cf;
    if (ahead > 2 && ahead < 42 && Math.abs(left) < 9 && (c.fwd - o.c.fwd > 2 || ahead < 16) && ahead < bd) { bd = ahead; block = { o, left, ahead }; }
    if (ahead < -6 && ahead > -30 && Math.abs(left) < 14 && o.c.fwd > c.fwd + 2 && -ahead < cd) { cd = -ahead; chase = { o, left }; }
  }
  let want = 0, cap = 1;
  if (block) {
    if (free) want = (block.left > 0 ? -1 : 1) * (12 - Math.min(5, Math.abs(block.left) * 0.4));
    if (block.ahead < 14 && Math.abs(block.left) < 6) cap = Math.max(0.7, Math.min(1, (block.o.c.fwd + 6) / Math.max(c.fwd, 10)));
  } else if (free && chase && D.s > 0.5) {
    if (st.t == null && race.t - st.end > 3) st.t = race.t;
    if (st.t != null) { if (race.t - st.t < 2) want = Math.sign(chase.left || 1) * Math.min(4, Math.abs(chase.left)); else { st.end = race.t; st.t = null; } }
  } else if (st.t != null) { st.end = race.t; st.t = null; }
  st.lane += (want - st.lane) * (1 - Math.exp(-dt * 1.6));
  return { lane: st.lane, cap };
}

/**
 * The rubber band: a factor on a rival's speed, 1 always now (RACE.band.behind and .ahead are 0: the rivals race at their own pace, no speed cheats; the machinery stays for a developer who wants it,
 * behind you by more than RACE.band.start (m) pressing up to `behind` over a further `span`, a leader of more than that easing up to `ahead`).
 */
export function bandOf(race, r) {
  const B = RACE.band, P = race.player;
  if (!P || P.finished != null) return 1;
  const gap = (progress(race, P) - progress(race, r)) * spacingOf(race);
  return gap > B.start ? 1 + B.behind * Math.min(1, (gap - B.start) / B.span) : gap < -B.start ? 1 - B.ahead * Math.min(1, (-gap - B.start) / B.span) : 1;
}

/**
 * Which way a rival takes a fork this lap (0: the deck, 1: the ground shortcut): the one its craft and skill make quicker (the driver's own time for each way), taken as often as the
 * skill allows (a rookie is as likely to take either), the same for the same seed. A player standing in for the expert takes the quicker way.
 */
export function pickRoute(race, r) {
  const tr = race.track;
  if (!tr.routes || tr.routes.length < 2) return 0;
  const P = r.c.P || SPEEDER, D = r.drv && r.drv.s === r.skill ? r.drv : (r.drv = driverOf(r.skill));
  const best = bestRoute(tr, P, D);
  if (r.player) return best;
  const rr = rngOf(`${tr.id}:${race.seed}:${r.id}:route:${r.lap}`)();
  return rr < 0.5 + 0.5 * D.shortcut ? best : 1 - best;
}

/** How often a rival of a skill slips on a lap (0..1): a rookie on two laps in five, a pro one in five or six, an ace one in forty, the best almost never. */
export const slipChance = (s) => Math.max(0, Math.min(0.6, 0.7 * (1 - Math.max(0, Math.min(1, s))) ** 1.5 + 0.004));

/**
 * The slips a rival makes this lap, or null: each { kind: 'late' (it brakes late into a bend and runs wide), 'wide' (on a deck's open stretch it drifts over the edge), a, b (the points of
 * its line it lasts over), side }. A lap is rolled for in stretches of about 9 km (a long run has several). Seeded by the track, the race, the rival and the lap.
 */
export function slipFor(race, r) {
  const tr = race.track, rr = rngOf(`${tr.id}:${race.seed}:${r.id}:slip:${r.lap}`), out = [], chance = slipChance(r.skill);
  const pts = routePts(tr, r.route), n = pts.length, rolls = Math.max(1, Math.round(tr.length / 9000));
  let L = null;
  for (let q = 0; q < rolls; q++) {
    if (rr() >= chance) continue;
    const lo = Math.floor((n * q) / rolls), hi = Math.floor((n * (q + 1)) / rolls);
    if (tr.built && rr() < 0.3) {
      const open = [];
      for (let i = Math.max(8, lo); i < Math.min(n - 8, hi); i++) if (pts[i].deck && pts[i].kind === 'deck' && !pts[i].rail && !pts[i + 4].rail && pts[i].z - pts[i].g > 8) open.push(i);
      if (open.length) { const a = open[Math.floor(rr() * open.length)]; out.push({ kind: 'wide', a, b: a + 4, side: rr() < 0.5 ? -1 : 1 }); continue; }
    }
    L = L || planOf(tr, r.route, r.c.P || SPEEDER, r.drv || driverOf(r.skill)).line;
    const bends = [];
    for (let i = Math.max(10, lo); i < Math.min(n - 6, hi); i++) if (Math.abs(L[i].k) > 1 / 420 && Math.abs(L[i].k) >= Math.abs(L[i - 1].k) && Math.abs(L[i].k) >= Math.abs(L[i + 1].k) && !pts[i].gap && pts[i].vmin == null) bends.push(i);
    if (bends.length) { const k = bends[Math.floor(rr() * bends.length)]; out.push({ kind: 'late', a: k - 7, b: k, side: 0 }); }
  }
  return out.length ? out : null;
}
/** At the start of a lap: the route a rival takes, and whether it is to slip this lap. */
function newLap(race, r) {
  r.lapRoute = r.lap; r.route = pickRoute(race, r); r.mistake = slipFor(race, r); if (r.mistake) r.slips = (r.slips || 0) + r.mistake.length;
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
    if (Math.floor(was) !== Math.floor(race.t) && race.t < 0) race.events.push({ type: 'count', n: Math.ceil(-race.t) }); // (the count is the lights': the parked grid and the boarding before them are quiet)
    void lights;
  }
  const running = race.phase !== 'grid';
  for (const r of race.racers) {
    const c = r.c, wasX = c.x, wasY = c.y;
    r.graceT = Math.max(0, r.graceT - dt);
    let inp;
    if (!r.player && running && r.lapRoute !== r.lap) newLap(race, r);
    if (r.hold > 0) { r.hold = Math.max(0, r.hold - dt); c.vx = c.vy = 0; }
    if (r.hold > 0) inp = { steer: 0, throttle: 0, brake: 1, boost: false, drift: false };
    else if (!running) inp = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false };
    else if (r.player) inp = r.finished == null ? input : !afterOn(race) ? { steer: 0, throttle: 0, brake: AFTER.stop, boost: false, drift: false } : afterInput(race, r, input, dt, (A) => afterDrive(race, r, A, dt));
    else inp = r.finished != null ? { steer: 0, throttle: 0.35, brake: 0, boost: false, drift: false } : rivalInput(race, r, dt);
    const hull0 = c.hull;
    stepSpeeder(c, inp, dt, race.env);
    if (r.graceT > 0) { c.hull = hull0; c.crash = 0; }
    if (!running) { c.vx = c.vy = 0; }
    if (r.finished == null && running) {
      // the next gate: its plane crossed this step
      const g = nextGate(race, r);
      let took = false, miss = null;
      for (const q of g.alt ? [g, g.alt] : [g]) { // (a fork's gate takes either branch's)
        const a = gateFrame(q, wasX, wasY), b = gateFrame(q, c.x, c.y);
        if (a.along < 0 && b.along >= 0 && Math.abs(a.along - b.along) < 80) {
          const f = a.along / (a.along - b.along), side = a.side + (b.side - a.side) * f, hz = q.deck && q.z != null ? Math.abs(c.z - q.z) : 0;
          if (Math.abs(side) <= (q.hw ?? TRACK.halfWidth) + 2 && hz < 10) { takeGate(race, r, g.k, race.t - dt * (1 - f), q !== g); took = true; break; }
          miss = side;
        }
      }
      if (!took && miss != null && Math.abs(miss) < 140) { r.missed++; if (r.player) race.events.push({ type: 'missed', k: g.k, side: miss }); }
      // a fall (off the deck, into a hazard): a moment to sink, then back at the last gate, held there (the time penalty)
      if (c.fell && r.fallT == null) { r.fallT = 0.9; r.falls++; if (r.player) race.events.push({ type: 'fell', kind: c.fell, hold: BUILT.hold }); }
      if (r.fallT != null) { r.fallT -= dt; if (r.fallT <= 0) respawn(race, r, { hold: BUILT.hold }); }
      // a hard crash: back to the last gate after the crash time
      if (c.crashed && c.crash <= 0 && !c.fell) { c.crashed = false; respawn(race, r); }
      // a rival stuck: put back
      if (!r.player) { r.stuck = c.speed < 6 && r.hold <= 0 ? r.stuck + dt : 0; if (r.stuck > 2.5) { r.stuck = 0; respawn(race, r); } }
    }
    // the player's speeder on the autopilot (or his again) after the line: a fall or a hard crash puts it back at the last gate, as a rival's is (nothing held: the result stands), and on a circuit one that is stuck
    if (r.player && r.finished != null && r.after && afterOn(race) && running) {
      if (c.fell && r.fallT == null) r.fallT = 0.9;
      if (r.fallT != null) { r.fallT -= dt; if (r.fallT <= 0) respawn(race, r); }
      if (c.crashed && c.crash <= 0 && !c.fell) { c.crashed = false; respawn(race, r); }
      if (r.after.mode === 'ai' && race.track.kind === 'circuit') { r.stuck = c.speed < 6 && r.hold <= 0 ? r.stuck + dt : 0; if (r.stuck > 2.5) { r.stuck = 0; respawn(race, r); } }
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
      a.vx *= 0.997; a.vy *= 0.997; b.vx *= 0.997; b.vy *= 0.997; // (a little lost: not so much that two craft nose to tail on one line hold each other at a crawl)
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
/** The seconds a session keeps the grid parked and boarding before the race's own countdown begins (the parked phase and the boarding that does not fit the lights' 4.2 s). */
export const gridLead = () => RACE.park + RACE.board - RACE.countdown;
export const MAX_LAPS = 10;
/** A lap count the player picked, kept to 1..MAX_LAPS (a whole number; 0 or junk is the 1). */
export const clampLaps = (n) => Math.max(1, Math.min(MAX_LAPS, Math.round(Number(n)) || 1));
export function recordBest(profile, race) {
  const r = race.player;
  if (!profile || r.finished == null || (race.result && race.result.dnf)) return { record: false, lapRecord: false };
  profile.raceBest = profile.raceBest || {};
  const id = race.track.id, was = profile.raceBest[id];
  const laps = race.laps || race.track.laps, same = !was || was.laps == null || was.laps === laps, // (a total over another number of laps is not comparable: it replaces the kept one only when it is over the track's own laps)
    record = !was || (same ? r.finished < was.total : laps === race.track.laps), 
    lapRecord = r.bestLap != null && (!was || was.lap == null || r.bestLap < was.lap);
  if (record || lapRecord) profile.raceBest[id] = { total: record ? r.finished : was.total, laps: record ? laps : was.laps, splits: record ? r.splits.slice() : was.splits, lap: lapRecord ? r.bestLap : was.lap, name: race.track.name };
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
