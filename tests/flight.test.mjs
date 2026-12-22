// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// Flying in the system: the worlds at their real size and moving, gravity drive
// and its drops, docking through the turning slot, landing, the rover on the
// ground, and the ground mesh.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data, fresh } from './helpers.mjs';
import { systemScene, advance, v3, stationFrame, stationClear, relief, PADS, STATION, solid, latLon, atLatLon, boulderTop } from '../src/flight/world3d.js'; // (boulderTop: the rover drives over rocks now, rocks.js; PARKED is gone: no ship is parked for good, every pad is a guest pad)
import { makeCraft, flyStep, wellLimit, requestDocking, toWorld, fromWorld, inStation, altitude, placeOnGround, placeOnPad, CHARGE_S, ortho } from '../src/flight/craft.js';
import { groundGrids, CELLS } from '../src/flight/ground.js';
import { stationIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';
import { KM_PER_LS } from '../src/space/system.js';

const I = { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 };
function stationSystem() {
  const s = fresh('flight-tests');
  let id = s.space.systemId;
  if (!stationIn(s.space.galaxySeed, id, data.space)) for (const c of neighbors(s.space.galaxySeed, s.space.pos, 150, data.space)) if (stationIn(s.space.galaxySeed, c.id, data.space)) { id = c.id; break; }
  return systemScene(s.space.galaxySeed, id, data.space, 2e6);
}
const near = (a, b, eps) => Math.abs(a - b) <= eps;

test('the system is at its real scale, and moves', () => {
  const sc = stationSystem();
  assert.ok(sc.station, 'a system with a station');
  assert.ok(near(sc.star.R, sc.sys.star.radius * KM_PER_LS, 1e-6));
  const p = sc.bodies.find((b) => b.kind === 'planet');
  assert.ok(p.R > 500 && p.R < 1e6, `a planet's radius in km (${p.R})`);
  const c0 = p.c.slice(), off = v3.sub(sc.station.c, sc.byId[sc.station.host].c);
  advance(sc, sc.mt + 600);
  assert.ok(v3.len(v3.sub(p.c, c0)) > 1, 'ten minutes on, the planet has moved along its orbit');
  assert.ok(v3.len(v3.sub(v3.sub(sc.station.c, sc.byId[sc.station.host].c), off)) < 1e-6, 'the station goes with its host');
  const b = sc.bodies.find((x) => solid(x) && x.relief > 0);
  const n = atLatLon(b, 0.3, 1.2), ll = latLon(b, n);
  assert.ok(near(ll.lat, 0.3, 1e-9) && near(ll.lon, 1.2, 1e-9), 'latitude and longitude round-trip');
});

test('frames convert both ways', () => {
  const sc = stationSystem();
  sc.t = 12.5;
  const b = sc.bodies.find((x) => solid(x) && x.relief > 0);
  const P = v3.add(b.c, [b.R * 1.2, 30, -40]);
  for (const fr of [{ kind: 'star' }, { kind: 'body', id: b.id }, { kind: 'spin', id: b.id }, { kind: 'station' }]) {
    const q = fromWorld(sc, fr, P), back = toWorld(sc, fr, q);
    assert.ok(v3.len(v3.sub(back, P)) < 1e-6, `${fr.kind} round trip`);
  }
});

test('the relief stays in its bounds and the ground grids nest without cracks', () => {
  const sc = stationSystem();
  const b = sc.bodies.find((x) => solid(x) && x.relief > 0);
  for (let i = 0; i < 2000; i++) {
    const z = Math.sin(i * 1.7), a = i * 2.39, r = Math.sqrt(1 - z * z);
    const h = relief(b, [r * Math.cos(a), r * Math.sin(a), z]);
    assert.ok(Math.abs(h) <= b.relief * 1.1, `relief ${h} within ±1.1 × ${b.relief}`);
  }
  const grids = groundGrids(b, v3.norm([0.3, 0.5, 0.81]), 2);
  assert.ok(grids.length >= 6, `grids out to the horizon (${grids.length})`);
  for (let k = 1; k < grids.length; k++) {
    const [i0, i1, j0, j1] = grids[k].hole;
    assert.ok(i0 >= 1 && i1 <= CELLS - 1 && j0 >= 1 && j1 <= CELLS - 1 && i1 - i0 === CELLS / 2, 'the hole sits inside the coarser grid');
    // the finer grid's rim lies on the coarser grid's vertices and edges
    const f = grids[k - 1], c = grids[k], n = f.n;
    const at = (g, i, j) => [g.pos[(j * g.n + i) * 3], g.pos[(j * g.n + i) * 3 + 1], g.pos[(j * g.n + i) * 3 + 2]];
    for (let i = 0; i < n; i += 2) {
      const fine = at(f, i, 0), coarse = at(c, i0 + i / 2, j0);
      assert.ok(v3.len(v3.sub(fine, coarse)) < 1e-6, 'rim corners match');
    }
    const mid = at(f, 1, 0), a = at(c, i0, j0), bb = at(c, i0 + 1, j0);
    assert.ok(v3.len(v3.sub(mid, v3.lerp(a, bb, 0.5))) < 1e-6, 'rim midpoints sit on the coarse edge');
  }
});

test('gravity drive: charge, mass lock, the well limit, a safe drop at the station', () => {
  const sc = stationSystem(), st = sc.station;
  // mass locked beside the station
  const c0 = makeCraft('ship', v3.add(st.c, v3.mul(st.axis, 3)), v3.mul(st.axis, -1));
  flyStep(sc, c0, { ...I, sc: true }, 0.1);
  assert.equal(c0.mode, 'normal');
  assert.match(c0.msg, /Mass locked/);
  // clear of it: the drive charges, then takes you in
  const c = makeCraft('ship', v3.add(st.c, v3.mul(st.axis, 20)), st.axis);
  flyStep(sc, c, { ...I, sc: true }, 0.1);
  assert.equal(c.mode, 'charging');
  for (let t = 0; t < CHARGE_S + 0.2; t += 0.1) flyStep(sc, c, I, 0.1);
  assert.equal(c.mode, 'gravity');
  // the limit rises as you climb out of the well
  const W1 = toWorld(sc, c.fr, c.p);
  assert.ok(wellLimit(sc, v3.add(W1, v3.mul(st.axis, 1e6))) > wellLimit(sc, W1) * 10);
  c.throttle = 1;
  for (let t = 0; t < 20; t += 0.1) { sc.t += 0.1; flyStep(sc, c, I, 0.1); }
  const W2 = toWorld(sc, c.fr, c.p);
  assert.ok(v3.len(v3.sub(W2, st.c)) > 5000, 'twenty seconds out, thousands of km');
  // turn back and come in at the station; drop when it's near and slow enough
  let dropped = false, d0 = 0;
  for (let i = 0; i < 4000 && !dropped; i++) {
    sc.t += 0.1;
    const W = toWorld(sc, c.fr, c.p), o = ortho(v3.sub(st.c, W), [0, 0, 1]);
    const fw = (d) => { const q = fromWorld(sc, c.fr, v3.add(W, d)); return v3.norm(v3.sub(q, c.p)); };
    c.f = fw(o.f); c.u = fw(o.u); c.r = v3.norm(v3.cross(c.u, c.f)); c.rot = [0, 0, 0];
    c.throttle = 0.7;
    flyStep(sc, c, I, 0.1);
    const d = v3.len(v3.sub(toWorld(sc, c.fr, c.p), st.c));
    if (d < 7.8 && c.sc < 12) { d0 = d; flyStep(sc, c, { ...I, sc: true }, 0.1); dropped = true; }
  }
  assert.ok(dropped, 'came in to the station in gravitational cruise');
  assert.equal(c.mode, 'normal');
  const d = v3.len(v3.sub(toWorld(sc, c.fr, c.p), st.c));
  assert.ok(Math.abs(d - d0) < 0.1, `a safe drop leaves you where you were (${d.toFixed(2)} km, from ${d0.toFixed(2)})`);
  assert.match(requestDocking(sc, c), /cleared for pad/);
  assert.ok(PADS.some((p) => p.n === c.dock), 'a real pad'); // (was: never a pad someone is parked on; no one is parked for good now, the board's busy pads are left out of the clearance)
});

test('gravity drive drops you out low over a world', () => {
  const sc = stationSystem();
  const b = sc.bodies.find((x) => solid(x) && x.relief > 0);
  const P = v3.add(b.c, [b.R * 3, 0, 0]);
  const c = makeCraft('ship', P, [-1, 0, 0]);
  c.mode = 'gravity'; c.sc = 500; c.throttle = 1;
  for (let i = 0; i < 3000 && c.mode === 'gravity'; i++) flyStep(sc, c, I, 0.1);
  assert.equal(c.mode, 'normal');
  assert.match(c.msg, /Dropped out over/);
  const alt = v3.len(v3.sub(toWorld(sc, c.fr, c.p), b.c)) - b.R;
  assert.ok(alt > 0 && alt < 60, `low over the ground (${alt.toFixed(1)} km)`);
});

test('the slot takes the ship only square to it, and the pad takes it docked', () => {
  // the slot: 200 m wide, 54 m high; the ship 141 m long, 62 m across, 27 m deep: it fits only within about 24° of square
  const e = (roll) => { const c = Math.abs(Math.cos(roll)), s = Math.abs(Math.sin(roll)); return [70.5, 31 * c + 13.7 * s, 31 * s + 13.7 * c]; };
  assert.equal(stationClear([STATION.L / 2 - 60, 0, 0], e(0)), true);
  assert.equal(stationClear([STATION.L / 2 - 60, 0, 0], e(Math.PI / 2)), false, 'turned on its side it does not fit');
  assert.equal(stationClear([STATION.L / 2 - 60, 0, 0], e(0.35)), true, 'a little off square still goes in');
  assert.equal(stationClear([STATION.L / 2 - 60, 0, 0], e(0.6)), false, 'too far off square does not');
  assert.equal(stationClear([0, 0, 0], e(0)), true, 'the hangar is open');
  assert.equal(stationClear([0, 0, STATION.R * 0.7], e(0)), false, 'the hull is solid');

  const sc = stationSystem(), st = sc.station;
  const fr0 = stationFrame(st, 0);
  const c = makeCraft('ship', v3.add(st.c, v3.mul(st.axis, 6)), v3.mul(st.axis, -1), fr0.u);
  assert.match(requestDocking(sc, c), /cleared/);
  c.dock = 1; // (this flight is scripted for a floor pad; the station may now clear a ship to a pad on any face)
  let hits = 0;
  for (let i = 0; i < 20000 && c.mode !== 'docked'; i++) {
    sc.t += 0.05;
    const fr = stationFrame(st, sc.t), { q } = inStation(sc, c), inside = c.fr.kind === 'station';
    let up = 0, side = 0;
    if (!inside) {
      // square to the slot as it turns, along the axis
      c.f = v3.mul(fr.f, -1); c.u = fr.u; c.r = v3.cross(c.u, c.f);
      up = Math.max(-1, Math.min(1, -q[2] / 30)); side = Math.max(-1, Math.min(1, q[1] / 30));
      c.throttle = Math.abs(q[1]) < 30 && Math.abs(q[2]) < 15 ? 0.25 : 0;
    } else {
      c.f = [-1, 0, 0]; c.u = [0, 0, 1]; c.r = v3.cross(c.u, c.f);
      const pad = PADS.find((p) => p.n === c.dock), P = c.p.map((x) => x * 1000), dx = pad.c[0] - P[0];
      const deep = P[0] < 280, over = Math.hypot(dx, pad.c[1] - P[1]) < 20;
      c.throttle = deep ? Math.max(-0.4, Math.min(0.2, -dx / 300)) : 0.2;
      side = deep ? Math.max(-1, Math.min(1, -(pad.c[1] - P[1]) / 40)) : Math.max(-1, Math.min(1, P[1] / 20));
      up = !deep ? Math.max(-1, Math.min(1, -P[2] / 10)) : over ? -0.05 : Math.max(-1, Math.min(1, (-120 - P[2]) / 40));
      if (over && !c.gear) flyStep(sc, c, { ...I, gear: true }, 0);
    }
    flyStep(sc, c, { ...I, up, side }, 0.05);
    if (c.shake === 0.5) hits++;
  }
  assert.equal(c.mode, 'docked', c.msg);
  assert.equal(hits, 0, 'never touched the station');
  assert.equal(c.fr.kind, 'station', 'docked in the station\'s turning frame');
  // and back out
  c.throttle = 0.1;
  // (drum2: the pad's lift is carrying it down to its bay, bays.js: launching skips that, then the pad rises, then the launch itself; the same button each time)
  for (let i = 0; i < 4 && c.mode !== 'normal'; i++) flyStep(sc, c, { ...I, launch: true }, 0.05); // (only a launch takes it off the pad)
  assert.equal(c.mode, 'normal');
});

test('landing: gear down and gentle sets you down; gear up bounces', () => {
  const sc = stationSystem();
  const b = sc.bodies.find((x) => solid(x) && x.relief > 0);
  const c = makeCraft('ship', [0, 0, 0]);
  placeOnGround(sc, c, b.id, [0.3, 0.5, 0.8]);
  c.mode = 'normal'; c.gear = true; c.p = v3.mul(v3.norm(c.p), v3.len(c.p) + 0.5);
  for (let i = 0; i < 4000 && c.mode !== 'landed'; i++) flyStep(sc, c, { ...I, up: -0.08 }, 0.05);
  assert.equal(c.mode, 'landed', c.msg);
  assert.ok(Math.abs(altitude(sc, c).alt) < 0.005); // (on its feet: the ground under its middle a few meters off)
  const d = makeCraft('ship', [0, 0, 0]);
  placeOnGround(sc, d, b.id, [0.3, 0.5, 0.8]);
  d.mode = 'normal'; d.gear = false; d.p = v3.mul(v3.norm(d.p), v3.len(d.p) + 0.05);
  for (let i = 0; i < 400; i++) flyStep(sc, d, { ...I, up: -1 }, 0.05);
  assert.equal(d.mode, 'normal');
  assert.match(d.msg, /gear down/);
});

test('the rover keeps its wheels on the ground and tilts with it', () => {
  const sc = stationSystem();
  const b = sc.bodies.find((x) => solid(x) && x.relief > 0);
  const r = makeCraft('rover', [0, 0, 0]);
  placeOnGround(sc, r, b.id, [0.3, 0.56, 0.8], [0, 0, 1]); // (was [0.3, 0.52, 0.8] before the Trailglass Beetle's real size (8.3 m, six wheels 1.7 m out: it meets other rocks), and [0.3, 0.5, 0.8] before that: the new terrain's rocks put a boulder on that course that tips the rover over: rockdrive.js; a start 0.02 aside is clear)
  r.throttle = 1;
  const p0 = r.p.slice();
  for (let i = 0; i < 600; i++) {
    flyStep(sc, r, { ...I, yaw: i < 200 ? 0.6 : 0 }, 0.05);
    const a = altitude(sc, r);
    assert.ok(a.alt >= -0.00025 && a.alt <= boulderTop(b, a.n) + 0.009, 'on the ground'); // (the origin may sit up to the suspension's 0.25 m under the ground at its own middle: the body lies on the plane through its six wheels and moves on springs, beetle-ride.js) (or up on the rocks its wheels stand on: the hull rides the plane through the six wheels, rockdrive.js, no higher than the biggest boulder, 9 m)
    assert.ok(v3.dot(r.u, a.n) > 0.5, 'upright');
  }
  assert.ok(v3.len(v3.sub(r.p, p0)) > 0.05, 'drove a good way'); // (a boulder on this course stops it at about 80 m now: rockdrive.js; 0.2 km before)
});

test('a docked ship sits on its pad in the station\'s frame and turns with it', () => {
  const sc = stationSystem();
  const c = makeCraft('ship', [0, 0, 0]);
  placeOnPad(sc, c, 4);
  const a = toWorld(sc, c.fr, c.p);
  sc.t += 10;
  flyStep(sc, c, I, 0.1);
  const b = toWorld(sc, c.fr, c.p);
  assert.equal(c.mode, 'docked');
  assert.ok(v3.len(v3.sub(a, b)) > 0.05, 'the station turned, and the ship with it');
});
