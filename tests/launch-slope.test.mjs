// Lifting off from the ground (craft.js): SHIFT+L took the ship up, and the same step's ground contact set it down again whenever its feet rested a little under the
// ground's mean height (a slope), so the launch did nothing unless the up thruster was held. Found by the golden run (tools/golden-run.mjs): 21 of 60 landings here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh, data } from './helpers.mjs';
import { systemScene, solid, v3 } from '../src/flight/world3d.js';
import { makeCraft, flyStep, placeOnGround } from '../src/flight/craft.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
const s = fresh('launch-slope-tests'), sc = systemScene(s.space.galaxySeed, s.space.systemId, data.space, 3e6);
const world = sc.bodies.find((b) => b.kind !== 'star' && solid(b) && b.relief > 0);

test('a launch from wherever the gear settled lifts off and stays up (no thrust held)', () => {
  let landed = 0;
  for (let k = 0; k < 60; k++) {
    const c = makeCraft('ship', [0, 0, 0]);
    placeOnGround(sc, c, world.id, [Math.cos(k * 0.7) * 0.6, Math.sin(k * 0.7) * 0.6, 0.5 + 0.01 * k], [1, 0, 0]);
    c.mode = 'normal'; c.gear = true; c.p = v3.mul(v3.norm(c.p), v3.len(c.p) + 0.05); c.v = [0, 0, 0];
    for (let i = 0; i < 600 && c.mode !== 'landed'; i++) flyStep(sc, c, { ...I, up: -1 }, 0.05);
    if (c.mode !== 'landed') continue;
    landed++;
    flyStep(sc, c, { ...I, launch: true }, 0.05);
    assert.equal(c.mode, 'normal', `launch at spot ${k}: lifted off in the same step`);
    for (let i = 0; i < 5; i++) flyStep(sc, c, { ...I }, 0.05);
    assert.equal(c.mode, 'normal', `launch at spot ${k}: not set down again`);
    assert.ok(v3.dot(c.p, c.p) > 0);
  }
  assert.ok(landed >= 30, `most of the spots took a landing (${landed})`);
});

test('the grace ends: a craft that lifted off and is left alone with its gear down comes to rest in the air, and a hard descent still lands it', () => {
  const c = makeCraft('ship', [0, 0, 0]);
  placeOnGround(sc, c, world.id, [0.3, 0.5, 0.8], [1, 0, 0]);
  flyStep(sc, c, { ...I, launch: true }, 0.05);
  assert.ok(c.liftOffT > 0.9);
  for (let i = 0; i < 40; i++) flyStep(sc, c, { ...I }, 0.05);
  assert.ok(!(c.liftOffT > 0), 'the grace has run out after a second');
  c.gear = true;
  for (let i = 0; i < 1200 && c.mode !== 'landed'; i++) flyStep(sc, c, { ...I, up: -1 }, 0.05);
  assert.equal(c.mode, 'landed', 'brought down with the gear down, it sets down');
});
