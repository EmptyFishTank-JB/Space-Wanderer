// Saving, loading and exporting. A design saves as JSON text, versioned (format and schema), and loads back checked
// (and brought up to date when an older schema needs it). Export writes a design the way the game's ship proposals
// are written (proposals/<id>/geometry.json and materials.json, as tools/ship-import.mjs reads them): every face of
// every part (prefab instances opened, rest pose) as a polygon in the ship's frame (meters, +X fore, +Y starboard, +Z
// up: the design's own frame, +Y north to port, with Y turned over: toShip), wound outward, split into convex pieces
// where it isn't convex (the game draws convex polygons), with the finishes the faces use; a design brought in from a
// proposal (proposal.js) writes the records it came from and what it keeps of the proposal back as they were; and
// beside them what the proposal format has no place for yet: each part's records, solidity and mass, and the axes.
// Pure: no DOM.
import { m4Point, m4Dir, norm } from './vec.js';
import { DESIGN_FORMAT, DESIGN_SCHEMA, slug, defaultFinishes, totalMass } from './design.js';
import { parts, everyObject } from './scene.js';
import { convexPieces, validateMesh } from './mesh.js';
import { partFaces } from '../ships/build.js';
import { recordKind, fittingRecord, ordered, joinMaterials, rounding } from './proposal.js';
import { validateFinish } from './textures.js';
import { prefabContains } from './prefabs.js';
import { cleanReferences } from './references.js';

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
  // the reference images (references.js): kept as they are when they read, left out (and said) when they don't
  if (d.references !== undefined) { const r = cleanReferences(d.references); d.references = r.references; warnings.push(...r.warnings); }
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

/** A point or a direction from the design's frame (+Y north, to port) to the game ship's (+Y starboard). */
const toShip = (v) => [v[0], -v[1], v[2]];
const copy = (x) => JSON.parse(JSON.stringify(x));
/**
 * The design as a ship proposal: { geometry, materials, files: { 'geometry.json', 'materials.json', … }, warnings }.
 * Every part's faces in the ship's frame (meters, +X fore, +Y starboard, +Z up), wound outward, convex: the exterior's
 * polygons, and the interior's (a part inside a room's group, from an imported proposal, is a fitting of that room).
 * A part brought in from a proposal (proposal.js) writes the records it came from: a fitting still its shape (moved,
 * or painted, at most) as the record it was, a face as its record with its corners now; what the design keeps of the
 * proposal (rooms, portals, windows, interactions, ladders, landmarks, spawn, the ship's own fields, the materials
 * file's, every other field, its other files: actions, wiring) goes back as it was, so a proposal imported and
 * exported unchanged comes back the same. Beside them what the proposal format has no place for yet: `parts` (each
 * part's records, solidity and mass) and `axes`. `meta` sets the ship's own fields (id, name, role, manufacturer,
 * sizeClass, design, revision); a design of its own gets a new ship record from them.
 */
export function exportProposal(design, meta = {}) {
  const P = design.proposal && typeof design.proposal === 'object' ? design.proposal : null, warnings = [];
  const shipIn = P && P.geometry && P.geometry.ship && typeof P.geometry.ship === 'object' ? P.geometry.ship : null;
  const id = meta.id ? (/^[a-z0-9][a-z0-9_-]*$/.test(meta.id) ? meta.id : slug(meta.id)) : shipIn && shipIn.id !== undefined ? shipIn.id : slug(design.id || design.name);
  const out = { exterior: [], interior: [] }, taken = { exterior: new Set(), interior: new Set() }, takenBase = new Set();
  const rank = { exterior: new Map(), interior: new Map() };
  if (P && P.order) for (const L of ['exterior', 'interior']) (P.order[L] || []).forEach((rid, i) => { if (rid !== null && !rank[L].has(rid)) rank[L].set(rid, i); });
  let seq = 0;
  const fresh = (L, want) => { let rid = want, n = 2; while (taken[L].has(rid)) rid = `${want}_${n++}`; taken[L].add(rid); return rid; };
  const push = (L, rec) => { const first = !taken[L].has(rec.id); rec.id = fresh(L, rec.id); out[L].push({ rec, key: first && rank[L].has(rec.id) ? rank[L].get(rec.id) : Infinity, seq: seq++ }); return rec.id; };
  // each scope's objects by id, to find a part's room (its nearest group that is a room's)
  const byScope = new Map([[null, new Map(design.objects.map((o) => [o.id, o]))], ...design.prefabs.map((p) => [p.id, new Map(p.objects.map((o) => [o.id, o]))])]);
  const roomGroup = (o, scope, ...more) => {
    for (const [obj, sc] of [[o, scope], ...more]) {
      const m = byScope.get(sc) || new Map();
      for (let q = obj && obj.parent ? m.get(obj.parent) : null, n = 0; q && n < 64; q = q.parent ? m.get(q.parent) : null, n++) if (q.proposal && 'room' in q.proposal) return q;
      if (obj && obj !== o && obj.proposal && 'room' in obj.proposal) return obj;
    }
    return null;
  };
  const partsOut = [], axes = [], all = parts(design);
  // the numbers rounded to the float noise of the design's size (a proposal's own come back as they were)
  let size = 0;
  for (const p of all) { p.world = p.mesh.vertices.map((v) => m4Point(p.matrix, v)); for (const v of p.world) size = Math.max(size, Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2])); }
  const r9 = rounding(size);
  for (const p of all) {
    const o = p.self, Q = o.proposal && typeof o.proposal === 'object' ? o.proposal : null;
    const rg = roomGroup(o, p.scope, ...(p.scope ? [[byScope.get(null).get(p.object), null]] : []));
    const L = rg ? 'interior' : Q && Q.list === 'interior' ? 'interior' : 'exterior';
    const room = rg ? rg.proposal.room : undefined;
    const world = p.world, ids = [];
    // a record's own fields set as the part now has them: its name, its solidity, its room
    const own = (rec, hadName) => {
      if (Q && o.name !== Q.name && (hadName || 'name' in rec)) rec.name = o.name;
      if (Q && o.solid !== Q.solid) rec.solid = o.solid;
      if (L === 'interior' && room !== undefined && room !== null && rec.room !== room) rec.room = room;
      return rec;
    };
    // a fitting that is still its shape: the record it was
    if (Q && (Q.kind === 'box' || Q.kind === 'panel')) {
      const loops = p.mesh.faces.map((f) => (p.mirrored ? [...f.loop].reverse() : f.loop));
      const rec = fittingRecord(o, p.matrix, p.mesh.faces.length, (i) => loops[i].map((k) => world[k]), p.mesh.faces.map((f) => f.finish), r9);
      if (rec) {
        ids.push(push(L, ordered(own(rec, 'name' in Q.record), Object.keys(Q.record))));
        partsOut.push({ id: p.path, name: p.name, solid: p.solid, mass: p.mass, faces: ids, ...(L === 'interior' ? { list: 'interior' } : {}) });
        continue;
      }
    }
    // anything else: its faces as flat polygons (a face from a proposal as its own record)
    let base;
    if (Q && (Q.kind === 'box' || Q.kind === 'panel')) base = String(Q.record.id);
    else { base = slug(p.name); if (takenBase.has(base)) base = `${base}_${slug(p.path)}`; takenBase.add(base); }
    const vs = world.map((v) => toShip(v).map(r9));
    p.mesh.faces.forEach((f, i) => {
      // (turning Y over mirrors every face, so each loop is turned round to stay wound outward: back again for a part
      // that was mirrored already)
      // (a face from a proposal is written whole, as the proposal had it)
      const loop = p.mirrored ? f.loop : [...f.loop].reverse(), mine = f.ref !== undefined && f.ref !== null;
      const pieces = mine ? [loop] : convexPieces(vs, loop);
      pieces.forEach((piece, k) => {
        const vertices = piece.map((j) => [...vs[j]]);
        let rec;
        if (mine) {
          rec = { id: k ? `${f.ref}_${k}` : f.ref, ...(Q && Q.fields ? copy(Q.fields) : {}), ...(f.rec ? copy(f.rec) : {}), vertices };
          if (f.finish !== undefined) rec.material = f.finish;
          rec = ordered(own(rec, false), Q && Q.order);
        } else {
          const rid = pieces.length > 1 ? `${base}_${i}_${k}` : `${base}_${i}`, material = f.finish || 'steel';
          if (Q && Q.kind === 'faces') rec = ordered(own({ id: rid, ...copy(Q.fields || {}), material, vertices }, false), Q.order);
          else if (Q && Q.record) {
            // a fitting no longer its shape: its faces, with its room, name and solidity
            const keep = {};
            for (const kk of ['name', 'room', 'solid', 'editorId']) if (kk in Q.record) keep[kk] = copy(Q.record[kk]);
            rec = own({ id: rid, ...keep, material, vertices }, false);
          } else rec = L === 'interior' ? own({ id: rid, room: room ?? null, material, vertices }, false) : { id: rid, material, vertices };
        }
        ids.push(push(L, rec));
      });
    });
    partsOut.push({ id: p.path, name: p.name, solid: p.solid, mass: p.mass, faces: ids, ...(L === 'interior' ? { list: 'interior' } : {}) });
  }
  // records of a shape the editor doesn't read, back where they were
  if (P && P.unread) for (const L of ['exterior', 'interior']) for (const u of P.unread[L] || []) out[L].push({ rec: copy(u.record), key: u.at, seq: seq++ });
  const lists = {};
  for (const L of ['exterior', 'interior']) lists[L] = out[L].sort((a, b) => a.key - b.key || a.seq - b.seq).map((x) => x.rec);
  // the axes, wherever they are (on parts, groups or inside instances), in the ship's frame
  for (const e of everyObject(design)) for (const a of e.object.axes || []) {
    // (the direction turned round as well, so the same angles turn the same way once Y is turned over)
    axes.push({ object: e.path, name: a.name, origin: toShip(m4Point(e.matrix, a.origin)).map(r9), direction: toShip(norm(m4Dir(e.matrix, a.direction))).map((c) => r9(-c)), min: a.min, max: a.max, speed: a.speed });
  }
  // the finishes: those the faces use (a fitting's bevels and a panel's edges too), and a proposal's own, in its order
  const used = new Set();
  for (const L of ['exterior', 'interior']) for (const r of lists[L]) {
    const kind = recordKind(r);
    if (!kind) continue;
    if (kind === 'face') { if (r.material !== undefined || !P) used.add(r.material || 'steel'); continue; }
    used.add(r.material || 'steel');
    if (kind === 'box' && r.edgeMaterial) used.add(r.edgeMaterial);
    if (kind === 'panel') used.add(r.edgeMaterial || 'terminal_trim');
  }
  const names = P && P.materials ? [...P.materials.names.filter((k) => design.finishes[k]), ...[...used].filter((k) => !P.materials.names.includes(k))] : [...used];
  const materials = {};
  for (const k of names) {
    if (design.finishes[k]) materials[k] = copy(design.finishes[k]);
    else warnings.push(`a face uses ${k}, which isn't among the design's finishes (the game shows it as steel)`);
  }
  // the bounds of the exterior as the game builds it
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const r of lists.exterior) {
    const kind = recordKind(r);
    const pts = kind === 'face' ? r.vertices : kind ? partFaces(r).flatMap((f) => f.pts) : [];
    for (const v of pts) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); }
  }
  const noExt = !(lo[0] <= hi[0]);
  if (!lists.exterior.length && !lists.interior.length && !(P && P.geometry && Array.isArray(P.geometry.rooms) && P.geometry.rooms.length)) warnings.push('nothing to export: the design has no parts');
  const bounds = noExt ? [[0, 0, 0], [0, 0, 0]] : [lo.map(r9), hi.map(r9)];
  const dims = { length: r9(bounds[1][0] - bounds[0][0]), beam: r9(bounds[1][1] - bounds[0][1]), height: r9(bounds[1][2] - bounds[0][2]) };
  let ship;
  if (shipIn) {
    ship = copy(shipIn);
    ship.id = id;
    for (const k of ['name', 'role', 'manufacturer', 'sizeClass', 'design', 'revision']) if (meta[k] !== undefined && meta[k] !== null && meta[k] !== '') ship[k] = meta[k];
    // the ship's bounds as the proposal had them (its author's, which may reach past the plates: a canopy's rake), moved
    // as far as the exterior's own have moved since it came in
    const box = (a) => Array.isArray(a) && a.length === 2 && a.every((q) => Array.isArray(q) && q.length === 3 && q.every(Number.isFinite));
    const was = P.extent && box(P.extent) ? P.extent : null;
    if (!noExt && 'bounds' in shipIn && !(was && bounds.every((q, i) => q.every((v, k) => Math.abs(v - was[i][k]) <= 1e-6)))) {
      ship.bounds = box(shipIn.bounds) && was ? shipIn.bounds.map((q, i) => q.map((v, k) => r9(v + bounds[i][k] - was[i][k]))) : bounds;
      if ('dimensions' in shipIn) ship.dimensions = { length: r9(ship.bounds[1][0] - ship.bounds[0][0]), beam: r9(ship.bounds[1][1] - ship.bounds[0][1]), height: r9(ship.bounds[1][2] - ship.bounds[0][2]) };
    }
    const mass = totalMass(design);
    if (mass > 0) ship.mass = mass;
  } else {
    ship = {
      id, name: meta.name || design.name, role: meta.role || '', manufacturer: meta.manufacturer || '', sizeClass: meta.sizeClass || 'small',
      axes: { x: 'fore', y: 'starboard', z: 'up' }, units: 'meters', design: meta.design || '',
      bounds, dimensions: dims, mass: totalMass(design), revision: meta.revision || 1,
    };
  }
  let geometry;
  if (P) {
    geometry = {};
    for (const k of P.keys || []) geometry[k] = k === 'exterior' ? lists.exterior : k === 'interior' ? lists.interior : k === 'ship' ? ship : copy(P.geometry[k]);
    if (!('ship' in geometry)) geometry.ship = ship;
    if (!('exterior' in geometry) && lists.exterior.length) geometry.exterior = lists.exterior;
    if (!('interior' in geometry) && lists.interior.length) geometry.interior = lists.interior;
    geometry.parts = partsOut;
    geometry.axes = axes;
  } else geometry = { schema: 1, ship, exterior: lists.exterior, rooms: [], portals: [], windows: [], interior: lists.interior, interactions: [], spawn: null, landmarks: {}, parts: partsOut, axes };
  const mats = (P && P.materials && joinMaterials(P.materials, materials)) || { format: `${id}-materials`, version: 1, materials };
  const files = { 'geometry.json': formatProposal(geometry), 'materials.json': JSON.stringify(mats, null, 2) + '\n' };
  if (P && P.files) for (const [name, data] of Object.entries(P.files)) if (!(name in files)) files[name] = typeof data === 'string' ? data : JSON.stringify(data, null, 2) + '\n';
  return { geometry, materials: mats, files, warnings };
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
