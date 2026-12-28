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

test('the ladder: meridians from the poles fading before the horizon, the prime one and its opposite marked, pitch markers either side', async () => {
  // (added 2026-12-28 with the ladder's meridians and pitch markers, src/flight/hud.js)
  const { headingFrame, headingPh, ladderMeridians, meridianFade, MERIDIAN_FADE, pitchMarkers } = await import('../src/flight/hud.js');
  const { v3 } = await import('../src/flight/world3d.js');
  const up = [0, 0, 1], body = { axis: [0, 1, 0] }, a = (100 * Math.PI) / 180, fwd = [Math.sin(a), Math.cos(a), 0], side = v3.norm(v3.cross(up, fwd));
  const F = headingFrame({ up, body }, fwd, side);
  assert.ok(Math.abs(F.hd - 100) < 1e-9);
  const M = ladderMeridians(F);
  assert.equal(M.length, 12);
  assert.deepEqual(M.filter((m) => m.kind !== 'line').map((m) => [m.deg, m.kind]), [[0, 'prime'], [180, 'anti']]);
  for (const m of M) { // each meridian's foot on the horizon points along its heading
    const d = v3.add(v3.mul(fwd, Math.cos(m.ph)), v3.mul(side, Math.sin(m.ph))), h = Math.atan2(d[0], d[1]) * 180 / Math.PI;
    assert.ok(Math.abs(((h - m.deg + 540) % 360) - 180) < 1e-6, `${m.deg} at ${h}`);
  }
  assert.ok(Math.abs(headingPh(F, 100)) < 1e-12);
  assert.equal(meridianFade(0), 0); assert.equal(meridianFade(MERIDIAN_FADE[0]), 0); assert.equal(meridianFade(80), 1); assert.equal(meridianFade(-80), 1);
  assert.equal(headingFrame({ up, body: { axis: up } }, fwd, side), null);
  // (the markers ride the rung through the nose, 2026-12-28: level, then rolled a quarter turn)
  const [L, R] = pitchMarkers([160, 90], [1, 0], '-8');
  assert.equal(L.y, R.y); assert.equal(L.u[0], -1); assert.equal(R.u[0], 1);
  assert.equal(160 - (L.x + L.w), R.x - 160); // (the same gap each side of the reticle)
  assert.ok(R.x - 160 > 50, 'clear of the rungs and their numbers');
  const [U, D] = pitchMarkers([160, 90], [0, 1], '+12');
  assert.equal(U.tip[0], 160); assert.equal(D.tip[0], 160); assert.ok(U.y + 9 < 90 - 50 && D.y > 90 + 50, 'above and below the nose when rolled');
  const src = (await import('node:fs')).readFileSync(new URL('../src/flight/hud.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /`PITCH \$\{s\}`/); // (the single PITCH box is gone)
});

test('every roaming kind of Mavis fauna rides the wind, swayed by its turbulence, at gust speeds', async () => {
  // (added 2026-12-28: the owner, "the fauna should move with the wind as well"; src/flight/fauna.js ROAM, SWAY, swayOf, groupAt)
  const { ROAM, SWAY, swayOf, groupAt } = await import('../src/flight/fauna.js');
  for (const k of Object.keys(ROAM)) assert.ok(ROAM[k].wind, `${k} rides the wind`);
  assert.equal(swayOf(0, 0, { east: [1, 0, 0], north: [0, 1, 0] }, () => 0.5), null); // (still air: no sway)
  let r = 0; const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  const S = swayOf(1, 1, { east: [1, 0, 0], north: [0, 1, 0] }, rnd);
  assert.ok(S.a <= SWAY.km + SWAY.stormKm + 1e-12);
  const body = { R: 1000 }, g = { roam: { P0: [0, 0, 1000], v: [0, 0, 0], t0: 0, alt0: 0, bob: null, sway: S } };
  let most = 0;
  for (let t = 0; t < 300; t += 0.5) { const a = groupAt(body, g, t).n, b = groupAt(body, g, t + 0.5).n; most = Math.max(most, Math.hypot(a[0] - b[0], a[1] - b[1]) * 1000 / 0.5 * 1000); }
  assert.ok(most > 1 && most < 10, `gusts move it at most ${most.toFixed(1)} m/s`);
});

test('the ladder latitudes start past the rungs and fade in', async () => {
  // (added 2026-12-28 with the ladder's latitudes, src/flight/hud.js)
  const { LATITUDE_FROM, LATITUDE_IN, latitudeFade } = await import('../src/flight/hud.js');
  assert.ok(LATITUDE_FROM > 0.16 + 0.05, 'a gap past the rung ends (0.16 rad)');
  assert.equal(latitudeFade(0.16), 0); assert.equal(latitudeFade(LATITUDE_FROM), 0);
  assert.equal(latitudeFade(LATITUDE_FROM + LATITUDE_IN), 1);
});
