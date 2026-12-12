// The textured faction bubbles: a deterministic drifting cloud in each region, brighter toward each bubble's rim (the
// union's outer edge glows), a lit wall where factions meet, no seam inside one faction's merged bubbles.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bubbleOwners } from '../src/flight/galview.js';
import { cloudTexture, bubbleDepth, shadeBubbles, bubbleAlpha, BUBBLE_STEPS } from '../src/render/bubbletex.js';

const COLS = [[120, 200, 255], [160, 240, 160]];
function shade(groups, w, h, t = 0, anchor = null) {
  const o = bubbleOwners(groups, w, h), out = new Uint8ClampedArray(w * h * 4);
  shadeBubbles(o, bubbleDepth(groups, o), COLS, t, anchor, out);
  return { o, out, a: (x, y) => out[(y * w + x) * 4 + 3], rgb: (x, y) => [0, 1, 2].map((k) => out[(y * w + x) * 4 + k]) };
}

test('the cloud texture is deterministic, full of structure and in range', () => {
  const t = cloudTexture();
  assert.equal(t.length, 64 * 64);
  assert.equal(cloudTexture(), t, 'built once');
  let lo = 255, hi = 0; for (const v of t) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  assert.ok(hi - lo > 120, `contrast ${lo}..${hi}`);
  // tileable: the seam across the wrap is no rougher than inside
  let seam = 0, inner = 0; for (let y = 0; y < 64; y++) { seam += Math.abs(t[y * 64] - t[y * 64 + 63]); inner += Math.abs(t[y * 64 + 31] - t[y * 64 + 32]); }
  assert.ok(seam < inner * 1.8 + 64, `wrap seam ${seam} vs ${inner}`);
});

test('shading is deterministic, quantized, transparent outside, and the clouds drift with time', () => {
  const g = { a: [{ x: 60, y: 60, r: 40 }] };
  const A = shade(g, 120, 120, 3), B = shade(g, 120, 120, 3), C = shade(g, 120, 120, 9);
  assert.deepEqual(A.out, B.out);
  assert.notDeepEqual(A.out, C.out, 'the drift moves the clouds');
  assert.equal(A.a(2, 2), 0, 'nothing outside the disc');
  const step = 255 / BUBBLE_STEPS;
  for (let y = 40; y < 80; y += 7) for (let x = 40; x < 80; x += 7) { const k = A.a(x, y) / step; assert.ok(Math.abs(k - Math.round(k)) < 0.51, 'alpha on the steps'); assert.ok(A.a(x, y) > 0); }
  // the same pixel's cloud moves with the anchor too (the map's pan)
  assert.notDeepEqual(shade(g, 120, 120, 3, { x: 0, y: 0, k: 6 }).out, shade(g, 120, 120, 3, { x: 25, y: 9, k: 6 }).out);
});

test('brighter toward the rim: the shell glows, the middle stays clear', () => {
  const r = 50, S = shade({ a: [{ x: 60, y: 60, r }] }, 120, 120, 5);
  const ring = (lo, hi) => { let n = 0, s = 0; for (let y = 0; y < 120; y++) for (let x = 0; x < 120; x++) { const d = Math.hypot(x + 0.5 - 60, y + 0.5 - 60) / r; if (d >= lo && d < hi) { n++; s += S.a(x, y); } } return s / n; };
  const mid = ring(0, 0.4), shell = ring(0.7, 0.9), rim = ring(0.95, 1.0);
  assert.ok(shell > mid * 1.3, `shell ${shell} over middle ${mid}`);
  assert.ok(rim > shell * 1.3, `rim ${rim} over shell ${shell}`);
  assert.ok(bubbleAlpha(1, 0.5, 0, false) > bubbleAlpha(0.2, 0.5, 0, false) * 2, 'the falloff itself');
  assert.ok(bubbleAlpha(0.3, 0.9, 0, false) > bubbleAlpha(0.3, 0.1, 0, false), 'a cloud brightens where it is');
});

test('two bubbles of one faction merge: the join is no rim, only the union edge glows', () => {
  const S = shade({ a: [{ x: 45, y: 60, r: 35 }, { x: 80, y: 60, r: 35 }] }, 130, 120, 2);
  // along the join (x ~ 62) at mid height: a plain pixel, no brighter than its row-mates' average
  let row = 0; for (let x = 50; x < 75; x++) row += S.a(x, 60); row /= 25;
  for (let x = 58; x <= 66; x++) assert.ok(S.a(x, 60) < Math.max(row * 1.8, 0.35 * 255), `seam at x=${x}: ${S.a(x, 60)} vs ${row}`);
  assert.ok(S.a(11, 60) > row * 1.5, 'the outer edge is lit');
});

test('walls between factions are kept and lit; each side keeps its own color', () => {
  const g = { a: [{ x: 50, y: 60, r: 36 }], b: [{ x: 90, y: 60, r: 36 }] }, S = shade(g, 140, 120, 4);
  let wall = -1; for (let x = 60; x < 80; x++) if (S.o.own[60 * 140 + x] !== S.o.own[60 * 140 + x + 1]) wall = x;
  assert.ok(wall > 60);
  const nearWall = Math.max(S.a(wall, 60), S.a(wall + 1, 60)), away = (S.a(wall - 10, 60) + S.a(wall + 10, 60)) / 2;
  assert.ok(nearWall > away * 1.6, `wall ${nearWall} over ${away}`);
  const left = S.rgb(wall - 3, 60), right = S.rgb(wall + 4, 60);
  assert.ok(left[2] > left[1] && left[2] > right[2], `blue-ish left ${left}`); // meridian-like blue
  assert.ok(right[1] > right[2] + 30, `green-ish right ${right}`);
});
