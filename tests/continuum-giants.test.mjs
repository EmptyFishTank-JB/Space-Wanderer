// Giant stars (the owner, 2026-12-26; docs/DECISIONS.md): the catalog's giants at their published size (milkyway.js `star`,
// system.js realStar: their worlds moved out to keep their temperatures), the arrival's distance by the star's size and heat
// (arrival.js: six radii and 200,000 km for a star up to two of the Sun's radii as before, a giant closer in radii, never where the star
// heats a ship flying in sooner than ARRIVE.coolS seconds), the star's heat by its surface temperature (craft.js: σT⁴ (R/d)², the Sun's
// unchanged), the arrival without a cut at Betelgeuse, an old save inside a now-larger star moved out (savegame.js clearOfStar), and
// the card's giant face's numbers (giantstar.js) and the target panel's words (hud.js fitKind, kindLines).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem, generateSystem, realStar, lumOfRT, T_SUN, LS_PER_AU, REAL_INNER_RADII } from '../src/space/system.js';
import { CATALOG } from '../src/space/milkyway.js';
import { neighbors } from '../src/space/galaxy.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft, flyStep, starHeatIn, netStarHeat, scoopDepth, sunRadii, starTempK, toWorld } from '../src/flight/craft.js';
import { packSession, unpackSession, clearOfStar } from '../src/flight/savegame.js';
import { newMarks } from '../src/flight/waypoint.js';
import { newProfile } from '../src/flight/career.js';
import { skyFor } from '../src/render/sky.js';
import {
  ARRIVE, ARRIVE_THROTTLE, R_SUN_KM, arrivalRadii, arrivalDistance, arrivalPlacement, coolSeconds, heatSafeRadii,
  KM_PER_LY, beginJump, jumpTick, planArrival, commitArrival, toGalaxy, toSystem,
} from '../src/flight/continuum.js';
import { giantMode, GIANT, cardStarColors, giantPack, giantGlareK, giantCorona } from '../src/flight/giantstar.js';
import { fitKind, kindLines } from '../src/flight/hud.js';
import { textWidth } from '../src/render/gfx.js';
import { starKind } from '../src/flight/sysmap-star.js';

const space = data.space, SEED = MW1_SEED;
const scene = (id) => systemScene(SEED, id, space, 1e6);
const OLD = (R) => R * 6 + 2e5;
const REAL = { betelgeuse: [764, 3600], antares: [680, 3660], rigel: [78.9, 12100], deneb: [203, 8525], canopus: [71, 7400], aldebaran: [45.1, 3900], polaris: [37.5, 6015], arcturus: [25.4, 4286], capella: [11.98, 4970], pollux: [9.06, 4586] };
/** A spread of stars: the catalog's, and one of each kind the galaxy generates near Sol (a white dwarf, a neutron star, an O star, a red giant ...). */
const SAMPLE = (() => {
  const ids = CATALOG.filter((s) => s.key !== 'sagittarius-a').map((s) => `real:${s.key}`), seen = new Set();
  for (const c of neighbors(SEED, [300, 200, 0], 400, space)) {
    const t = getSystem(SEED, c.id, space).star.type;
    if (seen.has(t)) continue;
    seen.add(t); ids.push(c.id);
    if (seen.size > 16) break;
  }
  return ids;
})();
/** The heat as the game had it before (radius only): 3.5 radii in to 1.3, its cube. */
const oldHot = (d) => (d < 3.5 ? Math.min(1, Math.max(0, (3.5 - d) / 2.2)) : 0);

test('the catalog\'s giants have their published size, their luminosity Stefan-Boltzmann\'s, their label; other stars as they were', () => {
  for (const [k, [R, T]] of Object.entries(REAL)) {
    const s = getSystem(SEED, `real:${k}`, space).star;
    assert.ok(Math.abs(s.radiusSun - R) < 0.01, `${k}: ${s.radiusSun} R☉`);
    assert.equal(s.tempK, T, `${k}: ${s.tempK} K`);
    assert.ok(Math.abs(s.lum - lumOfRT(R, T)) / s.lum < 1e-9, `${k}: L = R² (T/T☉)⁴`);
    assert.ok(s.real && s.giant && !s.variant, `${k}: a catalog giant, no rare kind rolled over it`);
  }
  assert.equal(getSystem(SEED, 'real:betelgeuse', space).star.label, 'red supergiant');
  assert.equal(getSystem(SEED, 'real:rigel', space).star.label, 'blue supergiant');
  assert.equal(T_SUN, 5772);
  // (Betelgeuse's luminosity: about 88,000 Suns from its radius and temperature, inside the published 60,000 to 150,000)
  const L = getSystem(SEED, 'real:betelgeuse', space).star.lum;
  assert.ok(L > 6e4 && L < 1.5e5, `${L}`);
  // a catalog star with no published size is generated as before (Vega, Sirius's whole system is authored)
  assert.ok(!getSystem(SEED, 'real:vega', space).star.real);
});

test('realStar keeps the generated worlds\' ids, kinds and temperatures, moving each out by the root of the luminosity\'s change', () => {
  const id = neighbors(SEED, [0, 0, 0], 60, space).find((s) => !s.real && s.cls === 'M' && getSystem(SEED, s.id, space).bodies.filter((b) => b.parent === 'star').length >= 3).id;
  const was = generateSystem(SEED, id, space), now = generateSystem(SEED, id, space);
  const L0 = now.star.lum;
  realStar(now.star, now.bodies, { radiusSun: 764, tempK: 3600, massSun: 18, label: 'red supergiant' });
  assert.deepEqual(now.bodies.map((b) => [b.id, b.type, b.kind]), was.bodies.map((b) => [b.id, b.type, b.kind]), 'the same worlds, ids and kinds');
  const k = Math.sqrt(now.star.lum / L0), top = now.bodies.filter((b) => b.parent === 'star');
  const extra = Math.max(1, (REAL_INNER_RADII * now.star.radius) / (Math.min(...was.bodies.filter((b) => b.parent === 'star').map((b) => b.a)) * k));
  for (const b of top) {
    const o = was.byId[b.id];
    assert.ok(Math.abs(b.a / o.a - k * extra) < 1e-9 * k * extra, `${b.id} moved out by √(L/L0)`);
    if (extra === 1 && b.tempK != null) assert.equal(b.tempK, o.tempK, `${b.id} keeps its temperature`);
    // the same light where it is: L / a² the same (the temperature's flux), unless held out past the inner limit
    if (extra === 1) assert.ok(Math.abs(now.star.lum / b.a ** 2 - L0 / o.a ** 2) / (L0 / o.a ** 2) < 1e-9);
    assert.ok(b.a >= REAL_INNER_RADII * now.star.radius * (1 - 1e-9), `${b.id} at least ${REAL_INNER_RADII} radii out`);
  }
  // Betelgeuse's own worlds: hundreds to thousands of AU out (the owner keeps that), each still the temperature its kind was drawn at
  const B = getSystem(SEED, 'real:betelgeuse', space), au = B.bodies.filter((b) => b.parent === 'star').map((b) => b.a / LS_PER_AU);
  if (au.length) assert.ok(Math.min(...au) > 28 && Math.max(...au) < 2e4, `${au.map((a) => a.toFixed(0))}`);
  for (const b of B.bodies.filter((x) => x.parent === 'star' && x.tempK != null)) {
    const T = (278 * B.star.lum ** 0.25) / Math.sqrt(b.a / LS_PER_AU);
    assert.ok(Math.abs(T - b.tempK) <= 1.5, `${b.id}: ${b.tempK} K where its light gives ${T.toFixed(1)} K`);
  }
});

test('the arrival by size: up to two of the Sun\'s radii six radii and 200,000 km exactly, a giant closer in radii the bigger it is', () => {
  for (const rs of [0.00001, 0.01, 0.1, 0.5, 1, 1.5, 2]) { const R = rs * R_SUN_KM; assert.ok(Math.abs(arrivalRadii(R) * R - OLD(R)) < 1e-9 * OLD(R)); }
  let last = arrivalRadii(2 * R_SUN_KM);
  for (let rs = 2.5; rs < 2000; rs *= 1.25) { const n = arrivalRadii(rs * R_SUN_KM); assert.ok(n <= last + 1e-12, `monotonic at ${rs} R☉`); last = n; }
  assert.ok(Math.abs(arrivalRadii(764 * R_SUN_KM) - ARRIVE.bigRadii) < 1e-9);
  assert.ok(Math.abs(arrivalRadii(2000 * R_SUN_KM) - ARRIVE.bigRadii) < 1e-12, 'and past it');
  assert.ok(Math.abs(arrivalRadii(2.0001 * R_SUN_KM) - arrivalRadii(2 * R_SUN_KM)) < 1e-4, 'no step at two radii');
  // every star a heat-safe arrival allows: as before, exactly (the placement too: 0.4 radii up)
  let n = 0;
  for (const id of SAMPLE) {
    const sc = scene(id), R = sc.star.R;
    if (R / R_SUN_KM > ARRIVE.smallSun || coolSeconds(sc.star, OLD(R) / R) < ARRIVE.coolS) continue;
    assert.equal(arrivalDistance(sc), OLD(R), id);
    const P = arrivalPlacement(sc, [1, 0, 0]).p;
    assert.deepEqual(P, v3.add(v3.mul([1, 0, 0], OLD(R)), [0, 0, R * 0.4]), `${id}: placed as before`);
    n++;
  }
  assert.ok(n >= 25, `${n} stars as before`);
});

test('the arrival is never inside the star, its push or its emergency drop, a giant\'s inside its innermost world\'s orbit; it is deterministic', () => {
  for (const id of SAMPLE) {
    const sc = scene(id), R = sc.star.R, D = arrivalDistance(sc), P = arrivalPlacement(sc, v3.norm([0.3, -0.8, 0.2])).p;
    assert.ok(D >= R * ARRIVE.minRadii && v3.len(P) > R * 1.3 * 1.05, `${id}: ${(D / R).toFixed(2)} radii`);
    assert.equal(arrivalDistance(scene(id)), D, `${id}: the same every time`);
    if (R / R_SUN_KM > ARRIVE.smallSun) {
      const top = sc.sys.bodies.filter((b) => b.parent === 'star' && b.a > 0);
      if (top.length && D > R * Math.max(ARRIVE.minRadii, heatSafeRadii(sc.star)) * 1.0001) assert.ok(D < Math.min(...top.map((b) => b.a)) * 299792, `${id}: inside its worlds`);
    }
  }
  // the giants: Betelgeuse and Antares wall to wall (their discs as wide as the default lens, 71.6 degrees, or near it), the others bigger than before
  const disc = (id) => { const sc = scene(id), P = arrivalPlacement(sc, [1, 0, 0]).p; return (2 * Math.asin(sc.star.R / v3.len(P)) * 180) / Math.PI; };
  assert.ok(disc('real:betelgeuse') > 68 && disc('real:betelgeuse') < 80, `Betelgeuse ${disc('real:betelgeuse')}°`);
  assert.ok(disc('real:antares') > 68, `Antares ${disc('real:antares')}°`);
  for (const k of ['aldebaran', 'arcturus', 'canopus', 'polaris', 'deneb']) assert.ok(disc(`real:${k}`) > 19.5, `${k} ${disc(`real:${k}`)}° (was 19.2)`);
  // Rigel, hot: farther out than six radii, its heat's limit
  const rg = scene('real:rigel');
  assert.ok(arrivalDistance(rg) > OLD(rg.star.R) && Math.abs(arrivalDistance(rg) / rg.star.R - heatSafeRadii(rg.star)) < 1e-9);
});

test('the star\'s heat by its surface temperature: the Sun\'s unchanged, a red supergiant gentler, a blue one harsher; the scoop by the same light', () => {
  const sun = { tempK: 5772 }, betel = { b: { tempK: 3600 } }, rigel = { b: { tempK: 12100 } };
  for (let d = 1.15; d < 6; d += 0.01) {
    assert.ok(Math.abs(starHeatIn(sun, d) - 0.055 * oldHot(d) ** 3) < 1e-15, `the Sun at ${d.toFixed(2)} radii: as before`);
    assert.ok(Math.abs(scoopDepth(sun, d) - oldHot(d)) < 1e-15);
    assert.ok(starHeatIn(betel, d) <= starHeatIn(sun, d) && starHeatIn(rigel, d) >= starHeatIn(sun, d));
    assert.equal(scoopDepth(betel, d), oldHot(d), 'a cool star scooped where it always was');
    assert.ok(scoopDepth(rigel, d) >= oldHot(d), 'a hot one from farther out');
  }
  // a scene with no temperature heats as always; a black hole (0 K) not at all
  assert.equal(starTempK({}), 5772); assert.equal(starHeatIn({ b: { tempK: 0 } }, 1.2), 0); assert.equal(scoopDepth({ b: { tempK: 0 } }, 1.2), 0);
  // the flux is σT⁴ (R/d)²: the same Sun-equivalent distance for the same flux
  for (const T of [3000, 5772, 9000, 30000]) for (const d of [1.2, 3, 10]) { const de = sunRadii({ tempK: T }, d); assert.ok(Math.abs((T / 5772) ** 4 / d ** 2 - 1 / de ** 2) < 1e-12 / de ** 2); }
  assert.ok(netStarHeat(betel, 1.15) < 0, 'Betelgeuse never heats a ship outside its push');
  assert.ok(netStarHeat(rigel, 6) > 0, 'Rigel heats it six radii out');
  assert.ok(starHeatIn(rigel, 1.3) > 10 * starHeatIn(sun, 1.3), 'and far harder close in');
  // the real stars: the Sun heats from 1.95 radii in, as it always did
  const s = scene('real:sol').star;
  assert.ok(netStarHeat(s, 1.96) <= 0 && netStarHeat(s, 1.94) > 0);
});

test('no heat on arrival: dropped where a jump drops it, flying straight at the star at 30%, the ship stays cool for ARRIVE.coolS seconds', () => {
  for (const id of ['real:sol', 'real:betelgeuse', 'real:antares', 'real:rigel', 'real:deneb', 'real:canopus', 'real:aldebaran', 'real:arcturus', 'real:polaris', 'real:proxima', 'real:van-maanen', 'real:sirius', ...SAMPLE.filter((x) => x.startsWith('mw1:'))]) {
    const sc = scene(id); sc.t = 0;
    const pl = arrivalPlacement(sc, v3.norm([0.6, 0.7, 0.1]));
    const c = makeCraft('ship', pl.p, v3.norm(v3.mul(pl.p, -1)), [0, 0, 1]);
    Object.assign(c, { fr: { kind: 'star' }, mode: 'gravity', sc: 30, throttle: ARRIVE_THROTTLE, fuel: 0.6, heat: 0 });
    let worst = 0;
    for (let t = 0; t < ARRIVE.coolS && c.mode === 'gravity'; t += 0.1) { flyStep(sc, c, { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 }, 0.1); worst = Math.max(worst, c.heat || 0); }
    assert.ok(worst < 0.02, `${id}: heat ${worst.toFixed(3)} within ${ARRIVE.coolS} s`);
    assert.ok(v3.len(toWorld(sc, c.fr, c.p)) > sc.star.R * 1.15, `${id}: still outside the star`);
  }
});

test('no cut at Betelgeuse: the attitude the same either side of the switch, the star where the plan put it, 1.7 radii out', () => {
  const sol = getSystem(SEED, 'real:sol', space), MT = sol.startMt, sc = systemScene(SEED, 'real:sol', space, MT); sc.t = 0;
  const dst = getSystem(SEED, 'real:betelgeuse', space), dir = toSystem(sol, v3.norm(v3.sub(dst.pos, sol.pos)));
  const ship = makeCraft('ship', [1.6e8, 2e7, 1e6], dir, [0, 0, 1]); ship.mode = 'gravity'; ship.fuel = 0.9;
  ship.jumpTo = { id: dst.id, name: dst.name, fuel: 0.2, cls: dst.star.cls, dir };
  const session = { seed: SEED, scene: sc, systemId: 'real:sol', mt0: MT, t: 0, ship, skiff: null, rover: null, suit: null, target: 'star', views: { ship: 'bridge' },
    comms: [], traffic: [], phases: {}, at: null, fighters: [], beams: [], booms: [], diverted: new Set(), calm: 0, scT: 0, interdict: null, loot: [], marks: newMarks(), sky: skyFor(SEED, sol, space) };
  ship.fuel -= 0.2; ship.mode = 'hyper'; ship.hyperT = 0;
  const pre = packSession(session, { flying: 'ship', savedAt: 1 });
  beginJump(session, { toSystemId: dst.id, from: sol, to: { id: dst.id, pos: dst.pos, name: dst.name, cls: dst.star.cls }, pre, fromMode: 'gravity', preFuel: 0.9, fuelCost: 0.2, startOff: toGalaxy(sol, ship.p).map((v) => v / KM_PER_LY) });
  let before = null, plan = null;
  while (session.jump) {
    const r = jumpTick(session, 1 / 60, { space, worlds: false });
    if (r.arrive) { before = { f: toGalaxy(session.scene.sys, ship.f), u: toGalaxy(session.scene.sys, ship.u) }; plan = planArrival(session); commitArrival(session, newProfile(), plan); }
  }
  const S = session.scene, R = S.star.R;
  assert.equal(session.systemId, 'real:betelgeuse');
  const ang = (a, b) => Math.acos(Math.min(1, v3.dot(v3.norm(a), v3.norm(b)))) * 180 / Math.PI;
  assert.ok(ang(before.f, toGalaxy(S.sys, ship.f)) < 1e-6 && ang(before.u, toGalaxy(S.sys, ship.u)) < 1e-6, 'no turn');
  assert.deepEqual(ship.p, plan.ship.p);
  // the trip's camera ends where the ship is: the star ahead in the same direction the scene draws it from there
  const end = toGalaxy(S.sys, ship.p).map((v) => v / KM_PER_LY);
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(end[i] - plan.endOff[i]) < 1e-15 + Math.abs(end[i]) * 1e-12);
  const n = v3.len(ship.p) / R;
  assert.ok(n > 1.69 && n < 1.75, `${n.toFixed(3)} radii`);
  assert.equal(ship.throttle, ARRIVE_THROTTLE);
  assert.ok(netStarHeat(S.star, n) < 0, 'and cool there');
});

test('an old save inside a star that is larger now is moved back out to where a jump drops a ship; anything else is left as it was', () => {
  const sc = scene('real:betelgeuse'), R = sc.star.R;
  const c = { fr: { kind: 'star' }, p: [R * 0.003, R * 0.001, 0], v: [5, 0, 0], sc: 900, mode: 'gravity' };
  assert.equal(clearOfStar(sc, c), true);
  assert.ok(Math.abs(v3.len(c.p) - arrivalDistance(sc)) < 1e-6 * R && c.p[0] > 0 && c.p[1] > 0, 'out along the same line');
  assert.deepEqual(c.v, [0, 0, 0]); assert.equal(c.sc, 30);
  const far = { fr: { kind: 'star' }, p: [R * 3, 0, 0], v: [1, 0, 0] }, body = { fr: { kind: 'body', id: 'p0' }, p: [1, 2, 3] };
  assert.equal(clearOfStar(sc, far), false); assert.deepEqual(far.p, [R * 3, 0, 0]);
  assert.equal(clearOfStar(sc, body), false); assert.deepEqual(body.p, [1, 2, 3]);
  // through the loader: a ship saved near the dwarf Betelgeuse was (6 of its 0.39 R☉ radii and 200,000 km out) comes back outside the real one
  const ship = makeCraft('ship', [1.83e6, 0.3e6, 0], [1, 0, 0], [0, 0, 1]); ship.mode = 'gravity'; ship.fuel = 0.5;
  const s0 = { seed: SEED, scene: sc, systemId: 'real:betelgeuse', mt0: 1e6, t: 0, ship, skiff: null, rover: null, suit: null, target: 'star', views: { ship: 'bridge' }, comms: [], traffic: [], phases: {}, at: null, fighters: [], beams: [], booms: [], diverted: new Set(), calm: 0, scT: 0, interdict: null, loot: [], marks: newMarks() };
  const back = unpackSession(JSON.parse(JSON.stringify(packSession(s0, { flying: 'ship', savedAt: 1 }))), space);
  assert.ok(v3.len(back.ship.p) >= R * ARRIVE.minRadii, `${(v3.len(back.ship.p) / R).toFixed(2)} radii`);
});

test('the card\'s giant face: cool giants get the cells, a red supergiant its envelope and a weaker glare; hot stars their own white; the Sun as it was', () => {
  const st = (id) => scene(id).star;
  assert.equal(giantMode(st('real:betelgeuse')), GIANT.SUPER); assert.equal(giantMode(st('real:antares')), GIANT.SUPER);
  assert.equal(giantMode(st('real:aldebaran')), GIANT.COOL); assert.equal(giantMode(st('real:arcturus')), GIANT.COOL);
  for (const id of ['real:rigel', 'real:deneb', 'real:sol', 'real:proxima']) assert.equal(giantMode(st(id)), GIANT.NONE, id);
  assert.equal(starKind(st('real:betelgeuse')), 'giant'); assert.equal(starKind(st('real:rigel')), 'star'); // (the system map's picture of it)
  assert.equal(cardStarColors(st('real:sol')), null, 'the Sun: the processor\'s colors');
  assert.deepEqual(giantPack(st('real:sol')), [[0, 0, 1, 0], [0, 0, 0, 0]], 'and its face, the warm lift kept');
  const dn = cardStarColors(st('real:deneb'));
  assert.ok(dn && dn.hot[2] >= dn.hot[0] * 0.9 && dn.limb[2] >= dn.limb[0] * 0.8 && dn.warm === 0, `Deneb reads white: ${dn.hot.map(Math.round)} / ${dn.limb.map(Math.round)}`);
  const bt = cardStarColors(st('real:betelgeuse'));
  assert.ok(bt.hot[0] > bt.hot[1] && bt.hot[1] > bt.hot[2] && bt.limb[0] > 2 * bt.limb[1], 'Betelgeuse orange to a deep red limb');
  const P = giantPack(st('real:betelgeuse'));
  assert.equal(P[0][0], GIANT.SUPER); assert.ok(Math.abs(Math.hypot(...P[1].slice(0, 3)) - 1) < 1e-12, 'a bright side');
  assert.deepEqual(giantPack(st('real:betelgeuse')), P, 'deterministic');
  assert.equal(giantGlareK(st('real:betelgeuse'), 10), 1); assert.ok(giantGlareK(st('real:betelgeuse'), 300) < 0.3); assert.equal(giantGlareK(st('real:sol'), 300), 1);
  const C = { x: 1, y: 2, rad: 300, c: [255, 200, 150], a: 0.55 };
  assert.notDeepEqual(giantCorona(C, st('real:betelgeuse')), C); assert.equal(giantCorona(C, st('real:sol')), C);
});

test('the target panel keeps what kind a star is whole: "RED SUPERGIANT", not "RED"', () => {
  assert.equal(fitKind('M class star · red supergiant', 40), 'M CLASS STAR · RED SUPERGIANT');
  assert.equal(fitKind('M class star · red supergiant', 15), 'RED SUPERGIANT');
  assert.deepEqual(kindLines('M class star · red supergiant', 15), ['M CLASS STAR', 'RED SUPERGIANT']);
  const L = kindLines('A class star · white supergiant', 52, 2, textWidth);
  assert.ok(L.join(' ').includes('SUPERGIANT') && L.every((l) => textWidth(l) <= 52), `${L}`);
  assert.equal(fitKind('K class star · orange dwarf', 12), 'ORANGE DWARF');
});
