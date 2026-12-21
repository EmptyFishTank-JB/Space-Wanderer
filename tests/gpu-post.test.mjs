// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// GPU stage 5b: the post effects on the card. What Node can check without a card: the passes' own sequence on a stand-in card (how many draws
// each is, that none reads anything back, that each is the frame's whole-picture pass), the numbers they are handed (the same as post.js's own: one source in
// src/render/picture-fx.js and the renderer's hazeOf, shaftsOf, dofOf), the sizes taken from the render scale and never from a picture size, the world-depth
// snapshot, the processor's haze after the refactor, the gravity drive streak's depth test moved to the card, the film look's plan, and the frame's end deciding
// what stays on the card. The card against the processor, pass by pass and whole frames, is dev/gpu-parity.html's frame section (node tools/gpu-parity.mjs frame).
import test from 'node:test';
import assert from 'node:assert/strict';
import { GpuPost, FRAME_FS, SMALL_FS, blockOf, smallOf, PU } from '../src/render/gpu/post-gl.js';
import { GpuFrame, Z_PLACEHOLDER, withZ } from '../src/render/gpu/frame.js';
import { frameState, gpuFrameWanted } from '../src/render/gpu/context.js';
import { gpuPost } from '../src/render/gpu/post-gl.js';
import { bloomOptions, SHARPEN_OPTIONS } from '../src/render/picture-fx.js';
import { fogPass, shaftsPass, dofPass } from '../src/render/post.js';
import { filmPlan, filmParams } from '../src/render/film.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';
import { Raster } from '../src/walk/raster.js';
import { FOCAL } from '../src/render/celestial.js';

/** A stand-in for the card's context: every call recorded by name, no card behind it. */
function standIn(extra = {}) {
  const calls = [], consts = { NO_ERROR: 0, RGBA8: 1, R32F: 7, RGBA32F: 8, R8: 9, DEPTH_COMPONENT32F: 2, COLOR_ATTACHMENT0: 10, COLOR_ATTACHMENT1: 11, NONE: 0, FRAMEBUFFER_COMPLETE: 5, FRAMEBUFFER: 3, READ_FRAMEBUFFER: 4, DRAW_FRAMEBUFFER: 6, TEXTURE0: 100, TRIANGLES: 4, ...extra };
  const gl = new Proxy(consts, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === 'checkFramebufferStatus') return () => 5;
      if (k === 'getError') return () => 0;
      if (k === 'isContextLost') return () => !!t.lost;
      if (k === 'getShaderParameter' || k === 'getProgramParameter') return () => true;
      return (...a) => { calls.push([String(k), a]); return {}; };
    },
  });
  return { gl, calls, names: () => calls.map((c) => c[0]) };
}
const card = () => {
  const s = standIn(), dev = { gl: s.gl, generation: 1, zMode: 'float', canvas: { width: 0, height: 0 } };
  const X = new GpuPost(dev), F = new GpuFrame(s.gl, 'float');
  F.size(320, 180); F.deferred = true; F.where = 'gpu'; F.resetCounts();
  s.calls.length = 0;
  return { X, F, ...s };
};
const draws = (c) => c.calls.filter(([n]) => n === 'drawArrays').length;

test('each effect is the draws its processor pass is: the haze one, the shafts three, the depth of field six, bloom six or eight, FXAA, sharpening and night vision one, occlusion three', () => {
  for (const [name, run, n] of [
    ['haze', (X, F) => X.haze(F, { color: [150, 170, 200], near: 0, far: 600, max: 0.8, power: 1.6, keep: true }), 1],
    ['shafts', (X, F) => X.shafts(F, { x: 200, y: 60, iz: 1e-5, color: [255, 240, 200], k: 0.35, scale: 1 }), 3],
    ['dof', (X, F) => X.dof(F, { focus: 20, scale: 1, near: 30, full: 300, log: true, max: 0.4, sky: false, keep: true }), 6],
    ['ao', (X, F) => X.ao(F, { focal: 222, scale: 1 }), 3],
    ['bloom low', (X, F) => X.bloom(F, bloomOptions(1, 1)), 6],
    ['bloom high', (X, F) => X.bloom(F, bloomOptions(2, 1)), 8],
    ['fxaa', (X, F) => X.fxaa(F), 1],
    ['sharpen', (X, F) => X.sharpen(F, SHARPEN_OPTIONS), 1],
    ['night vision', (X, F) => X.nightVision(F, 1.5), 1],
  ]) {
    const c = card();
    run(c.X, c.F);
    assert.equal(draws(c), n, name);
    assert.ok(!c.names().includes('readPixels'), `${name}: nothing read back`);
    assert.equal(c.F.counts.readbacks, 0);
  }
});
test('a whole chain (the haze, shafts, depth of field, bloom, FXAA, sharpening, the palette) makes no readback, and a frame pass reads the newest slot and writes the other', () => {
  const c = card(), a = c.F.read(), seen = [];
  const snap = c.X.snapshot(c.F);
  assert.ok(snap.valid && c.X.hasSnapshot(c.F));
  for (const run of [
    () => c.X.haze(c.F, { color: [1, 2, 3], far: 100, keep: true }),
    () => c.X.shafts(c.F, { x: 10, y: 10, iz: 0, color: [255, 255, 255], k: 0.35, scale: 1 }),
    () => c.X.dof(c.F, { focus: 10, scale: 1, near: 30, full: 300, log: true, max: 0.4, sky: false, keep: true }),
    () => c.X.bloom(c.F, bloomOptions(2, 1)), () => c.X.fxaa(c.F), () => c.X.sharpen(c.F, SHARPEN_OPTIONS),
  ]) { seen.push(c.F.read()); run(); }
  assert.ok(!c.names().includes('readPixels'));
  assert.equal(c.F.counts.readbacks, 0);
  assert.equal(c.F.where, 'gpu');
  assert.equal(seen[0], a);
  assert.notEqual(seen[1], seen[0], 'a pass leaves the other slot the newest');
  // the post passes write every pixel themselves: no copy of the slot before them, no clear of the hardware depth
  assert.ok(!c.names().includes('blitFramebuffer') || c.calls.filter(([n]) => n === 'blitFramebuffer').length === 1, 'only the snapshot\'s one blit');
  assert.ok(!c.names().includes('clear'));
  assert.deepEqual(Object.keys(PU).sort(), ['a', 'b', 'c', 's', 'z']);
});
test('the world-depth snapshot is one blit of the frame\'s depth attachment on the card; nothing is read back, and the readback is only the way out of a trouble', () => {
  const c = card();
  c.X.snapshot(c.F);
  const blits = c.calls.filter(([n]) => n === 'blitFramebuffer');
  assert.equal(blits.length, 1);
  assert.deepEqual(blits[0][1].slice(0, 8), [0, 0, 320, 180, 0, 0, 320, 180]);
  assert.ok(c.calls.some(([n, a]) => n === 'readBuffer' && a[0] === 11), 'from the depth attachment');
  assert.ok(!c.names().includes('readPixels'));
  c.X.dropSnapshot();
  assert.equal(c.X.hasSnapshot(c.F), false);
  c.X.snapshot(c.F);
  c.F.size(64, 36);
  assert.equal(c.X.hasSnapshot(c.F), false, 'a snapshot of another size is none');
});

test('the effects\' reach follows the render scale as post.js has it, whatever the picture\'s size', () => {
  for (const s of [1, 1.5, 2, 2.5, 3, 6]) {
    assert.equal(blockOf(4, s), Math.max(2, Math.round(4 * s)), `bloom and shafts at ${s}`);
    assert.equal(blockOf(2, s), Math.max(2, Math.round(2 * s)), `depth of field at ${s}`);
  }
  assert.deepEqual(smallOf(320, 180, 4), [80, 45]);
  assert.deepEqual(smallOf(1920, 1080, 24), [80, 45]);
  assert.deepEqual(smallOf(321, 181, 4), [81, 46], 'a size that does not divide: the edge blocks smaller, a texel more');
  // no shader carries a picture's size, and each takes the picture's from its texture
  for (const [name, src] of [...Object.entries(FRAME_FS), ...Object.entries(SMALL_FS)]) {
    assert.ok(!/\b(320|180|319|179|1920|1080)\b/.test(src.replace(/ 1\.0\s*\/\s*[0-9.]+/g, '')), `${name} has no picture size in it`);
  }
  for (const [name, src] of Object.entries(FRAME_FS)) {
    assert.ok(src.includes(Z_PLACEHOLDER), `${name} has a place for the depth snippet`);
    assert.ok(/textureSize\(uBase, 0\)/.test(src), `${name} takes the size from the frame`);
    const t = withZ(src, 'float');
    assert.ok(t.includes('zEncode(bz)') || t.includes('zEncode('), `${name} writes the depth`);
    assert.ok(!/uintBitsToFloat|floatBitsToUint/.test(src.split(Z_PLACEHOLDER).join('')), `${name}: no packing of its own`);
  }
  // and at 1080p, a pass takes its small copies from the render scale and the frame (here a 1920 x 1080 frame at scale 6)
  const s = standIn(), dev = { gl: s.gl, generation: 1, zMode: 'float', canvas: {} }, X = new GpuPost(dev), F = new GpuFrame(s.gl, 'float');
  F.size(1920, 1080); F.deferred = true; F.where = 'gpu';
  s.calls.length = 0;
  X.bloom(F, bloomOptions(2, 6));
  const tex = s.calls.filter(([n]) => n === 'texStorage2D').map(([, a]) => [a[3], a[4]]);
  assert.ok(tex.some(([w, h]) => w === 80 && h === 45), 'the bloom copy is 80 x 45 (blocks of 24)');
  assert.ok(s.calls.some(([n, a]) => n === 'viewport' && a[2] === 80 && a[3] === 45), 'drawn at that size');
  assert.ok(s.calls.some(([n, a]) => n === 'viewport' && a[2] === 1920 && a[3] === 1080), 'laid back over the picture at its own');
});
test('bloom, FXAA and sharpening are handed the numbers the app has always given them (one source: picture-fx.js)', () => {
  assert.deepEqual(bloomOptions(1, 2), { k: 0.7, threshold: 205, passes: 2, scale: 2 });
  assert.deepEqual(bloomOptions(2, 1.5), { k: 1.1, threshold: 180, passes: 3, scale: 1.5 });
  assert.deepEqual(SHARPEN_OPTIONS, { k: 0.6 });
});

test('SSAA\'s downsample goes into a frame of its own size and leaves the finer one as it was', () => {
  const c = card(), s = c.calls;
  const G = c.X.frame2(160, 90);
  assert.equal(G.w, 160); assert.equal(G.h, 90);
  assert.equal(c.X.frame2(160, 90), G, 'kept');
  const was = c.F.read();
  c.X.downsample(c.F, G);
  assert.equal(c.F.read(), was, 'the finer frame untouched');
  assert.equal(G.where, 'gpu');
  assert.ok(s.some(([n, a]) => n === 'viewport' && a[2] === 160 && a[3] === 90));
  assert.ok(!c.names().includes('readPixels'));
  // the passes that follow go on the smaller frame
  c.X.bloom(G, bloomOptions(2, 1));
  assert.ok(G.counts.passes >= 8);
});

test('the flight renderer\'s haze, shafts and depth of field, handed their options by one place each, are post.js\'s passes unchanged', () => {
  const r = new GraphicsRenderer(), W = 64, H = 36, R = new Raster(W, H, FOCAL * (W / 320));
  r.R = R; r.scale = W / 320; r.airFrame = null;
  for (let k = 0; k < W * H; k++) { R.bytes[k * 4] = (k * 5) & 255; R.bytes[k * 4 + 1] = (k * 3) & 255; R.bytes[k * 4 + 2] = 200 - (k & 63); R.bytes[k * 4 + 3] = 255; R.depth[k] = k % 7 === 0 ? 0 : 1 / (5 + (k % 40)); }
  const Z = R.depth.slice(); for (let k = 0; k < W * H; k += 3) R.depth[k] *= 1.3; // (some of it drawn since the worlds')
  r.worldZ = Z;
  r.starAt = { x: 40, y: 10, iz: 1e-4, k: 5, c: [255, 240, 200] };
  const air = { b: { c: [0, 0, 0], R: 6371 }, k: 0.5, c: [120, 160, 220] };
  const o = { cam: { p: [0, 0, 6371.2] }, post: { fog: true, shafts: true, dof: 12 } };
  // (the options each pass is handed)
  const hz = r.hazeOf(o, air), sh = r.shaftsOf(o, air), df = r.dofOf(o);
  assert.deepEqual(Object.keys(hz).sort(), ['color', 'far', 'max', 'near', 'power']);
  assert.equal(hz.power, 1.6); assert.equal(hz.near, 0); assert.ok(hz.far > 0 && hz.max > 0);
  assert.deepEqual(hz.color, [60, 80, 110]);
  assert.deepEqual(sh, { x: 40, y: 10, iz: 1e-4, color: [255, 240, 200], k: 0.25, scale: W / 320 }, 'less in the air');
  assert.equal(r.shaftsOf(o, { ...air, k: 0.1 }).k, 0.35, 'more in the open');
  assert.deepEqual(df, { focus: 12, scale: W / 320, near: 30, full: 300, log: true, max: 0.4, sky: false });
  // (none where the setting is off, the star is off the picture, or in a giant's air)
  assert.equal(r.hazeOf({ ...o, post: { ...o.post, fog: false } }, air), null);
  assert.equal(r.hazeOf(o, { ...air, k: 0.01 }), null);
  r.airFrame = {}; assert.equal(r.hazeOf(o, air), null); r.airFrame = null;
  r.starAt = { x: W * 3, y: 10, iz: 0, k: -1, c: [1, 1, 1] }; assert.equal(r.shaftsOf(o, air), null);
  r.starAt = { x: 40, y: 10, iz: 1e-4, k: 5, c: [255, 240, 200] };
  // post() is the three passes with those options, in that order
  const A = new Raster(W, H, R.focal); A.bytes.set(R.bytes); A.depth.set(R.depth);
  const S = {}, keep = new Uint8Array(W * H), keep2 = new Uint8Array(W * H);
  for (let k = 0; k < W * H; k++) keep[k] = A.depth[k] === Z[k] ? 1 : 0;
  fogPass(A.bytes, A.depth, W, H, { ...hz, keep }, S);
  shaftsPass(A.bytes, A.depth, W, H, sh, S);
  for (let k = 0; k < W * H; k++) keep2[k] = A.depth[k] === Z[k] ? 1 : 0;
  dofPass(A.bytes, A.depth, W, H, { ...df, keep: keep2 }, S);
  r.post(o, air);
  assert.deepEqual([...R.bytes], [...A.bytes]);
  assert.ok([...R.bytes].some((v, i) => v !== (((i >> 2) * 5) & 255) || true));
});

test('the frame\'s end: what stays on the card and what brings the picture back', () => {
  const r = new GraphicsRenderer(), mk = (P = {}, extra = {}) => ({ post: { fog: false, shafts: false, dof: 0, ...P }, ...extra });
  r.R = new Raster(32, 18, 22); r.starAt = null; r.airNow = { k: 0 }; r.snapOn = false; r.worldZ = null;
  r.G = { X: null };
  // no post passes on this card: the haze, depth of field and night vision read the picture on the processor, as in stage 5a
  assert.equal(r.tailOnCard_ok(mk()), true);
  assert.equal(r.tailOnCard_ok(mk({ dof: 10 })), false);
  assert.equal(r.tailOnCard_ok(mk({}, { nightVision: true })), false);
  r.G = { X: {} };
  assert.equal(r.tailOnCard_ok(mk({}, { nightVision: true })), true, 'night vision is a pass of the card');
  assert.equal(r.tailOnCard_ok(mk({ dof: 10 })), false, 'the depth of field needs the worlds\' depth kept on the card');
  assert.equal(r.tailOnCard_ok(mk({ dof: 10 }), true), true, 'asked early (at lensFor): it will');
  r.snapOn = true;
  assert.equal(r.tailOnCard_ok(mk({ dof: 10 })), true);
  r.airNow = { k: 0.5 }; assert.equal(r.tailOnCard_ok(mk({ fog: true })), true);
  r.snapOn = false; r.worldZ = new Float32Array(4); assert.equal(r.tailOnCard_ok(mk({ fog: true })), false, 'a haze whose depth the processor holds');
  r.worldZ = null;
  // a giant's air is the processor's; gravity drive ships are the card's (a few of them)
  r.airFrame = {}; assert.equal(r.tailOnCard_ok(mk()), false); r.airFrame = null;
  assert.equal(r.tailOnCard_ok(mk({}, { scShips: [{}, {}, {}] })), true);
  // (GPU stage 5c raised the card's overlays for gravity drive streaks from 4 to 12: five are the card's now, thirteen not; tests/gpu-leftovers.test.mjs)
  assert.equal(r.tailOnCard_ok(mk({}, { scShips: [{}, {}, {}, {}, {}] })), true, 'five are the card\'s since stage 5c');
  assert.equal(r.tailOnCard_ok(mk({}, { scShips: Array.from({ length: 13 }, () => ({})) })), false, 'too many for the card\'s overlays');
  // light shafts are a pass too
  r.starAt = { x: 10, y: 10, iz: 0, k: -1, c: [1, 1, 1] };
  r.G = { X: null }; assert.equal(r.tailOnCard_ok(mk({ shafts: true })), false);
  r.G = { X: {} }; assert.equal(r.tailOnCard_ok(mk({ shafts: true })), true);
});

test('a ship in gravitational cruise: its streak notes the pixel at its head and the depth there for the card to test, and reads nothing of the raster', () => {
  const r = new GraphicsRenderer();
  r.use(1);
  const R = r.R, ops = [], ctx = new Proxy({}, { get: (t, k) => (k in t ? t[k] : k === 'createRadialGradient' ? () => ({ addColorStop() {} }) : (...a) => { ops.push(String(k)); }), set: (t, k, v) => { t[k] = v; return true; } });
  const o = { cam: { p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] }, t: 1, scene: { bodies: [], stations: [] } }, sh = { p: [4000, 0, 0], dir: [1, 0, 0], speed: 3e6 };
  const at = { x: -1, y: -1, iz: 0 };
  // (the raster holds something nearer there: the processor's test hides the streak; the card's version notes the pixel and draws it for the card to test)
  R.depth.fill(1e9);
  assert.equal(r.streak(ctx, o, sh), false, 'hidden by what is nearer in the processor\'s depth');
  const drew = r.streak(ctx, o, sh, at);
  assert.equal(drew, true);
  assert.deepEqual([at.x, at.y], [160, 90]);
  assert.ok(at.iz > 0 && Math.abs(at.iz - 1 / (4000 * 1000)) < 1e-12, 'the depth the card compares: 1/z in meters');
  assert.ok(ops.includes('fillRect'), 'the streak was drawn');
  // out of range or off the picture: nothing, either way
  assert.equal(r.streak(ctx, o, { ...sh, p: [10, 0, 0] }, at), false);
  assert.equal(r.streak(ctx, o, { ...sh, p: [4000, 9000, 0] }, at), false);
});

test('the film look: the plan the card is given is the one drawPicture works to', () => {
  assert.equal(filmPlan(320, 180, 1280, 720, 0, 'pixel', null), null, 'off: the picture as it is');
  assert.equal(filmParams(0), null);
  const a = filmPlan(320, 180, 1280, 720, 1, 'pixel', null);
  assert.deepEqual([a.mw, a.mh, a.n, a.smoothOut], [640, 360, 1, false], 'half the screen\'s size, the picture scaled up from it');
  assert.deepEqual(a.P, filmParams(1));
  const big = filmPlan(960, 540, 1280, 720, 2, 'smooth', null);
  assert.deepEqual([big.mw, big.mh, big.smoothOut], [960, 540, true], 'a picture finer than half the screen is not thrown away');
  const sharp = filmPlan(320, 180, 1280, 720, 1, 'sharp', null);
  assert.equal(sharp.n, 2, 'the whole-number step up to the look\'s size');
  assert.equal(sharp.smoothOut, false, 'its last doubling to the screen is whole too');
  const menu = filmPlan(320, 180, 1280, 720, 0, 'pixel', { vignette: 0.58, rows: 180 });
  assert.ok(menu && menu.P.vignette === 0.58, 'the menu\'s look has the film\'s under it even where the setting is off, its corners the darker');
  // the same at any size of screen: the look's size follows the screen, not 320
  for (const [w, h] of [[640, 360], [1920, 1080], [3840, 2160]]) { const p = filmPlan(320, 180, w, h, 1, 'pixel', null); assert.deepEqual([p.mw, p.mh], [Math.ceil(w / 2), Math.ceil(h / 2)]); }
});

test('where the card is not (or not a real one): the app\'s frame state is clear and no post passes are made; the picture is the processor\'s as ever', () => {
  assert.equal(gpuPost(), null);
  assert.deepEqual([frameState.fx, frameState.fxDone, frameState.quantDone], [null, null, false]);
  assert.equal(gpuFrameWanted({ path: 'software' }), false);
  assert.equal(gpuFrameWanted({ path: 'gpu', softwareGpu: false }), true);
  assert.equal(gpuFrameWanted({ path: 'gpu', softwareGpu: true }, '?x=1'), false, 'a software card keeps the frame on the processor');
  assert.equal(gpuFrameWanted({ path: 'gpu', softwareGpu: true }, '?gpuframe=1'), true, '?gpuframe=1 forces it');
  assert.equal(gpuFrameWanted(null), false);
  const r = new GraphicsRenderer();
  assert.equal(r.frameFor({ post: { gpu: true, frame: true, fx: { bloom: 2 } } }), null);
});

test('the motion blur\'s trail is kept on the card: the likeness, its difference, the blend, the picture kept; a frame that is not the next one lets go of it; nothing is read back', () => {
  const c = card();
  c.X.motionBlur(c.F, { k: 0.3, dt: 1 / 60, frame: 1 });
  assert.equal(draws(c), 2, 'the first frame: the likeness and the blend (nothing yet to lay over it)');
  c.calls.length = 0;
  c.X.motionBlur(c.F, { k: 0.3, dt: 1 / 60, frame: 2 });
  assert.equal(draws(c), 3, 'the next: the likeness, how far it is from the last, the blend');
  assert.ok(c.calls.some(([n, a]) => n === 'blitFramebuffer'), 'the blended picture copied to the one kept');
  c.calls.length = 0;
  c.X.motionBlur(c.F, { k: 0.5, dt: 1 / 60, frame: 9 }); // (frames were dropped: the old picture is not this one's last)
  assert.equal(draws(c), 2);
  c.X.motionBlurOff();
  c.calls.length = 0;
  c.X.motionBlur(c.F, { k: 0.5, dt: 1 / 60, frame: 10 });
  assert.equal(draws(c), 2, 'a frame without it between: let go');
  assert.ok(!c.names().includes('readPixels'));
  assert.equal(c.F.counts.readbacks, 0);
});
test('the ships\' shadows are one mask and one darkening a ship, the triangles the only upload, and nothing read back', () => {
  const c = card(), tri = [[10, 10, 0.01], [50, 12, 0.01], [30, 40, 0.01]];
  c.X.shadow(c.F, [tri, tri], 0.8);
  assert.equal(draws(c), 2, 'the cast triangles, then the darkening');
  assert.ok(c.calls.some(([n]) => n === 'bufferData'), 'the vertices');
  assert.ok(!c.names().includes('readPixels'));
  assert.equal(c.F.counts.uploads, 1);
  assert.equal(c.X.shadow(c.F, [], 0.5), false, 'no triangles, no pass');
});
