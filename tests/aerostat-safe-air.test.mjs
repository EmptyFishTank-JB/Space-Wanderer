// No pirates over an aerostat's pads (found in the Mavis 1102 play test: hung 150 m over the Huygens Carrier's pad 5, cleared and
// coming down, the survey ship was set on by pirates and destroyed). Main's rule since covers it: no random pirate or police in air
// thicker than QUIET_BAR (combat.js giantAirOdds). This checks every aerostat's deck, and the air for some km over it, is that thick.
// docs/mavis/playtest.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { mavisAt } from '../src/space/authored.js';
import { systemScene } from '../src/flight/world3d.js';
import { aerostatsOf } from '../src/flight/aerostat.js';
import { giantAirOdds, QUIET_BAR } from '../src/flight/combat.js';
import { sampleAir, weatherOf, PA_PER_BAR } from '../src/flight/atmosphere.js';

const setup = () => { const s = fresh('safe-air'), seed = s.space.galaxySeed, at = mavisAt(seed, data.space); return systemScene(seed, at.systemId, data.space, 0); };
const barAt = (a, up) => sampleAir(weatherOf(a.body), a.body.g || 24, a.lat, a.lon, a.altKm + up, 0).pressurePa / PA_PER_BAR;

test('every aerostat sits in air too thick for a random pirate, from its deck to 8 km over it', () => {
  const aps = aerostatsOf(setup());
  assert.ok(aps.length >= 2);
  for (const a of aps) for (const up of [0, 0.2, 2, 8]) {
    const bar = barAt(a, up);
    assert.ok(bar > QUIET_BAR, `${a.name} +${up} km: ${bar.toFixed(2)} bar`);
    assert.equal(giantAirOdds(bar), 0, `${a.name} +${up} km`);
  }
});
