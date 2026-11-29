// Mining the rocks in a ring: what each rock holds (one ore, how much of it,
// how many fragments it gives up), richer at the busier resource sites; the
// mining laser's beam and the rock it falls on; and how long the beam must
// stay on a rock to break a fragment off. The fragments are scooped up with
// the cargo scoop and sold at a port like any other cargo. Pure: no DOM.
import { hash } from '../render/gfx.js';
import { v3 } from './world3d.js';

/** The ores: name, price a tonne at a port, tier (0 common, 1 precious, 2 rare), color. */
export const ORES = [
  { id: 'bauxite', name: 'Bauxite', value: 140, tier: 0, c: [190, 120, 90] },
  { id: 'bertrandite', name: 'Bertrandite', value: 1700, tier: 0, c: [170, 190, 150] },
  { id: 'gallite', name: 'Gallite', value: 1650, tier: 0, c: [150, 160, 190] },
  { id: 'indite', name: 'Indite', value: 1900, tier: 0, c: [180, 150, 200] },
  { id: 'silver', name: 'Silver', value: 3700, tier: 1, c: [215, 220, 230] },
  { id: 'gold', name: 'Gold', value: 4400, tier: 1, c: [240, 200, 90] },
  { id: 'palladium', name: 'Palladium', value: 5100, tier: 1, c: [200, 205, 215] },
  { id: 'osmium', name: 'Osmium', value: 4800, tier: 1, c: [140, 170, 230] },
  { id: 'platinum', name: 'Platinum', value: 7300, tier: 2, c: [230, 235, 245] },
  { id: 'painite', name: 'Painite', value: 6400, tier: 2, c: [230, 90, 90] },
];
/** Seconds of the beam on a rock to break off a fragment. */
export const MINE_S = 1.4;
/** How far the mining laser reaches (km). */
export const MINE_RANGE = 0.6;
/** How much richer a site's rocks run: the chance of a precious and a rare ore. */
const RICH = { Low: [0.22, 0.03], Normal: [0.28, 0.05], High: [0.34, 0.09], Hazardous: [0.38, 0.14] };

/** What a rock holds: { ore, pct (its share of the rock), yield (fragments it gives up) }. The same rock, the same answer. */
export function rockContent(rock, intensity = null) {
  const [pPrecious, pRare] = RICH[intensity] || [0.2, 0.025];
  const s = rock.seed >>> 0, roll = hash(s, 1, 515);
  const tier = roll < pRare ? 2 : roll < pRare + pPrecious ? 1 : 0;
  const list = ORES.filter((o) => o.tier === tier), ore = list[Math.floor(hash(s, 2, 515) * list.length)];
  const pct = Math.round(8 + 52 * hash(s, 3, 515) ** 1.5);
  // a bigger rock, and a richer one, gives up more
  const yield_ = Math.max(1, Math.min(6, Math.round((rock.r / 0.06) * (0.4 + pct / 60) + hash(s, 4, 515))));
  return { ore, pct, yield: yield_ };
}

/** The first rock the beam meets from `from` along `dir`, within `range` km: { rock, t (km along it), p (where), n (its surface there) }, or null. */
export function beamHit(from, dir, rocks, range = MINE_RANGE) {
  let best = null;
  for (const k of rocks) {
    const oc = v3.sub(from, k.p), b = v3.dot(oc, dir), c = v3.dot(oc, oc) - k.r * k.r, disc = b * b - c;
    if (disc < 0) continue;
    const t = -b - Math.sqrt(disc);
    if (t < 0 || t > range || (best && t >= best.t)) continue;
    const p = v3.add(from, v3.mul(dir, t));
    best = { rock: k, t, p, n: v3.norm(v3.sub(p, k.p)) };
  }
  return best;
}
