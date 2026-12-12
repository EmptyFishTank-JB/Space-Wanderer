// The galaxy's lookups: the Milky Way (src/space/milkyway.js), the game's only galaxy. Nothing here is stored: every star
// is regenerated on demand from its 20 ly cube (or is a catalog star), with its own hash-seeded RNG, independent of the
// simulation RNG. Low-density "rifts" in the density field are the voids the traveler crosses in torpor. The `seed`
// every function takes is the Milky Way's (world.js MW1_SEED): it is kept in the signatures because it goes into each
// star's own hash and every saved record carries it. Pure: no DOM.
import { seedRng, rand, hashString } from '../sim/rng.js';
import { MW, starsInCube, catalogStar, densityAt } from './milkyway.js';

export const hrng = (...parts) => seedRng(hashString(parts.join('|')));

/**
 * Stellar density field on a 0..1 scale (so the rift threshold, 0.38, reads the same everywhere): about 0.5 round Sol, a
 * rift where the stars are a quarter as thick, nothing out past the halo.
 */
export function density(seed, p) {
  const d = densityAt(p).density;
  return d <= 0 ? 0 : Math.max(0, Math.min(1, 0.5 + 0.2 * Math.log(d)));
}

/** A star by its id ('real:sol' or 'mw1:cx.cy.cz.n'): { id, pos, cls, real?, name? }. Throws for one that isn't there. */
export function starById(seed, id, space) {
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

export const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** All stars within `range` ly of `pos` (not the one at it), nearest first: [{ ...star, dist }]. */
export function neighbors(seed, pos, range, space) {
  const C = MW.cubeLy, r = Math.ceil(range / C), c = pos.map((v) => Math.floor(v / C)), out = [];
  for (let x = c[0] - r; x <= c[0] + r; x++) for (let y = c[1] - r; y <= c[1] + r; y++) for (let z = c[2] - r; z <= c[2] + r; z++) {
    for (const s of starsInCube(seed, x, y, z, space)) { const d = dist3(s.pos, pos); if (d <= range && d > 1e-6) out.push({ ...s, dist: d }); }
  }
  return out.sort((a, b) => a.dist - b.dist);
}

/** Nearest star to an arbitrary point (expanding search). */
export function nearestStar(seed, pos, space, filter = () => true) {
  for (let range = 15; range <= 240; range *= 2) {
    const n = neighbors(seed, pos, range, space).filter(filter);
    if (n.length) return n[0];
  }
  return null;
}

const NAMES = ['Aster', 'Coll', 'Dray', 'Fenn', 'Halde', 'Ivra', 'Ker', 'Lumen', 'Moro', 'Nadir', 'Orr', 'Pell', 'Quill',
  'Rhee', 'Sable', 'Thal', 'Ulm', 'Vesk', 'Wren', 'Yarr', 'Brask', 'Cindra', 'Esk', 'Gauss', 'Hollin', 'Joss', 'Lysk', 'Merrow'];

export function systemName(seed, id) {
  if (id.startsWith('real:')) { const n = (catalogStar(id.slice(5)) || {}).name; if (n) return n; } // (a catalog star's own name)
  const h = hashString(`${seed}|name|${id}`);
  return `${NAMES[h % NAMES.length]} ${1000 + ((h >>> 8) % 8999)}`;
}

/** March along `dir` from `pos` while the field stays below the rift threshold. Returns void length in ly. */
export function riftLength(seed, pos, dir, space) {
  const g = space.galaxy;
  let d = 0;
  for (let step = 20; step <= 4000; step += 20) {
    const p = [pos[0] + dir[0] * step, pos[1] + dir[1] * step, pos[2] + dir[2] * step];
    if (density(seed, p) >= g.riftThreshold + 0.06) return step;
    d = step;
  }
  return d;
}

/**
 * Rare kind of star this one is, or null: a Y dwarf, carbon star, red giant,
 * Wolf-Rayet star or pulsar. Rolled from the star's own hash, never from the
 * class pick, so adding kinds leaves every other star where and what it was.
 */
export function starVariant(seed, id, cls, space) {
  if (id.startsWith('real:')) return null; // (a real star is what it is)
  const vs = space.variants;
  if (!vs) return null;
  const r = rand(hrng(seed, 'variant', id));
  for (const [key, v] of Object.entries(vs)) if (key[0] !== '_' && v.from === cls && r < v.chance) return key;
  return null;
}

/** Nebulae within `range` ly: [{id, kind, pos, radius, color}] from a coarse lattice. */
export function nebulaeNear(seed, pos, range, space) {
  const nb = space.nebulae;
  if (!nb) return [];
  const C = nb.cellLy;
  const r = Math.ceil(range / C);
  const c = pos.map((v) => Math.floor(v / C));
  const kinds = Object.entries(nb.kinds);
  const total = kinds.reduce((a, [, k]) => a + k.weight, 0);
  const out = [];
  for (let x = c[0] - r; x <= c[0] + r; x++) for (let y = c[1] - r; y <= c[1] + r; y++) for (let z = c[2] - 1; z <= c[2] + 1; z++) {
    const st = hrng(seed, 'nebula', x, y, z);
    if (rand(st) > nb.chance) continue;
    let w = rand(st) * total;
    let kind = kinds[0];
    for (const k of kinds) { w -= k[1].weight; if (w <= 0) { kind = k; break; } }
    const rr = kind[1].radiusLy || nb.radiusLy;
    const p = [(x + rand(st)) * C, (y + rand(st)) * C, (z + 0.3 + 0.4 * rand(st)) * C * 0.25];
    const n = { id: `${x}.${y}.${z}`, kind: kind[0], pos: p, radius: rr[0] + (rr[1] - rr[0]) * rand(st), color: kind[1].color, shape: rand(st) };
    if (densityAt(n.pos, true).density < 0.15) continue; // (only where there are stars to light them)
    if (dist3(n.pos, pos) - n.radius <= range) out.push(n);
  }
  return out;
}
