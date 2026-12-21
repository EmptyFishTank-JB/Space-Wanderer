// The Trailglass Beetle's side of the pilot that is not driving it (split out of src/ui/pilot.js): leaving the driver's seat and walking in the parked rover's cabin, the seat taken
// again, the side doors worked through the airlock (src/flight/roverlock.js: kneel, pump down with red lamps, open the door, fold the steps down; the other way in), stepping out onto the
// ground into the suit and in again from outside. Made by roverWalkOps(env) with what it needs of the pilot: env.session (a getter), env.say, env.sound, env.setFlying, env.getFlying, env.cardOn and env.save.
import { v3, solid } from '../flight/world3d.js';
import { makeCraft, placeOnGround } from '../flight/craft.js';
import { newLock, lockRequest, lockStep, busy, doorOpen } from '../flight/roverlock.js';
import { beetleOn } from '../vehicles/trailglass-draw.js';
import { doorZone, nearSeat, SEAT, CAB, localOf, worldOf, poseSuit } from '../flight/roverwalk.js';

const PARKED = 0.0004; // km/s (0.4 m/s)
const SIDES = { port: 'PORT', stbd: 'STARBOARD' };

export function roverWalkOps(env) {
  const S = () => env.session;
  const lockOf = (r) => r.lock || (r.lock = newLock());
  /** Whether the Beetle model is the rover (not ?beetle=classic, loaded, and the card drawing it): the cabin you can walk in. */
  const available = () => beetleOn() && (!env.cardOn || env.cardOn()); // (the card draws the cabin: on the processor the old rover is the only one, and it has no cabin to walk in)
  const walker = () => { const e = S() && S().suit; return e && e.inRover ? e : null; };
  const relink = () => { const e = S() && S().suit; if (e && e.inRover && !e.roverRef) Object.defineProperty(e, 'roverRef', { value: S().rover, enumerable: false, writable: true, configurable: true }); };
  const link = (e, r) => Object.defineProperty(e, 'roverRef', { value: r, enumerable: false, writable: true, configurable: true });

  /** Up out of the seat: only parked (under 0.4 m/s) and on the ground, and the model's cabin there to walk in. */
  function leaveSeat() {
    const s = S(), r = s && s.rover;
    if (!available() || !r || env.getFlying() !== 'rover') return false;
    if (Math.abs(r.speedRover || 0) > PARKED || (r.hop || 0) > 0) { env.say('Stop the rover first: you leave the seat parked', 2.2); return true; }
    r.throttle = 0; r.speedRover = 0; r.handbrake = true;
    const e = makeCraft('suit', [0, 0, 0]);
    e.fr = r.fr; e.f = r.f.slice(); e.r = r.r.slice(); e.u = r.u.slice();
    e.o2 = 1; e.hz = 0; e.look = 0; e.v = [0, 0, 0];
    e.inRover = { x: SEAT.stand[0], y: SEAT.stand[1] };
    link(e, r);
    // (facing the seat: to port)
    e.f = v3.mul(r.r, -1); e.r = r.f.slice();
    poseSuit(e);
    s.suit = e; s.look = null;
    env.setFlying('suit');
    env.say('You get up. Doors: E at a side door. E at the seat to sit', 3);
    return true;
  }
  /** Back into the seat (near it): the rover's cockpit again. */
  function sitDown() {
    const e = walker();
    if (!e || !nearSeat(e.inRover.x, e.inRover.y)) return false;
    S().suit = null; S().look = null; S().views.rover = 'cockpit';
    env.setFlying('rover');
    S().rover.handbrake = false;
    env.say('You take the seat', 1.6);
    return true;
  }
  /** Out through an open door: on foot on the ground beside the rover, the suit as ever. */
  function stepOutside(side) {
    const s = S(), e = s.suit, r = e.roverRef, body = s.scene.byId[r.fr.id];
    if (!body || !solid(body)) return false;
    const sg = side === 'port' ? -1 : 1, P = worldOf(r, 0.7, sg * 2.0, 0, 0), n = v3.norm(P); // (the craft's frame is the world's own turning one, as the rover's: no conversion)
    const heading = v3.mul(r.r, sg);
    e.inRover = null; e.roverRef = null; e.stepOut = null;
    placeOnGround(s.scene, e, body.id, n, heading);
    e.o2 = 1; e.hz = 0; e.v = [0, 0, 0]; e.look = -0.05;
    env.sound.play('clamp');
    env.say('Out on the ground. The door stays open for you: E near it to go back in', 3);
    return true;
  }
  /** From outside, in through an open door: where you are in the cabin's step well. */
  function stepInside(side) {
    const s = S(), e = s.suit, r = s.rover, sg = side === 'port' ? -1 : 1;
    e.inRover = { x: CAB.door.x, y: sg * 1.12 };
    link(e, r);
    e.f = v3.mul(r.r, -sg); e.r = v3.mul(r.f, sg); e.u = r.u.slice();
    poseSuit(e);
    env.sound.play('clamp');
    env.say(`In: E at the door shuts it and fills the cabin`, 3);
  }

  /** Which door (side) an on-foot suit is at on the outside of the parked rover: near its sill, from outside. */
  function outsideDoor(e, r) {
    const [x, y] = localOf(r, e.p);
    if (Math.abs(x - 0.6) > 1.4 || Math.abs(y) < 1.25 || Math.abs(y) > 3.6) return null;
    return { side: y < 0 ? 'port' : 'stbd', x, y };
  }
  const parked = (r) => Math.abs(r.speedRover || 0) < PARKED && !(r.hop > 0);

  /** E (the action key): what it does here, or false to leave it to the pilot. */
  function interact() {
    const s = S();
    if (!s || !s.rover || !available()) return false;
    const e = walker(), r = s.rover, L = lockOf(r);
    if (e) {
      const { x, y } = e.inRover;
      if (nearSeat(x, y) && !doorZone(x, y)) return sitDown();
      const side = doorZone(x, y);
      if (side) {
        if (busy(L)) { env.say('The lock is cycling', 1.4); return true; }
        if (L.phase === 'idle') { lockRequest(L, side, 'open'); env.say(`The cabin pumps down: the ${SIDES[side].toLowerCase()} door opens when it is done`, 3); return true; }
        if (L.phase === 'open' && L.side === side) { lockRequest(L, side, 'close'); env.say('The steps fold up, the door shuts and the cabin fills', 3); return true; }
        env.say(`The ${SIDES[L.side].toLowerCase()} door is the one that is open`, 2);
        return true;
      }
      if (nearSeat(x, y)) return sitDown();
      return false;
    }
    const c = s.suit;
    if (c && !c.inRover && c.fr && r && c.fr.kind === 'spin' && r.fr.id === c.fr.id) {
      const d = outsideDoor(c, r);
      if (d) {
        if (!parked(r)) { env.say('The rover is moving', 1.6); return true; }
        if (L.phase === 'idle') { lockRequest(L, d.side, 'open'); env.say(`The ${SIDES[d.side].toLowerCase()} door is opening: the rover kneels`, 2.5); return true; }
        if (L.phase === 'open' && L.side === d.side) { stepInside(d.side); return true; }
        if (busy(L)) { env.say('The door is moving', 1.4); return true; }
      }
    }
    return false;
  }
  /** What the HUD says to press, here. */
  function prompts(K) {
    const s = S(), out = [];
    if (!s || !s.rover || !available()) return out;
    const e = walker(), r = s.rover, L = lockOf(r);
    if (e) {
      const { x, y } = e.inRover, side = doorZone(x, y);
      if (side) out.push(busy(L) ? 'THE LOCK IS CYCLING' : L.phase === 'open' && L.side === side ? `${K} CLOSE THE ${SIDES[side]} DOOR` : L.phase === 'idle' ? `${K} OPEN THE ${SIDES[side]} DOOR (PUMP DOWN)` : '');
      else if (nearSeat(x, y)) out.push(`${K} TAKE THE DRIVER'S SEAT`);
      return out.filter(Boolean);
    }
    const c = s.suit;
    if (c && !c.inRover && c.fr && c.fr.kind === 'spin' && r.fr.id === c.fr.id) {
      const d = outsideDoor(c, r);
      if (d) out.push(L.phase === 'open' && L.side === d.side ? `${K} STEP IN` : L.phase === 'idle' ? `${K} ENTER THE ${SIDES[d.side]} DOOR` : 'THE DOOR IS MOVING');
    }
    return out;
  }
  /** Each frame: the lock's sequence goes on, you step out of an open door, one left open shuts when you are well away from it, and the rover is held parked while you are about. */
  function tick(dt) {
    const s = S();
    if (!s || !s.rover) return;
    const r = s.rover, L = lockOf(r);
    lockStep(L, dt);
    if (!available()) return;
    relink();
    const e = s.suit;
    if (e && e.inRover) { r.throttle = 0; if (e.stepOut && doorOpen(L, e.stepOut)) stepOutside(e.stepOut); else e.stepOut = null; }
    else if (L.phase === 'open' && env.getFlying() !== 'rover') {
      // (an open door left behind: shut when you are 12 m away or not on the ground)
      const far = !e || !e.fr || e.fr.kind !== 'spin' || v3.len(v3.sub(e.p, r.p)) * 1000 > 12;
      if (far && !L.autoAt) L.autoAt = s.t;
      if (!far) L.autoAt = 0;
      if (far && s.t - L.autoAt > 3) { lockRequest(L, L.side, 'close'); L.autoAt = 0; }
    }
    // (the ground suit at an open door steps in by itself when it comes right up to it)
    if (e && !e.inRover && L.phase === 'open' && e.fr && e.fr.kind === 'spin' && r.fr.id === e.fr.id) {
      const d = outsideDoor(e, r);
      if (d && d.side === L.side && Math.abs(d.y) < 2.0 && Math.abs(d.x - 0.62) < 0.45 && env.getFlying() === 'suit') stepInside(d.side);
    }
  }
  return { leaveSeat, sitDown, interact, prompts, tick, relink, walker, available };
}
