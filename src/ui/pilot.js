// Flying it yourself. Walk to the bridge and take the helm (E), or go down to
// the flyer bay and board the skiff, or to the rover bay and take the rover
// out once the ship is down on a world. The flight starts where the ship
// really is in its system, at that moment, and from then on it's yours: a
// sandbox beside the voyage, which carries on in the cameras unchanged. While
// a flight is going the ship's windows show where it actually is, so you can
// leave the helm and walk to the observation deck in supercruise, or sit on a
// pad and look out at the hangar.
//
// Ship and skiff: mouse (or arrows) pitch and yaw, A/D roll, W/S throttle, X
// cut it, Q/E slide sideways, Space/C up and down, Tab boost, L gear, J the
// frame-shift drive (in and out of supercruise), G ask the station for a
// pad, N/Shift-N cycle the target, V the view, H help, Esc leave the seat.
// The rover: W/S drive and reverse, A/D steer, Space brake. Near the ship, R
// takes the skiff back into its bay or the rover up its lift.
import { systemScene, advance, v3, stationFrame, fromStation, STATION, PADS, atLatLon, toBody, solid } from '../flight/world3d.js';
import { makeCraft, flyStep, requestDocking, worldOf, dirToWorld, fromWorld, dirFromWorld, placeOnGround, placeOnPad, ortho, CHARGE_S } from '../flight/craft.js';
import { SpaceRenderer } from '../flight/render.js';
import { drawHud } from '../flight/hud.js';
import { skyFor } from '../render/sky.js';
import { hash, strHash } from '../render/gfx.js';
import { missionSeconds } from '../sim/clock.js';
import { shipPos, orbitArrive } from '../space/flight.js';
import { KM_PER_LS } from '../space/system.js';
import { portHere } from '../space/ports.js';
import { roomPoint } from '../walk/world.js';

const HELP = {
  ship: ['MOUSE/ARROWS PITCH, YAW  A/D ROLL  W/S THROTTLE  X STOP', 'Q/E SLIDE  SPACE/C UP, DOWN  TAB BOOST  L GEAR', 'J SUPERCRUISE IN/OUT  G REQUEST DOCKING  N TARGET', 'V VIEW  H HELP  ESC LEAVE THE HELM'],
  skiff: ['MOUSE/ARROWS PITCH, YAW  A/D ROLL  W/S THROTTLE  X STOP', 'Q/E SLIDE  SPACE/C UP, DOWN  TAB BOOST  L SKIDS', 'R DOCK WITH THE SHIP (UNDER ITS BAY)  N TARGET', 'V VIEW  H HELP  ESC LEAVE (AT THE SHIP)'],
  rover: ['W/S DRIVE, REVERSE  A/D STEER  SPACE BRAKE', 'R STOW (AT THE SHIP\'S LIFT)  N TARGET', 'V VIEW  H HELP  ESC LEAVE (AT THE SHIP)'],
};
const IDLE = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };

export function mountPilot({ canvas, data, ship3d, walk }) {
  const world = walk.world, hooks = walk.hooks, walker = walk.walker;
  const renderer = new SpaceRenderer();
  // where things are aboard (ship frame, m): the helm seat, the skiff and the rover in their bays
  const bridge = world.rooms.bridge, helmItem = bridge && bridge.items.find((i) => i.kind === 'helm');
  const helmU = helmItem ? (helmItem.u0 + helmItem.u1) / 2 : bridge ? bridge.len / 2 : 0;
  const seat = bridge ? roomPoint(bridge, helmU, (helmItem ? helmItem.d : 0.7) + 1.1) : [0, 0, 0];
  const consoleAt = bridge ? roomPoint(bridge, helmU, 0.2) : [1, 0, 0];
  const seatYaw = Math.atan2(consoleAt[1] - seat[1], consoleAt[0] - seat[0]);
  const mod = (id) => (ship3d.modules || []).find((m) => m.id === id);
  const mid = (m, fall) => (m ? [(m.x[0] + m.x[1]) / 2, (m.y[0] + m.y[1]) / 2, (m.z[0] + m.z[1]) / 2] : fall);
  const SKIFF_AT = mid(mod('skiff'), [20.2, 0, -3.8]), ROVER_AT = mid(mod('rover'), [-15.5, -10.25, -3.7]);
  const BELLY = -9.8; // the ground, under the gear

  let session = null, flying = null, toast = null, helpUntil = 0;
  const keys = new Set();
  const stick = [0, 0];
  let drag = null;
  const now = () => performance.now() / 1000;
  const say = (s, secs = 3) => { toast = { text: s, until: now() + secs }; };

  // ───────── the flight: the system as it is, the ship where it really is ─────────
  function start(s) {
    const f = s.ship.flight, sp = s.space;
    if (['hyperspace', 'void'].includes(f.mode)) return 'In hyperspace: the autopilot keeps the helm until the ship drops out';
    const mt = missionSeconds(s);
    const scene = systemScene(sp.galaxySeed, sp.systemId, data.space, mt);
    const ship = makeCraft('ship', [0, 0, 0]);
    const st = scene.station;
    const at = f.at && scene.byId[f.at];
    let target = null;
    const facing = (P, toward) => { const o = ortho(v3.sub(toward, P), [0, 0, 1]); ship.f = o.f; ship.r = o.r; ship.u = o.u; };
    if (st && (f.mode === 'docked' || (f.mode === 'docking' && f.phases && f.phases.list[f.phases.i].name === 'pad'))) { placeOnPad(scene, ship, 1); target = 'station'; }
    else if (st && (f.mode === 'docking' || f.mode === 'undocking')) { const P = v3.add(st.c, v3.mul(st.axis, 5)); ship.p = P; facing(P, st.c); target = 'station'; }
    else if (at && f.mode === 'landed') {
      const port = f.port ? portHere(s, data) : null;
      const base = port && port.kind === 'base' ? scene.bases.find((b) => b.bodyId === at.id) : null;
      const h = strHash(`${sp.systemId}:${at.id}:land`);
      const n = base ? atLatLon(at, base.lat, base.lon) : atLatLon(at, (hash(h, 1) - 0.5) * 1.2, hash(h, 2) * Math.PI * 2);
      placeOnGround(scene, ship, at.id, n, v3.cross([0, 0, 1], n));
      ship.gear = true; target = at.id;
    } else if (at && ['orbit', 'descent', 'ascent'].includes(f.mode)) {
      const toStar = v3.norm(v3.mul(at.c, -1));
      const dir = [toStar[0] * Math.cos(1.05) - toStar[1] * Math.sin(1.05), toStar[0] * Math.sin(1.05) + toStar[1] * Math.cos(1.05), 0.05];
      const stand = f.mode === 'orbit' ? orbitArrive(scene.sys, at.id) * KM_PER_LS : at.R + Math.max(5, f.altitudeKm || 50);
      const P = v3.add(at.c, v3.mul(v3.norm(dir), stand));
      ship.p = P; facing(P, at.c); target = at.id;
    } else {
      const p = shipPos(s, data);
      const P = [p.x * KM_PER_LS, p.y * KM_PER_LS, 0];
      ship.p = P;
      if (f.mode === 'cruise' && f.target && scene.byId[f.target.body]) {
        target = f.target.body; facing(P, scene.byId[target].c);
        ship.mode = 'super'; ship.sc = 1000; ship.throttle = 0.75;
      } else { facing(P, [0, 0, 0]); const o = ortho(v3.add(ship.f, v3.mul(ship.r, 0.6)), [0, 0, 1]); ship.f = o.f; ship.r = o.r; ship.u = o.u; }
    }
    if (!target) {
      // the station if there is one, else the nearest world
      const W0 = ship.fr.kind === 'star' ? ship.p : null;
      target = st ? 'station' : W0 ? scene.bodies.filter((b) => b.kind !== 'star').sort((a, b) => v3.len(v3.sub(a.c, W0)) - v3.len(v3.sub(b.c, W0)))[0]?.id || 'star' : 'star';
    }
    session = { scene, sky: skyFor(sp.galaxySeed, scene.sys, data.space), ship, skiff: null, rover: null, mt0: mt, t: 0, views: { ship: 'bridge', skiff: 'chase', rover: 'chase' }, target, systemId: sp.systemId };
    hooks.outside = outside;
    return null;
  }
  function end() {
    session = null; flying = null;
    hooks.outside = null;
    walk.say('The autopilot has the helm again', 3);
  }

  // ───────── the targets ─────────
  function targets() {
    const sc = session.scene, out = [];
    if (sc.station) out.push('station');
    for (const b of [...sc.bodies].sort((a, b) => v3.len(a.c) - v3.len(b.c))) out.push(b.id);
    return out;
  }
  function targetInfo(id) {
    const sc = session.scene;
    if (!id) return null;
    if (id === 'station') return sc.station ? { name: sc.station.name, kind: 'station', kindLabel: `station · orbiting ${sc.byId[sc.station.host].name}`, p: sc.station.c, R: 0.9 } : null;
    const b = sc.byId[id];
    if (!b) return null;
    const label = b.kind === 'star' ? 'the star' : `${String(b.type || b.kind).replace(/_/g, ' ')}${b.kind === 'moon' ? ' moon' : ''}`;
    return { name: b.name, kind: b.kind, kindLabel: label, p: b.c, R: b.R };
  }
  function cycleTarget(dir) {
    const list = targets();
    const i = list.indexOf(session.target);
    session.target = list[(i + dir + list.length) % list.length];
    const ti = targetInfo(session.target);
    say(`Target: ${ti.name}`, 1.5);
  }

  // ───────── aboard: the ship's own frame ─────────
  const W = (c) => worldOf(session.scene, c);
  /** A point fixed to the ship (ship frame, m) in the world, km. */
  const shipPoint = (m) => { const s = W(session.ship); return v3.add(s.p, v3.mul(v3.add(v3.add(v3.mul(s.f, m[0]), v3.mul(s.r, m[1])), v3.mul(s.u, m[2])), 0.001)); };
  const onGround = () => session.ship.mode === 'landed' || session.ship.mode === 'docked';
  const bayPoint = () => shipPoint([SKIFF_AT[0], SKIFF_AT[1], onGround() ? BELLY + 1.6 : BELLY - 7]);
  const liftPoint = () => shipPoint([ROVER_AT[0], ROVER_AT[1], BELLY]);

  /** Put a craft into the ship's frame of reference at a point fixed to the ship, turned as the ship is. */
  function besideShip(c, m) {
    const sh = session.ship, sc = session.scene;
    c.fr = sh.fr;
    c.p = fromWorld(sc, sh.fr, shipPoint(m));
    c.f = sh.f.slice(); c.r = sh.r.slice(); c.u = sh.u.slice(); c.v = sh.v.slice();
  }

  function boardSkiff(s) {
    if (!session) { const why = start(s); if (why) return walk.say(why, 4); }
    const sh = session.ship;
    if (sh.mode === 'super' || sh.mode === 'charging') return walk.say('Drop to normal space before the skiff goes out', 3);
    const k = makeCraft('skiff', [0, 0, 0]);
    besideShip(k, SKIFF_AT);
    k.launch = { t: 0, dur: 3.5, z0: SKIFF_AT[2], z1: onGround() ? BELLY + 1.55 : BELLY - 7 };
    k.mode = 'landed';
    session.skiff = k;
    flying = 'skiff';
    helpUntil = now() + 8;
    say('The bay lift lowers the skiff out through the doors', 3);
  }
  function boardRover(s) {
    if (!session) { const why = start(s); if (why) return walk.say(why, 4); }
    const sh = session.ship;
    if (sh.mode !== 'landed' || sh.fr.kind !== 'spin') return walk.say('The rover goes out only with the ship down on a world', 3);
    const body = session.scene.byId[sh.fr.id];
    const r = makeCraft('rover', [0, 0, 0]);
    const P = liftPoint(), n = toBody(body, v3.norm(v3.sub(P, body.c)));
    placeOnGround(session.scene, r, body.id, n, sh.f);
    session.rover = r;
    flying = 'rover';
    helpUntil = now() + 8;
    say('The lift sets the rover down on the ground', 3);
  }
  function stow(kind) {
    session[kind] = null;
    flying = null;
    const room = kind === 'skiff' ? 'flyerbay' : 'roverbay', at = kind === 'skiff' ? SKIFF_AT : ROVER_AT;
    const r = world.rooms[room];
    if (r) { walker.place(room, Math.max(r.x[0] + 0.6, Math.min(r.x[1] - 0.6, at[0] - 5)), Math.max(r.y[0] + 0.6, Math.min(r.y[1] - 0.6, at[1]))); walker.yaw = 0; walker.pitch = -0.1; }
    walk.say(kind === 'skiff' ? 'The skiff is back in its bay' : 'The rover is back up its lift', 3);
  }
  function takeHelm(s) {
    if (!session) { const why = start(s); if (why) return walk.say(why, 4); }
    flying = 'ship';
    helpUntil = now() + 9;
    seatWalker();
  }
  function seatWalker() {
    if (!bridge) return;
    walker.place('bridge', seat[0], seat[1]);
    walker.crouch = false;
    walker.yaw = seatYaw; walker.pitch = 0.02;
  }
  /** Near enough the ship to come aboard: the skiff under its bay, the rover at its lift. */
  function nearHome(c) {
    const sc = session.scene, cw = W(c).p;
    const home = c.kind === 'skiff' ? bayPoint() : liftPoint();
    const d = v3.len(v3.sub(cw, home)) * 1000;
    const rv = c.kind === 'rover' ? Math.abs(c.speedRover) * 1000 : v3.len(v3.sub(dirToWorld(sc, c.fr, c.v), dirToWorld(sc, session.ship.fr, session.ship.v))) * 1000;
    return { d, ok: d < (c.kind === 'skiff' ? 30 : 35) && rv < 6, rv };
  }

  // the walk's E and Q, at the helm and beside the vehicles
  hooks.actions = (s, wk) => {
    const out = [];
    if (wk.mode !== 'room' || !wk.room) return out;
    const id = wk.room.id;
    const near = (p, r) => Math.hypot(wk.x - p[0], wk.y - p[1]) < r;
    if (id === 'bridge' && near(seat, 1.4)) {
      out.push({ key: 'E', label: 'TAKE THE HELM', run: () => takeHelm(s) });
      if (session) out.push({ key: 'Q', label: 'HAND BACK TO THE AUTOPILOT', run: end });
    }
    if (id === 'flyerbay' && near(SKIFF_AT, 5.5)) {
      if (session && session.skiff) out.push({ key: 'E', label: 'RECALL THE SKIFF', run: () => { stow('skiff'); walk.say('The skiff flies itself home and into its bay', 3); } });
      else out.push({ key: 'E', label: 'BOARD THE SKIFF', run: () => boardSkiff(s) });
    }
    if (id === 'roverbay' && near(ROVER_AT, 5)) {
      if (session && session.rover) out.push({ key: 'E', label: 'RECALL THE ROVER', run: () => { stow('rover'); walk.say('The rover drives itself back and up its lift', 3); } });
      else out.push({ key: 'E', label: session && session.ship.mode === 'landed' ? 'BOARD THE ROVER' : 'THE ROVER (LAND FIRST)', run: () => boardRover(s) });
    }
    return out;
  };
  hooks.flying = () => !!flying;
  hooks.hull = () => (session ? { landed: session.ship.mode === 'landed' || session.ship.mode === 'docked', gearDown: session.ship.gear, drive: session.ship.mode === 'super' ? 1 : session.ship.throttle > 0.05 ? 0.8 : 0 } : null);

  // ───────── each frame ─────────
  function input(kind, dt) {
    const k = (n) => keys.has(n);
    const decay = Math.exp(-dt * 2.2);
    stick[0] *= decay; stick[1] *= decay;
    const pitch = Math.max(-1, Math.min(1, stick[1] + (k('ArrowUp') ? 1 : 0) - (k('ArrowDown') ? 1 : 0)));
    const yaw = Math.max(-1, Math.min(1, stick[0] + (k('ArrowRight') ? 1 : 0) - (k('ArrowLeft') ? 1 : 0)));
    if (kind === 'rover') return { ...IDLE, yaw: Math.max(-1, Math.min(1, yaw + (k('d') ? 1 : 0) - (k('a') ? 1 : 0))), brake: k(' ') };
    return { pitch, yaw, roll: (k('d') ? 1 : 0) - (k('a') ? 1 : 0), side: (k('e') ? 1 : 0) - (k('q') ? 1 : 0), up: (k(' ') ? 1 : 0) - (k('c') ? 1 : 0), boost: k('Tab') };
  }
  const pending = { sc: false, gear: false };
  function step(dt) {
    if (!session) return;
    const sc = session.scene;
    session.t += dt;
    sc.t = session.t;
    advance(sc, session.mt0 + session.t);
    const me = flying && session[flying];
    if (me) {
      const k = (n) => keys.has(n);
      if (me.kind === 'rover') me.throttle = k('w') ? 1 : k('s') ? -1 : 0;
      else {
        if (k('w')) me.throttle = Math.min(1, me.throttle + dt * 0.6);
        if (k('s')) me.throttle = Math.max(me.mode === 'super' ? 0 : -0.4, me.throttle - dt * 0.6);
      }
    }
    for (const kind of ['ship', 'skiff', 'rover']) {
      const c = session[kind];
      if (!c) continue;
      if (c.launch) { launchStep(c, dt); continue; }
      const inp = c === me ? { ...input(kind, dt), sc: pending.sc, gear: pending.gear } : IDLE;
      flyStep(sc, c, inp, dt);
    }
    pending.sc = false; pending.gear = false;
  }
  /** The skiff on its way out through the bay doors: carried down with the ship. */
  function launchStep(k, dt) {
    const L = k.launch;
    L.t += dt;
    const u = Math.min(1, L.t / L.dur);
    besideShip(k, [SKIFF_AT[0], SKIFF_AT[1], L.z0 + (L.z1 - L.z0) * (u * u * (3 - 2 * u))]);
    if (u >= 1) {
      k.launch = null;
      if (onGround()) { k.mode = 'landed'; k.v = [0, 0, 0]; say('Clear of the bay: lift off with Space', 3); }
      else { k.mode = 'normal'; say('Clear of the ship', 2); }
    }
  }

  /** The camera for the craft being flown, in the world (km, unit axes). */
  function camera(c, view) {
    const w = W(c);
    if (view === 'chase') {
      const back = c.kind === 'ship' ? 0.23 : c.kind === 'skiff' ? 0.022 : 0.015, up = c.kind === 'ship' ? 0.05 : c.kind === 'skiff' ? 0.006 : 0.005;
      const p = v3.add(w.p, v3.add(v3.mul(w.f, -back), v3.mul(w.u, up)));
      const look = v3.norm(v3.sub(v3.add(w.p, v3.mul(w.f, back * 0.6)), p));
      const o = ortho(look, w.u);
      return { p, f: o.f, r: o.r, u: o.u };
    }
    // from the seat
    const seatAt = c.kind === 'skiff' ? [1.2, 0, 0.75] : [0.6, 0, 0.95];
    const p = v3.add(w.p, v3.mul(v3.add(v3.add(v3.mul(w.f, seatAt[0]), v3.mul(w.r, seatAt[1])), v3.mul(w.u, seatAt[2])), 0.001));
    const o = ortho(v3.add(w.f, v3.mul(w.u, -0.08)), w.u);
    return { p, f: o.f, r: o.r, u: o.u };
  }
  function models(except) {
    const out = [];
    for (const kind of ['ship', 'skiff', 'rover']) {
      const c = session[kind];
      if (!c || c === except) continue;
      const w = W(c);
      out.push({ mesh: kind, ...w, fr: c.fr, thrust: c.mode === 'super' ? 1 : Math.max(0, c.throttle) });
    }
    return out;
  }
  /** The lights each craft throws on the ground: the rover's headlights, the landing lights with the gear down. */
  function lamps() {
    const out = [];
    for (const kind of ['ship', 'skiff', 'rover']) {
      const c = session[kind];
      if (!c || c.fr.kind !== 'spin') continue;
      const w = W(c);
      if (kind === 'rover') out.push({ p: v3.add(w.p, v3.add(v3.mul(w.f, 0.003), v3.mul(w.u, 0.0005))), d: v3.norm(v3.add(w.f, v3.mul(w.u, -0.25))), range: 70, k: 1.1 });
      else if (c.gear) out.push({ p: w.p, d: v3.mul(w.u, -1), range: kind === 'ship' ? 260 : 60, k: 0.9 });
    }
    return out;
  }
  function renderOpts(c, cam, ms) {
    const sc = session.scene;
    return {
      scene: sc, sky: session.sky, cam, t: session.t, craft: c, models: ms, pad: c.kind === 'ship' ? c.dock : null, lamps: lamps(),
      vel: c.v, camFrame: c.p, frameToWorld: (d) => dirToWorld(sc, c.fr, d),
    };
  }
  /** The windows, while walking: the world outside, from where the ship is. */
  function outside(ctx, eye, R) {
    if (!session) return;
    const s = W(session.ship);
    const toW = (d) => v3.add(v3.add(v3.mul(s.f, d[0]), v3.mul(s.r, d[1])), v3.mul(s.u, d[2]));
    const cam = { p: v3.add(s.p, v3.mul(toW(eye), 0.001)), f: toW(R.f), r: toW(R.r), u: toW(R.u) };
    renderer.render(ctx, renderOpts(session.ship, cam, models(session.ship)));
  }

  function hudOpts(c, cam) {
    const sc = session.scene, cw = W(c).p;
    const o = { scene: sc, craft: c, cam, t: session.t, craftWorld: cw, target: targetInfo(session.target), stick, prompts: [], blips: [] };
    const st = sc.station;
    if (st) {
      const fr = stationFrame(st, sc.t), d = v3.len(v3.sub(cw, st.c));
      if (c.fr.kind !== 'station' && d < 20 && c.kind !== 'rover') o.slot = fromStation(fr, [STATION.L / 2, 0, 0]);
      if (c.fr.kind === 'station' && c.dock) { const pad = PADS.find((p) => p.n === c.dock); o.pad = { n: pad.n, p: fromStation(fr, pad.c) }; }
      if (d < 10) o.blips.push({ p: st.c, c: [230, 230, 240] });
      if (c.kind === 'ship' && c.mode === 'normal' && !c.dock && (d < 8 || c.fr.kind === 'station')) o.prompts.push('G REQUEST DOCKING');
    }
    for (const kind of ['ship', 'skiff', 'rover']) { const x = session[kind]; if (x && x !== c) o.blips.push({ p: W(x).p, c: kind === 'ship' ? [150, 240, 190] : [240, 200, 120] }); }
    if (c.kind === 'ship') {
      if (c.mode === 'docked') o.prompts.push('W OR SPACE LAUNCH');
      if (c.mode === 'normal' && !(st && v3.len(v3.sub(cw, st.c)) < 5) && c.fr.kind !== 'station') o.prompts.push(c.gear ? 'L GEAR UP, THEN J SUPERCRUISE' : 'J SUPERCRUISE');
      if (c.mode === 'super') o.prompts.push('J DROP TO NORMAL SPACE');
      if (c.mode === 'landed') o.prompts.push('SPACE LIFT OFF');
    } else {
      const h = nearHome(c);
      o.home = { p: c.kind === 'skiff' ? bayPoint() : liftPoint(), label: 'SHIP' };
      if (h.ok) o.prompts.push(c.kind === 'skiff' ? 'R DOCK WITH THE SHIP' : 'R STOW THE ROVER');
      if (c.kind === 'skiff' && c.mode === 'landed' && !c.launch) o.prompts.push('SPACE LIFT OFF');
    }
    if (toast && now() < toast.until) o.toast = toast.text;
    if (now() < helpUntil) o.help = HELP[c.kind];
    return o;
  }

  hooks.tick = (dt) => {
    if (session && walk.view && walk.on) step(dt);
  };
  hooks.frame = (ctx, m) => {
    const c = session && flying && session[flying];
    if (!c) { flying = null; return; }
    const view = session.views[flying];
    let cam;
    if (flying === 'ship' && view === 'bridge' && bridge) {
      // at the helm: the bridge around you, the system through the canopy
      seatWalker();
      walk.view.prompts = [];
      walk.view.render(ctx, { ...m, outside, hull: hooks.hull(), noHud: true }, walker);
      const s = W(c), toW = (d) => v3.add(v3.add(v3.mul(s.f, d[0]), v3.mul(s.r, d[1])), v3.mul(s.u, d[2]));
      const R = walk.view.raster;
      cam = { p: v3.add(s.p, v3.mul(toW(walker.eye), 0.001)), f: toW(R.f), r: toW(R.r), u: toW(R.u) };
    } else {
      cam = camera(c, view);
      renderer.render(ctx, renderOpts(c, cam, models(view === 'chase' ? null : c)));
      if (view !== 'chase') cockpitFrame(ctx, c.kind);
    }
    drawHud(ctx, hudOpts(c, cam));
  };
  /** Struts and a dash round the skiff's canopy or the rover's windshield. */
  function cockpitFrame(ctx, kind) {
    ctx.fillStyle = 'rgba(30,32,36,0.95)';
    if (kind === 'skiff') {
      ctx.beginPath(); ctx.moveTo(0, 180); ctx.lineTo(0, 150); ctx.lineTo(90, 142); ctx.lineTo(160, 146); ctx.lineTo(230, 142); ctx.lineTo(320, 150); ctx.lineTo(320, 180); ctx.fill();
      ctx.fillRect(0, 0, 320, 8);
      ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(30, 8); ctx.lineTo(8, 150); ctx.lineTo(0, 150); ctx.fill();
      ctx.beginPath(); ctx.moveTo(320, 8); ctx.lineTo(290, 8); ctx.lineTo(312, 150); ctx.lineTo(320, 150); ctx.fill();
    } else {
      ctx.fillRect(0, 150, 320, 30); ctx.fillRect(0, 0, 320, 14); ctx.fillRect(0, 0, 14, 180); ctx.fillRect(306, 0, 14, 180);
      ctx.fillStyle = 'rgba(60,64,70,0.95)'; ctx.fillRect(110, 150, 100, 4);
    }
  }

  // ───────── keys and the mouse ─────────
  const cur = () => session && flying && session[flying];
  window.addEventListener('keydown', (e) => {
    if (!flying || e.ctrlKey || e.altKey || e.metaKey) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if ([' ', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) e.preventDefault();
    if (e.repeat) return;
    keys.add(k);
    const c = cur();
    if (!c) return;
    const sc = session.scene;
    if (k === 'Escape') {
      if (flying === 'ship') { flying = null; seatWalker(); walk.say('You leave the helm. The ship holds its course', 3); return; }
      const h = nearHome(c);
      if (h.ok) return stow(flying);
      say(`Take ${c.kind === 'skiff' ? 'the skiff back under the ship\'s bay' : 'the rover back to the ship\'s lift'} first (${Math.round(h.d)} m away)`, 3);
      return;
    }
    if (k === 'x') c.throttle = 0;
    if (k === 'j') pending.sc = true;
    if (k === 'l') pending.gear = true;
    if (k === 'g' && c.kind === 'ship') say(requestDocking(sc, c), 4);
    if (k === 'n') cycleTarget(e.shiftKey ? -1 : 1);
    if (k === 'v') { const v = session.views; v[flying] = flying === 'ship' ? (v.ship === 'bridge' ? 'chase' : 'bridge') : v[flying] === 'chase' ? 'cockpit' : 'chase'; say(`View: ${v[flying]}`, 1.2); }
    if (k === 'h' || k === '?') helpUntil = now() < helpUntil ? 0 : now() + 12;
    if (k === 'r' && c.kind !== 'ship') { const h = nearHome(c); if (h.ok) stow(flying); else say(h.d < 120 ? `Slower, and closer: ${Math.round(h.d)} m, ${h.rv.toFixed(1)} m/s` : `The ship is ${Math.round(h.d)} m away`, 2); }
  });
  window.addEventListener('keyup', (e) => { const k = e.key.length === 1 ? e.key.toLowerCase() : e.key; keys.delete(k); });
  window.addEventListener('blur', () => keys.clear());
  const nudge = (dx, dy) => { stick[0] = Math.max(-1, Math.min(1, stick[0] + dx)); stick[1] = Math.max(-1, Math.min(1, stick[1] + dy)); };
  window.addEventListener('mousemove', (e) => {
    if (!flying) return;
    if (document.pointerLockElement === canvas) nudge(e.movementX * 0.006, -e.movementY * 0.006);
    else if (drag) { nudge((e.clientX - drag[0]) * 0.008, -(e.clientY - drag[1]) * 0.008); drag = [e.clientX, e.clientY]; }
  });
  canvas.addEventListener('pointerdown', (e) => { if (flying && e.pointerType === 'mouse') drag = [e.clientX, e.clientY]; });
  window.addEventListener('pointerup', () => { drag = null; });

  return {
    get session() { return session; },
    get flying() { return flying; },
    start, end, takeHelm, boardSkiff, boardRover, step, renderer,
    /** For tests and the tester: fly a craft by hand. */
    keys, stick,
  };
}

export { CHARGE_S, solid, dirFromWorld };
