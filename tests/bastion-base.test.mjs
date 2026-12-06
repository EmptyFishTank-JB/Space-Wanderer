// The bastion at a military base's size (bastion.js): 2 km across, the shield a broad dome over all of it, the iris
// high in its frame, and a base inside the wall; the outpost the single bulb it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bastionMesh, BASTION_KINDS } from '../src/flight/bastion.js';

const across = (M) => { const xs = M.flatMap((p) => p.pts.map((q) => q[0])); return Math.max(...xs) - Math.min(...xs); };

test('the base is a military base\'s size; the outpost a single bulb', () => {
  const base = bastionMesh(0, 'base'), outpost = bastionMesh(0, 'outpost');
  assert.ok(across(base) > 1800 && across(base) < 2100, `${across(base)} m`);
  assert.ok(across(outpost) < 400);
  assert.equal(bastionMesh(0), outpost, 'the outpost unless told otherwise');
  // (its shield: a dome in four facets a side, rising to the iris's frame)
  const shield = base.filter((p) => p.kind === 'shield');
  assert.equal(shield.length, 32);
  assert.ok(Math.max(...shield.flatMap((p) => p.pts.map((q) => q[2]))) >= BASTION_KINDS.base.frameZ);
});

test('inside the wall, a base: pads, hangars, barracks, tanks, roads', () => {
  const base = bastionMesh(0, 'base'), B = BASTION_KINDS.base;
  const onGround = base.filter((p) => p.pts.every((q) => q[2] < 1) && p.pts.every((q) => Math.hypot(q[0], q[1]) < B.wallR - B.wallT));
  assert.ok(onGround.length > 100, 'the apron, roads and pads');
  const tall = base.filter((p) => p.n && Math.abs(p.n[2]) < 0.1 && p.pts.every((q) => Math.hypot(q[0], q[1]) < B.wallR - B.wallT - 20 && q[2] < 70));
  assert.ok(tall.length > 400, 'buildings standing on it');
  const iris = (k) => bastionMesh(k, 'base').filter((p) => p.pts.length === 3 && Math.abs(p.pts[0][2] - (B.frameZ + B.frameH * 0.45)) < 0.01);
  assert.equal(iris(0).length, 8);
  // (open, each petal drawn back to the frame's inner edge: its sides' middles, the octagon's apothem)
  assert.ok(Math.min(...iris(1).map((p) => Math.hypot(p.pts[2][0], p.pts[2][1]))) > (B.frameR - B.frameW) * Math.cos(Math.PI / 8) - 6, 'the iris opens');
});
