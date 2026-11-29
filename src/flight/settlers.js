// The people of a settlement, out on its apron in their suits: walking between
// the domes, the habitat blocks and the edge of the landing field by the road
// that runs between them, and stopping a while at each. Where each is: a pure
// function of time, in the settlement's own frame (m: x along its f, y along
// its r, z up, as its mesh is), so the same settlement has the same people out
// at the same moment. Pure: no DOM.
import { hash, strHash } from '../render/gfx.js';
import { walkerAt, timing } from '../walk/crowd.js';

// the doors and the field's edge (see baseMesh in src/flight/models.js), and the road between them, x = ROAD
const SPOTS = [[150, -186], [116, 0], [150, 186], [54, -130], [54, 130], [-70, -330], [-70, -110], [-70, 110], [-70, 330]];
const ROAD = 20;
const SUITS = [[220, 220, 214], [230, 160, 60], [200, 70, 60], [90, 130, 170], [210, 210, 120]];

/** A settlement's people: n of them, each { id, route, legs, cycle (s), phase (s), speed (m/s), suit (color), at }. */
export function settlersOf(base, n = 10) {
  const h0 = strHash(`${base.id}:settlers`), out = [];
  for (let i = 0; i < n; i++) {
    const h = h0 + i * 6151, k = 2 + Math.floor(hash(h, 1) * 2), mine = [];
    for (let j = 0; mine.length < k && j < 16; j++) { const s = Math.floor(hash(h, 10 + j) * SPOTS.length); if (!mine.includes(s)) mine.push(s); }
    // to each spot by the road: out onto it, along it, in to the spot, a wait there
    const route = mine.flatMap((s, j) => { const [x, y] = SPOTS[s]; return [[ROAD, y, 0], [x, y, 8 + hash(h, 30 + j) * 30], [ROAD, y, 0]]; });
    const speed = 0.9 + hash(h, 2) * 0.5, legs = timing(route, speed);
    out.push({ id: `${base.id}:settler-${i}`, route, legs, cycle: legs[legs.length - 1].t1, phase: hash(h, 3) * 900, speed, suit: SUITS[Math.floor(hash(h, 4) * SUITS.length)], at: [route[0][0], route[0][1], 0] });
  }
  return out;
}

/** Where a settler is at time t: { x, y, dir: [dx, dy] (the way they face), moving, stride (m walked, for the legs) }. */
export const settlerAt = (q, t) => walkerAt(q, t);
