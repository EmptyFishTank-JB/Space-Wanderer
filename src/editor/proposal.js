// The game's ship proposals brought into the editor as designs, and the design written back as one. A proposal
// (proposals/<id>/geometry.json and materials.json, as tools/ship-import.mjs reads them; Codex's pack,
// proposals/codex-editor-assets/catalog-assets/<id>/, has the same files) is +X fore, +Y starboard, +Z up; a design
// is +X east (fore), +Y north (port), +Z up: every point has its Y turned over (toEditor, the same flip as io.js's
// toShip) and every face loop is turned round, so faces stay wound outward.
//
// What comes in as parts: the exterior's flat polygons gathered into parts by their ids' common stems (or their
// names, or the part an editor gave them: editorId, or the `parts` list an export of this editor writes) and by what
// touches (welded corners), so a hull is a sensible number of named parts; every fitting (a box, beveled as the game
// bevels it, src/ships/build.js partFaces; a panel with a depth, a slab; flat interior polygons, gathered the same way
// as the exterior's) a part, the interior's in a group for each room. Each face keeps its finish and the record it
// came from (`ref`, and the record's other fields on the part), so the export writes the same records back: a box or
// a panel that is still the shape it was (moved, or painted, at most) as the record it was, anything else as the
// polygons it is now. What the editor can't edit yet (rooms, portals, windows, interactions, ladders, shafts,
// landmarks, spawn, every other field, records of a shape it doesn't read, the materials file's own fields, actions
// and wiring) is kept with the design untouched, in the game's frame (design.proposal), and written back by the
// export. Also here: the rooms built as the game builds them (chamberFaces), to draw behind the parts, and the decks
// (the rooms' floors). Pure: no DOM.
import { partFaces, chamberFaces } from '../ships/build.js';
import { createDesign, slug, defaultFinishes, newId } from './design.js';
import { tidy } from './vec.js';

/** A point or a direction between the game's frame and the design's: Y turned over (its own inverse). */
export const toEditor = (p) => [p[0], -p[1], p[2]];
const finite3 = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite);
const clone = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
/** Where corners closer than this (m) are made one. */
export const WELD = 1e-6;

/** What a proposal's record is: 'box' (a beveled solid), 'panel' (a slab: vertices and a depth), 'face' (a flat polygon), or null (a shape the editor doesn't read: kept as it is). */
export function recordKind(r) {
  if (!r || typeof r !== 'object' || (typeof r.id !== 'string' && typeof r.id !== 'number')) return null;
  if (Array.isArray(r.box) && r.box.length === 6 && r.box.every(Number.isFinite) && r.box[3] > r.box[0] && r.box[4] > r.box[1] && r.box[5] > r.box[2]) return 'box';
  if (Array.isArray(r.vertices) && r.vertices.length >= 3 && r.vertices.every(finite3)) return r.depth > 0 ? 'panel' : 'face';
  return null;
}
/** An id's stem: up to its first number ('pressure_hull_3_2_crew_porthole_0' → 'pressure_hull', 'panel-12' → 'panel'). */
export function idStem(id) {
  const t = String(id).split(/[_\-\s]+/).filter(Boolean), k = t.findIndex((x) => /^\d+(\.\d+)?$/.test(x));
  return (k > 0 ? t.slice(0, k) : k === 0 ? t : t).join('_') || String(id);
}
/** A readable name from an id: 'pilot_seat_back' → 'Pilot seat back'. */
export function niceName(id) {
  const s = String(id).replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim() || String(id);
  return s[0].toUpperCase() + s.slice(1);
}
const tokens = (s) => String(s).split(/[_\-\s·]+/).filter(Boolean);
/** Whether one stem is the other's first words ('recovery_pod' and 'recovery_pod_aft'): parts of one thing. */
const prefixOf = (a, b) => { const x = tokens(a), y = tokens(b); const [s, l] = x.length <= y.length ? [x, y] : [y, x]; return s.length > 0 && s.every((w, i) => w === l[i]); };

/** Corners welded by a grid of `eps` (looking in the neighboring cells too): ids for points. */
function welder(eps = WELD) {
  const cells = new Map(), pts = [];
  const near = (i, p) => Math.abs(pts[i][0] - p[0]) <= eps && Math.abs(pts[i][1] - p[1]) <= eps && Math.abs(pts[i][2] - p[2]) <= eps;
  return {
    pts,
    id(p) {
      const q0 = Math.round(p[0] / eps), q1 = Math.round(p[1] / eps), q2 = Math.round(p[2] / eps), own = cells.get(q0 + ',' + q1 + ',' + q2);
      if (own) for (const i of own) if (near(i, p)) return i;
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
        if (!dx && !dy && !dz) continue;
        const c = cells.get((q0 + dx) + ',' + (q1 + dy) + ',' + (q2 + dz));
        if (c) for (const i of c) if (near(i, p)) return i;
      }
      const i = pts.length, k = q0 + ',' + q1 + ',' + q2;
      pts.push(p);
      if (own) own.push(i); else cells.set(k, [i]);
      return i;
    },
  };
}
/** A union-find over n items. */
function unions(n) {
  const up = Array.from({ length: n }, (_, i) => i);
  const find = (i) => { while (up[i] !== i) { up[i] = up[up[i]]; i = up[i]; } return i; };
  return { find, join: (a, b) => { const x = find(a), y = find(b); if (x !== y) up[Math.max(x, y)] = Math.min(x, y); } };
}

/**
 * Pieces of one name that touch without sharing a corner joined into one part: those of a size (within SIZE of each
 * other) whose bounds come within NEAR (a tread's shoes, a wheel's rings, a dome's courses), then a much smaller one
 * standing on or in a bigger one's bounds (a lamp on a pad, a marking on an apron: within a hundredth of the bigger's
 * size), so a hull's small fittings join what they're fitted to but pieces of a size don't all run into one.
 */
const NEAR = 0.02, SIZE = 4;
function nearby(flat, keyOf, roomOf, ids, W, U) {
  const pieces = () => {
    const comps = new Map();
    flat.forEach((_, i) => {
      const q = keyOf[i];
      if (q.kind === 'listed' || q.kind === 'editor') return;
      const root = U.find(i);
      let c = comps.get(root);
      if (!c) comps.set(root, (c = { root, key: q.key + '|' + roomOf(i), lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] }));
      for (const v of ids[i]) { const p = W.pts[v]; for (let k = 0; k < 3; k++) { if (p[k] < c.lo[k]) c.lo[k] = p[k]; if (p[k] > c.hi[k]) c.hi[k] = p[k]; } }
    });
    const byKey = new Map();
    for (const c of comps.values()) { c.size = Math.hypot(c.hi[0] - c.lo[0], c.hi[1] - c.lo[1], c.hi[2] - c.lo[2]) || 1e-9; let a = byKey.get(c.key); if (!a) byKey.set(c.key, (a = [])); a.push(c); }
    return [...byKey.values()].filter((l) => l.length > 1);
  };
  for (const list of pieces()) {
    // swept along x: only those whose spans along it come within NEAR are compared
    list.sort((a, b) => a.lo[0] - b.lo[0]);
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length && list[b].lo[0] <= list[a].hi[0] + NEAR; b++) {
      const A = list[a], B = list[b];
      if (Math.max(A.size, B.size) > SIZE * Math.min(A.size, B.size)) continue;
      let gap = 0;
      for (let k = 0; k < 3; k++) gap = Math.max(gap, A.lo[k] - B.hi[k], B.lo[k] - A.hi[k]);
      if (gap <= NEAR) U.join(A.root, B.root);
    }
  }
  for (const list of pieces()) {
    if (list.length > 3000) continue;
    list.sort((a, b) => b.size - a.size);
    for (let s = 1; s < list.length; s++) {
      const small = list[s];
      for (let b = 0; b < s; b++) {
        const big = list[b], m = Math.max(NEAR, big.size * 0.01);
        if (big.size <= SIZE * small.size) break;
        if ([0, 1, 2].every((k) => small.lo[k] >= big.lo[k] - m && small.hi[k] <= big.hi[k] + m)) { U.join(big.root, small.root); break; }
      }
    }
  }
}

/**
 * A mesh from faces given as point lists (the design's frame, wound outward): corners welded; a face whose corners
 * would weld into one another keeps its own (so nothing of it is lost). `extra(i)` gives each face's other fields.
 */
function meshOf(loops, W, extra) {
  const vertices = [], local = new Map(), faces = [];
  const at = (g) => { let i = local.get(g); if (i === undefined) { i = vertices.length; local.set(g, i); vertices.push([...W.pts[g]]); } return i; };
  loops.forEach((pts, i) => {
    const g = pts.map((p) => W.id(p));
    let loop;
    if (new Set(g).size === g.length) loop = g.map(at);
    else loop = pts.map((p) => vertices.push([...p]) - 1);
    faces.push({ loop, ...extra(i) });
  });
  return { vertices, faces };
}
const centerOf = (vs) => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of vs) for (let k = 0; k < 3; k++) { if (p[k] < lo[k]) lo[k] = p[k]; if (p[k] > hi[k]) hi[k] = p[k]; }
  return lo.map((v, k) => tidy((v + hi[k]) / 2, 1e3));
};
/** The mesh moved so `c` is its origin. */
const around = (mesh, c) => ({ vertices: mesh.vertices.map((p) => [p[0] - c[0], p[1] - c[1], p[2] - c[2]]), faces: mesh.faces });

const isFinishMap = (x) => !!x && typeof x === 'object' && !Array.isArray(x) && Object.values(x).every((f) => f && typeof f === 'object' && Array.isArray(f.tile));
/**
 * A materials file split into its finishes and the rest of it (its own fields, in their order, with the finishes'
 * place kept): { finishes, envelope, path } (the finishes at envelope[path…]), or null. The game's files hold them
 * under `materials` ({ format, version, materials }), the concourse's a level further in; a bare map has no envelope.
 */
export function splitMaterials(m) {
  if (isFinishMap(m)) return { finishes: m, envelope: null, path: [] };
  const path = [];
  let cur = m;
  while (cur && typeof cur === 'object' && cur.materials && typeof cur.materials === 'object' && path.length < 4) {
    path.push('materials');
    if (isFinishMap(cur.materials)) {
      const envelope = clone(m);
      let at = envelope;
      for (const k of path.slice(0, -1)) at = at[k];
      at.materials = null;
      return { finishes: cur.materials, envelope, path };
    }
    cur = cur.materials;
  }
  return null;
}
/** A materials file put back together: its envelope with these finishes in their place. */
export function joinMaterials(meta, finishes) {
  if (!meta || !meta.envelope) return null;
  const out = clone(meta.envelope);
  let at = out;
  for (const k of meta.path.slice(0, -1)) at = at[k];
  at[meta.path[meta.path.length - 1]] = finishes;
  return out;
}

/** A solid's faces (box or panel) in the design's frame, wound outward: [{ pts, m }]. */
export function solidFaces(r) {
  return partFaces(r).map((f) => ({ pts: f.pts.map(toEditor).reverse(), m: f.m }));
}

/**
 * A proposal brought in as a new design: importProposal(geometry, { materials, files, name }) → { ok, design, report }
 * or { ok: false, reason }. `geometry` and `materials` are the files' contents (or their text); `files` any other of
 * the proposal's files to keep and write back ({ 'actions.json': data, 'editor-wiring.json': data }). The report:
 * { parts, groups, faces, records: { exterior, interior }, unread, rooms, finishes, warnings }.
 */
export function importProposal(geometry, { materials = null, files = {}, name = null } = {}) {
  let g = geometry, m = materials;
  try { if (typeof g === 'string') g = JSON.parse(g); } catch (e) { return { ok: false, reason: `the geometry is not JSON: ${e.message}` }; }
  try { if (typeof m === 'string') m = JSON.parse(m); } catch (e) { return { ok: false, reason: `the materials are not JSON: ${e.message}` }; }
  if (!g || typeof g !== 'object' || Array.isArray(g) || !(Array.isArray(g.exterior) || Array.isArray(g.interior) || Array.isArray(g.rooms))) return { ok: false, reason: 'not a proposal geometry (no exterior, interior or rooms)' };
  const ship = g.ship && typeof g.ship === 'object' ? g.ship : {};
  const design = createDesign({ name: name || ship.name || String(ship.id || 'Imported proposal'), id: slug(ship.id || name || 'proposal') });
  const warnings = [];

  // the finishes, exactly as the file has them (its steel the design's own, if it has one); the file's own fields kept
  let mats = null, matMeta = null;
  if (m && typeof m === 'object') {
    const s = splitMaterials(m);
    if (s) { mats = s.finishes; matMeta = { envelope: s.envelope, path: s.path }; } else warnings.push('the materials file has no finishes in it');
  }
  design.finishes = { ...(mats && !mats.steel ? defaultFinishes() : {}), ...clone(mats || defaultFinishes()) };

  // what the editor keeps as it is, in the game's frame
  const keys = Object.keys(g).filter((k) => k !== 'parts' && k !== 'axes');
  const kept = Object.fromEntries(keys.filter((k) => k !== 'exterior' && k !== 'interior').map((k) => [k, clone(g[k])]));
  const P = {
    format: 1, keys, geometry: kept,
    order: { exterior: [], interior: [] }, unread: { exterior: [], interior: [] },
    materials: matMeta ? { ...matMeta, names: Object.keys(mats || {}) } : null,
    files: Object.fromEntries(Object.entries(files || {}).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, clone(v)])),
  };
  design.proposal = P;
  // how far the exterior reaches, as the game builds it: the ship's bounds are its author's, moved with it on export
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const r of Array.isArray(g.exterior) ? g.exterior : []) {
    const kind = recordKind(r);
    for (const v of kind === 'face' ? r.vertices : kind ? partFaces(r).flatMap((f) => f.pts) : []) for (let k = 0; k < 3; k++) { if (v[k] < lo[k]) lo[k] = v[k]; if (v[k] > hi[k]) hi[k] = v[k]; }
  }
  P.extent = lo[0] <= hi[0] ? [lo, hi] : null;

  // the editor's own parts list, if an export of this editor wrote one: its parts come back as they were
  const listed = new Map();
  if (Array.isArray(g.parts)) g.parts.forEach((p, n) => { if (p && Array.isArray(p.faces)) for (const fid of p.faces) listed.set((p.list === 'interior' ? 'i:' : 'e:') + fid, { n, p }); });

  const rooms = new Map((Array.isArray(g.rooms) ? g.rooms : []).filter((r) => r && r.id !== undefined).map((r) => [r.id, r]));
  const made = []; // { list, room, base, name, obj, first }
  let faceCount = 0;
  for (const list of ['exterior', 'interior']) {
    const recs = Array.isArray(g[list]) ? g[list] : [];
    const flat = [];
    recs.forEach((r, k) => {
      const kind = recordKind(r);
      if (r && r.id !== undefined) P.order[list].push(r.id);
      else P.order[list].push(null);
      if (!kind) { P.unread[list].push({ at: k, record: clone(r) }); return; }
      if (kind === 'face') { flat.push({ k, r }); return; }
      // a fitting: a part of its own
      const fs = solidFaces(r), W = welder();
      const mesh = meshOf(fs.map((f) => f.pts), W, (i) => ({ finish: fs[i].m }));
      const c = centerOf(mesh.vertices), entry = listed.get((list === 'interior' ? 'i:' : 'e:') + r.id);
      const nm = entry ? entry.p.name : r.name || niceName(r.id);
      const solid = entry && typeof entry.p.solid === 'boolean' ? entry.p.solid : r.solid ?? true;
      const obj = {
        name: nm, mesh: around(mesh, c), solid, mass: entry && entry.p.mass > 0 ? entry.p.mass : 0,
        transform: { position: c, rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
        proposal: { list, kind, record: clone(r), at: [...c], name: nm, solid },
      };
      faceCount += mesh.faces.length;
      made.push({ list, room: list === 'interior' ? r.room ?? null : undefined, base: entry ? entry.p.name : r.name || niceName(idStem(r.id)), obj, first: k, listed: !!entry });
    });
    gather(list, flat);
  }

  /** The flat polygons of a list gathered into parts. */
  function gather(list, flat) {
    if (!flat.length) return;
    const W = welder(), loops = flat.map(({ r }) => r.vertices.map(toEditor).reverse()), ids = loops.map((pts) => pts.map((p) => W.id(p)));
    const U = unions(flat.length);
    const keyOf = flat.map(({ r }) => {
      const e = listed.get((list === 'interior' ? 'i:' : 'e:') + r.id);
      if (e) return { kind: 'listed', key: 'l:' + e.n, stem: e.p.name, entry: e.p };
      if (r.editorId !== undefined && r.editorId !== null) return { kind: 'editor', key: 'e:' + r.editorId, stem: String(r.editorId) };
      if (typeof r.name === 'string' && r.name) return { kind: 'name', key: 'n:' + r.name, stem: r.name };
      return { kind: 'stem', key: 's:' + idStem(r.id), stem: idStem(r.id) };
    });
    // a room's polygons stay in that room
    const roomOf = (i) => (list === 'interior' ? String(flat[i].r.room ?? '') : '');
    // the same part named by an editor (or listed): one part, touching or not
    const firstOf = new Map();
    keyOf.forEach((q, i) => {
      if (q.kind !== 'listed' && q.kind !== 'editor') return;
      const k = q.key + '|' + roomOf(i);
      if (firstOf.has(k)) U.join(firstOf.get(k), i); else firstOf.set(k, i);
    });
    // and by what touches: polygons sharing a corner, of the same name, or stems one the start of the other
    const byCorner = new Map();
    ids.forEach((loop, i) => { for (const v of loop) { let a = byCorner.get(v); if (!a) byCorner.set(v, (a = [])); if (a[a.length - 1] !== i) a.push(i); } });
    const fits = (i, j) => {
      const a = keyOf[i], b = keyOf[j];
      if (roomOf(i) !== roomOf(j)) return false;
      if (a.kind === 'listed' || b.kind === 'listed' || a.kind === 'editor' || b.kind === 'editor') return false;
      if (a.kind === 'name' || b.kind === 'name') return a.key === b.key;
      return a.key === b.key || prefixOf(a.stem, b.stem);
    };
    for (const fsAt of byCorner.values()) {
      if (fsAt.length < 2) continue;
      // one of each key there, joined to the rest of that key, then keys that fit joined
      const reps = new Map();
      for (const i of fsAt) { const k = keyOf[i].key + '|' + roomOf(i); if (reps.has(k)) { if (fits(reps.get(k), i)) U.join(reps.get(k), i); } else reps.set(k, i); }
      const rs = [...reps.values()];
      for (let x = 0; x < rs.length; x++) for (let y = x + 1; y < rs.length; y++) if (fits(rs[x], rs[y])) U.join(rs[x], rs[y]);
    }
    nearby(flat, keyOf, roomOf, ids, W, U);
    const groups = new Map();
    flat.forEach((_, i) => { const root = U.find(i); let a = groups.get(root); if (!a) groups.set(root, (a = [])); a.push(i); });
    for (const members of groups.values()) {
      members.sort((a, b) => a - b);
      const recs = members.map((i) => flat[i].r), q = keyOf[members[0]];
      // the fields every record of the part shares (besides its id, corners and finish) kept on the part, the rest on each face
      const skip = new Set(['id', 'vertices', 'material']);
      const fields = {};
      for (const [k, v] of Object.entries(recs[0])) if (!skip.has(k)) { const s = JSON.stringify(v); if (recs.every((r) => k in r && JSON.stringify(r[k]) === s)) fields[k] = clone(v); }
      const mesh = meshOf(members.map((i) => loops[i]), W, (n) => {
        const r = recs[n], f = { finish: r.material, ref: r.id }, rec = {};
        for (const [k, v] of Object.entries(r)) if (!skip.has(k) && !(k in fields)) rec[k] = clone(v);
        if (Object.keys(rec).length) f.rec = rec;
        if (!('material' in r)) f.nomat = true;
        return f;
      });
      const c = centerOf(mesh.vertices);
      let nm, base;
      if (q.kind === 'listed') { nm = base = q.entry.name; }
      else if (q.kind === 'editor') { nm = base = recs[0].name || niceName(recs[0].editorId); }
      else if (q.kind === 'name') { nm = base = recs[0].name; }
      else { const st = members.map((i) => keyOf[i].stem).sort((a, b) => tokens(a).length - tokens(b).length || a.localeCompare(b))[0]; nm = base = niceName(st); }
      const solids = recs.map((r) => r.solid);
      const solid = q.kind === 'listed' && typeof q.entry.solid === 'boolean' ? q.entry.solid : solids.some((v) => v === true) || solids.every((v) => v === undefined);
      const order = Object.keys(recs[0]);
      const obj = {
        name: nm, mesh: around(mesh, c), solid, mass: q.kind === 'listed' && q.entry.mass > 0 ? q.entry.mass : 0,
        transform: { position: c, rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
        proposal: { list, kind: 'faces', fields, order, name: nm, solid },
      };
      faceCount += mesh.faces.length;
      made.push({ list, room: list === 'interior' ? recs[0].room ?? null : undefined, base, obj, first: flat[members[0]].k, listed: q.kind === 'listed' });
    }
  }

  // into the design: the exterior's parts at the top, each room's fittings in a group of its own; parts of the same
  // name side by side in a group of that name (numbered)
  made.sort((a, b) => (a.list === b.list ? a.first - b.first : a.list === 'exterior' ? -1 : 1));
  const holders = new Map(); // key → { name, room, items }
  const holderOf = (it) => {
    const key = it.list === 'exterior' ? 'ext' : 'room:' + String(it.room);
    if (!holders.has(key)) {
      const rm = it.list === 'interior' ? rooms.get(it.room) : null;
      holders.set(key, { key, list: it.list, room: it.room, name: it.list === 'exterior' ? null : rm && rm.name ? rm.name : it.room !== null && it.room !== undefined ? niceName(it.room) : 'Fittings', items: [] });
    }
    return holders.get(key);
  };
  for (const it of made) holderOf(it).items.push(it);
  // a room with no fittings still has its group (the parts of other rooms can be made fittings of it: a part dropped
  // into the group is written into that room), at the room's middle
  for (const r of rooms.keys()) holderOf({ list: 'interior', room: r });
  // rooms in the order the proposal lists them
  const roomRank = new Map([...rooms.keys()].map((k, i) => ['room:' + String(k), i]));
  const hs = [...holders.values()].sort((a, b) => (a.key === 'ext' ? -1 : b.key === 'ext' ? 1 : (roomRank.get(a.key) ?? 1e9) - (roomRank.get(b.key) ?? 1e9)));
  let groupCount = 0;
  // every object placed in the design's world first (a fitting's `at` is where it stood: moved only, it is still
  // that fitting), then each put in its parent's frame
  const world = new Map();
  const add = (obj, parent) => {
    const o = { id: newId(design, 'o'), name: obj.name, parent, transform: obj.transform, mesh: obj.mesh || null, prefab: null, solid: obj.solid ?? true, mass: obj.mass || 0, snaps: [], axes: [], ...(obj.proposal ? { proposal: obj.proposal } : {}) };
    design.objects.push(o);
    world.set(o.id, [...o.transform.position]);
    return o;
  };
  /** A group at its members' middle. */
  const groupAt = (name, parent, members, extra = {}, middle = null) => {
    const all = members.flatMap((x) => x.mesh ? x.mesh.vertices.map((v) => [v[0] + x.transform.position[0], v[1] + x.transform.position[1], v[2] + x.transform.position[2]]) : [x.transform.position]);
    groupCount++;
    return add({ name, transform: { position: all.length ? centerOf(all) : middle || [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] }, solid: true, ...extra }, parent);
  };
  for (const H of hs) {
    const rm = H.list === 'interior' ? rooms.get(H.room) : null, mid = rm && Array.isArray(rm.outline) && rm.outline.length && rm.outline.every((q) => Array.isArray(q) && Number.isFinite(q[0]) && Number.isFinite(q[1]))
      ? toEditor([rm.outline.reduce((t, q) => t + q[0], 0) / rm.outline.length, rm.outline.reduce((t, q) => t + q[1], 0) / rm.outline.length, ((Number.isFinite(rm.floor) ? rm.floor : 0) + (Number.isFinite(rm.ceiling) ? rm.ceiling : (Number.isFinite(rm.floor) ? rm.floor : 0) + 2.5)) / 2]).map((v) => tidy(v, 1e3)) : null;
    const room = H.list === 'interior' ? groupAt(H.name, null, H.items.map((it) => it.obj), { proposal: { room: H.room ?? null } }, mid) : null;
    // the same name twice or more: side by side in a group of that name, numbered when they share it (their records keep theirs)
    const byBase = new Map();
    for (const it of H.items) { let a = byBase.get(it.base); if (!a) byBase.set(it.base, (a = [])); a.push(it); }
    for (const [base, items] of byBase) {
      const into = items.length > 1 ? groupAt(base, room ? room.id : null, items.map((it) => it.obj)) : room;
      if (items.length > 1 && new Set(items.map((it) => it.obj.name)).size < items.length) items.forEach((it, i) => { if (!it.listed) { it.obj.name = `${base} ${i + 1}`; it.obj.proposal.name = it.obj.name; } });
      for (const it of items) add(it.obj, into ? into.id : null);
    }
  }
  for (const o of design.objects) if (o.parent) { const w = world.get(o.id), pw = world.get(o.parent); o.transform = { ...o.transform, position: w.map((v, k) => tidy(v - pw[k], 1e9)) }; }
  // the axes an export of this editor wrote, back on their parts
  if (Array.isArray(g.axes) && g.axes.length) warnings.push(`${g.axes.length} rotation axis(es) in the file are not brought back (set them again in Snaps & axes)`);
  const unread = P.unread.exterior.length + P.unread.interior.length;
  if (unread) warnings.push(`${unread} record(s) of a shape the editor doesn't read: kept as they are and written back`);
  const missing = new Set();
  for (const o of design.objects) if (o.mesh) for (const f of o.mesh.faces) if (f.finish && !design.finishes[f.finish]) missing.add(f.finish);
  if (missing.size) warnings.push(`${missing.size} finish(es) the faces use are not in the materials (${[...missing].slice(0, 4).join(', ')}${missing.size > 4 ? '…' : ''}): shown as steel`);
  const parts = design.objects.filter((o) => o.mesh).length;
  return {
    ok: true, design,
    report: {
      parts, groups: groupCount, faces: faceCount,
      records: { exterior: (g.exterior || []).length, interior: (g.interior || []).length },
      unread, rooms: rooms.size, finishes: Object.keys(design.finishes).length, warnings,
    },
  };
}

// ───── back out: the records a design's parts write ─────
const SENT_A = '\u0001a', SENT_B = '\u0001b';
/**
 * A rounding that takes off float noise and keeps every digit a proposal's own numbers have: to fifteen significant
 * digits of the largest coordinate `size` there is (an offset added and taken off again leaves its noise at that
 * scale), fourteen decimals at most.
 */
export function rounding(size) {
  const q = 10 ** Math.min(14, 15 - Math.ceil(Math.log10(Math.max(1, size))));
  return (v) => { const r = Math.round(v * q) / q; return r === 0 ? 0 : r; };
}
/** A fitting's record moved by `d` (the game's frame); where it was, exactly as it was. */
function shifted(r, d, rq) {
  const out = clone(r);
  if (d.every((v) => v === 0)) return out;
  if (out.box) out.box = out.box.map((v, k) => rq(v + d[k % 3]));
  if (out.vertices) out.vertices = out.vertices.map((p) => p.map((v, k) => rq(v + d[k])));
  if (finite3(out.facing)) out.facing = out.facing.map((v, k) => rq(v + d[k]));
  return out;
}
const isTranslation = (M) => Math.abs(M[0] - 1) < 1e-12 && Math.abs(M[5] - 1) < 1e-12 && Math.abs(M[10] - 1) < 1e-12 && [1, 2, 4, 6, 8, 9].every((k) => Math.abs(M[k]) < 1e-12);

/**
 * A fitting written back as the record it was, if it still is that shape (only moved, or painted a finish for its
 * faces and another for its bevels): the record, or null. `pts(i)` gives face i's corners in the design's world; `rq`
 * rounds what it moves.
 */
export function fittingRecord(o, M, faceCount, pts, finishes, rq = rounding(1e3)) {
  const P = o.proposal;
  if (!P || (P.kind !== 'box' && P.kind !== 'panel') || !isTranslation(M)) return null;
  const d = toEditor([M[12] - P.at[0], M[13] - P.at[1], M[14] - P.at[2]]).map((v) => rq(v));
  const rec = shifted(P.record, d, rq);
  const want = partFaces({ ...rec, material: SENT_A, edgeMaterial: SENT_B });
  if (want.length !== faceCount) return null;
  let fa = null, fb = null;
  for (let i = 0; i < want.length; i++) {
    const w = want[i].pts.map(toEditor).reverse(), p = pts(i);
    if (p.length !== w.length) return null;
    for (let k = 0; k < w.length; k++) for (let a = 0; a < 3; a++) if (Math.abs(p[k][a] - w[k][a]) > 1e-6) return null;
    const f = finishes[i] ?? 'steel';
    if (want[i].m === SENT_A) { if (fa === null) fa = f; else if (fa !== f) return null; }
    else { if (fb === null) fb = f; else if (fb !== f) return null; }
  }
  if (fa !== null && fa !== (P.record.material ?? 'steel')) rec.material = fa;
  if (fb !== null) {
    const was = P.record.edgeMaterial ?? (P.kind === 'panel' ? 'terminal_trim' : rec.material);
    if (fb !== was || 'edgeMaterial' in P.record) rec.edgeMaterial = fb;
    if (!('edgeMaterial' in P.record) && fb === (P.kind === 'panel' ? 'terminal_trim' : rec.material)) delete rec.edgeMaterial;
  }
  if (fa === null && fb === null) return null;
  return rec;
}
/** A record's keys in the order given (the record's own first), the rest after. */
export function ordered(rec, order) {
  if (!order) return rec;
  const out = {};
  for (const k of order) if (k in rec) out[k] = rec[k];
  for (const k of Object.keys(rec)) if (!(k in out)) out[k] = rec[k];
  return out;
}

// ───── the rooms, as the game builds them ─────
/**
 * The rooms the design keeps (from a proposal), built as the game builds a room's shell (src/ships/build.js
 * chamberFaces: deck, overhead, wall liners, the reveals of its doorways and windows), in the design's frame, wound as
 * the game winds them: [{ room, name, finish, points, center (the room's middle) }]. A room the builder can't make is
 * a plain floor and walls.
 */
export function roomFaces(design) {
  const g = design.proposal && design.proposal.geometry;
  if (!g || !Array.isArray(g.rooms)) return [];
  const rooms = g.rooms.filter((r) => r && Array.isArray(r.outline) && r.outline.length >= 3 && r.outline.every((p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1])));
  const floorOf = new Map(rooms.map((r) => [r.id, Number.isFinite(r.floor) ? r.floor : 0]));
  const portals = (Array.isArray(g.portals) ? g.portals : []).filter((p) => p && Array.isArray(p.segment) && p.segment.length === 2 && Number.isFinite(p.height));
  const windows = (Array.isArray(g.windows) ? g.windows : []).filter((w) => w && Array.isArray(w.segment) && w.segment.length === 2 && Number.isFinite(w.bottom) && Number.isFinite(w.top));
  const out = [];
  for (const r0 of rooms) {
    const floor = floorOf.get(r0.id), room = { ...r0, floor, ceiling: Number.isFinite(r0.ceiling) ? r0.ceiling : floor + 2.5, floorMaterial: r0.floorMaterial || 'deck', wallMaterial: r0.wallMaterial || 'bulkhead' };
    const inner = portals.filter((p) => p.b !== null && p.b !== undefined && (p.a === room.id || p.b === room.id)).map((p) => ({ ...p, height: (floorOf.get(p.a) ?? floor) + p.height }));
    const outer = portals.filter((p) => (p.b === null || p.b === undefined) && p.a === room.id).map((p) => ({ ...p, room: room.id, bottom: floor, top: floor + p.height, outer: true }));
    const openings = [...outer, ...windows.filter((w) => w.room === room.id).map((w) => ({ ...w, window: true }))];
    let faces;
    try { faces = chamberFaces(room, inner, openings, []); } catch { faces = null; }
    if (!faces || !faces.every((f) => f.pts.every(finite3))) {
      const o = room.outline;
      faces = [{ m: room.floorMaterial, pts: o.map((p) => [p[0], p[1], floor]) },
        ...o.map((a, i) => { const b = o[(i + 1) % o.length]; return { m: room.wallMaterial, pts: [[a[0], a[1], floor], [b[0], b[1], floor], [b[0], b[1], room.ceiling], [a[0], a[1], room.ceiling]] }; })];
    }
    // (the room's middle, so a view can show each face from inside the room only: the near walls out of the way)
    const o = room.outline, center = toEditor([o.reduce((a, p) => a + p[0], 0) / o.length, o.reduce((a, p) => a + p[1], 0) / o.length, (floor + room.ceiling) / 2]);
    for (const f of faces) if (f.pts.length >= 3) out.push({ room: room.id, name: room.name || niceName(room.id), finish: f.m, points: f.pts.map(toEditor).reverse(), center });
  }
  return out;
}
/** The decks: each room's floor height, lowest first: [{ z, ceiling (the lowest there), rooms: [names], ids: [room ids] }]. */
export function deckLevels(design) {
  const g = design.proposal && design.proposal.geometry, by = new Map();
  for (const r of g && Array.isArray(g.rooms) ? g.rooms : []) {
    if (!r || !Array.isArray(r.outline) || !Number.isFinite(r.floor ?? 0)) continue;
    const z = tidy(r.floor ?? 0, 1e3), top = Number.isFinite(r.ceiling) ? r.ceiling : z + 2.5;
    if (!by.has(z)) by.set(z, { z, ceiling: top, rooms: [], ids: [] });
    const d = by.get(z);
    d.ceiling = Math.min(d.ceiling, top);
    d.rooms.push(r.name || niceName(r.id));
    d.ids.push(r.id);
  }
  return [...by.values()].sort((a, b) => a.z - b.z);
}
/** Where a deck view cuts: above the deck's floor by most of a person's height, under its lowest ceiling. */
export const deckCut = (deck) => tidy(deck.z + Math.min(1.5, 0.6 * Math.max(0.5, deck.ceiling - deck.z)), 1e3);
