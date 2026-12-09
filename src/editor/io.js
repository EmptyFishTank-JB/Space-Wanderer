// Saving, loading and exporting. A design saves as JSON text, versioned (format and schema), and loads back checked
// (and brought up to date when an older schema needs it). Export writes a design the way the game's ship proposals
// are written (proposals/<id>/geometry.json and materials.json, as tools/ship-import.mjs reads them): every face of
// every part (prefab instances opened, rest pose) as an exterior polygon in the ship's frame (meters, +X fore, +Y
// starboard, +Z up: the design's own frame, +Y north to port, with Y turned over: toShip), wound outward, split into convex pieces where it isn't convex (the game draws convex polygons),
// with the finishes the faces use; and beside them what the proposal format has no place for yet: each part's
// solidity and mass, and the axes. Pure: no DOM.
import { m4Point, m4Dir, norm, tidy } from './vec.js';
import { DESIGN_FORMAT, DESIGN_SCHEMA, slug, defaultFinishes, totalMass } from './design.js';
import { parts, everyObject } from './scene.js';
import { convexPieces, validateMesh } from './mesh.js';
import { validateFinish } from './textures.js';
import { prefabContains } from './prefabs.js';

/** A design as the text of its file. */
export function saveDesign(design) {
  return JSON.stringify({ ...design, format: DESIGN_FORMAT, schema: DESIGN_SCHEMA });
}

/**
 * A design back from its file's text: { ok, design, warnings } or { ok: false, reason }. Missing fields are filled,
 * a counter for ids set past every id in it; a design from a newer editor, or one that doesn't hold together (an id
 * twice, a parent or prefab that isn't there, a prefab holding itself, a face's corner out of range) is refused.
 */
export function loadDesign(text) {
  let d;
  try { d = typeof text === 'string' ? JSON.parse(text) : JSON.parse(JSON.stringify(text)); } catch (e) { return { ok: false, reason: `not JSON: ${e.message}` }; }
  if (!d || d.format !== DESIGN_FORMAT) return { ok: false, reason: 'not a design file' };
  if (!(d.schema >= 1)) return { ok: false, reason: 'no schema version' };
  if (d.schema > DESIGN_SCHEMA) return { ok: false, reason: `made by a newer editor (schema ${d.schema}; this one reads up to ${DESIGN_SCHEMA})` };
  const warnings = [];
  d.name = d.name || 'Untitled design';
  d.id = d.id || slug(d.name);
  d.axes = d.axes || { x: 'east, fore', y: 'north, port', z: 'up' };
  d.units = d.units || 'meters';
  d.objects = d.objects || [];
  d.joins = d.joins || [];
  d.prefabs = d.prefabs || [];
  d.finishes = d.finishes || defaultFinishes();
  // fields filled only where missing, so a design saved, loaded and saved again is the same text
  const fill = (o, k, v) => { if (o[k] === undefined || o[k] === null) o[k] = v; };
  for (const p of d.prefabs) { fill(p, 'objects', []); fill(p, 'joins', []); }
  for (const o of [...d.objects, ...d.prefabs.flatMap((p) => p.objects)]) {
    fill(o, 'name', o.id);
    if (o.parent === undefined) o.parent = null;
    fill(o, 'transform', {});
    fill(o.transform, 'position', [0, 0, 0]); fill(o.transform, 'rotation', [0, 0, 0, 1]); fill(o.transform, 'scale', [1, 1, 1]);
    if (o.mesh === undefined) o.mesh = null;
    if (o.prefab === undefined) o.prefab = null;
    fill(o, 'solid', true); fill(o, 'mass', 0); fill(o, 'snaps', []); fill(o, 'axes', []);
  }
  const problems = validateDesign(d);
  if (problems.errors.length) return { ok: false, reason: problems.errors[0], problems: problems.errors };
  warnings.push(...problems.warnings);
  // the id counter past every id in use, so new ones never clash
  let top = 0;
  const seen = (id) => { const m = /^[a-z](\d+)$/.exec(String(id)); if (m) top = Math.max(top, +m[1]); };
  for (const p of d.prefabs) { seen(p.id); for (const j of p.joins) seen(j.id); }
  for (const j of d.joins) seen(j.id);
  for (const o of [...d.objects, ...d.prefabs.flatMap((p) => p.objects)]) { seen(o.id); o.snaps.forEach((s) => seen(s.id)); o.axes.forEach((a) => seen(a.id)); }
  d.nextId = Math.max(d.nextId || 1, top + 1);
  return { ok: true, design: d, warnings };
}

/** What doesn't hold together in a design: { errors, warnings } (texts). */
export function validateDesign(d) {
  const errors = [], warnings = [], ids = new Set();
  const nums = (a, n) => Array.isArray(a) && a.length === n && a.every((v) => typeof v === 'number' && Number.isFinite(v));
  const prefabIds = new Set(d.prefabs.map((p) => p.id));
  if (prefabIds.size !== d.prefabs.length) errors.push('two prefabs with the same id');
  const scopes = [{ name: 'the design', holder: d, scope: null }, ...d.prefabs.map((p) => ({ name: `prefab ${p.name}`, holder: p, scope: p.id }))];
  for (const { name, holder, scope } of scopes) {
    const here = new Map(holder.objects.map((o) => [o.id, o]));
    for (const o of holder.objects) {
      if (!o.id || ids.has(o.id)) errors.push(`object id ${o.id} used twice`);
      ids.add(o.id);
      if (o.parent && !here.has(o.parent)) errors.push(`${o.name} (${name}) has a parent that isn't there`);
      const t = o.transform;
      if (!nums(t.position, 3) || !nums(t.rotation, 4) || !nums(t.scale, 3)) errors.push(`${o.name} has a broken transform`);
      else if (t.scale.some((v) => v === 0)) errors.push(`${o.name} has a zero scale`);
      if (o.prefab && !prefabIds.has(o.prefab)) errors.push(`${o.name} is an instance of a prefab that isn't there`);
      if (o.prefab && scope && prefabContains(d, o.prefab, scope)) errors.push(`prefab ${scope} holds itself`);
      if (o.mesh) {
        const v = validateMesh(o.mesh);
        if (!v.ok) {
          const fatal = v.problems.filter((p) => /out of range|not a mesh|no loop|three numbers/.test(p));
          if (fatal.length) errors.push(`${o.name}: ${fatal[0]}`);
          else warnings.push(...v.problems.map((p) => `${o.name}: ${p}`));
        }
        for (const f of o.mesh.faces) if (f.finish && !d.finishes[f.finish]) { warnings.push(`${o.name} uses a finish that isn't in the design (${f.finish})`); break; }
      }
    }
    // no loops of parents
    for (const o of holder.objects) {
      const seen = new Set([o.id]);
      for (let p = here.get(o.parent); p; p = here.get(p.parent)) { if (seen.has(p.id)) { errors.push(`${o.name} is inside itself`); break; } seen.add(p.id); }
    }
    for (const j of holder.joins || []) if (!here.has(j.a.object) || !here.has(j.b.object)) warnings.push(`a join in ${name} to an object that isn't there (${j.id})`);
  }
  for (const [k, f] of Object.entries(d.finishes || {})) { const p = validateFinish(f); if (p.length) warnings.push(`finish ${k}: ${p[0]}`); }
  return { errors: [...new Set(errors)], warnings };
}

const r5 = (v) => tidy(v, 1e5);
/**
 * The design as a ship proposal: { geometry, materials, files: { 'geometry.json', 'materials.json' }, warnings }.
 * geometry has the proposal's fields (schema, ship, exterior, rooms, portals, windows, interior, interactions, spawn,
 * landmarks; those the editor doesn't make yet are empty), and `parts` (each with its solidity, mass and exterior
 * face ids) and `axes`, in the ship's frame. `meta` fills the ship's own fields (role, manufacturer, sizeClass,
 * design, revision).
 */
/** A point or a direction from the design's frame (+Y north, to port) to the game ship's (+Y starboard). */
const toShip = (v) => [v[0], -v[1], v[2]];
export function exportProposal(design, meta = {}) {
  const id = slug(meta.id || design.id || design.name), warnings = [];
  const exterior = [], partsOut = [], used = new Set(), taken = new Set(), axes = [];
  for (const p of parts(design)) {
    let base = slug(p.name);
    if (taken.has(base)) base = `${base}_${slug(p.path)}`;
    taken.add(base);
    const vs = p.mesh.vertices.map((v) => toShip(m4Point(p.matrix, v)).map(r5)), ids = [];
    p.mesh.faces.forEach((f, i) => {
      // (turning Y over mirrors every face, so each loop is turned round to stay wound outward: back again for a part
      // that was mirrored already)
      const loop = p.mirrored ? f.loop : [...f.loop].reverse(), pieces = convexPieces(vs, loop), material = f.finish || 'steel';
      used.add(material);
      pieces.forEach((piece, k) => {
        const fid = pieces.length > 1 ? `${base}_${i}_${k}` : `${base}_${i}`;
        exterior.push({ id: fid, material, vertices: piece.map((j) => [...vs[j]]) });
        ids.push(fid);
      });
    });
    partsOut.push({ id: p.path, name: p.name, solid: p.solid, mass: p.mass, faces: ids });
  }
  // the axes, wherever they are (on parts, groups or inside instances), in the ship's frame
  for (const e of everyObject(design)) for (const a of e.object.axes || []) {
    // (the direction turned round as well, so the same angles turn the same way once Y is turned over)
    axes.push({ object: e.path, name: a.name, origin: toShip(m4Point(e.matrix, a.origin)).map(r5), direction: toShip(norm(m4Dir(e.matrix, a.direction))).map((c) => r5(-c)), min: a.min, max: a.max, speed: a.speed });
  }
  const materials = {};
  for (const k of used) {
    if (design.finishes[k]) materials[k] = JSON.parse(JSON.stringify(design.finishes[k]));
    else warnings.push(`a face uses ${k}, which isn't among the design's finishes (the game shows it as steel)`);
  }
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const e of exterior) for (const v of e.vertices) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); }
  const empty = !exterior.length;
  if (empty) warnings.push('nothing to export: the design has no parts');
  const bounds = empty ? [[0, 0, 0], [0, 0, 0]] : [lo.map(r5), hi.map(r5)];
  const ship = {
    id, name: meta.name || design.name, role: meta.role || '', manufacturer: meta.manufacturer || '', sizeClass: meta.sizeClass || 'small',
    axes: { x: 'fore', y: 'starboard', z: 'up' }, units: 'meters', design: meta.design || '',
    bounds, dimensions: { length: r5(bounds[1][0] - bounds[0][0]), beam: r5(bounds[1][1] - bounds[0][1]), height: r5(bounds[1][2] - bounds[0][2]) },
    mass: totalMass(design), revision: meta.revision || 1,
  };
  const geometry = { schema: 1, ship, exterior, rooms: [], portals: [], windows: [], interior: [], interactions: [], spawn: null, landmarks: {}, parts: partsOut, axes };
  const mats = { format: `${id}-materials`, version: 1, materials };
  return { geometry, materials: mats, files: { 'geometry.json': formatProposal(geometry), 'materials.json': JSON.stringify(mats, null, 2) + '\n' }, warnings };
}
/** The proposal's layout: each top-level field on a line, each item of a list on its own line. */
export function formatProposal(g) {
  const out = ['{'], keys = Object.keys(g);
  keys.forEach((k, i) => {
    const v = g[k], comma = i < keys.length - 1 ? ',' : '';
    if (Array.isArray(v) && v.length) out.push(`  ${JSON.stringify(k)}: [`, v.map((x) => `    ${JSON.stringify(x)}`).join(',\n'), `  ]${comma}`);
    else out.push(`  ${JSON.stringify(k)}: ${JSON.stringify(v)}${comma}`);
  });
  out.push('}');
  return out.join('\n') + '\n';
}
