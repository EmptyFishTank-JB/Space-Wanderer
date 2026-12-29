// A set of .glb files streamed as the models pass would draw it (src/models/glb/view.js GlbSet), with real files on disk: the exterior's coarsest level
// first, every first upload within the frame's budget (one chunk always goes), the zone you are in and its neighbors loaded and sent ahead, far zones
// dropped past the memory budget (their card copies let go), a shut door hiding the room beyond, a kit piece shared from kit.glb, a zone's own light.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { make, boxPrim, placed, yawR } from './glb-fixtures.mjs';
import { buildManifest } from '../src/models/glb/manifest.js';
import { GlbSet, glbFrame, GLB_BUDGET, isSent, GLB_INTERIOR } from '../src/models/glb/view.js';
import { setGlbWorker } from '../src/models/glb/load.js';

setGlbWorker(false);
const view = { W: 320, H: 180, FOCAL: 221.765 };
/** An instance with the eye at e (the set's frame), looking along +x (or -x), level. */
const inst = (e, back = false) => ({ q: e.slice(), sc: 1, rows: back ? [[0, -1, 0], [0, 0, 1], [-1, 0, 0]] : [[0, 1, 0], [0, 0, 1], [1, 0, 0]], L: [0.3, 0.2, 0.9], U: [0, 0, 1], sun: 1, amb: 0.14, top: 0, dm: Math.hypot(...e), air: 0 });

async function folder() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glb-stream-'));
  const files = [];
  const mat = (w) => w.material({ name: 'm', base: [0.6, 0.6, 0.6, 1] });
  const put = async (file, build) => { const r = await make(build); fs.writeFileSync(path.join(dir, file), r.bytes); files.push({ file, asset: r.asset }); };
  for (const [file, n] of [['exterior_far.glb', 1], ['exterior_mid.glb', 4], ['exterior_near.glb', 12]]) await put(file, (w) => [w.node({ name: 'hull', mesh: w.mesh('h', [{ ...boxPrim([40, 0, 10], [45, 12, 8], 'y', n), mat: mat(w) }]) })]);
  await put('kit.glb', (w) => [w.node({ name: 'kit_crate', mesh: w.mesh('kit_crate', [{ ...boxPrim([0, 0, 0.5], [0.5, 0.5, 0.5]), mat: mat(w) }]) })]);
  const Z = ['a', 'b', 'c', 'd'];
  for (const [i, z] of Z.entries()) {
    const x0 = i * 20;
    await put(`zone_${z}.glb`, (w) => {
      const m = mat(w), nodes = [
        w.node({ name: `${z}_floor`, mesh: w.mesh('f', [{ ...boxPrim([x0 + 10, 0, -0.1], [10, 4, 0.1], 'y', 24), mat: m }]) }), // (dense: several chunks)
        w.node({ name: `col_floor_${z}`, mesh: w.mesh('cf', [{ ...boxPrim([x0 + 10, 0, -0.25], [10.5, 4, 0.25]), mat: m }]) }),
        w.node({ name: `spawn_${z}`, ...placed('y', yawR(0), [x0 + 5, 0, 0]) }),
        w.node({ name: 'kit_crate', mesh: w.mesh('kit_crate', [{ ...boxPrim([0, 0, 0.5], [0.5, 0.5, 0.5]), mat: m }]), translation: [x0 + 15, 0, 2] }),
      ];
      if (i + 1 < Z.length) nodes.push(w.node({ name: `link_${z}_${Z[i + 1]}`, translation: [x0 + 20, 1.5, 0] }));
      if (i === 1) nodes.push(w.node({ name: 'door_c_1', translation: [x0 + 20, 1.5, 1] }));
      return nodes;
    });
  }
  const { manifest } = buildManifest(files, { name: 'streamtest', lodM: [200, 800] });
  return { dir, manifest };
}
const settle = () => new Promise((ok) => setTimeout(ok, 5));
let clock = 0; // (the frames' clock: a sixtieth of a second a frame, on and on)
async function frames(set, store, eye, n, back = false) {
  let last = null;
  for (let i = 0; i < n; i++) {
    const ctx = glbFrame(store, view), items = [];
    set.items(inst(eye, back), ctx, items, (clock += 1 / 60));
    last = { ctx, items };
    await settle();
  }
  return last;
}

test('a set streamed: coarsest first, uploads within the budget, zones loaded round the eye, far ones dropped, doors, the kit shared', async () => {
  const { dir, manifest } = await folder();
  const keep = { ...GLB_BUDGET };
  try {
    GLB_BUDGET.uploadBytes = 40 * 1024;
    const store = {}, set = new GlbSet({ manifest, base: `${dir}/`, budget: { zoneBytes: 3 * manifest.zones[0].bytes + 1024 } });
    await set.ready;
    // ── far off: the far level, then its finer neighbor sent ahead ──
    let f = await frames(set, store, [-3000, 0, 50], 3);
    for (let i = 0; i < 100 && !(set.levelReady(2, store) && set.lodNow && set.lodNow.lod === 2 && set.lodNow.other == null); i++) f = await frames(set, store, [-3000, 0, 50], 1);
    assert.ok(set.levelReady(2, store), 'the far level on the card');
    assert.deepEqual(set.lodNow, { lod: 2 }, 'far off: the far level (faded to, if a finer one was on the card first)');
    assert.ok(f.items.length >= 1);
    // ── every first upload within the budget, but for the one that always goes ──
    let biggest = 0;
    for (let i = 0; i < 40; i++) {
      const g = await frames(set, store, [-30, 0, 15], 1);
      const one = Math.max(0, ...g.items.map((it) => it.entry.bytes));
      if (g.ctx.sentNow > 1) assert.ok(g.ctx.stats.uploadBytes <= GLB_BUDGET.uploadBytes, `${g.ctx.stats.uploadBytes}`);
      biggest = Math.max(biggest, g.ctx.stats.uploadBytes, one);
    }
    assert.ok(set.levelReady(0, store), 'up close: the near level arrived');
    // ── in zone a: a and b loaded and sent ahead, a drawn with its own light ──
    let z = await frames(set, store, [5, 0, 1.6], 2);
    for (let i = 0; i < 200 && !(set.zones.get('b').asset && set.zones.get('a').asset && entriesSent(set, 'a', store) && entriesSent(set, 'b', store)); i++) z = await frames(set, store, [5, 0, 1.6], 1);
    assert.equal(set.cur, 'a');
    assert.ok(set.zones.get('a').asset && set.zones.get('b').asset);
    assert.equal(set.zones.get('c').state, 'idle', 'two links away: not loaded');
    z = await frames(set, store, [5, 0, 1.6], 1); // (the last chunk went at the end of a frame: drawn from the next)
    assert.ok(set.visible.has('b'), 'b seen through its doorway ahead');
    const zoneItem = z.items.find((it) => it.I.sun === 0);
    assert.ok(zoneItem, 'a zone\'s chunks drawn with the zone\'s light');
    assert.equal(zoneItem.I.amb, GLB_INTERIOR.amb);
    // the kit piece: kit.glb's entry, not the zone's own copy
    const kitIds = new Set(set.kit.meshes.flatMap((m) => m.chunks.map((c) => c.entry.id)));
    assert.ok(z.items.some((it) => kitIds.has(it.entry.id)), 'the crate drawn from kit.glb');
    // looking back (away from b's doorway): b is not drawn
    await frames(set, store, [5, 0, 1.6], 1, true);
    assert.equal(set.visible.has('b'), false);
    // ── walked on to c: d loads, a is dropped past the budget and its card copies let go ──
    const aIds = set.zones.get('a').asset.chunks.map((c) => c.entry.id);
    for (let i = 0; i < 200 && !(set.zones.get('d').asset); i++) await frames(set, store, [45, 0, 1.6], 1);
    await frames(set, store, [45, 0, 1.6], 3);
    assert.equal(set.cur, 'c');
    assert.equal(set.zones.get('a').asset, null, 'a dropped');
    assert.ok(aIds.every((id) => (store.evicted || []).includes(id)), 'its chunks handed to the card to let go');
    assert.ok(set.zoneResident() <= 3 * manifest.zones[0].bytes + 1024);
    // ── the door on the b-c doorway shut: from b, c is not drawn ──
    for (let i = 0; i < 100 && !entriesSent(set, 'c', store); i++) await frames(set, store, [35, 0, 1.6], 1);
    await frames(set, store, [35, 0, 1.6], 1);
    assert.ok(set.visible.has('c'));
    set.setDoor('door_c_1', 0);
    await frames(set, store, [35, 0, 1.6], 1);
    assert.equal(set.visible.has('c'), false);
    // the walk's world: the loaded zones' floors
    assert.ok(set.collision().floors.length >= 2);
    assert.ok(set.markers('spawn').length >= 2);
    assert.ok(set.log.every((l) => l.where === 'main'));
    void biggest; void isSent;
  } finally { Object.assign(GLB_BUDGET, keep); fs.rmSync(dir, { recursive: true, force: true }); }
});
const entriesSent = (set, z, store) => { const a = set.zones.get(z).asset; return !!a && a.chunks.every((c) => isSent(store, c.entry)) && a.meshes.every((m) => (set.kitMap && set.kitMap.has(m.kit)) || m.chunks.every((c) => isSent(store, c.entry))); };
