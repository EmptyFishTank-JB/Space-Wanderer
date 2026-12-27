// The Beetle's aft camera on the card, cheap (docs/gpu-everything/README.md "The aft camera"): the feed's picture is read by the models' own shader where its tile has the key
// (feed-tiles.js), so the models' pass draws nothing into its atlas (no pass of its own, no switch of render target, the up-to-8192-square atlas never a render target); and the
// targets a pass keeps at the frame's size are kept for two sizes (size-pair.js), so a feed draw (80 x 45) between the view's frames makes no texture or framebuffer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { GpuModels, SAMPLERS, planFromInstances } from '../src/flight/gpu-models-draw.js';
import { MODELS_FS } from '../src/flight/gpu-models-glsl.js';
import { MODE } from '../src/flight/gpu-models.js';
import { feedOf, markFeed, feedTexel, composeFeedTile, FEED_KEY_ALPHA } from '../src/flight/feed-tiles.js';
import { FEED_KEY } from '../src/flight/roverscreens.js';
import { sizedPair, dropPair, sizePairStats } from '../src/render/gpu/size-pair.js';
import { GpuPost } from '../src/render/gpu/post-gl.js';
import { GpuCompose } from '../src/render/gpu/compose-gl.js';

/** A stand-in WebGL2 context: every call logged (name, args), the objects it makes tagged, the answers a draw needs. */
function fakeGl() {
  const calls = [], bound = new Map();
  let n = 0, unit = 0;
  const K = { TEXTURE_2D: 0x0de1, TEXTURE0: 0x84c0, FRAMEBUFFER: 0x8d40, READ_FRAMEBUFFER: 0x8ca8, DRAW_FRAMEBUFFER: 0x8ca9, COLOR_ATTACHMENT0: 0x8ce0, COLOR_ATTACHMENT1: 0x8ce1, FRAMEBUFFER_COMPLETE: 0x8cd5,
    MAX_TEXTURE_SIZE: 0x0d33, NO_ERROR: 0, RGBA: 0x1908, RGBA8: 0x8058, RGBA32F: 0x8814, R32F: 0x822e, RGBA16F: 0x881a, FLOAT: 0x1406, UNSIGNED_BYTE: 0x1401, NONE: 0 };
  const gl = new Proxy(K, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k !== 'string') return undefined;
      if (k === 'getParameter') return (p) => (p === K.MAX_TEXTURE_SIZE ? 8192 : null);
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return () => true;
      if (k === 'checkFramebufferStatus') return (...a) => { calls.push({ k, a }); return K.FRAMEBUFFER_COMPLETE; };
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => false;
      if (k.startsWith('create')) return (...a) => { const o = { made: k, id: ++n }; calls.push({ k, a, o }); return o; };
      if (k === 'getUniformLocation') return (p, name) => ({ uniform: name });
      // (the texture each unit holds, so a sending call says which texture it went to: the one on the unit left active)
      if (k === 'activeTexture') return (u) => { unit = u - K.TEXTURE0; calls.push({ k, a: [u] }); };
      if (k === 'bindTexture') return (target, tex) => { bound.set(unit, tex); calls.push({ k, a: [target, tex] }); };
      if (k === 'texSubImage2D') return (...a) => { calls.push({ k, a, to: bound.get(unit) }); };
      return (...a) => { calls.push({ k, a }); return undefined; };
    },
  });
  return { gl, calls, K };
}

/** A models' drawer on the fake card, with the Beetle's aft tile in its atlas (the key all over, as roverscreens.js draws it for the card) and a polygon to draw. */
function drawerWithTile() {
  const { gl, calls, K } = fakeGl(), dev = { gl, generation: 7, zMode: 'bytes', probe: { renderer: 'test card' }, lost: false };
  const g = new GpuModels(dev);
  const PIC = { made: 'feed picture' };
  let pic = { tex: PIC, w: 80, h: 45 };
  const tile = { w: 64, h: 30, data: new Uint32Array(64 * 30).fill(FEED_KEY), live: true, rev: 1, feed: { picture: (d) => (d === dev ? pic : null) } };
  const index = g.store.atlas.add(tile);
  const w = 8, R = { w, h: w, focal: w, buf: new ArrayBuffer(w * w * 4), depth: new Float32Array(w * w) };
  const E = g.store.mesh('tri', [{ pts: [[-1, -1, 2], [1, -1, 2], [0, 1, 2]], n: null, c: [200, 40, 20], kind: 'hull' }]);
  const I = { mode: MODE.model, q: [0, 0, 0], rows: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], L: [0, 0, 1], U: [0, 0, 1], sun: 1, top: 0, amb: 0.14, env: 1, sc: 1, thrust: 0, charge: 0, dm: 2, fineAt: 4000, gear: 1, dark: 0, pad: -1, lights: 1, excl: 0, inside: 0, front: 0, tint: [0, 0, 0] };
  const plan = () => { const p = planFromInstances(g.store, E, I, R); p.xf = [new Float32Array(12)]; return p; }; // (with a posed part's row: it goes up to the poses' table on the unit left active)
  return { g, gl, calls, K, R, plan, index, PIC, setPic: (p) => { pic = p; } };
}
const rectUploads = (calls, n) => calls.filter((c) => c.k === 'texSubImage2D' && c.a[8] instanceof Float32Array && c.a[4] === n * 2 && c.a[5] === 1).map((c) => c.a[8]);

test('the models\' pass reads the feed\'s picture in its own shader: nothing drawn into the atlas, no pass, no framebuffer, no texture made, frame after frame', () => {
  const D = drawerWithTile(), { g, calls, K } = D;
  assert.equal(D.g.draw(D.R, D.plan()), true);
  const first = calls.splice(0);
  // (the rectangle table goes up with the tile's entry marked: the sixth float of its eight)
  const r1 = rectUploads(first, g.store.atlas.entries.length);
  assert.equal(r1.length, 1); assert.equal(r1[0][D.index * 8 + 5], 1, 'the feed\'s entry marked');
  for (let f = 0; f < 5; f++) assert.equal(g.draw(D.R, D.plan()), true);
  const steady = calls.splice(0);
  const atlasAsTarget = steady.filter((c) => c.k === 'framebufferTexture2D' && c.a[3] === g.atlas);
  assert.equal(atlasAsTarget.length, 0, 'the atlas is never a render target');
  assert.equal([...first, ...steady].filter((c) => c.k === 'framebufferTexture2D' && c.a[3] === g.atlas).length, 0, 'not even the first frame');
  assert.deepEqual(steady.filter((c) => c.k.startsWith('create') || c.k === 'checkFramebufferStatus' || c.k.startsWith('delete')).map((c) => c.k), [], 'nothing made, let go or asked of the GPU process');
  assert.equal(rectUploads(steady, g.store.atlas.entries.length).length, 0, 'the table is not sent again while the mark stands');
  assert.equal(steady.filter((c) => c.k === 'drawArraysInstanced' || c.k === 'drawArrays').length, 5, 'one draw a frame: the scene\'s, no tile pass');
  // (the picture on the feed's unit, its size in uFeedP, let go of after the pass)
  const units = []; let unit = null;
  for (const c of steady) { if (c.k === 'activeTexture') unit = c.a[0] - K.TEXTURE0; if (c.k === 'bindTexture' && c.a[1] === D.PIC) units.push(unit); }
  assert.deepEqual([...new Set(units)], [SAMPLERS.uFeed]);
  assert.ok(steady.some((c) => c.k === 'uniform2i' && c.a[0] && c.a[0].uniform === 'uFeedP' && c.a[1] === 80 && c.a[2] === 45));
  assert.equal(g.last.feeds, 1);
  const floats = steady.filter((c) => c.k === 'texSubImage2D' && c.a.includes(K.FLOAT));
  assert.ok(floats.length > 0 && floats.every((c) => c.to !== g.atlas && c.to !== D.PIC), 'the float tables go to their own textures, never to the atlas or the feed\'s picture');
  assert.ok(floats.some((c) => c.to === g.xfTex), 'the poses\' rows to the poses\' table');
  // the feed gone (the card lost under it, the processor's feed again): the table goes up unmarked, the size 0 0, the tile its own texels
  D.setPic(null);
  g.draw(D.R, D.plan());
  const gone = calls.splice(0), r2 = rectUploads(gone, g.store.atlas.entries.length);
  assert.equal(r2.length, 1); assert.equal(r2[0][D.index * 8 + 5], 0);
  assert.ok(gone.some((c) => c.k === 'uniform2i' && c.a[0] && c.a[0].uniform === 'uFeedP' && c.a[1] === 0 && c.a[2] === 0));
  assert.equal(gone.filter((c) => c.k === 'bindTexture' && c.a[1] === D.PIC).length, 0);
});

test('the shader\'s feed: texel() passes every atlas texel through feedTexel, which shows the picture only on the marked entry\'s key', () => {
  const body = MODELS_FS.slice(MODELS_FS.indexOf('vec4 texel(int e, ivec2 t)'));
  assert.match(body.slice(0, body.indexOf('\n}')), /return feedTexel\(texelFetch\(uAtlas, ivec2\(r\.xy\) \+ t, 0\), x, t, size\);/);
  assert.match(MODELS_FS, /uniform sampler2D uFeed;/); assert.match(MODELS_FS, /uniform ivec2 uFeedP;/);
  assert.match(MODELS_FS, new RegExp(`abs\\(c\\.a \\* 255\\.0 - ${FEED_KEY_ALPHA}\\.0\\) >= 0\\.5\\) return c;`));
  assert.match(MODELS_FS, /ivec2 s = min\(uFeedP - 1, \(t \* uFeedP\) \/ size\);/, 'the whole-texel scaling feedTexel() has on the processor');
  assert.equal(FEED_KEY >>> 24, FEED_KEY_ALPHA);
});

test('the tile as the shader shows it: the picture scaled by the whole texel where the key is (the processor\'s tile\'s own rule), the label elsewhere', () => {
  // (roverscreens.js aft_camera on the processor: sx = min(w - 1, floor(x * w / TW)))
  for (const [w, h, pw, ph] of [[64, 30, 80, 45], [128, 60, 80, 45], [96, 45, 80, 45]]) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) assert.deepEqual(feedTexel(x, y, w, h, pw, ph), [Math.min(pw - 1, Math.floor((x * pw) / w)), Math.min(ph - 1, Math.floor((y * ph) / h))]);
  }
  const label = new Uint8Array(4 * 2 * 4), pic = new Uint8Array([10, 20, 30, 255, 40, 50, 60, 255]);
  for (let i = 0; i < 8; i++) label[i * 4 + 3] = FEED_KEY_ALPHA;
  label.set([9, 9, 9, 255], 0); // (a texel of the label)
  const out = composeFeedTile(label, 4, 2, pic, 2, 1);
  assert.deepEqual([...out.slice(0, 4)], [9, 9, 9, 255]);
  assert.deepEqual([...out.slice(4, 8)], [10, 20, 30, 255]); // (x 1 of 4: the picture's first pixel)
  assert.deepEqual([...out.slice(8, 12)], [40, 50, 60, 255]); // (x 2 of 4: its second)
  // feedOf: the first live texture with a picture; markFeed: its sixth float
  const dev = {}, A = { entries: [{ tex: { live: true } }, { tex: { live: true, feed: { picture: () => null } } }, { tex: { live: true, feed: { picture: (d) => (d === dev ? { tex: 1, w: 2, h: 1 } : null) } } }] };
  const f = feedOf(A, dev);
  assert.equal(f.index, 2); assert.equal(feedOf(A, {}), null);
  assert.deepEqual([...markFeed(new Float32Array(24), f)].map((v, i) => (v ? i : -1)).filter((i) => i >= 0), [21]);
});

test('a target kept at the frame\'s size is kept for two sizes: the view\'s and the aft camera\'s swap, a third size lets the oldest go', () => {
  const H = {}, made = [], dropped = [];
  const get = (w, h, more) => sizedPair(H, 't', w, h, () => { const s = { w, h, ...(more || {}), n: made.length }; made.push(s); return s; }, (s) => dropped.push(s.n), more);
  const a = get(320, 180), b = get(80, 45);
  for (let i = 0; i < 20; i++) { assert.equal(get(320, 180), a); assert.equal(get(80, 45), b); }
  assert.equal(made.length, 2); assert.equal(dropped.length, 0);
  get(640, 360); // (a third: the oldest of the two goes)
  assert.deepEqual(dropped, [0]); assert.equal(get(80, 45), b);
  get(80, 45, { fmt: 1 }); assert.equal(made.length, 4, 'a format of its own is another set');
  dropPair(H, 't', (s) => dropped.push(s.n));
  assert.equal(H.t, null); assert.equal(H.tSpare, null);
});

test('the post passes\' small copies, the snapshot and the compose layers: a feed draw between the view\'s frames makes no texture, no framebuffer, no completeness check', () => {
  const { gl, calls } = fakeGl();
  const P = Object.create(GpuPost.prototype);
  Object.assign(P, { gl, pool: new Map(), snap: null });
  const C = Object.create(GpuCompose.prototype);
  Object.assign(C, { gl, mode: 'bytes', tex: null });
  const F = (w, h) => ({ w, h, counts: {}, read: () => ({ fb: {} }) });
  const frame = (w, h) => { P.small('shadowN', w, h, gl.RGBA8); P.small('dofL', Math.ceil(w / 2), Math.ceil(h / 2)); P.snapshot(F(w, h)); C.size(w, h); };
  const m0 = sizePairStats.made;
  frame(320, 180); frame(80, 45);
  calls.length = 0;
  for (let i = 0; i < 10; i++) { frame(320, 180); frame(80, 45); }
  assert.deepEqual(calls.filter((c) => c.k.startsWith('create') || c.k.startsWith('delete') || c.k === 'checkFramebufferStatus' || c.k === 'texStorage2D').map((c) => c.k), []);
  assert.equal(sizePairStats.made - m0, 8, 'four kinds, two sizes each, made once');
  assert.equal(P.pool.get('shadowN').w, 80, 'the pool names the one in use (eyeRead reads it)');
  P.release();
  assert.equal(calls.filter((c) => c.k === 'deleteTexture').length, 6, 'both sizes of each let go (2 small copies and the snapshot, two sizes)');
});

test('the check tool\'s breakdown: frames with and without a feed draw apart, and the structure fails on an atlas drawn into or a texture made', async () => {
  const { feedBreakdown, feedStructure } = await import('../tools/aft-feed-lib.mjs');
  const fr = (js, feed, gl = {}) => ({ js, gpu: null, feed, gl: { binds: 40, attach: 0, atlasTarget: 0, made: 0, syncs: 0, draws: 39, bytes: 1000, ...gl } });
  const frames = [fr(6, false), fr(6.2, false), fr(5.8, false), fr(9, true, { binds: 66 }), fr(6.1, false), fr(6, false)];
  const b = feedBreakdown(frames);
  assert.equal(b.plain.frames, 5); assert.equal(b.feed.frames, 1); assert.equal(b.plain.js, 6); assert.equal(b.feed.js, 9); assert.equal(b.feedExtra.js, 3); assert.equal(b.feedEvery, 6);
  assert.equal(b.plain.gpu, null, 'no timer: no card time');
  assert.deepEqual(feedStructure(b), { ok: true, why: [] });
  const bad = feedBreakdown([fr(6, false, { atlasTarget: 2, attach: 2 }), fr(9, true, { made: 2 })]);
  const v = feedStructure(bad);
  assert.equal(v.ok, false); assert.equal(v.why.length, 2);
  assert.match(feedStructure(feedBreakdown([fr(6, false)])).why[0], /no frame with a feed draw/);
});
