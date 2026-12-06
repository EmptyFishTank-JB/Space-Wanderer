// The galaxy's lookups for the Milky Way (src/space/milkyway.js): what galaxy.js's own do for the old galaxy, over 20 ly
// cubes and the catalog of real stars. galaxy.js hands over to these when the seed is the Milky Way's (world.js), so its
// callers never need to know which galaxy they're in. Pure: no DOM.
import { MW, starsInCube, catalogStar, densityAt } from './milkyway.js';

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** A star by its id ('real:sol' or 'mw1:cx.cy.cz.n'): { id, pos, cls, real?, name? }. Throws for one that isn't there. */
export function mwStarById(seed, id, space) {
  if (id.startsWith('real:')) {
    const s = catalogStar(id.slice(5));
    if (s) return { id, pos: s.pos, cls: s.cls, real: s, name: s.name };
  } else if (id.startsWith('mw1:')) {
    const [cx, cy, cz] = id.slice(4).split('.').map(Number);
    const s = starsInCube(seed, cx, cy, cz, space).find((x) => x.id === id);
    if (s) return s;
  }
  throw new Error(`no star ${id}`);
}

/** All stars within `range` ly of `pos` (not the one at it), nearest first: [{ ...star, dist }]. */
export function mwNeighbors(seed, pos, range, space) {
  const C = MW.cubeLy, r = Math.ceil(range / C), c = pos.map((v) => Math.floor(v / C)), out = [];
  for (let x = c[0] - r; x <= c[0] + r; x++) for (let y = c[1] - r; y <= c[1] + r; y++) for (let z = c[2] - r; z <= c[2] + r; z++) {
    for (const s of starsInCube(seed, x, y, z, space)) { const d = dist(s.pos, pos); if (d <= range && d > 1e-6) out.push({ ...s, dist: d }); }
  }
  return out.sort((a, b) => a.dist - b.dist);
}

/**
 * The density field on the old galaxy's 0..1 scale (so its rift threshold, 0.38, reads the same): about 0.5 round Sol,
 * a rift where the stars are a quarter as thick, nothing out past the halo.
 */
export function mwDensity(seed, p) {
  const d = densityAt(p).density;
  return d <= 0 ? 0 : Math.max(0, Math.min(1, 0.5 + 0.2 * Math.log(d)));
}

/** A catalog star's name, or null for a generated one. */
export const mwName = (id) => (id.startsWith('real:') ? (catalogStar(id.slice(5)) || {}).name || null : null);
