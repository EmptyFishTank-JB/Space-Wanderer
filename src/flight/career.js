// The pilot's record: credits, what they've earned in all, a rank to show for
// it, standing with each faction, the missions in hand, and the state the
// ship was left in (fuel, hull). Kept in the browser between flights. It's
// the player's, not the traveler's: the simulation never reads it. Pure
// apart from the two storage helpers, which take the storage to use.
import { factionName } from '../space/ports.js';
import { STEM_RADIUS_DEFAULT, STEM_RADIUS_OLD_DEFAULT } from './galview.js';
import { ensureRacing } from './racecareer.js';
import { migrateProfile } from '../persist/rename-drives.js';
import { writeLater, flushWrites } from '../persist/write-behind.js';

const KEY = 'terrarium.pilot';
export const RANKS = [[0, 'Greenhand'], [5000, 'Spacer'], [20000, 'Pilot'], [60000, 'Navigator'], [150000, 'Captain'], [400000, 'Commodore'], [1000000, 'Legend']];
export const PRICES = { fuelTank: 640, hullFull: 3200, salvage: 2000, rebuy: 5000, assault: 400, murder: 3000 };
export const WANTED_S = 900; // a bounty on you lapses this long after your last crime there
export const NOTORIETY_S = 1800; // notoriety wears off one step this often
export const MAX_MISSIONS = 5;
export const CARGO_MAX = 8;
/** What a port can fit: each slot's options, the first fitted from new. k: how it changes the ship (see outfitK). */
export const OUTFIT = {
  laser: [{ id: 'pulse', name: 'Pulse lasers', price: 0, k: { dmgK: 1, drainK: 1 }, text: 'The lasers the ship came with.' },
    { id: 'burst', name: 'Burst lasers', price: 6500, k: { dmgK: 1.35, drainK: 1.2 }, text: 'Harder hits for a little more draw on the capacitor.' },
    { id: 'beam', name: 'Beam lasers', price: 14000, k: { dmgK: 1.8, drainK: 1.75 }, text: 'A steady beam that cuts through shields, and through your capacitor.' },
    { id: 'multicannon', name: 'Multi-cannons', price: 9500, k: { dmgK: 1.15, drainK: 0.3 }, text: 'Kinetic: a fast stream of rounds you can watch fly, out to 4 km. Lead the target. Hard on a hull, soft on a shield; 2,100 rounds a gun, made up at a port.' },
    { id: 'cannon', name: 'Cannons', price: 17000, k: { dmgK: 1.4, drainK: 0.4 }, text: 'Kinetic: slow heavy shells, one every two seconds, out to 3 km. Lead the target well. Very hard on a hull; 120 shells a gun.' }],
  // how they're mounted (weapons.js): Elite's three, each weaker than the last and easier to keep on a target
  mount: [{ id: 'fixed', name: 'Fixed mounts', price: 0, k: { mount: 'fixed' }, text: 'Fired straight down the nose: the hardest hitting, if you can keep them on a target.' },
    { id: 'gimballed', name: 'Gimballed mounts', price: 8500, k: { mount: 'gimballed' }, text: 'Follow the target within about 18 degrees of the nose, for four fifths of the damage.' },
    { id: 'turret', name: 'Turreted mounts', price: 19000, k: { mount: 'turret' }, text: 'Turn by themselves after a target wherever the hull doesn\'t block them, for under half the damage. Their mode is on the ship\'s panel (4, functions).' }],
  shield: [{ id: 'standard', name: 'Standard shield', price: 0, k: { shieldK: 1 }, text: 'The shield the ship came with.' },
    { id: 'reinforced', name: 'Reinforced shield', price: 9000, k: { shieldK: 1.5 }, text: 'Half as strong again.' },
    { id: 'prismatic', name: 'Prismatic shield', price: 22000, k: { shieldK: 2.1 }, text: 'Twice the standard, and then some.' }],
  power: [{ id: 'standard', name: 'Standard capacitor', price: 0, k: { capK: 1 }, text: 'Recharges the guns at the usual rate.' },
    { id: 'charged', name: 'Charged capacitor', price: 7000, k: { capK: 1.5 }, text: 'The guns come back half as fast again.' }],
  scoop: [{ id: 'standard', name: 'Standard fuel scoop', price: 0, k: { scoopK: 1 }, text: 'Scoops at the usual rate.' },
    { id: 'wide', name: 'Wide-mouth fuel scoop', price: 5000, k: { scoopK: 2 }, text: 'Fills the tank twice as fast near a star.' }],
  // the hull's pressure rating, raised: how deep into a giant's air it can be taken (each ship's own rating, times this)
  pressure: [{ id: 'standard', name: 'Standard hull', price: 0, k: { pressureK: 1 }, text: 'The hull as built: rated for its own pressure (the ship\'s, 6 to 12 bar).' },
    { id: 'braced', name: 'Braced pressure hull', price: 8000, k: { pressureK: 1.6 }, text: 'Ribbed and braced: takes 60% more pressure. Down to a giant\'s lower cloud deck in most ships.' },
    { id: 'deep', name: 'Deep-atmosphere hull', price: 24000, k: { pressureK: 2.4 }, text: 'A thick inner pressure shell: more than twice the ship\'s rating. Where the storms and the deep fauna are.' },
    { id: 'abyssal', name: 'Abyssal hull', price: 65000, k: { pressureK: 5 }, text: 'Built for the deep: five times the ship\'s rating, down past where the light gives out, where the Crush-Anchors hunt.' }],
  mining: [{ id: 'none', name: 'No mining laser', price: 0, k: {}, text: 'The utility mount left empty.' },
    { id: 'mining', name: 'Mining laser', price: 6800, k: { mining: 1 }, text: 'Breaks ore off the rocks in a ring: fire group B. Scoop the fragments and sell them at a port.' }],
};
// the utility mounts: as many as the ship has (shiptypes.js), each with nothing or one piece of kit (kit.js)
const UTIL_OPTS = [{ id: 'none', name: 'Nothing', price: 0, k: {}, text: 'The mount left empty.' },
  { id: 'heatsink', name: 'Heat sink launcher', price: 3500, k: {}, text: 'Three heat sinks: throw one out and the heat goes with it (LS+A, or 9).' },
  { id: 'chaff', name: 'Chaff launcher', price: 4000, k: {}, text: 'Five rounds of chaff, each spoiling the enemy\'s aim for eight seconds (LS+Y, or 0).' },
  { id: 'cells', name: 'Shield cell bank', price: 6000, k: {}, text: 'Two cells, each most of a shield back over four seconds, and heat (LS+B, or -).' },
  { id: 'ecm', name: 'Electronic countermeasure', price: 5500, k: {}, text: 'Breaks the lock of hostiles near you, and an interdictor\'s pull (LS+X, or ]).' }];
for (let i = 1; i <= 4; i++) OUTFIT[`util${i}`] = UTIL_OPTS;
export const SLOT_NAMES = { laser: 'Weapons', mount: 'Mounts', shield: 'Shield', power: 'Capacitor', scoop: 'Fuel scoop', pressure: 'Pressure hull', mining: 'Mining', util1: 'Utility 1', util2: 'Utility 2', util3: 'Utility 3', util4: 'Utility 4' };
/** The ship's numbers from what's fitted. */
export function outfitK(p) {
  const out = {};
  for (const [slot, opts] of Object.entries(OUTFIT)) Object.assign(out, (opts.find((o) => o.id === (p.outfit || {})[slot]) || opts[0]).k);
  return out;
}
/** Fit something: pay for it, with the old one's resale value back (back: credits, from resale.js where it's sold; half its price if not given). */
export function fit(p, slot, id, back = null) {
  const opts = OUTFIT[slot], item = opts.find((o) => o.id === id);
  p.outfit = p.outfit || {};
  const cur = opts.find((o) => o.id === p.outfit[slot]) || opts[0];
  if (cur.id === id) return 'Already fitted';
  const cost = item.price - (back ?? Math.round(cur.price / 2));
  if (p.credits < cost) return 'Not enough credits';
  p.credits -= cost;
  p.outfit[slot] = id;
  return `Fitted: ${item.name}${cost < 0 ? `, ${-cost} cr back` : ''}`;
}

export function newProfile() {
  return { v: 1, credits: 1500, earned: 0, standing: {}, missions: [], done: 0, failed: 0, fuel: 1, hull: 1, vouchers: [], wanted: {}, notoriety: 0, kills: 0, notoT: 0, outfit: {}, cargo: [], bookmarks: [], bonds: [], galStemFade: 1 };
}
export function loadProfile(storage = globalThis.localStorage) {
  try {
    flushWrites(); // (a save still waiting is written first)
    const p = migrateProfile(JSON.parse(storage && storage.getItem(KEY))); // (the drives' old module ids to the new)
    if (p && p.v === 1) {
      // (the map's stem radius default went from 10 to 50 ly with the distance fade: a record still on the old default moves
      // to the new one, once (galStemFade marks it done: a new record has it, so a 10 picked since stays); a customized radius stays)
      if (!p.galStemFade) { if (p.galStemR === STEM_RADIUS_OLD_DEFAULT) p.galStemR = STEM_RADIUS_DEFAULT; p.galStemFade = 1; }
      const prof = { ...newProfile(), ...p };
      if (prof.raceBest) ensureRacing(prof); // (a career from before the racing record: each best time kept becomes a track record and a finished race, once)
      return prof;
    }
  } catch { /* a fresh record */ }
  return newProfile();
}
/**
 * A store that reads through to `storage` and keeps nothing: for a sandbox flight (the Wanderer mode's), which starts
 * from what you have but must never write into the playable career, nor its saved flight.
 */
export const readOnlyStore = (storage) => ({
  getItem: (k) => { try { return storage ? storage.getItem(k) : null; } catch { return null; } },
  setItem() {}, removeItem() {},
});
export function saveProfile(p, storage = globalThis.localStorage) {
  writeLater(storage, KEY, () => JSON.stringify(p)); // (between frames, its JSON the profile as it is then: persist/write-behind.js)
}

/** The rank for what you've earned in all, and how far to the next. */
export function rankOf(earned) {
  let i = 0;
  while (i + 1 < RANKS.length && earned >= RANKS[i + 1][0]) i++;
  const next = RANKS[i + 1];
  return { name: RANKS[i][1], i, next: next ? next[1] : null, toNext: next ? next[0] - earned : 0 };
}
/** Standing (−100..100) as a word. */
export function standingWord(v = 0) {
  return v < -50 ? 'Hostile' : v < -10 ? 'Unfriendly' : v < 15 ? 'Neutral' : v < 40 ? 'Cordial' : v < 70 ? 'Friendly' : 'Allied';
}
export function adjustStanding(p, faction, d) {
  p.standing[faction] = Math.max(-100, Math.min(100, (p.standing[faction] || 0) + d));
}
/** Paid: into the account and onto what you've earned. */
export function pay(p, cr) { p.credits += cr; if (cr > 0) p.earned += cr; }
/** Spend, if you have it. */
export function spend(p, cr) { if (p.credits < cr) return false; p.credits -= cr; return true; }

export const fuelCost = (p, k = 1) => Math.ceil((1 - p.fuel) * PRICES.fuelTank * k); // k: the tank beside the survey ship's
export const repairCost = (p, k = 1) => Math.ceil((1 - p.hull) * PRICES.hullFull * k);
/** Damage from a knock (m/s at impact): nothing for a nudge, more the harder it is. */
export const damageFor = (impact, ground = false) => Math.max(0, Math.min(0.5, (impact - (ground ? 5 : 3)) * (ground ? 0.003 : 0.004)));

/** A crime in a system: a bounty on you there, and notoriety for a killing. */
export function crime(p, systemId, kind, t) {
  const w = p.wanted[systemId] || { fine: 0, until: 0 };
  w.fine += kind === 'murder' ? PRICES.murder : PRICES.assault;
  w.until = t + WANTED_S;
  p.wanted[systemId] = w;
  if (kind === 'murder') p.notoriety = Math.min(10, p.notoriety + 1);
}
export const wantedIn = (p, systemId, t) => { const w = p.wanted[systemId]; return !!(w && w.until > t); };

export { factionName };
