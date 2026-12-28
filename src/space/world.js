// The galaxy: the finite Milky Way ('milky-way-v1', src/space/milkyway.js), the game's only one, the same for everyone.
// Its seed is fixed, so every function that takes the galaxy's seed gets the same stars in every browser. A career keeps
// its saves under 'terrarium.mw1.' (the 'mw1' is the save's version tag: it stays so the saves already there load as
// they were). Pure but for the stores.
import { hashString } from '../sim/rng.js';
import { MW, MW_MODELS, MW_MODEL_DEFAULT, setGalaxyModel, sameInBoth, catalogStar } from './milkyway.js';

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
/**
 * The key, in the career's store, of the galaxy map's version the career began in (milkyway.js MW_MODELS): 'terrarium.mw1.galaxy'.
 * A career saved before there was a second version has none, and is an old one's: 'milky-way-v1'.
 */
export const GALAXY_KEY = 'terrarium.galaxy';
/**
 * Whether every star a career's saved texts name (its pilot's record and its flight: the generated stars' ids, `mw1:cx.cy.cz.n`, and the
 * catalog's, `real:<key>`) is where the two versions have the same stars (milkyway.js sameInBoth): such a career is the same in v2.
 */
export function savesFitV2(texts) {
  for (const t of texts) {
    if (!t) continue;
    for (const m of t.matchAll(/mw1:(-?\d+)\.(-?\d+)\.(-?\d+)\.\d+/g)) { const c = [m[1], m[2], m[3]].map((v) => (Number(v) + 0.5) * MW.cubeLy); if (!sameInBoth(c)) return false; }
    for (const m of t.matchAll(/real:([a-z0-9-]+)/g)) { const s = catalogStar(m[1]); if (s && !sameInBoth(s.pos)) return false; }
  }
  return true;
}
/**
 * The career's galaxy (root: the whole local store), put in use (milkyway.js setGalaxyModel) and returned: the one it keeps; else, for a
 * career already under way (a pilot's record or a flight saved, from before the versions were kept), the newest if every star its saves
 * name has the same stars in it (savesFitV2: all of the settled space round Sol does), else the first, which its stars are of; else (a new
 * career) the newest, MW_MODEL_DEFAULT. write: keep what was decided (the game; a sandbox reads only).
 */
export function careerGalaxy(root, write = true) {
  const st = worldStore(root);
  let m = null, pilot = null, flight = null;
  try { m = st.getItem(GALAXY_KEY); pilot = st.getItem('terrarium.pilot'); flight = st.getItem('terrarium.flight'); } catch { /* no store */ }
  if (!MW_MODELS.includes(m)) {
    m = !(pilot || flight) || savesFitV2([pilot, flight]) ? MW_MODEL_DEFAULT : MW_MODELS[0];
    if (write) { try { st.setItem(GALAXY_KEY, m); } catch { /* private window */ } }
  }
  return setGalaxyModel(m);
}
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
