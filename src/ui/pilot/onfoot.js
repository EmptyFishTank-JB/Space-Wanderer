// The pilot's hand-offs to and from the walk (split out of src/ui/pilot.js): a shipyard ship's inside, a built hull's own controls worked on foot
// (src/ships/), a job inside a port (src/walk/site.js, src/ui/infiltrate.js), the station's concourse, the spire's promenade and keel, the ocean station's
// moon pool, the kiosk and the people to talk to, out onto the ground and back aboard, the skiff and the rover stowed, the helm taken, and the walk's
// hooks (the actions on offer where you stand, whether you fly, the hull's state).
// Made by onFootOps(pl) (no behavior of its own beyond the code moved here): pl is the pilot's shared object (src/ui/pilot.js), whose getters and setters
// reach the pilot's live state and functions; every name read through it is listed in docs/engine/pilot-split.md.
import { v3, toBody, solid } from '../../flight/world3d.js';
import { aerostatById, tubeLabel } from '../../flight/aerostat.js';
import { makeCraft, dirToWorld, placeOnGround } from '../../flight/craft.js';
import { WALK_CARD } from '../../walk/walk-card.js';
import { concourseLayout } from '../../walk/concourse.js';
import { deployWhy, syncParkedMark } from '../../flight/rover-parked.js';
import { racingOffered } from '../../flight/racinghub.js';
import { promenadeLayout, promenadeSpot, wedgeOf, RING as PROM_RING } from '../../walk/promenade.js';
import { keelLayout, keelSpot, keelArrival } from '../../walk/keel.js';
import { moonpoolLayout, moonpoolSpot, moonpoolArrival } from '../../walk/moonpool.js';
import { seaSample } from '../../flight/sea.js';
import { interiorLayout } from '../../walk/shipint.js';
import { siteLayout, OPS } from '../../walk/site.js';
import { kitOf } from '../../walk/fight.js';
import { fmtDist } from '../../flight/hud.js';
import { activeShip } from '../../flight/shiptypes.js';
import { hullOf } from '../../ships/index.js';
import { cabinState, useControl, stepCabin, readyToFly, aboardThroughLock, LIGHT as CABIN_LIGHT } from '../../ships/controls.js';
import { BEETLE_KITS, BEETLE_NAME, kitOf as beetleKit } from '../../flight/beetle.js';
import { heard, PARLEY } from '../../aliens/tongue.js';
import { spend, adjustStanding } from '../../flight/career.js';
import { goalPoint } from '../../flight/missions.js';
import { TABS } from '../../flight/panels.js';
import { shipModules, powerUse } from '../../flight/shipsys.js';

export function onFootOps(pl) {
  const { walk, game, sound, world, hooks, walker, siteRun, bridge, seat, seatYaw, SKIFF_AT, ROVER_AT, lock, HATCH, profile, feedback } = pl; // (the pilot's own objects, fixed for its life)
  // ───────── a shipyard ship's inside: a few rooms on one deck ─────────
  const interiorName = () => `shipint:${pl.shipType().id}`;
  const SEAT_EYE = 1.2; // m over the deck, sitting at the helm
  const inInterior = () => walk.place.startsWith('shipint:');
  /** Into the small ship's rooms, at a spot (the seat, the airlock, the rover bay). */
  function enterInterior(spot = 'seat') {
    const L = interiorLayout(pl.shipType());
    walk.setPlace(interiorName(), L);
    const BH = builtHull();
    if (BH && spot === 'lock') aboardThroughLock(cabinSt());
    if (BH) { cabinPose(0); const w = walk.here.walker, sp = L.spots[spot] || L.spots.seat; w.place(sp.room, sp.x, sp.y); w.yaw = sp.yaw || 0; w.pitch = 0; pl.placeCrew(); return; }
    // the cockpit's forward wall is open on its cockpit: the console, the canopy's frame and the system outside,
    // all as they are from the seat (drawn with the view outside: see cockpitFor), with no mullions of the room's own
    const ck = walk.here.world.rooms[L.spots.seat.room];
    if (ck && ck.openings && ck.openings.x1 && !ck.openings.x1.some((o) => o.kind === 'canopy')) ck.openings.x1.push({ kind: 'canopy', bare: true, s0: 0.2, s1: ck.y[1] - ck.y[0] - 0.2, z0: 0.3, z1: ck.h - 0.12, win: { id: 'glass:canopy', name: 'Canopy', info: 'The console and the canopy over it, and the system beyond.' } });
    const w = walk.here.walker, sp = L.spots[spot] || L.spots.seat;
    w.place(sp.room, sp.x, sp.y); w.yaw = sp.yaw || 0; w.pitch = 0;
    pl.placeCrew();
  }
  // ───────── a hull built from its own parts (src/ships/): its own controls, worked on foot ─────────
  const builtHull = () => { const T = pl.shipType(); return T.cabin ? hullOf(T.cabin) : null; };
  const cabinSt = () => { const H = builtHull(); return H ? cabinState(activeShip(profile), H.ACTIONS) : null; };
  /** The control in reach: within its radius, in its room, more or less ahead of you. */
  function controlNear(wk) {
    const H = builtHull();
    if (!H || !wk.room) return null;
    let best = null, bd = Infinity;
    for (const a of H.cabin().interactions) {
      if (a.room !== wk.room.id) continue;
      const dx = a.point[0] - wk.x, dy = a.point[1] - wk.y, d = Math.hypot(dx, dy);
      if (d > (a.radius || 1.4)) continue;
      const ahead = (dx * Math.cos(wk.yaw) + dy * Math.sin(wk.yaw)) / (d || 1);
      if (d > 0.6 && ahead < 0.2) continue;
      if (d - ahead * 0.4 < bd) { bd = d - ahead * 0.4; best = a; }
    }
    return best;
  }
  /** What a readout shows, from the ship itself: the chart desk's pages, the recycler, the breaker, the coolant. */
  function cabinReadout(id, st) {
    const c = pl.session && pl.session.ship, T = pl.shipType();
    if (id === 'nav') {
      if (!pl.session) return 'The chart desk is dark.';
      if (st.nav === 'LOCAL') { const n = pl.session.traffic.length + pl.session.fighters.length, t = pl.session.target && pl.targetInfo(pl.session.target); return `Local: ${n} ship${n === 1 ? '' : 's'} on the plot.${t ? ` Target ${t.name}, ${fmtDist(v3.len(v3.sub(t.p, pl.W(c).p)))}.` : ''}`; }
      if (st.nav === 'SALVAGE') { const held = (profile.cargo || []).length; return `Salvage manifest: ${held} of ${pl.cargoMax()} t in the hold. ${pl.session.loot.length ? `${pl.session.loot.length} thing${pl.session.loot.length === 1 ? '' : 's'} adrift nearby to recover.` : 'Nothing adrift nearby.'}`; }
      const r = pl.session.route;
      return r ? `Route: ${r.name}, ${r.stops.length - 1} jump${r.stops.length > 2 ? 's' : ''}, next ${(r.stops[1] || r.stops[0]).name}.` : 'Route: none plotted. The galaxy map plots one.';
    }
    if (id === 'life_support') return { CREW: 'Recycler, crew profile: oxygen 21%, CO2 0.4%, the water loop 96%.', ECO: 'Recycler, economy: scrubbing slower, the reserve bottle spared. Oxygen 20%.', PURGE: 'Recycler purging: the cabin air flushed through the scrubbers. Oxygen 22%.' }[st.life];
    if (id === 'breaker') {
      if (!c) return `Bus: hotel loads on the ${st.bus === 'MAIN' ? 'main' : 'auxiliary'} bus.`;
      const P = powerUse(shipModules(profile, c, T), T.plant);
      return `Hotel loads on the ${st.bus === 'MAIN' ? 'main' : 'auxiliary'} bus. Power ${P.used.toFixed(1)} of ${P.cap} MW in use.`;
    }
    if (id === 'coolant') return `Coolant on the ${st.coolant === 'PRIMARY' ? 'primary loop' : 'bypass'}. Ship heat ${Math.round(((c && c.heat) || 0) * 100)}%.`;
    return '';
  }
  /** How the hull stands, for drawing it: its controls, its lights, the star, the gear, the scoop, the control in reach. */
  function cabinPose(dt) {
    const H = builtHull();
    if (!H || !inInterior()) return;
    const st = cabinSt(), wk = walk.here.walker, world = walk.here.world, c = pl.session && pl.session.ship;
    if (stepCabin(st, pl.now())) { sound.play('clamp'); walk.say(st.pressure === 'VACUUM' ? 'The lock is at vacuum.' : 'The lock is at cabin pressure.', 2.5); }
    const hatch = world.doors.find((d) => d.seal);
    if (hatch) hatch.wantOpen = st.inner === 'OPEN';
    let sun = null;
    if (c) { const w = pl.W(c), L = v3.norm(v3.mul(w.p, -1)); sun = [v3.dot(L, w.f), v3.dot(L, w.r), v3.dot(L, w.u)]; }
    const page = !c ? 'DIAGNOSTIC' : c.mode === 'docked' || c.mode === 'landed' ? 'DIAGNOSTIC' : c.gear ? 'APPROACH' : 'TRIM';
    world.pose = { state: { ...st, pilot: page, pressure: st.cycleTo ? 'VACUUM' : st.pressure }, light: CABIN_LIGHT[st.lighting] ?? 1, sun, gear: c ? !!c.gear || c.mode === 'landed' || c.mode === 'docked' : true, scoop: !!(c && c.hatch), vector: (c && c.vector) || 0, roll: c && c.rot ? c.rot[2] / ((c.spec && c.spec.rates[2]) || 1) : 0, near: (controlNear(wk) || {}).id };
    void dt;
  }
  /** What E does at a built hull's controls; and through its collar, once it's open, what lies beyond. */
  function builtActions(s, wk, out) {
    const st = cabinSt(), a = controlNear(wk), sh = pl.session && pl.session.ship, H = builtHull();
    if (a) {
      const A = H.ACTIONS.actions[a.action] || {}, pos = A.state && A.state !== 'pilot' ? st[A.state] : null;
      out.push({ key: 'E', label: a.action === 'pilot' ? 'TAKE THE HELM' : `${a.label.toUpperCase()}${pos ? `: ${pos}` : ''}`, run: () => {
        const r = useControl(st, H.ACTIONS, a.action, { docked: !!(sh && sh.mode === 'docked'), t: pl.now() });
        if (r.helm) return takeHelm(s);
        sound.play('clamp');
        walk.say(r.readout ? cabinReadout(r.readout, st) : r.say, 4);
        pl.save();
      } });
    }
    // the collar open: out of it, to wherever the ship is
    const sp = H.cabin().spots.outer;
    if (st.outer === 'OPEN' && wk.room.id === sp.room && Math.hypot(wk.x - sp.x, wk.y - sp.y) < 1.4 && sh) {
      tunnelAction(out);
      if (sh.mode === 'docked' && pl.session.scene.station) out.push({ key: 'E', label: 'DOWN THE GANGWAY TO THE CONCOURSE', run: () => goConcourse(s) });
      else if (spireDocked()) out.push({ key: 'E', label: tubeTo(), run: () => goConcourse(s) });
      else out.push({ key: 'E', label: sh.mode === 'landed' && sh.fr.kind === 'spin' ? 'OUT THROUGH THE COLLAR (EVA)' : 'THE COLLAR (LAND FIRST)', run: () => goOutside(s) });
    }
    return out;
  }
  /** What E does in there: the helm at the seat, the outer hatch in the airlock, the rover in its bay. */
  function interiorActions(s, wk, out) {
    if (builtHull()) return builtActions(s, wk, out);
    const sp = interiorLayout(pl.shipType()).spots, id = wk.room.id, sh = pl.session && pl.session.ship;
    const near = (q, r) => q && id === q.room && Math.hypot(wk.x - q.x, wk.y - q.y) < r;
    if (near(sp.seat, 1.6)) out.push({ key: 'E', label: 'TAKE THE HELM', run: () => takeHelm(s) });
    if (near(sp.outer, 2) && sh) {
      tunnelAction(out);
      if (sh.mode === 'docked' && pl.session.scene.station) out.push({ key: 'E', label: 'STEP OUT ONTO THE CONCOURSE', run: () => goConcourse(s) });
      else if (spireDocked()) out.push({ key: 'E', label: tubeTo(), run: () => goConcourse(s) });
      else out.push({ key: 'E', label: sh.mode === 'landed' && sh.fr.kind === 'spin' ? 'GO OUTSIDE (EVA)' : 'THE OUTER HATCH (LAND FIRST)', run: () => goOutside(s) });
    }
    if (sp.roverbay && near(sp.roverbay, 2.6) && sh) {
      if (pl.session.rover) out.push({ key: 'E', label: 'RECALL THE ROVER', run: () => { if (pl.recallRover(walk.say)) walk.say('The rover drives itself home and up its lift', 3); } });
      else out.push({ key: 'E', label: deployWhy(profile) ? 'NO ROVER ABOARD (BUY ONE AT A PORT)' : !pl.roverBlocked() ? 'BOARD THE ROVER' : sh.mode === 'landed' ? 'THE ROVER (NO GROUND HERE)' : 'THE ROVER (LAND FIRST)', run: () => pl.boardRover(s) });
      if (!pl.session.rover) out.push({ key: 'Q', label: `REAR KIT: ${BEETLE_KITS[beetleKit(sh.roverKit)].name.toUpperCase()} (SWAP)`, run: () => { pl.swapBeetle('kit'); walk.say(`Rear kit: ${BEETLE_KITS[beetleKit(sh.roverKit)].name}`, 2.5); } });
    }
    return out;
  }

  // ───────── a job inside a port, on foot ─────────
  /** The job you have inside this port (in this system, not done yet), or null. */
  const jobInside = (portId) => profile.missions.find((m) => m.kind === 'infiltrate' && m.stage === 'go' && !m.done && m.dest.id === portId && m.system === pl.session.systemId) || null;
  /** Landed at a settlement with a job inside: the service tunnel up from the pads, from the ship's hatch. */
  function tunnelAction(out) {
    const sh = pl.session && pl.session.ship, m = sh && sh.mode === 'landed' && sh.atBase && jobInside(sh.atBase);
    if (m) out.push({ key: 'E', label: `THE SERVICE TUNNEL: ${OPS[m.op].name.toUpperCase()}`, run: () => goSite(m, 'ship') });
    // a derelict alongside: stopped within a kilometer of it, the collar reaches
    const d = sh && profile.missions.find((x) => x.kind === 'derelict' && x.stage === 'go' && !x.done && x.system === pl.session.systemId);
    if (d && sh.mode === 'normal') {
      const gap = v3.len(v3.sub(pl.W(sh).p, goalPoint(pl.session.scene, d))), slow = v3.len(sh.v) < 0.02;
      if (gap < 1.0 && slow) out.push({ key: 'E', label: `BOARD THE ${d.hulk.name.toUpperCase()}`, run: () => goSite(d, 'ship') });
      else if (gap < 5) out.push({ key: 'E', label: gap < 1.0 ? 'BOARDING: STOP THE SHIP FIRST' : 'BOARDING: WITHIN A KILOMETER', run: () => walk.say(`The collar reaches a hull within a kilometer, with the ship still. You're ${gap < 1 ? 'close enough' : `${gap.toFixed(1)} km off`}.`, 4) });
    }
  }
  /** Into the site, from the concourse's service lock or the ship's hatch; back there after. */
  function goSite(m, from) {
    const port = m.kind === 'derelict' ? { id: m.id, name: m.hulk.name, faction: null, kind: 'derelict' } : { id: m.dest.id, name: m.dest.name, faction: m.dest.faction, kind: m.dest.kind };
    const layout = siteLayout({ seed: pl.session.seed, port, op: m.kind === 'derelict' ? 'recorder' : m.op, level: m.level, id: m.id, who: m.who, what: m.what });
    sound.play('clamp');
    // (its entry is a checkpoint: a flight saved while you're in there comes back to this, the same encounter)
    pl.session.siteCheckpoint = { id: m.id, from, tries: (m.tries || 0) + 1 };
    siteRun.start({ layout, kit: kitOf(profile), mission: m, seed: (pl.session.seed * 31 + (m.tries = (m.tries || 0) + 1)) >>> 0, onEnd: (res) => siteDone(m, res, from) });
  }
  /** Out of the site, however it went: back where you came in, and the job as it now stands. */
  function siteDone(m, res, from) {
    pl.session.siteCheckpoint = null;
    const st = pl.session.scene.station;
    if (from === 'concourse' && st && pl.session.ship.mode === 'docked') {
      walk.setPlace(`concourse:${st.id}`, concourseLayout(st, pl.session.seed));
      const w = walk.here.walker; w.place('cc_service', 30, -6); w.yaw = Math.PI / 2; w.pitch = 0;
    } else if (!pl.survey()) enterInterior('lock');
    else { walk.setPlace('ship'); const r = world.rooms.airlock; if (r) { walker.place('airlock', (r.x[0] + r.x[1]) / 2, r.y[0] + 1.4); walker.yaw = Math.PI / 2; } }
    pl.placeCrew();
    sound.play('clamp');
    if (res.alarm && m.dest) { adjustStanding(profile, m.dest.faction, -3); pl.comm(m.dest.name, 'Security alert: an intruder on the restricted decks. All ships, report anything unusual.'); }
    const wreck = m.kind === 'derelict';
    if (res.how === 'done' && res.goal && wreck) {
      m.done = true;
      walk.say(`Back aboard with the ${m.hulk.name}'s flight recorder, the collar sealed behind you. ${m.issuer.name} pays ${m.reward.toLocaleString('en-US')} CR for it.`, 6);
    } else if (res.how === 'down' && wreck) {
      profile.missions = profile.missions.filter((x) => x !== m); profile.failed++; adjustStanding(profile, m.issuer.faction, -2);
      walk.say('Your suit\'s medical cut in and its servos walked you back to the collar. You\'re alive. The job isn\'t: the brood has the hulk.', 7);
    } else if (res.how === 'done' && res.goal) {
      m.done = true;
      if (!res.seen) { m.reward = Math.round((m.reward * 1.25) / 100) * 100; m.clean = true; }
      walk.say(`Out${res.seen ? '' : ', unseen'}. ${m.op === 'rescue' ? `${m.who} is with you. ` : ''}Back to ${m.issuer.name} for the ${m.reward.toLocaleString('en-US')} CR.`, 6);
    } else if (res.how === 'down') {
      const fine = Math.min(profile.credits, 2000 + m.level * 1000);
      profile.credits -= fine;
      profile.missions = profile.missions.filter((x) => x !== m); profile.failed++; adjustStanding(profile, m.issuer.faction, -2);
      walk.say(`Security dragged you out to the pads and fined you ${fine.toLocaleString('en-US')} CR. The job's off.`, 7);
    } else walk.say('You came out with the job undone. It\'s still yours until it runs out.', 5);
    pl.save();
  }

  // ───────── the station's concourse ─────────
  /** Down the gangway from the pad onto the station's concourse. */
  function goConcourse(s) {
    if (!pl.session) { const why = pl.start(s); if (why) return walk.say(why, 4); }
    if (spireDocked()) return goPromenade();
    if (pl.oceanHere()) return goMoonpool();
    const st = pl.session.scene.station;
    if (!st || pl.session.ship.mode !== 'docked') return walk.say('Dock at a station first', 3);
    const name = `concourse:${st.id}`;
    walk.setPlace(name, walk.hasPlace(name) ? null : concourseLayout(st, pl.session.seed)); // (made ahead while docked: concoursePrefetch below)
    pl.placeCrew();
    const w = walk.here.walker;
    w.place('cc_gate', 1.4, 3); w.yaw = 0; w.pitch = 0;
    sound.play('clamp');
    walk.say(`Down the gangway from pad ${pl.session.ship.dock || ''} onto the concourse of ${st.name}`, 4);
  }
  /**
   * The concourse made ahead, docked at a station and still aboard (docs/engine/walk-perf.md, round 2): its layout, its world and view, then its rooms' plating, floors and
   * ceilings and its people's figures, a piece at a time in the browser's idle moments (requestIdleCallback; a timeout so it still comes on a busy machine), so the step down
   * the gangway finds it made and its first frame draws little new. Called each frame (pilot.js hooks.tick); off with the walk's card work (walk-card.js WALK_CARD.on, the "before").
   */
  let pre = null;
  function concoursePrefetch() {
    const s = pl.session, st = s && s.scene && s.scene.station;
    if (!WALK_CARD.on || !st || s.ship.mode !== 'docked' || spireDocked() || pl.oceanHere()) { pre = null; return; }
    const name = `concourse:${st.id}`;
    if (pre && pre.name !== name) pre = null;
    if (pre && (pre.busy || pre.done)) return;
    if (!pre) {
      if (walk.hasPlace(name)) return; // (been there: made already)
      pre = { name, busy: false, done: false, steps: [() => { pre.layout = concourseLayout(st, s.seed); }, () => { const P = walk.buildPlace(name, pre.layout); pre.steps.push(...P.view.prewarmSteps()); }] };
    }
    if (!pre.steps.length) { pre.done = true; return; }
    // (as many steps as the idle moment has room for; one where it came by the timeout, the machine busy)
    const me = pre, run = (dl) => {
      try { do { const f = me.steps.shift(); if (!f || pre !== me) break; f(); } while (dl && !dl.didTimeout && dl.timeRemaining() > 4); } catch (e) { me.steps.length = 0; console.warn('The concourse made ahead stopped:', e); } finally { me.busy = false; }
    };
    me.busy = true;
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 1500 }); else setTimeout(run, 30);
  }
  /** The moon pool's water follows the station's sea: its swell there (the sea the picture draws) at the mission clock. */
  function moonpoolSea(ob) {
    const body = pl.session.scene.byId[ob.bodyId];
    return { sea: (mt) => seaSample(body, ob.nb, mt).h, clock: () => pl.session.mt0 + pl.session.t };
  }
  /** Through the blast door from pad n and in to the ocean station's moon pool concourse, its pad lobby. */
  function goMoonpool() {
    const ob = pl.oceanHere(), pad = (pl.session.ship.dockBase && pl.session.ship.dockBase.pad) || 1;
    walk.setPlace(`moonpool:${ob.id}`, moonpoolLayout(ob, pl.session.seed, moonpoolSea(ob)));
    pl.placeCrew();
    const a = moonpoolArrival(pad), w = walk.here.walker;
    w.place('mp_gate', a.x, a.y); w.yaw = a.yaw; w.pitch = 0;
    sound.play('clamp');
    walk.say(`In through the blast door from pad ${pad} onto the moon pool concourse of ${ob.name}. The pool rises and falls with the swell.`, 5);
  }
  /** In the moon pool concourse: the pad's blast door back aboard, the counters, the bar, the terminals (the racing hub's too), the crew board; someone to talk to. */
  function moonpoolActions(s, wk, out) {
    const spot = moonpoolSpot(wk.x, wk.y), sh = pl.session && pl.session.ship;
    if (!spot || spot.kind === 'bar' || spot.kind === 'med') talkAction(out);
    if (!spot) return out;
    if (spot.kind === 'gate') {
      const mine = sh && sh.dockBase ? sh.dockBase.pad : null;
      if (spot.pad === mine) out.push({ key: 'E', label: `BACK ABOARD (PAD ${spot.pad})`, run: backAboard });
      else out.push({ key: 'E', label: `BLAST DOOR: PAD ${spot.pad}`, run: () => walk.say(`The blast door to pad ${spot.pad} stays dogged: there's nothing of yours out there. Yours is pad ${mine || '?'}.`, 4) });
    }
    if (spot.kind === 'board') out.push({ key: 'E', label: 'CONTRACTS TERMINAL', run: () => kiosk('MISSIONS') });
    if (spot.kind === 'race' && pl.session) out.push({ key: 'E', label: 'RACING HUB', run: () => { const sc = pl.session.scene; if (!racingOffered(sc, { id: pl.session.at, kind: 'base' })) return walk.say('The terminal shows no races from this port.', 3); pl.flying = 'kiosk'; pl.kioskAt = performance.now(); pl.hub.open(0); } });
    if (spot.kind === 'market') out.push({ key: 'E', label: 'THE MARKET STALL', run: () => kiosk('MARKET') });
    if (spot.kind === 'outfit') out.push({ key: 'E', label: 'THE OUTFITTER', run: () => kiosk('OUTFIT') });
    if (spot.kind === 'crew') out.push({ key: 'E', label: 'THE CREW BOARD', run: () => kiosk('CREW') });
    if (spot.kind === 'bar') out.push({ key: 'E', label: 'A DRINK AT THE LOW TIDE (12 CR)', run: () => {
      if (!spend(profile, 12)) return walk.say('"Credit first, drink after."', 3);
      const rumor = ['The rig crews say the big swells come in sets of seven. Time your jump off the seventh.', 'Somebody put a buoy on the wrong side of the rig last race. The marshals are still arguing.', 'A supply boat lost its tow in the last storm. Half the pool\'s moorings are borrowed.', 'The racers say the third gate in the dark is the one that gets you: the light post is on the wrong side.', 'They hold a water race here every few days. Ask at the terminal beside the market.'][Math.floor(Math.random() * 5)];
      const bt = (walk.here.world.npcs || []).find((q) => q.role === 'bartender'), h = heard(profile, bt && bt.alien && bt.alien.species, rumor);
      pl.save(); walk.say(h.heard ? `You drink. The barkeep leans in: "${h.text}"` : `You drink. The barkeep leans in and says, in ${h.tongue}: "${h.text}" You nod as if you follow.`, 7);
    } });
    return out;
  }
  /** The airlock's line for the tube: where it goes at this aerostat (the carrier's goes to its Keel Gallery, not a promenade). */
  function tubeTo() { return tubeLabel(aerostatById(pl.session.scene, pl.session.ship.spireId || 'sagan')); }
  /** Docked at an aerostat, the boarding tube sealed to the ship: its port, by the tube. */
  function spireDocked() { const p = pl.session && pl.portAt(); return !!p && p.startsWith('spire:'); }
  /** Along the boarding tube and up through the pad's arm into the aerostat's ring promenade, at your pad's gate. */
  function goPromenade() {
    const sp = aerostatById(pl.session.scene, pl.session.ship.spireId || 'sagan'), pad = pl.session.ship.atSpire || 1;
    if (sp.kind === 'carrier') return goKeel(sp, pad);
    walk.setPlace(`promenade:${sp.id}`, promenadeLayout(sp, pl.session.seed));
    pl.placeCrew();
    const w = walk.here.walker, a = [45, 135, 225, 315][pad - 1] * Math.PI / 180, r = PROM_RING.ri + 1.4, x = Math.cos(a) * r, y = Math.sin(a) * r;
    w.place(wedgeOf(a), x, y); w.yaw = a; w.pitch = 0;
    sound.play('clamp');
    walk.say(`Along the boarding tube from pad ${pad} and up through its arm, into the ring promenade of ${sp.name}. Your gate's behind you.`, 5);
  }
  /** Along the boarding tube and down the pad's lift through the truss, into the carrier's Keel Gallery. */
  function goKeel(sp, pad) {
    walk.setPlace(`keel:${sp.id}`, keelLayout(sp, pl.session.seed));
    pl.placeCrew();
    const a = keelArrival(pad), w = walk.here.walker;
    w.place('kg_hall', a.x, a.y); w.yaw = a.yaw; w.pitch = 0;
    sound.play('clamp');
    walk.say(`Along the boarding tube from pad ${pad} and down its lift through the deck's truss, into the Keel Gallery of ${sp.name}. The storm's under the glass.`, 5);
  }
  /** In the carrier's Keel Gallery: your pad's lift back aboard, the counters, the coffee, the crew board; someone to talk to. */
  function keelActions(s, wk, out) {
    const spot = keelSpot(wk.x, wk.y), sh = pl.session && pl.session.ship;
    if (!spot || spot.kind === 'bar') talkAction(out);
    if (!spot) return out;
    if (spot.kind === 'gate') {
      if (sh && spot.pad === sh.atSpire) out.push({ key: 'E', label: `BACK ABOARD (PAD ${spot.pad})`, run: backAboard });
      else out.push({ key: 'E', label: `LIFT: PAD ${spot.pad}`, run: () => walk.say(`The lift to pad ${spot.pad} won't take you: no tube of yours up there. Yours is pad ${sh ? sh.atSpire : '?'}.`, 4) });
    }
    if (spot.kind === 'board') out.push({ key: 'E', label: 'CONTRACTS TERMINAL', run: () => kiosk('MISSIONS') });
    if (spot.kind === 'market') out.push({ key: 'E', label: 'THE MARKET STALL', run: () => kiosk('MARKET') });
    if (spot.kind === 'outfit') out.push({ key: 'E', label: 'THE OUTFITTER', run: () => kiosk('OUTFIT') });
    if (spot.kind === 'crew') out.push({ key: 'E', label: 'THE CREW BOARD', run: () => kiosk('CREW') });
    if (spot.kind === 'bar') out.push({ key: 'E', label: 'A COFFEE AT THE BALLAST CUP (8 CR)', run: () => {
      if (!spend(profile, 8)) return walk.say('"Credit first, coffee after."', 3);
      const rumor = ['The winch crews say something brushed the pod last week, down past the light. Something big.', 'The storm\'s pushing north. If it reaches us, the fans will have to work for their keep.', 'A deep sample fetches three times a shallow one. Nobody wants to fly that low.', 'The spire to the north pays better for water. We pay better for metal.', 'When the lightning\'s close, the whole gallery goes white for a heartbeat. Then the thunder comes up through the floor.'][Math.floor(Math.random() * 5)];
      const bt = (walk.here.world.npcs || []).find((q) => q.role === 'bartender'), h = heard(profile, bt && bt.alien && bt.alien.species, rumor);
      pl.save(); walk.say(h.heard ? `You drink. The barista leans in: "${h.text}"` : `You drink. The barista leans in and says, in ${h.tongue}: "${h.text}" You nod as if you follow.`, 7);
    } });
    return out;
  }
  function backAboard() {
    walk.setPlace('ship');
    if (pl.session && !pl.survey()) { sound.play('clamp'); enterInterior('lock'); walk.say(`Up the gangway and aboard the ${pl.shipType().name}`, 3); return; }
    const r = world.rooms.airlock;
    if (r) { walker.place('airlock', (r.x[0] + r.x[1]) / 2, r.y[0] + 1.4); walker.yaw = Math.PI / 2; walker.pitch = 0; }
    sound.play('clamp');
    walk.say('Back up the gangway and aboard', 3);
  }
  /** Sit down at a terminal: a port's services, over the concourse. */
  function kiosk(tab) {
    pl.flying = 'kiosk'; pl.kioskAt = performance.now(); // (the E that opened it is the same key event the panel's about to see: not a tab change)
    const ready = tab === 'MISSIONS' && pl.session && profile.missions.some((m) => m.ready === pl.session.at);
    pl.panel = { kind: 'services', tab: Math.max(0, TABS.indexOf(ready ? 'HAND IN' : tab)), sel: 0, focus: 'list' };
  }
  /** Somebody you're facing, near enough to talk to: what they've got to say, a line at a time. */
  function talkAction(out) {
    const look = walk.here.view.look;
    if (!look || look.kind !== 'person' || !look.npc || look.dist >= 3 || !(look.npc.lines || []).length) return;
    const q = look.npc;
    out.push({ key: 'E', label: `TALK TO ${q.name.split(',')[0].toUpperCase()}`, run: () => {
      q.said = ((q.said ?? -1) + 1) % q.lines.length;
      // in their own tongue, unless you've the Parley (or they're human)
      const who = q.name.split(',')[0], h = heard(profile, q.alien && q.alien.species, q.lines[q.said]);
      if (h.heard) walk.say(`${who}: "${h.text}"`, 6);
      else walk.say(`${who}, in ${h.tongue}: "${h.text}" (You don't follow a word. An outfitter sells a translator, the ${PARLEY.name}.)`, 7);
      // they stop (a walker on their rounds too) and turn to you while they talk
      const t = performance.now() / 1000; q.talk = q.talk && q.talk.until > t ? { ...q.talk, until: t + 6 } : { start: t, until: t + 6 };
    } });
  }
  /** On an aerostat's promenade: your pad's gate back aboard, the counters, the bar, the crew board; someone to talk to. */
  function promenadeActions(s, wk, out) {
    const spot = promenadeSpot(wk.x, wk.y), sh = pl.session && pl.session.ship;
    if (!spot || spot.kind === 'bar') talkAction(out);
    if (!spot) return out;
    if (spot.kind === 'gate') {
      if (sh && spot.pad === sh.atSpire) out.push({ key: 'E', label: `BACK ABOARD (PAD ${spot.pad})`, run: backAboard });
      else out.push({ key: 'E', label: `GATE ${spot.pad}: PAD ${spot.pad}`, run: () => walk.say(`Gate ${spot.pad} is shut: no tube of yours on pad ${spot.pad}. Yours is gate ${sh ? sh.atSpire : '?'}.`, 4) });
    }
    if (spot.kind === 'board') out.push({ key: 'E', label: 'CONTRACTS TERMINAL', run: () => kiosk('MISSIONS') });
    if (spot.kind === 'market') out.push({ key: 'E', label: 'THE MARKET STALL', run: () => kiosk('MARKET') });
    if (spot.kind === 'outfit') out.push({ key: 'E', label: 'THE OUTFITTER', run: () => kiosk('OUTFIT') });
    if (spot.kind === 'crew') out.push({ key: 'E', label: 'THE CREW BOARD', run: () => kiosk('CREW') });
    if (spot.kind === 'bar') out.push({ key: 'E', label: 'A DRINK AT THE UPDRAFT (15 CR)', run: () => {
      if (!spend(profile, 15)) return walk.say('"Credit\'s no good here till you\'ve got some."', 3);
      const rumor = ['The storm\'s eye drifted west again. The sampling crews follow it like gulls.', 'Something big moves under the clouds, down where the light gives out. The deep crews hear it before they see it.', 'A hauler lost its scoop in the haze last week. Came up with half a ton of ice in the intake.', 'They\'re paying double for deep samples this month. Nobody wants to go that far down.', 'The tube on pad three sways in a crosswind. Don\'t look down.', 'When the lightning gets close, count the seconds. Up here sound runs quick: a second\'s nearly a kilometer.'][Math.floor(Math.random() * 6)];
      const bt = (walk.here.world.npcs || []).find((q) => q.role === 'bartender'), h = heard(profile, bt && bt.alien && bt.alien.species, rumor);
      pl.save(); walk.say(h.heard ? `You drink. The bartender leans in: "${h.text}"` : `You drink. The bartender leans in and says, in ${h.tongue}: "${h.text}" You nod as if you follow.`, 7);
    } });
    return out;
  }
  function concourseActions(s, wk, out) {
    const id = wk.room && wk.room.id;
    const atDesk = ((id === 'cc_board' || id === 'cc_outfit') && wk.y > 12) || (id === 'cc_market' && wk.y > 11.6) || (id === 'cc_lounge' && wk.y < -8.4);
    // (unless you're at a terminal)
    if (!atDesk) talkAction(out);
    if (id === 'cc_market' && wk.y > 11.6) out.push({ key: 'E', label: 'THE MARKET STALL', run: () => kiosk('MARKET') });
    if (id === 'cc_lounge' && wk.y < -8.4) out.push({ key: 'E', label: 'THE CREW BOARD', run: () => kiosk('CREW') });
    if (id === 'cc_gate' && wk.x < 2.6) out.push({ key: 'E', label: `BACK ABOARD (PAD ${pl.session && pl.session.ship.dock ? pl.session.ship.dock : ''})`, run: backAboard });
    if (id === 'cc_service' && wk.y < -8.4) {
      const st = pl.session && pl.session.scene.station, m = st && jobInside(st.id);
      if (m) out.push({ key: 'E', label: `THE SERVICE LOCK: ${OPS[m.op].name.toUpperCase()}`, run: () => goSite(m, 'concourse') });
      else out.push({ key: 'E', label: 'SERVICE LOCK: STAFF ONLY', run: () => walk.say('Staff only. The lock into the restricted decks won\'t open for you without a reason to be there.', 4) });
    }
    if (id === 'cc_board' && wk.y > 12) out.push({ key: 'E', label: 'CONTRACTS TERMINAL', run: () => kiosk('MISSIONS') });
    if (id === 'cc_outfit' && wk.y > 12) out.push({ key: 'E', label: 'THE OUTFITTER', run: () => kiosk('OUTFIT') });
    if (id === 'cc_bar' && wk.y < -7.5) out.push({ key: 'E', label: 'A DRINK (15 CR)', run: () => {
      if (!spend(profile, 15)) return walk.say('"Credit\'s no good here till you\'ve got some."', 3);
      const sc = pl.session.scene, pool = sc.bodies.filter((b) => b.kind !== 'star' && !(b.b && b.b.minor)), pick = pool[Math.floor(Math.random() * pool.length)]; // (a world worth the name, not a rock)
      const rumor = [`Heard there's salvage drifting off ${pick ? pick.name : 'the outer worlds'}. Pirates heard too.`, `A courier went missing between here and ${sc.bases[0] ? sc.bases[0].name : 'the next system'}.`, 'The patrols are short-handed this month. Watch yourself out past the station.', `They're paying well for survey runs out to ${pick ? pick.name : 'the giants'}.`,
        'A hauler came in last week with its hold sealed, and the crew would not say why. The word on the docks is Ossuar.', 'Don\'t take salvage off a derelict that\'s gone quiet. Quiet means something is nesting in it.'][Math.floor(Math.random() * 6)];
      // a bartender of the other peoples tells it in their own tongue, unless you've the Parley
      const bt = (walk.here.world.npcs || []).find((q) => q.role === 'bartender'), h = heard(profile, bt && bt.alien && bt.alien.species, rumor);
      pl.save(); walk.say(h.heard ? `You drink. The bartender leans in: "${h.text}"` : `You drink. The bartender leans in and says, in ${h.tongue}: "${h.text}" You nod as if you follow.`, 7);
    } });
    return out;
  }

  /** Out through the airlock and down its ladder: on foot on the ground beside the ship. */
  function goOutside(s) {
    if (!pl.session) { const why = pl.start(s); if (why) return walk.say(why, 4); }
    const sh = pl.session.ship;
    if (sh.mode !== 'landed' || sh.fr.kind !== 'spin') return walk.say(sh.mode === 'docked' ? 'Docked: the hangar is no place for a walk. Land on a world first' : 'The outer hatch opens only with the ship down on a world', 3.5);
    const body = pl.session.scene.byId[sh.fr.id];
    // no ground to stand on: a giant's air, high over its clouds (an aerostat's pad is reached by its boarding tube)
    if (!body || !solid(body)) return walk.say(sh.atSpire ? `The hatch stays shut: outside is thin hydrogen at -110 C, ${(aerostatById(pl.session.scene, sh.spireId || 'sagan') || { altKm: 18 }).altKm} km over the clouds. Request docking for the boarding tube` : 'The hatch stays shut: there is no ground out there, only a giant\'s air', 4);
    const e = makeCraft('suit', [0, 0, 0]);
    const P = hatchPoint(), n = toBody(body, v3.norm(v3.sub(P, body.c)));
    const out = v3.mul(pl.W(sh).r, -1); // away from the ship, out of the port side
    placeOnGround(pl.session.scene, e, body.id, n, dirFromW(body, out));
    e.o2 = 1; e.hz = 0; e.look = -0.05; e.v = [0, 0, 0];
    pl.session.suit = e;
    pl.flying = 'suit';
    sound.play('clamp');
    pl.comm('you', `Out on ${body.name}. Gravity ${(body.g / 9.81).toFixed(2)} g, ${body.atmosphere ? `${body.atmosphere} air` : 'no air'}. Suit sealed.`);
  }
  const dirFromW = (body, d) => toBody(body, d);
  const hatchPoint = () => (pl.survey() ? pl.shipPoint(HATCH) : pl.shipPoint(pl.shipType().hatch || [0, -15, -1]));
  function comeAboard(why) {
    pl.session.suit = null; pl.flying = null; pl.panel = null;
    pl.session.roverFromHelm = false; // (a Beetle left parked: recalled later, you are not sent back to a helm you left)
    if (!pl.survey()) { sound.play('clamp'); enterInterior('lock'); walk.say(why || 'Back aboard: the outer hatch cycles shut behind you', 3); return; }
    const r = world.rooms.airlock;
    if (r) { walker.place('airlock', (r.x[0] + r.x[1]) / 2, r.y[0] + 1.2); walker.yaw = Math.PI / 2; walker.pitch = 0; }
    sound.play('clamp');
    walk.say(why || 'Back aboard: the outer hatch cycles shut behind you', 3);
  }
  /** Back aboard with a vehicle: its cargo unloaded, it gone from the flight, you where it leaves you; saved once, whole. */
  function stow(kind) {
    const out = stowSteps(kind);
    pl.save();
    return out;
  }
  function stowSteps(kind) {
    if (kind === 'rover' && pl.session.rover) pl.unloadBeetle(pl.session.rover);
    if (kind === 'rover') feedback.push({ kind: 'beetleStowed', helm: !!pl.session.roverFromHelm });
    pl.session[kind] = null;
    if (kind === 'rover') syncParkedMark(pl.session, true); // (back up its lift: no longer parked, its waypoint goes)
    pl.flying = null; pl.panel = null;
    // sent out from the helm: back to the helm when it's up its lift
    if (kind === 'rover' && pl.session.roverFromHelm) {
      pl.session.roverFromHelm = false;
      if (!pl.survey()) enterInterior('seat');
      pl.flying = 'ship'; seatWalker();
      return pl.say(`The ${BEETLE_NAME} is back up its lift: you're at the helm`, 3);
    }
    if (!pl.survey()) { enterInterior(kind === 'rover' ? 'roverbay' : 'seat'); walk.say(kind === 'rover' ? 'The rover is back up its lift' : 'Back aboard', 3); return; }
    const room = kind === 'skiff' ? 'flyerbay' : 'roverbay', at = kind === 'skiff' ? SKIFF_AT : ROVER_AT;
    const r = world.rooms[room];
    if (r) { walker.place(room, Math.max(r.x[0] + 0.6, Math.min(r.x[1] - 0.6, at[0] - 5)), Math.max(r.y[0] + 0.6, Math.min(r.y[1] - 0.6, at[1]))); walker.yaw = 0; walker.pitch = -0.1; }
    walk.say(kind === 'skiff' ? 'The skiff is back in its bay' : 'The rover is back up its lift', 3);
  }
  function takeHelm(s) {
    if (!pl.session) { const why = pl.start(s); if (why) return walk.say(why, 4); }
    if (builtHull()) { const done = readyToFly(cabinSt()); if (done) walk.say(`Ready to fly: ${done}.`, 3.5); pl.save(); }
    pl.flying = 'ship';
    seatWalker();
  }
  function seatWalker() {
    if (!bridge) return;
    walker.place('bridge', seat[0], seat[1]);
    walker.crouch = false;
    const L = pl.session && pl.session.look && pl.session.look.on ? pl.session.look : null; // free look turns your head in the seat
    walker.yaw = seatYaw - (L ? L.yaw : 0); walker.pitch = 0.02 + (L ? L.pitch : 0);
  }
  /** Near enough the ship to come aboard: the skiff under its bay, the rover at its lift. */
  function roverLift(c) {
    const w = pl.W(c), delta = v3.sub(pl.liftPoint(), w.p);
    const distance = v3.len(delta) * 1000;
    const bearing = Math.atan2(v3.dot(delta, w.r), v3.dot(delta, w.f)) * 180 / Math.PI;
    return { distance, bearing, canSwap: distance < 12 && Math.abs(c.speedRover) < .00025 };
  }
  function nearHome(c) {
    const sc = pl.session.scene, cw = pl.W(c).p;
    const home = c.kind === 'skiff' ? pl.bayPoint() : c.kind === 'suit' ? hatchPoint() : pl.liftPoint();
    const d = v3.len(v3.sub(cw, home)) * 1000;
    const rv = c.kind === 'rover' ? Math.abs(c.speedRover) * 1000 : c.kind === 'suit' ? 0 : v3.len(v3.sub(dirToWorld(sc, c.fr, c.v), dirToWorld(sc, pl.session.ship.fr, pl.session.ship.v))) * 1000;
    return { d, ok: d < (c.kind === 'skiff' ? 30 : c.kind === 'suit' ? 7 : 35) && rv < 6, rv };
  }

  // the walk's E and Q, at the helm and beside the vehicles
  hooks.actions = (s, wk) => {
    const out = [];
    if (wk.mode !== 'room' || !wk.room) return out;
    if (walk.place.startsWith('site:')) return siteRun.actions(wk, out);
    const id = wk.room.id;
    const near = (p, r) => Math.hypot(wk.x - p[0], wk.y - p[1]) < r;
    if (id === 'bridge' && near(seat, 1.4)) {
      out.push({ key: 'E', label: 'TAKE THE HELM', run: () => takeHelm(s) });
      if (pl.session && !game) out.push({ key: 'Q', label: 'HAND BACK TO THE AUTOPILOT', run: pl.end });
    }
    if (id === 'flyerbay' && near(SKIFF_AT, 5.5)) {
      if (pl.session && pl.session.skiff) out.push({ key: 'E', label: 'RECALL THE SKIFF', run: () => { stow('skiff'); walk.say('The skiff flies itself home and into its bay', 3); } });
      else out.push({ key: 'E', label: 'BOARD THE SKIFF', run: () => pl.boardSkiff(s) });
    }
    if (walk.place === 'ship' && id === 'airlock' && lock && wk.y < lock.y[0] + 1.8) {
      const docked = pl.session && pl.session.ship.mode === 'docked' && pl.session.scene.station;
      tunnelAction(out);
      if (docked) out.push({ key: 'E', label: 'STEP OUT ONTO THE CONCOURSE', run: () => goConcourse(s) });
      else if (pl.oceanHere()) out.push({ key: 'E', label: 'THROUGH THE BLAST DOOR TO THE MOON POOL CONCOURSE', run: () => goConcourse(s) });
      else if (spireDocked()) out.push({ key: 'E', label: tubeTo(), run: () => goConcourse(s) });
      else out.push({ key: 'E', label: pl.session && pl.session.ship.mode === 'landed' && pl.session.ship.fr.kind === 'spin' ? 'GO OUTSIDE (EVA)' : 'THE OUTER HATCH (LAND FIRST)', run: () => goOutside(s) });
    }
    if (walk.place.startsWith('concourse')) return concourseActions(s, wk, out);
    if (walk.place.startsWith('promenade')) return promenadeActions(s, wk, out);
    if (walk.place.startsWith('keel')) return keelActions(s, wk, out);
    if (walk.place.startsWith('moonpool')) return moonpoolActions(s, wk, out);
    talkAction(out); // your crew, aboard
    if (inInterior()) return interiorActions(s, wk, out);
    if (id === 'roverbay' && near(ROVER_AT, 5)) {
      if (pl.session && pl.session.rover) out.push({ key: 'E', label: 'RECALL THE ROVER', run: () => { if (pl.recallRover(walk.say)) walk.say('The rover drives itself back and up its lift', 3); } });
      else out.push({ key: 'E', label: deployWhy(profile) ? 'NO ROVER ABOARD (BUY ONE AT A PORT)' : pl.session && !pl.roverBlocked() ? 'BOARD THE ROVER' : pl.session && pl.session.ship.mode === 'landed' ? 'THE ROVER (NO GROUND HERE)' : 'THE ROVER (LAND FIRST)', run: () => pl.boardRover(s) });
      // the bay's console: the Beetle's rear kit swapped while it's up its lift
      if (pl.session && !pl.session.rover) out.push({ key: 'Q', label: `REAR KIT: ${BEETLE_KITS[beetleKit(pl.session.ship.roverKit)].name.toUpperCase()} (SWAP)`, run: () => { pl.swapBeetle('kit'); walk.say(`Rear kit: ${BEETLE_KITS[beetleKit(pl.session.ship.roverKit)].name}`, 2.5); } });
    }
    return out;
  };
  hooks.flying = () => !!pl.flying;
  hooks.hull = () => (pl.session ? { landed: pl.session.ship.mode === 'landed' || pl.session.ship.mode === 'docked', gearDown: pl.session.ship.gear, drive: pl.session.ship.mode === 'gravity' ? 1 : pl.session.ship.throttle > 0.05 ? 0.8 : 0 } : null);
  return { SEAT_EYE, inInterior, enterInterior, cabinSt, cabinPose, goSite, goConcourse, concoursePrefetch, moonpoolSea, spireDocked, backAboard, goOutside, hatchPoint, comeAboard, stow, takeHelm, seatWalker, roverLift, nearHome };
}
