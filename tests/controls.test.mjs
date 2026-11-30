// The controller's bindings: a press, a combo (a modifier held, then a
// button), a modifier that still does its own thing when let go alone, a
// binding taken from another function swapping with it, the sticks with
// their inversion and invert Y, and all of it kept between visits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pad, BTN } from '../src/ui/gamepad.js';
import { tap, held, axis, controls, loadControls, setBinding, setAxis, resetControls, clearControl, bindLabel, ACTIONS, AXES } from '../src/ui/controls.js';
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
  frame([BTN.RIGHT]);
  assert.ok(tap('ship.pipWep'), 'D-right alone: power to weapons');
  frame([]);
  frame([BTN.Y]); frame([BTN.Y, BTN.DOWN]);
  assert.ok(tap('ship.sconly'), 'Y+D-down: supercruise only');
  assert.ok(!tap('ship.pipReset'), 'and not D-down alone');
  frame([BTN.Y]); frame([]);
  assert.ok(!tap('ship.sc'), 'Y let go after a combo: not its own press');
});

test('a modifier alone does its own thing when it is let go', () => {
  fresh();
  frame([BTN.A]);
  assert.ok(!tap('ship.ahead'), 'not yet: it might be the start of a combo');
  frame([]);
  assert.ok(tap('ship.ahead'), 'A alone: target ahead');
  frame([BTN.Y]); frame([]);
  assert.ok(tap('ship.sc'), 'Y alone: the jump or supercruise');
});

test('of two combos on one button, the more specific one acts', () => {
  fresh();
  setBinding('ship.orbits', { mods: [BTN.B, BTN.RS], b: BTN.RIGHT });
  frame([BTN.B]); frame([BTN.B, BTN.RS]); frame([BTN.B, BTN.RS, BTN.RIGHT]);
  assert.ok(tap('ship.orbits'), 'B+RS+D-right');
  assert.ok(!tap('ship.view'), 'not B+D-right as well');
  assert.ok(!tap('ship.pipWep'), 'nor D-right');
  assert.equal(bindLabel(controls.bind['ship.orbits']), 'B+RS+D-RIGHT');
  loadControls(new MemoryStorage());
});

test('held functions, and the sticks with their inversion and invert Y', () => {
  fresh();
  frame([BTN.RT], [0, 0, 0.5, -1]);
  assert.ok(held('ship.fire'), 'RT fires');
  assert.equal(axis('ship.pitch'), -1, 'the right stick pitches');
  assert.equal(axis('ship.yaw'), pad.rx, 'and yaws');
  controls.invertY = true;
  assert.equal(axis('ship.pitch'), 1, 'invert Y flips the pitch');
  assert.equal(axis('ship.yaw'), pad.rx, 'and not the yaw');
  controls.inv['ship.yaw'] = true;
  assert.equal(axis('ship.yaw'), -pad.rx);
  frame([], [0, -1, 0, 0]);
  assert.equal(axis('ship.altVert'), 1, 'the switched left stick thrusts up when pushed up (inverted by default)');
  loadControls(new MemoryStorage());
});

test('rebinding: taken from another function, the two swap; cleared; and it is all kept', () => {
  const st = new MemoryStorage();
  loadControls(st);
  setBinding('ship.sc', { mods: [], b: BTN.A });
  assert.deepEqual(controls.bind['ship.sc'], { mods: [], b: BTN.A });
  assert.deepEqual(controls.bind['ship.ahead'], { mods: [], b: BTN.Y }, 'target ahead took the old button');
  setBinding('ship.gear', { mods: [BTN.RB], b: BTN.A });
  clearControl('ship.help');
  assert.equal(controls.bind['ship.help'], null);
  assert.equal(bindLabel(controls.bind['ship.help']), '-');
  clearControl('ship.roll');
  assert.equal(controls.axes['ship.roll'], 'NONE');
  setAxis('ship.pitch', 'LY');
  assert.equal(controls.axes['ship.ahead'], 'RY', 'the throttle took pitch\'s old stick');
  loadControls(st);
  assert.deepEqual(controls.bind['ship.gear'], { mods: [BTN.RB], b: BTN.A });
  assert.equal(controls.bind['ship.help'], null, 'a cleared one stays clear');
  assert.equal(controls.axes['ship.pitch'], 'LY');
  resetControls();
  assert.deepEqual(controls.bind['ship.sc'], { mods: [], b: BTN.Y });
  assert.equal(controls.axes['ship.pitch'], 'RY');
  loadControls(new MemoryStorage());
});

test('bindings saved under the old layout are set aside, all but invert Y', () => {
  const st = new MemoryStorage();
  st.setItem('terrarium.controls', JSON.stringify({ v: 1, bind: { 'ship.sc': { b: BTN.X } }, invertY: true }));
  loadControls(st);
  assert.deepEqual(controls.bind['ship.sc'], { mods: [], b: BTN.Y });
  assert.equal(controls.invertY, true);
  loadControls(new MemoryStorage());
});

test('a modifier pressed as the last button of a combo (LS+A) does not do its own thing too; alone, it still does', () => {
  fresh();
  frame([BTN.LS]); frame([BTN.LS, BTN.A]);
  assert.ok(tap('ship.heatsink'), 'LS+A: heat sink');
  frame([BTN.LS]);
  assert.ok(!tap('ship.ahead'), 'A let go: not target ahead as well');
  frame([]);
  assert.ok(!tap('ship.alt'), 'LS let go after the combo: not its own press');
  frame([BTN.A]); frame([]);
  assert.ok(tap('ship.ahead'), 'A alone: target ahead');
  // a hold on another button doesn't count: RB held (the throttle), A tapped, A still targets ahead
  frame([BTN.RB]); frame([BTN.RB, BTN.A]); frame([BTN.RB]);
  assert.ok(tap('ship.ahead'), 'A with the throttle held: target ahead');
});

test('LB+RB cuts the throttle and then neither bumper throttles on its own until both are let go', () => {
  fresh();
  frame([BTN.LB]);
  assert.ok(held('ship.thrDown'), 'LB alone throttles down');
  frame([BTN.LB, BTN.RB]);
  assert.ok(tap('ship.stop'), 'LB+RB: the throttle cut');
  assert.ok(!held('ship.thrDown') && !held('ship.thrUp'), 'and neither bumper throttles while both are down');
  frame([BTN.RB]);
  assert.ok(!held('ship.thrUp'), 'RB still down after LB is let go: still claimed by the combo');
  frame([]);
  frame([BTN.RB]);
  assert.ok(held('ship.thrUp'), 'pressed afresh, RB throttles up again');
  loadControls(new MemoryStorage());
});
