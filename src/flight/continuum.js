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
import { systemScene, advance, v3, rotate } from './world3d.js';
import { ortho, HYPER_S, dirToWorld, netStarHeat, C_KMS } from './craft.js';
import { getSystem, sysDir, KM_PER_LS } from '../space/system.js';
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
 * maxDt      a frame's step at most (s);
 * retries    how many times a failed preparation is started again before it's marked failed;
 * worldTicks how many frames at most the destination's worlds are warmed before arrival (past it they go on after).
 */
/** The throttle a flown jump arrives at (the owner, 2026-12-24: 30%, as before; the keyboard's sprung W returns to it when let go). */
export const ARRIVE_THROTTLE = 0.3;
export const CONTINUUM = { tunnelS: HYPER_S, budgetMs: 1.5, holdU: 0.9, departS: 1.3, arriveS: 1.6, abortBefore: 0.5, refundOnAbort: false, maxDt: 0.1, retries: 3, worldTicks: 240 };
/** Kilometers in a light-year (the galaxy's positions are in ly, a system's in km). */
export const KM_PER_LY = 9.4607304725808e12;

/**
 * The trip's turbulence (the owner, 2026-12-23: jitter and turbulence in the camera's view; the ship arrives in the attitude the
 * trip leaves it in, no turn). It moves the ship's own attitude (and so the cockpit's and the chase camera's view), not the
 * picture. Three layers, all smooth noise (no white jitter), all a pure function of the trip's time and progress and the jump's
 * seed, so a frame's rate changes nothing and a trip flown again is the same trip:
 *   drift    a slow wander off the line the ship went in on, settling where it ends: `drift` degrees off the nose (a seeded
 *            share between its two ends, in a seeded direction) and `roll` degrees about it, with `wander` degrees of noise on the
 *            way (zero at both ends); it moves as the trip's distance does (travelK), so it starts and settles at rest;
 *   buffet   the shaking, `buffet` degrees (pitch, yaw) and `buffetRoll` (roll) at full speed, octaves `hz` weighted `w`, scaled
 *            by the trip's speed (travelRate: nothing at either end, strongest in the middle);
 *   shake    the chase camera's place shaken by shares of its distance to the ship, at `shakeHz`, scaled the same way.
 */
export const TURB = { drift: [3, 9], roll: [3, 10], wander: 2.5, wanderRoll: 4, wanderHz: 2.2, buffet: 0.9, buffetRoll: 1.4, hz: [0.31, 0.83, 2.1, 5.3], w: [1, 0.6, 0.35, 0.18], shake: [0.02, 0.016, 0.01], shakeHz: [0.9, 2.7, 7.1], shakeW: [1, 0.5, 0.25] };
const RAD = Math.PI / 180;
/** A 32-bit hash (integers in, integers out). */
const hash32 = (a) => { a |= 0; a = Math.imul(a ^ (a >>> 16), 0x7feb352d); a = Math.imul(a ^ (a >>> 15), 0x846ca68b); return (a ^ (a >>> 16)) >>> 0; };
/** A string's seed (FNV-1a). */
const strSeed = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const lattice = (seed, i) => (hash32(seed ^ Math.imul(i | 0, 0x9e3779b1)) / 4294967296) * 2 - 1;
const h01 = (seed, k) => hash32(seed + Math.imul(k, 0x632be5ab)) / 4294967296;
/** Smooth 1D value noise in -1..1 (quintic between seeded lattice values: its slope and curve continuous). */
export function vnoise(seed, x) {
  const i = Math.floor(x), t = x - i, s = t * t * t * (t * (t * 6 - 15) + 10);
  return lattice(seed, i) * (1 - s) + lattice(seed, i + 1) * s;
}
/** Octaves of it at hz (cycles a second) weighted w, the sum back in -1..1. */
function octaves(seed, t, hz, w) {
  let s = 0, n = 0;
  for (let i = 0; i < hz.length; i++) { s += w[i] * vnoise(seed + i * 7919, t * hz[i] + h01(seed, 50 + i) * 100); n += w[i]; }
  return s / n;
}
/** The seed of a jump's turbulence: from the galaxy's seed, the two systems and the tank it went in with (a jump flown again from the same save is the same trip). */
export const turbSeedOf = (seed, fromId, toId, preFuel) => strSeed(`${seed}|${fromId}>${toId}|${Math.round((preFuel || 0) * 1e6)}`);
/**
 * The turbulence at the trip's time e (s) and progress u: { yaw, pitch, roll } (radians, about the attitude the ship went in with: yaw
 * toward its right, pitch toward its up, roll about its nose), shake: [right, up, back] (shares of the chase camera's distance),
 * env (the buffeting's strength, 0..1). Pure: the same numbers for the same (seed, e, u), whatever the frames between.
 */
export function turbulence(seed, e, u) {
  const K = travelK(u), env = travelRate(u) / 1.875, T = TURB;
  // the drift's end: a seeded share of the range off the nose in a seeded direction, and a seeded roll either way
  const off = (T.drift[0] + (T.drift[1] - T.drift[0]) * h01(seed, 1)) * RAD, dir = h01(seed, 2) * Math.PI * 2;
  const rollEnd = (T.roll[0] + (T.roll[1] - T.roll[0]) * h01(seed, 3)) * RAD * (h01(seed, 4) < 0.5 ? -1 : 1);
  // the wander on the way: a noise bridge, zero at both ends (the noise's own ends taken off along K)
  const br = (s, amp) => { const x = T.wanderHz * K; return amp * (vnoise(s, x) - vnoise(s, 0) - K * (vnoise(s, T.wanderHz) - vnoise(s, 0))); };
  const yaw = off * Math.cos(dir) * K + br(seed + 11, T.wander * RAD), pitch = off * Math.sin(dir) * K + br(seed + 12, T.wander * RAD), roll = rollEnd * K + br(seed + 13, T.wanderRoll * RAD);
  const b = (s, amp) => amp * env * octaves(s, e, T.hz, T.w);
  const sh = (s, amp) => amp * env * octaves(s, e, T.shakeHz, T.shakeW);
  return {
    yaw: yaw + b(seed + 21, T.buffet * RAD), pitch: pitch + b(seed + 22, T.buffet * RAD), roll: roll + b(seed + 23, T.buffetRoll * RAD),
    shake: [sh(seed + 31, T.shake[0]), sh(seed + 32, T.shake[1]), sh(seed + 33, T.shake[2])], env,
  };
}
/** An attitude ({ f, u }) turned by turbulence's angles about its own axes: yaw about its up, then pitch about its right, then roll about its nose. Returns { f, r, u }. */
export function turnedBy(att, T) {
  const o = ortho(att.f, att.u);
  const f1 = rotate(o.f, o.u, -T.yaw), r1 = rotate(o.r, o.u, -T.yaw);
  const f2 = rotate(f1, r1, T.pitch), u2 = rotate(o.u, r1, T.pitch);
  return ortho(f2, rotate(u2, f2, T.roll));
}
/** The turbulence of the jump under way now (null with none): turbulence at the trip's time and progress, less what it was where a resumed trip began. */
export function jumpTurbulence(J) {
  if (!J) return null;
  const T = turbulence(J.turbSeed, J.elapsed, J.u), z = J.turb0;
  if (z) { T.yaw -= z.yaw; T.pitch -= z.pitch; T.roll -= z.roll; }
  return T;
}
/**
 * The chase camera shaken (the turbulence's third layer): cam { p, f, r, u } moved by the shake's shares of its distance to the
 * ship's place `at`, along its own axes. The cockpit's camera is left as it is (the rotation is the whole of it there). Returns a new
 * camera, or cam itself with no jump under way.
 */
export function jumpShakeCam(session, cam, at) {
  const T = session && session.jump ? jumpTurbulence(session.jump) : null;
  if (!T || !cam || !at) return cam;
  const d = v3.len(v3.sub(cam.p, at)), s = T.shake;
  return { ...cam, p: v3.add(cam.p, v3.add(v3.add(v3.mul(cam.r, s[0] * d), v3.mul(cam.u, s[1] * d)), v3.mul(cam.f, -s[2] * d))) };
}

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

/** The Sun's radius (km, IAU 2015 nominal). */
export const R_SUN_KM = 695700;
/**
 * How far out a jump drops the ship (the owner, 2026-12-26: "for truly large stars like Betelgeuse, arrive and you have this massive
 * star in your face"; docs/DECISIONS.md). In the star's radii:
 *   small      a star up to `smallSun` of the Sun's radii: six radii and 200,000 km, as always (`radii`, `km`);
 *   giants     closer in radii the bigger the star: from the small stars' number at smallSun eased (smoothstep of log radius) to
 *              `bigRadii` at `bigSun` and past it (Betelgeuse 764 R☉: 1.7 radii, its disc 72 degrees across, the default lens's width);
 *   heat       never where the star would heat the ship sooner than `coolS` seconds flying straight at it at ARRIVE_THROTTLE (the
 *              star's heat by its surface temperature: craft.js starHeatIn), so a hot star (Rigel, a white dwarf, the hottest
 *              neutron stars) is arrived at farther out, whatever its size;
 *   floor      never inside `minRadii` (outside the star, its push and its emergency drop at 1.3 radii);
 *   worlds     a giant's never past `worldK` of its innermost world's orbit (the drop between the star and its worlds), the heat's
 *              and the floor's limits kept.
 * Deterministic: a function of the star (radius, surface temperature) and its worlds' orbits.
 */
export const ARRIVE = { radii: 6, km: 2e5, smallSun: 2, bigSun: 764, bigRadii: 1.7, minRadii: 1.45, coolS: 15, worldK: 0.5 };
/** The arrival's distance in radii by size alone (ARRIVE's small and giant rules), for a star of radiusKm. */
export function arrivalRadii(radiusKm) {
  const A = ARRIVE, small = A.radii + A.km / radiusKm, rs = radiusKm / R_SUN_KM;
  if (rs <= A.smallSun) return small;
  const n2 = A.radii + A.km / (A.smallSun * R_SUN_KM), t = Math.min(1, Math.log(rs / A.smallSun) / Math.log(A.bigSun / A.smallSun)), e = t * t * (3 - 2 * t);
  return n2 + (A.bigRadii - n2) * e;
}
/**
 * The seconds a ship dropped at n radii of a star has, flying straight at it at ARRIVE_THROTTLE in gravitational cruise (craft.js's
 * speed: from 30 km/s, rising at most e^0.75 a second to the throttle's share of a quarter of its height), before the star heats
 * it (craft.js netStarHeat > 0) or it reaches the emergency drop; Infinity past `cap` seconds. star: { R (km), b: { tempK } }.
 */
export function coolSeconds(star, n, cap = 60) {
  const R = star.R, dt = 1 / 30;
  let alt = (n - 1) * R, sc = 30, t = 0;
  while (t < cap) {
    const d = alt / R + 1;
    if (netStarHeat(star, d) > 0) return t;
    if (alt < 0.3 * R) return Infinity; // (the emergency drop came first, cool: the drop is radius's)
    const lim = Math.max(Math.min(30, Math.max(0.6, alt / 5)), Math.min(2001 * C_KMS, alt / 4)), goal = Math.max(Math.min(30, Math.max(0.6, alt / 5)), ARRIVE_THROTTLE * lim);
    sc = Math.exp(Math.log(sc) + Math.max(-1.6 * dt, Math.min(0.75 * dt, Math.log(goal) - Math.log(sc))));
    alt -= sc * dt; t += dt;
  }
  return Infinity;
}
/** The nearest (radii) a ship can drop at a star and have ARRIVE.coolS seconds before it heats, flying straight in (coolSeconds). */
export function heatSafeRadii(star) {
  if (coolSeconds(star, ARRIVE.minRadii) >= ARRIVE.coolS) return ARRIVE.minRadii;
  let lo = ARRIVE.minRadii, hi = 4;
  while (coolSeconds(star, hi) < ARRIVE.coolS) { lo = hi; hi *= 2; if (hi > 1e7) return hi; }
  for (let k = 0; k < 40; k++) { const m = Math.sqrt(lo * hi); if (coolSeconds(star, m) >= ARRIVE.coolS) hi = m; else lo = m; }
  return hi;
}
/**
 * The arrival's distance from a scene's star (km): ARRIVE's rules (size, heat, floor, worlds). A star of up to 2 of the Sun's radii
 * no hotter than its heat allows is at six radii and 200,000 km exactly, as before.
 */
export function arrivalDistance(scene) {
  const S = scene.star, R = S.R, A = ARRIVE;
  let n = arrivalRadii(R);
  const safe = Math.max(A.minRadii, heatSafeRadii(S));
  if (R / R_SUN_KM > A.smallSun) {
    const top = ((scene.sys && scene.sys.bodies) || []).filter((b) => b.parent === 'star' && b.a > 0);
    if (top.length) n = Math.min(n, (A.worldK * Math.min(...top.map((b) => b.a)) * KM_PER_LS) / R);
  }
  return Math.max(n, safe) * R;
}

/**
 * Where a jump drops the ship out, near a system's star on the side `back` points to (the way it came, in the system's
 * frame): arrivalDistance out (six radii and 200,000 km for a star like the Sun; a giant closer in radii, a hot star farther out:
 * ARRIVE), a little above the plane (0.4 radii, kept inside a tenth of the distance), in gravitational cruise, turned to fly in. As plain data
 * (the fields set on the ship), so a plan can carry it without touching the ship. A jump's own switch (commitArrival) keeps
 * the place but not the attitude: the ship arrives turned the way the trip left it (the owner, 2026-12-23: no turn on arrival),
 * at rest (throttle 0). The attitude and throttle here are the developer's direct placement's (pilot.js placeArrival, and a direct
 * switch: commitArrival's o.placed).
 */
export function arrivalPlacement(scene, back) {
  const R = scene.star.R, D = arrivalDistance(scene);
  const P = v3.add(v3.mul(back, D), [0, 0, Math.min(R * 0.4, D * 0.1)]); // (a star like the Sun: six radii and 200,000 km, 0.4 radii up, as always)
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
    startOff: o.startOff || [0, 0, 0], att0: sh ? { f: sh.f.slice(), u: sh.u.slice() } : null, worldTicks: 0,
    turbSeed: o.turbSeed ?? turbSeedOf(session.seed, session.systemId, o.toSystemId, o.preFuel ?? (sh && sh.fuel)), turb0: null, // (the trip's turbulence: TURB)
  };
  if (o.elapsed > 0) { J.elapsed = Math.min(o.elapsed, J.duration * CONTINUUM.holdU); J.u = J.elapsed / J.duration; J.turb0 = turbulence(J.turbSeed, J.elapsed, J.u); } // (an old save's trip resumed: the turbulence from where it is, no jolt)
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
 * the budget, then its worlds' for what's left; moves the trip on (held at holdU while the destination isn't ready); sets the
 * ship's attitude: the one it went in with, turned by the trip's turbulence (jumpTurbulence). Returns { phase, u, k, ready, arrive (the switch is due), prepMs }.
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
        if (r.done) { J.destinationStatus = 'ready'; d.job = null; break; }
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
  // the ship's attitude: the one it went in with, turned by the trip's turbulence (a pure function of the trip's time and progress:
  // no frame's rate in it). It ends where the drift settles, the buffeting gone with the speed; the switch keeps it as it is (no turn)
  if (J.att0 && session.ship) {
    const o = turnedBy(J.att0, jumpTurbulence(J));
    session.ship.f = o.f; session.ship.r = o.r; session.ship.u = o.u;
  }
  return { phase: J.phase, u: J.u, k: travelK(J.u), ready, arrive: ready && J.u >= 1, prepMs };
}
/** An attitude in the destination's frame (the plan's) seen from the source system's frame. */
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
 * o.placed: the developer's direct switch (pilot's arrive with no plan: ?system=, the dev tools; no trip was flown or shown). Then the
 * plan's placement applies whole (arrivalPlacement: turned to fly in, at its cruise throttle), as before the 2026-12-23 follow-up: there
 * is no trip's attitude to carry through, and the throttle-0 arrival (from an arbitrary attitude a set throttle could fly the ship at
 * the star) is a flown trip's. Without it the place came with the trip's attitude and throttle 0, and the keyboard's sprung W (back
 * to the set throttle when let go) left a placed start crawling at gravitational cruise's floor (the golden run's drop step, 2026-12-24).
 */
export function commitArrival(session, profile, plan, o = {}) {
  const J = session.jump;
  if (!J || J.committed || !plan || plan.token !== J.token) return null;
  const sh = session.ship, scene = plan.scene;
  scene.t = session.t;
  scene.wlead = session.wlead || 0; // (the weather clock goes on through a jump)
  advance(scene, (session.mt0 || 0) + (session.t || 0));
  J.committed = true;
  const lostOn = session.rover ? loseRover(session, profile) : null; // (named on the world it was parked on: before the scene is the new system's)
  // the attitude carried through as it is (the owner, 2026-12-23: no turn on arrival): the same directions in the galaxy, now in the new
  // system's frame, so the star lands on the screen wherever the trip's drift left it; the ship at the arrival throttle (ARRIVE_THROTTLE)
  const carry = (d) => toSystem(scene.sys, toGalaxy(session.scene.sys, dirToWorld(session.scene, sh.fr, d)));
  const att = sh.f && sh.u && !o.placed ? ortho(carry(sh.f), carry(sh.u)) : null; // (placed: the plan's own attitude and throttle, see above)
  Object.assign(sh, clone(plan.ship), { jumpTo: null, flash: 0.35, shake: 0, hyperT: 0 }, att ? { f: att.f, r: att.r, u: att.u, throttle: ARRIVE_THROTTLE } : {}); // (no picture shake: the turbulence was the ship's) (ARRIVE_THROTTLE: the owner, 2026-12-24, 30% as before the follow-up)
  Object.assign(session, {
    scene, sky: plan.sky, systemId: plan.systemId, traffic: [], phases: {}, at: null, inside: false, target: plan.target, fighters: [], beams: [], diverted: new Set(), calm: 0, scT: 0, interdict: null, policeAt: null,
    jump: null, destination: null,
    arrival: { t: 0, kind: 'arrive', from: J.from, to: J.to, endOff: plan.endOff, startOff: J.startOff, k: 1, fromSys: plan.fromSys, toName: J.toName, toCls: J.toCls }, // (the presentation's: the new system fading in under the snapped stars, src/flight/gpu-jump.js)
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
 * (sceneK: 1 the scene, 0 only the jump's sky), its speed for the streaks, the trip's time (elapsed) or the arrival's (t) for the
 * stretch (gpu-jump.js stretchOf) and starK (the trip's own stars' weight: 1; the live sky's stars are then left out of the picture,
 * the trip's pass draws them). From session.jump while it's under
 * way, then from session.arrival through the arrival after the switch (or an abort). Null when neither. session.jumpSceneK (the
 * screenshots' no-cut check) holds sceneK there, the trip's stars at 1 - it, and the stretch off (still).
 */
export function jumpView(session) {
  const J = session.jump, A = session.arrival;
  let v = null;
  if (J) {
    const d = session.destination, plan = d && d.plan;
    v = { phase: J.phase, u: J.u, k: travelK(J.u), rate: travelRate(J.u) / J.duration, elapsed: J.elapsed, sceneK: 1 - smooth(0, CONTINUUM.departS, J.elapsed), from: J.from, to: J.to, startOff: J.startOff, endOff: plan ? plan.endOff : [0, 0, 0], waiting: J.phase === 'waiting', toName: J.toName, toCls: J.toCls, sys: session.scene.sys, toSys: d && d.sys, ready: J.destinationStatus === 'ready', fromSys: session.scene.sys, starK: 1 };
  } else if (A && A.t < CONTINUUM.arriveS) {
    const w = smooth(0, CONTINUUM.arriveS, A.t);
    const k = A.kind === 'abort' ? A.k * (1 - w) : 1;
    v = { phase: A.kind, u: k, k, rate: 0, t: A.t, sceneK: w, from: A.from, to: A.to, startOff: A.startOff, endOff: A.endOff, waiting: false, toName: A.toName, toCls: A.toCls, sys: session.scene.sys, fromSys: A.fromSys, toSys: A.kind === 'abort' ? null : session.scene.sys, ready: true, starK: 1 };
  }
  if (v && session.jumpSceneK != null) Object.assign(v, { sceneK: session.jumpSceneK, starK: 1 - session.jumpSceneK, still: true });
  return v;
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
  return d;
}
