// The planet generator (terrain version 4, docs/terrain/planet/README.md): which worlds have it. A generated world with plates (terrain.js hasPlates: rocky, metal, icy and living worlds of 1500 km
// radius or more with no look of their own) gets, on version 4, its plates' crust age in the heights and its hotspots' island tracks along the plates' motion (terrain.js), then a climate from its
// latitude, heights, winds, rain shadows and distance from the sea (planet-climate.js), and biomes from the climate, which drive its deserts (stage 3's dry regions), its snow line, the flow of its
// rivers (stage 5) and the colors of its map and ground. Authored worlds keep their look unless their record opts in (b.landforms.planet: true); a generated world's record may opt out
// (b.landforms.planet: false). Versions 1, 2 and 3 never come here. Pure but for the page's address (through terrain-version.js).
import { defaultVersion, versionOf, TERRAIN_V4 } from './terrain-version.js';

const NO = ['gas_giant', 'ice_giant', 'water_world', 'star'];
/** Whether a world's record has plates (terrain.js hasPlates, without importing it). */
const plated = (b) => !!b && !b.look && (!b.authored || b.authored === 'tamsin') && !NO.includes(b.type) && b.kind !== 'star' && (b.radiusKm || 0) >= 1500;
/** Whether a world's record takes the planet generator on version 4: a generated world with plates (unless its record says landforms.planet: false), or an authored one with plates whose record says true. */
export function pgEligible(b) {
  if (!plated(b)) return false;
  const own = b.landforms && b.landforms.planet;
  if (own === false) return false;
  return !b.authored || own === true;
}
/** Whether the scenes' default version has the planet generator for a world's record (the map painted for it, the plates prepared ahead of arrival). */
export const pgDefault = (b) => defaultVersion() >= TERRAIN_V4 && pgEligible(b);
/** Whether a body in a scene stands on the planet generator's ground: its own version (a world a craft of yours stands on keeps the one it was saved on). */
export const planetOn = (body) => !!body && versionOf(body) >= TERRAIN_V4 && pgEligible(body.b);
