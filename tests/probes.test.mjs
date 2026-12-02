// Surface mapping probes: how many a world takes, where a probe lands, and how much a volley covers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { probesFor, probeRange, coverage, hitSphere, faceOf, MAPPED } from '../src/flight/probes.js';

test('a bigger world takes more probes, 3 to 12; they reach it from a few radii out', () => {
  assert.equal(probesFor(500), 3); assert.equal(probesFor(1e6), 12);
  assert.ok(probesFor(6000) > probesFor(2000));
  assert.ok(probeRange(6000) > 6000 * 4);
});

test('a probe lands where its line meets the ground, or misses', () => {
  assert.deepEqual(hitSphere([0, 0, 10], [0, 0, -1], [0, 0, 0], 2), [0, 0, 2]);
  assert.equal(hitSphere([5, 0, 10], [0, 0, -1], [0, 0, 0], 2), null);
  assert.equal(hitSphere([0, 0, 10], [0, 0, 1], [0, 0, 0], 2), null, 'behind it');
});

test('spread over the face you see, the stated number maps it; clumped, or half done, they don\'t', () => {
  const ring = (k, rp) => { const th = Math.asin(rp), out = [[1, 0, 0]]; for (let i = 0; i < k; i++) { const a = (i * 2 * Math.PI) / k; out.push([Math.cos(th), Math.sin(th) * Math.cos(a), Math.sin(th) * Math.sin(a)]); } return out; };
  const view = [1, 0, 0], face = faceOf(1, 3); // (from three radii out)
  for (const n of [4, 6]) {
    assert.ok(coverage(ring(n - 1, 0.8), n, view, face) >= MAPPED, `${n} spread`);
    assert.ok(coverage(Array(n).fill(view), n, view, face) < MAPPED, `${n} clumped`);
    assert.ok(coverage(ring(Math.floor(n / 2) - 1, 0.6), n, view, face) < MAPPED, `${n} half`);
  }
});
