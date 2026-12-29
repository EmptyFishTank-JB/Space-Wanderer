// The .glb reader (src/models/glb/gltf.js) and its bake (bake.js): the container, accessors of every kind (quantized, strided, sparse), meshopt-compressed
// views (the vendored decoder), strips and fans, instancing (EXT_mesh_gpu_instancing and a mesh used by many nodes), materials, and the refusals (Draco,
// an unknown required extension, an external buffer) with a message that says what to do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readGlb, parseGltf, parseGlb, GltfData, GlbError, toSrgb8, toLinear } from '../src/models/glb/gltf.js';
import { bakeAsset, gameMaterial, splitSoup } from '../src/models/glb/bake.js';
import { meshoptDecoder } from '../src/models/glb/asset.js';
import { GlbWriter, make, boxPrim, facesOf, lin, placed, yawR } from './glb-fixtures.mjs';

const glbFromJson = (json, bin = new Uint8Array(0)) => {
  const jb = new TextEncoder().encode(JSON.stringify(json)), jl = (jb.length + 3) & ~3, bl = (bin.length + 3) & ~3;
  const out = new Uint8Array(20 + jl + (bl ? 8 + bl : 0)), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true); dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true);
  out.set(jb, 20); out.fill(32, 20 + jb.length, 20 + jl);
  if (bl) { dv.setUint32(20 + jl, bl, true); dv.setUint32(24 + jl, 0x004e4942, true); out.set(bin, 28 + jl); }
  return out;
};

test('the container: header, chunks, and the errors for what is not a .glb', () => {
  assert.throws(() => readGlb(new Uint8Array(8)), GlbError);
  assert.throws(() => readGlb(new Uint8Array(24)), /no glTF magic/);
  const g = glbFromJson({ asset: { version: '2.0' } });
  const { json, bin } = readGlb(g);
  assert.equal(json.asset.version, '2.0');
  assert.equal(bin, null);
  const v1 = g.slice(); new DataView(v1.buffer).setUint32(4, 1, true);
  assert.throws(() => readGlb(v1), /only glTF 2.0/);
});

test('a box written plain, quantized and meshopt-compressed reads back the same triangles', async () => {
  const runs = [];
  for (const [quant, meshopt] of [[false, false], [true, false], [false, true], [true, true]]) {
    const r = await make((w) => { const m = w.material({ name: 'Steel', base: [0.5, 0.5, 0.5, 1] }); return [w.node({ name: 'hull', mesh: w.mesh('box', [{ ...boxPrim([10, 2, 3], [2, 1, 0.5], 'y', 2), mat: m }], quant) })]; }, { meshopt });
    assert.equal(r.asset.stats.fileTris, 48);
    assert.equal(r.asset.chunks.length, 1);
    if (meshopt) assert.ok(r.asset.stats.meshoptViews > 0, 'the views went through the decoder');
    runs.push(facesOf(r.asset.chunks[0]).map((f) => f.m.map((v) => +v.toFixed(3)).join(',')).sort());
  }
  for (const r of runs.slice(1)) assert.deepEqual(r, runs[0]); // (quantized to 16 bits over a 4 m box: well under a millimeter)
});

test('accessors: normalized bytes and shorts, a byte stride, a sparse accessor', () => {
  // two accessors in one strided view: SHORT normalized xyz (6 bytes) padded to 8, and a sparse FLOAT accessor over zeros
  const bin = new Uint8Array(64), dv = new DataView(bin.buffer);
  [[32767, 0, -32767], [16384, -16384, 0]].forEach((p, i) => p.forEach((v, k) => dv.setInt16(i * 8 + k * 2, v, true)));
  dv.setUint16(16, 1, true); dv.setFloat32(20, 2.5, true); dv.setFloat32(24, -1, true); dv.setFloat32(28, 7, true);
  dv.setUint8(32, 255); dv.setUint8(33, 0);
  const json = {
    asset: { version: '2.0' }, buffers: [{ byteLength: 64 }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 16, byteStride: 8 }, { buffer: 0, byteOffset: 16, byteLength: 2 }, { buffer: 0, byteOffset: 20, byteLength: 12 }, { buffer: 0, byteOffset: 32, byteLength: 2 }],
    accessors: [
      { bufferView: 0, componentType: 5122, normalized: true, count: 2, type: 'VEC3' },
      { componentType: 5126, count: 3, type: 'VEC3', sparse: { count: 1, indices: { bufferView: 1, componentType: 5123 }, values: { bufferView: 2 } } },
      { bufferView: 3, componentType: 5121, normalized: true, count: 2, type: 'SCALAR' },
    ],
  };
  const D = new GltfData(json, bin);
  assert.deepEqual([...D.accessor(0).a].map((v) => +v.toFixed(4)), [1, 0, -1, 0.5, -0.5, 0]);
  assert.deepEqual([...D.accessor(1).a], [0, 0, 0, 2.5, -1, 7, 0, 0, 0]);
  assert.deepEqual([...D.accessor(2).a], [1, 0]);
});

test('triangle strips and fans become triangles; points and lines are skipped and counted', () => {
  const bin = new Uint8Array(4 * 12 + 8), dv = new DataView(bin.buffer);
  [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0]].forEach((p, i) => p.forEach((v, k) => dv.setFloat32(i * 12 + k * 4, v, true)));
  [0, 1, 2, 3].forEach((v, i) => dv.setUint16(48 + i * 2, v, true));
  const prim = (mode) => ({ attributes: { POSITION: 0 }, indices: 1, mode });
  const json = { asset: { version: '2.0' }, buffers: [{ byteLength: bin.length }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 48 }, { buffer: 0, byteOffset: 48, byteLength: 8 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 4, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }, { bufferView: 1, componentType: 5123, count: 4, type: 'SCALAR' }],
    meshes: [{ primitives: [prim(5), prim(6), prim(1)] }], nodes: [{ mesh: 0 }], scenes: [{ nodes: [0] }] };
  const doc = parseGlb(glbFromJson(json, bin));
  assert.equal(doc.meshes[0].prims.length, 2);
  assert.deepEqual([...doc.meshes[0].prims[0].idx], [0, 1, 2, 2, 1, 3]); // (a strip: every other triangle turned so all face the same way)
  assert.deepEqual([...doc.meshes[0].prims[1].idx], [0, 1, 2, 0, 2, 3]);
  assert.equal(doc.stats.skipped, 1);
  assert.equal(doc.stats.tris, 4);
});

test('Draco, an unknown required extension and an external buffer are refused with what to do', () => {
  assert.throws(() => parseGltf({ asset: { version: '2.0' }, extensionsUsed: ['KHR_draco_mesh_compression'], extensionsRequired: ['KHR_draco_mesh_compression'] }, null), /Draco.*tools\/glb-pack\.mjs/s);
  assert.throws(() => parseGltf({ asset: { version: '2.0' }, extensionsRequired: ['EXT_made_up'] }, null), /requires EXT_made_up/);
  const json = { asset: { version: '2.0' }, buffers: [{ byteLength: 12, uri: 'mesh.bin' }], bufferViews: [{ buffer: 0, byteLength: 12 }], accessors: [{ bufferView: 0, componentType: 5126, count: 1, type: 'VEC3' }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }] };
  assert.throws(() => parseGltf(json, null), /external file.*one \.glb/s);
  // a data: URI buffer is read
  const f = new Float32Array([1, 2, 3]), uri = `data:application/octet-stream;base64,${Buffer.from(f.buffer).toString('base64')}`;
  const doc = parseGltf({ ...json, buffers: [{ byteLength: 12, uri }], nodes: [{ mesh: 0 }] }, null);
  assert.deepEqual([...doc.meshes[0].prims[0].pos], [1, 2, 3]);
});

test('instancing: EXT_mesh_gpu_instancing and a mesh used by many nodes are stored once, placed many times', async () => {
  const r = await make((w) => {
    const m = w.material({ name: 'crate', base: [0.4, 0.2, 0.1, 1] }), crate = w.mesh('kit_crate', [{ ...boxPrim([0, 0, 0.5], [0.5, 0.5, 0.5]), mat: m }]), lamp = w.mesh('lampmesh', [{ ...boxPrim([0, 0, 0], [0.2, 0.2, 0.05]), mat: m }]);
    const t = [], q = [];
    for (let i = 0; i < 50; i++) { t.push([i * 2, 0, 0]); q.push([0, 0, 0, 1]); }
    const nodes = [w.node({ name: 'crates', mesh: crate, instances: { t, r: q } })];
    for (let i = 0; i < 7; i++) nodes.push(w.node({ name: i ? `lamp.00${i}` : 'lamp', mesh: lamp, translation: [0, 3, i] }));
    nodes.push(w.node({ name: 'lone', mesh: w.mesh('lone', [{ ...boxPrim([0, 0, 0], [1, 1, 1]), mat: m }]) }));
    return nodes;
  }, { meshopt: true });
  const A = r.asset;
  assert.equal(A.meshes.length, 2, 'the crate and the lamp stored once each');
  assert.equal(A.instances.length, 57);
  assert.equal(A.meshes.find((m) => m.name === 'kit_crate').kit, 'kit_crate');
  assert.equal(A.stats.staticTris, 12, 'the lone box merged into the static chunks');
  assert.equal(A.stats.drawnTris, 12 + 57 * 12);
  // the 50 crates along the file's +X: the game's +X (the axes keep X)
  const xs = A.instances.filter((q) => A.meshes[q.mesh].name === 'kit_crate').map((q) => q.t[0]).sort((a, b) => a - b);
  assert.deepEqual(xs.slice(0, 3), [0, 2, 4]);
});

test('materials: base color to sRGB bytes, glow by emissive x strength, glass, both sides, unlit', () => {
  assert.equal(toSrgb8(toLinear(103)), 103);
  const base = { base: [toLinear(200), toLinear(100), toLinear(50), 1], emissive: [0, 0, 0], metallic: 0, roughness: 1, doubleSided: false, alphaMode: 'OPAQUE', name: 'paint' };
  assert.deepEqual(gameMaterial(base).color, [200, 100, 50]);
  assert.equal(gameMaterial(base).kind, 'ext');
  const glow = gameMaterial({ ...base, emissive: [toLinear(255) * 4, toLinear(128) * 4, 0], name: 'lamp' });
  assert.equal(glow.kind, 'lamp');
  assert.deepEqual(glow.color, [255, 128, 0], 'its hue kept, brought into range');
  assert.equal(gameMaterial({ ...base, alphaMode: 'BLEND', base: [0.1, 0.2, 0.3, 0.4] }).kind, 'glass');
  assert.equal(gameMaterial({ ...base, name: 'canopy_glass' }).kind, 'glass');
  assert.equal(gameMaterial({ ...base, doubleSided: true }).two, true);
  assert.equal(gameMaterial({ ...base, unlit: true }).kind, 'lamp');
  assert.equal(gameMaterial({ ...base, extras: { kind: 'glass' } }).kind, 'glass');
});

test('the static soup is cut into chunks under the limit, each with a tight sphere and its own records', async () => {
  const r = await make((w) => { const a = w.material({ name: 'a', base: [1, 0, 0, 1] }), b = w.material({ name: 'b', base: [0, 0, 1, 1] }); return [w.node({ name: 'floor', mesh: w.mesh('floor', [{ ...boxPrim([0, 0, 0], [50, 50, 1], 'y', 20), mat: a }, { ...boxPrim([0, 0, 5], [50, 50, 1], 'y', 20), mat: b }]) })]; }, { bake: { chunkTris: 1000 } });
  const A = r.asset;
  assert.equal(A.stats.staticTris, 2 * 6 * 20 * 20 * 2);
  assert.ok(A.chunks.length >= 10);
  for (const c of A.chunks) {
    assert.ok(c.tris <= 1000);
    assert.ok(c.nRecs >= 1 && c.nRecs <= 2);
    for (const f of facesOf(c)) for (const p of f.p) assert.ok(Math.hypot(p[0] - c.center[0], p[1] - c.center[1], p[2] - c.center[2]) <= c.radius + 1e-4);
  }
  assert.equal(A.chunks.reduce((s, c) => s + c.tris, 0), A.stats.staticTris);
});

test('a vertex color (COLOR_0) tints the face, kept to a few records', async () => {
  const P = boxPrim([0, 0, 0], [1, 1, 1]), n = P.pos.length / 3, col = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) col.set(v < n / 2 ? [1, 1, 1] : [toLinear(128), toLinear(128), toLinear(128)], v * 3);
  const r = await make((w) => [w.node({ name: 'b', mesh: w.mesh('b', [{ ...P, col, mat: w.material({ name: 'white', base: [1, 1, 1, 1] }) }]) })]);
  const c = r.asset.chunks[0];
  assert.equal(c.nRecs, 2);
  const colors = new Set();
  for (let i = 0; i < c.nRecs; i++) colors.add(c.table[i * 44 + 8]);
  assert.ok(colors.has(255) && [...colors].some((x) => x > 120 && x < 136), [...colors].join());
});

test('the meshopt decoder is the vendored one and decodes what the vendored encoder made', async () => {
  const D = await meshoptDecoder();
  assert.equal(D.supported, true);
  const { MeshoptEncoder: E } = await import('../tools/vendor/meshopt/meshopt_encoder.mjs');
  await E.ready;
  const src = new Uint8Array(16 * 12);
  for (let i = 0; i < src.length; i++) src[i] = (i * 37) & 255;
  const enc = E.encodeGltfBuffer(src, 16, 12, 'ATTRIBUTES'), out = new Uint8Array(src.length);
  D.decodeGltfBuffer(out, 16, 12, enc, 'ATTRIBUTES');
  assert.deepEqual(out, src);
  void bakeAsset; void splitSoup; void lin; void placed; void yawR; void GlbWriter;
});
