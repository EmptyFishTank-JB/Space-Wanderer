// The galaxy map on the card as ONE frame (render/gpu/mapgeo-gl.js, panels.js drawGalaxy): the geometry's passes and the bubbles'
// picture laid in one canvas in the layers' order and put into the map's context with a single drawImage (it was a drawImage a
// pass, eight or more a frame, each a copy of a whole WebGL canvas and a readback where the 2D canvas is on the processor); the
// benchmark's GPU time (dev/benchmark-gpu.js: one timer query round each command) and its counts; and the map card's opt-in
// (panels.js MAP_GPU). The card is a stand-in WebGL2 that logs its calls: Node has no card, but the real code runs on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drawGalaxy, setMapGpu, MAP_GPU, geoStats } from '../src/flight/panels.js';
import { mapView, microTier } from '../src/flight/galview.js';
import { resetGpuGeo, setGpuGeoForTest } from '../src/render/gpu/mapgeo-gl.js';
import { resetGpuBubbles } from '../src/render/gpu/bubbles-gl.js';
import { live as gfxLive } from '../src/render/graphics.js';
import { tap, syncCards, takeFrame, compositeCounter, resolveQueries, resetTaps } from '../dev/benchmark-gpu.js';
import { bkNum } from '../dev/benchmark-report.js';

// ───────── a stand-in WebGL2 that logs what the map does to it ─────────
const GL_LOG = [];
function fakeGl() {
  let program = 0, programs = 0;
  const own = {
    isContextLost: () => false, getShaderParameter: () => true, getProgramParameter: () => true, getShaderInfoLog: () => '', getProgramInfoLog: () => '',
    getParameter: () => 2048, getExtension: () => null, getAttribLocation: () => 0, getUniformLocation: () => ({}), checkFramebufferStatus: () => 36053,
    createProgram: () => ({ n: ++programs }), createShader: () => ({}), createTexture: () => ({}), createBuffer: () => ({}), createVertexArray: () => ({}), createFramebuffer: () => ({}),
    useProgram: (p) => { program = p ? p.n : 0; },
    drawArraysInstanced: () => GL_LOG.push(`geo:${program}`), drawArrays: () => GL_LOG.push(`tri:${program}`),
    readPixels: () => GL_LOG.push('readPixels'), finish: () => GL_LOG.push('finish'),
    bufferSubData: () => GL_LOG.push('upload'), bufferData: () => {}, clear: () => GL_LOG.push('clear'),
  };
  return new Proxy(own, { get: (o, k) => (k in o ? o[k] : typeof k === 'string' && /^[A-Z0-9_]+$/.test(k) ? 1 : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
}
const GL = fakeGl();
// (any canvas Node is asked for: a 2D context if that is asked of it; the one that is asked for WebGL2 is the card's, and is named so)
globalThis.OffscreenCanvas = class { constructor(w = 0, h = 0) { this.name = 'canvas'; this.width = w; this.height = h; this.log = []; }
  addEventListener() {}
  getContext(kind) { if (kind === 'webgl2') { this.name = 'card'; return GL; } return (this.cx ||= ctx2d(this.log)); } };
/** A 2D context that does what the map asks and logs its drawImage by what is drawn. */
function ctx2d(log) {
  const t = { fillStyle: '', strokeStyle: '', lineWidth: 1, globalCompositeOperation: 'source-over', imageSmoothingEnabled: false, fillRect() {}, getTransform: () => ({ a: 1, e: 0, f: 0 }), measureText: () => ({ width: 0 }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {}, canvas: { name: 'view' },
    drawImage(c) { log.push(c && c.name ? c.name : 'image'); } };
  return new Proxy(t, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
}
const TOPS = [];
globalThis.document = { createElement: () => { const log = []; const c = { name: 'canvas', width: 0, height: 0, log }; c.getContext = () => (c.cx ||= ctx2d(log)); TOPS.push(c); return c; } };

function mapFrame() {
  const mk = (id, pos) => ({ id, pos, cls: 'G', color: [255, 181, 108], d: 5, fuel: 0.1, reach: true, inhabited: true, faction: 'meridian', pop: 2e6, station: false, scoop: false, name: id.toUpperCase(), lines: null, raw: {}, vis: 1 });
  const stars = [mk('up', [2, 1, 4]), mk('down', [-3, -2, -5]), mk('far', [6, -4, 1])];
  const ui = { cam: { focus: [2, 1, 0], yaw: 0.45, pitch: 0.55, dist: 14, drop: 1 }, sel: 0 }, v = mapView(ui.cam, { w: 426, h: 240 });
  const gal = { here: { name: 'Home', pos: [0, 0, 0] }, hereShown: true, stars, range: 8, fuelRange: 6, filter: '', shown: 3, route: { from: { pos: [0, 0, 0] }, stops: [{ id: 'up', pos: [2, 1, 4], done: false, fueled: true }], mode: 'economical', name: 'Up', jumps: 1, ly: 5, runsOutAt: -1 }, lanes: [[stars[0], stars[1]]], preview: null, t: 1, marks: [], bubbles: true,
    mw: { view: v, tier: microTier(ui.cam.dist), planeZ: v.planeZ, macro: 0, stems: 1, marker: 'foot', laneA: 1, marks: [], loading: false } };
  return { gal, ui };
}

test('one map frame on the card: ONE drawImage of the card\'s canvas into the map\'s context, no readPixels, one upload, whatever the number of passes', () => {
  const was = gfxLive.renderer;
  gfxLive.renderer = { path: 'gpu', reason: 'setting', softwareGpu: false, gpu: 'a card' };
  setMapGpu(true); resetGpuGeo(); resetGpuBubbles(); setGpuGeoForTest(undefined);
  try {
    const { gal, ui } = mapFrame(), log = [];
    for (let i = 0; i < 3; i++) {
      log.length = 0; GL_LOG.length = 0; TOPS.length = 0;
      if (i) { ui.cam.sightT -= 200; ui.cam.yaw += 0.01; }
      drawGalaxy(ctx2d(log), gal, ui, null, null, { w: 426, h: 240 });
      assert.equal(geoStats.gpu, true, 'the card drew the geometry');
      assert.ok(geoStats.passes >= 4, `the passes are many (${geoStats.passes}): the point is that they are one composite`);
      assert.equal(log.filter((x) => x === 'card').length, 1, `frame ${i}: one drawImage of the card's canvas (${log.join(' ')})`);
      assert.equal(geoStats.composites, 1);
      assert.equal(GL_LOG.filter((x) => x === 'readPixels').length, 0, 'nothing is read back from the card');
      assert.ok(GL_LOG.filter((x) => x === 'upload').length <= 1, 'the frame\'s instances are uploaded once');
      assert.equal(geoStats.replayed, 0);
    }
  } finally { gfxLive.renderer = was; setMapGpu(false); }
});

test('the layer order: the processor\'s picture under, the card\'s frame (grid, stars, rings, THEN the bubbles, then the route and arrows), then the labels and panels over', () => {
  const was = gfxLive.renderer;
  gfxLive.renderer = { path: 'gpu', reason: 'setting', softwareGpu: false, gpu: 'a card' };
  setMapGpu(true); resetGpuGeo(); resetGpuBubbles(); setGpuGeoForTest(undefined);
  try {
    const { gal, ui } = mapFrame(), log = [];
    gal.territory = 'bubbles'; // (this is the bubbles' layering; the map's default territory is the haze now, which has its own test: galmap-haze.test.mjs)
    for (let i = 0; i < 2; i++) { log.length = 0; GL_LOG.length = 0; TOPS.length = 0; if (i) { ui.cam.sightT -= 200; ui.cam.yaw += 0.02; } drawGalaxy(ctx2d(log), gal, ui, null, null, { w: 426, h: 240 }); }
    // the card's draws, in the order they ran: the bubbles' rays drawn to their own picture while the map is drawn (before the frame is
    // presented), then the frame: the geometry's draws with the bubbles' picture (a blit) among them
    const draws = GL_LOG.filter((x) => /^(geo|tri):/.test(x)), firstGeo = draws.findIndex((x) => x.startsWith('geo:'));
    assert.ok(firstGeo === 3 && draws.slice(0, 3).every((x) => x.startsWith('tri:')), `the rays first, on the picture's own texture (${draws.join(' ')})`); // (edited for stage 4, docs/galaxy-map/gpu-stage4.md: the card bins the bubbles itself first, a pass for the boxes and one for the tiles' bits, then the rays)
    const blit = draws.findIndex((x, k) => k > firstGeo && x.startsWith('tri:'));
    assert.ok(blit > firstGeo + 1, `the bubbles' picture is laid after the grid, the stems and the stars' passes (${draws.join(' ')})`);
    assert.ok(draws.slice(firstGeo, blit).every((x) => x.startsWith('geo:')) && draws.slice(blit + 1).length >= 1 && draws.slice(blit + 1).every((x) => x.startsWith('geo:')), 'geometry before it (grid, stems, stars, rings) and after it (the route, the pick, the arrows)');
    assert.equal(draws.filter((x) => x.startsWith('tri:')).length, 4, 'the boxes, the bits and the rays once, the picture laid once'); // (edited for stage 4: the two binning passes before the rays)
    // the 2D: the card's frame is put on the picture after the picture's own drawing and before the layer of labels (a canvas of its own)
    const iCard = log.indexOf('card');
    assert.ok(iCard >= 0 && iCard === log.length - 1, `the card's frame last: the labels and panels are in it (${log.join(' ')})`); // (edited for stage 3, docs/galaxy-map/gpu-stage3.md: the labels' layer is recorded into the card's frame, so no 2D layer is laid over it)
    assert.ok(log.slice(iCard + 1).every((x) => x !== 'image'), 'no picture of the processor\'s over the card\'s frame');
  } finally { gfxLive.renderer = was; setMapGpu(false); }
});

test('MAP_GPU: opt-in; the map\'s card is not asked for while it is off, whatever the RENDERER row says', async () => {
  const was = gfxLive.renderer;
  gfxLive.renderer = { path: 'gpu', reason: 'setting', softwareGpu: false, gpu: 'a card' };
  let asked = 0;
  setGpuGeoForTest({ begin() { asked++; return null; } });
  try {
    setMapGpu(false);
    assert.equal(MAP_GPU, false);
    const { gal, ui } = mapFrame();
    gal.bubbles = false;
    drawGalaxy(ctx2d([]), gal, ui, null, null, { w: 426, h: 240 });
    assert.equal(asked, 0, 'RENDERER on GPU, the map not opted in: the processor draws it');
    setMapGpu(true);
    drawGalaxy(ctx2d([]), gal, ui, null, null, { w: 426, h: 240 });
    assert.equal(asked, 1, 'opted in: the card is asked');
    // the page's switch: ?mapgpu=1 in the address (off without it, and off for a lookalike)
    const at = async (search, tag) => { globalThis.location = { search }; try { return (await import(`../src/flight/panels.js?${tag}`)).MAP_GPU; } finally { delete globalThis.location; } };
    assert.equal(await at('?mapgpu=1', 'on'), true);
    assert.equal(await at('?a=1&mapgpu=1', 'on2'), true);
    assert.equal(await at('', 'off'), true); // (edited for stage 3, docs/galaxy-map/gpu-stage3.md: on by default in a browser, ?mapgpu=0 turns it off)
    assert.equal(await at('?mapgpu=10', 'off2'), true); // (edited for stage 3: a lookalike of the off switch leaves it on)
    assert.equal(await at('?mapgpu=0', 'off3'), false);
  } finally { setGpuGeoForTest(undefined); gfxLive.renderer = was; setMapGpu(false); }
});

// ───────── the benchmark's accounting ─────────
/** A stand-in GL with timer queries: each query is begun and ended around one command; a command's GPU time is what the test says it was. */
function timerGl(ns) {
  const ext = { TIME_ELAPSED_EXT: 1, GPU_DISJOINT_EXT: 2 }, log = [];
  let open = null, made = 0;
  const gl = {
    getExtension: () => ext, getParameter: () => false,
    createQuery: () => ({ id: ++made }), beginQuery: (t, q) => { assert.equal(open, null, 'no query is open across another'); open = q; log.push(`begin${q.id}`); }, endQuery: () => { log.push(`end${open.id}`); open.ns = ns.shift(); open = null; },
    getQueryParameter: (q, what) => (what === 'avail' ? true : q.ns), deleteQuery() {}, QUERY_RESULT_AVAILABLE: 'avail', QUERY_RESULT: 'res',
    drawArrays() { log.push('draw'); }, drawArraysInstanced() { log.push('drawI'); }, clear() { log.push('clear'); }, readPixels() { log.push('read'); }, finish() { log.push('finish'); },
    bufferSubData() {}, texImage2D() {}, RGBA: 0, UNSIGNED_BYTE: 0,
  };
  return { gl, log };
}
test('tq: the card\'s own time, a query round each command; the work between them and the waits are not in it, and two contexts do not count a stretch twice', async () => {
  resetTaps();
  // three draws of 1 ms and a clear of 0.5 ms on one context; one draw of 2 ms on another; the frame itself takes far longer (a readback and a finish between)
  const a = timerGl([1e6, 1e6, 0.5e6, 1e6]), b = timerGl([2e6]);
  const ta = tap(a.gl), tb = tap(b.gl), cards = [ta, tb];
  for (const c of cards) c.on = true;
  a.gl.clear(); a.gl.drawArraysInstanced(); a.gl.finish(); a.gl.readPixels(); a.gl.drawArrays(); a.gl.drawArrays(); b.gl.drawArrays();
  syncCards(cards); // (the harness's own readback: not the frame's)
  const fr = takeFrame(cards);
  assert.deepEqual(a.log.filter((x) => /begin|end/.test(x)), ['begin1', 'end1', 'begin2', 'end2', 'begin3', 'end3', 'begin4', 'end4'], 'each command in a query of its own, begun and ended around it');
  assert.equal(fr.queries.reduce((n, q) => n + q.qs.length, 0), 5);
  const t = await resolveQueries([fr.queries], () => 0, async () => {});
  assert.equal(t[0], 1 + 1 + 0.5 + 1 + 2, 'the commands\' own times added (5.5 ms), nothing for what lay between them');
  assert.deepEqual(fr.counts, { draws: 4, clears: 1, readPixels: 1, uploads: 0, finish: 1 }, 'the frame\'s own readback counted once; the harness\'s sync is not');
  const again = takeFrame(cards);
  assert.deepEqual(again.counts, { draws: 0, clears: 0, readPixels: 0, uploads: 0, finish: 0 }, 'counted from the frame\'s start each time');
  // a frame whose queries did not come back is null, not a wrong number
  const lost = timerGl([1e6]); lost.gl.getQueryParameter = () => false;
  const tl = tap(lost.gl); tl.on = true; lost.gl.drawArrays();
  assert.deepEqual(await resolveQueries([takeFrame([tl]).queries], () => 1e9, async () => {}, 0), [null]);
  resetTaps();
});

test('the benchmark counts the card canvas\'s drawImage calls into a 2D context, and prints counts as whole numbers', () => {
  const card = { name: 'card' }, seen = [], ctx = { drawImage(src) { seen.push(src); } };
  const c = compositeCounter(ctx, [card, null]);
  ctx.drawImage(card); ctx.drawImage({ name: 'other' }); ctx.drawImage(card, 1, 2);
  assert.equal(c.take(), 2); assert.equal(c.take(), 0);
  c.restore(); ctx.drawImage(card); assert.equal(c.take(), 0); assert.equal(seen.length, 4);
  assert.equal(bkNum('composites', 1.0), '1'); assert.equal(bkNum('readPixels', 0), '0'); assert.equal(bkNum('gpuTimer', 12.345), '12.3');
});
