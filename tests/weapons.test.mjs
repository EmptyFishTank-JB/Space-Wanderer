// Weapons: the HUD's aim marks in the picture's own pixels; mounts, turrets and the hull in the way; kinetic rounds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SpaceRenderer } from '../src/flight/render.js';

test('the HUD projects in the picture\'s own pixels, the middle of the screen at 160, 90', () => {
  const cam = { p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
  const q = SpaceRenderer.projectPicture(cam, [100, 0, 0]);
  assert.ok(Math.abs(q.x - 160) < 1e-9 && Math.abs(q.y - 90) < 1e-9);
  const side = SpaceRenderer.projectPicture(cam, [100, 10, 5]);
  assert.ok(side.x > 160 && side.y < 90, 'right is right, up is up');
  assert.equal(SpaceRenderer.projectPicture(cam, [-1, 0, 0]), null, 'behind the eye');
});
