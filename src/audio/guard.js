// The audio's guard: what may reach Web Audio, and how often. Every continuous layer's param is moved through setTarget (the flight's
// sound, flightsound.js, and the observation window's, engine.js), so:
//   - a value that isn't a finite number (NaN, Infinity) never reaches the audio thread: the call is dropped and counted (Chrome throws on
//     one at the API, and a value that slips past as a finite but absurd number overflows the signal on its way to the device);
//   - a value outside the param's own range (minValue..maxValue) is brought inside it;
//   - the same target set again is skipped (refreshed once a second), and a new one sooner than MIN_GAP_MS after the last is skipped unless it
//     moved by more than MOVE: the layers are set once a frame, and on an uncapped card (the owner's, vsync off, hundreds of frames a second)
//     that was hundreds of automation events a second for each of about 150 params, for values that mostly hadn't changed. Their smoothing
//     (a time constant of 80..120 ms) hides an update at 120 a second from one at 500.
// And the one-shots' options (oneShotOpts) are made finite before a recipe sees them. guardStats counts what was dropped, skipped and set.

export const MIN_GAP_MS = 8; // (at most about 120 updates a second for a param that is moving slowly)
export const MOVE = 0.05; // (a move bigger than this share goes through at once, whatever the gap)
export const REFRESH_MS = 1000; // (an unchanged target is set again this often: anything that cancelled it is overruled within a second)

export const guardStats = { set: 0, skipped: 0, nonFinite: 0, clamped: 0, errors: 0 };
const last = new WeakMap();
const clock = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

/** v if it's a finite number, else d. */
export const finite = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** v brought inside the param's own range (minValue..maxValue), or null if v isn't a finite number. */
export function paramValue(param, v) {
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const lo = finite(param && param.minValue, -3.4e38), hi = finite(param && param.maxValue, 3.4e38);
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Move a param toward v (setTargetAtTime at `now`, time constant tc), safely and sparingly (the header). Returns true if a call was made.
 * `wall` (ms) is the clock the gaps are measured on: performance.now() unless a test gives its own.
 */
export function setTarget(param, v, now, tc, wall = clock()) {
  if (!param) return false;
  const x = paramValue(param, v);
  if (x === null || !Number.isFinite(now) || !(tc > 0)) { guardStats.nonFinite++; return false; }
  if (x !== v) guardStats.clamped++;
  const L = last.get(param);
  if (L) {
    const dt = wall - L.at, rel = Math.abs(x - L.v) / Math.max(1e-3, Math.abs(L.v), Math.abs(x));
    if ((rel < 1e-4 && dt < REFRESH_MS) || (dt < MIN_GAP_MS && rel < MOVE)) { guardStats.skipped++; return false; }
  }
  try { param.setTargetAtTime(x, now, tc); } catch { guardStats.errors++; return false; }
  if (L) { L.v = x; L.at = wall; } else last.set(param, { v: x, at: wall });
  guardStats.set++;
  return true;
}

/** Forget what was last set on a param (after something else automated it directly: the next setTarget goes through). */
export function forget(param) { if (param) last.delete(param); }

/** A one-shot's options made finite: k (loudness, 0..4; 1 if not given, 0 (unheard) if given but not a finite number), size, pan (-1..1), snap, pitch (when given: 0.25..4, 1 if not a finite number); anything else passed on as it is. */
export function oneShotOpts(o = {}) {
  const k = o.k === undefined ? 1 : finite(o.k, 0), pan = finite(o.pan, 0);
  return { ...o, k: Math.max(0, Math.min(4, k)), size: finite(o.size, 60), pan: Math.max(-1, Math.min(1, pan)), snap: finite(o.snap, 0), ...(o.pitch !== undefined ? { pitch: Math.max(0.25, Math.min(4, finite(o.pitch, 1))) } : {}) };
}

/** Thunder (lightning.js thunderFrom) fit to play: every number finite and in reach, its bins finite; else null (not played). */
export function cleanThunder(th) {
  if (!th || typeof th !== 'object') return null;
  const { delay, loud, lp, dur, crack, bins } = th;
  if (![delay, loud, lp, dur].every(Number.isFinite) || !bins || !bins.length || bins.length > 4096) return null;
  for (const b of bins) if (!Number.isFinite(b)) return null;
  return { ...th, delay: Math.max(0, delay), loud: Math.max(0, Math.min(1.5, loud)), lp: Math.max(40, Math.min(20000, lp)), dur: Math.max(0.05, Math.min(60, dur)), crack: finite(crack, 0) };
}
