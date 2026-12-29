// The deep-giant frame's second round (docs/deep-giant-perf/README.md): the HUD's text and rings drawn from pictures where that is the same pixels (src/render/gfx.js
// textRunOf, pixelEllipse, ellipseRuns), and the air's stretches sent up only as far as they are used (src/flight/gpu-air-draw.js sendRows, gpu-air.js boltSegments' kept buffer).
// The pictures are checked here on a raster stand-in for a 2D context (which texel gets which fill); tools/hud-text-runs-check.mjs checks them byte for byte in Chromium.
import test from 'node:test';
import assert from 'node:assert/strict';
import { text, pixelEllipse, ellipseRuns, textWidth, TEXT_RUNS } from '../src/render/gfx.js';
import { gridContext } from '../src/flight/hudfont.js';
import { sendRows } from '../src/flight/gpu-air-draw.js';
import { boltSegments } from '../src/flight/gpu-air.js';

// a 2D context's stand-in: rectangles and pictures land on whole texels (the transform's scale and offset), each texel keeps the last fill put on it
class Raster {
  constructor(w, h) { this.canvas = { width: w, height: h }; this.px = new Map(); this.T = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; this.fills = 0; this.draws = 0; this.globalAlpha = 1; this.globalCompositeOperation = 'source-over'; this.filter = 'none'; this.shadowBlur = 0; this.imageSmoothingEnabled = false; this.fillStyle = '#000000'; }
  getContext() { return this; }
  get width() { return this.canvas.width; }
  get height() { return this.canvas.height; }
  setTransform(a, b, c, d, e, f) { this.T = { a, b, c, d, e, f }; }
  getTransform() { return { ...this.T }; }
  translate(x, y) { this.T = { ...this.T, e: this.T.e + x * this.T.a, f: this.T.f + y * this.T.d }; }
  clearRect() { this.px.clear(); }
  fillRect(x, y, w, h) {
    this.fills++;
    const T = this.T, x0 = Math.round(x * T.a + T.e), y0 = Math.round(y * T.d + T.f), x1 = Math.round((x + w) * T.a + T.e), y1 = Math.round((y + h) * T.d + T.f);
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) this.px.set(`${i},${j}`, this.fillStyle);
  }
  drawImage(img, x, y, w, h) {
    this.draws++;
    const T = this.T, ox = Math.round(x * T.a + T.e), oy = Math.round(y * T.d + T.f);
    assert.equal(Math.round((x + w) * T.a + T.e) - ox, img.canvas.width, 'a picture laid on one texel to one texel (wide)');
    assert.equal(Math.round((y + h) * T.d + T.f) - oy, img.canvas.height, 'a picture laid on one texel to one texel (high)');
    for (const [k, v] of img.px) { const [i, j] = k.split(',').map(Number); this.px.set(`${ox + i},${oy + j}`, v); }
  }
}
const pixels = (g) => [...g.px].sort().join(';');
// the cache on the stand-ins (in a browser it is only on real 2D contexts), put back after
function withPictures(fn) {
  const was = { real: TEXT_RUNS.real, canvas: TEXT_RUNS.canvas };
  TEXT_RUNS.real = (ctx) => ctx instanceof Raster; TEXT_RUNS.canvas = (w, h) => new Raster(w, h);
  TEXT_RUNS.runs.clear(); TEXT_RUNS.seen.clear();
  try { return fn(); } finally { Object.assign(TEXT_RUNS, was); TEXT_RUNS.runs.clear(); TEXT_RUNS.seen.clear(); }
}
const STRINGS = ['ALT -40.0 KM', 'REDLINE BURN  \uE000 LIGHT', 'pressure 3.28 bar / 10', '15.46986°N', '', ' '];
const drawAll = (g, a) => {
  STRINGS.forEach((s, i) => text(g, s, 3 + (i % 3), 2 + i * 9, [120 + i * 20, 230, 170], a));
  [[6, 4], [12, 7], [3, 1], [20, 9.6]].forEach(([rx, ry], i) => pixelEllipse(g, [255, 200, 90], 150 + i * 2.4, 30 + i * 30, rx, ry, a));
};

test('the HUD pictures: the same texels as the rectangles, made the second time a string or ring is drawn, then drawn from', () => withPictures(() => {
  for (const k of [1]) for (const off of [[0, 0], [5, 3]]) for (const a of [1, 0.95, 0.3]) {
    const plain = gridContext(new Raster(400, 200), k);
    plain.translate(...off);
    const was = TEXT_RUNS.real; TEXT_RUNS.real = () => false; // (the rectangles alone)
    try { drawAll(plain, a); } finally { TEXT_RUNS.real = was; }
    TEXT_RUNS.runs.clear(); TEXT_RUNS.seen.clear();
    const frames = [];
    for (let f = 0; f < 3; f++) {
      const g = gridContext(new Raster(400, 200), k);
      g.translate(...off);
      drawAll(g, a);
      frames.push(g);
      assert.equal(pixels(g), pixels(plain), `frame ${f}, offset ${off}, alpha ${a}: the same texels, the same fills`);
    }
    assert.equal(frames[0].draws, 0, 'the first frame: rectangles alone (nothing seen twice yet)');
    assert.ok(frames[2].draws >= STRINGS.length + 4 && frames[2].fills < frames[0].fills / 4, `the third frame from its pictures (${frames[2].draws} pictures, ${frames[2].fills} fills against ${frames[0].fills})`);
  }
}));

test('the pictures are left alone where they would not be the same pixels: a fraction of a texel, a turned or faded context, a plain or stand-in context', () => withPictures(() => {
  for (const setup of [(g) => g.translate(0.5, 0), (g) => g.translate(0, 0.25), (g) => { g.globalAlpha = 0.5; }, (g) => { g.globalCompositeOperation = 'lighter'; }, (g) => { g.imageSmoothingEnabled = true; }]) {
    TEXT_RUNS.runs.clear(); TEXT_RUNS.seen.clear();
    for (let f = 0; f < 3; f++) { const g = gridContext(new Raster(400, 200), 1); setup(g); drawAll(g, 1); assert.equal(g.draws, 0, `${setup}: rectangles every frame`); }
  }
  // (a context that does not snap: no grid at all)
  TEXT_RUNS.runs.clear(); TEXT_RUNS.seen.clear();
  for (let f = 0; f < 3; f++) { const g = new Raster(400, 200); drawAll(g, 1); assert.equal(g.draws, 0, 'no grid: rectangles'); }
}));

test(`in Node the cache says no to every context (only a browser's own 2D contexts are real): the other tests' stand-ins draw as they always did`, () => {
  TEXT_RUNS.runs.clear(); TEXT_RUNS.seen.clear();
  for (let f = 0; f < 3; f++) { const g = gridContext(new Raster(400, 200), 1); drawAll(g, 1); assert.equal(g.draws, 0); }
  assert.equal(TEXT_RUNS.runs.size, 0);
});

test('the cache: a string drawn once never makes a picture (numbers that change every frame), the oldest pictures go past the most kept, text() goes on as far either way', () => withPictures(() => {
  const g = gridContext(new Raster(400, 200), 1);
  for (let i = 0; i < 50; i++) text(g, `T+${i}.${i % 7}`, 4, 4, [255, 255, 255]);
  assert.equal(TEXT_RUNS.runs.size, 0, 'fifty strings seen once: no pictures');
  const was = TEXT_RUNS.max;
  TEXT_RUNS.max = 8;
  try {
    for (let r = 0; r < 2; r++) for (let i = 0; i < 20; i++) text(g, `S${i}`, 4, 4, [255, 255, 255]);
    assert.ok(TEXT_RUNS.runs.size <= 8, `kept ${TEXT_RUNS.runs.size}, at most 8`);
  } finally { TEXT_RUNS.max = was; }
  for (const s of STRINGS) {
    TEXT_RUNS.runs.clear(); TEXT_RUNS.seen.clear();
    const ends = [0, 1, 2].map(() => text(gridContext(new Raster(400, 200), 1), s, 7, 3, [200, 200, 200]));
    assert.deepEqual(new Set(ends).size, 1, `"${s}": the same end from rectangles and from its picture`);
    if (s) assert.equal(ends[0] - 7, textWidth(s) + 1, `"${s}": as far on as its width`);
  }
}));

test('ellipseRuns: each row of the outline its runs, the same pixels as the outline drawn a pixel at a time', () => {
  for (const [rx, ry] of [[1, 1], [3, 1], [6, 4], [12, 7], [20, 20], [30, 10], [2, 9]]) {
    const runs = new Raster(200, 200), each = new Raster(200, 200);
    gridContext(runs, 1); // (snaps: runs)
    const was = TEXT_RUNS.real; TEXT_RUNS.real = () => false;
    try { pixelEllipse(runs, [255, 255, 255], 100, 100, rx, ry); } finally { TEXT_RUNS.real = was; }
    pixelEllipse(each, [255, 255, 255], 100, 100, rx, ry); // (a plain context: a pixel a fill)
    assert.equal(pixels(runs), pixels(each), `${rx} x ${ry}`);
    assert.ok(runs.fills <= each.fills, `${rx} x ${ry}: no more fills as runs (${runs.fills} against ${each.fills})`);
    assert.equal(ellipseRuns(rx, ry), ellipseRuns(rx, ry), 'kept by its radii');
    const n = ellipseRuns(rx, ry).reduce((s, r) => s + r[2], 0);
    assert.equal(n, each.fills, 'the runs cover each pixel once');
  }
});

test('sendRows: only the stretches used go up, two rows of n texels from one kept buffer; boltSegments fills a kept buffer the same', () => {
  const calls = [], gl = { TEXTURE0: 0x84c0, TEXTURE_2D: 0x0de1, RGBA: 0x1908, FLOAT: 0x1406, activeTexture() {}, bindTexture() {}, texSubImage2D(...a) { calls.push(a); } };
  const data = new Float32Array(64 * 8).map((_, i) => i + 0.5);
  const S = sendRows(gl, {}, 3, data, 5, null);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls.map((c) => [c[2], c[3], c[4], c[5]]), [[0, 0, 5, 1], [0, 1, 5, 1]], 'row 0 and row 1, five texels each');
  assert.deepEqual(calls.map((c) => c[9]), [0, 20], 'each row from its place in the buffer');
  for (let i = 0; i < 5; i++) for (let c = 0; c < 4; c++) { assert.equal(S[i * 4 + c], data[i * 8 + c]); assert.equal(S[(5 + i) * 4 + c], data[i * 8 + 4 + c]); }
  assert.equal(sendRows(gl, {}, 3, data, 3, S), S, 'the buffer kept when it is big enough');
  calls.length = 0;
  sendRows(gl, {}, 3, data, 0, S);
  assert.equal(calls.length, 0, 'none: nothing sent');
  assert.ok(sendRows(gl, {}, 3, data, 64, S).length >= 64 * 8, 'grown when it is not');
  // boltSegments into a kept buffer: the same n and the same numbers as into its own
  const cells = [{ ox: 0, oy: 0 }, { ox: 1, oy: 2, parent: 0 }, { ox: 2, oy: 3, parent: 1 }];
  const bolt = { st: { cells, main: new Set([1, 2]) }, ph: { leader: 0.5, stroke: 0.9, flash: 0.2 }, rx: 10, ry: 20, cw: 2, ch: 3, snd: { distKm: 7 } };
  const own = boltSegments([bolt]), out = new Float32Array(4096 * 8).fill(9), kept = boltSegments([bolt], 4096, out);
  assert.equal(kept.data, out);
  assert.equal(kept.n, own.n);
  assert.ok(own.n > 0);
  assert.deepEqual([...kept.data.subarray(0, own.n * 8)], [...own.data.subarray(0, own.n * 8)]);
  assert.equal(boltSegments(null, 4096, out).n, 0);
});
