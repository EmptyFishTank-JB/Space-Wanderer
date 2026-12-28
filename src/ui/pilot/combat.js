// The pilot's fighting and what threatens the ship (split out of src/ui/pilot.js): who is an enemy, subsystem targeting, a frame of combat (combat: the
// fighters, the shots, the hits), combat zones and their sides, the rings' rocks, the guns on their hardpoints (aim, kinetic rounds, turrets), mining and
// the grapple hook, the hull's faces for hits, the Charon and points of interest, the traffic's stand-ins, the System Authority (police, security,
// encounters, interdictions, pirates), the payment plan's clock and its recovery agents, the ship destroyed, and the fire triggers and groups.
// Made by combatOps(pl) (no behavior of its own beyond the code moved here): pl is the pilot's shared object (src/ui/pilot.js), whose getters and setters
// reach the pilot's live state and functions; every name read through it is listed in docs/engine/pilot-split.md.
import { systemScene, v3, stationFrame, fromStation, STATION, GUEST } from '../../flight/world3d.js';
import { flyStep, dirToWorld, dirFromWorld, fromWorld, toWorld, placeOnPad } from '../../flight/craft.js';
import { starById } from '../../space/galaxy.js';
import { systemProfile } from '../../space/atlas.js';
import { inhabited } from '../../space/ports.js';
import { haptics } from '../haptics.js';
import { held as cheld, controls } from '../controls.js';
import { poiLoot } from '../../flight/poi.js';
import { relicLabel, relicStep } from '../../flight/charon.js';
import { FG_LETTERS, normalizeGroups, slotTrigger, slotsOn, kitOn } from '../../flight/firegroups.js';
import { hasFauna, HOOK, gripStep } from '../../flight/fauna.js';
import { makeFighter, aiInput, shoot, recover, behind, sizeOf, damage, LASER, CHASE_BAR, QUIET_BAR, giantAirOdds } from '../../flight/combat.js';
import { CLASSES as SHIP_CLASSES } from '../../flight/traffic.js';
import { ringAt, rocksNear, rockAt, INTENSITY } from '../../flight/rings.js';
import { rockContent, beamHit, MINE_S, MINE_RANGE } from '../../flight/mining.js';
import { CZ, newFight, shipLost } from '../../flight/conflict.js';
import { hardpoints, muzzleAt } from '../../flight/hardpoints.js';
import { slotsOf, migrateFleet, fitOf, weaponItem, adoptFireGroups } from '../../flight/loadout.js';
import { SUBS, subById, cycleSub, subView, applyDrives } from '../../flight/subsys.js';
import { MOUNTS, TURRET_MODES, WEAPONS, isKinetic, npcWeapon, lead, stepRounds, hardpointStep, angleOf, turnToward, clearOfHull, mountFace } from '../../flight/weapons.js';
import { typeOf, rebuyOf } from '../../flight/shiptypes.js';
import { accrue, planState, reminder, repossess } from '../../flight/finance.js';
import { shipTypeMesh } from '../../flight/models.js';
import { shipModel } from '../../render/hull3d.js';
import { HEAT, CELL_S } from '../../flight/kit.js';
import { PRICES, factionName, crime, wantedIn, NOTORIETY_S } from '../../flight/career.js';
import { skyFor } from '../../render/sky.js';
import { hash, strHash } from '../../render/gfx.js';
import { GUN_RANGE } from './consts.js';

export function combatOps(pl) {
  const { data, ship3d, sound, profile, pending, touch } = pl; // (the pilot's own objects, fixed for its life)
  // ───────── fighting ─────────
  const wantedHere = () => wantedIn(profile, pl.session.systemId, pl.session.scene.mt);
  /** Who a ship is after: pirates go for you; patrols for whoever is wanted; traders run from whoever shot them. */
  function enemyOf(f) {
    const me = pl.session[pl.flying] && pl.flying !== 'rover' ? pl.session[pl.flying] : pl.session.ship;
    if (f.lostUntil > pl.session.t) return null; // an ECM pulse: it's lost its lock
    if (me.silent && v3.len(v3.sub(pl.W(me).p, pl.W(f).p)) > 1 && f.role !== 'combatant') return null; // silent running: unseen past a kilometer
    if (f.role === 'pirate') return me;
    if (f.role === 'trader') return f.lastBy || me;
    if (f.role === 'miner') return f.lastBy || null; // at work, unless shot at
    if (f.role === 'combatant') {
      // the nearest ship of the other side; you, if you're with them (or fired on this one)
      const meToo = (pl.session.czSide && pl.session.czSide !== f.side) || (f.lastBy === me && pl.session.czSide !== f.side);
      let best = meToo ? me : null, bd = meToo ? v3.len(v3.sub(pl.W(me).p, pl.W(f).p)) * 1.3 : 40;
      for (const g of pl.session.fighters) if (g.role === 'combatant' && g.side !== f.side && !g.dead && !g.leaving) { const d = v3.len(v3.sub(pl.W(g).p, pl.W(f).p)); if (d < bd) { bd = d; best = g; } }
      return best;
    }
    if (wantedHere()) return me;
    let best = null, bd = 40;
    for (const g of pl.session.fighters) if (g.role === 'pirate' && !g.dead) { const d = v3.len(v3.sub(pl.W(g).p, pl.W(f).p)); if (d < bd) { bd = d; best = g; } }
    return best;
  }
  // ───────── subsystem targeting (subsys.js): A+RB, A+LB cycle the target's subsystems; the guns lay their hits on the one picked ─────────
  /** The target, if it's a ship with subsystems (another ship in a fight): its craft. */
  const subTarget = () => (pl.session.target && pl.session.target.startsWith('f:') ? pl.session.fighters.find((f) => f.id === pl.session.target && !f.dead) || null : null);
  /** The subsystem picked on the target (its id), or null: none picked, or the target's changed since. */
  const selSub = () => (pl.session.sub && pl.session.sub.target === pl.session.target && SUBS[pl.session.sub.i] && subTarget() ? SUBS[pl.session.sub.i].id : null);
  /** Next, previous subsystem on the target: round the five, and the hull as a whole. */
  function cycleSubsystem(d) {
    const f = subTarget();
    if (!f) return pl.say('No subsystems to pick: target a ship first', 1.8);
    const cur = pl.session.sub && pl.session.sub.target === f.id ? pl.session.sub.i : -1, i = cycleSub(cur, d);
    pl.session.sub = i < 0 ? null : { target: f.id, i };
    sound.play('ui', { k: 0.5 });
    if (i < 0) return pl.say('Subsystem: none, the hull as a whole', 1.6);
    const S = SUBS[i], v = subView(f, S.id);
    return pl.say(`Subsystem: ${S.name.toLowerCase()} ${Math.round(v.integ * 100)}%${v.integ <= 0 ? ' (destroyed)' : ''}`, 2);
  }
  /** Say what a hit did to a ship's subsystems (damaged, destroyed), and what it made the ship do. */
  function subsystemNotes() {
    for (const f of pl.session.fighters) {
      if (f.subNote) {
        const S = subById(f.subNote.id), n = f.subNote;
        f.subNote = null;
        if (S && f.lastBy === pl.session.ship && !f.dead) pl.say(`${f.name}: ${S.name.toLowerCase()} ${n.state}`, 2.2);
        else if (S && n.id === 'power' && f.lastBy === pl.session.ship) pl.say(`${f.name}'s power plant went up`, 2.2);
      }
      if (f.surrendered && !f.said) { f.said = true; pl.comm(f.name, f.role === 'pirate' ? 'My drives are gone! Cease fire, I yield!' : 'Drives gone: I yield, I yield! Don\'t shoot!'); }
      else if (!f.said && !f.dead && f.sub && f.sub.weapons <= 0 && f.role !== 'trader') { f.said = true; pl.comm(f.name, 'Weapons gone, breaking off.'); }
    }
  }
  function combat(dt) {
    const sc = pl.session.scene, sh = pl.session.ship;
    pl.session.beams = [];
    pl.session.booms = pl.session.booms.filter((b) => pl.session.t - b.t < 3);
    // the ships that fight
    for (const f of pl.session.fighters) {
      if (f.dead) continue;
      const enemy = enemyOf(f);
      applyDrives(f); // (shot-up drives: a slower ship)
      if (selSub() && pl.session.target === f.id) f.aimedUntil = pl.session.t + 2.5; // (a subsystem picked out on it: it knows, and jinks)
      const { input, fire } = aiInput(sc, f, enemy, dt);
      flyStep(sc, f, input, dt);
      if (f.weapon === undefined) f.weapon = npcWeapon(f.role, f.id);
      if (fire && enemy && isKinetic(f.weapon)) {
        // a pirate's cannons: laid where you'll be (within a little of its nose), the stream walked onto you; chaff spoils the lead
        const wp = WEAPONS[f.weapon], fw = pl.W(f), ep = pl.W(enemy).p, chaffed = enemy === sh && sh.chaffUntil > pl.session.t;
        const guns = npcGuns(f).map((from, i) => {
          const L = chaffed ? ep : lead(from, ep, v3.sub(velOf(enemy), velOf(f)), wp.speed), d = v3.norm(v3.sub(L, from));
          return { i, from, dir: angleOf(d, fw.f) < 0.2 ? d : fw.f };
        });
        if (fireKinetic(f, guns, dt, { col: f.role === 'pirate' ? [255, 140, 90] : null })) { f.zapT = (f.zapT || 0) - dt; if (f.zapT <= 0) { f.zapT = f.weapon === 'cannon' ? 0 : 0.07; pl.hear(f.weapon === 'cannon' ? 'cannon' : 'mc', fw.p, { k: 0.6 }); } }
      } else if (fire && enemy && !(enemy === sh && sh.chaffUntil > pl.session.t && Math.random() < 0.8)) { // chaff: most of their shots go wide
        const shot = shoot(sc, f, [enemy, ...pl.session.fighters.filter((g) => g !== f && (g.role !== f.role || (f.side && g.side !== f.side)))], dt, npcGuns(f));
        if (shot) { const col = f.role === 'patrol' ? [120, 180, 255] : f.role === 'combatant' ? (f.side === 'a' ? [120, 230, 160] : [255, 150, 70]) : [255, 80, 60]; for (const b of shot.beams) pl.session.beams.push({ ...b, c: col }); f.zapT = (f.zapT || 0) - dt; if (f.zapT <= 0) { f.zapT = 0.14; pl.hear('npcZap', shot.from, { k: 0.7 }); } }
      }
      if (!(fire && enemy)) restGuns(f, dt);
      recover(sc, f, dt);
    }
    // your guns: the ship's, held down
    const me = pl.flying === 'ship' ? sh : null;
    sh.heatIn = 0;
    if (sh.cellUntil > pl.session.t) { sh.shield = Math.min(1, (sh.shield || 0) + (0.65 / CELL_S) * dt); sh.heatIn += HEAT.cell / CELL_S; }
    const hn = me ? heldNow() : null, grp = hn ? hn.ids : null; // (the hardpoints on the trigger or triggers held, per the fire group)
    triggerKit();
    if (me && me.mode === 'normal' && (firing() || firing2()) && !grp && !(firing() && kitOn(groupNow(), 'P').length) && !(firing2() && kitOn(groupNow(), 'S').length)) sayOnce('notrig', `Nothing on that trigger in fire group ${FG_LETTERS[pl.session.fireGroup || 0]}: assign hardpoints in the ship panel (4), FUNCTIONS, FIRE GROUPS`, 3);
    // the hardpoints: firing (or the button) puts them out, and the guns fire once they are; the warp drive and
    // a pad take them in; asked for in gravitational cruise, the ship dropped out, and out they come
    if (grp != null && me.mode === 'normal' && !pl.session.hardpoints && controls.hpTriggers !== false) { pl.session.hardpoints = true; sound.play('gear', { k: 0.4 }); } // (unless the triggers are set to leave them: X only)
    if (pl.session.deployOnDrop && sh.mode === 'normal') { pl.session.deployOnDrop = false; pl.session.hardpoints = true; sound.play('gear', { k: 0.5 }); }
    { const hp = hardpointStep({ out: pl.session.hardpoints, k: pl.session.hpK }, dt, sh.mode); pl.session.hardpoints = hp.out; pl.session.hpK = hp.k; }
    const armed = pl.session.hpK >= 1;
    pl.session.aims = me && me.mode === 'normal' ? aimGuns(me, dt) : null; // the guns laid, each by its mount
    const gunIds = hn ? new Set(hn.guns.map((g) => g.slot.id)) : new Set(), anyGun = gunIds.size > 0;
    if (me && anyGun && me.mode === 'normal' && armed && !(me.off && me.off.weapons) && me.cap > 0.02) sh.heatIn += HEAT.gun * hn.guns.reduce((a, g) => a + g.num.heat, 0) * (me.drainK ?? 1); // (each hardpoint's weapon its own heat: its kind's, its size's; the ones on the trigger)
    // (the mining lasers on the trigger beam together with the guns on it: they're all hardpoints, fired as the group sets them)
    if (me && hn && hn.miners.length && me.mode === 'normal' && armed) mineStep(me, dt, hn.miners);
    if (me && anyGun && me.mode === 'normal' && me.off && me.off.weapons) { if (!pl.session.gunsOffSaid || pl.session.t - pl.session.gunsOffSaid > 3) { pl.session.gunsOffSaid = pl.session.t; pl.say('The weapons are switched off (the ship\'s panel, 4: modules)', 2); } }
    else if (me && me.mode === 'normal' && armed && !(me.off && me.off.weapons) && (anyGun || (pl.session.turretMode === 'auto' && me.mount === 'turret'))) {
      // the guns as they're laid (aimGuns): held down, every one on the trigger whose line is clear; turrets on auto fire, by
      // themselves while the hardpoints are out, each that's on a hostile
      const aims = pl.session.aims || aimGuns(me, 0), held = anyGun, auto = pl.session.turretMode === 'auto' && me.mount === 'turret';
      const firing = aims.filter((a) => a.clear && (gunIds.has(a.slot.id) || (auto && a.on && a.who && pl.hostileTo(a.who))));
      if (held && !firing.some((a) => gunIds.has(a.slot.id))) sayOnce('blocked', 'The turrets can\'t fire: the hull is in the way', 1.4);
      const mk = (MOUNTS[me.mount] || MOUNTS.fixed).dmg;
      // each hardpoint fires its own weapon: the kinetic ones' rounds, on their rhythm; the lasers' beams, together
      const kins = firing.filter((a) => a.item.cls === 'kinetic'), beams = firing.filter((a) => a.item.cls === 'laser');
      if (aims.some((a) => a.item.cls === 'kinetic')) {
        const live = kins.filter((a) => (me.mags[a.slot.id] ?? 0) > 0);
        const fired = live.length ? fireKinetic(me, live.map((a) => ({ i: a.i, from: a.from, dir: a.dir, slot: a.slot.id, item: a.item, share: a.num.share, drain: a.num.drain })), dt, { of: aims.length, k: mk }) : 0;
        me.gunT = (me.gunT || []).map((t, i) => (live.some((a) => a.i === i) ? t : Math.max(0, t - dt)));
        if (held && kins.some((a) => gunIds.has(a.slot.id)) && !live.some((a) => gunIds.has(a.slot.id))) sayOnce('dry', 'Out of rounds: a port makes them up', 2);
        if (fired) {
          if (!held) pl.session.autoFiring = pl.session.t;
          if (live.some((a) => a.item.kind === 'cannon')) sound.play('cannon');
          if (live.some((a) => a.item.kind !== 'cannon') && !(pl.session.mcT > pl.session.t - 0.055)) { pl.session.mcT = pl.session.t; sound.play('mc'); }
        }
      }
      if (aims.some((a) => a.item.cls === 'laser')) {
        const proxies = trafficProxies();
        const shot = beams.length ? shoot(sc, me, [...pl.session.fighters, ...proxies], dt, beams.map((a) => a.from), { dirs: beams.map((a) => a.dir), shares: beams.map((a) => a.num.share), drains: beams.map((a) => a.num.drain), k: mk, sub: selSub() ? { target: pl.session.target, part: selSub() } : null }) : null;
        if (shot && !held) pl.session.autoFiring = pl.session.t;
        if (shot) {
          for (const b of shot.beams) pl.session.beams.push({ ...b, c: [255, 220, 140] }); // a beam from each hardpoint
          playerStruck(shot.hit);
        }
      }
    } else if (me) restGuns(me, dt);
    roundsStep(dt);
    recover(sc, sh, dt);
    subsystemNotes();
    // the dead and the gone
    for (const f of pl.session.fighters) {
      if (f.dead && !f.counted) {
        f.counted = true;
        pl.session.booms.push({ fr: f.fr, pf: f.p.slice(), t: pl.session.t, size: f.cls.len, seed: 1 + Math.floor(Math.random() * 999) });
        pl.hear('boom', pl.W(f).p, { size: f.cls.len });
        // what's left of it: a pirate's stolen cargo, and from any wreck materials to scoop, more from a bigger ship
        const drop = (i, name, value, kind, spread) => pl.session.loot.push({ id: `loot:${Math.floor(pl.session.t * 100)}:${i}`, fr: f.fr, p: v3.add(f.p, [(Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread]), name, value, kind, t: pl.session.t });
        let n = 0;
        if (f.role === 'pirate' && !f.repo) for (let i = 0; i < 1 + Math.floor(Math.random() * 2); i++) drop(n++, ['Salvaged machine parts', 'Stolen medical stores', 'Pirated data cores', 'Salvaged alloys'][Math.floor(Math.random() * 4)], 300 + Math.round(Math.random() * 9) * 100, 'cargo', 0.06);
        for (let i = 0; i < 1 + Math.floor(f.cls.len / 40) + Math.floor(Math.random() * 2); i++) drop(n++, ['Hull scrap', 'Salvaged alloys', 'Reactor parts', 'Circuit salvage', 'Drive coils', 'Shield emitter shards'][Math.floor(Math.random() * 6)], 120 + Math.round(Math.random() * 12) * 40, 'material', 0.1);
        if (f.role === 'combatant' && f.lastBy === sh && !pl.session.czSide && pl.session.zone) joinSide(f.side === 'a' ? 'b' : 'a'); // a kill picks your side too
        if (f.missionId && f.lastBy === sh) { const m = profile.missions.find((x) => x.id === f.missionId); if (m) m.killed = true; }
        if (f.role === 'combatant') combatantLost(f, f.lastBy === sh);
        if (f.lastBy === sh && f.role === 'combatant' && pl.session.czSide && f.side !== pl.session.czSide) { profile.kills = (profile.kills || 0) + 1; pl.save(); }
        else if (f.lastBy === sh) {
          if (f.wanted) { profile.vouchers.push({ system: pl.session.systemId, amount: f.bounty, name: `${f.cls.name} ${f.name}` }); pl.comm('you', `${f.name} destroyed. Bounty: ${f.bounty.toLocaleString('en-US')} cr, to claim at a port here.`); }
          else { crime(profile, pl.session.systemId, 'murder', sc.mt); pl.comm(sc.station ? sc.station.name : 'Authority', `You destroyed a clean ship. Every patrol here has your name.`); }
          profile.kills = (profile.kills || 0) + 1;
          pl.save();
        } else pl.comm('you', `${f.cls.name} ${f.name} destroyed`);
        if (pl.session.target === f.id) pl.session.target = null;
      }
    }
    const here = pl.W(sh).p;
    pl.session.fighters = pl.session.fighters.filter((f) => {
      if (f.dead) return false;
      const d = v3.len(v3.sub(pl.W(f).p, here));
      if (d > 40) { if (f.role === 'pirate') pl.comm('you', `${f.name} got away`); return false; }
      return true;
    });
    // down in a giant's clouds: pirates and police won't follow you in; they turn back, jump out and are gone
    if (airBar() > CHASE_BAR) for (const f of pl.session.fighters) {
      if ((f.role !== 'pirate' && !f.authority && f.role !== 'patrol') || f.dead || f.leaving) continue;
      f.leaving = pl.session.t;
      pl.comm(f.name, f.role === 'pirate' ? 'Not following you down there. Enjoy the crush.' : 'Breaking off pursuit. We are not going into that.');
    }
    for (const f of pl.session.fighters) if ((f.role === 'pirate' || f.role === 'patrol') && f.leaving && pl.session.t - f.leaving > 4) f.gone = true;
    if (sh.hull <= 0) return destroyed();
    // what the wrecks left: scoop it up, slow and close
    const scoopers = [pl.session.ship, pl.session.skiff].filter((x) => x && !x.launch);
    pl.session.loot = pl.session.loot.filter((l) => {
      if (pl.session.t - l.t > 300) return false;
      const lp = toWorld(sc, l.fr, l.p);
      for (const x of scoopers) {
        if (x.kind === 'ship' && !x.hatch) continue; // the ship scoops only with its cargo scoop out; the skiff's is always open
        if (v3.len(v3.sub(pl.W(x).p, lp)) < 0.06 && v3.len(x.v) < 0.05) {
          if ((profile.cargo || []).length >= pl.cargoMax()) { pl.say('The hold is full', 2); return true; }
          (profile.cargo = profile.cargo || []).push({ name: l.name, value: l.value });
          pl.comm('you', `Scooped: ${l.name}, worth about ${l.value.toLocaleString('en-US')} cr at a port`);
          sound.play('scoop');
          pl.save();
          return false;
        }
      }
      return true;
    });
    // the law: patrols come for the wanted, and help against pirates, near the station
    const st = sc.station, nearSt = st && v3.len(v3.sub(here, st.c)) < 30;
    const patrols = pl.session.fighters.filter((f) => f.role === 'patrol').length;
    if (nearSt && patrols < 2 && (wantedHere() || pl.session.fighters.some((f) => f.role === 'pirate'))) {
      const fr = stationFrame(st, sc.t), slot = fromStation(fr, [STATION.L / 2 + 300, 0, 0]);
      const f = makeFighter(sc, 'patrol', `${pl.session.systemId}:patrol:${Math.floor(pl.session.t)}:${patrols}`, sh, v3.sub(slot, here), v3.len(v3.sub(slot, here)), v3.sub(here, slot));
      pl.session.fighters.push(f);
      pl.comm(st.name, wantedHere() ? `${f.cls.name} ${f.name}, launch and intercept the wanted ship.` : `${f.cls.name} ${f.name} launching. Hold on, we're coming.`);
    }
    // the System Authority: arriving when their time's up; and once there's nothing to fight, back to their patrol
    if (pl.session.policeAt != null && pl.session.t >= pl.session.policeAt && sh.mode !== 'gravity' && sh.mode !== 'hyper' && sh.mode !== 'docked' && airBar() <= QUIET_BAR) { // (none come down into a giant's clouds)
      if (pl.session.fighters.some((f) => f.role === 'pirate' && !f.dead) || wantedHere()) policeArrive(); else pl.session.policeAt = null;
    }
    for (const f of pl.session.fighters) {
      if (!f.authority || f.dead) continue;
      const busy = wantedHere() || pl.session.fighters.some((g) => g.role === 'pirate' && !g.dead) || (f.resident && pl.session.siteAt === f.resident);
      f.idle = busy ? 0 : (f.idle || 0) + dt;
      if (f.idle > 12 && !f.leaving) { f.leaving = pl.session.t; pl.comm(f.name, 'Area secure. Returning to patrol. Fly safe, commander.'); }
      if (f.leaving && pl.session.t - f.leaving > 4) f.gone = true; // the flash of its jump, and it's gone
    }
    // a beaten side's ships, breaking off: the flash of their jump, and gone
    for (const f of pl.session.fighters) if (f.role === 'combatant' && f.leaving && pl.session.t - f.leaving > 4) f.gone = true;
    pl.session.fighters = pl.session.fighters.filter((f) => !f.gone);
    // lapses: bounties on you, notoriety
    const w = profile.wanted[pl.session.systemId];
    if (w && w.until <= sc.mt && !w.lapsed) { w.lapsed = true; delete profile.wanted[pl.session.systemId]; pl.comm(st ? st.name : 'Authority', 'Your bounty here has lapsed. Behave.'); pl.save(); }
    profile.notoT = (profile.notoT || 0) + dt;
    if (profile.notoT > NOTORIETY_S) { profile.notoT = 0; profile.notoriety = Math.max(0, profile.notoriety - 1); }
    encounters(dt);
    planStep(dt);
  }
  // ───────── combat zones: two factions at war, their ships in waves; pick a side and be paid for it ─────────
  const sideName = (z, side) => (side ? z[side] : 'nobody');
  /** Join a side in the zone you're in (or none). */
  function joinSide(side) {
    const z = pl.session.zone;
    if (!z) return;
    pl.session.czSide = side;
    pl.comm(side ? z[side] : 'you', side ? `Welcome to the fight, commander. Combat bonds for every ${z[side === 'a' ? 'b' : 'a']} ship you bring down.` : 'Standing down from the fight.');
    pl.say(side ? `You fight for ${z[side]}` : 'You fight for nobody', 3);
  }
  function zoneStep(dt) {
    const sc = pl.session.scene, sh = pl.session.ship, w = pl.W(sh).p;
    const z = (pl.session.zones || []).find((x) => v3.len(v3.sub(x.p, w)) < 20) || null;
    if (z && pl.session.zoneAt !== z.id && sh.mode === 'normal') {
      pl.session.zoneAt = z.id; pl.session.czSide = null;
      pl.session.fights = pl.session.fights || {};
      pl.session.fights[z.id] = pl.session.fights[z.id] || newFight();
      pl.session.czNext = { a: pl.session.t + 2, b: pl.session.t + 3 };
      pl.comm(z.a, `All ships: hold the line against ${z.b}!`);
      pl.comm(z.b, `${z.a} will not take this system. Engage!`);
      pl.say(`${z.name}: pick a side (4, then FUNCTIONS), or fire on one`, 5);
    }
    if (!z) { pl.session.zoneAt = null; pl.session.czSide = null; }
    pl.session.zone = z;
    if (!z) return;
    const fight = pl.session.fights[z.id], C = CZ[z.intensity];
    if (fight.over) return;
    // the waves: each side keeps its ships in the field, a new one dropping in a while after one's lost
    for (const side of ['a', 'b']) {
      const n = pl.session.fighters.filter((f) => f.role === 'combatant' && f.side === side && !f.dead).length;
      if (n >= C.ships || pl.session.t < (pl.session.czNext[side] || 0)) continue;
      pl.session.czNext[side] = pl.session.t + 6 + Math.random() * 7;
      const h = strHash(`${z.id}:${side}`), ax = v3.norm([Math.cos(hash(h, 1) * 6.28), Math.sin(hash(h, 1) * 6.28), 0.2]), from = v3.mul(ax, side === 'a' ? 1 : -1);
      const spread = v3.norm(v3.add(from, [(Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.4]));
      const cls = SHIP_CLASSES.find((c) => c.id === C.classes[Math.floor(Math.random() * C.classes.length)]);
      const at = v3.sub(v3.add(z.p, v3.mul(spread, 4 + Math.random() * 2)), w); // from the zone's middle, on its side
      const f = makeFighter(sc, 'combatant', `${z.id}:${side}:${Math.floor(pl.session.t * 10)}`, sh, at, v3.len(at), v3.mul(from, -1), cls);
      f.side = side; f.faction = z[side]; f.wanted = false; f.bounty = 0; f.dmgK = 0.38; f.arrive = pl.session.t; f.throttle = 0.9;
      f.name = `${['Lance', 'Spear', 'Bulwark', 'Hammer', 'Talon', 'Vanguard', 'Arrow', 'Shrike'][Math.floor(Math.random() * 8)]} ${Math.floor(10 + Math.random() * 90)}`;
      pl.session.fighters.push(f);
    }
  }
  /** A combatant destroyed: the tally, a bond if it was yours to take, and the end of the fight if that was the last straw. */
  function combatantLost(f, byMe) {
    const z = (pl.session.zones || []).find((x) => pl.session.fights && pl.session.fights[x.id] && x.id === pl.session.zoneAt), sc = pl.session.scene;
    if (!z) return;
    const fight = pl.session.fights[z.id];
    if (byMe && pl.session.czSide && f.side !== pl.session.czSide) {
      // a war contract for this side: one more of theirs
      for (const m of pl.missionsHere()) if (m.kind === 'cz' && m.stage === 'go' && m.side === z[pl.session.czSide] && m.enemy === f.faction) { m.kills++; if (m.kills < m.need) pl.comm('you', `War contract: ${m.kills} of ${m.need}`); }
      const amt = CZ[z.intensity].bond;
      (profile.bonds = profile.bonds || []).push({ system: pl.session.systemId, faction: z[pl.session.czSide], amount: amt });
      fight.mine++;
      pl.comm('you', `${f.name} (${f.faction}) destroyed. Combat bond: ${amt.toLocaleString('en-US')} cr, from ${z[pl.session.czSide]}.`);
    }
    const won = shipLost(fight, f.side, z.intensity);
    if (won) {
      pl.comm(z[won], `The field is ours. ${z[won === 'a' ? 'b' : 'a']} is in retreat!`);
      if (pl.session.czSide === won && fight.mine > 0) {
        const bonus = CZ[z.intensity].bonus;
        profile.bonds.push({ system: pl.session.systemId, faction: z[won], amount: bonus });
        pl.comm(z[won], `Your part in this victory is noted, commander: a ${bonus.toLocaleString('en-US')} cr bonus.`);
      }
      pl.say(`${z[won]} wins the battle`, 4);
      // the losers break off and jump out
      for (const g of pl.session.fighters) if (g.role === 'combatant' && g.side !== won && !g.dead) g.leaving = pl.session.t;
    }
    pl.save();
    void sc;
  }

  // ───────── the rings: their rocks round you, solid; the resource sites and the life at them ─────────
  /** The rocks near the craft you're in, kept between frames (in the ring's own coordinates, as its world moves on), and the knocks off them. */
  function ringStep(dt) {
    const sc = pl.session.scene, me = pl.session[pl.flying] && pl.flying !== 'suit' && pl.flying !== 'rover' ? pl.session[pl.flying] : pl.session.ship, w = pl.W(me).p;
    const at = ringAt(sc, w, 8);
    if (!at) { pl.session.rocks = null; pl.session.ringIn = null; }
    else {
      const R = pl.session.rocks, here = [at.x, at.y, at.z];
      if (!R || R.ring !== at.ring.body.id || Math.hypot(here[0] - R.at[0], here[1] - R.at[1], here[2] - R.at[2]) > 0.6) {
        pl.session.rocks = { ring: at.ring.body.id, at: here, list: rocksNear(at.ring, w, 5.5, pl.session.sites || []) };
      }
      for (const k of pl.session.rocks.list) { k.p = rockAt(at.ring, k.l); k.tint = at.ring.tint; }
      pl.session.ringIn = at.ring; pl.session.ringRr = at.rr;
      // solid: a craft that runs into one bounces off, the hull taking the knock
      for (const c of [pl.session.ship, pl.session.skiff]) {
        if (!c || c.mode !== 'normal' || c.launch) continue;
        const cw = pl.W(c).p, rad = c.kind === 'ship' ? 0.03 : 0.004;
        for (const k of pl.session.rocks.list) {
          const d = v3.sub(cw, k.p), dl = v3.len(d), min = k.r * 0.85 + rad;
          if (dl >= min || dl < 1e-9) continue;
          const n = v3.mul(d, 1 / dl), vin = -v3.dot(c.v, n);
          c.p = fromWorld(sc, c.fr, v3.add(k.p, v3.mul(n, min + 0.001)));
          if (vin > 0) { c.v = v3.add(c.v, v3.mul(n, vin * 1.35)); if (c === pl.session.ship) c.impact = Math.max(c.impact || 0, vin * 1000); c.shake = Math.max(c.shake || 0, Math.min(1, vin * 8)); }
        }
      }
    }
    // a resource site: arriving at one, the miners at work and the law (if it has any) on watch
    const site = (pl.session.sites || []).find((st) => v3.len(v3.sub(st.p, pl.W(pl.session.ship).p)) < 25) || null;
    if (site && pl.session.siteAt !== site.id && pl.session.ship.mode === 'normal') {
      pl.session.siteAt = site.id; pl.session.calm = Math.min(pl.session.calm, 35);
      const I = INTENSITY[site.intensity], sh = pl.session.ship;
      const nm = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < nm; i++) {
        const dir = v3.norm([Math.random() - 0.5, Math.random() - 0.5, (Math.random() - 0.5) * 0.3]);
        const f = makeFighter(sc, 'miner', `${site.id}:miner:${Math.floor(pl.session.t)}:${i}`, sh, dir, 1.2 + Math.random() * 2.5, [Math.random() - 0.5, Math.random() - 0.5, 0.1], SHIP_CLASSES.find((c) => c.id === 'barrow'));
        f.throttle = 0; f.v = [0, 0, 0]; f.wanted = false; f.bounty = 0; f.name = `Barrow ${['Prospect', 'Bedrock', 'Lode', 'Seam', 'Assay', 'Nugget'][Math.floor(Math.random() * 6)]}`; f.site = site.id;
        pl.session.fighters.push(f);
      }
      if (I.police && !wantedHere()) {
        const dir = v3.norm([Math.random() - 0.5, Math.random() - 0.5, 0.2]);
        const f = makeFighter(sc, 'patrol', `${site.id}:watch:${Math.floor(pl.session.t)}`, sh, dir, 2.5, v3.mul(dir, -1));
        f.authority = true; f.resident = site.id; f.throttle = 0.15;
        pl.session.fighters.push(f);
      }
      pl.comm(site.name, site.intensity === 'Hazardous' ? 'Warning: no security presence at this site. Pirate activity is high. Extract at your own risk.' : `Welcome to the extraction site. ${I.police ? 'A System Authority vessel is on station.' : ''}`);
      pl.say(`${site.name}: ${site.where || site.ring.name}`, 3);
    }
    if (!site) pl.session.siteAt = null;
    pl.session.site = site;
  }
  // ───────── the guns: each on its own hardpoint, each its own weapon (loadout.js) ─────────
  const HARDPOINTS = hardpoints(ship3d);
  /** The hardpoints of a ship type (the survey ship's from its 3D layout), with their sizes and where they are. */
  const slotsFor = (T) => slotsOf(T, HARDPOINTS);
  migrateFleet(profile, typeOf, HARDPOINTS); // (an older record's loadouts made over for every ship at once, what that displaces into storage where each ship is)
  /** The ship's guns where they are now (world km): { lasers: [muzzle of each gun], mining: the first mining laser's muzzle | null, miners: [each's] }. */
  function shipGuns(c) {
    const w = pl.W(c), miners = (c.miners || []).map((m) => muzzleAt(w, m.slot.muzzle));
    return { lasers: (c.guns || []).map((g) => muzzleAt(w, g.slot.muzzle)), mining: miners[0] || null, miners };
  }
  /**
   * Where each of the ship's guns points this frame, as its mount lets it (weapons.js): a gimbal laid on the target
   * while it's within its cone of the nose; a turret slewing after the target (or, firing at will, any hostile in
   * reach), wherever its own hull doesn't block it, by its mode; a fixed gun, and anything with nothing to follow,
   * down the nose. One for each gun the hardpoints hold, its own weapon's reach: [{ i, item, slot, num, from, dir (world),
   * clear (its line out clear of the hull), on (laid on something), who }]
   */
  function aimGuns(c, dt) {
    const w = pl.W(c), T = typeOf(c.type), mount = MOUNTS[c.mount] || MOUNTS.fixed, nose = [1, 0, 0];
    const pts = (c.guns || []).map((g) => ({ muzzle: g.slot.muzzle, face: mountFace(g.slot), item: g.item, slot: g.slot, num: g.num }));
    const mode = mount.id === 'turret' ? pl.session.turretMode || 'target' : null;
    if (!c.aims || c.aims.length !== pts.length) c.aims = pts.map(() => nose);
    const local = (d) => [v3.dot(d, w.f), v3.dot(d, w.r), v3.dot(d, w.u)], world = (d) => v3.add(v3.add(v3.mul(w.f, d[0]), v3.mul(w.r, d[1])), v3.mul(w.u, d[2]));
    // what they'd follow: the target, if it's a ship; and firing at will, the hostiles round it, nearest first
    const tf = pl.session.target && pl.session.fighters.find((f) => f.id === pl.session.target && !f.dead);
    const after = mount.id === 'fixed' || mode === 'forward' ? [] : [tf, ...(mode === 'atwill' || mode === 'auto' ? pl.session.fighters.filter((f) => !f.dead && f !== tf && pl.hostileTo(f)).sort((a, b) => v3.len(v3.sub(pl.W(a).p, w.p)) - v3.len(v3.sub(pl.W(b).p, w.p))) : [])].filter(Boolean);
    return pts.map((h, i) => {
      const from = muzzleAt(w, h.muzzle);
      const wp = h.item.cls === 'kinetic' ? WEAPONS[h.item.kind] : null, reach = wp ? wp.range : GUN_RANGE; // (this gun's own weapon: its reach, its lead)
      let goal = null, who = null, hidden = null;
      for (const f of after) {
        // (a kinetic gun is laid where its rounds will meet the target, not where it is)
        const d = v3.sub(wp ? lead(from, pl.W(f).p, v3.sub(velOf(f), velOf(c)), wp.speed) : pl.W(f).p, from);
        if (v3.len(d) > reach + sizeOf(f)) continue;
        const g = local(v3.norm(d));
        if (angleOf(nose, g) > mount.cone) continue;
        if (mount.id === 'turret' && !clearOfHull(h.muzzle, g, T.spec.box, T.spec.boxC, h.face)) { hidden = hidden || f; continue; }
        goal = g; who = f; break;
      }
      const dir = mount.id === 'fixed' ? nose : turnToward(c.aims[i], goal || nose, mount.turn * dt);
      c.aims[i] = dir;
      // a turret holds its fire with what it's after in reach but its own hull in the way (with nothing, it fires ahead)
      const clear = mount.id !== 'turret' || (!(hidden && !goal) && clearOfHull(h.muzzle, dir, T.spec.box, T.spec.boxC, h.face));
      // a laser's line isn't dead straight: a small quick wobble about it, each gun its own (a kinetic gun has its
      // rounds' spread instead), about a milliradian
      const J = wp ? 0 : LASER_JITTER, tt = pl.session.t, fired = J ? v3.norm(v3.add(dir, [0, J * Math.sin(tt * 23 + i * 2.1) * Math.cos(tt * 7.3 + i), J * Math.sin(tt * 17 + i * 1.7 + 1)])) : dir;
      return { i, item: h.item, slot: h.slot, num: h.num, from, dir: world(fired), clear, on: !!goal && angleOf(dir, goal) < 0.03, who: who || hidden };
    });
  }
  /** How far a laser's line wobbles about where it's laid (rad). */
  const LASER_JITTER = 0.0012;
  /** A craft's velocity in the world's axes (km/s, its frame's own motion left out: near enough between two ships in one frame). */
  const velOf = (c) => (c.v ? dirToWorld(pl.session.scene, c.fr, c.v) : [0, 0, 0]);
  /**
   * Kinetic weapons firing: each gun (guns: [{ i, from, dir }], world; the player's too { slot, item, share, drain }, each its
   * hardpoint's own weapon and magazine) on its own rhythm, a round out of its barrel at the weapon's speed on top of the
   * ship's own, in the ship's frame, carrying its share of the damage (of: how many guns there are in all, where they're
   * alike; k: their mount's share). The player's come out of the magazines. Returns the rounds fired.
   */
  function fireKinetic(c, guns, dt, { of = guns.length, k = 1, col = null } = {}) {
    const sc = pl.session.scene, rof0 = (WEAPONS[c.weapon] || WEAPONS.multicannon).rof;
    if (!c.gunT || c.gunT.length !== of) c.gunT = Array.from({ length: of }, (_, i) => i / (of * rof0)); // (staggered)
    if (c.cap <= 0.02) return 0;
    c.cap = Math.max(0, c.cap - LASER.drain * (c.drainK ?? 1) * dt * guns.reduce((a, g) => a + (g.drain ?? 1 / of), 0));
    pl.session.rounds = pl.session.rounds || [];
    let n = 0;
    for (const g of guns) {
      const kind = g.item ? g.item.kind : c.weapon, wp = WEAPONS[kind], per = (LASER.dps * (c.dmgK ?? 1) * k * (g.share ?? 1 / of)) / wp.rof;
      c.gunT[g.i] -= dt;
      while (c.gunT[g.i] <= 0) {
        if (g.slot ? (c.mags[g.slot] ?? 0) <= 0 : c.mag != null && c.mag <= 0) { c.gunT[g.i] = 0; break; } // (this one's dry: the others go on)
        c.gunT[g.i] += (1 / wp.rof) * (0.92 + Math.random() * 0.16);
        const j = () => (Math.random() - 0.5) * 2 * wp.spread, dir = v3.norm(v3.add(g.dir, [j(), j(), j()]));
        pl.session.rounds.push({ fr: { ...c.fr }, p: fromWorld(sc, c.fr, g.from), v: v3.add(c.v || [0, 0, 0], v3.mul(dirFromWorld(sc, c.fr, dir), wp.speed)), left: wp.range, owner: c, dmg: per, w: kind, c: col || wp.c });
        if (g.slot) c.mags[g.slot]--; else if (c.mag != null) c.mag--;
        n++;
      }
    }
    return n;
  }
  /** The guns not firing come back to ready, so a fresh press fires at once. */
  const restGuns = (c, dt) => { if (c.gunT) c.gunT = c.gunT.map((t) => Math.max(0, t - dt)); };
  /** Rounds in flight, a step: on, into what they meet (ships, you, the station's traffic), or spent at their range. */
  function roundsStep(dt) {
    if (!pl.session.rounds || !pl.session.rounds.length) return;
    const sc = pl.session.scene, sh = pl.session.ship, mine = pl.session.rounds.some((r) => r.owner === sh);
    const all = [...pl.session.fighters.filter((f) => !f.dead), ...(sh.mode === 'normal' ? [sh] : []), ...(mine ? trafficProxies() : [])];
    const at = all.map((t) => pl.W(t).p), byFrame = new Map();
    const targetsFor = (r) => {
      const key = `${r.fr.kind}:${r.fr.id || ''}`;
      if (!byFrame.has(key)) byFrame.set(key, all.map((t, i) => ({ who: t, p: fromWorld(sc, r.fr, at[i]), R: Math.max(0.012, sizeOf(t)) })));
      return byFrame.get(key).filter((t) => !(t.who.proxy && r.owner !== sh)); // (the traffic is only yours to hit)
    };
    pl.session.impacts = (pl.session.impacts || []).filter((im) => pl.session.t - im.t < 0.2);
    pl.session.rounds = stepRounds(pl.session.rounds, dt, targetsFor, (r, who) => {
      const wp = WEAPONS[r.w], shielded = who.shield > 0;
      if (who.proxy) divert(who);
      else damage(sc, who, r.dmg, r.owner, { shield: wp.shieldK, hull: wp.hullK }, { sel: r.owner === sh && pl.session.target === who.id ? selSub() : null, from: toWorld(sc, r.fr, r.p), dir: v3.norm(dirToWorld(sc, r.fr, r.v)) });
      pl.session.impacts.push({ fr: r.fr, p: r.p.slice(), t: pl.session.t, k: wp.size > 1 ? 0.6 : 0.25, shield: shielded });
      if (r.owner === sh) playerStruck(who);
    });
  }
  /** The rounds in flight as the renderer draws them: where each is (world), the way it's going, its tracer's length and color. */
  function roundsSeen() {
    const sc = pl.session.scene;
    return (pl.session.rounds || []).map((r) => { const wp = WEAPONS[r.w]; return { p: toWorld(sc, r.fr, r.p), d: v3.norm(dirToWorld(sc, r.fr, r.v)), len: wp.size > 1 ? 0.03 : 0.055, c: r.c, big: wp.size > 1 }; });
  }
  /** Something you hit: a visitor turns and runs, a combat zone's other side makes yours, a clean ship makes you wanted. */
  function playerStruck(hit) {
    if (!hit) return;
    const sc = pl.session.scene;
    if (hit.proxy) divert(hit);
    else if (hit.role === 'combatant' && pl.session.zone && hit.side !== pl.session.czSide) { if (!pl.session.czSide) joinSide(hit.side === 'a' ? 'b' : 'a'); }
    else if (!hit.wanted && !hit.crimed) { hit.crimed = true; crime(profile, pl.session.systemId, 'assault', sc.mt); callPolice('assault'); pl.comm(sc.station ? sc.station.name : 'Authority', hit.repo ? 'Those are recovery agents on a lawful claim. Cease fire. There is a bounty on you now.' : `${hit.cls.name} ${hit.name} is a clean ship. Cease fire. There is a bounty on you now.`); pl.save(); }
    hit.lastBy = pl.session.ship;
  }
  /** Another ship's pair of guns, out on its wings a little ahead of its middle (from its class's size). */
  function npcGuns(f) {
    const w = pl.W(f), L = f.cls.len, Wd = f.cls.wid;
    return [-1, 1].map((s) => muzzleAt(w, [L * 0.42, s * Wd * 0.32, -f.cls.hgt * 0.1]));
  }
  /** The turrets' mode, a step on (Elite's: target only, fire at will, and forward fixed; and auto fire). */
  function turretMode(dir) {
    if (pl.session.ship.mount !== 'turret') return pl.say('No turrets fitted: the outfitter has them', 1.6);
    const i = TURRET_MODES.indexOf(pl.session.turretMode || 'target');
    pl.session.turretMode = TURRET_MODES[(i + dir + TURRET_MODES.length) % TURRET_MODES.length];
    sound.play('beep', { k: 0.5 });
    return pl.say({ target: 'Turrets: target only. They fire at what you\'ve targeted, with the trigger', atwill: 'Turrets: fire at will. With the trigger, at any hostile in reach', auto: 'Turrets: auto fire. By themselves at hostiles in reach while the hardpoints are out', forward: 'Turrets: forward fixed. Held to the nose, as fixed guns' }[pl.session.turretMode], 2.4);
  }
  /** Once in a while, not every frame. */
  const sayOnce = (key, text, s = 2) => { pl.session.saidAt = pl.session.saidAt || {}; if (!(pl.session.t - (pl.session.saidAt[key] ?? -99) < 3)) { pl.session.saidAt[key] = pl.session.t; pl.say(text, s); } };
  /** The mining lasers on the trigger held (a hardpoint each): their beams, and on a rock, the ore they break off. */
  function mineStep(me, dt, miners = me.miners || []) {
    if (!miners.length) return sayOnce('nolaser', 'No mining laser fitted: outfitting sells one');
    if (me.off && me.off.mining) return sayOnce('mineoff', 'The mining laser is switched off (the ship\'s panel, 4: modules)');
    const w = pl.W(me), G = { miners: miners.map((m) => muzzleAt(w, m.slot.muzzle)) }, from = G.miners[0]; // each from its own hardpoint; each beams, the first one's the reference
    const hit = pl.session.rocks ? beamHit(from, w.f, pl.session.rocks.list, MINE_RANGE) : null;
    for (const m of G.miners) pl.session.beams.push({ from: m, to: hit ? hit.p : v3.add(m, v3.mul(w.f, MINE_RANGE)), c: [255, 175, 90] });
    if (!hit) return;
    const all = pl.session.mined || (pl.session.mined = {}), k = hit.rock;
    const m = all[k.id] || (all[k.id] = { prog: 0, taken: 0, content: rockContent(k, pl.session.site ? pl.session.site.intensity : null) });
    if (!m.said) { m.said = true; pl.comm('Prospector', `${m.content.ore.name} ${m.content.pct}%: ${m.content.yield} fragment${m.content.yield > 1 ? 's' : ''} in this rock`); }
    if (m.taken >= m.content.yield) return sayOnce('spent', 'That rock is spent: find another');
    m.prog += dt * G.miners.length; // (a second mining laser breaks the rock twice as fast)
    if (m.prog < MINE_S) return;
    // a fragment breaks off, drifting a little out from the rock, toward you
    m.prog = 0; m.taken++;
    const out = v3.norm(v3.add(hit.n, v3.mul(v3.norm(v3.sub(from, hit.p)), 0.7)));
    const p = v3.add(hit.p, v3.mul(out, 0.02 + Math.random() * 0.015));
    pl.session.loot.push({ id: `loot:ore:${k.id}:${m.taken}`, fr: { ...me.fr }, p: fromWorld(pl.session.scene, me.fr, p), name: m.content.ore.name, value: m.content.ore.value, kind: 'ore', ore: m.content.ore.id, t: pl.session.t });
    sound.play('beep', { k: 0.8 });
    sayOnce('frag', `A fragment of ${m.content.ore.name.toLowerCase()}: scoop it up${me.hatch ? '' : ' (Home: the cargo scoop)'}`, 2.5);
  }
  /** The miners at work: a beam now and then to the rock nearest them (after the fight's beams are drawn up). */
  function minerBeams() {
    if (pl.session.rocks) for (const f of pl.session.fighters) {
      if (f.role !== 'miner' || f.dead || f.lastBy) continue;
      const fw = pl.W(f).p;
      if (((pl.session.t * 0.25 + (f.id.length % 7) * 0.13) % 1) > 0.55) continue;
      let best = null, bd = 1.2;
      for (const k of pl.session.rocks.list) { const d = v3.len(v3.sub(k.p, fw)); if (d < bd) { bd = d; best = k; } }
      if (best) pl.session.beams.push({ from: v3.add(fw, v3.mul(pl.W(f).f, 0.04)), to: best.p, c: [255, 160, 70] });
    }
  }
  /**
   * Coming near a point of interest (within 10 km), the first time this flight: what's there to scoop is set adrift
   * round it (a debris field's materials, a distress call's cargo, the escape pod), and a word on the comms.
   */
  /**
   * The Keelhooks on the hull (fauna.js's gripStep): flying slow near them in the storm, they take hold; each one on
   * drags the ship back and wears the hull; a boost shakes them all off, a hard run tears them off one by one, and
   * up out of the thick air they let go. Down on a pad, docked, or out of the giant: gone.
   */
  function hookStep(dt) {
    const sh = pl.session.ship;
    pl.session.hooks = pl.session.hooks || []; pl.session.hookGone = pl.session.hookGone || new Set();
    const body = sh.fr.kind === 'spin' ? pl.session.scene.byId[sh.fr.id] : null;
    if (!body || !hasFauna(body) || sh.mode !== 'normal' || !sh.air) { if (pl.session.hooks.length && sh.mode !== 'normal') pl.session.hooks = []; return; }
    const airMS = v3.len(v3.sub(sh.v, sh.air.wind)) * 1000;
    const hr = hullRadius(), wild = (pl.session.fauna || []).filter((m) => m.sp === 'keelhook').map((m) => ({ id: m.id, d: Math.max(0, v3.len(v3.sub(m.fixed, sh.p)) * 1000 - hr) })); // (how far from the hull, near enough)
    const boost = (sh.boosts || 0) > (pl.session.hookBoosts ?? (sh.boosts || 0)); pl.session.hookBoosts = sh.boosts || 0;
    const r = gripStep(pl.session.hooks, wild, { airMS, bar: sh.air.bar, boost }, pl.session.t, dt, () => hullPoint());
    pl.session.hooks = r.hooks;
    for (const id of r.latched) { pl.session.hookGone.add(id); sound.play('hookClang', { k: 0.8 }); sh.shake = Math.max(sh.shake || 0, 0.35); }
    if (r.latched.length) pl.say(`${r.latched.length > 1 ? `${r.latched.length} Keelhooks have` : 'A Keelhook has'} taken hold of the hull. Boost to shake ${r.latched.length > 1 ? 'them' : 'it'} off`, 3);
    if (r.shed) { sound.play('hookOff', { k: 0.6 }); pl.say(r.why === 'boost' ? 'Shaken off: the Keelhooks let go' : r.why === 'thin' ? 'The air\'s too thin for them: the Keelhooks drop away' : 'A Keelhook torn off by the wind', 2.2); }
    const n = pl.session.hooks.length;
    if (!n) return;
    // (their weight and their grip: a drag on the ship, a slow wear on the hull, a scrape now and then)
    sh.v = v3.mul(sh.v, Math.max(0, 1 - HOOK.drag * n * dt));
    if (sh.hull !== undefined) sh.hull = Math.max(0, sh.hull - HOOK.wear * n * dt);
    if (pl.session.t >= (pl.session.scrapeAt || 0)) { pl.session.scrapeAt = pl.session.t + 2.5 + Math.random() * 3; sound.play('hookScrape', { k: Math.min(1, 0.3 + 0.12 * n) }); }
  }
  /** Your ship's faces (its model's, m, the ship's frame), for the hooks to take hold of. */
  function hullFaces() {
    const T = pl.shipType(), M = T.mesh === 'ship' ? shipModel() : null;
    return M ? M.tris.filter((q) => q.kind !== 'gear' && q.kind !== 'window').map((q) => ({ pts: [q.a, q.b, q.c], n: q.n })) : (shipTypeMesh(T.mesh) || []).filter((q) => q.kind === 'ext' && q.pts && q.pts.length >= 3);
  }
  /** Roughly how far your ship's hull is from its middle (m): three quarters of the way out to its farthest point. */
  function hullRadius() {
    const key = pl.shipType().id;
    if (pl.session.hullR && pl.session.hullR.key === key) return pl.session.hullR.r;
    let r = 0; for (const q of hullFaces()) for (const p of q.pts) r = Math.max(r, v3.len(p));
    pl.session.hullR = { key, r: r * 0.75 };
    return pl.session.hullR.r;
  }
  /** A point on your ship's hull ({ at (m, the ship's frame), n }): a face of its model, picked by its size. */
  function hullPoint() {
    const faces = hullFaces() || [];
    if (!faces.length) return { at: [0, 0, 0], n: [0, 0, 1] };
    const area = (P) => v3.len(v3.cross(v3.sub(P[1], P[0]), v3.sub(P[2], P[0]))) / 2;
    let total = 0; const w = faces.map((q) => (total += area(q.pts)));
    const x = Math.random() * total, q = faces[Math.max(0, w.findIndex((v) => v >= x))];
    const c = q.pts.reduce((s, p) => v3.add(s, v3.mul(p, 1 / q.pts.length)), [0, 0, 0]);
    let n = q.n || v3.norm(v3.cross(v3.sub(q.pts[1], q.pts[0]), v3.sub(q.pts[2], q.pts[0])));
    if (v3.dot(n, c) < 0) n = v3.mul(n, -1); // (outward: away from the ship's middle)
    return { at: c, n: v3.norm(n) };
  }
  /**
   * The DSCF Charon (charon.js): made out when you come near it (within its reveal range, 200,000 km, in gravitational cruise or out),
   * and its beacon heard: a low ping once a cycle, from where it lies in range of your ears, or whenever it's your target.
   */
  function relicStep2() {
    const me = pl.session[pl.flying] || pl.session.ship;
    if (!me) return;
    const here = pl.W(me).p;
    for (const q of pl.session.pois || []) {
      if (q.kind !== 'relic') continue;
      const r = q.relic;
      if (relicStep(profile, pl.session.systemId, r, here)) {
        pl.comm('Scanner', `Signal resolved: ${relicLabel(r, true)}. ${r.about} No docking facilities: it has no port to call.`);
        sound.play('beep', { k: 0.6 }); pl.save();
      }
      // its ping: once a cycle, fainter the farther off (heard within 3 million km, or as your target)
      const cyc = Math.floor(pl.session.t / (r.pingS || 17)), d = v3.len(v3.sub(q.p, here));
      if (pl.session.pingCycle !== cyc && pl.session.pingCycle != null && (d < 3e6 || pl.session.target === q.id)) sound.play('ping', { k: Math.max(0.2, Math.min(0.7, 1.4 - Math.log10(Math.max(10, d)) / 6)) });
      pl.session.pingCycle = cyc;
    }
  }
  function poiStep() {
    const sh = pl.session.ship;
    if (!sh || sh.mode !== 'normal') return;
    pl.session.poiSeen = pl.session.poiSeen || [];
    const here = pl.W(sh).p;
    for (const q of pl.session.pois || []) {
      if (q.kind === 'relic') continue; // (a relic's own: relicStep2)
      const key = `${pl.session.systemId}:${q.id}`;
      if (pl.session.poiSeen.includes(key) || v3.len(v3.sub(q.p, here)) > 10) continue;
      pl.session.poiSeen.push(key);
      poiLoot(q).forEach((l, i) => pl.session.loot.push({ id: `loot:poi:${q.id}:${i}`, fr: { kind: 'body', id: q.body }, p: v3.add(q.off, l.off), name: l.name, value: l.value, kind: l.kind, t: pl.session.t }));
      if (q.kind === 'sos') pl.comm(`The ${q.tag}`, 'Automated distress beacon. No life signs aboard. Cargo bay breached.');
      else if (q.kind === 'pod') pl.comm('Escape pod', 'Beacon active. One occupant, in cryo. Please recover.');
      else if (q.kind === 'debris') pl.comm('Scanner', 'Wreckage: warship hulls, burned out. Materials drifting in the field.');
      else pl.comm(q.name, 'Survey telemetry: nominal. Nothing to report.');
    }
  }
  /** The station's traffic as targets your guns can find (they become real ships once shot at). */
  function trafficProxies() {
    const sc = pl.session.scene, sh = pl.session.ship;
    return pl.session.traffic.filter((n) => n.phase !== 'in' && n.phase !== 'away' && n.phase !== 'jump' && v3.len(v3.sub(n.p, pl.W(sh).p)) < 4).map((n) => {
      const c = makeFighter(sc, 'trader', `${pl.session.systemId}:${n.k}`, sh, v3.sub(n.p, pl.W(sh).p), v3.len(v3.sub(n.p, pl.W(sh).p)), n.f, n.cls);
      c.proxy = n; c.name = n.name; c.id = `f:t${n.k}`;
      return c;
    });
  }
  /** A visiting ship you fired on leaves the schedule and runs, for real. */
  function divert(c) {
    const n = c.proxy;
    pl.session.diverted.add(n.k);
    c.proxy = null; c.crimed = true;
    pl.session.fighters.push(c);
    crime(profile, pl.session.systemId, 'assault', pl.session.scene.mt);
    pl.comm(`${n.cls.name} ${n.name}`, 'Mayday, mayday, we are under fire!');
    callPolice('assault');
    pl.comm(pl.session.scene.station ? pl.session.scene.station.name : 'Authority', 'Cease fire on that ship. There is a bounty on you now.');
    pl.save();
  }
  // ───────── the System Authority: police who answer trouble away from the station, as fast as the system's security allows ─────────
  /** How long the police take to come (s), by the system's security; none in anarchy, or where nobody lives. */
  const POLICE_DELAY = { High: [22, 36], Medium: [45, 75], Low: [95, 150] };
  function securityHere() {
    if (!pl.session.security || pl.session.security.sys !== pl.session.systemId) {
      const P = systemProfile(pl.session.seed, pl.session.systemId, data.space);
      pl.session.security = { sys: pl.session.systemId, level: P ? P.security : 'None' };
    }
    return pl.session.security.level;
  }
  /** Trouble away from the station (pirates on you, or your own crime): the police are on their way, if the system has any. */
  function callPolice(why) {
    const d = POLICE_DELAY[securityHere()];
    if (!d || pl.session.policeAt != null) return;
    if (pl.session.site && !INTENSITY[pl.session.site.intensity].police) return; // a hazardous site: nobody's coming
    const st = pl.session.scene.station;
    if (st && v3.len(v3.sub(pl.W(pl.session.ship).p, st.c)) < 30) return; // the station's own patrols have it
    pl.session.policeAt = pl.session.t + d[0] + Math.random() * (d[1] - d[0]);
    pl.session.policeWhy = why;
  }
  /** The police drop in near you: one or two, with the flash of their arrival. */
  function policeArrive() {
    const sc = pl.session.scene, sh = pl.session.ship, w = pl.W(sh), lvl = securityHere(), n = lvl === 'High' ? 2 : 1;
    pl.session.policeAt = null;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, dir = v3.norm(v3.add(v3.mul(w.f, 0.6), v3.add(v3.mul(w.r, Math.cos(a)), v3.mul(w.u, Math.sin(a) * 0.5))));
      const f = makeFighter(sc, 'patrol', `${pl.session.systemId}:auth:${Math.floor(pl.session.t)}:${i}`, sh, dir, 3.5 + i * 1.2, v3.mul(dir, -1));
      f.authority = true; f.arrive = pl.session.t; f.throttle = 0.9;
      pl.session.fighters.push(f);
    }
    sound.play('arrive');
    const wanted = wantedHere(), who = `System Authority, ${factionName((inhabited(pl.session.seed, starById(pl.session.seed, pl.session.systemId, data.space)) || {}).faction) || sc.sys.name}`;
    pl.comm(who, wanted ? 'You are wanted in this system. Power down and submit, or be destroyed.' : pl.session.fighters.some((f) => f.role === 'pirate') ? 'System Authority vessels responding. Engaging the hostiles.' : 'Responding to a report of a disturbance. Stand by.');
    pl.say(wanted ? 'The police are here, and they want you' : 'The police have arrived', 3);
  }
  /** The pressure where the ship is in a giant's air (bar; 0 out of one), craft.js airStep's c.air. */
  function airBar() { const a = pl.session.ship && pl.session.ship.air; return a ? a.bar : 0; }
  /** Pirates: now and then, away from the station, one finds you; in gravitational cruise it can pull you out. */
  function encounters(dt) {
    const sc = pl.session.scene, sh = pl.session.ship;
    if (pl.flying === 'rover' || sh.mode === 'docked' || sh.mode === 'landed' || sh.mode === 'hyper' || sh.mode === 'glide') return; // (no ambush mid-glide, as none in gravitational cruise; one pending comes once it's over)
    if (pl.session.noEncounters) return; // (a test harness's flight: no random pirates or interdictions, tools/golden-run.mjs; never saved)
    if (sh.cross) return; // (a gravity cross under way, gravity-cross.js: nothing reaches a ship crossing, nor one at rest between the stars)
    if (sh.mode === 'gravity' && pl.session.interdict && !pl.session.interdict.drop) {
      const it = pl.session.interdict;
      if (it && !it.drop) {
        // the tug of war: hold the nose on the escape vector while they pull
        const w = pl.W(sh), off = Math.acos(Math.max(-1, Math.min(1, v3.dot(w.f, it.esc))));
        it.esc = v3.norm(v3.add(it.esc, v3.mul(it.drift, dt * 0.22)));
        if (off < 0.35) it.me += dt * (0.07 + 0.13 * (1 - off / 0.35));
        it.them += dt * 0.07 * (1 + profile.notoriety * 0.05);
        if (it.me >= 1) { pl.comm(it.name, 'Slippery. Next time.'); pl.say('You broke free of the interdiction', 3); pl.session.interdict = null; pl.session.calm = 0; pl.session.scT = 0; }
        else if (it.them >= 1) { it.drop = true; pending.sc = true; sh.hull = Math.max(0, sh.hull - 0.04); sh.warpCool = sc.t + 12; sh.shake = 1; pl.say('Interdicted: pulled out of gravitational cruise. The drive needs a moment', 4); }
      }
      return;
    }
    // pulled out, or you dropped out to face them: here they come
    if (sh.mode !== 'gravity' && pl.session.interdict) return pl.session.interdict.repo ? spawnRecovery() : spawnPirates(Math.random() < 0.3 + profile.notoriety * 0.05 ? 2 : 1);
    const here = pl.W(sh).p, st = sc.station;
    if (st && v3.len(v3.sub(here, st.c)) < 40) return;
    if (pl.session.zone) return; // a battle: no pirates come to that
    // a resource site: pirates hunting the miners, as often as its intensity says, in packs where it's hazardous
    if (pl.session.site && sh.mode === 'normal') {
      const I = INTENSITY[pl.session.site.intensity];
      if (pl.session.fighters.some((f) => f.role === 'pirate')) return;
      pl.session.calm += dt;
      if (pl.session.calm > 25 && Math.random() < (I.pirates / 60) * dt) spawnPirates(1 + Math.floor(Math.random() * I.group));
      return;
    }
    if (pl.session.fighters.some((f) => f.role === 'pirate')) return;
    const lawless = !sc.station && !sc.bases.length;
    pl.session.calm += dt;
    if (pl.session.calm < 60) return; // a breather after the last fight, or after arriving
    const perMin = (lawless ? 0.16 : 0.06) * (1 + profile.notoriety * 0.1) * (sh.silent ? 0.3 : 1) * giantAirOdds(airBar());
    if (sh.mode === 'gravity') {
      pl.session.scT += dt;
      if (!pl.session.interdict && pl.session.scT > 45 && Math.random() < (perMin / 60) * dt) startInterdiction();
      return;
    }
    pl.session.scT = 0;
    if (Math.random() < (perMin / 60) * dt) spawnPirates(Math.random() < 0.3 + profile.notoriety * 0.05 ? 2 : 1);
  }
  /** A pirate reaches for you in gravitational cruise: an escape vector off your nose to hold, a contest to win or lose. */
  function startInterdiction() {
    const sc = pl.session.scene, sh = pl.session.ship, w = pl.W(sh);
    const a = Math.random() * Math.PI * 2, perp = v3.add(v3.mul(w.r, Math.cos(a)), v3.mul(w.u, Math.sin(a)));
    const esc = v3.norm(v3.add(v3.mul(w.f, Math.cos(0.9)), v3.mul(perp, Math.sin(0.9))));
    const name = makeFighter(sc, 'pirate', `${pl.session.systemId}:${Math.floor(pl.session.t)}`, sh, [1, 0, 0], 3, [1, 0, 0]).name;
    pl.session.interdict = { t: pl.session.t, name, esc, drift: v3.norm(v3.cross(esc, w.f)), me: 0, them: 0 };
    pl.comm(name, 'Drop your cargo. Or don\'t, and we\'ll take it off the wreck.');
    pl.say('Interdiction! Hold the escape vector, or J to drop and fight', 5);
  }
  function spawnPirates(n) {
    const sc = pl.session.scene, sh = pl.session.ship, here = pl.W(sh).p;
    {
      for (let i = 0; i < n; i++) {
        const from = behind(sc, sh, i ? -0.6 : 0.6);
        const f = makeFighter(sc, 'pirate', `${pl.session.systemId}:${Math.floor(pl.session.t)}:${i}`, sh, from, 3 + i, v3.mul(from, -1)); // coming up behind, facing you
        pl.session.fighters.push(f);
        if (!pl.session.target || !String(pl.session.target).startsWith('f:')) pl.session.target = f.id;
      }
      pl.session.interdict = null; pl.session.calm = 0;
      callPolice('pirates');
      pl.comm(pl.session.fighters[pl.session.fighters.length - 1].name, ['Nice ship. Ours now.', 'Cut your engines and nobody gets hurt. Much.', 'Wrong system, pilot.'][Math.floor(Math.random() * 3)]);
      pl.say('Pirates: click or B to fire, Z to target them', 4);
    }
  }
  // ───────── a payment plan: interest, reminders, and in default the recovery agents ─────────
  /** The plan's clock: real time (s), whether you're playing or not. A plan opened on the game's clock is moved onto it. */
  const wallNow = () => Date.now() / 1000;
  function planClock() {
    const plan = profile.plan, t = wallNow();
    if (plan && !plan.real) { const d = t - pl.session.scene.mt; plan.opened += d; plan.due += d; plan.accrued += d; plan.real = true; }
    return t;
  }
  /** Each frame: interest by the day, the creditors' reminders, and past the due date, a team sent after you (never onto a pad). */
  function planStep(dt) {
    const plan = profile.plan;
    if (!plan) return;
    const mt = planClock();
    if (accrue(plan, mt)) pl.save();
    const msg = reminder(profile, mt);
    if (msg) { pl.comm(`${plan.issuer.name} Finance`, msg); if (planState(profile, mt).state === 'overdue') pl.say('Payment plan overdue: recovery agents are coming for the ship', 5); pl.save(); }
    if (planState(profile, mt).state !== 'overdue') return;
    const sh = pl.session.ship;
    if (sh.mode === 'docked' || sh.mode === 'hyper' || sh.mode === 'glide' || pl.flying === 'rover' || pl.session.fighters.some((f) => f.repo)) return; // (the recovery team comes once a glide's over)
    if (pl.session.t < (pl.session.repoNext || 0)) return;
    pl.session.repoNext = pl.session.t + 150; // the next team, if this one's lost or beaten
    if (sh.mode === 'gravity') {
      // out of gravitational cruise: they pull you down to them
      if (pl.session.interdict) return;
      startInterdiction();
      Object.assign(pl.session.interdict, { repo: true, name: `${plan.issuer.name} Recovery` });
      pl.comm(`${plan.issuer.name} Recovery`, `Pilot, your plan on the ${plan.name} is in default. Drop out and power down. This does not have to hurt.`);
      return;
    }
    spawnRecovery();
  }
  /** The recovery team: two or three heavy fighters, in the issuer's name, after you and nobody else. */
  function spawnRecovery() {
    const sc = pl.session.scene, sh = pl.session.ship, plan = profile.plan;
    if (!plan) { pl.session.interdict = null; return; }
    const n = typeOf(plan.typeId).price > 50000 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const from = behind(sc, sh, i % 2 ? -0.6 : 0.6);
      const f = makeFighter(sc, 'pirate', `repo:${Math.floor(pl.session.t)}:${i}`, sh, from, 2.5 + i, v3.mul(from, -1), SHIP_CLASSES.find((c) => c.id === 'kestrel'));
      Object.assign(f, { repo: true, name: `Recovery ${['One', 'Two', 'Three'][i]}`, faction: plan.issuer.faction, wanted: false, bounty: 0, dmgK: 0.85 });
      pl.session.fighters.push(f);
      if (!pl.session.target || !String(pl.session.target).startsWith('f:')) pl.session.target = f.id;
    }
    pl.session.interdict = null; pl.session.calm = 0;
    pl.comm(`${plan.issuer.name} Recovery`, `${plan.owed.toLocaleString('en-US')} cr overdue on the ${plan.name}. We are here to collect it, one way or the other.`);
    pl.say('Recovery agents: they\'ve come to take the ship back', 4);
  }
  /** Caught in default: the ship and the one on the plan taken, the hold emptied; you come round at the issuer's station in a Linnet. */
  function repossessed() {
    const sh = pl.session.ship, plan = profile.plan;
    pl.session.booms.push({ fr: sh.fr, pf: sh.p.slice(), t: pl.session.t, size: 140, seed: 7 });
    sound.play('boom', { size: 160 });
    profile.vouchers = profile.vouchers.filter((v) => v.system !== pl.session.systemId);
    const msg = repossess(profile);
    // to the issuer's station (its system, if it's another), docked
    if (plan.issuer.system !== pl.session.systemId) {
      const scene = systemScene(pl.session.seed, plan.issuer.system, data.space, pl.session.scene.mt);
      scene.t = pl.session.t;
      Object.assign(pl.session, { scene, sky: skyFor(pl.session.seed, scene.sys, data.space), systemId: plan.issuer.system, traffic: [], phases: {}, at: null, inside: false, target: 'station', route: null, policeAt: null });
    }
    Object.assign(pl.session, { fighters: [], beams: [], loot: [], interdict: null, calm: 0, scT: 0, rover: null, skiff: null, suit: null, repoNext: 0 });
    if (pl.flying && pl.flying !== 'ship') pl.flying = 'ship';
    pl.replaceShip();
    pl.say(msg, 9);
    pl.comm(`${plan.issuer.name} Finance`, 'The debt is settled. The Linnet is ours to give and yours to keep. Try to keep up with your payments next time.');
    pl.save();
  }
  /** The selected ship turning in the shipyard's window: drawn into a small picture (a canvas) each frame. */

  /** Your ship broken up: the insurer pulls you out, at a price; unless you're in default on a payment plan, and the creditors take everything back. */
  function destroyed() {
    haptics.stopAll(); // (the rumble ends with the ship: the explosion's own thump follows)
    if (profile.plan && planState(profile, planClock()).state === 'overdue') return repossessed();
    const sh = pl.session.ship, sc = pl.session.scene, fee = Math.min(profile.credits, rebuyOf(pl.shipType(), PRICES.rebuy));
    profile.credits -= fee;
    const lost = profile.vouchers.filter((v) => v.system === pl.session.systemId).length;
    profile.vouchers = profile.vouchers.filter((v) => v.system !== pl.session.systemId);
    pl.session.booms.push({ fr: sh.fr, pf: sh.p.slice(), t: pl.session.t, size: 140, seed: 7 });
    sound.play('boom', { size: 160 });
    pl.session.fighters = [];
    sh.hull = 1; sh.shield = 1; sh.fuel = Math.max(sh.fuel, 0.5);
    if (sc.station && !wantedHere()) placeOnPad(sc, sh, GUEST[0], { down: true });
    pl.say(`Ship destroyed. The insurer has you back, for ${fee.toLocaleString('en-US')} cr${lost ? `; ${lost} unclaimed bount${lost > 1 ? 'ies' : 'y'} lost` : ''}`, 7);
    pl.comm('Insurer', 'Claim settled. Try to bring this one back in one piece.');
    pl.save();
  }

  const firing = () => !pl.panel && !(pl.session && pl.session.fcam) && (pl.mouseDown || (pl.flying === 'ship' && !pl.session.ship.gear && (cheld('ship.fire') || touch.fire))); // gear down, the triggers are for landing
  const firing2 = () => !pl.panel && !(pl.session && pl.session.fcam) && pl.flying === 'ship' && !pl.session.ship.gear && cheld('ship.fire2');
  /** The fire groups (firegroups.js): up to ten, A to J, made whole from the save; and the one selected. */
  const fireGroups = () => { profile.fireGroups = normalizeGroups(profile.fireGroups); if (adoptFireGroups(profile, typeOf, HARDPOINTS)) pl.save(); return profile.fireGroups; }; // (an older save's class-wide settings made over for each ship's hardpoints, once)
  const groupNow = () => { const L = fireGroups(); pl.session.fireGroup = Math.min(pl.session.fireGroup || 0, L.length - 1); return L[pl.session.fireGroup]; };
  /** Every hardpoint of the ship flown with what it holds: [{ slot, item }] (item null: empty). */
  const fittedNow = () => { const slots = slotsFor(pl.shipType()), f = fitOf(profile.outfit, slots); return slots.map((slot) => ({ slot, item: weaponItem(f[slot.id]) })); };
  /** Where a hardpoint stands in the group selected: 'P' (1), 'S' (2), '-', or null (empty). */
  const hpTrigger = (slot, item) => slotTrigger(groupNow(), profile.shipId, slot, item);
  /**
   * What's firing now: the hardpoints the group puts on the trigger or triggers held (the right trigger's, the left's, both
   * if both are down), as { ids (a Set), guns: [craft's guns], miners: [craft's mining lasers] }; null with none.
   */
  function heldNow() {
    const G = groupNow(), fit = fittedNow(), ids = new Set();
    for (const [t, down] of [['P', firing()], ['S', firing2()]]) if (down) for (const f of slotsOn(G, profile.shipId, fit, t)) ids.add(f.slot.id);
    if (!ids.size) return null;
    const c = pl.session.ship;
    return { ids, guns: (c.guns || []).filter((g) => ids.has(g.slot.id)), miners: (c.miners || []).filter((m) => ids.has(m.slot.id)) };
  }
  /** Whether the ship has a utility of the fire groups fitted. */
  const fgFitted = (k) => (pl.kitFitted()[k] || 0) > 0;
  /** The utilities on the triggers go off as a trigger goes down (once a press, not while it's held). */
  function triggerKit() {
    const P = pl.flying === 'ship' && firing(), S = pl.flying === 'ship' && firing2(), G = groupNow();
    if (P && !pl.session.trigP) for (const k of kitOn(G, 'P')) pl.command(k);
    if (S && !pl.session.trigS) for (const k of kitOn(G, 'S')) pl.command(k);
    pl.session.trigP = P; pl.session.trigS = S;
  }
  return { wantedHere, selSub, cycleSubsystem, combat, joinSide, zoneStep, ringStep, slotsFor, shipGuns, velOf, roundsSeen, turretMode, minerBeams, hookStep, relicStep2, poiStep, callPolice, startInterdiction, spawnPirates, wallNow, planClock, fireGroups, groupNow, fittedNow, hpTrigger, heldNow, fgFitted };
}
