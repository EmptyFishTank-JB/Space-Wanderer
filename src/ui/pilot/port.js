// What a port does for the ship (split out of src/ui/pilot.js): the services (refuel, repair, restock, a Beetle bought, the hangar's lift, the walk, the ocean
// station, disembarking), the racing hub's panel, the docked menu (src/flight/dockmenu.js: up by itself on a port's pad), the cargo sold and the vouchers
// claimed, the crew (who's signed on and aboard, their share), the shipyard (ships to buy, yours stored here, the turning preview), the market and the
// outfitting, and the services panel's data.
// Made by portOps(pl) (no behavior of its own beyond the code moved here): pl is the pilot's shared object (src/ui/pilot.js), whose getters and setters
// reach the pilot's live state and functions; every name read through it is listed in docs/engine/pilot-split.md.
import { v3, PADS, stationById } from '../../flight/world3d.js';
import { spireOf, aerostatById } from '../../flight/aerostat.js';
import { makeCraft, padFor, fitsOwnPad, placeOnGround, placeOnPad } from '../../flight/craft.js';
import { dockItems, dockNav, dockChoose, dockWanted as wantDock, fadeStep, DOCK_FIRST } from '../../flight/dockmenu.js';
import { systemName } from '../../space/galaxy.js';
import { systemProfile } from '../../space/atlas.js';
import { pad } from '../gamepad.js';
import { controls, labelOf, promptOf } from '../controls.js';
import * as UI from '../../render/ui.js';
import { concourseLayout } from '../../walk/concourse.js';
import { deployWhy, offerWhy, buyBeetle, BEETLE_PRICE } from '../../flight/rover-parked.js';
import { hubOps } from '../pilot-racinghub.js';
import { racingOffered, PAGES as HUB_PAGES } from '../../flight/racinghub.js';
import { licenseOf } from '../../flight/racecareer.js';
import { promenadeLayout } from '../../walk/promenade.js';
import { keelLayout } from '../../walk/keel.js';
import { moonpoolLayout } from '../../walk/moonpool.js';
import { buyFoot } from '../../walk/fight.js';
import { stockAt } from '../../flight/loadout.js';
import { resalePlace } from '../../flight/resale.js';
import { newNav, levelOf, outfitDo, afterAct } from '../../flight/outfitmenu.js';
import { adoptUnplaced, settleModules } from '../../flight/storage.js';
import { FOR_SALE, typeOf, fuelPriceK, repairPriceK, fleetOf, activeShip, shipName, transferCost, transferTime, settleTransfers } from '../../flight/shiptypes.js';
import { marketAt, economiesOf, isCommodity } from '../../flight/market.js';
import { unsold } from '../../flight/explore.js';
import { quote, planState, DAY as PLAN_DAY } from '../../flight/finance.js';
import { previewShip } from '../../flight/preview.js';
import { hdPreviewFaces } from '../../models/index.js';
import { shipTypeMesh } from '../../flight/models.js';
import { BEETLE_NAME } from '../../flight/beetle.js';
import { shipModel } from '../../render/hull3d.js';
import { buyParley } from '../../aliens/tongue.js';
import { crewBoard, aboard, crewEffects, takeShare, CREW_ROLES, MAX_CREW, BERTHS } from '../../flight/crew.js';
import { rearm } from '../../flight/kit.js';
import { pay, spend, fuelCost, repairCost } from '../../flight/career.js';
import { board, builtVenue } from '../../flight/missions.js';
import { TABS } from '../../flight/panels.js';
import { strHash } from '../../render/gfx.js';
import { roomPoint } from '../../walk/world.js';
import { alienOf, describe as describePerson, lookOf as lookOfPerson } from '../../aliens/alien.js';
import { redlineRepairCost, redlineReset } from '../../flight/redline.js';

export function portOps(pl) {
  const { data, walk, sound, profile, feedback } = pl; // (the pilot's own objects, fixed for its life)
  // ───────── what a port does for the ship: the services panel's tabs and the docked menu's tiles both come here ─────────
  // (each says what came of it, for the panel's note or the menu's line)
  /** The ship's fuel and hull in the record, as save() keeps them (what the prices are reckoned from). */
  const syncShip = () => { profile.fuel = pl.session.ship.fuel; profile.hull = pl.session.ship.hull; };
  /** Fill the tank, at this port's price for this ship's tank. */
  function refuelHere() {
    syncShip();
    const c = fuelCost(profile, fuelPriceK(pl.shipType()));
    if (c <= 0) return 'The tank is full';
    if (!spend(profile, c)) return 'Not enough credits';
    pl.session.ship.fuel = 1; profile.fuel = 1; pl.save();
    return `Refueled: ${c} CR`;
  }
  /** Mend the hull, at this port's price for this ship. */
  function repairHere() {
    syncShip();
    const c = repairCost(profile, repairPriceK(pl.shipType())) + redlineRepairCost(pl.session.ship); // (and what a Redline Burn marked: its parts and the hull's seals, src/flight/redline.js)
    if (c <= 0) return 'The hull is sound';
    if (!spend(profile, c)) return 'Not enough credits';
    pl.session.ship.hull = 1; profile.hull = 1; redlineReset(pl.session.ship); pl.save();
    return `Repaired: ${c} CR`;
  }
  /** The ROVER tab of a port's services (station or settlement): a replacement Beetle when the bay is empty; Enter twice, for the price. */
  function buyRoverHere() {
    const why = offerWhy(profile);
    if (why) { pl.panel.confirm = null; return why; }
    if (pl.panel.confirm !== 'rover' || pl.now() >= (pl.panel.confirmUntil || 0)) { pl.panel.confirm = 'rover'; pl.panel.confirmUntil = pl.now() + 4; return `Enter again to buy a ${BEETLE_NAME} for ${BEETLE_PRICE.toLocaleString('en-US')} cr`; }
    pl.panel.confirm = null;
    const r = buyBeetle(profile, pl.session.ship);
    if (r.ok) { sound.play('clamp', { k: 0.6 }); pl.comm(pl.portName(pl.session.at), 'The new Beetle is craned into your rover bay. Mind the six wheels.'); pl.save(); }
    return r.msg;
  }
  /** What making up the rounds and the launchers comes to (rearmKit's prices): all of it, and the cheaper part (each is made up on its own). */
  function restockCost() {
    const sh = pl.session.ship, rounds = pl.roundsCost(sh);
    const kit = rearm(sh.ammo || {}, pl.kitFitted()).cost, parts = [rounds, kit].filter((x) => x > 0);
    return { cost: rounds + kit, min: parts.length ? Math.min(...parts) : 0 };
  }
  /** Make the rounds and the launchers up, as docking does (rearmKit): what it came to. */
  function restockHere() {
    const was = restockCost().cost;
    if (was <= 0) return 'All stocked';
    pl.rearmKit();
    const left = restockCost().cost;
    if (left >= was) return 'Not enough credits';
    pl.save();
    return left > 0 ? `Restocked in part: ${was - left} CR` : `Restocked: ${was} CR`;
  }
  /**
   * The station's hangar under the pad, to take the ship down into and to bring it back up from: none yet. When the
   * stations have them, this says how ({ why: the menu's line, go: the lift }) and the docked menu's tile comes on.
   */
  const hangarHere = () => null;
  /** Off the pad (the docking computer takes you out where it's on), as the launch key does. */
  function launchHere() {
    pl.panel = null; pl.pending.launch = true;
    if (pl.session.ship.mode === 'landed') pl.session.ship.throttle = 0.1;
    dock.goneUntil = pl.now() + 3; // (the menu stays away while the ship lifts off; back if it's still down by then)
    return null;
  }
  /** Where disembarking takes you from the pad you're on, or null where there's nowhere to go (a settlement's). */
  function walkHere() {
    if (pl.spireDocked()) { const sp = aerostatById(pl.session.scene, pl.session.ship.spireId || 'sagan'); return sp && sp.kind === 'carrier' ? 'KEEL GALLERY' : 'PROMENADE'; }
    if (oceanHere()) return 'MOON POOL CONCOURSE';
    const st = pl.session.scene.station;
    return st && pl.session.at === st.id && pl.session.ship.mode === 'docked' ? 'CONCOURSE' : null;
  }
  /** The ocean station the ship is down on (a landing on one of its pads), or null. */
  function oceanHere() {
    const sh = pl.session && pl.session.ship;
    return sh && sh.mode === 'landed' && sh.atBase ? pl.session.scene.bases.find((b) => b.id === sh.atBase && b.ocean) || null : null;
  }
  /** Up from the helm and down the gangway (or along the boarding tube): the station's concourse, an aerostat's promenade. */
  function disembarkHere() {
    if (pl.flying === 'kiosk') return 'You are on the concourse already';
    if (!walkHere()) return 'No concourse at a settlement: a station has one';
    pl.panel = null; pl.flying = null; pl.session.look = null; pl.goConcourse(null); // (the session's there: goConcourse needs no state)
    return null;
  }
  /** The port's services panel: on the missions to hand in, if there are any. */
  function openServices() {
    const ready = profile.missions.some((m) => m.ready === pl.session.at);
    pl.panel = { kind: 'services', tab: ready ? TABS.indexOf('HAND IN') : 0, sel: 0, focus: ready ? 'list' : 'menu' };
    return null;
  }

  // the racing hub (src/ui/pilot-racinghub.js): a panel of the pilot's own, opened from the docked menu's RACING row
  let hubBoardAt = null;
  const hub = hubOps({
    session: () => pl.session, profile, now: pl.now, sound, save: pl.save, accept: (m, o) => pl.accept(m, o), raceActive: () => pl.race.active() || !!(pl.cloud && pl.cloud.active()),
    panel: () => pl.panel, setPanel: (p) => { pl.panel = p; },
    board: () => { const sc = pl.session.scene, key = `${pl.session.at}:${sc.sys.id}:${Math.floor(sc.mt / 14400)}`; if (!hubBoardAt || hubBoardAt.key !== key) hubBoardAt = { key, list: board(sc, pl.portList().find((p) => p.id === pl.session.at), sc.mt, pl.missionCtx()) }; return hubBoardAt.list; },
    venueName: () => pl.portName(pl.session.at), padOn: () => pad.connected,
    labels: () => ({ choose: labelOf('menu.choose'), back: labelOf('menu.back'), tabPrev: labelOf('menu.tabPrev'), tabNext: labelOf('menu.tabNext') }),
    hoverHit: (hits) => pl.hoverOf(hits, [UI.PX, UI.PY]),
  });
  /**
   * The developer's way to the racing hub (?racinghub=1 on the game's address, dev/speeder.html's link): the ship put down on the pad of the first settlement with a speeder venue
   * (o.world: a world's id; o.built: the first with a built raceway), the hub open on a page (o.page: events, tracks, garage, career, disciplines, or its number), or just the docked menu with its RACING row (o.mode 'menu').
   * Returns why not, or null.
   */
  function devHub(o = {}) {
    if (!pl.session) return 'no flight';
    if (o.system && o.system !== pl.session.systemId) pl.arrive({ id: o.system });
    const sc = pl.session.scene, venue = sc.bases.filter((b) => racingOffered(sc, { id: b.id, kind: 'base' })), base = (o.world === 'ocean' && venue.find((b) => b.ocean)) || (o.built && venue.find((b) => builtVenue(b, sc.byId[b.bodyId]))) || (o.world && venue.find((b) => b.bodyId === o.world)) || venue[0];
    if (!base) return 'no settlement with a speeder venue in this system';
    const sh = pl.session.ship;
    if (pl.flying !== 'ship') pl.flying = 'ship';
    pl.panel = null; sh.dock = null; sh.atSpire = null; sh.dockSpire = null; pl.session.inside = false;
    placeOnGround(sc, sh, base.bodyId, base.pads[0].nb, base.f);
    sh.gear = true; sh.atBase = base.id; sh.dockBase = { base: base.id, pad: 1 };
    pl.session.at = pl.portAt(); pl.session.target = base.id;
    dock.at = pl.session.at; dock.helm = true; dock.sel = DOCK_FIRST; dock.a = 1;
    if (o.mode === 'menu') { dock.sel = dockState().findIndex((q) => q.id === 'racing'); dock.col = 0; return null; }
    const page = Number.isFinite(+o.page) && o.page !== '' && o.page != null ? +o.page : Math.max(0, HUB_PAGES.findIndex((n) => n.toLowerCase() === String(o.page || '').toLowerCase()));
    hub.open(page);
    return null;
  }

  // ───────── the docked menu: up by itself on a port's pad, away in free look (src/flight/dockmenu.js) ─────────
  const dock = { a: 0, sel: DOCK_FIRST, col: 0, at: null, helm: false, t: 0, goneUntil: 0, note: null, noteUntil: 0, boxes: [] };
  /** The game's own actions, for the menu's items. */
  const DOCK_ACT = { refuel: refuelHere, repair: repairHere, restock: restockHere, hangar: () => { const h = hangarHere(); return h && h.go ? h.go() : null; }, services: openServices, racing: () => hub.open(), launch: launchHere, disembark: disembarkHere };
  /** Whether it's wanted now: at the helm, the ship down on a port's pad, no panel or help over it, not looking round, not lifting off. */
  function dockWanted() { // (mode 'lift': the pad's lift is carrying the ship down to its bay, or up: the menu waits for the bay)
    return !!pl.session && wantDock({ helm: pl.flying === 'ship', at: pl.session.at, mode: pl.session.ship.lift && !pl.session.ship.lift.settled ? 'lift' : pl.session.ship.mode, panel: !!pl.panel, look: !!(pl.session.look && pl.session.look.on) || !!pl.session.fcam, help: pl.now() < pl.helpUntil, leaving: pl.now() < dock.goneUntil });
  }
  /** It's up (or coming up): its keys, the D-pad and the pointer are its, not the ship's. */
  const dockLive = () => dockWanted();
  /** Each frame: the fade; and the pick back on the services whenever it comes up afresh (at a new port, back at the helm). */
  function dockStep() {
    const t = pl.now(), dt = Math.min(0.1, Math.max(0, t - (dock.t || t)));
    dock.t = t;
    const at = pl.session ? pl.session.at : null, helm = pl.flying === 'ship' || pl.PAUSED.includes(pl.flying); // (the pause and back: as it was)
    if (at !== dock.at || (helm && !dock.helm)) { dock.at = at; dock.sel = DOCK_FIRST; dock.col = 0; dock.a = 0; dock.note = null; }
    dock.helm = helm;
    dock.a = fadeStep(dock.a, dockWanted(), dt);
  }
  /** The pad you're on and its port, for the menu's frame. */
  function dockHeader() {
    const sh = pl.session.ship, n = sh.mode === 'docked' ? sh.dock : sh.atSpire || (sh.dockBase && sh.dockBase.pad);
    return `${n ? `PAD ${n} · ` : ''}${pl.portName(pl.session.at)}`;
  }
  /** The menu's items, from the ship and the port as they are now. */
  function dockState() {
    const sh = pl.session.ship, port = pl.portList().find((p) => p.id === pl.session.at) || {};
    syncShip();
    return dockItems({
      fuel: sh.fuel, hull: sh.hull, credits: profile.credits,
      fuelCost: fuelCost(profile, fuelPriceK(pl.shipType())), repairCost: repairCost(profile, repairPriceK(pl.shipType())) + redlineRepairCost(sh), restock: restockCost(),
      hangar: hangarHere(), port: { kind: pl.spireDocked() ? 'spire' : port.kind || 'station' }, ready: profile.missions.filter((m) => m.ready === pl.session.at).length,
      walk: walkHere(), computer: profile.dockComputer !== false && sh.mode === 'docked', launchKey: promptOf('ship.launch', 'SHIFT+L'),
      racing: racingOffered(pl.session.scene, port) ? { right: licenseOf(profile).license.name } : null, // (the racing hub's row, where a settlement has a speeder venue)
    });
  }
  /** A key or a button on the menu: 'up', 'down', 'left', 'right' step through it, 'choose' does the pick. */
  function dockKey(k) {
    if (k !== 'choose') { const n = dockNav(dock, k, dockState().length); if (n.sel !== dock.sel) dock.note = null; dock.sel = n.sel; dock.col = n.col; return; }
    sound.play('ui');
    const r = dockChoose(dockState(), dock.sel, DOCK_ACT);
    if (r.note) { dock.note = r.note; dock.noteUntil = pl.now() + 2.5; }
    if (r.ok && /^(Refueled|Repaired|Restocked)/.test(r.note || '')) sound.play('beep', { k: 0.6 });
  }

  let yardCanvas = null, surveyFaces = null;
  function yardPreview(type) {
    if (!type) return null;
    let faces = type.id === 'survey' ? surveyFaces : (hdPreviewFaces(type.mesh) || shipTypeMesh(type.mesh)); // (a Blender-built model's light LOD where there is one: src/models/)
    if (type.id === 'survey' && !faces) { const M = shipModel(); if (M) faces = surveyFaces = M.tris.map((t) => ({ pts: [t.a, t.b, t.c], n: t.n, noCull: t.noCull, c: t.color, kind: t.kind === 'window' ? 'lamp' : t.kind })); }
    if (!faces) return null;
    const w = 96, h = 54, bytes = previewShip(faces, w, h, pl.now() * 0.55);
    if (!yardCanvas) { yardCanvas = document.createElement('canvas'); yardCanvas.width = w; yardCanvas.height = h; }
    yardCanvas.getContext('2d').putImageData(new ImageData(bytes, w, h), 0, 0);
    return yardCanvas;
  }
  function sellCargo() {
    // salvage sells itself on docking; commodities and ore wait for the market (MARKET in services)
    const all = profile.cargo || [], c = all.filter((x) => !isCommodity(x.name));
    if (!c.length) return;
    profile.cargo = all.filter((x) => isCommodity(x.name));
    const total = c.reduce((a, x) => a + x.value, 0);
    const cut = earn(total);
    pl.comm(pl.portName(pl.session.at), `${c.length} canister${c.length > 1 ? 's' : ''} of salvage sold: ${total.toLocaleString('en-US')} cr${shareNote(cut)}. Commodities and ore: the market, in services.`);
    pl.save();
  }
  function claimVouchers() {
    const bonds = (profile.bonds || []).filter((v) => v.system === pl.session.systemId);
    if (bonds.length) {
      const total = bonds.reduce((a, v) => a + v.amount, 0);
      const cut = earn(total);
      profile.bonds = profile.bonds.filter((v) => v.system !== pl.session.systemId);
      pl.comm(pl.portName(pl.session.at), `${bonds.length} combat bond${bonds.length > 1 ? 's' : ''} redeemed: ${total.toLocaleString('en-US')} cr paid${shareNote(cut)}.`);
      pl.say(`Combat bonds: +${total.toLocaleString('en-US')} CR`, 4);
      pl.save();
    }
    const mine = profile.vouchers.filter((v) => v.system === pl.session.systemId);
    if (!mine.length) return;
    const total = mine.reduce((a, v) => a + v.amount, 0);
    const cut = earn(total);
    profile.vouchers = profile.vouchers.filter((v) => v.system !== pl.session.systemId);
    pl.comm(pl.portName(pl.session.at), `${mine.length} bount${mine.length > 1 ? 'ies' : 'y'} claimed: ${total.toLocaleString('en-US')} cr paid${shareNote(cut)}.`);
    pl.say(`Bounties claimed: +${total.toLocaleString('en-US')} CR`, 4);
    pl.save();
  }

  // ───────── the crew: who's signed on, who's aboard, what they do and take ─────────
  const crewAboard = () => aboard(profile, pl.shipType().id);
  const crewFx = () => crewEffects(crewAboard());
  /** Earned: paid, less the crew's share. Returns the share. */
  function earn(cr) { pay(profile, cr); return crewCut(cr); }
  /** The crew's share of an amount just earned, taken. */
  function crewCut(cr) {
    const { cut } = takeShare(profile.crew || [], cr);
    if (cut > 0) { profile.credits -= cut; profile.crewPaid = (profile.crewPaid || 0) + cut; }
    return cut;
  }
  const shareNote = (cut) => (cut > 0 ? ` (the crew's share: ${cut.toLocaleString('en-US')} cr)` : '');
  /** Who's looking for a berth at this station today (anyone signed on already left off); none at a settlement. */
  function crewHere() {
    const sc = pl.session && pl.session.scene;
    const port = sc && (sc.station && pl.session.at === sc.station.id ? sc.station.id : pl.spireDocked() ? pl.portAt() : null);
    if (!port) return [];
    const mine = new Set((profile.crew || []).map((c) => c.id));
    return crewBoard(pl.session.seed, port, sc.mt).filter((c) => !mine.has(c.id));
  }
  /** The crew lounge's rows: yours first (aboard or waiting on the survey ship), then those for hire. */
  function crewRows() {
    const berths = BERTHS[pl.shipType().id] ?? 0;
    const rows = (profile.crew || []).map((r, i) => ({ key: `mine:${r.id}`, kind: 'mine', rec: r, text: `${r.species ? `${r.species}. ` : ''}${CREW_ROLES[r.role].text}`, label: `Crew: ${r.name}, ${r.roleName.toLowerCase()}`, right: i < berths ? 'aboard' : 'waiting', col: [150, 240, 190] }));
    for (const c of crewHere()) rows.push({ key: `hire:${c.id}`, kind: 'hire', rec: c, text: `${c.species ? `${c.species}. ` : ''}${CREW_ROLES[c.role].text}`, label: `For hire: ${c.name}, ${c.roleName.toLowerCase()}`, right: `${c.skillName} ${c.fee.toLocaleString('en-US')} cr`, col: profile.credits >= c.fee ? [225, 235, 230] : [110, 150, 130] });
    return rows;
  }
  /** The crew changed: the guns as they're laid now, and the crew where they stand (aboard, in the lounge). */
  function crewChanged() {
    if (pl.session) pl.applyShip(pl.session.ship);
    placeCrew();
  }
  /** Your crew where they work aboard: the survey ship's (bridge, fire control, engineering), or the Courser's cabin; and the day's crew in the lounge. */
  function placeCrew() {
    const spots = { navigator: ['bridge', -25.6, 2.6, 9.6], gunner: ['firecontrol', -3.3, -11.6, 0], engineer: ['engineering', -27.8, 2.8, 0] };
    const said = { engineer: ['The plates are holding. I\'ll keep at them.', 'Hull\'s my job. Flying\'s yours.'], gunner: ['Guns are laid and ready.', 'Find me something to shoot at.'], navigator: ['The scanner\'s tuned. Signals come in clean.', 'Plotted us a little short on every jump. You\'re welcome.'] };
    const npc = (c, room, x, y, z) => ({ role: 'crew', crewId: c.id, room, at: [x, y, z], facing: 1, name: c.name, sub: `Your ${c.roleName.toLowerCase()} · ${c.skillName}${c.species ? ` · ${c.species}` : ''}`, info: '', lines: c.person || c.alien ? said[c.role].map((l, k) => pl.say((c.person || c.alien).dialect, l, (c.person || c.alien).seed, k)) : said[c.role], look: c.look, alien: c.alien || null, person: c.person || c.alien || null });
    const all = profile.crew || [];
    // aboard the survey ship: those of them it carries (all of them, flying it; otherwise the ones waiting there)
    const onSurvey = pl.survey() ? all.slice(0, BERTHS.survey) : all.slice(BERTHS[pl.shipType().id] ?? 0);
    walk.world.npcs = onSurvey.map((c) => { const [room, x, y, z] = spots[c.role]; return walk.world.rooms[room] ? npc(c, room, x, y, z) : null; }).filter(Boolean);
    // and in the xeno containment's first enclosure, the survey's standing contract: an Ossuar, in stasis
    const sp = specimen();
    if (sp) walk.world.npcs.push(sp);
    // in a shipyard ship's own rooms: its berth (the Courser's cabin)
    if (pl.inInterior()) walk.here.world.npcs = crewAboard().map((c, i) => npc(c, 'cx_cabin', 2.2 + i * 1.4, 3.2, 0));
    // the station's lounge: who's looking for a berth today
    if (walk.place.startsWith('concourse') && pl.session && pl.session.scene.station) walk.here.world.npcs = concourseLayout(pl.session.scene.station, pl.session.seed, { crew: crewHere() }).npcs;
    if (walk.place.startsWith('promenade') && pl.session && pl.spireDocked()) walk.here.world.npcs = promenadeLayout(spireOf(pl.session.scene), pl.session.seed, { crew: crewHere() }).npcs;
    if (walk.place.startsWith('moonpool') && pl.session && oceanHere()) walk.here.world.npcs = moonpoolLayout(oceanHere(), pl.session.seed, { crew: crewHere() }).npcs;
    if (walk.place.startsWith('keel') && pl.session && pl.spireDocked()) { const sp = aerostatById(pl.session.scene, pl.session.ship.spireId); if (sp) walk.here.world.npcs = keelLayout(sp, pl.session.seed, { crew: crewHere() }).npcs; }
  }

  /** The specimen the survey ship carries in its xeno containment: an Ossuar drone, cold and asleep, facing out of its enclosure. */
  function specimen() {
    const xr = walk.world.rooms.xeno;
    if (!xr) return null;
    const ind = alienOf(strHash(`${(pl.session && pl.session.seed) || 1}:specimen`), { species: 'ossuar', role: 'drone' }), d = describePerson(ind);
    const a = roomPoint(xr, 0.95, 0.8), b = roomPoint(xr, 0.95, 1.8);
    return {
      role: 'specimen', room: 'xeno', at: a, yaw: Math.atan2(b[1] - a[1], b[0] - a[0]), name: `${ind.name}, in stasis`, sub: `${d.sub} · drone`,
      info: 'Kept cold and asleep. A buyer wants it alive.', lines: [], look: lookOfPerson(ind), alien: ind, person: ind,
    };
  }

  // ───────── the shipyard: ships to buy, and yours stored here ─────────
  const portHere = () => ({ system: pl.session.systemId, port: pl.session.at, name: pl.portName(pl.session.at) });
  /** The shipyard's rows: your payment plan (if you have one), the ships for sale outright and on a plan, then yours stored at this port. */
  function yardRows() {
    const rows = [];
    if (profile.plan) {
      const st = planState(profile, pl.planClock()), days = Math.max(0, st.left / PLAN_DAY);
      rows.push({ key: 'pay', kind: 'pay', type: typeOf(profile.plan.typeId), label: `Your plan: ${profile.plan.name} (${profile.plan.issuer.name})`, right: `${st.owed.toLocaleString('en-US')} cr · ${st.state === 'overdue' ? 'overdue' : `${days < 1 ? days.toFixed(1) : Math.ceil(days)}d`}`, col: st.state === 'ok' ? [240, 214, 150] : [255, 110, 90] });
    }
    for (const t of FOR_SALE) {
      rows.push({ key: `buy:${t.id}`, kind: 'buy', type: t, label: `Buy: ${t.name} (${t.role})`, right: `${t.price.toLocaleString('en-US')} cr`, col: profile.credits >= t.price ? [225, 235, 230] : [110, 150, 130] });
      const q = quote(t);
      rows.push({ key: `plan:${t.id}`, kind: 'plan', type: t, q, label: `On a plan: ${t.name}`, right: `${q.down.toLocaleString('en-US')} cr down`, col: !profile.plan && profile.credits >= q.down ? [200, 215, 235] : [110, 130, 150] });
    }
    return rows;
  }
  /**
   * YOUR SHIPS: every ship of yours, wherever it is. The one flown; those stored here (fly one instead, or sell it);
   * those on their way here; and those stored elsewhere, which can be sent for (a fee, and a while to come).
   */
  function fleetRows() {
    const t = pl.wallNow(), here = portHere();
    for (const s of settleTransfers(profile, t)) if (s.at.system === here.system && s.at.port === here.port) pl.note(`The ${shipName(s)} has come in: stored here`);
    const lyTo = (sys) => (sys === pl.session.systemId ? 0 : v3.len(v3.sub(pl.sysPos(sys), pl.sysPos(pl.session.systemId))));
    const rows = [];
    for (const r of fleetOf(profile)) {
      const type = typeOf(r.type), base = { key: `fleet:${r.id}`, rec: r, type };
      if (r.id === profile.shipId) { rows.push({ ...base, kind: 'flown', label: `${shipName(r)} (flying)`, right: 'here', col: [150, 240, 190] }); continue; }
      const at = r.at || here, ly = lyTo(at.system), sysN = systemName(pl.session.seed, at.system);
      if (at.system === here.system && at.port === here.port) {
        if (at.arrives) { const left = Math.max(0, at.arrives - t); rows.push({ ...base, kind: 'coming', label: shipName(r), right: `arrives in ${left >= 60 ? `${Math.ceil(left / 60)} min` : `${Math.ceil(left)} s`}`, col: [240, 214, 150] }); }
        else rows.push({ ...base, kind: 'stored', label: shipName(r), right: 'stored here', col: [150, 240, 190] });
        continue;
      }
      rows.push({ ...base, kind: 'away', ly, label: shipName(r), right: `${at.arrives ? 'to ' : ''}${sysN}${ly > 0 ? ` · ${ly.toFixed(1)} ly` : ''}`, where: `${at.name ? `${at.name}, ` : ''}${sysN}`, cost: transferCost(type, ly), time: transferTime(ly), col: [200, 215, 235] });
    }
    return rows;
  }
  /** The ship you're to fly now, on the pad the last one stood on: made from the record's type, its fuel and hull. */
  function replaceShip() {
    const old = pl.session.ship, c = makeCraft('ship', [0, 0, 0]);
    c.type = activeShip(profile).type;
    pl.applyShip(c);
    // on the pad the old ship had, if the new one fits it; else on one it does
    placeOnPad(pl.session.scene, c, old.dock || 1, { down: true });
    if (!fitsOwnPad(c)) placeOnPad(pl.session.scene, c, (padFor(pl.session.scene, c, pl.padsTaken(pl.session.scene)) || PADS[0]).n, { down: true });
    Object.assign(c, { fuel: profile.fuel, hull: profile.hull, shield: 1, cap: 1, lastHit: -99, pips: [4, 4, 4] });
    pl.session.ship = c; pl.session.route = null; pl.session.views.ship = 'bridge';
    pl.session.at = pl.portAt();
    placeCrew();
    sound.play('clamp');
    pl.save();
  }
  /** This port's market today, less what you've bought of its stock. */
  function marketHere() {
    const sc = pl.session.scene, day = Math.floor(sc.mt / 86400), key = `${pl.session.at}:${day}`;
    const P = systemProfile(pl.session.seed, pl.session.systemId, data.space);
    pl.session.bought = pl.session.bought && pl.session.bought.key === key ? pl.session.bought : { key, n: {} };
    return marketAt(pl.session.at, economiesOf(P), sc.mt, pl.session.bought.n);
  }
  /** What the outfitting menu lists from: the ship's hardpoints, what this port has on the shelf, its utility mounts. */
  const outfitCtx = () => {
    const at = pl.session.at ? portHere() : null, t = pl.wallNow();
    if (at) { adoptUnplaced(profile, at); settleModules(profile, t); } // (modules of an older save with no port yet: here; those sent for that have come in)
    const lyTo = (sys) => (sys === pl.session.systemId ? 0 : v3.len(v3.sub(pl.sysPos(sys), pl.sysPos(pl.session.systemId))));
    // where the sale is: this system's economies, state and security, this port's kind and type, what its outfitter stocks (resale.js)
    const pkey = `${pl.session.systemId}|${pl.session.at}`;
    const place = !at ? null : pl.session.resale && pl.session.resale.key === pkey ? pl.session.resale.place : (pl.session.resale = { key: pkey, place: resalePlace({ profile: systemProfile(pl.session.seed, pl.session.systemId, data.space), portId: pl.session.at, stn: stationById(pl.session.scene, pl.session.at) || (pl.session.scene.bases || []).find((b) => b.id === pl.session.at) || null, stock: stockAt(pl.session.at) }) }).place;
    return { profile, slots: pl.slotsFor(pl.shipType()), stock: stockAt(pl.session.at), place, mounts: pl.shipType().utility, at, now: t, lyTo, sysName: (sys) => systemName(pl.session.seed, sys), transferSecs: transferTime };
  };
  /** The level the outfitting menu's at (its rows and its title), for the panel to draw. */
  const outfitView = (nav, ctx) => levelOf(ctx, nav.path[nav.path.length - 1]);
  /** A row of the outfitting menu done: what it did to the record and the ship, and where that leaves the menu. */
  function outfitAct(act, ctx) {
    if (act.type === 'foot') { pl.note(buyFoot(profile, act.row)); pl.save(); return; }
    if (act.type === 'personal') { pl.note(buyParley(profile)); pl.save(); return; }
    // (the rounds left in the magazines are kept across the change: fitted weapons start full, the rest as they were)
    if (pl.session.ship.mags) (profile.outfit || (profile.outfit = {})).mags = { ...pl.session.ship.mags };
    const msg = outfitDo(act, ctx), done = /^(Fitted|Sold|Moved|Stored|Transfer)/.test(msg || '');
    pl.note(msg);
    if (done && /^Fitted/.test(msg || '')) feedback.push({ kind: 'moduleFitted', text: msg });
    if (done) { sound.play('beep', { k: 0.5 }); if (act.type === 'fit' || /^u(buy|fit|unfit|sell)$/.test(act.type) || act.type === 'ufit') pl.session.ship.ammo = null; }
    pl.applyShip(pl.session.ship); pl.save();
    if (done && act.up) { const a = afterAct(pl.panel.out, act, pl.panel.sel); pl.panel.out = a.nav; pl.panel.sel = a.sel; }
    else { const n = outfitView(pl.panel.out, ctx).rows.length; pl.panel.sel = Math.min(pl.panel.sel, n - 1); }
  }
  function services() {
    const sc = pl.session.scene, port = pl.portList().find((p) => p.id === pl.session.at);
    const atStation = sc.station && pl.session.at === sc.station.id;
    const carto = unsold(profile, pl.bodyType).map((u) => ({ ...u, name: systemName(pl.session.seed, u.sys) }));
    if (pl.panel && pl.panel.kind === 'services' && TABS[pl.panel.tab] === 'OUTFIT' && pl.panel.focus === 'menu') pl.panel.out = newNav(); // (the menu's folders start at the top each time)
    const outCtx = outfitCtx(), outNav = (pl.panel && pl.panel.out) || newNav();
    return { utilMounts: pl.shipType().utility, outfit: { ...outfitView(outNav, outCtx), nav: outNav, ctx: outCtx }, carto: atStation ? carto : null, market: marketHere(), held: pl.holdCounts(), rover: { empty: !!deployWhy(profile), out: !!pl.session.rover, price: BEETLE_PRICE }, yard: atStation ? (() => { const rows = yardRows(); return { rows, flying: shipName(activeShip(profile)), plan: profile.plan, mt: pl.planClock(), preview: pl.panel && TABS[pl.panel.tab] === 'SHIPYARD' ? yardPreview((rows[Math.min(rows.length - 1, pl.panel.sel || 0)] || {}).type) : null }; })() : null,
      fleet: atStation ? (() => { const rows = fleetRows(); return { rows, preview: pl.panel && TABS[pl.panel.tab] === 'YOUR SHIPS' ? yardPreview((rows[Math.min(rows.length - 1, pl.panel.sel || 0)] || {}).type) : null }; })() : null, crew: atStation ? { rows: crewRows(), berths: BERTHS[pl.shipType().id] ?? 0, mine: (profile.crew || []).length, max: MAX_CREW, share: (profile.crew || []).reduce((a, c) => a + c.share, 0) } : null, fuelK: fuelPriceK(pl.shipType()), repairK: repairPriceK(pl.shipType()), redlineRepair: redlineRepairCost(pl.session.ship), cargoMax: pl.cargoMax(), port, board: board(sc, port, sc.mt, pl.missionCtx()), active: profile.missions, ready: profile.missions.filter((m) => m.ready && m.ready === pl.session.at), profile, raceDifficulty: controls.raceDifficulty || 'normal', mt: sc.mt, system: pl.session.systemId, note: pl.panel && pl.panel.note && pl.now() < pl.panel.noteUntil ? pl.panel.note : null, handed: pl.panel && pl.panel.handed && pl.now() - pl.panel.handed.at < 8 ? pl.panel.handed : null };
  }
  return { refuelHere, repairHere, buyRoverHere, launchHere, oceanHere, disembarkHere, openServices, hub, devHub, dock, dockWanted, dockLive, dockStep, dockHeader, dockState, dockKey, sellCargo, claimVouchers, crewFx, earn, crewCut, shareNote, crewChanged, placeCrew, portHere, replaceShip, outfitCtx, outfitView, outfitAct, services };
}
