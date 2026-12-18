// The card poses the fauna (src/flight/gpu-skin.js, the vertex shader's F_SKIN in gpu-models-glsl.js): a level's rest mesh up once, a block of about a kilobyte a creature a
// frame (the bones' matrices, the morph weights, the glow's brightness), the creatures of a level one instanced draw. The shader's math is run here in float32 from the very
// tables the card gets (a JavaScript copy of skinCorner, line for line) and compared with the processor's pose (knockbell-pose.js pose(), float64) and Newell's normals.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data } from './helpers.mjs';
import { rigOf, pose, restState, normalOf, skinRigOf, skinFill, BONE_COUNT, CHANNELS } from '../src/fauna/knockbell-pose.js';
import { knockbellState } from '../src/fauna/knockbell-motion.js';
import { faunaMesh } from '../src/flight/fauna.js';
import { ModelStore, planScene, bakeDynamic, FLAG, ROW, VERT, SKIN_BLOCK, recordAt } from '../src/flight/gpu-models.js';
import { gpuSkinEntry, skinEntry, packSkin, skinAt, skinFloats, skinBytes, SKIN, KNOCKBELL_KIND } from '../src/flight/gpu-skin.js';
import { MODELS_VS, HEAD } from '../src/flight/gpu-models-glsl.js';
import { v3 } from '../src/flight/world3d.js';
import { modelShots } from '../dev/gpu-models-shots.js';
import { SpaceRenderer } from '../src/flight/render.js';

const f32 = Math.fround;
/** The shader's skinCorner(c, s), in float32, from the corner table and one creature's block. */
function skinCorner(E, block, c) {
  const per = ROW / 4, T = E.skin.corners, base = Math.floor(c / per) * ROW * 4 + (c % per) * 16, B = (k) => block[k];
  let p = [T[base], T[base + 1], T[base + 2]];
  for (let s = 0; s < 3; s++) {
    const o = base + 4 + s * 4, ch = T[o + 3];
    if (ch > 0.5) { const w = B(SKIN_BLOCK.chanAt * 4 + Math.round(ch) - 1); p = p.map((v, i) => f32(v + f32(w * T[o + i]))); }
  }
  const b = Math.round(T[base + 3]) * 12, m = (k) => block[b + k];
  return [0, 1, 2].map((r) => f32(f32(f32(m(r * 3) * p[0]) + f32(m(r * 3 + 1) * p[1])) + f32(m(r * 3 + 2) * p[2])) + m(9 + r)).map(f32);
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
/** The shader's face normal from the record's corners. */
function shaderNormal(E, block, rec) {
  const P = (i) => skinCorner(E, block, i), a = P(rec[0]), b = P(rec[1]), c = P(rec[2]);
  const n = rec[3] > -0.5 ? cross(sub(c, a), sub(P(rec[3]), b)) : cross(sub(b, a), sub(c, a)), l = Math.hypot(...n);
  return l > 1e-12 ? n.map((v) => v / l) : null;
}
const states = () => [restState(1), restState(0), restState(0.5), ...[3, 11, 29].flatMap((seed) => [0.4, 6.3, 12.9, 19.1, 24.6].map((t) => knockbellState(seed, t + seed)))];

test('the shader\'s pose math, run on the card\'s tables, is the processor\'s pose: every corner of both levels within 1e-4 m, over open, shut, mid-snap and waving', () => {
  const store = new ModelStore();
  for (const lod of [0, 1]) {
    const E = gpuSkinEntry(store, lod), rig = rigOf(lod), block = new Float32Array(SKIN_BLOCK.texels * 4);
    let worst = 0, n = 0;
    for (const st of states()) {
      packSkin(E, st, block, 0);
      const P = pose(rig, st);
      for (let c = 0; c < rig.nC; c += 7) {
        const q = skinCorner(E, block, c);
        worst = Math.max(worst, Math.hypot(q[0] - P[c * 3], q[1] - P[c * 3 + 1], q[2] - P[c * 3 + 2])); n++;
      }
    }
    assert.ok(n > 1000 && worst < 1e-4, `level ${lod}: worst ${worst} m over ${n} corners`);
  }
});

test('the shader\'s normals (a face\'s three or four corners) are Newell\'s of the whole polygon, for every face, posed', () => {
  const store = new ModelStore();
  for (const lod of [0, 1]) {
    const E = gpuSkinEntry(store, lod), rig = rigOf(lod), block = new Float32Array(SKIN_BLOCK.texels * 4);
    for (const st of [restState(1), knockbellState(11, 38.8), knockbellState(5, 20)]) {
      packSkin(E, st, block, 0);
      const P = pose(rig, st);
      let bad = 0, checked = 0;
      rig.faces.forEach((f, j) => {
        const ro = recordAt(j), rec = [E.table[ro + 36], E.table[ro + 37], E.table[ro + 38], E.table[ro + 39]], want = normalOf(P, f.corners);
        if (!want) return;
        const got = shaderNormal(E, block, rec);
        checked++;
        if (!got || got[0] * want[0] + got[1] * want[1] + got[2] * want[2] < 0.9995) bad++;
      });
      assert.ok(checked > 2000 && bad <= checked * 0.002, `level ${lod}: ${bad} of ${checked} faces off`);
    }
  }
});

test('the rest mesh is uploaded once and patched for the shader: corner numbers in the vertices, the skin flag, the glow mark, the corner table four texels a corner', () => {
  const store = new ModelStore(), E = gpuSkinEntry(store, 0);
  assert.equal(gpuSkinEntry(store, 0), E, 'baked once');
  assert.equal(store.bakes, 1);
  const rig = skinRigOf(0);
  assert.equal(E.skin.nCorners, rig.nC);
  assert.equal(E.tris, 12490);
  let glows = 0;
  for (let j = 0; j < E.nPolys; j++) {
    const ro = recordAt(j);
    assert.ok((E.table[ro + 27] & FLAG.SKIN) !== 0 && (E.table[ro + 27] & FLAG.CULL) === ((E.polys[j].noCull ? 0 : FLAG.CULL)), 'flags');
    if (E.table[ro + 40] > 0.5) { glows++; assert.ok(E.polys[j].glow); }
  }
  assert.ok(glows > 20);
  // every vertex's x is a corner of its own polygon
  let k = 0;
  rig.faces.forEach((f) => { for (let t = 1; t + 1 < f.corners.length; t++) for (const c of [f.corners[0], f.corners[t], f.corners[t + 1]]) { assert.equal(E.verts[k * VERT], c); k++; } });
  assert.equal(k, E.nVerts);
  assert.equal(E.skin.corners.length, Math.ceil(rig.nC / (ROW / 4)) * ROW * 4);
  // the legacy entry is a different, untouched mesh (its records have no skin flag)
  const L = skinEntry(store, 0);
  assert.notEqual(L, E); assert.equal(L.table[27] & FLAG.SKIN, 0);
});

// ── the plan: instancing and the block's packing ──
const SHOT = (await modelShots(data)).find((s) => s.name === 'stationApproach');
function planBells(bells, store = new ModelStore()) {
  const r = new SpaceRenderer(); r.use(1);
  const o = SHOT.opts(SHOT.t), cam = o.cam;
  const models = bells.map(([f, rr, u, kb], i) => ({ id: `fauna:${i}`, mesh: 'fauna', sp: 'knockbell', p: v3.add(cam.p, v3.mul(v3.add(v3.add(v3.mul(cam.f, f), v3.mul(cam.r, rr)), v3.mul(cam.u, u)), 0.001)), f: cam.r, r: v3.mul(cam.f, -1), u: cam.u, frame: 0, kb, amb: 0.35 }));
  const plan = planScene(store, { ...o, models, rocks: [], scene: { ...o.scene, stations: [], station: null } }, { view: { W: r.R.w, H: r.R.h, FOCAL: r.R.focal }, AF: null, stations: [], models, M: { faunaMesh }, rockShapes: SpaceRenderer.shapes(), fauna: true });
  return { plan, store };
}
const FIVE = () => [[8, 0, 0], [12, 3, 0], [16, -3, 1], [20, 5, 2], [24, -5, 1]].map((at, i) => [...at, knockbellState(i + 3, 20 + i)]);

test('five Knockbells are two instanced draws (the two nearest full, the rest light), their blocks one table indexed from the first skinned slot, nothing in the dynamic stream', () => {
  assert.equal(SKIN.gpu, true, 'the card poses by default');
  const { plan, store } = planBells(FIVE());
  assert.ok(plan);
  assert.equal(plan.dyn.length, 0, 'no polygon streamed');
  assert.equal(plan.cpu.length, 0); assert.equal(plan.on.length, 5);
  assert.deepEqual(plan.draws.map((d) => [d.entry.id, d.first, d.count, d.skin]), [['knockbell:gpu:0', 0, 2, true], ['knockbell:gpu:1', 2, 3, true]]);
  assert.equal(plan.skin.first, 0); assert.equal(plan.skin.n, 5);
  assert.equal(store.meshes.size, 2, 'two rest meshes');
  // each creature's block is its own pose: the glow's brightness, the bones' matrices and the channels' weights where packSkin puts them
  const sts = FIVE().map((b) => b[3]);
  sts.forEach((st, i) => {
    const at = skinAt(i), d = plan.skin.data;
    assert.equal(d[at + SKIN_BLOCK.glowAt * 4], f32(Math.max(0, st.glowK)));
    for (let k = 0; k < 6; k++) { assert.equal(d[at + SKIN_BLOCK.chanAt * 4 + k], f32(st.shut[k])); }
    assert.ok(Number.isFinite(d[at + 9]) && Number.isFinite(d[at + 11]), 'a matrix\'s offset');
  });
  // a second plan reuses the arrays
  const again = planBells(FIVE(), store).plan;
  assert.equal(again.skin.data.buffer, plan.skin.data.buffer, 'the table is kept between frames');
  // (blocks of a kilobyte, sixteen to a row of the table)
  assert.equal(skinAt(0), 0); assert.equal(skinAt(Math.floor(ROW / SKIN_BLOCK.texels)), ROW * 4);
});

test('the creature\'s pose is the bones\' matrices, 18 morph weights and the glow: its block is a kilobyte, a few hundred floats written, against a megabyte streamed', () => {
  assert.equal(SKIN_BLOCK.texels * 16, 1024); assert.equal(skinBytes(), 1024);
  assert.equal(BONE_COUNT * 3 <= SKIN_BLOCK.boneTexels, true); assert.equal(CHANNELS, 18);
  assert.equal(KNOCKBELL_KIND.boneCount * 12 + KNOCKBELL_KIND.channels + 1, 199, 'the floats of a pose: 15 matrices of 12, 18 weights, the glow');
  const store = new ModelStore(), e0 = gpuSkinEntry(store, 0), e1 = gpuSkinEntry(store, 1), c0 = skinEntry(store, 0), c1 = skinEntry(store, 1);
  const sts = Array.from({ length: 5 }, (_, i) => knockbellState(i + 3, 20 + i));
  const data = new Float32Array(skinFloats(5));
  const n = 400;
  let t0 = performance.now();
  for (let r = 0; r < n; r++) sts.forEach((st, i) => packSkin(i < 2 ? e0 : e1, st, data, skinAt(i)));
  const gpuMs = (performance.now() - t0) / n;
  const stream = (l) => l.map((x, i) => ({ skin: { entry: x, state: sts[i] }, slot: i }));
  for (let i = 0; i < 10; i++) bakeDynamic(stream([c0, c0, c1, c1, c1]), store.env);
  t0 = performance.now();
  for (let r = 0; r < 60; r++) bakeDynamic(stream([c0, c0, c1, c1, c1]), store.env);
  const cpuMs = (performance.now() - t0) / 60, B = bakeDynamic(stream([c0, c0, c1, c1, c1]), store.env);
  const oldBytes = B.verts.byteLength + B.table.byteLength, newBytes = 5 * skinBytes();
  console.log(`# five Knockbells: the processor's stream ${cpuMs.toFixed(2)} ms and ${(oldBytes / 1024).toFixed(0)} KB a frame; the card's skin ${gpuMs.toFixed(3)} ms and ${(newBytes / 1024).toFixed(1)} KB (${(gpuMs / 5 * 1000).toFixed(1)} us a creature)`);
  assert.ok(newBytes <= 5 * 1024 && newBytes * 500 < oldBytes, 'about five kilobytes, thousands of times less');
  assert.ok(gpuMs / 5 < 0.1, `${(gpuMs / 5).toFixed(3)} ms a creature`); // (target under 0.1 ms; about 0.01 here)
  assert.ok(gpuMs * 20 < cpuMs);
});

test('the program carries the skin: the flag, the samplers, the block\'s layout from the same numbers, a face normal from the posed corners and the glow in the color', () => {
  assert.match(HEAD, new RegExp(`#define F_SKIN ${FLAG.SKIN}\\b`));
  assert.match(HEAD, new RegExp(`#define SKT ${SKIN_BLOCK.texels}\\b`));
  assert.match(HEAD, new RegExp(`#define SK_CHAN ${SKIN_BLOCK.chanAt}\\b`));
  for (const s of ['uniform sampler2D uCorner;', 'uniform sampler2D uSkin;', 'uniform int uSkin0;', 'vec3 skinCorner(int c, int s)', 'has(fl, F_SKIN)']) assert.ok(MODELS_VS.includes(s), s);
  assert.ok(FLAG.SKIN > FLAG.TWO && Number.isInteger(Math.log2(FLAG.SKIN)));
});

test('general: another creature is a kind (bones, channels, a rig); too many bones are refused', () => {
  const store = new ModelStore();
  assert.throws(() => gpuSkinEntry(store, 0, { ...KNOCKBELL_KIND, id: 'toobig', boneCount: SKIN_BLOCK.maxBones + 1 }), /more bones/);
  // a kind that has fewer bones and channels than the block fits it: its fill writes what it has
  const small = { ...KNOCKBELL_KIND, id: 'small', fill: (st, bones, chan) => { bones.fill(0); bones[0] = bones[4] = bones[8] = 1; chan.fill(0.5); return 2; } };
  const E = gpuSkinEntry(store, 1, small), block = new Float32Array(SKIN_BLOCK.texels * 4);
  packSkin(E, restState(1), block, 0);
  assert.equal(block[SKIN_BLOCK.glowAt * 4], 2); assert.equal(block[SKIN_BLOCK.chanAt * 4], 0.5);
});

test('the README says how it works and the switch back to the processor', () => {
  const md = fs.readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.match(md, /\?skin=cpu/); assert.match(md, /gpu-skin\.js/);
  assert.match(fs.readFileSync(new URL('../src/flight/gpu-skin.js', import.meta.url), 'utf8'), /\?skin=cpu/);
});
