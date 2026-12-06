// Sol after review: moons going round the way their worlds turn, Pluto and Charon locked face to face, one pole
// convention for the textures, prime meridians that hold for decades, Ceres and Halley where they really are, the
// swarms that follow Jupiter placed the same each time, and Sol's data optional in Node too.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem, bodyPos, authoredSystemAt, generateSystem } from '../src/space/system.js';
import { systemScene, advance, toBody, v3 } from '../src/flight/world3d.js';
import { beltClusters } from '../src/flight/belts.js';
import { loadRawData } from '../tools/node-data.mjs';
import { prepareData } from '../src/sim/data.js';

const sp = data.space, SOL = 'real:sol', sys = getSystem(MW1_SEED, SOL, sp);
const D2R = Math.PI / 180, DAY = 86400;
/** The longitude (degrees east of a body's prime meridian) under a world direction. */
const lonIn = (body, dir) => { const v = toBody(body, v3.norm(dir)); return Math.atan2(v3.dot(v, body.basis[1]), v3.dot(v, body.basis[0])) / D2R; };
const off = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);
const mtOf = (utcMs) => sys.epochMt + (utcMs - Date.UTC(2000, 0, 1, 12)) / 1000;

test("a regular moon goes round the way its world turns, Uranus's and Pluto's too; Triton backward", () => {
  let n = 0;
  for (const m of sys.bodies) {
    if (m.kind !== 'moon' || m.class !== 'moon' || m.orbit.frame !== 'equator' || m.orbit.iDeg >= 90) continue;
    const P = sys.byId[m.parent], spin = P.pole.map((v) => v * Math.sign(P.rotS));
    assert.ok(v3.dot(m.orbit.N, spin) > 0, `${m.id} goes round ${P.id} against its day`);
    n++;
  }
  assert.ok(n > 20, `${n} regular moons`);
  for (const id of ['miranda', 'ariel', 'titania', 'oberon', 'charon']) assert.ok(sys.byId[id], id);
  const N = sys.byId.neptune;
  assert.ok(v3.dot(sys.byId.triton.orbit.N, N.pole.map((v) => v * Math.sign(N.rotS))) < 0, 'Triton goes round backward');
});

test('Pluto and Charon are locked face to face: each prime meridian under the other, for days and for years', () => {
  const sc = systemScene(MW1_SEED, SOL, sp, sys.startMt), pl = sc.byId.pluto, ch = sc.byId.charon;
  for (const d of [0, 0.8, 1.6, 2.4, 3.2, 4, 4.8, 5.6, 365.25 * 10 + 1.3]) {
    advance(sc, sys.startMt + d * DAY);
    assert.ok(off(lonIn(pl, v3.sub(ch.c, pl.c)), 0) < 1, `day ${d}: Charon over Pluto's ${lonIn(pl, v3.sub(ch.c, pl.c)).toFixed(1)}°`);
    assert.ok(off(lonIn(ch, v3.sub(pl.c, ch.c)), 0) < 1, `day ${d}: Pluto over Charon's ${lonIn(ch, v3.sub(pl.c, ch.c)).toFixed(1)}°`);
  }
});

test("every Sol texture's north is on the ecliptic's north side; a locked moon going round backward turns backward about it", () => {
  for (const b of [sys.star, ...sys.bodies]) {
    if (!b.pole) continue;
    assert.ok(b.pole[2] >= 0, `${b.id || 'the Sun'}'s pole south of the ecliptic`);
    if (b.orbit) assert.ok(b.tiltDeg >= 0 && b.tiltDeg <= 90, `${b.id}'s tilt ${b.tiltDeg}`);
  }
  for (const id of ['haumea', 'eris', 'gonggong', 'orcus']) assert.ok(sys.byId[id].tiltDeg <= 90, id);
  assert.ok(Math.abs(sys.byId.phoebe.tiltDeg - 28.4) < 1.5, `Phoebe's tilt ${sys.byId.phoebe.tiltDeg}`);
  const sc = systemScene(MW1_SEED, SOL, sp, sys.startMt);
  for (const id of ['triton', 'miranda', 'ariel', 'charon', 'luna', 'io']) {
    const m = sc.byId[id], P = sc.byId[m.b.parent];
    assert.ok(m.axis[2] > 0, `${id}'s north on the ecliptic's north side`);
    for (const d of [0, 1, 2.5]) {
      advance(sc, sys.startMt + d * DAY);
      assert.ok(off(lonIn(m, v3.sub(P.c, m.c)), 0) < 8, `${id}, day ${d}: its world over ${lonIn(m, v3.sub(P.c, m.c)).toFixed(1)}°`);
    }
    advance(sc, sys.startMt);
  }
  assert.ok(sc.byId.triton.period < 0 && sc.byId.miranda.period < 0 && sc.byId.io.period > 0);
});

test("prime meridians hold for decades: Earth's subsolar point at 05:24 UTC on 2026-12-06; Jupiter's and Saturn's IAU meridians", () => {
  const sc = systemScene(MW1_SEED, SOL, sp, sys.startMt), E = sc.byId.earth;
  const sun = v3.norm(v3.sub(sc.star.c, E.c));
  // (the real one, by NOAA's solar position: 96.73°E, declination -22.49°)
  assert.ok(off(lonIn(E, sun), 96.73) < 1, `the Sun over ${lonIn(E, sun).toFixed(2)}°E`);
  assert.ok(Math.abs(Math.asin(v3.dot(sun, E.axis)) / D2R + 22.49) < 0.4);
  const d = (sys.startMt - sys.epochMt) / DAY;
  for (const [id, W0, Wd, tol] of [['earth', 190.147, 360.9856235, 0.01], ['jupiter', 284.95, 870.536, 0.1], ['saturn', 38.9, 810.7939024, 0.1], ['mars', 176.63, 350.89198226, 0.1]]) {
    const W = ((sc.byId[id].spin / D2R) % 360 + 360) % 360;
    assert.ok(off(W, W0 + Wd * d) < tol, `${id}'s meridian ${W.toFixed(3)}° against the IAU's ${((W0 + Wd * d) % 360).toFixed(3)}°`);
  }
});

test('Ceres reaches perihelion on 2022-12-07 and Halley on 1986-02-09, so they stand where they really are', () => {
  for (const [id, ms] of [['ceres', Date.UTC(2022, 11, 7)], ['halley', Date.UTC(1986, 1, 9)]]) {
    const o = sys.byId[id].orbit, M = (((o.M0 + o.n * mtOf(ms)) / D2R) % 360 + 360) % 360;
    assert.ok(off(M, 0) < 0.5, `${id}'s mean anomaly ${M.toFixed(2)}° at perihelion`);
  }
  const o = sys.byId.ceres.orbit, M = (((o.M0 + o.n * sys.startMt) / D2R) % 360 + 360) % 360;
  assert.ok(Math.abs(M - 313) < 3, `Ceres's mean anomaly ${M.toFixed(1)}° when a career begins`);
});

test("the swarms following Jupiter are placed the same each time the scene is built, and keep with it over the years", () => {
  const step = 30 * DAY, t0 = Math.floor(sys.startMt / step) * step + DAY;
  const at = (mt) => beltClusters(systemScene(MW1_SEED, SOL, sp, mt)).filter((c) => c.belt.id === 'trojans-l4');
  const a = at(t0), b = at(t0 + 20 * DAY);
  assert.ok(a.length > 0);
  a.forEach((c, k) => assert.ok(v3.len(v3.sub(c.p, b[k].p)) < 1e-6, `${c.name} moved within a month`));
  for (const years of [0, 2, 7]) {
    const mt = t0 + years * 365.25 * DAY, J = bodyPos(sys, 'jupiter', mt), lj = Math.atan2(J.y, J.x) / D2R;
    for (const c of at(mt)) {
      const ahead = (((Math.atan2(c.p[1], c.p[0]) / D2R - lj) % 360) + 360) % 360;
      assert.ok(ahead > 35 && ahead < 85, `${years} years on: ${c.name} ${ahead.toFixed(1)}° ahead of Jupiter`);
    }
  }
});

test("without data/sol.json the Node loader still loads, and Sol is generated as any star is", () => {
  const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'data'), dir = mkdtempSync(join(tmpdir(), 'sol-less-'));
  try {
    for (const f of readdirSync(src)) if (f.endsWith('.json') && f !== 'sol.json') copyFileSync(join(src, f), join(dir, f));
    const raw = loadRawData(dir);
    assert.ok(!('sol' in raw));
    const d = prepareData(raw);
    assert.ok(!authoredSystemAt(MW1_SEED, SOL, d.space));
    assert.ok(generateSystem(MW1_SEED, SOL, d.space).bodies.length > 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
