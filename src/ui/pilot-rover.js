// The rover's side of the pilot (split out of src/ui/pilot.js): the Beetle fitted as the ship has it, its kits swapped
// aboard, its work each frame (gathering, an engineer mending it), the ship called down beside it, what it brought home
// unloaded into the hold, and its wave scanner. Made by roverOps(env) with what it needs from the pilot: env.session
// (the flight now: a getter), env.profile, and the pilot's own say, comm, save, now, fmtDist, W, portPoint, cargoMax,
// shipType and sound.
import { v3, solid, wetAt } from '../flight/world3d.js';
import { SPEC, placeOnGround, toWorld } from '../flight/craft.js';
import { ROVER_UTILITIES } from '../flight/rover-cab.js';
import { BEETLE_KITS, kitOf as beetleKit, roofOf, nextKit, nextRoof, beetleSpec, gatherStep, unload, takeLeft, putLeft } from '../flight/beetle.js';
import { aboard } from '../flight/crew.js';
import { damageFor } from '../flight/career.js';
import { recallWhy, jumpWarning } from '../flight/rover-parked.js';

export function roverOps(env) {
  const { say, comm, save, now, fmtDist, W, portPoint, cargoMax, shipType, sound } = env;
  /**
   * The Beetle as the ship has it fitted (beetle.js): its roof kit and its rear kit, the handling that goes with what's on
   * its deck, what it's gathered, and the crew riding in a passenger pod.
   */
  function beetleFit(r) {
    const sh = env.session.ship;
    r.roverUtility = roofOf(sh.roverUtility); r.roverKit = beetleKit(sh.roverKit);
    r.spec = beetleSpec(SPEC.rover, r.roverKit);
    [r.samples, sh.beetleLeft] = takeLeft(sh.beetleLeft, r.roverKit); // (what wouldn't fit in the hold last time, on this kit still; the others' stay theirs)
    r.crewAlong = r.roverKit === 'passenger' ? aboard(env.profile, shipType().id).slice(0, BEETLE_KITS.passenger.seats).map((x) => ({ name: x.name, role: x.role, skill: x.skill })) : [];
  }
  /** The Beetle's rear kit at work, for the HUD's flags: how full the pallet or lab is and why it isn't gathering; who's riding in the pod. */
  function beetleLine(r) {
    const k = beetleKit(r.roverKit), K = BEETLE_KITS[k];
    if (K.item) { const n = (r.samples || 0); return `${K.name.toUpperCase()} ${n >= K.cap ? 'FULL' : `${n.toFixed(1)}/${K.cap}`}${r.gatherWhy && r.gatherWhy !== 'full' ? ` · ${r.gatherWhy === 'moving' ? 'STOP TO GATHER' : r.gatherWhy.toUpperCase()}` : r.gatherRate > 0 ? ' · GATHERING' : ''}`; }
    if (k === 'passenger') return `POD: ${(r.crewAlong || []).length ? r.crewAlong.map((x) => x.name.toUpperCase()).join(', ') : 'EMPTY'}`;
    return null;
  }
  /** Swap the Beetle's rear kit (or its roof kit) aboard: only while it's up its lift. */
  function swapBeetle(which, dir = 1) {
    const sh = env.session.ship;
    if (env.session.rover) return say('The rover is out: swap its kit once it\'s back up its lift', 2);
    if (which === 'roof') { sh.roverUtility = nextRoof(sh.roverUtility, dir); sound.play('clamp'); save(); return say(`Roof kit fitted: ${ROVER_UTILITIES[roofOf(sh.roverUtility)]}`, 2); }
    sh.roverKit = nextKit(sh.roverKit, dir); sound.play('clamp'); save();
    return say(`Rear kit fitted: ${BEETLE_KITS[beetleKit(sh.roverKit)].name}`, 2);
  }
  /** The Beetle at work, each frame it's out: its pallet or lab gathering while it stands still; an engineer riding in its pod mending it. */
  function roverWork(dt) {
    const r = env.session.rover;
    if (!r) return;
    const sc = env.session.scene, body = r.fr.kind === 'spin' ? sc.byId[r.fr.id] : null, K = BEETLE_KITS[beetleKit(r.roverKit)];
    const world = body && { solid: solid(body), geo: (body.b && body.b.signals && body.b.signals.geo) || 0, bio: (body.b && body.b.signals && body.b.signals.bio) || 0 };
    const was = r.samples || 0, g = gatherStep(r.roverKit, was, dt, { world: r.hop > 0 ? null : world, speed: Math.abs(r.speedRover || 0) }); // (off the ground on its thrusters: nothing to gather)
    r.samples = g.have; r.gatherRate = g.rate; r.gatherWhy = g.why;
    if (r.impact) { // (rocks and a hard landing: a knock wears the rover's hull, as the ship's, rockdrive.js)
      const dmg = damageFor(r.impact, true);
      r.impact = 0;
      if (dmg > 0) { r.hull = Math.max(0.05, (r.hull ?? 1) - dmg); say(`Rover hull ${Math.round(r.hull * 100)}%`, 2); }
    }
    if (r.landed) { if (r.landed > 2.5) sound.play('clamp', { k: Math.min(1, r.landed / 10) }); r.landed = 0; } // (down off its thrusters)
    if (K.item && Math.floor(g.have + 1e-9) > Math.floor(was + 1e-9)) { sound.play('scoop'); say(`${K.item.name}: ${Math.floor(g.have + 1e-9)} of ${K.cap} aboard the rover`, 2); }
    const eng = (r.crewAlong || []).find((x) => x.role === 'engineer');
    if (eng && r.hull !== undefined && r.hull < 1) r.hull = Math.min(1, r.hull + (0.0006 + 0.0003 * (eng.skill || 0)) * dt);
  }
  /**
   * Elite's recall: from the rover, far from the ship, ask twice and it lifts off and comes to you, setting down beside
   * you (on firm ground, clear of the sea) a while later, by how far it has to come.
   */
  function recallShip(r, d) {
    const sh = env.session.ship;
    if (env.session.recall) return say(`The ship is on its way: down in ${Math.ceil(env.session.recall.t)} s`, 2);
    if (sh.mode !== 'landed' || sh.fr.kind !== 'spin' || sh.fr.id !== r.fr.id) return say('The ship can\'t come to you from where it is', 2);
    if (!(env.session.recallAsk > now())) { env.session.recallAsk = now() + 4; return say(`The ship is ${fmtDist(d / 1000)} away: again to call it to you`, 3); }
    env.session.recallAsk = 0;
    const t = Math.max(8, Math.min(45, 6 + d / 120));
    env.session.recall = { t };
    comm('Ship', `Lifting off. Down beside you in ${Math.round(t)} seconds.`);
    sound.play('beep', { k: 0.6 });
  }
  /** The ship called to the rover, a step: when it's due, down it comes beside it (to its right, or failing that round it). */
  function recallStep(dt) {
    const R = env.session.recall;
    if (!R) return;
    const r = env.session.rover, sh = env.session.ship, sc = env.session.scene;
    if (!r || sh.mode !== 'landed') { env.session.recall = null; return; }
    if ((R.t -= dt) > 0) return;
    env.session.recall = null;
    const body = sc.byId[r.fr.id];
    const spots = [[0.1, 'r'], [-0.1, 'r'], [-0.1, 'f'], [0.1, 'f'], [0.15, 'r'], [-0.15, 'r']].map(([k, ax]) => v3.norm(v3.add(r.p, v3.mul(r[ax], k))));
    const n = spots.find((m) => !wetAt(body, m)) || v3.norm(r.p);
    placeOnGround(sc, sh, body.id, n, r.f);
    sh.atBase = null; sh.dockBase = null;
    sh.shake = 0.3;
    sound.play('clamp');
    comm('Ship', 'Down beside you. The lift is ready.');
    save();
  }
  /** What the Beetle brought home, into the hold as it goes up its lift (what won't fit stays aboard it, for next time). */
  function unloadBeetle(r) {
    const K = BEETLE_KITS[beetleKit(r.roverKit)];
    if (!K.item) return;
    if (!(r.samples >= 1)) { if (r.samples > 0) env.session.ship.beetleLeft = putLeft(env.session.ship.beetleLeft, r.roverKit, r.samples); return; } // (a part sample stays on its kit for next time)
    env.profile.cargo = env.profile.cargo || [];
    const u = unload(r.roverKit, r.samples, cargoMax() - env.profile.cargo.length);
    env.profile.cargo.push(...u.items);
    if (u.items.length) comm('Rover bay', `${u.items.length} t of ${K.item.name.toLowerCase()} unloaded into the hold${u.left >= 1 ? `; ${Math.floor(u.left)} t more wouldn't fit` : ''}.`);
    else comm('Rover bay', `The hold is full: the ${K.item.name.toLowerCase()} stay on the rover's ${K.name.toLowerCase()}.`);
    env.session.ship.beetleLeft = putLeft(env.session.ship.beetleLeft, r.roverKit, u.left); // (kept with its kit; saved with the rest of the stow: stow())
  }  /**
   * The rover's wave scanner: what's round it within 3 km (the ship, the settlements, a mission's signal, a canister on
   * the ground), each as its bearing off the nose and its strength; and a ping now and then from the strongest, panned
   * to its side, quicker and higher the nearer it is.
   */
  const SCAN_KM = 3;
  function waveScan(rv) {
    const sc = env.session.scene, w = W(rv), out = [];
    const add = (p, c) => { const d = v3.sub(p, w.p), dist = v3.len(d); if (dist > SCAN_KM || dist < 0.005) return; out.push({ a: Math.atan2(v3.dot(d, w.r), v3.dot(d, w.f)), k: 1 - dist / SCAN_KM, c }); };
    if (env.session.ship && env.session.ship.mode === 'landed') add(W(env.session.ship).p, [120, 230, 255]);
    for (const b of sc.bases) add(portPoint(b.id), [240, 200, 120]);
    for (const sg of sc.signals || []) if (sg.p) add(sg.p, [255, 120, 90]);
    for (const l of env.session.loot || []) add(toWorld(sc, l.fr, l.p), [190, 255, 160]);
    const top = out.reduce((m, q) => (!m || q.k > m.k ? q : m), null);
    if (top && env.session.t >= (env.session.scanPingAt || 0)) { sound.ping(Math.sin(top.a), 0.4 + 0.6 * top.k, top.k); env.session.scanPingAt = env.session.t + 1.6 - 1.2 * top.k; }
    return out;
  }

  /**
   * "Recall the rover" for a Beetle left parked: it drives itself home and up its lift, but only with the ship landed within reach of
   * it (rover-parked.js recallWhy); else `sayFn` says the ship must land near it. True when it went.
   */
  function recallRover(sayFn = say) {
    const why = recallWhy(env.session, W);
    if (why) { sayFn(why, 3.5); return false; }
    env.stow('rover');
    return true;
  }
  /**
   * The warp jump asked for with the Beetle still parked somewhere in the system: the first press says it will be left behind and
   * asks again (the same button, within 6 s, so a controller does it too); the second goes. True when the jump may go.
   */
  function jumpGate() {
    const s = env.session, warn = jumpWarning(s);
    if (!warn) return true;
    if ((s.jumpAsk || 0) > now()) { s.jumpAsk = 0; return true; }
    s.jumpAsk = now() + 6;
    say(warn, 6);
    comm('Ship', `${warn} Press the jump again to leave it, or carry on.`);
    sound.play('beep', { k: 0.5 });
    return false;
  }

  return { beetleFit, beetleLine, swapBeetle, roverWork, recallShip, recallStep, unloadBeetle, waveScan, recallRover, jumpGate, SCAN_KM };
}
