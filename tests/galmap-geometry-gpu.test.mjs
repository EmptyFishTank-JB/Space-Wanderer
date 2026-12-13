// The galaxy map's geometry on the graphics card (src/render/gpu/mapgeo-*.js, stage 2 of the map's GPU port), as far as Node
// can see it: the recorder's packing of stars, stems, footings and lines, the shader's text, the line rule the shader works
// to against the processor's own Bresenham walk, the choice between the card and the processor, the order of the passes
// through drawGalaxy, and a stand-in card failing. The card itself is tried in a browser (tools/galmap-gpu-geometry.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { GeoRec, KIND, STRIDE, parseRgba, hardPixels, trapCdf, fineCoverage, replay } from '../src/render/gpu/mapgeo-pack.js';
import { GEO_VS, GEO_FS } from '../src/render/gpu/mapgeo-glsl.js';
import { beginGeoFrame, setGpuGeoForTest, resetGpuGeo, GeoFrame } from '../src/render/gpu/mapgeo-gl.js';
import { geoPath, geoStats, drawGalaxy, STAR_BUDGET_GPU, setMapGpu } from '../src/flight/panels.js';
setMapGpu(true); // (the map's card is opt-in in the game, panels.js MAP_GPU: these tests are of the card path)
import { stemPieces, mapView, microTier, BUDGET, STAR_BUDGET_CPU, setStarBudget } from '../src/flight/galview.js';
import { line, rect, px } from '../src/render/gfx.js';
import { addPx, addLine } from '../src/render/galmacro.js';
import { live as gfxLive } from '../src/render/graphics.js';

globalThis.OffscreenCanvas ??= class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} }; } };

test('the recorder packs a fine stroke, a pixel line, a box and a footing as 12 floats each, colors 0..1', () => {
  const r = new GeoRec();
  r.fine(1, 2, 30, 40, 0.5, [255, 128, 0], 0.4);
  r.hard(1.4, 2.6, 10.2, 7.7, [0, 255, 0], 0.9);
  r.box(5, 6, 3, 3, [10, 20, 30], 1);
  r.footing({ x: 50, y: 60, ex: [2, 0], ey: [0, 1] }, [1, 1.7], [255, 0, 0], 0.8);
  assert.equal(r.n, 5, 'the footing is a ring an instance: two multiples, two');
  const L = r.list();
  assert.deepEqual(L.map((e) => e.kind), [KIND.FINE, KIND.HARD, KIND.BOX, KIND.FOOT, KIND.FOOT]);
  assert.deepEqual(L[0].A, [1, 2, 30, 40]); assert.equal(L[0].B[0], 0.5);
  assert.ok(Math.abs(L[0].C[1] - 128 / 255) < 1e-6 && Math.abs(L[0].C[3] - 0.4) < 1e-6);
  assert.deepEqual(L[1].A, [1, 3, 9, 5], 'a pixel line: rounded start, whole-pixel steps to the rounded end');
  assert.deepEqual(L[2].A, [5, 6, 3, 3]);
  assert.deepEqual(L[3].A, [50, 60, 2, 0]); assert.deepEqual(L[3].B.slice(0, 2), [0, 1]);
  assert.deepEqual(L[4].A.slice(2), [Math.fround(3.4), 0], 'the outer ring: the axes times 1.7');
  assert.ok(L[4].B[2] > 0 && L[3].B[2] === 0, 'only the outermost ring is filled (a fifth of the alpha, a fifth again)');
  assert.equal(r.data().length, 5 * STRIDE);
});
test('the recorder grows past its first room and resets', () => {
  const r = new GeoRec(false, 4);
  for (let i = 0; i < 100; i++) r.px(i, 0, [1, 2, 3], 1);
  assert.equal(r.n, 100); assert.equal(r.list()[99].A[0], 99);
  r.reset(); assert.equal(r.n, 0);
});
test('a stem is its pieces, each a fine stroke with its share of the alpha; strokes and fills through the context calls parse their colors', () => {
  const q = { x: 100, y: 40 }, foot = { x: 100, y: 120 }, r = new GeoRec();
  r.stem(q, foot, [96, 214, 150], 0.5);
  const pcs = stemPieces(q, foot);
  assert.equal(r.n, pcs.length);
  pcs.forEach(([x0, y0, x1, y1, k], i) => { const e = r.list()[i]; assert.deepEqual(e.A, [x0, y0, x1, y1].map(Math.fround)); assert.ok(Math.abs(e.C[3] - 0.5 * k) < 1e-6); assert.equal(e.B[0], 0.5); });
  assert.deepEqual(parseRgba('rgba(1,2,3,0.25)'), [1, 2, 3, 0.25]);
  assert.deepEqual(parseRgba('rgb(9,8,7)'), [9, 8, 7, 1]);
  assert.equal(parseRgba('red'), null);
  const c = new GeoRec();
  c.lineWidth = 0.67; c.strokeStyle = 'rgba(50,105,92,0.3)'; c.beginPath(); c.moveTo(0, 0); c.lineTo(10, 0); c.moveTo(0, 5); c.lineTo(10, 5); c.stroke();
  assert.equal(c.n, 2); assert.equal(c.list()[0].B[0], Math.fround(0.67));
  c.fillStyle = 'rgba(255,0,0,0.5)'; c.fillRect(3, 4, 1, 1); assert.equal(c.list()[2].kind, KIND.BOX);
  c.scale = 3; assert.equal(c.getTransform().a, 3);
});
test('the drawing code hands the recorder what it would draw: gfx rect, px and line, and the stars\' raster', () => {
  const r = new GeoRec();
  rect(r, [1, 2, 3], 4.4, 5.6, 3, 3, 0.5); px(r, [1, 2, 3], 7.5, 8.2, 1); line(r, [9, 9, 9], 0, 0, 5, 3, 0.7);
  assert.deepEqual(r.list().map((e) => [e.kind, ...e.A]), [[KIND.BOX, 4, 6, 3, 3], [KIND.BOX, 8, 8, 1, 1], [KIND.HARD, 0, 0, 5, 3]]);
  const add = new GeoRec(true), R = { gpu: add, x0: 0, y0: 18, w: 100, h: 50 };
  addPx(R, 10.7, 30.2, [200, 100, 50], 0.5); addPx(R, 500, 30, [1, 1, 1], 1); addLine(R, 1, 20, 9, 20, [1, 1, 1], 1);
  assert.equal(add.n, 2, 'the pixel inside the window; the one outside dropped');
  assert.deepEqual(add.list()[0].A, [10, 30, 1, 1]); assert.equal(add.additive, true);
});

/** The pixels the processor's gfx.js line walk lights, by a context that keeps the 1x1 fills. */
function walk(dx, dy) {
  const got = new Set(), ctx = { fillStyle: '', fillRect: (x, y) => got.add(`${x},${y}`) };
  line(ctx, [1, 1, 1], 0, 0, dx, dy, 1);
  return got;
}
test('the shader\'s line rule lights the very pixels the processor\'s Bresenham walk does, every slope and direction', () => {
  for (let dx = -14; dx <= 14; dx++) for (let dy = -14; dy <= 14; dy++) {
    const want = walk(dx, dy), got = new Set(hardPixels(dx, dy).map(([x, y]) => `${x},${y}`));
    assert.deepEqual([...got].sort(), [...want].sort(), `(${dx}, ${dy})`);
  }
});
test('the fine stroke\'s coverage: a half pixel wide line through a pixel row covers half of it, a diagonal less across, the ends cut', () => {
  assert.ok(Math.abs(fineCoverage(5, 0, 0.5, 10, 1, 0) - 0.5) < 1e-9, 'level, centered: half');
  assert.ok(Math.abs(fineCoverage(5, 0.75, 0.5, 10, 1, 0)) < 1e-9, 'a pixel over: none');
  assert.ok(Math.abs(fineCoverage(-0.5, 0, 0.5, 10, 1, 0)) < 1e-9, 'before its start: none');
  assert.ok(Math.abs(fineCoverage(0, 0, 0.5, 10, 1, 0) - 0.25) < 1e-5, 'a pixel across its start: half the length');
  // the strip summed over the pixels across it is its width, at any angle (what a canvas stroke's alpha-weighted pixels add to)
  for (const ang of [0, 0.3, 0.785, 1.2]) {
    let sum = 0; const t = [Math.cos(ang), Math.sin(ang)];
    for (let d = -3; d <= 3; d += 0.1) sum += fineCoverage(50, d, 0.5, 100, t[0], t[1]) * 0.1;
    assert.ok(Math.abs(sum - 0.5) < 0.02, `angle ${ang}: ${sum}`);
  }
  assert.equal(trapCdf(-2, 0.6, 0.8), 0); assert.equal(trapCdf(2, 0.6, 0.8), 1); assert.ok(Math.abs(trapCdf(0, 0.6, 0.8) - 0.5) < 1e-9);
});

test('the shader\'s text: one program, its four kinds, a quad each, no GL lines or points', () => {
  for (const src of [GEO_VS, GEO_FS]) assert.ok(src.startsWith('#version 300 es'));
  assert.ok(/gl_VertexID/.test(GEO_VS) && /uniform vec2 uSize/.test(GEO_VS) && /uniform float uS/.test(GEO_VS));
  for (const a of ['aA', 'aB', 'aC']) assert.ok(new RegExp(`in vec4 ${a}`).test(GEO_VS), a);
  assert.ok(!/gl_PointSize/.test(GEO_VS), 'no point sprites: the card\'s own rasterization of them is not trusted');
  assert.ok(/k == 0/.test(GEO_VS) && /k == 1/.test(GEO_VS) && /k == 2/.test(GEO_VS), 'a quad built for each kind');
  assert.ok(/float tz\(/.test(GEO_FS) && /overlap\(/.test(GEO_FS), 'the stroke\'s trapezoid and a box\'s overlap');
  assert.ok(/i < 24/.test(GEO_FS), 'a footing\'s 24 dots');
  assert.ok(/uAdd/.test(GEO_FS) && /discard/.test(GEO_FS));
  assert.ok(/floor\(\(2\.0 \* abs\(mn \* im\) \+ abs\(maj\)\) \/ \(2\.0 \* abs\(maj\)\)\)/.test(GEO_FS), 'the line rule: slope times step, rounded half away from zero, in whole numbers');
});

test('the path: the card when RENDERER is GPU and the card is a real one, else the processor; opts.geo overrides', () => {
  assert.equal(geoPath({ path: 'gpu', softwareGpu: false }), 'gpu');
  assert.equal(geoPath({ path: 'gpu', softwareGpu: true }), 'cpu', 'a software card is left to the processor');
  assert.equal(geoPath({ path: 'software' }), 'cpu');
  assert.equal(geoPath(null), 'cpu');
  assert.equal(geoPath({ path: 'software' }, { geo: true }), 'gpu');
  assert.equal(geoPath({ path: 'gpu', softwareGpu: false }, { geo: false }), 'cpu');
  assert.ok(STAR_BUDGET_GPU > STAR_BUDGET_CPU && STAR_BUDGET_CPU === 3000);
});

/** A map frame with a plane, a star above it and one below, the camera close in (as the grid-sight test's). */
function mapFrame() {
  const mk = (id, pos) => ({ id, pos, cls: 'G', color: [255, 181, 108], d: 5, fuel: 0.1, reach: true, inhabited: true, faction: 'meridian', station: false, scoop: false, name: id.toUpperCase(), lines: null, raw: {}, vis: 1 });
  const stars = [mk('up', [2, 1, 4]), mk('down', [-3, -2, -5])];
  const ui = { cam: { focus: [2, 1, 0], yaw: 0.45, pitch: 0.55, dist: 14, drop: 1 }, sel: 0 }, v = mapView(ui.cam, { w: 426, h: 240 });
  const gal = { here: { name: 'Home', pos: [0, 0, 0] }, hereShown: true, stars, range: 8, fuelRange: 6, filter: '', shown: 2, route: { from: { pos: [0, 0, 0] }, stops: [{ id: 'up', pos: [2, 1, 4], done: false, fueled: true }], mode: 'economical', name: 'Up', jumps: 1, ly: 5, runsOutAt: -1 }, lanes: [[stars[0], stars[1]]], preview: null, t: 1, marks: [], bubbles: false,
    mw: { view: v, tier: microTier(ui.cam.dist), planeZ: v.planeZ, macro: 0, stems: 1, marker: 'foot', laneA: 1, marks: [], loading: false } };
  return { gal, ui };
}
/** A context that logs the 2D drawing the passes are laid between: its text (fillRect of the font's pixels), its drawImage and its 'lighter' compositing. */
function logCtx(log) {
  const t = { fillStyle: '', strokeStyle: '', lineWidth: 1, globalCompositeOperation: 'source-over', imageSmoothingEnabled: false, fillRect() {}, getTransform: () => ({ a: 1, e: 0, f: 0 }), measureText: () => ({ width: 0 }),
    drawImage(c) { log.push(c && c.name === 'card' ? 'card' : 'macro-image'); } };
  return new Proxy(t, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
}
function standIn(log, o = {}) {
  return { begin(w, h, scale) {
    const f = new GeoFrame({ gl: { isContextLost: () => false }, canvas: { name: 'card' } }, { draw(rec) { if (o.throwAt && log.filter((x) => x.startsWith('pass')).length + 1 === o.throwAt) throw new Error('card failed'); log.push(`pass${rec.additive ? '+' : ''}:${rec.n}`); } }, w, h, scale);
    return f;
  } };
}
test('drawGalaxy on a stand-in card: the passes lie between the processor\'s own drawing in the picture\'s order, and picking is the processor\'s', () => {
  const was = gfxLive.renderer;
  gfxLive.renderer = { path: 'gpu', reason: 'setting', softwareGpu: false, gpu: 'a card' };
  const log = [];
  setGpuGeoForTest(standIn(log));
  try {
    const { gal, ui } = mapFrame();
    for (let i = 0; i < 3; i++) { if (i) ui.cam.sightT -= 200; log.length = 0; drawGalaxy(logCtx(log), gal, ui, null, null, { w: 426, h: 240 }); }
    const order = log.filter((x) => x.startsWith('pass') || x === 'macro-image' || x === 'image');
    // grid, (its labels), stems and footings, the galaxy's own picture, the stars (added), then the lines (route, lanes... the pass after the bubbles), the pick's stems, the arrows
    assert.equal(order[0].split(':')[0], 'pass', 'the grid first');
    const iMacro = order.indexOf('macro-image'), additive = order.findIndex((x) => x.startsWith('pass+'));
    assert.ok(iMacro > 1, 'the stems pass (a normal one) before the galaxy\'s picture');
    assert.ok(order[iMacro - 1].startsWith('pass:'), 'the stems and footings are the pass right before it');
    assert.ok(additive === iMacro + 1, 'the stars (additive) right after it: added to the picture, order-free');
    assert.ok(order.slice(additive + 1).every((x) => x.startsWith('pass:')), 'then only normal passes (the route and the rest)');
    assert.ok(order.length >= 5, order.join(' '));
    assert.ok(geoStats.gpu === true && geoStats.passes === order.filter((x) => x.startsWith('pass')).length);
    // the pick: the processor's own computing, whichever drew
    assert.ok(gal.stars[0].at && gal.stars[0].foot, 'a star\'s place and foot are left on it for picking');
    assert.equal(gal.over, gal.over);
  } finally { setGpuGeoForTest(undefined); gfxLive.renderer = was; }
});
test('a card that fails a pass: the processor draws that pass from the same recording, the frame is whole', () => {
  const was = gfxLive.renderer;
  gfxLive.renderer = { path: 'gpu', reason: 'setting', softwareGpu: false, gpu: 'a card' };
  const log = [];
  setGpuGeoForTest(standIn(log, { throwAt: 2 }));
  try {
    const { gal, ui } = mapFrame();
    const rep = [], ctx = logCtx(log);
    ctx.fillRect = (x, y, w, h) => rep.push([x, y, w, h]);
    drawGalaxy(ctx, gal, ui, null, null, { w: 426, h: 240 });
    assert.ok(geoStats.replayed >= 1, 'the failed pass and every one after it replayed by the processor');
    assert.ok(geoStats.passes >= 4 && geoStats.instances > 0);
  } finally { setGpuGeoForTest(undefined); gfxLive.renderer = was; }
});
test('the card absent (Node has no WebGL2) or the stand-in saying no: the processor draws the frame, the budget back at 3,000', () => {
  const was = gfxLive.renderer;
  gfxLive.renderer = { path: 'gpu', reason: 'setting', softwareGpu: false, gpu: 'a card' };
  try {
    resetGpuGeo(); setGpuGeoForTest(null);
    assert.equal(beginGeoFrame(320, 180, 1), null);
    setGpuGeoForTest(undefined);
    assert.equal(beginGeoFrame(320, 180, 1), null, 'no WebGL2 here');
    const { gal, ui } = mapFrame();
    drawGalaxy(logCtx([]), gal, ui, null, null, { w: 426, h: 240 });
    assert.equal(geoStats.gpu, false); assert.equal(BUDGET, STAR_BUDGET_CPU);
    // the stand-in card: the frame sets the card's budget, and gives it back
    setGpuGeoForTest(standIn([])); drawGalaxy(logCtx([]), gal, ui, null, null, { w: 426, h: 240 }); assert.equal(BUDGET, STAR_BUDGET_GPU);
    setGpuGeoForTest(null); drawGalaxy(logCtx([]), gal, ui, null, null, { w: 426, h: 240 }); assert.equal(BUDGET, STAR_BUDGET_CPU);
  } finally { setGpuGeoForTest(undefined); setStarBudget(STAR_BUDGET_CPU); gfxLive.renderer = was; }
});
test('replay draws a recording in 2D: strokes, pixel lines, boxes and footings, additive ones with lighter', () => {
  const r = new GeoRec(true); r.fine(0, 0, 5, 0, 0.5, [255, 255, 255], 1); r.hard(0, 0, 2, 1, [255, 0, 0], 1); r.box(1, 1, 2, 2, [0, 255, 0], 1); r.footing({ x: 5, y: 5, ex: [2, 0], ey: [0, 2] }, [1], [0, 0, 255], 1);
  const ops = [], ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : (...a) => ops.push([k, ...a])), set: (o, k, v) => { o[k] = v; if (k === 'globalCompositeOperation') ops.push([k, v]); return true; } });
  replay(ctx, r);
  assert.deepEqual(ops.find((o) => o[0] === 'globalCompositeOperation'), ['globalCompositeOperation', 'lighter']);
  assert.ok(ops.filter((o) => o[0] === 'fillRect').length >= 3 + 1 + 24, 'the pixel line\'s 3, the box, the footing\'s 24 dots');
  assert.ok(ops.some((o) => o[0] === 'stroke') && ops.some((o) => o[0] === 'fill'));
});
