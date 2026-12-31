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
    texSubImage2D: (t, l, x, y, w, h, f, ty, data, off = 0) => { const T = bound[t]; if (!T || !T.px) return; for (let r = 0; r < h; r++) T.px.set(data.subarray(off + r * w * 4, off + (r + 1) * w * 4), ((y + r) * T.w + x) * 4); },
    framebufferTexture2D: (t, a, tt, tex) => { readFb.tex = tex; },
    copyTexSubImage2D: (t, l, dx, dy, sx, sy, w, h) => { const D = bound[t], S = readFb.tex; calls.push(['copyTexSubImage2D', w, h]); for (let r = 0; r < h; r++) D.px.set(S.px.subarray(((sy + r) * S.w + sx) * 4, ((sy + r) * S.w + sx + w) * 4), ((dy + r) * D.w + dx) * 4); },
    deleteTexture: (x) => { calls.push(['deleteTexture', x.t]); x.px = null; }, deleteFramebuffer: () => {},
    texParameteri: () => {}, pixelStorei: () => {}, bufferSubData: () => {},
  };
  return new Proxy(base, { get: (o, k) => (k in o ? o[k] : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? 0x1000 + k.length : () => {}) });
}
/** A texture of w x h whose texels say where they are (so a copy to the wrong place shows). */
const marked = (w, h, seed) => { const d = new Uint32Array(w * h); for (let i = 0; i < d.length; i++) d[i] = (Math.imul(i + 1, 2654435761) ^ seed) >>> 0; return { w, h, data: d }; };

test('models atlas: it starts at ATLAS_ROWS0 rows and grows by doubling as its shelves fill, every texel where it was put, uploads still waiting sent into the new rows', () => {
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
  assert.equal(G.atlasRows, 2048, 'grown to the next power of two that holds the shelves');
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
