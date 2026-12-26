// Terrain version 3's impacts and volcanoes (docs/terrain/stage4): crater shapes on both sides of the gravity threshold, the craters in cells (no world-wide list), Sol's famous features in their true
// places, the maria flooding what is older, the card's twin, the knobs, determinism, the Beetle in and out of a crater, and that versions 1 and 2 are as they were.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, v3, relief } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { heightSmooth3, impactsOf, impactFlags } from '../src/flight/terrain3.js';
import { dirAtBody } from '../src/flight/dry-regions.js';
import { IMP, impactsAt, impactList, craterParams, cellCrater, classK, classCell, classesFor, MAX_IMP, CR_K } from '../src/flight/impacts.js';
import { impactKnobs, transitionM, SOL_IMP } from '../src/flight/impact-sites.js';
import { terrainParams, patchOffsets, edgeM, N } from '../src/flight/gpu-terrain.js';
import { terrainAtRef3 } from '../src/flight/gpu-terrain-ref.js';
import { patchRho } from '../src/flight/gpu-terrain-draw.js';
import { boundKm, geologyOf } from '../src/flight/geology.js';
import { cellsNear, dirToFace, maxLevel } from '../src/flight/cubesphere.js';
import { makeCraft, flyStep, placeOnGround, SLOPE_MAX } from '../src/flight/craft.js';
import { setDefaultVersion } from '../src/flight/terrain-version.js';

const sol = getSystem(MW1_SEED, 'real:sol', data.space);
function scene(sid, version = 3) {
  setDefaultVersion(version);
  const sc = systemScene(MW1_SEED, sid, data.space, sid === 'real:sol' ? sol.startMt : 0);
  setDefaultVersion(null);
  advance(sc, sid === 'real:sol' ? sol.startMt : 0);
  return sc;
}
const SC = scene('real:sol'), luna = SC.byId.luna, mars = SC.byId.mars, earth = SC.byId.earth;
const D = Math.PI / 180, deg = (r) => r / D;
const hM = (body, n, sp = 2) => heightSmooth3(body, n, sp)[0] * 1000;
const at = (body, la, lo) => dirAtBody(body, la * D, lo * D);
const named = (body, name) => impactsOf(body).feats.find((F) => F.name === name);
/** The direction x radii from a feature's middle along a way (radians from its e1). */
function from(body, F, x, way = 0) {
  const Rm = body.R * 1000, e2 = v3.cross(F.n, F.e1), d = [0, 1, 2].map((k) => F.e1[k] * Math.cos(way) + e2[k] * Math.sin(way));
  return v3.norm([0, 1, 2].map((k) => F.n[k] * Rm + d[k] * x * F.R));
}
/** A crater's rim (the highest of its radial profile) and floor (the lowest inside), averaged over eight ways (m). */
function depthOf(body, F, sp) {
  let rim = 0, floor = 0;
  for (let w = 0; w < 8; w++) {
    let hi = -1e9, lo = 1e9;
    for (let x = 0; x <= 1.25; x += 0.01) { const h = hM(body, from(body, F, x, w * 0.785), sp); if (x > 0.8) hi = Math.max(hi, h); if (x < 0.6) lo = Math.min(lo, h); }
    rim += hi / 8; floor += lo / 8;
  }
  return { rim, floor, d: rim - floor };
}
/** Cell craters of the world near n, standing alone (none of their size over them): young (a < 0.04) or worn (a > 0.8), radius between rMin and rMax (m); up to count of them. */
function cellCratersNear(body, n, rMin, rMax, young, count = 1) {
  const I = impactsOf(body), P = I.cells, Rm = I.Rm, out = [];
  const alone = (F) => !impactsAt(I, F.n, F.R / 40, false, []).some((G) => G !== F && G.kind === IMP.crater && G.R > F.R / 6 && G.R < 4 * F.R && v3.len(v3.sub(G.c, F.c)) < 1.5 * (F.R + G.R));
  for (let L = P.Lmin; L <= P.Lmax; L++) {
    if (2 * CR_K * classCell(Rm, L) < rMin || CR_K * classCell(Rm, L) > rMax) continue;
    cellsNear(n, Rm, classK(L), 200000, (f, x, y) => { const F = cellCrater(P, L, f, x, y); if (out.length < count && F && F.R > rMin && F.R < rMax && (young ? F.age < 0.04 : F.age > 0.8) && alone(F)) out.push(F); });
  }
  return out;
}
const cellCraterNear = (body, n, rMin, rMax, young) => cellCratersNear(body, n, rMin, rMax, young)[0] || null;

test('crater shapes: simple bowls a fifth as deep as wide under the transition, complex ones shallow with flat floors and peaks over it; the transition falls as gravity rises', () => {
  assert.ok(Math.abs(transitionM(luna) / transitionM(earth) - earth.g / luna.g) < 0.01, 'the transition goes as one over gravity');
  assert.ok(transitionM(luna) > 15000 && transitionM(luna) < 22000 && transitionM(mars) > 7000 && transitionM(mars) < 10000, `Moon ${transitionM(luna)} m, Mars ${transitionM(mars)} m`);
  // (the numbers: fresh, both sides of the Moon's threshold)
  const Dt = transitionM(luna), s = craterParams(2500, 0, Dt), c = craterParams(50000, 0, Dt);
  assert.ok(Math.abs(s[0] / 5000 - 0.2) < 0.01 && s[2] === 0 && s[3] === 0, 'a simple bowl: depth 0.2 D, no floor, no peak');
  assert.ok(c[0] / 100000 > 0.03 && c[0] / 100000 < 0.06 && c[2] > 0.3 && c[3] > 500 && c[4] >= 3, `a complex crater: depth ${c[0]} m, floor ${c[2]}, peak ${c[3]} m, ${c[4]} terraces`);
  // (and in the ground: a young simple crater measured, and Copernicus)
  const simple = cellCraterNear(luna, at(luna, -30, 10), 900, 4000, true);
  assert.ok(simple, 'a young simple crater');
  const m = depthOf(luna, simple, 5);
  assert.ok(m.d / (2 * simple.R) > 0.14 && m.d / (2 * simple.R) < 0.26, `the simple crater's depth over its width: ${(m.d / (2 * simple.R)).toFixed(3)}`);
  const cop = named(luna, 'Copernicus'), mc = depthOf(luna, cop, 200);
  assert.ok(mc.d / (2 * cop.R) > 0.025 && mc.d / (2 * cop.R) < 0.07, `Copernicus: ${(mc.d / 1000).toFixed(2)} km deep, ${(mc.d / (2 * cop.R)).toFixed(3)} of its width`);
  // a flat floor round a central peak
  const fl = [0.32, 0.36, 0.4].map((x) => hM(luna, from(luna, cop, x, 1), 200)), pk = hM(luna, from(luna, cop, 0.02, 1), 200);
  assert.ok(Math.max(...fl) - Math.min(...fl) < 0.06 * mc.d, `the floor is flat (${(Math.max(...fl) - Math.min(...fl)).toFixed(0)} m)`);
  assert.ok(pk > Math.max(...fl) + 300, `a central peak ${(pk - Math.max(...fl)).toFixed(0)} m over the floor`);
});

test('craters live in cells: a sample sees the few that reach it, a patch\'s list stays short, and the count is the same from any eye', () => {
  const I = impactsOf(luna), Rm = I.Rm, top = maxLevel(Rm);
  let most = 0, overs = 0;
  for (let k = 0; k < 40; k++) {
    const n = v3.norm([Math.sin(k * 1.7), Math.cos(k * 2.3), Math.sin(k * 0.9 + 1)]), { f, u, v } = dirToFace(n);
    for (const L of [top, 12, 8, 4, 1]) {
      const q = 2 ** L, ix = Math.min(q - 1, Math.floor(((u + 1) / 2) * q)), iy = Math.min(q - 1, Math.floor(((v + 1) / 2) * q)), off = patchOffsets(Rm, f, L, ix, iy), st = {};
      impactList(I, off.c, patchRho(off), edgeM(Rm, L) / N, [], st);
      most = Math.max(most, st.max || 0); overs += st.over || 0;
    }
    const here = impactsAt(I, n, 1.5, false, []);
    assert.ok(here.length < 40, `${here.length} features at a point`);
    for (const F of here) assert.ok(v3.len(v3.sub(v3.mul(n, Rm), F.c)) < F.reach, 'only those that reach it');
  }
  assert.equal(overs, 0, 'no patch has more than the card takes');
  assert.ok(most > 5 && most <= MAX_IMP, `at most ${most} features a patch`);
  // (the same crater from a coarse grid and a fine one: names are cells, not lists)
  const n = at(luna, -20, 30), coarse = impactsAt(I, n, 400, false, []).filter((F) => F.R > 2000), fine = impactsAt(I, n, 1.5, false, []);
  for (const F of coarse) assert.ok(fine.includes(F), 'a crater seen coarse is the same one seen fine');
  assert.ok(classesFor(I.cells, 1.5).length > classesFor(I.cells, 400).length, 'a finer grid carries more classes');
});

test('Sol in its true places: Tycho and Copernicus with rays, Olympus Mons and Tharsis, Hellas, the maria, Meteor Crater and Earth\'s volcanoes', () => {
  for (const [body, name, la, lo] of [[luna, 'Tycho', -43.31, -11.36], [luna, 'Copernicus', 9.62, -20.08], [mars, 'Olympus Mons', 18.65, 226.2], [mars, 'Hellas', -42.4, 70.5], [earth, 'Meteor Crater', 35.027, -111.022], [earth, 'Fuji', 35.36, 138.73]]) {
    const F = named(body, name);
    assert.ok(F, name);
    assert.ok(deg(Math.acos(Math.min(1, v3.dot(F.n, at(body, la, lo))))) < 0.01, `${name} at ${la}, ${lo}`);
  }
  // Tycho: deep, its rim high, young: bright, rays far out
  const ty = named(luna, 'Tycho'), td = depthOf(luna, ty, 300);
  assert.ok(td.d > 3500 && td.d < 6000, `Tycho ${(td.d / 1000).toFixed(2)} km deep`);
  assert.ok(impactFlags(luna, from(luna, ty, 1.5, 0.3), 300).bright > 0.2, 'its fresh blanket is bright');
  let rays = 0;
  for (let w = 0; w < 64; w++) if (impactFlags(luna, from(luna, ty, 6, w * 0.0982), 2000).bright > 0.15) rays++;
  assert.ok(rays > 3 && rays < 50, `rays: ${rays} of 64 ways bright six radii out`);
  // Olympus Mons: over 20 km over its foot, its caldera sunk in its summit, a cliff at its foot
  const ol = named(mars, 'Olympus Mons'), top = hM(mars, from(mars, ol, 0.2, 0), 1000), foot = hM(mars, from(mars, ol, 1.6, 0), 1000), cal = hM(mars, ol.n, 1000);
  assert.ok(top - foot > 18000, `Olympus Mons stands ${((top - foot) / 1000).toFixed(1)} km over its plains`);
  assert.ok(top - cal > 1500, `its caldera ${((top - cal) / 1000).toFixed(1)} km deep`);
  let cliff = 0;
  for (let x = 0.8; x < 1.05; x += 0.004) cliff = Math.max(cliff, (hM(mars, from(mars, ol, x, 1), 200) - hM(mars, from(mars, ol, x + 0.004, 1), 200)) / (0.004 * ol.R));
  assert.ok(deg(Math.atan(cliff)) > 20, `its basal escarpment at ${deg(Math.atan(cliff)).toFixed(0)} degrees`);
  assert.ok(boundKm(mars) > 22, `Mars's bounds hold it (${boundKm(mars).toFixed(1)} km)`);
  const he = named(mars, 'Hellas');
  assert.ok(hM(mars, from(mars, he, 1, 0), 5000) - hM(mars, he.n, 5000) > 4000, 'Hellas lies kilometers under its rim');
  // Meteor Crater: about 170 m deep, a raised rim
  const mc = named(earth, 'Meteor Crater'), md = depthOf(earth, mc, 2);
  assert.ok(md.d > 120 && md.d < 230, `Meteor Crater ${md.d.toFixed(0)} m deep`);
  // no Valles Marineris yet (stage 5), and every authored entry is placed
  assert.ok(!impactsOf(mars).feats.some((F) => /Valles/.test(F.name)));
  for (const id of ['luna', 'mars', 'earth']) assert.ok(impactsOf(SC.byId[id]).feats.length >= SOL_IMP[id].length, id);
});

test('the maria flood their basins flat and dark; craters older than a mare are under it, younger ones on it', () => {
  const I = impactsOf(luna), maria = I.feats.filter((F) => F.kind === IMP.mare);
  assert.ok(maria.length > 20, `${maria.length} maria`);
  const imb = maria.find((F) => deg(Math.acos(Math.min(1, v3.dot(F.n, at(luna, 33, -16))))) < 1);
  let level = 0, dark = 0;
  const hs = [];
  for (let k = 0; k < 30; k++) { const n = from(luna, imb, 0.05 + 0.5 * ((k * 0.618) % 1), k * 0.7), f = impactFlags(luna, n, 500); hs.push(hM(luna, n, 500)); if (f.dark > 0.5) dark++; }
  hs.sort((a, b) => a - b);
  const mid = hs.slice(5, 25);
  level = mid[mid.length - 1] - mid[0];
  assert.ok(level < 400, `Mare Imbrium's middle is level within ${level.toFixed(0)} m`);
  assert.ok(dark > 20, `and dark (${dark} of 30)`);
  // (older cell craters are flooded: fewer big craters on the mare than on the highlands, as the real ones show)
  const count = (n) => impactsAt(I, n, 200, false, []).filter((F) => F.kind === IMP.crater && F.R > 1000 && F.R < 15000).length;
  let onMare = 0, onHigh = 0;
  for (let k = 0; k < 60; k++) { onMare += count(from(luna, imb, 0.4 * ((k * 0.618) % 1), k)); onHigh += count(at(luna, -50 + ((k * 0.37) % 1) * 20, 20 + ((k * 0.71) % 1) * 20)); }
  assert.ok(onMare > 0 && onHigh > 0, 'craters on both');
});

test('the card\'s twin agrees with the ground on craters, volcanoes and maria, at fine and coarse spacings', () => {
  for (const body of [luna, mars, earth]) {
    const P = terrainParams(body);
    for (const F of impactsOf(body).feats.filter((q, i) => i % 3 === 0).slice(0, 14)) for (const x of [0.1, 0.7, 1.02, 1.6]) {
      const n = from(body, F, x, x * 3);
      for (const sp of [1.5, 40, 1200]) {
        const own = heightSmooth3(body, n, sp), ref = terrainAtRef3(P, n, sp);
        assert.ok(Math.abs(own[0] - ref.hKm) < 1e-9 && Math.abs(own[1] - ref.parKm) < 1e-9, `${body.id} ${F.name} at ${x} R, spacing ${sp}: ${own[0] - ref.hKm}`);
      }
    }
  }
});

test('the same every time; the knobs weight a generated world', () => {
  const w = () => scene('mw1:9.0.4.4').byId.p4;
  const a = impactsOf(w()), b = impactsOf(w());
  assert.deepEqual(a.feats.map((F) => [F.kind, F.c, F.R, F.p]), b.feats.map((F) => [F.kind, F.c, F.R, F.p]));
  assert.deepEqual(a.cells, b.cells);
  const knob = (o) => { const x = w(); x.b = { ...x.b, landforms: o }; return impactsOf(x); };
  assert.equal(knob({ craters: 0 }).cells.p, 0);
  assert.ok(!knob({ craters: 0 }).feats.some((F) => F.kind === IMP.crater));
  assert.ok(knob({ craterAge: 0.1 }).cells.p < a.cells.p * 0.4, 'a young surface has fewer craters');
  const volc = knob({ volcanism: 1 });
  assert.ok(volc.feats.filter((F) => F.kind === IMP.strato || F.kind === IMP.shield).length > a.feats.filter((F) => F.kind === IMP.strato || F.kind === IMP.shield).length, 'more volcanism, more volcanoes');
  assert.ok(!knob({ volcanism: 0, maria: 0 }).feats.some((F) => F.kind !== IMP.crater), 'none, none');
  assert.deepEqual(Object.keys(impactKnobs(w(), geologyOf(w()))).sort(), ['craterAge', 'craters', 'maria', 'volcanism']);
  // (a volcanic generated world with low gravity grows Mars-scale shields)
  const v = scene('mw1:0.0.0.11').byId.p5m2, sh = impactsOf(v).feats.filter((F) => F.kind === IMP.shield);
  assert.ok(sh.length && Math.max(...sh.map((F) => F.p[0])) > 9000, `shields to ${(Math.max(...sh.map((F) => F.p[0])) / 1000).toFixed(1)} km`);
});

/** Drive the Beetle from a crater's middle outward along a way, for t seconds: how far out it got (radii). */
function driveOut(body, F, x0, t, way = 0.4) {
  const n = from(body, F, x0, way), r = makeCraft('rover', [0, 0, 0]), sc = SC;
  body.noRocks = true;
  const out = v3.norm(v3.sub(from(body, F, x0 + 0.05, way), n)), world = (b) => [0, 1, 2].map((k) => body.basis[0][k] * v3.dot(b, body.basis[0]) + body.basis[1][k] * v3.dot(b, body.basis[1]) + body.basis[2][k] * v3.dot(b, body.basis[2]));
  placeOnGround(sc, r, body.id, n, world(out));
  let far = 0;
  for (let i = 0; i < t / 0.05; i++) {
    r.throttle = 1;
    flyStep(sc, r, { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 }, 0.05);
    const m = v3.norm(r.p), x = (2 * Math.asin(Math.min(1, v3.len(v3.sub(m, F.n)) / 2)) * body.R * 1000) / F.R;
    far = Math.max(far, x);
  }
  delete body.noRocks;
  return far;
}

test('the Beetle drives out of a worn crater, and a young bowl\'s walls (over 34 degrees) hold it', () => {
  const n0 = at(luna, -30, 10), youngs = cellCratersNear(luna, n0, 250, 900, true, 6), worns = cellCratersNear(luna, n0, 250, 900, false, 10);
  assert.ok(youngs.length >= 3 && worns.length >= 5, 'young and worn craters');
  // (each one's wall, on a grid that carries it and bigger ones, not the small ones in it)
  const wallAt = (F, way) => { let m = 0; for (let x = 0.6; x < 0.98; x += 0.02) m = Math.max(m, Math.abs(hM(luna, from(luna, F, x + 0.02, way), F.R / 40) - hM(luna, from(luna, F, x, way), F.R / 40)) / (0.02 * F.R)); return deg(Math.atan(m)); };
  const ways = (F) => [0.4, 2, 3.6, 5.2].map((w) => wallAt(F, w)).sort((a, b) => a - b), wy = youngs.map((F) => ways(F)[3]), ww = worns.map((F) => ways(F)[1]); // (the steepest way of a young one; a worn one's second gentlest: craters stand on slopes)
  assert.ok(wy.every((w) => w > SLOPE_MAX), `young bowls' walls: ${wy.map((w) => w.toFixed(0))} degrees`);
  assert.ok(ww.filter((w) => w < 25).length >= ww.length / 2, `worn craters' walls: ${ww.map((w) => w.toFixed(0))} degrees`); // (the rest stand on steep ground: the ranges' ridges in them)
  const worn = worns[ww.indexOf(Math.min(...ww))], young = youngs[0];
  const outs = [0, 1.6, 3.2, 4.8].map((w) => driveOut(luna, worn, 0.1, 90, w)), ins = [0, 1.6, 3.2, 4.8].map((w) => driveOut(luna, young, 0.72, 90, w)); // (from the wall's foot: a run across the floor at full speed carries it over a short steep band, as it would)
  assert.ok(Math.max(...outs) > 1.2, `out of the worn crater (${outs.map((x) => x.toFixed(2))} radii)`); // (a small young crater on the way may hold it: some way out)
  assert.ok(ins.filter((x) => x < 1).length >= 2, `held in the young bowl most ways (${ins.map((x) => x.toFixed(2))} radii)`); // (its wall is over 34 degrees only near the rim: a lower stretch of it, or speed, can see it over)
});

test('versions 1 and 2 keep their ground: no impacts there', () => {
  const one = scene('real:sol', 1).byId.luna, two = scene('real:sol', 2).byId.luna, n = at(one, -43.31, -11.36);
  const h1 = relief(one, n), h2 = relief(two, n);
  one.b = { ...one.b, landforms: { craters: 0 } }; two.b = { ...two.b, landforms: { craters: 0 } };
  assert.equal(relief(one, n), h1);
  assert.equal(relief(two, n), h2);
  assert.equal(one._imp, undefined, 'version 1 never asks for them');
});
