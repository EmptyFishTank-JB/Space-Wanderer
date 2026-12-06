// The graphics settings' effects (src/render/post.js), each on a small Raster: fog leaves the sky alone and thickens
// with distance, depth of field leaves what's in focus alone, bloom touches only what's near something bright, ambient
// occlusion darkens a crease but never a flat wall, FXAA and sharpening leave flat areas alone, light shafts need light.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Raster, pack } from '../src/walk/raster.js';
import { fogPass, dofPass, bloomPass, aoPass, fxaaPass, sharpenPass, shaftsPass, averageColor } from '../src/render/post.js';

const W = 48, H = 27;
/** A raster painted: color(x, y) → [r, g, b]; depth: the distance (m, 0 for the sky), or depth(x, y) → it. */
function paint(color, depth = 0, w = W, h = H) {
  const R = new Raster(w, h, 40);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const d = typeof depth === 'function' ? depth(x, y) : depth; R.color[y * w + x] = pack(color(x, y)); R.depth[y * w + x] = d > 0 ? 1 / d : 0; }
  return R;
}
const px = (R, x, y) => Array.from(R.bytes.subarray((y * R.w + x) * 4, (y * R.w + x) * 4 + 4));
const lum = (p) => p[0] * 0.3 + p[1] * 0.59 + p[2] * 0.11;

test('fog: the sky untouched, nothing nearer than its start touched, the rest toward its color, more the farther', () => {
  // the left third sky (stars on black), the rest a wall going away from 2 m to 400 m across the picture
  const R = paint((x, y) => (x < 16 ? [(x * 37 + y * 11) % 255, 40, 90] : [200, 60, 40]), (x) => (x < 16 ? 0 : 2 + (x - 16) * 12.5));
  const before = R.bytes.slice();
  fogPass(R.bytes, R.depth, R.w, R.h, { color: [120, 140, 160], near: 10, far: 300, max: 0.8, power: 1 });
  for (let y = 0; y < H; y++) for (let x = 0; x < 16; x++) assert.deepEqual(px(R, x, y), Array.from(before.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)), 'sky untouched');
  assert.deepEqual(px(R, 16, 5).slice(0, 3), [200, 60, 40], 'at 2 m, nearer than the fog starts: untouched');
  let last = 0;
  for (let x = 17; x < W; x++) { const d = Math.abs(px(R, x, 5)[0] - 200); assert.ok(d >= last, `farther, foggier (x ${x})`); last = d; }
  assert.ok(Math.abs(px(R, W - 1, 5)[0] - (200 + (120 - 200) * 0.8)) <= 1, 'past its end: all of max');
  // pixels it's told to keep stay as they were
  const K = paint(() => [200, 60, 40], (x) => 100 + x * 5), keep = new Uint8Array(W * H).fill(1);
  const kb = K.bytes.slice();
  fogPass(K.bytes, K.depth, K.w, K.h, { color: [0, 0, 0], near: 0, far: 50, max: 1, keep });
  assert.deepEqual(K.bytes, kb);
});

test('depth of field: what is in focus is left exactly as it was; far off, and the sky, blurred', () => {
  // a checkerboard (detail to blur): the middle band at the focus (20 m), the top far behind (500 m), the bottom row the sky
  const R = paint((x, y) => [((x + y) & 1) ? 255 : 0, ((x + y) & 1) ? 255 : 0, 0], 0);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) R.depth[y * W + x] = y >= 9 && y < 18 ? 1 / 20 : y < 9 ? 1 / 500 : y === H - 1 ? 0 : 1 / 30;
  const before = R.bytes.slice();
  dofPass(R.bytes, R.depth, R.w, R.h, { focus: 20, max: 0.85 });
  for (let y = 9; y < 18; y++) for (let x = 0; x < W; x++) assert.deepEqual(px(R, x, y), Array.from(before.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)), 'in focus');
  for (let x = 0; x < W; x++) assert.deepEqual(px(R, x, 20), Array.from(before.subarray((20 * W + x) * 4, (20 * W + x) * 4 + 4)), 'half again as far (30 m) is still sharp');
  const spread = (y) => { let mn = 255, mx = 0; for (let x = 4; x < W - 4; x++) { const v = px(R, x, y)[0]; mn = Math.min(mn, v); mx = Math.max(mx, v); } return mx - mn; };
  assert.ok(spread(3) < 120, 'far behind: the checks blurred together');
  assert.ok(spread(H - 1) < 160, 'the sky, at infinity: blurred');
  assert.equal(spread(12), 255, 'in focus: the checks still black and white');
});

test('bloom: only what is near a bright pixel gets brighter; a dark frame is left alone', () => {
  const R = paint((x, y) => (x === 10 && y === 10 ? [255, 255, 255] : [20, 30, 40]), 5);
  const before = R.bytes.slice();
  bloomPass(R.bytes, R.w, R.h, { k: 0.9, threshold: 180, passes: 2 });
  assert.ok(lum(px(R, 11, 10)) > lum([20, 30, 40]) + 2, 'beside the light: brighter');
  assert.ok(lum(px(R, 12, 12)) > lum([20, 30, 40]), 'a little way off: brighter');
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (Math.abs(x - 10) <= 20 && Math.abs(y - 10) <= 20) continue;
    assert.deepEqual(px(R, x, y), Array.from(before.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)), `far from the light (${x},${y}): untouched`);
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) assert.ok(lum(px(R, x, y)) >= lum(Array.from(before.subarray((y * W + x) * 4, (y * W + x) * 4 + 3))) - 0.01, 'never darker');
  const D = paint(() => [150, 150, 150], 5), db = D.bytes.slice();
  assert.equal(bloomPass(D.bytes, D.w, D.h, { threshold: 180 }), 0);
  assert.deepEqual(D.bytes, db, 'nothing bright: nothing changed');
});

test('ambient occlusion: a flat wall at a slant is never darkened; the crease where two walls meet is', () => {
  // a wall seen at a slant: 1/z linear across the screen (as a plane's is)
  const F = paint(() => [180, 180, 180], 1), focal = 40;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) F.depth[y * W + x] = 0.1 + x * 0.004 + y * 0.002;
  const fb = F.bytes.slice();
  aoPass(F.bytes, F.depth, F.w, F.h, { focal, radius: 0.35 });
  assert.deepEqual(F.bytes, fb, 'a plane, however it slants: untouched');
  // an inside corner: two walls meeting at the middle column, the crease the farthest point (as from inside a room)
  const C = paint(() => [180, 180, 180], 1);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) C.depth[y * W + x] = 1 / (6 - Math.abs(x - 24) * 0.15);
  aoPass(C.bytes, C.depth, C.w, C.h, { focal, radius: 0.35, k: 0.6 });
  assert.ok(px(C, 24, 13)[0] < 170, 'in the crease: darker');
  assert.ok(px(C, 24, 13)[0] < px(C, 4, 13)[0], 'darker in the crease than out along the wall');
  // the sky (depth 0) never
  const S = paint((x) => [90, 90, 90], 0), sb = S.bytes.slice();
  aoPass(S.bytes, S.depth, S.w, S.h, { focal });
  assert.deepEqual(S.bytes, sb);
});

test('FXAA: a flat picture is left alone; a hard staircase edge gets steps between; alpha kept', () => {
  const flat = paint(() => [90, 120, 60], 5), fl = flat.bytes.slice();
  fxaaPass(flat.bytes, flat.w, flat.h);
  assert.deepEqual(flat.bytes, fl);
  // a shallow dark-on-light edge, one pixel down every 6 across: the stairs
  const R = paint((x, y) => (y > 8 + Math.floor(x / 6) ? [20, 20, 20] : [230, 230, 230]), 5);
  const changed = fxaaPass(R.bytes, R.w, R.h);
  assert.ok(changed > 0);
  let between = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = px(R, x, y); if (v[0] > 30 && v[0] < 220) between++; assert.equal(v[3], 255); }
  assert.ok(between >= 10, `the stairs blended (${between} pixels between)`);
});

test('sharpening: a flat picture is left alone; a soft edge gets steeper', () => {
  const flat = paint(() => [100, 100, 100], 5), fl = flat.bytes.slice();
  sharpenPass(flat.bytes, flat.w, flat.h, { k: 0.6 });
  assert.deepEqual(flat.bytes, fl);
  const R = paint((x) => { const v = 60 + Math.max(0, Math.min(1, (x - 20) / 8)) * 120; return [v, v, v]; }, 5);
  const before = px(R, 22, 10)[1], after0 = px(R, 26, 10)[1];
  sharpenPass(R.bytes, R.w, R.h, { k: 0.6 });
  // near the foot of the ramp, pulled down; near its top, pushed up
  assert.ok(px(R, 20, 10)[1] <= 60 && px(R, 28, 10)[1] >= 180);
  assert.ok(px(R, 22, 10)[1] <= before + 1 && px(R, 26, 10)[1] >= after0 - 1);
});

test('light shafts: rays out from a bright sky past what stands in front; no light, nothing added', () => {
  // the star's glow at the middle of the sky, a pillar in front of it
  const R = paint((x, y) => { const d = Math.hypot(x - 24, y - 13); return x >= 26 && x < 29 ? [10, 10, 10] : [Math.max(0, 255 - d * 14), Math.max(0, 240 - d * 14), Math.max(0, 200 - d * 14)]; }, 0);
  for (let y = 0; y < H; y++) for (let x = 26; x < 29; x++) R.depth[y * W + x] = 1 / 50;
  const pillar = px(R, 27, 13)[0], away = px(R, 46, 2)[0];
  shaftsPass(R.bytes, R.depth, R.w, R.h, { x: 24, y: 13, iz: 0, color: [255, 240, 200], k: 0.5 });
  assert.ok(px(R, 27, 13)[0] > pillar, 'light streams past the pillar');
  assert.ok(px(R, 46, 2)[0] >= away);
  // everything solid in front of the star: no light gathered, nothing changed
  const S = paint(() => [200, 200, 200], 30), sb = S.bytes.slice();
  assert.equal(shaftsPass(S.bytes, S.depth, S.w, S.h, { x: 24, y: 13, iz: 0, color: [255, 255, 255], k: 0.5 }), 0);
  assert.deepEqual(S.bytes, sb);
});

test('the frame\'s average color is of its solid pixels only', () => {
  const R = paint((x) => (x < 24 ? [255, 0, 0] : [0, 0, 255]), 0);
  for (let y = 0; y < H; y++) for (let x = 24; x < W; x++) R.depth[y * W + x] = 0.1;
  const c = averageColor(R.bytes, R.depth, R.w, R.h);
  assert.ok(c[2] > 250 && c[0] < 5);
  assert.equal(averageColor(R.bytes, new Float32Array(W * H), R.w, R.h), null);
});
