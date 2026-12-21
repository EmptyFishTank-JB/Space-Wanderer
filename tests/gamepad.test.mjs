// The controller's input (src/ui/gamepad.js, and what controls.js does with it): the radial deadzone, the square gate
// for the ship's pitch and yaw, STICK RESPONSE, the active pad among several, a layout that isn't the standard one, the
// freed buttons and night vision on RS+D-RIGHT, and the saved bindings that move with them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pad, BTN, stick, shape, trig, STICK, TRIG, RESPONSE, SWITCH_HOLD, LAYOUT_NOTICE } from '../src/ui/gamepad.js';
import { controls, loadControls, saveControls, axis, tap, held, ACTIONS, movedClash, stepResponse, toggleTrust, layoutText, buttonStyle } from '../src/ui/controls.js';
import { MemoryStorage } from '../src/persist/snapshot.js';

// a set of pads to poll, by Gamepad.index; each frame is a poll at a time given
const pads = [];
Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => pads }, configurable: true });
const mk = (index, o = {}) => ({ index, connected: true, id: o.id || `pad ${index}`, mapping: o.mapping ?? 'standard', axes: o.axes || [0, 0, 0, 0], buttons: Array.from({ length: o.buttons ?? 17 }, () => ({ pressed: false, value: 0 })) });
const press = (gp, down = [], axes) => { gp.buttons.forEach((b, i) => { b.pressed = down.includes(i); b.value = b.pressed ? 1 : 0; }); if (axes) gp.axes = axes; };
let T = 10000;
const poll = (dt = 16) => { T += dt; pad.poll(T); };
const reset = () => { pads.length = 0; poll(); poll(); controls.response = 'linear'; loadControls(new MemoryStorage()); pad.trust = controls.padTrust; pad.noticed = new Set(); pad.notice = null; T += 10000; };
const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test('radial deadzone: the magnitude loses the deadzone and is remapped to 0..1, the direction kept', () => {
  assert.deepEqual(stick(0.15, 0), [0, 0]);
  assert.deepEqual(stick(0.1, 0.1), [0, 0], 'inside the circle, though neither axis is');
  const c = Math.SQRT1_2, [x, y] = stick(0.3 * c, 0.3 * c), m = Math.hypot(x, y);
  close(m, (0.3 - STICK.inner) / (1 - STICK.inner - STICK.outer));
  close(Math.atan2(y, x), Math.PI / 4);
  assert.deepEqual(stick(1 - STICK.outer, 0), [1, 0], 'full travel from the outer edge on');
  assert.deepEqual(stick(0, -1), [0, -1]);
  const [dx, dy] = stick(1, 1);
  close(dx, c); close(dy, c); // a round gate pad's corner: magnitude 1, so 0.707 on each axis
  // a diagonal and a straight push of the same travel give the same magnitude (the old per-axis deadzone didn't)
  for (const t of [0.2, 0.35, 0.6, 0.9]) close(Math.hypot(...stick(t * c, t * c)), Math.hypot(...stick(t, 0)));
  assert.deepEqual(stick(NaN, undefined), [0, 0]);
});

test('triggers: their own deadzone, and as buttons they press at 0.5 and hold down to 0.4', () => {
  assert.equal(trig(0.05), 0); close(trig(1), 1); close(trig(0.5), (0.5 - TRIG.inner) / (1 - TRIG.inner - TRIG.outer));
  reset();
  const gp = mk(0); pads.push(gp); poll();
  const level = (v) => { gp.buttons[BTN.RT].value = v; gp.buttons[BTN.RT].pressed = false; poll(); return pad.held.has(BTN.RT); };
  assert.equal(level(0.3), false); assert.equal(level(0.6), true, 'past 0.5 it presses');
  assert.equal(level(0.46), true, 'a wobble just under stays held'); assert.equal(level(0.2), false, 'below 0.4 it lets go');
  assert.equal(level(0.46), false, 'and needs 0.5 again');
});

test('the square gate: a corner push reaches 1 on both axes, a straight push is unchanged', () => {
  assert.deepEqual(shape(Math.SQRT1_2, Math.SQRT1_2, { gate: true }).map((v) => +v.toFixed(9)), [1, 1]);
  assert.deepEqual(shape(1, 0, { gate: true }), [1, 0]);
  assert.deepEqual(shape(0, -0.5, { gate: true }), [0, -0.5]);
  const [x, y] = shape(0.3, 0.3, { gate: true }); close(x, y); assert.ok(x > 0.3, 'scaled out along the diagonal');
  // without the gate nothing changes
  assert.deepEqual(shape(0.5, 0.2), [0.5, 0.2]);
  reset(); loadControls(new MemoryStorage());
  const gp = mk(0); pads.push(gp); poll();
  press(gp, [], [0.9, 0.9, 0.9, -0.9]); poll(); // (the sticks' corners: a round pad's rim at 45 degrees is 0.707, a square one reaches 0.9 each)
  close(axis('ship.yaw'), 1); close(axis('ship.pitch'), controls.inv['ship.pitch'] ? 1 : -1, 1e-9);
  close(axis('ship.roll'), pad.lx, 1e-9, 'roll is not gated');
  assert.ok(Math.abs(axis('ship.roll')) < 1, 'the left stick keeps its round gate: roll isn\'t stretched');
  assert.ok(Math.abs(axis('rover.steer')) < 0.75, 'rover steering stays radial (0.707 at a corner)');
});

test('STICK RESPONSE: LINEAR as it is, FINE puts the travel to the power 1.6, the direction kept', () => {
  assert.equal(RESPONSE.linear, 1); assert.equal(RESPONSE.fine, 1.6);
  const [x, y] = shape(0.3, 0.4, { curve: 1.6 }), m = 0.5 ** 1.6;
  close(Math.hypot(x, y), m); close(x / y, 0.75);
  assert.deepEqual(shape(1, 0, { curve: 1.6 }), [1, 0], 'full is still full');
  reset();
  const gp = mk(0); pads.push(gp); poll();
  press(gp, [], [0.58, 0, 0, 0]); poll();
  const lin = axis('ship.roll'); assert.equal(controls.response, 'linear');
  assert.equal(stepResponse(1), 'fine'); poll();
  close(axis('ship.roll'), lin ** 1.6, 1e-9);
  assert.equal(stepResponse(1), 'linear', 'and round again');
  stepResponse(1); const st = new MemoryStorage(); controls.storage = st; saveControls(); controls.response = 'linear'; loadControls(st);
  assert.equal(controls.response, 'fine', 'kept with the controls');
  assert.equal(controls.response === 'fine' && loadControls(new MemoryStorage()).response, 'linear', 'linear by default');
});

test('the active pad is kept by index; another takes over on its own use, only once the first is idle, and not back and forth', () => {
  reset();
  const a = mk(0), b = mk(1); pads.push(a, b); poll();
  assert.equal(pad.index, 0, 'the first one, with nothing touched'); assert.equal(pad.count, 2);
  // a resting drift on the second doesn't take over (inside the deadzone)
  press(b, [], [0.2, 0.1, 0, 0]); poll(); assert.equal(pad.index, 0);
  // the active pad was used just now: a press on the other doesn't steal
  press(a, [BTN.A]); poll(); press(a, []); press(b, [BTN.B]); poll();
  assert.equal(pad.index, 0, 'a pad in use isn\'t taken from'); press(b, []); poll();
  // idle past the hold: the other pad's press switches to it, held and pressed cleared, the press that woke it not counted
  T += SWITCH_HOLD + 100; press(b, [BTN.B]); poll();
  assert.equal(pad.index, 1); assert.ok(pad.justConnected, 'prompts relabel'); assert.equal(pad.pressed.size, 0, 'the waking press isn\'t a press'); assert.equal(pad.held.size, 0);
  poll(); press(b, []); poll(); // (let go: the neutral latch is off)
  press(b, [BTN.X]); poll(); assert.ok(pad.pressed.has(BTN.X), 'then it plays');
  // both touched together right after: the first one stays
  press(b, []); poll(); press(a, [BTN.A]); poll(); assert.equal(pad.index, 1, 'no flip-flop: the other was only just used');
  press(a, []); poll();
  T += SWITCH_HOLD + 100; press(a, [BTN.A]); poll(); assert.equal(pad.index, 0, 'later, it does switch');
  // a stick pushed hard counts as use too
  press(a, []); poll(); T += SWITCH_HOLD + 100; press(b, [], [0, 0, 0.9, 0]); poll(); assert.equal(pad.index, 1);
});

test('the pad in use unplugged: the other takes over, with nothing carried; plugged back in, it\'s a new connect', () => {
  reset();
  const a = mk(0, { id: 'one' }), b = mk(1, { id: 'two' }); pads.push(a, b); poll();
  assert.equal(pad.index, 0); press(a, [BTN.A]); poll(); assert.ok(pad.held.has(BTN.A));
  pads[0] = null; poll(); // unplugged
  assert.equal(pad.index, 1); assert.equal(pad.id, 'two'); assert.equal(pad.held.size, 0); assert.ok(pad.connected);
  pads[1] = null; poll(); assert.equal(pad.connected, false); assert.equal(pad.index, -1); assert.equal(pad.lx, 0);
  // reconnect with a button held: it's a new connect, and the held button doesn't press until let go
  pad.justConnected = false;
  const a2 = mk(0, { id: 'one' }); press(a2, [BTN.START]); pads[0] = a2; poll();
  assert.ok(pad.justConnected); assert.ok(pad.connected); assert.equal(pad.pressed.size, 0, 'no ghost press'); assert.equal(pad.held.size, 0);
  poll(); assert.equal(pad.pressed.size, 0, 'still held: still nothing');
  press(a2, []); poll(); poll(); press(a2, [BTN.START]); poll(); assert.ok(pad.pressed.has(BTN.START), 'let go, then pressed: it counts');
  // the active pad lost and back (same index, new object): a fresh state
  pads[0] = null; poll(); pads[0] = mk(0, { id: 'one' }); poll(); assert.equal(pad.index, 0); assert.ok(pad.connected);
});

test('a layout that isn\'t the standard one: a notice once, no standard pad stolen from, USE ANYWAY lets it play beside one', () => {
  reset();
  const odd = mk(0, { id: 'Wheel (Vendor: 1234)', mapping: '', axes: [0, 0, 0, 0, -1, -1], buttons: 12 });
  pads.push(odd); poll();
  assert.equal(pad.connected, true); assert.equal(pad.standard, false); assert.equal(pad.mapping, '');
  assert.equal(pad.notice, LAYOUT_NOTICE); assert.match(LAYOUT_NOTICE, /NOT RECOGNIZED/);
  pad.notice = null; poll(); assert.equal(pad.notice, null, 'once');
  assert.equal(layoutText(), 'NOT RECOGNIZED'); assert.equal(buttonStyle(), 'generic', 'its buttons named by position, not as an Xbox\'s');
  // raw input still plays and can be bound: button 0 presses, an axis resting at -1 reads nothing
  press(odd, [0]); poll(); poll(); assert.ok(pad.held.has(0), 'a raw button');
  press(odd, [], [0, 0, 0.98, 0, -1, -1]); poll(); close(pad.rx, 1); assert.equal(pad.ly, 0, 'a resting stick reads 0');
  // a pad whose axes rest at an extreme: that one's ignored
  const trig2 = mk(2, { mapping: '', axes: [-1, 0, 0, 0] }); pads.length = 0; pads.push(trig2); poll(); poll();
  assert.equal(pad.lx, 0, 'an axis resting beyond +-0.5 is a trigger, not a stick');
  // a pad with fewer than four axes: no crash, no stick
  const few = mk(3, { mapping: '', axes: [0.9, 0.9] }); pads.length = 0; pads.push(few); poll(); poll(); assert.equal(pad.rx + pad.ry + pad.lx + pad.ly, 0);
  // beside a standard pad it never takes over, whatever it does
  pads.length = 0; const std = mk(0), odd2 = mk(1, { id: 'odd2', mapping: '' }); pads.push(std, odd2); poll();
  assert.equal(pad.index, 0); T += SWITCH_HOLD + 100; press(odd2, [BTN.A]); poll(); assert.equal(pad.index, 0, 'a non-standard pad can\'t steal');
  // ...unless the player said to use it anyway
  assert.equal(toggleTrust('odd2'), true); assert.equal(pad.trust.odd2, true);
  press(odd2, []); poll(); T += SWITCH_HOLD + 100; press(odd2, [BTN.A]); poll(); assert.equal(pad.index, 1, 'USE ANYWAY: it can');
  assert.equal(layoutText(), 'NOT RECOGNIZED: USING ANYWAY');
  // kept with the controls, per pad id
  const st = new MemoryStorage(); controls.storage = st; saveControls(); loadControls(st);
  assert.equal(controls.padTrust.odd2, true); assert.equal(toggleTrust('odd2'), false);
  // the standard pad leaving: the odd one alone is the one in use
  pads[0] = null; poll(); assert.equal(pad.index, 1);
  // a standard pad plugged in after: the odd one, untrusted, gives way to it
  controls.padTrust = {}; pad.trust = controls.padTrust; pads[0] = mk(0); poll(); assert.equal(pad.index, 0);
  // and a pad that says nothing of its layout (not a browser's) counts as standard, so the other tests' fakes play
  assert.equal(pad.standard, true);
});

test('night vision is on RS + D-RIGHT in the ship and the Beetle; the freed buttons are unbound', () => {
  reset();
  const gp = mk(0); pads.push(gp); poll();
  for (const id of ['ship.nv', 'rover.nv']) assert.deepEqual(controls.bind[id], { mods: [BTN.RS], b: BTN.RIGHT }, id);
  press(gp, [BTN.RS]); poll(); press(gp, [BTN.RS, BTN.RIGHT]); poll();
  assert.ok(tap('ship.nv') && tap('rover.nv'), 'RS then D-RIGHT');
  assert.ok(!tap('ship.pipWep') && !tap('rover.pipWep'), 'not D-RIGHT\'s own');
  press(gp, [BTN.RS]); poll(); press(gp, []); poll();
  for (const id of ['rover.fire', 'rover.fire2', 'rover.turret', 'rover.groupNext', 'rover.groupPrev', 'rover.hudMode', 'rover.pipWep', 'ship.wingNav']) assert.equal(controls.bind[id], null, `${id} is free`);
  // RB and LB, X, on the Beetle: nothing fires, and D-RIGHT alone does nothing
  press(gp, [BTN.RB]); poll(); assert.ok(!held('rover.fire')); press(gp, []); poll();
  // no two in a place share a binding
  const seen = new Map();
  for (const a of ACTIONS) { const b = controls.bind[a.id]; if (!b) continue; const k = `${a.place}:${[...b.mods].sort()}+${b.b}`; assert.ok(!seen.has(k), `${a.id} and ${seen.get(k)}: ${k}`); seen.set(k, a.id); }
  // direct Beetle deploy has no `ship.rover` action here yet (the keyboard's SHIFT+B job adds it): no pad binding to add until it exists
  assert.ok(!ACTIONS.some((a) => a.id === 'ship.rover') || controls.bind['ship.rover'], 'when ship.rover exists it has a pad binding');
});

test('saved bindings migrate: the old defaults of freed and moved functions follow, the player\'s own stay', () => {
  const B = BTN, k = (...bs) => ({ mods: bs.slice(0, -1), b: bs[bs.length - 1] });
  const save = (o) => { const st = new MemoryStorage(); st.setItem('terrarium.controls', JSON.stringify({ v: 2, kv: 2, ...o })); return st; };
  // everything on its old default (as every earlier save has it): freed ones unbound, night vision moved
  const old = { 'rover.fire': k(B.RB), 'rover.fire2': k(B.LB), 'rover.turret': k(B.X), 'rover.groupNext': k(B.X, B.RB), 'rover.groupPrev': k(B.X, B.LB), 'rover.hudMode': k(B.Y, B.UP), 'ship.wingNav': k(B.LB, B.RB, B.DOWN), 'rover.pipWep': k(B.RIGHT), 'rover.nv': k(B.B, B.RS, B.LEFT), 'ship.nv': k(B.B, B.RS, B.LEFT) };
  loadControls(save({ bind: old }));
  for (const id of ['rover.fire', 'rover.fire2', 'rover.turret', 'rover.groupNext', 'rover.groupPrev', 'rover.hudMode', 'ship.wingNav', 'rover.pipWep']) assert.equal(controls.bind[id], null, id);
  for (const id of ['rover.nv', 'ship.nv']) assert.deepEqual(controls.bind[id], k(B.RS, B.RIGHT), id);
  assert.equal(movedClash.length, 0);
  // the player's own binds on those functions stay (and on night vision)
  loadControls(save({ bind: { 'rover.fire': k(B.A, B.RB), 'rover.pipWep': k(B.X, B.DOWN), 'ship.nv': k(B.LS, B.RIGHT), 'rover.nv': null } }));
  assert.deepEqual(controls.bind['rover.fire'], k(B.A, B.RB)); assert.deepEqual(controls.bind['rover.pipWep'], k(B.X, B.DOWN));
  assert.deepEqual(controls.bind['ship.nv'], k(B.LS, B.RIGHT)); assert.equal(controls.bind['rover.nv'], null, 'cleared on purpose: stays cleared');
  // something else already on RS+D-RIGHT: night vision keeps its old chord, the clash is flagged, and nothing is on one button twice
  loadControls(save({ bind: { 'rover.nv': k(B.B, B.RS, B.LEFT), 'ship.nv': k(B.B, B.RS, B.LEFT), 'rover.utility': k(B.RS, B.RIGHT) } }));
  assert.deepEqual(controls.bind['rover.nv'], k(B.B, B.RS, B.LEFT), 'kept on the old chord'); assert.deepEqual(controls.bind['ship.nv'], k(B.RS, B.RIGHT), 'the ship had no clash');
  assert.deepEqual(movedClash, ['rover.nv']);
  // an alternate binding on the new button counts too
  loadControls(save({ bind: { 'ship.nv': k(B.B, B.RS, B.LEFT) }, bind2: { 'ship.hatch': k(B.RS, B.RIGHT) } }));
  assert.deepEqual(controls.bind['ship.nv'], k(B.B, B.RS, B.LEFT)); assert.ok(movedClash.includes('ship.nv'));
  // a save with none of them in it (an older one): the new defaults; and the version isn't bumped, so the player's other binds all stay
  loadControls(save({ bind: { 'ship.boost': k(B.X, B.A) } }));
  assert.deepEqual(controls.bind['ship.boost'], k(B.X, B.A)); assert.equal(controls.bind['rover.fire'], null);
  loadControls(new MemoryStorage());
});
