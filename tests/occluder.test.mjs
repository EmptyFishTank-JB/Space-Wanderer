// What a world hides: a point behind it from the eye, not one beside it or in front of it, nor one on its own surface.
import test from 'node:test';
import assert from 'node:assert/strict';
import { occluder } from '../src/flight/world3d.js';

test('a world hides what is behind it, and only that', () => {
  const b = { id: 'w', c: [100, 0, 0], R: 10 }, sc = { bodies: [b] };
  assert.equal(occluder(sc, [0, 0, 0], [200, 0, 0]), b);
  assert.equal(occluder(sc, [0, 0, 0], [200, 30, 0]), null, 'beside it');
  assert.equal(occluder(sc, [0, 0, 0], [50, 0, 0]), null, 'in front of it');
  assert.equal(occluder(sc, [0, 0, 0], [90, 0, 0]), null, 'on its near surface');
  assert.equal(occluder(sc, [0, 0, 0], [110.001, 0, 0]), b, 'just past its far side');
});
