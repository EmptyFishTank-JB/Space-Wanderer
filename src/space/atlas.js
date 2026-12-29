// What the galaxy map knows about the stars: the settled regions (the
// factions' bubbles) near a point, for the map zoomed far out, and a system's
// profile: who controls it and under what government, its economy and
// security, how many live there, the minor factions that share it (each with
// its influence and state), and what its star and worlds are. All of it is
// made from the galaxy seed and the system's id, the same every visit; nothing
// is stored. Pure: no DOM.
import { hrng, starById, neighbors } from './galaxy.js';
import { rand } from '../sim/rng.js';
import { inhabited, stationIn, baseIn, factionName } from './ports.js';
import { getSystem } from './system.js';

const pick = (st, list) => list[Math.floor(rand(st) * list.length) % list.length];
/** A name from { name: weight }, the weights scaled by boost[name] where given. */
function pickWeighted(st, table, boost = {}) {
  const e = Object.entries(table).map(([k, w]) => [k, w * (boost[k] ?? 1)]), total = e.reduce((a, [, w]) => a + w, 0);
  let r = rand(st) * total;
  for (const [k, w] of e) { r -= w; if (r <= 0) return k; }
  return e[e.length - 1][0];
}
/** The governments with no police: their security is the criminal tiers, by population. */
const CRIMINAL_RULE = ['Anarchy', 'Criminal'];
const TIER_DOWN = { High: 'Medium', Medium: 'Low', Low: 'Low' };
/** How a system is policed, from its government and its people: the criminal tiers for anarchy and the criminal governments (no police), none for the empty or tiny. */
export function securityFor(st, government, pop, outpost) {
  if (!pop) return 'Unpoliced';
  if (CRIMINAL_RULE.includes(government)) return pop < 1e5 ? 'Low Criminal' : pop < 1e8 ? 'Medium Criminal' : 'High Criminal';
  if (government === 'Prison Colony' || government === 'Detention Center') return 'High';
  if (pop < 2e3) return 'Unpoliced';
  let tier = AUTHORITARIAN.includes(government) ? 'High' : MIDDLING.includes(government) ? (pop >= 1e8 ? 'High' : 'Medium') : FREE.includes(government) ? (pop >= 1e9 ? 'High' : 'Medium') : pop >= 1e6 ? 'Medium' : 'Low';
  if (rand(st) < 0.25) tier = TIER_DOWN[tier];
  return outpost && tier === 'High' ? 'Medium' : tier;
}

/** Every government a system can have, as the map lists them (Criminal is its own, apart from Anarchy). */
export const GOVERNMENT_LIST = ['None', 'Anarchy', 'Criminal', 'Colony', 'Democracy', 'Imperial', 'Corporate', 'Communist', 'Feudal', 'Dictatorship', 'Theocracy', 'Cooperative', 'Patronage', 'Confederacy', 'Prison Colony', 'Workshop', 'Detention Center', 'Private Ownership', 'Megaconstruction'];
/** Every economy: what a system lives by (a system has one or two of the last ten). */
export const ECONOMY_LIST = ['None', 'Extraction', 'Refinery', 'Industrial', 'Agriculture', 'Terraforming', 'High Tech', 'Service', 'Tourism', 'Military', 'Colony'];
/** Every security tier: how well a system is policed, or how criminal it is. */
export const SECURITY_LIST = ['High', 'Medium', 'Low', 'Unpoliced', 'Low Criminal', 'Medium Criminal', 'High Criminal'];
/** Allegiances the map tells apart besides the four majors: nobody's, and the independent frontier outposts. */
export const ALLEGIANCE_NONE = 'None', ALLEGIANCE_INDEPENDENT = 'Independent';

/** The governments each major faction's systems run under, with how common each is (weights). */
const GOVERNMENTS = {
  meridian: { Corporate: 5, Patronage: 3, Confederacy: 2, Imperial: 2, 'Private Ownership': 2, Democracy: 1, Feudal: 1, Megaconstruction: 1, Workshop: 1, Dictatorship: 0.5, Anarchy: 0.3, Criminal: 0.15, 'Prison Colony': 0.4 },
  lantern: { Democracy: 5, Cooperative: 3, Confederacy: 3, Anarchy: 1.5, Criminal: 0.2, Colony: 1, Theocracy: 1, Communist: 0.5, Workshop: 0.5, 'Private Ownership': 0.5 },
  hale: { Dictatorship: 3, Corporate: 3, Imperial: 3, Theocracy: 2, Feudal: 2, 'Detention Center': 1.5, 'Prison Colony': 1.5, Megaconstruction: 1, Workshop: 1, Anarchy: 0.3, Criminal: 0.1 },
  cobalt: { Cooperative: 5, Communist: 3, Democracy: 2, Workshop: 2, Confederacy: 1.5, Colony: 1, Megaconstruction: 1, Theocracy: 0.5, Anarchy: 0.4, Criminal: 0.12, 'Detention Center': 0.2 },
};
/** How an outpost on the frontier shifts those: more colonies and lawless places, no megaconstruction. */
const OUTPOST_BOOST = { Colony: 6, Anarchy: 5, Criminal: 14, 'Prison Colony': 2, Confederacy: 1.5, 'Private Ownership': 1.5, Megaconstruction: 0.05, Imperial: 0.5, 'Detention Center': 0.5 };
const AUTHORITARIAN = ['Imperial', 'Dictatorship', 'Communist', 'Detention Center', 'Prison Colony'];
const MIDDLING = ['Corporate', 'Patronage', 'Private Ownership', 'Feudal', 'Megaconstruction', 'Workshop', 'Theocracy'];
const FREE = ['Democracy', 'Confederacy', 'Cooperative'];
const MILITARY_RULE = ['Imperial', 'Dictatorship', 'Feudal', 'Communist', 'Theocracy', 'Detention Center', 'Prison Colony'];
/**
 * Every state a minor faction can be in, with how common each is (weights): None most of the time, the economic ones
 * (Boom, Expansion, Bust, Investment), the political (Election, Civil Liberty, Public Holiday), the troubles (War, Civil War,
 * Civil Unrest, Lockdown, Retreat, Incursion, Counterstrike, Terrorist Attack) and the disasters (Outbreak, Famine, Blight,
 * Drought, Natural Disaster, Infrastructure Failure). The map's State mode lists them in this order.
 */
export const STATE_WEIGHTS = {
  None: 26, Retreat: 2, War: 3, Lockdown: 2.5, 'Civil Unrest': 3, 'Civil War': 1.2, Boom: 5, Expansion: 5, Bust: 3, Outbreak: 2, Famine: 1.5,
  Election: 4, Investment: 4, 'Civil Liberty': 3, Incursion: 1.2, Blight: 1.2, 'Natural Disaster': 1.2, 'Infrastructure Failure': 1.2,
  Drought: 1.5, 'Terrorist Attack': 0.8, 'Public Holiday': 3, Counterstrike: 0.8,
};
export const STATE_LIST = Object.keys(STATE_WEIGHTS);
/**
 * A minor faction's state in a period (a week of the game's calendar, 0 by default): seeded from the galaxy, the system and the
 * faction's place in it, so the same for a given period and changing as the periods turn. Its own random stream, so no other part
 * of a profile moves with it.
 */
export function stateOf(seed, starId, index, period = 0) {
  return pickWeighted(hrng(seed, 'state', starId, index, period), STATE_WEIGHTS);
}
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
 * What a system lives by, one or two economies ('Extraction / Industrial'): each is scored from what the system has (its
 * worlds, its people, its government, how near it is to its faction's heart, what is remarkable to see, whether the
 * systems round it mine), and the best, a little shaken by the system's own dice, are taken. The first is the primary.
 */
function economyFor(seed, star, who, bodies, government, pop, st, space) {
  const cand = [];
  const extraction = bodies.gasGiants || bodies.belts;
  if (extraction) cand.push(['Extraction', 3]);
  if (bodies.landable > 2) cand.push(['Industrial', 2.5]);
  if (bodies.water) cand.push(['Agriculture', 2.5]);
  if (government === 'Colony') cand.push(['Colony', 4]);
  else if (who.outpost) cand.push(['Colony', 1.5]);
  if (government === 'Megaconstruction') cand.push(['Terraforming', 3.4]);
  else if (bodies.planets >= 2 && !bodies.water && bodies.landable <= 2 && !who.outpost) cand.push(['Terraforming', 2.6]); // (worlds not yet fit to live on, being made so)
  if (who.pop > 0.15 && MILITARY_RULE.includes(government)) cand.push(['Military', 3.4]); // (the faction's strongholds, and the hard-handed worlds near them)
  else if (who.pop > 0.5) cand.push(['Military', 2.2]);
  if (!who.outpost) {
    if (pop >= 1e8) cand.push(['High Tech', 2.6]);
    if (pop >= 3e7) cand.push(['Service', 2.4]);
    // remarkable sights: rings, seas, a famous star, a dead one
    const sights = (bodies.ringed ? 1 : 0) + (bodies.water >= 2 ? 1 : 0) + (star.real ? 1 : 0) + (['D', 'N', 'BH', 'O'].includes(star.cls) ? 1 : 0);
    if (sights) cand.push(['Tourism', 2.1 + 0.6 * sights]);
    // refineries where the neighbors mine: settled systems within 9 ly with giants or belts (two make it likely)
    let mining = 0;
    for (const n of neighbors(seed, star.pos, 9, space)) {
      if (mining >= 2 || n.id === star.id) continue;
      if (inhabited(seed, n)) { const b = bodiesOf(seed, n.id, space); if (b.gasGiants || b.belts) mining++; }
    }
    if (mining) cand.push(['Refinery', mining > 1 ? 2.5 : 1.7]);
    else if (extraction && pop >= 1e6) cand.push(['Refinery', 1.6]);
  }
  if (!cand.length) return 'Colony';
  const ranked = cand.map(([n, sc]) => [n, sc, sc + rand(st) * 1.1]).sort((a, b) => b[2] - a[2]);
  const out = [ranked[0][0]];
  if (ranked[1] && ranked[1][1] >= 2 && rand(st) < 0.6) out.push(ranked[1][0]);
  return out.join(' / ');
}

/** The start of an inhabited system's profile, its dice in order: its government, then how many live there (the profile's own stream, left where the economy goes on from). */
function peopleOf(seed, starId, who, bodies) {
  const st = hrng(seed, 'profile', starId);
  const boost = who.outpost ? OUTPOST_BOOST : { Colony: 0.2, Megaconstruction: 1 + 3 * who.pop };
  const government = pickWeighted(st, GOVERNMENTS[who.faction] || { Democracy: 1 }, boost);
  // how many: an outpost's thousands to a heartland world's billions
  // (with no world to live on, only the station's thousands to millions)
  const exp = who.outpost ? 3 + rand(st) * 3 : !bodies.landable && !bodies.water ? 4 + rand(st) * 2.6 : 6 + rand(st) * 3.7 + Math.min(1, bodies.water) * 0.4;
  return { st, government, population: Math.round(10 ** exp) };
}

/**
 * A system's population alone, the same number as systemProfile(...).population without its economy, security and factions (the economy looks
 * at every settled neighbor's worlds: most of the profile's cost). The galaxy map sizes its systems by it (src/ui/pilot/galaxy-map.js popOf).
 */
export function systemPopulation(seed, starId, space) {
  const star = starById(seed, starId, space);
  if (!star) return 0;
  const who = inhabited(seed, star);
  return who ? peopleOf(seed, starId, who, bodiesOf(seed, starId, space)).population : 0;
}

/**
 * A system's profile, for the galaxy map: { name?, inhabited, faction, allegiance, government, economy,
 * security, population, minor: [{ name, influence (%), state, controlling }], station, base, bodies }.
 * Uninhabited systems have no faction, population 0 and no minor factions.
 */
export function systemProfile(seed, starId, space, period = 0) {
  const star = starById(seed, starId, space);
  if (!star) return null;
  const who = inhabited(seed, star);
  const bodies = bodiesOf(seed, starId, space);
  const prof = { inhabited: !!who, faction: null, allegiance: null, government: 'None', economy: 'None', security: 'Unpoliced', population: 0, minor: [], station: null, base: null, bodies };
  if (!who) return prof;
  const { st, government, population } = peopleOf(seed, starId, who, bodies);
  prof.allegiance = who.frontier ? ALLEGIANCE_INDEPENDENT : factionName(who.faction);
  prof.government = government;
  prof.population = population;
  prof.economy = economyFor(seed, star, who, bodies, prof.government, prof.population, st, space);
  prof.security = securityFor(st, prof.government, prof.population, who.outpost);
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
    return { name, influence: Math.round((x / sum) * 1000) / 10, state: (rand(st), stateOf(seed, starId, i, period)), controlling: i === 0 };
  });
  prof.minor = [prof.minor[0], ...prof.minor.slice(1).sort((a, b) => b.influence - a.influence)];
  prof.faction = prof.minor[0].name;
  return prof;
}

/** A population for people to read: 3,400 / 2.1 MILLION / 4.6 BILLION. */
export function fmtPopulation(n) {
  if (!n) return 'none';
  if (n < 1e6) return n.toLocaleString('en-US');
  if (n < 1e9) return `${(n / 1e6).toFixed(1)} million`;
  return `${(n / 1e9).toFixed(1)} billion`;
}
