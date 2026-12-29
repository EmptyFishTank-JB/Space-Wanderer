// Arrivals without a hitch, the models' side (docs/engine/arrival-hitch.md): a new mesh's buffer and poly table and the atlas's new textures go to the card
// through the upload queue (src/render/gpu/upload-queue.js), a mesh is never drawn from while any of it is on its way (a frame that must draw it sends the rest
// at once: gpu-models-draw.js finishMesh), the meshes wanted ahead are baked a slice a frame and queued without being drawn (prefetchTick), and a station whose
// wanted LOD is not on the card yet draws a coarser one in its place and crossfades to it once it has arrived (gpu-models.js streamParts).
// On a stand-in for WebGL2 that records the uploads (the card itself: tools/arrival-sequence.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { GpuModels } from '../src/flight/gpu-models-draw.js';
import { ModelStore, streamParts, STREAM_FADE_S, resetStreams, ROW } from '../src/flight/gpu-models.js';
import { UploadQueue } from '../src/render/gpu/upload-queue.js';

/** Any WebGL2 call a no-op (objects made are fresh tokens), the uploads recorded: { api, target object, bytes }. */
function fakeGl() {
  const ups = [], bound = {};
  let id = 0;
  const base = {
    ups, bound,
    createTexture: () => ({ t: ++id }), createBuffer: () => ({ b: ++id }), createVertexArray: () => ({ v: ++id }),
    bindTexture: (t, x) => { bound[t] = x; }, bindBuffer: (t, x) => { bound[t] = x; },
    texSubImage2D: (target, l, x, y, w, h, f, ty, data, off) => ups.push({ api: 'tex', obj: bound[target], y, h, bytes: h * w * 4 * (data.BYTES_PER_ELEMENT || 1), off }),
    bufferSubData: (target, dst, data, off, len) => ups.push({ api: 'buf', obj: bound[target], bytes: len * data.BYTES_PER_ELEMENT }),
    bufferData: (target, d) => { if (typeof d !== 'number') ups.push({ api: 'bufferData', obj: bound[target], bytes: d.byteLength }); },
  };
  return new Proxy(base, { get: (o, k) => (k in o ? o[k] : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? 0x1000 + k.length : () => {}) });
}
/** The card's side without a card: GpuModels' own methods on a stand-in context, a store and a queue of the given budget. */
function cardOf(budgetBytes = 1 << 20) {
  const G = Object.create(GpuModels.prototype), gl = fakeGl();
  Object.assign(G, { gl, store: new ModelStore(), meshes: new Map(), queue: new UploadQueue({ budgetBytes, chunkBytes: budgetBytes, budgetMs: 1e9 }), atlasSeq: 0, atlasWait: new Set(), atlasKeyOf: new WeakMap(), pre: { want: [], job: null, seen: new Set() }, uploads: { meshes: 0, atlas: 0, bytes: 0 }, last: { uploads: 0, bytes: 0 }, atlas: { a: 1 }, rects: { r: 1 }, rectsMark: null, feedNow: null });
  G.store.card = G;
  return G;
}
/** n triangles, textured with `tex` where given (a hull's texture with its levels). */
const polys = (n, tex = null) => Array.from({ length: n }, (_, i) => ({ pts: [[i, 0, 0], [i + 1, 0, 0], [i, 1, 0]], n: [0, 0, 1], c: [100, 100, 100], kind: tex ? 'ext' : 'hull', ...(tex ? { tex, uv: [[0, 0], [1, 0], [0, 1]] } : {}) }));
const texOf = (w) => ({ w, h: w, data: new Uint8ClampedArray(w * w * 4), mips: [{ w, h: w, data: new Uint8ClampedArray(w * w * 4) }, { w: w / 2, h: w / 2, data: new Uint8ClampedArray(w * w) }] });

test('arrival stream: a big new mesh is queued, not ready while any of it is on its way, and a frame that must draw it sends the rest: every byte once', () => {
  const G = cardOf(256 << 10), e = G.store.mesh('big', polys(20000));
  G.sendAtlas();
  const g = G.meshOf(e);
  assert.equal(G.meshReady(g), false, 'queued, nothing sent yet');
  G.queue.pump({ frame: 1 });
  assert.equal(G.meshReady(g), false, 'a frame\'s share is not all of it');
  assert.equal(G.readyMesh('big'), false);
  assert.equal(G.finishMesh(g), true, 'sent now: it is drawn this frame');
  assert.equal(G.meshReady(g), true); assert.equal(G.readyMesh('big'), true);
  const bufBytes = G.gl.ups.filter((u) => u.obj === g.vbo).reduce((a, u) => a + u.bytes, 0), texBytes = G.gl.ups.filter((u) => u.obj === g.tex).reduce((a, u) => a + u.bytes, 0);
  assert.equal(bufBytes, e.verts.byteLength, 'the vertex buffer whole, once');
  assert.equal(texBytes, Math.ceil(e.table.length / (ROW * 4)) * ROW * 16, 'the poly table whole, once');
  assert.equal(G.finishMesh(g), false, 'nothing left to send');
});

test('arrival stream: a small new mesh goes up within the frame\'s budget and is drawable that frame without being finished early', () => {
  const G = cardOf(4 << 20), e = G.store.mesh('small', polys(50));
  G.sendAtlas();
  const g = G.meshOf(e);
  G.queue.pump({ frame: 1 });
  assert.equal(G.meshReady(g), true);
  assert.equal(G.queue.stats.finished, 0, 'nothing had to be finished early');
});

test('arrival stream: a mesh waits on exactly the atlas textures it reads; another mesh\'s textures on their way do not hold it, nor get sent with it', () => {
  const G = cardOf(64 << 10), tA = texOf(256), tB = texOf(256);
  const a = G.store.mesh('a', polys(10, tA));
  G.sendAtlas();
  const b = G.store.mesh('b', polys(10, tB)), plain = G.store.mesh('plain', polys(10));
  G.sendAtlas();
  const ga = G.meshOf(a), gb = G.meshOf(b), gp = G.meshOf(plain);
  assert.equal(ga.deps.length, 2, 'a: its texture\'s two levels'); assert.equal(gb.deps.length, 2);
  assert.equal(ga.deps.some((k) => gb.deps.includes(k)), false, 'each its own');
  assert.equal(gp.deps.length, 0, 'an untextured mesh waits on no texture');
  G.finishMesh(gp);
  assert.ok(gb.deps.every((k) => G.queue.waiting(k)) && ga.deps.every((k) => G.queue.waiting(k)), 'finishing the plain mesh sent no texture');
  G.finishMesh(ga);
  assert.ok(ga.deps.every((k) => G.queue.ready(k)));
  assert.ok(gb.deps.some((k) => G.queue.waiting(k)), 'b\'s textures still on their way');
  assert.equal(G.meshReady(gb), false);
});

test('arrival stream (prefetch): a mesh wanted ahead is baked a slice a frame and sent through the queue without ever being drawn, then it is ready', () => {
  const G = cardOf(512 << 10), src = polys(30000);
  G.wantMesh({ label: 'ahead', src, kind: 'poly' });
  G.wantMesh({ label: 'ahead', src, kind: 'poly' });
  assert.equal(G.pre.want.length, 1, 'asked for once');
  let frames = 0;
  for (; frames < 400 && !G.readyMesh('ahead'); frames++) { G.prefetchTick(); G.queue.pump({ frame: frames }); }
  assert.ok(G.readyMesh('ahead'), `ready after ${frames} frames`);
  assert.ok(frames > 1, 'not all in one frame');
  assert.equal(G.queue.stats.finished, 0, 'nothing finished early: all of it within the frames\' budgets');
  assert.ok(G.queue.stats.maxFrameBytes <= 512 << 10, 'no frame over its budget');
  G.wantMesh({ label: 'ahead', src, kind: 'poly' });
  assert.equal(G.pre.want.length, 0, 'a ready mesh is not asked for again');
});

test('arrival stream (station): a LOD not on the card yet is drawn as a coarser ready one, then crossfaded in over STREAM_FADE_S once it is', () => {
  resetStreams();
  const lods = [{ label: 's:hd2', src: [2], kind: 'poly' }, { label: 's:hd1', src: [1], kind: 'poly' }, { label: 's:hd0', src: [0], kind: 'poly' }, { label: 's:hangar', src: ['h'], kind: 'poly', interior: true }];
  const ready = new Set(['s:hd2', 's:hd1']), wanted = [];
  const run = (parts, t) => streamParts(parts, (l) => ready.has(l), (q) => wanted.push(q.label), lods, 'st', t);
  const fine = [{ ...lods[2] }];
  let out = run(fine, 10);
  assert.deepEqual(out.map((q) => q.label), ['s:hd1'], 'the finest ready coarser LOD in its place');
  assert.equal(out[0].t, undefined, 'drawn whole');
  assert.deepEqual(wanted, ['s:hd0'], 'the wanted one asked for');
  ready.add('s:hd0');
  out = run(fine, 11);
  assert.deepEqual(out.map((q) => [q.label, q.fine, +q.t.toFixed(2)]), [['s:hd0', true, 0], ['s:hd1', false, 0]], 'arrived: the crossfade starts at nothing of it');
  out = run(fine, 11 + STREAM_FADE_S / 2);
  assert.deepEqual(out.map((q) => +q.t.toFixed(2)), [0.5, 0.5]);
  out = run(fine, 11 + STREAM_FADE_S + 0.01);
  assert.deepEqual(out.map((q) => q.label), ['s:hd0'], 'done: the wanted LOD alone');
  // a crossfade's finer LOD not in: its coarser partner whole; with the hangar left as it is
  resetStreams(); ready.delete('s:hd0');
  out = run([{ ...lods[2], fine: true, t: 0.3 }, { ...lods[1], fine: false, t: 0.3 }, { ...lods[3] }], 20);
  assert.deepEqual(out.map((q) => [q.label, q.t]), [['s:hd1', undefined], ['s:hangar', undefined]]);
  // nothing coarser ready: the coarsest in its place (small, sent at once)
  resetStreams(); ready.clear();
  out = run(fine, 30);
  assert.deepEqual(out.map((q) => q.label), ['s:hd2']);
  // the coarsest itself wanted and not in: drawn as it is (the frame sends it)
  resetStreams();
  out = run([{ ...lods[0] }], 40);
  assert.deepEqual(out.map((q) => q.label), ['s:hd2']);
  // everything ready and no stream: the parts as given
  ready.add('s:hd0'); resetStreams();
  const same = [{ ...lods[2] }];
  assert.equal(run(same, 50), same);
});
