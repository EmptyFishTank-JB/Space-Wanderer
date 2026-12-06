// Places made by hand, set into the generated galaxy. The galaxy is the voyage's own (its seed), so a place made by hand
// is put where a rule finds it in every galaxy: Mavis 1102, the painted red gas giant, is the gas giant of the settled
// system nearest the voyage's start (its first station orbits it).
// Its record is the generated world's, renamed and remade: huge (2.023 times Jupiter's radius), its rings 2,023
// ringlets across 202,300 km, the painting's look, its moons named for it and moved out to clear it and its rings. Pure,
// and the same every time for a galaxy.
import { neighbors, systemName, starById } from './galaxy.js';
import { generateSystem, LS_PER_REARTH } from './system.js';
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
const GM_EARTH = 3.986004e14; // m³/s²
const REACH_LY = 160;
const found = new Map();

/** Where Mavis 1102 is in a galaxy: { systemId, bodyId, name (the system's) } or null (no settled system with a giant near the start). */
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
  return sys;
}

/** Mavis 1102 for the galaxy map's search and a bookmark: { id (system), pos, name }, or null. */
export function mavisEntry(seed, space) {
  const at = mavisAt(seed, space);
  if (!at) return null;
  const st = starById(seed, at.systemId, space);
  return { id: at.systemId, pos: (st && st.pos) || at.pos, name: `${at.name} (${MAVIS.name})`, body: at.bodyId };
}
