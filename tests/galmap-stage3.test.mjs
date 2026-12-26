// The galaxy map on the card, stage 3 (docs/galaxy-map/gpu-stage3.md): the whole map one card frame. The recorder's new pieces (the
// labels' and panels' text as boxes, a row of a glyph one instance; the finer stroke font's texels; the settled regions as rings; the
// stars at their exact places with their auras; the smooth lines), the galaxy's own picture as a card pass (galdisk-*.js), the frame
// cleared to the backdrop and laid with ONE drawImage, no readPixels, no processor picture and no 2D drawing on the map's context, the
// processor's fallback for a frame the card fails, the bubbles' sync gone from the one frame, and the map's card on by default. Node has
// no card: a stand-in WebGL2 logs what the real code does to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GeoRec, KIND, STRIDE, replay } from '../src/render/gpu/mapgeo-pack.js';
import { GEO_VS, GEO_FS } from '../src/render/gpu/mapgeo-glsl.js';
import { GeoFrame, BACKDROP, BACKDROP_A, resetGpuGeo, setGpuGeoForTest } from '../src/render/gpu/mapgeo-gl.js';
import { DISK_FS, DISK_STEPS, DISK_HALF_Z, POINTS_FS } from '../src/render/gpu/galdisk-glsl.js';
import { diskGain, pointsGain } from '../src/render/gpu/galdisk-gl.js';
import { text, textWidth } from '../src/render/gfx.js';
import { text as hudText } from '../src/flight/hudfont.js';
import { addPx, SPLAT } from '../src/render/galmacro.js';
import { auraOf } from '../src/flight/galmw.js';
import { drawGalaxy, setMapGpu, geoStats, NEAR_CUT } from '../src/flight/panels.js';
import { mapView, microTier } from '../src/flight/galview.js';
import { resetGpuBubbles } from '../src/render/gpu/bubbles-gl.js';
import { live as gfxLive } from '../src/render/graphics.js';
import { MW } from '../src/space/milkyway.js';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// ───────── the recorder ─────────
test('text into the recorder: the 3 x 5 font\'s pixels as boxes, a row\'s run one instance where merging, the same advance as the canvas\'s', () => {
  const fills = [], ctx = { fillStyle: '', fillRect: (x, y, w, h) => fills.push([x, y, w, h]) };
  const endCanvas = text(ctx, 'GALAXY MAP 1,000', 10, 20, [150, 240, 190], 0.9);
  const r = new GeoRec(), m = new GeoRec(); m.merge = true;
  assert.equal(text(r, 'GALAXY MAP 1,000', 10, 20, [150, 240, 190], 0.9), endCanvas, 'the advance is the canvas\'s');
  text(m, 'GALAXY MAP 1,000', 10, 20, [150, 240, 190], 0.9);
  assert.equal(r.n, fills.length, 'unmerged: a box a pixel, as the canvas fills them');
  assert.ok(m.n < r.n * 0.8, `merged: fewer instances (${m.n} for ${r.n} pixels)`);
  const cover = (rec) => { const s = new Set(); for (const e of rec.list()) for (let x = 0; x < e.A[2]; x++) for (let y = 0; y < e.A[3]; y++) s.add(`${e.A[0] + x},${e.A[1] + y}`); return s; };
  assert.deepEqual([...cover(m)].sort(), [...cover(r)].sort(), 'the same pixels either way');
  assert.ok(m.list().every((e) => e.kind === KIND.BOX && Math.abs(e.C[3] - 0.9) < 1e-6));
  // (merging only joins what touches, in one color)
  const g = new GeoRec(); g.merge = true;
  g.box(0, 0, 1, 1, [1, 2, 3], 1); g.box(1, 0, 1, 1, [1, 2, 3], 1); g.box(3, 0, 1, 1, [1, 2, 3], 1); g.box(4, 0, 1, 1, [9, 2, 3], 1); g.box(5, 1, 1, 1, [9, 2, 3], 1);
  assert.deepEqual(g.list().map((e) => e.A), [[0, 0, 2, 1], [3, 0, 1, 1], [4, 0, 1, 1], [5, 1, 1, 1]]);
  const plain = new GeoRec(); plain.box(0, 0, 1, 1, [1, 2, 3], 1); plain.box(1, 0, 1, 1, [1, 2, 3], 1);
  assert.equal(plain.n, 2, 'a recorder merges only when asked (the stars\' and stems\' passes keep each instance)');
});
test('text into the recorder on a finer UI (k 2): the stroke font\'s texels as boxes of 1/k units, the very rectangles the UI layer draws', () => {
  const want = [], ctx = { k: 2, fillStyle: '', texRect: (x0, y0, x1, y1) => want.push([x0 / 2, y0 / 2, (x1 - x0) / 2, (y1 - y0) / 2]) };
  const endCanvas = hudText(ctx, 'SOL 4.2 LY', 8, 30, [225, 235, 230], 1);
  const r = new GeoRec(); r.setK(2);
  const end = text(r, 'SOL 4.2 LY', 8, 30, [225, 235, 230], 1);
  assert.equal(end, endCanvas);
  assert.deepEqual(r.list().map((e) => e.A), want, 'each texel a box of half a unit');
  const c = new GeoRec(); c.setK(1); text(c, 'SOL', 0, 0, [1, 1, 1], 1);
  const px = []; text({ fillStyle: '', fillRect: () => px.push(1) }, 'SOL', 0, 0, [1, 1, 1], 1);
  assert.equal(c.n, px.length, 'k 1: the 3 x 5 font, a box a pixel');
  assert.ok(c.list().every((e) => e.A[2] === 1 && e.A[3] === 1));
  assert.equal(textWidth('SOL'), 11);
});
test('the recorder\'s stage 3 pieces: a ring (a region\'s disc and rim), a star (exact place, aura), smooth pixel lines', () => {
  const r = new GeoRec(true);
  r.ring(40.5, 50.25, 12, 0.1, 0.5, [120, 200, 255], 0.4);
  r.star(10.3, 20.7, 0.5, [255, 232, 158], 0.8, 0.9, 0.07);
  r.star(11, 21, -1, [255, 232, 158], 0.8, 0.9, 0.07);
  const L = r.list();
  assert.deepEqual(L.map((e) => e.kind), [KIND.RING, KIND.STAR, KIND.STAR]);
  assert.deepEqual(L[0].A, [40.5, 50.25, 12, 0.5]); assert.ok(Math.abs(L[0].B[0] - 0.1) < 1e-6 && Math.abs(L[0].C[3] - 0.4) < 1e-6);
  assert.deepEqual(L[1].A.map((v) => Math.round(v * 100) / 100), [10.3, 20.7, 0.5, 0.9]); assert.ok(Math.abs(L[1].B[0] - 0.07) < 1e-6);
  assert.equal(L[2].A[2], -1, 'the aura alone');
  const h = new GeoRec(); h.hard(1.4, 2.6, 10.2, 7.7, [0, 255, 0], 0.9);
  assert.equal(h.list()[0].kind, KIND.HARD, 'a plain recorder keeps the pixel line');
  const s = new GeoRec(); s.smooth = true; s.hard(0, 0, 10, 0, [0, 255, 0], 0.9);
  const e = s.list()[0];
  assert.equal(e.kind, KIND.FINE); assert.deepEqual(e.A, [0, 0.5, 11, 0.5], 'a fine stroke through the pixels\' middles, half a pixel past each end'); assert.equal(e.B[0], 1);
  // (the processor's fallback draws them too)
  const ops = [], ctx = new Proxy({}, { get: (o, k) => (k in o ? o[k] : (...a) => ops.push(k)), set: (o, k, v) => { o[k] = v; return true; } });
  replay(ctx, r);
  assert.ok(ops.includes('arc') && ops.includes('fill') && ops.includes('stroke') && ops.includes('fillRect'));
});
test('the shader draws the rings and the stars: their own quads and coverage', () => {
  assert.match(GEO_VS, /k == 4/); assert.match(GEO_VS, /k == 5/);
  assert.match(GEO_FS, /k == 4[\s\S]*fB\.x \* clamp\(0\.5 - dd/, 'the disc\'s fill by its edge\'s distance');
  assert.match(GEO_FS, /k == 5[\s\S]*exp\(-dot\(vL, vL\)/, 'the aura a Gaussian');
  assert.match(GEO_FS, /overlap\(vL, vec2\(-0\.25\), vec2\(0\.25\)\)/, 'a dot\'s light half a pixel across');
  assert.equal(STRIDE, 12);
});
test('smooth pixels: half a pixel across at the exact place, their light kept (a/SPLAT^2 over SPLAT^2 of area)', () => {
  const add = new GeoRec(true), R = { gpu: add, x0: 0, y0: 18, w: 100, h: 50, smooth: true };
  addPx(R, 10.7, 30.2, [200, 100, 50], 0.5);
  assert.equal(SPLAT, 0.5);
  const e = add.list()[0];
  assert.deepEqual(e.A.map((v) => Math.round(v * 1000) / 1000), [10.45, 29.95, 0.5, 0.5]);
  assert.ok(Math.abs(e.C[3] * SPLAT * SPLAT - 0.5) < 1e-6, 'the same light as a whole pixel at 0.5');
  const hot = auraOf('O'), cool = auraOf('M'), big = auraOf('G', 3);
  assert.ok(hot.sigma > cool.sigma && hot.a > cool.a, 'a hot bright star\'s aura wider and stronger than a red dwarf\'s');
  assert.ok(big.sigma > auraOf('G').sigma, 'a bigger disc a wider aura');
  assert.ok(auraOf('G', 0.5, true).a > auraOf('G').a, 'the realistic view\'s glints glow a little more');
});

// ───────── the galaxy's own picture ─────────
test('the galaxy on the card: the processor\'s strength and exposure, the disk marched through its thickness with the height worked out exactly', () => {
  for (const [alpha, dist] of [[1, 120000], [0.5, 9000], [0.94, 900]]) {
    const expo = 0.3 + 0.7 * (((t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t)))((dist - 2000) / 28000));
    assert.ok(Math.abs(diskGain(alpha, dist) - alpha * expo) < 1e-12);
    assert.ok(Math.abs(pointsGain(alpha, dist) - (alpha * 190 * Math.min(1, (20000 / dist) ** 0.9)) / 255) < 1e-12);
  }
  assert.ok(DISK_STEPS >= 16 && DISK_STEPS <= 48);
  assert.ok(DISK_HALF_Z >= 2.5 * MW.bulgeHalfH, 'the slab holds the bulge\'s height');
  assert.match(DISK_FS, /float slab\(float za, float zb, float h, float dt\)/, 'the exponential\'s integral between a step\'s two heights');
  assert.match(DISK_FS, /textureLod\(uMap/, 'the map read at the footprint\'s level');
  assert.match(DISK_FS, /T \*= keep/, 'the dust takes the light behind it');
  assert.match(POINTS_FS, /vec2\(0\.25\)/, 'the points half a pixel across, as the stars');
  // the slab integral as the shader works it: the sum over any steps of a ray straight down is the whole profile's, 2h
  const slab = (za, zb, h, dt) => { const dz = zb - za; if (Math.abs(dz) < 1e-3 * h) return Math.exp(-Math.abs(0.5 * (za + zb)) / h) * dt; const G = (z) => Math.sign(z) * h * (1 - Math.exp(-Math.abs(z) / h)); return ((G(zb) - G(za)) / dz) * dt; };
  for (const n of [3, 7, 24]) { let s = 0; const Z = DISK_HALF_Z, d = (2 * Z) / n; for (let i = 0; i < n; i++) s += slab(Z - i * d, Z - (i + 1) * d, 550, d); assert.ok(Math.abs(s - 2 * 550 * (1 - Math.exp(-Z / 550))) < 1e-6, `${n} steps`); }
});

// ───────── the whole frame through drawGalaxy, on a stand-in WebGL2 ─────────
const GL_LOG = [];
function fakeGl() {
  let program = 0, programs = 0;
  const own = {
    isContextLost: () => false, getShaderParameter: () => true, getProgramParameter: () => true, getShaderInfoLog: () => '', getProgramInfoLog: () => '',
    getParameter: () => 2048, getExtension: () => null, getAttribLocation: () => 0, getUniformLocation: () => ({}), checkFramebufferStatus: () => 36053,
    createProgram: () => ({ n: ++programs }), createShader: () => ({}), createTexture: () => ({}), createBuffer: () => ({}), createVertexArray: () => ({}), createFramebuffer: () => ({}),
    useProgram: (p) => { program = p ? p.n : 0; },
    drawArraysInstanced: () => GL_LOG.push(`inst:${program}`), drawArrays: () => GL_LOG.push(`tri:${program}`),
    readPixels: () => GL_LOG.push('readPixels'), finish: () => GL_LOG.push('finish'), scissor: (...a) => GL_LOG.push(`scissor:${a.join(',')}`), clearColor: (...a) => GL_LOG.push(`clearColor:${a.map((v) => Math.round(v * 1000) / 1000).join(',')}`),
    texImage2D: (...a) => GL_LOG.push(`tex:${a.length}`), bufferSubData: () => GL_LOG.push('upload'), bufferData: (t, d) => GL_LOG.push(typeof d === 'number' ? 'alloc' : 'static'), clear: () => GL_LOG.push('clear'),
  };
  return new Proxy(own, { get: (o, k) => (k in o ? o[k] : typeof k === 'string' && /^[A-Z0-9_]+$/.test(k) ? 1 : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
}
const GL = fakeGl();
globalThis.OffscreenCanvas = class { constructor(w = 0, h = 0) { this.name = 'canvas'; this.width = w; this.height = h; } addEventListener() {} getContext(kind) { if (kind === 'webgl2') { this.name = 'card'; return GL; } return (this.cx ||= ctx2d([])); } };
globalThis.document = { createElement: () => { const c = { name: 'canvas', width: 0, height: 0 }; c.getContext = () => (c.cx ||= ctx2d([])); return c; } };
/** A 2D context that logs everything drawn on it: fills, strokes, pictures and drawImage by what is drawn. */
function ctx2d(log) {
  const t = { fillStyle: '', strokeStyle: '', lineWidth: 1, globalCompositeOperation: 'source-over', imageSmoothingEnabled: false, getTransform: () => ({ a: 1, e: 0, f: 0 }), measureText: () => ({ width: 0 }),
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), canvas: { name: 'view' },
    fillRect() { log.push('fillRect'); }, fill() { log.push('fill'); }, stroke() { log.push('stroke'); }, putImageData() { log.push('putImageData'); },
    drawImage(c) { log.push(c && c.name === 'card' ? 'card' : 'image'); } };
  return new Proxy(t, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
}
function mapFrame(macro = 0) {
  const mk = (id, pos) => ({ id, pos, cls: 'G', color: [255, 181, 108], d: 5, fuel: 0.1, reach: true, inhabited: true, faction: 'meridian', pop: 2e6, station: false, scoop: false, name: id.toUpperCase(), lines: ['UP', 'A G STAR'], raw: {}, vis: 1 });
  const stars = [mk('up', [2, 1, 4]), mk('down', [-3, -2, -5]), mk('far', [6, -4, 1])];
  const ui = { cam: { focus: [2, 1, 0], yaw: 0.45, pitch: 0.55, dist: 14, drop: 1, focus2: null }, sel: 0 }, v = mapView(ui.cam, { w: 426, h: 240 });
  ui.cam.focus = [2, 1, 0];
  const gal = { here: { name: 'Home', pos: [0, 0, 0] }, hereShown: true, stars, range: 8, fuelRange: 6, filter: '', shown: 3, route: { from: { pos: [0, 0, 0] }, stops: [{ id: 'up', pos: [2, 1, 4], done: false, fueled: true }], mode: 'economical', name: 'Up', jumps: 1, ly: 5, runsOutAt: -1 }, lanes: [[stars[0], stars[1]]], preview: null, t: 1, marks: [], bubbles: false,
    mw: { view: v, tier: microTier(ui.cam.dist), planeZ: v.planeZ, macro, stems: 1, marker: 'foot', laneA: 1, marks: [{ kind: 'region', name: 'Meridian Compact', faction: 'meridian', pos: [0, 0, 0], radius: 40 }], loading: false } };
  return { gal, ui };
}
const onCard = (fn) => {
  const was = gfxLive.renderer;
  gfxLive.renderer = { path: 'gpu', reason: 'setting', softwareGpu: false, gpu: 'a card' };
  setMapGpu(true); resetGpuGeo(); resetGpuBubbles(); setGpuGeoForTest(undefined);
  try { return fn(); } finally { gfxLive.renderer = was; setMapGpu(false); }
};
test('the whole map one card frame: cleared to the backdrop, ONE drawImage, no readPixels, no processor picture, nothing drawn on the map\'s 2D context', () => onCard(() => {
  const { gal, ui } = mapFrame(0);
  for (let i = 0; i < 3; i++) {
    const log = []; GL_LOG.length = 0;
    if (i) { ui.cam.sightT -= 200; ui.cam.yaw += 0.01; }
    drawGalaxy(ctx2d(log), gal, ui, null, null, { w: 426, h: 240 });
    assert.equal(geoStats.gpu, true); assert.equal(geoStats.full, true, 'the whole map on the card');
    assert.deepEqual(log, ['card'], `the map's context: only the card's frame laid on it (${log.join(' ')})`);
    assert.equal(GL_LOG.filter((x) => x === 'readPixels').length, 0, 'nothing read back');
    assert.equal(GL_LOG.filter((x) => x.startsWith('tex:')).length, 0, 'no picture sent up (the frame\'s instances only)');
    assert.equal(GL_LOG.filter((x) => x === 'upload').length, 1, 'the frame\'s instances, one upload');
    const k = BACKDROP_A / 255;
    assert.ok(GL_LOG.includes(`clearColor:${BACKDROP.map((c) => Math.round(c * k * 1000) / 1000).join(',')},${BACKDROP_A}`), 'cleared to the backdrop');
    assert.ok(GL_LOG.includes(`clearColor:${BACKDROP.map((c) => Math.round(c * k * 1000) / 1000).join(',')},1`), 'the window opaque, as the processor\'s picture makes it');
    assert.equal(geoStats.pictures, 0); assert.equal(geoStats.composites, 1);
  }
}));
test('the frame\'s passes: the labels and panels last, scissored first to the map\'s window, then the whole UI; the regions an instance pass', () => onCard(() => {
  const { gal, ui } = mapFrame(0);
  ui.cam.dist = 160; // (zoomed out: the region's disc shows)
  gal.mw.view = mapView(ui.cam, { w: 426, h: 240 });
  const log = []; GL_LOG.length = 0;
  drawGalaxy(ctx2d(log), gal, ui, null, null, { w: 426, h: 240 });
  const scis = GL_LOG.filter((x) => x.startsWith('scissor:'));
  const win = `scissor:0,${240 - (18 + 240 - 36)},${426 - 108},${240 - 36}`;
  assert.ok(scis.includes(win), `the passes in the map's window are scissored to it (${scis.join(' ')})`);
  assert.ok(geoStats.passes >= 5);
  assert.ok(geoStats.instances > 300, `the labels' and the panel's text are instances too (${geoStats.instances})`);
}));
test('the galaxy\'s own picture is a card pass (two draw calls, its map and points sent up once a context), not a processor picture', () => onCard(() => {
  const { gal, ui } = mapFrame(0.8);
  const first = []; GL_LOG.length = 0;
  drawGalaxy(ctx2d(first), gal, ui, null, null, { w: 426, h: 240 });
  const ups = GL_LOG.filter((x) => x.startsWith('tex:')).length, statics = GL_LOG.filter((x) => x === 'static').length;
  assert.equal(ups, 1, 'the galaxy\'s map, once'); assert.equal(statics, 1 + 2, 'the points, once'); // (stage 5: + the star deck's two buffers, made once: render/gpu/mapstars.js)
  assert.deepEqual(first, ['card']);
  for (let i = 0; i < 2; i++) {
    GL_LOG.length = 0; ui.cam.yaw += 0.02; ui.cam.sightT -= 200; gal.mw.view = mapView(ui.cam, { w: 426, h: 240 });
    const log = [];
    drawGalaxy(ctx2d(log), gal, ui, null, null, { w: 426, h: 240 });
    assert.equal(GL_LOG.filter((x) => x.startsWith('tex:') || x === 'static').length, 0, 'nothing sent up again');
    assert.ok(GL_LOG.filter((x) => x.startsWith('tri:')).length >= 1 && GL_LOG.filter((x) => x.startsWith('inst:')).length >= 2, 'the disk and the points drawn');
    assert.deepEqual(log, ['card']);
  }
}));
test('a frame the card fails: the processor draws the whole map from the same recordings (backdrop, passes, its own picture of the galaxy)', () => {
  const failing = { begin() { throw new Error('the card failed'); }, range() {} };
  const m = { gl: { isContextLost: () => false }, canvas: { name: 'card' }, generation: 1 };
  const f = new GeoFrame(m, failing, 426, 240, 1);
  assert.equal(f.full, true);
  let cpuGalaxy = 0;
  f.clipTo([0, 18, 318, 204]); f.win = [0, 18, 318, 204];
  f.rec.box(5, 30, 3, 3, [255, 255, 255], 1); f.flush(null, f.rec);
  f.macro({ view: null, alpha: 1, x0: 0, y0: 18, w: 318, h: 204, key: 'k', cpu: () => { cpuGalaxy++; } });
  f.top.box(220, 20, 4, 4, [1, 2, 3], 1); f.flush(null, f.top, null);
  const log = [];
  assert.equal(f.present(ctx2d(log)), false);
  assert.ok(log[0] === 'fillRect' && log.length >= 3, `the backdrop, then the passes (${log.join(' ')})`);
  assert.equal(cpuGalaxy, 1, 'the processor\'s picture of the galaxy in its place');
  assert.equal(f.end(), false);
});
test('the one frame reads nothing back: no readPixels in the frame\'s code, and the bubbles\' timing sync is not made for a picture in it', () => {
  assert.doesNotMatch(read('src/render/gpu/mapgeo-gl.js').replace(/\/\/.*$/gm, ''), /readPixels/);
  assert.doesNotMatch(read('src/render/gpu/galdisk-gl.js').replace(/\/\/.*$/gm, ''), /readPixels/);
  assert.match(read('src/render/gpu/bubbles-gl.js'), /if \(!opts\.layer && !inst\.timer\.available/, 'the 1-pixel sync only outside the map\'s one frame');
});
test('a line running behind the card\'s camera is cut there, not dropped', () => onCard(() => {
  assert.ok(NEAR_CUT > 0.3, 'past where the projection gives up');
  const { gal, ui } = mapFrame(0);
  ui.cam.dist = 3; ui.cam.pitch = 0.2; const v = (gal.mw.view = mapView(ui.cam, { w: 426, h: 240 }));
  // a route stop well behind the camera and to its right: its leg is drawn from the start toward it, cut at the near depth (far off to the right)
  const behind = v.C.map((c, i) => c - v.f[i] * 40 + v.r[i] * 10);
  gal.route.stops = [{ id: 'behind', pos: behind, done: false, fueled: true }];
  gal.route.from = { pos: v.target };
  const legs = (full) => {
    let F = null;
    setGpuGeoForTest({ begin: (w, h, s, o) => (F = new GeoFrame({ gl: GL, canvas: { name: 'card' }, generation: 1 }, full ? { begin() {}, range() {}, picture() {} } : { draw() {} }, w, h, s, o)) });
    try { drawGalaxy(ctx2d([]), gal, ui, null, null, { w: 426, h: 240 }); } finally { setGpuGeoForTest(undefined); }
    const out = [];
    for (let i = 0; i < F.used; i++) { const o = i * STRIDE; if (F.pool[o + 6] === KIND.FINE && Math.abs(F.pool[o + 2] - F.pool[o]) > 200) out.push(Array.from(F.pool.subarray(o, o + 4))); }
    return out;
  };
  const cut = legs(true);
  assert.ok(cut.length >= 1 && cut.some((a) => Math.max(a[0], a[2]) > 426), `the leg drawn, to past the window's right edge (${JSON.stringify(cut)})`);
}));
test('the map\'s card is on by default in a browser (?mapgpu=0 turns it off), off in Node', async () => {
  const at = async (search, tag) => { globalThis.location = { search }; try { return (await import(`../src/flight/panels.js?s3${tag}`)).MAP_GPU; } finally { delete globalThis.location; } };
  assert.equal(await at('', 'a'), true);
  assert.equal(await at('?renderer=gpu', 'b'), true);
  assert.equal(await at('?mapgpu=0', 'c'), false);
  assert.equal(await at('?x=1&mapgpu=0', 'd'), false);
  assert.equal((await import('../src/flight/panels.js?s3node')).MAP_GPU, false);
});
test('with no clock, the bubbles\' ray step in the one frame follows the frames\' pace (no readback): coarser when frames drop, finer again after a hold, no see-saw', async () => {
  const B = await import('../src/render/gpu/bubbles-gl.js');
  B.resetGpuBubbles();
  let t = 1000;
  const run = (gap, n) => { for (let i = 0; i < n; i++) { t += gap; B.noteMapFrame(t); } return B.gpuStepState().step; };
  assert.equal(run(16.7, 30), 1, 'on time at 60 fps: step 1');
  assert.equal(run(40, 3), 2, 'frames at 25 fps: a step coarser');
  assert.equal(B.gpuStepState().source, 'frames');
  assert.equal(run(40, 2), 2, 'a few frames at the new step before it is judged');
  assert.equal(run(40, 1), 3, 'still dropping: coarser again');
  assert.equal(run(10, 10), 3, 'quick frames, but within the hold: kept');
  assert.equal(run(10, 400), 1, 'quick for long enough: finer, one step at a time, back to 1');
  run(40, 3); const held = B.gpuStepState().step;
  assert.equal(held, 2, 'the finer step given back at once');
  assert.equal(run(10, 100), 2, 'the hold doubled: one second of quick frames is not enough now');
  B.resetGpuBubbles(); t += 5000;
  assert.equal(run(600, 10), 1, 'gaps past FRAME_IDLE are the map standing still, not slow frames');
  assert.equal(B.FRAME_PERIOD, 1000 / 60);
});
