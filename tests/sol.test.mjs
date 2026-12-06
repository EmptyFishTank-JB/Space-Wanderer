import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { starById } from '../src/space/galaxy.js';
import { getSystem, generateSystem, bodyPos, keplerE, keplerXYZ, sysDir, authoredSystemAt, LS_PER_AU, KM_PER_LS } from '../src/space/system.js';
import { solSystem, solEpochMt, solFrame, eqToEcl, raDecToEcl, RESERVED_IDS } from '../src/space/sol.js';
import { fromRaDec } from '../src/space/milkyway.js';
import { mavisAt } from '../src/space/authored.js';
import { mw1Start, stationIn, stationsIn, baseIn, basesIn } from '../src/space/ports.js';
import { missionSeconds } from '../src/sim/clock.js';
import { systemScene, advance, orbitOffset, orbitAngle, v3 } from '../src/flight/world3d.js';
import { ringOf, ringDensity, sitesIn } from '../src/flight/rings.js';
import { ringProfile, ringGeom } from '../src/render/celestial.js';
import { beltClusters } from '../src/flight/belts.js';
import { board } from '../src/flight/missions.js';
import { poisIn } from '../src/flight/poi.js';
import { systemTree, bodyFacts } from '../src/flight/sysmap.js';

const sp = data.space, SOL = 'real:sol';
const sys = getSystem(MW1_SEED, SOL, sp);
const D2R = Math.PI / 180, AU = LS_PER_AU, YEAR = 365.25 * 86400;
const len = (p) => Math.hypot(p.x, p.y, p.z || 0);
const lonDeg = (p) => ((Math.atan2(p.y, p.x) / D2R) + 360) % 360;

test('Sol is made by hand in the Milky Way: its Sun, its planets, its ports; generated without its data', () => {
  assert.ok(authoredSystemAt(MW1_SEED, SOL, sp));
  assert.equal(sys.authored, 'sol');
  assert.equal(sys.name, 'Sol');
  assert.equal(sys.star.name, 'Sun');
  assert.equal(sys.star.cls, 'G');
  assert.deepEqual(sys.pos, [0, 0, 0]);
  for (const id of ['mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune']) assert.equal(sys.byId[id].class, 'planet', id);
  for (const id of ['ceres', 'pluto', 'eris', 'haumea', 'makemake']) assert.equal(sys.byId[id].class, 'dwarf', id);
  assert.equal(sys.byId.jupiter.radiusKm, 69911);
  assert.equal(sys.byId.luna.name, 'Moon');
  // without the Solar System's data, Sol is a generated system as any star's
  const bare = { ...sp };
  delete bare.sol;
  assert.ok(!authoredSystemAt(MW1_SEED, SOL, bare));
  const gen = generateSystem(MW1_SEED, SOL, bare);
  assert.ok(!gen.authored && gen.bodies.every((b) => !b.orbit));
  // nor in the old galaxy, whose ids are cells
  assert.ok(!authoredSystemAt(fresh('sol-legacy').space.galaxySeed, SOL, sp));
});

test('every body has the fields the generated ones have, of the same kinds', () => {
  const legacy = fresh('sol-fields');
  let gen = getSystem(legacy.space.galaxySeed, legacy.space.systemId, sp);
  for (let k = 0; !gen.bodies.some((b) => b.kind === 'moon') || !gen.bodies.some((b) => b.kind === 'belt'); k++) {
    // (a generated system with a moon and a belt to compare with)
    const s = fresh(`sol-fields-${k}`);
    gen = getSystem(s.space.galaxySeed, s.space.systemId, sp);
    if (k > 60) break;
  }
  const kinds = (b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v === null ? 'null' : typeof v]));
  const like = { planet: gen.bodies.find((b) => b.kind === 'planet'), moon: gen.bodies.find((b) => b.kind === 'moon') || gen.bodies.find((b) => b.kind === 'planet'), belt: gen.bodies.find((b) => b.kind === 'belt') };
  for (const b of sys.bodies) {
    const ref = like[b.kind];
    assert.ok(ref, `a generated ${b.kind} to compare ${b.id} with`);
    const want = kinds(ref), got = kinds(b);
    for (const [k, t] of Object.entries(want)) assert.equal(got[k], t, `${b.id}.${k}`);
    assert.ok(typeof b.signals.bio === 'number' && typeof b.signals.geo === 'number', b.id);
    if (b.kind !== 'belt') {
      for (const k of ['a', 'period', 'radius', 'radiusKm', 'mass', 'gravity', 'tempK', 'phase0', 'hue', 'beauty', 'rarity']) assert.ok(Number.isFinite(b[k]), `${b.id}.${k}`);
      assert.ok(b.period > 0 && b.radius > 0, b.id);
    }
  }
  for (const k of Object.keys(gen.star)) if (k !== 'variant' && k !== 'spinS' && k !== 'companion') assert.ok(k in sys.star, `star.${k}`);
  assert.equal(sys.byId === undefined, false);
  for (const b of sys.bodies) assert.equal(sys.byId[b.id], b);
});

test('ids are stable, unique and none the flight keeps for itself', () => {
  const again = solSystem(starById(MW1_SEED, SOL, sp), { ...sp, sol: structuredClone(sp.sol) });
  assert.notEqual(again, sys, 'built afresh');
  assert.deepEqual(again.bodies.map((b) => b.id), sys.bodies.map((b) => b.id));
  const ids = sys.bodies.map((b) => b.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const id of ids) {
    assert.ok(!RESERVED_IDS.includes(id), id);
    assert.ok(!/^(npc|f|loot|fauna|belt|res|spire|mission|stn|base|poi|cz|sc|rock):/.test(id), id);
    assert.ok(/^[a-z0-9-]+$/.test(id), id);
  }
  assert.ok(!ids.includes('moon'), "the Moon's id isn't the word for a moon");
  // the same positions from a fresh build
  const mt = sys.startMt + 12345;
  for (const id of ['earth', 'luna', 'halley', 'triton']) assert.deepEqual(bodyPos(again, id, mt), bodyPos(sys, id, mt));
});

test("Kepler's equation is solved to the last digit, out to Hale-Bopp's eccentricity", () => {
  for (const e of [0, 0.0167, 0.2, 0.5, 0.9, 0.967, 0.995, 0.9999]) {
    for (let k = -40; k <= 40; k++) {
      const M = (k / 40) * 7.3 + 0.001 * k * k;
      const E = keplerE(M, e);
      assert.ok(Math.abs(E - e * Math.sin(E) - M) < 1e-9, `e ${e}, M ${M}: residual ${E - e * Math.sin(E) - M}`);
    }
  }
  const hb = sys.byId['hale-bopp'];
  assert.ok(hb.orbit.e > 0.995);
  for (let i = 0; i < 50; i++) { const p = keplerXYZ(hb.orbit, sys.startMt + i * 3.3e9); assert.ok(p.every(Number.isFinite)); }
});

test("Earth stays between perihelion and aphelion (0.983 to 1.017 AU) through a year, and its year is a year", () => {
  const e = sys.byId.earth;
  let lo = Infinity, hi = 0;
  for (let d = 0; d <= 366; d += 0.5) { const r = len(bodyPos(sys, 'earth', sys.startMt + d * 86400)) / AU; lo = Math.min(lo, r); hi = Math.max(hi, r); }
  assert.ok(lo >= 0.982 && lo < 0.9845, `perihelion ${lo}`);
  assert.ok(hi <= 1.0175 && hi > 1.0155, `aphelion ${hi}`);
  assert.ok(Math.abs(e.period / 86400 - 365.256) < 0.01);
});

test('positions repeat each period: a planet round the Sun, a comet, a moon round its world', () => {
  for (const id of ['mercury', 'earth', 'jupiter', 'halley', 'sedna', 'luna', 'triton', 'nereid', 'charon']) {
    const b = sys.byId[id];
    for (const t of [sys.startMt, sys.startMt + 0.37 * b.period]) {
      const p = bodyPos(sys, id, t), q = bodyPos(sys, id, t + b.period), w = len(p);
      // (round its parent: the parent has moved on, so compare the offsets)
      const P = b.parent === 'star' ? { x: 0, y: 0, z: 0 } : bodyPos(sys, b.parent, t), Q = b.parent === 'star' ? P : bodyPos(sys, b.parent, t + b.period);
      const d = Math.hypot(p.x - P.x - (q.x - Q.x), p.y - P.y - (q.y - Q.y), (p.z || 0) - (P.z || 0) - ((q.z || 0) - (Q.z || 0)));
      assert.ok(d < 1e-6 * Math.max(1, w), `${id}: off by ${d} Ls`);
    }
  }
});

test('the planets stand where they really are on 2026-12-06, when a career begins', () => {
  const { startMt, epochMt } = solEpochMt(sp.sol);
  assert.equal(startMt, missionSeconds(fresh('sol-epoch')));
  assert.equal(startMt - epochMt, (Date.UTC(2026, 11, 6, 5, 24) - Date.UTC(2000, 0, 1, 12)) / 1000);
  // heliocentric ecliptic longitudes that day (from the Sun's longitude, and the oppositions round it)
  const near = (id, deg, tol) => { const l = lonDeg(bodyPos(sys, id, startMt)), d = Math.abs(((l - deg + 540) % 360) - 180); assert.ok(d < tol, `${id} at ${l.toFixed(1)}°, not ${deg}°`); };
  near('earth', 74.1, 1.5);
  near('jupiter', 135.8, 2.5);
  near('saturn', 13, 2.5);
  near('mars', 116, 4);
  near('neptune', 2.5, 2.5);
  // the Moon three days before the new moon of 2026-12-09: a waning crescent, 30 to 45° from the Sun
  const E = bodyPos(sys, 'earth', startMt), M = bodyPos(sys, 'luna', startMt);
  const toSun = v3.norm([-E.x, -E.y, -E.z]), toMoon = v3.norm([M.x - E.x, M.y - E.y, M.z - E.z]);
  const el = Math.acos(v3.dot(toSun, toMoon)) / D2R;
  assert.ok(el > 25 && el < 45, `the Moon ${el.toFixed(1)}° from the Sun`);
});

test("orbits' tilts: the Moon's to the ecliptic, Triton's backward round Neptune, the irregular moons'", () => {
  const ecl = [0, 0, 1];
  const incl = (id, ref) => Math.acos(v3.dot(sys.byId[id].orbit.N, ref)) / D2R;
  assert.ok(Math.abs(incl('luna', ecl) - 5.145) < 0.01);
  assert.ok(Math.abs(incl('triton', sys.byId.neptune.pole) - 156.885) < 0.01, 'Triton to Neptune\'s equator');
  assert.ok(v3.dot(sys.byId.triton.orbit.N, sys.byId.neptune.pole) < 0, 'Triton goes round backward');
  assert.ok(Math.abs(incl('io', sys.byId.jupiter.pole) - 0.05) < 0.01);
  assert.ok(Math.abs(incl('phoebe', ecl) - 175.3) < 0.01, 'an irregular moon, to the ecliptic');
  // Triton's motion, in the scene: round Neptune against its turning
  const sc = systemScene(MW1_SEED, SOL, sp, sys.startMt), T = sc.byId.triton;
  const r0 = orbitOffset(T, sys.startMt), r1 = orbitOffset(T, sys.startMt + 600);
  assert.ok(v3.dot(v3.cross(r0, v3.sub(r1, r0)), sc.byId.neptune.axis) < 0);
  assert.ok(sys.byId.triton.period > 0, 'its period positive: the inclination alone makes it retrograde');
});

test('poles and turning: Venus and Uranus backward about their IAU poles, Earth tipped 23.44°, Saturn 26.7°', () => {
  const sc = systemScene(MW1_SEED, SOL, sp, sys.startMt);
  const tilt = (id) => Math.acos(v3.dot(sc.byId[id].axis, sys.byId[id].orbit.N)) / D2R;
  assert.ok(sc.byId.venus.period < 0 && sc.byId.venus.axis[2] > 0, 'Venus: north up, turning backward');
  assert.ok(Math.abs(tilt('venus') - 2.64) < 0.05);
  assert.ok(sc.byId.uranus.period < 0 && Math.abs(tilt('uranus') - 82.23) < 0.05);
  assert.ok(sc.byId.earth.period > 0 && Math.abs(tilt('earth') - 23.44) < 0.02);
  assert.ok(Math.abs(Math.acos(sc.byId.earth.axis[2]) / D2R - 23.4393) < 0.01, "Earth's pole is the equator's");
  assert.ok(Math.abs(tilt('saturn') - 26.73) < 0.1);
  // Earth's prime meridian where the IAU has it at J2000 (190.147° east of the equinox's node, at right ascension 90°)
  const e = sc.byId.earth;
  advance(sc, sys.epochMt);
  const W = ((e.spin / D2R) % 360 + 360) % 360;
  assert.ok(Math.abs(W - 190.147) < 1e-6, `W ${W}`);
  assert.ok(v3.len(v3.sub(e.basis[0], eqToEcl([0, 1, 0]))) < 1e-9);
  // Hyperion tumbles: a nominal period, never a NaN
  advance(sc, sys.startMt);
  assert.ok(Number.isFinite(sc.byId.hyperion.spin) && sys.byId.hyperion.chaotic);
});

test('a locked moon keeps its face to its world: the Moon over a month', () => {
  const sc = systemScene(MW1_SEED, SOL, sp, sys.startMt), m = sc.byId.luna, E = sc.byId.earth;
  for (let d = 0; d < 30; d += 1.5) {
    advance(sc, sys.startMt + d * 86400);
    const lon0 = v3.add(v3.mul(m.basis[0], Math.cos(m.spin)), v3.mul(m.basis[1], Math.sin(m.spin)));
    const off = Math.acos(v3.dot(lon0, v3.norm(v3.sub(E.c, m.c)))) / D2R;
    assert.ok(off < 8, `day ${d}: its prime meridian ${off.toFixed(1)}° off Earth (libration, under 8°)`);
  }
});

test('systemScene and advance are finite for every body, on every orbit, for decades', () => {
  const sc = systemScene(MW1_SEED, SOL, sp, sys.startMt);
  assert.equal(sc.bodies.length, sys.bodies.filter((b) => b.kind !== 'belt').length + 1);
  assert.equal(sc.star.name, 'Sun');
  for (const mt of [sys.startMt, sys.startMt + 1e5, sys.startMt + 30 * YEAR, sys.epochMt, 0]) {
    advance(sc, mt);
    for (const b of sc.bodies) {
      for (const v of [...b.c, b.spin, ...b.axis, ...b.basis.flat()]) assert.ok(Number.isFinite(v), `${b.id} at ${mt}`);
      if (b.orbit) { const q = orbitAngle(b, mt); assert.ok(Number.isFinite(q)); assert.ok(orbitOffset(b, mt, q + 1).every(Number.isFinite)); }
    }
  }
  // the scene agrees with bodyPos (km and Ls)
  advance(sc, sys.startMt);
  for (const id of ['mars', 'titan', 'charon']) { const p = bodyPos(sys, id, sys.startMt); assert.ok(v3.len(v3.sub(sc.byId[id].c, [p.x * KM_PER_LS, p.y * KM_PER_LS, p.z * KM_PER_LS])) < 1e-3); }
});

test("Saturn's rings by their bands in km: the B ring, the Cassini Division, the Encke Gap; the others' rings", () => {
  const R = sys.byId.saturn.ring, band = (n) => R.bands.find((b) => b.name === n);
  assert.deepEqual([band('B ring').innerKm, band('B ring').outerKm], [92000, 117580]);
  assert.deepEqual([band('Cassini Division').innerKm, band('Cassini Division').outerKm], [117580, 122170]);
  assert.deepEqual([band('A ring').innerKm, band('A ring').outerKm], [122170, 136775]);
  const encke = R.gaps.find((g) => g.name === 'Encke Gap');
  assert.deepEqual([encke.innerKm, encke.outerKm], [133423, 133745]);
  assert.ok(band('B ring').tau > band('A ring').tau && band('A ring').tau > band('C ring').tau);
  assert.equal(R.sheetKm, 140680, 'the visible sheet out to the F ring, not the E ring');
  for (const id of ['jupiter', 'uranus', 'neptune', 'haumea', 'chariklo', 'quaoar']) assert.ok(sys.byId[id].rings && sys.byId[id].ring.bands.length, id);
  // one profile for every view of them: bright in B, dark in the Cassini Division, empty in the Encke Gap
  const sc = systemScene(MW1_SEED, SOL, sp, sys.startMt), sat = sc.byId.saturn, G = ringGeom(sat.b, sc.texSeed), x = (km) => km / sat.R;
  assert.ok(ringProfile(G, x(105000)) > 0.7 && ringProfile(G, x(120000)) < 0.2 && ringProfile(G, x(133584)) === 0); // (its grain of ringlets up close: a quarter either way)
  const far = ringProfile(G, x(133584), 0.05); // (from afar a pixel 2,900 km across spans the gap and the A ring either side)
  assert.ok(far > 0.55 && far < 0.75, `the gap's share of the pixel: ${far}`);
  // the rocks: thick in B, none in the gap or the dusty G ring; the rings' sites in the bands, named for them
  const ring = ringOf(sc, sat);
  assert.ok(ringDensity(ring, 105000) > 0.8 && ringDensity(ring, 133584) === 0 && ringDensity(ring, 170000) === 0);
  assert.equal(ring.nameAt(105000), "Saturn's B ring");
  assert.equal(ring.nameAt(133600), "Saturn's Encke Gap");
  for (const s of sitesIn(sc, sat)) assert.ok(/^Saturn's [ABC] ring$/.test(s.where), s.where);
});

test("the belts: the main belt's families clear of the Kirkwood gaps, the Trojans 60° either side of Jupiter, the Oort cloud's near edge", () => {
  const sc = systemScene(MW1_SEED, SOL, sp, sys.startMt), cl = beltClusters(sc), AUKM = LS_PER_AU * KM_PER_LS;
  const of = (id) => cl.filter((c) => c.belt.id === id);
  const kirk = sys.byId['main-belt'].kirkwood.map((g) => g.a / LS_PER_AU);
  for (const c of of('main-belt')) { const r = v3.len(c.p) / AUKM; assert.ok(r > 2.06 && r < 3.27 && kirk.every((g) => Math.abs(g - r) > 0.03), `${c.name} at ${r.toFixed(3)} AU`); }
  const J = sc.byId.jupiter.c, ang = (p) => Math.acos(v3.dot(v3.norm([p[0], p[1], 0]), v3.norm([J[0], J[1], 0]))) / D2R;
  for (const c of of('trojans-l4')) assert.ok(ang(c.p) > 40 && ang(c.p) < 80 && v3.dot(v3.cross(J, c.p), [0, 0, 1]) > 0, `${c.name} ahead`);
  for (const c of of('trojans-l5')) assert.ok(ang(c.p) > 40 && ang(c.p) < 80 && v3.dot(v3.cross(J, c.p), [0, 0, 1]) < 0, `${c.name} behind`);
  assert.ok(of('hildas').some((c) => ang(c.p) > 170));
  for (const c of of('oort-cloud')) { const r = v3.len(c.p) / AUKM; assert.ok(r >= 2000 && r <= 5000, `${c.name} ${r}`); }
  assert.ok(of('kuiper-belt').some((c) => /Plutinos/.test(c.name)) && of('scattered-disc').length >= 3);
  assert.equal(of('near-earth').length + of('comets').length + of('centaurs').length, 0, 'the groups are headings, nothing to fly to');
  assert.ok(cl.every((c) => c.p.every(Number.isFinite) && c.id.startsWith('belt:')));
});

test("Sol's ports are placed by hand: stations round Earth, the Moon, Mars, Ganymede and Titan; settlements on the Moon and Mars", () => {
  const first = stationIn(MW1_SEED, SOL, sp);
  assert.equal(first.body, 'earth');
  assert.deepEqual(stationsIn(MW1_SEED, SOL, sp).map((s) => s.body), ['earth', 'luna', 'mars', 'ganymede', 'titan']);
  assert.deepEqual(basesIn(MW1_SEED, SOL, sp).map((b) => b.body), ['luna', 'mars']);
  assert.equal(baseIn(MW1_SEED, SOL, sp).body, 'luna');
  for (const p of [...stationsIn(MW1_SEED, SOL, sp), ...basesIn(MW1_SEED, SOL, sp)]) { assert.ok(p.id.startsWith(p.kind === 'base' ? 'base:real:sol:' : 'stn:real:sol:')); assert.equal(p.system, 'Sol'); }
  const sc = systemScene(MW1_SEED, SOL, sp, sys.startMt);
  assert.equal(sc.stations.length, 5);
  assert.equal(sc.station.name, first.name);
  const base = sc.bases.find((b) => b.bodyId === 'mars');
  assert.ok(Math.abs(base.lat - 18.38 * D2R) < 1e-9 && Math.abs(base.lon - 77.58 * D2R) < 1e-9, 'at its own latitude and longitude');
});

test('Mavis 1102 and a career start are never Sol', () => {
  const at = mavisAt(MW1_SEED, sp);
  assert.ok(at && at.systemId !== SOL && !at.systemId.startsWith('real:'));
  const st = mw1Start(MW1_SEED, sp);
  assert.ok(st && st.id !== SOL && !st.real);
});

test('the work and the signals leave the small bodies out', () => {
  const sc = systemScene(MW1_SEED, SOL, sp, sys.startMt), minor = new Set(sys.bodies.filter((b) => b.minor).map((b) => b.id));
  assert.ok(minor.has('apophis') && minor.has('halley') && minor.has('pan') && !minor.has('ceres') && !minor.has('titan'));
  for (const port of sc.stations) for (let k = 0; k < 12; k++) {
    for (const m of board(sc, port, sys.startMt + k * 6 * 3600)) for (const v of [m.body, m.target && m.target.bodyId, m.bodyId]) assert.ok(!v || !minor.has(v), `${m.kind} at ${v}`);
  }
  for (const q of poisIn(sc, MW1_SEED)) assert.ok(!minor.has(q.body), q.name);
});

test("the map hangs the small bodies under their belts and says each one's orbit and class", () => {
  const sc = systemScene(MW1_SEED, SOL, sp, sys.startMt), tree = systemTree(sc);
  const col = (id) => tree.cols.find((c) => (c.item && c.item.id) === id);
  assert.deepEqual(col('near-earth').kids.map((k) => k.id).sort(), ['apophis', 'bennu', 'eros', 'ryugu']);
  assert.ok(col('kuiper-belt').kids.some((k) => k.id === 'quaoar'));
  assert.ok(col('pluto') && col('ceres') && col('eris'), 'the dwarf planets keep columns of their own');
  assert.ok(!col('vesta') && col('main-belt').kids.some((k) => k.id === 'vesta'));
  const rows = Object.fromEntries(bodyFacts(sc, sc.byId.halley).rows);
  assert.equal(rows.CLASS, 'PERIODIC COMET');
  assert.equal(rows.ECCENTRICITY, '0.967');
  assert.ok(/AU$/.test(rows.PERIHELION) && /AU$/.test(rows.APHELION) && /162\.3 DEG/.test(rows.INCLINATION));
  assert.equal(Object.fromEntries(bodyFacts(sc, sc.byId.venus).rows).ROTATION, '243.0 D BACKWARD');
});

test("Sol's frame turns the galaxy's directions into its ecliptic: the galactic center and pole where the sky has them", () => {
  const F = sys.frame;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) assert.ok(Math.abs(v3.dot(F[i], F[j]) - (i === j ? 1 : 0)) < 1e-9);
  assert.deepEqual(F, solFrame());
  const gc = sysDir(sys, [1, 0, 0]), lon = lonDeg({ x: gc[0], y: gc[1] }), lat = Math.asin(gc[2]) / D2R;
  assert.ok(Math.abs(lon - 266.84) < 0.1 && Math.abs(lat + 5.54) < 0.1, `the center at ${lon}, ${lat}`);
  assert.ok(Math.abs(Math.asin(sysDir(sys, [0, 0, 1])[2]) / D2R - 29.81) < 0.1, 'the north galactic pole');
  // a catalog star's direction: Sirius, from its right ascension and declination, both ways round
  const s = fromRaDec(6.7525, -16.716, 1), d = sysDir(sys, s), want = raDecToEcl(6.7525 * 15, -16.716);
  assert.ok(v3.len(v3.sub(d, want)) < 1e-9);
  // a generated system's frame is the galaxy's
  const legacy = fresh('sol-frame'), g = getSystem(legacy.space.galaxySeed, legacy.space.systemId, sp);
  assert.deepEqual(sysDir(g, [0.6, 0.8, 0]), [0.6, 0.8, 0]);
});

test('legacy systems keep their circular orbits exactly', () => {
  const s = fresh('sol-legacy-orbits'), seed = s.space.galaxySeed, g = getSystem(seed, s.space.systemId, sp), mt = missionSeconds(s) + 4321;
  for (const b of g.bodies.filter((x) => x.kind !== 'belt')) {
    const p = bodyPos(g, b.id, mt);
    assert.ok(!('z' in p), 'flat, as it was');
    const ang = b.phase0 + (2 * Math.PI * mt) / b.period, P = b.parent === 'star' ? { x: 0, y: 0 } : bodyPos(g, b.parent, mt);
    assert.equal(p.x, P.x + b.a * Math.cos(ang));
    assert.equal(p.y, P.y + b.a * Math.sin(ang));
    assert.ok(!b.orbit && !b.pole && !b.class);
  }
  const sc = systemScene(seed, s.space.systemId, sp, mt);
  for (const b of sc.bodies) {
    assert.equal(b.spin, ((Math.PI * 2 * mt) / b.period) % (Math.PI * 2));
    assert.ok(!b.orbit || !b.orbit.kepler);
    if (b.kind === 'planet') assert.equal(b.c[2], 0);
  }
  assert.equal(sc.star.name, g.star.companion ? `${g.name} A` : g.name);
});
