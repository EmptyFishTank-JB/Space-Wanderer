// A game controller, polled once a frame: sticks with a deadzone, the
// triggers' travel, which buttons are held and which were just pressed. The
// standard layout (Xbox and PlayStation pads both report it in a browser):
//
// The layout follows Elite Dangerous's as the player has it (A, B, X and Y as
// modifiers with the D-pad, the D-pad alone for power, RT fire, the bumpers on
// the throttle, RS free look, Y jump or gravity drive); controls.js has every
// binding, and the Controls screen (pause, then Controls) changes any of them.
export const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, LS: 10, RS: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const DEAD = 0.16;
/** A direction held in a list: the wait before it steps again, and then how often (ms). */
export const REPEAT_DELAY = 500, REPEAT_EVERY = 100;
const dz = (v) => (Math.abs(v) < DEAD ? 0 : ((Math.abs(v) - DEAD) / (1 - DEAD)) * Math.sign(v));

export const pad = {
  connected: false, id: '',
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
  poll() {
    const all = (globalThis.navigator && navigator.getGamepads && navigator.getGamepads()) || [];
    const gp = [...all].find((g) => g && g.connected);
    this.pressed = new Set(); this.released = new Set();
    if (!gp) { if (this.connected) this.held = new Set(); this.usedAsMod = new Set(); this.connected = false; this.lx = this.ly = this.rx = this.ry = this.lt = this.rt = 0; return; }
    if (!this.connected) this.justConnected = true;
    this.connected = true; this.id = gp.id;
    [this.lx, this.ly, this.rx, this.ry] = [0, 1, 2, 3].map((i) => dz(gp.axes[i] || 0));
    this.lt = gp.buttons[BTN.LT] ? gp.buttons[BTN.LT].value : 0;
    this.rt = gp.buttons[BTN.RT] ? gp.buttons[BTN.RT].value : 0;
    const now = new Set();
    gp.buttons.forEach((b, i) => { if (b && (b.pressed || b.value > 0.5)) now.add(i); });
    for (const m of [...this.usedAsMod]) if (!this.held.has(m)) this.usedAsMod.delete(m); // let go before last frame: done with
    for (const i of now) if (!this.held.has(i)) { this.pressed.add(i); this.pressedAt[i] = performance.now(); this.pressNo[i] = (this.pressNo[i] || 0) + 1; }
    for (const i of this.held) if (!now.has(i)) this.released.add(i);
    for (const b of this.pressed) for (const m of this.held) if (m !== b && now.has(m)) this.usedAsMod.add(m);
    this.held = now;
    const t = performance.now();
    this.repeat = new Set();
    for (const b of [BTN.UP, BTN.DOWN, BTN.LEFT, BTN.RIGHT]) {
      if (!now.has(b) || this.pressed.has(b)) continue;
      if (t - (this.pressedAt[b] ?? t) >= REPEAT_DELAY && t - (this.repeatAt[b] || 0) >= REPEAT_EVERY) { this.repeat.add(b); this.repeatAt[b] = t; }
    }
    // the left stick flicked: up, down, left or right, once per flick (and held there, again and again, as the D-pad)
    const dir = this.ly < -0.7 ? 'up' : this.ly > 0.7 ? 'down' : this.lx < -0.7 ? 'left' : this.lx > 0.7 ? 'right' : null;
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
