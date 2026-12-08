// Snap points and joins. A snap point on an object: { id, name, position, direction (the way it faces out), up },
// in the object's own frame. Joining one object's snap point to another's moves the first so the two points meet,
// facing each other (its direction against the other's), their ups together (turned by `roll` degrees if asked),
// and keeps the join: { id, a: { object, snap }, b: { object, snap }, roll }. An object offers its own snap points,
// those of everything inside it, and those of a prefab it's an instance of: an inner one is named by its path from
// the object and its id ('o3:s5', 'o3/o9:s5'). Pure: no DOM.
import { sub, norm, dot, scale, len, m4Mul, m4Point, m4Dir, qFromFrames, qAxisAngle, qRotate, DEG, perpendicular } from './vec.js';
import { getObject, newId, scopeOf, worldMatrix, childrenOf, rootsOf, localMatrix, ancestorsOf, descendantsOf } from './design.js';
import { applyRigid } from './transform.js';

const unitOr = (v, fallback) => { const n = norm(v || fallback); return len(n) > 0.5 ? n : norm(fallback); };

/** A snap point on an object; its id. The up is made square to the direction. */
export function addSnap(design, objectId, { name = 'Snap', position = [0, 0, 0], direction = [1, 0, 0], up = [0, 0, 1] } = {}, { scope = null } = {}) {
  const o = getObject(design, objectId, { scope }), d = unitOr(direction, [1, 0, 0]);
  let u = sub(up, scale(d, dot(up, d)));
  u = len(u) > 1e-6 ? norm(u) : perpendicular(d);
  const s = { id: newId(design, 's'), name: String(name), position: [...position], direction: d, up: u };
  o.snaps.push(s);
  return s.id;
}
export function updateSnap(design, objectId, snapId, props, { scope = null } = {}) {
  const s = getObject(design, objectId, { scope }).snaps.find((x) => x.id === snapId);
  if (!s) throw new Error(`no snap point ${snapId}`);
  if (props.name !== undefined) s.name = String(props.name);
  if (props.position) s.position = [...props.position];
  if (props.direction) s.direction = unitOr(props.direction, s.direction);
  if (props.up || props.direction) {
    const u = sub(props.up || s.up, scale(s.direction, dot(props.up || s.up, s.direction)));
    s.up = len(u) > 1e-6 ? norm(u) : perpendicular(s.direction);
  }
}
/** A snap point taken off, with the joins that used it. */
export function removeSnap(design, objectId, snapId, { scope = null } = {}) {
  const o = getObject(design, objectId, { scope }), holder = scopeOf(design, scope);
  o.snaps = o.snaps.filter((s) => s.id !== snapId);
  holder.joins = holder.joins.filter((j) => !((j.a.object === objectId && j.a.snap === snapId) || (j.b.object === objectId && j.b.snap === snapId)));
}

/** Every snap point an object offers, in the scope's frame: [{ key, name, position, direction, up }]. */
export function snapsOf(design, objectId, { scope = null } = {}) {
  const out = [];
  collect(design, scope, objectId, worldMatrix(design, objectId, { scope }), '', out, new Set(scope ? [scope] : []));
  return out;
}
function collect(design, scope, id, m, path, out, open) {
  const o = getObject(design, id, { scope });
  for (const s of o.snaps) {
    out.push({ key: path ? `${path}:${s.id}` : s.id, name: s.name, position: m4Point(m, s.position), direction: norm(m4Dir(m, s.direction)), up: norm(m4Dir(m, s.up)) });
  }
  const join = (k) => (path ? `${path}/${k}` : k);
  for (const k of childrenOf(design, id, { scope })) collect(design, scope, k, m4Mul(m, localMatrix(getObject(design, k, { scope }))), join(k), out, open);
  if (o.prefab && !open.has(o.prefab) && open.size < 32 && design.prefabs.some((p) => p.id === o.prefab)) {
    open.add(o.prefab);
    for (const r of rootsOf(design, { scope: o.prefab })) collect(design, o.prefab, r, m4Mul(m, localMatrix(getObject(design, r, { scope: o.prefab }))), join(r), out, open);
    open.delete(o.prefab);
  }
}
export function snapOf(design, objectId, key, opts) {
  const s = snapsOf(design, objectId, opts).find((x) => x.key === key);
  if (!s) throw new Error(`object ${objectId} has no snap point ${key}`);
  return s;
}

/**
 * Joins a's snap point to b's: a's object moves (b stays), the points meeting face to face. { ok, id } or { ok: false,
 * reason } (an object can't be joined to itself or to something inside or around it, which would move with it).
 */
export function joinSnaps(design, a, b, { scope = null, roll = 0 } = {}) {
  if (a.object === b.object) return { ok: false, reason: 'an object cannot be joined to itself' };
  if (ancestorsOf(design, a.object, { scope }).includes(b.object) || descendantsOf(design, a.object, { scope }).includes(b.object)) {
    return { ok: false, reason: 'one is inside the other, so they would move together' };
  }
  const A = snapOf(design, a.object, a.snap, { scope }), B = snapOf(design, b.object, b.snap, { scope });
  const dir = scale(B.direction, -1), up = roll ? qRotate(qAxisAngle(B.direction, roll * DEG), B.up) : B.up;
  const q = qFromFrames(A.direction, A.up, dir, up);
  applyRigid(design, a.object, q, A.position, sub(B.position, A.position), { scope });
  const holder = scopeOf(design, scope);
  holder.joins = holder.joins.filter((j) => !(j.a.object === a.object && j.a.snap === a.snap));
  const id = newId(design, 'j');
  holder.joins.push({ id, a: { object: a.object, snap: a.snap }, b: { object: b.object, snap: b.snap }, roll });
  return { ok: true, id };
}
export function unjoin(design, joinId, { scope = null } = {}) {
  const holder = scopeOf(design, scope), n = holder.joins.length;
  holder.joins = holder.joins.filter((j) => j.id !== joinId);
  return holder.joins.length < n;
}
export const joinsOf = (design, objectId, { scope = null } = {}) => scopeOf(design, scope).joins.filter((j) => j.a.object === objectId || j.b.object === objectId);
/**
 * How far apart each join's two points are now (0 for every join still met) and how squarely they face (1):
 * [{ id, gap, facing }]; a join whose point has gone (its part taken out of a prefab) has gap null.
 */
export function joinGaps(design, { scope = null } = {}) {
  return scopeOf(design, scope).joins.map((j) => {
    let A, B;
    try { A = snapOf(design, j.a.object, j.a.snap, { scope }); B = snapOf(design, j.b.object, j.b.snap, { scope }); } catch { return { id: j.id, gap: null, facing: null }; }
    return { id: j.id, gap: len(sub(A.position, B.position)), facing: -dot(A.direction, B.direction) };
  });
}
