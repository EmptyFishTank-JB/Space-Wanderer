// Thunder (lightning.js): each bolt heard as its channel lay, each stretch arriving from its own distance at the speed
// of sound; a far bolt later, longer-delayed and duller.
import test from 'node:test';
import assert from 'node:assert/strict';
import { growBolt, thunderFrom, thunderOf, hiddenThunder, SOUND_KMS } from '../src/flight/lightning.js';

test('the roll lasts as long as the channel spans in distance, and starts when its nearest stretch is heard', () => {
  const th = thunderFrom([{ d: 2, L: 0.1, w: 1 }, { d: 3, L: 0.1, w: 1 }, { d: 4.7, L: 0.1, w: 1 }]);
  assert.ok(Math.abs(th.delay - 2 / SOUND_KMS) < 1e-9);
  assert.ok(Math.abs(th.dur - 2.7 / SOUND_KMS) < 0.05);
  assert.equal(Math.max(...th.bins), 1);
  // a stretch side-on (many segments at one distance) is the loud clap
  const clap = thunderFrom([{ d: 3, L: 0.1, w: 1 }, { d: 3, L: 0.1, w: 1 }, { d: 3, L: 0.1, w: 1 }, { d: 4, L: 0.1, w: 1 }]);
  assert.equal(clap.bins[0], 1); assert.ok(clap.bins[clap.bins.length - 1] < 0.5);
});

test('a grown bolt: near cracks and is bright, far only rumbles, later; pure', () => {
  const st = growBolt({ w: 24, h: 32, eta: 1.4, seed: 5 });
  const near = thunderOf(st, { distKm: 1.5, spanKm: 4, seed: 3 }), far = thunderOf(st, { distKm: 12, spanKm: 4, seed: 3 });
  assert.ok(far.delay > near.delay + 8);
  assert.ok(near.crack > far.crack && near.lp > far.lp && near.loud > far.loud);
  assert.ok(near.dur > 0.5, `a roll, not a click: ${near.dur}`);
  assert.deepEqual([...thunderOf(st, { distKm: 5, seed: 9 }).bins], [...thunderOf(st, { distKm: 5, seed: 9 }).bins]);
  const h = hiddenThunder(4); assert.ok(h.delay > 5 && h.bins.length > 10);
});
