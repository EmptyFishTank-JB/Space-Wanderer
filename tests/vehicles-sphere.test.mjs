// The hover sphere (assets/models/hover-sphere/, the user's Blender export brought in by tools/model-import.mjs): it loads with both
// levels of detail, its nozzles and pivots, it is in the craft choice and the rivals' mix, and it is not mirrored (its starboard
// thrusters are drawn right of its port ones from behind, in the flight's right-handed frame).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modelOf, vehicleMesh, CRAFT, craftId, isVehicle } from '../src/vehicles/model.js';
import { rivalCraft } from '../src/flight/race.js';
import { ortho } from '../src/flight/craft.js';
import { v3 } from '../src/flight/world3d.js';

test('the sphere loads: both meshes, nine nozzles each on a pivot, its landmarks', () => {
  const M = modelOf('hover-sphere');
  assert.ok(M && isVehicle('hover-sphere'));
  assert.equal(M.nozzles.length, 9); assert.equal(M.pivots.length, 9);
  for (const n of M.nozzles) assert.ok(M.pivots.some((p) => p.nozzles.includes(n.id)), n.id);
  assert.ok(vehicleMesh('hover-sphere', 0).tris > vehicleMesh('hover-sphere', 1).tris);
  assert.ok(M.landmarks.seat && M.landmarks.hover && M.landmarks.collision.boxes.length > 0);
});

test('the sphere is in the choice and the rivals\' mix', () => {
  assert.ok(CRAFT.some((c) => c.id === 'hover-sphere' && c.label === 'SPHERE'));
  assert.equal(craftId('sphere'), 'hover-sphere');
  const seen = new Set();
  for (const seed of ['a', 'b', 'c', 'd']) for (let i = 0; i < 3; i++) seen.add(rivalCraft(i, 'hover-racer', seed));
  assert.ok(seen.has('hover-sphere') && seen.has('hover-racer') && seen.has('hover-saucer'));
});

test('the sphere is not mirrored: from behind, its starboard nozzles are right of its port ones', () => {
  const cam = ortho([1, 0, 0], [0, 0, 1]);
  const world = (p) => v3.add(v3.add(v3.mul(cam.f, p[0]), v3.mul(cam.r, p[1])), v3.mul(cam.u, p[2]));
  const eye = world([-20, 0, 3]), screenX = (p) => { const d = v3.sub(world(p), eye); return v3.dot(d, cam.r) / v3.dot(d, cam.f); };
  const M = modelOf('hover-sphere'), port = M.nozzles.filter((n) => n.p[1] < -0.3), stbd = M.nozzles.filter((n) => n.p[1] > 0.3);
  assert.ok(port.length && stbd.length);
  assert.ok(Math.max(...port.map((n) => screenX(n.p))) < Math.min(...stbd.map((n) => screenX(n.p))));
});
