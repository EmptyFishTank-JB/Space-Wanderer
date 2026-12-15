// The real star systems, first pass: Alpha Centauri (A, B), Proxima Centauri (b, c, d), Sirius (A, B), Barnard's Star and
// Wolf 359, made by hand (data/realsystems.json, src/space/realsys.js) where the Milky Way's catalog puts them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { starById, neighbors, systemName } from '../src/space/galaxy.js';
import { getSystem, generateSystem, companionPos, authoredSystemAt, LS_PER_AU, LS_PER_RSUN } from '../src/space/system.js';
import { realSystem, skyAxes } from '../src/space/realsys.js';
import { stationsIn, basesIn, stationIn, inhabited } from '../src/space/ports.js';
import { systemProfile } from '../src/space/atlas.js';
import { searchPool, searchSystems } from '../src/space/search.js';
import { starField, mapView, microTier, nameAlpha, DEFAULT_YAW, DEFAULT_PITCH } from '../src/flight/galview.js';
import { binaryPairs, barycenter } from '../src/flight/sysmap.js';
import { systemScene } from '../src/flight/world3d.js';
import { fromRaDec, MW } from '../src/space/milkyway.js';

const sp = data.space, R = sp.real.systems, YEAR = 365.25636 * 86400, D2R = Math.PI / 180;
const KEYS = ['alpha-centauri', 'proxima', 'sirius', 'barnard', 'wolf-359'];
// the published distances (ly), from the parallaxes: SIMBAD, Hipparcos and Gaia
const LY = { 'alpha-centauri': 4.366, proxima: 4.2465, sirius: 8.611, barnard: 5.9629, 'wolf-359': 7.856 };
// the published galactic longitude and latitude (degrees), SIMBAD
const GAL = { 'alpha-centauri': [315.7343, -0.6807], proxima: [313.9391, -1.9293], sirius: [227.2303, -8.8903], barnard: [31.0089, 14.0626], 'wolf-359': [244.0, 56.1] };
const galXYZ = (l, b, ly) => [ly * Math.cos(b * D2R) * Math.cos(l * D2R), ly * Math.cos(b * D2R) * Math.sin(l * D2R), ly * Math.sin(b * D2R)];
const len = (v) => Math.hypot(...v), sub = (a, b) => a.map((x, i) => x - b[i]);
const sys = (k) => getSystem(MW1_SEED, `real:${k}`, sp);

test('each is where it really is: its distance from Sol and its position in the game\'s galactic frame within 1%', () => {
  for (const k of KEYS) {
    const s = sys(k), want = galXYZ(...GAL[k], LY[k]);
    assert.equal(s.id, `real:${k}`);
    assert.ok(Math.abs(len(s.pos) / LY[k] - 1) < 0.01, `${k}: ${len(s.pos).toFixed(3)} ly from Sol, published ${LY[k]}`);
    assert.ok(len(sub(s.pos, want)) / LY[k] < 0.01, `${k}: ${s.pos.map((v) => v.toFixed(2))} vs published ${want.map((v) => v.toFixed(2))}`);
    // the data's own galactic coordinates say the same
    const g = R[k].galactic, mine = galXYZ(g.l, g.b, g.ly);
    assert.ok(len(sub(s.pos, mine)) / LY[k] < 0.01, `${k}: the data's l, b, ly`);
    assert.ok(Math.abs(g.ly / LY[k] - 1) < 0.001, k);
  }
  // the pair: Proxima is about 13,000 AU (0.21 ly) from Alpha Centauri, as it is
  assert.ok(Math.abs(len(sub(sys('proxima').pos, sys('alpha-centauri').pos)) - 0.2057) < 0.02);
  // (a catalog position from right ascension and declination, as the stars' own are)
  assert.ok(len(sub(fromRaDec(10 + 56 / 60 + 29 / 3600, 7 + 53 / 3600 + 1 / 60, 7.86), sys('wolf-359').pos)) < 0.05);
});

test('each replaces whatever generated star would be there: the catalog star is the only one near it', () => {
  for (const k of KEYS) {
    const near = neighbors(MW1_SEED, sys(k).pos, 1, sp).filter((s) => s.id !== `real:${k}`);
    assert.ok(near.every((s) => s.id.startsWith('real:')), `${k}: no generated star within a light-year`);
    assert.ok(MW.catalogLy > LY[k] + 1, 'inside the catalog bubble');
    assert.equal(starById(MW1_SEED, `real:${k}`, sp).real.key, k);
  }
});

test('made by hand whole, and generated as any star without the data', () => {
  for (const k of KEYS) {
    assert.ok(authoredSystemAt(MW1_SEED, `real:${k}`, sp), k);
    assert.equal(sys(k).authored, 'real');
    assert.equal(sys(k), sys(k), 'built once');
  }
  const bare = { ...sp };
  delete bare.real;
  for (const k of KEYS) {
    assert.ok(!authoredSystemAt(MW1_SEED, `real:${k}`, bare), k);
    assert.ok(!generateSystem(MW1_SEED, `real:${k}`, bare).authored);
  }
  assert.equal(realSystem(starById(MW1_SEED, 'real:vega', sp), sp), null, 'a star the data has not');
});

test('the stars: published types, masses, radii and luminosities', () => {
  const A = sys('alpha-centauri').star, B = sys('alpha-centauri').star.companion;
  assert.equal(A.name, 'Alpha Centauri A'); assert.equal(A.cls, 'G'); assert.equal(A.spec, 'G2V');
  assert.ok(Math.abs(A.mass - 1.1) < 0.02 && Math.abs(A.radiusSun - 1.22) < 0.02 && Math.abs(A.lum - 1.5) < 0.05);
  assert.equal(B.name, 'Alpha Centauri B'); assert.equal(B.cls, 'K'); assert.ok(Math.abs(B.mass - 0.9373) < 0.01 && Math.abs(B.lum - 0.503) < 0.01); // verified: Kervella et al. 2017 masses and luminosities (was 0.907, 0.498)
  const P = sys('proxima').star;
  assert.equal(P.cls, 'M'); assert.equal(P.spec, 'M5.5Ve'); assert.ok(Math.abs(P.mass - 0.122) < 0.005 && Math.abs(P.lum - 0.00157) < 0.0001);
  const SA = sys('sirius').star, SB = SA.companion;
  assert.equal(SA.cls, 'A'); assert.ok(Math.abs(SA.mass - 2.06) < 0.02 && Math.abs(SA.radiusSun - 1.71) < 0.01 && Math.abs(SA.lum - 25.4) < 0.1);
  assert.equal(SB.cls, 'D'); assert.ok(Math.abs(SB.mass - 1.018) < 0.01 && SB.radiusSun < 0.01, 'the white dwarf: a Sun\'s mass in an Earth\'s volume');
  const BS = sys('barnard').star, W = sys('wolf-359').star;
  assert.equal(BS.spec, 'M4V'); assert.ok(Math.abs(BS.mass - 0.162) < 0.01);
  assert.equal(W.spec, 'M6V'); assert.ok(W.mass > 0.09 && W.mass < 0.13 && W.lum < 0.002);
  for (const k of KEYS) { const s = sys(k).star; assert.equal(s.radius, s.radiusSun * LS_PER_RSUN, k); assert.ok(s.color && s.label, k); }
  for (const k of ['proxima', 'barnard', 'wolf-359']) assert.ok(!sys(k).star.companion, `${k} is alone in its system`);
});

test('the binaries go round each other on their published orbits', () => {
  for (const [k, P, a, e, i] of [['alpha-centauri', 79.91, 23.4, 0.5179, 79.205], ['sirius', 50.1284, 19.8, 0.59142, 136.336]]) { // verified: Bond et al. 2017 P, e, i for Sirius (was 50.13, 0.5923, 136.52)
    const s = sys(k), C = s.star.companion, o = C.orbit, D = R[k].companion.orbit;
    assert.equal(D.aAU, a); assert.equal(D.e, e);
    // Kepler's third law with the two stars' masses gives the period (within 2%)
    const M = s.star.mass + C.mass, period = Math.sqrt(a ** 3 / M);
    assert.ok(Math.abs(period / P - 1) < 0.02, `${k}: ${period.toFixed(2)} yr from the masses, ${P} yr published`);
    assert.ok(Math.abs(C.periodS / YEAR / P - 1) < 0.001, `${k}: the orbit's own period`);
    // their distance runs from periastron to apastron (a (1 - e) to a (1 + e)), and the orbit closes after a period
    const mtOf = (year) => s.epochMt + (year - 2000) * 365.25 * 86400, sepAU = (mt) => len(companionPos(s, mt)) / LS_PER_AU;
    const peri = mtOf(D.periapsisYear);
    assert.ok(Math.abs(sepAU(peri) / (a * (1 - e)) - 1) < 1e-6, `${k}: at periastron`);
    assert.ok(Math.abs(sepAU(peri + C.periodS / 2) / (a * (1 + e)) - 1) < 1e-6, `${k}: at apastron`);
    let lo = 1e9, hi = 0;
    for (let t = 0; t < 400; t++) { const d = sepAU(peri + (t / 400) * C.periodS); lo = Math.min(lo, d); hi = Math.max(hi, d); }
    assert.ok(lo >= a * (1 - e) - 1e-9 && hi <= a * (1 + e) + 1e-9, `${k}: never closer or farther than that`);
    const p0 = companionPos(s, peri), p1 = companionPos(s, peri + C.periodS);
    assert.ok(len(sub(p0, p1)) / len(p0) < 1e-6, `${k}: back where it began after a period`);
    assert.ok(len(sub(companionPos(s, peri + C.periodS / 4), p0)) > 0, 'and moving');
    // the orbit's plane is tilted to the sky by the published inclination (its normal against our line of sight)
    const cosI = Math.abs(o.N[0] * s.pos[0] + o.N[1] * s.pos[1] + o.N[2] * s.pos[2]) / len(s.pos);
    assert.ok(Math.abs(Math.acos(cosI) / D2R - Math.min(i, 180 - i)) < 0.01, `${k}: inclined ${i} degrees to the sky`);
    assert.equal(o.e, e);
    // the sky's axes at the star are orthonormal in the galaxy's frame
    const ax = skyAxes(starById(MW1_SEED, `real:${k}`, sp).real.ra, starById(MW1_SEED, `real:${k}`, sp).real.dec);
    assert.ok(Math.abs(len(ax.x) - 1) < 1e-9 && Math.abs(ax.x[0] * ax.y[0] + ax.x[1] * ax.y[1] + ax.x[2] * ax.y[2]) < 1e-9);
    assert.ok(len(sub(ax.z, s.pos.map((v) => v / len(s.pos)))) < 1e-4, 'the line of sight points away from Sol, to the star');
  }
});

test('the system map pairs the binary stars at their shared center, as the masses give it', () => {
  for (const [k, ratio] of [['alpha-centauri', 0.9373 / 2.0428], ['sirius', 1.018 / 3.081]]) {
    const scene = systemScene(MW1_SEED, `real:${k}`, sp, 0), pairs = binaryPairs(scene).filter((p) => p.kind === 'star');
    assert.equal(pairs.length, 1, k);
    assert.equal(pairs[0].a, 'star', 'the primary is the heavier');
    assert.ok(Math.abs(pairs[0].dKm / pairs[0].sepKm / ratio - 1) < 0.01, `${k}: the center is ${ratio.toFixed(3)} of the way to the companion`);
  }
  assert.equal(barycenter(2, 1, 1, 1, 3).d, 1);
});

test('the worlds: periods and masses as published, on Kepler orbits, the made-up fields named', () => {
  const want = { 'proxima-b': [11.18465, 1.07, 'confirmed'], 'proxima-d': [5.12, 0.26, 'confirmed'], 'proxima-c': [1928, 7, 'disputed'], 'barnard-b': [3.1533, 0.298, 'confirmed'], 'barnard-d': [2.34, 0.263, 'confirmed'], 'wolf-359-b': [2938, 43.9, 'candidate'], 'wolf-359-c': [2.6869, 3.8, 'refuted'], 'alpha-centauri-ab': [null, 120, 'candidate'] }; // verified (docs/real-systems/VERIFICATION.md): Tuomi 2019's b is the 2938 d one, c the 2.69 d one Lafarga 2021 refuted; Ab is 90-150 Earth masses (Beichman 2025) // proxima-c is now 'disputed' (Artigau 2022; NIRPS 2025 do not recover it)
  let n = 0;
  for (const k of KEYS) {
    const s = sys(k), D = R[k];
    assert.equal(s.bodies.length, D.bodies.length, k);
    for (const b of s.bodies) {
      n++;
      const d = D.bodies.find((x) => x.id === b.id), w = want[b.id];
      assert.equal(b.kind, 'planet'); assert.equal(b.parent, 'star'); assert.ok(b.orbit && b.a > 0 && b.radiusKm > 0 && b.mass > 0, b.id);
      if (w) {
        if (w[0]) assert.ok(Math.abs(b.period / 86400 / w[0] - 1) < 1e-9, `${b.id}: period`);
        assert.equal(d.massEarth, w[1]); assert.equal(b.real.status, w[2]);
      }
      // Kepler's third law: the period from the star's mass and the orbit's size (within 1%)
      const P = Math.sqrt((b.a / LS_PER_AU) ** 3 / s.star.mass) * 365.25636 * 86400;
      assert.ok(Math.abs(P / b.period - 1) < 0.01, `${b.id}: Kepler`);
      // every field the papers lack is named as made up, and only real fields are named
      assert.ok(Array.isArray(d.generated) && d.generated.every((f) => f in d), `${b.id}: generated fields exist`);
      for (const f of ['iDeg', 'nodeDeg', 'periDeg', 'MDeg']) if (d.generated.includes(f)) assert.ok(typeof d[f] === 'number', `${b.id}.${f}`);
      assert.deepEqual(b.real.generated, d.generated);
      assert.ok(d.source && (d.massIsMinimum || d.id === 'alpha-centauri-ab'), `${b.id}: its source, and that its mass is a minimum`); // Ab's 90-150 Earth masses is from its infrared brightness, not a minimum (Beichman 2025)
    }
  }
  assert.equal(n, 10);
  assert.ok(R.proxima.bodies.find((b) => b.id === 'proxima-b').generated.includes('radiusKm'), 'no radius is known for Proxima b');
  // Proxima b: in the habitable zone, 0.0485 AU out, turning once an orbit
  const b = sys('proxima').byId['proxima-b'];
  assert.ok(Math.abs(b.a / LS_PER_AU - 0.0485) < 0.001 && b.tempK === 234 && b.landable);
  assert.ok(Math.abs(b.rotS - b.period) < 1, 'its day is its year');
  // the catalog says the same of the stars a world circles
  assert.ok(sys('barnard').bodies.every((p) => p.a / LS_PER_AU < 0.05), 'four close worlds, all inside 0.05 AU');
});

test('stations and settlements only where the story has people: Alpha Centauri and Proxima', () => {
  const at = (k) => [stationsIn(MW1_SEED, `real:${k}`, sp), basesIn(MW1_SEED, `real:${k}`, sp)];
  const [as, ab] = at('alpha-centauri'), [ps, pb] = at('proxima');
  assert.deepEqual(as.map((s) => s.name), ['Bussard Station']); assert.equal(as[0].body, 'alpha-centauri-ab'); assert.deepEqual(ab, []);
  assert.deepEqual(ps.map((s) => s.name), ['Anglada Station']); assert.equal(ps[0].body, 'proxima-b');
  assert.deepEqual(pb.map((s) => s.name), ['Pale Dot Camp']); assert.equal(pb[0].world, 'Proxima Centauri b');
  assert.ok(Math.abs(pb[0].lat) < Math.PI / 2 && pb[0].faction === 'meridian');
  for (const k of ['sirius', 'barnard', 'wolf-359']) { const [s, b] = at(k); assert.deepEqual([s, b], [[], []], k); assert.equal(stationIn(MW1_SEED, `real:${k}`, sp), null); assert.equal(inhabited(MW1_SEED, starById(MW1_SEED, `real:${k}`, sp)), null); }
  assert.equal(systemProfile(MW1_SEED, 'real:sirius', sp).inhabited, false);
  for (const k of ['alpha-centauri', 'proxima']) { const p = systemProfile(MW1_SEED, `real:${k}`, sp); assert.ok(p.inhabited && p.economy !== 'None' && p.allegiance, k); assert.ok(p.station, k); }
  assert.ok(systemProfile(MW1_SEED, 'real:proxima', sp).base);
  // the scene puts the station round its world
  const scene = systemScene(MW1_SEED, 'real:proxima', sp, 0);
  assert.ok(scene.bases.length === 1 && scene.byId['proxima-b']);
});

test('the galaxy map shows them by name: in its star field, in its search, as the catalog names them', () => {
  const names = { 'alpha-centauri': 'Alpha Centauri', proxima: 'Proxima Centauri', sirius: 'Sirius', barnard: "Barnard's Star", 'wolf-359': 'Wolf 359' };
  const cam = { focus: [0, 0, 0], yaw: DEFAULT_YAW, pitch: DEFAULT_PITCH, dist: 30, drop: 1, dropTo: 1 };
  const v = mapView(cam, { w: 320, h: 180 }), tier = microTier(cam.dist), field = starField(MW1_SEED, sp);
  for (let i = 0; i < 400; i++) { field.update(v, tier, { budget: 6000, genMs: 50 }); if (field.complete) break; }
  const drawn = new Map(field.drawn(0).map(({ st }) => [st.id, st]));
  const pool = searchPool(MW1_SEED, [0, 0, 0], sp);
  for (const k of KEYS) {
    const id = `real:${k}`;
    assert.equal(systemName(MW1_SEED, id), names[k]);
    assert.ok(drawn.has(id), `${k} is drawn on the map`);
    assert.equal(drawn.get(id).real.name, names[k], `${k}: the star record names itself`);
    assert.ok(nameAlpha({ real: true, vis: 1 }, { names: true, mw: true, realistic: true }) > 0, 'a real star is named in the realistic view');
    assert.ok(searchSystems(pool, names[k]).some((s) => s.id === id), `${k} is found by name`);
  }
  assert.equal(searchSystems(pool, 'proxima')[0].id, 'real:proxima');
  // the map's named neighbors of Sol, nearest first: the Centauri pair, then Barnard's Star
  const order = neighbors(MW1_SEED, [0, 0, 0], 9, sp).filter((s) => s.real).map((s) => s.name);
  assert.ok(order.indexOf('Proxima Centauri') < order.indexOf('Alpha Centauri') && order.indexOf('Alpha Centauri') < order.indexOf("Barnard's Star") && order.indexOf("Barnard's Star") < order.indexOf('Wolf 359'));
});

test('the system scene has the star, the worlds and a companion at its place', () => {
  for (const k of KEYS) {
    const scene = systemScene(MW1_SEED, `real:${k}`, sp, 5e8);
    assert.equal(scene.bodies.filter((b) => b.kind !== 'star').length, R[k].bodies.length, k);
    assert.ok(scene.star && scene.sys.star.radius > 0, k);
  }
  const s = sys('sirius');
  assert.notDeepEqual(companionPos(s, 0), companionPos(s, 5 * YEAR), 'Sirius B moves');
});
