// A game controller, polled once a frame: sticks with a deadzone, the
// triggers' travel, which buttons are held and which were just pressed. The
// standard layout (Xbox and PlayStation pads both report it in a browser):
//
// The layout follows Elite Dangerous's as the player has it (A, B, X and Y as
// modifiers with the D-pad, the D-pad alone for power, RT fire, the bumpers on
// the throttle, RS free look, Y jump or gravity drive); controls.js has every
// binding, and the Controls screen (pause, then Controls) changes any of them.
export const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, LS: 10, RS: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
/** A direction held in a list: the wait before it steps again, and then how often (ms). */
export const REPEAT_DELAY = 500, REPEAT_EVERY = 100;

/** A stick's deadzone (inner) and saturation (outer): zero inside `inner`, full travel from `1 - outer` out. */
export const STICK = { inner: 0.16, outer: 0.04 };
/** A trigger's deadzone and saturation; as a button it presses at `on` and lets go below `off` (no chatter on a hold). */
export const TRIG = { inner: 0.06, outer: 0.02, on: 0.5, off: 0.4 };
/** STICK RESPONSE: the exponent on a stick's travel past the deadzone. LINEAR as the stick is; FINE gives more room near the middle. */
export const RESPONSE = { linear: 1, fine: 1.6 };
/** How long (ms) the active pad must have been idle before another pad's input takes over. Keeps two pads touched together from trading places. */
export const SWITCH_HOLD = 1500;
const clamp1 = (v) => Math.max(-1, Math.min(1, v));
/**
 * A stick, radially: the magnitude is found first, the deadzone taken off it, and the rest remapped to 0..1 (full at
 * 1 - outer), the direction kept. A diagonal is the same as a straight push of the same travel. Returns [x, y].
 */
export function stick(x, y, S = STICK) {
  x = Number.isFinite(x) ? x : 0; y = Number.isFinite(y) ? y : 0;
  const m = Math.hypot(x, y);
  if (m <= S.inner) return [0, 0];
  const t = Math.min(1, (m - S.inner) / (1 - S.inner - S.outer));
  return [clamp1((x / m) * t), clamp1((y / m) * t)];
}
/** A trigger's travel past its deadzone, 0..1. */
export const trig = (v, T = TRIG) => Math.max(0, Math.min(1, ((v || 0) - T.inner) / (1 - T.inner - T.outer)));
/**
 * What a stick (already past its radial deadzone) gives a function: the response curve on its travel (`curve` the
 * exponent: 1 linear, 1.6 fine), then, with `gate`, the square gate: the circle's rim stretched to the square's, so a corner
 * push reaches 1 on both axes (the ship's pitch and yaw; steering stays round). Straight pushes are the same either way.
 */
export function shape(x, y, { curve = 1, gate = false } = {}) {
  const m = Math.hypot(x, y);
  if (m < 1e-9) return [0, 0];
  const r = Math.min(1, m) ** curve, ux = x / m, uy = y / m, g = gate ? Math.max(Math.abs(ux), Math.abs(uy)) : 1;
  return [clamp1((ux * r) / g), clamp1((uy * r) / g)];
}
/** A list's flick direction for a stick: the dominant axis once pushed hard (so a 45-degree push doesn't flicker between two). */
const flickDir = (x, y) => (Math.hypot(x, y) <= 0.7 ? null : Math.abs(y) >= Math.abs(x) ? (y < 0 ? 'up' : 'down') : x < 0 ? 'left' : 'right');
/** Whether a browser pad reports the standard layout the BTN indices assume. A pad object with no `mapping` at all (a test's) counts as standard. */
export const isStandard = (gp) => !!gp && (gp.mapping === 'standard' || gp.mapping === undefined);
/** The notice for a pad whose layout isn't the standard one. */
export const LAYOUT_NOTICE = 'CONTROLLER LAYOUT NOT RECOGNIZED: SEE CONTROLS';
/** What one pad reports this poll, in the game's terms: the sticks, triggers and the buttons held. `st` is the pad's own memory (rest values, trigger latches). */
function readPad(gp, st) {
  const std = isStandard(gp), ax = gp.axes || [];
  // a pad with another layout: the axes are read only if there are four, and one resting far from 0 (a trigger exposed as an axis at -1) is ignored
  if (!st.rest) st.rest = [0, 1, 2, 3].map((i) => (ax[i] || 0));
  const a = [0, 1, 2, 3].map((i) => (std ? ax[i] || 0 : ax.length >= 4 && Math.abs(st.rest[i]) <= 0.5 ? ax[i] || 0 : 0));
  const [lx, ly] = stick(a[0], a[1]), [rx, ry] = stick(a[2], a[3]);
  const val = (i) => (gp.buttons && gp.buttons[i] ? gp.buttons[i].value || 0 : 0);
  const lt = trig(val(BTN.LT)), rt = trig(val(BTN.RT));
  const now = new Set();
  (gp.buttons || []).forEach((b, i) => {
    if (!b) return;
    if (i === BTN.LT || i === BTN.RT) { // a trigger as a button: pressed at TRIG.on, held down to TRIG.off
      const v = i === BTN.LT ? lt : rt;
      st.trigOn[i] = v >= TRIG.on || (!!st.trigOn[i] && v >= TRIG.off);
      if (st.trigOn[i] || b.pressed) now.add(i);
    } else if (b.pressed || b.value > 0.5) now.add(i);
  });
  return { lx, ly, rx, ry, lt, rt, buttons: now, std, m: Math.max(Math.hypot(lx, ly), Math.hypot(rx, ry)) };
}


export const pad = {
  connected: false, id: '',
  // the active pad: its Gamepad.index (-1 for none), its mapping string, whether it's the standard layout, and how many are connected
  index: -1, mapping: '', standard: true, count: 0,
  // pads the player chose to use although their layout isn't the standard one, by pad id (kept with the controls); eligible beside a standard pad
  trust: {},
  /** The layout notice to show (once per pad id per session), taken and cleared by whatever shows it. */
  notice: null, noticed: new Set(),
  /** Called on any connect or switch of the active pad (controls.js clears what it holds for the old pad). */
  onReset: null,
  lx: 0, ly: 0, rx: 0, ry: 0, lt: 0, rt: 0,
  held: new Set(), pressed: new Set(), released: new Set(),
  // the buttons held while another was pressed: a combo's modifier, which then doesn't count as a press of its own
  usedAsMod: new Set(),
  pressedAt: {}, // when each button was last pressed (ms), to tell one press from the next
  pressNo: {}, // and how many times it's been pressed (one press from the next, even within a millisecond)
  // a stick pushed hard one way counts as a press of that direction, for moving through lists
  stickDir: null,
  // a D-pad direction (or the stick) held in a list: after REPEAT_DELAY it steps again every REPEAT_EVERY (ms); only
  // what reads lists (nav, and the menus' bindings through controls.js's tapNav) takes these, not the D-pad's own functions
  repeat: new Set(), repeatAt: {}, stickAt: 0, stickRepAt: 0,
  // per pad (by index): what it held and where its sticks were last poll, when it was last used, its rest axes
  states: new Map(),
  // after a connect or a switch, no press counts until the new pad has reported every button up
  latch: false,
  /** Whether a pad may be the active one: a standard layout always; another only when no standard pad is connected, or the player said USE ANYWAY. */
  eligible(gp, anyStandard) { return isStandard(gp) || !anyStandard || !!this.trust[gp.id]; },
  /** Whether the active pad's layout is one the game doesn't know (the buttons are named by position, the Controls screen offers USE ANYWAY). */
  get unknownLayout() { return this.connected && !this.standard; },
  poll(now = performance.now()) {
    const all = (globalThis.navigator && navigator.getGamepads && navigator.getGamepads()) || [];
    const list = [...all].filter((g) => g && g.connected);
    this.count = list.length;
    this.pressed = new Set(); this.released = new Set();
    // each connected pad's reading and whether it was used this poll (a button newly down, a stick newly pushed hard); a pad that went away is forgotten
    const seen = new Set(), rd = new Map();
    list.forEach((gp, n) => {
      const idx = Number.isInteger(gp.index) ? gp.index : n;
      seen.add(idx);
      let st = this.states.get(idx);
      if (!st || st.id !== gp.id) { st = { id: gp.id, buttons: new Set(), m: 0, at: -Infinity, rest: null, trigOn: {} }; this.states.set(idx, st); }
      const r = readPad(gp, st);
      const act = [...r.buttons].some((b) => !st.buttons.has(b)) || (r.m >= 0.5 && st.m < 0.5);
      if (act) st.at = now;
      st.buttons = r.buttons; st.m = r.m;
      rd.set(idx, { gp, idx, st, r, act });
    });
    for (const idx of [...this.states.keys()]) if (!seen.has(idx)) this.states.delete(idx);
    if (!list.length) {
      if (this.connected) this.held = new Set();
      this.usedAsMod = new Set(); this.connected = false; this.index = -1; this.latch = false;
      this.lx = this.ly = this.rx = this.ry = this.lt = this.rt = 0; this.flick = null; this.stickDir = null;
      return;
    }
    // which pad is the active one: the kept one while it's there and eligible; otherwise (gone, or ineligible) the most recently used;
    // another pad takes over only when it's used while the kept one has been idle a while (so two pads touched together don't trade places)
    const anyStd = list.some(isStandard), ok = [...rd.values()].filter((x) => this.eligible(x.gp, anyStd));
    let pick = this.connected ? rd.get(this.index) : null;
    if (pick && !this.eligible(pick.gp, anyStd)) pick = null;
    if (!pick) pick = ok.reduce((b, x) => (!b || x.st.at > b.st.at ? x : b), null);
    else if (!pick.act && now - pick.st.at > SWITCH_HOLD) { const o = ok.find((x) => x.idx !== pick.idx && x.act); if (o) pick = o; }
    const gp = pick.gp, r = pick.r;
    if (!this.connected || pick.idx !== this.index) {
      this.index = pick.idx;
      this.held = new Set(); this.usedAsMod = new Set(); this.repeat = new Set(); this.repeatAt = {}; this.stickDir = null; this.flick = null;
      this.justConnected = true; this.latch = r.buttons.size > 0;
      if (this.onReset) this.onReset();
    }
    this.connected = true; this.id = gp.id; this.mapping = gp.mapping === undefined ? 'standard' : gp.mapping; this.standard = r.std;
    if (!r.std && !this.noticed.has(gp.id)) { this.noticed.add(gp.id); this.notice = LAYOUT_NOTICE; }
    if (this.latch) {
      // the new pad reports a button down (the one that woke it, a stuck D-pad): nothing counts until all are up
      if (r.buttons.size === 0) this.latch = false;
      this.lx = this.ly = this.rx = this.ry = this.lt = this.rt = 0; this.flick = null;
      return;
    }
    [this.lx, this.ly, this.rx, this.ry, this.lt, this.rt] = [r.lx, r.ly, r.rx, r.ry, r.lt, r.rt];
    const set = r.buttons;
    for (const m of [...this.usedAsMod]) if (!this.held.has(m)) this.usedAsMod.delete(m); // let go before last frame: done with
    for (const i of set) if (!this.held.has(i)) { this.pressed.add(i); this.pressedAt[i] = now; this.pressNo[i] = (this.pressNo[i] || 0) + 1; }
    for (const i of this.held) if (!set.has(i)) this.released.add(i);
    for (const b of this.pressed) for (const m of this.held) if (m !== b && set.has(m)) this.usedAsMod.add(m);
    this.held = set;
    const t = now;
    this.repeat = new Set();
    for (const b of [BTN.UP, BTN.DOWN, BTN.LEFT, BTN.RIGHT]) {
      if (!set.has(b) || this.pressed.has(b)) continue;
      if (t - (this.pressedAt[b] ?? t) >= REPEAT_DELAY && t - (this.repeatAt[b] || 0) >= REPEAT_EVERY) { this.repeat.add(b); this.repeatAt[b] = t; }
    }
    // the left stick flicked: up, down, left or right, once per flick (and held there, again and again, as the D-pad)
    const dir = flickDir(this.lx, this.ly);
    this.flick = dir && dir !== this.stickDir ? dir : null;
    if (this.flick) this.stickAt = t;
    else if (dir && t - this.stickAt >= REPEAT_DELAY && t - this.stickRepAt >= REPEAT_EVERY) { this.flick = dir; this.stickRepAt = t; }
    this.stickDir = dir;
  },
  tap(b) { return this.pressed.has(b); },
  /** Use up a press, so nothing else this frame acts on it too. */
  consume(b) { this.pressed.delete(b); },
  down(b) { return this.held.has(b); },
  /** A press for a list: just pressed, or held long enough to step again. */
  tapRep(b) { return this.pressed.has(b) || this.repeat.has(b); },
  /** A direction for a list: the D-pad, or a flick of the left stick (held: once, then again and again). */
  nav() {
    if (this.tapRep(BTN.UP) || this.flick === 'up') return 'ArrowUp';
    if (this.tapRep(BTN.DOWN) || this.flick === 'down') return 'ArrowDown';
    if (this.tapRep(BTN.LEFT) || this.flick === 'left') return 'ArrowLeft';
    if (this.tapRep(BTN.RIGHT) || this.flick === 'right') return 'ArrowRight';
    return null;
  },
};
