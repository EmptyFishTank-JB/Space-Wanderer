// The reworked hover racer (the tile; assets/models/RACER_HANDOVER.md): the level on the dash follows gravity's up alone (the dice follow the felt pull), the canopy has its end states
// (open and parked at 0, shut before the lift-off, the rules holding all along), and the racer's marked colors and boarding are there. Small values are compared, never whole meshes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { COCKPIT, cockpitMesh } from '../src/vehicles/cockpit.js';
import { newMotion, stepMotion } from '../src/vehicles/motion.js';
import { boardingOf, boardValues, boardPre, boardRules } from '../src/vehicles/boarding.js';

const RACER = 'hover-racer';

test('the level follows gravity alone, the dice the felt pull: a sideways acceleration with gravity straight up leaves the level near upright while the dice lean', () => {
  const C = COCKPIT, level = C.swings.find((s) => s.name === 'sight_level');
  assert.ok(level && level.follows === 'gravity' && level.max === 22);
  const dice = C.swings.filter((s) => s.follows !== 'gravity');
  const S = newMotion(C);
  let o;
  // 1 g sideways at Mars gravity (3.7): the felt pull leans about 15 degrees; gravity's up stays straight up
  for (let i = 0; i < 240; i++) o = stepMotion(S, C, 1 / 60, { thr: 0, boosting: false, cabin: { up: [0, 0, 1], acc: [0, 3.7, 0], g: 3.7 } });
  assert.ok(o.swings.sight_level.ang < 2, `the level stays up: ${o.swings.sight_level.ang.toFixed(2)} degrees`);
  for (const d of dice) assert.ok(o.swings[d.name].ang > 10, `${d.name} leans with the push: ${o.swings[d.name].ang.toFixed(1)} degrees`);
  // banked: gravity's up leaned 17.6 degrees in the cabin, no acceleration: the level follows it (and stays within its 22 degrees)
  const t = 17.6 * Math.PI / 180, S2 = newMotion(C);
  for (let i = 0; i < 240; i++) o = stepMotion(S2, C, 1 / 60, { thr: 0, boosting: false, cabin: { up: [0, Math.sin(t), Math.cos(t)], acc: [0, 0, 0], g: 3.7 } });
  assert.ok(Math.abs(o.swings.sight_level.ang - 17.6) < 1, `${o.swings.sight_level.ang.toFixed(2)}`);
});

test('the canopy: open and parked at 0, shut (as modeled) before the lift-off, its parts move together, and the sequence keeps its rule', () => {
  const B = boardingOf(RACER);
  assert.ok(B && B.moves.map((m) => m.name).join() === 'canopy_lift,canopy_tip');
  const v0 = boardValues(RACER, 0), pre = boardPre(B), v1 = boardValues(RACER, pre);
  assert.ok(v0.canopy_lift === 1 && v0.canopy_tip === 1, 'parked: lifted and tipped back');
  assert.ok(v1.canopy_lift === 0 && v1.canopy_tip === 0, 'at the end of the closing: shut');
  const v3 = boardValues(RACER, 3.0); assert.ok(v3.canopy_lift === 0 && v3.canopy_tip === 0 && pre === 4, 'it is shut by 3 s, before the lift-off (the launch waits at 4 s, the engines running)');
  for (let u = 0; u <= B.seconds; u += 0.02) assert.deepEqual(boardRules(boardValues(RACER, u)), [], `u=${u.toFixed(2)}`);
  // the tip comes down first, then the lift
  const mid = boardValues(RACER, 2.0), late = boardValues(RACER, 2.7);
  assert.ok(mid.canopy_tip < 1 && mid.canopy_lift === 1 && late.canopy_tip === 0 && late.canopy_lift < 1 && late.canopy_lift > 0);
  // the canopy's inside parts are in the moving groups of the cockpit, and the pane left out when seated
  assert.deepEqual(B.moves[0].cockpit, ['canopy_inside', 'canopy_pad', 'canopy_rams', 'screen_4']);
  assert.ok(COCKPIT.hideWhenSeated.includes('sight_glass'));
});

test('the racer\'s player colors: paint on the orange and the stitch, light on the accent light', () => {
  const small = (m) => m.map((p) => p.c.join()).join('|');
  assert.notEqual(small(cockpitMesh(0, { tint: [235, 70, 90] })), small(cockpitMesh(0)));
  assert.equal(small(cockpitMesh(0, { tint: null })), small(cockpitMesh(0)), 'nobody has picked: as modeled');
});
