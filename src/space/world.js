// Which galaxy a career is in: the world model. The old procedural galaxy ('legacy', each voyage's own seed) and the
// finite Milky Way ('milky-way-v1', src/space/milkyway.js): one fixed galaxy, the same for everyone, told apart by its
// seed, so every function that takes the galaxy's seed knows which it's in without being told. A Milky Way career keeps
// its own saves (its keys under 'terrarium.mw1.'), so the old career's are left as they were. Pure but for the stores.
import { hashString } from '../sim/rng.js';

export const MW1 = 'milky-way-v1';
/** The Milky Way's seed: fixed, so its stars are the same in every browser and every career. */
export const MW1_SEED = hashString(MW1);
/** Whether a galaxy seed is the Milky Way's. */
export const isMw1 = (seed) => seed === MW1_SEED;
/** The world model a galaxy seed belongs to. */
export const worldOf = (seed) => (isMw1(seed) ? MW1 : 'legacy');
/**
 * The galaxy's seed as the pause menu shows it, with the galaxy it belongs to: the number every world in it is made
 * from, so a player can note it and the same galaxy (and its worlds) can be made again.
 */
export const seedLine = (seed) => `SEED ${Number(seed) >>> 0} · ${isMw1(seed) ? 'MILKY WAY' : 'OLD GALAXY'}`;

/** The key that says which galaxy the game is playing in ('legacy' or MW1). */
export const WORLD_KEY = 'terrarium.world';
const CAREER_KEYS = ['terrarium.pilot', 'terrarium.flight'];
/**
 * The galaxy the game plays in: as last chosen; otherwise the old galaxy if there's a career there already (it carries
 * on), and the Milky Way for a new one.
 */
export function chosenWorld(storage = globalThis.localStorage) {
  try {
    const w = storage && storage.getItem(WORLD_KEY);
    if (w === MW1 || w === 'legacy') return w;
    return CAREER_KEYS.some((k) => storage && storage.getItem(k)) ? 'legacy' : MW1;
  } catch { return 'legacy'; }
}
/** Choose the galaxy to play in (from the next load). */
export function chooseWorld(world, storage = globalThis.localStorage) {
  try { if (storage) storage.setItem(WORLD_KEY, world === MW1 ? MW1 : 'legacy'); } catch { /* private window */ }
}
/**
 * A store for a world's career: the old galaxy's keys as they are; the Milky Way's under 'terrarium.mw1.' (its own
 * profile, flight and settings), so neither career touches the other's.
 */
export function worldStore(storage, world) {
  if (world !== MW1 || !storage) return storage;
  const k = (key) => (key.startsWith('terrarium.') ? `terrarium.mw1.${key.slice(10)}` : key);
  return {
    getItem: (key) => storage.getItem(k(key)),
    setItem: (key, v) => storage.setItem(k(key), v),
    removeItem: (key) => storage.removeItem(k(key)),
  };
}
