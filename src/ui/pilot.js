// Flying it yourself. Walk to the bridge and take the helm (E), or go down to
// the flyer bay and board the skiff, or to the rover bay and take the rover
// out once the ship is down on a world. The flight starts where the ship
// really is in its system, at that moment, and from then on it's yours: a
// sandbox beside the voyage, which carries on in the cameras unchanged. While
// a flight is going the ship's windows show where it actually is.
//
// The system is lived in: ships come and go at the station, its traffic
// control talks to them and to you, and the station and the settlement on the
// ground (land on one of its pads) have work on their boards. Your record
// (credits, rank, standing, missions in hand, the ship's fuel and hull) is
// kept in the browser between flights.
//
// Ship and skiff: mouse (or arrows) pitch and yaw, A/D roll, W/S throttle, X
// cut it, Q/E slide, Space/C up and down, Tab boost, L gear, J the warp
// drive, G request docking (the station, or the settlement below), N/Shift-N
// cycle the target, 1 the navigation list, 2 the system map, O orbit lines,
// Enter a port's services when docked, V the view, H help, Esc leave the seat.
// The rover: W/S drive and reverse, A/D steer, Space brake. Near the ship, R
// takes the skiff back into its bay or the rover up its lift.
import { STATION_TYPES, stationTypeOf } from '../flight/stationtypes.js';
import { systemScene, advance, groundUnder, v3, stationFrame, fromStation, walkInto, STATION, PADS, GUEST, atLatLon, toBody, fromBody, solid, relief, rotate as rotate3, octR, FACES, faceOf, PAD_SIZES, wetAt, stationById, stationKey, stationsOf, occluder } from '../flight/world3d.js';
import { spireOf, spireWorld, SPIRE, aerostatsOf, aerostatById, aerostatNear, kindOf } from '../flight/aerostat.js';
import { devSite } from '../flight/racetrack.js';
import { SPEC, makeCraft, flyStep, requestDocking, padFor, padStep, padHeld, queueLine, clearanceLeft, fitsOwnPad, worldOf, dirToWorld, dirFromWorld, fromWorld, toWorld, placeOnGround, placeOnPad, ortho, baseNear, altitude, JUMP_RANGE_LY, jumpFuel, HYPER_S, CHARGE_S, JUMP_CHARGE_S, scCeiling, jumpDir, jumpCheck, JUMP_ALIGN, addPip, JET_S, glideToFor, siteGlideFor, glideInfo, FUEL_SC } from '../flight/craft.js';
import { floats } from '../flight/float.js';
import { dockItems, dockNav, dockChoose, dockWanted as wantDock, fadeStep, drawDockMenu, dockRect, DOCK_FIRST, TILES as DOCK_TILES } from '../flight/dockmenu.js';
import { neighbors, systemName, starById } from '../space/galaxy.js';
import { sectorOf } from '../flight/sectors.js';
import { mavisEntry, MAVIS } from '../space/authored.js';
import { searchPool, searchSystems, SEARCH_KEYS, SEARCH_LY } from '../space/search.js';
import { systemProfile, fmtPopulation } from '../space/atlas.js';
import { plotRoute, ROUTE_MODES, routeMode, ECON_HOP, laneTree, routeProgress } from '../space/route.js';
import { drawSystemMap, drawWorldFocus, drawPortFocus, drawOrrery, drawOrrery3d, stepSel, paintBall, paintStar, drawMapCursor, pickSize, cursorPick, portIn, worldFocus, focusInto, focusBack, ZOOM_LO, ZOOM_HI, CHART_ZLO, CHART_ZHI, zoomNotch, panAbout, orreryCenter } from '../flight/sysmap.js';
import { installCursors } from './cursor.js';
import { mouse as ptrMouse } from './ptrcursor.js';
import { cleanFilter, passes, filterRows, rowState, toggleRow, stepRow, filterSummary, isFiltering, POP_STEPS } from '../space/mapfilter.js';
import { TERRITORY_ROW, territoryLabel, territoryOf, nextTerritory } from '../flight/territory.js';
import { FILL_ROW, JOIN_ROW, SMOOTH_ROW, nextSmoothing, smoothingLabel, stepFill, stepJoin, fillAt, joinAt, fillFrac, joinFrac, fillText, joinText, applyTolerances, toleranceRows } from '../flight/tolerances.js';
import { cleanMapMode, showOn, setShowKey, mapModeRows, mapModeRowState, chooseModeRow, modeColor, modeHides, modeFiltering, modeAppliesToRoute, modeSummary, modeLabel, isValueRow, backfillVisited, VIEW_RADIUS_ROWS } from '../flight/mapmode.js';
import { inhabited, stationIn, baseIn, mw1Start, MW1_REGIONS } from '../space/ports.js';
import { SIZE_ROW, POP_ROW, sizeOf as sysSizeOf, stepSize, sizeAt, sizeFrac, sizeText, popScaleOf, stepPopScale, popScaleAt, popScaleFrac, popScaleText, MAP_FAR_MW, BUDGET, DEFAULT_YAW, DEFAULT_PITCH, mapView as galView, microTier, starAlpha, stemRadiusOf, stepStemRadius, stemRadiusAt, stemRadiusFrac, stemRadiusText, markRadiusOf, stepMarkRadius, markRadiusFrac, markRadiusText, markerOf, nextMarker, MARKERS, starField, labelAlpha, macroAlpha, clampFocus, focusFor, flyPlan, flyAt, farFrom, landmarks, smoothstep, exemptIds, GAL_VIEWS, GLINT, galViewOf, namesOf, bubblesOf, pickAt } from '../flight/galview.js';
import { drawHyperspace, makeCanvas, zoomBlur, setLens } from '../render/celestial.js';
import { fovRad, fovText, stepFov, fovIsDefault } from '../render/fov.js';
import { FlightAudio } from '../audio/flightsound.js';
import { dockingStep } from '../flight/autopilot.js';
import { pad, BTN, REPEAT_DELAY, REPEAT_EVERY } from './gamepad.js';
import { flyTouch } from './flytouch.js';
import { startCam, stepCam, level as levelCam, stepSpeed, speedOf, START_SPEED, REACH_KM, attach as attachCam, attachedToShip, fovOf } from '../flight/freecam.js';
import { haptics, LEVELS as RUMBLE_LEVELS } from './haptics.js';
import { createShipHaptics } from './shiphaptics.js';
import { stepRumble, toggleTriggerRumble, stepResponse, toggleTrust, layoutText } from './controls.js';
import { BUTTON_STYLES, BUTTON_STYLE_NAMES, BUTTON_NAMES, buttonStyle, ACTIONS as CONTROL_ACTIONS, tap as ctap, tapNav as cnav, held as cheld, axis as caxis, controls, newControlsUi, drawControls, rows as ctlRows, buttonSample, controlsInput, labelOf, promptOf, saveControls, keysOf, keyActions, comboHud, drawComboHud, helpFor, wheelY, WHEEL_S } from './controls.js';
import * as UI from '../render/ui.js';
import { uiSize, uiSizeShown, uiStep, uiStepsNow, stepUiSize, UI_FINE, screenFit, setScreenFit, SCREEN_FITS, SCREEN_FIT_NAMES, fpsShown, setFpsShown, hudStyle, setHudStyle, stepHudStyle, HUD_STYLES, HUD_STYLE_NAMES, visorCompass, visorRadar, stepVisorCompass, stepVisorRadar, VISOR_OPTION_NAMES } from '../render/ui.js';
import { concourseLayout } from '../walk/concourse.js';
import { buildGameExport, readGameExport, applyGameExport } from '../flight/gameexport.js';
import { PAUSED_STATES, isSuspended, musicMood } from '../flight/suspend.js';
import { newMenu, menuItems, menuKey as mainMenuKey, menuHover, menuClick, menuBoxes, menuAt, PAGE_TITLES, devPage, devMissing, pageThere, pickedDevPage, startNewCareer, markAboardOnce, sceneOfAction, UPDATE_NOTICE } from './mainmenu.js';
import { platform } from '../platform.js';
import { CHANNELS, AUDIO_ROWS, audioKey, audioNote, fractionOf, levelAt, levelText } from '../audio/volume.js';
import { MenuBackdrop, drawMenu } from '../flight/menuscene.js';
import { poisIn, poiLoot, POI_LABELS } from '../flight/poi.js';
import { relicLabel, relicKindLabel, relicKnown, relicStep, pingLevel, pingSpread, relicFrame } from '../flight/charon.js';
import { FG_KIT, FG_LETTERS, FG_MAX, FG_TRIGGER, normalizeGroups, menuRows, menuKey, slotTrigger, slotsOn, kitOn, describeSlots } from '../flight/firegroups.js';
import { beltClusters, nearestCluster } from '../flight/belts.js';
import { hasFauna, faunaNear, faunaMesh, SPECIES, HOOK, gripStep, faunaPop, faunaStep, faunaRng } from '../flight/fauna.js';
const FAUNA_KM = 3; // (fauna in the nav list and to target: within 3 km, the most the air shows them at)
import { roverOps } from './pilot-rover.js';
import { createFeedback } from '../flight/landing-feedback.js'; // (landing and transition feedback: the mode chip, banners, the steer-to-mark cue, the ground check, the idle hint; docs/hud/landing-feedback/README.md)
import { deployWhy, recallWhy, parkedStep, syncParkedMark, jumpWarning, loseRover, offerWhy, buyBeetle, BEETLE_PRICE, RECALL_RANGE_M } from '../flight/rover-parked.js'; // (the Beetle left parked, lost on a jump, bought again: docs/DECISIONS.md)
import { raceOps } from './pilot-race.js';
import { hubOps } from './pilot-racinghub.js';
import { racingOffered, PAGES as HUB_PAGES } from '../flight/racinghub.js';
import { licenseWhy, licenseOf } from '../flight/racecareer.js';
import { craftId, craftLabel, cycleCraft, DEFAULT_CRAFT } from '../vehicles/model.js';
import { respawn as respawnRacer, DIFFICULTIES, DIFFICULTY, difficultyOf } from '../flight/race.js';
import { SPEED_NAMES } from '../flight/speedfx.js';
import { promenadeLayout, promenadeSpot, wedgeOf, RING as PROM_RING } from '../walk/promenade.js';
import { keelLayout, keelSpot, keelArrival } from '../walk/keel.js';
import { moonpoolLayout, moonpoolSpot, moonpoolArrival } from '../walk/moonpool.js';
import { seaSample } from '../flight/sea.js';
import { CARRIER } from '../flight/carrier.js';
import { interiorLayout } from '../walk/shipint.js';
import { HELM_SEAT_D } from '../walk/furniture.js';
import { siteLayout, OPS } from '../walk/site.js';
import { kitOf, buyFoot } from '../walk/fight.js';
import { siteRunner } from './infiltrate.js';
import { makeFighter, aiInput, shoot, recover, behind, sizeOf, damage, LASER } from '../flight/combat.js';
import { SpaceRenderer } from '../flight/render.js';
import { giantHeight, leadAfter } from '../flight/giantflow.js';
import { visorArt, strutsArt } from '../flight/cab-art.js';
import { drawRoverCab, roverStatus, ROVER_EYE, ROVER_REAR_LENS, ROVER_UTILITIES, roverUtility, glassHudOn, glassInputs } from '../flight/rover-cab.js';
import { rideView } from '../flight/beetle-ride.js';
import { BEETLE_SCALE } from '../flight/beetle-scale.js';
import { btOf } from '../flight/roverbody.js';
import { newRoverScreens, drawRoverScreens, roverScreensDue } from '../flight/roverscreens.js';
import { glassData, drawGlassHud, lensK, lensStep } from '../flight/glasshud.js';
import { hudColor } from '../vehicles/beetle-hud-layout.js';
import { roverWalkOps } from './pilot-rover-walk.js';
import { beetleOn } from '../vehicles/trailglass-draw.js';
import { loadBeetle, beetleModel } from '../vehicles/trailglass.js';
import { feedEvery, feedCost } from '../flight/rover-feed.js';
import { drawHudAny } from '../flight/hudstyles/index.js';
import { coordsAt, latLonOf, fmtLatLon, dirOf } from '../flight/geo.js';
import { newMarks, placeMark, removeMark, markNear, marksOn, markById, markPos, markText, markable, surfaceTo, arrivedAt, headingTo, placesOn, parseLatLon, fmtGround, greatCircle, wpNum, MAX_MARKS } from '../flight/waypoint.js';
import { wpPanelDraw, newPanel as newWpPanel, entryType, entryBack, entryKey, ENTRY_ROWS } from '../flight/wppanel.js';
import { BEACON_RANGE_KM } from '../flight/wpbeacon.js';
import { fmtDist, RETICLES, reticle, setReticle, targetBig } from '../flight/hud.js';
import { northUp } from '../flight/holo.js';
import { MW1_SEED, worldStore, seedLine } from '../space/world.js';
import { moveLegacyCareer, moveProfile, startPort, MOVED_NOTICE } from '../persist/legacy.js';
import { padView } from '../flight/padview.js';
import { trafficAt, gravityCruiseAt, CLASSES as SHIP_CLASSES } from '../flight/traffic.js';
import { liftModels } from '../flight/bays.js';
import { padKey, padLoadOf, padTime, busyPads, setPadsFull, HOLD_S } from '../flight/padboard.js';
import { spireTrafficAt, spirePadsTaken } from '../flight/spiretraffic.js';
import { ringAt, rocksNear, rockAt, sitesInSystem, INTENSITY } from '../flight/rings.js';
import { rockContent, beamHit, MINE_S, MINE_RANGE, ORES } from '../flight/mining.js';
import { zonesIn, CZ, newFight, shipLost, warIn } from '../flight/conflict.js';
import { hardpoints, armament, muzzleAt } from '../flight/hardpoints.js';
import { slotsOf, ensureLoadout, migrateFleet, gunsOf, minersOf, gunNumbers, magsOf, stockAt, fitOf, weaponItem, adoptFireGroups } from '../flight/loadout.js';
import { resalePlace } from '../flight/resale.js';
import { newNav, levelOf, outfitNav, outfitDo, afterAct } from '../flight/outfitmenu.js';
import { SUBS, subById, cycleSub, subView, applyDrives } from '../flight/subsys.js';
import { MOUNTS, TURRET_MODES, TURRET_MODE_NAMES, WEAPONS, isKinetic, npcWeapon, lead, stepRounds, hardpointStep, angleOf, turnToward, clearOfHull, mountFace } from '../flight/weapons.js';
import { adoptUnplaced, settleModules } from '../flight/storage.js';
import { SHIP_TYPES, FOR_SALE, typeOf, jumpFuelFor, fuelPriceK, repairPriceK, rebuyOf, fleetOf, activeShip, storedAt, buyShip, switchShip, sellShip, shipName, transferShip, transferCost, transferTime, settleTransfers } from '../flight/shiptypes.js';
import { cockpitMesh } from '../flight/cockpit.js';
import { newLag, stepLag } from '../flight/camlag.js';
import { hullOf } from '../ships/index.js';
import { cabinState, useControl, stepCabin, readyToFly, aboardThroughLock, LIGHT as CABIN_LIGHT } from '../ships/controls.js';
import { marketAt, economiesOf, tradeSummary, buyOne, sellOne, isCommodity } from '../flight/market.js';
import { signalOf, honk, chart, chartOf, worldValue, unsold, sellData, WORLD } from '../flight/explore.js';
import { getSystem, sysDir } from '../space/system.js';
import { settlersOf, settlerAt } from '../flight/settlers.js';
import { quote, buyOnPlan, payPlan, accrue, planState, reminder, repossess, PLAN, DAY as PLAN_DAY } from '../flight/finance.js';
import { previewShip } from '../flight/preview.js';
import { hdPreviewFaces } from '../models/index.js';
import { shipTypeMesh, npcMesh, stationMesh, baseMesh, canisterMesh, beetleMesh } from '../flight/models.js';
import { oceanStationMesh } from '../flight/oceanmesh.js';
import { oceanLod } from '../flight/oceanstation.js';
import { probesFor, probeRange, probeSpeed, coverage, hitSphere, faceOf as probeFace, MAPPED } from '../flight/probes.js';
import { BEETLE_KITS, BEETLE_NAME, kitOf as beetleKit, roofOf, nextKit, nextRoof, beetleSpec, gatherStep, unload, takeLeft, putLeft, roverBlockedAt } from '../flight/beetle.js';
import { shipModel } from '../render/hull3d.js';
import { cabHud, GFX, gfx, setGfx, stepGfx, gfxName, presetOf, stepPreset, NOT_HERE, quantOf, live as gfxLive } from '../render/graphics.js';
import { rendererNote } from '../render/gpu/choose.js';
import { angleBackendOf, backendLine, nextPick, backendName } from '../render/gpu/backend-ui.js';
import { gpuFrameWanted, gpuTrackWanted, gpuSeaWanted, gpuGroundWanted, gpuCrispWanted, gpuSeamlessWanted, gpuSeabedWanted, gpuFillWanted, gpuFxWanted, frameState } from '../render/gpu/context.js';
import { drawBehind } from '../render/hold.js';
import { GraphicsRenderer } from '../flight/render-post.js';
import { prepTick, enableWorldPrep } from '../flight/world-prep.js';
import { syncTerrain } from '../flight/terrain-sync.js'; // (terrain versions and the marks' clearings: docs/terrain/contract.md)
import { say } from '../aliens/speech.js';
import { heard, buyParley, PARLEY } from '../aliens/tongue.js';
import { crewBoard, hire, dismiss, aboard, crewEffects, takeShare, CREW_ROLES, MAX_CREW, BERTHS } from '../flight/crew.js';
import { UTIL, HEAT, CHAFF_S, CELL_S, SINK_S, ECM_RANGE, ECM_LOST_S, utilitiesOf, fullLoad, rearm, useRound } from '../flight/kit.js';
import { loadProfile, saveProfile, readOnlyStore, pay, spend, adjustStanding, damageFor, fuelCost, repairCost, MAX_MISSIONS, PRICES, factionName, rankOf, crime, wantedIn, NOTORIETY_S, outfitK, fit, CARGO_MAX } from '../flight/career.js';
import { board, ports, nextStep, check, goalPoint, hasVenue, builtVenue } from '../flight/missions.js';
import { MAP_PICK_R, drawNav, drawServices, drawGalaxy, drawPause, drawOptions, OPTION_ROWS, drawGraphics, VIDEO_ROWS, videoRows, TABS, outfitRows, drawLeft, drawRight, drawFireGroups, LEFT_TABS, RIGHT_TABS, drawFss, ROUTE_ROWS, drawComms, drawRole, ROLE_TABS, recordHits, hitAt as hitUnder } from '../flight/panels.js';
import { shipModules, powerUse } from '../flight/shipsys.js';
import { skyFor } from '../render/sky.js';
import { hash, strHash, hex, rect, text, textWidth, clamp01, W as FW, H as FH } from '../render/gfx.js';
import { missionSeconds } from '../sim/clock.js';
import { shipPos, orbitArrive } from '../space/flight.js';
import { KM_PER_LS } from '../space/system.js';
import { portHere } from '../space/ports.js';
import { roomPoint } from '../walk/world.js';
import { alienOf, describe as describePerson, lookOf as lookOfPerson } from '../aliens/alien.js';
import { packSession, unpackSession, loadFlight, saveFlight } from '../flight/savegame.js';
import { beginJump, jumpTick, planArrival, commitArrival, abortJump, abortWhy, jumpSave, fuelForSave, jumpView, arrivalTick, stageNow, arrivalPlacement, toGalaxy, KM_PER_LY, CONTINUUM, jumpShakeCam } from '../flight/continuum.js'; // (Continuum's jump: one live system, the destination made ready during the trip, an atomic switch, no saves mid-jump)
import { jumpFieldJob, emptyField, tintOf } from '../flight/gpu-jump.js';
import { toggleBookmark, isBookmarked, removeBookmark, bookmarkList, bookmarkedSystems, bookmarksIn } from '../flight/bookmarks.js';

const IDLE = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
const GUN_RANGE = 3; // km, as the lasers reach (combat.js LASER.range)
const TARGET_KM = 8; // how far the sensors lock a ship or a canister (beyond it, gray on the radar)
const RECALL_M = RECALL_RANGE_M; // from the rover, the ship farther off than this (m) can be called to you; the parked rover is recalled only from within it
/** Each place's functions (controls.js) and the command each stands for, from a key or a button. */
const CMDS = {
  suit: [['suit.aboard', 'aboard'], ['suit.leave', 'aboard'], ['suit.nav', 'nav'], ['suit.sysmap', 'sysmap'], ['suit.help', 'help'], ['suit.nv', 'nv'], ['suit.freecam', 'freecam']],
  rover: [['rover.brake', 'brake'], ['rover.ahead', 'ahead'], ['rover.next', 'next'], ['rover.stow', 'dock'], ['rover.view', 'view'], ['rover.look', 'look'], ['rover.nav', 'nav'], ['rover.sysmap', 'sysmap'], ['rover.help', 'help'], ['rover.leave', 'leave'], ['rover.lights', 'lights'], ['rover.utility', 'roverUtility'], ['rover.nv', 'nv'],
    ['rover.galaxy', 'galaxy'], ['rover.comms', 'comms'], ['rover.role', 'role'], ['rover.right', 'right'], ['rover.assist', 'assist'],
    ['rover.pipSys', 'pipSys'], ['rover.pipEng', 'pipEng'], ['rover.pipWep', 'pipWep'], ['rover.pipReset', 'pipReset'],
    ['rover.fire', 'notYet'], ['rover.fire2', 'notYet'], ['rover.turret', 'notYet'], ['rover.groupNext', 'notYet'], ['rover.groupPrev', 'notYet'], ['rover.scoop', 'notYet'],
    ['rover.hudMode', 'notYet'], ['rover.codex', 'notYet'], ['rover.camera', 'notYet'], ['rover.eject', 'notYet'], ['rover.freecam', 'freecam']],
  ship: [['ship.boost', 'boost'], ['ship.drive', 'sc'], ['ship.gravity', 'sconly'], ['ship.jump', 'jump'], ['ship.stop', 'stop'], ['ship.ahead', 'ahead'], ['ship.next', 'next'], ['ship.prev', 'prev'],
    ['ship.threat', 'threat'], ['ship.hostile', 'hostile'], ['ship.pipSys', 'pipSys'], ['ship.pipEng', 'pipEng'], ['ship.pipWep', 'pipWep'], ['ship.pipReset', 'pipReset'],
    ['ship.nav', 'nav'], ['ship.galaxy', 'galaxy'], ['ship.sysmap', 'sysmap'], ['ship.dock', 'dock'], ['ship.dockpc', 'dockpc'], ['ship.gear', 'gear'], ['ship.view', 'view'],
    ['ship.look', 'look'], ['ship.freecam', 'freecam'], ['ship.alt', 'alt'], ['ship.orbits', 'orbits'], ['ship.help', 'help'], ['ship.leave', 'leave'], ['ship.start', 'start'],
    ['ship.right', 'right'], ['ship.comms', 'comms'], ['ship.role', 'role'], ['ship.fa', 'fa'], ['ship.hatch', 'hatch'], ['ship.launch', 'launch'], ['ship.rover', 'roverOut'], ['ship.lights', 'lights'], ['ship.nv', 'nv'], ['ship.groupNext', 'groupNext'], ['ship.groupPrev', 'groupPrev'], ['ship.fss', 'fss'], ['ship.probe', 'probe'],
    ['ship.hudStyle', 'hudStyle'], ['ship.heatsink', 'heatsink'], ['ship.chaff', 'chaff'], ['ship.cell', 'cell'], ['ship.ecm', 'ecm'], ['ship.silent', 'silent'],
    ['ship.hardpoints', 'hardpoints'], ['ship.hostilePrev', 'hostilePrev'], ['ship.routeNext', 'routeNext'], ['ship.rotcorr', 'rotcorr'], ['ship.radarUp', 'radarUp'], ['ship.radarDown', 'radarDown'], ['ship.quickComms', 'comms'],
    // not in the game yet: each says so
    ['ship.subNext', 'subNext'], ['ship.subPrev', 'subPrev'],
    ...['wing1', 'wing2', 'wing3', 'targetsTarget', 'wingNav', 'hudMode', 'codex', 'mic', 'hmd', 'orderDock', 'orderDefend', 'orderAttack', 'orderFocus', 'orderHoldFire', 'orderHold', 'orderFollow', 'orders', 'crewMode', 'crewFire', 'crewFire2'].map((n) => [`ship.${n}`, `todo:ship.${n}`])],
};
const CMD_OF = Object.fromEntries(Object.values(CMDS).flat());
/** The keys no binding moves: pause, the scanner's range, and F1 for the help. */
const FIXED_KEYS = { p: 'pause', PageUp: 'radarUp', PageDown: 'radarDown', F1: 'help' };
/** Which page of the bindings a craft is on. */
const placeOf = (c) => (c.kind === 'suit' ? 'suit' : c.kind === 'rover' ? 'rover' : 'ship');
/** A key as the bindings write it: with Shift, `shift+j`, or the key itself where nothing is bound with Shift (`?`). */
const keyNames = (k, shift) => (shift && k !== 'Shift' ? [`shift+${k}`, k] : [k]);
const PANEL_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Escape', 'Delete', 'Backspace'];
const MAP_KEYS = ['w', 'a', 's', 'd', 'c', ' ', 'q', 'e', 'r', 'f', 't', 'g', 'Tab', 'b']; // the galaxy map's, while it's open
const FSS_KEYS = ['a', 'd', ' ', 'q', 'e']; // the scanner's, while it's open (tuning, scanning)
/** The docked menu's keys, while it's up (src/flight/dockmenu.js): the arrows and WASD step through it, Enter, Space or E chooses. */
const DOCK_KEYS = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right', Enter: 'choose', ' ': 'choose', e: 'choose' };

export function mountPilot({ canvas, data, ship3d, walk, audio = null, storage: store = platform.storage, game = false }) {
  // a sandbox flight (not the game) reads your career to start from, and writes none of it: every save path goes here.
  // the career, kept under its own keys (world.js); one saved in the old galaxy (removed) is moved into the Milky Way first
  let movedNote = game && moveLegacyCareer(store, data.space) ? MOVED_NOTICE : null;
  const storage = game ? worldStore(store) : readOnlyStore(worldStore(store));
  installCursors(); // (the game's own mouse cursors)
  // game: your flight is the game, saved as it goes and picked up again on the next visit; without it, a sandbox beside the voyage
  const sound = new FlightAudio();
  // the controller's rumble (src/ui/haptics.js): every sound the game plays is also felt (its table, SOUND_FX), the ship's layers from the frame (shiphaptics.js)
  const feel = createShipHaptics(haptics); haptics.attach(window);
  { const play = sound.play.bind(sound); sound.play = (name, o) => { haptics.cueSound(name, o); return play(name, o); }; }
  let beepAt = 0, hitAt = 0, lastMode = null, lastHitSeen = -99;
  /** A sound from somewhere in the system: quieter the farther it is from where you are. */
  const hear = (name, p, opts = {}) => { if (!session) return; const d = p ? v3.len(v3.sub(p, W(session[flying] || session.ship).p)) : 0; sound.play(name, { ...opts, k: (opts.k ?? 1) * Math.max(0, 1 - d / 8) }); };
  const world = walk.world, hooks = walk.hooks, walker = walk.walker;
  const renderer = new GraphicsRenderer(); // (the flight renderer, with the graphics settings applied: src/flight/render-post.js)
  let rearCamera = null;
  // a job inside a site, on foot (src/ui/infiltrate.js)
  const siteRun = siteRunner({ walk, sound });
  // where things are aboard (ship frame, m): the helm seat, the skiff and the rover in their bays
  const bridge = world.rooms.bridge, helmItem = bridge && bridge.items.find((i) => i.kind === 'helm');
  const helmU = helmItem ? (helmItem.u0 + helmItem.u1) / 2 : bridge ? bridge.len / 2 : 0;
  const seat = bridge ? roomPoint(bridge, helmU, helmItem ? helmItem.d + 1.1 : HELM_SEAT_D) : [0, 0, 0]; // (the bridge has no helm console now: the seat is on its centerline, HELM_SEAT_D back)
  const consoleAt = bridge ? roomPoint(bridge, helmU, 0.2) : [1, 0, 0];
  const seatYaw = Math.atan2(consoleAt[1] - seat[1], consoleAt[0] - seat[0]);
  const mod = (id) => (ship3d.modules || []).find((m) => m.id === id);
  const mid = (m, fall) => (m ? [(m.x[0] + m.x[1]) / 2, (m.y[0] + m.y[1]) / 2, (m.z[0] + m.z[1]) / 2] : fall);
  const SKIFF_AT = mid(mod('skiff'), [20.2, 0, -3.8]), ROVER_AT = mid(mod('rover'), [-15.5, -10.25, -3.7]);
  const BELLY = -9.8; // the ground, under the gear
  // the airlock's outer hatch, and the foot of its ladder on the ground (ship frame, m)
  const lock = world.rooms.airlock;
  const HATCH = lock ? [(lock.x[0] + lock.x[1]) / 2, lock.y[0] - 3, BELLY] : [-21.5, -24.5, BELLY];
  const look = { dx: 0, dy: 0 };

  const profile = loadProfile(storage);
  // (a record with the old galaxy's systems in it, as an imported file's: made whole in the Milky Way as a moved career is)
  if (moveProfile(profile, () => startPort(data.space))) { if (game) saveProfile(profile, storage); if (game) movedNote = MOVED_NOTICE; }
  enableWorldPrep(); // (plate worlds' maps are built between frames; a cheap stand-in till then: world-prep.js)
  let session = null, flying = null, toast = null, helpUntil = 0, showOrbits = true, panel = null, savedAt = 0;
  const keys = new Set();
  const stick = [0, 0];
  let drag = null;
  const now = () => performance.now() / 1000;
  const say = (s, secs = 3) => { toast = { text: s, until: now() + secs }; };
  // (frozen: the page about to load again into a game just put in place, a new career's or an import's, so nothing of
  // this one is written back over it as it goes)
  let frozen = false;
  const save = () => { if (frozen) return; if (session) { if (session.at) profile.lastAt = portHere(); profile.fuel = fuelForSave(session); profile.hull = session.ship.hull; if (session.ship.mags) (profile.outfit || (profile.outfit = {})).mags = { ...session.ship.mags }; } saveProfile(profile, storage); saveGame(); savedAt = now(); };
  const comm = (who, text) => { if (session) { session.comms.push({ who, text, t: session.t, mt: session.scene && session.scene.mt }); if (session.comms.length > 80) session.comms.shift(); if (now() - beepAt > 0.6) { beepAt = now(); sound.play('beep'); } } };
  // (the feedback: its log line is the comms log's, without the beep; HINTS is the GAME screen's setting, on unless switched off)
  const feedback = createFeedback({ K: (id, f) => promptOf(id, f), log: (who, text) => { if (session) { session.comms.push({ who, text, t: session.t, mt: session.scene && session.scene.mt }); if (session.comms.length > 80) session.comms.shift(); } }, hints: () => controls.hints !== false });

  // ───────── the ship you fly: its type (the survey ship, or one from a shipyard) and what that makes of it ─────────
  fleetOf(profile);
  const shipType = () => typeOf((session && session.ship && session.ship.type) || activeShip(profile).type);
  const survey = () => shipType().id === 'survey';
  const jumpRange = () => shipType().jump.range;
  const jumpFuelNow = (d) => jumpFuelFor(shipType(), d) * crewFx().jumpFuel; // (a navigator aboard plots it a little shorter)
  const cargoMax = () => shipType().cargo;
  const kitFitted = () => utilitiesOf(profile.outfit, shipType().utility);
  /** The kinetic guns of a craft (each hardpoint's own weapon, loadout.js): the ones with rounds to count. */
  const kinGuns = (c) => (c.guns || []).filter((g) => g.item.cls === 'kinetic');
  /** A full load of rounds for the kinetic guns, all the magazines together (null: none). */
  const fullMag = (c) => { const k = kinGuns(c); return k.length ? k.reduce((a, g) => a + g.item.rounds, 0) : null; };
  /** The rounds left in all the magazines. */
  const magTotal = (c) => (c.mags ? Object.values(c.mags).reduce((a, n) => a + n, 0) : 0);
  /** What making the rounds up comes to: each gun's missing rounds, at its weapon's price. */
  const roundsCost = (c) => kinGuns(c).reduce((a, g) => a + Math.ceil(Math.max(0, g.item.rounds - ((c.mags || {})[g.slot.id] ?? g.item.rounds)) * g.item.rearm), 0);
  /** At a port: the launchers and banks made up again, for a price; and the kinetic guns' rounds. */
  function rearmKit() {
    const sh = session.ship, rc = roundsCost(sh);
    if (rc > 0) {
      if (spend(profile, rc)) { for (const g of kinGuns(sh)) sh.mags[g.slot.id] = g.item.rounds; comm(portName(session.at), `Rounds made up: ${rc.toLocaleString('en-US')} cr.`); }
      else comm(portName(session.at), `Making up your rounds would cost ${rc.toLocaleString('en-US')} cr. Come back when you have it.`);
    }
    const r = rearm(sh.ammo || {}, kitFitted());
    if (r.cost <= 0) { sh.ammo = r.ammo; return; }
    if (!spend(profile, r.cost)) return comm(portName(session.at), `Restocking your launchers would cost ${r.cost.toLocaleString('en-US')} cr. Come back when you have it.`);
    sh.ammo = r.ammo;
    comm(portName(session.at), `Heat sinks, chaff and shield cells made up: ${r.cost.toLocaleString('en-US')} cr.`);
  }

  // ───────── what a port does for the ship: the services panel's tabs and the docked menu's tiles both come here ─────────
  // (each says what came of it, for the panel's note or the menu's line)
  /** The ship's fuel and hull in the record, as save() keeps them (what the prices are reckoned from). */
  const syncShip = () => { profile.fuel = session.ship.fuel; profile.hull = session.ship.hull; };
  /** Fill the tank, at this port's price for this ship's tank. */
  function refuelHere() {
    syncShip();
    const c = fuelCost(profile, fuelPriceK(shipType()));
    if (c <= 0) return 'The tank is full';
    if (!spend(profile, c)) return 'Not enough credits';
    session.ship.fuel = 1; profile.fuel = 1; save();
    return `Refueled: ${c} CR`;
  }
  /** Mend the hull, at this port's price for this ship. */
  function repairHere() {
    syncShip();
    const c = repairCost(profile, repairPriceK(shipType()));
    if (c <= 0) return 'The hull is sound';
    if (!spend(profile, c)) return 'Not enough credits';
    session.ship.hull = 1; profile.hull = 1; save();
    return `Repaired: ${c} CR`;
  }
  /** The ROVER tab of a port's services (station or settlement): a replacement Beetle when the bay is empty; Enter twice, for the price. */
  function buyRoverHere() {
    const why = offerWhy(profile);
    if (why) { panel.confirm = null; return why; }
    if (panel.confirm !== 'rover' || now() >= (panel.confirmUntil || 0)) { panel.confirm = 'rover'; panel.confirmUntil = now() + 4; return `Enter again to buy a ${BEETLE_NAME} for ${BEETLE_PRICE.toLocaleString('en-US')} cr`; }
    panel.confirm = null;
    const r = buyBeetle(profile, session.ship);
    if (r.ok) { sound.play('clamp', { k: 0.6 }); comm(portName(session.at), 'The new Beetle is craned into your rover bay. Mind the six wheels.'); save(); }
    return r.msg;
  }
  /** What making up the rounds and the launchers comes to (rearmKit's prices): all of it, and the cheaper part (each is made up on its own). */
  function restockCost() {
    const sh = session.ship, rounds = roundsCost(sh);
    const kit = rearm(sh.ammo || {}, kitFitted()).cost, parts = [rounds, kit].filter((x) => x > 0);
    return { cost: rounds + kit, min: parts.length ? Math.min(...parts) : 0 };
  }
  /** Make the rounds and the launchers up, as docking does (rearmKit): what it came to. */
  function restockHere() {
    const was = restockCost().cost;
    if (was <= 0) return 'All stocked';
    rearmKit();
    const left = restockCost().cost;
    if (left >= was) return 'Not enough credits';
    save();
    return left > 0 ? `Restocked in part: ${was - left} CR` : `Restocked: ${was} CR`;
  }
  /**
   * The station's hangar under the pad, to take the ship down into and to bring it back up from: none yet. When the
   * stations have them, this says how ({ why: the menu's line, go: the lift }) and the docked menu's tile comes on.
   */
  const hangarHere = () => null;
  /** Off the pad (the docking computer takes you out where it's on), as the launch key does. */
  function launchHere() {
    panel = null; pending.launch = true;
    if (session.ship.mode === 'landed') session.ship.throttle = 0.1;
    dock.goneUntil = now() + 3; // (the menu stays away while the ship lifts off; back if it's still down by then)
    return null;
  }
  /** Where disembarking takes you from the pad you're on, or null where there's nowhere to go (a settlement's). */
  function walkHere() {
    if (spireDocked()) { const sp = aerostatById(session.scene, session.ship.spireId || 'sagan'); return sp && sp.kind === 'carrier' ? 'KEEL GALLERY' : 'PROMENADE'; }
    if (oceanHere()) return 'MOON POOL CONCOURSE';
    const st = session.scene.station;
    return st && session.at === st.id && session.ship.mode === 'docked' ? 'CONCOURSE' : null;
  }
  /** The ocean station the ship is down on (a landing on one of its pads), or null. */
  function oceanHere() {
    const sh = session && session.ship;
    return sh && sh.mode === 'landed' && sh.atBase ? session.scene.bases.find((b) => b.id === sh.atBase && b.ocean) || null : null;
  }
  /** Up from the helm and down the gangway (or along the boarding tube): the station's concourse, an aerostat's promenade. */
  function disembarkHere() {
    if (flying === 'kiosk') return 'You are on the concourse already';
    if (!walkHere()) return 'No concourse at a settlement: a station has one';
    panel = null; flying = null; session.look = null; goConcourse(null); // (the session's there: goConcourse needs no state)
    return null;
  }
  /** The port's services panel: on the missions to hand in, if there are any. */
  function openServices() {
    const ready = profile.missions.some((m) => m.ready === session.at);
    panel = { kind: 'services', tab: ready ? TABS.indexOf('HAND IN') : 0, sel: 0, focus: ready ? 'list' : 'menu' };
    return null;
  }

  // the racing hub (src/ui/pilot-racinghub.js): a panel of the pilot's own, opened from the docked menu's RACING row
  let hubBoardAt = null;
  const hub = hubOps({
    session: () => session, profile, now, sound, save, accept: (m, o) => accept(m, o), raceActive: () => race.active(),
    panel: () => panel, setPanel: (p) => { panel = p; },
    board: () => { const sc = session.scene, key = `${session.at}:${sc.sys.id}:${Math.floor(sc.mt / 14400)}`; if (!hubBoardAt || hubBoardAt.key !== key) hubBoardAt = { key, list: board(sc, portList().find((p) => p.id === session.at), sc.mt, missionCtx()) }; return hubBoardAt.list; },
    venueName: () => portName(session.at), padOn: () => pad.connected,
    labels: () => ({ choose: labelOf('menu.choose'), back: labelOf('menu.back'), tabPrev: labelOf('menu.tabPrev'), tabNext: labelOf('menu.tabNext') }),
    hoverHit: (hits) => hoverOf(hits, [UI.PX, UI.PY]),
  });
  /**
   * The developer's way to the racing hub (?racinghub=1 on the game's address, dev/speeder.html's link): the ship put down on the pad of the first settlement with a speeder venue
   * (o.world: a world's id; o.built: the first with a built raceway), the hub open on a page (o.page: events, tracks, garage, career, disciplines, or its number), or just the docked menu with its RACING row (o.mode 'menu').
   * Returns why not, or null.
   */
  function devHub(o = {}) {
    if (!session) return 'no flight';
    if (o.system && o.system !== session.systemId) arrive({ id: o.system });
    const sc = session.scene, venue = sc.bases.filter((b) => racingOffered(sc, { id: b.id, kind: 'base' })), base = (o.world === 'ocean' && venue.find((b) => b.ocean)) || (o.built && venue.find((b) => builtVenue(b, sc.byId[b.bodyId]))) || (o.world && venue.find((b) => b.bodyId === o.world)) || venue[0];
    if (!base) return 'no settlement with a speeder venue in this system';
    const sh = session.ship;
    if (flying !== 'ship') flying = 'ship';
    panel = null; sh.dock = null; sh.atSpire = null; sh.dockSpire = null; session.inside = false;
    placeOnGround(sc, sh, base.bodyId, base.pads[0].nb, base.f);
    sh.gear = true; sh.atBase = base.id; sh.dockBase = { base: base.id, pad: 1 };
    session.at = portAt(); session.target = base.id;
    dock.at = session.at; dock.helm = true; dock.sel = DOCK_FIRST; dock.a = 1;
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
    return !!session && wantDock({ helm: flying === 'ship', at: session.at, mode: session.ship.lift && !session.ship.lift.settled ? 'lift' : session.ship.mode, panel: !!panel, look: !!(session.look && session.look.on) || !!session.fcam, help: now() < helpUntil, leaving: now() < dock.goneUntil });
  }
  /** It's up (or coming up): its keys, the D-pad and the pointer are its, not the ship's. */
  const dockLive = () => dockWanted();
  /** Each frame: the fade; and the pick back on the services whenever it comes up afresh (at a new port, back at the helm). */
  function dockStep() {
    const t = now(), dt = Math.min(0.1, Math.max(0, t - (dock.t || t)));
    dock.t = t;
    const at = session ? session.at : null, helm = flying === 'ship' || PAUSED.includes(flying); // (the pause and back: as it was)
    if (at !== dock.at || (helm && !dock.helm)) { dock.at = at; dock.sel = DOCK_FIRST; dock.col = 0; dock.a = 0; dock.note = null; }
    dock.helm = helm;
    dock.a = fadeStep(dock.a, dockWanted(), dt);
  }
  /** The pad you're on and its port, for the menu's frame. */
  function dockHeader() {
    const sh = session.ship, n = sh.mode === 'docked' ? sh.dock : sh.atSpire || (sh.dockBase && sh.dockBase.pad);
    return `${n ? `PAD ${n} · ` : ''}${portName(session.at)}`;
  }
  /** The menu's items, from the ship and the port as they are now. */
  function dockState() {
    const sh = session.ship, port = portList().find((p) => p.id === session.at) || {};
    syncShip();
    return dockItems({
      fuel: sh.fuel, hull: sh.hull, credits: profile.credits,
      fuelCost: fuelCost(profile, fuelPriceK(shipType())), repairCost: repairCost(profile, repairPriceK(shipType())), restock: restockCost(),
      hangar: hangarHere(), port: { kind: spireDocked() ? 'spire' : port.kind || 'station' }, ready: profile.missions.filter((m) => m.ready === session.at).length,
      walk: walkHere(), computer: profile.dockComputer !== false && sh.mode === 'docked', launchKey: promptOf('ship.launch', 'SHIFT+L'),
      racing: racingOffered(session.scene, port) ? { right: licenseOf(profile).license.name } : null, // (the racing hub's row, where a settlement has a speeder venue)
    });
  }
  /** A key or a button on the menu: 'up', 'down', 'left', 'right' step through it, 'choose' does the pick. */
  function dockKey(k) {
    if (k !== 'choose') { const n = dockNav(dock, k, dockState().length); if (n.sel !== dock.sel) dock.note = null; dock.sel = n.sel; dock.col = n.col; return; }
    sound.play('ui');
    const r = dockChoose(dockState(), dock.sel, DOCK_ACT);
    if (r.note) { dock.note = r.note; dock.noteUntil = now() + 2.5; }
    if (r.ok && /^(Refueled|Repaired|Restocked)/.test(r.note || '')) sound.play('beep', { k: 0.6 });
  }
  /** A craft made the ship of its type: the handling, and the outfit's numbers with the type's build on them. */
  function applyShip(c) {
    const T = typeOf(c.type || activeShip(profile).type);
    c.type = T.id; c.spec = T.spec;
    c.slots = slotsFor(T); ensureLoadout(profile, c.slots, session && session.at ? portHere() : null); // (an older record's one laser made over onto each hardpoint, once)
    Object.assign(c, outfitK(profile));
    c.shieldK = (c.shieldK ?? 1) * T.shieldK; c.dmgK = (c.dmgK ?? 1) * T.dmgK * crewEffects(aboard(profile, T.id)).dmg; c.armor = T.armor; c.ratedBar = (T.ratedBar ?? 8) * (c.pressureK ?? 1); // (a gunner aboard lays the guns; the hull's pressure rating, as fitted)
    if (!c.ammo) c.ammo = fullLoad(utilitiesOf(profile.outfit, T.utility)); // a full load for what's on the mounts
    // the guns: lasers, or kinetic ones and their rounds (kept between flights; a full load when first fitted)
    c.guns = gunsOf(profile.outfit, c.slots).map((g) => ({ ...g, num: gunNumbers(g.item, c.slots) }));
    c.miners = minersOf(profile.outfit, c.slots);
    // the rounds in each kinetic gun's magazine: as they are while the weapons are the same (and the ship), else as the record keeps them
    const sig = `${T.id}${JSON.stringify(profile.outfit.hp)}`, kept = magsOf(profile.outfit, c.slots);
    c.mags = c.mags && c.magSig === sig ? Object.fromEntries(Object.keys(kept).map((id) => [id, Math.min(kept[id] === undefined ? 0 : (c.mags[id] ?? kept[id]), c.guns.find((g) => g.slot.id === id).item.rounds)])) : kept;
    c.magSig = sig;
    return c;
  }

  // ───────── the flight: the system as it is, the ship where it really is ─────────
  function start(s, opts = {}) {
    // a career begins docked at the station of the settled system nearest Sol that suits a start (ports.js mw1Start), not
    // wherever the voyage is
    {
      const st = mw1Start(MW1_SEED, data.space);
      s = { ...s, space: { ...s.space, galaxySeed: MW1_SEED, systemId: st.id, pos: st.pos.slice() }, ship: { ...s.ship, flight: { mode: 'docked' } } };
    }
    const f = s.ship.flight, sp = s.space;
    // a new game while the voyage is between the stars starts where it's bound, out of the tunnel
    const inJump = ['hyperspace', 'void'].includes(f.mode);
    if (inJump && !opts.fresh) return 'In hyperspace: the autopilot keeps the helm until the ship drops out';
    const mt = missionSeconds(s);
    const systemId = inJump && f.mode === 'hyperspace' && f.jump && f.jump.to ? f.jump.to : sp.systemId;
    const scene = systemScene(sp.galaxySeed, systemId, data.space, mt);
    const ship = makeCraft('ship', [0, 0, 0]);
    ship.type = activeShip(profile).type;
    applyShip(ship); // its own handling and size before it's placed (a pad, the ground)
    const st = scene.station;
    const at = f.at && scene.byId[f.at];
    let target = null;
    const facing = (P, toward) => { const o = ortho(v3.sub(toward, P), [0, 0, 1]); ship.f = o.f; ship.r = o.r; ship.u = o.u; };
    if (inJump) { placeArrival(scene, ship, [1, 0, 0]); target = st ? 'station' : 'star'; }
    else if (st && (f.mode === 'docked' || (f.mode === 'docking' && f.phases && f.phases.list[f.phases.i].name === 'pad'))) { placeOnPad(scene, ship, 1, { down: true }); target = 'station'; }
    else if (st && (f.mode === 'docking' || f.mode === 'undocking')) { const P = v3.add(st.c, v3.mul(st.axis, 5)); ship.p = P; facing(P, st.c); target = 'station'; }
    else if (at && f.mode === 'landed') {
      const port = f.port ? portHere(s, data) : null;
      const base = port && port.kind === 'base' ? scene.bases.find((b) => b.bodyId === at.id) : null;
      const h = strHash(`${sp.systemId}:${at.id}:land`);
      const n = base ? base.pads[0].nb : atLatLon(at, (hash(h, 1) - 0.5) * 1.2, hash(h, 2) * Math.PI * 2);
      placeOnGround(scene, ship, at.id, n, base ? base.f : v3.cross([0, 0, 1], n));
      ship.gear = true; target = base ? base.id : at.id;
      if (base) { ship.atBase = base.id; ship.dockBase = { base: base.id, pad: 1 }; }
    } else if (at && ['orbit', 'descent', 'ascent'].includes(f.mode)) {
      const toStar = v3.norm(v3.mul(at.c, -1));
      const dir = [toStar[0] * Math.cos(1.05) - toStar[1] * Math.sin(1.05), toStar[0] * Math.sin(1.05) + toStar[1] * Math.cos(1.05), 0.05];
      const stand = f.mode === 'orbit' ? orbitArrive(scene.sys, at.id) * KM_PER_LS : at.R + Math.max(5, f.altitudeKm || 50);
      const P = v3.add(at.c, v3.mul(v3.norm(dir), stand));
      ship.p = P; facing(P, at.c); target = at.id;
    } else {
      const p = shipPos(s, data);
      const P = [p.x * KM_PER_LS, p.y * KM_PER_LS, 0];
      ship.p = P;
      if (f.mode === 'cruise' && f.target && scene.byId[f.target.body]) {
        target = f.target.body; facing(P, scene.byId[target].c);
        ship.mode = 'gravity'; ship.drive = 1000; ship.throttle = 0.75;
      } else { facing(P, [0, 0, 0]); const o = ortho(v3.add(ship.f, v3.mul(ship.r, 0.6)), [0, 0, 1]); ship.f = o.f; ship.r = o.r; ship.u = o.u; }
    }
    if (!target) {
      // the station if there is one, else the nearest world
      const W0 = ship.fr.kind === 'star' ? ship.p : null;
      target = st ? 'station' : W0 ? scene.bodies.filter((b) => b.kind !== 'star' && !(b.b && b.b.minor)).sort((a, b) => v3.len(v3.sub(a.c, W0)) - v3.len(v3.sub(b.c, W0)))[0]?.id || 'star' : 'star';
    }
    ship.fuel = profile.fuel; ship.hull = profile.hull; ship.shield = 1; ship.cap = 1; ship.lastHit = -99;
    try { if (new URLSearchParams(location.search).get('padsfull') === '1') setPadsFull(mt); } catch { /* no address: the pads fill as they will */ } // (developer: every pad taken as you arrive, freeing a few at a time, to see the queue)
    session = { seed: sp.galaxySeed, scene, sky: skyFor(sp.galaxySeed, scene.sys, data.space), ship, skiff: null, rover: null, mt0: mt, t: 0, views: savedViews(), target, systemId, traffic: [], phases: {}, comms: [], at: null, lowFuel: false, fighters: [], beams: [], booms: [], diverted: new Set(), calm: 0, scT: 0, interdict: null, loot: [], wlead: 0 };
    scene.wlead = 0;
    // (the map's visited stars: the pilot's records; a save from before they were kept is filled in from what it knows: the charted
    // systems, this one, the one the career began in)
    if (!profile.visited) { let begin = null; try { begin = mw1Start(MW1_SEED, data.space).id; } catch { begin = null; } backfillVisited(profile, { current: session.systemId, start: begin, route: session.route }); }
    (profile.visited || (profile.visited = {}))[session.systemId] = 1;
    session.at = portAt();
    // (the Milky Way's map picture made ahead, while the game's idle, so its first opening doesn't stall)
    if (typeof window !== 'undefined') setTimeout(() => import('../render/galmacro.js').then((m) => { m.macroTexture(); m.macroPoints(); }).catch(() => {}), 1500);
    hooks.outside = outside;
    placeCrew();
    if (session.at) comm(portName(session.at), 'Systems check complete. The port\'s services are on your console.');
    return null;
  }
  function end() {
    save();
    if (walk.place !== 'ship') { if (survey()) backAboard(); else walk.setPlace('ship'); }
    session = null; flying = null; panel = null;
    hooks.outside = null;
    walk.say('The autopilot has the helm again', 3);
  }

  // ───────── the game, saved as it goes ─────────
  let flightAt = 0, pauseSel = 0, pauseBoxes = [];
  const MINE = ['ship', 'skiff', 'rover', 'suit'];
  /** Where you stand: aboard or on a concourse, the room, the spot and the way you face. */
  function standing() {
    const wk = walk.here.walker, r = wk.room;
    return { place: walk.place, room: r ? r.id : null, x: wk.x, y: wk.y, yaw: wk.yaw, pitch: wk.pitch };
  }
  function saveGame() {
    if (!game || !session) return;
    const fl = mm ? pauseFrom : flying; // (under the main menu: what you were doing when it came up)
    saveFlight(jumpSave(session, { savedAt: Date.now() }) || packSession(session, saveExtra(fl)), storage); // (mid-jump: the pre-jump state, continuum.js)
    flightAt = now();
  }
  /** What a save keeps beside the flight: which craft you're in, where you stand aboard, when, a job's checkpoint. */
  function saveExtra(fl = mm ? pauseFrom : flying) {
    return { flying: MINE.includes(fl) ? fl : null, walk: standing(), savedAt: Date.now(), site: session.siteCheckpoint || null };
  }
  /** The flight back as it was saved: the system at that moment, your craft, where you stood. */
  function restore(o) {
    const s = unpackSession(o, data.space);
    s.sky = skyFor(s.seed, s.scene.sys, data.space);
    s.ship.type = s.ship.type || activeShip(profile).type;
    applyShip(s.ship);
    if (s.rover && deployWhy(profile)) { s.rover = null; if (s.suit && s.suit.inRover) s.suit = null; } // (a flight saved before the Beetle was lost on a jump: the career says the bay is empty)
    if (s.rover) s.rover.spec = beetleSpec(s.rover.spec, s.rover.roverKit); // (the Beetle's handling with what's on its deck)
    session = s;
    roverWalk.relink();
    // a clearance (or a pad) this ship doesn't fit, kept from before the pads had sizes: asked for again, or moved
    if (!fitsOwnPad(s.ship)) { if (s.ship.mode === 'docked') placeOnPad(s.scene, s.ship, (padFor(s.scene, s.ship) || PADS[0]).n, { down: true }); else s.ship.dock = null; }
    session.at = portAt();
    hooks.outside = outside;
    lastMode = s.ship.mode;
    const w = o.walk || {}, st = s.scene.station;
    if (w.place && w.place.startsWith('concourse') && st && s.ship.mode === 'docked') walk.setPlace(`concourse:${st.id}`, concourseLayout(st, s.seed));
    else if (w.place && w.place.startsWith('promenade') && spireDocked()) { const sp = spireOf(s.scene); walk.setPlace(`promenade:${sp.id}`, promenadeLayout(sp, s.seed)); }
    else if (w.place && w.place.startsWith('moonpool') && oceanHere()) walk.setPlace(`moonpool:${oceanHere().id}`, moonpoolLayout(oceanHere(), s.seed, moonpoolSea(oceanHere())));
    else if (w.place && w.place.startsWith('keel') && spireDocked()) { const sp = aerostatById(s.scene, s.ship.spireId); if (sp) walk.setPlace(`keel:${sp.id}`, keelLayout(sp, s.seed)); }
    else if (!survey()) enterInterior('seat'); // a shipyard ship: its own rooms (where you stood is put back below)
    else walk.setPlace('ship');
    const wk = walk.here.walker;
    if (w.room && wk.world.rooms[w.room]) { wk.place(w.room, w.x, w.y); wk.yaw = w.yaw || 0; wk.pitch = w.pitch || 0; }
    placeCrew();
    flying = o.flying === 'ship' || (MINE.includes(o.flying) && s[o.flying]) ? o.flying : null;
    if (flying === 'ship') seatWalker();
    helpUntil = 0; // (the help's off at the start: H, F1 or its binding shows it, the pause screen's Help too)
    // saved inside a job on foot: back at its entry, the same encounter from the start
    const cp = o.site, m = cp && (profile.missions || []).find((x) => x.id === cp.id && !x.done);
    if (m) { flying = null; m.tries = Math.max(0, (cp.tries || 1) - 1); goSite(m, cp.from); walk.say('Back at the way in: the job starts over from the entry', 5); }
  }
  /** Where the ship is, in a few words. */
  function whereabouts() {
    const sh = session.ship, sc = session.scene;
    if (sh.mode === 'docked' && sc.station) return `docked at ${sc.station.name}, pad ${sh.dock}`;
    if (sh.mode === 'landed') return sh.atBase ? `down at ${portName(sh.atBase)}` : `down on ${sc.byId[sh.fr.id] ? sc.byId[sh.fr.id].name : 'a world'}`;
    if (sh.mode === 'glide' && sh.glide) return `gliding down to ${sh.glide.name}`;
    return sh.mode === 'gravity' ? 'in gravitational cruise' : sh.mode === 'hyper' ? 'in hyperspace' : 'in normal space';
  }
  /** The start of a visit: the saved flight as you left it, or the first time, a new one from wherever the voyage has the ship. */
  function resume(s) {
    const o = loadFlight(storage);
    if (o) {
      try { restore(o); walk.say(`${session.scene.sys.name}: ${whereabouts()}. The game saves as you go`, 5); return 'restored'; }
      catch (e) { console.warn('terrarium: the saved flight would not load; starting a new one', e); session = null; flying = null; walk.setPlace('ship'); }
    }
    const why = start(s, { fresh: true });
    if (why) { walk.say(why, 4); return null; }
    lastMode = session.ship.mode;
    walk.say(`Your ship, ${whereabouts()} in ${session.scene.sys.name}. The helm is on the bridge`, 6);
    save();
    return 'new';
  }
  // in the game, leaving the walk pauses it instead. The ship's cameras (the wanderer's feeds, cycling) aren't on it now:
  // they're to come back as a monitor at the helm. Their way out is kept, behind CAMERAS_ON.
  const CAMERAS_ON = false, CAMERAS = 'WATCH THE WANDERER (CAMERAS)';
  const PAUSE = ['RESUME', 'HELP', 'OPTIONS', ...(CAMERAS_ON ? [CAMERAS] : []), ...(game ? ['MAIN MENU'] : [])];
  /** The pause screen and the screens opened from it: the game is held still under each. */
  // (optmenu: the pause menu's OPTIONS page, and its SAVE DATA page; audio: the AUDIO screen; graphics: VIDEO; options: GAME)
  const PAUSED = PAUSED_STATES;
  let pauseNote = null;
  /**
   * Fullscreen on or off. A browser lets a page go fullscreen only from a click, a touch or a key (a controller's
   * buttons don't count): turned down, the pause screen says so and the next touch or key does it.
   */
  function toggleFullscreen() {
    platform.toggleFullscreen().then((r) => {
      if (r === 'unsupported') { pauseNote = 'This browser has no fullscreen: install the app or add the page to the home screen instead'; return; }
      pauseNote = null;
      if (r === 'denied') { pauseNote = 'Tap the screen or press a key to go fullscreen'; afterGesture(() => platform.enterFullscreen().then((r2) => { if (r2 === 'on') pauseNote = null; })); }
    });
  }
  /** Something a browser lets happen only from a click, a touch or a key (a controller's buttons don't count): done at the next one. */
  function afterGesture(fn) {
    const once = () => { window.removeEventListener('pointerdown', once, true); window.removeEventListener('keydown', once, true); fn(); };
    window.addEventListener('pointerdown', once, true); window.addEventListener('keydown', once, true);
  }
  let ctlUi = null, pauseFrom = null;
  // the main menu (src/ui/mainmenu.js), the first thing seen in the game: its state while it's up or a screen opened
  // from it is (null otherwise), when it came up (its fade in), its backdrop (src/flight/menuscene.js: made when first
  // shown), and a note it shows for a while
  let mm = null, mmAt = 0, menuView = null;
  /** Where the settings screens go back to: the main menu if they were opened from it, else the pause screen. */
  const backTo = () => (mm ? 'menu' : 'optmenu');
  /** A line for the player: under the main menu, on it (the walk's own toasts don't show there); and as ever. */
  const tell = (text, secs = 3) => { const m = mm || (flying === 'optmenu' && om); if (m) { m.note = text; m.noteUntil = now() + secs; } walk.say(text, secs); };
  hooks.leave = () => { if (!game || !session) return false; pauseSel = 0; pauseFrom = null; flying = 'pause'; save(); return true; };
  /** The game's progress to a file (the career, the fleet, the discoveries, the flight and any on-foot checkpoint). */
  function exportSave() {
    save();
    const blob = new Blob([buildGameExport(storage)], { type: 'application/json' }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `space-wanderer-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    tell('Progress exported to a file', 3);
  }
  /** A file exported before, in place of this game (asked first: it replaces it), then the game started from it. */
  function importSave() {
    const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json,application/json';
    inp.onchange = () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      f.text().then((txt) => {
        const r = readGameExport(txt);
        if (!r.ok) return tell(`That file won't load: ${r.why}`, 5);
        if (!window.confirm('Replace this game with the one in the file? This game\'s progress is lost unless you exported it.')) return;
        frozen = true; // (this game isn't saved over the one just put in place as the page goes)
        applyGameExport(r, worldStore(store)); markAboardOnce(sessionStore()); location.reload();
      });
    };
    inp.click();
  }
  /** Out of the pause: back to whatever you were doing (at the helm, in the skiff, walking). */
  function unpause() { om = null; flying = pauseFrom && (pauseFrom === 'ship' || (session && session[pauseFrom])) ? pauseFrom : null; pauseFrom = null; if (flying === 'ship') seatWalker(); }
  // ── the main menu (src/ui/mainmenu.js: its items and pages; src/flight/menuscene.js: what's behind it) ──
  /** The tab's session store (the once-only mark for going straight aboard after a reload), if the browser lets us. */
  const sessionStore = () => { try { return window.sessionStorage; } catch { return null; } };
  /** Up: the game held still under it as under the pause (saved first), what you were doing kept for CONTINUE. */
  function showMenu() {
    if (!game) return false;
    if (!PAUSED.includes(flying)) pauseFrom = flying;
    flying = 'menu'; panel = null; om = null;
    mm = newMenu({ newCareer: true, has: menuHas }); mmAt = now();
    if (movedNote) { mm.note = movedNote; mm.noteUntil = now() + 12; }
    if (platform.updateReady()) { mm.note = UPDATE_NOTICE; mm.noteUntil = now() + 3600; } // (a newer version is waiting: said until it's applied)
    backFromDev(mm);
    save();
    return true;
  }
  /**
   * Coming back from a developer page (its BACK TO GAME, dev/backbar.js: ?menu=developer&from=<its address>): the menu opens on the
   * DEVELOPER list with that page picked. Once: the address is tidied after, so a reload shows the plain menu.
   */
  function backFromDev(m) {
    const q = new URLSearchParams(location.search);
    if (q.get('menu') !== 'developer') return;
    const norm = (u) => String(u || '').replace(/index\.html$/, ''), from = norm(q.get('from'));
    m.page = 'developer'; m.sel = Math.max(0, menuItems(m).findIndex((it) => it.url && norm(it.url) === from));
    q.delete('menu'); q.delete('from');
    try { history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : '') + location.hash); } catch { /* the address stays: harmless */ }
  }
  // whether each developer page is in this build (true or false once asked, nothing before: asked once a load, when
  // the page's item is first picked or chosen, so a build without a page logs no missing page at every boot)
  const devOk = {}, devAsk = {}, devOffline = {}; // (devOffline: no answer at all: the page needs a connection, as the installed app has the game and not these)
  function devCheck(pg) {
    if (!devAsk[pg.id]) {
      devAsk[pg.id] = fetch(new URL(pg.url, location.href).href, { method: 'HEAD', cache: 'no-store' })
        .then((r) => pageThere(r.status), () => { devOffline[pg.id] = true; return false; })
        .then((ok) => { devOk[pg.id] = ok; return ok; });
    }
    return devAsk[pg.id];
  }
  /** A developer page (AUDIO TESTS, SHIP TESTER, ...): the game saved and the page opened in its place; a note instead if the build has none. */
  function openDev(pg) {
    devCheck(pg).then((ok) => {
      if (!mm || flying !== 'menu') return; // (left the menu while it was asked)
      if (!ok) { tell(devMissing(pg, devOffline[pg.id]), 4); return; }
      save(); location.assign(new URL(pg.url, location.href).href);
    });
  }
  /** Where you are, said again (the menu kept it from showing when the game was picked up). */
  function welcome() {
    if (session) walk.say(`${session.scene.sys.name}: ${whereabouts()}. The game saves as you go`, 5);
    if (movedNote) { walk.say(movedNote, 6); movedNote = null; } // (once: a career moved from the old galaxy)
  }
  /** CONTINUE: back to what you were doing, as the game was when it loaded (or when the pause screen left it). */
  function continueGame() { mm = null; unpause(); welcome(); }
  /**
   * A new career (asked, and offered an export, first): the career cleared (mainmenu.js startNewCareer), so the next load
   * starts one in the Milky Way, and the game loaded again, straight aboard.
   */
  function newCareerNow() {
    frozen = true;
    startNewCareer(store);
    markAboardOnce(sessionStore());
    location.reload();
  }
  /** A key on the main menu, and what its item does. */
  function menuNav(k) { menuDo(mainMenuKey(mm, k)); }
  function menuDo(a) {
    if (!a || !mm) return;
    if (a === 'continue') continueGame();
    else if (a === 'newCareer') newCareerNow();
    else if (devPage(a)) openDev(devPage(a));
    else if (sceneOfAction(a) != null) { if (menuView) menuView.switchTo(sceneOfAction(a), now() - mmAt); } // (MENU SCENES: the backdrop fades out and the chosen scene in)
    else optionDo(a);
  }
  /** DEVELOPER, GPU DIAGNOSTICS: the card's limits and the shaders' build times into a text file (the desktop build's reports folder, or a download), and where it went on screen. */
  function saveGpuDiagnostics() {
    import('../render/gpu/diagnostics.js').then(async (D) => {
      try { (await import('../render/gpu/context.js')).gpuDevice(); } catch { /* no card to ask */ }
      const r = await D.saveDiagnostics(platform);
      tell(r.ok ? (r.path ? `GPU diagnostics saved: ${r.path}` : `GPU diagnostics saved as ${r.name}`) : 'GPU diagnostics could not be saved', 6);
    }).catch(() => tell('GPU diagnostics could not be saved', 4));
  }
  /** DEVELOPER, GRAPHICS BACKEND: shows the ANGLE backend in use (the line under the row) and each press picks the next one (AUTO, OPENGL, D3D11, ...), saved by the shell for the next start. */
  let backendInfo = null;
  const refreshBackend = () => { if (platform.gpuBackend) platform.gpuBackend.status().then((s) => { backendInfo = s; }); };
  refreshBackend();
  function pickGpuBackend() {
    if (!platform.gpuBackend || !backendInfo) { tell('GRAPHICS BACKEND: THE DESKTOP BUILD CHOOSES IT', 4); return; }
    const want = nextPick(backendInfo);
    platform.gpuBackend.set(want).then((s) => { if (s && s.ok) { backendInfo = s; tell(`GRAPHICS BACKEND: ${backendName(want)}. RESTART TO APPLY`, 6); } else tell('GRAPHICS BACKEND COULD NOT BE SAVED', 4); });
  }
  /** DEVELOPER, RETRY SKIPPED GPU PASSES: forget the passes kept as too slow on this card and prepare them again (the processor draws meanwhile); says how many. */
  function retryGpuPasses() {
    import('../render/gpu/context.js').then((C) => {
      const r = C.retrySkippedGpuPasses();
      tell(r.retried.length ? `Preparing ${r.retried.length} skipped GPU pass${r.retried.length === 1 ? '' : 'es'} again: ${r.retried.join(', ')}` : r.cleared ? `${r.cleared} kept skip${r.cleared === 1 ? '' : 's'} forgotten: they are tried at the next start` : 'No GPU pass is skipped', 6);
    }).catch(() => tell('The skipped GPU passes could not be retried', 4));
  }
  /** What the options' items do (the main menu's OPTIONS page and the pause menu's the same): their screens, FULLSCREEN, the progress export and import. */
  function optionDo(a) {
    if (a === 'audio') { flying = 'audio'; audSel = 0; }
    else if (a === 'video') { flying = 'graphics'; gfxSel = 0; }
    else if (a === 'game') { flying = 'options'; optSel = 0; fetchCommit(); }
    else if (a === 'controls') { flying = 'controls'; ctlUi = newControlsUi(); }
    else if (a === 'benchRun') benchStart();
    else if (a === 'gpuDiag') saveGpuDiagnostics();
    else if (a === 'gpuRetry') retryGpuPasses();
    else if (a === 'gpuBackend') pickGpuBackend();
    else if (a === 'fullscreen') toggleFullscreen();
    else if (a === 'export') exportSave();
    else if (a === 'import') importSave();
    else if (a === 'storage') askPersist();
    else if (a === 'install') installApp();
    else if (a === 'update') { save(); platform.applyUpdate(); }
    else if (a === 'exit') { save(); platform.quit(); }
  }
  // ── the app around the game (src/platform.js): installing it, updates, quitting, and whether the saved game is safe from eviction ──
  /** Which of the menu's conditional items show: read live, so one appearing (the browser offers to install, an update lands) shows at once. */
  const menuHas = { get update() { return platform.updateReady(); }, get install() { return platform.canInstall(); }, get exit() { return platform.canQuit(); }, get dev() { return platform.hasDevPages ? platform.hasDevPages() : true; }, get storage() { return platform.canPersist(); } };
  let storageOn = null, storageAt = -99;
  /** The saved game's storage, as the browser has it (asked again every few seconds while the line shows). */
  const storageLine = () => {
    if (now() - storageAt > 3) { storageAt = now(); platform.persisted().then((v) => { storageOn = v; }); }
    return `STORAGE: ${storageOn ? 'PERSISTENT' : 'BEST-EFFORT'}`;
  };
  /** A conditional item's label, as it is now (FULLSCREEN and STORAGE say how they stand). */
  const itemLabel = (it, fsOn) => (it.id === 'fullscreen' ? `FULLSCREEN: ${fsOn ? 'ON' : 'OFF'}` : it.id === 'storage' ? storageLine() : it.label);
  function askPersist() {
    platform.persist().then((ok) => { storageOn = ok; tell(ok ? 'The browser will keep this game' : 'The browser keeps this game as it can: export it now and then', 5); });
  }
  /** INSTALL APP: the browser's own prompt (it takes a click or key: a controller's button is turned down, so the next click or key does it). */
  function installApp() {
    const go = () => platform.promptInstall().then((r) => {
      if (r === 'denied') { tell('Press a key or click to install', 5); afterGesture(go); } else if (r === 'accepted') tell('Installed: open it from your desktop or Start menu', 6);
    });
    go();
  }
  // the app says when a newer version is ready: once in the walk's toast and the menu's note, and the main menu's RESTART TO UPDATE
  let updateTold = false;
  platform.onChange(() => { if (platform.updateReady() && !updateTold) { updateTold = true; tell(UPDATE_NOTICE, 10); } });
  if (platform.updateReady()) updateTold = true;
  // the pause menu's OPTIONS (and under it SAVE DATA): the main menu's pages, as a menu of their own (om), BACK to the pause
  let om = null, optBoxes = [];
  function hubKey(k) {
    const a = mainMenuKey(om, k);
    if (a === 'leave') { om = null; flying = 'pause'; } else if (a) optionDo(a);
  }
  /** The backdrop, on the picture: made the first time (the staged scene), drawn as the clock goes. */
  function menuBackdrop(ctx) {
    if (!menuView) menuView = new MenuBackdrop(data.space, { search: location.search, store: (() => { try { return platform.storage; } catch { return null; } })() });
    menuView.draw(ctx, now() - mmAt, { gpu: gfxLive.renderer.path === 'gpu' });
  }
  /** The game's name and the menu's page over it; the foot, where the saved game is. */
  function drawMainMenu(ctx) {
    const fsOn = platform.isFullscreen();
    const picked = pickedDevPage(mm);
    if (menuView) mm.scene = menuView.fade ? menuView.fade.to : menuView.pick.index; // (the scene list marks the one showing, or on its way)
    const here = menuItems(mm)[mm.sel];
    if (picked && devOk[picked.id] === undefined) devCheck(picked); // (a developer page picked: dimmed at once if the build has none)
    const items = menuItems(mm).map((it) => (it.id === 'fullscreen' || it.id === 'storage' ? { ...it, label: itemLabel(it, fsOn) } : devOk[it.id] === false ? { ...it, off: true } : it));
    const note = mm.note && now() < (mm.noteUntil || 0) ? mm.note : pauseNote;
    drawMenu(ctx, { items, sel: mm.sel, page: mm.page, boxes: menuBoxes(mm), desc: picked ? (devOk[picked.id] === false ? devMissing(picked, devOffline[picked.id]) : picked.desc) : mm.page === 'developer' && here && here.id === 'gpuBackend' ? backendLine(backendInfo, angleBackendOf(gfxLive.renderer.gpu)) : mm.page === 'developer' && here && here.desc ? here.desc : null, note: note ? String(note).toUpperCase().slice(0, 70) : null, foot: session ? `${session.scene.sys.name}: ${whereabouts()}`.toUpperCase().slice(0, 70) : null, t: now() - mmAt });
  }
  function pauseKey(k) {
    if (k === 'ArrowUp') pauseSel = (pauseSel + PAUSE.length - 1) % PAUSE.length;
    else if (k === 'ArrowDown') pauseSel = (pauseSel + 1) % PAUSE.length;
    else if (k === 'Escape' || k === 'p') unpause();
    else if (k === 'Enter' || k === 'e' || k === ' ') {
      if (pauseSel === 0) unpause();
      if (pauseSel === 1) { unpause(); walk.here.view.helpUntil = now() + 12; helpUntil = now() + 12; }
      if (PAUSE[pauseSel] === 'OPTIONS') { om = newMenu({ root: 'options', has: menuHas }); flying = 'optmenu'; }
      if (PAUSE[pauseSel] === 'MAIN MENU') showMenu();
      if (PAUSE[pauseSel] === CAMERAS) { flying = null; pauseFrom = null; walk.exit(true); if (onCameras) onCameras(); }
    }
  }
  // the options: the UI's size, invert Y on foot and flying
  let optSel = 0, optionBoxes = [];
  /**
   * The game's version: the latest commit on the repository's main branch, asked of GitHub (once a session, again on
   * Enter), whatever it changed, so a new push shows here as soon as it lands. Its short hash, and when and what.
   */
  const commitInfo = { text: '...', note: 'THE LATEST COMMIT ON GITHUB', at: 0 };
  function fetchCommit(again = false) {
    if (commitInfo.busy || (commitInfo.at && !again)) return;
    commitInfo.busy = true; commitInfo.text = '...';
    fetch('https://api.github.com/repos/EmptyFishTank-JB/space-wanderer/commits/main', { headers: { Accept: 'application/vnd.github+json' } })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((j) => {
        const when = new Date(j.commit.committer.date), msg = String(j.commit.message).split('\n')[0];
        const ago = Math.max(0, (Date.now() - when.getTime()) / 60000), agoS = ago < 60 ? `${Math.round(ago)} MIN AGO` : ago < 48 * 60 ? `${Math.round(ago / 60)} H AGO` : `${Math.round(ago / 1440)} DAYS AGO`;
        commitInfo.text = String(j.sha).slice(0, 7).toUpperCase();
        commitInfo.note = `${agoS}: ${msg}`.toUpperCase().slice(0, 52);
        commitInfo.at = Date.now();
      })
      .catch(() => { commitInfo.text = 'OFFLINE'; commitInfo.note = 'GITHUB NOT REACHED: ENTER TO TRY AGAIN'; commitInfo.at = Date.now(); })
      .finally(() => { commitInfo.busy = false; });
  }
  /** The options' invert rows: each id is the controls' own setting of that name, on or off. */
  const INVERTS = ['invertWalk', 'invertFly', 'invertFlyX', 'invertLookX', 'invertLookY', 'invertChaseX', 'invertChaseY', 'hints']; // (hints: HINTS, the idle next-action line: a switch like the inverts, ON by default)
  function optionsKey(k) {
    const N = OPTION_ROWS.length, id = (OPTION_ROWS[optSel] || OPTION_ROWS[N - 1]).id;
    if (k === 'ArrowUp') optSel = (optSel + N - 1) % N;
    else if (k === 'ArrowDown') optSel = (optSel + 1) % N;
    else if (k === 'Escape' || k === 'p' || k === 'Backspace') { flying = backTo(); return; }
    else if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'Enter' || k === 'e' || k === ' ') {
      const d = k === 'ArrowLeft' ? -1 : 1, side = k === 'ArrowLeft' || k === 'ArrowRight'; // (left and right step the rows with several values; the switches, the version and BACK are A's and B's)
      if (side && !['buttons', 'stickResponse', 'reticle', 'raceMap', 'raceDifficulty', 'rumble'].includes(id)) return;
      if (id === 'buttons') { const i = BUTTON_STYLES.indexOf(controls.buttons || 'auto'); controls.buttons = BUTTON_STYLES[(i + d + BUTTON_STYLES.length) % BUTTON_STYLES.length]; saveControls(); }
      else if (id === 'stickResponse') stepResponse(d);
      else if (id === 'padLayout') { if (pad.unknownLayout) toggleTrust(); }
      else if (INVERTS.includes(id)) { controls[id] = !controls[id]; saveControls(); }
      else if (id === 'reticle') setReticle(RETICLES[(RETICLES.indexOf(reticle()) + d + RETICLES.length) % RETICLES.length]);
      else if (id === 'raceMap') { const L = ['auto', '2d', '3d']; controls.raceMap = L[(L.indexOf(controls.raceMap || 'auto') + d + 3) % 3]; saveControls(); }
      else if (id === 'raceDifficulty') { controls.raceDifficulty = DIFFICULTIES[(DIFFICULTIES.indexOf(controls.raceDifficulty || 'normal') + d + DIFFICULTIES.length) % DIFFICULTIES.length]; saveControls(); }
      else if (id === 'rumble') { stepRumble(d); haptics.fire('preview', 1, { force: true }); }
      else if (id === 'triggerRumble') { toggleTriggerRumble(); haptics.fire('testTrig', 0.6, { force: true }); }
      else if (id === 'testRumble') haptics.test();
      else if (id === 'version') fetchCommit(true);
      else flying = backTo();
    }
  }
  /** What each of the options' rows shows, by its id (OPTION_ROWS). */
  function optionValues() {
    const v = { buttons: (controls.buttons || 'auto') === 'auto' ? `AUTO (${BUTTON_STYLE_NAMES[buttonStyle()]})` : BUTTON_STYLE_NAMES[controls.buttons], reticle: String(reticle() || 'cross').toUpperCase(), raceMap: String(controls.raceMap || 'auto').toUpperCase(), raceDifficulty: DIFFICULTY[difficultyOf(controls.raceDifficulty)].name, stickResponse: controls.response === 'fine' ? 'FINE' : 'LINEAR', padLayout: layoutText() || 'NO PAD', rumble: RUMBLE_LEVELS[controls.rumble] || 'MEDIUM', triggerRumble: !!controls.triggerRumble, testRumble: haptics.status(), version: commitInfo.text };
    for (const id of INVERTS) v[id] = !!controls[id];
    return v;
  }
  // the graphics settings (src/render/graphics.js): the preset, each setting, a row on what a browser can't do, back
  // (gfxTop: the first row in view, when they don't all fit and the list scrolls)
  let gfxSel = 0, gfxTop = 0, gfxBoxes = [];
  /** The GRAPHICS list moved d rows (the wheel, a click on its bar), the picked row kept in view. */
  function graphicsScroll(d) {
    const N = videoRows(hudStyle()).length, fit = gfxBoxes.fit || N;
    gfxTop = Math.max(0, Math.min(N - fit, gfxTop + d));
    gfxSel = Math.max(gfxTop, Math.min(gfxTop + fit - 1, gfxSel));
  }
  /** Whether a graphics row is a plain ON/OFF switch (A's: the D-pad's left and right do nothing there). */
  const isGfxSwitch = (id) => { const r = GFX.find((x) => x.id === id); return !!r && r.values.length === 2 && r.values[0] === false && r.values[1] === true; };
  function graphicsKey(k) {
    const N = videoRows(hudStyle()).length, id = videoRows(hudStyle())[Math.min(gfxSel, N - 1)];
    if (k === 'ArrowUp') gfxSel = (gfxSel + N - 1) % N;
    else if (k === 'ArrowDown') gfxSel = (gfxSel + 1) % N;
    else if (k === 'Escape' || k === 'p' || k === 'Backspace') flying = backTo();
    else if (k === 'ArrowLeft' || k === 'ArrowRight' || k === 'Enter' || k === 'e' || k === ' ') {
      const d = k === 'ArrowLeft' ? -1 : 1, side = k === 'ArrowLeft' || k === 'ArrowRight';
      if (side && (id === 'back' || id === 'bench' || id === 'fps' || id === 'browser' || isGfxSwitch(id))) return; // (left and right step what has several values; A switches an ON/OFF row, and BACK is B's)
      if (id === 'preset') stepPreset(d);
      else if (id === 'back') flying = backTo();
      else if (id === 'bench') benchStart();
      else if (id === 'fov') stepFov(d);
      else if (id === 'uiSize') stepUiSize(d);
      else if (id === 'screen') setScreenFit(SCREEN_FITS[(SCREEN_FITS.indexOf(screenFit()) + d + SCREEN_FITS.length) % SCREEN_FITS.length]);
      else if (id === 'fps') setFpsShown(!fpsShown());
      else if (id === 'hudStyle') { stepHudStyle(d); gfxSel = Math.min(gfxSel, videoRows(hudStyle()).length - 1); }
      else if (id === 'visorCompass') stepVisorCompass(d);
      else if (id === 'visorRadar') stepVisorRadar(d);
      else if (id !== 'browser') stepGfx(id, d);
    }
  }
  // ── the in-game benchmark (src/bench/): RUN BENCHMARK on the VIDEO screen and the DEVELOPER page. Loaded when first run; the game is held still (the 'bench' state) while its tour draws ──
  let bench = null, benchBack = 'graphics', benchScreen = null;
  function benchStart() {
    if (flying === 'bench' || !session) return;
    benchBack = flying; flying = 'bench'; bench = null;
    Promise.all([import('../bench/live.js'), import('../bench/screen.js')]).then(([L, S]) => {
      if (flying !== 'bench') return;
      benchScreen = S;
      bench = L.createLiveBench({ renderer, data, platform, post: (cam) => ({ ...postOpts(session.ship, cam), dof: 0 }) });
      bench.start();
    }).catch((e) => { console.warn('benchmark: could not start', e); bench = null; flying = benchBack; });
  }
  function benchKey(k) {
    if (!bench) { if (k === 'Escape') flying = benchBack; return; } // (still loading its code: B leaves)
    if (bench.key(k) === 'leave') { bench = null; flying = benchBack; }
  }
  function benchFrame(ctx, ui) {
    if (!bench) { rect(ctx, [0, 0, 0], 0, 0, FW, FH, 1); return; }
    bench.frame(ctx, ui);
    onPanel(ui, () => benchScreen.drawBench(ui, benchScreen.screenState(bench)), 0);
  }
  const HUD_STYLE_NOTES = { classic: 'THE HUD AS IT WAS: THE DASHBOARD ALONG THE FOOT. LEFT/RIGHT PICKS A STYLE', console: 'A COCKPIT CONSOLE ALONG THE FOOT, LAMPS ON ITS LIP, A RAIL ACROSS THE TOP', visor: 'A HELMET VISOR: ARCS ON ITS RIM, CARDS WHEN THERE IS NEWS, LOUDER WITH DANGER', cluster: 'TWO COLUMNS OF TITLED TILES: SHIP, ARMS, MODULES / TARGET, NAV, MISSION', halo: 'A RING ROUND THE NOSE; CONTACTS ON A BEARING RING; BUSIER WITH DANGER' };
  /** The GRAPHICS screen's rows by id: each its label, its value and its note (some saying what it comes to here, now). */
  function graphicsRows() {
    const rows = {}, rs = gfx('renderScale'), preset = presetOf(), hz = Math.round(gfxLive.hz), px = (s) => `${Math.round(FW * s)}X${Math.round(FH * s)}`; // (X: the pixel font has no ×)
    rows.preset = { label: 'PRESET', value: preset, note: preset === 'CUSTOM' ? 'CUSTOM: SET ROW BY ROW. LEFT/RIGHT PICKS LOW, MEDIUM, HIGH OR ULTRA' : 'SETS THE NINE ROWS UNDER IT. THE ROWS BELOW THE LINE ARE YOURS TO SET' };
    for (const r of GFX) rows[r.id] = { label: r.label, value: gfxName(r.id), note: r.note };
    if (rs === 'auto') { rows.renderScale.value = `AUTO ${gfxLive.scale}X`; rows.renderScale.note = `AUTO: AS SHARP AS KEEPS THE FRAMES COMING, 1X TO 3X (NOW ${gfxLive.scale}X, ${px(gfxLive.scale)})`; }
    else rows.renderScale.note = rs > 1 ? `${rs}X: ${px(rs)}, ${rs * rs}X THE PIXELS TO DRAW: SHARPER, SLOWER` : 'THE GAME\'S OWN 320X180 PIXELS. MORE ARE SHARPER, AND SLOWER';
    if (hz && gfxLive.ms < 900 / hz) rows.fpsCap.note = `AT MOST 30 OR 60 FRAMES A SECOND, OR AS MANY AS THE SCREEN SHOWS (THIS ONE ${hz} HZ)`;
    if (gfx('dither') && gfx('palette') === 'off') rows.dither.note = 'NO PALETTE: A LIGHT DITHER, 32 SHADES A CHANNEL, SEEN IN SMOOTH SHADING';
    // the renderer: GPU asked for but the processor drawing (no WebGL2, the card lost, ...), and why, in the note
    rows.renderer.value = gfx('renderer') === 'gpu' && gfxLive.renderer.path !== 'gpu' ? 'GPU (OFF)' : gfxName('renderer');
    rows.renderer.note = rendererNote(gfx('renderer'), gfxLive.renderer) + (gfxLive.renderer.path === 'gpu' && angleBackendOf(gfxLive.renderer.gpu) ? ` · ${angleBackendOf(gfxLive.renderer.gpu).toUpperCase()}` : ''); // (the ANGLE backend the card runs on: D3D11, OPENGL...)
    // the display's rows, from the old general options (the UI's size, how the picture fills the screen, the FPS counter)
    const sf = SCREEN_FIT_NAMES[screenFit()];
    rows.fov = { label: 'FIELD OF VIEW', value: fovText(), note: fovIsDefault() ? 'HOW WIDE THE 3D VIEWS SEE: 60 TO 110 DEGREES. THE GAME\'S OWN IS 71.6' : 'HOW WIDE THE 3D VIEWS SEE: 60 TO 110, STEPS OF 5. THE GAME\'S OWN IS 71.6' };
    const steps = uiStepsNow(); // (UI SIZE: the steps the render scale's grid offers: src/render/ui.js)
    rows.uiSize = { label: 'UI SIZE', value: uiStep() === UI_FINE ? 'FINE' : `${Math.round(uiSizeShown() * 100)}%`, note: `HOW BIG THE MENUS, THE HUD AND THE PANELS ARE: ${steps.length} SIZES AT ${UI.RS_HUD}X${steps.length < 2 ? ' (THIS SCREEN HAS NO FINER)' : ''}` };
    rows.screen = { label: 'SCREEN', value: sf, note: sf === 'FILL SCREEN' ? 'THE WHOLE SCREEN, THE PICTURE STRETCHED TO IT' : sf === 'PIXEL PERFECT' ? 'EVERY PIXEL THE SAME SIZE, BLACK BARS ROUND IT' : 'AS BIG AS FITS, ITS SHAPE KEPT' };
    rows.fps = { label: 'FPS COUNTER', value: fpsShown() ? 'ON' : 'OFF', note: 'FRAMES A SECOND, AT THE TOP OF THE SCREEN' };
    rows.hudStyle = { label: 'HUD STYLE', value: HUD_STYLE_NAMES[hudStyle()], note: HUD_STYLE_NOTES[hudStyle()] };
    rows.visorCompass = { label: 'VISOR COMPASS', value: VISOR_OPTION_NAMES[visorCompass()], note: { oval: 'THE VISOR OVAL IS THE COMPASS: MIDDLE AHEAD, THE RIM 90 DEGREES OFF', ball: 'A SMALL COMPASS BALL BESIDE THE TARGET\'S HOLOGRAM', both: 'THE OVAL COMPASS AND THE SMALL BALL TOGETHER' }[visorCompass()] };
    rows.visorRadar = { label: 'VISOR RADAR', value: VISOR_OPTION_NAMES[visorRadar()], note: { scope: 'THE RADAR SCOPE AT THE FOOT', rim: 'CONTACTS AS TICKS ON THE RIM. THE SCOPE STAYS IN GRAVITATIONAL CRUISE', both: 'THE SCOPE AND THE TICKS ON THE RIM' }[visorRadar()] };
    rows.bench = { label: 'RUN BENCHMARK', value: null, note: 'A FIXED 2 MINUTE TOUR OF THE HEAVY SCENES ON THIS CARD, THEN A REPORT FILE TO SEND. B OR START CANCELS' };
    rows.browser = { label: 'NOT IN A BROWSER', value: null, note: NOT_HERE };
    rows.back = { label: 'BACK', value: null, note: null };
    return rows;
  }
  // ── AUDIO: the volume levels (src/audio/volume.js), on the engine's graph at once, the mute the M key's ──
  let audSel = 0, audioBoxes = [], audDrag = false;
  /** The AUDIO screen's rows by id: a slider's fraction and its percent, the mute ON or OFF. */
  function audioValues() {
    const lv = audio ? audio.levels : {}, v = { mute: !!(audio && audio.muted) };
    for (const c of CHANNELS) v[c.id] = { slider: fractionOf(lv[c.id] ?? 100), text: levelText(lv[c.id] ?? 100) };
    return v;
  }
  /** A level set (a key, or the pointer on the track), with a click to hear it by when it's the effects' or the master's. */
  function setVolume(id, to) {
    if (!audio || audio.levels[id] === to) return;
    audio.setLevel(id, to);
    if (id === 'master' || id === 'effects') sound.play('beep', { k: 0.6 });
  }
  function audioDo(k) {
    const r = audioKey(audSel, k, { levels: audio ? audio.levels : {} });
    audSel = r.sel;
    if (r.set) setVolume(...r.set);
    if (r.mute && audio) audio.setMuted(!audio.muted);
    if (r.back) flying = backTo();
  }
  let onCameras = null;
  if (game) walk.view.escLabel = 'PAUSE';
  window.addEventListener('pagehide', () => save());
  document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });

  // ───────── ports, targets, missions ─────────
  const portList = () => ports(session.scene);
  const portName = (id) => (portList().find((p) => p.id === id) || { name: id }).name;
  /** Where a port is in the world right now (km). */
  function portPoint(id) {
    const sc = session.scene;
    const st = stationsOf(sc).find((x) => x.id === id);
    if (st) return st.c;
    if (String(id).startsWith('spire:')) { const sp = aerostatById(sc, String(id).slice(6)); return sp ? spireWorld(sc, sp).p : null; }
    const b = sc.bases.find((x) => x.id === id);
    if (!b) return null;
    const body = sc.byId[b.bodyId];
    return v3.add(body.c, v3.mul(fromBody(body, b.nb), body.R + b.h));
  }
  /**
   * The station the flight works with (scene.station: docking, its pads and slot, its traffic and guns) is the
   * nearest of the system's: as you fly nearer another than the one it has (well nearer: no flicking between two),
   * it takes that one; never while you're inside one, docked, or the docking computer's taking you in. The target
   * goes with it (the one worked with is 'station'; each other by its port id), and a pad cleared at the other is off.
   */
  function nearestStation() {
    const sc = session.scene, list = stationsOf(sc), sh = session.ship;
    if (list.length < 2 || !sc.station || sh.fr.kind === 'station' || sh.mode === 'docked' || session.ap) return;
    const me = W(session[flying] || sh).p;
    let best = sc.station, bd = v3.len(v3.sub(sc.station.c, me));
    for (const st of list) { const d = v3.len(v3.sub(st.c, me)); if (d < bd * 0.7) { best = st; bd = d; } }
    if (best === sc.station) return;
    const old = sc.station;
    sc.station = best;
    if (session.target === 'station') session.target = old.id; else if (session.target === best.id) session.target = 'station';
    if (sh.dock && !sh.dockBase) sh.dock = null;
    sh.queue = null; // (the line is a station's own)
  }
  /** Once a career: word of Mavis 1102, the painted red giant (authored.js), bookmarked on the galaxy map, with where it is. */
  function markMavis() {
    profile.mavisMarked = true;
    const e = mavisEntry(session.seed, data.space);
    if (!e) return;
    const ly = Math.hypot(...e.pos.map((v, i) => v - sysPos(session.systemId)[i]));
    const b = { sys: e.id, sysName: systemName(session.seed, e.id), pos: e.pos, id: e.body, name: MAVIS.name, kind: 'world' };
    if (!isBookmarked(profile, b.sys, b.id)) toggleBookmark(profile, b);
    comm('Survey office', `Worth the trip: ${MAVIS.name}, a deep red gas giant in ${b.sysName}, ${ly < 0.05 ? 'this system' : `${ly.toFixed(1)} ly from here`}. Bookmarked on your galaxy map; search ${MAVIS.name.toUpperCase()} to find it.`);
    save();
  }
  /** The port the ship is at: docked at the station, or down on a settlement's pad. */
  function portAt() {
    const sh = session.ship, sc = session.scene;
    if (sh.mode === 'docked' && sh.fr.kind === 'station' && sc.station) return sc.station.id;
    if (sh.mode === 'landed' && sh.atBase) return sh.atBase;
    if (sh.mode === 'landed' && sh.atSpire && sh.dockSpire && (sh.tubeT || 0) >= 1) { const sp = aerostatById(sc, sh.spireId || 'sagan'); if (sp) return `spire:${sp.id}`; } // (once the boarding tube's on)
    return null;
  }
  const missionHere = (m) => (m.kind === 'delivery' ? m.dest.system === session.systemId : m.system === session.systemId);
  const missionsHere = () => profile.missions.filter(missionHere);
  /** What the board needs to offer the new kinds: the ores, the war, the ports in reach in other systems, what's made here, the hold. */
  function missionCtx() {
    const seed = session.seed, sys = session.systemId;
    if (!session.nearbyPorts || session.nearbyPorts.sys !== sys) {
      const list = neighbors(seed, session.scene.sys.pos, 25, data.space).filter((x) => x.id !== sys).map((x) => ({ x, st: stationIn(seed, x.id, data.space) })).filter((o) => o.st)
        .map(({ x, st }) => ({ id: x.id, name: systemName(seed, x.id), portId: st.id, portName: st.name, d: Math.hypot(...x.pos.map((v, i) => v - session.scene.sys.pos[i])) })).slice(0, 12);
      session.nearbyPorts = { sys, list };
    }
    const tr = tradeSummary(economiesOf(systemProfile(seed, sys, data.space)));
    return { ores: ORES, war: warIn(seed, sys, data.space), nearby: session.nearbyPorts.list, goods: tr.exports, hold: cargoMax() };
  }
  /** The hold as counts by name (your own cargo, not what a mission's given you to carry). */
  const holdCounts = () => (profile.cargo || []).filter((x) => x.kind !== 'mission').reduce((m, x) => ((m[x.name] = (m[x.name] || 0) + 1), m), {});

  // a hull's outline for the dashboard's holograms: its outer faces only, without the gear, lights and inside (a
  // station's lamps too: its approach beacons run kilometers out and would shrink it to a dot), cached
  const holos = new Map();
  function holoOf(id, mesh, lamps = false) {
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
    const sc = session.scene, v = ortho(v3.sub(ti.p, me.p), me.u), mk = (key, mesh, b) => ({ holo: holoOf(key, mesh), b, v });
    if (id.startsWith('f:')) { const f = session.fighters.find((x) => x.id === id); if (f) return { ...mk(`npc:${f.cls.id}`, npcMesh(f.cls), W(f)), hits: (f.hits || []).map((h) => ({ age: sc.t - h.t, dir: h.dir, shield: h.shield })).filter((h) => h.age >= 0 && h.age < 1.6) }; }
    if (id.startsWith('npc:')) { const n = session.traffic.find((x) => x.id === id); if (n) return mk(`npc:${n.cls.id}`, npcMesh(n.cls), { f: n.f, r: n.r, u: n.u }); }
    if (id.startsWith('sc:')) { const n = (session.scShips || []).find((x) => x.id === id); if (n) return mk(`npc:${n.cls.id}`, npcMesh(n.cls), ortho(n.dir, [0, 0, 1])); }
    const stv = stationById(sc, id);
    if (stv) return mk(`station:${stv.type}`, stationMesh(stv.type), stationFrame(stv, sc.t));
    const base = sc.bases.find((x) => x.id === id);
    if (base) { const body = sc.byId[base.bodyId]; return mk(base.ocean ? 'oceanbase' : 'base', base.ocean ? oceanStationMesh(1) : baseMesh(), { f: fromBody(body, base.f), r: fromBody(body, base.r), u: fromBody(body, base.u) }); }
    if (id.startsWith('spire:')) { const sp = aerostatById(sc, id.slice(6)); if (sp) { const w = spireWorld(sc, sp); return mk(`aero:${sp.kind}`, kindOf(sp).holo(), { f: w.f, r: w.r, u: w.u }); } }
    if (id.startsWith('fauna:')) { const m = faunaOf(id); if (m) return { holo: holoOf(`${m.sp}:${m.frame}`, faunaMesh(m.sp, m.frame), true), b: { f: m.f, r: m.r, u: m.u }, v }; } // (its wings beating, its limbs gripping, its bell pulsing in the hologram too)
    if (id.startsWith('loot:')) { const l = session.loot.find((x) => x.id === id); if (l && l.kind !== 'ore') { const t = session.t * 0.3 + l.t; return mk('canister', canisterMesh(), ortho([Math.cos(t), Math.sin(t), 0.2], [0, 0, 1])); } }
    const b = sc.byId[id];
    // a world or a star as its own surface, the dashboard turning it to a hologram (as big as the panel's room allows)
    // (north up, whichever way you're rolled: the ball turns only as you move round it and as it spins)
    const br = targetBig() ? 15 : 9, vN = b && northUp(v3.sub(ti.p, me.p), b.axis || [0, 0, 1], me.u);
    if (b && b.kind === 'star') return { star: { cls: b.b && b.b.cls, c: b.b && b.b.color ? hex(b.b.color) : [255, 230, 170] }, ball: b.b && (b.b.cls === 'BH' || b.b.cls === 'N') ? null : paintStar(b, br, session.t), ballKey: `star:${br}:${Math.floor(session.t * 4)}`, globe: { b: { axis: vN.u, basis: [v3.mul(vN.f, -1), vN.r, vN.u], spin: -session.t * 0.05 }, cam: vN } }; // (the grid in the frame paintStar paints in: its equator across the middle, turning as its surface does; in the right-handed view the turn about its axis runs the other way)
    if (b) {
      const q = (x) => Math.round(x * 30), key = `${sc.texSeed}:hud:${br}:${[...vN.f, ...vN.u].map(q).join(',')}:${Math.round((b.spin || 0) * 60)}`;
      return { ball: paintBall(b, sc.texSeed, br, vN, v3.mul(b.c, -1), 0.22, key), ballKey: key, globe: { b, cam: vN } };
    }
    return null;
  }
  /**
   * How far a creature is from a point in the world (km), measured in its world's own turning frame: the list is made
   * as the picture's drawn, and by the next step the world has moved on along its orbit (hundreds of meters).
   */
  const faunaDist = (m, worldP) => { const g = session.faunaBody; return g ? v3.len(v3.sub(m.fixed, rotate3(v3.sub(worldP, g.c), g.axis, -g.spin))) : v3.len(v3.sub(m.p, worldP)); };
  /** A creature by its target id (an Aero-glint swarm: the one nearest its middle, standing for it). */
  const faunaOf = (id) => {
    const list = session.fauna || [], m = list.find((r) => `fauna:${r.id}` === id);
    if (m || !id.startsWith('fauna:glint:')) return m;
    const g = id.slice(6), mine = list.filter((r) => r.swarm === g);
    if (!mine.length) return null;
    const c = mine.reduce((s, r) => v3.add(s, v3.mul(r.p, 1 / mine.length)), [0, 0, 0]);
    return { ...mine[0], id: g, p: c, swarm: mine.length };
  };
  /** What the target shows of a ship's subsystems: the five with their integrity and the one picked (sub), and the line for it (subLine: "DRIVES 62%"), if one is. */
  function subFields(f) {
    const id = session.target === f.id ? selSub() : null, v = subView(f, id);
    return { sub: v, subLine: id ? `${subById(id).short} ${v.integ <= 0 ? 'GONE' : `${Math.round(v.integ * 100)}%`}` : null }; // (the short name: the HUD's room is small)
  }
  function targetInfo(id) {
    const sc = session.scene;
    if (!id) return null;
    if (id !== 'station' && id.startsWith('stn:')) { const o = stationById(sc, id); return o ? { name: o.name, kind: 'station', kindLabel: `${(STATION_TYPES[o.type] || STATION_TYPES.drum).name.toLowerCase()} · orbiting ${sc.byId[o.host].name}`, p: o.c, R: 1 } : null; }
    if (id === 'station') return sc.station ? { name: sc.station.name, kind: 'station', kindLabel: `${(STATION_TYPES[sc.station.type] || STATION_TYPES.drum).name.toLowerCase()} · orbiting ${sc.byId[sc.station.host].name}`, p: sc.station.c, R: 0.9 } : null;
    if (wpNum(id) != null) {
      // a surface waypoint (src/flight/waypoint.js): a spot on a world's ground, going round with it; its coordinates and the ground between you and it ride on the target
      const m = markById(wpMarks(), id), body = m && m.sys === session.systemId ? sc.byId[m.body] : null, p = body ? markPos(sc, m) : null;
      return p ? { name: m.name, kind: 'waypoint', kindLabel: `${markText(m, 2)} · ${body.name}`, p, R: 0, wp: m } : null;
    }
    const base = sc.bases.find((b) => b.id === id);
    if (base) return { name: base.name, kind: 'base', kindLabel: `settlement on ${sc.byId[base.bodyId].name}`, p: portPoint(id), R: 0.5 };
    if (id.startsWith('spire:')) { const sp = aerostatById(sc, id.slice(6)); return sp ? { name: sp.name, kind: 'base', kindLabel: `${kindOf(sp).label} · over the clouds of ${sp.body.name}`, p: spireWorld(sc, sp).p, R: 0.6 } : null; }
    if (id.startsWith('loot:')) { const l = session.loot.find((x) => x.id === id); return l ? { name: l.name, kind: 'cargo', kindLabel: l.kind === 'material' ? 'wreck material: scoop it slow and close' : l.kind === 'ore' ? `ore, ${l.value.toLocaleString('en-US')} cr a tonne: scoop it slow and close` : 'a canister: scoop it slow and close', p: toWorld(sc, l.fr, l.p) } : null; }
    if (id.startsWith('f:')) { const f = session.fighters.find((x) => x.id === id); return f ? { name: `${f.cls.name} ${f.name}`, kind: 'ship', kindLabel: f.repo ? 'recovery agent · on a lawful claim' : f.role === 'combatant' ? `${f.faction}${session.czSide ? (f.side === session.czSide ? ' · your side' : ' · enemy') : ''}` : `${f.role}${f.wanted ? ` · wanted ${f.bounty.toLocaleString('en-US')} cr` : ' · clean'}`, p: W(f).p, R: sizeOf(f), shield: f.shield, hull: f.hull, ...subFields(f), hostile: f.role === 'pirate' || (f.role === 'patrol' && wantedHere()) } : null; }
    if (id.startsWith('sc:')) { const n = (session.scShips || []).find((x) => x.id === id); return n ? { name: `${n.cls.name} ${n.name}`, kind: 'ship', kindLabel: `${n.role}, ${n.errand} · in gravitational cruise, ${n.from} to ${n.to}`, p: n.p, R: n.cls.len / 2000 } : null; }
    if (id.startsWith('npc:')) { const n = session.traffic.find((x) => x.id === id); return n ? { name: `${n.cls.name} ${n.name}`, kind: 'ship', kindLabel: `${n.cls.role} · ${n.status}`, p: n.p, R: n.cls.len / 2000 } : null; }
    if (id.startsWith('cz:')) { const z = (session.zones || []).find((x) => x.id === id); return z ? { name: z.name, kind: 'signal', kindLabel: `${z.a} against ${z.b} · near ${z.near}`, p: z.p, R: 0 } : null; }
    if (id.startsWith('fauna:')) { const m = faunaOf(id), S = m && SPECIES[m.sp]; return m ? { name: m.swarm ? 'Aero-glint spawn' : S.name, kind: 'fauna', kindLabel: `fauna · ${m.swarm ? `${m.swarm} spawn, 15-30 cm: few live` : S.label}${m.calling ? ' · calling' : ''}`, p: m.p, R: m.swarm ? 0.012 : S.size / 2000 } : null; }
    if (id.startsWith('poi:')) {
      const q = (session.pois || []).find((x) => x.id === id);
      // the DSCF Charon: "Unidentified signal" until it's made out, its beacon pinging (a pulse on the target's glyph)
      if (q && q.kind === 'relic') { const known = relicKnown(profile, session.systemId, q.relic.id); return { name: relicLabel(q.relic, known), kind: 'signal', kindLabel: relicKindLabel(q.relic, known), p: q.p, R: 0, ping: { level: pingLevel(q.relic, session.t), spread: pingSpread(q.relic, session.t) } }; }
      return q ? { name: q.name, kind: 'signal', kindLabel: `${POI_LABELS[q.kind]} · off ${sc.byId[q.body] ? sc.byId[q.body].name : 'a world'}`, p: q.p, R: 0 } : null; }
    if (id.startsWith('belt:')) { const c = beltClusters(sc).find((x) => x.id === id); return c ? { name: c.name, kind: 'signal', kindLabel: `asteroid cluster · ${c.ice ? 'ice and rock' : 'rock and metal: good mining'}${c.site ? ` · ${c.site.name.toLowerCase()}` : ''}`, p: c.p, R: 0 } : null; }
    if (id.startsWith('res:')) { const st = (session.sites || []).find((x) => x.id === id); return st ? { name: st.name, kind: 'signal', kindLabel: `${st.intensity === 'Hazardous' ? 'hazardous: no police, pirates' : st.intensity === 'High' ? 'high intensity: rich, and pirates' : st.intensity === 'Low' ? 'low intensity: quiet' : 'miners at work'} · in ${st.where || st.ring.name}`, p: st.p, R: 0 } : null; }
    if (id.startsWith('mission:')) {
      const m = profile.missions.find((x) => `mission:${x.id}` === id);
      if (!m || !missionHere(m)) return null;
      if (m.kind === 'cz' && m.stage === 'go') { const z = (session.zones || [])[0]; return z ? { name: z.name, kind: 'mission', kindLabel: `mission: fight for ${m.side} (${m.kills}/${m.need})`, p: z.p, R: 0 } : null; }
      const ns = nextStep(sc, m, portPoint);
      return ns && ns.p ? { name: ns.name, kind: 'mission', kindLabel: ns.kindLabel, p: ns.p, R: ns.R } : null;
    }
    const b = sc.byId[id];
    if (!b) return null;
    // (the star by its class: "K class star · orange dwarf")
    const label = b.kind === 'star' ? `${b.b && b.b.cls ? `${b.b.cls} class ` : ''}star${b.b && b.b.label ? ` · ${String(b.b.label).toLowerCase()}` : ''}` : `${String(b.type || b.kind).replace(/_/g, ' ')}${b.b && b.b.classLabel ? ` · ${b.b.classLabel}` : b.kind === 'moon' ? ' moon' : ''}`;
    return { name: b.name, kind: b.kind, kindLabel: label, p: b.c, R: b.R };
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
  /** The target as the ship's glide wants it (craft.js glideToFor), or null: none, or not one on or in a world. */
  function glideTarget() {
    const id = session.target, ti = id ? targetInfo(id) : null;
    return ti && ti.p ? glideToFor(session.scene, { id, name: ti.name, kind: ti.kind, p: ti.p }) || siteGlideFor(session.scene, { id, name: ti.name, p: ti.p }) : null; // (a site in the rings or a cluster in a belt: a glide in, in open space)
  }
  /** Everything worth flying to, nearest first: { id, name, kind, d, mission? }. */
  function navEntries(from) {
    const sc = session.scene, out = [];
    const add = (id, kind) => { const ti = targetInfo(id); if (ti && ti.p) out.push({ id, name: ti.name, kind, d: v3.len(v3.sub(ti.p, from)), mission: kind === 'mission' }); };
    for (const st of stationsOf(sc)) add(stationKey(sc, st), 'station');
    for (const b of sc.bases) add(b.id, 'settlement');
    for (const sp of aerostatsOf(sc)) add(`spire:${sp.id}`, 'settlement'); // (an aerostat: a port, listed with the settlements)
    for (const b of sc.bodies) if (knownBody(b)) add(b.id, b.kind === 'star' ? 'star' : b.kind === 'moon' ? 'moon' : 'planet');
    for (const n of session.traffic) if (v3.len(v3.sub(n.p, from)) < 200) add(n.id, 'ship');
    for (const n of session.scShips || []) if (v3.len(v3.sub(n.p, from)) < 6e6) add(n.id, 'ship');
    for (const f of session.fighters) add(f.id, f.role);
    for (const l of session.loot) add(l.id, 'cargo');
    for (const m of marksOn(wpMarks(), session.systemId)) add(m.id, 'waypoint');
    for (const m of missionsHere()) add(`mission:${m.id}`, 'mission');
    for (const st of session.sites || []) add(st.id, 'signal');
    for (const c of beltClusters(sc)) add(c.id, 'signal');
    for (const q of session.pois || []) add(q.id, 'signal');
    {
      // fauna near enough to see: each creature, an Aero-glint swarm as one; the nearest few
      const near = [], swarms = new Set();
      for (const m of session.fauna || []) { const d = v3.len(v3.sub(m.p, from)); if (d >= FAUNA_KM) continue; if (m.sp === 'glint') { if (!swarms.has(m.swarm)) { swarms.add(m.swarm); near.push([d, `fauna:${m.swarm}`]); } } else near.push([d, `fauna:${m.id}`]); }
      for (const [, id] of near.sort((a, b) => a[0] - b[0]).slice(0, 8)) add(id, 'fauna');
    }
    for (const z of session.zones || []) add(z.id, 'signal');
    return out.sort((a, b) => a.d - b.d);
  }
  /**
   * Whether a world in this system has been found: the star always; every world in a settled system (its nav beacon
   * has them); elsewhere, one resolved (the full-spectrum scanner, or coming near it), or one with a port. A system
   * no one lives in starts uncharted.
   */
  function knownBody(b) {
    const sc = session.scene;
    if (!b || b.kind === 'star') return true;
    if (sc.station || (sc.stations && sc.stations.length) || sc.bases.length) return true;
    const ch = chartOf(profile, session.systemId);
    return !!(ch && ch.bodies && ch.bodies[b.id] >= 1);
  }
  /** Worlds found by coming near them: within 30 radii (or 200,000 km), resolved as the scanner would. */
  function discoverStep() {
    const sc = session.scene, c = session[flying] || session.ship;
    if (!c || (sc.station || sc.bases.length) || session.t < (session.discoverAt || 0)) return;
    session.discoverAt = session.t + 1;
    const here = W(c).p;
    for (const b of sc.bodies) {
      if (b.kind === 'star' || knownBody(b)) continue;
      if (v3.len(v3.sub(b.c, here)) < Math.max(30 * b.R, 2e5) && chart(profile, session.systemId, b.id, 1, scanOpts())) { comm('Scanner', `Found: ${b.name}, close enough to resolve. ${worldValue(b.type, 1, scanOpts()).toLocaleString('en-US')} cr of data`); save(); }
    }
  }
  // ───────── surface waypoints (src/flight/waypoint.js, wppanel.js) ─────────
  // A mark dropped on a world's ground: from its map (hold the mark button with the reticle where you want it; again over
  // it to clear), typed coordinates, or a settlement from the list. The one in use is the target ('wp:N'): in gravitational cruise the
  // target marker and the drop work as for a settlement, near its world the HUD says how far over the ground and which way.
  const wpMarks = () => session.marks || (session.marks = newMarks());
  /** The mark that's the target, with its world: { m, body }, or null. */
  function activeWp() {
    if (!session || wpNum(session.target) == null) return null;
    const m = markById(wpMarks(), session.target), body = m && m.sys === session.systemId ? session.scene.byId[m.body] : null;
    return body ? { m, body } : null;
  }
  /** Drop a mark on a world at a latitude and longitude and make it the target. Returns it, or null (said why). */
  function dropMark(body, lat, lon, name = null) {
    if (!markable(body)) { say(`${body.name} has no ground to mark`, 2); return null; }
    const r = placeMark(wpMarks(), { sys: session.systemId, body: body.id, lat, lon, name, R: body.R }, 0.05);
    if (!r.ok) { say(r.why === 'full' ? `Marks are full (${MAX_MARKS}): clear one first` : 'That is not a place on the world', 2.4); return null; }
    session.target = r.mark.id; session.wpHit = null;
    say(`${r.fresh ? 'Marked' : 'Waypoint'}: ${r.mark.name}, ${markText(r.mark, 3)}`, 2.6);
    feedback.push({ kind: 'waypointSet', name: r.mark.name, coords: markText(r.mark, 2), said: toast && toast.text }, () => { toast = null; });
    sound.play('beep', { k: 0.8 }); save();
    return r.mark;
  }
  function clearMark(m) {
    removeMark(wpMarks(), m.id);
    if (session.target === m.id) { session.target = null; session.wpHit = null; }
    say(`Mark cleared: ${m.name}`, 1.8); sound.play('beep', { k: 0.5 }); save();
  }
  /** The waypoint, each frame: arrived (on the ground within 50 m) it chimes once and says so; it stays until cleared. */
  function waypointStep() {
    const a = activeWp(), c = session[flying] || session.ship;
    if (!a || !c) { if (session) session.wpHit = null; return; }
    const p = W(c).p, sf = surfaceTo(session.scene, a.m, p);
    if (!sf) return;
    if (arrivedAt(session.scene, a.m, p)) {
      if (session.wpHit !== a.m.id) { session.wpHit = a.m.id; say(`Arrived: ${a.m.name}`, 4); comm('Navigation', `Arrived at ${a.m.name}, ${markText(a.m, 3)}`); sound.play('arrive'); }
    } else if (session.wpHit === a.m.id && sf.d > 0.2) session.wpHit = null; // (well off it again: it chimes again on the way back)
  }
  /** The world's marks and settlements as the panel lists them. */
  function wpItems(b) {
    const c = session[flying] || session.ship, here = c && v3.len(v3.sub(W(c).p, b.c)) < b.R * 3 ? latLonOf(b, W(c).p) : null, dist = (m) => (here ? fmtGround(greatCircle(b.R, here, m).d) : null);
    return [
      ...marksOn(wpMarks(), session.systemId, b.id).map((m) => ({ kind: 'mark', m, name: m.name, text: markText(m, 2), active: session.target === m.id, dist: dist(m) })),
      ...placesOn(session.scene, b).map((pl) => ({ kind: 'place', place: pl, name: pl.name, text: fmtLatLon(pl.lat, pl.lon, 2), dist: dist(pl) })),
    ];
  }
  /** Turn the world's view toward a place on it (as the pick's seek does). */
  function wpSeek(b, lat, lon) {
    const F = panel && panel.focus;
    if (!F) return;
    const d = fromBody(b, dirOf(b, lat, lon));
    F.seekTo = { yaw: Math.atan2(d[0], -d[1]), pitch: Math.max(-1.2, Math.min(1.2, Math.asin(Math.max(-1, Math.min(1, d[2]))))) }; F.seek = true;
  }
  /** The mark button pressed over a world's map: held, a mark is dropped at the reticle (over a mark, cleared); tapped, the list and the entry open. */
  function startWpHold(src) {
    const F = panel && panel.focus;
    if (!F || F.kind === 'port' || panel.wp || panel.wpHold) return; // (the key's repeat: the hold's going already)
    const b = session.scene.byId[F.id], ll = panel.readout && panel.readout.ll;
    if (!b || !markable(b)) return say(`${b ? b.name : 'That'} has no ground to mark`, 1.8);
    const R = Math.max(8, F.rpx || 60), km = (b.R / R) * 6;
    const near = ll ? markNear(wpMarks(), session.systemId, b.id, b.R, ll.lat, ll.lon, km) : null;
    panel.wpHold = { src, t0: now(), k: 0, ll, near, km, action: near ? 'clear' : 'place', done: false, bodyId: b.id };
  }
  function wpHoldStep() {
    const h = panel && panel.wpHold;
    if (!h) return;
    const still = h.src === 'pad' ? cheld('menu.waypoint') : keys.has('g');
    if (!still) { panel.wpHold = null; if (!h.done && now() - h.t0 < TAP_S) openWpPanel(); return; }
    if (h.done) return;
    const at = panel.readout && panel.readout.ll, body = session.scene.byId[h.bodyId];
    if (h.ll && at && body && greatCircle(body.R, h.ll, at).d > h.km * 2) { panel.wpHold = null; return; } // (the globe was turned: no mark)
    if (!h.ll) { panel.wpHold = null; return say('Put the reticle on the ground first', 1.4); }
    h.k = Math.min(1, (now() - h.t0) / HOLD_S);
    if (h.k < 1) return;
    h.done = true;
    if (h.action === 'clear') clearMark(h.near); else dropMark(body, h.ll.lat, h.ll.lon);
  }
  function openWpPanel() {
    const F = panel && panel.focus;
    if (!F || F.kind === 'port') return;
    panel.wp = newWpPanel(); panel.wpHold = null; sound.play('ui', { k: 0.5 });
  }
  const closeWp = () => { panel.wp = null; sound.play('ui', { k: 0.4 }); };
  /** The panel's go: what's typed, parsed and marked. */
  function wpSubmit() {
    const S = panel.wp, b = session.scene.byId[panel.focus.id], ll = parseLatLon(S.q);
    if (!ll) { S.msg = 'Not a place: try 12.5N 101.2W'; sound.play('ui', { k: 0.3 }); return; }
    const m = dropMark(b, ll.lat, ll.lon);
    if (m) { wpSeek(b, m.lat, m.lon); panel.wp = null; }
  }
  /** The list's pick: a mark becomes the target, a settlement is marked; the globe turns to it. */
  function wpPick() {
    const S = panel.wp, b = session.scene.byId[panel.focus.id], it = (panel.wpItems || [])[S.sel];
    if (!it) return;
    if (it.kind === 'mark') { session.target = it.m.id; session.wpHit = null; say(`Target: ${it.m.name}`, 1.6); sound.play('beep', { k: 0.6 }); wpSeek(b, it.m.lat, it.m.lon); panel.wp = null; return; }
    const m = dropMark(b, it.place.lat, it.place.lon, it.place.name);
    if (m) { wpSeek(b, m.lat, m.lon); panel.wp = null; }
  }
  /** A key for the open panel (the keyboard, and the pad's directions as arrows). */
  function wpKey(k) {
    const S = panel.wp, items = panel.wpItems || [], pad2 = pad.connected;
    if (k === 'Escape') return closeWp();
    if (k === 'Tab') { S.focus = S.focus === 'entry' && items.length ? 'list' : 'entry'; return; }
    if (S.focus === 'list') {
      if (k === 'ArrowUp') { if (S.sel <= 0) S.focus = 'entry'; else S.sel--; }
      else if (k === 'ArrowDown') S.sel = Math.min(items.length - 1, S.sel + 1);
      else if (k === 'Enter') wpPick();
      else if ((k === 'Delete' || k === 'x') && items[S.sel] && items[S.sel].kind === 'mark') { clearMark(items[S.sel].m); S.sel = Math.max(0, S.sel - 1); }
      else if (k.length === 1 && entryType(S, k)) S.focus = 'entry'; // (typing goes to the entry)
      return;
    }
    if (k === 'Enter') return wpSubmit();
    if (k === 'Backspace') return entryBack(S);
    if (pad2 && k === 'ArrowLeft') S.kc = Math.max(0, S.kc - 1);
    else if (pad2 && k === 'ArrowRight') S.kc = Math.min(ENTRY_ROWS[S.kr].length - 1, S.kc + 1);
    else if (pad2 && k === 'ArrowUp') S.kr = Math.max(0, S.kr - 1);
    else if (k === 'ArrowDown') { if (pad2 && S.kr < ENTRY_ROWS.length - 1) S.kr++; else if (items.length) S.focus = 'list'; }
    else if (k.length === 1) entryType(S, k);
  }
  /** The controller's pad over the open panel: the D-pad moves, A picks a key or an item, X backs a character out or clears a mark, B closes. */
  function wpPad() {
    const S = panel.wp, items = panel.wpItems || [];
    for (const [id, kk] of [['menu.up', 'ArrowUp'], ['menu.down', 'ArrowDown'], ['menu.left', 'ArrowLeft'], ['menu.right', 'ArrowRight']]) if (cnav(id)) wpKey(kk);
    if (!panel.wp) return;
    if (ctap('menu.choose')) {
      if (S.focus === 'list') wpPick();
      else { const key = entryKey(S); if (key === 'GO') wpSubmit(); else if (key === '<') entryBack(S); else entryType(S, key); }
    }
    if (!panel.wp) return;
    if (ctap('menu.bookmark')) { if (S.focus === 'list') { const it = items[S.sel]; if (it && it.kind === 'mark') { clearMark(it.m); S.sel = Math.max(0, S.sel - 1); } } else entryBack(S); }
    if (ctap('menu.back') || ctap('menu.waypoint')) closeWp();
  }
  /** Whether a thing can be targeted from here: a ship or a canister only within the sensors' reach (TARGET_KM). */
  function lockable(id, from = W(session[flying] || session.ship).p) {
    if (session && session.scene.byId[id] && !knownBody(session.scene.byId[id])) return false; // (a world not found yet)
    if (!/^(npc|f|loot|fauna):/.test(id)) return true;
    const ti = targetInfo(id);
    return !!ti && !!ti.p && v3.len(v3.sub(ti.p, from)) <= TARGET_KM;
  }
  function setTarget(id) {
    const ti = targetInfo(id);
    if (ti && !lockable(id)) return say(`${ti.name}: out of range to target (within ${TARGET_KM} km)`, 1.8);
    session.target = id;
    if (ti) say(`Target: ${ti.name}`, 1.5);
  }
  /** Whatever is nearest the middle of the view (a world counts by its size), as the target. */
  function targetAhead() {
    const cam = session.camTrue || session.cam; // (the middle of the view as the ship points, not as the lagging camera shows it)
    if (!cam) return;
    let best = null, bs = 0.3;
    for (const e of navEntries(cam.p)) {
      const ti = targetInfo(e.id);
      if (!ti || !ti.p || !lockable(e.id)) continue;
      const d = v3.sub(ti.p, cam.p), dist = v3.len(d);
      if (dist < 1e-6) continue;
      const ang = Math.acos(Math.max(-1, Math.min(1, v3.dot(d, cam.f) / dist))) - Math.atan((ti.R || 0) / dist);
      if (ang < bs) { bs = ang; best = e.id; }
    }
    if (best) setTarget(best);
    else if (session.target) { session.target = null; say('Target cleared', 1.2); } // (pressed on nothing: let the target go)
    else say('Nothing there to target', 1.2);
  }
  function cycleTarget(dir) {
    const list = navEntries(W(session[flying] || session.ship).p).map((e) => e.id).filter((id) => lockable(id));
    if (!list.length) return;
    const i = list.indexOf(session.target);
    setTarget(list[(i + dir + list.length) % list.length]);
  }

  // ───────── aboard: the ship's own frame ─────────
  const W = (c) => worldOf(session.scene, c);
  /** A point fixed to the ship (ship frame, m) in the world, km. */
  const shipPoint = (m) => { const s = W(session.ship); return v3.add(s.p, v3.mul(v3.add(v3.add(v3.mul(s.f, m[0]), v3.mul(s.r, m[1])), v3.mul(s.u, m[2])), 0.001)); };
  const onGround = () => session.ship.mode === 'landed' || session.ship.mode === 'docked';
  const bayPoint = () => shipPoint([SKIFF_AT[0], SKIFF_AT[1], onGround() ? BELLY + 1.6 : BELLY - 7]);
  const liftPoint = () => (survey() ? shipPoint([ROVER_AT[0], ROVER_AT[1], BELLY]) : shipPoint(shipType().roverAt || [0, -10, -4]));

  /** Put a craft into the ship's frame of reference at a point fixed to the ship, turned as the ship is. */
  function besideShip(c, m) {
    const sh = session.ship, sc = session.scene;
    c.fr = sh.fr;
    c.p = fromWorld(sc, sh.fr, shipPoint(m));
    c.f = sh.f.slice(); c.r = sh.r.slice(); c.u = sh.u.slice(); c.v = sh.v.slice();
  }

  function boardSkiff(s) {
    if (!session) { const why = start(s); if (why) return walk.say(why, 4); }
    const sh = session.ship;
    if (sh.mode === 'gravity' || sh.mode === 'charging' || sh.mode === 'glide') return walk.say('Drop to normal space before the skiff goes out', 3);
    const k = makeCraft('skiff', [0, 0, 0]);
    besideShip(k, SKIFF_AT);
    k.launch = { t: 0, dur: 3.5, z0: SKIFF_AT[2], z1: onGround() ? BELLY + 1.55 : BELLY - 7 };
    k.mode = 'landed';
    session.skiff = k;
    flying = 'skiff';
    say('The bay lift lowers the skiff out through the doors', 3);
  }
  /** Why the Beetle can't go out where the ship is, or null (beetle.js roverBlockedAt: only onto dry ground). */
  const roverBlocked = () => (session ? roverBlockedAt(session.scene, session.ship) : 'Land on a world first');
  function boardRover(s) {
    loadBeetle(); // (the Blender model's data: a few MB, fetched when the rover first goes out)
    if (!session) { const why = start(s); if (why) return walk.say(why, 4); }
    const sh = session.ship, why = deployWhy(profile) || roverBlocked();
    if (why) return walk.say(why, 3);
    const body = session.scene.byId[sh.fr.id];
    const r = makeCraft('rover', [0, 0, 0]);
    const P = liftPoint(), n = toBody(body, v3.norm(v3.sub(P, body.c)));
    placeOnGround(session.scene, r, body.id, n, sh.f);
    beetleFit(r);
    session.rover = r;
    session.look = null;
    panel = null;
    flying = 'rover';
    say(`The lift sets the ${BEETLE_NAME} down on the ground: ${BEETLE_KITS[r.roverKit].name.toLowerCase()} on its deck`, 3);
    feedback.push({ kind: 'beetleDeployed', kit: BEETLE_KITS[r.roverKit].name, said: toast && toast.text }, () => { toast = null; }); // (the banner says it: the toast goes, the log keeps it)
  }
  /**
   * The mapping probes in flight, a step: each on along its line; one that meets its world's ground maps the cap round
   * where it lands (in the world's own frame, turning with it); once enough is covered, the world's mapped. One that
   * misses is lost past it.
   */
  function probesStep(dt) {
    if (!session.probes || !session.probes.length) return;
    const sc = session.scene;
    session.probes = session.probes.filter((pr) => {
      const b = sc.byId[pr.body];
      if (!b) return false;
      const c = fromWorld(sc, pr.fr, b.c), step = v3.len(pr.v) * dt, d = v3.norm(pr.v), at = hitSphere(pr.p, d, c, b.R);
      if (at && v3.len(v3.sub(at, pr.p)) <= step) {
        // landed: where, in the world's own frame
        const M = session.mapRuns[b.id], n = probesFor(b.R), dirW = v3.norm(v3.sub(toWorld(sc, pr.fr, at), b.c));
        M.impacts.push(toBody(b, dirW));
        const cov = coverage(M.impacts, n, M.view, M.face);
        sound.play('scoop', { k: 0.6 });
        if (cov >= MAPPED && chart(profile, session.systemId, b.id, 2, scanOpts())) {
          comm('Scanner', `Mapped: ${b.name}, ${M.fired} probe${M.fired === 1 ? '' : 's'}${M.fired <= n ? ' (efficient)' : ` (${n} would do)`}. ${worldValue(b.type, 2, scanOpts()).toLocaleString('en-US')} cr of data`);
          save();
        } else say(`${b.name}: ${Math.round(cov * 100)}% mapped`, 1.4);
        return false;
      }
      pr.p = v3.add(pr.p, v3.mul(pr.v, dt)); pr.left -= step;
      return pr.left > 0;
    });
  }
  /** The probes as the renderer draws them: tracers, cyan. */
  const probesSeen = () => (session.probes || []).map((pr) => ({ p: toWorld(session.scene, pr.fr, pr.p), d: v3.norm(dirToWorld(session.scene, pr.fr, pr.v)), len: Math.min(2, v3.len(pr.v) * 0.04), c: [120, 225, 255], big: false }));
  /** The mapping under way on the world targeted, for the HUD: how much is covered, the probes fired and the number it takes. */
  function mapLine() {
    const b = session.target && session.scene.byId[session.target], M = b && session.mapRuns && session.mapRuns[b.id];
    if (!b || !M) return null;
    const lvl = ((chartOf(profile, session.systemId) || { bodies: {} }).bodies[b.id]) || 0, n = probesFor(b.R);
    return lvl >= 2 ? null : `PROBES ${b.name.toUpperCase()}: ${Math.round(coverage(M.impacts, n, M.view, M.face) * 100)}% · ${M.fired}/${n}`;
  }
  // the rover's own (src/ui/pilot-rover.js): its fit, kits, work, the ship's recall, unloading, the wave scanner
  const { beetleFit, beetleLine, swapBeetle, roverWork, recallShip, recallStep, unloadBeetle, waveScan, recallRover, jumpGate } = roverOps({
    get session() { return session; }, profile, say, comm, save, now, fmtDist, W, portPoint, cargoMax, shipType, sound, stow: (k) => stow(k),
  });
  // the Beetle's cabin and doors (src/ui/pilot-rover-walk.js): up from the seat, walking inside, the airlock, out and in
  const roverWalk = roverWalkOps({ get session() { return session; }, say, sound, setFlying: (f) => { flying = f; }, getFlying: () => flying, cardOn: () => gpuFrameOn() });
  // the speeder races' own (src/ui/pilot-race.js): entered at a settlement's board, flown from the grid, the lens and the HUD over the world
  const raceMouse = { held: false, x: 0, y: 0 }; // the right mouse button's look-around in a race: held, and where it has been moved to (-1..1)
  const race = raceOps({
    session: () => session, profile, say, comm, save, now, sound, keys, touch: new Proxy({}, { get: (_, k) => touch[k] }), keysOf, caxis, cheld, ctap, gfx,
    raceDifficulty: () => controls.raceDifficulty || 'normal', raceMap: () => controls.raceMap || 'auto', raceView: () => controls.raceView, setRaceView: (v) => { if (controls.raceView !== v) { controls.raceView = v; saveControls(); } }, stepRaceMap: () => { const L = ['auto', '2d', '3d']; controls.raceMap = L[(L.indexOf(controls.raceMap || 'auto') + 1) % 3]; saveControls(); return controls.raceMap; },
    mouseLook: raceMouse, invertChase: () => ({ x: !!controls.invertChaseX, y: !!controls.invertChaseY }),
    earn: (cr) => earn(cr), panelUp: () => !!panel, flying: () => flying, setFlying: (f) => { flying = f; }, closePanel: () => { panel = null; },
    respawn: respawnRacer,
    /** Back to where the race was entered from: the helm (the ship waits on the pad at the venue). */
    leave: (was) => { flying = was === 'speeder' || !was || was === 'kiosk' ? 'ship' : was; if (flying === 'ship') seatWalker(); },
    /** The world from the speeder's camera, drawn as the flight draws it, with the race's own lens, lights, rocks and the dust. */
    drawWorld: (ctx, v) => {
      const c = session.speeder, ms = [...models(null, v.cam.p), ...v.models], ro0 = renderOpts(c, v.cam, ms);
      const ro = { ...ro0, orbits: false, lamps: [...(ro0.lamps || []), ...v.lamps], rocks: v.rocks, fov: v.fov, speedCues: v.speedCues, vel: c.v, camFrame: c.p, track: v.track || undefined, props: v.props || undefined }; // (props: a course from a file's trackside pieces, drawn by the card, src/flight/trackside.js; track: the race's track handed to the card, src/flight/gpu-track.js)
      spaceView(ctx, ro.post.frame ? { ...ro, post: { ...ro.post, quant: frameQuant(), fx: frameState.fx } } : ro);
    },
    drawHud: (ui, o) => drawHudAny(ui, o),
    /** Whether the race's track is to be handed to the graphics card (RENDERER on GPU and a real card; ?gputrack=1 on a software one, for tests). */
    gpuTrack: () => gpuTrackWanted(gfxLive.renderer),
  });

  // ───────── a shipyard ship's inside: a few rooms on one deck ─────────
  const interiorName = () => `shipint:${shipType().id}`;
  const SEAT_EYE = 1.2; // m over the deck, sitting at the helm
  const inInterior = () => walk.place.startsWith('shipint:');
  /** Into the small ship's rooms, at a spot (the seat, the airlock, the rover bay). */
  function enterInterior(spot = 'seat') {
    const L = interiorLayout(shipType());
    walk.setPlace(interiorName(), L);
    const BH = builtHull();
    if (BH && spot === 'lock') aboardThroughLock(cabinSt());
    if (BH) { cabinPose(0); const w = walk.here.walker, sp = L.spots[spot] || L.spots.seat; w.place(sp.room, sp.x, sp.y); w.yaw = sp.yaw || 0; w.pitch = 0; placeCrew(); return; }
    // the cockpit's forward wall is open on its cockpit: the console, the canopy's frame and the system outside,
    // all as they are from the seat (drawn with the view outside: see cockpitFor), with no mullions of the room's own
    const ck = walk.here.world.rooms[L.spots.seat.room];
    if (ck && ck.openings && ck.openings.x1 && !ck.openings.x1.some((o) => o.kind === 'canopy')) ck.openings.x1.push({ kind: 'canopy', bare: true, s0: 0.2, s1: ck.y[1] - ck.y[0] - 0.2, z0: 0.3, z1: ck.h - 0.12, win: { id: 'glass:canopy', name: 'Canopy', info: 'The console and the canopy over it, and the system beyond.' } });
    const w = walk.here.walker, sp = L.spots[spot] || L.spots.seat;
    w.place(sp.room, sp.x, sp.y); w.yaw = sp.yaw || 0; w.pitch = 0;
    placeCrew();
  }
  // ───────── a hull built from its own parts (src/ships/): its own controls, worked on foot ─────────
  const builtHull = () => { const T = shipType(); return T.cabin ? hullOf(T.cabin) : null; };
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
    const c = session && session.ship, T = shipType();
    if (id === 'nav') {
      if (!session) return 'The chart desk is dark.';
      if (st.nav === 'LOCAL') { const n = session.traffic.length + session.fighters.length, t = session.target && targetInfo(session.target); return `Local: ${n} ship${n === 1 ? '' : 's'} on the plot.${t ? ` Target ${t.name}, ${fmtDist(v3.len(v3.sub(t.p, W(c).p)))}.` : ''}`; }
      if (st.nav === 'SALVAGE') { const held = (profile.cargo || []).length; return `Salvage manifest: ${held} of ${cargoMax()} t in the hold. ${session.loot.length ? `${session.loot.length} thing${session.loot.length === 1 ? '' : 's'} adrift nearby to recover.` : 'Nothing adrift nearby.'}`; }
      const r = session.route;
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
    const st = cabinSt(), wk = walk.here.walker, world = walk.here.world, c = session && session.ship;
    if (stepCabin(st, now())) { sound.play('clamp'); walk.say(st.pressure === 'VACUUM' ? 'The lock is at vacuum.' : 'The lock is at cabin pressure.', 2.5); }
    const hatch = world.doors.find((d) => d.seal);
    if (hatch) hatch.wantOpen = st.inner === 'OPEN';
    let sun = null;
    if (c) { const w = W(c), L = v3.norm(v3.mul(w.p, -1)); sun = [v3.dot(L, w.f), v3.dot(L, w.r), v3.dot(L, w.u)]; }
    const page = !c ? 'DIAGNOSTIC' : c.mode === 'docked' || c.mode === 'landed' ? 'DIAGNOSTIC' : c.gear ? 'APPROACH' : 'TRIM';
    world.pose = { state: { ...st, pilot: page, pressure: st.cycleTo ? 'VACUUM' : st.pressure }, light: CABIN_LIGHT[st.lighting] ?? 1, sun, gear: c ? !!c.gear || c.mode === 'landed' || c.mode === 'docked' : true, scoop: !!(c && c.hatch), vector: (c && c.vector) || 0, roll: c && c.rot ? c.rot[2] / ((c.spec && c.spec.rates[2]) || 1) : 0, near: (controlNear(wk) || {}).id };
    void dt;
  }
  /** What E does at a built hull's controls; and through its collar, once it's open, what lies beyond. */
  function builtActions(s, wk, out) {
    const st = cabinSt(), a = controlNear(wk), sh = session && session.ship, H = builtHull();
    if (a) {
      const A = H.ACTIONS.actions[a.action] || {}, pos = A.state && A.state !== 'pilot' ? st[A.state] : null;
      out.push({ key: 'E', label: a.action === 'pilot' ? 'TAKE THE HELM' : `${a.label.toUpperCase()}${pos ? `: ${pos}` : ''}`, run: () => {
        const r = useControl(st, H.ACTIONS, a.action, { docked: !!(sh && sh.mode === 'docked'), t: now() });
        if (r.helm) return takeHelm(s);
        sound.play('clamp');
        walk.say(r.readout ? cabinReadout(r.readout, st) : r.say, 4);
        save();
      } });
    }
    // the collar open: out of it, to wherever the ship is
    const sp = H.cabin().spots.outer;
    if (st.outer === 'OPEN' && wk.room.id === sp.room && Math.hypot(wk.x - sp.x, wk.y - sp.y) < 1.4 && sh) {
      tunnelAction(out);
      if (sh.mode === 'docked' && session.scene.station) out.push({ key: 'E', label: 'DOWN THE GANGWAY TO THE CONCOURSE', run: () => goConcourse(s) });
      else if (spireDocked()) out.push({ key: 'E', label: 'THROUGH THE BOARDING TUBE TO THE PROMENADE', run: () => goConcourse(s) });
      else out.push({ key: 'E', label: sh.mode === 'landed' && sh.fr.kind === 'spin' ? 'OUT THROUGH THE COLLAR (EVA)' : 'THE COLLAR (LAND FIRST)', run: () => goOutside(s) });
    }
    return out;
  }
  /** What E does in there: the helm at the seat, the outer hatch in the airlock, the rover in its bay. */
  function interiorActions(s, wk, out) {
    if (builtHull()) return builtActions(s, wk, out);
    const sp = interiorLayout(shipType()).spots, id = wk.room.id, sh = session && session.ship;
    const near = (q, r) => q && id === q.room && Math.hypot(wk.x - q.x, wk.y - q.y) < r;
    if (near(sp.seat, 1.6)) out.push({ key: 'E', label: 'TAKE THE HELM', run: () => takeHelm(s) });
    if (near(sp.outer, 2) && sh) {
      tunnelAction(out);
      if (sh.mode === 'docked' && session.scene.station) out.push({ key: 'E', label: 'STEP OUT ONTO THE CONCOURSE', run: () => goConcourse(s) });
      else if (spireDocked()) out.push({ key: 'E', label: 'THROUGH THE BOARDING TUBE TO THE PROMENADE', run: () => goConcourse(s) });
      else out.push({ key: 'E', label: sh.mode === 'landed' && sh.fr.kind === 'spin' ? 'GO OUTSIDE (EVA)' : 'THE OUTER HATCH (LAND FIRST)', run: () => goOutside(s) });
    }
    if (sp.roverbay && near(sp.roverbay, 2.6) && sh) {
      if (session.rover) out.push({ key: 'E', label: 'RECALL THE ROVER', run: () => { if (recallRover(walk.say)) walk.say('The rover drives itself home and up its lift', 3); } });
      else out.push({ key: 'E', label: deployWhy(profile) ? 'NO ROVER ABOARD (BUY ONE AT A PORT)' : !roverBlocked() ? 'BOARD THE ROVER' : sh.mode === 'landed' ? 'THE ROVER (NO GROUND HERE)' : 'THE ROVER (LAND FIRST)', run: () => boardRover(s) });
      if (!session.rover) out.push({ key: 'Q', label: `REAR KIT: ${BEETLE_KITS[beetleKit(sh.roverKit)].name.toUpperCase()} (SWAP)`, run: () => { swapBeetle('kit'); walk.say(`Rear kit: ${BEETLE_KITS[beetleKit(sh.roverKit)].name}`, 2.5); } });
    }
    return out;
  }

  // ───────── a job inside a port, on foot ─────────
  /** The job you have inside this port (in this system, not done yet), or null. */
  const jobInside = (portId) => profile.missions.find((m) => m.kind === 'infiltrate' && m.stage === 'go' && !m.done && m.dest.id === portId && m.system === session.systemId) || null;
  /** Landed at a settlement with a job inside: the service tunnel up from the pads, from the ship's hatch. */
  function tunnelAction(out) {
    const sh = session && session.ship, m = sh && sh.mode === 'landed' && sh.atBase && jobInside(sh.atBase);
    if (m) out.push({ key: 'E', label: `THE SERVICE TUNNEL: ${OPS[m.op].name.toUpperCase()}`, run: () => goSite(m, 'ship') });
    // a derelict alongside: stopped within a kilometer of it, the collar reaches
    const d = sh && profile.missions.find((x) => x.kind === 'derelict' && x.stage === 'go' && !x.done && x.system === session.systemId);
    if (d && sh.mode === 'normal') {
      const gap = v3.len(v3.sub(W(sh).p, goalPoint(session.scene, d))), slow = v3.len(sh.v) < 0.02;
      if (gap < 1.0 && slow) out.push({ key: 'E', label: `BOARD THE ${d.hulk.name.toUpperCase()}`, run: () => goSite(d, 'ship') });
      else if (gap < 5) out.push({ key: 'E', label: gap < 1.0 ? 'BOARDING: STOP THE SHIP FIRST' : 'BOARDING: WITHIN A KILOMETER', run: () => walk.say(`The collar reaches a hull within a kilometer, with the ship still. You're ${gap < 1 ? 'close enough' : `${gap.toFixed(1)} km off`}.`, 4) });
    }
  }
  /** Into the site, from the concourse's service lock or the ship's hatch; back there after. */
  function goSite(m, from) {
    const port = m.kind === 'derelict' ? { id: m.id, name: m.hulk.name, faction: null, kind: 'derelict' } : { id: m.dest.id, name: m.dest.name, faction: m.dest.faction, kind: m.dest.kind };
    const layout = siteLayout({ seed: session.seed, port, op: m.kind === 'derelict' ? 'recorder' : m.op, level: m.level, id: m.id, who: m.who, what: m.what });
    sound.play('clamp');
    // (its entry is a checkpoint: a flight saved while you're in there comes back to this, the same encounter)
    session.siteCheckpoint = { id: m.id, from, tries: (m.tries || 0) + 1 };
    siteRun.start({ layout, kit: kitOf(profile), mission: m, seed: (session.seed * 31 + (m.tries = (m.tries || 0) + 1)) >>> 0, onEnd: (res) => siteDone(m, res, from) });
  }
  /** Out of the site, however it went: back where you came in, and the job as it now stands. */
  function siteDone(m, res, from) {
    session.siteCheckpoint = null;
    const st = session.scene.station;
    if (from === 'concourse' && st && session.ship.mode === 'docked') {
      walk.setPlace(`concourse:${st.id}`, concourseLayout(st, session.seed));
      const w = walk.here.walker; w.place('cc_service', 30, -6); w.yaw = Math.PI / 2; w.pitch = 0;
    } else if (!survey()) enterInterior('lock');
    else { walk.setPlace('ship'); const r = world.rooms.airlock; if (r) { walker.place('airlock', (r.x[0] + r.x[1]) / 2, r.y[0] + 1.4); walker.yaw = Math.PI / 2; } }
    placeCrew();
    sound.play('clamp');
    if (res.alarm && m.dest) { adjustStanding(profile, m.dest.faction, -3); comm(m.dest.name, 'Security alert: an intruder on the restricted decks. All ships, report anything unusual.'); }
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
    save();
  }

  // ───────── the station's concourse ─────────
  /** Down the gangway from the pad onto the station's concourse. */
  function goConcourse(s) {
    if (!session) { const why = start(s); if (why) return walk.say(why, 4); }
    if (spireDocked()) return goPromenade();
    if (oceanHere()) return goMoonpool();
    const st = session.scene.station;
    if (!st || session.ship.mode !== 'docked') return walk.say('Dock at a station first', 3);
    walk.setPlace(`concourse:${st.id}`, concourseLayout(st, session.seed));
    placeCrew();
    const w = walk.here.walker;
    w.place('cc_gate', 1.4, 3); w.yaw = 0; w.pitch = 0;
    sound.play('clamp');
    walk.say(`Down the gangway from pad ${session.ship.dock || ''} onto the concourse of ${st.name}`, 4);
  }
  /** The moon pool's water follows the station's sea: its swell there (the sea the picture draws) at the mission clock. */
  function moonpoolSea(ob) {
    const body = session.scene.byId[ob.bodyId];
    return { sea: (mt) => seaSample(body, ob.nb, mt).h, clock: () => session.mt0 + session.t };
  }
  /** Through the blast door from pad n and in to the ocean station's moon pool concourse, its pad lobby. */
  function goMoonpool() {
    const ob = oceanHere(), pad = (session.ship.dockBase && session.ship.dockBase.pad) || 1;
    walk.setPlace(`moonpool:${ob.id}`, moonpoolLayout(ob, session.seed, moonpoolSea(ob)));
    placeCrew();
    const a = moonpoolArrival(pad), w = walk.here.walker;
    w.place('mp_gate', a.x, a.y); w.yaw = a.yaw; w.pitch = 0;
    sound.play('clamp');
    walk.say(`In through the blast door from pad ${pad} onto the moon pool concourse of ${ob.name}. The pool rises and falls with the swell.`, 5);
  }
  /** In the moon pool concourse: the pad's blast door back aboard, the counters, the bar, the terminals (the racing hub's too), the crew board; someone to talk to. */
  function moonpoolActions(s, wk, out) {
    const spot = moonpoolSpot(wk.x, wk.y), sh = session && session.ship;
    if (!spot || spot.kind === 'bar' || spot.kind === 'med') talkAction(out);
    if (!spot) return out;
    if (spot.kind === 'gate') {
      const mine = sh && sh.dockBase ? sh.dockBase.pad : null;
      if (spot.pad === mine) out.push({ key: 'E', label: `BACK ABOARD (PAD ${spot.pad})`, run: backAboard });
      else out.push({ key: 'E', label: `BLAST DOOR: PAD ${spot.pad}`, run: () => walk.say(`The blast door to pad ${spot.pad} stays dogged: there's nothing of yours out there. Yours is pad ${mine || '?'}.`, 4) });
    }
    if (spot.kind === 'board') out.push({ key: 'E', label: 'CONTRACTS TERMINAL', run: () => kiosk('MISSIONS') });
    if (spot.kind === 'race' && session) out.push({ key: 'E', label: 'RACING HUB', run: () => { const sc = session.scene; if (!racingOffered(sc, { id: session.at, kind: 'base' })) return walk.say('The terminal shows no races from this port.', 3); flying = 'kiosk'; kioskAt = performance.now(); hub.open(0); } });
    if (spot.kind === 'market') out.push({ key: 'E', label: 'THE MARKET STALL', run: () => kiosk('MARKET') });
    if (spot.kind === 'outfit') out.push({ key: 'E', label: 'THE OUTFITTER', run: () => kiosk('OUTFIT') });
    if (spot.kind === 'crew') out.push({ key: 'E', label: 'THE CREW BOARD', run: () => kiosk('CREW') });
    if (spot.kind === 'bar') out.push({ key: 'E', label: 'A DRINK AT THE LOW TIDE (12 CR)', run: () => {
      if (!spend(profile, 12)) return walk.say('"Credit first, drink after."', 3);
      const rumor = ['The rig crews say the big swells come in sets of seven. Time your jump off the seventh.', 'Somebody put a buoy on the wrong side of the rig last race. The marshals are still arguing.', 'A supply boat lost its tow in the last storm. Half the pool\'s moorings are borrowed.', 'The racers say the third gate in the dark is the one that gets you: the light post is on the wrong side.', 'They hold a water race here every few days. Ask at the terminal beside the market.'][Math.floor(Math.random() * 5)];
      const bt = (walk.here.world.npcs || []).find((q) => q.role === 'bartender'), h = heard(profile, bt && bt.alien && bt.alien.species, rumor);
      save(); walk.say(h.heard ? `You drink. The barkeep leans in: "${h.text}"` : `You drink. The barkeep leans in and says, in ${h.tongue}: "${h.text}" You nod as if you follow.`, 7);
    } });
    return out;
  }
  /** Docked at an aerostat, the boarding tube sealed to the ship: its port, by the tube. */
  function spireDocked() { const p = session && portAt(); return !!p && p.startsWith('spire:'); }
  /** Along the boarding tube and up through the pad's arm into the aerostat's ring promenade, at your pad's gate. */
  function goPromenade() {
    const sp = aerostatById(session.scene, session.ship.spireId || 'sagan'), pad = session.ship.atSpire || 1;
    if (sp.kind === 'carrier') return goKeel(sp, pad);
    walk.setPlace(`promenade:${sp.id}`, promenadeLayout(sp, session.seed));
    placeCrew();
    const w = walk.here.walker, a = [45, 135, 225, 315][pad - 1] * Math.PI / 180, r = PROM_RING.ri + 1.4, x = Math.cos(a) * r, y = Math.sin(a) * r;
    w.place(wedgeOf(a), x, y); w.yaw = a; w.pitch = 0;
    sound.play('clamp');
    walk.say(`Along the boarding tube from pad ${pad} and up through its arm, into the ring promenade of ${sp.name}. Your gate's behind you.`, 5);
  }
  /** Along the boarding tube and down the pad's lift through the truss, into the carrier's Keel Gallery. */
  function goKeel(sp, pad) {
    walk.setPlace(`keel:${sp.id}`, keelLayout(sp, session.seed));
    placeCrew();
    const a = keelArrival(pad), w = walk.here.walker;
    w.place('kg_hall', a.x, a.y); w.yaw = a.yaw; w.pitch = 0;
    sound.play('clamp');
    walk.say(`Along the boarding tube from pad ${pad} and down its lift through the deck's truss, into the Keel Gallery of ${sp.name}. The storm's under the glass.`, 5);
  }
  /** In the carrier's Keel Gallery: your pad's lift back aboard, the counters, the coffee, the crew board; someone to talk to. */
  function keelActions(s, wk, out) {
    const spot = keelSpot(wk.x, wk.y), sh = session && session.ship;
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
      save(); walk.say(h.heard ? `You drink. The barista leans in: "${h.text}"` : `You drink. The barista leans in and says, in ${h.tongue}: "${h.text}" You nod as if you follow.`, 7);
    } });
    return out;
  }
  function backAboard() {
    walk.setPlace('ship');
    if (session && !survey()) { sound.play('clamp'); enterInterior('lock'); walk.say(`Up the gangway and aboard the ${shipType().name}`, 3); return; }
    const r = world.rooms.airlock;
    if (r) { walker.place('airlock', (r.x[0] + r.x[1]) / 2, r.y[0] + 1.4); walker.yaw = Math.PI / 2; walker.pitch = 0; }
    sound.play('clamp');
    walk.say('Back up the gangway and aboard', 3);
  }
  /** Sit down at a terminal: a port's services, over the concourse. */
  let kioskAt = -1;
  function kiosk(tab) {
    flying = 'kiosk'; kioskAt = performance.now(); // (the E that opened it is the same key event the panel's about to see: not a tab change)
    const ready = tab === 'MISSIONS' && session && profile.missions.some((m) => m.ready === session.at);
    panel = { kind: 'services', tab: Math.max(0, TABS.indexOf(ready ? 'HAND IN' : tab)), sel: 0, focus: 'list' };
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
    const spot = promenadeSpot(wk.x, wk.y), sh = session && session.ship;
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
      save(); walk.say(h.heard ? `You drink. The bartender leans in: "${h.text}"` : `You drink. The bartender leans in and says, in ${h.tongue}: "${h.text}" You nod as if you follow.`, 7);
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
    if (id === 'cc_gate' && wk.x < 2.6) out.push({ key: 'E', label: `BACK ABOARD (PAD ${session && session.ship.dock ? session.ship.dock : ''})`, run: backAboard });
    if (id === 'cc_service' && wk.y < -8.4) {
      const st = session && session.scene.station, m = st && jobInside(st.id);
      if (m) out.push({ key: 'E', label: `THE SERVICE LOCK: ${OPS[m.op].name.toUpperCase()}`, run: () => goSite(m, 'concourse') });
      else out.push({ key: 'E', label: 'SERVICE LOCK: STAFF ONLY', run: () => walk.say('Staff only. The lock into the restricted decks won\'t open for you without a reason to be there.', 4) });
    }
    if (id === 'cc_board' && wk.y > 12) out.push({ key: 'E', label: 'CONTRACTS TERMINAL', run: () => kiosk('MISSIONS') });
    if (id === 'cc_outfit' && wk.y > 12) out.push({ key: 'E', label: 'THE OUTFITTER', run: () => kiosk('OUTFIT') });
    if (id === 'cc_bar' && wk.y < -7.5) out.push({ key: 'E', label: 'A DRINK (15 CR)', run: () => {
      if (!spend(profile, 15)) return walk.say('"Credit\'s no good here till you\'ve got some."', 3);
      const sc = session.scene, pool = sc.bodies.filter((b) => b.kind !== 'star' && !(b.b && b.b.minor)), pick = pool[Math.floor(Math.random() * pool.length)]; // (a world worth the name, not a rock)
      const rumor = [`Heard there's salvage drifting off ${pick ? pick.name : 'the outer worlds'}. Pirates heard too.`, `A courier went missing between here and ${sc.bases[0] ? sc.bases[0].name : 'the next system'}.`, 'The patrols are short-handed this month. Watch yourself out past the station.', `They're paying well for survey runs out to ${pick ? pick.name : 'the giants'}.`,
        'A hauler came in last week with its hold sealed, and the crew would not say why. The word on the docks is Ossuar.', 'Don\'t take salvage off a derelict that\'s gone quiet. Quiet means something is nesting in it.'][Math.floor(Math.random() * 6)];
      // a bartender of the other peoples tells it in their own tongue, unless you've the Parley
      const bt = (walk.here.world.npcs || []).find((q) => q.role === 'bartender'), h = heard(profile, bt && bt.alien && bt.alien.species, rumor);
      save(); walk.say(h.heard ? `You drink. The bartender leans in: "${h.text}"` : `You drink. The bartender leans in and says, in ${h.tongue}: "${h.text}" You nod as if you follow.`, 7);
    } });
    return out;
  }

  /** Out through the airlock and down its ladder: on foot on the ground beside the ship. */
  function goOutside(s) {
    if (!session) { const why = start(s); if (why) return walk.say(why, 4); }
    const sh = session.ship;
    if (sh.mode !== 'landed' || sh.fr.kind !== 'spin') return walk.say(sh.mode === 'docked' ? 'Docked: the hangar is no place for a walk. Land on a world first' : 'The outer hatch opens only with the ship down on a world', 3.5);
    const body = session.scene.byId[sh.fr.id];
    // no ground to stand on: a giant's air, high over its clouds (an aerostat's pad is reached by its boarding tube)
    if (!body || !solid(body)) return walk.say(sh.atSpire ? `The hatch stays shut: outside is thin hydrogen at -110 C, ${(aerostatById(session.scene, sh.spireId || 'sagan') || { altKm: 18 }).altKm} km over the clouds. Request docking for the boarding tube` : 'The hatch stays shut: there is no ground out there, only a giant\'s air', 4);
    const e = makeCraft('suit', [0, 0, 0]);
    const P = hatchPoint(), n = toBody(body, v3.norm(v3.sub(P, body.c)));
    const out = v3.mul(W(sh).r, -1); // away from the ship, out of the port side
    placeOnGround(session.scene, e, body.id, n, dirFromW(body, out));
    e.o2 = 1; e.hz = 0; e.look = -0.05; e.v = [0, 0, 0];
    session.suit = e;
    flying = 'suit';
    sound.play('clamp');
    comm('you', `Out on ${body.name}. Gravity ${(body.g / 9.81).toFixed(2)} g, ${body.atmosphere ? `${body.atmosphere} air` : 'no air'}. Suit sealed.`);
  }
  const dirFromW = (body, d) => toBody(body, d);
  const hatchPoint = () => (survey() ? shipPoint(HATCH) : shipPoint(shipType().hatch || [0, -15, -1]));
  function comeAboard(why) {
    session.suit = null; flying = null; panel = null;
    session.roverFromHelm = false; // (a Beetle left parked: recalled later, you are not sent back to a helm you left)
    if (!survey()) { sound.play('clamp'); enterInterior('lock'); walk.say(why || 'Back aboard: the outer hatch cycles shut behind you', 3); return; }
    const r = world.rooms.airlock;
    if (r) { walker.place('airlock', (r.x[0] + r.x[1]) / 2, r.y[0] + 1.2); walker.yaw = Math.PI / 2; walker.pitch = 0; }
    sound.play('clamp');
    walk.say(why || 'Back aboard: the outer hatch cycles shut behind you', 3);
  }
  /** Back aboard with a vehicle: its cargo unloaded, it gone from the flight, you where it leaves you; saved once, whole. */
  function stow(kind) {
    const out = stowSteps(kind);
    save();
    return out;
  }
  function stowSteps(kind) {
    if (kind === 'rover' && session.rover) unloadBeetle(session.rover);
    if (kind === 'rover') feedback.push({ kind: 'beetleStowed', helm: !!session.roverFromHelm });
    session[kind] = null;
    if (kind === 'rover') syncParkedMark(session, true); // (back up its lift: no longer parked, its waypoint goes)
    flying = null; panel = null;
    // sent out from the helm: back to the helm when it's up its lift
    if (kind === 'rover' && session.roverFromHelm) {
      session.roverFromHelm = false;
      if (!survey()) enterInterior('seat');
      flying = 'ship'; seatWalker();
      return say(`The ${BEETLE_NAME} is back up its lift: you're at the helm`, 3);
    }
    if (!survey()) { enterInterior(kind === 'rover' ? 'roverbay' : 'seat'); walk.say(kind === 'rover' ? 'The rover is back up its lift' : 'Back aboard', 3); return; }
    const room = kind === 'skiff' ? 'flyerbay' : 'roverbay', at = kind === 'skiff' ? SKIFF_AT : ROVER_AT;
    const r = world.rooms[room];
    if (r) { walker.place(room, Math.max(r.x[0] + 0.6, Math.min(r.x[1] - 0.6, at[0] - 5)), Math.max(r.y[0] + 0.6, Math.min(r.y[1] - 0.6, at[1]))); walker.yaw = 0; walker.pitch = -0.1; }
    walk.say(kind === 'skiff' ? 'The skiff is back in its bay' : 'The rover is back up its lift', 3);
  }
  function takeHelm(s) {
    if (!session) { const why = start(s); if (why) return walk.say(why, 4); }
    if (builtHull()) { const done = readyToFly(cabinSt()); if (done) walk.say(`Ready to fly: ${done}.`, 3.5); save(); }
    flying = 'ship';
    seatWalker();
  }
  function seatWalker() {
    if (!bridge) return;
    walker.place('bridge', seat[0], seat[1]);
    walker.crouch = false;
    const L = session && session.look && session.look.on ? session.look : null; // free look turns your head in the seat
    walker.yaw = seatYaw - (L ? L.yaw : 0); walker.pitch = 0.02 + (L ? L.pitch : 0);
  }
  /** Near enough the ship to come aboard: the skiff under its bay, the rover at its lift. */
  function roverLift(c) {
    const w = W(c), delta = v3.sub(liftPoint(), w.p);
    const distance = v3.len(delta) * 1000;
    const bearing = Math.atan2(v3.dot(delta, w.r), v3.dot(delta, w.f)) * 180 / Math.PI;
    return { distance, bearing, canSwap: distance < 12 && Math.abs(c.speedRover) < .00025 };
  }
  function nearHome(c) {
    const sc = session.scene, cw = W(c).p;
    const home = c.kind === 'skiff' ? bayPoint() : c.kind === 'suit' ? hatchPoint() : liftPoint();
    const d = v3.len(v3.sub(cw, home)) * 1000;
    const rv = c.kind === 'rover' ? Math.abs(c.speedRover) * 1000 : c.kind === 'suit' ? 0 : v3.len(v3.sub(dirToWorld(sc, c.fr, c.v), dirToWorld(sc, session.ship.fr, session.ship.v))) * 1000;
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
      if (session && !game) out.push({ key: 'Q', label: 'HAND BACK TO THE AUTOPILOT', run: end });
    }
    if (id === 'flyerbay' && near(SKIFF_AT, 5.5)) {
      if (session && session.skiff) out.push({ key: 'E', label: 'RECALL THE SKIFF', run: () => { stow('skiff'); walk.say('The skiff flies itself home and into its bay', 3); } });
      else out.push({ key: 'E', label: 'BOARD THE SKIFF', run: () => boardSkiff(s) });
    }
    if (walk.place === 'ship' && id === 'airlock' && lock && wk.y < lock.y[0] + 1.8) {
      const docked = session && session.ship.mode === 'docked' && session.scene.station;
      tunnelAction(out);
      if (docked) out.push({ key: 'E', label: 'STEP OUT ONTO THE CONCOURSE', run: () => goConcourse(s) });
      else if (oceanHere()) out.push({ key: 'E', label: 'THROUGH THE BLAST DOOR TO THE MOON POOL CONCOURSE', run: () => goConcourse(s) });
      else if (spireDocked()) out.push({ key: 'E', label: 'THROUGH THE BOARDING TUBE TO THE PROMENADE', run: () => goConcourse(s) });
      else out.push({ key: 'E', label: session && session.ship.mode === 'landed' && session.ship.fr.kind === 'spin' ? 'GO OUTSIDE (EVA)' : 'THE OUTER HATCH (LAND FIRST)', run: () => goOutside(s) });
    }
    if (walk.place.startsWith('concourse')) return concourseActions(s, wk, out);
    if (walk.place.startsWith('promenade')) return promenadeActions(s, wk, out);
    if (walk.place.startsWith('keel')) return keelActions(s, wk, out);
    if (walk.place.startsWith('moonpool')) return moonpoolActions(s, wk, out);
    talkAction(out); // your crew, aboard
    if (inInterior()) return interiorActions(s, wk, out);
    if (id === 'roverbay' && near(ROVER_AT, 5)) {
      if (session && session.rover) out.push({ key: 'E', label: 'RECALL THE ROVER', run: () => { if (recallRover(walk.say)) walk.say('The rover drives itself back and up its lift', 3); } });
      else out.push({ key: 'E', label: deployWhy(profile) ? 'NO ROVER ABOARD (BUY ONE AT A PORT)' : session && !roverBlocked() ? 'BOARD THE ROVER' : session && session.ship.mode === 'landed' ? 'THE ROVER (NO GROUND HERE)' : 'THE ROVER (LAND FIRST)', run: () => boardRover(s) });
      // the bay's console: the Beetle's rear kit swapped while it's up its lift
      if (session && !session.rover) out.push({ key: 'Q', label: `REAR KIT: ${BEETLE_KITS[beetleKit(session.ship.roverKit)].name.toUpperCase()} (SWAP)`, run: () => { swapBeetle('kit'); walk.say(`Rear kit: ${BEETLE_KITS[beetleKit(session.ship.roverKit)].name}`, 2.5); } });
    }
    return out;
  };
  hooks.flying = () => !!flying;
  hooks.hull = () => (session ? { landed: session.ship.mode === 'landed' || session.ship.mode === 'docked', gearDown: session.ship.gear, drive: session.ship.mode === 'gravity' ? 1 : session.ship.throttle > 0.05 ? 0.8 : 0 } : null);

  // ───────── each frame ─────────
  function input(kind, dt) {
    const menuK = kind === 'ship' && dockLive(); // (the docked menu up: its keys are its own)
    const k = (n) => keys.has(n) && !(menuK && DOCK_KEYS[n]) && !(panel && (panel.search || PANEL_KEYS.includes(n) || ((panel.kind === 'galaxy' || (panel.kind === 'map' && panel.focus)) && MAP_KEYS.includes(n)) || (panel.kind === 'fss' && FSS_KEYS.includes(n))));
    const kb = (id) => keysOf(id).some((n) => n && k(n)), kv = (plus, minus) => (kb(plus) ? 1 : 0) - (kb(minus) ? 1 : 0);
    const decay = Math.exp(-dt * 2.2);
    stick[0] *= decay; stick[1] *= decay;
    // the controller, through its bindings (controls.js); nothing from it while a panel is up
    const A = (id) => (panel ? 0 : caxis(id)), Hd = (id) => !panel && cheld(id);
    const cl = (v) => Math.max(-1, Math.min(1, v));
    const L = session.look && session.look.on ? session.look : null;
    // free look turns your head by its own inverts: the ship's Y invert (in what comes in) taken off, free look's put on
    const head = (yx, py) => {
      const chase = session.views[kind] === 'chase' && kind !== 'suit';
      const kx = (chase ? controls.invertChaseX : controls.invertLookX) ? -1 : 1, ky = (controls.invertFly ? -1 : 1) * ((chase ? controls.invertChaseY : controls.invertLookY) ? -1 : 1);
      const dy = (yx + stick[0]) * kx * 2.2 * dt, dp = (py + stick[1]) * ky * 1.6 * dt;
      stick[0] = 0; stick[1] = 0;
      // the chase view: the camera goes all the way round the craft, any way, as many turns as you like (camera() turns it)
      if (session.views[kind] === 'chase' && kind !== 'suit') { L.dyaw = (L.dyaw || 0) + dy; L.dpitch = (L.dpitch || 0) + dp; return; }
      L.yaw = Math.max(-2.6, Math.min(2.6, L.yaw + dy)); L.pitch = Math.max(-1.2, Math.min(1.2, L.pitch + dp));
    };
    if (kind === 'rover') {
      if (L) head(A('ship.yaw') || caxis('ship.yaw'), -(A('ship.pitch') || caxis('ship.pitch')));
      const r = session.rover;
      return { ...IDLE, yaw: cl((L ? 0 : stick[0]) + kv('rover.kRight', 'rover.kLeft') + A('rover.steer') + touch.roll + touch.aim[0]), brake: kb('rover.brake') || !!(r && r.handbrake), up: kb('rover.thrust') || Hd('rover.thrust') ? 1 : 0 };
    }
    if (kind === 'suit') {
      const e = session.suit, turnK = 0.0026, inv = controls.invertWalk ? -1 : 1;
      const yawIn = look.dx * turnK + kv('suit.kTurnRight', 'suit.kTurnLeft') * 1.8 * dt + A('suit.lookX') * 2.2 * dt;
      e.look = Math.max(-1.3, Math.min(1.3, (e.look || 0) - look.dy * turnK * inv + kv('suit.kLookUp', 'suit.kLookDown') * 1.2 * dt - A('suit.lookY') * 1.6 * dt));
      look.dx = 0; look.dy = 0;
      const jump = kb('suit.jump') || pending.hop; pending.hop = false;
      const fwd = cl(kv('suit.kFwd', 'suit.kBack') - A('suit.moveY')), side = cl(kv('suit.kRight', 'suit.kLeft') + A('suit.moveX'));
      if (Math.hypot(fwd, side) < 0.2) e.sprint = false; // the run (a toggle on the stick's click) stops when you do
      return { ...IDLE, yaw: yawIn, fwd, side, run: kb('suit.kRun') || !!e.sprint, jump };
    }
    // the ship and the skiff. The right stick pitches and yaws (or, in free look, turns your head); the left stick rolls,
    // or switched (its click), thrusts sideways and up and down; landing (gear down) the left stick thrusts sideways,
    // the bumpers roll and the triggers thrust up and down. Keys: A/D roll, arrows pitch and yaw, Q/E sideways, Space and C up and down.
    const c = session[kind], landing = kind === 'ship' && c && c.gear && c.mode === 'normal';
    let ps = A('ship.pitch'), ys = A('ship.yaw');
    if (L) { head(ys, -ps); ps = 0; ys = 0; }
    if (L) head(touch.aim[0], touch.aim[1]); // (free look: the aim pad turns your head)
    // the chase camera in free look: the left stick rolls it (about its line to the ship) and draws it in or out
    const camLS = L && session.views[kind] === 'chase';
    // in free look the roll (keys or stick) is the camera's, not the ship's: the chase camera's about its line to the
    // ship, your head's from the seat
    const lookRoll = L ? kv('ship.kRollRight', 'ship.kRollLeft') + A('ship.roll') : 0;
    if (camLS) { L.droll = (L.droll || 0) + lookRoll * 1.6 * dt; L.zoom = Math.max(0.25, Math.min(6, (L.zoom || 1) * Math.exp(A('ship.ahead') * 1.4 * dt))); }
    else if (L) L.roll = Math.max(-1.2, Math.min(1.2, (L.roll || 0) + lookRoll * 1.6 * dt));
    else { ps += touch.aim[1]; ys += touch.aim[0]; } // the touch screen's aim pad
    const pitch = cl(stick[1] + kv('ship.kPitchUp', 'ship.kPitchDown') + ps);
    const yaw = cl((stick[0] + ys) * (controls.invertFlyX ? -1 : 1) + kv('ship.kYawRight', 'ship.kYawLeft')); // (the X invert: the stick and the mouse, not the keys)
    let roll = L ? 0 : kv('ship.kRollRight', 'ship.kRollLeft');
    let side = kv('ship.kRight', 'ship.kLeft') + A('ship.lat');
    let up = kv('ship.kUp', 'ship.kDown') - A('ship.vert');
    if (landing) { side += A('ship.roll'); roll += (Hd('ship.thrUp') ? 1 : 0) - (Hd('ship.thrDown') ? 1 : 0); if (pad.connected && !panel) up += pad.rt - pad.lt; }
    else if (session.altFlight) { side += A('ship.altLat'); up += A('ship.altVert'); }
    else if (!L) roll += A('ship.roll');
    roll += touch.roll;
    // no boost with the gear down (on a controller its B is close to hand while landing)
    let boost = kb('ship.boost') || pending.boost;
    if (boost && c && c.gear) { boost = false; pending.boost = false; }
    return { pitch, yaw, roll: cl(roll), side: cl(side), up: cl(up), boost };
  }
  const pending = { sc: false, gear: false, launch: false, jump: false, boost: false };
  // the touch screen's flying controls (flytouch.js): their state, read in input(); their buttons run commands
  const touch = flyTouch((cmd) => { if (session && flying && !panel) command(cmd); }).fly;

  // ───────── hyperspace ─────────
  // ───────── exploration: the full-spectrum scanner, close passes that map a world, the data to sell ─────────
  const bodyType = (() => { const cache = new Map(); return (sys, id) => { if (session && sys === session.systemId && session.scene.byId[id]) return session.scene.byId[id].type; if (!cache.has(sys)) cache.set(sys, Object.fromEntries(getSystem(session.seed, sys, data.space).bodies.map((b) => [b.id, b.type]))); return cache.get(sys)[id] || 'rocky'; }; })();
  const firstHere = () => !inhabited(session.seed, starById(session.seed, session.systemId, data.space) || { id: session.systemId, pos: session.scene.sys.pos });
  const scanOpts = () => ({ first: firstHere(), survey: survey() });
  /** The system's worlds as the scanner's signals. */
  const signals = () => session.scene.bodies.filter((b) => b.kind !== 'star').map((b) => ({ ...signalOf(b), b }));
  function fssStep(dt) {
    const F = panel, sig = signals(), held = (n) => keys.has(n);
    const tuneIn = (held('d') || held('ArrowRight') ? 1 : 0) - (held('a') || held('ArrowLeft') ? 1 : 0) + caxis('fss.tune');
    // zoom: Q out, E in (the triggers), the band narrowing round the tuner, and the tuning finer with it
    const zIn = (held('e') ? 1 : 0) - (held('q') ? 1 : 0) + Math.max(0, caxis('fss.zoomIn')) - Math.max(0, caxis('fss.zoomOut'));
    F.zoom = Math.max(1, Math.min(8, (F.zoom || 1) * Math.exp(zIn * 1.6 * dt)));
    const near = sig.find((x) => Math.abs(x.at - F.tune) < 0.05 / F.zoom);
    F.tune = Math.max(0, Math.min(1, F.tune + (tuneIn * (near ? 0.12 : 0.35) * dt) / F.zoom)); // slower as a signal comes in
    if (F.res) {
      const x = sig.find((q) => q.id === F.res.id);
      if (!x || Math.abs(x.at - F.tune) > 0.04) { F.res = null; return; }
      F.res.t += dt * crewFx().scan; // (faster with a navigator)
      if (F.res.t >= 1.2) {
        F.res = null;
        if (chart(profile, session.systemId, x.id, 1, scanOpts())) { comm('Scanner', `Resolved: ${x.b.name}, ${x.label.toLowerCase()}. ${worldValue(x.b.type, 1, scanOpts()).toLocaleString('en-US')} cr of data`); sound.play('beep', { k: 0.8 }); save(); }
      }
    }
  }
  function fssKey(k) {
    const sys = session.systemId, C = chartOf(profile, sys);
    if (k === "'" || k === 'Escape' || k === 'Backspace') { if (panel.help && k !== "'") { panel.help = false; return; } panel = null; return; }
    if (k === 'h' || k === 'help') { panel.help = !panel.help; return; }
    if (k === 't' || k === 'target') {
      // the signal tuned, once resolved: targeted, to fly to
      const x = signals().find((q) => Math.abs(q.at - panel.tune) < 0.03 / (panel.zoom || 1) + 0.01);
      if (!x) return say('Tune to a signal first', 1.4);
      if (!((C && C.bodies[x.id]) >= 1)) return say('Resolve it first: then it can be targeted', 1.6);
      setTarget(x.id); sound.play('beep', { k: 0.6 });
      return say(`Target: ${x.b.name}`, 1.4);
    }
    if (k === ' ' || k === 'Enter') {
      if (!C || !C.honk) {
        honk(profile, sys, scanOpts()); sound.play('scIn');
        const n = signals().length;
        comm('Scanner', `Discovery scan: ${n} signal${n === 1 ? '' : 's'} besides the star${firstHere() ? '. Nobody has charted this system: first discovery' : ''}`);
        save(); return;
      }
      const x = signals().find((q) => Math.abs(q.at - panel.tune) < 0.03);
      if (!x) return say('Tune to a signal first (A/D or the left stick)', 1.6);
      if ((C.bodies[x.id] || 0) >= 1) return say(`${x.b.name}: resolved already`, 1.4);
      panel.res = { id: x.id, t: 0 };
    }
  }
  /** The scanner's view, for panels.js. */
  function fssData() {
    const C = chartOf(profile, session.systemId) || { honk: false, bodies: {} }, sig = signals();
    const focus = sig.reduce((b, x) => (Math.abs(x.at - panel.tune) < (b ? Math.abs(b.at - panel.tune) : 0.05) ? x : b), null);
    const L = labelOf;
    return {
      sysName: session.scene.sys.name, honked: C.honk, tune: panel.tune, prog: panel.res ? panel.res.t / 1.2 : 0, texSeed: session.scene.texSeed, t: session.t,
      signals: sig.map((x) => ({ at: x.at, c: x.c, h: Math.max(3, Math.min(14, Math.log10(x.b.R) * 3)), level: C.bodies[x.id] || 0 })),
      zoom: panel.zoom || 1, help: !!panel.help, keys: pad.connected ? { resolve: L('fss.resolve'), close: L('fss.close'), target: L('fss.target'), help: L('fss.help'), zoom: `${L('fss.zoomOut')}/${L('fss.zoomIn')}`, tune: 'LEFT STICK' } : { resolve: 'SPACE', close: "'", target: 'T', help: 'H', zoom: 'Q/E', tune: 'A/D' },
      focus: focus ? { b: focus.b.b, name: (C.bodies[focus.id] || 0) >= 1 ? focus.b.name : 'Unresolved signal', label: (C.bodies[focus.id] || 0) >= 1 ? focus.label : '', level: C.bodies[focus.id] || 0 } : null,
      resolved: sig.filter((x) => (C.bodies[x.id] || 0) >= 1).length, total: sig.length,
      value: (unsold(profile, bodyType).find((u) => u.sys === session.systemId) || { value: 0 }).value,
      hint: pad.connected ? `${L('fss.resolve')} ${C.honk ? 'RESOLVE' : 'DISCOVERY SCAN'}  LEFT STICK TUNE  ${L('fss.zoomOut')}/${L('fss.zoomIn')} ZOOM  ${L('fss.target')} TARGET  ${L('fss.help')} HELP  ${L('fss.close')} CLOSE` : `SPACE ${C.honk ? 'RESOLVE' : 'DISCOVERY SCAN'}  A/D TUNE  Q/E ZOOM  T TARGET  H HELP  ' CLOSE`,
    };
  }
  /** A close pass over a world maps it: a few seconds low over it, in normal space or slow gravity drive. */
  function mapStepClose(dt) {
    const sh = session.ship, sc = session.scene;
    if (flying !== 'ship' || (sh.mode !== 'normal' && sh.mode !== 'gravity')) { session.mapping = null; return; }
    const w = W(sh).p;
    let best = null;
    for (const b of sc.bodies) { if (b.kind === 'star') continue; const alt = v3.len(v3.sub(w, b.c)) - b.R; if (alt < b.R * 0.6 && (!best || alt / b.R < best.k)) best = { b, k: alt / b.R }; }
    const C = chartOf(profile, session.systemId);
    if (!best || (C && (C.bodies[best.b.id] || 0) >= 2)) { session.mapping = null; return; }
    if (!session.mapping || session.mapping.id !== best.b.id) session.mapping = { id: best.b.id, name: best.b.name, t: 0 };
    session.mapping.t += dt * (sh.mode === 'gravity' ? 0.6 : 1);
    if (session.mapping.t >= 9) {
      chart(profile, session.systemId, best.b.id, 2, scanOpts());
      comm('Scanner', `Mapped: ${best.b.name}. ${worldValue(best.b.type, 2, scanOpts()).toLocaleString('en-US')} cr of data, to sell at a station's cartographics`);
      sound.play('beep', { k: 0.9 }); session.mapping = null; save();
    }
  }

  // ───────── the galaxy map ─────────
  // what the map shows: the filter panel (Tab, RB), kept with the record (see mapfilter.js)
  const mapFilter = () => (profile.mapFilter = cleanFilter(profile.mapFilter));
  // the map's view (standard, realistic), kept with the record; its row heads the filter panel, V (Y+RB) switches it
  const galMapView = () => galViewOf(profile.galMapView);
  const VIEW_ROW = { id: 'galView', label: 'Realistic view', kind: 'check', group: 'VIEW' };
  // the names of systems (both views) and the faction bubbles round settled systems: two more rows of the VIEW group, kept with the record
  const NAMES_ROW = { id: 'galNames', label: 'System names', kind: 'check', group: 'DISPLAY' };
  const BUBBLES_ROW = { id: 'galBubbles', label: 'Faction bubbles', kind: 'check', group: 'VIEW' };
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
    say(`The map: ${profile.galMapView === 'realistic' ? 'realistic view' : 'standard view'}`, 1.2);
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
    else if (key === 'lanes') { const R = routeSet(); R.lanes = to; profile.routeSet = R; panel.galKey = null; panel.lanes = null; }
    else setShowKey(profile, key, to);
    filterChanged();
  }
  const showState = () => Object.fromEntries(SHOW_DEFS.map(([key]) => [key === 'galNames' ? 'names' : key, showOf(key)]));
  // the three pages of the map's filter panel: MAP MODE (its legend, built for the mode), DISPLAY and FILTERS
  const FILTER_ROWS = filterRows({
    cls: Object.fromEntries(Object.entries(data.space.starClasses).map(([k, v]) => [k, v.label || ''])),
    faction: { meridian: factionName('meridian'), lantern: factionName('lantern'), hale: factionName('hale'), cobalt: factionName('cobalt') },
  });
  const DISPLAY_ROWS = [VIEW_ROW, BUBBLES_ROW, TERRITORY_ROW, SIZE_ROW, POP_ROW, STEM_ROW, MARK_ROW, MARK_R_ROW, FILL_ROW, JOIN_ROW, SMOOTH_ROW, ...SHOW_ROWS]; // (FILL_ROW and JOIN_ROW: src/flight/tolerances.js; fpRows leaves out the ones the territory in force doesn't use)
  const FP_PAGES = [['mode', 'MODE'], ['display', 'DISPLAY'], ['filters', 'FILTERS']];
  const fpPage = () => (FP_PAGES.some((p) => p[0] === panel.fpPage) ? panel.fpPage : 'mode');
  /** The map's mode (which category colors the stars, what it hides, whether it goes to the route): kept with the record. */
  const mapMode = () => (profile.mapMode = cleanMapMode(profile.mapMode));
  /** The rows of the open page (the mode's legend as the mode makes it). */
  const fpRows = () => (fpPage() === 'mode' ? mapModeRows(mapMode()) : fpPage() === 'display' ? DISPLAY_ROWS.filter((r) => (r !== FILL_ROW && r !== JOIN_ROW && r !== SMOOTH_ROW) || toleranceRows(territoryOf(profile.galTerritory)).includes(r)) : FILTER_ROWS);
  const profCache = new Map();
  /** A settled system's profile, worked out once (the same every time). */
  const profOf = (id) => { let p = profCache.get(id); if (!p) { p = systemProfile(session.seed, id, data.space); profCache.set(id, p); if (profCache.size > 20000) profCache.clear(); } return p; };
  const modeCtx = { profileOf: (r) => profOf(r.id), visited: (id) => id === session.systemId || !!(profile.visited && profile.visited[id]) || !!chartOf(profile, id) };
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
  function mapModeChanged() { panel.preview = null; panel.lanes = null; filterChanged(); }
  const popCache = new Map();
  /** Where you are, for the map: its id, name and place, and (for its bubble) its main faction and population. */
  function here0() {
    const sc = session.scene, who = inhabited(session.seed, starById(session.seed, sc.sys.id, data.space) || { id: sc.sys.id, pos: sc.sys.pos });
    const MM = mapMode(), st = starById(session.seed, sc.sys.id, data.space);
    return { id: sc.sys.id, name: sc.sys.name, pos: sc.sys.pos, faction: who ? who.faction : null, pop: who && bubblesOn() ? popOf({ id: sc.sys.id }) : 0, mcolor: st && MM.mode !== 'default' ? modeColor(MM, mwRec(st), modeCtx) : null }; // (mcolor: its dot in the mode's color, as any star's)
  }
  /** Whether the filter lets the system you're in through (its bubble follows the filter, which never hides its star). */
  function hereShown(F) { const st = starById(session.seed, session.scene.sys.id, data.space); return !!st && !hiddenOnMap(F, mapMode(), mwRec(st)); }
  /** A system's population, worked out once (the profile is the same every time). */
  const popOf = (s) => { if (!popCache.has(s.id)) popCache.set(s.id, (systemProfile(session.seed, s.id, data.space) || { population: 0 }).population); return popCache.get(s.id); };
  /** The filter panel's state for drawing: the open page's rows, each one's state, the selection, the stars' colors. */
  function filterPanel() {
    const F = mapFilter(), MM = mapMode(), page = fpPage(), rows = fpRows();
    panel.fpSel = Math.max(0, Math.min(rows.length - 1, panel.fpSel || 0));
    // (the stars' swatches as the view draws them: the realistic view's own light's colors)
    const colors = Object.fromEntries(Object.entries(data.space.starClasses).map(([k, v]) => [k, galMapView() === 'realistic' && GLINT[k] ? GLINT[k].c : hex(v.color || '#ffffff')]));
    const L = labelOf;
    const stateOf = (r) => (page === 'mode' ? mapModeRowState(MM, r) : r === VIEW_ROW ? { on: galMapView() === 'realistic' } : r === BUBBLES_ROW ? { on: bubblesOn() } : r === TERRITORY_ROW ? { text: territoryLabel(profile.galTerritory) } : r === FILL_ROW ? { text: fillText(profile.galFill), at: fillFrac(profile.galFill) } : r === JOIN_ROW ? { text: joinText(profile.galJoin), at: joinFrac(profile.galJoin) } : r === SMOOTH_ROW ? { text: smoothingLabel(profile.galSmoothing) } : r === SIZE_ROW ? { text: sizeText(profile.galSysSize), at: sizeFrac(profile.galSysSize) } : r === POP_ROW ? { text: popScaleText(profile.galPopScale), at: popScaleFrac(profile.galPopScale) } : r === STEM_ROW ? { text: stemRadiusText(profile.galStemR), at: stemRadiusFrac(profile.galStemR) } : r === MARK_R_ROW ? { text: markRadiusText(profile.galMarkR), at: markRadiusFrac(profile.galMarkR) } : r === MARK_ROW ? { text: MARKERS.find((m) => m.id === marker()).label } : r.show || r === NAMES_ROW ? { on: showOf(r.show || 'galNames') } : rowState(F, r));
    return { pages: FP_PAGES.map(([id, name]) => [id, name]), page, rows, states: rows.map(stateOf), sel: panel.fpSel, colors,
      hints: pad.connected ? [`${L('map.choose')} SWITCH  ${L('map.back')} CLOSE`, `${L('map.route')}/${L('map.filters')} PAGES`] : ['ENTER SWITCH  TAB PAGE', 'O MODE  I DISPLAY'] };
  }
  const starInfo = new Map();
  /** A star's details for the map's panel: its name, class, where it is, and its profile (who's there, how many, their factions, its worlds). */
  function starLines(s) {
    const seed = session.seed, cls = data.space.starClasses[s.cls] || {};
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
    const lines = [base.name, cls.label || s.cls, coords, s.reach ? `${s.d.toFixed(1)} ly · ${Math.ceil(s.fuel * 100)}% of a tank` : `${s.d.toFixed(1)} ly · out of range`, `Sector: ${sectorOf(s.pos).name}`, ...base.rest]; // (the sector it lies in: src/flight/sectors.js)
    if (session.ship.fuel < s.fuel && s.reach) lines.push('Not enough fuel');
    return { name: base.name, lines };
  }
  /** Center the map on a star: the camera glides to it, so the crosshair in the middle sits on it. */
  function centerOn(s) {
    const cam = panel.cam;
    if (cam && s) { const keep = panel.stepFrom; mapGo(focusFor(s.pos, s.id === 'real:sol'), null, s.id === 'real:sol'); panel.stepFrom = keep; } // (stepping goes on from where it began)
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
    const cam = panel && panel.cam;
    if (!cam) return;
    cam.dropTo = sol ? 0 : 1; // (the grid 1 ly under the pick, on it at Sol: eased in mapStep; panning leaves it be)
    cam.zTarget = null; panel.stepFrom = null;
    if (farFrom(cam.focus, cam.dist, to)) { cam.goTo = null; cam.distTarget = null; cam.fly = { plan: flyPlan(cam.focus, cam.dist, to, zoom || (cam.dist > 60 ? 26 : cam.dist)), t: 0 }; return; }
    cam.fly = null; cam.goTo = to.slice();
    if (zoom) cam.distTarget = zoom;
  }
  // the Milky Way's map: the galaxy's own stars by the zoom tiers to a budget (src/flight/galview.js), each star's
  // record kept while you're in the same system with the same drive
  let mwField = null, mwRecsKey = '';
  const mwRecs = new Map();
  const MW_MARKS = landmarks(MW1_REGIONS);
  /** A star as the Milky Way's map has it: as the map's records are, its station looked for only when something asks. */
  function mwRec(s) {
    let r = mwRecs.get(s.id);
    if (r) return r;
    const seed = session.seed, here = session.scene.sys.pos;
    const d = Math.hypot(s.pos[0] - here[0], s.pos[1] - here[1], s.pos[2] - here[2]), cls = data.space.starClasses[s.cls] || {}, who = inhabited(seed, s);
    let stn;
    r = { id: s.id, pos: s.pos, cls: s.cls, color: hex(cls.color || '#ffffff'), d, fuel: jumpFuelNow(d), reach: d <= jumpRange(), inhabited: !!who, faction: who && who.faction, frontier: !!(who && who.frontier), scoop: !!cls.scoopable, name: null, lines: null, raw: s, vis: 0,
      get station() { if (stn === undefined) stn = who ? !!stationIn(seed, s.id, data.space) : false; return stn; } };
    if (mwRecs.size > 20000) mwRecs.clear();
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
    if (show.ships) for (const r of fleetOf(profile)) put(shipMarks, r.id === profile.shipId ? (session.at ? session.systemId : null) : r.at && !r.at.arrives ? r.at.system : null);
    return { filter: [filterSummary(F), modeSummary(MM)].filter(Boolean).join(', '), modeLabel: MM.mode === 'default' ? '' : modeLabel(MM.mode), show, missionMarks, shipMarks };
  }
  /**
   * The Milky Way's galaxy map, each frame: the camera's view; the stars of the zoom's tier, chosen to the budget and
   * each faded by how far in it it is; Sol, the pick, the jump and the route's stops always (and Sagittarius A*); the
   * names where the spec writes them; the lanes from where you are; the landmarks.
   */
  function galaxyData() {
    const sc = session.scene, seed = session.seed, here = sc.sys.pos, sh = session.ship;
    const cam = panel.cam || (panel.cam = { focus: focusFor(here, sc.sys.id === 'real:sol'), yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH, dist: 26, drop: sc.sys.id === 'real:sol' ? 0 : 1, dropTo: sc.sys.id === 'real:sol' ? 0 : 1 });
    const v = galView(cam, { w: UI.UW, h: UI.UH }), tier = microTier(cam.dist), F = mapFilter();
    if (!mwField || mwField.seed !== seed) mwField = { seed, f: starField(seed, data.space) };
    mwField.f.update(v, tier, { budget: BUDGET });
    const drawn = mwField.f.drawn(); // (the chosen, and those just dropped, fading out: none pops)
    const rk = `${sc.sys.id}|${shipType().id}|${jumpRange()}|${jumpFuelNow(10).toFixed(5)}`;
    if (rk !== mwRecsKey) { mwRecs.clear(); mwRecsKey = rk; panel.lanes = null; }
    const stars = [];
    for (const { st, w } of drawn) if (st.id !== sc.sys.id) { const r = mwRec(st); r.vis = starAlpha(v, tier, r.pos) * tier.k * w; r.exempt = false; stars.push(r); }
    // never culled, always pickable: Sol, the pick, the jump, the route's stops; and Sagittarius A*, a landmark
    const have = new Map(stars.map((s) => [s.id, s]));
    for (const id of exemptIds({ hereId: sc.sys.id, selId: panel.selId, jumpId: sh.jumpTo && sh.jumpTo.id, route: session.route })) {
      let s = have.get(id);
      if (!s) {
        let st = null;
        try { st = starById(seed, id, data.space); } catch { st = null; }
        if (!st) continue;
        s = mwRec(st); stars.push(s); have.set(id, s);
      }
      s.vis = 1; s.exempt = true;
    }
    const MM = mapMode();
    // (what a filter or a mode hides is hidden, Sol, the pick and the jump too, stem, name, bubble and emblem with it; only a stop of the plotted route stays drawn, so the route's line isn't broken)
    const stops = new Set(session.route ? session.route.stops.map((x) => x.id) : []);
    for (const s of stars) { s.filtered = hiddenOnMap(F, MM, s); s.onRoute = stops.has(s.id); s.hidden = s.filtered && !s.onRoute; s.mcolor = MM.mode === 'default' ? null : modeColor(MM, s, modeCtx); }
    let sel = panel.selId ? stars.findIndex((s) => s.id === panel.selId) : -1;
    // (none picked yet: the nearest to you, once the stars round you have come in)
    if (sel < 0 && stars.length && !panel.selId && !panel.unpicked && mwField.f.complete) { sel = stars.reduce((b, s, i) => (s.d < stars[b].d ? i : b), 0); panel.selId = stars[sel].id; mapGo(focusFor(stars[sel].pos, stars[sel].id === 'real:sol'), null, stars[sel].id === 'real:sol'); } // (the grid glides under it, as under any pick)
    panel.sel = sel;
    // names: where the spec writes them (round the grid's center close in), and always the pick's and the jump's
    for (const s of stars) {
      s.labelA = s.vis > 0 ? labelAlpha(cam.dist, s.pos, v.center, v.planeZ) * Math.min(1, s.vis * 1.5) : 0;
      if (s.name === null && (s.labelA > 0.01 || s.exempt || (s.raw.real && galMapView() === 'realistic'))) s.name = systemName(seed, s.id); // (the realistic view names the real stars)
    }
    if (stars[sel] && !stars[sel].lines) Object.assign(stars[sel], starLines({ ...stars[sel].raw, d: stars[sel].d, fuel: stars[sel].fuel, reach: stars[sel].reach }));
    let fuelRange = 0;
    for (let d = 0; d <= jumpRange(); d += 0.5) if (jumpFuelNow(d) <= sh.fuel) fuelRange = d;
    // the jump lanes from where you are, among the stars round you (not the ones in view), faded out as the map zooms out
    let lanes = null;
    const laneA = 1 - smoothstep(150, 400, cam.dist);
    if (routeSet().lanes && laneA > 0) {
      const lk = `${sc.sys.id}:${JSON.stringify(F)}:${MM.mode}:${(MM.hidden[MM.mode] || []).join(',')}:${routeSet().mode}:${routeHop().toFixed(2)}:${Math.round(sh.fuel * 100)}`;
      if (!panel.lanes || panel.lanes.key !== lk) {
        // (the 400 nearest, as the old map's lanes take: within 30 ly round Sol, farther where the stars are sparse)
        let ring = neighbors(seed, here, 30, data.space);
        if (ring.length < 400) ring = neighbors(seed, here, 60, data.space);
        const near = ring.filter((s) => s.id !== sc.sys.id).slice(0, 400).map(mwRec);
        for (const s of near) s.hidden = hiddenOnMap(F, MM, s);
        panel.lanes = { key: lk, list: jumpLanes(near, here) };
      }
      lanes = panel.lanes.list;
    }
    const pv = sel >= 0 && !panel.fp && !panel.bm ? routePreview(stars[sel]) : null;
    return { here: here0(), hereShown: hereShown(F), ...mapExtras(F, MM), stars, range: jumpRange(), fuelRange, shown: stars.filter((s) => !s.hidden && s.vis > 0.05).length, route: routeView(), lanes, preview: pv && !pv.error ? pv : null,
      mw: { view: v, tier, planeZ: v.planeZ, macro: macroAlpha(cam.dist), stems: 1, stemR: stemRadius(), markR: markRadius(), marker: marker(), laneA, marks: MW_MARKS, loading: !mwField.f.complete } };
  }
  /** The galaxy map's camera, each frame: moved over the plane and up and down, turned round its focus, zoomed; gliding where it's been sent. */
  function mapStep(dt) {
    holdStep();
    const cam = panel.cam;
    if (!cam) return;
    // Elite's keys: WASD over the plane, R and F (or Space and C) up and down, Q and E turn, T and G tilt
    const kk = (n) => !panel.search && keys.has(n); // (typing a search moves nothing)
    const fwdIn = (kk('w') ? 1 : 0) - (kk('s') ? 1 : 0) - (panel.vert ? 0 : caxis('map.moveY'));
    const sideIn = (kk('d') ? 1 : 0) - (kk('a') ? 1 : 0) + caxis('map.moveX');
    const upIn = (kk('r') || kk(' ') ? 1 : 0) - (kk('f') || kk('c') ? 1 : 0) - (panel.vert ? caxis('map.moveY') : 0);
    cam.yaw += ((kk('e') ? 1 : 0) - (kk('q') ? 1 : 0)) * 1.4 * dt;
    cam.pitch = Math.max(-1.45, Math.min(1.45, cam.pitch + ((kk('g') ? 1 : 0) - (kk('t') ? 1 : 0)) * 1.1 * dt));
    const sp = cam.dist * 0.9 * dt, fw = [-Math.sin(cam.yaw), Math.cos(cam.yaw)], rt = [Math.cos(cam.yaw), Math.sin(cam.yaw)];
    if (Math.abs(fwdIn) + Math.abs(sideIn) > 0.05) { cam.goTo = null; panel.stepFrom = null; cam.fly = null; } // moving it yourself ends a glide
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
    return pickAt(panel.gal ? panel.gal.stars : [], x, y, MAP_PICK_R, onStars);
  }
  /**
   * A press on the galaxy map (src: what pressed: 'pad', 'mouse', 'key'): a star picked, or on the one picked, a hold
   * begun. onStars: a click where the pointer is (a star by its dot or its foot); else the sight's, by the stem's foot.
   */
  function mapPick(x, y, src = 'pad', onStars = false) {
    const best = starAt(x, y, onStars);
    if (!best) return say('No star there', 1.2);
    // on the picked star again: a hold plots (or clears) its route, a tap lets it go (your own system: let go at once)
    if (panel.selId === best.id) { if (best.id === session.scene.sys.id) return unpick(); return startHold(best, src); }
    panel.selId = best.id;
    panel.stepFrom = null;
    centerOn(best); // the camera glides to the picked star, the crosshair onto it
  }
  /**
   * The galaxy map's search: what's typed, the stars it looks through (those within SEARCH_LY of you, named, and the
   * bookmarked systems), what it found, and the controller's keyboard.
   */
  function openSearch() {
    const here = session.scene.sys.pos, marks = bookmarkedSystems(profile).filter((b) => b.pos).map((b) => ({ id: b.sys, pos: b.pos, name: b.name, mark: true }));
    panel.search = { q: '', sel: 0, focus: 'keys', kr: 0, kc: 0, pool: searchPool(session.seed, here, data.space, SEARCH_LY, marks), results: [] };
    // Mavis 1102 by its own name too, wherever it is
    const cin = mavisEntry(session.seed, data.space);
    if (cin) { const s = panel.search.pool.find((x) => x.id === cin.id); if (s) s.name = cin.name; else panel.search.pool.push({ ...cin, dist: Math.hypot(...cin.pos.map((v, i) => v - here[i])) }); }
    for (const m of marks) { const s = panel.search.pool.find((x) => x.id === m.id); if (s) s.mark = true; }
    panel.fp = false; panel.bm = false; panel.rs = false;
    sound.play('ui');
  }
  /** The search's query changed: look again. */
  function searchFor(q) {
    const S = panel.search;
    S.q = q.slice(0, 22); S.results = searchSystems(S.pool, S.q); S.sel = 0;
  }
  /** Go to what the search found: the map picks it and glides there (zoomed in to stars if it was out past them). */
  function searchPick(r) {
    panel.search = null;
    if (!r) return;
    panel.selId = r.id; panel.unpicked = false; panel.stepFrom = null; panel.preview = null;
    mapGo(focusFor(r.pos, r.id === 'real:sol'), panel.cam && panel.cam.dist > 60 ? 26 : null, r.id === 'real:sol'); // (far: the map flies there)
    sound.play('ui');
    say(`The map: ${r.name}`, 1.2);
  }
  /** A key in the search: typing, Backspace rubbing out (closing it, empty), up and down through what it found, Enter going there. */
  function searchKey(k) {
    const S = panel.search, n = S.results.length;
    if (k === 'Escape' || k === '/') { panel.search = null; return; }
    if (k === 'Backspace') { if (!S.q) panel.search = null; else searchFor(S.q.slice(0, -1)); return; }
    // (typed on the keyboard, the list is what the arrows move in; the controller's keyboard is above it)
    if (k === 'ArrowDown') { if (S.focus === 'keys' && n && pad.connected) { S.focus = 'list'; S.sel = 0; } else { S.focus = 'list'; S.sel = Math.min(Math.max(0, n - 1), S.sel + 1); } return; }
    if (k === 'ArrowUp') { if (S.focus === 'list' && S.sel === 0 && pad.connected) S.focus = 'keys'; else S.sel = Math.max(0, S.sel - 1); return; }
    if (k === 'Enter') return searchPick(S.results[S.focus === 'list' || !pad.connected ? S.sel : 0]);
    if (k.length === 1 && /[a-z0-9 ]/i.test(k)) { searchFor(S.q + k); S.focus = pad.connected ? 'keys' : 'list'; }
  }
  /** The search with a controller: the D-pad over its keyboard and down into what it found, A typing or going, B rubbing out. */
  function searchPad() {
    const S = panel.search, rows = SEARCH_KEYS;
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
    if (ctap('map.back')) { if (S.q) searchFor(S.q.slice(0, -1)); else panel.search = null; }
    if (ctap('map.search')) panel.search = null;
  }
  /** Let go of the picked star (none picked). */
  function unpick() { panel.selId = null; panel.unpicked = true; panel.hold = null; panel.preview = null; sound.play('ui'); }
  /** How long a press is held on the picked star to plot a route to it, or to clear the one there (s); a tap, under TAP_S, unpicks it. */
  const HOLD_S = 1, TAP_S = 0.35;
  /** Begin holding on the picked star: plotting a route to it, or clearing the route that goes there. */
  function startHold(s, src) {
    if (!s) return;
    if (s.id === session.scene.sys.id) return say('You are here', 1.2);
    const action = session.route && session.route.to === s.id ? 'clear' : 'plot';
    panel.hold = { id: s.id, t0: now(), src, action, k: 0, done: false };
  }
  /** The hold, each frame: a tap lets the star go; let go partway and nothing happens; held its second, the route is plotted (or cleared). */
  function holdStep() {
    const h = panel.hold;
    if (!h) return;
    const still = h.src === 'pad' ? cheld('map.choose') : h.src === 'mouse' ? !!panel.mouseHeld : keys.has('Enter');
    if (!still) { const tap = !h.done && now() - h.t0 < TAP_S; panel.hold = null; if (tap) unpick(); return; }
    if (h.done) return;
    h.k = Math.min(1, (now() - h.t0) / HOLD_S);
    if (h.k < 1) return;
    h.done = true;
    const s = panel.gal && panel.gal.stars.find((x) => x.id === h.id);
    if (h.action === 'clear') clearRoute();
    else if (s) { if (!s.lines) Object.assign(s, starLines({ ...s.raw, d: s.d, fuel: s.fuel, reach: s.reach })); setJump(s); sound.play('beep', { k: 0.8 }); }
  }
  /**
   * The system map's plotting, as the galaxy map's: hold the button on the pick and a ring fills round it; held its
   * second, the course is plotted (the pick targeted; in another system, the route there). On what's targeted already,
   * the hold clears it. Let go early, nothing.
   */
  function startMapHold(it) {
    if (!it || (panel.mhold && panel.mhold.id === it.id)) return; // (the key's repeat: the hold's going already)
    if (panel.cursorOn && panel.cur && !panel.cur.lock && !(!panel.focus && panel.follow !== false) && (panel.cur.k < 0.5 || panel.cur.tid == null)) return say('Point the cursor at something first', 1.2); // (in a world's view, on nothing: the pick has only fallen back to the world)
    const other = panel.sysId && panel.sysId !== session.scene.sys.id;
    const src = pad.connected && (cheld('menu.choose') || cheld('map.choose')) ? 'pad' : 'key';
    panel.mhold = { id: it.id, it, other, src, t0: now(), k: 0, action: !other && session.target === it.id ? 'clear' : 'plot' };
  }
  function mapHoldStep() {
    const h = panel && panel.mhold;
    if (!h) return;
    const still = h.src === 'pad' ? cheld('menu.choose') || cheld('map.choose') : keys.has('Enter');
    if (!still) { panel.mhold = null; if (now() - h.t0 < TAP_S) say(`Hold ${pad.connected ? labelOf('menu.choose') : 'Enter'} to ${h.action === 'clear' ? 'clear the course' : 'plot a course'}`, 1.4); return; }
    h.k = Math.min(1, (now() - h.t0) / HOLD_S);
    if (h.k < 1 || h.done) return;
    h.done = true; panel.mhold = null;
    if (h.action === 'clear') { session.target = null; sound.play('beep', { k: 0.5 }); return say('Course cleared', 1.4); }
    sound.play('beep', { k: 0.8 });
    if (h.other) plotToPick(h.it); else setTarget(h.id);
  }
  /** Where the pick is on the map now ({ x, y, s }), for the hold's ring. */
  function mapHoldAt() {
    const h = panel.mhold, list = panel.focus ? panel.things || [] : panel.items || [], it = list.find((x) => x.id === h.id) || (panel.focus && list[0]);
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
    const t = now(), C = panel.cur || (panel.cur = { x: null, y: null, k: 0, s: 6, t, id: null }), dt = Math.min(0.1, t - C.t);
    C.t = t;
    const F = panel.focus, round = !!F && F.kind !== 'port', view = F ? `focus:${F.id}` : `map:${mapView()}`;
    const W = size ? size.w : 320, H = size ? size.h : 180, MW = W - 108;
    const LV = lockedView(), ctr = orreryCenter(W, H); // (the 3D orrery and a world's view: the cursor is locked at the middle; the sticks, keys and mouse move the view's look-at point instead)
    const list = F ? (panel.things || []).filter((th) => !th.hidden && th.at) : (panel.items || []).filter((it) => it.at);
    const pickId = F ? F.pick : (panel.items || [])[panel.sel || 0] && panel.items[panel.sel || 0].id;
    // (into a world or out, or another view: the cursor starts on the pick; in a world's view, held on it only as a
    // step would hold it, so on the world itself it's a ring in the middle)
    if (C.view !== view) { C.view = view; C.x = null; C.k = 0; C.ox = null; C.lock = null; C.pk = null; if (round) { C.id = pickId; if (pickId != null && pickId !== F.id) C.lock = pickId; } } // (a view opened on a port, round the far side or not: held on it as a step holds)
    const pick = list.find((it) => it.id === pickId), worldId = round && panel.things && panel.things[0] ? panel.things[0].id : null;
    // (on its pick in a world's view, carried along with it as it moves on the screen)
    if (round && pick && C.pk && C.tid === pickId) { C.x += pick.at[0] - C.pk[0]; C.y += pick.at[1] - C.pk[1]; }
    // the pick moved some other way (stepped, or a click): the cursor goes with it
    if (C.x == null || (pick && C.id !== pickId)) { if (pick) { C.x = pick.at[0]; C.y = pick.at[1]; } else if (C.x == null) { C.x = MW / 2; C.y = H / 2; } }
    // (stepped to by the D-pad, the bumpers or a click: the cursor holds on that pick, even one hidden or turning into
    // view, until the stick moves; picking by where it is waits till then)
    if (C.id != null && C.id !== pickId) C.lock = pickId;
    const mx = LV ? 0 : caxis('map.moveX'), my = LV ? 0 : caxis('map.moveY'), moving = LV ? t - (panel.panAt ?? -9) < 0.25 : Math.hypot(mx, my) > 0.12; // (locked: moving is the view being moved or turned, a moment after)
    if (moving) { if (!LV) { C.x += mx * 150 * dt; C.y += my * 150 * dt; } C.lock = null; C.mt = t; }
    else if (C.lock === pickId && pick) { C.x = pick.at[0]; C.y = pick.at[1]; }
    else if (LV) { C.x = ctr[0]; C.y = ctr[1]; }
    if (LV && moving) { C.x = ctr[0]; C.y = ctr[1]; }
    if (F) F.sweep = round && moving; // (a pick the stick only passes over isn't framed: the view waits till it rests)
    // (a pick it's on gone round the far side as the world turns: held on, as a stepped pick is, till the stick moves)
    if (!moving && round && !pick && C.tid === pickId && pickId !== worldId && (panel.things || []).some((th) => th.id === pickId && th.hidden)) C.lock = pickId;
    C.x = Math.max(4, Math.min(MW - 4, C.x)); C.y = Math.max(18, Math.min(H - 22, C.y));
    // (in a world's view, picked by where it is only while the stick moves it, and a moment after: at rest, what drifts
    // under it (the world turning, a moon going round) isn't picked; it stays on the pick it's carried with)
    const locked = C.lock != null && C.lock === pickId;
    // (the 3D orrery: the camera following a pick leaves the pick; once it's been moved by hand, what's nearest the middle)
    const best = locked ? pick || null : LV && !F ? (panel.follow === false ? cursorPick(list, C.x, C.y) : pick || null) : !round || t - (C.mt ?? -Infinity) < 0.25 ? cursorPick(list, C.x, C.y, round) : pick && C.tid === pickId ? pick : null;
    // (picked where it is: the chart isn't scrolled to it, so nothing moves under the cursor; in a world's view, off
    // everything, the pick falls back to the world, the view left as it is)
    const next = best ? best.id : round && !locked ? worldId : pickId;
    if (next != null && next !== pickId) {
      if (F) { F.pick = next; F.seek = false; if (!best) F.loose = true; } else { panel.sel = panel.items.indexOf(best); panel.follow = false; }
      if (best) sound.play('ui', { k: 0.25 });
    }
    C.id = next ?? pickId;
    if (panel.mhold && (!best || best.id !== panel.mhold.id)) panel.mhold = null; // (moved off what was being held on)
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
    const wh = panel.wpHold && !panel.wpHold.done ? panel.wpHold : null; // (the waypoint button held: its ring fills round the reticle)
    const hold = wh ? { k: wh.k, action: wh.action, label: wh.action === 'clear' ? 'CLEARING MARK' : 'MARKING' } : panel.mhold && best && panel.mhold.id === best.id ? panel.mhold : null;
    ctx.save(); ctx.beginPath(); ctx.rect(0, 14, MW, H - 32); ctx.clip();
    drawMapCursor(ctx, { x, y, k: C.k, s: C.s, hold }, session.t);
    ctx.restore();
  }
  /**
   * Out of the tunnel into the new system: near its star, in gravitational cruise, from the side you came. Continuum's switch
   * (src/flight/continuum.js): the plan made from the destination staged during the trip, applied in one step (commitArrival:
   * the ship, the scene, the sky, the system's state, the career's count, a Beetle left behind), then what the switch says. With
   * no plan (the developer's direct jumps, a flight resumed into another system) the destination is staged whole now.
   */
  function arrive(dest, plan = null) {
    const direct = !plan;
    if (direct) {
      if (!session.jump || session.jump.toSystemId !== dest.id) { session.jump = null; session.destination = null; startJump(null, dest.id); }
      stageNow(session, { space: data.space });
      plan = planArrival(session);
    }
    const r = commitArrival(session, profile, plan);
    if (!r) return; // (a stale or repeated switch: nothing)
    if (direct) session.arrival = null; // (no trip was shown: no fade in)
    const scene = session.scene, destId = r.systemId;
    session.arrivedAt = now(); // (the new system streaks into view and settles: spaceView)
    session.fieldJob = null; // (the trip's sky stays for the fade in: let go once it's over, step)
    // a Beetle still parked in the system you left stays there: lost for good, the rover bay empty (docs/DECISIONS.md)
    if (r.lostOn) { comm('Rover bay', `The Beetle was left behind on ${r.lostOn}. The bay is empty: a new one is bought at a station or settlement.`); feedback.push({ kind: 'beetleLost' }); }
    // plotted from this system's map at a port or a world: that's the target now
    const AT = session.arriveTarget;
    if (AT && AT.sys === destId) {
      const id = AT.id, there = id === 'star' || scene.byId[id] || stationById(scene, id) || scene.bases.some((b) => b.id === id) || (String(id).startsWith('spire:') && aerostatById(scene, String(id).slice(6))); // (an aerostat too, picked in its world's view or its own)
      if (there) { session.target = id; comm('you', `Targeted: ${AT.name}`); }
      session.arriveTarget = null;
    }
    // on a route: the next hop is the jump now, or the route's done
    if (session.route) {
      const i = session.route.stops.findIndex((x) => x.id === destId);
      if (i >= 0 && i < session.route.stops.length - 1) { routeNext(i + 1); comm('you', `Route: next ${session.route.stops[i + 1].name}, ${session.route.stops.length - 1 - i} jump${session.route.stops.length - 1 - i > 1 ? 's' : ''} to go`); }
      else if (i === session.route.stops.length - 1) { comm('you', `Route complete: ${session.route.name}`); session.route = null; }
    }
    const nSt = stationsOf(scene).length, nB = scene.bases.length;
    comm('you', `Arrived at ${scene.sys.name}: ${scene.bodies.length - 1} world${scene.bodies.length === 2 ? '' : 's'}${nSt === 1 ? `, ${scene.station.name}` : nSt ? `, ${nSt} stations` : ''}${nB === 1 ? `, ${scene.bases[0].name}` : nB ? `, ${nB} settlements` : ''}`);
    say(`${scene.sys.name}`, 3);
    save();
  }
  /** Out of the tunnel near a system's star, on the side `back` points to, in gravitational cruise and turned to fly in. */
  function placeArrival(scene, sh, back) { Object.assign(sh, arrivalPlacement(scene, back)); }
  /**
   * The trip begins: the ship has just gone into the tunnel (or a save from before Continuum resumes in it). pre0: { fuel, mode } as
   * they were before the charge ended (null: not known, an old save's trip). The pre-jump save is packed now (what a save writes until the
   * switch), the destination's staging and the trip's sky (a job, a slice a frame) begun.
   */
  function startJump(pre0, toId = null) {
    const sh = session.ship, jt = sh.jumpTo, id = toId || (jt && jt.id);
    if (!id) return;
    const to = getSystem(session.seed, id, data.space);
    if (!to) return;
    const fromMode = pre0 ? pre0.mode : 'gravity', preFuel = pre0 ? pre0.fuel : sh.fuel;
    const pre = packSession(session, saveExtra());
    pre.ship = { ...pre.ship, mode: fromMode === 'hyper' ? 'gravity' : fromMode, fuel: preFuel, hyperT: 0, jcharge: null, v: [0, 0, 0], flash: 0, shake: 0 };
    const startOff = toGalaxy(session.scene.sys, W(sh).p).map((v) => v / KM_PER_LY);
    beginJump(session, { toSystemId: id, from: session.scene.sys, to: { id, pos: to.pos, name: (jt && jt.name) || to.name, cls: (jt && jt.cls) || (to.star && to.star.cls) }, pre, fromMode, preFuel, fuelCost: Math.max(0, preFuel - sh.fuel), startOff, elapsed: !pre0 && sh.mode === 'hyper' ? sh.hyperT || 0 : 0 });
    session.jumpField = null; session.jumpDust = 0; session.jumpSaid = null;
    const W0 = session.preField && session.preField.to === id ? session.preField : null; // (begun during the charge: carried on, or done)
    session.preField = null;
    if (W0 && W0.field) { session.jumpField = W0.field; session.fieldJob = null; } else session.fieldJob = W0 ? W0.job : jumpFieldJob(session.seed, data.space, session.scene.sys, session.sky, to, null);
  }
  /** While the drive charges for a jump: the trip's sky (the system left's half of it) made a slice a frame, so it's there from the tunnel's first frame. */
  function chargeWarm(id) {
    let W0 = session.preField;
    if (!W0 || W0.to !== id) { const to = getSystem(session.seed, id, data.space); if (!to) return; W0 = session.preField = { to: id, job: jumpFieldJob(session.seed, data.space, session.scene.sys, session.sky, to, null), field: null }; }
    if (W0.field) return;
    const t0 = performance.now();
    while (performance.now() - t0 < 0.5) { const r = W0.job.next(); if (r.done) { W0.field = r.value; break; } }
  }
  /** A frame of the trip: the trip's sky (its job, a slice), then the destination's preparation (the rest of the budget), and what it says. Returns jumpTick's. */
  function jumpStep(dt) {
    const J = session.jump, d = session.destination, t0 = performance.now();
    if (session.fieldJob) {
      const fj = session.fieldJob;
      while (performance.now() - t0 < 0.5) { const r = fj.next(); if (r.done) { session.jumpField = r.value; session.fieldJob = null; break; } }
    }
    if (!session.fieldJob && session.jumpField && !session.jumpField.full && d && d.sky) session.fieldJob = jumpFieldJob(session.seed, data.space, session.scene.sys, session.sky, d.sys, d.sky); // (the destination's sky made: the field again, whole)
    const r = jumpTick(session, dt, { space: data.space, budgetMs: Math.max(0.5, CONTINUUM.budgetMs - (performance.now() - t0)) });
    if (!r) return null;
    if (session.jumpHold != null) { J.u = Math.min(J.u, session.jumpHold); J.elapsed = J.u * J.duration; r.arrive = r.arrive && J.u >= 1; } // (the screenshots: the trip held at a share of it)
    session.jumpDust = (session.jumpDust || 0) + dt * (jumpView(session).rate / 0.1875) * 0.9;
    if (J.phase === 'waiting' && session.jumpSaid !== 'waiting') { session.jumpSaid = 'waiting'; say(`Charting ${J.toName}: the tunnel holds`, 3); }
    if (J.destinationStatus === 'failed' && session.jumpSaid !== 'failed') { session.jumpSaid = 'failed'; comm('Navigation', `The drive can't resolve ${J.toName} (${J.errorCode}). ${promptOf('ship.drive', 'J')} drops us back out.`); }
    return r;
  }
  /** J in the tunnel: the trip aborted (continuum.js abortWhy says when it can be). */
  function abortTrip() {
    const why = abortWhy(session);
    if (why) return say(why, 2);
    abortJump(session);
    session.fieldJob = null; // (the trip's sky stays for the fade back in)
    comm('you', 'Jump aborted: dropped back out where we went in');
    say('Jump aborted', 2.5);
    save();
  }
  /** The docking computer hands the ship back, for the rest of this approach or departure. */
  function cancelAp(why) {
    const sh = session.ship, leaving = !!sh.undock;
    sh.apOff = true; sh.undock = false; sh.ap = null;
    session.ap = null; session.apWas = null; session.grab = 0;
    comm('Docking computer', `Off: ${why}. You have control.`);
    say(leaving ? 'Docking computer off: you fly her out' : 'Docking computer off: you fly her in. Y to hand it back', 3.5);
  }
  const tunnelColor = () => (session.ship.jumpTo && data.space.starClasses[session.ship.jumpTo.cls] ? data.space.starClasses[session.ship.jumpTo.cls].color : '#cfe0ff');
  function step(dt) {
    if (!session) return;
    const sc = session.scene;
    session.t += dt;
    sc.t = session.t;
    // an engineer aboard mends the hull in flight, a little at a time, up to a point
    { const fx = crewFx(), sh = session.ship; if (fx.mend > 0 && sh.mode !== 'docked' && sh.hull > 0 && sh.hull < fx.mendTo) sh.hull = Math.min(fx.mendTo, sh.hull + fx.mend * dt); }
    const jt = session.ship.jumpTo;
    if (jt && !jt.dir) { const st = neighbors(session.seed, sc.sys.pos, jumpRange() + 2, data.space).find((x) => x.id === jt.id); if (st) jt.dir = sysDir(sc.sys, jumpDir(sc.sys.pos, st.pos)); }
    advance(sc, session.mt0 + session.t);
    { const c0 = (flying && session[flying]) || session.ship; if (c0 && !session.jump) prepTick(sc, W(c0).p, dt, { targetId: session.target }); } // (worlds' ground and maps made ready in slices as they're approached: world-prep.js; in a jump the budget's the destination's)
    arrivalTick(session, session.arrivalHold != null && session.arrival && session.arrival.t >= session.arrivalHold ? 0 : dt); // (Continuum: the new system's fade in after the switch; held for the screenshots)
    if (!session.jump && !session.arrival && session.jumpField) { session.jumpField = null; session.fieldJob = null; }
    { const c0 = (flying && session[flying]) || session.ship; if (c0) syncTerrain(session, session.fcam ? session.fcam.p : W(c0).p); } // (a world your craft have left moves to the current ground, far from it; marks keep their ground clear: terrain-sync.js)
    if (!session.rover && !deployWhy(profile) && (survey() || shipType().roverAt) && (session.ship.mode === 'glide' || session.ship.mode === 'landed')) renderer.warmBeetle(2); // (the Beetle made ready in slices while the ship comes down and sits landed, so its deploy is not one long frame: beetle-warm.js)
    // the weather clock (giantflow.js): a giant's clouds run up to 1200 times faster than life seen from afar and at
    // life's own pace low over them, by how high you are over the nearest giant; what they've gained on the mission's
    // time is kept with the flight (and saved), and the scene carries it for the renderer
    { const c = (flying && session[flying]) || session.ship; session.wlead = c ? leadAfter(session.wlead, dt, giantHeight(sc, W(c).p)) : session.wlead || 0; sc.wlead = session.wlead; }
    // the mission signals a ship can drop out right beside
    sc.signals = missionsHere().filter((m) => (m.kind === 'salvage' || m.kind === 'bounty' || m.kind === 'derelict') && m.stage === 'go').map((m) => ({ p: goalPoint(sc, m), name: m.kind === 'bounty' ? `${m.prey.name}'s signal` : m.kind === 'derelict' ? `The ${m.hulk.name}'s beacon` : 'Canister signal' }));
    // the resource extraction sites in the rings: places to drop out at too
    session.sites = sitesInSystem(sc);
    for (const st of session.sites) sc.signals.push({ p: st.p, name: st.name });
    // and the asteroid belts' clusters, to drop out at (belts.js)
    for (const c of beltClusters(sc)) sc.signals.push({ p: c.p, name: c.name });
    // and the combat zones, where the system's at war
    session.zones = zonesIn(sc, session.seed, data.space);
    for (const z of session.zones) sc.signals.push({ p: z.p, name: z.name });
    // and the system's points of interest: satellites, debris fields, escape pods, distress calls
    discoverStep();
    waypointStep();
    session.pois = poisIn(sc, session.seed);
    for (const q of session.pois) sc.signals.push({ p: q.p, name: q.kind === 'relic' ? relicLabel(q.relic, relicKnown(profile, session.systemId, q.relic.id)) : q.name });
    poiStep();
    relicStep2();
    hookStep(dt);
    if (flying === 'speeder') race.step(dt);
    const me = flying && session[flying];
    if (me && flying !== 'speeder') {
      const menuK = me === session.ship && dockLive(); // (the docked menu up: W and S step it, not the throttle)
      const k = (n) => keys.has(n) && !(menuK && DOCK_KEYS[n]) && !(panel && panel.kind === 'galaxy' && (panel.search || MAP_KEYS.includes(n)));
      const kb = (id) => keysOf(id).some((n) => n && k(n));
      const gp = pad.connected && !panel;
      const drive = gp ? Math.max(0, caxis('rover.drive')) : 0, back = gp ? Math.max(0, caxis('rover.reverse')) : 0;
      if (me.kind === 'rover') me.throttle = kb('rover.kDrive') ? 1 : kb('rover.kReverse') ? -1 : drive > 0.08 ? drive : back > 0.08 ? -back : Math.abs(touch.thr) > 0.1 ? touch.thr : 0;
      else if (me.mode === 'glide') session.stickThr = false; // (gliding: no throttle; the glide sets it as it ends)
      else {
        // the touch screen's stick: forward and back move the throttle, and it stays where it's left
        if (Math.abs(touch.thr) > 0.05) me.throttle = Math.max(me.mode === 'gravity' ? 0 : -0.4, Math.min(1, me.throttle + touch.thr * dt * 0.8));
        // the keyboard: with Shift held, W and S set the throttle (and it stays where it's left); W and S alone are a
        // sprung throttle, as the left stick's: full ahead (or back) while held, back to the set throttle when let go
        const shiftK = keys.has('Shift');
        if (shiftK && kb('ship.thrUp')) { me.throttle = Math.min(1, me.throttle + dt * 0.6); if (session.stickThr) session.setThr = me.throttle; }
        if (shiftK && kb('ship.thrDown')) { me.throttle = Math.max(me.mode === 'gravity' ? 0 : -0.4, me.throttle - dt * 0.6); if (session.stickThr) session.setThr = me.throttle; }
        const keySt = shiftK ? 0 : (kb('ship.thrUp') ? 1 : 0) - (kb('ship.thrDown') ? 1 : 0);
        // the controller: the bumpers hold it up and down, and it stays where they leave it (not landing: then they roll);
        // the left stick's forward and back is a sprung throttle, as far as it's pushed, back to nothing when let go (not switched to thrust)
        const landing = me.kind === 'ship' && me.gear && me.mode === 'normal', low = me.mode === 'gravity' ? 0 : -0.4;
        // the bumpers set the throttle; the stick pushes it about while it's moved, and when it's let go the throttle goes back
        // to what they set (they still set it while the stick has it)
        const rate = gp ? (!landing && cheld('ship.thrUp') ? 1 : 0) - (!landing && cheld('ship.thrDown') ? 1 : 0) : 0;
        if (Math.abs(rate) > 0.05) {
          if (session.stickThr) session.setThr = Math.max(low, Math.min(1, (session.setThr ?? 0) + rate * dt * 0.8));
          else me.throttle = Math.max(low, Math.min(1, me.throttle + rate * dt * 0.8));
        }
        const camLS = session.look && session.look.on && session.views[flying] === 'chase'; // (the left stick's the camera's, in chase free look)
        const st = (gp && !session.altFlight && !camLS ? -caxis('ship.ahead') : 0) || keySt;
        if (Math.abs(st) > 0.05) { if (!session.stickThr) session.setThr = me.throttle; me.throttle = Math.max(low, Math.min(1, st >= 0 ? st : st * 0.4)); session.stickThr = true; }
        else if (session.stickThr) { me.throttle = Math.max(low, Math.min(1, session.setThr ?? 0)); session.stickThr = false; }
      }
    }
    const wasAt = session.at, sh = session.ship;
    const preJ = sh.jcharge != null ? { fuel: sh.fuel, mode: sh.mode } : null; // (the jump's charge may end this step: the ship's fuel and mode before it, for the pre-jump save)
    if (sh.jcharge != null && sh.jumpTo && !session.jump) chargeWarm(sh.jumpTo.id); // (the trip's sky begun while the drive charges)
    // the docking computer: when it's on, it takes the ship in once a pad is given, and out on launch;
    // Y, or a firm push on the stick held a moment, hands the ship back for the rest of the way (sh.apOff)
    if (session.apWas && me === sh) {
      const hand = input('ship', 0);
      session.grab = Math.max(Math.abs(hand.pitch), Math.abs(hand.yaw), Math.abs(hand.roll)) > 0.5 ? (session.grab || 0) + dt : 0;
      if (session.grab > 0.4) cancelAp('you took the stick');
    }
    session.ap = null;
    if (profile.dockComputer !== false && sc.station) {
      sh.liftSkip = profile.padLift === false; // (the setting: the pads' lifts skipped)
      if (sh.mode === 'docked' && pending.launch && me === sh) sh.undock = true; // (only when you launch: the throttle on the pad does nothing)
      const near = sh.fr.kind === 'station' || v3.len(v3.sub(W(sh).p, sc.station.c)) < 8.5;
      if ((sh.dock && near && sh.mode === 'normal' && !sh.apOff) || sh.undock) {
        const ap = dockingStep(sc, sh, dt);
        if (ap) {
          session.ap = ap.phase;
          if (ap.done) { comm(sc.station.name, 'You are clear. The controls are yours. Fly safe.'); session.ap = null; }
          else if (ap.phase !== session.apWas) { if (!session.apWas) comm('Docking computer', `${sh.undock ? 'Taking you out.' : 'Taking you in.'} Y to take over.`); }
          session.apWas = session.ap;
          if (!ap.done) { session.apInput = ap.input; }
        }
      }
    }
    if (!session.ap) session.apWas = null;
    // the target, as the ship's glide wants it: one on or in a world (a settlement, an aerostat, a mission's mark on the
    // ground) where it is in that world's turning frame, or none (craft.js: a drop at a world glides down to it); only
    // in gravitational cruise and the glide, where it's wanted (not while you're being interdicted: that drop is theirs); mid-glide,
    // a target picked that can't be glided to (a ship, a station) is a changed one, not none
    sh.glideTo = sh.mode === 'gravity' && !session.interdict ? glideTarget() : sh.mode === 'glide' ? glideTarget() || (session.target ? { id: null } : null) : null;
    for (const kind of ['ship', 'skiff', 'rover', 'suit']) {
      const c = session[kind];
      if (!c) continue;
      if (c.launch) { launchStep(c, dt); continue; }
      let inp = c === me ? { ...input(kind, dt), sc: pending.sc, gear: pending.gear, launch: pending.launch, jump: pending.jump } : kind === 'rover' ? { ...IDLE, brake: true } : IDLE; // (a Beetle nobody drives sits parked, brake on)
      if (c === sh && session.ap) inp = { ...session.apInput, sc: false, jump: false, launch: !!session.apInput.launch }; // (the computer launches off the pad when it's taking you out)
      flyStep(sc, c, inp, dt);
      if (c === me && (inp.pitch || inp.yaw || inp.roll || inp.up || inp.side || inp.sc || inp.gear || inp.launch || keys.size)) feedback.poke(); // (any input: the idle hint goes)
    }
    if (sh.mode === 'hyper' && !session.jump) startJump(preJ); // (into the tunnel: Continuum's trip begins)
    if (sh.event) feedback.craftEvent(sh, { deployable: !deployWhy(profile) && (survey() || !!shipType().roverAt) && !session.rover && !roverBlocked(), ceilMin: scCeiling(sc, W(sh).p).min, parked: session.rover && session.rover.fr && session.rover.fr.kind === 'spin' ? { body: (sc.byId[session.rover.fr.id] || {}).name, system: sc.sys.name } : null }); // (the banner for what the ship just did: src/flight/landing-feedback.js)
    if (sh.mode === 'docked') { sh.undock = false; sh.apOff = false; }
    ringStep(dt);
    zoneStep(dt);
    mapStepClose(dt);
    // the cargo scoop stows itself for the warp drive, and on the pad
    if (sh.hatch && (sh.mode === 'charging' || sh.mode === 'gravity' || sh.mode === 'docked')) { sh.hatch = false; if (sh.mode !== 'docked') say('Cargo scoop retracted for the warp drive', 1.6); }
    // the suit's air
    const e = session.suit;
    if (e) {
      if (e.o2 < 0.2 && !e.warned) { e.warned = true; comm('Suit', `Air at ${Math.round(e.o2 * 100)}%. Head back to the ship.`); }
      if (e.o2 <= 0) comeAboard('Your air ran out. You made it back to the airlock, gasping');
      if (sh.mode !== 'landed') comeAboard('The ship lifted off: you were hauled aboard');
    }
    pending.sc = false; pending.gear = false; pending.launch = false; pending.jump = false; pending.boost = false;
    if (session.jump) { const r = jumpStep(dt); if (r && r.arrive && !session.fieldJob) return arrive(null, planArrival(session)); } // (the trip, then the switch once it's over and the destination's ready)
    if (sh.overheat) { sh.hull = Math.max(0, sh.hull - 0.02 * dt); if (sh.hull <= 0) hullFailure(); }
    // the city's walls (src/city/contact.js): a knock thuds, rubbing along one scrapes (the sounds' own work comes after this)
    if (sh.cityHit > 3) { sound.play('thud', { k: Math.min(1, sh.cityHit / 60) }); sh.cityHit = 0; }
    if (sh.cityScrape > 4 && now() - (session.scrapeAt || 0) > 0.3) { session.scrapeAt = now(); sound.play('scrape', { k: Math.min(1, sh.cityScrape / 120) }); }
    // knocks: the hull takes them
    if (sh.impact) {
      const dmg = damageFor(sh.impact, sh.fr.kind === 'spin');
      sh.impact = 0;
      if (dmg > 0) { sh.hull = Math.max(0, sh.hull - dmg); say(`Hull ${Math.round(sh.hull * 100)}%`, 2); if (sh.hull <= 0) hullFailure(); save(); }
    }
    if (sh.fuel < 0.2 && !session.lowFuel) { session.lowFuel = true; comm('you', `Fuel low: ${Math.round(sh.fuel * 100)}%. Refuel at a port`); }
    if (sh.fuel >= 0.2) session.lowFuel = false;
    combat(dt);
    probesStep(dt);
    roverWork(dt);
    { const driven = flying === 'rover' || !!(session.suit && session.suit.inRover); parkedStep(session, dt, driven); if (session.rover && (session.t - (session.parkMarkAt || 0) > 1 || driven)) { session.parkMarkAt = session.t; syncParkedMark(session, driven); } } // (the rover left parked: held, its lights off after a while, its waypoint kept: rover-parked.js)
    roverWalk.tick(dt);
    recallStep(dt);
    minerBeams();
    nearestStation();
    if (!profile.mavisMarked) markMavis();
    traffic();
    // someone out in a suit with no ground under them (a giant's air: a walk that should never have started): back aboard
    if (session.suit && flying === 'suit') { const sb = session.scene.byId[session.suit.fr.id]; if (!sb || !solid(sb)) comeAboard('Hauled back in through the hatch: there is no ground out there, only a giant\'s air'); }
    // the boarding tube out to a ship cleared and down on an aerostat's pad, sealing in four seconds
    // down on an aerostat's pad uncleared: told to request docking or lift off, then fined, then wanted
    const apName = (aerostatById(session.scene, session.ship.spireId || 'sagan') || {}).name || 'Aerostat control';
    { const sh = session.ship; if (sh.mode === 'landed' && sh.atSpire && !sh.dockSpire) {
      const was = sh.unauthT || 0; sh.unauthT = was + dt;
      const at = (s2) => was < s2 && sh.unauthT >= s2;
      if (at(15)) comm(apName, `Uncleared ship on pad ${sh.atSpire}: request docking or lift off. You have one minute before a fine.`);
      if (at(75)) { profile.credits = Math.max(0, profile.credits - 500); comm(apName, `Fined 500 cr for landing without clearance. Lift off now, or the station's security will act.`); sound.play('beep', { k: 0.6 }); save(); }
      if (at(135)) { crime(profile, session.systemId, 'assault', session.scene.mt); callPolice('assault'); comm(apName, 'Security has been called. There is a bounty on you here.'); save(); }
    } else if (session.ship.unauthT) session.ship.unauthT = 0; }
    { const sh = session.ship; if (sh.mode === 'landed' && sh.atSpire && sh.dockSpire && (sh.tubeT || 0) < 1) { sh.tubeT = Math.min(1, (sh.tubeT || 0) + dt / 4); if (sh.tubeT >= 1) { sound.play('beep', { k: 0.5 }); comm(apName, 'Boarding tube sealed to your airlock. Pressure equal: come aboard.'); } } }
    // arriving at a port, and leaving one
    session.at = portAt();
    if (session.at !== wasAt) {
      if (session.at) { comm(portName(session.at), `Welcome to ${portName(session.at)}. The port's services are on your console.`); missionStep(); claimVouchers(); sellCargo(); rearmKit(); }
      else if (wasAt) comm(portName(wasAt), 'Clear to depart. Fly safe.');
    }
    if (sh.fr.kind === 'station' && !session.inside) { session.inside = true; comm(sc.station.name, sh.dock ? `Pad ${sh.dock} is lit for you. Keep it slow in here.` : 'You have no pad. Request docking (G), or clear the slot.'); }
    if (sh.fr.kind !== 'station') session.inside = false;
    missionStep();
    if (now() - savedAt > 5) save();
  }
  /** The skiff on its way out through the bay doors: carried down with the ship. */
  function launchStep(k, dt) {
    const L = k.launch;
    L.t += dt;
    const u = Math.min(1, L.t / L.dur);
    besideShip(k, [SKIFF_AT[0], SKIFF_AT[1], L.z0 + (L.z1 - L.z0) * (u * u * (3 - 2 * u))]);
    if (u >= 1) {
      k.launch = null;
      if (onGround()) { k.mode = 'landed'; k.v = [0, 0, 0]; say('Clear of the bay: lift off with Space', 3); }
      else { k.mode = 'normal'; say('Clear of the ship', 2); }
    }
  }
  /** The ship broke up: towed in, patched up, billed. */
  function hullFailure() {
    const sh = session.ship, sc = session.scene, fee = Math.min(profile.credits, PRICES.salvage);
    profile.credits -= fee;
    sh.hull = 1; sh.fuel = Math.max(sh.fuel, 0.3);
    if (sc.station) placeOnPad(sc, sh, GUEST[0], { down: true });
    say(`Hull failure. Towed in to ${sc.station ? sc.station.name : 'safety'} and patched up: ${fee.toLocaleString('en-US')} CR`, 6);
    comm(sc.station ? sc.station.name : 'Rescue', 'We have you. Hold still while we tow you in.');
  }

  // ───────── fighting ─────────
  const wantedHere = () => wantedIn(profile, session.systemId, session.scene.mt);
  /** Who a ship is after: pirates go for you; patrols for whoever is wanted; traders run from whoever shot them. */
  function enemyOf(f) {
    const me = session[flying] && flying !== 'rover' ? session[flying] : session.ship;
    if (f.lostUntil > session.t) return null; // an ECM pulse: it's lost its lock
    if (me.silent && v3.len(v3.sub(W(me).p, W(f).p)) > 1 && f.role !== 'combatant') return null; // silent running: unseen past a kilometer
    if (f.role === 'pirate') return me;
    if (f.role === 'trader') return f.lastBy || me;
    if (f.role === 'miner') return f.lastBy || null; // at work, unless shot at
    if (f.role === 'combatant') {
      // the nearest ship of the other side; you, if you're with them (or fired on this one)
      const meToo = (session.czSide && session.czSide !== f.side) || (f.lastBy === me && session.czSide !== f.side);
      let best = meToo ? me : null, bd = meToo ? v3.len(v3.sub(W(me).p, W(f).p)) * 1.3 : 40;
      for (const g of session.fighters) if (g.role === 'combatant' && g.side !== f.side && !g.dead && !g.leaving) { const d = v3.len(v3.sub(W(g).p, W(f).p)); if (d < bd) { bd = d; best = g; } }
      return best;
    }
    if (wantedHere()) return me;
    let best = null, bd = 40;
    for (const g of session.fighters) if (g.role === 'pirate' && !g.dead) { const d = v3.len(v3.sub(W(g).p, W(f).p)); if (d < bd) { bd = d; best = g; } }
    return best;
  }
  // ───────── subsystem targeting (subsys.js): A+RB, A+LB cycle the target's subsystems; the guns lay their hits on the one picked ─────────
  /** The target, if it's a ship with subsystems (another ship in a fight): its craft. */
  const subTarget = () => (session.target && session.target.startsWith('f:') ? session.fighters.find((f) => f.id === session.target && !f.dead) || null : null);
  /** The subsystem picked on the target (its id), or null: none picked, or the target's changed since. */
  const selSub = () => (session.sub && session.sub.target === session.target && SUBS[session.sub.i] && subTarget() ? SUBS[session.sub.i].id : null);
  /** Next, previous subsystem on the target: round the five, and the hull as a whole. */
  function cycleSubsystem(d) {
    const f = subTarget();
    if (!f) return say('No subsystems to pick: target a ship first', 1.8);
    const cur = session.sub && session.sub.target === f.id ? session.sub.i : -1, i = cycleSub(cur, d);
    session.sub = i < 0 ? null : { target: f.id, i };
    sound.play('ui', { k: 0.5 });
    if (i < 0) return say('Subsystem: none, the hull as a whole', 1.6);
    const S = SUBS[i], v = subView(f, S.id);
    return say(`Subsystem: ${S.name.toLowerCase()} ${Math.round(v.integ * 100)}%${v.integ <= 0 ? ' (destroyed)' : ''}`, 2);
  }
  /** Say what a hit did to a ship's subsystems (damaged, destroyed), and what it made the ship do. */
  function subsystemNotes() {
    for (const f of session.fighters) {
      if (f.subNote) {
        const S = subById(f.subNote.id), n = f.subNote;
        f.subNote = null;
        if (S && f.lastBy === session.ship && !f.dead) say(`${f.name}: ${S.name.toLowerCase()} ${n.state}`, 2.2);
        else if (S && n.id === 'power' && f.lastBy === session.ship) say(`${f.name}'s power plant went up`, 2.2);
      }
      if (f.surrendered && !f.said) { f.said = true; comm(f.name, f.role === 'pirate' ? 'My drives are gone! Cease fire, I yield!' : 'Drives gone: I yield, I yield! Don\'t shoot!'); }
      else if (!f.said && !f.dead && f.sub && f.sub.weapons <= 0 && f.role !== 'trader') { f.said = true; comm(f.name, 'Weapons gone, breaking off.'); }
    }
  }
  function combat(dt) {
    const sc = session.scene, sh = session.ship;
    session.beams = [];
    session.booms = session.booms.filter((b) => session.t - b.t < 3);
    // the ships that fight
    for (const f of session.fighters) {
      if (f.dead) continue;
      const enemy = enemyOf(f);
      applyDrives(f); // (shot-up drives: a slower ship)
      if (selSub() && session.target === f.id) f.aimedUntil = session.t + 2.5; // (a subsystem picked out on it: it knows, and jinks)
      const { input, fire } = aiInput(sc, f, enemy, dt);
      flyStep(sc, f, input, dt);
      if (f.weapon === undefined) f.weapon = npcWeapon(f.role, f.id);
      if (fire && enemy && isKinetic(f.weapon)) {
        // a pirate's cannons: laid where you'll be (within a little of its nose), the stream walked onto you; chaff spoils the lead
        const wp = WEAPONS[f.weapon], fw = W(f), ep = W(enemy).p, chaffed = enemy === sh && sh.chaffUntil > session.t;
        const guns = npcGuns(f).map((from, i) => {
          const L = chaffed ? ep : lead(from, ep, v3.sub(velOf(enemy), velOf(f)), wp.speed), d = v3.norm(v3.sub(L, from));
          return { i, from, dir: angleOf(d, fw.f) < 0.2 ? d : fw.f };
        });
        if (fireKinetic(f, guns, dt, { col: f.role === 'pirate' ? [255, 140, 90] : null })) { f.zapT = (f.zapT || 0) - dt; if (f.zapT <= 0) { f.zapT = f.weapon === 'cannon' ? 0 : 0.07; hear(f.weapon === 'cannon' ? 'cannon' : 'mc', fw.p, { k: 0.6 }); } }
      } else if (fire && enemy && !(enemy === sh && sh.chaffUntil > session.t && Math.random() < 0.8)) { // chaff: most of their shots go wide
        const shot = shoot(sc, f, [enemy, ...session.fighters.filter((g) => g !== f && (g.role !== f.role || (f.side && g.side !== f.side)))], dt, npcGuns(f));
        if (shot) { const col = f.role === 'patrol' ? [120, 180, 255] : f.role === 'combatant' ? (f.side === 'a' ? [120, 230, 160] : [255, 150, 70]) : [255, 80, 60]; for (const b of shot.beams) session.beams.push({ ...b, c: col }); f.zapT = (f.zapT || 0) - dt; if (f.zapT <= 0) { f.zapT = 0.14; hear('npcZap', shot.from, { k: 0.7 }); } }
      }
      if (!(fire && enemy)) restGuns(f, dt);
      recover(sc, f, dt);
    }
    // your guns: the ship's, held down
    const me = flying === 'ship' ? sh : null;
    sh.heatIn = 0;
    if (sh.cellUntil > session.t) { sh.shield = Math.min(1, (sh.shield || 0) + (0.65 / CELL_S) * dt); sh.heatIn += HEAT.cell / CELL_S; }
    const hn = me ? heldNow() : null, grp = hn ? hn.ids : null; // (the hardpoints on the trigger or triggers held, per the fire group)
    triggerKit();
    if (me && me.mode === 'normal' && (firing() || firing2()) && !grp && !(firing() && kitOn(groupNow(), 'P').length) && !(firing2() && kitOn(groupNow(), 'S').length)) sayOnce('notrig', `Nothing on that trigger in fire group ${FG_LETTERS[session.fireGroup || 0]}: assign hardpoints in the ship panel (4), FUNCTIONS, FIRE GROUPS`, 3);
    // the hardpoints: firing (or the button) puts them out, and the guns fire once they are; the warp drive and
    // a pad take them in; asked for in gravitational cruise, the ship dropped out, and out they come
    if (grp != null && me.mode === 'normal' && !session.hardpoints && controls.hpTriggers !== false) { session.hardpoints = true; sound.play('gear', { k: 0.4 }); } // (unless the triggers are set to leave them: X only)
    if (session.deployOnDrop && sh.mode === 'normal') { session.deployOnDrop = false; session.hardpoints = true; sound.play('gear', { k: 0.5 }); }
    { const hp = hardpointStep({ out: session.hardpoints, k: session.hpK }, dt, sh.mode); session.hardpoints = hp.out; session.hpK = hp.k; }
    const armed = session.hpK >= 1;
    session.aims = me && me.mode === 'normal' ? aimGuns(me, dt) : null; // the guns laid, each by its mount
    const gunIds = hn ? new Set(hn.guns.map((g) => g.slot.id)) : new Set(), anyGun = gunIds.size > 0;
    if (me && anyGun && me.mode === 'normal' && armed && !(me.off && me.off.weapons) && me.cap > 0.02) sh.heatIn += HEAT.gun * hn.guns.reduce((a, g) => a + g.num.heat, 0) * (me.drainK ?? 1); // (each hardpoint's weapon its own heat: its kind's, its size's; the ones on the trigger)
    // (the mining lasers on the trigger beam together with the guns on it: they're all hardpoints, fired as the group sets them)
    if (me && hn && hn.miners.length && me.mode === 'normal' && armed) mineStep(me, dt, hn.miners);
    if (me && anyGun && me.mode === 'normal' && me.off && me.off.weapons) { if (!session.gunsOffSaid || session.t - session.gunsOffSaid > 3) { session.gunsOffSaid = session.t; say('The weapons are switched off (the ship\'s panel, 4: modules)', 2); } }
    else if (me && me.mode === 'normal' && armed && !(me.off && me.off.weapons) && (anyGun || (session.turretMode === 'auto' && me.mount === 'turret'))) {
      // the guns as they're laid (aimGuns): held down, every one on the trigger whose line is clear; turrets on auto fire, by
      // themselves while the hardpoints are out, each that's on a hostile
      const aims = session.aims || aimGuns(me, 0), held = anyGun, auto = session.turretMode === 'auto' && me.mount === 'turret';
      const firing = aims.filter((a) => a.clear && (gunIds.has(a.slot.id) || (auto && a.on && a.who && hostileTo(a.who))));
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
          if (!held) session.autoFiring = session.t;
          if (live.some((a) => a.item.kind === 'cannon')) sound.play('cannon');
          if (live.some((a) => a.item.kind !== 'cannon') && !(session.mcT > session.t - 0.055)) { session.mcT = session.t; sound.play('mc'); }
        }
      }
      if (aims.some((a) => a.item.cls === 'laser')) {
        const proxies = trafficProxies();
        const shot = beams.length ? shoot(sc, me, [...session.fighters, ...proxies], dt, beams.map((a) => a.from), { dirs: beams.map((a) => a.dir), shares: beams.map((a) => a.num.share), drains: beams.map((a) => a.num.drain), k: mk, sub: selSub() ? { target: session.target, part: selSub() } : null }) : null;
        if (shot && !held) session.autoFiring = session.t;
        if (shot) {
          for (const b of shot.beams) session.beams.push({ ...b, c: [255, 220, 140] }); // a beam from each hardpoint
          playerStruck(shot.hit);
        }
      }
    } else if (me) restGuns(me, dt);
    roundsStep(dt);
    recover(sc, sh, dt);
    subsystemNotes();
    // the dead and the gone
    for (const f of session.fighters) {
      if (f.dead && !f.counted) {
        f.counted = true;
        session.booms.push({ fr: f.fr, pf: f.p.slice(), t: session.t, size: f.cls.len, seed: 1 + Math.floor(Math.random() * 999) });
        hear('boom', W(f).p, { size: f.cls.len });
        // what's left of it: a pirate's stolen cargo, and from any wreck materials to scoop, more from a bigger ship
        const drop = (i, name, value, kind, spread) => session.loot.push({ id: `loot:${Math.floor(session.t * 100)}:${i}`, fr: f.fr, p: v3.add(f.p, [(Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread, (Math.random() - 0.5) * spread]), name, value, kind, t: session.t });
        let n = 0;
        if (f.role === 'pirate' && !f.repo) for (let i = 0; i < 1 + Math.floor(Math.random() * 2); i++) drop(n++, ['Salvaged machine parts', 'Stolen medical stores', 'Pirated data cores', 'Salvaged alloys'][Math.floor(Math.random() * 4)], 300 + Math.round(Math.random() * 9) * 100, 'cargo', 0.06);
        for (let i = 0; i < 1 + Math.floor(f.cls.len / 40) + Math.floor(Math.random() * 2); i++) drop(n++, ['Hull scrap', 'Salvaged alloys', 'Reactor parts', 'Circuit salvage', 'Drive coils', 'Shield emitter shards'][Math.floor(Math.random() * 6)], 120 + Math.round(Math.random() * 12) * 40, 'material', 0.1);
        if (f.role === 'combatant' && f.lastBy === sh && !session.czSide && session.zone) joinSide(f.side === 'a' ? 'b' : 'a'); // a kill picks your side too
        if (f.missionId && f.lastBy === sh) { const m = profile.missions.find((x) => x.id === f.missionId); if (m) m.killed = true; }
        if (f.role === 'combatant') combatantLost(f, f.lastBy === sh);
        if (f.lastBy === sh && f.role === 'combatant' && session.czSide && f.side !== session.czSide) { profile.kills = (profile.kills || 0) + 1; save(); }
        else if (f.lastBy === sh) {
          if (f.wanted) { profile.vouchers.push({ system: session.systemId, amount: f.bounty, name: `${f.cls.name} ${f.name}` }); comm('you', `${f.name} destroyed. Bounty: ${f.bounty.toLocaleString('en-US')} cr, to claim at a port here.`); }
          else { crime(profile, session.systemId, 'murder', sc.mt); comm(sc.station ? sc.station.name : 'Authority', `You destroyed a clean ship. Every patrol here has your name.`); }
          profile.kills = (profile.kills || 0) + 1;
          save();
        } else comm('you', `${f.cls.name} ${f.name} destroyed`);
        if (session.target === f.id) session.target = null;
      }
    }
    const here = W(sh).p;
    session.fighters = session.fighters.filter((f) => {
      if (f.dead) return false;
      const d = v3.len(v3.sub(W(f).p, here));
      if (d > 40) { if (f.role === 'pirate') comm('you', `${f.name} got away`); return false; }
      return true;
    });
    if (sh.hull <= 0) return destroyed();
    // what the wrecks left: scoop it up, slow and close
    const scoopers = [session.ship, session.skiff].filter((x) => x && !x.launch);
    session.loot = session.loot.filter((l) => {
      if (session.t - l.t > 300) return false;
      const lp = toWorld(sc, l.fr, l.p);
      for (const x of scoopers) {
        if (x.kind === 'ship' && !x.hatch) continue; // the ship scoops only with its cargo scoop out; the skiff's is always open
        if (v3.len(v3.sub(W(x).p, lp)) < 0.06 && v3.len(x.v) < 0.05) {
          if ((profile.cargo || []).length >= cargoMax()) { say('The hold is full', 2); return true; }
          (profile.cargo = profile.cargo || []).push({ name: l.name, value: l.value });
          comm('you', `Scooped: ${l.name}, worth about ${l.value.toLocaleString('en-US')} cr at a port`);
          sound.play('scoop');
          save();
          return false;
        }
      }
      return true;
    });
    // the law: patrols come for the wanted, and help against pirates, near the station
    const st = sc.station, nearSt = st && v3.len(v3.sub(here, st.c)) < 30;
    const patrols = session.fighters.filter((f) => f.role === 'patrol').length;
    if (nearSt && patrols < 2 && (wantedHere() || session.fighters.some((f) => f.role === 'pirate'))) {
      const fr = stationFrame(st, sc.t), slot = fromStation(fr, [STATION.L / 2 + 300, 0, 0]);
      const f = makeFighter(sc, 'patrol', `${session.systemId}:patrol:${Math.floor(session.t)}:${patrols}`, sh, v3.sub(slot, here), v3.len(v3.sub(slot, here)), v3.sub(here, slot));
      session.fighters.push(f);
      comm(st.name, wantedHere() ? `${f.cls.name} ${f.name}, launch and intercept the wanted ship.` : `${f.cls.name} ${f.name} launching. Hold on, we're coming.`);
    }
    // the System Authority: arriving when their time's up; and once there's nothing to fight, back to their patrol
    if (session.policeAt != null && session.t >= session.policeAt && sh.mode !== 'gravity' && sh.mode !== 'hyper' && sh.mode !== 'docked') {
      if (session.fighters.some((f) => f.role === 'pirate' && !f.dead) || wantedHere()) policeArrive(); else session.policeAt = null;
    }
    for (const f of session.fighters) {
      if (!f.authority || f.dead) continue;
      const busy = wantedHere() || session.fighters.some((g) => g.role === 'pirate' && !g.dead) || (f.resident && session.siteAt === f.resident);
      f.idle = busy ? 0 : (f.idle || 0) + dt;
      if (f.idle > 12 && !f.leaving) { f.leaving = session.t; comm(f.name, 'Area secure. Returning to patrol. Fly safe, commander.'); }
      if (f.leaving && session.t - f.leaving > 4) f.gone = true; // the flash of its jump, and it's gone
    }
    // a beaten side's ships, breaking off: the flash of their jump, and gone
    for (const f of session.fighters) if (f.role === 'combatant' && f.leaving && session.t - f.leaving > 4) f.gone = true;
    session.fighters = session.fighters.filter((f) => !f.gone);
    // lapses: bounties on you, notoriety
    const w = profile.wanted[session.systemId];
    if (w && w.until <= sc.mt && !w.lapsed) { w.lapsed = true; delete profile.wanted[session.systemId]; comm(st ? st.name : 'Authority', 'Your bounty here has lapsed. Behave.'); save(); }
    profile.notoT = (profile.notoT || 0) + dt;
    if (profile.notoT > NOTORIETY_S) { profile.notoT = 0; profile.notoriety = Math.max(0, profile.notoriety - 1); }
    encounters(dt);
    planStep(dt);
  }
  // ───────── combat zones: two factions at war, their ships in waves; pick a side and be paid for it ─────────
  const sideName = (z, side) => (side ? z[side] : 'nobody');
  /** Join a side in the zone you're in (or none). */
  function joinSide(side) {
    const z = session.zone;
    if (!z) return;
    session.czSide = side;
    comm(side ? z[side] : 'you', side ? `Welcome to the fight, commander. Combat bonds for every ${z[side === 'a' ? 'b' : 'a']} ship you bring down.` : 'Standing down from the fight.');
    say(side ? `You fight for ${z[side]}` : 'You fight for nobody', 3);
  }
  function zoneStep(dt) {
    const sc = session.scene, sh = session.ship, w = W(sh).p;
    const z = (session.zones || []).find((x) => v3.len(v3.sub(x.p, w)) < 20) || null;
    if (z && session.zoneAt !== z.id && sh.mode === 'normal') {
      session.zoneAt = z.id; session.czSide = null;
      session.fights = session.fights || {};
      session.fights[z.id] = session.fights[z.id] || newFight();
      session.czNext = { a: session.t + 2, b: session.t + 3 };
      comm(z.a, `All ships: hold the line against ${z.b}!`);
      comm(z.b, `${z.a} will not take this system. Engage!`);
      say(`${z.name}: pick a side (4, then FUNCTIONS), or fire on one`, 5);
    }
    if (!z) { session.zoneAt = null; session.czSide = null; }
    session.zone = z;
    if (!z) return;
    const fight = session.fights[z.id], C = CZ[z.intensity];
    if (fight.over) return;
    // the waves: each side keeps its ships in the field, a new one dropping in a while after one's lost
    for (const side of ['a', 'b']) {
      const n = session.fighters.filter((f) => f.role === 'combatant' && f.side === side && !f.dead).length;
      if (n >= C.ships || session.t < (session.czNext[side] || 0)) continue;
      session.czNext[side] = session.t + 6 + Math.random() * 7;
      const h = strHash(`${z.id}:${side}`), ax = v3.norm([Math.cos(hash(h, 1) * 6.28), Math.sin(hash(h, 1) * 6.28), 0.2]), from = v3.mul(ax, side === 'a' ? 1 : -1);
      const spread = v3.norm(v3.add(from, [(Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.4]));
      const cls = SHIP_CLASSES.find((c) => c.id === C.classes[Math.floor(Math.random() * C.classes.length)]);
      const at = v3.sub(v3.add(z.p, v3.mul(spread, 4 + Math.random() * 2)), w); // from the zone's middle, on its side
      const f = makeFighter(sc, 'combatant', `${z.id}:${side}:${Math.floor(session.t * 10)}`, sh, at, v3.len(at), v3.mul(from, -1), cls);
      f.side = side; f.faction = z[side]; f.wanted = false; f.bounty = 0; f.dmgK = 0.38; f.arrive = session.t; f.throttle = 0.9;
      f.name = `${['Lance', 'Spear', 'Bulwark', 'Hammer', 'Talon', 'Vanguard', 'Arrow', 'Shrike'][Math.floor(Math.random() * 8)]} ${Math.floor(10 + Math.random() * 90)}`;
      session.fighters.push(f);
    }
  }
  /** A combatant destroyed: the tally, a bond if it was yours to take, and the end of the fight if that was the last straw. */
  function combatantLost(f, byMe) {
    const z = (session.zones || []).find((x) => session.fights && session.fights[x.id] && x.id === session.zoneAt), sc = session.scene;
    if (!z) return;
    const fight = session.fights[z.id];
    if (byMe && session.czSide && f.side !== session.czSide) {
      // a war contract for this side: one more of theirs
      for (const m of missionsHere()) if (m.kind === 'cz' && m.stage === 'go' && m.side === z[session.czSide] && m.enemy === f.faction) { m.kills++; if (m.kills < m.need) comm('you', `War contract: ${m.kills} of ${m.need}`); }
      const amt = CZ[z.intensity].bond;
      (profile.bonds = profile.bonds || []).push({ system: session.systemId, faction: z[session.czSide], amount: amt });
      fight.mine++;
      comm('you', `${f.name} (${f.faction}) destroyed. Combat bond: ${amt.toLocaleString('en-US')} cr, from ${z[session.czSide]}.`);
    }
    const won = shipLost(fight, f.side, z.intensity);
    if (won) {
      comm(z[won], `The field is ours. ${z[won === 'a' ? 'b' : 'a']} is in retreat!`);
      if (session.czSide === won && fight.mine > 0) {
        const bonus = CZ[z.intensity].bonus;
        profile.bonds.push({ system: session.systemId, faction: z[won], amount: bonus });
        comm(z[won], `Your part in this victory is noted, commander: a ${bonus.toLocaleString('en-US')} cr bonus.`);
      }
      say(`${z[won]} wins the battle`, 4);
      // the losers break off and jump out
      for (const g of session.fighters) if (g.role === 'combatant' && g.side !== won && !g.dead) g.leaving = session.t;
    }
    save();
    void sc;
  }

  // ───────── the rings: their rocks round you, solid; the resource sites and the life at them ─────────
  /** The rocks near the craft you're in, kept between frames (in the ring's own coordinates, as its world moves on), and the knocks off them. */
  function ringStep(dt) {
    const sc = session.scene, me = session[flying] && flying !== 'suit' && flying !== 'rover' ? session[flying] : session.ship, w = W(me).p;
    const at = ringAt(sc, w, 8);
    if (!at) { session.rocks = null; session.ringIn = null; }
    else {
      const R = session.rocks, here = [at.x, at.y, at.z];
      if (!R || R.ring !== at.ring.body.id || Math.hypot(here[0] - R.at[0], here[1] - R.at[1], here[2] - R.at[2]) > 0.6) {
        session.rocks = { ring: at.ring.body.id, at: here, list: rocksNear(at.ring, w, 5.5, session.sites || []) };
      }
      for (const k of session.rocks.list) { k.p = rockAt(at.ring, k.l); k.tint = at.ring.tint; }
      session.ringIn = at.ring; session.ringRr = at.rr;
      // solid: a craft that runs into one bounces off, the hull taking the knock
      for (const c of [session.ship, session.skiff]) {
        if (!c || c.mode !== 'normal' || c.launch) continue;
        const cw = W(c).p, rad = c.kind === 'ship' ? 0.03 : 0.004;
        for (const k of session.rocks.list) {
          const d = v3.sub(cw, k.p), dl = v3.len(d), min = k.r * 0.85 + rad;
          if (dl >= min || dl < 1e-9) continue;
          const n = v3.mul(d, 1 / dl), vin = -v3.dot(c.v, n);
          c.p = fromWorld(sc, c.fr, v3.add(k.p, v3.mul(n, min + 0.001)));
          if (vin > 0) { c.v = v3.add(c.v, v3.mul(n, vin * 1.35)); if (c === session.ship) c.impact = Math.max(c.impact || 0, vin * 1000); c.shake = Math.max(c.shake || 0, Math.min(1, vin * 8)); }
        }
      }
    }
    // a resource site: arriving at one, the miners at work and the law (if it has any) on watch
    const site = (session.sites || []).find((st) => v3.len(v3.sub(st.p, W(session.ship).p)) < 25) || null;
    if (site && session.siteAt !== site.id && session.ship.mode === 'normal') {
      session.siteAt = site.id; session.calm = Math.min(session.calm, 35);
      const I = INTENSITY[site.intensity], sh = session.ship;
      const nm = 2 + Math.floor(Math.random() * 2);
      for (let i = 0; i < nm; i++) {
        const dir = v3.norm([Math.random() - 0.5, Math.random() - 0.5, (Math.random() - 0.5) * 0.3]);
        const f = makeFighter(sc, 'miner', `${site.id}:miner:${Math.floor(session.t)}:${i}`, sh, dir, 1.2 + Math.random() * 2.5, [Math.random() - 0.5, Math.random() - 0.5, 0.1], SHIP_CLASSES.find((c) => c.id === 'barrow'));
        f.throttle = 0; f.v = [0, 0, 0]; f.wanted = false; f.bounty = 0; f.name = `Barrow ${['Prospect', 'Bedrock', 'Lode', 'Seam', 'Assay', 'Nugget'][Math.floor(Math.random() * 6)]}`; f.site = site.id;
        session.fighters.push(f);
      }
      if (I.police && !wantedHere()) {
        const dir = v3.norm([Math.random() - 0.5, Math.random() - 0.5, 0.2]);
        const f = makeFighter(sc, 'patrol', `${site.id}:watch:${Math.floor(session.t)}`, sh, dir, 2.5, v3.mul(dir, -1));
        f.authority = true; f.resident = site.id; f.throttle = 0.15;
        session.fighters.push(f);
      }
      comm(site.name, site.intensity === 'Hazardous' ? 'Warning: no security presence at this site. Pirate activity is high. Extract at your own risk.' : `Welcome to the extraction site. ${I.police ? 'A System Authority vessel is on station.' : ''}`);
      say(`${site.name}: ${site.where || site.ring.name}`, 3);
    }
    if (!site) session.siteAt = null;
    session.site = site;
  }
  // ───────── the guns: each on its own hardpoint, each its own weapon (loadout.js) ─────────
  const HARDPOINTS = hardpoints(ship3d);
  /** The hardpoints of a ship type (the survey ship's from its 3D layout), with their sizes and where they are. */
  const slotsFor = (T) => slotsOf(T, HARDPOINTS);
  migrateFleet(profile, typeOf, HARDPOINTS); // (an older record's loadouts made over for every ship at once, what that displaces into storage where each ship is)
  /** The ship's guns where they are now (world km): { lasers: [muzzle of each gun], mining: the first mining laser's muzzle | null, miners: [each's] }. */
  function shipGuns(c) {
    const w = W(c), miners = (c.miners || []).map((m) => muzzleAt(w, m.slot.muzzle));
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
    const w = W(c), T = typeOf(c.type), mount = MOUNTS[c.mount] || MOUNTS.fixed, nose = [1, 0, 0];
    const pts = (c.guns || []).map((g) => ({ muzzle: g.slot.muzzle, face: mountFace(g.slot), item: g.item, slot: g.slot, num: g.num }));
    const mode = mount.id === 'turret' ? session.turretMode || 'target' : null;
    if (!c.aims || c.aims.length !== pts.length) c.aims = pts.map(() => nose);
    const local = (d) => [v3.dot(d, w.f), v3.dot(d, w.r), v3.dot(d, w.u)], world = (d) => v3.add(v3.add(v3.mul(w.f, d[0]), v3.mul(w.r, d[1])), v3.mul(w.u, d[2]));
    // what they'd follow: the target, if it's a ship; and firing at will, the hostiles round it, nearest first
    const tf = session.target && session.fighters.find((f) => f.id === session.target && !f.dead);
    const after = mount.id === 'fixed' || mode === 'forward' ? [] : [tf, ...(mode === 'atwill' || mode === 'auto' ? session.fighters.filter((f) => !f.dead && f !== tf && hostileTo(f)).sort((a, b) => v3.len(v3.sub(W(a).p, w.p)) - v3.len(v3.sub(W(b).p, w.p))) : [])].filter(Boolean);
    return pts.map((h, i) => {
      const from = muzzleAt(w, h.muzzle);
      const wp = h.item.cls === 'kinetic' ? WEAPONS[h.item.kind] : null, reach = wp ? wp.range : GUN_RANGE; // (this gun's own weapon: its reach, its lead)
      let goal = null, who = null, hidden = null;
      for (const f of after) {
        // (a kinetic gun is laid where its rounds will meet the target, not where it is)
        const d = v3.sub(wp ? lead(from, W(f).p, v3.sub(velOf(f), velOf(c)), wp.speed) : W(f).p, from);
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
      const J = wp ? 0 : LASER_JITTER, tt = session.t, fired = J ? v3.norm(v3.add(dir, [0, J * Math.sin(tt * 23 + i * 2.1) * Math.cos(tt * 7.3 + i), J * Math.sin(tt * 17 + i * 1.7 + 1)])) : dir;
      return { i, item: h.item, slot: h.slot, num: h.num, from, dir: world(fired), clear, on: !!goal && angleOf(dir, goal) < 0.03, who: who || hidden };
    });
  }
  /** How far a laser's line wobbles about where it's laid (rad). */
  const LASER_JITTER = 0.0012;
  /** A craft's velocity in the world's axes (km/s, its frame's own motion left out: near enough between two ships in one frame). */
  const velOf = (c) => (c.v ? dirToWorld(session.scene, c.fr, c.v) : [0, 0, 0]);
  /**
   * Kinetic weapons firing: each gun (guns: [{ i, from, dir }], world; the player's too { slot, item, share, drain }, each its
   * hardpoint's own weapon and magazine) on its own rhythm, a round out of its barrel at the weapon's speed on top of the
   * ship's own, in the ship's frame, carrying its share of the damage (of: how many guns there are in all, where they're
   * alike; k: their mount's share). The player's come out of the magazines. Returns the rounds fired.
   */
  function fireKinetic(c, guns, dt, { of = guns.length, k = 1, col = null } = {}) {
    const sc = session.scene, rof0 = (WEAPONS[c.weapon] || WEAPONS.multicannon).rof;
    if (!c.gunT || c.gunT.length !== of) c.gunT = Array.from({ length: of }, (_, i) => i / (of * rof0)); // (staggered)
    if (c.cap <= 0.02) return 0;
    c.cap = Math.max(0, c.cap - LASER.drain * (c.drainK ?? 1) * dt * guns.reduce((a, g) => a + (g.drain ?? 1 / of), 0));
    session.rounds = session.rounds || [];
    let n = 0;
    for (const g of guns) {
      const kind = g.item ? g.item.kind : c.weapon, wp = WEAPONS[kind], per = (LASER.dps * (c.dmgK ?? 1) * k * (g.share ?? 1 / of)) / wp.rof;
      c.gunT[g.i] -= dt;
      while (c.gunT[g.i] <= 0) {
        if (g.slot ? (c.mags[g.slot] ?? 0) <= 0 : c.mag != null && c.mag <= 0) { c.gunT[g.i] = 0; break; } // (this one's dry: the others go on)
        c.gunT[g.i] += (1 / wp.rof) * (0.92 + Math.random() * 0.16);
        const j = () => (Math.random() - 0.5) * 2 * wp.spread, dir = v3.norm(v3.add(g.dir, [j(), j(), j()]));
        session.rounds.push({ fr: { ...c.fr }, p: fromWorld(sc, c.fr, g.from), v: v3.add(c.v || [0, 0, 0], v3.mul(dirFromWorld(sc, c.fr, dir), wp.speed)), left: wp.range, owner: c, dmg: per, w: kind, c: col || wp.c });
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
    if (!session.rounds || !session.rounds.length) return;
    const sc = session.scene, sh = session.ship, mine = session.rounds.some((r) => r.owner === sh);
    const all = [...session.fighters.filter((f) => !f.dead), ...(sh.mode === 'normal' ? [sh] : []), ...(mine ? trafficProxies() : [])];
    const at = all.map((t) => W(t).p), byFrame = new Map();
    const targetsFor = (r) => {
      const key = `${r.fr.kind}:${r.fr.id || ''}`;
      if (!byFrame.has(key)) byFrame.set(key, all.map((t, i) => ({ who: t, p: fromWorld(sc, r.fr, at[i]), R: Math.max(0.012, sizeOf(t)) })));
      return byFrame.get(key).filter((t) => !(t.who.proxy && r.owner !== sh)); // (the traffic is only yours to hit)
    };
    session.impacts = (session.impacts || []).filter((im) => session.t - im.t < 0.2);
    session.rounds = stepRounds(session.rounds, dt, targetsFor, (r, who) => {
      const wp = WEAPONS[r.w], shielded = who.shield > 0;
      if (who.proxy) divert(who);
      else damage(sc, who, r.dmg, r.owner, { shield: wp.shieldK, hull: wp.hullK }, { sel: r.owner === sh && session.target === who.id ? selSub() : null, from: toWorld(sc, r.fr, r.p), dir: v3.norm(dirToWorld(sc, r.fr, r.v)) });
      session.impacts.push({ fr: r.fr, p: r.p.slice(), t: session.t, k: wp.size > 1 ? 0.6 : 0.25, shield: shielded });
      if (r.owner === sh) playerStruck(who);
    });
  }
  /** The rounds in flight as the renderer draws them: where each is (world), the way it's going, its tracer's length and color. */
  function roundsSeen() {
    const sc = session.scene;
    return (session.rounds || []).map((r) => { const wp = WEAPONS[r.w]; return { p: toWorld(sc, r.fr, r.p), d: v3.norm(dirToWorld(sc, r.fr, r.v)), len: wp.size > 1 ? 0.03 : 0.055, c: r.c, big: wp.size > 1 }; });
  }
  /** Something you hit: a visitor turns and runs, a combat zone's other side makes yours, a clean ship makes you wanted. */
  function playerStruck(hit) {
    if (!hit) return;
    const sc = session.scene;
    if (hit.proxy) divert(hit);
    else if (hit.role === 'combatant' && session.zone && hit.side !== session.czSide) { if (!session.czSide) joinSide(hit.side === 'a' ? 'b' : 'a'); }
    else if (!hit.wanted && !hit.crimed) { hit.crimed = true; crime(profile, session.systemId, 'assault', sc.mt); callPolice('assault'); comm(sc.station ? sc.station.name : 'Authority', hit.repo ? 'Those are recovery agents on a lawful claim. Cease fire. There is a bounty on you now.' : `${hit.cls.name} ${hit.name} is a clean ship. Cease fire. There is a bounty on you now.`); save(); }
    hit.lastBy = session.ship;
  }
  /** Another ship's pair of guns, out on its wings a little ahead of its middle (from its class's size). */
  function npcGuns(f) {
    const w = W(f), L = f.cls.len, Wd = f.cls.wid;
    return [-1, 1].map((s) => muzzleAt(w, [L * 0.42, s * Wd * 0.32, -f.cls.hgt * 0.1]));
  }
  /** The turrets' mode, a step on (Elite's: target only, fire at will, and forward fixed; and auto fire). */
  function turretMode(dir) {
    if (session.ship.mount !== 'turret') return say('No turrets fitted: the outfitter has them', 1.6);
    const i = TURRET_MODES.indexOf(session.turretMode || 'target');
    session.turretMode = TURRET_MODES[(i + dir + TURRET_MODES.length) % TURRET_MODES.length];
    sound.play('beep', { k: 0.5 });
    return say({ target: 'Turrets: target only. They fire at what you\'ve targeted, with the trigger', atwill: 'Turrets: fire at will. With the trigger, at any hostile in reach', auto: 'Turrets: auto fire. By themselves at hostiles in reach while the hardpoints are out', forward: 'Turrets: forward fixed. Held to the nose, as fixed guns' }[session.turretMode], 2.4);
  }
  /** Once in a while, not every frame. */
  const sayOnce = (key, text, s = 2) => { session.saidAt = session.saidAt || {}; if (!(session.t - (session.saidAt[key] ?? -99) < 3)) { session.saidAt[key] = session.t; say(text, s); } };
  /** The mining lasers on the trigger held (a hardpoint each): their beams, and on a rock, the ore they break off. */
  function mineStep(me, dt, miners = me.miners || []) {
    if (!miners.length) return sayOnce('nolaser', 'No mining laser fitted: outfitting sells one');
    if (me.off && me.off.mining) return sayOnce('mineoff', 'The mining laser is switched off (the ship\'s panel, 4: modules)');
    const w = W(me), G = { miners: miners.map((m) => muzzleAt(w, m.slot.muzzle)) }, from = G.miners[0]; // each from its own hardpoint; each beams, the first one's the reference
    const hit = session.rocks ? beamHit(from, w.f, session.rocks.list, MINE_RANGE) : null;
    for (const m of G.miners) session.beams.push({ from: m, to: hit ? hit.p : v3.add(m, v3.mul(w.f, MINE_RANGE)), c: [255, 175, 90] });
    if (!hit) return;
    const all = session.mined || (session.mined = {}), k = hit.rock;
    const m = all[k.id] || (all[k.id] = { prog: 0, taken: 0, content: rockContent(k, session.site ? session.site.intensity : null) });
    if (!m.said) { m.said = true; comm('Prospector', `${m.content.ore.name} ${m.content.pct}%: ${m.content.yield} fragment${m.content.yield > 1 ? 's' : ''} in this rock`); }
    if (m.taken >= m.content.yield) return sayOnce('spent', 'That rock is spent: find another');
    m.prog += dt * G.miners.length; // (a second mining laser breaks the rock twice as fast)
    if (m.prog < MINE_S) return;
    // a fragment breaks off, drifting a little out from the rock, toward you
    m.prog = 0; m.taken++;
    const out = v3.norm(v3.add(hit.n, v3.mul(v3.norm(v3.sub(from, hit.p)), 0.7)));
    const p = v3.add(hit.p, v3.mul(out, 0.02 + Math.random() * 0.015));
    session.loot.push({ id: `loot:ore:${k.id}:${m.taken}`, fr: { ...me.fr }, p: fromWorld(session.scene, me.fr, p), name: m.content.ore.name, value: m.content.ore.value, kind: 'ore', ore: m.content.ore.id, t: session.t });
    sound.play('beep', { k: 0.8 });
    sayOnce('frag', `A fragment of ${m.content.ore.name.toLowerCase()}: scoop it up${me.hatch ? '' : ' (Home: the cargo scoop)'}`, 2.5);
  }
  /** The miners at work: a beam now and then to the rock nearest them (after the fight's beams are drawn up). */
  function minerBeams() {
    if (session.rocks) for (const f of session.fighters) {
      if (f.role !== 'miner' || f.dead || f.lastBy) continue;
      const fw = W(f).p;
      if (((session.t * 0.25 + (f.id.length % 7) * 0.13) % 1) > 0.55) continue;
      let best = null, bd = 1.2;
      for (const k of session.rocks.list) { const d = v3.len(v3.sub(k.p, fw)); if (d < bd) { bd = d; best = k; } }
      if (best) session.beams.push({ from: v3.add(fw, v3.mul(W(f).f, 0.04)), to: best.p, c: [255, 160, 70] });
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
    const sh = session.ship;
    session.hooks = session.hooks || []; session.hookGone = session.hookGone || new Set();
    const body = sh.fr.kind === 'spin' ? session.scene.byId[sh.fr.id] : null;
    if (!body || !hasFauna(body) || sh.mode !== 'normal' || !sh.air) { if (session.hooks.length && sh.mode !== 'normal') session.hooks = []; return; }
    const airMS = v3.len(v3.sub(sh.v, sh.air.wind)) * 1000;
    const hr = hullRadius(), wild = (session.fauna || []).filter((m) => m.sp === 'keelhook').map((m) => ({ id: m.id, d: Math.max(0, v3.len(v3.sub(m.fixed, sh.p)) * 1000 - hr) })); // (how far from the hull, near enough)
    const boost = (sh.boosts || 0) > (session.hookBoosts ?? (sh.boosts || 0)); session.hookBoosts = sh.boosts || 0;
    const r = gripStep(session.hooks, wild, { airMS, bar: sh.air.bar, boost }, session.t, dt, () => hullPoint());
    session.hooks = r.hooks;
    for (const id of r.latched) { session.hookGone.add(id); sound.play('hookClang', { k: 0.8 }); sh.shake = Math.max(sh.shake || 0, 0.35); }
    if (r.latched.length) say(`${r.latched.length > 1 ? `${r.latched.length} Keelhooks have` : 'A Keelhook has'} taken hold of the hull. Boost to shake ${r.latched.length > 1 ? 'them' : 'it'} off`, 3);
    if (r.shed) { sound.play('hookOff', { k: 0.6 }); say(r.why === 'boost' ? 'Shaken off: the Keelhooks let go' : r.why === 'thin' ? 'The air\'s too thin for them: the Keelhooks drop away' : 'A Keelhook torn off by the wind', 2.2); }
    const n = session.hooks.length;
    if (!n) return;
    // (their weight and their grip: a drag on the ship, a slow wear on the hull, a scrape now and then)
    sh.v = v3.mul(sh.v, Math.max(0, 1 - HOOK.drag * n * dt));
    if (sh.hull !== undefined) sh.hull = Math.max(0, sh.hull - HOOK.wear * n * dt);
    if (session.t >= (session.scrapeAt || 0)) { session.scrapeAt = session.t + 2.5 + Math.random() * 3; sound.play('hookScrape', { k: Math.min(1, 0.3 + 0.12 * n) }); }
  }
  /** Your ship's faces (its model's, m, the ship's frame), for the hooks to take hold of. */
  function hullFaces() {
    const T = shipType(), M = T.mesh === 'ship' ? shipModel() : null;
    return M ? M.tris.filter((q) => q.kind !== 'gear' && q.kind !== 'window').map((q) => ({ pts: [q.a, q.b, q.c], n: q.n })) : (shipTypeMesh(T.mesh) || []).filter((q) => q.kind === 'ext' && q.pts && q.pts.length >= 3);
  }
  /** Roughly how far your ship's hull is from its middle (m): three quarters of the way out to its farthest point. */
  function hullRadius() {
    const key = shipType().id;
    if (session.hullR && session.hullR.key === key) return session.hullR.r;
    let r = 0; for (const q of hullFaces()) for (const p of q.pts) r = Math.max(r, v3.len(p));
    session.hullR = { key, r: r * 0.75 };
    return session.hullR.r;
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
    const me = session[flying] || session.ship;
    if (!me) return;
    const here = W(me).p;
    for (const q of session.pois || []) {
      if (q.kind !== 'relic') continue;
      const r = q.relic;
      if (relicStep(profile, session.systemId, r, here)) {
        comm('Scanner', `Signal resolved: ${relicLabel(r, true)}. ${r.about} No docking facilities: it has no port to call.`);
        sound.play('beep', { k: 0.6 }); save();
      }
      // its ping: once a cycle, fainter the farther off (heard within 3 million km, or as your target)
      const cyc = Math.floor(session.t / (r.pingS || 17)), d = v3.len(v3.sub(q.p, here));
      if (session.pingCycle !== cyc && session.pingCycle != null && (d < 3e6 || session.target === q.id)) sound.play('ping', { k: Math.max(0.2, Math.min(0.7, 1.4 - Math.log10(Math.max(10, d)) / 6)) });
      session.pingCycle = cyc;
    }
  }
  function poiStep() {
    const sh = session.ship;
    if (!sh || sh.mode !== 'normal') return;
    session.poiSeen = session.poiSeen || [];
    const here = W(sh).p;
    for (const q of session.pois || []) {
      if (q.kind === 'relic') continue; // (a relic's own: relicStep2)
      const key = `${session.systemId}:${q.id}`;
      if (session.poiSeen.includes(key) || v3.len(v3.sub(q.p, here)) > 10) continue;
      session.poiSeen.push(key);
      poiLoot(q).forEach((l, i) => session.loot.push({ id: `loot:poi:${q.id}:${i}`, fr: { kind: 'body', id: q.body }, p: v3.add(q.off, l.off), name: l.name, value: l.value, kind: l.kind, t: session.t }));
      if (q.kind === 'sos') comm(`The ${q.tag}`, 'Automated distress beacon. No life signs aboard. Cargo bay breached.');
      else if (q.kind === 'pod') comm('Escape pod', 'Beacon active. One occupant, in cryo. Please recover.');
      else if (q.kind === 'debris') comm('Scanner', 'Wreckage: warship hulls, burned out. Materials drifting in the field.');
      else comm(q.name, 'Survey telemetry: nominal. Nothing to report.');
    }
  }
  /** The station's traffic as targets your guns can find (they become real ships once shot at). */
  function trafficProxies() {
    const sc = session.scene, sh = session.ship;
    return session.traffic.filter((n) => n.phase !== 'in' && n.phase !== 'away' && n.phase !== 'jump' && v3.len(v3.sub(n.p, W(sh).p)) < 4).map((n) => {
      const c = makeFighter(sc, 'trader', `${session.systemId}:${n.k}`, sh, v3.sub(n.p, W(sh).p), v3.len(v3.sub(n.p, W(sh).p)), n.f, n.cls);
      c.proxy = n; c.name = n.name; c.id = `f:t${n.k}`;
      return c;
    });
  }
  /** A visiting ship you fired on leaves the schedule and runs, for real. */
  function divert(c) {
    const n = c.proxy;
    session.diverted.add(n.k);
    c.proxy = null; c.crimed = true;
    session.fighters.push(c);
    crime(profile, session.systemId, 'assault', session.scene.mt);
    comm(`${n.cls.name} ${n.name}`, 'Mayday, mayday, we are under fire!');
    callPolice('assault');
    comm(session.scene.station ? session.scene.station.name : 'Authority', 'Cease fire on that ship. There is a bounty on you now.');
    save();
  }
  // ───────── the System Authority: police who answer trouble away from the station, as fast as the system's security allows ─────────
  /** How long the police take to come (s), by the system's security; none in anarchy, or where nobody lives. */
  const POLICE_DELAY = { High: [22, 36], Medium: [45, 75], Low: [95, 150] };
  function securityHere() {
    if (!session.security || session.security.sys !== session.systemId) {
      const P = systemProfile(session.seed, session.systemId, data.space);
      session.security = { sys: session.systemId, level: P ? P.security : 'None' };
    }
    return session.security.level;
  }
  /** Trouble away from the station (pirates on you, or your own crime): the police are on their way, if the system has any. */
  function callPolice(why) {
    const d = POLICE_DELAY[securityHere()];
    if (!d || session.policeAt != null) return;
    if (session.site && !INTENSITY[session.site.intensity].police) return; // a hazardous site: nobody's coming
    const st = session.scene.station;
    if (st && v3.len(v3.sub(W(session.ship).p, st.c)) < 30) return; // the station's own patrols have it
    session.policeAt = session.t + d[0] + Math.random() * (d[1] - d[0]);
    session.policeWhy = why;
  }
  /** The police drop in near you: one or two, with the flash of their arrival. */
  function policeArrive() {
    const sc = session.scene, sh = session.ship, w = W(sh), lvl = securityHere(), n = lvl === 'High' ? 2 : 1;
    session.policeAt = null;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, dir = v3.norm(v3.add(v3.mul(w.f, 0.6), v3.add(v3.mul(w.r, Math.cos(a)), v3.mul(w.u, Math.sin(a) * 0.5))));
      const f = makeFighter(sc, 'patrol', `${session.systemId}:auth:${Math.floor(session.t)}:${i}`, sh, dir, 3.5 + i * 1.2, v3.mul(dir, -1));
      f.authority = true; f.arrive = session.t; f.throttle = 0.9;
      session.fighters.push(f);
    }
    sound.play('arrive');
    const wanted = wantedHere(), who = `System Authority, ${factionName((inhabited(session.seed, starById(session.seed, session.systemId, data.space)) || {}).faction) || sc.sys.name}`;
    comm(who, wanted ? 'You are wanted in this system. Power down and submit, or be destroyed.' : session.fighters.some((f) => f.role === 'pirate') ? 'System Authority vessels responding. Engaging the hostiles.' : 'Responding to a report of a disturbance. Stand by.');
    say(wanted ? 'The police are here, and they want you' : 'The police have arrived', 3);
  }
  /** Pirates: now and then, away from the station, one finds you; in gravitational cruise it can pull you out. */
  function encounters(dt) {
    const sc = session.scene, sh = session.ship;
    if (flying === 'rover' || sh.mode === 'docked' || sh.mode === 'landed' || sh.mode === 'hyper' || sh.mode === 'glide') return; // (no ambush mid-glide, as none in gravitational cruise; one pending comes once it's over)
    if (sh.mode === 'gravity' && session.interdict && !session.interdict.drop) {
      const it = session.interdict;
      if (it && !it.drop) {
        // the tug of war: hold the nose on the escape vector while they pull
        const w = W(sh), off = Math.acos(Math.max(-1, Math.min(1, v3.dot(w.f, it.esc))));
        it.esc = v3.norm(v3.add(it.esc, v3.mul(it.drift, dt * 0.22)));
        if (off < 0.35) it.me += dt * (0.07 + 0.13 * (1 - off / 0.35));
        it.them += dt * 0.07 * (1 + profile.notoriety * 0.05);
        if (it.me >= 1) { comm(it.name, 'Slippery. Next time.'); say('You broke free of the interdiction', 3); session.interdict = null; session.calm = 0; session.scT = 0; }
        else if (it.them >= 1) { it.drop = true; pending.sc = true; sh.hull = Math.max(0, sh.hull - 0.04); sh.warpCool = sc.t + 12; sh.shake = 1; say('Interdicted: pulled out of gravitational cruise. The drive needs a moment', 4); }
      }
      return;
    }
    // pulled out, or you dropped out to face them: here they come
    if (sh.mode !== 'gravity' && session.interdict) return session.interdict.repo ? spawnRecovery() : spawnPirates(Math.random() < 0.3 + profile.notoriety * 0.05 ? 2 : 1);
    const here = W(sh).p, st = sc.station;
    if (st && v3.len(v3.sub(here, st.c)) < 40) return;
    if (session.zone) return; // a battle: no pirates come to that
    // a resource site: pirates hunting the miners, as often as its intensity says, in packs where it's hazardous
    if (session.site && sh.mode === 'normal') {
      const I = INTENSITY[session.site.intensity];
      if (session.fighters.some((f) => f.role === 'pirate')) return;
      session.calm += dt;
      if (session.calm > 25 && Math.random() < (I.pirates / 60) * dt) spawnPirates(1 + Math.floor(Math.random() * I.group));
      return;
    }
    if (session.fighters.some((f) => f.role === 'pirate')) return;
    const lawless = !sc.station && !sc.bases.length;
    session.calm += dt;
    if (session.calm < 60) return; // a breather after the last fight, or after arriving
    const perMin = (lawless ? 0.16 : 0.06) * (1 + profile.notoriety * 0.1) * (sh.silent ? 0.3 : 1);
    if (sh.mode === 'gravity') {
      session.scT += dt;
      if (!session.interdict && session.scT > 45 && Math.random() < (perMin / 60) * dt) startInterdiction();
      return;
    }
    session.scT = 0;
    if (Math.random() < (perMin / 60) * dt) spawnPirates(Math.random() < 0.3 + profile.notoriety * 0.05 ? 2 : 1);
  }
  /** A pirate reaches for you in gravitational cruise: an escape vector off your nose to hold, a contest to win or lose. */
  function startInterdiction() {
    const sc = session.scene, sh = session.ship, w = W(sh);
    const a = Math.random() * Math.PI * 2, perp = v3.add(v3.mul(w.r, Math.cos(a)), v3.mul(w.u, Math.sin(a)));
    const esc = v3.norm(v3.add(v3.mul(w.f, Math.cos(0.9)), v3.mul(perp, Math.sin(0.9))));
    const name = makeFighter(sc, 'pirate', `${session.systemId}:${Math.floor(session.t)}`, sh, [1, 0, 0], 3, [1, 0, 0]).name;
    session.interdict = { t: session.t, name, esc, drift: v3.norm(v3.cross(esc, w.f)), me: 0, them: 0 };
    comm(name, 'Drop your cargo. Or don\'t, and we\'ll take it off the wreck.');
    say('Interdiction! Hold the escape vector, or J to drop and fight', 5);
  }
  function spawnPirates(n) {
    const sc = session.scene, sh = session.ship, here = W(sh).p;
    {
      for (let i = 0; i < n; i++) {
        const from = behind(sc, sh, i ? -0.6 : 0.6);
        const f = makeFighter(sc, 'pirate', `${session.systemId}:${Math.floor(session.t)}:${i}`, sh, from, 3 + i, v3.mul(from, -1)); // coming up behind, facing you
        session.fighters.push(f);
        if (!session.target || !String(session.target).startsWith('f:')) session.target = f.id;
      }
      session.interdict = null; session.calm = 0;
      callPolice('pirates');
      comm(session.fighters[session.fighters.length - 1].name, ['Nice ship. Ours now.', 'Cut your engines and nobody gets hurt. Much.', 'Wrong system, pilot.'][Math.floor(Math.random() * 3)]);
      say('Pirates: click or B to fire, Z to target them', 4);
    }
  }
  // ───────── a payment plan: interest, reminders, and in default the recovery agents ─────────
  /** The plan's clock: real time (s), whether you're playing or not. A plan opened on the game's clock is moved onto it. */
  const wallNow = () => Date.now() / 1000;
  function planClock() {
    const plan = profile.plan, t = wallNow();
    if (plan && !plan.real) { const d = t - session.scene.mt; plan.opened += d; plan.due += d; plan.accrued += d; plan.real = true; }
    return t;
  }
  /** Each frame: interest by the day, the creditors' reminders, and past the due date, a team sent after you (never onto a pad). */
  function planStep(dt) {
    const plan = profile.plan;
    if (!plan) return;
    const mt = planClock();
    if (accrue(plan, mt)) save();
    const msg = reminder(profile, mt);
    if (msg) { comm(`${plan.issuer.name} Finance`, msg); if (planState(profile, mt).state === 'overdue') say('Payment plan overdue: recovery agents are coming for the ship', 5); save(); }
    if (planState(profile, mt).state !== 'overdue') return;
    const sh = session.ship;
    if (sh.mode === 'docked' || sh.mode === 'hyper' || sh.mode === 'glide' || flying === 'rover' || session.fighters.some((f) => f.repo)) return; // (the recovery team comes once a glide's over)
    if (session.t < (session.repoNext || 0)) return;
    session.repoNext = session.t + 150; // the next team, if this one's lost or beaten
    if (sh.mode === 'gravity') {
      // out of gravitational cruise: they pull you down to them
      if (session.interdict) return;
      startInterdiction();
      Object.assign(session.interdict, { repo: true, name: `${plan.issuer.name} Recovery` });
      comm(`${plan.issuer.name} Recovery`, `Pilot, your plan on the ${plan.name} is in default. Drop out and power down. This does not have to hurt.`);
      return;
    }
    spawnRecovery();
  }
  /** The recovery team: two or three heavy fighters, in the issuer's name, after you and nobody else. */
  function spawnRecovery() {
    const sc = session.scene, sh = session.ship, plan = profile.plan;
    if (!plan) { session.interdict = null; return; }
    const n = typeOf(plan.typeId).price > 50000 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const from = behind(sc, sh, i % 2 ? -0.6 : 0.6);
      const f = makeFighter(sc, 'pirate', `repo:${Math.floor(session.t)}:${i}`, sh, from, 2.5 + i, v3.mul(from, -1), SHIP_CLASSES.find((c) => c.id === 'kestrel'));
      Object.assign(f, { repo: true, name: `Recovery ${['One', 'Two', 'Three'][i]}`, faction: plan.issuer.faction, wanted: false, bounty: 0, dmgK: 0.85 });
      session.fighters.push(f);
      if (!session.target || !String(session.target).startsWith('f:')) session.target = f.id;
    }
    session.interdict = null; session.calm = 0;
    comm(`${plan.issuer.name} Recovery`, `${plan.owed.toLocaleString('en-US')} cr overdue on the ${plan.name}. We are here to collect it, one way or the other.`);
    say('Recovery agents: they\'ve come to take the ship back', 4);
  }
  /** Caught in default: the ship and the one on the plan taken, the hold emptied; you come round at the issuer's station in a Linnet. */
  function repossessed() {
    const sh = session.ship, plan = profile.plan;
    session.booms.push({ fr: sh.fr, pf: sh.p.slice(), t: session.t, size: 140, seed: 7 });
    sound.play('boom', { size: 160 });
    profile.vouchers = profile.vouchers.filter((v) => v.system !== session.systemId);
    const msg = repossess(profile);
    // to the issuer's station (its system, if it's another), docked
    if (plan.issuer.system !== session.systemId) {
      const scene = systemScene(session.seed, plan.issuer.system, data.space, session.scene.mt);
      scene.t = session.t;
      Object.assign(session, { scene, sky: skyFor(session.seed, scene.sys, data.space), systemId: plan.issuer.system, traffic: [], phases: {}, at: null, inside: false, target: 'station', route: null, policeAt: null });
    }
    Object.assign(session, { fighters: [], beams: [], loot: [], interdict: null, calm: 0, scT: 0, rover: null, skiff: null, suit: null, repoNext: 0 });
    if (flying && flying !== 'ship') flying = 'ship';
    replaceShip();
    say(msg, 9);
    comm(`${plan.issuer.name} Finance`, 'The debt is settled. The Linnet is ours to give and yours to keep. Try to keep up with your payments next time.');
    save();
  }
  /** The selected ship turning in the shipyard's window: drawn into a small picture (a canvas) each frame. */
  let yardCanvas = null, surveyFaces = null;
  function yardPreview(type) {
    if (!type) return null;
    let faces = type.id === 'survey' ? surveyFaces : (hdPreviewFaces(type.mesh) || shipTypeMesh(type.mesh)); // (a Blender-built model's light LOD where there is one: src/models/)
    if (type.id === 'survey' && !faces) { const M = shipModel(); if (M) faces = surveyFaces = M.tris.map((t) => ({ pts: [t.a, t.b, t.c], n: t.n, noCull: t.noCull, c: t.color, kind: t.kind === 'window' ? 'lamp' : t.kind })); }
    if (!faces) return null;
    const w = 96, h = 54, bytes = previewShip(faces, w, h, now() * 0.55);
    if (!yardCanvas) { yardCanvas = document.createElement('canvas'); yardCanvas.width = w; yardCanvas.height = h; }
    yardCanvas.getContext('2d').putImageData(new ImageData(bytes, w, h), 0, 0);
    return yardCanvas;
  }
  /** Your ship broken up: the insurer pulls you out, at a price; unless you're in default on a payment plan, and the creditors take everything back. */
  function destroyed() {
    haptics.stopAll(); // (the rumble ends with the ship: the explosion's own thump follows)
    if (profile.plan && planState(profile, planClock()).state === 'overdue') return repossessed();
    const sh = session.ship, sc = session.scene, fee = Math.min(profile.credits, rebuyOf(shipType(), PRICES.rebuy));
    profile.credits -= fee;
    const lost = profile.vouchers.filter((v) => v.system === session.systemId).length;
    profile.vouchers = profile.vouchers.filter((v) => v.system !== session.systemId);
    session.booms.push({ fr: sh.fr, pf: sh.p.slice(), t: session.t, size: 140, seed: 7 });
    sound.play('boom', { size: 160 });
    session.fighters = [];
    sh.hull = 1; sh.shield = 1; sh.fuel = Math.max(sh.fuel, 0.5);
    if (sc.station && !wantedHere()) placeOnPad(sc, sh, GUEST[0], { down: true });
    say(`Ship destroyed. The insurer has you back, for ${fee.toLocaleString('en-US')} cr${lost ? `; ${lost} unclaimed bount${lost > 1 ? 'ies' : 'y'} lost` : ''}`, 7);
    comm('Insurer', 'Claim settled. Try to bring this one back in one piece.');
    save();
  }
  function sellCargo() {
    // salvage sells itself on docking; commodities and ore wait for the market (MARKET in services)
    const all = profile.cargo || [], c = all.filter((x) => !isCommodity(x.name));
    if (!c.length) return;
    profile.cargo = all.filter((x) => isCommodity(x.name));
    const total = c.reduce((a, x) => a + x.value, 0);
    const cut = earn(total);
    comm(portName(session.at), `${c.length} canister${c.length > 1 ? 's' : ''} of salvage sold: ${total.toLocaleString('en-US')} cr${shareNote(cut)}. Commodities and ore: the market, in services.`);
    save();
  }
  function claimVouchers() {
    const bonds = (profile.bonds || []).filter((v) => v.system === session.systemId);
    if (bonds.length) {
      const total = bonds.reduce((a, v) => a + v.amount, 0);
      const cut = earn(total);
      profile.bonds = profile.bonds.filter((v) => v.system !== session.systemId);
      comm(portName(session.at), `${bonds.length} combat bond${bonds.length > 1 ? 's' : ''} redeemed: ${total.toLocaleString('en-US')} cr paid${shareNote(cut)}.`);
      say(`Combat bonds: +${total.toLocaleString('en-US')} CR`, 4);
      save();
    }
    const mine = profile.vouchers.filter((v) => v.system === session.systemId);
    if (!mine.length) return;
    const total = mine.reduce((a, v) => a + v.amount, 0);
    const cut = earn(total);
    profile.vouchers = profile.vouchers.filter((v) => v.system !== session.systemId);
    comm(portName(session.at), `${mine.length} bount${mine.length > 1 ? 'ies' : 'y'} claimed: ${total.toLocaleString('en-US')} cr paid${shareNote(cut)}.`);
    say(`Bounties claimed: +${total.toLocaleString('en-US')} CR`, 4);
    save();
  }
  let mouseDown = false;
  const firing = () => !panel && !(session && session.fcam) && (mouseDown || (flying === 'ship' && !session.ship.gear && (cheld('ship.fire') || touch.fire))); // gear down, the triggers are for landing
  const firing2 = () => !panel && !(session && session.fcam) && flying === 'ship' && !session.ship.gear && cheld('ship.fire2');
  /** The fire groups (firegroups.js): up to ten, A to J, made whole from the save; and the one selected. */
  const fireGroups = () => { profile.fireGroups = normalizeGroups(profile.fireGroups); if (adoptFireGroups(profile, typeOf, HARDPOINTS)) save(); return profile.fireGroups; }; // (an older save's class-wide settings made over for each ship's hardpoints, once)
  const groupNow = () => { const L = fireGroups(); session.fireGroup = Math.min(session.fireGroup || 0, L.length - 1); return L[session.fireGroup]; };
  /** Every hardpoint of the ship flown with what it holds: [{ slot, item }] (item null: empty). */
  const fittedNow = () => { const slots = slotsFor(shipType()), f = fitOf(profile.outfit, slots); return slots.map((slot) => ({ slot, item: weaponItem(f[slot.id]) })); };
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
    const c = session.ship;
    return { ids, guns: (c.guns || []).filter((g) => ids.has(g.slot.id)), miners: (c.miners || []).filter((m) => ids.has(m.slot.id)) };
  }
  /** Whether the ship has a utility of the fire groups fitted. */
  const fgFitted = (k) => (kitFitted()[k] || 0) > 0;
  /** The utilities on the triggers go off as a trigger goes down (once a press, not while it's held). */
  function triggerKit() {
    const P = flying === 'ship' && firing(), S = flying === 'ship' && firing2(), G = groupNow();
    if (P && !session.trigP) for (const k of kitOn(G, 'P')) command(k);
    if (S && !session.trigS) for (const k of kitOn(G, 'S')) command(k);
    session.trigP = P; session.trigS = S;
  }

  /** The pads a visitor is on or wants soon, at the scene's station (every pad is a guest pad: this is all that stands between you and one). */
  const padsTaken = (sc) => (sc.station ? busyPads(padKey(sc), padLoadOf(sc.station), padTime(sc), HOLD_S) : []);
  /** The station's traffic, and what its control says to it while you're near enough to hear. */
  function traffic() {
    const sc = session.scene;
    // the pad you hold is yours: no visitor is given it (and a pad you're docked on is yours until you launch)
    const sh0 = session.ship, held = sh0 && sc.station ? padHeld(sh0) : null;
    session.traffic = trafficAt(sc, sc.t, held).filter((n) => !session.diverted.has(n.k));
    // ships landing and lifting give way to you: one that would pass within SAFE_M of you in the hangar or the slot is eased aside
    if (sc.station && flying !== 'walk') {
      const me = W(session[flying] || sh0).p, SAFE_M = 90;
      for (const n of session.traffic) {
        if (n.phase !== 'approach' && n.phase !== 'out') continue;
        const d = v3.sub(n.p, me), L = v3.len(d) * 1000;
        if (L < SAFE_M) n.p = v3.add(me, v3.mul(L < 1e-3 ? n.u : v3.norm(d), SAFE_M / 1000));
      }
    }
    // the line for a pad: your turn comes, or your clearance lapses
    { const r = padStep(sc, sh0); if (r) { comm(sc.station.name, r.text.replace(/^[^:]+: /, '')); if (r.kind === 'granted') { sound.play('beep', { k: 1 }); say(r.text, 4); } else if (r.kind === 'expired') say(r.text, 4); } }
    session.scShips = gravityCruiseAt(sc, sc.mt, session.systemId); // ships crossing the system in gravitational cruise, on their own errands
    // an aerostat's own, down to its pads and away (one given your pad, before it's left, goes elsewhere)
    for (const sp of aerostatsOf(sc)) {
      const sh = session.ship, mine = sh.spireId === sp.id || (!sh.spireId && sp.id === 'sagan') ? sh.atSpire || sh.dockSpire : null;
      const st2 = spireTrafficAt(sc, sp, session.systemId, sc.t, (v) => session.diverted.has(v.k) || (mine && v.pad === mine && sc.t < v.t.out));
      session.traffic.push(...st2);
      const hear = v3.len(v3.sub(W(sh).p, spireWorld(sc, sp).p)) < 40;
      for (const n of st2) {
        const was = session.phases[n.id];
        session.phases[n.id] = n.phase;
        if (!was || was === n.phase || !hear) continue;
        const who = `${n.cls.name} ${n.name}`;
        if (n.phase === 'approach') comm(sp.name, `${who}, cleared to land, pad ${n.pad}. Come in along its arm.`);
        else if (n.phase === 'docked') comm(who, `Down on pad ${n.pad}. Tube's on. Thanks, ${sp.name}.`);
        else if (n.phase === 'out') comm(sp.name, `${who}, cleared to lift. Climb out along the arm.`);
        else if (n.phase === 'jump') comm(who, 'Clear of the clouds. Jumping out.');
      }
    }
    const st = sc.station;
    if (!st) return;
    const hear = v3.len(v3.sub(W(session.ship).p, st.c)) < 80;
    for (const n of session.traffic) {
      const was = session.phases[n.id];
      session.phases[n.id] = n.phase;
      if (!was || was === n.phase || !hear) continue;
      const who = `${n.cls.name} ${n.name}`;
      if (n.phase === 'approach') comm(st.name, `${who}, cleared to land, pad ${n.pad}.`);
      else if (n.phase === 'docked') comm(who, `Down on pad ${n.pad}. Thanks, ${st.name}.`);
      else if (n.phase === 'out') comm(st.name, `${who}, cleared for departure. Mind the slot.`);
      else if (n.phase === 'away') comm(who, 'Jumping out. Good flying, all.');
    }
  }

  /** The missions in hand: has any moved on? */
  function missionStep() {
    const sc = session.scene, mt = sc.mt;
    race.cleanStale();
    bountyStep();
    const crafts = [];
    for (const kind of ['ship', 'skiff', 'rover']) { const c = session[kind]; if (c && !c.launch) crafts.push({ c, w: W(c).p, v: c.kind === 'rover' ? Math.abs(c.speedRover) : v3.len(c.v) }); }
    for (const m of [...profile.missions]) {
      const here = missionHere(m);
      if (!here && mt <= m.deadline) continue;
      const r = check(sc, m, here ? crafts : [], here ? session.at : null, mt, { hold: holdCounts(), system: session.systemId });
      if (r === 'killed') { comm('you', `${m.prey.name} is dead. Back to ${m.issuer.name} for the reward.`); say('Bounty target destroyed: hand it in where you took it', 4); save(); }
      if (r === 'fought') { comm(m.side, `That's ${m.need} of theirs. Report back to ${m.issuer.name}.`); say('War contract done: hand it in where you took it', 4); save(); }
      if (r === 'sampled') { comm('you', `Sample sealed: ${m.target.bar[0]}-${m.target.bar[1]} bar gas aboard. Back to ${m.issuer.name}.`); say('Air sample taken: climb out, and hand it in where you took it', 4); sound.play('scoop'); save(); }
      else if (r === 'surveyed') { comm('you', `Survey readings taken. Back to ${m.issuer.name}.`); say('Survey complete: hand it in where you took it', 4); save(); }
      if (r === 'infiltrated') { comm('you', `Out of ${m.dest.name}. Back to ${m.issuer.name}.`); save(); }
      if (r === 'recovered') { comm('you', `The ${m.hulk.name}'s flight recorder is aboard. Back to ${m.issuer.name}.`); save(); }
      else if (r === 'collected') { comm('you', m.kind === 'salvage' ? `Canister aboard. Back to ${m.issuer.name}.` : `Core sample taken. Back to ${m.issuer.name}.`); say(m.kind === 'salvage' ? 'Canister scooped' : 'Sample taken', 3); save(); }
      else if (r === 'complete') {
        // done: it's handed in by hand, at the port's services, where the pay is
        m.ready = session.at;
        comm(portName(session.at), `"${m.title}": that's everything. Hand it in at Services, Hand in, for your ${m.reward.toLocaleString('en-US')} CR.`);
        say('Mission done: hand it in at Services > Hand in', 5);
        save();
      }
      else if (r === 'expired') { dropMissionCargo(m); profile.missions = profile.missions.filter((x) => x !== m); profile.failed++; adjustStanding(profile, m.issuer.faction, -2); comm(m.issuer.name, `Too late for "${m.title}". We gave it to someone else.`); save(); }
    }
  }
  /** A bounty's quarry: waiting at its signal, and there when you come within a few km of it (again, if it got away). */
  function bountyStep() {
    const sc = session.scene, sh = session.ship;
    if (sh.mode !== 'normal') return;
    for (const m of missionsHere()) {
      if (m.kind !== 'bounty' || m.stage !== 'go' || session.fighters.some((f) => f.missionId === m.id)) continue;
      const gp = goalPoint(sc, m), w = W(sh).p;
      if (!gp || v3.len(v3.sub(gp, w)) > 12) continue;
      const dir = v3.norm(v3.sub(gp, w));
      const f = makeFighter(sc, 'pirate', `${m.id}:prey`, sh, dir, Math.max(1.5, v3.len(v3.sub(gp, w))), v3.mul(dir, -1), SHIP_CLASSES.find((c) => c.id === 'kestrel'));
      Object.assign(f, { missionId: m.id, name: m.prey.name, bounty: m.prey.bounty, wanted: true, dmgK: 0.55 });
      session.fighters.push(f);
      session.target = f.id;
      comm(m.prey.name, ['So they sent you. They always send someone.', 'Turn around, pilot. This is not your fight.', 'I know that ship. I know what it costs to fix.'][Math.floor(Math.random() * 3)]);
      say(`${m.prey.name}: the bounty target`, 3);
    }
  }
  /** Hand a finished mission in: the pay, the standing, and what it came to, shown on the services panel. */
  function complete(m) {
    if (m.kind === 'mining') {
      if ((holdCounts()[m.ore] || 0) < m.qty) { if (panel) note(`You need ${m.qty} t of ${m.ore} in the hold`); return; }
      let n = m.qty; profile.cargo = profile.cargo.filter((x) => !(n > 0 && x.name === m.ore && x.kind !== 'mission' && n-- > 0));
    }
    dropMissionCargo(m);
    profile.missions = profile.missions.filter((x) => x !== m);
    const cut = earn(m.reward); profile.done++;
    adjustStanding(profile, m.issuer.faction, m.stand);
    comm(portName(session.at), `"${m.title}": handed in. ${m.reward.toLocaleString('en-US')} CR paid${shareNote(cut)}.`);
    sound.play('clamp', { k: 0.6 });
    if (panel) panel.handed = { title: m.title, reward: m.reward, stand: m.stand, faction: m.issuer.faction, credits: profile.credits, at: now() };
    save();
  }
  /** A mission's own cargo out of the hold (delivered, abandoned, or run out of time). */
  const dropMissionCargo = (m) => { profile.cargo = (profile.cargo || []).filter((x) => x.mission !== m.id); };
  function accept(m, opts = {}) {
    // a race: the entry paid and the speeder on the grid at once (src/ui/pilot-race.js); a time trial is free and kept nowhere
    if (m.kind === 'race') {
      if (session.ship.mode !== 'landed' || session.at !== m.issuer.id) return 'Race from the pad at the venue';
      const lic = licenseWhy(profile, m); // (the racing license: the board's and the racing hub's entries both ask for it)
      if (lic) return lic;
      const why = race.start(m, opts);
      return why || `Entered: ${m.title}`;
    }
    if (profile.missions.some((x) => x.id === m.id)) return 'Already in hand';
    if (profile.missions.length >= MAX_MISSIONS) return `You can carry ${MAX_MISSIONS} at a time`;
    if (m.kind === 'delivery') {
      const free = cargoMax() - (profile.cargo || []).length;
      if (free < m.qty) return `Not enough room in the hold: ${m.qty} t needed, ${free} t free`;
      for (let i = 0; i < m.qty; i++) (profile.cargo = profile.cargo || []).push({ name: m.commodity, value: 0, kind: 'mission', mission: m.id });
    }
    profile.missions.push({ ...m });
    setTarget(`mission:${m.id}`);
    save();
    return `Accepted: ${m.title}`;
  }

  /**
   * The developer's way onto a track (dev/speeder.html, ?speeder= on the game's address): a race or a time trial at once, on a world of this
   * system, entry or no. o: { kind: 'circuit' | 'p2p', world (a body id; else the first settlement's, else any solid world with relief), seed,
   * rivals (0: a time trial), effects (0..2: SPEED EFFECTS) }. Returns why not, or null.
   */
  function devRace(o = {}) {
    if (!session) return 'no flight';
    if (o.system && o.system !== session.systemId) arrive({ id: o.system }); // (a water race: the system with the ocean station, ?system=)
    const sc = session.scene, water = typeof o.kind === 'string' && o.kind.startsWith('water'), kind = o.kind === 'p2p' || o.kind === 'water-p2p' ? 'p2p' : o.kind === 'built' ? 'built' : o.kind === 'tube' ? 'tube' : 'circuit', seed = String(o.seed ?? 'dev');
    if (o.effects != null && o.effects !== '') setGfx('speedFx', Number(o.effects));
    const venue = sc.bases.filter((b) => hasVenue(sc, { id: b.id, kind: 'base' }) && !!b.ocean === water), base = (o.world && venue.find((b) => b.bodyId === o.world)) || (!o.world && venue[0]) || null;
    if (water && !base) return 'no ocean station in this system: ?speeder=water&system=<a system with a water world and a port>';
    const body = base ? sc.byId[base.bodyId] : sc.byId[o.world] || sc.bodies.find((b) => solid(b) && b.relief > 0 && b.type !== 'water_world' && b.R > 400);
    if (!body) return 'no world with ground to race on here';
    const trackSpec = water ? { kind: 'water', shape: kind, seed: `${base.id}:${kind}:${seed}`, baseId: base.id, storm: !!o.storm } : base ? { kind, seed: `${base.id}:${kind}:${seed}`, baseId: base.id } : { kind, seed: `${body.id}:${kind}:${seed}`, dev: { bodyId: body.id } };
    // (day=1 or day=0: a developer's site on the day side or the night side of the world, for the pictures: the first of the seed's sites the star is high over, or well under)
    if (o.day != null && o.day !== '' && !base) {
      for (let k = 0; k < 90; k++) {
        const ss = `${seed}~${k}`, st = devSite(body, ss);
        if (!st) continue;
        const up = dirToWorld(sc, { kind: 'spin', id: body.id }, st.nb), sd = v3.norm(v3.mul(body.c, -1)), cs = v3.dot(up, sd);
        if (o.day === '1' ? cs > 0.5 : cs < -0.15) { trackSpec.siteSeed = ss; break; }
      }
    }
    if ((kind === 'tube' || water) && o.file) trackSpec.file = String(o.file); // (a named tube track: ?tube=lava-noodle, src/tracks/data; a water course from a file: ?water=harbor-run, watertrack.js)
    if (o.hazard === 'lava' || o.hazard === 'chasm') trackSpec.hazard = o.hazard; // (the developer's say of the pit under a built track's bridges and gaps)
    const n = o.rivals == null || o.rivals === '' ? 0 : Math.max(0, Math.min(kind === 'tube' ? 7 : 5, Number(o.rivals))); // (a tube's grid has eight places)
    const m = { id: `dev:${kind}`, kind: 'race', variant: kind, track: trackSpec, practice: n === 0, fee: 0, prizes: [0, 0, 0], rivals: n, issuer: { id: base ? base.id : 'dev', name: base ? base.name : `${body.name} Test Field`, faction: base ? base.faction : null }, title: `Dev ${kind}`, stand: 0 };
    const why = race.start(m, { dev: true, seed, auto: !!o.auto, view: o.view || undefined, craft: o.craft || undefined, difficulty: o.difficulty || undefined, laps: +o.laps || undefined }); // (laps: the dev page's LAPS, 1 to 10)
    if (!why && o.night != null && race.race) race.race.forceNight = o.night === '1' || o.night === true ? true : o.night === '0' ? false : null; // (night=1: the lamps' pools on the deck whatever the hour)
    return why;
  }

  /**
   * The developer's way to an ocean station (?system=<id>&ocean=pad|air|sea, main.js): a jump to the system if it isn't this one, then the ship either on pad `pad`
   * (gear down, landed, at the port) or hung in the air `dist` m from the station toward `bearing` degrees (from its north, turning west) and `alt` m up, looking at it.
   * (the sea: 6 m over the water by the skirt.) Returns why not, or null.
   */
  function devOcean(o = {}) {
    if (!session) return 'no flight';
    if (o.system && o.system !== session.systemId) arrive({ id: o.system });
    const sc = session.scene, base = sc.bases.find((b) => b.ocean);
    if (!o.mode) return base ? null : 'no ocean station in this system';
    if (o.mode === 'ground') { flying = 'ship'; panel = null; session.inside = false; session.ship.dock = null; session.ship.atSpire = null; session.ship.dockSpire = null; session.look = null; return null; } // (any world's ground: the ship out flying for tools/surface-shots.mjs, which then places things itself)
    if (!base) return 'no ocean station in this system';
    const body = sc.byId[base.bodyId], sh = session.ship, mode = o.mode;
    flying = 'ship'; panel = null; session.inside = false; sh.dock = null; sh.atSpire = null; sh.dockSpire = null; session.look = null;
    if (mode === 'pad') {
      const n = Math.max(1, Math.min(base.pads.length, Number(o.pad) || 1));
      placeOnGround(sc, sh, base.bodyId, base.pads[n - 1].nb, base.f);
      sh.gear = true; sh.atBase = base.id; sh.dockBase = { base: base.id, pad: n };
      session.at = portAt(); session.target = base.id;
    } else if (mode === 'approach') {
      // cleared for pad n, gear down, hung `alt` m over it (the picture of a landing)
      const n = Math.max(1, Math.min(base.pads.length, Number(o.pad) || 1)), alt = (o.alt != null && o.alt !== '' ? Number(o.alt) : 14) / 1000;
      placeOnGround(sc, sh, base.bodyId, base.pads[n - 1].nb, base.f);
      sh.p = v3.mul(v3.norm(sh.p), v3.len(sh.p) + alt); sh.mode = 'normal'; sh.gear = true; sh.atBase = null; sh.dockBase = { base: base.id, pad: n }; sh.v = [0, 0, 0];
      session.at = null; session.target = base.id; session.look = null;
    } else {
      const a = ((Number(o.bearing) || 200) * Math.PI) / 180, d = (o.dist != null && o.dist !== '' ? Number(o.dist) : mode === 'sea' ? 230 : 520) / 1000, alt = (o.alt != null && o.alt !== '' ? Number(o.alt) : mode === 'sea' ? 6 : 140) / 1000;
      const P0 = v3.mul(base.nb, body.R + base.h), up = base.u;
      const p = v3.add(v3.add(P0, v3.add(v3.mul(base.f, Math.cos(a) * d), v3.mul(base.r, Math.sin(a) * d))), v3.mul(up, (mode === 'sea' ? -base.h : 0) + alt));
      sh.fr = { kind: 'spin', id: body.id }; sh.p = v3.mul(v3.norm(p), v3.len(p)); sh.v = [0, 0, 0]; sh.mode = 'normal'; sh.gear = false; sh.atBase = null; sh.dockBase = null; sh.throttle = 0;
      const look = v3.sub(v3.add(P0, v3.mul(up, (mode === 'sea' ? 0.008 : 0.004))), sh.p), q = ortho(look, v3.norm(sh.p));
      sh.f = q.f; sh.r = q.r; sh.u = q.u;
      session.at = null; session.target = base.id;
    }
    return null;
  }

  /** The camera for the craft being flown, in the world (km, unit axes). */
  /** Free look: the head turned from straight ahead (session.look: yaw right, pitch up). */
  function headTurn(o) {
    const L = session.look;
    if (!L || !L.on || (!L.yaw && !L.pitch && !L.roll)) return o;
    const f1 = rotate3(o.f, o.u, L.yaw), r1 = rotate3(o.r, o.u, L.yaw);
    const f2 = rotate3(f1, r1, -L.pitch), u2 = rotate3(o.u, r1, -L.pitch);
    // and tilted, your head rolled about where you look
    return { ...o, f: f2, r: rotate3(r1, f2, L.roll || 0), u: rotate3(u2, f2, L.roll || 0) };
  }
  function camera(c, view, fr = null) {
    if (view === 'free' && session.fcam) { const { p, f, r, u } = session.fcam; return { p, f, r, u }; } // (the free camera: wherever it has roamed to)
    const o = camera0(c, view, fr), L = session.look;
    if (view !== 'chase' || !L || !L.on || c.kind === 'suit') return headTurn(o);
    if (!L.off && !L.dyaw && !L.dpitch && !L.droll && (L.zoom || 1) === 1) return o; // (not turned yet: the chase view as it is)
    // the chase view in free look: round the craft's middle (its center of mass), looking at it. Like a trackball: each
    // turn is about the camera's own up and right as they are now, so it goes all the way round, over the top and under,
    // as many turns as you like, never flipping. Where it is (its way out from the middle, and its up) is kept in the
    // craft's own frame, so it turns with the craft.
    const w = W(c), bc = (c.spec && c.spec.boxC) || [0, 0, 0];
    const C = v3.add(w.p, v3.mul(v3.add(v3.add(v3.mul(w.f, bc[0]), v3.mul(w.r, bc[1])), v3.mul(w.u, bc[2])), 0.001));
    const toL = (v) => [v3.dot(v, w.f), v3.dot(v, w.r), v3.dot(v, w.u)], toW = (l) => v3.add(v3.add(v3.mul(w.f, l[0]), v3.mul(w.r, l[1])), v3.mul(w.u, l[2]));
    const reach = v3.len(v3.sub(o.p, C));
    if (!L.off) { L.off = toL(v3.norm(v3.sub(o.p, C))); L.up = toL(w.u); }
    let off = toW(L.off), up = toW(L.up);
    if (L.droll) { up = rotate3(up, off, -L.droll); L.droll = 0; L.up = toL(v3.norm(v3.sub(up, v3.mul(off, v3.dot(up, off))))); } // (rolled about its line to the ship)
    if (L.dyaw || L.dpitch) {
      off = rotate3(off, up, L.dyaw || 0); // (round the camera's up)
      const b0 = ortho(v3.mul(off, -1), up);
      off = rotate3(off, b0.r, -(L.dpitch || 0)); up = rotate3(up, b0.r, -(L.dpitch || 0)); // (and over, round its right)
      L.dyaw = 0; L.dpitch = 0;
      // kept square and whole, turn after turn
      off = v3.norm(off); up = v3.norm(v3.sub(up, v3.mul(off, v3.dot(up, off))));
      L.off = toL(off); L.up = toL(up);
    }
    const p = keepInside(c, v3.add(C, v3.mul(off, reach * (L.zoom || 1)))), b = ortho(v3.sub(C, p), up);
    return { p, f: b.f, r: b.r, u: b.u };
  }
  /** A chase camera in the station's hangar (or its tunnel) kept inside it: drawn in toward the craft where it would be out through a wall. */
  function keepInside(c, p) {
    const st = session.scene.station;
    if (c.fr.kind !== 'station' || !st) return p;
    const fr = stationFrame(st, session.scene.t), w = W(c).p, H = STATION.hangar;
    const loc = (x) => { const d = v3.sub(x, fr.c); return [v3.dot(d, fr.f) * 1000, v3.dot(d, fr.r) * 1000, v3.dot(d, fr.u) * 1000]; };
    // down in its bay (the hatch shut over it, bays.js): the camera kept inside the bay's room, on the pad's frame
    if (c.mode === 'docked' && c.lift && c.lift.settled && c.lift.dir === 'down') {
      const pad = PADS.find((q0) => q0.n === c.lift.pad), T = [0, pad.up[2], -pad.up[1]], m = STATION.bay.margin - 3, D = STATION.bay.depth[pad.size];
      const rel = v3.sub(loc(p), pad.c), x = rel[0], t = v3.dot(rel, T), h = v3.dot(rel, pad.up), cl = (v, a, b) => Math.max(a, Math.min(b, v));
      const X = cl(x, -(pad.len / 2 + m), pad.len / 2 + m), Tt = cl(t, -(pad.wid / 2 + m), pad.wid / 2 + m), Hh = cl(h, -D + 3, -6);
      if (X === x && Tt === t && Hh === h) return p;
      const q = [pad.c[0] + X, pad.c[1] + T[1] * Tt + pad.up[1] * Hh, pad.c[2] + T[2] * Tt + pad.up[2] * Hh];
      return v3.add(fr.c, v3.mul(v3.add(v3.add(v3.mul(fr.f, q[0]), v3.mul(fr.r, q[1])), v3.mul(fr.u, q[2])), 0.001));
    }
    // (a craft on a pad is a few meters off its face: the camera may come that close too)
    const ok = (q) => (q[0] > H.x[0] + 6 && q[0] < H.x[1] - 4 && octR(q[1], q[2]) < H.A - 2) || (q[0] >= H.x[1] - 8 && q[0] < STATION.L / 2 + 400 && Math.abs(q[1]) < STATION.slotW / 2 - 6 && Math.abs(q[2]) < STATION.slotH / 2 - 4);
    if (ok(loc(p))) return p;
    // through a face (or an end wall): slid back inside along it, its distance kept, rather than drawn in onto the craft
    const q = loc(p);
    if (q[0] < H.x[1] - 4) {
      for (let it = 0; it < 3; it++) { const d = FACES[faceOf(q[1], q[2])], over = q[1] * d[1] + q[2] * d[2] - (H.A - 3); if (over > 0) { q[1] -= d[1] * over; q[2] -= d[2] * over; } }
      q[0] = Math.max(H.x[0] + 7, q[0]);
      if (ok(q)) return v3.add(fr.c, v3.mul(v3.add(v3.add(v3.mul(fr.f, q[0]), v3.mul(fr.r, q[1])), v3.mul(fr.u, q[2])), 0.001));
    }
    for (let t = 1; t > 0.1; t -= 0.05) { const P = v3.add(w, v3.mul(v3.sub(p, w), t)); if (ok(loc(P))) return P; }
    return v3.add(w, v3.mul(v3.sub(p, w), 0.1));
  }
  function camera0(c, view, fr = null) {
    const w = W(c), rv = c.kind === 'rover' ? rideView(c, w, view) : w, a = fr || rv; // (rv: the rover's cameras ride its springs, src/flight/beetle-ride.js) (a: the axes the camera looks along: the ship's own, or the lagged ones, src/flight/camlag.js; where it sits is the ship's)
    if (c.kind === 'suit') {
      // eyes: 1.7 m over your boots, the head turned up or down
      const p = v3.add(w.p, v3.mul(w.u, 0.0017));
      const f = rotate3(w.f, w.r, -(c.look || 0)), u = rotate3(w.u, w.r, -(c.look || 0));
      const o = ortho(f, u);
      return { p, f: o.f, r: o.r, u: o.u };
    }
    if (view === 'chase') {
      const L = c.kind === 'ship' ? typeOf(c.type).len : 0; // behind and above, by the ship's own length (the survey ship's 138 m: 230 m back)
      const big = L > 100, back = c.kind === 'ship' ? L * (big ? 0.00167 : 0.0027) : c.kind === 'skiff' ? 0.022 : 0.0185 * BEETLE_SCALE, up = c.kind === 'ship' ? L * (big ? 0.00036 : 0.00062) : c.kind === 'skiff' ? 0.006 : 0.0065 * BEETLE_SCALE; // (the rover's chase: 18.5 m back and 6.5 m up, about 2.2 lengths of the 8.3 m Beetle)
      const p = keepInside(c, v3.add(rv.p, v3.add(v3.mul(a.f, -back), v3.mul(a.u, up)))); // (behind and above along the lagged axes: the ship drifts a little in frame)
      const look = v3.norm(v3.sub(v3.add(rv.p, v3.mul(a.f, back * 0.6)), p));
      const o = ortho(look, a.u);
      return { p, f: o.f, r: o.r, u: o.u };
    }
    // from the seat
    const T = c.kind === 'ship' ? typeOf(c.type) : null;
    const seatAt = c.kind === 'skiff' ? [1.2, 0, 0.75] : c.kind === 'rover' ? ROVER_EYE : T && T.seat ? T.seat : [0.6, 0, 0.95];
    const p = v3.add(rv.p, v3.mul(v3.add(v3.add(v3.mul(w.f, seatAt[0]), v3.mul(w.r, seatAt[1])), v3.mul(w.u, seatAt[2])), 0.001));
    const o = ortho(v3.add(a.f, v3.mul(a.u, T && T.seat ? 0 : -0.08)), a.u); // a shipyard ship's seat looks straight down its nose (the head, on the seat, turns a hair behind the ship)
    return { p, f: o.f, r: o.r, u: o.u };
  }
  /**
   * The camera's lag (src/flight/camlag.js; the CAMERA LAG setting): the ship's axes as the camera looks along them this frame, a little behind
   * the ship's turning, or null for none (the setting OFF, or: free look and the free camera, which have their own control; the maps and
   * the pause; the docking computer and the hangar's close flying; landing, with the gear down, and on the ground; the jump). A switch of
   * view, craft or mode, a cut in time, a jump or a teleport, snaps it.
   */
  const camLag = newLag();
  function flightLag(c, view) {
    const level = gfx('camLag'), t = session.t, dt = camLag.at == null ? 0 : t - camLag.at;
    camLag.at = t;
    const seat = view !== 'chase' && view !== 'free';
    const on = level && !session.fcam && !(session.look && session.look.on) && !(panel && panel.kind === 'galaxy') && (c.kind === 'ship' || c.kind === 'skiff')
      && (c.mode === 'normal' || c.mode === 'gravity') && !c.gear && c.fr.kind !== 'station' && (view === 'chase' || seat);
    if (!on) { camLag.q = null; return null; }
    return stepLag(camLag, W(c), dt, seat ? 'cockpit' : 'chase', level, `${flying}|${view}|${c.mode}|${c.fr.kind}:${c.fr.id ?? ''}`);
  }
  /** Night at a craft: the star under its local horizon (the star is the world's origin). */
  const nightAt = (c) => { const w = W(c); return v3.dot(w.u, v3.norm(v3.mul(w.p, -1))) < 0.05; };
  /** The Beetle's windshield readouts, drawn from the rover's numbers (src/flight/roverscreens.js): its live textures, the model draws them on the glass where the layout puts them. */
  function roverScreens(c) {
    // (the cab HUD's placement and the render scale make its textures: made again when either changes; the finer the picture, the finer the font and the gauges: src/flight/hudfont.js)
    const hs = (() => { const v = gfx('renderScale') === 'auto' ? gfxLive.scale : gfx('renderScale'); return v >= 3 ? 3 : v >= 2 ? 2 : v >= 1.5 ? 1.5 : 1; })(), holo = cabHud() === 'hologram', lens = lensK(fovRad()), cfg = `${hs}|${holo}|${lensStep(fovRad())}`; // (and the FIELD OF VIEW: a texel to a picture pixel at its lens)
    if (session.roverScreens && session.roverScreens.cfg !== cfg) session.roverScreens = null;
    const S = session.roverScreens || (session.roverScreens = Object.assign(newRoverScreens(beetleModel() && beetleModel().layout, hudStyle(), { scale: hs, holo, lens }), { cfg }));
    // (the six tiles at 10 Hz: the aft camera's picture is read back only when they are due)
    if (roverScreensDue(S, session.t)) {
      let rear = null;
      // (the aft camera's picture is read once each time it is drawn (every 0.1 s), not every frame: it is the same picture in between)
      try { if (rearCamera && rearCamera.canvas) { const fd = rearCamera.read; if (fd && fd.time === rearCamera.time) rear = fd.rear; else { const cv = rearCamera.canvas, x = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height); rear = { w: x.width, h: x.height, data: x.data }; rearCamera.read = { time: rearCamera.time, rear }; } } } catch (e) { rear = null; }
      drawRoverScreens(S, { speed: (c.speedRover || 0) * 1000, top: (c.spec.vmax || 0.025) * 1000, hull: c.hull ?? 1, pips: c.pips, steer: c.wheelSteer || 0, travel: c.wheelTravel, scan: waveScan(c), lift: roverLift(c), rear, t: session.t });
    }
    // the glass HUD (src/flight/glasshud.js): what the screen HUD says in the cockpit view, drawn on the windshield's textures; the HUD's own options of this frame (cabGlass, set where the view is drawn)
    if (session.cabGlass) { const sc = session.scene, w = W(c), gd = glassData(session.cabGlass, glassInputs(w, groundUnder(sc, w.p), Math.abs(c.speedRover || 0) * 1000, session.t, (beetleModel() && beetleModel().layout.readouts.seen_from) || ROVER_EYE)); S.glass.hud = hudColor(beetleModel() && beetleModel().layout, hudStyle()); drawGlassHud(S.glass, gd, session.t); }
    return S;
  }
  function models(except, from, eyeCab = false) {
    const sc = session.scene, out = [];
    for (const kind of ['ship', 'skiff', 'rover']) {
      const c = session[kind];
      if (!c || c === except) continue;
      const own = kind === 'ship' && typeOf(c.type).cabin, cst = own ? cabinSt() : null;
      // (its burn: only in normal space, as hard as its drives push)
      const burning = c.mode === 'normal' && kind !== 'rover';
      out.push({ id: kind, mesh: kind === 'ship' ? typeOf(c.type).mesh : kind, ...W(c), fr: c.fr, gearDown: !!c.gear || c.mode === 'landed' || c.mode === 'docked', thrust: c.mode === 'gravity' ? 1 : c.mode === 'glide' ? 0 : Math.max(0, c.throttle), burn: burning, burnK: burning ? c.burn || 0 : 0,
        ...(kind === 'rover' ? { roverUtility: c.roverUtility, roverKit: c.roverKit, wheelRoll: c.wheelRoll, wheelSteer: c.wheelSteer, lights: c.lights, ...(beetleOn() ? { ...(eyeCab ? { amb: 0.62 } : {}), /* (the cabin's own lamps light the inside, not the star through the glass) */ bt: { ...btOf(c, session.t, { eye: eyeCab ? 'cab' : null, night: nightAt(c) }), ...(eyeCab ? { screens: roverScreens(c) } : {}) } } : {}) } : {}), // (bt: the Trailglass Beetle model's state: its doors, steps, kneeling, wheels, lamps; src/flight/roverbody.js)
        ...(own ? { fit: profile.outfit || {}, pose: { gear: !!c.gear || c.mode === 'landed' || c.mode === 'docked', scoop: !!c.hatch, collar: cst && cst.outer === 'OPEN' ? 1 : 0, vector: c.vector || 0, roll: c.rot ? c.rot[2] / ((c.spec && c.spec.rates[2]) || 1) : 0 } } : {}) });
    }
    for (const f of session.fighters) {
      const jump = f.arrive != null && session.t - f.arrive < 0.8 ? 1 - (session.t - f.arrive) / 0.8 : f.leaving ? Math.max(0, (session.t - f.leaving - 3) / 1) : 0; // dropping in, and jumping out
      out.push({ id: f.id, mesh: 'npc', cls: f.cls, ...W(f), fr: f.fr, thrust: Math.max(0.2, f.throttle), flash: Math.max(jump, session.t - f.lastHit < 0.1 ? (f.shield > 0 ? 0.3 : 0.6) : 0) });
    }
    for (const n of session.traffic) out.push({ id: n.id, mesh: 'npc', cls: n.cls, p: n.p, f: n.f, r: n.r, u: n.u, thrust: n.thrust, charge: n.charge, flash: n.flash, sc: n.sc, ...(n.spire ? { fr: { kind: 'spin', id: n.host }, gearDown: n.gearDown } : { fr: n.phase === 'docked' || n.phase === 'approach' || n.phase === 'out' ? { kind: 'station' } : null }) });
    // the drum's pad lifts, hatches and the bay of the pad in use (src/flight/bays.js): the pads are models now, each going down with its ship
    if (sc.station) for (const m of liftModels(sc, sc.t, { traffic: session.traffic, ship: session.ship, eye: from })) out.push(m);
    // the surface waypoints near you: a marker post on the ground with its column of light (src/flight/wpbeacon.js)
    for (const m of marksOn(wpMarks(), session.systemId)) {
      const b = sc.byId[m.body];
      if (!b || !markable(b) || v3.len(v3.sub(from, b.c)) > b.R + 400) continue;
      const p = markPos(sc, m), up = v3.norm(v3.sub(p, b.c));
      if (v3.len(v3.sub(p, from)) > BEACON_RANGE_KM) continue;
      let north = v3.sub(b.axis, v3.mul(up, v3.dot(b.axis, up)));
      north = v3.len(north) < 1e-6 ? [1, 0, 0] : v3.norm(north);
      const fr = ortho(north, up);
      out.push({ mesh: 'wpbeacon', id: `wpbeacon:${m.id}`, p, f: fr.f, r: fr.r, u: fr.u });
    }
    // an aerostat station high in a giant's air, turning with its world
    for (const sp of aerostatsOf(sc)) {
      const w = spireWorld(sc, sp), sh = session.ship, mine = (sh.spireId || 'sagan') === sp.id;
      if (v3.len(v3.sub(w.p, from)) > 30000) continue;
      out.push({ mesh: 'aerostat', kind: sp.kind, ...w, pad: mine ? sh.dockSpire || sh.atSpire || null : null });
      if (mine && sh.atSpire && sh.dockSpire && sh.tubeT > 0) out.push({ mesh: 'aerotube', kind: sp.kind, ...w, padN: sh.atSpire, k: sh.tubeT });
    }
    // Mavis 1102's fauna, each kind at its depth (fauna.js): the Aero-glint swarms as specks, the rest as themselves
    // (lit all round by the cloud they swim in); a Keelhook that's taken hold of the hull, on it
    const giant = sc.bodies.find(hasFauna);
    if (giant && v3.len(v3.sub(from, giant.c)) < giant.R + 200) {
      const gone = session.hookGone || new Set();
      session.faunaBody = giant;
      // (the roaming groups round the craft you fly, a few times a second: made out of sight ahead, dropped well
      // behind; never the one targeted, nor one with Keelhooks on the hull. The session's own, not saved)
      const fixed = (p) => rotate3(v3.sub(p, giant.c), giant.axis, -giant.spin), pop = session.faunaPop || (session.faunaPop = faunaPop(faunaRng((Math.random() * 2 ** 32) >>> 0)));
      const keep = (session.hooks || []).map((h) => h.id);
      if (session.target && session.target.startsWith('fauna:')) keep.push(session.target.slice(6));
      faunaStep(pop, sc, giant, fixed(W(session[flying] || session.ship).p), session.t, sc.mt, keep);
      session.fauna = faunaNear(sc, giant, fixed(from), session.t, session.seed, sc.mt, pop).filter((m) => !gone.has(m.id));
      for (const m of session.fauna) out.push(m.sp === 'glint' ? { mesh: 'speck', p: m.p, glint: m.glint } : { id: `fauna:${m.id}`, mesh: 'fauna', sp: m.sp, p: m.p, f: m.f, r: m.r, u: m.u, frame: m.frame, kb: m.kb, amb: m.sp === 'knockbell' ? 0.35 : m.sp === 'glintAdult' ? 0.6 : 0.5 });
    } else session.fauna = [];
    for (const h of session.hooks || []) {
      const w = W(session.ship), N = v3.norm(v3.add(v3.add(v3.mul(w.f, h.n[0]), v3.mul(w.r, h.n[1])), v3.mul(w.u, h.n[2]))), f0 = Math.abs(v3.dot(N, w.f)) < 0.9 ? w.f : w.u;
      out.push({ id: `hook:${h.id}`, mesh: 'fauna', sp: 'keelhook', p: shipPoint(h.at.map((x, i) => x + h.n[i] * 0.45)), ...ortho(v3.sub(f0, v3.mul(N, v3.dot(f0, N))), N), frame: Math.floor((session.t - h.t0) * 2) % 3 === 0 ? 4 : 6, amb: 0.4 });
    }
    const oceanLods = session.oceanLods || (session.oceanLods = new Map()), oceanLodOf = (id, d) => { const l = oceanLod(d, oceanLods.get(id)); oceanLods.set(id, l); return l; }; // (the station's level of detail, with its hysteresis)
    for (const b of sc.bases) {
      const body = sc.byId[b.bodyId], p = portPoint(b.id);
      if (v3.len(v3.sub(p, from)) > 150) continue;
      const bf = fromBody(body, b.f), br = fromBody(body, b.r), bu = fromBody(body, b.u);
      out.push({ mesh: b.ocean ? 'oceanbase' : 'base', lod: b.ocean ? oceanLodOf(b.id, v3.len(v3.sub(p, from))) : 0, p, f: bf, r: br, u: bu, pad: session.ship.dockBase && session.ship.dockBase.base === b.id ? session.ship.dockBase.pad : null });
      // its people, out on the apron in their suits, near enough to see
      if (v3.len(v3.sub(p, from)) < 2.5) {
        b.settlers = b.settlers || settlersOf(b);
        for (const q of b.settlers) {
          const w = settlerAt(q, sc.mt), at = v3.add(p, v3.add(v3.add(v3.mul(bf, w.x / 1000), v3.mul(br, w.y / 1000)), v3.mul(bu, 0.0003)));
          out.push({ mesh: 'settler', p: at, ...ortho(v3.add(v3.mul(bf, w.dir[0]), v3.mul(br, w.dir[1])), bu), suit: q.suit, frame: w.moving ? Math.floor(w.stride / 0.45) % 4 : 0 });
        }
      }
    }
    // the points of interest near: a satellite turning slowly; a debris field's wrecks, dark and tumbling; a dead ship
    // at a distress call; an escape pod, a canister with its beacon
    for (const q of session.pois || []) {
      // (the DSCF Charon, at rest and dark, a speck from afar: its model's own LOD, a point beyond 40 km, from 3 million km out)
      if (q.kind === 'relic') { if (v3.len(v3.sub(q.p, from)) < 3e6) out.push({ mesh: 'charon', p: q.p, ...relicFrame(q.relic) }); continue; }
      if (v3.len(v3.sub(q.p, from)) > 40) continue;
      const t = session.t * 0.05 + q.seed % 7;
      if (q.kind === 'satellite') out.push({ mesh: 'satellite', p: q.p, ...ortho([Math.cos(t), Math.sin(t), 0.1], [0, 0.2, 1]) });
      else if (q.kind === 'debris' || q.kind === 'sos') {
        const n = q.kind === 'debris' ? 3 : 1;
        for (let i = 0; i < n; i++) { const a = (q.seed % 11) + i * 2.1, cls = SHIP_CLASSES[(q.seed + i) % SHIP_CLASSES.length], off = i ? [Math.cos(a) * 0.6, Math.sin(a) * 0.6, (i - 1) * 0.25] : [0, 0, 0], tt = t * (1 + i * 0.4); out.push({ mesh: 'npc', cls, p: v3.add(q.p, off), dark: true, ...ortho([Math.cos(tt), Math.sin(tt), 0.3], [Math.sin(tt * 0.7) * 0.4, 0.2, 1]) }); }
      }
    }
    for (const l of session.loot) { if (l.kind === 'ore') continue; const p = toWorld(sc, l.fr, l.p); if (v3.len(v3.sub(p, from)) < 40) { const t = session.t * 0.3 + l.t; out.push({ mesh: 'canister', p, ...ortho([Math.cos(t), Math.sin(t), 0.2], [0, 0, 1]) }); } }
    for (const m of missionsHere()) {
      if (m.kind === 'derelict' && m.stage === 'go') {
        const p = goalPoint(sc, m), cls = SHIP_CLASSES.find((c) => c.id === m.hulk.cls) || SHIP_CLASSES[0];
        if (v3.len(v3.sub(p, from)) < 60) { const t = session.t * 0.02; out.push({ mesh: 'npc', cls, p, dark: true, ...ortho([Math.cos(t), Math.sin(t), 0.25], [Math.sin(t * 0.7) * 0.4, 0.2, 1]) }); }
        continue;
      }
      if (m.stage !== 'go' || (m.kind !== 'salvage' && m.kind !== 'sample')) continue;
      const p = goalPoint(sc, m);
      if (v3.len(v3.sub(p, from)) > 40) continue;
      if (m.kind === 'salvage') { const t = session.t * 0.2; out.push({ mesh: 'canister', p, ...ortho([Math.cos(t), Math.sin(t), 0.3], [0, 0, 1]) }); }
      else { const body = sc.byId[m.target.bodyId], up = v3.norm(v3.sub(p, body.c)); out.push({ mesh: 'marker', p, ...ortho(v3.cross(up, [0, 0, 1]), up) }); }
    }
    return out;
  }
  /** The lights each craft throws on the ground: the rover's headlights, the landing lights with the gear down. */
  function lamps() {
    const out = [];
    for (const kind of ['ship', 'skiff', 'rover']) {
      const c = session[kind];
      if (!c || c.fr.kind !== 'spin') continue;
      const w = W(c);
      if (kind === 'rover') {
        if (c.lights === false) continue;
        // the Beetle's lamps (layout.json `lights`: the headlamp pair, the searchlights on the roof, the reverse lamps; at the rover's real size): where they are on the model, which way they throw
        const at = (q) => v3.add(w.p, v3.mul(v3.add(v3.add(v3.mul(w.f, q[0]), v3.mul(w.r, q[1])), v3.mul(w.u, q[2])), 0.001)), dir = (a) => v3.norm(v3.add(v3.add(v3.mul(w.f, a[0]), v3.mul(w.r, a[1])), v3.mul(w.u, a[2])));
        out.push({ p: at([3.544, -0.816, 1.679]), d: dir([0.976, -0.035, -0.214]), range: 80, k: 1.1 }, { p: at([3.544, 0.816, 1.679]), d: dir([0.976, 0.035, -0.214]), range: 80, k: 1.1 });
        if (nightAt(c)) out.push({ p: at([1.991, -0.651, 3.424]), d: dir([0.977, -0.082, -0.195]), range: 150, k: 1.2 }, { p: at([1.991, 0.651, 3.424]), d: dir([0.977, 0.082, -0.195]), range: 150, k: 1.2 });
        if (c.roverUtility === 'worklight') out.push({ p: at([-0.07, 0, 3.8]), d: dir([0.939, 0, -0.2]), range: 145, k: 1.35 });
        if ((c.speedRover || 0) < -0.0002) out.push({ p: at([-4.579, 0, 1.71]), d: dir([-0.951, 0, -0.274]), range: 45, k: 0.9 });
      } else if (c.gear) out.push({ p: w.p, d: v3.mul(w.u, -1), range: kind === 'ship' ? 260 : 60, k: 0.9 });
    }
    return out;
  }
  /**
   * A shipyard ship's cockpit round you: from its seat, flying; or, walking its cockpit room (eye: where you
   * stand, m in the rooms' frame), the same cockpit where the seat is, seen from behind it through the canopy.
   */
  function cockpitFor(c, eye = null) {
    if (!c || c.kind !== 'ship') return null;
    if (eye ? !inInterior() || (walk.here.walker.room || {}).id !== interiorLayout(shipType()).spots.seat.room : session.views.ship !== 'bridge' || flying !== 'ship') return null;
    const T = typeOf(c.type);
    if (!T.cockpit || (eye && T.cabin)) return null; // (a built hull's cabin is its cockpit, walked)
    const w = W(c), seat = eye && interiorLayout(T).spots.seat;
    const off = eye ? [seat.x - eye[0], seat.y - eye[1], SEAT_EYE - eye[2]] : null; // the seated eye's place, from yours
    return { mesh: cockpitMesh(T.cockpit), f: w.f, r: w.r, u: w.u, off, L: v3.norm(v3.mul(w.p, -1)), lampK: c.mode === 'docked' || session.inside ? 0.3 : 0.16 }; // the cockpit's own lights, and the hangar's
  }
  /** The ring's rocks to draw, and the ore fragments drifting among them (little rocks of their ore's color). */
  function rocksToDraw() {
    const sc = session.scene, list = session.rocks ? session.rocks.list.slice() : [];
    for (const l of session.loot) {
      if (l.kind !== 'ore') continue;
      const ore = ORES.find((o) => o.id === l.ore) || ORES[0];
      list.push({ p: toWorld(sc, l.fr, l.p), r: 0.0035, seed: strHash(l.id), tint: ore.c });
    }
    return list.length ? list : null;
  }
  /** The craft's own lights, switched on (the ship's and the skiff's; the rover's headlights are on the ground's lamps), as beams for the renderer. */
  function spots() {
    const out = [];
    for (const kind of ['ship', 'skiff']) {
      const c = session[kind];
      if (!c || !c.lights || c.mode === 'docked' && kind === 'skiff' || c.launch) continue;
      const w = W(c), ship = kind === 'ship', lp = ship && typeOf(c.type).lamp;
      // under the nose, a little down (where a hull has its own lamp, there)
      const p = lp ? v3.add(w.p, v3.mul(v3.add(v3.add(v3.mul(w.f, lp[0]), v3.mul(w.r, lp[1])), v3.mul(w.u, lp[2])), 0.001)) : v3.add(w.p, v3.add(v3.mul(w.f, ship ? 0.066 : 0.0035), v3.mul(w.u, ship ? -0.004 : -0.0004)));
      out.push({ p, d: v3.norm(v3.add(w.f, v3.mul(w.u, -0.07))), range: ship ? 950 : 320, k: ship ? 1.25 : 1, inner: 0.16, outer: 0.42 });
    }
    return out;
  }
  function renderOpts(c, cam, ms) {
    const sc = session.scene;
    return {
      scene: sc, sky: session.sky, cam, t: session.t, craft: c, models: ms, casters: ownCasters(ms), pad: c.kind === 'ship' ? c.dock : null, lamps: lamps(), spots: spots(), rocks: rocksToDraw(), cockpit: cockpitFor(c), nightVision: !!session.nv, target: session.target, orbits: showOrbits, scShips: session.scShips,
      vel: c.v, camFrame: c.p, frameToWorld: (d) => dirToWorld(sc, c.fr, d), frameXf: (fr) => ((fr.kind === 'station' ? sc.station : sc.byId[fr.id]) ? { toLocal: (p) => fromWorld(sc, fr, p), toWorld: (q) => toWorld(sc, fr, q) } : null) /* (null: a frame not in this system, as a puff left from the last one) */, beams: session.beams, rounds: [...roundsSeen(), ...probesSeen()], impacts: (session.impacts || []).map((im) => ({ p: toWorld(sc, im.fr, im.p), k: im.k * (1 - (session.t - im.t) / 0.2), shield: im.shield })), booms: session.booms.map((b) => ({ ...b, p: toWorld(sc, b.fr, b.pf), age: session.t - b.t })),
      post: postOpts(c, cam),
    };
  }
  /**
   * The graphics settings the flight renderer applies (src/flight/render-post.js): the effects on or off, for depth of
   * field the chase camera's focus (m: your craft, from the camera), 0 in any other view, and gpu: the worlds drawn on
   * the graphics card (the RENDERER row's GPU, chosen and able to run: the app's gpuDecide).
   */
  function postOpts(c, cam) {
    const chase = !!flying && session[flying] === c && (session.views[flying] === 'chase' || session.views[flying] === 'free'); // (the free camera too: in focus at your craft)
    return { tone: gfx('tone'), baked: gfx('bakedLight'), fog: gfx('fog') === 'pixels', shafts: gfx('shafts'), shadows: gfx('shadows'), detail: gfx('detail') === 'high', cloud3d: gfx('clouds3d'), dof: gfx('dof') && chase ? v3.len(v3.sub(W(c).p, cam.p)) * 1000 : 0, gpu: gfxLive.renderer.path === 'gpu', frame: gpuFrameOn(), sea: gpuSeaWanted(gfxLive.renderer), ground: gpuGroundWanted(gfxLive.renderer), crisp: gpuCrispWanted(gfxLive.renderer), seamless: gpuSeamlessWanted(gfxLive.renderer), seabed: gpuSeabedWanted(gfxLive.renderer), fill: gpuFillWanted(gfxLive.renderer), raceFx: gpuFxWanted(gfxLive.renderer) };
  }
  /**
   * The one GPU frame (src/flight/render-post.js: every pass of the card in one frame, nothing read back): with RENDERER on GPU and a
   * real card (a software one, the processor standing in for it, keeps the frame on the processor; ?gpuframe=1 asks for it anyway, for tests).
   */
  function gpuFrameOn() { return gpuFrameWanted(gfxLive.renderer); }
  /** The palette and dither put on the picture by the card, as the app's own pass would (quantOf's), where nothing is to come between: no bloom, FXAA, SSAA, sharpening or motion blur (they come first). */
  function frameQuant() {
    if (gfx('bloom') || gfx('aa') !== 'off' || gfx('sharpen') || gfx('motionBlur')) return null;
    return quantOf();
  }
  /** Your own craft, to cast its shadow on the ground even when it isn't drawn (from its seat). */
  function ownCasters(ms) {
    if (ms && ms.some((m) => m.id === 'ship')) return null;
    const c = session.ship;
    if (!c || c.mode === 'docked' || c.fr.kind === 'station') return null;
    return [{ id: 'ship', mesh: typeOf(c.type).mesh, ...W(c), fit: profile.outfit || {} }];
  }
  /**
   * The windows, while walking: the world outside, from where the ship is. quiet: none of it shows (walk/render.js
   * draws it only where it can be seen), so nothing's drawn, but the storm out there goes on (renderer.stormTick).
   */
  function outside(ctx, eye, R, quiet = false) {
    if (!session) return;
    const st = session.scene.station;
    // (the view from cam; its options asked for only when it's drawn)
    const show = (cam, opts) => (quiet ? renderer.stormTick({ scene: session.scene, cam, t: session.t }) : spaceView(ctx, opts()));
    if (walk.place.startsWith('concourse') && st) {
      // on the concourse: it's set in behind the hangar's back wall, half way up, its x down the station's axis, so the
      // bay gallery's glass looks down the docking bay at the pads all round (concourse m to station m: CONCOURSE_AT)
      const fr = stationFrame(st, session.scene.t), toS = walkInto(fr);
      const q = v3.add(eye, CONCOURSE_AT);
      const cam = { p: v3.add(fr.c, v3.mul(toS(q), 0.001)), f: toS(R.f), r: toS(R.r), u: toS(R.u) };
      return show(cam, () => renderOpts(session.ship, cam, models(null, cam.p)));
    }
    if (walk.place.startsWith('promenade')) {
      // on an aerostat's promenade: out through the glass from the deck's own rim (its ring drawn small, so the eye's
      // put out to the real deck's edge, the same way round), just above the pads
      const sp = spireOf(session.scene);
      if (sp) {
        const w = spireWorld(session.scene, sp), toS = walkInto(w);
        const k = (SPIRE.deck.r + 4) / PROM_RING.ro, q = [eye[0] * k, eye[1] * k, SPIRE.pad.top + 16 + eye[2]];
        const cam = { p: v3.add(w.p, v3.mul(toS(q), 0.001)), f: toS(R.f), r: toS(R.r), u: toS(R.u) };
        return show(cam, () => renderOpts(session.ship, cam, models(null, cam.p)));
      }
    }
    if (walk.place.startsWith('moonpool')) {
      // in the moon pool concourse: out through its windows and up through the well to the real station (the concourse drawn small:
      // its eye put out to the station's size, the same way round), at the waterline deck
      const ob = oceanHere();
      if (ob) {
        const body = session.scene.byId[ob.bodyId], bf = fromBody(body, ob.f), br = fromBody(body, ob.r), bu = fromBody(body, ob.u);
        const k = 3.4, q = [eye[0] * k, eye[1] * k, -13 + eye[2]];
        const P0 = v3.add(body.c, v3.mul(fromBody(body, ob.nb), body.R + ob.h)), toW = (d) => v3.add(v3.add(v3.mul(bf, d[0]), v3.mul(br, d[1])), v3.mul(bu, d[2]));
        const cam = { p: v3.add(P0, v3.mul(toW(q), 0.001)), f: toW(R.f), r: toW(R.r), u: toW(R.u) };
        return show(cam, () => renderOpts(session.ship, cam, models(null, cam.p)));
      }
    }
    if (walk.place.startsWith('keel')) {
      // in the carrier's Keel Gallery: out through its glass from under the deck (the gallery drawn small: the eye's put
      // out to the real one's size, the same way round), the storm deck below
      const sp = aerostatById(session.scene, session.ship.spireId);
      if (sp) {
        const w = spireWorld(session.scene, sp), toS = walkInto(w);
        const K = CARRIER.keel, k = (K.x1 - K.x0) / 2 / 30, q = [eye[0] * k, eye[1] * k, K.z0 + 4 + eye[2]];
        const cam = { p: v3.add(w.p, v3.mul(toS(q), 0.001)), f: toS(R.f), r: toS(R.r), u: toS(R.u) };
        return show(cam, () => renderOpts(session.ship, cam, models(null, cam.p)));
      }
    }
    const s = W(session.ship);
    const toW = (d) => v3.add(v3.add(v3.mul(s.f, d[0]), v3.mul(s.r, d[1])), v3.mul(s.u, d[2]));
    const cam = { p: v3.add(s.p, v3.mul(toW(eye), 0.001)), f: toW(R.f), r: toW(R.r), u: toW(R.u) };
    show(cam, () => ({ ...renderOpts(session.ship, cam, models(session.ship, cam.p)), cockpit: cockpitFor(session.ship, eye) }));
  }
  outside.unseen = (eye, R) => outside(null, eye, R, true);
  /** Where a station's concourse sits in it (m, station frame, from the concourse's own origin): its bay gallery's glass (x 68) just behind the hangar's back wall, half way up. */
  const CONCOURSE_AT = [STATION.hangar.x[0] - 69, -3, -40];
  /** A scene with nothing in it, for the trip's middle (kept per live scene): the renderer draws the ship or cockpit and the card the trip's sky. */
  function voidOf(sc) {
    if (session.voidScene && session.voidScene.of === sc) return session.voidScene.s;
    const s = { sys: sc.sys, seed: sc.seed, mt: sc.mt, t: sc.t, texSeed: sc.texSeed, bodies: [], byId: {}, station: null, stations: [], bases: [], star: null, wlead: sc.wlead, signals: [] };
    session.voidScene = { of: sc, s };
    return s;
  }
  /** How long the system takes to streak away into a jump, and to streak back into view out of one (s). */
  const JUMP_IN = 1.3, JUMP_OUT = 1.6;
  /**
   * Space, from a camera, and a jump's transitions: going in, the system you're leaving streaks past you (a zoom blur
   * growing) as the tunnel comes up over it; coming out, the new system starts streaked and bright and draws in and
   * settles.
   */
  function spaceView(ctx, opts) {
    const sh = session.ship, ease = (x) => x * x * (3 - 2 * x);
    // Continuum's jump on the card (gpu-jump-draw.js): the system left fading out as the real stars stream past and move to where they
    // sit seen from the destination, the new system fading in at the switch; no cut either end. The processor keeps the old tunnel below.
    const jv = (session.jump || session.arrival) && renderer.jumpReady && renderer.jumpReady(opts) ? jumpView(session) : null;
    if (jv) {
      if (!session.jumpField && session.jump) session.jumpField = emptyField(session.seed, data.space, session.scene.sys, getSystem(session.seed, session.jump.toSystemId, data.space));
      if (session.jumpSceneK != null) jv.sceneK = session.jumpSceneK; // (the screenshots' no-cut check: the raster's sky or the card's alone)
      const o2 = { ...opts, glareK: jv.sceneK, jump: { jv, field: session.jumpField, tint: tintOf(data.space, jv.toCls), dust: session.jumpDust || 0 } };
      if (session.jump && session.views[flying] === 'chase') o2.cam = jumpShakeCam(session, opts.cam, W(session.ship).p); // (the chase camera shaken by the trip's turbulence: continuum.js)
      if (jv.sceneK <= 0.002) Object.assign(o2, { scene: voidOf(session.scene), sky: null, models: (opts.models || []).filter((m) => m.id === 'ship'), orbits: false, rocks: [], spots: [], scShips: [], beams: [], rounds: [], booms: [], impacts: [], casters: null }); // (deep in the trip: no system drawn, only your ship or cockpit)
      return renderer.render(ctx, o2);
    }
    if (sh.mode === 'hyper') {
      const k = Math.min(1, (sh.hyperT || 0) / JUMP_IN);
      if (k >= 1) return drawHyperspace(ctx, { tunnelColor: tunnelColor() }, session.t);
      renderer.render(ctx, opts);
      zoomBlur(ctx, ease(k));
      ctx.save(); ctx.globalAlpha = ease(Math.max(0, (k - 0.35) / 0.65)); drawHyperspace(ctx, { tunnelColor: tunnelColor() }, session.t); ctx.restore();
      return;
    }
    renderer.render(ctx, opts);
    const a = session.arrivedAt != null ? 1 - (now() - session.arrivedAt) / JUMP_OUT : 0;
    if (a > 0) {
      zoomBlur(ctx, ease(a));
      ctx.save(); ctx.globalAlpha = Math.max(0, a - 0.55) * 1.6; drawHyperspace(ctx, { tunnelColor: tunnelColor() }, session.t); ctx.restore(); // the tunnel's last of it
    }
  }

  /** A world point moved along its radial to the ground there (relief), for what the glass HUD marks: markPos puts a waypoint at the world's radius, the ground can be a kilometer under or over it. */
  function groundPointOf(body, p) {
    const n = v3.norm(v3.sub(p, body.c));
    return v3.add(body.c, v3.mul(n, body.R + relief(body, toBody(body, n))));
  }
  /** The Beetle as the landed prompts need it: { bay (the ship carries one), out, why (it cannot go out, or null), recall (the parked one can be called), text (where it is, for the idle hint) }. */
  function beetleState() {
    const bay = survey() || !!shipType().roverAt, r = session.rover;
    if (!bay) return null;
    return { bay, out: !!r, why: r ? null : deployWhy(profile) || roverBlocked(), recall: !!r && !recallWhy(session, W), text: r ? `BEETLE ${fmtDist(v3.len(v3.sub(W(r).p, W(session.ship).p)))}` : null };
  }
  function hudOpts(c, cam) {
    const sc = session.scene, cw = W(c).p;
    const o = { scene: sc, craft: c, cam, nose: W(c), t: session.t, craftWorld: cw, target: targetInfo(session.target), stick, prompts: [], blips: [], marks: [], comms: session.comms.slice(-6).map((m) => ({ ...m, age: session.t - m.t })) };
    // what's behind a world from here: its marks hidden, the target's brackets in the far side's color
    o.hidden = (p) => !!occluder(sc, cam.p, p);
    if (o.target && !o.target.behind && o.target.kind !== 'planet' && o.target.kind !== 'moon' && o.target.kind !== 'star' && o.hidden(o.target.p)) o.target = { ...o.target, behind: true };
    if (session.route && c.kind === 'ship') { const i = session.route.stops.findIndex((x) => x.id === (c.jumpTo && c.jumpTo.id)); o.route = { name: session.route.name, left: i >= 0 ? session.route.stops.length - i : session.route.stops.length }; }
    o.chase = session.views[c.kind] === 'chase' || session.views[c.kind] === 'free'; // (the camera behind the craft: what reads off the nose is laid out round it)
    o.nightVision = !!session.nv;
    o.probeLine = c.kind === 'ship' ? mapLine() : null;
    o.figures = renderer.figureLabels || []; // (the constellations' names, where the sky pass put them this frame)
    // the reticle: on the nose's line, far ahead; and a dot for each gun, where its line is at the target's distance
    // (a ship ahead within reach), or 500 m: so you see where each weapon, on its own hardpoint, will put its shot
    if (c.kind === 'ship' && (c.mode === 'normal' || c.mode === 'landed')) {
      const g = shipGuns(c), w = W(c), ti = targetInfo(session.target);
      let D = 0.5;
      if (ti && ti.kind === 'ship' && ti.p) { const d = v3.sub(ti.p, w.p), along = v3.dot(d, w.f), dl = v3.len(d); if (along > 0.08 && along < GUN_RANGE && along / dl > 0.92) D = along; }
      const lit = (slot) => { const f = fittedNow().find((q) => q.slot.id === slot.id); return !!f && f.item && hpTrigger(f.slot, f.item) !== '-'; }; // (a hardpoint on neither trigger in this group: its dot dimmed)
      o.gunDots = [];
      const dot = (m, kind, f = w.f, d = D) => { const q = SpaceRenderer.projectPicture(cam, v3.add(m, v3.mul(f, d))); if (q) o.gunDots.push({ x: q.x, y: q.y, kind }); };
      // each gun along its own line, as its mount has laid it: on the target (gimbal or turret), or blocked by the hull
      const aims = c === session.ship && session.aims ? session.aims : null;
      if (aims) for (const a of aims) dot(a.from, !lit(a.slot) ? 'dim' : !a.clear ? 'blocked' : a.on ? 'lock' : 'laser', a.dir, a.who && a.clear ? Math.max(0.08, v3.dot(v3.sub(W(a.who).p, a.from), a.dir)) : D);
      else (c.guns || []).forEach((q, i) => dot(g.lasers[i], !lit(q.slot) ? 'dim' : 'laser'));
      (c.miners || []).forEach((q, i) => dot(g.miners[i], lit(q.slot) ? 'mining' : 'dim'));
      // a kinetic weapon's lead: where to put the nose for the rounds to meet the target (a ship in reach)
      const kg = kinGuns(c)[0];
      if (kg && ti && ti.kind === 'ship' && ti.p) {
        const wp = WEAPONS[kg.item.kind], tf = session.fighters.find((f) => f.id === session.target);
        if (tf && v3.len(v3.sub(ti.p, w.p)) < wp.range * 1.3) o.lead = SpaceRenderer.projectPicture(cam, lead(w.p, ti.p, v3.sub(velOf(tf), velOf(c)), wp.speed));
      }
      o.mount = c.mount && c.mount !== 'fixed' ? (c.mount === 'turret' ? `TURRETS: ${TURRET_MODE_NAMES[session.turretMode || 'target'].toUpperCase()}` : 'GIMBALLED') : null;
      o.boresight = SpaceRenderer.projectPicture(cam, v3.add(w.p, v3.mul(w.f, 1e5)));
    }
    // the nose's line, far ahead, whatever the drive's doing (the reticle and what reads off the nose are drawn round it)
    if (!o.boresight && c.kind !== 'suit') o.boresight = SpaceRenderer.projectPicture(cam, v3.add(cw, v3.mul(W(c).f, 1e5)));
    // where the ship's course leads (its motion over the ground, or the station, or the star), when it's moving
    if (c.kind !== 'suit' && c.mode === 'normal' && c.v && v3.len(c.v) > 0.005) o.path = SpaceRenderer.projectPicture(cam, v3.add(cw, v3.mul(v3.norm(dirToWorld(sc, c.fr, c.v)), 1e5)));
    o.fireGroup = c.kind === 'ship' && fireGroups().length > 1 ? FG_LETTERS[session.fireGroup || 0] : null;
    o.hooks = c.kind === 'ship' ? (session.hooks || []).length : 0;
    if (c.kind === 'ship') {
      const K = kitFitted(), A = c.ammo || {};
      o.kit = [...[...new Set(kinGuns(c).map((g) => g.item.kind))].map((kd) => `${WEAPONS[kd].short} ${kinGuns(c).filter((g) => g.item.kind === kd).reduce((a, g) => a + ((c.mags || {})[g.slot.id] ?? 0), 0)}`), K.heatsink && `HS ${A.heatsink ?? 0}`, K.chaff && `CH ${A.chaff ?? 0}`, K.cells && `SC ${A.cells ?? 0}`, K.ecm && (c.ecmReady > session.t ? 'ECM ..' : 'ECM')].filter(Boolean).join('  ');
      // the fire groups, for the hardpoints' brackets: the primary trigger's group down the left, the other's down the right
      {
        const cap = Math.max(0, Math.min(1, c.cap ?? 1));
        // one bar for each hardpoint's weapon, led by the hardpoint's number: a laser's the capacitor, a kinetic gun's its own magazine, a mining laser's the capacitor too
        const bar = ({ slot, item }) => (item.cls === 'kinetic' ? { k: ((c.mags || {})[slot.id] ?? 0) / item.rounds, txt: `${slot.n} ${item.short} ${(c.mags || {})[slot.id] ?? 0}`, c: [255, 190, 110] } : item.cls === 'mining' ? { k: cap, txt: `${slot.n} MN`, c: [255, 190, 110] } : { k: cap, txt: `${slot.n}` });
        // the utilities on a trigger: each its rounds left (the ECM ready or charging)
        const kitBar = (k) => { const n = k === 'ecm' ? null : (A[k] ?? 0), full = k === 'ecm' ? 1 : Math.max(1, UTIL[k].ammo * (K[k] || 1)); return { k: k === 'ecm' ? (c.ecmReady > session.t ? 0.3 : 1) : n / full, txt: { heatsink: `HS ${n}`, chaff: `CH ${n}`, cells: `SC ${n}`, ecm: 'ECM' }[k], c: [150, 210, 255] }; };
        // (down each side, what's on that trigger in the group selected: its hardpoints, then utilities)
        const G = groupNow(), fit = fittedNow(), on = (t) => [...slotsOn(G, profile.shipId, fit, t).map(bar), ...FG_KIT.filter((k) => G[k] === t && K[k]).map(kitBar)];
        o.hpGroups = [on('P'), on('S')];
      }
      o.sink = c.sinkUntil > session.t; o.silent = !!c.silent; o.chaff = c.chaffUntil > session.t; o.cell = c.cellUntil > session.t; o.hardpoints = c.mode !== 'normal' ? null : session.hardpoints ? (session.hpK >= 1 ? 'DEPLOYED' : 'DEPLOYING') : session.hpK > 0 ? 'RETRACTING' : null;
    }
    if (profile.plan) { const st = planState(profile, planClock()); if (st.state === 'overdue') { o.debt = 'PLAN OVERDUE: RECOVERY AGENTS'; o.debtLate = true; } else if (st.left < 3 * PLAN_DAY) o.debt = `PLAN DUE IN ${Math.ceil(st.left / PLAN_DAY)}D: ${st.owed.toLocaleString('en-US')} CR`; }
    o.mapping = session.mapping && c.kind === 'ship' ? `MAPPING ${session.mapping.name.toUpperCase()} ${Math.round((session.mapping.t / 9) * 100)}%` : null;
    o.siteName = session.site ? session.site.name : session.ringIn ? (session.ringIn.nameAt ? session.ringIn.nameAt(session.ringRr) : session.ringIn.name) : null; // (in real rings, Sol's, the band you're in)
    if (session.zone && session.fights && session.fights[session.zone.id]) {
      const z = session.zone, F = session.fights[z.id], first = (n) => n.split(' ')[0].toUpperCase();
      o.siteName = F.over ? `${first(z[F.over])} WON` : `${first(z.a)} ${CZ[z.intensity].lose - F.lost.a} : ${CZ[z.intensity].lose - F.lost.b} ${first(z.b)}${session.czSide ? ` · YOU: ${first(z[session.czSide])}` : ' · NO SIDE'}`;
    }
    if (c.kind === 'rover') { o.holo = holoOf(`own:rover:${beetleKit(c.roverKit)}`, beetleMesh(roofOf(c.roverUtility), beetleKit(c.roverKit))); o.roverLine = roverStatus(c, roverLift(c)); o.roverKitLine = beetleLine(c); } // (the rover's dashboard has its hologram too)
    if (c.kind === 'ship') { const T = typeOf(c.type), M = T.mesh === 'ship' ? shipModel() : null; o.holo = T.mesh === 'ship' ? holoOf('own:ship', M && M.tris.filter((q) => q.kind !== 'gear').map((q) => ({ kind: 'ext', pts: [q.a, q.b, q.c] }))) : holoOf(`own:${T.mesh}`, shipTypeMesh(T.mesh)); }
    if (o.target && o.target.p && (c.kind === 'ship' || c.kind === 'rover')) o.target.view = targetView(session.target, o.target, W(c)); // (the rover's dashboard shows it as the ship's does)
    o.freeLook = !!(session.look && session.look.on); o.altFlight = !!session.altFlight && c.kind !== 'rover'; o.radarK = session.radarK || 1;
    // the fuel the ship's burning (t an hour): gravity drive drinks it, the thrusters don't (craft.js FUEL_SC; the jumps take theirs at once)
    if (c.kind === 'ship') o.fuelUse = c.mode === 'gravity' ? FUEL_SC * ((c.spec && c.spec.fuelK) ?? 1) * 3600 * typeOf(c.type).tank : 0;
    // the docked menu's room in the middle, for the comms to keep left of
    o.dockBox = c === session.ship && !panel && dock.a > 0.02 ? dockRect(UI.UW, UI.UH, dockState().filter((q) => !q.tile).length) : null;
    if ((c.kind === 'ship' || c.kind === 'rover') && !c.pips) c.pips = [4, 4, 4];
    if (c.kind === 'rover') o.roverJet = { jet: c.jet ?? 1, on: !!c.jetOn, assistOn: c.assist === true, recall: session.recall ? Math.ceil(session.recall.t) : null };
    // a target round the far side of a world: marked as such
    if (o.target && o.target.p) { const occ = occluder(sc, cam.p, o.target.p, session.target); if (occ) o.target = { ...o.target, behind: occ.name }; }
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
      if (session.padOf !== c) { session.padOf = c; session.padMorph = 0; session.padLast = null; }
      const pv = c.kind === 'ship' && c.mode !== 'gravity' ? padView(sc, c) : null, dt = Math.max(0, Math.min(0.1, session.t - (session.padT ?? session.t)));
      session.padT = session.t;
      session.padMorph = clamp01((session.padMorph || 0) + (pv ? dt : -dt) * 2.5);
      if (pv) session.padLast = pv;
      // (fading out, off the pad, it's no longer down on it)
      if (session.padMorph > 0 && (pv || session.padLast)) { o.padView = pv || { ...session.padLast, docked: false }; o.padMorph = session.padMorph; }
      else session.padLast = null;
    }
    for (const n of session.traffic) o.blips.push({ p: n.p, kind: 'ship', f: n.f });
    // for the radar in gravitational cruise (and a world close by in normal space): the star, the worlds, the station, the ships in gravitational cruise
    o.bodies = sc.bodies.map((b) => ({ p: b.c, R: b.R, kind: b.kind === 'star' ? 'star' : b.kind === 'moon' ? 'moon' : 'planet' }));
    for (const s2 of stationsOf(sc)) o.bodies.push({ p: s2.c, R: 1, kind: 'station' });
    o.scBlips = (session.scShips || []).map((n) => ({ p: n.p, kind: 'ship', f: n.dir }));
    o.lockKm = TARGET_KM;
    for (const f of session.fighters) { const w = W(f); o.blips.push({ p: w.p, kind: 'ship', f: w.f, hostile: hostileTo(f) }); }
    // what's drifting to be scooped: wreck materials and cargo, and a salvage mission's canister
    for (const l of session.loot) o.blips.push({ p: toWorld(sc, l.fr, l.p), kind: 'object' });
    for (const m of missionsHere()) if (m.kind === 'salvage' && m.stage === 'go') { const gp = goalPoint(sc, m); if (gp) o.blips.push({ p: gp, kind: 'object' }); }
    for (const m of missionsHere()) if (m.kind === 'derelict' && m.stage === 'go') { const gp = goalPoint(sc, m); if (gp) o.blips.push({ p: gp, kind: 'object' }); }
    // the DSCF Charon, a contact whose beacon pulses (a ring that spreads and fades once a cycle)
    for (const q of session.pois || []) if (q.kind === 'relic') o.blips.push({ p: q.p, kind: 'object', ping: pingLevel(q.relic, session.t), pingAt: pingSpread(q.relic, session.t) });
    // the rocks about you (a ring's, a belt's), for the radar, to its scale
    o.rocks = session.rocks ? session.rocks.list : null;
    o.hit = c.kind === 'ship' && session.t - (c.lastHit ?? -99) < 0.15 ? (c.shield > 0 ? 'shield' : 'hull') : null;
    o.shieldHits = c.kind === 'ship' ? (c.hits || []).map((h) => ({ age: sc.t - h.t, dir: h.dir, shield: h.shield })).filter((h) => h.age >= 0 && h.age < 1.6) : null;
    o.wanted = wantedHere();
    if (session.ap) o.ap = session.ap;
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
        if (!session.ringIn) o.horizon = { up: v3.norm(v3.sub(cw, g.body.c)), body: g.body }; // in a ring, the world's horizon is only clutter
        // (the gauge reads what's below you: from the ground under you to your gear, so it reads 0 as you touch down)
        const gu = groundUnder(sc, cw);
        if (c.kind !== 'rover') o.gauge = { ...g, shown: gu && gu.body === g.body ? gu.alt - (c.spec.clear || 0) : g.alt };
      }
    }
    // where you are over a world (src/flight/geo.js): under the compass, from orbital range down; not in deep space, not in the tunnel, not inside a station
    if (c.mode !== 'hyper' && c.fr.kind !== 'station' && !session.inside && !(c.kind !== 'rover' && c.kind !== 'suit' && st && v3.len(v3.sub(cw, st.c)) < 20)) o.coords = coordsAt(sc, cw);
    // gliding: the glide's own instruments (craft.js glideInfo): its band on the pitch ladder, its end on the altitude
    // gauge (in the gauge's own terms: over the ground, or over a giant's 1-bar level), the target and the height
    if (c.kind === 'ship' && c.mode === 'glide') {
      o.glide = glideInfo(sc, c);
      if (o.glide && !o.glide.site && o.horizon) o.horizon.glide = o.glide; // (a site glide has no band or ground)
      if (o.glide && !o.glide.site && o.gauge) o.gauge.glideEnd = o.glide.endAlt;
    }
    // the waypoint (src/flight/waypoint.js): near its world the tag reads the way over the ground and the bearing; the compass tape gets a tick; the others in the system show as marks on the ground
    {
      const a = activeWp(), nearW = (b) => c.mode !== 'hyper' && c.fr.kind !== 'station' && !session.inside && v3.len(v3.sub(cw, b.c)) < b.R * COORD_NEAR_R;
      if (a && nearW(a.body) && c.mode !== 'gravity') {
        const sf = surfaceTo(sc, a.m, cw), up = v3.norm(v3.sub(cw, a.body.c)), pm = markPos(sc, a.m);
        if (sf && pm) {
          const bearing = headingTo(a.body.axis, up, cw, pm) ?? sf.bearing;
          o.wp = { id: a.m.id, name: a.m.name, p: groundPointOf(a.body, pm), d: sf.d, bearing, text: markText(a.m, 3), arrived: session.wpHit === a.m.id };
          if (o.target && o.target.wp && o.target.wp.id === a.m.id) o.target = { ...o.target, surf: { d: sf.d, bearing } };
          if (sf.d < BEACON_RANGE_KM) o.blips.push({ p: pm, kind: 'object' });
        }
      }
      for (const m of marksOn(wpMarks(), session.systemId)) {
        if (m.id === session.target) continue;
        const b = sc.byId[m.body], pm = b && nearW(b) ? markPos(sc, m) : null;
        if (pm) o.marks.push({ p: pm, label: m.name });
      }
    }
    if (session.interdict && !session.interdict.drop) o.interdict = session.interdict;
    for (const kind of ['ship', 'skiff', 'rover']) { const x = session[kind]; if (x && x !== c) { const w = W(x); o.blips.push({ p: w.p, kind: 'ship', f: w.f, own: true }); } }
    for (const sp of aerostatsOf(sc)) { if (c.kind !== 'suit' && session.target !== `spire:${sp.id}`) { const w = spireWorld(sc, sp); if (v3.len(v3.sub(w.p, cw)) < 20000) o.marks.push({ p: w.p, label: sp.name }); } } // (as the target, its own brackets say it) // (the aerostat, marked from anywhere near its world)
    for (const m of missionsHere()) { if (`mission:${m.id}` === session.target) continue; const ns = nextStep(sc, m, portPoint); if (ns && ns.p) o.marks.push({ p: ns.p, label: ns.name }); }
    // each prompt names the key, or with a controller connected the button (as it's bound now)
    const K = (key, id) => promptOf(id, key);
    if (c.kind === 'ship') {
      // (on a port's pad the docked menu has the services, launch and the rest: the launch key's prompt only while it's away)
      const dockUp = c === session.ship && session.at && (dock.a > 0.02 || dockWanted());
      if (c.mode === 'docked' && !dockUp) o.prompts.push(`${K('SHIFT+L', 'ship.launch')} LAUNCH${profile.dockComputer !== false ? ' (THE COMPUTER FLIES YOU OUT)' : ''}`);
      if (session.ap) o.prompts.push(`${K('Y', 'ship.dock')} OR TAKE THE STICK: FLY IT YOURSELF`);
      else if (c.dock && c.mode === 'normal' && c.apOff && profile.dockComputer !== false) o.prompts.push(`${K('Y', 'ship.dockpc')} DOCKING COMPUTER: TAKE ME IN`);
      else if (c.dock && c.mode === 'normal') o.prompts.push(`${K('Y', 'ship.dockpc')} DOCKING COMPUTER: ${profile.dockComputer !== false ? 'ON (WITHIN 8 KM)' : 'OFF'}`);
      { const ql = queueLine(c), left = clearanceLeft(sc, c); if (ql) o.prompts.push(`${ql}: HOLD OUTSIDE THE SLOT`); else if (left != null && left < 180) o.prompts.push(`CLEARANCE FOR PAD ${c.dock} LAPSES IN ${Math.ceil(left)} S`); }
      if (c.mode === 'normal' && !session.ap && !c.dock && !c.queue && !c.dockBase && ((st && v3.len(v3.sub(cw, st.c)) < 8) || c.fr.kind === 'station' || near)) o.prompts.push(`${K('B', 'ship.dock')} REQUEST DOCKING`);
      let lined = false;
      if (c.jcharge != null) o.prompts.push(`${K('J', 'ship.drive')} CANCEL THE JUMP`);
      else if (session.jump && c === session.ship) { const J = session.jump; o.prompts.push(J.phase === 'waiting' ? `CHARTING ${String(J.toName).toUpperCase()}` : `TO ${String(J.toName).toUpperCase()}: ${Math.round(J.u * 100)}%`); if (!abortWhy(session)) o.prompts.push(`${K('J', 'ship.drive')} ABORT THE JUMP`); } // (Continuum's trip: where to, how far, and the abort while it can be)
      else if (c.jumpTo && (c.mode === 'normal' || c.mode === 'gravity')) {
        const jc = jumpCheck(sc, c), nm = c.jumpTo.name.toUpperCase();
        lined = !jc || (jc.off <= JUMP_ALIGN && !jc.block);
        if (lined) o.prompts.push(session.rover && (session.jumpAsk || 0) > now() ? `${K('J', 'ship.drive')} AGAIN: JUMP TO ${nm}, LEAVING THE BEETLE BEHIND` : `${K('J', 'ship.drive')} JUMP TO ${nm}`);
        else if (jc.off > JUMP_ALIGN) o.prompts.push(`FACE ${nm} TO JUMP: ${Math.round((jc.off * 180) / Math.PI)} DEG OFF`);
        else o.prompts.push(`${jc.block.name.toUpperCase()} IN THE WAY: FLY ROUND IT`);
      }
      // the jump marker: where the star is, and whether the way to it is clear
      if (c.jumpTo && c.mode !== 'hyper') { const jc = jumpCheck(sc, c); if (jc) o.jump = { dir: jc.dir, aligned: jc.off <= JUMP_ALIGN, block: jc.block && jc.block.name, name: c.jumpTo.name }; }
      const ceil = scCeiling(sc, cw), scKey = lined ? K('SHIFT+J', 'ship.gravity') : K('J', 'ship.drive'); // lined up with a jump, the combination jumps: gravity drive is its own key then
      if (c.mode === 'normal' && !(st && v3.len(v3.sub(cw, st.c)) < 5) && c.fr.kind !== 'station') o.prompts.push(...(ceil.below && feedback.approach(o, c, sc) || [ceil.below ? `CLIMB ABOVE ${fmtDist(ceil.min)} FOR GRAVITY DRIVE` : c.gear ? `${K('L', 'ship.gear')} GEAR UP, THEN ${scKey} GRAVITY DRIVE` : `${scKey} GRAVITY DRIVE`]));
      if (c.mode === 'gravity') o.prompts.push(`${scKey} DISENGAGE GRAVITY DRIVES`);
      if (c.mode === 'glide') o.prompts.push(c.glide && c.glide.site ? 'GLIDE: PITCH AND YAW STEER, OR PICK ANOTHER TARGET' : 'GLIDE: PITCH AND YAW STEER');
      // something to scoop near: the cargo scoop
      if (c.mode === 'normal' && !c.hatch && session.loot.some((l) => v3.len(v3.sub(toWorld(sc, l.fr, l.p), cw)) < 1.5)) o.prompts.push(`${K('HOME', 'ship.hatch')} DEPLOY THE CARGO SCOOP`);
      if (c.mode === 'landed' && !dockUp) {
        // (landed: the Beetle's prompt first, deploy it or recall it; then lift off)
        const dp = feedback.deploy(c, beetleState());
        if (dp) o.prompts.push(dp);
        o.prompts.push(`${K('SHIFT+L', 'ship.launch')} LIFT OFF`);
      }
      // an aerostat near: request docking for a pad (and, down on one uncleared, for the boarding tube)
      { const sp = aerostatNear(sc, c, 8); if (sp && !(c.dockSpire && c.spireId === sp.id) && (c.mode === 'normal' || c.mode === 'landed')) o.prompts.push(`${K('B', 'ship.dock')} REQUEST DOCKING`); }
    } else {
      const h = nearHome(c);
      o.home = { p: c.kind === 'skiff' ? bayPoint() : c.kind === 'suit' ? hatchPoint() : liftPoint(), label: c.kind === 'suit' ? 'HATCH' : 'SHIP' };
      if (c.kind === 'suit' && h.ok && !c.inRover) o.prompts.push(`${K('E', 'suit.aboard')} BACK ABOARD`);
      if (c.kind === 'suit') o.prompts.push(...roverWalk.prompts(K('E', 'suit.aboard').replace(/ $/, '')));
      if (c.kind === 'rover' && roverWalk.available() && Math.abs(c.speedRover || 0) < 0.0004) o.prompts.push(`${K('X', 'rover.leave')} LEAVE THE SEAT`);
      if (h.ok && c.kind !== 'suit') o.prompts.push(c.kind === 'skiff' ? `${K('B', 'ship.dock')} DOCK WITH THE SHIP` : `${K('B', 'rover.stow')} STOW THE ROVER`);
      if (c.kind === 'rover' && roverLift(c).canSwap) o.prompts.push(`${K('M', 'rover.utility')} SWAP ROOF KIT`);
      if (c.kind === 'skiff' && c.mode === 'landed' && !c.launch) o.prompts.push(`${K('SHIFT+L', 'ship.launch')} LIFT OFF`);
    }
    if (hudStyle() !== 'classic' && c.kind === 'ship') {
      // the new HUD styles' items, from what the game has: the mission list, the hold, the modules' health, the drive's cooldown (nothing else is made up)
      const m0 = missionsHere().slice().sort((a, b) => a.deadline - b.deadline)[0];
      if (m0) { const ns = nextStep(sc, m0, portPoint); o.mission = { title: String(m0.title || m0.kind).toUpperCase(), where: ns ? String(ns.name).toUpperCase() : '', left: m0.ready ? 'READY: HAND IT IN' : `${Math.max(0, Math.round((m0.deadline - sc.mt) / 60))} MIN LEFT`, col: m0.kind === 'cz' || m0.kind === 'bounty' ? [255, 110, 90] : m0.kind === 'survey' || m0.kind === 'sample' || m0.kind === 'airsample' ? [140, 190, 255] : [240, 200, 120] }; }
      o.cargo = { used: (profile.cargo || []).length, cap: cargoMax() };
      const SHORT = { plant: 'PLANT', thrusters: 'THRUST', warp: 'WARP', shield: 'SHLD', sensors: 'SENS', life: 'LIFE' }, mods = shipModules(profile, c, shipType());
      o.modules = ['plant', 'thrusters', 'warp', 'shield', 'sensors', 'life'].map((id) => mods.find((x) => x.id === id)).filter(Boolean).map((x) => ({ n: SHORT[x.id], k: x.on ? x.health : 0 }));
      if (c.warpCool > sc.t) o.warp = { cool: c.warpCool - sc.t };
    }
    if (globalThis.__hudProbe) globalThis.__hudProbe.o = o; // (tools/hud-styles-shots.mjs --measure: the last options, to time the styles' drawing on)
    if (toast && now() < toast.until) o.toast = toast.text;
    if (now() < helpUntil) o.help = helpFor(c.kind, pad.connected ? [] : ['P PAUSE']); // from the bindings as they are
    feedback.decorate(o, c, { t: session.t, scene: sc, paused: !!panel && !['nav', 'ship', 'comms', 'role'].includes(panel.kind), panelOpen: !!panel, beetle: c.kind === 'ship' && c.mode === 'landed' ? beetleState() : null, beetleParked: !!session.rover && flying !== 'rover', hasTarget: !!session.target, approachText: c.kind === 'ship' && o.horizon && c.mode === 'normal' ? (feedback.approach(o, c, sc) || [])[0] : null, nearLift: c.kind === 'rover' && nearHome(c).ok }); // (the mode chip, banner, cue, ground check and idle hint: src/flight/landing-feedback.js)
    return o;
  }

  // ───────── the panels ─────────
  // ───────── the crew: who's signed on, who's aboard, what they do and take ─────────
  const crewAboard = () => aboard(profile, shipType().id);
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
    const sc = session && session.scene;
    const port = sc && (sc.station && session.at === sc.station.id ? sc.station.id : spireDocked() ? portAt() : null);
    if (!port) return [];
    const mine = new Set((profile.crew || []).map((c) => c.id));
    return crewBoard(session.seed, port, sc.mt).filter((c) => !mine.has(c.id));
  }
  /** The crew lounge's rows: yours first (aboard or waiting on the survey ship), then those for hire. */
  function crewRows() {
    const berths = BERTHS[shipType().id] ?? 0;
    const rows = (profile.crew || []).map((r, i) => ({ key: `mine:${r.id}`, kind: 'mine', rec: r, text: `${r.species ? `${r.species}. ` : ''}${CREW_ROLES[r.role].text}`, label: `Crew: ${r.name}, ${r.roleName.toLowerCase()}`, right: i < berths ? 'aboard' : 'waiting', col: [150, 240, 190] }));
    for (const c of crewHere()) rows.push({ key: `hire:${c.id}`, kind: 'hire', rec: c, text: `${c.species ? `${c.species}. ` : ''}${CREW_ROLES[c.role].text}`, label: `For hire: ${c.name}, ${c.roleName.toLowerCase()}`, right: `${c.skillName} ${c.fee.toLocaleString('en-US')} cr`, col: profile.credits >= c.fee ? [225, 235, 230] : [110, 150, 130] });
    return rows;
  }
  /** The crew changed: the guns as they're laid now, and the crew where they stand (aboard, in the lounge). */
  function crewChanged() {
    if (session) applyShip(session.ship);
    placeCrew();
  }
  /** Your crew where they work aboard: the survey ship's (bridge, fire control, engineering), or the Courser's cabin; and the day's crew in the lounge. */
  function placeCrew() {
    const spots = { navigator: ['bridge', -25.6, 2.6, 9.6], gunner: ['firecontrol', -3.3, -11.6, 0], engineer: ['engineering', -27.8, 2.8, 0] };
    const said = { engineer: ['The plates are holding. I\'ll keep at them.', 'Hull\'s my job. Flying\'s yours.'], gunner: ['Guns are laid and ready.', 'Find me something to shoot at.'], navigator: ['The scanner\'s tuned. Signals come in clean.', 'Plotted us a little short on every jump. You\'re welcome.'] };
    const npc = (c, room, x, y, z) => ({ role: 'crew', crewId: c.id, room, at: [x, y, z], facing: 1, name: c.name, sub: `Your ${c.roleName.toLowerCase()} · ${c.skillName}${c.species ? ` · ${c.species}` : ''}`, info: '', lines: c.person || c.alien ? said[c.role].map((l, k) => say((c.person || c.alien).dialect, l, (c.person || c.alien).seed, k)) : said[c.role], look: c.look, alien: c.alien || null, person: c.person || c.alien || null });
    const all = profile.crew || [];
    // aboard the survey ship: those of them it carries (all of them, flying it; otherwise the ones waiting there)
    const onSurvey = survey() ? all.slice(0, BERTHS.survey) : all.slice(BERTHS[shipType().id] ?? 0);
    walk.world.npcs = onSurvey.map((c) => { const [room, x, y, z] = spots[c.role]; return walk.world.rooms[room] ? npc(c, room, x, y, z) : null; }).filter(Boolean);
    // and in the xeno containment's first enclosure, the survey's standing contract: an Ossuar, in stasis
    const sp = specimen();
    if (sp) walk.world.npcs.push(sp);
    // in a shipyard ship's own rooms: its berth (the Courser's cabin)
    if (inInterior()) walk.here.world.npcs = crewAboard().map((c, i) => npc(c, 'cx_cabin', 2.2 + i * 1.4, 3.2, 0));
    // the station's lounge: who's looking for a berth today
    if (walk.place.startsWith('concourse') && session && session.scene.station) walk.here.world.npcs = concourseLayout(session.scene.station, session.seed, { crew: crewHere() }).npcs;
    if (walk.place.startsWith('promenade') && session && spireDocked()) walk.here.world.npcs = promenadeLayout(spireOf(session.scene), session.seed, { crew: crewHere() }).npcs;
    if (walk.place.startsWith('moonpool') && session && oceanHere()) walk.here.world.npcs = moonpoolLayout(oceanHere(), session.seed, { crew: crewHere() }).npcs;
    if (walk.place.startsWith('keel') && session && spireDocked()) { const sp = aerostatById(session.scene, session.ship.spireId); if (sp) walk.here.world.npcs = keelLayout(sp, session.seed, { crew: crewHere() }).npcs; }
  }

  /** The specimen the survey ship carries in its xeno containment: an Ossuar drone, cold and asleep, facing out of its enclosure. */
  function specimen() {
    const xr = walk.world.rooms.xeno;
    if (!xr) return null;
    const ind = alienOf(strHash(`${(session && session.seed) || 1}:specimen`), { species: 'ossuar', role: 'drone' }), d = describePerson(ind);
    const a = roomPoint(xr, 0.95, 0.8), b = roomPoint(xr, 0.95, 1.8);
    return {
      role: 'specimen', room: 'xeno', at: a, yaw: Math.atan2(b[1] - a[1], b[0] - a[0]), name: `${ind.name}, in stasis`, sub: `${d.sub} · drone`,
      info: 'Kept cold and asleep. A buyer wants it alive.', lines: [], look: lookOfPerson(ind), alien: ind, person: ind,
    };
  }

  // ───────── the shipyard: ships to buy, and yours stored here ─────────
  const portHere = () => ({ system: session.systemId, port: session.at, name: portName(session.at) });
  /** The shipyard's rows: your payment plan (if you have one), the ships for sale outright and on a plan, then yours stored at this port. */
  function yardRows() {
    const rows = [];
    if (profile.plan) {
      const st = planState(profile, planClock()), days = Math.max(0, st.left / PLAN_DAY);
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
    const t = wallNow(), here = portHere();
    for (const s of settleTransfers(profile, t)) if (s.at.system === here.system && s.at.port === here.port) note(`The ${shipName(s)} has come in: stored here`);
    const lyTo = (sys) => (sys === session.systemId ? 0 : v3.len(v3.sub(sysPos(sys), sysPos(session.systemId))));
    const rows = [];
    for (const r of fleetOf(profile)) {
      const type = typeOf(r.type), base = { key: `fleet:${r.id}`, rec: r, type };
      if (r.id === profile.shipId) { rows.push({ ...base, kind: 'flown', label: `${shipName(r)} (flying)`, right: 'here', col: [150, 240, 190] }); continue; }
      const at = r.at || here, ly = lyTo(at.system), sysN = systemName(session.seed, at.system);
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
    const old = session.ship, c = makeCraft('ship', [0, 0, 0]);
    c.type = activeShip(profile).type;
    applyShip(c);
    // on the pad the old ship had, if the new one fits it; else on one it does
    placeOnPad(session.scene, c, old.dock || 1, { down: true });
    if (!fitsOwnPad(c)) placeOnPad(session.scene, c, (padFor(session.scene, c, padsTaken(session.scene)) || PADS[0]).n, { down: true });
    Object.assign(c, { fuel: profile.fuel, hull: profile.hull, shield: 1, cap: 1, lastHit: -99, pips: [4, 4, 4] });
    session.ship = c; session.route = null; session.views.ship = 'bridge';
    session.at = portAt();
    placeCrew();
    sound.play('clamp');
    save();
  }
  /** This port's market today, less what you've bought of its stock. */
  function marketHere() {
    const sc = session.scene, day = Math.floor(sc.mt / 86400), key = `${session.at}:${day}`;
    const P = systemProfile(session.seed, session.systemId, data.space);
    session.bought = session.bought && session.bought.key === key ? session.bought : { key, n: {} };
    return marketAt(session.at, economiesOf(P), sc.mt, session.bought.n);
  }
  /** What the outfitting menu lists from: the ship's hardpoints, what this port has on the shelf, its utility mounts. */
  const outfitCtx = () => {
    const at = session.at ? portHere() : null, t = wallNow();
    if (at) { adoptUnplaced(profile, at); settleModules(profile, t); } // (modules of an older save with no port yet: here; those sent for that have come in)
    const lyTo = (sys) => (sys === session.systemId ? 0 : v3.len(v3.sub(sysPos(sys), sysPos(session.systemId))));
    // where the sale is: this system's economies, state and security, this port's kind and type, what its outfitter stocks (resale.js)
    const pkey = `${session.systemId}|${session.at}`;
    const place = !at ? null : session.resale && session.resale.key === pkey ? session.resale.place : (session.resale = { key: pkey, place: resalePlace({ profile: systemProfile(session.seed, session.systemId, data.space), portId: session.at, stn: stationById(session.scene, session.at) || (session.scene.bases || []).find((b) => b.id === session.at) || null, stock: stockAt(session.at) }) }).place;
    return { profile, slots: slotsFor(shipType()), stock: stockAt(session.at), place, mounts: shipType().utility, at, now: t, lyTo, sysName: (sys) => systemName(session.seed, sys), transferSecs: transferTime };
  };
  /** The level the outfitting menu's at (its rows and its title), for the panel to draw. */
  const outfitView = (nav, ctx) => levelOf(ctx, nav.path[nav.path.length - 1]);
  /** A row of the outfitting menu done: what it did to the record and the ship, and where that leaves the menu. */
  function outfitAct(act, ctx) {
    if (act.type === 'foot') { note(buyFoot(profile, act.row)); save(); return; }
    if (act.type === 'personal') { note(buyParley(profile)); save(); return; }
    // (the rounds left in the magazines are kept across the change: fitted weapons start full, the rest as they were)
    if (session.ship.mags) (profile.outfit || (profile.outfit = {})).mags = { ...session.ship.mags };
    const msg = outfitDo(act, ctx), done = /^(Fitted|Sold|Moved|Stored|Transfer)/.test(msg || '');
    note(msg);
    if (done && /^Fitted/.test(msg || '')) feedback.push({ kind: 'moduleFitted', text: msg });
    if (done) { sound.play('beep', { k: 0.5 }); if (act.type === 'fit' || /^u(buy|fit|unfit|sell)$/.test(act.type) || act.type === 'ufit') session.ship.ammo = null; }
    applyShip(session.ship); save();
    if (done && act.up) { const a = afterAct(panel.out, act, panel.sel); panel.out = a.nav; panel.sel = a.sel; }
    else { const n = outfitView(panel.out, ctx).rows.length; panel.sel = Math.min(panel.sel, n - 1); }
  }
  function services() {
    const sc = session.scene, port = portList().find((p) => p.id === session.at);
    const atStation = sc.station && session.at === sc.station.id;
    const carto = unsold(profile, bodyType).map((u) => ({ ...u, name: systemName(session.seed, u.sys) }));
    if (panel && panel.kind === 'services' && TABS[panel.tab] === 'OUTFIT' && panel.focus === 'menu') panel.out = newNav(); // (the menu's folders start at the top each time)
    const outCtx = outfitCtx(), outNav = (panel && panel.out) || newNav();
    return { utilMounts: shipType().utility, outfit: { ...outfitView(outNav, outCtx), nav: outNav, ctx: outCtx }, carto: atStation ? carto : null, market: marketHere(), held: holdCounts(), rover: { empty: !!deployWhy(profile), out: !!session.rover, price: BEETLE_PRICE }, yard: atStation ? (() => { const rows = yardRows(); return { rows, flying: shipName(activeShip(profile)), plan: profile.plan, mt: planClock(), preview: panel && TABS[panel.tab] === 'SHIPYARD' ? yardPreview((rows[Math.min(rows.length - 1, panel.sel || 0)] || {}).type) : null }; })() : null,
      fleet: atStation ? (() => { const rows = fleetRows(); return { rows, preview: panel && TABS[panel.tab] === 'YOUR SHIPS' ? yardPreview((rows[Math.min(rows.length - 1, panel.sel || 0)] || {}).type) : null }; })() : null, crew: atStation ? { rows: crewRows(), berths: BERTHS[shipType().id] ?? 0, mine: (profile.crew || []).length, max: MAX_CREW, share: (profile.crew || []).reduce((a, c) => a + c.share, 0) } : null, fuelK: fuelPriceK(shipType()), repairK: repairPriceK(shipType()), cargoMax: cargoMax(), port, board: board(sc, port, sc.mt, missionCtx()), active: profile.missions, ready: profile.missions.filter((m) => m.ready && m.ready === session.at), profile, raceDifficulty: controls.raceDifficulty || 'normal', mt: sc.mt, system: session.systemId, note: panel && panel.note && now() < panel.noteUntil ? panel.note : null, handed: panel && panel.handed && now() - panel.handed.at < 8 ? panel.handed : null };
  }
  /** A world or port in another system, for its map (from the galaxy map). */
  /** A belt's or a companion star's lines (they're not worlds), or null. */
  function describeOther(it) {
    if (it.kind === 'signal') {
      // a signal source (the DSCF Charon): what it is called is what you know of it
      const r = it.relic, known = relicKnown(profile, (panel && panel.sysId) || session.systemId, r.id), au = Math.hypot(r.p[0], r.p[1], r.p[2]) / 149597870.7;
      return [relicLabel(r, known), 'signal source, at rest', `${au.toFixed(2)} AU from the Sun`, known ? 'a dark derelict, a faint beacon repeating' : 'close in to make it out', 'no docking'];
    }
    if (it.kind === 'belt') { const au = it.belt.a / 499; return [it.name, it.belt.shape === 'group' ? 'small bodies' : it.belt.shape === 'shell' ? 'a shell of icy bodies' : it.belt.authored === 'sol' && it.belt.ice && it.belt.shape !== 'trojan' ? 'a belt of icy bodies' : 'asteroid belt', `${au < 100 ? au.toFixed(2) : Math.round(au).toLocaleString('en-US')} AU from the star`, it.belt.ice ? 'ice and rock' : 'rock and metal: good mining', 'no landing: rubble', ...(it.belt.about ? [it.belt.about] : [])]; }
    if (it.kind === 'companion') return [it.name, `${it.comp.cls} class companion star`, `${Math.round(it.comp.sepAU).toLocaleString('en-US')} AU out`, 'too far to fly to: a bright star in the sky'];
    return null;
  }
  function describeIn(sc, it) {
    const o = describeOther(it);
    if (o) return o;
    if (it.port || it.kind === 'aerostat') return [it.name, it.kind === 'aerostat' ? 'aerostat' : it.base ? 'settlement' : 'station', `in ${sc.sys.name}`];
    const b = it.b, sim = b.b || {};
    const lines = [b.name, b.kind === 'star' ? `${sim.cls || ''} star` : `${String(b.type).replace(/_/g, ' ')}${sim.classLabel ? ` · ${sim.classLabel}` : b.kind === 'moon' ? ' moon' : ''}`, `radius ${Math.round(b.R).toLocaleString('en-US')} km`];
    if (b.kind !== 'star') { lines.push(`gravity ${(b.g / 9.81).toFixed(2)} g`); if (b.atmosphere) lines.push(`${b.atmosphere} atmosphere`); if (b.rings) lines.push('rings'); lines.push(solid(b) ? 'can land' : 'no ground: a giant'); }
    return lines;
  }
  function describe(it) {
    const o = describeOther(it);
    if (o) return o;
    const sc = session.scene, here = W(session[flying] || session.ship).p;
    if (it.kind === 'aerostat') {
      const sp = aerostatById(sc, String(it.id).slice(6)), ti = targetInfo(it.id);
      return [it.name, sp ? kindOf(sp).label : 'aerostat', `over the clouds of ${sp ? sp.body.name : 'its world'}`, sp ? `${sp.altKm} km over the cloud tops` : '', sp ? `${sp.pads.length} pads; request docking within 8 km` : '', ti ? fmtDist(v3.len(v3.sub(ti.p, here))) : ''];
    }
    if (it.port) {
      const pt = portList().find((p) => p.id === (it.base ? it.id : (stationById(sc, it.id) || sc.station).id));
      const work = board(sc, pt, sc.mt, missionCtx()).length;
      return [it.name, it.base ? 'settlement' : 'station', `${factionName(pt.faction)}`, pt.label, `${work} jobs on the board`, fmtDist(v3.len(v3.sub(portPoint(pt.id), here)))];
    }
    const b = it.b, sim = b.b || {};
    const lines = [b.name, b.kind === 'star' ? `${sim.cls || ''} star` : `${String(b.type).replace(/_/g, ' ')}${sim.classLabel ? ` · ${sim.classLabel}` : b.kind === 'moon' ? ' moon' : ''}`];
    lines.push(`radius ${Math.round(b.R).toLocaleString('en-US')} km`);
    if (b.kind !== 'star') {
      lines.push(`gravity ${(b.g / 9.81).toFixed(2)} g`);
      if (b.atmosphere) lines.push(`${b.atmosphere} atmosphere`);
      if (b.rings) lines.push('rings');
      lines.push(solid(b) ? 'can land' : 'no ground: a giant');
      const moons = sc.bodies.filter((m) => m.b && m.b.parent === b.id).length;
      if (moons) lines.push(`${moons} moon${moons > 1 ? 's' : ''}`);
      for (const st of stationsOf(sc)) if (st.host === b.id) lines.push(`${st.name} in orbit`);
      for (const base of sc.bases) if (base.bodyId === b.id) lines.push(`${base.name} on the ground`);
    }
    lines.push(fmtDist(Math.max(0, v3.len(v3.sub(b.c, here)) - b.R)));
    return lines;
  }
  function mapData() {
    if (panel && panel.sysId && panel.sysId !== session.scene.sys.id) {
      // another system's map, opened from the galaxy map: its worlds as they are now, nothing of yours there
      if (!panel.otherScene) panel.otherScene = systemScene(session.seed, panel.sysId, data.space, session.scene.mt);
      const o = panel.otherScene;
      const bm = new Set(bookmarksIn(profile, panel.sysId).map((b) => b.id));
      return { scene: o, ship: null, marks: [], bookmarked: bm, describe: (it) => [...describeIn(o, it), ...(bm.has(it.id) ? ['Bookmarked'] : [])], other: true, charted: (chartOf(profile, panel.sysId) || { bodies: {} }).bodies };
    }
    const sc = session.scene, c = session[flying] || session.ship, w = W(c);
    const marks = missionsHere().map((m) => { const ns = nextStep(sc, m, portPoint); return ns && ns.p ? { p: ns.p } : null; }).filter(Boolean);
    const bm = new Set(bookmarksIn(profile, sc.sys.id).map((b) => b.id));
    return { scene: sc, ship: { p: w.p, f: w.f, v: c.v && c.fr ? dirToWorld(sc, c.fr, c.v) : null }, marks, known: knownBody, bookmarked: bm, describe: (it) => [...describe(it), ...(bm.has(it.id) ? ['Bookmarked'] : [])], charted: (chartOf(profile, sc.sys.id) || { bodies: {} }).bodies };
  }
  /**
   * A panel (laid out for 320×180) on the UI layer: centered in it, the world dimmed round it if it's one that fills
   * the screen. Returns what the panel's drawing returns (its boxes, for a pointer).
   */
  function onPanel(ctx, fn, dim = 0.6) {
    if (UI.PX || UI.PY) { if (dim) rect(ctx, [0, 0, 0], 0, 0, UI.UW, UI.UH, dim); ctx.save(); ctx.translate(UI.PX, UI.PY); }
    try { return fn(); } finally { if (UI.PX || UI.PY) ctx.restore(); }
  }
  /** The maps fill the whole UI layer whatever its size (a smaller UI shows more of them, not a smaller window). */
  const fullMap = () => panel && (panel.kind === 'galaxy' || panel.kind === 'map');
  function drawPanel(ctx) {
    if (!panel) return;
    // (each panel records its tabs and rows as it draws, for the mouse)
    const hits = []; recordHits(hits);
    try {
      if (fullMap()) {
        const r = drawPanelIn(ctx, { w: UI.UW, h: UI.UH });
        // (what's said while a map's open (a hold refused, a tap that wants a hold): over the map, above its hint line,
        // since the HUD that shows it elsewhere isn't drawn under a map)
        if (toast && now() < toast.until) {
          const s = String(toast.text).toUpperCase().slice(0, 60), w = textWidth(s) + 8, x = Math.round((UI.UW - 108 - w) / 2), y = UI.UH - 24;
          rect(ctx, [4, 8, 10], x, y, w, 11, 0.9); rect(ctx, [190, 150, 70], x, y, w, 1, 0.8);
          text(ctx, s, x + 4, y + 3, [235, 190, 100]);
        }
        return r;
      }
      // the cockpit's side panels sit over the flight; the rest fill the screen
      return onPanel(ctx, () => { const r = drawPanelIn(ctx); hoverMark(ctx, hits); return r; }, 0); // (each panel that fills the screen draws its own backdrop, out to the layer's edges)
    } finally { recordHits(null); if (panel) panel.hits = hits; }
  }
  // ── the mouse over the menus: what it's over lights up, and a click on it does it, with a click to hear ──
  let mouseUi = null; // where the pointer is on the UI layer (while it isn't captured for flying), and when
  const pointerFree = () => document.pointerLockElement !== canvas;
  const hoverOf = (hits, off) => (mouseUi && pointerFree() && now() - mouseUi.t < 30 ? hitUnder(hits, mouseUi.x - off[0], mouseUi.y - off[1]) : null);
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
    if (flying === 'menu') { menuHover(mm, menuAt(mm, q.x / UI.UK, q.y / UI.UK)); return; } // (the menu's on the picture: UI units to its pixels)
    if (flying === 'pause') { const i = boxIndex(pauseBoxes, q.px, q.py); if (i >= 0) pauseSel = i; return; }
    if (flying === 'optmenu') { const i = boxIndex(optBoxes, q.px, q.py); if (i >= 0) om.sel = i; return; }
    if (flying === 'audio') { const i = boxIndex(audioBoxes, q.px, q.py); if (i >= 0) audSel = i; return; }
    if (flying === 'options') { const i = boxIndex(optionBoxes, q.px, q.py); if (i >= 0) optSel = i; return; }
    if (flying === 'graphics') { const i = boxIndex(gfxBoxes, q.px, q.py); if (i >= 0) gfxSel = i; return; }
    if (flying === 'controls') { if (ctlUi.wait) return; const h = hitUnder((ctlUi.hits || []).filter((x) => x.kind === 'cell'), q.px, q.py) || hitUnder(ctlUi.hits, q.px, q.py); if (h) { if (ctlUi.sel !== h.i) ctlUi.confirm = null; ctlUi.sel = h.i; if (h.c != null) ctlUi.col = h.c; } return; }
    // the docked menu (drawn on the layer itself, not in a panel's window)
    if (!panel && flying === 'ship' && dockLive()) { const i = boxIndex(dock.boxes, q.x, q.y); if (i >= 0 && i !== dock.sel) { dock.sel = i; if (i < DOCK_TILES.length) dock.col = i; dock.note = null; } return; }
    if (!panel) return;
    if (panel.kind === 'galaxy') {
      // the route settings and the filters down the right
      const g = panel.gal, list = panel.search ? g && g.search && g.search.boxes : panel.rs ? g && g.rs && g.rs.boxes : panel.fp ? g && g.fp && g.fp.boxes : null;
      if (list && q.x >= UI.UW - 106 && !(panel.fp && q.y < 27)) { const b = list.find((o) => q.y >= o.y0 && q.y < o.y1); if (b) { if (panel.search) { panel.search.sel = b.i; panel.search.focus = 'list'; } else if (panel.rs) panel.rsSel = b.i; else panel.fpSel = b.i; } }
      return;
    }
    if (panel.kind === 'racing') return hub.hover(q);
    const h = hitUnder(panel.hits, ...(fullMap() ? [q.x, q.y] : [q.px, q.py]));
    if (panel.act) { if (h && h.kind === 'act') panel.act.sel = h.i; return; } // (a port's menu open: only its items)
    if (!h || h.kind !== 'row') return;
    if (panel.sel !== h.i || (panel.kind === 'services' && panel.focus !== 'list')) { panel.sel = h.i; panel.confirm = null; if (panel.kind === 'services') panel.focus = 'list'; }
  }
  /** A click on a menu (q: UI.pointerUi): a tab or a menu item opens, a row does what Enter does. True if it hit something. */
  function clickAt(q) {
    if (flying === 'controls') {
      const h = hitUnder((ctlUi.hits || []).filter((x) => x.kind === 'cell'), q.px, q.py) || hitUnder(ctlUi.hits, q.px, q.py);
      if (!h || ctlUi.wait) return false;
      sound.play('ui');
      if (h.back) { flying = backTo(); return true; } // (the BACK row: one click)
      if (ctlUi.sel === h.i && (h.c == null || ctlUi.col === h.c)) controlsInput(ctlUi, now(), 'Enter');
      else { ctlUi.sel = h.i; if (h.c != null) ctlUi.col = h.c; }
      return true;
    }
    if (!panel || panel.kind === 'galaxy' || panel.kind === 'map') return false;
    if (panel.kind === 'racing') return hub.click(q);
    const h = hitUnder(panel.hits, q.px, q.py);
    if (panel.act && (!h || h.kind !== 'act')) { panel.act = null; if (!h) return true; } // (a click off a port's menu closes it)
    if (!h) return false;
    sound.play('ui');
    if (h.kind === 'act') { panel.act.sel = h.i; panelKey('Enter'); return true; }
    if (h.kind === 'fgprev' || h.kind === 'fgnext') stepFireGroup(h.kind === 'fgprev' ? -1 : 1);
    else if (h.kind === 'fgback') { panel.fg = false; panel.sel = 0; panel.top = 0; }
    else if (h.kind === 'row' && panel.kind === 'ship' && panel.fg) { panel.sel = h.i; fireGroupKey('Enter'); } // (a click on a row of the fire groups menu changes it at once)
    else if (h.kind === 'tab') { if (panel.tab !== h.i) { panel.tab = h.i; panel.sel = 0; panel.top = 0; panel.confirm = null; } }
    else if (h.kind === 'menu') { if (panel.tab !== h.i) { panel.tab = h.i; panel.sel = 0; panel.top = 0; panel.confirm = null; } panel.focus = 'menu'; }
    else if (h.kind === 'row') {
      if (panel.sel === h.i && (panel.kind !== 'services' || panel.focus === 'list')) panelKey('Enter');
      else { panel.sel = h.i; panel.confirm = null; if (panel.kind === 'services') panel.focus = 'list'; }
    }
    return true;
  }
  function drawPanelIn(ctx, size = null) {
    if (!panel) return;
    const from = W(session[flying] || session.ship).p;
    if (panel.kind === 'nav') {
      const L = leftData(from), t = panel.tab || 0;
      // each tab's own list, for selection: the navigation entries, the transactions, the contacts
      panel.entries = t === 0 ? L.nav : t === 1 ? L.missions : t === 2 ? L.contacts : [];
      panel.hint = L.hint;
      drawLeft(ctx, L, panel);
    } else if (panel.kind === 'ship' && panel.fg) {
      const F = fireGroupData();
      panel.rows = F.rows;
      drawFireGroups(ctx, F, panel);
    } else if (panel.kind === 'ship') {
      const R = rightData(), t = panel.tab || 0;
      panel.rows = t === 1 ? R.mods : t === 2 ? R.cargo : t === 3 ? R.funcs : [];
      drawRight(ctx, R, panel);
    } else if (panel.kind === 'comms') {
      const C = commsData();
      panel.n = C.log.length;
      drawComms(ctx, C, panel);
    } else if (panel.kind === 'role') {
      const R = roleData(), t = panel.tab || 0;
      panel.rows = t === 0 ? R.helm : t === 1 ? R.crew : R.vehicles;
      drawRole(ctx, R, panel);
    } else if (panel.kind === 'map') {
      const M = mapData(), L = labelOf;
      M.texSeed = M.scene.texSeed; M.t = session.t;
      // (your target is in this system: another's map has nothing of yours targeted, though its ids may be the same)
      const tgt = M.other ? null : session.target;
      // (a controller: the cursor picks, its brackets the selector; a port's own view has nothing else to pick)
      panel.cursorOn = (pad.connected || lockedView()) && !(panel.focus && panel.focus.kind === 'port'); // (the 3D orrery's and a world's view: a reticle locked at the middle, with the keys and the mouse too)
      M.hz = profile.mapHz !== false;
      M.grid = profile.mapGrid === true; // (a world's view: its latitude and longitude lines, off unless asked)
      // surface waypoints (src/flight/waypoint.js): a diamond by each world that has one on the chart, the pins and the foot's line on a world's own view
      if (!M.other) {
        M.wpBodies = new Map();
        for (const m of marksOn(wpMarks(), session.systemId)) M.wpBodies.set(m.body, !!M.wpBodies.get(m.body) || session.target === m.id);
        const WB = panel.focus && panel.focus.kind !== 'port' ? session.scene.byId[panel.focus.id] : null;
        if (WB) {
          M.wpMarks = marksOn(wpMarks(), session.systemId, WB.id).map((m) => ({ ...m, active: session.target === m.id }));
          const a = activeWp(), c0 = session[flying] || session.ship;
          if (a && a.body.id === WB.id) {
            const gc = c0 && v3.len(v3.sub(W(c0).p, WB.c)) < WB.R * 3 ? greatCircle(WB.R, latLonOf(WB, W(c0).p), a.m) : null;
            M.wpLine = `${a.m.name} ${markText(a.m, 2)}${gc ? ` · ${fmtGround(gc.d)} ${String(Math.round(gc.bearing) % 360).padStart(3, '0')}` : ''}`.toUpperCase();
          }
        }
      }
      if (!panel.cursorOn && panel.focus) panel.focus.sweep = false;
      if (panel.focus && panel.focus.kind === 'port') {
        M.hint = pad.connected ? `STICKS TURN  ${L('map.zoomOut')}/${L('map.zoomIn')} ZOOM  HOLD ${L('menu.choose')} PLOT  ${L('menu.bookmark')} MARK  ${L('menu.back')} BACK` : 'DRAG OR WASD TURN  WHEEL OR +/- ZOOM  ENTER TARGET  B MARK  ESC BACK';
        panel.things = drawPortFocus(ctx, M, panel, tgt, size);
      } else if (panel.focus) {
        M.cycleKeys = pad.connected ? `${L('menu.tabPrev')}/${L('menu.tabNext')}` : 'Q/E';
        M.zoomKey = pad.connected ? L('map.zoomIn') : 'SPACE';
        M.intoLine = pad.connected ? `${L('map.zoomIn')} ALL THE WAY: INTO IT` : null; // (all the way in, a fresh pull goes in)
        M.hint = pad.connected ? `STICKS MOVE/TURN  ${L('menu.tabPrev')}/${L('menu.tabNext')} STEP  ${L('map.zoomOut')}/${L('map.zoomIn')} ZOOM  ${L('map.view')} GRID  HOLD ${L('menu.choose')} PLOT  HOLD ${L('menu.waypoint')} WAYPOINT  ${L('menu.bookmark')} MARK  ${L('menu.back')} BACK` : 'WASD TURN  Q/E PICK  +/- ZOOM  Z GRID  HOLD G WAYPOINT  ENTER TARGET';
        panel.things = drawWorldFocus(ctx, M, panel, tgt, size);
      } else {
        // the chart, or the orrery (the map's first look): switched with the tabs' keys, the choice kept
        const view = mapView(), sw = pad.connected ? `${L('menu.tabPrev')}/${L('menu.tabNext')}` : 'Q/E';
        M.viewLine = `VIEW: ${view.toUpperCase()} · ${sw} ${MAP_VIEWS[(MAP_VIEWS.indexOf(view) + 1) % MAP_VIEWS.length].toUpperCase()}`;
        M.zoomKey = pad.connected ? L('map.zoomIn') : 'SPACE';
        if (view === '3d') {
          M.hint = pad.connected ? `LEFT STICK MOVE  RIGHT STICK TURN  ${L('map.zoomOut')}/${L('map.zoomIn')} ZOOM (ALL THE WAY: INTO IT)  ${L('map.view')} HAB ZONE  HOLD ${L('menu.choose')} PLOT  ${L('menu.back')} CLOSE` : 'UP/DOWN PICK  DRAG OR SHIFT+ARROWS MOVE  RIGHT-DRAG OR WASD TURN  WHEEL OR +/- ZOOM  SPACE INTO IT  Z HAB ZONE  ENTER TARGET  2 CLOSE';
          panel.items = drawOrrery3d(ctx, M, panel, tgt, size);
        } else if (view === 'orrery') {
          M.hint = pad.connected ? `LEFT STICK POINT  ${L('map.zoomIn')} ZOOM IN  HOLD ${L('menu.choose')} PLOT  ${L('menu.bookmark')} BOOKMARK  ${L('menu.back')} CLOSE  (LOG SCALE)` : 'UP/DOWN PICK  SPACE ZOOM IN  ENTER TARGET  B BOOKMARK  2 CLOSE  (LOG SCALE)';
          panel.items = drawOrrery(ctx, M, panel, tgt, size);
        } else {
          M.hint = pad.connected ? `LEFT STICK POINT  RIGHT STICK MOVE  ${L('map.zoomIn')} ZOOM IN  HOLD ${L('menu.choose')} PLOT  ${L('menu.bookmark')} BOOKMARK  ${L('menu.back')} CLOSE` : 'ARROWS PICK  SPACE ZOOM IN  ENTER TARGET  B BOOKMARK  2 CLOSE';
          panel.items = drawSystemMap(ctx, M, panel, tgt, size);
        }
      }
      // opened from a bookmark: picked on it
      if (panel.wantId && panel.items) {
        const i = panel.items.findIndex((it) => it.id === panel.wantId);
        if (i >= 0) panel.sel = i;
        else if (portIn(M.scene, panel.wantId)) focusOn({ id: panel.wantId }); // (an aerostat isn't on the chart: its world's view, it picked)
        panel.wantId = null;
      }
      if (panel.cursorOn) mapCursor(ctx, size);
      if (panel.focus && panel.focus.kind !== 'port' && panel.wp) {
        const WB = session.scene.byId[panel.focus.id];
        panel.wpItems = WB ? wpItems(WB) : [];
        panel.wp.sel = Math.max(0, Math.min(panel.wpItems.length - 1, panel.wp.sel));
        wpPanelDraw(ctx, panel.wp, { title: `WAYPOINTS · ${WB ? String(WB.name).toUpperCase() : ''}`, items: panel.wpItems, pad: pad.connected, hint: pad.connected ? `${L('menu.choose')} PICK  ${L('menu.bookmark')} BACKSPACE/CLEAR  ${L('menu.back')} CLOSE` : 'ENTER GO  TAB LIST  DEL CLEAR  ESC CLOSE' }, size);
      }
      else if (panel.mhold) drawMapCursor(ctx, { ...mapHoldAt(), k: 1, hold: panel.mhold }, session.t); // (the keyboard's hold: its ring round the pick)
    }
    else if (panel.kind === 'galaxy') {
      panel.gal = galaxyData();
      panel.gal.realistic = galMapView() === 'realistic';
      panel.gal.names = namesOn(); panel.gal.bubbles = bubblesOn(); panel.gal.territory = profile.galTerritory; applyTolerances(profile);
      if (panel.gal.bubbles) for (const s of panel.gal.stars) if (s.inhabited && s.pop == null) s.pop = popOf(s);
      panel.gal.sysSize = sysSizeOf(profile.galSysSize); panel.gal.popScale = popScaleOf(profile.galPopScale);
      for (const s of panel.gal.stars) if (s.inhabited && s.pop == null) s.pop = popOf(s); // (the population scales a system's size)
      panel.gal.stemR = stemRadius(); panel.gal.markR = markRadius(); panel.gal.marker = marker();
      panel.gal.t = session.t;
      panel.gal.marks = bookmarkedSystems(profile);
      panel.gal.hold = panel.hold && !panel.hold.done ? { id: panel.hold.id, k: panel.hold.k, action: panel.hold.action } : null;
      {
        const sel = panel.gal.stars[panel.sel], hk = pad.connected ? labelOf('map.choose') : 'ENTER';
        panel.gal.selHint = sel && sel.id !== session.scene.sys.id ? `HOLD ${hk}: ${session.route && session.route.to === sel.id ? 'CLEAR ROUTE' : 'PLOT ROUTE'}` : null;
      }
      panel.gal.clearKey = pad.connected ? labelOf('map.clearRoute') : 'X';
      panel.gal.search = panel.search ? { q: panel.search.q, results: panel.search.results, sel: panel.search.sel, focus: pad.connected ? panel.search.focus : 'list', keys: pad.connected ? SEARCH_KEYS : null, kr: panel.search.kr, kc: panel.search.kc, range: SEARCH_LY, catalog: true,
        hints: pad.connected ? [`D-PAD KEYS  ${labelOf('map.choose')} TYPE, GO`, `${labelOf('map.back')} RUB OUT  ${labelOf('map.search')} CLOSE`] : ['UP/DOWN PICK  ENTER GO', 'BKSP RUB OUT  ESC CLOSE'] } : null;
      panel.gal.fp = panel.fp ? filterPanel() : null;
      panel.gal.rs = panel.rs && !panel.fp ? routePanel() : null;
      panel.gal.bm = panel.bm ? { list: bookmarkList(profile, session.scene.sys.pos), sel: panel.bmSel || 0, hints: pad.connected ? [`${labelOf('map.choose')} GO  ${labelOf('map.bookmark')} TAKE OFF`, `${labelOf('map.back')} CLOSE`] : null } : null;
      const L = labelOf;
      const hints = pad.connected ? [`${L('map.moveX').split(' ')[0]} STICK MOVE  ${L('map.vertical')} UP/DOWN  ${L('map.orbitX').split(' ')[0]} STICK TURN  ${L('map.zoomOut')}/${L('map.zoomIn')} ZOOM  ${L('map.route')}/${L('map.filters')} PANELS  ${L('map.bookmark')} MARK  ${L('map.search')} SEARCH`, `${L('map.choose')} PICK (TAP AGAIN: UNPICK, HOLD: ROUTE)  ${L('map.sysmap')} SYSTEM  ${L('map.bookmarks')} MARKS  ${L('map.view')} VIEW  ${L('map.recenter')} YOU  ${L('map.back')} CLOSE`] : null;
      drawGalaxy(ctx, panel.gal, panel, session.ship.jumpTo, hints, size);
    }
    else if (panel.kind === 'services') { if (!session.at) { panel = null; return; } drawServices(ctx, services(), panel); }
    else if (panel.kind === 'racing') { if (!session.at || !racingOffered(session.scene, portList().find((p) => p.id === session.at))) { panel = null; return; } hub.draw(ctx); }
    else if (panel.kind === 'fss') { if (flying !== 'ship') { panel = null; return; } drawFss(ctx, fssData()); }
  }
  const note = (s) => { panel.note = s; panel.noteUntil = now() + 2.5; };
  /** The way routes are plotted, as the route settings have it (economical unless set to fastest), and the lanes shown. */
  const routeSet = () => {
    const o = profile.routeSet || {};
    // maxJump: the fastest route's longest jump (ly), up to the ship's reach on a full tank (none set: that reach)
    return (profile.routeSet = { mode: routeMode(o.mode), lanes: o.lanes !== false, maxJump: typeof o.maxJump === 'number' ? o.maxJump : null });
  };
  /** The longest jump a route plots: the fastest's slider (the ship's reach on a full tank unless it's set shorter); economical, the ship's reach. */
  const routeHop = () => { const R = routeSet(), full = jumpRange(); return R.mode === 'fastest' && R.maxJump ? Math.max(full * 0.25, Math.min(full, R.maxJump)) : full; };
  /** The route from here to a star, plotted as the route settings say. */
  function routeTo(s) {
    const sc = session.scene;
    return plotRoute(session.seed, { id: sc.sys.id, pos: sc.sys.pos, cls: sc.sys.star.cls }, { id: s.id, pos: s.pos, cls: s.cls }, data.space, { range: routeHop(), fuel: session.ship.fuel, jumpFuel: jumpFuelNow, mode: routeSet().mode, avoid: routeAvoid() });
  }
  /**
   * The picked star's route as it would be plotted, for the map to draw thin before it's plotted: worked out once the
   * pick has settled a moment (not for every star stepped past), kept until the pick, the setting or the ship changes.
   */
  function routePreview(s) {
    if (!s || s.id === session.scene.sys.id || (session.route && session.route.to === s.id)) return null;
    const key = `${s.id}:${routeSet().mode}:${routeHop().toFixed(1)}:${session.scene.sys.id}:${shipType().id}:${Math.round(session.ship.fuel * 50)}:${avoidKey()}`;
    const P = panel.preview;
    if (P && P.key === key) return P.r;
    if (!P || P.want !== key) { panel.preview = { want: key, at: now() }; return null; }
    if (now() - P.at < 0.25) return null;
    const r = routeTo(s);
    panel.preview = { key, r: r.error ? { error: r.error } : { stops: r.stops, jumps: r.jumps, ly: r.ly, fuel: r.stops.reduce((a, x) => a + x.fuel, 0), mode: r.mode } };
    return panel.preview.r;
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
    const R = routeSet(), full = jumpRange(), econ = R.mode === 'economical';
    const hop = econ ? full * ECON_HOP : routeHop(), multi = econ || hop < full - 1e-6;
    return laneTree({ id: session.scene.sys.id, pos: here, here: true }, stars.filter((s) => !s.hidden), { hop, fuel: session.ship.fuel, jumpFuel: jumpFuelNow, multi });
  }
  /** The galaxy map's side panel, a step on (dir 1) or back (-1) round none, the route settings, the map mode, the display, the filters. */
  function galPanelStep(dir) {
    const order = [null, 'rs', 'mode', 'display', 'filters'], now = panel.rs ? 'rs' : panel.fp ? fpPage() : null;
    const next = order[(order.indexOf(now) + dir + order.length) % order.length];
    panel.rs = next === 'rs'; panel.fp = next !== null && next !== 'rs'; panel.bm = false;
    if (panel.fp) { panel.fpPage = next; panel.fpSel = 0; }
    sound.play('ui');
  }
  /** Open the filter family at a page (or, if that page is open, close it): Tab steps the pages, O is MAP MODE, I is DISPLAY. */
  function fpOpen(page) {
    if (panel.fp && fpPage() === page) { panel.fp = false; return; }
    panel.fp = true; panel.rs = false; panel.bm = false;
    if (page) { panel.fpPage = page; panel.fpSel = 0; }
  }
  /** Tab (dir 1) or Shift+Tab: closed, opens at the page last used; open, steps to the next page (past the last, closes). */
  function fpTab(dir) {
    if (!panel.fp) return fpOpen(null);
    const i = FP_PAGES.findIndex((p) => p[0] === fpPage()) + dir;
    if (i < 0 || i >= FP_PAGES.length) { panel.fp = false; return; }
    panel.fpPage = FP_PAGES[i][0]; panel.fpSel = 0;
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
    if (row === SMOOTH_ROW) { profile.galSmoothing = nextSmoothing(profile.galSmoothing, dir || 1); applyTolerances(profile); return void filterChanged(); } // (EXACT / FAST / AUTO: a picker like the territory's)
    if (row === SIZE_ROW) { profile.galSysSize = to != null ? sizeAt(to) : stepSize(profile.galSysSize, dir || 1); return void filterChanged(); } // (SYSTEM SIZE and POPULATION SCALING: sliders, kept with the record; the map reads them every frame)
    if (row === POP_ROW) { profile.galPopScale = to != null ? popScaleAt(to) : stepPopScale(profile.galPopScale, dir || 1); return void filterChanged(); }
    if (row === FILL_ROW || row === JOIN_ROW) { // (the bubbles' two tolerances: sliders, left and right or a click step them; kept with the record, in force at once: the pictures are keyed by them)
      if (row === FILL_ROW) profile.galFill = to != null ? fillAt(to) : stepFill(profile.galFill, dir || 1); else profile.galJoin = to != null ? joinAt(to) : stepJoin(profile.galJoin, dir || 1);
      applyTolerances(profile); return void filterChanged();
    }
    if (row === TERRITORY_ROW) { profile.galTerritory = nextTerritory(profile.galTerritory, dir || 1); return void filterChanged(); } // (how territory is drawn: haze or bubbles; a picker, kept with the record)
    if (row.show) return void setShow(row.show, dir === 0 ? undefined : dir > 0);
    if (radiusRow(row) && to != null) return void viewRowStep(row, 0, to);
    if (radiusRow(row) || row === MARK_ROW) return void viewRowStep(row, dir || 1);
    if (row.kind === 'slider' && to != null) { F[row.id] = Math.round(to * (POP_STEPS.length - 1)); stepRow(F, row, 0); }
    else if (dir === 0) toggleRow(F, row);
    else stepRow(F, row, dir);
    panel.preview = null; // (what the filter applied to the route avoids)
    filterChanged();
  }
  /** The route settings, for the galaxy map's panel. */
  function routePanel() {
    const R = routeSet(), sh = session.ship, L = labelOf;
    panel.rsSel = Math.max(0, Math.min(ROUTE_ROWS.length - 1, panel.rsSel || 0));
    let fuelRange = 0;
    for (let d = 0; d <= jumpRange(); d += 0.5) if (jumpFuelNow(d) <= sh.fuel) fuelRange = d;
    const sel = panel.gal && panel.gal.stars[panel.sel];
    return {
      mode: R.mode, lanes: R.lanes, sel: panel.rsSel, modes: ROUTE_MODES, hop: { econ: jumpRange() * ECON_HOP, max: R.mode === 'fastest' ? routeHop() : (R.maxJump ? Math.min(jumpRange(), R.maxJump) : jumpRange()), full: jumpRange() },
      data: [['JUMP RANGE', `${jumpRange().toFixed(1)} LY`], ['FUEL REACH', `${fuelRange.toFixed(1)} LY`], ['FUEL', `${Math.round(sh.fuel * 100)}%`], ['CARGO', `${(profile.cargo || []).length} / ${cargoMax()} T`]],
      preview: sel ? routePreview(sel) : null,
      hints: pad.connected ? [`${L('map.choose')} SET  D-PAD SLIDE`, `${L('map.back')} CLOSE`] : ['ENTER SET  L/R SLIDE', 'N CLOSE'],
    };
  }
  /** Choose a route settings row: the way to plot, or the lanes on and off. Kept with your record. */
  function routeRow(i, step = 0) {
    const R = routeSet(), id = ROUTE_ROWS[i];
    if (id === 'maxJump') {
      // the fastest's longest jump: a light-year a step (from a quarter of the ship's reach up to all of it); Enter: all of it
      const full = jumpRange(), cur = R.maxJump ? Math.min(full, R.maxJump) : full;
      R.maxJump = step ? Math.max(Math.round(full * 0.25), Math.min(full, Math.round(cur) + step)) : full;
      if (R.maxJump >= full) R.maxJump = null;
      R.mode = 'fastest';
      profile.routeSet = R; panel.preview = null;
      filterChanged();
      return;
    }
    if (id === 'lanes') R.lanes = !R.lanes; else R.mode = id;
    profile.routeSet = R;
    panel.galKey = null; panel.lanes = null; // (the lanes again, as set)
    filterChanged();
    if (id !== 'lanes') say(`${ROUTE_MODES[id].label} routes: ${ROUTE_MODES[id].about}`, 1.6);
  }
  /**
   * The route as the galaxy map draws it, as far as you've come: where it was plotted from, how far along it you are
   * (at: the last stop reached, -1 at the start), and what's left of it worked out again on the fuel aboard now (a
   * stop the tank won't reach is dashed; scoop on the way and it comes back solid).
   */
  const routeView = () => (session.route ? routeProgress(session.route, session.scene.sys.id, session.ship.fuel) : null);
  /** Plot a route to a star (one jump if it's in reach), and set its first hop as the jump. */
  function setJump(s) {
    const sc = session.scene, seed = session.seed;
    const r = routeTo(s);
    if (r.error) return say(r.error, 3);
    session.route = { to: s.id, name: s.name || systemName(seed, s.id), stops: r.stops.map((x) => ({ ...x, name: systemName(seed, x.id) })), ly: r.ly, jumps: r.jumps, runsOutAt: r.runsOutAt, mode: r.mode, from: { id: sc.sys.id, pos: sc.sys.pos.slice() } };
    routeNext(0);
    const fuelSay = r.runsOutAt < 0 ? 'the tank covers it' : `fuel runs out at jump ${r.runsOutAt + 1}: scoop on the way`;
    say(r.jumps === 1 ? `Jump target: ${s.name}, ${r.ly.toFixed(1)} ly. Face its marker, then J` : `${ROUTE_MODES[r.mode].label} route to ${session.route.name}: ${r.jumps} jumps, ${Math.round(r.ly)} ly; ${fuelSay}`, 4);
  }
  /** The filter's changed: kept with the record (a moment later, so a slider's run of steps saves once). */
  function filterChanged() {
    sound.play('beep', { k: 0.35 });
    clearTimeout(filterChanged.t);
    filterChanged.t = setTimeout(() => saveProfile(profile, storage), 600);
  }
  /** Clear the plotted route, and the jump it set (not one already charging or under way). */
  function clearRoute() {
    const sh = session.ship;
    if (!session.route && !sh.jumpTo) return say('No route to clear', 1.2);
    session.route = null;
    if (sh.jumpTo && sh.jcharge == null && sh.mode !== 'hyper') sh.jumpTo = null;
    sound.play('beep', { k: 0.4 });
    say('Route cleared', 1.2);
    save();
  }
  /** The route's hop `i` as the jump, from the system you're in. */
  function routeNext(i) {
    const R = session.route, st = R && R.stops[i];
    if (!st) return;
    const here = session.scene.sys.pos, d = Math.hypot(...st.pos.map((v, k) => v - here[k]));
    session.ship.jumpTo = { id: st.id, name: st.name, d, fuel: jumpFuelNow(d), cls: st.cls, dir: sysDir(session.scene.sys, jumpDir(here, st.pos)) };
  }
  // ───────── the cockpit's panels: the left (navigation, transactions, contacts, target) and the right (the ship's systems) ─────────
  const C_GREEN = [150, 240, 190], C_DIM = [110, 150, 130], C_WHITE = [225, 235, 230], C_RED = [255, 110, 90], C_BLUE = [140, 190, 255];
  const pctS = (v) => `${Math.round(Math.max(0, v) * 100)}%`;
  /** The target's details for the left panel's TARGET tab: lines, and its shield and hull if it's a ship. */
  function targetDetail(id, from) {
    const ti = targetInfo(id), sc = session.scene;
    if (!ti) return null;
    const lines = [[ti.name], [ti.kindLabel, C_WHITE]];
    if (ti.p) lines.push([`distance ${fmtDist(Math.max(0, v3.len(v3.sub(ti.p, from)) - (ti.kind === 'ship' ? 0 : ti.R || 0)))}`]);
    // what the system map would say of it, less what's said already
    const more = sc.byId[id] ? describe({ id, b: sc.byId[id], name: ti.name }) : id === 'station' || ti.kind === 'base' ? describe({ id, name: ti.name, port: true, base: ti.kind === 'base' }) : [];
    for (const l of more.slice(2, -1)) if (!String(ti.kindLabel).toLowerCase().includes(String(l).toLowerCase())) lines.push([l]);
    const f = id.startsWith('f:') && session.fighters.find((x) => x.id === id);
    if (f) { lines.push([f.role === 'pirate' ? 'hostile' : f.role === 'patrol' && wantedHere() ? 'hostile: you are wanted here' : 'not hostile', f.role === 'pirate' || (f.role === 'patrol' && wantedHere()) ? C_RED : C_GREEN]); }
    if (id.startsWith('mission:')) { const m = profile.missions.find((x) => `mission:${x.id}` === id); if (m) lines.push([m.title, C_WHITE], [`${m.reward.toLocaleString('en-US')} cr`]); }
    if (isBookmarked(profile, sc.sys.id, id)) lines.push(['bookmarked']);
    return { lines, ship: f ? { shield: f.shield, hull: f.hull, subs: subView(f, session.target === f.id ? selSub() : null).list } : null };
  }
  const COORD_NEAR_R = 3; // (how far out from a world, in its radii, its waypoint reads over the ground)
  const CONTACT_KM = 30; // how near a ship, a canister or a port is to be among the contacts
  const CONTACT_ACTS = ['Request docking', 'Target'];
  /** From the contacts: ask the port picked for a pad (it must be the one in range), and target it. */
  function dockAt(id) {
    const sc = session.scene, c = session.ship, here = W(c).p;
    setTarget(id);
    if (String(id).startsWith('poi:')) return say(`${(targetInfo(id) || {}).name || 'It'}: no docking facilities, no port to call`, 3); // (a signal is not a port: nothing to request)
    if (id === 'station') {
      const d = sc.station ? v3.len(v3.sub(here, sc.station.c)) : Infinity;
      if (d > 8 && c.fr.kind !== 'station') return say(`Too far to request docking: ${fmtDist(d)} out, come within 8 km`, 3);
    } else if (String(id).startsWith('spire:')) {
      const sp = aerostatById(sc, String(id).slice(6)), d = sp && c.fr.kind === 'spin' && c.fr.id === sp.body.id ? v3.len(v3.sub(c.p, sp.P)) : Infinity;
      if (d > 8) return say(`Too far to request docking: come within 8 km of ${sp ? sp.name : 'it'}`, 3);
    } else {
      const near = baseNear(sc, c);
      if (!near || near.id !== id) return say('Too far to request docking: come down near the settlement', 3);
    }
    command('dock');
  }
  function leftData(from) {
    const sc = session.scene, bm = new Set(bookmarksIn(profile, sc.sys.id).map((b) => b.id)), L = labelOf;
    const all = navEntries(from), isShip = (e) => /^(npc|sc|f):/.test(e.id), isPort = (e) => e.kind === 'station' || e.kind === 'settlement';
    // navigation: where to travel (the ports among them, to target); what's about you (ships, canisters, creatures in
    // the air, and the ports near enough to deal with) is under contacts
    const nav = all.filter((e) => !isShip(e) && e.kind !== 'cargo' && e.kind !== 'fauna').map((e) => (bm.has(e.id) ? { ...e, bm: true } : e));
    const missions = profile.missions.map((m) => ({
      id: `mission:${m.id}`, here: missionHere(m), title: m.title,
      status: !missionHere(m) ? (m.kind === 'delivery' ? `to ${m.dest.sysName}` : 'elsewhere') : m.ready ? 'hand in' : m.stage === 'return' ? 'go back' : m.kind === 'cz' ? `${m.kills}/${m.need}` : 'under way',
      col: m.ready ? C_GREEN : !missionHere(m) ? C_DIM : C_WHITE, reward: m.reward,
      left: m.ready ? `ready: hand it in at ${portName(m.ready)}` : `${Math.max(0, Math.round((m.deadline - sc.mt) / 60))} min left`,
      from: `from ${m.issuer.name}${m.system !== session.systemId ? ` in ${systemName(session.seed, m.system)}` : ''}`, text: m.text,
    }));
    for (const v of profile.bonds || []) missions.push({ title: `Combat bond: ${v.faction}`, status: v.system === session.systemId ? 'claim here' : 'elsewhere', col: [240, 200, 120], reward: v.amount, text: v.system === session.systemId ? 'Redeem it at a port in this system' : `Redeem it at a port in ${systemName(session.seed, v.system)}` });
    for (const v of profile.vouchers || []) missions.push({ title: `Bounty voucher: ${v.name}`, status: v.system === session.systemId ? 'claim here' : 'elsewhere', col: [240, 200, 120], reward: v.amount, text: v.system === session.systemId ? 'Claim it at a port in this system' : `Claim it at a port in ${systemName(session.seed, v.system)}` });
    for (const [sys, w] of Object.entries(profile.wanted || {})) if (w.until > sc.mt) missions.push({ title: `A bounty on you in ${systemName(session.seed, sys)}`, status: 'wanted', col: C_RED, reward: w.fine, left: `lapses in ${Math.round((w.until - sc.mt) / 60)} min`, text: 'Patrols there will come for you, and its ports turn you away' });
    const contacts = all.filter((e) => (isShip(e) || isPort(e) || e.kind === 'cargo' || e.kind === 'fauna' || e.kind === 'waypoint') && e.d < CONTACT_KM).map((e) => {
      if (e.kind === 'waypoint') return { ...e, what: 'waypoint', col: [255, 214, 90] };
      if (isPort(e)) return { ...e, what: e.kind, port: true, col: [150, 220, 255] };
      if (e.kind === 'fauna') return { ...e, what: 'fauna', col: [150, 230, 170] }; // (a creature in the air, within the 3 km the air shows them at)
      if (e.kind === 'cargo') return { ...e, what: 'canister', col: [250, 200, 120] };
      const f = e.id.startsWith('f:') && session.fighters.find((x) => x.id === e.id), n = e.id.startsWith('sc:') ? (session.scShips || []).find((x) => x.id === e.id) : e.id.startsWith('npc:') ? session.traffic.find((x) => x.id === e.id) : null;
      const what = f ? (f.wanted ? `${f.role} wanted` : f.role) : n ? (e.id.startsWith('sc:') ? `${n.role}, gravity drive` : n.cls.role) : e.kind;
      return { ...e, what, col: f && hostileTo(f) ? C_RED : undefined };
    });
    const what = LEFT_TABS[(panel && panel.tab) || 0] === 'CONTACTS' ? 'TARGET, DOCK' : 'TARGET';
    const hint = pad.connected ? `${L('menu.tabPrev')}/${L('menu.tabNext')} TABS  ${L('menu.choose')} ${what}  ${L('menu.back')} CLOSE` : `Q/E TABS  ENTER ${what}  ${(panel.tab || 0) === 0 ? 'SHIFT+B MARK  ' : ''}1 CLOSE`;
    const act = panel && panel.act && contacts.find((e) => e.id === panel.act.id) ? { ...panel.act, items: CONTACT_ACTS } : null;
    if (panel && panel.act && !act) panel.act = null; // (out of range now, or gone)
    return { nav, target: session.target, credits: profile.credits, missions, contacts, contactKm: CONTACT_KM, act, tgt: targetDetail(session.target, from), hint };
  }
  /** The fire groups menu's environment: the groups, the ship's id, what's on each hardpoint, which utilities are fitted. */
  const fgEnv = () => ({ groups: fireGroups(), shipId: profile.shipId, fitted: fittedNow(), kit: fgFitted });
  /** The fire groups menu, as the panel draws it: the group selected, and a row for each hardpoint (number, size, where, weapon, trigger), each utility fitted, and the count of groups. */
  function fireGroupData() {
    const L = labelOf, groupsN = fireGroups().length;
    const rows = menuRows(groupNow(), profile.shipId, fittedNow(), fgFitted, groupsN);
    const hint = pad.connected ? `${L('menu.tabPrev')}/${L('menu.tabNext')} GROUP  D-PAD PICK, CHANGE  ${L('menu.back')} BACK` : 'Q/E GROUP  UP/DOWN PICK  LEFT/RIGHT, ENTER CHANGE  ESC BACK';
    return { letter: FG_LETTERS[session.fireGroup || 0], index: session.fireGroup || 0, count: groupsN, rows, hint };
  }
  /** Another fire group, a step on or back (the bumpers in the fire groups menu; the flight's own button does the same). */
  const stepFireGroup = (d) => command(d < 0 ? 'groupPrev' : 'groupNext');
  /** A key in the fire groups menu (firegroups.js menuKey): up and down pick a row, left, right and Enter change it, the bumpers (Q, E) another group, Escape back. */
  function fireGroupKey(k) {
    if (k === '4') { panel = null; return; }
    if (k === 'tabNext' || k === 'tabPrev') return stepFireGroup(k === 'tabNext' ? 1 : -1);
    const r = menuKey({ sel: panel.sel || 0, fg: session.fireGroup || 0 }, k, fgEnv()), gl = FG_LETTERS[r.st.fg];
    panel.sel = r.st.sel; session.fireGroup = r.st.fg;
    if (r.did === 'back') { panel.fg = false; panel.sel = 0; panel.top = 0; }
    else if (r.did === 'empty') say(`Hardpoint ${r.row.n} is empty: the outfitter sells a weapon for it`, 2);
    else if (r.did === 'set') {
      save(); sound.play('beep', { k: 0.4 });
      const what = r.row.kind === 'hp' ? `hardpoint ${r.row.n} (${r.row.weapon.toLowerCase()})` : `the ${r.row.name.toLowerCase()}`;
      say(`Group ${gl}: ${what} on ${r.value === '-' ? 'neither trigger' : FG_TRIGGER[r.value]}`, 2);
    } else if (r.did === 'count') {
      save(); sound.play('beep', { k: 0.4 });
      say(`${r.value} fire group${r.value > 1 ? 's' : ''}: ${FG_LETTERS.slice(0, r.value).split('').join(', ')}`, 1.8);
    }
  }
  /** The ship's functions, for the right panel's FUNCTIONS tab: [{ id, label, value, on }]. */
  function shipFunctions() {
    const c = session[flying] && session[flying].kind !== 'rover' ? session[flying] : session.ship, ship = c.kind === 'ship';
    const out = [
      { id: 'fa', label: 'Flight assist', value: c.faOff ? 'off' : 'on', on: !c.faOff },
      { id: 'rotcorr', label: 'Rotational correction', value: c.rotCorr === false ? 'off' : 'on', on: c.rotCorr !== false },
      { id: 'gear', label: ship ? 'Landing gear' : 'Skids', value: c.gear ? 'down' : 'up', on: !!c.gear },
      { id: 'autolevel', label: 'Automatic leveling', value: c.autoLevel === false ? 'off' : 'on', on: c.autoLevel !== false },
      { id: 'waterland', label: 'Water landing', value: c.waterLanding ? 'allow' : 'hover', on: !!c.waterLanding },
    ];
    if (ship) out.push({ id: 'hpTriggers', label: 'Triggers deploy hardpoints', value: controls.hpTriggers === false ? 'no: X only' : 'yes', on: controls.hpTriggers !== false });
    if (ship && session.zone) out.push({ id: 'czSide', label: 'Combat zone side', value: session.czSide ? session.zone[session.czSide] : 'none', on: null });
    if (ship) out.push({ id: 'silent', label: 'Silent running', value: c.silent ? 'on' : 'off', on: !!c.silent });
    if (ship && c.mount === 'turret') out.push({ id: 'turretMode', label: 'Turret mode', value: TURRET_MODE_NAMES[session.turretMode || 'target'].toLowerCase(), on: null });
    if (ship) {
      // the fire groups: a menu of its own (each hardpoint on a trigger, or neither); here, left and right step the group, A opens it
      out.push({ id: 'fgMenu', label: 'Fire groups', value: `${FG_LETTERS[session.fireGroup || 0]} (${fireGroups().length} of ${FG_MAX}) >`, on: null });
    }
    out.push({ id: 'lights', label: ship ? 'Ship lights' : 'Lights', value: c.lights ? 'on' : 'off', on: !!c.lights }, { id: 'nv', label: 'Night vision', value: session.nv ? 'on' : 'off', on: !!session.nv });
    if (ship) out.push({ id: 'hatch', label: 'Cargo scoop', value: c.hatch ? 'deployed' : 'retracted', on: !!c.hatch }, { id: 'dockpc', label: 'Docking computer', value: profile.dockComputer !== false ? 'on' : 'off', on: profile.dockComputer !== false });
    out.push(
      { id: 'orbits', label: 'Orbit and well lines', value: showOrbits ? 'shown' : 'hidden', on: showOrbits },
      { id: 'alt', label: 'Left stick', value: session.altFlight ? 'thrust' : 'roll, throttle', on: null },
      { id: 'radarUp', label: 'Scanner range', value: `${Math.round(8 * (session.radarK || 1))} km`, on: null },
      { id: 'view', label: 'View', value: session.views[flying] || 'bridge', on: null },
    );
    return out;
  }
  /** The comms panel: every message heard this flight, with when (the ship's clock) and who. */
  function commsData() {
    const clock = (mt) => { if (mt == null) return '--:--'; const d = ((mt % 86400) + 86400) % 86400; return `${String(Math.floor(d / 3600)).padStart(2, '0')}:${String(Math.floor((d % 3600) / 60)).padStart(2, '0')}`; };
    const log = session.comms.map((m) => ({ who: m.who === 'you' ? 'you' : m.who, text: m.text, when: clock(m.mt), col: m.who === 'you' ? C_GREEN : C_BLUE }));
    const L = labelOf;
    return { log, hint: pad.connected ? `${L('menu.up')}/${L('menu.down')} SCROLL  ${L('menu.back')} CLOSE` : 'UP/DOWN SCROLL  M CLOSE' };
  }
  /** The role panel: the helm's duties, the crew, the vehicles. */
  function roleData() {
    const c = session.ship, sc = session.scene, down = c.mode === 'docked' || c.mode === 'landed', L = labelOf;
    const st = sc.station, near = (st && v3.len(v3.sub(W(c).p, st.c)) < 8) || c.fr.kind === 'station' || baseNear(sc, c);
    const helm = [
      { id: 'launch', label: c.mode === 'landed' ? 'Lift off' : 'Launch', value: down ? 'ready' : 'flying', on: down ? null : false, off: !down },
      ...(session.apWas ? [{ id: 'dock', label: 'Take over from the computer', value: 'computer flying', on: null }] : []), // (a pad: requested from the contacts)
      { id: 'dockpc', label: 'Docking computer', value: profile.dockComputer !== false ? 'on' : 'off', on: profile.dockComputer !== false },
      { id: 'gear', label: 'Landing gear', value: c.gear ? 'down' : 'up', on: !!c.gear },
      { id: 'hatch', label: 'Cargo scoop', value: c.hatch ? 'deployed' : 'retracted', on: !!c.hatch },
      { id: 'lights', label: 'Ship lights', value: c.lights ? 'on' : 'off', on: !!c.lights },
      // the rover out from here, without walking down to it (and back up its lift)
      ...(survey() || shipType().roverAt ? [{ id: 'roverOut', label: session.rover ? `Recall the ${BEETLE_NAME}` : `Deploy the ${BEETLE_NAME}`, value: session.rover ? 'parked' : deployWhy(profile) ? 'no rover aboard' : !roverBlocked() ? 'ready' : c.mode === 'landed' ? 'no ground' : 'land first', on: null, off: !session.rover && !!(deployWhy(profile) || roverBlocked()) }] : []),
      { id: 'leave', label: down ? 'Leave the seat' : 'Leave the seat (the ship holds)', value: '', on: null },
    ];
    const berths = BERTHS[shipType().id] ?? 0;
    const crew = (profile.crew || []).map((r, i) => ({ name: r.name, role: r.roleName, text: `${r.species ? `${r.species}. ` : ''}${CREW_ROLES[r.role].text}`, where: i < berths ? 'aboard' : 'waiting', share: r.share }));
    const vehicles = [];
    if (survey()) {
      const k = session.skiff, r = session.rover;
      vehicles.push({ name: 'Skiff', out: !!k, where: k ? `out, ${fmtDist(v3.len(v3.sub(W(k).p, W(c).p)))}` : 'in the bay', text: k ? 'Out flying: bring it back under the ship and dock it at the bay.' : 'In the bay below the deck: walk down to it and take it out (the ship in normal space).' });
      vehicles.push(...beetleRows(r, c));
    } else if (shipType().roverAt) {
      const r = session.rover;
      vehicles.push(...beetleRows(r, c));
    }
    const tab = ROLE_TABS[panel.tab || 0];
    const hint = pad.connected ? `${L('menu.tabPrev')}/${L('menu.tabNext')} TABS  ${tab === 'HELM' ? `${L('menu.choose')} DO IT  ` : tab === 'VEHICLES' ? `${L('menu.choose')} OUT, BACK  D-PAD SWAP  ` : ''}${L('menu.back')} CLOSE` : `Q/E TABS  ${tab === 'HELM' ? 'ENTER DO IT  ' : tab === 'VEHICLES' ? 'ENTER OUT, BACK  L/R SWAP  ' : ''}SHIFT+C CLOSE`;
    return { helm, crew, berths, vehicles, hint };
  }
  /** The Beetle's rows on the role panel: the rover itself (Enter: out, or back), its rear kit and its roof kit (left, right or Enter: swap, while it's up its lift). */
  function beetleRows(r, c) {
    const landed = !roverBlocked(), K = BEETLE_KITS[beetleKit(c.roverKit)]; // (down on dry ground: where it can go out)
    return [
      { id: 'roverOut', name: BEETLE_NAME, out: !!r, where: r ? `parked on ${(session.scene.byId[r.fr.id] || {}).name || 'a world'}, ${fmtDist(v3.len(v3.sub(W(r).p, W(c).p)))}` : deployWhy(profile) ? 'none aboard' : landed ? 'ready: enter' : 'on its lift', text: r ? `Left where you parked it (marked on the map as "Beetle (parked)"). Enter recalls it, with the ship landed within ${RECALL_M} m of it: it drives itself home and up its lift. Jump out of the system and it is left behind.` : deployWhy(profile) ? `${deployWhy(profile)} (the SERVICES list has a ROVER entry, ${BEETLE_PRICE.toLocaleString('en-US')} cr).` : landed ? 'On its lift. Enter deploys it: the lift sets it down and you drive it from here.' : `On its lift: ${roverBlocked() || 'land on a world to deploy it'} (from here, or at its lift).` },
      { id: 'roverKit', name: 'Rear kit', out: false, where: K.name, text: `${K.text} ${r ? 'Swapped once the rover is back up its lift.' : 'Left, right or Enter: swap it.'}` },
      { id: 'roverRoof', name: 'Roof kit', out: false, where: ROVER_UTILITIES[roofOf(c.roverUtility)], text: `The lift survey antenna (it points you home, with the lift's distance and bearing) or a roof work light for the dark. ${r ? 'Swapped once the rover is back, or at the lift.' : 'Left, right or Enter: swap it.'}` },
    ];
  }
  function rightData() {
    const c = session.ship, sc = session.scene, mods = shipModules(profile, c, shipType()), P = powerUse(mods, shipType().plant), L = labelOf;
    let fuelRange = 0;
    for (let d = 0; d <= jumpRange(); d += 0.5) if (jumpFuelNow(d) <= c.fuel) fuelRange = d;
    const rk = rankOf(profile.earned), cargo = profile.cargo || [], wanted = wantedHere();
    const status = [
      [[shipName(activeShip(profile)).toUpperCase(), null], ['HULL', pctS(c.hull), c.hull < 0.5 ? C_RED : undefined], ['SHIELDS', c.off && c.off.shield ? 'off' : pctS(c.shield ?? 1), c.off && c.off.shield ? C_RED : C_BLUE], ['FUEL', `${(c.fuel * shipType().tank).toFixed(1)} / ${shipType().tank} t`], ['CARGO', `${cargo.length} / ${cargoMax()} t`],
        ['JUMP RANGE', `${fuelRange.toFixed(1)} / ${jumpRange()} ly`], ['HEAT', pctS(c.heat || 0), (c.heat || 0) > 0.8 ? C_RED : undefined], ['PRESSURE', `${Math.round((c.ratedBar ?? 8) * 10) / 10} bar rated`], ['POWER', `${P.used.toFixed(1)} / ${P.cap} mw`], ['REBUY', `${rebuyOf(shipType(), PRICES.rebuy).toLocaleString('en-US')} cr`],
        ['ASSIST', c.faOff ? 'off' : 'on', c.faOff ? C_RED : C_GREEN], ['PIPS', `${c.pips.map((p) => p / 2).join(' / ')}`]],
      [['PILOT', null], ['CREDITS', profile.credits.toLocaleString('en-US')], ['RANK', rk.name], ['NEXT RANK', rk.next ? `${rk.toNext.toLocaleString('en-US')} cr` : '-'], ['LEGAL HERE', wanted ? 'wanted' : 'clean', wanted ? C_RED : C_GREEN],
        ['NOTORIETY', `${profile.notoriety || 0}`], ['KILLS', `${profile.kills || 0}`], ['MISSIONS', `${profile.done || 0} done`], ['FAILED', `${profile.failed || 0}`], ['JUMPS', `${profile.jumps || 0}`], ['SYSTEM', sc.sys.name]],
    ];
    // in the rover, its own status in the ship's place (the ship's hold and modules are its own, from its helm)
    const r = flying === 'rover' && session.rover;
    if (r) {
      const K = BEETLE_KITS[beetleKit(r.roverKit)], lift = roverLift(r), rp = r.pips || [4, 4, 4];
      status[0] = [[BEETLE_NAME.toUpperCase(), null], ['HULL', pctS(r.hull ?? 1), (r.hull ?? 1) < 0.5 ? C_RED : undefined], ['REAR KIT', K.name.toLowerCase()], ['ROOF KIT', roofOf(r.roverUtility) === 'worklight' ? 'work light' : 'survey antenna'],
        ...(K.item ? [['GATHERED', `${Math.floor((r.samples || 0) + 1e-9)} / ${K.cap}`]] : K.seats ? [['POD', `${(r.crewAlong || []).length} / ${K.seats}`]] : []),
        ['SPEED', `${Math.round(Math.abs(r.speedRover) * 1000)} m/s`], ['DRIVE ASSIST', r.assist === true ? 'on' : 'off', r.assist === true ? C_GREEN : undefined], ['THRUSTERS', pctS(r.jet ?? 1)],
        ['PIPS', `${rp.map((p) => p / 2).join(' / ')}`], ['THE SHIP', `${fmtDist(lift.distance / 1000)} · ${String((Math.round(lift.bearing) + 360) % 360).padStart(3, '0')}`], ['SHIP FUEL', `${(c.fuel * shipType().tank).toFixed(1)} / ${shipType().tank} t`]];
    }
    const held = [...cargo.map((x, i) => ({ ...x, i, ...(x.kind === 'mission' ? { mission: true, name: `${x.name} (mission)` } : {}) })), ...profile.missions.filter((m) => m.kind === 'courier' || m.kind === 'passenger' || (m.kind === 'salvage' && m.stage === 'return')).map((m) => ({ name: m.kind === 'passenger' ? `Passenger: ${m.title.replace(/^Passage: /, '')}` : m.title, mission: true }))];
    const tab = RIGHT_TABS[panel.tab || 0];
    const hint = pad.connected
      ? `${L('menu.tabPrev')}/${L('menu.tabNext')} TABS  ${tab === 'MODULES' ? `${L('menu.choose')} POWER  ` : tab === 'INVENTORY' ? `${L('menu.choose')} JETTISON  ` : tab === 'FUNCTIONS' ? `${L('menu.choose')} SWITCH  ` : ''}${L('menu.back')} CLOSE`
      : `Q/E TABS  ${tab === 'MODULES' ? 'ENTER POWER ON, OFF  ' : tab === 'INVENTORY' ? 'ENTER JETTISON  ' : tab === 'FUNCTIONS' ? 'ENTER SWITCH  ' : ''}4 CLOSE`;
    return { status, mods, power: P, cargo: held, cargoMax: cargoMax(), funcs: shipFunctions(), confirm: panel.confirm != null && now() < (panel.confirmUntil || 0) ? 'Enter again to jettison it' : null, hint };
  }
  /** Jettison a canister from the hold: it drifts out behind the ship, to scoop again if you like. */
  function jettison(i) {
    const c = session.ship, item = (profile.cargo || [])[i];
    if (!item) return;
    profile.cargo.splice(i, 1);
    session.loot.push({ id: `loot:j${Math.round(session.t * 1000)}`, name: item.name, value: item.value, kind: 'cargo', fr: { ...c.fr }, p: v3.add(c.p, v3.mul(c.f, -0.09)), t: session.t });
    comm('you', `Jettisoned: ${item.name}`);
    sound.play('beep', { k: 0.4 });
    save();
  }

  // ───────── bookmarks ─────────
  /** Bookmark something (or take its bookmark off), and say so. */
  function mark(b) {
    const r = toggleBookmark(profile, b);
    say(r === 'full' ? 'Bookmarks full: take one off first (M on the galaxy map)' : r === 'added' ? `Bookmarked: ${b.name}` : `Bookmark off: ${b.name}`, 1.8);
    if (r !== 'full') { sound.play('beep', { k: 0.6 }); save(); }
  }
  const sysPos = (id) => (id === session.scene.sys.id ? session.scene.sys.pos : (starById(session.seed, id, data.space) || { pos: [0, 0, 0] }).pos);
  /** A system map's item (or the navigation list's entry) as a bookmark, in system `sys`. */
  function itemMark(sys, it) {
    const kind = it.id === 'star' || it.kind === 'star' ? 'star' : it.kind === 'aerostat' ? 'aerostat' : it.port || it.kind === 'station' || it.kind === 'settlement' ? (it.base || it.kind === 'settlement' ? 'settlement' : 'station') : it.moonOf || it.kind === 'moon' ? 'moon' : 'world';
    return { sys, sysName: systemName(session.seed, sys), pos: sysPos(sys), id: it.id, name: it.name, kind };
  }
  /** The bookmark list's pick: the map flies to its system, or opens the system's map at it. */
  function goBookmark(b) {
    panel.bm = false;
    if (!b.id) { panel.selId = b.sys; mapGo(focusFor(b.pos, b.sys === 'real:sol'), null, b.sys === 'real:sol'); return say(`The map: ${b.name}`, 1.2); }
    const back = panel, here = b.sys === session.scene.sys.id;
    panel = { kind: 'map', sel: 0, wantId: b.id, back, ...(here ? {} : { sysId: b.sys, sysName: b.sysName }) };
  }
  /**
   * From another system's map: plot the route to that system, and on arriving there, target what was picked on its map
   * (a station, a settlement, a world).
   */
  function plotToPick(it) {
    const sysId = panel.sysId, st = starById(session.seed, sysId, data.space);
    if (!st || !it) return;
    if (it.kind === 'belt' || it.kind === 'companion') return say('Pick a world or a port to plot to', 1.6);
    setJump({ ...st, name: systemName(session.seed, sysId) });
    if (session.route && session.route.to === sysId) {
      session.arriveTarget = { sys: sysId, id: it.id, name: it.name };
      comm('you', `Route plotted to ${systemName(session.seed, sysId)}; ${it.name} targeted on arrival`);
    }
  }
  /** The system map's views: the chart (the default), the orrery (flat, on a log scale) and the system in 3D, to scale; the one last used kept with the record. */
  const MAP_VIEWS = ['chart', 'orrery', '3d'];
  const mapView = () => (MAP_VIEWS.includes(profile.mapView) ? profile.mapView : 'chart');
  /** Whether the map's cursor is locked at the middle of the view: the 3D orrery and a world's view (a port's has none). There the sticks, the keys and the mouse's drag move the view's look-at point. */
  const lockedView = () => !!panel && panel.kind === 'map' && (panel.focus ? panel.focus.kind !== 'port' : mapView() === '3d');
  /** The 3D orrery's look-at point slid over the system's plane by dx along the camera's right and dy ahead of it (km). */
  function panOrrery(o3, dx, dy) {
    if (!o3 || !o3.at) return;
    const c = Math.cos(o3.yaw), s = Math.sin(o3.yaw), lim = o3.maxD || Infinity;
    o3.at[0] += c * dx - s * dy; o3.at[1] += s * dx + c * dy;
    const l = Math.hypot(o3.at[0], o3.at[1]);
    if (l > lim) { o3.at[0] *= lim / l; o3.at[1] *= lim / l; }
    panel.follow = false; panel.panAt = now(); // (the camera stays where it's put: the pick is whatever the reticle is over)
  }
  /** A world's view's middle slid by dv (radii of the world; the camera's right and up make it): the frame lets go, what it held folded into the slide. */
  function panFocus(F, dv) {
    if (F.frame != null || (F.mid && v3.len(F.mid) > 1e-6)) { F.pan = v3.add(F.pan || [0, 0, 0], F.mid || [0, 0, 0]); F.mid = [0, 0, 0]; F.off = [0, 0, 0]; F.fOn = null; F.frame = null; F.loose = true; }
    F.pan = v3.add(F.pan || [0, 0, 0], dv); F.seek = false; F.idle = 0; panel.panAt = now();
  }
  /** A world's view's camera axes (right, up), as the drawing has them. */
  function focusAxes(F) {
    const cp = Math.cos(F.pitch), f = v3.mul([cp * Math.sin(F.yaw), -cp * Math.cos(F.yaw), Math.sin(F.pitch)], -1), r = v3.norm(v3.cross(f, [0, 0, 1]));
    return { r, u: v3.cross(r, f) };
  }
  /**
   * Zoom the system map's view (the chart or the orrery) by k about a point on screen (at: [x, y], the pointer or the
   * cursor; else the pick, where it's in view; else the view's middle), what's there staying there; notch: a step of
   * the wheel or a key (k > 1 in), to the next of the zooms a notch apart (zoomNotch), so in and out again comes back.
   * The chart zoomed all the way in, zooming in again goes into the pick (or the world under the pointer).
   */
  function mapZoom(k, at = null, under = null, notch = false) {
    if (mapView() === '3d') {
      // the camera in toward the pick, or out; in as close as it comes, on into the pick's own view
      const o3 = panel.o3;
      if (!o3) return;
      if (k > 1 && (panel.follow !== false || (panel.cur && panel.cur.tid != null))) panel.follow = true; // (zooming in brings the camera round to the pick, so long as it's the one under the reticle or the camera is following it)
      if (k > 1 && o3.dist <= (o3.minD || 0) * 1.02) return focusOn(under || (panel.items || [])[panel.sel || 0]);
      o3.dist = Math.max(o3.minD || 0, Math.min(o3.maxD || Infinity, o3.dist / k));
      return;
    }
    const chart = mapView() === 'chart', key = chart ? 'czoom' : 'ozoom', lo = chart ? CHART_ZLO : 0.5, hi = chart ? CHART_ZHI : 8;
    const z0 = panel[key] || 1, z1 = notch ? zoomNotch(z0, k > 1 ? 1 : -1, lo, hi) : Math.max(lo, Math.min(hi, z0 * k));
    if (z1 === z0) { if (k > 1) focusOn(under || (panel.items || [])[panel.sel || 0]); return; }
    // the point under the pointer (or the cursor, or the pick in view, or the middle) stays put
    const W = UI.UW, H = UI.UH, pk = !at && (panel.items || [])[panel.sel || 0], seen = pk && pk.at && pk.at[0] >= 0 && pk.at[0] <= W - 108 && pk.at[1] >= 14 && pk.at[1] <= H - 18;
    const ax = at ? at[0] : seen ? pk.at[0] : (W - 108) / 2, ay = at ? at[1] : seen ? pk.at[1] : H / 2, f = z1 / z0;
    if (chart && panel.scroll != null) { panel.scroll = panAbout(panel.scroll, ax, z0, z1); panel.panY = panAbout(panel.panY, ay, z0, z1); }
    if (!chart) { const cx0 = Math.round((W - 112) / 2), cy0 = Math.round(H / 2) + 6, Cx = cx0 - (panel.scroll || 0), Cy = cy0 - (panel.panY || 0); panel.scroll = cx0 - ax + (ax - Cx) * f; panel.panY = cy0 - ay + (ay - Cy) * f; }
    panel[key] = z1; panel.follow = false;
  }
  /**
   * Zoom the system map into a world or a moon, to turn it and read it (back from a moon's view: its planet's); a port:
   * the world it's at, the port picked there (zoomed on in, its own view).
   */
  function focusOn(it) {
    if (!it) return;
    // a world or a moon; a port: the world it's at (the chart's items know theirs; the orrery's, and an aerostat from a
    // bookmark, are found)
    const sc = mapData().scene, port = it.b ? null : portIn(sc, it.id);
    const id = it.id === 'star' || it.kind === 'star' ? null : it.b ? it.id : it.host && it.host.b ? it.host.id : port && port.body ? port.body.id : null;
    if (!id || !sc.byId[id]) return say('Pick a world or a moon to zoom in on', 1.4);
    panel.focus = worldFocus(sc, id, port ? port.id : null);
    if (port) panel.focus.seek = true; // (round the far side, or on the ground, the world turns to bring it round)
    panel.mhold = null;
    sound.play('beep', { k: 0.4 });
  }
  /** In a world's view: into a moon or a port round it, its own view. Whether it went. */
  function zoomInto(id) {
    const F = panel.focus, th = (panel.things || []).find((x) => x.id === id);
    if (!F || !th || th.kind === 'world') return false;
    const next = focusInto(mapData().scene, F, id);
    if (!next) return false;
    panel.focus = next; panel.mhold = null;
    sound.play('beep', { k: 0.4 });
    return true;
  }
  /** Back one level: a moon's view to its planet's, a port's to its world's, a world's to the whole system. */
  function zoomBack() {
    panel.focus = focusBack(panel.focus); panel.mhold = null;
    sound.play('beep', { k: 0.3 });
  }
  /** The chart, each frame: moved about by the right stick, or the arrows with Shift held. */
  function chartStep(dt) {
    const kk = (n) => keys.has(n), sh = kk('Shift');
    mapHoldStep();
    // the triggers zoom (all the way in, a fresh pull of the right one goes into the pick)
    const zIn = caxis('map.zoomIn') - caxis('map.zoomOut');
    if (Math.abs(zIn) > 0.1) {
      const view = mapView(), chart = view === 'chart', hi = chart ? CHART_ZHI : 8, key = chart ? 'czoom' : 'ozoom';
      const full = view === '3d' ? panel.o3 && panel.o3.dist <= (panel.o3.minD || 0) * 1.02 : (panel[key] || 1) >= hi;
      // (the pick as the pull began: what a zoom all the way in goes into, whatever slides by on the way)
      if (panel.rtPick == null) panel.rtPick = ((panel.items || [])[panel.sel || 0] || {}).id ?? null;
      const held = (panel.items || []).find((it) => it.id === panel.rtPick) || (panel.items || [])[panel.sel || 0];
      if (zIn > 0 && full) { if (!panel.rtFocused) { panel.rtFocused = true; focusOn(held); } }
      else {
        // (with the cursor, about the cursor: what's under it stays under it, so the pick doesn't wander)
        const C = panel.cursorOn && panel.cur && panel.cur.dx != null ? panel.cur : null;
        mapZoom(Math.exp(zIn * (view === '3d' ? 2.2 : 1.4) * dt), C && view !== '3d' ? [C.dx, C.dy] : null, held);
      }
    } else { panel.rtFocused = false; panel.rtPick = null; }
    if (mapView() === '3d' && panel.o3) {
      // the 3D view: WASD and the right stick turn the camera round its look-at point; Shift and the arrows and the left stick move it over the system's plane
      const kk2 = (n) => keys.has(n), sh2 = kk2('Shift'), o3 = panel.o3;
      const yawIn = (kk2('d') ? 1 : 0) - (kk2('a') ? 1 : 0) + caxis('map.orbitX');
      const pitchIn = (kk2('w') ? 1 : 0) - (kk2('s') ? 1 : 0) - caxis('map.orbitY');
      const panX = (sh2 ? (kk2('ArrowRight') ? 1 : 0) - (kk2('ArrowLeft') ? 1 : 0) : 0) + caxis('map.moveX'), panY = (sh2 ? (kk2('ArrowUp') ? 1 : 0) - (kk2('ArrowDown') ? 1 : 0) : 0) - caxis('map.moveY');
      o3.yaw += yawIn * 1.6 * dt; o3.pitch = Math.max(-1.45, Math.min(1.45, o3.pitch + pitchIn * 1.2 * dt));
      if (Math.abs(yawIn) + Math.abs(pitchIn) > 0.05) panel.panAt = now(); // (turning moves what's under the reticle too)
      if (Math.abs(panX) + Math.abs(panY) > 0.12 && o3.at) {
        const sp = o3.dist * 0.5 * dt;
        panOrrery(o3, panX * sp, panY * sp);
        o3.at[2] *= Math.exp(-dt * 3); // (over the plane)
      }
      return;
    }
    const x = caxis('map.orbitX') + (sh ? (kk('ArrowRight') ? 1 : 0) - (kk('ArrowLeft') ? 1 : 0) : 0);
    const y = caxis('map.orbitY') + (sh ? (kk('ArrowDown') ? 1 : 0) - (kk('ArrowUp') ? 1 : 0) : 0);
    if (Math.abs(x) + Math.abs(y) < 0.15) return;
    panel.scroll = (panel.scroll || 0) + x * 150 * dt; panel.panY = (panel.panY || 0) + y * 150 * dt;
    panel.follow = false;
  }
  /**
   * A world in focus (or a port), each frame: turned by the held keys and the sticks, zoomed by the triggers; left
   * alone, it turns slowly. In a world's view, zoomed all the way in, a fresh pull of the right trigger goes into the
   * pick (a moon, a port); held out past the farthest, back one level.
   */
  function focusStep(dt) {
    const F = panel.focus;
    if (!F) return;
    const kk = (n) => keys.has(n);
    const lock = F.kind !== 'port', sh = kk('Shift') && lock, ls = lock ? 0 : 1; // (a world's view: the left stick and Shift and the arrows move the view's middle, the cursor locked there; a port's view has none, and its stick turns it)
    const yawIn = (!sh && kk('ArrowRight') || kk('d') ? 1 : 0) - (!sh && kk('ArrowLeft') || kk('a') ? 1 : 0) + caxis('map.orbitX') + ls * caxis('map.moveX');
    const pitchIn = (!sh && kk('ArrowUp') || kk('w') ? 1 : 0) - (!sh && kk('ArrowDown') || kk('s') ? 1 : 0) - caxis('map.orbitY') - ls * caxis('map.moveY');
    if (lock) {
      const panX = (sh ? (kk('ArrowRight') ? 1 : 0) - (kk('ArrowLeft') ? 1 : 0) : 0) + caxis('map.moveX'), panY = (sh ? (kk('ArrowUp') ? 1 : 0) - (kk('ArrowDown') ? 1 : 0) : 0) - caxis('map.moveY');
      if (Math.abs(panX) + Math.abs(panY) > 0.12) { const A = focusAxes(F), k = (140 * dt) / Math.max(20, F.rpx || 60); panFocus(F, v3.add(v3.mul(A.r, panX * k), v3.mul(A.u, panY * k))); }
      if (Math.abs(yawIn) + Math.abs(pitchIn) > 0.05) panel.panAt = now();
    }
    const zIn = caxis('map.zoomIn') - caxis('map.zoomOut');
    mapHoldStep();
    wpHoldStep();
    F.yaw += yawIn * 1.6 * dt;
    F.pitch = Math.max(-1.45, Math.min(1.45, F.pitch + pitchIn * 1.2 * dt));
    if (Math.abs(zIn) > 0.1) {
      // (the pull as it began: its pick, and whether it began zoomed all the way in already)
      const full = (F.zoom || 1) >= ZOOM_HI;
      if (panel.rtPick == null) { panel.rtPick = F.pick ?? null; panel.rtFull = full && zIn > 0; }
      if (zIn > 0 && full && panel.rtFull) { if (!panel.rtFocused) { panel.rtFocused = true; if (zoomInto(panel.rtPick)) return; } }
      else {
        F.zoom = Math.max(ZOOM_LO, Math.min(ZOOM_HI, (F.zoom || 1) * Math.exp(zIn * 1.4 * dt)));
        // held out past the farthest: back one level
        // (one level a pull: the view it goes back to zooms out to its farthest and waits there till the trigger's let go)
        if (zIn < -0.5 && F.zoom <= ZOOM_LO && !panel.outBacked) { F.outT = (F.outT || 0) + dt; if (F.outT > 0.35) { F.outT = 0; panel.outBacked = true; zoomBack(); return; } } else F.outT = 0;
      }
    } else { panel.rtFocused = false; panel.rtPick = null; panel.rtFull = false; panel.outBacked = false; }
    const turning = Math.abs(yawIn) + Math.abs(pitchIn) > 0.05 || (panel.fdrag && panel.fdrag.moved > 3);
    F.idle = turning || Math.abs(zIn) > 0.05 ? 0 : (F.idle || 0) + dt;
    if (turning) F.seek = false;
    if (F.seek && F.seekTo) {
      // the selector's pick round the far side: the world turns to bring it round
      const dy = Math.atan2(Math.sin(F.seekTo.yaw - F.yaw), Math.cos(F.seekTo.yaw - F.yaw)), dp = F.seekTo.pitch - F.pitch, k = Math.min(1, dt * 4);
      F.yaw += dy * k; F.pitch += dp * k;
      if (Math.abs(dy) < 0.02 && Math.abs(dp) < 0.02) F.seek = false;
      F.idle = 0;
    } else if (F.idle > 2.5) F.yaw += 0.12 * dt;
  }
  /** A map key as if no side panel were open (the pad's Y functions work over the filters, route settings and bookmarks too); the panel stays as it was. */
  function mapPlain(k) {
    const P = panel, was = { fp: P.fp, rs: P.rs, bm: P.bm };
    P.fp = P.rs = P.bm = false;
    panelKey(k);
    Object.assign(P, was);
  }
  function panelKey(k) {
    if (panel.kind === 'racing') return hub.key(k); // (the racing hub: src/ui/pilot-racinghub.js)
    if (panel.kind === 'galaxy' && (k === 'Tab' || k === 'shiftTab')) return fpTab(k === 'Tab' ? 1 : -1);
    if (panel.kind === 'galaxy' && (k === 'o' || k === 'i')) return fpOpen(k === 'o' ? 'mode' : 'display');
    if (panel.kind === 'galaxy' && k === 'v') return setGalMapView(); // (the view, whatever side panel is open)
    if (panel.kind === 'galaxy' && (k === 'panelNext' || k === 'panelPrev')) return galPanelStep(k === 'panelNext' ? 1 : -1);
    if (panel.kind === 'galaxy' && k === 'n') { panel.rs = !panel.rs; panel.fp = false; panel.bm = false; return; }
    if (panel.kind === 'galaxy' && panel.rs) {
      // the route settings, over the map's panel: up and down pick a row, Enter sets it (left and right only slide the fastest's longest jump)
      if (k === 'ArrowUp') panel.rsSel = Math.max(0, (panel.rsSel || 0) - 1);
      else if (k === 'ArrowDown') panel.rsSel = Math.min(ROUTE_ROWS.length - 1, (panel.rsSel || 0) + 1);
      else if ((k === 'ArrowLeft' || k === 'ArrowRight') && ROUTE_ROWS[panel.rsSel || 0] === 'maxJump') routeRow(panel.rsSel, k === 'ArrowRight' ? 1 : -1);
      else if (k === 'Enter') routeRow(panel.rsSel || 0);
      else if (k === 'Escape') panel.rs = false;
      else if (k === 'm') { panel.rs = false; panel.bm = true; panel.bmSel = 0; }
      return;
    }
    if (panel.kind === 'galaxy' && panel.bm) {
      // the bookmark list, over the map's panel
      const list = bookmarkList(profile, session.scene.sys.pos);
      panel.bmSel = Math.max(0, Math.min(list.length - 1, panel.bmSel || 0));
      if (k === 'ArrowUp') panel.bmSel = Math.max(0, panel.bmSel - 1);
      else if (k === 'ArrowDown') panel.bmSel = Math.min(Math.max(0, list.length - 1), panel.bmSel + 1);
      else if (k === 'Enter' && list[panel.bmSel]) goBookmark(list[panel.bmSel]);
      else if ((k === 'Delete' || k === 'x' || k === 'b') && list[panel.bmSel]) { removeBookmark(profile, list[panel.bmSel]); say(`Bookmark off: ${list[panel.bmSel].name}`, 1.5); save(); }
      else if (k === 'm' || k === 'Escape') panel.bm = false;
      return;
    }
    if (panel.kind === 'galaxy' && panel.fp) {
      // the filter panels (map mode, display, filters), over the map's: up and down pick a row, Enter switches it, left and right step a picker or slide a slider
      const rows = fpRows(), row = rows[Math.min(rows.length - 1, panel.fpSel || 0)];
      if (k === 'ArrowUp') panel.fpSel = Math.max(0, (panel.fpSel || 0) - 1);
      else if (k === 'ArrowDown') panel.fpSel = Math.min(rows.length - 1, (panel.fpSel || 0) + 1);
      else if (k === 'Enter') fpAct(row, 0);
      else if ((k === 'ArrowLeft' || k === 'ArrowRight') && isValueRow(row)) fpAct(row, k === 'ArrowRight' ? 1 : -1); // (left and right only step a picker or a slider: on a switch they do nothing, A switches it)
      else if (k === 'Escape') panel.fp = false;
      else if (k === 'm') { panel.fp = false; panel.bm = true; panel.bmSel = 0; }
      return;
    }
    if (panel.kind === 'galaxy' && k === 'm') { panel.bm = true; panel.bmSel = 0; panel.fp = false; panel.rs = false; return; }
    if (panel.kind === 'galaxy' && k === 'b') {
      const id = panel.selId;
      if (!id) return say('Pick a star to bookmark', 1.2);
      const s = (panel.gal && panel.gal.stars.find((x) => x.id === id)) || null;
      return mark({ sys: id, sysName: systemName(session.seed, id), pos: s ? s.pos : sysPos(id), id: null, name: systemName(session.seed, id), kind: 'system' });
    }
    if (panel.kind === 'nav' && (k === 'tabNext' || k === 'tabPrev')) { panel.tab = ((panel.tab || 0) + (k === 'tabNext' ? 1 : LEFT_TABS.length - 1)) % LEFT_TABS.length; panel.sel = 0; return; }
    if (panel.kind === 'nav' && panel.act) {
      // a port's menu, from the contacts: request docking, or target it
      if (k === 'ArrowUp') panel.act.sel = Math.max(0, panel.act.sel - 1);
      else if (k === 'ArrowDown') panel.act.sel = Math.min(CONTACT_ACTS.length - 1, panel.act.sel + 1);
      else if (k === 'Enter') { const a = panel.act; panel.act = null; if (a.sel === 0) dockAt(a.id); else setTarget(a.id); }
      else if (k === 'Escape' || k === 'tabNext' || k === 'tabPrev') { panel.act = null; if (k !== 'Escape') return panelKey(k); }
      return;
    }
    if (panel.kind === 'nav' && (panel.tab || 0) > 0) {
      const list = panel.entries || [], it = list[panel.sel];
      if (k === 'Enter' && it && it.port && LEFT_TABS[panel.tab || 0] === 'CONTACTS') { panel.act = { id: it.id, sel: 0 }; return; }
      if (k === 'ArrowUp') panel.sel = Math.max(0, (panel.sel || 0) - 1);
      else if (k === 'ArrowDown') panel.sel = Math.min(Math.max(0, list.length - 1), (panel.sel || 0) + 1);
      else if (k === 'Enter' && it && it.id) { if (it.here === false) say('That mission is in another system', 2); else setTarget(it.id); }
      else if (k === 'Escape' || k === '1') panel = null;
      return;
    }
    if (panel.kind === 'comms') {
      const n = panel.n || 0;
      if (panel.sel == null) panel.sel = n - 1;
      if (k === 'ArrowUp') panel.sel = Math.max(0, panel.sel - 1);
      else if (k === 'ArrowDown') panel.sel = Math.min(Math.max(0, n - 1), panel.sel + 1);
      else if (k === 'Escape') panel = null;
      return;
    }
    if (panel.kind === 'role') {
      const t = panel.tab || 0, list = panel.rows || [], it = list[panel.sel];
      if (k === 'tabNext' || k === 'tabPrev') { panel.tab = (t + (k === 'tabNext' ? 1 : ROLE_TABS.length - 1)) % ROLE_TABS.length; panel.sel = 0; return; }
      // from the rover the helm's switches are to look at
      if (flying === 'rover' && it && ROLE_TABS[t] === 'HELM' && (k === 'Enter' || k === 'ArrowLeft' || k === 'ArrowRight')) return say('From the ship\'s helm: the rover only shows them', 1.6);
      // the helm's switches are A's (Enter's): left and right do nothing on them
      if ((k === 'ArrowLeft' || k === 'ArrowRight') && ROLE_TABS[t] === 'HELM') return;
      if (k === 'ArrowUp') panel.sel = Math.max(0, (panel.sel || 0) - 1);
      else if (k === 'ArrowDown') panel.sel = Math.min(Math.max(0, list.length - 1), (panel.sel || 0) + 1);
      else if (k === 'Escape') panel = null;
      else if ((k === 'Enter' || k === 'ArrowLeft' || k === 'ArrowRight') && it && ROLE_TABS[t] === 'VEHICLES') {
        // the Beetle from the helm: out or back; its kits swapped
        const dir = k === 'ArrowLeft' ? -1 : 1;
        if (it.id === 'roverOut' && k === 'Enter') command('roverOut');
        else if (it.id === 'roverKit') swapBeetle('kit', dir);
        else if (it.id === 'roverRoof') swapBeetle('roof', dir);
      }
      else if (k === 'Enter' && it && ROLE_TABS[t] === 'HELM') {
        if (it.off && it.id === 'roverOut') return say(roverBlocked() || `Land on a world to deploy the ${BEETLE_NAME}`, 2.5);
        if (it.off) return say(it.id === 'launch' ? 'Already flying: launch is for leaving a pad or the ground' : it.id === 'dock' && session.ship.mode === 'docked' ? 'Docked already' : 'Too far to request docking: come within 8 km of the station, or near the settlement', 2);
        const id = it.id;
        if (id === 'launch' || id === 'leave') panel = null;
        command(id);
      }
      return;
    }
    if (panel.kind === 'ship' && panel.fg) return fireGroupKey(k);
    if (panel.kind === 'ship') {
      const t = panel.tab || 0, list = panel.rows || [], it = list[panel.sel];
      if (k === 'tabNext' || k === 'tabPrev') { panel.tab = (t + (k === 'tabNext' ? 1 : RIGHT_TABS.length - 1)) % RIGHT_TABS.length; panel.sel = 0; panel.confirm = null; return; }
      // from the rover the ship's modules, hold and functions are to look at: they're worked from its helm
      if (flying === 'rover' && it && t > 0 && (k === 'Enter' || k === 'ArrowLeft' || k === 'ArrowRight')) return say('From the ship\'s helm: the rover only shows them', 1.6);
      // left and right change the pick's value where it has several (the scanner's range down and up, the fire groups); a switch is A's; up and down move
      if ((k === 'ArrowLeft' || k === 'ArrowRight') && it && RIGHT_TABS[t] === 'FUNCTIONS') {
        if (it.id === 'radarUp') return command(k === 'ArrowLeft' ? 'radarDown' : 'radarUp');
        if (it.id === 'turretMode') return turretMode(k === 'ArrowLeft' ? -1 : 1);
        if (it.id === 'fgMenu') return stepFireGroup(k === 'ArrowLeft' ? -1 : 1);
        if (it.id === 'czSide') return joinSide(session.czSide === 'a' ? (k === 'ArrowRight' ? 'b' : null) : session.czSide === 'b' ? (k === 'ArrowRight' ? null : 'a') : (k === 'ArrowRight' ? 'a' : 'b'));
        return; // (the switches and the plain commands are A's)
      }
      if ((k === 'ArrowLeft' || k === 'ArrowRight') && it && RIGHT_TABS[t] === 'MODULES') return; // (a module's switch is A's)
      if (k === 'ArrowUp') { panel.sel = Math.max(0, (panel.sel || 0) - 1); panel.confirm = null; }
      else if (k === 'ArrowDown') { panel.sel = Math.min(Math.max(0, list.length - 1), (panel.sel || 0) + 1); panel.confirm = null; }
      else if (k === 'Escape' || k === '4') panel = null;
      else if (k === 'Enter' && it) {
        const sh = session.ship;
        if (RIGHT_TABS[t] === 'MODULES') {
          if (!it.canSwitch) return say(`${it.name}: it can't be switched off`, 1.6);
          if (it.id === 'dockpc') return command('dockpc');
          sh.off = { ...(sh.off || {}) }; sh.off[it.id] = !sh.off[it.id];
          sound.play('beep', { k: 0.5 });
          say(`${it.name}: ${sh.off[it.id] ? 'off' : 'on'}${it.id === 'shield' && sh.off.shield ? '. No shields' : it.id === 'shield' ? ': the shields come back up' : ''}`, 2);
        } else if (RIGHT_TABS[t] === 'INVENTORY') {
          if (it.mission) return say('Mission cargo: it goes where the mission says', 1.8);
          if (panel.confirm === it.i && now() < (panel.confirmUntil || 0)) { jettison(it.i); panel.confirm = null; }
          else { panel.confirm = it.i; panel.confirmUntil = now() + 3; }
        } else if (RIGHT_TABS[t] === 'FUNCTIONS') {
          if (it.id === 'rotcorr') { const c = cur(); c.rotCorr = c.rotCorr === false; say(`Rotational correction ${c.rotCorr ? 'on' : 'off'}`, 1.4); }
          else if (it.id === 'fgMenu') { panel.fg = true; panel.sel = 0; panel.top = 0; sound.play('ui'); }
          else if (it.id === 'hpTriggers') { controls.hpTriggers = controls.hpTriggers === false; saveControls(); say(controls.hpTriggers ? 'The fire triggers put the hardpoints out' : 'The hardpoints go out only with X (the triggers fire only once they\'re out)', 2.2); }
          else if (it.id === 'autolevel') { const c = cur(); c.autoLevel = c.autoLevel === false; say(`Automatic leveling ${c.autoLevel ? 'on: near the ground, gear down, the ship levels itself' : 'off: level it yourself'}`, 2); }
          else if (it.id === 'waterland') { const c = cur(); c.waterLanding = !c.waterLanding; say(c.waterLanding ? (floats(c) ? 'Water landing: allowed. Gear down, come down gently onto the sea' : 'Water landing: allowed. This hull does not float') : 'Water landing: off. Over water the ship holds its hover', 3); }
          else if (it.id === 'czSide') joinSide(session.czSide === 'a' ? 'b' : session.czSide === 'b' ? null : 'a');
          else command(it.id);
        }
      }
      return;
    }
    if ((panel.kind === 'map' || panel.kind === 'nav') && k === 'bookmark') {
      const list = panel.kind === 'nav' ? panel.entries || [] : panel.items || [], it = panel.kind === 'map' && panel.focus ? list.find((x) => x.id === (panel.focus.pick || panel.focus.id)) || ((panel.things || []).find((x) => x.id === panel.focus.pick) || {}).item : list[panel.sel];
      if (!it) return;
      if (panel.kind === 'nav' && !['star', 'planet', 'moon', 'station', 'settlement'].includes(it.kind)) return say('Only worlds, stars and ports can be bookmarked', 1.6);
      return mark(itemMark(panel.sysId || session.scene.sys.id, it));
    }
    if (panel.kind === 'galaxy') {
      // up and down step through the stars nearest the middle of the map, nearest first
      const list = panel.gal ? panel.gal.stars : [], cam = panel.cam;
      if ((k === 'ArrowUp' || k === 'ArrowDown') && list.length && cam) {
        // nearest first from where the stepping began (the camera follows each pick, so not from where it is now)
        const from = panel.stepFrom || (panel.stepFrom = cam.focus.slice());
        const order = list.map((s, i) => [i, Math.hypot(s.pos[0] - from[0], s.pos[1] - from[1], s.pos[2] - from[2])]).sort((a, b) => a[1] - b[1]).slice(0, 40).map(([i]) => i);
        const at = order.indexOf(panel.sel), next = list[at < 0 ? order[0] : order[(at + (k === 'ArrowDown' ? 1 : order.length - 1)) % order.length]];
        panel.selId = next.id;
        centerOn(next);
      } else if (k === 'Enter' && list[panel.sel]) startHold(list[panel.sel], 'key'); // (held a second: the route)
      else if (k === 'Escape' || k === '3') panel = null;
      else if ((k === 'h' || k === 'Home') && cam) { mapGo(focusFor(session.scene.sys.pos, session.scene.sys.id === 'real:sol'), 10, session.scene.sys.id === 'real:sol'); say('The map: back to where you are', 1.2); }
      else if ((k === '+' || k === '=') && cam) { cam.dist = Math.max(3, cam.dist / 1.4); cam.distTarget = null; cam.fly = null; }
      else if ((k === '-' || k === '_') && cam) { cam.dist = Math.min(MAP_FAR_MW, cam.dist * 1.4); cam.distTarget = null; cam.fly = null; }
      else if (k === 'Delete' || k === 'x') clearRoute();
      else if (k === '2') { const id = panel.selId || session.scene.sys.id; const back = panel; panel = { kind: 'map', sel: 0, sysId: id, sysName: systemName(session.seed, id), back }; }
      return;
    }
    if (panel.kind === 'map' && k !== 'bookmark') {
      const list = panel.items || [], other = panel.sysId && panel.sysId !== session.scene.sys.id;
      if (panel.focus) {
        // a world in focus (or a port): the arrows (held) turn it; + and - zoom; Q and E step the selector over the
        // world, its settlements, its station, its moons (round the far side, the world turns to bring the pick round);
        // Enter targets the pick; Space, or zooming on in all the way, goes into a moon or a port picked (its own view);
        // Escape, or zooming on out, back one level (a moon's view to its planet's, a port's to its world's, a world's
        // to the whole system)
        const F = panel.focus, things = panel.things || [], at = Math.max(0, things.findIndex((th) => th.id === F.pick)), pick = things[at];
        const into = F.kind !== 'port' && pick && pick.kind !== 'world';
        if (k === 'Escape' || k === 'Backspace') zoomBack();
        else if (k === '2') panel = panel.back || null;
        else if ((k === 'tabNext' || k === 'tabPrev') && things.length > 1) { F.pick = things[(at + (k === 'tabNext' ? 1 : things.length - 1)) % things.length].id; F.seek = true; sound.play('beep', { k: 0.3 }); }
        else if (k === ' ' && into) zoomInto(pick.id);
        else if (k === '+' || k === '=' || k === ' ') { if ((F.zoom || 1) >= ZOOM_HI && into) zoomInto(pick.id); else F.zoom = Math.min(ZOOM_HI, (F.zoom || 1) * 1.25); }
        else if (k === '-' || k === '_') { if ((F.zoom || 1) <= ZOOM_LO + 0.02) zoomBack(); else F.zoom = Math.max(ZOOM_LO, (F.zoom || 1) / 1.25); }
        else if (k === 'z' && F.kind !== 'port') { profile.mapGrid = profile.mapGrid !== true; say(`Latitude and longitude lines ${profile.mapGrid ? 'shown' : 'hidden'}`, 1.4); save(); } // (a world's view: its graticule, kept with the record)
        else if (k === 'Enter') startMapHold(pick ? { id: pick.id, name: pick.name, kind: pick.kind } : { id: F.id, name: (session.scene.byId[F.id] || {}).name || '' });
        return;
      }
      if (k === 'tabNext' || k === 'tabPrev' || k === 'v') {
        // the other view, on the same pick
        profile.mapView = MAP_VIEWS[(MAP_VIEWS.indexOf(mapView()) + (k === 'tabPrev' ? MAP_VIEWS.length - 1 : 1)) % MAP_VIEWS.length]; panel.follow = true; // (another view: its camera on the pick)
        panel.wantId = list[panel.sel] ? list[panel.sel].id : null; panel.scroll = null; panel.panY = null;
        sound.play('beep', { k: 0.35 });
        return;
      }
      if (k === 'z') { if (mapView() === '3d') { profile.mapHz = profile.mapHz === false; say(`Habitable zone ${profile.mapHz === false ? 'hidden' : 'shown'}`, 1.4); save(); } return; } // (the 3D orrery's habitable zone band, shown unless switched off)
      if (k.startsWith('Arrow')) panel.follow = true; // (a pick by the keys: the chart brings it into view)
      const listed = mapView() !== 'chart'; // (the orrery and the 3D view: a list, stepped through)
      if (listed && (k === 'ArrowUp' || k === 'ArrowLeft')) panel.sel = Math.max(0, (panel.sel || 0) - 1);
      else if (listed && (k === 'ArrowDown' || k === 'ArrowRight')) panel.sel = Math.min(list.length - 1, (panel.sel || 0) + 1);
      else if (k === 'ArrowUp' || k === 'ArrowDown' || k === 'ArrowLeft' || k === 'ArrowRight') panel.sel = stepSel(list, panel.sel || 0, k);
      else if (k === ' ' || k === 'f') focusOn(list[panel.sel]);
      else if (k === '+' || k === '=' || k === '-' || k === '_') mapZoom(k === '+' || k === '=' ? 1.25 : 0.8, null, null, true);
      else if (k === 'Enter' && list[panel.sel]) { const it = list[panel.sel]; if (it.kind === 'companion') say('The companion is too far to fly to', 2); else if (it.kind === 'belt') { const c = other ? null : nearestCluster(session.scene, it.id, W(session.ship).p); if (c) startMapHold({ id: c.id, name: c.name, kind: 'signal' }); else say(other ? 'Plot to the system first: its belts are found once you\'re there' : 'No clusters found in that belt', 2); } else startMapHold(it); }
      else if (k === 'Escape' || k === '2') panel = panel.back || null; // from the galaxy map: back to it
      return;
    }
    if (panel.kind === 'nav' || panel.kind === 'map') {
      const list = panel.kind === 'nav' ? panel.entries || [] : panel.items || [];
      if (k === 'ArrowUp') panel.sel = Math.max(0, (panel.sel || 0) - 1);
      else if (k === 'ArrowDown') panel.sel = Math.min(list.length - 1, (panel.sel || 0) + 1);
      else if (k === 'Enter' && list[panel.sel]) { if (panel.sysId && panel.sysId !== session.scene.sys.id) say('That system is a jump away: plot a route to it on the galaxy map', 2.5); else setTarget(list[panel.sel].id); }
      else if (k === 'Escape' || (k === '1' && panel.kind === 'nav') || (k === '2' && panel.kind === 'map')) panel = panel.back || null; // from the galaxy map: back to it
      return;
    }
    // services
    const svc = services();
    if (k === 'tabNext' || k === 'tabPrev') { panel.tab = (panel.tab + (k === 'tabNext' ? 1 : TABS.length - 1)) % TABS.length; panel.focus = 'menu'; panel.sel = 0; return; }
    if (panel.focus === 'menu') {
      if (k === 'ArrowUp') panel.tab = (panel.tab + TABS.length - 1) % TABS.length;
      else if (k === 'ArrowDown') panel.tab = (panel.tab + 1) % TABS.length;
      else if (k === 'Escape') panel = null;
      else if (k === 'Enter' || k === 'ArrowRight') {
        const tab = TABS[panel.tab];
        if (tab === 'CARTOGRAPHICS') { if (!svc.carto) note('No cartographers at a settlement: a station has them'); else { const n = sellData(profile, bodyType), cut = crewCut(n); note(n > 0 ? `Exploration data sold: ${n.toLocaleString('en-US')} cr${shareNote(cut)}` : 'No exploration data to sell'); if (n > 0) { sound.play('beep', { k: 0.8 }); save(); } } return; }
        if (tab === 'MISSIONS' || tab === 'HAND IN' || tab === 'ACTIVE' || tab === 'OUTFIT' || tab === 'SHIPYARD' || tab === 'YOUR SHIPS' || tab === 'MARKET' || tab === 'CREW') { panel.focus = 'list'; panel.sel = 0; panel.confirm = null; }
        // (refueling, repairs, the concourse and launching: what the docked menu does too)
        else if (tab === 'REFUEL') note(refuelHere());
        else if (tab === 'REPAIR') note(repairHere());
        else if (tab === 'ROVER') note(buyRoverHere());
        else if (tab === 'CONCOURSE') { const r = disembarkHere(); if (r) note(r); } // up from the helm and down the gangway: the station's concourse
        else if (tab === 'LAUNCH' && flying === 'kiosk') note('Back aboard first: the gangway is at the pad gate');
        else if (tab === 'LAUNCH') launchHere();
      }
      return;
    }
    if (TABS[panel.tab] === 'MARKET') {
      const rows = svc.market, it = rows[panel.sel];
      if (k === 'ArrowUp') panel.sel = Math.max(0, panel.sel - 1);
      else if (k === 'ArrowDown') panel.sel = Math.min(Math.max(0, rows.length - 1), panel.sel + 1);
      else if (k === 'ArrowLeft' || k === 'Escape') panel.focus = 'menu';
      else if (it && k === 'Enter') { const m = buyOne(profile, it, cargoMax()); if (m.startsWith('Bought')) { session.bought.n[it.name] = (session.bought.n[it.name] || 0) + 1; sound.play('beep', { k: 0.4 }); } note(m); save(); }
      else if (it && (k === 'Delete' || k === 'sell')) { const r = sellOne(profile, it), cut = r.profit > 0 ? crewCut(r.profit) : 0; note(r.msg + shareNote(cut)); if (r.profit != null) sound.play('beep', { k: 0.55 }); save(); }
      return;
    }
    if (TABS[panel.tab] === 'CREW') {
      if (!svc.crew) { if (k === 'ArrowLeft' || k === 'Escape') panel.focus = 'menu'; return; }
      const rows = svc.crew.rows, it = rows[panel.sel];
      const sure = () => panel.confirm === it.key && now() < (panel.confirmUntil || 0);
      if (k === 'ArrowUp') { panel.sel = Math.max(0, panel.sel - 1); panel.confirm = null; }
      else if (k === 'ArrowDown') { panel.sel = Math.min(rows.length - 1, panel.sel + 1); panel.confirm = null; }
      else if (k === 'ArrowLeft' || k === 'Escape') panel.focus = 'menu';
      else if (it && k === 'Enter' && it.kind === 'hire') {
        if (sure()) { panel.confirm = null; const msg = hire(profile, it.rec); note(msg); if (msg.startsWith('Signed')) { sound.play('clamp', { k: 0.5 }); crewChanged(); save(); comm(it.rec.name, it.rec.lines[0]); } }
        else if ((profile.crew || []).length >= MAX_CREW) note(`A full crew already (${MAX_CREW}): let someone go first`);
        else if (profile.credits < it.rec.fee) note(`Not enough credits: ${it.rec.fee.toLocaleString('en-US')} cr`);
        else { panel.confirm = it.key; panel.confirmUntil = now() + 3; note(`Enter again to sign on ${it.rec.name} for ${it.rec.fee.toLocaleString('en-US')} cr and ${it.rec.share}%`); }
      } else if (it && (k === 'Delete' || k === 'Backspace' || k === 'sell') && it.kind === 'mine') {
        if (sure()) { panel.confirm = null; note(dismiss(profile, it.rec.id)); panel.sel = 0; crewChanged(); save(); }
        else { panel.confirm = it.key; panel.confirmUntil = now() + 3; note(`Delete again to let ${it.rec.name} go (the fee isn't paid back)`); }
      }
      return;
    }
    if (TABS[panel.tab] === 'SHIPYARD') {
      if (!svc.yard) { if (k === 'ArrowLeft' || k === 'Escape') panel.focus = 'menu'; return; }
      const rows = svc.yard.rows, it = rows[panel.sel];
      if (k === 'ArrowUp') { panel.sel = Math.max(0, panel.sel - 1); panel.confirm = null; }
      else if (k === 'ArrowDown') { panel.sel = Math.min(rows.length - 1, panel.sel + 1); panel.confirm = null; }
      else if (k === 'ArrowLeft' || k === 'Escape') panel.focus = 'menu';
      else if (it && k === 'Enter' && it.kind === 'buy') {
        // a big purchase: Enter twice
        if (panel.confirm === it.key && now() < (panel.confirmUntil || 0)) {
          panel.confirm = null;
          const msg = buyShip(profile, it.type.id, portHere());
          note(msg);
          if (msg.startsWith('Bought')) { replaceShip(); comm(svc.port.name, `Your ${it.type.name} is on pad ${session.ship.dock}. Fly her well.`); }
        } else if (profile.credits < it.type.price) note(`Not enough credits: ${it.type.price.toLocaleString('en-US')} cr`);
        else { panel.confirm = it.key; panel.confirmUntil = now() + 3; note(`Enter again to buy the ${it.type.name} for ${it.type.price.toLocaleString('en-US')} cr`); }
      } else if (it && k === 'Enter' && it.kind === 'plan') {
        // on a payment plan: Enter twice, for the terms
        const q = it.q;
        if (profile.plan) note(`You already have a plan with ${profile.plan.issuer.name}: pay it off first`);
        else if (profile.credits < q.down) note(`Not enough for the down payment: ${q.down.toLocaleString('en-US')} cr`);
        else if (panel.confirm === it.key && now() < (panel.confirmUntil || 0)) {
          panel.confirm = null;
          const msg = buyOnPlan(profile, it.type.id, { ...portHere(), name: svc.port.name, faction: svc.port.faction }, wallNow());
          if (profile.plan) profile.plan.real = true;
          note(msg.split('. ')[0]);
          if (msg.startsWith('Bought')) { replaceShip(); comm(svc.port.name, `Your ${it.type.name} is on pad ${session.ship.dock}. ${q.owed.toLocaleString('en-US')} cr owed, ${(PLAN.rate * 100).toFixed(1)}% a day, ${PLAN.term / PLAN_DAY} days. Do not make us come and find you.`); }
        } else { panel.confirm = it.key; panel.confirmUntil = now() + 4; note(`Enter again: ${q.down.toLocaleString('en-US')} cr down, ${q.owed.toLocaleString('en-US')} cr owed at ${(PLAN.rate * 100).toFixed(1)}% a day, ${PLAN.term / PLAN_DAY} days to pay`); }
      } else if (it && k === 'Enter' && it.kind === 'pay') {
        if (panel.confirm === it.key && now() < (panel.confirmUntil || 0)) { panel.confirm = null; note(payPlan(profile, planClock())); sound.play('beep', { k: 0.6 }); save(); panel.sel = 0; }
        else if (profile.credits <= 0) note('Nothing to pay with');
        else { panel.confirm = it.key; panel.confirmUntil = now() + 3; note(`Enter again to pay ${Math.min(profile.credits, profile.plan.owed).toLocaleString('en-US')} cr toward the plan`); }
      } else if (it && k === 'Enter' && it.kind === 'stored') { note(switchShip(profile, it.rec.id, portHere())); replaceShip(); panel.sel = 0; }
      else if (it && (k === 'Delete' || k === 'Backspace') && it.kind === 'stored' && profile.plan && profile.plan.shipId === it.rec.id) note('Still on a payment plan: pay it off before you sell it');
      else if (it && (k === 'Delete' || k === 'Backspace') && it.kind === 'stored') {
        if (panel.confirm === it.key && now() < (panel.confirmUntil || 0)) { panel.confirm = null; note(sellShip(profile, it.rec.id, portHere())); panel.sel = 0; save(); }
        else { panel.confirm = it.key; panel.confirmUntil = now() + 3; note(it.type.id !== 'survey' ? `Delete again to sell the ${shipName(it.rec)} for ${Math.round(it.type.price * 0.8).toLocaleString('en-US')} cr` : 'The survey ship is not yours to sell'); }
      }
      return;
    }
    if (TABS[panel.tab] === 'YOUR SHIPS') {
      const rows = svc.fleet ? svc.fleet.rows : [], it = rows[panel.sel];
      if (k === 'ArrowUp') { panel.sel = Math.max(0, panel.sel - 1); panel.confirm = null; }
      else if (k === 'ArrowDown') { panel.sel = Math.min(Math.max(0, rows.length - 1), panel.sel + 1); panel.confirm = null; }
      else if (k === 'ArrowLeft' || k === 'Escape') panel.focus = 'menu';
      else if (!svc.fleet) note('No shipyard at a settlement: a station has one');
      else if (it && k === 'Enter' && it.kind === 'flown') note(`You're flying the ${shipName(it.rec)}`);
      else if (it && k === 'Enter' && it.kind === 'coming') note(`The ${shipName(it.rec)} is on its way: ${it.right}`);
      else if (it && k === 'Enter' && it.kind === 'stored') { note(switchShip(profile, it.rec.id, portHere())); replaceShip(); panel.sel = 0; }
      else if (it && k === 'Enter' && it.kind === 'away') {
        // sent for: Enter twice, for the fee and the time
        if (panel.confirm === it.key && now() < (panel.confirmUntil || 0)) { panel.confirm = null; const msg = transferShip(profile, it.rec.id, portHere(), it.ly, wallNow()); note(msg); if (msg.startsWith('Transfer')) { sound.play('beep', { k: 0.6 }); save(); } }
        else if (profile.credits < it.cost) note(`Not enough credits: bringing it here costs ${it.cost.toLocaleString('en-US')} cr`);
        else { panel.confirm = it.key; panel.confirmUntil = now() + 4; note(`Enter again to bring the ${shipName(it.rec)} here: ${it.cost.toLocaleString('en-US')} cr, ${Math.ceil(it.time / 60)} min`); }
      } else if (it && (k === 'Delete' || k === 'Backspace') && it.kind === 'stored' && profile.plan && profile.plan.shipId === it.rec.id) note('Still on a payment plan: pay it off before you sell it');
      else if (it && (k === 'Delete' || k === 'Backspace') && it.kind === 'stored') {
        if (panel.confirm === it.key && now() < (panel.confirmUntil || 0)) { panel.confirm = null; note(sellShip(profile, it.rec.id, portHere())); panel.sel = 0; save(); }
        else { panel.confirm = it.key; panel.confirmUntil = now() + 3; note(it.type.id !== 'survey' ? `Delete again to sell the ${shipName(it.rec)} for ${Math.round(it.type.price * 0.8).toLocaleString('en-US')} cr` : 'The survey ship is not yours to sell'); }
      } else if (it && (k === 'Delete' || k === 'Backspace')) note('Only a ship stored here can be sold');
      return;
    }
    if (TABS[panel.tab] === 'OUTFIT') {
      // the folders (outfitmenu.js): the keys, the d-pad (up, down, left back, right in), A and B all come here as these keys
      const ctx = outfitCtx(), nav = panel.out || (panel.out = newNav());
      let key = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'back', Escape: 'back', Enter: 'choose' }[k];
      if (k === 'ArrowRight') { const row = outfitView(nav, ctx).rows[panel.sel]; if (row && row.kind === 'folder') key = 'choose'; }
      if (!key) return;
      const r = outfitNav(nav, key, ctx, panel.sel);
      if (r.exit) { panel.focus = 'menu'; return; }
      panel.out = r.nav; panel.sel = r.sel; panel.top = 0; panel.confirm = null;
      if (r.note) note(r.note);
      if (r.act) outfitAct(r.act, ctx);
      return;
    }
    const list = TABS[panel.tab] === 'MISSIONS' ? svc.board : TABS[panel.tab] === 'HAND IN' ? svc.ready : svc.active;
    if (k === 'ArrowUp') panel.sel = Math.max(0, panel.sel - 1);
    else if (k === 'ArrowDown') panel.sel = Math.min(Math.max(0, list.length - 1), panel.sel + 1);
    else if (k === 'ArrowLeft' || k === 'Escape') panel.focus = 'menu';
    else if (k === 'ArrowRight' && TABS[panel.tab] === 'MISSIONS' && list[panel.sel] && list[panel.sel].kind === 'race') {
      // (a race's craft: the placeholder, the racer, the saucer, round; kept for the next entry)
      profile.raceCraft = cycleCraft(craftId(profile.raceCraft || DEFAULT_CRAFT)); save(); note(`Craft: ${craftLabel(profile.raceCraft)}`);
    } else if (k === 'Enter' && list[panel.sel]) {
      if (TABS[panel.tab] === 'MISSIONS') note(accept(list[panel.sel]));
      else if (TABS[panel.tab] === 'HAND IN') { complete(list[panel.sel]); panel.sel = 0; }
      else {
        const m = list[panel.sel];
        if (missionHere(m)) { setTarget(`mission:${m.id}`); note(`Target: ${m.title}`); }
        else {
          // in another system: the route there, on the galaxy map
          const to = m.kind === 'delivery' ? m.dest.system : m.system, st = starById(session.seed, to, data.space);
          if (st) { setJump({ id: to, pos: st.pos, cls: st.cls, name: systemName(session.seed, to) }); note(`Route plotted to ${systemName(session.seed, to)}`); }
          else note('That one is in another system');
        }
      }
    } else if ((k === 'Delete' || k === 'Backspace') && TABS[panel.tab] === 'ACTIVE' && list[panel.sel]) {
      const m = list[panel.sel];
      dropMissionCargo(m);
      profile.missions = profile.missions.filter((x) => x !== m); profile.failed++; adjustStanding(profile, m.issuer.faction, -1);
      note(`Abandoned: ${m.title}`); save();
    }
  }

  /** A controller's buttons, as the keys they stand for (see gamepad.js for the layout). */
  function padButtons() {
    if (!flying || !pad.connected || (!session && !mm)) return;
    if (pad.pressed.size || (pad.repeat && pad.repeat.size) || pad.nav()) ptrMouse.active = false; // (a pad button or the stick: the pointer hides)
    if (flying === 'menu') {
      // the main menu, as the pause screen: the D-pad or the stick (held, again and again), A (or Start) to choose, B back
      const n = pad.nav();
      if (n) menuNav(n);
      if (pad.tap(BTN.A) || pad.tap(BTN.START)) { pad.consume(BTN.A); pad.consume(BTN.START); menuNav('Enter'); }
      else if (pad.tap(BTN.B)) { pad.consume(BTN.B); menuNav('Escape'); }
      return;
    }
    if (flying === 'controls') {
      if (controlsInput(ctlUi, now()) === 'close') { flying = backTo(); pad.consume(BTN.A); pad.consume(BTN.B); pad.consume(BTN.START); }
      return;
    }
    if (flying === 'bench') { // (the in-game benchmark: A opens the report's folder when it is over, B or Start cancels it or leaves)
      if (pad.tap(BTN.A)) { pad.consume(BTN.A); benchKey('Enter'); }
      else if (pad.tap(BTN.B) || pad.tap(BTN.START)) { pad.consume(BTN.B); pad.consume(BTN.START); benchKey('Escape'); }
      return;
    }
    if (flying === 'options' || flying === 'graphics' || flying === 'audio' || flying === 'optmenu') {
      const key = flying === 'options' ? optionsKey : flying === 'audio' ? audioDo : flying === 'optmenu' ? hubKey : graphicsKey, n = pad.nav();
      if (n) key(n);
      if (pad.tap(BTN.A)) { pad.consume(BTN.A); key('Enter'); }
      else if (pad.tap(BTN.B) || pad.tap(BTN.START)) { pad.consume(BTN.B); pad.consume(BTN.START); key('Escape'); }
      return;
    }
    if (flying === 'pause') {
      const n = pad.nav();
      if (n) pauseKey(n);
      if (pad.tap(BTN.A)) { pad.consume(BTN.A); pauseKey('Enter'); }
      else if (pad.tap(BTN.B) || pad.tap(BTN.START)) { pad.consume(BTN.B); pad.consume(BTN.START); pauseKey('Escape'); }
      return;
    }
    const c = session[flying];
    if (!c && flying !== 'kiosk') return;
    if (session.fcam && c) return camPad(c);
    if (panel && panel.kind === 'fss') {
      if (ctap('fss.resolve')) fssKey(' ');
      if (ctap('fss.target')) fssKey('target');
      if (ctap('fss.help')) fssKey('help');
      if (ctap('fss.close') || ctap('ship.fss')) fssKey('Escape');
      return;
    }
    if (panel && panel.kind === 'galaxy') {
      if (panel.search) return searchPad();
      if (ctap('map.search')) return openSearch();
      if (ctap('map.vertical')) { panel.vert = !panel.vert; say(panel.vert ? 'Move stick: up and down moves vertically' : 'Move stick: forward and back again', 1.5); }
      if (ctap('map.recenter')) mapPlain('h');
      if (ctap('map.sysmap')) { mapPlain('2'); return; }
      // the Y combos (view, bookmarks, clear route) work with a side panel open too: they come before the panels' own D-pad
      // steps, which would otherwise take the combo's D-pad press (Y+D-DOWN moved the panel's row) or never reach it
      if (ctap('map.clearRoute')) { clearRoute(); return; }
      if (ctap('map.bookmarks')) { panelKey('m'); return; }
      if (ctap('map.view')) setGalMapView();
      // the bumpers step through the side panels: none, the route settings, the filters (RB on, LB back)
      if (ctap('map.filters')) galPanelStep(1);
      if (ctap('map.route')) galPanelStep(-1);
      if (panel.rs) {
        // the route settings: the D-pad up and down, A to set, B to close them
        for (const [id, kk] of [['menu.up', 'ArrowUp'], ['menu.down', 'ArrowDown'], ['menu.left', 'ArrowLeft'], ['menu.right', 'ArrowRight'], ['map.choose', 'Enter'], ['map.back', 'Escape']]) if (id.startsWith('menu.') ? cnav(id) : ctap(id)) panelKey(kk);
        return;
      }
      if (panel.fp) {
        // the filter panel: the D-pad up and down, left and right to slide, A to switch, B to close it
        for (const [id, kk] of [['menu.up', 'ArrowUp'], ['menu.down', 'ArrowDown'], ['menu.left', 'ArrowLeft'], ['menu.right', 'ArrowRight'], ['map.choose', 'Enter'], ['map.back', 'Escape']]) if (id.startsWith('menu.') ? cnav(id) : ctap(id)) panelKey(kk);
        return;
      }
      if (panel.bm) {
        // the bookmark list: up and down, A to go, B to close it
        if (cnav('menu.up')) panelKey('ArrowUp');
        if (cnav('menu.down')) panelKey('ArrowDown');
        if (ctap('map.choose')) panelKey('Enter');
        if (ctap('map.bookmark')) panelKey('Delete');
        if (ctap('map.back')) panelKey('Escape');
        return;
      }
      if (ctap('map.bookmark')) panelKey('b');
      if (ctap('map.choose')) mapPick(...((panel.gal && panel.gal.center) || [106, 96]), 'pad');
      if (cnav('menu.up')) panelKey('ArrowUp');
      if (cnav('menu.down')) panelKey('ArrowDown');
      if (ctap('map.jump')) { panel = null; command('jump'); return; }
      if (ctap('map.back')) panel = null;
      return;
    }
    if (panel) {
      // the menus' bindings, and a flick of the left stick (not on the system map, where the left stick moves the cursor:
      // a flick there stepped the pick along the chart's tree under it, and the cursor jumped after it)
      if (panel.kind === 'map' && panel.wp) { wpPad(); return; }
      if (panel.kind === 'map' && panel.focus && panel.focus.kind !== 'port' && ctap('menu.waypoint')) startWpHold('pad');
      const flick = panel.kind === 'map' ? null : pad.flick;
      const n = cnav('menu.up') ? 'ArrowUp' : cnav('menu.down') ? 'ArrowDown' : cnav('menu.left') ? 'ArrowLeft' : cnav('menu.right') ? 'ArrowRight' : flick ? { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' }[flick] : null;
      if (n) onKey(n);
      if (ctap('menu.choose')) onKey('Enter');
      if (ctap('menu.back')) onKey('Escape');
      if (panel && panel.kind === 'map' && (panel.focus ? panel.focus.kind !== 'port' : mapView() === '3d') && ctap('map.view')) panelKey('z'); // (the habitable zone band, on or off)
      if (ctap('menu.tabNext')) onKey('e');
      if (ctap('menu.tabPrev')) onKey('q');
      if (ctap('menu.bookmark') && panel && (panel.kind === 'map' || (panel.kind === 'nav' && !(panel.tab > 0)))) panelKey('bookmark');
      if (ctap('menu.bookmark') && panel && panel.kind === 'services' && TABS[panel.tab] === 'MARKET' && panel.focus === 'list') panelKey('sell');
      return;
    }
    // the docked menu up: the D-pad steps through it (alone: with B, X or Y held it's the ship's combo) and the menu's
    // choose button does the pick, on its release if nothing was made a combo with it (A with the D-pad still cycles the
    // targets); the ship's own functions on those buttons alone (the D-pad's power, target ahead) give way to it meanwhile
    if (c === session.ship && dockLive()) {
      const nav = [['menu.up', 'up'], ['menu.down', 'down'], ['menu.left', 'left'], ['menu.right', 'right']];
      const lone = (id) => [controls.bind[id], controls.bind2[id]].filter((b) => b && !(b.mods && b.mods.length) && b.mod == null).map((b) => b.b);
      const navB = new Set(nav.flatMap(([id]) => lone(id))), chooseB = lone('menu.choose'), mine = new Set([...navB, ...chooseB]);
      for (const [id, cmd] of CMDS.ship) {
        if (lone(id).some((b) => mine.has(b))) continue;
        if (ctap(id)) { command(cmd); if (!session || flying !== 'ship' || !dockLive()) return; }
      }
      if ([...pad.held].every((b) => navB.has(b))) for (const [id, kk] of nav) if (cnav(id)) dockKey(kk);
      if (chooseB.some((b) => pad.released.has(b) && !pad.usedAsMod.has(b) && performance.now() - (pad.pressedAt[b] ?? 0) < WHEEL_S * 1000)) dockKey('choose');
      return;
    }
    // each function through its binding (a button or a combo): the command it stands for
    const map = CMDS[placeOf(c)];
    for (const [id, cmd] of map) if (ctap(id)) { command(cmd); if (!session || flying === 'pause') return; }
    if (c.kind === 'suit') { if (ctap('suit.jump')) pending.hop = true; if (ctap('suit.run')) c.sprint = !c.sprint; }
  }
  /** Whether a menu or a map is open (the mouse is the pointer there: no capture, the game's own cursor showing). */
  // (the docked menu too: its pointer, until free look; and the click that chose on it isn't one to capture the mouse
  // with, for walking or flying, once it's gone)
  const menuOpen = () => !!((mm && PAUSED.includes(flying)) || (session && ((panel && ['map', 'galaxy', 'services', 'racing', 'fss'].includes(panel.kind)) || PAUSED.includes(flying) || dockLive() || now() - (dock.clickAt ?? -9) < 0.4)));
  hooks.menuOpen = menuOpen;
  hooks.tick = (dt) => {
    document.body.classList.toggle('flying', MINE.includes(flying));
    const m = menuOpen();
    document.body.classList.toggle('menu', m);
    document.body.classList.toggle('menuptr', PAUSED.includes(flying)); // (the menus and option screens: their own morphing pointer, not the arrow)
    // the game held still under the main menu, the pause screen or a screen off them: the walk's touch controls out of
    // the way of the menu's own taps (walk.js, body.paused)
    document.body.classList.toggle('paused', PAUSED.includes(flying));
    if (m && document.pointerLockElement === canvas && document.exitPointerLock) document.exitPointerLock();
    padButtons();
    keyRepeatStep();
    // the pause screen and the screens off it hold the game still: the flight, and the maps' own motion
    const held = PAUSED.includes(flying);
    if (session && panel && panel.kind === 'galaxy' && !held) mapStep(dt);
    if (session && panel && panel.kind === 'fss' && flying === 'ship') fssStep(dt);
    if (session && panel && panel.kind === 'map' && panel.focus && !held) focusStep(dt);
    else if (session && panel && panel.kind === 'map' && !panel.focus && !held) chartStep(dt);
    if (subcamAsk != null && session && walk.view && walk.on && !held && !panel && flying) { const d = subcamAsk; subcamAsk = null; devSubCam(d); } // (?subcam=<m>: the free camera under the sea, once)
    if (session && walk.view && walk.on && !held) { if (session.fcam) fcamStep(dt); else step(dt); } // (the free camera roams with the game held still)
    if (siteRun.here() && walk.on && !flying) siteRun.tick(dt);
    if (walk.on && inInterior()) cabinPose(dt);
    if (game && session && now() - flightAt > 5) save();
    sounds(dt);
    haptics.hold(held); haptics.step(dt); // (the rumble: held still under the pause and the menus, but for TEST RUMBLE)
  };
  /** What's to be heard this frame: the drive, the guns, the hits, the changes of mode, and the music's mood. */
  function sounds(dt) {
    if (audio && audio.ctx && !sound.ctx) { sound.attach(audio.ctx, audio.master, audio.levels); audio.onChange((a) => sound.setLevels(a.levels)); }
    // (no audio yet, or none: the sound calls do nothing, and the rumble goes on)
    if (!session) { sound.update({ active: false }, dt); feel.stop(); return; }
    const sc = session.scene, sh = session.ship, me = (flying && session[flying]) || sh, here = W(me).p;
    // the ship's changes of mode
    if (lastMode !== sh.mode) {
      if (lastMode === 'normal' && sh.mode === 'gravity') sound.play('scIn');
      else if (lastMode === 'gravity' && (sh.mode === 'normal' || sh.mode === 'glide')) sound.play('drop');
      else if (lastMode === 'glide' && sh.mode === 'normal') sound.play('drop', { k: 0.5 });
      else if (sh.mode === 'hyper') sound.play('jump');
      else if (lastMode === 'hyper') sound.play('arrive');
      else if (sh.mode === 'docked' && lastMode === 'normal') sound.play('clamp');
      else if (sh.mode === 'landed' && lastMode === 'normal') sound.play('gear');
      lastMode = sh.mode;
    }
    // a Vesper Ray's contact call, now and then, from the nearest calling within a couple of km; a Knockbell's knock (each
    // of its two snaps), through the hull, from one within a few hundred meters
    if (session.fauna && session.fauna.length) {
      const calls = (sp) => session.fauna.filter((r) => r.sp === sp && r.calling).map((r) => ({ r, d: faunaDist(r, here) })).sort((a, b) => a.d - b.d)[0];
      const cl = calls('vesper'), key = cl && `${cl.r.group}:${Math.floor(session.t / 11)}`;
      if (cl && cl.d < 2.5 && session.rayHeard !== key) { session.rayHeard = key; sound.play('rayCall', { k: Math.min(1, 0.25 + 0.6 / Math.max(0.1, cl.d)) }); }
      const kb = calls('knockbell'), kkey = kb && `${kb.r.id}:${kb.r.callAt}`;
      // (the Knockbell's knock is its two snaps, shut then open, a second apart: one sound each, the second softer; the archived procedural one has the old pair in one)
      if (kb && kb.d < 0.6 && session.knockHeard !== kkey) { session.knockHeard = kkey; sound.play('knock', { k: Math.min(1, 0.2 + 0.08 / Math.max(0.02, kb.d)), snap: kb.r.knock ? kb.r.knock.kind : 0 }); }
    }
    // thunder from the storm's bolts round you, each heard as its own channel lay (lightning.js)
    if (renderer.thunder && renderer.thunder.length) { for (const th of renderer.thunder) sound.thunder(th, { inside: flying !== 'suit' }); renderer.thunder.length = 0; }
    // a boost, as it kicks in (yours, or the skiff's)
    if (flying !== 'speeder' && (me.boosts || 0) > (me.boostsHeard || 0)) sound.play('boost');
    me.boostsHeard = me.boosts || 0;
    // footsteps, on foot
    if (flying === 'suit' && session.suit) { const e = session.suit; if (Math.floor((e.stride || 0) / 0.8) !== (e.lastStep || 0)) { e.lastStep = Math.floor((e.stride || 0) / 0.8); sound.play('step', { k: 0.8 }); } }
    // hits on you
    if (sh.lastHit !== lastHitSeen && sh.lastHit > 0) { lastHitSeen = sh.lastHit; if (now() - hitAt > 0.15) { hitAt = now(); sound.play(sh.shield > 0 ? 'shieldHit' : 'hullHit'); } }
    // (held still, under the menu or the pause: the flight's state isn't read for the music: no combat score behind a menu)
    const held = isSuspended(flying);
    const hostile = !held && session.fighters.some((f) => (f.role === 'pirate' || (f.role === 'patrol' && wantedHere())) && v3.len(v3.sub(W(f).p, here)) < 12);
    const st = sc.station, atPort = !held && (session.at || (st && v3.len(v3.sub(here, st.c)) < 30) || (me.fr.kind === 'spin' && baseNear(sc, me, 20)));
    // what the music director reads (src/audio/music-director.js): the surface (on foot or in the rover), the mining laser on the trigger, a ring or belt, how far from any world
    const hn = !held && flying === 'ship' ? heldNow() : null;
    const musicSituation = () => ({
      surface: flying === 'suit' || flying === 'rover',
      mining: !!(hn && hn.miners.length && sh.mode === 'normal' && session.hpK >= 1 && sh.cap > 0.02 && !(sh.off && sh.off.mining)),
      ring: !!session.ringIn,
      deep: scCeiling(sc, here).alt,
      gravityDrive: me.mode === 'gravity',
    });
    const su = {
      active: true, inside: !flying, mode: me.mode, throttle: me.throttle, boost: me.boostT > 0, sc: me.sc, speeder: flying === 'speeder' ? race.audio() : null, scoop: sh.scoop, heat: sh.heat,
      glide: me.mode === 'glide' && me.glide && !me.glide.site ? Math.min(1, me.glide.v / Math.max(1e-6, me.glide.v0)) : 0, // (the air rushing past, as fast as it's going)
      charge: sh.mode === 'charging' ? sh.charge / CHARGE_S : sh.jcharge != null ? sh.jcharge / JUMP_CHARGE_S : 0,
      firing: flying === 'ship' && (heldNow() != null || session.autoFiring > session.t - 0.1) && sh.mode === 'normal' && sh.cap > 0.02 && (((heldNow() || {}).miners || []).length > 0 || (((heldNow() || {}).guns || []).length ? heldNow().guns : sh.guns || []).some((g) => g.item.cls === 'laser')), laser: ((sh.guns || []).find((g) => g.item.cls === 'laser') || { item: { kind: 'pulse' } }).item.kind, // (kinetic guns sound their own rounds; the laser's kind was once caught inside this comment, so a held beam never sounded or rumbled)
      alarm: flying === 'ship' && (sh.hull < 0.25 || sh.heat > 0.85 || (sh.shield <= 0 && hostile)),
      mood: musicMood({ suspended: held, site: !held && siteRun.here() ? (siteRun.run.f.alarm || siteRun.run.f.guards.some((g) => g.state === 'alert' && !g.down) ? 'combat' : null) : undefined, hostile, atPort }),
      music: held ? {} : musicSituation(), // (held still: only the calm rotation)
    };
    sound.update(su, dt);
    sound.city(renderer.cityEar && performance.now() - renderer.cityEar.at < 400 && !held ? renderer.cityEar : null, dt, flying === 'ship' || !flying); // (the city's own sound, where one is near: src/audio/city-sound.js)
    const it = session.interdict && !session.interdict.drop ? session.interdict : null;
    feel.frame(su, { flying, shake: me.shake || 0, tug: it ? Math.min(1, 0.4 + it.them) : 0, rover: flying === 'rover' ? { speed: (me.speedRover || 0) * 1000, up: me.u, jolt: me.rockJolt || 0, hit: me.rockHit || 0 } : null }, dt);
    if (flying === 'rover') me.rockJolt = me.rockHit = 0; // (the rocks' knocks are felt once: rockdrive.js)
  }
  function rearView(rover) {
    const scale = .25;
    if (!rearCamera) {
      const canvas = makeCanvas(FW * scale, FH * scale);
      rearCamera = { canvas, ctx: canvas.getContext('2d'), renderer: new SpaceRenderer() };
    }
    const feed = rearCamera;
    // (redrawn every 0.1 s, less often where it is slow: rover-feed.js)
    if (feed.rover !== rover || feed.time > session.t || session.t - feed.time >= feedEvery(feed.cost)) {
      const t0 = performance.now();
      const w = W(rover), [x, , z] = ROVER_REAR_LENS;
      const p = v3.add(w.p, v3.add(v3.mul(w.f, x / 1000), v3.mul(w.u, z / 1000)));
      const cam = { p, ...ortho(v3.add(v3.mul(w.f, -1), v3.mul(w.u, -.15)), w.u) };
      feed.renderer.render(feed.ctx, { ...renderOpts(rover, cam, models(rover, p)), orbits: false }, scale);
      feed.rover = rover;
      feed.time = session.t;
      feed.cost = feedCost(feed.cost, performance.now() - t0);
    }
    return feed.canvas;
  }
  hooks.frame = (ctx, m) => {
    const ui = m.ui || ctx; // the HUD and the panels: on the UI layer (src/render/ui.js)
    if (session) dockStep(); // (the docked menu's fade, by the clock: it goes on under the pause, the panels, free look)
    // (the touch screen's flying controls show while flying, out of the way of a panel; flytouch.js)
    if (typeof document !== 'undefined') {
      const fl = !!flying && !['kiosk', 'suit', ...PAUSED].includes(flying);
      if (document.body.classList.contains('flying') !== fl) document.body.classList.toggle('flying', fl);
      if (document.body.classList.contains('panel-up') !== !!panel) document.body.classList.toggle('panel-up', !!panel);
    }
    if (flying === 'bench') { benchFrame(ctx, ui); return; } // (the in-game benchmark's tour: its own scenes, the game held still)
    if (PAUSED.includes(flying)) {
      // the game held still behind the pause screen: drawn a few frames, then kept (src/render/hold.js), drawn again
      // only once a setting, the window or the scale changes
      // (under the main menu and the screens off it: its backdrop instead, live)
      const here = walk.here, aboard = walk.place === 'ship';
      here.view.prompts = [];
      if (mm) menuBackdrop(ctx);
      else if (drawBehind(m.hold, `pause:${walk.place}`)) here.view.render(ctx, { ...m, dt: 0, outside: aboard ? outside : null, hull: aboard ? hooks.hull() : null, noHud: true }, here.walker);
      if (flying === 'menu') { drawMainMenu(ctx); return; }
      if (flying === 'controls') { onPanel(ui, () => drawControls(ui, ctlUi, now()), 0); return; }
      if (flying === 'options') { optionBoxes = onPanel(ui, () => drawOptions(ui, { title: 'GAME', sel: optSel, values: optionValues(), versionNote: commitInfo.note, buttonSample: buttonSample() }), 0); return; }
      if (flying === 'graphics') { gfxBoxes = onPanel(ui, () => drawGraphics(ui, { sel: gfxSel, top: gfxTop, rows: graphicsRows(), ids: videoRows(hudStyle()), title: 'VIDEO', ms: gfxLive.ms }), 0); gfxTop = gfxBoxes.top; return; }
      if (flying === 'audio') { audioBoxes = onPanel(ui, () => drawOptions(ui, { title: 'AUDIO', rows: AUDIO_ROWS, sel: audSel, values: audioValues(), notes: { [AUDIO_ROWS[audSel].id]: audioNote(AUDIO_ROWS[audSel].id, !!(audio && audio.muted)) } }), 0); return; }
      if (flying === 'optmenu') {
        const fsOn = platform.isFullscreen(), note = om.note && now() < (om.noteUntil || 0) ? om.note : pauseNote;
        optBoxes = onPanel(ui, () => drawPause(ui, { title: PAGE_TITLES[om.page] || 'OPTIONS', items: menuItems(om).map((it) => itemLabel(it, fsOn)), sel: om.sel, lines: [], foot: note ? String(note).toUpperCase() : null }), 0);
        return;
      }
      const sc = session.scene;
      const fsOn = platform.isFullscreen(), items = PAUSE.map((it) => (it === 'FULLSCREEN' ? `FULLSCREEN: ${fsOn ? 'ON' : 'OFF'}` : it));
      pauseBoxes = onPanel(ui, () => drawPause(ui, { items, sel: pauseSel, lines: [`${sc.sys.name}: ${whereabouts()}`, `Game saved · ${profile.credits.toLocaleString('en-US')} cr · ${rankOf(profile.earned).name}`, ...(pauseNote ? [pauseNote] : [])], foot: seedLine(session.seed) }), 0);
      return;
    }
    if (flying === 'kiosk') {
      // at a terminal on the concourse: the room behind, the port's services in front
      const here = walk.here;
      here.view.prompts = [];
      here.view.render(ctx, { ...m, noHud: true }, here.walker);
      if (!panel) { flying = null; return; }
      drawPanel(ui);
      return;
    }
    if (flying === 'speeder' && race.active()) { race.frame(ctx, ui); return; } // (the speeder: its own camera, lens and HUD)
    if (flying === 'speeder') flying = 'ship';
    const c = session && flying && session[flying];
    if (!c) { flying = null; return; }
    const view = session.views[flying];
    // (the galaxy map all but covers the view: what's behind it drawn a few frames and then kept, as under the pause)
    const draw = !(panel && panel.kind === 'galaxy') || drawBehind(m.hold, `galaxy:${flying}:${view}`);
    let cam;
    if (flying === 'ship' && view === 'bridge' && bridge && survey()) {
      // at the helm: the bridge around you, the system through the canopy
      seatWalker();
      session.cabGlass = null; // (the Beetle's glass HUD of the last rover frame: kept, it held the screen HUD off at the helm after a stow)
      walk.view.prompts = [];
      if (draw) {
        walk.view.render(ctx, { ...m, outside, hull: hooks.hull(), noHud: true }, walker);
        if (!walk.view.outsideDrawn) renderer.figureLabels = []; // (no glass in view: no sky drawn, so no constellations' names)
      }
      const s = W(c), toW = (d) => v3.add(v3.add(v3.mul(s.f, d[0]), v3.mul(s.r, d[1])), v3.mul(s.u, d[2]));
      const R = walk.view.raster;
      cam = { p: v3.add(s.p, v3.mul(toW(walker.eye), 0.001)), f: toW(R.f), r: toW(R.r), u: toW(R.u) };
      session.camTrue = cam;
    } else {
      const lf = draw ? flightLag(c, view) : null;
      cam = camera(c, view, lf);
      session.camTrue = lf ? camera(c, view) : cam; // (where it'd be with no lag: what the view's middle means to the targeting)
      const outer = view === 'chase' || view === 'free'; // (seen from outside the craft: it's drawn, and no cab or cockpit round the view)
      const btCab = c.kind === 'rover' && !outer && beetleOn() && gpuFrameOn(); // (the real model's cab, drawn by the card round the eye: no flat cab over the picture)
      const rear = c.kind === 'rover' && !outer && draw ? rearView(c) : null;
      if (draw) {
        // (the cab round the view: the helmet's visor, the rover's cab, the struts and dash: the card draws them inside the frame where it can (src/flight/gpu-last.js, GPU stage 5g: `cabin` is the drawing, run on a recorder there), else on the canvas after it, as before)
        const cab = c.kind === 'suit' ? (c.inRover ? null : { key: 'visor', draw: visor }) : rear && btCab ? null : rear ? { draw: (x) => drawRoverCab(x, rear, c, roverLift(c), promptOf('rover.utility', 'M'), waveScan(c), session.t) } : !outer && !(c.kind === 'ship' && typeOf(c.type).cockpit) ? { key: `frame:${c.kind}`, draw: (x) => cockpitFrame(x, c.kind) } : null; // (a shipyard ship's cockpit is drawn in 3D, in the scene)
        renderer.cabinDrawn = false;
        setLens(view === 'free' && session.fcam && session.fcam.fov ? session.fcam.fov : fovRad()); // (this frame's lens, before anything projects (the glass HUD's boresight): the FIELD OF VIEW setting, or the free camera's zoom)
        session.cabGlass = btCab && glassHudOn(btCab, session.roverScreens) ? hudOpts(c, cam) : null; // (the rover's HUD on the glass: its options, once for the frame; the screen HUD below stays off)
        { const ro = renderOpts(c, cam, models(outer || btCab ? null : c, cam.p, btCab || !!(c.kind === 'suit' && c.inRover))); ro.cabin = cab; if (view === 'free' && session.fcam && session.fcam.fov) ro.fov = session.fcam.fov; /* (the free camera's lens) */ spaceView(ctx, ro.post.frame ? { ...ro, post: { ...ro.post, quant: frameQuant(), fx: frameState.fx } } : ro); } // (the jump's ways in and out with it; the palette and, where the app asked (frameState.fx), the picture's own effects on the card with the one GPU frame)
        if (cab && !renderer.cabinDrawn) cab.draw(ctx);
      }
    }
    if (!draw) renderer.stormTick({ scene: session.scene, cam, t: session.t }); // (the kept picture behind the map: the storm goes on, heard)
    session.cam = cam;
    // holding A, B, X or Y: what each button does with it, round the D-pad (Elite's), in the upper half (the help gives way)
    const fc = session.fcam, wheel = !panel && !fc && comboHud(placeOf(c));
    if (fc) drawCamNote(ui, fc);
    let hudDrew = null; // (the style that drew the HUD: a new style draws the hold menu itself)
    if ((!panel || ['nav', 'ship', 'comms', 'role'].includes(panel.kind)) && !(fc && !fc.hud) && !(draw && session.cabGlass)) { const o = hudOpts(c, cam); if (wheel) { o.help = null; o.holdWheel = wheel; } hudDrew = drawHudAny(ui, o); }
    // the docked menu, over the dashboard's middle: up by itself on a port's pad, fading as it comes and goes
    dock.boxes = c === session.ship && !panel && !fc && session.at && dock.a > 0.02 ? drawDockMenu(ui, { items: dockState(), sel: dock.sel, a: dock.a, header: dockHeader(), info: dock.note && now() < dock.noteUntil ? dock.note : null }, UI.UW, UI.UH) : [];
    if (wheel && (hudDrew === null || hudDrew === 'classic')) drawComboHud(ui, wheel, Math.round(UI.UW / 2), wheelY(UI.UH));
    drawPanel(ui);
  };
  /** The helmet's visor: its rim dark round the edge, a glint, the suit's lamp (src/flight/cab-art.js: the card draws the same art inside the frame, GPU stage 5g). */
  function visor(ctx) { visorArt(ctx, FW, FH); }
  /** Struts and dash for the skiff and ships without a modeled cockpit. */
  function cockpitFrame(ctx, kind) { strutsArt(ctx, kind); }

  // ───────── keys and the mouse ─────────
  const cur = () => session && flying && session[flying];
  // ───────── commands: the keys and the controller both come here ─────────
  // the keyboard, after Elite Dangerous's as the player has it where it binds something (A/D roll, Q/E slide, Space and C
  // up and down, W/S thrust, Shift+W/S the set throttle, J jump or gravity drive, T target ahead, G next target, H threat, = orbits, P pause)
  // in a panel, Elite's menu keys too: WASD moves, Space chooses, Backspace goes back, Q and E change tabs
  const PANEL_ALIAS = { w: 'ArrowUp', s: 'ArrowDown', a: 'ArrowLeft', d: 'ArrowRight', ' ': 'Enter', Backspace: 'Escape', e: 'tabNext', q: 'tabPrev' };
  function onKey(k, shift = false) {
    if (flying === 'controls') { if (controlsInput(ctlUi, now(), k, shift) === 'close') flying = backTo(); return; }
    if (flying === 'menu') return menuNav(PANEL_ALIAS[k] && !['tabNext', 'tabPrev'].includes(PANEL_ALIAS[k]) ? PANEL_ALIAS[k] : k);
    if (flying === 'pause') return pauseKey(PANEL_ALIAS[k] && !['tabNext', 'tabPrev'].includes(PANEL_ALIAS[k]) ? PANEL_ALIAS[k] : k);
    if (flying === 'optmenu') return hubKey(PANEL_ALIAS[k] && !['tabNext', 'tabPrev'].includes(PANEL_ALIAS[k]) ? PANEL_ALIAS[k] : k);
    if (flying === 'audio') return audioDo(PANEL_ALIAS[k] && !['tabNext', 'tabPrev'].includes(PANEL_ALIAS[k]) ? PANEL_ALIAS[k] : k);
    if (flying === 'options') return optionsKey(PANEL_ALIAS[k] && !['tabNext', 'tabPrev'].includes(PANEL_ALIAS[k]) ? PANEL_ALIAS[k] : k);
    if (flying === 'bench') return benchKey(k === 'Backspace' || k === 'p' ? 'Escape' : k === 'e' || k === ' ' ? 'Enter' : k);
    if (flying === 'graphics') return graphicsKey(PANEL_ALIAS[k] && !['tabNext', 'tabPrev'].includes(PANEL_ALIAS[k]) ? PANEL_ALIAS[k] : k);
    if (flying === 'kiosk') { if (k === 'e' && performance.now() - kioskAt < 60) return; const kk = PANEL_ALIAS[k] || k; if (panel && (PANEL_KEYS.includes(kk) || ['Enter', 'tabNext', 'tabPrev'].includes(kk))) panelKey(kk); if (!panel) flying = null; return; }
    if (flying === 'speeder') return race.key(k, shift);
    const c = cur();
    if (!c) return;
    if (session.fcam) return camKey(c, k, shift);
    if (panel && panel.kind === 'fss') { if (["'", 'Escape', 'Backspace', ' ', 'Enter', 't', 'h'].includes(k)) return fssKey(k); if (!['a', 'd', 'q', 'e', 'ArrowLeft', 'ArrowRight'].includes(k)) { const cmd = keyCmd(c, k, shift); if (cmd && !['nav', 'sysmap', 'galaxy', 'right'].includes(cmd)) return command(cmd); } return; }
    if (panel && panel.kind === 'map' && panel.wp) return wpKey(k);
    if (panel && panel.kind === 'galaxy' && panel.search) return searchKey(k);
    if (panel && panel.kind === 'galaxy' && k === '/') return openSearch();
    if (panel && panel.kind === 'galaxy' && (PANEL_KEYS.includes(k) || ['2', '3', '+', '=', '-', '_', 'r', 'f', 'w', 'a', 's', 'd', 'c', ' ', 'q', 'e', 't', 'g', 'h', 'Home', 'x', 'j', 'l', 'b', 'm', 'n', 'o', 'i', 'v', 'Backspace', 'Tab'].includes(k))) return panelKey(k === 'Backspace' ? 'Escape' : k === 'Tab' && shift ? 'shiftTab' : k);
    if (panel && panel.kind !== 'galaxy') {
      const kk = panel.kind === 'map' && k === ' ' ? ' ' : PANEL_ALIAS[k] || k; // (Space zooms the system map in)
      if (panel.kind === 'map' && !panel.focus && shift && k.startsWith('Arrow')) return; // (held: Shift and the arrows move the chart)
      if (panel.kind === 'map' && panel.focus && panel.focus.kind !== 'port' && k === 'g') return startWpHold('key'); // (a world's map: the waypoint button)
      if (PANEL_KEYS.includes(kk) || ['tabNext', 'tabPrev'].includes(kk) || (k === '1' && panel.kind === 'nav') || (k === '2' && panel.kind === 'map') || (k === '4' && panel.kind === 'ship')) return panelKey(kk);
      if (panel.kind === 'map' && [' ', 'f', '+', '=', '-', '_', 'v', 'z'].includes(k)) return panelKey(k);
      // B bookmarks on a system map; Shift+B on the navigation list (B alone still requests docking)
      if (k === 'b' && (panel.kind === 'map' || (panel.kind === 'nav' && shift && !(panel.tab > 0)))) return panelKey('bookmark');
    }
    // the docked menu up: its keys step through it and choose; the rest (free look, the views, the panels, pause) as ever
    if (!panel && c === session.ship && DOCK_KEYS[k] && dockLive()) return dockKey(DOCK_KEYS[k]);
    if (c.kind === 'suit' && keyNames(k, shift).some((n) => keyActions('suit', n).includes('suit.jump'))) { pending.hop = true; return; }
    const cmd = keyCmd(c, k, shift);
    if (cmd) command(cmd);
  }
  /** What a key does where you are, through its bindings (controls.js): the first of its names that's bound (Shift+J, then J). */
  function keyCmd(c, k, shift) {
    for (const n of keyNames(k, shift)) {
      const ids = keyActions(placeOf(c), n).filter((id) => CMD_OF[id]);
      if (ids.length) return CMD_OF[ids[0]];
    }
    return FIXED_KEYS[k] || null;
  }
  // ───────── the free camera (src/flight/freecam.js) ─────────
  // A camera that roams on its own while the game is held still: the ship, the traffic, the station's turning, the clock
  // all stop (step() isn't run: the camera is the only thing that moves), so a shot can be framed at leisure; the
  // picture, its film look (grain, glow, depth of field on the craft) and the sound are as ever. Out of reach of the
  // ship (REACH_KM) it won't go. In by its own binding or by the view key (bridge, behind, free camera, round again);
  // out by its binding, Esc or B (back to the view you came from), or the view key (on to the next view).
  /** The views the view key cycles through for a craft, the free camera last. */
  const viewOrder = (kind) => (kind === 'ship' ? ['bridge', 'chase', 'free'] : ['cockpit', 'chase', 'free']);
  /** The views kept in the saved controls (controls.views), one per craft: what the view key last chose, the free camera never (it's left for the view it came from). */
  function savedViews() {
    const v = controls.views || {}, pick = (kind, d) => (viewOrder(kind).includes(v[kind]) && v[kind] !== 'free' ? v[kind] : d);
    return { ship: pick('ship', 'bridge'), skiff: pick('skiff', 'chase'), rover: pick('rover', 'cockpit') };
  }
  function rememberView(kind, view) {
    if (!kind || !view || view === 'free' || (controls.views && controls.views[kind] === view)) return;
    controls.views = { ...(controls.views || {}), [kind]: view }; saveControls();
  }
  const camLook = { dx: 0, dy: 0, wheelAt: 0 }; // the mouse's turn since the last frame (pixels)
  function camNote(fc, text, secs = 2.5) { fc.note = { text, until: now() + secs }; }
  const camSpeedText = (fc) => { const v = speedOf(fc.speed); return `${v < 1 ? v : Math.round(v)} M/S`; };
  function enterFreeCam() {
    const c = cur();
    if (!c || !session || session.fcam || !session.views) return;
    if (session.ship.mode === 'hyper' || c.launch) return say('The free camera waits: not in the jump or the launch', 2.5);
    panel = null; helpUntil = 0;
    const from = session.views[flying], pose = from === 'bridge' || !session.cam ? camera0(c, 'chase') : session.cam; // (from the seat, it starts out behind the ship, where the seat can't see it)
    const fc = { ...startCam(pose, START_SPEED), kind: flying, from, hud: false, look: session.look, note: null };
    session.look = null; session.fcam = fc; session.views[flying] = 'free';
    camLook.dx = 0; camLook.dy = 0;
    camNote(fc, `FREE CAMERA  ${camSpeedText(fc)}  ${promptOf('cam.exit', 'ESC')} BACK  ${promptOf('cam.hud', 'H')} HUD`, 4);
  }
  /**
   * Dev: the free camera `depth` m under the sea's level, where it is (the sea under it: the nearest world with seas), looking along the horizon `pitch` degrees down, so the seabed and the underwater view can be checked
   * (the underwater pass, gpu-under.js, needs nothing else; no vehicle). `?subcam=<m>` on the page address does it once, on the first frame of a flight. Returns null, or why not.
   */
  let subcamAsk = (() => { try { const m = /[?&]subcam=([0-9.]*)/.exec(location.search || ''); return m ? Number(m[1] || 20) || 20 : null; } catch { return null; } })();
  function devSubCam(depth = 20, pitch = 4) {
    if (!session) return 'no flight';
    if (!session.fcam) enterFreeCam();
    const fc = session.fcam;
    if (!fc) return 'no free camera';
    const g = groundUnder(session.scene, fc.p);
    if (!g || !g.body.seas) return 'no sea here';
    const up = g.n, h0 = v3.sub(fc.f, v3.mul(up, v3.dot(fc.f, up))), hl = v3.len(h0), a = (pitch * Math.PI) / 180;
    const h = hl > 1e-6 ? v3.mul(h0, 1 / hl) : v3.norm(v3.cross(up, [0, 0, 1])), f = v3.norm(v3.add(v3.mul(h, Math.cos(a)), v3.mul(up, -Math.sin(a)))), r = v3.norm(v3.cross(f, up));
    Object.assign(fc, { p: v3.add(g.body.c, v3.mul(up, g.body.R - depth / 1000)), f, r, u: v3.cross(r, f) });
    return null;
  }
  function leaveFreeCam(to) {
    const fc = session && session.fcam;
    if (!fc) return;
    session.views[fc.kind] = to ?? fc.from; session.look = fc.look; session.fcam = null; rememberView(fc.kind, to ?? fc.from);
    camLook.dx = 0; camLook.dy = 0;
    if (to ?? fc.from) say(`View: ${to ?? fc.from}`, 1.2);
  }
  function camSpeed(d) {
    const fc = session.fcam, was = fc.speed;
    fc.speed = stepSpeed(fc.speed, d);
    camNote(fc, `SPEED ${camSpeedText(fc)}${fc.speed === was ? (d > 0 ? ' (TOP)' : ' (SLOWEST)') : ''}`, 1.6);
  }
  /** One frame of the free camera: what's held (the pad, the keys, the mouse) moves it; nothing else in the game does. */
  function fcamStep(dt) {
    const fc = session.fcam, c = session[fc.kind];
    if (!c) return leaveFreeCam();
    prepTick(session.scene, fc.p, dt, { targetId: session.target });
    const cl = (v) => Math.max(-1, Math.min(1, v));
    const kh = (id) => keysOf(id).some((n) => n && keys.has(n)), kv = (plus, minus) => (kh(plus) ? 1 : 0) - (kh(minus) ? 1 : 0);
    const A = (id) => caxis(id), H = (id) => cheld(id) || kh(id);
    const ix = controls.invertLookX ? -1 : 1, iy = controls.invertLookY ? -1 : 1; // (free look's own inverts: the stick's Y one is in caxis)
    const inp = {
      fwd: cl(kv('cam.kFwd', 'cam.kBack') - A('cam.moveY')), side: cl(kv('cam.kRight', 'cam.kLeft') + A('cam.moveX')), up: cl(kv('cam.kUp', 'cam.kDown') + A('cam.up') - A('cam.down')),
      yaw: cl(kv('cam.kLookRight', 'cam.kLookLeft') + A('cam.lookX') * ix), pitch: cl(kv('cam.kLookUp', 'cam.kLookDown') - A('cam.lookY')),
      roll: (H('cam.rollR') ? 1 : 0) - (H('cam.rollL') ? 1 : 0), fast: H('cam.fast'), zoom: (H('cam.zoomIn') ? 1 : 0) - (H('cam.zoomOut') ? 1 : 0),
      dyaw: camLook.dx * 0.003 * ix, dpitch: -camLook.dy * 0.003 * iy,
    };
    camLook.dx = 0; camLook.dy = 0;
    fc.home = W(c).p; // (the ship's place, the leash's end)
    stepCam(fc, inp, dt, { home: fc.home, reach: REACH_KM, frame: W(c) }); // (frame: where a camera fixed to the ship is carried)
    if (inp.zoom) camNote(fc, camFovText(fc), 1.2);
  }
  /** The free camera's buttons: the controller, tapped. */
  function camPad(c) {
    if (ctap('cam.exit') || ctap(`${placeOf(c)}.freecam`)) return leaveFreeCam();
    if (ctap('cam.view')) return leaveFreeCam(viewOrder(session.fcam.kind)[0]);
    if (ctap('cam.faster')) camSpeed(1);
    if (ctap('cam.slower')) camSpeed(-1);
    if (ctap('cam.hud')) camHud();
    if (ctap('cam.level')) camLevel();
    if (ctap('cam.lock')) camLock();
    if (ctap('cam.attach')) camAttach(c);
    if (ctap('cam.pause')) pauseHere();
  }
  /** The free camera's keys. (The ones held, for moving, are read each frame, in fcamStep.) */
  function camKey(c, k, shift) {
    const ids = new Set();
    for (const n of keyNames(k, shift)) { for (const id of keyActions('cam', n)) ids.add(id); for (const id of keyActions(placeOf(c), n)) ids.add(id); }
    if (ids.has('cam.exit') || ids.has(`${placeOf(c)}.freecam`)) return leaveFreeCam();
    if (ids.has('cam.view')) return leaveFreeCam(viewOrder(session.fcam.kind)[0]);
    if (ids.has('cam.faster')) return camSpeed(1);
    if (ids.has('cam.slower')) return camSpeed(-1);
    if (ids.has('cam.hud')) return camHud();
    if (ids.has('cam.level')) return camLevel();
    if (ids.has('cam.lock')) return camLock();
    if (ids.has('cam.attach')) return camAttach(c);
    if (ids.has('cam.pause') || k === 'p') return pauseHere();
  }
  function camHud() { const fc = session.fcam; fc.hud = !fc.hud; camNote(fc, `HUD ${fc.hud ? 'ON' : 'OFF'}`, 1.4); }
  /** The horizon leveled: the camera's up swung toward the ship's own, looking where it does. */
  function camLevel() { const fc = session.fcam, c = session[fc.kind]; if (fc.lock) return camNote(fc, 'TURNING LOCKED', 1.2); levelCam(fc, W(c).u); camNote(fc, 'LEVEL', 1.2); }
  /** The rotation lock: the camera keeps its heading while it travels (and, fixed to the ship, turns only as she does). */
  function camLock() { const fc = session.fcam; fc.lock = !fc.lock; camNote(fc, `TURNING ${fc.lock ? 'LOCKED' : 'FREE'}`, 1.4); }
  /** Fixed to the ship (it goes where she goes) or to the world (it stays put): toggled, the camera where it is. */
  function camAttach(c) { const fc = session.fcam; attachCam(fc, attachedToShip(fc) ? 'world' : 'ship', W(c)); camNote(fc, `FIXED TO THE ${attachedToShip(fc) ? 'SHIP' : 'WORLD'}`, 1.6); }
  const camFovText = (fc) => `FIELD OF VIEW ${Math.round((fovOf(fc) * 180) / Math.PI)} DEG`;
  /** What the camera says of itself, a moment after a change, over the picture (the HUD is off for a clean shot). */
  function drawCamNote(ui, fc) {
    if (!fc.note || now() >= fc.note.until) return;
    const a = Math.min(1, (fc.note.until - now()) * 2), w = textWidth(fc.note.text), x = Math.round(UI.UW / 2 - w / 2), y = UI.UH - 16;
    rect(ui, [0, 0, 0], x - 4, y - 3, w + 8, 12, 0.5 * a);
    text(ui, fc.note.text, x, y, [210, 235, 220], a);
  }

  /** Pause the game from the seat (or anywhere): the pause screen, and back to where you were after. */
  function pauseHere() { if (!game || !session) return; pauseFrom = flying; pauseSel = 0; flying = 'pause'; save(); }
  /** One of the game's functions, whatever key or button asked for it. */
  function command(cmd) {
    const c = cur();
    if (!c) return;
    if (cmd.startsWith('todo:')) { const a = CONTROL_ACTIONS.find((x) => x.id === cmd.slice(5)); return say(`${a ? a.label.replace(/ \(not in the game yet\)$/, '') : cmd.slice(5)}: not in the game yet`, 2); }
    const sc = session.scene, ship = c.kind === 'ship', vehicle = c.kind === 'skiff' || c.kind === 'rover';
    switch (cmd) {
      case 'nav': panel = { kind: 'nav', sel: 0, tab: 0 }; return;
      case 'right': if (c.kind !== 'ship' && c.kind !== 'skiff' && c.kind !== 'rover') return say('The ship\'s panel is at its helm', 1.6); panel = { kind: 'ship', sel: 0, tab: 0 }; return;
      case 'comms': panel = panel && panel.kind === 'comms' ? null : { kind: 'comms', sel: null }; return;
      case 'role': if (c.kind !== 'ship' && c.kind !== 'rover') return say('The role panel is at the ship\'s helm', 1.6); panel = panel && panel.kind === 'role' ? null : { kind: 'role', sel: 0, tab: c.kind === 'rover' ? ROLE_TABS.indexOf('VEHICLES') : 0 }; return;
      case 'fa':
        if (!ship && c.kind !== 'skiff') return;
        c.faOff = !c.faOff; sound.play('beep', { k: c.faOff ? 0.3 : 0.6 });
        return say(c.faOff ? 'Flight assist off: nothing holds your speed or stops your turn' : 'Flight assist on', 2);
      case 'lights':
        if (c.kind === 'suit') return say('The suit\'s lamp is always on', 1.4);
        c.lights = c.kind === 'rover' ? c.lights === false : !c.lights; sound.play('beep', { k: 0.5 });
        return say(`${c.kind === 'rover' ? 'Headlights' : 'Ship lights'} ${c.lights !== false && (c.kind === 'rover' || c.lights) ? 'on' : 'off'}`, 1.4);
      case 'heatsink': case 'chaff': case 'cell': case 'ecm': {
        if (!ship || c.mode === 'docked' || c.mode === 'landed') return;
        const kind = cmd === 'cell' ? 'cells' : cmd, U = UTIL[kind], n = kitFitted()[kind];
        if (!n) return say(`No ${U.name.toLowerCase()} fitted (outfitting, a utility mount)`, 2);
        if (kind === 'ecm') {
          if (c.ecmReady > session.t) return say(`ECM recharging: ${Math.ceil(c.ecmReady - session.t)} s`, 1.2);
          c.ecmReady = session.t + U.cool; c.flash = Math.max(c.flash || 0, 0.15);
          let n2 = 0;
          for (const f of session.fighters) if (hostileTo(f) && v3.len(v3.sub(W(f).p, W(c).p)) < ECM_RANGE) { f.lostUntil = session.t + ECM_LOST_S; f.ai.state = 'break'; f.ai.t = 0; n2++; }
          if (session.interdict && c.mode === 'gravity' && !session.interdict.drop) { comm(session.interdict.name, 'What was that? I\'ve lost the tether!'); session.interdict = null; session.calm = 0; session.scT = 0; return say('ECM: the interdictor\'s pull broken', 3); }
          sound.play('scIn', { k: 0.5 });
          return say(n2 ? `ECM: ${n2} hostile${n2 > 1 ? 's' : ''} lost their lock` : 'ECM pulse', 1.8);
        }
        if (kind === 'cells' && (c.shield <= 0 || (c.off && c.off.shield) || c.silent)) return say('A shield cell needs the shields up', 1.8);
        if (!useRound(c.ammo, kind)) return say(`${U.name}: empty. A port makes it up`, 2);
        sound.play('beep', { k: 0.7 });
        if (kind === 'heatsink') { c.heat = 0; c.sinkUntil = session.t + SINK_S; return say(`Heat sink launched (${c.ammo.heatsink} left)`, 1.6); }
        if (kind === 'chaff') { c.chaffUntil = session.t + CHAFF_S; return say(`Chaff (${c.ammo.chaff} left)`, 1.6); }
        c.cellUntil = session.t + CELL_S; return say(`Shield cell (${c.ammo.cells} left): the shields come up, the heat with them`, 2);
      }
      case 'silent':
        if (!ship) return;
        c.silent = !c.silent; sound.play('beep', { k: c.silent ? 0.3 : 0.6 });
        return say(c.silent ? 'Silent running: no shields, the heat stays in, and you\'re hard to see' : 'Silent running off: the shields come back', 2.5);
      case 'fss':
        if (!ship) return say('The scanner is the ship\'s', 1.4);
        if (c.mode !== 'normal' && c.mode !== 'gravity') return say('The scanner works in flight: in normal space or gravity drive', 2);
        panel = { kind: 'fss', tune: 0.5, res: null }; return;
      case 'turretMode': return turretMode(1);
      case 'groupNext': case 'groupPrev':
        if (!ship) return;
        { const n = fireGroups().length; session.fireGroup = ((session.fireGroup || 0) + (cmd === 'groupPrev' ? n - 1 : 1)) % n; sound.play('beep', { k: 0.5 });
          return say(`Fire group ${FG_LETTERS[session.fireGroup]}: ${describeSlots(groupNow(), profile.shipId, fittedNow(), fgFitted)}`, 2.4); }
      case 'nv':
        session.nv = !session.nv; sound.play('beep', { k: session.nv ? 0.7 : 0.4 });
        return say(session.nv ? 'Night vision on' : 'Night vision off', 1.4);
      case 'hatch':
        if (!ship) return;
        if (!c.hatch && c.mode === 'gravity') return say('Not in gravitational cruise: the cargo scoop is for normal space', 1.8);
        if (!c.hatch && c.mode === 'glide') return say('Not while gliding: the cargo scoop is for normal space', 1.8);
        c.hatch = !c.hatch; sound.play('beep', { k: 0.5 });
        return say(c.hatch ? 'Cargo scoop deployed: come in slow over what you want' : 'Cargo scoop retracted', 1.8);
      case 'sysmap': panel = { kind: 'map', sel: 0 }; return;
      case 'galaxy': panel = { kind: 'galaxy', sel: 0 }; return;
      case 'jump':
        if (!ship) return say('The skiff and the rover have no hyperspace drive', 2);
        if (session.jump) return abortTrip(); // (in the tunnel: the trip aborted, while it still can be)
        if (session.skiff) return say('Recall the skiff before jumping', 3);
        if (c.jcharge == null && !jumpGate()) return; // (the Beetle parked on a world is left behind, if you say so: docs/DECISIONS.md)
        pending.jump = true; return;
      case 'sc': {
        // Elite's combination: hyperspace when you're lined up with a jump target (or to cancel its charge), else gravity drive
        const jc = ship && c.jumpTo ? jumpCheck(sc, c) : null;
        if (ship && session.jump) return abortTrip(); // (in the tunnel: the same key aborts the trip)
        if (ship && (c.jcharge != null || (jc && jc.off <= JUMP_ALIGN && !jc.block && (c.mode === 'normal' || c.mode === 'gravity') && !session.skiff))) { if (c.jcharge == null && !jumpGate()) return; pending.jump = true; return; }
        pending.sc = true; return;
      }
      case 'sconly': pending.sc = true; return;
      case 'start':
        // docked, the port's menu is on the console by itself: Start pauses, as it does anywhere; with the menu away (free
        // look) it still opens the services, as it always has
        if (session.at && ship && game && dockLive()) return pauseHere();
        if (session.at && ship) { openServices(); return; }
        if (game) return pauseHere();
        return say(ship ? 'Services are for when you are docked or down on a pad' : 'Services are aboard the ship', 2);
      case 'pause': return pauseHere();
      case 'aboard': { if (roverWalk.interact()) return; const h = nearHome(c); if (h.ok) comeAboard(); else say(`The hatch is ${Math.round(h.d)} m away: walk back to it`, 2.5); return; }
      case 'leave': {
        if (c.kind === 'suit') return command('aboard');
        if (c.kind === 'rover' && roverWalk.leaveSeat()) return;
        if (flying === 'ship' && !survey()) {
          // up out of the seat, into its few rooms; in flight it holds its course
          flying = null; session.look = null; panel = null; enterInterior('seat'); save();
          walk.say(c.mode === 'docked' || c.mode === 'landed' ? `You get up from the seat. The airlock is ${shipType().id === 'linnet' ? 'just behind you' : shipType().id === 'latchwing' ? 'at the stern, through engineering and the pressure hatch' : 'aft, to port'}` : 'You leave the seat. The ship holds its course', 3);
          return;
        }
        if (flying === 'ship') { flying = null; session.look = null; seatWalker(); save(); walk.say('You leave the helm. The ship holds its course', 3); return; }
        const h = nearHome(c);
        if (h.ok) return stow(flying);
        return say(`Take ${c.kind === 'skiff' ? 'the skiff back under the ship\'s bay' : 'the rover back to the ship\'s lift'} first (${Math.round(h.d)} m away)`, 3);
      }
      case 'stop': c.throttle = 0; session.setThr = 0; return;
      case 'gear': pending.gear = true; return;
      case 'launch':
        // the one way off a pad or the ground: the throttle and the thrusters do nothing while you're down
        if (c.mode !== 'docked' && c.mode !== 'landed') return say(c.kind === 'skiff' ? 'Already flying' : 'Already flying: launch is for leaving a pad or the ground', 1.6);
        pending.launch = true; return;
      case 'boost': pending.boost = true; return;
      case 'dock': {
        if (vehicle) {
          const h = nearHome(c);
          if (h.ok) stow(flying);
          else if (c.kind === 'rover' && h.d > RECALL_M) recallShip(c, h.d);
          else say(h.d < 120 ? `Slower, and closer: ${Math.round(h.d)} m, ${h.rv.toFixed(1)} m/s` : `The ship is ${Math.round(h.d)} m away`, 2);
          return;
        }
        if (!ship) return;
        if (session.apWas) return cancelAp('as asked');
        // by the DSCF Charon: it is not a port. No pads, no clearance; its axial port has nothing answering it
        { const q = (session.pois || []).find((x) => x.kind === 'relic' && v3.len(v3.sub(x.p, W(c).p)) < 50); if (q) { const nm = relicLabel(q.relic, relicKnown(profile, session.systemId, q.relic.id)); say(`${nm}: no docking facilities, no port to call`, 4); comm(nm, 'Nothing answers. Essential power only: a beacon, and no one to clear you.'); return; } }
        if (wantedHere()) { const w = profile.wanted[session.systemId]; say(`Docking denied: there is a bounty of ${w.fine.toLocaleString('en-US')} cr on you here`, 4); comm(sc.station ? sc.station.name : 'Authority', 'Docking denied. Leave the system or face the patrols.'); return; }
        c.apOff = false;
        const r = requestDocking(sc, c, [], (ap) => spirePadsTaken(session.systemId, sc.t, ap)); // (a pad no ship is on or coming down to: one due later goes elsewhere)
        say(r, 4);
        const who = baseNear(sc, c), sp = aerostatNear(sc, c, 8), atSpire = sp && r.startsWith(sp.name);
        comm(atSpire ? sp.name : who ? who.name : sc.station ? sc.station.name : 'you', r.replace(/^[^:]+: /, ''));
        return;
      }
      case 'dockpc':
        if (!ship) return;
        if (session.apWas) return cancelAp('as asked');
        if (c.apOff && c.dock && profile.dockComputer !== false) { c.apOff = false; comm('Docking computer', 'Engaged again. Taking you in.'); return; }
        profile.dockComputer = profile.dockComputer === false; if (!profile.dockComputer) c.undock = false; save();
        return say(`Docking computer ${profile.dockComputer ? 'on: it takes you in once you have a pad, and out on launch' : 'off: you fly it in yourself'}`, 3);
      case 'threat': {
        const me = W(c).p;
        let best = null, bd = Infinity;
        for (const f of session.fighters) { if (!lockable(f.id)) continue; const d = v3.len(v3.sub(W(f).p, me)) * (hostileTo(f) ? 0.2 : 1); if (d < bd) { bd = d; best = f; } }
        return best ? setTarget(best.id) : say('No ships in range', 1.5);
      }
      case 'hostile': case 'hostilePrev': {
        const list = session.fighters.filter((f) => !f.dead && hostileTo(f) && lockable(f.id)).map((f) => f.id);
        if (!list.length) return say('No hostiles in range', 1.5);
        const i = list.indexOf(session.target);
        return setTarget(list[cmd === 'hostile' ? (i + 1) % list.length : (i < 0 ? list.length - 1 : (i + list.length - 1) % list.length)]);
      }
      case 'routeNext': {
        const R = session.route;
        if (!R) return say('No route plotted (the galaxy map)', 1.6);
        const n = R.stops.findIndex((x) => x.id === sc.sys.id) + 1;
        if (n >= R.stops.length) return say('The route ends here', 1.4);
        routeNext(n);
        return say(`Next on the route: ${R.stops[n].name}`, 1.6);
      }
      case 'rotcorr': c.rotCorr = c.rotCorr === false; return say(`Rotational correction ${c.rotCorr ? 'on' : 'off'}`, 1.4);
      case 'hardpoints':
        if (!ship) return;
        // in gravitational cruise, as in Elite: putting them out drops you out of it, and out they come in normal space
        if (c.mode === 'gravity') { pending.sc = true; session.deployOnDrop = true; return say('Hardpoints deploying: dropping out of gravitational cruise', 2); }
        if (c.mode === 'glide') return say('Not while gliding: the hardpoints come out once it ends', 1.6);
        if (c.mode !== 'normal') return say('The hardpoints come out in flight', 1.4);
        session.hardpoints = !session.hardpoints; sound.play('gear', { k: 0.5 });
        return say(`Hardpoints ${session.hardpoints ? 'deploying' : 'retracting'}`, 1.4);
      case 'subNext': return cycleSubsystem(1);
      case 'subPrev': return cycleSubsystem(-1);
      case 'next': return cycleTarget(1);
      case 'prev': return cycleTarget(-1);
      case 'ahead': return targetAhead();
      case 'orbits': showOrbits = !showOrbits; return say(`Orbit and gravity well lines ${showOrbits ? 'on' : 'off'}`, 1.4);
      case 'view': {
        // the views in turn: the seat, behind, and the free camera (which takes you out of the seat to roam, the game held; its way back is the same key)
        const v = session.views, order = viewOrder(flying), next = order[(order.indexOf(v[flying]) + 1) % order.length];
        if (next === 'free') return enterFreeCam();
        v[flying] = next; rememberView(flying, next); return say(`View: ${next}`, 1.2);
      }
      case 'hudStyle': { const st = stepHudStyle(1); return say(`HUD style: ${HUD_STYLE_NAMES[st].toLowerCase()}`, 1.6); }
      case 'freecam': return session.fcam ? leaveFreeCam() : enterFreeCam();
      case 'help': helpUntil = now() < helpUntil ? 0 : now() + 12; return;
      case 'look': {
        // free look: the right stick (or the mouse) turns your head, not the ship; again, and you look ahead
        const on = !(session.look && session.look.on);
        session.look = { on, yaw: 0, pitch: 0 };
        return say(on ? 'Free look: the right stick (or the mouse) turns your head. Again to look ahead' : 'Looking ahead', 2);
      }
      case 'alt': session.altFlight = !session.altFlight; return say(session.altFlight ? 'Left stick: thrust sideways and up, down' : 'Left stick: roll and throttle', 1.6);
      case 'radarUp': case 'radarDown': session.radarK = Math.max(0.25, Math.min(4, (session.radarK || 1) * (cmd === 'radarUp' ? 2 : 0.5))); return say(`Scanner range ${Math.round(8 * session.radarK)} km`, 1.2);
      case 'pipSys': case 'pipEng': case 'pipWep':
        if (!ship && c.kind !== 'rover') return;
        if (c.kind === 'rover' && cmd === 'pipWep') return say(`The ${BEETLE_NAME} has no weapons yet: its power is for the engines and the thrusters`, 2);
        addPip(c, { pipSys: 0, pipEng: 1, pipWep: 2 }[cmd]); sound.play('beep', { k: 0.5 }); return;
      case 'pipReset': if (!ship && c.kind !== 'rover') return; c.pips = [4, 4, 4]; sound.play('beep', { k: 0.5 }); return;
      case 'assist':
        // the rover's drive assist (craft.js drive): on, let go of the throttle and it holds the speed it had; off (as
        // it starts), let go and it slows to a stop
        if (c.kind !== 'rover') return;
        c.assist = c.assist !== true; sound.play('beep', { k: 0.5 });
        return say(c.assist ? 'Drive assist on: let go of the throttle and it holds its speed, up hill and down; brake to stop' : 'Drive assist off: let go of the throttle and it slows to a stop', 2.5);
      case 'notYet': return say('Not in the game yet: the Beetle has no turret, guns or scoop', 1.6);
      case 'probe': {
        // a surface mapping probe at the world targeted (probes.js): down the nose, from within reach of it, once it's resolved
        if (!ship) return;
        if (c.mode !== 'normal' && c.mode !== 'gravity') return say('Probes go out in flight', 1.4);
        const sc = session.scene, b = session.target && sc.byId[session.target];
        if (!b || b.kind === 'star') return say('Target a world to map it with probes', 1.6);
        const lvl = ((chartOf(profile, session.systemId) || { bodies: {} }).bodies[b.id]) || 0;
        if (lvl < 1) return say(`Resolve ${b.name} with the scanner first ('), then probe it`, 2.2);
        if (lvl >= 2) return say(`${b.name} is mapped already`, 1.6);
        const w = W(c), d = v3.len(v3.sub(b.c, w.p));
        if (d > probeRange(b.R)) return say(`Too far to probe ${b.name}: come within ${fmtDist(probeRange(b.R) - b.R)} of it`, 2.2);
        const sp = probeSpeed(d - b.R), own = c.mode === 'gravity' ? v3.mul(c.f, c.sc || 0) : c.v || [0, 0, 0];
        session.probes = session.probes || [];
        session.probes.push({ fr: { ...c.fr }, p: fromWorld(sc, c.fr, w.p), v: v3.add(own, dirFromWorld(sc, c.fr, v3.mul(w.f, sp))), body: b.id, left: d + b.R * 2 });
        // (the face you fire at: the half of it toward you as you began, in its own frame)
        const M = (session.mapRuns = session.mapRuns || {})[b.id] || (session.mapRuns[b.id] = { fired: 0, impacts: [], view: toBody(b, v3.norm(v3.sub(w.p, b.c))), face: probeFace(b.R, d) });
        M.fired++;
        sound.play('beep', { k: 0.5 });
        return;
      }
      case 'roverOut': {
        // the Beetle out (or back) from wherever you are aboard: the lift does it, you take the wheel
        if (!survey() && !shipType().roverAt) return say('No rover in this ship', 1.6);
        if (session.rover && flying === 'rover') return say(`You're driving it: take it to the lift (${promptOf('rover.stow', 'B')} far off calls the ship to you)`, 2.5);
        if (session.rover) { if (recallRover()) { say(`The ${BEETLE_NAME} drives itself home and up its lift`, 3); feedback.push({ kind: 'beetleRecalled' }); } return; } // (only with the ship landed within reach of it)
        { const why = deployWhy(profile) || roverBlocked(); if (why) return say(why, 3); } // (no rover aboard: bought at a station or a settlement)
        session.roverFromHelm = flying === 'ship'; // (stowed again, you're back at the helm)
        return boardRover();
      }
      case 'roverUtility': {
        if (c.kind !== 'rover') return;
        if (!roverLift(c).canSwap) return say('Stop within 12 m of the lift to swap the roof kit', 2.5);
        const fit = roverUtility(c.roverUtility) === 'survey' ? 'worklight' : 'survey';
        c.roverUtility = session.ship.roverUtility = fit;
        sound.play('clamp');
        save();
        return say(`Roof kit fitted: ${ROVER_UTILITIES[fit]}`, 2.5);
      }
      case 'brake': if (c.kind === 'rover') { c.handbrake = !c.handbrake; say(c.handbrake ? 'Handbrake on' : 'Handbrake off', 1.2); } return;
      default:
    }
  }
  // ── lists: held keys and the wheel ──
  // W/S or Up/Down held in a menu, an option screen, CONTROLS or a panel's list: a step, then again every REPEAT_EVERY
  // after REPEAT_DELAY (ms), as the D-pad does (gamepad.js); the browser's own key repeat is left out of it
  const LIST_KEYS = ['w', 's', 'ArrowUp', 'ArrowDown'], LIST_PANELS = ['nav', 'services', 'racing', 'ship', 'comms', 'role'];
  let keyRep = null, wheelAcc = 0;
  /** Whether a list that takes the held keys is up (not CONTROLS waiting for a key to bind). */
  const listLive = () => (['menu', 'pause', 'optmenu', 'audio', 'options', 'graphics'].includes(flying) && (flying !== 'menu' || !!mm)) || (flying === 'controls' && !!ctlUi && !ctlUi.wait && !ctlUi.confirm) || (!!session && !!panel && LIST_PANELS.includes(panel.kind) && !PAUSED.includes(flying));
  function keyRepeatStep() {
    if (!keyRep) return;
    if (!listLive() || !keys.has(keyRep.k)) { keyRep = null; return; }
    const t = performance.now();
    if (t - keyRep.at >= REPEAT_DELAY && t - keyRep.last >= REPEAT_EVERY) { keyRep.last = t; onKey(keyRep.k, keyRep.shift); }
  }
  /** The list the wheel moves: its pick and length (the menus and option screens, CONTROLS, a panel's list), or null. */
  function wheelList() {
    if (flying === 'menu' && mm) return { sel: mm.sel, n: menuItems(mm).length };
    if (flying === 'pause') return { sel: pauseSel, n: PAUSE.length };
    if (flying === 'optmenu' && om) return { sel: om.sel, n: menuItems(om).length };
    if (flying === 'audio') return { sel: audSel, n: AUDIO_ROWS.length };
    if (flying === 'options') return { sel: optSel, n: OPTION_ROWS.length };
    if (flying === 'controls' && ctlUi && !ctlUi.wait && !ctlUi.confirm) return { sel: ctlUi.sel, n: ctlRows(ctlUi).length };
    if (session && panel && LIST_PANELS.includes(panel.kind) && !PAUSED.includes(flying) && !panel.act) return { sel: null, n: 0 }; // (a panel's list: its own bounds)
    return null;
  }
  /** A turn of the wheel over a list: one row a notch (a trackpad's small ones added up), stopping at the ends. True if it was one. */
  function wheelStep(e) {
    const L = wheelList();
    if (!L) return false;
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
    if (!dy) return true;
    if (wheelAcc * dy < 0) wheelAcc = 0;
    wheelAcc += dy;
    if (Math.abs(wheelAcc) < 50) return true;
    const d = wheelAcc > 0 ? 1 : -1;
    wheelAcc = 0;
    if (L.sel != null && (L.sel + d < 0 || L.sel + d >= L.n)) return true;
    sound.play('ui', { k: 0.5 });
    onKey(d > 0 ? 'ArrowDown' : 'ArrowUp');
    return true;
  }
  const hostileTo = (f) => f.role === 'pirate' || (f.role === 'patrol' && wantedHere()) || (f.role === 'combatant' && ((session.czSide && f.side !== session.czSide) || f.lastBy === session.ship));
  window.addEventListener('keydown', (e) => {
    if (!flying || e.ctrlKey || e.altKey || e.metaKey) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    ptrMouse.active = false; // (the keys are the way in now: the pointer hides, the green bar shows the pick; the mouse moving brings it back)
    if ([' ', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter', 'Backspace'].includes(k)) e.preventDefault();
    if (e.repeat && !(panel && !LIST_PANELS.includes(panel.kind) ? ['ArrowUp', 'ArrowDown'] : !panel && dockLive() ? ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'] : []).includes(k)) return; // (held in a list: it steps again; the menus' and panels' lists have their own repeat, below)
    if (!e.repeat && LIST_KEYS.includes(k) && listLive()) keyRep = { k, shift: e.shiftKey, at: performance.now(), last: performance.now() };
    keys.add(k);
    onKey(k, e.shiftKey);
  });
  window.addEventListener('keyup', (e) => { const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; keys.delete(k); if (keyRep && keyRep.k === k) keyRep = null; });
  window.addEventListener('blur', () => { keys.clear(); keyRep = null; wheelAcc = 0; raceMouse.held = false; raceMouse.x = raceMouse.y = 0; });
  const nudge = (dx, dy) => { stick[0] = Math.max(-1, Math.min(1, stick[0] + dx)); stick[1] = Math.max(-1, Math.min(1, stick[1] + dy)); };
  window.addEventListener('mousemove', (e) => {
    if (flying && pointerFree() && e.target === canvas) { const q = UI.pointerUi(e, canvas.getBoundingClientRect()); mouseUi = { x: q.x, y: q.y, t: now() }; ptrMouse.x = q.x; ptrMouse.y = q.y; ptrMouse.active = true; if (!e.buttons) hoverAt(q); }
    // dragging a volume slider on the AUDIO screen
    const slider = flying === 'audio' && audDrag && audioBoxes[audSel] && audioBoxes[audSel].slider;
    if (slider) { const { px } = UI.pointerUi(e, canvas.getBoundingClientRect()), [t0, t1] = slider; setVolume(AUDIO_ROWS[audSel].id, levelAt((px - t0) / (t1 - t0))); return; }
    if (flying && panel && panel.kind === 'map' && panel.cdrag && !panel.focus) {
      const q = UI.pointerUi(e, canvas.getBoundingClientRect()), d = panel.cdrag, dx = q.x - d.ux, dy = q.y - d.uy;
      d.ux = q.x; d.uy = q.y; d.moved += Math.abs(dx) + Math.abs(dy);
      // (the 3D orrery: a drag moves the view over the system's plane, the content following the pointer; a right-drag, or Shift held, turns it)
      if (d.moved >= 3 && mapView() === '3d' && panel.o3 && d.rot) { panel.o3.yaw -= dx * 0.02; panel.o3.pitch = Math.max(-1.45, Math.min(1.45, panel.o3.pitch + dy * 0.02)); panel.panAt = now(); }
      else if (d.moved >= 3 && mapView() === '3d' && panel.o3) { const o3 = panel.o3, k = o3.dist / (o3.foc || 171); panOrrery(o3, -dx * k, (dy * k) / Math.max(0.25, Math.sin(Math.abs(o3.pitch)))); if (o3.at) o3.at[2] *= 0.9; }
      else if (d.moved >= 3) { panel.scroll = (panel.scroll || 0) - dx; panel.panY = (panel.panY || 0) - dy; panel.follow = false; }
      return;
    }
    if (flying && panel && panel.kind === 'map' && panel.fdrag && panel.focus) {
      const dx = e.clientX - panel.fdrag.x, dy = e.clientY - panel.fdrag.y;
      panel.fdrag.x = e.clientX; panel.fdrag.y = e.clientY; panel.fdrag.moved += Math.abs(dx) + Math.abs(dy);
      const F = panel.focus;
      if (F.kind !== 'port' && !panel.fdrag.rot) {
        // (a world's view: a drag moves the view's middle, the content following the pointer; a right-drag, or Shift held, turns it)
        const q = UI.pointerUi(e, canvas.getBoundingClientRect()), A = focusAxes(F), k = 1 / Math.max(20, F.rpx || 60), ddx = q.x - panel.fdrag.ux, ddy = q.y - panel.fdrag.uy;
        panel.fdrag.ux = q.x; panel.fdrag.uy = q.y;
        if (panel.fdrag.moved >= 3) panFocus(F, v3.add(v3.mul(A.r, -ddx * k), v3.mul(A.u, ddy * k)));
        return;
      }
      F.yaw -= dx * 0.01;
      F.pitch = Math.max(-1.45, Math.min(1.45, F.pitch + dy * 0.01));
      panel.panAt = now();
      return;
    }
    if (flying && panel && panel.kind === 'galaxy' && panel.drag && panel.cam) {
      const locked = document.pointerLockElement === canvas, dx = locked ? e.movementX : e.clientX - panel.drag.x, dy = locked ? e.movementY : e.clientY - panel.drag.y;
      panel.drag.x = e.clientX; panel.drag.y = e.clientY; panel.drag.moved += Math.abs(dx) + Math.abs(dy);
      panel.cam.yaw -= dx * 0.008;
      panel.cam.pitch = Math.max(-1.45, Math.min(1.45, panel.cam.pitch + dy * 0.008 * (controls.invertFly ? -1 : 1)));
      return;
    }
    if (!flying || (panel && panel.kind !== 'nav')) return;
    if (flying === 'speeder') { if (raceMouse.held) { raceMouse.x = Math.max(-1, Math.min(1, raceMouse.x + e.movementX * 0.006)); raceMouse.y = Math.max(-1, Math.min(1, raceMouse.y + e.movementY * 0.006)); } return; } // (a race: the right button held, the mouse looks round the speeder)
    if (session && session.fcam) { if (document.pointerLockElement === canvas) { camLook.dx += e.movementX; camLook.dy += e.movementY; } else if (drag) { camLook.dx += (e.clientX - drag[0]) * 1.4; camLook.dy += (e.clientY - drag[1]) * 1.4; drag = [e.clientX, e.clientY]; } return; }
    if (flying === 'suit') { if (document.pointerLockElement === canvas) { look.dx += e.movementX; look.dy += e.movementY; } else if (drag) { look.dx += (e.clientX - drag[0]) * 1.4; look.dy += (e.clientY - drag[1]) * 1.4; drag = [e.clientX, e.clientY]; } return; }
    const iy = (flying === 'suit' ? controls.invertWalk : controls.invertFly) ? -1 : 1;
    if (document.pointerLockElement === canvas) nudge(e.movementX * 0.006, -e.movementY * 0.006 * iy);
    else if (drag) { nudge((e.clientX - drag[0]) * 0.008, -(e.clientY - drag[1]) * 0.008 * iy); drag = [e.clientX, e.clientY]; }
  });
  window.addEventListener('mouseup', () => { mouseDown = false; });
  canvas.addEventListener('contextmenu', (e) => { if (flying) e.preventDefault(); });
  canvas.addEventListener('pointerdown', (e) => {
    if (!flying) return;
    if (flying === 'menu') {
      // the main menu: an item under the pointer, chosen, with the menus' click
      const q = UI.pointerUi(e, canvas.getBoundingClientRect()), i = e.button === 0 ? menuAt(mm, q.x / UI.UK, q.y / UI.UK) : -1;
      if (i >= 0) { sound.play('ui'); menuDo(menuClick(mm, i)); }
      return;
    }
    if (flying === 'pause' || flying === 'optmenu' || flying === 'audio' || flying === 'options' || flying === 'graphics') {
      const { px: x, py: y } = UI.pointerUi(e, canvas.getBoundingClientRect());
      const boxes = flying === 'pause' ? pauseBoxes : flying === 'optmenu' ? optBoxes : flying === 'audio' ? audioBoxes : flying === 'graphics' ? gfxBoxes : optionBoxes;
      // (the GRAPHICS list's scroll bar: a click above its thumb a page up, below it a page down)
      const bar = flying === 'graphics' && gfxBoxes.bar;
      if (bar && x >= bar[0] && x < bar[0] + bar[2] && y >= bar[1] && y < bar[1] + bar[3]) { sound.play('ui'); graphicsScroll((y < gfxBoxes.thumb[0] ? -1 : y >= gfxBoxes.thumb[1] ? 1 : 0) * gfxBoxes.fit); return; }
      const i = boxes.findIndex((b) => x >= b[0] && x < b[0] + b[2] && y >= b[1] && y < b[1] + b[3]);
      if (i >= 0) sound.play('ui');
      if (i >= 0 && flying === 'pause') { pauseSel = i; pauseKey('Enter'); }
      else if (i >= 0 && flying === 'optmenu') { om.sel = i; hubKey('Enter'); }
      else if (i >= 0 && flying === 'audio') { audSel = i; const b = boxes[i]; if (b.slider) { setVolume(AUDIO_ROWS[i].id, levelAt((x - b.slider[0]) / (b.slider[1] - b.slider[0]))); audDrag = true; } else audioDo('Enter'); }
      else if (i >= 0 && flying === 'graphics') { gfxSel = i; graphicsKey(e.button === 2 ? 'ArrowLeft' : 'Enter'); } // (a right click steps a setting back)
      else if (i >= 0) { optSel = i; optionsKey('Enter'); }
      return;
    }
    if (flying === 'controls') { if (e.button === 0) clickAt(UI.pointerUi(e, canvas.getBoundingClientRect())); return; }
    if (e.button === 0 && panel && pointerFree() && clickAt(UI.pointerUi(e, canvas.getBoundingClientRect()))) return;
    // a click on the docked menu: that item, chosen (with the menus' click)
    if (e.button === 0 && !panel && flying === 'ship' && pointerFree() && dockLive()) {
      const q = UI.pointerUi(e, canvas.getBoundingClientRect()), i = boxIndex(dock.boxes, q.x, q.y);
      if (i >= 0) { dock.sel = i; if (i < DOCK_TILES.length) dock.col = i; dock.clickAt = now(); dockKey('choose'); return; }
    }
    if (flying === 'speeder' && e.button === 2) { e.preventDefault(); raceMouse.held = true; raceMouse.x = raceMouse.y = 0; return; } // (a race: hold the right button and move to look round)
    if (e.button === 2 && !(panel && panel.kind === 'map' && !(panel.focus && panel.focus.kind === 'port'))) { e.preventDefault(); if (!panel) targetAhead(); return; } // (a right-drag on the 3D orrery or a world's view turns it)
    if (e.button === 0 && !panel && document.pointerLockElement === canvas) mouseDown = true;
    if (panel && panel.kind === 'galaxy' && e.button === 0) {
      const { x, y } = UI.pointerUi(e, canvas.getBoundingClientRect()); // (the maps are laid out on the whole layer)
      panel.mouseHeld = true;
      if (x < UI.UW - 106 || document.pointerLockElement === canvas) {
        // pressed on the picked star (or, the pointer captured, with it in the middle): held, its route
        const locked = document.pointerLockElement === canvas, at = locked ? ((panel.gal && panel.gal.center) || [106, 96]) : [x, y], s = starAt(at[0], at[1], !locked);
        if (s && s.id === panel.selId) { startHold(s, 'mouse'); return; }
      }
      const se = panel.search && panel.gal && panel.gal.search;
      if (se && se.boxes && x >= UI.UW - 106 && document.pointerLockElement !== canvas) {
        const b = se.boxes.find((o) => y >= o.y0 && y < o.y1);
        if (b) searchPick(panel.search.results[b.i]);
        return;
      }
      const rs = panel.rs && panel.gal && panel.gal.rs;
      if (rs && rs.boxes && x >= UI.UW - 106 && document.pointerLockElement !== canvas) {
        const b = rs.boxes.find((o) => y >= o.y0 && y < o.y1);
        if (b) sound.play('ui');
        if (b && b.track) {
          // a click on the max jump slider: set where it lands
          panel.rsSel = b.i;
          const R = routeSet(), full = jumpRange(), k = Math.max(0, Math.min(1, (x - b.track.x0) / (b.track.x1 - b.track.x0)));
          R.maxJump = Math.round(full * (0.25 + 0.75 * k)); if (R.maxJump >= full) R.maxJump = null;
          R.mode = 'fastest'; profile.routeSet = R; panel.preview = null; filterChanged();
        } else if (b) { panel.rsSel = b.i; routeRow(b.i); }
        return;
      }
      const fp = panel.fp && panel.gal && panel.gal.fp;
      if (fp && fp.boxes && x >= UI.UW - 106 && document.pointerLockElement !== canvas) {
        // a page's tab along the top
        const tab = (fp.tabs || []).find((o) => x >= o.x0 && x < o.x1 && y >= o.y0 && y < o.y1);
        if (tab) { sound.play('ui'); panel.fpPage = tab.page; panel.fpSel = 0; return; }
        const b = fp.boxes.find((o) => y >= o.y0 && y < o.y1);
        if (b) {
          sound.play('ui');
          const row = fpRows()[b.i];
          panel.fpSel = b.i;
          const along = b.track ? Math.max(0, Math.min(1, (x - b.track.x0) / (b.track.x1 - b.track.x0))) : null;
          if (row.kind === 'slider' && !radiusRow(row) && !(b.track && y >= b.track.y - 3)) return; // (a slider's label: nothing, its track slides)
          fpAct(row, 0, row.kind === 'slider' || radiusRow(row) ? (b.track && y >= b.track.y - 3 ? along : null) : null);
        }
        return;
      }
      panel.drag = { x: e.clientX, y: e.clientY, moved: 0, locked: document.pointerLockElement === canvas }; return;
    }
    if (panel && panel.kind === 'map' && panel.focus) {
      // a world in focus: drag to turn it; a click on a moon, its station or a settlement targets it
      const { x, y } = UI.pointerUi(e, canvas.getBoundingClientRect());
      panel.fdrag = { x: e.clientX, y: e.clientY, moved: 0, ux: x, uy: y, rot: e.button === 2 || e.shiftKey };
      return;
    }
    if (panel && panel.kind === 'map' && panel.items) {
      // a drag moves the chart about; a click (on letting go, not having moved) picks what's nearest, again targets it
      const { x, y } = UI.pointerUi(e, canvas.getBoundingClientRect());
      panel.cdrag = { ux: x, uy: y, x0: x, y0: y, moved: 0, rot: e.button === 2 || e.shiftKey, button: e.button };
      return;
    }
    if (e.pointerType === 'mouse') drag = [e.clientX, e.clientY];
  });
  window.addEventListener('pointerup', (e) => {
    drag = null; audDrag = false;
    if (e.button === 2) { raceMouse.held = false; raceMouse.x = raceMouse.y = 0; }
    if (panel) panel.mouseHeld = false;
    if (panel && panel.kind === 'map' && panel.cdrag) {
      const d = panel.cdrag; panel.cdrag = null;
      if (d.moved < 3 && panel.items && !panel.focus && d.button !== 2) {
        let best = -1, bd = 8;
        panel.items.forEach((it, i) => { if (!it.at) return; const dd = Math.hypot(it.at[0] - d.x0, it.at[1] - d.y0); if (dd < bd) { bd = dd; best = i; } });
        if (best >= 0) sound.play('ui');
        if (best >= 0) { if (panel.sel === best && !(panel.sysId && panel.sysId !== session.scene.sys.id)) setTarget(panel.items[best].id); panel.sel = best; if (mapView() === '3d') panel.follow = true; } // (the 3D orrery: a click recenters on it)
      }
    }
    if (panel && panel.kind === 'map' && panel.fdrag) {
      const d = panel.fdrag; panel.fdrag = null;
      if (d.moved < 4 && panel.focus && panel.focus.kind !== 'port') {
        // a click on something round the world picks it (the selector goes to it, the view frames it); on the pick
        // again, targets it. Not the world itself: a click on the ball, or on nothing, leaves the pick as it is
        const best = cursorPick(panel.things || [], d.ux, d.uy, true);
        if (best) sound.play('ui');
        if (best && best.id === panel.focus.pick) { if (!(panel.sysId && panel.sysId !== session.scene.sys.id)) setTarget(best.id); }
        else if (best) { panel.focus.pick = best.id; panel.focus.seek = false; }
      }
    }
    if (panel && panel.kind === 'galaxy' && panel.drag) {
      const d = panel.drag; panel.drag = null;
      if (d.moved < 4) sound.play('ui');
      if (d.moved < 4) { if (d.locked) mapPick(...((panel.gal && panel.gal.center) || [106, 96]), 'mouse'); else { const q = UI.pointerUi(e, canvas.getBoundingClientRect()); mapPick(q.x, q.y, 'mouse', true); } } // (a click on a star off the grid picks it; the pointer captured, the sight's)
    }
  });
  canvas.addEventListener('wheel', (e) => {
    // the free camera: the wheel is its speed, a notch a step
    if (flying && session && session.fcam && !panel && !PAUSED.includes(flying)) { e.preventDefault(); const t = performance.now(); if (t - (camLook.wheelAt || 0) > 90) { camLook.wheelAt = t; camSpeed(e.deltaY < 0 ? 1 : -1); } return; }
    // the GRAPHICS screen's list, when it doesn't all fit: a row a notch
    if (flying === 'graphics') { e.preventDefault(); if (e.deltaY) graphicsScroll(e.deltaY > 0 ? 1 : -1); return; }
    if (wheelStep(e)) return; // (the other menus' and option screens' lists, CONTROLS, a panel's list)
    if (flying && panel && panel.kind === 'map') {
      // the system map: in toward the world under the pointer (or the pick), and back out
      e.preventDefault();
      const now2 = performance.now(), fresh = now2 - (panel.wheelLast || 0) > 300; // (a turn of the wheel after a rest)
      panel.wheelLast = now2;
      if (now2 - (panel.wheelAt || 0) < 120) return;
      panel.wheelAt = now2;
      if (!panel.focus) {
        // the chart (or the orrery) zooms about the pointer; zoomed all the way in, on in to the world under it
        const { x, y } = UI.pointerUi(e, canvas.getBoundingClientRect());
        let under = null, bd = 10;
        if (mapView() === '3d') { mapZoom(e.deltaY < 0 ? 1.25 : 0.8, null, null, true); return; } // (the 3D orrery zooms about its middle: the reticle's)
        (panel.items || []).forEach((it) => { if (!it.at) return; const d = Math.hypot(it.at[0] - x, it.at[1] - y); if (d < bd + (it.r || 0)) { bd = d; under = it; } });
        if (under && e.deltaY < 0) panel.sel = panel.items.indexOf(under);
        mapZoom(e.deltaY < 0 ? 1.25 : 0.8, [x, y], under, true);
        return;
      }
      // (zoomed all the way in or out already, a turn that's still going stops there: only a fresh one goes on, into the
      // pick or back a level, so one long scroll doesn't fall through view after view)
      const z = panel.focus.zoom || 1;
      if (!fresh && (e.deltaY < 0 ? z >= ZOOM_HI : z <= ZOOM_LO + 0.02)) return;
      if (panel.focus.kind !== 'port' && e.deltaY < 0) {
        // a world's view: in toward what's round it under the pointer (picked, so the view frames it), and all the way
        // in, into it; over nothing (the ball too), on toward the pick
        // (a pointer held still: the scroll goes on toward the pick it began on, whatever the framing slides under it)
        const { x, y } = UI.pointerUi(e, canvas.getBoundingClientRect()), F = panel.focus, was = F.wheelXY;
        F.wheelXY = [x, y];
        if (!was || Math.hypot(x - was[0], y - was[1]) > 3) {
          const under = cursorPick(panel.things || [], x, y, true);
          if (under && under.id !== F.pick) { F.pick = under.id; F.seek = false; sound.play('ui', { k: 0.25 }); }
        }
      }
      panelKey(e.deltaY < 0 ? '+' : '-');
      return;
    }
    if (!flying || !panel || panel.kind !== 'galaxy' || !panel.cam) return;
    e.preventDefault();
    panel.cam.dist = Math.max(3, Math.min(MAP_FAR_MW, panel.cam.dist * Math.exp(e.deltaY * 0.0015))); panel.cam.distTarget = null; panel.cam.fly = null;
  }, { passive: false });

  return {
    get session() { return session; },
    get flying() { return flying; },
    get panel() { return panel; },
    start, end, resume, saveGame, takeHelm, game,
    /** A line in the game's own toast (the walk's, the menu's note): the GPU's warm-up status and the watchdog's notices (src/main.js). */
    tell: (text, secs) => tell(text, secs),
    /** The main menu: up (in the game), whether it's showing (or a screen opened from it), and its state (for tests). */
    runBenchmark: () => benchStart(), get bench() { return bench; }, // (the in-game benchmark: the developer pages and tests start it; src/bench/)
    showMenu, get menuShown() { return !!mm; }, get mainMenu() { return mm; }, menuKey: (k) => menuNav(k),
    /** Called when the pause screen hands over to the cameras. */
    set onCameras(fn) { onCameras = fn; },
    /** For testing: credits up to at least n (never fewer than you have), saved at once. */
    grantCredits: (n) => { profile.credits = Math.max(profile.credits || 0, Math.floor(n)); save(); return profile.credits; },
    pause: () => hooks.leave(), boardSkiff, boardRover, goOutside: (s) => goOutside(s), enterInterior: (spot) => enterInterior(spot), goConcourse: (s) => goConcourse(s), step, renderer, profile, accept, setTarget, press: onKey,
    /** The speeder races: the race in progress, start one off a board entry or a spec, the frame times (the developer page, tests). */
    get race() { return race; }, get renderer() { return renderer; }, startRace: (m, opts) => race.start(m, opts), devRace: (o) => devRace(o), devOcean: (o) => devOcean(o), devSubCam: (d, p) => devSubCam(d, p), get walkUI() { return walk; },
    /** The racing hub: its ops (open, key, click, hover, model), the panel's state, and the developer's way in (?racinghub=1). */
    hub, get hubPanel() { return panel && panel.kind === 'racing' ? panel : null; }, devHub: (o) => devHub(o),
    sound, targetAhead: () => targetAhead(), spawnPirates: (n = 1) => spawnPirates(n), fire: (on) => { mouseDown = on; }, interdict: () => startInterdiction(),
    goSite: (m, from = 'concourse') => goSite(m, from), siteRun,
    /** For tests and the screenshots: the rover out (the lift sets it down), what is flown now and the view, the seat left and taken again. */
    dev: { landing: feedback, roverWalk, boardRover: (s) => boardRover(s), frameOn: () => gpuFrameOn(), stats: () => renderer.stats, /* (the last frame's numbers: tools/golden-run.mjs --inspect) */ beetleOn: () => beetleOn(), roverBt: () => { const c = session.rover; return c && c.btState; }, get flying() { return flying; }, set flying(v) { flying = v; }, setView: (k, v) => { session.views[k] = v; } },
    /** For tests and the screenshots: Continuum's jump (docs/continuum/): go into the tunnel toward a system now, hold the trip at a share of it, its state. */
    continuum: {
      go: (id) => { const sh = session.ship, sc = session.scene, to = getSystem(session.seed, id, data.space); if (!to) return false; panel = null; session.inside = false; session.at = null; walk.setPlace('ship'); const dir = sysDir(sc.sys, jumpDir(sc.sys.pos, to.pos)); placeArrival(sc, sh, dir); for (let n = 0; n < 1e5 && !(session.preField && session.preField.to === id && session.preField.field); n++) chargeWarm(id); /* (no charge here: its warming done now) */ const o = ortho(dir, [0, 0, 1]); Object.assign(sh, { f: o.f, r: o.r, u: o.u, jumpTo: { id, name: to.name, d: Math.hypot(...to.pos.map((v, i) => v - sc.sys.pos[i])), fuel: 0, cls: to.star && to.star.cls, dir }, mode: 'hyper', hyperT: 0, v: [0, 0, 0] }); flying = 'ship'; return true; },
      hold: (u) => { session.jumpHold = u; }, holdArrival: (t) => { session.arrivalHold = t; }, sceneK: (k) => { session.jumpSceneK = k; },
      /** The card's last picture (RGBA, rows top down) and its size, for the no-cut check. */
      picture: () => { const b = renderer.capture(); return b ? { w: renderer.R.w, h: renderer.R.h, px: Array.from(b) } : null; },
      get state() { const J = session.jump, A = session.arrival; return { jump: J && { phase: J.phase, u: J.u, elapsed: J.elapsed, status: J.destinationStatus, to: J.toSystemId, tries: J.tries }, arrival: A && { kind: A.kind, t: A.t }, systemId: session.systemId, field: session.jumpField && { n: session.jumpField.nStars, band: session.jumpField.nBand, full: session.jumpField.full }, view: jumpView(session), stats: renderer.stats.jump || null, prep: session.destination && session.destination.stats }; },
    },
    /** For tests and the tester: fly a craft by hand. */
    keys, stick,
    /** For tests and the tester: the free camera (its state, or null), in and out. */
    get freeCam() { return session && session.fcam || null; }, enterFreeCam: () => enterFreeCam(), leaveFreeCam: () => leaveFreeCam(),
    /** For tests and the tester: the docked menu (its fade, pick and boxes), and a key on it ('up', 'down', 'left', 'right', 'choose'). */
    dockMenu: dock, dockKey: (k) => dockKey(k),
    /** For tests and the screenshots: the surface waypoints (marks, drop one, clear one, the one in use, the panel, a step of arrival, the target as the HUD has it). */
    wp: { marks: () => wpMarks(), drop: (body, lat, lon, name) => dropMark(session.scene.byId[body], lat, lon, name), clear: (id) => { const m = markById(wpMarks(), id); if (m) clearMark(m); }, active: () => activeWp(), open: () => openWpPanel(), step: () => waypointStep(), info: (id) => targetInfo(id), opts: () => hudOpts(session[flying] || session.ship, session.cam) },
  };
}

export { rankOf, relief, altitude };
