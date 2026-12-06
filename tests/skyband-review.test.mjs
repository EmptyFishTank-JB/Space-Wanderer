// The Milky Way's sky after review: in the crowded inner galaxy the faint stars are looked for nearer in, but a star
// bright enough to be seen from farther (a Wolf-Rayet, a supergiant) is kept out to the full range, so it never pops
// in a jump nearer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { skyFor } from '../src/render/sky.js';

test('a Wolf-Rayet star 77 ly off stays in an inner-galaxy sky, at its brightness', () => {
  const sys = getSystem(MW1_SEED, 'mw1:1000.0.0.5', data.space), sky = skyFor(MW1_SEED, sys, data.space);
  const wr = sky.stars.find((s) => s.id === 'mw1:999.0.-4.8');
  assert.ok(wr, 'the Wolf-Rayet star is in the sky');
  assert.ok(Math.abs(wr.m - -7) < 0.2, `at magnitude ${wr.m.toFixed(2)}`);
  assert.ok(sky.stars.length < 6000, `${sky.stars.length} stars: the faint ones still looked for nearer in`);
});
