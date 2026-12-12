// Space-side initial state (also used to upgrade Phase 1 snapshots).
import { MW1_SEED } from './world.js';
import { nearestStar, starVariant } from './galaxy.js';
import { getSystem } from './system.js';
import { initPorts } from './ports.js';

export function initSpace(state, data) {
  initSpaceCore(state, data);
  initPorts(state);
}

function initSpaceCore(state, data) {
  const space = data.space;
  const galaxySeed = MW1_SEED; // (the Milky Way: the one galaxy, every voyage's)
  // (where the voyage begins: the nearest generated sun-like star to Sol, not one of the catalog's real stars, which are made by hand)
  const start =
    nearestStar(galaxySeed, [0, 0, 0], space, (s) => !s.real && (s.cls === 'G' || s.cls === 'K') && !starVariant(galaxySeed, s.id, s.cls, space)) ||
    nearestStar(galaxySeed, [0, 0, 0], space, (s) => space.starClasses[s.cls].scoopable);
  const sys = getSystem(galaxySeed, start.id, space);
  state.space = {
    galaxySeed,
    pos: sys.pos.slice(),
    systemId: start.id,
    systemName: sys.name,
    starClass: sys.star.cls,
    arrivedT: state.t - 2 * 3600,
    surveyed: false,
    detected: [],
    scanned: {},
    visitedBodies: {},
    landedBodies: {},
    agenda: [],
    route: null,
    void: null,
    stranded: false,
    routeRetryT: 0,
    recent: [start.id],
    discoveries: [],
    classesSeen: { [sys.star.type || sys.star.cls]: 1 },
    variantExempt: [],
    typesSeen: {},
    evaFirst: {},
    lifeConfirmed: {},
    awed: {},
    cargo: { ore: 0, ice: 0, bio: 0 },
    stats: { systems: 1, jumps: 0, ly: 0, landings: 0, evas: 0, rovers: 0, roverKm: 0, scans: 0, torpors: 0, torporYears: 0, discoveries: {} },
  };
  const R = sys.star.radius;
  state.ship.flight = {
    mode: 'idle', pos: { x: Math.max(8 * R, 0.5), y: 0 }, v: 0, at: null, target: null, timer: 0,
    jump: null, scoop: null, phases: null, altitudeKm: 0, solarKW: 0.6, externalHeat: 0, entryHeat: 0,
    buffeting: 0, wellRatio: 0, starRadii: 8, targetDist: 0, lastDamageT: 0,
  };
  state.ship.hydroDormant = false;
  state.ship.ops.airlockCycling = false;
  state.traveler.keepsakes = state.traveler.keepsakes || [];
}
