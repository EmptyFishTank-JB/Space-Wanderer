// The Trailglass Beetle's airlock (assets/vehicles/TRAILGLASS_BEETLE_HANDOVER.md: "the whole cabin is the airlock: pump it empty (red lamps), open; shut, fill it (green lamps)"; "it sinks
// 0.25 m so that people can climb in, steps down; it rises before it drives"). One side's door at a time. Out: the rover kneels, the cabin pumps down, the door opens, the steps
// fold down, and the way is open. In (or the door shut again from inside): the steps stow, the door shuts, the cabin fills, the rover rises. Pure: a state and a step, no DOM.
export const LOCK = { kneel: 1.3, pump: 3.4, door: 1.7, steps: 1.2, fill: 3.0 }; // seconds each stage takes
export const PHASES = ['idle', 'kneeling', 'pumping', 'opening', 'stepping', 'open', 'stowing', 'closing', 'filling', 'rising'];

/** A rover's lock at rest: up, doors shut, the cabin full of air. */
export const newLock = () => ({ phase: 'idle', t: 0, side: null, kneel: 0, door: { port: 0, stbd: 0 }, steps: { port: 0, stbd: 0 }, pressure: 1 });
const sm = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
const ease = (a, b, u) => a + (b - a) * sm(u);

/** Whether the lock is between two settled states (a sequence running). */
export const busy = (L) => L.phase !== 'idle' && L.phase !== 'open';
/**
 * Ask for the door at `side` ('port' or 'stbd') to open (from idle) or to shut (from open). Returns whether the request was taken (nothing is while a sequence runs, or for the
 * wrong state, or for the other side's door).
 */
export function lockRequest(L, side, want) {
  if (want === 'open' && L.phase === 'idle') { L.phase = 'kneeling'; L.t = 0; L.side = side; L.p0 = L.pressure; return true; }
  if (want === 'close' && L.phase === 'open' && L.side === side) { L.phase = 'stowing'; L.t = 0; return true; }
  return false;
}
/** One step of the sequence. Returns the stage that just ended, or null. */
export function lockStep(L, dt) {
  if (L.phase === 'idle' || L.phase === 'open') return null;
  L.t += dt;
  const s = L.side, T = LOCK;
  let ended = null;
  const stage = (len, set, next, after = null) => { const u = Math.min(1, L.t / len); set(u); if (L.t >= len) { ended = L.phase; L.phase = next; L.t = 0; if (after) after(); } };
  switch (L.phase) {
    case 'kneeling': stage(T.kneel, (u) => { L.kneel = ease(0, 1, u); }, L.pressure > 0.02 ? 'pumping' : 'opening', () => { L.p0 = L.pressure; }); break;
    case 'pumping': stage(T.pump, (u) => { L.pressure = ease(L.p0, 0, u); }, 'opening'); break;
    case 'opening': stage(T.door, (u) => { L.door[s] = ease(0, 1, u); }, 'stepping'); break;
    case 'stepping': stage(T.steps, (u) => { L.steps[s] = ease(0, 1, u); }, 'open'); break;
    case 'stowing': stage(T.steps, (u) => { L.steps[s] = ease(1, 0, u); }, 'closing'); break;
    case 'closing': stage(T.door, (u) => { L.door[s] = ease(1, 0, u); }, 'filling', () => { L.p0 = L.pressure; }); break;
    case 'filling': stage(T.fill, (u) => { L.pressure = ease(L.p0, 1, u); }, 'rising'); break;
    case 'rising': stage(T.kneel, (u) => { L.kneel = ease(1, 0, u); }, 'idle', () => { L.side = null; }); break;
    default:
  }
  return ended;
}
/** What the cabin's pressure lamps show: green when it is full of air, red otherwise (the pump running, the door open to the outside). */
export const lockLamps = (L) => ({ cabin_green: L.pressure > 0.97, cabin_red: L.pressure <= 0.97 });
/** The doors' and steps' state as the rig has it (src/vehicles/trailglass.js restState), and how far the body sits kneeling (m). */
export const lockPose = (L, kneelM = 0.25) => ({ door_port: L.door.port, door_stbd: L.door.stbd, steps_port: L.steps.port, steps_stbd: L.steps.stbd, drop: L.kneel * kneelM });
/** Whether a person can pass through a door: it is open and its steps are down (or nearly). */
export const doorOpen = (L, side) => L.door[side] > 0.95 && L.steps[side] > 0.9;
