// The ship's own star system in three dimensions, at its real scale: the
// star and every planet and moon as spheres of their actual radius, where the
// simulation has them right now (a generated system's plane is z = 0; Sol's
// worlds go round on Kepler orbits of their own, eccentric and inclined, in its
// ecliptic frame), each turning on its own axis; the station in orbit round its
// host world, an eight-sided drum turning on its axis with its slot in the
// forward face; settlements on the ground. Distances in km (doubles carry a
// whole system to under a millimeter); a planet's ground has relief, the same
// function for the eye and the wheels. Pure: no DOM.
import { isLakeWorld, lakeWet, lakeGround, iceMarginM } from './lakes.js';
import { STATION_TYPES, stationTypeOf, solidHit } from './stationtypes.js';
import { getSystem, bodyPos, KM_PER_LS, keplerAt, keplerEAt } from '../space/system.js';
import { stationsIn, basesIn, inhabited } from '../space/ports.js';
import { starById } from '../space/galaxy.js';
import { hash, strHash, fbm3, noise3 } from '../render/gfx.js';
import { rockOf, rockFacetZ, tangentFrame } from './rocks.js';
import { defaultVersion, versionOf, TERRAIN_V1, TERRAIN_V2, TERRAIN_V3 } from './terrain-version.js';
import { planetOn } from './planet-gen.js';
import { felt3, heightSmooth3, heightNoRivers3, finestSpacingM, hasV3 } from './terrain3.js';
import { boundKm } from './geology.js';
import { terrainBase3 } from './terrain.js';
import { scatterTop, PAD_CLEAR } from './scatter.js';
import { bodyTexture, TEX_W, TEX_H, craterSpots } from '../render/celestial.js';
import { coastDry, coastBedAt, coastBedXY, coastPlateau, hasCoast, bodyToCoast, DAMIAN_COAST } from './coast.js';
import { oceanSite } from './oceanstation.js';
import { cityRadiusKm } from '../city/gen.js';
import { riverAt, terrainFor, terrainUnit, peekTerrain } from './terrain.js';

// ───────── vectors ─────────
export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, k) => [a[0] * k, a[1] * k, a[2] * k],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k],
};
/** Rotate v about a unit axis by angle a (Rodrigues). */
export function rotate(v, axis, a) {
  const c = Math.cos(a), s = Math.sin(a), d = v3.dot(axis, v), x = v3.cross(axis, v);
  return [v[0] * c + x[0] * s + axis[0] * d * (1 - c), v[1] * c + x[1] * s + axis[1] * d * (1 - c), v[2] * c + x[2] * s + axis[2] * d * (1 - c)];
}

const G0 = 9.81;
// sized for the ship (141 m long, 62 m across, 27 m deep): the slot takes it only turned square to it
// the hangar inside: an octagonal prism round the axis, the drum's own shape (A: the distance from the axis to each face),
// pads on every face; y and z are its bounds
export const STATION = (() => {
  // the drum (drum2, 2026-12-20): a cube 1800 m on a side (its length equals its face width), the four long edges chamfered into a regular
  // octagon (apothem 900, side 1800 / (1 + sqrt 2)), then every rim edge chamfered back half its own span, into both faces: the end plates
  // are octagons of apothem 900 - side / 2. R is the circumference's radius (its corners): what the old code calls R still means that.
  const W = 1800, side = W / (1 + Math.SQRT2), rim = side / 2, apo = W / 2;
  return {
    R: apo / Math.cos(Math.PI / 8), L: W, apothem: apo, rim, plate: apo - rim, side, slotW: 200, slotH: 54, spin: (Math.PI * 2) / 75,
    // the hangar: apothem 330, from 140 m ahead of the back face to the tunnel's end; the tunnel 150 m, from the front plate to the hangar's front wall
    hangar: { x: [-W / 2 + 140, W / 2 - 150], A: 330, y: [-330, 330], z: [-330, 330] }, tunnel: 150,
    // the bays between the hulls: each pad is a lift that lowers its ship into a bay of its own (bays.js)
    bay: { depth: { S: 36, M: 48, L: 66 }, deck: 4, margin: 6 }, // (each bay: its height below the hangar wall; the lift's travel is depth - deck; the bay's walls stand margin m outside the pad's edge)
  };
})();
/** The hangar's eight faces: each one's outward direction from the axis (station m: y right, z up); face 6 is the floor. */
export const FACES = Array.from({ length: 8 }, (_, k) => [0, Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]);
/** How far a point is out from the axis, as the octagon measures it (its distance to the nearest face's plane, from the axis). */
export const octR = (y, z) => Math.max(Math.abs(y), Math.abs(z), (Math.abs(y) + Math.abs(z)) * Math.SQRT1_2);
/** The face a point is over (its index in FACES), by its angle round the axis. */
export const faceOf = (y, z) => ((Math.round(Math.atan2(z, y) / (Math.PI / 4)) % 8) + 8) % 8;
const GIANT = ['gas_giant', 'ice_giant'];
/** Has it ground to stand on (not a giant's clouds, not a star)? */
export const solid = (b) => b.kind !== 'star' && !GIANT.includes(b.type);

/**
 * The system as it stands at mission time mt (s): { sys, star, bodies, byId,
 * station, bases }. Each body: { id, name, kind, type, b (the sim's body),
 * c: center [km], R: km, axis, spin (rad), g (m/s² at the surface), landable,
 * rings, atmosphere, relief (km of terrain), seed }.
 */
export function systemScene(seed, systemId, space, mt) {
  const sys = getSystem(seed, systemId, space);
  const out = { sys, seed, mt, t: 0, bodies: [], byId: {}, station: null, bases: [], texSeed: strHash(sys.id) };
  // the star by name: its own (Sol's Sun), else the system's, or with a companion star (" B"), the primary's " A"; its
  // pole and turning as the data has them (Sol's), else upright, a turn in 600 hours
  const SS = sys.star;
  const star = { id: 'star', name: SS.name || (SS.companion ? `${sys.name} A` : sys.name), kind: 'star', type: 'star', b: SS, c: [0, 0, 0], R: SS.radius * KM_PER_LS, axis: SS.pole ? SS.pole.slice() : [0, 0, 1], period: SS.rotS || 600 * 3600, spin: 0, landable: false, relief: 0, seed: strHash(`${seed}:${systemId}:star`) % 100000, scoopable: !!SS.scoopable };
  if (SS.meridian0) star.spin0 = SS.meridian0;
  out.star = star;
  out.bodies.push(star);
  for (const b of sys.bodies) {
    if (b.kind === 'belt' || !(b.radius > 0)) continue;
    const h = strHash(`${seed}:${b.id}`);
    const tilt = (hash(h, 5) - 0.5) * 0.6, tiltDir = hash(h, 6) * Math.PI * 2;
    // (its pole and its turning where they're known, Sol's worlds' (sol.js); else a tilt and a day from its hash)
    const axis = b.pole ? b.pole.slice() : [Math.sin(tilt) * Math.cos(tiltDir), Math.sin(tilt) * Math.sin(tiltDir), Math.cos(tilt)];
    const R = b.radiusKm || b.radius * KM_PER_LS;
    const body = {
      id: b.id, name: b.name, kind: b.kind, type: b.type, b, c: [0, 0, 0], R, axis, period: b.rotS || (10 + hash(h, 7) * 40) * 3600, spin: 0,
      g: (b.gravity || 0.1) * G0, landable: !!b.landable, rings: b.rings, atmosphere: b.atmosphere,
      relief: GIANT.includes(b.type) ? 0 : Math.min(8, R * 0.0012) * (b.type === 'icy' ? 0.6 : 1), seed: h % 100000,
    };
    if (b.meridian0) body.spin0 = b.meridian0; // (its prime meridian's angle at mission second 0)
    out.bodies.push(body);
  }
  // (longitude east from e1: the node of its equator on Earth's where the data has its pole, else any square to the axis)
  for (const b of out.bodies) { out.byId[b.id] = b; b.basis = b.b && b.b.poleNode ? basisRef(b.axis, b.b.poleNode) : basisOf(b.axis); b.texSeed = out.texSeed; b.seas = (b.type === 'earth_like' && b.relief > 0) || b.type === 'water_world'; } // (a water world: sea the whole way round)
  // a body on a Kepler orbit of its own (Sol's, round the Sun or its world): e1, e2 toward its periapsis and on along
  // its way, n its orbit's axis; a locked one turning about that axis once an orbit, its prime meridian toward its world
  for (const b of out.bodies) {
    const o = b.b && b.b.orbit;
    if (!o) continue;
    b.orbit = { kepler: o, e1: o.P, e2: o.Q, n: o.N, incl: o.iDeg * (Math.PI / 180) };
    if (b.b.locked) {
      // (its pole on the ecliptic's north side, as every Sol texture's north is (looks.js): one going round backward
      // (Triton, Uranus's moons, Charon) turns backward about it)
      const back = o.N[2] < 0;
      b.axis = back ? o.N.map((v) => -v) : o.N.slice(); b.basis = basisOf(b.axis); b.period = back ? -b.b.period : b.b.period;
      // (facing its world at the mean anomaly: the far side of where it'd be on a circle, M on from periapsis)
      b.spin0 = Math.atan2(v3.dot(o.P, b.basis[1]), v3.dot(o.P, b.basis[0])) + Math.PI + (back ? -o.M0 : o.M0);
    }
  }
  // a generated moon goes round in its world's equatorial plane (where the rings are), each a few degrees off it, about
  // a line of nodes of its own: e1, e2 span its orbit (e1 along the nodes), n square to it
  for (const b of out.bodies) {
    const P = b.b && b.b.parent && b.b.parent !== 'star' ? out.byId[b.b.parent] : null;
    if (!P || b.orbit) continue;
    const h = strHash(`${seed}:${b.id}:orbit`), incl = b.b.incl ?? (hash(h, 1) - 0.5) * 0.12, node = hash(h, 2) * Math.PI * 2;
    const e1 = v3.add(v3.mul(P.basis[0], Math.cos(node)), v3.mul(P.basis[1], Math.sin(node)));
    const n = rotate(P.axis, e1, incl);
    b.orbit = { e1, e2: v3.cross(n, e1), n, incl };
    // a moon locked to its world: turning about its orbit's axis once an orbit, the same face always toward its world
    if (b.b.locked) { b.axis = n; b.basis = basisOf(n); b.period = b.b.period; }
  }
  // the stations: each in orbit round its host, its slot facing away from the world; the first is the one the flight
  // works with to begin with (scene.station: the nearest, as you fly about the system)
  out.stations = [];
  for (const stn of stationsIn(seed, systemId, space)) {
    const host = out.byId[stn.body];
    if (!host) continue;
    const h = strHash(stn.id), first = !out.stations.length;
    // (one placed by hand (Sol's) at its own angle round its world, and distance out where it says)
    const ang = stn.angle ?? hash(h, 1) * Math.PI * 2, rOrb = stn.orbitKm ?? host.R * (first ? 1.5 : 1.5 + hash(h, 3) * 1.2) + 1800;
    const off = [rOrb * Math.cos(ang), rOrb * Math.sin(ang), host.R * 0.05];
    out.stations.push({ ...stn, type: stn.type || stationTypeOf(stn), load: padLoad(seed, stn, space), host: host.id, off, c: [0, 0, 0], axis: v3.norm(off), spin: hash(h, 2) * Math.PI * 2, rate: STATION.spin });
  }
  out.station = out.stations[0] || null;
  // the settlements, each on its own ground
  for (const base of basesIn(seed, systemId, space)) {
    const body = out.byId[base.body];
    if (!body) continue;
    const h = strHash(base.id || base.name);
    // its seeded place, or (on a world with seas, where that's in the water) the first of the next seeded ones with
    // dry ground under the whole apron; the port keeps its ID wherever it stands. One placed by hand (Sol's) stands at
    // its own latitude and longitude.
    let lat = (hash(h, 2) - 0.5) * 1.2, lon = hash(h, 3) * Math.PI * 2;
    if (base.lat != null && base.lon != null) { lat = base.lat; lon = base.lon; }
    else if (base.ocean) for (let k = 0; k < 40 && !openSea(body, atLatLon(body, lat, lon)); k++) { lat = (hash(h, 10 + 2 * k) - 0.5) * 1.2; lon = hash(h, 11 + 2 * k) * Math.PI * 2; } // (an ocean station: open water the whole way round it)
    else for (let k = 0; k < (base.city ? 120 : 40) && body.seas && !dryApron(body, atLatLon(body, lat, lon), base.city ? base.city.apronKm : 0); k++) { lat = (hash(h, 10 + 2 * k) - 0.5) * 1.2; lon = hash(h, 11 + 2 * k) * Math.PI * 2; } // (a city: dry ground well past its edge, apronKm)
    // a city on a world with seas is a PORT: low ground (under 60 m) with the sea in reach (a few km past its apron, within 40), the first of the seeded places that is; failing that, the dry place found above
    if (base.city && !base.ocean && base.lat == null && body.seas && body.relief && !portGround(body, atLatLon(body, lat, lon), base.city.apronKm)) {
      for (let k = 0; k < 900; k++) {
        const la = (hash(h, 300 + 2 * k) - 0.5) * 1.2, lo = hash(h, 301 + 2 * k) * Math.PI * 2;
        if (portGround(body, atLatLon(body, la, lo), base.city.apronKm)) { lat = la; lon = lo; break; }
      }
    }
    out.bases.push(base.ocean ? oceanSite({ ...base, lat, lon, bodyId: body.id }, body, { v3, atLatLon }) : siteOf({ ...base, lat, lon, bodyId: body.id }, body));
  }
  // (the ground's version, after the settlements are placed, so they are where they always were; and on version 2 their pads are clear of rocks: docs/terrain/contract.md)
  for (const b of out.bodies) { b.terrainVersion = defaultVersion(); b.sysKey = `${seed}:${systemId}:${b.id}`; } // (sysKey: what version 3's 128-bit seed is made from, seed.js)
  for (const s of out.bases) { const b = out.byId[s.bodyId]; if (b && s.nb) (b.clearings ??= []).push({ n: s.nb, r: PAD_CLEAR }); }
  advance(out, mt);
  return out;
}

/**
 * A settlement's ground: a level field for its pads and buildings (the world's
 * relief is leveled there, so the gear and the wheels stand on it too), its
 * own frame on the ground (f, r, u body-fixed), and four pads in a row.
 */
export const BASE_PAD_R = 0.09; // km
/**
 * A settlement's leveled flat in body.flats: { n, r, h (its height, worked out when first read), city }. A class, its height a getter on the prototype: an object
 * literal with a getter of its own is made with slow (dictionary) properties, and relief() reads each flat's n, r and h at every height it is asked (docs/engine/cpu-frame.md).
 */
class Flat {
  constructor(n, r, H, city) { this.n = n; this.r = r; this.city = city; this._H = H; }
  get h() { return this._H(); }
}
function siteOf(base, body) {
  const n = atLatLon(body, base.lat, base.lon);
  // (its height is worked out when first read, over the flats laid before it: a scene made for its ports alone never asks the ground, so builds no plates for it)
  const before = body.flats ? body.flats.slice() : [];
  let hv, hv3; const H = () => (versionOf(body) >= TERRAIN_V3 && hasV3(body) ? (hv3 ??= heightSmooth3(body, n, finestSpacingM(body), before)[0]) // (version 3: the flat takes version 3's own local height, graded)
    : (hv ??= reliefOver(body, n, before, TERRAIN_V1))); // (the same height on versions 1 and 2: a port doesn't move)
  body.flats = [...before, new Flat(n, 1.3, H, undefined)]; // (another settlement on the same world keeps its own)
  const north = v3.norm(v3.sub(body.basis[2], v3.mul(n, v3.dot(body.basis[2], n))));
  const f = v3.len(north) > 1e-6 ? north : body.basis[0], r = v3.norm(v3.cross(n, f));
  const at = (x, y) => v3.norm(v3.add(n, v3.mul(v3.add(v3.mul(f, x), v3.mul(r, y)), 1 / body.R))); // km along the ground
  // a city: the ground level, at the port's height, as far as the city goes (its middle is 0.5 km out from the port, city.js CITY_AT), so the towers stand on it as the pads do
  if (base.city) body.flats.push(new Flat(at(0.5, 0.1), Math.min(6, 0.3 + cityRadiusKm(base.city)), H, true)); // (city: no plants or boulders stand in it: render.js detail())
  // (pad 1 at the west end, 4 at the east: from the south, with north up, the numbers read 1 2 3 4 left to right, as the model's labels (models.js baseMesh) lie)
  const pads = [0.33, 0.11, -0.11, -0.33].map((y, i) => ({ n: i + 1, nb: at(-0.18, y), r: BASE_PAD_R }));
  const site = { ...base, nb: n, f, r, u: n, pads, ...(base.city ? { city: { ...base.city, radiusKm: cityRadiusKm(base.city) } } : {}) };
  Object.defineProperty(site, 'h', { get: H, enumerable: true, configurable: true });
  return site;
}

/** Open sea round a body-fixed direction, out well past an ocean station's skirt and its rig (about 1.5 km): water all the way round. */
function openSea(body, n) {
  if (!wetAt(body, n)) return false;
  const e = v3.norm(v3.cross(Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], n)), f = v3.cross(n, e);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, rr = (i % 2 ? 0.7 : 1.5) / body.R;
    if (!wetAt(body, v3.norm(v3.add(n, v3.add(v3.mul(e, Math.cos(a) * rr), v3.mul(f, Math.sin(a) * rr)))))) return false;
  }
  return true;
}
/** Whether a body-fixed direction is ground for a port city: dry past its apron, under 60 m above the sea, and a coast 2 to 40 km beyond the apron in some direction. */
function portGround(body, n, apronKm = 0) {
  if (wetAt(body, n) || reliefOver(body, n, null) > 0.06 || !dryApron(body, n, apronKm)) return false;
  const e = v3.norm(v3.cross(Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], n)), f = v3.cross(n, e);
  for (let q = 0; q < 12; q++) for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2, rr = (apronKm + 2 + q * 3.5) / body.R;
    if (wetAt(body, v3.norm(v3.add(n, v3.add(v3.mul(e, Math.cos(a) * rr), v3.mul(f, Math.sin(a) * rr)))))) return true;
  }
  return false;
}
/** Dry ground round a body-fixed direction, out past a settlement's pads and apron (about 0.6 km). */
function dryApron(body, n, wideKm = 0) {
  if (wetAt(body, n)) return false;
  if (wideKm) { // (a city's: rings out to wideKm, in twelve directions)
    const e = v3.norm(v3.cross(Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], n)), f = v3.cross(n, e);
    for (let q = 1; q <= 6; q++) for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2, rr = (wideKm * q) / 6 / body.R; if (wetAt(body, v3.norm(v3.add(n, v3.add(v3.mul(e, Math.cos(a) * rr), v3.mul(f, Math.sin(a) * rr)))))) return false; }
    return true;
  }
  const e = v3.norm(v3.cross(Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], n)), f = v3.cross(n, e);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, rr = (i % 2 ? 0.35 : 0.65) / body.R;
    if (wetAt(body, v3.norm(v3.add(n, v3.add(v3.mul(e, Math.cos(a) * rr), v3.mul(f, Math.sin(a) * rr)))))) return false;
  }
  return true;
}
/** Move the system on to mission time mt: every world along its orbit and turned on its axis, the station with its host. */
export function advance(scene, mt) {
  scene.mt = mt;
  const done = new Set(['star']);
  const place = (b) => {
    if (done.has(b.id)) return;
    done.add(b.id);
    if (!b.orbit) { const p = bodyPos(scene.sys, b.id, mt); b.c = [p.x * KM_PER_LS, p.y * KM_PER_LS, 0]; return; }
    // a moon (or any body on a Kepler orbit, Sol's): round its world (or the star), in its own tilted plane
    const P = scene.byId[b.b.parent];
    place(P);
    b.c = v3.add(P.c, orbitOffset(b, mt));
  };
  for (const b of scene.bodies) {
    place(b);
    b.spin = ((b.spin0 || 0) + (Math.PI * 2 * mt) / b.period) % (Math.PI * 2); // (spin0: where its prime meridian starts, Sol's)
  }
  for (const st of scene.stations || (scene.station ? [scene.station] : [])) st.c = v3.add(scene.byId[st.host].c, st.off);
}

/**
 * A system's stations by the ids the flight targets them by: the one it's working with (scene.station, the nearest)
 * is 'station'; each of the others its port id. stationKey is the other way.
 */
export const stationById = (scene, id) => (id === 'station' ? scene.station : (scene.stations || []).find((s) => s.id === id) || null);
export const stationKey = (scene, st) => (st === scene.station ? 'station' : st.id);
export const stationsOf = (scene) => scene.stations || (scene.station ? [scene.station] : []);
/**
 * A moon's place from its world (km) at mission time mt (s), along its tilted orbit (b.orbit); at angle `ang` (rad) if
 * given. On a Kepler orbit (Sol's: b.orbit.kepler), from its focus, and `ang` is the eccentric anomaly, so a path
 * sampled by it is the ellipse.
 */
export function orbitOffset(b, mt, ang = null) {
  const o = b.orbit.kepler;
  if (o) return v3.mul(keplerAt(o, ang ?? keplerEAt(o, mt)), KM_PER_LS);
  const a = b.b.a * KM_PER_LS, q = ang ?? b.b.phase0 + (2 * Math.PI * mt) / b.b.period;
  return v3.add(v3.mul(b.orbit.e1, a * Math.cos(q)), v3.mul(b.orbit.e2, a * Math.sin(q)));
}
/** The angle orbitOffset takes for where a body is now on its orbit (the eccentric anomaly, on a Kepler one). */
export function orbitAngle(b, mt) {
  const o = b.orbit && b.orbit.kepler;
  return o ? keplerEAt(o, mt) : b.b.phase0 + (2 * Math.PI * mt) / b.b.period;
}
/** Two unit vectors square to an axis, so a body's surface has longitude and latitude. */
function basisOf(a) {
  const ref = Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const e1 = v3.norm(v3.cross(ref, a));
  return [e1, v3.cross(a, e1), a];
}
/** The same, longitude measured from a given direction (its part square to the axis): a pole's IAU node. */
function basisRef(a, ref) {
  const e1 = v3.norm(v3.sub(ref, v3.mul(a, v3.dot(ref, a))));
  return [e1, v3.cross(a, e1), a];
}
/** Latitude and longitude (rad) of a body-fixed unit direction. */
export function latLon(body, n) {
  const [e1, e2, a] = body.basis;
  return { lat: Math.asin(Math.max(-1, Math.min(1, v3.dot(n, a)))), lon: Math.atan2(v3.dot(n, e2), v3.dot(n, e1)) };
}
/** The body-fixed unit direction at a latitude and longitude. */
export function atLatLon(body, lat, lon) {
  const [e1, e2, a] = body.basis, c = Math.cos(lat);
  return v3.norm(v3.add(v3.add(v3.mul(e1, c * Math.cos(lon)), v3.mul(e2, c * Math.sin(lon))), v3.mul(a, Math.sin(lat))));
}

/** A body-fixed unit vector (the surface point under a direction) from a world direction, undoing the body's spin. */
export function toBody(body, dir) { return rotate(dir, body.axis, -body.spin); }
export function fromBody(body, dir) { return rotate(dir, body.axis, body.spin); }

/**
 * Height of the ground above the sphere, km, at a body-fixed unit direction:
 * continents and basins, ranges, ridged hills, then bumps down to a few
 * meters, so the ground has a shape at every height you fly at. Stays within
 * ±1.1 × the world's relief.
 */
/** The seas' level, km above a world's radius. */
export const SEA_H = 0;
/**
 * How high a world's ground stands at most over its radius (km): its relief, but a water world's is its sea and the few
 * islets of Damian's coast (coast.js), a few meters.
 */
export const standOf = (body) => (body.type === 'water_world' ? 0.02 : versionOf(body) >= TERRAIN_V3 && hasV3(body) ? boundKm(body) : body.relief || 0);
/**
 * Whether a world-fixed direction is open sea: an earth-like world's seas, where its map shows water (the same
 * map it's drawn with), so the water you see is the water you can't land on.
 */
export function wetAt(body, n, version = versionOf(body)) {
  if (!body.seas) return lakeWet(body, n); // (Nyxar's lakes and Kelvaris's leads, lakes.js; false on every other world with no sea)
  const P = terrainOf(body);
  if (P && body.type !== 'water_world') return (version >= TERRAIN_V3 ? terrainBase3(P, tdir(body, n)).h : terrainUnit(P, tdir(body, n), false)) < 0; // (plates: the sea lies where the plates' own ground is below its level)
  if (body.type === 'water_world') return !coastDry(body, n); // (one ocean, no shore: nowhere to set down; but Damian's coast's few islets, coast.js)
  const tex = bodyTexture(body.b, body.texSeed), [e1, e2, ax] = body.basis;
  const lat = Math.asin(Math.max(-1, Math.min(1, n[0] * ax[0] + n[1] * ax[1] + n[2] * ax[2]))), lon = Math.atan2(n[0] * e2[0] + n[1] * e2[1] + n[2] * e2[2], n[0] * e1[0] + n[1] * e1[1] + n[2] * e1[2]);
  let fu = ((lon / (Math.PI * 2)) * TEX_W) % TEX_W; if (fu < 0) fu += TEX_W;
  const texel = (i, j) => { const k = (j * TEX_W + i) * 3; return tex.sea ? tex.sea[k / 3] === 1 : tex.data[k + 2] > tex.data[k] * 1.6 && tex.data[k + 2] > tex.data[k + 1] * 1.08; }; // (a world drawn from a map: the map's own seas, Earth's)
  const fv = Math.max(0, Math.min(TEX_H - 1, (lat / Math.PI + 0.5) * (TEX_H - 1)));
  if (version < TERRAIN_V2) return texel(fu | 0, Math.round(fv));
  // (version 2: the coast the card draws, the mask's bilinear half-way contour: gpu-terrain-glsl.js maskWet)
  const i0 = fu | 0, j0 = fv | 0, i1 = (i0 + 1) % TEX_W, j1 = Math.min(TEX_H - 1, j0 + 1), a = fu - i0, b = fv - j0;
  return (texel(i0, j0) * (1 - a) + texel(i1, j0) * a) * (1 - b) + (texel(i0, j1) * (1 - a) + texel(i1, j1) * a) * b > 0.5;
}
/** The share (0..1) of the sea in a map world's mask at a body-fixed direction, bilinear (version 2's coast is its half: wetAt). */
export function wetShare(body, n) {
  const tex = bodyTexture(body.b, body.texSeed), [e1, e2, ax] = body.basis;
  const lat = Math.asin(Math.max(-1, Math.min(1, n[0] * ax[0] + n[1] * ax[1] + n[2] * ax[2]))), lon = Math.atan2(n[0] * e2[0] + n[1] * e2[1] + n[2] * e2[2], n[0] * e1[0] + n[1] * e1[1] + n[2] * e1[2]);
  let fu = ((lon / (Math.PI * 2)) * TEX_W) % TEX_W; if (fu < 0) fu += TEX_W;
  const fv = Math.max(0, Math.min(TEX_H - 1, (lat / Math.PI + 0.5) * (TEX_H - 1)));
  const i0 = fu | 0, j0 = fv | 0, i1 = (i0 + 1) % TEX_W, j1 = Math.min(TEX_H - 1, j0 + 1), a = fu - i0, b = fv - j0;
  const t = (i, j) => { const k = j * TEX_W + i; return (tex.sea ? tex.sea[k] === 1 : tex.data[k * 3 + 2] > tex.data[k * 3] * 1.6 && tex.data[k * 3 + 2] > tex.data[k * 3 + 1] * 1.08) ? 1 : 0; };
  return (t(i0, j0) * (1 - a) + t(i1, j0) * a) * (1 - b) + (t(i0, j1) * (1 - a) + t(i1, j1) * a) * b;
}
/** How much of a river a body-fixed direction is on, 0..1, from the world's drainage (terrain.js); -1 where the world has none (no plates, or no rivers: use the noise's). */
export function riverShare(body, n) { const P = terrainOf(body); return P && P.living && body.seas ? riverAt(P, tdir(body, n)) : -1; }
export function relief(body, n) { return reliefOver(body, n, body.flats); }
/** relief() without the rivers' valleys (terrain version 3 and up; the same as relief() elsewhere): a world's broad heights at many fresh places (flora-place.js landHeights), no river network made. */
export function reliefNoRivers(body, n) { return body.relief && versionOf(body) >= TERRAIN_V3 && hasV3(body) ? heightNoRivers3(body, n) : relief(body, n); }
/**
 * Where a plate world's sea has a floor: the ground's own height there (km, negative under the sea; relief() holds the sea flat at its level), or null on a world with no plates or no sea.
 * VISUAL ONLY (the near ground on the card sinks a shore's water side to this, so the coast is the contour of the real terrain across a cell); collision never reads it.
 */
export function seaBedAt(body, n) { return body.seas && body.type !== 'water_world' && terrainOf(body) ? rawRelief(body, n) : null; }
/**
 * THE SEABED (card only, for what swims: the sea's floor under the water everywhere, in meters under the sea's level). relief() holds the sea flat at its level, so ships and rovers treat the
 * sea as they always did (the floating and landing rules); this is the solid ground UNDER it, which the near mesh draws below the surface and a future submarine drives or collides on.
 *   - a world with plates: the terrain's own ground below its level (seaBedAt), the continental shelves, slopes, abyssal plains, ridges and trenches the plates make, to a few km on a big world;
 *   - a water world: no plates, so a floor made here (a swell of the plain, mid-ocean ridges, trenches, hills), kilometers deep and scaled to the world's relief; Damian's coast keeps its own shelf
 *     (coast.js) and falls away from the reef's edge over 60 km to the deep;
 *   - any other sea (a world drawn from a map): a shelf by the distance to the nearest land, falling to the deep plain.
 * Null where the ground is dry (or the world has no sea).
 */
export function bedDepthM(body, n, wet = false) {
  if (!body.seas || !(wet || wetAt(body, n))) return null;
  let d;
  if (body.type === 'water_world') d = waterWorldBedM(body, n);
  else { const b = seaBedAt(body, n); d = b != null ? -b * 1000 : shelfBedM(body, n); }
  return Math.max(1.5, Math.min(14000, d));
}
/** The solid ground's height (km over the world's radius; under the sea below zero): what a submarine drives on. Where it is dry, relief(); the two agree on land. */
export function floorAt(body, n) { const d = bedDepthM(body, n); return d == null ? relief(body, n) : -d / 1000; }
/** The ground under a world point (groundUnder's): { body, n, floor (km, under the sea below zero), depth (m of water over the floor under the point, 0 on land), alt (km above the floor) }. */
export function floorUnder(scene, p) {
  const g = groundUnder(scene, p);
  if (!g) return null;
  const nb = toBody(g.body, g.n), fl = floorAt(g.body, nb), d = bedDepthM(g.body, nb);
  return { body: g.body, n: g.n, floor: fl, depth: d == null ? 0 : d, alt: v3.len(v3.sub(p, g.body.c)) - g.body.R - fl };
}
/** The deep plain's mean depth on a world (m): a fraction of its relief and a base, so a big world's ocean is deeper than a small one's. */
export const abyssM = (body) => Math.max(1500, Math.min(5200, 1200 + 0.38 * (body.relief || 3) * 1000));
/** The plain's own depth at a point (m): a swell, mid-ocean ridges lifting it, trenches cutting it, hills and a bump. */
function deepBedM(body, n) {
  const s = body.seed || 1, [x, y, z] = n, A = abyssM(body);
  const big = fbm3(x * 2.2 + 4, y * 2.2, z * 2.2 - 3, s + 31, 4) - 0.5;
  const ridge = (1 - Math.abs(fbm3(x * 5 + 9, y * 5, z * 5 + 1, s + 33, 3) * 2 - 1)) ** 3;
  const trench = (1 - Math.abs(fbm3(x * 9 - 5, y * 9 + 2, z * 9, s + 35, 3) * 2 - 1)) ** 14;
  const hills = fbm3(x * 220, y * 220, z * 220, s + 37, 3) - 0.5, bump = noise3(x * 4000, y * 4000, z * 4000, s + 39) - 0.5;
  return Math.max(0.25 * A, Math.min(1.9 * A, A * (0.95 + 0.5 * big) - 0.38 * A * ridge + 0.55 * A * trench + A * 0.07 * hills + 40 * bump));
}
function waterWorldBedM(body, n) {
  const deep = deepBedM(body, n);
  if (!hasCoast(body)) return deep;
  const xy = bodyToCoast(body, n);
  if (!xy) return deep;
  const { outer } = DAMIAN_COAST, pl = coastPlateau(body), r = Math.max(Math.abs(xy[0]), Math.abs(xy[1]));
  if (r < outer) return -coastBedXY(xy[0], xy[1], pl);
  const t = Math.min(1, (r - outer) / 60000), w = t * t * (3 - 2 * t); // (the shelf's edge: down to the plain over 60 km)
  return pl + (deep - pl) * w;
}
/** A sea with no plates, by its shore: the distance to the nearest land (eight ways, seven reaches) gives a shelf (a few meters at the beach to ~130 m at 18 km), then a slope to the plain by 80 km. */
function shelfBedM(body, n) {
  const e = v3.norm(v3.cross(Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], n)), f = v3.cross(n, e);
  let dkm = 100;
  scan: for (const r of [0.4, 1, 2.5, 6, 14, 30, 60]) {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, q = v3.norm(v3.add(n, v3.mul(v3.add(v3.mul(e, Math.cos(a)), v3.mul(f, Math.sin(a))), r / body.R)));
      if (!wetAt(body, q)) { dkm = r * 0.75; break scan; }
    }
  }
  const shelf = 3 + 125 * Math.min(1, dkm / 18) ** 0.7, t = Math.max(0, Math.min(1, (dkm - 18) / 62)), w = t * t * (3 - 2 * t);
  return shelf + (deepBedM(body, n) - shelf) * w;
}
/** The ground's height with only the given flats leveled in (a settlement's own height is taken over the ones laid before it). */
function reliefOver(body, n, flats, version = versionOf(body)) {
  if (!body.relief) return 0;
  if (version >= TERRAIN_V3 && hasV3(body)) return felt3(body, n, flats); // (the finest drawn triangles: terrain3.js)
  if (isLakeWorld(body)) return lakeGround(body, n, rawRelief(body, n)); // (flat liquid and sea ice, the ground eased to them round about; no ports there, so no flats)
  // a world with seas: the water lies flat at its level, the land stands at least a little above it
  const raw = body.seas ? (wetAt(body, n, version) ? SEA_H : body.type === 'water_world' ? Math.max(SEA_H + 0.0005, (coastBedAt(body, n) ?? 0) / 1000) : Math.max(rawRelief(body, n), SEA_H + 0.004)) : rawRelief(body, n);
  if (!flats) return raw;
  let h = raw;
  for (const fl of flats) {
    const d = Math.acos(Math.max(-1, Math.min(1, v3.dot(n, fl.n)))) * body.R; // km along the ground
    if (d < fl.r * 2.2) { const k = Math.min(1, Math.max(0, (fl.r * 2.2 - d) / (fl.r * 1.2))); h = h + (fl.h - h) * k * k * (3 - 2 * k); }
  }
  return h;
}
/** A world's craters in its own (body-fixed) frame, from the texture's (craterSpots: y up the pole there). Cached. */
export function cratersOf(body) {
  if (body._craters) return body._craters;
  if (!body.b || !body.basis) return (body._craters = []);
  const [e1, e2, ax] = body.basis;
  return (body._craters = craterSpots(body.b, body.texSeed).map(({ c, rad }) => ({ n: v3.norm(v3.add(v3.add(v3.mul(e1, c[0]), v3.mul(e2, c[2])), v3.mul(ax, c[1]))), cosOut: Math.cos(rad * 1.15), rad })));
}
/**
 * The craters stamped in the ground where the texture paints them: a bowl (a twentieth of its width deep, on a world
 * with relief), its rim raised round it, fading out beyond.
 */
function craterRelief(body, n) {
  let h = 0;
  for (const C of cratersOf(body)) {
    const d = n[0] * C.n[0] + n[1] * C.n[1] + n[2] * C.n[2];
    if (d < C.cosOut) continue;
    const th = Math.acos(Math.min(1, d)) / C.rad, depth = Math.min(body.R * C.rad * 0.05, body.relief * 1.2);
    h += th < 0.84 ? -depth * (1 - (th / 0.84) ** 2) * 0.9 + depth * 0.1 : depth * 0.35 * Math.max(0, 1 - Math.abs(th - 0.92) / 0.23);
  }
  return h;
}
/** How steep the ground is at a body-fixed direction (rad): from the heights a little way off either way. Shared by whatever needs a slope. */
/**
 * How high a boulder stands at a body-fixed direction (km over the relief there; 0 where there's none): the same
 * boulders render.js's detail() draws, found the same way (a 40 m latitude and longitude grid from the world's seed,
 * one boulder at most to a cell, 2 to 11 m across its foot), each a faceted lump (rocks.js: the facets drawn are the facets stood on).
 */
export const BOULDER_CELL_M = 40;
const STONY = { rocky: 1, high_metal: 1, metal_rich: 1.1, icy: 0.6, ammonia: 0.5, earth_like: 0.35 };
/** The rock layers the renderer draws and the touch finds: the grid cell (m), the share of cells holding one, the seed's offset (render.js's layer index times 977), the widest foot's reach (m). */
const ROCK_LAYERS = { boulder: { cell: BOULDER_CELL_M, dens: 0.32, off: 0, far: 20 }, stone: { cell: 7, dens: 0.45, off: 977, far: 2 } };
/** Whether the rock of a cell at (lat, lon) is one render.js detail() leaves out: in the sea, or within a city's flat (its streets and blocks). The same test, so what is felt is what is drawn. */
function rockCleared(body, la, lo) {
  const cities = body.flats && body.flats.some((fl) => fl.city);
  if (isLakeWorld(body)) { const nl = atLatLon(body, la, lo); return lakeWet(body, nl) || iceMarginM(body, nl) < Infinity; } // (no rocks in a lake or on the sea ice)
  if (!cities && !body.seas) return false;
  const nn = atLatLon(body, la, lo);
  if (body.seas && body.b.type === 'earth_like' && wetAt(body, nn)) return true; // (render.js detail() reads the sea on a living world only)
  if (cities) for (const fl of body.flats) if (fl.city && Math.acos(Math.min(1, v3.dot(nn, fl.n))) * body.R < fl.r) return true;
  return false;
}
/** The tangent frame (east, north; up is nn) the rock standing at the unit direction nn is drawn and felt in: pole-safe (rocks.js tangentFrame). */
export function rockFrame(body, nn) { return tangentFrame(body.basis[2], nn); }
/**
 * Where a body-fixed direction q is on a rock's tangent plane: [east, north] meters from the rock's center, the plane being the one render.js detail() lays the facets on (through
 * G = nn * (R + reliefNN), square to nn). The line from the world's center along q meets that plane there.
 */
export function rockOffsetM(body, nn, fr, q, reliefNN) {
  const k = ((body.R + reliefNN) * 1000) / Math.max(1e-6, v3.dot(q, nn));
  return [v3.dot(q, fr.east) * k, v3.dot(q, fr.north) * k];
}
/**
 * Km that a rock's facets stand over the ground at reliefQ (the relief where the query is), at (dx, dy) m east and north of its center in its frame; 0 where no facet is over it.
 * The facets are offsets from the ground at the rock's center (reliefNN = relief(nn), up along nn), exactly as render.js detail() places their vertices, so on a slope the felt top is the drawn one.
 */
export function rockSurfaceKm(rock, reliefNN, dx, dy, reliefQ) {
  const z = rockFacetZ(rock, dx, dy);
  return z === -Infinity ? 0 : Math.max(0, reliefNN + z / 1000 - reliefQ);
}
function layerTop(body, n, kind) {
  if (!body || !body.b || !(body.relief > 0) || body.b.type === 'water_world') return 0;
  if (versionOf(body) >= TERRAIN_V2) return scatterTop(body, n, kind); // (the cube-face lattice: scatter.js)
  const L = ROCK_LAYERS[kind], R0 = body.R, dth = L.cell / 1000 / R0, seed = body.seed || 1, dens = L.dens * (STONY[body.b.type] ?? 0.7);
  const { lat, lon } = latLon(body, n), i0 = Math.floor(lat / dth);
  const far2 = (L.far * (1.02 + (1.1 * Math.abs(body.relief)) / R0)) ** 2;
  let top = 0, rq; // (rq: the relief under the query, found when a rock is near enough)
  for (let i = i0 - 1; i <= i0 + 1; i++) {
    const rowLat = (i + 0.5) * dth, dph = dth / Math.max(0.15, Math.cos(rowLat)), j0 = Math.floor(lon / dph);
    for (let j = j0 - 1; j <= j0 + 1; j++) {
      if (hash(i, j, seed + L.off) >= dens) continue;
      const la = (i + hash(i, j, seed + 11)) * dth, lo = (j + hash(i, j, seed + 12)) * dph;
      const nn = atLatLon(body, la, lo), fr = rockFrame(body, nn), [ex, ey] = rockOffsetM(body, nn, fr, n, 0); // (a first look at the world's radius, to leave out the far ones before the ground's height is asked for)
      if (ex * ex + ey * ey > far2) continue;
      const rN = relief(body, nn), [dx, dy] = rockOffsetM(body, nn, fr, n, rN); // (meters east and north of the rock's center, in its own tangent plane: the renderer's frame)
      if (dx * dx + dy * dy > L.far * L.far) continue; // (a rock's widest foot is under 20 m, a stone's under 2: most are nowhere near)
      if (rockCleared(body, la, lo)) continue; // (none stands in the sea or in a city: render.js detail() draws none there, so none is felt)
      // (the facets of the rock the renderer draws there: rocks.js)
      const t = rockSurfaceKm(rockOf(kind, i, j, seed), rN, dx, dy, rq === undefined ? (rq = relief(body, n)) : rq);
      if (t > top) top = t;
    }
  }
  return top;
}
// (terrain version 2 and up: stage 3's outcrops on steep ground are felt with the boulders: scatter.js; pebbles are not felt)
const outcropTop = (body, n) => (body && body.b && versionOf(body) >= TERRAIN_V2 ? layerTop(body, n, 'outcrop') : 0);
export function boulderTop(body, n) { return Math.max(layerTop(body, n, 'boulder'), outcropTop(body, n)); }
/** How high the rocks stand at a body-fixed direction, the stones too (km over the relief): what the rover's wheels meet (rockdrive.js). Boulders alone are boulderTop. */
export function rockTop(body, n) { return Math.max(layerTop(body, n, 'boulder'), layerTop(body, n, 'stone'), outcropTop(body, n)); }
export function slopeAt(body, n, stepKm = 0.05) {
  const t1 = v3.norm(v3.cross(n, Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), t2 = v3.cross(n, t1), e = stepKm / body.R;
  const h0 = relief(body, n), ha = relief(body, v3.norm(v3.add(n, v3.mul(t1, e)))), hb = relief(body, v3.norm(v3.add(n, v3.mul(t2, e))));
  return Math.atan(Math.hypot(ha - h0, hb - h0) / stepKm);
}
/** A generated world's plates (terrain.js), or null: made once for the body. */
export function terrainOf(body) {
  if (planetOn(body)) { if (body._terrPg === undefined) body._terrPg = body.b && body.texSeed !== undefined && body.b.radiusKm ? terrainFor(body.b, body.texSeed, true) : null; return body._terrPg; } // (terrain version 4: the planet generator's plates, planet-gen.js)
  if (body._terr === undefined) body._terr = body.b && body.texSeed !== undefined && body.b.radiusKm ? terrainFor(body.b, body.texSeed, false) : null;
  return body._terr;
}
/** A world's plates as terrainOf gives them, if they are made already (never builds them): its own version's (terrain version 4's are the planet generator's). */
export function terrainPeek(body) {
  if (!body || !body.b || body.texSeed === undefined || !body.b.radiusKm) return null;
  const pg = planetOn(body), own = pg ? body._terrPg : body._terr;
  return own !== undefined ? own : peekTerrain(body.b, body.texSeed, pg);
}
/** A body-fixed direction in the terrain's frame (the map's: x toward longitude 0, y up the pole, z toward 90 degrees east). */
export function tdir(body, n) { const [e1, e2, ax] = body.basis; return [n[0] * e1[0] + n[1] * e1[1] + n[2] * e1[2], n[0] * ax[0] + n[1] * ax[1] + n[2] * ax[2], n[0] * e2[0] + n[1] * e2[1] + n[2] * e2[2]]; }
function rawRelief(body, n) {
  const P = terrainOf(body);
  if (P) {
    const R = body.relief, td = tdir(body, n);
    let u = terrainUnit(P, td);
    // the coast: the sea lies where the smooth map (fine = false) is below its level, so the small scales' noise (up to ~7% of the relief, hundreds of meters on a tall world) must die out toward it, or the land stands
    // as a cliff over the water. Within 0.06 of the relief of the smooth ground's own level, the ground follows the smooth map, and the noise comes back inland.
    if (body.seas && u < 0.55) { const c = terrainUnit(P, td, false), k = c <= 0 ? 0 : c >= 0.06 ? 1 : (c / 0.06) ** 2 * (3 - 2 * (c / 0.06)); u = c + (u - c) * k; }
    const h = R * u + (noise3(n[0] * 30000, n[1] * 30000, n[2] * 30000, body.seed + 11) - 0.5) * Math.min(0.02, R * 0.0025) + craterRelief(body, n); return Math.max(-1.09 * R, Math.min(1.09 * R, h)); } // (craters on deep ground stay within the world's bounds)
  const s = body.seed, R = body.relief, [x, y, z] = n;
  // (long ridged spines, a few hundred km apart: the crest of a folded noise, sharpened)
  const spine = (1 - Math.abs(fbm3(x * 9 + 3, y * 9, z * 9 - 2, s + 13, 3) * 2 - 1)) ** 4;
  const big = fbm3(x * 3 + 11, y * 3 + 7, z * 3, s, 4) - 0.5;
  const mid = fbm3(x * 40, y * 40, z * 40, s + 5, 3) - 0.5;
  const ridge = 0.5 - Math.abs(fbm3(x * 300, y * 300, z * 300, s + 7, 3) - 0.5) * 2; // sharp crests
  const hill = fbm3(x * 2500, y * 2500, z * 2500, s + 9, 2) - 0.5;
  const bump = noise3(x * 30000, y * 30000, z * 30000, s + 11) - 0.5;
  return R * (big * 1.4 + mid * 0.3 + ridge * 0.24 * (0.5 + Math.max(0, mid) * 3) + hill * 0.08 + spine * 0.35) + bump * Math.min(0.02, R * 0.0025) + craterRelief(body, n);
}

/** The ground under a world point: { body, n (world up), h (ground height km above R), alt (km above the ground) }, for the nearest body. */
export function groundUnder(scene, p) {
  let best = null, bd = Infinity;
  for (const b of scene.bodies) {
    const d = v3.len(v3.sub(p, b.c)) - b.R;
    if (d < bd) { bd = d; best = b; }
  }
  if (!best) return null;
  const n = v3.norm(v3.sub(p, best.c));
  const h = relief(best, toBody(best, n));
  return { body: best, n, h, alt: v3.len(v3.sub(p, best.c)) - best.R - h };
}

/** The nearest body's surface distance from a point, km (for gravity drive's gravity-well limit). */
/** The world (or star) standing between two points (km, world), if any: the first whose sphere the line from `from`
 * to `to` passes through short of `to`. For hiding what's behind a world: ships, their markers, far stations. */
export function occluder(scene, from, to) {
  // (the same sums as v3's, in the same order, so the same answers, without four new arrays a world: it runs for every far ship's and station's point of light,
  // every frame, over every world of the system: docs/engine/models-card.md)
  const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2], L = Math.hypot(dx, dy, dz);
  if (L < 1e-9) return null;
  const k = 1 / L, ux = dx * k, uy = dy * k, uz = dz * k;
  for (const b of scene.bodies) {
    const c = b.c, ox = c[0] - from[0], oy = c[1] - from[1], oz = c[2] - from[2], t = ox * ux + oy * uy + oz * uz;
    if (t <= 0 || t - b.R >= L) continue; // (behind the eye, or past the point)
    const miss = Math.hypot(ox - ux * t, oy - uy * t, oz - uz * t);
    if (miss < b.R && Math.hypot(to[0] - c[0], to[1] - c[1], to[2] - c[2]) > b.R * 1.0005 && Math.hypot(ox, oy, oz) > b.R) return b;
  }
  return null;
}
export function nearestSurface(scene, p) {
  let best = Infinity, body = null;
  for (const b of scene.bodies) { const d = v3.len(v3.sub(p, b.c)) - b.R; if (d < best) { best = d; body = b; } }
  return { d: Math.max(0, best), body };
}

// ───────── the station: a drum turning on its axis, a slot in the front face, a hangar inside ─────────

/** The station's frame right now: forward along its axis, and two radial axes turning with it. */
export function stationFrame(st, t) {
  const spin = st.spin + st.rate * t;
  const f = st.axis;
  const ref = Math.abs(f[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  const r0 = v3.norm(v3.cross(ref, f)), u0 = v3.cross(f, r0);
  const r = v3.add(v3.mul(r0, Math.cos(spin)), v3.mul(u0, Math.sin(spin))), u = v3.cross(f, r);
  return { c: st.c, f, r, u, spin };
}
/**
 * A walk view's vector (the walk's own frame: x fore, y to starboard, z up, so its screen's right is +y) into a world
 * frame { f, r, u } that is right-handed (f × r = u: a station's, a spire's), as a function. Its y is flipped: the world's
 * view takes right = f × u, so mapped straight across (y to r) what lies outside the glass of a concourse would be seen
 * as in a mirror, the pads' numbers reversed.
 */
export const walkInto = (fr) => (d) => v3.add(v3.add(v3.mul(fr.f, d[0]), v3.mul(fr.r, -d[1])), v3.mul(fr.u, d[2]));
/** A world point (km) into station-local meters [x along the axis, y, z], and back. */
export function toStation(fr, p) { const d = v3.mul(v3.sub(p, fr.c), 1000); return [v3.dot(d, fr.f), v3.dot(d, fr.r), v3.dot(d, fr.u)]; }
export function fromStation(fr, q) { return v3.add(fr.c, v3.mul(v3.add(v3.add(v3.mul(fr.f, q[0]), v3.mul(fr.r, q[1])), v3.mul(fr.u, q[2])), 0.001)); }

/**
 * Is a box in open space round the station: outside the drum, in the slot's
 * tunnel, or in the hangar? q: its center, station-local (m); e: its half
 * extents along the station's three axes (m), so a craft turned across the
 * slot doesn't fit through it.
 */
/**
 * Whether a craft is clear of the station (center q, half extents e along the station's axes; sup(d): how far the craft
 * reaches along a direction d, when it's known: a craft tilted to a diagonal face reaches toward it by its own shape).
 */
export function stationClear(q, e = [20, 20, 20], type = 'drum', sup = null) {
  const { L, slotW, slotH, hangar } = STATION;
  const [x, y, z] = q, [ex, ey, ez] = typeof e === 'number' ? [e, e, e] : e;
  const ax = Math.abs(y), az = Math.abs(z);
  // outside the drum's solid (the chamfered cube, hullDepth) by more than the craft's reach: clear, but for what its kind has built round it (stationtypes.js)
  if (x > L / 2 + ex || x < -L / 2 - ex || hullDepth(q) < -Math.max(ex, ey, ez) * 1.42) { const T = STATION_TYPES[type]; return !T || !T.solids.some((sd) => solidHit(sd, q, [ex, ey, ez])); }
  const inSlot = ax < slotW / 2 - ey && az < slotH / 2 - ez;
  // the slot, down the tunnel into the hangar
  if (x > hangar.x[1] - ex - 1 && inSlot) return true;
  // the hangar: clear of its back and front walls, and of each of its eight faces by the craft's reach toward it
  if (x <= hangar.x[0] + ex || x >= hangar.x[1] - ex) return false;
  const reach = sup || ((d) => Math.hypot(ey * d[1], ez * d[2]));
  return FACES.every((d) => y * d[1] + z * d[2] < hangar.A - reach(d));
}
/**
 * How far inside the drum's solid a station-local point is (m; negative outside it): the chamfered cube. Eight side planes (apothem 900) and, from
 * the rim chamfer, eight more that slope at 45 degrees from each end plate's edge to the side's: the solid is their intersection, convex.
 */
export function hullDepth(q) {
  const { apothem, plate, L } = STATION, ax = Math.abs(q[0]);
  let d = L / 2 - ax; // (the end plates)
  for (let k = 0; k < 8; k++) {
    const u = q[1] * FACES[k][1] + q[2] * FACES[k][2];
    d = Math.min(d, apothem - u, (apothem + plate - u - ax) * Math.SQRT1_2);
  }
  return d;
}
/** Inside the drum's solid (the chamfered cube), m inside its skin. */
export const inDrum = (q, m = 0) => hullDepth(q) > m;
export const inHangar = (q) => q[0] > STATION.hangar.x[0] && q[0] < STATION.L / 2 && octR(q[1], q[2]) < STATION.hangar.A;

/**
 * The pads you're first placed on (a new game, a load that has to put you somewhere): the floor's, large first. Not a
 * restriction: every pad of the hangar is a guest pad, and what's free is the pad board's (padboard.js) to say. GUEST
 * is the old name, kept for what still asks for these.
 */
export const HOME_PADS = [1, 6, 2, 7, 3, 8, 4, 9, 5, 10];
export const GUEST = HOME_PADS;
/**
 * How busy a station's pads are, 0..1: its system's people (ports.js inhabited: from a frontier outpost's none to the
 * heart of a settled region's most) and a trade of its own seeded from its id; a bigger, richer port is fuller.
 */
export function padLoad(seed, stn, space) {
  const star = starById(seed, stn.starId, space), who = star && inhabited(seed, star);
  const pop = who ? who.pop || 0 : 0, trade = hash(strHash(stn.id), 21);
  return Math.round(Math.max(0.2, Math.min(0.92, 0.25 + 0.45 * pop + 0.22 * trade + (who && who.outpost ? -0.1 : 0))) * 100) / 100;
}
/** The pads' sizes (m: along the axis, across the face), and the ships' size classes, small to large. */
// (drum2: the width grew to a 3:4 ratio of the length, the length unchanged: L 170 x 127.5, M 80 x 60, S 40 x 30)
export const PAD_SIZES = { S: { len: 40, wid: 30, name: 'small' }, M: { len: 80, wid: 60, name: 'medium' }, L: { len: 170, wid: 127.5, name: 'large' } };
export const SIZE_RANK = { S: 0, M: 1, L: 2 };
/** A ship's size class from its footprint (m: length, width): the smallest pad it fits, a few meters to spare. */
export const sizeOf = (len, wid) => (len <= PAD_SIZES.S.len - 4 && wid <= PAD_SIZES.S.wid - 4 ? 'S' : len <= PAD_SIZES.M.len - 4 && wid <= PAD_SIZES.M.wid - 4 ? 'M' : 'L');
/** Whether a ship of a size can set down on a pad. */
export const fitsPad = (size, pad) => SIZE_RANK[size] <= SIZE_RANK[pad.size];
/**
 * The landing pads, all round the hangar: rectangles down each of its eight faces, one large, two medium and two small
 * (deepest in the large, nearest the tunnel the small), the floor's first, then the walls either side of it, up to the
 * ceiling. Each: { n, c: station-local center (m), up (unit: out of the pad toward the axis, a docked craft's up), face,
 * size ('S' | 'M' | 'L'), len (along the axis), wid (across the face), r (half its diagonal) }. There's no gravity in the
 * hangar: a pad on the ceiling takes a ship as the floor's do, and from yours, other ships sit above you and on the walls.
 */
/**
 * Where a face's five pads stand along the axis (drum2: the hangar runs 1510 m from x = -760 to the tunnel's end at 750, so the pads have room): the large one
 * deepest in, the small nearest the tunnel, a gap of 90 to 150 m between neighbors (the gantries stand in the gaps, never over a pad) and 670 m of
 * clear air in front of them for the way in.
 */
export const PAD_X = [[-620, 'L'], [-420, 'M'], [-250, 'M'], [-90, 'S'], [60, 'S']];
export const PADS = (() => {
  const out = [], A = STATION.hangar.A;
  let n = 1;
  for (const k of [6, 7, 5, 0, 4, 1, 3, 2]) {
    const d = FACES[k];
    for (const [x, size] of PAD_X) {
      const { len, wid } = PAD_SIZES[size];
      out.push({ n: n++, c: [x, d[1] * A, d[2] * A].map((v) => Math.round(v * 1000) / 1000), up: [0, -d[1], -d[2]], face: k, size, len, wid, r: Math.hypot(len, wid) / 2 });
    }
  }
  return out;
})();
/** Whether a station-local point (rel: from the pad's center) lies over a pad's rectangle (margin m inside its edge). */
export const overPad = (pad, rel, m = 0) => Math.abs(rel[0]) < pad.len / 2 - m && Math.abs(rel[1] * -pad.up[2] + rel[2] * pad.up[1]) < pad.wid / 2 - m;
/** A pad's frame: x along the station's axis, t across the face, its up. */
export const padFrame = (pad) => ({ x: [1, 0, 0], t: [0, -pad.up[2], pad.up[1]], up: pad.up });

export { G0 };
