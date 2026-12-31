// The ring rocks on the card and the rings' card look (docs/ring-rocks/README.md): gpu-ring-rocks.js (what is sent), gpu-ring-rocks-glsl.js (the programs),
// gpu-rings-draw.js cardPlan (the sheet's made structure, sparkle and haze), the warm list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TABLE_W, TABLE_HEAD, INST_TEX, INST_PER, INST_ROWS, INST_MAX, INST_W, packTable, packRow, packRows, runOff, runVerts, MAT_VEC4, frameNumbers, HAZE_K } from '../src/flight/gpu-ring-rocks.js';
import { RR_VS, RR_FS } from '../src/flight/gpu-ring-rocks-glsl.js';
import { ringRockPool, SHAPES, VERTS, LOD_N, LOD_OFF, lodTris } from '../src/flight/ring-rock-shapes.js';
import { MATERIALS } from '../src/flight/ring-matter.js';
import { HEAD, RING_VEC4, RING_FLOATS, packRing } from '../src/flight/gpu-rings.js';
import { RING_FS } from '../src/flight/gpu-rings-glsl.js';
import { cardPlan, RING_LOOK } from '../src/flight/gpu-rings-draw.js';
import { WARM_LIST } from '../src/render/warm-list.js';

test('the table: a row a shape, its vertices two to a texel (radius, cavity), then its LODs\' err and kind', () => {
  const pool = ringRockPool(0), T = packTable(pool);
  assert.equal(T.length, SHAPES * TABLE_W * 4);
  assert.equal(TABLE_HEAD, Math.ceil(VERTS / 2));
  for (const row of [0, 31, 63]) {
    const S = pool.shapes[row], o = row * TABLE_W * 4;
    for (const k of [0, 1, 500, VERTS - 1]) { assert.equal(T[o + k * 2], Math.fround(S.radii[k])); assert.equal(T[o + k * 2 + 1], Math.fround(S.cav[k])); }
    const h = o + TABLE_HEAD * 4;
    assert.deepEqual([...T.slice(h, h + 4)], [S.err[1], S.err[2], S.err[3], S.kindId].map(Math.fround));
  }
  assert.ok(TABLE_W <= 4096, 'a row fits any WebGL2 texture');
  assert.deepEqual(LOD_N.map((_, l) => runOff(l)), LOD_OFF);
  assert.deepEqual(LOD_N.map((_, l) => runVerts(l)), LOD_N.map((N) => lodTris(N) * 3));
});

test('an instance: four texels (place, shape; spin axis and angle; reach, screen door, material, height; albedo, frost), 256 to a row', () => {
  const out = new Float32Array(INST_W * INST_ROWS * 4);
  const row = { rel: [1.5, -2, 300], shape: 41, axis: [0, 0.6, 0.8], ang: 7, D: 12, fade: -0.25, mat: 3, z: 0.4, c: [0.2, 0.3, 0.4], frost: 0.5 };
  packRow(row, out, 300);
  const o = 300 * INST_TEX * 4;
  assert.deepEqual([...out.slice(o, o + 16)], [1.5, -2, 300, 41, 0, 0.6, 0.8, 7 % (Math.PI * 2), 6, -0.25, 3, 0.4, 0.2, 0.3, 0.4, 0.5].map(Math.fround));
  assert.equal(INST_MAX, INST_PER * INST_ROWS);
  assert.equal(packRows({ rows: new Array(INST_MAX + 10).fill(row) }, out), INST_MAX, 'no more than the texture holds');
  // the shader reads the same layout
  assert.ok(RR_VS.includes(`const int INST_TEX = ${INST_TEX};`) && RR_VS.includes(`const int INST_PER = ${INST_PER};`) && RR_VS.includes(`const int TABLE_HEAD = ${TABLE_HEAD};`));
  assert.ok(RR_VS.includes('texelFetch(uInst, ivec2((k % INST_PER) * INST_TEX + t, k / INST_PER), 0)'));
  assert.ok(RR_VS.includes('vec4 tx = texelFetch(uTable, ivec2(o >> 1, row), 0);') && RR_VS.includes('vec2 rc = (o & 1) == 1 ? tx.zw : tx.xy;'));
});

test('the programs: the lattice as ring-rock-shapes.js has it, the frame\'s depth rule, a screen door, no picture size, the materials\' numbers', () => {
  // ring-rock-shapes.js lodTri's split, in the shader
  assert.ok(RR_VS.includes('int kb = (rr & 1) == 1 ? a + M + 1 : a + 1, kc = (rr & 1) == 1 ? a + M : a + M + 1;'));
  assert.ok(RR_VS.includes('normalize(n + s * tan(u * QPI) + t * tan(v * QPI))'), 'cubesphere.js faceDir\'s warp');
  // depth: tested against the frame's, written as the other passes write it
  assert.ok(RR_FS.includes('if (iz <= zDecode(texelFetch(uBaseZ, P, 0))) discard;') && RR_FS.includes('oZ = zEncode(iz);') && RR_FS.includes('gl_FragDepth = iz / (1.0 + iz);'));
  assert.ok(RR_FS.includes('if (fade > 0.0 ? b >= fade : b < -fade) discard;'), 'the crossfade\'s screen door, as the rock pool\'s');
  for (const src of [RR_VS, RR_FS]) assert.ok(!/\b(320|180)\b/.test(src.replace(/\/\/.*$/gm, '')), 'no picture size');
  assert.ok(RR_FS.includes(`uniform vec4 uMat[${MATERIALS.length}];`));
  assert.deepEqual(MAT_VEC4, MATERIALS.map((m) => [m.spec, m.sparkle, m.B0, m.metal]));
  // the light: the world's shadow, the light filtering through the layer, the opposition surge, ice's sparkle, the layer's haze
  for (const text of ['uPlanet.w > 0.0 && along < 0.0', 'exp(-uRing.y * deep / max(abs(Lz), 0.08))', 'exp(-tan(min(alpha, 1.5) * 0.5) / 0.06)', 'reflect(-L, nc)', 'slabPath(uRing.z, hf, H2, len)']) assert.ok(RR_FS.includes(text), text);
});

test('the frame\'s numbers: the star\'s direction, the world from the eye, the layer', () => {
  const N = frameNumbers({ eye: [1000, 0, 0], L: [-2, 0, 0], planet: { c: [1500, 0, 0], R: 60 }, sunTan: 0.001, axis: [0, 0, 3], thick: 0.08, tau: 0.5, hz: 0.01, haze: [100, 90, 80], dust: 0.2, shine: 0.4, t: 3 });
  assert.deepEqual(N.uL, [-1, 0, 0]);
  assert.deepEqual(N.uPlanet, [500, 0, 0, 60]);
  assert.deepEqual(N.uRingAx, [0, 0, 1]);
  assert.deepEqual(N.uRing, [0.08, 0.5, 0.01, HAZE_K]);
  assert.equal(N.uShine[3], 0.4);
  const cl = frameNumbers({ eye: [0, 0, 0], L: [1, 0, 0], planet: null, axis: [0, 0, 1], thick: 7, tau: 0.02 });
  assert.equal(cl.uPlanet[3], 0, 'a belt\'s cluster: no world');
  assert.equal(cl.uShine[3], 0);
});

test('the sheet on the card: a generated ring drawn with its made structure, the block\'s extra slot; the processor\'s pack unchanged', () => {
  assert.equal(RING_VEC4, 9);
  assert.equal(HEAD.EXTRA, 8);
  assert.ok(RING_FS.includes(`H_EXTRA = ${HEAD.EXTRA}`));
  const G = { inner: 1.35, outer: 2.3, flat: 0.2, tilt: 0.1, tint: [200, 190, 175] };
  const S = { ring: G, rad: 60000, ocf: -3, ocr: 0, ocu: 0, fA: 0, rA: 0, uA: 1, ocA: 0.5, Ld: [1, 0, 0], ringA: [0, 0, 1], sunTan: 0.0005, b: { b: { tempK: 80 } } };
  const view = { W: 320, H: 180, FOCAL: 250, cam: { f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] } };
  const plan = { S, box: [0, 0, 319, 179] }, base = packRing(plan, view, new Float64Array(RING_FLOATS));
  assert.deepEqual([...base.slice(HEAD.EXTRA * 4)], [0, 0, 0, 0], 'without the card\'s look: zeros (the tests\' and the processor\'s twins read nothing more)');
  assert.ok(RING_LOOK.made);
  const C = cardPlan(plan), U = packRing(C, view, new Float64Array(RING_FLOATS));
  assert.ok(C.S.ring.bands && C.S.ring.bands.length > 3 && !G.bands, 'the made table on the card, the record itself untouched');
  assert.equal(U[HEAD.EDGES * 4 + 2], C.S.ring.bands.length);
  assert.equal(U[HEAD.KIND * 4 + 1], 1, 'drawn as a banded ring');
  const ex = [...U.slice(HEAD.EXTRA * 4)];
  assert.ok(ex[0] >= 0.03 && ex[0] <= 1 && ex[1] > 0.5 && ex[2] === 0.5 && ex[3] === 1, `thickness, ice, the eye's height, on: ${ex}`);
  // the sheet shader's own: the sparkle and the haze only where the slot is on
  assert.ok(RING_FS.includes('if (ex.w > 0.5 && ex.y > 0.05 && ra > 0.0') && RING_FS.includes('if (ex.w > 0.5 && ex.x > 0.0 && abs(ex.z) < ex.x * 6.0'));
});

test('the warm list builds the program and the pool of shapes behind the loading screen, only on the card', () => {
  const it = WARM_LIST.find((x) => x.id === 'ring-rocks');
  assert.ok(it && it.card === 'worlds' && typeof it.more === 'function');
  assert.equal(it.wanted({ renderer: { path: 'software' } }), false);
  assert.equal(it.wanted({ renderer: { path: 'gpu' } }), true);
  // the pass is the card's alone: the processor's renderer has the stubs, render-post.js the pass
  const R = readFileSync(new URL('../src/flight/render.js', import.meta.url), 'utf8'), P = readFileSync(new URL('../src/flight/render-post.js', import.meta.url), 'utf8');
  assert.ok(R.includes('ringRocksPlan() { return null; }') && R.includes('ringRocksOnCard() { return false; }'));
  assert.ok(P.includes('planScene(store, this.ringField ? { ...o, rocks: null } : o'), 'the models\' pass leaves the ring\'s rocks to the field');
  assert.ok(R.includes('if (!(this.ringField && this.ringField.drawn)) this.rocks(o);'), 'the processor\'s rocks where the card did not draw them');
});
