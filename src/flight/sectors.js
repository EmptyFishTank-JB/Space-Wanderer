// The galaxy's sectors: the Milky Way cut into a regular grid of cubes, each with a name that comes from its grid index
// alone (the same in every game, on every map). The grid is the galaxy model's own frame (src/space/milkyway.js: Sol at
// the origin, +X toward Sagittarius A*, +Z toward the north galactic pole), with Sol at the center of sector 0,0,0, and
// the side chosen so that Sagittarius A* (26,000 ly out along +X) is at the center of sector 20,0,0 too: 20 sectors
// from Sol to the core. The thin disk (550 ly either way of the plane) lies inside the one layer, k = 0. The 26 sectors
// round Sol's take the real constellation in their direction; every other is named from syllables. Pure: no DOM.
import { hashString, seedRng, rand } from '../sim/rng.js';
import { galLonLat } from '../space/milkyway.js';

/** A sector's side (ly). 1,300 divides the 26,000 ly from Sol to the core into twenty. */
export const SECTOR_LY = 1300;

/** The index of the sector a place (ly, the game's frame) is in: [i, j, k], Sol's the center of [0, 0, 0]. */
export const sectorIndex = (pos) => [0, 1, 2].map((a) => Math.floor((pos[a] + SECTOR_LY / 2) / SECTOR_LY));
/** A sector's center (ly). */
export const sectorCenter = (idx) => idx.map((v) => v * SECTOR_LY);
/** A sector's key, for a map: 'i.j.k'. */
export const sectorKey = (idx) => idx.join('.');

// The real constellations toward Sol's 26 neighbors: by the neighbor's direction round the plane (the galactic
// longitude in 45 degree steps from +X, counterclockwise as seen from the north pole) in the plane, above it and below.
const AROUND = {
  0: ['Sagittarius', 'Aquila', 'Cygnus', 'Cassiopeia', 'Auriga', 'Canis Major', 'Vela', 'Norma'],
  1: ['Ophiuchus', 'Hercules', 'Draco', 'Ursa Major', 'Lynx', 'Leo', 'Crater', 'Virgo'],
  '-1': ['Telescopium', 'Capricornus', 'Aquarius', 'Pisces', 'Cetus', 'Eridanus', 'Pictor', 'Pavo'],
};
const CORE_I = 20; // (Sagittarius A*'s sector: 26,000 / SECTOR_LY)
const POLES = { 1: 'Coma Berenices', '-1': 'Sculptor' };

/** The name of a sector near Sol that has a constellation's ('Sagittarius'), or null; Sol's own is 'Sol'. */
export function constellationSector(idx) {
  const [i, j, k] = idx;
  if (i === 0 && j === 0 && k === 0) return 'Sol';
  if (i === CORE_I && j === 0 && k === 0) return 'Galactic Core';
  if (Math.abs(i) > 1 || Math.abs(j) > 1 || Math.abs(k) > 1) return null;
  if (!i && !j) return POLES[k];
  const oct = Math.round(galLonLat([i, j, 0]).l / 45) % 8;
  return AROUND[k][oct];
}

const ONSET = ['b', 'd', 'f', 'g', 'h', 'k', 'l', 'm', 'n', 'p', 'r', 's', 't', 'v', 'z', 'th', 'sh', 'br', 'dr', 'kr', 'tr'];
const VOWEL = ['a', 'e', 'i', 'o', 'u', 'a', 'e', 'o'];
const CODA = ['', '', '', 'n', 'r', 'l', 's', 'th', 'x', 'nd', 'rn', 'sk'];
const KIND = ['Reach', 'Deep', 'Verge', 'Expanse', 'Drift', 'Marches', 'Shoals', 'Span', 'Fringe', 'Gulf', 'Wake', 'Veil', 'Stretch', 'Run'];
const cap = (w) => w[0].toUpperCase() + w.slice(1);

/**
 * A sector's name from its grid index alone: a constellation's for the 26 round Sol and 'Sol' for Sol's, else two or
 * three syllables and a kind of place ('Dravel Reach'), the same every time. Cached.
 */
export function sectorName(idx) {
  const key = sectorKey(idx);
  let n = NAMES.get(key);
  if (n) return n;
  n = constellationSector(idx);
  if (!n) {
    const st = seedRng(hashString(`sector|${key}`)), pick = (a) => a[Math.floor(rand(st) * a.length)];
    let root = '';
    for (let s = 0, c = 2 + (rand(st) < 0.45 ? 1 : 0); s < c; s++) root += pick(ONSET) + pick(VOWEL) + (s === c - 1 ? pick(CODA) : '');
    n = `${cap(root)} ${pick(KIND)}`;
  }
  if (NAMES.size > 4000) NAMES.clear();
  NAMES.set(key, n);
  return n;
}
const NAMES = new Map();

/** The sector a place is in: { idx, key, name, center }. */
export function sectorOf(pos) {
  const idx = sectorIndex(pos);
  return { idx, key: sectorKey(idx), name: sectorName(idx), center: sectorCenter(idx) };
}
