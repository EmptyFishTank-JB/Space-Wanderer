// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// The controller's bindings: a press, a combo (a modifier held, then a
// button), a modifier that still does its own thing when let go alone, a
// binding taken from another function swapping with it, the sticks with
// their inversion and invert Y, and all of it kept between visits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pad, BTN, shape } from '../src/ui/gamepad.js'; // (shape: the square gate's yaw, below)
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
    if (!controls.bind[a.id]) continue; const k = `${a.place}:${bindLabel(controls.bind[a.id])}`;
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
  assert.ok(tap('ship.gravity'), 'Y+D-down: gravity drive only');
  assert.ok(!tap('ship.pipReset'), 'and not D-down alone');
  frame([BTN.Y]); frame([]);
  assert.ok(!tap('ship.drive'), 'Y let go after a combo: not its own press');
});

test('a modifier alone does its own thing when it is let go', () => {
  fresh();
  frame([BTN.A]);
  assert.ok(!tap('ship.ahead'), 'not yet: it might be the start of a combo');
  frame([]);
  assert.ok(tap('ship.ahead'), 'A alone: target ahead');
  frame([BTN.Y]); frame([]);
  assert.ok(tap('ship.drive'), 'Y alone: the jump or gravity drive');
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
  const gx = shape(pad.rx, pad.ry, { gate: true })[0]; // (the ship's yaw takes the square gate with the pitch now, so it's not pad.rx itself: src/ui/gamepad.js shape)
  assert.equal(axis('ship.yaw'), gx, 'and yaws');
  controls.invertY = true;
  assert.equal(axis('ship.pitch'), 1, 'invert Y flips the pitch');
  assert.equal(axis('ship.yaw'), gx, 'and not the yaw');
  controls.inv['ship.yaw'] = true;
  assert.equal(axis('ship.yaw'), -gx);
  frame([], [0, -1, 0, 0]);
  assert.equal(axis('ship.altVert'), 1, 'the switched left stick thrusts up when pushed up (inverted by default)');
  loadControls(new MemoryStorage());
});

test('rebinding: taken from another function, the two swap; cleared; and it is all kept', () => {
  const st = new MemoryStorage();
  loadControls(st);
  setBinding('ship.drive', { mods: [], b: BTN.A });
  assert.deepEqual(controls.bind['ship.drive'], { mods: [], b: BTN.A });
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
  assert.deepEqual(controls.bind['ship.drive'], { mods: [], b: BTN.Y });
  assert.equal(controls.axes['ship.pitch'], 'RY');
  loadControls(new MemoryStorage());
});

test('bindings saved under the old layout are set aside, all but invert Y', () => {
  const st = new MemoryStorage();
  st.setItem('terrarium.controls', JSON.stringify({ v: 1, bind: { 'ship.drive': { b: BTN.X } }, invertY: true }));
  loadControls(st);
  assert.deepEqual(controls.bind['ship.drive'], { mods: [], b: BTN.Y });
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

// ───────── the keyboard's bindings, the alternates, the conflicts, the prompts, the wheel ─────────
import { keyActions, keyHeld, keysOf, setSlot, slotOf, conflicts, inConflict, promptOf, labelOf, comboHud, helpFor, KEY_ACTIONS, WHEEL_S } from '../src/ui/controls.js';

test('every keyboard function has its default key, and Shift+ a key is its own binding', () => {
  fresh();
  assert.deepEqual(keyActions('ship', 'j'), ['ship.drive']);
  assert.deepEqual(keyActions('ship', 'shift+j'), ['ship.gravity']);
  assert.deepEqual(keyActions('walk', 'e'), ['walk.use']);
  assert.ok(keyActions('ship', 'w').includes('ship.thrUp'));
  assert.ok(keyHeld('ship.kPitchUp', new Set(['ArrowUp'])) && !keyHeld('ship.kPitchUp', new Set(['w'])));
  for (const a of KEY_ACTIONS) assert.ok(keysOf(a.id)[0], `${a.id} has a key`);
});

test('the Controls screen binds without swapping: both keep it, and both show as in conflict', () => {
  fresh();
  // D-down is power balanced's; put it on boost's alternate
  assert.deepEqual(conflicts('ship.boost', 1, { mods: [], b: BTN.DOWN }), ['ship.pipReset']);
  setSlot('ship.boost', 1, { mods: [], b: BTN.DOWN });
  assert.equal(bindLabel(slotOf('ship.boost', 1)), 'D-DOWN');
  assert.equal(bindLabel(controls.bind['ship.pipReset']), 'D-DOWN', 'the other keeps its binding');
  assert.ok(inConflict('ship.boost', 1) && inConflict('ship.pipReset', 0));
  assert.ok(!inConflict('ship.boost', 0), 'its own binding is still its own');
  // and a key: J for boost, as gravity drive has it
  setSlot('ship.boost', 3, 'j');
  assert.deepEqual(keyActions('ship', 'j').sort(), ['ship.boost', 'ship.drive']);
  assert.ok(inConflict('ship.drive', 2) && inConflict('ship.boost', 3));
  // the same key elsewhere (walking) is no conflict
  assert.ok(!conflicts('ship.boost', 3, 'e').length || !conflicts('ship.boost', 3, 'e').some((id) => id.startsWith('walk.')));
  loadControls(new MemoryStorage());
});

test('an alternate pad binding works as the first does', () => {
  fresh();
  setSlot('ship.fa', 1, { mods: [], b: BTN.RS });
  setSlot('ship.look', 0, null); // (RS was free look's)
  frame([BTN.B]); frame([BTN.B, BTN.LB]);
  assert.ok(tap('ship.fa'), 'B+LB, its first binding');
  frame([]); frame([BTN.RS]); frame([]); // (RS is a modifier here, RS+D-down: its own press is on release)
  assert.ok(tap('ship.fa'), 'RS, its alternate');
  loadControls(new MemoryStorage());
});

test('keys and alternates are kept between visits', () => {
  const st = new MemoryStorage();
  loadControls(st);
  setSlot('ship.drive', 3, 'm');
  setSlot('ship.gear', 1, { mods: [BTN.Y], b: BTN.A });
  loadControls(st);
  assert.deepEqual(keysOf('ship.drive'), ['j', 'm']);
  assert.equal(bindLabel(controls.bind2['ship.gear']), 'Y+A');
  resetControls();
  assert.deepEqual(keysOf('ship.drive'), ['j', null]);
  assert.equal(controls.bind2['ship.gear'], null);
  loadControls(new MemoryStorage());
});

test('prompts name the button with a controller, the key without one, and the key where there is no button', () => {
  fresh();
  assert.equal(promptOf('ship.drive', 'J'), 'Y');
  assert.equal(promptOf('ship.jump', 'K'), 'K', 'hyperspace only has no button: its key');
  assert.equal(labelOf('ship.jump'), 'K');
  gp.connected = false; frame([]);
  assert.equal(promptOf('ship.drive', 'J'), 'J');
  assert.equal(promptOf('ship.start', 'ENTER'), 'ENTER');
  gp.connected = true; frame([]); frame([]);
  // and the help, from the bindings as they are
  setSlot('ship.drive', 2, 'm');
  gp.connected = false; frame([]);
  assert.ok(helpFor('ship').join(' ').includes('M JUMP OR GRAVITY DRIVE'));
  gp.connected = true; frame([]); frame([]);
  assert.ok(helpFor('ship').join(' ').includes('Y JUMP OR GRAVITY DRIVE'));
  loadControls(new MemoryStorage());
});

test('holding B a moment brings up its wheel, and letting it go then does not boost', () => {
  fresh();
  const real = performance.now;
  let t = 1000;
  performance.now = () => t;
  try {
    frame([BTN.B]);
    assert.equal(comboHud('ship', t + 100), null, 'not at once: it may be a tap');
    t += WHEEL_S * 1000 + 50;
    const w = comboHud('ship', t);
    assert.ok(w, 'held: the wheel');
    assert.equal(w.held, 'B');
    assert.equal(w.spots.down, 'LANDING GEAR');
    assert.equal(w.spots.lb, 'FLIGHT ASSIST');
    frame([]);
    assert.ok(!tap('ship.boost'), 'let go after the wheel: nothing');
    // a quick tap still boosts
    frame([BTN.B]); t += 80; frame([]);
    assert.ok(tap('ship.boost'));
    // and on foot, X's
    t += 1000; frame([BTN.X]); t += 400;
    assert.equal(comboHud('walk', t).spots.rb, 'DECK PLAN');
    frame([]);
  } finally { performance.now = real; }
  loadControls(new MemoryStorage());
});

test('X held: the four panels on the D-pad and the fire groups on the bumpers; launch and a pad went to RS', () => {
  fresh();
  const real = performance.now;
  let t = 5000;
  performance.now = () => t;
  try {
    frame([BTN.X]); t += WHEEL_S * 1000 + 50;
    const w = comboHud('ship', t);
    assert.deepEqual({ up: w.spots.up, left: w.spots.left, right: w.spots.right, down: w.spots.down, lb: w.spots.lb, rb: w.spots.rb },
      { up: 'COMMS PANEL', left: 'EXTERNAL PANEL', right: 'INTERNAL PANEL', down: 'ROLE PANEL', lb: 'CYCLE PREVIOUS FIRE GROUP', rb: 'CYCLE NEXT FIRE GROUP' });
    frame([]);
  } finally { performance.now = real; }
  assert.equal(bindLabel(controls.bind['ship.launch']), 'RS+D-UP');
  assert.equal(bindLabel(controls.bind['ship.dock']), 'RS+D-LEFT');
  // saved on the old defaults: they move with them, and nothing is left on two
  const st = new MemoryStorage();
  loadControls(st);
  const saved = JSON.parse(JSON.stringify({ v: 2, bind: controls.bind }));
  saved.bind['ship.launch'] = { mods: [BTN.X], b: BTN.UP }; saved.bind['ship.dock'] = { mods: [BTN.X], b: BTN.DOWN };
  delete saved.bind['ship.comms']; delete saved.bind['ship.role'];
  st.setItem('terrarium.controls', JSON.stringify(saved));
  loadControls(st);
  assert.equal(bindLabel(controls.bind['ship.launch']), 'RS+D-UP');
  assert.equal(bindLabel(controls.bind['ship.comms']), 'X+D-UP');
  assert.equal(bindLabel(controls.bind['ship.role']), 'X+D-DOWN');
  loadControls(new MemoryStorage());
});

test('B closing a panel is used up: letting it go does not boost', () => {
  fresh();
  frame([BTN.B]);
  assert.ok(tap('menu.back'), 'B closes the panel');
  frame([]);
  assert.ok(!tap('ship.boost'), 'and the same press is not a boost when it is let go');
  frame([BTN.B]); frame([]);
  assert.ok(tap('ship.boost'), 'a press of its own still boosts');
});

test('a D-pad direction held in a list steps once, then after half a second again and again; the flight functions never repeat', async () => {
  const { tapNav } = await import('../src/ui/controls.js');
  const { REPEAT_DELAY, REPEAT_EVERY } = await import('../src/ui/gamepad.js');
  fresh();
  const real = performance.now;
  let t = 20000;
  performance.now = () => t;
  try {
    let steps = 0, pips = 0;
    frame([BTN.DOWN]); if (tapNav('menu.down')) steps++; if (tap('ship.pipReset')) pips++;
    assert.equal(steps, 1, 'the press itself');
    for (let ms = 16; ms < REPEAT_DELAY - 20; ms += 16) { t += 16; frame([BTN.DOWN]); if (tapNav('menu.down')) steps++; if (tap('ship.pipReset')) pips++; }
    assert.equal(steps, 1, 'nothing more before the wait is up');
    const t0 = t;
    while (t < t0 + 20 + REPEAT_EVERY * 5 + 5) { t += 16; frame([BTN.DOWN]); if (tapNav('menu.down')) steps++; if (tap('ship.pipReset')) pips++; }
    assert.ok(steps >= 5 && steps <= 7, `then again and again: ${steps}`);
    assert.equal(pips, 1, 'power to the systems balanced once, not repeated');
    frame([]);
    t += 16; frame([BTN.DOWN]); assert.ok(tapNav('menu.down'), 'let go and pressed again: at once');
    frame([]);
  } finally { performance.now = real; }
});

test('the rest of the Elite binds for the ship are there: the free ones bound as the binds have them, the rest to set', async () => {
  const { BTN } = await import('../src/ui/gamepad.js');
  fresh();
  const has = (id) => ACTIONS.find((a) => a.id === id);
  for (const id of ['ship.fire2', 'ship.hardpoints', 'ship.hostilePrev', 'ship.routeNext', 'ship.rotcorr', 'ship.radarUp', 'ship.radarDown', 'ship.subNext', 'ship.wing1', 'ship.targetsTarget', 'ship.wingNav', 'ship.hudMode', 'ship.codex', 'ship.quickComms', 'ship.mic', 'ship.hmd', 'ship.orderDock', 'ship.orders', 'ship.crewMode', 'ship.crewFire']) assert.ok(has(id), id);
  assert.deepEqual(controls.bind['ship.fire2'], { mods: [], b: BTN.LT });
  assert.deepEqual(controls.bind['ship.radarUp'], { mods: [BTN.LS], b: BTN.RB });
  assert.deepEqual(controls.bind['ship.hardpoints'], { mods: [], b: BTN.X });
  assert.ok(has('ship.fire2').hold, 'secondary fire is held');
  assert.match(has('ship.orderDock').label, /not in the game yet/);
  assert.equal(controls.bind['ship.orderDock'], null, 'the fighter orders start unbound');
});

test('the buttons are named as the pad is made: Xbox, PlayStation, Switch by its diamond, or generic; auto by its name', async () => {
  const { padMake, BUTTON_NAMES, BUTTON_STYLES, bindLabel, buttonStyle } = await import('../src/ui/controls.js');
  const { BTN } = await import('../src/ui/gamepad.js');
  const { WIDE_GLYPHS, textWidth } = await import('../src/render/gfx.js');
  fresh();
  assert.equal(padMake('DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'), 'playstation');
  assert.equal(padMake('Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)'), 'switch');
  assert.equal(padMake('Xbox 360 Controller (XInput STANDARD GAMEPAD)'), 'xbox');
  assert.equal(padMake('Some pad'), 'xbox', 'one it can\'t tell goes as Xbox (GENERIC is there to pick)');
  for (const s of BUTTON_STYLES.filter((x) => x !== 'auto')) assert.equal(BUTTON_NAMES[s].length, 16, s);
  // every glyph a style uses is in the font, and takes its own width
  for (const s of ['playstation', 'switch', 'generic']) for (const n of BUTTON_NAMES[s].slice(0, 4)) assert.ok(WIDE_GLYPHS[n], `${s} ${n}`);
  assert.equal(textWidth(''), 5); assert.equal(textWidth('X'), 7 + 1 + 3);
  // set, a binding reads in it
  controls.buttons = 'playstation';
  assert.equal(buttonStyle(), 'playstation');
  assert.equal(bindLabel({ mods: [BTN.A], b: BTN.RB }), '+R1');
  controls.buttons = 'switch';
  assert.equal(bindLabel({ mods: [], b: BTN.LT }), 'ZL');
  controls.buttons = 'auto';
});

test('the inverts: X flying and free look\'s own X and Y, kept with the rest', async () => {
  const { saveControls } = await import('../src/ui/controls.js');
  const st = new MemoryStorage();
  loadControls(st);
  assert.equal(controls.invertFlyX, false); assert.equal(controls.invertLookX, false); assert.equal(controls.invertLookY, false);
  controls.invertFlyX = true; controls.invertLookY = true; saveControls();
  loadControls(st);
  assert.equal(controls.invertFlyX, true); assert.equal(controls.invertLookX, false); assert.equal(controls.invertLookY, true);
  loadControls(new MemoryStorage());
});

test('the wheel\'s labels keep to the screen and clear of each other, however narrow it is', async () => {
  const { drawComboHud } = await import('../src/ui/controls.js');
  const w = { spots: { up: 'COMMS PANEL', down: 'ROLE PANEL', left: 'EXTERNAL PANEL', right: 'INTERNAL PANEL', lb: 'CYCLE PREVIOUS FIRE GROUP', rb: 'CYCLE NEXT FIRE GROUP' }, more: [], mods: [BTN.X] };
  for (const cx of [60, 90, 160, 240]) {
    const boxes = []; let fill = '';
    const ctx = { set fillStyle(v) { fill = v; }, get fillStyle() { return fill; }, fillRect(x, y, ww, hh) { if (fill === 'rgba(8,14,16,0.8)') boxes.push({ x, y, w: ww, h: hh }); }, beginPath() {}, arc() {}, fill() {} };
    drawComboHud(ctx, w, cx, 100);
    assert.ok(boxes.length >= 8, `labels drawn (${boxes.length})`);
    for (const b of boxes) assert.ok(b.x >= -2 && b.x + b.w <= 2 * cx + 2, `on the screen at ${2 * cx} wide: ${JSON.stringify(b)}`);
    // no two labels' backings overlapping (lines of one label touch, so only pixels well inside count)
    const inside = (a, b) => a.x + 2 < b.x + b.w - 2 && b.x + 2 < a.x + a.w - 2 && a.y + 2 < b.y + b.h - 2 && b.y + 2 < a.y + a.h - 2;
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!inside(boxes[i], boxes[j]), `${2 * cx} wide: ${JSON.stringify(boxes[i])} and ${JSON.stringify(boxes[j])}`);
  }
});

test('the scanner has its own page of controls, clear of each other', async () => {
  const { PLACES, AXES: AX } = await import('../src/ui/controls.js');
  assert.ok(PLACES.some(([id]) => id === 'fss'));
  loadControls(new MemoryStorage());
  for (const id of ['fss.resolve', 'fss.close', 'fss.target', 'fss.help']) assert.ok(controls.bind[id], id);
  const bs = ['fss.resolve', 'fss.close', 'fss.target', 'fss.help'].map((id) => JSON.stringify(controls.bind[id]));
  assert.equal(new Set(bs).size, bs.length, 'each its own button');
  for (const id of ['fss.tune', 'fss.zoomIn', 'fss.zoomOut']) assert.ok(AX.some((a) => a.id === id), id);
});
