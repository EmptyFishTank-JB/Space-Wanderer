// The ship-wide modules (mounts, shield, capacitor, scoop, pressure hull) sell back by the place, as weapons and utilities do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OUTFIT, fit } from '../src/flight/career.js';
import { classOf, resaleValue, resaleRate } from '../src/flight/resale.js';

const place = (economies) => ({ id: 'port:x', economies, security: null, state: null, kind: 'orbital', type: null, stock: null });

test('ship-wide modules are their own class and pay more in a Military system than a Tourism one', () => {
  const shield = { ...OUTFIT.shield.find((o) => o.price > 0), slot: 'shield' };
  assert.equal(classOf(shield), 'core');
  assert.ok(resaleRate(shield, place(['Military'])) > resaleRate(shield, place(['Tourism'])));
  assert.equal(resaleValue({ ...OUTFIT.shield[0], slot: 'shield' }, place(['Military'])), 0); // (the stock shield is worth nothing)
});

test('fit pays back the given resale value, half the price when none is given', () => {
  const [stock, better] = OUTFIT.shield, best = OUTFIT.shield[2] || better;
  const p = { credits: 100000, outfit: { shield: better.id } };
  fit(p, 'shield', best.id === better.id ? stock.id : best.id, 1234);
  assert.equal(p.credits, 100000 - ((best.id === better.id ? stock : best).price - 1234));
  const q = { credits: 100000, outfit: { shield: better.id } };
  fit(q, 'shield', stock.id);
  assert.equal(q.credits, 100000 + Math.round(better.price / 2));
});
