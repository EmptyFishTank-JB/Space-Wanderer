// Sol: the Solar System, made by hand whole from its real numbers (data/sol.json, the space data's `sol`), the star of
// id 'real:sol' at the Milky Way's origin. getSystem (system.js) asks for it before anything is generated; the record is
// the same shape as a generated system's, so everything that reads one reads Sol, with more besides:
//
// - Its frame is the ecliptic of J2000: x toward the March equinox, z the ecliptic's north. sys.frame turns the
//   galaxy's directions into it (the IAU's galactic-to-equatorial rotation, then the obliquity), so the sky and the
//   jumps in and out line up with the real sky.
// - Every planet, dwarf planet, small body and moon goes round on a Kepler orbit (b.orbit: eccentric and inclined; the
//   moons' to their primary's equator or to the ecliptic, as their data says), set going so the planets stand where
//   they really are on the calendar day a career begins (sol.json's startUtc, at config's missionStart): mission time
//   runs on from there one second a second, so a mission second maps to the calendar by solEpochMt.
// - Each world turns about its IAU pole (b.pole, in the ecliptic frame), its rotation signed (backward for Venus,
//   Uranus and Pluto), its prime meridian where the IAU has it (b.meridian0, its angle at mission second 0, east of
//   b.poleNode, the node of its equator on Earth's); a locked moon keeps its face to its primary.
// - Relics set by hand (sys.relics): a thing at rest at a fixed place (the DSCF Charon, from the user's Echoes), not on an orbit.
// - Rings by their real bands, gaps and optical depths (b.ring.bands, .gaps: celestial.js ringProfile draws them);
//   belts with a shape and named clusters (belts.js); its ports placed by hand (sys.ports: ports.js).
// - Each body has a class (planet, dwarf, asteroid, centaur, tno, comet, moon, irregular), its group (the belt it
//   belongs to, for the map) and minor: the small ones the work boards and the map's orrery leave out.
//
// Pure: built once for the data, the same every time.
import { LS_PER_AU, KM_PER_LS, ORE, BEAUTY, RARITY, keplerE } from './system.js';
import { baseSecondsFor } from '../sim/clock.js';
import { hashString, seedRng, rand } from '../sim/rng.js';
import { EQ2GAL } from './milkyway.js';

const D2R = Math.PI / 180, TAU = Math.PI * 2, DAY = 86400;
/** The obliquity of the ecliptic at J2000 (degrees, IAU). */
export const OBLIQUITY_DEG = 23.4392911;
const EPS = OBLIQUITY_DEG * D2R, cE = Math.cos(EPS), sE = Math.sin(EPS);
/** A sidereal year, days: a body's period round the Sun is this times a (AU) to the 3/2. */
export const SIDEREAL_YEAR_D = 365.25636;
const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);
/** The mission calendar's start when the data doesn't say (data/config.json's missionStart). */
const MISSION_START = { year: 31, dayOfYear: 139, hour: 5.4 };
/** Body ids the flight keeps for itself: never a body's. */
export const RESERVED_IDS = ['star', 'station', 'companion'];

// ───────── frames ─────────
/** An equatorial (J2000) direction in the ecliptic frame. */
export const eqToEcl = (v) => [v[0], v[1] * cE + v[2] * sE, -v[1] * sE + v[2] * cE];
/** An ecliptic direction in the equatorial (J2000) frame. */
export const eclToEq = (v) => [v[0], v[1] * cE - v[2] * sE, v[1] * sE + v[2] * cE];
/** The ecliptic direction of a J2000 right ascension and declination (degrees). */
export function raDecToEcl(ra, dec) {
  const a = ra * D2R, d = dec * D2R;
  return eqToEcl([Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)]);
}
/**
 * Sol's frame: the 3×3 matrix taking a direction in the galaxy's frame (milkyway.js: x toward the galactic center, y
 * toward longitude 90°, z the north galactic pole) into Sol's ecliptic frame. Its rows are the ecliptic's axes in the
 * galaxy's frame: back to equatorial by the IAU rotation (transposed), then tipped by the obliquity.
 */
export function solFrame() {
  const col = (j) => [EQ2GAL[0][j], EQ2GAL[1][j], EQ2GAL[2][j]]; // (the equatorial axes in the galaxy's frame)
  const X = col(0), Y = col(1), Z = col(2);
  const row = (a, b, c) => [a * X[0] + b * Y[0] + c * Z[0], a * X[1] + b * Y[1] + c * Z[1], a * X[2] + b * Y[2] + c * Z[2]];
  return [row(1, 0, 0), row(0, cE, sE), row(0, -sE, cE)];
}

const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const comb = (k1, v1, k2, v2, k3 = 0, v3 = [0, 0, 0]) => [k1 * v1[0] + k2 * v2[0] + k3 * v3[0], k1 * v1[1] + k2 * v2[1] + k3 * v3[1], k1 * v1[2] + k2 * v2[2] + k3 * v3[2]];
const wrap = (a) => ((a % TAU) + TAU) % TAU;
/** A number 0..1 from a body's id and a tag: the same every time. */
const u01 = (id, tag) => rand(seedRng(hashString(`sol|${id}|${tag}`)));

/**
 * The node of a body's equator on Earth's (the IAU's reference for its prime meridian: at right ascension α0 + 90°), in
 * the ecliptic frame, from its pole (ecliptic).
 */
function poleNodeOf(pole) {
  const q = eclToEq(pole), a = Math.atan2(q[1], q[0]);
  return eqToEcl([-Math.sin(a), Math.cos(a), 0]);
}

/** When a career begins, as a mission second, and the mission second of J2000 (the data's epoch). */
export function solEpochMt(sol) {
  const startMt = baseSecondsFor((sol && sol.missionStart) || MISSION_START);
  const sinceJ2000 = ((sol && sol.startUtc ? Date.parse(sol.startUtc) : Date.UTC(2026, 11, 6, 5, 24)) - J2000_MS) / 1000;
  return { startMt, epochMt: startMt - sinceJ2000 };
}

/**
 * An orbit from its elements: a (Ls), e, i, node, peri (degrees, to a reference plane given by its axes ref: { x, y, z },
 * the ecliptic's by default), M (degrees at J2000) and its period (s). The mean anomaly is kept as M0, its value at
 * mission second 0, so where it is needs no epoch: M = M0 + n mt.
 */
export function orbitOf({ a, e, i, node, peri, M, period, frame = 'ecliptic', ref = null }, epochMt) {
  if (i < 0) { i = -i; node += 180; peri += 180; } // (the same orbit, its inclination positive: Earth's J2000 is a hair below 0)
  const I = i * D2R, O = node * D2R, w = peri * D2R;
  const cO = Math.cos(O), sO = Math.sin(O), cw = Math.cos(w), sw = Math.sin(w), cI = Math.cos(I), sI = Math.sin(I);
  let P = [cO * cw - sO * sw * cI, sO * cw + cO * sw * cI, sw * sI];
  let Q = [-cO * sw - sO * cw * cI, -sO * sw + cO * cw * cI, cw * sI];
  if (ref) { P = comb(P[0], ref.x, P[1], ref.y, P[2], ref.z); Q = comb(Q[0], ref.x, Q[1], ref.y, Q[2], ref.z); }
  const n = TAU / period;
  return { a, e, iDeg: i, nodeDeg: node, periDeg: peri, frame, n, M0: wrap(M * D2R - n * epochMt), P, Q, N: norm(cross(P, Q)) };
}

// what a class is called, for the panels
const CLASS_LABEL = { planet: 'planet', dwarf: 'dwarf planet', asteroid: 'asteroid', centaur: 'centaur', tno: 'trans-Neptunian object', comet: 'comet', moon: 'moon', irregular: 'irregular moon' };
const GROUP_LABEL = { 'main-belt': 'main-belt asteroid', 'near-earth': 'near-Earth asteroid', 'trojans-l4': 'Jupiter trojan (L4)', 'trojans-l5': 'Jupiter trojan (L5)', hildas: 'Hilda asteroid', 'kuiper-belt': 'Kuiper belt object', 'scattered-disc': 'scattered disc object' };
// what's said of a body the data has no words for
const ABOUT = {
  dwarf: (b) => `A dwarf planet${b.groupName ? ` of the ${b.groupName.toLowerCase()}` : ''}: round under its own weight, sharing its orbit with others.`,
  asteroid: (b) => `${b.classLabel[0].toUpperCase()}${b.classLabel.slice(1)}: a rock left over from the planets' making.`,
  centaur: () => 'A centaur: an icy body on an unstable orbit among the giant planets, out of the Kuiper belt.',
  tno: (b) => `${b.classLabel[0].toUpperCase()}${b.classLabel.slice(1)}: an icy world out past Neptune.`,
  comet: (b) => `${b.classLabel[0].toUpperCase()}${b.classLabel.slice(1)}: a dirty snowball, its tail grown only near the Sun.`,
  moon: (b) => `A moon of ${b.parentName}.`,
  irregular: (b) => `An irregular moon of ${b.parentName}: a captured body on a distant, tilted orbit.`,
};
// the density a body is made of, when only its size is known (kg/m³)
const DENSITY = { icy: 1500, rocky: 2600, high_metal: 3500, metal_rich: 4500 };
const M_EARTH = 5.972e24, GIANT = ['gas_giant', 'ice_giant'];

/** The record every body gets, generated or not: the generated systems' fields (system.js bodyRecord) and Sol's own. */
export function bodyFrom(src, { kind, parent, cls, orbit, aLs, sunA = aLs, period, parentName, groupName }) {
  const type = src.type, giant = GIANT.includes(type), R = src.radiusKm;
  const mass = src.massEarth ?? ((4 / 3) * Math.PI * (R * 1000) ** 3 * (DENSITY[type] || 2000)) / M_EARTH;
  const gravity = mass / (R / 6371) ** 2, atmosphere = src.atmosphere || 'none';
  const tempK = src.tempK ?? Math.round(270 / Math.sqrt(Math.max(0.05, sunA / LS_PER_AU))); // (as warm as sunlight leaves it, where the data hasn't its own)
  const landable = !giant && atmosphere !== 'crushing' && gravity < 2.6 && tempK < 750 && type !== 'water_world';
  const volcanism = !!src.volcanism, bio = src.id === 'earth' ? 4 : 0;
  const rings = !!src.ringed;
  const minor = ['asteroid', 'centaur', 'tno', 'comet'].includes(cls) || ((cls === 'moon' || cls === 'irregular') && R < 150);
  const b = {
    id: src.id, name: src.name, kind, parent, type, class: cls, minor, authored: 'sol', look: src.look,
    a: aLs, period, phase0: wrap(orbit.M0 + (orbit.nodeDeg + orbit.periDeg) * D2R), orbit,
    radius: R / KM_PER_LS, radiusKm: R, mass, gravity, tempK, atmosphere, volcanism, rings, landable,
    signals: { geo: volcanism ? 3 : 0, bio, anomaly: null }, ore: ORE[type] ?? 0, ice: type === 'icy' || (tempK < 200 && !giant),
    beauty: Math.min(1, (BEAUTY[type] ?? 0.2) + (rings ? 0.3 : 0) + (volcanism ? 0.08 : 0) + (atmosphere === 'thin' ? 0.05 : 0)),
    rarity: Math.min(1, (RARITY[type] ?? 0.1) + (rings && !giant ? 0.5 : 0) + (bio ? 0.4 : 0)), hue: u01(src.id, 'hue'),
    tiltDeg: src.tiltDeg ?? 0,
  };
  if (src.group) b.group = src.group;
  if (src.locked) b.locked = true;
  if (src.chaotic) b.chaotic = true;
  // what it's called, and what's said of it
  const q = (orbit.a / LS_PER_AU) * (1 - orbit.e);
  b.classLabel = cls === 'tno' && q > 50 ? 'detached object' : cls === 'comet' ? (period / (365.25 * DAY) < 200 ? 'periodic comet' : 'long-period comet') : (cls === 'asteroid' && GROUP_LABEL[src.group]) || CLASS_LABEL[cls] || cls;
  b.about = src.about || (ABOUT[cls] ? ABOUT[cls]({ classLabel: b.classLabel, parentName, groupName }) : undefined);
  if (!b.about) delete b.about;
  return b;
}

/**
 * How a body turns: about its IAU pole with its prime meridian (W0) where the data has them; else tilted from its orbit's
 * axis by its obliquity, toward a side of its own; its rotation signed, nominal (10 to 50 hours) where unknown.
 */
export function spinOf(b, src, orbit, epochMt) {
  const rotS = src.rotH ? src.rotH * 3600 : (10 + u01(src.id, 'rot') * 40) * 3600;
  let pole;
  if (src.poleRA != null) pole = raDecToEcl(src.poleRA, src.poleDec);
  else {
    const t = (src.tiltDeg || 0) * D2R, ph = u01(src.id, 'tilt') * TAU;
    pole = norm(comb(Math.cos(t), orbit.N, Math.sin(t) * Math.cos(ph), orbit.P, Math.sin(t) * Math.sin(ph), orbit.Q));
  }
  const W0 = src.W0 != null ? src.W0 * D2R : u01(src.id, 'meridian') * TAU;
  Object.assign(b, { pole, poleNode: poleNodeOf(pole), rotS, meridian0: wrap(W0 - (TAU / rotS) * epochMt) });
}

/** A world's rings by their bands (radii and km), gaps and visible sheet, as celestial.js ringGeom and ringProfile read them. */
function ringFrom(R, rs) {
  const bands = rs.bands.map((x) => ({ name: x.name, inner: x.innerKm / R, outer: x.outerKm / R, innerKm: x.innerKm, outerKm: x.outerKm, k: x.density, tau: x.tau, rock: x.dust ? 0 : x.density, tint: x.tint, ...(x.dust ? { dust: true } : {}), ...(x.dustFrac != null ? { dustFrac: x.dustFrac } : {}) }));
  const gaps = (rs.gaps || []).map((g) => ({ name: g.name, inner: g.innerKm / R, outer: g.outerKm / R, innerKm: g.innerKm, outerKm: g.outerKm }));
  const sheet = rs.sheetKm || Math.max(...rs.bands.map((x) => x.outerKm));
  const innerKm = Math.min(...rs.bands.map((x) => x.innerKm));
  // the tint the sheet has from afar: its bands' colors, the densest counting most
  const w = bands.filter((x) => x.outerKm <= sheet).reduce((s, x) => s + x.k * (x.outerKm - x.innerKm), 0) || 1;
  const tint = [0, 1, 2].map((c) => Math.round(bands.filter((x) => x.outerKm <= sheet).reduce((s, x) => s + x.tint[c] * x.k * (x.outerKm - x.innerKm), 0) / w));
  return { inner: innerKm / R, outer: sheet / R, bands, gaps, tint, widthKm: Math.round(sheet - innerKm), innerKm, sheetKm: sheet };
}

const built = new WeakMap();
/**
 * Sol's system record from the star's entry (milkyway.js) and the space data (space.sol, data/sol.json). Built once
 * for the data. The record: { id, name, pos, authored: 'sol', frame, epochMt, startMt, star, bodies, byId, ports, relics }.
 */
export function solSystem(entry, space) {
  const S = space.sol;
  const got = built.get(S);
  if (got && got.id === entry.id) return got;
  const { startMt, epochMt } = solEpochMt(S);
  const yearsToStart = (startMt - epochMt) / (365.25 * DAY), daysToStart = (startMt - epochMt) / DAY;
  const def = (space.starClasses && space.starClasses[S.sun.cls]) || {};
  const sunR = S.sun.radiusKm / KM_PER_LS;
  const star = {
    name: S.sun.name, cls: S.sun.cls, sub: S.sun.sub, label: def.label || 'yellow dwarf', color: def.color || '#fff4ea', scoopable: def.scoopable ?? true,
    heat: def.heat ?? 1, rate: def.rate ?? 1, tempK: S.sun.tempK, mass: S.sun.massSun, radiusSun: S.sun.radiusKm / 695700, lum: S.sun.lumSun, radius: sunR,
    rarity: 0.25, beauty: 0.5, type: S.sun.cls, authored: 'sol',
  };
  spinOf(star, { ...S.sun, id: 'sun' }, null, epochMt);
  const bodies = [], byId = {};
  const add = (b) => { bodies.push(b); byId[b.id] = b; return b; };
  const beltName = Object.fromEntries((S.belts || []).map((x) => [x.id, x.name]));
  const ringsOf = S.rings || {};

  // the planets: JPL's J2000 elements to the ecliptic (their mean motion from Kepler's third law)
  for (const p of S.planets) {
    const period = SIDEREAL_YEAR_D * p.a ** 1.5 * DAY;
    const orbit = orbitOf({ a: p.a * LS_PER_AU, e: p.e, i: p.i, node: p.node, peri: p.varpi - p.node, M: p.L - p.varpi, period }, epochMt);
    const b = add(bodyFrom({ ...p, ringed: !!ringsOf[p.id] }, { kind: 'planet', parent: 'star', cls: 'planet', orbit, aLs: orbit.a, period }));
    spinOf(b, p, orbit, epochMt);
  }
  // the dwarf planets, asteroids, centaurs, the bodies out past Neptune, the comets
  for (const s of S.small) {
    const period = SIDEREAL_YEAR_D * s.a ** 1.5 * DAY;
    const orbit = orbitOf({ a: s.a * LS_PER_AU, e: s.e, i: s.i, node: s.node, peri: s.peri, M: s.M, period }, epochMt);
    const b = add(bodyFrom({ ...s, ringed: !!ringsOf[s.id] }, { kind: 'planet', parent: 'star', cls: s.class || 'asteroid', orbit, aLs: orbit.a, period, groupName: beltName[s.group] }));
    if (s.poleRA != null || !(S.moons || []).some((m) => m.parent === s.id && m.frame === 'ecliptic')) spinOf(b, s, orbit, epochMt);
  }
  // the moons: in their primary's equator (its pole and node the frame) or the ecliptic's; nodes, periapses and mean
  // anomalies where the data has them (the Moon's, carried on to the career's start by their precession), else seeded
  const moonSrc = new Map((S.moons || []).map((m) => [m.id, m]));
  const seeded = (m, tag) => u01(m.id, tag) * 360;
  for (const m of S.moons || []) {
    const P = byId[m.parent];
    if (!P) continue;
    const period = m.periodD * DAY;
    // co-orbital moons share their host's orbit, a little ahead of it or behind
    const host = m.coorbital ? moonSrc.get(m.coorbital) : null;
    let node = m.node ?? seeded(host || m, 'node'), peri = m.peri ?? seeded(host || m, 'peri'), M = m.M ?? (seeded(host || m, 'M') + (m.lead || 0));
    if (m.nodeRate || m.periRate) {
      // (the elements as they are when the career begins: the node and periapsis turned on, the mean longitude kept)
      const L = node + peri + M + (360 / m.periodD) * daysToStart;
      node += (m.nodeRate || 0) * yearsToStart; peri += (m.periRate || 0) * yearsToStart;
      M = L - node - peri - (360 / m.periodD) * daysToStart;
    }
    const frame = m.frame === 'ecliptic' || !P.pole ? 'ecliptic' : 'equator';
    // (about the way the world turns: its pole, or the pole opposite where it turns backward (Uranus, Pluto), so a
    // regular moon goes round with its world's day and an inclination over 90° alone makes one retrograde (Triton))
    const sp = P.rotS < 0 ? P.pole.map((v) => -v) : P.pole;
    const ref = frame === 'equator' ? { x: P.poleNode, y: cross(sp, P.poleNode), z: sp } : null;
    const orbit = orbitOf({ a: m.aKm / KM_PER_LS, e: m.e, i: m.i, node, peri, M, period, frame, ref }, epochMt);
    const b = add(bodyFrom(m, { kind: 'moon', parent: m.parent, cls: m.irregular ? 'irregular' : 'moon', orbit, aLs: orbit.a, sunA: P.a, period, parentName: P.name }));
    if (!m.locked) spinOf(b, m, orbit, epochMt);
  }
  // a dwarf planet with no pole of its own turns in the plane of its first moon's orbit (as Haumea's ring lies in
  // Hi'iaka's)
  for (const b of bodies) {
    if (b.pole || b.kind !== 'planet') continue;
    const moon = bodies.find((m) => m.parent === b.id);
    const src = S.small.find((s) => s.id === b.id) || {};
    if (moon) {
      const pole = moon.orbit.N;
      const W0 = src.W0 != null ? src.W0 * D2R : u01(b.id, 'meridian') * TAU, rotS = src.rotH ? src.rotH * 3600 : (10 + u01(b.id, 'rot') * 40) * 3600;
      Object.assign(b, { pole, poleNode: poleNodeOf(pole), rotS, meridian0: wrap(W0 - (TAU / rotS) * epochMt) });
      b.tiltDeg = Math.round((Math.acos(Math.max(-1, Math.min(1, dot(pole, b.orbit.N)))) / D2R) * 100) / 100;
    } else spinOf(b, src, b.orbit, epochMt);
  }
  // a world locked to its moon as its moon is to it (Pluto, Charon: sol.json's faces): its day the moon's month, its
  // prime meridian under the moon
  for (const b of bodies) {
    const src = S.small.find((s) => s.id === b.id) || S.planets.find((s) => s.id === b.id);
    const m = src && src.faces && byId[src.faces];
    if (!m || !b.pole) continue;
    const o = m.orbit, E = keplerE(o.M0, o.e), r = norm(comb(Math.cos(E) - o.e, o.P, Math.sqrt(1 - o.e * o.e) * Math.sin(E), o.Q));
    b.rotS = Math.sign(b.rotS || 1) * m.period;
    b.meridian0 = wrap(Math.atan2(dot(r, cross(b.pole, b.poleNode)), dot(r, b.poleNode)));
  }
  // one pole convention for the textures (looks.js): the pole on the ecliptic's north side (the IAU's, for the worlds
  // that have one), the turning signed; one that came out south (a dwarf planet's from its moon's orbit) turned over,
  // its prime meridian kept where it was. The tilt read out is the acute angle to its orbit's axis.
  for (const b of [star, ...bodies]) {
    if (!b.pole) continue;
    if (b.pole[2] < 0) Object.assign(b, { pole: b.pole.map((v) => -v), poleNode: b.poleNode.map((v) => -v), rotS: -b.rotS, meridian0: wrap(Math.PI - b.meridian0) });
    if (b.orbit) { const t = Math.acos(Math.max(-1, Math.min(1, dot(b.pole, b.orbit.N)))) / D2R; b.tiltDeg = Math.round(Math.min(t, 180 - t) * 100) / 100; }
  }
  // the rings, on the worlds that have them
  for (const [id, rs] of Object.entries(ringsOf)) { const b = byId[id]; if (b) { b.rings = true; b.ring = ringFrom(b.radiusKm, rs); } }
  // the belts: a heading on the map for each, and places to drop out at in most
  for (const x of S.belts || []) {
    const au = x.au ?? ((x.innerAU || 0) + (x.outerAU || 0)) / 2;
    const belt = {
      id: x.id, name: x.name, short: x.short, kind: 'belt', parent: 'star', type: 'belt', shape: x.shape || 'ring', authored: 'sol',
      a: au * LS_PER_AU, inner: (x.innerAU ?? au) * LS_PER_AU, outer: (x.outerAU ?? au) * LS_PER_AU, inclDeg: x.incl || 0,
      period: SIDEREAL_YEAR_D * au ** 1.5 * DAY, phase0: 0, radius: 0, beauty: 0.3, rarity: 0.1, landable: false,
      signals: { geo: 0, bio: 0, anomaly: null }, ore: x.ice ? 0.4 : 0.8, ice: !!x.ice, about: x.note,
      clusters: (x.clusters || []).map((c) => ({ ...c, follow: c.follow || x.follow || null })),
    };
    if (x.gaps) belt.kirkwood = x.gaps.map((g) => ({ name: g.name, a: g.au * LS_PER_AU }));
    add(belt);
  }
  // the ports made by hand: stations round their worlds, settlements where they stand
  const P = S.ports || {}, sid = entry.id;
  const ports = {
    stations: (P.stations || []).filter((s) => byId[s.body]).map((s) => ({
      id: `stn:${sid}:${s.slug}`, starId: sid, body: s.body, faction: s.faction || P.faction || 'meridian', outpost: false, kind: 'orbital',
      name: s.name, system: entry.name || 'Sol', ...(s.type ? { type: s.type } : {}), ...(s.orbitKm ? { orbitKm: s.orbitKm } : {}), ...(s.angleDeg != null ? { angle: s.angleDeg * D2R } : {}),
    })),
    bases: (P.bases || []).filter((s) => byId[s.body]).map((s) => ({
      id: `base:${sid}:${s.slug}`, starId: sid, body: s.body, faction: s.faction || P.faction || 'meridian', kind: 'base',
      name: s.name, system: entry.name || 'Sol', world: byId[s.body].name, lat: s.lat * D2R, lon: s.lon * D2R,
    })),
  };
  // the relics set by hand: a thing at rest at a fixed place in the ecliptic frame (km from the Sun), not on an orbit
  // (the DSCF Charon, out in the Kuiper belt: lon, lat and distance; its bow (the way its spine points) as a direction)
  const dirOf = (lonDeg, latDeg) => [Math.cos(latDeg * D2R) * Math.cos(lonDeg * D2R), Math.cos(latDeg * D2R) * Math.sin(lonDeg * D2R), Math.sin(latDeg * D2R)];
  const relics = (S.relics || []).map((g) => ({
    ...g, p: dirOf(g.lonDeg, g.latDeg).map((v) => v * g.au * LS_PER_AU * KM_PER_LS), bow: g.bowLonDeg != null ? dirOf(g.bowLonDeg, g.bowLatDeg || 0) : [1, 0, 0],
  }));
  const sys = { id: entry.id, name: entry.name || 'Sol', pos: entry.pos.slice(), authored: 'sol', frame: solFrame(), epochMt, startMt, star, bodies, byId, ports, relics };
  built.set(S, sys);
  return sys;
}
