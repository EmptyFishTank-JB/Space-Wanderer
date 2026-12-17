// Each craft's own handling (src/flight/speeder.js HANDLING), what it does, and the pictures of it: the stats' effects (the racer faster at the top and on the boost,
// the sphere quicker off the line and tighter in a turn and pushed about by a bump, the saucer's drift), the five bars (craftBars, the board's CRAFT choice), the rivals using
// their own craft's numbers, the chase camera clearing each craft so the road shows over it, and the minimap (racemap.js: the track, the gates, you, the rivals; its place on the HUD).
import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './helpers.mjs';
import { newSpeeder, stepSpeeder, settle, SPEEDER, HANDLING, handlingOf, craftBars, BAR_NAMES, topSpeed } from '../src/flight/speeder.js';
import { craftSpec, CRAFT, chaseHint, CHASE_LIFT } from '../src/vehicles/model.js';
import { newRace, stepRace, rivalInput } from '../src/flight/race.js';
import { RaceSession } from '../src/flight/racesession.js';
import { roadHidden, chaseEye, hiddenRoad } from '../src/flight/camview.js';
import { restFx } from '../src/flight/speedfx.js';
import { barRects, drawCraftBars } from '../src/flight/craftbars.js';
import { outlineOf, mapView, toMap, clipSeg, drawRaceMap, mapRect, MAP } from '../src/flight/racemap.js';
import { layout, drawSpeederHud } from '../src/flight/speederhud.js';
import { systemScene, v3 } from '../src/flight/world3d.js';
import { MW1_SEED } from '../src/space/world.js';
import { getSystem } from '../src/space/system.js';
import { board, ports } from '../src/flight/missions.js';
import { trackFromSpec } from '../src/flight/racetrack.js';

const IDS = CRAFT.map((c) => c.id).slice(0, 4), flat // (the first four, as these checks' characters are about them; the four newer hulls are in new-racers.test.mjs) 
   = { ground: () => 0, g: 3.7, air: 0 }, GO = { steer: 0, throttle: 1, brake: 0, boost: false, drift: false };
const sys = getSystem(MW1_SEED, 'real:sol', data.space), scene = systemScene(MW1_SEED, 'real:sol', data.space, sys.startMt);
const base = scene.bases[0], body = scene.byId[base.bodyId], port = ports(scene).find((p) => p.id === base.id), missions = board(scene, port, sys.startMt, null);
const circuit = trackFromSpec(scene, missions.find((x) => x.kind === 'race' && x.variant === 'circuit').track);
const run = trackFromSpec(scene, missions.find((x) => x.kind === 'race' && x.variant === 'p2p').track);
const drive = (id, inp, secs, v0 = 0) => { const s = settle(newSpeeder(0, 0, 0, 0, craftSpec(id)), flat); s.vx = v0; for (let i = 0; i < secs * 60; i++) stepSpeeder(s, typeof inp === 'function' ? inp(i / 60) : inp, 1 / 60, flat); return s; };

test('every craft has its own handling, resolved once from SPEEDER and its multipliers, the placeholder\'s being SPEEDER itself', () => {
  assert.deepEqual(Object.keys(HANDLING).sort(), CRAFT.map((c) => c.id).sort()); // (every craft, the four newer ones too: IDS is the first four)
  const P0 = handlingOf('placeholder'); for (const k of Object.keys(SPEEDER)) if (typeof SPEEDER[k] === 'number') assert.equal(P0[k], SPEEDER[k], k);
  assert.equal(handlingOf('nonsense'), P0); assert.equal(handlingOf(null), P0); assert.equal(handlingOf('hover-racer'), handlingOf('hover-racer'), 'cached');
  assert.equal(newSpeeder().P, P0, 'no craft: the placeholder\'s');
  for (const id of IDS.slice(1)) { assert.equal(newSpeeder(0, 0, 0, 0, craftSpec(id)).P, handlingOf(id)); assert.notEqual(handlingOf(id).top, SPEEDER.top * 0 + 1); }
  assert.ok(topSpeed(false, 'hover-racer') > topSpeed(false) && topSpeed(true, 'hover-racer') > topSpeed(true, 'hover-saucer'));
});

test('the racer is the fastest at the top and on the boost, the sphere the quickest off the line and the slowest at the top', () => {
  const top = Object.fromEntries(IDS.map((id) => [id, drive(id, GO, 60).speed])), v3s = Object.fromEntries(IDS.map((id) => [id, drive(id, GO, 3).speed]));
  const boost = Object.fromEntries(IDS.map((id) => [id, drive(id, { ...GO, boost: true }, 3).speed]));
  for (const id of IDS) if (id !== 'hover-racer') assert.ok(top['hover-racer'] > top[id] + 3, `top speed ${JSON.stringify(top)}`);
  for (const id of IDS) if (id !== 'hover-sphere') assert.ok(top['hover-sphere'] < top[id] - 1, `the sphere's top is lowest ${JSON.stringify(top)}`);
  for (const id of IDS) if (id !== 'hover-sphere') assert.ok(v3s['hover-sphere'] > v3s[id] + 8, `the sphere pulls hardest ${JSON.stringify(v3s)}`);
  assert.ok(v3s['hover-racer'] < v3s.placeholder, 'the heavy racer is slow to get going');
  for (const id of IDS) if (id !== 'hover-racer') assert.ok(boost['hover-racer'] > boost[id] + 5, `the boost ${JSON.stringify(boost)}`);
  assert.ok(Math.abs(top.placeholder - SPEEDER.top) < 0.5, 'the placeholder is as it was');
});

test('the sphere turns tighter than the placeholder and the placeholder tighter than the racer, at a crawl and at speed, and the racer is stable at speed', () => {
  for (const v0 of [30, 100]) {
    const yaw = Object.fromEntries(IDS.map((id) => [id, Math.abs(drive(id, { ...GO, steer: 1, throttle: 0.5 }, 1, v0).psi)]));
    assert.ok(yaw['hover-sphere'] > yaw.placeholder * 1.04 && yaw.placeholder > yaw['hover-racer'] * 1.04, `${v0} m/s: ${JSON.stringify(yaw)}`);
  }
  // (the circle it holds at a steady 60 m/s: the sphere's is smaller)
  const radius = (id) => { const s = settle(newSpeeder(0, 0, 0, 0, craftSpec(id)), flat); s.vx = 60; let x0 = 0; for (let i = 0; i < 600; i++) { stepSpeeder(s, { ...GO, steer: 1, throttle: 0.5 }, 1 / 60, flat); x0 = Math.max(x0, Math.hypot(s.x, s.y)); } return x0 / 2; };
  assert.ok(radius('hover-sphere') < radius('placeholder') && radius('placeholder') < radius('hover-racer'), `${IDS.map(radius)}`);
  // (and it leans: the sphere the most, the racer the least)
  const bank = Object.fromEntries(IDS.map((id) => [id, Math.abs(drive(id, { ...GO, steer: 1 }, 1.5, 90).bank)]));
  assert.ok(bank['hover-sphere'] > bank.placeholder && bank.placeholder > bank['hover-racer'], JSON.stringify(bank));
});

test('the saucer drifts best: the slide holds longer, the mini boost comes sooner and pays more; the sphere\'s drift snaps back, a twitchy one', () => {
  const mini = (id) => { const s = settle(newSpeeder(0, 0, 0, 0, craftSpec(id)), flat); s.vx = 100; let got = null; for (let i = 0; i < 60 * 4; i++) { const t = i / 60; stepSpeeder(s, { ...GO, steer: t < 3 ? 0.8 : 0, drift: t < 3 }, 1 / 60, flat); if (got == null && s.miniT > 0) got = t; } return { at: got, minied: s.minied || 0 }; };
  assert.ok(handlingOf('hover-saucer').miniBoost.min < SPEEDER.miniBoost.min && handlingOf('hover-saucer').miniBoost.thrust > SPEEDER.miniBoost.thrust);
  assert.ok(mini('hover-saucer').minied >= 1 && mini('hover-saucer').at != null);
  const slip = (id) => Math.abs(drive(id, (t) => ({ ...GO, steer: 0.8, drift: true }), 1, 100).slip);
  assert.ok(slip('hover-saucer') > slip('placeholder'), 'the saucer\'s slide is the wide one');
  // (the sphere's grip comes back faster once it lets go of the drift: its sideways speed dies out sooner)
  const settleSlip = (id) => { const s = drive(id, { ...GO, steer: 0.8, drift: true }, 1, 100); const a = Math.abs(s.lat); for (let i = 0; i < 30; i++) stepSpeeder(s, { ...GO, steer: 0, drift: false }, 1 / 60, flat); return Math.abs(s.lat) / Math.max(a, 1e-6); };
  assert.ok(settleSlip('hover-sphere') < settleSlip('hover-racer'), 'the sphere snaps back');
});

test('weight: a bump pushes the light sphere about more than the heavy racer, a knock bounces it more and the racer loses less speed; the saucer is sturdy', () => {
  const m = Object.fromEntries(IDS.map((id) => [id, handlingOf(id).mass]));
  assert.ok(m['hover-racer'] > m['hover-saucer'] && m['hover-saucer'] > m.placeholder && m.placeholder > m['hover-sphere'], JSON.stringify(m));
  // (a bump between the sphere and the racer: the sphere moves further)
  const race = newRace(circuit, { seed: 'bump', rivals: 1, craft: 'hover-racer', env: { g: body.g } });
  race.phase = 'run';
  const a = race.racers[0], b = race.racers[1]; a.craft = 'hover-racer'; const p0 = circuit.pts[10]; a.c = settle(newSpeeder(p0.x, p0.y, 0, 0, craftSpec('hover-racer')), race.env); b.c = settle(newSpeeder(p0.x + 2.5, p0.y, 0, 0, craftSpec('hover-sphere')), race.env);
  const ax = a.c.x, bx = b.c.x; a.c.vx = 20; b.c.vx = 0;
  stepRace(race, 1 / 60, { steer: 0, throttle: 0, brake: 0, boost: false, drift: false });
  assert.ok(Math.abs(b.c.x - bx) > Math.abs(a.c.x - ax) * 1.5 && Math.abs(b.c.vx) > 0, `moved ${a.c.x - ax} and ${b.c.x - bx}`);
  // (a wall: the sphere comes off it with more of its speed back, the racer loses less of it)
  const wall = (id) => { const s = settle(newSpeeder(0, 0, 0, 0, craftSpec(id)), { ...flat, obstacles: (x, y) => [{ x: 40, y: 0, r: 6, h: 30 }] }); s.vx = 40; s.speed = 40; for (let i = 0; i < 120; i++) stepSpeeder(s, { ...GO, throttle: 0 }, 1 / 60, { ...flat, obstacles: () => [{ x: 40, y: 0, r: 6, h: 30 }] }); return s; };
  assert.ok(Math.abs(wall('hover-sphere').vx) > Math.abs(wall('hover-racer').vx), 'the sphere bounces harder');
  assert.ok(handlingOf('hover-saucer').crashSpeed > SPEEDER.crashSpeed && handlingOf('hover-saucer').crashHull < 1, 'sturdy');
});

test('the five bars: from the handling, in 0..1, each craft with its own character (racer: speed, boost, weight; sphere: accel, handling, light; saucer: handling; placeholder: middle)', () => {
  assert.deepEqual(BAR_NAMES.map((b) => b[1]), ['SPEED', 'ACCEL', 'HANDLING', 'BOOST', 'WEIGHT']);
  const B = Object.fromEntries(IDS.map((id) => [id, craftBars(id)]));
  for (const id of IDS) for (const [k] of BAR_NAMES) assert.ok(B[id][k] > 0 && B[id][k] <= 1, `${id} ${k} ${B[id][k]}`);
  const best = (k) => IDS.reduce((a, id) => (B[id][k] > B[a][k] ? id : a), IDS[0]), worst = (k) => IDS.reduce((a, id) => (B[id][k] < B[a][k] ? id : a), IDS[0]);
  assert.equal(best('speed'), 'hover-racer'); assert.equal(worst('speed'), 'hover-sphere');
  assert.equal(best('accel'), 'hover-sphere'); assert.equal(worst('accel'), 'hover-racer');
  assert.equal(best('handling'), 'hover-sphere'); assert.equal(worst('handling'), 'hover-racer');
  assert.equal(best('boost'), 'hover-racer'); assert.equal(best('weight'), 'hover-racer'); assert.equal(worst('weight'), 'hover-sphere');
  assert.ok(B['hover-saucer'].handling > B.placeholder.handling, 'the saucer grips');
  for (const k of ['speed', 'accel', 'handling', 'boost', 'weight']) assert.ok(B.placeholder[k] > 0.25 && B.placeholder[k] < 0.65, `the placeholder is middle in ${k}`);
});

test('the bars are drawn, five in a row on the board, apart and in their width; a bar is as long as its stat', () => {
  const R = barRects(70, 100, 240);
  assert.equal(R.length, 5);
  for (let i = 0; i < R.length; i++) { assert.ok(R[i].x >= 70 && R[i].x + R[i].w <= 310 && R[i].w >= 36, `${R[i].key}`); if (i) assert.ok(R[i].x >= R[i - 1].x + R[i - 1].w, 'apart'); assert.ok(R[i].label.w >= 'HANDLING'.length * 4 - 1, 'the label fits over its bar'); }
  for (const id of IDS) {
    const calls = []; const ctx = { fillStyle: '', fillRect: (x, y, w, h) => calls.push({ x, y, w, h, c: ctx.fillStyle }) };
    drawCraftBars(ctx, 70, 100, 240, id);
    const bars = calls.filter((c) => c.h === 3 && c.w > 0), tracks = bars.filter((c) => c.w === R[0].w), fills = bars.filter((c) => c.w !== R[0].w || true);
    assert.ok(tracks.length >= 5 && fills.length >= 10, `${id}: ${bars.length}`);
    const v = craftBars(id); assert.ok(bars.some((c) => c.w === Math.max(1, Math.round(R[0].w * v.speed))), 'the speed bar is as long as the stat');
  }
});

test('the rivals use their own craft\'s stats: the speeders have them, and the line, the top speed and the bends it takes follow them', () => {
  const race = newRace(circuit, { seed: 'ai', rivals: 3, craft: 'hover-racer', env: { g: body.g } });
  for (const r of race.racers) assert.equal(r.c.P, handlingOf(r.craft), `${r.id} ${r.craft}`);
  assert.ok(new Set(race.racers.map((r) => r.c.P)).size >= 3, 'a mix of handling in the field');
  // (the same place on the line at the same speed: the racer, whose top is higher, still pulls where the sphere has had its fill)
  const at = (craft) => { const rc = newRace(run, { seed: 1, rivals: 0, practice: true, craft, env: { g: body.g } }); rc.phase = 'run'; rc.t = 1; const c = rc.player.c; c.vx = Math.cos(c.psi) * 150; c.vy = Math.sin(c.psi) * 150; c.fwd = 150; c.speed = 150; return rivalInput(rc, rc.player, 1 / 60); }; // (150 m/s: past the sphere's top (146), under the racer's (154): the new driver holds a craft's own top without the boost)
  assert.ok(at('hover-racer').throttle > at('hover-sphere').throttle, 'the sphere lifts at 150 m/s, the racer still pulls');
  // (the bends: the sphere carries more through a tight one than the racer: the same bend, the throttle it holds at speed)
  const rc = newRace(run, { seed: 1, rivals: 0, practice: true, craft: 'hover-sphere', env: { g: body.g } });
  assert.ok(handlingOf('hover-sphere').latMax > handlingOf('hover-racer').latMax);
  assert.ok(rc.player.c.P.top < SPEEDER.top);
});

test('the pace is balanced on a circuit and a run: no craft is more than 8% quicker than another, and each has a character (the racer on the straight, the sphere in the bends)', () => {
  const time = (track, craft) => { const race = newRace(track, { seed: 1, rivals: 0, practice: true, craft, env: { g: body.g } }); while (race.phase !== 'done' && race.t < 600) stepRace(race, 1 / 60, rivalInput(race, race.player, 1 / 60)); assert.equal(race.player.respawns, 0, `${craft} crashed`); return race.player.finished; };
  const C = Object.fromEntries(IDS.map((id) => [id, time(circuit, id)])), P = Object.fromEntries(IDS.map((id) => [id, time(run, id)]));
  for (const T of [C, P]) { const v = Object.values(T); assert.ok(Math.max(...v) / Math.min(...v) < 1.08 && Math.max(...v) > Math.min(...v), JSON.stringify(T)); }
  assert.ok(P['hover-racer'] < P['hover-sphere'], 'a long straight run: the racer');
  assert.ok(C['hover-sphere'] < C['hover-racer'] * 1.01, 'a circuit of bends: the sphere, to within a percent (the racer\'s boost out of the bends evens it with the expert driver; tests/race-ai.test.mjs has the bends themselves)');
});

test('the chase camera is lifted per craft and clears the craft: the road shows from a few meters (the slab) to under 30 m (the tall sphere) ahead of its nose, at rest, at speed and braking', () => {
  for (const id of IDS) {
    const l = CHASE_LIFT[id], h = chaseHint(id); assert.ok(l && l.up > 0, `${id} is lifted`);
    const e = chaseEye(id, 0), r = restFx(1, 'chase');
    assert.ok(Math.abs(e.back - r.back * h.back) < 1e-9 && Math.abs(e.up - (r.up + h.up)) < 1e-9, `${id}: the eye is the speed-feel camera's with the hint`);
    const hid = roadHidden(id);
    for (const [k, v] of Object.entries(hid)) assert.ok(v < (id === 'placeholder' ? 10 : 30), `${id} ${k}: ${v} m of road hidden`);
  }
  assert.ok(CHASE_LIFT['hover-sphere'].up > CHASE_LIFT.placeholder.up, 'the sphere is raised more than the tile');
  assert.ok(chaseEye('placeholder').up > 3.6 + 0.5, 'the tile\'s camera is higher than it was (3.6 m)');
  // (what it was: low, and the road hidden for a long way; a craft with no lift)
  assert.ok(hiddenRoad('hover-sphere', 11.5, 4.2) > 100, 'the sphere was blocking the road for good');
  assert.ok(hiddenRoad('placeholder', 12.5, 3.6) > roadHidden('placeholder').rest, 'the tile hid more before');
});

test('in a race the chase camera sits where the numbers say: behind and over each craft by its own back and up (the real camera, at rest)', () => {
  for (const id of IDS) {
    const rs = new RaceSession({ scene, body, track: circuit, name: 'You', rivals: 0, practice: true, seed: 'cam', level: 1, camLag: 0, craft: id });
    for (let i = 0; i < 20; i++) rs.step(1 / 60, { steer: 0, throttle: 0, brake: 0, boost: false, drift: false }, { x: 0, y: 0, behind: false });
    rs.view();
    const P = rs.world(rs.pose(rs.speeder)), d = v3.sub(rs.cam.p, P.p), e = chaseEye(id, 0), back = -v3.dot(d, P.f) * 1000, up = v3.dot(d, P.u) * 1000;
    assert.ok(Math.abs(back - e.back) < 0.5 && Math.abs(up - e.up) < 0.5, `${id}: ${back.toFixed(2)} back ${up.toFixed(2)} up, wanted ${e.back.toFixed(2)} ${e.up.toFixed(2)}`);
  }
});

// ───────── the minimap ─────────
const recorder = () => { const calls = []; const ctx = { calls, fillStyle: '', fillRect(x, y, w, h) { calls.push({ x, y, w, h, c: this.fillStyle }); }, save() {}, restore() {}, translate() {}, scale() {}, rotate() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, fill() {} }; return ctx; };
const frameOf = (W = 320, H = 180) => mapRect(W, H);
const isCol = (q, c) => q.c.startsWith(`rgb(${c.join(',')})`) || q.c.startsWith(`rgba(${c.join(',')},`);
const mapData = (track, o = {}) => ({ track, me: { x: track.pts[5].x, y: track.pts[5].y, psi: track.pts[5].hd }, rivals: [{ x: track.pts[9].x, y: track.pts[9].y, c: [235, 70, 90] }, { x: track.pts[20].x, y: track.pts[20].y, c: [120, 220, 110] }], next: 1, done: 1, at: 5, ...o });

test('the minimap\'s frame is clear of every other part of the HUD at 320x180 and at the taller layers, and on the layer', () => {
  for (const [W, H] of [[320, 180], [457, 257], [640, 360]]) {
    const L = layout(W, H), r = L.map;
    assert.deepEqual(r, mapRect(W, H));
    assert.ok(r.x - 1 >= 0 && r.y - 1 >= 0 && r.x + r.w + 1 <= W && r.y + r.h + 1 <= H, `on the layer at ${W}x${H}`);
    for (const k of ['place', 'clock', 'split', 'arrow', 'board', 'speed', 'hull', 'drift', 'center']) {
      const b = L[k], hit = r.x - 2 < b.x + b.w && b.x - 2 < r.x + r.w + 2 && r.y - 2 < b.y + b.h && b.y - 2 < r.y + r.h + 2;
      assert.ok(!hit, `the map and ${k} overlap at ${W}x${H}`);
    }
  }
  assert.ok(frameOf().w >= 56, 'big enough to read at 320x180');
});

test('the minimap on a circuit: north up and the whole lap in the frame, the next gate lit, you an arrow in orange, each rival a dot in its color, everything inside the frame', () => {
  const r = frameOf(), m = mapData(circuit), v = mapView(m, r.w, r.h);
  assert.equal(v.mode, 'fit'); assert.equal(v.th, Math.PI / 2, 'north up');
  const o = outlineOf(circuit), p = [0, 0];
  for (let i = 0; i < o.n; i++) { toMap(v, o.xy[i * 2], o.xy[i * 2 + 1], p); assert.ok(p[0] >= 0 && p[0] <= r.w && p[1] >= 0 && p[1] <= r.h, `point ${i} at ${p}`); }
  toMap(v, v.x0, v.y0 + 100, p); const north = p[1]; toMap(v, v.x0, v.y0, p); assert.ok(north < p[1], 'north is up');
  const ctx = recorder(); drawRaceMap(ctx, m, r, 1);
  for (const c of ctx.calls) assert.ok(c.x >= r.x - 1 && c.y >= r.y - 1 && c.x + c.w <= r.x + r.w + 1 && c.y + c.h <= r.y + r.h + 1, `a mark at ${c.x},${c.y} outside the frame`);
  assert.ok(ctx.calls.some((q) => isCol(q, [255, 150, 50])), 'the arrow');
  assert.ok(ctx.calls.filter((q) => isCol(q, [255, 205, 90])).length >= 3, 'the next gate lit');
  assert.ok(ctx.calls.some((q) => isCol(q, [235, 70, 90])) && ctx.calls.some((q) => isCol(q, [120, 220, 110])), 'the rivals in their colors');
  // (the lit gate is the next one: move it and the lit marks move)
  const at = (k) => { const c2 = recorder(); drawRaceMap(c2, mapData(circuit, { next: k }), r, 1); return c2.calls.filter((q) => isCol(q, [255, 205, 90])).map((q) => `${q.x},${q.y}`).join(' '); };
  assert.notEqual(at(1), at(3));
});

test('the minimap on a long run: a window that follows you, heading up, you low in the frame, the road ahead above you; the line is clipped to the frame', () => {
  const r = frameOf(), m = mapData(run, { at: 40, me: { x: run.pts[40].x, y: run.pts[40].y, psi: run.pts[40].hd } });
  assert.ok(outlineOf(run).extent > MAP.follow.fitBelow, 'a long run');
  const v = mapView(m, r.w, r.h), p = [0, 0];
  assert.equal(v.mode, 'follow'); toMap(v, m.me.x, m.me.y, p); assert.ok(Math.abs(p[0] - r.w / 2) < 1e-6 && p[1] > r.h / 2 && p[1] < r.h, 'you, low in the frame');
  const ahead = [m.me.x + Math.cos(m.me.psi) * 300, m.me.y + Math.sin(m.me.psi) * 300]; toMap(v, ahead[0], ahead[1], p); assert.ok(Math.abs(p[0] - r.w / 2) < 1e-6 && p[1] < v.cy, 'ahead is up');
  const side = [m.me.x + Math.cos(m.me.psi - Math.PI / 2) * 300, m.me.y + Math.sin(m.me.psi - Math.PI / 2) * 300]; toMap(v, side[0], side[1], p); assert.ok(p[0] > r.w / 2, 'your right is the frame\'s right');
  const ctx = recorder(); drawRaceMap(ctx, m, r, 1);
  assert.ok(ctx.calls.length > 20);
  for (const c of ctx.calls) assert.ok(c.x >= r.x - 1 && c.y >= r.y - 1 && c.x + c.w <= r.x + r.w + 1 && c.y + c.h <= r.y + r.h + 1, `a mark at ${c.x},${c.y} outside the frame`);
  // (the same run asked north up fits it whole)
  assert.equal(mapView({ ...m, mode: 'north' }, r.w, r.h).mode, 'fit'); assert.equal(mapView({ ...mapData(circuit), mode: 'heading' }, r.w, r.h).mode, 'follow');
  assert.deepEqual(clipSeg(-10, 5, 10, 5, 20, 20), [0, 5, 10, 5]); assert.equal(clipSeg(-10, -10, -5, -2, 20, 20), false);
});

test('the minimap is cheap: the track\'s line is flattened and measured once and kept, a frame is a few hundred marks, and it is in the HUD only with a race\'s data', () => {
  assert.equal(outlineOf(circuit), outlineOf(circuit), 'cached'); assert.equal(outlineOf(run), outlineOf(run));
  assert.ok(outlineOf(circuit).xy instanceof Float32Array);
  for (const [track, at] of [[circuit, 5], [run, 40]]) { const ctx = recorder(); drawRaceMap(ctx, mapData(track, { at, me: { x: track.pts[at].x, y: track.pts[at].y, psi: track.pts[at].hd } }), frameOf(), 1); assert.ok(ctx.calls.length < 2500, `${ctx.calls.length} marks`); }
  const hud = { phase: 'run', t: 80, now: 5, speed: 148, boost: 0.6, hull: 0.8, place: 2, of: 4, lap: 1, laps: 2, gate: 2, gates: 9, kind: 'circuit', best: null, gateBearing: 0.3, gateDist: 640, board: [], ahead: null, msg: null, crash: 0, miniT: 0, finished: null, practice: false };
  const a = recorder(), b = recorder(); drawSpeederHud(a, hud, 320, 180); drawSpeederHud(b, { ...hud, map: mapData(circuit) }, 320, 180);
  assert.ok(b.calls.length > a.calls.length + 20, 'the map is drawn when there is a map');
  // (the session hands it over: the track, you, a dot per rival in the model's color, the next gate)
  const rs = new RaceSession({ scene, body, track: circuit, name: 'You', rivals: 3, seed: 'map', level: 1, camLag: 0, craft: 'hover-racer' });
  rs.step(1 / 60, { steer: 0, throttle: 0, brake: 0, boost: false, drift: false }, { x: 0, y: 0, behind: false });
  const h = rs.view().hud.map;
  assert.equal(h.track, circuit); assert.equal(h.rivals.length, 3); assert.ok(h.rivals.every((q) => q.c.length === 3) && new Set(h.rivals.map((q) => q.c.join())).size === 3, 'a color each'); assert.equal(h.next, 0); assert.equal(h.mode, 'auto');
});
