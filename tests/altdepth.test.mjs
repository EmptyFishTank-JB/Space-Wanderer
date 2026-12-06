// The altitude readout: below a giant's 1-bar level it reads negative; over solid ground it never goes below 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fmtAlt } from '../src/flight/hud.js';

test('down in a giant\'s air, under the 1-bar level, the altitude has a minus', () => {
  const giant = { kind: 'planet', type: 'gas_giant' }, rock = { kind: 'planet', type: 'rocky' };
  assert.equal(fmtAlt(-3.4, giant), '-3.4 KM');
  assert.equal(fmtAlt(-0.25, giant), '-250 M');
  assert.equal(fmtAlt(12.3, giant), '12.3 KM');
  assert.equal(fmtAlt(-0.002, rock), '0 M');
  assert.equal(fmtAlt(-5), '0 M');
});
