// The Trailglass Beetle's import (tools/beetle-import.mjs -> src/vehicles/data/trailglass-beetle.js): the packed module is the one the exports make, the levels are what the
// card draws (the near one pruned of its sub-pixel greebles, the exports' own light ones whole), the groups of moving parts fit the card's 24, the lamps are wired to the layout's
// switches, and the cabin's floor grid reaches the seat and both side doors.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build, KEEP_AREA } from '../tools/beetle-import.mjs';
import { MANIFEST } from '../src/vehicles/data/trailglass-beetle.js';
import { loadBeetle, beetleModel, beetlePolys, groupOf, BEETLE } from '../src/vehicles/trailglass.js';
import { SWITCHES } from '../src/vehicles/beetle-switches.js';
import { GROUPS } from '../src/flight/gpu-models.js';

const assets = 'assets/vehicles/trailglass-beetle';
test('the packed module is the one the exports make', { skip: !fs.existsSync(`${assets}/geometry.json`) }, () => {
  const now = fs.readFileSync('src/vehicles/data/trailglass-beetle.js', 'utf8');
  assert.equal(build().text === now, true, 'run: node tools/beetle-import.mjs');
});
test('four levels: the near outside, the cabin, and the exports\' own two light ones', async () => {
  const names = MANIFEST.levels.map((l) => l.name);
  assert.deepEqual(names, ['near', 'inside', 'lod1', 'lod2']);
  const by = Object.fromEntries(MANIFEST.levels.map((l) => [l.name, l]));
  // (the owner's decision: the card draws every face of the export, no thinning: near 59k faces before, 227k now; inside 40k before, 150k now: docs/vehicles/beetle/trim-fix/)
  assert.ok(by.near.nface > 40000 && by.near.nface < 260000, `near ${by.near.nface}`);
  // (the inside's ceiling raised from 60000 to 160000 for the same reason)
  assert.ok(by.inside.nface > 25000 && by.inside.nface < 160000, `inside ${by.inside.nface}`);
  assert.ok(by.lod1.nface < by.near.nface && by.lod2.nface < by.lod1.nface);
  assert.ok(KEEP_AREA.outside > 0 && KEEP_AREA.inside > 0);
});
test('its moving parts fit the card\'s groups, each part in the group its name says', async () => {
  const model = await loadBeetle();
  assert.ok(model);
  for (const lvl of ['near', 'inside', 'lod1']) {
    const polys = beetlePolys({ level: lvl, groups: lvl === 'inside' ? ['inside', 'frit'] : undefined });
    const groups = new Set(polys.map((p) => p.grp).filter(Boolean));
    assert.ok(groups.size <= GROUPS, `${lvl}: ${groups.size} groups`);
  }
  assert.equal(groupOf('door_port_glass'), 'bt:door_port');
  assert.equal(groupOf('steps_stbd_lowest'), 'bt:steps_stbd');
  assert.equal(groupOf('wheel_mid_stbd'), 'bt:s_mid_stbd');
  assert.equal(groupOf('spring_rear_port'), 'bt:s_rear_port');
  assert.equal(groupOf('frame'), null);
  assert.equal(groupOf('thruster_front_port'), null, 'a thruster is not a wheel station');
});
test('the lamps answer to the layout\'s switches; the glass is apart; the sheets are two-sided', async () => {
  await loadBeetle();
  const lamp = (name) => MANIFEST.materials.find((m) => m.name === name);
  assert.equal(lamp('HeadlampLed').kind, 'lamp');
  assert.equal(SWITCHES[lamp('HeadlampLed').sw[0]], 'headlights');
  assert.equal(SWITCHES[lamp('TailRed').sw[0]], 'brake_lights', 'the brakes drive the tail lamps full');
  assert.equal(SWITCHES[lamp('TailRed').sw[1]], 'headlights', 'the headlights, low');
  assert.equal(SWITCHES[lamp('PressureGreen').sw[0]], 'cabin_green');
  assert.equal(SWITCHES[lamp('PressureRed').sw[0]], 'cabin_red');
  assert.equal(lamp('CabGlass').kind, 'glass');
  const solid = beetlePolys({ level: 'near' }), glass = beetlePolys({ level: 'near', glass: true });
  assert.ok(glass.length > 100 && glass.every((p) => p.kind === 'glass'));
  assert.ok(solid.every((p) => p.kind !== 'glass'));
  assert.ok(solid.some((p) => p.two && p.noCull), 'sheets are drawn from both sides');
  assert.ok(!solid.some((p) => p.part === 'glass_readouts'), 'the readouts\' picture is never drawn');
});
test('the model\'s own size and eye are the handover\'s', async () => {
  const m = await loadBeetle(), b = m.manifest.bounds;
  assert.ok(Math.abs((b[1][0] - b[0][0]) - BEETLE.length) < 0.01, 'its 8.31 m');
  assert.ok(Math.abs((b[1][1] - b[0][1]) - BEETLE.width) < 0.01, 'its 4.05 m');
  assert.deepEqual(m.layout.points.driver_eye, BEETLE.eye);
  assert.equal(m.layout.suspension.wheel_radius, BEETLE.wheelRadius);
  assert.equal(m.layout.suspension.lowered_by, BEETLE.kneel);
  assert.equal(b[0][2], 0, 'the ground at z 0');
});
test('the cabin\'s floor reaches the seat, the aisle and both side doors', async () => {
  const { cabFree, doorZone, nearSeat, SEAT } = await import('../src/flight/roverwalk.js');
  await loadBeetle();
  assert.ok(cabFree(1.0, 0), 'the aisle');
  assert.ok(cabFree(SEAT.stand[0], SEAT.stand[1]), 'beside the driver\'s seat');
  assert.ok(nearSeat(SEAT.stand[0], SEAT.stand[1]));
  for (const side of [-1, 1]) { assert.ok(cabFree(0.62, side * 1.1), 'the door\'s step well'); assert.equal(doorZone(0.62, side * 1.1), side < 0 ? 'port' : 'stbd'); }
  assert.ok(!cabFree(0.62, 1.4), 'not through the wall');
  assert.ok(!cabFree(3.2, 0), 'not through the dash');
  // a path from the aisle to the seat and the doors over the grid
  const seen = new Set(), q = [[10, 0]], key = (i, j) => `${i},${j}`;
  seen.add(key(10, 0));
  while (q.length) { const [i, j] = q.pop(); for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]]) { if (seen.has(key(a, b)) || !cabFree(a * 0.05 - 0.6, b * 0.05)) continue; seen.add(key(a, b)); q.push([a, b]); } }
  for (const [x, y] of [[SEAT.stand[0], SEAT.stand[1]], [0.62, -1.15], [0.62, 1.15]]) assert.ok(seen.has(key(Math.round((x + 0.6) / 0.05), Math.round(y / 0.05))) || seen.has(key(Math.floor((x + 0.6) / 0.05), Math.floor(y / 0.05))), `reachable ${x},${y}`);
});
