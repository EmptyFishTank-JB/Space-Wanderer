// A design: what the editor edits and saves. { format, schema, id, name, objects, joins, prefabs, finishes, nextId }.
// An object: { id, name, parent (a group's id, or null), transform: { position, rotation (quaternion), scale },
// mesh ({ vertices, faces: [{ loop, finish }] }, or null for a group), prefab (the prefab it's an instance of, or
// null), solid (collides), mass (kg, its own), snaps, axes, source (the primitive it was made from, while it's
// unchanged) }. A prefab: { id, name, objects, joins }, its objects in its own frame; editing it changes every
// instance. Every function that works on objects takes { scope } in its options: null (the design's own objects)
// or a prefab's id (that prefab's objects), so a prefab is edited with the same calls. Ids are unique across the
// design. Pure: no DOM.
import { m4Compose, m4Mul, m4Invert, m4Point, m4Decompose, m4Translation, m4FromQuat, qAxisAngle, qIdentity, mulv, norm, add, scale, tidyv, DEG } from './vec.js';
import { primitive, DEFAULT_FINISH } from './primitives.js';
import { sweep } from './sweep.js';
import { cloneMesh, meshBounds, transformMesh } from './mesh.js';

export const DESIGN_FORMAT = 'space-wanderer-design';
export const DESIGN_SCHEMA = 1;

/** A plain gray plate finish, so a new design has something to paint with (the game falls back to `steel` too). */
export function defaultFinishes() {
  const row = (s) => s;
  return {
    steel: {
      label: 'Plain steel plate', tileMeters: 1,
      palette: { '.': '#8a9097', '#': '#5c6268', '+': '#a9afb5' },
      tile: [row('################'), ...Array.from({ length: 14 }, () => row('#..............+')), row('#+++++++++++++++')],
    },
  };
}

/** A new, empty design. */
export function createDesign({ name = 'Untitled design', id = null } = {}) {
  return {
    format: DESIGN_FORMAT, schema: DESIGN_SCHEMA,
    id: id || slug(name), name,
    axes: { x: 'east, fore', y: 'north, port', z: 'up' }, units: 'meters',
    objects: [], joins: [], prefabs: [],
    finishes: defaultFinishes(),
    nextId: 1,
  };
}
export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'design';

/** A fresh id: o12 (an object), p3 (a prefab), s4 (a snap point), a5 (an axis), j6 (a join). */
export function newId(design, prefix = 'o') {
  return prefix + design.nextId++;
}

// ───── scopes and lookups ─────
/** The holder of objects a scope names: the design (null) or a prefab. */
export function scopeOf(design, scope = null) {
  if (scope === null || scope === undefined) return design;
  const p = design.prefabs.find((q) => q.id === scope);
  if (!p) throw new Error(`no prefab ${scope}`);
  return p;
}
export const objectsOf = (design, scope = null) => scopeOf(design, scope).objects;
export function getObject(design, id, { scope = null } = {}) {
  const o = objectsOf(design, scope).find((x) => x.id === id);
  if (!o) throw new Error(`no object ${id}${scope ? ' in prefab ' + scope : ''}`);
  return o;
}
export const hasObject = (design, id, { scope = null } = {}) => objectsOf(design, scope).some((x) => x.id === id);
/** Where an object is, whichever scope: { object, scope } or null. */
export function findObject(design, id) {
  const o = design.objects.find((x) => x.id === id);
  if (o) return { object: o, scope: null };
  for (const p of design.prefabs) { const q = p.objects.find((x) => x.id === id); if (q) return { object: q, scope: p.id }; }
  return null;
}
export const childrenOf = (design, id, { scope = null } = {}) => objectsOf(design, scope).filter((o) => o.parent === id).map((o) => o.id);
export const rootsOf = (design, { scope = null } = {}) => objectsOf(design, scope).filter((o) => !o.parent).map((o) => o.id);
export function descendantsOf(design, id, { scope = null } = {}) {
  const out = [], stack = [id], kids = kidsOf(objectsOf(design, scope)), seen = new Set([id]);
  while (stack.length) { const p = stack.pop(); for (const o of kids.get(p) || []) if (!seen.has(o.id)) { seen.add(o.id); out.push(o.id); stack.push(o.id); } }
  return out;
}
/** Each object's children, by its id (in the order of the list): a tree of thousands looked through at once. */
export function kidsOf(objs) {
  const m = new Map();
  for (const o of objs) if (o.parent) { let a = m.get(o.parent); if (!a) m.set(o.parent, (a = [])); a.push(o); }
  return m;
}
export function ancestorsOf(design, id, { scope = null } = {}) {
  const out = [], objs = objectsOf(design, scope), seen = new Set();
  let o = objs.find((x) => x.id === id);
  while (o && o.parent && !seen.has(o.parent)) { seen.add(o.parent); out.push(o.parent); o = objs.find((x) => x.id === o.parent); }
  return out;
}
/** The chosen objects without those whose parent (or a parent's parent) is chosen too: what moves when they move. */
export function topLevel(design, ids, { scope = null } = {}) {
  const set = new Set(ids);
  return [...new Set(ids)].filter((id) => !ancestorsOf(design, id, { scope }).some((a) => set.has(a)));
}

// ───── making objects ─────
const defaults = () => ({ position: [0, 0, 0], rotation: qIdentity(), scale: [1, 1, 1] });
/** An object (not yet in a design) from what's given; missing fields filled. */
export function makeObject(design, props = {}) {
  const t = props.transform || {};
  return {
    id: props.id || newId(design, 'o'),
    name: props.name || (props.prefab ? 'Instance' : props.mesh ? 'Part' : 'Group'),
    parent: props.parent ?? null,
    transform: { ...defaults(), ...t, position: [...(t.position || [0, 0, 0])], rotation: [...(t.rotation || [0, 0, 0, 1])], scale: [...(t.scale || [1, 1, 1])] },
    mesh: props.mesh ? cloneMesh(props.mesh) : null,
    prefab: props.prefab ?? null,
    solid: props.solid ?? true,
    mass: props.mass ?? 0,
    snaps: (props.snaps || []).map((s) => ({ ...s, position: [...s.position], direction: [...s.direction], up: [...s.up] })),
    axes: (props.axes || []).map((a) => ({ ...a, origin: [...a.origin], direction: [...a.direction] })),
    ...(props.source ? { source: JSON.parse(JSON.stringify(props.source)) } : {}),
  };
}
/** Adds an object; its id. */
export function addObject(design, props = {}, { scope = null } = {}) {
  const obj = makeObject(design, props);
  if (obj.parent && !hasObject(design, obj.parent, { scope })) throw new Error(`no parent ${obj.parent}`);
  objectsOf(design, scope).push(obj);
  return obj.id;
}
const nameFor = (design, base) => {
  const all = [...design.objects, ...design.prefabs.flatMap((p) => p.objects)];
  let n = 1;
  while (all.some((o) => o.name === `${base} ${n}`)) n++;
  return `${base} ${n}`;
};
const titled = (s) => s[0].toUpperCase() + s.slice(1);
/** A primitive placed as a part: addPrimitive(design, 'box', { size: [2, 1, 1] }, { name, transform, finish, parent, scope }). */
export function addPrimitive(design, kind, params = {}, { scope = null, name, transform, finish = DEFAULT_FINISH, parent = null, solid, mass } = {}) {
  const mesh = primitive(kind, { ...params, finish });
  return addObject(design, { name: name || nameFor(design, titled(kind)), mesh, transform, parent, solid, mass, source: { kind, params: { ...params } } }, { scope });
}
/** A sweep placed as a part (sweep's own options; see sweep.js). */
export function addSweep(design, opts, { scope = null, name, transform, parent = null, solid, mass } = {}) {
  const mesh = sweep(opts);
  return addObject(design, { name: name || nameFor(design, 'Sweep'), mesh, transform, parent, solid, mass, source: { kind: 'sweep', params: JSON.parse(JSON.stringify({ ...opts, scale: typeof opts.scale === 'function' ? 1 : opts.scale })) } }, { scope });
}
/** A primitive part made again from new parameters (only while it is still the primitive it was made as). */
export function setPrimitiveParams(design, id, params, { scope = null } = {}) {
  const o = getObject(design, id, { scope });
  if (!o.source || o.source.kind === 'sweep') return { ok: false, reason: 'this part is no longer a primitive (it has been changed since)' };
  const old = o.mesh ? o.mesh.faces : [], finish = old[0]?.finish || DEFAULT_FINISH;
  const all = { ...o.source.params, ...params };
  let mesh;
  try { mesh = primitive(o.source.kind, { ...all, finish }); } catch (e) { return { ok: false, reason: e.message }; }
  // the same faces (a size changed, not the sides): each keeps the finish it was painted
  if (mesh.faces.length === old.length) mesh.faces.forEach((f, i) => { f.finish = old[i].finish; });
  o.mesh = mesh;
  o.source = { kind: o.source.kind, params: all };
  return { ok: true };
}
/** A part's mesh put in place of the one it had (it stops being a primitive). */
export function replaceMesh(design, id, mesh, { scope = null } = {}) {
  const o = getObject(design, id, { scope });
  o.mesh = cloneMesh(mesh);
  delete o.source;
}
export function renameObject(design, id, name, { scope = null } = {}) { getObject(design, id, { scope }).name = String(name); }

// ───── matrices ─────
/** An object's matrix in its parent's frame; `posed` adds each axis turned to its preview angle. */
export function localMatrix(obj, { posed = false } = {}) {
  const { position, rotation, scale: s } = obj.transform;
  if (!posed || !obj.axes || !obj.axes.length || obj.axes.every((a) => !a.preview)) return m4Compose(position, rotation, s);
  // each axis turns the object about its line (its origin and direction in the object's own frame, scaled)
  let A = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const ax of obj.axes) {
    if (!ax.preview) continue;
    const o = mulv(ax.origin, s), d = norm(mulv(ax.direction, s));
    A = m4Mul(A, m4Mul(m4Translation(o), m4Mul(m4FromQuat(qAxisAngle(d, ax.preview * DEG)), m4Translation(scale(o, -1)))));
  }
  return m4Mul(m4Compose(position, rotation, [1, 1, 1]), m4Mul(A, m4Compose([0, 0, 0], [0, 0, 0, 1], s)));
}
/** An object's matrix in its scope's frame (the design's world, or the prefab's own frame). */
export function worldMatrix(design, id, { scope = null, posed = false } = {}) {
  const objs = objectsOf(design, scope);
  let o = objs.find((x) => x.id === id);
  if (!o) throw new Error(`no object ${id}`);
  let m = localMatrix(o, { posed });
  const seen = new Set([id]);
  while (o.parent && !seen.has(o.parent)) {
    seen.add(o.parent);
    o = objs.find((x) => x.id === o.parent);
    if (!o) break;
    m = m4Mul(localMatrix(o, { posed }), m);
  }
  return m;
}
export function parentMatrix(design, id, { scope = null, posed = false } = {}) {
  const o = getObject(design, id, { scope });
  return o.parent ? worldMatrix(design, o.parent, { scope, posed }) : [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}
export const worldPosition = (design, id, opts) => { const m = worldMatrix(design, id, opts); return [m[12], m[13], m[14]]; };
/** Puts an object where a matrix (in its scope's frame) says, as its parent's frame sees it. */
export function setWorldMatrix(design, id, m, { scope = null, flipAxis = null } = {}) {
  const o = getObject(design, id, { scope });
  const local = m4Mul(m4Invert(parentMatrix(design, id, { scope })), m);
  const d = m4Decompose(local, { flipAxis, prevScale: o.transform.scale });
  o.transform = { position: tidyv(d.position), rotation: d.rotation.map((v) => +v.toFixed(12)), scale: tidyv(d.scale) };
}
/** Puts only an object's origin at a point in its scope's frame (its turn and scale left as they are). */
export function setWorldPosition(design, id, p, { scope = null } = {}) {
  const o = getObject(design, id, { scope });
  o.transform.position = tidyv(m4Point(m4Invert(parentMatrix(design, id, { scope })), p));
}

// ───── the tree: parents, groups, copies, removal ─────
/** A new parent for an object (null for none), keeping where it is unless keepWorld is false; refuses a loop. */
export function setParent(design, id, parent, { scope = null, keepWorld = true } = {}) {
  const o = getObject(design, id, { scope });
  if (parent === id || (parent && ancestorsOf(design, parent, { scope }).includes(id))) return { ok: false, reason: 'an object cannot go inside itself' };
  if (parent) getObject(design, parent, { scope });
  const m = worldMatrix(design, id, { scope });
  o.parent = parent || null;
  if (keepWorld) setWorldMatrix(design, id, m, { scope });
  return { ok: true };
}
/** The chosen objects put in a new group (its origin at their center, their common parent its parent); its id. */
export function groupObjects(design, ids, { scope = null, name = null, center = null } = {}) {
  const top = topLevel(design, ids, { scope });
  if (!top.length) throw new Error('nothing to group');
  const parents = new Set(top.map((id) => getObject(design, id, { scope }).parent));
  const parent = parents.size === 1 ? [...parents][0] : null;
  const c = center || boundsCenter(design, top, { scope });
  const gid = addObject(design, { name: name || nameFor(design, 'Group'), parent }, { scope });
  setWorldPosition(design, gid, c, { scope });
  for (const id of top) setParent(design, id, gid, { scope });
  return gid;
}
/** A group's children handed to its parent (where they are kept), the group taken away. */
export function ungroup(design, id, { scope = null } = {}) {
  const g = getObject(design, id, { scope });
  if (g.mesh || g.prefab) return { ok: false, reason: 'only a group can be ungrouped' };
  const kids = childrenOf(design, id, { scope });
  for (const k of kids) setParent(design, k, g.parent, { scope });
  removeObjects(design, [id], { scope });
  return { ok: true, children: kids };
}
/** The objects (and all inside them) taken out of the design, with their joins. */
export function removeObjects(design, ids, { scope = null } = {}) {
  const holder = scopeOf(design, scope), gone = new Set();
  for (const id of ids) { if (!hasObject(design, id, { scope })) continue; gone.add(id); for (const d of descendantsOf(design, id, { scope })) gone.add(d); }
  holder.objects = holder.objects.filter((o) => !gone.has(o.id));
  holder.joins = (holder.joins || []).filter((j) => !gone.has(j.a.object) && !gone.has(j.b.object));
  return [...gone];
}
/**
 * Copies of the chosen objects (each with all inside it, with new ids; joins among them copied too), beside them or
 * moved by `offset` (in the scope's frame); the copies' ids, in the order given.
 */
export function duplicateObjects(design, ids, { scope = null, offset = [0, 0, 0] } = {}) {
  const top = topLevel(design, ids, { scope }), holder = scopeOf(design, scope), map = new Map(), made = [];
  for (const id of top) {
    const all = [id, ...descendantsOf(design, id, { scope })];
    for (const oid of all) map.set(oid, newId(design, 'o'));
    for (const oid of all) {
      const src = getObject(design, oid, { scope }), copy = JSON.parse(JSON.stringify(src));
      copy.id = map.get(oid);
      if (oid === id) copy.name = nameFor(design, src.name.replace(/ \d+$/, ''));
      else copy.parent = map.get(src.parent);
      holder.objects.push(copy);
    }
    made.push(map.get(id));
    if (offset.some((v) => v)) { const p = worldPosition(design, map.get(id), { scope }); setWorldPosition(design, map.get(id), add(p, offset), { scope }); }
  }
  for (const j of [...(holder.joins || [])]) {
    if (map.has(j.a.object) && map.has(j.b.object)) holder.joins.push({ id: newId(design, 'j'), a: { ...j.a, object: map.get(j.a.object) }, b: { ...j.b, object: map.get(j.b.object) } });
  }
  return made;
}

// ───── geometry of objects (without prefab instances; see scene.js for those) ─────
/** The bounds of the objects' own meshes (and their children's) in the scope's frame, or their origins if none. */
export function ownBounds(design, ids, { scope = null, posed = false } = {}) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const take = (p) => { for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } };
  for (const id of ids) for (const oid of [id, ...descendantsOf(design, id, { scope })]) {
    const o = getObject(design, oid, { scope }), m = worldMatrix(design, oid, { scope, posed });
    if (o.mesh && o.mesh.vertices.length) { const b = meshBounds(transformMesh(o.mesh, m)); take(b.min); take(b.max); }
    else take([m[12], m[13], m[14]]);
  }
  return { min: lo, max: hi };
}
export function boundsCenter(design, ids, opts) { const b = ownBounds(design, ids, opts); return b.min.map((v, k) => (v + b.max[k]) / 2); }

/**
 * The scale folded into the mesh (and the positions of the children, so nothing moves): the object's scale becomes
 * 1, 1, 1, so lengths in its mesh are meters (a chamfer's distance is then as the eye sees it).
 */
export function applyScale(design, id, { scope = null } = {}) {
  const o = getObject(design, id, { scope }), s = o.transform.scale;
  if (s.every((v) => v === 1)) return;
  const S = m4Compose([0, 0, 0], [0, 0, 0, 1], s);
  if (o.mesh) o.mesh = transformMesh(o.mesh, S);
  for (const k of childrenOf(design, id, { scope })) {
    const c = getObject(design, k, { scope }), m = m4Mul(S, localMatrix(c));
    const d = m4Decompose(m, { prevScale: c.transform.scale });
    c.transform = { position: tidyv(d.position), rotation: d.rotation, scale: tidyv(d.scale) };
  }
  for (const sp of o.snaps) sp.position = tidyv(mulv(sp.position, s));
  for (const ax of o.axes) ax.origin = tidyv(mulv(ax.origin, s));
  o.transform.scale = [1, 1, 1]; // a mirroring scale: transformMesh has turned the faces back already
}

// ───── finishes on faces, solidity, mass ─────
/** The finish of chosen faces of a part (all its faces when `faces` is null). */
export function setFaceFinish(design, id, faces, finish, { scope = null } = {}) {
  const o = getObject(design, id, { scope });
  if (!o.mesh) return { ok: false, reason: 'a group or an instance has no faces of its own' };
  const pick = faces === null || faces === undefined ? o.mesh.faces.map((_, i) => i) : faces;
  for (const i of pick) { if (!o.mesh.faces[i]) throw new Error(`no face ${i}`); o.mesh.faces[i].finish = finish; }
  return { ok: true };
}
export const setObjectFinish = (design, id, finish, opts) => setFaceFinish(design, id, null, finish, opts);
export function setSolid(design, ids, solid, { scope = null } = {}) { for (const id of [].concat(ids)) getObject(design, id, { scope }).solid = !!solid; }
export function setMass(design, id, kg, { scope = null } = {}) {
  if (!(kg >= 0) || !Number.isFinite(kg)) throw new Error('a mass must be zero or more');
  getObject(design, id, { scope }).mass = kg;
}
/** An object's mass with all inside it (an instance counts its prefab's). */
export function massOf(design, id, { scope = null, depth = 0 } = {}) {
  return massIn(design, getObject(design, id, { scope }), kidsOf(objectsOf(design, scope)), depth);
}
function massIn(design, o, kids, depth) {
  if (depth > 32) return 0;
  let m = o.mass || 0;
  if (o.prefab) m += prefabMass(design, o.prefab, depth + 1);
  for (const k of kids.get(o.id) || []) m += massIn(design, k, kids, depth + 1);
  return m;
}
export function prefabMass(design, prefabId, depth = 0) {
  const p = design.prefabs.find((q) => q.id === prefabId);
  if (!p || depth > 32) return 0;
  const kids = kidsOf(p.objects);
  return p.objects.filter((o) => !o.parent).reduce((s, o) => s + massIn(design, o, kids, depth + 1), 0);
}
export const totalMass = (design) => { const kids = kidsOf(design.objects); return design.objects.filter((o) => !o.parent).reduce((s, o) => s + massIn(design, o, kids, 0), 0); };

/** Every face using a finish, across the design and its prefabs: [{ scope, object, face }]. */
export function finishUses(design, finish) {
  const out = [];
  const look = (objs, scope) => objs.forEach((o) => o.mesh && o.mesh.faces.forEach((f, i) => { if (f.finish === finish) out.push({ scope, object: o.id, face: i }); }));
  look(design.objects, null);
  for (const p of design.prefabs) look(p.objects, p.id);
  return out;
}
/** Every face with finish `from` given `to` instead; how many. */
export function remapFinish(design, from, to) {
  const uses = finishUses(design, from);
  for (const u of uses) getObject(design, u.object, { scope: u.scope }).mesh.faces[u.face].finish = to;
  return uses.length;
}
