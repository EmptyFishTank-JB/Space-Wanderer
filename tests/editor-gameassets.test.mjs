// The Catalog's Game assets (src/editor/gameassets.js): every variant of every 3D thing the game builds opens as a
// sound, non-empty design, in meters, turned into the editor's frame without being mirrored, with lamps and glass kept.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { allVariants, gameAssets, buildAsset, GROUPS } from '../src/editor/gameassets.js';
import { validateDesign, saveDesign, loadDesign } from '../src/editor/io.js';
import { validateMesh } from '../src/editor/mesh.js';
import { STATION_TYPE_IDS } from '../src/flight/stationtypes.js';
import { CLASSES } from '../src/flight/traffic.js';

const ship3d = JSON.parse(fs.readFileSync(new URL('../data/ship3d.json', import.meta.url), 'utf8'));
const ctx = { ship3d };
const built = new Map();
const get = (v) => { if (!built.has(v.id)) built.set(v.id, buildAsset(v, ctx)); return built.get(v.id); };
const parts = (d) => d.objects.filter((o) => o.mesh);
/** A part's vertices in the design's world (groups sit at the origin). */
const world = (d, o) => o.mesh.vertices.map((q) => q.map((v, k) => v + o.transform.position[k] + (o.parent ? d.objects.find((p) => p.id === o.parent).transform.position[k] : 0)));
const bounds = (d) => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const o of parts(d)) for (const q of world(d, o)) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], q[k]); hi[k] = Math.max(hi[k], q[k]); } return { lo, hi, size: hi.map((v, k) => v - lo[k]) }; };

test('every variant of every game asset builds, is sound and non-empty, and survives saving', () => {
  const all = allVariants();
  assert.ok(all.length >= 90, `${all.length} variants`);
  assert.equal(new Set(all.map((v) => v.id)).size, all.length, 'ids are unique');
  for (const v of all) {
    const r = get(v);
    assert.ok(r.ok, `${v.id}: ${r.reason}`);
    const d = r.design, p = parts(d);
    assert.ok(p.length > 0 && r.report.faces > 0, `${v.id} is empty`);
    const pr = validateDesign(d);
    assert.deepEqual(pr.errors, [], v.id);
    for (const o of p) {
      assert.ok(validateMesh(o.mesh).ok, `${v.id}/${o.name}: ${validateMesh(o.mesh).problems[0]}`);
      for (const f of o.mesh.faces) assert.ok(d.finishes[f.finish], `${v.id}: finish ${f.finish}`);
    }
    assert.ok(loadDesign(saveDesign(d)).ok, v.id);
  }
});

test('the list covers what the game has: every station kind, ship class, creature, group', () => {
  const fam = new Set(gameAssets().map((e) => e.id));
  for (const t of STATION_TYPE_IDS) assert.ok(fam.has(`station-${t}`), t);
  for (const c of CLASSES) assert.ok(fam.has(`npc-${c.id}`) || fam.has(c.id), c.id);
  for (const id of ['survey', 'spire', 'carrier', 'bastion', 'settlement', 'skiff', 'beetle', 'vesper', 'keelhook', 'knockbell', 'glint-adult', 'canister', 'marker', 'satellite', 'settler']) assert.ok(fam.has(id), id);
  for (const e of gameAssets()) { assert.ok(GROUPS.includes(e.group), e.id); assert.ok(e.text && e.from && e.variants.length, e.id); }
  const beetle = gameAssets().find((e) => e.id === 'beetle');
  assert.equal(beetle.variants.length, 8, 'two roofs by four kits');
});

test('not mirrored: faces face as the game\'s normals say once Y is turned over, and port is +Y', () => {
  for (const v of allVariants().filter((x) => ['kestrel:hull', 'station-drum:station', 'spire:spire', 'beetle:survey-empty', 'vesper:f0', 'survey:hull'].includes(x.id))) {
    const r = get(v), d = r.design;
    // the expected normal of each source polygon with one, by its middle
    const want = new Map(), key = (c) => c.map((x) => Math.round(x * 100)).join(',');
    for (const p of r.source) if (Array.isArray(p.n) && p.pts && p.pts.length >= 3) { const c = [0, 1, 2].map((k) => p.pts.reduce((s, q) => s + q[k], 0) / p.pts.length); const k = key([c[0], -c[1], c[2]]); want.set(k, want.has(k) ? null : [p.n[0], -p.n[1], p.n[2]]); } // (two polygons with one middle: neither counted)
    let match = 0, agree = 0;
    for (const o of parts(d)) {
      const w = world(d, o);
      for (const f of o.mesh.faces) {
        const pts = f.loop.map((i) => w[i]), c = [0, 1, 2].map((k) => pts.reduce((s, q) => s + q[k], 0) / pts.length), e = want.get(key(c));
        if (!e) continue;
        let n = [0, 0, 0];
        for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; n = [n[0] + (a[1] - b[1]) * (a[2] + b[2]), n[1] + (a[2] - b[2]) * (a[0] + b[0]), n[2] + (a[0] - b[0]) * (a[1] + b[1])]; }
        match++;
        if (n[0] * e[0] + n[1] * e[1] + n[2] * e[2] > 0) agree++;
      }
    }
    assert.ok(match > 20, `${v.id}: ${match} faces matched`);
    assert.ok(agree / match > 0.99, `${v.id}: ${agree} of ${match} faces face the way the game's normals say`);
  }
  const yOf = (d, re, only = null) => { const p = parts(d).filter((o) => re.test(o.name)); assert.ok(p.length, String(re)); return p.map((o) => world(d, o)).flat().reduce((s, q, _, a) => s + q[1] / a.length, 0); };
  // the survey ship's tines, the Latchwing's own port and starboard parts: port is +Y
  const survey = get(allVariants().find((v) => v.id === 'survey:hull')).design;
  assert.ok(yOf(survey, /^Port tine$/) > 5 && yOf(survey, /^Starboard tine$/) < -5);
  const lw = get(allVariants().find((v) => v.id === 'latchwing:bare')).design;
  assert.ok(yOf(lw, /^Port engine link$/) > 0.5 && yOf(lw, /^Starboard engine link$/) < -0.5);
  // the red navigation light is on the port side, the green on the starboard
  for (const id of ['skiff:skiff', 'kestrel:hull', 'courser:hull', 'linnet:hull', 'npc-mule:hull']) {
    const d = get(allVariants().find((v) => v.id === id)).design;
    assert.ok(yOf(d, /^Navigation light, red/) > 0.5, `${id}: red to port`);
    assert.ok(yOf(d, /^Navigation light, green/) < -0.5, `${id}: green to starboard`);
  }
  // the station's slot: green lights to the game's +Y, so to the editor's -Y
  const st = get(allVariants().find((v) => v.id === 'station-drum:station')).design;
  assert.ok(yOf(st, /^Slot lights, green/) < -50 && yOf(st, /^Slot lights, red/) > 50);
});

test('at the right scale, in meters', () => {
  const size = (id) => bounds(get(allVariants().find((v) => v.id === id)).design).size;
  const within = (id, k, lo, hi) => { const s = size(id)[k]; assert.ok(s >= lo && s <= hi, `${id}: ${s.toFixed(1)} m on axis ${k}, wanted ${lo}-${hi}`); };
  within('linnet:hull', 0, 17, 21); within('kestrel:hull', 0, 36, 41); within('courser:hull', 0, 27, 31); within('courser:hull', 1, 36, 40);
  within('latchwing:bare', 0, 16, 19); within('survey:hull', 0, 130, 150); within('npc-heron:hull', 0, 145, 155);
  within('station-drum:station', 1, 1700, 1900); within('spire:spire', 2, 2500, 3500);
  within('beetle:survey-empty', 0, 6, 8); within('skiff:skiff', 0, 8, 10);
  within('vesper:f0', 1, 8.5, 9.5); within('glint-adult:f0', 0, 55, 57); within('keelhook:f0', 0, 3, 4.5); within('settler:f0', 2, 1.8, 2.2);
});

test('lamps and glass stay recognizable, textured faces keep finishes, plain colors are plain', () => {
  const kestrel = get(allVariants().find((v) => v.id === 'kestrel:hull')).design;
  const fins = Object.values(kestrel.finishes);
  assert.ok(fins.some((f) => f.emissive >= 0.5), 'a glowing lamp finish');
  assert.ok(fins.some((f) => f.alpha < 1), 'a see-through glass finish');
  assert.ok(fins.some((f) => f.tile.length === 1 && !f.emissive && f.alpha === undefined), 'plain-color finishes');
  const st = get(allVariants().find((v) => v.id === 'station-drum:station')).design;
  assert.ok(Object.entries(st.finishes).some(([k, f]) => /^hull_/.test(k) && f.tile.length === 16), 'the station\'s plating is a 16 x 16 tile');
  const lw = get(allVariants().find((v) => v.id === 'latchwing:bare')).design;
  assert.ok(lw.finishes.enamel && lw.finishes.enamel.tile.length === 16, 'the Latchwing keeps its own materials');
});
