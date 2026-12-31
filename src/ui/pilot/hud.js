// The pilot's HUD data (split out of src/ui/pilot.js; the HUD styles draw it: src/flight/hudstyles/, src/flight/hud.js): hudOpts, the one object every
// style draws from (the craft, the target and its hologram, the radar, the prompts, the feedback's chips and banners), the holograms' outlines, the
// world between you and a target, and the probes' mapping line.
// Made by hudOps(pl) (no behavior of its own beyond the code moved here): pl is the pilot's shared object (src/ui/pilot.js), whose getters and setters
// reach the pilot's live state and functions; every name read through it is listed in docs/engine/pilot-split.md.
import { groundUnder, v3, stationFrame, fromStation, STATION, PADS, fromBody, rotate as rotate3, stationById, stationsOf } from '../../flight/world3d.js';
import { spireWorld, aerostatsOf, aerostatById, aerostatNear, kindOf } from '../../flight/aerostat.js';
import { queueLine, clearanceLeft, dirToWorld, toWorld, ortho, baseNear, scCeiling, jumpCheck, JUMP_ALIGN, glideInfo, FUEL_SC } from '../../flight/craft.js';
import { dockRect } from '../../flight/dockmenu.js';
import { paintBall, paintStar } from '../../flight/sysmap.js';
import { pad } from '../gamepad.js';
import { promptOf, helpFor } from '../controls.js';
import * as UI from '../../render/ui.js';
import { hudStyle } from '../../render/ui.js';
import { pingLevel, pingSpread } from '../../flight/charon.js';
import { FG_KIT, FG_LETTERS, slotsOn } from '../../flight/firegroups.js';
import { faunaMesh } from '../../flight/fauna.js';
import { SpaceRenderer } from '../../flight/render.js';
import { roverStatus } from '../../flight/rover-cab.js';
import { coordsAt } from '../../flight/geo.js';
import { marksOn, markPos, markText, surfaceTo, headingTo } from '../../flight/waypoint.js';
import { BEACON_RANGE_KM } from '../../flight/wpbeacon.js';
import { fmtDist, targetBig } from '../../flight/hud.js';
import { northUp } from '../../flight/holo.js';
import { padView } from '../../flight/padview.js';
import { CZ } from '../../flight/conflict.js';
import { TURRET_MODE_NAMES, WEAPONS, lead } from '../../flight/weapons.js';
import { typeOf } from '../../flight/shiptypes.js';
import { chartOf } from '../../flight/explore.js';
import { planState, DAY as PLAN_DAY } from '../../flight/finance.js';
import { shipTypeMesh, npcMesh, stationMesh, baseMesh, canisterMesh, beetleMesh } from '../../flight/models.js';
import { oceanStationMesh } from '../../flight/oceanmesh.js';
import { probesFor, coverage } from '../../flight/probes.js';
import { kitOf as beetleKit, roofOf } from '../../flight/beetle.js';
import { shipModel } from '../../render/hull3d.js';
import { crossHud, crossCancelWhy } from '../../flight/gravity-cross.js';
import { UTIL } from '../../flight/kit.js';
import { nextStep, goalPoint } from '../../flight/missions.js';
import { shipModules } from '../../flight/shipsys.js';
import { hex, clamp01 } from '../../render/gfx.js';
import { abortWhy } from '../../flight/continuum.js';
import { gameLog } from '../../flight/msglog.js';
import { syncLive } from '../../flight/msgpanel.js';
import { GUN_RANGE, TARGET_KM } from './consts.js';

export function hudOps(pl) {
  const { renderer, profile, stick, feedback } = pl; // (the pilot's own objects, fixed for its life)
  // a hull's outline for the dashboard's holograms: its outer faces only, without the gear, lights and inside (a
  // station's lamps too: its approach beacons run kilometers out and would shrink it to a dot), cached
  const holos = new Map();
  function holoOf(id, mesh, lamps = false) {
    if (!holos.has(id) && typeof mesh === 'function') mesh = mesh(); // (a mesh made only when its hologram is not kept yet: the survey ship's list was made again each frame, docs/engine/cpu-frame.md)
    if (!holos.has(id) && mesh) {
      // (a creature's glowing parts are its skin: kept, or its hologram shows the far side through the gaps)
      const shown = mesh.filter((q) => (q.kind === 'ext' || q.kind === 'glass' || (lamps && q.kind === 'lamp')) && !q.gear && !q.inner && !q.both && q.pts && q.pts.length >= 3);
      const kept = shown.filter((q) => q.keep).map((q) => q.pts); // (faces that always show, whatever their size)
      // (all of it, however dense: the hologram shows only the side turned toward you, and a face left out would be a
      // hole to see the far side through)
      const polys = shown.filter((q) => !q.keep).map((q) => q.pts).concat(kept);
      holos.set(id, { id, polys });
    }
    return holos.get(id) || null;
  }
  /**
   * The target as the dashboard shows it, seen from you (me: your craft's world frame): a hull, a station, a
   * settlement or a canister as a hologram ({ holo, b: its axes, v: the view }), turned as it is; a world as its own
   * lit, turning ball ({ ball: a canvas }); a star ({ star }). Null for what has no shape (a signal, a mission's mark).
   */
  function targetView(id, ti, me) {
    const sc = pl.session.scene, v = ortho(v3.sub(ti.p, me.p), me.u), mk = (key, mesh, b) => ({ holo: holoOf(key, mesh), b, v });
    if (id.startsWith('f:')) { const f = pl.session.fighters.find((x) => x.id === id); if (f) return { ...mk(`npc:${f.cls.id}`, npcMesh(f.cls), pl.W(f)), hits: (f.hits || []).map((h) => ({ age: sc.t - h.t, dir: h.dir, shield: h.shield })).filter((h) => h.age >= 0 && h.age < 1.6) }; }
    if (id.startsWith('npc:')) { const n = pl.session.traffic.find((x) => x.id === id); if (n) return mk(`npc:${n.cls.id}`, npcMesh(n.cls), { f: n.f, r: n.r, u: n.u }); }
    if (id.startsWith('sc:')) { const n = (pl.session.scShips || []).find((x) => x.id === id); if (n) return mk(`npc:${n.cls.id}`, npcMesh(n.cls), ortho(n.dir, [0, 0, 1])); }
    const stv = stationById(sc, id);
    if (stv) return mk(`station:${stv.type}`, stationMesh(stv.type), stationFrame(stv, sc.t));
    const base = sc.bases.find((x) => x.id === id);
    if (base) { const body = sc.byId[base.bodyId]; return mk(base.ocean ? 'oceanbase' : 'base', base.ocean ? oceanStationMesh(1) : baseMesh(), { f: fromBody(body, base.f), r: fromBody(body, base.r), u: fromBody(body, base.u) }); }
    if (id.startsWith('spire:')) { const sp = aerostatById(sc, id.slice(6)); if (sp) { const w = spireWorld(sc, sp); return mk(`aero:${sp.kind}`, kindOf(sp).holo(), { f: w.f, r: w.r, u: w.u }); } }
    if (id.startsWith('fauna:')) { const m = pl.faunaOf(id); if (m) return { holo: holoOf(`${m.sp}:${m.frame}`, faunaMesh(m.sp, m.frame), true), b: { f: m.f, r: m.r, u: m.u }, v }; } // (its wings beating, its limbs gripping, its bell pulsing in the hologram too)
    if (id.startsWith('loot:')) { const l = pl.session.loot.find((x) => x.id === id); if (l && l.kind !== 'ore') { const t = pl.session.t * 0.3 + l.t; return mk('canister', canisterMesh(), ortho([Math.cos(t), Math.sin(t), 0.2], [0, 0, 1])); } }
    const b = sc.byId[id];
    // a world or a star as its own surface, the dashboard turning it to a hologram (as big as the panel's room allows)
    // (north up, whichever way you're rolled: the ball turns only as you move round it and as it spins)
    const br = targetBig() ? 15 : 9, vN = b && northUp(v3.sub(ti.p, me.p), b.axis || [0, 0, 1], me.u);
    if (b && b.kind === 'star') return { star: { cls: b.b && b.b.cls, c: b.b && b.b.color ? hex(b.b.color) : [255, 230, 170] }, ball: b.b && (b.b.cls === 'BH' || b.b.cls === 'N') ? null : paintStar(b, br, pl.session.t), ballKey: `star:${br}:${Math.floor(pl.session.t * 4)}`, globe: { b: { axis: vN.u, basis: [v3.mul(vN.f, -1), vN.r, vN.u], spin: -pl.session.t * 0.05 }, cam: vN } }; // (the grid in the frame paintStar paints in: its equator across the middle, turning as its surface does; in the right-handed view the turn about its axis runs the other way)
    if (b) {
      const q = (x) => Math.round(x * 30), key = `${sc.texSeed}:hud:${br}:${[...vN.f, ...vN.u].map(q).join(',')}:${Math.round((b.spin || 0) * 60)}`;
      return { ball: paintBall(b, sc.texSeed, br, vN, v3.mul(b.c, -1), 0.22, key), ballKey: key, globe: { b, cam: vN } };
    }
    return null;
  }

  /** The world (or the star) between a point and a target, if the line to it passes through one before getting there. */
  function occluder(sc, P, T, targetId) {
    const D = v3.sub(T, P), L = v3.len(D);
    if (L < 1e-9) return null;
    const dir = v3.mul(D, 1 / L);
    let best = null;
    for (const b of sc.bodies) {
      if (b.id === targetId) continue;
      const d = v3.sub(b.c, P), t = v3.dot(d, dir), m2 = v3.dot(d, d) - t * t, R = b.R * 0.999;
      if (m2 >= R * R) continue;
      const s1 = t - Math.sqrt(R * R - m2); // where the line goes into it
      if (s1 > 0 && s1 < L - 0.05 && (!best || s1 < best.s)) best = { name: b.name, s: s1 };
    }
    return best;
  }

  /** The mapping under way on the world targeted, for the HUD: how much is covered, the probes fired and the number it takes. */
  function mapLine() {
    const b = pl.session.target && pl.session.scene.byId[pl.session.target], M = b && pl.session.mapRuns && pl.session.mapRuns[b.id];
    if (!b || !M) return null;
    const lvl = ((chartOf(profile, pl.session.systemId) || { bodies: {} }).bodies[b.id]) || 0, n = probesFor(b.R);
    return lvl >= 2 ? null : `PROBES ${b.name.toUpperCase()}: ${Math.round(coverage(M.impacts, n, M.view, M.face) * 100)}% · ${M.fired}/${n}`;
  }

  /** A gravity cross's lines for the HUD (gravity-cross.js crossHud): where to and how far, the time left; J stops it, or from rest goes on. */
  function crossPrompts(K) {
    const H = crossHud(pl.session), J = pl.session.jump, nm = String(H.toName).toUpperCase(), out = [];
    const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    if (H.stopped) {
      const want = pl.session.ship.jumpTo && [J.leg.targetId, J.leg.otherId].includes(pl.session.ship.jumpTo.id) ? pl.session.ship.jumpTo.name : J.leg.toName;
      out.push(`DEEP SPACE: ${H.goneLy.toFixed(2)} LY FROM ${String(H.fromName).toUpperCase()}, ${H.leftLy.toFixed(2)} TO ${nm}`);
      out.push(`${K('J', 'ship.drive')} ${want === H.fromName ? 'BACK' : 'ON'} TO ${String(want).toUpperCase()}`);
      return out;
    }
    if (J.phase === 'waiting') out.push(`CHARTING ${nm}`);
    else if (J.phase === 'in') out.push(`GRAVITY CROSS: ${nm} ${mmss(H.secsLeft || 0)}`);
    else out.push(`GRAVITY CROSS TO ${nm}: ${H.leftLy < 0.1 ? fmtDist(H.leftLy * 9.4607304725808e12) : `${H.leftLy.toFixed(2)} LY`} · ${mmss(H.secsLeft || 0)}`);
    if (!crossCancelWhy(pl.session)) out.push(`${K('J', 'ship.drive')} ${J.phase === 'deep' || J.phase === 'waiting' ? 'STOP IN DEEP SPACE' : 'STOP THE CROSS'}`);
    return out;
  }
  function hudOpts(c, cam) {
    const sc = pl.session.scene, cw = pl.W(c).p;
    const o = { scene: sc, craft: c, cam, nose: pl.W(c), t: pl.session.t, craftWorld: cw, target: pl.targetInfo(pl.session.target), stick, prompts: [], blips: [], marks: [], comms: pl.session.comms.slice(-6).map((m) => ({ ...m, age: pl.session.t - m.t })) };
    // what's behind a world from here: its marks hidden, the target's brackets in the far side's color
    o.hidden = (p) => !!occluder(sc, cam.p, p);
    if (o.target && !o.target.behind && o.target.kind !== 'planet' && o.target.kind !== 'moon' && o.target.kind !== 'star' && o.hidden(o.target.p)) o.target = { ...o.target, behind: true };
    if (pl.session.route && c.kind === 'ship') { const i = pl.session.route.stops.findIndex((x) => x.id === (c.jumpTo && c.jumpTo.id)); o.route = { name: pl.session.route.name, left: i >= 0 ? pl.session.route.stops.length - i : pl.session.route.stops.length }; }
    o.chase = pl.session.views[c.kind] === 'chase' || pl.session.views[c.kind] === 'free'; // (the camera behind the craft: what reads off the nose is laid out round it)
    o.nightVision = !!pl.session.nv;
    o.probeLine = c.kind === 'ship' ? mapLine() : null;
    o.figures = renderer.figureLabels || []; // (the constellations' names, where the sky pass put them this frame)
    // the reticle: on the nose's line, far ahead; and a dot for each gun, where its line is at the target's distance
    // (a ship ahead within reach), or 500 m: so you see where each weapon, on its own hardpoint, will put its shot
    if (c.kind === 'ship' && (c.mode === 'normal' || c.mode === 'landed')) {
      const g = pl.shipGuns(c), w = pl.W(c), ti = pl.targetInfo(pl.session.target);
      let D = 0.5;
      if (ti && ti.kind === 'ship' && ti.p) { const d = v3.sub(ti.p, w.p), along = v3.dot(d, w.f), dl = v3.len(d); if (along > 0.08 && along < GUN_RANGE && along / dl > 0.92) D = along; }
      const lit = (slot) => { const f = pl.fittedNow().find((q) => q.slot.id === slot.id); return !!f && f.item && pl.hpTrigger(f.slot, f.item) !== '-'; }; // (a hardpoint on neither trigger in this group: its dot dimmed)
      o.gunDots = [];
      const dot = (m, kind, f = w.f, d = D) => { const q = SpaceRenderer.projectPicture(cam, v3.add(m, v3.mul(f, d))); if (q) o.gunDots.push({ x: q.x, y: q.y, kind }); };
      // each gun along its own line, as its mount has laid it: on the target (gimbal or turret), or blocked by the hull
      const aims = c === pl.session.ship && pl.session.aims ? pl.session.aims : null;
      if (aims) for (const a of aims) dot(a.from, !lit(a.slot) ? 'dim' : !a.clear ? 'blocked' : a.on ? 'lock' : 'laser', a.dir, a.who && a.clear ? Math.max(0.08, v3.dot(v3.sub(pl.W(a.who).p, a.from), a.dir)) : D);
      else (c.guns || []).forEach((q, i) => dot(g.lasers[i], !lit(q.slot) ? 'dim' : 'laser'));
      (c.miners || []).forEach((q, i) => dot(g.miners[i], lit(q.slot) ? 'mining' : 'dim'));
      // a kinetic weapon's lead: where to put the nose for the rounds to meet the target (a ship in reach)
      const kg = pl.kinGuns(c)[0];
      if (kg && ti && ti.kind === 'ship' && ti.p) {
        const wp = WEAPONS[kg.item.kind], tf = pl.session.fighters.find((f) => f.id === pl.session.target);
        if (tf && v3.len(v3.sub(ti.p, w.p)) < wp.range * 1.3) o.lead = SpaceRenderer.projectPicture(cam, lead(w.p, ti.p, v3.sub(pl.velOf(tf), pl.velOf(c)), wp.speed));
      }
      o.mount = c.mount && c.mount !== 'fixed' ? (c.mount === 'turret' ? `TURRETS: ${TURRET_MODE_NAMES[pl.session.turretMode || 'target'].toUpperCase()}` : 'GIMBALLED') : null;
      o.boresight = SpaceRenderer.projectPicture(cam, v3.add(w.p, v3.mul(w.f, 1e5)));
    }
    // the nose's line, far ahead, whatever the drive's doing (the reticle and what reads off the nose are drawn round it)
    if (!o.boresight && c.kind !== 'suit') o.boresight = SpaceRenderer.projectPicture(cam, v3.add(cw, v3.mul(pl.W(c).f, 1e5)));
    // where the ship's course leads (its motion over the ground, or the station, or the star), when it's moving
    if (c.kind !== 'suit' && c.mode === 'normal' && c.v && v3.len(c.v) > 0.005) o.path = SpaceRenderer.projectPicture(cam, v3.add(cw, v3.mul(v3.norm(dirToWorld(sc, c.fr, c.v)), 1e5)));
    o.fireGroup = c.kind === 'ship' && pl.fireGroups().length > 1 ? FG_LETTERS[pl.session.fireGroup || 0] : null;
    o.hooks = c.kind === 'ship' ? (pl.session.hooks || []).length : 0;
    if (c.kind === 'ship') {
      const K = pl.kitFitted(), A = c.ammo || {};
      o.kit = [...[...new Set(pl.kinGuns(c).map((g) => g.item.kind))].map((kd) => `${WEAPONS[kd].short} ${pl.kinGuns(c).filter((g) => g.item.kind === kd).reduce((a, g) => a + ((c.mags || {})[g.slot.id] ?? 0), 0)}`), K.heatsink && `HS ${A.heatsink ?? 0}`, K.chaff && `CH ${A.chaff ?? 0}`, K.cells && `SC ${A.cells ?? 0}`, K.ecm && (c.ecmReady > pl.session.t ? 'ECM ..' : 'ECM')].filter(Boolean).join('  ');
      // the fire groups, for the hardpoints' brackets: the primary trigger's group down the left, the other's down the right
      {
        const cap = Math.max(0, Math.min(1, c.cap ?? 1));
        // one bar for each hardpoint's weapon, led by the hardpoint's number: a laser's the capacitor, a kinetic gun's its own magazine, a mining laser's the capacitor too
        const bar = ({ slot, item }) => (item.cls === 'kinetic' ? { k: ((c.mags || {})[slot.id] ?? 0) / item.rounds, txt: `${slot.n} ${item.short} ${(c.mags || {})[slot.id] ?? 0}`, c: [255, 190, 110] } : item.cls === 'mining' ? { k: cap, txt: `${slot.n} MN`, c: [255, 190, 110] } : { k: cap, txt: `${slot.n}` });
        // the utilities on a trigger: each its rounds left (the ECM ready or charging)
        const kitBar = (k) => { const n = k === 'ecm' ? null : (A[k] ?? 0), full = k === 'ecm' ? 1 : Math.max(1, UTIL[k].ammo * (K[k] || 1)); return { k: k === 'ecm' ? (c.ecmReady > pl.session.t ? 0.3 : 1) : n / full, txt: { heatsink: `HS ${n}`, chaff: `CH ${n}`, cells: `SC ${n}`, ecm: 'ECM' }[k], c: [150, 210, 255] }; };
        // (down each side, what's on that trigger in the group selected: its hardpoints, then utilities)
        const G = pl.groupNow(), fit = pl.fittedNow(), on = (t) => [...slotsOn(G, profile.shipId, fit, t).map(bar), ...FG_KIT.filter((k) => G[k] === t && K[k]).map(kitBar)];
        o.hpGroups = [on('P'), on('S')];
      }
      o.sink = c.sinkUntil > pl.session.t; o.silent = !!c.silent; o.chaff = c.chaffUntil > pl.session.t; o.cell = c.cellUntil > pl.session.t; o.hardpoints = c.mode !== 'normal' ? null : pl.session.hardpoints ? (pl.session.hpK >= 1 ? 'DEPLOYED' : 'DEPLOYING') : pl.session.hpK > 0 ? 'RETRACTING' : null;
    }
    if (profile.plan) { const st = planState(profile, pl.planClock()); if (st.state === 'overdue') { o.debt = 'PLAN OVERDUE: RECOVERY AGENTS'; o.debtLate = true; } else if (st.left < 3 * PLAN_DAY) o.debt = `PLAN DUE IN ${Math.ceil(st.left / PLAN_DAY)}D: ${st.owed.toLocaleString('en-US')} CR`; }
    o.mapping = pl.session.mapping && c.kind === 'ship' ? `MAPPING ${pl.session.mapping.name.toUpperCase()} ${Math.round((pl.session.mapping.t / 9) * 100)}%` : null;
    o.siteName = pl.session.site ? pl.session.site.name : pl.session.ringIn ? (pl.session.ringIn.nameAt ? pl.session.ringIn.nameAt(pl.session.ringRr) : pl.session.ringIn.name) : null; // (in real rings, Sol's, the band you're in)
    if (pl.session.zone && pl.session.fights && pl.session.fights[pl.session.zone.id]) {
      const z = pl.session.zone, F = pl.session.fights[z.id], first = (n) => n.split(' ')[0].toUpperCase();
      o.siteName = F.over ? `${first(z[F.over])} WON` : `${first(z.a)} ${CZ[z.intensity].lose - F.lost.a} : ${CZ[z.intensity].lose - F.lost.b} ${first(z.b)}${pl.session.czSide ? ` · YOU: ${first(z[pl.session.czSide])}` : ' · NO SIDE'}`;
    }
    if (c.kind === 'rover') { o.holo = holoOf(`own:rover:${beetleKit(c.roverKit)}`, beetleMesh(roofOf(c.roverUtility), beetleKit(c.roverKit))); o.roverLine = roverStatus(c, pl.roverLift(c)); o.roverKitLine = pl.beetleLine(c); } // (the rover's dashboard has its hologram too)
    if (c.kind === 'ship') { const T = typeOf(c.type), M = T.mesh === 'ship' ? shipModel() : null; o.holo = T.mesh === 'ship' ? holoOf('own:ship', () => M && M.tris.filter((q) => q.kind !== 'gear').map((q) => ({ kind: 'ext', pts: [q.a, q.b, q.c] }))) : holoOf(`own:${T.mesh}`, shipTypeMesh(T.mesh)); }
    if (o.target && o.target.p && (c.kind === 'ship' || c.kind === 'rover')) o.target.view = targetView(pl.session.target, o.target, pl.W(c)); // (the rover's dashboard shows it as the ship's does)
    o.freeLook = !!(pl.session.look && pl.session.look.on); o.altFlight = !!pl.session.altFlight && c.kind !== 'rover'; o.radarK = pl.session.radarK || 1;
    // the fuel the ship's burning (t an hour): gravity drive drinks it, the thrusters don't (craft.js FUEL_SC; the jumps take theirs at once)
    if (c.kind === 'ship') o.fuelUse = c.mode === 'gravity' ? FUEL_SC * ((c.spec && c.spec.fuelK) ?? 1) * 3600 * typeOf(c.type).tank : 0;
    // the docked menu's room in the middle, for the comms to keep left of
    o.dockBox = c === pl.session.ship && !pl.panel && pl.dock.a > 0.02 ? dockRect(UI.UW, UI.UH, pl.dockState().filter((q) => !q.tile).length) : null;
    if ((c.kind === 'ship' || c.kind === 'rover') && !c.pips) c.pips = [4, 4, 4];
    if (c.kind === 'rover') o.roverJet = { jet: c.jet ?? 1, on: !!c.jetOn, assistOn: c.assist === true, recall: pl.session.recall ? Math.ceil(pl.session.recall.t) : null };
    // a target round the far side of a world: marked as such
    if (o.target && o.target.p) { const occ = occluder(sc, cam.p, o.target.p, pl.session.target); if (occ) o.target = { ...o.target, behind: occ.name }; }
    const st = sc.station;
    if (st) {
      const fr = stationFrame(st, sc.t), d = v3.len(v3.sub(cw, st.c));
      if (c.fr.kind !== 'station' && d < 20 && c.kind !== 'rover') o.slot = fromStation(fr, [STATION.L / 2, 0, 0]);
      if (c.fr.kind === 'station' && c.dock) { const pad = PADS.find((p) => p.n === c.dock); o.pad = { n: pad.n, p: fromStation(fr, pad.c) }; }
      if (d < 10) o.blips.push({ p: st.c, kind: 'station' });
    }
    const near = c.kind !== 'rover' && baseNear(sc, c);
    { const sp = aerostatById(sc, c.spireId || 'sagan'); if (sp && c.dockSpire && !c.atSpire) { const w = spireWorld(sc, sp), pd = sp.pads[c.dockSpire - 1]; o.pad = { n: c.dockSpire, p: v3.add(w.p, v3.sub(rotate3(pd.P, sp.body.axis, sp.body.spin), rotate3(sp.P, sp.body.axis, sp.body.spin))) }; } }
    if (near && c.dockBase && c.dockBase.base === near.id && !c.atBase) { const pad = near.pads.find((p) => p.n === c.dockBase.pad), body = sc.byId[near.bodyId]; o.pad = { n: pad.n, p: v3.add(body.c, v3.mul(fromBody(body, pad.nb), body.R + near.h)) }; }
    // close to the pad you've been given, the radar turns into it: the pad held still, your ship over it, live
    {
      // (for the ship only, and its own: switching to the rover, the ship's pad doesn't linger on its dashboard)
      if (pl.session.padOf !== c) { pl.session.padOf = c; pl.session.padMorph = 0; pl.session.padLast = null; }
      const pv = c.kind === 'ship' && c.mode !== 'gravity' ? padView(sc, c) : null, dt = Math.max(0, Math.min(0.1, pl.session.t - (pl.session.padT ?? pl.session.t)));
      pl.session.padT = pl.session.t;
      pl.session.padMorph = clamp01((pl.session.padMorph || 0) + (pv ? dt : -dt) * 2.5);
      if (pv) pl.session.padLast = pv;
      // (fading out, off the pad, it's no longer down on it)
      if (pl.session.padMorph > 0 && (pv || pl.session.padLast)) { o.padView = pv || { ...pl.session.padLast, docked: false }; o.padMorph = pl.session.padMorph; }
      else pl.session.padLast = null;
    }
    for (const n of pl.session.traffic) o.blips.push({ p: n.p, kind: 'ship', f: n.f });
    // for the radar in gravitational cruise (and a world close by in normal space): the star, the worlds, the station, the ships in gravitational cruise
    o.bodies = sc.bodies.map((b) => ({ p: b.c, R: b.R, kind: b.kind === 'star' ? 'star' : b.kind === 'moon' ? 'moon' : 'planet' }));
    for (const s2 of stationsOf(sc)) o.bodies.push({ p: s2.c, R: 1, kind: 'station' });
    o.scBlips = (pl.session.scShips || []).map((n) => ({ p: n.p, kind: 'ship', f: n.dir }));
    o.lockKm = TARGET_KM;
    for (const f of pl.session.fighters) { const w = pl.W(f); o.blips.push({ p: w.p, kind: 'ship', f: w.f, hostile: pl.hostileTo(f) }); }
    // what's drifting to be scooped: wreck materials and cargo, and a salvage mission's canister
    for (const l of pl.session.loot) o.blips.push({ p: toWorld(sc, l.fr, l.p), kind: 'object' });
    for (const m of pl.missionsHere()) if (m.kind === 'salvage' && m.stage === 'go') { const gp = goalPoint(sc, m); if (gp) o.blips.push({ p: gp, kind: 'object' }); }
    for (const m of pl.missionsHere()) if (m.kind === 'derelict' && m.stage === 'go') { const gp = goalPoint(sc, m); if (gp) o.blips.push({ p: gp, kind: 'object' }); }
    // the DSCF Charon, a contact whose beacon pulses (a ring that spreads and fades once a cycle)
    for (const q of pl.session.pois || []) if (q.kind === 'relic') o.blips.push({ p: q.p, kind: 'object', ping: pingLevel(q.relic, pl.session.t), pingAt: pingSpread(q.relic, pl.session.t) });
    // the rocks about you (a ring's, a belt's), for the radar, to its scale
    o.rocks = pl.session.rocks ? pl.session.rocks.list : null;
    o.hit = c.kind === 'ship' && pl.session.t - (c.lastHit ?? -99) < 0.15 ? (c.shield > 0 ? 'shield' : 'hull') : null;
    o.shieldHits = c.kind === 'ship' ? (c.hits || []).map((h) => ({ age: sc.t - h.t, dir: h.dir, shield: h.shield })).filter((h) => h.age >= 0 && h.age < 1.6) : null;
    o.wanted = pl.wantedHere();
    if (pl.session.ap) o.ap = pl.session.ap;
    o.dockComputer = profile.dockComputer !== false;
    if (st && o.slot) {
      // how far, and how fast you're closing: the station is big enough that its size fools the eye
      const toSlot = v3.sub(o.slot, cw), d = v3.len(toSlot), vW = dirToWorld(sc, c.fr, c.v);
      o.slotInfo = { d, closing: v3.dot(vW, v3.mul(toSlot, 1 / (d || 1))) * 1000, hull: Math.max(0, v3.len(v3.sub(cw, st.c)) * 1000 - STATION.R) };
    }
    // near a world: the pitch ladder, and the altitude gauge with the line gravity drive needs
    if ((c.kind === 'ship' || c.kind === 'skiff') && c.fr.kind !== 'station' && c.mode !== 'hyper' && c.mode !== 'docked' && !(st && v3.len(v3.sub(cw, st.c)) < 20)) {
      const g = scCeiling(sc, cw);
      // near a star (within three of its radii): the same gauge, the line the one where gravity drive drops you out of it
      if (g.body && g.body.kind === 'star' && g.alt < g.body.R * 3) o.gauge = { ...g, shown: g.alt, star: true, warn: c.mode === 'gravity' && g.alt < g.min * 1.6 };
      else if (g.body && g.body.kind !== 'star' && g.alt < g.body.R * 3) {
        // (the gauge reads what's below you: from the ground under you to your gear, so it reads 0 as you touch down)
        const gu = groundUnder(sc, cw);
        if (!pl.session.ringIn) o.horizon = { up: v3.norm(v3.sub(cw, g.body.c)), body: g.body, alt: gu && gu.body === g.body ? gu.alt : g.alt }; // in a ring, the world's horizon is only clutter (alt: over the ground, for the world's grid in the sky, planet-grid.js)
        if (c.kind !== 'rover') o.gauge = { ...g, shown: gu && gu.body === g.body ? gu.alt - (c.spec.clear || 0) : g.alt };
      }
    }
    // where you are over a world (src/flight/geo.js): under the compass, from orbital range down; not in deep space, not in the tunnel, not inside a station
    if (c.mode !== 'hyper' && c.fr.kind !== 'station' && !pl.session.inside && !(c.kind !== 'rover' && c.kind !== 'suit' && st && v3.len(v3.sub(cw, st.c)) < 20)) o.coords = coordsAt(sc, cw);
    // gliding: the glide's own instruments (craft.js glideInfo): its band on the pitch ladder, its end on the altitude
    // gauge (in the gauge's own terms: over the ground, or over a giant's 1-bar level), the target and the height
    if (c.kind === 'ship' && c.mode === 'glide') {
      o.glide = glideInfo(sc, c);
      if (o.glide && !o.glide.site && o.horizon) o.horizon.glide = o.glide; // (a site glide has no band or ground)
      if (o.glide && !o.glide.site && o.gauge) o.gauge.glideEnd = o.glide.endAlt;
    }
    // the waypoint (src/flight/waypoint.js): near its world the tag reads the way over the ground and the bearing; the compass tape gets a tick; the others in the system show as marks on the ground
    {
      const a = pl.activeWp(), nearW = (b) => c.mode !== 'hyper' && c.fr.kind !== 'station' && !pl.session.inside && v3.len(v3.sub(cw, b.c)) < b.R * pl.COORD_NEAR_R;
      if (a && nearW(a.body) && c.mode !== 'gravity') {
        const sf = surfaceTo(sc, a.m, cw), up = v3.norm(v3.sub(cw, a.body.c)), pm = markPos(sc, a.m);
        if (sf && pm) {
          const bearing = headingTo(a.body.axis, up, cw, pm) ?? sf.bearing;
          o.wp = { id: a.m.id, name: a.m.name, p: pl.groundPointOf(a.body, pm), d: sf.d, bearing, text: markText(a.m, 3), arrived: pl.session.wpHit === a.m.id };
          if (o.target && o.target.wp && o.target.wp.id === a.m.id) o.target = { ...o.target, surf: { d: sf.d, bearing } };
          if (sf.d < BEACON_RANGE_KM) o.blips.push({ p: pm, kind: 'object' });
        }
      }
      for (const m of marksOn(pl.wpMarks(), pl.session.systemId)) {
        if (m.id === pl.session.target) continue;
        const b = sc.byId[m.body], pm = b && nearW(b) ? markPos(sc, m) : null;
        if (pm) o.marks.push({ p: pm, label: m.name });
      }
    }
    if (pl.session.interdict && !pl.session.interdict.drop) o.interdict = pl.session.interdict;
    for (const kind of ['ship', 'skiff', 'rover']) { const x = pl.session[kind]; if (x && x !== c) { const w = pl.W(x); o.blips.push({ p: w.p, kind: 'ship', f: w.f, own: true }); } }
    for (const sp of aerostatsOf(sc)) { if (c.kind !== 'suit' && pl.session.target !== `spire:${sp.id}`) { const w = spireWorld(sc, sp); if (v3.len(v3.sub(w.p, cw)) < 20000) o.marks.push({ p: w.p, label: sp.name }); } } // (as the target, its own brackets say it) // (the aerostat, marked from anywhere near its world)
    for (const m of pl.missionsHere()) { if (`mission:${m.id}` === pl.session.target) continue; const ns = nextStep(sc, m, pl.portPoint); if (ns && ns.p) o.marks.push({ p: ns.p, label: ns.name }); }
    // each prompt names the key, or with a controller connected the button (as it's bound now)
    const K = (key, id) => promptOf(id, key);
    if (c.kind === 'ship') {
      // (on a port's pad the docked menu has the services, launch and the rest: the launch key's prompt only while it's away)
      const dockUp = c === pl.session.ship && pl.session.at && (pl.dock.a > 0.02 || pl.dockWanted());
      if (c.mode === 'docked' && !dockUp) o.prompts.push(`${K('SHIFT+L', 'ship.launch')} LAUNCH${profile.dockComputer !== false ? ' (THE COMPUTER FLIES YOU OUT)' : ''}`);
      if (pl.session.ap) o.prompts.push(`${K('Y', 'ship.dock')} OR TAKE THE STICK: FLY IT YOURSELF`);
      else if (c.dock && c.mode === 'normal' && c.apOff && profile.dockComputer !== false) o.prompts.push(`${K('Y', 'ship.dockpc')} DOCKING COMPUTER: TAKE ME IN`);
      else if (c.dock && c.mode === 'normal') o.prompts.push(`${K('Y', 'ship.dockpc')} DOCKING COMPUTER: ${profile.dockComputer !== false ? 'ON (WITHIN 8 KM)' : 'OFF'}`);
      { const ql = queueLine(c), left = clearanceLeft(sc, c); if (ql) o.prompts.push(`${ql}: HOLD OUTSIDE THE SLOT`); else if (left != null && left < 180) o.prompts.push(`CLEARANCE FOR PAD ${c.dock} LAPSES IN ${Math.ceil(left)} S`); }
      if (c.mode === 'normal' && !pl.session.ap && !c.dock && !c.queue && !c.dockBase && ((st && v3.len(v3.sub(cw, st.c)) < 8) || c.fr.kind === 'station' || near)) o.prompts.push(`${K('B', 'ship.dock')} REQUEST DOCKING`);
      let lined = false;
      if (c.jcharge != null) o.prompts.push(`${K('J', 'ship.drive')} CANCEL THE JUMP`);
      else if (pl.session.jump && pl.session.jump.kind === 'cross' && c === pl.session.ship) o.prompts.push(...crossPrompts(K)); // (a gravity cross: where to, how far, the time left, the key that stops it or goes on)
      else if (pl.session.jump && c === pl.session.ship) { const J = pl.session.jump; o.prompts.push(J.phase === 'waiting' ? `CHARTING ${String(J.toName).toUpperCase()}` : `TO ${String(J.toName).toUpperCase()}: ${Math.round(J.u * 100)}%`); if (!abortWhy(pl.session)) o.prompts.push(`${K('J', 'ship.drive')} ABORT THE JUMP`); } // (Continuum's trip: where to, how far, and the abort while it can be)
      else if (c.jumpTo && (c.mode === 'normal' || c.mode === 'gravity')) {
        const jc = jumpCheck(sc, c), nm = c.jumpTo.name.toUpperCase();
        lined = !jc || (jc.off <= JUMP_ALIGN && !jc.block);
        const verb = c.jumpTo.cross ? 'CROSS' : 'JUMP'; // (a gravity cross target: gravity-cross.js)
        if (lined && c.jumpTo.cross && c.mode === 'normal') o.prompts.push(`${K('J', 'ship.drive')} GRAVITY DRIVE, THEN ${K('J', 'ship.drive')} TO CROSS TO ${nm}`);
        else if (lined) o.prompts.push(pl.session.rover && (pl.session.jumpAsk || 0) > pl.now() ? `${K('J', 'ship.drive')} AGAIN: ${verb} TO ${nm}, LEAVING THE BEETLE BEHIND` : `${K('J', 'ship.drive')} ${c.jumpTo.cross ? 'GRAVITY CROSS' : 'JUMP'} TO ${nm}`);
        else if (jc.off > JUMP_ALIGN) o.prompts.push(`FACE ${nm} TO ${verb}: ${Math.round((jc.off * 180) / Math.PI)} DEG OFF`);
        else o.prompts.push(`${jc.block.name.toUpperCase()} IN THE WAY: FLY ROUND IT`);
      }
      // the jump marker: where the star is, and whether the way to it is clear
      if (c.jumpTo && c.mode !== 'hyper') { const jc = jumpCheck(sc, c); if (jc) o.jump = { dir: jc.dir, aligned: jc.off <= JUMP_ALIGN, block: jc.block && jc.block.name, name: c.jumpTo.name, cross: !!c.jumpTo.cross }; }
      const ceil = scCeiling(sc, cw), scKey = lined ? K('SHIFT+J', 'ship.gravity') : K('J', 'ship.drive'); // lined up with a jump, the combination jumps: gravity drive is its own key then
      if (c.mode === 'normal' && !(st && v3.len(v3.sub(cw, st.c)) < 5) && c.fr.kind !== 'station') o.prompts.push(...(ceil.below && feedback.approach(o, c, sc) || [ceil.below ? `CLIMB ABOVE ${fmtDist(ceil.min)} FOR GRAVITY DRIVE` : c.gear ? `${K('L', 'ship.gear')} GEAR UP, THEN ${scKey} GRAVITY DRIVE` : `${scKey} GRAVITY DRIVE`]));
      if (c.mode === 'gravity' && !c.cross) o.prompts.push(`${scKey} DISENGAGE GRAVITY DRIVES`); // (not in a gravity cross: J is its key, above)
      if (c.mode === 'glide') o.prompts.push(c.glide && c.glide.site ? 'GLIDE: PITCH AND YAW STEER, OR PICK ANOTHER TARGET' : 'GLIDE: PITCH AND YAW STEER');
      // something to scoop near: the cargo scoop
      if (c.mode === 'normal' && !c.hatch && pl.session.loot.some((l) => v3.len(v3.sub(toWorld(sc, l.fr, l.p), cw)) < 1.5)) o.prompts.push(`${K('HOME', 'ship.hatch')} DEPLOY THE CARGO SCOOP`);
      if (c.mode === 'landed' && !dockUp) {
        // (landed: the Beetle's prompt first, deploy it or recall it; then lift off)
        const dp = feedback.deploy(c, pl.beetleState());
        if (dp) o.prompts.push(dp);
        o.prompts.push(`${K('SHIFT+L', 'ship.launch')} LIFT OFF`);
      }
      // an aerostat near: request docking for a pad (and, down on one uncleared, for the boarding tube)
      { const sp = aerostatNear(sc, c, 8); if (sp && !(c.dockSpire && c.spireId === sp.id) && (c.mode === 'normal' || c.mode === 'landed')) o.prompts.push(`${K('B', 'ship.dock')} REQUEST DOCKING`); }
    } else {
      const h = pl.nearHome(c);
      o.home = { p: c.kind === 'skiff' ? pl.bayPoint() : c.kind === 'suit' ? pl.hatchPoint() : pl.liftPoint(), label: c.kind === 'suit' ? 'HATCH' : 'SHIP' };
      if (c.kind === 'suit' && h.ok && !c.inRover) o.prompts.push(`${K('E', 'suit.aboard')} BACK ABOARD`);
      if (c.kind === 'suit') o.prompts.push(...pl.roverWalk.prompts(K('E', 'suit.aboard').replace(/ $/, '')));
      if (c.kind === 'rover' && pl.roverWalk.available() && Math.abs(c.speedRover || 0) < 0.0004) o.prompts.push(`${K('X', 'rover.leave')} LEAVE THE SEAT`);
      if (h.ok && c.kind !== 'suit') o.prompts.push(c.kind === 'skiff' ? `${K('B', 'ship.dock')} DOCK WITH THE SHIP` : `${K('B', 'rover.stow')} STOW THE ROVER`);
      if (c.kind === 'rover' && pl.roverLift(c).canSwap) o.prompts.push(`${K('M', 'rover.utility')} SWAP ROOF KIT`);
      if (c.kind === 'skiff' && c.mode === 'landed' && !c.launch) o.prompts.push(`${K('SHIFT+L', 'ship.launch')} LIFT OFF`);
    }
    if (c.kind === 'ship') { o.redline = pl.redlineHud(c, K); if (o.redline) o.prompts.push(...o.redline.prompts); } // (the Redline Burn: its gauge, margin, vector and warnings, src/ui/pilot/redline.js)
    if (hudStyle() !== 'classic' && c.kind === 'ship') {
      // the new HUD styles' items, from what the game has: the mission list, the hold, the modules' health, the drive's cooldown (nothing else is made up)
      const m0 = pl.missionsHere().slice().sort((a, b) => a.deadline - b.deadline)[0];
      if (m0) { const ns = nextStep(sc, m0, pl.portPoint); o.mission = { title: String(m0.title || m0.kind).toUpperCase(), where: ns ? String(ns.name).toUpperCase() : '', left: m0.ready ? 'READY: HAND IT IN' : `${Math.max(0, Math.round((m0.deadline - sc.mt) / 60))} MIN LEFT`, col: m0.kind === 'cz' || m0.kind === 'bounty' ? [255, 110, 90] : m0.kind === 'survey' || m0.kind === 'sample' || m0.kind === 'airsample' ? [140, 190, 255] : [240, 200, 120] }; }
      o.cargo = { used: (profile.cargo || []).length, cap: pl.cargoMax() };
      const SHORT = { plant: 'PLANT', thrusters: 'THRUST', warp: 'WARP', shield: 'SHLD', sensors: 'SENS', life: 'LIFE' }, mods = shipModules(profile, c, pl.shipType());
      o.modules = ['plant', 'thrusters', 'warp', 'shield', 'sensors', 'life'].map((id) => mods.find((x) => x.id === id)).filter(Boolean).map((x) => ({ n: SHORT[x.id], k: x.on ? x.health : 0 }));
      if (c.warpCool > sc.t) o.warp = { cool: c.warpCool - sc.t };
    }
    if (globalThis.__hudProbe) globalThis.__hudProbe.o = o; // (tools/hud-styles-shots.mjs --measure: the last options, to time the styles' drawing on)
    if (pl.toast && pl.now() < pl.toast.until) o.toast = pl.toast.text;
    if (pl.now() < pl.helpUntil) o.help = helpFor(c.kind, pad.connected ? [] : ['P PAUSE']); // from the bindings as they are
    feedback.decorate(o, c, { t: pl.session.t, scene: sc, paused: !!pl.panel && !['nav', 'ship', 'comms', 'role'].includes(pl.panel.kind), panelOpen: !!pl.panel, beetle: c.kind === 'ship' && c.mode === 'landed' ? pl.beetleState() : null, beetleParked: !!pl.session.rover && pl.flying !== 'rover', hasTarget: !!pl.session.target, approachText: c.kind === 'ship' && o.horizon && c.mode === 'normal' ? (feedback.approach(o, c, sc) || [])[0] : null, nearLift: c.kind === 'rover' && pl.nearHome(c).ok }); // (the mode chip, banner, cue, ground check and idle hint: src/flight/landing-feedback.js)
    o.msgs = syncLive(gameLog, o, pl.now()); // (the message panel's lines: the banner that came up and the live warnings said into the log, then what shows: src/flight/msgpanel.js)
    return o;
  }
  return { hudOpts };
}
