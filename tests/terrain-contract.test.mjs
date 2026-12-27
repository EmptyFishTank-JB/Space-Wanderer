// The terrain contract (docs/terrain/contract.md): the cube-face lattice (cubesphere.js), what stands on it on terrain version 2 (scatter.js: the same thing at every level of detail and on every
// visit, no seam at the date line or a cube edge, no pinch at a pole, felt where it is drawn), and the versions kept with the flight (terrain-version.js, savegame.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, v3, solid, relief, boulderTop, rockTop, atLatLon, latLon, fromBody } from '../src/flight/world3d.js';
import { makeCraft, placeOnGround, flyStep, groundUnderLegs } from '../src/flight/craft.js';
import { packSession, unpackSession, validSave } from '../src/flight/savegame.js';
import * as C from '../src/flight/cubesphere.js';
import * as S from '../src/flight/scatter.js';
import * as V from '../src/flight/terrain-version.js';
import { syncClearings } from '../src/flight/terrain-sync.js';
import { PARKED_MARK } from '../src/flight/rover-parked.js';
import { latLonOfDir } from '../src/flight/geo.js';
import { newMarks, placeMark } from '../src/flight/waypoint.js';

const scene = () => { const s = fresh('rockslope'); return { s, sc: systemScene(s.space.galaxySeed, s.space.systemId, data.space, 0) }; };
const rocky = (sc) => sc.bodies.find((x) => solid(x) && x.relief > 0 && x.b.type === 'rocky');
const world = (version = 2) => { const b = rocky(scene().sc); b.terrainVersion = version; return b; };
const rand = (seed) => { let s = seed; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); };
const km = (b, a, c) => Math.acos(Math.min(1, v3.dot(a, c))) * b.R;
/** Every instance of a layer within reachM of d. */
const census = (b, id, d, reachM) => {
  const L = S.scatterLayer(id), { K } = S.latticeOf(b, L), out = [];
  C.cellsNear(d, b.R * 1000, K, reachM, (f, x, y) => { const at = S.placeAt(b, L, f, x, y); if (at && km(b, at, d) * 1000 <= reachM) { const it = S.instanceAt(b, L, f, x, y); if (it) out.push(it); } });
  return out;
};

test('the lattice: a direction round trips, a face is read off it, patches nest, cells are even', () => {
  const r = rand(3);
  for (let i = 0; i < 2000; i++) {
    const z = r() * 2 - 1, a = r() * 6.2831853, q = Math.sqrt(1 - z * z), d = [q * Math.cos(a), q * Math.sin(a), z], { f, u, v } = C.dirToFace(d), e = C.faceDir(f, u, v);
    assert.ok(Math.hypot(e[0] - d[0], e[1] - d[1], e[2] - d[2]) < 1e-12);
    const p = C.projectToFace(C.faceDir(f, u * 1.05, v), f);
    assert.ok(Math.abs(p.u - u * 1.05) < 1e-12 && Math.abs(p.v - v) < 1e-12, 'off the face too');
  }
  const Rm = 3000e3, level = C.latticeLevel(Rm, 40), K = C.cellsPerEdge(level);
  assert.equal(level, 12); assert.equal(K, 131072);
  assert.ok(Math.abs(C.cellSizeM(Rm, K) - 36) < 0.1);
  const p = C.cellsOfPatch(level, 5, 3, 7), kids = [0, 1, 2, 3].map((k) => C.cellsOfPatch(level, 6, 6 + (k % 2), 14 + (k >> 1)));
  assert.equal(p.n * p.n, kids.reduce((s, c) => s + c.n * c.n, 0));
  assert.deepEqual([p.x0, p.y0], [kids[0].x0, kids[0].y0]);
  const mid = C.cellAreaM2(Rm, K, K / 2, K / 2), edge = C.cellAreaM2(Rm, K, 0, K / 2), corner = C.cellAreaM2(Rm, K, 0, 0);
  assert.ok(mid / edge > 1.38 && mid / edge < 1.43 && corner > edge && corner < mid);
});

test('cellsNear finds every cell within reach across face edges and corners, each once', () => {
  const Rm = 100e3, K = C.cellsPerEdge(2), reach = 2 * C.cellSizeM(Rm, K);
  const at = [[1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 1, 1], [-1, 1, -1], [-1, 1e-3, 0], [1, 0.999, 0.2]].map((d) => v3.norm(d));
  for (const d of at) {
    const got = new Set();
    let n = 0;
    C.cellsNear(d, Rm, K, reach, (f, x, y) => { got.add(`${f}:${x}:${y}`); n++; });
    assert.equal(got.size, n, 'no cell twice');
    for (let f = 0; f < 6; f++) for (let y = 0; y < K; y++) for (let x = 0; x < K; x++) {
      let near = false;
      for (let i = 0; i <= 4 && !near; i++) for (let j = 0; j <= 4 && !near; j++) near = km({ R: Rm }, C.faceDir(f, -1 + (2 * (x + i / 4)) / K, -1 + (2 * (y + j / 4)) / K), d) <= reach;
      if (near) assert.ok(got.has(`${f}:${x}:${y}`), `cell ${f}:${x}:${y} is within reach of ${d}`);
    }
  }
});

test('the same thing in the same place on every visit, and at every reach it is looked for', () => {
  const a = world(), b = world(), d = atLatLon(a, 0.3, 1.2);
  for (const id of ['boulder', 'stone']) {
    const near = census(a, id, d, 60), far = census(b, id, d, 400);
    assert.ok(near.length > 0, id);
    const byId = new Map(far.map((it) => [it.id, it]));
    for (const it of near) {
      const same = byId.get(it.id);
      assert.ok(same, `${it.id} is there from a wider look and on a fresh scene`);
      assert.deepEqual(same.G, it.G); assert.deepEqual(same.nn, it.nn); assert.deepEqual(same.rock, it.rock);
      assert.match(it.id, new RegExp(`^${id}:[0-5]:\\d+:\\d+:\\d+$`));
    }
  }
  // a window gathered round the eye holds what the census does
  const store = {}, w = S.scatterWindow(store, a, S.scatterLayer('boulder'), d, 300), ids = new Set(w.map((it) => it.id));
  for (const it of census(a, 'boulder', d, 300)) assert.ok(ids.has(it.id) || S.cleared(a, it.dir), it.id);
  assert.equal(S.scatterWindow(store, a, S.scatterLayer('boulder'), d, 300), w, 'kept while the eye stays');
});

test('no date line, no cube edge, no pole: the same density of rocks across each', () => {
  const b = world(), L = S.scatterLayer('boulder');
  const count = (d, reach) => { const { K } = S.latticeOf(b, L); let n = 0; C.cellsNear(d, b.R * 1000, K, reach, (f, x, y) => { const at = S.placeAt(b, L, f, x, y); if (at && km(b, at, d) * 1000 <= reach) n++; }); return n; };
  const dens = (L.dens(b) * L.boost) / (40 * 40), per = // (stage 3: the cells' chance is raised by the layer's boost and thinned again by the local density; this counts the cells)
    (d) => count(d, 1500) / (Math.PI * 1500 ** 2) / dens;
  const spots = {
    'the date line': atLatLon(b, 0.2, Math.PI), 'a cube edge': v3.norm([1, 1, 0.2]), 'a cube corner': v3.norm([1, 1, 1]), 'a face middle': [1, 0, 0],
    'the world\'s north pole': b.basis[2], 'the world\'s south pole': v3.mul(b.basis[2], -1), 'a cube pole': [0, 0, 1],
  };
  for (const [name, d] of Object.entries(spots)) assert.ok(Math.abs(per(d) - 1) < 0.1, `${name}: ${per(d).toFixed(3)} of the expected rocks`);
  // both sides of the date line, and felt past it: version 1's grid draws and feels none in the cells past longitude 180 degrees
  let west = 0, east = 0;
  for (const it of census(b, 'boulder', atLatLon(b, 0.2, Math.PI), 1500)) { if (latLon(b, it.dir).lon > 0) west++; else east++; }
  assert.ok(west > 100 && east > 100 && Math.abs(west - east) < 0.3 * (west + east), `${west} | ${east}`);
  let felt = 0;
  for (const it of census(b, 'boulder', atLatLon(b, 0.2, Math.PI), 1500)) if (boulderTop(b, it.dir) > 0) felt++;
  assert.ok(felt > 200, `${felt} felt`);
});

test('what is drawn is felt: the height under a wheel is the facet it is drawn with, on slopes too', () => {
  const base = world(), b = { ...base, relief: base.relief * 5, _terr: undefined };
  const r = rand(9);
  let checked = 0, worst = 0, slopes = 0;
  for (let k = 0; k < 12 && checked < 150; k++) {
    for (const it of census(b, 'boulder', atLatLon(b, 0.2 + k * 0.01, 1.1), 200)) {
      const others = census(b, 'boulder', it.dir, 45).filter((o) => o.id !== it.id && km(b, o.dir, it.dir) * 1000 < o.rock.reach + it.rock.reach + 3);
      if (others.length || S.cleared(b, it.dir)) continue;
      const rk = it.rock;
      for (const [a, c, d] of S.topFacets(rk)) { // (the crown's facets: what a wheel or a foot comes down on) (stage 3: a pool rock's are its upward facets, scatter.js topFacets)
        const u = 0.1 + r() * 0.3, v = 0.1 + r() * 0.3, P = [0, 1, 2].map((i) => rk.verts[a][i] * u + rk.verts[c][i] * v + rk.verts[d][i] * (1 - u - v));
        const at = v3.add(it.G, v3.mul(v3.add(v3.add(v3.mul(it.east, P[0]), v3.mul(it.north, P[1])), v3.mul(it.nn, P[2])), 0.001)); // (render.js detail()'s own placing of a vertex)
        const q = v3.norm(at), drawn = v3.len(at) - b.R - relief(b, q), felt = boulderTop(b, q);
        if (drawn < 0.0002) continue;
        worst = Math.max(worst, Math.abs(felt - drawn) * 1000); checked++;
        if (it.slope > 0.25) slopes++;
      }
      assert.ok(it.slope <= (S.MAX_SLOPE_DEG * Math.PI) / 180, 'no rock on steep ground');
      assert.ok(v3.dot(it.nn, it.dir) > Math.cos(0.45), 'it leans with the ground');
    }
  }
  assert.ok(checked >= 60 && slopes >= 5, `${checked} points, ${slopes} on slopes over 14 degrees`);
  console.log(`drawn vs felt: ${checked} points (${slopes} on slopes over 14 degrees), worst ${(worst * 1000).toExponential(2)} mm`);
  assert.ok(worst < 0.01, `worst ${(worst * 100).toFixed(3)} cm`);
});

test('the gear and the rover meet the same rocks, and the stones too', () => {
  const b = world(), d = atLatLon(b, 0.2, 1.1);
  for (const it of census(b, 'stone', d, 30)) if (!S.cleared(b, it.dir)) assert.ok(rockTop(b, it.dir) >= 0);
  const hit = census(b, 'boulder', d, 500).filter((it) => boulderTop(b, it.dir) > 0);
  assert.ok(hit.length > 10);
  for (const it of hit) assert.ok(rockTop(b, it.dir) >= boulderTop(b, it.dir) - 1e-12);
});

test('on version 2 the rover drives up onto a rock and the landing gear meets it', () => {
  const sc = scene().sc, b = rocky(sc); b.terrainVersion = 2;
  const it = census(b, 'boulder', atLatLon(b, 0.2, 1.1), 2000).find((x) => !S.cleared(b, x.dir) && x.rock.peak > 2);
  assert.ok(it, 'a boulder to drive on');
  const cr = S.crownOf(it.rock), n = v3.norm(v3.add(it.G, v3.mul(v3.add(v3.mul(it.east, cr[0]), v3.mul(it.north, cr[1])), 0.001))), top = boulderTop(b, n) * 1000; // (stage 3: the crown is scatter.js crownOf, a pool rock's top vertex)
  assert.ok(top > it.rock.peak * 0.6, `the crown stands ${top.toFixed(2)} m`);
  const r = makeCraft('rover', [0, 0, 0]);
  placeOnGround(sc, r, b.id, n, [0, 0, 1]);
  r.p = v3.mul(n, b.R + relief(b, n) + 0.01);
  flyStep(sc, r, { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 }, 0.05);
  const h = (v3.len(r.p) - b.R - relief(b, n) - r.spec.clear) * 1000;
  assert.ok(h > top * 0.6 && h <= top + 0.5, `up on the rock: ${h.toFixed(2)} m of ${top.toFixed(2)}`);
  const ship = makeCraft('ship', [0, 0, 0]);
  placeOnGround(sc, ship, b.id, n, [0, 0, 1]);
  const g = groundUnderLegs(b, ship), bare = groundUnderLegs(b, ship, (m) => relief(b, m)); // (the ship stands centered on the rock: its belly meets it)
  assert.ok(g.belly > bare.belly + it.rock.peak * 0.4, `${g.belly.toFixed(2)} m under the belly against ${bare.belly.toFixed(2)}`);
});

test('version 1 is the latitude and longitude grid it was, and is the default', () => {
  assert.equal(V.defaultVersion(''), 1);
  assert.equal(V.defaultVersion('?terrain=unified'), 2);
  assert.equal(V.defaultVersion('?terrain=unified&terrainv=1'), 1);
  assert.equal(V.defaultVersion('?terrainv=2'), 2);
  const sc = scene().sc;
  for (const x of sc.bodies) assert.equal(x.terrainVersion, 1);
});

test('pads and marks keep their ground clear; a mark beside you waits; the parked Beetle\'s own mark clears nothing', () => {
  const sc = scene().sc, b = rocky(sc); b.terrainVersion = 2;
  const spot = census(b, 'boulder', atLatLon(b, 0.2, 1.1), 400).find((it) => !S.cleared(b, it.dir) && boulderTop(b, it.dir) > 0);
  const marks = newMarks(), ll = latLonOfDir(b, spot.dir), session = { scene: sc, systemId: sc.sys.id, marks, mapRuns: {} };
  placeMark(marks, { sys: sc.sys.id, body: b.id, lat: ll.lat, lon: ll.lon, name: PARKED_MARK, R: b.R });
  const orbit = v3.add(b.c, [b.R * 2, 0, 0]);
  syncClearings(session, orbit);
  assert.ok(boulderTop(b, spot.dir) > 0, 'the Beetle\'s mark');
  marks.list.length = 0;
  placeMark(marks, { sys: sc.sys.id, body: b.id, lat: ll.lat, lon: ll.lon, name: 'MARK', R: b.R });
  syncClearings(session, v3.add(b.c, v3.mul(fromBody(b, spot.dir), b.R + 0.01)));
  assert.ok(!S.cleared(b, spot.dir), 'standing beside it: nothing pops');
  syncClearings(session, orbit);
  assert.ok(S.cleared(b, spot.dir));
  assert.equal(census(b, 'boulder', spot.dir, 5).filter((it) => !S.cleared(b, it.dir)).length, 0);
  // a probe's landing clears too
  const s2 = { scene: sc, systemId: sc.sys.id, marks: newMarks(), mapRuns: { [b.id]: { impacts: [spot.dir] } } };
  syncClearings(s2, orbit);
  assert.ok(S.cleared(b, spot.dir));
  // the pads of a settlement
  const site = sc.bases.find((x) => x.nb && sc.byId[x.bodyId].relief > 0 && !x.city);
  if (site) assert.ok(S.cleared(sc.byId[site.bodyId], site.nb));
});

test('versions and pins: a craft\'s world keeps its ground through a save, and moves on only far from you', (t) => {
  t.after(() => V.setDefaultVersion(null));
  const build = (version) => {
    V.setDefaultVersion(version);
    const { s, sc } = scene(), b = rocky(sc), ship = makeCraft('ship', [0, 0, 0]);
    placeOnGround(sc, ship, b.id, atLatLon(b, 0.2, 1.1), [0, 0, 1]);
    const seed = s.space.galaxySeed;
    return { sc, b, session: { seed, scene: sc, systemId: sc.sys.id, mt0: 0, t: 0, ship, skiff: null, rover: null, suit: null, views: {}, comms: [], fighters: [], loot: [], diverted: new Set(), marks: newMarks() } };
  };
  // saved on version 1 (no terrain field), loaded where 2 is current: the world under the ship stays 1, the others are 2
  const old = build(1);
  const o1 = JSON.parse(JSON.stringify(packSession(old.session)));
  assert.equal(o1.terrain, undefined, 'a version 1 flight saves as it always did');
  assert.ok(validSave(o1));
  V.setDefaultVersion(2);
  const r1 = unpackSession(JSON.parse(JSON.stringify(o1)), data.space), b1 = r1.scene.byId[old.b.id];
  assert.equal(b1.terrainVersion, 1);
  assert.ok(r1.scene.bodies.every((x) => x === b1 || x.terrainVersion === 2));
  const p = v3.norm(old.session.ship.p);
  assert.equal(rockTop(b1, p), rockTop(old.b, p));
  // saved on 2, loaded: still 2, pinned in the save
  const cur = build(2);
  const o2 = JSON.parse(JSON.stringify(packSession(cur.session)));
  assert.deepEqual(o2.terrain, { pins: { [`${cur.sc.sys.id}:${cur.b.id}`]: 2 } });
  assert.ok(validSave(o2));
  assert.equal(unpackSession(JSON.parse(JSON.stringify(o2)), data.space).scene.byId[cur.b.id].terrainVersion, 2);
  // the default path draws version 1 only
  V.setDefaultVersion(1);
  assert.equal(unpackSession(JSON.parse(JSON.stringify(o2)), data.space).scene.byId[cur.b.id].terrainVersion, 1);
  // liftoff: held while the eye is near, moved once past three radii, and not twice
  V.setDefaultVersion(2);
  const near = v3.add(b1.c, [b1.R * 1.2, 0, 0]), far = v3.add(b1.c, [b1.R * 4, 0, 0]);
  assert.deepEqual(V.reconcilePins(r1, far), [], 'still landed');
  r1.ship.mode = 'normal';
  assert.deepEqual(V.reconcilePins(r1, near), []);
  assert.equal(b1.terrainVersion, 1);
  assert.deepEqual(V.reconcilePins(r1, far), [b1.id]);
  assert.equal(b1.terrainVersion, 2);
  assert.deepEqual(V.reconcilePins(r1, far), []);
  // the Beetle left out keeps the world pinned while the ship is away; you in your suit too
  const left = unpackSession(JSON.parse(JSON.stringify(o1)), data.space);
  left.rover = makeCraft('rover', [0, 0, 0]); left.rover.fr = { kind: 'spin', id: old.b.id }; left.ship.mode = 'normal';
  assert.ok(V.pinnedBodies(left).has(old.b.id));
  assert.deepEqual(V.reconcilePins(left, far), []);
  left.rover = null; left.suit = { fr: { kind: 'spin', id: old.b.id }, mode: 'normal' };
  assert.ok(V.pinnedBodies(left).has(old.b.id));
});
