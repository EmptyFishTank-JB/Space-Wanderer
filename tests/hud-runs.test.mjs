// The HUD's pixels drawn as runs (docs/deep-giant-perf/): on a context that puts every rectangle on whole texels (hudfont.js's gridContext,
// unturned; its HiCtx) a line's straight runs, a glyph's strokes and an outline's rows go as one rectangle each, far fewer fills, and the pixels are exactly the
// ones the pixel-at-a-time drawing makes, alpha and all. Elsewhere (a turned transform, a plain context) every pixel is still its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { text, line, snaps, glyphRects, GLYPHS, pixelEllipse } from '../src/render/gfx.js';
import { gridContext, HiCtx, text as fineText, line as fineLine, glyphRuns, glyphTexels } from '../src/flight/hudfont.js';

/** A raster 2D context: fills (through its scale-and-shift transform) blended into a float RGB buffer; counts its fills; a fill off whole pixels is noted. */
function raster(W = 400, H = 260) {
  const buf = new Float64Array(W * H * 3);
  let T = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
  const g = {
    fills: 0, soft: 0, fillStyle: 'rgb(0,0,0)', imageSmoothingEnabled: true, canvas: {},
    save() {}, restore() {}, setTransform(a, b, c, d, e, f) { T = { a, b, c, d, e, f }; }, getTransform: () => ({ ...T }),
    translate(x, y) { T = { ...T, e: T.e + x * T.a, f: T.f + y * T.d }; }, scale(x, y) { T = { ...T, a: T.a * x, d: T.d * y }; }, resetTransform() { T = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; },
    rotate() {}, transform() {}, drawImage() {},
    fillRect(x, y, w, h) {
      this.fills++;
      const x0 = x * T.a + T.e, y0 = y * T.d + T.f, x1 = (x + w) * T.a + T.e, y1 = (y + h) * T.d + T.f;
      const R = (v) => { const r = Math.round(v); if (Math.abs(v - r) > 1e-6) this.soft++; return r; };
      const m = /rgba?\(([^)]*)\)/.exec(this.fillStyle), p = m[1].split(',').map(Number), a = p.length > 3 ? p[3] : 1;
      for (let j = Math.max(0, Math.min(R(y0), R(y1))); j < Math.min(H, Math.max(R(y0), R(y1))); j++) for (let i = Math.max(0, Math.min(R(x0), R(x1))); i < Math.min(W, Math.max(R(x0), R(x1))); i++) {
        const q = (j * W + i) * 3;
        for (let c = 0; c < 3; c++) buf[q + c] += (p[c] - buf[q + c]) * a;
      }
    },
  };
  return { g, buf };
}
const sameBuf = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const ALL = Object.keys(GLYPHS).join('');

function scene(g) {
  for (let i = 0; i < 6; i++) text(g, ALL.slice(i * 9, i * 9 + 9), 3 + i * 7, 4 + i * 11, [150, 240, 190], i % 2 ? 0.45 : 1);
  text(g, 'HULL 87%  -71.9 KM  6.8 BAR', 10.4, 90.6, [255, 190, 90], 0.7);
  for (const [x0, y0, x1, y1] of [[2, 2, 300, 2], [5, 120, 5, 10], [10, 10, 200, 47], [200, 47, 10, 10], [30, 170, 70, 20], [70, 20, 30, 170], [3.4, 100.6, 250.2, 140.7], [100, 100, 100, 100], [300, 10, 290, 160], [12, 150, 13, 151]])
    line(g, [120, 170, 255], x0, y0, x1, y1, 0.3);
  for (const [cx, cy, rx, ry] of [[160, 150, 36, 12], [60, 60, 9, 9], [250, 80, 3, 20]]) pixelEllipse(g, [240, 200, 120], cx, cy, rx, ry, 0.55);
}

test('a glyph\'s rectangles are its lit pixels, each once', () => {
  for (const ch of Object.keys(GLYPHS)) {
    const s = GLYPHS[ch], rows = [0, 1, 2, 3, 4].map((j) => s.slice(j * 3, j * 3 + 3)), seen = new Set();
    for (const [x, y, w, h] of glyphRects(rows)) for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) { const k = `${i},${j}`; assert.ok(!seen.has(k), `${ch}: ${k} twice`); seen.add(k); assert.equal(rows[j][i], '1', `${ch}: ${k} lit`); }
    assert.equal(seen.size, [...s].filter((c) => c === '1').length, ch);
  }
});

test('on the HUD\'s grid the runs make the same pixels with far fewer fills, at every scale', () => {
  for (const k of [1, 1.5, 2, 3]) {
    const A = raster(), B = raster();
    gridContext(A.g, k); gridContext(B.g, k);
    if (k > 1) { A.g.hair = k; B.g.hair = k; }
    B.g.unturned = () => false; // (the reference: as if turned, every pixel its own fill)
    assert.ok(snaps(A.g) && !snaps(B.g));
    scene(A.g); scene(B.g);
    assert.ok(sameBuf(A.buf, B.buf), `${k}: the same pixels`);
    assert.equal(A.g.soft, 0, `${k}: whole pixels`);
    assert.ok(A.g.fills < B.g.fills * 0.6, `${k}: ${A.g.fills} fills against ${B.g.fills}`);
  }
});

test('the finer font and its lines: the same texels as runs, on the grid and on a HiCtx', () => {
  for (const k of [1.5, 2, 2.5]) {
    const A = raster(), B = raster();
    gridContext(A.g, k); gridContext(B.g, k); B.g.unturned = () => false;
    for (const G of [A.g, B.g]) { fineText(G, `THE QUICK BROWN FOX ${ALL}`, 4, 6, [255, 255, 255], 0.5); fineLine(G, [150, 240, 190], 3, 40, 300, 90, 0.4); fineLine(G, [150, 240, 190], 300, 150, 20, 60, 0.4); fineLine(G, [150, 240, 190], 50, 20, 50, 170, 0.4); }
    assert.ok(sameBuf(A.buf, B.buf), `${k}: the same texels`);
    assert.ok(A.g.fills < B.g.fills, `${k}: fewer fills`);
    for (const ch of 'AMW08') assert.equal(glyphRuns(ch, k).reduce((n, [, , w, h]) => n + w * h, 0), glyphTexels(ch, k).length, `${k} ${ch}: every texel once`);
    const H1 = new HiCtx(320, 180, k), H2 = new HiCtx(320, 180, k);
    H2.texSnap = false;
    for (const H of [H1, H2]) { H.clear([10, 20, 30]); fineText(H, 'REDLINE BURN 39 S', 8, 8, [255, 90, 60], 0.6); fineLine(H, [150, 240, 190], 2, 170, 310, 4, 0.35); text(H, 'MARGIN RED', 20, 60, [255, 255, 255], 0.8); line(H, [200, 200, 0], 0, 100, 319, 120, 0.5); }
    assert.ok(H1.data.every((v, i) => v === H2.data[i]), `${k}: HiCtx the same`);
  }
});

test('a turned transform or a plain context keeps every pixel its own fill', () => {
  const P = raster();
  assert.equal(snaps(P.g), false, 'a plain context');
  text(P.g, 'HH', 0, 0, [255, 255, 255]);
  assert.equal(P.g.fills, [...GLYPHS.H].filter((c) => c === '1').length * 2);
  const G = raster(); gridContext(G.g, 2); G.g.setTransform(2, 0.1, 0, 2, 0, 0);
  assert.equal(snaps(G.g), false, 'turned');
  const rec = new Proxy({}, { get: (o, k) => (k in o ? o[k] : () => rec) });
  assert.equal(snaps(rec), false, 'a recorder whose every property is a function');
});
