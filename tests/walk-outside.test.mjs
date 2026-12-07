// Walking the ship (src/walk/render.js): what's outside (the flight's own picture, m.outside, and the hull seen from
// inside) is drawn only when some of it can be seen: glass in view, a pixel the interior left open. A room with
// nothing open to the outside in view costs no flight picture at all. Drawn in Node with a canvas that draws nothing
// (its textures read back solid), m.outside stubbed and counted.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { data, fresh } from './helpers.mjs';
import { buildWorld } from '../src/walk/world.js';
import { Walker } from '../src/walk/walker.js';
import { Raster } from '../src/walk/raster.js';

// a 2D context that keeps only where it's been drawn on (rectangles filled, cleared, images put or drawn: an alpha
// mask, scaled and moved as the context is), reads back gray where drawn and nothing elsewhere, and takes every other
// call and does nothing. Enough for the walls' textures, whose windows and doors are cut with clearRect.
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
globalThis.ImageData ??= class { constructor(d, w, h) { this.data = d; this.width = w; this.height = h; } };
const { WalkView } = await import('../src/walk/render.js');

const S = JSON.parse(readFileSync(new URL('../data/ship3d.json', import.meta.url)));
const world = buildWorld(S, data), state = fresh();
const view = new WalkView(world, data);
view.noTraveler = true;

/** One frame in a room, facing yaw (rad; 0 is fore, toward the bow), on a 320×180 canvas: how often the outside was drawn. */
function frame(roomId, yaw, pitch = 0, scale = 1) {
  const walker = new Walker(world);
  walker.place(roomId);
  walker.yaw = yaw; walker.pitch = pitch;
  const canvas = new OffscreenCanvas(Math.round(320 * scale), Math.round(180 * scale)), ctx = canvas.getContext('2d');
  let calls = 0;
  view.render(ctx, { state, data, view: { scene: 'space' }, t: 1, dt: 0, noHud: true, outside: () => { calls++; }, hull: {} }, walker);
  return { calls, R: view.raster };
}

test('Raster.seeThrough: a frame drawn over everywhere has nothing open; a pixel left out is', () => {
  const R = new Raster(8, 4);
  assert.equal(R.seeThrough(), true, 'cleared: all of it open');
  R.color.fill(0xff102030);
  assert.equal(R.seeThrough(), false);
  R.color[31] = 0;
  assert.equal(R.seeThrough(), true);
});

test('in engineering (no glass) the outside is never drawn, whichever way you look', () => {
  for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const { calls, R } = frame('engineering', yaw);
    assert.equal(R.seeThrough(), false, `nothing open at yaw ${yaw}`);
    assert.equal(calls, 0, `outside drawn at yaw ${yaw}`);
  }
});

test('on the bridge, facing the canopy the outside is drawn once; facing aft, not at all', () => {
  const fwd = frame('bridge', 0, 0.05);
  assert.equal(fwd.calls, 1);
  assert.ok(fwd.R.seeThrough());
  const aft = frame('bridge', Math.PI);
  assert.equal(aft.calls, 0);
});

test('a room with a window: drawn while the window is in view, at a render scale too', () => {
  // the lounge's window is out to starboard (yaw +90°); to port, a wall
  assert.equal(frame('lounge', Math.PI / 2).calls, 1);
  assert.equal(frame('lounge', Math.PI / 2, 0, 2).calls, 1);
  assert.equal(frame('lounge', -Math.PI / 2).calls, 0);
});
