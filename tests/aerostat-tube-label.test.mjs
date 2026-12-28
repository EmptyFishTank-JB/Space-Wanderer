// The airlock's E at an aerostat names where the boarding tube goes: the Huygens Carrier's goes to its Keel Gallery, not a promenade (found in the Mavis 1102 play test:
// docked on the carrier the hatch said "THROUGH THE BOARDING TUBE TO THE PROMENADE" and then took you to the Keel Gallery). docs/mavis/playtest.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { tubeLabel, AEROSTATS, AERO_KINDS } from '../src/flight/aerostat.js';

test('each aerostat kind names its own concourse at the airlock', () => {
  const sagan = AEROSTATS.find((a) => a.id === 'sagan'), huygens = AEROSTATS.find((a) => a.id === 'huygens');
  assert.match(tubeLabel(sagan), /PROMENADE/);
  assert.match(tubeLabel(huygens), /KEEL GALLERY/);
  assert.doesNotMatch(tubeLabel(huygens), /PROMENADE/);
});

test('every kind has a line, and it fits the walk prompt with its key (46 characters)', () => {
  for (const [k, K] of Object.entries(AERO_KINDS)) {
    const label = tubeLabel({ kind: k });
    assert.ok(label && label === K.toHall, k);
    assert.ok(`E ${label}`.length <= 46, `${k}: ${label}`);
  }
});
