// Continuum's jump between star systems (owner, 2026-12-21: no loading screen, the jump is a live trip from the cockpit),
// as state. The contract (claude_review/Space-Wanderer_Codex_Continuum-Travel-State-Contract_2026-12-21.md, adopted in
// docs/DECISIONS.md):
//
//   - ONE LIVE SYSTEM. `session.systemId`, `session.scene.sys.id` and `session.jump.fromSystemId` name the same system the
//     whole way through the trip. The destination is staged in `session.destination` (its system, scene, sky and the
//     arrival plan), read-only, never a second live system and never saved.
//   - THE DESTINATION PREPARED DURING THE JUMP. destinationJob is a generator (getSystem, systemScene, the sky as a job:
//     render/sky.js skyJob, the arrival plan); jumpTick runs it for a budget a frame (CONTINUUM.budgetMs, as world-prep's),
//     then gives the rest of the budget to the destination's worlds (world-prep.js prepTick on the staged scene). Nothing
//     is finished synchronously on the arrival frame.
//   - AN ATOMIC SWITCH. planArrival builds an immutable plan from the staged destination (nothing mutated, so a failure
//     leaves the source as it was); commitArrival applies it in one step, guarded by the jump's token, so a second call is
//     a no-op (one jump counted, one visit, one Beetle left behind).
//   - NO SAVES MID-JUMP. A save asked for during the trip writes the pre-jump state (packed at the tunnel's start: the
//     ship at its departure point, its fuel as it was, the jump target still set); after the switch it writes the arrived
//     state. Which one depends only on whether the switch has happened: deterministic.
//   - INTERRUPTION AND ABORT. A frame's step is clamped (a tab coming back can't skip phases or arrive before the
//     destination is ready). A destination not ready when the trip nears its end holds the tunnel (phase 'waiting'); a
//     preparation that throws is retried, then marked failed. The trip can be aborted before its midpoint, while waiting,
//     or once failed: the ship drops back where it entered, the fuel spent (CONTINUUM.refundOnAbort, the owner's call).
//
// Pure apart from the clock (jumpTick's budget): no DOM, no card. src/ui/pilot.js runs it; src/flight/gpu-jump.js and its
// drawer show it.
import { systemScene, advance, v3 } from './world3d.js';
import { ortho, HYPER_S } from './craft.js';
import { getSystem, sysDir } from '../space/system.js';
import { skyJob } from '../render/sky.js';
import { prepTick } from './world-prep.js';
import { loseRover } from './rover-parked.js';

export const JUMP_V = 1;
/**
 * The knobs (owner decisions with defaults: docs/continuum/README.md):
 * tunnelS    the trip's length at full speed (s): craft.js HYPER_S, 10 s, after the 6 s charge;
 * budgetMs   the destination's preparation a frame (ms), as world-prep's;
 * holdU      how far the trip goes (0..1) before it waits for a destination that isn't ready;
 * departS    the system left fades out over this (s) as the trip begins;
 * arriveS    the new system fades in over this (s) after the switch (and the old one back in after an abort);
 * abortBefore the share of the trip before which it can be aborted (any time while waiting or failed);
 * refundOnAbort whether an aborted jump gives back its fuel (default: no, the drive burned it);
 * turnFrom   the trip's share from which the ship turns to the attitude it arrives in;
 * maxDt      a frame's step at most (s);
 * retries    how many times a failed preparation is started again before it's marked failed;
 * worldTicks how many frames at most the destination's worlds are warmed before arrival (past it they go on after).
 */
export const CONTINUUM = { tunnelS: HYPER_S, budgetMs: 1.5, holdU: 0.9, departS: 1.3, arriveS: 1.6, abortBefore: 0.5, refundOnAbort: false, turnFrom: 0.6, maxDt: 0.1, retries: 3, worldTicks: 240 };
/** Kilometers in a light-year (the galaxy's positions are in ly, a system's in km). */
export const KM_PER_LY = 9.4607304725808e12;

const clockMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const clone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The trip's distance covered (0..1) at its progress u (0..1): a smootherstep, so it leaves and arrives at rest. */
export const travelK = (u) => { const t = Math.min(1, Math.max(0, u)); return t * t * t * (t * (t * 6 - 15) + 10); };
/** Its rate (dk/du), 0 at both ends, 1.875 at the middle. */
export const travelRate = (u) => { const t = Math.min(1, Math.max(0, u)); return 30 * t * t * (1 - t) * (1 - t); };

/** A direction from a system's frame back into the galaxy's (sys.frame takes the galaxy's into the system's; this is its transpose). */
export function toGalaxy(sys, d) {
  const F = sys && sys.frame;
  if (!F) return d.slice();
  if (F.length === 9) return [F[0] * d[0] + F[3] * d[1] + F[6] * d[2], F[1] * d[0] + F[4] * d[1] + F[7] * d[2], F[2] * d[0] + F[5] * d[1] + F[8] * d[2]];
  return [F[0][0] * d[0] + F[1][0] * d[1] + F[2][0] * d[2], F[0][1] * d[0] + F[1][1] * d[1] + F[2][1] * d[2], F[0][2] * d[0] + F[1][2] * d[1] + F[2][2] * d[2]];
}
/** A direction from the galaxy's frame into a system's. */
export const toSystem = (sys, d) => sysDir(sys, d);

/**
 * Where a jump drops the ship out, near a system's star on the side `back` points to (the way it came, in the system's
 * frame): six radii and 200,000 km out, a little above the plane, in gravitational cruise, turned to fly in. As plain data
 * (the fields set on the ship), so a plan can carry it without touching the ship.
 */
export function arrivalPlacement(scene, back) {
  const R = scene.star.R;
  const P = v3.add(v3.mul(back, R * 6 + 2e5), [0, 0, R * 0.4]);
  const look = v3.norm(v3.add(v3.norm(v3.mul(P, -1)), v3.mul(v3.norm(v3.cross([0, 0, 1], P)), 0.45)));
  const o = ortho(look, [0, 0, 1]);
  return { fr: { kind: 'star' }, p: P, f: o.f, r: o.r, u: o.u, mode: 'gravity', sc: 30, throttle: 0.3, v: [0, 0, 0], dock: null, dockBase: null, atBase: null, dockSpire: null, spireId: null, atSpire: null }; // (no clearance carried to another system)
}

let tokens = 0;
/**
 * The trip begins (the ship has just gone into the tunnel). o: { toSystemId, from (the source system: its id and pos),
 * to ({ id, pos } of the destination star), pre (the pre-jump save: packSession's, with the ship as it was before the charge
 * ended), fromMode, preFuel, fuelCost, seed, startOff (the ship's place from its star, ly in the galaxy's frame), elapsed
 * (a trip resumed from an old save: how far in it already was, s) }. Sets session.jump and session.destination; returns the jump.
 */
export function beginJump(session, o) {
  if (session.jump) return session.jump;
  const sh = session.ship;
  const J = {
    v: JUMP_V, token: `j${++tokens}:${o.toSystemId}`, fromSystemId: session.systemId, toSystemId: o.toSystemId,
    phase: 'tunnel', elapsed: 0, u: 0, duration: CONTINUUM.tunnelS, seed: session.seed,
    destinationStatus: 'preparing', errorCode: null, tries: 0, waited: 0, committed: false,
    from: o.from.pos.slice(), to: o.to.pos.slice(), toName: o.to.name || o.toSystemId, toCls: o.to.cls || null,
    pre: o.pre || null, fromMode: o.fromMode || 'gravity', preFuel: o.preFuel ?? (sh && sh.fuel), fuelCost: o.fuelCost || 0,
    startOff: o.startOff || [0, 0, 0], att0: sh ? { f: sh.f.slice(), u: sh.u.slice() } : null, turnFrom0: null, worldTicks: 0,
  };
  if (o.elapsed > 0) { J.elapsed = Math.min(o.elapsed, J.duration * CONTINUUM.holdU); J.u = J.elapsed / J.duration; }
  session.jump = J;
  session.destination = { systemId: o.toSystemId, sys: null, scene: null, sky: null, plan: null, job: null, stats: { slices: 0, worst: 0, ms: 0, ticks: 0 } };
  return J;
}

/**
 * The destination made ready, a slice at a time: its system, its scene, its sky (a job of its own), then the plan of where
 * the ship drops out. ctx: { space, mt (the mission time the scene is built at) }. Yields between steps; fills `dest`.
 */
export function* destinationJob(session, dest, ctx) {
  const J = session.jump, seed = session.seed;
  dest.sys = getSystem(seed, J.toSystemId, ctx.space);
  if (!dest.sys) throw Object.assign(new Error(`no system ${J.toSystemId}`), { code: 'no-system' });
  yield 'system';
  dest.scene = systemScene(seed, J.toSystemId, ctx.space, ctx.mt);
  yield 'scene';
  dest.sky = yield* skyJob(seed, dest.sys, ctx.space);
  yield 'sky';
  const back = sysDir(dest.sys, v3.norm(v3.sub(J.from, dest.sys.pos))); // (from the galaxy's frame into the system's own: Sol's ecliptic)
  const ship = arrivalPlacement(dest.scene, back);
  // the camera's end in the galaxy's frame: the star's place plus the drop-out point (ly), so the star ahead at the trip's
  // end is in exactly the direction the scene draws it from there
  const endOff = toGalaxy(dest.sys, ship.p).map((v) => v / KM_PER_LY);
  dest.plan = Object.freeze({ token: J.token, systemId: J.toSystemId, ship: Object.freeze(ship), target: dest.scene.station ? 'station' : 'star', endOff });
  return 'ready';
}

/** The destination's job, made (again) for a try. */
function startJob(session, ctx) {
  const d = session.destination;
  d.sys = null; d.scene = null; d.sky = null; d.plan = null;
  d.job = (ctx.job || destinationJob)(session, d, ctx);
}

/**
 * A frame of the trip. dt (s, clamped to CONTINUUM.maxDt); ctx: { space, budgetMs, clock (ms, for the tests), job (a stand-in
 * for destinationJob, the tests' slow preparation), worlds (false: no world warming) }. Runs the destination's preparation for
 * the budget, then its worlds' for what's left; moves the trip on (held at holdU while the destination isn't ready); turns the
 * ship toward its arrival attitude near the end. Returns { phase, u, k, ready, arrive (the switch is due), prepMs }.
 */
export function jumpTick(session, dt, ctx = {}) {
  const J = session.jump, d = session.destination;
  if (!J || !d) return null;
  const clock = ctx.clock || clockMs, budget = ctx.budgetMs ?? CONTINUUM.budgetMs, step = Math.min(Math.max(0, dt), CONTINUUM.maxDt);
  const t0 = clock();
  if (J.destinationStatus === 'preparing') {
    if (!d.job) startJob(session, { ...ctx, mt: ctx.mt ?? (session.mt0 || 0) + (session.t || 0) });
    try {
      while (clock() - t0 < budget) {
        const s0 = clock(), r = d.job.next(), took = clock() - s0;
        d.stats.slices++;
        if (took > d.stats.worst) { d.stats.worst = took; d.stats.worstAt = `${d.stats.at || 'start'}>${r.value || ''}`; } // (the slowest slice, and between which steps: the report)
        d.stats.at = r.value || d.stats.at;
        if (r.done) { J.destinationStatus = 'ready'; J.turnFrom0 = Math.max(CONTINUUM.turnFrom, J.u); d.job = null; break; }
      }
    } catch (e) {
      J.tries++; J.errorCode = (e && e.code) || 'prep-failed'; d.job = null;
      if (J.tries >= CONTINUUM.retries) J.destinationStatus = 'failed';
    }
  }
  // the destination's worlds warmed with what's left of the budget (their ground and maps, nearest the drop-out point first)
  if (J.destinationStatus === 'ready' && ctx.worlds !== false && J.worldTicks < CONTINUUM.worldTicks) {
    const left = budget - (clock() - t0);
    if (left > 0.1) { const r = prepTick(d.scene, d.plan.ship.p, step, { targetId: d.plan.target, budgetMs: left }); J.worldTicks = r.pending ? J.worldTicks + 1 : CONTINUUM.worldTicks; }
  }
  const prepMs = clock() - t0;
  d.stats.ms += prepMs; d.stats.ticks++;
  (d.stats.tickMs || (d.stats.tickMs = [])).push(+prepMs.toFixed(2)); if (d.stats.tickMs.length > 600) d.stats.tickMs.shift(); // (each frame's preparation time, the last 600: the report's distribution)
  // the trip moves on; near its end it waits for a destination that isn't ready (progress held, never skipped)
  const ready = J.destinationStatus === 'ready';
  J.elapsed += step;
  const next = Math.min(1, J.u + step / J.duration);
  if (!ready && next > CONTINUUM.holdU) { J.u = Math.max(J.u, CONTINUUM.holdU); J.phase = 'waiting'; J.waited += step; }
  else { J.u = next; J.phase = 'tunnel'; }
  // near the end the ship turns, from the attitude it went in with to the one it drops out in (the same direction in the
  // galaxy, seen from either system's frame), so the switch moves nothing on the screen
  if (ready && J.att0 && session.ship) {
    const w = smooth(J.turnFrom0 ?? CONTINUUM.turnFrom, 1, J.u);
    const A1 = arrivalAttitudeIn(session.scene.sys, d.sys, d.plan.ship);
    const nl = (a, b) => v3.norm(v3.add(v3.mul(a, 1 - w), v3.mul(b, w)));
    const o = ortho(nl(J.att0.f, A1.f), nl(J.att0.u, A1.u));
    session.ship.f = o.f; session.ship.r = o.r; session.ship.u = o.u;
  }
  return { phase: J.phase, u: J.u, k: travelK(J.u), ready, arrive: ready && J.u >= 1, prepMs };
}
/** The arrival attitude (the plan's, in the destination's frame) seen from the source system's frame. */
export function arrivalAttitudeIn(srcSys, dstSys, place) {
  const tr = (d) => toSystem(srcSys, toGalaxy(dstSys, d));
  return { f: tr(place.f), u: tr(place.u) };
}

/**
 * The arrival, as a plan: everything the switch will set, worked out from the staged destination with nothing changed.
 * Throws (the source left as it is) where the destination isn't ready or isn't this jump's.
 */
export function planArrival(session) {
  const J = session.jump, d = session.destination;
  if (!J || !d) throw Object.assign(new Error('no jump under way'), { code: 'no-jump' });
  if (J.destinationStatus !== 'ready' || !d.plan || !d.scene || !d.sky) throw Object.assign(new Error('the destination is not ready'), { code: 'not-ready' });
  if (d.systemId !== J.toSystemId || d.plan.token !== J.token || d.scene.sys.id !== J.toSystemId) throw Object.assign(new Error('the staged destination is not this jump\'s'), { code: 'stale' });
  if (J.toSystemId === session.systemId) throw Object.assign(new Error('the destination is the system you are in'), { code: 'same-system' });
  return Object.freeze({ token: J.token, systemId: J.toSystemId, scene: d.scene, sky: d.sky, ship: d.plan.ship, target: d.plan.target, endOff: d.plan.endOff, fromSys: session.scene.sys, k: travelK(J.u) });
}

/**
 * The switch: the plan applied in one step, at the tick's boundary. The ship placed and the session's system-local state
 * replaced together, the jump and the staging cleared, the career's jumps and visits counted, and a Beetle still parked in the
 * system left behind lost (rover-parked.js loseRover: docs/DECISIONS.md). Idempotent: a plan whose token isn't the jump's (a
 * second call, a stale plan) does nothing and returns null. Returns { systemId, lostOn (the world the Beetle was left on, or null) }.
 */
export function commitArrival(session, profile, plan) {
  const J = session.jump;
  if (!J || J.committed || !plan || plan.token !== J.token) return null;
  const sh = session.ship, scene = plan.scene;
  scene.t = session.t;
  scene.wlead = session.wlead || 0; // (the weather clock goes on through a jump)
  advance(scene, (session.mt0 || 0) + (session.t || 0));
  J.committed = true;
  const lostOn = session.rover ? loseRover(session, profile) : null; // (named on the world it was parked on: before the scene is the new system's)
  Object.assign(sh, clone(plan.ship), { jumpTo: null, flash: 0.7, shake: 0.5, hyperT: 0 });
  Object.assign(session, {
    scene, sky: plan.sky, systemId: plan.systemId, traffic: [], phases: {}, at: null, inside: false, target: plan.target, fighters: [], beams: [], diverted: new Set(), calm: 0, scT: 0, interdict: null, policeAt: null,
    jump: null, destination: null,
    arrival: { t: 0, kind: 'arrive', from: J.from, to: J.to, endOff: plan.endOff, startOff: J.startOff, k: 1, fromSys: plan.fromSys, toName: J.toName, toCls: J.toCls }, // (the presentation's: the new system fading in, src/flight/gpu-jump.js)
  });
  if (profile) { profile.jumps = (profile.jumps || 0) + 1; (profile.visited || (profile.visited = {}))[plan.systemId] = 1; }
  return { systemId: plan.systemId, lostOn };
}

/** Whether the trip can be aborted now, and if not why: before its midpoint, while waiting for the destination, or once it failed. */
export function abortWhy(session) {
  const J = session.jump;
  if (!J) return 'No jump under way';
  if (J.committed) return 'Already out of the tunnel';
  if (J.u < CONTINUUM.abortBefore || J.phase === 'waiting' || J.destinationStatus === 'failed') return null;
  return 'Past the midpoint: the jump is committed';
}
/**
 * The trip aborted: the ship drops back where it entered the tunnel, in the source system (still the live one), as it was before
 * the charge ended but for the fuel (spent unless CONTINUUM.refundOnAbort), the jump target still set. The staging is let go.
 * Returns true if aborted.
 */
export function abortJump(session) {
  if (abortWhy(session)) return false;
  const J = session.jump, sh = session.ship, k = travelK(J.u);
  if (J.pre && J.pre.ship) {
    const { spec, ...keep } = J.pre.ship; // eslint-disable-line no-unused-vars
    Object.assign(sh, clone(keep));
  } else { sh.mode = J.fromMode; sh.hyperT = 0; }
  sh.fuel = CONTINUUM.refundOnAbort ? J.preFuel : Math.max(0, (J.preFuel ?? sh.fuel) - J.fuelCost);
  sh.v = [0, 0, 0]; sh.flash = 0.6; sh.shake = 0.4;
  session.jump = null; session.destination = null;
  session.arrival = { t: 0, kind: 'abort', from: J.from, to: J.to, startOff: J.startOff, endOff: [0, 0, 0], k, fromSys: session.scene.sys, toName: J.toName, toCls: J.toCls };
  return true;
}

/**
 * What a save writes while a jump is under way: the pre-jump state, the same however far in (extra: the save's own fields,
 * savedAt, laid over it). Null with no jump (the caller packs the live session as ever).
 */
export function jumpSave(session, extra = {}) {
  const J = session && session.jump;
  if (!J || !J.pre) return null;
  return { ...clone(J.pre), ...clone(extra) };
}
/** The fuel the career should keep while a jump is under way (the pre-jump tank), else the ship's. */
export const fuelForSave = (session) => (session.jump && session.jump.pre && session.jump.pre.ship ? session.jump.pre.ship.fuel : session.ship.fuel);

/**
 * The invariant every phase keeps: one live system, the scene its, and a jump (if any) from it. Returns a list of what's broken
 * (empty when all holds): the tests' check after each tick.
 */
export function invariantProblems(session) {
  const out = [];
  if (!session.scene || session.scene.sys.id !== session.systemId) out.push('the scene is not the live system\'s');
  const J = session.jump;
  if (J && J.fromSystemId !== session.systemId) out.push('the jump is not from the live system');
  if (J && session.destination && session.destination.systemId !== J.toSystemId) out.push('the staging is not the jump\'s destination');
  if (!J && session.destination) out.push('a staged destination with no jump');
  return out;
}

/**
 * The presentation's numbers for a frame: the trip's k, the camera's way in the galaxy, how much of the live scene shows
 * (sceneK: 1 the scene, 0 only the jump's sky), its speed for the streaks. From session.jump while it's under way, then from
 * session.arrival through the fade after the switch (or an abort). Null when neither.
 */
export function jumpView(session) {
  const J = session.jump, A = session.arrival;
  if (J) {
    const d = session.destination, plan = d && d.plan;
    return { phase: J.phase, u: J.u, k: travelK(J.u), rate: travelRate(J.u) / J.duration, sceneK: 1 - smooth(0, CONTINUUM.departS, J.elapsed), from: J.from, to: J.to, startOff: J.startOff, endOff: plan ? plan.endOff : [0, 0, 0], waiting: J.phase === 'waiting', toName: J.toName, toCls: J.toCls, sys: session.scene.sys, toSys: d && d.sys, ready: J.destinationStatus === 'ready', fromSys: session.scene.sys };
  }
  if (A && A.t < CONTINUUM.arriveS) {
    const w = smooth(0, CONTINUUM.arriveS, A.t);
    const k = A.kind === 'abort' ? A.k * (1 - w) : 1;
    return { phase: A.kind, u: k, k, rate: 0, sceneK: w, from: A.from, to: A.to, startOff: A.startOff, endOff: A.endOff, waiting: false, toName: A.toName, toCls: A.toCls, sys: session.scene.sys, fromSys: A.fromSys, toSys: A.kind === 'abort' ? null : session.scene.sys, ready: true };
  }
  return null;
}
/** The fade after the switch (or the abort) moves on; cleared once done. */
export function arrivalTick(session, dt) {
  const A = session.arrival;
  if (!A) return;
  A.t += Math.min(Math.max(0, dt), CONTINUUM.maxDt);
  if (A.t >= CONTINUUM.arriveS) session.arrival = null;
}

/** The destination prepared whole, now (the developer's direct jumps and an old save resumed into a system: never a frame of the game's own jump). */
export function stageNow(session, ctx) {
  const d = session.destination;
  startJob(session, { ...ctx, mt: ctx.mt ?? (session.mt0 || 0) + (session.t || 0) });
  let r = d.job.next();
  while (!r.done) r = d.job.next();
  d.job = null;
  session.jump.destinationStatus = 'ready';
  session.jump.turnFrom0 = Math.max(CONTINUUM.turnFrom, session.jump.u);
  return d;
}
