// Stage W5 of docs/worlds/kelvaris-nyxar-plan.md: the Frosthorn (tools/blender/frosthorn.py, imported by tools/fauna-import.mjs) and the herds by species
// (src/flight/herds.js): the model within its budgets and in step with its export, the rig's feet on the ground, herds from the seed and the clock alone,
// kept off liquid and steep ground, fleeing and coming back, and their instances for the card (src/flight/gpu-herds.js, gpu-models.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data } from './helpers.mjs';
import { MW1_SEED as SEED } from '../src/space/world.js';
import { systemScene, v3, relief } from '../src/flight/world3d.js';
import { SPECIES_HERD, HERD_OPTS, herdSpeciesOf, herdAt, wander, placeOf, nearLiquid, slopeAt, Herds } from '../src/flight/herds.js';
import { herdLevels, herdInstances, loadHerdModels, shadePolys } from '../src/flight/gpu-herds.js';
import { planScene, ModelStore, XF_ROWS, FLAG } from '../src/flight/gpu-models.js';
import { MODEL } from '../src/fauna/data/frosthorn.js';
import { herdModel } from '../src/fauna/herd-model.js';
import { poseMaps, poseRow, GAIT } from '../src/fauna/frosthorn-rig.js';
import { importRigid } from '../tools/fauna-import.mjs';

const GAUSS = 'mw1:-1.0.0.11';
const scene = systemScene(SEED, GAUSS, data.space, 1e6);
const body = scene.byId.p4k;
const sp = SPECIES_HERD.frosthorn;

/** The first herds of the world near latitude 0.2. */
function someHerds(n = 3, test_ = () => true) {
  const out = [], dth = sp.cellM / 1000 / body.R, i = Math.round(0.2 / dth), dph = dth / Math.cos((i + 0.5) * dth);
  for (let j = Math.floor(1 / dph); out.length < n && j < 1 / dph + 4000; j++) { const h = herdAt(body, sp, i, j); if (h && test_(h)) out.push(h); }
  assert.equal(out.length, n);
  return out;
}
const at = (h, x, y) => { const n = placeOf(body, h, x, y); return v3.mul(n, body.R + relief(body, n)); };

test('the Frosthorn: the model within its budgets, 2.5 m at the shoulder, and the data module in step with the export', () => {
  const tris = MODEL.lods.map((l) => l.tris);
  assert.ok(tris[0] <= 13000 && tris[0] >= 9000, `full: ${tris[0]}`);
  assert.ok(tris[1] <= 1600, `light: ${tris[1]}`);
  assert.ok(tris[2] <= 500, `far: ${tris[2]}`);
  assert.equal(MODEL.texture.w, 1024);
  assert.equal(MODEL.bones.length, 16);
  assert.ok(MODEL.bounds.min[2] >= 0, 'nothing under its feet');
  assert.ok(MODEL.bounds.max[2] > 2.7 && MODEL.bounds.max[2] < 3.4, `${MODEL.bounds.max[2]} m to the horn tops`);
  const dir = new URL('../assets/fauna/frosthorn/', import.meta.url);
  assert.equal(importRigid('frosthorn', dir.pathname).src, fs.readFileSync(new URL('../src/fauna/data/frosthorn.js', import.meta.url), 'utf8'), 'src/fauna/data/frosthorn.js is what the importer makes');
});

test('the far levels keep the silhouette of the full one', () => {
  const m = herdModel(MODEL);
  const box = (polys) => { const b = [[1e9, -1e9], [1e9, -1e9], [1e9, -1e9]]; for (const p of polys) for (const q of p.pts) for (let a = 0; a < 3; a++) { b[a][0] = Math.min(b[a][0], q[a]); b[a][1] = Math.max(b[a][1], q[a]); } return b; };
  const full = box(m.levels[0]);
  for (const l of [1, 2]) box(m.levels[l]).forEach((r, a) => r.forEach((v, k) => assert.ok(Math.abs(v - full[a][k]) < 0.4, `level ${l}, axis ${a}: ${v} against ${full[a][k]}`)));
  for (const lv of m.levels) for (const p of lv) assert.ok(p.xf >= 1 && p.xf <= 16);
});

test('the rig: at rest every part stays put; walking, a planted foot stays on the ground and none goes under it', () => {
  const rest = poseMaps(MODEL.bones, {});
  for (const b of MODEL.bones) {
    const m = rest[b.name];
    assert.ok(Math.abs(m.c - 1) < 1e-6 && Math.abs(m.s) < 1e-3 && Math.hypot(m.tx, m.ty, m.tz) < 0.02, `${b.name} moves at rest`);
  }
  const feet = MODEL.bones.filter((b) => b.name.endsWith('_foot'));
  const where = (maps, b) => { const m = maps[b.name], p = b.pivot; return [m.c * p[0] + m.s * p[2] + m.tx, p[1] + m.ty, -m.s * p[0] + m.c * p[2] + m.tz]; };
  for (let i = 0; i < 40; i++) {
    const u = i / 40, maps = poseMaps(MODEL.bones, { phase: u, walk: 1 });
    let planted = 0;
    for (const b of feet) {
      const z = where(maps, b)[2] - b.pivot[2];
      assert.ok(z > -0.02, `${b.name} under the ground at ${u}: ${z}`);
      if (z < 0.01) planted++;
    }
    assert.ok(planted >= 2, `a walk has two feet down at least: ${planted} at ${u}`);
  }
  // a planted foot goes back under the body at the walk's own pace (so it does not slide over the ground)
  const fl = feet.find((b) => b.name === 'fl_foot'), dx = where(poseMaps(MODEL.bones, { phase: 0.2, walk: 1 }), fl)[0] - where(poseMaps(MODEL.bones, { phase: 0.1, walk: 1 }), fl)[0];
  assert.ok(Math.abs(dx + 0.1 * GAIT.walk.stride) < 0.03, `${dx}`);
  // head down to graze: the muzzle comes near the ground
  const g = poseMaps(MODEL.bones, { graze: 1 }).head, muzzle = -g.s * 2.68 + g.c * 0.98 + g.tz;
  assert.ok(muzzle > -0.05 && muzzle < 0.45, `the muzzle at ${muzzle} m`);
  assert.equal(poseRow(MODEL.bones, {}).length, 16 * 12);
});

test('herds: Kelvaris has them, other worlds none; the same seed and time give the same herd', () => {
  assert.deepEqual(herdSpeciesOf(body).map((s) => s.id), ['frosthorn']);
  for (const b of scene.bodies.filter((b) => b.id !== 'p4k' && b.id !== 'pnm')) assert.equal(herdSpeciesOf(b).length, 0, b.id); // (Nyxar has its own now: tests/nyxar-life.test.mjs)
  const [a] = someHerds(1), b = herdAt(body, sp, a.i, a.j);
  assert.ok(a.count >= sp.count[0] && a.count <= sp.count[1] && a.members.length === a.count);
  for (let k = 0; k < a.count; k++) for (const t of [0, 13.7, 5000.25]) assert.deepEqual(wander(body, a, a.members[k], t), wander(body, b, b.members[k], t));
  for (const m of a.members) assert.ok(m.scale > 0.5 && m.scale <= sp.scale[1]);
});

test('wandering and grazing: round their places, at a walk, heads down some of the time', () => {
  const [h] = someHerds(1);
  let grazed = 0, walked = 0, prev = null;
  for (let t = 0; t < 400; t += 0.5) {
    const m = h.members[0], s = wander(body, h, m, t);
    assert.ok(Math.hypot(s.x - m.x, s.y - m.y) <= sp.roam + 1e-6);
    if (prev) assert.ok(Math.hypot(s.x - prev.x, s.y - prev.y) < 0.95, 'no jumps'); // (under 2 m/s)
    if (s.graze > 0.9) grazed++;
    if (s.walk > 0.9) walked++;
    prev = s;
  }
  assert.ok(grazed > 100 && walked > 50, `${grazed} grazing, ${walked} walking of 800`);
});

test('herds keep off liquid and thin ice, by their margin', (t) => {
  const [free] = someHerds(1);
  // (a lake: everything east of the herd's own ground)
  const shore = (dx) => (b, n) => v3.dot(v3.sub(v3.mul(n, b.R), free.G), free.east) * 1000 > dx;
  t.after(() => { HERD_OPTS.isLiquid = null; });
  HERD_OPTS.isLiquid = shore(10);
  assert.equal(herdAt(body, sp, free.i, free.j), null, 'no herd with water in its ground');
  HERD_OPTS.isLiquid = null;
  // W4's hooks: a world with seas or thin ice is asked
  body.thinIce = (n) => v3.dot(v3.sub(v3.mul(n, body.R), free.G), free.east) > 0.01;
  try {
    assert.ok(nearLiquid(body, placeOf(body, free, 0, 0), 25) && !nearLiquid(body, placeOf(body, free, -40, 0), 25));
    assert.equal(herdAt(body, sp, free.i, free.j), null);
  } finally { delete body.thinIce; }
});

test('frightened, they run off, never into the water; left alone they walk back; calm for shots', (t) => {
  const [h] = someHerds(1), threat = [{ P: at(h, -8, 0), kind: 'rover' }];
  const run = (herds, threats, from, to) => { let out; for (let x = from; x <= to; x += 1 / 30) out = herds.frame(body, at(h, -8, 0), x, threats); return out.filter((a) => a.herd.id === h.id); };
  const herds = new Herds(), start = run(herds, [], 0, 0.1), far = (list) => list.reduce((n, a) => n + Math.hypot(a.state.x + 8, a.state.y), 0) / list.length;
  assert.equal(start.length, h.count);
  t.after(() => { HERD_OPTS.isLiquid = null; });
  // a lake to the east of them, where they would run
  HERD_OPTS.isLiquid = (b, n) => v3.dot(v3.sub(v3.mul(n, b.R), h.G), h.east) * 1000 > 62;
  const fled = run(herds, threat, 0.15, 12);
  assert.ok(far(fled) > far(start) + 15, `${far(start)} -> ${far(fled)}`);
  for (const a of fled) assert.ok(!nearLiquid(body, a.n, 1), 'in the water');
  const back = run(herds, [], 12.05, 120);
  assert.ok(far(back) < far(fled) - 10, `${far(fled)} -> ${far(back)}`);
  for (const a of back) assert.ok(a.slope === undefined && slopeAt(body, a.n) < (sp.slopeMax * Math.PI) / 180 + 0.05);
});

test('levels of detail: a crossfade round each size, never a jump', () => {
  const shares = (px) => { const s = [0, 0, 0]; for (const [l, d] of herdLevels(px, sp.lodPx)) s[l] += d === 0 ? 1 : d > 0 ? d : 1 + d; return s; };
  let prev = shares(1);
  for (let px = 1; px < 130; px += 0.25) {
    const s = shares(px);
    assert.ok(Math.abs(s[0] + s[1] + s[2] - 1) < 1e-9);
    s.forEach((v, i) => assert.ok(Math.abs(v - prev[i]) < 0.08, `a jump at ${px}`));
    prev = s;
  }
  assert.deepEqual(herdLevels(200, sp.lodPx), [[0, 0]]);
  assert.deepEqual(herdLevels(5, sp.lodPx), [[2, 0]]);
});

test('for the card: each animal an instance with its own row of poses, one mesh a level', async () => {
  await loadHerdModels([sp]);
  const [h] = someHerds(1), eye = at(h, -30, 0), herds = new Herds();
  HERD_OPTS.calm = true;
  const list = herds.frame(body, v3.mul(v3.norm(eye), v3.len(h.G) + 0.003), 100);
  const up = v3.norm(eye), f = h.east, r = v3.norm(v3.cross(f, up));
  const items = herdInstances(list, { f, r, u: up, L: up }, v3.mul(up, v3.len(h.G) + 0.003), 200);
  HERD_OPTS.calm = false;
  const animals = items.filter((i) => i.I.row), shades = items.filter((i) => i.label === 'herd:shade');
  assert.ok(animals.length >= h.count && shades.length > 0);
  assert.equal(shades[0].src, shadePolys());
  assert.ok(XF_ROWS > 200);
  const view = { W: 320, H: 180, FOCAL: 200 }, store = new ModelStore();
  store.env.stationTex = {};
  const plan = planScene(store, { t: 100, cam: { p: [0, 0, 0], f, r, u: up }, rocks: [] }, { view, herds: items, models: [], stations: [], M: {} });
  assert.ok(plan && plan.last.herds === items.length);
  assert.ok(plan.xf.length > 0 && plan.xf.length <= XF_ROWS && plan.xf[0].length === 16 * 12);
  const mesh = plan.draws.map((d) => d.entry).find((e) => e.id.startsWith('herd:frosthorn:'));
  assert.ok(mesh.tris <= 13000);
  assert.ok(mesh.polys.some((p) => p.xf === 16) && FLAG.XF > 0);
});
