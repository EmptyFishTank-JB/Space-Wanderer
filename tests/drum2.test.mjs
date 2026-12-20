// The redesigned drum (drum2, 2026-12-20): the chamfered cube and its collision solid, the pads at 3:4 and clear of obstacles, the pads' lifts and the bays
// under them, the lane lights and lanes, the built models' budgets and their agreement with the game's numbers, and the LOD plan with no pop.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data, fresh } from './helpers.mjs';
import { STATION, PADS, PAD_SIZES, PAD_X, FACES, stationClear, hullDepth, inDrum, inHangar, sizeOf, fitsPad, v3, systemScene, stationFrame } from '../src/flight/world3d.js';
import { hullFaces, areaOf } from '../src/flight/drumshape.js';
import { drumLamps, drumLanes, approachRings, guidanceLamps } from '../src/flight/drumlamps.js';
import { liftPose, liftRest, visitLift, travelOf, LIFT_TOTAL, padLiftMesh, hatchLeafMesh, liftModels, playerLift, COAMING, bayMesh } from '../src/flight/bays.js';
import { makeCraft, flyStep, placeOnPad } from '../src/flight/craft.js';
import { loadHdModel, hdModel, resetLodMemory } from '../src/models/index.js';
import { stationParts, stationPolysOf } from '../src/flight/drumhd.js';
import { stationMesh } from '../src/flight/models.js';
import { stationIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
const close = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const IDS = ['drum', 'drum-hangar', 'drum-bay-s', 'drum-bay-m', 'drum-bay-l'];
await Promise.all(IDS.map(loadHdModel));
function stationScene() {
  const s = fresh('drum2-tests');
  const sys = [{ id: s.space.systemId }, ...neighbors(s.space.galaxySeed, s.space.pos, 250, data.space)].find((c) => stationIn(s.space.galaxySeed, c.id, data.space));
  return systemScene(s.space.galaxySeed, sys.id, data.space, 3e6);
}

test('the drum is a cube as long as it is wide, chamfered to an octagon, then chamfered back half a side on every rim edge', () => {
  const side = 1800 / (1 + Math.SQRT2);
  assert.equal(STATION.L, 1800);
  assert.ok(close(STATION.apothem, 900) && close(STATION.side, side) && close(STATION.rim, side / 2) && close(STATION.plate, 900 - side / 2));
  assert.ok(close(STATION.R, 900 / Math.cos(Math.PI / 8), 1e-9), 'R is the corners\' radius');
  const F = hullFaces();
  assert.equal(F.length, 26, '2 plates, 8 sides, 16 chamfers');
  const by = (k) => F.filter((f) => f.kind === k);
  assert.equal(by('plate').length, 2); assert.equal(by('side').length, 8); assert.equal(by('chamfer').length, 16);
  for (const f of by('side')) assert.ok(Math.abs(areaOf(f.pts) - side * (1800 - 2 * STATION.rim)) < 5, 'a side is 745.6 by 1054.4');
  for (const f of by('plate')) assert.equal(f.pts.length, 8, 'the end plates are octagons');
  // the plate's side is the octagon of apothem 527.2: 2 * 527.2 * tan 22.5
  const pl = by('plate')[0].pts, e0 = Math.hypot(pl[0][1] - pl[1][1], pl[0][2] - pl[1][2]);
  assert.ok(close(e0, 2 * STATION.plate * Math.tan(Math.PI / 8), 1e-6));
  // every face is on the solid: its points are on its boundary (depth 0), the solid contains them all
  for (const f of F) for (const p of f.pts) assert.ok(Math.abs(hullDepth(p)) < 1e-5, `${f.kind} ${f.k}: ${hullDepth(p)}`);
  // the chamfer's slope is 45 degrees: it goes in by the setback over the setback's distance along the axis
  assert.ok(close(hullDepth([STATION.L / 2 - STATION.rim, 0, 899.99]), 0.01 / Math.SQRT2 * Math.SQRT2, 0.02) || hullDepth([STATION.L / 2 - STATION.rim, 0, 899.99]) >= 0);
});

test('the collision solid is the chamfered cube: the rim is cut away, the slot and the hangar are open', () => {
  const sc = stationScene();
  assert.ok(inDrum([0, 0, 0]) && inDrum([0, 0, 880]), 'the middle, and under the side');
  assert.ok(!inDrum([850, 700, 0]), 'out past the chamfer where the old prism would have had hull');
  assert.ok(inDrum([850, 400, 0]) && inDrum([700, 600, 0]));
  assert.ok(stationClear([850, 700, 0], [20, 20, 20], 'drum'), 'clear of the chamfer');
  assert.ok(!stationClear([840, 520, 0], [20, 20, 20], 'drum'), 'on the chamfer it is solid');
  assert.ok(!stationClear([880, 300, 0], [20, 20, 20], 'drum'), 'the front plate beside the slot is solid');
  assert.ok(!stationClear([880, 0, 0], [30, 10, 80], 'drum'), 'turned across, the slot does not take it');
  assert.ok(stationClear([800, 0, 0], [30, 30, 10], 'drum'), 'the tunnel takes a ship square to it');
  assert.ok(stationClear([0, 0, 0], [30, 30, 10], 'drum') && inHangar([0, 0, 0]));
  assert.ok(!stationClear([STATION.hangar.x[1] + 20, 120, 0], [10, 10, 10], 'drum'), 'the tunnel\'s wall');
  assert.ok(sc.station, 'a station in the test system');
});

test('the pads are 3:4, longer than wide where they were, a face\'s five fit with clearance and keep apart', () => {
  assert.deepEqual(PAD_SIZES, { S: { len: 40, wid: 30, name: 'small' }, M: { len: 80, wid: 60, name: 'medium' }, L: { len: 170, wid: 127.5, name: 'large' } });
  for (const k of ['S', 'M', 'L']) assert.ok(close(PAD_SIZES[k].wid / PAD_SIZES[k].len, k === 'S' ? 0.75 : 0.75, 1e-9), `${k} is 3:4`);
  assert.equal(PADS.length, 40);
  const faceW = 2 * STATION.hangar.A * Math.tan(Math.PI / 8); // (the width of a hangar face at apothem 330: 273 m)
  for (let f = 0; f < 8; f++) {
    const ps = PADS.filter((p) => p.face === f).sort((a, b) => a.c[0] - b.c[0]);
    assert.equal(ps.length, 5, `face ${f}`);
    assert.deepEqual(ps.map((p) => p.size), ['L', 'M', 'M', 'S', 'S']);
    for (const p of ps) {
      assert.ok(p.wid / 2 + COAMING + 20 < faceW / 2, `pad ${p.n} has 20 m of clear wall either side of its coaming`);
      assert.ok(p.c[0] - p.len / 2 - COAMING > STATION.hangar.x[0] + 30 && p.c[0] + p.len / 2 + COAMING < STATION.hangar.x[1] - 400, 'inside the hangar, the front 400 m left for the way in');
    }
    for (let i = 1; i < ps.length; i++) assert.ok(ps[i].c[0] - ps[i].len / 2 - (ps[i - 1].c[0] + ps[i - 1].len / 2) >= 60, 'a gap of 60 m or more between neighbors (the gantries stand in them)');
  }
  assert.deepEqual(PAD_X.map((x) => x[0]), [-620, -420, -250, -90, 60]);
  // a size class from the footprint: the wider M takes a ship up to 56 m across
  assert.equal(sizeOf(70, 55), 'M'); assert.equal(sizeOf(70, 58), 'L'); assert.equal(sizeOf(30, 22), 'S');
  assert.ok(fitsPad('M', PADS.find((p) => p.size === 'L')) && !fitsPad('L', PADS.find((p) => p.size === 'M')));
});

test('the built hangar has nothing over a pad: no crane, tank, catwalk or prop in a pad\'s footprint or the column above it', () => {
  const hang = hdModel('drum-hangar');
  assert.ok(hang, 'the hangar model is built');
  const polys = stationPolysOf(hang, 0);
  let bad = 0, worst = null;
  for (const pad of PADS) {
    const T = [0, pad.up[2], -pad.up[1]];
    for (const f of polys) {
      for (const p of f.pts) {
        const rel = v3.sub(p, pad.c), h = v3.dot(rel, pad.up), x = rel[0], t = v3.dot(rel, T);
        // (the coaming's rim is the frame of the opening, the shaft's walls go down: anything higher than 2.5 m over the wall's plane, inside the opening's footprint and up to the axis, is an obstacle)
        if (h > 2.6 && Math.abs(x) < pad.len / 2 && Math.abs(t) < pad.wid / 2) { bad++; worst = worst || { pad: pad.n, h, x, t }; }
      }
    }
  }
  assert.equal(bad, 0, JSON.stringify(worst));
});

test('the lights: the slot\'s green and red, the tunnel\'s run, twelve approach rings, beacons, the pad lights and the guidance lanes', () => {
  const L = drumLamps(), by = (t) => L.filter((l) => l.tag === t);
  assert.equal(by('slotL').length, 5); assert.equal(by('slotR').length, 5);
  for (const l of by('slotL')) assert.ok(l.pts[0][1] > 0 && l.c[1] > 200, 'green to +Y');
  for (const l of by('slotR')) assert.ok(l.pts[0][1] < 0 && l.c[0] > 200, 'red to -Y');
  assert.equal(by('approach').length, 48);
  const rings = approachRings();
  assert.equal(rings.length, 12);
  rings.forEach((R, i) => { assert.equal(R.x, STATION.L / 2 + 250 * (i + 1)); assert.deepEqual(R.lamps.map((l) => l.side), ['port', 'starboard', 'above', 'below']); });
  for (const l of by('approach')) { if (l.pts[0][2] > 0 && Math.abs(l.pts[0][1]) < 30) assert.ok(l.c[2] > 240, 'white-blue above'); }
  assert.equal(new Set(by('approach').map((l) => l.i)).size, 12);
  assert.equal(by('chase').filter((l) => l.pts[0][0] > STATION.hangar.x[1]).length, 40, 'ten a wall down the tunnel');
  assert.ok(by('chase').length > 40, 'and the guidance lanes in the hangar run the same way');
  assert.equal(by('beacon').length, 9);
  const G = guidanceLamps();
  assert.ok(G.length > 400 && G.every((g) => Math.abs(g.n[1] * FACES[0][1] + g.n[2] * FACES[0][2]) <= 1));
  // the pads' lights are the lifts' (padlight, flashing on the cleared pad; the ring flashes too)
  for (const pad of [PADS[0], PADS[7], PADS[39]]) {
    const m = padLiftMesh(pad, 'free'), pl = m.filter((p) => p.tag === 'padlight'), pr = m.filter((p) => p.tag === 'padring');
    assert.equal(pl.length, 2 * (pad.size === 'S' ? 3 : pad.size === 'M' ? 5 : 8)); assert.equal(pr.length, 4);
    assert.ok(m.every((p) => p.tag !== 'padlight' || p.pad === pad.n));
  }
  // the status post: green free, amber assigned, red taken
  const post = (st) => padLiftMesh(PADS[2], st).find((p) => p.kind === 'lamp' && !p.tag && p.pts.length === 4 && p.pts[0][2] > 6).c;
  assert.deepEqual(post('free'), [90, 255, 140]); assert.deepEqual(post('assigned'), [255, 200, 90]); assert.deepEqual(post('taken'), [255, 90, 80]);
  assert.notEqual(padLiftMesh(PADS[2], 'free'), padLiftMesh(PADS[2], 'taken'), 'a mesh a status');
  assert.equal(padLiftMesh(PADS[2], 'free'), padLiftMesh(PADS[2], 'free'), 'made once');
});

test('the lanes: one inbound and one outbound for each pad, from beyond the corridor through the slot and the tunnel to over the pad, and a holding loop', () => {
  const lanes = drumLanes(), inb = lanes.filter((l) => l.kind === 'inbound'), out = lanes.filter((l) => l.kind === 'outbound');
  assert.equal(inb.length, 40); assert.equal(out.length, 40); assert.equal(lanes.filter((l) => l.kind === 'holding').length, 1);
  for (const l of inb) {
    const pad = PADS[l.pad - 1], P = l.points;
    assert.ok(P[0][0] > STATION.L / 2 + 3000, 'starts beyond the corridor\'s end');
    assert.deepEqual(P[1], [STATION.L / 2, 0, 0], 'through the slot\'s mouth');
    assert.ok(P[2][0] === STATION.hangar.x[1], 'down the tunnel');
    const end = P[P.length - 1], rel = v3.sub(end, pad.c);
    assert.ok(v3.dot(rel, pad.up) > 5 && v3.dot(rel, pad.up) < 30 && Math.abs(rel[0]) < 1e-9, 'ends over its pad');
    assert.equal(l.speed, 70);
  }
  for (const l of out) assert.deepEqual(l.points, inb.find((i) => i.pad === l.pad).points.slice().reverse());
});

test('a lift: the hatch opens, the platform goes down, the hatch shuts, in about eleven seconds; up is down played backward', () => {
  assert.ok(LIFT_TOTAL >= 8 && LIFT_TOTAL <= 12, `${LIFT_TOTAL} s`);
  for (const size of ['S', 'M', 'L']) {
    const tr = travelOf(size);
    assert.equal(tr, STATION.bay.depth[size] - STATION.bay.deck);
    let last = -1, openAt = -1, shut = -1;
    for (let e = 0; e <= LIFT_TOTAL + 0.01; e += 0.1) {
      const p = liftPose(size, 'down', e);
      assert.ok(p.depth >= last - 1e-9, 'never back up while going down'); last = p.depth;
      if (p.open > 0.99 && openAt < 0) openAt = e;
      if (p.depth >= tr - 1e-6 && p.open < 0.01 && shut < 0) shut = e;
      assert.ok(p.moving === (e > 0 && e < LIFT_TOTAL));
    }
    assert.ok(openAt > 1 && openAt < 3.5, 'open before it moves'); assert.ok(shut > 8 && shut <= LIFT_TOTAL + 0.01, 'shut at the end');
    const d = liftPose(size, 'down', LIFT_TOTAL), u = liftPose(size, 'up', 0);
    assert.ok(close(d.depth, tr) && close(u.depth, tr) && d.open < 0.01 && u.open < 0.01 && d.done);
    for (const e of [1, 4, 7, 10]) { const a = liftPose(size, 'down', e), b = liftPose(size, 'up', LIFT_TOTAL - e); assert.ok(close(a.depth, b.depth, 1e-9) && close(a.open, b.open, 1e-9)); }
    assert.deepEqual(liftRest(size, false), { depth: 0, open: 1, moving: false, warn: false, done: true, tr });
  }
  // a bay is deeper than the ships it takes are tall: the ship's top clears the hatch under the platform's travel
  assert.ok(travelOf('L') + 4 > 26 + 8 && travelOf('S') + 4 > 12 + 8);
  // the board's visitors: up while they land, down for most of the stay, up before they leave
  const v = { t: { pad: 1000, out: 1300 } };
  assert.equal(visitLift(v, 1001, 'L').depth, 0); assert.ok(visitLift(v, 1010, 'L').moving); assert.ok(close(visitLift(v, 1100, 'L').depth, travelOf('L')));
  assert.ok(visitLift(v, 1300 - 4 - 6, 'L').moving); assert.equal(visitLift(v, 1299, 'L').depth, 0);
});

test('a ship that sets down is taken down to its bay; launching raises it, then it goes; pressing launch skips the motion; nothing is touched on the way', () => {
  const sc = stationScene();
  const pad = PADS.find((p) => p.size === 'M' && p.face === 6), c = makeCraft('ship', [0, 0, 0]);
  placeOnPad(sc, c, pad.n);
  assert.equal(c.lift, null, 'placed at the top, no lift in play (what the older flights expect)');
  placeOnPad(sc, c, pad.n, { down: true });
  assert.ok(c.lift.settled && c.mode === 'docked');
  const depth = (q) => v3.dot(v3.sub(q.map((x) => x * 1000), pad.c), pad.up);
  assert.ok(close(depth(c.p) - c.spec.clear * 1000, -travelOf('M'), 0.01), 'a loaded game docked lands in the bay');
  // launch: the first press begins the rise
  const p0 = c.p.slice();
  flyStep(sc, c, { ...I, launch: true }, 0.05);
  assert.equal(c.mode, 'docked'); assert.equal(c.lift.dir, 'up'); assert.ok(!c.lift.settled);
  let hits = 0, prev = depth(c.p);
  for (let i = 0; i < 400 && c.mode === 'docked'; i++) {
    sc.t += 0.05; flyStep(sc, c, I, 0.05);
    const d = depth(c.p); assert.ok(d >= prev - 1e-6, 'only rising'); prev = d;
    if (c.shake === 0.5 || c.impact > 0) hits++;
  }
  assert.equal(c.mode, 'normal', 'then it goes'); assert.equal(hits, 0); assert.equal(c.lift, null);
  assert.ok(Math.abs(depth(c.p) - c.spec.clear * 1000) < 40, 'off the pad\'s top, up on its own up');
  assert.ok(c.p[0] * 1000 > p0[0] * 1000 - 5 && Math.abs(c.p[0] - p0[0]) < 0.01);
  // skipping: a second press while it moves jumps to the end
  placeOnPad(sc, c, pad.n, { down: true });
  flyStep(sc, c, { ...I, launch: true }, 0.05); // (starts up)
  const t0 = sc.t; sc.t = t0 + 1;
  flyStep(sc, c, { ...I, launch: true }, 0.05); // (skips it, and launches)
  assert.equal(c.mode, 'normal', 'the same button skips the lift');
  // and a ship that touches down starts its lift with the touchdown
  const sc2 = stationScene(), c2 = makeCraft('ship', [0, 0, 0]);
  placeOnPad(sc2, c2, pad.n); c2.lift = { dir: 'down', t0: sc2.t, pad: pad.n, p0: c2.p.slice() };
  sc2.t += 5.5; flyStep(sc2, c2, I, 0.05);
  const mid = depth(c2.p) - c2.spec.clear * 1000;
  assert.ok(mid < -2 && mid > -travelOf('M') + 2, `part of the way down: ${mid}`);
  sc2.t += 20; flyStep(sc2, c2, I, 0.05);
  assert.ok(c2.lift.settled && close(depth(c2.p) - c2.spec.clear * 1000, -travelOf('M'), 0.01));
  // the setting: skipped from the start
  c2.liftSkip = true; placeOnPad(sc2, c2, pad.n); c2.lift = { dir: 'down', t0: sc2.t, pad: pad.n, p0: c2.p.slice(), skip: true }; flyStep(sc2, c2, I, 0.05);
  assert.ok(c2.lift.settled);
});

test('the models of a scene: every pad is a platform, hatch leaves where a lift is not open, the bay of the pad in use; a pad that is not near draws nothing', () => {
  const sc = stationScene(), st = sc.station, fr = stationFrame(st, sc.t);
  const near = v3.add(st.c, v3.mul(fr.f, 0.5)), far = v3.add(st.c, v3.mul(fr.f, 50));
  assert.deepEqual(liftModels(sc, sc.t, { eye: far }), []);
  const m = liftModels(sc, sc.t, { eye: near, traffic: [], ship: null });
  assert.equal(m.filter((x) => x.mesh === 'lift').length, 40);
  assert.equal(m.filter((x) => x.mesh === 'hatch').length, 0, 'every lift up: the hatches are stowed');
  assert.equal(m.filter((x) => x.mesh === 'bay').length, 0);
  // the player's ship down in its bay: its platform, the shut hatch, and the bay
  const pad = PADS[1], c = makeCraft('ship', [0, 0, 0]);
  placeOnPad(sc, c, pad.n, { down: true });
  const m2 = liftModels(sc, sc.t, { eye: near, traffic: [], ship: c });
  assert.equal(m2.filter((x) => x.mesh === 'hatch').length, 2); assert.equal(m2.filter((x) => x.mesh === 'bay').length, 1);
  const lift = m2.find((x) => x.id === `lift:${pad.n}`), bay = m2.find((x) => x.mesh === 'bay');
  assert.equal(lift.polysLabel, `lift:${pad.n}:taken`);
  const up = v3.dot(v3.sub(lift.p, bay.p), v3.norm(lift.u)) * 1000;
  assert.ok(close(up, -travelOf(pad.size), 0.01), 'the platform is a bay\'s travel below the pad\'s top, which is the bay\'s origin');
  assert.ok(m2.every((x) => x.polys && x.polys.length > 0 && x.fr.kind === 'station'));
  // hatch leaves are one polygon set a size, the pair turned half a turn
  const h = m2.filter((x) => x.mesh === 'hatch');
  assert.equal(h[0].polys, h[1].polys); assert.ok(v3.dot(h[0].f, h[1].f) < -0.999);
  assert.ok(hatchLeafMesh('L').length > 5 && bayMesh('L').length > 100);
  assert.ok(playerLift({ lift: { dir: 'down', t0: 0, settled: true } }, 5, 'L').depth === travelOf('L'));
});

test('the built models: budgets (the card pass stays fast), 32-bit indices where a LOD has over 65k vertices, and the landmarks the game reads', () => {
  const h = hdModel('drum'), g = hdModel('drum-hangar');
  assert.equal(h.lods.length, 3);
  assert.ok(h.lods[0].tris >= 30000 && h.lods[0].tris <= 150000, `lod0 ${h.lods[0].tris}`);
  assert.ok(h.lods[1].tris >= 6000 && h.lods[1].tris <= 20000, `lod1 ${h.lods[1].tris}`);
  assert.ok(h.lods[2].tris >= 300 && h.lods[2].tris <= 800, `lod2 ${h.lods[2].tris}`);
  assert.ok(g.lods[0].tris >= 20000 && g.lods[0].tris <= 100000);
  assert.ok(h.manifest.lods[0].idx32 && h.lods[0].verts > 65535, 'a LOD past 65,535 vertices says it is 32 bit');
  assert.ok(!h.manifest.lods[1].idx32);
  assert.equal(h.size.diameter, 1800);
  for (const s of ['s', 'm', 'l']) { const b = hdModel(`drum-bay-${s}`); assert.ok(b.lods[0].tris >= 1500 && b.lods[0].tris <= 20000, `${s} ${b.lods[0].tris}`); }
  // the hull stays within its bounds: the plates and sides, the aft engines and the radiators, nothing past the corridor
  const [lo, hi] = h.bounds;
  assert.ok(hi[0] < STATION.L / 2 + 30 && lo[0] > -STATION.L / 2 - 400 && Math.max(hi[1], hi[2]) < 1300, JSON.stringify(h.bounds));
  assert.ok(h.attach.beacons.length >= 4 && h.attach.thrusters.length === 4);
  // and its vertices lie on or outside the solid, never deep inside it (the hull is not hollowed)
  const L0 = h.lods[0]; let deep = 0;
  for (let i = 0; i < L0.verts; i += 7) { const p = [L0.pos[i * 3], L0.pos[i * 3 + 1], L0.pos[i * 3 + 2]]; if (Math.abs(p[0]) < 905 && hullDepth(p) > 3) deep++; }
  assert.equal(deep, 0, 'nothing inside the skin');
});

test('the Blender script and the game agree: the same pad layout, hangar, slot and shape numbers', () => {
  const py = fs.readFileSync(new URL('../tools/blender/drumlib.py', import.meta.url), 'utf8');
  const num = (name) => Number(new RegExp(`^${name}\\s*=\\s*(-?[0-9.]+)`, 'm').exec(py)[1]);
  assert.equal(num('W'), STATION.L); assert.equal(num('HANG_A'), STATION.hangar.A); assert.equal(num('TUNNEL'), STATION.tunnel); assert.equal(num('BAY_DECK'), STATION.bay.deck); assert.equal(num('BAY_MARGIN'), STATION.bay.margin);
  const padx = /PAD_X = \[(.*)\]/.exec(py)[1].match(/\((-?[0-9.]+), '([SML])'\)/g).map((s) => { const m = /\((-?[0-9.]+), '([SML])'\)/.exec(s); return [Number(m[1]), m[2]]; });
  assert.deepEqual(padx, PAD_X);
  const sizes = /PAD_SIZES = \{(.*?)\}/.exec(py)[1].match(/'([SML])': \(([0-9.]+), ([0-9.]+)\)/g).map((s) => { const m = /'([SML])': \(([0-9.]+), ([0-9.]+)\)/.exec(s); return [m[1], Number(m[2]), Number(m[3])]; });
  for (const [k, ln, wd] of sizes) assert.deepEqual([PAD_SIZES[k].len, PAD_SIZES[k].wid], [ln, wd]);
  assert.deepEqual(/BAY_DEPTH = \{(.*?)\}/.exec(py)[1].match(/[0-9.]+/g).map(Number), [STATION.bay.depth.S, STATION.bay.depth.M, STATION.bay.depth.L]);
  assert.deepEqual(/FACE_ORDER = \[(.*?)\]/.exec(py)[1].split(',').map(Number), [6, 7, 5, 0, 4, 1, 3, 2]);
  assert.ok(/HANG_X = \(-W \/ 2 \+ 140\.0, W \/ 2 - 150\.0\)/.test(py), 'the hangar runs from 140 m in from the back to the tunnel\'s end');
});

test('the LOD plan follows the drum\'s size in the picture: the finest while it is big, a dithered crossfade across each band, the hangar near the slot only; no jump', () => {
  resetLodMemory();
  const seq = [];
  for (let dm = 60000; dm > 600; dm *= 0.985) {
    const parts = stationParts('drum', dm, 222, `lod-test-${dm > 0}`, 1, 0), hull = parts.filter((p) => !p.interior);
    seq.push({ dm, labels: hull.map((p) => p.label), t: hull.length === 2 ? hull[0].t : null, hang: parts.some((p) => p.interior) });
  }
  const lodOf = (s) => Number(/hd(\d)$/.exec(s.labels[0])[1]);
  // from far to near: the lod number only goes down, one step at a time, and a step is always across a two-mesh band
  for (let i = 1; i < seq.length; i++) {
    const a = seq[i - 1], b = seq[i];
    assert.ok(lodOf(b) <= lodOf(a), 'coarse far, fine near');
    if (lodOf(a) !== lodOf(b)) assert.ok(a.labels.length === 2 || b.labels.length === 2, `the switch at ${b.dm.toFixed(0)} m is crossfaded`);
    if (a.t !== null && b.t !== null) assert.ok(Math.abs(a.t - b.t) < 0.2, 'the dither share moves smoothly');
  }
  assert.equal(lodOf(seq[0]), 2); assert.equal(lodOf(seq[seq.length - 1]), 0);
  assert.ok(seq.filter((s) => s.t !== null).length >= 8, 'a band of many frames');
  assert.ok(!seq[0].hang && seq[seq.length - 1].hang, 'the hangar only near');
  // the sizes it switches at, in the picture's own pixels: 90 and 16 (hdm.js lodPx), a quarter either side
  const pxOf = (s) => (1800 * 222) / s.dm, band = (lo, hi) => seq.filter((s) => s.t !== null && pxOf(s) > lo && pxOf(s) < hi).length;
  assert.ok(band(60, 120) > 0 && band(10, 22) > 0);
});

test('the hand-coded drum is still a sensible solid: the chamfered cube, the slot, the hangar and the lamps, without the pads (they are lifts)', () => {
  const m = stationMesh('drum');
  assert.ok(m.length > 1500 && m.length < 6000);
  const lamps = m.filter((p) => p.kind === 'lamp' && p.tag);
  assert.ok(['slotL', 'slotR', 'approach', 'chase', 'beacon'].every((t) => lamps.some((l) => l.tag === t)));
  assert.ok(!m.some((p) => p.tag === 'padring' || p.tag === 'padlight'));
  // every outer face lies on the solid
  for (const p of m.filter((q) => q.kind === 'ext' && q.pts.length >= 3 && !q.extra)) for (const q of p.pts) assert.ok(hullDepth(q) > -400 && Math.abs(q[0]) < 1300, 'on or near the hull');
  const sides = m.filter((p) => p.kind === 'ext' && p.n && Math.abs(p.n[0]) < 1e-6 && p.pts.every((q) => Math.abs(hullDepth(q)) < 1e-4));
  assert.ok(sides.length >= 150, 'the sides, in panels');
});
