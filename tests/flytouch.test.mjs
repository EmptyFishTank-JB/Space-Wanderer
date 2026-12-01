// The touch screen's flying controls: the stick's reach, and a button for each thing a pilot needs in a hurry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stickValue, FLY_BUTTONS, flyTouch } from '../src/ui/flytouch.js';

test('a stick held to its round, -1..1 each way', () => {
  assert.deepEqual(stickValue(25, 0), [0.5, 0]);
  const [x, y] = stickValue(200, 200);
  assert.ok(Math.abs(Math.hypot(x, y) - 1) < 1e-9, 'past its reach, at its rim');
});

test('the buttons: fire, boost, targeting, the drive, docking, the gear, the hardpoints, the panels and the maps', () => {
  const cmds = FLY_BUTTONS.map((b) => b[1]);
  for (const c of ['fire', 'boost', 'ahead', 'jump', 'sconly', 'dock', 'gear', 'hardpoints', 'nav', 'galaxy', 'sysmap', 'view', 'stop', 'pause']) assert.ok(cmds.includes(c), c);
  assert.deepEqual(flyTouch(() => {}).fly, { thr: 0, roll: 0, aim: [0, 0], fire: false }, 'without a page, still at rest');
});
