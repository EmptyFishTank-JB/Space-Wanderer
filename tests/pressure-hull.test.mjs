// Hull pressure ratings: each ship type its own, raised by the pressure hull fitted at outfitting; how deep in a giant's
// air that takes it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';
import { OUTFIT, outfitK, fit } from '../src/flight/career.js';
import { overPressure, PA_PER_BAR } from '../src/flight/atmosphere.js';

test('every ship has a pressure rating, the fighter more than the starter', () => {
  for (const T of Object.values(SHIP_TYPES)) assert.ok(T.ratedBar >= 5 && T.ratedBar <= 15, T.id);
  assert.ok(SHIP_TYPES.kestrel.ratedBar > SHIP_TYPES.linnet.ratedBar);
});

test('the pressure hulls raise the rating, bought at outfitting, sold back at half', () => {
  const ks = OUTFIT.pressure.map((o) => o.k.pressureK);
  assert.deepEqual(ks, [...ks].sort((a, b) => a - b));
  const p = { credits: 30000, outfit: {} };
  assert.equal(outfitK(p).pressureK, 1);
  assert.match(fit(p, 'pressure', 'deep'), /Fitted/);
  assert.equal(outfitK(p).pressureK, 2.4); assert.equal(p.credits, 6000);
  // a Courser so fitted takes 19.2 bar: no strain at 18
  assert.equal(overPressure(18 * PA_PER_BAR, SHIP_TYPES.courser.ratedBar * outfitK(p).pressureK), 0);
  assert.ok(overPressure(18 * PA_PER_BAR, SHIP_TYPES.courser.ratedBar) > 0, 'unfitted, it would');
});
