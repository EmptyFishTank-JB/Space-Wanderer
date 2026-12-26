// GPU-everything (docs/gpu-everything/README.md): the audit's counters and verdict (tools/gpu-audit-lib.mjs: its probe run here on stand-in browser objects), the Beetle's aft camera
// tile when the card draws its picture (roverscreens.js rearCard: the key where the picture shows, the label, drawn once), the frame lent to a second view (frame.js withFrame),
// the feed-tile key's agreement between the tile and the card's pass, and the ground's lamps picked instead of refused (gpu-ground.js nearestLamps).
import test from 'node:test';
import assert from 'node:assert/strict';
import { auditProbe, auditVerdict, auditSummary, auditTable } from '../tools/gpu-audit-lib.mjs';
import { newRoverScreens, drawRoverScreens, FEED_KEY } from '../src/flight/roverscreens.js';
import { FEED_KEY_ALPHA } from '../src/flight/gpu-models-draw.js';
import { frameOf, withFrame, GpuFrame } from '../src/render/gpu/frame.js';
import { nearestLamps, MAX_LAMPS, planGround } from '../src/flight/gpu-ground.js';

/** The probe installed on stand-ins for the browser's objects: a WebGL2 context, the two kinds of 2D context, canvases, requestAnimationFrame (ticked by hand). */
function fakePage() {
  const saved = {};
  const keys = ['window', 'WebGL2RenderingContext', 'WebGLRenderingContext', 'CanvasRenderingContext2D', 'OffscreenCanvasRenderingContext2D', 'HTMLCanvasElement', 'OffscreenCanvas'];
  for (const k of keys) saved[k] = globalThis[k];
  class GL { readPixels() {} }
  class C2 { constructor(canvas) { this.canvas = canvas; } getImageData(x, y, w, h) { return { width: w, height: h }; } drawImage() {} }
  class Canvas { constructor(w = 320, h = 180) { this.width = w; this.height = h; } getContext(kind) { return kind === '2d' ? new C2(this) : new GL(); } }
  const queue = [];
  const win = { requestAnimationFrame: (cb) => queue.push(cb) };
  Object.assign(globalThis, { window: win, WebGL2RenderingContext: GL, WebGLRenderingContext: undefined, CanvasRenderingContext2D: C2, OffscreenCanvasRenderingContext2D: undefined, HTMLCanvasElement: Canvas, OffscreenCanvas: undefined });
  auditProbe();
  let ts = 0;
  const tick = (fn) => { ts += 16; win.requestAnimationFrame(() => fn()); const q = queue.splice(0); for (const cb of q) cb(ts); };
  const restore = () => { for (const k of keys) globalThis[k] = saved[k]; };
  return { win, Canvas, tick, restore };
}

test('the audit\'s probe counts readPixels, a readback of a canvas the card may hold and the card\'s picture copied into a processor canvas, frame by frame', () => {
  const P = fakePage();
  try {
    const A = P.win.__audit, glc = new P.Canvas(), gl = glc.getContext('webgl2');
    const cpu = new P.Canvas(), cpuCtx = cpu.getContext('2d', { willReadFrequently: true });
    const gpu = new P.Canvas(80, 45), gpuCtx = gpu.getContext('2d');
    A.start();
    P.tick(() => {}); // (a clean frame)
    P.tick(() => { gl.readPixels(0, 0, 1, 1); gl.readPixels(0, 0, 1, 1); }); // (the frame brought back: readPixels 2)
    P.tick(() => { gpuCtx.getImageData(0, 0, 80, 45); }); // (the aft camera's picture read for its tile)
    P.tick(() => { cpuCtx.drawImage(glc, 0, 0); cpuCtx.getImageData(0, 0, 320, 180); }); // (the card's picture copied to the processor's canvas for its effects: one readback; reading that canvas is its own memory)
    P.tick(() => { gpuCtx.drawImage(glc, 0, 0); }); // (the card's picture on a canvas the browser may keep on the card: no readback)
    P.tick(() => {});
    const frames = A.stop();
    assert.equal(frames.length, 6);
    assert.deepEqual(frames.map((f) => f.rp), [0, 2, 0, 0, 0, 0]);
    assert.deepEqual(frames.map((f) => f.rb), [0, 0, 1, 1, 0, 0]);
    assert.equal(frames[3].cpuReads, 1);
    assert.equal(frames[2].rbPx, 80 * 45);
    const v = auditVerdict(frames);
    assert.equal(v.ok, false); assert.equal(v.readPixelsFrames, 1); assert.equal(v.readbackFrames, 2);
    assert.equal(v.perFrame.readPixels.max, 2);
    // (counting off: nothing recorded)
    P.tick(() => gl.readPixels(0, 0, 1, 1));
    assert.equal(A.frames.length, 6);
  } finally { P.restore(); }
});

test('auditVerdict, auditSummary and auditTable: a view passes only with frames and none read back; one view failing or not set up fails the run', () => {
  const clean = Array.from({ length: 5 }, () => ({ rp: 0, rb: 0, why: {}, game: { readbacks: 0, readPixels: 0, pictures: 0, sent: '', syncs: '' } }));
  const ok = auditVerdict(clean);
  assert.equal(ok.ok, true); assert.equal(ok.frames, 5); assert.equal(ok.game.frames, 5);
  assert.equal(auditVerdict([]).ok, false, 'no frame is no pass');
  const bad = auditVerdict([...clean, { rp: 2, rb: 0, why: { 'readPixels render/gpu/frame.js:303': 2 }, game: { readbacks: 1, readPixels: 2, pictures: 0, sent: '', syncs: 'sea' } }]);
  assert.equal(bad.ok, false); assert.deepEqual(bad.why[0], ['readPixels render/gpu/frame.js:303', 2]); assert.deepEqual(bad.game.syncs, ['sea']);
  assert.match(auditSummary([{ id: 'flight', verdict: ok }, { id: 'bridge', verdict: ok }]), /^GPU AUDIT: PASS \(2 views, 10 frames, 0 with readPixels, 0 with a readback\)$/);
  assert.match(auditSummary([{ id: 'flight', verdict: ok }, { id: 'sea', verdict: bad }]), /GPU AUDIT: FAIL .*failing: sea/);
  assert.match(auditSummary([{ id: 'flight', verdict: ok }, { id: 'concourse', verdict: null, error: 'x' }]), /FAIL.*failing: concourse/);
  const t = auditTable([{ id: 'flight', verdict: ok }, { id: 'sea', verdict: bad }, { id: 'concourse', verdict: null, error: 'no station' }]);
  assert.match(t, /\| flight \| PASS \| 5 \|/); assert.match(t, /\| sea \| FAIL \| 6 \| 2 \/ 0\.33 \|/); assert.match(t, /\| concourse \| NOT SET UP \|.*no station/);
});

test('the aft camera\'s tile with the card\'s picture: the key where the picture shows, the label over it, drawn once (no texture sent again at the tiles\' rate)', () => {
  const S = newRoverScreens(null, 'classic', {});
  const d = { speed: 3, top: 25, hull: 1, pips: [4, 4, 4], steer: 0, travel: [0, 0, 0, 0, 0, 0], scan: [], lift: null, t: 0 };
  drawRoverScreens(S, { ...d, rearCard: true });
  const T = S.tex.aft_camera, keyed = T.data.filter((x) => x === FEED_KEY).length;
  assert.ok(keyed > T.w * T.h * 0.8, 'most of the tile shows the picture');
  assert.ok(T.data.some((x) => x >>> 24 === 255), 'the label is drawn, opaque');
  assert.equal(FEED_KEY >>> 24, FEED_KEY_ALPHA, 'the tile\'s key is the alpha the card\'s pass looks for');
  const rev = T.rev;
  drawRoverScreens(S, { ...d, rearCard: true, t: 0.5 });
  assert.equal(T.rev, rev, 'not drawn again while the card draws the picture');
  // (the processor's picture again: drawn at the tiles' rate, its texels the picture's)
  drawRoverScreens(S, { ...d, rear: { w: 2, h: 1, data: new Uint8ClampedArray([10, 20, 30, 255, 40, 50, 60, 255]) }, t: 1 });
  assert.ok(T.rev > rev);
  assert.equal(T.data.filter((x) => x === FEED_KEY).length, 0);
  assert.equal(T.data[T.w * (T.h - 1)], ((255 << 24) | (30 << 16) | (20 << 8) | 10) >>> 0); // (the bottom row's first texel: the picture's first pixel, the label is at the top)
});

test('withFrame lends a frame to every pass that asks frameOf for the device, for its own card generation only, and gives the shared one back after', () => {
  const dev = { gl: null, zMode: 'float', colorMode: 'ldr', generation: 3 };
  const shared = frameOf(dev), mine = new GpuFrame(null, 'float', 'ldr');
  mine.gen = 3;
  assert.equal(withFrame(dev, mine, () => frameOf(dev)), mine);
  assert.equal(frameOf(dev), shared);
  const other = { ...dev };
  assert.notEqual(withFrame(dev, mine, () => frameOf(other)), mine, 'another device keeps its own');
  mine.gen = 2;
  assert.equal(withFrame(dev, mine, () => frameOf(dev)), shared, 'a frame of a lost card\'s generation is not lent');
  assert.throws(() => withFrame(dev, mine, () => { throw new Error('x'); }));
  assert.equal(frameOf(dev), shared, 'given back after a throw');
});

test('nearestLamps: the block\'s lamps are the pools nearest the eye, in their order; more lamps no longer refuse the card\'s ground', () => {
  const L = (x, range) => ({ p: [x, 0, 0], d: [0, 0, -1], range, k: 1 });
  const few = [L(10, 5), L(20, 5)];
  assert.equal(nearestLamps(few), few);
  const many = [L(400, 8), L(5, 150), ...Array.from({ length: 10 }, (_, i) => L(20 + i * 30, 8))];
  const got = nearestLamps(many);
  assert.equal(got.length, MAX_LAMPS);
  assert.ok(got.includes(many[1]), 'the headlight, whose pool is round the eye');
  assert.ok(!got.includes(many[0]), 'the farthest pool left out');
  assert.deepEqual(got.map((l) => many.indexOf(l)), [...got.map((l) => many.indexOf(l))].sort((a, b) => a - b), 'in the order given');
  assert.match(planGround({ body: { relief: true }, grids: [], eyeB: [0, 0, 1], lamps: many }).reason, /lamps/, 'the plan still refuses more than it holds');
  assert.equal(planGround({ body: { relief: true }, grids: [], eyeB: [0, 0, 1], lamps: got }).ok, true);
});
