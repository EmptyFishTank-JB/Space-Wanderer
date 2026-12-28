// Places made by hand, set into the generated galaxy: a place made by hand
// is put where a rule finds it: Mavis 1102, the painted red gas giant, is the gas giant of the settled
// system nearest the voyage's start (its first station orbits it).
// Its record is the generated world's, renamed and remade: huge (2.023 times Jupiter's radius), its rings 2,023
// ringlets across 202,300 km, the painting's look, its moons named for it and moved out to clear it and its rings. Pure,
// and the same every time.
import { neighbors, systemName, starById } from './galaxy.js';
import { generateSystem, forgetSystem, LS_PER_REARTH, LS_PER_AU } from './system.js';
import { inhabited } from './ports.js';
import { strHash, hash } from '../render/gfx.js';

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
/**
 * Kelvaris: an ice world, a moon of Mavis 1102 between its rings and its first generated moon, 483,500 km out on an orbit
 * 10° to the rings, locked to it, so its day is its orbit, 28 hours (the concept sheets, assets/concepts/kelvaris/). 0.78
 * Earth masses, 5,925 km (0.90 g). Thin air, a mean of 190 K (the star gives 169 K, the rest is greenhouse, tides and
 * Mavis's glow), an ocean under the ice. No ports on its ground (`noPorts`): a frontier world. The plan:
 * docs/worlds/kelvaris-nyxar-plan.md.
 */
export const KELVARIS = {
  id: 'kelvaris', name: 'Kelvaris', mass: 0.78, radiusKm: 5925, orbitKm: 483_500, inclRad: (10 * Math.PI) / 180, tempK: 190, atmosphere: 'thin',
  liquid: { kind: 'water', density: 1025, under: 'ice' }, look: 'kelvaris',
  // the weather's knobs (src/flight/weather.js weatherKnobsOf): cold, dry and windy: clear spells, ice cloud, low stratus and snow layers, no thunderheads, ice fog in the low ground
  weather: {
    genus: { stratus: 1.5, stratocumulus: 0.8, cumulus: 0.25, cumulonimbus: 0, altocumulus: 0.35, altostratus: 1.1, nimbostratus: 1.2, cirrus: 1.4, cirrocumulus: 0.3, cirrostratus: 1.4 },
    humidity: 0.05, baseScale: 0.55, windScale: 1.8,
    fogPool: { depth: 110, fall: 45, density: 0.008, cover: 1.2, color: [214, 226, 240], persist: 0.2 },
  },
  // terrain version 3's ground (docs/worlds/kelvaris-nyxar-plan.md L1; geology.js, world-fields.js): smooth ice plains, low ranges poking through them (nunataks), rifts, pressure ridges by the sea ice
  geology: { rangeM: 1500, beltWidth: 0.11, detailM: 55, scarpM: 220 },
  landforms: {
    dry: true, // (stage 3's regions on an ice world: only those listed here)
    fields: [
      { kind: 'canyon', count: 16, lat: [8, 68], r: [18, 34], lam: [1600, 2600], h: [160, 320], width: [2600, 4200], az: null, calm: true }, // (rift zones)
      { kind: 'ridges', count: 6, r: [5, 9], lam: [80, 130], h: [8, 17], a: 0.85 }, // (pressure ridges)
    ],
    colors: { sand: [196, 210, 228], pave: [176, 192, 212], strata: [158, 188, 220] }, // (snow, old ice, blue ice)
  },
  about: 'An ice world under Mavis 1102: ice sheets, peaks and auroras over a hidden ocean. No ports below.',
};
/**
 * The outer giant Nyxar goes round (made by hand: this system has none): ringed, Saturn-like, 95 Earth masses, 58,000 km,
 * rings 1.3 to 2.2 radii. It orbits where the star gives about 90 K, the cold methane needs: 0.89 AU round Mavis's red
 * dwarf (worked from the star's light, so it follows any star), a year of about 546 days. Named for the next planet
 * letter of its system.
 */
export const NYXAR_GIANT = {
  id: 'nyxar_giant', mass: 95, radiusKm: 58_000, tempK: 90, phase0: 4.1, look: 'saturn',
  rings: { inner: 1.3, outer: 2.2, tint: [204, 190, 158] },
  about: 'A pale ringed giant far out in the cold, the last world of the system. Its moon is Nyxar.',
};
/**
 * Nyxar: a methane world, a moon of the outer giant, 486,000 km out on an orbit 8° to its rings, locked to it, so its
 * day is its orbit, 4 days (assets/concepts/nyxar/). 0.037 Earth masses, 2,900 km (0.18 g). Thick cold air (1.5 bar,
 * nitrogen and methane) under an orange tholin haze, 92 K. No ports on its ground.
 */
export const NYXAR = {
  id: 'nyxar', name: 'Nyxar', mass: 0.037, radiusKm: 2900, orbitKm: 486_000, inclRad: (8 * Math.PI) / 180, tempK: 92, atmosphere: 'thick', look: 'nyxar',
  liquid: { kind: 'methane-ethane' }, // (its density, index and colors: liquid.js's methane record)
  // the weather's knobs: a dry equator and wet poles, low methane stratus and drizzle decks, a few tall towers near the poles, little ice cloud, very weak winds, fog that lies in the low ground
  weather: {
    genus: { stratus: 1.5, stratocumulus: 1.1, cumulus: 0.35, cumulonimbus: 0.9, altocumulus: 0.2, altostratus: 0.8, nimbostratus: 1.1, cirrus: 0.25, cirrocumulus: 0, cirrostratus: 0.1 },
    humidity: 0.06, humidityEquator: -0.24, humidityPole: 0.22, towersAtPoles: true, baseScale: 0.7, windScale: 0.25,
    fogPool: { depth: 220, fall: 90, density: 0.0045, cover: 1.6, color: [104, 122, 146], persist: 0.6 },
    // (the fog canyons' own sheets, on version 3's ground only, where the canyons are: canyon-fog.js. Full from night to dawn, burnt off to a tenth by a sun 19 degrees up)
    canyonFog: { fill: 210, density: 0.005, dayShare: 0.1 },
  },
  // terrain version 3's ground (the plan's L1 and L2): water-ice hills and fog canyons, Titan's linear dunes of dark hydrocarbon sand round the equator running with the wind, yardangs and badlands poleward
  geology: { rangeM: 2600, beltWidth: 0.15, detailM: 110, scarpM: 600 },
  landforms: {
    fields: [
      { kind: 'canyon', count: 9, lat: [50, 68], r: [26, 44], lam: [1500, 2400], h: [450, 800], width: [2800, 4400], az: null, calm: true }, // (the fog canyons, in the wet country short of the lakes)
      { kind: 'playa', count: 4, lat: [28, 45], r: [8, 18], lam: [1000, 1000], h: [0, 0] },
      { kind: 'badlands', count: 8, lat: [24, 56], r: [20, 40], lam: [500, 520], h: [60, 110] },
      { kind: 'yardang', count: 9, lat: [30, 50], r: [30, 70], lam: [140, 240], h: [30, 70], a: 0.85 },
      { kind: 'erg', sub: 'linear', count: 57, lat: [0, 24], r: [250, 480], lam: [1700, 2300], h: [110, 170], az: 90, turn: 16, skipLon: [[70, 130]] }, // (longitudes 70 to 130: bright highland, left as bedrock)
    ],
  },
  about: 'A methane world: orange haze, dark dunes, cold lakes, a ringed giant overhead. No ports below.',
};
/**
 * The ice giant beside Mavis 1102: the next world out from it round the star, in every galaxy, remade as an ice giant (the
 * owner's find, Wren 4061 g, gives its numbers): 10.61 Earth masses, 29,113 km (0.51 g), 161 K, a day of 16.1 hours, its
 * axis tilted 16°, no rings, one moon. Light blue and turquoise, banded white, with touches of other colors here and there
 * (looks.js 'mavis_ice'). It keeps the generated system's name for it ("Gauss 2724 f"), its orbit and its place on it.
 * Where no generated world lies out past Mavis 1102, one is added there, after everything else (docs/ice-giant/README.md).
 */
export const ICE_GIANT = {
  id: 'mavis_ice', mass: 10.61, radiusKm: 29_113, tempK: 161, rotS: 16.1 * 3600, tiltRad: (16 * Math.PI) / 180,
  // (its moon, where the generated world had none: a small icy moon well clear of it)
  moon: { radiusKm: 1180, mass: 0.0035, orbitKm: 318_000, inclRad: (3 * Math.PI) / 180, phase0: 2.2 },
  // (where it's added, past Mavis 1102: this many times Mavis's orbit out, as the generator spaces its worlds)
  addAt: 1.75,
  about: 'An ice giant, light blue and turquoise, banded and streaked white under a cold methane haze, a few faint storm spots in its bands. No surface at all.',
};

/** The systems (`seed|id`) where a saved game sits at the next world out from Mavis 1102 as it was generated: there it stays as it was (savegame.js, snapshot.js). */
const keepGen = new Set();
/** Keep the next world out from Mavis 1102 as it was generated in this system (a save is sitting at it). */
export function keepNextWorld(seed, systemId) {
  const key = `${seed}|${systemId}`;
  if (keepGen.has(key)) return;
  keepGen.add(key);
  forgetSystem(seed, systemId);
}
/** Whether the next world out from Mavis 1102 is kept as generated in this system. */
export const nextWorldKept = (seed, systemId) => keepGen.has(`${seed}|${systemId}`);
/** Let go of the kept worlds of this galaxy in systems other than `systemId` (the flight's): once you've left the system, the ice giant is there when you come back. */
export function releaseNextWorldsBut(seed, systemId) {
  for (const key of [...keepGen]) { const i = key.indexOf('|'); if (+key.slice(0, i) === seed && key.slice(i + 1) !== systemId) { keepGen.delete(key); forgetSystem(seed, key.slice(i + 1)); } }
}
/** For tests and tools: every system back to the ice giant. */
export function releaseNextWorlds() { for (const key of keepGen) { const i = key.indexOf('|'); forgetSystem(+key.slice(0, i), key.slice(i + 1)); } keepGen.clear(); }

/**
 * The generated world the ice giant is made from, in a system as generated: the planet next out from Mavis 1102 (`g`, the
 * generated giant it was made from) round the star, belts skipped; or null (none out past it: one is added).
 */
export function nextWorldOut(bodies, g) {
  let best = null;
  for (const b of bodies) if (b.kind === 'planet' && b.parent === 'star' && !b.authored && b.a > g.a && (!best || b.a < best.a)) best = b;
  return best;
}
/** The ice giant's id where it's added (no generated world out past Mavis 1102). */
const ICE_ADDED_ID = 'pi';
/** Where the ice giant is in a galaxy: { systemId, bodyId, made ('remade': a generated world remade; 'added') } or null (no Mavis 1102). Pure. */
export function iceGiantAt(seed, space) {
  const at = mavisAt(seed, space);
  if (!at) return null;
  const sys = generateSystem(seed, at.systemId, space), g = sys.bodies.find((b) => b.id === at.bodyId), w = g && nextWorldOut(sys.bodies, g);
  return { systemId: at.systemId, bodyId: w ? w.id : ICE_ADDED_ID, made: w ? 'remade' : 'added' };
}
/** The ice giant put into Mavis's system (after everything else: no generated draw moves, and the giant 'pn' keeps its letter). `g`: Mavis 1102. */
function addIceGiant(sys, g, seed, gen) {
  if (sys.bodies.some((b) => b.authored === ICE_GIANT.id)) return;
  const I = ICE_GIANT, re = I.radiusKm / 6371, radius = re * LS_PER_REARTH, star = sys.star;
  const w = gen ? sys.bodies.find((b) => b.id === gen.id) : null;
  const pole = (id) => { const d = hash(strHash(`${seed}:${id}`), 6) * Math.PI * 2; return [Math.sin(I.tiltRad) * Math.cos(d), Math.sin(I.tiltRad) * Math.sin(d), Math.cos(I.tiltRad)]; }; // (16°, toward where its hash would have leaned it: world3d.js)
  const giant = {
    type: 'ice_giant', authored: I.id, look: I.id, noPorts: true, radius, radiusKm: I.radiusKm, mass: I.mass, gravity: I.mass / re ** 2, tempK: I.tempK, atmosphere: 'giant',
    rotS: I.rotS, volcanism: false, rings: false, ring: undefined, landable: false, signals: { geo: 0, bio: 0, anomaly: null }, ore: 0, ice: false, beauty: 0.85, rarity: 0.6, hue: 0.52, about: I.about,
  };
  let b;
  if (w) {
    // a generated world remade: its name, orbit and place on it kept; what the ports were placed by kept beside it, so every port stays where it was (ports.js)
    const was = { type: w.type, radius: w.radius, radiusKm: w.radiusKm, mass: w.mass, gravity: w.gravity, landable: w.landable, noPorts: !!w.noPorts };
    b = Object.assign(w, giant, { generated: was, noPorts: was.noPorts, pole: pole(w.id) }); // (noPorts as it was: the boards, the signals and the war's zones keep it in their lists)
    delete b.ring;
    // its moons, out past it as it is now (none of them inside 3 of its radii: their years as far out are longer)
    let n = 0;
    for (const m of sys.bodies) {
      if (m.parent !== w.id) continue;
      n++;
      const a = Math.max(m.a, radius * (3 + n));
      m.period *= (a / m.a) ** 1.5; m.a = a;
    }
  } else {
    // none out past Mavis 1102: one added there, named for the next letter of its system
    const pn = sys.bodies.find((x) => x.authored === NYXAR_GIANT.id), gAU = g.a / LS_PER_AU, pnAU = pn && pn.a > g.a ? pn.a / LS_PER_AU : Infinity;
    const aAU = Math.min(gAU * I.addAt, Math.sqrt(gAU * pnAU)), letters = 'bcdefghijklmnop', planets = sys.bodies.filter((x) => x.kind === 'planet' && x.authored !== TAMSIN.id).length;
    b = { id: ICE_ADDED_ID, name: `${sys.name} ${letters[planets] || 'z'}`, kind: 'planet', parent: 'star', a: aAU * LS_PER_AU, period: 365.25 * 86400 * Math.sqrt(aAU ** 3 / Math.max(star.mass, 0.02)), phase0: 5.3, ...giant, pole: pole(ICE_ADDED_ID) };
    delete b.ring;
    put(sys, b);
  }
  // its one moon, where it had none
  if (!sys.bodies.some((m) => m.parent === b.id)) {
    const M = I.moon, mre = M.radiusKm / 6371;
    put(sys, {
      id: `${b.id}i`, name: `${b.name} 1`, kind: 'moon', parent: b.id, type: 'icy', noPorts: true,
      a: M.orbitKm / C_KMS_LS, period: orbitPeriodS(M.orbitKm, I.mass), phase0: M.phase0, incl: M.inclRad, locked: true,
      radius: mre * LS_PER_REARTH, radiusKm: M.radiusKm, mass: M.mass, gravity: M.mass / mre ** 2, tempK: Math.round(I.tempK * 0.8), atmosphere: 'none', volcanism: false, rings: false, landable: true,
      signals: { geo: 0, bio: 0, anomaly: null }, ore: 0.1, ice: true, beauty: 0.7, rarity: 0.3, hue: 0.55,
    });
  }
}
/** The one station over Kelvaris, set by hand (after the generated ones, which stay as they were). */
export const KELVARIS_STATION = { id: 'haldane', name: 'Haldane Station' };

const GM_EARTH = 3.986004e14; // m³/s²
const orbitPeriodS = (orbitKm, parentMass) => 2 * Math.PI * Math.sqrt((orbitKm * 1000) ** 3 / (parentMass * GM_EARTH));
const put = (sys, b) => { sys.bodies.push(b); if (sys.byId) sys.byId[b.id] = b; };
/** A moon set by hand (Kelvaris, Nyxar): locked, round `parent` (its id and Earth masses). */
function handMoon(M, id, parent, parentMass, extra) {
  const re = M.radiusKm / 6371;
  return {
    id, name: M.name, kind: 'moon', parent, type: 'icy', authored: M.id, noPorts: true,
    a: M.orbitKm / C_KMS_LS, period: orbitPeriodS(M.orbitKm, parentMass), phase0: extra.phase0, incl: M.inclRad, locked: true,
    radius: re * LS_PER_REARTH, radiusKm: M.radiusKm, mass: M.mass, gravity: M.mass / re ** 2,
    tempK: M.tempK, atmosphere: M.atmosphere, breathable: false, rings: false, landable: true, liquid: { ...M.liquid }, weather: M.weather, geology: M.geology, landforms: M.landforms,
    ore: 0.1, ice: true, beauty: 1, rarity: 0.9, about: M.about, ...extra,
  };
}
/** The seed the flight gives a body (world3d.js systemScene): kept on the two moons' records, so their faces paint the liquid where it lies (looks.js). */
const bodySeed = (seed, id) => strHash(`${seed}:${id}`) % 100000;
/** Kelvaris, the ringed outer giant and Nyxar, put into Mavis's system (after everything else, so nothing generated moves). `mavis`: Mavis 1102's body id. */
function addIceAndMethaneWorlds(sys, mavis, seed) {
  if (!sys.bodies.some((b) => b.authored === KELVARIS.id)) {
    put(sys, handMoon(KELVARIS, `${mavis}k`, mavis, MAVIS.mass, { phase0: 3.6, volcanism: true, signals: { geo: 2, bio: 4, anomaly: null }, hue: 0.58, look: KELVARIS.look, faceSeed: bodySeed(seed, `${mavis}k`) }));
  }
  if (!sys.bodies.some((b) => b.authored === NYXAR_GIANT.id)) {
    const G = NYXAR_GIANT, aAU = (278 / G.tempK) ** 2 * Math.sqrt(Math.max(sys.star.lum, 0.0005)), re = G.radiusKm / 6371;
    const planets = sys.bodies.filter((b) => b.kind === 'planet' && b.authored !== TAMSIN.id).length; // (Tamsin takes no letter)
    put(sys, {
      id: 'pn', name: `${sys.name} ${'bcdefghijklmnop'[planets] || 'z'}`, kind: 'planet', parent: 'star', type: 'gas_giant', authored: G.id, noPorts: true, look: G.look,
      a: aAU * LS_PER_AU, period: 365.25 * 86400 * Math.sqrt(aAU ** 3 / Math.max(sys.star.mass, 0.02)), phase0: G.phase0,
      radius: re * LS_PER_REARTH, radiusKm: G.radiusKm, mass: G.mass, gravity: G.mass / re ** 2, tempK: G.tempK, atmosphere: 'giant', volcanism: false,
      rings: true, ring: { ...G.rings, tint: G.rings.tint.slice() }, landable: false, signals: { geo: 0, bio: 0, anomaly: null }, ore: 0, ice: false, beauty: 0.9, rarity: 0.7, hue: 0.4, about: G.about,
    });
  }
  if (!sys.bodies.some((b) => b.authored === NYXAR.id)) {
    put(sys, handMoon(NYXAR, 'pnm', 'pn', NYXAR_GIANT.mass, { phase0: 0.7, volcanism: false, signals: { geo: 0, bio: 4, anomaly: null }, hue: 0.09, look: NYXAR.look, faceSeed: bodySeed(seed, 'pnm') }));
  }
}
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
    put(sys, tb);
  }
  addIceAndMethaneWorlds(sys, g.id, seed);
  // the ice giant, the next world out (unless a save sits at that world as it was generated: keepNextWorld)
  if (!nextWorldKept(seed, sys.id)) addIceGiant(sys, g, seed, nextWorldOut(sys.bodies, g));
  return sys;
}

/** The ports Tamsin adds to Mavis's system, for ports.js: its one settlement on the ground, { base, ... } (a base the ground's city is built round) or null. */
export function authoredBase(seed, starId, space, who) {
  const at = mavisAt(seed, space);
  if (!at || at.systemId !== starId || !who) return null;
  const P = TAMSIN.port;
  return { id: `base:${starId}:${P.id}`, starId, body: 'pw', faction: who.faction, kind: 'base', name: P.name, system: at.name, world: TAMSIN.name, city: { ...P, seed: `${seed}:${starId}:${P.id}` } };
}

/** The stations set by hand in Mavis's system, for ports.js (after the generated ones): the one over Kelvaris. `frontier`: no work is sent its way from the other ports' boards, so theirs stay as they were. */
export function authoredStations(seed, starId, space, who) {
  const at = mavisAt(seed, space);
  if (!at || at.systemId !== starId || !who) return [];
  const S = KELVARIS_STATION;
  return [{ id: `stn:${starId}:${S.id}`, starId, body: `${at.bodyId}k`, faction: who.faction, outpost: false, kind: 'orbital', frontier: true, name: S.name, system: at.name }];
}

/** Mavis 1102 for the galaxy map's search and a bookmark: { id (system), pos, name }, or null. */
export function mavisEntry(seed, space) {
  const at = mavisAt(seed, space);
  if (!at) return null;
  const st = starById(seed, at.systemId, space);
  return { id: at.systemId, pos: (st && st.pos) || at.pos, name: `${at.name} (${MAVIS.name})`, body: at.bodyId };
}
