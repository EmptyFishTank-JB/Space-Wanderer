// The real star systems, second pass: Lalande 21185, Luyten 726-8, Ross 154, Epsilon Eridani, Lacaille 9352, Ross 128,
// Epsilon Indi (with its brown dwarf), 61 Cygni, Procyon, Tau Ceti, Luyten's Star and Teegarden's Star
// (data/realsystems.json, src/space/realsys.js). The first pass's tests are tests/real-systems.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { starById, neighbors, systemName } from '../src/space/galaxy.js';
import { getSystem, companionPos, authoredSystemAt, LS_PER_AU, LS_PER_RSUN } from '../src/space/system.js';
import { stationsIn, basesIn, inhabited } from '../src/space/ports.js';
import { systemScene } from '../src/flight/world3d.js';
import { fromRaDec } from '../src/space/milkyway.js';

const sp = data.space, R = sp.real.systems, YEAR = 365.25636 * 86400, D2R = Math.PI / 180;
const KEYS = ['lalande-21185', 'luyten-726-8', 'ross-154', 'epsilon-eridani', 'lacaille-9352', 'ross-128', 'epsilon-indi', '61-cygni', 'procyon', 'tau-ceti', 'luyten', 'teegarden'];
const NAME = { 'lalande-21185': 'Lalande 21185', 'luyten-726-8': 'Luyten 726-8', 'ross-154': 'Ross 154', 'epsilon-eridani': 'Epsilon Eridani', 'lacaille-9352': 'Lacaille 9352', 'ross-128': 'Ross 128', 'epsilon-indi': 'Epsilon Indi', '61-cygni': '61 Cygni', procyon: 'Procyon', 'tau-ceti': 'Tau Ceti', luyten: "Luyten's Star", teegarden: "Teegarden's Star" };
// the published distances (ly)
const LY = { 'lalande-21185': 8.31, 'luyten-726-8': 8.73, 'ross-154': 9.7, 'epsilon-eridani': 10.48, 'lacaille-9352': 10.72, 'ross-128': 11.01, 'epsilon-indi': 11.87, '61-cygni': 11.4, procyon: 11.46, 'tau-ceti': 11.91, luyten: 12.35, teegarden: 12.5 };
const galXYZ = (l, b, ly) => [ly * Math.cos(b * D2R) * Math.cos(l * D2R), ly * Math.cos(b * D2R) * Math.sin(l * D2R), ly * Math.sin(b * D2R)];
const len = (v) => Math.hypot(...v), sub = (a, b) => a.map((x, i) => x - b[i]);
const sys = (k) => getSystem(MW1_SEED, `real:${k}`, sp);

test('each loads, by hand, where the catalog puts it, named, with the data\'s own galactic coordinates agreeing within 1%', () => {
  for (const k of KEYS) {
    const s = sys(k);
    assert.equal(s.id, `real:${k}`); assert.equal(s.authored, 'real'); assert.equal(s, sys(k), 'built once');
    assert.ok(authoredSystemAt(MW1_SEED, `real:${k}`, sp), k);
    assert.equal(systemName(MW1_SEED, `real:${k}`), NAME[k]);
    assert.ok(Math.abs(len(s.pos) / LY[k] - 1) < 0.01, `${k}: ${len(s.pos).toFixed(3)} ly`);
    const g = R[k].galactic;
    assert.ok(len(sub(s.pos, galXYZ(g.l, g.b, g.ly))) / LY[k] < 0.01, `${k}: the data's l, b, ly`);
    assert.ok(Math.abs(g.ly / LY[k] - 1) < 0.001, k);
    const st = starById(MW1_SEED, `real:${k}`, sp);
    assert.ok(len(sub(fromRaDec(st.real.ra, st.real.dec, LY[k]), s.pos)) < 0.05, `${k}: right ascension and declination`);
    const near = neighbors(MW1_SEED, s.pos, 1, sp).filter((n) => n.id !== `real:${k}`);
    assert.ok(near.every((n) => n.id.startsWith('real:')), `${k}: no generated star within a light-year`);
  }
});

test('the stars: published types, masses and sizes', () => {
  const at = (k) => sys(k).star;
  const want = { 'lalande-21185': ['M', 'M2V', 0.39], 'ross-154': ['M', 'M3.5Ve', 0.17], 'epsilon-eridani': ['K', 'K2V', 0.82], 'lacaille-9352': ['M', 'M0.5V', 0.47], 'ross-128': ['M', 'M4V', 0.168], 'epsilon-indi': ['K', 'K5V', 0.76], 'tau-ceti': ['G', 'G8V', 0.783], luyten: ['M', 'M3.5V', 0.29], teegarden: ['M', 'M7V', 0.097] };
  for (const [k, [cls, spec, mass]] of Object.entries(want)) { const s = at(k); assert.equal(s.cls, cls, k); assert.equal(s.spec, spec, k); assert.ok(Math.abs(s.mass / mass - 1) < 0.02, `${k} mass`); }
  assert.equal(at('procyon').cls, 'F'); assert.ok(Math.abs(at('procyon').mass - 1.478) < 0.01 && Math.abs(at('procyon').radiusSun - 2.048) < 0.01);
  assert.equal(at('procyon').companion.cls, 'D'); assert.ok(at('procyon').companion.radiusSun < 0.02, 'a white dwarf');
  assert.equal(at('luyten-726-8').name, 'BL Ceti'); assert.equal(at('luyten-726-8').companion.name, 'UV Ceti');
  assert.equal(at('61-cygni').companion.name, '61 Cygni B'); assert.equal(at('61-cygni').companion.cls, 'K');
  const bd = at('epsilon-indi').companion; assert.equal(bd.cls, 'T'); assert.ok(bd.mass < 0.08, 'a brown dwarf: under 80 Jupiter masses'); assert.equal(R['epsilon-indi'].companion.pair.name, 'Epsilon Indi Bb');
  for (const k of KEYS) { const s = at(k); assert.equal(s.radius, s.radiusSun * LS_PER_RSUN, k); assert.ok(s.color && s.label && s.tempK > 2000 && s.lum > 0, k); }
  assert.deepEqual(KEYS.filter((k) => at(k).companion), ['luyten-726-8', 'epsilon-indi', '61-cygni', 'procyon']);
  // a luminosity near what the radius and temperature give (within 40%: the published values come from different papers)
  for (const k of KEYS) { const s = at(k), L = s.radiusSun ** 2 * (s.tempK / 5772) ** 4; assert.ok(Math.abs(s.lum / L - 1) < 0.4, `${k}: L ${s.lum} against ${L.toFixed(4)}`); }
});

test('the binaries go round each other on closed orbits whose period Kepler\'s third law gives from the masses', () => {
  const P = { 'luyten-726-8': 26.5, '61-cygni': 678, procyon: 40.84, 'epsilon-indi': 61460 };
  for (const [k, years] of Object.entries(P)) {
    const s = sys(k), C = s.star.companion, D = R[k].companion.orbit, { aAU: a, e } = D;
    assert.equal(D.periodYr, years);
    const kepler = Math.sqrt(a ** 3 / (s.star.mass + C.mass));
    assert.ok(Math.abs(kepler / years - 1) < 0.02, `${k}: ${kepler.toFixed(2)} yr from the masses, ${years} yr in the data`);
    assert.ok(Math.abs(C.periodS / YEAR / years - 1) < 0.001, `${k}: the orbit's own period`);
    assert.ok(e >= 0 && e < 1 && D.source.length > 40, k);
    const mtOf = (year) => s.epochMt + (year - 2000) * 365.25 * 86400, sepAU = (mt) => len(companionPos(s, mt)) / LS_PER_AU;
    const peri = mtOf(D.periapsisYear);
    assert.ok(Math.abs(sepAU(peri) / (a * (1 - e)) - 1) < 1e-6, `${k}: at periastron`);
    assert.ok(Math.abs(sepAU(peri + C.periodS / 2) / (a * (1 + e)) - 1) < 1e-6, `${k}: at apastron`);
    const p0 = companionPos(s, peri), p1 = companionPos(s, peri + C.periodS);
    assert.ok(len(sub(p0, p1)) / len(p0) < 1e-6, `${k}: back where it began after a period`);
    assert.ok(Math.abs(C.sepAU - a) < 1e-9);
  }
  // Procyon B: the published period, eccentricity and about 15 AU; the pair's separation runs from about 9 to 21 AU
  const D = R.procyon.companion.orbit; assert.ok(D.e > 0.4 && D.e < 0.42 && D.aAU > 14.5 && D.aAU < 15.5);
  // the brown dwarf is far off: about 1460 AU, as published (projected)
  assert.equal(R['epsilon-indi'].companion.orbit.aAU, 1460);
});

test('the worlds: periods Kepler-consistent with their stars, masses as published, the made-up fields named', () => {
  const want = { 'lalande-21185-b': [12.946, 2.69], 'epsilon-eridani-b': [2692, 210], 'lacaille-9352-b': [9.26, 4.2], 'lacaille-9352-c': [21.8, 7.6], 'ross-128-b': [9.8658, 1.4], 'luyten-c': [4.7234, 1.18], 'luyten-b': [18.65, 2.89], 'teegarden-b': [4.91, 1.16], 'teegarden-c': [11.41, 1.05], 'teegarden-d': [26.13, 0.82], 'tau-ceti-e': [162.87, 3.93], 'tau-ceti-f': [636.13, 3.93] };
  const counts = { 'lalande-21185': 1, 'luyten-726-8': 0, 'ross-154': 0, 'epsilon-eridani': 1, 'lacaille-9352': 2, 'ross-128': 1, 'epsilon-indi': 1, '61-cygni': 0, procyon: 0, 'tau-ceti': 4, luyten: 2, teegarden: 3 };
  let n = 0;
  for (const k of KEYS) {
    const s = sys(k), D = R[k];
    assert.equal(s.bodies.length, counts[k], k); assert.equal(D.bodies.length, counts[k], k);
    for (const b of s.bodies) {
      n++;
      const d = D.bodies.find((x) => x.id === b.id), w = want[b.id];
      assert.equal(b.kind, 'planet'); assert.ok(b.orbit && b.a > 0 && b.radiusKm > 0 && b.mass > 0 && b.tempK > 0, b.id);
      if (w) { assert.ok(Math.abs(b.period / 86400 / w[0] - 1) < 1e-9, `${b.id}: period`); assert.equal(d.massEarth, w[1], `${b.id}: mass`); }
      const P = Math.sqrt((b.a / LS_PER_AU) ** 3 / s.star.mass) * YEAR; // Kepler's third law: the period from the star's mass and the orbit's size
      assert.ok(Math.abs(P / b.period - 1) < 0.01, `${b.id}: Kepler, ${(P / 86400).toFixed(2)} d against ${(b.period / 86400).toFixed(2)}`);
      assert.ok(Array.isArray(d.generated) && d.generated.every((f) => f in d), `${b.id}: generated fields exist`);
      assert.deepEqual(b.real.generated, d.generated);
      assert.ok(['confirmed', 'candidate'].includes(d.status) && d.source && d.source.length > 30, b.id);
      assert.ok(d.massIsMinimum || ['epsilon-eridani-b', 'epsilon-indi-ab'].includes(d.id), `${b.id}: a minimum mass unless the sky plane is known`);
      assert.equal(b.type === 'gas_giant', d.massEarth > 100, b.id);
    }
  }
  assert.equal(n, 15);
  // the disputed ones are named as candidates; the rest confirmed
  assert.deepEqual(R['tau-ceti'].bodies.map((b) => b.status), ['candidate', 'candidate', 'candidate', 'candidate']);
  assert.ok(Object.entries(R).filter(([k]) => KEYS.includes(k)).flatMap(([, v]) => v.bodies).filter((b) => b.status === 'confirmed').length === 11);
  // the red dwarfs' worlds are close in; Epsilon Eridani b is where it is, 3.5 AU, a giant on a seven-year year
  assert.ok(sys('teegarden').bodies.every((p) => p.a / LS_PER_AU < 0.1));
  const eb = sys('epsilon-eridani').byId['epsilon-eridani-b'];
  assert.ok(Math.abs(eb.a / LS_PER_AU - 3.5) < 0.1 && Math.abs(eb.period / YEAR - 7.37) < 0.01 && eb.mass > 100);
  assert.equal(sys('ross-128').byId['ross-128-b'].tempK, 294);
  // Epsilon Indi Ab: the imaged giant, 275 K
  assert.equal(sys('epsilon-indi').byId['epsilon-indi-ab'].tempK, 275);
});

test('no stations or settlements: the story has no people there yet, as at the first pass\'s Sirius, Barnard and Wolf 359', () => {
  for (const k of KEYS) {
    assert.deepEqual([stationsIn(MW1_SEED, `real:${k}`, sp), basesIn(MW1_SEED, `real:${k}`, sp)], [[], []], k);
    assert.equal(inhabited(MW1_SEED, starById(MW1_SEED, `real:${k}`, sp)), null, k);
    assert.equal(R[k].ports, null, k);
  }
});

test('each system\'s scene builds, with its star, its worlds and its companion', () => {
  for (const k of KEYS) {
    const scene = systemScene(MW1_SEED, `real:${k}`, sp, 5e8);
    assert.equal(scene.bodies.filter((b) => b.kind !== 'star').length, R[k].bodies.length, k);
    assert.ok(scene.star && scene.sys.star.radius > 0, k);
  }
  const s = sys('procyon');
  assert.notDeepEqual(companionPos(s, 0), companionPos(s, 5 * YEAR), 'Procyon B moves');
});
