// The ocean station's pads fit the largest ship (the Survey ship, 141 x 62 m: oceanstation.js PAD, padRoom), a ship hanging over a pad's edge is not "landed at the port", and the
// station's hull is solid (oceanSolidAt, craft.js oceanContact): the ring, its skirt, the pads' slabs, the tower, the rig's deck, derrick and columns.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { neighbors } from '../src/space/galaxy.js';
import { basesIn } from '../src/space/ports.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { makeCraft, flyStep, ortho, requestDocking, SPEC } from '../src/flight/craft.js';
import { SHIP_TYPES } from '../src/flight/shiptypes.js';
import { DECK_KM, PAD, RING, RIG, TOWER, padAt, padRoom, PAD_LAND, rigLegs, oceanSolidAt, localOf, deckAt } from '../src/flight/oceanstation.js';
import { oceanStationMesh } from '../src/flight/oceanmesh.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
const found = (() => {
  const s = fresh('ocean-pads-tests');
  for (const c of neighbors(s.space.galaxySeed, s.space.pos, 400, data.space)) if (basesIn(s.space.galaxySeed, c.id, data.space).some((x) => x.ocean)) return { id: c.id, seed: s.space.galaxySeed };
  return null;
})();
const mk = () => { const sc = systemScene(found.seed, found.id, data.space, 3e6), b = sc.bases.find((x) => x.ocean); sc.mt = 3e6; sc.t = 0; return { sc, b, body: sc.byId[b.bodyId] }; };
const inOct = (dx, dy, a) => Math.abs(dx) <= a && Math.abs(dy) <= a && Math.abs(dx) + Math.abs(dy) <= a * Math.SQRT2 + 1e-9;

test('a pad is big enough for every ship of the yards, the Survey ship included: its whole footprint lies on the deck at any heading, and the model draws the pad that size', () => {
  const apothem = PAD.r * Math.cos(Math.PI / 8);
  assert.ok(PAD_LAND <= apothem && PAD_LAND > apothem - 1, `a landing radius ${PAD_LAND.toFixed(1)} m just inside the flats at ${apothem.toFixed(1)} m`);
  for (const [id, t] of Object.entries(SHIP_TYPES)) {
    const [bx, by] = t.spec.box, reach = Math.max(bx, by);
    assert.ok(padRoom(reach) > 8, `${id}: ${padRoom(reach).toFixed(1)} m of room to set down in`);
    // the footprint's corners, the ship centered on the pad and turned every 15 degrees: all on the octagon
    for (let a = 0; a < 360; a += 15) for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const c = Math.cos((a * Math.PI) / 180), s = Math.sin((a * Math.PI) / 180), x = sx * bx * c - sy * by * s, y = sx * bx * s + sy * by * c;
      assert.ok(inOct(x, y, apothem), `${id} turned ${a} degrees lies on the deck`);
    }
  }
  assert.ok(SHIP_TYPES.survey.spec.box[0] * 2 >= 140, 'the largest is the Survey ship');
  // the drawn pad is the layout's: its slab's octagon has the apothem the numbers say, and the pads clear the ring's skirt
  const mesh = oceanStationMesh(0), [px, py] = padAt(1), slab = mesh.filter((q) => q.pts.length === 4 && q.pts.every((p) => Math.abs(p[2]) < 3.3 && p[2] <= 0) && Math.hypot(q.pts[0][0] - px, q.pts[0][1] - py) < PAD.r + 1 && q.pts.some((p) => p[2] === -3.2));
  const far = Math.max(...slab.flatMap((q) => q.pts.map((p) => Math.hypot(p[0] - px, p[1] - py))));
  assert.ok(slab.length >= 8 && Math.abs(far - PAD.r) < 0.01, `the slab's corners at ${far.toFixed(2)} m (PAD.r ${PAD.r})`);
  assert.ok(PAD.at - apothem > RING.skirtIn, `the pad's inner edge (${(PAD.at - apothem).toFixed(1)} m out) clears the skirt's inside (${RING.skirtIn} m)`);
});

test('a ship that lands with its hull hanging over the pad\'s edge is told so and is not logged at the port; one wholly on the pad is', () => {
  const land = (offsetM) => {
    const { sc, b, body } = mk(), pad = b.pads[1];
    const c = makeCraft('ship', [0, 0, 0]);
    c.fr = { kind: 'spin', id: body.id };
    const o = ortho(b.f, pad.nb), at = v3.norm(v3.add(pad.nb, v3.mul(o.r, offsetM / 1000 / body.R)));
    c.p = v3.mul(at, body.R + DECK_KM + 0.04 + c.spec.clear); c.f = o.f; c.r = o.r; c.u = o.u;
    c.gear = true; c.mode = 'normal'; c.v = v3.mul(pad.nb, -0.004); c.throttle = 0;
    assert.match(requestDocking(sc, c), /cleared for pad/);
    c.dockBase.pad = pad.n;
    for (let i = 0; i < 3000 && c.mode !== 'landed'; i++) { sc.t += 0.05; sc.mt += 0.05; flyStep(sc, c, { ...I, up: -0.08 }, 0.05); }
    return c;
  };
  const middle = land(2), edge = land(PAD_LAND - 10);
  assert.equal(middle.mode, 'landed'); assert.ok(middle.atBase, 'near the middle: logged at the port');
  assert.equal(edge.mode, 'landed'); assert.ok(!edge.atBase, 'at the edge, the hull over the sea: not logged'); assert.match(edge.msg, /Hanging over the edge of pad 2/);
  // the Survey ship has 14 m to spare either way; a small ship has most of the pad
  assert.ok(padRoom(SPEC.ship.box[0]) > 13 && padRoom(SPEC.skiff.box[0]) > 70);
});

test('the station is solid: the ring\'s wall and keel, the skirt, a pad\'s slab, the tower, the rig\'s deck, derrick and columns; open over the deck, in the moon pool and out at sea', () => {
  const S = oceanSolidAt;
  // the ring: under the deck between the pool and the outer wall
  assert.equal(S(80, 0, -10), 'the ring'); assert.equal(S(0, -80, -30), 'the ring'); assert.equal(S(RING.hull + 20, 0, -10), null, 'outside the wall (the sea channel)');
  assert.equal(S(80, 0, 5), null, 'over the deck is open air'); assert.equal(S(80, 0, 60), null);
  assert.equal(S(0, 0, -10), null, 'the moon pool is open to the sky and the sea'); assert.equal(S(RING.pool - 5, 0, -10), null);
  assert.equal(S(80, 0, -RING.drop - 5), null, 'below the keel');
  // the skirt, awash: solid under -9, open above it (a craft skims over it)
  assert.equal(S((RING.skirt + RING.skirtIn) / 2, 0, -20), 'the skirt'); assert.equal(S((RING.skirt + RING.skirtIn) / 2, 0, -5), null);
  // the pads: the slab (the deck is its top: above it is where a ship lands)
  for (let n = 1; n <= 4; n++) { const [px, py] = padAt(n); assert.equal(S(px, py, -1.5), `pad ${n}`); assert.equal(S(px, py, 1), null, `over pad ${n} is open`); assert.equal(S(px, py, -8), null, 'under the slab it is open sea'); }
  // the tower and the rig
  assert.equal(S(TOWER.x, TOWER.y, 40), 'the tower'); assert.equal(S(TOWER.x, TOWER.y, TOWER.h + 20), null);
  assert.equal(S(RIG.x, RIG.y, 4), 'the rig'); assert.equal(S(RIG.x + 8, RIG.y - 6, 40), 'the rig', 'the derrick'); assert.equal(S(RIG.x, RIG.y, 70), null);
  for (const l of rigLegs()) { assert.equal(S(l.x, l.y, -40), 'a rig column'); assert.equal(S(l.x + l.r + 3, l.y, -40), null); }
  assert.equal(S(RIG.x, RIG.y, -30) && S(RIG.x + 1, RIG.y + 1, -30), null, 'between its columns is open water (the finish gate is there)');
  // a margin grows a thing sideways, not upward
  assert.equal(S(RING.hull + 5, 0, -10, 10), 'the ring'); assert.equal(S(60, 0, 1, 10), null);
});

test('a craft flown into the station is thrown back and told what it hit; one over the deck, or landed, is left alone; none of it costs anything far off', () => {
  const { sc, b, body } = mk();
  const frame = (x, y, z) => { // a model-frame point as a position in the body's turning frame (km)
    const n = v3.norm(v3.add(v3.add(v3.mul(b.nb, body.R), v3.mul(b.f, x / 1000)), v3.mul(b.r, y / 1000)));
    return v3.mul(n, body.R + b.h + z / 1000);
  };
  const fly = (from, to, speed = 0.05, kind = 'ship') => {
    const c = makeCraft(kind, [0, 0, 0]); c.fr = { kind: 'spin', id: body.id }; c.mode = 'normal'; c.gear = false;
    const o = ortho(v3.sub(frame(...to), frame(...from)), v3.norm(frame(...from))); c.f = o.f; c.r = o.r; c.u = o.u;
    c.p = frame(...from); c.v = v3.mul(c.f, speed); c.throttle = 0.5;
    const hits = [];
    for (let i = 0; i < 300; i++) { sc.t += 0.05; sc.mt += 0.05; flyStep(sc, c, { ...I }, 0.05); if (/Collision/.test(c.msg || '') && !hits.includes(c.msg)) hits.push(c.msg); }
    return { c, hits };
  };
  // in at the ring's wall from the sea side, under the deck: stopped, a collision said
  const w = fly([RING.hull + 80, -50, -6], [RING.hull - 40, -50, -6]);
  const L = localOf(b, body, v3.norm(w.c.p), v3);
  assert.ok(Math.hypot(L.x, L.y) > RING.hull, `still outside the wall (${Math.hypot(L.x, L.y).toFixed(0)} m)`);
  assert.ok(w.hits.length >= 1 && /the ring/.test(w.hits[0]), `told: ${w.hits[0]}`);
  // the same line flown over the deck (a few meters up) goes through unhindered
  const over = fly([RING.hull + 80, -50, 25], [RING.hull - 40, -50, 25]);
  assert.equal(over.hits.length, 0, 'over the deck, nothing');
  const Lo = localOf(b, body, v3.norm(over.c.p), v3);
  assert.ok(Lo.x < -RING.hull, `and it flew on over the ring and out the far side (x ${Lo.x.toFixed(0)} m)`);
  // into a rig column
  const l = rigLegs()[0], col = fly([l.x - 120, l.y, -12], [l.x + 20, l.y, -12], 0.05, 'skiff'); // (a small craft, under the deck's edge and over the water: the column is what stops it)
  assert.ok(col.hits.length >= 1 && /rig column/.test(col.hits[0]), `a column: ${col.hits[0]}`);
  // landed ships and ones far away are not looked at
  const far = makeCraft('ship', [0, 0, 0]); far.fr = { kind: 'spin', id: body.id }; far.mode = 'landed'; far.p = frame(20, 0, -10);
  flyStep(sc, far, { ...I }, 0.05); assert.ok(!/Collision/.test(far.msg || ''), 'landed: left alone');
  assert.ok(deckAt(sc, body, v3.norm(frame(...padAt(1), 0))), 'and the deck is still the deck');
});
