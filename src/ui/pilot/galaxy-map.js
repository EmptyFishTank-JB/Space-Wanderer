// The pilot's galaxy map (split out of src/ui/pilot.js; the drawing is src/flight/panels.js drawGalaxy, the view's math src/flight/galview.js): what it
// shows (the filter panel's pages: mode, display, filters, and the view rows), the stars' records and their lines, the camera's flights, picking a star,
// the search, the holds that plot a route, the map's cursor; the routes (plotting, the preview, the route panel, the jump set, the next hop) and the
// bookmarks.
// Made by galaxyMapOps(pl) (no behavior of its own beyond the code moved here): pl is the pilot's shared object (src/ui/pilot.js), whose getters and setters
// reach the pilot's live state and functions; every name read through it is listed in docs/engine/pilot-split.md.
import { STATION_TYPES, stationTypeOf } from '../../flight/stationtypes.js';
import { jumpDir } from '../../flight/craft.js';
import { neighbors, systemName, starById } from '../../space/galaxy.js';
import { sectorOf } from '../../flight/sectors.js';
import { mavisEntry } from '../../space/authored.js';
import { searchPool, searchSystems, SEARCH_KEYS, SEARCH_LY } from '../../space/search.js';
import { systemProfile, systemPopulation, fmtPopulation } from '../../space/atlas.js';
import { plotRoute, ROUTE_MODES, routeMode, ECON_HOP, laneTree, routeProgress } from '../../space/route.js';
import { drawMapCursor, pickSize, cursorPick, orreryCenter } from '../../flight/sysmap.js';
import { cleanFilter, passes, filterRows, rowState, toggleRow, stepRow, filterSummary, isFiltering, POP_STEPS } from '../../space/mapfilter.js';
import { FILL_ROW, stepFill, fillAt, fillFrac, fillText, applyTolerances } from '../../flight/tolerances.js';
import { cleanMapMode, showOn, setShowKey, mapModeRows, mapModeRowState, chooseModeRow, modeColor, modeHides, modeFiltering, modeAppliesToRoute, modeSummary, modeLabel, VIEW_RADIUS_ROWS } from '../../flight/mapmode.js';
import { inhabited, stationIn, MW1_REGIONS } from '../../space/ports.js';
import { SIZE_ROW, POP_ROW, stepSize, sizeAt, sizeFrac, sizeText, stepPopScale, popScaleAt, popScaleFrac, popScaleText, MAP_FAR_MW, BUDGET, DEFAULT_YAW, DEFAULT_PITCH, mapView as galView, microTier, starAlpha, stemRadiusOf, stepStemRadius, stemRadiusAt, stemRadiusFrac, stemRadiusText, markRadiusOf, stepMarkRadius, markRadiusFrac, markRadiusText, markerOf, nextMarker, MARKERS, starField, labelAlpha, macroAlpha, clampFocus, focusFor, flyPlan, flyAt, farFrom, landmarks, smoothstep, exemptIds, GAL_VIEWS, GLINT, galViewOf, namesOf, bubblesOf, pickAt } from '../../flight/galview.js';
import { pad } from '../gamepad.js';
import { tap as ctap, tapNav as cnav, held as cheld, axis as caxis, labelOf } from '../controls.js';
import * as UI from '../../render/ui.js';
import { fleetOf } from '../../flight/shiptypes.js';
import { economiesOf, tradeSummary } from '../../flight/market.js';
import { chartOf } from '../../flight/explore.js';
import { sysDir } from '../../space/system.js';
import { saveProfile, factionName } from '../../flight/career.js';
import { MAP_PICK_R, ROUTE_ROWS } from '../../flight/panels.js';
import { hex, hypot2, hypot3 } from '../../render/gfx.js';
import { toggleBookmark, bookmarkedSystems } from '../../flight/bookmarks.js';
import { inCrossRange, crossNeed, standardSeconds, legAt, CROSS } from '../../flight/gravity-cross.js';
import { KM_PER_LY } from '../../flight/continuum.js';

export function galaxyMapOps(pl) {
  const { data, storage, sound, profile, keys } = pl; // (the pilot's own objects, fixed for its life)
  // ───────── the galaxy map ─────────
  // what the map shows: the filter panel (Tab, RB), kept with the record (see mapfilter.js)
  const mapFilter = () => (profile.mapFilter = cleanFilter(profile.mapFilter));
  // the map's view (standard, realistic), kept with the record; its row heads the filter panel, V (Y+RB) switches it
  const galMapView = () => galViewOf(profile.galMapView);
  const VIEW_ROW = { id: 'galView', label: 'Realistic view', kind: 'check', group: 'VIEW' };
  // the names of systems (both views) and the factions' territory (the haze round settled systems, and their emblems): two more rows, kept with the record
  // (FACTION TERRITORY keeps the key it had as FACTION BUBBLES, galBubbles: the bubble view itself was removed, docs/DECISIONS.md 2026-12-29)
  const NAMES_ROW = { id: 'galNames', label: 'System names', kind: 'check', group: 'DISPLAY' };
  const BUBBLES_ROW = { id: 'galBubbles', label: 'Faction territory', kind: 'check', group: 'VIEW' };
  const namesOn = () => namesOf(profile.galNames), bubblesOn = () => bubblesOf(profile.galBubbles);
  /** Switch a VIEW check row (names, bubbles) on or off, or to `on`. */
  function viewCheck(row, on) {
    const key = row === NAMES_ROW ? 'galNames' : 'galBubbles', cur = row === NAMES_ROW ? namesOn() : bubblesOn();
    profile[key] = on == null ? !cur : !!on;
    filterChanged();
  }
  /** Set the map's view ('standard' | 'realistic'; none: the other one), and keep it. */
  function setGalMapView(v = GAL_VIEWS[(GAL_VIEWS.indexOf(galMapView()) + 1) % GAL_VIEWS.length]) {
    if (galViewOf(v) === galMapView()) return;
    profile.galMapView = galViewOf(v);
    pl.say(`The map: ${profile.galMapView === 'realistic' ? 'realistic view' : 'standard view'}`, 1.2);
    filterChanged(); // (a beep, and the record saved)
  }
  // how far out from the grid's center systems get a stem and a footprint (ly), and how a settled system is marked: the
  // VIEW group's other two rows, kept with the record
  const stemRadius = () => stemRadiusOf(profile.galStemR);
  const markRadius = () => markRadiusOf(profile.galMarkR);
  const marker = () => markerOf(profile.galMarker);
  const STEM_ROW = VIEW_RADIUS_ROWS.stem;
  // (the settled mark's own radius, a slider like the stems': a value row, so left and right step it and A does nothing; its Off is a stop of the MARK_ROW picker)
  const MARK_ROW = VIEW_RADIUS_ROWS.mark;
  const MARK_R_ROW = VIEW_RADIUS_ROWS.markR;
  const radiusRow = (r) => r === STEM_ROW || r === MARK_R_ROW;
  /** The two view rows' change: dir ±1 steps (the stem radius's stops, the marks), `to` a stem radius's fraction along its track. */
  function viewRowStep(row, dir, to = null) {
    if (row === STEM_ROW) profile.galStemR = to != null ? stemRadiusAt(to) : stepStemRadius(profile.galStemR, dir);
    else if (row === MARK_R_ROW) profile.galMarkR = to != null ? stemRadiusAt(to) : stepMarkRadius(profile.galMarkR, dir);
    else profile.galMarker = nextMarker(profile.galMarker, dir || 1);
    filterChanged();
  }
  // the DISPLAY page's switches: the grid, the names, the figures, the lanes, the route (and the path behind you), what marks systems
  // (kept in profile.galShow, all on until switched off; the names and the lanes are the ones that were kept already: galNames, routeSet().lanes)
  const SHOW_DEFS = [['grid', 'Display grid'], ['galNames', 'System names'], ['regionNames', 'Region names'], ['sectors', 'Sector boundaries'], ['sectorNames', 'Sector names'], ['constellations', 'Constellations'], ['lanes', 'System lanes'], ['navRoute', 'Navigation route'], ['prevRoute', 'Previous route path'], ['missions', 'Mission marker'], ['ships', 'Ship locations'], ['bookmarks', 'Bookmarks']];
  const SHOW_ROWS = SHOW_DEFS.map(([key, label]) => (key === 'galNames' ? NAMES_ROW : { id: `show:${key}`, label, kind: 'check', group: 'DISPLAY', show: key }));
  const showOf = (key) => (key === 'galNames' ? namesOn() : key === 'lanes' ? routeSet().lanes : showOn(profile, key));
  /** Switch a DISPLAY row on or off (`on` null: the other one), and keep it. */
  function setShow(key, on) {
    const to = on == null ? !showOf(key) : !!on;
    if (key === 'galNames') profile.galNames = to;
    else if (key === 'lanes') { const R = routeSet(); R.lanes = to; profile.routeSet = R; pl.panel.galKey = null; pl.panel.lanes = null; }
    else setShowKey(profile, key, to);
    filterChanged();
  }
  const showState = () => Object.fromEntries(SHOW_DEFS.map(([key]) => [key === 'galNames' ? 'names' : key, showOf(key)]));
  // the three pages of the map's filter panel: MAP MODE (its legend, built for the mode), DISPLAY and FILTERS
  const FILTER_ROWS = filterRows({
    cls: Object.fromEntries(Object.entries(data.space.starClasses).map(([k, v]) => [k, v.label || ''])),
    faction: { meridian: factionName('meridian'), lantern: factionName('lantern'), hale: factionName('hale'), cobalt: factionName('cobalt') },
  });
  const DISPLAY_ROWS = [VIEW_ROW, BUBBLES_ROW, SIZE_ROW, POP_ROW, STEM_ROW, MARK_ROW, MARK_R_ROW, FILL_ROW, ...SHOW_ROWS]; // (FILL_ROW: src/flight/tolerances.js; the TERRITORY picker, BUBBLE JOIN and BUBBLE SMOOTHING went with the bubble view)
  const FP_PAGES = [['mode', 'MODE'], ['display', 'DISPLAY'], ['filters', 'FILTERS']];
  const fpPage = () => (FP_PAGES.some((p) => p[0] === pl.panel.fpPage) ? pl.panel.fpPage : 'mode');
  /** The map's mode (which category colors the stars, what it hides, whether it goes to the route): kept with the record. */
  const mapMode = () => (profile.mapMode = cleanMapMode(profile.mapMode));
  /** The rows of the open page (the mode's legend as the mode makes it). */
  const fpRows = () => (fpPage() === 'mode' ? mapModeRows(mapMode()) : fpPage() === 'display' ? DISPLAY_ROWS : FILTER_ROWS);
  const profCache = new Map();
  /** A settled system's profile, worked out once (the same every time). */
  const profOf = (id) => { let p = profCache.get(id); if (!p) { p = systemProfile(pl.session.seed, id, data.space); profCache.set(id, p); if (profCache.size > 20000) profCache.clear(); } return p; };
  const modeCtx = { profileOf: (r) => profOf(r.id), visited: (id) => id === pl.session.systemId || !!(profile.visited && profile.visited[id]) || !!chartOf(profile, id) };
  /** Whether the map's mode or filter hides a star record (the filter panel's, and the mode's own legend). */
  const hiddenOnMap = (F, MM, r) => !passes(F, r, popOf) || (MM.mode !== 'default' && modeHides(MM, r, modeCtx));
  /** What the mode tells the route planner to go round (a star -> true), or null: its hidden systems, or in the default look the filters'. */
  function routeAvoid() {
    const MM = mapMode(), F = mapFilter();
    if (!modeAppliesToRoute(MM)) return null;
    const rec = mwRec;
    if (MM.mode === 'default') return isFiltering(F) ? (s) => !passes(F, rec(s), popOf) : null;
    return modeFiltering(MM) ? (s) => modeHides(MM, rec(s), modeCtx) : null;
  }
  const avoidKey = () => { const MM = mapMode(); return modeAppliesToRoute(MM) ? `${MM.mode}:${(MM.hidden[MM.mode] || []).join(',')}:${MM.mode === 'default' ? JSON.stringify(mapFilter()) : ''}` : ''; };
  /** The map's mode changed: what the route would avoid, the lanes and the picture are worked out again, the record kept. */
  function mapModeChanged() { pl.panel.preview = null; pl.panel.lanes = null; filterChanged(); }
  const popCache = new Map();
  /** Where you are, for the map: its id, name and place, and (for its bubble) its main faction and population. */
  function here0() {
    const sc = pl.session.scene, who = inhabited(pl.session.seed, starById(pl.session.seed, sc.sys.id, data.space) || { id: sc.sys.id, pos: sc.sys.pos });
    const MM = mapMode(), st = starById(pl.session.seed, sc.sys.id, data.space);
    return { id: sc.sys.id, name: sc.sys.name, pos: sc.sys.pos, faction: who ? who.faction : null, pop: who && bubblesOn() ? popOf({ id: sc.sys.id }) : 0, mcolor: st && MM.mode !== 'default' ? modeColor(MM, mwRec(st), modeCtx) : null }; // (mcolor: its dot in the mode's color, as any star's)
  }
  /** Whether the filter lets the system you're in through (its bubble follows the filter, which never hides its star). */
  function hereShown(F) { const st = starById(pl.session.seed, pl.session.scene.sys.id, data.space); return !!st && !hiddenOnMap(F, mapMode(), mwRec(st)); }
  /** A system's population, worked out once (the profile is the same every time). */
  const popOf = (s) => { if (!popCache.has(s.id)) popCache.set(s.id, systemPopulation(pl.session.seed, s.id, data.space)); return popCache.get(s.id); }; // (the population alone: the profile's economy, which reads every settled neighbor's worlds, was most of the map's first frame)
  /** The filter panel's state for drawing: the open page's rows, each one's state, the selection, the stars' colors. */
  function filterPanel() {
    const F = mapFilter(), MM = mapMode(), page = fpPage(), rows = fpRows();
    pl.panel.fpSel = Math.max(0, Math.min(rows.length - 1, pl.panel.fpSel || 0));
    // (the stars' swatches as the view draws them: the realistic view's own light's colors)
    const colors = Object.fromEntries(Object.entries(data.space.starClasses).map(([k, v]) => [k, galMapView() === 'realistic' && GLINT[k] ? GLINT[k].c : hex(v.color || '#ffffff')]));
    const L = labelOf;
    const stateOf = (r) => (page === 'mode' ? mapModeRowState(MM, r) : r === VIEW_ROW ? { on: galMapView() === 'realistic' } : r === BUBBLES_ROW ? { on: bubblesOn() } : r === FILL_ROW ? { text: fillText(profile.galFill), at: fillFrac(profile.galFill) } : r === SIZE_ROW ? { text: sizeText(profile.galSysSize), at: sizeFrac(profile.galSysSize) } : r === POP_ROW ? { text: popScaleText(profile.galPopScale), at: popScaleFrac(profile.galPopScale) } : r === STEM_ROW ? { text: stemRadiusText(profile.galStemR), at: stemRadiusFrac(profile.galStemR) } : r === MARK_R_ROW ? { text: markRadiusText(profile.galMarkR), at: markRadiusFrac(profile.galMarkR) } : r === MARK_ROW ? { text: MARKERS.find((m) => m.id === marker()).label } : r.show || r === NAMES_ROW ? { on: showOf(r.show || 'galNames') } : rowState(F, r));
    return { pages: FP_PAGES.map(([id, name]) => [id, name]), page, rows, states: rows.map(stateOf), sel: pl.panel.fpSel, colors,
      hints: pad.connected ? [`${L('map.choose')} SWITCH  ${L('map.back')} CLOSE`, `${L('map.route')}/${L('map.filters')} PAGES`] : ['ENTER SWITCH  TAB PAGE', 'O MODE  I DISPLAY'] };
  }
  const starInfo = new Map();
  /** A star's details for the map's panel: its name, class, where it is, and its profile (who's there, how many, their factions, its worlds). */
  function starLines(s) {
    const seed = pl.session.seed, cls = data.space.starClasses[s.cls] || {};
    let base = starInfo.get(s.id);
    if (!base) {
      const P = systemProfile(seed, s.id, data.space), b = P.bodies;
      const rest = [];
      if (P.inhabited) {
        const tr = tradeSummary(economiesOf(P));
        rest.push(`${P.allegiance}`, `${P.government} · ${P.security} security`, `Economy: ${P.economy}`, `Population ${fmtPopulation(P.population)}`);
        if (tr.exports.length) rest.push(`Exports: ${tr.exports.join(', ')}`);
        if (tr.imports.length) rest.push(`Imports: ${tr.imports.join(', ')}`);
        rest.push('Factions:');
        for (const m of P.minor.slice(0, 4)) rest.push(` ${m.controlling ? '*' : ''}${m.name} ${m.influence}%${m.state !== 'None' ? ` ${m.state}` : ''}`);
      } else rest.push('Uninhabited');
      rest.push(`${b.planets} planet${b.planets === 1 ? '' : 's'}, ${b.moons} moon${b.moons === 1 ? '' : 's'}${b.belts ? `, ${b.belts} belt${b.belts > 1 ? 's' : ''}` : ''} · ${b.landable} to land on`);
      if (P.station) rest.push(`${P.station.name} (${(STATION_TYPES[stationTypeOf(P.station)] || STATION_TYPES.drum).name.toLowerCase()})`);
      if (P.base) rest.push(`${P.base.name} on ${P.base.world}`);
      rest.push(cls.scoopable ? 'Fuel can be scooped' : 'No fuel to scoop');
      const C = chartOf(profile, s.id);
      if (C) rest.push(`Charted by you: ${C.honk ? 'discovery scan, ' : ''}${Object.values(C.bodies).filter((v) => v >= 1).length} resolved, ${Object.values(C.bodies).filter((v) => v >= 2).length} mapped`);
      base = { name: systemName(seed, s.id), rest, profile: P };
      starInfo.set(s.id, base);
    }
    const coords = `${s.pos.map((v) => v.toFixed(1)).join(', ')} LY`;
    const lines = [base.name, cls.label || s.cls, coords, s.id === pl.session.scene.sys.id ? 'You are here' : s.reach ? `${s.d.toFixed(1)} ly · ${Math.ceil(s.fuel * 100)}% of a tank` : `${s.d.toFixed(1)} ly · out of range`, `Sector: ${sectorOf(s.pos).name}`, ...base.rest]; // (the sector it lies in: src/flight/sectors.js)
    if (pl.session.ship.fuel < s.fuel && s.reach) lines.push('Not enough fuel');
    if (inCrossRange(s.d) && s.id !== pl.session.scene.sys.id) lines.splice(4, 0, `Gravity cross (J): about ${mmss(standardSeconds(s.d))}, ${Math.ceil(crossNeed(s.d, tankK()) * 100)}% of a tank`); // (within the gravity drive's reach: gravity-cross.js)
    return { name: base.name, lines };
  }
  /** Center the map on a star: the camera glides to it, so the crosshair in the middle sits on it. */
  function centerOn(s) {
    const cam = pl.panel.cam;
    if (cam && s) { const keep = pl.panel.stepFrom; mapGo(focusFor(s.pos, s.id === 'real:sol'), null, s.id === 'real:sol'); pl.panel.stepFrom = keep; } // (stepping goes on from where it began)
  }
  /**
   * The Milky Way's map zooming out past 15,000 ly tips the camera to look down on the disk (to about 60° by 90,000 ly),
   * so its arms and bar read; only as it zooms out, so it can be tilted back after.
   */
  function mwTilt(cam) {
    if (!cam.fly && cam.lastDist && cam.dist > cam.lastDist && cam.dist > 15000) { // (not on a flight across the map)
      // (lifted by the floor's rise, and only a camera at the floor: one tilted below it, to look edge on, stays so)
      const floorAt = (d) => DEFAULT_PITCH + 0.5 * smoothstep(15000, 90000, d), f0 = floorAt(cam.lastDist), f1 = floorAt(cam.dist), a = Math.abs(cam.pitch);
      if (a >= f0 - 1e-3 && a < f1) cam.pitch = Math.sign(cam.pitch || 1) * f1;
    }
    cam.lastDist = cam.dist;
  }
  /**
   * The Milky Way's map to a place (a focus): a glide if it's near, a flight out, over and in if it's far; `zoom`, the
   * zoom to arrive at (none: as it is, or 26 ly coming from far out).
   */
  function mapGo(to, zoom = null, sol = false) {
    const cam = pl.panel && pl.panel.cam;
    if (!cam) return;
    cam.dropTo = sol ? 0 : 1; // (the grid 1 ly under the pick, on it at Sol: eased in mapStep; panning leaves it be)
    cam.zTarget = null; pl.panel.stepFrom = null;
    if (farFrom(cam.focus, cam.dist, to)) { cam.goTo = null; cam.distTarget = null; cam.fly = { plan: flyPlan(cam.focus, cam.dist, to, zoom || (cam.dist > 60 ? 26 : cam.dist)), t: 0 }; return; }
    cam.fly = null; cam.goTo = to.slice();
    if (zoom) cam.distTarget = zoom;
  }
  // the Milky Way's map: the galaxy's own stars by the zoom tiers to a budget (src/flight/galview.js), each star's
  // record kept while you're in the same system with the same drive
  let mwField = null, mwRecsKey = '', galStamp = 0, mwRecsCut = false; // (galStamp: galaxyData's frame; mwRecsCut: the records let go during it)
  const galDrawn = []; // (galaxyData's list of the field's drawn stars, filled again each frame: docs/engine/cpu-frame2.md)
  const mwRecs = new Map();
  const MW_MARKS = landmarks(MW1_REGIONS);
  /**
   * A star's record on the map. A class, its station a getter on the prototype: an object literal with a getter of its own (a closure a record) is made by V8 with
   * slow (dictionary) properties, and the map reads and writes a dozen fields of each of its 12,000 records every frame (docs/engine/cpu-frame.md). Every field the
   * map and its drawing give a record later is declared here, in one order, so all records share one fast shape.
   */
  class MwRec {
    constructor(s, seed, d, cls, who) {
      this.id = s.id; this.pos = s.pos; this.cls = s.cls; this.color = hex(cls.color || '#ffffff'); this.d = d; this.fuel = pl.jumpFuelNow(d); this.reach = d <= pl.jumpRange();
      this.inhabited = !!who; this.faction = who && who.faction; this.frontier = !!(who && who.frontier); this.scoop = !!cls.scoopable; this.name = null; this.lines = null; this.raw = s; this.vis = 0;
      this._seed = seed; this._who = who; this._stn = undefined;
      // (set later: galaxyData, panels.js, galmw.js, render/gpu/mapstars.js)
      this.exempt = false; this.isHere = undefined; this.filtered = false; this.onRoute = false; this.hidden = false; this.mcolor = null; this.labelA = 0; this.pop = undefined;
      this.at = null; this.foot = null; this.rpx = 0; this.mark = undefined; this.flag = undefined; this._ds = undefined;
      this._in = 0; // (galaxyData's frame stamp: in this frame's stars)
    }
    /** Whether it has a station: looked for only when something asks. */
    get station() { if (this._stn === undefined) this._stn = this._who ? !!stationIn(this._seed, this.id, data.space) : false; return this._stn; }
  }
  /** A star as the Milky Way's map has it: as the map's records are, its station looked for only when something asks. */
  function mwRec(s) {
    let r = mwRecs.get(s.id);
    if (r) return r;
    const seed = pl.session.seed, here = pl.session.scene.sys.pos;
    const d = hypot3(s.pos[0] - here[0], s.pos[1] - here[1], s.pos[2] - here[2]), cls = data.space.starClasses[s.cls] || {}, who = inhabited(seed, s);
    r = new MwRec(s, seed, d, cls, who);
    if (mwRecs.size > 20000) { mwRecs.clear(); mwRecsCut = true; }
    mwRecs.set(s.id, r);
    return r;
  }
  /**
   * What the map's panels add to its data: the filter's and the mode's summary, the mode's name, the DISPLAY switches, and the
   * systems to mark: where the active missions go, where your ships are kept (docked or stored).
   */
  function mapExtras(F, MM) {
    const show = showState(), missionMarks = [], shipMarks = [];
    const put = (list, id, extra = {}) => { if (id && !list.some((m) => m.sys === id)) { let pos = null; try { pos = sysPos(id); } catch { pos = null; } if (pos) list.push({ sys: id, pos, ...extra }); } };
    if (show.missions) for (const m of profile.missions || []) put(missionMarks, m.kind === 'delivery' ? m.dest && m.dest.system : m.system);
    if (show.ships) for (const r of fleetOf(profile)) put(shipMarks, r.id === profile.shipId ? (pl.session.at ? pl.session.systemId : null) : r.at && !r.at.arrives ? r.at.system : null);
    return { filter: [filterSummary(F), modeSummary(MM)].filter(Boolean).join(', '), modeLabel: MM.mode === 'default' ? '' : modeLabel(MM.mode), show, missionMarks, shipMarks };
  }
  /**
   * The Milky Way's galaxy map, each frame: the camera's view; the stars of the zoom's tier, chosen to the budget and
   * each faded by how far in it it is; Sol, the pick, the jump and the route's stops always (and Sagittarius A*); the
   * names where the spec writes them; the lanes from where you are; the landmarks.
   */
  const pre = { key: '', i: 0, done: false, list: null, r: 0, recs: false, lanes: false };
  /** The key the stars' records are kept under (the system, the ship's type, its reach and its jump's fuel), and the lanes' (galaxyData's own, shared with the prewarm). */
  const recsKey = () => `${pl.session.scene.sys.id}|${pl.shipType().id}|${pl.jumpRange()}|${pl.jumpFuelNow(10).toFixed(5)}`;
  const lanesKey = (F, MM) => `${pl.session.scene.sys.id}:${JSON.stringify(F)}:${MM.mode}:${(MM.hidden[MM.mode] || []).join(',')}:${routeSet().mode}:${routeHop().toFixed(2)}:${Math.round(pl.session.ship.fuel * 100)}`;
  /** The lanes the prewarm made ({ key, list }), taken by the map's first frame if the key still holds. */
  let lanesAhead = null;
  /** The near stars the lanes are worked out among (the 400 nearest, as the old map's lanes take: within 30 ly round Sol, farther where the stars are sparse), their records and what the filter hides. */
  function laneStars(seed, here, F, MM) {
    let ring = neighbors(seed, here, 30, data.space);
    if (ring.length < 400) ring = neighbors(seed, here, 60, data.space);
    const near = ring.filter((s) => s.id !== pl.session.scene.sys.id).slice(0, 400).map(mwRec);
    for (const s of near) s.hidden = hiddenOnMap(F, MM, s);
    return near;
  }
  /**
   * The map's first frame made ready while it is shut (docs/engine/arrival-hitch.md): its star field brought up to the view it opens on (round where you are, or during a
   * jump's tunnel round where you are going), the cubes made `ms` a frame (galview.js starField's own budget), then the populations of the settled stars it chose worked
   * out a slice a frame (popOf, kept). Opened, the map finds them made: its first frames were up to a second of this on the processor. Called each step (pilot.js).
   */
  function mapPrewarm(ms = 0.8) {
    const S = pl.session;
    if (!S || !S.scene || (pl.panel && pl.panel.kind === 'galaxy')) return;
    const J = S.jump && S.jump.kind !== 'cross' && S.jump.to ? S.jump : null, seed = S.seed;
    const sys = J ? { id: J.toSystemId, pos: J.to } : S.scene.sys, key = `${seed}|${sys.id}`;
    if (pre.key !== key) { pre.key = key; pre.i = 0; pre.done = false; pre.list = null; pre.r = 0; pre.recs = false; pre.lanes = false; lanesAhead = null; }
    if (pre.done) { if (!J) recsAhead(ms); return; }
    const t0 = performance.now(), sol = sys.id === 'real:sol';
    if (!mwField || mwField.seed !== seed) mwField = { seed, f: starField(seed, data.space) };
    const cam = { focus: focusFor(sys.pos, sol), yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH, dist: 26, drop: sol ? 0 : 1, dropTo: sol ? 0 : 1 }; // (galaxyData's opening camera)
    const v = galView(cam, { w: UI.UW, h: UI.UH }), tier = microTier(cam.dist);
    if (!pre.list) {
      mwField.f.update(v, tier, { budget: BUDGET, genMs: ms });
      if (!mwField.f.complete) return;
      pre.list = mwField.f.drawn(); // (the stars it chose, taken once: their populations below, a slice a frame)
    }
    const drawn = pre.list;
    for (; pre.i < drawn.length && performance.now() - t0 < ms; pre.i++) { const st = drawn[pre.i].st; if (st && inhabited(seed, st)) popOf(st); }
    if (pre.i >= drawn.length) pre.done = true;
  }
  /**
   * The map's first frame made lighter still (docs/engine/hitches.md): once the populations are in, the records of the stars the field chose (mwRec: reach, fuel,
   * whether settled), a slice a frame, under the key the map keeps them by, then the jump lanes from here (a few ms, in an idle moment where the browser has one).
   * Only for where you are (in a jump's tunnel the records would be the old system's). The map takes them if nothing they hang on has changed, else makes its own as before.
   */
  function recsAhead(ms) {
    if (typeof pl.shipType !== 'function' || typeof pl.jumpRange !== 'function' || typeof pl.jumpFuelNow !== 'function') return; // (a pilot without a ship's reach: nothing to key the records by)
    const t0 = performance.now(), rk = recsKey();
    if (rk !== mwRecsKey) { mwRecs.clear(); mwRecsKey = rk; pre.r = 0; pre.recs = false; pre.lanes = false; lanesAhead = null; }
    if (pre.lanes) return;
    if (!pre.recs) {
      const drawn = pre.list || [], here = pl.session.scene.sys.id;
      for (; pre.r < drawn.length && performance.now() - t0 < ms; pre.r++) { const st = drawn[pre.r].st; if (st && st.id !== here) mwRec(st); }
      if (pre.r < drawn.length) return;
      pre.recs = true;
    }
    if (pre.lanesAsked || !routeSet().lanes) return;
    pre.lanesAsked = true;
    const make = () => {
      pre.lanesAsked = false;
      const S = pl.session;
      if (!S || !S.scene || (pl.panel && pl.panel.kind === 'galaxy') || recsKey() !== mwRecsKey) return; // (opened meanwhile, or moved on: the map makes them itself)
      const F = mapFilter(), MM = mapMode(), here = S.scene.sys.pos;
      lanesAhead = { key: lanesKey(F, MM), list: jumpLanes(laneStars(S.seed, here, F, MM), here) };
      pre.lanes = true;
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(make, { timeout: 1000 }); else make();
  }
  mapPrewarm.state = pre; // (for the tests: the place it is making ready, how far it got)
  const countShown = (stars) => { let n = 0; for (let k = 0; k < stars.length; k++) { const s = stars[k]; if (!s.isHere && !s.hidden && s.vis > 0.05) n++; } return n; }; // (indexed loops over the stars here: a for-of of 12,000 a frame in a function V8 leaves unoptimized made an iterator result for each: docs/engine/cpu-frame2.md)
  function galaxyData() {
    const sc = pl.session.scene, seed = pl.session.seed, here = sc.sys.pos, sh = pl.session.ship;
    const cam = pl.panel.cam || (pl.panel.cam = { focus: focusFor(here, sc.sys.id === 'real:sol'), yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH, dist: 26, drop: sc.sys.id === 'real:sol' ? 0 : 1, dropTo: sc.sys.id === 'real:sol' ? 0 : 1 });
    const v = galView(cam, { w: UI.UW, h: UI.UH }), tier = microTier(cam.dist), F = mapFilter();
    if (!mwField || mwField.seed !== seed) mwField = { seed, f: starField(seed, data.space) };
    mwField.f.update(v, tier, { budget: BUDGET });
    const drawn = mwField.f.drawn(undefined, galDrawn); // (the chosen, and those just dropped, fading out: none pops; into a kept array)
    const rk = recsKey();
    if (rk !== mwRecsKey) { mwRecs.clear(); mwRecsKey = rk; pl.panel.lanes = null; lanesAhead = null; pre.r = 0; pre.recs = false; pre.lanes = false; }
    const stars = [], stamp = ++galStamp; mwRecsCut = false;
    for (let k = 0; k < drawn.length; k++) { const { st, w } = drawn[k]; if (st.id !== sc.sys.id) { const r = mwRec(st); r.vis = starAlpha(v, tier, r.pos) * tier.k * w; r.exempt = false; r._in = stamp; stars.push(r); } }
    // never culled, always pickable: Sol, the pick, the jump, the route's stops; and Sagittarius A*, a landmark
    // (whether one is among the stars already: its record stamped this frame; looked for in the list only where the records were let go meanwhile, mwRec's cap)
    const have = (id) => { const r = mwRecs.get(id); return r && r._in === stamp ? r : mwRecsCut ? stars.find((x) => x.id === id) : undefined; };
    for (const id of exemptIds({ hereId: sc.sys.id, selId: pl.panel.selId, jumpId: sh.jumpTo && sh.jumpTo.id, route: pl.session.route })) {
      let s = have(id);
      if (!s) {
        let st = null;
        try { st = starById(seed, id, data.space); } catch { st = null; }
        if (!st) continue;
        s = mwRec(st); stars.push(s); s._in = stamp;
      }
      s.vis = 1; s.exempt = true;
    }
    // your own system: among the stars too (last), so it is picked like any other (the sight, a click on its dot or its foot, the keys, the
    // search) and its facts fill the side panel; its dot, stem, foot, cross and name are drawn as yours (panels.js), not again as a star's (galmw.js)
    {
      let st = null;
      try { st = starById(seed, sc.sys.id, data.space); } catch { st = null; }
      const h = mwRec(st || { id: sc.sys.id, pos: sc.sys.pos, cls: sc.sys.cls || (sc.sys.star && sc.sys.star.cls) || 'G' });
      h.vis = 1; h.exempt = true; h.isHere = true; stars.push(h);
    }
    const MM = mapMode();
    // (what a filter or a mode hides is hidden, Sol, the pick and the jump too, stem, name, bubble and emblem with it; only a stop of the plotted route stays drawn, so the route's line isn't broken)
    const stops = new Set(pl.session.route ? pl.session.route.stops.map((x) => x.id) : []);
    for (let k = 0; k < stars.length; k++) { const s = stars[k]; s.filtered = hiddenOnMap(F, MM, s); s.onRoute = stops.has(s.id); s.hidden = s.filtered && !s.onRoute; s.mcolor = MM.mode === 'default' ? null : modeColor(MM, s, modeCtx); }
    let sel = pl.panel.selId ? stars.findIndex((s) => s.id === pl.panel.selId) : -1;
    // (none picked yet: the nearest to you, once the stars round you have come in)
    if (sel < 0 && stars.length > 1 && !pl.panel.selId && !pl.panel.unpicked && mwField.f.complete) { sel = stars.reduce((b, s, i) => (!s.isHere && (stars[b].isHere || s.d < stars[b].d) ? i : b), 0); pl.panel.selId = stars[sel].id; mapGo(focusFor(stars[sel].pos, stars[sel].id === 'real:sol'), null, stars[sel].id === 'real:sol'); } // (the grid glides under it, as under any pick)
    pl.panel.sel = sel;
    // names: where the spec writes them (round the grid's center close in), and always the pick's and the jump's
    for (let k = 0; k < stars.length; k++) {
      const s = stars[k];
      s.labelA = s.vis > 0 ? labelAlpha(cam.dist, s.pos, v.center, v.planeZ) * Math.min(1, s.vis * 1.5) : 0;
      if (s.name === null && (s.labelA > 0.01 || s.exempt || (s.raw.real && galMapView() === 'realistic'))) s.name = systemName(seed, s.id); // (the realistic view names the real stars)
    }
    if (stars[sel] && !stars[sel].lines) Object.assign(stars[sel], starLines({ ...stars[sel].raw, d: stars[sel].d, fuel: stars[sel].fuel, reach: stars[sel].reach }));
    let fuelRange = 0;
    for (let d = 0; d <= pl.jumpRange(); d += 0.5) if (pl.jumpFuelNow(d) <= sh.fuel) fuelRange = d;
    // the jump lanes from where you are, among the stars round you (not the ones in view), faded out as the map zooms out
    let lanes = null;
    const laneA = 1 - smoothstep(150, 400, cam.dist);
    if (routeSet().lanes && laneA > 0) {
      const lk = lanesKey(F, MM);
      if (!pl.panel.lanes && lanesAhead && lanesAhead.key === lk) pl.panel.lanes = lanesAhead; // (made while the map was shut: mapPrewarm)
      if (!pl.panel.lanes || pl.panel.lanes.key !== lk) pl.panel.lanes = { key: lk, list: jumpLanes(laneStars(seed, here, F, MM), here) };
      lanes = pl.panel.lanes.list;
    }
    const pv = sel >= 0 && !pl.panel.fp && !pl.panel.bm ? routePreview(stars[sel]) : null;
    return { here: here0(), hereShown: hereShown(F), ...mapExtras(F, MM), stars, range: pl.jumpRange(), fuelRange, shown: countShown(stars), route: routeView(), lanes, preview: pv && !pv.error ? pv : null,
      mw: { view: v, tier, planeZ: v.planeZ, macro: macroAlpha(cam.dist), stems: 1, stemR: stemRadius(), markR: markRadius(), marker: marker(), laneA, marks: MW_MARKS, loading: !mwField.f.complete } };
  }
  /** The galaxy map's camera, each frame: moved over the plane and up and down, turned round its focus, zoomed; gliding where it's been sent. */
  function mapStep(dt) {
    holdStep();
    const cam = pl.panel.cam;
    if (!cam) return;
    // Elite's keys: WASD over the plane, R and F (or Space and C) up and down, Q and E turn, T and G tilt
    const kk = (n) => !pl.panel.search && keys.has(n); // (typing a search moves nothing)
    const fwdIn = (kk('w') ? 1 : 0) - (kk('s') ? 1 : 0) - (pl.panel.vert ? 0 : caxis('map.moveY'));
    const sideIn = (kk('d') ? 1 : 0) - (kk('a') ? 1 : 0) + caxis('map.moveX');
    const upIn = (kk('r') || kk(' ') ? 1 : 0) - (kk('f') || kk('c') ? 1 : 0) - (pl.panel.vert ? caxis('map.moveY') : 0);
    cam.yaw += ((kk('e') ? 1 : 0) - (kk('q') ? 1 : 0)) * 1.4 * dt;
    cam.pitch = Math.max(-1.45, Math.min(1.45, cam.pitch + ((kk('g') ? 1 : 0) - (kk('t') ? 1 : 0)) * 1.1 * dt));
    const sp = cam.dist * 0.9 * dt, fw = [-Math.sin(cam.yaw), Math.cos(cam.yaw)], rt = [Math.cos(cam.yaw), Math.sin(cam.yaw)];
    if (Math.abs(fwdIn) + Math.abs(sideIn) > 0.05) { cam.goTo = null; pl.panel.stepFrom = null; cam.fly = null; } // moving it yourself ends a glide
    if (Math.abs(upIn) > 0.05) { cam.goTo = null; cam.zTarget = null; cam.fly = null; }
    const spZ = sp * (1 - smoothstep(1000, 3000, cam.dist)); // (the Milky Way's grid lies on the plane out there: up and down would move nothing you see)
    cam.focus = [cam.focus[0] + (fw[0] * fwdIn + rt[0] * sideIn) * sp, cam.focus[1] + (fw[1] * fwdIn + rt[1] * sideIn) * sp, cam.focus[2] + upIn * spZ];
    // a flight to somewhere far (out, over and in), and the focus kept within reach of the core
    if (cam.fly) { cam.fly.t += dt; const q = flyAt(cam.fly.plan, cam.fly.t); cam.focus = q.focus; cam.dist = q.dist; if (q.done) cam.fly = null; }
    cam.focus = clampFocus(cam.focus);
    cam.focus[2] = Math.max(-6000, Math.min(6000, cam.focus[2])); // (never far above or below the disk)
    // gliding: back to you, or the plane down (or up) to the picked star's height
    const k = Math.min(1, dt * 3.5);
    if (cam.goTo) { cam.focus = cam.focus.map((v, i) => v + (cam.goTo[i] - v) * k); if (Math.hypot(...cam.focus.map((v, i) => v - cam.goTo[i])) < 0.05) { cam.focus = cam.goTo.slice(); cam.goTo = null; } } // (ending on it: the star right on the middle)
    else if (cam.zTarget != null) { cam.focus[2] += (cam.zTarget - cam.focus[2]) * k; if (Math.abs(cam.zTarget - cam.focus[2]) < 0.02) cam.zTarget = null; }
    cam.yaw += caxis('map.orbitX') * 1.8 * dt;
    cam.pitch = Math.max(-1.45, Math.min(1.45, cam.pitch + caxis('map.orbitY') * 1.4 * dt));
    const z = Math.max(0, caxis('map.zoomOut')) - Math.max(0, caxis('map.zoomIn'));
    if (z) { cam.dist = Math.max(3, Math.min(MAP_FAR_MW, cam.dist * Math.exp(z * 1.6 * dt))); cam.distTarget = null; cam.fly = null; }
    // sent back to you: zooming to about 10 ly out on the way
    else if (cam.distTarget) { const lr = Math.log(cam.distTarget / cam.dist); cam.dist *= Math.exp(lr * k); if (Math.abs(lr) < 0.01) { cam.dist = cam.distTarget; cam.distTarget = null; } }
    mwTilt(cam);
    if (cam.dropTo != null) cam.drop = (cam.drop ?? cam.dropTo) + (cam.dropTo - (cam.drop ?? cam.dropTo)) * k; // (the grid easing to 1 ly under the pick, or onto Sol)
  }
  /**
   * The star nearest a point on the galaxy map (within MAP_PICK_R, the reach the sight snaps at: A picks what it
   * frames), or null: by where its stem meets the grid, and with `onStars` (the mouse pointing) by its dot too, so a
   * click on a star up (or down) off the grid picks it there.
   */
  function starAt(x, y, onStars = false) {
    return pickAt(pl.panel.gal ? pl.panel.gal.stars : [], x, y, MAP_PICK_R, onStars);
  }
  /**
   * A press on the galaxy map (src: what pressed: 'pad', 'mouse', 'key'): a star picked, or on the one picked, a hold
   * begun. onStars: a click where the pointer is (a star by its dot or its foot); else the sight's, by the stem's foot.
   */
  function mapPick(x, y, src = 'pad', onStars = false) {
    const best = starAt(x, y, onStars);
    if (!best) return pl.say('No star there', 1.2);
    // on the picked star again: a hold plots (or clears) its route, a tap lets it go (your own system as well: held, it says you are there)
    if (pl.panel.selId === best.id) return startHold(best, src);
    pl.panel.selId = best.id;
    pl.panel.stepFrom = null;
    centerOn(best); // the camera glides to the picked star, the crosshair onto it
  }
  /**
   * The galaxy map's search: what's typed, the stars it looks through (those within SEARCH_LY of you, named, and the
   * bookmarked systems), what it found, and the controller's keyboard.
   */
  function openSearch() {
    const here = pl.session.scene.sys.pos, marks = bookmarkedSystems(profile).filter((b) => b.pos).map((b) => ({ id: b.sys, pos: b.pos, name: b.name, mark: true }));
    pl.panel.search = { q: '', sel: 0, focus: 'keys', kr: 0, kc: 0, pool: searchPool(pl.session.seed, here, data.space, SEARCH_LY, marks), results: [] };
    // Mavis 1102 by its own name too, wherever it is
    const cin = mavisEntry(pl.session.seed, data.space);
    if (cin) { const s = pl.panel.search.pool.find((x) => x.id === cin.id); if (s) s.name = cin.name; else pl.panel.search.pool.push({ ...cin, dist: Math.hypot(...cin.pos.map((v, i) => v - here[i])) }); }
    for (const m of marks) { const s = pl.panel.search.pool.find((x) => x.id === m.id); if (s) s.mark = true; }
    pl.panel.fp = false; pl.panel.bm = false; pl.panel.rs = false;
    sound.play('ui');
  }
  /** The search's query changed: look again. */
  function searchFor(q) {
    const S = pl.panel.search;
    S.q = q.slice(0, 22); S.results = searchSystems(S.pool, S.q); S.sel = 0;
  }
  /** Go to what the search found: the map picks it and glides there (zoomed in to stars if it was out past them). */
  function searchPick(r) {
    pl.panel.search = null;
    if (!r) return;
    pl.panel.selId = r.id; pl.panel.unpicked = false; pl.panel.stepFrom = null; pl.panel.preview = null;
    mapGo(focusFor(r.pos, r.id === 'real:sol'), pl.panel.cam && pl.panel.cam.dist > 60 ? 26 : null, r.id === 'real:sol'); // (far: the map flies there)
    sound.play('ui');
    pl.say(`The map: ${r.name}`, 1.2);
  }
  /** A key in the search: typing, Backspace rubbing out (closing it, empty), up and down through what it found, Enter going there. */
  function searchKey(k) {
    const S = pl.panel.search, n = S.results.length;
    if (k === 'Escape' || k === '/') { pl.panel.search = null; return; }
    if (k === 'Backspace') { if (!S.q) pl.panel.search = null; else searchFor(S.q.slice(0, -1)); return; }
    // (typed on the keyboard, the list is what the arrows move in; the controller's keyboard is above it)
    if (k === 'ArrowDown') { if (S.focus === 'keys' && n && pad.connected) { S.focus = 'list'; S.sel = 0; } else { S.focus = 'list'; S.sel = Math.min(Math.max(0, n - 1), S.sel + 1); } return; }
    if (k === 'ArrowUp') { if (S.focus === 'list' && S.sel === 0 && pad.connected) S.focus = 'keys'; else S.sel = Math.max(0, S.sel - 1); return; }
    if (k === 'Enter') return searchPick(S.results[S.focus === 'list' || !pad.connected ? S.sel : 0]);
    if (k.length === 1 && /[a-z0-9 ]/i.test(k)) { searchFor(S.q + k); S.focus = pad.connected ? 'keys' : 'list'; }
  }
  /** The search with a controller: the D-pad over its keyboard and down into what it found, A typing or going, B rubbing out. */
  function searchPad() {
    const S = pl.panel.search, rows = SEARCH_KEYS;
    const d = cnav('menu.up') ? 'up' : cnav('menu.down') ? 'down' : cnav('menu.left') ? 'left' : cnav('menu.right') ? 'right' : null;
    if (S.focus === 'keys') {
      if (d === 'left') S.kc = Math.max(0, S.kc - 1);
      else if (d === 'right') S.kc = Math.min(rows[S.kr].length - 1, S.kc + 1);
      else if (d === 'up') { S.kr = Math.max(0, S.kr - 1); S.kc = Math.min(rows[S.kr].length - 1, S.kc); }
      else if (d === 'down') { if (S.kr < rows.length - 1) { S.kr++; S.kc = Math.min(rows[S.kr].length - 1, S.kc); } else if (S.results.length) { S.focus = 'list'; S.sel = 0; } }
      if (ctap('map.choose')) { const ch = rows[S.kr][S.kc]; if (ch === '<') searchFor(S.q.slice(0, -1)); else searchFor(S.q + ch.toLowerCase()); sound.play('ui', { k: 0.5 }); }
    } else {
      if (d === 'up') { if (S.sel === 0) S.focus = 'keys'; else S.sel--; }
      else if (d === 'down') S.sel = Math.min(S.results.length - 1, S.sel + 1);
      if (ctap('map.choose')) return searchPick(S.results[S.sel]);
    }
    if (ctap('map.back')) { if (S.q) searchFor(S.q.slice(0, -1)); else pl.panel.search = null; }
    if (ctap('map.search')) pl.panel.search = null;
  }
  /** Let go of the picked star (none picked). */
  function unpick() { pl.panel.selId = null; pl.panel.unpicked = true; pl.panel.hold = null; pl.panel.preview = null; sound.play('ui'); }
  /** How long a press is held on the picked star to plot a route to it, or to clear the one there (s); a tap, under TAP_S, unpicks it. */
  const HOLD_S = 1, TAP_S = 0.35;
  /** Begin holding on the picked star: plotting a route to it, or clearing the route that goes there. */
  function startHold(s, src) {
    if (!s) return;
    const action = s.id === pl.session.scene.sys.id ? 'here' : pl.session.route && pl.session.route.to === s.id ? 'clear' : 'plot'; // ('here': no route to where you are; a tap still lets it go)
    pl.panel.hold = { id: s.id, t0: pl.now(), src, action, k: 0, done: false };
  }
  /** The hold, each frame: a tap lets the star go; let go partway and nothing happens; held its second, the route is plotted (or cleared). */
  function holdStep() {
    const h = pl.panel.hold;
    if (!h) return;
    const still = h.src === 'pad' ? cheld('map.choose') : h.src === 'mouse' ? !!pl.panel.mouseHeld : keys.has('Enter');
    if (!still) { const tap = !h.done && pl.now() - h.t0 < TAP_S; pl.panel.hold = null; if (tap) unpick(); return; }
    if (h.done) return;
    h.k = Math.min(1, (pl.now() - h.t0) / HOLD_S);
    if (h.k < 1) return;
    h.done = true;
    const s = pl.panel.gal && pl.panel.gal.stars.find((x) => x.id === h.id);
    if (h.action === 'here') pl.say('You are here: no route to plot', 1.4);
    else if (h.action === 'clear') clearRoute();
    else if (s) { if (!s.lines) Object.assign(s, starLines({ ...s.raw, d: s.d, fuel: s.fuel, reach: s.reach })); setJump(s); sound.play('beep', { k: 0.8 }); }
  }
  /**
   * The system map's plotting, as the galaxy map's: hold the button on the pick and a ring fills round it; held its
   * second, the course is plotted (the pick targeted; in another system, the route there). On what's targeted already,
   * the hold clears it. Let go early, nothing.
   */
  function startMapHold(it) {
    if (!it || (pl.panel.mhold && pl.panel.mhold.id === it.id)) return; // (the key's repeat: the hold's going already)
    if (pl.panel.cursorOn && pl.panel.cur && !pl.panel.cur.lock && !(!pl.panel.focus && pl.panel.follow !== false) && (pl.panel.cur.k < 0.5 || pl.panel.cur.tid == null)) return pl.say('Point the cursor at something first', 1.2); // (in a world's view, on nothing: the pick has only fallen back to the world)
    const other = pl.panel.sysId && pl.panel.sysId !== pl.session.scene.sys.id;
    const src = pad.connected && (cheld('menu.choose') || cheld('map.choose')) ? 'pad' : 'key';
    pl.panel.mhold = { id: it.id, it, other, src, t0: pl.now(), k: 0, action: !other && pl.session.target === it.id ? 'clear' : 'plot' };
  }
  function mapHoldStep() {
    const h = pl.panel && pl.panel.mhold;
    if (!h) return;
    const still = h.src === 'pad' ? cheld('menu.choose') || cheld('map.choose') : keys.has('Enter');
    if (!still) { pl.panel.mhold = null; if (pl.now() - h.t0 < TAP_S) pl.say(`Hold ${pad.connected ? labelOf('menu.choose') : 'Enter'} to ${h.action === 'clear' ? 'clear the course' : 'plot a course'}`, 1.4); return; }
    h.k = Math.min(1, (pl.now() - h.t0) / HOLD_S);
    if (h.k < 1 || h.done) return;
    h.done = true; pl.panel.mhold = null;
    if (h.action === 'clear') { pl.session.target = null; sound.play('beep', { k: 0.5 }); return pl.say('Course cleared', 1.4); }
    sound.play('beep', { k: 0.8 });
    if (h.other) plotToPick(h.it); else pl.setTarget(h.id);
  }
  /** Where the pick is on the map now ({ x, y, s }), for the hold's ring. */
  function mapHoldAt() {
    const h = pl.panel.mhold, list = pl.panel.focus ? pl.panel.things || [] : pl.panel.items || [], it = list.find((x) => x.id === h.id) || (pl.panel.focus && list[0]);
    return it && it.at ? { x: it.at[0], y: it.at[1], s: pickSize(it, UI.UH) } : { x: -99, y: -99, s: 6 };
  }
  /**
   * The cursor, with a controller (drawn over the map, each frame): moved with the left stick, it picks what it's
   * over (the nearest, the smallest first where things crowd), drifting onto it when the stick's let go, and morphs
   * from its ring into the pick's brackets; a pick stepped to by the D-pad or the bumpers brings it there. In a world's
   * view it never picks the world itself by where it is, only what's round it; off everything the pick falls back to
   * the world (its facts in the panel), the cursor staying a ring. There it's carried with its pick as the view follows
   * that (the world turning, the pick gliding to the middle), so it holds on it until the stick moves it off.
   */
  function mapCursor(ctx, size) {
    const t = pl.now(), C = pl.panel.cur || (pl.panel.cur = { x: null, y: null, k: 0, s: 6, t, id: null }), dt = Math.min(0.1, t - C.t);
    C.t = t;
    const F = pl.panel.focus, round = !!F && F.kind !== 'port', view = F ? `focus:${F.id}` : `map:${pl.mapView()}`;
    const W = size ? size.w : 320, H = size ? size.h : 180, MW = W - 108;
    const LV = pl.lockedView(), ctr = orreryCenter(W, H); // (the 3D orrery and a world's view: the cursor is locked at the middle; the sticks, keys and mouse move the view's look-at point instead)
    const list = F ? (pl.panel.things || []).filter((th) => !th.hidden && th.at) : (pl.panel.items || []).filter((it) => it.at);
    const pickId = F ? F.pick : (pl.panel.items || [])[pl.panel.sel || 0] && pl.panel.items[pl.panel.sel || 0].id;
    // (into a world or out, or another view: the cursor starts on the pick; in a world's view, held on it only as a
    // step would hold it, so on the world itself it's a ring in the middle)
    if (C.view !== view) { C.view = view; C.x = null; C.k = 0; C.ox = null; C.lock = null; C.pk = null; if (round) { C.id = pickId; if (pickId != null && pickId !== F.id) C.lock = pickId; } } // (a view opened on a port, round the far side or not: held on it as a step holds)
    const pick = list.find((it) => it.id === pickId), worldId = round && pl.panel.things && pl.panel.things[0] ? pl.panel.things[0].id : null;
    // (on its pick in a world's view, carried along with it as it moves on the screen)
    if (round && pick && C.pk && C.tid === pickId) { C.x += pick.at[0] - C.pk[0]; C.y += pick.at[1] - C.pk[1]; }
    // the pick moved some other way (stepped, or a click): the cursor goes with it
    if (C.x == null || (pick && C.id !== pickId)) { if (pick) { C.x = pick.at[0]; C.y = pick.at[1]; } else if (C.x == null) { C.x = MW / 2; C.y = H / 2; } }
    // (stepped to by the D-pad, the bumpers or a click: the cursor holds on that pick, even one hidden or turning into
    // view, until the stick moves; picking by where it is waits till then)
    if (C.id != null && C.id !== pickId) C.lock = pickId;
    const mx = LV ? 0 : caxis('map.moveX'), my = LV ? 0 : caxis('map.moveY'), moving = LV ? t - (pl.panel.panAt ?? -9) < 0.25 : hypot2(mx, my) > 0.12; // (locked: moving is the view being moved or turned, a moment after)
    if (moving) { if (!LV) { C.x += mx * 150 * dt; C.y += my * 150 * dt; } C.lock = null; C.mt = t; }
    else if (C.lock === pickId && pick) { C.x = pick.at[0]; C.y = pick.at[1]; }
    else if (LV) { C.x = ctr[0]; C.y = ctr[1]; }
    if (LV && moving) { C.x = ctr[0]; C.y = ctr[1]; }
    if (F) F.sweep = round && moving; // (a pick the stick only passes over isn't framed: the view waits till it rests)
    // (a pick it's on gone round the far side as the world turns: held on, as a stepped pick is, till the stick moves)
    if (!moving && round && !pick && C.tid === pickId && pickId !== worldId && (pl.panel.things || []).some((th) => th.id === pickId && th.hidden)) C.lock = pickId;
    C.x = Math.max(4, Math.min(MW - 4, C.x)); C.y = Math.max(18, Math.min(H - 22, C.y));
    // (in a world's view, picked by where it is only while the stick moves it, and a moment after: at rest, what drifts
    // under it (the world turning, a moon going round) isn't picked; it stays on the pick it's carried with)
    const locked = C.lock != null && C.lock === pickId;
    // (the 3D orrery: the camera following a pick leaves the pick; once it's been moved by hand, what's nearest the middle)
    const best = locked ? pick || null : LV && !F ? (pl.panel.follow === false ? cursorPick(list, C.x, C.y) : pick || null) : !round || t - (C.mt ?? -Infinity) < 0.25 ? cursorPick(list, C.x, C.y, round) : pick && C.tid === pickId ? pick : null;
    // (picked where it is: the chart isn't scrolled to it, so nothing moves under the cursor; in a world's view, off
    // everything, the pick falls back to the world, the view left as it is)
    const next = best ? best.id : round && !locked ? worldId : pickId;
    if (next != null && next !== pickId) {
      if (F) { F.pick = next; F.seek = false; if (!best) F.loose = true; } else { pl.panel.sel = pl.panel.items.indexOf(best); pl.panel.follow = false; }
      if (best) sound.play('ui', { k: 0.25 });
    }
    C.id = next ?? pickId;
    if (pl.panel.mhold && (!best || best.id !== pl.panel.mhold.id)) pl.panel.mhold = null; // (moved off what was being held on)
    if (best && !moving && best.kind !== 'world') { const e = 1 - Math.exp(-dt * 10); C.x += (best.at[0] - C.x) * e; C.y += (best.at[1] - C.y) * e; } // (drifting onto it)
    C.k += ((best ? 1 : 0) - C.k) * Math.min(1, dt * 9);
    // (where it's drawn: on what it's on, or on the stick's point off anything, exactly; a change of target (onto a
    // pick, off it, or from one straight to the next) is taken up by an offset that dies away, so it never jumps and
    // never trails the stick; its brackets' size glides too)
    const T = best ? best.at : [C.x, C.y], tid = best ? best.id : null, sT = best ? pickSize(best, H) : C.s || 6, g = 1 - Math.exp(-dt * 16);
    if (C.ox == null) { C.ox = 0; C.oy = 0; } else if (C.tid !== tid) { C.ox += C.tx - T[0]; C.oy += C.ty - T[1]; }
    C.tid = tid; C.tx = T[0]; C.ty = T[1]; C.pk = best ? [best.at[0], best.at[1]] : null;
    C.ox *= 1 - g; C.oy *= 1 - g; C.s += (sT - C.s) * g;
    const x = T[0] + C.ox, y = T[1] + C.oy;
    C.dx = x; C.dy = y; // (where it's drawn: what the zoom goes about)
    const wh = pl.panel.wpHold && !pl.panel.wpHold.done ? pl.panel.wpHold : null; // (the waypoint button held: its ring fills round the reticle)
    const hold = wh ? { k: wh.k, action: wh.action, label: wh.action === 'clear' ? 'CLEARING MARK' : 'MARKING' } : pl.panel.mhold && best && pl.panel.mhold.id === best.id ? pl.panel.mhold : null;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 14, MW, H - 32); ctx.clip();
    drawMapCursor(ctx, { x, y, k: C.k, s: C.s, hold }, pl.session.t);
    ctx.restore();
  }

  const note = (s) => { pl.panel.note = s; pl.panel.noteUntil = pl.now() + 2.5; };
  /** The way routes are plotted, as the route settings have it (economical unless set to fastest), and the lanes shown. */
  const routeSet = () => {
    const o = profile.routeSet || {};
    // maxJump: the fastest route's longest jump (ly), up to the ship's reach on a full tank (none set: that reach)
    return (profile.routeSet = { mode: routeMode(o.mode), lanes: o.lanes !== false, maxJump: typeof o.maxJump === 'number' ? o.maxJump : null });
  };
  /** The longest jump a route plots: the fastest's slider (the ship's reach on a full tank unless it's set shorter); economical, the ship's reach. */
  const routeHop = () => { const R = routeSet(), full = pl.jumpRange(); return R.mode === 'fastest' && R.maxJump ? Math.max(full * 0.25, Math.min(full, R.maxJump)) : full; };
  /** The route from here to a star, plotted as the route settings say. */
  function routeTo(s) {
    const sc = pl.session.scene;
    return plotRoute(pl.session.seed, { id: sc.sys.id, pos: sc.sys.pos, cls: sc.sys.star.cls }, { id: s.id, pos: s.pos, cls: s.cls }, data.space, { range: routeHop(), fuel: pl.session.ship.fuel, jumpFuel: pl.jumpFuelNow, mode: routeSet().mode, avoid: routeAvoid() });
  }
  /**
   * The picked star's route as it would be plotted, for the map to draw thin before it's plotted: worked out once the
   * pick has settled a moment (not for every star stepped past), kept until the pick, the setting or the ship changes.
   */
  function routePreview(s) {
    if (!s || s.id === pl.session.scene.sys.id || (pl.session.route && pl.session.route.to === s.id)) return null;
    const key = `${s.id}:${routeSet().mode}:${routeHop().toFixed(1)}:${pl.session.scene.sys.id}:${pl.shipType().id}:${Math.round(pl.session.ship.fuel * 50)}:${avoidKey()}`;
    const P = pl.panel.preview;
    if (P && P.key === key) return P.r;
    if (!P || P.want !== key) { pl.panel.preview = { want: key, at: pl.now() }; return null; }
    if (pl.now() - P.at < 0.25) return null;
    const r = routeTo(s);
    pl.panel.preview = { key, r: r.error ? { error: r.error } : { stops: r.stops, jumps: r.jumps, ly: r.ly, fuel: r.stops.reduce((a, x) => a + x.fuel, 0), mode: r.mode } };
    return pl.panel.preview.r;
  }
  /**
   * The jump lanes among the map's stars: each pair of neighbors with no star nearer to both (a relative neighborhood
   * graph, sparse and even), no longer than a hop as the route settings would make it (economical: its shorter hops).
   */
  /**
   * The jump lanes, as the route settings would run them, from where you are: fastest, every system within the
   * longest jump allowed (and, that set shorter than the ship's reach, on from those hop by hop while the fuel
   * lasts); economical, short hops on and on as far as the fuel goes.
   */
  function jumpLanes(stars, here) {
    const R = routeSet(), full = pl.jumpRange(), econ = R.mode === 'economical';
    const hop = econ ? full * ECON_HOP : routeHop(), multi = econ || hop < full - 1e-6;
    return laneTree({ id: pl.session.scene.sys.id, pos: here, here: true }, stars.filter((s) => !s.hidden), { hop, fuel: pl.session.ship.fuel, jumpFuel: pl.jumpFuelNow, multi });
  }
  /** The galaxy map's side panel, a step on (dir 1) or back (-1) round none, the route settings, the map mode, the display, the filters. */
  function galPanelStep(dir) {
    const order = [null, 'rs', 'mode', 'display', 'filters'], now = pl.panel.rs ? 'rs' : pl.panel.fp ? fpPage() : null;
    const next = order[(order.indexOf(now) + dir + order.length) % order.length];
    pl.panel.rs = next === 'rs'; pl.panel.fp = next !== null && next !== 'rs'; pl.panel.bm = false;
    if (pl.panel.fp) { pl.panel.fpPage = next; pl.panel.fpSel = 0; }
    sound.play('ui');
  }
  /** Open the filter family at a page (or, if that page is open, close it): Tab steps the pages, O is MAP MODE, I is DISPLAY. */
  function fpOpen(page) {
    if (pl.panel.fp && fpPage() === page) { pl.panel.fp = false; return; }
    pl.panel.fp = true; pl.panel.rs = false; pl.panel.bm = false;
    if (page) { pl.panel.fpPage = page; pl.panel.fpSel = 0; }
  }
  /** Tab (dir 1) or Shift+Tab: closed, opens at the page last used; open, steps to the next page (past the last, closes). */
  function fpTab(dir) {
    if (!pl.panel.fp) return fpOpen(null);
    const i = FP_PAGES.findIndex((p) => p[0] === fpPage()) + dir;
    if (i < 0 || i >= FP_PAGES.length) { pl.panel.fp = false; return; }
    pl.panel.fpPage = FP_PAGES[i][0]; pl.panel.fpSel = 0;
  }
  /**
   * Act on a row of the open page. dir: 0 for Enter or a click, ±1 for the arrows (a check goes off or on, a slider or a
   * picker steps); to: a slider's fraction along its track, where the mouse clicked it.
   */
  function fpAct(row, dir = 0, to = null) {
    const F = mapFilter(), MM = mapMode();
    if (fpPage() === 'mode') { chooseModeRow(MM, row, dir); return mapModeChanged(); }
    if (row === VIEW_ROW) return void setGalMapView(dir === 0 ? undefined : dir > 0 ? 'realistic' : 'standard');
    if (row === NAMES_ROW || row === BUBBLES_ROW) return void viewCheck(row, dir === 0 ? undefined : dir > 0);
    if (row === SIZE_ROW) { profile.galSysSize = to != null ? sizeAt(to) : stepSize(profile.galSysSize, dir || 1); return void filterChanged(); } // (SYSTEM SIZE and POPULATION SCALING: sliders, kept with the record; the map reads them every frame)
    if (row === POP_ROW) { profile.galPopScale = to != null ? popScaleAt(to) : stepPopScale(profile.galPopScale, dir || 1); return void filterChanged(); }
    if (row === FILL_ROW) { // (the pocket fill: a slider, left and right or a click step it; kept with the record, in force at once: the haze's picture is keyed by it)
      profile.galFill = to != null ? fillAt(to) : stepFill(profile.galFill, dir || 1);
      applyTolerances(profile); return void filterChanged();
    }
    if (row.show) return void setShow(row.show, dir === 0 ? undefined : dir > 0);
    if (radiusRow(row) && to != null) return void viewRowStep(row, 0, to);
    if (radiusRow(row) || row === MARK_ROW) return void viewRowStep(row, dir || 1);
    if (row.kind === 'slider' && to != null) { F[row.id] = Math.round(to * (POP_STEPS.length - 1)); stepRow(F, row, 0); }
    else if (dir === 0) toggleRow(F, row);
    else stepRow(F, row, dir);
    pl.panel.preview = null; // (what the filter applied to the route avoids)
    filterChanged();
  }
  /** The route settings, for the galaxy map's panel. */
  function routePanel() {
    const R = routeSet(), sh = pl.session.ship, L = labelOf;
    pl.panel.rsSel = Math.max(0, Math.min(ROUTE_ROWS.length - 1, pl.panel.rsSel || 0));
    let fuelRange = 0;
    for (let d = 0; d <= pl.jumpRange(); d += 0.5) if (pl.jumpFuelNow(d) <= sh.fuel) fuelRange = d;
    const sel = pl.panel.gal && pl.panel.gal.stars[pl.panel.sel];
    return {
      mode: R.mode, lanes: R.lanes, sel: pl.panel.rsSel, modes: ROUTE_MODES, hop: { econ: pl.jumpRange() * ECON_HOP, max: R.mode === 'fastest' ? routeHop() : (R.maxJump ? Math.min(pl.jumpRange(), R.maxJump) : pl.jumpRange()), full: pl.jumpRange() },
      data: [['JUMP RANGE', `${pl.jumpRange().toFixed(1)} LY`], ['FUEL REACH', `${fuelRange.toFixed(1)} LY`], ['FUEL', `${Math.round(sh.fuel * 100)}%`], ['CARGO', `${(profile.cargo || []).length} / ${pl.cargoMax()} T`]],
      preview: sel ? routePreview(sel) : null,
      hints: pad.connected ? [`${L('map.choose')} SET  D-PAD SLIDE`, `${L('map.back')} CLOSE`] : ['ENTER SET  L/R SLIDE', 'N CLOSE'],
    };
  }
  /** Choose a route settings row: the way to plot, or the lanes on and off. Kept with your record. */
  function routeRow(i, step = 0) {
    const R = routeSet(), id = ROUTE_ROWS[i];
    if (id === 'maxJump') {
      // the fastest's longest jump: a light-year a step (from a quarter of the ship's reach up to all of it); Enter: all of it
      const full = pl.jumpRange(), cur = R.maxJump ? Math.min(full, R.maxJump) : full;
      R.maxJump = step ? Math.max(Math.round(full * 0.25), Math.min(full, Math.round(cur) + step)) : full;
      if (R.maxJump >= full) R.maxJump = null;
      R.mode = 'fastest';
      profile.routeSet = R; pl.panel.preview = null;
      filterChanged();
      return;
    }
    if (id === 'lanes') R.lanes = !R.lanes; else R.mode = id;
    profile.routeSet = R;
    pl.panel.galKey = null; pl.panel.lanes = null; // (the lanes again, as set)
    filterChanged();
    if (id !== 'lanes') pl.say(`${ROUTE_MODES[id].label} routes: ${ROUTE_MODES[id].about}`, 1.6);
  }
  /**
   * The route as the galaxy map draws it, as far as you've come: where it was plotted from, how far along it you are
   * (at: the last stop reached, -1 at the start), and what's left of it worked out again on the fuel aboard now (a
   * stop the tank won't reach is dashed; scoop on the way and it comes back solid).
   */
  const routeView = () => (pl.session.route ? routeProgress(pl.session.route, pl.session.scene.sys.id, pl.session.ship.fuel) : null);
  /** Plot a route to a star (one jump if it's in reach), and set its first hop as the jump. */
  function setJump(s, opts = {}) {
    if (s && s.id === pl.session.scene.sys.id) return pl.say('You are here: no route to plot', 1.4); // (your own system can be picked; a route or a cross to it is refused)
    if (opts.cross) return setCross(s);
    const sc = pl.session.scene, seed = pl.session.seed;
    const r = routeTo(s);
    if (r.error) return pl.say(r.error, 3);
    pl.session.route = { to: s.id, name: s.name || systemName(seed, s.id), stops: r.stops.map((x) => ({ ...x, name: systemName(seed, x.id) })), ly: r.ly, jumps: r.jumps, runsOutAt: r.runsOutAt, mode: r.mode, from: { id: sc.sys.id, pos: sc.sys.pos.slice() } };
    routeNext(0);
    const fuelSay = r.runsOutAt < 0 ? 'the tank covers it' : `fuel runs out at jump ${r.runsOutAt + 1}: scoop on the way`;
    pl.say(r.jumps === 1 ? `Jump target: ${s.name}, ${r.ly.toFixed(1)} ly. Face its marker, then J` : `${ROUTE_MODES[r.mode].label} route to ${pl.session.route.name}: ${r.jumps} jumps, ${Math.round(r.ly)} ly; ${fuelSay}`, 4);
  }
  const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  const tankK = () => (pl.session.ship.spec && pl.session.ship.spec.fuelK) ?? 1;
  /**
   * A neighbor within the gravity drive's reach as the target of a gravity cross (gravity-cross.js): the ship's jump target, marked
   * as a cross (craft.js: J in gravitational cruise, lined up, sets off; in normal space J engages the gravity drive first). The route
   * is let go. In deep space (a cross stopped between the stars) the two systems of the cross can be targeted, the way on and the way back.
   */
  function setCross(s) {
    const S = pl.session, sh = S.ship, J = S.jump && S.jump.kind === 'cross' ? S.jump : null;
    if (sh.jcharge != null || sh.mode === 'hyper') return pl.say('Not while the warp drive is charging', 2);
    const seed = S.seed, name = s.name || systemName(seed, s.id);
    if (J) {
      if (![J.leg.targetId, J.leg.otherId].includes(s.id)) return pl.say(`Out here only ${J.leg.toName} and ${J.leg.fromName} are in reach`, 2.5);
      const P = legAt(J.leg, J.s), B = s.id === J.leg.targetId ? J.leg.Bt : J.leg.Bo, dv = B.map((v, k) => v - P[k]), dl = Math.hypot(...dv) || 1; // (its way from here, the live frame: the marker)
      sh.jumpTo = { id: s.id, name, d: dl / KM_PER_LY, fuel: 0, cls: s.cls, dir: dv.map((v) => v / dl), cross: true };
      return pl.say(J.phase === 'stopped' ? `Gravity cross target: ${name}. J to go` : `Gravity cross target: ${name}`, 2.5);
    }
    const here = S.scene.sys.pos, d = Math.hypot(...s.pos.map((v, k) => v - here[k]));
    if (s.id === S.scene.sys.id) return pl.say('That is the system you are in', 1.6);
    if (!inCrossRange(d)) return pl.say(`${name} is ${d.toFixed(1)} ly off: the gravity drive reaches ${CROSS.rangeLy} ly. Plot a jump`, 3);
    S.route = null;
    sh.jumpTo = { id: s.id, name, d, fuel: crossNeed(d, tankK()), cls: s.cls, dir: sysDir(S.scene.sys, jumpDir(here, s.pos)), cross: true };
    sound.play('beep', { k: 0.8 });
    pl.say(`Gravity cross target: ${name}, ${d.toFixed(2)} ly, about ${mmss(standardSeconds(d))}. Gravity drive, face its marker, then J`, 4);
    pl.save();
  }
  /** The filter's changed: kept with the record (a moment later, so a slider's run of steps saves once). */
  function filterChanged() {
    sound.play('beep', { k: 0.35 });
    clearTimeout(filterChanged.t);
    filterChanged.t = setTimeout(() => saveProfile(profile, storage), 600);
  }
  /** Clear the plotted route, and the jump it set (not one already charging or under way). */
  function clearRoute() {
    const sh = pl.session.ship;
    if (!pl.session.route && !sh.jumpTo) return pl.say('No route to clear', 1.2);
    pl.session.route = null;
    if (sh.jumpTo && sh.jcharge == null && sh.mode !== 'hyper') sh.jumpTo = null;
    sound.play('beep', { k: 0.4 });
    pl.say('Route cleared', 1.2);
    pl.save();
  }
  /** The route's hop `i` as the jump, from the system you're in. */
  function routeNext(i) {
    const R = pl.session.route, st = R && R.stops[i];
    if (!st) return;
    const here = pl.session.scene.sys.pos, d = Math.hypot(...st.pos.map((v, k) => v - here[k]));
    pl.session.ship.jumpTo = { id: st.id, name: st.name, d, fuel: pl.jumpFuelNow(d), cls: st.cls, dir: sysDir(pl.session.scene.sys, jumpDir(here, st.pos)) };
  }

  // ───────── bookmarks ─────────
  /** Bookmark something (or take its bookmark off), and say so. */
  function mark(b) {
    const r = toggleBookmark(profile, b);
    pl.say(r === 'full' ? 'Bookmarks full: take one off first (M on the galaxy map)' : r === 'added' ? `Bookmarked: ${b.name}` : `Bookmark off: ${b.name}`, 1.8);
    if (r !== 'full') { sound.play('beep', { k: 0.6 }); pl.save(); }
  }
  const sysPos = (id) => (id === pl.session.scene.sys.id ? pl.session.scene.sys.pos : (starById(pl.session.seed, id, data.space) || { pos: [0, 0, 0] }).pos);
  /** A system map's item (or the navigation list's entry) as a bookmark, in system `sys`. */
  function itemMark(sys, it) {
    const kind = it.id === 'star' || it.kind === 'star' ? 'star' : it.kind === 'aerostat' ? 'aerostat' : it.port || it.kind === 'station' || it.kind === 'settlement' ? (it.base || it.kind === 'settlement' ? 'settlement' : 'station') : it.moonOf || it.kind === 'moon' ? 'moon' : 'world';
    return { sys, sysName: systemName(pl.session.seed, sys), pos: sysPos(sys), id: it.id, name: it.name, kind };
  }
  /** The bookmark list's pick: the map flies to its system, or opens the system's map at it. */
  function goBookmark(b) {
    pl.panel.bm = false;
    if (!b.id) { pl.panel.selId = b.sys; mapGo(focusFor(b.pos, b.sys === 'real:sol'), null, b.sys === 'real:sol'); return pl.say(`The map: ${b.name}`, 1.2); }
    const back = pl.panel, here = b.sys === pl.session.scene.sys.id;
    pl.panel = { kind: 'map', sel: 0, wantId: b.id, back, ...(here ? {} : { sysId: b.sys, sysName: b.sysName }) };
  }
  /**
   * From another system's map: plot the route to that system, and on arriving there, target what was picked on its map
   * (a station, a settlement, a world).
   */
  function plotToPick(it) {
    const sysId = pl.panel.sysId, st = starById(pl.session.seed, sysId, data.space);
    if (!st || !it) return;
    if (it.kind === 'belt' || it.kind === 'companion') return pl.say('Pick a world or a port to plot to', 1.6);
    setJump({ ...st, name: systemName(pl.session.seed, sysId) });
    if (pl.session.route && pl.session.route.to === sysId) {
      pl.session.arriveTarget = { sys: sysId, id: it.id, name: it.name };
      pl.comm('you', `Route plotted to ${systemName(pl.session.seed, sysId)}; ${it.name} targeted on arrival`);
    }
  }
  return { mapPrewarm, galMapView, namesOn, bubblesOn, setGalMapView, stemRadius, markRadius, marker, radiusRow, fpRows, popOf, filterPanel, centerOn, mapGo, galaxyData, mapStep, starAt, mapPick, openSearch, searchPick, searchKey, searchPad, HOLD_S, TAP_S, startHold, startMapHold, mapHoldStep, mapHoldAt, mapCursor, note, routeSet, galPanelStep, fpOpen, fpTab, fpAct, routePanel, routeRow, setJump, filterChanged, clearRoute, routeNext, mark, sysPos, itemMark, goBookmark };
}
