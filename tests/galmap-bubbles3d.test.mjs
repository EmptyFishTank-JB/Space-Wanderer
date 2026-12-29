// The galaxy map's faction bubbles as real 3D volumes (src/render/bubbles3d.js): merging and walls only where the spheres
// really intersect in space, glass shells that show the ones behind them, clouds fixed to the surface, deterministic.
// (2026-12-29: the bubble view, the glass spheres, was removed (docs/DECISIONS.md). Its tests here were retired with src/render/bubbles3d.js;
// the one test of what stays, the spheres' rule (galview.js bubbleSpheres, which the territory haze draws), is kept as it was.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { bubbleSpheres, bubbleRadius } from '../src/flight/galview.js';

test('the spheres come from the same rule as before: radius from population, nothing for a system with no faction', () => {
  const g = bubbleSpheres([{ pos: [1, 2, 3], faction: 'meridian', pop: 1e6 }, { pos: [4, 5, 6], faction: 'lantern', pop: 0 }, { pos: [0, 0, 0], faction: null, pop: 1e9 }, { pos: [9, 9, 9], faction: 'meridian', pop: 1e9 }]);
  assert.equal(g.spheres.length, 3);
  assert.deepEqual(g.facs, ['meridian', 'lantern']);
  assert.equal(g.spheres[0].r, bubbleRadius(1e6)); assert.equal(g.spheres[1].r, bubbleRadius(0));
  assert.deepEqual(g.spheres.map((s) => s.fi), [0, 1, 0]);
});
