// The card's residency (docs/engine/memory.md): src/render/gpu/residency.js (budgets from the card's estimated memory, LRU eviction of what is unused, pinned and
// idle entries), the models' atlas that grows on the card as its shelves fill instead of holding the whole 8192 square from the start (gpu-models-draw.js growAtlas:
// the old rows copied on the card, the uploads on their way retargeted, the same texels), and the interiors' atlas let go while unused (interior-gl.js atlasNow).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Residency, cardEstimate, budgetsFor, RESIDENCY } from '../src/render/gpu/residency.js';
import { GpuModels, ATLAS_ROWS0 } from '../src/flight/gpu-models-draw.js';
import { ModelStore } from '../src/flight/gpu-models.js';
import { UploadQueue } from '../src/render/gpu/upload-queue.js';

test('residency: the card\'s memory from its name, a safe default, and the setting over both', () => {
  assert.equal(cardEstimate('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Ti (0x00002489) Direct3D11 vs_5_0 ps_5_0, D3D11)', 0).mb, 8192);
  assert.equal(cardEstimate('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) OpenGL 4.5)', 0).mb, 12288, 'the 3060 is not the 3060 Ti');
  assert.equal(cardEstimate('ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11)', 0).mb, 12288);
  assert.equal(cardEstimate('ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11)', 0).mb, 1536);
  assert.equal(cardEstimate('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)', 0).mb, 1024);
  const d = cardEstimate('Some Card 9000', 0);
  assert.deepEqual([d.mb, d.source], [RESIDENCY.defaultMb, 'default']);
  const s = cardEstimate('NVIDIA GeForce RTX 3060 Ti', 3000);
  assert.deepEqual([s.mb, s.source], [3000, 'setting']);
  const b = budgetsFor(8192), total = b.meshes + b.textures + b.targets;
  assert.ok(Math.abs(total - 8192 * 1048576 * RESIDENCY.share) < 4, 'the game\'s share split across the categories');
});

test('residency: under budget nothing goes; over it the least recently used of a category go first, never a pinned one or one used in the last frames', () => {
  const R = new Residency({ mb: 100000 }), gone = [];
  const mk = (label, cat, mb, o = {}) => R.add(label, { category: cat, bytes: mb * 1048576, evict: () => gone.push(label), ...o });
  const a = mk('a', 'meshes', 10), b = mk('b', 'meshes', 10), pin = mk('pin', 'meshes', 30, { pinned: true }), t = mk('t', 'textures', 5);
  for (let i = 0; i < 2000; i++) R.frame();
  assert.deepEqual(gone, [], 'every category under budget: nothing let go, however old');
  // a card of 100 MB: the meshes' budget (100 MB x 0.6 x 0.4 = 24 MB) is passed, 50 MB registered
  R.setCard('', 100);
  b.touch(); // (b used just now: kept)
  R.enforce();
  assert.deepEqual(gone, ['a'], 'the unused one goes, the pinned and the just used one stay');
  assert.equal(R.bytes('meshes'), 40 * 1048576);
  for (let i = 0; i < RESIDENCY.minIdle - 1; i++) R.frame();
  R.enforce();
  assert.deepEqual(gone, ['a'], 'still within the least idle frames: kept');
  for (let i = 0; i < 2; i++) R.frame();
  R.enforce();
  assert.deepEqual(gone, ['a', 'b']);
  assert.ok(R.entries.has(pin) && R.entries.has(t));
  const rep = R.report();
  assert.equal(rep.evictions, 2); assert.equal(rep.byCategory.meshes.mb, 30); assert.equal(rep.lastEvicted[0].label, 'a');
});

test('residency: the lowest priority goes first; a few a frame; an idle entry goes after its idle frames whatever the budget; drop() unregisters', () => {
  const R = new Residency({ mb: 100000 }), gone = [];
  for (let i = 0; i < 10; i++) R.add(`m${i}`, { category: 'meshes', bytes: 2 << 20, priority: i === 7 ? 0 : 1, evict: () => gone.push(`m${i}`) });
  for (let i = 0; i < RESIDENCY.minIdle; i++) R.frame();
  R.setCard('', 10);
  R.enforce(2);
  assert.equal(gone.length, 2, 'at most the frame\'s number'); assert.equal(gone[0], 'm7', 'the lowest priority first');
  const R2 = new Residency({ mb: 100000 }); let idle = 0;
  const e = R2.add('idle', { category: 'textures', bytes: 1 << 20, idleFrames: 1000, evict: () => idle++ });
  for (let i = 0; i < 990; i++) R2.frame();
  assert.equal(idle, 0);
  for (let i = 0; i < 30; i++) R2.frame();
  assert.equal(idle, 1, 'let go once unused for its idle frames'); assert.equal(e.live, false);
  const f = R2.add('mine', { category: 'meshes', bytes: 5 }); f.drop();
  assert.equal(R2.bytes('meshes'), 0);
});

/** A stand-in WebGL2 holding real texels for RGBA8 textures (texStorage2D, texSubImage2D, copyTexSubImage2D from a framebuffer's texture) and recording the calls. */
function texelGl() {
  const calls = [], bound = {}; let id = 0, readFb = null;
  const C = { TEXTURE_2D: 0x0de1, READ_FRAMEBUFFER: 0x8ca8, COLOR_ATTACHMENT0: 0x8ce0, READ_FRAMEBUFFER_BINDING: 0x8caa, RGBA8: 0x8058, COPY_WRITE_BUFFER: 0x8f37 };
  const base = {
    ...C, calls,
    createTexture: () => ({ t: ++id, w: 0, h: 0, px: null }), createFramebuffer: () => ({ fb: ++id, tex: null }), createBuffer: () => ({ b: ++id }),
    bindTexture: (t, x) => { bound[t] = x; }, bindFramebuffer: (t, f) => { if (t === C.READ_FRAMEBUFFER) readFb = f; }, bindBuffer: () => {},
    getParameter: (p) => (p === C.READ_FRAMEBUFFER_BINDING ? readFb : 0),
    texStorage2D: (t, l, f, w, h) => { const x = bound[t]; x.w = w; x.h = h; x.px = new Uint8Array(w * h * 4); calls.push(['texStorage2D', w, h]); },
    texSubImage2D: (t, l, x, y, w, h, f, ty, data, off = 0) => { const T = bound[t]; if (!T || !T.px) return; if (f === 0x8d94) { for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) T.px[((y + r) * T.w + x + c) * 4] = data[off + r * w + c]; return; } for (let r = 0; r < h; r++) T.px.set(data.subarray(off + r * w * 4, off + (r + 1) * w * 4), ((y + r) * T.w + x) * 4); }, // (RED_INTEGER: a byte a texel, kept in the first of four)
    framebufferTexture2D: (t, a, tt, tex) => { readFb.tex = tex; },
    copyTexSubImage2D: (t, l, dx, dy, sx, sy, w, h) => { const D = bound[t], S = readFb.tex; calls.push(['copyTexSubImage2D', w, h]); for (let r = 0; r < h; r++) D.px.set(S.px.subarray(((sy + r) * S.w + sx) * 4, ((sy + r) * S.w + sx + w) * 4), ((dy + r) * D.w + dx) * 4); },
    deleteTexture: (x) => { calls.push(['deleteTexture', x.t]); x.px = null; }, deleteFramebuffer: () => {},
    texParameteri: () => {}, pixelStorei: () => {}, bufferSubData: () => {},
  };
  return new Proxy(base, { get: (o, k) => (k in o ? o[k] : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? 0x1000 + k.length : () => {}) });
}
/** A texture of w x h whose texels say where they are (so a copy to the wrong place shows). */
const marked = (w, h, seed) => { const d = new Uint32Array(w * h); for (let i = 0; i < d.length; i++) d[i] = (Math.imul(i + 1, 2654435761) ^ seed) >>> 0; return { w, h, data: d }; };

test('models atlas: it starts at ATLAS_ROWS0 rows and grows in steps of 1024 as its shelves fill, every texel where it was put, uploads still waiting sent into the new rows', () => {
  const gl = texelGl(), G = Object.create(GpuModels.prototype), R = new Residency({ mb: 100000 });
  const store = new ModelStore(undefined, 2048);
  const atlas = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, atlas); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 2048, ATLAS_ROWS0);
  Object.assign(G, { gl, store, meshes: new Map(), queue: new UploadQueue({ budgetBytes: 1 << 20, chunkBytes: 1 << 20, budgetMs: 1e9 }), atlasSeq: 0, atlasWait: new Set(), atlasKeyOf: new WeakMap(), pre: { want: [], job: null, seen: new Set() }, uploads: { meshes: 0, atlas: 0, bytes: 0 }, last: { uploads: 0, bytes: 0 }, atlas, atlasRows: ATLAS_ROWS0, rects: { r: 1 }, rectsMark: null, feedNow: null });
  G.atlasRes = R.add('models atlas', { category: 'textures', bytes: 2048 * ATLAS_ROWS0 * 4, pinned: true });
  // shelves: a 512-row texture sent whole; then two that reach past the first 1024 rows while the second's upload is still on its way
  const t1 = marked(2048, 512, 1), t2 = marked(1024, 800, 2), t3 = marked(1024, 900, 3);
  store.atlas.add(t1); G.sendAtlas(); G.queue.flush();
  store.atlas.add(t2); store.atlas.add(t3); // (t2 at row 512 beside nothing, t3 beside it: both reach row 1312 or so)
  G.sendAtlas();
  G.queue.pump({ frame: 2, budgetBytes: 1 << 20 }); // (part of them sent)
  assert.equal(G.atlasRows, 2048, 'grown to the rows the shelves reach, rounded up to 1024');
  assert.ok(gl.calls.some((c) => c[0] === 'copyTexSubImage2D' && c[1] === 2048 && c[2] === ATLAS_ROWS0), 'the old rows copied on the card');
  assert.ok(gl.calls.some((c) => c[0] === 'deleteTexture' && c[1] === atlas.t), 'the old texture let go');
  G.queue.flush();
  const A = G.atlas, at = (e) => ({ x: e.x, y: e.y });
  for (const [t, e] of [[t1, store.atlas.entries[0]], [t2, store.atlas.entries[1]], [t3, store.atlas.entries[2]]]) {
    const p = at(e);
    for (let y = 0; y < t.h; y += 37) for (let x = 0; x < t.w; x += 53) {
      const i = ((p.y + y) * A.w + p.x + x) * 4, v = t.data[y * t.w + x];
      assert.deepEqual([A.px[i], A.px[i + 1], A.px[i + 2], A.px[i + 3]], [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24], `texel ${x},${y} of a ${t.w}x${t.h}`);
    }
  }
  assert.equal(G.atlasRes.bytes, 2048 * 2048 * 4, 'the residency manager told the new size');
  assert.equal(G.growAtlas(100), false, 'enough rows already: nothing made');
});

test('models atlas: a mesh\'s card copy is registered, touched when wanted, and let go of (and queued again when next wanted) when the residency manager evicts it', async () => {
  const { residency } = await import('../src/render/gpu/residency.js');
  const gl = texelGl(), G = Object.create(GpuModels.prototype);
  Object.assign(G, { gl, store: new ModelStore(), meshes: new Map(), queue: new UploadQueue({ budgetBytes: 1 << 24, chunkBytes: 1 << 24, budgetMs: 1e9 }), atlasSeq: 0, atlasWait: new Set(), atlasKeyOf: new WeakMap(), pre: { want: [], job: null, seen: new Set() }, uploads: { meshes: 0, atlas: 0, bytes: 0 }, last: { uploads: 0, bytes: 0 }, atlas: gl.createTexture(), rects: { r: 1 }, rectsMark: null, feedNow: null });
  G.store.card = G;
  const polys = Array.from({ length: 300 }, (_, i) => ({ pts: [[i, 0, 0], [i + 1, 0, 0], [i, 1, 0]], n: [0, 0, 1], c: [100, 100, 100], kind: 'hull' }));
  const e = G.store.mesh('m', polys), g = G.meshOf(e);
  assert.ok(g.res && g.res.live && g.res.category === 'meshes' && g.res.bytes >= e.verts.byteLength);
  const f0 = g.res.used; residency.frame(); G.meshOf(e);
  assert.ok(g.res.used > f0, 'touched when wanted again');
  residency.evict(g.res, 'test');
  assert.equal(G.meshes.has('m'), false, 'the card copy let go');
  const g2 = G.meshOf(e);
  assert.notEqual(g2, g); assert.ok(G.queue.waiting(g2.keys[0]), 'queued again through the upload queue');
  G.dropMesh(g2);
  assert.equal(g2.res, null, 'dropped by its owner: unregistered');
});

test('interiors\' atlas: let go once unused for its idle frames, and made again (empty, the plan afresh) at the next interior drawn', async () => {
  const { InteriorCard, IDLE_FRAMES, AtlasPlan } = await import('../src/walk/interior-gl.js');
  const { residency } = await import('../src/render/gpu/residency.js');
  const gl = texelGl(), I = Object.create(InteriorCard.prototype);
  Object.assign(I, { gl, atlasW: 64, atlasH: 32, atlas: null, plan: new AtlasPlan(64, 32), last: {} });
  I.atlasNow();
  const first = I.atlas;
  assert.ok(first && I.atlasRes.idleFrames === IDLE_FRAMES);
  const tex = { w: 4, h: 4, data: new Uint32Array(16).fill(0xff00ff00) };
  I.upload({ list: [[0, 0], [1, 0], [0, 1], { tex }] });
  assert.equal(I.last.sent, 1);
  for (let i = 0; i <= IDLE_FRAMES + 30; i++) residency.frame();
  assert.equal(I.atlas, null, 'let go while unused');
  I.upload({ list: [[0, 0], [1, 0], [0, 1], { tex }] });
  assert.ok(I.atlas && I.atlas !== first, 'made again');
  assert.equal(I.last.sent, 1, 'its texture sent again into the new one');
});

test('index atlas: a texture kept as palette indices goes to the card as its bytes and its palette (the same colors), never as words; its mips are the same bytes', async () => {
  const { indexedTexture, mipsOfIndexed, mipsOf } = await import('../src/models/hdm.js');
  const w = 64, h = 32, idx = new Uint8Array(w * h), pal = new Uint8Array(256 * 3);
  for (let i = 0; i < idx.length; i++) idx[i] = (i * 37 + (i >> 5)) & 255;
  for (let i = 0; i < pal.length; i++) pal[i] = (i * 91 + 7) & 255;
  const t = indexedTexture(w, h, idx, pal);
  // mips: from the indices, the same bytes as from the words
  const a = mipsOfIndexed(t), b = mipsOf({ w, h, data: indexedTexture(w, h, idx, pal).data, wrap: false });
  assert.equal(a.length, b.length);
  for (let k = 1; k < a.length; k++) assert.deepEqual([...a[k].data], [...b[k].data], `level ${k}`);
  assert.equal(t.data[5], ((255 << 24) | (pal[idx[5] * 3 + 2] << 16) | (pal[idx[5] * 3 + 1] << 8) | pal[idx[5] * 3]) >>> 0, 'the words, when read, are the palette\'s colors');
  // the card: the entry in the index atlas, its rect's z = palette row + 1, its upload the index bytes into the index texture
  const gl = texelGl(), G = Object.create(GpuModels.prototype), store = new ModelStore(undefined, 2048);
  store.atlas.indexed = true;
  const atlas = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, atlas); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 2048, 64);
  const idxTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, idxTex); gl.texStorage2D(gl.TEXTURE_2D, 1, 0x8232, 2048, 16);
  const palTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, palTex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 256, 64);
  Object.assign(G, { gl, store, meshes: new Map(), queue: new UploadQueue({ budgetBytes: 1 << 20, chunkBytes: 1 << 20, budgetMs: 1e9 }), atlasSeq: 0, atlasWait: new Set(), atlasKeyOf: new WeakMap(), pre: { want: [], job: null, seen: new Set() }, uploads: { meshes: 0, atlas: 0, bytes: 0 }, last: { uploads: 0, bytes: 0 }, atlas, atlasRows: 64, idxTex, idxRows: 16, palTex, rects: { r: 1 }, rectsMark: null, feedNow: null });
  const fresh = indexedTexture(w, h, idx, pal), levels = mipsOfIndexed(fresh);
  Object.defineProperty(fresh, 'data', { get() { throw new Error('the card path read the words'); } });
  const first = store.atlas.addSet(levels);
  const e = store.atlas.entries[first];
  assert.ok(e.indexed && e.pal === 0, 'the base level indexed, its palette in row 0');
  assert.ok(!store.atlas.entries[first + 1].indexed, 'its mips in the atlas as words (averaged colors are not the palette\'s)');
  G.sendAtlas(); G.queue.flush();
  assert.equal(G.idxRows, 1024, 'the index atlas grown to hold it (rounded up to 1024)');
  const T = G.idxTex;
  for (let y = 0; y < h; y += 5) for (let x = 0; x < w; x += 7) assert.equal(T.px[((e.y + y) * T.w + e.x + x) * 4], idx[y * w + x], 'the index bytes where the entry is'); // (the stand-in keeps 4 bytes a texel; the index is the first)
  const P = G.palTex.px; for (const i of [0, 9, 200]) assert.deepEqual([P[i * 4], P[i * 4 + 1], P[i * 4 + 2], P[i * 4 + 3]], [pal[i * 3], pal[i * 3 + 1], pal[i * 3 + 2], 255]);
  const r = store.atlas.rects(); assert.equal(r[first * 8 + 6], 1, 'rect z: palette row + 1'); assert.equal(r[(first + 1) * 8 + 6], 0);
});

test('models store: past its byte cap the least recently used meshes idle for STORE_IDLE frames are let go (their card copies after them); a mesh in use is kept', async () => {
  const { STORE_IDLE } = await import('../src/flight/gpu-models.js');
  const S = new ModelStore();
  const polys = (n, k) => Array.from({ length: n }, (_, i) => ({ pts: [[i + k, 0, 0], [i + k + 1, 0, 0], [i + k, 1, 0]], n: [0, 0, 1], c: [100, 100, 100], kind: 'hull' }));
  const a = S.mesh('a', polys(400, 0)), per = a.verts.byteLength + a.table.byteLength;
  S.bytesCap = per * 2.5; // (room for two)
  S.mesh('b', polys(400, 1000));
  for (let f = 0; f < STORE_IDLE + 5; f++) { S.frame(); S.mesh('b', S.meshes.get('b').src); } // (b drawn every frame; a idle)
  S.mesh('c', polys(400, 2000));
  S.mesh('d', polys(400, 3000));
  assert.equal(S.meshes.has('a'), false, 'the idle one let go');
  assert.ok(S.meshes.has('b'), 'the one in use kept');
  assert.ok(S.evicted.includes('a'), 'its card copy told to go');
  assert.ok(S.meshes.has('d'), 'the one just made kept');
  assert.ok(S.bakedBytes() > S.bytesCap, 'over the cap while nothing else is idle: nothing in use is let go');
  const b0 = S.bakes; S.mesh('a', polys(400, 0)); assert.equal(S.bakes, b0 + 1, 'made again when wanted');
});
