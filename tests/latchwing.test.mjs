// The Latchwing, brought in from its proposal (proposals/latchwing/) and built by the game's own builder
// (src/ships/build.js): the same hull its author drew, walkable, flyable, with its controls and their interlocks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../proposals/latchwing/structure.js';
import * as B from '../src/ships/build.js';
import { GEOMETRY as G, ACTIONS } from '../src/ships/data/latchwing.js';
import { hullMesh, cabin, cockpitMesh, HARDPOINTS, UTILITY_MOUNTS, groupPose, posed } from '../src/ships/latchwing.js';
import { cabinState, useControl, stepCabin, readyToFly, aboardThroughLock, LOCK_S } from '../src/ships/controls.js';
import { buildWorld, walkable, roomAt } from '../src/walk/world.js';
import { interiorLayout } from '../src/walk/shipint.js';
import { SHIP_TYPES, FOR_SALE, shipSize } from '../src/flight/shiptypes.js';
import { shipTypeMesh } from '../src/flight/models.js';
import { cockpitMesh as cockpitById } from '../src/flight/cockpit.js';
import { CLASSES } from '../src/flight/traffic.js';

const area = (pts) => { let s = 0; for (let i = 1; i + 1 < pts.length; i++) { const a = pts[0], u = pts[i].map((v, k) => v - a[k]), w = pts[i + 1].map((v, k) => v - a[k]); s += Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2; } return s; };
const total = (fs, k) => fs.reduce((s, f) => s + area(f[k]), 0);

test('the builder builds the hull its proposal drew: the same plates less the cabin, the same fittings, the same door leaves', () => {
  const outer = new Set(G.landmarks.outerHatchExteriorParts), parts = G.exterior.filter((p) => !outer.has(p.id));
  const theirs = P.exteriorFaces(parts, G.rooms), ours = B.hullFaces(parts, G.rooms);
  assert.equal(ours.length, theirs.length);
  assert.ok(Math.abs(total(ours, 'pts') - total(theirs, 'vertices')) < 1e-6);
  const fit = (p) => (p.vertices ? { depth: 0.024, ...p } : p);
  const tp = G.interior.flatMap((p) => P.partFaces(fit(p))), op = G.interior.flatMap((p) => B.partFaces(fit(p)));
  assert.equal(op.length, tp.length);
  assert.ok(Math.abs(total(op, 'pts') - total(tp, 'vertices')) < 1e-6);
  const hatch = G.portals.find((p) => p.id === 'pressure_hatch');
  const tl = P.hatchLeaves(hatch, P.THICKNESS.pressureDoor, 'brushed_panel'), ol = B.hatchLeaves(hatch, B.THICKNESS.pressureDoor, 'brushed_panel');
  assert.deepEqual(ol.map((l) => l.travel), tl.map((l) => l.travel));
  // a closed solid's faces all turn outward, so their backs can be culled
  const box = B.partFaces({ box: [0, 0, 0, 1, 2, 3], material: 'steel', bevel: 0.1 });
  for (const f of box) { const n = B.normalOf(f.pts), c = f.pts.reduce((s, p) => s.map((v, k) => v + p[k] / f.pts.length), [0, 0, 0]); assert.ok(n[0] * (c[0] - 0.5) + n[1] * (c[1] - 1) + n[2] * (c[2] - 1.5) > 0); }
});

test('its hull, cabin and seat are textured all through, and nothing of the hull stands in a room', () => {
  const hull = hullMesh({ util1: 'chaff', util2: 'ecm' }), C = cabin(), ck = cockpitMesh();
  assert.ok(hull.length > 2500 && C.mesh.polys.length > 8000 && ck.length > 800);
  for (const p of [...hull, ...C.mesh.polys]) { assert.ok(p.tex && p.uv && p.uv.length === p.pts.length, p.src); assert.ok(p.uv.every((q) => q.every(Number.isFinite))); }
  // the hull's plates are cut back from the cabin: no fixed plate's middle inside a room
  const inside = (r, p) => p[2] > r.floor + 0.05 && p[2] < r.ceiling - 0.05 && B.inPoly(r.outline, p[0], p[1]) && r.outline.every((a, i) => B.segDist(p[0], p[1], [a, r.outline[(i + 1) % r.outline.length]]) > 0.05);
  // (in the frame it's authored in: it's drawn raked, the cabin with it)
  for (const p of B.hullFaces(G.exterior, G.rooms)) { const c = p.pts.reduce((s, q) => s.map((v, k) => v + q[k] / p.pts.length), [0, 0, 0]); assert.ok(!G.rooms.some((r) => inside(r, c)), p.src); }
  // what the game adds: two lasers on the rails (their blanking plates gone), the utility mounts' fittings by the outfit
  assert.ok(!hull.some((p) => /service_rail_.*_blank/.test(p.src)));
  for (const h of HARDPOINTS) assert.ok(hull.some((p) => p.src === `${h.id}_barrel`));
  assert.ok(hull.some((p) => p.src === 'util1_tube') && hull.some((p) => p.src === 'util2_emitter'));
  assert.ok(hullMesh({}).some((p) => p.src === 'util1_blank'));
  assert.ok(hull.some((p) => p.tag === 'thrust') && hull.some((p) => p.tag === 'nav') && hull.some((p) => p.tag === 'beacon'));
  // the moving parts: the pads come up with the gear, the collar swings about its hinge, the prongs run out with the scoop
  assert.equal(groupPose('gear', { gear: true }), null);
  assert.deepEqual(posed([4.8, 0, -1.5], groupPose('gear', { gear: false })), [4.8, 0, -1.5 + 0.86]);
  const hinge = G.landmarks.outerHatchHinge, q = posed([hinge[0], hinge[1] - 1, 1], groupPose('collar', { collar: 1 }));
  assert.ok(q[0] < hinge[0] - 0.9, 'the collar swings aft, out of the ship');
  assert.ok(posed([3, -5, 0], groupPose('prongs', { scoop: true }))[0] > 3.5);
  // the seat's view: from the pilot's eye
  assert.ok(ck.every((p) => p.pts.every((v) => Math.hypot(...v) < 12)));
});

test('walking it: every room by its own outline, through its doorways, never through a wall, a fitting or the shut pressure hatch', () => {
  const w = buildWorld(cabin(), {});
  assert.deepEqual(Object.keys(w.rooms).sort(), G.rooms.map((r) => r.id).sort());
  assert.equal(w.doors.length, G.portals.length);
  const s = G.spawn;
  assert.equal(roomAt(w, 'deck', s.x, s.y).id, s.room);
  assert.ok(walkable(w, 'deck', s.x, s.y));
  for (const d of w.doors.filter((q) => !q.seal)) assert.ok(walkable(w, 'deck', d.at[0], d.at[1]), `through ${d.id}`);
  // the pressure hatch: a wall while it's shut, a doorway once open
  const hatch = w.doors.find((d) => d.seal);
  assert.ok(!walkable(w, 'deck', hatch.at[0], hatch.at[1]));
  hatch.open = 1;
  assert.ok(walkable(w, 'deck', hatch.at[0], hatch.at[1]));
  // the nose glass, beside a doorway, the pilot's seat
  assert.ok(!walkable(w, 'deck', 8.4, 0));
  assert.ok(!walkable(w, 'deck', 1.8, 1.45));
  assert.ok(!walkable(w, 'deck', 6.0, 0), 'the seat is solid');
  // every control stands where it can be reached from a walkable spot in its room
  for (const a of G.interactions) {
    let ok = false;
    for (let dx = -1.4; dx <= 1.4 && !ok; dx += 0.1) for (let dy = -1.4; dy <= 1.4 && !ok; dy += 0.1) {
      const x = a.point[0] + dx, y = a.point[1] + dy, r = roomAt(w, 'deck', x, y);
      if (Math.hypot(dx, dy) < (a.radius || 1.4) && r && r.id === a.room && walkable(w, 'deck', x, y)) ok = true;
    }
    assert.ok(ok, `the ${a.label} can be reached`);
  }
});

test('its controls: the lock, the bay and the cabin, with their interlocks, kept with the ship', () => {
  const rec = {}, st = cabinState(rec, ACTIONS);
  assert.equal(rec.cabin, st);
  assert.deepEqual({ inner: st.inner, outer: st.outer, pressure: st.pressure, clamp: st.clamp, crane: st.crane }, { inner: 'CLOSED', outer: 'CLOSED', pressure: 'CABIN', clamp: 'LOCKED', crane: 'PARKED' });
  // the collar won't open at cabin pressure (unless docked, against the gangway); the lock won't cycle with a hatch open
  assert.match(useControl(st, ACTIONS, 'outer_hatch', {}).say, /cycle/);
  assert.equal(st.outer, 'CLOSED');
  useControl(st, ACTIONS, 'inner_hatch'); assert.equal(st.inner, 'OPEN');
  assert.match(useControl(st, ACTIONS, 'cycle_airlock', { t: 0 }).say, /shut/);
  useControl(st, ACTIONS, 'inner_hatch'); assert.equal(st.inner, 'CLOSED');
  useControl(st, ACTIONS, 'cycle_airlock', { t: 10 });
  assert.match(useControl(st, ACTIONS, 'outer_hatch', { t: 11 }).say, /cycling/);
  assert.equal(stepCabin(st, 10 + LOCK_S - 0.1), false);
  assert.equal(stepCabin(st, 10 + LOCK_S), true);
  assert.equal(st.pressure, 'VACUUM');
  assert.match(useControl(st, ACTIONS, 'inner_hatch').say, /vacuum/);
  useControl(st, ACTIONS, 'outer_hatch'); assert.equal(st.outer, 'OPEN');
  // docked: the collar opens straight onto the gangway
  const dk = cabinState({}, ACTIONS); useControl(dk, ACTIONS, 'outer_hatch', { docked: true }); assert.equal(dk.outer, 'OPEN');
  // the bay: the gantry only with the clamps released, the clamps lock only with it parked
  assert.match(useControl(st, ACTIONS, 'crane').say, /release/);
  useControl(st, ACTIONS, 'cargo_clamp'); assert.equal(st.clamp, 'RELEASED');
  useControl(st, ACTIONS, 'crane'); assert.equal(st.crane, 'INBOARD');
  assert.match(useControl(st, ACTIONS, 'cargo_clamp').say, /Park/);
  // the rest step through their positions; the readouts are the runner's
  useControl(st, ACTIONS, 'lighting'); assert.equal(st.lighting, 'WORK');
  assert.deepEqual(useControl(st, ACTIONS, 'coolant'), { readout: 'coolant' });
  assert.deepEqual(useControl(st, ACTIONS, 'pilot'), { helm: true });
  // sitting down makes her ready to fly; coming back aboard through the collar seals it behind you
  useControl(st, ACTIONS, 'shutters');
  assert.match(readyToFly(st), /collar.*shutters.*gantry.*clamps/);
  assert.deepEqual([st.outer, st.shutters, st.crane, st.clamp], ['CLOSED', 'OPEN', 'PARKED', 'LOCKED']);
  st.outer = 'OPEN'; aboardThroughLock(st);
  assert.deepEqual([st.outer, st.inner, st.pressure], ['CLOSED', 'CLOSED', 'CABIN']);
  // a cycle cut off by a reload settles where it was going
  const cut = { cabin: { cycleTo: 'VACUUM', cycleAt: 5, pressure: 'CABIN' } };
  assert.equal(cabinState(cut, ACTIONS).pressure, 'VACUUM');
});

test('in the game: for sale, a small-pad ship with its guns on its rails, walked as built, flown by others too', () => {
  const T = SHIP_TYPES.latchwing;
  assert.ok(FOR_SALE.includes(T));
  assert.equal(shipSize(T), 'S');
  assert.equal(T.hardpoints.length, HARDPOINTS.length);
  for (const h of T.hardpoints) assert.ok(h.muzzle[0] > 4 && Math.abs(Math.abs(h.muzzle[1]) - 1.17) < 1e-9);
  assert.equal(T.utility, UTILITY_MOUNTS.length);
  assert.deepEqual(T.hatch, G.landmarks.dockingCollar);
  assert.deepEqual(T.seat, G.landmarks.pilotEye);
  assert.ok(Math.abs(T.spec.clear * 1000 + G.ship.bounds[0][2]) < 1e-9, 'it stands on its pads');
  assert.equal(interiorLayout(T), cabin());
  assert.equal(shipTypeMesh('latchwing', {}), hullMesh({}));
  assert.equal(cockpitById('latchwing'), cockpitMesh());
  assert.ok(CLASSES.some((c) => c.id === 'latchwing'));
});

test('the revision: shells with flush thresholds and the hatch pocket, the seals, the roller shutters and the raked canopy, as its author builds them', () => {
  const outer = { room: 'airlock', outer: true, segment: G.landmarks.outerHatchSegment, outerSegment: G.landmarks.outerHatchOuterSegment, bottom: G.landmarks.outerHatchBottom ?? 0.12, top: G.landmarks.outerHatchHeight };
  const openings = [...G.windows.map((p) => ({ ...p, window: true })), outer];
  const tt = P.deckThresholds(G.portals, outer), ot = B.deckThresholds(G.portals, outer);
  for (const r of G.rooms) {
    const theirs = P.chamberFaces(r, G.portals, openings, tt), ours = B.chamberFaces(r, G.portals, openings, ot);
    assert.equal(ours.length, theirs.length, r.id);
    assert.ok(Math.abs(total(ours, 'pts') - total(theirs, 'vertices')) < 1e-6, r.id);
  }
  assert.ok(Math.abs(total(ot.flatMap((q) => q.faces), 'pts') - total(tt.flatMap((q) => q.faces), 'vertices')) < 1e-9);
  const hatch = G.portals.find((p) => p.seal);
  assert.ok(Math.abs(total(B.pressureSeals(hatch, B.THICKNESS.pressureDoor), 'pts') - total(P.pressureSeals(hatch, P.THICKNESS.pressureDoor), 'vertices')) < 1e-9);
  for (const w of G.windows.filter((q) => q.room === 'cockpit' && q.shutter !== false)) {
    const a = B.rollerShutter(w), b = P.rollerShutter(w);
    assert.equal(a.height, b.height); assert.equal(a.cutZ, b.cutZ);
    assert.ok(Math.abs(total(a.moving, 'pts') - total(b.moving, 'vertices')) < 1e-9 && Math.abs(total(a.fixed, 'pts') - total(b.fixed, 'vertices')) < 1e-9);
  }
  // the rake: the nose sill and the head of its glass where the author has them; the pilot's eye behind it, unmoved
  const rk = G.canopyRake, nose = G.windows.find((w) => w.id === 'cockpit_nose');
  assert.ok(Math.abs(B.rakePoint([nose.segment[0][0], 0, nose.bottom], rk)[0] - 8.276) < 0.002);
  assert.ok(Math.abs(B.rakePoint([nose.segment[0][0], 0, nose.top], rk)[0] - 7.137) < 0.002);
  assert.deepEqual(B.rakePoint(G.landmarks.pilotEye, rk), G.landmarks.pilotEye);
  for (const p of [[3, 1, 2], [7, -1, 1], [9, 0, 0.5]]) assert.deepEqual(B.rakePoint(p, rk), P.rakePoint(p, rk));
  // a clipped slat keeps its texels with it
  const c = B.clipAbove([[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], 0.5, [[0, 0], [8, 0], [8, 8], [0, 8]]);
  assert.deepEqual(c.uv.map((q) => q[1]), [4, 8, 8, 4]);
  // the cabin has them: the strips, the seals, a shutter at each bridge pane
  const C = cabin();
  assert.ok(C.mesh.polys.some((p) => p.src === 'threshold') && C.mesh.polys.some((p) => p.grp === 'seals'));
  const panes = new Set(C.mesh.polys.filter((p) => /^shutter:/.test(p.grp || '')).map((p) => p.grp));
  assert.equal(panes.size, G.windows.filter((q) => q.room === 'cockpit' && q.shutter !== false).length);
});

test('the twin drives swivel to push the way it pushes: their exhausts aft for ahead, down to lift (as far as the hull lets them)', async () => {
  const { exhausts, DRIVE_PIVOT } = await import('../src/ships/latchwing.js');
  const { pushOf } = await import('../src/flight/craft.js');
  const ahead = exhausts({}), lift = exhausts({ vector: Math.PI / 2, gear: false });
  for (const e of ahead) { assert.deepEqual(e.d, [-1, 0, 0]); assert.ok(e.p[0] < -8); }
  for (const e of lift) { assert.ok(e.d[2] < -0.5, 'down, as far as the hull lets them'); assert.ok(e.p[2] < DRIVE_PIVOT[2] - 1, 'the nozzles swung under'); }
  // the whole nacelle turns with them (each side's parts in its own group), its link to the hull stays
  const hull = hullMesh({});
  assert.ok(hull.some((p) => p.src === 'port_engine_bell' && p.grp === 'driveP') && hull.some((p) => p.src === 'starboard_engine_bell' && p.grp === 'driveS') && hull.some((p) => p.src === 'port_engine_link' && !p.grp));
  // the flight model's push sets where they point, easing round
  const c = { f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1], throttle: 0, gear: false };
  for (let i = 0; i < 120; i++) pushOf(c, [0, 0, 1], 1 / 60);
  assert.ok(Math.abs(c.vector - Math.PI / 2) < 0.05, 'lifting: the drives point down');
  assert.ok(c.burn > 0.9);
  for (let i = 0; i < 120; i++) pushOf(c, [1, 0, 0], 1 / 60);
  assert.ok(Math.abs(c.vector) < 0.05, 'ahead: aft');
  const slow = { f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1], throttle: 0, gear: false };
  pushOf(slow, [0, 0, 1], 1 / 60);
  assert.ok(slow.vector > 0 && slow.vector <= 2.2 / 60 + 1e-9, 'they swivel at their own pace');
  for (let i = 0; i < 200; i++) pushOf(c, [0, 0, 0], 1 / 60);
  assert.ok(Math.abs(c.vector) < 0.05 && c.burn < 0.05, 'nothing to push: aft and cold');
});

test('the drives never swing into the hull, and split apart to roll', async () => {
  const L = await import('../src/ships/latchwing.js');
  const R = L.driveRanges();
  for (const side of ['P', 'S']) for (const k of [0, 1]) {
    const [lo, hi] = R[side][k];
    assert.ok(lo <= 0 && hi > 0.3, `${side}: a real swing (${lo.toFixed(2)}..${hi.toFixed(2)})`);
    // one step past either end meets the hull; within, it never does
    const why = [];
    L.driveRange(side, k === 1, why);
    assert.ok(why.every(Boolean), 'each end is where something stops it');
  }
  // the gear up gives them room the pads under them take
  assert.ok(R.P[1][1] >= R.P[0][1] && R.S[1][1] >= R.S[0][1]);
  // whatever's asked, each drive stays in its range
  for (const vector of [-3, -1.5, 0, 0.5, 1.57, 3.1]) for (const roll of [-1, 0, 1]) for (const gear of [true, false]) {
    const a = L.driveAngles({ vector, roll, gear });
    for (const side of ['P', 'S']) { const [lo, hi] = R[side][gear === false ? 1 : 0]; assert.ok(a[side] >= lo - 1e-9 && a[side] <= hi + 1e-9); }
  }
  // rolling: port and starboard go opposite ways (rolling to starboard, port's exhaust down, starboard's up), and back
  const right = L.driveAngles({ vector: 0, roll: 1 }), left = L.driveAngles({ vector: 0, roll: -1 });
  assert.ok(right.P > right.S && left.S > left.P);
  // the flight model's roll, into the pose
  const { groupPose } = L;
  assert.ok(groupPose('driveP', { vector: 0, roll: 1 }).pitch > 0);
});

test('docked with the docking computer on, a launch takes the ship out; nothing else does', async () => {
  const { dockingStep } = await import('../src/flight/autopilot.js');
  const { makeCraft, placeOnPad, flyStep } = await import('../src/flight/craft.js');
  const { systemScene } = await import('../src/flight/world3d.js');
  const { fresh, data } = await import('./helpers.mjs');
  const { stationIn } = await import('../src/space/ports.js');
  const { neighbors } = await import('../src/space/galaxy.js');
  const s = fresh('launch-tests');
  const sys = [{ id: s.space.systemId }, ...neighbors(s.space.galaxySeed, s.space.pos, 250, data.space)].find((c) => stationIn(s.space.galaxySeed, c.id, data.space));
  const sc = systemScene(s.space.galaxySeed, sys.id, data.space, 3e6), c = makeCraft('ship', [0, 0, 0]);
  placeOnPad(sc, c, 1);
  assert.equal(c.undock, false);
  // the computer, asked to take it out, launches it off the pad (its own input carries the launch)
  c.undock = true;
  const ap = dockingStep(sc, c, 0.05);
  assert.equal(ap.input.launch, true);
  flyStep(sc, c, ap.input, 0.05);
  assert.equal(c.mode, 'normal');
});
