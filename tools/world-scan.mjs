// Finds generated worlds by type across many systems (for reviewing the terrain on many seeds): the first `n` of each kind.
//   import { scanWorlds } from './world-scan.mjs';  scanWorlds({ earth: 8, rocky: 4, icy: 2, hot: 2 }) -> [{ kind, id, b, sc }]
import { systemScene } from '../src/flight/world3d.js';
import { data, fresh } from '../tests/helpers.mjs';
import { hasPlates } from '../src/flight/terrain.js';
export function scanWorlds(want = { earth: 8, rocky: 4, icy: 2, hot: 2 }, limit = 4000) {
  const seed = fresh().space.galaxySeed, got = [], have = {};
  const kindOf = (b) => (b.type === 'earth_like' ? 'earth' : b.type === 'icy' ? 'icy' : (b.type === 'rocky' || b.type === 'metal_rich' || b.type === 'high_metal') && b.tempK > 340 ? 'hot' : b.type === 'rocky' && b.tempK <= 340 ? 'rocky' : null);
  for (let i = 0; i < limit; i++) {
    const id = `mw1:${(i * 5) % 23 - 11}.${(i * 7) % 19 - 9}.${(i * 3) % 17 - 8}.${i % 5}`;
    let sc; try { sc = systemScene(seed, id, data.space, 1e6); } catch { continue; }
    for (const body of sc.bodies) {
      const b = body.b; if (!b || !hasPlates(b)) continue;
      const k = kindOf(b); if (!k || !want[k] || (have[k] || 0) >= want[k]) continue;
      if (got.some((g) => g.id === `${id}/${b.id}`)) continue;
      have[k] = (have[k] || 0) + 1; got.push({ kind: k, id: `${id}/${b.id}`, sys: id, body, b, sc });
    }
    if (Object.keys(want).every((k) => (have[k] || 0) >= want[k])) break;
  }
  return got;
}
