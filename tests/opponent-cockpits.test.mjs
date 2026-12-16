// Opponents' cockpits and pilots (src/flight/occupants.js, racesession.js, tubesession.js): of the rivals that are at least OCCUPANT_PX (56) long on the screen only the nearest INTERIOR_MAX (2) get the
// cockpit and the pilot; every other rival has the hull's opaque canopy glass and its hull without the parts behind the glass (`cockpit`, `cabin`), on the processor's mesh and the card's alike; the player's own
// craft and the cockpit view are as they were.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { systemScene } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { board, ports } from '../src/flight/missions.js';
import { trackFromSpec } from '../src/flight/racetrack.js';
import { RaceSession } from '../src/flight/racesession.js';
import { TubeSession } from '../src/flight/tubesession.js';
import { speedMeshOf } from '../src/flight/speedermesh.js';
import { newOccupants, occupantModels, controlsOf, interiorRacers, INTERIOR_MAX, SKIP_HIDDEN, SKIP_GLASS } from '../src/flight/occupants.js';
import { OCCUPANT_PX } from '../src/vehicles/cockpit.js';
import { vehicleMesh } from '../src/vehicles/model.js';

const sys = getSystem(MW1_SEED, 'real:sol', data.space);
const scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const base = scene.bases[0], body = scene.byId[base.bodyId], port = ports(scene).find((p) => p.id === base.id);
const mission = board(scene, port, sys.startMt, null).find((x) => x.kind === 'race' && x.variant === 'circuit');
const IDLE = { steer: 0, throttle: 0, brake: 0, boost: false, drift: false }, NOLOOK = { x: 0, y: 0, behind: false };
const ground = (o = {}) => new RaceSession({ scene, body, track: trackFromSpec(scene, mission.track), name: 'You', rivals: 5, seed: 'oc', level: 1, camLag: 0, craft: 'hover-racer', ...o });
const warm = (rs, n = 30) => { for (let i = 0; i < n; i++) rs.step(1 / 60, IDLE, NOLOOK); return rs.view(); };
const occOf = (models, id) => models.filter((m) => m.id.startsWith(`occ:race:${id}:`));
const hullOf = (models, id) => models.find((m) => m.id === `race:${id}`);
const partsOf = (mesh) => new Set(mesh.map((q) => q.part));

test('interiorRacers: the largest on the screen that pass the 56 px check, at most INTERIOR_MAX, never the player or a craft without a cockpit', () => {
  assert.equal(INTERIOR_MAX, 2); assert.equal(OCCUPANT_PX, 56);
  const R = (id, px, o = {}) => ({ id, px, player: false, craft: 'hover-racer', ...o });
  const list = [R('a', 60), R('b', 120), R('you', 300, { player: true }), R('c', 90), R('d', 55.9), R('e', 400, { craft: 'placeholder' })]; // (the saucer has a cockpit now: the craft without one is the placeholder)
  assert.deepEqual([...interiorRacers(list)].sort(), ['b', 'c']); // (a is passed over: 60 is a check pass but the third; d fails the check; e has no cockpit)
  assert.deepEqual([...interiorRacers(list, 1)], ['b']); assert.deepEqual([...interiorRacers(list, 3)].sort(), ['a', 'b', 'c']);
  assert.equal(interiorRacers([R('x', 10), R('y', 55)]).size, 0);
});

test('occupantModels: a rival that is not given the inside has no cockpit and no pilot and its hull loses the parts behind the glass; one that is given it has both and as before', () => {
  const O = newOccupants('s'), ctl = controlsOf({ steer: 0, thr: 0 }, null, 0), r = { id: 'r1', craft: 'hover-racer', player: false };
  const mk = () => ({ id: 'race:r1', fr: 'f', p: [0, 0, 0], f: [1, 0, 0], r: [0, 1, 0], u: [0, 0, 1], craft: 'hover-racer', px: 100 });
  const full = mk(), a = occupantModels({ O, r, ctl, px: 100, interior: true }, full);
  assert.deepEqual(a.map((x) => x.mesh), ['cockpit', 'pilot']); assert.deepEqual(full.skip, SKIP_GLASS); // (as before: the glass and the old inside out, the pilot seen through the frame)
  const glass = mk(), b = occupantModels({ O, r, ctl, px: 100, interior: false }, glass);
  assert.deepEqual(b, []); assert.deepEqual(glass.skip, SKIP_HIDDEN); assert.ok(!glass.skip.includes('canopy_glass')); // (the glass stays: opaque)
  const speck = mk(), c = occupantModels({ O, r, ctl, px: OCCUPANT_PX - 1 }, speck);
  assert.deepEqual(c, []); assert.deepEqual(speck.skip, SKIP_HIDDEN);
  // (a craft that has no cockpit at all still leaves out what is behind its glass)
  const saucer = { ...mk(), craft: 'placeholder' }; assert.deepEqual(occupantModels({ O, r: { ...r, craft: 'placeholder' }, ctl, px: 300 }, saucer), []); assert.deepEqual(saucer.skip, SKIP_HIDDEN); // (the saucer has a cockpit now: the craft without one is the placeholder)
});

test('the hull without the hidden parts: no cockpit or cabin polygons, the glass and the frame kept, fewer triangles, on the processor path and the card path', () => {
  for (const craft of ['hover-racer', 'hover-saucer', 'hover-sphere']) for (const lod of [0, 1]) {
    const whole = vehicleMesh(craft, lod), cut = vehicleMesh(craft, lod, null, false, SKIP_HIDDEN);
    const pw = partsOf(whole), pc = partsOf(cut);
    assert.ok(pw.has('cockpit') && pw.has('canopy_glass'));
    for (const hidden of SKIP_HIDDEN) assert.ok(!pc.has(hidden), `${craft} ${lod}: ${hidden} is out`);
    assert.ok(pc.has('canopy_glass') && pc.has('canopy_frame'), `${craft} ${lod}: the glass and its frame stay`);
    assert.ok(cut.tris < whole.tris);
    assert.ok(cut.filter((q) => q.kind === 'glass').length > 0); // (glass is drawn as an opaque, tinted patch by both rasters: kind 'glass')
    // (the model's mesh as each path asks for it: speedMeshOf(m, gpu))
    const m = { mesh: 'speeder', craft, lod, skip: SKIP_HIDDEN };
    for (const gpu of [false, true]) { const mesh = speedMeshOf(m, gpu); assert.equal(mesh.length, cut.length); assert.ok(!partsOf(mesh).has('cockpit')); }
    assert.equal(speedMeshOf({ mesh: 'speeder', craft, lod }, true).length, whole.length); // (no skip: whole)
  }
});

test('a ground race: of the rivals big enough on the screen only the nearest two have a cockpit and a pilot, the rest the opaque glass; the player is as ever', () => {
  const rs = ground(); warm(rs);
  // (the field brought to the player's side, a few meters apart, so that all of them pass the check: the camera and the sizes are the session's own)
  const racers = rs.race.racers, P = rs.speeder;
  racers.forEach((r, i) => { if (r.player) return; r.craft = 'hover-racer'; r.c.x = P.x + 10 + 6 * i; r.c.y = P.y + (i % 2 ? 9 : -9); r.c.z = P.z; });
  const models = rs.models(false, false, rs.hudData());
  const rivals = racers.filter((r) => !r.player), px = (r) => hullOf(models, r.id).px;
  const big = rivals.filter((r) => hullOf(models, r.id) && px(r) >= OCCUPANT_PX).sort((a, b) => px(b) - px(a));
  assert.ok(big.length >= 3, `at least three rivals pass the 56 px check (${big.length})`);
  const withIn = rivals.filter((r) => occOf(models, r.id).length);
  assert.equal(withIn.length, INTERIOR_MAX);
  assert.deepEqual(withIn.map((r) => r.id).sort(), big.slice(0, INTERIOR_MAX).map((r) => r.id).sort(), 'the largest on the screen');
  for (const r of withIn) { assert.deepEqual(occOf(models, r.id).map((m) => m.mesh), ['cockpit', 'pilot']); assert.deepEqual(hullOf(models, r.id).skip, SKIP_GLASS); }
  for (const r of rivals) { if (withIn.includes(r)) continue; const h = hullOf(models, r.id); assert.deepEqual(h.skip, h.hrig && h.hrig.board ? undefined : SKIP_HIDDEN) /* racer rework: a rival parked with its canopy open keeps its shell, as the orb does */; assert.equal(occOf(models, r.id).length, 0); }
  // the player's own craft, as before: its occupants whenever it is 56 px long (the limit is the rivals'), the hull's parts left out only with them (the glass and the old inside), else whole
  const own = hullOf(models, racers.find((r) => r.player).id), n = occOf(models, racers.find((r) => r.player).id).length;
  assert.equal(n, own.px >= OCCUPANT_PX ? 2 : 0);
  assert.deepEqual(own.skip ?? null, n ? SKIP_GLASS : null);
});

test('the player in the cockpit view is unchanged: the full cockpit and the pilot without the head, the hull without its glass and old inside', () => {
  const rs = ground({ view: 'cockpit' }); warm(rs);
  const models = rs.models(false, true, rs.hudData()), you = rs.race.racers.find((r) => r.player);
  assert.deepEqual(occOf(models, you.id).map((m) => m.mesh), ['cockpit', 'pilot']);
  assert.deepEqual(hullOf(models, you.id).skip, SKIP_GLASS);
  assert.equal(occOf(models, you.id)[0].lodGpu, 0);
});

test('a tube race: the same limit', () => {
  const GEN = trackFromSpec(scene, { kind: 'tube', seed: 't1', baseId: base.id });
  const rs = new TubeSession({ scene, body, track: GEN, craft: 'hover-racer', rivals: 5, seed: 'oc', camLag: 0 });
  warm(rs);
  for (let k = 0; k < 20; k++) {
    const v = rs.view(), ids = new Set(v.models.filter((m) => m.id.startsWith('occ:race:')).map((m) => m.id.split(':')[2]));
    const rivalsIn = [...ids].filter((id) => id !== 'you');
    assert.ok(rivalsIn.length <= INTERIOR_MAX, `${rivalsIn.length} rivals with an inside`);
    for (const m of v.models) if (/^race:r\d+$/.test(m.id) && m.craft && !ids.has(m.id.slice(5))) assert.deepEqual(m.skip, m.hrig && m.hrig.board ? undefined : SKIP_HIDDEN); // (an orb parked with its doors open keeps its shell: the inside shows through them; tests/orb-cockpit.test.mjs)
    rs.step(1 / 60, IDLE, NOLOOK);
  }
});
