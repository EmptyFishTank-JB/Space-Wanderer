// Continuum's gravity cross (the owner's TODO, 2026-12-21: "the in-system drive can carry the ship across to a close enough neighbor,
// with the target system loading in as you near it. Choose the range limit so a trip stays under a few minutes"). Built on the jump's
// state contract (src/flight/continuum.js) and its sky on the card (gpu-jump.js); docs/continuum/gravity-cross.md is the write-up.
//
// The trip is the gravity drive's own speed law, run on past the in-system cap: the speed is a quarter of the distance to the nearest
// surface (craft.js wellLimit), built and let fall at the drive's own rates (e^0.75 a second up, e^1.6 down), held to CROSS.vmax
// between the stars. Out of the home system's wells it climbs, crosses at the cap, and falls into the destination's well as it nears.
// The whole leg is worked out when it begins (crossProfile, a fixed 1/60 s step), so where the ship is is a pure function of the
// trip's own clock: the frame rate changes nothing, and the same cross from the same place is the same trip.
//
//   climb   the ship flies out through the live system along the line to the neighbor, the scene drawn as ever;
//   deep    past CROSS.edgeAU from the star left, the system smears out and the jump's sky takes over (the real stars by their
//           true distances from the camera's place on the line, the star ahead a point growing brighter); the destination
//           is prepared a slice a frame from CROSS.prepAt of the way (continuum.js destinationJob, then its worlds);
//   switch  CROSS.edgeAU from the star ahead, the system state is handed over in one step (continuum.js planArrival and
//           commitArrival: one live system, an atomic switch), the stars stretch in and snap, the new system fades in;
//   in      the ship flies on in the new system, its star growing from a point to a disc, to the jump's arrival distance
//           (arrival.js), where the drive drops it into ordinary gravitational cruise at 30% (ARRIVE_THROTTLE).
//
// The cross is session.jump with kind 'cross' (so the pilot's jump hooks run it: the frame's step, J to cancel, the save), and the
// ship carries `cross: true` while the trip flies it (craft.js flyStep leaves it alone). Saves mid-trip write the pre-cross state,
// as a jump's do (continuum.js jumpSave): the save never holds a ship between the stars. Cancelled in deep space, the drive lets the
// ship coast to a stop where it is: the sky of that point, the two stars, nothing else. From there J goes on to the target, or back
// to the system left if that is targeted (both are always within range); a resumed leg never fails for fuel (the drive's reserve),
// so a ship can't be stranded. Pure apart from the clock (the preparation's budget): no DOM, no card.
import { v3, nearestSurface } from './world3d.js';
import { ortho, FUEL_SC, rehome, dropAltitude } from './craft.js';
import { getSystem, sysDir, KM_PER_LS } from '../space/system.js';
import { arrivalDistance, ARRIVE_THROTTLE } from './arrival.js';
import { CONTINUUM, KM_PER_LY, toGalaxy, toSystem, destinationJob, turbulence, turnedBy, planArrival, commitArrival } from './continuum.js';
import { prepTick } from './world-prep.js';

export const CROSS_V = 1;
export const AU_KM = 1.495978707e8;
/**
 * The knobs (docs/continuum/gravity-cross.md says how each was chosen):
 * rangeLy     the farthest neighbor the drive will cross to: 6 ly, which reaches a neighbor from 97% of systems (the galaxy's
 *             nearest-neighbor distance: median 3.5 ly, 90% under 5.2, 99% under 6.7); from Sol: Proxima, Alpha Centauri, Barnard's;
 * maxS        the trip's budget: "under a few minutes", taken as three; the standard trip to the range limit stays within it
 *             (standardSeconds(6) = 176 s; tests/gravity-cross.test.mjs pins it);
 * vmax        the drive's top speed between the stars (km/s): 5 ly a minute, the slowest whole number that keeps the range's trip in
 *             the budget (4 ly a minute gives 192 s). The d/4 law alone takes about 115 s for any distance (the climb out and the
 *             fall in, logarithmic), so the cap is what makes the trip grow with the distance: 12 s a light-year at it;
 * up, down    the drive's rates (ln of the speed a second), craft.js's: e^0.75 up, e^1.6 down;
 * dt          the profile's step (s);
 * edgeAU      how far from a star the system is handed over (the scene drawn inside it, the jump's sky outside);
 * prepAt      the share of the way at which the destination starts being prepared ("as you near it");
 * fuelK       the cross burns gravitational cruise's fuel (craft.js FUEL_SC) times this a second: no well to ride between the stars;
 * reserve     the tank a cross must leave over (of a tank) for it to start;
 * arriveS     the stars' stretch back in, before the switch (s);
 * stretchK    the jump's stretch (gpu-jump.js STRETCH) scaled: the cross is no warp, its stars stretch less;
 * turbK       the jump's turbulence (continuum.js TURB) scaled: the gravity drive is the smoother ride;
 * stopV       a coast in deep space ends below this (km/s);
 * keepClear   a cancel isn't taken where the coast would end within this many edges of the star ahead (the switch is near).
 */
export const CROSS = { rangeLy: 6, maxS: 180, vmax: 5 * KM_PER_LY / 60, up: 0.75, down: 1.6, dt: 1 / 60, edgeAU: 60, prepAt: 0.5, fuelK: 2, reserve: 0.01, arriveS: 1.6, stretchK: 0.4, turbK: 0.5, stopV: 30, keepClear: 1.5 };
export const EDGE_KM = CROSS.edgeAU * AU_KM;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const clone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));

/** The gravity drive's goal speed (km/s) at `near` km from the nearest surface (and `st` km from a station): craft.js's wellLimit and floor, the cap CROSS.vmax in place of 2001 c. */
export function crossGoal(near, st = Infinity) {
  const floor = Math.min(30, Math.max(0.6, Math.min(near, st) / 5));
  return Math.max(floor, Math.min(CROSS.vmax, near / 4, st / 3));
}
/**
 * A leg's flight worked out, a fixed step at a time: o { s0 (km along the line at the start, 0), v0 (km/s), sEnd (km: the drop),
 * nearAt(s) → { d, st } (km to the nearest surface and to a station), originDist(s) (km from the star left), sArr (km: the
 * switch), sPrep (km: the preparation begins), deep (the leg starts in deep space) }. Returns { s, v (Float64Arrays, a sample a
 * step), dt, T (s: the leg's length), tDep (the system left handed over), tArr (the switch), tPrep, n }.
 */
export function crossProfile(o) {
  const dt = CROSS.dt, S = [], V = [];
  let s = o.s0 || 0, v = Math.max(0.6, o.v0 || 0), t = 0, tDep = o.deep ? 0 : null, tArr = s >= o.sArr ? 0 : null, tPrep = s >= (o.sPrep ?? Infinity) ? 0 : null, T = 0;
  if (tDep == null && o.originDist(s) >= EDGE_KM) tDep = 0;
  S.push(s); V.push(v);
  for (let i = 0; s < o.sEnd; i++) {
    if (i > 2e5) throw Object.assign(new Error('the cross does not end'), { code: 'no-end' });
    const nr = o.nearAt(s), goal = crossGoal(nr.d, nr.st), ln = Math.log(v);
    v = Math.exp(ln + clamp(Math.log(goal) - ln, -CROSS.down * dt, CROSS.up * dt));
    let s2 = s + v * dt, h = dt;
    if (s2 >= o.sEnd) { h = (o.sEnd - s) / v; s2 = o.sEnd; } // (the last step's share: the drop to the kilometer)
    s = s2; t += h; T = t;
    S.push(s); V.push(v);
    if (tDep == null && o.originDist(s) >= EDGE_KM) tDep = t;
    if (tArr == null && s >= o.sArr) tArr = t;
    if (tPrep == null && s >= (o.sPrep ?? Infinity)) tPrep = t;
  }
  return { s: Float64Array.from(S), v: Float64Array.from(V), dt, T, tDep: tDep ?? T, tArr: tArr ?? T, tPrep: tPrep ?? 0, n: S.length };
}
/** Where a profile has the ship at its clock t (s): { s (km), v (km/s) }, between its samples by straight lines (its last step a share of one). */
export function profileAt(P, t) {
  const n = P.n;
  if (!(t > 0)) return { s: P.s[0], v: P.v[0] };
  if (t >= P.T) return { s: P.s[n - 1], v: P.v[n - 1] };
  const i = Math.min(n - 2, Math.floor(t / P.dt)), t0 = i * P.dt, t1 = i + 1 === n - 1 ? P.T : t0 + P.dt, w = (t - t0) / Math.max(1e-12, t1 - t0);
  return { s: P.s[i] + (P.s[i + 1] - P.s[i]) * w, v: P.v[i] + (P.v[i + 1] - P.v[i]) * w };
}

/** A star's radius (km) and arrival distance (km) from its system alone (getSystem's): arrival.js's rules on a scene of the star and its worlds' orbits. */
export function starOf(sys) {
  const R = sys.star.radius * KM_PER_LS;
  return { R, arrive: arrivalDistance({ star: { R, b: sys.star }, sys }) };
}
/**
 * The standard trip of d ly, s: from gravitational cruise at its floor (30 km/s) 1 AU from a star like the Sun with nothing else near, to
 * the arrival distance of another (six radii and 200,000 km). What the range is chosen by, and what the galaxy map and the navigation
 * list say a cross takes.
 */
export function standardSeconds(dLy) {
  const key = `${Math.round(dLy * 100)}|${CROSS.vmax}|${CROSS.edgeAU}`; // (the knobs in the key: the tests and the range's choice change them)
  if (STD.has(key)) return STD.get(key);
  const R = 695700, L = dLy * KM_PER_LY, s0 = AU_KM, arrive = R * 6 + 2e5;
  const P = crossProfile({ s0: 0, v0: 30, sEnd: L - arrive, sArr: L - EDGE_KM, nearAt: (s) => ({ d: Math.min(s0 + s - R, L - s - R), st: Infinity }), originDist: (s) => s0 + s });
  if (STD.size > 512) STD.clear();
  STD.set(key, P.T);
  return P.T;
}
const STD = new Map();
/** The fuel (of a tank) a cross of `seconds` burns: gravitational cruise's times CROSS.fuelK, a ship's smaller tank a bigger share (fuelK). */
export const crossFuel = (seconds, tankK = 1) => FUEL_SC * CROSS.fuelK * tankK * seconds;
/** What a cross target needs in the tank to start: the standard trip's fuel with a tenth more, and the reserve. */
export const crossNeed = (dLy, tankK = 1) => crossFuel(standardSeconds(dLy) * 1.1, tankK) + CROSS.reserve;
/** Whether a neighbor d ly off is within the gravity drive's reach. */
export const inCrossRange = (dLy) => dLy > 1e-6 && dLy <= CROSS.rangeLy;

let tokens = 0;
const extentOf = (scene) => scene.bodies.reduce((m, b) => Math.max(m, v3.len(b.c) + b.R * 50), 0) * 1.1 + 1e6;
/**
 * A leg: the line from P (the live system's frame, km) to the target system's star, and its flight. live: the live scene; liveSys its
 * system; target, other: the two systems (getSystem's); targetIsLive: the target is the live system (a leg back); v0 (km/s); deep: it
 * starts in deep space. The presentation's from and to are the system left and the one ahead, whichever is live.
 */
export function makeLeg(live, P, target, other, v0, deep, targetIsLive) {
  const liveSys = live.sys, T = starOf(target), O = starOf(other);
  const Bt = targetIsLive ? [0, 0, 0] : v3.mul(toSystem(liveSys, v3.sub(target.pos, liveSys.pos)), KM_PER_LY); // (the target star in the live frame)
  const Bo = targetIsLive ? v3.mul(toSystem(liveSys, v3.sub(other.pos, liveSys.pos)), KM_PER_LY) : [0, 0, 0];
  const L = v3.len(v3.sub(Bt, P)), dir = v3.mul(v3.sub(Bt, P), 1 / L);
  const arrive = targetIsLive ? arrivalDistance(live) : T.arrive, sEnd = L - arrive, sArr = L - EDGE_KM, ext = extentOf(live);
  const at = (s) => v3.add(P, v3.mul(dir, s));
  // the live scene's worlds as flat numbers (world3d.js nearestSurface's sum, without its arrays: a leg's profile asks it thousands of times)
  const nb = live.bodies.length, BW = new Float64Array(nb * 4);
  live.bodies.forEach((b, i) => { BW[i * 4] = b.c[0]; BW[i * 4 + 1] = b.c[1]; BW[i * 4 + 2] = b.c[2]; BW[i * 4 + 3] = b.R; });
  const stc = live.station ? live.station.c : null;
  const liveNear = (Q) => {
    let n = Infinity;
    for (let i = 0; i < nb * 4; i += 4) { const x = Q[0] - BW[i], y = Q[1] - BW[i + 1], z = Q[2] - BW[i + 2], d = Math.sqrt(x * x + y * y + z * z) - BW[i + 3]; if (d < n) n = d; }
    return { d: Math.max(0, n), st: stc ? Math.hypot(Q[0] - stc[0], Q[1] - stc[1], Q[2] - stc[2]) : Infinity };
  };
  const nearAt = (s) => {
    const Q = at(s), dO = v3.len(v3.sub(Q, Bo)), dT = v3.len(v3.sub(Q, Bt));
    // the live system's worlds where the ship is among them; the other star's surface alone (its worlds aren't known yet)
    const live1 = targetIsLive ? dT : dO, liveD = live1 < ext ? liveNear(Q) : { d: live1 - (targetIsLive ? T.R : O.R), st: Infinity };
    const farD = (targetIsLive ? dO - O.R : dT - T.R);
    return { d: Math.max(0, Math.min(liveD.d, farD)), st: liveD.st };
  };
  const prof = crossProfile({ s0: 0, v0, sEnd, sArr, sPrep: L * CROSS.prepAt, deep, nearAt, originDist: (s) => v3.len(v3.sub(at(s), Bo)) });
  const fromSys = targetIsLive ? other : liveSys, toSys = target;
  // the presentation's line (gpu-jump.js camAt): from the leg's start, ly from the system left in the galaxy's frame, to the star ahead
  const startOff = v3.add(toGalaxy(liveSys, P).map((x) => x / KM_PER_LY), v3.sub(liveSys.pos, fromSys.pos));
  return { P0: P.slice(), Bo, Bt, dir, L, sEnd, sArr, prof, deep: !!deep, targetId: target.id, otherId: other.id, targetIsLive: !!targetIsLive, fromId: fromSys.id, toId: toSys.id, from: fromSys.pos.slice(), to: toSys.pos.slice(), startOff, toName: toSys.name, toCls: toSys.star && toSys.star.cls, fromName: fromSys.name };
}
/** Where a leg has the ship at s (km), in the live system's frame. */
export const legAt = (leg, s) => v3.add(leg.P0, v3.mul(leg.dir, s));

/**
 * The cross begins (the ship lined up on a target in range, in gravitational cruise). o: { to (getSystem's), pre (the pre-cross save:
 * packSession's), preFuel, tankK }. The ship is put in the star's frame and handed to the trip (ship.cross). Sets session.jump (kind
 * 'cross'); returns it. Throws (nothing changed) where there's no line (the target is the live system).
 */
export function beginCross(session, o) {
  if (session.jump) return session.jump;
  const sc = session.scene, sh = session.ship, to = o.to;
  if (!to || to.id === session.systemId) throw Object.assign(new Error('no cross to the system you are in'), { code: 'same-system' });
  rehome(sc, sh, { kind: 'star' });
  const leg = makeLeg(sc, sh.p, to, sc.sys, sh.mode === 'gravity' ? sh.sc || 30 : 30, false, false);
  const J = {
    v: CROSS_V, kind: 'cross', token: `x${++tokens}:${to.id}`, fromSystemId: session.systemId, toSystemId: to.id, homeId: session.systemId,
    phase: 'climb', elapsed: 0, tau: 0, waited: 0, u: 0, legs: 1, leg, s: 0, sp: leg.prof.v[0],
    destinationStatus: 'idle', errorCode: null, tries: 0, committed: false, worldTicks: 0,
    from: leg.from, to: leg.to, startOff: leg.startOff, toName: leg.toName, toCls: leg.toCls,
    pre: o.pre || null, preFuel: o.preFuel ?? sh.fuel, tankK: o.tankK ?? 1, burned: 0,
    att0: { f: sh.f.slice(), u: sh.u.slice() }, turbSeed: crossSeed(session.seed, session.systemId, to.id, o.preFuel ?? sh.fuel, 1), view: null, stop: null,
  };
  sh.cross = true; sh.crossGo = false; sh.crossCancel = false; sh.jcharge = null; sh.v = [0, 0, 0]; sh.rot = [0, 0, 0];
  session.jump = J; session.destination = null;
  return J;
}
/** A leg's turbulence seed: the galaxy's, the two systems, the tank it began with, the leg's number. */
export function crossSeed(seed, fromId, toId, fuel, n) {
  let h = 2166136261;
  const str = `cross|${seed}|${fromId}>${toId}|${Math.round((fuel || 0) * 1e6)}|${n}`;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** The leg's turbulence at its clock: continuum.js's, scaled by CROSS.turbK, its progress the leg's share. */
export function crossTurbulence(J) {
  const P = J.leg.prof, T = turbulence(J.turbSeed, J.tau, clamp(J.tau / Math.max(1e-6, P.T), 0, 1)), k = CROSS.turbK;
  return { yaw: T.yaw * k, pitch: T.pitch * k, roll: T.roll * k, shake: T.shake.map((x) => x * k), env: T.env };
}

/**
 * The destination made ready for a cross: the jump's (continuum.js destinationJob: its system, scene, sky), then the plan of the switch:
 * the ship EDGE_KM from the star on the leg's line, flying in (the drop point beyond it the worlds are warmed round).
 */
export function* crossDestinationJob(session, dest, ctx) {
  yield* destinationJob(session, dest, ctx);
  const J = session.jump, leg = J.leg, dirD = toSystem(dest.sys, toGalaxy(session.scene.sys, leg.dir));
  const p = v3.mul(dirD, -(leg.L - leg.sArr)), warm = v3.mul(dirD, -(leg.L - leg.sEnd));
  const ship = { fr: { kind: 'star' }, p, mode: 'gravity', sc: 30, v: [0, 0, 0], dock: null, dockBase: null, atBase: null, dockSpire: null, spireId: null, atSpire: null };
  const endOff = toGalaxy(dest.sys, p).map((x) => x / KM_PER_LY);
  dest.plan = Object.freeze({ token: J.token, systemId: J.toSystemId, ship: Object.freeze(ship), target: dest.scene.station ? 'station' : 'star', endOff, warm, dirD });
  return 'ready';
}

/**
 * A frame of the cross. dt (s, clamped to CONTINUUM.maxDt); ctx: { space, budgetMs, clock (ms), job (a stand-in for the destination's
 * job), worlds (false: no world warming), fieldReady (the trip's sky is whole: the switch waits for it) }. Prepares the destination
 * from CROSS.prepAt of the way (the budget, then its worlds), the live system's own worlds while it's drawn; moves the trip's clock
 * (held just short of the switch while the destination isn't ready); places the ship (legAt), its speed (ship.sc), its attitude (the
 * one it set out with, turned by the turbulence); burns the fuel. Returns { phase, handover (the switch is due), done (the drop is
 * due), back (the switch of a leg back: no new system), prepMs }.
 */
export function crossTick(session, dt, ctx = {}) {
  const J = session.jump;
  if (!J || J.kind !== 'cross') return null;
  const sh = session.ship, leg = J.leg, P = leg.prof, step = Math.min(Math.max(0, dt), CONTINUUM.maxDt);
  const clock = ctx.clock || (() => (typeof performance !== 'undefined' ? performance.now() : Date.now())), budget = ctx.budgetMs ?? CONTINUUM.budgetMs, t0 = clock();
  let d = session.destination;
  // the destination's preparation, from prepAt of the way on (a leg back has none: the target is the live system)
  if (!leg.targetIsLive && J.phase !== 'in' && J.destinationStatus === 'idle' && J.tau >= P.tPrep && !J.stop) {
    J.destinationStatus = 'preparing';
    d = session.destination = { systemId: J.toSystemId, sys: null, scene: null, sky: null, plan: null, job: null, stats: { slices: 0, worst: 0, ms: 0, ticks: 0 } };
  }
  if (d && J.destinationStatus === 'preparing') {
    if (!d.job) { d.sys = null; d.scene = null; d.sky = null; d.plan = null; d.job = (ctx.job || crossDestinationJob)(session, d, { ...ctx, mt: ctx.mt ?? (session.mt0 || 0) + (session.t || 0) }); }
    try {
      while (clock() - t0 < budget) {
        const s0 = clock(), r = d.job.next(), took = clock() - s0;
        d.stats.slices++; if (took > d.stats.worst) d.stats.worst = took;
        if (r.done) { J.destinationStatus = 'ready'; d.job = null; J.dstSky = d.sky; break; }
      }
    } catch (e) {
      J.tries++; J.errorCode = (e && e.code) || 'prep-failed'; d.job = null;
      if (J.tries >= CONTINUUM.retries) J.destinationStatus = 'failed';
    }
  }
  if (d && J.destinationStatus === 'ready' && ctx.worlds !== false && J.worldTicks < CONTINUUM.worldTicks) {
    const left = budget - (clock() - t0);
    if (left > 0.1) { const r = prepTick(d.scene, d.plan.warm, step, { targetId: d.plan.target, budgetMs: left }); J.worldTicks = r.pending ? J.worldTicks + 1 : CONTINUUM.worldTicks; }
  }
  // the new system's worlds, made ready as ever on the way in (the pilot's own world-prep is off under session.jump; on the climb out the
  // worlds left behind aren't wanted: their slices are the budget's waste)
  if (ctx.worlds !== false && J.phase === 'in') {
    const left = budget - (clock() - t0);
    if (left > 0.1) prepTick(session.scene, legAt(leg, J.s), step, { targetId: session.target, budgetMs: left });
  }
  const prepMs = clock() - t0;
  if (d) { d.stats.ms += prepMs; d.stats.ticks++; }
  J.elapsed += step;
  // cancelled in deep space: the coast to a stop, then rest
  if (J.stop) return stopTick(session, J, step, prepMs);
  // the clock: held just short of the switch while the destination (or the trip's whole sky) isn't ready
  const ready = leg.targetIsLive || J.phase === 'in' || (J.destinationStatus === 'ready' && ctx.fieldReady !== false);
  let next = Math.min(P.T, J.tau + step); // (never past the leg's end: the drop)
  const hold = P.tArr - 1e-6;
  if (!ready && next > hold) { next = Math.max(J.tau, Math.min(next, hold)); J.waited += step; J.phase = 'waiting'; }
  const burnt = next - J.tau;
  J.tau = next;
  const at = profileAt(P, J.tau);
  J.s = at.s; J.sp = at.v;
  // the fuel: the cross's burn while it moves (a ship's tank never below empty: a leg under way always finishes, the drive's reserve)
  if (sh.fuel !== undefined && burnt > 0) { const f = crossFuel(burnt, J.tankK); J.burned += f; sh.fuel = Math.max(0, sh.fuel - f); }
  // the ship on the line, at the leg's speed, turned by the trip's turbulence
  sh.p = legAt(leg, J.s); sh.sc = J.sp; sh.v = [0, 0, 0];
  if (J.att0) { const T = (J.turbNow = crossTurbulence(J)), o = turnedBy(J.att0, T); sh.f = o.f; sh.r = o.r; sh.u = o.u; } // (turbNow: the chase camera's shake too, continuum.js jumpShakeCam)
  if (J.phase !== 'in') J.phase = J.tau < P.tDep ? 'climb' : J.tau >= P.tArr && ready ? 'switch' : !ready && J.tau >= hold ? 'waiting' : 'deep';
  J.u = clamp(J.tau / Math.max(1e-6, P.T), 0, 1);
  sh.crossDeep = J.phase !== 'climb' && J.phase !== 'in';
  J.view = crossViewOf(session, J);
  // in the new system: dropped where the leg ends, or short of a world in the way
  if (J.phase === 'in') {
    if (J.tau >= P.T) return { phase: 'in', done: true, prepMs };
    const n = nearestSurface(session.scene, sh.p);
    if (n.body && n.body.kind !== 'star' && n.d < dropAltitude(n.body) * 2) return { phase: 'in', done: true, why: n.body.name, prepMs };
    return { phase: 'in', prepMs };
  }
  if (J.phase === 'switch') return { phase: 'switch', handover: true, back: leg.targetIsLive, prepMs };
  if (J.destinationStatus === 'failed' && J.phase === 'waiting') return { phase: 'waiting', failed: true, prepMs };
  return { phase: J.phase, prepMs };
}

/** The coast after a cancel in deep space: the speed let fall at the drive's own rate (e^-1.6 a second) to stopV, then the ship at rest. */
function stopTick(session, J, step, prepMs) {
  const st = J.stop, sh = session.ship;
  st.t += step; J.turbNow = null; // (at rest, or coasting to it: no buffeting)
  const k = CROSS.down, tEnd = Math.log(Math.max(1, st.v0 / CROSS.stopV)) / k, t = Math.min(st.t, tEnd);
  J.s = st.s0 + (st.v0 / k) * (1 - Math.exp(-k * t));
  J.sp = st.t >= tEnd ? 0 : st.v0 * Math.exp(-k * t);
  J.phase = st.t >= tEnd ? 'stopped' : 'stopping'; sh.crossDeep = true;
  sh.p = legAt(J.leg, J.s); sh.sc = J.sp; sh.v = [0, 0, 0];
  J.view = crossViewOf(session, J);
  return { phase: J.phase, prepMs };
}
/** Where a coast from (s, v) would end (km along the line). */
export const coastEnd = (s, v) => s + Math.max(0, v - CROSS.stopV) / CROSS.down;

/**
 * The presentation's numbers (continuum.js jumpView's shape) for the deep part of a leg; null while a system is drawn (the climb, in
 * the new system). u runs over the deep part (the stretch back in over its last CROSS.arriveS), k is the share of the line.
 */
export function crossViewOf(session, J) {
  const leg = J.leg, P = leg.prof;
  if (J.phase === 'climb' || J.phase === 'in') return null;
  const span = Math.max(1e-6, P.tArr - P.tDep), into = Math.max(0, J.tau - P.tDep);
  const moving = !J.stop || J.phase === 'stopping', fade = J.stop ? Math.exp(-CROSS.down * J.stop.t) : 1;
  const rate = (J.sp || 0) / leg.L;
  return {
    phase: J.phase === 'waiting' ? 'waiting' : 'tunnel', cross: true, u: clamp(into / span, 0, 1), k: clamp(J.s / leg.L, 0, 1), rate, elapsed: leg.deep ? into + 99 : into,
    sceneK: leg.deep ? 0 : 1 - smooth(0, CONTINUUM.departS, into), from: leg.from, to: leg.to, startOff: leg.startOff, endOff: [0, 0, 0],
    waiting: J.phase === 'waiting', toName: leg.toName, toCls: leg.toCls, sys: session.scene.sys, fromSys: session.scene.sys, toSys: null, ready: true, starK: 1,
    arriveFrom: clamp(1 - CROSS.arriveS / span, 0.5, 0.999), stretchK: CROSS.stretchK * (moving ? fade : 0) * (leg.deep ? smooth(0, 2, J.tau) : 1),
    speed: Math.min(1, Math.log(1 + (J.sp || 0) / 3e5) / Math.log(1 + CROSS.vmax / 3e5)) * 0.6,
  };
}

/** Whether a cross can be cancelled now, and if not why. */
export function crossCancelWhy(session) {
  const J = session.jump;
  if (!J || J.kind !== 'cross') return 'No gravity cross under way';
  if (J.stop && J.phase === 'stopping') return 'Coasting to a stop';
  if (J.phase === 'switch') return 'Crossing into the system';
  if (J.phase === 'deep' || J.phase === 'waiting') {
    if (J.destinationStatus === 'failed') return null;
    if (coastEnd(J.s, J.sp) > J.leg.L - EDGE_KM * CROSS.keepClear) return `Too near ${J.leg.toName}: the cross is committed`;
  }
  return null;
}
/**
 * The cross cancelled. In a system (the climb, the way in): the trip ends where the ship is, in gravitational cruise at its speed (the
 * drive lets it fall to the well's limit). In deep space: the coast to a stop (stopTick). Returns 'dropped', 'coasting' or null (refused:
 * crossCancelWhy says why).
 */
export function cancelCross(session) {
  if (crossCancelWhy(session)) return null;
  const J = session.jump;
  if (J.phase === 'climb' || J.phase === 'in') { endCross(session); return 'dropped'; }
  if (J.phase === 'stopped') return null;
  J.stop = { t: 0, s0: J.s, v0: J.sp };
  J.destinationStatus = 'idle'; J.tries = 0; session.destination = null; J.worldTicks = 0; // (the staging let go: a resumed leg begins it again)
  return 'coasting';
}
/** The trip handed back to the pilot: the ship in ordinary gravitational cruise where it is, at its speed and throttle, the cross cleared. */
export function endCross(session, throttle = null) {
  const J = session.jump, sh = session.ship;
  sh.cross = false; sh.crossGo = false; sh.crossCancel = false; sh.crossDeep = false; sh.mode = 'gravity'; sh.sc = Math.max(0.6, (J && J.sp) || sh.sc || 30); sh.v = [0, 0, 0]; sh.rot = [0, 0, 0];
  if (throttle != null) sh.throttle = throttle;
  session.jump = null; session.destination = null;
}
/** The drop at the leg's end: ordinary gravitational cruise at the arrival's 30% (the owner's arrival throttle), the cross cleared. */
export const dropCross = (session) => endCross(session, ARRIVE_THROTTLE);

/**
 * A stopped cross going on: a new leg from where the ship rests toward `toId` (the leg's target, or the system left: back). o: { space }.
 * The leg starts in deep space at the drive's floor; it never fails for fuel (the reserve). Returns the leg, or null.
 */
export function resumeCross(session, toId, o) {
  const J = session.jump;
  if (!J || J.kind !== 'cross' || J.phase !== 'stopped') return null;
  const seed = session.seed, live = session.scene, ids = [J.leg.targetId, J.leg.otherId];
  const id = ids.includes(toId) ? toId : J.leg.targetId, back = id === session.systemId;
  const target = getSystem(seed, id, o.space), other = getSystem(seed, ids.find((x) => x !== id), o.space);
  const leg = makeLeg(live, session.ship.p, target, other, CROSS.stopV, true, back);
  J.legs++; J.leg = leg; J.stop = null; J.tau = 0; J.s = 0; J.sp = leg.prof.v[0]; J.waited = 0; J.phase = 'deep';
  J.toSystemId = id; J.token = `x${++tokens}:${id}`; J.destinationStatus = 'idle'; J.tries = 0; J.errorCode = null; J.worldTicks = 0; session.destination = null;
  J.from = leg.from; J.to = leg.to; J.startOff = leg.startOff; J.toName = leg.toName; J.toCls = leg.toCls;
  J.att0 = { f: session.ship.f.slice(), u: session.ship.u.slice() }; J.turbSeed = crossSeed(seed, session.systemId, id, J.preFuel, J.legs);
  J.view = crossViewOf(session, J);
  return leg;
}

/**
 * The switch into the new system: continuum.js's plan and commit (the scene, sky, system id and system state replaced in one step, the
 * Beetle left behind lost, the visit counted; not a jump), then the leg carried on in the new system's frame (phase 'in'): its line, the
 * attitude the turbulence turns, no pre-cross save any more. Returns commitArrival's, or null (stale, or a second call).
 */
export function commitCross(session, profile) {
  const J = session.jump, sh = session.ship, oldSys = session.scene.sys;
  if (!J || J.kind !== 'cross' || J.phase === 'in' || J.committed) return null; // (a second call: done already)
  const plan = planArrival(session);
  const sp = J.sp;
  const r = commitArrival(session, profile, plan, { cross: true });
  if (!r) return null;
  const nsys = session.scene.sys, tr = (d) => toSystem(nsys, toGalaxy(oldSys, d));
  const leg = J.leg, dir = v3.norm(tr(leg.dir));
  leg.dir = dir; leg.P0 = v3.mul(dir, -leg.L); leg.targetIsLive = true;
  const a = ortho(tr(J.att0.f), tr(J.att0.u)); J.att0 = { f: a.f, u: a.u };
  Object.assign(J, { phase: 'in', fromSystemId: r.systemId, toSystemId: r.systemId, pre: null, view: null, destinationStatus: 'live', committed: true });
  sh.cross = true; sh.flash = 0; sh.sc = sp; sh.p = legAt(leg, J.s);
  session.jump = J; session.destination = null;
  return r;
}
/**
 * The switch of a leg back into the system left (still the live one): the system fades back in under the snapped stars, the leg flies on
 * to its arrival distance (phase 'in'), the pre-cross save let go. Returns true.
 */
export function returnCross(session) {
  const J = session.jump, leg = J.leg;
  session.arrival = { t: 0, kind: 'arrive', from: leg.from, to: leg.to, startOff: leg.startOff, endOff: toGalaxy(session.scene.sys, legAt(leg, J.s)).map((x) => x / KM_PER_LY), k: 1, fromSys: session.scene.sys, toName: leg.toName, toCls: leg.toCls };
  Object.assign(J, { phase: 'in', pre: null, view: null, destinationStatus: 'live' });
  return true;
}

/** What a save writes mid-cross: the pre-cross state (continuum.js jumpSave does it for both). */
export const crossSave = (session, extra = {}) => (session.jump && session.jump.kind === 'cross' && session.jump.pre ? { ...clone(session.jump.pre), ...clone(extra) } : null);
/** The cross's numbers for the HUD: where to, how far each way (ly), the speed (km/s), the time left (s), the phase. Null with none. */
export function crossHud(session) {
  const J = session.jump;
  if (!J || J.kind !== 'cross') return null;
  const leg = J.leg, left = leg.L - J.s;
  return { phase: J.phase, toName: leg.toName, fromName: leg.fromName, leftLy: left / KM_PER_LY, goneLy: J.phase === 'in' ? null : v3.len(v3.sub(legAt(leg, J.s), leg.Bo)) / KM_PER_LY, sp: J.sp, secsLeft: J.stop ? null : Math.max(0, leg.prof.T - J.tau), stopped: J.phase === 'stopped', back: leg.targetIsLive && J.legs > 1 };
}
export { sysDir };
