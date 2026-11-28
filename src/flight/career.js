// The pilot's record: credits, what they've earned in all, a rank to show for
// it, standing with each faction, the missions in hand, and the state the
// ship was left in (fuel, hull). Kept in the browser between flights. It's
// the player's, not the traveler's: the simulation never reads it. Pure
// apart from the two storage helpers, which take the storage to use.
import { factionName } from '../space/ports.js';

const KEY = 'terrarium.pilot';
export const RANKS = [[0, 'Greenhand'], [5000, 'Spacer'], [20000, 'Pilot'], [60000, 'Navigator'], [150000, 'Captain'], [400000, 'Commodore'], [1000000, 'Legend']];
export const PRICES = { fuelTank: 640, hullFull: 3200, salvage: 2000 };
export const MAX_MISSIONS = 5;

export function newProfile() {
  return { v: 1, credits: 1500, earned: 0, standing: {}, missions: [], done: 0, failed: 0, fuel: 1, hull: 1 };
}
export function loadProfile(storage = globalThis.localStorage) {
  try { const p = JSON.parse(storage && storage.getItem(KEY)); if (p && p.v === 1) return { ...newProfile(), ...p }; } catch { /* a fresh record */ }
  return newProfile();
}
export function saveProfile(p, storage = globalThis.localStorage) {
  try { if (storage) storage.setItem(KEY, JSON.stringify(p)); } catch { /* private window: fine */ }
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

export const fuelCost = (p) => Math.ceil((1 - p.fuel) * PRICES.fuelTank);
export const repairCost = (p) => Math.ceil((1 - p.hull) * PRICES.hullFull);
/** Damage from a knock (m/s at impact): nothing for a nudge, more the harder it is. */
export const damageFor = (impact, ground = false) => Math.max(0, Math.min(0.5, (impact - (ground ? 5 : 3)) * (ground ? 0.003 : 0.004)));

export { factionName };
