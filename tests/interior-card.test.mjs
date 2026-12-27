// The helm's interior on the card (src/walk/interior-gl.js, walk/render.js INTERIOR): with the card's interior on and the view outside taking a cover, the walk writes its triangles down
// and the processor fills none of the helm (no raster triangle, no hull picture), the card's pass gets them all (the interior's and the hull's), and the crosshair names the same
// thing as the processor's raster would. Raster record mode itself: nothing of the picture touched, the pick at the crosshair as tri() leaves it, a replay the same picture. The
// atlas's bookkeeping: a texture sent once, a small one known by its picture, a full atlas started again. Drawn in Node with a canvas that draws nothing (walk-outside.test.mjs's).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { data, fresh } from './helpers.mjs';
import { buildWorld } from '../src/walk/world.js';
import { Walker } from '../src/walk/walker.js';
import { Raster, InteriorRecord } from '../src/walk/raster.js';

// (the same stand-in canvas as tests/walk-outside.test.mjs)
function fakeCtx(canvas) {
  const W2 = canvas.width, H2 = canvas.height, A = (canvas.alpha = new Uint8Array(W2 * H2));
  let T = [1, 1, 0, 0];
  const stack = [];
  const box = (x, y, w, h, v) => {
    const xa = Math.round(T[2] + x * T[0]), xb = Math.round(T[2] + (x + w) * T[0]), ya = Math.round(T[3] + y * T[1]), yb = Math.round(T[3] + (y + h) * T[1]);
    for (let yy = Math.max(0, Math.min(ya, yb)); yy < Math.min(H2, Math.max(ya, yb)); yy++) for (let xx = Math.max(0, Math.min(xa, xb)); xx < Math.min(W2, Math.max(xa, xb)); xx++) A[yy * W2 + xx] = typeof v === 'function' ? v(xx, yy) : v;
  };
  const ctx = {
    canvas, fillStyle: '', strokeStyle: '', globalAlpha: 1, globalCompositeOperation: 'source-over', lineWidth: 1, font: '', imageSmoothingEnabled: false,
    save() { stack.push(T.slice()); }, restore() { if (stack.length) T = stack.pop(); },
    translate(x, y) { T[2] += x * T[0]; T[3] += y * T[1]; }, scale(a, d) { T[0] *= a; T[1] *= d; },
    setTransform(a = 1, b = 0, c = 0, d = 1, e = 0, f = 0) { T = typeof a === 'object' ? [a.a, a.d, a.e, a.f] : [a, d, e, f]; }, resetTransform() { T = [1, 1, 0, 0]; },
    getTransform() { return { a: T[0], b: 0, c: 0, d: T[1], e: T[2], f: T[3] }; },
    fillRect(x, y, w, h) { box(x, y, w, h, 255); }, clearRect(x, y, w, h) { box(x, y, w, h, 0); },
    putImageData(img, x, y) { box(x, y, img.width, img.height, (xx, yy) => img.data[((yy - y) * img.width + (xx - x)) * 4 + 3]); },
    drawImage(src, x = 0, y = 0) { if (src.alpha) box(x, y, src.width, src.height, (xx, yy) => Math.max(A[yy * W2 + xx], src.alpha[(yy - Math.round(T[3] + y * T[1])) * src.width + (xx - Math.round(T[2] + x * T[0]))] || 0)); },
    getImageData(x, y, w, h) { const d = new Uint8ClampedArray(w * h * 4); for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const a = A[(y + j) * W2 + x + i] || 0, o = (j * w + i) * 4; d[o] = d[o + 1] = d[o + 2] = 128; d[o + 3] = a; } return { width: w, height: h, data: d }; },
    createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
    measureText() { return { width: 0 }; },
    createLinearGradient() { return { addColorStop() {} }; }, createRadialGradient() { return { addColorStop() {} }; }, createPattern() { return {}; },
  };
  return new Proxy(ctx, { get: (t, k) => (k in t ? t[k] : () => {}) });
}
globalThis.OffscreenCanvas ??= class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return (this.ctx ||= fakeCtx(this)); } };
globalThis.ImageData ??= class { constructor(d, w, h) { if (typeof d === 'number') { h = w; w = d; d = new Uint8ClampedArray(w * h * 4); } this.data = d; this.width = w; this.height = h; } }; // (also new ImageData(w, h): the hull's own picture)
globalThis.OffscreenCanvas ??= class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return (this.ctx ||= fakeCtx(this)); } };
globalThis.ImageData ??= class { constructor(d, w, h) { if (typeof d === 'number') { h = w; w = d; d = new Uint8ClampedArray(w * h * 4); } this.data = d; this.width = w; this.height = h; } }; // (also new ImageData(w, h): the hull's own picture)
const { WalkView, INTERIOR, COVER } = await import('../src/walk/render.js');
const { setInteriorCardForTest, AtlasPlan, texHash } = await import('../src/walk/interior-gl.js');
const { setShipModel, hullStats } = await import('../src/render/hull3d.js');

const S = JSON.parse(readFileSync(new URL('../data/ship3d.json', import.meta.url)));
setShipModel(S);
const world = buildWorld(S, data), state = fresh();
const view = new WalkView(world, data);
view.noTraveler = true;

/** A stand-in for the card's pass: keeps what it was handed, gives a texture back (or null: the card failed). */
function standIn(ok = true) {
  const s = { calls: 0, rec: null, o: null, last: { passes: 4, sent: 0, tris: 0 }, draw(rec, o) { s.calls++; s.rec = { tris: rec.count, hull: rec.hull.length >> 2 }; s.o = o; return ok ? { fake: true } : null; } };
  return s;
}
/** One frame at the helm facing the canopy: the outside stub takes the cover as the card's frame would (calls its card), or refuses it. */
function helmFrame({ card = true, takes = true, pitch = 0.05, yaw = 0 } = {}) {
  const walker = new Walker(world);
  walker.place('bridge');
  walker.yaw = yaw; walker.pitch = pitch;
  const canvas = new OffscreenCanvas(320, 180), ctx = canvas.getContext('2d');
  const seen = { calls: 0, cover: null, took: null };
  const outside = (c, eye, R, quiet, cover) => { seen.calls++; seen.cover = cover || null; if (cover && cover.card) { seen.took = cover.card(); return takes && !!seen.took; } return false; };
  outside.cover = true;
  INTERIOR.on = card;
  const f0 = view.raster.fills, h0 = hullStats.rasters;
  view.render(ctx, { state, data, view: { scene: 'space' }, t: 1, dt: 0, noHud: true, outside, hull: {} }, walker);
  INTERIOR.on = true;
  return { seen, fills: view.raster.fills - f0, hull: hullStats.rasters - h0, look: view.look, stats: view.cardStats, R: view.raster };
}

test('at the helm with the card\'s interior on: no processor raster of the helm, every triangle handed to the card', () => {
  const C = standIn();
  setInteriorCardForTest(C);
  try {
    const r = helmFrame();
    assert.equal(r.seen.calls, 1, 'the view outside drawn once');
    assert.ok(r.seen.cover && typeof r.seen.cover.card === 'function', 'the cover handed over is the card\'s, not a canvas');
    assert.equal(C.calls, 1, 'the card\'s pass ran once');
    assert.equal(r.fills, 0, 'no triangle filled on the processor');
    assert.equal(r.hull, 0, 'no hull picture made on the processor');
    assert.ok(C.rec.tris > 50, `the interior's triangles handed over (${C.rec.tris})`);
    assert.ok(C.rec.hull > 50, `the hull's triangles handed over (${C.rec.hull})`);
    assert.deepEqual([C.o.w, C.o.h], [320, 180]);
    assert.equal(r.stats.card, true);
    assert.equal(r.R.rec, null, 'record mode ended with the frame');
  } finally { setInteriorCardForTest(undefined); }
});

test('the crosshair names the same thing with the interior on the card as with the processor\'s raster', () => {
  const C = standIn();
  setInteriorCardForTest(C);
  try {
    let n = 0;
    for (const [yaw, pitch] of [[0, -0.3], [0, -0.5], [0.6, -0.2], [-0.6, -0.2], [0.3, 0.3], [1.2, 0]]) {
      const a = helmFrame({ yaw, pitch }), b = helmFrame({ card: false, yaw, pitch });
      assert.ok(b.fills > 50, 'the processor\'s way fills the helm');
      assert.equal(!!a.look, !!b.look, `something under the crosshair both ways or neither (${yaw}, ${pitch})`);
      if (!a.look) continue;
      assert.equal(a.look.name, b.look.name);
      assert.ok(Math.abs(a.look.dist - b.look.dist) < 1e-9);
      if (a.stats && a.stats.card) n++;
    }
    assert.ok(n >= 2, `picks compared on card frames (${n})`);
  } finally { setInteriorCardForTest(undefined); }
});

test('where the card\'s frame does not take the cover (or its pass fails), the processor fills the helm as before', () => {
  for (const [ok, takes] of [[true, false], [false, true]]) {
    const C = standIn(ok);
    setInteriorCardForTest(C);
    try {
      const r = helmFrame({ takes });
      assert.ok(r.fills > 50, `filled on the processor (pass ${ok}, taken ${takes})`);
      assert.equal(r.hull, 1, 'the hull drawn on the processor once');
      assert.equal(r.stats.fallback, true);
    } finally { setInteriorCardForTest(undefined); }
  }
});

test('no card (or ?cover=0): the processor\'s raster, no record', () => {
  setInteriorCardForTest(null);
  try { const r = helmFrame(); assert.ok(r.fills > 50); assert.equal(r.stats, null); } finally { setInteriorCardForTest(undefined); }
  const C = standIn();
  setInteriorCardForTest(C); COVER.on = false;
  try { const r = helmFrame(); assert.equal(C.calls, 0); assert.ok(r.fills > 50); } finally { COVER.on = true; setInteriorCardForTest(undefined); }
});

test('Raster record mode: nothing of the picture touched, the pick as tri() leaves it, a replay the same picture', () => {
  const tex = { w: 4, h: 4, data: new Uint32Array(16).map((_, i) => (i === 5 ? 0x00000000 : 0xff000000 | (i * 9))) };
  const scene = (R) => {
    R.begin({ at: [0, 0, 0], yaw: 0, pitch: 0 });
    R.poly([[4, -2, -1], [4, 2, -1], [4, 2, 1], [4, -2, 1]], [[0, 4], [4, 4], [4, 0], [0, 0]], { tex, shade: 0.8 }, 1);
    R.poly([[3, -0.3, -0.3], [3, 0.3, -0.3], [3, 0.3, 0.3], [3, -0.3, 0.3]], null, { color: 0xff3366aa }, 2);
    R.poly([[2, 0.2, -2], [2, 2, -2], [2, 2, 2]], null, { color: 0xff00ff00 }, 3);
  };
  const A = new Raster(64, 36, 30), B = new Raster(64, 36, 30);
  scene(A);
  B.rec = new InteriorRecord();
  scene(B);
  assert.equal(B.fills, 0);
  assert.ok(B.color.every((c) => c === 0) && B.depth.every((d) => d === 0), 'nothing filled');
  assert.equal(B.rec.count, 5);
  assert.deepEqual(B.hit, A.hit, 'the same pick');
  B.replay();
  assert.deepEqual([...B.color], [...A.color], 'the replay is the same picture');
  assert.deepEqual(B.hit, A.hit);
  assert.equal(B.rec, null);
});

test('the atlas: a texture sent once, a small one known by its picture, a full atlas started again with the frame\'s own', () => {
  const T = (w, h, v) => ({ w, h, data: new Uint32Array(w * h).fill(v) });
  const P = new AtlasPlan(64, 16), a = T(16, 16, 1), a2 = T(16, 16, 1), b = T(32, 16, 2);
  assert.equal(texHash(a), texHash(a2));
  let r = P.place([a, b]);
  assert.equal(r.send.length, 2);
  r = P.place([a2, b]);
  assert.equal(r.send.length, 0, 'the same picture again: nothing sent');
  assert.deepEqual(r.slots.get(a2), r.slots.get(a) || P.place([a]).slots.get(a));
  b.rev = 1;
  assert.equal(P.place([b]).send.length, 1, 'a texture drawn again (its rev moved on): sent again');
  const c = T(32, 16, 3);
  r = P.place([c, a]);
  assert.ok(r.reset, 'full: started again');
  assert.equal(r.send.length, 2);
  assert.equal(P.place([T(65, 4, 0)]), null, 'one too wide for the atlas: none');
});
