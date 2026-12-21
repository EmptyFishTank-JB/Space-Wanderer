// The Trailglass Beetle: its kits, the handling with them, what the pallet and the lab gather, what goes into the hold.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BEETLE_KITS, BEETLE_KIT_IDS, kitOf, roofOf, nextKit, nextRoof, beetleSpec, gatherStep, unload } from '../src/flight/beetle.js';
import { beetleMesh, beetlePayloadKits } from '../src/flight/models.js';
import { SPEC } from '../src/flight/craft.js';

test('the four rear kits are the models\' four, swapped round in turn; two roof kits', () => {
  assert.deepEqual(BEETLE_KIT_IDS, Object.keys(beetlePayloadKits));
  assert.equal(kitOf('nonsense'), 'empty'); assert.equal(roofOf(undefined), 'survey');
  let k = 'empty'; const seen = [];
  for (let i = 0; i < 4; i++) { k = nextKit(k); seen.push(k); }
  assert.deepEqual(seen, ['cargo', 'passenger', 'lab', 'empty']);
  assert.equal(nextKit('empty', -1), 'lab');
  assert.equal(nextRoof('survey'), 'worklight'); assert.equal(nextRoof('worklight'), 'survey');
});

test('a kit weighs on the handling, the bare deck not at all; the spec it came from left alone', () => {
  const bare = beetleSpec(SPEC.rover, 'empty'), cargo = beetleSpec(SPEC.rover, 'cargo');
  assert.equal(bare.vmax, SPEC.rover.vmax);
  assert.ok(cargo.vmax < bare.vmax && cargo.accel < bare.accel);
  assert.equal(SPEC.rover.vmax, 0.025, 'the shared spec untouched');
});

test('the pallet gathers on solid ground, standing still, quicker with geological signals; the lab only where there is life', () => {
  const rock = { solid: true, geo: 0, bio: 0 }, geo = { solid: true, geo: 3, bio: 0 }, life = { solid: true, geo: 0, bio: 2 };
  assert.equal(gatherStep('cargo', 0, 10, { world: rock, speed: 0.002 }).why, 'moving');
  const a = gatherStep('cargo', 0, 10, { world: rock }), b = gatherStep('cargo', 0, 10, { world: geo });
  assert.ok(a.have > 0 && b.have > a.have * 1.9);
  assert.equal(gatherStep('cargo', 0, 1e4, { world: rock }).have, BEETLE_KITS.cargo.cap, 'up to its cap');
  assert.equal(gatherStep('lab', 0, 10, { world: rock }).why, 'no life here');
  assert.ok(gatherStep('lab', 0, 10, { world: life }).have > 0);
  assert.equal(gatherStep('passenger', 0, 10, { world: life }).rate, 0, 'the pod gathers nothing');
});

test('home, whole samples go into the hold as far as it has room; the rest stays on the deck', () => {
  const u = unload('cargo', 1.6, 5);
  assert.equal(u.items.length, 1); assert.ok(Math.abs(u.left - 0.6) < 1e-9);
  assert.equal(u.items[0].name, 'Surface minerals');
  assert.equal(unload('lab', 3.2, 2).items.length, 2, 'only the room there is');
  assert.equal(unload('empty', 3, 9).items.length, 0);
});

test('the Beetle\'s mesh carries its rear kit on the deck socket, its tires on the ground line', () => {
  for (const k of BEETLE_KIT_IDS) {
    const m = beetleMesh('survey', k), zs = m.flatMap((f) => f.pts.map((p) => p[2]));
    assert.ok(Math.abs(Math.min(...zs)) < 0.05, `${k}: tires on the ground line (the craft's origin is the ground now: the old mesh is drawn from it at CLASSIC_SCALE, src/flight/beetle-scale.js)`); // (was: 1.3 m of the design times BEETLE_SCALE 0.65 up)
    if (k !== 'empty') assert.ok(m.length > beetleMesh('survey', 'empty').length, `${k} adds its kit`);
  }
});
