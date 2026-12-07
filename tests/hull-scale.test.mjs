// What's outside the glass while walking, at the render scale (src/render/hull3d.js renderShip; the 2D scenes of the
// voyage's own sky, src/render/gfx.js GRAIN): the hull seen from inside drawn in the canvas's own pixels, as fine as
// the rest of the view, and the 2D scenes' pixels, lines and rows the canvas's finer ones; at 1x everything exactly as
// it was (the exterior cameras' picks the same).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// a canvas that records what's put on it: the images put (their size), the images drawn (and the transform then), the
// rectangles filled
function fakeCtx(canvas) {
  let T = [1, 0, 0, 1, 0, 0];
  const stack = [];
  const c = {
    canvas, puts: [], draws: [], fills: [], fillStyle: '', globalCompositeOperation: 'source-over', globalAlpha: 1,
    save() { stack.push(T.slice()); }, restore() { if (stack.length) T = stack.pop(); },
    setTransform(a = 1, b = 0, cc = 0, d = 1, e = 0, f = 0) { T = [a, b, cc, d, e, f]; }, translate(x, y) { T[4] += x * T[0]; T[5] += y * T[3]; }, scale(a, d) { T[0] *= a; T[3] *= d; },
    getTransform() { return { a: T[0], b: T[1], c: T[2], d: T[3], e: T[4], f: T[5] }; },
    putImageData(img, x, y) { c.puts.push({ w: img.width, h: img.height, x, y, img }); },
    getImageData(x, y, w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4), x, y }; },
    createImageData(w, h) { return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }; },
    drawImage(src, x, y, w, h) { c.draws.push({ src, x, y, w, h, T: T.slice() }); },
    fillRect(x, y, w, h) { c.fills.push([x, y, w, h]); },
    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {}, arc() {}, rect() {}, stroke() {}, ellipse() {},
    createLinearGradient() { return { addColorStop() {} }; }, createRadialGradient() { return { addColorStop() {} }; },
  };
  return c;
}
globalThis.OffscreenCanvas ??= class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return (this.ctx ||= fakeCtx(this)); } };
globalThis.ImageData ??= class { constructor(w, h) { this.width = w; this.height = h; this.data = new Uint8ClampedArray(w * h * 4); } };
const { setShipModel, renderShip } = await import('../src/render/hull3d.js');
const gfx = await import('../src/render/gfx.js');
const { drawSurfaceScene } = await import('../src/render/terrain.js');
const { drawStar } = await import('../src/render/celestial.js');

const S = JSON.parse(readFileSync(new URL('../data/ship3d.json', import.meta.url)));
setShipModel(S);
const canvas = (s) => { const c = new OffscreenCanvas(Math.round(320 * s), Math.round(180 * s)), x = c.getContext('2d'); x.setTransform(s, 0, 0, s, 0, 0); return x; };

test('the hull seen from the bridge, at render scale 2: drawn on a 640×360 layer, untransformed, about four times the pixels', () => {
  const cam = { at: [-20.5, 0, 11.3], look: [1, 0, 0.05] };
  const counts = {};
  for (const s of [1, 2]) {
    const ctx = canvas(s);
    renderShip(ctx, cam, { cull: true, walk: true, scale: s });
    const d = ctx.draws.at(-1), img = d.src.getContext('2d').puts.at(-1);
    assert.equal(img.w, 320 * s); assert.equal(img.h, 180 * s);
    if (s > 1) assert.deepEqual(d.T, [1, 0, 0, 1, 0, 0], 'drawn in the canvas\'s own pixels');
    let n = 0;
    for (let i = 3; i < img.img.data.length; i += 4) if (img.img.data[i]) n++;
    counts[s] = n;
  }
  assert.ok(counts[1] > 500, `the hull in view (${counts[1]} px)`);
  assert.ok(Math.abs(counts[2] / counts[1] - 4) < 0.4, `four times the pixels (${counts[2]} against ${counts[1]})`);
});

test('the exterior cameras\' picks come back in the picture\'s pixels at a scale too (within a pixel or two of 1x\'s)', () => {
  const cam = S.cameras.exterior[0];
  const a = renderShip(canvas(1), cam, {}), b = renderShip(canvas(2), cam, { scale: 2 });
  assert.ok(a.length > 3, 'parts to pick');
  for (const p of a) {
    const q = b.find((x) => x.id === p.id);
    assert.ok(q, p.id);
    assert.ok(Math.abs(q.x - p.x) <= 1.5 && Math.abs(q.y - p.y) <= 1.5 && Math.abs(q.w - p.w) <= 2.5 && Math.abs(q.h - p.h) <= 2.5, `${p.id}: ${JSON.stringify(p)} / ${JSON.stringify(q)}`);
  }
});

test('the 2D scenes at a grain of 2: their rows half a picture pixel, finer; at 1, whole pixels, as they were', () => {
  const sys = { id: 'sys', star: { radius: 0.004, color: '#ffe0b0', cls: 'G', lum: 1 }, byId: {} };
  const body = { id: 'b', type: 'rocky', atmosphere: 'thin', parent: 'star', a: 1, radius: 0.00002 };
  const draw = (g) => { const ctx = canvas(g), was = gfx.setGrain(g); try { drawSurfaceScene(ctx, { body, sys, t: 3, altitudeKm: 0, yaw: 0.2, pitch: 0 }); } finally { gfx.setGrain(was); } return ctx.fills; };
  const one = draw(1), two = draw(2);
  assert.ok(one.every((f) => f.every((v) => Number.isInteger(v))), 'whole pixels at 1');
  const halves = two.filter((f) => f.some((v) => !Number.isInteger(v))).length;
  assert.ok(halves > two.length / 4, `half pixels at 2 (${halves} of ${two.length})`);
  assert.ok(two.length > one.length * 1.6, 'about twice the rows and columns');
  assert.equal(gfx.GRAIN, 1, 'the grain put back');
});

test('a star\'s disc painted where the scene puts it on a scaled canvas, in its pixels', () => {
  const ctx = canvas(3);
  drawStar(ctx, 100, 60, 0.04, { color: '#ffe0b0', cls: 'G', lum: 1 }, 1);
  const p = ctx.puts.at(-1), r = Math.tan(0.04) * (160 / Math.tan(0.625));
  assert.ok(p, 'the disc put');
  // its box: round (300, 180), the canvas's pixels, the disc's radius three times as many of them
  assert.ok(Math.abs(p.x + p.w / 2 - 300) <= 2 && Math.abs(p.y + p.h / 2 - 180) <= 2, `at ${p.x}, ${p.y}`);
  assert.ok(Math.abs(p.w - 2 * r * 3) <= 3, `${p.w} wide for a radius of ${r.toFixed(1)}`);
});
