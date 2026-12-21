// renamed: supercruise → gravity drive, frame shift drive (FSD) → warp drive: the strings, ids and mode below were edited line by line (tests/rename-drives.test.mjs)
// Surface waypoints (src/flight/waypoint.js): marks dropped on a world's ground and used as the target. Placing and removing (the
// limit, the near-duplicate, the reticle's clear), typed coordinates, the great-circle distance and bearing (and the HUD
// compass's own), arrival, the save round trip and an old save, the gravity drive drop on one, the waypoint panel's entry,
// the compass tick and the ground-distance tag, and the beacon mesh.
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { systemScene, v3, rotate, advance, fromBody } from '../src/flight/world3d.js';
import { makeCraft, flyStep, glideToFor, toWorld, placeOnPad } from '../src/flight/craft.js';
import { latLonOf, posOf, fmtLatLon } from '../src/flight/geo.js';
import { packSession, unpackSession, validSave } from '../src/flight/savegame.js';
import {
  newMarks, placeMark, removeMark, markNear, marksOn, markById, markPos, markText, parseLatLon, greatCircle, surfaceTo, arrivedAt, headingTo,
  placesOn, fmtGround, packMarks, unpackMarks, wpId, wpNum, markable, groundKm, MAX_MARKS, ARRIVE_KM,
} from '../src/flight/waypoint.js';
import { newPanel, entryType, entryBack, entryKey, ENTRY_ROWS, ENTRY_MAX } from '../src/flight/wppanel.js';
import { wpBeaconMesh, COLUMN_M } from '../src/flight/wpbeacon.js';
import { compass, tagDist } from '../src/flight/hud.js';
import { drawWorldFocus, worldFocus } from '../src/flight/sysmap.js';
import { stationIn } from '../src/space/ports.js';
import { neighbors } from '../src/space/galaxy.js';

const SOL = getSystem(MW1_SEED, 'real:sol', data.space);
const sol = () => systemScene(MW1_SEED, 'real:sol', data.space, SOL.startMt);
const D = Math.PI / 180;
const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b}`);
const spec = (body, lat, lon, extra = {}) => ({ sys: 'real:sol', body: body.id, lat, lon, R: body.R, ...extra });

test('placing a mark names it, keeps the order, and a near one is the same spot', () => {
  const sc = sol(), e = sc.byId.earth, marks = newMarks();
  const a = placeMark(marks, spec(e, 12.5, -101.25)), b = placeMark(marks, spec(e, -33, 18.4));
  assert.ok(a.ok && a.fresh && b.ok);
  assert.equal(a.mark.name, 'MARK 1'); assert.equal(b.mark.name, 'MARK 2');
  assert.equal(a.mark.id, 'wp:1'); assert.equal(wpNum(a.mark.id), 1); assert.equal(wpNum('wp:x'), null); assert.equal(wpNum('station'), null); assert.equal(wpId(7), 'wp:7');
  // the same place again (within a few meters) is the old mark, not another
  const again = placeMark(marks, spec(e, 12.50001, -101.25001), 0.05);
  assert.ok(again.ok && !again.fresh && again.mark === a.mark);
  assert.equal(marks.list.length, 2);
  // a name of one's own (a settlement's), and the numbers carry on
  const c = placeMark(marks, spec(e, 40, 40, { name: 'Tranquility Base' }));
  assert.equal(c.mark.name, 'Tranquility Base'); assert.equal(c.mark.n, 3);
  assert.equal(placeMark(marks, spec(e, 91, 0)).why, 'bad'); assert.equal(placeMark(marks, spec(e, 0, 181)).why, 'bad'); assert.equal(placeMark(marks, spec(e, NaN, 0)).why, 'bad');
  assert.equal(marksOn(marks, 'real:sol', 'earth').length, 3); assert.equal(marksOn(marks, 'real:sol', 'mars').length, 0); assert.equal(marksOn(marks, 'other').length, 0);
});

test('the marks are limited, and removing one frees a place (its number is not reused)', () => {
  const e = sol().byId.earth, marks = newMarks();
  for (let i = 0; i < MAX_MARKS; i++) assert.ok(placeMark(marks, spec(e, i * 5 - 30, i * 10 - 60)).ok);
  assert.equal(placeMark(marks, spec(e, 80, 80)).why, 'full');
  assert.equal(removeMark(marks, 'wp:3').n, 3);
  assert.equal(removeMark(marks, 'wp:3'), null, 'already gone');
  const r = placeMark(marks, spec(e, 80, 80));
  assert.ok(r.ok); assert.equal(r.mark.n, MAX_MARKS + 1); assert.equal(markById(marks, 'wp:3'), null);
});

test('holding over a mark clears it: the nearest within the reticle\'s reach, else none', () => {
  const e = sol().byId.earth, marks = newMarks();
  placeMark(marks, spec(e, 10, 10)); placeMark(marks, spec(e, 10.5, 10.5));
  const km = 20, m = markNear(marks, 'real:sol', 'earth', e.R, 10.01, 10.01, km);
  assert.equal(m.n, 1);
  assert.equal(markNear(marks, 'real:sol', 'earth', e.R, 10.52, 10.49, km).n, 2, 'the nearer of the two');
  assert.equal(markNear(marks, 'real:sol', 'earth', e.R, 30, 30, km), null);
  assert.equal(markNear(marks, 'real:sol', 'mars', e.R, 10, 10, km), null, 'not on another world');
});

test('typed coordinates: signs or letters, either order, degrees or not; what is not a place is refused', () => {
  const ok = (s, lat, lon) => { const q = parseLatLon(s); assert.ok(q, s); close(q.lat, lat, 1e-9, s); close(q.lon, lon, 1e-9, s); };
  ok('12.5N 101.2W', 12.5, -101.2); ok('12.5 N, 101.2 W', 12.5, -101.2); ok('-12.5, 101.2', -12.5, 101.2); ok('12.5 -101.2', 12.5, -101.2);
  ok('101.2W 12.5N', 12.5, -101.2); ok('N12.5 W101.2', 12.5, -101.2); ok('12.5°N 101.2°W', 12.5, -101.2); ok('0 0', 0, 0); ok('90S 180E', -90, 180); ok('  45.25 , 7  ', 45.25, 7); ok('3S 4E', -3, 4);
  for (const bad of ['', '   ', 'abc', '12.5N', '1 2 3', '95 10', '10 181', '10N 20N', '10E 20W', '-5N 3E', '12.5N,', 'N N', null, undefined, 42]) assert.equal(parseLatLon(bad), null, String(bad));
  // what the map reads out parses back to where it was
  for (const [lat, lon] of [[12.345, -101.23], [-61.2, 99.9], [0, 0], [89.5, 180], [-0.5, -179.25]]) { const q = parseLatLon(fmtLatLon(lat, lon, 3)); close(q.lat, lat, 1e-3); close(q.lon, lon, 1e-3); }
});

test('the great circle: a quarter of the world is a quarter of its girth, due east along the equator is 90 degrees, the poles are the same point', () => {
  const R = 6371, gc = greatCircle(R, { lat: 0, lon: 0 }, { lat: 0, lon: 90 });
  close(gc.d, (Math.PI / 2) * R, 1e-6); close(gc.bearing, 90, 1e-9);
  close(greatCircle(R, { lat: 0, lon: 0 }, { lat: 90, lon: 33 }).bearing, 0, 1e-9);
  close(greatCircle(R, { lat: 10, lon: 0 }, { lat: 10, lon: -10 }).bearing, 270 + 0, 1.5, 'west-ish');
  close(greatCircle(R, { lat: 0, lon: 0 }, { lat: -90, lon: 0 }).bearing, 180, 1e-9);
  close(greatCircle(R, { lat: 0, lon: 0 }, { lat: 0, lon: 180 }).d, Math.PI * R, 1e-6, 'half way round');
  assert.equal(greatCircle(R, { lat: 20, lon: 20 }, { lat: 20, lon: 20 }).d, 0);
  // a known pair: London to New York, about 5,570 km
  close(greatCircle(R, { lat: 51.5, lon: -0.12 }, { lat: 40.71, lon: -74.0 }).d, 5570, 25);
  // symmetric in distance
  close(greatCircle(R, { lat: 12, lon: 30 }, { lat: -40, lon: 100 }).d, greatCircle(R, { lat: -40, lon: 100 }, { lat: 12, lon: 30 }).d, 1e-9);
});

test('the bearing agrees with the HUD compass\'s own (north toward the axis, east by the cross of north and up)', () => {
  const sc = sol();
  for (const id of ['earth', 'mars']) {
    const b = sc.byId[id];
    for (const [a, c] of [[{ lat: 20, lon: 10 }, { lat: 25, lon: 40 }], [{ lat: -30, lon: 100 }, { lat: -10, lon: 80 }], [{ lat: 50, lon: -20 }, { lat: 40, lon: -160 }]]) {
      const pa = posOf(b, a.lat, a.lon, 0.01), pc = posOf(b, c.lat, c.lon, 0), up = v3.norm(v3.sub(pa, b.c));
      const h = headingTo(b.axis, up, pa, pc), gc = greatCircle(b.R, a, c);
      assert.ok(h != null);
      const diff = Math.abs(((h - gc.bearing + 540) % 360) - 180);
      // (the chord's heading and the great circle's initial bearing differ by a degree or two over long hops)
      assert.ok(diff < 0.5 + gc.d / b.R * 40, `${id}: HUD ${h.toFixed(2)} vs circle ${gc.bearing.toFixed(2)}`);
    }
  }
  // right over a pole there is no north
  const e = sc.byId.earth; assert.equal(headingTo(e.axis, e.axis, posOf(e, 90, 0, 1), posOf(e, 0, 0, 0)), null);
});

test('a mark is on the ground, going round with its world; the surface distance to it reads from anywhere above', () => {
  const sc = sol(), e = sc.byId.earth, m = { n: 1, id: 'wp:1', name: 'MARK 1', sys: 'real:sol', body: 'earth', lat: 20, lon: 40 };
  const p = markPos(sc, m), q = latLonOf(e, p);
  close(q.lat, 20, 1e-6); close(q.lon, 40, 1e-6); close(q.alt, groundKm(e, 20, 40), 1e-6);
  assert.ok(markable(e)); assert.ok(!markable(sc.byId.sun) && !markable(sc.byId.jupiter), 'a star and a gas giant have no ground');
  advance(sc, sc.mt + 5400);
  const p2 = markPos(sc, m);
  assert.ok(v3.len(v3.sub(p2, p)) > 1, 'it went round with the world');
  const q2 = latLonOf(e, p2); close(q2.lat, 20, 1e-6); close(q2.lon, 40, 1e-6);
  // 1 degree of longitude on the equator is R*pi/180 km, whatever the height
  const s = surfaceTo(sc, { ...m, lat: 0, lon: 1 }, posOf(e, 0, 0, 400));
  close(s.d, (e.R * Math.PI) / 180, 1e-6); close(s.h, 400, 1e-6); close(s.bearing, 90, 1e-6);
  assert.equal(surfaceTo(sc, { ...m, body: 'sun' }, p), null);
  assert.equal(markPos(sc, { ...m, body: 'nowhere' }), null);
  assert.equal(markText(m, 2), fmtLatLon(20, 40, 2));
  assert.equal(fmtGround(0.0123), '12 M'); assert.equal(fmtGround(4.26), '4.3 KM'); assert.equal(fmtGround(12345.6), '12,346 KM'); assert.equal(fmtGround(NaN), '');
});

test('arrival: within 50 m over the ground and low, not high above it or a way off', () => {
  const sc = sol(), e = sc.byId.earth, m = { n: 1, id: 'wp:1', name: 'MARK 1', sys: 'real:sol', body: 'earth', lat: 10, lon: 10 };
  const g = groundKm(e, 10, 10), at = (dLat, h) => posOf(e, 10 + dLat, 10, g + h);
  assert.ok(arrivedAt(sc, m, at(0, 0.002)), 'standing on it');
  assert.ok(arrivedAt(sc, m, at(0.04 / (e.R * D), 0.05)), '40 m off, a little up');
  assert.ok(!arrivedAt(sc, m, at(0.2 / (e.R * D), 0.002)), '200 m off');
  assert.ok(!arrivedAt(sc, m, at(0, 2)), '2 km right over it');
  assert.ok(ARRIVE_KM === 0.05);
  // on another world's ground: no
  assert.ok(!arrivedAt(sc, { ...m, body: 'mars' }, at(0, 0.001)));
});

test('settlements on a world are places to mark, by name, with coordinates that put a mark at the settlement', () => {
  const sc = sol(), luna = sc.byId.luna, places = placesOn(sc, luna);
  assert.ok(places.length >= 1 && places.some((p) => p.name === 'Tranquility Base'));
  const tq = places.find((p) => p.name === 'Tranquility Base'), base = sc.bases.find((b) => b.name === 'Tranquility Base');
  const p = posOf(luna, tq.lat, tq.lon, 0);
  close(v3.len(v3.sub(p, luna.c)), luna.R + groundKm(luna, tq.lat, tq.lon) - groundKm(luna, tq.lat, tq.lon), 1e-6, 'on the sphere at altitude 0');
  assert.deepEqual(placesOn(sc, sc.byId.jupiter), [], 'a giant has none');
  assert.equal(base.bodyId, 'luna');
  const marks = newMarks(), r = placeMark(marks, spec(luna, tq.lat, tq.lon, { name: tq.name }));
  assert.equal(r.mark.name, 'Tranquility Base');
  // (the settlement stands where the mark is, on the same ground direction)
  const dMark = v3.norm(v3.sub(markPos(sc, r.mark), luna.c)), dBase = v3.norm(fromBody(luna, base.nb));
  assert.ok(v3.len(v3.sub(dMark, dBase)) < 1e-6, 'the mark is over the settlement');
});

test('the marks pack and unpack: a round trip, and a bad or missing one is none', () => {
  const e = sol().byId.earth, marks = newMarks();
  placeMark(marks, spec(e, 12.34567891, -101.1)); placeMark(marks, spec(e, -3, 4, { name: 'Camp' })); removeMark(marks, 'wp:1'); placeMark(marks, spec(e, 5, 6));
  const back = unpackMarks(JSON.parse(JSON.stringify(packMarks(marks))));
  assert.deepEqual(back, marks);
  assert.equal(back.seq, 3);
  for (const junk of [null, undefined, 7, 'x', {}, { list: 'no' }, { list: [null, 3, {}, { n: 0 }, { n: 1, sys: 's', body: 'b', lat: 100, lon: 0 }, { n: 1, sys: 's', body: 'b', lat: 0, lon: 'x' }] }]) assert.deepEqual(unpackMarks(junk), newMarks(), JSON.stringify(junk));
  // a duplicate number is dropped; a nameless mark gets one; more than the limit are cut
  const two = unpackMarks({ seq: 1, list: [{ n: 2, sys: 's', body: 'b', lat: 1, lon: 1 }, { n: 2, sys: 's', body: 'b', lat: 2, lon: 2 }] });
  assert.equal(two.list.length, 1); assert.equal(two.list[0].name, 'MARK 2'); assert.equal(two.seq, 2);
  const many = unpackMarks({ list: Array.from({ length: 40 }, (_, i) => ({ n: i + 1, sys: 's', body: 'b', lat: 1, lon: 1 })) });
  assert.equal(many.list.length, MAX_MARKS);
});

/** A flight in a system with a station, docked (as tests/giant-clock.test.mjs makes one). */
function flight(marks, target = 'station') {
  const seed = MW1_SEED;
  let id = 'real:sol';
  if (!stationIn(seed, id, data.space)) for (const c of neighbors(seed, SOL.pos, 150, data.space)) if (stationIn(seed, c.id, data.space)) { id = c.id; break; }
  const mt0 = 2e6, t = 100, scene = systemScene(seed, id, data.space, mt0 + t);
  scene.t = t;
  const ship = makeCraft('ship', [0, 0, 0]);
  placeOnPad(scene, ship, 1);
  Object.assign(ship, { fuel: 1, hull: 1, shield: 1, cap: 1, lastHit: -99 });
  return { seed, scene, systemId: id, mt0, t, ship, skiff: null, rover: null, suit: null, target, views: { ship: 'bridge' }, comms: [], traffic: [], phases: {}, at: null, fighters: [], beams: [], booms: [], diverted: new Set(), calm: 0, scT: 0, interdict: null, loot: [], wlead: 0, marks };
}

test('the save carries the marks and the target; an old save loads with none, and a target on a mark that is gone is dropped', () => {
  const s0 = flight(newMarks()), e = s0.scene.bodies.find((b) => markable(b));
  placeMark(s0.marks, { sys: s0.systemId, body: e.id, lat: 33.5, lon: -71.25, R: e.R }); placeMark(s0.marks, { sys: s0.systemId, body: e.id, lat: -5, lon: 120, name: 'Camp', R: e.R });
  s0.target = 'wp:2';
  const o = JSON.parse(JSON.stringify(packSession(s0)));
  assert.equal(o.marks.list.length, 2); assert.equal(o.target, 'wp:2');
  assert.ok(validSave(o));
  const s = unpackSession(o, data.space);
  assert.deepEqual(s.marks, s0.marks); assert.equal(s.target, 'wp:2');
  // an old save: no marks field at all
  const old = { ...o }; delete old.marks;
  assert.ok(validSave(old), 'an old save still flies');
  const s2 = unpackSession(old, data.space);
  assert.deepEqual(s2.marks, newMarks()); assert.equal(s2.target, null, 'a target on a mark the save does not have');
  // a normal target is kept as it was
  assert.equal(unpackSession({ ...old, target: 'station' }, data.space).target, 'station');
  // a junk marks field loads as none
  assert.deepEqual(unpackSession({ ...o, marks: 'junk' }, data.space).marks, newMarks());
  assert.equal(unpackSession({ ...o, marks: { seq: 1, list: [] } }, data.space).target, null);
});

// ───────── the gravity drive drop ─────────
const spin = (id) => ({ kind: 'spin', id });
/** A ship in gravitational cruise over a world, coming down toward T (in its turning frame): as tests/glide.test.mjs has it. */
function approach(body, T, glideTo, { along = 30, alt = 8 } = {}) {
  const nT = v3.norm(T), side = v3.norm(v3.cross(nT, Math.abs(nT[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  const n = v3.norm(rotate(nT, side, along / body.R)), P = v3.mul(n, body.R + alt);
  let hd = v3.sub(T, P); hd = v3.norm(v3.sub(hd, v3.mul(n, v3.dot(hd, n))));
  const c = makeCraft('ship', P, v3.norm(v3.add(hd, v3.mul(n, -0.25))), n, spin(body.id));
  Object.assign(c, { mode: 'gravity', sc: 1.5, throttle: 0.3, gear: false, hull: 1, fuel: 1, glideTo });
  return c;
}

test('a waypoint on the ground is a glide target as a settlement is; one in space or on a giant is not', () => {
  const sc = sol(), luna = sc.byId.luna, m = { n: 1, id: 'wp:1', name: 'MARK 1', sys: 'real:sol', body: 'luna', lat: 8.5, lon: 23.4 };
  const t = { id: m.id, name: m.name, kind: 'waypoint', p: markPos(sc, m) };
  const to = glideToFor(sc, t);
  assert.ok(to, 'a glide target'); assert.equal(to.body, 'luna'); assert.equal(to.id, 'wp:1'); assert.equal(to.air, false); assert.equal(to.name, 'MARK 1');
  // (it is where the mark is, in the Moon's turning frame: the point stays put as the Moon turns)
  advance(sc, sc.mt + 3000);
  const to2 = glideToFor(sc, { ...t, p: markPos(sc, m) });
  assert.ok(v3.len(v3.sub(to2.p, to.p)) < 1e-6, 'the same spot in the turning frame, whenever it is asked');
  assert.equal(glideToFor(sc, { ...t, p: v3.add(markPos(sc, m), v3.mul(v3.norm(v3.sub(markPos(sc, m), luna.c)), 4000)) }), null, 'high up in space is no glide');
});

test('dropping out of gravitational cruise toward a waypoint glides toward it, down over the ground to it', () => {
  const sc = sol(), luna = sc.byId.luna, m = { n: 1, id: 'wp:1', name: 'MARK 1', sys: 'real:sol', body: 'luna', lat: 8.5, lon: 23.4 };
  const to = glideToFor(sc, { id: m.id, name: m.name, kind: 'waypoint', p: markPos(sc, m) });
  const c = approach(luna, to.p, to);
  let t = 0;
  for (; t < 60 && c.mode === 'gravity'; t += 0.05) { sc.t += 0.05; flyStep(sc, c, { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 }, 0.05); }
  assert.equal(c.mode, 'glide', c.msg);
  assert.match(c.msg, /Gliding down to MARK 1, [\d.]+ km off/);
  assert.equal(c.glide.to, 'wp:1'); assert.deepEqual(c.fr, spin('luna'));
  // and flown on, it comes to the mark
  for (let k = 0; k < 6000 && c.mode === 'glide'; k++) { sc.t += 0.05; flyStep(sc, c, { pitch: 0, yaw: 0, roll: 0, up: 0, side: 0 }, 0.05); }
  assert.notEqual(c.mode, 'glide');
  assert.match(c.msg, /Glide complete: MARK 1/);
  const p = toWorld(sc, c.fr, c.p), s = surfaceTo(sc, m, p);
  assert.ok(s.d < 5, `${s.d.toFixed(2)} km from it after the glide`);
});

// ───────── the panel, the HUD, the beacon ─────────
test('the waypoint panel\'s entry: typed characters and the controller\'s keys write the same line', () => {
  const S = newPanel();
  assert.equal(S.focus, 'entry'); assert.equal(S.q, '');
  for (const ch of '12.5n 101.2w') assert.ok(entryType(S, ch));
  assert.equal(S.q, '12.5N 101.2W');
  assert.ok(!entryType(S, 'x') && !entryType(S, '#') && !entryType(S, 'ab'), 'only a place\'s characters');
  assert.deepEqual(parseLatLon(S.q), { lat: 12.5, lon: -101.2 });
  entryBack(S); assert.equal(S.q, '12.5N 101.2');
  while (S.q) entryBack(S);
  entryBack(S); assert.equal(S.q, '');
  for (let i = 0; i < 40; i++) entryType(S, '1');
  assert.equal(S.q.length, ENTRY_MAX);
  // the keys: every row's key is one the entry takes (the control keys aside), and the cursor reads one
  for (const row of ENTRY_ROWS) for (const k of row) if (k !== 'GO' && k !== '<') assert.ok(entryType(newPanel(), k), JSON.stringify(k));
  const P = newPanel(); P.kr = 1; P.kc = 8; assert.equal(entryKey(P), 'GO'); P.kc = 99; assert.equal(entryKey(P), 'GO', 'held to the row\'s end');
});

/** A canvas that notes the rectangles put on it (the HUD's layer, as tests/geo-coords.test.mjs has one). */
function recorder() {
  const dots = [], ctx = { fillStyle: '', fillRect(x, y, w, h) { dots.push({ x, y, w, h, c: ctx.fillStyle }); } };
  return { ctx, dots };
}
test('the compass tape ticks the waypoint\'s bearing: on the tape within 50 degrees, at its end past it, and not at all without one', () => {
  // over the equator at longitude 0 (up along x), axis z: north is z, east is y; the nose along y heads due east (090)
  const hz = { up: [1, 0, 0], body: { axis: [0, 0, 1] } }, nose = { f: [0, 1, 0], r: [0, 0, -1], u: [1, 0, 0] };
  const gold = (d) => d.filter((q) => /^rgba?\(255,214,90/.test(q.c));
  const none = recorder(), on = recorder(), off = recorder(), left = recorder();
  compass(none.ctx, hz, nose, 4, null); compass(on.ctx, hz, nose, 4, 110); compass(off.ctx, hz, nose, 4, 300); compass(left.ctx, hz, nose, 4, 200);
  assert.equal(gold(none.dots).length, 0, 'no waypoint color without one');
  assert.ok(gold(on.dots).length >= 8, 'a diamond on the tape');
  assert.ok(gold(off.dots).length >= 8 && gold(left.dots).length >= 8, 'an arrow at the end of the tape');
  // 20 degrees to the right of the nose is 20/50 of the way to the tape's end (60 px): the tick stands 24 px right of the middle
  const xs = gold(on.dots).map((q) => q.x), mid = (Math.min(...xs) + Math.max(...xs)) / 2;
  assert.ok(Math.abs(mid - (160 + (20 / 50) * 60)) <= 3, `the tick at ${mid}`);
  // past the tape's end on the right (300 is 150 degrees left: the arrow sits at the left end; 200 is 110 right: the right end)
  const lx = gold(off.dots).map((q) => q.x), rx = gold(left.dots).map((q) => q.x);
  assert.ok(Math.max(...lx) < 160 - 50 && Math.min(...rx) > 160 + 50, `ends: ${Math.max(...lx)} ${Math.min(...rx)}`);
});
test('the target tag reads the way over the ground and the bearing for a waypoint near its world, the straight way for the rest', () => {
  assert.equal(tagDist({ surf: { d: 12.34, bearing: 45.4 } }, 99999), '12.3 KM 045');
  assert.equal(tagDist({ surf: { d: 0.5, bearing: 359.7 } }, 5), '500 M 000');
  assert.notEqual(tagDist({}, 12.5), '');
  assert.equal(tagDist({}, 12.5), tagDist({ surf: null }, 12.5));
});

test('the beacon mesh: a post with a column of light, polygons well made, lamps lit and the column tall', () => {
  const mesh = wpBeaconMesh();
  assert.equal(wpBeaconMesh(), mesh, 'kept');
  assert.ok(mesh.length > 120, `${mesh.length} polygons: a detailed post`);
  let top = 0, lamps = 0, ext = 0;
  for (const q of mesh) {
    assert.ok(Array.isArray(q.pts) && q.pts.length >= 3 && q.pts.every((p) => p.length === 3 && p.every(Number.isFinite)), 'finite points');
    assert.ok(q.n === null || (q.n.length === 3 && Math.abs(Math.hypot(...q.n) - 1) < 1e-6), 'a unit normal, or both sides');
    assert.ok(Array.isArray(q.c) && q.c.length === 3, 'a color');
    for (const p of q.pts) top = Math.max(top, p[2]);
    if (q.kind === 'lamp') lamps++; else if (q.kind === 'ext') ext++; else assert.fail(`kind ${q.kind}`);
  }
  assert.ok(lamps >= 10 && ext > 100);
  assert.ok(top >= COLUMN_M, `the column stands ${top.toFixed(0)} m`);
  assert.ok(mesh.some((q) => q.tag === 'beacon') && mesh.some((q) => q.tag === 'glow'), 'the lens pulses, the column glows');
  // the post itself is a few meters tall, with its foot in the ground
  const post = mesh.filter((q) => q.kind === 'ext');
  assert.ok(Math.max(...post.flatMap((q) => q.pts.map((p) => p[2]))) < 15 && Math.min(...post.flatMap((q) => q.pts.map((p) => p[2]))) < 0);
});

test('the world map: the reticle\'s place is handed to the marking, a mark is drawn on the ball and its line at the foot; one round the far side is not', () => {
  const scene = sol(), e = scene.byId.earth, size = { w: 640, h: 360 };
  let fills = 0;
  const ctx = new Proxy({}, { get(o, k) { if (k === 'createImageData' || k === 'getImageData') return (w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }); if (k === 'measureText') return () => ({ width: 1 }); if (k === 'fillRect' || k === 'lineTo') return () => { fills++; }; if (k in o) return o[k]; return () => {}; }, set(o, k, v) { o[k] = v; return true; } });
  globalThis.OffscreenCanvas = class { constructor(w, h) { this.width = w; this.height = h; } getContext() { return ctx; } };
  const run = (extra = {}) => {
    const map = { scene, texSeed: scene.texSeed, t: 0, marks: [], ship: null, bookmarked: new Set(), describe: (it) => [String(it.name || it.id), 'x'], charted: {}, ...extra };
    const u = { focus: worldFocus(scene, 'earth'), cursorOn: true }; fills = 0;
    drawWorldFocus(ctx, map, u, null, size);
    return { u, fills };
  };
  const a = run(), ll = a.u.readout.ll;
  assert.ok(ll && Math.abs(ll.lat) <= 90 && Math.abs(ll.lon) <= 180, 'the reticle\'s place, in numbers');
  assert.equal(fmtLatLon(ll.lat, ll.lon, 1).slice(0, 3), a.u.readout.cursor.slice(0, 3));
  const mark = (lat, lon, active = false) => ({ n: 1, id: 'wp:1', name: 'MARK 1', sys: 'real:sol', body: 'earth', lat, lon, active });
  const on = run({ wpMarks: [mark(ll.lat, ll.lon)] }), act = run({ wpMarks: [mark(ll.lat, ll.lon, true)], wpLine: 'MARK 1 12.3N 4.5E 120 KM 045' });
  assert.ok(on.fills > a.fills + 8, `the pin, the diamond and its label: ${on.fills} vs ${a.fills}`);
  assert.ok(act.fills > on.fills, 'the line at the foot');
  // the other side of the world: nothing drawn for it
  const far = run({ wpMarks: [mark(-ll.lat, wrap(ll.lon + 180))] });
  assert.equal(far.fills, a.fills, 'round the far side, not shown');
});
const wrap = (d) => ((d + 540) % 360) - 180;
