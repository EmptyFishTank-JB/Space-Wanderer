// The sea's shore from the drawn and felt coast (src/flight/shore.js): no more flat, foamy water half a texel off the coast. A mapped Earth: where the coast is felt (wetAt) the depth goes to nothing,
// and water far from it is deep; the card's square (a distance transform) holds the point by point distances.
import test from 'node:test';
import assert from 'node:assert/strict';
import { solScene } from '../tools/render-hash.mjs';
import { wetAt, v3 } from '../src/flight/world3d.js';
import { bedAt, shoreDistM, shoreAtM, seaMaskOf, texelOf, coastNear } from '../src/flight/sea.js';
import { shoreNearM, shoreRegion, latticeOf, distPoint, distanceTransform, SHORE, REGION } from '../src/flight/shore.js';
import { TEX_W, TEX_H } from '../src/render/celestial.js';

const { scene } = solScene(), earth = scene.byId.earth;
const at = (lat, lon) => { const [e1, e2, ax] = earth.basis; const c = Math.cos(lat); return v3.norm(v3.add(v3.add(v3.mul(e1, c * Math.cos(lon)), v3.mul(e2, c * Math.sin(lon))), v3.mul(ax, Math.sin(lat)))); };
const D = Math.PI / 180;

/** A felt coast point: a wet point with dry ground within 30 m along some way, found by walking the map's coast. */
function coastPoints(n) {
  const out = [], M = seaMaskOf(earth);
  for (let j = 20; j < TEX_H - 20 && out.length < n; j += 3) for (let i = 0; i < TEX_W && out.length < n; i += 5) {
    if (!M[j * TEX_W + i] || M[j * TEX_W + i + 1]) continue;
    const lat = (j / (TEX_H - 1) - 0.5) * Math.PI;
    let lo = ((i + 0.2) / TEX_W) * Math.PI * 2, hi = ((i + 1.7) / TEX_W) * Math.PI * 2;
    if (!wetAt(earth, at(lat, lo)) || wetAt(earth, at(lat, hi))) continue;
    for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (wetAt(earth, at(lat, m))) lo = m; else hi = m; }
    out.push({ lat, lon: lo });
  }
  return out;
}

test('at the felt coast the water is shallow, and no point of open water far from it reads as a shore', () => {
  const pts = coastPoints(12);
  assert.ok(pts.length >= 8, `${pts.length} coast points`);
  for (const p of pts) {
    const n = at(p.lat, p.lon - 2 / (earth.R * 1000) / Math.cos(p.lat));
    assert.ok(-bedAt(earth, n) < 2, `on the contour: ${-bedAt(earth, n)} m deep`);
    assert.ok(shoreNearM(earth, n) < SHORE.cell);
  }
  // open water 3 km off the contour: deep, whatever the map's texels say (the old bands lay here)
  let checked = 0;
  for (const p of pts) {
    const n = at(p.lat, p.lon - 3000 / (earth.R * 1000) / Math.cos(p.lat));
    if (!wetAt(earth, n) || shoreNearM(earth, n) < SHORE.reach) continue;
    checked++;
    assert.ok(-bedAt(earth, n) >= 0.1 * Math.cbrt(SHORE.reach ** 2) - 1e-6, `3 km out: ${-bedAt(earth, n)} m`);
  }
  assert.ok(checked >= 4, `${checked}`);
});

test('the depth grows away from the coast without a step', () => {
  const p = coastPoints(3)[2];
  let prev = 0, worst = 0;
  for (let m = 0; m < 4000; m += 32) {
    const n = at(p.lat, p.lon - m / (earth.R * 1000) / Math.cos(p.lat));
    if (!wetAt(earth, n)) break;
    const d = -bedAt(earth, n);
    worst = Math.max(worst, d - prev);
    prev = d;
  }
  assert.ok(worst < 6, `the biggest step: ${worst} m a 32 m walk`);
});

test('the card\'s square holds the point by point distances (a distance transform against the search)', () => {
  const p = coastPoints(4)[3], nB = at(p.lat, p.lon), R = shoreRegion(earth, nB);
  assert.equal(R.n, REGION.n);
  let n = 0, worst = 0;
  for (let y = 8; y < R.n - 8; y += 23) for (let x = 8; x < R.n - 8; x += 19) {
    const d = distPoint(earth, R.F, R.i0 + x, R.j0 + y);
    worst = Math.max(worst, Math.abs(d - R.dist[y * R.n + x])); n++;
  }
  assert.ok(n > 50);
  assert.ok(worst < SHORE.cell, `worst ${worst} m`);
});

test('distanceTransform: exact squared distances', () => {
  const W = 30, H = 20, dry = new Uint8Array(W * H);
  dry[5 * W + 3] = 1; dry[17 * W + 25] = 1;
  const d = distanceTransform(dry, W, H, 2, 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const want = Math.min((2 * (x - 3)) ** 2 + (3 * (y - 5)) ** 2, (2 * (x - 25)) ** 2 + (3 * (y - 17)) ** 2);
    assert.ok(Math.abs(d[y * W + x] - want) < 1e-9);
  }
});

test('far from every coast the map\'s own distance is untouched, at no cost', () => {
  const n = at(0, -140 * D); // (the mid Pacific)
  assert.equal(coastNear(earth, n), false);
  assert.equal(shoreAtM(earth, n), shoreDistM(earth, n));
});
