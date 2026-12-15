// The water race's kit (flight/watermesh.js, watertrack.js, racesession.js), after the concept kit sheets (assets/concepts/racing/water, gates): buoys in several styles (cans and cones,
// lane buoys, lattice towers, turn markers, spars, checkpoint towers, finish poles) with lit night variants and far levels of detail, the ring and arch gate families with their
// roles (start, finish, checkpoint), the start grid with its numbered slots, rails and start lights, the checkpoint and finish markers on the course; all of it plain polygons both renderers draw.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { neighbors } from '../src/space/galaxy.js';
import { basesIn } from '../src/space/ports.js';
import { systemScene } from '../src/flight/world3d.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { ringGateMesh, archGateMesh, buoyMesh, postMesh, gridMesh } from '../src/flight/watermesh.js';
import { rivalInput } from '../src/flight/race.js';
import { RaceSession } from '../src/flight/racesession.js';
import { KIND, TAG, ModelStore, bakePolys } from '../src/flight/gpu-models.js';
import { seaObstacles } from '../src/flight/watertrack.js';

const found = (() => {
  const s = fresh('water-kit-tests');
  for (const c of neighbors(s.space.galaxySeed, s.space.pos, 400, data.space)) if (basesIn(s.space.galaxySeed, c.id, data.space).some((x) => x.ocean)) return { id: c.id, seed: s.space.galaxySeed };
  return null;
})();
const scene = systemScene(found.seed, found.id, data.space, 3e6), base = scene.bases.find((b) => b.ocean), body = scene.byId[base.bodyId];
const spec = (shape, seed, storm = false) => ({ kind: 'water', shape, seed, baseId: base.id, storm });
const tris = (m) => m.reduce((s, p) => s + p.pts.length - 2, 0);
const STYLES = ['can', 'cone', 'spar', 'lane', 'tower', 'turn', 'check', 'finish'];
const glowing = (m) => m.filter((p) => p.kind === 'lamp' && (p.tag === 'glow' || p.tag === 'beacon')).length;
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

test('every kit prop is valid polygons both renderers take: three or more finite points, a color, a kind and tag the card knows, a unit normal or none; the card bakes each', () => {
  const props = [];
  for (const st of STYLES) for (const lod of [0, 1]) for (const lit of [false, true]) for (const side of [-1, 0, 1]) props.push([`buoy ${st} lod${lod} ${lit ? 'lit' : 'dim'} ${side}`, buoyMesh(st, lod, lit, side)]);
  for (const st of ['far', 'next', 'done', 'start']) for (const lod of [0, 1]) { props.push([`ring ${st} ${lod}`, ringGateMesh(st, 2, lod)]); for (const role of ['check', 'start', 'finish']) props.push([`arch ${st} ${lod} ${role}`, archGateMesh(st, 2, lod, role)]); }
  for (const lod of [0, 1]) { props.push([`post ${lod}`, postMesh(lod)]); for (const lit of [0, 2, 4]) props.push([`grid ${lod} ${lit}`, gridMesh(86, 34, lod, lit)]); }
  const store = new ModelStore(400);
  for (const [name, m] of props) {
    assert.ok(m.length > 8, `${name} has polygons`);
    for (const p of m) {
      assert.ok(p.pts.length >= 3 && p.pts.every((q) => q.length === 3 && q.every(Number.isFinite)), `${name}: points`);
      assert.ok(Array.isArray(p.c) && p.c.length === 3 && p.c.every((v) => v >= 0 && v <= 255), `${name}: color`);
      assert.ok(p.kind in KIND, `${name}: kind ${p.kind}`); assert.ok(!p.tag || p.tag in TAG, `${name}: tag ${p.tag}`);
      if (p.n) assert.ok(Math.abs(Math.hypot(...p.n) - 1) < 1e-6, `${name}: unit normal`);
    }
    const baked = store.mesh(name, m);
    assert.equal(baked.nPolys, m.length); assert.ok(baked.tris >= m.length && baked.nVerts === baked.tris * 3, `${name}: baked for the card`);
  }
  assert.ok(bakePolys(buoyMesh('tower', 0, true, 1), store.env).tris > 100);
});

test('triangle budgets for the software path: a mark is a hundred or two polygons near and a few dozen far, a gate a few hundred near and about a quarter of that far, the raft about 650', () => {
  const near = { can: 120, cone: 100, spar: 100, lane: 120, tower: 220, turn: 180, check: 240, finish: 140 };
  for (const st of STYLES) {
    const a = tris(buoyMesh(st, 0)), b = tris(buoyMesh(st, 1));
    assert.ok(a <= near[st], `${st}: ${a} triangles near (budget ${near[st]})`); assert.ok(b <= 70 && b <= a, `${st}: ${b} far`);
  }
  assert.ok(tris(ringGateMesh('far', 0, 0)) <= 500 && tris(ringGateMesh('far', 0, 1)) * 3 <= tris(ringGateMesh('far', 0, 0)), `ring ${tris(ringGateMesh('far', 0, 0))} / ${tris(ringGateMesh('far', 0, 1))}`);
  for (const role of ['check', 'start', 'finish']) assert.ok(tris(archGateMesh('far', 0, 0, role)) <= 640 && tris(archGateMesh('far', 0, 1, role)) * 3 <= tris(archGateMesh('far', 0, 0, role)), `arch ${role} ${tris(archGateMesh('far', 0, 0, role))} / ${tris(archGateMesh('far', 0, 1, role))}`);
  assert.ok(tris(gridMesh(86, 34, 0)) <= 800 && tris(gridMesh(86, 34, 1)) <= 300, `grid ${tris(gridMesh(86, 34, 0))} / ${tris(gridMesh(86, 34, 1))}`);
  assert.ok(tris(postMesh(0)) <= 120 && tris(postMesh(1)) < tris(postMesh(0)));
  // the meshes are kept: the same array each time (the card uploads each once)
  assert.equal(buoyMesh('tower', 0, true, 1), buoyMesh('tower', 0, true, 1)); assert.notEqual(buoyMesh('tower', 0, true, 1), buoyMesh('tower', 1, true, 1));
});

test('the buoy styles are their own: colors by side, a lit night variant that glows more, towers tall, turn markers broad, finish poles chequered, check towers lit only when they are the next', () => {
  const top = (m) => Math.max(...m.flatMap((p) => p.pts.map((q) => q[2]))), wide = (m) => Math.max(...m.flatMap((p) => p.pts.map((q) => Math.abs(q[1]))));
  assert.ok(top(buoyMesh('tower')) > 10 && top(buoyMesh('lane')) < 4 && top(buoyMesh('can')) < 5 && top(buoyMesh('spar')) > 7.5, 'heights of the kit');
  assert.ok(wide(buoyMesh('turn')) > 1.8 && wide(buoyMesh('turn')) > wide(buoyMesh('lane')), 'the turn marker is a big one');
  for (const st of ['lane', 'tower', 'turn', 'cone', 'can']) assert.ok(glowing(buoyMesh(st, 0, true, 1)) > glowing(buoyMesh(st, 0, false, 1)), `${st} glows more lit`);
  assert.ok(buoyMesh('turn', 0, true, -1).some((p) => p.kind === 'lamp' && same(p.c, [255, 70, 56])) && buoyMesh('turn', 0, true, 1).some((p) => p.kind === 'lamp' && same(p.c, [120, 255, 150])), 'turn marker red to port, green to starboard');
  const dark = (m) => m.filter((p) => same(p.c, [28, 30, 34])).length, pale = (m) => m.filter((p) => same(p.c, [236, 238, 232])).length;
  assert.ok(dark(buoyMesh('finish')) >= 2 && pale(buoyMesh('finish')) >= 2, 'a chequered pole');
  const cyan = (m) => m.filter((p) => p.kind === 'lamp' && same(p.c, [90, 235, 255])).length;
  assert.ok(cyan(buoyMesh('check', 0, true)) > 0 && cyan(buoyMesh('check', 0, false)) === 0, 'a checkpoint tower shows cyan when it is the next gate\'s');
});

test('the gate families: the ring has collars and ladders near, the arch a lattice and a display; the start and finish arches carry a chequered banner, the start its lights by the count, a checkpoint a signal box', () => {
  const orange = (m) => m.filter((p) => same(p.c, [230, 120, 40])).length, chequer = (m) => m.filter((p) => same(p.c, [28, 30, 34])).length;
  assert.ok(orange(ringGateMesh('far', 0, 0)) > orange(ringGateMesh('far', 0, 1)) + 20, 'ladders (and their rungs) only near');
  assert.ok(ringGateMesh('far', 0, 0).filter((p) => same(p.c, [170, 176, 180])).length >= 12, 'the collar blocks');
  assert.ok(chequer(archGateMesh('far', 0, 0, 'start')) >= 14 && chequer(archGateMesh('far', 0, 0, 'finish')) >= 14 && chequer(archGateMesh('far', 0, 0, 'check')) === 0, 'banner on the start and the finish only');
  assert.ok(archGateMesh('far', 0, 0, 'check').some((p) => p.kind === 'lamp' && same(p.c, [255, 190, 80])), 'a signal box with its amber');
  // the start lights: red one by one, green on go
  const lamps = (m, c) => m.filter((p) => p.kind === 'lamp' && same(p.c, c)).length;
  assert.equal(lamps(archGateMesh('start', 0, 0, 'start'), [255, 70, 50]), 0);
  assert.equal(lamps(archGateMesh('start', 2, 0, 'start'), [255, 70, 50]), 2); assert.equal(lamps(archGateMesh('start', 3, 0, 'start'), [255, 70, 50]), 3);
  assert.equal(lamps(archGateMesh('start', 4, 0, 'start'), [90, 255, 120]), 4); assert.equal(lamps(archGateMesh('start', 4, 0, 'start'), [255, 70, 50]), 0);
  // the next gate glows
  assert.ok(glowing(archGateMesh('next', 0, 0)) > glowing(archGateMesh('far', 0, 0)), 'the next gate\'s lamps glow');
  assert.ok(glowing(ringGateMesh('next', 0, 0)) > glowing(ringGateMesh('far', 0, 0)));
});

test('the start grid is a proper one: eight numbered slots, guard rails with a gap, four light pylons and, on the two front ones, start lights that count up and go green', () => {
  const g = gridMesh(86, 34, 0, 0), flat = g.filter((p) => same(p.c, [250, 250, 244])); // (the slots' numbers are painted white now, not pale yellow: watermesh.js NUMBER)
  assert.ok(flat.length >= 8 * 2 + 8, `numbers painted on the slots: ${flat.length} bars`);
  const slotMids = []; for (let row = 0; row < 4; row++) for (const side of [-1, 1]) slotMids.push([43 - 14 - row * 17 - (side > 0 ? 6 : 0) + 3.2, side * 8]);
  for (const [x, y] of slotMids) assert.ok(flat.some((p) => Math.hypot(p.pts[0][0] - x, p.pts[0][1] - y) < 2.4), `a number on the slot at (${x.toFixed(0)}, ${y})`);
  assert.ok(g.filter((p) => same(p.c, [230, 120, 40]) && p.pts.some((q) => q[2] > 1.3)).length >= 40, 'orange guard rails');
  assert.equal(gridMesh(86, 34, 1).filter((p) => same(p.c, [250, 250, 244])).length, 0, 'far: no numbers'); // (the numbers' new color, as on line 92)
  const front = (m, c) => m.filter((p) => p.kind === 'lamp' && same(p.c, c) && p.pts[0][0] > 30).length;
  assert.equal(front(gridMesh(86, 34, 0, 0), [255, 70, 50]), 0); assert.equal(front(gridMesh(86, 34, 0, 2), [255, 70, 50]), 4); assert.equal(front(gridMesh(86, 34, 0, 4), [90, 255, 120]), 8);
  assert.ok(g.filter((p) => p.kind === 'lamp' && same(p.c, [170, 240, 255])).length >= 8, 'flood lamps on the pylons');
});

test('the courses carry the kit: lane buoys between the cans, towers every fifth pair, turn markers at tight bends, checkpoint towers ahead of each gate, finish poles, every gate has its role; none in the way', () => {
  const seen = new Set(), obstacles = seaObstacles();
  for (const [shape, seed, storm] of [['circuit', 'a', false], ['circuit', 'b', false], ['circuit', 'c', true], ['p2p', 'c', false], ['p2p', 'd', false]]) {
    const tr = trackFromSpec(scene, spec(shape, seed, storm));
    for (const b of tr.buoys) seen.add(b.style);
    assert.ok(tr.gates.every((g) => g.role === (g.start ? 'start' : g.finish ? 'finish' : 'check')), 'a role for every gate');
    assert.equal(tr.gates.filter((g) => g.role === 'start').length, 1); if (shape === 'p2p') assert.equal(tr.gates.filter((g) => g.role === 'finish').length, 1);
    const lanes = tr.buoys.filter((b) => b.style === 'lane'), cans = tr.buoys.filter((b) => b.style === 'can' || b.style === 'cone'), towers = tr.buoys.filter((b) => b.style === 'tower');
    assert.ok(lanes.length > cans.length * 0.5 && towers.length >= 4 && cans.length > 20, `${shape} ${seed}: ${lanes.length} lane buoys, ${cans.length} cans and cones, ${towers.length} towers`);
    // checkpoint towers: a pair 60 m before each gate (the start's too on a circuit), tagged with the gate; finish poles at the finish
    for (const g of tr.gates) {
      const marks = tr.buoys.filter((b) => b.style === 'check' && b.gate === g.k);
      if (g.k === 0 && shape === 'p2p') { assert.equal(marks.length, 0); continue; }
      assert.equal(marks.length, 2, `a pair of checkpoint towers before gate ${g.k}`);
      for (const m of marks) assert.ok(Math.abs(Math.hypot(m.x - g.x, m.y - g.y) - Math.hypot(60, 27)) < 0.5, 'where they should be');
      assert.equal(new Set(marks.map((m) => m.side)).size, 2, 'one each side');
    }
    const fin = tr.buoys.filter((b) => b.style === 'finish');
    assert.ok(fin.length === 2, `${fin.length} finish poles`);
    // nothing in the station or the columns
    for (const b of tr.buoys) for (const o of obstacles) if (o.kind === 'leg' || o.kind === 'dome') assert.ok(Math.hypot(b.x - o.x, b.y - o.y) > o.r, `a ${b.style} buoy in ${o.name}`);
  }
  for (const st of ['can', 'cone', 'lane', 'tower', 'check', 'finish']) assert.ok(seen.has(st), `${st} marks on the courses`);
  assert.ok(seen.has('turn') || seen.has('spar'), 'bend markers');
});

test('the race draws the kit: near marks in full, far ones as the light model, lit ones at night, checkpoint towers glowing only for the next gate, the raft\'s lights counting down; on every frame', () => {
  const tr = trackFromSpec(scene, spec('circuit', 'a'));
  const rs = new RaceSession({ scene, body, track: tr, name: 'You', practice: false, rivals: 2, seed: 1, level: 1, craft: 'hover-racer' });
  rs.forceNight = false;
  const I0 = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false };
  for (let i = 0; i < 90; i++) { rs.step(1 / 60, rs.race.phase === 'grid' ? I0 : rivalInput(rs.race, rs.race.player, 1 / 60), null); scene.mt = 3e6 + i / 60; }
  const day = rs.view().models, byId = (v, p) => v.filter((m) => m.id.startsWith(p));
  const buoys = byId(day, 'race:buoy');
  assert.ok(buoys.length > 20 && buoys.every((m) => m.mesh === 'built' && Array.isArray(m.poly) && m.poly.length > 3), 'buoys drawn as built meshes');
  const sizes = new Set(buoys.map((m) => m.poly.length)); assert.ok(sizes.size >= 4, `several styles on show (${sizes.size} sizes)`);
  const nearTri = buoys.map((m) => tris(m.poly)), distinct = new Set(buoys.map((m) => m.poly)).size;
  assert.ok(Math.max(...nearTri) <= 260 && distinct >= 4, `${distinct} distinct meshes, none over 260 triangles`);
  const grid = day.find((m) => m.id === 'race:grid');
  assert.ok(grid && tris(grid.poly) > 400, 'the grid is drawn near, in full');
  const gateMeshes = byId(day, 'race:gate');
  assert.ok(gateMeshes.some((m) => tris(m.poly) > 300) && gateMeshes.some((m) => tris(m.poly) < 200), 'gates near in full, far as the light model');
  // night: the marks glow
  rs.forceNight = true;
  const night = byId(rs.view().models, 'race:buoy'), gl = (v) => v.reduce((s, m) => s + glowing(m.poly), 0);
  assert.ok(gl(night) > gl(buoys) * 1.2, `more lamps lit at night (${gl(night)} against ${gl(buoys)})`);
  // the checkpoint towers: only the next gate's are lit by day
  rs.forceNight = false;
  const cyanGlow = (m) => m.poly.some((p) => p.kind === 'lamp' && same(p.c, [90, 235, 255]) && p.tag === 'glow');
  assert.ok(rs.view().models.filter((m) => m.id.startsWith('race:buoy')).filter(cyanGlow).length <= 2, 'by day, the next gate\'s pair of checkpoint towers and no others');
  const grid2 = rs.view().models.find((m) => m.id === 'race:grid');
  assert.ok(grid2 && grid2.poly.length > 100);
});
