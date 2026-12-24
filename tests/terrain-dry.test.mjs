// Terrain version 3's dry land and wind (docs/terrain/stage3): the dune families against the wind, their windward and slip faces (driven), mesas, playas, the world's knobs, Sol's true places, the
// processor twin, what grows on it, and that nothing else moved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { systemScene, advance, v3 } from '../src/flight/world3d.js';
import { getSystem } from '../src/space/system.js';
import { heightSmooth3, dryOf, dryFlags, drySort } from '../src/flight/terrain3.js';
import { dirAtBody, latOfBody, eastNorth } from '../src/flight/dry-regions.js';
import { DRY_KIND, DUNE, MAX_DRY } from '../src/flight/drylands.js';
import { terrainParams } from '../src/flight/gpu-terrain.js';
import { terrainAtRef3 } from '../src/flight/gpu-terrain-ref.js';
import { dryBare, scatterLayer } from '../src/flight/scatter.js';
import { groundNormal } from '../src/flight/terrain-sample.js';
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
const SC = scene('real:sol'), earth = SC.byId.earth;
const desert = () => scene('mw1:9.0.4.4').byId.p2;
const named = (body, name) => dryOf(body).list.find((g) => g.name === name);
const deg = (r) => (r * 180) / Math.PI;
/** The direction x m along a region's wind and y m across it from its middle. */
function at(body, g, x, y = 0) {
  const R = body.R * 1000, s = v3.cross(g.n, g.d);
  return v3.norm([0, 1, 2].map((k) => g.n[k] * R + g.d[k] * x + s[k] * y));
}
const hM = (body, n, sp = 2) => heightSmooth3(body, n, sp)[0] * 1000;

test('dune crests lie square to the wind (transverse) or along it (linear)', () => {
  for (const [name, square] of [['Grand Erg Occidental', true], ['Great Sand Sea', false], ['Erg Chech', false]]) {
    const g = named(earth, name);
    let along = 0, across = 0;
    for (let i = 0; i < 1500; i++) {
      const x = ((i * 137.5) % 6000) - 3000, y = ((i * 61.3) % 6000) - 3000, a = dryFlags(earth, at(earth, g, x, y), 4).addM;
      along += Math.abs(dryFlags(earth, at(earth, g, x + 12, y), 4).addM - a);
      across += Math.abs(dryFlags(earth, at(earth, g, x, y + 12), 4).addM - a);
    }
    if (square) assert.ok(along > 2 * across, `${name}: the ground changes along the wind (${along.toFixed(0)} against ${across.toFixed(0)} across)`);
    else assert.ok(across > 2 * along, `${name}: the ground changes across the wind (${across.toFixed(0)} against ${along.toFixed(0)} along)`);
  }
});

/** A slip face of a transverse erg: { x: the point along the wind half way down it, crest, foot } (m from the region's middle). */
function slipFace(body, g) {
  let best = null;
  for (let x = -4000; x < 4000; x += 3) {
    const drop = (hM(body, at(body, g, x)) - hM(body, at(body, g, x + 6))) / 6;
    if (drop > 0.6 && drop < 0.85) {
      let a = x, b = x;
      while (dryFlags(body, at(body, g, a - 3), 2).addM > dryFlags(body, at(body, g, a), 2).addM) a -= 3;
      while (dryFlags(body, at(body, g, b + 3), 2).addM < dryFlags(body, at(body, g, b), 2).addM) b += 3;
      const h = dryFlags(body, at(body, g, a), 2).addM - dryFlags(body, at(body, g, b), 2).addM;
      if (h > 22 && (!best || h > best.h)) best = { x, crest: a, foot: b, h };
    }
  }
  return best;
}
const G = () => named(earth, 'Grand Erg Occidental');

test('a transverse dune: a gentle windward side and a slip face over the Beetle\'s limit', () => {
  const g = G(), s = slipFace(earth, g);
  assert.ok(s, 'a slip face found');
  const lee = deg(Math.atan((dryFlags(earth, at(earth, g, s.crest + 6), 2).addM - dryFlags(earth, at(earth, g, s.foot - 6), 2).addM) / (s.foot - s.crest - 12)));
  assert.ok(lee > SLOPE_MAX && lee < 40, `the slip face stands at ${lee.toFixed(1)} degrees`);
  let worst = 0;
  for (let x = s.crest - 3; x > s.crest - 60; x -= 3) worst = Math.max(worst, deg(Math.atan((dryFlags(earth, at(earth, g, x + 3), 2).addM - dryFlags(earth, at(earth, g, x), 2).addM) / 3)));
  assert.ok(worst > 5 && worst < 26, `the windward side climbs at most ${worst.toFixed(1)} degrees`);
});

/** Drive the Beetle from x (m along the wind), heading with the wind (1) or against it (-1), for t seconds; the farthest it got that way (m) and the craft. */
function drive(g, x0, way, t) {
  const n = at(earth, g, x0), r = makeCraft('rover', [0, 0, 0]);
  earth.noRocks = true;
  const f = v3.norm(v3.sub(g.d, v3.mul(n, v3.dot(g.d, n))));
  const world = (b) => [0, 1, 2].map((k) => earth.basis[0][k] * v3.dot(b, earth.basis[0]) + earth.basis[1][k] * v3.dot(b, earth.basis[1]) + earth.basis[2][k] * v3.dot(b, earth.basis[2]));
  placeOnGround(SC, r, 'earth', n, v3.mul(world(f), way));
  let far = 0;
  for (let i = 0; i < t / 0.05; i++) {
    r.throttle = 1;
    flyStep(SC, r, { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 }, 0.05);
    const m = v3.norm(r.p), x = v3.dot(v3.sub(m, g.n), g.d) * earth.R * 1000;
    far = Math.max(far, (x - x0) * way);
  }
  return { far, r };
}

test('the Beetle climbs a windward face over its crest, and cannot climb the slip face', () => {
  const g = G(), s = slipFace(earth, g);
  const up = drive(g, s.crest - 60, 1, 30);
  assert.ok(up.far > 70, `up the windward side and over the crest (${up.far.toFixed(0)} m)`);
  const wall = drive(g, s.foot + 40, -1, 40);
  const climbed = (s.foot + 40 - wall.far);
  assert.ok(climbed > s.crest + 8, `stopped on the slip face, ${(climbed - s.crest).toFixed(0)} m short of the crest`);
});

test('mesas: a flat caprock over a cliff and a talus apron; playas lie flat', () => {
  const g = named(earth, 'Monument Valley');
  const slopes = [];
  let flat = 0, top = 0;
  for (let i = 0; i < 5000; i++) {
    const x = ((i * 137.5) % 8000) - 4000, y = ((i * 211.7) % 8000) - 4000, f = dryFlags(earth, at(earth, g, x, y), 2);
    if (f.addM < 40) continue;
    const d = dryFlags(earth, at(earth, g, x + 3, y), 2).addM - f.addM, e = dryFlags(earth, at(earth, g, x, y + 3), 2).addM - f.addM, sl = deg(Math.atan(Math.hypot(d, e) / 3));
    slopes.push(sl); top++; if (sl < 3) flat++;
  }
  assert.ok(top > 100 && flat / top > 0.15, `flat tops (${flat} of ${top})`);
  assert.ok(slopes.some((s) => s > 62), 'a face no wheel climbs');
  assert.ok(slopes.filter((s) => s > 28 && s <= SLOPE_MAX).length > 20, 'talus at about 33 degrees');
  const p = named(earth, 'Bonneville'), h0 = hM(earth, p.n, 5);
  for (const [x, y] of [[500, 0], [0, 900], [-2000, -1500], [3000, 2000]]) assert.ok(Math.abs(hM(earth, at(earth, p, x, y), 5) - h0) < 0.6, 'the playa is level');
});

test('Sol\'s deserts stand in their true places; airless worlds and the ice have none', () => {
  for (const [body, name, lat, lon] of [[earth, 'Monument Valley', 37.0, -110.1], [earth, 'Rub al Khali', 19.5, 49.5], [SC.byId.mars, 'Bagnold', -4.75, 137.4]]) {
    const g = named(body, name);
    assert.ok(g, name);
    assert.ok(deg(Math.acos(Math.min(1, v3.dot(g.n, dirAtBody(body, (lat * Math.PI) / 180, (lon * Math.PI) / 180))))) < 0.01, `${name} at ${lat}, ${lon}`);
    assert.ok(Math.abs(deg(latOfBody(body, g.n)) - lat) < 0.01);
  }
  for (const id of ['luna', 'mercury', 'venus']) if (SC.byId[id]) { assert.equal(dryOf(SC.byId[id]).count, 0, id); }
});

test('a generated dry world has every family by its climate, the same every time, and its knobs weight them', () => {
  const b = desert(), list = dryOf(b).list;
  assert.equal(drySort(b), 'arid');
  assert.ok(list.length > 30 && list.length <= MAX_DRY, `${list.length} regions`);
  for (const k of Object.values(DRY_KIND)) assert.ok(list.some((g) => g.kind === k), `kind ${k}`);
  assert.deepEqual(dryOf(desert()).data, dryOf(b).data);
  // (winds: each region blows with the world's band at its latitude: westerlies between 35 and 55 degrees)
  const west = list.filter((g) => Math.abs(deg(latOfBody(b, g.n))) > 40 && Math.abs(deg(latOfBody(b, g.n))) < 55);
  for (const g of west) assert.ok(v3.dot(g.d, eastNorth(b, g.n)[0]) > 0.5, 'a westerly blows east');
  const knob = (o) => { const w = desert(); w.b = { ...w.b, landforms: o }; return dryOf(w).list; };
  assert.equal(knob({ dry: false }).length, 0);
  assert.ok(!knob({ dunes: 0, yardangs: 0 }).some((g) => g.kind === DRY_KIND.erg || g.kind === DRY_KIND.yardang));
  assert.ok(knob({ dunes: 8 }).filter((g) => g.kind === DRY_KIND.erg).length > list.filter((g) => g.kind === DRY_KIND.erg).length * 1.3);
  const one = knob({ windAz: 90 });
  for (const g of one) assert.ok(v3.dot(g.d, eastNorth(desert(), g.n)[0]) > 0.999, 'windAz turns every region east');
});

test('the card\'s twin agrees with the ground in every family', () => {
  const b = desert(), p = terrainParams(b), seen = new Set();
  for (const g of dryOf(b).list) {
    const key = `${g.kind}:${g.sub}`;
    if (seen.has(key)) continue;
    seen.add(key);
    for (let i = 0; i < 40; i++) {
      const n = at(b, g, ((i * 173) % 2000) - 1000, ((i * 71) % 2000) - 1000);
      for (const sp of [1.5, 24, 400]) {
        const own = heightSmooth3(b, n, sp), ref = terrainAtRef3(p, n, sp);
        assert.ok(Math.abs(own[0] - ref.hKm) < 1e-9 && Math.abs(own[1] - ref.parKm) < 1e-9, `${key} at spacing ${sp}: ${own[0] - ref.hKm}`);
      }
    }
  }
  assert.ok(seen.size >= 7, `${seen.size} families`);
});

test('nothing grows in the desert and no rock sits on sand; versions 1 and 2 keep theirs', () => {
  const g = G(), n = at(earth, g, 100, 200);
  assert.ok(dryBare(earth, scatterLayer('plant'), n));
  assert.ok(dryBare(earth, scatterLayer('boulder'), n));
  const two = scene('real:sol', 2).byId.earth;
  assert.ok(!dryBare(two, scatterLayer('plant'), n));
  assert.ok(groundNormal(earth, n));
});
