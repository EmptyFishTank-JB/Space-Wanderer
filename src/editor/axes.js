// Rotation axes on objects: a station's spin, a thruster's gimbal. An axis: { id, name, origin, direction (in the
// object's own frame), min, max (degrees, or null for no limit), speed (degrees a second), preview (the angle it's
// shown turned to in the editor) }. Data and a preview only: working in the game comes later. A posed matrix
// (design.js localMatrix with { posed: true }) turns the object about each of its axes by its preview angle.
// Pure: no DOM.
import { norm, len, m4Point, m4Dir } from './vec.js';
import { getObject, newId, worldMatrix } from './design.js';

function check({ direction, min, max, speed }) {
  if (direction && len(direction) < 1e-9) throw new Error("an axis's direction can't be zero");
  if (min !== null && min !== undefined && max !== null && max !== undefined && min > max) throw new Error('an axis limit: the least is over the most');
  if (speed !== undefined && !(speed >= 0)) throw new Error("an axis's speed must be zero or more");
}
/** An axis on an object; its id. */
export function addAxis(design, objectId, { name = 'Axis', origin = [0, 0, 0], direction = [0, 0, 1], min = null, max = null, speed = 0 } = {}, { scope = null } = {}) {
  check({ direction, min, max, speed });
  const a = { id: newId(design, 'a'), name: String(name), origin: [...origin], direction: norm(direction), min, max, speed, preview: 0 };
  a.preview = clampAngle(a, 0);
  getObject(design, objectId, { scope }).axes.push(a);
  return a.id;
}
export function getAxis(design, objectId, axisId, { scope = null } = {}) {
  const a = getObject(design, objectId, { scope }).axes.find((x) => x.id === axisId);
  if (!a) throw new Error(`no axis ${axisId}`);
  return a;
}
export function updateAxis(design, objectId, axisId, props, { scope = null } = {}) {
  const a = getAxis(design, objectId, axisId, { scope }), next = { ...a, ...props };
  check(next);
  if (props.name !== undefined) a.name = String(props.name);
  if (props.origin) a.origin = [...props.origin];
  if (props.direction) a.direction = norm(props.direction);
  for (const k of ['min', 'max', 'speed']) if (props[k] !== undefined) a[k] = props[k];
  a.preview = clampAngle(a, a.preview);
}
export function removeAxis(design, objectId, axisId, { scope = null } = {}) {
  const o = getObject(design, objectId, { scope });
  o.axes = o.axes.filter((a) => a.id !== axisId);
}
/** An angle held within an axis's limits. */
export function clampAngle(axis, angle) {
  let v = angle;
  if (axis.min !== null && axis.min !== undefined) v = Math.max(axis.min, v);
  if (axis.max !== null && axis.max !== undefined) v = Math.min(axis.max, v);
  return v;
}
/** The angle an axis is shown at (held within its limits); the angle set. */
export function setAxisPreview(design, objectId, axisId, angle, { scope = null } = {}) {
  const a = getAxis(design, objectId, axisId, { scope });
  a.preview = clampAngle(a, Number(angle) || 0);
  return a.preview;
}
/**
 * An axis's preview run on by `dt` seconds at its speed: round and round with no limits (kept within ±180°), to and fro
 * between its limits (`dirSign` says which way it's going). { angle, dirSign }.
 */
export function stepAxis(axis, angle, dt, dirSign = 1) {
  const lim = axis.min !== null && axis.min !== undefined && axis.max !== null && axis.max !== undefined;
  let a = angle + dirSign * (axis.speed || 0) * dt, s = dirSign;
  if (!lim) return { angle: ((((a + 180) % 360) + 360) % 360) - 180, dirSign: s };
  for (let i = 0; i < 8 && (a > axis.max || a < axis.min); i++) {
    if (a > axis.max) { a = 2 * axis.max - a; s = -1; }
    if (a < axis.min) { a = 2 * axis.min - a; s = 1; }
  }
  return { angle: Math.min(axis.max, Math.max(axis.min, a)), dirSign: s };
}
/** An axis's line in the scope's frame (for drawing it): { origin, direction }. */
export function axisWorld(design, objectId, axisId, { scope = null } = {}) {
  const a = getAxis(design, objectId, axisId, { scope }), m = worldMatrix(design, objectId, { scope });
  return { origin: m4Point(m, a.origin), direction: norm(m4Dir(m, a.direction)) };
}
