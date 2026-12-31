// The pilot's panels as drawn (split out of src/ui/pilot.js; the drawing routines are src/flight/panels.js): a panel placed on the UI layer (onPanel),
// the panel up drawn (drawPanel, drawPanelIn), the pointer's hover and click on the menus and panels, and the data of the cockpit's panels: the left
// (navigation, transactions, contacts, the target), the right (the ship's status, modules, inventory, functions), the comms, the role panel and the
// fire groups.
// Made by panelsOps(pl) (no behavior of its own beyond the code moved here): pl is the pilot's shared object (src/ui/pilot.js), whose getters and setters
// reach the pilot's live state and functions; every name read through it is listed in docs/engine/pilot-split.md.
import { airTicksMode, AIR_TICK_NAMES } from '../../flight/air-ticks.js';
import { v3 } from '../../flight/world3d.js';
import { aerostatById } from '../../flight/aerostat.js';
import { baseNear } from '../../flight/craft.js';
import { TILES as DOCK_TILES } from '../../flight/dockmenu.js';
import { systemName, neighbors } from '../../space/galaxy.js';
import { CROSS, crossHud } from '../../flight/gravity-cross.js';
import { KM_PER_LY } from '../../flight/continuum.js';
import { SEARCH_KEYS, SEARCH_LY } from '../../space/search.js';
import { drawSystemMap, drawWorldFocus, drawPortFocus, drawOrrery, drawOrrery3d, drawMapCursor, portIn } from '../../flight/sysmap.js';
import { applyTolerances } from '../../flight/tolerances.js';
import { sizeOf as sysSizeOf, popScaleOf } from '../../flight/galview.js';
import { pad } from '../gamepad.js';
import { controls, controlsInput, labelOf } from '../controls.js';
import * as UI from '../../render/ui.js';
import { menuHover, menuAt } from '../mainmenu.js';
import { FG_LETTERS, FG_MAX, FG_TRIGGER, menuRows, menuKey } from '../../flight/firegroups.js';
import { deployWhy, BEETLE_PRICE } from '../../flight/rover-parked.js';
import { racingOffered } from '../../flight/racinghub.js';
import { ROVER_UTILITIES } from '../../flight/rover-cab.js';
import { latLonOf } from '../../flight/geo.js';
import { marksOn, markText, fmtGround, greatCircle } from '../../flight/waypoint.js';
import { wpPanelDraw } from '../../flight/wppanel.js';
import { fmtDist } from '../../flight/hud.js';
import { subView } from '../../flight/subsys.js';
import { TURRET_MODE_NAMES } from '../../flight/weapons.js';
import { rebuyOf, activeShip, shipName } from '../../flight/shiptypes.js';
import { BEETLE_KITS, BEETLE_NAME, kitOf as beetleKit, roofOf } from '../../flight/beetle.js';
import { CREW_ROLES, BERTHS } from '../../flight/crew.js';
import { PRICES, rankOf } from '../../flight/career.js';
import { drawServices, drawGalaxy, drawLeft, drawRight, drawFireGroups, LEFT_TABS, RIGHT_TABS, drawFss, drawComms, drawRole, ROLE_TABS, recordHits, hitAt as hitUnder } from '../../flight/panels.js';
import { shipModules, powerUse } from '../../flight/shipsys.js';
import { rect, text, textWidth } from '../../render/gfx.js';
import { gameLog } from '../../flight/msglog.js';
import { lineColor } from '../../flight/msgpanel.js';
import { isBookmarked, bookmarkList, bookmarkedSystems, bookmarksIn } from '../../flight/bookmarks.js';
import { gfx } from '../../render/graphics.js'; // (the navigation grid's row on the FUNCTIONS tab)
import { RECALL_M } from './consts.js';

export function panelsOps(pl) {
  const { canvas, sound, profile } = pl; // (the pilot's own objects, fixed for its life)
  /**
   * A panel (laid out for 320×180) on the UI layer: centered in it, the world dimmed round it if it's one that fills
   * the screen. Returns what the panel's drawing returns (its boxes, for a pointer).
   */
  function onPanel(ctx, fn, dim = 0.6) {
    if (UI.PX || UI.PY) { if (dim) rect(ctx, [0, 0, 0], 0, 0, UI.UW, UI.UH, dim); ctx.save(); ctx.translate(UI.PX, UI.PY); }
    try { return fn(); } finally { if (UI.PX || UI.PY) ctx.restore(); }
  }
  /** The maps fill the whole UI layer whatever its size (a smaller UI shows more of them, not a smaller window). */
  const fullMap = () => pl.panel && (pl.panel.kind === 'galaxy' || pl.panel.kind === 'map');
  function drawPanel(ctx) {
    if (!pl.panel) return;
    // (each panel records its tabs and rows as it draws, for the mouse)
    const hits = []; recordHits(hits);
    try {
      if (fullMap()) {
        const r = drawPanelIn(ctx, { w: UI.UW, h: UI.UH });
        // (what's said while a map's open (a hold refused, a tap that wants a hold): over the map, above its hint line,
        // since the HUD that shows it elsewhere isn't drawn under a map)
        if (pl.toast && pl.now() < pl.toast.until) {
          const s = String(pl.toast.text).toUpperCase().slice(0, 60), w = textWidth(s) + 8, x = Math.round((UI.UW - 108 - w) / 2), y = UI.UH - 24;
          rect(ctx, [4, 8, 10], x, y, w, 11, 0.9); rect(ctx, [190, 150, 70], x, y, w, 1, 0.8);
          text(ctx, s, x + 4, y + 3, [235, 190, 100]);
        }
        return r;
      }
      // the cockpit's side panels sit over the flight; the rest fill the screen
      return onPanel(ctx, () => { const r = drawPanelIn(ctx); hoverMark(ctx, hits); return r; }, 0); // (each panel that fills the screen draws its own backdrop, out to the layer's edges)
    } finally { recordHits(null); if (pl.panel) pl.panel.hits = hits; }
  }
  // ── the mouse over the menus: what it's over lights up, and a click on it does it, with a click to hear ──
  const pointerFree = () => document.pointerLockElement !== canvas;
  const hoverOf = (hits, off) => (pl.mouseUi && pointerFree() && pl.now() - pl.mouseUi.t < 30 ? hitUnder(hits, pl.mouseUi.x - off[0], pl.mouseUi.y - off[1]) : null);
  /** A tab or a menu item under the pointer, outlined (a row under it is picked instead). */
  function hoverMark(ctx, hits) {
    const h = hoverOf(hits, [UI.PX, UI.PY]);
    if (!h || h.kind === 'row') return;
    const c = [150, 240, 190];
    const x = h.x - 1, y = h.y - 1, w = h.w + 2, hh = h.h + 2;
    rect(ctx, c, x, y, w, 1, 0.8); rect(ctx, c, x, y + hh - 1, w, 1, 0.8); rect(ctx, c, x, y, 1, hh, 0.8); rect(ctx, c, x + w - 1, y, 1, hh, 0.8);
  }
  const boxIndex = (boxes, x, y) => boxes.findIndex((b) => x >= b[0] && x < b[0] + b[2] && y >= b[1] && y < b[1] + b[3]);
  /** The pointer moved over a menu (q: UI.pointerUi): the row under it becomes the pick. */
  function hoverAt(q) {
    if (pl.flying === 'menu') { menuHover(pl.mm, menuAt(pl.mm, q.x / UI.UK, q.y / UI.UK)); return; } // (the menu's on the picture: UI units to its pixels)
    if (pl.flying === 'pause') { const i = boxIndex(pl.pauseBoxes, q.px, q.py); if (i >= 0) pl.pauseSel = i; return; }
    if (pl.flying === 'optmenu') { const i = boxIndex(pl.optBoxes, q.px, q.py); if (i >= 0) pl.om.sel = i; return; }
    if (pl.flying === 'audio') { const i = boxIndex(pl.audioBoxes, q.px, q.py); if (i >= 0) pl.audSel = i; return; }
    if (pl.flying === 'options') { const i = boxIndex(pl.optionBoxes, q.px, q.py); if (i >= 0) pl.optSel = i; return; }
    if (pl.flying === 'graphics') { const i = boxIndex(pl.gfxBoxes, q.px, q.py); if (i >= 0) pl.gfxSel = i; return; }
    if (pl.flying === 'controls') { if (pl.ctlUi.wait) return; const h = hitUnder((pl.ctlUi.hits || []).filter((x) => x.kind === 'cell'), q.px, q.py) || hitUnder(pl.ctlUi.hits, q.px, q.py); if (h) { if (pl.ctlUi.sel !== h.i) pl.ctlUi.confirm = null; pl.ctlUi.sel = h.i; if (h.c != null) pl.ctlUi.col = h.c; } return; }
    // the docked menu (drawn on the layer itself, not in a panel's window)
    if (!pl.panel && pl.flying === 'ship' && pl.dockLive()) { const i = boxIndex(pl.dock.boxes, q.x, q.y); if (i >= 0 && i !== pl.dock.sel) { pl.dock.sel = i; if (i < DOCK_TILES.length) pl.dock.col = i; pl.dock.note = null; } return; }
    if (!pl.panel) return;
    if (pl.panel.kind === 'galaxy') {
      // the route settings and the filters down the right
      const g = pl.panel.gal, list = pl.panel.search ? g && g.search && g.search.boxes : pl.panel.rs ? g && g.rs && g.rs.boxes : pl.panel.fp ? g && g.fp && g.fp.boxes : null;
      if (list && q.x >= UI.UW - 106 && !(pl.panel.fp && q.y < 27)) { const b = list.find((o) => q.y >= o.y0 && q.y < o.y1); if (b) { if (pl.panel.search) { pl.panel.search.sel = b.i; pl.panel.search.focus = 'list'; } else if (pl.panel.rs) pl.panel.rsSel = b.i; else pl.panel.fpSel = b.i; } }
      return;
    }
    if (pl.panel.kind === 'racing') return pl.hub.hover(q);
    const h = hitUnder(pl.panel.hits, ...(fullMap() ? [q.x, q.y] : [q.px, q.py]));
    if (pl.panel.act) { if (h && h.kind === 'act') pl.panel.act.sel = h.i; return; } // (a port's menu open: only its items)
    if (!h || h.kind !== 'row') return;
    if (pl.panel.sel !== h.i || (pl.panel.kind === 'services' && pl.panel.focus !== 'list')) { pl.panel.sel = h.i; pl.panel.confirm = null; if (pl.panel.kind === 'services') pl.panel.focus = 'list'; }
  }
  /** A click on a menu (q: UI.pointerUi): a tab or a menu item opens, a row does what Enter does. True if it hit something. */
  function clickAt(q) {
    if (pl.flying === 'controls') {
      const h = hitUnder((pl.ctlUi.hits || []).filter((x) => x.kind === 'cell'), q.px, q.py) || hitUnder(pl.ctlUi.hits, q.px, q.py);
      if (!h || pl.ctlUi.wait) return false;
      sound.play('ui');
      if (h.back) { pl.flying = pl.backTo(); return true; } // (the BACK row: one click)
      if (pl.ctlUi.sel === h.i && (h.c == null || pl.ctlUi.col === h.c)) controlsInput(pl.ctlUi, pl.now(), 'Enter');
      else { pl.ctlUi.sel = h.i; if (h.c != null) pl.ctlUi.col = h.c; }
      return true;
    }
    if (!pl.panel || pl.panel.kind === 'galaxy' || pl.panel.kind === 'map') return false;
    if (pl.panel.kind === 'racing') return pl.hub.click(q);
    const h = hitUnder(pl.panel.hits, q.px, q.py);
    if (pl.panel.act && (!h || h.kind !== 'act')) { pl.panel.act = null; if (!h) return true; } // (a click off a port's menu closes it)
    if (!h) return false;
    sound.play('ui');
    if (h.kind === 'act') { pl.panel.act.sel = h.i; pl.panelKey('Enter'); return true; }
    if (h.kind === 'fgprev' || h.kind === 'fgnext') stepFireGroup(h.kind === 'fgprev' ? -1 : 1);
    else if (h.kind === 'fgback') { pl.panel.fg = false; pl.panel.sel = 0; pl.panel.top = 0; }
    else if (h.kind === 'row' && pl.panel.kind === 'ship' && pl.panel.fg) { pl.panel.sel = h.i; fireGroupKey('Enter'); } // (a click on a row of the fire groups menu changes it at once)
    else if (h.kind === 'tab') { if (pl.panel.tab !== h.i) { pl.panel.tab = h.i; pl.panel.sel = 0; pl.panel.top = 0; pl.panel.confirm = null; } }
    else if (h.kind === 'menu') { if (pl.panel.tab !== h.i) { pl.panel.tab = h.i; pl.panel.sel = 0; pl.panel.top = 0; pl.panel.confirm = null; } pl.panel.focus = 'menu'; }
    else if (h.kind === 'row') {
      if (pl.panel.sel === h.i && (pl.panel.kind !== 'services' || pl.panel.focus === 'list')) pl.panelKey('Enter');
      else { pl.panel.sel = h.i; pl.panel.confirm = null; if (pl.panel.kind === 'services') pl.panel.focus = 'list'; }
    }
    return true;
  }
  function drawPanelIn(ctx, size = null) {
    if (!pl.panel) return;
    const from = pl.W(pl.session[pl.flying] || pl.session.ship).p;
    if (pl.panel.kind === 'nav') {
      const L = leftData(from), t = pl.panel.tab || 0;
      // each tab's own list, for selection: the navigation entries, the transactions, the contacts
      pl.panel.entries = t === 0 ? L.nav : t === 1 ? L.missions : t === 2 ? L.contacts : [];
      pl.panel.hint = L.hint;
      drawLeft(ctx, L, pl.panel);
    } else if (pl.panel.kind === 'ship' && pl.panel.fg) {
      const F = fireGroupData();
      pl.panel.rows = F.rows;
      drawFireGroups(ctx, F, pl.panel);
    } else if (pl.panel.kind === 'ship') {
      const R = rightData(), t = pl.panel.tab || 0;
      pl.panel.rows = t === 1 ? R.mods : t === 2 ? R.cargo : t === 3 ? R.funcs : [];
      drawRight(ctx, R, pl.panel);
    } else if (pl.panel.kind === 'comms') {
      const C = commsData();
      pl.panel.n = pl.panel.tab === 1 ? C.msgs.length : C.log.length;
      drawComms(ctx, C, pl.panel);
    } else if (pl.panel.kind === 'role') {
      const R = roleData(), t = pl.panel.tab || 0;
      pl.panel.rows = t === 0 ? R.helm : t === 1 ? R.crew : R.vehicles;
      drawRole(ctx, R, pl.panel);
    } else if (pl.panel.kind === 'map') {
      const M = pl.mapData(), L = labelOf;
      M.texSeed = M.scene.texSeed; M.t = pl.session.t;
      // (your target is in this system: another's map has nothing of yours targeted, though its ids may be the same)
      const tgt = M.other ? null : pl.session.target;
      // (a controller: the cursor picks, its brackets the selector; a port's own view has nothing else to pick)
      pl.panel.cursorOn = (pad.connected || pl.lockedView()) && !(pl.panel.focus && pl.panel.focus.kind === 'port'); // (every view but a port's: the selector locked at the middle, with the keys and the mouse too: src/flight/mapsight.js)
      M.hz = profile.mapHz !== false;
      M.grid = profile.mapGrid === true; // (a world's view: its latitude and longitude lines, off unless asked)
      // surface waypoints (src/flight/waypoint.js): a diamond by each world that has one on the chart, the pins and the foot's line on a world's own view
      if (!M.other) {
        M.wpBodies = new Map();
        for (const m of marksOn(pl.wpMarks(), pl.session.systemId)) M.wpBodies.set(m.body, !!M.wpBodies.get(m.body) || pl.session.target === m.id);
        const WB = pl.panel.focus && pl.panel.focus.kind !== 'port' ? pl.session.scene.byId[pl.panel.focus.id] : null;
        if (WB) {
          M.wpMarks = marksOn(pl.wpMarks(), pl.session.systemId, WB.id).map((m) => ({ ...m, active: pl.session.target === m.id }));
          const a = pl.activeWp(), c0 = pl.session[pl.flying] || pl.session.ship;
          if (a && a.body.id === WB.id) {
            const gc = c0 && v3.len(v3.sub(pl.W(c0).p, WB.c)) < WB.R * 3 ? greatCircle(WB.R, latLonOf(WB, pl.W(c0).p), a.m) : null;
            M.wpLine = `${a.m.name} ${markText(a.m, 2)}${gc ? ` · ${fmtGround(gc.d)} ${String(Math.round(gc.bearing) % 360).padStart(3, '0')}` : ''}`.toUpperCase();
          }
        }
      }
      if (!pl.panel.cursorOn && pl.panel.focus) pl.panel.focus.sweep = false;
      if (pl.panel.focus && pl.panel.focus.kind === 'port') {
        M.hint = pad.connected ? `STICKS TURN  ${L('map.zoomOut')}/${L('map.zoomIn')} ZOOM  HOLD ${L('menu.choose')} PLOT  ${L('menu.bookmark')} MARK  ${L('menu.back')} BACK` : 'DRAG OR WASD TURN  WHEEL OR +/- ZOOM  ENTER TARGET  B MARK  ESC BACK';
        pl.panel.things = drawPortFocus(ctx, M, pl.panel, tgt, size);
      } else if (pl.panel.focus) {
        M.cycleKeys = pad.connected ? `${L('menu.tabPrev')}/${L('menu.tabNext')}` : 'Q/E';
        M.zoomKey = pad.connected ? L('map.zoomIn') : 'SPACE';
        M.intoLine = pad.connected ? `${L('map.zoomIn')} ALL THE WAY: INTO IT` : null; // (all the way in, a fresh pull goes in)
        M.hint = pad.connected ? `STICKS MOVE/TURN  ${L('menu.tabPrev')}/${L('menu.tabNext')} STEP  ${L('map.zoomOut')}/${L('map.zoomIn')} ZOOM  ${L('map.view')} GRID  HOLD ${L('menu.choose')} PLOT  HOLD ${L('menu.waypoint')} WAYPOINT  ${L('menu.bookmark')} MARK  ${L('menu.back')} BACK` : 'WASD TURN  Q/E PICK  +/- ZOOM  Z GRID  HOLD G WAYPOINT  ENTER TARGET';
        pl.panel.things = drawWorldFocus(ctx, M, pl.panel, tgt, size);
      } else {
        // the chart, or the orrery (the map's first look): switched with the tabs' keys, the choice kept
        const view = pl.mapView(), sw = pad.connected ? `${L('menu.tabPrev')}/${L('menu.tabNext')}` : 'Q/E';
        M.viewLine = `VIEW: ${view.toUpperCase()} · ${sw} ${pl.MAP_VIEWS[(pl.MAP_VIEWS.indexOf(view) + 1) % pl.MAP_VIEWS.length].toUpperCase()}`;
        M.zoomKey = pad.connected ? L('map.zoomIn') : 'SPACE';
        if (view === '3d') {
          M.hint = pad.connected ? `LEFT STICK MOVE  RIGHT STICK TURN  ${L('map.zoomOut')}/${L('map.zoomIn')} ZOOM (ALL THE WAY: INTO IT)  ${L('map.view')} HAB ZONE  HOLD ${L('menu.choose')} PLOT  ${L('menu.back')} CLOSE` : 'UP/DOWN PICK  DRAG OR SHIFT+ARROWS MOVE  RIGHT-DRAG OR WASD TURN  WHEEL OR +/- ZOOM  SPACE INTO IT  Z HAB ZONE  ENTER TARGET  2 CLOSE';
          pl.panel.items = drawOrrery3d(ctx, M, pl.panel, tgt, size);
        } else if (view === 'orrery') {
          M.hint = pad.connected ? `STICKS MOVE  ${L('map.zoomIn')} ZOOM IN  HOLD ${L('menu.choose')} PLOT  ${L('menu.bookmark')} BOOKMARK  ${L('menu.back')} CLOSE  (LOG SCALE)` : 'UP/DOWN PICK  DRAG MOVE  SPACE ZOOM IN  ENTER TARGET  B BOOKMARK  2 CLOSE  (LOG SCALE)';
          pl.panel.items = drawOrrery(ctx, M, pl.panel, tgt, size);
        } else {
          M.hint = pad.connected ? `STICKS MOVE  ${L('map.zoomIn')} ZOOM IN  HOLD ${L('menu.choose')} PLOT  ${L('menu.bookmark')} BOOKMARK  ${L('menu.back')} CLOSE` : 'ARROWS PICK  DRAG MOVE  SPACE ZOOM IN  ENTER TARGET  B BOOKMARK  2 CLOSE';
          pl.panel.items = drawSystemMap(ctx, M, pl.panel, tgt, size);
        }
      }
      // opened from a bookmark: picked on it
      if (pl.panel.wantId && pl.panel.items) {
        const i = pl.panel.items.findIndex((it) => it.id === pl.panel.wantId);
        if (i >= 0) pl.panel.sel = i;
        else if (portIn(M.scene, pl.panel.wantId)) pl.focusOn({ id: pl.panel.wantId }); // (an aerostat isn't on the chart: its world's view, it picked)
        pl.panel.wantId = null;
      }
      if (pl.panel.cursorOn) pl.mapCursor(ctx, size);
      if (pl.panel.focus && pl.panel.focus.kind !== 'port' && pl.panel.wp) {
        const WB = pl.session.scene.byId[pl.panel.focus.id];
        pl.panel.wpItems = WB ? pl.wpItems(WB) : [];
        pl.panel.wp.sel = Math.max(0, Math.min(pl.panel.wpItems.length - 1, pl.panel.wp.sel));
        wpPanelDraw(ctx, pl.panel.wp, { title: `WAYPOINTS · ${WB ? String(WB.name).toUpperCase() : ''}`, items: pl.panel.wpItems, pad: pad.connected, hint: pad.connected ? `${L('menu.choose')} PICK  ${L('menu.bookmark')} BACKSPACE/CLEAR  ${L('menu.back')} CLOSE` : 'ENTER GO  TAB LIST  DEL CLEAR  ESC CLOSE' }, size);
      }
      else if (pl.panel.mhold) drawMapCursor(ctx, { ...pl.mapHoldAt(), k: 1, hold: pl.panel.mhold }, pl.session.t); // (the keyboard's hold: its ring round the pick)
    }
    else if (pl.panel.kind === 'galaxy') {
      pl.panel.gal = pl.galaxyData();
      pl.panel.gal.realistic = pl.galMapView() === 'realistic';
      pl.panel.gal.names = pl.namesOn(); pl.panel.gal.bubbles = pl.bubblesOn(); applyTolerances(profile);
      if (pl.panel.gal.bubbles) for (let k = 0, st = pl.panel.gal.stars; k < st.length; k++) { const s = st[k]; if (s.inhabited && s.pop == null) s.pop = pl.popOf(s); } // (indexed: a for-of of 12,000 made an iterator result each, docs/engine/cpu-frame2.md)
      pl.panel.gal.sysSize = sysSizeOf(profile.galSysSize); pl.panel.gal.popScale = popScaleOf(profile.galPopScale);
      for (let k = 0, st = pl.panel.gal.stars; k < st.length; k++) { const s = st[k]; if (s.inhabited && s.pop == null) s.pop = pl.popOf(s); } // (the population scales a system's size)
      pl.panel.gal.stemR = pl.stemRadius(); pl.panel.gal.markR = pl.markRadius(); pl.panel.gal.marker = pl.marker();
      pl.panel.gal.t = pl.session.t;
      pl.panel.gal.marks = bookmarkedSystems(profile);
      pl.panel.gal.hold = pl.panel.hold && !pl.panel.hold.done && pl.panel.hold.action !== 'here' ? { // (no PLOTTING ring on where you are: nothing to plot)
        id: pl.panel.hold.id, k: pl.panel.hold.k, action: pl.panel.hold.action } : null;
      {
        const sel = pl.panel.gal.stars[pl.panel.sel], hk = pad.connected ? labelOf('map.choose') : 'ENTER';
        pl.panel.gal.selHint = sel && sel.id !== pl.session.scene.sys.id ? `HOLD ${hk}: ${pl.session.route && pl.session.route.to === sel.id ? 'CLEAR ROUTE' : 'PLOT ROUTE'}` : null;
      }
      pl.panel.gal.clearKey = pad.connected ? labelOf('map.clearRoute') : 'X';
      pl.panel.gal.search = pl.panel.search ? { q: pl.panel.search.q, results: pl.panel.search.results, sel: pl.panel.search.sel, focus: pad.connected ? pl.panel.search.focus : 'list', keys: pad.connected ? SEARCH_KEYS : null, kr: pl.panel.search.kr, kc: pl.panel.search.kc, range: SEARCH_LY, catalog: true,
        hints: pad.connected ? [`D-PAD KEYS  ${labelOf('map.choose')} TYPE, GO`, `${labelOf('map.back')} RUB OUT  ${labelOf('map.search')} CLOSE`] : ['UP/DOWN PICK  ENTER GO', 'BKSP RUB OUT  ESC CLOSE'] } : null;
      pl.panel.gal.fp = pl.panel.fp ? pl.filterPanel() : null;
      pl.panel.gal.rs = pl.panel.rs && !pl.panel.fp ? pl.routePanel() : null;
      pl.panel.gal.bm = pl.panel.bm ? { list: bookmarkList(profile, pl.session.scene.sys.pos), sel: pl.panel.bmSel || 0, hints: pad.connected ? [`${labelOf('map.choose')} GO  ${labelOf('map.bookmark')} TAKE OFF`, `${labelOf('map.back')} CLOSE`] : null } : null;
      const L = labelOf;
      const hints = pad.connected ? [`${L('map.moveX').split(' ')[0]} STICK MOVE  ${L('map.vertical')} UP/DOWN  ${L('map.orbitX').split(' ')[0]} STICK TURN  ${L('map.zoomOut')}/${L('map.zoomIn')} ZOOM  ${L('map.route')}/${L('map.filters')} PANELS  ${L('map.bookmark')} MARK  ${L('map.search')} SEARCH`, `${L('map.choose')} PICK (TAP AGAIN: UNPICK, HOLD: ROUTE)  ${L('map.sysmap')} SYSTEM  ${L('map.bookmarks')} MARKS  ${L('map.view')} VIEW  ${L('map.recenter')} YOU  ${L('map.back')} CLOSE`] : null;
      drawGalaxy(ctx, pl.panel.gal, pl.panel, pl.session.ship.jumpTo, hints, size);
    }
    else if (pl.panel.kind === 'services') { if (!pl.session.at) { pl.panel = null; return; } drawServices(ctx, pl.services(), pl.panel); }
    else if (pl.panel.kind === 'racing') { if (!pl.session.at || !racingOffered(pl.session.scene, pl.portList().find((p) => p.id === pl.session.at))) { pl.panel = null; return; } pl.hub.draw(ctx); }
    else if (pl.panel.kind === 'fss') { if (pl.flying !== 'ship') { pl.panel = null; return; } drawFss(ctx, pl.fssData()); }
  }
  // ───────── the cockpit's panels: the left (navigation, transactions, contacts, target) and the right (the ship's systems) ─────────
  const C_GREEN = [150, 240, 190], C_DIM = [110, 150, 130], C_WHITE = [225, 235, 230], C_RED = [255, 110, 90], C_BLUE = [140, 190, 255];
  const pctS = (v) => `${Math.round(Math.max(0, v) * 100)}%`;
  /** The target's details for the left panel's TARGET tab: lines, and its shield and hull if it's a ship. */
  function targetDetail(id, from) {
    const ti = pl.targetInfo(id), sc = pl.session.scene;
    if (!ti) return null;
    const lines = [[ti.name], [ti.kindLabel, C_WHITE]];
    if (ti.p) lines.push([`distance ${fmtDist(Math.max(0, v3.len(v3.sub(ti.p, from)) - (ti.kind === 'ship' ? 0 : ti.R || 0)))}`]);
    // what the system map would say of it, less what's said already
    const more = sc.byId[id] ? pl.describe({ id, b: sc.byId[id], name: ti.name }) : id === 'station' || ti.kind === 'base' ? pl.describe({ id, name: ti.name, port: true, base: ti.kind === 'base' }) : [];
    for (const l of more.slice(2, -1)) if (!String(ti.kindLabel).toLowerCase().includes(String(l).toLowerCase())) lines.push([l]);
    const f = id.startsWith('f:') && pl.session.fighters.find((x) => x.id === id);
    if (f) { lines.push([f.role === 'pirate' ? 'hostile' : f.role === 'patrol' && pl.wantedHere() ? 'hostile: you are wanted here' : 'not hostile', f.role === 'pirate' || (f.role === 'patrol' && pl.wantedHere()) ? C_RED : C_GREEN]); }
    if (id.startsWith('mission:')) { const m = profile.missions.find((x) => `mission:${x.id}` === id); if (m) lines.push([m.title, C_WHITE], [`${m.reward.toLocaleString('en-US')} cr`]); }
    if (isBookmarked(profile, sc.sys.id, id)) lines.push(['bookmarked']);
    return { lines, ship: f ? { shield: f.shield, hull: f.hull, subs: subView(f, pl.session.target === f.id ? pl.selSub() : null).list } : null };
  }
  const COORD_NEAR_R = 3; // (how far out from a world, in its radii, its waypoint reads over the ground)
  const CONTACT_KM = 30; // how near a ship, a canister or a port is to be among the contacts
  const CONTACT_ACTS = ['Request docking', 'Target'];
  /** From the contacts: ask the port picked for a pad (it must be the one in range), and target it. */
  function dockAt(id) {
    const sc = pl.session.scene, c = pl.session.ship, here = pl.W(c).p;
    pl.setTarget(id);
    if (String(id).startsWith('poi:')) return pl.say(`${(pl.targetInfo(id) || {}).name || 'It'}: no docking facilities, no port to call`, 3); // (a signal is not a port: nothing to request)
    if (id === 'station') {
      const d = sc.station ? v3.len(v3.sub(here, sc.station.c)) : Infinity;
      if (d > 8 && c.fr.kind !== 'station') return pl.say(`Too far to request docking: ${fmtDist(d)} out, come within 8 km`, 3);
    } else if (String(id).startsWith('spire:')) {
      const sp = aerostatById(sc, String(id).slice(6)), d = sp && c.fr.kind === 'spin' && c.fr.id === sp.body.id ? v3.len(v3.sub(c.p, sp.P)) : Infinity;
      if (d > 8) return pl.say(`Too far to request docking: come within 8 km of ${sp ? sp.name : 'it'}`, 3);
    } else {
      const near = baseNear(sc, c);
      if (!near || near.id !== id) return pl.say('Too far to request docking: come down near the settlement', 3);
    }
    pl.command('dock');
  }
  /**
   * The navigation list's neighbor systems (gravity-cross.js): those within CROSS.rangeLy of the system you're in (kept per system), each a
   * gravity cross's target on Enter; in deep space (a cross under way or stopped between the stars) the two systems of the cross, each as far
   * as it is from the ship.
   */
  let crossNear = null;
  function crossEntries() {
    const S = pl.session, J = S.jump && S.jump.kind === 'cross' ? S.jump : null, H = J ? crossHud(S) : null;
    const entry = (id, d) => { const st = id === S.scene.sys.id ? S.scene.sys : (crossNear && crossNear.list.find((x) => x.id === id)) || null; return { id: `sys:${id}`, sysId: id, name: systemName(S.seed, id), kind: 'system', d: d * KM_PER_LY, pos: st ? st.pos : null, cls: st && (st.cls || (st.star && st.star.cls)) }; };
    if (J && J.phase !== 'in' && J.phase !== 'climb') {
      const a = entry(J.leg.targetId, H.leftLy), b = entry(J.leg.otherId, H.goneLy ?? 0);
      return [a, b].map((e) => ({ ...e, pos: e.pos || [0, 0, 0] }));
    }
    if (J) return [];
    if (!crossNear || crossNear.id !== S.scene.sys.id) crossNear = { id: S.scene.sys.id, list: neighbors(S.seed, S.scene.sys.pos, CROSS.rangeLy, pl.data.space) };
    return crossNear.list.map((n) => ({ id: `sys:${n.id}`, sysId: n.id, name: systemName(S.seed, n.id), kind: 'system', d: n.dist * KM_PER_LY, pos: n.pos, cls: n.cls }));
  }
  function leftData(from) {
    const sc = pl.session.scene, bm = new Set(bookmarksIn(profile, sc.sys.id).map((b) => b.id)), L = labelOf;
    const all = pl.navEntries(from), isShip = (e) => /^(npc|sc|f):/.test(e.id), isPort = (e) => e.kind === 'station' || e.kind === 'settlement';
    // navigation: where to travel (the ports among them, to target); what's about you (ships, canisters, creatures in
    // the air, and the ports near enough to deal with) is under contacts
    const nav = all.filter((e) => !isShip(e) && e.kind !== 'cargo' && e.kind !== 'fauna').map((e) => (bm.has(e.id) ? { ...e, bm: true } : e));
    nav.push(...crossEntries()); // (the neighbors within the gravity drive's reach, last: Enter makes one the gravity cross's target)
    const missions = profile.missions.map((m) => ({
      id: `mission:${m.id}`, here: pl.missionHere(m), title: m.title,
      status: !pl.missionHere(m) ? (m.kind === 'delivery' ? `to ${m.dest.sysName}` : 'elsewhere') : m.ready ? 'hand in' : m.stage === 'return' ? 'go back' : m.kind === 'cz' ? `${m.kills}/${m.need}` : 'under way',
      col: m.ready ? C_GREEN : !pl.missionHere(m) ? C_DIM : C_WHITE, reward: m.reward,
      left: m.ready ? `ready: hand it in at ${pl.portName(m.ready)}` : `${Math.max(0, Math.round((m.deadline - sc.mt) / 60))} min left`,
      from: `from ${m.issuer.name}${m.system !== pl.session.systemId ? ` in ${systemName(pl.session.seed, m.system)}` : ''}`, text: m.text,
    }));
    for (const v of profile.bonds || []) missions.push({ title: `Combat bond: ${v.faction}`, status: v.system === pl.session.systemId ? 'claim here' : 'elsewhere', col: [240, 200, 120], reward: v.amount, text: v.system === pl.session.systemId ? 'Redeem it at a port in this system' : `Redeem it at a port in ${systemName(pl.session.seed, v.system)}` });
    for (const v of profile.vouchers || []) missions.push({ title: `Bounty voucher: ${v.name}`, status: v.system === pl.session.systemId ? 'claim here' : 'elsewhere', col: [240, 200, 120], reward: v.amount, text: v.system === pl.session.systemId ? 'Claim it at a port in this system' : `Claim it at a port in ${systemName(pl.session.seed, v.system)}` });
    for (const [sys, w] of Object.entries(profile.wanted || {})) if (w.until > sc.mt) missions.push({ title: `A bounty on you in ${systemName(pl.session.seed, sys)}`, status: 'wanted', col: C_RED, reward: w.fine, left: `lapses in ${Math.round((w.until - sc.mt) / 60)} min`, text: 'Patrols there will come for you, and its ports turn you away' });
    const contacts = all.filter((e) => (isShip(e) || isPort(e) || e.kind === 'cargo' || e.kind === 'fauna' || e.kind === 'waypoint') && e.d < CONTACT_KM).map((e) => {
      if (e.kind === 'waypoint') return { ...e, what: 'waypoint', col: [255, 214, 90] };
      if (isPort(e)) return { ...e, what: e.kind, port: true, col: [150, 220, 255] };
      if (e.kind === 'fauna') return { ...e, what: 'fauna', col: [150, 230, 170] }; // (a creature in the air, within the 3 km the air shows them at)
      if (e.kind === 'cargo') return { ...e, what: 'canister', col: [250, 200, 120] };
      const f = e.id.startsWith('f:') && pl.session.fighters.find((x) => x.id === e.id), n = e.id.startsWith('sc:') ? (pl.session.scShips || []).find((x) => x.id === e.id) : e.id.startsWith('npc:') ? pl.session.traffic.find((x) => x.id === e.id) : null;
      const what = f ? (f.wanted ? `${f.role} wanted` : f.role) : n ? (e.id.startsWith('sc:') ? `${n.role}, gravity drive` : n.cls.role) : e.kind;
      return { ...e, what, col: f && pl.hostileTo(f) ? C_RED : undefined };
    });
    const what = LEFT_TABS[(pl.panel && pl.panel.tab) || 0] === 'CONTACTS' ? 'TARGET, DOCK' : 'TARGET';
    const hint = pad.connected ? `${L('menu.tabPrev')}/${L('menu.tabNext')} TABS  ${L('menu.choose')} ${what}  ${L('menu.back')} CLOSE` : `Q/E TABS  ENTER ${what}  ${(pl.panel.tab || 0) === 0 ? 'SHIFT+B MARK  ' : ''}1 CLOSE`;
    const act = pl.panel && pl.panel.act && contacts.find((e) => e.id === pl.panel.act.id) ? { ...pl.panel.act, items: CONTACT_ACTS } : null;
    if (pl.panel && pl.panel.act && !act) pl.panel.act = null; // (out of range now, or gone)
    return { nav, target: pl.session.target, credits: profile.credits, missions, contacts, contactKm: CONTACT_KM, act, tgt: targetDetail(pl.session.target, from), hint };
  }
  /** The fire groups menu's environment: the groups, the ship's id, what's on each hardpoint, which utilities are fitted. */
  const fgEnv = () => ({ groups: pl.fireGroups(), shipId: profile.shipId, fitted: pl.fittedNow(), kit: pl.fgFitted });
  /** The fire groups menu, as the panel draws it: the group selected, and a row for each hardpoint (number, size, where, weapon, trigger), each utility fitted, and the count of groups. */
  function fireGroupData() {
    const L = labelOf, groupsN = pl.fireGroups().length;
    const rows = menuRows(pl.groupNow(), profile.shipId, pl.fittedNow(), pl.fgFitted, groupsN);
    const hint = pad.connected ? `${L('menu.tabPrev')}/${L('menu.tabNext')} GROUP  D-PAD PICK, CHANGE  ${L('menu.back')} BACK` : 'Q/E GROUP  UP/DOWN PICK  LEFT/RIGHT, ENTER CHANGE  ESC BACK';
    return { letter: FG_LETTERS[pl.session.fireGroup || 0], index: pl.session.fireGroup || 0, count: groupsN, rows, hint };
  }
  /** Another fire group, a step on or back (the bumpers in the fire groups menu; the flight's own button does the same). */
  const stepFireGroup = (d) => pl.command(d < 0 ? 'groupPrev' : 'groupNext');
  /** A key in the fire groups menu (firegroups.js menuKey): up and down pick a row, left, right and Enter change it, the bumpers (Q, E) another group, Escape back. */
  function fireGroupKey(k) {
    if (k === '4') { pl.panel = null; return; }
    if (k === 'tabNext' || k === 'tabPrev') return stepFireGroup(k === 'tabNext' ? 1 : -1);
    const r = menuKey({ sel: pl.panel.sel || 0, fg: pl.session.fireGroup || 0 }, k, fgEnv()), gl = FG_LETTERS[r.st.fg];
    pl.panel.sel = r.st.sel; pl.session.fireGroup = r.st.fg;
    if (r.did === 'back') { pl.panel.fg = false; pl.panel.sel = 0; pl.panel.top = 0; }
    else if (r.did === 'empty') pl.say(`Hardpoint ${r.row.n} is empty: the outfitter sells a weapon for it`, 2);
    else if (r.did === 'set') {
      pl.save(); sound.play('beep', { k: 0.4 });
      const what = r.row.kind === 'hp' ? `hardpoint ${r.row.n} (${r.row.weapon.toLowerCase()})` : `the ${r.row.name.toLowerCase()}`;
      pl.say(`Group ${gl}: ${what} on ${r.value === '-' ? 'neither trigger' : FG_TRIGGER[r.value]}`, 2);
    } else if (r.did === 'count') {
      pl.save(); sound.play('beep', { k: 0.4 });
      pl.say(`${r.value} fire group${r.value > 1 ? 's' : ''}: ${FG_LETTERS.slice(0, r.value).split('').join(', ')}`, 1.8);
    }
  }
  /** The ship's functions, for the right panel's FUNCTIONS tab: [{ id, label, value, on }]. */
  function shipFunctions() {
    const c = pl.session[pl.flying] && pl.session[pl.flying].kind !== 'rover' ? pl.session[pl.flying] : pl.session.ship, ship = c.kind === 'ship';
    const out = [
      { id: 'fa', label: 'Flight assist', value: c.faOff ? 'off' : 'on', on: !c.faOff },
      { id: 'rotcorr', label: 'Rotational correction', value: c.rotCorr === false ? 'off' : 'on', on: c.rotCorr !== false },
      { id: 'gear', label: ship ? 'Landing gear' : 'Skids', value: c.gear ? 'down' : 'up', on: !!c.gear },
      { id: 'autolevel', label: 'Automatic leveling', value: c.autoLevel === false ? 'off' : 'on', on: c.autoLevel !== false },
      { id: 'waterland', label: 'Water landing', value: c.waterLanding ? 'allow' : 'hover', on: !!c.waterLanding },
    ];
    if (ship) out.push({ id: 'hpTriggers', label: 'Triggers deploy hardpoints', value: controls.hpTriggers === false ? 'no: X only' : 'yes', on: controls.hpTriggers !== false });
    if (ship && pl.session.zone) out.push({ id: 'czSide', label: 'Combat zone side', value: pl.session.czSide ? pl.session.zone[pl.session.czSide] : 'none', on: null });
    if (ship) out.push({ id: 'silent', label: 'Silent running', value: c.silent ? 'on' : 'off', on: !!c.silent });
    if (ship && c.mount === 'turret') out.push({ id: 'turretMode', label: 'Turret mode', value: TURRET_MODE_NAMES[pl.session.turretMode || 'target'].toLowerCase(), on: null });
    if (ship) {
      // the fire groups: a menu of its own (each hardpoint on a trigger, or neither); here, left and right step the group, A opens it
      out.push({ id: 'fgMenu', label: 'Fire groups', value: `${FG_LETTERS[pl.session.fireGroup || 0]} (${pl.fireGroups().length} of ${FG_MAX}) >`, on: null });
    }
    out.push({ id: 'lights', label: ship ? 'Ship lights' : 'Lights', value: c.lights ? 'on' : 'off', on: !!c.lights }, { id: 'nv', label: 'Night vision', value: pl.session.nv ? 'on' : 'off', on: !!pl.session.nv });
    if (ship) out.push({ id: 'hatch', label: 'Cargo scoop', value: c.hatch ? 'deployed' : 'retracted', on: !!c.hatch }, { id: 'dockpc', label: 'Docking computer', value: profile.dockComputer !== false ? 'on' : 'off', on: profile.dockComputer !== false });
    out.push(
      { id: 'orbits', label: 'Orbit and well lines', value: pl.showOrbits ? 'shown' : 'hidden', on: pl.showOrbits },
      { id: 'navgrid', label: 'Navigation grid', value: gfx('navGrid') ? 'shown' : 'hidden', on: !!gfx('navGrid') }, // (owner 2026-12-28: off by default, switched here; also the VIDEO screen's NAV GRID)
      ...(ship ? [{ id: 'airticks', label: 'Giant air posts', value: AIR_TICK_NAMES[airTicksMode()], on: airTicksMode() !== 'off' }] : []), // (the fence posts in a giant's air and its height ladder: src/flight/air-ticks.js)
      { id: 'alt', label: 'Left stick', value: pl.session.altFlight ? 'thrust' : 'roll, throttle', on: null },
      { id: 'radarUp', label: 'Scanner range', value: `${Math.round(8 * (pl.session.radarK || 1))} km`, on: null },
      { id: 'view', label: 'View', value: pl.session.views[pl.flying] || 'bridge', on: null },
    );
    return out;
  }
  /** The comms panel: every message heard this flight, with when (the ship's clock) and who; its LOG tab, the message log (every line the HUD's message panel showed, src/flight/msglog.js), each in its severity's color. */
  function commsData() {
    const clock = (mt) => { if (mt == null) return '--:--'; const d = ((mt % 86400) + 86400) % 86400; return `${String(Math.floor(d / 3600)).padStart(2, '0')}:${String(Math.floor((d % 3600) / 60)).padStart(2, '0')}`; };
    const log = pl.session.comms.map((m) => ({ who: m.who === 'you' ? 'you' : m.who, text: m.text, when: clock(m.mt), col: m.who === 'you' ? C_GREEN : C_BLUE }));
    const msgs = gameLog.history().filter((e) => e.src !== 'walk').map((e) => ({ text: e.text, when: clock(e.mt), col: lineColor(e), n: e.n }));
    const L = labelOf;
    return { log, msgs, hint: pad.connected ? `${L('menu.up')}/${L('menu.down')} SCROLL  ${L('menu.tabPrev')}/${L('menu.tabNext')} COMMS, LOG  ${L('menu.back')} CLOSE` : 'UP/DOWN SCROLL  Q/E COMMS, LOG  M CLOSE' };
  }
  /** The role panel: the helm's duties, the crew, the vehicles. */
  function roleData() {
    const c = pl.session.ship, sc = pl.session.scene, down = c.mode === 'docked' || c.mode === 'landed', L = labelOf;
    const st = sc.station, near = (st && v3.len(v3.sub(pl.W(c).p, st.c)) < 8) || c.fr.kind === 'station' || baseNear(sc, c);
    const helm = [
      { id: 'launch', label: c.mode === 'landed' ? 'Lift off' : 'Launch', value: down ? 'ready' : 'flying', on: down ? null : false, off: !down },
      ...(pl.session.apWas ? [{ id: 'dock', label: 'Take over from the computer', value: 'computer flying', on: null }] : []), // (a pad: requested from the contacts)
      { id: 'dockpc', label: 'Docking computer', value: profile.dockComputer !== false ? 'on' : 'off', on: profile.dockComputer !== false },
      { id: 'gear', label: 'Landing gear', value: c.gear ? 'down' : 'up', on: !!c.gear },
      { id: 'hatch', label: 'Cargo scoop', value: c.hatch ? 'deployed' : 'retracted', on: !!c.hatch },
      { id: 'lights', label: 'Ship lights', value: c.lights ? 'on' : 'off', on: !!c.lights },
      // the rover out from here, without walking down to it (and back up its lift)
      ...(pl.survey() || pl.shipType().roverAt ? [{ id: 'roverOut', label: pl.session.rover ? `Recall the ${BEETLE_NAME}` : `Deploy the ${BEETLE_NAME}`, value: pl.session.rover ? 'parked' : deployWhy(profile) ? 'no rover aboard' : !pl.roverBlocked() ? 'ready' : c.mode === 'landed' ? 'no ground' : 'land first', on: null, off: !pl.session.rover && !!(deployWhy(profile) || pl.roverBlocked()) }] : []),
      { id: 'leave', label: down ? 'Leave the seat' : 'Leave the seat (the ship holds)', value: '', on: null },
    ];
    const berths = BERTHS[pl.shipType().id] ?? 0;
    const crew = (profile.crew || []).map((r, i) => ({ name: r.name, role: r.roleName, text: `${r.species ? `${r.species}. ` : ''}${CREW_ROLES[r.role].text}`, where: i < berths ? 'aboard' : 'waiting', share: r.share }));
    const vehicles = [];
    if (pl.survey()) {
      const k = pl.session.skiff, r = pl.session.rover;
      vehicles.push({ name: 'Skiff', out: !!k, where: k ? `out, ${fmtDist(v3.len(v3.sub(pl.W(k).p, pl.W(c).p)))}` : 'in the bay', text: k ? 'Out flying: bring it back under the ship and dock it at the bay.' : 'In the bay below the deck: walk down to it and take it out (the ship in normal space).' });
      vehicles.push(...beetleRows(r, c));
    } else if (pl.shipType().roverAt) {
      const r = pl.session.rover;
      vehicles.push(...beetleRows(r, c));
    }
    const tab = ROLE_TABS[pl.panel.tab || 0];
    const hint = pad.connected ? `${L('menu.tabPrev')}/${L('menu.tabNext')} TABS  ${tab === 'HELM' ? `${L('menu.choose')} DO IT  ` : tab === 'VEHICLES' ? `${L('menu.choose')} OUT, BACK  D-PAD SWAP  ` : ''}${L('menu.back')} CLOSE` : `Q/E TABS  ${tab === 'HELM' ? 'ENTER DO IT  ' : tab === 'VEHICLES' ? 'ENTER OUT, BACK  L/R SWAP  ' : ''}SHIFT+C CLOSE`;
    return { helm, crew, berths, vehicles, hint };
  }
  /** The Beetle's rows on the role panel: the rover itself (Enter: out, or back), its rear kit and its roof kit (left, right or Enter: swap, while it's up its lift). */
  function beetleRows(r, c) {
    const landed = !pl.roverBlocked(), K = BEETLE_KITS[beetleKit(c.roverKit)]; // (down on dry ground: where it can go out)
    return [
      { id: 'roverOut', name: BEETLE_NAME, out: !!r, where: r ? `parked on ${(pl.session.scene.byId[r.fr.id] || {}).name || 'a world'}, ${fmtDist(v3.len(v3.sub(pl.W(r).p, pl.W(c).p)))}` : deployWhy(profile) ? 'none aboard' : landed ? 'ready: enter' : 'on its lift', text: r ? `Left where you parked it (marked on the map as "Beetle (parked)"). Enter recalls it, with the ship landed within ${RECALL_M} m of it: it drives itself home and up its lift. Jump out of the system and it is left behind.` : deployWhy(profile) ? `${deployWhy(profile)} (the SERVICES list has a ROVER entry, ${BEETLE_PRICE.toLocaleString('en-US')} cr).` : landed ? 'On its lift. Enter deploys it: the lift sets it down and you drive it from here.' : `On its lift: ${pl.roverBlocked() || 'land on a world to deploy it'} (from here, or at its lift).` },
      { id: 'roverKit', name: 'Rear kit', out: false, where: K.name, text: `${K.text} ${r ? 'Swapped once the rover is back up its lift.' : 'Left, right or Enter: swap it.'}` },
      { id: 'roverRoof', name: 'Roof kit', out: false, where: ROVER_UTILITIES[roofOf(c.roverUtility)], text: `The lift survey antenna (it points you home, with the lift's distance and bearing) or a roof work light for the dark. ${r ? 'Swapped once the rover is back, or at the lift.' : 'Left, right or Enter: swap it.'}` },
    ];
  }
  function rightData() {
    const c = pl.session.ship, sc = pl.session.scene, mods = shipModules(profile, c, pl.shipType()), P = powerUse(mods, pl.shipType().plant), L = labelOf;
    let fuelRange = 0;
    for (let d = 0; d <= pl.jumpRange(); d += 0.5) if (pl.jumpFuelNow(d) <= c.fuel) fuelRange = d;
    const rk = rankOf(profile.earned), cargo = profile.cargo || [], wanted = pl.wantedHere();
    const status = [
      [[shipName(activeShip(profile)).toUpperCase(), null], ['HULL', pctS(c.hull), c.hull < 0.5 ? C_RED : undefined], ['SHIELDS', c.off && c.off.shield ? 'off' : pctS(c.shield ?? 1), c.off && c.off.shield ? C_RED : C_BLUE], ['FUEL', `${(c.fuel * pl.shipType().tank).toFixed(1)} / ${pl.shipType().tank} t`], ['CARGO', `${cargo.length} / ${pl.cargoMax()} t`],
        ['JUMP RANGE', `${fuelRange.toFixed(1)} / ${pl.jumpRange()} ly`], ['HEAT', pctS(c.heat || 0), (c.heat || 0) > 0.8 ? C_RED : undefined], ['PRESSURE', `${Math.round((c.ratedBar ?? 8) * 10) / 10} bar rated`], ['POWER', `${P.used.toFixed(1)} / ${P.cap} mw`], ['REBUY', `${rebuyOf(pl.shipType(), PRICES.rebuy).toLocaleString('en-US')} cr`],
        ['ASSIST', c.faOff ? 'off' : 'on', c.faOff ? C_RED : C_GREEN], ['PIPS', `${c.pips.map((p) => p / 2).join(' / ')}`]],
      [['PILOT', null], ['CREDITS', profile.credits.toLocaleString('en-US')], ['RANK', rk.name], ['NEXT RANK', rk.next ? `${rk.toNext.toLocaleString('en-US')} cr` : '-'], ['LEGAL HERE', wanted ? 'wanted' : 'clean', wanted ? C_RED : C_GREEN],
        ['NOTORIETY', `${profile.notoriety || 0}`], ['KILLS', `${profile.kills || 0}`], ['MISSIONS', `${profile.done || 0} done`], ['FAILED', `${profile.failed || 0}`], ['JUMPS', `${profile.jumps || 0}`], ['SYSTEM', sc.sys.name]],
    ];
    // in the rover, its own status in the ship's place (the ship's hold and modules are its own, from its helm)
    const r = pl.flying === 'rover' && pl.session.rover;
    if (r) {
      const K = BEETLE_KITS[beetleKit(r.roverKit)], lift = pl.roverLift(r), rp = r.pips || [4, 4, 4];
      status[0] = [[BEETLE_NAME.toUpperCase(), null], ['HULL', pctS(r.hull ?? 1), (r.hull ?? 1) < 0.5 ? C_RED : undefined], ['REAR KIT', K.name.toLowerCase()], ['ROOF KIT', roofOf(r.roverUtility) === 'worklight' ? 'work light' : 'survey antenna'],
        ...(K.item ? [['GATHERED', `${Math.floor((r.samples || 0) + 1e-9)} / ${K.cap}`]] : K.seats ? [['POD', `${(r.crewAlong || []).length} / ${K.seats}`]] : []),
        ['SPEED', `${Math.round(Math.abs(r.speedRover) * 1000)} m/s`], ['DRIVE ASSIST', r.assist === true ? 'on' : 'off', r.assist === true ? C_GREEN : undefined], ['THRUSTERS', pctS(r.jet ?? 1)],
        ['PIPS', `${rp.map((p) => p / 2).join(' / ')}`], ['THE SHIP', `${fmtDist(lift.distance / 1000)} · ${String((Math.round(lift.bearing) + 360) % 360).padStart(3, '0')}`], ['SHIP FUEL', `${(c.fuel * pl.shipType().tank).toFixed(1)} / ${pl.shipType().tank} t`]];
    }
    const held = [...cargo.map((x, i) => ({ ...x, i, ...(x.kind === 'mission' ? { mission: true, name: `${x.name} (mission)` } : {}) })), ...profile.missions.filter((m) => m.kind === 'courier' || m.kind === 'passenger' || (m.kind === 'salvage' && m.stage === 'return')).map((m) => ({ name: m.kind === 'passenger' ? `Passenger: ${m.title.replace(/^Passage: /, '')}` : m.title, mission: true }))];
    const tab = RIGHT_TABS[pl.panel.tab || 0];
    const hint = pad.connected
      ? `${L('menu.tabPrev')}/${L('menu.tabNext')} TABS  ${tab === 'MODULES' ? `${L('menu.choose')} POWER  ` : tab === 'INVENTORY' ? `${L('menu.choose')} JETTISON  ` : tab === 'FUNCTIONS' ? `${L('menu.choose')} SWITCH  ` : ''}${L('menu.back')} CLOSE`
      : `Q/E TABS  ${tab === 'MODULES' ? 'ENTER POWER ON, OFF  ' : tab === 'INVENTORY' ? 'ENTER JETTISON  ' : tab === 'FUNCTIONS' ? 'ENTER SWITCH  ' : ''}4 CLOSE`;
    return { status, mods, power: P, cargo: held, cargoMax: pl.cargoMax(), funcs: shipFunctions(), confirm: pl.panel.confirm != null && pl.now() < (pl.panel.confirmUntil || 0) ? 'Enter again to jettison it' : null, hint };
  }
  /** Jettison a canister from the hold: it drifts out behind the ship, to scoop again if you like. */
  function jettison(i) {
    const c = pl.session.ship, item = (profile.cargo || [])[i];
    if (!item) return;
    profile.cargo.splice(i, 1);
    pl.session.loot.push({ id: `loot:j${Math.round(pl.session.t * 1000)}`, name: item.name, value: item.value, kind: 'cargo', fr: { ...c.fr }, p: v3.add(c.p, v3.mul(c.f, -0.09)), t: pl.session.t });
    pl.comm('you', `Jettisoned: ${item.name}`);
    sound.play('beep', { k: 0.4 });
    pl.save();
  }
  return { onPanel, drawPanel, pointerFree, hoverOf, boxIndex, hoverAt, clickAt, COORD_NEAR_R, CONTACT_ACTS, dockAt, stepFireGroup, fireGroupKey, jettison };
}
