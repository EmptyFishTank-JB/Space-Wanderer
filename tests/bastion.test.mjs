// The octagon bastion (bastion.js): its wall, its shield rising and curving in to the frame, the iris in the frame
// opening, the four pillars up to the watch tower, a turret on each corner turning.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bastionMesh, shieldTexture, BASTION } from '../src/flight/bastion.js';

test('the wall, the shield and the frame, in proportion', () => {
  const M = bastionMesh(0), pts = M.flatMap((p) => p.pts);
  const r = (p) => Math.hypot(p[0], p[1]);
  const far = Math.max(...pts.map(r));
  assert.ok(far > BASTION.wallR && far < BASTION.wallR + 30, 'about 300 m across, the turrets\' barrels reaching out past the corners');
  assert.ok(Math.max(...pts.map((p) => p[2])) > BASTION.towerZ + 30, 'the tower and its mast on top');
  const shield = M.filter((p) => p.kind === 'shield');
  assert.equal(shield.length, 24, 'three facets a side');
  assert.ok(shield.every((p) => p.uv && p.tex && p.n === null), 'drawn through its lattice, from either side');
  // (it curves inward as it rises: each facet's top nearer the middle than its foot)
  for (const p of shield) assert.ok(r(p.pts[2]) < r(p.pts[1]) && p.pts[2][2] > p.pts[1][2]);
  const tex = shieldTexture(), clear = [...tex.data].filter((v) => v >>> 24 < 128).length;
  assert.ok(clear > tex.data.length * 0.5, 'its cells mostly clear');
});

test('a turret on each of the eight corners, turning', () => {
  const spins = new Set(bastionMesh(0).filter((p) => p.spin).map((p) => p.spin));
  assert.equal(spins.size, 8);
});

test('the iris opens: its petals drawn back into the frame', () => {
  const tips = (k) => bastionMesh(k).filter((p) => p.pts.length === 3 && Math.abs(p.pts[0][2] - (BASTION.frameZ + BASTION.frameH * 0.45)) < 0.01);
  const reach = (k) => Math.min(...tips(k).map((p) => Math.hypot(p.pts[2][0], p.pts[2][1])));
  assert.equal(tips(0).length, 8);
  assert.ok(reach(0) < 1, 'shut: the petals meet in the middle');
  assert.ok(reach(1) > BASTION.frameR - BASTION.frameW - 6, 'open: the way clear');
});
