// Fabrication operations on a design's parts, in meters: chamfering a part's edges, making a part again from new
// parameters (a primitive's or a sweep's, while it's unchanged since), and what the page shows about a part's mesh.
// Pure: no DOM.
import { m4Scale } from './vec.js';
import { getObject, applyScale, setPrimitiveParams } from './design.js';
import { transformMesh, isClosed, meshVolume, meshArea, validateMesh } from './mesh.js';
import { chamfer, convexEdges } from './chamfer.js';
import { sweep } from './sweep.js';

/**
 * A part's edges chamfered (chamfer.js): `edges` 'all' or [[a, b]] (its mesh's vertex indices), `distance` in meters
 * as the part is seen (its scale is folded into its mesh first, nothing moving). { ok, chamfered, skipped } or
 * { ok: false, reason }, the part unchanged.
 */
export function chamferObject(design, id, { edges = 'all', distance, finish = null, scope = null } = {}) {
  const o = getObject(design, id, { scope });
  if (!o.mesh) return { ok: false, reason: 'a group or an instance has no faces of its own: chamfer its parts (in the prefab, for an instance)' };
  const s = o.transform.scale, seen = s.every((v) => v === 1) ? o.mesh : transformMesh(o.mesh, m4Scale(s));
  const r = chamfer(seen, { edges, distance, finish });
  if (!r.ok) return r;
  applyScale(design, id, { scope });
  o.mesh = r.mesh;
  delete o.source;
  return { ok: true, chamfered: r.chamfered, skipped: r.skipped };
}
/** The edges of a part that a chamfer could cut (its convex ones), as [a, b]. */
export function chamferableEdges(design, id, { scope = null } = {}) {
  const o = getObject(design, id, { scope });
  return o.mesh ? convexEdges(o.mesh) : [];
}
/**
 * A part made again from new parameters: a primitive's (primitives.js) or a sweep's (sweep.js), merged over the ones
 * it was made with. Refused once its mesh has been changed some other way. { ok } or { ok: false, reason }.
 */
export function rebuild(design, id, params, { scope = null } = {}) {
  const o = getObject(design, id, { scope });
  if (!o.source) return { ok: false, reason: 'this part is no longer what it was made as (it has been changed since)' };
  if (o.source.kind !== 'sweep') return setPrimitiveParams(design, id, params, { scope });
  const all = { ...o.source.params, ...params };
  let mesh;
  try { mesh = sweep(all); } catch (e) { return { ok: false, reason: e.message }; }
  o.mesh = mesh;
  o.source = { kind: 'sweep', params: JSON.parse(JSON.stringify(all)) };
  return { ok: true };
}
/** What the page shows about a part's mesh: { vertices, faces, closed, volume (m³, scale folded in), area, problems }. */
export function meshInfo(design, id, { scope = null } = {}) {
  const o = getObject(design, id, { scope });
  if (!o.mesh) return null;
  const m = o.transform.scale.every((v) => v === 1) ? o.mesh : transformMesh(o.mesh, m4Scale(o.transform.scale));
  const closed = isClosed(m);
  return { vertices: m.vertices.length, faces: m.faces.length, closed, volume: closed ? meshVolume(m) : null, area: meshArea(m), problems: validateMesh(m, { closed }).problems };
}
