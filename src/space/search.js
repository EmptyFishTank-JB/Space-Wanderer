// Finding a system by name on the galaxy map. The galaxy has no end to list, so a search looks through the stars
// within reach of a point (SEARCH_LY round you), named, and any others worth finding wherever they are (the
// bookmarked ones; in the Milky Way, every real star the catalog has, Betelgeuse and Deneb and Sagittarius A*, at
// any distance); it returns those whose names hold what's typed, best first: a name that starts with it, then one
// with a word that does ("87" finds "Yarr 8721"), then any with it inside; nearer first each way. Pure.
import { neighbors, systemName } from './galaxy.js';
import { isMw1 } from './world.js';
import { CATALOG } from './milkyway.js';

export const SEARCH_LY = 120;
const norm = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();

/** The stars a search looks through: those within `range` ly of `around`, each { id, pos, cls, dist, name }; then `extra` ({ id, pos, name }) not among them, and in the Milky Way the catalog's real stars. */
export function searchPool(seed, around, space, range = SEARCH_LY, extra = []) {
  const pool = neighbors(seed, around, range, space).map((s) => ({ id: s.id, pos: s.pos, cls: s.cls, dist: s.dist, name: systemName(seed, s.id) }));
  const have = new Set(pool.map((s) => s.id));
  const real = isMw1(seed) ? CATALOG.map((s) => ({ id: `real:${s.key}`, pos: s.pos, cls: s.cls, name: s.name })) : [];
  for (const e of [...extra, ...real]) if (e && !have.has(e.id)) { have.add(e.id); pool.push({ ...e, dist: Math.hypot(...e.pos.map((v, i) => v - around[i])) }); }
  return pool;
}

/** The systems in `pool` whose names hold `query`, best first, at most `limit`. */
export function searchSystems(pool, query, limit = 40) {
  const q = norm(query);
  if (!q) return [];
  const hits = [];
  for (const s of pool) {
    const n = norm(s.name), i = n.indexOf(q);
    if (i < 0) continue;
    hits.push({ s, rank: i === 0 ? 0 : n[i - 1] === ' ' ? 1 : 2 });
  }
  hits.sort((a, b) => a.rank - b.rank || a.s.dist - b.s.dist);
  return hits.slice(0, limit).map((h) => h.s);
}

/** The on-screen keyboard for a controller: rows of keys, ' ' a space and '<' rubbing one out. */
export const SEARCH_KEYS = ['ABCDEFGHIJ', 'KLMNOPQRST', 'UVWXYZ <', '0123456789'];
