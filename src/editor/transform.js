// Moving, turning, scaling and mirroring objects: in world space (the design's axes), object space (each object's own
// axes) or camera space (the view's: x to its right, y up it, z toward the viewer, from the basis the page gives),
// about a pivot: each object's own origin, the selection's center, or the world origin. Only the chosen objects that
// aren't inside another chosen one move (what's inside follows). A turn keeps each object's scale exactly; positions
// are kept clean of float noise below a nanometer, never rounded to a step (coords.js does that). Pure: no DOM.
import {
  AXES, AXIS_INDEX, DEG, add, sub, scale, dot, cross, norm, len, mulv, qAxisAngle, qMul, qConj, qNorm, qRotate,
  m4Mul, m4Invert, m4Point, m4Column, m4Decompose, m4Translation, m4FromQuat, m4Det, tidyv,
} from './vec.js';
import { getObject, worldMatrix, parentMatrix, setWorldMatrix, setWorldPosition, topLevel, worldPosition } from './design.js';
import { selectionCenter } from './scene.js';

export const SPACES = ['world', 'object', 'camera'];
export const PIVOTS = ['origin', 'center', 'world'];

/** The camera's axes from what the page gives ({ right, up }): [x (right), y (up), z (right × up, toward the viewer)]. */
export function cameraBasis(camera) {
  if (!camera || !camera.right || !camera.up) throw new Error("camera space needs the camera's right and up vectors");
  const x = norm(camera.right), y = norm(sub(camera.up, scale(x, dot(camera.up, x))));
  if (len(y) < 0.5) throw new Error("the camera's right and up are in line");
  return [x, y, cross(x, y)];
}
/** An object's own axes in its scope's frame (its turn only, not its scale). */
export function objectBasis(design, id, { scope = null } = {}) {
  const q = m4Decompose(worldMatrix(design, id, { scope })).rotation;
  return [qRotate(q, [1, 0, 0]), qRotate(q, [0, 1, 0]), qRotate(q, [0, 0, 1])];
}
/** The three axes of a space, for an object: the world's, the object's own, or the camera's. */
export function basisOf(design, id, space = 'world', { scope = null, camera = null } = {}) {
  if (space === 'world') return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  if (space === 'camera') return cameraBasis(camera);
  if (space === 'object' || space === 'local') return objectBasis(design, id, { scope });
  throw new Error(`no space called ${space}`);
}
/** One axis ('x', 'y', 'z') of a space as a unit vector in the scope's frame. */
export function axisVector(design, id, axis, space = 'world', opts = {}) {
  const k = AXIS_INDEX[axis];
  if (k === undefined) throw new Error(`no axis called ${axis}`);
  return space === 'world' ? [...AXES[axis]] : basisOf(design, id, space, opts)[k];
}
/** A vector given in a space's axes, in the scope's frame. */
export const fromBasis = (b, v) => add(add(scale(b[0], v[0]), scale(b[1], v[1])), scale(b[2], v[2]));
/** A vector in the scope's frame, in a space's axes. */
export const toBasis = (b, v) => [dot(v, b[0]), dot(v, b[1]), dot(v, b[2])];

/** The point a pivot names for a selection: the selection's center, the world origin, or null (each object's own). */
export function pivotPoint(design, ids, pivot = 'origin', { scope = null } = {}) {
  if (pivot === 'world') return [0, 0, 0];
  if (pivot === 'center') return selectionCenter(design, topLevel(design, ids, { scope }), { scope });
  if (pivot === 'origin') return null;
  if (Array.isArray(pivot)) return [...pivot];
  throw new Error(`no pivot called ${pivot}`);
}

/** A parent frame that is only a turn and an even, positive scale: its turn (else null, when it shears or mirrors). */
function similarity(m) {
  const c = [m4Column(m, 0), m4Column(m, 1), m4Column(m, 2)], l = c.map(len);
  if (m4Det(m) <= 0) return null;
  if (Math.abs(l[0] - l[1]) > 1e-9 * l[0] || Math.abs(l[0] - l[2]) > 1e-9 * l[0]) return null;
  if (Math.abs(dot(c[0], c[1])) > 1e-9 * l[0] * l[0] || Math.abs(dot(c[0], c[2])) > 1e-9 * l[0] * l[0] || Math.abs(dot(c[1], c[2])) > 1e-9 * l[0] * l[0]) return null;
  return m4Decompose(m).rotation;
}

/**
 * A rigid move of one object in its scope's frame: turned by `q` about `pivot`, then moved by `translate`. Its scale
 * is kept exactly (under a parent that is only turned and evenly scaled, as groups are); position kept clean.
 */
export function applyRigid(design, id, q, pivot, translate = [0, 0, 0], { scope = null } = {}) {
  const o = getObject(design, id, { scope }), W = worldMatrix(design, id, { scope }), origin = [W[12], W[13], W[14]];
  const to = add(add(pivot, qRotate(q, sub(origin, pivot))), translate);
  const P = parentMatrix(design, id, { scope }), qp = similarity(P);
  if (qp) {
    o.transform.rotation = qNorm(qMul(qConj(qp), qMul(q, qMul(qp, o.transform.rotation)))).map((v) => +v.toFixed(15));
    o.transform.position = tidyv(m4Point(m4Invert(P), to));
    return;
  }
  // a parent that shears or mirrors: the whole matrix, taken apart again
  const M = m4Mul(m4Translation(add(pivot, translate)), m4Mul(m4FromQuat(q), m4Mul(m4Translation(scale(pivot, -1)), W)));
  setWorldMatrix(design, id, M, { scope });
}

/**
 * Moves objects by `delta`, given in a space's axes (world, each object's own, or the camera's), in meters. Exactly
 * that far: nothing is rounded.
 */
export function moveObjects(design, ids, delta, { space = 'world', camera = null, scope = null } = {}) {
  for (const id of topLevel(design, ids, { scope })) {
    const d = space === 'world' ? delta : fromBasis(basisOf(design, id, space, { scope, camera }), delta);
    setWorldPosition(design, id, add(worldPosition(design, id, { scope }), d), { scope });
  }
}

/**
 * Turns objects by `angle` degrees about axis 'x', 'y' or 'z' of a space, about a pivot. In object space with each
 * object's own origin as the pivot each turns about its own axis; otherwise everything turns about one line (in object
 * space, the first object's axis).
 */
export function rotateObjects(design, ids, { axis = 'z', angle = 0, space = 'world', pivot = 'origin', camera = null, scope = null } = {}) {
  const top = topLevel(design, ids, { scope });
  if (!top.length || !angle) return;
  const P = pivotPoint(design, top, pivot, { scope });
  const shared = space === 'object' && P ? axisVector(design, top[0], axis, space, { scope, camera }) : null;
  for (const id of top) {
    const ax = shared || axisVector(design, id, axis, space, { scope, camera });
    applyRigid(design, id, qAxisAngle(ax, angle * DEG), P || worldPosition(design, id, { scope }), [0, 0, 0], { scope });
  }
}
/** Turns objects by a quaternion (in the scope's frame) about a pivot: for a gizmo dragged freely. */
export function rotateObjectsBy(design, ids, q, { pivot = 'origin', scope = null } = {}) {
  const top = topLevel(design, ids, { scope }), P = pivotPoint(design, top, pivot, { scope });
  for (const id of top) applyRigid(design, id, q, P || worldPosition(design, id, { scope }), [0, 0, 0], { scope });
}

/**
 * Scales objects by a factor (a number, or [fx, fy, fz] along each object's own axes); about the selection's center
 * or the world origin their places spread by the same factor (along the world's axes); about their own origins they
 * stay put.
 */
export function scaleObjects(design, ids, factor, { pivot = 'origin', scope = null } = {}) {
  const f = typeof factor === 'number' ? [factor, factor, factor] : factor;
  if (!f.every((v) => Number.isFinite(v) && v !== 0)) throw new Error('a scale factor must be a number other than zero');
  const top = topLevel(design, ids, { scope }), P = pivotPoint(design, top, pivot, { scope });
  for (const id of top) {
    const o = getObject(design, id, { scope });
    if (P) { const at = worldPosition(design, id, { scope }); setWorldPosition(design, id, add(P, mulv(sub(at, P), f)), { scope }); }
    o.transform.scale = tidyv(mulv(o.transform.scale, f));
  }
}

/**
 * Mirrors objects across the plane square to axis 'x', 'y' or 'z' of a space, through the pivot. The mirror goes into
 * each object's scale (on its own axis nearest the mirror's), so its faces are turned back where it's drawn and
 * exported.
 */
export function mirrorObjects(design, ids, { axis = 'y', space = 'world', pivot = 'center', camera = null, scope = null } = {}) {
  const top = topLevel(design, ids, { scope });
  if (!top.length) return;
  const P = pivotPoint(design, top, pivot, { scope });
  const shared = space === 'object' ? axisVector(design, top[0], axis, space, { scope, camera }) : null;
  for (const id of top) {
    const n = shared || axisVector(design, id, axis, space, { scope, camera });
    const at = P || worldPosition(design, id, { scope });
    const R = [1 - 2 * n[0] * n[0], -2 * n[1] * n[0], -2 * n[2] * n[0], 0, -2 * n[0] * n[1], 1 - 2 * n[1] * n[1], -2 * n[2] * n[1], 0, -2 * n[0] * n[2], -2 * n[1] * n[2], 1 - 2 * n[2] * n[2], 0, 0, 0, 0, 1];
    const M = m4Mul(m4Translation(at), m4Mul(R, m4Mul(m4Translation(scale(at, -1)), worldMatrix(design, id, { scope }))));
    const b = objectBasis(design, id, { scope }), k = [0, 1, 2].reduce((best, i) => (Math.abs(dot(b[i], n)) > Math.abs(dot(b[best], n)) ? i : best), 0);
    setWorldMatrix(design, id, M, { scope, flipAxis: k });
  }
}
