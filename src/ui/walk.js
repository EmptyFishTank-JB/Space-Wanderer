// Walk the ship: a first-person mode in the observation window. W (or the
// camera menu) steps in; Esc steps back out to the cameras. WASD or the arrow
// keys walk, the mouse looks (click to capture it), Shift runs, C crouches,
// E opens and shuts doors and shutters and climbs up ladders, the lift and
// through duct grilles, Q climbs down, H sets every shutter at once, G goes
// to wherever the traveler is, P shows the deck plan. On a touch screen: a
// stick on the left, drag on the right to look, buttons for the rest.
// Only a viewer: the walk never changes the simulation.
import { gameLog } from '../flight/msglog.js'; // (what the walk says goes in the message log: the HUD's message panel draws it)
import { buildWorld, doorNear, roomPoint, roomLocal } from '../walk/world.js';
import { stepLifts, liftNear, callLift, sendLift, nextStop } from '../walk/lift.js';
import { Walker } from '../walk/walker.js';
import { WalkView } from '../walk/render.js';
import { setShut, setAllShut, isShut, manualShut } from '../render/shutters.js';
import { pad as gpad } from './gamepad.js';
import { promptOf, tap, held, axis, controls, keyActions, keyHeld, helpFor, comboHud, drawComboHud, wheelY } from './controls.js';
import * as UI from '../render/ui.js';

const STYLE = `
body.walking #feed { cursor: crosshair; }
body.walking .boot-status.hint { display: none; }
.walk-touch { position: fixed; inset: 0; pointer-events: none; z-index: 9; display: none; font: 11px ui-monospace, Menlo, Consolas, monospace; }
body.walking.touch .walk-touch { display: block; }
body.walking.touch.gamepad .walk-touch { display: none; } /* a controller connected: the touch controls out of the way */
body.walking.touch.paused .walk-touch { display: none; } /* the game held still under a menu (the main menu, the pause screen and the screens off them; the flight sets body.paused): the menu's own taps reach it */
.walk-touch .stick { position: absolute; left: 18px; bottom: 18px; width: 120px; height: 120px; border-radius: 50%; border: 1px solid rgba(150, 240, 190, 0.35); background: rgba(0, 0, 0, 0.25); pointer-events: auto; touch-action: none; }
.walk-touch .knob { position: absolute; left: 40px; top: 40px; width: 40px; height: 40px; border-radius: 50%; background: rgba(150, 240, 190, 0.35); }
.walk-touch .look { position: absolute; right: 0; top: 0; width: 55%; height: 100%; pointer-events: auto; touch-action: none; }
.walk-touch .btns { position: absolute; right: 14px; top: 50%; transform: translateY(-50%); display: grid; grid-template-columns: repeat(3, 46px); gap: 8px; pointer-events: auto; }
.walk-touch button { all: unset; text-align: center; padding: 12px 0; color: rgba(220, 240, 230, 0.85); border: 1px solid rgba(150, 240, 190, 0.35); background: rgba(0, 0, 0, 0.45); border-radius: 6px; }
`;

export function mountWalk({ canvas, data, ship3d, onChange = () => {}, currentRoom = null, wanderer = true }) {
  // wanderer: the voyage of old, with its traveler aboard (?wanderer). Without it, the game alone: nobody of the
  // sim's walks the ship (the traveler, the voyage's passengers and prisoners), and nothing here looks for them
  // a flight (src/ui/pilot.js) plugs in here: what E and Q can do at the helm and the vehicles, what's outside the windows, and the frame while flying
  // leave: asked before stepping out to the cameras; true means it took over (the game pauses instead)
  const hooks = { actions: null, outside: null, hull: null, flying: () => false, frame: null, tick: null, leave: null,
    // on a job in a site (src/ui/infiltrate.js): the weapon's buttons, the HUD drawn over the view, and whether you can move at all
    combat: null, overlay: null, picture: null, frozen: () => false };
  const COMBAT = ['walk.fire', 'walk.throw', 'walk.reload', 'walk.arm', 'walk.grenade', 'walk.medkit'];
  // an E held at something that takes a while (a lock to bypass, a terminal to spike): { label, need (s), t, run }
  let holding = null, holdDone = false, mouseFire = false;
  // the places you can walk: the ship, and (docked) a station's concourse; each its own world, walker and view
  let world = buildWorld(ship3d, data);
  let walker = new Walker(world);
  let view = new WalkView(world, data);
  view.noTraveler = !wanderer;
  const places = { ship: { world, walker, view } };
  let place = 'ship';
  /** Walk somewhere else: a layout (the 3D layout's own form) built once and kept. */
  /** A place built (its world, walker and view) and kept, not walked into: setPlace finds it made (the concourse made ahead while docked, src/ui/pilot/onfoot.js prefetch). */
  function buildPlace(name, layout) {
    if (!places[name]) {
      const w = buildWorld(layout, data);
      w.npcs = layout.npcs || []; w.noHull = true; w.label = layout.name;
      places[name] = { world: w, walker: new Walker(w), view: new WalkView(w, data) };
      places[name].view.noTraveler = !wanderer;
      places[name].view.escLabel = places.ship.view.escLabel;
    }
    return places[name];
  }
  function setPlace(name, layout = null) {
    buildPlace(name, layout);
    places[place].walker = walker;
    ({ world, walker, view } = places[name]);
    place = name;
    view.helpUntil = 0;
    return places[name];
  }
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);
  let on = false, placed = false, lastSim = 'corridor_aft', state = null, sprint = false;
  const keys = new Set();
  let look = [0, 0];
  const touch = { move: [0, 0], look: null };

  const say = (text, secs = 2.5) => { gameLog.push(text, { src: 'walk', ttl: secs }); }; // (the message panel shows it, at least secs: src/flight/msgpanel.js)
  const nearTraveler = (s) => {
    const tr = s.traveler, r = world.rooms[tr.pos.room];
    if (!r) { walker.place('bridge', null, null, 0); return false; }
    // a couple of meters along the room from them, turned to face them
    const at = roomPoint(r, tr.pos.x, 0.95);
    const off = tr.pos.x + 2 < r.len - 0.5 ? 2 : -2;
    const me = roomPoint(r, tr.pos.x + off, 1.6);
    walker.place(r.id, me[0], me[1]);
    walker.yaw = Math.atan2(at[1] - walker.y, at[0] - walker.x);
    walker.pitch = -0.08;
    return true;
  };

  /** Stand in the room a camera was showing: beside the traveler if they're in it, else mid-room facing its back wall, as the camera looks. */
  function placeInRoom(roomId, s) {
    const r = world.rooms[roomId];
    if (!r) return false;
    if (s && s.traveler.pos.room === roomId) return nearTraveler(s);
    const depth = r.axis[0] !== 0 ? r.y[1] - r.y[0] : r.x[1] - r.x[0];
    const at = roomPoint(r, r.len / 2, depth * 0.7), wall = roomPoint(r, r.len / 2, 0);
    walker.place(r.id, at[0], at[1]);
    walker.yaw = Math.atan2(wall[1] - walker.y, wall[0] - walker.x);
    walker.pitch = -0.05;
    return true;
  }

  function enter(s) {
    if (on) return;
    on = true;
    document.body.classList.add('walking');
    // into the room the camera was showing; from a hull or helmet camera, beside the traveler the first time
    const room = currentRoom && currentRoom();
    if (room && world.rooms[room] && placeInRoom(room, s)) placed = true;
    else if (!placed && s) { if (wanderer) nearTraveler(s); else walker.place('bridge'); placed = true; }
    onChange(true); // (no help on its own: its key shows it)
  }
  function exit(force = false) {
    if (!on) return false;
    if (!force && hooks.leave && hooks.leave()) return 'held';
    on = false;
    keys.clear();
    document.body.classList.remove('walking');
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    onChange(false);
    return true;
  }

  // ── the things in reach: what E and Q would do right now ──
  function windowAhead() {
    const r = walker.mode === 'room' && walker.room;
    if (!r) return null;
    const f = [Math.cos(walker.pitch) * Math.cos(walker.yaw), Math.cos(walker.pitch) * Math.sin(walker.yaw), Math.sin(walker.pitch)];
    const eye = walker.eye;
    let best = null, bd = 0.82;
    const consider = (id, name, c) => {
      const d = [c[0] - eye[0], c[1] - eye[1], c[2] - eye[2]], L = Math.hypot(...d);
      if (L > 7) return;
      const cos = (d[0] * f[0] + d[1] * f[1] + d[2] * f[2]) / L;
      if (cos > bd) { bd = cos; best = { id, name }; }
    };
    for (const b of r.bays) {
      const pts = b.glass.flat(), c = [0, 1, 2].map((i) => pts.reduce((a, p) => a + p[i], 0) / pts.length);
      if (b.kind === 'well' && Math.hypot(c[0] - eye[0], c[1] - eye[1]) < 2.2 && walker.pitch > 0.35) { if (!best || bd < 0.99) { best = { id: b.win, name: b.name }; bd = 0.99; } continue; }
      consider(b.win, b.name, c);
    }
    for (const w of r.walls) for (const o of r.openings[w.side]) if (o.win) { const s = (o.s0 + o.s1) / 2; consider(o.win.id, o.win.name, [w.a[0] + w.dir[0] * s, w.a[1] + w.dir[1] * s, r.z[0] + (o.z0 + o.z1) / 2]); }
    return best;
  }
  const roomName = (id) => world.rooms[id].name.toUpperCase();
  /** What E and Q would do right now, best first: a door you're looking at, the way up or down you're standing at, the shutters ahead, a door beside you. */
  function actions(s) {
    if (walker.busy) return [];
    const out = hooks.actions ? hooks.actions(s, walker) : [];
    const lk = view.look;
    // the lift: call it at a landing, open it if it's here; inside, pick a deck
    const ln = liftNear(world, walker);
    if (ln) {
      const car = ln.car, deckOf = (i) => world.decks[car.stops[i].deck].name.toUpperCase();
      if (ln.inside) {
        for (const [key, dir] of [['E', 'up'], ['Q', 'down']]) {
          const i = nextStop(car, dir);
          if (i !== null && !car.moving) out.push({ key, label: `LIFT ${dir.toUpperCase()} TO ${deckOf(i)}`, run: () => { sendLift(car, i); say(`Lift: ${deckOf(i).toLowerCase()}`); } });
        }
        if (car.moving) out.push({ key: 'E', label: `RIDING TO ${deckOf(car.target)}`, run: () => {} });
      } else if (!car.moving && car.at === ln.stop && car.doors < 0.5) out.push({ key: 'E', label: 'OPEN THE LIFT', run: () => callLift(car, ln.stop) });
      else if (car.at !== ln.stop || car.moving) out.push({ key: 'E', label: car.target === ln.stop ? 'LIFT ON ITS WAY' : 'CALL THE LIFT', run: () => { callLift(car, ln.stop); say('Lift called'); } });
    }
    // a cell, an enclosure, the vault or a stall: its door
    const sp = walker.mode === 'room' && walker.room && spaceAhead();
    if (sp) {
      const held = wanderer && (s.space.prisoners || []).some((p) => p.state === 'held' && p.cell === sp.id && walker.room.id === 'brig');
      if (sp.kind === 'cell' && held) out.push({ key: 'E', label: `${sp.name.toUpperCase()}: LOCKED`, run: () => say(`${sp.name}: locked. Someone is held in it.`) });
      else if (sp.kind === 'enclosure') out.push({ key: 'E', label: `${sp.name.toUpperCase()}: SEALED`, run: () => say(`${sp.name}: sealed, with its own air. It opens from the bio lab's side.`) });
      else out.push({ key: 'E', label: `${sp.wantOpen ? 'SHUT' : 'OPEN'} ${sp.name.toUpperCase()}`, run: () => { sp.wantOpen = !sp.wantOpen; } });
    }
    // a bay hatch overhead or underfoot: the drone launch hatch's inner hatch opens; the others are for vehicles
    const bh = lk && lk.kind === 'bayhatch' && lk.dist < 4 ? lk.hatch : null;
    if (bh) {
      if (bh.id === 'drone_hatch') out.push({ key: 'E', label: `${bh.wantOpen ? 'SHUT' : 'OPEN'} THE INNER LAUNCH HATCH`, run: () => { bh.wantOpen = !bh.wantOpen; say(bh.wantOpen ? 'Inner hatch open: up the tube, the outer hatch is shut.' : 'Inner hatch shut'); } });
      else out.push({ key: 'E', label: `${bh.name.toUpperCase()}: SHUT`, run: () => say(`${bh.name}: opened from the vehicle's controls, not by hand.`) });
    }
    const doorLabel = (d) => `${d.locked ? 'LOCKED:' : d.wantOpen ? 'SHUT' : 'OPEN'} DOOR TO ${roomName(walker.room && d.a === walker.room.id ? d.b : d.a)}`;
    const door = (d) => ({ key: 'E', label: doorLabel(d), run: () => { if (d.locked) { say('Locked.'); return; } d.wantOpen = !d.wantOpen; } });
    if (walker.mode === 'room' && lk && lk.kind === 'door' && lk.dist < 2.6) out.push(door(lk.door));
    for (const x of walker.exits()) {
      const key = x.dir === 'up' ? 'E' : 'Q';
      let label;
      if (x.sealed) label = 'LIFEBOAT HATCH (SEALED)';
      else if (x.shaft) label = `${x.shaft.kind === 'lift' ? 'LIFT' : 'CLIMB'} ${x.dir.toUpperCase()} TO ${roomName(x.to)}`;
      else if (x.grille && walker.mode === 'room') label = `${x.dir === 'up' ? 'UP' : 'DOWN'} INTO THE DUCT`;
      else if (x.grille) label = `OUT INTO ${roomName(x.to)}`;
      else if (x.vent) label = `RUNGS ${x.dir.toUpperCase()} TO ${world.ducts.find((q) => q.id === x.duct).name.toUpperCase()}`;
      out.push({ key, label, run: () => { if (walker.go(x.dir) === 'sealed') say('The lifeboat hatch is sealed: it opens only to abandon ship.'); } });
    }
    const w = !world.noHull && windowAhead(); // a place of its own (a concourse, a small ship's rooms) has no shutters to work
    if (w) out.push({ key: 'E', label: `${isShut(s, w.id) ? 'OPEN' : 'CLOSE'} SHUTTERS${manualShut(w.id) !== undefined ? ' (BY HAND)' : ' (AUTO)'}`, run: () => { const shut = !isShut(s, w.id); setShut(w.id, shut); say(`${w.name}: shutters ${shut ? 'closing' : 'opening'}`); } });
    const near = walker.mode === 'room' && doorNear(world, walker.deck, walker.x, walker.y, walker.yaw);
    if (near && !out.some((o) => o.label === doorLabel(near))) out.push(door(near));
    return out;
  }
  /** The enclosed space whose door is ahead (or that you're standing in), within reach. */
  function spaceAhead() {
    const r = walker.room;
    const lk = view.look;
    if (lk && lk.kind === 'space' && lk.dist < 2.6) return lk.space;
    for (const sp of r.spaces) {
      const l = roomLocal(r, walker.x, walker.y);
      if (l.u > sp.u[0] - 0.4 && l.u < sp.u[1] + 0.4 && l.d < sp.d[1] + 1.0) return sp;
    }
    return null;
  }
  function prompts(s) {
    if (walker.busy) return [walker.move.kind === 'lift' ? 'RIDING THE LIFT' : walker.move.kind === 'grille' ? 'THROUGH THE GRILLE' : 'CLIMBING'];
    const acts = actions(s);
    const e = acts.find((a) => a.key === 'E'), q = acts.find((a) => a.key === 'Q');
    // (each names its key, or with a controller connected its button)
    const E = promptOf('walk.use', 'E'), Q = promptOf('walk.down', 'Q'), C = promptOf('walk.crouch', 'C');
    const eText = e && (e.hold ? (holding && holding.label === e.label ? `${e.label} ${Math.round((holding.t / holding.need) * 100)}%` : `${E} (HOLD) ${e.label}`) : `${E} ${e.label}`);
    return [eText, q && `${Q} ${q.label}`, walker.crouch ? `${C} STAND UP` : walker.mode === 'duct' ? 'CRAWLING' : null].filter(Boolean).map((x) => x.slice(0, 46));
  }
  function act(s, key) {
    const a = actions(s).find((x) => x.key === key);
    if (a && !a.hold) a.run(); // (one that takes holding is done each frame while E stays down)
  }
  /** E held at something that takes a while: keep at it while the same thing is first in reach, done when it's done; let go and it stops. */
  function holdStep(s, dt) {
    const down = keyHeld('walk.use', keys) || held('walk.use');
    if (!down) { holding = null; holdDone = false; return; }
    if (holdDone || walker.busy) return;
    const a = actions(s).find((x) => x.key === 'E');
    if (!a || !a.hold) { holding = null; return; }
    if (!holding || holding.label !== a.label) holding = { label: a.label, need: a.hold, t: 0 };
    holding.t += dt;
    if (holding.t >= holding.need) { holding = null; holdDone = true; a.run(); }
  }
  function allShutters(s) {
    // auto → all closed by hand → all open by hand → back to auto
    const ids = view.windowIds;
    const st = ids.every((id) => manualShut(id) === true) ? 'closed' : ids.every((id) => manualShut(id) === false) ? 'open' : 'auto';
    if (st === 'auto') { setAllShut(ids, true); say('All shutters: closed by hand'); }
    else if (st === 'closed') { setAllShut(ids, false); say('All shutters: open by hand'); }
    else { setAllShut(ids, null); say('All shutters: automatic (the ship closes them in gravitational cruise, hyperspace and scooping)', 4); }
    void s;
  }

  // ── input ──
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (!on) { if ((e.key === 'w' || e.key === 'W') && state) enter(state); return; }
    if (hooks.flying()) return; // the flight has the keys
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' ', 'Tab'].includes(k)) e.preventDefault();
    keys.add(k);
    if (k === 'Shift') keys.add('shift');
    if (e.repeat) return;
    // what the key does, through its bindings (controls.js): Shift+it first, if that's bound
    const ids = new Set(e.shiftKey && k !== 'Shift' ? keyActions('walk', `shift+${k}`) : []);
    if (!ids.size) for (const id of keyActions('walk', k)) ids.add(id);
    // the pause screen takes this key: nothing else should act on it
    if (ids.has('walk.pause') && exit() === 'held') { keys.clear(); e.stopImmediatePropagation(); return; }
    if (ids.has('walk.use')) act(state, 'E');
    if (ids.has('walk.down')) act(state, 'Q');
    if (ids.has('walk.crouch')) walker.toggleCrouch();
    if (ids.has('walk.plan')) view.mapOn = !view.mapOn;
    if (ids.has('walk.shutters')) allShutters(state);
    if (ids.has('walk.find') && wanderer) { if (place !== 'ship') say('The traveler is aboard the ship'); else if (nearTraveler(state)) say('Beside the traveler'); else say('The traveler is not aboard: the bridge'); }
    if (ids.has('walk.help')) { const t0 = performance.now() / 1000; view.helpUntil = t0 < view.helpUntil ? 0 : t0 + 9; } // (again: put away)
    if (ids.has('walk.run')) sprint = !sprint;
    if (hooks.combat) for (const id of COMBAT) if (ids.has(id)) hooks.combat(id);
  });
  window.addEventListener('keyup', (e) => { const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; keys.delete(k); if (k === 'Shift') keys.delete('shift'); });
  window.addEventListener('blur', () => keys.clear());
  // (not while a menu or a map is open: the cursor's needed there, controller or not)
  canvas.addEventListener('click', () => { if (on && !(hooks.menuOpen && hooks.menuOpen()) && document.pointerLockElement !== canvas && !matchMedia('(pointer: coarse)').matches && canvas.requestPointerLock) canvas.requestPointerLock(); });
  // without pointer lock (or before it's granted): drag to look
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    if (on && e.pointerType === 'mouse') drag = [e.clientX, e.clientY];
    // with the mouse captured, the left button fires (on a job, with a weapon out)
    if (on && hooks.combat && e.button === 0 && document.pointerLockElement === canvas) { mouseFire = true; hooks.combat('walk.fire'); }
  });
  window.addEventListener('pointerup', () => { drag = null; mouseFire = false; });
  window.addEventListener('mousemove', (e) => {
    if (!on || hooks.flying()) return;
    const sens = 0.0026;
    const iy = controls.invertWalk ? -1 : 1;
    if (document.pointerLockElement === canvas) { look[0] += e.movementX * sens; look[1] -= e.movementY * sens * iy; }
    else if (drag) { look[0] += (e.clientX - drag[0]) * sens * 1.4; look[1] -= (e.clientY - drag[1]) * sens * 1.4 * iy; drag = [e.clientX, e.clientY]; }
  });

  // touch: a stick, a look pad, buttons
  const pad = document.createElement('div');
  pad.className = 'walk-touch';
  pad.innerHTML = `<div class="look"></div><div class="stick"><div class="knob"></div></div><div class="btns"><button data-k="e">E</button><button data-k="q">Q</button><button data-k="c">C</button><button data-k="p">MAP</button>${wanderer ? '<button data-k="g">FIND</button>' : ''}<button data-k="x">EXIT</button></div>`;
  document.body.appendChild(pad);
  if (matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
  const stick = pad.querySelector('.stick'), knob = pad.querySelector('.knob'), lookPad = pad.querySelector('.look');
  const stickAt = (e) => { const r = stick.getBoundingClientRect(); let x = (e.clientX - r.left - 60) / 50, y = (e.clientY - r.top - 60) / 50; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } touch.move = [-y, x]; knob.style.left = `${40 + x * 40}px`; knob.style.top = `${40 + y * 40}px`; };
  stick.addEventListener('pointerdown', (e) => { stick.setPointerCapture(e.pointerId); stickAt(e); });
  stick.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch') stickAt(e); });
  stick.addEventListener('pointerup', () => { touch.move = [0, 0]; knob.style.left = '40px'; knob.style.top = '40px'; });
  lookPad.addEventListener('pointerdown', (e) => { lookPad.setPointerCapture(e.pointerId); touch.look = [e.clientX, e.clientY]; });
  lookPad.addEventListener('pointermove', (e) => { if (!touch.look) return; look[0] += (e.clientX - touch.look[0]) * 0.006; look[1] -= (e.clientY - touch.look[1]) * 0.006; touch.look = [e.clientX, e.clientY]; });
  lookPad.addEventListener('pointerup', () => { touch.look = null; });
  pad.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    const k = b.dataset.k;
    if (hooks.flying()) return;
    if (k === 'x') exit(); else if (k === 'e') act(state, 'E'); else if (k === 'q') act(state, 'Q'); else if (k === 'c') walker.toggleCrouch(); else if (k === 'p') view.mapOn = !view.mapOn; else if (k === 'g' && wanderer) nearTraveler(state);
  }));

  return {
    get on() { return on; },
    world, walker, view, hooks, say, setPlace, buildPlace, hasPlace: (name) => !!places[name], placeOf: (name) => places[name] || null, get holding() { return holding; },
    get place() { return place; }, get here() { return places[place]; },
    enter: (s) => enter(s || state), exit, toggle: (s) => (on ? exit(true) : enter(s || state)),
    /** A different ship to walk (the tester's staged scenes): start again beside the traveler. */
    reset(s) { state = s; placed = false; if (on && s) { nearTraveler(s); placed = true; } },
    /** Keep a handle on the live state (for W to step in before the first walking frame). */
    see(s) { state = s; },
    /** One frame: move, then draw into the 320×180 framebuffer. */
    frame(ctx, m) {
      state = m.state;
      const dt = Math.min(0.1, m.dt || 0);
      if (hooks.tick) hooks.tick(dt, m);
      // with a controller connected, the touch screen's controls step aside (and come back if it goes)
      if (document.body.classList.contains('gamepad') !== gpad.connected) document.body.classList.toggle('gamepad', gpad.connected);
      if (hooks.flying()) { keys.clear(); look = [0, 0]; hooks.frame(ctx, { ...m, dt }); return; }
      const k = (n) => keys.has(n);
      // a controller, through its bindings (controls.js): by default the left stick walks, the right looks, and the buttons do what E, Q, C, P, H, G and Esc do
      if (gpad.connected) {
        look = [look[0] + axis('walk.lookX') * 2.4 * dt, look[1] - axis('walk.lookY') * 1.8 * dt];
        if (tap('walk.use')) act(state, 'E');
        if (tap('walk.down')) act(state, 'Q');
        if (tap('walk.crouch')) walker.toggleCrouch();
        if (tap('walk.plan')) view.mapOn = !view.mapOn;
        if (tap('walk.shutters') && place === 'ship') allShutters(state);
        if (tap('walk.help')) { const t0 = performance.now() / 1000; view.helpUntil = t0 < view.helpUntil ? 0 : t0 + 9; }
        if (tap('walk.find') && place === 'ship' && wanderer) nearTraveler(state);
        if (tap('walk.pause')) { exit(); return; }
        if (tap('walk.run')) sprint = !sprint; // a toggle, as Elite's on foot; stopping ends it
        if (hooks.combat) for (const id of COMBAT) if (id !== 'walk.fire' && tap(id)) hooks.combat(id);
      }
      // the trigger, held: the weapon fires as fast as it can
      if (hooks.combat && (mouseFire || keyHeld('walk.fire', keys) || held('walk.fire'))) hooks.combat('walk.fire', true);
      holdStep(m.state, dt);
      // the keyboard, through its bindings: by default WASD and the arrows walk and turn, Shift runs
      const kv = (plus, minus) => (keyHeld(plus, keys) ? 1 : 0) - (keyHeld(minus, keys) ? 1 : 0);
      const fwd = kv('walk.kFwd', 'walk.kBack') + touch.move[0] - axis('walk.moveY');
      const side = kv('walk.kRight', 'walk.kLeft') + touch.move[1] + axis('walk.moveX');
      const turn = kv('walk.kTurnRight', 'walk.kTurnLeft') * 1.9;
      if (Math.hypot(fwd, side) < 0.2) sprint = false;
      const still = hooks.frozen() || !!holding; // (down, or busy at a lock: you don't walk off)
      walker.step(dt, { fwd: still ? 0 : Math.max(-1, Math.min(1, fwd)), side: still ? 0 : Math.max(-1, Math.min(1, side)), run: keyHeld('walk.kRun', keys) || sprint, turn, look });
      walker.running = !still && (keyHeld('walk.kRun', keys) || sprint) && Math.hypot(fwd, side) > 0.2;
      stepLifts(world, walker, dt);
      look = [0, 0];
      if (walker.room && walker.room.sim) lastSim = walker.room.id;
      view.prompts = prompts(m.state);
      // the help, written from the bindings as they stand (the controller's with one connected)
      const wheel = m.ui && !holding && comboHud('walk');
      view.help = wheel ? false : performance.now() / 1000 < view.helpUntil ? helpFor(hooks.overlay ? 'site' : 'walk', gpad.connected ? [] : ['T TELEMETRY', 'F FULLSCREEN'], 62, { pause: view.escLabel || 'EXIT', omit: wanderer ? [] : ['FIND TRAVELER'] }) : null;
      // (a fight's gun, drawn on the picture: by the view (m.over), so the card can draw it before the picture's end; with no HUD layer, after the view as before, over its HUD)
      const over = hooks.picture && m.ui ? (g) => hooks.picture(g, walker) : null;
      view.render(ctx, { ...m, dt, outside: hooks.outside, hull: hooks.hull && hooks.hull(), cardEnd: !hooks.overlay || !!over, over }, walker); // (cardEnd: the card may end the picture inside the view, src/walk/walk-card.js; not with a gun drawn on it after)
      if (hooks.overlay) hooks.overlay(m.ui || ctx, { walker, view, holding, ui: !!m.ui, fb: over ? null : ctx });
      // holding A, B, X or Y: what each button does with it (the help gives way to it)
      if (wheel) drawComboHud(m.ui, wheel, Math.round(UI.UW / 2), wheelY(UI.UH));
      // (what's said is drawn in the HUD's message panel, with the prompts: src/walk/render.js hud)
    },
    /** What the sound and the captions should treat as "the camera" while walking. */
    feedDef() { return { id: 'WALK', label: 'WALK', room: lastSim, walk: true }; },
  };
}
