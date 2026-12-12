// The design as it stands, for drawing, picking and measuring: every part with its matrix, prefab instances opened up
// (a prefab inside a prefab too), each part's faces in the scope's frame, a ray's first face and nearest edge, and
// the bounds and center of a selection. Pure: no DOM.
import { m4Mul, m4Det, m4Identity, m4Point, norm, tidy } from './vec.js';
import { objectsOf, worldMatrix, localMatrix, descendantsOf, getObject } from './design.js';
import { faceNormal, rayFace, raySegment, meshEdges } from './mesh.js';

/**
 * Every part (an object with a mesh) the scope shows: [{ path, object, id, scope, name, matrix, mesh, solid, mass,
 * mirrored, self }]. `object` is the scope's own object that's picked for it (the part itself, or the instance it is
 * in); `path` names it through the instances ('o7/o3'); `matrix` places it in the scope's frame; `self` is the part's
 * own object.
 */
export function parts(design, opts = {}) {
  return walkAll(design, opts).filter((e) => e.obj.mesh).map((e) => ({
    path: e.path, object: e.pick, id: e.obj.id, scope: e.scope, name: e.obj.name, matrix: e.matrix, mesh: e.obj.mesh,
    solid: e.obj.solid, mass: e.obj.mass, mirrored: e.mirrored, self: e.obj,
  }));
}
/**
 * Every object the scope shows, with a mesh or not (groups, instances), instances opened: [{ path, pick, object (the
 * object itself), scope, matrix, mirrored }]; `pick` is what parts() calls `object`.
 */
export function everyObject(design, opts = {}) {
  return walkAll(design, opts).map((e) => ({ path: e.path, pick: e.pick, object: e.obj, scope: e.scope, matrix: e.matrix, mirrored: e.mirrored }));
}
function walkAll(design, { scope = null, posed = false } = {}) {
  const out = [];
  walk(design, scope, m4Identity(), '', null, out, posed, new Set(scope ? [scope] : []));
  return out;
}
/** An object's matrix in its scope's frame, as worldMatrix makes it, its parents found by id (a design of thousands of parts stays quick). */
function chainMatrix(o, byId, posed) {
  let m = localMatrix(o, { posed });
  const seen = new Set([o.id]);
  for (let p = o.parent ? byId.get(o.parent) : null; p && !seen.has(p.id); p = p.parent ? byId.get(p.parent) : null) { seen.add(p.id); m = m4Mul(localMatrix(p, { posed }), m); }
  return m;
}
function walk(design, scope, base, prefix, owner, out, posed, open) {
  const objs = objectsOf(design, scope), byId = new Map(objs.map((o) => [o.id, o]));
  for (const o of objs) {
    const m = m4Mul(base, chainMatrix(o, byId, posed)), path = prefix + o.id, pick = owner ?? o.id;
    out.push({ path, pick, obj: o, scope, matrix: m, mirrored: m4Det(m) < 0 });
    if (o.prefab && !open.has(o.prefab) && open.size < 32 && design.prefabs.some((p) => p.id === o.prefab)) {
      open.add(o.prefab);
      walk(design, o.prefab, m, path + '/', pick, out, posed, open);
      open.delete(o.prefab);
    }
  }
}

/** Every face of every part, in the scope's frame: [{ path, object, face, finish, points, normal }], wound outward. */
export function worldFaces(design, opts = {}) {
  const out = [];
  for (const p of parts(design, opts)) {
    const vs = p.mesh.vertices.map((v) => m4Point(p.matrix, v));
    p.mesh.faces.forEach((f, i) => {
      const loop = p.mirrored ? [...f.loop].reverse() : f.loop;
      out.push({ path: p.path, object: p.object, face: i, finish: f.finish, points: loop.map((k) => vs[k]), normal: faceNormal(vs, loop) });
    });
  }
  return out;
}

/** The first face a ray (origin, direction) meets: { object, path, face, point, distance, normal } or null. */
export function pickFace(design, origin, dir, opts = {}) {
  const d = norm(dir);
  let best = null;
  for (const p of parts(design, opts)) {
    const vs = p.mesh.vertices.map((v) => m4Point(p.matrix, v));
    p.mesh.faces.forEach((f, i) => {
      const loop = p.mirrored ? [...f.loop].reverse() : f.loop, hit = rayFace(origin, d, vs, loop);
      if (hit && (!best || hit.t < best.distance)) best = { object: p.object, path: p.path, face: i, point: hit.point, distance: hit.t, normal: hit.normal };
    });
  }
  return best;
}

/**
 * The edge of an object's own mesh nearest a ray, within `maxDistance` (in the scope's units) of it: { edge: [a, b],
 * distance, point } or null. For choosing edges to chamfer.
 */
export function pickEdge(design, id, origin, dir, { scope = null, maxDistance = Infinity, posed = false } = {}) {
  const o = getObject(design, id, { scope });
  if (!o.mesh) return null;
  const m = worldMatrix(design, id, { scope, posed }), vs = o.mesh.vertices.map((v) => m4Point(m, v)), d = norm(dir);
  let best = null;
  for (const e of meshEdges(o.mesh)) {
    const r = raySegment(origin, d, vs[e.a], vs[e.b]);
    if (r.distance <= maxDistance && (!best || r.distance < best.distance - 1e-12 || (Math.abs(r.distance - best.distance) <= 1e-12 && r.t < best.t))) best = { edge: [e.a, e.b], distance: r.distance, point: r.point, t: r.t };
  }
  return best && { edge: best.edge, distance: best.distance, point: best.point };
}

/** The bounds of chosen objects (with all inside them, instances opened) in the scope's frame: { min, max }. */
export function selectionBounds(design, ids, { scope = null, posed = false } = {}) {
  const members = new Set();
  for (const id of ids) { members.add(id); for (const k of descendantsOf(design, id, { scope })) members.add(k); }
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const take = (p) => { for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } };
  const shown = new Set();
  for (const p of parts(design, { scope, posed })) {
    if (!members.has(p.object)) continue;
    shown.add(p.object);
    for (const v of p.mesh.vertices) take(m4Point(p.matrix, v));
  }
  // an object with nothing to show still has its place
  for (const id of members) if (!shown.has(id)) { const m = worldMatrix(design, id, { scope, posed }); take([m[12], m[13], m[14]]); }
  return { min: lo, max: hi };
}
/** The middle of the chosen objects' bounds. */
export function selectionCenter(design, ids, opts = {}) {
  const b = selectionBounds(design, ids, opts);
  return b.min.map((v, k) => tidy((v + b.max[k]) / 2));
}
/** The size of the bounds of everything the scope shows (for framing a view). */
export function sceneBounds(design, opts = {}) {
  const ids = objectsOf(design, opts.scope ?? null).filter((o) => !o.parent).map((o) => o.id);
  return ids.length ? selectionBounds(design, ids, opts) : { min: [0, 0, 0], max: [0, 0, 0] };
}
