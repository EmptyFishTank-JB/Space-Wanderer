// Six-wheel steering from one curvature: front and rear opposite, the middle straight, the inside more; sharp slow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { wheelAngle, frontAngleFor, beetleStance } from '../src/flight/beetle-suspension.js';

test('the wheels agree on one turning circle', () => {
  const [rear, mid, front] = beetleStance.axles, L = front - mid, d = 0.3;
  assert.ok(Math.abs(wheelAngle(d, front - mid, 0) - d) < 1e-9, 'the front axle, on the center line, at the asked angle');
  assert.equal(wheelAngle(d, 0, 1), 0, 'the middle straight');
  assert.ok(wheelAngle(d, rear - mid, 1) < 0 && wheelAngle(d, front - mid, 1) > 0, 'front and rear opposite');
  assert.ok(wheelAngle(d, front - mid, 1) > wheelAngle(d, front - mid, -1), 'turning to starboard, the starboard (inside) wheel more');
  // every wheel square to its line from the turn's center
  const R = L / Math.tan(d);
  for (const x of [rear, front]) for (const side of [-1, 1]) {
    const a = wheelAngle(d, x - mid, side), y = side * beetleStance.halfTrack;
    assert.ok(Math.abs(Math.tan(a) - (x - mid) / (R - y)) < 1e-9);
  }
});

test('the same turn takes a sharp angle slow and a slight one fast, within the lock', () => {
  assert.ok(Math.abs(frontAngleFor(0.5, 2)) > Math.abs(frontAngleFor(0.5, 20)));
  assert.ok(Math.abs(frontAngleFor(5, 1)) <= 0.6);
  assert.ok(frontAngleFor(0.3, -5) < 0, 'backing up, the other way');
});
