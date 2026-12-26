// The pilot's jump flow (split out of src/ui/pilot.js): the drive's charge warming the trip's sky, the trip begun (startJump), a frame of it (jumpStep), the abort
// in the tunnel (abortTrip) and the arrival (arrive: Continuum's switch, src/flight/continuum.js, then the route's next hop and the arrival's messages).
// Made by travelOps(pl) (no behavior of its own beyond the code moved here): pl is the pilot's shared object (src/ui/pilot.js), whose getters and setters
// reach the pilot's live state and functions; every name read through it is listed in docs/engine/pilot-split.md.
import { stationById, stationsOf } from '../../flight/world3d.js';
import { aerostatById } from '../../flight/aerostat.js';
import { promptOf } from '../controls.js';
import { getSystem } from '../../space/system.js';
import { packSession } from '../../flight/savegame.js';
import { beginJump, jumpTick, planArrival, commitArrival, abortJump, abortWhy, jumpView, stageNow, arrivalPlacement, toGalaxy, KM_PER_LY, CONTINUUM } from '../../flight/continuum.js';
import { jumpFieldJob, jumpField } from '../../flight/gpu-jump.js';
import { beginCross, crossTick, cancelCross, crossCancelWhy, resumeCross, commitCross, returnCross, dropCross, crossFuel, crossHud, CROSS } from '../../flight/gravity-cross.js';

export function travelOps(pl) {
  const { data, profile, feedback } = pl; // (the pilot's own objects, fixed for its life)
  /**
   * Out of the tunnel into the new system: near its star, in gravitational cruise, from the side you came. Continuum's switch
   * (src/flight/continuum.js): the plan made from the destination staged during the trip, applied in one step (commitArrival:
   * the ship, the scene, the sky, the system's state, the career's count, a Beetle left behind), then what the switch says. With
   * no plan (the developer's direct jumps, a flight resumed into another system) the destination is staged whole now.
   */
  function arrive(dest, plan = null) {
    const direct = !plan;
    if (direct) {
      if (!pl.session.jump || pl.session.jump.toSystemId !== dest.id) { pl.session.jump = null; pl.session.destination = null; startJump(null, dest.id); }
      stageNow(pl.session, { space: data.space });
      plan = planArrival(pl.session);
    }
    const r = commitArrival(pl.session, profile, plan, { placed: direct }); // (a direct switch: the placement whole, turned in at its cruise throttle: continuum.js)
    if (!r) return; // (a stale or repeated switch: nothing)
    if (direct) pl.session.arrival = null; // (no trip was shown: no fade in)
    const scene = pl.session.scene, destId = r.systemId;
    pl.session.arrivedAt = pl.now(); // (the new system streaks into view and settles: spaceView)
    pl.session.fieldJob = null; // (the trip's sky stays for the fade in: let go once it's over, step)
    // a Beetle still parked in the system you left stays there: lost for good, the rover bay empty (docs/DECISIONS.md)
    if (r.lostOn) { pl.comm('Rover bay', `The Beetle was left behind on ${r.lostOn}. The bay is empty: a new one is bought at a station or settlement.`); feedback.push({ kind: 'beetleLost' }); }
    // plotted from this system's map at a port or a world: that's the target now
    const AT = pl.session.arriveTarget;
    if (AT && AT.sys === destId) {
      const id = AT.id, there = id === 'star' || scene.byId[id] || stationById(scene, id) || scene.bases.some((b) => b.id === id) || (String(id).startsWith('spire:') && aerostatById(scene, String(id).slice(6))); // (an aerostat too, picked in its world's view or its own)
      if (there) { pl.session.target = id; pl.comm('you', `Targeted: ${AT.name}`); }
      pl.session.arriveTarget = null;
    }
    // on a route: the next hop is the jump now, or the route's done
    if (pl.session.route) {
      const i = pl.session.route.stops.findIndex((x) => x.id === destId);
      if (i >= 0 && i < pl.session.route.stops.length - 1) { pl.routeNext(i + 1); pl.comm('you', `Route: next ${pl.session.route.stops[i + 1].name}, ${pl.session.route.stops.length - 1 - i} jump${pl.session.route.stops.length - 1 - i > 1 ? 's' : ''} to go`); }
      else if (i === pl.session.route.stops.length - 1) { pl.comm('you', `Route complete: ${pl.session.route.name}`); pl.session.route = null; }
    }
    const nSt = stationsOf(scene).length, nB = scene.bases.length;
    pl.comm('you', `Arrived at ${scene.sys.name}: ${scene.bodies.length - 1} world${scene.bodies.length === 2 ? '' : 's'}${nSt === 1 ? `, ${scene.station.name}` : nSt ? `, ${nSt} stations` : ''}${nB === 1 ? `, ${scene.bases[0].name}` : nB ? `, ${nB} settlements` : ''}`);
    pl.say(`${scene.sys.name}`, 3);
    pl.save();
  }
  /** Out of the tunnel near a system's star, on the side `back` points to, in gravitational cruise and turned to fly in. */
  function placeArrival(scene, sh, back) { Object.assign(sh, arrivalPlacement(scene, back)); }
  /**
   * The trip begins: the ship has just gone into the tunnel (or a save from before Continuum resumes in it). pre0: { fuel, mode } as
   * they were before the charge ended (null: not known, an old save's trip). The pre-jump save is packed now (what a save writes until the
   * switch), the destination's staging and the trip's sky (a job, a slice a frame) begun.
   */
  function startJump(pre0, toId = null) {
    if (pl.session.ship.crossGo && !toId) return startCross(); // (a gravity cross: the drive carries the ship across, below)
    const sh = pl.session.ship, jt = sh.jumpTo, id = toId || (jt && jt.id);
    if (!id) return;
    const to = getSystem(pl.session.seed, id, data.space);
    if (!to) return;
    const fromMode = pre0 ? pre0.mode : 'gravity', preFuel = pre0 ? pre0.fuel : sh.fuel;
    const pre = packSession(pl.session, pl.saveExtra());
    pre.ship = { ...pre.ship, mode: fromMode === 'hyper' ? 'gravity' : fromMode, fuel: preFuel, hyperT: 0, jcharge: null, v: [0, 0, 0], flash: 0, shake: 0 };
    const startOff = toGalaxy(pl.session.scene.sys, pl.W(sh).p).map((v) => v / KM_PER_LY);
    beginJump(pl.session, { toSystemId: id, from: pl.session.scene.sys, to: { id, pos: to.pos, name: (jt && jt.name) || to.name, cls: (jt && jt.cls) || (to.star && to.star.cls) }, pre, fromMode, preFuel, fuelCost: Math.max(0, preFuel - sh.fuel), startOff, elapsed: !pre0 && sh.mode === 'hyper' ? sh.hyperT || 0 : 0 });
    pl.session.jumpField = null; pl.session.jumpDust = 0; pl.session.jumpSaid = null;
    const W0 = pl.session.preField && pl.session.preField.to === id ? pl.session.preField : null; // (begun during the charge: carried on, or done)
    pl.session.preField = null;
    if (W0 && W0.field) { pl.session.jumpField = W0.field; pl.session.fieldJob = null; } else pl.session.fieldJob = W0 ? W0.job : jumpFieldJob(pl.session.seed, data.space, pl.session.scene.sys, pl.session.sky, to, null);
  }
  /** While the drive charges for a jump: the trip's sky (the system left's half of it) made a slice a frame, so it's there from the tunnel's first frame. */
  function chargeWarm(id) {
    let W0 = pl.session.preField;
    if (!W0 || W0.to !== id) { const to = getSystem(pl.session.seed, id, data.space); if (!to) return; W0 = pl.session.preField = { to: id, job: jumpFieldJob(pl.session.seed, data.space, pl.session.scene.sys, pl.session.sky, to, null), field: null }; }
    if (W0.field) return;
    const t0 = performance.now();
    while (performance.now() - t0 < 0.5) { const r = W0.job.next(); if (r.done) { W0.field = r.value; break; } }
  }
  /** A frame of the trip: the trip's sky (its job, a slice), then the destination's preparation (the rest of the budget), and what it says. Returns jumpTick's. */
  function jumpStep(dt) {
    if (pl.session.jump && pl.session.jump.kind === 'cross') { crossStep(dt); return null; } // (a gravity cross runs its own switch: crossStep)
    const J = pl.session.jump, d = pl.session.destination, t0 = performance.now();
    if (pl.session.fieldJob) {
      const fj = pl.session.fieldJob;
      while (performance.now() - t0 < 0.5) { const r = fj.next(); if (r.done) { pl.session.jumpField = r.value; pl.session.fieldJob = null; break; } }
    }
    if (!pl.session.fieldJob && pl.session.jumpField && !pl.session.jumpField.full && d && d.sky) pl.session.fieldJob = jumpFieldJob(pl.session.seed, data.space, pl.session.scene.sys, pl.session.sky, d.sys, d.sky); // (the destination's sky made: the field again, whole)
    const r = jumpTick(pl.session, dt, { space: data.space, budgetMs: Math.max(0.5, CONTINUUM.budgetMs - (performance.now() - t0)) });
    if (!r) return null;
    if (pl.session.jumpHold != null) { J.u = Math.min(J.u, pl.session.jumpHold); J.elapsed = J.u * J.duration; r.arrive = r.arrive && J.u >= 1; } // (the screenshots: the trip held at a share of it)
    pl.session.jumpDust = (pl.session.jumpDust || 0) + dt * (jumpView(pl.session).rate / 0.1875) * 0.9;
    if (J.phase === 'waiting' && pl.session.jumpSaid !== 'waiting') { pl.session.jumpSaid = 'waiting'; pl.say(`Charting ${J.toName}: the tunnel holds`, 3); }
    if (J.destinationStatus === 'failed' && pl.session.jumpSaid !== 'failed') { pl.session.jumpSaid = 'failed'; pl.comm('Navigation', `The drive can't resolve ${J.toName} (${J.errorCode}). ${promptOf('ship.drive', 'J')} drops us back out.`); }
    return r;
  }
  /** J in the tunnel: the trip aborted (continuum.js abortWhy says when it can be). */
  function abortTrip() {
    if (pl.session.jump && pl.session.jump.kind === 'cross') return crossKey(); // (a gravity cross: J stops it, or goes on from a stop)
    const why = abortWhy(pl.session);
    if (why) return pl.say(why, 2);
    abortJump(pl.session);
    pl.session.fieldJob = null; // (the trip's sky stays for the fade back in)
    pl.comm('you', 'Jump aborted: dropped back out where we went in');
    pl.say('Jump aborted', 2.5);
    pl.save();
  }

  // ───────── the gravity cross (src/flight/gravity-cross.js, docs/continuum/gravity-cross.md) ─────────
  const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  /** The cross sets off (craft.js has just said so: lined up on a cross target in gravitational cruise). The pre-cross save packed, the trip begun, its sky a job. */
  function startCross() {
    const S = pl.session, sh = S.ship, jt = sh.jumpTo;
    sh.crossGo = false;
    if (!jt || !jt.cross || S.jump) return;
    if (S.interdict) return pl.say('Not while interdicted: break free first', 2.5);
    const to = getSystem(S.seed, jt.id, data.space);
    if (!to) return;
    const pre = packSession(S, pl.saveExtra());
    pre.ship = { ...pre.ship, v: [0, 0, 0], flash: 0, shake: 0 };
    const tankK = (sh.spec && sh.spec.fuelK) ?? 1;
    let J;
    try { J = beginCross(S, { to, pre, preFuel: sh.fuel, tankK }); } catch (e) { return pl.say(`No way across to ${jt.name}`, 2.5); }
    const need = crossFuel(J.leg.prof.T, tankK) + CROSS.reserve;
    if (sh.fuel !== undefined && sh.fuel < need) { S.jump = null; sh.cross = false; return pl.say(`Not enough fuel to cross to ${jt.name}: it takes ${Math.ceil(need * 100)}%`, 3); }
    S.jumpField = null; S.jumpDust = 0; S.jumpSaid = 'climb'; S.preField = null;
    S.fieldJob = jumpFieldJob(S.seed, data.space, S.scene.sys, S.sky, to, null);
    pl.comm('you', `Gravity cross to ${jt.name}: ${(J.leg.L / KM_PER_LY).toFixed(2)} ly, about ${mmss(J.leg.prof.T)}`);
  }
  /** The trip's sky for a leg, whole now: the stars and band of the system left and of the one ahead (a leg back swaps them: built at once, the ship at rest). */
  function crossField(leg) {
    const S = pl.session, J = S.jump, sky = (id) => (id === S.systemId ? S.sky : J.dstSky || null);
    S.fieldJob = null;
    S.jumpField = jumpField(S.seed, data.space, getSystem(S.seed, leg.fromId, data.space), sky(leg.fromId), getSystem(S.seed, leg.toId, data.space), sky(leg.toId));
  }
  /** A frame of the cross: its sky's job, the trip (crossTick), and what each turn of it says: the switch, the drop, the stop. */
  function crossStep(dt) {
    const S = pl.session, J = S.jump, sh = S.ship, t0 = performance.now();
    if (S.fieldJob) { const fj = S.fieldJob; while (performance.now() - t0 < 0.5) { const r = fj.next(); if (r.done) { S.jumpField = r.value; S.fieldJob = null; break; } } }
    const d = S.destination;
    if (!S.fieldJob && S.jumpField && !S.jumpField.full && d && d.sky && J.leg.fromId === S.systemId) S.fieldJob = jumpFieldJob(S.seed, data.space, S.scene.sys, S.sky, d.sys, d.sky); // (the destination's sky made: the field again, whole)
    if (sh.crossCancel) { sh.crossCancel = false; crossKey(); if (!S.jump) return; }
    if (S.crossSkip != null && !J.stop) { const P = J.leg.prof, t = Math.max(J.tau, Math.min(S.crossSkip, P.T - 1e-6, J.destinationStatus === 'ready' || J.leg.targetIsLive || J.phase === 'in' ? Infinity : P.tArr - 1e-6)); if (sh.fuel !== undefined) sh.fuel = Math.max(0, sh.fuel - crossFuel(t - J.tau, J.tankK)); J.tau = t; S.crossSkip = null; } // (the screenshots: the trip's clock moved on, its fuel burned; its place is a pure function of it; never past the switch unprepared)
    const hold = S.crossHold != null && J.tau >= S.crossHold && !J.stop; // (the screenshots: the trip held at a moment of it)
    const r = crossTick(S, hold ? 0 : dt, { space: data.space, budgetMs: Math.max(0.5, CONTINUUM.budgetMs - (performance.now() - t0)), fieldReady: !S.fieldJob && !!S.jumpField && (S.jumpField.full || J.leg.targetIsLive) });
    if (!r) return;
    S.jumpDust = (S.jumpDust || 0) + dt * ((J.view && J.view.speed) || 0) * 0.9;
    const H = crossHud(S);
    if (J.phase !== S.jumpSaid) {
      if (J.phase === 'deep' && S.jumpSaid === 'climb') pl.comm('Navigation', `Clear of ${S.scene.sys.name}'s wells. Deep space: ${H.leftLy.toFixed(2)} ly to ${J.leg.toName}`);
      if (J.phase === 'waiting') pl.say(`Charting ${J.leg.toName}: the drive holds`, 3);
      if (J.phase === 'stopped') { sh.event = { kind: 'crossStop', name: J.leg.toName, ly: H.leftLy }; pl.comm('Navigation', `All stop in deep space, ${H.goneLy.toFixed(2)} ly from ${J.leg.fromName} and ${H.leftLy.toFixed(2)} ly to ${J.leg.toName}. ${promptOf('ship.drive', 'J')} takes us on; target ${J.leg.fromName} on the navigation list to go back.`); pl.save(); }
      S.jumpSaid = J.phase;
    }
    if (r.failed) {
      // the destination can't be resolved: the drive turns back for the system left (its own sky is there)
      pl.comm('Navigation', `The drive can't resolve ${J.leg.toName} (${J.errorCode}). Turning back for ${J.leg.fromName}.`);
      J.stop = { t: 99, s0: J.s, v0: 0 }; J.phase = 'stopped';
      const leg = resumeCross(S, J.leg.otherId, { space: data.space });
      if (leg) crossField(leg);
      return;
    }
    if (r.handover && r.back) { returnCross(S); S.fieldJob = null; if (sh.jumpTo && sh.jumpTo.id === S.systemId) sh.jumpTo = null; sh.event = { kind: 'crossIn', name: S.scene.sys.name }; pl.comm('you', `Back in ${S.scene.sys.name}`); pl.save(); return; }
    if (r.handover) {
      const old = S.scene.sys.name, c = commitCross(S, profile);
      if (!c) return;
      S.fieldJob = null; // (the trip's sky stays for the fade in: let go once it's over, step)
      if (c.lostOn) { pl.comm('Rover bay', `The Beetle was left behind on ${c.lostOn}. The bay is empty: a new one is bought at a station or settlement.`); feedback.push({ kind: 'beetleLost' }); }
      const sc = S.scene, nSt = stationsOf(sc).length;
      sh.event = { kind: 'crossIn', name: sc.sys.name };
      pl.comm('you', `Crossed from ${old} into ${sc.sys.name}: ${sc.bodies.length - 1} world${sc.bodies.length === 2 ? '' : 's'}${nSt === 1 ? `, ${sc.station.name}` : nSt ? `, ${nSt} stations` : ''}`);
      if (S.route && !S.route.stops.some((x) => x.id === c.systemId)) S.route = null; // (a route elsewhere: left behind)
      pl.save();
      return;
    }
    if (r.done) {
      const name = S.scene.sys.name;
      dropCross(S);
      sh.event = { kind: 'crossDone', name, why: r.why || null };
      pl.say(r.why ? `Dropped short of ${r.why}` : `${name}: gravity cross complete`, 3);
      pl.save();
    }
  }
  /** J in a cross: stop it (in a system, back to gravitational cruise; in deep space, a coast to rest), or from rest go on: to the target, or back if the system left is targeted. */
  function crossKey() {
    const S = pl.session, J = S.jump, sh = S.ship;
    if (J.phase === 'stopped') {
      const want = sh.jumpTo && [J.leg.targetId, J.leg.otherId].includes(sh.jumpTo.id) ? sh.jumpTo.id : J.leg.targetId;
      const leg = resumeCross(S, want, { space: data.space });
      if (!leg) return;
      if (!S.jumpField || S.jumpField.fromId !== leg.fromId) crossField(leg); else if (S.fieldJob) S.fieldJob = null;
      S.jumpSaid = 'deep';
      sh.event = { kind: 'cross', name: leg.toName };
      pl.comm('you', `Gravity cross ${leg.targetIsLive ? 'back to' : 'on to'} ${leg.toName}: ${(leg.L / KM_PER_LY).toFixed(2)} ly, about ${mmss(leg.prof.T)}`);
      return;
    }
    const why = crossCancelWhy(S);
    if (why) return pl.say(why, 2);
    const r = cancelCross(S);
    if (r === 'dropped') { S.fieldJob = null; pl.comm('you', 'Gravity cross cancelled: gravitational cruise'); pl.say('Gravity cross cancelled', 2); pl.save(); }
    else if (r === 'coasting') pl.say('Gravity cross stopped: coasting to rest in deep space', 3);
  }

  const tunnelColor = () => (pl.session.ship.jumpTo && data.space.starClasses[pl.session.ship.jumpTo.cls] ? data.space.starClasses[pl.session.ship.jumpTo.cls].color : '#cfe0ff');
  return { arrive, placeArrival, startJump, chargeWarm, jumpStep, abortTrip, tunnelColor };
}
