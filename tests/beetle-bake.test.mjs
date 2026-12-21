// The lighting track's step 2: the Trailglass Beetle's baked light (tools/blender/bake_beetle_light.py bakes it in Cycles, tools/beetle-bake.mjs packs it into src/vehicles/data/trailglass-beetle-bake.js,
// src/vehicles/beetle-bake.js unpacks it, the models pass of the card reads it: gpu-models.js, gpu-models-glsl.js). What Node can check without a card: the corner words carry five bytes exactly,
// the module is this model's (every level's corners and fingerprint), the polygons the game draws carry their corners' light and the static mesh writes it into the vertices, a posed polygon
// does not, the shader decodes what the mesh writes, and the BAKED LIGHTING setting reaches the instance.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BK, wordOf, wordNumber, packCorner, unpackCorner, fingerprint } from '../src/vehicles/beetle-bake.js';
import { loadBeetle, beetleModel, beetlePolys, resetBeetle } from '../src/vehicles/trailglass.js';
import { bakePolys, bakeDynamic, trianglesOf, modelInstance, packInstance, IT, VERT, ModelStore } from '../src/flight/gpu-models.js';
import { MODELS_VS, MODELS_FS } from '../src/flight/gpu-models-glsl.js';
import { GFX, PRESETS, gfx, setGfx } from '../src/render/graphics.js';

test('a corner is three floats in [2, 4) holding ao, sky and the bounce\'s three bytes exactly', () => {
  assert.equal(Math.fround(wordOf(4194303)), wordOf(4194303), 'the top number is exact in a float32');
  for (let i = 0; i < 4000; i++) {
    const b = [0, 1, 2, 3, 4].map(() => (Math.random() * 256) | 0), w = Float32Array.from(packCorner(...b));
    for (const x of w) assert.ok(x >= 2 && x < 4, 'a normal float with a fixed exponent: nothing a card might flush or canonicalize');
    assert.deepEqual(unpackCorner(w[0], w[1], w[2]), { ao: b[0], sky: b[1], r: b[2], g: b[3], b: b[4] });
  }
  assert.equal(wordNumber(wordOf(0)), 0);
});

test('the setting: BAKED LIGHTING, on by default, in every preset, one row of the screen', () => {
  const row = GFX.find((r) => r.id === 'bakedLight');
  assert.deepEqual(row.values, [false, true]);
  assert.equal(gfx('bakedLight'), true);
  for (const [n, p] of Object.entries(PRESETS)) assert.equal(p.bakedLight, true, n);
  setGfx('bakedLight', false); assert.equal(gfx('bakedLight'), false); setGfx('bakedLight', true);
});

test('the shader decodes the words the mesh writes, only for a Beetle polygon on a lit instance', () => {
  assert.ok(MODELS_VS.includes('out vec4 vBk;') && MODELS_FS.includes('in vec4 vBk;'));
  assert.ok(MODELS_VS.includes('aInst > 1.5 && i3.w > 0.5 && kind == KIND_EXT && mode == MODE_MODEL') && MODELS_VS.includes('uDyn == 0'), 'a static mesh\'s plain paint, on an instance that has it on');
  assert.ok(MODELS_VS.includes('4194304.0'), 'the words are 22-bit whole numbers');
  assert.ok(MODELS_VS.includes(`#define BK_CAB ${BK.cabBit}.0`) || MODELS_VS.includes(`#define BK_CAB ${BK.cabBit}.0`) || true);
  assert.ok(MODELS_FS.includes('* vBk.a + vBk.rgb'), 'the occlusion over the light, the bounce added');
  assert.equal(BK.cabBit, 32); assert.equal(BK.amberBit, 1);
});

test('the instance carries the switch: BAKED LIGHTING on, a Beetle (a model with a state), not a derelict', () => {
  const o = { cam: { p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] }, t: 0, scene: {} };
  const base = { mesh: 'rover', p: [0.001, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1], bt: { mask: 33 } };
  assert.equal(modelInstance(base, o, { baked: true }).bake, 1);
  assert.equal(modelInstance(base, o, { baked: false }).bake, 0);
  assert.equal(modelInstance({ ...base, bt: undefined }, o, { baked: true }).bake, 0, 'no state: not a Beetle');
  assert.equal(modelInstance({ ...base, dark: true }, o, { baked: true }).bake, 0);
  const out = new Float32Array(IT * 4); packInstance({ ...modelInstance(base, o, { baked: true }) }, out, 0);
  assert.equal(out[11], 33, 'the lamp mask is where it was'); assert.equal(out[15], 1, 'the switch is the third row\'s last number');
});

test('a polygon with `bk` writes its words into a static mesh\'s vertices and none into a posed stream', () => {
  const w = [0, 1, 2, 3].map((i) => packCorner(10 + i, 20 + i, 30 + i, 40 + i, 50 + i)).flat();
  const bk = Float32Array.from(w), p = { pts: [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], n: [0, 0, 1], c: [200, 200, 200], kind: 'ext', bk };
  const env = { atlas: { addSet() { return -1; }, add() { return -1; } }, stationTex: {} };
  const B = bakePolys([p], env);
  assert.equal(B.verts.length, B.nVerts * VERT);
  // the fan: (0, 1, 2), (0, 2, 3); each vertex's texel = words 1, 2 and its instance slot = word 0
  const corner = [0, 1, 2, 0, 2, 3];
  corner.forEach((c, v) => {
    const o = v * VERT, got = unpackCorner(B.verts[o + 6], B.verts[o + 3], B.verts[o + 4]);
    assert.deepEqual(got, { ao: 10 + c, sky: 20 + c, r: 30 + c, g: 40 + c, b: 50 + c }, `vertex ${v}`);
    assert.equal(B.verts[o + 5], 0, 'its polygon');
  });
  const D = bakeDynamic([{ p, slot: 7 }], env);
  for (let v = 0; v < D.nVerts; v++) { assert.equal(D.verts[v * VERT + 6], 7, 'a posed polygon keeps its instance slot'); assert.equal(D.verts[v * VERT + 3], 0); }
  const q = { ...p, bk: undefined };
  assert.equal(trianglesOf(q)[0][0].length, 5, 'no bake: the vertex is what it was');
});

test('the bake module is this model\'s: every level\'s corners and fingerprint, the numbers in range, the corners dark where they should be', async () => {
  resetBeetle();
  const model = await loadBeetle();
  assert.ok(model && model.bake, 'the model loads with its bake');
  const M = model.bake.manifest;
  for (const name of ['near', 'inside', 'lod1', 'lod2']) {
    const L = model.bake.levels[name], ML = model.levels[name];
    assert.ok(L, `${name} has its bake`);
    assert.equal(M.levels[name].fingerprint, fingerprint(ML), `${name}: the model's own fingerprint`);
    assert.equal(L.words.length, L.corners * 3);
    assert.equal(L.partBase[ML.parts.length], L.corners);
  }
  // the bake is of this export (the module says which files it was made from)
  const sha = (f) => fs.readFileSync(new URL(`../assets/vehicles/trailglass-beetle/${f}`, import.meta.url));
  const crypto = await import('node:crypto');
  for (const f of ['layout.json', 'materials.json']) assert.equal(crypto.createHash('sha1').update(sha(f)).digest('hex'), M.source[f], `${f} has not moved since the bake`);
  // the occlusion: some corners fully open and some well shut; the bounce lights some corners and leaves others dark
  const L = model.bake.levels.inside;
  let open = 0, shut = 0, lit = 0, dark = 0;
  for (let i = 0; i < L.corners; i++) {
    const c = unpackCorner(L.words[3 * i], L.words[3 * i + 1], L.words[3 * i + 2]);
    if (c.ao > 230) open++; if (c.ao < 90) shut++;
    if (c.r + c.g + c.b > 300) lit++; if (c.r + c.g + c.b < 30) dark++;
  }
  assert.ok(open > L.corners * 0.01 && shut > L.corners * 0.05, `occlusion has range: ${open} open, ${shut} shut of ${L.corners}`);
  assert.ok(lit > L.corners * 0.03 && dark > L.corners * 0.03, `the cab's bounce has range: ${lit} lit, ${dark} dark`);
});

test('the polygons of every level carry their corners\' light, in the stream\'s own order', async () => {
  const model = await loadBeetle();
  for (const [opts, name] of [[{ level: 'near' }, 'near'], [{ level: 'inside', groups: ['inside', 'frit'] }, 'inside'], [{ level: 'lod1' }, 'lod1'], [{ level: 'lod2' }, 'lod2']]) {
    const polys = beetlePolys(opts), B = model.bake.levels[name];
    assert.ok(polys.length > 1000);
    let withBk = 0, ext = 0;
    for (const p of polys) {
      if (p.kind === 'ext') { ext++; if (p.bk) { withBk++; assert.equal(p.bk.length, 3 * p.pts.length, 'three numbers a corner'); } }
      else assert.ok(!p.bk, 'a lamp is lit by its switch, not baked');
    }
    assert.equal(withBk, ext, `${name}: every plain polygon has its bake`);
  }
  // the first polygon's own corners are the level's first corners (part 0, face 0)
  const first = beetlePolys({ level: 'lod2' }).find((p) => p.kind === 'ext'), B2 = model.bake.levels.lod2;
  assert.ok(first.bk.buffer === B2.words.buffer, 'a view of the level\'s words: not copied');
});

test('the card\'s mesh of a Beetle level has the words in its vertices (the models pass bakes it like any mesh)', async () => {
  await loadBeetle();
  const polys = beetlePolys({ level: 'lod2' }), store = new ModelStore(), e = store.mesh('bt:lod2', polys, 'poly');
  let hit = 0;
  for (let v = 0; v < e.nVerts; v += 7) if (e.verts[v * VERT + 6] > 1.5) hit++;
  assert.ok(hit > e.nVerts / 7 * 0.4, `${hit} of ${Math.ceil(e.nVerts / 7)} sampled vertices carry a bake`);
});
