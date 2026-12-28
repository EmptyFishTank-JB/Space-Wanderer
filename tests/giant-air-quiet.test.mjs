// Down in a giant's clouds nobody follows you: random pirates fade out as the pressure climbs, and pirates and police
// chasing you break off (src/flight/combat.js CHASE_BAR, QUIET_BAR, giantAirOdds; used by src/ui/pilot/combat.js).
// Also the pitch ladder's numbers keep their sign below the horizon (src/flight/hud.js ladder).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CHASE_BAR, QUIET_BAR, giantAirOdds } from '../src/flight/combat.js';

test('random pirates: full odds out of the air, none by QUIET_BAR, fading between', () => {
  assert.equal(giantAirOdds(0), 1);
  assert.equal(giantAirOdds(0.05), 1);
  const mid = giantAirOdds((0.05 + QUIET_BAR) / 2);
  assert.ok(mid > 0.4 && mid < 0.6, `mid ${mid}`);
  assert.equal(giantAirOdds(QUIET_BAR), 0);
  assert.equal(giantAirOdds(5), 0);
  for (let b = 0; b < 1; b += 0.01) assert.ok(giantAirOdds(b + 0.01) <= giantAirOdds(b));
});

test('pursuers break off deeper than random encounters stop', () => {
  assert.ok(CHASE_BAR > QUIET_BAR && CHASE_BAR < 1.4); // (inside the top of a giant's main cloud deck)
});

test('the pilot wires it: odds on random pirates, the break-off and the police held back', () => {
  const src = readFileSync(new URL('../src/ui/pilot/combat.js', import.meta.url), 'utf8');
  assert.match(src, /giantAirOdds\(airBar\(\)\)/);
  assert.match(src, /airBar\(\) > CHASE_BAR/);
  assert.match(src, /airBar\(\) <= QUIET_BAR/);
});

test('the pitch ladder labels negative rungs with their minus sign', () => {
  const src = readFileSync(new URL('../src/flight/hud.js', import.meta.url), 'utf8');
  assert.match(src, /text\(ctx, String\(deg\), b\[0\] \+ 3/);
  assert.doesNotMatch(src, /String\(Math\.abs\(deg\)\)/);
});
