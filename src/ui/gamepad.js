// A game controller, polled once a frame: sticks with a deadzone, the
// triggers' travel, which buttons are held and which were just pressed. The
// standard layout (Xbox and PlayStation pads both report it in a browser):
//
// Walking the ship:  left stick walk, right stick look, A use (E), B down (Q),
//                    X crouch, Y deck plan, LT run, Back find the traveler, Start leave.
// Flying:            left stick pitch and roll, right stick yaw and up/down,
//                    RT/LT throttle up/down, A fire, B boost, X supercruise,
//                    Y target ahead, RB next target, LB nearest threat,
//                    D-pad up/left/right the navigation list, system map, galaxy map,
//                    D-pad down ask for a pad (or take over from the docking computer),
//                    Back hyperspace jump, left stick click
//                    gear, right stick click view, Start services (docked) or leave the seat.
// The rover:         left stick steer, RT drive, LT reverse, A brake, B stow at the ship.
// On foot:           left stick walk, right stick look, A jump, LT run, B back aboard.
// In a panel:        D-pad or left stick to move, A to choose, B to go back.
// The cameras:       Start walks the ship.
// These are the defaults: every one can be changed, to a button or a combo, on
// the Controls screen (pause, then Controls); see controls.js.
export const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, START: 9, LS: 10, RS: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const DEAD = 0.16;
const dz = (v) => (Math.abs(v) < DEAD ? 0 : ((Math.abs(v) - DEAD) / (1 - DEAD)) * Math.sign(v));

export const pad = {
  connected: false, id: '',
  lx: 0, ly: 0, rx: 0, ry: 0, lt: 0, rt: 0,
  held: new Set(), pressed: new Set(), released: new Set(),
  // the buttons held while another was pressed: a combo's modifier, which then doesn't count as a press of its own
  usedAsMod: new Set(),
  // a stick pushed hard one way counts as a press of that direction, for moving through lists
  stickDir: null,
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
    for (const i of now) if (!this.held.has(i)) this.pressed.add(i);
    for (const i of this.held) if (!now.has(i)) this.released.add(i);
    for (const b of this.pressed) for (const m of this.held) if (m !== b && now.has(m)) this.usedAsMod.add(m);
    this.held = now;
    // the left stick flicked: up, down, left or right, once per flick
    const dir = this.ly < -0.7 ? 'up' : this.ly > 0.7 ? 'down' : this.lx < -0.7 ? 'left' : this.lx > 0.7 ? 'right' : null;
    this.flick = dir && dir !== this.stickDir ? dir : null;
    this.stickDir = dir;
  },
  tap(b) { return this.pressed.has(b); },
  /** Use up a press, so nothing else this frame acts on it too. */
  consume(b) { this.pressed.delete(b); },
  down(b) { return this.held.has(b); },
  /** A direction for a list: the D-pad, or a flick of the left stick. */
  nav() {
    if (this.tap(BTN.UP) || this.flick === 'up') return 'ArrowUp';
    if (this.tap(BTN.DOWN) || this.flick === 'down') return 'ArrowDown';
    if (this.tap(BTN.LEFT) || this.flick === 'left') return 'ArrowLeft';
    if (this.tap(BTN.RIGHT) || this.flick === 'right') return 'ArrowRight';
    return null;
  },
};
