// The air-sampling contract: held in its pressure band with the scoop out, the sample fills; out of it, it doesn't.
import test from 'node:test';
import assert from 'node:assert/strict';
import { check, nextStep, AIR_BANDS } from '../src/flight/missions.js';

const scene = { byId: { g: { id: 'g', c: [0, 0, 0], R: 70000, name: 'Big' } } };
const mission = () => ({ kind: 'airsample', stage: 'go', deadline: 1e9, issuer: { id: 'spire:x', name: 'Spire' }, target: { bodyId: 'g', bar: [2, 4], need: 5 }, filled: 0 });
const craft = (bar, hatch = true) => [{ c: { air: { body: 'g', bar }, hatch, mode: 'normal' }, w: [70000, 0, 0] }];

test('the sample fills only in the band with the scoop out, then it goes home', () => {
  const m = mission();
  for (let t = 0; t < 10; t++) assert.equal(check(scene, m, craft(1.2), null, 100 + t), null);
  assert.equal(m.filled, 0, 'too high: nothing');
  for (let t = 0; t < 10; t++) check(scene, m, craft(3, false), null, 200 + t);
  assert.equal(m.filled, 0, 'scoop in: nothing');
  let r = null;
  for (let t = 0; t < 10 && !r; t++) r = check(scene, m, craft(3), null, 300 + t);
  assert.equal(r, 'sampled'); assert.equal(m.stage, 'return');
  assert.ok(nextStep(scene, mission(), () => [0, 0, 0]).kindLabel.includes('bar'));
  assert.ok(AIR_BANDS.every((b) => b.bar[0] < b.bar[1] && b.need > 0));
});
