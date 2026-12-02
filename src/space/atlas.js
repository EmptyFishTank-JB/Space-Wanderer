// What the galaxy map knows about the stars: the settled regions (the
// factions' bubbles) near a point, for the map zoomed far out, and a system's
// profile: who controls it and under what government, its economy and
// security, how many live there, the minor factions that share it (each with
// its influence and state), and what its star and worlds are. All of it is
// made from the galaxy seed and the system's id, the same every visit; nothing
// is stored. Pure: no DOM.
import { hrng, starById } from './galaxy.js';
import { rand } from '../sim/rng.js';
import { inhabited, stationIn, baseIn, factionName, settledNear } from './ports.js';
import { getSystem } from './system.js';

const pick = (st, list) => list[Math.floor(rand(st) * list.length) % list.length];

/** The governments each major faction's systems run under, most common first. */
const GOVERNMENTS = {
  meridian: ['Corporate', 'Patronage', 'Corporate', 'Confederacy'],
  lantern: ['Democracy', 'Confederacy', 'Democracy', 'Cooperative'],
  hale: ['Corporate', 'Dictatorship', 'Corporate', 'Theocracy'],
  cobalt: ['Cooperative', 'Democracy', 'Cooperative', 'Communism'],
};
const STATES = ['None', 'None', 'None', 'Boom', 'Expansion', 'Investment', 'Election', 'Civil unrest', 'Bust', 'Lockdown', 'Outbreak', 'War', 'Famine', 'Retreat'];
const KINDS = ['Free Traders', 'Mining Consortium', 'Survey Guild', 'Shipwrights', 'Liberation Front', 'Holdings', 'Transport Co.', 'Colonial Council', 'Security Services', 'Brotherhood', 'Party', 'Collective', 'Industries', 'Pilots Union'];
const FOUNDERS = ['Okafor', 'Lindqvist', 'Haldane', 'Moreau', 'Tanaka', 'Achebe', 'Varga', 'Ibarra', 'Kowalczyk', 'Nakamura', 'Ferreira', 'Osei', 'Brandt', 'Quill', 'Serrano', 'Ashby', 'Mbeki', 'Castellan', 'Rook', 'Vance'];

/** What a system's star and worlds are: counts by kind, and the landable ones. */
export function bodiesOf(seed, starId, space) {
  const sys = getSystem(seed, starId, space);
  const out = { planets: 0, moons: 0, belts: 0, gasGiants: 0, landable: 0, water: 0, ringed: 0, total: 1 };
  for (const b of sys.bodies) {
    out.total++;
    if (b.kind === 'planet') out.planets++;
    else if (b.kind === 'moon') out.moons++;
    else if (b.kind === 'belt') out.belts++;
    if (b.type === 'gas_giant') out.gasGiants++;
    if (b.type === 'water_world' || b.type === 'earth_like') out.water++;
    if (b.landable) out.landable++;
    if (b.rings) out.ringed++;
  }
  return out;
}

/**
 * A system's profile, for the galaxy map: { name?, inhabited, faction, allegiance, government, economy,
 * security, population, minor: [{ name, influence (%), state, controlling }], station, base, bodies }.
 * Uninhabited systems have no faction, population 0 and no minor factions.
 */
export function systemProfile(seed, starId, space) {
  const star = starById(seed, starId, space);
  if (!star) return null;
  const who = inhabited(seed, star);
  const bodies = bodiesOf(seed, starId, space);
  const prof = { inhabited: !!who, faction: null, allegiance: null, government: 'None', economy: 'None', security: 'None', population: 0, minor: [], station: null, base: null, bodies };
  if (!who) return prof;
  const st = hrng(seed, 'profile', starId);
  prof.allegiance = factionName(who.faction);
  prof.government = who.outpost && rand(st) < 0.35 ? 'Anarchy' : pick(st, GOVERNMENTS[who.faction] || ['Democracy']);
  // the economy follows the worlds: giants and belts to extraction, landable rock to industry, water to farming
  const econ = [];
  if (bodies.gasGiants || bodies.belts) econ.push('Extraction');
  if (bodies.landable > 2) econ.push('Industrial');
  if (bodies.water) econ.push('Agriculture');
  if (!who.outpost) econ.push(pick(st, ['High Tech', 'Service', 'Refinery', 'Tourism']));
  prof.economy = econ.length ? econ.slice(0, 2).join(' / ') : 'Colony';
  prof.security = prof.government === 'Anarchy' ? 'Anarchy' : who.outpost ? pick(st, ['Low', 'Low', 'Medium']) : pick(st, ['High', 'Medium', 'High']);
  // how many: an outpost's thousands to a heartland world's billions
  // (with no world to live on, only the station's thousands to millions)
  const exp = who.outpost ? 3 + rand(st) * 3 : !bodies.landable && !bodies.water ? 4 + rand(st) * 2.6 : 6 + rand(st) * 3.7 + Math.min(1, bodies.water) * 0.4;
  prof.population = Math.round(10 ** exp);
  prof.station = stationIn(seed, starId, space);
  prof.base = baseIn(seed, starId, space);
  // the minor factions: the controlling one first, then the rest, their influence adding to 100
  const n = who.outpost ? 2 + Math.floor(rand(st) * 2) : 3 + Math.floor(rand(st) * 3);
  const w = Array.from({ length: n }, (_, i) => (i === 0 ? 1.6 + rand(st) : 0.25 + rand(st)));
  const sum = w.reduce((a, b) => a + b, 0);
  const used = new Set();
  prof.minor = w.map((x, i) => {
    let name;
    do name = `${pick(st, FOUNDERS)} ${pick(st, KINDS)}`; while (used.has(name));
    used.add(name);
    return { name, influence: Math.round((x / sum) * 1000) / 10, state: pick(st, STATES), controlling: i === 0 };
  });
  prof.minor = [prof.minor[0], ...prof.minor.slice(1).sort((a, b) => b.influence - a.influence)];
  prof.faction = prof.minor[0].name;
  return prof;
}

/** The factions' settled bubbles within `range` ly of a point: [{ pos, radius, faction, name }]. */
export function regionsNear(seed, pos, range) {
  return settledNear(seed, pos, range).map((c) => ({ ...c, name: factionName(c.faction) }));
}

/** A population for people to read: 3,400 / 2.1 MILLION / 4.6 BILLION. */
export function fmtPopulation(n) {
  if (!n) return 'none';
  if (n < 1e6) return n.toLocaleString('en-US');
  if (n < 1e9) return `${(n / 1e6).toFixed(1)} million`;
  return `${(n / 1e9).toFixed(1)} billion`;
}
