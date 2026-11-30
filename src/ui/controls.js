// The controller's bindings: every function the game has, in each place you
// can be (walking, the ship or skiff, the rover, on foot, the menus, the
// galaxy map), on a button, a combo (modifiers held, then a button), or a
// stick or trigger. The defaults follow Elite Dangerous's controller layout
// as the player set it up (B, A, X and Y as modifiers with the D-pad, the
// D-pad alone for power, RT to fire, the bumpers on the throttle); any of them
// can be changed or cleared on the Controls screen (pause, then Controls), and
// they're kept in the browser. Also here: invert Y, for the flight's pitch and
// every look.
//
// A button that is the modifier of a combo in a place still does its own
// thing there, on release, if no combo was used while it was held. Of the
// combos that match, only the most specific acts (B+RS+D-LEFT, not B+D-LEFT).
import { backdrop } from '../render/ui.js';
import { pad, BTN } from './gamepad.js';
import { W, H, rect, text, textWidth } from '../render/gfx.js';

const KEY = 'terrarium.controls';
const VERSION = 2; // the Elite layout; bindings saved under the old one are set aside
const B = BTN;
/** A binding: the last button pressed while the ones before it are held. */
const k = (...bs) => ({ mods: bs.slice(0, -1), b: bs[bs.length - 1] });

/** The places, in the order the Controls screen shows them. */
export const PLACES = [['walk', 'WALKING'], ['ship', 'SHIP AND SKIFF'], ['rover', 'ROVER'], ['suit', 'ON FOOT'], ['map', 'GALAXY MAP'], ['menu', 'MENUS']];
/** Whether a controls page is on foot (its invert Y the first-person one). */
const onFoot = (ui) => ['walk', 'suit'].includes(PLACES[ui.place][0]);

/** Every button function: id, place, what it does, its default (null: none). `hold` ones act while held. */
export const ACTIONS = [
  ['walk.use', 'walk', 'Use, open, climb up (E)', k(B.X)], ['walk.down', 'walk', 'Climb down, drop through (Q)', k(B.B)], ['walk.crouch', 'walk', 'Crouch', k(B.DOWN)],
  ['walk.run', 'walk', 'Run (on, off)', k(B.LS)], ['walk.plan', 'walk', 'Deck plan', k(B.X, B.RB)], ['walk.find', 'walk', 'Find the traveler', k(B.X, B.LB)],
  ['walk.shutters', 'walk', 'Every shutter', k(B.X, B.RIGHT)], ['walk.help', 'walk', 'Help', k(B.X, B.UP)], ['walk.pause', 'walk', 'Pause', k(B.START)],

  ['ship.fire', 'ship', 'Fire (hold)', k(B.RT), true], ['ship.boost', 'ship', 'Boost', k(B.B)],
  ['ship.sc', 'ship', 'Hyperspace when lined up with a jump, else supercruise', k(B.Y)], ['ship.sconly', 'ship', 'Supercruise only', k(B.Y, B.DOWN)], ['ship.jump', 'ship', 'Hyperspace jump only', null],
  ['ship.thrUp', 'ship', 'Throttle up (hold)', k(B.RB), true], ['ship.thrDown', 'ship', 'Throttle down, reverse (hold)', k(B.LB), true], ['ship.stop', 'ship', 'Cut the throttle', k(B.LB, B.RB)],
  ['ship.ahead', 'ship', 'Target ahead', k(B.A)], ['ship.next', 'ship', 'Next target', k(B.A, B.RIGHT)], ['ship.prev', 'ship', 'Previous target', k(B.A, B.LEFT)],
  ['ship.threat', 'ship', 'Highest threat', k(B.A, B.UP)], ['ship.hostile', 'ship', 'Next hostile', k(B.A, B.DOWN)],
  ['ship.pipSys', 'ship', 'Power to systems (shields)', k(B.LEFT)], ['ship.pipEng', 'ship', 'Power to engines', k(B.UP)], ['ship.pipWep', 'ship', 'Power to weapons', k(B.RIGHT)], ['ship.pipReset', 'ship', 'Power balanced', k(B.DOWN)],
  ['ship.nav', 'ship', 'Navigation (the left panel)', k(B.X, B.LEFT)], ['ship.galaxy', 'ship', 'Galaxy map', k(B.Y, B.LEFT)], ['ship.sysmap', 'ship', 'System map', k(B.Y, B.RIGHT)],
  ['ship.dock', 'ship', 'Ask for a pad (skiff: dock); take over from the computer', k(B.X, B.DOWN)], ['ship.dockpc', 'ship', 'Docking computer on, off', k(B.RS, B.DOWN)],
  ['ship.gear', 'ship', 'Landing gear', k(B.B, B.DOWN)], ['ship.view', 'ship', 'View: the bridge, or behind', k(B.B, B.RIGHT)], ['ship.look', 'ship', 'Free look (again: look ahead)', k(B.RS)],
  ['ship.alt', 'ship', 'Left stick: thrust sideways and up, or back', k(B.LS)], ['ship.orbits', 'ship', 'Orbit and gravity well lines', k(B.Y, B.UP)], ['ship.help', 'ship', 'Help', k(B.Y, B.LB)],
  ['ship.leave', 'ship', 'Leave the seat (skiff: at the ship)', k(B.BACK)], ['ship.start', 'ship', 'Services (docked), else pause', k(B.START)],
  ['ship.right', 'ship', 'The ship\'s panel (status, modules, inventory, functions)', k(B.X, B.RIGHT)], ['ship.fa', 'ship', 'Flight assist on, off', k(B.B, B.LB)],
  ['ship.hatch', 'ship', 'Cargo scoop out, in', k(B.B, B.UP)],
  ['ship.lights', 'ship', 'Ship lights on, off', k(B.B, B.LEFT)], ['ship.nv', 'ship', 'Night vision on, off', k(B.B, B.RS, B.LEFT)],
  ['ship.groupNext', 'ship', 'Next fire group (A: lasers, B: mining laser)', k(B.X, B.RB)], ['ship.groupPrev', 'ship', 'Previous fire group', k(B.X, B.LB)],
  ['ship.fss', 'ship', 'The full-spectrum scanner (exploration)', k(B.Y, B.RB)],
  ['ship.heatsink', 'ship', 'Heat sink', k(B.LS, B.A)], ['ship.chaff', 'ship', 'Chaff', k(B.LS, B.Y)], ['ship.cell', 'ship', 'Shield cell', k(B.LS, B.B)],
  ['ship.ecm', 'ship', 'Electronic countermeasure', k(B.LS, B.X)], ['ship.silent', 'ship', 'Silent running on, off', k(B.LS, B.UP)],

  ['rover.brake', 'rover', 'Handbrake on, off', k(B.B)], ['rover.ahead', 'rover', 'Target ahead', k(B.A)], ['rover.next', 'rover', 'Next target', k(B.A, B.RIGHT)],
  ['rover.stow', 'rover', 'Stow at the ship (at its lift)', k(B.B, B.DOWN)], ['rover.view', 'rover', 'View', k(B.B, B.RIGHT)], ['rover.look', 'rover', 'Free look (again: look ahead)', k(B.RS)],
  ['rover.nav', 'rover', 'Navigation (the left panel)', k(B.X, B.LEFT)], ['rover.sysmap', 'rover', 'System map', k(B.Y, B.RIGHT)], ['rover.help', 'rover', 'Help', k(B.Y, B.LB)], ['rover.leave', 'rover', 'Leave (at the ship)', k(B.BACK)],
  ['rover.lights', 'rover', 'Headlights on, off', k(B.B, B.LEFT)], ['rover.nv', 'rover', 'Night vision on, off', k(B.B, B.RS, B.LEFT)],

  ['suit.jump', 'suit', 'Jump', k(B.A)], ['suit.run', 'suit', 'Run (on, off)', k(B.LS)], ['suit.aboard', 'suit', 'Back aboard (at the hatch)', k(B.X)],
  ['suit.nav', 'suit', 'Navigation (the left panel)', k(B.X, B.LEFT)], ['suit.sysmap', 'suit', 'System map', k(B.X, B.RB)], ['suit.help', 'suit', 'Help', k(B.X, B.UP)], ['suit.leave', 'suit', 'Back aboard (at the hatch)', k(B.BACK)],
  ['suit.nv', 'suit', 'Night vision on, off', k(B.Y, B.LEFT)],

  ['map.choose', 'map', 'Pick the star in the middle (again: set the jump)', k(B.A)], ['map.back', 'map', 'Close the map', k(B.B)], ['map.jump', 'map', 'Jump to the set star', k(B.BACK)],
  ['map.vertical', 'map', 'Move stick: up and down moves vertically', k(B.X)], ['map.recenter', 'map', 'Back to where you are', k(B.Y)],
  ['map.filters', 'map', 'The filters: which stars show', k(B.RB)],
  ['map.sysmap', 'map', 'The picked star\'s system map', k(B.Y, B.RIGHT)],
  ['map.bookmark', 'map', 'Bookmark the picked star (again: off)', k(B.RS)], ['map.bookmarks', 'map', 'The bookmarks', k(B.Y, B.LEFT)],
  ['map.clearRoute', 'map', 'Clear the route (and its jump)', k(B.Y, B.DOWN)],

  ['menu.up', 'menu', 'Up', k(B.UP)], ['menu.down', 'menu', 'Down', k(B.DOWN)], ['menu.left', 'menu', 'Left', k(B.LEFT)], ['menu.right', 'menu', 'Right', k(B.RIGHT)],
  ['menu.choose', 'menu', 'Choose', k(B.A)], ['menu.back', 'menu', 'Back', k(B.B)], ['menu.tabNext', 'menu', 'Next tab', k(B.RB)], ['menu.tabPrev', 'menu', 'Previous tab', k(B.LB)],
  ['menu.bookmark', 'menu', 'Bookmark (the system map, navigation); sell (the market)', k(B.X)],
].map(([id, place, label, def, hold = false]) => ({ id, place, label, def, hold }));

/** The sticks and triggers. `y`: a look or pitch, which invert Y flips; `inv`: inverted by default. */
export const AXES = [
  ['walk.moveX', 'walk', 'Walk: sideways', 'LX'], ['walk.moveY', 'walk', 'Walk: forward, back', 'LY'], ['walk.lookX', 'walk', 'Look: left, right', 'RX'], ['walk.lookY', 'walk', 'Look: up, down', 'RY', true],
  ['ship.pitch', 'ship', 'Pitch', 'RY', true], ['ship.yaw', 'ship', 'Yaw', 'RX'], ['ship.roll', 'ship', 'Roll', 'LX'], ['ship.ahead', 'ship', 'Throttle: forward, back', 'LY'],
  ['ship.altLat', 'ship', 'Left stick switched: thrust sideways', 'LX'], ['ship.altVert', 'ship', 'Left stick switched: thrust up, down', 'LY', false, true],
  ['ship.lat', 'ship', 'Thrust sideways', 'NONE'], ['ship.vert', 'ship', 'Thrust up, down', 'NONE'],
  ['rover.steer', 'rover', 'Steer', 'LX'], ['rover.drive', 'rover', 'Drive', 'RT'], ['rover.reverse', 'rover', 'Reverse', 'LT'],
  ['suit.moveX', 'suit', 'Walk: sideways', 'LX'], ['suit.moveY', 'suit', 'Walk: forward, back', 'LY'], ['suit.lookX', 'suit', 'Look: left, right', 'RX'], ['suit.lookY', 'suit', 'Look: up, down', 'RY', true],
  ['map.moveX', 'map', 'Move: sideways', 'LX'], ['map.moveY', 'map', 'Move: forward, back', 'LY'], ['map.orbitX', 'map', 'Turn round the middle', 'RX'], ['map.orbitY', 'map', 'Tilt', 'RY', true],
  ['map.zoomIn', 'map', 'Zoom in', 'RT'], ['map.zoomOut', 'map', 'Zoom out', 'LT'],
].map(([id, place, label, def, y = false, inv = false]) => ({ id, place, label, def, y, inv }));

const BTN_NAME = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'BACK', 'START', 'LS', 'RS', 'D-UP', 'D-DOWN', 'D-LEFT', 'D-RIGHT'];
export const AXIS_NAMES = { LX: 'LEFT STICK X', LY: 'LEFT STICK Y', RX: 'RIGHT STICK X', RY: 'RIGHT STICK Y', LT: 'LT', RT: 'RT', NONE: 'NONE' };
const nm = (b) => BTN_NAME[b] || `BUTTON ${b}`;
/** A binding as it's written: A, B+D-DOWN, B+RS+D-LEFT; - for none. */
export const bindLabel = (b) => (!b ? '-' : [...modsOf(b), b.b].map(nm).join('+'));
/** A binding's modifiers (an older single `mod` read as one). */
const modsOf = (b) => (b.mods ? b.mods : b.mod != null ? [b.mod] : []);
const same = (a, b) => !!a && !!b && a.b === b.b && modsOf(a).length === modsOf(b).length && modsOf(a).every((m) => modsOf(b).includes(m));

// ───────── the bindings as they stand, kept in the browser ─────────
const byId = Object.fromEntries([...ACTIONS, ...AXES].map((a) => [a.id, a]));
export const controls = { bind: {}, axes: {}, inv: {}, invertWalk: false, invertFly: false, storage: null };
// (invertY, from before the two were split: both at once)
Object.defineProperty(controls, 'invertY', { get() { return controls.invertWalk && controls.invertFly; }, set(v) { controls.invertWalk = controls.invertFly = !!v; }, enumerable: false });
/** Invert Y for a page of functions: on foot (walking, the suit) or flying (the ship, the skiff, the rover, the galaxy map). */
export const invertFor = (place) => (place === 'walk' || place === 'suit' ? controls.invertWalk : controls.invertFly);
const copy = (b) => (b ? { mods: [...modsOf(b)], b: b.b } : null);
export function loadControls(storage = globalThis.localStorage) {
  controls.storage = storage;
  let o = null;
  try { o = JSON.parse(storage && storage.getItem(KEY)); } catch { /* the defaults */ }
  if (o && o.v !== VERSION) o = { invertY: o.invertY, invertWalk: o.invertWalk, invertFly: o.invertFly }; // an older layout: keep only the inverts
  controls.bind = {}; controls.axes = {}; controls.inv = {};
  for (const a of ACTIONS) controls.bind[a.id] = o && o.bind && a.id in o.bind ? copy(o.bind[a.id]) : copy(a.def);
  for (const a of AXES) { controls.axes[a.id] = (o && o.axes && o.axes[a.id]) || a.def; controls.inv[a.id] = o && o.inv && a.id in o.inv ? !!o.inv[a.id] : a.inv; }
  // (one invert Y, from before they were split, sets both)
  controls.invertWalk = !!(o && (o.invertWalk ?? o.invertY));
  controls.invertFly = !!(o && (o.invertFly ?? o.invertY));
  return controls;
}
export function saveControls() {
  try { if (controls.storage) controls.storage.setItem(KEY, JSON.stringify({ v: VERSION, bind: controls.bind, axes: controls.axes, inv: controls.inv, invertWalk: controls.invertWalk, invertFly: controls.invertFly })); } catch { /* private window */ }
}
/** Bind an action (null clears it); whatever else in the same place had that binding takes this one's old binding (a swap). */
export function setBinding(id, b) {
  const a = byId[id], old = controls.bind[id];
  if (b) for (const o of ACTIONS) if (o.id !== id && o.place === a.place && same(controls.bind[o.id], b)) controls.bind[o.id] = old;
  controls.bind[id] = b ? copy(b) : null;
  saveControls();
}
export function setAxis(id, axis) {
  const a = byId[id], old = controls.axes[id];
  if (axis !== 'NONE') for (const o of AXES) if (o.id !== id && o.place === a.place && controls.axes[o.id] === axis) controls.axes[o.id] = old;
  controls.axes[id] = axis;
  saveControls();
}
/** Clear a function: no button, or no stick. */
export function clearControl(id) { if (byId[id] && byId[id].hold !== undefined) setBinding(id, null); else setAxis(id, 'NONE'); }
export function resetControls(id = null) {
  for (const a of [...ACTIONS, ...AXES]) if (!id || a.id === id) { if (a.hold !== undefined) controls.bind[a.id] = copy(a.def); else { controls.axes[a.id] = a.def; controls.inv[a.id] = a.inv; } }
  saveControls();
}
loadControls();

// ───────── reading them, each frame ─────────
/** The buttons that are a combo's modifier in a place. */
const modsIn = (place) => { const M = new Set(); for (const a of ACTIONS) if (a.place === place && controls.bind[a.id]) for (const m of modsOf(controls.bind[a.id])) M.add(m); return M; };
const allDown = (ms) => ms.every((m) => pad.down(m));
/** Whether a button function was pressed this frame. */
/** When a combo last fired with each button as its last press (LS+A: A), so that press isn't A's own too. */
const firedMain = new Map();
export function tap(id) {
  const a = byId[id], b = controls.bind[id];
  if (!a || !b || !pad.connected) return false;
  const ms = modsOf(b);
  if (!ms.length && modsIn(a.place).has(b.b)) {
    // a modifier here: its own press counts on release, if no combo was used, with it held or with it pressed into one
    if (!pad.released.has(b.b) || pad.usedAsMod.has(b.b)) return false;
    const f = firedMain.get(b.b), at = pad.pressedAt && pad.pressedAt[b.b];
    return !(f != null && at != null && f >= at);
  }
  if (!pad.tap(b.b) || !allDown(ms)) return false;
  // not when a more specific combo on the same button matches too
  const ok = !ACTIONS.some((o) => {
    const ob = o.place === a.place && o.id !== id && controls.bind[o.id];
    return ob && ob.b === b.b && modsOf(ob).length > ms.length && ms.every((m) => modsOf(ob).includes(m)) && allDown(modsOf(ob));
  });
  if (ok && ms.length) { firedMain.set(b.b, performance.now()); for (const x of [b.b, ...ms]) claimed.set(x, pad.pressNo ? pad.pressNo[x] : 0); }
  return ok;
}
// the buttons of a combo that's fired: held for nothing else until they're let go (LB+RB cuts the throttle, and
// neither then throttles on its own while you let the other go)
const claimed = new Map(); // button: the press it was claimed on
/** Whether a button function is held down. */
export function held(id) {
  const a = byId[id], b = controls.bind[id];
  if (!b || !pad.connected) return false;
  const ms = modsOf(b);
  if (!pad.down(b.b) || !allDown(ms) || (claimed.has(b.b) && claimed.get(b.b) === (pad.pressNo ? pad.pressNo[b.b] : 0))) return false;
  // nor while this button is the modifier of a combo here whose every button is down (LB, with RB: not throttling down)
  if (ACTIONS.some((o) => { const ob = o.place === a.place && o.id !== id && controls.bind[o.id]; return ob && modsOf(ob).includes(b.b) && pad.down(ob.b) && allDown(modsOf(ob)); })) return false;
  // not while a combo on the same button, with more held, is in use (LB throttles down, but B+LB is flight assist)
  return !ACTIONS.some((o) => {
    const ob = o.place === a.place && o.id !== id && controls.bind[o.id];
    return ob && ob.b === b.b && modsOf(ob).length > ms.length && ms.every((m) => modsOf(ob).includes(m)) && allDown(modsOf(ob));
  });
}
/** A stick or trigger function, −1..1 (triggers 0..1), with its own inversion and invert Y. */
export function axis(id) {
  const a = byId[id], src = controls.axes[id];
  if (!a || !pad.connected || !src || src === 'NONE') return 0;
  const v = { LX: pad.lx, LY: pad.ly, RX: pad.rx, RY: pad.ry, LT: pad.lt, RT: pad.rt }[src] || 0;
  return v * (controls.inv[id] ? -1 : 1) * (a.y && invertFor(a.place) ? -1 : 1);
}
/** What a function is on now, for prompts. */
export const labelOf = (id) => (byId[id] && byId[id].hold !== undefined ? bindLabel(controls.bind[id]) : AXIS_NAMES[controls.axes[id]] || '-');

// ───────── the Controls screen ─────────
/** The screen's state: which place, which row, and whether it's waiting for a button. */
export function newControlsUi() { return { place: 0, sel: 0, top: 0, wait: null }; }
function rows(ui) {
  const place = PLACES[ui.place][0];
  return [{ kind: 'invert' }, ...ACTIONS.filter((a) => a.place === place).map((a) => ({ kind: 'button', a })), ...AXES.filter((a) => a.place === place).map((a) => ({ kind: 'axis', a })), { kind: 'reset' }];
}
const GREEN = [150, 240, 190], AMBER = [240, 200, 120], DIM = [110, 150, 130], WHITE = [225, 235, 230];
export function drawControls(ctx, ui, now) {
  backdrop(ctx, [4, 8, 10], 0.94);
  text(ctx, 'CONTROLS', 8, 6, GREEN);
  const tab = `${ui.place + 1}/${PLACES.length}  ${PLACES[ui.place][1]}`;
  text(ctx, tab, W - 8 - textWidth(tab), 6, AMBER);
  const list = rows(ui), vis = 15;
  if (ui.sel < ui.top) ui.top = ui.sel;
  if (ui.sel >= ui.top + vis) ui.top = ui.sel - vis + 1;
  list.slice(ui.top, ui.top + vis).forEach((r, k) => {
    const i = ui.top + k, y = 18 + k * 9, on = i === ui.sel;
    if (on) rect(ctx, [36, 70, 58], 4, y - 2, W - 8, 9, 0.9);
    const label = r.kind === 'invert' ? (onFoot(ui) ? 'INVERT Y ON FOOT (LOOK UP AND DOWN)' : 'INVERT Y FLYING (PITCH, AND THE MAP)') : r.kind === 'reset' ? 'RESET THIS PAGE TO THE DEFAULTS' : r.a.label.toUpperCase();
    text(ctx, label.slice(0, 44), 8, y, on ? WHITE : r.kind === 'axis' ? DIM : GREEN);
    let v = '';
    if (r.kind === 'invert') v = (onFoot(ui) ? controls.invertWalk : controls.invertFly) ? 'ON' : 'OFF';
    else if (r.kind === 'button') v = ui.wait && ui.wait.id === r.a.id ? 'PRESS...' : bindLabel(controls.bind[r.a.id]);
    else if (r.kind === 'axis') v = ui.wait && ui.wait.id === r.a.id ? 'MOVE A STICK...' : `${AXIS_NAMES[controls.axes[r.a.id]]}${controls.inv[r.a.id] ? ' INV' : ''}`;
    if (v) text(ctx, v, W - 8 - textWidth(v), y, ui.wait && ui.wait.id === (r.a && r.a.id) ? AMBER : on ? WHITE : AMBER);
  });
  const help = ui.wait
    ? (ui.wait.kind === 'axis' ? 'MOVE A STICK OR PULL A TRIGGER  (ESC OR WAIT TO CANCEL)' : 'PRESS A BUTTON; FOR A COMBO HOLD ONE OR TWO, THEN PRESS')
    : 'A CHANGE  BACK/DEL CLEAR  Y DEFAULT  X INVERT (AXES)  B CLOSE';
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
      setBinding(w.id, k(...w.order)); ui.wait = null; // the buttons held first are the modifiers

    }
    return null;
  }
  const nav = key || pad.nav() || (pad.tap(BTN.A) ? 'Enter' : pad.tap(BTN.B) || pad.tap(BTN.START) ? 'Escape' : pad.tap(BTN.Y) ? 'y' : pad.tap(BTN.X) ? 'x' : pad.tap(BTN.BACK) ? 'Delete' : null);
  if (!nav) return null;
  if (nav === 'ArrowUp') ui.sel = (ui.sel + list.length - 1) % list.length;
  else if (nav === 'ArrowDown') ui.sel = (ui.sel + 1) % list.length;
  else if (nav === 'ArrowLeft' || nav === 'ArrowRight') { ui.place = (ui.place + (nav === 'ArrowLeft' ? PLACES.length - 1 : 1)) % PLACES.length; ui.sel = 0; ui.top = 0; }
  else if (nav === 'Escape') return 'close';
  else if (nav === 'y' && r.a) { resetControls(r.a.id); }
  else if ((nav === 'Delete' || nav === 'Backspace') && r.a) { clearControl(r.a.id); }
  else if (nav === 'x' && r.kind === 'axis') { controls.inv[r.a.id] = !controls.inv[r.a.id]; saveControls(); }
  else if (nav === 'Enter' || nav === 'e' || nav === ' ') {
    if (r.kind === 'invert') { if (onFoot(ui)) controls.invertWalk = !controls.invertWalk; else controls.invertFly = !controls.invertFly; saveControls(); }
    else if (r.kind === 'reset') { const place = PLACES[ui.place][0]; for (const a of [...ACTIONS, ...AXES]) if (a.place === place) resetControls(a.id); }
    else ui.wait = { id: r.a.id, kind: r.kind, at: now, calm: false, order: [] };
  }
  return null;
}
