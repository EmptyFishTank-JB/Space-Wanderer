// A built hull's own controls, worked on foot: each a few positions it steps
// through (E), with the interlocks between them, and the state kept with the
// ship (so the lights, the shutters, the bay and the lock are as you left
// them when you come back aboard). The airlock: the inner hatch opens only
// with the chamber at cabin pressure and the collar shut; the chamber cycles
// only with both hatches shut (three seconds); the collar opens only with the
// inner hatch shut, and only at vacuum unless the ship is docked (the
// gangway's sealed to it). The bay: the gantry moves only with the load clamps
// released, and they lock only with the gantry parked. Taking the helm makes
// her ready to fly: the collar shut, the shutters up, the gantry parked and the
// clamps locked. What a control says is its own; readouts of the ship (power,
// heat, the hold, the route) come from whoever runs the hull. Pure: no DOM.

/** The cabin's controls, as kept: { key: position }, made whole from what the hull starts with. */
export function cabinState(rec, actions) {
  const init = (actions && actions.initial) || {};
  const st = rec.cabin && typeof rec.cabin === 'object' ? rec.cabin : (rec.cabin = {});
  for (const [k, v] of Object.entries(init)) if (typeof st[k] !== 'string') st[k] = v;
  // (a lock cycle cut off by a reload: settled where it was going)
  if (st.cycleTo) { st.pressure = st.cycleTo; delete st.cycleTo; delete st.cycleAt; }
  return st;
}
/** A control's next position. */
const next = (list, v) => list[(list.indexOf(v) + 1) % list.length];
export const LOCK_S = 3;
export const LIGHT = { WATCH: 1, WORK: 1.3, NIGHT: 0.45 };

/**
 * Work a control (its action id, as the hull's interactions name it). ctx: { docked, t (s, now) }. Returns { say,
 * helm (sit down and fly) | exit (through the collar) | readout (the hull's runner to say what it shows) }.
 */
export function useControl(st, actions, id, ctx = {}) {
  const A = actions.actions[id];
  if (!A) return { say: 'Nothing happens.' };
  const k = A.state;
  if (id === 'pilot') return { helm: true };
  if (st.cycleTo && ['inner_hatch', 'outer_hatch', 'cycle_airlock'].includes(id)) return { say: 'The lock is cycling. Wait for the chamber.' };
  if (id === 'inner_hatch') {
    if (st.inner === 'OPEN') { st.inner = 'CLOSED'; return { say: 'The inner hatch slides shut and seals.' }; }
    if (st.outer === 'OPEN') return { say: 'The collar is open: the inner hatch stays sealed.' };
    if (st.pressure !== 'CABIN') return { say: 'The chamber is at vacuum: cycle the lock first.' };
    st.inner = 'OPEN'; return { say: 'The inner hatch unseals and its leaves slide into the pocket.' };
  }
  if (id === 'cycle_airlock') {
    if (st.inner === 'OPEN' || st.outer === 'OPEN') return { say: 'Both hatches have to be shut to cycle the lock.' };
    st.cycleTo = st.pressure === 'CABIN' ? 'VACUUM' : 'CABIN'; st.cycleAt = (ctx.t || 0) + LOCK_S;
    return { say: st.cycleTo === 'VACUUM' ? 'The pumps draw the chamber down to vacuum.' : 'The chamber floods back to cabin pressure.' };
  }
  if (id === 'outer_hatch') {
    if (st.outer === 'OPEN') { st.outer = 'CLOSED'; return { say: 'The collar hatch swings shut and dogs down.' }; }
    if (st.inner === 'OPEN') return { say: 'Shut the inner hatch first: the collar won\'t open with it unsealed.' };
    if (st.pressure !== 'VACUUM' && !ctx.docked) return { say: 'The chamber is at cabin pressure: cycle the lock to vacuum first.' };
    st.outer = 'OPEN'; return { say: ctx.docked ? 'The collar swings open onto the gangway, sealed against it.' : 'The collar swings open. Outside is right there.' };
  }
  if (id === 'crane') {
    if (st.clamp !== 'RELEASED') return { say: 'The gantry is locked out: release the load clamps first.' };
    st.crane = next(A.cycle, st.crane);
    return { say: `The gantry runs ${st.crane === 'PARKED' ? 'back to its park' : st.crane === 'INBOARD' ? 'inboard' : 'outboard, over the jaw'}.` };
  }
  if (id === 'cargo_clamp') {
    if (st.clamp === 'LOCKED') { st.clamp = 'RELEASED'; return { say: 'The load clamps open. The gantry is free to move.' }; }
    if (st.crane !== 'PARKED') return { say: 'Park the gantry first: the clamps lock only with it home.' };
    st.clamp = 'LOCKED'; return { say: 'The load clamps close on the cradle and lock.' };
  }
  st[k] = next(A.cycle, st[k]);
  if (id === 'shutters') return { say: st.shutters === 'CLOSED' ? 'The blister shutters come down over the glass.' : 'The shutters roll up off the glass.' };
  if (id === 'lighting') return { say: { WATCH: 'Watch lighting: the cabin at its usual.', WORK: 'Work lights: every fixture up full.', NIGHT: 'Night lighting: the cabin dim, the instruments bright.' }[st.lighting] };
  return { readout: id };
}

/** The lock's cycle, as time goes: settled once its three seconds are up. True when it just finished. */
export function stepCabin(st, t) {
  if (st.cycleTo && t >= st.cycleAt) { st.pressure = st.cycleTo; delete st.cycleTo; delete st.cycleAt; return true; }
  return false;
}

/** Made ready to fly: the collar shut, the shutters up, the gantry parked and the clamps locked. What was done, or ''. */
export function readyToFly(st) {
  const done = [];
  if (st.outer === 'OPEN') { st.outer = 'CLOSED'; done.push('the collar sealed'); }
  if (st.shutters === 'CLOSED') { st.shutters = 'OPEN'; done.push('the shutters up'); }
  if (st.crane !== 'PARKED') { st.crane = 'PARKED'; done.push('the gantry parked'); }
  if (st.clamp !== 'LOCKED') { st.clamp = 'LOCKED'; done.push('the load clamps locked'); }
  if (st.cycleTo) { st.pressure = st.cycleTo; delete st.cycleTo; delete st.cycleAt; }
  return done.join(', ');
}

/** Coming back aboard through the collar: it shuts behind you and the chamber floods back to cabin pressure. */
export function aboardThroughLock(st) {
  st.outer = 'CLOSED'; st.inner = 'CLOSED'; st.pressure = 'CABIN';
  delete st.cycleTo; delete st.cycleAt;
}
