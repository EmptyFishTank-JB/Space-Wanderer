// A TUBE race: the craft on a tube track (tubetrack.js, tubephys.js) on the start lights, the ring gates taken in order, laps, a fall put back at the last ring, the power-ups, the finish and the
// best time. Alone it is the time trial of stage 1; with RIVALS it is a race of up to eight on the track's eight grid slots: the rivals are drivers (tubedriver.js: the racing line, the skill tiers
// and the RACE DIFFICULTY of the ground races, the rubber band) steering the same physics as the player, they take the power-ups, bump one another (tubepack.js), fall and are put back
// by the same rules (a rival that falls three times is out), and finish. It has the shape of race.js's race (phase, t, racers, player, laps, total, result, events) so the racing HUD, the
// haptics, the race mission (best times, the career, the license points) and the pilot's side read it as they read any race.
// Pure: no DOM.
import { newTubeCraft, stepTube, putOn, powerupsOf, tickPowerups, takePowerups, takePowerupsFor, powerStanding, powerGrant, POWER, TUBEP } from './tubephys.js';
import { craftSpec, isVehicle } from '../vehicles/model.js';
import { RACE, RIVALS, rivalCraft, ratingFor, fieldTop, difficultyOf, tierOf, feeFor, AFTER, afterInput, afterOn, handOver } from './race.js';
import { rngOf } from './racetrack.js';
import { tubeInput } from './tubedriver.js';
import { markPack, packContacts } from './tubepack.js';

/** The tube race's own rules. */
export const TUBERACE = {
  rivals: [5, 7], // how many rivals a race has when the board does not say (the grid has eight places)
  dnfFalls: 3, // falls after which a rival is out of the race (the player is not: he can keep trying until the winner's time-out)
  maxStep: 1 / 50, // s: the longest step the race takes at once (a longer frame is run as several)
  fee: 1.25, // a tube race's entry against a ground race's of the same length: the field is quicker
};

/** The unwrapped arc length (m) of the grid slot at line position s: behind the start gate (a few meters before it, negative when the gate is at the line's origin, as a file's is), never a lap ahead of it. */
export const slotTotal = (track, s) => { const L = track.tube.L, g0 = track.gates[0].s; let d = (((g0 - s) % L) + L) % L; if (d > L / 2) d -= L; return g0 - d; };
/** The unwrapped arc length (m) of the player's grid slot (the track's start). */
export const startTotal = (track) => slotTotal(track, track.start.s);

/** The entry fee of a tube race on a track (cr): the ground model's, by length, a little dearer. */
export const tubeFee = (track) => Math.round((feeFor(track) * TUBERACE.fee) / 10) * 10;

/** The skills of a field of n rivals, the best first: as race.js's ground field (the best from the fee and the venue, shifted by the difficulty) but with smaller steps, so that the eighth is not the first's hopeless back marker (eight racers on one grid). */
export function tubeField(rating, difficulty, n, rnd) {
  const out = [];
  let s = fieldTop(rating, difficulty);
  for (let i = 0; i < n; i++) { out.push(Math.max(0.06, s)); s -= (0.045 + 0.05 * rnd()) * (1.3 - 0.6 * rating); }
  return out;
}

/** A racer: a craft on a grid slot with a name, a skill and its place in the race. */
function racer(track, id, name, player, craft, slotIx, skill) {
  const slot = track.grid[slotIx];
  const c = newTubeCraft(track.tube, slot.s, slot.th, craftSpec(craft));
  c.hull = 1; c.sTotal = slotTotal(track, slot.s);
  return { id, name, player, craft, c, skill, slot, slotIx, gatesDone: 0, lap: 0, splits: [], finished: null, last: { s: slot.s, k: -1, th: slot.th }, place: 0, bestLap: null, lapStart: 0, graceT: 0, respawns: 0, falls: 0, hold: 0, penalty: 0, fallT: null, missed: 0, bumps: 0, stuck: 0, out: false, dnf: false, powers: 0, ai: null, p0: null };
}

/**
 * A new race on a tube track. opts: { name, craft (a vehicles/model.js id), laps, env: { g }, seed, rivals (0 or none: the time trial, alone; else up to 7: the board says how many, TUBERACE.rivals), practice (a time trial whatever the rivals), difficulty ('easy' | 'normal' | 'hard': the
 * RACE DIFFICULTY option), fee (what the entry cost: the tougher the field, the more it costs), venue, skills (the rivals' own, for the tests and the balance tool) }. The craft are on the grid, hovering
 * on their skids' place, still; the lights not yet on.
 */
export function newTubeRace(track, opts = {}) {
  const tube = track.tube, mine = isVehicle(opts.craft) ? opts.craft : 'placeholder';
  const rnd = rngOf(`${track.id}:${opts.seed ?? 0}:tgrid`), slots = track.grid;
  const nRiv = opts.rivals != null && opts.rivals !== '' && !opts.practice ? clampInt(opts.rivals, 0, slots.length - 1) : 0;
  const env = { tube, g: opts.env && opts.env.g != null ? opts.env.g : 3.7, air: 0, ground: track.ground };
  const practice = nRiv === 0;
  const race = {
    track, tube, laps: opts.laps || track.laps, phase: 'grid', t: -RACE.countdown, racers: [], env, practice, finishOrder: [], pending: null, events: [], seed: opts.seed ?? 0, result: null, total: 0,
    power: (track.pickups || powerupsOf(tube, opts.seed)).map((p) => ({ ...p, back: 0 })), tubeRace: true, field: null,
  };
  race.total = track.gates.length * race.laps + 1;
  const playerSlot = practice ? 0 : Math.min(nRiv, 3), free = slots.map((_, i) => i).filter((i) => i !== playerSlot);
  const you = racer(track, 'you', opts.name || 'You', true, mine, playerSlot, 1);
  race.racers.push(you); race.player = you;
  // the field: its rating from the fee and the venue, shifted by the difficulty; the skills best first, dealt to the grid in a seeded order
  const difficulty = difficultyOf(opts.difficulty), rating = opts.rating ?? ratingFor(opts.fee ?? tubeFee(track), opts.venue ?? track.id);
  const skills = opts.skills || tubeField(rating, difficulty, nRiv, rnd), deal = Array.from({ length: nRiv }, (_, i) => i);
  for (let i = nRiv - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [deal[i], deal[j]] = [deal[j], deal[i]]; }
  race.field = { rating, difficulty, skills: skills.slice(0, nRiv), top: nRiv ? tierOf(Math.max(...skills.slice(0, nRiv))) : null };
  for (let i = 0; i < nRiv; i++) race.racers.push(racer(track, `r${i}`, RIVALS[(i + Math.floor(rnd() * 3)) % RIVALS.length], false, rivalCraft(i, mine, opts.seed ?? track.id), free[i], skills[deal[i]]));
  const seen = new Set();
  race.racers.forEach((r, i) => { if (!r.player) { let n = r.name, k = 0; while (seen.has(n)) n = RIVALS[(i + ++k) % RIVALS.length]; r.name = n; seen.add(n); } });
  rank(race);
  return race;
}
const clampInt = (v, a, b) => Math.max(a, Math.min(b, Math.floor(Number(v) || 0)));

/** The absolute arc length (m, along the unwrapped line) of the n-th gate taken (n from 0: the start gate, then the rest, lap after lap). */
export const gateS = (race, n) => { const G = race.track.gates, k = n % G.length; return G[k].s + Math.floor(n / G.length) * race.tube.L; };

/** The rank of every racer (1 is first), set on each as .place: those home by their time, then those still racing by how far they have got, those out last. */
export function rank(race) {
  const key = (r) => (r.finished != null ? 1e9 - r.finished : r.out ? -1e9 + r.c.sTotal : r.c.sTotal) - r.slotIx * 1e-6; // (on the grid, side by side: the slots' order)
  const P = race.racers.map((r) => ({ r, p: key(r) }));
  P.sort((a, b) => b.p - a.p);
  P.forEach((q, i) => { q.r.place = i + 1; });
  return race.racers;
}

/** Back to the last ring (or the grid slot): still on the wall at theta 0. opts.hold: seconds held there (a fall's penalty); opts.r: the racer (the player's by default). */
export function respawnTube(race, opts = {}) {
  const r = opts.r || race.player, c = r.c, back = r.last.k >= 0, s = back ? gateS(race, r.gatesDone - 1) : r.slot.s;
  putOn(c, race.tube, s, back ? 0 : r.slot.th); c.sTotal = back ? s : slotTotal(race.track, r.slot.s);
  r.graceT = RACE.respawnGrace; r.respawns++; r.fallT = null;
  if (opts.hold) { r.hold = opts.hold; r.penalty += opts.hold; }
  if (r.ai) { r.ai.s0 = c.sTotal - 400; r.ai.pass = null; r.ai.cmd = 0; }
  if (r.player) race.events.push({ type: 'respawn', t: race.t, hold: opts.hold || 0 });
}

const takeGate = (race, r, k, at) => {
  r.gatesDone++; r.splits.push(at); r.last = { s: race.track.gates[k].s, k, th: 0 };
  if (r.player) race.events.push({ type: 'gate', t: race.t, k, n: r.gatesDone, speed: r.c.speed });
  if (k === 0 && r.gatesDone > 1) {
    r.lap++;
    const lapT = at - r.lapStart; r.lapStart = at;
    if (r.bestLap == null || lapT < r.bestLap) r.bestLap = lapT;
    if (r.player) race.events.push({ type: 'lap', t: race.t, lap: r.lap, time: lapT });
  }
  if (r.gatesDone >= race.total) finish(race, r, at);
};
/** Put a racer in the finish order by the time it crossed (interpolated within the step), not the order the step handled it in: two that cross in the same step are placed by their times, and the places (and the player's result) follow. */
function enterFinish(race, r) {
  const o = race.finishOrder; let i = o.length; while (i > 0 && o[i - 1].finished > r.finished) i--;
  o.splice(i, 0, r); o.forEach((x, j) => { x.place = j + 1; });
  const P = race.player; if (P && P !== r && P.finished != null && race.result) { race.result.place = P.place; const e = race.events.find((x) => x.type === 'finish'); if (e) e.place = P.place; }
}
function finish(race, r, at) {
  r.finished = at; enterFinish(race, r);
  if (r.player) {
    race.events.push({ type: 'finish', t: race.t, time: at, place: r.place });
    race.pending = { at: race.t + RACE.finishRun };
    if (afterOn(race)) handOver(race, r); // (the line: the craft is the autopilot's from here, race.js AFTER)
    race.result = { place: r.place, time: at, bestLap: r.bestLap, racers: race.racers.length, practice: race.practice, track: race.track.id };
  }
}

/** What a pickup gives a racer now (tubephys.js powerGrant on his standing), shaken a little by a draw seeded by the race, the racer, the pickup and how many he has taken: the same race gives the same. */
export function grantFor(race, r, p) {
  const st = powerStanding(race.racers, r), jit = rngOf(`${race.track.id}:${race.seed}:${r.id}:${p.id}:${r.powers}:pw`)() * 2 - 1;
  return powerGrant(p.kind, st, jit);
}

/** Advance the race dt seconds on the player's input ({ steer, throttle, brake, boost, drift }); returns the step's events (count, go, gate, lap, finish, knock, land, air, fell, respawn, power, bump, done). */
export function stepTubeRace(race, dt, input) {
  race.events = [];
  // (a slow frame is run as several short steps (a driver's hands and the contacts are made for 50 to 60 a second): the same race at any frame rate, within a little)
  const n = Math.max(1, Math.ceil(dt / TUBERACE.maxStep - 1e-9)), h = dt / n;
  for (let k = 0; k < n; k++) tick(race, h, input);
  return race.events;
}
function tick(race, dt, input) {
  const was = race.t;
  race.t += dt;
  if (race.phase === 'grid' && race.t >= 0) { race.phase = 'run'; race.events.push({ type: 'go' }); }
  if (race.phase === 'grid' && Math.floor(was) !== Math.floor(race.t) && race.t < 0) race.events.push({ type: 'count', n: Math.ceil(-race.t) });
  const running = race.phase !== 'grid';
  markPack(race);
  for (const r of race.racers) {
    if (r.out) continue;
    const c = r.c, tube = race.tube;
    r.graceT = Math.max(0, r.graceT - dt);
    let inp;
    if (r.hold > 0) { r.hold = Math.max(0, r.hold - dt); c.v = 0; c.u = 0; inp = { steer: 0, throttle: 0, brake: 1, boost: false, drift: false }; }
    else if (!running) inp = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false };
    else if (r.finished != null) inp = r.player && afterOn(race) ? afterInput(race, r, input, dt, (A) => afterDrive(race, r, A, dt)) : { steer: 0, throttle: 0, brake: c.v > 2 ? 0.55 : 0, boost: false, drift: false }; // (a rival braked to a stop, not backed up: the skids come down when it has stopped; the player's speeder on the autopilot, tuberace.js afterDrive)
    else inp = r.player ? input : tubeInput(race, r, dt);
    const hull0 = c.hull, sWas = c.sTotal;
    const ev = stepTube(c, inp, dt, race.env);
    if (r.graceT > 0) { c.hull = hull0; c.crash = 0; }
    if (!running || r.hold > 0) { c.v = 0; c.u = 0; }
    if (r.player) for (const e of ev) if (e.type === 'knock' || e.type === 'land' || e.type === 'air') race.events.push(e);
    if (running && r.finished == null) {
      // the next ring: its place along the line passed this step
      const n = r.gatesDone, k = n % race.track.gates.length, S = gateS(race, n);
      if (sWas < S && c.sTotal >= S) takeGate(race, r, k, race.t - dt * (c.sTotal - S) / Math.max(1e-6, c.sTotal - sWas));
      // a fall: a moment to sink, then back at the last ring, held there (a rival's third fall is the end of his race)
      if (c.fell && r.fallT == null) {
        r.fallT = TUBEP.fallDelay; r.falls++;
        if (r.player) race.events.push({ type: 'fell', kind: c.fell, hold: TUBEP.hold });
      }
      if (r.fallT != null) {
        r.fallT -= dt;
        if (r.fallT <= 0) {
          if (!r.player && r.falls >= TUBERACE.dnfFalls) { r.out = true; r.dnf = true; race.events.push({ type: 'out', id: r.id, name: r.name }); }
          else respawnTube(race, { hold: TUBEP.hold, r });
        }
      }
      // a rival stuck: put back (no penalty)
      if (!r.player && !r.out) { r.stuck = c.speed < 6 && r.hold <= 0 && !c.air ? r.stuck + dt : 0; if (r.stuck > 2.5) { r.stuck = 0; respawnTube(race, { r }); } }
    }
    // the player's craft on the autopilot (or his again) after the line: a fall puts it back at the last ring, nothing held (the result stands), and one that is stuck is put back
    if (running && r.player && r.finished != null && r.after && afterOn(race)) {
      if (c.fell && r.fallT == null) r.fallT = TUBEP.fallDelay;
      if (r.fallT != null) { r.fallT -= dt; if (r.fallT <= 0) respawnTube(race, { r }); }
      if (r.after.mode === 'ai') { r.stuck = c.speed < 6 && r.hold <= 0 && !c.air && !c.fell ? r.stuck + dt : 0; if (r.stuck > 2.5) { r.stuck = 0; respawnTube(race, { r }); } }
    }
  }
  // the power-ups: they come back on a clock. In a race with rivals each racer takes them for itself (one racer's taking is gone only for him) and what they give goes by his place and gap
  // (tubephys.js powerGrant: the leader a refill, those behind an overcharge, the stronger the farther back); the time trial is as it was (the first craft within reach takes the shared one)
  if (running) {
    tickPowerups(race.power, dt);
    for (const r of race.racers) {
      if (r.out) continue;
      const evs = race.practice ? takePowerups(race.power, r.c) : takePowerupsFor(race.power, r, (p) => grantFor(race, r, p));
      for (const e of evs) { r.powers++; if (e.tier === 'catchup' || e.tier === 'weak') r.catchups = (r.catchups || 0) + 1; if (e.kind === 'over') (race.overs || (race.overs = [])).push({ id: r.id, place: e.place ?? r.place }); if (r.player) race.events.push(e); else race.events.push({ ...e, by: r.id, quiet: true }); }
    }
  }
  // racers bump one another
  if (race.racers.length > 1) for (const e of packContacts(race)) { if (e.a === race.player.id || e.b === race.player.id) race.events.push(e); }
  rank(race);
  // the winner's done: the rest have so long, then they're counted by where they were
  const first = race.finishOrder[0], P = race.player;
  if (first && P.finished == null && first.finished != null && race.t - first.finished > RACE.dnfAfter) {
    P.finished = race.t; race.finishOrder.push(P); P.place = race.finishOrder.length;
    race.result = { place: P.place, time: null, dnf: true, racers: race.racers.length, practice: race.practice, track: race.track.id };
    race.pending = { at: race.t };
  }
  if (race.pending && race.t >= race.pending.at && race.phase !== 'done') { race.phase = 'done'; race.events.push({ type: 'done', result: race.result }); }
}

/**
 * The autopilot's controls after the line (race.js AFTER): the tube driver of the rivals (tubedriver.js: the racing line, the other racers kept clear of) at a cool-down's pace, no boost.
 * The state A is the player's r.after.
 */
function afterDrive(race, r, A, dt) {
  const c = r.c, fresh = !r.ai;
  const inp = tubeInput(race, r, dt);
  if (fresh && r.ai) r.ai.s0 = c.sTotal - 400; // (no grid lane to leave: it has been racing)
  const cruise = c.P.top * AFTER.cruise;
  if (c.speed > cruise) { inp.throttle = 0; inp.brake = Math.max(inp.brake, c.speed > cruise * 1.15 ? 0.35 : 0.1); }
  inp.boost = false;
  void A;
  return inp;
}

/** A simple driver for the developer page ("Driver on") and the tests: full throttle, back to the floor line, the boost when it is full and the way is straight. (The rivals' is tubedriver.js.) */
export function tubeDriver(race) {
  const c = race.player.c, q = race.tube.tubeAt(c.s), want = q.span.open ? 0 : 0;
  const err = want - c.th, bend = Math.hypot(q.curvature[0], q.curvature[1], q.curvature[2]);
  return { steer: Math.max(-1, Math.min(1, err * 2.6 - c.u * 0.03)), throttle: 1, brake: 0, boost: c.boost > 0.55 && bend < 1 / 500, drift: false };
}
