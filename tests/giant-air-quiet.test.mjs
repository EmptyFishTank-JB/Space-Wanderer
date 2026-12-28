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
  assert.match(src, /const lab = String\(deg\)/); // (the label moved outside the rung's end, 2026-12-28)
  assert.doesNotMatch(src, /String\(Math\.abs\(deg\)\)/);
});

test('the compass on the horizon line: N where north is, the side it slides to, letters and numbers', async () => {
  // (added 2026-12-28 with the horizon compass, src/flight/hud.js horizonMarks)
  const { horizonMarks } = await import('../src/flight/hud.js');
  const { v3 } = await import('../src/flight/world3d.js');
  const up = [0, 0, 1], body = { axis: [0, 1, 0] }; // (north along +y here, east = north x up = +x)
  const a = (10 * Math.PI) / 180, fwd = [Math.sin(a), Math.cos(a), 0], side = v3.norm(v3.cross(up, fwd)); // heading 10
  const M = horizonMarks({ up, body }, fwd, side), n = M.find((m) => m.label === 'N');
  assert.ok(n, 'N within reach');
  // the north mark's direction on the horizon is fwd cos(ph) + side sin(ph): it must point north
  const d = v3.add(v3.mul(fwd, Math.cos(n.ph)), v3.mul(side, Math.sin(n.ph)));
  assert.ok(Math.abs(d[0]) < 1e-9 && d[1] > 0.999, `N points ${d}`);
  assert.ok(M.find((m) => m.deg === 30).label === '30' && M.find((m) => m.deg === 25).label === null);
  assert.ok(!M.some((m) => m.deg === 10 || m.deg === 90), 'clear of the reticle and within 45 degrees');
  assert.deepEqual(horizonMarks({ up, body: { axis: up } }, fwd, side), []); // (over a pole)
});
