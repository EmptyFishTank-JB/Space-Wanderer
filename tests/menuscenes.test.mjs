// The main menu's five backdrops (src/flight/menustages.js): which one comes up (random, never twice running, or the
// address's), and each one staged as described: Tsiolkovsky Station against a lit Earth, an outpost at Pluto with
// Charon and the Sun in view, the Moon's ground with Earth over its horizon, the air of Mavis 1102 at Sagan Spire with
// its traffic and its fauna.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import {
  MENU_SCENES, SCENE_PARAM, SCENE_KEY, sceneFromParam, lastScene, rememberScene, pickScene, chooseScene,
  stageOf, driftCam, EARTH_SHOT, PLUTO_SHOT, MOON_SHOT, AIR_SHOT, blackSky,
} from '../src/flight/menustages.js';
import { onPicture, announce, stageMenu, menuCam } from '../src/flight/menuscene.js';
import { v3, latLon, toBody } from '../src/flight/world3d.js';
import { spireVisitsAt } from '../src/flight/spiretraffic.js';
import { aerostatById, spireWorld } from '../src/flight/aerostat.js';

const store = (init = {}) => { const m = new Map(Object.entries(init)); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m }; };
const lcg = (seed) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

test('five scenes, numbered from 1 in the address and named by id', () => {
  assert.equal(MENU_SCENES.length, 21); // (was 5: ten more scenes, tests/menuscenes2.test.mjs; then 15, a 16th: Sagittarius A* with the true disk, and a 17th: the gap-style true disk, v3; an 18th: the feeding black hole; now 21: the storm, the nebula and the combat zone, tests/menuscenes3.test.mjs)
  assert.equal(new Set(MENU_SCENES.map((s) => s.id)).size, 21); // (was 15, then 16, then 17, then 18)
  assert.deepEqual(MENU_SCENES.slice(0, 5).map((s) => s.id), ['spire', 'earth', 'pluto', 'earthrise', 'aerostat']);
  assert.equal(sceneFromParam('?menuscene=3'), 2);
  assert.equal(sceneFromParam('?x=1&menuscene=1'), 0);
  assert.equal(sceneFromParam('?menuscene=5'), 4);
  assert.equal(sceneFromParam('?menuscene=earthrise'), 3);
  assert.equal(sceneFromParam('?menuscene=PLUTO'), 2);
  for (const bad of ['', '?', '?menuscene=', '?menuscene=0', '?menuscene=22', '?menuscene=-1', '?menuscene=moon', '?menuscene=2.5', '?other=3']) assert.equal(sceneFromParam(bad), null, bad); // (6 was bad with five scenes: 16 with fifteen: then 17, then 18, then 19, now 22)
  assert.equal(sceneFromParam(undefined), null);
  assert.equal(SCENE_PARAM, 'menuscene');
});

test('the pick: random, every scene comes up, never the one before, the address wins', () => {
  const rnd = lcg(7), seen = new Set();
  let last = null;
  for (let i = 0; i < 2000; i++) {
    const k = pickScene({ last, rnd });
    assert.ok(k >= 0 && k < 21); // (was 5, then 15, then 16, then 17, then 18)
    assert.notEqual(k, last, 'never the same twice running');
    seen.add(k); last = k;
  }
  assert.equal(seen.size, 21); // (was 5, then 15, then 16, then 17, then 18; 17 while scene 06 was never picked at random: now it is the pulsar, and 21)
  // the extremes of the random source still miss the last one, and with none yet any may come
  for (let l = 0; l < 5; l++) for (const r of [0, 0.25, 0.5, 0.75, 0.999999]) assert.notEqual(pickScene({ last: l, rnd: () => r }), l);
  assert.deepEqual([0, 0.21, 0.41, 0.61, 0.81].map((r) => pickScene({ last: null, n: 5, rnd: () => r })), [0, 1, 2, 3, 4]); // (n: 5, the five this checks: the default is all fifteen now)
  // the address's scene is the one shown, whatever came before and however the dice fall
  assert.equal(pickScene({ last: 2, param: 2, rnd: () => 0.3 }), 2);
  assert.equal(pickScene({ last: null, param: 4 }), 4);
  assert.equal(pickScene({ last: 1, param: null, rnd: () => 0 }), 0);
  assert.equal(pickScene({ n: 1 }), 0);
});

test('the last scene is kept in the store, in a try/catch, and the address does not disturb it', () => {
  const s = store();
  assert.equal(lastScene(s), null);
  const a = chooseScene({ search: '', store: s, rnd: lcg(1) });
  assert.equal(s.getItem(SCENE_KEY), String(a.index));
  assert.equal(lastScene(s), a.index);
  assert.equal(a.forced, false);
  assert.equal(a.id, MENU_SCENES[a.index].id);
  // opening the game over and over: never the same twice, through the store
  const rnd = lcg(99); let prev = a.index;
  for (let i = 0; i < 300; i++) { const c = chooseScene({ search: '', store: s, rnd }); assert.notEqual(c.index, prev); prev = c.index; }
  // named by the address: shown, and not kept as the last
  rememberScene(s, 1);
  const f = chooseScene({ search: '?menuscene=4', store: s, rnd: lcg(3) });
  assert.deepEqual([f.index, f.id, f.forced], [3, 'earthrise', true]);
  assert.equal(lastScene(s), 1);
  // a store that throws, one that is missing, one with rubbish in it
  const bad = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.doesNotThrow(() => chooseScene({ search: '', store: bad }));
  assert.doesNotThrow(() => rememberScene(bad, 2));
  assert.equal(lastScene(bad), null);
  assert.ok(chooseScene({ search: '', store: null }).index >= 0);
  for (const junk of ['', 'abc', '99', '-1', '1.5']) assert.equal(lastScene(store({ [SCENE_KEY]: junk })), null, junk); // ('9' is a scene now: '99')
  assert.doesNotThrow(() => announce({ index: 0, id: 'spire', name: 'x', forced: false }));
});

/** Where a world-space point falls on the 320×180 picture from a camera, or null behind it. */
const px = (cam, q) => onPicture(cam, q);
const finite = (v) => v.every(Number.isFinite);
const orthonormal = (c) => Math.abs(v3.len(c.f) - 1) < 1e-9 && Math.abs(v3.dot(c.f, c.r)) < 1e-9 && Math.abs(v3.dot(c.f, c.u)) < 1e-9 && Math.abs(v3.dot(c.r, c.u)) < 1e-9;

test('every scene stages, with finite orthonormal cameras that drift slowly and come back round', () => {
  for (let i = 1; i < 5; i++) {
    const st = stageOf(i, data.space);
    assert.equal(st.id, MENU_SCENES[i].id);
    for (const t of [0, 17, 60, 120, 123.5, 500]) { const c = driftCam(st, t); assert.ok(finite(c.p) && finite(c.f) && orthonormal(c), `${st.id} at ${t}`); }
    const a = driftCam(st, 0), b = driftCam(st, 120);
    assert.ok(v3.len(v3.sub(a.p, b.p)) < 1e-6, 'a loop of 120 s');
    assert.ok(v3.len(v3.sub(driftCam(st, 30).p, a.p)) > 0, 'it moves');
  }
  // the first scene is as it was
  const s0 = stageMenu(data.space), c0 = menuCam(s0, 10);
  assert.ok(orthonormal(c0));
});

test('2: Tsiolkovsky Station, Sol\'s own twin-wheel, against a lit Earth with its continents', () => {
  const st = stageOf(1, data.space), E = st.scene.byId.earth, cam = st.base;
  assert.equal(st.scene.sys.id, 'real:sol');
  assert.equal(st.st.type, 'wheel');
  assert.match(st.st.id, /:earth$/);
  assert.equal(st.st.host, 'earth');
  assert.equal(E.b.look, 'earth'); // (Earth's real map: earthmap.js's continents)
  assert.ok(Math.abs(v3.len(v3.sub(st.st.c, E.c)) - v3.len(st.st.off)) < 1e-6);
  // the station on the right of the picture, clear of the menu's text down the left
  const s = px(cam, st.st.c);
  assert.ok(s && s.x > 170 && s.x < 300 && s.y > 20 && s.y < 140, JSON.stringify(s));
  // its size: a wheel 5 km across, a good part of a hundred pixels wide... but not the whole picture
  const wpx = (2 * 2.6 * 228) / s.z;
  assert.ok(wpx > 40 && wpx < 130, `wheel ${wpx} px`);
  // Earth in view, big, and lit: the camera sees a gibbous phase (the Sun 40 to 80 degrees off the way the camera sits)
  const e = px(cam, E.c);
  assert.ok(e && e.x > 0 && e.x < 320 && e.y > 90, `Earth center ${JSON.stringify(e)}`);
  const sun = v3.norm(v3.mul(E.c, -1)), toCam = v3.norm(v3.sub(cam.p, E.c));
  const phase = (Math.acos(v3.dot(sun, toCam)) * 180) / Math.PI;
  assert.ok(phase > 40 && phase < 80, `phase ${phase}`);
  // the continents toward the camera: Africa's (the sub-camera point, latitude 0 to 30 north, longitude 0 to 40 east)
  const ll = latLon(E, toBody(E, toCam));
  assert.ok(ll.lat > 0 && ll.lat < 0.5 && ll.lon > 0 && ll.lon < 0.7, `sub-camera ${ll.lat} ${ll.lon}`);
  assert.equal(st.scene.stations.length, 1);
});

test('3: an outpost near Pluto, Charon beside it, the Sun a small bright point in the picture', () => {
  const st = stageOf(2, data.space), P = st.scene.byId.pluto, C = st.scene.byId.charon, cam = st.base;
  assert.equal(st.scene.sys.id, 'real:sol');
  assert.equal(st.st.host, 'pluto');
  const alt = v3.len(v3.sub(st.st.c, P.c)) - P.R;
  assert.ok(alt > 100 && alt < 5000, `altitude ${alt} km`);
  const s = px(cam, st.st.c), p = px(cam, P.c), c = px(cam, C.c), sun = px(cam, v3.mul(st.sun, 1e12));
  assert.ok(s && s.x > 170 && s.y > 20 && s.y < 130, `station ${JSON.stringify(s)}`); // (clear of the menu's text)
  assert.ok(sun && sun.x > 200 && sun.x < 315 && sun.y > 5 && sun.y < 80, `sun ${JSON.stringify(sun)}`);
  assert.ok(c && c.x > 120 && c.x < 310 && c.y > 80 && c.y < 175, `charon ${JSON.stringify(c)}`);
  assert.ok(p && p.x < 100, `pluto ${JSON.stringify(p)}`); // (big, in the lower left; its lit limb the sunward one)
  // Charon is beside Pluto, not on it: well off Pluto's disc
  const rp = (P.R / v3.len(v3.sub(P.c, cam.p))) * 228;
  assert.ok(Math.hypot(c.x - p.x, c.y - p.y) > rp, 'Charon clear of Pluto');
  // Charon at its real distance from Pluto (19,600 km), however big it is drawn
  assert.ok(Math.abs(v3.len(v3.sub(C.c, P.c)) - 19591) < 1500);
  // the Sun the other side of Pluto from the dark: Pluto is lit toward it
  const toSun = v3.norm(v3.mul(P.c, -1));
  assert.ok(v3.dot(toSun, v3.norm(v3.sub(cam.p, P.c))) < 0.5, 'a crescent, not a full face');
});

test('4: the Moon\'s ground just under the camera, Earth half lit over a gently curved horizon, a black sky', () => {
  const st = stageOf(3, data.space), M = st.scene.byId.luna, E = st.scene.byId.earth, cam = st.base;
  const alt = v3.len(v3.sub(cam.p, M.c)) - M.R;
  assert.ok(alt > 1 && alt < 30, `${alt} km up`);
  assert.ok(v3.dot(cam.u, v3.norm(v3.sub(cam.p, M.c))) > 0.99, 'level: up is up (to the pitch)');
  assert.deepEqual(st.scene.stations, []);
  // Earth over the horizon, clear of the menu's text, in the upper half; its phase about half
  const e = px(cam, E.c), Er = (E.R / v3.len(v3.sub(E.c, cam.p))) * 228;
  assert.ok(e && e.x > 170 && e.x < 290 && e.y > 30 && e.y < 90, `Earth ${JSON.stringify(e)}`);
  assert.ok(Er > 12 && Er < 40, `Earth radius ${Er} px`);
  const horizonY = 90 + 228 * Math.tan(Math.acos(M.R / (M.R + alt)) + MOON_SHOT.pitch); // (the horizon's dip below the level, and the camera's pitch)
  assert.ok(horizonY > 105 && horizonY < 140, `horizon ${horizonY}`);
  const lit = (1 + v3.dot(v3.norm(v3.mul(E.c, -1)), v3.norm(v3.sub(M.c, E.c)))) / 2;
  assert.ok(lit > 0.4 && lit < 0.6, `Earth's lit share ${lit}`);
  // the sky holds no stars
  const sky = blackSky({ stars: [{ az: 1, el: 1, m: 1 }], nebulae: [{}], band: { points: [1, 2], field: 1 }, asterisms: [{}] });
  assert.deepEqual([sky.stars.length, sky.nebulae.length, sky.band.points.length, sky.band.field, sky.asterisms.length], [0, 0, 0, 0, 0]);
  assert.equal(st.skyOf, blackSky);
});

test('5: in the air at Sagan Spire: its traffic comes and goes, its fauna in view, the camera in the giant\'s air', () => {
  const st = stageOf(4, data.space), sp = aerostatById(st.scene, 'sagan'), cam = st.base;
  assert.equal(st.aero.id, 'sagan');
  const alt = v3.len(v3.sub(cam.p, st.giant.c)) - st.giant.R;
  assert.ok(alt > 10 && alt < 25, `${alt} km over the 1-bar level`); // (the aerostat hangs at 18)
  assert.ok(v3.len(v3.sub(cam.p, spireWorld(st.scene, sp).p)) < 3, 'within a few km of the spire');
  const m0 = st.models(0, driftCam(st, 0)), m60 = st.models(60, driftCam(st, 60));
  assert.ok(m0.some((m) => m.mesh === 'aerostat'));
  assert.ok(m0.some((m) => m.mesh === 'npc' && m.cls));
  assert.ok(m0.some((m) => m.mesh === 'fauna'), 'the adults and the rays');
  // the ships move between frames, and a new visit comes in every couple of minutes
  const ship = (ms) => ms.filter((m) => m.mesh === 'npc').map((m) => [m.id, ...m.p]);
  const a = ship(m0), b = ship(m60);
  assert.ok(a.length >= 1);
  const moved = a.filter((x) => b.some((y) => y[0] === x[0] && (y[1] !== x[1] || y[2] !== x[2])));
  assert.ok(moved.length >= 1, 'a ship that moved');
  for (const T of [AIR_SHOT.t0, AIR_SHOT.t0 + 100, AIR_SHOT.t0 + 300]) assert.ok(spireVisitsAt(st.scene.sys.id, T, sp).length >= 1, `traffic at ${T}`);
  // (the spire's own kind of traffic, on its pads: ships down to a pad, then away)
  for (const m of m0) if (m.mesh === 'npc') assert.ok(finite(m.p) && finite(m.f));
  // the camera and the spire: the tower on the right of the picture, left clear for the menu
  const t = px(cam, st.models(0, cam).find((m) => m.mesh === 'aerostat').p);
  assert.ok(t && t.x > 140 && t.x < 280, `spire at ${JSON.stringify(t)}`);
  // the weather and the fauna step without throwing for a good while, the frames as the menu draws them
  for (let s = 0; s < 40; s++) st.models(s * 0.125, driftCam(st, s * 0.125));
});

// (added: scene 06, the old Sgr A* look, was kept for the selector but never picked at random; it is the pulsar now, picked like the rest,
// so the flag is tried on it here, set for the test and taken off after)
test('a scene marked noRandom is never picked at random, but the address can still ask for it', () => {
  const i6 = MENU_SCENES.findIndex((s) => s.id === 'pulsar');
  MENU_SCENES[i6].noRandom = true;
  try {
    for (let k = 0; k < 200; k++) assert.notEqual(pickScene({ last: null, rnd: () => k / 200 }), i6);
    assert.equal(pickScene({ param: i6 }), i6);
  } finally { delete MENU_SCENES[i6].noRandom; }
});
