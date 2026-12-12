// The galaxy: the finite Milky Way ('milky-way-v1', src/space/milkyway.js), the game's only one, the same for everyone.
// Its seed is fixed, so every function that takes the galaxy's seed gets the same stars in every browser. A career keeps
// its saves under 'terrarium.mw1.' (the 'mw1' is the save's version tag: it stays so the saves already there load as
// they were). Pure but for the stores.
import { hashString } from '../sim/rng.js';

export const MW1 = 'milky-way-v1';
/** The Milky Way's seed: fixed, so its stars are the same in every browser and every career. */
export const MW1_SEED = hashString(MW1);
/**
 * The galaxy's seed as the pause menu shows it: the number every world in it is made from, so a player can note it and
 * the same galaxy (and its worlds) can be made again.
 */
export const seedLine = (seed) => `SEED ${Number(seed) >>> 0} · MILKY WAY`;

/** The key that says which galaxy a career was last saved in (MW1; an old save's says 'legacy': src/persist/legacy.js moves it). */
export const WORLD_KEY = 'terrarium.world';
/** A store for the career: its keys ('terrarium.pilot', 'terrarium.flight') kept under 'terrarium.mw1.' (its own profile and flight). */
export function worldStore(storage) {
  if (!storage) return storage;
  const k = (key) => (key.startsWith('terrarium.') ? `terrarium.mw1.${key.slice(10)}` : key);
  return {
    getItem: (key) => storage.getItem(k(key)),
    setItem: (key, v) => storage.setItem(k(key), v),
    removeItem: (key) => storage.removeItem(k(key)),
  };
}
