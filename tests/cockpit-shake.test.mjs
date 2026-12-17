// The cockpit view takes a tenth of the speed shake (the user: the inside view was far too turbulent to drive from).
import test from 'node:test';
import assert from 'node:assert/strict';
import { newFx, stepFx, VIEW_SHAKE } from '../src/flight/speedfx.js';

const run = (view) => {
  const fx = newFx(), s = { speed: 80, rough: 1, bank: 0, slip: 0, boosting: false };
  let peak = 0;
  for (let i = 0; i < 240; i++) { const o = stepFx(fx, s, 1 / 60, { level: 1, view }); peak = Math.max(peak, Math.hypot(...o.shake)); }
  return peak;
};

test('the cockpit view shakes a tenth as much as the chase view; the hood and the chase as before', () => {
  assert.equal(VIEW_SHAKE.cockpit, 0.1);
  assert.equal(VIEW_SHAKE.hood, 0.7);
  const chase = run('chase'), cockpit = run('cockpit');
  assert.ok(chase > 0, 'the chase view shakes');
  assert.ok(Math.abs(cockpit / chase - 0.1) < 0.02, `cockpit ${cockpit} against chase ${chase}`);
});
