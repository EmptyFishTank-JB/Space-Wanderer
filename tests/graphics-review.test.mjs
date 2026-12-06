// The graphics settings after review: the chase camera's depth of field keeps a wide band in focus and leaves the
// sky and the worlds sharp; ULTRA draws at 2x with SSAA, not 3x; and the flight renderer's methods the settings hook
// into are there, so a rename can't turn SHADOWS, GROUND DETAIL or the haze into silent no-ops.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Raster, pack } from '../src/walk/raster.js';
import { dofPass } from '../src/render/post.js';
import { PRESETS } from '../src/render/graphics.js';
import { SpaceRenderer } from '../src/flight/render.js';
import { GraphicsRenderer } from '../src/flight/render-post.js';

const W = 48, H = 27;
const px = (R, x, y) => Array.from(R.bytes.subarray((y * R.w + x) * 4, (y * R.w + x) * 4 + 4));
const GAME = { focus: 20, near: 30, full: 300, log: true, max: 0.4, sky: false };

test("the chase camera's depth of field: sharp to 30 times the focus, the sky and the kept pixels never blurred, never more than 0.4", () => {
  // a checkerboard: rows by distance (20 m, 500 m, 30 km), the bottom row the sky, the right half kept (a world)
  const R = new Raster(W, H, 40), keep = new Uint8Array(W * H);
  const dist = (y) => (y === H - 1 ? 0 : y < 9 ? 500 : y < 18 ? 20 : 30000);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x, d = dist(y); R.color[k] = pack(((x + y) & 1) ? [255, 255, 255] : [0, 0, 0]); R.depth[k] = d > 0 ? 1 / d : 0; keep[k] = x >= W / 2 && y >= 18 ? 1 : 0; }
  // (the raster's bytes from its colors, as a frame would have them)
  for (let k = 0; k < W * H; k++) { const c = R.color[k]; R.bytes[k * 4] = c & 255; R.bytes[k * 4 + 1] = (c >> 8) & 255; R.bytes[k * 4 + 2] = (c >> 16) & 255; R.bytes[k * 4 + 3] = 255; }
  const before = R.bytes.slice(), was = (x, y) => Array.from(before.subarray((y * W + x) * 4, (y * W + x) * 4 + 4));
  dofPass(R.bytes, R.depth, R.w, R.h, { ...GAME, keep });
  for (let x = 0; x < W; x++) {
    assert.deepEqual(px(R, x, 3), was(x, 3), '25 times the focus: sharp');
    assert.deepEqual(px(R, x, 12), was(x, 12), 'at the focus: sharp');
    assert.deepEqual(px(R, x, H - 1), was(x, H - 1), 'the sky: sharp');
  }
  for (let x = W / 2; x < W; x++) assert.deepEqual(px(R, x, 20), was(x, 20), 'a kept pixel (a world): sharp');
  // far past the band, not kept: softened, but only ever partway (the checks still well apart)
  let mn = 255, mx = 0;
  for (let x = 4; x < W / 2 - 4; x++) { const v = px(R, x, 21)[0]; mn = Math.min(mn, v); mx = Math.max(mx, v); }
  assert.ok(mx - mn < 255 && mx - mn > 255 * 0.5, `far off softened partway: spread ${mx - mn}`);
});

test('ULTRA draws at 2x with SSAA; no preset goes past 2x', () => {
  assert.equal(PRESETS.ULTRA.renderScale, 2);
  assert.equal(PRESETS.ULTRA.aa, 'ssaa');
  for (const p of Object.values(PRESETS)) assert.ok(p.renderScale <= 2);
});

test('the flight renderer has the methods the graphics settings hook into, with the arguments they read', () => {
  for (const m of ['shadows', 'detail', 'lensFor', 'skyFill', 'compose', 'use']) assert.equal(typeof SpaceRenderer.prototype[m], 'function', m);
  assert.ok(SpaceRenderer.prototype.detail.length >= 5, "detail's options are its fifth argument");
  assert.ok(Object.getPrototypeOf(GraphicsRenderer.prototype) === SpaceRenderer.prototype);
});
