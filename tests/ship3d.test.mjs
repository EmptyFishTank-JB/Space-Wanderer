// The proposed 3D arrangement (data/ship3d.json) must stay consistent with the
// sim's room graph (data/ship.json): every sim compartment placed at the sim's
// length, nothing overlapping, nothing outside the hull, every hatch on both
// walls, and ladders, lifts and crawl ducts clear of the rooms they don't serve.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkArrangement, proposedChanges, station, insideHull, roomU, profile, hullParts, segmentBox, windowQuads, windowBays, shieldEllipsoid, moduleExtent } from '../src/ship3d/geometry.js';

const load = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url)));
const ship = load('data/ship3d.json');
const sim = load('data/ship.json');

test('the proposed arrangement is consistent with the sim room graph', () => {
  const report = checkArrangement(ship, sim);
  assert.deepEqual(report.problems, []);
  assert.equal(report.hatches.length, sim.hatches.length);
  const simIds = new Set(sim.rooms.filter((r) => !r.exterior).map((r) => r.id));
  for (const r of ship.rooms) assert.equal(!!r.new, !simIds.has(r.id), `${r.id} new flag`);
});

test('door changes are reported only beyond the tolerance', () => {
  const report = checkArrangement(ship, sim);
  const changes = proposedChanges(report);
  for (const c of changes) assert.ok(Math.abs(c.to - c.from) > 0.6, `${c.hatch} ${c.room}`);
  assert.ok(changes.length <= 3, 'side rooms open at their inboard ends, so few doors move');
});

test('the checker catches a duct cut through a room and a shaft through the wrong room', () => {
  const broken = structuredClone(ship);
  broken.ducts[0].segments.push([[-12, 2, 1.7], [-12, 10, 1.7]]); // through hydroponics at head height
  broken.shafts.find((s) => s.id === 'lw_fwd').opensTo = ['fwd_main'];
  const report = checkArrangement(broken, sim);
  assert.ok(report.problems.some((p) => p.includes('cuts through hydro')));
  assert.ok(report.problems.some((p) => p.includes('lw_fwd cuts through lower_passage')));
});

test('hull parts interpolate and bound the hull', () => {
  const main = hullParts(ship).find((p) => p.id === 'main');
  const st = station(main.stations, 26);
  assert.ok(st.b > 21 && st.b < 26);
  assert.equal(station(main.stations, 80), null);
  assert.ok(insideHull(ship, 0, 0, 1));
  assert.ok(!insideHull(ship, 0, 0, 20));
  assert.ok(insideHull(ship, -24, 0, 11), 'the bridge sits in the tower');
  assert.ok(insideHull(ship, 60, 12.3, 1.2), 'the starboard tine');
  assert.ok(!insideHull(ship, 60, 0, 0), 'the gap between the prongs');
  assert.equal(profile('hex', st).length, 8);
  assert.equal(profile('flatdeck', st).length, 8);
  const box = segmentBox([[0, 2, 4], [-10, 2, 4]], 0.9);
  assert.deepEqual(box, { x: [-10, 0], y: [1.55, 2.45], z: [3.55, 4.45] });
});

test('rev A hull layout (main/head) still reads', () => {
  const legacy = { hull: { main: [{ x: 10, b: 5, z: [-2, 2] }, { x: -10, b: 5, z: [-2, 2] }], head: [{ x: 5, b: 2, z: [2, 4] }, { x: -5, b: 2, z: [2, 4] }] } };
  assert.deepEqual(hullParts(legacy).map((p) => p.profile), ['hex', 'box']);
  assert.ok(insideHull(legacy, 0, 0, 3));
});

test('room-local coordinates follow each room axis', () => {
  const byId = Object.fromEntries(ship.rooms.map((r) => [r.id, r]));
  assert.equal(roomU(byId.bridge, [-24, -4.5, 10]), 0);
  assert.equal(roomU(byId.corridor_aft, [-10, 0, 0]), 0);
  assert.equal(roomU(byId.corridor_fore, [-10, 0, 5]), 14);
  assert.equal(roomU(byId.engineering, [-28, 5.5, 0]), 0);
  assert.equal(roomU(byId.lounge, [-28, 3, 5]), 8);
});

test('windows lie on the hull surface, and the tines share the main hull\'s section where they join', () => {
  for (const w of ship.windows) {
    const quads = windowQuads(ship, w, 1);
    assert.ok(quads.length > 0, w.id);
    if (w.cap) continue;
    for (const q of quads) {
      // step across the pane along its own normal: one side is hull, the other is space
      const u = q[1].map((v, i) => v - q[0][i]), v = q[3].map((x, i) => x - q[0][i]);
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const l = Math.hypot(...n);
      const c = [0, 1, 2].map((i) => (q[0][i] + q[1][i] + q[2][i] + q[3][i]) / 4);
      const a = insideHull(ship, ...c.map((x, i) => x + (n[i] / l) * 0.25));
      const b = insideHull(ship, ...c.map((x, i) => x - (n[i] / l) * 0.25));
      assert.notEqual(a, b, `${w.id} does not sit on the skin`);
    }
  }
  const main = hullParts(ship).find((p) => p.id === 'main');
  const tine = hullParts(ship).find((p) => p.id === 'prong_s');
  const m = station(main.stations, 52), t = station(tine.stations, 52);
  assert.equal(m.zt, t.zt);
  assert.ok(Math.abs(m.b - (t.yc + t.b)) < 0.05, 'outer edges meet');
});

test('exterior fittings sit on the skin: attached at the base, clear of the hull everywhere else', () => {
  const mid = (r) => (r[0] + r[1]) / 2;
  for (const m of ship.modules) {
    if (m.shape === 'rcs') {
      // the inboard face touches the hull; every nozzle stands outside it
      const c = [mid(m.x), mid(m.y), mid(m.z)];
      const inboard = [c[0], m.out > 0 ? m.y[0] + 0.05 : m.y[1] - 0.05, c[2]];
      assert.ok(insideHull(ship, ...inboard), `${m.id} is not attached to the hull`);
      const hx = (m.x[1] - m.x[0]) / 2 + 0.2, hy = (m.y[1] - m.y[0]) / 2 + 0.2, hz = (m.z[1] - m.z[0]) / 2 + 0.2;
      for (const n of [[0, 0, hz], [0, 0, -hz], [hx, 0, 0], [-hx, 0, 0], [0, m.out * hy, 0]]) assert.ok(!insideHull(ship, c[0] + n[0], c[1] + n[1], c[2] + n[2]), `${m.id}: a nozzle fires into the hull`);
    }
    if (m.shape === 'turret' || (m.id.startsWith('ut_') && m.shape === 'cyl-z')) {
      const top = m.mount === 'top';
      assert.ok(insideHull(ship, m.x, m.y, top ? m.z[0] + 0.02 : m.z[1] - 0.02), `${m.id} base is not on the hull`);
      assert.ok(!insideHull(ship, m.x, m.y, top ? m.z[0] + 0.3 : m.z[1] - 0.3), `${m.id} is sunk into the hull`);
    }
    if (m.shape === 'rod') {
      assert.ok(insideHull(ship, ...m.from), `${m.id} root is not in the hull`);
      assert.ok(!insideHull(ship, ...m.to), `${m.id} tip ends inside the hull`);
    }
  }
});

test('angled windows open into bays with a pony wall; skylights get a light well; the shield holds the whole ship', () => {
  const bays = windowBays(ship);
  for (const w of ship.windows) {
    if (w.cap || (w.backs || '').startsWith('mod:')) continue;
    const bay = bays.find((b) => b.window === w.id);
    if (w.part === 'deckhouse') { assert.ok(!bay, `${w.id} is in an upright wall and needs no bay`); continue; }
    assert.ok(bay, `${w.id} has no bay`);
    if (bay.kind === 'bay') assert.equal(!!bay.rail, w.rail !== false, `${w.id} pony wall`);
    // every corner stays inside the skin with room to spare, so no bay surface shows through the hull
    for (const sl of bay.slices) for (const [y, z] of sl.poly) for (const [dy, dz] of [[0.08, 0], [-0.08, 0], [0, 0.08], [0, -0.08]]) assert.ok(insideHull(ship, sl.x, y + dy, z + dz), `${w.id} bay touches the skin at x ${sl.x}`);
  }
  const { c, r } = shieldEllipsoid(ship);
  const inside = (p) => Math.hypot(...p.map((v, i) => (v - c[i]) / r[i])) <= 1;
  for (const m of ship.modules) { const e = moduleExtent(m); for (const x of e.x) for (const y of e.y) for (const z of e.z) assert.ok(inside([x, y, z]), `${m.id} sticks out of the shield`); }
  for (const p of hullParts(ship)) for (const s of p.stations) for (const [y, z] of profile(p.profile, station(p.stations, s.x))) assert.ok(inside([s.x, y + (s.y ?? p.y ?? 0), z]), `${p.id} sticks out of the shield`);
});

test('every window the game draws has a pane in the 3D layout on the same side', () => {
  // the sim's rooms with real glass, and which way it looks (cameras.json yaw: + starboard, − port, 0 forward)
  const glass = { lounge: 1, galley: 1, quarters: -1, hydro: 1, airlock: -1 };
  for (const [room, side] of Object.entries(glass)) {
    const w = ship.windows.find((x) => x.backs === room && !x.y);
    assert.ok(w, `${room} has no window in 3D`);
    const ys = windowQuads(ship, w, 1).flat().map((q) => q[1]);
    assert.equal(Math.sign(ys.reduce((a, v) => a + v, 0)), side, `${room} window is on the wrong side`);
  }
});
