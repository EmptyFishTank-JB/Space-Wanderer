// The built models' attach points and sizes match the registry they replace (src/flight/shiptypes.js, models.js): the Courser's seat, hardpoints' muzzles,
// three engines and their thrust lamps, gear feet, nav lamps on the right sides, its body inside its collision box and its length; the control tower
// standing where the hand-coded one did.
import test from 'node:test';
import assert from 'node:assert/strict';
import { typeOf } from '../src/flight/shiptypes.js';
import { loadHdModel, hdPolys } from '../src/models/index.js';
import { attachOf } from '../src/models/hdm.js';
import { courserMesh } from '../src/flight/models.js';

const T = typeOf('courser'), close = (a, b, tol = 0.01) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
const model = await loadHdModel('courser'), tower = await loadHdModel('control-tower');
const polys = (lod = 0) => hdPolys('courser', lod);
const centroid = (f) => [0, 1, 2].map((k) => (f.pts[0][k] + f.pts[1][k] + f.pts[2][k]) / 3);

test('the seat and the eye are the registry\'s, inside the hull and under the canopy', () => {
  assert.ok(close(attachOf(model, 'seat').p, T.seat)); assert.ok(close(attachOf(model, 'eye').p, T.seat));
  const [b0, b1] = model.bounds, s = T.seat;
  assert.ok(s[0] > b0[0] && s[0] < b1[0] && s[2] > b0[2] && s[2] < b1[2]);
  const above = polys().filter((f) => !f.gear && f.n[2] > 0.5 && Math.abs(centroid(f)[0] - s[0]) < 1 && Math.abs(centroid(f)[1]) < 1 && centroid(f)[2] > s[2]);
  assert.ok(above.length > 10 && above.every((f) => centroid(f)[2] > s[2] + 0.5), 'the faces over the seat are above the eye');
  assert.ok(polys().some((f) => f.kind === 'glass' && Math.abs(centroid(f)[0] - s[0]) < 1.5 && Math.abs(centroid(f)[1]) < 2.2 && centroid(f)[2] > s[2] + 1.5), 'canopy glass over the seat');
});

test('the four hardpoints: ids, sizes, muzzles, and a barrel ending at each muzzle', () => {
  const hp = model.attach.hardpoints;
  assert.equal(hp.length, T.hardpoints.length);
  for (const t of T.hardpoints) {
    const h = attachOf(model, 'hardpoints', t.id);
    assert.ok(h, t.id); assert.equal(h.size, t.size); assert.equal(h.where, t.where); assert.ok(close(h.p, t.muzzle), `${t.id} muzzle`); assert.deepEqual(h.d, [1, 0, 0]);
    // a barrel: some 'guns' polygon whose farthest point forward is at the muzzle's x within a few cm, and near its y and z
    const near = polys().filter((f) => f.pts.some((p) => Math.abs(p[0] - t.muzzle[0]) < 0.05 && Math.abs(p[1] - t.muzzle[1]) < 0.6 && Math.abs(p[2] - t.muzzle[2]) < 0.6));
    assert.ok(near.length >= 4, `${t.id}: a barrel's end at the muzzle`);
    assert.ok(polys().every((f) => f.pts.every((p) => !(Math.abs(p[1] - t.muzzle[1]) < 0.4 && Math.abs(p[2] - t.muzzle[2]) < 0.4) || p[0] <= t.muzzle[0] + 0.01)), `${t.id}: nothing of the model beyond the muzzle in its line`);
  }
});

test('three engines at the classic ones\' places, each a thrust lamp at its nozzle', () => {
  const th = model.attach.thrusters;
  assert.equal(th.length, 3);
  const classic = courserMesh().filter((f) => f.tag === 'thrust').map((f) => [f.pts[0][0], (f.pts[0][1] + f.pts[2][1]) / 2]);
  assert.deepEqual(classic.map((c) => c[1]).sort((a, b) => a - b), [-7, 0, 7]);
  for (const t of th) {
    assert.deepEqual(t.d, [-1, 0, 0]); assert.ok(Math.abs(t.p[0] - classic[0][0] + 0.0) < 0.1, 'at the classic lamps\' x (-15.65)');
    const lamps = polys().filter((f) => f.tag === 'thrust' && Math.abs(centroid(f)[1] - t.p[1]) < 1.7);
    assert.ok(lamps.length >= 6, 'the glow disc'); assert.ok(lamps.every((f) => f.n[0] < -0.99 && Math.abs(centroid(f)[0] - t.p[0]) < 0.1));
  }
  assert.equal(Math.min(...model.bounds[0].slice(0, 1)) > -16, true, 'the nozzles are the aft end');
});

test('the gear: three legs, feet at the registry\'s clearance, the polygons marked to stow', () => {
  const g = model.attach.gear;
  assert.equal(g.length, 3);
  const feet = -T.spec.clear * 1000;
  for (const l of g) assert.ok(Math.abs(l.p[2] - feet) < 0.01);
  const gear = polys().filter((f) => f.gear), rest = polys().filter((f) => !f.gear);
  assert.ok(Math.abs(Math.min(...gear.flatMap((f) => f.pts.map((p) => p[2]))) - feet) < 0.02, 'the feet reach the ground the registry says');
  assert.ok(Math.min(...rest.flatMap((f) => f.pts.map((p) => p[2]))) > feet + 0.8, 'with the gear up nothing hangs below the box');
});

test('the nav lamps: red to port, green to starboard, near the classic ones\' place', () => {
  const nav = polys().filter((f) => f.tag === 'nav'), side = (s) => nav.filter((f) => Math.sign(centroid(f)[1]) === s);
  assert.ok(side(-1).length >= 2 && side(1).length >= 2);
  assert.ok(side(-1).every((f) => f.c[0] > 200 && f.c[1] < 120), 'port red'); assert.ok(side(1).every((f) => f.c[1] > 200 && f.c[0] < 120), 'starboard green');
  for (const f of nav) assert.ok(centroid(f)[0] > -10 && centroid(f)[0] < -6 && Math.abs(centroid(f)[1]) > 16);
  assert.equal(model.attach.lights.filter((l) => l.tag === 'nav').length, 2);
});

test('the body fits the registry\'s box and the ship\'s length', () => {
  const [cx, cy, cz] = T.spec.boxC, [hx, hy, hz] = T.spec.box, tol = 0.8;
  const rest = polys().filter((f) => !f.gear).flatMap((f) => f.pts);
  const lo = (k) => Math.min(...rest.map((p) => p[k])), hi = (k) => Math.max(...rest.map((p) => p[k]));
  assert.ok(lo(0) >= cx - hx - tol && hi(0) <= cx + hx + tol, `x ${lo(0)}..${hi(0)}`);
  assert.ok(lo(1) >= cy - hy - tol && hi(1) <= cy + hy + tol, `y ${lo(1)}..${hi(1)}`);
  assert.ok(lo(2) >= cz - hz - tol && hi(2) <= cz + hz + tol, `z ${lo(2)}..${hi(2)}`);
  const hull = polys().filter((f) => !f.gear && f.pts.every((p) => p[0] > -14.1)); // (the hull without the nozzles' bells)
  assert.ok(Math.abs(Math.max(...hull.flatMap((f) => f.pts.map((p) => p[0]))) - Math.min(...hull.flatMap((f) => f.pts.map((p) => p[0]))) - T.len) < 1.5, 'about 28 m long');
  assert.equal(model.size.length, T.len);
});

test('the tower stands where the hand-coded one did, as tall, with a beacon on its mast', () => {
  const P = hdPolys('control-tower', 0), pts = P.flatMap((f) => f.pts);
  const core = P.filter((f) => f.pts.every((p) => Math.hypot(p[0] - 9, p[1]) < 14 && p[2] < 100));
  assert.ok(Math.min(...core.flatMap((f) => f.pts.map((p) => p[2]))) >= 0.29, 'its foot on the old one\'s');
  const top = Math.max(...core.flatMap((f) => f.pts.map((p) => p[2])));
  assert.ok(top > 90 && top < 100, `${top} m: the old tower\'s beacon top was 92.3`);
  const b = attachOf(tower, 'beacon', 'top'); assert.ok(Math.abs(b.p[0] - 9) < 0.01 && b.p[2] > 90);
  const beacon = P.filter((f) => f.tag === 'beacon'); assert.ok(beacon.length >= 6 && beacon.every((f) => f.kind === 'lamp'));
  assert.ok(pts.length > 0);
});
