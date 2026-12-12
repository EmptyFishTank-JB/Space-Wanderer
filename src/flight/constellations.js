// The galaxy map's constellations: the real ones, as far as the game's catalog of real stars (src/space/milkyway.js)
// has two or more of a constellation's stars. Each is a path through them, in the order the lines run; the map draws
// the lines between the stars' places in the galaxy, in 3D, so a figure is seen from wherever the camera is. Pure: no DOM.
import { catalogStar } from '../space/milkyway.js';

/** The figures: [name, [catalog keys in the order of the line]]. */
export const CONSTELLATIONS = [
  ['Orion', ['betelgeuse', 'rigel']],
  ['Gemini', ['castor', 'pollux']],
  ['Cygnus', ['deneb', '61-cygni']],
  ['Leo', ['regulus', 'wolf-359']],
  ['Centaurus', ['alpha-centauri', 'proxima']],
  ['Cetus', ['luyten-726-8', 'tau-ceti', 'yz-ceti']],
  ['Ophiuchus', ['barnard', 'wolf-1061']],
  ['Piscis Austrinus', ['fomalhaut', 'lacaille-9352']],
  ['Andromeda', ['ross-248', 'groombridge-34']],
  ['Virgo', ['spica', 'ross-128']],
  ['Canis Minor', ['procyon', 'luyten']],
];

let CACHE = null;
/** The figures with their stars' places: [{ name, stars: [{ key, name, pos }], segs: [[posA, posB]] }] (those with two or more catalog stars). */
export function constellations() {
  if (CACHE) return CACHE;
  CACHE = CONSTELLATIONS.map(([name, keys]) => {
    const stars = keys.map(catalogStar).filter(Boolean).map((s) => ({ key: s.key, name: s.name, pos: s.pos }));
    return { name, stars, segs: stars.slice(1).map((s, i) => [stars[i].pos, s.pos]) };
  }).filter((c) => c.stars.length >= 2);
  return CACHE;
}
