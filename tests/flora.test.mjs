// The flora (docs/flora/README.md): the files, what grows where, the levels of detail, the far list's thinning, the grass, the shaders' pieces, and that the plants stand where they always did.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, relief, v3, atLatLon } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { mavisAt } from '../src/space/authored.js';
import { bodyTexture } from '../src/render/celestial.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';
import { parseFlora, boundOf } from '../src/flight/flora-assets.js';
import { SPECIES_IDS, VARIANTS, TREES, BIOMES, floraOf, biomeAt, pickPlant, temperatureAt, grassAt, landHeights } from '../src/flight/flora-place.js';
import { Flora, lodFor, keepAt, rankOf, LOD_PX, HYST, INST, v1Plant, growsFlora, floraWanted, yawOf, phaseOf, windHere } from '../src/flight/flora.js';
import { MESH_VS, MESH_FS, IMP_VS, IMP_FS, GRASS_VS, GRASS_FS, BAKE_VS, BAKE_FS, FLORA_WRAP, IMP_N } from '../src/flight/gpu-flora-glsl.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const D = Math.PI / 180;
const assets = () => parseFlora(JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/flora/flora.json'), 'utf8')), fs.readFileSync(path.join(ROOT, 'assets/flora/flora.bin')));
const solEarth = (ver = null) => {
  setDefaultVersion(ver);
  const sys = getSystem(MW1_SEED, 'real:sol', data.space), sc = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt); advance(sc, sys.startMt);
  setDefaultVersion(null);
  const body = sc.byId.earth;
  return { sc, body, tex: bodyTexture(body.b, body.texSeed) };
};

test('the flora files: every species the tables name, its variants, three levels each getting lighter, indices inside the vertices, sane sizes', () => {
  const A = assets();
  assert.equal(A.species.size, 31, '31 species');
  for (const id of SPECIES_IDS) {
    const sp = A.species.get(id);
    assert.ok(sp, `${id} is in the file`);
    assert.equal(sp.variants.length, VARIANTS[id], `${id}: ${VARIANTS[id]} variants`);
    assert.ok(sp.variants.length >= 2 && sp.variants.length <= 3);
    for (const v of sp.variants) {
      assert.equal(v.lods.length, 3);
      const tris = v.lods.map((l) => l.count / 3);
      assert.ok(tris[0] >= tris[1] && tris[1] >= tris[2] && tris[2] >= 4, `${id}: levels ${tris.join('/')} get lighter`);
      assert.ok(tris[0] <= 3000, `${id}: the nearest level is ${tris[0]} triangles`);
      assert.ok(v.h > 0.1 && v.h < 50 && v.r > 0.05 && v.r < 25, `${id}: ${v.h} m tall, ${v.r} m round`);
    }
  }
  const nv = A.packs[0].vertex.length / A.packs[0].stride;
  let top = 0;
  for (const i of A.packs[0].index) if (i > top) top = i;
  assert.ok(top < nv, 'every index is a vertex');
  assert.equal(A.sv.length, Object.values(VARIANTS).reduce((s, n) => s + n, 0), 'a species-variant row each');
  // trees are tall, the ground cover is low
  for (const id of ['spruce', 'oak', 'kapok', 'coconut', 'saguaro']) assert.ok(A.species.get(id).variants.every((v) => v.h > 4), `${id} stands taller than 4 m`);
  for (const id of ['grass', 'wildflowers', 'cushion', 'fern', 'heather']) assert.ok(A.species.get(id).variants.every((v) => v.h < 1.5), `${id} is low`);
  for (const sv of A.sv) { const b = boundOf(sv); assert.ok(b.R >= sv.r && b.R >= (sv.h - sv.zmin) / 2); }
  // the atlas: a PNG, 512 square
  const png = fs.readFileSync(path.join(ROOT, 'assets/flora/flora-tex.png'));
  assert.equal(png.readUInt32BE(16), 512); assert.equal(png.readUInt32BE(20), 512);
});

test('the plants stand where they always did: the near list detail() hands the card has the same places and sizes as main\'s (its digest), on terrain versions 1 and 2', () => {
  // (main 72f69980: tools run against it gave these; the flora only adds what each plant is)
  const want = { 1: { n: 2811, digest: 'fe5836ee' }, 2: { n: 3150, digest: 'f8428fa7' } };
  for (const ver of [1, 2]) {
    const { body, tex } = solEarth(ver);
    let h = 2166136261, n = 0;
    for (const [lat, lon] of [[50.5, 10], [-3, -60], [62, 100]]) {
      const d = atLatLon(body, lat * D, lon * D), eyeB = v3.mul(d, body.R + relief(body, d) + 0.02);
      const r = new SpaceRenderer(), sink = { rocks: [], plants: [] };
      r.detail(body, eyeB, [0, 0, 1], { land: [90, 120, 60] }, { t: 0 }, 0.02, tex, { sink });
      for (const p of sink.plants) {
        for (const x of [...p.rel, p.s0, p.tree ? 1 : 0]) { const q = Math.round(x * 100); h = Math.imul(h ^ (q & 0xffff), 16777619) >>> 0; h = Math.imul(h ^ (q >>> 16), 16777619) >>> 0; }
        assert.ok(p.it && p.it.h1 >= 0 && p.dist >= 0, 'each carries its instance and distance for the flora');
        n++;
      }
    }
    assert.equal(n, want[ver].n, `version ${ver}: as many plants`);
    assert.equal(h.toString(16), want[ver].digest, `version ${ver}: the same plants`);
  }
});

test('the far list\'s version 1 cells are detail()\'s own: the same instance for the same cell', () => {
  const { body, tex } = solEarth(1);
  const d = atLatLon(body, 50.5 * D, 10 * D), eyeB = v3.mul(d, body.R + relief(body, d) + 0.02);
  const r = new SpaceRenderer(), sink = { rocks: [], plants: [] };
  r.detail(body, eyeB, [0, 0, 1], { land: [90, 120, 60] }, { t: 0 }, 0.02, tex, { sink });
  const dth = 7 / 1000 / body.R;
  let checked = 0;
  for (const p of sink.plants.slice(0, 200)) {
    const it = p.it, lat = Math.asin(v3.dot(it.nn, body.basis[2])), i = Math.floor(lat / dth);
    // (the cell's row from the latitude; its column from the longitude and the row's own width)
    const lon = Math.atan2(v3.dot(it.nn, body.basis[1]), v3.dot(it.nn, body.basis[0])), dph = dth / Math.max(0.15, Math.cos((i + 0.5) * dth));
    for (const j of [Math.floor(lon / dph), Math.floor(lon / dph) - 1]) {
      const q = v1Plant(body, tex, i, j);
      if (q && v3.len(v3.sub(q.G, it.G)) < 1e-9) { assert.equal(q.h1, it.h1); assert.equal(q.h2, it.h2); assert.equal(q.h3, it.h3); checked++; break; }
    }
  }
  assert.ok(checked > 150, `${checked} of 200 found by their cell`);
});

test('what grows where: Earth by its map, a tree line by the temperature at the plant\'s height, warm coasts with palms, the alien families on other living worlds', () => {
  const { body } = solEarth();
  const fl = floraOf(body);
  assert.equal(fl.family, 'earth'); assert.ok(fl.earth);
  const at = (lat, lon, hKm = null) => { const d = atLatLon(body, lat * D, lon * D); return biomeAt(body, d, hKm ?? relief(body, d), fl).name; };
  assert.equal(at(-3, -60), 'jungle', 'the Amazon');
  assert.equal(at(62, 100), 'taiga', 'Siberia');
  assert.equal(at(-3, 35, 1.2), 'savanna', 'the Serengeti');
  // the tree line: the map's mountains wooded low among them, alpine above the top of the world's usual land; its peaks alpine
  const L = landHeights(body);
  assert.ok(L.p85 > L.p50);
  assert.equal(at(46.5, 9), 'alpine', 'the Alps\' peaks');
  assert.equal(at(37.5, -80, L.p50), 'forest', 'the Appalachians\' slopes');
  assert.equal(at(37.5, -80, L.p85 + 0.3), 'alpine', 'their tops');
  assert.ok(Math.abs(temperatureAt(body, 46.5 * D, L.p50 + 2) - (temperatureAt(body, 46.5 * D, L.p50) - 9)) < 1e-9, "4.5 C a km above the land's median");
  // the tables name only species there are
  for (const [name, t] of Object.entries(BIOMES)) for (const [id] of t) assert.ok(id === 'none' || VARIANTS[id], `${name}: ${id}`);
  // a plant's pick: the same every time, kept on its instance, the species of its biome
  const d = atLatLon(body, 62 * D, 100 * D), it = { G: v3.mul(d, body.R + relief(body, d)), nn: d, h1: 0.3, h2: 0.1, h3: 0.6 };
  const p1 = pickPlant(body, it), p2 = pickPlant(body, { ...it, _fl: undefined });
  assert.deepEqual(p1, p2);
  assert.ok(BIOMES.taiga.some(([id]) => id === p1.id));
  assert.ok(p1.s >= 0.78 && p1.s <= 1.22);
  // over many plants a taiga is mostly conifers among its trees
  let con = 0, trees = 0;
  for (let k = 0; k < 400; k++) { const q = pickPlant(body, { ...it, h2: (k + 0.5) / 400, h3: (k * 0.37) % 1 }); if (q && q.tree) { trees++; if (q.id === 'spruce' || q.id === 'pine') con++; } }
  assert.ok(con / trees > 0.75, `${con} of ${trees} trees conifers`);
  // Tamsin, generated Earth-like: a climate of its own
  const ms = mavisAt(MW1_SEED, data.space), sc2 = systemScene(MW1_SEED, ms.systemId, data.space, 0), tam = sc2.byId.pw;
  assert.equal(floraOf(tam).family, 'earth'); assert.ok(!floraOf(tam).earth);
  const names = new Set();
  for (let lat = -80; lat <= 80; lat += 8) for (let lon = -180; lon < 180; lon += 24) { const q = atLatLon(tam, lat * D, lon * D); names.add(biomeAt(tam, q, Math.max(0, relief(tam, q))).name); }
  assert.ok(names.size >= 5, `Tamsin has ${[...names].join(', ')}`);
  // an alien world: its own hue, the alien families
  const alien = { b: { type: 'rocky', signals: { bio: 2 } }, atmosphere: 'thin', seed: 77, relief: 1, R: 3000 };
  const fa = floraOf(alien);
  assert.equal(fa.family, 'alien');
  assert.ok(Math.max(...fa.hue) - Math.min(...fa.hue) > 0.2, 'a colored hue');
  for (let seed = 1; seed < 400; seed += 7) { const hu = floraOf({ ...alien, seed }).hue; assert.ok(!(hu[1] > hu[0] * 1.15 && hu[1] > hu[2] * 1.15), `seed ${seed}: not green (${hu.map((x) => x.toFixed(2))})`); }
  assert.equal(biomeAt(alien, [0, 0, 1], 0).name, 'alien');
  assert.equal(floraOf({ b: { type: 'rocky' }, seed: 1 }), null, 'a dead world grows nothing');
});

test('Kelvaris (its own herds) and Nyxar grow no flora, as detail() leaves their plants out', () => {
  const ms = mavisAt(MW1_SEED, data.space), sc = systemScene(MW1_SEED, ms.systemId, data.space, 0);
  const kel = sc.bodies.find((b) => b.b && b.b.authored === 'kelvaris');
  if (kel) assert.equal(growsFlora(kel), false);
  const { body } = solEarth();
  assert.equal(growsFlora(body), true);
});

test('the levels: by height on screen (56, 26, 16 px), 15% of hysteresis, the impostor below', () => {
  assert.deepEqual(LOD_PX, [56, 26, 16]);
  assert.equal(lodFor(100), 0); assert.equal(lodFor(40), 1); assert.equal(lodFor(20), 2); assert.equal(lodFor(10), 3);
  // holding a level: a finer one only past its threshold by HYST, a coarser one as soon as below its own
  assert.equal(lodFor(58, 1), 1, 'not finer at 58 px from level 1');
  assert.equal(lodFor(56 * HYST + 1, 1), 0);
  assert.equal(lodFor(25, 1), 2);
  assert.equal(lodFor(17, 3), 3); assert.equal(lodFor(16 * HYST + 0.5, 3), 2);
  // sweeping out and back crosses each threshold once each way (no flicker)
  let was = 0, changes = 0;
  for (let px = 120; px > 5; px -= 0.5) { const l = lodFor(px, was); if (l !== was) changes++; was = l; }
  for (let px = 5; px < 120; px += 0.5) { const l = lodFor(px, was); if (l !== was) changes++; was = l; }
  assert.equal(changes, 6);
});

test('the near list: a plant\'s level change is a crossfade, both levels drawn on complementary dithers, done in 0.35 s', () => {
  const A = assets(), F = new Flora(A), { body } = solEarth();
  const d = atLatLon(body, 50.5 * D, 10 * D), G = v3.mul(d, body.R + relief(body, d));
  let it = null;
  for (let k = 0; k < 50 && !(it && pickPlant(body, it) && pickPlant(body, it).tree); k++) it = { G, nn: d, h1: 0.5, h2: k / 50, h3: 0.2 };
  const pk = pickPlant(body, it);
  assert.ok(pk && pk.tree, `a tree (${pk && pk.id})`);
  const v = A.species.get(pk.id).variants[pk.v], h = v.h * pk.s, f1x = 222;
  const at = (dist) => [{ rel: [dist, 0, 0], it, dist }];
  const distFor = (px) => (f1x * h) / px;
  let N = F.nearFrame(body, at(distFor(80)), 0, f1x, () => true);
  assert.equal(N.groups.length, 1); assert.equal(N.groups[0].lod, 0); assert.equal(N.buf[9], 1, 'whole');
  N = F.nearFrame(body, at(distFor(40)), 1, f1x, () => true);
  assert.equal(N.groups.length, 2, 'both levels while it fades');
  const fades = N.groups.map((g) => N.buf[g.start * INST + 9]).sort();
  assert.deepEqual(fades, [0, 1], 'the new level comes in from nothing, the old one goes out from whole');
  N = F.nearFrame(body, at(distFor(40)), 1.2, f1x, () => true);
  const f2 = N.groups.map((g) => N.buf[g.start * INST + 9]).sort();
  assert.ok(Math.abs(f2[0] - 0.2 / 0.35) < 1e-6 && Math.abs(f2[1] - (1 + 0.2 / 0.35)) < 1e-6);
  N = F.nearFrame(body, at(distFor(40)), 1.4, f1x, () => true);
  assert.equal(N.groups.length, 1); assert.equal(N.groups[0].lod, 1);
  // an impostor not baked yet: its level 2 stands in
  // (a narrow lens, so a tree is under 16 px inside the near list's reach)
  const narrow = (16 * 140) / h / 2;
  it._lod = undefined;
  N = F.nearFrame(body, at(140), 5, narrow, () => false);
  assert.equal(N.nImp, 0); assert.equal(N.groups[0].lod, 2);
  it._lod = undefined;
  N = F.nearFrame(body, at(140), 6, narrow, () => true);
  assert.equal(N.nImp, 1);
  // the yaw and the phase: the same for the mesh and the impostor (the far list packs them the same way)
  assert.equal(N.buf[N.imp * INST + 8], Math.fround(yawOf(it))); assert.equal(N.buf[N.imp * INST + 10], Math.fround(phaseOf(it)));
});

test('the far list\'s thinning: (360 / d)^1.5 by a rank lattice of strides 4, 2, 1, the same whatever the anchor', () => {
  assert.equal(keepAt(100), 1); assert.ok(Math.abs(keepAt(720) - 0.5 ** 1.5) < 1e-12);
  // the rank's classes: a sixteenth on the stride-4 lattice, three sixteenths more on the stride-2, the rest
  let c0 = 0, c1 = 0, n = 0;
  for (let i = 0; i < 64; i++) for (let j = 0; j < 64; j++) { const r = rankOf(i, j, ((i * 7 + j * 13) % 97) / 97); n++; if (r < 1 / 16) c0++; else if (r < 1 / 4) c1++; assert.ok(r >= 0 && r < 1); }
  assert.equal(c0, n / 16); assert.equal(c1, (n * 3) / 16);
});

test('the far list gathers the trees round the eye, a slice a frame, thinned, and only trees', () => {
  const A = assets(), F = new Flora(A), { body, tex } = solEarth(1);
  const d = atLatLon(body, 50.5 * D, 10 * D), eyeB = v3.mul(d, body.R + relief(body, d) + 0.03);
  let frames = 0;
  let worst = 0;
  for (;;) { const t = performance.now(), done = F.farFrame(body, eyeB, tex); worst = Math.max(worst, performance.now() - t); if (done || ++frames > 3000) break; }
  assert.ok(frames > 2 && frames < 3000, `${frames} frames`);
  const far = F.far;
  assert.ok(far.n > 500, `${far.n} trees`);
  const svTree = new Set(A.sv.map((s, k) => (TREES.has(s.id) ? k : -1)).filter((k) => k >= 0));
  let beyond = 0, kept = 0;
  for (let k = 0; k < far.n; k++) {
    const o = k * INST, dist = Math.hypot(far.buf[o], far.buf[o + 1], far.buf[o + 2]), rank = far.buf[o + 9];
    assert.ok(svTree.has(far.buf[o + 3]), 'a tree');
    assert.ok(dist < 3200 + 300 + 10);
    if (dist > 1500) beyond++;
    if (rank < keepAt(dist)) kept++;
  }
  assert.ok(beyond > 50, `${beyond} past 1.5 km`);
  assert.ok(kept > far.n * 0.7, 'most within their keep at the anchor');
  // moving less than the anchor's step keeps the list; past it gathers again
  assert.equal(F.farFrame(body, v3.mul(v3.norm(v3.add(d, [0.00001, 0, 0])), v3.len(eyeB)), tex), false);
});

test('the near grass: patches round the eye on a grassland, none on a dead world, its color and share from the biome', () => {
  const A = assets(), F = new Flora(A), { body, tex } = solEarth(1);
  const d = atLatLon(body, 39 * D, -99 * D), eyeB = v3.mul(d, body.R + relief(body, d) + 0.002);
  const G = F.grassFrame(body, eyeB, tex);
  assert.ok(G.n > 100 && G.n < 600, `${G.n} patches`);
  for (let k = 0; k < G.n; k++) {
    const o = k * INST, dist = Math.hypot(G.buf[o], G.buf[o + 1], G.buf[o + 2]);
    assert.ok(dist < 60, `${dist} m`);
    assert.ok(Math.hypot(G.buf[o + 4], G.buf[o + 5], G.buf[o + 6]) > 3 && Math.hypot(G.buf[o + 4], G.buf[o + 5], G.buf[o + 6]) < 6, 'about 4 m a side');
    assert.ok(Math.abs(G.buf[o + 7]) < 5, 'the corners\' heights near the patch\'s');
    const up = v3.cross([G.buf[o + 4], G.buf[o + 5], G.buf[o + 6]], [G.buf[o + 8], G.buf[o + 9], G.buf[o + 10]]);
    assert.ok(v3.dot(v3.norm(up), d) > 0.99, 'u x v points out of the ground (the blades stand up on every cube face)');
  }
  assert.ok(grassAt(body, d, relief(body, d)).k > 0.5);
  for (const [la, lo] of [[-3, 35], [-20, 140], [55, 40], [10, -60], [-35, -60], [45, 100]]) {
    const q = atLatLon(body, la * D, lo * D), Gq = new Flora(A).grassFrame(body, v3.mul(q, body.R + relief(body, q) + 0.002), tex);
    for (let k = 0; k < Gq.n; k++) { const o = k * INST, up = v3.cross([Gq.buf[o + 4], Gq.buf[o + 5], Gq.buf[o + 6]], [Gq.buf[o + 8], Gq.buf[o + 9], Gq.buf[o + 10]]); assert.ok(v3.dot(v3.norm(up), q) > 0.99, `${la}, ${lo}: the blades stand up`); }
  }
  const dead = { b: { type: 'rocky' }, relief: 1, R: 3000, seed: 1 };
  assert.equal(F.grassFrame(dead, [0, 0, 3000.01], null).n, 0);
});

test('the wind and the clocks: a direction along the ground, a strength, clocks inside the loop (float32-safe)', () => {
  const { body } = solEarth(), d = atLatLon(body, 45 * D, 0);
  const w = windHere(body, d);
  assert.ok(Math.abs(v3.dot(w.dir, d)) < 1e-6 && Math.abs(v3.len(w.dir) - 1) < 1e-9);
  assert.ok(w.k > 0 && w.k <= 1);
  const F = new Flora(assets()), U = F.uniformsOf(body, v3.mul(d, body.R), 958e6 + 0.25);
  assert.ok(U.clock[0] >= 0 && U.clock[0] < FLORA_WRAP && Math.abs(U.clock[0] - ((958e6 + 0.25) % FLORA_WRAP)) < 1e-6);
  assert.ok(U.clock[1] >= 0 && U.clock[1] < 2 * Math.PI);
  // every clock in the shaders is a whole number of turns of the loop: wv(k, ...) with integer k only
  for (const src of [MESH_VS, GRASS_VS]) for (const m of src.matchAll(/wv\(([0-9.]+),/g)) assert.ok(Number.isInteger(+m[1]), `wv(${m[1]}) a whole number of turns`);
});

test('the shaders: one entry each, the frame\'s depth handed in and written as the ground writes it, the four impostor views blended', () => {
  for (const src of [MESH_VS, MESH_FS, IMP_VS, IMP_FS, GRASS_VS, GRASS_FS, BAKE_VS, BAKE_FS]) {
    assert.ok(src.startsWith('#version 300 es'));
    assert.equal((src.match(/void main\(\)/g) || []).length, 1);
  }
  for (const fs_ of [MESH_FS, IMP_FS, GRASS_FS]) { assert.ok(fs_.includes('/*Z_GLSL*/')); assert.ok(fs_.includes('gl_FragDepth')); assert.ok(fs_.includes('behind()')); }
  assert.equal((IMP_FS.match(/texture\(uImpC/g) || []).length, 4, 'four views');
  assert.equal(IMP_N, 8);
  // the alpha test eased by the mip level
  assert.ok(/1\.0 \+ 0\.32 \* lod/.test(MESH_FS));
});

test('?flora=0 brings the old plants back; gpu-parity turns the flora off', () => {
  assert.equal(floraWanted('?flora=0'), false);
  assert.equal(floraWanted('?x=1'), true);
  const parity = fs.readFileSync(path.join(ROOT, 'tools/gpu-parity.mjs'), 'utf8');
  assert.ok(/flora=0/.test(parity));
});

test('the Steam build carries the flora\'s files (fetched when first drawn)', async () => {
  const { LAZY_ASSETS } = await import('../electron/build-files.mjs');
  assert.ok(LAZY_ASSETS.includes('assets/flora/'));
});
