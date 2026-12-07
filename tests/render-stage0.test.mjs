// The flight renderer's three fixes ahead of the GPU work (src/flight/render.js): a world's air glow drawn out to
// where it really reaches at any render scale (its box was cut on the far side of a world off to the side of the
// view), the clouds of a world turning backward read from their own row of the texture, and the rocks, plants and
// herds close to the ground gated by the height over the ground under you, not over the sphere. The views are the
// render-hash tool's (tools/render-hash.mjs), drawn in Node.
import test from 'node:test';
import assert from 'node:assert/strict';
import { solScene, offCenter, above, highGround, overGround } from '../tools/render-hash.mjs';
import { SpaceRenderer, atmoOf, airDepth } from '../src/flight/render.js';
import { bodyTexture, TEX_W, TEX_H } from '../src/render/celestial.js';

const { scene, sky } = solScene();
const draw = (cam, s, o = {}) => { const r = new SpaceRenderer(); r.render(null, { scene, sky, cam, t: 12.5, orbits: false, ...o }, s); return r; };

test('at render scale 4 the air\'s glow round Mars, off to the side of the view, is drawn wherever it shows', () => {
  const mars = scene.byId.mars, cam = offCenter(scene, 'mars', 3.0, 40), s = 4;
  const r = draw(cam, s), A = r.R.bytes.slice(), w = r.R.w, h = r.R.h;
  // the same view without Mars: every pixel its glow should reach must differ from this one
  const all = scene.bodies;
  scene.bodies = all.filter((b) => b !== mars);
  let B, Z;
  try { const r2 = draw(cam, s); B = r2.R.bytes; Z = r2.R.depth; } finally { scene.bodies = all; }
  // the glow's weight at each pixel, as sphere() has it (a ray passing through the air outside the disc, lit side)
  const F = r.R.focal, f = cam.f, rt = cam.r, u = cam.u, ox = cam.p[0] - mars.c[0], oy = cam.p[1] - mars.c[1], oz = cam.p[2] - mars.c[2];
  const ocf = ox * f[0] + oy * f[1] + oz * f[2], ocr = ox * rt[0] + oy * rt[1] + oz * rt[2], ocu = ox * u[0] + oy * u[1] + oz * u[2];
  const rad = mars.R, dist = Math.hypot(ox, oy, oz), hgt = dist - rad, c2 = hgt * (2 * rad + hgt), oo = dist * dist;
  const atmo = atmoOf(mars), aD = airDepth(mars), L = mars.c.map((v) => -v / Math.hypot(...mars.c));
  assert.ok(atmo > 0 && aD > 0, 'Mars has air');
  let should = 0, missed = 0;
  for (let y = 0; y < h; y++) {
    const dy = -(y + 0.5 - h / 2) / F;
    for (let x = 0; x < w; x++) {
      const dx = (x + 0.5 - w / 2) / F, a = 1 + dx * dx + dy * dy, bq = ocf + ocr * dx + ocu * dy;
      if (bq * bq - a * c2 >= 0) continue; // (the disc itself)
      const tc = -bq / a, k = y * w + x;
      if (!(tc > 0) || Z[k] >= 1 / (tc * 1000)) continue;
      const hmin = Math.sqrt(Math.max(0, oo - (bq * bq) / a)) - rad;
      if (!(hmin > 0 && hmin < aD)) continue;
      const d0 = f[0] + rt[0] * dx + u[0] * dy, d1 = f[1] + rt[1] * dx + u[1] * dy, d2 = f[2] + rt[2] * dx + u[2] * dy;
      const qx = ox + d0 * tc, qy = oy + d1 * tc, qz = oz + d2 * tc, ql = Math.hypot(qx, qy, qz);
      const lit = Math.min(1, Math.max(0, (qx * L[0] + qy * L[1] + qz * L[2]) / ql + 0.3));
      if ((1 - hmin / aD) ** 2 * atmo * 0.85 * lit < 0.03) continue; // (too faint to change a pixel for sure)
      should++;
      const i = k * 4;
      if (A[i] === B[i] && A[i + 1] === B[i + 1] && A[i + 2] === B[i + 2]) missed++;
    }
  }
  assert.ok(should > 1000, `the glow is in view (${should} px)`);
  assert.equal(missed, 0, `${missed} of ${should} pixels of the glow not drawn`);
});

test('a world turning backward (Venus, spin -2.4) takes its clouds from each pixel\'s own row of the texture', () => {
  const venus = scene.byId.venus, tex = bodyTexture(venus.b, scene.texSeed);
  assert.ok(tex.clouds, 'Venus has clouds');
  // clouds alike all along a row and alternating row by row: drawn right, the picture can't depend on where along
  // the row the clouds have turned to; a turn of the world later (the same ground, the clouds 0.35 of the way round)
  // it's the same picture, unless a pixel reads the row above
  const was = tex.clouds.slice(), spin = venus.spin;
  for (let j = 0; j < TEX_H; j++) tex.clouds.fill(j % 2 ? 255 : 0, j * TEX_W, (j + 1) * TEX_W);
  try {
    const cam = above(scene, 'venus', 4000);
    venus.spin = -2.4;
    const a = draw(cam, 1).R.bytes.slice();
    venus.spin = -2.4 + 2 * Math.PI;
    const b = draw(cam, 1).R.bytes;
    let diff = 0, lit = 0;
    for (let k = 0; k < a.length; k += 4) { if (a[k] !== b[k] || a[k + 1] !== b[k + 1] || a[k + 2] !== b[k + 2]) diff++; if (a[k] + a[k + 1] + a[k + 2] > 60) lit++; }
    assert.ok(lit > 5000, 'Venus fills the view');
    assert.equal(diff, 0, `${diff} pixels read their clouds from another row`);
  } finally { tex.clouds.set(was); venus.spin = spin; }
});

test('150 m over the Moon\'s highest ground the rocks are drawn (the height over the ground, not over the sphere)', () => {
  const hi = highGround(scene, 'luna');
  assert.ok(hi.h > 1.2, `high ground (over the 0.98 km the boulders are seen from)  (${hi.h.toFixed(2)} km)`);
  const r = draw(overGround(scene, 'luna', hi.n, 0.15), 1);
  assert.ok(r.stats.detail > 20, `${r.stats.detail} things drawn close to the ground`);
  // and high up over the same ground, none
  const r2 = draw(overGround(scene, 'luna', hi.n, 6), 1);
  assert.ok(!r2.stats.detail, 'none from 6 km up');
});
