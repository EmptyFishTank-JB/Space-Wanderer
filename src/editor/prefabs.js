// Prefabs: objects saved once and placed many times. A prefab: { id, name, objects, joins }, its objects in its own
// frame. An instance is an object with `prefab` set: it shows the prefab's objects through its own transform, so
// editing the prefab (its objects, with { scope: prefabId } on the usual calls) changes every instance. An instance
// can be unlinked into a group holding its own copy. A prefab can hold instances of other prefabs, never of itself
// (however deep): placing one that would make a loop is refused. Prefabs also go out to a file of their own and come
// back into another design. Pure: no DOM.
import { m4Mul, m4Invert, m4Translation, m4Point, tidyv } from './vec.js';
import { newId, scopeOf, getObject, topLevel, descendantsOf, worldMatrix, setWorldMatrix, removeObjects, addObject } from './design.js';
import { selectionCenter } from './scene.js';

const keyThrough = (path, key) => (key.includes(':') ? `${path}/${key}` : `${path}:${key}`);
const getPrefab = (design, id) => { const p = design.prefabs.find((q) => q.id === id); if (!p) throw new Error(`no prefab ${id}`); return p; };
export { getPrefab };

/** Whether prefab a holds an instance of prefab b, however deep (a prefab counts as holding itself). */
export function prefabContains(design, a, b, seen = new Set()) {
  if (a === b) return true;
  if (seen.has(a)) return false;
  seen.add(a);
  const p = design.prefabs.find((q) => q.id === a);
  return !!p && p.objects.some((o) => o.prefab && prefabContains(design, o.prefab, b, seen));
}
/** Every instance of a prefab, in the design and in other prefabs: [{ scope, id }]. */
export function instancesOf(design, prefabId) {
  const out = design.objects.filter((o) => o.prefab === prefabId).map((o) => ({ scope: null, id: o.id }));
  for (const p of design.prefabs) for (const o of p.objects) if (o.prefab === prefabId) out.push({ scope: p.id, id: o.id });
  return out;
}
/** The library: [{ id, name, objects, instances, holds (prefabs it places) }]. */
export function listPrefabs(design) {
  return design.prefabs.map((p) => ({ id: p.id, name: p.name, objects: p.objects.length, instances: instancesOf(design, p.id).length, holds: [...new Set(p.objects.filter((o) => o.prefab).map((o) => o.prefab))] }));
}

/**
 * A prefab made from chosen objects (with all inside them), its origin at their center ('center'), the first one's
 * origin ('first') or a point. With `replace` (the default) they leave the scope and an instance stands where they
 * were; joins among them go into the prefab, joins to the rest are kept on the instance. { ok, prefab, instance }.
 */
export function makePrefab(design, ids, { name = 'Prefab', scope = null, origin = 'center', replace = true } = {}) {
  const top = topLevel(design, ids, { scope });
  if (!top.length) return { ok: false, reason: 'nothing chosen' };
  const O = origin === 'center' ? selectionCenter(design, top, { scope }) : origin === 'first' ? (() => { const m = worldMatrix(design, top[0], { scope }); return [m[12], m[13], m[14]]; })() : [...origin];
  const parents = new Set(top.map((id) => getObject(design, id, { scope }).parent));
  const parent = parents.size === 1 ? [...parents][0] : null;
  const PW = parent ? worldMatrix(design, parent, { scope }) : null;
  const F = PW ? m4Mul(PW, m4Translation(m4Point(m4Invert(PW), O))) : m4Translation(O), Finv = m4Invert(F);
  const pid = newId(design, 'p'), prefab = { id: pid, name: String(name), objects: [], joins: [] };
  design.prefabs.push(prefab);
  const moved = new Set(), map = new Map();
  for (const id of top) {
    const all = [id, ...descendantsOf(design, id, { scope })];
    for (const oid of all) { moved.add(oid); map.set(oid, replace ? oid : newId(design, 'o')); }
  }
  for (const id of top) {
    const W = worldMatrix(design, id, { scope });
    for (const oid of [id, ...descendantsOf(design, id, { scope })]) {
      const src = getObject(design, oid, { scope }), copy = JSON.parse(JSON.stringify(src));
      copy.id = map.get(oid);
      copy.parent = oid === id ? null : map.get(src.parent);
      prefab.objects.push(copy);
    }
    setWorldMatrix(design, map.get(id), m4Mul(Finv, W), { scope: pid });
  }
  // the path to each moved object from the prefab's top, for the joins kept on the instance
  const pathOf = (inPrefab) => { const o = getObject(design, inPrefab, { scope: pid }); return o.parent ? `${pathOf(o.parent)}/${o.id}` : o.id; };
  const holder = scopeOf(design, scope), inner = [], outer = [];
  for (const j of holder.joins) {
    const ia = moved.has(j.a.object), ib = moved.has(j.b.object);
    if (ia && ib) inner.push(j);
    else if (ia || ib) outer.push(j);
  }
  for (const j of inner) prefab.joins.push({ ...j, id: replace ? j.id : newId(design, 'j'), a: { ...j.a, object: map.get(j.a.object) }, b: { ...j.b, object: map.get(j.b.object) } });
  let instance = null;
  if (replace) {
    const keepOuter = outer.map((j) => JSON.parse(JSON.stringify(j)));
    for (const j of keepOuter) for (const side of ['a', 'b']) if (moved.has(j[side].object)) j[side] = { object: null, snap: keyThrough(pathOf(map.get(j[side].object)), j[side].snap) };
    removeObjects(design, top, { scope });
    instance = addObject(design, { name: String(name), parent, prefab: pid }, { scope });
    getObject(design, instance, { scope }).transform.position = tidyv(PW ? m4Point(m4Invert(PW), O) : O);
    for (const j of keepOuter) { for (const side of ['a', 'b']) if (j[side].object === null) j[side].object = instance; holder.joins.push(j); }
  }
  return { ok: true, prefab: pid, instance };
}

/** An instance of a prefab placed in a scope; { ok, id } or { ok: false, reason } when it would hold itself. */
export function placeInstance(design, prefabId, { scope = null, parent = null, position = [0, 0, 0], rotation = [0, 0, 0, 1], scale = [1, 1, 1], name = null } = {}) {
  const p = getPrefab(design, prefabId);
  if (scope !== null && prefabContains(design, prefabId, scope)) return { ok: false, reason: `${p.name} holds this prefab (or is it), so it can't go inside it` };
  const id = addObject(design, { name: name || p.name, parent, prefab: prefabId, transform: { position, rotation, scale } }, { scope });
  return { ok: true, id };
}

/**
 * An instance turned into a group with its own copy of the prefab's objects (new ids), so it no longer follows the
 * prefab; `deep` unlinks the instances inside it too. Joins to its inner snap points follow the copies. { ok, id, objects }.
 */
export function unlinkInstance(design, id, { scope = null, deep = false } = {}) {
  const inst = getObject(design, id, { scope });
  if (!inst.prefab) return { ok: false, reason: 'not an instance' };
  const p = getPrefab(design, inst.prefab), holder = scopeOf(design, scope), map = new Map();
  for (const o of p.objects) map.set(o.id, newId(design, 'o'));
  const made = [];
  for (const o of p.objects) {
    const copy = JSON.parse(JSON.stringify(o));
    copy.id = map.get(o.id);
    copy.parent = o.parent ? map.get(o.parent) : id;
    holder.objects.push(copy);
    made.push(copy.id);
  }
  for (const j of p.joins) holder.joins.push({ ...JSON.parse(JSON.stringify(j)), id: newId(design, 'j'), a: { ...j.a, object: map.get(j.a.object) }, b: { ...j.b, object: map.get(j.b.object) } });
  const remapKey = (key) => { const [path, snap] = key.includes(':') ? key.split(':') : [null, key]; return path === null ? key : `${path.split('/').map((s) => map.get(s) || s).join('/')}:${snap}`; };
  for (const j of holder.joins) for (const side of ['a', 'b']) if (j[side].object === id) j[side].snap = remapKey(j[side].snap);
  inst.prefab = null;
  if (inst.name === p.name) inst.name = `${p.name} (unlinked)`;
  if (deep) for (const cid of made) if (getObject(design, cid, { scope }).prefab) unlinkInstance(design, cid, { scope, deep: true });
  return { ok: true, id, objects: made };
}

/** A prefab taken out of the library; instances still using it refuse it unless `instances` is 'unlink' or 'remove'. */
export function removePrefab(design, prefabId, { instances = 'refuse' } = {}) {
  const p = getPrefab(design, prefabId), uses = instancesOf(design, prefabId);
  if (uses.length && instances === 'refuse') return { ok: false, reason: `${uses.length} instance(s) of ${p.name} are still placed` };
  for (const u of uses) {
    if (!design.prefabs.some((q) => q.id === u.scope) && u.scope !== null) continue;
    if (instances === 'unlink') unlinkInstance(design, u.id, { scope: u.scope });
    else removeObjects(design, [u.id], { scope: u.scope });
  }
  design.prefabs = design.prefabs.filter((q) => q.id !== prefabId);
  return { ok: true };
}
export function renamePrefab(design, prefabId, name) { getPrefab(design, prefabId).name = String(name); }
/** A copy of a prefab under a new id (its objects and joins too); the copy's id. */
export function duplicatePrefab(design, prefabId, { name = null } = {}) {
  const p = getPrefab(design, prefabId), copy = reid(design, JSON.parse(JSON.stringify(p)), new Map());
  copy.name = name || `${p.name} copy`;
  design.prefabs.push(copy);
  return copy.id;
}
/** Every id in a prefab given a fresh one (prefab, objects, snaps, axes, joins), references following. */
function reid(design, p, pmap) {
  const omap = new Map(), smap = new Map();
  p.id = pmap.get(p.id) || newId(design, 'p');
  for (const o of p.objects) omap.set(o.id, newId(design, 'o'));
  for (const o of p.objects) {
    o.id = omap.get(o.id);
    if (o.parent) o.parent = omap.get(o.parent);
    if (o.prefab && pmap.has(o.prefab)) o.prefab = pmap.get(o.prefab);
    for (const s of o.snaps) { const n = newId(design, 's'); smap.set(s.id, n); s.id = n; }
    for (const a of o.axes) a.id = newId(design, 'a');
  }
  const key = (k) => { const [path, snap] = k.includes(':') ? k.split(':') : [null, k]; const sn = smap.get(snap) || snap; return path === null ? sn : `${path.split('/').map((s) => omap.get(s) || s).join('/')}:${sn}`; };
  p.joins = p.joins.map((j) => ({ ...j, id: newId(design, 'j'), a: { object: omap.get(j.a.object), snap: key(j.a.snap) }, b: { object: omap.get(j.b.object), snap: key(j.b.snap) } }));
  return p;
}

export const PREFAB_FORMAT = 'space-wanderer-prefabs';
/** Chosen prefabs (and the prefabs they hold) as a file's text, with the finishes their faces use. */
export function exportPrefabs(design, ids) {
  const want = new Set();
  const add = (id) => { if (want.has(id)) return; want.add(id); for (const o of getPrefab(design, id).objects) if (o.prefab) add(o.prefab); };
  for (const id of ids) add(id);
  const prefabs = design.prefabs.filter((p) => want.has(p.id));
  const used = new Set(prefabs.flatMap((p) => p.objects.flatMap((o) => (o.mesh ? o.mesh.faces.map((f) => f.finish) : []))));
  const finishes = Object.fromEntries(Object.entries(design.finishes || {}).filter(([k]) => used.has(k)));
  return JSON.stringify({ format: PREFAB_FORMAT, schema: 1, prefabs, finishes }, null, 1);
}
/**
 * Prefabs from a file's text brought into a design under new ids (those they hold too); finishes they use that the
 * design lacks are added, and one by the same name but different is brought in renamed (the faces following).
 * { ok, prefabs: [new ids], finishes: { added, renamed } } or { ok: false, reason }.
 */
export function importPrefabs(design, text) {
  let data;
  try { data = typeof text === 'string' ? JSON.parse(text) : text; } catch (e) { return { ok: false, reason: `not JSON: ${e.message}` }; }
  if (!data || data.format !== PREFAB_FORMAT || !Array.isArray(data.prefabs)) return { ok: false, reason: 'not a prefab file' };
  if (data.schema > 1) return { ok: false, reason: `made by a newer editor (schema ${data.schema})` };
  const pmap = new Map(data.prefabs.map((p) => [p.id, newId(design, 'p')]));
  const renamed = {}, added = [];
  for (const [k, f] of Object.entries(data.finishes || {})) {
    const have = design.finishes[k];
    if (!have) { design.finishes[k] = JSON.parse(JSON.stringify(f)); added.push(k); continue; }
    if (JSON.stringify(have) === JSON.stringify(f)) continue;
    let n = 2;
    while (design.finishes[`${k}_${n}`]) n++;
    design.finishes[`${k}_${n}`] = JSON.parse(JSON.stringify(f));
    renamed[k] = `${k}_${n}`;
  }
  const made = [];
  for (const raw of data.prefabs) {
    const p = reid(design, JSON.parse(JSON.stringify(raw)), pmap);
    const mine = new Set(pmap.values());
    for (const o of p.objects) {
      if (o.prefab && !mine.has(o.prefab)) o.prefab = null; // a prefab the file didn't carry: left an empty group
      if (o.mesh) for (const f of o.mesh.faces) if (renamed[f.finish]) f.finish = renamed[f.finish];
    }
    design.prefabs.push(p);
    made.push(p.id);
  }
  return { ok: true, prefabs: made, finishes: { added, renamed } };
}
