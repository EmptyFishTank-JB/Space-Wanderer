// The game's ship proposals brought into the editor and written back (src/editor/proposal.js, io.js exportProposal):
// every model of Codex's pack (proposals/codex-editor-assets/catalog-assets/) and the game's own proposals imported,
// saved and loaded as the page keeps them, exported, and compared with what they were (the same records within
// rounding, the same finishes, the kept fields and files back as they were); the frame turned the right way; the
// exterior gathered into a sensible number of parts; every kind of fitting a part; what an edit does to the records.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { importProposal, roomFaces, deckLevels, deckCut, recordKind, idStem, splitMaterials } from '../src/editor/proposal.js';
import { exportProposal, saveDesign, loadDesign, validateDesign } from '../src/editor/io.js';
import * as D from '../src/editor/design.js';
import { parts } from '../src/editor/scene.js';
import { meshVolume, isClosed } from '../src/editor/mesh.js';
import { rotateObjects } from '../src/editor/transform.js';
import { validateFinish, mergeFinishes, createLibrary } from '../src/editor/textures.js';

const root = new URL('../proposals/', import.meta.url);
const read = (path) => fs.readFileSync(new URL(path, root), 'utf8');
const has = (path) => fs.existsSync(new URL(path, root));
const PACK = JSON.parse(read('codex-editor-assets/catalog.json'));
const GAME = ['latchwing', 'glassjack', 'sounder', 'station-concourse'];
/** Every model to try: [label, folder (under proposals/), the kept files it has]. */
const MODELS = [
  ...PACK.map((e) => [e.id, `codex-editor-assets/${e.files}`]),
  ...GAME.map((id) => [`game:${id}`, `${id}/`]),
];
function load(folder) {
  const files = {};
  for (const f of ['actions.json', 'editor-wiring.json']) if (has(folder + f)) files[f] = JSON.parse(read(folder + f));
  return { g: read(folder + 'geometry.json'), m: read(folder + 'materials.json'), files };
}
/** Two values the same, numbers within `tol`. */
function near(a, b, tol = 1e-6) {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= tol;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => near(x, b[i], tol));
  if (a && b && typeof a === 'object' && typeof b === 'object') { const ka = Object.keys(a).sort(), kb = Object.keys(b).sort(); return isDeepStrictEqual(ka, kb) && ka.every((k) => near(a[k], b[k], tol)); }
  return isDeepStrictEqual(a, b);
}
const imported = new Map();
function designOf(label, folder) {
  if (!imported.has(label)) {
    const { g, m, files } = load(folder), r = importProposal(g, { materials: m, files });
    assert.ok(r.ok, `${label}: ${r.reason}`);
    imported.set(label, r);
  }
  const r = imported.get(label);
  // (a fresh copy each time, through the page's own save and load)
  const back = loadDesign(saveDesign(r.design));
  assert.ok(back.ok, back.reason);
  return { design: back.design, report: r.report };
}

test('every model of the pack and every game proposal comes back from an import and an export as it was', () => {
  assert.equal(PACK.length, 14);
  for (const [label, folder] of MODELS) {
    const { g, m, files } = load(folder), G = JSON.parse(g), M = JSON.parse(m);
    const { design } = designOf(label, folder);
    assert.deepEqual(validateDesign(design).errors, [], label);
    const x = exportProposal(design), out = x.geometry;
    for (const key of Object.keys(G)) {
      if (key === 'exterior' || key === 'interior') {
        // the same records: each id once, every field the same, corners within rounding, in the same order
        const want = G[key], got = out[key] || [];
        assert.deepEqual(got.map((r) => r.id), want.map((r) => r.id), `${label} ${key}: the same records in the same order`);
        want.forEach((r, i) => assert.ok(near(got[i], r), `${label} ${key} ${r.id}: ${JSON.stringify(got[i]).slice(0, 160)} is not ${JSON.stringify(r).slice(0, 160)}`));
      } else assert.deepEqual(out[key], G[key], `${label}: ${key} kept as it was`);
    }
    // the finishes: the same file, field for field
    assert.deepEqual(x.materials, M, `${label}: the same finishes`);
    assert.deepEqual(JSON.parse(x.files['materials.json']), M);
    // the files kept beside them, back as they were
    for (const [name, data] of Object.entries(files)) assert.deepEqual(JSON.parse(x.files[name]), data, `${label}: ${name}`);
    // and the geometry's own file is that geometry
    assert.deepEqual(JSON.parse(x.files['geometry.json']), out);
  }
});

test('a proposal is turned into the editor\'s frame: Y over (starboard is south), every closed fitting wound outward', () => {
  const { design } = designOf('latchwing', 'codex-editor-assets/catalog-assets/latchwing/');
  const G = JSON.parse(read('codex-editor-assets/catalog-assets/latchwing/geometry.json'));
  // a box fitting: its middle with Y turned over
  const seat = G.interior.find((r) => r.id === 'pilot_seat_back'), p = parts(design).find((q) => q.self.proposal && q.self.proposal.record && q.self.proposal.record.id === 'pilot_seat_back');
  const mid = [0, 1, 2].map((k) => (seat.box[k] + seat.box[k + 3]) / 2);
  const at = [p.matrix[12], p.matrix[13], p.matrix[14]];
  assert.ok(Math.abs(at[0] - mid[0]) < 1e-3 && Math.abs(at[1] + mid[1]) < 1e-3 && Math.abs(at[2] - mid[2]) < 1e-3, `${at} is ${mid} with Y over`);
  // the recovery jaw is on the port side: north, +Y, in the editor; starboard parts south
  const centerY = (name) => { const q = parts(design).find((x) => x.name === name); const vs = q.mesh.vertices.map((v) => v[1] + q.matrix[13]); return (Math.min(...vs) + Math.max(...vs)) / 2; };
  assert.ok(centerY('Recovery pod') > 1, 'the recovery pod to port (+Y)');
  assert.ok(centerY('Starboard engine') < 0 && centerY('Port engine') > 0, 'the engines either side, starboard south');
  // every fitting a closed solid with a positive volume: its faces wound outward
  let solids = 0;
  for (const q of parts(design)) if (q.self.proposal && q.self.proposal.kind === 'box') { assert.ok(isClosed(q.mesh), q.name); assert.ok(meshVolume(q.mesh) > 0, `${q.name} outward`); solids++; }
  assert.ok(solids > 200, `${solids} fittings`);
});

test('the exterior comes in as a sensible number of named parts: by its ids\' stems and names, and by what touches', () => {
  const count = (label, folder) => { const { design, report } = designOf(label, folder); return { design, report, parts: parts(design) }; };
  const lw = count('latchwing', 'codex-editor-assets/catalog-assets/latchwing/');
  const lwExterior = lw.parts.filter((q) => q.self.proposal.list === 'exterior');
  assert.ok(lwExterior.length > 40 && lwExterior.length < 200, `${lwExterior.length} exterior parts from 370 records`);
  // the pressure hull's plates (pressure_hull_0_0, …, and the pieces cut round its windows) are one part
  const hull = lw.parts.find((q) => q.name === 'Pressure hull');
  assert.ok(hull && hull.mesh.faces.length > 30 && hull.mesh.faces.every((f) => String(f.ref).startsWith('pressure_hull')));
  // the rover: its body, six wheels and six treads, not 2169 loose faces nor one lump
  const tg = count('trailglass', 'codex-editor-assets/catalog-assets/trailglass/');
  assert.ok(tg.parts.length >= 13 && tg.parts.length <= 30, `${tg.parts.length} parts`);
  assert.equal(tg.parts.filter((q) => /^Wheel panel \d$/.test(q.name)).length, 6);
  assert.equal(tg.parts.filter((q) => /^Segmented tread shoe \d$/.test(q.name)).length, 6);
  // the outpost: its apron, pads, domes and tower
  const op = count('surface-outpost', 'codex-editor-assets/catalog-assets/surface-outpost/');
  assert.ok(op.parts.length >= 8 && op.parts.length <= 60, `${op.parts.length} parts from 395 polygons`);
  // the bay's rover, one part for each part its editor named (editorId), in the room's group
  const bay = count('srv-bay', 'codex-editor-assets/catalog-assets/srv-bay/');
  const rover = bay.parts.find((q) => q.name === 'SRV bay rover');
  assert.equal(rover.mesh.faces.length, JSON.parse(read('codex-editor-assets/catalog-assets/srv-bay/geometry.json')).interior.filter((r) => r.editorId === 'srv-bay-rover').length);
  const room = bay.design.objects.find((o) => o.id === rover.self.parent);
  assert.deepEqual([room.name, room.proposal.room], ['Rover bay', 'rover-bay']);
  // points welded: a gathered part's corners shared between its faces
  assert.ok(hull.mesh.vertices.length < hull.mesh.faces.reduce((s, f) => s + f.loop.length, 0) / 2);
});

test('every kind of fitting the pack uses is a part: a beveled box, a plain box, a panel with a depth, flat polygons', () => {
  const kinds = new Map();
  for (const [label, folder] of MODELS) {
    const G = JSON.parse(read(folder + 'geometry.json'));
    for (const L of ['exterior', 'interior']) for (const r of G[L] || []) {
      const k = recordKind(r);
      assert.ok(k, `${label} ${r.id}: a shape the editor reads`);
      const sub = k === 'box' ? (r.bevel === false ? 'box, no bevel' : 'box, beveled') : k;
      if (!kinds.has(sub)) kinds.set(sub, { label, folder, id: r.id, L });
    }
  }
  assert.deepEqual([...kinds.keys()].sort(), ['box, beveled', 'box, no bevel', 'face', 'panel']);
  for (const [sub, at] of kinds) {
    const { design } = designOf(at.label, at.folder);
    const p = parts(design).find((q) => (q.self.proposal.record && q.self.proposal.record.id === at.id) || q.mesh.faces.some((f) => f.ref === at.id));
    assert.ok(p, `${sub}: ${at.id} is a part`);
    if (sub === 'box, beveled') assert.equal(p.mesh.faces.length, 26);
    if (sub === 'box, no bevel') assert.equal(p.mesh.faces.length, 6);
    if (sub === 'panel') assert.ok(p.mesh.faces.length >= 6 && isClosed(p.mesh));
  }
});

test('an edit is written back as the records it makes: moved, painted, turned, put in another room', () => {
  const { design } = designOf('latchwing', 'codex-editor-assets/catalog-assets/latchwing/');
  const G = JSON.parse(read('codex-editor-assets/catalog-assets/latchwing/geometry.json'));
  const find = (rid) => design.objects.find((o) => o.proposal && o.proposal.record && o.proposal.record.id === rid);
  const recOf = (x, rid) => x.geometry.interior.find((r) => r.id === rid);
  // moved half a meter north (to port): the game's box half a meter to -Y, still a box
  const seat = find('pilot_seat_back');
  seat.transform.position = [seat.transform.position[0], seat.transform.position[1] + 0.5, seat.transform.position[2]];
  // painted: all its faces one finish, its bevels another
  const stick = find('stick');
  D.setFaceFinish(design, stick.id, null, 'orange');
  // turned: no longer a box, its faces as polygons in its room
  const lamp = find('hood_light');
  rotateObjects(design, [lamp.id], { axis: 'z', angle: 30, pivot: 'origin' });
  // put in another room's group
  const table = find('chart_table_lower'), crew = design.objects.find((o) => o.proposal && o.proposal.room === 'crew');
  D.setParent(design, table.id, crew.id);
  const x = exportProposal(design);
  const was = G.interior.find((r) => r.id === 'pilot_seat_back'), now = recOf(x, 'pilot_seat_back');
  assert.ok(near(now.box, [was.box[0], was.box[1] - 0.5, was.box[2], was.box[3], was.box[4] - 0.5, was.box[5]]), JSON.stringify(now.box));
  const st = recOf(x, 'stick');
  assert.equal(st.material, 'orange');
  assert.ok(st.box && (st.edgeMaterial ?? st.material) === 'orange');
  assert.equal(recOf(x, 'hood_light'), undefined);
  const pieces = x.geometry.interior.filter((r) => /^hood_light_\d+$/.test(r.id));
  assert.equal(pieces.length, 26);
  assert.ok(pieces.every((r) => r.room === G.interior.find((q) => q.id === 'hood_light').room && r.vertices.length >= 3));
  assert.equal(recOf(x, 'chart_table_lower').room, 'crew');
  // the rest as it was
  for (const r of G.interior) if (!['pilot_seat_back', 'stick', 'hood_light', 'chart_table_lower'].includes(r.id)) assert.ok(near(recOf(x, r.id), r), r.id);
  // the parts list names each part's records, and the ship's bounds are the proposal's own
  assert.ok(x.geometry.parts.some((q) => q.name === 'Hood light' && q.faces.length === 26 && q.list === 'interior'));
  assert.deepEqual(x.geometry.ship.bounds, G.ship.bounds);
});

test('a new part in a room\'s group is a fitting of that room; at the top, part of the exterior', () => {
  const { design } = designOf('spar', 'codex-editor-assets/catalog-assets/spar/');
  const heart = design.objects.find((o) => o.proposal && o.proposal.room === 'heart');
  D.addPrimitive(design, 'box', { size: [0.5, 0.5, 0.5] }, { name: 'Valve chest', parent: heart.id });
  D.addPrimitive(design, 'box', { size: [1, 1, 1] }, { name: 'Antenna mast' });
  const x = exportProposal(design);
  const valve = x.geometry.interior.filter((r) => r.id.startsWith('valve_chest_'));
  assert.equal(valve.length, 6);
  assert.ok(valve.every((r) => r.room === 'heart'));
  assert.equal(x.geometry.exterior.filter((r) => r.id.startsWith('antenna_mast_')).length, 6);
  // (a box the editor made is written as polygons: Spar's rooms and portals as they were)
  const G = JSON.parse(read('codex-editor-assets/catalog-assets/spar/geometry.json'));
  assert.deepEqual(x.geometry.rooms, G.rooms);
  assert.deepEqual(x.geometry.portals, G.portals);
});

test('an export of the editor imported again: the same parts, by the parts list it wrote', () => {
  const { design } = designOf('power-cabinet', 'codex-editor-assets/catalog-assets/power-cabinet/');
  const body = design.objects.find((o) => o.name === 'Enamel enclosure');
  D.renameObject(design, body.id, 'Cabinet body');
  D.setSolid(design, [body.id], false);
  D.setMass(design, body.id, 40);
  const x = exportProposal(design);
  const again = importProposal(x.files['geometry.json'], { materials: x.files['materials.json'] });
  assert.ok(again.ok);
  const ps = parts(again.design);
  assert.equal(ps.length, parts(design).length);
  const b = ps.find((q) => q.name === 'Cabinet body');
  assert.ok(b && b.solid === false && b.mass === 40);
  // the renamed fitting's record carries its new name, its solidity
  const rec = x.geometry.exterior.find((r) => r.id === 'body');
  assert.equal(rec.name, 'Cabinet body');
  assert.equal(rec.solid, false);
  // and once more out: the same records
  const y = exportProposal(again.design);
  assert.deepEqual(y.geometry.exterior.map((r) => r.id), x.geometry.exterior.map((r) => r.id));
  y.geometry.exterior.forEach((r, i) => assert.ok(near(r, x.geometry.exterior[i]), r.id));
});

test('what the editor can\'t read is kept and written back; a proposal\'s finishes all kept, a plain color among them', () => {
  const G = { schema: 1, ship: { id: 'probe', name: 'Probe' }, exterior: [{ id: 'hull', material: 'paint', vertices: [[0, 0, 0], [1, 0, 0], [1, 1, 0]] }, { id: 'odd', sphere: [0, 0, 0, 1] }], interior: [], rooms: [], future: { x: 1 } };
  const M = { schema: 1, materials: { paint: { label: 'Paint', palette: { '.': '#336699' }, tile: ['.'], emissive: 0 }, unused: { label: 'Unused', tileMeters: 1, palette: { '.': '#000000' }, tile: Array(16).fill('.'.repeat(16)) } } };
  const r = importProposal(G, { materials: M });
  assert.ok(r.ok);
  assert.equal(r.report.unread, 1);
  assert.deepEqual(validateFinish(M.materials.paint), [], 'a one-pixel plain color is a sound finish');
  const x = exportProposal(r.design);
  assert.deepEqual(x.geometry.exterior.map((e) => e.id), ['hull', 'odd']);
  assert.deepEqual(x.geometry.exterior[1], G.exterior[1]);
  assert.deepEqual(x.geometry.future, { x: 1 });
  assert.deepEqual(x.materials, M, 'every finish of the file, used or not, and its own fields');
  // the game's concourse holds its finishes a level further in: back the same way
  const cm = JSON.parse(read('station-concourse/materials.json')), s = splitMaterials(cm);
  assert.ok(s && Object.keys(s.finishes).length >= 5 && s.path.length === 2);
  assert.equal(idStem('pressure_hull_3_2_crew_porthole_0'), 'pressure_hull');
  assert.equal(idStem('panel-12'), 'panel');
  // refused: not a geometry
  assert.match(importProposal('{"a":1}').reason, /not a proposal geometry/);
  assert.match(importProposal('{nope').reason, /not JSON/);
});

test("the pack's finishes merge into a library: one already there the same is skipped, a different one of a name kept under a new name", () => {
  const lib = createLibrary();
  let added = 0, total = 0;
  const seen = new Set();
  for (const e of PACK) {
    const { finishes } = splitMaterials(JSON.parse(read(`codex-editor-assets/${e.files}materials.json`)));
    for (const [k, f] of Object.entries(finishes)) { total++; seen.add(k + JSON.stringify(f)); }
    const m = mergeFinishes(lib, finishes, { variants: true });
    assert.deepEqual(m.rejected, [], e.id);
    added += m.added.length;
  }
  // one finish each for every different finish the pack has: 114 names, some meaning different finishes in different models
  assert.equal(added, seen.size);
  assert.equal(Object.keys(lib.finishes).length, seen.size);
  assert.ok(total > seen.size && seen.size > 114);
  // again: nothing new
  for (const e of PACK) assert.deepEqual(mergeFinishes(lib, splitMaterials(JSON.parse(read(`codex-editor-assets/${e.files}materials.json`))).finishes, { variants: true }).added, []);
});

test('the rooms built as the game builds them, in the editor\'s frame; the decks and where a deck view cuts', () => {
  const { design } = designOf('game:station-concourse', 'station-concourse/');
  const faces = roomFaces(design), G = JSON.parse(read('station-concourse/geometry.json'));
  assert.equal(new Set(faces.map((f) => f.room)).size, G.rooms.length);
  assert.ok(faces.every((f) => f.points.length >= 3 && f.points.every((p) => p.every(Number.isFinite))));
  // a room's floor lies under its outline, Y turned over
  const r0 = G.rooms[0], floor = faces.find((f) => f.room === r0.id && f.points.every((p) => Math.abs(p[2] - (r0.floor ?? 0)) < 1e-9));
  assert.ok(floor);
  const ys = floor.points.map((p) => p[1]), oy = r0.outline.map((p) => -p[1]);
  assert.ok(Math.abs(Math.min(...ys) - Math.min(...oy)) < 0.3 && Math.abs(Math.max(...ys) - Math.max(...oy)) < 0.3);
  const decks = deckLevels(design);
  assert.ok(decks.length >= 2, 'the concourse has more than one deck');
  for (const d of decks) { const c = deckCut(d); assert.ok(c > d.z && c < d.ceiling, `${c} between ${d.z} and ${d.ceiling}`); }
  assert.equal(decks.reduce((n, d) => n + d.ids.length, 0), G.rooms.length);
});
