// The wild families (tools/blender/wildfauna.py, src/fauna/data/wild-*.js) and the animals of generated life worlds (src/fauna/wild.js, wild-model.js,
// wild-rig.js, src/flight/wild-herds.js): the models within their budgets and in step with their exports, a world's roster from its seed, the variants
// (options left out, proportions, colors), the rig's feet on the ground and on a slope, the detail pass's herds walking exactly as they always have, the
// warm-up that makes the models ahead of their first sight, and their instances for the card. docs/fauna/README.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data } from './helpers.mjs';
import { MW1_SEED as SEED } from '../src/space/world.js';
import { systemScene, v3, relief, atLatLon, rockFrame } from '../src/flight/world3d.js';
import { importRigid, RIGID_SCALE } from '../tools/fauna-import.mjs';
import { variantModel, shapeMaps, hiddenParts, recolorPalette } from '../src/fauna/wild-model.js';
import { wildPoseRow, rigPlan, leggedMaps, flierMaps } from '../src/fauna/wild-rig.js';
import { wildRoster, wildSpecies, hasWildLife, herdSpecies, ROLES, HERD_ROLES } from '../src/fauna/wild.js';
import { wildHerdBeasts, wildFliers, wildAnimals, wildSpeciesOf, landOf, WILD, FLOCK } from '../src/flight/wild-herds.js';
import { herdInstances, shadePolys } from '../src/flight/gpu-herds.js';
import { warmFauna, wantFauna, faunaModel, loadFaunaNow, faunaWarmState, resetFaunaWarm, levelLabel } from '../src/fauna/herd-warm.js';
import { planScene, ModelStore } from '../src/flight/gpu-models.js';
import { herdSpeciesOf } from '../src/flight/herds.js';

const FAMILIES = { grazer: [12000, 1500, 520], strider: [7000, 1000, 400], skitter: [4000, 700, 260], glider: [4000, 700, 220], wader: [7000, 1000, 320] };
const MODELS = {};
for (const f of Object.keys(FAMILIES)) MODELS[f] = (await import(`../src/fauna/data/wild-${f}.js`)).MODEL;
const scene = systemScene(SEED, 'mw1:-1.0.0.11', data.space, 1e6);
const tamsin = scene.byId.pw;
/** A generated world of the same kind: Tamsin's record with another seed and no authored name. */
const other = { ...tamsin, id: 'test-world', seed: 991, b: { ...tamsin.b, authored: undefined, id: 'test-world' } };

test('the families: within their budgets, standing on the ground, masks textures, and the data modules in step with the exports', () => {
  for (const [f, budget] of Object.entries(FAMILIES)) {
    const M = MODELS[f];
    M.lods.forEach((l, k) => assert.ok(l.tris <= budget[k], `${f} level ${k}: ${l.tris} > ${budget[k]}`));
    assert.ok(M.lods[0].tris > M.lods[1].tris * 3 && M.lods[1].tris > M.lods[2].tris, `${f}: the levels step down`);
    assert.equal(M.texture.masks, true);
    assert.equal(M.scale, RIGID_SCALE);
    assert.ok(M.options.length >= 2 && M.options.every((o) => M.optionParts[o].every((p) => M.bones.some((b) => b.name === p))), `${f}: options are parts`);
    if (M.kind !== 'flier') assert.ok(M.bounds.min[2] >= 0, `${f}: nothing under its feet`);
    const dir = new URL(`../assets/fauna/wild-${f}/`, import.meta.url);
    assert.equal(importRigid(`wild-${f}`, dir.pathname).src, fs.readFileSync(new URL(`../src/fauna/data/wild-${f}.js`, import.meta.url), 'utf8'), `src/fauna/data/wild-${f}.js is what the importer makes`);
  }
  // leg counts: four for the grazers, six for the runner, none for the flier
  const legs = (M) => M.bones.filter((b) => b.name.endsWith('_foot')).length;
  assert.deepEqual([legs(MODELS.grazer), legs(MODELS.strider), legs(MODELS.skitter), legs(MODELS.glider)], [4, 4, 6, 0]);
});

test('a world\'s roster: from its seed alone; worlds of their own (a herds.js species) are left to it', () => {
  assert.ok(hasWildLife(tamsin) && hasWildLife(other));
  assert.ok(!hasWildLife(scene.bodies.find((b) => b.b.type === 'rocky' || b.b.type === 'gas_giant')));
  const a = wildRoster(tamsin, landOf(tamsin)), b = wildRoster({ ...tamsin }, landOf(tamsin));
  assert.equal(a, b, 'kept by world');
  assert.deepEqual(a.herds.map((s) => s.family), ['grazer', 'strider', 'skitter']);
  assert.equal(a.flier.family, 'glider');
  assert.equal(!!a.shore, !!tamsin.seas);
  const c = wildRoster(other, landOf(other));
  const same = (s, t) => JSON.stringify(s.genome) === JSON.stringify(t.genome);
  assert.ok(a.herds.every((s, i) => wildSpecies(tamsin, HERD_ROLES[i], landOf(tamsin)).genome.id === s.genome.id && same(wildSpecies(tamsin, HERD_ROLES[i], landOf(tamsin)), s)), 'the same seed, the same species');
  assert.ok(a.herds.some((s, i) => !same(s, c.herds[i])), 'another seed, other species');
  // over many seeds: every option turns up and goes missing, the proportions spread, horns of one kind at a time
  const seen = {};
  for (let seed = 1; seed < 120; seed++) for (const role of HERD_ROLES) {
    const g = wildSpecies({ ...other, seed }, role).genome;
    for (const o of Object.keys(ROLES[role].options)) (seen[`${role}:${o}`] ||= new Set()).add(g.options.includes(o));
    assert.ok(!(g.options.includes('horn_a') && g.options.includes('horn_b')));
    for (const [k, [lo, hi]] of Object.entries(ROLES[role].shape)) assert.ok(g.shape[k] >= lo && g.shape[k] <= hi);
  }
  for (const [k, s] of Object.entries(seen)) assert.equal(s.size, 2, `${k} always the same`);
  assert.equal(herdSpeciesOf(scene.byId.p4k).length, 1, 'Kelvaris keeps its Frosthorn');
});

test('a variant: options left out, proportions stretched, feet on the ground, colors from the genome', () => {
  const M = MODELS.grazer, base = { id: 't', colors: { coat: [120, 90, 60], belly: [220, 200, 170], pattern: [40, 30, 20], keratin: [230, 220, 200], skin: [60, 50, 45], eye: [40, 30, 20] }, stripes: 1, spots: 0 };
  const all = variantModel(M, { ...base, options: M.options, shape: {} }), none = variantModel(M, { ...base, options: [], shape: {} });
  assert.equal(all.levels[0].length, M.lods[0].tris);
  const hid = hiddenParts(M, { options: [] }), part = Buffer.from(M.lods[0].part, 'base64');
  assert.equal(none.levels[0].length, [...part].filter((p) => !hid.has(p)).length);
  assert.ok(none.levels[0].length < all.levels[0].length * 0.8, 'the options are a share of it');
  for (const p of none.levels[0]) assert.ok(!M.options.flatMap((o) => M.optionParts[o]).includes(M.bones[p.xf - 1].name));
  const tall = variantModel(M, { ...base, options: [], shape: { legK: 1.2, neckK: 1.2 } });
  assert.ok(tall.dimensions.height > none.dimensions.height + 0.2, `${tall.dimensions.height} against ${none.dimensions.height}`);
  for (const v of [none, tall]) { let zMin = Infinity; for (const p of v.levels[0]) for (const q of p.pts) zMin = Math.min(zMin, q[2]); assert.ok(zMin >= 0 && zMin < 0.01, `feet at ${zMin}`); }
  // a leg's hip stays at the body when the legs are longer (the maps agree at every pivot)
  const sm = shapeMaps(M.bones, { legK: 1.2, bodyK: 1.1, girthK: 1.1 });
  for (const b of M.bones) if (b.parent) { const a = sm.at(b.parent, b.pivot), c = sm.at(b.name, b.pivot); assert.ok(Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]) < 1e-9, b.name); }
  // colors: the coat's entries take the coat's color, keratin the keratin's
  const pal = new Uint8Array([204, 0, 0, 0, 204, 0, 0, 180, 204, 255, 0, 0]), rgb = (w) => [w & 255, (w >> 8) & 255, (w >> 16) & 255], out = recolorPalette(pal, base);
  assert.deepEqual(rgb(out[0]), [120, 90, 60]);
  assert.deepEqual(rgb(out[1]), [230, 220, 200]);
  assert.deepEqual(rgb(out[2]), [40, 30, 20]);
});

const footZ = (model, row, name) => { const i = model.bones.findIndex((b) => b.name === name), m = row.subarray(i * 12, i * 12 + 12), p = model.bones[i].pivot; return [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]]; };

test('the rig: walking on four legs or six, planted feet stay on the ground, on a slope too; grazing puts the muzzle down', () => {
  const g = { id: 'r', colors: { coat: [1, 1, 1], belly: [1, 1, 1], pattern: [1, 1, 1], keratin: [1, 1, 1], skin: [1, 1, 1] }, options: [], shape: {} };
  for (const f of ['grazer', 'strider', 'skitter']) {
    const model = variantModel(MODELS[f], g), plan = rigPlan(model), feet = plan.legs.map((l) => l + '_foot');
    assert.equal(plan.legs.length, f === 'skitter' ? 6 : 4);
    for (const slope of [[0, 0], [0.2, 0], [-0.15, 0.1]]) for (let i = 0; i < 40; i++) {
      const row = wildPoseRow(model, { phase: i / 40, walk: 1, slope });
      let planted = 0;
      for (const ft of feet) {
        const A0 = model.bones.find((b) => b.name === ft).pivot, p = footZ(model, row, ft), ground = slope[0] * p[0] + slope[1] * A0[1], z = p[2] - A0[2] - ground;
        assert.ok(z > -0.03, `${f} ${ft} under the ground (${slope}) at ${i}: ${z}`);
        if (z < 0.015) planted++;
      }
      assert.ok(planted >= (f === 'skitter' ? 3 : 2), `${f}: ${planted} feet down at ${i}`);
    }
    // grazing: the muzzle (turned with the head) comes near the ground
    const maps = leggedMaps(plan, { graze: 1 }), mz = model.landmarks.muzzle, H = maps.head, z = H[8] * mz[0] + H[9] * mz[1] + H[10] * mz[2] + H[11];
    assert.ok(z < plan.hipZ * 0.45, `${f}: the muzzle at ${z} m grazing (hip ${plan.hipZ})`);
  }
  // a flier: its wings beat together, mirror images
  const bird = variantModel(MODELS.glider, g), plan = rigPlan(bird);
  for (const u of [0, 0.25, 0.5, 0.8]) {
    const m = flierMaps(plan, { phase: u, flap: 1 }), L = m.wing_l_out, R = m.wing_r_out, tipL = bird.bones.find((b) => b.name === 'wing_l_out').pivot, tipR = bird.bones.find((b) => b.name === 'wing_r_out').pivot;
    const zl = L[8] * tipL[0] + L[9] * tipL[1] + L[10] * tipL[2] + L[11], zr = R[8] * tipR[0] + R[9] * tipR[1] + R[10] * tipR[2] + R[11];
    assert.ok(Math.abs(zl - zr) < 1e-6, `the wings at ${u}: ${zl} ${zr}`);
  }
  assert.equal(wildPoseRow(bird, {}).length, bird.bones.length * 12);
});

/** A herd as render.js detail notes it in the sink, near Tamsin's latitude 0.3. */
function sinkHerd(body, h1, h2, h3) {
  const n = atLatLon(body, 0.3, 1.2), { east, north } = rockFrame(body, n), G = v3.mul(n, body.R + relief(body, n));
  return { it: { rel: [0, 0, 0], east, north, nn: n, h1, h2, h3 }, G };
}

test('the detail pass\'s herds: the same count, places and headings as the plain beasts had, each beast on the ground under it', () => {
  const roster = wildRoster(tamsin, landOf(tamsin));
  for (const [h1, h2, h3] of [[0.1, 0.5, 0.2], [0.99, 0.1, 0.7], [0.5, 0.9, 0.95]]) {
    const { it, G } = sinkHerd(tamsin, h1, h2, h3);
    for (const t of [0, 77.3, 4000]) {
      const list = wildHerdBeasts(roster, tamsin, G, [it], t);
      assert.equal(list.length, 3 + Math.floor(h1 * 5));
      list.forEach((a, b) => {
        const ph = t * 0.04 + b * 1.7 + h3 * 6, r0 = 6 + b * 3; // (render.js detail's, gpu-last.js herdBeasts's numbers)
        assert.ok(Math.abs(a.state.x - Math.cos(ph) * r0) < 1e-9 && Math.abs(a.state.y - Math.sin(ph) * r0) < 1e-9 && Math.abs(a.state.hd - (ph + Math.PI / 2)) < 1e-9);
        assert.ok(Math.abs(v3.len(a.G) - (tamsin.R + relief(tamsin, a.n))) < 1e-6, 'on the ground at its own place');
        assert.equal(a.sp, herdSpecies(roster, it));
      });
    }
  }
  // the species by the herd's hashes: all three turn up
  const kinds = new Set();
  for (let k = 0; k < 60; k++) kinds.add(herdSpecies(roster, { h1: (k * 0.37) % 1, h2: 0.5, h3: (k * 0.61) % 1 }).role);
  assert.deepEqual([...kinds].sort(), ['browser', 'large', 'runner']);
});

test('flocks: from the seed and the clock, over the ground at their height, out of reach none', () => {
  const roster = wildRoster(tamsin, landOf(tamsin)), { G } = sinkHerd(tamsin, 0.5, 0.5, 0.5), eye = v3.mul(v3.norm(G), v3.len(G) + 0.002);
  const a = wildFliers(roster, tamsin, eye, 50), b = wildFliers(roster, tamsin, eye, 50);
  assert.deepEqual(a.map((x) => x.G), b.map((x) => x.G));
  assert.ok(a.length > 0, 'some flocks near');
  for (const f of a) {
    const over = (v3.len(f.G) - tamsin.R - Math.max(tamsin.seas ? 0 : -9, relief(tamsin, f.n))) * 1000;
    assert.ok(over > FLOCK.alt[0] - 8 && over < FLOCK.alt[1] + 8, `${over} m up`);
    assert.ok(f.flat && f.shade === 0);
  }
  const high = v3.mul(v3.norm(G), v3.len(G) + 5);
  assert.equal(wildFliers(roster, tamsin, high, 50).length, 0, 'none listed from 5 km up');
});

test('the warm-up: the models made a slice at a time ahead of their first sight, and that sight bakes nothing new', async () => {
  resetFaunaWarm();
  const species = wildSpeciesOf(other), store = new ModelStore();
  store.env.stationTex = {};
  let sent = 0;
  const drawer = { store, meshOf: () => { sent++; } };
  for (const sp of species) wantFauna(sp, () => drawer);
  let frames = 0, worst = 0;
  while (!warmFauna(() => drawer, 2) && frames < 20000) { frames++; await new Promise((ok) => setImmediate(ok)); worst = Math.max(worst, faunaWarmState().worst); }
  assert.ok(species.every((sp) => faunaModel(sp)), 'all ready');
  assert.equal(sent, species.length * 3, 'each level sent up, a frame each');
  const S = faunaWarmState();
  assert.ok(S.frames > 20, `spread over ${S.frames} frames`);
  // (a call keeps near its budget: a slice is a few milliseconds of work at most, here under a test's load)
  assert.ok(S.worst < 150, `the longest call ${S.worst} ms`); // (loose: a loaded machine pauses for its collector and other work; the budget a call is 2 ms, docs/fauna/README.md has the measured numbers)
  const { it, G } = sinkHerd(other, 0.6, 0.4, 0.3), eye = v3.mul(v3.norm(G), v3.len(G) + 0.003), herds = [{ ...it, rel: v3.mul(v3.sub(G, eye), 1000) }];
  const list = wildAnimals(other, eye, 10, herds), up = v3.norm(eye), f = it.north, r = v3.norm(v3.cross(f, up));
  const items = herdInstances(list, { f, r, u: up, L: up }, eye, 200);
  assert.ok(items.some((i) => i.I.row) && items.every((i) => i.I.fade === 0 || i.I.fade > 0));
  const bakes = store.bakes, plan = planScene(store, { t: 10, cam: { p: [0, 0, 0], f, r, u: up }, rocks: [] }, { view: { W: 320, H: 180, FOCAL: 200 }, herds: items, models: [], stations: [], M: {} });
  assert.ok(plan && plan.last.herds === items.length);
  const newBakes = store.bakes - bakes, shades = new Set(items.filter((i) => i.label.startsWith('herd:shade')).map((i) => i.label)).size;
  assert.ok(newBakes <= shades, `${newBakes} meshes baked at first sight (only the ground discs may be new: ${shades})`);
  for (const sp of species) assert.ok(store.meshes.has(levelLabel(sp, 0)));
});

test('instances: a disc on the ground by the animal\'s size, none under a flier; the plain beasts with the switch off', async () => {
  const species = wildSpeciesOf(tamsin);
  await loadFaunaNow(species);
  const { it, G } = sinkHerd(tamsin, 0.9, 0.4, 0.3), eye = v3.mul(v3.norm(G), v3.len(G) + 0.003), herds = [{ ...it, rel: v3.mul(v3.sub(G, eye), 1000) }];
  const list = wildAnimals(tamsin, eye, 20, herds), up = v3.norm(eye), f = it.north, r = v3.norm(v3.cross(f, up));
  const items = herdInstances(list, { f, r, u: up, L: up }, eye, 200);
  const herdSp = list.find((a) => !a.flat).sp, disc = items.find((i) => i.label === `herd:shade:${herdSp.id}`);
  assert.ok(disc, 'a disc under the herd\'s animals');
  const sh = faunaModel(herdSp).shade;
  assert.equal(disc.src, shadePolys(sh[0], sh[1]));
  assert.ok(!items.some((i) => i.label === `herd:shade:${species.find((s) => s.role === 'flier').id}`), 'none under a flier');
  assert.equal(shadePolys(), shadePolys(2.2, 1.05), 'the Frosthorn\'s own disc unchanged');
  assert.equal(WILD.on, true);
});
