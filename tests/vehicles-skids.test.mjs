// The retracting skids: carried by the import (ship.gear), posed as the handover's formula has it (turn about the point and axis, then move), in
// both levels of detail, baked for the card within its group limit (the settled states baked, the moving one posed), and used in a race: on the
// grid the racers sit on their skids, at the lights they lift off and the skids retract (1.7 s, smoothstep), after the finish they are lowered.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { data } from './helpers.mjs';
import { importModel, checkGear } from '../tools/model-import.mjs';
import { modelOf, gearOf, gearEase, gearPose, gearPoint, gearDir, turnAbout, vehicleMesh, unpack, craftSpec, craftBoxes, shadowTriangles } from '../src/vehicles/model.js';
import { speedMeshOf } from '../src/flight/speedermesh.js';
import { posedParts, bakePolys, TexAtlas, GROUPS } from '../src/flight/gpu-models.js';
import { newSkids, stepSkids, skidDrop, SKIDS } from '../src/vehicles/skids.js';
import { RaceSession } from '../src/flight/racesession.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { board, ports } from '../src/flight/missions.js';
import { trackFromSpec } from '../src/flight/racetrack.js';

const IDS = ['hover-racer', 'hover-saucer', 'hover-sphere'], D2R = Math.PI / 180;
const raw = (id, f = 'geometry.json') => JSON.parse(fs.readFileSync(new URL(`../assets/models/${id}/${f}`, import.meta.url), 'utf8'));
const key = (p) => p.map((v) => Math.round(v * 1e6)).join(',');
/** The handover's formula, written out on its own: the two nearest keys linearly, turn about point and axis by the degrees, then move by the delta. */
function handover(g, v, t) {
  const K = g.keys;
  let i = 0;
  while (i < K.length - 2 && t > K[i + 1][0]) i++;
  const f = (t - K[i][0]) / (K[i + 1][0] - K[i][0]), at = (j) => K[i][j] + (K[i + 1][j] - K[i][j]) * f;
  const q = turnAbout(v, { point: g.point, axis: g.axis }, at(4) * D2R);
  return [q[0] + at(1), q[1] + at(2), q[2] + at(3)];
}

test('the import carries ship.gear into the module, the same as the export, for all three racers', () => {
  for (const id of IDS) {
    const g = raw(id).ship.gear;
    assert.ok(g && g.seconds === 1.7 && g.ease === 'smoothstep', id);
    assert.deepEqual(modelOf(id).gear, g);
    assert.deepEqual(gearOf(id), g);
    assert.deepEqual(importModel(id).model.gear, g);
    assert.ok(!modelOf(id).pivots.some((p) => p.parts.some((n) => g.parts.some((q) => q.parts.includes(n)))), `${id}: gear parts are not steering pivots'`);
  }
});

test('the import checks the gear: its parts in both models, each once, none a pivot\'s, keys from t = 0 to 1; the light model the same gear', () => {
  const g = raw('hover-racer').ship.gear, all = new Set(g.parts.flatMap((p) => p.parts)), bad = (gear, parts = all, light = all, lg = gear, piv) => () => checkGear('x', gear, parts, light, lg, piv);
  assert.equal(checkGear('x', g, all, all, g), g);
  assert.throws(bad(g, new Set([...all].slice(1))), /not there/);
  assert.throws(bad(g, all, new Set([...all].slice(1))), /light model/);
  assert.throws(bad(g, all, all, { ...g, seconds: 2 }), /another ship.gear/);
  assert.throws(bad({ ...g, parts: [g.parts[0], g.parts[0]] }), /twice/);
  assert.throws(bad(g, all, all, g, new Set([g.parts[0].parts[0]])), /steering pivot/);
  const mod = (f) => { const c = JSON.parse(JSON.stringify(g)); f(c); return c; };
  assert.throws(bad(mod((c) => { c.parts[0].keys[0][0] = -0.1; })), /t = 0 to t = 1/);
  assert.throws(bad(mod((c) => { c.parts[0].keys[3] = [0.05, 0, 0, 0, 0]; })), /forward/);
  assert.throws(bad(mod((c) => { c.parts[0].keys[2] = [0.2, 0, 0, 0]; })), /not \[t, dx, dy, dz, degrees\]/);
  assert.throws(bad(mod((c) => { delete c.parts[0].point; })), /point and an axis/);
  assert.throws(bad(mod((c) => { c.seconds = 0; })), /seconds/);
});

test('the gear parts are in both levels of detail, every polygon of them in a gear group of its own entry', () => {
  for (const id of IDS) {
    const M = modelOf(id);
    for (const lod of [0, 1]) {
      const parts = new Set(unpack(M, lod).map((r) => r.part)), mesh = vehicleMesh(id, lod);
      M.gear.parts.forEach((g, k) => {
        for (const n of g.parts) {
          assert.ok(parts.has(n), `${id} lod ${lod}: ${n}`);
          assert.ok(mesh.filter((q) => q.part === n).every((q) => q.grp === `gear_${k}` && q.sk === g), `${id} lod ${lod}: ${n} grouped`);
        }
      });
      assert.ok(!mesh.some((q) => q.sk && q.pv), 'no part is both');
    }
  }
});

test('the skids\' parts posed match the handover\'s formula: at t = 0 where the export has them, at t = 0.5 by the CPU pose, at t = 1 in the baked stowed mesh', () => {
  for (const id of IDS) {
    const M = modelOf(id);
    for (const lod of [0, 1]) {
      const down = vehicleMesh(id, lod), stowed = vehicleMesh(id, lod, null, true);
      assert.notEqual(down, stowed); assert.equal(vehicleMesh(id, lod, null, true), stowed, 'cached');
      assert.equal(down.length, stowed.length);
      M.gear.parts.forEach((g, k) => {
        const names = new Set(g.parts), recs = unpack(M, lod).filter((r) => names.has(r.part));
        const verts = recs.flatMap((r) => r.vertices);
        for (const t of [0, 0.5, 1]) {
          const want = new Set(verts.map((v) => key(handover(g, v, t))));
          const T = gearPose(g, t);
          const got = new Set(down.filter((q) => q.sk === g).flatMap((q) => q.pts.map((p) => key(gearPoint(T, p)))));
          assert.deepEqual([...got].sort(), [...want].sort(), `${id} lod ${lod} group ${k} at t = ${t}`);
          if (t === 1) {
            const baked = new Set(stowed.filter((q) => names.has(q.part)).flatMap((q) => q.pts.map(key)));
            assert.deepEqual([...baked].sort(), [...want].sort(), `${id} lod ${lod} group ${k}: the stowed mesh`);
            assert.ok(stowed.filter((q) => names.has(q.part)).every((q) => !q.grp && !q.sk), 'baked: nothing moves');
          }
        }
        // (a normal turns with its part and does not move)
        const q = down.find((x) => x.sk === g), T5 = gearPose(g, 0.5), n = gearDir(T5, q.n);
        assert.ok(Math.abs(Math.hypot(...n) - 1) < 1e-9);
      });
      // (everything else stays where it is)
      const still = (m) => new Set(m.filter((q) => !q.sk && !M.gear.parts.some((g) => g.parts.includes(q.part))).map((q) => q.pts.map(key).join('|')));
      assert.deepEqual([...still(down)].sort(), [...still(stowed)].sort());
    }
  }
});

test('the ease is the export\'s smoothstep, and the key interpolation is linear between the two nearest keys', () => {
  const g = gearOf('hover-racer');
  assert.equal(gearEase(g, 0), 0); assert.equal(gearEase(g, 1), 1); assert.equal(gearEase(g, 0.5), 0.5); assert.ok(Math.abs(gearEase(g, 0.25) - 0.15625) < 1e-12);
  assert.equal(gearEase(g, -1), 0); assert.equal(gearEase(g, 3), 1);
  const part = g.parts[0], a = gearPose(part, 0.55), b = gearPose(part, 0.5), c = gearPose(part, 0.6);
  assert.ok(Math.abs(a.ang - (b.ang + c.ang) / 2) < 1e-12 && Math.abs(a.d[0] - (b.d[0] + c.d[0]) / 2) < 1e-12);
});

test('on the card: down and stowed are meshes with no moving skids, in between the skids are groups posed in the dynamic stream; no mesh is over the group limit (the sphere needs 21)', () => {
  assert.ok(GROUPS >= 21 && GROUPS <= 24, 'a float holds 24 bits of the mask exactly');
  const env = () => ({ atlas: new TexAtlas(), stationTex: null });
  for (const id of IDS) {
    const M = modelOf(id), extra = (M.boarding ? 1 : 0) + (M.sideJets ? 1 : 0), need = M.pivots.length + M.gear.parts.length + extra; // (the orb's boarding parts and its side jets are a group each: hx:board, hx:jets)
    for (const lod of [0, 1]) {
      const down = speedMeshOf({ mesh: 'speeder', craft: id, lod }), stowed = speedMeshOf({ mesh: 'speeder', craft: id, lod, skid: 1 });
      assert.notEqual(down, stowed);
      const ed = bakePolys(down, env()), es = bakePolys(stowed, env());
      assert.equal(ed.groups.size, need, `${id}: ${need} groups`); assert.ok(ed.groups.size <= GROUPS);
      assert.equal(es.groups.size, M.pivots.length + extra, 'stowed: only the thrusters (and the boarding parts and jets) move'); // (+ the orb's hx groups)
      for (const e of [ed, es]) {
        const grouped = e.polys.filter((p) => p.grp).length;
        let n = 0; for (const v of e.byGroup.values()) n += v.length;
        assert.equal(n, grouped, 'every moving polygon is in a group');
      }
      // at rest (down) and settled (stowed) nothing is posed; in between the skids are, and left out of the static draw
      assert.deepEqual(posedParts(ed, { mesh: 'speeder', craft: id, skid: 0 }), { excl: 0, polys: [] });
      assert.deepEqual(posedParts(es, { mesh: 'speeder', craft: id, skid: 1 }), { excl: 0, polys: [] });
      const P = posedParts(ed, { mesh: 'speeder', craft: id, skid: 0.5 });
      const gearPolys = down.filter((q) => q.sk).length;
      assert.equal(P.polys.length, gearPolys);
      let want = 0; M.gear.parts.forEach((_, k) => { want |= 1 << (ed.groups.get(`gear_${k}`) - 1); });
      assert.equal(P.excl, want);
      assert.ok(P.excl < 2 ** 24, 'the mask is exact in a float');
      // (a posed polygon is the CPU's: the same points)
      const q = P.polys[0], src = down.find((x) => x.i === q.i), T = gearPose(src.sk, 0.5);
      assert.deepEqual(q.pts, src.pts.map((v) => gearPoint(T, v)));
    }
  }
  assert.equal(modelOf('hover-sphere').pivots.length + modelOf('hover-sphere').gear.parts.length, 21);
});

test('stowed, the sphere\'s skid boxes are left out of its collision boxes, its knock radius and its shadow; the tile and the saucer\'s do not have any', () => {
  const sp = craftSpec('hover-sphere');
  assert.equal(craftBoxes('hover-sphere').length, 9); assert.equal(craftBoxes('hover-sphere', true).length, 7);
  assert.ok(sp.radiusStowed < sp.radius);
  assert.equal(shadowTriangles('hover-sphere').length, 9 * 12); assert.equal(shadowTriangles('hover-sphere', true).length, 7 * 12);
  for (const id of ['hover-racer', 'hover-saucer']) { const s = craftSpec(id); assert.equal(s.radiusStowed, s.radius); assert.equal(craftBoxes(id, true).length, craftBoxes(id).length); }
  // the lowest the belly goes: stowed, nothing of the craft (but the thrusters' own bells) is under the boxes' floor
  for (const id of IDS) {
    const low = (m) => Math.min(...m.flatMap((q) => q.pts.map((p) => p[2])));
    assert.ok(low(vehicleMesh(id, 0, null, true)) > low(vehicleMesh(id, 0)) + 0.19, `${id}: stowed, the belly is the lowest point`); // (0.84 m up for the tile, 0.94 the saucer, 0.2 the sphere)
  }
});

test('the skids\' state: down and resting on the grid, off the ground and then retracting at the lights over the gear\'s seconds with its ease, lowered after the finish', () => {
  for (const id of IDS) {
    const k = newSkids(id), g = gearOf(id), grid = { go: false, finished: false, speed: 0 }, run = { go: true, finished: false, speed: 60 };
    for (let i = 0; i < 120; i++) stepSkids(k, 1 / 60, grid);
    assert.deepEqual([k.t, k.lift, k.s], [0, 0, 0]); assert.equal(skidDrop(k, 1.6), 1.6);
    // the lights: it rises first, the skids begin to go once it is clear
    let leftAt = null, rose = 0, retracted = null;
    for (let i = 1; i <= 600; i++) {
      stepSkids(k, 1 / 60, run);
      if (k.lift > 0 && rose === 0) rose = i / 60;
      if (k.s > 0 && leftAt === null) leftAt = i / 60;
      if (k.t >= 1 && retracted === null) retracted = i / 60;
      if (leftAt === null) assert.equal(k.t, 0);
    }
    assert.ok(rose > 0 && rose < 0.1, 'lifts off at the lights'); assert.ok(leftAt >= SKIDS.rise * SKIDS.retractAfter - 0.1 && leftAt < 0.6, `the skids start to go at ${leftAt} s`);
    assert.ok(Math.abs(retracted - leftAt - g.seconds) < 0.05, `retracted ${retracted - leftAt} s after (${g.seconds})`);
    assert.deepEqual([k.t, k.lift], [1, 1]); assert.equal(skidDrop(k, 1.6), 0);
    // the ease: half way through the time is half way of the state, a quarter is under it
    const m = newSkids(id); m.rise = 1; m.lift = 1;
    for (let i = 0; i < Math.round(g.seconds * 60 / 4); i++) stepSkids(m, 1 / 60, run);
    assert.ok(Math.abs(m.t - gearEase(g, m.s)) < 1e-12 && m.t < m.s && Math.abs(m.s - 0.25) < 0.02, `${m.s} ${m.t}`);
    // the finish: the skids come down (the same motion backwards), and it sets down on them once it has slowed
    const fin = { go: true, finished: true, speed: 40 };
    for (let i = 0; i < 60 * (g.seconds + 0.3); i++) stepSkids(k, 1 / 60, fin);
    assert.deepEqual([k.t, k.lift], [0, 1], 'skids down, still flying');
    for (let i = 0; i < 60 * 3; i++) stepSkids(k, 1 / 60, { ...fin, speed: 2 });
    assert.deepEqual([k.t, k.lift], [0, 0]); assert.equal(skidDrop(k, 1.6), 1.6);
  }
});

const sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const base = scene.bases[0], body = scene.byId[base.bodyId], port = ports(scene).find((p) => p.id === base.id);
const mission = board(scene, port, sys.startMt, null).find((x) => x.kind === 'race' && x.variant === 'circuit');
const session = (craft, o = {}) => new RaceSession({ lead: 0, scene, body, track: trackFromSpec(scene, mission.track), name: 'You', rivals: 3, seed: 'veh', level: 1, camLag: 0, craft, ...o }); // (lead: 0: no parked grid before the count: the parked phase is tested in tests/board-long.test.mjs)
const GO = { steer: 0, throttle: 1, brake: 0, boost: false, drift: false }, LOOK = { x: 0, y: 0, behind: false };

test('a race start: the racers sit on their skids on the grid, lift off at the lights and retract them; the rivals do the same; the drawn models say so', () => {
  for (const id of IDS) {
    const rs = session(id), sp = craftSpec(id);
    rs.step(1 / 60, GO, LOOK);
    assert.equal(rs.race.phase, 'grid');
    let v = rs.view();
    for (const m of v.models.filter((q) => q.id.startsWith('race:r') && q.mesh === 'speeder')) assert.equal(m.skid, 0, `${m.id} on its skids`);
    const me = () => rs.view().models.find((q) => q.id === 'race:you');
    assert.equal(me().skid, 0);
    // the craft is drawn its clearance lower on the grid than it floats (so the skids stand on the ground)
    const c = rs.speeder, k = rs.skids.get('you'), dist = (a, b) => v3.len(v3.sub(a.p, b.p)) * 1000, at = (lift) => { const was = k.lift; k.lift = lift; const P = rs.modelPose(c, id); k.lift = was; return P; };
    assert.equal(k.t, 0); assert.equal(rs.race.phase, 'grid');
    assert.ok(Math.abs(dist(at(0), at(1)) - sp.hover) < 1e-6, 'on the grid: its whole clearance lower');
    let t = 0, mid = null;
    while (rs.race.phase === 'grid' && t < 10) { rs.step(1 / 60, GO, LOOK); t += 1 / 60; }
    assert.equal(rs.race.phase, 'run');
    for (let i = 0; i < 60 * 5; i++) {
      rs.step(1 / 60, GO, LOOK);
      const m = me();
      if (mid === null && m.skid > 0.2 && m.skid < 0.8) mid = m.skid;
    }
    assert.ok(mid !== null, 'seen on its way');
    for (const m of rs.view().models.filter((q) => q.mesh === 'speeder')) assert.equal(m.skid, 1, `${m.id} stowed`);
    // the physics' own height is the same all along: the speeder floats at its clearance (the lowering is the picture's)
    assert.ok(Math.abs(c.z - (c.ground + sp.hover)) < 1.2, 'floating at its clearance');
    assert.equal(skidDrop(k, sp.hover), 0, 'hovering: its origin is the speeder\'s');
    // the knock radius follows the stowed boxes
    assert.equal(c.radius, sp.radiusStowed);
    // after the finish the skids come down
    rs.race.racers.forEach((r) => { r.finished = rs.race.t; });
    for (let i = 0; i < 60 * 3; i++) rs.stepSkids(1 / 60);
    for (const m of rs.view().models.filter((q) => q.mesh === 'speeder')) assert.equal(m.skid, 0, `${m.id} lowered`);
    assert.equal(c.radius, sp.radius);
  }
});
