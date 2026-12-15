// The DSCF Charon (a placeholder from the user's Echoes setting): a derelict signal at rest in Sol's Kuiper belt at
// 40.96 AU, dark, its rings turning against each other, not a port, its model right-handed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { LS_PER_AU, KM_PER_LS } from '../src/space/system.js';
import { systemScene, stationsOf, v3 } from '../src/flight/world3d.js';
import { poisIn } from '../src/flight/poi.js';
import { ports } from '../src/flight/missions.js';
import { charonMesh, triCount, relicPois, relicKnown, resolveRelic, relicStep, relicLabel, relicFrame, pingLevel, RING_RAD_S, CHARON } from '../src/flight/charon.js';
import { systemTree } from '../src/flight/sysmap.js';

const AU = LS_PER_AU * KM_PER_LS, sol = () => systemScene(MW1_SEED, 'real:sol', data.space, 958022640);
const relic = (sc) => sc.sys.relics.find((r) => r.id === 'dscf-charon');

test('the Charon is in Sol at 40.96 AU, in the Kuiper belt, away from Pluto, and at rest', () => {
  const sc = sol(), r = relic(sc);
  assert.ok(r);
  assert.ok(Math.abs(Math.hypot(...r.p) / AU - 40.96) < 1e-6);
  const belt = sc.sys.bodies.find((b) => b.id === 'kuiper-belt'), ls = Math.hypot(...r.p) / KM_PER_LS;
  assert.ok(ls >= belt.inner && ls <= belt.outer, 'inside the belt');
  assert.ok(Math.abs(r.p[2]) / Math.hypot(...r.p) < 0.1, 'near the ecliptic');
  assert.ok(v3.len(v3.sub(r.p, sc.byId.pluto.c)) / AU > 20, 'far from Pluto');
  // fixed: the same point a year later
  assert.deepEqual(systemScene(MW1_SEED, 'real:sol', data.space, 958022640 + 3.2e7).sys.relics[0].p, r.p);
  // a signal among the system's points of interest, in Sol only
  assert.equal(poisIn(sc, MW1_SEED).filter((q) => q.kind === 'relic').length, 1);
});

test('it cannot be docked: no station, base or pad is it, and its model has no pads', () => {
  const sc = sol();
  assert.ok(![...stationsOf(sc), ...sc.bases].some((s) => /dscf/i.test(String(s.name))));
  assert.ok(!sc.sys.ports.stations.concat(sc.sys.ports.bases).some((s) => /dscf/i.test(s.name)));
  assert.ok(!ports(sc).some((p) => /dscf/i.test(p.name)));
  for (const p of charonMesh()) { assert.ok(!p.tag || p.tag === 'glow', 'no pad ring or pad light'); assert.ok(p.pad == null); }
});

test('its six rings turn at 2 rpm, A against B', () => {
  assert.ok(Math.abs(RING_RAD_S - (2 * 2 * Math.PI) / 60) < 1e-12);
  const rings = new Map();
  for (const p of charonMesh()) if (p.spin) rings.set(p.ring, p.spin.w);
  assert.deepEqual([...rings.keys()], ['A1', 'A2', 'A3', 'B1', 'B2', 'B3']);
  for (const k of ['A1', 'A2', 'A3']) assert.ok(Math.abs(rings.get(k) - RING_RAD_S) < 1e-12);
  for (const k of ['B1', 'B2', 'B3']) assert.ok(Math.abs(rings.get(k) + RING_RAD_S) < 1e-12);
  assert.equal(CHARON.cantDeg, 45.3);
});

test('the model is not mirrored: faces wind with their normals, starboard is +y, its frame is right-handed', () => {
  const mesh = charonMesh(), cx = (p) => p.pts.reduce((s, q) => v3.add(s, v3.mul(q, 1 / p.pts.length)), [0, 0, 0]);
  for (const p of mesh) {
    if (!p.n) continue;
    const g = v3.cross(v3.sub(p.pts[1], p.pts[0]), v3.sub(p.pts[2], p.pts[0]));
    assert.ok(v3.dot(g, p.n) > 0, 'winding agrees with the normal');
  }
  // the Research Wing (midships, s 260-300: x 50..90) stands out to starboard; the receive dish (bow cap) to port
  const wing = mesh.filter((p) => !p.spin && !p.fine && cx(p)[0] >= 52 && cx(p)[0] <= 88 && Math.abs(cx(p)[1]) > 15);
  assert.ok(wing.length >= 3 && wing.every((p) => cx(p)[1] > 0), 'the Research Wing, starboard');
  const dish = mesh.filter((p) => !p.fine && cx(p)[1] < -18 && cx(p)[0] > 290);
  assert.ok(dish.length >= 8, 'the receive dish, port');
  // the drive array's thrust (aft) cants toward starboard: its bells' ends lie out at +y
  const ends = mesh.filter((p) => p.pts.length === 6 && p.pts.every((q) => q[0] < -330));
  assert.ok(ends.length === 4 && ends.every((p) => cx(p)[1] > 5));
  // not symmetric: a mirrored model would put the wing to port
  assert.ok(mesh.some((p) => cx(p)[1] > 30) && !mesh.some((p) => !p.spin && cx(p)[1] < -30 && cx(p)[0] > 40 && cx(p)[0] < 90));
  // the dark ship: lamps only the eight emergency ambers (the bow port, Pod Bays 1-4), dim
  const lamps = mesh.filter((p) => p.kind === 'lamp');
  assert.equal(lamps.length, 8);
  assert.ok(lamps.every((p) => p.c[0] > p.c[2] && p.c[0] < 200));
  // the frame it is set in, as every model's: r = f × u
  const f = relicFrame(relic(sol()));
  assert.ok(v3.len(v3.sub(f.r, v3.cross(f.f, f.u))) < 1e-9);
  assert.ok(triCount(mesh) > 1000 && triCount(mesh) < 3000, 'low poly');
});

test('the signal is labeled before and after a scan, and pings', () => {
  const sc = sol(), r = relic(sc), q = relicPois(sc)[0], sys = 'real:sol', profile = {};
  assert.equal(q.name, 'Unidentified signal');
  assert.equal(relicLabel(r, relicKnown(profile, sys, r.id)), 'Unidentified signal');
  // far off, nothing; within its reveal range, made out
  assert.equal(relicStep(profile, sys, r, v3.add(r.p, [3e6, 0, 0])), false);
  assert.equal(relicLabel(r, relicKnown(profile, sys, r.id)), 'Unidentified signal');
  assert.equal(relicStep(profile, sys, r, v3.add(r.p, [1e5, 0, 0])), true);
  assert.equal(relicLabel(r, relicKnown(profile, sys, r.id)), 'DSCF Charon (derelict)');
  assert.equal(resolveRelic(profile, sys, r.id), false, 'only once');
  // its beacon: a ping each cycle, quiet between
  assert.ok(pingLevel(r, 0.04 * r.pingS) > 0.99 && pingLevel(r, 0.9 * r.pingS) < 0.1);
  assert.ok(Math.abs(pingLevel(r, 1) - pingLevel(r, 1 + r.pingS)) < 1e-9);
});

test('it is on the system map, a signal under the Kuiper belt', () => {
  const it = systemTree(sol()).items.find((i) => i.id === 'poi:dscf-charon');
  assert.ok(it && it.kind === 'signal' && it.host.id === 'kuiper-belt');
});
