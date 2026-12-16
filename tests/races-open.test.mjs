// The testing switch: every race open whatever the license, and no entry fee.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RACES_OPEN, entryFee, licenseWhy } from '../src/flight/racecareer.js';
import { enterRace } from '../src/flight/racemission.js';

test('races are open by default: no license asked, no fee taken', () => {
  assert.equal(RACES_OPEN, true);
  const profile = { credits: 0, missions: [] };
  const built = { id: 'b1', kind: 'race', variant: 'built', fee: 5000, prizes: [9000, 5000, 2000] };
  assert.equal(licenseWhy(profile, built), null);
  assert.equal(entryFee(built), 0);
  const r = enterRace(profile, built);
  assert.equal(r.ok, true);
  assert.equal(profile.credits, 0);
  assert.equal(r.mission.paid, 0);
});
