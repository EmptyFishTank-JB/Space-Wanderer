// The controller's bindings: a press, a combo (a modifier held, then a
// button), a modifier that still does its own thing when let go alone, a
// binding taken from another function swapping with it, the sticks with
// their inversion and invert Y, and all of it kept between visits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pad, BTN } from '../src/ui/gamepad.js';
import { tap, held, axis, controls, loadControls, setBinding, setAxis, resetControls, bindLabel, ACTIONS, AXES } from '../src/ui/controls.js';
import { MemoryStorage } from '../src/persist/snapshot.js';

// a controller to poll: buttons down by index, sticks as given
const gp = { connected: true, id: 'test pad', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) };
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [gp] }, configurable: true });
const frame = (down = [], axes = [0, 0, 0, 0]) => { gp.buttons.forEach((b, i) => { b.pressed = down.includes(i); b.value = b.pressed ? 1 : 0; }); gp.axes = axes; pad.poll(); };
const fresh = () => { loadControls(new MemoryStorage()); frame([]); frame([]); };

test('every function has a default, and no two in a place share one', () => {
  fresh();
  const seen = new Map();
  for (const a of ACTIONS) {
    const k = `${a.place}:${bindLabel(controls.bind[a.id])}`;
    assert.ok(!seen.has(k), `${a.id} and ${seen.get(k)} are both on ${k}`);
    seen.set(k, a.id);
  }
  for (const a of AXES) assert.ok(controls.axes[a.id], a.id);
});

test('a press, and a combo: the modifier held, then the button', () => {
  fresh();
  frame([BTN.X]);
  assert.ok(tap('ship.sc'), 'X is supercruise');
  assert.ok(!tap('ship.stop'), 'not the LB+X combo');
  frame([]);
  frame([BTN.LB]); frame([BTN.LB, BTN.X]);
  assert.ok(tap('ship.stop'), 'LB+X cuts the throttle');
  assert.ok(!tap('ship.sc'), 'and is not supercruise');
  frame([BTN.LB]); frame([]);
  assert.ok(!tap('ship.threat'), 'LB let go after a combo: not its own press');
});

test('a modifier alone does its own thing when it is let go', () => {
  fresh();
  frame([BTN.LB]);
  assert.ok(!tap('ship.threat'), 'not yet: it might be the start of a combo');
  frame([]);
  assert.ok(tap('ship.threat'), 'LB alone: the nearest threat');
});

test('held functions, and the sticks with their inversion and invert Y', () => {
  fresh();
  frame([BTN.A], [0, -1, 0.5, 0]);
  assert.ok(held('ship.fire'));
  assert.equal(axis('ship.pitch'), -1);
  assert.equal(axis('ship.yaw'), pad.rx);
  controls.invertY = true;
  assert.equal(axis('ship.pitch'), 1, 'invert Y flips the pitch');
  assert.equal(axis('ship.yaw'), pad.rx, 'and not the yaw');
  controls.inv['ship.yaw'] = true;
  assert.equal(axis('ship.yaw'), -pad.rx);
});

test('rebinding: taken from another function, the two swap; and it is all kept', () => {
  const st = new MemoryStorage();
  loadControls(st);
  setBinding('ship.sc', { b: BTN.Y });
  assert.deepEqual(controls.bind['ship.sc'], { b: BTN.Y });
  assert.deepEqual(controls.bind['ship.ahead'], { b: BTN.X }, 'target ahead took supercruise\'s old button');
  setBinding('ship.gear', { mod: BTN.RB, b: BTN.A });
  setAxis('ship.pitch', 'RY');
  assert.equal(controls.axes['ship.vert'], 'LY', 'the vertical thrust took pitch\'s old stick');
  controls.invertY = true;
  loadControls(st);
  assert.deepEqual(controls.bind['ship.gear'], { mod: BTN.RB, b: BTN.A });
  assert.equal(controls.axes['ship.pitch'], 'RY');
  assert.equal(controls.invertY, false, 'invert Y was never saved');
  resetControls();
  assert.deepEqual(controls.bind['ship.sc'], { b: BTN.X });
  assert.equal(controls.axes['ship.pitch'], 'LY');
  loadControls(new MemoryStorage());
});
