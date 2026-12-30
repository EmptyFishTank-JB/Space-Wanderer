// The pilot's panel keys and the controller's buttons (split out of src/ui/pilot.js): a key on the panel that is up (panelKey: the navigation list,
// services, the system and galaxy maps, the cockpit's panels, comms, the role panel), and each frame the controller's buttons (padButtons: the menus,
// the panels and maps, the free camera, the commands of the place you are in).
// Made by panelKeyOps(pl) (no behavior of its own beyond the code moved here): pl is the pilot's shared object (src/ui/pilot.js), whose getters and setters
// reach the pilot's live state and functions; every name read through it is listed in docs/engine/pilot-split.md.
import { stepAirTicks } from '../../flight/air-ticks.js';
import { floats } from '../../flight/float.js';
import { systemName, starById } from '../../space/galaxy.js';
import { stepSel, ZOOM_LO, ZOOM_HI } from '../../flight/sysmap.js';
import { mouse as ptrMouse } from '../ptrcursor.js';
import { isValueRow } from '../../flight/mapmode.js';
import { MAP_FAR_MW, focusFor } from '../../flight/galview.js';
import { pad, BTN } from '../gamepad.js';
import { tap as ctap, tapNav as cnav, controls, controlsInput, saveControls, WHEEL_S } from '../controls.js';
import { nearestCluster } from '../../flight/belts.js';
import { craftId, craftLabel, cycleCraft, DEFAULT_CRAFT } from '../../vehicles/model.js';
import { gfx, setGfx } from '../../render/graphics.js'; // (the navigation grid's switch on the FUNCTIONS tab)
import { newNav, outfitNav } from '../../flight/outfitmenu.js';
import { buyShip, switchShip, sellShip, shipName, transferShip } from '../../flight/shiptypes.js';
import { buyOne, sellOne } from '../../flight/market.js';
import { sellData } from '../../flight/explore.js';
import { buyOnPlan, payPlan, PLAN, DAY as PLAN_DAY } from '../../flight/finance.js';
import { BEETLE_NAME } from '../../flight/beetle.js';
import { hire, dismiss, MAX_CREW } from '../../flight/crew.js';
import { adjustStanding } from '../../flight/career.js';
import { TABS, LEFT_TABS, RIGHT_TABS, ROUTE_ROWS, ROLE_TABS } from '../../flight/panels.js';
import { removeBookmark, bookmarkList } from '../../flight/bookmarks.js';
import { CMDS, placeOf } from './consts.js';

export function panelKeyOps(pl) {
  const { data, sound, profile, pending } = pl; // (the pilot's own objects, fixed for its life)

  function panelKey(k) {
    if (pl.panel.kind === 'racing') return pl.hub.key(k); // (the racing hub: src/ui/pilot-racinghub.js)
    if (pl.panel.kind === 'galaxy' && (k === 'Tab' || k === 'shiftTab')) return pl.fpTab(k === 'Tab' ? 1 : -1);
    if (pl.panel.kind === 'galaxy' && (k === 'o' || k === 'i')) return pl.fpOpen(k === 'o' ? 'mode' : 'display');
    if (pl.panel.kind === 'galaxy' && k === 'v') return pl.setGalMapView(); // (the view, whatever side panel is open)
    if (pl.panel.kind === 'galaxy' && (k === 'panelNext' || k === 'panelPrev')) return pl.galPanelStep(k === 'panelNext' ? 1 : -1);
    if (pl.panel.kind === 'galaxy' && k === 'n') { pl.panel.rs = !pl.panel.rs; pl.panel.fp = false; pl.panel.bm = false; return; }
    if (pl.panel.kind === 'galaxy' && pl.panel.rs) {
      // the route settings, over the map's panel: up and down pick a row, Enter sets it (left and right only slide the fastest's longest jump)
      if (k === 'ArrowUp') pl.panel.rsSel = Math.max(0, (pl.panel.rsSel || 0) - 1);
      else if (k === 'ArrowDown') pl.panel.rsSel = Math.min(ROUTE_ROWS.length - 1, (pl.panel.rsSel || 0) + 1);
      else if ((k === 'ArrowLeft' || k === 'ArrowRight') && ROUTE_ROWS[pl.panel.rsSel || 0] === 'maxJump') pl.routeRow(pl.panel.rsSel, k === 'ArrowRight' ? 1 : -1);
      else if (k === 'Enter') pl.routeRow(pl.panel.rsSel || 0);
      else if (k === 'Escape') pl.panel.rs = false;
      else if (k === 'm') { pl.panel.rs = false; pl.panel.bm = true; pl.panel.bmSel = 0; }
      return;
    }
    if (pl.panel.kind === 'galaxy' && pl.panel.bm) {
      // the bookmark list, over the map's panel
      const list = bookmarkList(profile, pl.session.scene.sys.pos);
      pl.panel.bmSel = Math.max(0, Math.min(list.length - 1, pl.panel.bmSel || 0));
      if (k === 'ArrowUp') pl.panel.bmSel = Math.max(0, pl.panel.bmSel - 1);
      else if (k === 'ArrowDown') pl.panel.bmSel = Math.min(Math.max(0, list.length - 1), pl.panel.bmSel + 1);
      else if (k === 'Enter' && list[pl.panel.bmSel]) pl.goBookmark(list[pl.panel.bmSel]);
      else if ((k === 'Delete' || k === 'x' || k === 'b') && list[pl.panel.bmSel]) { removeBookmark(profile, list[pl.panel.bmSel]); pl.say(`Bookmark off: ${list[pl.panel.bmSel].name}`, 1.5); pl.save(); }
      else if (k === 'm' || k === 'Escape') pl.panel.bm = false;
      return;
    }
    if (pl.panel.kind === 'galaxy' && pl.panel.fp) {
      // the filter panels (map mode, display, filters), over the map's: up and down pick a row, Enter switches it, left and right step a picker or slide a slider
      const rows = pl.fpRows(), row = rows[Math.min(rows.length - 1, pl.panel.fpSel || 0)];
      if (k === 'ArrowUp') pl.panel.fpSel = Math.max(0, (pl.panel.fpSel || 0) - 1);
      else if (k === 'ArrowDown') pl.panel.fpSel = Math.min(rows.length - 1, (pl.panel.fpSel || 0) + 1);
      else if (k === 'Enter') pl.fpAct(row, 0);
      else if ((k === 'ArrowLeft' || k === 'ArrowRight') && isValueRow(row)) pl.fpAct(row, k === 'ArrowRight' ? 1 : -1); // (left and right only step a picker or a slider: on a switch they do nothing, A switches it)
      else if (k === 'Escape') pl.panel.fp = false;
      else if (k === 'm') { pl.panel.fp = false; pl.panel.bm = true; pl.panel.bmSel = 0; }
      return;
    }
    if (pl.panel.kind === 'galaxy' && k === 'm') { pl.panel.bm = true; pl.panel.bmSel = 0; pl.panel.fp = false; pl.panel.rs = false; return; }
    if (pl.panel.kind === 'galaxy' && k === 'b') {
      const id = pl.panel.selId;
      if (!id) return pl.say('Pick a star to bookmark', 1.2);
      const s = (pl.panel.gal && pl.panel.gal.stars.find((x) => x.id === id)) || null;
      return pl.mark({ sys: id, sysName: systemName(pl.session.seed, id), pos: s ? s.pos : pl.sysPos(id), id: null, name: systemName(pl.session.seed, id), kind: 'system' });
    }
    if (pl.panel.kind === 'nav' && (k === 'tabNext' || k === 'tabPrev')) { pl.panel.tab = ((pl.panel.tab || 0) + (k === 'tabNext' ? 1 : LEFT_TABS.length - 1)) % LEFT_TABS.length; pl.panel.sel = 0; return; }
    if (pl.panel.kind === 'nav' && pl.panel.act) {
      // a port's menu, from the contacts: request docking, or target it
      if (k === 'ArrowUp') pl.panel.act.sel = Math.max(0, pl.panel.act.sel - 1);
      else if (k === 'ArrowDown') pl.panel.act.sel = Math.min(pl.CONTACT_ACTS.length - 1, pl.panel.act.sel + 1);
      else if (k === 'Enter') { const a = pl.panel.act; pl.panel.act = null; if (a.sel === 0) pl.dockAt(a.id); else pl.setTarget(a.id); }
      else if (k === 'Escape' || k === 'tabNext' || k === 'tabPrev') { pl.panel.act = null; if (k !== 'Escape') return panelKey(k); }
      return;
    }
    if (pl.panel.kind === 'nav' && (pl.panel.tab || 0) > 0) {
      const list = pl.panel.entries || [], it = list[pl.panel.sel];
      if (k === 'Enter' && it && it.port && LEFT_TABS[pl.panel.tab || 0] === 'CONTACTS') { pl.panel.act = { id: it.id, sel: 0 }; return; }
      if (k === 'ArrowUp') pl.panel.sel = Math.max(0, (pl.panel.sel || 0) - 1);
      else if (k === 'ArrowDown') pl.panel.sel = Math.min(Math.max(0, list.length - 1), (pl.panel.sel || 0) + 1);
      else if (k === 'Enter' && it && it.id) { if (it.here === false) pl.say('That mission is in another system', 2); else pl.setTarget(it.id); }
      else if (k === 'Escape' || k === '1') pl.panel = null;
      return;
    }
    if (pl.panel.kind === 'comms') {
      if (k === 'tabNext' || k === 'tabPrev') { pl.panel.tab = pl.panel.tab === 1 ? 0 : 1; pl.panel.sel = null; return; } // (COMMS and LOG: the message log)
      const n = pl.panel.n || 0;
      if (pl.panel.sel == null) pl.panel.sel = n - 1;
      if (k === 'ArrowUp') pl.panel.sel = Math.max(0, pl.panel.sel - 1);
      else if (k === 'ArrowDown') pl.panel.sel = Math.min(Math.max(0, n - 1), pl.panel.sel + 1);
      else if (k === 'Escape') pl.panel = null;
      return;
    }
    if (pl.panel.kind === 'role') {
      const t = pl.panel.tab || 0, list = pl.panel.rows || [], it = list[pl.panel.sel];
      if (k === 'tabNext' || k === 'tabPrev') { pl.panel.tab = (t + (k === 'tabNext' ? 1 : ROLE_TABS.length - 1)) % ROLE_TABS.length; pl.panel.sel = 0; return; }
      // from the rover the helm's switches are to look at
      if (pl.flying === 'rover' && it && ROLE_TABS[t] === 'HELM' && (k === 'Enter' || k === 'ArrowLeft' || k === 'ArrowRight')) return pl.say('From the ship\'s helm: the rover only shows them', 1.6);
      // the helm's switches are A's (Enter's): left and right do nothing on them
      if ((k === 'ArrowLeft' || k === 'ArrowRight') && ROLE_TABS[t] === 'HELM') return;
      if (k === 'ArrowUp') pl.panel.sel = Math.max(0, (pl.panel.sel || 0) - 1);
      else if (k === 'ArrowDown') pl.panel.sel = Math.min(Math.max(0, list.length - 1), (pl.panel.sel || 0) + 1);
      else if (k === 'Escape') pl.panel = null;
      else if ((k === 'Enter' || k === 'ArrowLeft' || k === 'ArrowRight') && it && ROLE_TABS[t] === 'VEHICLES') {
        // the Beetle from the helm: out or back; its kits swapped
        const dir = k === 'ArrowLeft' ? -1 : 1;
        if (it.id === 'roverOut' && k === 'Enter') pl.command('roverOut');
        else if (it.id === 'roverKit') pl.swapBeetle('kit', dir);
        else if (it.id === 'roverRoof') pl.swapBeetle('roof', dir);
      }
      else if (k === 'Enter' && it && ROLE_TABS[t] === 'HELM') {
        if (it.off && it.id === 'roverOut') return pl.say(pl.roverBlocked() || `Land on a world to deploy the ${BEETLE_NAME}`, 2.5);
        if (it.off) return pl.say(it.id === 'launch' ? 'Already flying: launch is for leaving a pad or the ground' : it.id === 'dock' && pl.session.ship.mode === 'docked' ? 'Docked already' : 'Too far to request docking: come within 8 km of the station, or near the settlement', 2);
        const id = it.id;
        if (id === 'launch' || id === 'leave') pl.panel = null;
        pl.command(id);
      }
      return;
    }
    if (pl.panel.kind === 'ship' && pl.panel.fg) return pl.fireGroupKey(k);
    if (pl.panel.kind === 'ship') {
      const t = pl.panel.tab || 0, list = pl.panel.rows || [], it = list[pl.panel.sel];
      if (k === 'tabNext' || k === 'tabPrev') { pl.panel.tab = (t + (k === 'tabNext' ? 1 : RIGHT_TABS.length - 1)) % RIGHT_TABS.length; pl.panel.sel = 0; pl.panel.confirm = null; return; }
      // from the rover the ship's modules, hold and functions are to look at: they're worked from its helm
      if (pl.flying === 'rover' && it && t > 0 && (k === 'Enter' || k === 'ArrowLeft' || k === 'ArrowRight')) return pl.say('From the ship\'s helm: the rover only shows them', 1.6);
      // left and right change the pick's value where it has several (the scanner's range down and up, the fire groups); a switch is A's; up and down move
      if ((k === 'ArrowLeft' || k === 'ArrowRight') && it && RIGHT_TABS[t] === 'FUNCTIONS') {
        if (it.id === 'radarUp') return pl.command(k === 'ArrowLeft' ? 'radarDown' : 'radarUp');
        if (it.id === 'turretMode') return pl.turretMode(k === 'ArrowLeft' ? -1 : 1);
        if (it.id === 'fgMenu') return pl.stepFireGroup(k === 'ArrowLeft' ? -1 : 1);
        if (it.id === 'czSide') return pl.joinSide(pl.session.czSide === 'a' ? (k === 'ArrowRight' ? 'b' : null) : pl.session.czSide === 'b' ? (k === 'ArrowRight' ? null : 'a') : (k === 'ArrowRight' ? 'a' : 'b'));
        return; // (the switches and the plain commands are A's)
      }
      if ((k === 'ArrowLeft' || k === 'ArrowRight') && it && RIGHT_TABS[t] === 'MODULES') return; // (a module's switch is A's)
      if (k === 'ArrowUp') { pl.panel.sel = Math.max(0, (pl.panel.sel || 0) - 1); pl.panel.confirm = null; }
      else if (k === 'ArrowDown') { pl.panel.sel = Math.min(Math.max(0, list.length - 1), (pl.panel.sel || 0) + 1); pl.panel.confirm = null; }
      else if (k === 'Escape' || k === '4') pl.panel = null;
      else if (k === 'Enter' && it) {
        const sh = pl.session.ship;
        if (RIGHT_TABS[t] === 'MODULES') {
          if (!it.canSwitch) return pl.say(`${it.name}: it can't be switched off`, 1.6);
          if (it.id === 'dockpc') return pl.command('dockpc');
          sh.off = { ...(sh.off || {}) }; sh.off[it.id] = !sh.off[it.id];
          sound.play('beep', { k: 0.5 });
          pl.say(`${it.name}: ${sh.off[it.id] ? 'off' : 'on'}${it.id === 'shield' && sh.off.shield ? '. No shields' : it.id === 'shield' ? ': the shields come back up' : ''}`, 2);
        } else if (RIGHT_TABS[t] === 'INVENTORY') {
          if (it.mission) return pl.say('Mission cargo: it goes where the mission says', 1.8);
          if (pl.panel.confirm === it.i && pl.now() < (pl.panel.confirmUntil || 0)) { pl.jettison(it.i); pl.panel.confirm = null; }
          else { pl.panel.confirm = it.i; pl.panel.confirmUntil = pl.now() + 3; }
        } else if (RIGHT_TABS[t] === 'FUNCTIONS') {
          if (it.id === 'airticks') { const m = stepAirTicks(); sound.play('beep', { k: 0.5 }); pl.say(m === 'both' ? 'Giant air posts on: distance either side, height and the decks on the right' : m === 'posts' ? 'Giant air posts: distance only' : 'Giant air posts off', 1.8); return; }
          if (it.id === 'navgrid') { setGfx('navGrid', !gfx('navGrid')); sound.play('beep', { k: 0.5 }); pl.say(`Navigation grid ${gfx('navGrid') ? 'on: latitude and longitude on the ground and in the sky' : 'off'}`, 1.8); return; }
          if (it.id === 'rotcorr') { const c = pl.cur(); c.rotCorr = c.rotCorr === false; pl.say(`Rotational correction ${c.rotCorr ? 'on' : 'off'}`, 1.4); }
          else if (it.id === 'fgMenu') { pl.panel.fg = true; pl.panel.sel = 0; pl.panel.top = 0; sound.play('ui'); }
          else if (it.id === 'hpTriggers') { controls.hpTriggers = controls.hpTriggers === false; saveControls(); pl.say(controls.hpTriggers ? 'The fire triggers put the hardpoints out' : 'The hardpoints go out only with X (the triggers fire only once they\'re out)', 2.2); }
          else if (it.id === 'autolevel') { const c = pl.cur(); c.autoLevel = c.autoLevel === false; pl.say(`Automatic leveling ${c.autoLevel ? 'on: near the ground, gear down, the ship levels itself' : 'off: level it yourself'}`, 2); }
          else if (it.id === 'waterland') { const c = pl.cur(); c.waterLanding = !c.waterLanding; pl.say(c.waterLanding ? (floats(c) ? 'Water landing: allowed. Gear down, come down gently onto the sea' : 'Water landing: allowed. This hull does not float') : 'Water landing: off. Over water the ship holds its hover', 3); }
          else if (it.id === 'czSide') pl.joinSide(pl.session.czSide === 'a' ? 'b' : pl.session.czSide === 'b' ? null : 'a');
          else pl.command(it.id);
        }
      }
      return;
    }
    if ((pl.panel.kind === 'map' || pl.panel.kind === 'nav') && k === 'bookmark') {
      const list = pl.panel.kind === 'nav' ? pl.panel.entries || [] : pl.panel.items || [], it = pl.panel.kind === 'map' && pl.panel.focus ? list.find((x) => x.id === (pl.panel.focus.pick || pl.panel.focus.id)) || ((pl.panel.things || []).find((x) => x.id === pl.panel.focus.pick) || {}).item : list[pl.panel.sel];
      if (!it) return;
      if (pl.panel.kind === 'nav' && !['star', 'planet', 'moon', 'station', 'settlement'].includes(it.kind)) return pl.say('Only worlds, stars and ports can be bookmarked', 1.6);
      return pl.mark(pl.itemMark(pl.panel.sysId || pl.session.scene.sys.id, it));
    }
    if (pl.panel.kind === 'galaxy') {
      // up and down step through the stars nearest the middle of the map, nearest first
      const list = pl.panel.gal ? pl.panel.gal.stars : [], cam = pl.panel.cam;
      if ((k === 'ArrowUp' || k === 'ArrowDown') && list.length && cam) {
        // nearest first from where the stepping began (the camera follows each pick, so not from where it is now)
        const from = pl.panel.stepFrom || (pl.panel.stepFrom = cam.focus.slice());
        const order = list.map((s, i) => [i, Math.hypot(s.pos[0] - from[0], s.pos[1] - from[1], s.pos[2] - from[2])]).sort((a, b) => a[1] - b[1]).slice(0, 40).map(([i]) => i);
        const at = order.indexOf(pl.panel.sel), next = list[at < 0 ? order[0] : order[(at + (k === 'ArrowDown' ? 1 : order.length - 1)) % order.length]];
        pl.panel.selId = next.id;
        pl.centerOn(next);
      } else if (k === 'Enter' && list[pl.panel.sel]) pl.startHold(list[pl.panel.sel], 'key'); // (held a second: the route)
      else if (k === 'Escape' || k === '3') pl.panel = null;
      else if ((k === 'h' || k === 'Home') && cam) { pl.mapGo(focusFor(pl.session.scene.sys.pos, pl.session.scene.sys.id === 'real:sol'), 10, pl.session.scene.sys.id === 'real:sol'); pl.say('The map: back to where you are', 1.2); }
      else if ((k === '+' || k === '=') && cam) { cam.dist = Math.max(3, cam.dist / 1.4); cam.distTarget = null; cam.fly = null; }
      else if ((k === '-' || k === '_') && cam) { cam.dist = Math.min(MAP_FAR_MW, cam.dist * 1.4); cam.distTarget = null; cam.fly = null; }
      else if (k === 'Delete' || k === 'x') pl.clearRoute();
      else if (k === 'j' && list[pl.panel.sel]) pl.setJump(list[pl.panel.sel], { cross: true }); // (a gravity cross to the picked star, when it's within the gravity drive's reach: gravity-cross.js)
      else if (k === '2') { const id = pl.panel.selId || pl.session.scene.sys.id; const back = pl.panel; pl.panel = { kind: 'map', sel: 0, sysId: id, sysName: systemName(pl.session.seed, id), back }; }
      return;
    }
    if (pl.panel.kind === 'map' && k !== 'bookmark') {
      const list = pl.panel.items || [], other = pl.panel.sysId && pl.panel.sysId !== pl.session.scene.sys.id;
      if (pl.panel.focus) {
        // a world in focus (or a port): the arrows (held) turn it; + and - zoom; Q and E step the selector over the
        // world, its settlements, its station, its moons (round the far side, the world turns to bring the pick round);
        // Enter targets the pick; Space, or zooming on in all the way, goes into a moon or a port picked (its own view);
        // Escape, or zooming on out, back one level (a moon's view to its planet's, a port's to its world's, a world's
        // to the whole system)
        const F = pl.panel.focus, things = pl.panel.things || [], at = Math.max(0, things.findIndex((th) => th.id === F.pick)), pick = things[at];
        const into = F.kind !== 'port' && pick && pick.kind !== 'world';
        if (k === 'Escape' || k === 'Backspace') pl.zoomBack();
        else if (k === '2') pl.panel = pl.panel.back || null;
        else if ((k === 'tabNext' || k === 'tabPrev') && things.length > 1) { F.pick = things[(at + (k === 'tabNext' ? 1 : things.length - 1)) % things.length].id; F.seek = true; sound.play('beep', { k: 0.3 }); }
        else if (k === ' ' && into) pl.zoomInto(pick.id);
        else if (k === '+' || k === '=' || k === ' ') { if ((F.zoom || 1) >= ZOOM_HI && into) pl.zoomInto(pick.id); else F.zoom = Math.min(ZOOM_HI, (F.zoom || 1) * 1.25); }
        else if (k === '-' || k === '_') { if ((F.zoom || 1) <= ZOOM_LO + 0.02) pl.zoomBack(); else F.zoom = Math.max(ZOOM_LO, (F.zoom || 1) / 1.25); }
        else if (k === 'z' && F.kind !== 'port') { profile.mapGrid = profile.mapGrid !== true; pl.say(`Latitude and longitude lines ${profile.mapGrid ? 'shown' : 'hidden'}`, 1.4); pl.save(); } // (a world's view: its graticule, kept with the record)
        else if (k === 'Enter') pl.startMapHold(pick ? { id: pick.id, name: pick.name, kind: pick.kind } : { id: F.id, name: (pl.session.scene.byId[F.id] || {}).name || '' });
        return;
      }
      if (k === 'tabNext' || k === 'tabPrev' || k === 'v') {
        // the other view, on the same pick
        profile.mapView = pl.MAP_VIEWS[(pl.MAP_VIEWS.indexOf(pl.mapView()) + (k === 'tabPrev' ? pl.MAP_VIEWS.length - 1 : 1)) % pl.MAP_VIEWS.length]; pl.panel.follow = true; // (another view: its camera on the pick)
        pl.panel.wantId = list[pl.panel.sel] ? list[pl.panel.sel].id : null; pl.panel.scroll = null; pl.panel.panY = null;
        sound.play('beep', { k: 0.35 });
        return;
      }
      if (k === 'z') { if (pl.mapView() === '3d') { profile.mapHz = profile.mapHz === false; pl.say(`Habitable zone ${profile.mapHz === false ? 'hidden' : 'shown'}`, 1.4); pl.save(); } return; } // (the 3D orrery's habitable zone band, shown unless switched off)
      if (k.startsWith('Arrow')) pl.panel.follow = true; // (a pick by the keys: the chart brings it into view)
      const listed = pl.mapView() !== 'chart'; // (the orrery and the 3D view: a list, stepped through)
      if (listed && (k === 'ArrowUp' || k === 'ArrowLeft')) pl.panel.sel = Math.max(0, (pl.panel.sel || 0) - 1);
      else if (listed && (k === 'ArrowDown' || k === 'ArrowRight')) pl.panel.sel = Math.min(list.length - 1, (pl.panel.sel || 0) + 1);
      else if (k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowRight') pl.panel.sel = stepSel(list, pl.panel.sel || 0, k);
      else if (k === ' ' || k === 'f') pl.focusOn(list[pl.panel.sel]);
      else if (k === '+' || k === '=' || k === '-' || k === '_') pl.mapZoom(k === '+' || k === '=' ? 1.25 : 0.8, null, null, true);
      else if (k === 'Enter' && list[pl.panel.sel]) { const it = list[pl.panel.sel]; if (it.kind === 'companion') pl.say('The companion is too far to fly to', 2); else if (it.kind === 'belt') { const c = other ? null : nearestCluster(pl.session.scene, it.id, pl.W(pl.session.ship).p); if (c) pl.startMapHold({ id: c.id, name: c.name, kind: 'signal' }); else pl.say(other ? 'Plot to the system first: its belts are found once you\'re there' : 'No clusters found in that belt', 2); } else pl.startMapHold(it); }
      else if (k === 'Escape' || k === '2') pl.panel = pl.panel.back || null; // from the galaxy map: back to it
      return;
    }
    if (pl.panel.kind === 'nav' || pl.panel.kind === 'map') {
      const list = pl.panel.kind === 'nav' ? pl.panel.entries || [] : pl.panel.items || [];
      if (k === 'ArrowUp') pl.panel.sel = Math.max(0, (pl.panel.sel || 0) - 1);
      else if (k === 'ArrowDown') pl.panel.sel = Math.min(list.length - 1, (pl.panel.sel || 0) + 1);
      else if (k === 'Enter' && list[pl.panel.sel] && list[pl.panel.sel].kind === 'system') { const it = list[pl.panel.sel]; pl.setJump({ id: it.sysId, pos: it.pos, cls: it.cls, name: it.name }, { cross: true }); } // (a neighbor in the gravity drive's reach: the cross's target, gravity-cross.js)
      else if (k === 'Enter' && list[pl.panel.sel]) { if (pl.panel.sysId && pl.panel.sysId !== pl.session.scene.sys.id) pl.say('That system is a jump away: plot a route to it on the galaxy map', 2.5); else pl.setTarget(list[pl.panel.sel].id); }
      else if (k === 'Escape' || (k === '1' && pl.panel.kind === 'nav') || (k === '2' && pl.panel.kind === 'map')) pl.panel = pl.panel.back || null; // from the galaxy map: back to it
      return;
    }
    // services
    const svc = pl.services();
    if (k === 'tabNext' || k === 'tabPrev') { pl.panel.tab = (pl.panel.tab + (k === 'tabNext' ? 1 : TABS.length - 1)) % TABS.length; pl.panel.focus = 'menu'; pl.panel.sel = 0; return; }
    if (pl.panel.focus === 'menu') {
      if (k === 'ArrowUp') pl.panel.tab = (pl.panel.tab + TABS.length - 1) % TABS.length;
      else if (k === 'ArrowDown') pl.panel.tab = (pl.panel.tab + 1) % TABS.length;
      else if (k === 'Escape') pl.panel = null;
      else if (k === 'Enter' || k === 'ArrowRight') {
        const tab = TABS[pl.panel.tab];
        if (tab === 'CARTOGRAPHICS') { if (!svc.carto) pl.note('No cartographers at a settlement: a station has them'); else { const n = sellData(profile, pl.bodyType), cut = pl.crewCut(n); pl.note(n > 0 ? `Exploration data sold: ${n.toLocaleString('en-US')} cr${pl.shareNote(cut)}` : 'No exploration data to sell'); if (n > 0) { sound.play('beep', { k: 0.8 }); pl.save(); } } return; }
        if (tab === 'MISSIONS' || tab === 'HAND IN' || tab === 'ACTIVE' || tab === 'OUTFIT' || tab === 'SHIPYARD' || tab === 'YOUR SHIPS' || tab === 'MARKET' || tab === 'CREW') { pl.panel.focus = 'list'; pl.panel.sel = 0; pl.panel.confirm = null; }
        // (refueling, repairs, the concourse and launching: what the docked menu does too)
        else if (tab === 'REFUEL') pl.note(pl.refuelHere());
        else if (tab === 'REPAIR') pl.note(pl.repairHere());
        else if (tab === 'ROVER') pl.note(pl.buyRoverHere());
        else if (tab === 'CONCOURSE') { const r = pl.disembarkHere(); if (r) pl.note(r); } // up from the helm and down the gangway: the station's concourse
        else if (tab === 'LAUNCH' && pl.flying === 'kiosk') pl.note('Back aboard first: the gangway is at the pad gate');
        else if (tab === 'LAUNCH') pl.launchHere();
      }
      return;
    }
    if (TABS[pl.panel.tab] === 'MARKET') {
      const rows = svc.market, it = rows[pl.panel.sel];
      if (k === 'ArrowUp') pl.panel.sel = Math.max(0, pl.panel.sel - 1);
      else if (k === 'ArrowDown') pl.panel.sel = Math.min(Math.max(0, rows.length - 1), pl.panel.sel + 1);
      else if (k === 'ArrowLeft' || k === 'Escape') pl.panel.focus = 'menu';
      else if (it && k === 'Enter') { const m = buyOne(profile, it, pl.cargoMax()); if (m.startsWith('Bought')) { pl.session.bought.n[it.name] = (pl.session.bought.n[it.name] || 0) + 1; sound.play('beep', { k: 0.4 }); } pl.note(m); pl.save(); }
      else if (it && (k === 'Delete' || k === 'sell')) { const r = sellOne(profile, it), cut = r.profit > 0 ? pl.crewCut(r.profit) : 0; pl.note(r.msg + pl.shareNote(cut)); if (r.profit != null) sound.play('beep', { k: 0.55 }); pl.save(); }
      return;
    }
    if (TABS[pl.panel.tab] === 'CREW') {
      if (!svc.crew) { if (k === 'ArrowLeft' || k === 'Escape') pl.panel.focus = 'menu'; return; }
      const rows = svc.crew.rows, it = rows[pl.panel.sel];
      const sure = () => pl.panel.confirm === it.key && pl.now() < (pl.panel.confirmUntil || 0);
      if (k === 'ArrowUp') { pl.panel.sel = Math.max(0, pl.panel.sel - 1); pl.panel.confirm = null; }
      else if (k === 'ArrowDown') { pl.panel.sel = Math.min(rows.length - 1, pl.panel.sel + 1); pl.panel.confirm = null; }
      else if (k === 'ArrowLeft' || k === 'Escape') pl.panel.focus = 'menu';
      else if (it && k === 'Enter' && it.kind === 'hire') {
        if (sure()) { pl.panel.confirm = null; const msg = hire(profile, it.rec); pl.note(msg); if (msg.startsWith('Signed')) { sound.play('clamp', { k: 0.5 }); pl.crewChanged(); pl.save(); pl.comm(it.rec.name, it.rec.lines[0]); } }
        else if ((profile.crew || []).length >= MAX_CREW) pl.note(`A full crew already (${MAX_CREW}): let someone go first`);
        else if (profile.credits < it.rec.fee) pl.note(`Not enough credits: ${it.rec.fee.toLocaleString('en-US')} cr`);
        else { pl.panel.confirm = it.key; pl.panel.confirmUntil = pl.now() + 3; pl.note(`Enter again to sign on ${it.rec.name} for ${it.rec.fee.toLocaleString('en-US')} cr and ${it.rec.share}%`); }
      } else if (it && (k === 'Delete' || k === 'Backspace' || k === 'sell') && it.kind === 'mine') {
        if (sure()) { pl.panel.confirm = null; pl.note(dismiss(profile, it.rec.id)); pl.panel.sel = 0; pl.crewChanged(); pl.save(); }
        else { pl.panel.confirm = it.key; pl.panel.confirmUntil = pl.now() + 3; pl.note(`Delete again to let ${it.rec.name} go (the fee isn't paid back)`); }
      }
      return;
    }
    if (TABS[pl.panel.tab] === 'SHIPYARD') {
      if (!svc.yard) { if (k === 'ArrowLeft' || k === 'Escape') pl.panel.focus = 'menu'; return; }
      const rows = svc.yard.rows, it = rows[pl.panel.sel];
      if (k === 'ArrowUp') { pl.panel.sel = Math.max(0, pl.panel.sel - 1); pl.panel.confirm = null; }
      else if (k === 'ArrowDown') { pl.panel.sel = Math.min(rows.length - 1, pl.panel.sel + 1); pl.panel.confirm = null; }
      else if (k === 'ArrowLeft' || k === 'Escape') pl.panel.focus = 'menu';
      else if (it && k === 'Enter' && it.kind === 'buy') {
        // a big purchase: Enter twice
        if (pl.panel.confirm === it.key && pl.now() < (pl.panel.confirmUntil || 0)) {
          pl.panel.confirm = null;
          const msg = buyShip(profile, it.type.id, pl.portHere());
          pl.note(msg);
          if (msg.startsWith('Bought')) { pl.replaceShip(); pl.comm(svc.port.name, `Your ${it.type.name} is on pad ${pl.session.ship.dock}. Fly her well.`); }
        } else if (profile.credits < it.type.price) pl.note(`Not enough credits: ${it.type.price.toLocaleString('en-US')} cr`);
        else { pl.panel.confirm = it.key; pl.panel.confirmUntil = pl.now() + 3; pl.note(`Enter again to buy the ${it.type.name} for ${it.type.price.toLocaleString('en-US')} cr`); }
      } else if (it && k === 'Enter' && it.kind === 'plan') {
        // on a payment plan: Enter twice, for the terms
        const q = it.q;
        if (profile.plan) pl.note(`You already have a plan with ${profile.plan.issuer.name}: pay it off first`);
        else if (profile.credits < q.down) pl.note(`Not enough for the down payment: ${q.down.toLocaleString('en-US')} cr`);
        else if (pl.panel.confirm === it.key && pl.now() < (pl.panel.confirmUntil || 0)) {
          pl.panel.confirm = null;
          const msg = buyOnPlan(profile, it.type.id, { ...pl.portHere(), name: svc.port.name, faction: svc.port.faction }, pl.wallNow());
          if (profile.plan) profile.plan.real = true;
          pl.note(msg.split('. ')[0]);
          if (msg.startsWith('Bought')) { pl.replaceShip(); pl.comm(svc.port.name, `Your ${it.type.name} is on pad ${pl.session.ship.dock}. ${q.owed.toLocaleString('en-US')} cr owed, ${(PLAN.rate * 100).toFixed(1)}% a day, ${PLAN.term / PLAN_DAY} days. Do not make us come and find you.`); }
        } else { pl.panel.confirm = it.key; pl.panel.confirmUntil = pl.now() + 4; pl.note(`Enter again: ${q.down.toLocaleString('en-US')} cr down, ${q.owed.toLocaleString('en-US')} cr owed at ${(PLAN.rate * 100).toFixed(1)}% a day, ${PLAN.term / PLAN_DAY} days to pay`); }
      } else if (it && k === 'Enter' && it.kind === 'pay') {
        if (pl.panel.confirm === it.key && pl.now() < (pl.panel.confirmUntil || 0)) { pl.panel.confirm = null; pl.note(payPlan(profile, pl.planClock())); sound.play('beep', { k: 0.6 }); pl.save(); pl.panel.sel = 0; }
        else if (profile.credits <= 0) pl.note('Nothing to pay with');
        else { pl.panel.confirm = it.key; pl.panel.confirmUntil = pl.now() + 3; pl.note(`Enter again to pay ${Math.min(profile.credits, profile.plan.owed).toLocaleString('en-US')} cr toward the plan`); }
      } else if (it && k === 'Enter' && it.kind === 'stored') { pl.note(switchShip(profile, it.rec.id, pl.portHere())); pl.replaceShip(); pl.panel.sel = 0; }
      else if (it && (k === 'Delete' || k === 'Backspace') && it.kind === 'stored' && profile.plan && profile.plan.shipId === it.rec.id) pl.note('Still on a payment plan: pay it off before you sell it');
      else if (it && (k === 'Delete' || k === 'Backspace') && it.kind === 'stored') {
        if (pl.panel.confirm === it.key && pl.now() < (pl.panel.confirmUntil || 0)) { pl.panel.confirm = null; pl.note(sellShip(profile, it.rec.id, pl.portHere())); pl.panel.sel = 0; pl.save(); }
        else { pl.panel.confirm = it.key; pl.panel.confirmUntil = pl.now() + 3; pl.note(it.type.id !== 'survey' ? `Delete again to sell the ${shipName(it.rec)} for ${Math.round(it.type.price * 0.8).toLocaleString('en-US')} cr` : 'The survey ship is not yours to sell'); }
      }
      return;
    }
    if (TABS[pl.panel.tab] === 'YOUR SHIPS') {
      const rows = svc.fleet ? svc.fleet.rows : [], it = rows[pl.panel.sel];
      if (k === 'ArrowUp') { pl.panel.sel = Math.max(0, pl.panel.sel - 1); pl.panel.confirm = null; }
      else if (k === 'ArrowDown') { pl.panel.sel = Math.min(Math.max(0, rows.length - 1), pl.panel.sel + 1); pl.panel.confirm = null; }
      else if (k === 'ArrowLeft' || k === 'Escape') pl.panel.focus = 'menu';
      else if (!svc.fleet) pl.note('No shipyard at a settlement: a station has one');
      else if (it && k === 'Enter' && it.kind === 'flown') pl.note(`You're flying the ${shipName(it.rec)}`);
      else if (it && k === 'Enter' && it.kind === 'coming') pl.note(`The ${shipName(it.rec)} is on its way: ${it.right}`);
      else if (it && k === 'Enter' && it.kind === 'stored') { pl.note(switchShip(profile, it.rec.id, pl.portHere())); pl.replaceShip(); pl.panel.sel = 0; }
      else if (it && k === 'Enter' && it.kind === 'away') {
        // sent for: Enter twice, for the fee and the time
        if (pl.panel.confirm === it.key && pl.now() < (pl.panel.confirmUntil || 0)) { pl.panel.confirm = null; const msg = transferShip(profile, it.rec.id, pl.portHere(), it.ly, pl.wallNow()); pl.note(msg); if (msg.startsWith('Transfer')) { sound.play('beep', { k: 0.6 }); pl.save(); } }
        else if (profile.credits < it.cost) pl.note(`Not enough credits: bringing it here costs ${it.cost.toLocaleString('en-US')} cr`);
        else { pl.panel.confirm = it.key; pl.panel.confirmUntil = pl.now() + 4; pl.note(`Enter again to bring the ${shipName(it.rec)} here: ${it.cost.toLocaleString('en-US')} cr, ${Math.ceil(it.time / 60)} min`); }
      } else if (it && (k === 'Delete' || k === 'Backspace') && it.kind === 'stored' && profile.plan && profile.plan.shipId === it.rec.id) pl.note('Still on a payment plan: pay it off before you sell it');
      else if (it && (k === 'Delete' || k === 'Backspace') && it.kind === 'stored') {
        if (pl.panel.confirm === it.key && pl.now() < (pl.panel.confirmUntil || 0)) { pl.panel.confirm = null; pl.note(sellShip(profile, it.rec.id, pl.portHere())); pl.panel.sel = 0; pl.save(); }
        else { pl.panel.confirm = it.key; pl.panel.confirmUntil = pl.now() + 3; pl.note(it.type.id !== 'survey' ? `Delete again to sell the ${shipName(it.rec)} for ${Math.round(it.type.price * 0.8).toLocaleString('en-US')} cr` : 'The survey ship is not yours to sell'); }
      } else if (it && (k === 'Delete' || k === 'Backspace')) pl.note('Only a ship stored here can be sold');
      return;
    }
    if (TABS[pl.panel.tab] === 'OUTFIT') {
      // the folders (outfitmenu.js): the keys, the d-pad (up, down, left back, right in), A and B all come here as these keys
      const ctx = pl.outfitCtx(), nav = pl.panel.out || (pl.panel.out = newNav());
      let key = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'back', Escape: 'back', Enter: 'choose' }[k];
      if (k === 'ArrowRight') { const row = pl.outfitView(nav, ctx).rows[pl.panel.sel]; if (row && row.kind === 'folder') key = 'choose'; }
      if (!key) return;
      const r = outfitNav(nav, key, ctx, pl.panel.sel);
      if (r.exit) { pl.panel.focus = 'menu'; return; }
      pl.panel.out = r.nav; pl.panel.sel = r.sel; pl.panel.top = 0; pl.panel.confirm = null;
      if (r.note) pl.note(r.note);
      if (r.act) pl.outfitAct(r.act, ctx);
      return;
    }
    const list = TABS[pl.panel.tab] === 'MISSIONS' ? svc.board : TABS[pl.panel.tab] === 'HAND IN' ? svc.ready : svc.active;
    if (k === 'ArrowUp') pl.panel.sel = Math.max(0, pl.panel.sel - 1);
    else if (k === 'ArrowDown') pl.panel.sel = Math.min(Math.max(0, list.length - 1), pl.panel.sel + 1);
    else if (k === 'ArrowLeft' || k === 'Escape') pl.panel.focus = 'menu';
    else if (k === 'ArrowRight' && TABS[pl.panel.tab] === 'MISSIONS' && list[pl.panel.sel] && list[pl.panel.sel].kind === 'race') {
      // (a race's craft: the placeholder, the racer, the saucer, round; kept for the next entry)
      profile.raceCraft = cycleCraft(craftId(profile.raceCraft || DEFAULT_CRAFT)); pl.save(); pl.note(`Craft: ${craftLabel(profile.raceCraft)}`);
    } else if (k === 'Enter' && list[pl.panel.sel]) {
      if (TABS[pl.panel.tab] === 'MISSIONS') pl.note(pl.accept(list[pl.panel.sel]));
      else if (TABS[pl.panel.tab] === 'HAND IN') { pl.complete(list[pl.panel.sel]); pl.panel.sel = 0; }
      else {
        const m = list[pl.panel.sel];
        if (pl.missionHere(m)) { pl.setTarget(`mission:${m.id}`); pl.note(`Target: ${m.title}`); }
        else {
          // in another system: the route there, on the galaxy map
          const to = m.kind === 'delivery' ? m.dest.system : m.system, st = starById(pl.session.seed, to, data.space);
          if (st) { pl.setJump({ id: to, pos: st.pos, cls: st.cls, name: systemName(pl.session.seed, to) }); pl.note(`Route plotted to ${systemName(pl.session.seed, to)}`); }
          else pl.note('That one is in another system');
        }
      }
    } else if ((k === 'Delete' || k === 'Backspace') && TABS[pl.panel.tab] === 'ACTIVE' && list[pl.panel.sel]) {
      const m = list[pl.panel.sel];
      pl.dropMissionCargo(m);
      profile.missions = profile.missions.filter((x) => x !== m); profile.failed++; adjustStanding(profile, m.issuer.faction, -1);
      pl.note(`Abandoned: ${m.title}`); pl.save();
    }
  }

  /** A controller's buttons, as the keys they stand for (see gamepad.js for the layout). */
  function padButtons() {
    if (!pl.flying || !pad.connected || (!pl.session && !pl.mm)) return;
    if (pad.pressed.size || (pad.repeat && pad.repeat.size) || pad.nav()) ptrMouse.active = false; // (a pad button or the stick: the pointer hides)
    if (pl.flying === 'menu') {
      // the main menu, as the pause screen: the D-pad or the stick (held, again and again), A (or Start) to choose, B back
      const n = pad.nav();
      if (n) pl.menuNav(n);
      if (pad.tap(BTN.A) || pad.tap(BTN.START)) { pad.consume(BTN.A); pad.consume(BTN.START); pl.menuNav('Enter'); }
      else if (pad.tap(BTN.B)) { pad.consume(BTN.B); pl.menuNav('Escape'); }
      return;
    }
    if (pl.flying === 'controls') {
      if (controlsInput(pl.ctlUi, pl.now()) === 'close') { pl.flying = pl.backTo(); pad.consume(BTN.A); pad.consume(BTN.B); pad.consume(BTN.START); }
      return;
    }
    if (pl.flying === 'bench') { // (the in-game benchmark: A opens the report's folder when it is over, B or Start cancels it or leaves)
      if (pad.tap(BTN.A)) { pad.consume(BTN.A); pl.benchKey('Enter'); }
      else if (pad.tap(BTN.B) || pad.tap(BTN.START)) { pad.consume(BTN.B); pad.consume(BTN.START); pl.benchKey('Escape'); }
      return;
    }
    if (pl.flying === 'options' || pl.flying === 'graphics' || pl.flying === 'audio' || pl.flying === 'optmenu') {
      const key = pl.flying === 'options' ? pl.optionsKey : pl.flying === 'audio' ? pl.audioDo : pl.flying === 'optmenu' ? pl.hubKey : pl.graphicsKey, n = pad.nav();
      if (n) key(n);
      if (pad.tap(BTN.A)) { pad.consume(BTN.A); key('Enter'); }
      else if (pad.tap(BTN.B) || pad.tap(BTN.START)) { pad.consume(BTN.B); pad.consume(BTN.START); key('Escape'); }
      return;
    }
    if (pl.flying === 'pause') {
      const n = pad.nav();
      if (n) pl.pauseKey(n);
      if (pad.tap(BTN.A)) { pad.consume(BTN.A); pl.pauseKey('Enter'); }
      else if (pad.tap(BTN.B) || pad.tap(BTN.START)) { pad.consume(BTN.B); pad.consume(BTN.START); pl.pauseKey('Escape'); }
      return;
    }
    const c = pl.session[pl.flying];
    if (!c && pl.flying !== 'kiosk') return;
    if (pl.session.fcam && c) return pl.camPad(c);
    if (pl.panel && pl.panel.kind === 'fss') {
      if (ctap('fss.resolve')) pl.fssKey(' ');
      if (ctap('fss.target')) pl.fssKey('target');
      if (ctap('fss.help')) pl.fssKey('help');
      if (ctap('fss.close') || ctap('ship.fss')) pl.fssKey('Escape');
      return;
    }
    if (pl.panel && pl.panel.kind === 'galaxy') {
      if (pl.panel.search) return pl.searchPad();
      if (ctap('map.search')) return pl.openSearch();
      if (ctap('map.vertical')) { pl.panel.vert = !pl.panel.vert; pl.say(pl.panel.vert ? 'Move stick: up and down moves vertically' : 'Move stick: forward and back again', 1.5); }
      if (ctap('map.recenter')) pl.mapPlain('h');
      if (ctap('map.sysmap')) { pl.mapPlain('2'); return; }
      // the Y combos (view, bookmarks, clear route) work with a side panel open too: they come before the panels' own D-pad
      // steps, which would otherwise take the combo's D-pad press (Y+D-DOWN moved the panel's row) or never reach it
      if (ctap('map.clearRoute')) { pl.clearRoute(); return; }
      if (ctap('map.bookmarks')) { panelKey('m'); return; }
      if (ctap('map.view')) pl.setGalMapView();
      // the bumpers step through the side panels: none, the route settings, the filters (RB on, LB back)
      if (ctap('map.filters')) pl.galPanelStep(1);
      if (ctap('map.route')) pl.galPanelStep(-1);
      if (pl.panel.rs) {
        // the route settings: the D-pad up and down, A to set, B to close them
        for (const [id, kk] of [['menu.up', 'ArrowUp'], ['menu.down', 'ArrowDown'], ['menu.left', 'ArrowLeft'], ['menu.right', 'ArrowRight'], ['map.choose', 'Enter'], ['map.back', 'Escape']]) if (id.startsWith('menu.') ? cnav(id) : ctap(id)) panelKey(kk);
        return;
      }
      if (pl.panel.fp) {
        // the filter panel: the D-pad up and down, left and right to slide, A to switch, B to close it
        for (const [id, kk] of [['menu.up', 'ArrowUp'], ['menu.down', 'ArrowDown'], ['menu.left', 'ArrowLeft'], ['menu.right', 'ArrowRight'], ['map.choose', 'Enter'], ['map.back', 'Escape']]) if (id.startsWith('menu.') ? cnav(id) : ctap(id)) panelKey(kk);
        return;
      }
      if (pl.panel.bm) {
        // the bookmark list: up and down, A to go, B to close it
        if (cnav('menu.up')) panelKey('ArrowUp');
        if (cnav('menu.down')) panelKey('ArrowDown');
        if (ctap('map.choose')) panelKey('Enter');
        if (ctap('map.bookmark')) panelKey('Delete');
        if (ctap('map.back')) panelKey('Escape');
        return;
      }
      if (ctap('map.bookmark')) panelKey('b');
      if (ctap('map.choose')) pl.mapPick(...((pl.panel.gal && pl.panel.gal.center) || [106, 96]), 'pad');
      if (cnav('menu.up')) panelKey('ArrowUp');
      if (cnav('menu.down')) panelKey('ArrowDown');
      if (ctap('map.jump')) { pl.panel = null; pl.command('jump'); return; }
      if (ctap('map.back')) pl.panel = null;
      return;
    }
    if (pl.panel) {
      // the menus' bindings, and a flick of the left stick (not on the system map, where the left stick moves the cursor:
      // a flick there stepped the pick along the chart's tree under it, and the cursor jumped after it)
      if (pl.panel.kind === 'map' && pl.panel.wp) { pl.wpPad(); return; }
      if (pl.panel.kind === 'map' && pl.panel.focus && pl.panel.focus.kind !== 'port' && ctap('menu.waypoint')) pl.startWpHold('pad');
      const flick = pl.panel.kind === 'map' ? null : pad.flick;
      const n = cnav('menu.up') ? 'ArrowUp' : cnav('menu.down') ? 'ArrowDown' : cnav('menu.left') ? 'ArrowLeft' : cnav('menu.right') ? 'ArrowRight' : flick ? { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' }[flick] : null;
      if (n) pl.onKey(n);
      if (ctap('menu.choose')) pl.onKey('Enter');
      if (ctap('menu.back')) pl.onKey('Escape');
      if (pl.panel && pl.panel.kind === 'map' && (pl.panel.focus ? pl.panel.focus.kind !== 'port' : pl.mapView() === '3d') && ctap('map.view')) panelKey('z'); // (the habitable zone band, on or off)
      if (ctap('menu.tabNext')) pl.onKey('e');
      if (ctap('menu.tabPrev')) pl.onKey('q');
      if (ctap('menu.bookmark') && pl.panel && (pl.panel.kind === 'map' || (pl.panel.kind === 'nav' && !(pl.panel.tab > 0)))) panelKey('bookmark');
      if (ctap('menu.bookmark') && pl.panel && pl.panel.kind === 'services' && TABS[pl.panel.tab] === 'MARKET' && pl.panel.focus === 'list') panelKey('sell');
      return;
    }
    // the docked menu up: the D-pad steps through it (alone: with B, X or Y held it's the ship's combo) and the menu's
    // choose button does the pick, on its release if nothing was made a combo with it (A with the D-pad still cycles the
    // targets); the ship's own functions on those buttons alone (the D-pad's power, target ahead) give way to it meanwhile
    if (c === pl.session.ship && pl.dockLive()) {
      const nav = [['menu.up', 'up'], ['menu.down', 'down'], ['menu.left', 'left'], ['menu.right', 'right']];
      const lone = (id) => [controls.bind[id], controls.bind2[id]].filter((b) => b && !(b.mods && b.mods.length) && b.mod == null).map((b) => b.b);
      const navB = new Set(nav.flatMap(([id]) => lone(id))), chooseB = lone('menu.choose'), mine = new Set([...navB, ...chooseB]);
      for (const [id, cmd] of CMDS.ship) {
        if (lone(id).some((b) => mine.has(b))) continue;
        if (ctap(id)) { pl.command(cmd); if (!pl.session || pl.flying !== 'ship' || !pl.dockLive()) return; }
      }
      if ([...pad.held].every((b) => navB.has(b))) for (const [id, kk] of nav) if (cnav(id)) pl.dockKey(kk);
      if (chooseB.some((b) => pad.released.has(b) && !pad.usedAsMod.has(b) && performance.now() - (pad.pressedAt[b] ?? 0) < WHEEL_S * 1000)) pl.dockKey('choose');
      return;
    }
    // each function through its binding (a button or a combo): the command it stands for
    const map = CMDS[placeOf(c)];
    for (const [id, cmd] of map) if (ctap(id)) { pl.command(cmd); if (!pl.session || pl.flying === 'pause') return; }
    if (c.kind === 'suit') { if (ctap('suit.jump')) pending.hop = true; if (ctap('suit.run')) c.sprint = !c.sprint; }
  }
  return { panelKey, padButtons };
}
