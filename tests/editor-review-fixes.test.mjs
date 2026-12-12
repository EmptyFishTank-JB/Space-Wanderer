// What a review of the ship editor's branch found, each fixed and kept fixed: a draft written by another tab of the page
// shows in File → Open; a texture library the storage refused is said to be lost; a room with no fittings has its group
// (so a part can be made a fitting of it); every file beside a proposal's geometry is kept and written back; the
// catalog's models are named for where they came from; spar.json reads as rooms and fittings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createStore } from '../src/editor/ui/drafts.js';
import { importProposal } from '../src/editor/proposal.js';
import { exportProposal, saveDesign, loadDesign } from '../src/editor/io.js';
import { sparProposal } from '../src/editor/spar.js';
import { KEPT_FILES, GAME } from '../src/editor/ui/catalog.js';

const root = new URL('../proposals/', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const memStorage = (quota = Infinity) => {
  const mem = new Map();
  const used = () => [...mem].reduce((n, [k, v]) => n + k.length + v.length, 0);
  return {
    mem,
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => { const was = mem.get(k); mem.delete(k); if (used() + k.length + String(v).length > quota) { if (was !== undefined) mem.set(k, was); throw new Error('QuotaExceededError'); } mem.set(k, String(v)); },
    removeItem: (k) => mem.delete(k),
    get length() { return mem.size; },
    key: (i) => [...mem.keys()][i] ?? null,
  };
};

test('two tabs of the page over one storage: a draft one writes is listed, read and removed by the other', () => {
  const storage = memStorage(), one = createStore(storage), two = createStore(storage);
  // each had written something first (as a tab does on opening: its current draft)
  one.write('a', 'A text', { name: 'Draft A', parts: 1, now: 1 });
  two.write('b', 'B text', { name: 'Draft B', parts: 2, now: 2 });
  assert.deepEqual(one.list().map((d) => d.name), ['Draft B', 'Draft A'], 'tab one sees what tab two wrote');
  assert.deepEqual(two.list().map((d) => d.name), ['Draft B', 'Draft A'], 'and tab two what tab one wrote');
  assert.equal(two.read('a'), 'A text');
  one.write('a', 'A newer', { name: 'Draft A', parts: 1, now: 3 });
  assert.equal(two.read('a'), 'A newer', 'a draft rewritten elsewhere is read as it is now');
  two.remove('a');
  assert.equal(one.read('a'), null, 'and one removed elsewhere is gone');
  assert.deepEqual(one.list().map((d) => d.id), ['b']);
  // the library and the settings the same
  one.writeLibrary('{"lib":1}'); two.writePrefs({ snapStep: 0.5 });
  assert.equal(two.readLibrary(), '{"lib":1}');
  assert.deepEqual(one.readPrefs(), { snapStep: 0.5 });
});

test('a draft too big for the storage stays newer than its older copy there, for this page only', () => {
  const storage = memStorage(2000), s = createStore(storage);
  assert.equal(s.write('a', 'A'.repeat(300), { name: 'A', now: 1 }), true);
  assert.equal(s.write('a', 'A'.repeat(5000), { name: 'A grown', now: 2 }), false);
  assert.equal(s.read('a'), 'A'.repeat(5000), 'this page reads what it wrote');
  assert.equal(createStore(storage).read('a'), 'A'.repeat(300), 'another reads the older copy kept');
  assert.equal(s.write('a', 'A'.repeat(100), { name: 'A', now: 3 }), true);
  assert.equal(createStore(storage).read('a'), 'A'.repeat(100), 'once it fits again it is the one kept');
});

test('the texture library the storage refuses is lost and says so; one it takes is not', () => {
  const storage = memStorage(1500), s = createStore(storage);
  assert.equal(s.libraryLost, false);
  assert.equal(s.writeLibrary('L'.repeat(400)), true);
  assert.equal(s.libraryLost, false);
  assert.equal(s.writeLibrary('L'.repeat(9000)), false, 'refused for its size');
  assert.equal(s.persistent, true, 'the storage itself still works (the probe fits)');
  assert.equal(s.libraryLost, true, 'but the library is not being kept');
  assert.equal(createStore(storage).readLibrary(), 'L'.repeat(400), 'an older copy is what a reload finds');
  assert.equal(s.writeLibrary('L'.repeat(300)), true);
  assert.equal(s.libraryLost, false, 'a smaller one is kept again');
  assert.equal(createStore(null).libraryLost, true, 'no storage, no keeping');
});

test('a room with no fittings has a group, at its middle, and a part moved into it is written into that room', () => {
  const g = JSON.parse(read('latchwing/geometry.json')), m = JSON.parse(read('latchwing/materials.json'));
  // an extra room nothing is fitted in
  g.rooms.push({ id: 'empty_bay', name: 'Empty bay', outline: [[-3, -1], [-1, -1], [-1, 1], [-3, 1]], floor: 0, ceiling: 2.4, floorMaterial: 'deck', wallMaterial: 'bulkhead' });
  const r = importProposal(g, { materials: m });
  assert.ok(r.ok);
  const grp = r.design.objects.find((o) => !o.mesh && o.proposal && o.proposal.room === 'empty_bay');
  assert.ok(grp, 'the empty room has its group');
  assert.equal(grp.name, 'Empty bay');
  assert.deepEqual(grp.transform.position.map((v) => Math.round(v * 100) / 100), [-2, 0, 1.2]);
  for (const room of g.rooms) assert.ok(r.design.objects.some((o) => !o.mesh && o.proposal && o.proposal.room === room.id), `a group for ${room.id}`);
  // a part of another room (parented into it) is written into it
  const part = r.design.objects.find((o) => o.mesh && o.proposal && o.proposal.list === 'interior');
  part.parent = grp.id;
  const x = exportProposal(r.design);
  const rec = x.geometry.interior.find((q) => q.id === part.proposal.record.id) || x.geometry.interior.find((q) => q.room === 'empty_bay');
  assert.equal(rec.room, 'empty_bay');
  assert.ok(loadDesign(saveDesign(r.design)).ok);
});

test('every file beside a proposal\'s geometry is kept with it and written back, not just actions and wiring', () => {
  for (const f of ['actions.json', 'editor-wiring.json', 'project.json', 'bindings.json', 'station.json']) assert.ok(KEPT_FILES.includes(f), f);
  // each folder the catalog opens: its other .json files (under the names the lists give) are in the list it keeps
  const packList = JSON.parse(read('codex-editor-assets/catalog.json'));
  for (const e of packList) {
    const dir = new URL(`codex-editor-assets/${e.files}`, root);
    for (const f of fs.readdirSync(dir)) if (f.endsWith('.json') && f !== 'geometry.json' && f !== 'materials.json') assert.ok(KEPT_FILES.includes(f), `${e.id}/${f} is kept`);
  }
  for (const it of GAME) {
    if (it.spar) continue;
    const dir = new URL(`${it.id}/`, root);
    const have = fs.readdirSync(dir).filter((f) => f.endsWith('.json') && f !== 'geometry.json' && f !== 'materials.json').sort();
    assert.deepEqual([...(it.keep || [])].sort(), have, `${it.id}: the files the catalog asks for are the ones it has`);
  }
  // they go out again with the export
  const g = read('station-concourse/geometry.json'), files = {};
  for (const f of ['actions.json', 'bindings.json', 'station.json']) files[f] = JSON.parse(read(`station-concourse/${f}`));
  const r = importProposal(g, { materials: read('station-concourse/materials.json'), files });
  const x = exportProposal(r.design);
  for (const f of Object.keys(files)) assert.deepEqual(JSON.parse(x.files[f]), files[f], `${f} written back as it was`);
});

test('a design opened with a name keeps it (File → Open tells the catalog\'s copies apart), and exports under its own ship\'s name', () => {
  const g = read('latchwing/geometry.json'), m = read('latchwing/materials.json');
  const a = importProposal(g, { materials: m, name: "Latchwing · Codex's pack" }), b = importProposal(g, { materials: m, name: 'Latchwing · game proposal' });
  assert.notEqual(a.design.name, b.design.name);
  assert.equal(JSON.parse(exportProposal(a.design).files['geometry.json']).ship.name, 'Latchwing');
});

test('spar.json (its own format) reads as rooms, doorways and fittings, kept and written back with its file', () => {
  const spar = JSON.parse(read('spar/spar.json'));
  const p = sparProposal(spar);
  assert.ok(p.ok);
  assert.equal(p.geometry.rooms.length, spar.volumes.length);
  assert.equal(p.geometry.interior.length, spar.modules.length);
  assert.ok(p.geometry.portals.length >= 6);
  // the Cup has no fittings of its own: it still has its group
  const r = importProposal(p.geometry, { materials: p.materials, files: { 'spar.json': spar }, name: 'Spar' });
  assert.ok(r.ok);
  assert.equal(r.report.rooms, spar.volumes.length);
  assert.equal(r.design.objects.filter((o) => !o.mesh && o.proposal && 'room' in o.proposal).length, spar.volumes.length);
  // the reactor stands where the file puts it (the game's frame: its x, y turned over in the editor)
  const reactor = r.design.objects.find((o) => o.mesh && o.name === 'Reactor'), at = spar.modules.find((q) => q.id === 'reactor').at;
  const room = r.design.objects.find((o) => o.id === reactor.parent), w = reactor.transform.position.map((v, k) => v + room.transform.position[k]);
  assert.ok(Math.abs(w[0] - at[0]) < 0.01 && Math.abs(w[1] + at[1]) < 0.01, `the reactor at ${w}`);
  const x = exportProposal(r.design);
  assert.deepEqual(JSON.parse(x.files['spar.json']), spar);
  const back = JSON.parse(x.files['geometry.json']);
  assert.equal(back.interior.length, spar.modules.length);
  assert.ok(!sparProposal({}).ok);
});
