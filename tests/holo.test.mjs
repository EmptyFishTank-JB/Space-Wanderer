import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holoRaster, holoGlobe, globeCoords, northUp } from '../src/flight/holo.js';

// a box as six quads, its middle at c, half-sizes h; flip: some faces wound the other way round
const box = (c, h, flip = false) => {
  const P = (x, y, z) => [c[0] + x * h[0], c[1] + y * h[1], c[2] + z * h[2]];
  const q = [
    [P(1, -1, -1), P(1, 1, -1), P(1, 1, 1), P(1, -1, 1)], [P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1)],
    [P(-1, 1, -1), P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1)], [P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1)],
    [P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)], [P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1), P(1, -1, -1)],
  ];
  return flip ? q.map((f, i) => (i % 2 ? f.slice().reverse() : f)) : q;
};
const I = { f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };
const norm = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const view = (f, u = [0, 0, 1]) => { f = norm(f); const r = norm(cross(u, f)); return { f, r, u: cross(f, r) }; };
const COL = [120, 200, 255];
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

test('a hologram shows only what faces you: a thing hidden behind another adds nothing until it is turned round', () => {
  const big = box([0, 0, 0], [10, 10, 10]), small = box([-14, 0, 0], [3, 3, 3]); // (the small one behind, seen from +x)
  const from = view([-1, 0.15, -0.1]); // (looking along -x: from in front)
  const sc = holoRaster(big, I, from, 48, 32, COL).sc;
  const alone = holoRaster(big, I, from, 48, 32, COL, { sc }).data, both = holoRaster(big.concat(small), I, from, 48, 32, COL, { sc }).data;
  assert.ok(same(alone, both), 'the box behind does not show through');
  // seen from the far side, it's in front, and shows
  const back = view([1, -0.15, -0.1]), sc2 = holoRaster(big, I, back, 48, 32, COL).sc;
  assert.ok(!same(holoRaster(big, I, back, 48, 32, COL, { sc: sc2 }).data, holoRaster(big.concat(small), I, back, 48, 32, COL, { sc: sc2 }).data), 'turned round, it does');
});

test('which way a face is wound does not matter, and nothing is drawn off the thing', () => {
  const v = view([-0.8, 0.5, -0.4]);
  const a = holoRaster(box([0, 0, 0], [12, 6, 3]), I, v, 40, 24, COL), b = holoRaster(box([0, 0, 0], [12, 6, 3], true), I, v, 40, 24, COL);
  assert.ok(same(a.data, b.data));
  // the corners of the canvas are empty; its middle shows; its outline is a bright line
  for (const [x, y] of [[0, 0], [39, 0], [0, 23], [39, 23]]) assert.equal(a.data[(y * 40 + x) * 4 + 3], 0);
  assert.ok(a.data[(12 * 40 + 20) * 4 + 3] > 0);
  let brightest = 0;
  for (let i = 3; i < a.data.length; i += 4) brightest = Math.max(brightest, a.data[i]);
  assert.ok(brightest >= 200, 'its outline drawn bright');
  assert.ok(a.data[(12 * 40 + 20) * 4 + 3] < brightest, 'its faces fainter than its lines');
});

test('a world\'s hologram is the ball facing you, north up, whichever way you\'re rolled', () => {
  const axis = norm([0.2, 0, 1]), b = { axis, basis: [norm([1, 0, -0.2]), [0, 1, 0], axis], spin: 0.7 };
  // north up: the view's up as near the axis as can be, the same for any roll of yours
  const dir = [0, 1, 0.1], v1 = northUp(dir, axis, [0, 0, 1]), v2 = northUp(dir, axis, norm([1, 0, 0.3]));
  for (const k of ['f', 'r', 'u']) v1[k].forEach((x, i) => assert.ok(Math.abs(x - v2[k][i]) < 1e-9));
  assert.ok(v1.u[0] * axis[0] + v1.u[1] * axis[1] + v1.u[2] * axis[2] > 0.99);
  // its top is its north, its bottom its south
  const r = 12, n = 2 * r + 1, g = globeCoords(b, v1, r);
  assert.ok(g.lat[0 * n + r] > 1.1 && g.lat[(n - 1) * n + r] < -1.1);
  // only the disc is drawn, all of it
  const src = new Uint8ClampedArray(n * n * 4).fill(128), d = holoGlobe(src, b, v1, r, [255, 150, 60]);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const dx = (i - r) / (r + 0.5), dy = (r - j) / (r + 0.5), a = d[(j * n + i) * 4 + 3];
    if (dx * dx + dy * dy > 1) assert.equal(a, 0); else assert.ok(a > 0);
  }
});

test('looking straight down on a pole, the view still holds together', () => {
  const v = northUp([0, 0, -1], [0, 0, 1], [0, 1, 0]);
  for (const k of ['f', 'r', 'u']) assert.ok(v[k].every(Number.isFinite) && Math.abs(Math.hypot(...v[k]) - 1) < 1e-9);
  assert.ok(Math.abs(v.f[0] * v.u[0] + v.f[1] * v.u[1] + v.f[2] * v.u[2]) < 1e-9);
});
