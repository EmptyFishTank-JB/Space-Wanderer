// The last four main-menu scenes (src/flight/menustages3.js, menurender.js): a pulsar's lighthouse beams in scene 6's place, then
// a storm on a ridge on a moon of Mavis 1102 (19), an outpost inside a nebula (20) and a dogfight beside a wreck (21). Each exists
// by its id and number, builds the same every time for a given moment, keeps its subjects clear of the menu's words down the
// left, and does what it is for: the pulsar's beams turn and light the gas, its station is in the moon's shadow, the storm's
// strikes light the ground, the fight's rounds fly and a ship blows up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MENU_SCENES, sceneFromParam, pickScene, chooseScene, stageOf, driftCam } from '../src/flight/menustages.js';
import { onPicture } from '../src/flight/menuscene.js';
import { pulsarAt, pulsarDir, wispLit } from '../src/flight/menurender.js';
import { STORM_SHOT, STRIKES, stormAt, aliveAt, COMBAT_SHOT } from '../src/flight/menustages3.js';
import { v3 } from '../src/flight/world3d.js';

const idx = (id) => MENU_SCENES.findIndex((s) => s.id === id);
const stage = (id) => stageOf(idx(id), data.space);
const camOf = (st, t) => (st.camAt ? st.camAt(t) : driftCam(st, t));
const finite = (v) => v.every(Number.isFinite);
const lcg = (s) => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);

test('the four scenes exist: the pulsar is the sixth, the storm, the nebula and the combat zone follow the 18th', () => {
  assert.equal(MENU_SCENES.length, 21);
  assert.equal(new Set(MENU_SCENES.map((s) => s.id)).size, 21);
  assert.deepEqual([5, 18, 19, 20].map((i) => MENU_SCENES[i].id), ['pulsar', 'storm', 'nebula', 'combat']);
  assert.equal(MENU_SCENES[17].id, 'feeding', 'the 18th is where it was');
  assert.equal(idx('sgra'), -1, 'the old painted Sagittarius A* is gone from the list');
  for (const id of ['pulsar', 'storm', 'nebula', 'combat']) {
    const i = idx(id);
    assert.equal(sceneFromParam(`?menuscene=${i + 1}`), i); assert.equal(sceneFromParam(`?menuscene=${id}`), i);
    assert.ok(MENU_SCENES[i].label && MENU_SCENES[i].label === MENU_SCENES[i].label.toUpperCase() && MENU_SCENES[i].label.length <= 26, `${id}'s label`);
  }
  assert.equal(sceneFromParam('?menuscene=22'), null);
});

test('scene 6, the pulsar, is picked at random like the rest (it is not marked noRandom), and so are the other three', () => {
  for (const id of ['pulsar', 'storm', 'nebula', 'combat']) assert.ok(!MENU_SCENES[idx(id)].noRandom, id);
  const rnd = lcg(11), seen = new Set();
  let last = null;
  for (let i = 0; i < 4000; i++) { const k = pickScene({ last, rnd }); assert.notEqual(k, last); seen.add(k); last = k; }
  assert.equal(seen.size, 21, 'every scene comes up');
  assert.ok(seen.has(5), 'scene 6 among them');
  // (a store that has the pulsar kept as the last: the next is another)
  const store = { v: null, getItem() { return this.v; }, setItem(k, v) { this.v = v; } };
  for (let i = 0; i < 50; i++) { store.v = '5'; assert.notEqual(chooseScene({ search: '', store, rnd: lcg(i + 3) }).index, 5); }
  assert.equal(chooseScene({ search: '?menuscene=pulsar', store: null, rnd: () => 0.5 }).id, 'pulsar');
});

/** What a stage shows at t, as plain numbers: the camera, the models, rocks, rounds, impacts, booms, spots, glows. */
function snap(st, t) {
  const cam = camOf(st, t);
  return JSON.stringify({
    cam: [cam.p, cam.f, cam.r, cam.u],
    models: st.models ? st.models(t, cam).map((m) => [m.id, m.p, m.f, m.r, m.u, m.flash || 0]) : [],
    rocks: st.rocks ? st.rocks(t, cam) : [], rounds: st.rounds ? st.rounds(t, cam) : [], impacts: st.impacts ? st.impacts(t, cam) : [], booms: st.booms ? st.booms(t, cam) : [],
    spots: st.spots ? st.spots(t, cam) : [], lamps: st.lamps ? st.lamps(t, cam) : [], glows: st.glows ? st.glows(t) : [],
  });
}

test('each stage builds the same for a moment, whenever and however often it is built, and its camera comes round the 120 s loop', () => {
  for (const id of ['pulsar', 'storm', 'nebula', 'combat']) {
    const a = stage(id), b = stage(id);
    for (const t of [0, 7.7, 33.3, 61.2, 119.9]) {
      assert.equal(snap(a, t), snap(b, t), `${id} at ${t}: two builds agree`);
      assert.equal(snap(a, t), snap(a, t), `${id} at ${t}: the same twice`);
      const c = camOf(a, t);
      assert.ok(finite(c.p) && finite(c.f) && finite(c.r) && finite(c.u), `${id} camera at ${t}`);
    }
    const c0 = camOf(a, 0), c1 = camOf(a, 120);
    assert.ok(v3.len(v3.sub(c0.p, c1.p)) < 1e-6 * Math.max(1, v3.len(c0.p)), `${id}: a loop of 120 s`);
    assert.ok(v3.len(v3.sub(camOf(a, 30).p, c0.p)) > 0, `${id}: it moves`);
    assert.equal(a.id, id);
    assert.ok(a.fps >= 6 && a.fps <= 12, `${id}: its 3D rate`);
    for (const m of a.models ? a.models(20, camOf(a, 20)) : []) assert.ok(finite(m.p) && finite(m.f) && finite(m.r) && finite(m.u), `${id} model ${m.id}`);
  }
});

test('the pulsar: its beam angle advances with time, a turn in 12 s, and the south beam is the north one reversed', () => {
  const st = stage('pulsar'), P = st.pulsar;
  assert.equal(st.scene.star.b.cls, 'N'); assert.equal(st.scene.star.b.variant, 'PSR');
  const a0 = pulsarAt(P, 0), a1 = pulsarAt(P, 1), a5 = pulsarAt(P, 5);
  assert.ok(a1.a > a0.a && a5.a > a1.a, 'the azimuth only grows');
  assert.ok(Math.abs(a1.a - a0.a - P.w) < 1e-12, 'by w a second');
  assert.ok(Math.abs(P.w - (2 * Math.PI) / 12) < 1e-9, 'a turn in 12 s');
  assert.ok(v3.len(v3.sub(a0.m, a1.m)) > 0.05, 'the beam has moved a second on');
  assert.ok(v3.len(v3.sub(pulsarAt(P, 0).m, pulsarAt(P, 12).m)) < 1e-9, 'and is back after a turn');
  for (const t of [0, 3, 9.5]) { const m = pulsarAt(P, t).m; assert.ok(Math.abs(v3.len(m) - 1) < 1e-9); assert.ok(Math.abs(v3.dot(m, P.axis) - Math.cos(P.tilt)) < 1e-9, 'the beam keeps its angle to the spin axis'); }
  assert.ok(v3.len(v3.add(pulsarDir(P, 1.3, 1), pulsarDir(P, 1.3, -1))) < 1e-12, 'the south pole\'s beam is opposite');
  // the star's drawn the flight's way: its renderer asks for the beams (the menu's own)
  assert.equal(st.scene.star.menuPulsar, P);
});

test('the pulsar\'s beams light the gas they cross: a wisp is brightest just after a beam passes its azimuth, then glows down', () => {
  const st = stage('pulsar'), P = st.pulsar;
  assert.equal(P.wisps.length, 10);
  for (const w of P.wisps) {
    // the moment a beam is at the wisp's azimuth: P.phase0 + P.w t = phi (mod 2 pi)
    const T = (((w.phi - P.phase0) / P.w) % (2 * Math.PI / P.w) + 2 * Math.PI / P.w) % (2 * Math.PI / P.w);
    const at = wispLit(P, w, T + 0.02), later = wispLit(P, w, T + 1.5), half = wispLit(P, w, T + 6.02);
    assert.ok(at > later * 1.5 && later > half, `wisp at azimuth ${w.phi.toFixed(2)}: ${at.toFixed(2)}, ${later.toFixed(2)}, ${half.toFixed(2)}`);
    assert.ok(at > 0.3 * w.gate, 'lit when the beam is on it');
  }
  // some wisp is lit every few seconds: over a turn, the brightest wisp is never dark for long
  let dark = 0;
  for (let t = 0; t < 12; t += 0.25) if (Math.max(...P.wisps.map((w) => wispLit(P, w, t))) < 0.25) dark += 0.25;
  assert.ok(dark < 4, `${dark} s of a turn with no wisp lit`);
});

test('the pulsar\'s station is in the moon\'s shadow, the star a tiny bright point on the right, the moon and the station clear of the menu\'s text', () => {
  const st = stage('pulsar'), c = camOf(st, 0), star = st.scene.star, moon = st.moon;
  // the shadow: the station is on the far side of the moon, on the line from the star through it
  const axis = v3.norm(v3.sub(moon.c, star.c)), rel = v3.sub(st.st.c, star.c), along = v3.dot(rel, axis), off = v3.len(v3.sub(rel, v3.mul(axis, along)));
  assert.ok(along > v3.len(v3.sub(moon.c, star.c)) + moon.R, 'beyond the moon');
  assert.ok(off + 3.6 < moon.R, `inside the shadow's cylinder (${off.toFixed(2)} km off the axis of a ${moon.R} km moon, the station 3.6 km across at most)`);
  assert.ok(st.st.shade && st.st.shade.every((k) => k > 0 && k < 0.6), 'drawn dim');
  assert.ok(star.R < 20, 'the star a point');
  const ps = onPicture(c, star.c), pm = onPicture(c, moon.c), pst = onPicture(c, st.st.c);
  assert.ok(ps.x > 200 && ps.y > 10 && ps.y < 170, `star ${JSON.stringify(ps)}`);
  assert.ok(pm.x - (moon.R * 222) / pm.z > 107, 'the moon right of the left third');
  assert.ok(pst.x - 12 > 100 && pst.z < 90, `the station on the picture and near enough to be drawn, not a speck: ${JSON.stringify(pst)}`);
  // the wisps stay out of the left third as well
  for (const w of st.pulsar.wisps) { const q = onPicture(c, v3.add(star.c, v3.mul(w.dir, w.range))); assert.ok(q && q.x > 120 && q.x < 330, `wisp ${JSON.stringify(q)}`); }
});

test('the storm: its strikes come at their moments and light the ground (a flash, then a spot of the strike\'s own), the rover and the ship on the ridge', () => {
  const st = stage('storm'), c = camOf(st, 0);
  const quiet = stormAt(0.5), s0 = STRIKES[0], during = stormAt(s0[0] + 0.3);
  assert.equal(quiet.alive.length, 0); assert.equal(quiet.flash, 0);
  assert.ok(during.alive.length >= 1 && during.flash > 0.5, `flash ${during.flash}`);
  assert.equal(stormAt(s0[0] + 0.3).flash, stormAt(s0[0] + 0.3 + 120).flash, 'a loop of 120 s');
  assert.ok(stormAt(s0[0] + 2).alive.length === 0, 'gone after a couple of seconds');
  assert.equal(st.spots(0.5, c).length, 2, 'only the ship\'s two landing lights in the quiet');
  const lit = st.spots(s0[0] + 0.3, c);
  assert.ok(lit.length >= 3 && lit.some((s) => s.c && s.k > 0.3), 'a light of the strike\'s, cold-colored');
  const models = st.models(0, c);
  assert.deepEqual(models.map((m) => m.mesh), ['rover', 'ship']);
  for (const m of models) { const p = onPicture(c, m.p); assert.ok(p && p.x > 107 && p.y > 60 && p.y < 180, `${m.mesh} on the picture ${JSON.stringify(p)}`); }
  assert.ok(models[1].gearDown && st.lamps(0, c).length >= 3, 'the ship on its gear, its lamps on');
  // bolts: each its own struck channel
  for (const b of st.scene.menuStorm.bolts) assert.ok(b.st.main && b.st.main.size > 5, 'a struck path');
  assert.equal(STORM_SHOT.body, 'p4m0');
});

test('the nebula: layers of haze far to near, young stars lighting it, an outpost and traffic with engine glows', () => {
  const st = stage('nebula'), N = st.scene.menuNebula, c = camOf(st, 0);
  assert.ok(N.layers.length >= 5);
  for (let i = 1; i < N.layers.length; i++) assert.ok(N.layers[i].z < N.layers[i - 1].z, 'far to near');
  assert.ok(N.stars.length >= 3 && N.stars.every((s) => s.power > 1));
  assert.equal(st.st.type, 'patchwork');
  const po = onPicture(c, st.st.c); assert.ok(po && po.x > 150 && po.z < 40, `outpost ${JSON.stringify(po)}`);
  // parallax: the camera's sway slides a near layer's view of the noise more than a far layer's
  const sway = v3.dot(v3.sub(camOf(st, 30).p, c.p), N.axes.r);
  assert.ok(Math.abs(sway) > 0.01);
  assert.ok(Math.abs(sway / N.layers[N.layers.length - 1].z) > 20 * Math.abs(sway / N.layers[0].z), 'near layers slide');
  const gl = st.glows(10);
  assert.ok(gl.length >= 5 * 5 && gl.every((g) => finite(g.p) && g.r > 0 && g.a > 0));
  const ships = st.models(10, c); assert.equal(ships.length, 5);
  // the traffic goes across: a ship's place moves from one time to another, and comes back after the loop
  const p0 = st.models(0, c)[0].p, p1 = st.models(20, c)[0].p, p2 = st.models(120, c)[0].p;
  assert.ok(v3.len(v3.sub(p0, p1)) > 0.2 && v3.len(v3.sub(p0, p2)) < 1e-9);
});

test('the combat zone: a wreck in front, a fight beyond it, rounds in flight, shield flashes, a ship blowing up and another jumping in', () => {
  const st = stage('combat'), c = camOf(st, 0);
  const ms = st.models(10, c), wreck = ms.find((m) => m.id === 'wreck');
  assert.ok(wreck.dark, 'the hulk is dead');
  const pw = onPicture(c, wreck.p), pf = onPicture(c, ms.find((m) => m.id === 'f1').p);
  assert.ok(pw.z < 0.3 && pf.z > 0.5 && pf.z > pw.z * 2, `the wreck ${pw.z.toFixed(2)} km, the fight ${pf.z.toFixed(2)} km away`);
  assert.ok(pw.x > 107, 'the wreck right of the left third');
  // over the loop: tracers fly, some hit (an impact), one blows up
  let rounds = 0, impacts = 0, shield = 0, booms = 0;
  for (let t = 0; t < 120; t += 0.5) { rounds = Math.max(rounds, st.rounds(t, c).length); const im = st.impacts(t, c); impacts = Math.max(impacts, im.length); shield += im.filter((i) => i.shield).length; booms += st.booms(t, c).length; }
  assert.ok(rounds >= 5, `${rounds} rounds at most at once`); assert.ok(impacts >= 1 && shield > 0, 'shield flashes'); assert.ok(booms >= 3, 'ships blow up');
  for (const r of st.rounds(12.4, c)) assert.ok(finite(r.p) && Math.abs(v3.len(r.d) - 1) < 1e-9 && r.len > 0);
  // a ship that blows up is gone for a while, then comes back
  assert.ok(!aliveAt(0, 40) && aliveAt(0, 20) && aliveAt(0, 36 + 13));
  assert.equal(st.models(40, c).some((m) => m.id === 'f0'), false);
  assert.equal(st.booms(37, c)[0].size, 190);
  assert.ok(st.models(36 + 12.2, c).find((m) => m.id === 'f0').flash > 0, 'jumping in with a flash');
  // debris: finite, each with a spin of its own, the same loop
  const rocks = st.rocks(5, c); assert.ok(rocks.length >= 30 && rocks.every((k) => finite(k.p) && k.r > 0 && k.spin !== 0));
  assert.equal(COMBAT_SHOT.speed < 1.2, true, 'slower than the multi-cannon\'s own, so the eye can follow it');
});
