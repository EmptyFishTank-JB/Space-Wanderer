import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holoRaster, globeCoords, northUp } from '../src/flight/holo.js';

const norm = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const view = (f, u = [0, 0, 1]) => { f = norm(f); const r = norm(cross(u, f)); return { f, r, u: cross(f, r) }; };
const I = { f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1] };

test('a flat surface seen steeply is drawn the same whether it is one face or many', () => {
  // a 40 m plate in the x-y plane: one quad, and the same as 32 triangles
  const quad = [[[-20, -20, 0], [20, -20, 0], [20, 20, 0], [-20, 20, 0]]], tris = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const x0 = -20 + i * 10, y0 = -20 + j * 10, P = (a, b) => [x0 + a * 10, y0 + b * 10, 0];
    tris.push([P(0, 0), P(1, 0), P(1, 1)], [P(0, 0), P(1, 1), P(0, 1)]);
  }
  for (const deg of [60, 72, 75, 80]) for (const side of [[1, 0], [0, 1]]) {
    const a = (deg * Math.PI) / 180, v = view([side[0] * Math.sin(a), side[1] * Math.sin(a), -Math.cos(a)], side[0] ? [1, 0, 0] : [0, 1, 0]);
    const sc = holoRaster(quad, I, v, 37, 22, [120, 200, 255]).sc;
    const A = holoRaster(quad, I, v, 37, 22, [120, 200, 255], { sc }).data, B = holoRaster(tris, I, v, 37, 22, [120, 200, 255], { sc }).data;
    let diff = 0;
    for (let k = 0; k < A.length; k++) if (A[k] !== B[k]) diff++;
    assert.equal(diff, 0, `${deg}° off its normal`);
  }
});

test('near a pole the world stays north up, whichever way you are rolled', () => {
  const axis = [0, 0, 1];
  for (const offDeg of [14, 10, 5, 2]) {
    const a = (offDeg * Math.PI) / 180, dir = [Math.sin(a), 0, -Math.cos(a)]; // (looking down on its north pole)
    const perpAxis = norm([axis[0] - dir[0] * dot(axis, dir), axis[1] - dir[1] * dot(axis, dir), axis[2] - dir[2] * dot(axis, dir)]);
    for (const fb of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]]) {
      const v = northUp(dir, axis, fb);
      assert.ok(dot(v.u, perpAxis) > 0.999, `${offDeg}° off the pole, your up ${fb}: north up`);
      assert.ok(v.r.every(Number.isFinite) && Math.abs(Math.hypot(...v.r) - 1) < 1e-9);
    }
  }
});

test('a star\'s grid lies on its painted surface: the frame paintStar paints in', () => {
  // paintStar: lat = asin(dy), lon = atan2(dx, nz) + t·0.05, the same from anywhere
  const vN = northUp([0.3, 0.8, -0.5], [0, 0, 1]), t = 14, r = 10, n = 2 * r + 1;
  const b = { axis: vN.u, basis: [vN.f.map((x) => -x), vN.r, vN.u], spin: -t * 0.05 }, g = globeCoords(b, vN, r); // (the view right-handed now: the turn about the axis runs the other way)
  const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
  for (const [i, j] of [[r, r], [r + 4, r - 3], [r - 6, r + 2], [r + 1, r + 8]]) {
    const dx = (i - r) / (r + 0.5), dy = (r - j) / (r + 0.5), nz = Math.sqrt(1 - dx * dx - dy * dy), k = j * n + i;
    assert.ok(Math.abs(g.lat[k] - Math.asin(dy)) < 1e-5, 'its latitude');
    assert.ok(Math.abs(wrap(g.lon[k] - (Math.atan2(dx, nz) + t * 0.05))) < 1e-5, `its longitude at ${i},${j}`);
  }
});
