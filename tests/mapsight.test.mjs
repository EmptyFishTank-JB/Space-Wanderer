// The system map's selector locked at the middle of the view (src/flight/mapsight.js; owner, 2026-12-31: "lock the round morphing selector
// to the center of the screen like how it behaves on the galaxy map. Same thing for when in planet zoom view"): what it picks by what's
// under the middle, a step held while the view brings it round, the fallback to the world in a world's view, and the glide that puts what it
// rests on right under the middle. Also that the pilot's views all lock it (all but a port's own) and that both sticks move the chart.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { lockedSight, underSight, glideToMiddle, SIGHT_SNAP } from '../src/flight/mapsight.js';

const CTR = [106, 91];
const item = (id, x, y, r = 2, kind = 'planet') => ({ id, at: [x, y], r, kind });
const base = (o) => ({ t: 1, view: 'map:chart', round: false, worldId: null, worldSelf: false, hiddenPick: false, moving: false, ctr: CTR, follow: false, ...o });

test('underSight: a small thing within SIGHT_SNAP px of the middle, a big one within its size and 6 px', () => {
  assert.equal(underSight(item('a', CTR[0] + SIGHT_SNAP - 1, CTR[1]), CTR), true);
  assert.equal(underSight(item('a', CTR[0] + SIGHT_SNAP + 2, CTR[1]), CTR), false);
  assert.equal(underSight(item('big', CTR[0] + 24, CTR[1], 20), CTR), true);
  assert.equal(underSight(null, CTR), false);
});

test('moving the view: the selector picks what passes under the middle, never what is off it', () => {
  const C = {}, list = [item('a', 30, 40), item('b', CTR[0] + 3, CTR[1] - 2), item('c', 200, 150)];
  lockedSight(C, base({ list, pickId: 'a' })); // (the first look: held on its pick)
  const r = lockedSight(C, base({ t: 2, list, pickId: 'a', moving: true }));
  assert.equal(r.best.id, 'b'); assert.equal(r.next, 'b'); assert.equal(r.settle, null, 'nothing glides while the view is being moved');
  // at rest on it: kept, and glided right under the middle
  const r2 = lockedSight(C, base({ t: 3, list, pickId: 'b' }));
  assert.equal(r2.best.id, 'b'); assert.equal(r2.settle.id, 'b');
  // moved off everything: a ring, the pick left as it was (the chart has no world to fall back to)
  const off = [item('a', 30, 40), item('b', 10, 10)];
  const r3 = lockedSight(C, base({ t: 4, list: off, pickId: 'b', moving: true }));
  assert.equal(r3.best, null); assert.equal(r3.next, 'b');
});

test('a pick stepped to (the D-pad, the bumpers, a click) is held while the view brings it to the middle, a ring till it is there', () => {
  const C = {}, list = [item('a', CTR[0], CTR[1]), item('b', 250, 30)];
  lockedSight(C, base({ list, pickId: 'a' }));
  lockedSight(C, base({ t: 1.5, list, pickId: 'a' }));
  // stepped to b, far off the middle: not dropped for a, which is under the middle
  const r = lockedSight(C, base({ t: 2, list, pickId: 'b' }));
  assert.equal(r.locked, true); assert.equal(r.next, 'b'); assert.equal(r.best, null, 'a ring at the middle, not brackets out at b');
  assert.equal(r.settle.id, 'b', 'the view glides to b');
  // b arrives under the middle: the brackets round it
  const near = [item('a', 20, 20), item('b', CTR[0] + 1, CTR[1])];
  const r2 = lockedSight(C, base({ t: 2.5, list: near, pickId: 'b' }));
  assert.equal(r2.best.id, 'b'); assert.equal(r2.next, 'b');
});

test('another view starts afresh, held on its pick; the 3D orrery following its pick shows it under the middle', () => {
  const C = {}, list = [item('a', CTR[0], CTR[1]), item('b', CTR[0] + 2, CTR[1] + 1)];
  lockedSight(C, base({ list, pickId: 'a' }));
  const r = lockedSight(C, base({ t: 2, view: 'map:3d', list, pickId: 'b', follow: true }));
  assert.equal(r.locked, true); assert.equal(r.best.id, 'b');
});

test("a world's view: the world itself is never picked by the middle; off everything the pick falls back to it", () => {
  const C = {}, world = { id: 'earth', at: [CTR[0], CTR[1]], r: 40, kind: 'world' }, moon = { id: 'moon', at: [CTR[0] + 60, CTR[1]], r: 3, kind: 'moon' };
  const o = (x) => base({ view: 'focus:earth', round: true, worldId: 'earth', ...x });
  lockedSight(C, o({ list: [world, moon], pickId: 'earth', worldSelf: true }));
  let r = lockedSight(C, o({ t: 2, list: [world, moon], pickId: 'earth', moving: true }));
  assert.equal(r.best, null, 'the ball under the middle is not picked'); assert.equal(r.next, 'earth');
  // the moon brought under the middle
  const m2 = { ...moon, at: [CTR[0] + 2, CTR[1] - 1] };
  r = lockedSight(C, o({ t: 3, list: [world, m2], pickId: 'earth', moving: true }));
  assert.equal(r.next, 'moon');
  // at rest on it: carried along as the frame brings it in (the world's view frames its pick itself)
  r = lockedSight(C, o({ t: 4, list: [world, { ...moon, at: [CTR[0] + 20, CTR[1]] }], pickId: 'moon' }));
  assert.equal(r.best.id, 'moon');
  // moved off it onto nothing: back to the world
  r = lockedSight(C, o({ t: 5, list: [world, { ...moon, at: [10, 10] }], pickId: 'moon', moving: true }));
  assert.equal(r.next, 'earth'); assert.equal(r.best, null);
});

test('glideToMiddle: the chart slides till what the selector rests on is right under the middle', () => {
  const ui = { scroll: 0, panY: 0 }, at0 = [40, 150];
  for (let i = 0; i < 120; i++) glideToMiddle(ui, [at0[0] - ui.scroll, at0[1] - ui.panY], CTR, 1 / 60);
  assert.ok(Math.abs(at0[0] - ui.scroll - CTR[0]) < 0.5 && Math.abs(at0[1] - ui.panY - CTR[1]) < 0.5, `${at0[0] - ui.scroll}, ${at0[1] - ui.panY}`);
});

test('the pilot: every system map view but a port\'s locks the selector, both sticks move the chart, a drag counts as moving it', () => {
  const sm = readFileSync(new URL('../src/ui/pilot/system-map.js', import.meta.url), 'utf8');
  assert.match(sm, /const lockedView = \(\) => !!pl\.panel && pl\.panel\.kind === 'map' && !\(pl\.panel\.focus && pl\.panel\.focus\.kind === 'port'\);/);
  assert.match(sm, /caxis\('map\.orbitX'\) \+ caxis\('map\.moveX'\)/);
  const gm = readFileSync(new URL('../src/ui/pilot/galaxy-map.js', import.meta.url), 'utf8');
  assert.match(gm, /lockedSight\(C, \{/); assert.match(gm, /glideToMiddle\(pl\.panel, settle\.at, ctr, dt\)/);
  const P = readFileSync(new URL('../src/ui/pilot.js', import.meta.url), 'utf8');
  assert.match(P, /panel\.follow = false; panel\.panAt = now\(\); \}/, 'a drag of the chart sets panAt');
});
