// The controller's bindings: every function the game has, in each place you
// can be (walking, the ship or skiff, the rover, on foot, the menus, the
// galaxy map), on a button, a combo (a modifier held, then a button), or a
// stick or trigger. Defaults are the layout in gamepad.js; any of them can be
// changed on the Controls screen (pause, then Controls), and they're kept in
// the browser. Also here: invert Y, for the flight's pitch and every look.
//
// A button that is the modifier of a combo in a place still does its own
// thing there, on release, if no combo was used while it was held.
import { pad, BTN } from './gamepad.js';
import { W, H, rect, text, textWidth } from '../render/gfx.js';

const KEY = 'terrarium.controls';
const B = BTN, combo = (mod, b) => ({ mod, b }), one = (b) => ({ b });

/** The places, in the order the Controls screen shows them. */
export const PLACES = [['walk', 'WALKING'], ['ship', 'SHIP AND SKIFF'], ['rover', 'ROVER'], ['suit', 'ON FOOT'], ['map', 'GALAXY MAP'], ['menu', 'MENUS']];

/** Every button function: id, place, what it does, its default. `hold` ones act while held. */
export const ACTIONS = [
  ['walk.use', 'walk', 'Use, open, climb (E)', one(B.A)], ['walk.down', 'walk', 'Climb down (Q)', one(B.B)], ['walk.crouch', 'walk', 'Crouch', one(B.X)],
  ['walk.plan', 'walk', 'Deck plan', one(B.Y)], ['walk.run', 'walk', 'Run (hold)', one(B.LT), true], ['walk.find', 'walk', 'Find the traveler', one(B.BACK)],
  ['walk.shutters', 'walk', 'Every shutter', combo(B.LB, B.Y)], ['walk.help', 'walk', 'Help', combo(B.LB, B.BACK)], ['walk.pause', 'walk', 'Pause', one(B.START)],

  ['ship.fire', 'ship', 'Fire (hold)', one(B.A), true], ['ship.boost', 'ship', 'Boost', one(B.B), true], ['ship.sc', 'ship', 'Supercruise in, out', one(B.X)],
  ['ship.ahead', 'ship', 'Target ahead', one(B.Y)], ['ship.next', 'ship', 'Next target', one(B.RB)], ['ship.prev', 'ship', 'Previous target', combo(B.LB, B.RB)],
  ['ship.threat', 'ship', 'Nearest threat', one(B.LB)], ['ship.nav', 'ship', 'Navigation list', one(B.UP)], ['ship.sysmap', 'ship', 'System map', one(B.LEFT)],
  ['ship.galaxy', 'ship', 'Galaxy map', one(B.RIGHT)], ['ship.dock', 'ship', 'Ask for a pad; take over from the computer', one(B.DOWN)],
  ['ship.dockpc', 'ship', 'Docking computer on, off', combo(B.LB, B.DOWN)], ['ship.jump', 'ship', 'Hyperspace jump', one(B.BACK)], ['ship.gear', 'ship', 'Landing gear', one(B.LS)],
  ['ship.view', 'ship', 'View', one(B.RS)], ['ship.stop', 'ship', 'Cut the throttle', combo(B.LB, B.X)], ['ship.orbits', 'ship', 'Orbit and gravity well lines', combo(B.LB, B.UP)],
  ['ship.home', 'ship', 'Skiff: dock with the ship', combo(B.LB, B.B)], ['ship.help', 'ship', 'Help', combo(B.LB, B.BACK)],
  ['ship.start', 'ship', 'Services (docked), else leave the seat', one(B.START)],

  ['rover.brake', 'rover', 'Brake (hold)', one(B.A), true], ['rover.stow', 'rover', 'Stow at the ship', one(B.B)], ['rover.next', 'rover', 'Next target', one(B.RB)],
  ['rover.view', 'rover', 'View', one(B.RS)], ['rover.nav', 'rover', 'Navigation list', one(B.UP)], ['rover.sysmap', 'rover', 'System map', one(B.LEFT)],
  ['rover.help', 'rover', 'Help', combo(B.LB, B.BACK)], ['rover.leave', 'rover', 'Leave (at the ship)', one(B.START)],

  ['suit.jump', 'suit', 'Jump', one(B.A)], ['suit.run', 'suit', 'Run (hold)', one(B.LT), true], ['suit.aboard', 'suit', 'Back aboard (at the hatch)', one(B.B)],
  ['suit.next', 'suit', 'Next target', one(B.RB)], ['suit.nav', 'suit', 'Navigation list', one(B.UP)], ['suit.sysmap', 'suit', 'System map', one(B.LEFT)],
  ['suit.help', 'suit', 'Help', combo(B.LB, B.BACK)], ['suit.leave', 'suit', 'Back aboard (at the hatch)', one(B.START)],

  ['map.choose', 'map', 'Pick the star in the middle', one(B.A)], ['map.back', 'map', 'Close the map', one(B.B)], ['map.jump', 'map', 'Set the jump, and jump', one(B.BACK)],
  ['map.vertical', 'map', 'Move stick: up/down moves vertically', one(B.X)], ['map.recenter', 'map', 'Back to where you are', one(B.Y)],

  ['menu.up', 'menu', 'Up', one(B.UP)], ['menu.down', 'menu', 'Down', one(B.DOWN)], ['menu.left', 'menu', 'Left', one(B.LEFT)], ['menu.right', 'menu', 'Right', one(B.RIGHT)],
  ['menu.choose', 'menu', 'Choose', one(B.A)], ['menu.back', 'menu', 'Back', one(B.B)],
].map(([id, place, label, def, hold = false]) => ({ id, place, label, def, hold }));

/** The sticks and triggers. `y`: a look or pitch, which invert Y flips. */
export const AXES = [
  ['walk.moveX', 'walk', 'Walk: sideways', 'LX'], ['walk.moveY', 'walk', 'Walk: forward, back', 'LY'], ['walk.lookX', 'walk', 'Look: left, right', 'RX'], ['walk.lookY', 'walk', 'Look: up, down', 'RY', true],
  ['ship.pitch', 'ship', 'Pitch', 'LY', true], ['ship.roll', 'ship', 'Roll', 'LX'], ['ship.yaw', 'ship', 'Yaw', 'RX'], ['ship.vert', 'ship', 'Thrust up, down', 'RY'],
  ['ship.lat', 'ship', 'Thrust sideways', 'NONE'], ['ship.thrUp', 'ship', 'Throttle up', 'RT'], ['ship.thrDown', 'ship', 'Throttle down', 'LT'],
  ['rover.steer', 'rover', 'Steer', 'LX'], ['rover.drive', 'rover', 'Drive', 'RT'], ['rover.reverse', 'rover', 'Reverse', 'LT'],
  ['suit.moveX', 'suit', 'Walk: sideways', 'LX'], ['suit.moveY', 'suit', 'Walk: forward, back', 'LY'], ['suit.lookX', 'suit', 'Look: left, right', 'RX'], ['suit.lookY', 'suit', 'Look: up, down', 'RY', true],
  ['map.moveX', 'map', 'Move: sideways', 'RX'], ['map.moveY', 'map', 'Move: forward, back', 'RY'], ['map.orbitX', 'map', 'Turn round the middle', 'LX'], ['map.orbitY', 'map', 'Tilt', 'LY', true],
  ['map.zoomIn', 'map', 'Zoom in', 'RT'], ['map.zoomOut', 'map', 'Zoom out', 'LT'],
].map(([id, place, label, def, y = false]) => ({ id, place, label, def, y }));

const BTN_NAME = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'BACK', 'START', 'LS', 'RS', 'D-UP', 'D-DOWN', 'D-LEFT', 'D-RIGHT'];
export const AXIS_NAMES = { LX: 'LEFT STICK X', LY: 'LEFT STICK Y', RX: 'RIGHT STICK X', RY: 'RIGHT STICK Y', LT: 'LT', RT: 'RT', NONE: 'NONE' };
export const bindLabel = (b) => (!b ? '-' : b.mod != null ? `${BTN_NAME[b.mod] || b.mod}+${BTN_NAME[b.b] || b.b}` : BTN_NAME[b.b] || `BUTTON ${b.b}`);
const same = (a, b) => !!a && !!b && a.b === b.b && (a.mod ?? null) === (b.mod ?? null);

// ───────── the bindings as they stand, kept in the browser ─────────
const byId = Object.fromEntries([...ACTIONS, ...AXES].map((a) => [a.id, a]));
export const controls = { bind: {}, axes: {}, inv: {}, invertY: false, storage: null };
export function loadControls(storage = globalThis.localStorage) {
  controls.storage = storage;
  let o = null;
  try { o = JSON.parse(storage && storage.getItem(KEY)); } catch { /* the defaults */ }
  controls.bind = {}; controls.axes = {}; controls.inv = {};
  for (const a of ACTIONS) controls.bind[a.id] = (o && o.bind && o.bind[a.id]) || { ...a.def };
  for (const a of AXES) { controls.axes[a.id] = (o && o.axes && o.axes[a.id]) || a.def; controls.inv[a.id] = !!(o && o.inv && o.inv[a.id]); }
  controls.invertY = !!(o && o.invertY);
  return controls;
}
export function saveControls() {
  try { if (controls.storage) controls.storage.setItem(KEY, JSON.stringify({ v: 1, bind: controls.bind, axes: controls.axes, inv: controls.inv, invertY: controls.invertY })); } catch { /* private window */ }
}
/** Bind an action; whatever else in the same place had that binding takes this one's old binding (a swap). */
export function setBinding(id, b) {
  const a = byId[id], old = controls.bind[id];
  for (const o of ACTIONS) if (o.id !== id && o.place === a.place && same(controls.bind[o.id], b)) controls.bind[o.id] = old;
  controls.bind[id] = b;
  saveControls();
}
export function setAxis(id, axis) {
  const a = byId[id], old = controls.axes[id];
  if (axis !== 'NONE') for (const o of AXES) if (o.id !== id && o.place === a.place && controls.axes[o.id] === axis) controls.axes[o.id] = old;
  controls.axes[id] = axis;
  saveControls();
}
export function resetControls(id = null) {
  for (const a of [...ACTIONS, ...AXES]) if (!id || a.id === id) { if (a.hold !== undefined) controls.bind[a.id] = { ...a.def }; else { controls.axes[a.id] = a.def; controls.inv[a.id] = false; } }
  saveControls();
}
loadControls();

// ───────── reading them, each frame ─────────
/** The buttons that are a combo's modifier in a place. */
const mods = (place) => new Set(ACTIONS.filter((a) => a.place === place && controls.bind[a.id].mod != null).map((a) => controls.bind[a.id].mod));
/** Whether a button function was pressed this frame. */
export function tap(id) {
  const a = byId[id], b = controls.bind[id];
  if (!a || !b || !pad.connected) return false;
  if (b.mod != null) return pad.down(b.mod) && pad.tap(b.b);
  const M = mods(a.place);
  // a modifier here: its own press counts when it's let go, if no combo was used while it was down
  if (M.has(b.b)) return pad.released.has(b.b) && !pad.usedAsMod.has(b.b);
  if (!pad.tap(b.b)) return false;
  // not when it's the second half of a combo in this place
  return !ACTIONS.some((o) => o.place === a.place && controls.bind[o.id].mod != null && controls.bind[o.id].b === b.b && pad.down(controls.bind[o.id].mod));
}
/** Whether a button function is held down. */
export function held(id) {
  const b = controls.bind[id];
  if (!b || !pad.connected) return false;
  return b.mod != null ? pad.down(b.mod) && pad.down(b.b) : pad.down(b.b);
}
/** A stick or trigger function, −1..1 (triggers 0..1), with its own inversion and invert Y. */
export function axis(id) {
  const a = byId[id], src = controls.axes[id];
  if (!a || !pad.connected || !src || src === 'NONE') return 0;
  const v = { LX: pad.lx, LY: pad.ly, RX: pad.rx, RY: pad.ry, LT: pad.lt, RT: pad.rt }[src] || 0;
  return v * (controls.inv[id] ? -1 : 1) * (a.y && controls.invertY ? -1 : 1);
}
/** What a function is on now, for prompts. */
export const labelOf = (id) => (controls.bind[id] ? bindLabel(controls.bind[id]) : AXIS_NAMES[controls.axes[id]] || '-');

// ───────── the Controls screen ─────────
/** The screen's state: which place, which row, and whether it's waiting for a button. */
export function newControlsUi() { return { place: 0, sel: 0, top: 0, wait: null }; }
function rows(ui) {
  const place = PLACES[ui.place][0];
  return [{ kind: 'invert' }, ...ACTIONS.filter((a) => a.place === place).map((a) => ({ kind: 'button', a })), ...AXES.filter((a) => a.place === place).map((a) => ({ kind: 'axis', a })), { kind: 'reset' }];
}
const GREEN = [150, 240, 190], AMBER = [240, 200, 120], DIM = [110, 150, 130], WHITE = [225, 235, 230];
export function drawControls(ctx, ui, now) {
  rect(ctx, [4, 8, 10], 0, 0, W, H, 0.94);
  text(ctx, 'CONTROLS', 8, 6, GREEN);
  const tab = `${ui.place + 1}/${PLACES.length}  ${PLACES[ui.place][1]}`;
  text(ctx, tab, W - 8 - textWidth(tab), 6, AMBER);
  const list = rows(ui), vis = 15;
  if (ui.sel < ui.top) ui.top = ui.sel;
  if (ui.sel >= ui.top + vis) ui.top = ui.sel - vis + 1;
  list.slice(ui.top, ui.top + vis).forEach((r, k) => {
    const i = ui.top + k, y = 18 + k * 9, on = i === ui.sel;
    if (on) rect(ctx, [36, 70, 58], 4, y - 2, W - 8, 9, 0.9);
    const label = r.kind === 'invert' ? 'INVERT Y (PITCH AND LOOK, EVERYWHERE)' : r.kind === 'reset' ? 'RESET THIS PAGE TO THE DEFAULTS' : r.a.label.toUpperCase();
    text(ctx, label.slice(0, 44), 8, y, on ? WHITE : r.kind === 'axis' ? DIM : GREEN);
    let v = '';
    if (r.kind === 'invert') v = controls.invertY ? 'ON' : 'OFF';
    else if (r.kind === 'button') v = ui.wait && ui.wait.id === r.a.id ? 'PRESS...' : bindLabel(controls.bind[r.a.id]);
    else if (r.kind === 'axis') v = ui.wait && ui.wait.id === r.a.id ? 'MOVE A STICK...' : `${AXIS_NAMES[controls.axes[r.a.id]]}${controls.inv[r.a.id] ? ' INV' : ''}`;
    if (v) text(ctx, v, W - 8 - textWidth(v), y, ui.wait && ui.wait.id === (r.a && r.a.id) ? AMBER : on ? WHITE : AMBER);
  });
  const help = ui.wait
    ? (ui.wait.kind === 'axis' ? 'MOVE A STICK OR PULL A TRIGGER  (ESC OR WAIT TO CANCEL)' : 'PRESS A BUTTON, OR HOLD ONE AND PRESS ANOTHER FOR A COMBO')
    : 'A/ENTER CHANGE  B/ESC BACK  LEFT/RIGHT PAGE  Y RESET ONE  (AXES: X INVERTS)';
  rect(ctx, [4, 8, 10], 0, H - 12, W, 12, 0.95);
  text(ctx, help, Math.max(2, (W - textWidth(help)) / 2), H - 9, ui.wait ? AMBER : DIM);
  void now;
}
/**
 * One frame of the screen with a controller (its own fixed buttons, so a bad
 * binding can't lock you out of it), or a key. Returns 'close' to leave it.
 */
export function controlsInput(ui, now, key = null) {
  const list = rows(ui), r = list[ui.sel];
  if (ui.wait) {
    const w = ui.wait;
    if (key === 'Escape' || now - w.at > 8) { ui.wait = null; return null; }
    if (w.kind === 'axis') {
      const v = { LX: pad.lx, LY: pad.ly, RX: pad.rx, RY: pad.ry, LT: pad.lt, RT: pad.rt };
      const best = Object.entries(v).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0];
      if (w.calm && best && Math.abs(best[1]) > 0.6) { setAxis(w.id, best[0]); ui.wait = null; }
      if (!w.calm && Object.values(v).every((x) => Math.abs(x) < 0.3)) w.calm = true;
      return null;
    }
    // a button: wait for everything to be let go, then take what's pressed, and settle it on the first release
    if (!w.calm) { if (pad.held.size === 0) w.calm = true; return null; }
    for (const b of pad.pressed) if (!w.order.includes(b)) w.order.push(b);
    if (w.order.length && pad.released.size) {
      const b = w.order.length > 1 ? combo(w.order[0], w.order[w.order.length - 1]) : one(w.order[0]);
      setBinding(w.id, b); ui.wait = null;
    }
    return null;
  }
  const nav = key || pad.nav() || (pad.tap(BTN.A) ? 'Enter' : pad.tap(BTN.B) || pad.tap(BTN.START) ? 'Escape' : pad.tap(BTN.Y) ? 'y' : pad.tap(BTN.X) ? 'x' : null);
  if (!nav) return null;
  if (nav === 'ArrowUp') ui.sel = (ui.sel + list.length - 1) % list.length;
  else if (nav === 'ArrowDown') ui.sel = (ui.sel + 1) % list.length;
  else if (nav === 'ArrowLeft' || nav === 'ArrowRight') { ui.place = (ui.place + (nav === 'ArrowLeft' ? PLACES.length - 1 : 1)) % PLACES.length; ui.sel = 0; ui.top = 0; }
  else if (nav === 'Escape') return 'close';
  else if (nav === 'y' && r.a) { resetControls(r.a.id); }
  else if (nav === 'x' && r.kind === 'axis') { controls.inv[r.a.id] = !controls.inv[r.a.id]; saveControls(); }
  else if (nav === 'Enter' || nav === 'e' || nav === ' ') {
    if (r.kind === 'invert') { controls.invertY = !controls.invertY; saveControls(); }
    else if (r.kind === 'reset') { const place = PLACES[ui.place][0]; for (const a of [...ACTIONS, ...AXES]) if (a.place === place) resetControls(a.id); }
    else ui.wait = { id: r.a.id, kind: r.kind, at: now, calm: false, order: [] };
  }
  return null;
}
