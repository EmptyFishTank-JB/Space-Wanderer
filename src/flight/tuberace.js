// A TUBE time trial: the craft alone on a tube track (tubetrack.js, tubephys.js): the start lights, the ring gates taken in order, laps, a fall put back at the last ring, the
// power-ups, the finish and the best time. It has the shape of race.js's race (phase, t, racers, player, laps, total, result, events) so the racing HUD, the haptics, the race mission
// (best times, the career) and the pilot's side read it as they read any race; there are no rivals in tubes in this stage (README "Tube racing", TODO).
// Pure: no DOM.
import { newTubeCraft, stepTube, putOn, powerupsOf, stepPowerups, TUBEP } from './tubephys.js';
import { craftSpec, isVehicle } from '../vehicles/model.js';
import { RACE } from './race.js';

/** The unwrapped arc length (m) of the grid slot: behind the start gate (a few meters before it, negative when the gate is at the line's origin, as a file's is), never a lap ahead of it. */
export const startTotal = (track) => { const L = track.tube.L, g0 = track.gates[0].s; let d = (((g0 - track.start.s) % L) + L) % L; if (d > L / 2) d -= L; return g0 - d; };

/** A new time trial on a tube track. opts: { name, craft (a vehicles/model.js id), laps, env: { g } }. The craft is on its grid slot (the first of the track's eight), hovering, still; the lights not yet on. */
export function newTubeRace(track, opts = {}) {
  const tube = track.tube, craft = isVehicle(opts.craft) ? opts.craft : 'placeholder';
  const c = newTubeCraft(tube, track.start.s, track.start.theta, craftSpec(craft));
  c.hull = 1;
  const env = { tube, g: opts.env && opts.env.g != null ? opts.env.g : 3.7, air: 0, ground: track.ground };
  const race = {
    track, tube, laps: opts.laps || track.laps, phase: 'grid', t: -RACE.countdown, racers: [], env, practice: true, finishOrder: [], pending: null, events: [], seed: opts.seed ?? 0, result: null, total: 0,
    power: (track.pickups || powerupsOf(tube, opts.seed)).map((p) => ({ ...p, back: 0 })), tubeRace: true, field: null,
  };
  race.total = track.gates.length * race.laps + 1;
  const p = { id: 'you', name: opts.name || 'You', player: true, craft, c, skill: 1, lane: 0, gatesDone: 0, lap: 0, splits: [], finished: null, last: { s: track.start.s, k: -1 }, place: 1, bestLap: null, lapStart: 0, graceT: 0, respawns: 0, falls: 0, hold: 0, penalty: 0, fallT: null, missed: 0, bumps: 0 };
  race.racers.push(p); race.player = p;
  c.sTotal = startTotal(track);
  // (it sits on its grid slot, hovering: the skids' lift-off comes with the skids)
  return race;
}

/** The absolute arc length (m, along the unwrapped line) of the n-th gate taken (n from 0: the start gate, then the rest, lap after lap). */
export const gateS = (race, n) => { const G = race.track.gates, k = n % G.length; return G[k].s + Math.floor(n / G.length) * race.tube.L; };

/** Back to the last ring (or the start): still on the wall at theta 0. opts.hold: seconds held there (a fall's penalty). */
export function respawnTube(race, opts = {}) {
  const r = race.player, c = r.c, s = r.last.k >= 0 ? gateS(race, r.gatesDone - 1) : race.track.start.s;
  putOn(c, race.tube, s, r.last.k >= 0 ? 0 : race.track.start.theta); c.sTotal = r.last.k >= 0 ? s : startTotal(race.track);
  r.graceT = RACE.respawnGrace; r.respawns++; r.fallT = null;
  if (opts.hold) { r.hold = opts.hold; r.penalty += opts.hold; }
  race.events.push({ type: 'respawn', t: race.t, hold: opts.hold || 0 });
}

const takeGate = (race, r, k, at) => {
  r.gatesDone++; r.splits.push(at); r.last = { s: race.track.gates[k].s, k };
  race.events.push({ type: 'gate', t: race.t, k, n: r.gatesDone, speed: r.c.speed });
  if (k === 0 && r.gatesDone > 1) {
    r.lap++;
    const lapT = at - r.lapStart; r.lapStart = at;
    if (r.bestLap == null || lapT < r.bestLap) r.bestLap = lapT;
    race.events.push({ type: 'lap', t: race.t, lap: r.lap, time: lapT });
  }
  if (r.gatesDone >= race.total) {
    r.finished = at; race.finishOrder.push(r); r.place = 1;
    race.events.push({ type: 'finish', t: race.t, time: at, place: 1 });
    race.pending = { at: race.t + RACE.finishRun };
    race.result = { place: 1, time: at, bestLap: r.bestLap, racers: 1, practice: true, track: race.track.id };
  }
};

/** Advance the race dt seconds on the player's input ({ steer, throttle, brake, boost, drift }); returns the step's events (count, go, gate, lap, finish, knock, land, air, fell, respawn, power, done). */
export function stepTubeRace(race, dt, input) {
  race.events = [];
  const was = race.t, r = race.player, c = r.c, tube = race.tube;
  race.t += dt;
  if (race.phase === 'grid' && race.t >= 0) { race.phase = 'run'; race.events.push({ type: 'go' }); }
  if (race.phase === 'grid' && Math.floor(was) !== Math.floor(race.t) && race.t < 0) race.events.push({ type: 'count', n: Math.ceil(-race.t) });
  const running = race.phase !== 'grid';
  r.graceT = Math.max(0, r.graceT - dt);
  let inp;
  if (r.hold > 0) { r.hold = Math.max(0, r.hold - dt); c.v = 0; c.u = 0; inp = { steer: 0, throttle: 0, brake: 1, boost: false, drift: false }; }
  else if (!running) inp = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false };
  else if (r.finished != null) inp = { steer: 0, throttle: 0, brake: c.v > 2 ? 0.55 : 0, boost: false, drift: false }; // (braked to a stop, not backed up: the skids come down when it has stopped)
  else inp = input;
  const hull0 = c.hull, sWas = c.sTotal;
  const ev = stepTube(c, inp, dt, race.env);
  if (r.graceT > 0) { c.hull = hull0; c.crash = 0; }
  if (!running || r.hold > 0) { c.v = 0; c.u = 0; }
  for (const e of ev) if (e.type === 'knock' || e.type === 'land' || e.type === 'air') race.events.push(e);
  if (running && r.finished == null) {
    // the next ring: its place along the line passed this step
    const n = r.gatesDone, k = n % race.track.gates.length, S = gateS(race, n);
    if (sWas < S && c.sTotal >= S) takeGate(race, r, k, race.t - dt * (c.sTotal - S) / Math.max(1e-6, c.sTotal - sWas));
    // power-ups
    for (const e of stepPowerups(race.power, c, dt)) race.events.push(e);
    // a fall: a moment to sink, then back at the last ring, held there
    if (c.fell && r.fallT == null) { r.fallT = TUBEP.fallDelay; r.falls++; race.events.push({ type: 'fell', kind: c.fell, hold: TUBEP.hold }); }
    if (r.fallT != null) { r.fallT -= dt; if (r.fallT <= 0) respawnTube(race, { hold: TUBEP.hold }); }
  } else if (running) for (const p of race.power) p.back = Math.max(0, p.back - dt);
  if (race.pending && race.t >= race.pending.at && race.phase !== 'done') { race.phase = 'done'; race.events.push({ type: 'done', result: race.result }); }
  return race.events;
}

/** A simple driver for the developer page ("Driver on"): full throttle, back to the floor line, the boost when it is full and the way is straight. */
export function tubeDriver(race) {
  const c = race.player.c, q = race.tube.tubeAt(c.s), want = q.span.open ? 0 : 0;
  const err = want - c.th, bend = Math.hypot(q.curvature[0], q.curvature[1], q.curvature[2]);
  return { steer: Math.max(-1, Math.min(1, err * 2.6 - c.u * 0.03)), throttle: 1, brake: 0, boost: c.boost > 0.55 && bend < 1 / 500, drift: false };
}
