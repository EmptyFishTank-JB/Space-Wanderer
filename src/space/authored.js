// Places made by hand, set into the generated galaxy: a place made by hand
// is put where a rule finds it: Mavis 1102, the painted red gas giant, is the gas giant of the settled
// system nearest the voyage's start (its first station orbits it).
// Its record is the generated world's, renamed and remade: huge (2.023 times Jupiter's radius), its rings 2,023
// ringlets across 202,300 km, the painting's look, its moons named for it and moved out to clear it and its rings. Pure,
// and the same every time.
import { neighbors, systemName, starById } from './galaxy.js';
import { generateSystem, LS_PER_REARTH, LS_PER_AU } from './system.js';
import { inhabited } from './ports.js';

const JUPITER_KM = 71492;
const C_KMS_LS = 299_792.458; // km in a light-second
export const MAVIS = {
  id: 'mavis', name: 'Mavis 1102', radiusKm: Math.round(2.023 * JUPITER_KM), mass: 1102,
  // the rings: 2,023 ringlets, the whole of them 202,300 km from the inner edge to the outer
  rings: { inner: 1.3, widthKm: 202_300, ringlets: 2023 },
  about: 'A huge deep red gas giant, its north a muddy dark streaked white round a white storm, its south banded by two broad dark troughs with pale streaks beneath them, a band near its south pole glowing as if lit from within, its limb burning orange under a violet haze, ringed by 2,023 ringlets.',
};
/**
 * Damian 1020: a water world, a moon of Mavis 1102. One ocean the whole way round, deep blues over the abyss and
 * turquoise over drowned plateaus and reefs, under white storm spirals. 1.020 Earth masses, a little bigger than Earth
 * for being water (1.07 Earth radii, so 0.89 g), 2,020,000 km out from Mavis 1102 on an orbit tilted 20° to its rings
 * (so from its seas they're seen open), turning once an orbit (about ten days) so Mavis 1102 hangs still in its sky.
 */
export const DAMIAN = {
  id: 'damian', name: 'Damian 1020', mass: 1.02, radiusEarth: 1.07, orbitKm: 2_020_000, inclRad: 0.35, tempK: 291,
  about: 'A water world, one ocean the whole way round: deep blue over the abyss, turquoise over drowned plateaus and reefs, white storm spirals over it, Mavis 1102 and its rings hanging still in its sky.',
};
/**
 * Tamsin: an Earth-like world in the habitable zone of Mavis 1102's star, settled and busy. Its orbit is worked out from
 * the star's luminosity (the zone is 0.95 to 1.37 AU times the square root of it) and put in the widest gap in that zone
 * between the orbits already there, so it crosses none of them. 1.04 Earth masses, 1.01 Earth radii (1.02 g), a day of
 * 25.2 hours, thick breathable air, oceans and land with plants and animals. Port Merrow, its port and city (a few million
 * people, a rich world: city.js builds the city from this), lies on dry ground a long way from any coast. Not the family
 * system: a world of its own for the cities to be built on first.
 */
export const TAMSIN = {
  id: 'tamsin', name: 'Tamsin', mass: 1.04, radiusEarth: 1.01, rotS: 25.2 * 3600, phase0: 2.4,
  zoneAU: [0.95, 1.37], wantAU: 1.03, // (the zone and where in it, times the root of the star's luminosity)
  about: 'An Earth-like world in its star\'s habitable zone: oceans and green land under a thick, breathable sky, its cities lit amber, pink and teal after dark.',
  port: { id: 'merrow', name: 'Port Merrow', pop: 3_800_000, economy: 0.92, peoples: ['selleth', 'mhuun', 'oru'], palette: 'tamsin', apronKm: 8 },
};
/** Where Tamsin's orbit goes (AU): the widest gap in the zone between the orbits round the star already, nearest the wanted place. */
export function tamsinOrbitAU(star, bodies) {
  const root = Math.sqrt(Math.max(star.lum, 0.0005)), taken = bodies.filter((b) => b.parent === 'star' && b.a > 0).map((b) => b.a / LS_PER_AU);
  let best = null;
  for (let k = 0; k <= 160; k++) {
    const au = (TAMSIN.zoneAU[0] + ((TAMSIN.zoneAU[1] - TAMSIN.zoneAU[0]) * k) / 160) * root;
    const gap = Math.min(3, ...taken.map((t) => Math.abs(Math.log(au / t)))); // (ratio apart, as a log)
    const score = Math.min(gap, 0.22) - Math.abs(au / root - TAMSIN.wantAU) * 0.2;
    if (!best || score > best.score) best = { au, score };
  }
  return best.au;
}
const GM_EARTH = 3.986004e14; // m³/s²
const REACH_LY = 160;
const found = new Map();

/** Where Mavis 1102 is in the Milky Way: { systemId, bodyId, name (the system's) } or null (no settled system with a giant near the start). */
export function mavisAt(seed, space) {
  if (found.has(seed)) return found.get(seed);
  let at = null;
  // the settled systems nearest the start (the galaxy's middle) first; the first with a gas giant within reach of its
  // star. Looked for in rings out from the middle, so the usual case (one within 20 ly) costs a few cells, not thousands.
  const seen = new Set();
  for (let r = 20; r <= REACH_LY && !at; r *= 2) {
    const near = neighbors(seed, [0, 0, 0], r, space).filter((s) => !seen.has(s.id)).sort((a, b) => a.dist - b.dist);
    for (const s of near) {
      seen.add(s.id);
      if (s.real) continue; // (never a real star: Mavis is a world of its own, clear of the catalog's)
      const who = inhabited(seed, s);
      if (!who || who.outpost) continue;
      const sys = generateSystem(seed, s.id, space); // (not getSystem: this runs inside it)
      const g = sys.bodies.find((b) => b.kind === 'planet' && b.parent === 'star' && b.type === 'gas_giant' && b.a < 4000);
      if (g) { at = { systemId: s.id, bodyId: g.id, name: systemName(seed, s.id), pos: s.pos.slice() }; break; }
    }
  }
  if (found.size > 64) found.delete(found.keys().next().value);
  found.set(seed, at);
  return at;
}

/** A freshly generated system, with what's made by hand in it put in. Called once a system, by getSystem. */
export function applyAuthored(seed, sys, space) {
  const at = mavisAt(seed, space);
  if (!at || at.systemId !== sys.id) return sys;
  const g = sys.bodies.find((b) => b.id === at.bodyId);
  if (!g) return sys;
  const re = MAVIS.radiusKm / 6371, radius = re * LS_PER_REARTH;
  const outer = MAVIS.rings.inner + MAVIS.rings.widthKm / MAVIS.radiusKm;
  // (how far its moons go out: past the rings' outer edge as well as in proportion to how much bigger it is now)
  const k = Math.max(1, radius / g.radius);
  Object.assign(g, {
    name: MAVIS.name, authored: MAVIS.id, look: MAVIS.id, type: 'gas_giant', atmosphere: 'giant', rings: true, about: MAVIS.about,
    ring: { inner: MAVIS.rings.inner, outer, ringlets: MAVIS.rings.ringlets, widthKm: MAVIS.rings.widthKm },
    radius, radiusKm: MAVIS.radiusKm, mass: MAVIS.mass, gravity: MAVIS.mass / re ** 2, beauty: 1, rarity: Math.max(g.rarity, 0.6),
  });
  // its moons: named for it, and out past it and its rings as it is now (their years as far out are longer)
  let n = 0;
  for (const m of sys.bodies) {
    if (m.parent !== g.id) continue;
    n++;
    m.name = `${MAVIS.name} ${n}`;
    const a = Math.max(m.a * k, radius * (outer + 0.6 + n * 0.5));
    m.period *= (a / m.a) ** 1.5; m.a = a;
  }
  // Damian 1020, a moon of its own beside them (a body of its own id, so the generated ones keep theirs)
  if (!sys.bodies.some((b) => b.authored === DAMIAN.id)) {
    const aKm = DAMIAN.orbitKm, period = 2 * Math.PI * Math.sqrt((aKm * 1000) ** 3 / (MAVIS.mass * GM_EARTH));
    const dm = {
      id: `${g.id}d`, name: DAMIAN.name, kind: 'moon', parent: g.id, type: 'water_world', authored: DAMIAN.id, look: DAMIAN.id,
      a: aKm / C_KMS_LS, period, phase0: 1.1, incl: DAMIAN.inclRad, locked: true,
      radius: DAMIAN.radiusEarth * LS_PER_REARTH, radiusKm: Math.round(DAMIAN.radiusEarth * 6371), mass: DAMIAN.mass, gravity: DAMIAN.mass / DAMIAN.radiusEarth ** 2,
      tempK: DAMIAN.tempK, atmosphere: 'thick', volcanism: false, rings: false, landable: false,
      signals: { geo: 0, bio: 4, anomaly: null }, ore: 0.1, ice: false, beauty: 1, rarity: 0.9, hue: 0.5, about: DAMIAN.about,
    };
    sys.bodies.push(dm);
    if (sys.byId) sys.byId[dm.id] = dm;
  }
  // Tamsin, a planet of its own in the star's habitable zone (after everything generated, so no draw of the generator moves)
  if (!sys.bodies.some((b) => b.authored === TAMSIN.id)) {
    const aAU = tamsinOrbitAU(sys.star, sys.bodies), T = (278 * Math.max(sys.star.lum, 0.0005) ** 0.25) / Math.sqrt(aAU) + 10;
    const period = 365.25 * 86400 * Math.sqrt(aAU ** 3 / Math.max(sys.star.mass, 0.02));
    const tb = {
      id: 'pw', name: TAMSIN.name, kind: 'planet', parent: 'star', type: 'earth_like', authored: TAMSIN.id,
      a: aAU * LS_PER_AU, period, phase0: TAMSIN.phase0, radius: TAMSIN.radiusEarth * LS_PER_REARTH, radiusKm: Math.round(TAMSIN.radiusEarth * 6371),
      mass: TAMSIN.mass, gravity: TAMSIN.mass / TAMSIN.radiusEarth ** 2, tempK: Math.round(T), atmosphere: 'thick', breathable: true, volcanism: false, rings: false, landable: true,
      rotS: TAMSIN.rotS, signals: { geo: 0, bio: 4, anomaly: null }, ore: 0.3, ice: false, beauty: 1, rarity: 0.95, hue: 0.33, about: TAMSIN.about,
      settled: { pop: TAMSIN.port.pop, economy: TAMSIN.port.economy, port: TAMSIN.port.name },
    };
    sys.bodies.push(tb);
    if (sys.byId) sys.byId[tb.id] = tb;
  }
  return sys;
}

/** The ports Tamsin adds to Mavis's system, for ports.js: its one settlement on the ground, { base, ... } (a base the ground's city is built round) or null. */
export function authoredBase(seed, starId, space, who) {
  const at = mavisAt(seed, space);
  if (!at || at.systemId !== starId || !who) return null;
  const P = TAMSIN.port;
  return { id: `base:${starId}:${P.id}`, starId, body: 'pw', faction: who.faction, kind: 'base', name: P.name, system: at.name, world: TAMSIN.name, city: { ...P, seed: `${seed}:${starId}:${P.id}` } };
}

/** Mavis 1102 for the galaxy map's search and a bookmark: { id (system), pos, name }, or null. */
export function mavisEntry(seed, space) {
  const at = mavisAt(seed, space);
  if (!at) return null;
  const st = starById(seed, at.systemId, space);
  return { id: at.systemId, pos: (st && st.pos) || at.pos, name: `${at.name} (${MAVIS.name})`, body: at.bodyId };
}
