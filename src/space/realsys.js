// The real star systems, made by hand (data/realsystems.json, the space data's `real`), as sol.js makes Sol: each the star
// of id 'real:<key>' the Milky Way's catalog (milkyway.js) puts where it really is, its record the same shape as a
// generated system's (system.js), so everything that reads one reads these. First pass: Alpha Centauri (A and B), Proxima
// Centauri (and its worlds), Sirius (A and the white dwarf B), Barnard's Star and Wolf 359.
//
// - The stars have their published type, mass, radius, temperature and luminosity; a binary's companion goes round its
//   primary on the published relative orbit (star.companion.orbit, a Kepler orbit as the planets': its elements are in
//   the sky plane, turned into the galaxy's frame by the star's direction), from where the calendar day a career begins
//   has it (the same epoch as Sol's: sol.js solEpochMt).
// - The known worlds, and the candidates (marked in b.real.status), go round on Kepler orbits from their periods (a from
//   Kepler's third law where the data has none). What the papers don't give (an inclination, a radius, an atmosphere) is
//   filled in plausibly in the data and named in the body's `generated` list (b.real.generated).
// - The frame is the galaxy's own (no sys.frame), the plane of the orbits the galactic plane unless the data says
//   otherwise.
// - Ports by hand where the story has people (data ports: the same as Sol's), none elsewhere.
//
// Pure: built once for the data, the same every time.
import { LS_PER_AU, LS_PER_RSUN, keplerXYZ } from './system.js';
import { orbitOf, bodyFrom, spinOf, solEpochMt, SIDEREAL_YEAR_D } from './sol.js';
import { EQ2GAL } from './milkyway.js';

const D2R = Math.PI / 180, DAY = 86400, J2000_YEAR = 2000.0;
const RARITY = { O: 1, B: 0.9, A: 0.6, F: 0.35, G: 0.25, K: 0.15, M: 0.05, L: 0.4, T: 0.55, D: 0.6, N: 0.95, BH: 1 };
const BEAUTY = { O: 1, B: 0.9, A: 0.7, F: 0.55, G: 0.5, K: 0.45, M: 0.35, L: 0.45, T: 0.5, D: 0.6, N: 0.9, BH: 1 };

/** The data's record of a real system by its star's id ('real:sirius'), or null. */
export const realData = (id, space) => (id && id.startsWith('real:') && space && space.real && space.real.systems && space.real.systems[id.slice(5)]) || null;

/**
 * The sky plane's axes at a star (J2000 right ascension in hours, declination in degrees) in the galaxy's frame: north,
 * east and the line of sight, away from us: the frame a visual binary's elements are in.
 */
export function skyAxes(raH, decDeg) {
  const a = raH * 15 * D2R, d = decDeg * D2R;
  const eq = { x: [-Math.sin(d) * Math.cos(a), -Math.sin(d) * Math.sin(a), Math.cos(d)], y: [-Math.sin(a), Math.cos(a), 0], z: [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)] };
  const gal = (v) => EQ2GAL.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
  return { x: gal(eq.x), y: gal(eq.y), z: gal(eq.z) };
}

/** The Kepler orbit of a binary's companion about its primary, in the galaxy's frame, from the published sky-plane elements. */
export function binaryOrbit(o, entry, epochMt) {
  const periodS = o.periodYr * SIDEREAL_YEAR_D * DAY;
  const M = (((J2000_YEAR - o.periapsisYear) / o.periodYr) % 1) * 360; // (the mean anomaly at J2000)
  const ref = entry.real && entry.real.ra != null ? skyAxes(entry.real.ra, entry.real.dec) : null;
  return orbitOf({ a: o.aAU * LS_PER_AU, e: o.e, i: o.iDeg, node: o.nodeDeg, peri: o.periDeg, M, period: periodS, frame: 'sky', ref }, epochMt);
}

const built = new WeakMap();
/**
 * A real system's record from the star's entry (galaxy.js starById) and the space data (space.real): { id, name, pos,
 * authored: 'real', star (with .companion for a binary), bodies, byId, ports, relics, epochMt, startMt }. Null for a star
 * the data doesn't have. Built once for the data.
 */
export function realSystem(entry, space) {
  const R = realData(entry.id, space);
  if (!R) return null;
  let mine = built.get(space.real);
  if (!mine) built.set(space.real, mine = new Map());
  if (mine.has(entry.id)) return mine.get(entry.id);
  const { startMt, epochMt } = solEpochMt(space.sol);
  const S = R.star, def = (space.starClasses && space.starClasses[S.cls]) || {};
  const star = {
    name: S.name, cls: S.cls, sub: S.spec, spec: S.spec, label: def.label || 'star', color: def.color || '#fff4ea', scoopable: def.scoopable ?? true, heat: def.heat ?? 1, rate: def.rate ?? 1,
    tempK: S.tempK, mass: S.massSun, radiusSun: S.radiusSun, lum: S.lumSun, radius: S.radiusSun * LS_PER_RSUN,
    rarity: Math.min(1, (RARITY[S.cls] ?? 0.3) + 0.3), beauty: Math.min(1, (BEAUTY[S.cls] ?? 0.4) + 0.2), type: S.cls, authored: 'real',
  };
  if (R.companion) {
    const C = R.companion, o = binaryOrbit(C.orbit, entry, epochMt);
    star.companion = { name: C.name, cls: C.cls, spec: C.spec, tempK: C.tempK, sepAU: C.orbit.aAU, mass: C.massSun, radiusSun: C.radiusSun, lum: C.lumSun, orbit: o, e: C.orbit.e, periodS: o.n ? (Math.PI * 2) / o.n : 0, angle: 0 };
  }
  const bodies = [], byId = {};
  for (const p of R.bodies) {
    const period = p.periodD * DAY;
    const orbit = orbitOf({ a: p.aAU * LS_PER_AU, e: p.e, i: p.iDeg, node: p.nodeDeg, peri: p.periDeg, M: p.MDeg, period, frame: 'system' }, epochMt);
    const b = bodyFrom({ id: p.id, name: p.name, type: p.type, radiusKm: p.radiusKm, massEarth: p.massEarth, atmosphere: p.atmosphere, tempK: p.tempK, about: p.about },
      { kind: 'planet', parent: 'star', cls: 'planet', orbit, aLs: orbit.a, period });
    b.authored = 'real';
    b.real = { status: p.status, generated: p.generated || [], massIsMinimum: !!p.massIsMinimum, source: p.source };
    spinOf(b, { id: p.id, rotH: p.rotH, tiltDeg: 0 }, orbit, epochMt);
    bodies.push(b); byId[b.id] = b;
  }
  const P = R.ports || {}, sid = entry.id, name = R.name || entry.name;
  const ports = R.ports ? {
    stations: (P.stations || []).filter((s) => byId[s.body]).map((s) => ({
      id: `stn:${sid}:${s.slug}`, starId: sid, body: s.body, faction: s.faction || P.faction || 'meridian', outpost: false, kind: 'orbital',
      name: s.name, system: name, ...(s.type ? { type: s.type } : {}), ...(s.orbitKm ? { orbitKm: s.orbitKm } : {}), ...(s.angleDeg != null ? { angle: s.angleDeg * D2R } : {}),
    })),
    bases: (P.bases || []).filter((s) => byId[s.body]).map((s) => ({
      id: `base:${sid}:${s.slug}`, starId: sid, body: s.body, faction: s.faction || P.faction || 'meridian', kind: 'base',
      name: s.name, system: name, world: byId[s.body].name, lat: s.lat * D2R, lon: s.lon * D2R,
    })),
  } : null;
  const sys = { id: entry.id, name, pos: entry.pos.slice(), authored: 'real', star, bodies, byId, ports, relics: [], epochMt, startMt };
  // a companion's place when a career begins (the sky's static view of it, and the system map's, are from here)
  if (star.companion) {
    const k = keplerXYZ(star.companion.orbit, startMt);
    star.companion.angle = Math.atan2(k[1], k[0]);
  }
  mine.set(entry.id, sys);
  return sys;
}
