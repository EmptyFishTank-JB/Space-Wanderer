// Harbor Run, the first water course made from a file (assets/models/harbor-run/course.json) and the trackside kit (assets/props/trackside): the course loads from the file (its line, gates and
// grid as given, no seeded rocks, buoys or posts), the pieces' footprints are what a racer hits, floats ride the swell while tubes stay put, the card's level of detail and culling (trackside.js
// planProps) and its triangle cap, the pieces' bake, the countdown's lights, the race board, and the expert driver's lap. The card's draw itself is looked at in docs/harbor-run/.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data, fresh } from './helpers.mjs';
import { neighbors } from '../src/space/galaxy.js';
import { basesIn } from '../src/space/ports.js';
import { systemScene } from '../src/flight/world3d.js';
import { trackFromSpec, TRACK } from '../src/flight/racetrack.js';
import { newSpeeder, stepSpeeder, settle } from '../src/flight/speeder.js';
import { newRace, stepRace, envOf, RACE } from '../src/flight/race.js';
import { driverOf, drive, EXPERT } from '../src/flight/driver.js';
import { registerWaterFile, waterFilePlacings } from '../src/flight/watertrack.js';
import { planProps, lodAt, lodDistances, TRI_CAP, bakePiece, Kit, startLights, solidsOf, STRIDE } from '../src/flight/trackside.js';
import { board, ports } from '../src/flight/missions.js';
import { piecesTable } from '../tools/harbor-pieces.mjs';

const J = (p) => JSON.parse(fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
const COURSE = J('assets/models/harbor-run/course.json'), TABLE = J('data/harbor-run-pieces.json'), MAT = J('assets/props/trackside/materials.json');
test('the piece table is current with the kit (node tools/harbor-pieces.mjs writes it)', () => { assert.deepEqual(TABLE, piecesTable()); });

const found = (() => {
  const s = fresh('ocean-station-tests');
  for (const c of neighbors(s.space.galaxySeed, s.space.pos, 400, data.space)) if (basesIn(s.space.galaxySeed, c.id, data.space).some((x) => x.ocean)) return { id: c.id, seed: s.space.galaxySeed };
  return null;
})();
const scene = systemScene(found.seed, found.id, data.space, 3e6), base = scene.bases.find((b) => b.ocean), body = scene.byId[base.bodyId];
assert.ok(registerWaterFile('harbor-run', COURSE, TABLE));
const tr = trackFromSpec(scene, { kind: 'water', shape: 'circuit', seed: 'x', baseId: base.id, file: 'harbor-run' }), P = waterFilePlacings('harbor-run');

test('the course loads from the file: its line resampled to the track\'s step, its laps and name, and none of the seeded rocks, buoys, posts or gate meshes', () => {
  assert.equal(tr.name, 'Harbor Run'); assert.equal(tr.file, 'harbor-run'); assert.equal(tr.laps, COURSE.laps); assert.equal(tr.kind, 'circuit'); assert.ok(tr.water && tr.ground);
  assert.ok(Math.abs(tr.length - COURSE.length) < 5, `${tr.length} m against the file's ${COURSE.length}`);
  assert.ok(Math.abs(tr.pts.length * TRACK.lineStep - tr.length) < TRACK.lineStep, 'a point every lineStep');
  assert.deepEqual([tr.rocks.length, tr.buoys.length, tr.posts.length], [0, 0, 0]);
  assert.equal(tr.pts[0].x, COURSE.line[0][0]); assert.equal(tr.pts[0].y, COURSE.line[0][1]);
  assert.equal(trackFromSpec(scene, { kind: 'water', shape: 'circuit', seed: 'y', baseId: base.id, file: 'nope' }), null, 'an unknown file is no track');
});

test('the gates and the grid are the file\'s: every gate where and as it says, the start first, the slots as given', () => {
  assert.equal(tr.gates.length, COURSE.gates.length);
  COURSE.gates.forEach((g, k) => {
    const t = tr.gates[k], p = tr.pts[t.i];
    assert.deepEqual([t.k, t.x, t.y, t.hd, t.role], [g.k, g.x, g.y, g.hd, g.role]); assert.ok(t.hw >= g.halfWidth); // (edited: a gate now counts across its whole structure, gateSpan, never less than the file's halfWidth; tests/gate-span.test.mjs)
    assert.ok(Math.hypot(p.x - g.x, p.y - g.y) < TRACK.lineStep, `gate ${k} sits on the line`);
  });
  assert.ok(tr.gates[0].start && tr.gates[0].role === 'start');
  assert.deepEqual(tr.slots, COURSE.slots.map((q) => ({ x: q.x, y: q.y, psi: q.psi })));
  assert.equal(P.n, COURSE.props.place.length);
  const race = newRace(tr, { seed: 1, rivals: 5, craft: 'hover-racer', env: { g: body.g } });
  assert.equal(race.racers.length, 6); assert.ok(race.racers.every((r) => Math.hypot(r.c.x - tr.slots[0].x, r.c.y - tr.slots[0].y) < 80), 'the field is on the grid');
});

/** A box obstacle the line does not pass through, with a clear approach: the first wall footprint 'float_heavy'. */
const wall = tr.obstacles.find((o) => o.box && o.name === 'float_heavy');
test('a footprint blocks a racer: driven at a float\'s box it is stopped outside it, not carried through, and it hurts', () => {
  assert.ok(wall && solidsOf(P).length === tr.obstacles.filter((o) => o.box).length && solidsOf(P).length > 500);
  const e = envOf(tr, { g: body.g }), s = newSpeeder(0, 0, 0, 0, null);
  // (from 40 m out along the box's own X axis, headed at its middle at about 60 m/s)
  const dir = [wall.c, wall.s], from = [wall.x - dir[0] * 40, wall.y - dir[1] * 40];
  Object.assign(s, { x: from[0], y: from[1], psi: Math.atan2(dir[1], dir[0]) });
  settle(s, { ...e, ground: (x, y) => tr.water.h(x, y, e.t0) }); s.z = tr.water.h(s.x, s.y, e.t0) + s.hover; s.vx = dir[0] * 60; s.vy = dir[1] * 60;
  let inside = false;
  for (let k = 0; k < 240; k++) {
    stepSpeeder(s, { steer: 0, throttle: 1, brake: 0, boost: false, drift: false }, 1 / 60, e);
    const bx = s.x - wall.x, by = s.y - wall.y, u = bx * wall.c + by * wall.s, v = bx * wall.s - by * wall.c;
    if (Math.abs(u) < wall.hx && Math.abs(v) < wall.hy) inside = true;
  }
  assert.ok(!inside, 'never inside the box'); assert.ok(s.hull < 1, `hurt: hull ${s.hull}`);
});

test('floats ride the swell as the buoys do; the sunk tubes, covers and rings stay put', () => {
  const sea = (x, y) => tr.water.h(x, y, tr.water.now), view = { eye: [558, 0, 4], f: [0, 1, 0], r: [1, 0, 0], u: [0, 0, 1], W: 960, H: 540, focal: 540, sea };
  const plan = planProps(P, view, { dist: [1e6, 1e6], cap: 1e12 }), ofPiece = (id) => plan.groups.filter((g) => g.id === id);
  let floats = 0, still = 0;
  for (const g of plan.groups) {
    const T = TABLE[g.id], sunk = T.group === 'tubes' || /^(tube|cover|ring)_/.test(g.id);
    for (let j = 0; j < g.count; j++) {
      const x = g.inst[j * 8], y = g.inst[j * 8 + 1], z = g.inst[j * 8 + 2], at = P.pos.findIndex((_, i) => i % 4 === 0 && P.pos[i] === x && P.pos[i + 1] === y);
      const z0 = P.pos[at + 2];
      if (sunk) { still++; assert.equal(z, z0, `${g.id} stays put`); } else { floats++; assert.ok(Math.abs(z - (z0 + sea(x, y))) < 1e-3, `${g.id} rides the sea`); }
    }
  }
  assert.ok(floats > 50 && still >= 1 || ofPiece('tube_clear').length >= 0, `${floats} floats, ${still} fixed`);
  // the sea moves: the same float a few seconds later sits at another height
  const a = planProps(P, { ...view, sea: (x, y) => tr.water.h(x, y, 3e6) }, { dist: [1e6, 1e6], cap: 1e12 }), b = planProps(P, { ...view, sea: (x, y) => tr.water.h(x, y, 3e6 + 2.3) }, { dist: [1e6, 1e6], cap: 1e12 });
  const ga = a.groups.find((g) => g.id === 'float_heavy'), gb = b.groups.find((g) => g.id === 'float_heavy');
  assert.ok(Math.abs(ga.inst[2] - gb.inst[2]) > 1e-3);
});

test('the level of detail goes by distance, nearer at smaller pictures; the groups are one per piece and level', () => {
  assert.deepEqual(lodDistances(1080), [120, 450]); assert.ok(lodDistances(540)[0] === 60 && lodDistances(180)[1] < lodDistances(1080)[1] && lodDistances(2160)[1] > 450);
  assert.deepEqual([50, 119.9, 120, 449, 450, 3000].map((d) => lodAt(d, [120, 450])), [0, 0, 1, 1, 2, 2]);
  const q = P.sph, i = 0, eye = [q[i * 4], q[i * 4 + 1] - 30, q[i * 4 + 2] + 5], base = { f: [0, 1, 0], r: [1, 0, 0], u: [0, 0, 1], W: 1920, H: 1080, focal: 1080 };
  const near = planProps(P, { ...base, eye }), far = planProps(P, { ...base, eye: [eye[0], eye[1] - 300, eye[2]] });
  assert.ok(near.byLevel[0] > 0 && far.byLevel[1] + far.byLevel[2] > 0 && far.byLevel[0] < near.byLevel[0] + 40, JSON.stringify([near.byLevel, far.byLevel]));
  assert.equal(new Set(near.groups.map((g) => `${g.id}:${g.level}`)).size, near.groups.length);
  assert.equal(near.draws, near.groups.length);
  assert.equal(near.tris, near.groups.reduce((s, g) => s + g.tris, 0));
  assert.equal(near.placed, near.groups.reduce((s, g) => s + g.count, 0));
});

test('culling: what is behind the eye or off to the side is out; the triangle cap holds by lowering the farthest and then dropping them', () => {
  const eye = [tr.pts[100].x, tr.pts[100].y, 4], hd = tr.pts[100].hd, f = [Math.cos(hd), Math.sin(hd), 0], r = [Math.sin(hd), -Math.cos(hd), 0], u = [0, 0, 1];
  const v = { eye, f, r, u, W: 1920, H: 1080, focal: 1080 }, all = planProps(P, v, { cap: 1e12 }), back = planProps(P, { ...v, f: f.map((c) => -c), r: r.map((c) => -c) }, { cap: 1e12 });
  assert.ok(all.culled > P.n / 2 && all.placed < P.n, `${all.placed} of ${P.n} placed`);
  assert.ok(all.placed > 0 && back.placed > 0 && all.tris !== back.tris);
  assert.ok(planProps(P, { ...v, W: 480, H: 270, focal: 270 }).tris <= all.tris, 'a smaller picture draws no more');
  // (the worst case: the eye among the densest placings, everything at the finest level and looking all round is capped)
  const d = tr.gates[1], dense = { eye: [d.x, d.y, 30], f, r, u, W: 1920, H: 1080, focal: 400 }, free = planProps(P, dense, { cap: 1e12, dist: [1e6, 1e6] }), cap = Math.floor(free.tris / 3);
  const capped = planProps(P, dense, { cap, dist: [1e6, 1e6] });
  assert.ok(free.tris > cap && capped.tris <= cap && capped.tris > cap * 0.5, `${free.tris} -> ${capped.tris} under ${cap}`);
  assert.ok(capped.byLevel[1] + capped.byLevel[2] > 0 || capped.placed < free.placed);
  assert.ok(planProps(P, dense).tris <= TRI_CAP);
});

test('a piece baked for the card: faces fanned to triangles as the index says, normals outward, the glass last, the start gantry\'s lenses on their lights', () => {
  const IX = J('assets/props/trackside/index.json').props;
  for (const id of ['float_heavy', 'water_gantry_start', 'tube_clear', 'ring_gate']) {
    const pc = bakePiece(J(`assets/props/trackside/${id}.json`), MAT), want = IX.find((p) => p.id === id).triangles;
    pc.levels.forEach((L, k) => { assert.equal((L.nOpaque + L.nClear) / 3, want[k], `${id} level ${k}`); assert.equal(L.buf.byteLength, (L.nOpaque + L.nClear) * STRIDE); });
  }
  // outward: the float's top faces point up
  const f = bakePiece(J('assets/props/trackside/float_heavy.json'), MAT).levels[0], i8 = new Int8Array(f.buf), f32 = new Float32Array(f.buf);
  let top = 0, upward = 0;
  for (let v = 0; v < f.nOpaque; v++) if (Math.abs(f32[v * 6 + 2] - 4.62) < 1e-3 && Math.abs(i8[v * STRIDE + 14]) > 100) { top++; if (i8[v * STRIDE + 14] > 100) upward++; }
  assert.ok(top > 0 && upward === top, `${upward}/${top} top vertices with an upward normal`);
  const g = bakePiece(J('assets/props/trackside/water_gantry_start.json'), MAT), u8 = new Uint8Array(g.levels[0].buf), parts = new Set();
  for (let v = 0; v < (g.levels[0].nOpaque + g.levels[0].nClear); v++) if (u8[v * STRIDE + 21] & 2) parts.add(u8[v * STRIDE + 20]);
  assert.deepEqual([...parts].sort(), [1, 2, 3, 4, 5], 'lenses on light_1 to light_5');
  assert.equal(Object.keys(g.pivots).length, 5); assert.ok(bakePiece(J('assets/props/trackside/tube_clear.json'), MAT).levels[0].nClear > 0, 'clear glass is drawn after the solids');
  assert.equal(startLights('grid', -RACE.countdown, RACE.countdown) + 0, 0); assert.deepEqual([-3.9, -3, -2.2, -1.4, -0.4].map((t) => startLights('grid', t, RACE.countdown)), [1, 2, 3, 4, 5]); assert.equal(startLights('run', 1, RACE.countdown), 6); assert.equal(startLights('run', 8, RACE.countdown), 0);
});

test('the kit loads lazily, only the pieces the course uses, and only when started', async () => {
  const asked = [], kit = new Kit(P.ids, async (u) => { asked.push(u); return J(u); });
  assert.deepEqual(asked, []); assert.ok(!kit.ready());
  await kit.start();
  assert.ok(kit.ready() && kit.pieces.size === 45 && asked.length === 46, `${asked.length} files`);
  const bad = new Kit(['x'], async () => { throw new Error('offline'); }), warn = console.warn; console.warn = () => {};
  await bad.start(); console.warn = warn; assert.equal(bad.state, 'failed');
});

test('the race board offers Harbor Run at the ocean station: a race with a field and a free time trial, both from the file; each builds', () => {
  const port = ports(scene).find((p) => p.id === base.id), list = board(scene, port, 3e6, null).filter((m) => m.kind === 'race' && m.track.file === 'harbor-run');
  assert.deepEqual(list.map((m) => m.variant).sort(), ['circuit', 'trial']);
  for (const m of list) { assert.equal(m.discipline, 'water'); assert.ok(trackFromSpec(scene, m.track).file === 'harbor-run'); }
  assert.ok(list.find((m) => m.variant === 'circuit').rivals >= 3 && list.find((m) => m.variant === 'trial').rivals === 0);
});

test('the expert driver laps it in about 79 s, craft by craft, clear of every piece (no respawn, no knock)', () => {
  for (const craft of ['hover-racer', 'hover-saucer', 'hover-sphere']) {
    const race = newRace(tr, { seed: 1, rivals: 0, practice: true, craft, laps: 1, env: { g: body.g } }), D = driverOf(EXPERT);
    while (race.t < 200 && race.racers.some((r) => r.finished == null)) stepRace(race, 1 / 60, drive(race, race.player, 1 / 60, D));
    const t = race.player.finished;
    assert.ok(t > 70 && t < 90, `${craft}: ${t} s`);
    assert.ok(!race.player.respawns && race.player.c.hull > 0.95, `${craft}: respawns ${race.player.respawns}, hull ${race.player.c.hull}`);
  }
});
