// Coordinates typed in and snapping. A position typed in is rounded to the chosen tolerance (1 m down to a
// millimeter), angles to the chosen step (15° down to 0.1°). A drag snaps to the snap increment: by whole increments
// from where it began along the space's axes, or onto the grid. The snap nudge moves by exactly the snap increment
// along an axis of the chosen space, whatever the coordinates were: nothing is rounded then. Pure: no DOM.
import { add, DEG, qFromEuler, qToEuler, tidy, tidyv } from './vec.js';
import { getObject, worldPosition, setWorldPosition, topLevel } from './design.js';
import { basisOf, fromBasis, toBasis, moveObjects } from './transform.js';

export const TOLERANCES = [1, 0.5, 0.1, 0.05, 0.01, 0.005, 0.001];
export const ANGLE_STEPS = [15, 5, 1, 0.1];

/** How many decimals a step has (0.005 → 3). */
export function decimalsOf(step) {
  if (!(step > 0)) return 0;
  let d = 0;
  while (d < 12 && Math.abs(Math.round(step * 10 ** d) - step * 10 ** d) > 1e-9 * 10 ** d) d++;
  return d;
}
/** A value to the nearest whole step (halves away from zero), with no float noise left (0.1 + 0.2 → 0.3). */
export function roundTo(v, step) {
  if (!(step > 0)) return v;
  const q = v / step, r = Math.sign(q) * Math.round(Math.abs(q) + 1e-9);
  const out = +(r * step).toFixed(decimalsOf(step));
  return out === 0 ? 0 : out;
}

/** An object's position: in the scope's frame ('world') or its parent's ('local'). */
export function getPosition(design, id, { space = 'world', scope = null } = {}) {
  return space === 'local' ? [...getObject(design, id, { scope }).transform.position] : tidyv(worldPosition(design, id, { scope }));
}
/**
 * A position typed in: each coordinate given rounded to the tolerance (a null keeps that coordinate as it is), in the
 * scope's frame ('world') or the parent's ('local'). The position set.
 */
export function setPosition(design, id, xyz, { tolerance = 0.001, space = 'world', scope = null } = {}) {
  const now = getPosition(design, id, { space, scope });
  const p = now.map((v, k) => (xyz[k] === null || xyz[k] === undefined || xyz[k] === '' ? v : roundTo(Number(xyz[k]), tolerance)));
  if (p.some((v) => !Number.isFinite(v))) throw new Error('a coordinate must be a number');
  if (space === 'local') getObject(design, id, { scope }).transform.position = p;
  else setWorldPosition(design, id, p, { scope });
  return p;
}
/** Moves objects by an offset typed in (each part rounded to the tolerance), along a space's axes. The offset used. */
export function moveBy(design, ids, offset, { tolerance = 0.001, space = 'world', camera = null, scope = null } = {}) {
  const d = offset.map((v) => roundTo(Number(v) || 0, tolerance));
  moveObjects(design, ids, d, { space, camera, scope });
  return d;
}
/** An object's turn as three angles in degrees, about X then Y then Z (its parent's axes). */
export function getAngles(design, id, { scope = null } = {}) {
  return qToEuler(getObject(design, id, { scope }).transform.rotation).map((a) => tidy(a / DEG, 1e9));
}
/** Angles typed in (degrees, each rounded to the step; a null keeps that angle); the angles set. */
export function setAngles(design, id, angles, { step = 0.1, scope = null } = {}) {
  const now = getAngles(design, id, { scope });
  const a = now.map((v, k) => (angles[k] === null || angles[k] === undefined || angles[k] === '' ? v : roundTo(Number(angles[k]), step)));
  if (a.some((v) => !Number.isFinite(v))) throw new Error('an angle must be a number');
  getObject(design, id, { scope }).transform.rotation = qFromEuler(a.map((v) => v * DEG)).map((v) => +v.toFixed(15));
  return a;
}

/** Where a drag began: { scope, ids, start (each origin), basis } for dragTo. */
export function beginDrag(design, ids, { scope = null, space = 'world', camera = null } = {}) {
  const top = topLevel(design, ids, { scope });
  return { scope, ids: top, start: top.map((id) => worldPosition(design, id, { scope })), basis: top.length ? basisOf(design, top[0], space, { scope, camera }) : basisOf(design, null, 'world') };
}
/**
 * The dragged objects put at where they began plus `delta` (in the scope's frame), snapped when `step` is set:
 * 'increment' (the move along each of the space's axes a whole number of steps) or 'grid' (the first object's origin
 * on the grid of that step along the space's axes, the rest keeping their places from it; only the axes the drag
 * moves along are snapped). The delta used.
 */
export function dragTo(design, drag, delta, { step = 0, mode = 'increment' } = {}) {
  let d = [...delta];
  if (step > 0 && drag.ids.length) {
    const b = drag.basis, local = toBasis(b, delta);
    if (mode === 'grid') {
      const from = toBasis(b, drag.start[0]);
      d = fromBasis(b, local.map((v, k) => (Math.abs(v) > 1e-12 ? roundTo(from[k] + v, step) - from[k] : 0)));
    } else d = fromBasis(b, local.map((v) => roundTo(v, step)));
  }
  d = tidyv(d);
  drag.ids.forEach((id, i) => setWorldPosition(design, id, add(drag.start[i], d), { scope: drag.scope }));
  return d;
}
/**
 * The snap nudge: objects moved by exactly `step` (the snap increment) along axis 'x', 'y' or 'z' of a space (each
 * object along its own axis in object space), `sign` +1 or −1. No rounding: an object at 0.123 nudged 0.5 is at 0.623.
 */
export function nudge(design, ids, { axis = 'x', sign = 1, step = 0.1, space = 'world', camera = null, scope = null } = {}) {
  if (!(step > 0)) throw new Error('the snap increment must be more than zero');
  const v = [0, 0, 0];
  v[{ x: 0, y: 1, z: 2 }[axis]] = sign < 0 ? -step : step;
  moveObjects(design, ids, v, { space, camera, scope });
}
