// The interior's zones streamed (src/models/glb/zones.js): the graph from link_A_B markers (zone names with underscores of their own), where the eye is,
// what is loaded (the zone and its neighbors), what is drawn (through doorways seen and open, each doorway's screen box clipping the next), and what goes
// past the memory budget (the unwanted, farthest first, never a wanted one).
import test from 'node:test';
import assert from 'node:assert/strict';
import { zoneName, parseLink, zoneGraph, zoneAt, hops, wantedZones, visibleZones, planEviction, clipRect } from '../src/models/glb/zones.js';

const M = {
  zones: [
    { name: 'pad_1', lo: [200, -40, -40], hi: [300, 40, -12], bytes: 30 },
    { name: 'corridor_a', lo: [140, -4, -40], hi: [200, 4, -35], bytes: 20 },
    { name: 'corridor_b', lo: [80, -4, -40], hi: [140, 4, -35], bytes: 20 },
    { name: 'hall', lo: [-40, -50, -40], hi: [80, 50, -25], bytes: 50 },
    { name: 'hall_bar', lo: [-30, -10, -40], hi: [-10, 10, -36], bytes: 10 },
  ],
  links: [
    { name: 'link_pad_1_corridor_a', p: [200, 0, -38] }, { name: 'link_corridor_a_corridor_b', p: [140, 0, -38] }, { name: 'link_corridor_b_hall.001', p: [80, 0, -38], door: 'door_hall_1' },
    { name: 'link_hall_hall_bar', p: [-10, 0, -38] }, { name: 'link_pad_1_outside', p: [250, 0, -12] }, { name: 'link_nowhere_hall', p: [0, 0, 0] },
  ],
};
const G = zoneGraph(M);

test('names: a zone file\'s zone, a link split where both halves are known zones', () => {
  assert.equal(zoneName('assets/x/zone_pad_1.glb'), 'pad_1');
  assert.deepEqual(parseLink('link_pad_1_corridor_a', ['pad_1', 'corridor_a']), ['pad_1', 'corridor_a']);
  assert.deepEqual(parseLink('link_hall_hall_bar', ['hall', 'hall_bar']), ['hall', 'hall_bar']);
  assert.deepEqual(parseLink('link_corridor_b_hall.001', ['corridor_b', 'hall']), ['corridor_b', 'hall']);
  assert.deepEqual(parseLink('link_pad_1_outside', ['pad_1']), ['pad_1', 'outside']);
  assert.equal(parseLink('link_nowhere_hall', ['hall']), null);
  assert.deepEqual(G.bad, ['link_nowhere_hall']);
  assert.deepEqual([...G.adj.get('hall')].sort(), ['corridor_b', 'hall_bar']);
});

test('where the eye is: the smallest box that holds it, the nearest within the margin, else none', () => {
  assert.equal(zoneAt(G, [250, 0, -30]), 'pad_1');
  assert.equal(zoneAt(G, [-20, 0, -38]), 'hall_bar', 'a room inside the hall: the smaller box');
  assert.equal(zoneAt(G, [0, 0, -38]), 'hall');
  assert.equal(zoneAt(G, [170, 0, -32]), 'corridor_a', 'just over the corridor\'s ceiling: within the margin');
  assert.equal(zoneAt(G, [170, 0, 100]), null);
});

test('what is loaded: the zone and its neighbors (depth 1), farther with depth; never the outside', () => {
  assert.deepEqual([...wantedZones(G, 'corridor_a')].sort(), ['corridor_a', 'corridor_b', 'pad_1']);
  assert.deepEqual([...wantedZones(G, 'pad_1')].sort(), ['corridor_a', 'pad_1']);
  assert.deepEqual([...wantedZones(G, 'corridor_a', 2)].sort(), ['corridor_a', 'corridor_b', 'hall', 'pad_1']);
  assert.equal(hops(G, 'pad_1').get('hall_bar'), 4);
});

test('what is drawn: through doorways seen and open, each one\'s box clipping the next; a shut door hides what is beyond', () => {
  const loaded = () => true;
  const boxes = { link_pad_1_corridor_a: [-20, -20, 20, 20], link_corridor_a_corridor_b: [-5, -5, 5, 5], 'link_corridor_b_hall.001': [-2, -2, 2, 2], link_hall_hall_bar: [30, 30, 40, 40], link_pad_1_outside: null };
  const v = visibleZones(G, 'pad_1', { portalRect: (L) => boxes[L.name], loaded });
  assert.deepEqual([...v.keys()].sort(), ['corridor_a', 'corridor_b', 'hall', 'pad_1']);
  assert.deepEqual(v.get('hall'), [-2, -2, 2, 2]);
  assert.equal(v.has('hall_bar'), false, 'its doorway outside the box it would be seen through');
  assert.equal(v.has('outside'), false, 'its doorway out of view');
  const shut = visibleZones(G, 'pad_1', { portalRect: (L) => boxes[L.name], loaded, doorOpen: (L) => L.door !== 'door_hall_1' });
  assert.equal(shut.has('hall'), false);
  const notLoaded = visibleZones(G, 'pad_1', { portalRect: () => true, loaded: (z) => z !== 'corridor_a' });
  assert.deepEqual([...notLoaded.keys()].sort(), ['outside', 'pad_1'], 'a zone not loaded hides what is beyond it too');
  const deep = visibleZones(G, 'pad_1', { portalRect: () => true, loaded, maxDepth: 1 });
  assert.equal(deep.has('corridor_b'), false);
  assert.deepEqual(clipRect([0, 0, 10, 10], [5, 5, 20, 20]), [5, 5, 10, 10]);
  assert.equal(clipRect([0, 0, 1, 1], [2, 2, 3, 3]), null);
  assert.equal(clipRect(true, true), true);
});

test('what goes past the budget: the unwanted, farthest by links first, then the least recently seen; never a wanted one', () => {
  const res = M.zones.map((z, i) => ({ name: z.name, bytes: z.bytes, seen: i }));
  assert.deepEqual(planEviction(res, new Set(['pad_1', 'corridor_a']), 1000, G, 'pad_1'), [], 'under the budget: nothing');
  assert.deepEqual(planEviction(res, new Set(['pad_1', 'corridor_a']), 80, G, 'pad_1'), ['hall_bar', 'hall']);
  assert.deepEqual(planEviction(res, new Set(['pad_1', 'corridor_a']), 10, G, 'pad_1'), ['hall_bar', 'hall', 'corridor_b'], 'the wanted stay even over the budget');
  const ties = [{ name: 'a', bytes: 10, seen: 5 }, { name: 'b', bytes: 10, seen: 1 }];
  assert.deepEqual(planEviction(ties, new Set(), 10, { adj: new Map() }, null), ['b'], 'unreachable alike: the least recently seen');
});
