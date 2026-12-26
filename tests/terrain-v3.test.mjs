// Terrain version 3, stage 1 (docs/terrain/landforms-plan.md section 6): ridged ranges and fault scarps, the drama of each world, the band limit, felt = the finest drawn triangles, settlements'
// graded ground, and the Beetle off a cliff. The card's own shader is checked by tools/terrain-gpu-check.mjs (it needs a browser).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3, relief, wetAt, terrainOf } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { mavisAt } from '../src/space/authored.js';
import { MW1_SEED } from '../src/space/world.js';
import { heightSmooth3, felt3, finestSpacingM, roomOf } from '../src/flight/terrain3.js';
import { geologyOf, dramaOf, ceilingKm, seedOf, EARTH } from '../src/flight/geology.js';
import { pcg4d, seed128 } from '../src/flight/seed.js';
import { BLEND } from '../src/flight/terrain.js';
import { gnoise, landforms } from '../src/flight/landforms.js';
import { terrainParams, capFresh, patchKey, selectPatches, maxLevel, edgeM, N } from '../src/flight/gpu-terrain.js';
import { terrainAtRef3 } from '../src/flight/gpu-terrain-ref.js';
import { faceDir, dirToFace } from '../src/flight/cubesphere.js';
import { parityDirs } from '../tools/terrain-parity-dirs.mjs';
import { findRanges } from '../tools/mountain-shots-lib.mjs';
import * as V from '../src/flight/terrain-version.js';
import { makeCraft, placeOnGround, flyStep, groundUnderLegs } from '../src/flight/craft.js';
import { packSession, unpackSession } from '../src/flight/savegame.js';

const sol = getSystem(MW1_SEED, 'real:sol', data.space), S1 = systemScene(MW1_SEED, 'real:sol', data.space, sol.startMt), S2 = systemScene(MW1_SEED, mavisAt(MW1_SEED, data.space).systemId, data.space, 0);
const worlds = { earth: S1.byId.earth, mars: S1.byId.mars, luna: S1.byId.luna, tamsin: S2.byId.pw, dry: S2.byId.p0, icy: S2.byId.p4m1 };
for (const b of Object.values(worlds)) b.terrainVersion = 3;
const rand = (seed) => { let s = seed; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
const randDir = (r) => { const z = r() * 2 - 1, a = r() * 6.2831853, q = Math.sqrt(1 - z * z); return [q * Math.cos(a), q * Math.sin(a), z]; };
const km = (b, a, c) => Math.acos(Math.min(1, v3.dot(a, c))) * b.R;
const tangents = (n) => { const t1 = v3.norm(v3.cross(n, Math.abs(n[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])); return [t1, v3.cross(n, t1)]; };
const off = (b, n, t, m) => v3.norm([n[0] + (t[0] * m) / 1000 / b.R, n[1] + (t[1] * m) / 1000 / b.R, n[2] + (t[2] * m) / 1000 / b.R]);

test('version 3 is asked for with the unified surface only, and a saved craft keeps it', () => {
  assert.equal(V.defaultVersion('?terrain=unified&terrainv=3'), 3);
  assert.equal(V.defaultVersion('?terrainv=3'), 1);
  assert.equal(V.defaultVersion('?terrain=unified'), 2);
  assert.equal(V.defaultVersion(''), 1);
  V.setDefaultVersion(3);
  try {
    const s = fresh('v3save'), sc = systemScene(s.space.galaxySeed, s.space.systemId, data.space, 0), b = sc.bodies.find((x) => x.relief > 0 && x.b && x.b.type === 'rocky');
    assert.equal(b.terrainVersion, 3);
    const ship = makeCraft('ship', [0, 0, 0]);
    placeOnGround(sc, ship, b.id, v3.norm([1, 2, 0.5]), [0, 0, 1]);
    const session = { scene: sc, ship, systemId: s.space.systemId };
    assert.deepEqual(V.packPins(session), { pins: { [`${s.space.systemId}:${b.id}`]: 3 } });
    V.setDefaultVersion(2);
    b.terrainVersion = 2;
    V.applyPins(session, { pins: { [`${s.space.systemId}:${b.id}`]: 3 } });
    assert.equal(b.terrainVersion, 3, 'the craft stands on the ground it was saved on');
    V.applyPins(session, { pins: {} });
    assert.equal(b.terrainVersion, 1);
  } finally { V.setDefaultVersion(null); }
});

test('drama: Earth exactly 1, Sol\'s other worlds 1.3 to 1.6, generated worlds 1.6 to 2.2; the ceiling follows gravity', () => {
  assert.equal(dramaOf(worlds.earth), 1);
  for (const b of S1.bodies.filter((x) => x.relief > 0 && x.id !== 'earth')) assert.ok(dramaOf(b) >= 1.3 && dramaOf(b) <= 1.6, `${b.id} ${dramaOf(b)}`);
  const gen = [...S2.bodies.filter((x) => x.relief > 0)];
  for (const b of gen) assert.ok(dramaOf(b) >= 1.6 && dramaOf(b) <= 2.2, `${b.id} ${dramaOf(b)}`);
  assert.ok(new Set(gen.map((b) => dramaOf(b).toFixed(3))).size > 1, 'varied by the seed');
  assert.ok(ceilingKm(worlds.mars) > 2 * ceilingKm(worlds.earth) && ceilingKm(worlds.earth) <= 9.01);
  assert.ok(geologyOf(worlds.tamsin).rangeM > geologyOf(worlds.earth).rangeM);
});

test('the card\'s twin agrees with the ground at the vertex spacings of the finest and coarse patches, and each height\'s parent is the parent grid\'s own', () => {
  for (const [name, body] of Object.entries(worlds)) {
    relief(body, [1, 0, 0]); // (the drainage made)
    const P = terrainParams(body), dirs = parityDirs(body, 12), fine = finestSpacingM(body);
    assert.ok(P.v3 && P.geo);
    let worst = 0, worstPar = 0;
    for (const sM of [fine, fine * 32, fine * 1024, fine * 2 ** 16]) for (const d of dirs) {
      const a = heightSmooth3(body, d, sM), ref = terrainAtRef3(P, d, sM), up = heightSmooth3(body, d, sM * 2)[0];
      worst = Math.max(worst, Math.abs(a[0] - ref.hKm), Math.abs(a[1] - ref.parKm));
      worstPar = Math.max(worstPar, Math.abs(a[1] - up));
    }
    assert.ok(worst < 1e-9, `${name}: twin ${worst} km`);
    assert.ok(worstPar < 1e-9, `${name}: the parent's height ${worstPar} km`);
  }
});

/** The drawn mesh, independently: the finest patch holding d, its vertex directions and the card twin's heights there, and the ray from the world's middle against the triangle. */
function meshKm(body, P, d) {
  const Rm = body.R * 1000, L = maxLevel(Rm), K = 2 ** L * N, sM = edgeM(Rm, L) / N, { f, u, v } = dirToFace(d);
  const i = Math.floor(((u + 1) / 2) * K), j = Math.floor(((v + 1) / 2) * K);
  const vert = (x, y) => { const q = faceDir(f, -1 + (2 * x) / K, -1 + (2 * y) / K); return v3.mul(q, body.R + terrainAtRef3(P, q, sM).hKm); };
  for (const tri of [[vert(i, j), vert(i + 1, j), vert(i + 1, j + 1)], [vert(i, j), vert(i + 1, j + 1), vert(i, j + 1)]]) {
    const a = v3.sub(tri[1], tri[0]), b = v3.sub(tri[2], tri[0]), n = v3.cross(a, b), t = v3.dot(tri[0], n) / v3.dot(d, n), p = v3.sub(v3.mul(d, t), tri[0]);
    const aa = v3.dot(a, a), ab = v3.dot(a, b), bb = v3.dot(b, b), pa = v3.dot(p, a), pb = v3.dot(p, b), det = aa * bb - ab * ab, s = (bb * pa - ab * pb) / det, w = (aa * pb - ab * pa) / det;
    if (s >= -1e-4 && w >= -1e-4 && s + w <= 1 + 1e-4) return t - body.R;
  }
  throw new Error('no triangle under the direction');
}
/** A spot on a world whose slope is near deg (over 6 m), found by trying. */
function slopeSpot(body, deg, seed) {
  const r = rand(seed);
  for (let k = 0; k < 30000; k++) {
    const n = randDir(r);
    if (wetAt(body, n)) continue;
    const [t1, t2] = tangents(n), h = heightSmooth3(body, n, 2)[0], a = heightSmooth3(body, off(body, n, t1, 6), 2)[0], b = heightSmooth3(body, off(body, n, t2, 6), 2)[0];
    if (Math.abs(Math.atan(Math.hypot(a - h, b - h) * 1000 / 6) * 180 / Math.PI - deg) < 2) return n;
  }
  throw new Error('no such spot');
}

test('a landed ship\'s feet and the Beetle\'s wheels on a 35 degree slope are within 5 cm of the drawn mesh', () => {
  for (const name of ['mars', 'tamsin']) {
    const body = worlds[name], n = slopeSpot(body, 35, 4), P = terrainParams(body), sc = name === 'mars' ? S1 : S2;
    body.noRocks = true;
    const ship = makeCraft('ship', [0, 0, 0]);
    placeOnGround(sc, ship, body.id, n, tangents(n)[0]);
    const g = groundUnderLegs(body, ship, (d) => relief(body, d));
    for (const foot of g.feet) { const d = v3.norm(foot), gap = (v3.len(foot) - body.R - meshKm(body, P, d)) * 1000; assert.ok(Math.abs(gap) < 0.05, `${name} ship foot ${gap} m`); }
    const rover = makeCraft('rover', [0, 0, 0]);
    placeOnGround(sc, rover, body.id, n, tangents(n)[0]);
    flyStep(sc, rover, { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0, brake: true }, 0.02);
    const under = v3.norm(rover.p), gapC = (relief(body, under) - meshKm(body, P, under)) * 1000;
    assert.ok(Math.abs(gapC) < 0.05, `${name} rover ${gapC} m`);
    for (const [x, y] of [[2.6, 1.4], [2.6, -1.4], [-2.6, 1.4], [-2.6, -1.4]]) {
      const d = off(body, off(body, under, tangents(under)[0], x), tangents(under)[1], y), gap = (relief(body, d) - meshKm(body, P, d)) * 1000;
      assert.ok(Math.abs(gap) < 0.05, `${name} wheel ${gap} m`);
    }
    delete body.noRocks;
  }
});

test('Tamsin and Mars have a range rising 3 km within 10 km, a tenth of its ground 30 degrees or steeper', () => {
  for (const name of ['tamsin', 'mars']) {
    const body = worlds[name], h = (n) => heightSmooth3(body, n, 40)[0];
    const b0 = body.b; body.b = { ...b0, landforms: { ...(b0.landforms || {}), craters: 0, volcanism: 0, maria: 0 } }; delete body._imp; // (stage 4's craters and volcanoes set aside here: the steepest relief is theirs now, and they have their own tests)
    const found = findRanges(h, (n) => !!wetAt(body, n), body.R, { samples: 2500, count: 4, pole: body.basis[2], ringKm: 10, minSepKm: 150, maxLat: 0.9 });
    let best = null;
    for (const r of found) {
      const [t1, t2] = tangents(r.n), slopes = [];
      let lo = 1e9, hi = -1e9;
      for (let i = -25; i <= 25; i++) for (let j = -25; j <= 25; j++) {
        if (i * i + j * j > 625) continue;
        const d = off(body, off(body, r.n, t1, i * 200), t2, j * 200), z = h(d);
        lo = Math.min(lo, z); hi = Math.max(hi, z);
        if ((i + 2 * j) % 3 === 0) slopes.push((Math.atan(Math.hypot(h(off(body, d, t1, 10)) - z, h(off(body, d, t2, 10)) - z) * 100) * 180) / Math.PI);
      }
      slopes.sort((a, b) => a - b);
      const m = { rise: (hi - lo) * 1000, p90: slopes[Math.floor(slopes.length * 0.9)] };
      if (m.rise >= 3000 && m.p90 >= 30) { best = m; break; }
    }
    body.b = b0; delete body._imp; delete body._v3; // (stage 4's back, as the other tests have it)
    assert.ok(best, `${name}: no such range among ${found.length}`);
  }
});

test('Earth at drama 1 stays mostly gentle, with mountains in belts', () => {
  const body = worlds.earth, r = rand(8), slopes = [];
  while (slopes.length < 250) {
    const n = randDir(r);
    if (wetAt(body, n)) continue;
    const [t1, t2] = tangents(n), h = heightSmooth3(body, n, 2)[0];
    slopes.push((Math.atan(Math.hypot(heightSmooth3(body, off(body, n, t1, 10), 2)[0] - h, heightSmooth3(body, off(body, n, t2, 10), 2)[0] - h) * 100) * 180) / Math.PI);
  }
  slopes.sort((a, b) => a - b);
  assert.ok(slopes[125] < 5 && slopes[225] < 25 && slopes[225] > 5, `median ${slopes[125]}, p90 ${slopes[225]}`);
});

test('no seams: the ground is continuous across cube faces, edges, corners and along long walks', () => {
  for (const [name, body] of [['mars', worlds.mars], ['tamsin', worlds.tamsin]]) {
    const r = rand(12);
    let worst = 0;
    for (let k = 0; k < 120; k++) { // (across a face's edge, a meter apart)
      const f = Math.floor(r() * 6), t = r() * 2 - 1, a = faceDir(f, 1 - 1e-7, t), b = faceDir(f, 1 + 1e-7, t);
      if (wetAt(body, a) || wetAt(body, b)) continue;
      worst = Math.max(worst, Math.abs(relief(body, a) - relief(body, b)) * 1000 / Math.max(1, km(body, a, b) * 1000));
    }
    for (let k = 0; k < 12; k++) { // (walks of 1.2 km in 1 m steps: every lattice cell of the noise and its band is crossed)
      let n = randDir(r);
      if (wetAt(body, n)) continue;
      const [t1] = tangents(n);
      let h = heightSmooth3(body, n)[0];
      for (let s = 1; s <= 1200; s++) { const q = off(body, n, t1, s), z = heightSmooth3(body, q)[0]; worst = Math.max(worst, Math.abs(z - h) * 1000); h = z; }
    }
    assert.ok(worst < 8, `${name}: ${worst} m in a 1 m step`); // (the sharpest scarps are about 80 degrees: under 6 m)
  }
});

test('band limit: dropping octaves leaves their mean, and the landforms are read on the meters\' lattice', () => {
  const G = geologyOf(worlds.tamsin), r = rand(2);
  let fine = 0, coarse = 0, n = 4000;
  for (let i = 0; i < n; i++) {
    const p = [r() * 6e6, r() * 6e6, r() * 6e6], a = landforms(G, ...p, 1.2, 0.5, 0.5, 1, 1), b = landforms(G, ...p, 400, 0.5, 0.5, 1, 1);
    fine += a[0]; coarse += b[0];
  }
  assert.ok(Math.abs(fine - coarse) / n < 25, `means ${fine / n} and ${coarse / n} m`);
  assert.ok(roomOf(0.1) === 1 && roomOf(0.9) < 0.5);
  assert.ok(Math.abs(gnoise(5e6 + 0.001, -3e6, 7, 3, 4) - gnoise(5e6, -3e6, 7, 3, 4)) < 1e-3, 'continuous at millimeters, far from the origin');
});

test('settlements sit on graded ground: flat under them, nothing dramatic right round them; versions 1 and 2 are as they were', () => {
  const body = worlds.tamsin, base = S2.bases.find((b) => b.bodyId === body.id && b.city) || S2.bases.find((b) => b.bodyId === body.id);
  assert.ok(base);
  const [t1, t2] = tangents(base.nb), level = heightSmooth3(body, base.nb)[0];
  for (let k = 0; k < 24; k++) { const a = (k / 24) * 6.283, d = off(body, base.nb, v3.add(v3.mul(t1, Math.cos(a)), v3.mul(t2, Math.sin(a))), 400); assert.ok(Math.abs(relief(body, d) - level) * 1000 < 0.5, 'flat under the port'); }
  let steep = 0;
  for (let k = 0; k < 400; k++) {
    const a = k * 2.4, rm = 1000 + (k % 40) * 100, dir = v3.add(v3.mul(t1, Math.cos(a)), v3.mul(t2, Math.sin(a))), p = off(body, base.nb, dir, rm);
    if (wetAt(body, p)) continue;
    steep = Math.max(steep, Math.atan(Math.abs(heightSmooth3(body, off(body, p, dir, 20), 4)[0] - heightSmooth3(body, p, 4)[0]) * 1000 / 20) * 180 / Math.PI);
  }
  assert.ok(steep < 30, `${steep} degrees near a settlement`);
  assert.ok(Math.abs(base.h - level) < 1e-6, 'the port stands at version 3\'s height');
  const h3 = base.h;
  body.terrainVersion = 1;
  const h1 = base.h;
  assert.ok(Math.abs(relief(body, base.nb) - h1) < 1e-9);
  body.terrainVersion = 3;
  assert.notEqual(h1, h3);
});

test('no step along the cube corners\' diagonals: every face that reaches a direction is blended', () => {
  for (const [name, body] of [['tamsin', worlds.tamsin], ['dry plates', worlds.dry], ['icy plates', worlds.icy]]) {
    const r = rand(21);
    let worst = 0, old = 0;
    for (let k = 0; k < 6000; k++) { // (across the diagonal where the two lesser axes are equal, and across the edges, near a corner: 0.6 m apart)
      const sx = r() < 0.5 ? -1 : 1, sy = r() < 0.5 ? -1 : 1, sz = r() < 0.5 ? -1 : 1, t = 1 - r() * 0.12, big = k % 3, e = (0.3 / 1000 / body.R) * (k % 2 ? 1 : -1);
      const at = (d) => { const v = [t * sx, t * sy, t * sz]; v[big] = [sx, sy, sz][big]; const o1 = (big + 1) % 3; v[o1] += d; return v3.norm(v); };
      const a = at(e), b = at(-e);
      worst = Math.max(worst, Math.abs(heightSmooth3(body, a)[0] - heightSmooth3(body, b)[0]) * 1000);
      body.terrainVersion = 2; old = Math.max(old, Math.abs(relief(body, a) - relief(body, b)) * 1000); body.terrainVersion = 3;
    }
    assert.ok(worst < 4, `${name}: ${worst} m across 0.6 m (version 2: ${old} m)`);
  }
});

test('the 128-bit seed: pcg4d as the shader works it, and no two worlds of the galaxy share it', () => {
  assert.deepEqual(pcg4d([1, 2, 3, 4]).map((x) => x.toString(16)), ['3622cd16', 'f11471d8', 'e1109b3f', '2b94c2f']);
  assert.deepEqual(seed128('1337:mw1:1.2.3.4:p1m0').map((x) => x.toString(16)), ['41a55b01', 'e624cd31', '78150e96', 'cb677085']);
  const seen = new Set();
  for (let s = 0; s < 4000; s++) for (const id of ['p1', 'p1m0', 'p2']) seen.add(seed128(`7:mw1:${s % 50}.${(s / 50) | 0}.0:${id}`).slice(0, 2).join(':'));
  assert.equal(seen.size, 12000);
  assert.ok(worlds.tamsin.sysKey.endsWith(':pw'));
  assert.notEqual(seedOf({ sysKey: 'a:x:p1' }).join(), seedOf({ sysKey: 'a:y:p1' }).join());
  const { seam, pad, n } = BLEND();
  assert.ok(seam <= (2 * pad - 3) / n, 'the corner blend reads inside the padded grid');
});

/** Steepest slopes (degrees: median, p90, p99; the gradient's size, as an elevation model reports slope) over 30 m in the core of an Earth range, and the median relief of 10 km boxes: the landforms alone, as a 30 m elevation model sees them. */
function rangeSlopes(G, seed = 99) {
  const r = rand(seed), R = 6371000, sl = [], rel = [], q = (a, p) => a[Math.floor(p * a.length)];
  const at = (p, s) => landforms(G, p[0], p[1], p[2], s, 1, 0.6, 1, 1, 1)[0];
  for (let i = 0; i < 1500; i++) {
    const n = randDir(r), [t1, t2] = tangents(n), p = v3.mul(n, R), h = at(p, 15);
    sl.push((Math.atan(Math.hypot(at(v3.add(p, v3.mul(t1, 30)), 15) - h, at(v3.add(p, v3.mul(t2, 30)), 15) - h) / 30) * 180) / Math.PI);
  }
  for (let i = 0; i < 40; i++) {
    const n = randDir(r), [t1, t2] = tangents(n);
    let lo = 1e9, hi = -1e9;
    for (let x = 0; x <= 40; x++) for (let y = 0; y <= 40; y++) { const h = at(v3.add(v3.mul(n, R), v3.add(v3.mul(t1, x * 250), v3.mul(t2, y * 250))), 125); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    rel.push(hi - lo);
  }
  sl.sort((a, b) => a - b); rel.sort((a, b) => a - b);
  return { p50: q(sl, 0.5), p90: q(sl, 0.9), p99: q(sl, 0.99), relief: q(rel, 0.5) };
}
test('Earth\'s ranges are as steep as real ones: median 20 to 28 degrees over 30 m in a range\'s core', () => {
  const m = rangeSlopes(geologyOf(worlds.earth));
  if (process.env.DBG) console.log(EARTH, m);
  assert.ok(m.p50 >= 20 && m.p50 <= 28, `median ${m.p50}`);
  assert.ok(m.p90 >= 34 && m.p90 <= 42, `p90 ${m.p90}`);
  assert.ok(m.p99 <= 52, `p99 ${m.p99}`);
  assert.ok(m.relief > 1400 && m.relief < 2400, `relief ${m.relief} m`);
});

test('no crest jumps: the ridged ground is continuous across every octave\'s crest', () => {
  const G = geologyOf(worlds.mars), r = rand(31);
  let worst = 0;
  for (let i = 0; i < 1500; i++) {
    const p = v3.mul(randDir(r), worlds.mars.R * 1000), [t1] = tangents(v3.norm(p));
    const h = landforms(G, ...p, 1.2, 1, 0.6, 1, 1)[0], h2 = landforms(G, ...v3.add(p, v3.mul(t1, 0.001)), 1.2, 1, 0.6, 1, 1)[0];
    worst = Math.max(worst, Math.abs(h2 - h));
  }
  assert.ok(worst < 0.01, `${worst} m over a millimeter`);
});

test('height passes are capped a frame, nearest first, with no hole, and everything arrives', () => {
  const Rm = 3000e3, eye = [Rm + 30, 0, 0], sel = selectPatches({ Rm, E: 10000, eye, f: [0, 1, 0], r: [0, 0, -1], u: [1, 0, 0], focal: 222, W: 320, H: 180, heightM: () => 0, tag: 'captest' });
  const made = new Set(), ready = (p) => made.has(patchKey('w', p));
  let frames = 0, first = null;
  for (;;) {
    const c = capFresh(sel.list, ready, 32);
    assert.ok(c.make.length <= 32);
    for (const p of c.make) made.add(patchKey('w', p));
    assert.ok(c.list.every(ready), 'everything drawn has its heights');
    for (const leaf of sel.list) assert.equal(c.list.filter((p) => p.f === leaf.f && p.L <= leaf.L && leaf.ix >> (leaf.L - p.L) === p.ix && leaf.iy >> (leaf.L - p.L) === p.iy).length, 1, 'covered exactly once');
    first ??= c;
    if (!c.pending) break;
    assert.ok(++frames < 200);
  }
  assert.ok(frames > 2);
  const near = [...sel.list].sort((a, b) => a.dn - b.dn)[0], under = first.list.find((p) => p.f === near.f && near.ix >> (near.L - p.L) === p.ix && near.iy >> (near.L - p.L) === p.iy);
  assert.ok(under.L >= Math.max(...first.list.map((p) => p.L)) - 1, 'nearest first');
  assert.ok(frames < 80, `${frames} frames for ${sel.list.length} patches`);
  assert.deepEqual(capFresh(sel.list, ready, 32).make, []);
});

/** A scarp's edge: a spot with a drop of 50 m or more over the 40 m ahead (dir), and level enough behind it. */
function findEdge(body, seed) {
  const r = rand(seed), h = (n) => heightSmooth3(body, n, 2)[0];
  for (let k = 0; k < 300000; k++) {
    const n = randDir(r);
    if (wetAt(body, n)) continue;
    const [t1] = tangents(n), z = h(n);
    if ((z - h(off(body, n, t1, 40))) * 1000 < 55) continue;
    // back along it: the top, where the ground stops falling
    for (let s = 0; s < 300; s += 5) {
      const top = off(body, n, t1, -s), before = off(body, n, t1, -s - 30);
      // (and it stays down beyond: a cliff, not a notch)
      if (Math.abs(h(before) - h(top)) * 1000 < 10 && [50, 80, 120].every((m) => (h(top) - h(off(body, top, t1, m))) * 1000 > 40)
        && Array.from({ length: 12 }, (_, i) => (h(off(body, top, t1, i * 4)) - h(off(body, top, t1, i * 4 + 4))) * 1000).some((d) => d > 5.5)) return { n: top, t: t1 }; // (somewhere in it, steeper than you can walk down: 54 degrees)
    }
  }
  throw new Error('no scarp edge');
}

test('the Beetle drives off a scarp and falls; driving into the scarp stops it; you walk off it too', () => {
  const body = worlds.mars;
  body.noRocks = true;
  const { n, t } = findEdge(body, 5);
  const rover = makeCraft('rover', [0, 0, 0]);
  placeOnGround(S1, rover, body.id, off(body, n, t, -25), t);
  const input = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
  let air = 0, top = 0, stepDrop = 0, was = v3.len(rover.p), landed = false;
  rover.speedRover = 0.02; rover.throttle = 1;
  for (let k = 0; k < 1500 && !landed; k++) {
    rover.throttle = (rover.hop || 0) > 0 ? 0 : 1; // (in the air the throttle pitches it: let go)
    flyStep(S1, rover, input, 0.02);
    const rr = v3.len(rover.p);
    stepDrop = Math.max(stepDrop, (was - rr) * 1000); was = rr;
    if ((rover.hop || 0) > 0) { air++; top = Math.max(top, rover.hop); } else if (air > 5) landed = true;
  }
  assert.ok(air > 25 && top > 5, `in the air ${air} steps, ${top} m up`);
  assert.ok(landed, 'it comes down');
  assert.ok(stepDrop < 1.5, `never snapped down (${stepDrop} m in a step)`);
  assert.ok(km(body, v3.norm(rover.p), n) * 1000 > 20, 'and went on past the edge');
  // from below, into the face: stopped, not lifted to the top
  const below = makeCraft('rover', [0, 0, 0]), foot = off(body, n, t, 90), back = v3.mul(t, -1);
  placeOnGround(S1, below, body.id, foot, back);
  const z0 = relief(body, foot), zTop = relief(body, n);
  below.speedRover = 0.02; below.throttle = 1;
  for (let k = 0; k < 800; k++) flyStep(S1, below, input, 0.02);
  assert.ok((relief(body, v3.norm(below.p)) - z0) < 0.75 * (zTop - z0), 'it does not climb the face');
  // on foot
  const suit = makeCraft('suit', [0, 0, 0]);
  placeOnGround(S1, suit, body.id, off(body, n, t, -4), t);
  suit.mode = 'ground';
  let hz = 0;
  for (let k = 0; k < 600; k++) { flyStep(S1, suit, { fwd: 1, run: true }, 0.02); hz = Math.max(hz, suit.hz || 0); }
  assert.ok(hz > 1, `fell ${hz} m`);
  delete body.noRocks;
});

test('the card\'s patch set near the eye still reaches the finest level under it on steep ground', () => {
  const body = worlds.mars, n = slopeSpot(body, 35, 4), Rm = body.R * 1000, h = relief(body, n) * 1000;
  const eye = v3.mul(n, Rm + h + 3), [t1] = tangents(n), f = v3.norm(v3.add(t1, v3.mul(n, -0.2))), r = v3.norm(v3.cross(f, n)), u = v3.cross(r, f);
  const sel = selectPatches({ Rm, E: 30000, eye, f, r, u, focal: 222, W: 320, H: 180, heightM: (d) => relief(body, d) * 1000, tag: 'v3test', slope: { split: 0.3, cull: 0.3 } });
  assert.ok(sel.list.some((p) => p.L === maxLevel(Rm)), 'the finest patches are asked for');
  assert.ok(sel.list.length < 640);
  // the same under a high neighbor: from a few meters over the lowest ground of a range, the patch under the eye is a finest one
  let low = n, lh = relief(body, n);
  for (let i = 0; i < 400; i++) { const d = off(body, n, t1, (i - 200) * 30), z = relief(body, d); if (z < lh) { lh = z; low = d; } }
  const e2 = v3.mul(low, Rm + lh * 1000 + 2), g = v3.norm(v3.cross(low, t1)), fw = v3.norm(v3.add(v3.cross(g, low), v3.mul(low, -0.1))), rr = v3.norm(v3.cross(fw, low)), up = v3.cross(rr, fw);
  const at = selectPatches({ Rm, E: 30000, eye: e2, f: fw, r: rr, u: up, focal: 222, W: 320, H: 180, heightM: (d) => relief(body, d) * 1000, tag: 'v3test', slope: { split: 0.3, cull: 0.3 } });
  const ahead = dirToFace(off(body, low, fw, 8)), top = maxLevel(Rm);
  assert.ok(at.list.some((p) => p.L === top && p.f === ahead.f && p.ix === Math.floor(((ahead.u + 1) / 2) * 2 ** top) && p.iy === Math.floor(((ahead.v + 1) / 2) * 2 ** top)), 'the ground just ahead is drawn finest');
});
