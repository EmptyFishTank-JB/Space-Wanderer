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
import { jumpFieldJob } from '../../flight/gpu-jump.js';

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
    const why = abortWhy(pl.session);
    if (why) return pl.say(why, 2);
    abortJump(pl.session);
    pl.session.fieldJob = null; // (the trip's sky stays for the fade back in)
    pl.comm('you', 'Jump aborted: dropped back out where we went in');
    pl.say('Jump aborted', 2.5);
    pl.save();
  }

  const tunnelColor = () => (pl.session.ship.jumpTo && data.space.starClasses[pl.session.ship.jumpTo.cls] ? data.space.starClasses[pl.session.ship.jumpTo.cls].color : '#cfe0ff');
  return { arrive, placeArrival, startJump, chargeWarm, jumpStep, abortTrip, tunnelColor };
}
