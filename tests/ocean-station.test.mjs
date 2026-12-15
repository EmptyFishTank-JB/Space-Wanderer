// The ocean station of a water world (flight/oceanstation.js, oceanmesh.js; walk/moonpool.js): a ring on the sea with a moon pool,
// four cantilevered pads, a derrick, a tower and a legged rig off its shoulder. It is a settlement of the water worlds in settled
// systems, ships set down on its pads (the deck, not the sea under it), its model is the site's own frame and not a mirror of it,
// and its concourse loads, walks and has the services.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { neighbors } from '../src/space/galaxy.js';
import { basesIn } from '../src/space/ports.js';
import { systemScene, v3, relief } from '../src/flight/world3d.js';
import { makeCraft, flyStep, ortho, requestDocking, altitude, placeOnGround } from '../src/flight/craft.js';
import { DECK_KM, DECK_M, PAD, padAt, RING, RIG, rigLegs, deckAt, localOf, oceanObstacles } from '../src/flight/oceanstation.js';
import { oceanStationMesh } from '../src/flight/oceanmesh.js';
import { GLYPHS } from '../src/render/gfx.js';
import { ports, board } from '../src/flight/missions.js';
import { moonpoolLayout, moonpoolSpot, moonpoolArrival, BLAST_X, ROOMS } from '../src/walk/moonpool.js';
import { buildWorld, walkable } from '../src/walk/world.js';
import { Walker } from '../src/walk/walker.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
// (the first systems near the start with an ocean station, found once)
const found = (() => {
  const s = fresh('ocean-station-tests'), out = [];
  for (const c of neighbors(s.space.galaxySeed, s.space.pos, 400, data.space)) {
    const b = basesIn(s.space.galaxySeed, c.id, data.space).find((x) => x.ocean);
    if (b) out.push({ id: c.id, seed: s.space.galaxySeed });
    if (out.length >= 6) break;
  }
  return out;
})();
const sceneOf = (k = 0) => systemScene(found[k].seed, found[k].id, data.space, 3e6);
const oceanOf = (sc) => sc.bases.find((b) => b.ocean);

test('water worlds in settled systems have an ocean station: on a water world, open sea, a deck over the water, four pads; the same every time', () => {
  assert.ok(found.length >= 3, `some nearby systems have one (${found.length})`);
  for (let k = 0; k < found.length; k++) {
    const sc = sceneOf(k), b = oceanOf(sc), body = sc.byId[b.bodyId];
    assert.equal(body.type, 'water_world');
    assert.equal(b.kind, 'base'); assert.ok(b.name && b.faction);
    assert.equal(b.h, DECK_KM); assert.equal(b.pads.length, 4);
    // (its own site: no ground leveled under it, there is none)
    assert.ok(!(body.flats || []).some((fl) => v3.dot(fl.n, b.nb) > 0.99999), 'no ground field under it');
    const again = oceanOf(sceneOf(k));
    assert.deepEqual([again.lat, again.lon, again.name], [b.lat, b.lon, b.name], 'deterministic');
    // it is listed as a port, with a board
    const p = ports(sc).find((q) => q.id === b.id);
    assert.ok(p && p.kind === 'base');
    assert.ok(board(sc, p, sc.mt ?? 3e6, null).length > 0, 'its board has work');
  }
});

test('the other settlements are as they were: an ocean station is added, never in place of one, and Sol is untouched', () => {
  const s = fresh('ocean-station-tests-2');
  const sol = basesIn(s.space.galaxySeed, 'real:sol', data.space);
  assert.ok(sol.every((b) => !b.ocean));
  for (const f of found) { const all = basesIn(f.seed, f.id, data.space); assert.equal(all.filter((b) => b.ocean).length, 1); assert.equal(all[all.length - 1].ocean, true, 'it comes last'); }
});

test('the pads are the model\'s own: each pad\'s place on the sea is where the model has it (the model is not mirrored), the tower to the north, the rig where the layout says', () => {
  const sc = sceneOf(0), b = oceanOf(sc), body = sc.byId[b.bodyId];
  const mesh = oceanStationMesh(0);
  b.pads.forEach((pad) => {
    const L = localOf(b, body, pad.nb, v3), [px, py] = padAt(pad.n);
    assert.ok(Math.hypot(L.x - px, L.y - py) < 0.5, `pad ${pad.n} on the ground at (${L.x.toFixed(1)}, ${L.y.toFixed(1)}), in the model at (${px.toFixed(1)}, ${py.toFixed(1)})`);
    // the model's pad ring and lamps for pad n lie round that place
    const ring = mesh.filter((q) => q.tag === 'padring' && q.pad === pad.n), mid = ring.reduce((s, q) => [s[0] + q.pts[0][0] / ring.length, s[1] + q.pts[0][1] / ring.length], [0, 0]);
    assert.ok(ring.length === 8 && Math.hypot(mid[0] - px, mid[1] - py) < 8, `pad ${pad.n} ring round its place`);
  });
  // north is +x and west +y: the site's frame (f north, r west) and the model's are the same hand (x cross y = up)
  assert.ok(v3.dot(v3.cross(b.f, b.r), b.u) > 0.999, 'right-handed: north x west = up');
  // the tower: the highest thing, to the north of the middle
  const top = mesh.reduce((m, q) => q.pts.reduce((mm, p) => (p[2] > mm[2] ? p : mm), m), [0, 0, -1e9]);
  assert.ok(top[0] > 60 && Math.abs(top[1]) < 12 && top[2] > 70, `the tower's mast at north (${top.map((v) => v.toFixed(0))})`);
  // the rig stands to the south-west of the middle, as RIG says (x south, y west)
  assert.ok(RIG.x < 0 && RIG.y > 0);
  const legHits = mesh.filter((q) => q.pts.every((p) => Math.hypot(p[0] - rigLegs()[0].x, p[1] - rigLegs()[0].y) < RIG.col + 1) && q.pts.some((p) => p[2] < -50));
  assert.ok(legHits.length >= 8, 'a rig column in the model where the layout has it');
});

test('a pad\'s number reads as it should seen from above with north up (as a settlement\'s do), not mirrored', () => {
  const mesh = oceanStationMesh(0);
  for (const n of [1, 2, 3, 4]) {
    const [px, py] = padAt(n), cell = 7, g = GLYPHS[String(n)];
    // the white squares of that pad's glyph: z 0.12, white, near the pad's middle (the landing H is yellow)
    const sq = mesh.filter((q) => q.pts.length === 4 && q.pts[0][2] === 0.12 && q.c[0] === 232 && Math.hypot(q.pts[0][0] - px, q.pts[0][1] - py) < 50);
    assert.equal(sq.length, g.split('').filter((c) => c === '1').length, `pad ${n}: its glyph's squares`);
    // north up on the screen: row = (px + 18 - x) / cell, east right = -y: column = (py + 10 - y) / cell
    const bits = Array(15).fill('0');
    for (const q of sq) { const x1 = Math.max(...q.pts.map((p) => p[0])), y1 = Math.max(...q.pts.map((p) => p[1])); const row = Math.round((px + 18 - x1) / cell), col = Math.round((py + 10 - y1) / cell); bits[row * 3 + col] = '1'; }
    assert.equal(bits.join(''), g, `pad ${n} reads ${n}`);
  }
});

test('on the water: the deck is a few meters up, the hull and its skirt and the rig\'s columns go down into the sea, a foam collar at the waterline, in two levels of detail', () => {
  const m0 = oceanStationMesh(0), m1 = oceanStationMesh(1);
  assert.ok(m0.length > 1500 && m1.length < m0.length / 2 && m1.length > 100, `levels ${m0.length} and ${m1.length}`);
  assert.equal(oceanStationMesh(0), m0, 'cached');
  for (const m of [m0, m1]) for (const q of m) { assert.ok(q.pts.length >= 3 && q.pts.every((p) => p.every(Number.isFinite))); if (q.n) assert.ok(Math.abs(Math.hypot(...q.n) - 1) < 1e-6); }
  const zs = m0.flatMap((q) => q.pts.map((p) => p[2]));
  assert.ok(Math.min(...zs) <= -RING.drop - 5 && Math.max(...zs) > 60, 'from deep under the water to the mast');
  // the waterline is DECK_M under the deck: foam there, and the rig's columns cross it
  const foam = m0.filter((q) => q.c[0] > 220 && q.pts.every((p) => Math.abs(p[2] + DECK_M - 0.25) < 1e-9));
  assert.ok(foam.length > 20, 'foam at the waterline');
  const leg = rigLegs()[0], through = m0.filter((q) => q.pts.some((p) => p[2] < -DECK_M - 5) && q.pts.some((p) => p[2] > -DECK_M + 3) && q.pts.every((p) => Math.hypot(p[0] - leg.x, p[1] - leg.y) < leg.r + 1.5));
  assert.ok(through.length > 0, 'a column through the water\'s surface');
  // the levels keep the same silhouette: the same reach out to the pads and the rig, the same lamps (tagged) on the tower and the rig
  const reach = (m) => Math.max(...m.flatMap((q) => q.pts.map((p) => Math.hypot(p[0], p[1]))));
  assert.ok(Math.abs(reach(m0) - reach(m1)) < 6, 'same reach');
  assert.ok(m1.filter((q) => q.tag === 'beacon').length >= 6 && m0.filter((q) => q.tag === 'beacon').length >= 12, 'beacons');
  assert.ok(m0.filter((q) => q.fine).length > 500 && m1.filter((q) => q.fine).length < 80, 'small gear flagged fine at the near level'); // (< 80, was < 40: the light model now keeps the deck-edge and tower lamps, flagged fine so they are still culled beyond 4 km)
  assert.ok(oceanObstacles().some((o) => o.kind === 'leg') && oceanObstacles().some((o) => o.kind === 'ring'));
});

test('ships set down on its pads: the deck is the ground over a pad, the sea elsewhere; a ship comes down on it and lands, cleared for the pad', () => {
  const sc = sceneOf(0), b = oceanOf(sc), body = sc.byId[b.bodyId];
  sc.mt = 3e6; sc.t = 0;
  const pad = b.pads[1];
  assert.ok(deckAt(sc, body, pad.nb) && deckAt(sc, body, pad.nb).h === DECK_KM, 'the deck over a pad');
  assert.equal(deckAt(sc, body, b.nb), null, 'and none at the ring\'s middle (the moon pool)');
  // a craft 60 m over its pad, gear down, falling gently
  const c = makeCraft('ship', [0, 0, 0]);
  c.fr = { kind: 'spin', id: body.id };
  c.p = v3.mul(pad.nb, body.R + DECK_KM + 0.06 + c.spec.clear); const o = ortho(b.f, pad.nb); c.f = o.f; c.r = o.r; c.u = o.u;
  c.gear = true; c.mode = 'normal'; c.v = v3.mul(pad.nb, -0.004); c.throttle = 0;
  assert.match(requestDocking(sc, c), /cleared for pad/);
  assert.equal(c.dockBase.base, b.id);
  c.dockBase.pad = pad.n;
  for (let i = 0; i < 3000 && c.mode !== 'landed'; i++) { sc.t += 0.05; sc.mt += 0.05; flyStep(sc, c, { ...I, up: -0.08 }, 0.05); }
  assert.equal(c.mode, 'landed', 'down');
  assert.equal(c.atBase, b.id, 'at the port');
  const a = altitude(sc, c);
  assert.ok(Math.abs(a.alt) < 0.002, `on the deck, not in the sea: ${a.alt}`);
  assert.ok(v3.len(c.p) - body.R > DECK_KM * 0.9, 'its feet at deck height');
  // the same ship, put down on the sea beside it, does not land (there is nothing to stand on)
  const d = makeCraft('ship', [0, 0, 0]);
  const off = v3.norm(v3.add(pad.nb, v3.mul(b.r, 0.2 / body.R))), P = v3.mul(off, body.R + 0.03);
  d.fr = c.fr; d.p = P; const o2 = ortho(b.f, off); d.f = o2.f; d.r = o2.r; d.u = o2.u; d.gear = true; d.mode = 'normal'; d.v = v3.mul(off, -0.004);
  for (let i = 0; i < 1200; i++) { sc.t += 0.05; sc.mt += 0.05; flyStep(sc, d, { ...I, up: -0.08 }, 0.05); }
  assert.notEqual(d.mode, 'landed', 'over the sea it hovers on its thrusters');
  // placing a craft on a pad puts it at deck height
  const e = makeCraft('ship', [0, 0, 0]); placeOnGround(sc, e, body.id, pad.nb, b.f);
  assert.ok(Math.abs(v3.len(e.p) - body.R - DECK_KM - e.spec.clear) < 1e-9);
  void relief;
});

test('the concourse: ten rooms joined, no problems, the services where the actions look, people in them, the blast doors one to each pad', () => {
  const sc = sceneOf(0), b = oceanOf(sc);
  const L = moonpoolLayout(b, 7, { crew: [] }), W = buildWorld(L, {});
  assert.deepEqual(W.problems, []);
  assert.equal(L.rooms.length, Object.keys(ROOMS).length); assert.equal(L.rooms.length, 10);
  // one connected whole, from the pad lobby
  const seen = new Set(['mp_gate']), q = ['mp_gate'];
  while (q.length) for (const n of W.links[q.pop()]) if (!seen.has(n)) { seen.add(n); q.push(n); }
  assert.equal(seen.size, 10, 'every room reachable from the pad lobby');
  for (const room of ['mp_bar', 'mp_market', 'mp_work', 'mp_med', 'mp_cargo', 'mp_gate']) assert.ok(seen.has(room));
  // each spot can be stood at and names its kind
  const kinds = ['board', 'race', 'market', 'outfit', 'crew', 'bar', 'med'];
  for (const k of kinds) { const [x, y] = L.spots[k]; assert.equal(moonpoolSpot(x, y).kind, k, k); assert.ok(walkable(W, 'deck', x, y), `${k} can be stood at`); }
  for (let n = 1; n <= 4; n++) { const a = moonpoolArrival(n); assert.deepEqual(moonpoolSpot(a.x, a.y - 0.2), { kind: 'gate', pad: n }); assert.ok(walkable(W, 'deck', a.x, a.y)); assert.equal(BLAST_X[n - 1], a.x); }
  // people: staff at their counters, walkers on routes through floor
  for (const role of ['bartender', 'clerk', 'stallholder', 'outfitter', 'medic', 'mechanic', 'dockhand']) assert.ok(L.npcs.some((p) => p.role === role), role);
  assert.ok(L.npcs.filter((p) => p.route).length >= 6);
  for (const p of L.npcs) if (p.role !== 'walker') assert.ok(walkable(W, 'deck', p.at[0], p.at[1]), `${p.role} stands on the floor`);
  for (const p of L.npcs.filter((p) => p.route)) for (const [x, y] of p.route) assert.ok(walkable(W, 'deck', x, y), `a walker's route point (${x}, ${y}) is floor`);
  // the same layout for the same seed
  assert.equal(moonpoolLayout(b, 7, { crew: [] }).mesh.polys.length, L.mesh.polys.length);
});

test('the concourse can be walked from the pad lobby, round the quay, into the bar, the market, the workshop, the medbay and the cargo bay', () => {
  const sc = sceneOf(0), b = oceanOf(sc), W = buildWorld(moonpoolLayout(b, 7), {}), w = new Walker(W);
  w.place('mp_gate', 0, -24);
  const go = (tx, ty) => { for (let i = 0; i < 1500; i++) { const dx = tx - w.x, dy = ty - w.y; if (Math.hypot(dx, dy) < 0.35) return true; w.yaw = Math.atan2(dy, dx); w.step(0.05, { fwd: 1 }); } return false; };
  const via = (room, ...pts) => { for (const [x, y] of pts) assert.ok(go(x, y), `reached (${x}, ${y}) on the way to the ${room}`); assert.equal(w.room.id, room); };
  via('mp_quay_e', [0, -20], [0, -10.5]);
  via('mp_quay_n', [9, -10.2], [12, -9.8], [12, 5.5]);
  via('mp_bar', [16.6, 5.5], [20, 6.2]);
  via('mp_market', [16.6, 5.5], [12, 5.5], [12, -5.5], [16.5, -5.5]);
  via('mp_quay_s', [12, -5.5], [12, -10.2], [9, -10.2], [-9, -10.2], [-12.4, -10.2], [-12.4, 5.5]);
  via('mp_med', [-16, 5.5]);
  via('mp_work', [-12.4, 5.5], [-12.4, -5.5], [-16, -5.5]);
  via('mp_quay_w', [-12.4, -5.5], [-12.4, 10.5], [-8, 10.2], [0, 10.2]);
  via('mp_cargo', [0, 14], [0, 18]);
  // nobody walks into the pool: the water's edge stops you
  w.place('mp_quay_w', 0, 9); w.yaw = -Math.PI / 2; for (let i = 0; i < 80; i++) w.step(0.05, { fwd: 1 });
  assert.ok(w.y >= 8 - 1e-6, 'held at the pool\'s edge');
});

test('the concourse is drawn facing inward, not mirrored: floors up, overheads down, every wall toward its room, the crew board and the departures on their walls\' room side', () => {
  const sc = sceneOf(0), b = oceanOf(sc), L = moonpoolLayout(b, 7), polys = L.mesh.polys;
  assert.ok(polys.length > 800 && polys.every((p) => p.uv && p.tex && p.mid && p.room && ROOMS[p.room]));
  const roomC = (id) => { const r = ROOMS[id].r; return [(r[0] + r[1]) / 2, (r[2] + r[3]) / 2]; };
  let walls = 0;
  for (const p of polys) {
    if (!p.n) continue;
    if (Math.abs(p.n[2]) > 0.99 && Math.abs(p.mid[2]) < 0.001 && p.name !== 'The moon pool') assert.ok(p.n[2] > 0, `a floor faces up (${p.room})`);
    if (Math.abs(p.n[2]) > 0.99 && p.mid[2] > ROOMS[p.room].h - 0.1) assert.ok(p.n[2] < 0, `an overhead faces down (${p.room})`);
    if (Math.abs(p.n[2]) < 0.01 && p.pts.length === 4 && p.name === ROOMS[p.room].name && p.rad > 0.5) {
      walls++; const c = roomC(p.room);
      const [x0, x1, y0, y1] = ROOMS[p.room].r, onEdge = [Math.abs(p.mid[0] - x0), Math.abs(p.mid[0] - x1), Math.abs(p.mid[1] - y0), Math.abs(p.mid[1] - y1)].some((d) => d < 0.02);
      if (onEdge) assert.ok(p.n[0] * (c[0] - p.mid[0]) + p.n[1] * (c[1] - p.mid[1]) > 0, `a wall of the ${p.room} faces into it`);
    }
  }
  assert.ok(walls > 40, `${walls} wall faces checked`);
  void roomC;
  // the screens: the departures board is on the lobby's quay wall facing into the lobby (south), the crew board on the bar's north wall facing south
  const face = (name, test) => polys.filter((p) => p.name === name && p.n).some(test);
  assert.ok(face('Departures', (p) => p.n[1] < -0.99 && p.mid[1] < -12.0 && p.mid[1] > -12.2), 'departures: on the wall, facing the lobby');
  assert.ok(face('Crew board', (p) => p.n[0] < -0.99 && p.mid[0] > 25.9), 'crew board: on the bar\'s wall, facing in');
});
